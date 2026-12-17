import Foundation

@main @MainActor
struct ControllerTests {
    static func check(_ condition: Bool, _ description: String = "", line: UInt = #line) {
        if !condition {
            print("FAIL at line \(line) \(description)")
            exit(1)
        }
    }

    static func wait(_ message: String, until ready: () -> Bool) async throws {
        for _ in 0..<250 {
            if ready() { return }
            try await Task.sleep(for: .milliseconds(20))
        }
        check(false, message)
    }

    static func testProtocol() {
        let url = controllerAddress("ws://pc:3000?role=host&v=1&token=other&player=2")!
        check(!url.absoluteString.contains("token") && !url.absoluteString.contains("player"))
        check(url.path == "/ws" && url.absoluteString.contains("v=2"))
        check(controllerAddress("https://wrong") == nil)
        let seat = DuelSeat(address: url, paired: ["player": 1, "room": "abc", "token": "id"])!
        check(!seat.matches(url))
        check(seat.matches(controllerAddress("pc:3000?room=abc")!))
        for raw in ["pc:3001?room=abc", "other:3000?room=abc", "pc:3000?room=xyz", "wss://pc:3000?room=abc"] {
            check(!seat.matches(controllerAddress(raw)!))
        }
        var data = RaceTelemetry()
        for (result, label) in ["win":"胜利", "lose":"落败", "tie":"平局", "void":"本局无效"] {
            data.apply(["phase":"results", "result":result])
            check(data.headline == label)
        }
        data.apply(["phase":"racing"])
        check(data.headline == nil)
        print("PASS · URLs, credential scope and results")
    }

    static func testSteering() {
        for left in [false, true] {
            var wheel = Steering()
            func tilt(_ degrees: Double, _ t: Double) {
                let angle = degrees * .pi / 180
                let sign = left ? -1.0 : 1.0
                wheel.update(gravityX: sign * cos(angle), gravityY: sign * sin(angle),
                             notchOnLeft: left, timestamp: t)
            }
            tilt(35, 0)
            check(abs(wheel.value - 0.6) < 1e-8)
            tilt(35, 0.01)
            tilt(35, 0.02)
            check(abs(wheel.value - 0.84) < 1e-8)
            tilt(-1, 0.04)
            check(wheel.value == 0)
            wheel.recenter()
            tilt(-36, 0.1)
            check(abs(wheel.value + 0.6) < 1e-8)
            tilt(-19, 1.1)
            check(abs(wheel.value + 0.5) < 1e-8)
        }
        print("PASS · both landscape orientations, dead zone, recenter and time-based filtering")
    }

    static func main() async throws {
        testProtocol()
        testSteering()
        let endpoint = CommandLine.arguments[1]
        let room = endpoint + "?room=alpha"
        let p1 = RaceConnection(), p2 = RaceConnection(), extra = RaceConnection()
        var haptics = [String]()
        p1.onHaptic = { kind, _ in haptics.append(kind) }
        p1.connect(endpoint)
        try await wait("P1 pairing") { p1.player == 1 && p1.rtt != nil && !haptics.isEmpty }
        p2.connect(room)
        try await wait("P2 pairing") { p2.player == 2 && p2.telemetry.speed == 100 }
        check(haptics == ["go"] && p1.telemetry.speed == 50 && p1.telemetry.headline == "3")
        check(p1.telemetry.score == "1 : 2" && p1.telemetry.rank == 1 && p1.telemetry.laps == 4)
        for (id, text) in [("alpha","房间已满"), ("old","请更新应用"), ("expired","席位已失效")] {
            extra.connect(endpoint + "?room=" + id)
            try await wait("close " + id) { extra.state == .failed }
            check(extra.message.contains(text), extra.message)
        }
        extra.connect(endpoint + "?room=legacy")
        try await wait("legacy pairing") { extra.state == .driving && extra.telemetry.speed == 88 }
        check(extra.player == nil && extra.telemetry.lap == 4)
        extra.suspend()
        check(extra.state == .disconnected)
        print("PASS · pairing, per-player telemetry, haptics, close codes and legacy solo")
        p1.setPedals(throttle: true, brake: false)
        p1.cycleCamera()
        p1.setRearView(true)
        p1.setRearView(true)
        check(p1.rearView && p1.throttle)
        p1.setRearView(false)
        p1.cycleHUD()
        check(!p1.rearView && p1.throttle)
        p1.setPedals(throttle: true, brake: true)
        p1.setPedals(throttle: false, brake: false)
        try await Task.sleep(for: .milliseconds(550))
        p1.setPedals(throttle: true, brake: false)
        p1.setRearView(true)
        p1.suspend()
        check(!p1.throttle && !p1.rearView && p1.state == .reconnecting)
        p1.resume()
        try await wait("foreground resume") { p1.telemetry.status == "开始 2" }
        p1.resetCar()
        try await wait("automatic retry") { p1.telemetry.status == "开始 3" }
        p1.disconnect()
        p1.connect(room)
        try await wait("manual rescan") { p1.telemetry.status == "开始 4" }
        p1.quit()
        try await Task.sleep(for: .milliseconds(150))
        p1.connect(room)
        try await wait("after quit") { p1.telemetry.status == "开始 5" }
        p1.resetCar()
        try await wait("host closed") { p1.message.contains("已返回大厅") && p2.message.contains("已返回大厅") }
        p1.connect(room)
        try await wait("cleared seat") { p1.state == .waiting }
        p1.disconnect()
        print("PASS · foreground, retry, rescan, quit and host closure")
    }
}
