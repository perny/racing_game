import AVFoundation
import SwiftUI

private final class CaptureDriver: @unchecked Sendable {
    // Configure, start and stop the session exclusively on this queue.
    let session = AVCaptureSession()
    let queue = DispatchQueue(label: "racing.camera", qos: .userInitiated)
}

struct CameraPreview: UIViewControllerRepresentable {
    var onCode: (String) -> Void
    var onError: (String) -> Void

    func makeUIViewController(context: Context) -> QRViewController {
        let controller = QRViewController()
        controller.onCode = onCode
        controller.onError = onError
        return controller
    }

    func updateUIViewController(_ controller: QRViewController, context: Context) {
        controller.onCode = onCode
        controller.onError = onError
    }

    static func dismantleUIViewController(_ controller: QRViewController, coordinator: ()) {
        controller.stop()
    }
}

final class QRViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var onCode: ((String) -> Void)?
    var onError: ((String) -> Void)?
    private let driver = CaptureDriver()
    private lazy var preview = AVCaptureVideoPreviewLayer(session: driver.session)

    override func viewDidLoad() {
        super.viewDidLoad()
        preview.videoGravity = .resizeAspectFill
        view.layer.addSublayer(preview)
        let driver = driver
        driver.queue.async { [weak self] in
            guard let self else { return }
            let session = driver.session
            let output = AVCaptureMetadataOutput()
            // QR capture needs only video; leave the game’s feedback session alone.
            session.usesApplicationAudioSession = false
            session.beginConfiguration()
            guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
                  let input = try? AVCaptureDeviceInput(device: camera),
                  session.canAddInput(input) else {
                session.commitConfiguration()
                Task { @MainActor in self.onError?("相机无法启动，可手动输入电脑地址连接") }
                return
            }
            session.addInput(input)
            guard session.canAddOutput(output) else {
                session.commitConfiguration()
                Task { @MainActor in self.onError?("此设备无法扫码，可手动连接") }
                return
            }
            session.addOutput(output)
            output.setMetadataObjectsDelegate(self, queue: .main)
            output.metadataObjectTypes = [.qr]
            session.commitConfiguration()
            session.startRunning()
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview.frame = view.bounds
        let angle: CGFloat = view.window?.windowScene?.interfaceOrientation == .landscapeLeft ? 180 : 0
        if let link = preview.connection, link.isVideoRotationAngleSupported(angle) {
            link.videoRotationAngle = angle
        }
    }

    func stop() {
        onCode = nil
        onError = nil
        let driver = driver
        driver.queue.async { driver.session.stopRunning() }
    }

    nonisolated func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject],
                                    from connection: AVCaptureConnection) {
        if let raw = (metadataObjects.first as? AVMetadataMachineReadableCodeObject)?.stringValue {
            MainActor.assumeIsolated { onCode?(raw) }
        }
    }
}
