import AudioToolbox
import CoreHaptics
import OSLog

@MainActor
final class RaceHaptics {
    private let log = Logger(subsystem: "com.perny.Racing-Game-Client", category: "Haptics")
    private var engine: CHHapticEngine?
    private var lastImpact = -1.0

    private func prepare() throws -> CHHapticEngine {
        if let engine {
            try engine.start()
            return engine
        }
        let next = try CHHapticEngine()
        next.playsHapticsOnly = true
        next.isAutoShutdownEnabled = true
        // Players are created per event, so the next press can recover from resets or interruptions.
        next.resetHandler = { [log] in log.info("Haptic engine reset") }
        next.stoppedHandler = { [log] reason in log.debug("Haptic engine stopped: \(reason.rawValue)") }
        try next.start()
        engine = next
        return next
    }

    func play(_ kind: String, strength: Double) {
        let intensity = Float(max(0, min(1, strength)))
        let events: [CHHapticEvent]
        switch kind {
        case "pedal":
            events = [pulse(intensity: 0.95, sharpness: 0.65, duration: 0.045)]
        case "lap", "lap_complete":
            events = [pulse(intensity: 0.85, sharpness: 0.6, duration: 0.045),
                      pulse(intensity: 1, sharpness: 0.7, duration: 0.06, at: 0.12)]
        case "go":
            events = [pulse(intensity: 1, sharpness: 0.95, duration: 0.14)]
        case "win":
            events = [pulse(intensity: 0.65, sharpness: 0.45, duration: 0.05),
                      pulse(intensity: 0.85, sharpness: 0.7, duration: 0.06, at: 0.12),
                      pulse(intensity: 1, sharpness: 0.95, duration: 0.16, at: 0.25)]
        case "lose":
            events = [pulse(intensity: 0.9, sharpness: 0.2, duration: 0.26)]
        case "wall_hit":
            let now = ProcessInfo.processInfo.systemUptime
            guard now - lastImpact >= 0.1 else { return }
            lastImpact = now
            events = [pulse(intensity: 0.55 + 0.45 * intensity, sharpness: 0.3,
                            duration: 0.055 + 0.075 * Double(intensity))]
        default: return
        }
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else {
            AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
            return
        }
        do {
            let pattern = try CHHapticPattern(events: events, parameters: [])
            let player = try prepare().makePlayer(with: pattern)
            try player.start(atTime: CHHapticTimeImmediate)
            log.debug("Scheduled \(kind, privacy: .public) feedback")
        } catch {
            log.error("Haptic playback failed: \(error.localizedDescription, privacy: .public)")
            stop()
            AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        }
    }

    private func pulse(intensity: Float, sharpness: Float, duration: Double, at time: Double = 0) -> CHHapticEvent {
        CHHapticEvent(eventType: .hapticContinuous, parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness)
        ], relativeTime: time, duration: duration)
    }

    func stop() {
        engine?.stop(completionHandler: nil)
        engine = nil
    }
}
