import SwiftUI
import AVFoundation

extension Color {
    init(rgb: Int) {
        self.init(red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
    }
    static let base = Color(rgb: 0x141619)
    static let plate = Color(rgb: 0x1D2024)
    static let raised = Color(rgb: 0x2A2E33)
    static let accent = Color(rgb: 0x72E5C1)
    static let ink = Color(rgb: 0x0C2721)
    static let muted = Color(rgb: 0xA2A9B3)
    static let faint = Color(rgb: 0x808893)
    static let warn = Color(rgb: 0xFF9889)
    static let edge = Color.white.opacity(0.09)
}
struct ActionStyle: ButtonStyle {
    var primary = false
    var compact = false
    @Environment(\.isEnabled) private var enabled
    @ViewState private var hover = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: compact ? 12 : 14, weight: .semibold))
            .foregroundStyle(primary ? Color.ink : Color.white)
            .padding(.horizontal, compact ? 13 : 19)
            .frame(height: compact ? 33 : 42)
            .background(primary ? Color.accent : Color.raised, in: RoundedRectangle(cornerRadius: 9))
            .brightness(configuration.isPressed ? -0.09 : (hover && enabled ? 0.055 : 0))
            .opacity(enabled ? 1 : 0.36)
            .onHover { hover = $0 }
    }
}

struct IconButton: View {
    let symbol: String
    let title: String
    var size: CGFloat = 13
    var action: () -> Void
    @Environment(\.isEnabled) private var enabled
    @ViewState private var hover = false
    var body: some View {
        Button(action: action) {
            Image(systemName: symbol).font(.system(size: size, weight: .medium))
                .foregroundStyle(enabled ? (hover ? Color.white : Color.muted) : Color.faint.opacity(0.4))
                .frame(width: 26, height: 26)
                .background(hover && enabled ? Color.white.opacity(0.1) : Color.clear, in: RoundedRectangle(cornerRadius: 6))
                .contentShape(Rectangle())
        }.buttonStyle(.plain).help(title).accessibilityLabel(title).onHover { hover = $0 }
    }
}
struct Mark: View {
    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 7).fill(Color.accent)
            Image(systemName: "play.rectangle.on.rectangle.fill")
                .font(.system(size: 18, weight: .bold)).foregroundStyle(Color.ink)
        }.frame(width: 32,height: 32)
    }
}

struct ImportArt: View {
    var body: some View {
        ZStack {
            Circle().fill(RadialGradient(colors: [Color.accent.opacity(0.12), .clear], center: .center, startRadius: 5, endRadius: 126)).frame(width: 260,height: 260)
            RoundedRectangle(cornerRadius: 15).fill(LinearGradient(colors: [Color(rgb: 0xC7B5FA),Color(rgb: 0x6553B6)], startPoint: .top, endPoint: .bottom))
                .frame(width: 125,height: 89).rotationEffect(.degrees(-15)).offset(x:-14,y:-6)
            ZStack {
                RoundedRectangle(cornerRadius: 14).fill(LinearGradient(colors: [Color(rgb: 0x9BF4D8), Color(rgb: 0x58CBAF)], startPoint: .topLeading, endPoint: .bottomTrailing))
                VStack(spacing: 6) {
                    perforations
                    ZStack {
                        RoundedRectangle(cornerRadius: 5).fill(Color(rgb: 0x20524D))
                        Image(systemName: "play.fill").font(.system(size: 28, weight: .bold)).foregroundStyle(Color.accent).offset(x: 2)
                    }
                    perforations
                }.padding(8)
            }.frame(width: 133,height: 93).rotationEffect(.degrees(7)).offset(x: 10, y: 9)
                .shadow(color: .black.opacity(0.25), radius: 10,y: 8)
            Image(systemName: "plus").font(.system(size: 19, weight: .bold)).foregroundStyle(Color.ink)
                .frame(width: 37,height: 37).background(.white, in: Circle())
                .overlay(Circle().stroke(Color.plate,lineWidth: 4)).offset(x: 68, y: 47)
            Image(systemName: "sparkle").font(.system(size: 20)).foregroundStyle(Color.accent).offset(x: 92,y: -45)
            Image(systemName: "sparkle").font(.system(size: 12)).foregroundStyle(Color(rgb: 0xB6A4ED)).offset(x: -99,y: 28)
        }.frame(width: 220,height: 144).accessibilityHidden(true)
    }
    var perforations: some View {
        HStack(spacing: 7) { ForEach(0..<8) { _ in RoundedRectangle(cornerRadius: 1.5).fill(Color.ink.opacity(0.86)).frame(width: 8,height: 5) } }
    }
}

struct VideoSurface: NSViewRepresentable {
    var player: AVPlayer
    final class Surface: NSView {
        override func makeBackingLayer() -> CALayer {
            let layer = AVPlayerLayer()
            layer.videoGravity = .resizeAspect
            return layer
        }
    }
    func makeNSView(context: Context) -> Surface {
        let view = Surface()
        view.wantsLayer = true
        (view.layer as? AVPlayerLayer)?.player = player
        return view
    }
    func updateNSView(_ view: Surface, context: Context) {
        (view.layer as? AVPlayerLayer)?.player = player
    }
}

// Select the property wrapper on command-line toolchains without SwiftUIMacros.
typealias ViewState<Value> = SwiftUI.State<Value>
