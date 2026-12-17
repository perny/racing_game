import SwiftUI

let brakeRed = Color(red: 1, green: 0.353, blue: 0.4)
let throttleGreen = Color(red: 0.337, green: 0.929, blue: 0.627)
let panelInk = Color(red: 0.063, green: 0.09, blue: 0.129)
let secondaryInk = Color(red: 0.72, green: 0.78, blue: 0.84)

private struct PedalSurface: UIViewRepresentable {
    let changed: (Bool, Bool) -> Void

    final class Surface: UIView {
        var changed: ((Bool, Bool) -> Void)?
        private var fingers = Set<UITouch>()
        private func publish() {
            let x = fingers.map { $0.location(in: self).x }
            changed?(x.contains { $0 >= bounds.midX }, x.contains { $0 < bounds.midX })
        }
        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
            fingers.formUnion(touches)
            publish()
        }
        override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) { publish() }
        override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
            fingers.subtract(touches)
            publish()
        }
        override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
            fingers.subtract(touches)
            publish()
        }
    }

    func makeUIView(context: Context) -> Surface {
        let surface = Surface()
        surface.isMultipleTouchEnabled = true
        surface.changed = changed
        return surface
    }
    func updateUIView(_ view: Surface, context: Context) { view.changed = changed }
    static func dismantleUIView(_ view: Surface, coordinator: ()) { view.changed?(false, false) }
}

private struct PedalPanel: View {
    let isBrake: Bool
    let pressed: Bool
    let duel: Bool
    private var accent: Color { isBrake ? brakeRed : throttleGreen }

    var body: some View {
        ZStack {
            LinearGradient(colors: [panelInk, accent.opacity(pressed ? 0.40 : 0.10)],
                           startPoint: .top, endPoint: .bottom)
            Canvas { ctx, size in
                var path = Path()
                for index in 0..<6 {
                    let y = size.height * 0.66 + CGFloat(index) * 15
                    path.move(to: CGPoint(x: size.width * 0.16, y: y))
                    path.addLine(to: CGPoint(x: size.width * 0.84, y: y))
                }
                ctx.stroke(path, with: .color(accent.opacity(pressed ? 0.25 : 0.09)), lineWidth: 3)
            }
            VStack(spacing: 3) {
                Text(isBrake ? "刹车" : "油门").font(.system(size: 44, weight: .bold))
                Text(isBrake ? "BRAKE" : "THROTTLE").tracking(3).font(.system(size: 13))
                Text(pressed ? "按住中" : (isBrake ? "停稳后继续按住 0.3 秒倒车" : "长按加速 · 松手滑行"))
                    .font(.system(size: 13)).foregroundStyle(.white).padding(.top, 10)
            }.foregroundStyle(accent)
                .padding(.top, duel ? 0 : 40)
                .padding(isBrake ? .trailing : .leading, duel ? 76 : 0)
                .minimumScaleFactor(0.7).lineLimit(1)
        }.animation(.easeOut(duration: 0.12), value: pressed)
    }
}

struct ViewControls: View {
    let race: RaceConnection
    @GestureState private var pressing = false

    var body: some View {
        HStack(spacing: 4) {
            Button(action: race.cycleCamera) { label("视角") }
            VStack(spacing: 1) {
                Text("后视")
                Text("按住").font(.system(size: 10))
            }
            .frame(width: 48, height: 44)
            .foregroundStyle(race.rearView ? panelInk : Color.white)
            .background(race.rearView ? throttleGreen : Color.white.opacity(0.09), in: RoundedRectangle(cornerRadius: 10))
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0).updating($pressing) { _, held, _ in held = true })
            // GestureState resets on both release and system cancellation.
            .onChange(of: pressing) { _, held in race.setRearView(held) }
            .onDisappear { race.setRearView(false) }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(race.rearView ? "恢复驾驶视角" : "后视")
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { race.setRearView(!race.rearView) }
            Button(action: race.cycleHUD) { label("HUD") }.accessibilityLabel("切换仪表显示")
        }.font(.system(size: 14, weight: .semibold))
    }

    private func label(_ title: String) -> some View {
        Text(title).frame(width: 48, height: 44)
            .background(.white.opacity(0.09), in: RoundedRectangle(cornerRadius: 10))
            .contentShape(Rectangle())
    }
}

struct ControllerView: View {
    let race: RaceConnection
    let hasMotion: Bool

    var body: some View {
        ZStack {
            ZStack {
                Color(red: 0.035, green: 0.051, blue: 0.075)
                HStack(spacing: 0) {
                    PedalPanel(isBrake: true, pressed: race.brake, duel: race.player != nil)
                    PedalPanel(isBrake: false, pressed: race.throttle, duel: race.player != nil)
                }
                Rectangle().fill(secondaryInk.opacity(0.3)).frame(width: 1)
                if race.state == .driving {
                    PedalSurface { race.setPedals(throttle: $0, brake: $1) }
                }
            }.ignoresSafeArea()
            if let player = race.player {
                DuelDashboard(race: race, player: player, hasMotion: hasMotion)
            } else {
                solo
            }
        }.foregroundStyle(.white).buttonStyle(.plain)
    }

    private var solo: some View {
        VStack {
            VStack(spacing: 0) {
                HStack(spacing: 12) {
                    VStack(spacing: 1) {
                        Text("\(race.telemetry.speed) km/h").font(.system(size: 19, weight: .bold))
                        Text("\(race.rtt.map { "\($0) ms" } ?? "测速中")  ·  第 \(race.telemetry.lap) 圈")
                            .font(.system(size: 12)).foregroundStyle(secondaryInk)
                    }.monospacedDigit().frame(width: 122)
                    ViewControls(race: race)
                    Button("回正") { race.steering.recenter(); race.onHaptic?("pedal", 1) }
                    Button("回起点") { race.resetCar() }
                    Button("断开重扫") { race.disconnect() }.foregroundStyle(Color.pink)
                }.font(.system(size: 14)).lineLimit(1).minimumScaleFactor(0.75).padding(.vertical, 5)
                SteeringBar(steering: race.steering).frame(width: 280)
            }
            .padding(.horizontal, 14).padding(.bottom, 7)
            .background(panelInk.opacity(0.95), in: RoundedRectangle(cornerRadius: 18))
            .padding(.top, 8)
            Spacer()
            Text(hasMotion ? "横握手机像方向盘一样左右转动 · 双指同按时刹车优先" : "此设备没有姿态传感器，无法体感转向")
                .font(.system(size: 13)).padding(.bottom, 8).allowsHitTesting(false)
        }
    }
}

struct SteeringBar: View {
    let steering: Steering
    var accent: Color? = nil

    var body: some View {
        HStack(spacing: 10) {
            Text("左")
            Canvas { ctx, size in
                let mid = size.height / 2
                ctx.fill(Path(CGRect(x: 0, y: mid - 1.5, width: size.width, height: 3)),
                         with: .color(secondaryInk.opacity(0.4)))
                ctx.fill(Path(CGRect(x: size.width / 2, y: 0, width: 1, height: size.height)), with: .color(.white))
                let x = size.width * (0.5 + 0.45 * steering.value)
                if let accent {
                    let left = min(x, size.width / 2)
                    let span = abs(x - size.width / 2)
                    ctx.fill(Path(CGRect(x: left, y: mid - 1.5, width: span, height: 3)), with: .color(accent))
                }
                ctx.fill(Path(ellipseIn: CGRect(x: x - 5, y: mid - 5, width: 10, height: 10)),
                         with: .color(accent ?? (steering.value < 0 ? brakeRed : throttleGreen)))
            }.frame(height: 14)
            if accent != nil { Text("右") }
            else { Text("右  \(Int(steering.degrees.rounded()))°").monospacedDigit() }
        }.font(.system(size: 11)).foregroundStyle(secondaryInk)
    }
}
