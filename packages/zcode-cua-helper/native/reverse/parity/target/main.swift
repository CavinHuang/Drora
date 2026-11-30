// CUA 对齐矩阵受控测试靶 v3（ax_native 官方 vs 自建 的行为对照专用）。
// 由 /tmp/cua-e2e-target/main.swift（v2）演进而来；v3 新增：
//   ⑩ 键盘事件日志（NSApplication 子类 sendEvent 钩子，AXValue 发布 "e2e-keylog"）：
//      keyDown/keyUp/flagsChanged 的 keyCode / characters / charactersIgnoringModifiers /
//      mods / isARepeat / windowNumber——to-pid / verified / global / hold 全部键盘注入的
//      观测面（此前只靠文本框读回，看不到 keyCode 与按下/抬起形态）。
//   ⑪ 事件间隔 dt：两条日志每行带 dt=<相对本日志上一事件的毫秒间隔>（首事件 -1）——
//      hold 时长 / 拖拽步进节奏 / 双击间隔的观测面。
//   ⑫ 即时状态面 "e2e-state"（50ms 定时刷新的 JSON AXValue）：text/btn/check/sel/scroll/
//      firstResponder/isKey/isActive/menu/hover——由测试靶自己报告，不经过任何一侧 addon。
//   ⑬ 双实例：--pos=x,y 指定窗口原点（AppKit 全局坐标），同型二实例当前台诱饵——
//      「后台窗口输入」用例让诱饵占前台，泄漏到前台的全局注入会被诱饵日志抓到，
//      绝不落进用户自己的应用。
//   ⑭ 鼠标日志 cg 坐标改用主显示器高换算（v2 用 NSScreen.main，键窗在副屏时错）。
//   ⑲ v3.7（2026-11-25）鼠标/键盘/滚轮事件行追加 ss=<事件源状态>（见 srcState 注）；v3.6 的 --mts 为人工取证旁路。
//   ⑰ v3.4（2026-11-25）--plain：纯观测垫底窗——不建任何子控件，整个 content 区都是 LogContentView，
//      落在窗内任意点的鼠标事件都记进鼠标日志（PiP 交互 tap 用例用它垫在面板正下方：事件被吞还是
//      点穿，看它的日志）。不带该参数的实例行为与 v3.3 逐字相同。
//   ⑱ v3.5（2026-11-25）--plain 垫底窗两条配套：① 窗口层级改 .normal（v3.4 是 .floating）——面板同为
//      floating 层，垫底窗被点击激活后同层会排到面板之上，第二次拖面板就变成点在垫底窗上；层级隔开后面板
//      恒在上。② LogContentView.acceptsFirstMouse 在 --plain 下返回 true——open -g 起的是非活跃 app，
//      首击默认只用于激活、不投递 mouseDown，「面板外点击透传」两侧都会记成空。非 --plain 实例逐字不变。
//      注：NSWindow 初始化会按位置改写 frame（2026-11-25 实测主屏 x∈[1150,1960] 整体左移 1120pt、越副屏右缘
//      夹回），--pos 只是请求值，真实几何要从窗口服务器读回。
//   ⑯ v3.3（2026-11-24）原始事件日志 --rlog：sendEvent 收到的每个键盘类事件（含 flagsChanged）
//      记类型/键码/修饰/事件时间戳(ms)/窗口号——和弦序列与时间戳取证用
//   ⑮ v3.2（2026-11-24）文件观测面：--klog/--mlog 把键盘/鼠标日志追加落盘，--slog 每 50ms 覆写
//      状态 JSON，--cmd=<目录> 轮询 <目录>/reset.cmd 触发全量重置——全部不经 AX、不经任何 addon，
//      锁屏态（AX 树不可用）下仍可观测与重置。
// 既有能力（v2）：e2e-text / e2e-btn(toggle) / e2e-check / e2e-reset(AXPress 全量重置) /
//   e2e-scroll(80 行) / 悬停垫 / 受控右键菜单 / 全控件鼠标事件日志 "e2e-log"。
// 编译：bash build.sh [输出目录]  → <输出目录>/CUA-Parity-Target.app
// 启动：open -n <app> --args --pos=100,100 --dir=/tmp/cua-parity/a（经 LaunchServices
//   进用户窗口会话；bash 沙箱直启无窗口）。
import Cocoa
import AppKit

// v3.4 --plain：纯观测垫底窗（见文件头 ⑰）
let PlainMode = CommandLine.arguments.contains("--plain")
// v3.6（2026-11-25）--mts：鼠标事件行追加事件绝对时间戳（ms，NSEvent.timestamp×1000）——人工取证用
// （对照官方/我方后台窗口输入多击序列的事件时间戳来源）。矩阵默认不带。
let MTS = CommandLine.arguments.contains("--mts")

// —— 环形日志（AXValue 发布；dt=相对本日志上一事件的毫秒间隔）——
final class RingLog {
  static let mouse = RingLog()
  static let key = RingLog()
  // v3.3：原始事件日志（类型/键码/修饰/事件时间戳/窗口号，含 flagsChanged）——键日志只记
  // keyDown/keyUp，看不到修饰键事件本身；和弦事件序列与时间戳取证走这一路
  static let raw = RingLog()
  private var lines: [String] = []
  private let maxLines = 600
  private(set) var seq = 0
  private var lastTs: TimeInterval = 0
  private let lock = NSLock()
  var onAppend: (() -> Void)?
  // v3.2：日志同时追加写到文件（--klog/--mlog）——与任何 addon 无关的中立观测面，
  // 锁屏态下 AX 读不到控件时仍可读
  var sink: FileHandle?
  var text: String {
    lock.lock(); defer { lock.unlock() }
    return lines.joined(separator: "\n")
  }
  // 必须在 append 之前调用（两者各自取锁，不可嵌套）
  func dt(_ ts: TimeInterval) -> Int {
    lock.lock(); defer { lock.unlock() }
    let d = lastTs == 0 ? -1 : Int(((ts - lastTs) * 1000).rounded())
    lastTs = ts
    return d
  }
  func append(_ s: String) {
    lock.lock()
    seq += 1
    lines.append("#\(seq) \(s)")
    if lines.count > maxLines { lines.removeFirst(lines.count - maxLines) }
    lock.unlock()
    if let data = ("#\(seq) \(s)\n").data(using: .utf8) { sink?.write(data) }
    onAppend?()
  }
  func reset() {
    lock.lock()
    seq = 0
    lastTs = 0
    lines = ["READY"]
    lock.unlock()
    if let data = "READY\n".data(using: .utf8) { sink?.write(data) }
  }
}

// v3.7（2026-11-25）事件源状态：鼠标/键盘事件行带 ss=<kCGEventSourceStateID>（NSEvent.cgEvent →
// CGEventGetIntegerValueField）。事件源状态是事件记录的一部分、目标应用可读；官方/我方在批次 25 曾有 15 处建源
// 状态不符（全局鼠标族与 ToPid 族应为 0、后台窗口输入应为 1），此前矩阵看不见。字段恒输出，两侧同一测试靶。
func srcState(_ event: NSEvent) -> Int {
  guard let cg = event.cgEvent else { return -99 }
  return Int(cg.getIntegerValueField(.eventSourceStateID))
}
func fmtEvent(_ view: String, _ event: NSEvent, _ type: String) -> String {
  let inWin = event.locationInWindow
  var scrX = 0.0, scrY = 0.0
  if let win = event.window {
    let gp = win.convertToScreen(NSRect(origin: inWin, size: .zero)).origin
    scrX = gp.x
    scrY = (NSScreen.screens.first?.frame.height ?? 0) - gp.y // CG 全局左上原点 Y
  }
  let mods = event.modifierFlags.intersection(.deviceIndependentFlagsMask).rawValue
  let dt = RingLog.mouse.dt(event.timestamp)
  var line = String(format: "%@ %@", view, type)
  line += " btn=\(event.buttonNumber) clicks=\(event.clickCount) mods=\(mods) loc=(\(String(format: "%.1f", inWin.x)),\(String(format: "%.1f", inWin.y))) cg=(\(String(format: "%.1f", scrX)),\(String(format: "%.1f", scrY))) dt=\(dt)"
  line += " ss=\(srcState(event))"
  if MTS { line += String(format: " ts=%.3f", event.timestamp * 1000.0) }
  return line
}

func logWheel(_ view: String, _ e: NSEvent) {
  let dt = RingLog.mouse.dt(e.timestamp)
  RingLog.mouse.append(
    String(format: "%@ wheel dx=%.2f dy=%.2f precise=%d loc=(%.1f,%.1f) dt=%d ss=%d", view,
      e.deltaX, e.deltaY, e.hasPreciseScrollingDeltas ? 1 : 0,
      e.locationInWindow.x, e.locationInWindow.y, dt, srcState(e)))
}

func scalars(_ s: String?) -> String {
  guard let s = s, !s.isEmpty else { return "-" }
  return "[" + s.unicodeScalars.prefix(4).map { String(format: "%X", $0.value) }.joined(separator: ",") + "]"
}

func fmtKey(_ e: NSEvent) -> String {
  let mods = e.modifierFlags.intersection(.deviceIndependentFlagsMask).rawValue
  let type: String
  switch e.type {
  case .keyDown: type = "keyDown"
  case .keyUp: type = "keyUp"
  case .flagsChanged: type = "flags"
  default: type = "other\(e.type.rawValue)"
  }
  let dt = RingLog.key.dt(e.timestamp)
  return String(format: "%@ kc=%d ch=%@ ci=%@ mods=%d rep=%d win=%d dt=%d ss=%d", type, e.keyCode,
    scalars(e.characters), scalars(e.charactersIgnoringModifiers), mods, e.isARepeat ? 1 : 0,
    e.window?.windowNumber ?? 0, dt, srcState(e))
}

// 键盘事件钩子：经 sendEvent 的一切键盘事件（含 CGEventPostToPid 后台投递）都落日志
@objc(LogApplication)
final class LogApplication: NSApplication {
  override func sendEvent(_ event: NSEvent) {
    switch event.type {
    case .keyDown, .keyUp, .flagsChanged:
      RingLog.raw.append(String(format: "%@ kc=%d mods=%lu ts=%d win=%d", rawName(event.type),
        event.keyCode, event.modifierFlags.intersection(.deviceIndependentFlagsMask).rawValue,
        Int(event.timestamp * 1000), event.window?.windowNumber ?? 0))
    default: break
    }
    switch event.type {
    case .keyDown, .keyUp, .flagsChanged:
      RingLog.key.append(fmtKey(event))
    default: break
    }
    super.sendEvent(event)
  }
}

func rawName(_ t: NSEvent.EventType) -> String {
  switch t {
  case .keyDown: return "down"
  case .keyUp: return "up"
  case .flagsChanged: return "flags"
  default: return "other"
  }
}

// —— 通用记录视图：content 背景 ——
final class LogContentView: NSView {
  var onRightClick: ((NSEvent) -> Void)?
  // v3.5：--plain 垫底窗接收首击（见文件头 ⑱）；其余实例保持 AppKit 默认
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { PlainMode || super.acceptsFirstMouse(for: event) }
  override func mouseDown(with e: NSEvent) { RingLog.mouse.append(fmtEvent("content", e, "down")); super.mouseDown(with: e) }
  override func mouseUp(with e: NSEvent) { RingLog.mouse.append(fmtEvent("content", e, "up")); super.mouseUp(with: e) }
  override func mouseDragged(with e: NSEvent) { RingLog.mouse.append(fmtEvent("content", e, "dragged")); super.mouseDragged(with: e) }
  override func mouseMoved(with e: NSEvent) { RingLog.mouse.append(fmtEvent("content", e, "moved")); super.mouseMoved(with: e) }
  override func scrollWheel(with e: NSEvent) { logWheel("content", e); super.scrollWheel(with: e) }
  override func rightMouseDown(with e: NSEvent) {
    RingLog.mouse.append(fmtEvent("content", e, "rdown"))
    onRightClick?(e) // 弹受控菜单（不 super）
  }
  override func rightMouseUp(with e: NSEvent) { RingLog.mouse.append(fmtEvent("content", e, "rup")); super.rightMouseUp(with: e) }
  override func otherMouseDown(with e: NSEvent) { RingLog.mouse.append(fmtEvent("content", e, "odown")); super.otherMouseDown(with: e) }
  override func otherMouseUp(with e: NSEvent) { RingLog.mouse.append(fmtEvent("content", e, "oup")); super.otherMouseUp(with: e) }
}

// —— 记录型按钮（toggle/checkbox/reset）——
final class LogButton: NSButton {
  var logTag = "btn"
  override func mouseDown(with e: NSEvent) { RingLog.mouse.append(fmtEvent(logTag, e, "down")); super.mouseDown(with: e) }
  override func rightMouseDown(with e: NSEvent) {
    RingLog.mouse.append(fmtEvent(logTag, e, "rdown"))
    (window?.contentView as? LogContentView)?.onRightClick?(e)
  }
}

// —— 记录型 NSTextView（滚动区文档视图 & e2e-text 的 field editor）——
final class LogTextView: NSTextView {
  var logTag = "scroll-doc"
  override func mouseDown(with e: NSEvent) { RingLog.mouse.append(fmtEvent(logTag, e, "down")); super.mouseDown(with: e) }
  override func mouseUp(with e: NSEvent) { RingLog.mouse.append(fmtEvent(logTag, e, "up")); super.mouseUp(with: e) }
  override func mouseDragged(with e: NSEvent) { RingLog.mouse.append(fmtEvent(logTag, e, "dragged")); super.mouseDragged(with: e) }
  override func scrollWheel(with e: NSEvent) { logWheel(logTag, e); super.scrollWheel(with: e) }
  override func rightMouseDown(with e: NSEvent) {
    RingLog.mouse.append(fmtEvent(logTag, e, "rdown"))
    (window?.contentView as? LogContentView)?.onRightClick?(e)
  }
}

// —— 记录型 NSTextField ——
final class LogTextField: NSTextField {
  override func mouseDown(with e: NSEvent) { RingLog.mouse.append(fmtEvent("text", e, "down")); super.mouseDown(with: e) }
  override func mouseUp(with e: NSEvent) { RingLog.mouse.append(fmtEvent("text", e, "up")); super.mouseUp(with: e) }
  override func mouseDragged(with e: NSEvent) { RingLog.mouse.append(fmtEvent("text", e, "dragged")); super.mouseDragged(with: e) }
  override func rightMouseDown(with e: NSEvent) {
    RingLog.mouse.append(fmtEvent("text", e, "rdown"))
    (window?.contentView as? LogContentView)?.onRightClick?(e)
  }
}

// —— 悬停垫：enter/exit/moved 计数（经 "e2e-hover" 状态 field 发布）——
final class HoverPadView: NSView {
  var onHoverChange: ((String) -> Void)?
  var onRightClick2: ((NSEvent) -> Void)?
  var enterCount = 0, exitCount = 0, moveCount = 0
  var hovering = false
  var lastLoc = NSPoint(x: -1, y: -1)
  private func publish() {
    let s = String(format: "hover=%d enter=%d exit=%d moved=%d last=(%.1f,%.1f)", hovering ? 1 : 0,
      enterCount, exitCount, moveCount, lastLoc.x, lastLoc.y)
    RingLog.mouse.append("hover " + s)
    onHoverChange?(s)
  }
  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    guard window != nil else { return }
    addTrackingArea(NSTrackingArea(
      rect: bounds, options: [.mouseEnteredAndExited, .mouseMoved, .activeAlways, .inVisibleRect],
      owner: self, userInfo: nil))
  }
  override func mouseEntered(with e: NSEvent) {
    hovering = true; enterCount += 1
    lastLoc = convert(e.locationInWindow, from: nil)
    publish()
  }
  override func mouseExited(with e: NSEvent) {
    hovering = false; exitCount += 1
    publish()
  }
  override func mouseDown(with e: NSEvent) { RingLog.mouse.append(fmtEvent("hoverpad", e, "down")); super.mouseDown(with: e) }
  override func mouseDragged(with e: NSEvent) { RingLog.mouse.append(fmtEvent("hoverpad", e, "dragged")); super.mouseDragged(with: e) }
  override func mouseMoved(with e: NSEvent) {
    moveCount += 1
    lastLoc = convert(e.locationInWindow, from: nil)
    RingLog.mouse.append("hover-raw " + fmtEvent("hoverpad", e, "moved"))
    publish()
  }
  override func rightMouseDown(with e: NSEvent) {
    RingLog.mouse.append(fmtEvent("hoverpad", e, "rdown"))
    onRightClick2?(e)
  }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate, NSWindowDelegate {
  var window: NSWindow!
  var contentView: LogContentView!
  var textField: LogTextField!
  var toggleButton: LogButton!
  var checkBox: LogButton!
  var resetButton: LogButton!
  var scrollView: NSScrollView!
  var textView: LogTextView!
  var hoverPad: HoverPadView!
  var logField: NSTextField!
  var hoverField: NSTextField!
  var keyField: NSTextField!
  var stateField: NSTextField!
  var fieldEditor: LogTextView!
  var menuOpenCount = 0
  var menuCloseCount = 0
  var menuLastItem = "-"
  var ctxMenu: NSMenu!
  var ctxMenuIsOpen = false
  var logDir: String?
  var cmdDir: String?
  var statePath: String?

  func log(_ s: String) {
    let line = s + "\n"
    FileHandle.standardError.write(line.data(using: .utf8)!)
    guard let dir = logDir, let url = dir.isEmpty ? nil : URL(fileURLWithPath: dir + "/launch.log") else { return }
    if let h = try? FileHandle(forWritingTo: url) {
      _ = try? h.seekToEnd()
      if let d = line.data(using: .utf8) { try? h.write(contentsOf: d) }
      try? h.close()
    } else if let d = line.data(using: .utf8) { try? d.write(to: url) }
  }

  static func openLog(_ path: String) -> FileHandle? {
    FileManager.default.createFile(atPath: path, contents: nil)
    guard let h = FileHandle(forWritingAtPath: path) else { return nil }
    _ = try? h.seekToEnd()
    return h
  }
  // ⑫ 即时状态面：测试靶自报，不经过 addon
  func stateJson() -> String {
    guard let tv = textView, let tf = textField, let sv = scrollView else { return "{}" }
    let sel = tv.selectedRange()
    let st: [String: Any] = [
      "text": tf.stringValue,
      "btn": toggleButton.state.rawValue,
      "check": checkBox.state.rawValue,
      "sel": [sel.location, sel.length],
      "docLen": tv.string.count,
      "scroll": Int(sv.contentView.bounds.origin.y.rounded()),
      "fr": String(describing: type(of: window.firstResponder)),
      "key": window.isKeyWindow ? 1 : 0,
      "active": NSApp.isActive ? 1 : 0,
      "menuOpen": menuOpenCount, "menuClose": menuCloseCount, "menuLast": menuLastItem,
      "hover": String(format: "%d %d %d %d", hoverPad.hovering ? 1 : 0, hoverPad.enterCount,
        hoverPad.exitCount, hoverPad.moveCount),
    ]
    guard let d = try? JSONSerialization.data(withJSONObject: st),
      let s = String(data: d, encoding: .utf8) else { return "{}" }
    return s
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    var ox = 100.0, oy = 100.0
    for a in CommandLine.arguments {
      if a.hasPrefix("--pos=") {
        let p = a.dropFirst(6).split(separator: ",").compactMap { Double($0) }
        if p.count == 2 { ox = p[0]; oy = p[1] }
      }
      if a.hasPrefix("--dir=") { logDir = String(a.dropFirst(6)) }
      if a.hasPrefix("--cmd=") { cmdDir = String(a.dropFirst(6)) }
      // v3.2 文件观测面：环形日志落盘
      if a.hasPrefix("--klog=") { RingLog.key.sink = AppDelegate.openLog(String(a.dropFirst(7))) }
      if a.hasPrefix("--mlog=") { RingLog.mouse.sink = AppDelegate.openLog(String(a.dropFirst(7))) }
      if a.hasPrefix("--rlog=") { RingLog.raw.sink = AppDelegate.openLog(String(a.dropFirst(7))) }
      if a.hasPrefix("--slog=") { statePath = String(a.dropFirst(7)) }
    }
    let w = NSWindow(
      contentRect: NSMakeRect(ox, oy, 600, 400),
      styleMask: [.titled, .closable, .miniaturizable],
      backing: .buffered, defer: false)
    w.title = "CUA-Parity-Target"
    w.level = PlainMode ? .normal : .floating  // v3.5：垫底窗降到普通层，面板恒在其上
    w.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
    w.isReleasedWhenClosed = false
    w.delegate = self

    let content = LogContentView(frame: NSMakeRect(0, 0, 600, 400))
    w.contentView = content
    self.contentView = content

    if !PlainMode {
    // ① e2e-text（等宽 12pt，选词/选区坐标可预算）
    let tf = LogTextField(frame: NSMakeRect(20, 356, 560, 24))
    tf.stringValue = ""
    tf.placeholderString = "type here"
    tf.bezelStyle = .roundedBezel
    tf.font = NSFont.monospacedSystemFont(ofSize: 12, weight: .regular)
    tf.setAccessibilityLabel("e2e-text")
    tf.setAccessibilityIdentifier("e2e-text")
    tf.cell?.setAccessibilityLabel("e2e-text")
    content.addSubview(tf)
    self.textField = tf

    // ② e2e-btn（toggle）
    let btn = LogButton(frame: NSMakeRect(20, 316, 140, 32))
    btn.setButtonType(.toggle)
    btn.bezelStyle = .push
    btn.title = "Toggle"
    btn.state = .off
    btn.logTag = "btn"
    btn.setAccessibilityLabel("e2e-btn")
    btn.setAccessibilityIdentifier("e2e-btn")
    btn.cell?.setAccessibilityLabel("e2e-btn")
    content.addSubview(btn)
    self.toggleButton = btn

    // ④ e2e-check
    let chk = LogButton(checkboxWithTitle: "Check", target: nil, action: nil)
    chk.frame = NSMakeRect(180, 316, 120, 32)
    chk.state = .off
    chk.logTag = "check"
    chk.setAccessibilityLabel("e2e-check")
    chk.setAccessibilityIdentifier("e2e-check")
    chk.cell?.setAccessibilityLabel("e2e-check")
    content.addSubview(chk)
    self.checkBox = chk

    // ⑤ e2e-reset（AXPress 全量重置）
    let rst = LogButton(frame: NSMakeRect(310, 316, 70, 32))
    rst.bezelStyle = .push
    rst.title = "Reset"
    rst.logTag = "reset"
    rst.setButtonType(.momentaryPushIn)
    rst.target = self
    rst.action = #selector(doReset(_:))
    rst.setAccessibilityLabel("e2e-reset")
    rst.setAccessibilityIdentifier("e2e-reset")
    rst.cell?.setAccessibilityLabel("e2e-reset")
    content.addSubview(rst)
    self.resetButton = rst

    // ⑥ 事件日志发布 field（非 editable、文字透明；AXValue=日志全文）
    func pubField(_ y: CGFloat, _ label: String, _ initial: String) -> NSTextField {
      let f = NSTextField(frame: NSMakeRect(390, y, 190, 20))
      f.isEditable = false
      f.isBezeled = false
      f.drawsBackground = false
      f.textColor = NSColor.clear
      f.stringValue = initial
      f.setAccessibilityLabel(label)
      f.setAccessibilityIdentifier(label)
      f.cell?.setAccessibilityLabel(label)
      contentView.addSubview(f)
      return f
    }
    logField = pubField(20, "e2e-log", "READY")
    hoverField = pubField(44, "e2e-hover", "hover=0 enter=0 exit=0 moved=0 last=(-1.0,-1.0)")
    keyField = pubField(68, "e2e-keylog", "READY")
    stateField = pubField(92, "e2e-state", "{}")

    // ⑧ 悬停垫
    let pad = HoverPadView(frame: NSMakeRect(390, 316, 190, 32))
    pad.wantsLayer = true
    pad.layer?.backgroundColor = NSColor.systemBlue.withAlphaComponent(0.25).cgColor
    pad.onHoverChange = { [weak self] s in self?.hoverField.stringValue = s }
    pad.onRightClick2 = { [weak self] e in self?.showContextMenu(e) }
    content.addSubview(pad)
    self.hoverPad = pad

    // ③ e2e-scroll（80 行）
    let scroll = NSScrollView(frame: NSMakeRect(20, 20, 360, 284))
    scroll.hasVerticalScroller = true
    scroll.autohidesScrollers = false
    scroll.borderType = .bezelBorder
    scroll.setAccessibilityLabel("e2e-scroll")
    scroll.setAccessibilityIdentifier("e2e-scroll")
    let tv = LogTextView(frame: NSMakeRect(0, 0, scroll.contentSize.width, scroll.contentSize.height))
    tv.logTag = "scroll-doc"
    tv.isEditable = true
    tv.isRichText = false
    tv.allowsUndo = true
    tv.font = NSFont.monospacedSystemFont(ofSize: 12, weight: .regular)
    var lines: [String] = []
    for i in 1...80 { lines.append(String(format: "scroll-line-%03d CUA-Parity-Target padding content", i)) }
    tv.string = lines.joined(separator: "\n")
    tv.minSize = NSSize(width: 0, height: scroll.contentSize.height)
    scroll.documentView = tv
    content.addSubview(scroll)
    self.scrollView = scroll
    self.textView = tv

    // ⑦ 受控 contextMenu（M1/M2，固定位置弹出）
    let m = NSMenu(title: "E2E")
    m.delegate = self
    for title in ["M1", "M2"] {
      let item = m.addItem(withTitle: title, action: #selector(menuPicked(_:)), keyEquivalent: "")
      item.target = self
    }
    self.ctxMenu = m
    content.onRightClick = { [weak self] e in self?.showContextMenu(e) }

    // e2e-text 的 field editor 用 LogTextView（记录 clickCount/drag）
    self.fieldEditor = LogTextView()
    self.fieldEditor.logTag = "text-fe"

    }  // !PlainMode

    // 日志追加即刷新 AXValue
    RingLog.mouse.onAppend = { [weak self] in if let f = self?.logField { f.stringValue = RingLog.mouse.text } }
    RingLog.key.onAppend = { [weak self] in if let f = self?.keyField { f.stringValue = RingLog.key.text } }
    // 状态面 50ms 定时刷新（菜单跟踪等事件跟踪模式下不刷新，属预期）
    Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
      guard let self = self else { return }
      let st = self.stateJson()
      if let f = self.stateField { f.stringValue = st }
      // v3.2：状态落盘（整文件覆写；读者遇半截 JSON 自行重读）+ 文件命令通道（reset.cmd → 全量重置）
      if let p = self.statePath { try? (st + "\n").write(toFile: p, atomically: false, encoding: .utf8) }
      if let d = self.cmdDir {
        let cmd = d + "/reset.cmd"
        if FileManager.default.fileExists(atPath: cmd) {
          self.doReset(nil)
          try? FileManager.default.removeItem(atPath: cmd)
        }
      }
    }

    w.orderFrontRegardless()
    w.makeKey()
    w.makeFirstResponder(textField)  // --plain 下为 nil（等价于不设第一响应者）
    self.window = w
    RingLog.mouse.reset()
    RingLog.key.reset()
    RingLog.raw.reset()
    self.log("CUA-PARITY-TARGET-READY pid=\(ProcessInfo.processInfo.processIdentifier) win=\(w.windowNumber) origin=(\(ox),\(oy))")
  }

  // NSWindowDelegate：给 e2e-text 提供记录型 field editor
  func windowWillReturnFieldEditor(_ sender: NSNotification, to client: Any?) -> Any? {
    if let c = client as? NSObject, c == textField { return fieldEditor }
    return nil
  }

  @objc func menuPicked(_ sender: NSMenuItem) {
    menuLastItem = sender.title
    RingLog.mouse.append("menu-item-\(sender.title)")
  }
  func menuWillOpen(_ menu: NSMenu) {
    menuOpenCount += 1
    RingLog.mouse.append("menu-open total=\(menuOpenCount)")
  }
  func menuDidClose(_ menu: NSMenu) {
    menuCloseCount += 1
    RingLog.mouse.append("menu-close total=\(menuCloseCount) last=\(menuLastItem)")
  }

  func showContextMenu(_ e: NSEvent) {
    if PlainMode { RingLog.mouse.append("menu-popup plain"); return }
    // 固定位置弹出（content 坐标 (300,200)），消除菜单几何对右键坐标的耦合
    let status = String(format: "open=%d close=%d last=%@ state=%d", menuOpenCount, menuCloseCount,
      menuLastItem, ctxMenuIsOpen ? 1 : 0)
    RingLog.mouse.append("menu-popup " + status)
    ctxMenuIsOpen = true
    ctxMenu.popUp(positioning: nil, at: NSMakePoint(300, 200), in: contentView)
    ctxMenuIsOpen = false
    RingLog.mouse.append(String(format: "menu-done open=%d close=%d last=%@", menuOpenCount,
      menuCloseCount, menuLastItem))
  }

  // ⑤ 全量重置：读回脚本在每侧注入前 AXPress 触发，等待 e2e-log=="READY"
  @objc func doReset(_ sender: Any?) {
    if PlainMode {  // --plain：没有控件可清，只重置日志
      RingLog.mouse.reset()
      RingLog.key.reset()
      RingLog.raw.reset()
      return
    }
    textField.stringValue = ""
    toggleButton.state = .off
    checkBox.state = .off
    textView.setSelectedRange(NSRange(location: 0, length: 0))
    scrollView.contentView.scroll(to: NSPoint(x: 0, y: scrollView.contentView.bounds.maxY))
    textView.scrollRangeToVisible(NSRange(location: 0, length: 0))
    menuOpenCount = 0
    menuCloseCount = 0
    menuLastItem = "-"
    hoverPad.enterCount = 0
    hoverPad.exitCount = 0
    hoverPad.moveCount = 0
    hoverPad.hovering = false
    hoverPad.lastLoc = NSPoint(x: -1, y: -1)
    hoverField.stringValue = "hover=0 enter=0 exit=0 moved=0 last=(-1.0,-1.0)"
    window?.makeFirstResponder(textField)
    RingLog.mouse.reset()
    RingLog.key.reset()
    RingLog.raw.reset()
    logField.stringValue = "READY"
    keyField.stringValue = "READY"
  }

  func applicationWillTerminate(_ notification: Notification) {
    self.log("CUA-PARITY-TARGET-EXIT")
  }
}

signal(SIGTERM) { _ in exit(0) }
signal(SIGINT) { _ in exit(0) }

setbuf(stdout, nil)
// sendEvent 键盘钩子要生效，必须经子类调 sharedApplication（NSApplication.shared 在 Swift 里
// 创建的是基类实例——v3 首版的 bug，导致 keylog 观测面恒 READY）
let app = LogApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
print("CUA-PARITY-TARGET pid=\(ProcessInfo.processInfo.processIdentifier) appClass=\(type(of: app))")
app.run()
