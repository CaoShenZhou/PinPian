import SwiftUI
import UniformTypeIdentifiers

struct ClipRow: View {
    let clip: Clip
    let number: Int
    @EnvironmentObject var model: Workspace
    @ViewState private var hover = false
    var selected: Bool { model.selected == clip.id }
    var body: some View {
        HStack(spacing: 10) {
            Text("\(number)").font(.system(size: 12,weight: .medium)).monospacedDigit()
                .foregroundStyle(selected ? Color.accent : Color.faint).frame(minWidth: 16)
            ZStack {
                Color.black
                if let thumb = clip.thumbnail {
                    Image(nsImage: thumb).resizable().aspectRatio(contentMode: .fill)
                } else { Image(systemName: "film").foregroundStyle(Color.faint) }
            }.frame(width: 74,height: 52).clipShape(RoundedRectangle(cornerRadius: 6))
            VStack(alignment: .leading,spacing: 7) {
                Text(clip.name).font(.system(size: 13, weight: .medium)).lineLimit(1).truncationMode(.middle)
                if clip.problem != nil {
                    Label("请检查时间",systemImage: "exclamationmark.circle").foregroundStyle(Color.warn).font(.system(size: 12))
                } else {
                    Text(clip.lower == 0 && clip.upper == clip.duration ? "\(secondsText(clip.duration)) 秒" : "\(clip.start) – \(clip.end) 秒")
                        .font(.system(size: 12)).monospacedDigit().foregroundStyle(selected ? Color.accent : Color.muted).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            if selected || hover {
                VStack(spacing: 0) {
                    IconButton(symbol: "chevron.up", title: "上移",size: 11) { model.changeOrder(clip.id, by: -1) }.disabled(number == 1)
                    IconButton(symbol: "chevron.down", title: "下移",size: 11) { model.changeOrder(clip.id, by: 1) }.disabled(number == model.clips.count)
                }
                IconButton(symbol: "xmark", title: "从列表移除", size: 11) { model.remove(clip.id) }
            }
        }.padding(10).frame(height: 76)
            .background(selected ? Color.accent.opacity(0.09) : hover ? Color.raised : Color.clear, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(selected ? Color.accent.opacity(0.76) : .clear))
            .contentShape(Rectangle()).onHover { hover = $0 }.onTapGesture { model.selected = clip.id }
            .contextMenu {
                Button("在访达中显示") { NSWorkspace.shared.activateFileViewerSelecting([clip.url]) }
                Button("从列表移除") { model.remove(clip.id) }
            }.help(clip.url.path)
    }
}
struct Library: View {
    @EnvironmentObject var model: Workspace
    @ViewState private var clear = false
    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Text("视频列表").font(.system(size: 15,weight: .semibold))
                Text("\(model.clips.count)").font(.system(size: 12, weight: .semibold)).monospacedDigit()
                    .foregroundStyle(Color.accent).padding(.horizontal, 7).padding(.vertical, 3)
                    .background(Color.accent.opacity(0.12), in: Capsule())
                Spacer()
                Button("清空") { clear = true }.buttonStyle(.plain).font(.system(size: 12)).foregroundStyle(Color.muted)
            }.padding(.horizontal,18).padding(.vertical,16)
            Divider()
            ScrollView {
                LazyVStack(spacing: 5) {
                    ForEach(Array(model.clips.enumerated()),id: \.element.id) { index, item in
                        ClipRow(clip: item, number: index + 1)
                    }
                }.padding(9)
            }
            Divider()
            Label("按列表顺序合并，可用上下箭头调整", systemImage: "arrow.up.arrow.down")
                .font(.system(size: 12)).foregroundStyle(Color.muted).padding(.vertical, 15)
        }.background(Color.plate,in: RoundedRectangle(cornerRadius: 15))
            .alert("清空视频列表？",isPresented: $clear) {
                Button("取消", role:.cancel) {}
                Button("清空", role:.destructive) { model.clips = []; model.selected = nil }
            } message: { Text("当前的剪辑设置会被清除，原视频不会被删除。") }
    }
}

struct RootView: View {
    @EnvironmentObject var model: Workspace
    @StateObject private var playback = Playback()
    @ViewState private var targeted = false
    @ViewState private var help = false
    var body: some View {
        ZStack {
            Color.base.ignoresSafeArea()
            VStack(spacing: 0) {
                header
                if model.clips.isEmpty { empty }
                else {
                    GeometryReader { geo in
                        HStack(spacing: 16) {
                            Library().frame(width: max(305, min(405,geo.size.width * 0.34)))
                            if let i = model.index {
                                let clip = model.clips[i]
                                Editor(clip: clip, playback: playback).id(clip.id)
                            }
                        }
                    }.padding(.horizontal, 22)
                    footer
                }
            }.disabled(model.active || model.completed != nil)
            if targeted && !model.clips.isEmpty {
                RoundedRectangle(cornerRadius: 16).fill(Color.ink.opacity(0.9))
                    .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Color.accent,style: StrokeStyle(lineWidth: 2,dash: [7,6])))
                    .overlay(Label("松开以添加视频",systemImage:"plus.circle").font(.title2).foregroundStyle(Color.accent))
                    .padding(18).allowsHitTesting(false)
            }
            if model.active || model.completed != nil { status }
        }.frame(minWidth: 900,minHeight: 620)
            .preferredColorScheme(.dark).tint(Color.accent)
            .dropDestination(for: URL.self) { urls,_ in
                guard !model.active, model.completed == nil, urls.contains(where: \.isFileURL) else { return false }
                playback.pause(); model.load(urls.filter(\.isFileURL)); return true
            } isTargeted: { targeted = $0 }
            .onChange(of: model.active) { if $0 { playback.pause() } }
            .onChange(of: model.selected) { if $0 == nil { playback.pause(); playback.player.replaceCurrentItem(with: nil) } }
            .alert(item: $model.notice) { item in Alert(title: Text(item.title),message: Text(item.text),dismissButton: .default(Text("知道了"))) }
    }
    var header: some View {
        HStack(spacing: 12) {
            Mark()
            Text("拼片").font(.system(size: 21,weight: .bold))
            Divider().frame(height: 17)
            Text("视频合并").foregroundStyle(Color.muted).font(.system(size: 14))
            Spacer()
            if !model.clips.isEmpty {
                Button { playback.pause(); model.choose(folder:false) } label: { Label("添加视频",systemImage: "plus") }
                    .buttonStyle(ActionStyle(compact:true))
                Button { playback.pause(); model.choose(folder:true) } label: { Label("添加文件夹",systemImage: "folder.badge.plus") }
                    .buttonStyle(ActionStyle(compact:true))
            } else {
                Label("仅在本机处理",systemImage:"lock").font(.system(size: 12)).foregroundStyle(Color.muted)
            }
            IconButton(symbol: "questionmark.circle", title: "使用帮助",size: 17) { help.toggle() }
                .popover(isPresented:$help, arrowEdge:.bottom) {
                    VStack(alignment:.leading,spacing: 12) {
                        Text("使用拼片").font(.headline)
                        Text("1. 拖入文件夹或视频。每批按文件名自然排序，重复文件会跳过。")
                        Text("2. 选择视频，输入起止秒数或拖绿色手柄。按空格预览保留的片段。")
                        Text("3. 用上下箭头调整顺序，点击「合并导出」选择保存位置。")
                        Divider()
                        Text("支持系统可解码和导出的格式。首个视频决定画幅，长边最多 1920 像素。保留第一条音轨，静音素材保持静音。").foregroundStyle(Color.muted)
                    }.frame(width: 275).fixedSize(horizontal:false,vertical:true).lineSpacing(4).padding(18)
                }
        }.padding(.horizontal, 24).padding(.top, 8).padding(.bottom, 19)
    }
    var empty: some View {
        VStack(spacing: 0) {
            Spacer()
            ImportArt().padding(.bottom, 26)
            Text(targeted ? "松开以添加视频" : "拖入视频文件夹").font(.system(size: 27,weight: .bold))
            Text("自动查找子文件夹中的视频，按文件名排序").font(.system(size: 14)).foregroundStyle(Color.muted).padding(.top, 12)
            HStack(spacing: 12) {
                Button { model.choose(folder:true) } label: { Label("选择文件夹", systemImage:"folder") }
                    .buttonStyle(ActionStyle(primary: true))
                Button { model.choose(folder:false) } label: { Label("选择视频", systemImage:"film") }
                    .buttonStyle(ActionStyle())
            }.padding(.top, 28)
            Text("支持 MP4、MOV、M4V 等系统兼容格式").font(.system(size: 12)).foregroundStyle(Color.faint).padding(.top, 22)
            Spacer()
        }.frame(maxWidth: .infinity,maxHeight: .infinity)
            .background(targeted ? Color.ink : Color.plate,in:RoundedRectangle(cornerRadius: 19))
            .overlay(RoundedRectangle(cornerRadius:19).strokeBorder(targeted ? Color.accent : Color.white.opacity(0.20),
                      style: StrokeStyle(lineWidth: 1.5,dash: [7,6])))
            .padding(.horizontal, 24).padding(.bottom, 24)
    }
    var footer: some View {
        let size = Media.outputSize(model.clips)
        let bad = model.invalid
        return HStack(spacing: 16) {
            Text("共 \(model.clips.count) 个视频").font(.system(size: 14,weight: .medium))
            Divider().frame(height: 17)
            if bad == 0 {
                Text("合并时长").foregroundStyle(Color.muted)
                Text(clockText(model.total,precise: true)).monospacedDigit().font(.system(size: 15,weight: .semibold)).padding(.leading,-8)
            } else {
                Text("\(bad) 个视频的时间设置有误").foregroundStyle(Color.warn)
            }
            Spacer()
            Text("MP4   ·   \(Int(size.width)) × \(Int(size.height))").foregroundStyle(Color.muted)
            Button { playback.pause(); model.save() } label: { Label("合并导出", systemImage:"square.and.arrow.up") }
                .disabled(bad > 0).buttonStyle(ActionStyle(primary:true)).keyboardShortcut("e")
        }.padding(.horizontal,24).padding(.vertical,19)
    }

    var status: some View {
        ZStack {
            Color.black.opacity(0.55).ignoresSafeArea()
            VStack(spacing: 15) {
                if let url = model.completed {
                    Image(systemName:"checkmark.circle.fill").foregroundStyle(Color.accent).font(.system(size: 38))
                    Text("合并完成").font(.title3.bold())
                    Text(url.lastPathComponent).foregroundStyle(Color.muted).lineLimit(2)
                    HStack {
                        Button("完成") { model.completed = nil }.buttonStyle(ActionStyle(compact: true))
                        Button("在访达中显示") {
                            model.completed = nil
                            NSWorkspace.shared.activateFileViewerSelecting([url])
                        }.buttonStyle(ActionStyle(primary:true,compact:true))
                    }
                } else {
                    Text(model.stopping ? "正在取消…" : model.busy).font(.title3.bold())
                    Text(model.detail).lineLimit(1).truncationMode(.middle).foregroundStyle(Color.muted)
                    if let p = model.progress {
                        HStack { ProgressView(value:min(1,max(0,p))); Text("\(Int(p * 100))%").monospacedDigit() }
                    } else { ProgressView().controlSize(.small) }
                    Button("取消") { model.cancel() }.buttonStyle(ActionStyle(compact:true)).disabled(model.stopping)
                }
            }.frame(width: 320).padding(30).background(Color.plate,in: RoundedRectangle(cornerRadius: 18))
                .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.edge))
        }
    }
}

@MainActor final class Delegate: NSObject, NSApplicationDelegate {
    let workspace = Workspace()
    func application(_ application: NSApplication, open urls: [URL]) {
        guard !workspace.active else { return }
        workspace.completed = nil
        workspace.load(urls)
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        #if PORTABLE
        NSApplication.shared.setActivationPolicy(.regular)
        let icon = NSImage(systemSymbolName: "play.rectangle.on.rectangle.fill", accessibilityDescription: "拼片")
        if let icon { NSApplication.shared.applicationIconImage = icon }
        print("拼片已启动。请在应用窗口中剪辑视频，完成后关闭窗口即可退出。")
        #endif
        NSApplication.shared.activate(ignoringOtherApps: true)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

@main struct PinPian: App {
    @NSApplicationDelegateAdaptor(Delegate.self) var delegate
    private var model: Workspace { delegate.workspace }
    var body: some Scene {
        Window("拼片", id:"main") {
            RootView().environmentObject(model)
        }.defaultSize(width: 1060,height: 730).windowStyle(.hiddenTitleBar)
            .commands {
                CommandGroup(replacing: .newItem) {
                    Button("选择文件夹…") { model.choose(folder: true) }.keyboardShortcut("o")
                        .disabled(model.active || model.completed != nil)
                    Button("选择视频…") { model.choose(folder: false) }.keyboardShortcut("o",modifiers: [.command,.shift])
                        .disabled(model.active || model.completed != nil)
                }
            }
    }
}
