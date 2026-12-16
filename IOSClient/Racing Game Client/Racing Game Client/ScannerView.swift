import AVFoundation
import SwiftUI

struct ScannerView: View {
    let race: RaceConnection
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var phase
    @State private var permission = AVCaptureDevice.authorizationStatus(for: .video)
    @State private var cameraError: String?
    @State private var manual = false
    @State private var address = ""
    @State private var scanError: String?
    @State private var lastRead: String?
    private var busy: Bool { race.state == .connecting || race.state == .waiting }

    var body: some View {
        GeometryReader { geometry in
            ZStack {
                Color.black
                if permission == .authorized, phase != .background {
                    CameraPreview { code in
                        guard race.state == .scanning, !manual, phase == .active, code != lastRead else { return }
                        lastRead = code
                        guard controllerAddress(code) != nil else {
                            scanError = "请扫描赛车网页中的配对二维码"
                            return
                        }
                        scanError = nil
                        race.connect(code)
                    } onError: { cameraError = $0 }
                }
                Color.black.opacity(0.28)
            }.ignoresSafeArea()
            HStack(spacing: 0) {
                GeometryReader { area in
                    let side = min(area.size.height - 56, area.size.width * 0.67)
                    ZStack {
                        RoundedRectangle(cornerRadius: 12)
                            .stroke(throttleGreen, lineWidth: 3).frame(width: side, height: side)
                        if permission != .authorized || cameraError != nil {
                            VStack {
                                Text(cameraError ?? "允许相机权限即可离线扫码")
                                if permission != .authorized {
                                    Button("允许使用相机") {
                                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                                    }.foregroundStyle(throttleGreen)
                                }
                            }.font(.system(size: 14))
                        }
                    }.frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("手机体感方向盘").font(.system(size: 25, weight: .bold))
                        Text("横握手机，扫描电脑上的单人或双人二维码。").font(.system(size: 15))
                        Text("左手刹车 / 倒车\n右手油门 · 转动手机转向")
                            .foregroundStyle(secondaryInk).font(.system(size: 13))
                        Text(scanError ?? race.message)
                            .foregroundStyle(race.state == .failed || scanError != nil ? brakeRed : throttleGreen)
                            .font(.system(size: 14)).padding(.top, 6)
                        if busy { ProgressView().tint(throttleGreen) }
                        Button("手动输入地址") { address = ""; manual = true }
                            .frame(maxWidth: .infinity, minHeight: 40)
                            .overlay(Capsule().stroke(secondaryInk.opacity(0.7))).disabled(busy)
                        if busy { Button("取消连接") { race.disconnect() }.foregroundStyle(brakeRed) }
                        if race.state == .failed || race.state == .disconnected {
                            Button("重新扫码") { scanError = nil; lastRead = nil; race.scan() }
                                .foregroundStyle(throttleGreen)
                        }
                        Text("手机和电脑需连接同一 Wi-Fi").font(.system(size: 11)).foregroundStyle(secondaryInk)
                    }.padding(22).frame(maxWidth: .infinity, minHeight: geometry.size.height, alignment: .leading)
                }
                .frame(width: min(310, geometry.size.width * 0.44))
                .background(panelInk.opacity(0.95).ignoresSafeArea(edges: [.top, .bottom, .trailing]))
            }
        }
        .foregroundStyle(.white).buttonStyle(.plain)
        .task {
            if permission == .notDetermined { _ = await AVCaptureDevice.requestAccess(for: .video) }
            permission = AVCaptureDevice.authorizationStatus(for: .video)
        }
        .onChange(of: phase) { _, next in
            if next == .active { permission = AVCaptureDevice.authorizationStatus(for: .video) }
        }
        .onChange(of: race.state) { _, next in
            if next == .scanning { lastRead = nil }
        }
        .alert("连接电脑", isPresented: $manual) {
            TextField("192.168.1.2:3000", text: $address)
                .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            Button("取消", role: .cancel) {}
            Button("连接") { scanError = nil; race.connect(address) }
                .disabled(address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        } message: {
            Text("输入电脑 IP:端口，或粘贴完整二维码 ws:// 地址。手动地址自动匹配当前网页房间。")
        }
    }
}
