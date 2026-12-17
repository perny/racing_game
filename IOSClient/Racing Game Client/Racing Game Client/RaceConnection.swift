import Foundation
import Observation

enum PairingState { case scanning, connecting, waiting, driving, reconnecting, disconnected, failed }

@MainActor @Observable
final class RaceConnection {
    private(set) var state = PairingState.scanning
    private(set) var message = "扫描电脑网页二维码"
    private(set) var telemetry = RaceTelemetry()
    private(set) var player: Int?
    private(set) var rtt: Int?
    private(set) var throttle = false
    private(set) var brake = false
    private(set) var rearView = false
    var steering = Steering()
    var onHaptic: ((String, Double) -> Void)?

    @ObservationIgnored private var socket: URLSessionWebSocketTask?
    @ObservationIgnored private var timer: Timer?
    private var seat: DuelSeat?
    private var address: URL?
    private var retryUntil: TimeInterval?
    private var retryAt = 0.0
    private var seq = 0
    private var pingID: Int64 = 0
    private var pingTime = 0.0
    private var lastPong = 0.0
    private var receivedPairing = false
    private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }
    private var millis: Int64 { Int64(Date().timeIntervalSince1970 * 1000) }

    func connect(_ raw: String) {
        disconnect()
        guard let url = controllerAddress(raw) else {
            fail("地址无效，请输入 IP:端口 或完整 ws:// 地址")
            return
        }
        state = .connecting
        message = "正在连接电脑…"
        open(url)
    }

    private func open(_ endpoint: URL) {
        address = endpoint
        var url = endpoint
        if let seat, seat.matches(endpoint) { url = seat.reconnectURL }
        let task = URLSession.shared.webSocketTask(with: URLRequest(url: url, timeoutInterval: 25))
        task.maximumMessageSize = 8192
        socket = task
        receivedPairing = false
        pingTime = 0
        lastPong = now
        task.resume()
        Task { [weak self] in
            while let frame = try? await task.receive(), self?.socket === task {
                let data: Data
                switch frame {
                case .string(let text): data = Data(text.utf8)
                case .data(let bytes): data = bytes
                @unknown default: continue
                }
                if let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                    self?.receive(msg)
                }
                if self?.socket !== task { return }
            }
            guard self?.socket === task else { return }
            self?.closed(task.closeCode.rawValue)
        }
        startTimer()
    }

    private func startTimer() {
        guard timer == nil else { return }
        let heartbeat = Timer(timeInterval: 0.02, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        RunLoop.main.add(heartbeat, forMode: .common)
        timer = heartbeat
    }

    private func closed(_ code: Int) {
        switch code {
        case 4001: fail("另一台手机已接管，请重新扫码")
        case 4002: fail("房间已满，请选择其他房间")
        case 4003: fail("请更新应用后重新扫码")
        case 4004, 4005:
            forgetCurrentSeat()
            fail(code == 4004 ? "已返回大厅，请重新扫码" : "席位已失效，请重新扫码")
        default: connectionLost("连接已断开，请确认同一 Wi-Fi 和本地网络权限后重试")
        }
    }

    private func forgetCurrentSeat() {
        if let address, seat?.matches(address) == true { seat = nil }
    }

    private func connectionLost(_ reason: String) {
        guard player != nil, seat != nil else { fail(reason); return }
        stopSocket()
        retryUntil = retryUntil ?? now + 30
        retryAt = now + 0.75
        state = .reconnecting
        startTimer()
    }

    private func receive(_ msg: [String: Any]) {
        switch msg["type"] as? String {
        case "paired":
            guard !receivedPairing, let address else { return }
            if msg["mode"] as? String == "duel" {
                guard let assignment = DuelSeat(address: address, paired: msg),
                      player == nil || player == assignment.player else {
                    fail("双人席位无效，请重新扫码")
                    return
                }
                seat = assignment
                self.address = assignment.address
                player = assignment.player
            } else if player != nil || seat?.matches(address) == true {
                forgetCurrentSeat()
                fail("双人房间已关闭，请重新扫码")
                return
            }
            receivedPairing = true
            lastPong = now
            if msg["hostConnected"] as? Bool == true {
                drive()
            } else if state != .reconnecting {
                state = .waiting
                message = "等待电脑打开赛车网页…"
            }
        case "host_connected":
            if receivedPairing, state != .driving { drive() }
        case "host_disconnected":
            forgetCurrentSeat()
            disconnect("电脑网页已断开，请重新扫码")
        case "pong":
            if msg["clientTs"] as? Int64 == pingID {
                lastPong = now
                rtt = Int((lastPong - pingTime) * 1000)
            }
        case "telemetry", "haptic":
            guard state == .driving, player == nil || msg["player"] as? Int == player else { return }
            if msg["type"] as? String == "telemetry" {
                telemetry.apply(msg)
            } else if let kind = msg["kind"] as? String {
                onHaptic?(kind, max(0, min(1, msg["intensity"] as? Double ?? 0.6)))
            }
        default: break
        }
    }

    private func drive() {
        retryUntil = nil
        steering.recenter()
        state = .driving
    }

    private func tick() {
        if let retryUntil {
            guard now < retryUntil else { fail("重连超时，请重新扫码"); return }
            if socket == nil {
                if let seat, now >= retryAt { open(seat.address) }
                return
            }
        }
        guard now - lastPong < (receivedPairing || retryUntil != nil ? 4 : 30) else {
            connectionLost("连接超时，请重新扫码")
            return
        }
        guard receivedPairing else { return }
        sendControl()
        if now - pingTime >= 1 {
            pingTime = now
            pingID = millis
            send(["type": "ping", "clientTs": pingID])
        }
    }

    func setPedals(throttle: Bool, brake: Bool) {
        guard state == .driving, self.throttle != throttle || self.brake != brake else { return }
        let justPressed = throttle && !self.throttle || brake && !self.brake
        self.throttle = throttle
        self.brake = brake
        sendControl()
        if justPressed { onHaptic?("pedal", 1) }
    }

    func resetCar() { action("reset_car") }
    func cycleCamera() { action("cycle_camera") }
    func cycleHUD() { action("cycle_hud") }

    func setRearView(_ held: Bool) {
        guard state == .driving, held != rearView else { return }
        rearView = held
        action(held ? "rear_on" : "rear_off")
    }

    private func action(_ name: String) {
        guard state == .driving else { return }
        send(["type": "action", "action": name])
        if name != "rear_off" { onHaptic?("pedal", 1) }
    }

    private func control() -> [String: Any] {
        seq += 1
        var packet: [String: Any] = ["type": "control", "seq": seq, "ts": millis, "steer": steering.value,
                                     "throttle": throttle ? 1 : 0, "brake": brake ? 1 : 0]
        if let rtt { packet["rttMs"] = rtt }
        return packet
    }

    private func sendControl() {
        if state == .driving { send(control()) }
    }

    private func send(_ msg: [String: Any]) {
        guard let task = socket, let frame = Self.encode(msg) else { return }
        // The receive loop owns close handling so a failed send can't mask a server close code.
        task.send(frame) { _ in }
    }

    private static func encode(_ msg: [String: Any]) -> URLSessionWebSocketTask.Message? {
        guard let bytes = try? JSONSerialization.data(withJSONObject: msg) else { return nil }
        return .string(String(decoding: bytes, as: UTF8.self))
    }

    func suspend() {
        guard player != nil else {
            if socket != nil { disconnect("已暂停驾驶，请重新扫码连接") }
            return
        }
        stopSocket()
        state = .reconnecting
    }

    func resume() {
        guard state == .reconnecting, socket == nil, let seat else { return }
        retryUntil = now + 30
        open(seat.address)
    }

    func quit() {
        guard state == .driving, player != nil else { return }
        seat = nil
        stopSocket(quitting: true)
        disconnect("已退出双人比赛")
    }

    func scan() {
        disconnect("扫描电脑网页二维码")
        state = .scanning
    }

    func disconnect(_ reason: String = "已断开，可重新扫码") {
        stopSocket()
        state = .disconnected
        message = reason
        address = nil
        player = nil
        retryUntil = nil
        telemetry = RaceTelemetry()
    }

    private func stopSocket(quitting: Bool = false) {
        timer?.invalidate()
        timer = nil
        setRearView(false)
        throttle = false
        brake = false
        steering.recenter()
        rtt = nil
        receivedPairing = false
        guard let old = socket else { return }
        socket = nil
        // Only an explicit long press forfeits a duel. Backgrounding releases both pedals.
        let finalPacket = quitting ? ["type": "action", "action": "quit"] : control()
        if state == .driving, let frame = Self.encode(finalPacket) {
            old.send(frame) { _ in old.cancel(with: .normalClosure, reason: nil) }
        } else {
            old.cancel(with: .normalClosure, reason: nil)
        }
    }

    private func fail(_ reason: String) {
        disconnect(reason)
        state = .failed
    }
}
