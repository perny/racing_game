import CoreMotion
import SwiftUI

@MainActor
private final class Hardware {
    let motion = CMMotionManager()
    private let haptics = RaceHaptics()

    func start(_ race: RaceConnection) {
        UIApplication.shared.isIdleTimerDisabled = true
        race.onHaptic = { [weak self] kind, strength in self?.haptics.play(kind, strength: strength) }
        guard motion.isDeviceMotionAvailable, !motion.isDeviceMotionActive else { return }
        motion.deviceMotionUpdateInterval = 0.02
        motion.startDeviceMotionUpdates(to: .main) { [weak race] sample, _ in
            guard let sample else { return }
            let gravity = sample.gravity
            MainActor.assumeIsolated {
                guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
                    .first(where: { $0.activationState == .foregroundActive }),
                      scene.interfaceOrientation.isLandscape else { return }
                race?.steering.update(gravityX: gravity.x, gravityY: gravity.y,
                                      notchOnLeft: scene.interfaceOrientation == .landscapeRight,
                                      timestamp: sample.timestamp)
            }
        }
    }

    func stop() {
        UIApplication.shared.isIdleTimerDisabled = false
        motion.stopDeviceMotionUpdates()
        haptics.stop()
    }
}

struct ContentView: View {
    @Environment(\.scenePhase) private var phase
    @State private var race = RaceConnection()
    @State private var hardware = Hardware()

    var body: some View {
        Group {
            if race.state == .driving || race.state == .reconnecting {
                ControllerView(race: race, hasMotion: hardware.motion.isDeviceMotionAvailable)
            } else {
                ScannerView(race: race)
            }
        }
        .preferredColorScheme(.dark)
        .statusBarHidden()
        .persistentSystemOverlays(.hidden)
        .onChange(of: phase, initial: true) { _, next in
            if next == .active {
                hardware.start(race)
                race.resume()
            } else {
                hardware.stop()
                // The local-network permission prompt temporarily makes the app inactive during pairing.
                if race.state == .driving || next == .background {
                    race.suspend()
                }
            }
        }
    }
}
