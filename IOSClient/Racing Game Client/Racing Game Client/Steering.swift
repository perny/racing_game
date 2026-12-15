import Foundation

/// Core Motion reports gravity (down) in portrait device coordinates.
struct Steering {
    private(set) var degrees = 0.0
    private(set) var value = 0.0
    private var absolute: Double?
    private var center = 0.0

    mutating func update(gravityX: Double, gravityY: Double, notchOnLeft: Bool) {
        guard gravityX.isFinite, gravityY.isFinite, hypot(gravityX, gravityY) >= 0.15 else { return }
        let sign = notchOnLeft ? -1.0 : 1.0
        let angle = atan2(sign * gravityY, sign * gravityX) * 180 / .pi
        absolute = angle
        degrees = (angle - center + 540).truncatingRemainder(dividingBy: 360) - 180
        let magnitude = max(0, min(1, (abs(degrees) - 1) / 34))
        let target = degrees < 0 ? -magnitude : magnitude
        value = magnitude == 0 ? 0 : value + 0.6 * (target - value)
    }

    mutating func recenter() {
        center = absolute ?? 0
        degrees = 0
        value = 0
    }
}
