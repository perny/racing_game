import Foundation

/// Core Motion reports gravity (down) in portrait device coordinates.
struct Steering {
    private(set) var degrees = 0.0
    private(set) var value = 0.0
    private var absolute: Double?
    private var center = 0.0

    private var lastSample: TimeInterval?

    mutating func update(gravityX: Double, gravityY: Double, notchOnLeft: Bool, timestamp: TimeInterval) {
        guard timestamp.isFinite, gravityX.isFinite, gravityY.isFinite, hypot(gravityX, gravityY) >= 0.15 else { return }
        let dt = lastSample.map { max(0, timestamp - $0) } ?? 0.02
        lastSample = timestamp
        let alpha = 1 - pow(0.4, dt / 0.02)
        let sign = notchOnLeft ? -1.0 : 1.0
        let angle = atan2(sign * gravityY, sign * gravityX) * 180 / .pi
        absolute = angle
        degrees = (angle - center + 540).truncatingRemainder(dividingBy: 360) - 180
        let magnitude = max(0, min(1, (abs(degrees) - 1) / 34))
        let target = degrees < 0 ? -magnitude : magnitude
        value = magnitude == 0 ? 0 : value + alpha * (target - value)
    }

    mutating func recenter() {
        lastSample = nil
        center = absolute ?? 0
        degrees = 0
        value = 0
    }
}
