import Foundation
import Observation

enum PairingState { case scanning, connecting, waiting, driving, failed }

func controllerAddress(_ raw: String) -> URL? {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty, !trimmed.contains(where: { $0.isWhitespace }),
          var parts = URLComponents(string: trimmed.contains("://") ? trimmed : "ws://" + trimmed),
          ["ws", "wss"].contains(parts.scheme?.lowercased() ?? ""),
          let host = parts.host, !host.isEmpty,
          parts.user == nil, parts.password == nil, parts.fragment == nil,
          parts.port.map({ (1...65535).contains($0) }) ?? true else { return nil }
    if parts.path.isEmpty || parts.path == "/" { parts.path = "/ws" }
    var query = (parts.queryItems ?? []).filter { $0.name != "role" }
    if query.first(where: { $0.name == "room" })?.value?.isEmpty != false {
        query.removeAll { $0.name == "room" }
        query.append(URLQueryItem(name: "room", value: "latest"))
    }
    query.append(URLQueryItem(name: "role", value: "controller"))
    parts.queryItems = query
    return parts.url
}

@MainActor @Observable
final class RaceConnection {
    private(set) var state = PairingState.scanning
    private(set) var message = "扫描电脑网页二维码"
    private(set) var speed = 0
    private(set) var lap = 1
    private(set) var rtt: Int?
    private(set) var throttle = false
    private(set) var brake = false
    var steering = Steering()
    var onHaptic: ((String, Double) -> Void)?

    @ObservationIgnored private var socket: URLSessionWebSocketTask?
    @ObservationIgnored private var timer: Timer?
    private var seq = 0
    private var pingID: Int64 = 0
    private var pingTime = 0.0
    private var lastPong = 0.0
    private var receivedPairing = false
    private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }
    private var millis: Int64 { Int64(Date().timeIntervalSince1970 * 1000) }

    func connect(_ address: String) {
        disconnect()
        guard let url = controllerAddress(address) else {
            state = .failed
            message = "地址无效，请输入 IP:端口 或完整 ws:// 地址"
            return
        }
        state = .connecting
        message = "正在连接电脑…"
        let task = URLSession.shared.webSocketTask(with: URLRequest(url: url, timeoutInterval: 25))
        task.maximumMessageSize = 8192
        socket = task
        receivedPairing = false
        pingTime = 0
        lastPong = now
        task.resume()
        Task { [weak self] in
            do {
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
                self?.fail(task.closeCode.rawValue == 4001 ? "另一台手机已接管，请重新扫码" : "连接已断开，请确认同一 Wi-Fi 和本地网络权限后重试")
            }
        }
        let heartbeat = Timer(timeInterval: 0.02, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        RunLoop.main.add(heartbeat, forMode: .common)
        timer = heartbeat
    }

    private func receive(_ msg: [String: Any]) {
        switch msg["type"] as? String {
        case "paired", "host_connected":
            receivedPairing = true
            lastPong = now
            if msg["type"] as? String == "paired", msg["hostConnected"] as? Bool != true {
                state = .waiting
                message = "等待电脑打开赛车网页…"
            } else if state != .driving {
                steering.recenter()
                state = .driving
            }
        case "host_disconnected":
            disconnect("电脑网页已断开，请重新扫码")
        case "pong":
            if msg["clientTs"] as? Int64 == pingID {
                lastPong = now
                rtt = Int((lastPong - pingTime) * 1000)
            }
        case "telemetry":
            if let kmh = msg["speedKmh"] as? Double, let rounded = Int(exactly: kmh.rounded()) {
                speed = rounded
            }
            lap = max(1, msg["lap"] as? Int ?? 1)
        case "haptic":
            if state == .driving, let kind = msg["kind"] as? String {
                onHaptic?(kind, max(0, min(1, msg["intensity"] as? Double ?? 0.6)))
            }
        default: break
        }
    }

    private func tick() {
        guard now - lastPong < (receivedPairing ? 4 : 30) else {
            fail("连接超时，请重新扫码")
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

    func resetCar() {
        guard state == .driving else { return }
        send(["type": "action", "action": "reset_car"])
        onHaptic?("pedal", 1)
    }

    private func control() -> [String: Any] {
        seq += 1
        return ["type": "control", "seq": seq, "ts": millis, "steer": steering.value,
                "throttle": throttle ? 1 : 0, "brake": brake ? 1 : 0]
    }

    private func sendControl() {
        if state == .driving { send(control()) }
    }

    private func send(_ msg: [String: Any]) {
        guard let task = socket, let frame = Self.encode(msg) else { return }
        task.send(frame) { [weak self] error in
            if error != nil {
                Task { @MainActor in
                    guard self?.socket === task else { return }
                    self?.fail("连接已断开，请重新扫码")
                }
            }
        }
    }

    private static func encode(_ msg: [String: Any]) -> URLSessionWebSocketTask.Message? {
        guard let bytes = try? JSONSerialization.data(withJSONObject: msg) else { return nil }
        return .string(String(decoding: bytes, as: UTF8.self))
    }

    func disconnect(_ reason: String = "已断开，可重新扫码") {
        timer?.invalidate()
        timer = nil
        throttle = false
        brake = false
        steering.recenter()
        if let old = socket {
            if state == .driving, let neutral = Self.encode(control()) {
                old.send(neutral) { _ in old.cancel(with: .normalClosure, reason: nil) }
            } else { old.cancel(with: .normalClosure, reason: nil) }
        }
        socket = nil
        state = .scanning
        message = reason
        speed = 0
        lap = 1
        rtt = nil
    }

    private func fail(_ reason: String) {
        disconnect(reason)
        state = .failed
    }
}
