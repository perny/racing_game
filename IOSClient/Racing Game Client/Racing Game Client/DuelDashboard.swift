import SwiftUI

private let playerRed = Color(red: 1, green: 98/255, blue: 93/255)
private let playerBlue = Color(red: 98/255, green: 180/255, blue: 1)

private struct HoldAction: View {
    let title: String
    let action: () -> Void
    @State private var pressing = false

    var body: some View {
        VStack(spacing: 2) {
            Text(title).fontWeight(.semibold)
            Text("长按").font(.system(size: 10)).foregroundStyle(secondaryInk)
        }
        .frame(width: 52, height: 44)
        .background(.white.opacity(pressing ? 0.18 : 0.06), in: RoundedRectangle(cornerRadius: 10))
        .overlay(alignment: .bottomLeading) {
            Capsule().frame(width: pressing ? 52 : 0, height: 3)
                .animation(.linear(duration: pressing ? 0.8 : 0), value: pressing)
        }
        .contentShape(Rectangle())
        .onLongPressGesture(minimumDuration: 0.8, perform: action, onPressingChanged: { pressing = $0 })
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { action() }
    }
}

struct DuelDashboard: View {
    let race: RaceConnection
    let player: Int
    let hasMotion: Bool

    private var accent: Color { player == 1 ? playerRed : playerBlue }
    private var data: RaceTelemetry { race.telemetry }
    private var retrying: Bool { race.state == .reconnecting }

    var body: some View {
        if retrying {
            ZStack {
                Color(red: 0.035, green: 0.051, blue: 0.075).ignoresSafeArea()
                VStack(spacing: 14) {
                    Text("P\(player)").font(.system(size: 22, weight: .heavy)).foregroundStyle(accent)
                    Text("重连中").font(.system(size: 36, weight: .bold))
                    ProgressView().tint(accent)
                    Text("请保持与电脑连接同一 Wi-Fi").foregroundStyle(secondaryInk)
                    Button("返回扫码") { race.disconnect("重扫本局二维码可尝试重连") }
                        .buttonStyle(.bordered)
                }
            }
        } else {
            GeometryReader { area in
                let compact = area.size.height < 350 || area.size.width < 650
                ZStack {
                    VStack {
                        header
                        Spacer()
                        footer.allowsHitTesting(false)
                    }.padding(.vertical, 8)
                    instruments(compact: compact)
                        .frame(width: area.size.width * 0.31)
                        .background(panelInk, in: RoundedRectangle(cornerRadius: 20))
                        .allowsHitTesting(false)
                }
                .frame(maxWidth: .infinity)
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.72)
            }
        }
    }

    private var header: some View {
        HStack(spacing: 10) {
            VStack(spacing: 1) {
                Text("P\(player)").font(.system(size: 21, weight: .heavy)).foregroundStyle(accent)
                Text(race.rtt.map { "\($0) ms" } ?? "测速中").font(.system(size: 12)).foregroundStyle(secondaryInk)
            }.frame(width: 56)
            VStack(spacing: 2) {
                Text(data.rank.map { "第 \($0) 名" } ?? "第 – 名")
                Text(data.laps > 0 ? "\(min(data.lap, data.laps))/\(data.laps) 圈" : "–/– 圈")
                    .font(.system(size: 13)).foregroundStyle(secondaryInk)
            }.frame(width: 56)
            ViewControls(race: race)
            Button("回正") { race.steering.recenter(); race.onHaptic?("pedal", 1) }
                .frame(width: 44, height: 44)
            HoldAction(title: "复位", action: race.resetCar)
            HoldAction(title: "退出", action: race.quit).foregroundStyle(playerRed)
        }
        .font(.system(size: 15, weight: .medium))
        .padding(.horizontal, 14).padding(.vertical, 6)
        .background(panelInk.opacity(0.96), in: RoundedRectangle(cornerRadius: 18))
    }

    private func instruments(compact: Bool) -> some View {
        VStack(spacing: 4) {
            if let title = data.headline {
                Text(title)
                    .font(.system(size: data.phase == "countdown" ? (compact ? 50 : 64) : (compact ? 28 : 34), weight: .heavy))
                    .foregroundStyle(accent)
                    .frame(height: compact ? 62 : 84)
            } else {
                Text(String(data.speed)).font(.system(size: compact ? 50 : 64, weight: .heavy, design: .rounded))
                Text("km/h").font(.system(size: 14, weight: .semibold)).foregroundStyle(secondaryInk)
            }
            if hasMotion {
                SteeringBar(steering: race.steering, accent: accent).padding(.top, 8)
            } else {
                Text("无法体感转向").font(.system(size: 12)).foregroundStyle(playerRed)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, compact ? 8 : 14)
    }

    private var footer: some View {
        VStack(spacing: 2) {
            Text(data.status.isEmpty ? "等待电脑发车" : data.status)
                .font(.system(size: 17, weight: .bold))
            HStack(spacing: 12) {
                Text("P1").foregroundStyle(playerRed)
                Text(data.score)
                Text("P2").foregroundStyle(playerBlue)
            }.font(.system(size: 15, weight: .bold))
        }
        .padding(.horizontal, 20).padding(.vertical, 6)
        .background(panelInk.opacity(0.96), in: RoundedRectangle(cornerRadius: 16))
    }
}
