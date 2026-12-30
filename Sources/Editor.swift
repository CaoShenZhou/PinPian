import SwiftUI

struct RangeBar: View {
    let clip: Clip
    @ObservedObject var playback: Playback
    @EnvironmentObject var model: Workspace
    @ViewState private var mode = 0
    var body: some View {
        GeometryReader { geo in
            let width = max(1, geo.size.width - 24)
            let valid = clip.problem == nil
            let a = valid ? width * clip.lower / clip.duration : 0
            let b = valid ? width * clip.upper / clip.duration : width
            let position = min(width, max(0, width * playback.position / clip.duration))
            ZStack(alignment: .leading) {
                RoundedRectangle(cornerRadius: 4).fill(Color.raised).frame(height: 24)
                Rectangle().fill(Color.accent.opacity(valid ? 0.24 : 0)).frame(width: b - a, height: 24).offset(x: 12 + a)
                Path { path in
                    for i in 0...50 {
                        let x = 12 + width * CGFloat(i) / 50
                        path.move(to: CGPoint(x:x, y: i % 5 == 0 ? 12 : 16))
                        path.addLine(to: CGPoint(x:x, y: i % 5 == 0 ? 28 : 24))
                    }
                }.stroke(Color.white.opacity(0.24), lineWidth: 1)
                if valid {
                    Rectangle().stroke(Color.accent, lineWidth: 1).frame(width: b - a, height: 24).offset(x: 12 + a)
                    handle.offset(x:a)
                    handle.offset(x:b + 12)
                }
                Capsule().fill(Color.white).frame(width: 2, height: 34).shadow(radius: 2).offset(x: position + 11)
            }.frame(height: 40).contentShape(Rectangle())
                .gesture(DragGesture(minimumDistance: 0).onChanged { event in
                    if mode == 0 {
                        let x = event.startLocation.x
                        let left = abs(x - a - 6), right = abs(x - b - 18)
                        mode = valid && min(left,right) < 9 ? (left < right ? 1 : 2) : 3
                    }
                    let delta: CGFloat = mode == 1 ? 6 : mode == 2 ? 18 : 12
                    let time = min(clip.duration, max(0,(event.location.x - delta) / width * clip.duration))
                    let gap = min(0.04, clip.duration)
                    if mode == 1 {
                        let value = max(0,min(time, clip.upper - gap))
                        model.binding(clip.id, \.start).wrappedValue = secondsText(value)
                        playback.seek(value)
                    } else if mode == 2 {
                        let value = min(clip.duration, max(time, clip.lower + gap))
                        model.binding(clip.id, \.end).wrappedValue = secondsText(value)
                        playback.seek(max(0,value - 0.001))
                    } else { playback.seek(time) }
                }.onEnded { _ in mode = 0 })
                .help("拖动绿色手柄调整起止时间，点击中间区域定位画面")
        }.frame(height: 40)
    }
    var handle: some View {
        RoundedRectangle(cornerRadius: 3).fill(Color.accent).frame(width: 12, height: 28)
            .overlay(Capsule().fill(Color.ink.opacity(0.8)).frame(width: 2, height: 12))
    }
}

struct Editor: View {
    let clip: Clip
    @EnvironmentObject var model: Workspace
    @ObservedObject var playback: Playback
    @FocusState var focus: Int?
    @ViewState private var confirm = false

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Text(clip.name).lineLimit(1).truncationMode(.middle).font(.system(size: 14, weight: .semibold))
                Spacer()
                Text("\(Int(clip.size.width)) × \(Int(clip.size.height))").font(.system(size: 12)).foregroundStyle(Color.muted)
            }.padding(.bottom, 14)
            ZStack {
                Color.black
                VideoSurface(player: playback.player).allowsHitTesting(false)
            }.clipShape(RoundedRectangle(cornerRadius: 10)).contentShape(Rectangle())
                .onTapGesture { togglePreview() }
            HStack(spacing: 8) {
                Button { togglePreview() } label: {
                    Image(systemName: playback.playing ? "pause.fill" : "play.fill")
                        .frame(width: 26,height: 30).font(.system(size: 15))
                }.buttonStyle(.plain).keyboardShortcut(.space, modifiers: []).help("预览保留片段（空格）").disabled(clip.problem != nil)
                Text(clockText(playback.position, precise: true)).foregroundStyle(Color.white)
                Text("/  " + clockText(clip.duration, precise: true)).foregroundStyle(Color.muted)
                Spacer()
                if clip.problem == nil {
                    Image(systemName: "scissors").foregroundStyle(Color.accent)
                    Text("保留 \(secondsText(clip.length)) 秒").foregroundStyle(Color.accent)
                }
            }.font(.system(size: 13,weight: .medium)).monospacedDigit().padding(.top, 10)
            RangeBar(clip: clip, playback: playback)
            HStack {
                Text("0 秒"); Spacer(); Text("\(secondsText(clip.duration)) 秒")
            }.font(.system(size: 11)).foregroundStyle(Color.faint)
            HStack(spacing: 12) {
                timeField("开始", key: \.start, id: 1)
                Image(systemName: "arrow.right").font(.system(size: 11)).foregroundStyle(Color.faint)
                timeField("结束", key: \.end, id: 2)
                Spacer(minLength: 0)
                IconButton(symbol: "arrow.counterclockwise", title: "恢复完整视频", size: 15) {
                    if let i = model.index { model.clips[i].reset(); playback.seek(0); focus = nil }
                }
                Button("应用到全部") { focus = nil; playback.pause(); confirm = true }
                    .buttonStyle(ActionStyle(compact: true)).disabled(model.clips.count < 2 || clip.problem != nil)
            }.padding(.top, 17)
            if let warning = clip.problem {
                Text(warning).foregroundStyle(Color.warn).font(.system(size: 12)).frame(maxWidth: .infinity,alignment: .leading).padding(.top, 9)
            }
        }.padding(20).background(Color.plate, in: RoundedRectangle(cornerRadius: 15))
            .onAppear { playback.open(clip) }
            .onChange(of: focus) { value in
                if value != nil { playback.pause() }
                else if !playback.playing, clip.problem == nil { playback.seek(clip.lower) }
            }
            .alert("应用到全部 \(model.clips.count) 个视频？", isPresented: $confirm) {
                Button("取消",role: .cancel) {}
                Button("应用") { model.applyAll(clip) }
            } message: { Text("统一保留第 \(clip.start) 秒到第 \(clip.end) 秒，覆盖原有设置。较短的视频截到片尾，达不到开始时间的保留原设置。") }
    }
    private func togglePreview() {
        guard let index = model.index else { return }
        let current = model.clips[index]
        if focus != nil, current.problem == nil { playback.seek(current.lower) }
        focus = nil
        playback.toggle(current)
    }
    func timeField(_ title: String, key: WritableKeyPath<Clip,String>, id: Int) -> some View {
        HStack(spacing: 6) {
            Text(title).foregroundStyle(Color.muted).fixedSize()
            TextField("秒数",text: model.binding(clip.id, key))
                .textFieldStyle(.plain).font(.system(size: 15, weight: .semibold)).monospacedDigit()
                .multilineTextAlignment(.trailing).focused($focus,equals: id).onSubmit { focus = nil }
                .accessibilityLabel(title + "秒数").frame(minWidth: 44, maxWidth: 87)
            Text("秒").foregroundStyle(Color.muted)
            Button {
                let t = min(clip.duration, max(0,playback.position))
                model.binding(clip.id, key).wrappedValue = secondsText(t)
                playback.pause()
            } label: {
                Image(systemName: id == 1 ? "arrow.right.to.line" : "arrow.left.to.line")
                    .foregroundStyle(Color.accent).frame(width: 20,height: 24)
            }.buttonStyle(.plain).help("用当前播放位置设为" + title + "时间")
        }.font(.system(size: 12)).padding(.horizontal,10).frame(height: 40)
            .background(Color.base, in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(clip.problem != nil ? Color.warn : focus == id ? Color.accent : Color.edge))
    }
}
