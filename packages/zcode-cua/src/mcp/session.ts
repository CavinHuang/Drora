import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import { z } from "zod";
import {
  ControlStopped,
  callBroker,
  callBrokerControl,
  recordTargetAppDisplayEvidence,
} from "./client.js";
import {
  currentBrokerCancelSignal,
  interruptibleBrokerSleep,
  isBrokerUnavailableException,
  shouldPropagateToWrapper,
} from "./errors.js";
var KillSwitch = class {
  stopped = false;
  stopReason = null;
  /** Latch the kill-switch. Idempotent — calling twice keeps the first
   * reason (Python: `stopped=True` assignment + `stop_reason` overwrite,
   * but we keep the original reason to preserve audit order). */
  stop(reason) {
    if (!this.stopped) {
      this.stopped = true;
      this.stopReason = typeof reason === "string" && reason ? reason : null;
    }
  }
  /**
   * Tool-entry preflight. Throws {@link ControlStopped} after `stop()` has
   * fired. Call before any backend read or target revalidation so the
   * kill-switch fails hard before touching the machine (Python:
   * `state.guard.ensure_running()` at the top of every tool body).
   */
  ensureRunning() {
    if (this.stopped) {
      throw new ControlStopped(
        `Computer control was stopped (${this.stopReason ?? "no reason given"}). Start a new session to continue.`,
      );
    }
  }
  isStopped() {
    return this.stopped;
  }
  status() {
    return {
      stopped: this.stopped,
      stop_reason: this.stopReason,
    };
  }
  /** Test hook — reset to the un-stopped state. */
  resetForTest() {
    this.stopped = false;
    this.stopReason = null;
  }
};
var defaultKillSwitch = null;
function getDefaultKillSwitch() {
  if (!defaultKillSwitch) defaultKillSwitch = new KillSwitch();
  return defaultKillSwitch;
}
// processIsAlive/defaultLockPath/createPointerHoldGuard/globalPointerHoldGuard
// （跨进程左键持有锁 left-mouse-owner.lock 及其存活探测）随 mouse_down/up 世代
// 退役一并删除：官方 dist server.js 对四符号零命中，左键孤儿回收走 broker
// cancel_input_holds 链（台账 45）。
var InputHoldRegistry = class {
  constructor(sessionKey) {
    (this as any).sessionKey = sessionKey;
  }
  nextId = 0;
  active = /* @__PURE__ */ new Set();
  cancellationClaimed = /* @__PURE__ */ new Set();
  begin() {
    const key = `${(this as any).sessionKey}:hold:${++this.nextId}`;
    this.active.add(key);
    let ended = false;
    return {
      key,
      end: () => {
        if (ended) return;
        ended = true;
        this.active.delete(key);
        this.cancellationClaimed.delete(key);
      },
    };
  }
  activeKeys() {
    return [...this.active];
  }
  claimCancellation(key) {
    if (!this.active.has(key) || this.cancellationClaimed.has(key)) return false;
    this.cancellationClaimed.add(key);
    return true;
  }
  cancellationWasClaimed(key) {
    return this.active.has(key) && this.cancellationClaimed.has(key);
  }
};
var FRAME_PIXEL_TRANSFORM_VERSION = "frame_pixel_projection_v1";
var FrameRegistryError = class extends Error {
  reason;
  frame_id;
  constructor(reason, message, frame_id?) {
    super(message);
    this.name = "FrameRegistryError";
    this.reason = reason;
    this.frame_id = frame_id;
  }
};
function cloneAndFreeze(value) {
  return deepFreeze(structuredClone(value));
}
function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
}
var FrameRegistry = class {
  session_id;
  maxFrames;
  maxTombstones;
  now;
  frames = /* @__PURE__ */ new Map();
  latestActionableFrameId = null;
  tombstones = /* @__PURE__ */ new Map();
  constructor(options) {
    if (!options.session_id) throw new Error("FrameRegistry session_id must be non-empty");
    const maxFrames = options.max_frames ?? 16;
    const maxTombstones = options.max_tombstones ?? Math.max(32, maxFrames * 4);
    if (!Number.isInteger(maxFrames) || maxFrames < 1) {
      throw new Error("FrameRegistry max_frames must be a positive integer");
    }
    if (!Number.isInteger(maxTombstones) || maxTombstones < 1) {
      throw new Error("FrameRegistry max_tombstones must be a positive integer");
    }
    this.session_id = options.session_id;
    this.maxFrames = maxFrames;
    this.maxTombstones = maxTombstones;
    this.now = options.now ?? Date.now;
  }
  register(input) {
    if (input.session_id !== this.session_id) {
      throw new FrameRegistryError(
        "cross_session_frame",
        `frame "${input.frame_id}" belongs to another session`,
        input.frame_id,
      );
    }
    if (this.frames.has(input.frame_id) || this.tombstones.has(input.frame_id)) {
      throw new FrameRegistryError(
        "duplicate_frame",
        `frame_id "${input.frame_id}" has already been issued and cannot be reused`,
        input.frame_id,
      );
    }
    if (input.image_ref.frame_id !== input.frame_id) {
      throw new Error("FrameDescriptor image_ref.frame_id must match frame_id");
    }
    const descriptor = cloneAndFreeze({
      ...input,
      image_ref: {
        frame_id: input.frame_id,
        width: input.delivered.width,
        height: input.delivered.height,
        actionable: input.actionable,
      },
    });
    this.frames.set(descriptor.frame_id, descriptor);
    if (descriptor.actionable) {
      this.latestActionableFrameId = descriptor.frame_id;
    }
    this.evictOverflow();
    return descriptor;
  }
  resolve(frame_id) {
    const tombstone = this.tombstones.get(frame_id);
    if (tombstone) {
      throw new FrameRegistryError(tombstone, this.recoveryMessage(frame_id, tombstone), frame_id);
    }
    const frame = this.frames.get(frame_id);
    if (!frame) {
      throw new FrameRegistryError(
        "unknown_frame",
        this.recoveryMessage(frame_id, "unknown_frame"),
        frame_id,
      );
    }
    if (this.now() > frame.expires_at_ms) {
      this.frames.delete(frame_id);
      this.rememberTombstone(frame_id, "expired_frame");
      throw new FrameRegistryError(
        "expired_frame",
        this.recoveryMessage(frame_id, "expired_frame"),
        frame_id,
      );
    }
    if (!frame.actionable) {
      throw new FrameRegistryError(
        "non_actionable_frame",
        `frame_id "${frame_id}" is not actionable (${frame.non_actionable_reason ?? "unknown reason"}); capture a new image before acting`,
        frame_id,
      );
    }
    return frame;
  }
  /**
   * Resolve model-supplied pixel authority. Retained descriptors remain
   * actionable until TTL/LRU/actionability checks fail them closed.
   */
  resolveForAction(frame_id) {
    return this.resolve(frame_id);
  }
  /**
   * Bind model-visible pixels to this transport's current raster authority.
   *
   * frame_id 是 transport 内部权限，默认坐标动作不要求模型转抄。这里仍复用
   * resolveForAction 的 TTL/actionability 检查；没有权威帧时 fail-closed。
   */
  resolveLatestForAction() {
    if (this.latestActionableFrameId === null) {
      throw new FrameRegistryError(
        "unknown_frame",
        // 还原修正（2026-11-18，G12）：无权威帧的恢复指引旧稿误写成「call screenshot,
        // zoom, or get_app_state」，但 screenshot 与 zoom 已不进 14 工具面（R4.3），
        // 模型照指引调用会得到 Unknown tool。官方文案只指 get_app_state。
        // 证据：upstream/zcode-cua-0.6.5.index.js:39153
        "no actionable frame is available in this transport; call get_app_state with include_screenshot=true before using image coordinates",
      );
    }
    return this.resolveForAction(this.latestActionableFrameId);
  }
  get(frame_id) {
    return this.frames.get(frame_id) ?? null;
  }
  tombstoneReason(frame_id) {
    return this.tombstones.get(frame_id) ?? null;
  }
  clear() {
    for (const id of this.frames.keys()) this.rememberTombstone(id, "evicted_frame");
    this.frames.clear();
    this.latestActionableFrameId = null;
  }
  evictOverflow() {
    while (this.frames.size > this.maxFrames) {
      const oldest = this.frames.keys().next().value;
      if (oldest === void 0) break;
      this.frames.delete(oldest);
      this.rememberTombstone(oldest, "evicted_frame");
    }
  }
  rememberTombstone(frame_id, reason) {
    this.tombstones.delete(frame_id);
    this.tombstones.set(frame_id, reason);
    while (this.tombstones.size > this.maxTombstones) {
      const oldest = this.tombstones.keys().next().value;
      if (oldest === void 0) break;
      this.tombstones.delete(oldest);
    }
  }
  recoveryMessage(frame_id, reason) {
    // 还原修正（2026-11-18，G12）：TTL 过期/墓碑的恢复指引旧稿误写成「call screenshot,
    // zoom, or get_app_state again」，screenshot 与 zoom 已不在 14 工具面（R4.3），
    // 照指引调用会得到 Unknown tool。官方文案只要求重取带截图的 get_app_state。
    // 证据：upstream/zcode-cua-0.6.5.index.js:39187
    return `frame_id "${frame_id}" is ${reason.replaceAll("_", " ")}; call get_app_state with include_screenshot=true again, then resubmit x/y chosen from the new raster; frame binding is internal`;
  }
};
var DEFAULT_MAX_STATES = 8;
var DEFAULT_MAX_FRAMES = 16;
var DEFAULT_FRAME_TTL_MS = 10 * 60 * 1e3;
var MAX_EMPTY_TREE_WARMUPS = 32;
// 官方 dist server.js:116247（2026-11-18 复核修正）：MAX_MODEL_VISIBLE_TREES=16。
// 旧稿误还原为 8 且注释未声明分歧——位移台账与 pendingEffectBaselines 的 LRU
// 驱逐上限因此只有官方一半，同一 app 第 9..16 次之前的观察提前失去位移对照
// （modelVisibleIdentityAt 返回 undefined → resolveElement 跳过检测直接放行），
// #3/#4 元素位移防护的覆盖窗口被无故缩短。对齐官方数值，非有意分歧。
var MAX_MODEL_VISIBLE_TREES = 16;
var AccessibilitySession = class {
  // 还原补齐（2026-11-18，G7）：win32 操作证据状态机三字段——还原稿此前只还原了
  // client 侧调用面（client.ts call() 的 windows_operation_context 注入与回执证据
  // 剥离），会话侧状态机整体缺失，win32 上每次 broker 调用都会因方法不存在抛
  // TypeError，windows_operation_evidence/associations 证据链（存续、跨代判定、
  // 菜单关联证明）完全不存在。官方证据：upstream/zcode-cua-0.6.5.index.js
  // :39372-39374（字段表）、:39739-39741（clear 复位）。
  windowsOperationGeneration = 0;
  windowsOperationPending;
  windowsOperationAssociations = [];
  /** Insertion-ordered map — `Map` iteration is insertion order, so the
   * first entry is the least-recently-used. Re-touching on `get` moves an
   * entry to the end (most-recently-used). */
  entries = /* @__PURE__ */ new Map();
  maxStates;
  counter = 0;
  frameRegistry;
  frameSessionId;
  issuedFrameIds = /* @__PURE__ */ new Set();
  frameGeneration = 0;
  /** Stable native display id selected by this MCP transport. */
  // 还原修正（2026-11-19）：官方此孤立注释后无任何字段（upstream/zcode-cua-0.6.5.
  // index.js:39428-39431，直连 observation 注释）。还原稿曾据此注释复活会话粘滞
  // display 选择面（本注释所指的稳定 display id 字段、其设置/读取/清除三方法、
  // clear() 复位、screenshot 粘滞传参与 cursor_position 的所选 display 输出键）。
  // 官方唯一显示选择通道是逐调用传参（:38546 `options.displayId ?? null`），官方
  // 全文件对上述粘滞选择符号 rg 零命中，整面已退役。
  /** Consecutive observation state is transport-scoped just like state ids
   * and visual frames. One HTTP client must not nudge another client to act. */
  lastObservationKey = null;
  observationRepeatCount = 0;
  /** App/window identities that already received the one-shot empty AX-tree warmup. */
  emptyTreeWarmups = /* @__PURE__ */ new Set();
  // 还原修正（2026-11-18）：此处原有一句孤立注释「动作进入原生调用后，本次引用的
  // 旧观察不再具有执行权限。」+ `supersededStateIds` Set——还原稿把官方已删除的
  // 0.5.x 主动作废机制复活了。官方 0.6.5 字段表无此 Set，且官方自己的注释明言该
  // 孤立注释是「某个被移除机制的残留」。整套机制（含 remember/get/has 与各查询
  // 方法里的过滤）已删除，依据见下方 requiresRefresh 处墓碑。
  // 证据：upstream/zcode-cua-0.6.5.index.js:39433-39451。
  /** 模型可见树台账（官方 dist:116425-116490，2026-11-18 元素位移防护）：
   * 只在树真的跨越到模型时记录（publicAppState 处），供 resolveElement 把
   * 「模型看到的第 N 项」与当前树同位置对照。LRU 上限 MAX_MODEL_VISIBLE_TREES。 */
  modelVisibleTrees = /* @__PURE__ */ new Map();
  /**
   * app/窗口 → 「上一次以 return_state=none 派发的动作，其动作前观察的指纹」。
   * 由下一次观察取出比较，见 recordPendingEffectBaseline（官方 dist:116244-116246）。
   */
  pendingEffectBaselines = /* @__PURE__ */ new Map();
  constructor(maxStates = DEFAULT_MAX_STATES) {
    if (!Number.isInteger(maxStates) || maxStates < 1) {
      throw new Error(
        `AccessibilitySession maxStates must be a positive integer (got ${maxStates})`,
      );
    }
    this.maxStates = maxStates;
    this.frameSessionId = `session-${randomUUID()}`;
    this.frameRegistry = new FrameRegistry({
      session_id: this.frameSessionId,
      max_frames: DEFAULT_MAX_FRAMES,
    });
  }
  // 还原补齐（2026-11-18，G7）：win32 操作上下文构造器——每次 broker 调用前由
  // client.ts call() 在 win32 上取用（mutation=动作类调用），把会话侧已证明的根
  // 窗口/独立根/待判定证据/菜单关联随请求带给 Helper；依赖 frame_surfaces 与
  // independent_candidates（观察侧字段已落库，见本文件 publicAppState 展开）。
  // 官方证据：upstream/zcode-cua-0.6.5.index.js:39375-39402（组
  // windows_operation_context：session_id/session_generation/root_window_id/
  // presentation_window_id/presentation_independent_root/independent_root/
  // pending/associations/operation_surface_ids）。
  windowsOperationContext(params, mutation) {
    let ref = params.app_ref;
    if (ref?.bundle_id) {
      const path = ref.bundle_id.replaceAll("/", "\\").toLowerCase();
      const matching = [...this.entries.values()]
        .reverse()
        .find(
          (state2) =>
            (ref.pid === void 0 || state2.app.pid === ref.pid) &&
            state2.app.bundle_id?.replaceAll("/", "\\").toLowerCase() === path,
        );
      if (matching?.app.bundle_id) ref = { ...ref, bundle_id: matching.app.bundle_id };
    }
    const state = ref
      ? this.latestStateForAppRef(ref, { ignoreWindow: ref.window_id === void 0 }) ??
        (ref.window_id !== void 0
          ? this.latestStateForAppRef(ref, { ignoreWindow: true })
          : void 0)
      : this.latestState();
    const rootId = ref?.window_id ?? state?.window.window_id;
    if (mutation) {
      this.windowsOperationGeneration++;
      this.windowsOperationPending = void 0;
    }
    if (!rootId) return void 0;
    const provenRoot = state?.frame_surfaces?.some((surface) => surface.window_id === rootId);
    const independent =
      (state?.window.window_id === rootId && state.window.independent_root === true) ||
      (!provenRoot &&
        [...this.entries.values()].some((old) =>
          old.independent_candidates?.some((candidate) => candidate.window_id === rootId),
        ));
    return {
      session_id: this.frameSessionId,
      session_generation: this.windowsOperationGeneration,
      root_window_id: rootId,
      ...(state?.window.presentation_window_id
        ? { presentation_window_id: state.window.presentation_window_id }
        : {}),
      ...(state?.window.presentation_independent_root
        ? { presentation_independent_root: true }
        : {}),
      ...(independent ? { independent_root: true } : {}),
      ...(this.windowsOperationPending ? { pending: this.windowsOperationPending } : {}),
      associations: this.windowsOperationAssociations.filter(
        (proof) => proof.root.window_id === rootId,
      ),
      operation_surface_ids: [
        ...new Set(
          [...this.entries.values()].flatMap((old) =>
            old.frame_surfaces
              ?.filter((surface) => surface.relation === "operation_association")
              .map((surface) => surface.window_id) ?? [],
          ),
        ),
      ],
    };
  }
  // 还原补齐（2026-11-18，G7）：接收 Helper 回执里的 win32 操作证据——同代才收
  // （跨代丢弃，防旧动作的证据污染新动作），windows_operation_evidence 寄存为
  // pending 并清掉同根旧关联，windows_operation_associations 对该根覆盖式合并。
  // 官方证据：upstream/zcode-cua-0.6.5.index.js:39403-39417。
  acceptWindowsOperationResult(context, result) {
    if (
      !context ||
      context.session_generation !== this.windowsOperationGeneration ||
      !result ||
      typeof result !== "object"
    )
      return;
    const packet = result;
    if (packet.windows_operation_evidence?.session_id === this.frameSessionId) {
      this.windowsOperationPending = structuredClone(packet.windows_operation_evidence);
      this.windowsOperationAssociations = this.windowsOperationAssociations.filter(
        (proof) => proof.root.window_id !== packet.windows_operation_evidence.before.root.window_id,
      );
    }
    if (packet.windows_operation_associations) {
      this.windowsOperationAssociations = [
        ...this.windowsOperationAssociations.filter(
          (proof) => proof.root.window_id !== context.root_window_id,
        ),
        ...structuredClone(packet.windows_operation_associations),
      ];
      if (packet.windows_operation_associations.length > 0) this.windowsOperationPending = void 0;
    }
  }
  issueFrame(input) {
    const createdAt = Date.now();
    this.frameGeneration += 1;
    let frameId;
    do {
      frameId = `frame-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    } while (this.issuedFrameIds.has(frameId));
    this.issuedFrameIds.add(frameId);
    const descriptor = {
      ...input,
      frame_id: frameId,
      session_id: this.frameSessionId,
      generation: this.frameGeneration,
      transform_version: FRAME_PIXEL_TRANSFORM_VERSION,
      created_at_ms: createdAt,
      expires_at_ms: createdAt + (input.ttl_ms ?? DEFAULT_FRAME_TTL_MS),
      image_ref: {
        frame_id: frameId,
        width: input.delivered.width,
        height: input.delivered.height,
        actionable: input.actionable,
      },
    };
    delete descriptor.ttl_ms;
    return this.frameRegistry.register(descriptor);
  }
  /** Next monotonic state_id `s-N`, matching Python's `f"s-{self._counter}"`. */
  nextStateId() {
    this.counter += 1;
    return `s-${this.counter}`;
  }
  /** Cache a freshly observed state. Re-inserting an existing state_id
   * refreshes its LRU position (mirrors `_states[state_id] = state` followed
   * by the move_to_end in Python's per-app LRU). Evicts the oldest entry
   * when over capacity. */
  remember(state) {
    const parsedCounter = /^s-(\d+)$/.exec(state.state_id);
    if (parsedCounter) this.counter = Math.max(this.counter, Number(parsedCounter[1]));
    if (this.entries.has(state.state_id)) {
      this.entries.delete(state.state_id);
    }
    this.entries.set(state.state_id, state);
    while (this.entries.size > this.maxStates) {
      const oldest = this.entries.keys().next().value;
      if (oldest === void 0) break;
      this.entries.delete(oldest);
    }
  }
  /** Look up a cached state. Returns null if unknown/evicted (mirrors
   * Python's `StateError` path — callers surface that as a soft MCP error
   * so the model re-runs `get_app_state`). Touches the entry to refresh its
   * LRU position on hit. */
  get(state_id) {
    const state = this.entries.get(state_id);
    if (!state) return null;
    this.entries.delete(state_id);
    this.entries.set(state_id, state);
    return state;
  }
  has(state_id) {
    return this.entries.has(state_id);
  }
  /** 在原生调用前冻结基线，不改变任何可执行状态。 */
  beginMutation(appRef2, preStateId) {
    const preActionState =
      preStateId === null
        ? null
        : preStateId === void 0
          ? this.latestStateForAppRef(appRef2)
          : (this.entries.get(preStateId) ?? null);
    const scope = mutationScopeFrom(appRef2, preActionState);
    if (!mutationScopeHasAppIdentity(scope)) {
      throw new Error(
        "Element mutation requires a verified app identity before dispatch. action_sent=false.",
      );
    }
    return {
      scope,
      preActionState,
    };
  }
  // 墓碑（还原自官方切片 39545-39555，官方 dist server.js ≈116294-116345）：
  // 这里原有 `markMutationDispatched` / `consumeReferencedState` —— 动作派发后把
  // 它引用的那次观察打上"已消费"标记，后续任何解析都不得再落在它上面（服务端
  // 重放保护）。
  //
  // 模型侧不暴露 stateId，索引一直按该 app 最新一次观察解析；失效检测是被动的
  // （元素消失时才报 "The element ID is no longer valid"）而不是主动作废。
  // 保留的等价保护：索引解析出的 `native` 是 Helper 每次观察签发的元素 token，
  // 元素真的消失/被替换时 Helper 直接 fail-closed。
  //
  // 副作用：连续两次动作之间不再强制重新观察。这是有意的 —— 正是这条强制
  // 导致模型被 STALE_STATE 反复打断。
  //
  // 2026-11-18 对齐官方：还原稿曾把该机制整套复活（supersededStateIds Set、
  // remember/get/has 的作废分支、lastStateId/lastStateIdFor/latestStateForAppRef
  // 的过滤、isSuperseded 查询与 clear 的清空），官方 0.6.5 状态缓存类里这些
  // 全部不存在，已按官方形态删除。证据：upstream/zcode-cua-0.6.5.index.js
  // :39421-39456（字段表）、:39504-39530（remember/get/has）、:39574-39617
  // （三个查询方法）、:39738-39747（clear）。
  requiresRefresh(appRef2) {
    void appRef2;
    return false;
  }
  /** 会话里最近一次观察（不限 app）。元素索引在调用方完全没给 app_ref 时退到这里。
   * 还原自官方 dist server.js:116359-116365（observationForIndex 的 fallback）。 */
  latestState() {
    let last = null;
    for (const state of this.entries.values()) last = state;
    return last;
  }
  /**
   * The most-recently-used state_id (last key — `Map` iteration is touch
   * order, so the last key is MRU), or null when no state is cached. Used to
   * tell the model which state_id to reuse for a delta/no_change response,
   * which does not ingest a fresh tree and therefore does not assign a new
   * session id. Never surface the broker's own snapshot counter id — the
   * resolver only knows session-assigned ids.
   */
  lastStateId() {
    let last = null;
    for (const id of this.entries.keys()) {
      last = id;
    }
    return last;
  }
  /**
   * Return the newest cached state that belongs to the observed app/window.
   * Incremental broker replies carry no element tree, so their frontend
   * state_id may only reuse a baseline with the same ownership boundary.
   */
  lastStateIdFor(app, window2, options: any = {}) {
    const states = [...this.entries.values()].reverse();
    for (const state of states) {
      if ((options as any).requireImage && !state.has_image) continue;
      if (!sameApp(state.app, app) || !sameWindow(state.window, window2)) continue;
      return state.state_id;
    }
    return null;
  }
  /**
   * Return the newest cached pre-action state matching an app_ref. Action
   * verification uses this immutable observation as its baseline; the broker
   * may successfully accept an input event while the target UI ignores it.
   */
  latestStateForAppRef(appRef2, options: any = {}) {
    if (!appRef2 || typeof appRef2 !== "object" || Array.isArray(appRef2)) return null;
    const ref = appRef2;
    const hasIdentity =
      typeof ref.pid === "number" ||
      typeof ref.bundle_id === "string" ||
      typeof ref.name === "string";
    if (!hasIdentity) return null;
    const matches = [];
    for (const state of [...this.entries.values()].reverse()) {
      if (typeof ref.pid === "number" && state.app.pid !== ref.pid) continue;
      if (typeof ref.bundle_id === "string" && state.app.bundle_id !== ref.bundle_id) continue;
      if (typeof ref.name === "string" && state.app.name !== ref.name) continue;
      if (
        !(options as any).ignoreWindow &&
        typeof ref.window_id === "number" &&
        state.window.window_id !== ref.window_id
      )
        continue;
      matches.push(state);
    }
    if (matches.length === 0) return null;
    if (!(options as any).ignoreWindow && typeof ref.window_id !== "number") {
      const windowIds2 = new Set(matches.map((state) => state.window.window_id));
      if (windowIds2.size > 1) return null;
    }
    return matches[0] ?? null;
  }
  // 还原修正（2026-11-19）：此处原有会话粘滞显示选择三方法（设置/读取/清除所选
  // display id）——官方 0.6.5 无此方法族（官方全文件 rg 零命中，证据见上方字段表
  // 墓碑 upstream/zcode-cua-0.6.5.index.js:39428-39431）。官方显示选择只走逐调用
  // 通道（:38546 `options.displayId ?? null`），已随粘滞字段一并退役。
  /** Record a fingerprint and return its consecutive count in this session. */
  noteObservation(key) {
    if (this.lastObservationKey === key) {
      this.observationRepeatCount += 1;
    } else {
      this.lastObservationKey = key;
      this.observationRepeatCount = 1;
    }
    return this.observationRepeatCount;
  }
  /** Reset only the repeat-observation streak (test/diagnostic helper). */
  resetObservationFingerprint() {
    this.lastObservationKey = null;
    this.observationRepeatCount = 0;
  }
  /**
   * 记下这棵树的元素身份——**只在树真的跨越到模型时调用**（observation.ts 的
   * publicAppState 处），否则台账会把模型没看过的树当成看过的，校验反而失真。
   * 还原自官方 dist server.js:116425-116443（2026-11-18 元素位移防护）。
   */
  recordModelVisibleTree(state) {
    const key = modelVisibleKey(state);
    this.modelVisibleTrees.delete(key);
    this.modelVisibleTrees.set(
      key,
      state.elements.map((element) => ({
        fingerprint: captureFingerprint(element, state.app.bundle_id, state.window),
        // 指纹里的 title 是归一化过的（小写 + 空白归一），只能用来比较。面向模型的
        // 文案必须用原样标题 —— 报 `AXButton "save"` 而实际界面上写着 "Save"，模型会去
        // 找一个不存在的控件。
        displayTitle: element.title ?? "",
      })),
    );
    while (this.modelVisibleTrees.size > MAX_MODEL_VISIBLE_TREES) {
      const oldest = this.modelVisibleTrees.keys().next();
      if (oldest.done) break;
      this.modelVisibleTrees.delete(oldest.value);
    }
  }
  /** 模型上次在这个 app/窗口 的第 index 项看到的**完整指纹**（重取判据）。
   * 还原自官方 dist server.js:116444-116447。 */
  modelVisibleFingerprintAt(state, index) {
    return this.modelVisibleTrees.get(modelVisibleKey(state))?.[index]?.fingerprint;
  }
  /** 模型上次在该位置看到的**原样**标题（仅用于面向模型的文案）。
   * 还原自官方 dist server.js:116448-116451。 */
  modelVisibleDisplayTitleAt(state, index) {
    return this.modelVisibleTrees.get(modelVisibleKey(state))?.[index]?.displayTitle;
  }
  /**
   * 模型看到的那棵树里，该身份出现过几次。
   *
   * 用途是「重取无从开始」那一档：判据在**原始树**里就已经不唯一时，重取无从开始，
   * 应该直接告诉模型
   * 「你选的这个锚点从一开始就不唯一」，而不是先去当前树里捞一把再报歧义。
   * 真机地图树实测：可按元素里有 20% 落在重复身份组，所以这一档不是理论情况。
   * 还原自官方 dist server.js:116452-116464。
   */
  modelVisibleIdentityCount(state, identity) {
    const tree = this.modelVisibleTrees.get(modelVisibleKey(state));
    if (!tree) return 0;
    let count = 0;
    for (const entry of tree) {
      if (identityOfFingerprint(entry.fingerprint) === identity) count += 1;
    }
    return count;
  }
  /**
   * 模型上次在这个 app/窗口 看到的第 index 项是什么身份。undefined = 无从对照
   * （没记录过，或该位置当时不存在），此时调用方**不得**据此拒绝：证明不了就别拦。
   * 还原自官方 dist server.js:116465-116470。
   */
  modelVisibleIdentityAt(state, index) {
    const fingerprint = this.modelVisibleFingerprintAt(state, index);
    return fingerprint === void 0 ? void 0 : identityOfFingerprint(fingerprint);
  }
  /**
   * 以 return_state=none 派发的动作，把动作前的观察指纹寄存到这里，等**下一次**观察
   * 取出比较 —— 那次观察本来就要做全量 capture，所以效果证据是零额外开销的。
   * 还原自官方 dist server.js:116472-116485（2026-11-18 #12）。
   *
   * 为什么必须推迟（2026-09-15 真机）：模型面的 SDK 恒不传 return_state，工具默认
   * `none`，于是动作自己那一步没有观察、算不出效果；而回执又只是个纯文本块，
   * projectToHost 只转发媒体/错误/structured，纯文本到不了模型。两条一起导致
   * 「按了没生效」在模型侧完全不可见 —— 而这正是文档教模型写的
   * `click(n); getAXState()` 写法。把判定挂到下一次观察上，信息就落在模型必读的树文本里。
   *
   * 每个 app/窗口只保留最近一条：更早的没被观察过的动作已经无从归因。
   */
  recordPendingEffectBaseline(state, fingerprint, kind) {
    this.pendingEffectBaselines.set(modelVisibleKey(state), { fingerprint, kind });
    while (this.pendingEffectBaselines.size > MAX_MODEL_VISIBLE_TREES) {
      const oldest = this.pendingEffectBaselines.keys().next();
      if (oldest.done) break;
      this.pendingEffectBaselines.delete(oldest.value);
    }
  }
  /**
   * 取出并清除该 app/窗口 待判定的动作前指纹。一次性：判过就不再重复提醒，
   * 否则同一次没生效的动作会在后续每一次观察里反复出现。
   * 还原自官方 dist server.js:116497-116503。
   */
  takePendingEffectBaseline(state) {
    const key = modelVisibleKey(state);
    const pending = this.pendingEffectBaselines.get(key);
    this.pendingEffectBaselines.delete(key);
    return pending;
  }
  /**
   * Claim the one allowed empty-tree warmup for this app/window in this
   * transport session. Stable canvas/video windows may legitimately expose
   * no AX nodes, so repeated observations must not pay another capture.
   */
  claimEmptyTreeWarmup(app, window2) {
    const appKey =
      typeof app.pid === "number"
        ? `pid:${app.pid}`
        : typeof app.bundle_id === "string" && app.bundle_id
          ? `bundle:${app.bundle_id.toLowerCase()}`
          : `name:${app.name ?? ""}`;
    const windowKey =
      typeof window2.window_id === "number"
        ? `wid:${window2.window_id}`
        : `geometry:${window2.title ?? ""}:${window2.bounds?.join(",") ?? ""}`;
    const key = `${appKey}|${windowKey}`;
    if (this.emptyTreeWarmups.has(key)) return false;
    this.emptyTreeWarmups.add(key);
    while (this.emptyTreeWarmups.size > MAX_EMPTY_TREE_WARMUPS) {
      const oldest = this.emptyTreeWarmups.values().next().value;
      if (oldest === void 0) break;
      this.emptyTreeWarmups.delete(oldest);
    }
    return true;
  }
  /** Test hook — drop every cached state and reset the counter. */
  clear() {
    // 还原补齐（2026-11-18，G7）：win32 操作证据状态机复位——generation 自增而非
    // 归零，使清库前签发的 context 全部判为跨代，旧证据不再被 accept 收回。
    // 官方证据：upstream/zcode-cua-0.6.5.index.js:39739-39741。
    this.windowsOperationGeneration++;
    this.windowsOperationPending = void 0;
    this.windowsOperationAssociations = [];
    this.entries.clear();
    this.counter = 0;
    this.frameRegistry.clear();
    // 还原修正（2026-11-19）：删去还原稿自加的所选 display 复位行——官方 clear()
    // 此处 frameRegistry.clear() 直连 emptyTreeWarmups.clear()，无 display 复位
    // （upstream/zcode-cua-0.6.5.index.js:39744-39745）。
    this.emptyTreeWarmups.clear();
    this.resetObservationFingerprint();
  }
  /** Current cache size (test/diagnostic helper). */
  get size() {
    return this.entries.size;
  }
};
function mutationScopeFrom(appRef2, fallback) {
  const ref = appRef2 && typeof appRef2 === "object" && !Array.isArray(appRef2) ? appRef2 : {};
  return {
    pid: typeof ref.pid === "number" ? ref.pid : (fallback?.app.pid ?? null),
    bundle_id:
      typeof ref.bundle_id === "string" ? ref.bundle_id : (fallback?.app.bundle_id ?? null),
    name: typeof ref.name === "string" ? ref.name : (fallback?.app.name ?? null),
    window_id:
      typeof ref.window_id === "number" ? ref.window_id : (fallback?.window.window_id ?? null),
  };
}
function mutationScopeHasAppIdentity(scope) {
  return scope.pid !== null || Boolean(scope.bundle_id || scope.name);
}
function sameApp(cached2, observed) {
  if (typeof observed.pid === "number") return cached2.pid === observed.pid;
  if (typeof observed.bundle_id === "string" && observed.bundle_id) {
    return cached2.bundle_id === observed.bundle_id;
  }
  if (typeof observed.name === "string" && observed.name) {
    return cached2.name === observed.name;
  }
  return false;
}
function sameWindow(cached2, observed) {
  if (typeof observed.window_id === "number") {
    return cached2.window_id === observed.window_id;
  }
  if (typeof observed.title !== "string" || !Array.isArray(observed.bounds)) {
    return false;
  }
  return (
    cached2.title === observed.title &&
    cached2.bounds.length === observed.bounds.length &&
    cached2.bounds.every((value, index) => value === observed.bounds?.[index])
  );
}
var defaultSession = null;
var sessionContext = new AsyncLocalStorage();
function currentAccessibilitySession() {
  return sessionContext.getStore();
}
function getDefaultSession() {
  const contextualSession = sessionContext.getStore();
  if (contextualSession) return contextualSession;
  if (!defaultSession) defaultSession = new AccessibilitySession();
  return defaultSession;
}
function runWithSession(session, callback) {
  return sessionContext.run(session, callback);
}
var ActionTier = {
  READ_ONLY: "read_only",
  T1_INPUT: "t1_input",
  SAFETY_CONTROL: "safety_control",
};
// 还原自 0.6.5 切段 :39819-39849（R4.3）：tier 表随十四工具面收缩对齐——
// paste 为 T1_INPUT；被剔除的 17 个非官方工具不再登记（toolAnnotationsFor 仅按
// TOOL_NAMES 消费，多余条目会掩盖 manifest drift 报错）。
var READ_ONLY_TOOLS = /* @__PURE__ */ new Set([
  "list_apps",
  "list_windows",
  "get_app_state",
  "request_access",
]);
var SAFETY_CONTROL_TOOLS = /* @__PURE__ */ new Set(["stop_computer_control"]);
var TIER_TABLE = Object.freeze({
  // OBSERVATION (4)
  list_apps: ActionTier.READ_ONLY,
  list_windows: ActionTier.READ_ONLY,
  get_app_state: ActionTier.READ_ONLY,
  // POINTER (3)
  left_click: ActionTier.T1_INPUT,
  scroll: ActionTier.T1_INPUT,
  left_click_drag: ActionTier.T1_INPUT,
  // KEYBOARD (4)
  type: ActionTier.T1_INPUT,
  set_value: ActionTier.T1_INPUT,
  select_text: ActionTier.T1_INPUT,
  key: ActionTier.T1_INPUT,
  // SEMANTIC (1)
  perform_action: ActionTier.T1_INPUT,
  // PASTE (1)
  paste: ActionTier.T1_INPUT,
  // RUNTIME (2)
  request_access: ActionTier.READ_ONLY,
  stop_computer_control: ActionTier.SAFETY_CONTROL,
});
function classifyTier(name) {
  if (READ_ONLY_TOOLS.has(name)) return ActionTier.READ_ONLY;
  if (SAFETY_CONTROL_TOOLS.has(name)) return ActionTier.SAFETY_CONTROL;
  return ActionTier.T1_INPUT;
}
for (const [name, tier] of Object.entries(TIER_TABLE)) {
  const expected = classifyTier(name);
  if (tier !== expected) {
    throw new Error(
      `tier-table.ts: TIER_TABLE["${name}"] = "${tier}" but allow-sets classify it as "${expected}"`,
    );
  }
}
var RESTRICTED_MODE_TIERS = /* @__PURE__ */ new Set(["read_only", "safety_control"]);
function toolAnnotationsFor(name) {
  if (!(name in TIER_TABLE)) {
    throw new Error(
      `toolAnnotationsFor: unknown tool name "${name}" \u2014 not present in TIER_TABLE (manifest drift)`,
    );
  }
  const tier = TIER_TABLE[name];
  if (RESTRICTED_MODE_TIERS.has(tier)) {
    return { readOnlyHint: true, destructiveHint: false };
  }
  return { readOnlyHint: false, destructiveHint: true };
}
var DEFAULT_MCP_SESSION_KEY = randomBytes(8).toString("hex");
function toolSession(deps) {
  return deps.session ?? getDefaultSession();
}
function toolSessionKey(deps) {
  return deps.sessionKey ?? DEFAULT_MCP_SESSION_KEY;
}
function toolKillSwitch(deps) {
  return deps.killSwitch ?? getDefaultKillSwitch();
}
var sharpPromise = null;
function loadSharp() {
  if (!sharpPromise) {
    try {
      // 官方 dist server.js:117413-117419（字节偏移 0x461c0a，#N1 复核修正）：
      // requireBases 共 5 基且首位 ZCODE_CUA_PLUGIN_ROOT——宿主发射链
      // （apps/drora-cli bootstrap built-in-node-repl.ts:44）以该 env 指向 CUA
      // 插件根，发行布局下 vendor sharp 由插件根解析；此前还原漏抄首位基，
      // 独立插件安装场景会退化为宿主包解析链（找不到 sharp）。
      const requireBases = [
        process.env.ZCODE_CUA_PLUGIN_ROOT
          ? join(process.env.ZCODE_CUA_PLUGIN_ROOT, "package.json")
          : void 0,
        typeof import.meta.url === "string" && import.meta.url ? import.meta.url : void 0,
        typeof __filename === "string" && __filename ? __filename : void 0,
        process.env.ZCODE_PLUGIN_ROOT
          ? join(process.env.ZCODE_PLUGIN_ROOT, "package.json")
          : void 0,
        process.env.ZCODE_ALLOW_HOST_SHARP === "1" ? join(process.cwd(), "package.json") : void 0,
      ].filter((base) => typeof base === "string");
      let sharp;
      let lastError;
      for (const requireBase of new Set(requireBases)) {
        try {
          sharp = createRequire(requireBase)("sharp");
          break;
        } catch (error51) {
          lastError = error51;
        }
      }
      if (!sharp) throw lastError;
      if (typeof sharp !== "function" || typeof sharp.versions?.vips !== "string") {
        throw new Error("Resolved sharp runtime failed callable/libvips validation");
      }
      sharpPromise = Promise.resolve(sharp);
    } catch (error51) {
      sharpPromise = Promise.reject(error51);
    }
  }
  return sharpPromise;
}
// 还原自官方 dist :40651-40670（parseWindowsMenuAssociation）：win32 菜单/
// 弹层操作的关联 proof 逐字段校验。此前还原稿整段缺失，导致 capture_surfaces
// surface 记录无法解析 operation_association（G9）：relation 为
// operation_association 的 surface 无 proof 可比对，整组被判 malformed。
// 注意官方 process_start_time 正则无 u 标志（/^\d+$/），照抄。
function parseWindowsMenuAssociation(value) {
  if (!value || typeof value !== "object") return null;
  const proof = value;
  const identity = (item) =>
    !!item &&
    [item.window_id, item.pid, item.tid, item.window_generation, item.root_window_id].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) &&
    Number.isSafeInteger(item.owner_window_id) &&
    item.owner_window_id >= 0 &&
    typeof item.bundle_id === "string" &&
    item.bundle_id.length > 0 &&
    typeof item.process_start_time === "string" &&
    /^\d+$/.test(item.process_start_time) &&
    typeof item.visible === "boolean" &&
    Array.isArray(item.bounds) &&
    item.bounds.length === 4 &&
    item.bounds.every(Number.isFinite);
  if (
    proof.relation !== "operation_association" ||
    !identity(proof.root) ||
    !identity(proof.host) ||
    !identity(proof.candidate) ||
    !validTarget(proof.target) ||
    !["ax", "post_message", "foreground_send_input"].includes(proof.dispatch_path) ||
    !Array.isArray(proof.visible_windows) ||
    !proof.visible_windows.every(
      (item) =>
        Number.isSafeInteger(item.window_id) &&
        item.window_id > 0 &&
        Number.isSafeInteger(item.window_generation) &&
        item.window_generation > 0,
    ) ||
    !Array.isArray(proof.chain_window_ids) ||
    !proof.chain_window_ids.every((id) => Number.isSafeInteger(id) && id > 0) ||
    ![proof.session_id, proof.call_id, proof.method, proof.producer_id, proof.content_fingerprint].every(
      (s) => typeof s === "string" && s.length > 0,
    ) ||
    ![proof.session_generation, proof.mutation_sequence, proof.external_input_sequence].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    !["context_menu", "expand"].includes(proof.expected_menu) ||
    !["created", "hidden_to_visible"].includes(proof.visibility_transition)
  )
    return null;
  return structuredClone(proof);
}
// 还原自官方 dist :40671-40673（validTarget）：proof.target 的三选一判定
// （native 字符串 / point 有限坐标 / key+window_id）。仅被
// parseWindowsMenuAssociation 消费，官方为内部函数。
function validTarget(target) {
  return (
    !!target &&
    (typeof target.native === "string" && target.native.length > 0 ||
      (!!target.point && Number.isFinite(target.point.x) && Number.isFinite(target.point.y)) ||
      (typeof target.key === "string" &&
        target.key.length > 0 &&
        Number.isSafeInteger(target.window_id) &&
        target.window_id > 0))
  );
}
// 官方 dist :40674-40683 SURFACE_KINDS 共 8 种：还原稿此前只列 mac 侧 5 种，
// 漏了 Windows 侧 owned_popup/menu_popup/child_window（helper win.ts:815/:824/:873
// 会产出）。5 种集合会把带这些 kind 的 frame_surfaces/capture_surfaces 整组判废，
// 属还原缺漏，按官方补齐（此函数官方为 parseAppFrameObservationSurfaces :40711
// 与 parseAppFrameSurfaceSet :40738 共用）。
function asSurfaceKind(value) {
  return value === "window" ||
    value === "attached_dialog" ||
    value === "open_panel" ||
    value === "save_panel" ||
    value === "popover" ||
    value === "owned_popup" ||
    value === "menu_popup" ||
    value === "child_window"
    ? value
    : null;
}
// 还原自官方 dist :40684-40692（SURFACE_RELATIONS）+ :40696-40698
// （asSurfaceRelation）：观察侧 frame_surfaces 的 relation 合法集（7 种，
// 比 capture_surfaces 内联的两种判定宽——观察面只记账不 gate）。
function asSurfaceRelation(value) {
  return value === "presentation_root" ||
    value === "ax_descendant" ||
    value === "owner_chain" ||
    value === "menu_thread_parent" ||
    value === "uia_ancestor" ||
    value === "parent_chain" ||
    value === "operation_association"
    ? value
    : null;
}
// 还原自官方 dist :40699-40704（asBounds4）：观察侧 surfaces/candidates 的
// bounds 判定——4 元有限数字数组原样返回，不合规返回 null。
function asBounds4(value) {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(Number.isFinite)) {
    return null;
  }
  return value;
}
// 还原自官方 dist :40705-40727（parseAppFrameObservationSurfaces）：capture_app
// 观察侧 frame_surfaces 摄取。注意它与 capture_surfaces 的 parseAppFrameSurfaceSet
// 是两套结构（观察侧无指纹/order/operation_association，仅可选 layer 与
// class_name）；数组任一项非法即整组判废（void 0→不落库）。
function parseAppFrameObservationSurfaces(value) {
  if (value === void 0 || value === null) return null;
  if (!Array.isArray(value)) return void 0;
  const result = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return void 0;
    const kind = asSurfaceKind(entry.surface_kind);
    const relation = asSurfaceRelation(entry.relation);
    const bounds = asBounds4(entry.bounds);
    if (
      !kind ||
      !relation ||
      !bounds ||
      !Number.isSafeInteger(entry.window_id) ||
      entry.window_id <= 0 ||
      !Number.isSafeInteger(entry.owner_pid) ||
      entry.owner_pid <= 0 ||
      (entry.layer !== void 0 && !Number.isSafeInteger(entry.layer)) ||
      (entry.class_name !== void 0 && typeof entry.class_name !== "string")
    ) {
      return void 0;
    }
    result.push({
      window_id: entry.window_id,
      surface_kind: kind,
      relation,
      owner_pid: entry.owner_pid,
      bounds,
      ...(entry.layer !== void 0 ? { layer: entry.layer } : {}),
      ...(entry.class_name !== void 0 ? { class_name: entry.class_name } : {}),
    });
  }
  return result;
}
function parseAppFrameSurfaceSet(value) {
  if (value === void 0 || value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return void 0;
  const record2 = value;
  if (
    !Number.isSafeInteger(record2.presentation_window_id) ||
    record2.presentation_window_id <= 0 ||
    typeof record2.before_fingerprint !== "string" ||
    record2.before_fingerprint.length === 0 ||
    typeof record2.after_fingerprint !== "string" ||
    record2.after_fingerprint.length === 0 ||
    record2.order !== "front_to_back" ||
    !Array.isArray(record2.surfaces) ||
    record2.surfaces.length < 1 ||
    record2.surfaces.length > 64
  ) {
    return void 0;
  }
  const surfaces = record2.surfaces.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const surface = entry;
    const kind = asSurfaceKind(surface.surface_kind);
    // 官方 dist :40728-40732：capture_surfaces surface 记录与观察侧共用
    // asSurfaceRelation/asBounds4，且新增 operation_association proof 解析。
    // 还原稿此前内联只认 presentation_root/ax_descendant 两种 relation，
    // helper（app-frame-surfaces.ts）发出的 owner_chain/menu_thread_parent/
    // uia_ancestor/parent_chain/operation_association 会被判 malformed →
    // non_actionable_reason="capture_surfaces_unavailable"，win32 弹窗/菜单
    // 像素帧被错误 fail-closed（官方接受为 actionable），按官方补齐（G9）。
    const relation = asSurfaceRelation(surface.relation);
    const bounds = asBounds4(surface.bounds);
    const association =
      surface.operation_association === void 0
        ? void 0
        : parseWindowsMenuAssociation(surface.operation_association);
    if (
      !Number.isSafeInteger(surface.actual_window_id) ||
      surface.actual_window_id <= 0 ||
      !Number.isSafeInteger(surface.presentation_window_id) ||
      surface.presentation_window_id <= 0 ||
      !kind ||
      !relation ||
      !Number.isSafeInteger(surface.owner_pid) ||
      surface.owner_pid <= 0 ||
      typeof surface.owner_bundle_id !== "string" ||
      surface.owner_bundle_id.length === 0 ||
      !Number.isSafeInteger(surface.layer) ||
      !bounds ||
      (relation === "operation_association" &&
        (!association ||
          association.candidate.window_id !== surface.actual_window_id ||
          association.candidate.pid !== surface.owner_pid)) ||
      (surface.operation_association !== void 0 && !association) ||
      (surface.owner_tid !== void 0 &&
        (!Number.isSafeInteger(surface.owner_tid) || Number(surface.owner_tid) <= 0)) ||
      (surface.window_generation !== void 0 &&
        (!Number.isSafeInteger(surface.window_generation) ||
          Number(surface.window_generation) <= 0)) ||
      (surface.producer_id !== void 0 &&
        (typeof surface.producer_id !== "string" || !surface.producer_id)) ||
      (surface.process_start_time !== void 0 &&
        (typeof surface.process_start_time !== "string" ||
          !/^\d+$/u.test(surface.process_start_time)))
    ) {
      return null;
    }
    // 官方 dist :40754-40769：五个可选身份/proof 字段仅在存在时展开，
    // process_start_time 官方此处带 u 标志（/^\d+$/u，与 proof 内部的
    // /^\d+$/ 不同），已照抄。
    return {
      actual_window_id: surface.actual_window_id,
      ...(association ? { operation_association: association } : {}),
      ...(surface.owner_tid !== void 0 ? { owner_tid: surface.owner_tid } : {}),
      ...(surface.window_generation !== void 0
        ? { window_generation: surface.window_generation }
        : {}),
      ...(surface.producer_id !== void 0 ? { producer_id: surface.producer_id } : {}),
      ...(surface.process_start_time !== void 0
        ? { process_start_time: surface.process_start_time }
        : {}),
      presentation_window_id: surface.presentation_window_id,
      surface_kind: kind,
      relation,
      owner_pid: surface.owner_pid,
      owner_bundle_id: surface.owner_bundle_id,
      layer: surface.layer,
      bounds,
    };
  });
  if (surfaces.some((surface) => surface === null)) return void 0;
  return {
    presentation_window_id: record2.presentation_window_id,
    before_fingerprint: record2.before_fingerprint,
    after_fingerprint: record2.after_fingerprint,
    order: "front_to_back",
    surfaces,
  };
}
// 还原自官方 dist :40770-40792（parseAppFrameIndependentCandidates）：
// capture_app 观察侧 independent_candidates 摄取——独立根归因失败时的候选
// 窗口清单（window_id/pid/class_name/title/bounds/layer/attribution_failure）。
// 任一项非法即整组判废（void 0→不落库）。
function parseAppFrameIndependentCandidates(value) {
  if (value === void 0 || value === null) return null;
  if (!Array.isArray(value)) return void 0;
  const candidates = value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const candidate = entry;
    const bounds = asBounds4(candidate.bounds);
    if (
      !Number.isSafeInteger(candidate.window_id) ||
      candidate.window_id <= 0 ||
      !Number.isSafeInteger(candidate.pid) ||
      candidate.pid <= 0 ||
      typeof candidate.class_name !== "string" ||
      candidate.class_name.length === 0 ||
      (candidate.title !== null && typeof candidate.title !== "string") ||
      !Number.isSafeInteger(candidate.layer) ||
      typeof candidate.attribution_failure !== "string" ||
      candidate.attribution_failure.length === 0 ||
      !bounds
    ) {
      return null;
    }
    return {
      window_id: candidate.window_id,
      pid: candidate.pid,
      class_name: candidate.class_name,
      title: candidate.title ?? null,
      bounds,
      layer: candidate.layer,
      attribution_failure: candidate.attribution_failure,
    };
  });
  if (candidates.some((candidate) => candidate === null)) return void 0;
  return candidates;
}
// 还原自官方 dist :40793-40810（parseAppFrameDecorativeSummaries）：
// capture_app 观察侧 decorative_summaries 摄取——装饰性窗口摘要
// （label/count/representative_window_id）。任一项非法即整组判废。
function parseAppFrameDecorativeSummaries(value) {
  if (value === void 0 || value === null) return null;
  if (!Array.isArray(value)) return void 0;
  const summaries = value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const summary = entry;
    if (
      typeof summary.label !== "string" ||
      summary.label.length === 0 ||
      !Number.isSafeInteger(summary.count) ||
      summary.count <= 0 ||
      !Number.isSafeInteger(summary.representative_window_id) ||
      summary.representative_window_id <= 0
    ) {
      return null;
    }
    return {
      label: summary.label,
      count: summary.count,
      representative_window_id: summary.representative_window_id,
    };
  });
  if (summaries.some((summary) => summary === null)) return void 0;
  return summaries;
}
function asBounds(value, where) {
  if (!Array.isArray(value) || value.length !== 4) {
    throw new Error(`${where} must be a 4-number bounds array; got ${JSON.stringify(value)}`);
  }
  const nums = value.map(Number);
  if (!nums.every((n) => Number.isFinite(n))) {
    throw new Error(`${where} must contain finite numbers; got ${JSON.stringify(value)}`);
  }
  return nums;
}
function asElements(raw) {
  return raw.map((entry, i) => {
    if (!entry || typeof entry !== "object") {
      throw new Error(`capture_app element[${i}] must be an object; got ${typeof entry}`);
    }
    const el = entry;
    const bounds = asBounds(el.bounds, `capture_app element[${i}].bounds`);
    const actions = Array.isArray(el.actions) ? el.actions : [];
    return {
      role: typeof el.role === "string" ? el.role : "",
      kind: typeof el.kind === "string" ? el.kind : "",
      title: typeof el.title === "string" ? el.title : null,
      value: typeof el.value === "string" ? el.value : null,
      bounds,
      enabled: typeof el.enabled === "boolean" ? el.enabled : true,
      editable: typeof el.editable === "boolean" ? el.editable : false,
      actions,
      focused: typeof el.focused === "boolean" ? el.focused : false,
      ...(typeof el.selected === "boolean" ? { selected: el.selected } : {}),
      default_action: typeof el.default_action === "boolean" ? el.default_action : false,
      pressable: typeof el.pressable === "boolean" ? el.pressable : actions.includes("AXPress"),
      has_menu: typeof el.has_menu === "boolean" ? el.has_menu : actions.includes("AXShowMenu"),
      native: typeof el.native === "string" ? el.native : "",
      owner_pid: typeof el.owner_pid === "number" ? el.owner_pid : null,
      // 官方 dist server.js:117637：depth 原样透传——elementRow 的缩进
      // （" ".repeat(1 + min(depth, 24))）与 maxElements 截断的保祖先链都依赖它。
      ...(typeof el.depth === "number" ? { depth: el.depth } : {}),
      // 被采样的大容器：保留真实总数，供 formatAppStateTree 渲染 "of 274"。
      ...(typeof el.children_total === "number" && el.children_total > 0
        ? {
            children_total: el.children_total,
            ...(typeof el.children_shown === "number" ? { children_shown: el.children_shown } : {}),
          }
        : {}),
    };
  });
}
// 官方 dist :40854-40865（asSurfaceKind2）：window.surface_kind 归一处与
// asSurfaceKind 同一张 8 kind 表（官方各自内联数组）。还原稿此前只列 5 种，
// win32 owned_popup/menu_popup/child_window 会兜底成 "window"（:40964 官方
// `?? "window"` 只应兜真正非法值），按官方补齐（G9）。
function asSurfaceKind2(value) {
  return value === "window" ||
    value === "attached_dialog" ||
    value === "open_panel" ||
    value === "save_panel" ||
    value === "popover" ||
    value === "owned_popup" ||
    value === "menu_popup" ||
    value === "child_window"
    ? value
    : null;
}
async function probeScreenshotSize(screenshot) {
  if (!screenshot) return null;
  const data = screenshot.data;
  if (typeof data !== "string" || !data) return null;
  try {
    const sharp = await loadSharp();
    const meta3 = await sharp(Buffer.from(data, "base64")).metadata();
    if (
      typeof meta3.width === "number" &&
      typeof meta3.height === "number" &&
      meta3.width > 0 &&
      meta3.height > 0
    ) {
      return { width: meta3.width, height: meta3.height };
    }
    return null;
  } catch {
    return null;
  }
}
async function issueCaptureFrame(raw, app, window2, session) {
  const rasterSize = await probeScreenshotSize(raw.screenshot);
  if (!rasterSize || !raw.screenshot?.data) return null;
  const screenshotBlank = raw.screenshot_blank === true;
  const pointer = raw.pointer;
  const geometryVerified =
    raw.coordinate_contract === "frame_pixel_projection_v1" &&
    pointer !== null &&
    pointer !== void 0 &&
    [pointer.x, pointer.y, pointer.width, pointer.height].every(
      (part) => typeof part === "number" && Number.isFinite(part),
    ) &&
    (pointer.width ?? 0) > 0 &&
    (pointer.height ?? 0) > 0 &&
    typeof pointer.unit === "string" &&
    typeof raw.display?.topology_fingerprint === "string" &&
    raw.display.topology_fingerprint.length > 0;
  const px = geometryVerified ? pointer.x : 0;
  const py = geometryVerified ? pointer.y : 0;
  const pw = geometryVerified ? pointer.width : 0;
  const ph = geometryVerified ? pointer.height : 0;
  const parsedCaptureSurfaces = parseAppFrameSurfaceSet(raw.capture_surfaces);
  const captureSurfaces = parsedCaptureSurfaces ?? null;
  const malformedCaptureSurfaces =
    raw.capture_surfaces !== void 0 &&
    raw.capture_surfaces !== null &&
    parsedCaptureSurfaces === void 0;
  const surfaceStatus = raw.capture_surfaces_status;
  const nonActionableReason = screenshotBlank
    ? "screenshot_blank"
    : surfaceStatus === "capture_surfaces_changed"
      ? "capture_surfaces_changed"
      : surfaceStatus === "capture_surfaces_unavailable"
        ? "capture_surfaces_unavailable"
        : malformedCaptureSurfaces
          ? "capture_surfaces_unavailable"
          : raw.capture_surfaces &&
              raw.capture_surfaces.before_fingerprint !== raw.capture_surfaces.after_fingerprint
            ? "capture_surfaces_changed"
            : geometryVerified
              ? null
              : "capture_geometry_unverified";
  const frame = session.issueFrame({
    delivered: {
      width: rasterSize.width,
      height: rasterSize.height,
      format: raw.screenshot.format ?? "png",
      digest: `sha256:${createHash("sha256").update(Buffer.from(raw.screenshot.data, "base64")).digest("hex")}`,
      data: raw.screenshot.data,
    },
    source: {
      width: rasterSize.width,
      height: rasterSize.height,
      crop: { left: 0, top: 0, right: rasterSize.width, bottom: rasterSize.height },
    },
    pointer: {
      x: raw.pointer?.x ?? px,
      y: raw.pointer?.y ?? py,
      width: raw.pointer?.width ?? pw,
      height: raw.pointer?.height ?? ph,
      unit: raw.pointer?.unit ?? "point",
    },
    app: {
      bundle_id: app.bundle_id,
      pid: app.pid,
      name: app.name,
      aumid: app.aumid,
      executable_path: app.executable_path,
      icon_png: app.icon_png,
    },
    window: { window_id: window2.window_id, bounds: window2.bounds },
    display: {
      display_id: raw.display?.id ?? null,
      topology_fingerprint: raw.display?.topology_fingerprint ?? "unverified",
      origin: { x: raw.pointer?.x ?? px, y: raw.pointer?.y ?? py },
    },
    capture_surfaces: captureSurfaces,
    actionable: nonActionableReason === null,
    non_actionable_reason: nonActionableReason,
  });
  // 官方 dist server.js:117727：返回 {imageRef, nonActionableReason}——扣留原因
  // 必须一路带回 state（publicAppState/imageWithRef 消费），仅记在 frame 描述符里
  // 模型面读不到。
  return { imageRef: frame.image_ref, nonActionableReason };
}
async function ingestCaptureAppResult(raw, options) {
  const session = options?.session ?? getDefaultSession();
  const app = {
    bundle_id: typeof raw.app.bundle_id === "string" ? raw.app.bundle_id : null,
    pid: typeof raw.app.pid === "number" ? raw.app.pid : null,
    name: typeof raw.app.name === "string" ? raw.app.name : null,
    window_id: typeof raw.window.window_id === "number" ? raw.window.window_id : null,
    aumid: typeof raw.app.aumid === "string" ? raw.app.aumid : null,
    executable_path: typeof raw.app.executable_path === "string" ? raw.app.executable_path : null,
    icon_png: typeof raw.app.icon_png === "string" ? raw.app.icon_png : null,
  };
  recordTargetAppDisplayEvidence(app);
  const window2 = {
    // 还原自官方 dist :40952-40955：窗口头四个可选字段（Windows 归因面）——
    // modal_blocker（被哪个窗口挡）、independent_root/presentation_independent_root
    // （独立根判定回执，仅真值时落 true）、actual_owner_pid+actual_owner_bundle_id
    // ?? null（跨进程 owner 归因）。helper win.ts:764-800 已按 0.6.5 产出，
    // 缺这段即"生产者对齐、消费者丢弃"（G8）。
    ...(raw.window.modal_blocker ? { modal_blocker: raw.window.modal_blocker } : {}),
    ...(raw.window.independent_root ? { independent_root: true } : {}),
    ...(raw.window.presentation_independent_root
      ? { presentation_independent_root: true }
      : {}),
    ...(raw.window.actual_owner_pid
      ? {
          actual_owner_pid: raw.window.actual_owner_pid,
          actual_owner_bundle_id: raw.window.actual_owner_bundle_id ?? null,
        }
      : {}),
    title: typeof raw.window.title === "string" ? raw.window.title : null,
    bounds: raw.window.bounds
      ? asBounds(raw.window.bounds, "capture_app window.bounds")
      : [0, 0, 0, 0],
    window_id: typeof raw.window.window_id === "number" ? raw.window.window_id : null,
    window_id_fallback: raw.window.window_id_fallback === true || void 0,
    empty_capture_reason:
      typeof raw.window.empty_capture_reason === "string" &&
      raw.window.empty_capture_reason.length > 0
        ? raw.window.empty_capture_reason
        : void 0,
    note:
      raw.window.window_id_fallback === true && typeof raw.window.note === "string"
        ? raw.window.note
        : void 0,
    actual_window_id:
      typeof raw.window.actual_window_id === "number"
        ? raw.window.actual_window_id
        : typeof raw.window.window_id === "number"
          ? raw.window.window_id
          : null,
    presentation_window_id:
      typeof raw.window.presentation_window_id === "number"
        ? raw.window.presentation_window_id
        : typeof raw.window.window_id === "number"
          ? raw.window.window_id
          : null,
    surface_kind: asSurfaceKind2(raw.window.surface_kind) ?? "window",
    surface_lifecycle:
      raw.window.surface_lifecycle === "replaced" || raw.window.surface_lifecycle === "closed"
        ? raw.window.surface_lifecycle
        : "stable",
  };
  const elements = asElements(raw.elements);
  const screenshotBlank = raw.screenshot_blank === true;
  const rasterSize = await probeScreenshotSize(raw.screenshot);
  const imageSize = screenshotBlank ? null : rasterSize;
  // 还原自官方 dist :40971-40973：观察侧三组解析——frame_surfaces 走
  // parseAppFrameObservationSurfaces（不是 capture_surfaces 的
  // parseAppFrameSurfaceSet），任一项非法即整组丢弃（void 0→不落库）。
  const frameSurfaces = parseAppFrameObservationSurfaces(raw.frame_surfaces);
  const independentCandidates = parseAppFrameIndependentCandidates(raw.independent_candidates);
  const decorativeSummaries = parseAppFrameDecorativeSummaries(raw.decorative_summaries);
  const state = {
    state_id: session.nextStateId(),
    app,
    window: window2,
    elements,
    has_image: imageSize !== null,
    image_size: imageSize ?? void 0,
    screenshot_blank: screenshotBlank || void 0,
    // 还原自官方 dist :40982-40986：观察侧四组可选 state 键。
    ...(frameSurfaces ? { frame_surfaces: frameSurfaces } : {}),
    ...(independentCandidates ? { independent_candidates: independentCandidates } : {}),
    ...(decorativeSummaries ? { decorative_summaries: decorativeSummaries } : {}),
    // Windows D1 合成像素来源（诊断/验收面；坐标权限在 frame capture_surfaces）。
    ...(raw.screenshot_composition ? { screenshot_composition: raw.screenshot_composition } : {}),
  };
  // 官方 dist server.js:117777-117783：issueCaptureFrame 的返回带扣留原因；
  // 非空时落 state.non_actionable_reason——structuredContent 的同名字段与
  // imageWithRef 的扣留文案都从这里取（#16 nonActionable 链）。
  const issued = await issueCaptureFrame(raw, app, window2, session);
  if (issued) {
    (state as any).image_ref = issued.imageRef;
    if (issued.nonActionableReason) {
      (state as any).non_actionable_reason = issued.nonActionableReason;
    }
  }
  session.remember(state);
  return state;
}
// 官方 dist server.js:117845 起（2026-11-18 #10）：GLOBAL_SCREEN_COORDINATE_CONTRACT
// 常量随 formatAppStateTree 头部瘦身一并退役——bounds 不再渲染、契约文本不再每次
// 观察重复（SKILL 坐标段已常驻讲过），故常量本体删除。
var EMPTY_CAPTURE_GUIDANCE = {
  // 此时菜单栏通常是完整可读的（元素表里的 menubar 项就来自它），且 File > New … /
  // open_app 都能把窗口开回来。所以这条路径是"换动作"，不是"读失败"。
  "cg-only-no-ax-window":
    "This app has closed all of its real windows \u2014 the window_id above is a WindowServer leftover that is neither visible to the user nor readable through Accessibility. Do NOT retry this read. Either drive the app's menu bar (its items are listed below, e.g. File > New) or reopen the app with open_app to get a real window back.",
  // 窗口确实解析到了，但整棵树是空的：多为 app 无响应 / 树尚未构建。重试或换窗口有意义。
  "ax-window-empty-tree":
    "A window resolved but exposed no Accessibility children \u2014 the app may be busy or still building its tree. Take a screenshot to see what is actually on screen, or call list_windows to pick a different window before reading again.",
};
function flag(value, label) {
  return value ? label : "";
}
// ── 还原自官方 dist server.js:117798-117843（2026-11-18 树文本换代 #10）：
// 单一渲染级。0.6.5 起 elementRow 没有 compact/full 分档——`actions` 列表
// **无条件常驻**渲染（它是 perform_action 唯一合法的动作名来源，模型面必须每次
// 都看得到），bounds 则彻底不渲染（它是诊断用全局屏幕点，永远不该变成坐标目标）。
// AXScrollToVisible 过滤自官方 UBIQUITOUS_ACTIONS：它挂在几乎所有元素上，
// 常驻渲染只会稀释有效信息。synthesizeLabel（无标题时按 kind 拼占位标签）随之
// 退役：官方 roleLabel 走 kind ?? role，缺标题就只渲染角色。──
function roleLabel(el) {
  if (el.kind) return el.kind;
  const role = el.role?.trim() ?? "";
  if (!role) return "element";
  return (role.startsWith("AX") ? role.slice(2) : role).toLowerCase() || "element";
}
// 官方 dist server.js:117804：UBIQUITOUS_ACTIONS——每个元素都暴露、不携带语义的
// 动作名集合，elementRow 渲染前滤掉。
var UBIQUITOUS_ACTIONS = /* @__PURE__ */ new Set(["AXScrollToVisible"]);
// 官方 dist server.js:117805-117807：stripPointerNoise——标题里剥 AX 指针噪声
// （<0x...> 十六进制指针、_NS:n 内部标记），并把挤压出的连续空白收敛回单空格。
function stripPointerNoise(title) {
  return title
    .replaceAll(/<0x[0-9a-f]+>/gu, "")
    .replaceAll(/(?:^|\s)_NS:\d+(?=\s|$)/gu, " ")
    .replaceAll(/\s{2,}/gu, " ")
    .trim();
}
// 官方 dist server.js:117808-117812：sanitizeActionName——原生动作串可能带多行
// 描述（"Name: AXPress\n..."），渲染前收敛成单行名字。
function sanitizeActionName(action) {
  const named = /(?:^|\n)Name:\s*([^\n]+)/u.exec(action);
  if (named?.[1]) return named[1].trim();
  return action.replaceAll(/\s*\n\s*/gu, " ").trim();
}
function elementRow(index, el) {
  const caps = [
    flag(el.pressable, "pressable"),
    flag(el.editable, "editable"),
    flag(el.has_menu, "has_menu"),
    flag(el.focused, "focused"),
    flag(el.selected === true, "selected"),
    flag(el.default_action === true, "default_action"),
    flag(!el.enabled, "disabled"),
  ]
    .filter(Boolean)
    .join(" ");
  const cleanTitle = el.title ? stripPointerNoise(el.title) : "";
  const title = cleanTitle ? ` ${cleanTitle}` : "";
  const value = el.value ? ` = ${truncate(el.value, 60)}` : "";
  const head = `[${index}] ${roleLabel(el)}${title}${value}`;
  const tail = caps ? ` (${caps})` : "";
  const sampled = (() => {
    const total = el.children_total;
    if (typeof total !== "number" || total <= 0) return "";
    const shown = el.children_shown ?? 0;
    const offset = el.children_offset ?? 0;
    const range = shown > 0 ? `${offset}-${offset + shown - 1}` : `${shown}`;
    return ` (showing ${range} of ${total} items)`;
  })();
  const semanticActions = (el.actions ?? [])
    .filter((action) => !UBIQUITOUS_ACTIONS.has(action))
    .map(sanitizeActionName)
    .filter(Boolean);
  const actions = semanticActions.length ? ` actions=[${semanticActions.join(",")}]` : "";
  const indent = " ".repeat(1 + Math.min(el.depth ?? 0, 24));
  return `${indent}${head}${tail}${sampled}${actions}`;
}
function truncate(text, max) {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\u2026`;
}
// ── 还原自官方 dist server.js:117845-117922（2026-11-18 树文本换代 #10/#16）：
// 头部三处退役——state_id 首行、GLOBAL_SCREEN_COORDINATE_CONTRACT 常驻契约、
// window 行尾的 screen_rect；file_panel 指引换 AXOpen 版；maxElements 改 env
// 可调（50..4000 默认 1500）并保留被截元素的祖先链。──
function formatAppStateTree(state) {
  const app = state.app;
  const win = state.window;
  const appParts = [];
  if (app.bundle_id) appParts.push(app.bundle_id);
  if (typeof app.pid === "number") appParts.push(`pid=${app.pid}`);
  if (app.name) appParts.push(`"${app.name}"`);
  const appLine = appParts.length ? appParts.join(" ") : "(unknown app)";
  const [wx, wy, ww, wh] = win.bounds;
  const title = win.title ? ` "${win.title}"` : "";
  const windowId = typeof win.window_id === "number" ? ` window_id=${win.window_id}` : "";
  const fallbackNote = win.window_id_fallback
    ? `[window_id_fallback] ${win.note ?? "The requested window could not be resolved; a different live window was returned. Call list_windows before acting."}`
    : "";
  const emptyCaptureNote = win.empty_capture_reason
    ? `[${win.empty_capture_reason}] ${EMPTY_CAPTURE_GUIDANCE[win.empty_capture_reason] ?? "This app exposed no window tree. Retrying the same read is unlikely to help; re-resolve the app with list_windows first."}`
    : "";
  const surfaceLine = win.surface_kind
    ? `surface: kind=${win.surface_kind} actual_window_id=${win.actual_window_id ?? win.window_id ?? "unknown"} presentation_window_id=${win.presentation_window_id ?? win.window_id ?? "unknown"} lifecycle=${win.surface_lifecycle ?? "stable"}`
    : "";
  const filePanelSummary = (() => {
    if (win.surface_kind !== "open_panel" && win.surface_kind !== "save_panel") {
      return "";
    }
    const selected = state.elements
      .filter((element) => element.selected === true)
      .map((element) => element.title ?? element.value)
      .filter((value) => typeof value === "string" && value.length > 0);
    const defaultAction = state.elements.find((element) => element.default_action === true);
    return [
      `file_panel: selected=[${selected.join(",")}] default_action=${defaultAction?.title ?? "unknown"} enabled=${defaultAction?.enabled ?? false}`,
      // 2026-09-16 真机（LibreOffice 的 open panel，后台）：这条原先教模型用 Cmd+Shift+G，
      // 但后台键盘打不到需要 first responder 的表面 —— 模型照做后面板一字未变，白烧两个 cell；
      // 而 macOS 上模型面又没有任何激活手段（open_application 在 darwin 被排除）。
      // 同一场景里 `AXOpen` 走侧栏 cell 是**实测可靠**的（Documents→Desktop 生效、文件真打开）。
      "file_panel_guidance: Navigate with AXOpen on a sidebar/list cell \u2014 that works on a background panel. Keyboard shortcuts such as Cmd+Shift+G need real key focus and are silently ignored while the panel is not frontmost.",
    ].join("\n");
  })();
  // 官方 dist server.js:117876-117880：maxElements 走 ZCODE_CUA_MAX_ELEMENTS
  // （50..4000，缺省/越界回落 1500）——大树会话（浏览器/IDE）真机实测 200 上限
  // 反复截掉任务关键控件，1500 是官方真机校准值。
  const maxElements = (() => {
    const raw = Number.parseInt(process.env.ZCODE_CUA_MAX_ELEMENTS ?? "", 10);
    return Number.isInteger(raw) && raw >= 50 && raw <= 4e3 ? raw : 1500;
  })();
  let entries = state.elements.map((el, index) => ({ el, index }));
  let truncatedCount = 0;
  if (entries.length > maxElements) {
    const ranked = entries.map(({ el, index }) => ({
      el,
      index,
      score: elementPriority(el, win.bounds),
    }));
    ranked.sort((a, b) => b.score - a.score);
    const selected = ranked.slice(0, maxElements);
    // 官方 dist server.js:117889-117899：保祖先链——被保留元素按 depth-1 逐级
    // 回溯最近的祖先并入 keep，否则深缩进的叶子行悬空，层级结构不可读。
    const keep = new Set<number>(selected.map((entry) => entry.index));
    for (const { index } of selected) {
      let wanted = (state.elements[index]?.depth ?? 0) - 1;
      for (let j = index - 1; j >= 0 && wanted >= 0; j -= 1) {
        if ((state.elements[j]?.depth ?? 0) === wanted) {
          keep.add(j);
          wanted -= 1;
        }
      }
    }
    entries = [...keep]
      .sort((a, b) => a - b)
      .map((index) => ({ el: state.elements[index], index }));
    truncatedCount = state.elements.length - entries.length;
  }
  const rows = entries.map(({ el, index }) => elementRow(index, el));
  // 官方 dist server.js:117900：截断提示移到 elements 头之前，且明说索引稀疏
  // （被截后 index 不连续）——模型按 [n] 寻址，不说破就会拿隐藏元素的序号去猜。
  const truncatedNote =
    truncatedCount > 0
      ? `note: ${entries.length} of ${state.elements.length} elements shown (selected by priority, ancestors kept) \u2014 indices are sparse; ${truncatedCount} hidden`
      : "";
  return [
    // 2026-09-12：这里原本首行渲染 `state_id=s-N`。模型面已经没有任何东西能
    // 消费它 —— 元素目标只有 index，索引按该 app 的最新观察解析 —— 留着只会诱导模型
    // 以为索引是"属于某次观察"的、必须先对上号。state_id 仍在结构化回复里（Helper 的
    // delta 基线要用），只是不再出现在给模型看的文本里。
    `app: ${appLine}`,
    // 2026-09-16 删掉每次都发的 GLOBAL_SCREEN_COORDINATE_CONTRACT（160 字符 × 每次观察，
    // 真机一次会话 25 次 = 4000 字符）：它解释的 element bounds **早已不渲染**（见本文件
    // elementRow 的注释），同一条规则 SKILL 的坐标段已常驻讲过，无需每次观察重复。
    // screen_rect 同理退役：窗口行保留 bounds 即可，两个坐标语义并存只制造歧义。
    `window:${title}${windowId} bounds=[${wx},${wy},${ww},${wh}]`,
    surfaceLine,
    filePanelSummary,
    fallbackNote,
    emptyCaptureNote,
    truncatedNote,
    `elements (${entries.length}${truncatedCount > 0 ? ` of ${state.elements.length}` : ""}):`,
    ...rows,
  ]
    .filter((line) => line.length > 0)
    .join("\n");
}
function elementPriority(el, windowBounds) {
  let score = 0;
  const kind = el.kind?.toLowerCase() ?? "";
  const container = /group|split|scroll|layout|container|pane|unknown/.test(kind);
  const leafControl = /button|check|radio|switch|link|menuitem|tab|textfield|textarea|slider/.test(
    kind,
  );
  if (el.focused) score += 220;
  if (el.selected) score += 240;
  if (el.default_action) score += 240;
  if (el.pressable && el.enabled) score += 200;
  if (leafControl) score += 100;
  if (el.title) score += 60;
  if (el.editable && !container) score += 120;
  if (el.has_menu && !container) score += 30;
  if (el.value) score += 20;
  if (container) score -= 120;
  const [, , ew, eh] = el.bounds;
  const [, , ww, wh] = windowBounds;
  if (ew <= 0 || eh <= 0) {
    score -= kind === "menuitem" ? 50 : 400;
  }
  if (ww > 0 && wh > 0 && ew * eh >= ww * wh * 0.75) score -= 80;
  return score;
}
function projectFramePixelToPointer(frame, pixel) {
  const { x, y } = pixel;
  const { width: deliveredWidth, height: deliveredHeight } = frame.delivered;
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= deliveredWidth ||
    y >= deliveredHeight
  ) {
    throw new RangeError(
      `frame pixel coordinate (${String(x)}, ${String(y)}) is outside ${deliveredWidth}x${deliveredHeight}`,
    );
  }
  const { crop } = frame.source;
  const cropWidth = crop.right - crop.left;
  const cropHeight = crop.bottom - crop.top;
  if (
    deliveredWidth <= 0 ||
    deliveredHeight <= 0 ||
    frame.source.width <= 0 ||
    frame.source.height <= 0 ||
    cropWidth <= 0 ||
    cropHeight <= 0 ||
    frame.pointer.width <= 0 ||
    frame.pointer.height <= 0
  ) {
    throw new RangeError("frame coordinate transform contains a zero or negative extent");
  }
  const sourceX = crop.left + ((x + 0.5) / deliveredWidth) * cropWidth;
  const sourceY = crop.top + ((y + 0.5) / deliveredHeight) * cropHeight;
  return {
    x: frame.pointer.x + sourceX * (frame.pointer.width / frame.source.width),
    y: frame.pointer.y + sourceY * (frame.pointer.height / frame.source.height),
  };
}
var implicitFrameBindings = /* @__PURE__ */ new WeakSet();
function frameBindingKind(target) {
  if (target && typeof target === "object" && implicitFrameBindings.has(target)) {
    return "implicit";
  }
  const frameId = target?.frame_id;
  return typeof frameId === "string" && frameId.length > 0 ? "explicit" : "implicit";
}
function bindFramePixelTarget(target, context) {
  const bindingKind = frameBindingKind(target);
  const explicitFrameId = target.frame_id;
  const frame =
    typeof explicitFrameId === "string" && explicitFrameId.length > 0
      ? context.frame_registry.resolveForAction(explicitFrameId)
      : context.frame_registry.resolveLatestForAction();
  const bound = {
    type: "coordinate",
    frame_id: frame.frame_id,
    x: target.x,
    y: target.y,
  };
  if (bindingKind === "implicit") implicitFrameBindings.add(bound);
  return bound;
}
function resolveFramePixelTarget(target, context) {
  const bound = bindFramePixelTarget(target, context);
  const frame = context.frame_registry.resolveForAction(bound.frame_id);
  return {
    frame_id: bound.frame_id,
    point: projectFramePixelToPointer(frame, {
      x: bound.x,
      y: bound.y,
    }),
  };
}
function unwrapStringifiedObject(value) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return value;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {}
  return value;
}
function present(value, key, obj) {
  return key in obj && value !== void 0 && value !== null;
}
function parseAppRef(value) {
  value = unwrapStringifiedObject(value);
  if (typeof value === "string") {
    if (!value.trim()) {
      throw new Error("app_ref bundle id string must be non-empty");
    }
    const trimmed = value.trim();
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      throw new Error(
        `app_ref must be a bundle id string (e.g. com.apple.TextEdit) or an object {bundle_id|pid}; a JSON-stringified value like '${trimmed}' is not a valid bundle id. Pass the parsed object instead.`,
      );
    }
    return { bundle_id: value };
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("app_ref must be an object {bundle_id|pid} or a bundle id string");
  }
  const obj = value;
  const result = {};
  const bundleIdRaw = obj.bundle_id;
  if (present(bundleIdRaw, "bundle_id", obj)) {
    if (typeof bundleIdRaw !== "string") {
      throw new Error("app_ref.bundle_id must be a string");
    }
    if (!bundleIdRaw.trim()) {
      throw new Error("app_ref.bundle_id must be a non-empty string");
    }
    (result as any).bundle_id = bundleIdRaw;
  }
  const pidRaw = obj.pid;
  if (present(pidRaw, "pid", obj)) {
    if (typeof pidRaw === "boolean" || typeof pidRaw !== "number" || !Number.isInteger(pidRaw)) {
      throw new Error("app_ref.pid must be an integer");
    }
    if (pidRaw <= 0) {
      throw new Error("app_ref.pid must be a positive integer");
    }
    (result as any).pid = pidRaw;
  }
  const windowIdRaw = obj.window_id;
  if (present(windowIdRaw, "window_id", obj)) {
    if (
      typeof windowIdRaw === "boolean" ||
      typeof windowIdRaw !== "number" ||
      !Number.isInteger(windowIdRaw)
    ) {
      throw new Error("app_ref.window_id must be an integer");
    }
    (result as any).window_id = windowIdRaw;
  }
  const nameRaw = obj.name;
  if (present(nameRaw, "name", obj)) {
    if (typeof nameRaw !== "string" || !nameRaw.trim()) {
      throw new Error("app_ref.name must be a non-empty string");
    }
    (result as any).name = nameRaw;
  }
  return result;
}
var appRef = z
  .unknown()
  .superRefine((value, ctx) => {
    try {
      parseAppRef(value);
    } catch (e) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: e instanceof Error ? e.message : String(e),
      });
    }
  })
  .transform((value) => {
    const unwrapped = unwrapStringifiedObject(value);
    if (typeof unwrapped === "string") return { bundle_id: unwrapped };
    return unwrapped;
  });
var appRefNullable = z
  .unknown()
  .superRefine((value, ctx) => {
    if (value === void 0 || value === null) return;
    try {
      parseAppRef(value);
    } catch (e) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: e instanceof Error ? e.message : String(e),
      });
    }
  })
  .transform((value) => {
    if (value === void 0 || value === null) return value;
    const unwrapped = unwrapStringifiedObject(value);
    if (typeof unwrapped === "string") return { bundle_id: unwrapped };
    return unwrapped;
  })
  .optional();
// 还原自官方 dist server.js:116873-116886（2026-11-18 契约换代）：元素 target
// 不再携带 state_id——0.5.x 世代 required=[type,state_id,index] 且索引按钉死的
// 快照解析；0.6.5 起索引按该 app 的最新观察解析（observationForIndex），
// app 身份由动作的 app_ref 说明。
var elementTargetJSONSchema = {
  type: "object",
  required: ["type", "index"],
  description:
    'Element target (PREFERRED): accessibility-driven, works on a BACKGROUND app (no focus steal) -- {"type":"element","index":4}. index comes from the most recent get_app_state of that app.',
  properties: {
    type: { const: "element" },
    index: {
      type: "integer",
      minimum: 0,
      description:
        "the element's index in the most recent get_app_state of that app; pass app_ref alongside to say which app when several are in play",
    },
  },
  additionalProperties: false,
};
var coordinateTargetJSONSchema = {
  type: "object",
  required: ["type", "x", "y"],
  description:
    'Image-pixel target {"type":"coordinate","x":496,"y":331}. x/y are integer pixel indices in the latest actionable raster returned by this transport. Retina, DPI, crop, resize, display origin and pointer units are resolved internally.',
  properties: {
    type: { const: "coordinate" },
    frame_id: {
      type: "string",
      minLength: 1,
      description:
        "optional explicit frame_id for backward compatibility; omit it to use CUA's transport-local current raster binding",
    },
    x: { type: "integer", minimum: 0 },
    y: { type: "integer", minimum: 0 },
  },
  additionalProperties: false,
};
var targetArgJSONSchema = {
  description:
    "Choose exactly one semantic path. Use an element target only when selecting an accessibility-tree element. When the action is derived from a delivered image, use the coordinate target and copy integer pixels from that exact raster; CUA binds its frame internally.",
  anyOf: [elementTargetJSONSchema, coordinateTargetJSONSchema],
};
// open_application 入参 schema 三件套（app 属性表 / required 分支构造函数 /
// anyOf JSON Schema，连同其全部导出）已随工具退役删除：官方 0.6.5 切片
// upstream/zcode-cua-0.6.5.index.js:44887-44889 的 REMOVED_TOOL_GUIDANCE 退役表
// 仅 open_application 一项（get_app_state 已透明后台拉起，无需先 open）；且这三组
// 标识符及其关联文案在 0.6.5 与 0.6.3 官方切片 rg 均零命中，确认为残留死代码。
// 注意：zod 版 app 参数（bundleBranch/nameBranch/pidBranch 联合）属 live 面，未动。
function coercePixel(value, name) {
  if (typeof value === "boolean" || typeof value !== "number") {
    throw new Error(`${name} must be a number`);
  }
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number`);
  }
  if (!Number.isInteger(value)) {
    throw new Error(`${name} must be an integer pixel index`);
  }
  return value;
}
function parseTarget(value) {
  value = unwrapStringifiedObject(value);
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error('target must be an object with a "type" of "element" or "coordinate"');
  }
  const obj = value;
  const kind = obj.type;
  if (kind === "element") {
    // 官方 dist:116919-116928：元素 target 拒绝 frame_id（那是 coordinate 的
    // 专利），index 必须非负整数。state_id 键随 0.6.5 索引换代移除，
    // additionalProperties 面由 JSON Schema 拒收，parseTarget 同步拒 frame_id。
    if (obj.frame_id !== void 0) {
      throw new Error(
        'element target must not carry frame_id; frame_id belongs to {"type":"coordinate"} image-pixel targets. Use an element index, or a coordinate target.',
      );
    }
    const index = obj.index;
    if (
      typeof index === "boolean" ||
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      index < 0
    ) {
      throw new Error("element target requires a non-negative integer index");
    }
    return { type: "element", index };
  }
  if (kind === "coordinate") {
    const allowed = /* @__PURE__ */ new Set(["type", "frame_id", "x", "y"]);
    const unexpected = Object.keys(obj).filter((key) => !allowed.has(key));
    if (unexpected.length > 0) {
      throw new Error(
        `coordinate target only accepts type, frame_id, x and y; unexpected ${unexpected.join(", ")}`,
      );
    }
    if (
      obj.frame_id !== void 0 &&
      (typeof obj.frame_id !== "string" || obj.frame_id.length === 0)
    ) {
      throw new Error("coordinate target frame_id, when provided, must be a non-empty string");
    }
    return {
      type: "coordinate",
      ...(typeof obj.frame_id === "string" ? { frame_id: obj.frame_id } : {}),
      x: coercePixel(obj.x, "target.x"),
      y: coercePixel(obj.y, "target.y"),
    };
  }
  throw new Error('target.type must be "element" or "coordinate"');
}
var targetArg = z
  .unknown()
  .superRefine((value, ctx) => {
    try {
      parseTarget(value);
    } catch (e) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: e instanceof Error ? e.message : String(e),
      });
    }
  })
  .meta(targetArgJSONSchema);
var targetArgNullable = z
  .unknown()
  .superRefine((value, ctx) => {
    if (value === void 0 || value === null) return;
    try {
      parseTarget(value);
    } catch (e) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: e instanceof Error ? e.message : String(e),
      });
    }
  })
  .optional()
  .meta(targetArgJSONSchema);
// 2026-11-19 退役：target 二次收窄工厂 elementTargetArg/coordinateTargetArg（含拒绝文案
// "target must be an element target"/"target must be a coordinate target"）。官方证据：
// upstream/zcode-cua-0.6.5.index.js :40168-40188 —— targetArg/targetArgNullable 即
// .superRefine(parseTarget).meta(targetArgJSONSchema)，无按 target.type 二次收窄的工厂层；
// 各工具 schema 直接引用（:40210 clickShape / :40223 scrollSchema / :40231 leftClickDragSchema）。
// 全切片 rg "elementTargetArg|coordinateTargetArg|target must be an element target|target must
// be a coordinate target" 零命中（0.6.3 同）。唯一消费 zoomSchema 已随 zoomTool 在六
// ToolDef 退役批删除（台账 55）；原「非元素 target 由 composeZoom 运行时校验兜住
// （isElement 检查）」的兜底路径随 zoom 工具面退役后不可达，composeZoom 零消费死导出
// 亦已删除（官方 0.6.5 无 zoom 工具与对应段）。现 target 校验仅剩官方单层
// superRefine(parseTarget) 形态，无任何二次收窄层。
function boundsCenter(bounds) {
  const [x, y, w, h] = bounds;
  return { x: x + Math.floor(w / 2), y: y + Math.floor(h / 2) };
}
function normalizeTitle(title) {
  if (!title) return "";
  return title.replace(/\s+/g, " ").trim().toLowerCase();
}
function normalizeValue(value) {
  if (typeof value !== "string") return "";
  return value.trim();
}
// 还原自官方 dist server.js:116148-116158（2026-11-18 元素位移防护）：元素身份
// （role+归一 title）与「模型可见树」台账的键。身份用于把模型看到的那个位置
// 与当前树同位置对照；modelVisibleKey 以 app+window 圈定台账条目。
function axElementIdentity(element) {
  return `${element.role}\0${normalizeTitle(element.title)}`;
}
function identityOfFingerprint(fingerprint) {
  return `${fingerprint.role}\0${fingerprint.title}`;
}
function modelVisibleKey(state) {
  return [state.app.pid ?? "", state.app.bundle_id ?? "", state.window.window_id ?? ""].join(
    "\0",
  );
}
var HEAL_MAX_DISPLACEMENT_PX = 400;
function boundsNear(a, b, maxPx = HEAL_MAX_DISPLACEMENT_PX) {
  const ca = boundsCenter(a);
  const cb = boundsCenter(b);
  const dx = ca.x - cb.x;
  const dy = ca.y - cb.y;
  return Math.sqrt(dx * dx + dy * dy) <= maxPx;
}
function captureFingerprint(element, bundleId, surface) {
  return {
    role: element.role,
    title: normalizeTitle(element.title),
    value: normalizeValue(element.value),
    bounds: element.bounds,
    editable: element.editable,
    bundle_id: typeof bundleId === "string" ? bundleId : "",
    actual_window_id: surface?.actual_window_id ?? null,
    presentation_window_id: surface?.presentation_window_id ?? null,
  };
}
function findFingerprintMatch(stored, candidates, options: any = {}) {
  if (!stored.title) {
    return null;
  }
  const valueSignal = stored.editable && stored.value.length > 0;
  const highNearnessWaived = (options as any).singleWindowApp === true;
  const high = [];
  const medium = [];
  for (const el of candidates) {
    if (normalizeTitle(el.title) !== stored.title) continue;
    if (el.role !== stored.role) continue;
    const liveValueMatches2 = valueSignal && normalizeValue(el.value) === stored.value;
    if (liveValueMatches2) {
      high.push(el);
    } else {
      medium.push(el);
    }
  }
  const mediumNear = medium.filter((el) => boundsNear(el.bounds, stored.bounds));
  const highNear = highNearnessWaived
    ? high
    : high.filter((el) => boundsNear(el.bounds, stored.bounds));
  let match;
  if (highNear.length === 1) {
    match = highNear[0];
  } else if (highNear.length > 1) {
    return null;
  } else if (mediumNear.length === 1) {
    match = mediumNear[0];
  } else if (mediumNear.length > 1) {
    return null;
  } else {
    return null;
  }
  const liveValueMatches = valueSignal && normalizeValue(match.value) === stored.value;
  const criteria = liveValueMatches ? "role+title+value" : "role+title";
  const confidence = liveValueMatches ? "high" : "medium";
  return {
    reason:
      criteria === "role+title+value"
        ? "element fingerprint changed; re-resolved by role+title+value in a fresh capture (the original handle was gone or its identity changed)"
        : "element fingerprint changed; re-resolved by role+title in a fresh capture (the original handle was gone or its identity changed)",
    match_criteria: criteria,
    confidence,
    value_matched: liveValueMatches,
    native: match.native,
    bounds: match.bounds,
    value: match.value,
  };
}
// 2026-11-19 退役：zoom 视觉重匹配 findSameCaptureVisualMatchInRawElements（含导出）。
// 官方证据：upstream/zcode-cua-0.6.5.index.js 全切片 rg
// "findSameCaptureVisualMatchInRawElements|zoom target is stale or ambiguous|zoom target
// has no visible" 零命中（0.6.3 切片同验）；全切片 "zoom" 仅 Figma 技能文本两处
// （:41425-41426）。官方同族仅 findFingerprintMatch（:39222 起）与
// captureFreshFingerprintMatch（:39305 起），无 raw elements 变体；分歧台账未登记，
// 非有意分歧。唯一消费为 composeZoom target 模式 live-match 分支，随 zoom 工具面片
// 一并退役——两片须同批合入，单独合入即编译断裂（本处先行删函数与导出）。
async function captureFreshElements(deps, appRef2) {
  let raw;
  try {
    raw = await callBroker(
      deps,
      "capture_app",
      {
        app_ref: appRef2 ?? {},
        include_screenshot: false,
        // Healing requires fresh native tokens. A delta/no_change reply strips
        // `elements`, making fingerprint matching impossible.
        force_full: true,
      },
      { kind: "read", timeoutMs: 2e4 },
    );
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const elements = raw.elements;
  if (!Array.isArray(elements)) return null;
  const window2 = raw.window;
  const windowRecord =
    window2 && typeof window2 === "object" && !Array.isArray(window2) ? window2 : {};
  return {
    elements: elements.map((entry) => normalizeCandidate(entry)),
    actual_window_id:
      typeof windowRecord.actual_window_id === "number"
        ? windowRecord.actual_window_id
        : typeof windowRecord.window_id === "number"
          ? windowRecord.window_id
          : null,
    presentation_window_id:
      typeof windowRecord.presentation_window_id === "number"
        ? windowRecord.presentation_window_id
        : typeof windowRecord.window_id === "number"
          ? windowRecord.window_id
          : null,
  };
}
function freshSurfaceMatches(stored, fresh) {
  const storedIsAttachedSurface =
    stored.actual_window_id !== null &&
    stored.actual_window_id !== void 0 &&
    stored.presentation_window_id !== null &&
    stored.presentation_window_id !== void 0 &&
    stored.actual_window_id !== stored.presentation_window_id;
  if (
    !storedIsAttachedSurface &&
    fresh.actual_window_id === null &&
    fresh.presentation_window_id === null
  ) {
    return true;
  }
  return (
    (stored.actual_window_id === null ||
      stored.actual_window_id === void 0 ||
      stored.actual_window_id === fresh.actual_window_id) &&
    (stored.presentation_window_id === null ||
      stored.presentation_window_id === void 0 ||
      stored.presentation_window_id === fresh.presentation_window_id)
  );
}
async function captureFreshFingerprintMatch(deps, ctx) {
  const fresh = await captureFreshElements(deps, ctx.appRef);
  if (!fresh || !freshSurfaceMatches(ctx.fingerprint, fresh)) return null;
  return findFingerprintMatch(ctx.fingerprint, fresh.elements);
}
function normalizeCandidate(entry) {
  if (!entry || typeof entry !== "object") {
    return BLANK_CANDIDATE;
  }
  const el = entry;
  const bounds = asBounds2(el.bounds);
  const actions = Array.isArray(el.actions) ? el.actions : [];
  return {
    role: typeof el.role === "string" ? el.role : "",
    kind: typeof el.kind === "string" ? el.kind : "",
    title: typeof el.title === "string" ? el.title : null,
    value: typeof el.value === "string" ? el.value : null,
    bounds,
    enabled: typeof el.enabled === "boolean" ? el.enabled : true,
    editable: typeof el.editable === "boolean" ? el.editable : false,
    actions,
    focused: typeof el.focused === "boolean" ? el.focused : false,
    pressable: typeof el.pressable === "boolean" ? el.pressable : actions.includes("AXPress"),
    has_menu: typeof el.has_menu === "boolean" ? el.has_menu : actions.includes("AXShowMenu"),
    native: typeof el.native === "string" ? el.native : "",
    owner_pid: typeof el.owner_pid === "number" ? el.owner_pid : null,
  };
}
var BLANK_CANDIDATE = {
  role: "",
  kind: "",
  title: null,
  value: null,
  bounds: [0, 0, 0, 0],
  enabled: true,
  editable: false,
  actions: [],
  focused: false,
  pressable: false,
  has_menu: false,
  native: "",
  owner_pid: null,
};
function asBounds2(value) {
  if (!Array.isArray(value) || value.length !== 4) return [0, 0, 0, 0];
  const nums = value.map(Number);
  if (!nums.every((n) => Number.isFinite(n))) return [0, 0, 0, 0];
  return nums;
}
var TargetResolveError = class extends Error {
  reason;
  stateId;
  constructor(reason, message, stateId?) {
    super(message);
    this.name = "TargetResolveError";
    this.reason = reason;
    if (stateId !== void 0) this.stateId = stateId;
  }
};
function elementCenter(bounds) {
  const [x, y, w, h] = bounds;
  return { x: x + Math.floor(w / 2), y: y + Math.floor(h / 2) };
}
function visibleElementCenter(elementBounds, windowBounds) {
  const [ex, ey, ew, eh] = elementBounds;
  const [wx, wy, ww, wh] = windowBounds;
  if (ew <= 0 || eh <= 0) return void 0;
  if (ww <= 0 || wh <= 0) return elementCenter(elementBounds);
  const left = Math.max(ex, wx);
  const top = Math.max(ey, wy);
  const right = Math.min(ex + ew, wx + ww);
  const bottom = Math.min(ey + eh, wy + wh);
  if (right <= left || bottom <= top) return void 0;
  return elementCenter([left, top, right - left, bottom - top]);
}
function appRefFromState(state) {
  const app = state.app;
  const ref = {};
  if (app.bundle_id) (ref as any).bundle_id = app.bundle_id;
  if (typeof app.pid === "number") (ref as any).pid = app.pid;
  if (typeof app.window_id === "number") (ref as any).window_id = app.window_id;
  if (app.name) (ref as any).name = app.name;
  return ref;
}
// 官方 dist server.js:118035-118042（2026-11-18 索引换代）：元素索引按**该 app
// 的最新观察**解析——先按 app_ref（含窗口约束）匹配，退化到忽略窗口，调用方完全
// 没给 app 身份时才落到会话最近一次观察。
function observationForIndex(session, appRef2) {
  return (
    session.latestStateForAppRef(appRef2) ??
    session.latestStateForAppRef(appRef2, { ignoreWindow: true }) ??
    (hasAppIdentity(appRef2) ? null : session.latestState())
  );
}
// 官方 dist server.js:118043-118050：app_ref 是否携带任何 app 身份（pid/bundle/name）。
function hasAppIdentity(appRef2) {
  if (!appRef2 || typeof appRef2 !== "object" || Array.isArray(appRef2)) return false;
  const ref = appRef2;
  return (
    typeof ref.pid === "number" || typeof ref.bundle_id === "string" || typeof ref.name === "string"
  );
}
function resolveElement(target, ctx) {
  // 还原自官方 dist server.js:118043-118068（2026-11-18 契约换代）：0.5.x 的
  // state_id 钉快照解析（isSuperseded/get(state_id)）整体退役，索引改按该 app
  // 最新观察解析；位移防护把「模型看到的第 index 项」与当前树同位置对照，
  // 不一致时走 resolveShiftedIndex（#4）。
  const state = observationForIndex(ctx.session, ctx.appRef);
  if (!state) {
    throw new TargetResolveError(
      "state_expired",
      `no observed accessibility state for this app, so element index ${target.index} cannot be resolved. Call get_app_state for the app first, then act in the same call.`,
      void 0,
    );
  }
  const element = state.elements[target.index];
  if (!element) {
    throw new TargetResolveError(
      "index_out_of_range",
      `element index ${target.index} is out of range for the latest observation of this app (it has ${state.elements.length} elements). Call get_app_state again and re-pick the index.`,
      void 0,
    );
  }
  const seenIdentity = ctx.session.modelVisibleIdentityAt(state, target.index);
  const liveIdentity = axElementIdentity(element);
  if (seenIdentity !== void 0 && seenIdentity !== liveIdentity) {
    return resolveShiftedIndex(ctx, state, target.index, seenIdentity, element);
  }
  return buildFromElement(element, state);
}
// 官方 dist server.js:118069-118072：身份的面向模型描述（原样标题）。
function describeIdentity(identity) {
  const [role, title] = identity.split("\0");
  return title ? `${role} "${title}"` : (role ?? "(unknown)");
}
// 还原自官方 dist server.js:118071-118124（2026-11-18 元素位移防护 + relocation）：
// 索引位置上的元素换人时 fail-closed；仅当调用方显式 allowRelocation 且台账存有
// 该位置指纹时，按指纹在当前树重取唯一命中者，并把改道讲给模型。
function resolveShiftedIndex(ctx, state, index, seenIdentity, live) {
  const [seenRole] = seenIdentity.split("\0");
  const seenDisplayTitle = ctx.session.modelVisibleDisplayTitleAt(state, index);
  const seenDescribed =
    seenDisplayTitle !== void 0 && seenDisplayTitle !== ""
      ? `${seenRole} "${seenDisplayTitle}"`
      : describeIdentity(seenIdentity);
  const shifted = `element index ${index} no longer refers to the element you saw there: the tree has shifted from ${seenDescribed} to ${live.title ? `${live.role} "${live.title}"` : live.role} at that position.`;
  const stored = ctx.session.modelVisibleFingerprintAt(state, index);
  if (ctx.allowRelocation !== true || stored === void 0) {
    throw new TargetResolveError(
      "element_index_shifted",
      `${shifted} Acting on it would hit a different element. Call get_app_state again and re-pick the index.`,
      void 0,
    );
  }
  if (ctx.session.modelVisibleIdentityCount(state, seenIdentity) > 1) {
    throw new TargetResolveError(
      "element_anchor_ambiguous",
      `${shifted} The element you saw there was not uniquely identifiable even in that observation (several elements shared ${seenDescribed}), so it cannot be located again. Call get_app_state and pick a target that is distinguishable by role and title.`,
      void 0,
    );
  }
  const match = findFingerprintMatch(stored, state.elements);
  if (match === null) {
    const candidates = state.elements.filter(
      (candidate) => axElementIdentity(candidate) === seenIdentity,
    ).length;
    throw new TargetResolveError(
      "element_index_shifted",
      `${shifted} It could not be located anywhere in the current tree (${candidates === 0 ? "it is gone" : `${candidates} elements now match it ambiguously`}). Call get_app_state again and re-pick the index.`,
      void 0,
    );
  }
  const actualIndex = state.elements.findIndex(
    (candidate) => candidate.native === match.native,
  );
  const relocated = actualIndex >= 0 ? state.elements[actualIndex] : void 0;
  if (relocated === void 0) {
    throw new TargetResolveError(
      "element_index_shifted",
      `${shifted} Call get_app_state again and re-pick the index.`,
      void 0,
    );
  }
  return {
    ...buildFromElement(relocated, state),
    relocation: {
      requested_index: index,
      actual_index: actualIndex,
      match_criteria: match.match_criteria,
      confidence: match.confidence,
      seen: seenDescribed,
    },
  };
}
function buildFromElement(element, state) {
  recordTargetAppDisplayEvidence(state.app);
  const resolution = {
    app_ref: appRefFromState(state),
    isElement: true,
    kind: "element",
    observedValue: element.value,
  };
  if (typeof element.native === "string" && element.native) {
    (resolution as any).native = element.native;
  }
  const [, , bw, bh] = element.bounds;
  if (bw > 0 && bh > 0) {
    (resolution as any).point = visibleElementCenter(element.bounds, state.window.bounds);
  }
  if (!(resolution as any).point && !(resolution as any).native) {
    throw new TargetResolveError(
      "element_no_native_no_bounds",
      `element has no native token and no on-screen bounds visible inside the observed window (element=${JSON.stringify(element.bounds)}, window=${JSON.stringify(state.window.bounds)}); call get_app_state again and pick a visible element.`,
      state.state_id,
    );
  }
  (resolution as any).fingerprint = captureFingerprint(element, state.app.bundle_id, {
    actual_window_id: state.window.actual_window_id ?? state.window.window_id,
    presentation_window_id: state.window.presentation_window_id ?? state.window.window_id,
  });
  return resolution;
}
function resolveCoordinate(target, ctx, bindingKind) {
  try {
    const { frame_id, point } = resolveFramePixelTarget(target, {
      frame_registry: ctx.session.frameRegistry,
      binding_kind: bindingKind,
    });
    const frame = ctx.session.frameRegistry.get(frame_id);
    if (frame) recordTargetAppDisplayEvidence(frame.app);
    const appRef2 = frame
      ? {
          ...(frame.app.bundle_id ? { bundle_id: frame.app.bundle_id } : {}),
          ...(frame.app.pid !== null ? { pid: frame.app.pid } : {}),
          ...(frame.window.window_id !== null ? { window_id: frame.window.window_id } : {}),
        }
      : {};
    const app_ref = Object.keys(appRef2).length > 0 ? appRef2 : null;
    return { point, app_ref, isElement: false, kind: "coordinate" };
  } catch (error51) {
    throw new TargetResolveError(
      "frame_reference_invalid",
      error51 instanceof Error ? error51.message : String(error51),
    );
  }
}
function resolveTarget(target, ctx) {
  const originalBindingKind = frameBindingKind(target);
  const parsed = parseTarget(target);
  if (parsed.type === "element") {
    return resolveElement(parsed, ctx);
  }
  const bindingKind =
    target &&
    typeof target === "object" &&
    originalBindingKind === "implicit" &&
    typeof target.frame_id === "string"
      ? originalBindingKind
      : frameBindingKind(parsed);
  return resolveCoordinate(parsed, ctx, bindingKind);
}
// 2026-11-19 退役：display 拓扑辅助四件 displayTopologyFingerprint/parseDisplay/
// parseTopology/capturedDisplay（含导出）。六 ToolDef 退役批（台账 55）删除其唯一
// 外部消费方 resolveCapturedDisplay 后，本族仅剩死函数互调（parseTopology→parseDisplay、
// capturedDisplay→displayTopologyFingerprint），全仓零消费；官方 0.6.5/0.6.3 切段对
// 四名 rg 零命中。先例：waitNote/defaultSleep2（台账 55，P2-11 删四 ToolDef 后零
// 消费同批退役）——零消费死导出不留。
function roundHalfToEven(n) {
  const floor = Math.floor(n);
  const diff = n - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}
var MAX_EDGE = 1280;
function computeAgentSize(w, h, maxEdge = MAX_EDGE) {
  const longest = Math.max(w, h);
  if (longest <= maxEdge) return { w, h };
  const scale = maxEdge / longest;
  return {
    w: Math.max(1, roundHalfToEven(w * scale)),
    h: Math.max(1, roundHalfToEven(h * scale)),
  };
}
async function resizeLanczos(input, w, h) {
  const sharp = await loadSharp();
  return input.resize(w, h, {
    kernel: sharp.kernel.lanczos3,
    fit: "fill",
    // exact w×h
    withoutEnlargement: true,
    fastShrinkOnLoad: false,
  });
}
var AGENT_B64_BUDGET = 190 * 1024;
var MIN_QUALITY = 40;
var QUALITY_STEP = 15;
var SHRINK_FACTOR = 0.8;
var SHRINK_MIN_EDGE = 320;
function b64Len(byteLen) {
  return Math.floor((byteLen + 2) / 3) * 4;
}
var JFIF_APP0 = Buffer.from("ffe000104a46494600010100000100010000", "hex");
function injectJfifApp0(jpeg) {
  if (jpeg.length < 2 || jpeg[0] !== 255 || jpeg[1] !== 216) return jpeg;
  if (jpeg.length >= 4 && jpeg[2] === 255 && jpeg[3] === 224) return jpeg;
  return Buffer.concat([jpeg.subarray(0, 2), JFIF_APP0, jpeg.subarray(2)]);
}
async function encodeJpegFromSharp(img, quality) {
  const raw = await img
    .clone()
    .jpeg({
      quality,
      chromaSubsampling: "4:2:0",
      mozjpeg: false,
      optimiseCoding: false,
      // Pillow/libjpeg default is optimize_coding=FALSE
      progressive: false,
      trellisQuantisation: false,
      overshootDeringing: false,
      optimiseScans: false,
      force: true,
    })
    .toBuffer();
  return injectJfifApp0(raw);
}
async function encodeUnderBudget(inputRgb, inputW, inputH, quality, maxB64) {
  const data = await encodeJpegFromSharp(inputRgb, quality);
  const shrinkTrail = [];
  if (maxB64 === null || b64Len(data.length) <= maxB64) {
    return {
      bytes: data,
      finalQuality: quality,
      finalWidth: inputW,
      finalHeight: inputH,
      shrinkTrail,
    };
  }
  let q = quality;
  let currentData = data;
  while (b64Len(currentData.length) > maxB64 && q > MIN_QUALITY) {
    q = Math.max(MIN_QUALITY, q - QUALITY_STEP);
    currentData = await encodeJpegFromSharp(inputRgb, q);
  }
  let work = inputRgb;
  let w = inputW;
  let h = inputH;
  while (b64Len(currentData.length) > maxB64 && Math.max(w, h) > SHRINK_MIN_EDGE) {
    w = Math.max(1, Math.floor(w * SHRINK_FACTOR));
    h = Math.max(1, Math.floor(h * SHRINK_FACTOR));
    work = await resizeLanczos(work, w, h);
    shrinkTrail.push([w, h]);
    currentData = await encodeJpegFromSharp(work, q);
  }
  return {
    bytes: currentData,
    finalQuality: q,
    finalWidth: w,
    finalHeight: h,
    shrinkTrail,
  };
}
var NUM_INT_BOOL_MSG = "expected a number, not a boolean";
var NUM_INT_STRING_MSG = "expected a JSON number, not a string";
var NUM_INT_INT_MSG = "expected an integer";
var numInt = z.unknown().superRefine((v, ctx) => {
  if (typeof v === "boolean") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: NUM_INT_BOOL_MSG });
    return;
  }
  if (typeof v === "string") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: NUM_INT_STRING_MSG });
    return;
  }
  if (typeof v !== "number" || Number.isNaN(v) || !Number.isInteger(v)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: NUM_INT_INT_MSG });
  }
});
z.globalRegistry.add(numInt, { type: "integer" });
var FINITE_BOOL_MSG = "expected a number, not a boolean";
var FINITE_STRING_MSG = "expected a JSON number, not a string";
var FINITE_MSG = "expected a finite number";
var finiteFloat = z.unknown().superRefine((v, ctx) => {
  if (typeof v === "boolean") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: FINITE_BOOL_MSG });
    return;
  }
  if (typeof v === "string") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: FINITE_STRING_MSG });
    return;
  }
  if (typeof v !== "number" || !Number.isFinite(v)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: FINITE_MSG });
  }
});
z.globalRegistry.add(finiteFloat, { type: "number" });
var SCROLL_AMOUNT_MAX = 100;
var SCROLL_AMOUNT_MIN = 0;
var KEY_REPEAT_MAX = 100;
var KEY_REPEAT_MIN = 1;
var CAPTURE_APP_TIMEOUT_MS = 2e4;
var NegativeDurationError = class extends Error {
  constructor(field) {
    super(`${field} must be >= 0`);
    (this as any).field = field;
    this.name = "NegativeDurationError";
  }
};
var InvalidTextRangeError = class extends Error {
  constructor(reason) {
    super(
      reason === "not_array_of_2"
        ? "text_range must be a 2-element array [start, length]"
        : "text_range start and length must be >= 0",
    );
    (this as any).reason = reason;
    this.name = "InvalidTextRangeError";
  }
};
function boundDuration(duration3, field) {
  if (duration3 < 0) {
    throw new NegativeDurationError(field);
  }
  if (duration3 > 30) {
    return { value: 30, clamped: true, requested: duration3 };
  }
  return { value: duration3, clamped: false };
}
function clampScrollAmount(scrollAmount) {
  if (scrollAmount < SCROLL_AMOUNT_MIN) {
    return { value: SCROLL_AMOUNT_MIN, clamped: true, requested: scrollAmount };
  }
  if (scrollAmount > SCROLL_AMOUNT_MAX) {
    return { value: SCROLL_AMOUNT_MAX, clamped: true, requested: scrollAmount };
  }
  return { value: scrollAmount, clamped: false };
}
function clampKeyRepeat(repeat) {
  if (repeat < KEY_REPEAT_MIN) {
    return { value: KEY_REPEAT_MIN, clamped: true, requested: repeat };
  }
  if (repeat > KEY_REPEAT_MAX) {
    return { value: KEY_REPEAT_MAX, clamped: true, requested: repeat };
  }
  return { value: repeat, clamped: false };
}
function validateTextRange(textRange) {
  if (textRange === void 0 || textRange === null) return null;
  if (!Array.isArray(textRange) || textRange.length !== 2) {
    throw new InvalidTextRangeError("not_array_of_2");
  }
  const [start, length] = textRange;
  if (
    typeof start !== "number" ||
    typeof length !== "number" ||
    !Number.isInteger(start) ||
    !Number.isInteger(length) ||
    start < 0 ||
    length < 0
  ) {
    throw new InvalidTextRangeError("negative");
  }
  return [start, length];
}
function scrollNote(applied, requested) {
  if (requested === void 0 || applied === requested) {
    return `Scrolled ${applied}.`;
  }
  return `Scrolled ${applied} (requested ${requested}, clamped to 0..100).`;
}
var strategyEnum = z.enum(["auto", "a11y", "event"]);
var returnStateEnum = z.enum(["compact", "full", "none"]);
var scrollDirectionEnum = z.enum(["up", "down", "left", "right"]);
function stringifiedJsonArray(schema) {
  return z.preprocess((value) => {
    if (typeof value !== "string") return value;
    const trimmed = value.trim();
    if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return value;
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed : value;
    } catch {
      return value;
    }
  }, schema);
}
var applicationName = z
  .string()
  .describe(
    'For an app that is not running, copy the user-provided name character-for-character, including script, case, spaces, punctuation, and suffixes such as app. For example, use {"name":"\u7F51\u6613\u4E91\u97F3\u4E50app"}, not {"name":"\u7F51\u6613\u4E91\u97F3\u4E50"}; use {"name":"\u65E5\u5386"}, not {"name":"Calendar"}. Do not translate, localize, normalize, shorten, or remove a suffix.',
  );
var sharedAppProperties = {
  bundle_id: z.string().optional(),
  name: applicationName.optional(),
  pid: z.number().int().optional(),
  window_id: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      "Only copy a fresh actual_window_id from an observed macOS open/save panel. Omit for ordinary launch or activation; never guess a placeholder such as 1.",
    ),
  url: z.string().optional(),
  urls: stringifiedJsonArray(z.array(z.string())).optional(),
};
var bundleBranch = z
  .object({
    ...sharedAppProperties,
    bundle_id: z.string(),
  })
  .strict();
var nameBranch = z
  .object({
    ...sharedAppProperties,
    name: applicationName,
  })
  .strict();
var pidBranch = z
  .object({
    ...sharedAppProperties,
    pid: z.number().int(),
  })
  .strict();
var listAppsSchema = z.object({}).strict();
var listWindowsSchema = z.object({ app_ref: appRef }).strict();
// 还原自官方 dist server.js:116981-116998（2026-11-18 契约换代）：0.5.x 世代
// 的自研 detail 键删除（0.6.5 树文本单层渲染，无 compact/full 分档），换成
// disable_diffing（SDK 显式要整树时转发，工具层翻成 broker force_full）与
// tree_shown_to_model（SDK 内部用，声明这次观察的树会不会真的展示给模型）。
var getAppStateSchema = z
  .object({
    app_ref: appRef,
    include_screenshot: z.boolean().default(false),
    disable_diffing: z.boolean().default(false),
    // SDK 内部用：这次观察的树**会不会真的展示给模型**。
    //
    // 根因（2026-09-15 探针实测）：#19 的索引位移保护把「模型看到过什么」记在观察装配处，
    // 前提是「那里是 AX 树唯一跨越到模型的出口」—— 这个前提是错的。SDK 有两条路径调用本
    // 工具却不展示结果：`bindApp`（每个 cell 都要重绑，因为 node_repl 每 cell 全新 Worker）
    // 和 `getScreenshot`（yieldsTree=false，SDK 自己的注释就写着「也不能把自己算成基线」）。
    // 于是台账记下的是模型从没看过的树，`click(旧index)` 变成拿当前树跟当前树自比，必然
    // 一致，保护完全失效 —— 静默点错元素照旧发生。
    //
    // 只有 SDK 知道它会不会展示，producer 猜不出来，所以由调用方说出来。默认 true：
    // 保留所有「确实把树给了模型」的调用方（含直接走工具的 MCP 调用方）的保护；只有那两条
    // 静默路径显式传 false。模型侧不该传这个键。
    tree_shown_to_model: z.boolean().default(true),
  })
  .strict();
// 还原自官方 dist server.js:116771：mouse_button 取值面（0.5.x 世代靠
// double/right/middle 三个独立工具承载 right/middle，0.6.5 折叠为参数）。
var mouseButtonEnum = z.enum(["left", "right", "middle"]);
var clickShape = {
  target: targetArg,
  modifiers: z.string().trim().default(""),
  strategy: strategyEnum.default("auto"),
  return_state: returnStateEnum.default("none"),
  app_ref: appRefNullable,
  // 2026-09 折叠：double_click / triple_click / right_click / middle_click 四个工具已删除，
  // 它们相对 left_click 的唯一区别就是这两个固定 profile 值。工具层承载它们，
  // SDK 层暴露为 click(target, { mouseButton, clickCount })。
  mouse_button: mouseButtonEnum.default("left"),
  click_count: numInt.default(1),
};
var leftClickSchema = z.object(clickShape).strict();
var scrollSchema = z
  .object({
    target: targetArg,
    scroll_direction: scrollDirectionEnum,
    scroll_amount: numInt,
    strategy: strategyEnum.default("auto"),
    return_state: returnStateEnum.default("none"),
    app_ref: appRefNullable,
  })
  .strict();
var leftClickDragSchema = z
  .object({
    from_target: targetArg,
    to: targetArg,
    modifiers: z.string().trim().default(""),
    // strategy 对齐 click/scroll（2026-10-21）：broker 的 drag handler 早已
    // 消费 params.strategy !== "event" 决定是否走后台中间级（4471），但工具
    // schema 从未暴露该参数且 .strict() 拒绝未知字段——显式前台拖拽在 MCP
    // 层不可达，前台升级链（CR-04 恢复挂点）无真机覆盖入口。
    strategy: strategyEnum.default("auto"),
    return_state: returnStateEnum.default("none"),
    app_ref: appRefNullable,
  })
  .strict();
// mouse_move/left_mouse_down/left_mouse_up 三 schema 随 0.6.5 世代退役删除
// （官方 dist server.js 全文零命中三工具与 move_to broker 方法；先例：台账 16
// stdio 面退役、本批台账 45 登记）。mouseMoveSchema/leftMouseDownSchema/
// leftMouseUpSchema 及对应 ToolDef 一并移除，pointerTools 恢复官方三工具面。
// ── 还原自官方 dist server.js:117045-117133（2026-11-18 #11 key chord 归一）：
// 校验前先把别名归一到 canonical（KEY_TOKEN_ALIASES），PUBLIC_KEY_TOKENS 只收
// canonical 集。旧稿把别名（return/escape/cmd/meta/win/opt/option/control…）
// 直接塞进白名单——「工具层放行、broker/mac native 拒绝」的缝隙就是这么来的：
// 模型传 "cmd+alter..." 这类 token 时工具面全绿，到了下层才炸。归一化后，
// 模型面的合法输入域与下层接受域在同一个 canonical 集上闭合。──
var KEY_TOKEN_ALIASES = {
  // enter / esc 家族。canonical 取 "enter"/"esc"：broker KEY_CHORD_ALIASES 与
  // mac native LowerTrim 的既有 canonical（return→enter、escape→esc）。
  // 注意别名表是纯别名（无自映射、无悬空链，drift 测试钉死）：
  // xdotool 的 ins→insert 不收录 —— insert 不在 canonical 集（mac native
  // 不认），收录它就重新制造「工具层放行、下层拒绝」的缝隙。
  return: "enter",
  kp_enter: "enter",
  escape: "esc",
  // ⌘ 家族。canonical 取 "command"：mac native 白名单只认它（win/meta/super
  // 在 mac 是死 token）；win/linux native 各补一个 command 分支即可全平台通吃。
  cmd: "command",
  "\u2318": "command",
  meta: "command",
  super: "command",
  win: "command",
  super_l: "command",
  super_r: "command",
  control: "ctrl",
  control_l: "ctrl",
  control_r: "ctrl",
  option: "alt",
  opt: "alt",
  alt_l: "alt",
  alt_r: "alt",
  // xdotool 遗留语义：X11 的 Meta_L 实为 Alt_L（SDK KEY_ALIASES 既有行为），
  // 而 super_l 才是现代 Super/Win。保留区分，避免行为漂移。
  meta_l: "alt",
  shift_l: "shift",
  shift_r: "shift",
  // xdotool 特殊键缩写（目标均在 canonical 集）。
  bksp: "backspace",
  del: "delete",
  pgup: "pageup",
  prior: "pageup",
  pgdn: "pagedown",
  next: "pagedown",
  caps: "capslock",
  period: ".",
  comma: ",",
  slash: "/",
  minus: "-",
  equal: "=",
};
var PUBLIC_KEY_TOKENS = /* @__PURE__ */ new Set([
  ..."abcdefghijklmnopqrstuvwxyz0123456789".split(""),
  "=",
  "*",
  "-",
  "]",
  "[",
  "'",
  ";",
  "\\",
  ",",
  "/",
  ".",
  "`",
  "enter",
  "tab",
  "space",
  "backspace",
  "delete",
  "esc",
  // ⌘ 家族的 canonical；别名 win/meta/super/cmd 经 KEY_TOKEN_ALIASES 归一到此。
  "command",
  "shift",
  "capslock",
  "alt",
  "ctrl",
  "help",
  "home",
  "pageup",
  "forwarddelete",
  "end",
  "pagedown",
  "left",
  "right",
  "down",
  "up",
  ...Array.from({ length: 16 }, (_, index) => `f${index + 1}`),
]);
// 官方 dist server.js:117127-117129：chord 文本归一——分词、去空白、小写、
// 滤 "none"、查别名表、重新拼接。归一结果会写回 args.text 下发 broker。
function normalizeKeyChordText(text) {
  return text
    .split("+")
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token && token !== "none")
    .map((token) => KEY_TOKEN_ALIASES[token] ?? token)
    .join("+");
}
// 官方 dist server.js:117130-117133：**先归一再校验**——不支持的 token 判定
// 跑在 canonical 形态上，别名输入不再依赖白名单收录。
function findUnsupportedKeyToken(text) {
  const tokens = normalizeKeyChordText(text).split("+");
  return tokens.find((token) => token && !PUBLIC_KEY_TOKENS.has(token)) ?? null;
}
var typeSchema = z
  .object({
    text: z.string(),
    // Coordinate targets are accepted and routed through the a11y hit-test
    // (element_at_point) before actuation — see target-utils.resolveCoordinateToNative.
    target: targetArgNullable,
    app_ref: appRefNullable,
    strategy: strategyEnum.default("auto"),
    return_state: returnStateEnum.default("none"),
  })
  .strict();
var setValueSchema = z
  .object({
    // Coordinate targets are hit-tested to their owning element first.
    target: targetArg,
    value: z.string(),
    strategy: strategyEnum.default("auto"),
    return_state: returnStateEnum.default("none"),
    // 元素目标不再携带 state_id（2026-09-12 起），索引改按**该 app 的最新观察**
    // 解析，所以 app 身份必须随动作显式传来。type/key 早已有这个字段。
    app_ref: appRefNullable,
  })
  .strict();
var selectTextSchema = z
  .object({
    // Coordinate targets are hit-tested to their owning element first.
    target: targetArg,
    text_range: stringifiedJsonArray(z.array(numInt).length(2)).nullish(),
    return_state: returnStateEnum.default("none"),
    // 元素目标不再携带 state_id（2026-09-12 起），索引改按**该 app 的最新观察**
    // 解析，所以 app 身份必须随动作显式传来。type/key 早已有这个字段。
    app_ref: appRefNullable,
  })
  .strict();
var keySchema = z
  .object({
    text: z.string(),
    repeat: numInt.nullish(),
    // 2026-09 折叠：hold_key 工具已删除。它相对 key 的唯一区别是「按住多久」，
    // 因此成为这里的一个可选参数（>0 走 hold_key / hold_key_to_app broker 方法，
    // [0,30] clamp 与负值拒绝语义逐字保留）。SDK 层暴露为 pressKey(key,{holdSeconds})。
    hold_seconds: finiteFloat.nullish(),
    app_ref: appRefNullable,
    strategy: strategyEnum.default("auto"),
    return_state: returnStateEnum.default("none"),
  })
  .strict();
// 还原自 0.6.5 切段 :40383-40388（R4.3，方案 specs/cua-gap-remediation-2026-11-09.md）：
// paste 为官方 0.6.5 十四工具面新增项，Helper 内原子完成「保存剪贴板 → 写入 →
// 发粘贴键 → 还原」，取代 host 侧 read_clipboard/write_clipboard 四步拼装。
var pasteSchema = z
  .object({
    text: z.string(),
    format: z.enum(["text", "md", "html"]).default("text"),
    app_ref: appRefNullable,
    return_state: returnStateEnum.default("none"),
  })
  .strict();
var performActionSchema = z
  .object({
    // Coordinate targets are accepted and routed through the a11y hit-test
    // (element_at_point) before actuation; non-element/no-token points are
    // refused at runtime with a soft error.
    target: targetArg,
    action: z.string(),
    return_state: returnStateEnum.default("none"),
    // 元素目标不再携带 state_id（2026-09-12 起），索引改按**该 app 的最新观察**解析，
    // 所以 app 身份必须随动作显式传来（动作形如
    // `set_value({app, elementIndex, value})`）。其余动作 schema 早已有这个字段。
    app_ref: appRefNullable,
  })
  .strict();
var requestAccessSchema = z
  .object({
    capabilities: stringifiedJsonArray(z.array(z.string())).nullish(),
  })
  .strict();
var stopComputerControlSchema = z
  .object({
    reason: z.string().nullish(),
  })
  .strict();
// 2026-11-19 退役：zoom 族常量四件 DEFAULT_JPEG_QUALITY/DEFAULT_MAX_EDGE/ZOOM_ERR_BOTH/
// ZOOM_ERR_NEITHER（含导出）——唯一消费方 composeZoom/zoomTool 已随六 ToolDef 退役批
// （台账 55）删除，余零消费；官方 0.6.5/0.6.3 切段对四名 rg 零命中。先例：
// waitNote/defaultSleep2（台账 55）。下方 composeSourceCrop 在截图发帧路径（frame
// source.crop 派生）仍有活消费，保留。
function composeSourceCrop(parent, crop) {
  const sourceWidth = parent.source.crop.right - parent.source.crop.left;
  const sourceHeight = parent.source.crop.bottom - parent.source.crop.top;
  return {
    left: parent.source.crop.left + (crop.left / parent.delivered.width) * sourceWidth,
    top: parent.source.crop.top + (crop.top / parent.delivered.height) * sourceHeight,
    right: parent.source.crop.left + (crop.right / parent.delivered.width) * sourceWidth,
    bottom: parent.source.crop.top + (crop.bottom / parent.delivered.height) * sourceHeight,
  };
}
// 2026-11-19 退役：composeZoom（含导出）。zoomTool 已随六 ToolDef 退役批（台账 55）
// 删除后本函数零消费成死导出；官方 0.6.5/0.6.3 切段 rg "composeZoom|ZOOM_ERR_" 零命中
// （官方 :41425-41426 仅 Figma 技能文本两处 "zoom"，无 zoom 工具与截图裁剪段）。同批
// 退役 mapZoomResult（唯一消费 zoomTool 已删）；体内调用的 probeScreenshotSize/
// encodeUnderBudget/resolveTarget/issueFrame 等在截图发帧与指针路径仍有活消费，保留。
var APP_INSTRUCTIONS = [
  {
    app: "Slack",
    bundle_ids: ["com.tinyspeck.slackmacgap"],
    name_patterns: ["slack"],
    instructions: [
      "Use \u2318K to open the quick switcher and jump to a channel or DM \u2014 much faster than scrolling the sidebar.",
      "The message input is contenteditable; press Enter to send (Shift+Enter for a newline). There is no send button.",
      "Threads live in a side panel \u2014 open a thread with the message's thread reply action, not by clicking the timestamp.",
      "Upload files by dropping them in the input or \u2318U; do not hunt for a paperclip button.",
    ],
  },
  {
    app: "Notion",
    bundle_ids: ["notion.id"],
    name_patterns: ["notion"],
    instructions: [
      "Block operations are slash-command driven \u2014 type '/' at the start of a block for create/transform menus.",
      "Drag blocks by their left handle (\u283F); clicking text enters edit mode and will not move the block.",
      "Use \u2318P / \u2318F for page navigation and in-page search; the sidebar search is slower and scopes differently.",
      "Set a checkbox / property by clicking the property cell directly, not the row.",
    ],
  },
  {
    app: "Figma",
    bundle_ids: ["com.figma.Desktop"],
    name_patterns: ["figma"],
    instructions: [
      "Use V for the move tool and frames-first navigation \u2014 clicking the layers panel to scroll is slow.",
      "Zoom to selection with \u21E72, zoom to fit with \u21E71, zoom to 100% with \u21E70.",
      "Hold Space to pan; \u2318+scroll to zoom. Drag-with-trackpad only works inside the canvas frame.",
      "Text editing requires double-click into the text node; a single click selects the node.",
    ],
  },
  {
    app: "VS Code",
    bundle_ids: ["com.microsoft.VSCode", "com.microsoft.VSCodeInsiders"],
    name_patterns: ["visual studio code", "vs code", "vscode", "code -"],
    instructions: [
      "\u2318P opens the file quick-open; \u2318\u21E7P opens the command palette. Prefer these over clicking menus or the explorer.",
      "The integrated terminal is focusable via \u2303`; terminal focus vs editor focus is a common click-miss source.",
      "Toggle a breakpoint by clicking in the editor gutter (left of the line number), not the line number itself.",
      "Save is \u2318S \u2014 there is no save button; the file tab's dot indicates unsaved changes.",
    ],
  },
  {
    app: "Chrome",
    bundle_ids: ["com.google.Chrome", "com.google.Chrome.canary"],
    name_patterns: ["google chrome", "chrome"],
    instructions: [
      "Address bar is \u2318L \u2014 type a URL or search query there, not into a page search box.",
      "In-page find is \u2318F; navigate matches with \u2318G / \u2318\u21E7G. The page search box is not the address bar.",
      "New tab is \u2318T, close tab is \u2318W, reopen closed tab is \u2318\u21E7T. The tab strip's + button is a slower target.",
      "Form autofill suggestions are keyboard-navigable; Tab/Enter accepts. Clicking the suggestion often misses.",
    ],
  },
  {
    app: "Terminal",
    bundle_ids: ["com.apple.Terminal", "com.googlecode.iterm2", "com.todesktop.230313mzl4w4u92"],
    name_patterns: ["terminal", "iterm", "warp", "alacritty", "kitty"],
    instructions: [
      "The shell is the only real input \u2014 type the command and press Enter. There is no Run button.",
      "Do not click-and-drag to select command output as a way to interact; selection is copy-only.",
      "Tab/Shift-Tab completes; \u2191/\u2193 recalls history. Use these before retyping.",
      "Interrupt a running command with \u2303C, not by closing the window.",
    ],
  },
  {
    app: "Finder",
    bundle_ids: ["com.apple.finder"],
    name_patterns: ["finder"],
    instructions: [
      "Open a folder with \u2318O or \u2318\u2193; the folder name is not a button.",
      "\u2318\u21E7G opens 'Go to Folder' for a typed path \u2014 faster than navigating the sidebar.",
      "List/Column/Icon/Gallery view is \u23181/\u23182/\u23183/\u23184; do not hunt the toolbar icons.",
      "Rename is Enter (not F2 / double-click); committing is Enter again or click-elsewhere.",
    ],
  },
  {
    app: "Numbers",
    bundle_ids: ["com.apple.iWork.Numbers"],
    name_patterns: ["numbers"],
    instructions: [
      "Edit a cell by selecting it and typing \u2014 do not double-click first; Numbers enters edit mode on first keystroke.",
      "Commit a cell edit with Enter or Tab; Esc cancels. Clicking elsewhere also commits but is slower.",
      "Insert a formula with '=' at the start of the cell; do not look for an insert-formula button in the toolbar.",
      "Drag a sheet's tab (bottom of the canvas) to reorder; the sidebar lists sheets for navigation, not drag.",
    ],
  },
];
function norm(value) {
  return value.trim().toLowerCase();
}
function findAppInstruction(input) {
  if (!input) return null;
  const bundle = typeof input.bundle_id === "string" ? norm(input.bundle_id) : "";
  if (bundle) {
    for (const entry of APP_INSTRUCTIONS) {
      for (const id of entry.bundle_ids) {
        if (norm(id) === bundle) return entry;
      }
    }
  }
  const name = typeof input.name === "string" && input.name.trim() ? norm(input.name) : "";
  if (name) {
    for (const entry of APP_INSTRUCTIONS) {
      for (const pattern of entry.name_patterns) {
        if (name.includes(norm(pattern))) return entry;
      }
    }
  }
  const title =
    typeof input.window_title === "string" && input.window_title.trim()
      ? norm(input.window_title)
      : "";
  if (title) {
    for (const entry of APP_INSTRUCTIONS) {
      for (const pattern of entry.name_patterns) {
        if (title.includes(norm(pattern))) return entry;
      }
    }
  }
  return null;
}
function formatAppInstructions(input) {
  const entry = findAppInstruction(input);
  if (!entry) return null;
  return renderInstructionBlock(entry);
}
function renderInstructionBlock(entry) {
  const lines = entry.instructions.map((tip) => `- ${tip}`);
  return [
    `<app_specific_instructions app="${entry.app}">`,
    ...lines,
    "</app_specific_instructions>",
  ].join("\n");
}
var PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function stripPngIcc(png) {
  if (png.length < 8 || png.subarray(0, 8).compare(PNG_SIG) !== 0) {
    return png;
  }
  const out = [Buffer.from(PNG_SIG)];
  let p = 8;
  while (p + 8 <= png.length) {
    const len = png.readUInt32BE(p);
    const type = png.toString("ascii", p + 4, p + 8);
    const chunkEnd = p + 12 + len;
    if (chunkEnd > png.length) break;
    if (type !== "iCCP") {
      out.push(png.subarray(p, chunkEnd));
    }
    p = chunkEnd;
  }
  return Buffer.concat(out);
}
async function loadRgbaRawFromBuffer(png) {
  const stripped = stripPngIcc(png);
  const sharp = await loadSharp();
  const { data, info } = await sharp(stripped)
    .ensureAlpha()
    .toColorspace("srgb")
    .raw({ depth: "uchar" })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}
function compositeAlphaOntoWhite(rgba) {
  if (rgba.channels !== 4) {
    throw new Error(`compositeAlphaOntoWhite: expected 4-channel RGBA, got ${rgba.channels}`);
  }
  const { width: W, height: H, data: src } = rgba;
  const out = Buffer.alloc(W * H * 3);
  for (let i = 0, j = 0; i < src.length; i += 4, j += 3) {
    const a = src[i + 3];
    const inv = 255 - a;
    const base = 255 * inv + 127;
    for (let c = 0; c < 3; c++) {
      const v = src[i + c] * a + base;
      out[j + c] = Math.floor(v / 255);
    }
  }
  return { data: out, width: W, height: H, channels: 3 };
}
async function asRgbRawFromBuffer(png) {
  const rgba = await loadRgbaRawFromBuffer(png);
  if (rgba.channels === 3) return rgba;
  return compositeAlphaOntoWhite(rgba);
}
async function rgbRawToSharp(rgb) {
  const sharp = await loadSharp();
  return sharp(rgb.data, {
    raw: { width: rgb.width, height: rgb.height, channels: 3 },
  });
}
async function encodeScreenshotRaw(rgb, opts: any = {}) {
  const maxEdge = (opts as any).maxEdge ?? MAX_EDGE;
  const quality = (opts as any).quality ?? 75;
  const maxB64 = (opts as any).maxAgentB64 ?? AGENT_B64_BUDGET;
  const W = rgb.width;
  const H = rgb.height;
  // 退役自研 originalBytes 全分辨率预编码：官方 0.6.5 切段 :41671-41707 encodeScreenshotRaw
  // 在 W/H 之后直接 computeAgentSize，无 encodeJpegFromSharp 预编码，返回集为六字段。
  const { w: aw, h: ah } = computeAgentSize(W, H, maxEdge);
  let agentPipeline;
  let agentW;
  let agentH;
  if (aw === W && ah === H) {
    agentPipeline = await rgbRawToSharp(rgb);
    agentW = W;
    agentH = H;
  } else {
    agentPipeline = await resizeLanczos(await rgbRawToSharp(rgb), aw, ah);
    agentW = aw;
    agentH = ah;
  }
  const {
    bytes: agentBytes,
    finalQuality,
    finalWidth,
    finalHeight,
    shrinkTrail,
  } = await encodeUnderBudget(agentPipeline, agentW, agentH, quality, maxB64);
  return {
    agentBytes,
    mediaFormat: "jpeg",
    geometry: {
      original: { width: W, height: H },
      agent: { width: finalWidth, height: finalHeight },
    },
    finalQuality,
    shrinkTrail,
  };
}
async function encodeScreenshotFromPng(png, opts) {
  const rgb = await asRgbRawFromBuffer(png);
  return encodeScreenshotRaw(rgb, opts);
}
// 退役（2026-11-19 P2-8，follow-official）：file URL 窗口校验链整体删除——标题匹配、
// 目标可区分性判定、一对一窗口匹配、基线采集、效果轮询校验五函数及轮询尝试次数常量、
// 三条拒绝文案、attempts/delay 测试注入参数、handler 内基线采集与校验调用段（含全部
// 导出行；退役符号清单见 specs/cua-gap-remediation-2026-11-09.md R4 注）。
// 官方证据：上述符号在官方 0.6.5/0.6.3 切段（upstream/zcode-cua-0.6.5.index.js、
// upstream/zcode-cua-0.6.3.index.js）与 3.18.2 server.js（rg -bo）均零命中；官方 0.6.5
// 已将 open_application 全平台退场（切段 :44887-44890 REMOVED_TOOL_GUIDANCE），现役
// 观察面仅 list_apps/list_windows/get_app_state（切段 :42361-42366）。openApplicationTool
// 的 ToolDef 曾依 R4.3 保留，2026-11-19 收口批按同构先例（台账 45/P2-11）随观察面
// 收敛一并退役，R4.3 行内标注同步勘误（specs/cua-gap-remediation-2026-11-09.md）。
var OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY = "zcode.cua/official-frame-integrity-v1";
function textBlock(text) {
  return { type: "text", text };
}
function imageBlock(data, format) {
  return { type: "image", data, mimeType: mimeTypeFor(format) };
}
function imageRefBlock(imageRef) {
  return textBlock(JSON.stringify({ image_ref: imageRef }));
}
// 官方 dist server.js:118512-118519（2026-11-18 #16）：栅格扣留文案带原因插值
// （non_actionable_reason）+ 反复重拍指引——后台/最小化窗口会**持续**产出不可行动
// 投影，重拍无益；模型该转元素索引路径，而不是激活 app 抢焦点。
function imageWithRef(imageRef, data, format, nonActionableReason?) {
  if (imageRef.actionable !== true) {
    return [
      textBlock(
        `CUA raster withheld: the frame projection is not actionable${nonActionableReason ? ` (${nonActionableReason})` : ""}. A hidden or minimized window produces this persistently, so re-capturing will not help. The accessibility tree in this same result is complete \u2014 act on element indices instead. Do not activate the app; ask the user to unhide the window if pixels are genuinely required.`,
      ),
    ];
  }
  return [imageBlock(data, format), imageRefBlock(imageRef)];
}
function withOfficialFrameIntegrity(result, imageRef, data, format, session) {
  const frame = session.frameRegistry.get(imageRef.frame_id);
  const mediaType = mimeTypeFor(format);
  const digest = `sha256:${createHash("sha256").update(Buffer.from(data, "base64")).digest("hex")}`;
  if (
    imageRef.actionable !== true ||
    !frame ||
    frame.image_ref.width !== imageRef.width ||
    frame.image_ref.height !== imageRef.height ||
    normalizeImageFormat(frame.delivered.format) !== normalizeImageFormat(format) ||
    frame.delivered.digest !== digest
  ) {
    return toolError(
      "CUA image rejected because its hidden frame-integrity metadata does not match the final raster. No raster authority was exposed; capture a new image and retry.",
    );
  }
  return {
    ...result,
    _meta: {
      ...result._meta,
      [OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY]: {
        version: 1,
        frame_id: imageRef.frame_id,
        width: imageRef.width,
        height: imageRef.height,
        media_type: mediaType,
        sha256: digest.slice("sha256:".length),
      },
    },
  };
}
function mimeTypeFor(format) {
  return `image/${normalizeImageFormat(format)}`;
}
// 还原自官方 dist server.js:117374-117410（2026-11-18）：识别紧贴图片的
// image_ref JSON 文本块（structuredContent 的 modelText 聚合要剔除它）；
// stripDeliveryForModelText 把 broker 回执里的 delivery 元数据从面向模型的
// 文本/structuredContent 里剥掉（不进模型上下文）。
function isOfficialCuaImageRefText(text) {
  return parseFrameImageRefTextLocal(text) !== void 0;
}
function parseFrameImageRefTextLocal(text) {
  if (text.length === 0 || text.length > 1024) return void 0;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return void 0;
  }
  if (
    !isRecord2(parsed) ||
    Object.keys(parsed).length !== 1 ||
    !isRecord2(parsed.image_ref)
  ) {
    return void 0;
  }
  const imageRef = parsed.image_ref;
  if (
    !(
      Object.keys(imageRef).sort().join(",") === "actionable,frame_id,height,width" &&
      typeof imageRef.frame_id === "string" &&
      imageRef.frame_id.length > 0 &&
      Number.isInteger(imageRef.width) &&
      imageRef.width > 0 &&
      Number.isInteger(imageRef.height) &&
      imageRef.height > 0 &&
      imageRef.actionable === true
    )
  )
    return void 0;
  return {
    frameId: imageRef.frame_id,
    width: imageRef.width,
    height: imageRef.height,
  };
}
function isRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function stripDeliveryForModelText(result) {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return result;
  }
  const record2 = result;
  if (!("delivery" in record2)) return result;
  const { delivery: _delivery, ...rest } = record2;
  return rest;
}
function normalizeImageFormat(format) {
  const lower = format.toLowerCase().replace(/^image\//u, "");
  return lower === "jpg" ? "jpeg" : lower;
}
function textResult(text) {
  return { content: [textBlock(text)] };
}
// 0.6.6 对齐（官方 3.19.1 node-repl-host dist/mcp/server.js 引擎切段，
// 0.6.5 切段 :41766-41771 → 0.6.6 同位）：官方删除了本函数的 details 参数——
// 0.6.5 里它就是死参（全部 5 个调用点都只传 text），带 details 的错误面由
// toolError2/toolError3 承载。跟随官方删除，保留 0.6.5 时期的还原修复注释备查。
function toolError(text) {
  return { isError: true, content: [textBlock(text)] };
}
function toText(value) {
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}
function mapAppStateResult(result) {
  if (typeof result === "string") return textResult(result);
  if (result === null || typeof result !== "object") return textResult(toText(result));
  const r = result;
  const unboundImageWarning =
    "unbound_image_suppressed: the Helper returned image bytes without an immutable image_ref/frame transform. Capture again with the current Helper; no image was delivered to the model.";
  if (Array.isArray(r.blocks)) {
    const hadImage = r.blocks.some((b) => b.type === "image");
    const content2 = r.blocks.filter((b) => b.type === "text").map((b) => textBlock(b.text));
    if (hadImage) content2.unshift(textBlock(unboundImageWarning));
    return { content: content2, ...(hadImage ? { isError: true } : {}) };
  }
  const content = [];
  if (r.image) content.push(textBlock(unboundImageWarning));
  content.push(textBlock(r.content ?? toText(r)));
  return { content, ...(r.image ? { isError: true } : {}) };
}
// ── 还原自官方 dist server.js:118656-118810（2026-11-18 契约换代）：观察装配
// 从「delta/no_change 一律丢弃 + 无 structuredContent」换到 0.6.5 的 delta 快照
// 世代——snapshot_mode/base_state_id 进 structuredContent，delta 且索引对齐时树
// 文本压缩为变更摘要，publicAppState 剥离 native token 后作为 SDK 事实源。──
function asSnapshotMode(value) {
  return value === "delta" || value === "no_change" ? value : "full";
}
function changeCount(changes, count, list) {
  const explicit = changes?.[count];
  if (typeof explicit === "number") return explicit;
  const entries = changes?.[list];
  return Array.isArray(entries) ? entries.length : 0;
}
function baseStateForIncrementalReply(raw, session) {
  const app = raw.app ?? {};
  const window2 = raw.window ?? {};
  const baseStateId = session.lastStateIdFor(
    {
      pid: typeof app.pid === "number" ? app.pid : void 0,
      bundle_id: typeof app.bundle_id === "string" ? app.bundle_id : void 0,
      name: typeof app.name === "string" ? app.name : void 0,
    },
    {
      window_id: typeof window2.window_id === "number" ? window2.window_id : void 0,
      title: typeof window2.title === "string" ? window2.title : void 0,
      bounds: Array.isArray(window2.bounds) ? window2.bounds : void 0,
    },
  );
  return baseStateId ? session.get(baseStateId) : null;
}
function axIndexAlignmentProven(baseState, elements, changes) {
  if (!baseState) return false;
  if (changeCount(changes, "added_count", "added") > 0) return false;
  if (changeCount(changes, "removed_count", "removed") > 0) return false;
  if (baseState.elements.length !== elements.length) return false;
  return baseState.elements.every((element, index) => {
    const next = elements[index];
    return (
      next !== void 0 && element.role === next.role && (element.title ?? null) === (next.title ?? null)
    );
  });
}
function changeSummaryIsComplete(changes) {
  if (!changes) return true;
  return changeCount(changes, "updated_count", "updated") === (changes.updated?.length ?? 0);
}
function changeValueText(value) {
  if (typeof value === "string") return JSON.stringify(truncateChangeValue(value));
  if (Array.isArray(value)) return `[${value.map((entry) => String(entry)).join(",")}]`;
  return String(value);
}
function truncateChangeValue(value) {
  return value.length <= 60 ? value : `${value.slice(0, 60)}\u2026`;
}
function formatAxChangeSummary(state, mode, baseStateId, changes) {
  const app = state.app;
  const appParts = [];
  if (app.bundle_id) appParts.push(app.bundle_id);
  if (typeof app.pid === "number") appParts.push(`pid=${app.pid}`);
  if (app.name) appParts.push(`"${app.name}"`);
  const title = state.window.title ? ` "${state.window.title}"` : "";
  const windowId =
    typeof state.window.window_id === "number" ? ` window_id=${state.window.window_id}` : "";
  const lines = [
    `state_id=${state.state_id}`,
    `app: ${appParts.length ? appParts.join(" ") : "(unknown app)"}`,
    `window:${title}${windowId}`,
    `ax_snapshot: mode=${mode} base_state_id=${baseStateId} elements=${state.elements.length}`,
  ];
  if (mode === "no_change") {
    lines.push(
      `No material accessibility change since ${baseStateId}: the element list, its order, and every index are identical. Re-pick element targets under state_id=${state.state_id}; re-observing again will return this same summary, so take the next action instead.`,
    );
    return lines.join("\n");
  }
  const updated = changes?.updated ?? [];
  lines.push(
    `changes: updated=${changeCount(changes, "updated_count", "updated")} added=0 removed=0 focus_changed=${changes?.focus_changed === true}` +
      (changes?.focused_title ? ` focused="${changes.focused_title}"` : ""),
  );
  for (const element of updated) {
    const fields = Object.entries(element.changes ?? {})
      .map(([key, value]) => `${key}=${changeValueText(value)}`)
      .join(" ");
    lines.push(
      `  ~ [${element.index}] ${element.role}${element.title ? ` ${element.title}` : ""}${fields ? ` ${fields}` : ""}`,
    );
  }
  lines.push(
    // 0.6.6 对齐（官方 3.19.1 引擎切段，0.6.5 切段 :41948 → 0.6.6 同位改写）：delta
    // 观察收尾指引由「完整元素表随本次观察的结构化状态下发」改为「用上一次全量树加上
    // 本次变更」——0.6.6 起 content 内新增的紧凑元数据副本不携带元素全文，旧文案会
    // 引导模型去 content 里找不存在的元素表。
    `Unchanged rows are omitted: no element was added or removed, so element order and every index are identical to ${baseStateId} and remain valid under state_id=${state.state_id}. Use the previous full tree with the changes above for this observation.`,
  );
  return lines.join("\n");
}
function publicAppState(state, text, snapshot) {
  const { icon_png: _iconPng, ...safeApp } = state.app;
  const elements = state.elements.map((element, index) => {
    const { native: _native, ...safeElement } = element;
    return { index, ...safeElement };
  });
  return {
    state_id: state.state_id,
    app: safeApp,
    window: state.window,
    elements,
    has_image: state.has_image,
    ...(state.frame_surfaces ? { frame_surfaces: state.frame_surfaces } : {}),
    ...(state.independent_candidates ? { independent_candidates: state.independent_candidates } : {}),
    ...(state.image_size ? { image_size: state.image_size } : {}),
    ...(state.screenshot_blank !== void 0 ? { screenshot_blank: state.screenshot_blank } : {}),
    ...(state.non_actionable_reason ? { non_actionable_reason: state.non_actionable_reason } : {}),
    ...(state.screenshot_composition ? { screenshot_composition: state.screenshot_composition } : {}),
    ...(state.device_pixel_ratio !== void 0 ? { device_pixel_ratio: state.device_pixel_ratio } : {}),
    snapshot_mode: snapshot.snapshot_mode,
    ...(snapshot.base_state_id ? { base_state_id: snapshot.base_state_id } : {}),
    text,
  };
}
async function mapRawCaptureAppResult(result, includeTree, options) {
  // 还原自官方 dist server.js:118583-118680（2026-11-18 契约换代）：0.5.x 世代
  // delta/no_change 回复直接 return null（工具面强制 force_full）；0.6.5 起按
  // snapshot_mode 装配——base_state_id 取该 app/window 的上一观察，树文本在
  // 索引对齐时压缩为变更摘要，并输出 structuredContent=publicAppState 供
  // SDK appStateOf fail-closed 消费（apps/.../computer-use-client.mjs:516）。
  if (!result || typeof result !== "object") return null;
  const raw = result;
  const rawScreenshot = raw.screenshot;
  if (typeof rawScreenshot?.data === "string" && rawScreenshot.data) {
    try {
      const encoded = await encodeScreenshotFromPng(Buffer.from(rawScreenshot.data, "base64"), {
        quality: 75,
      });
      raw.screenshot = {
        data: encoded.agentBytes.toString("base64"),
        format: encoded.mediaFormat,
      };
    } catch {}
  }
  const session = options?.session ?? getDefaultSession();
  const snapshotMode = asSnapshotMode(raw.snapshot_mode);
  if (!Array.isArray(raw.elements)) return null;
  if (typeof raw.app !== "object" || typeof raw.window !== "object") return null;
  const baseState = snapshotMode === "full" ? null : baseStateForIncrementalReply(raw, session);
  const state = await ingestCaptureAppResult(raw, { session });
  noteObservation(raw, session);
  const content = [];
  let emittedFrame;
  const screenshot = raw.screenshot;
  const screenshotBlank = raw.screenshot_blank === true;
  if (!screenshotBlank && typeof screenshot?.data === "string" && screenshot.data) {
    if ((state as any).image_ref) {
      const format = screenshot.format ?? "jpeg";
      // 官方 dist server.js:118616：扣留原因随图带出（#16 nonActionable 链）。
      content.push(
        ...imageWithRef(
          (state as any).image_ref,
          screenshot.data,
          format,
          (state as any).non_actionable_reason,
        ),
      );
      if ((state as any).image_ref.actionable) {
        emittedFrame = { imageRef: (state as any).image_ref, data: screenshot.data, format };
      }
    }
  }
  if (screenshotBlank) {
    content.push(
      textBlock(
        "[screenshot_blank] The get_app_state screenshot is BLANK (transparent or near-black placeholder). The target window was most likely occluded, minimized, off-screen, or mid-render at capture time, so these pixels are unusable \u2014 do NOT read coordinates or content from this image. The blank raster and image_ref were withheld. Use the accessibility tree returned with this observation: it is independent of the pixels and unaffected by occlusion or minimization.",
      ),
    );
  }
  const compressTreeText =
    snapshotMode !== "full" &&
    axIndexAlignmentProven(baseState, state.elements, raw.changes) &&
    changeSummaryIsComplete(raw.changes);
  if (includeTree) {
    content.push(
      textBlock(
        compressTreeText && baseState
          ? formatAxChangeSummary(state, snapshotMode, baseState.state_id, raw.changes)
          : formatAppStateTree(state),
      ),
    );
    const appHint = formatAppInstructions({
      bundle_id: state.app.bundle_id,
      name: state.app.name,
      window_title: state.window.title,
    });
    if (appHint) content.push(textBlock(appHint));
  }
  // ── 官方 dist server.js:118643-118658（2026-11-18 #12 effect evidence 告知块）：
  // return_state=none 的动作把动作前指纹寄存在 session（postActionObserve），
  // 下一次观察在此取出比对——这次观察本来就要做全量 capture，效果证据零额外开销。
  // 指纹逐字节相同 = 该动作无可见效果；按 kind 分流提示（坐标指针/键盘/其他），
  // SDK advisoryTextOf 消费 '[effect_evidence unchanged]' 头部。一次性取出：
  // 判过即清，避免同一未生效动作在后续每次观察里重复刷屏。──
  const pendingEffectBaseline = session.takePendingEffectBaseline(state);
  if (pendingEffectBaseline !== void 0 && effectFingerprint(state) === pendingEffectBaseline.fingerprint) {
    const keyboardHint =
      " This was a keyboard input action. The accessibility tree does not reflect typed text on canvas, GTK, and some web hosts, so an unchanged tree does not mean the text failed to land. Verify where the text went (the field or the screenshot); only if it did not land, dispatch the same action once more \u2014 typing twice into a field that already received it duplicates the input.";
    const pointerHint =
      pendingEffectBaseline.kind === "coordinate_pointer"
        ? " This was a coordinate pointer action. Some apps ignore the position carried by a synthesized pointer event and act on wherever the real pointer happens to be, so repeating the same coordinate will not help: act on an element by index instead, or drive the app from the keyboard (arrow keys, shortcuts, or a value typed into a field), which lands on a background app."
        : pendingEffectBaseline.kind === "keyboard_input"
          ? keyboardHint
          : " If typing, a key press, or a paste went to this same app just before this action, the action was probably swallowed \u2014 dispatch that same action once more and observe again. Otherwise do not repeat it blindly: reach for a different control, or set the value directly if the element is editable.";
    content.push(
      textBlock(
        "[effect_evidence unchanged] The app state is byte-identical to what it was before the action dispatched just before this observation: that action produced no observable change. Some actions legitimately change nothing, so this is evidence rather than proof of failure." +
          pointerHint,
      ),
    );
  }
  if (screenshotBlank && typeof screenshot?.data === "string" && screenshot.data) {
    if ((state as any).image_ref) {
      const format = screenshot.format ?? "jpeg";
      // 官方 dist server.js:118656：同 118616，扣留原因随图带出。
      content.push(
        ...imageWithRef(
          (state as any).image_ref,
          screenshot.data,
          format,
          (state as any).non_actionable_reason,
        ),
      );
      if ((state as any).image_ref.actionable) {
        emittedFrame = { imageRef: (state as any).image_ref, data: screenshot.data, format };
      }
    }
  }
  const modelText = content
    .filter((block) => block.type === "text")
    .filter((block) => !isOfficialCuaImageRefText(block.text))
    .map((block) => block.text)
    .join("\n");
  // 0.6.6 对齐（官方 3.19.1 引擎切段，0.6.5 切段 :41846-41860 → 0.6.6 同位重构）：
  // structuredContent 装配从 IIFE 提为前置语句（记账户头不变，仍是 AX 树唯一跨越到
  // 模型的出口），且 content 末尾新增**紧凑元数据副本**——publicAppState 结果剥掉
  // elements/text 全文后（元素全文由 AX 文本承载），把 state_id/window/has_image 等
  // 元数据加 element_count 以单行 JSON 文本块镜像进 content。官方注释：候选窗口等
  // 信息曾只在结构化字段中，只读取 content 的 MCP 客户端也需要它们。
  if (options?.treeShownToModel !== false) session.recordModelVisibleTree(state);
  const structuredContent = publicAppState(state, modelText, {
    snapshot_mode: snapshotMode,
    base_state_id: baseState?.state_id ?? null,
  });
  const { elements: _elements, text: _text, ...metadata } = structuredContent;
  const mappedResult = {
    // 候选窗口曾只在结构化字段中；模型读取 content 时也需要这些信息，元素全文由 AX 文本提供。
    content: [
      ...content,
      textBlock(JSON.stringify({ ...metadata, element_count: state.elements.length })),
    ],
    structuredContent,
  };
  return emittedFrame
    ? withOfficialFrameIntegrity(
        mappedResult,
        emittedFrame.imageRef,
        emittedFrame.data,
        emittedFrame.format,
        session,
      )
    : mappedResult;
}
// 官方 dist server.js:118801-118819（2026-11-18 #12）：回执新增 dispatch_surface
// 与 effect_evidence/effect_note——return_state=state 的动作在回执里直接带上
// 效果判定（unchanged 时附按 kind 分流的核实指引），SDK 无需二次观察即可读出。
function actionReceiptBlock(receipt, effectEvidence?, opts?) {
  const action_receipt: any = {
    schema_version: "zcode-cua-action-receipt-v1",
    action_sent: receipt.action_sent,
    dispatch_status: receipt.dispatch_status,
    retry_action: false,
  };
  if (receipt.ax_error) action_receipt.ax_error = receipt.ax_error;
  if (receipt.dispatch_surface) action_receipt.dispatch_surface = receipt.dispatch_surface;
  if (receipt.target_verification_status) {
    action_receipt.target_verification_status = receipt.target_verification_status;
  }
  if (effectEvidence) {
    action_receipt.effect_evidence = effectEvidence;
    if (effectEvidence === "unchanged") {
      action_receipt.effect_note =
        opts?.effectKind === "keyboard_input"
          ? "The accessibility API accepted this action but the app state is byte-identical to before it. Note the accessibility tree does not reflect typed text on canvas, GTK, and some web hosts, so an unchanged tree does not mean the text failed to land. Verify where the text went first (look at the field or the screenshot); only if it did not land, dispatch the same action once more \u2014 typing twice into a field that already received it duplicates the input."
          : "The accessibility API accepted this action but the app state is byte-identical to before it. Verify the target's business result before drawing conclusions. A closed menu or dialog does not prove success. Do not repeat the action blindly.";
    }
  }
  return textBlock(JSON.stringify({ action_receipt }));
}
// 官方 dist server.js:118821-118836：set_value 逐字段读回校验的文案行
// （verify ∈ confirmed/changed_contains/pending/unchanged/unreadable）。
// 当前调用面尚未接 readback（读回校验属 set_value 专属链路），行渲染先行还原，
// postActionObserve 的 readbackLine 消费它。
function readbackNoteLine(readback) {
  switch (readback.verify) {
    case "confirmed":
      return readback.axEchoDemoted
        ? "The field read back the requested value, but on this app that read-back may echo the write without the app itself observing it; confirm via the screenshot."
        : readback.idempotent
          ? "The field already held the requested value; the write was accepted (no change was needed)."
          : "The field now holds the requested value.";
    case "changed_contains":
      return "The field changed and now contains the requested text (the insertion point is not known).";
    case "pending":
      return "The write was accepted, but the field's value is published with a delay; re-observe before drawing conclusions or repeating the action.";
    case "unchanged":
      return "The field's value is unchanged after the write; this is evidence, not proof it failed. Verify where the text went before repeating the action \u2014 repeating typing duplicates input.";
    case "unreadable":
      return "The field's value could not be read back; that does not mean the write failed. Verify via the screenshot or the field itself.";
    default:
      return null;
  }
}
function stateUnavailableBlock(error51) {
  const errorType = error51 instanceof Error ? error51.constructor.name : typeof error51;
  const message = error51 instanceof Error ? error51.message : String(error51);
  return textBlock(
    JSON.stringify({
      state_observation: {
        schema_version: "zcode-cua-state-observation-v1",
        status: "unavailable",
        retry_action: false,
        error_type: errorType,
        message,
      },
    }),
  );
}
// ── 还原自官方 dist server.js:118852-118870（2026-11-18 #13）：回执归一不再只认
// 「显式 accepted/possibly_sent」——broker 回执可能只带 delivery.attempts：
// action_sent===false 或 attempts 全 not_sent → not_sent；任一 possibly_sent →
// possibly_sent；其余 → accepted。旧稿在这类回执上会盲推 accepted，把真拒绝
// 写成已受理。──
function normalizeActionDispatchReceipt(result) {
  if (result && typeof result === "object") {
    const value = result;
    const delivery = value.delivery;
    const attempts = delivery?.attempts;
    const uncertain =
      value.dispatch_status === "possibly_sent" ||
      attempts?.some((attempt: any) => attempt.dispatch_status === "possibly_sent");
    const refused =
      value.action_sent === false ||
      (attempts?.length && attempts.every((attempt: any) => attempt.dispatch_status === "not_sent"));
    if (value.action_sent !== void 0 || attempts?.length || value.dispatch_surface) {
      return {
        action_sent: !!uncertain || !refused,
        dispatch_status: uncertain ? "possibly_sent" : refused ? "not_sent" : "accepted",
        ...(value.dispatch_surface && typeof value.dispatch_surface === "object"
          ? { dispatch_surface: value.dispatch_surface }
          : {}),
        ...(typeof value.ax_error === "string" ? { ax_error: value.ax_error } : {}),
        ...(value.target_verification_status === "matched" ||
        value.target_verification_status === "mismatched" ||
        value.target_verification_status === "unavailable"
          ? { target_verification_status: value.target_verification_status }
          : {}),
      };
    }
  }
  return { action_sent: true, dispatch_status: "accepted" };
}
// ── 还原自官方 dist server.js:118871-118896（2026-11-18 #13/#14）：错误路径的
// refusal receipt 覆盖**任意** details 形态——只要能推出 not_sent，就给回执拼上
// dispatch_error（错误消息）与 refusal_details（剥 delivery 后的 details，进
// structuredContent），postActionObserve 据此走拒绝分支。旧稿只特判
// stale_element 一种 reason，其余拒绝全部漏网。──
function actionDispatchReceiptFromError(error51) {
  const details = error51?.details;
  if (
    error51?.code === "action_unavailable" &&
    details?.action_sent === false &&
    !details.delivery?.attempts?.some(
      (attempt: any) => attempt.dispatch_status === "possibly_sent",
    )
  ) {
    return null;
  }
  const refusal = (value: any) => {
    const message = error51?.message;
    return !value.action_sent
      ? {
          ...value,
          ...(typeof message === "string" ? { dispatch_error: message } : {}),
          ...(details ? { refusal_details: stripDeliveryForModelText(details) } : {}),
        }
      : value;
  };
  if (details?.delivery || details?.action_sent === false) {
    const receipt = normalizeActionDispatchReceipt(details);
    const attempts = details.delivery?.attempts;
    return refusal(
      details.action_sent !== false && !attempts?.length
        ? { ...receipt, action_sent: true, dispatch_status: "possibly_sent" }
        : receipt,
    );
  }
  if (details?.action_sent === true) {
    return normalizeActionDispatchReceipt({ ...details, dispatch_status: "possibly_sent" });
  }
  if (error51?.code === "broker_unavailable") {
    if (details?.request_delivery_state === "possibly_sent") {
      return { action_sent: true, dispatch_status: "possibly_sent" };
    }
    return null;
  }
  if (details?.request_delivery_state !== "possibly_sent") return null;
  return {
    action_sent: true,
    dispatch_status: "possibly_sent",
    ...(typeof details.ax_error === "string" ? { ax_error: details.ax_error } : {}),
  };
}
// 官方 dist server.js:118897-118912（2026-11-18 #12）：效果指纹 = 观察指纹 +
// 动作能改变的元素动态位（selected/children_*）。刻意不收 default_action：
// 那是静态属性，动作改不了它，收它只会制造假性 changed。
function effectFingerprint(state) {
  return JSON.stringify([
    observationFingerprint(state),
    // 只收**动作能改变**的东西。刻意不收 default_action：那是元素的静态属性
    // （有没有默认动作），动作改不了它，收它只会增加脆弱性 —— 而且 ingestCaptureAppResult
    // 对它无条件填 false，与省略该字段的来源一比就会假性判成 changed。
    state.elements.map((element: any) =>
      [
        element.selected ?? "",
        element.children_total ?? "",
        element.children_shown ?? "",
        element.children_offset ?? "",
      ].join(":"),
    ),
  ]);
}
// ── 还原自官方 dist server.js:118913-119025（2026-11-18 #12/#14/#15）：
// 1. #14 拒绝分支：content=[dispatch_error ?? "Action was not sent.", receipt]，
//    refusal_details 存在时进 structuredContent——纯文本块到不了模型，拒绝证据
//    必须走 structured 通道；
// 2. #12 return_state=none 时寄存动作前指纹（session 台账），下一次观察比对；
// 3. #15 复观察不再无条件 force_full（Helper 三态响应都带 elements 全表，省的是
//    文本不是结构），并包进 settler.settleObservation（树一变即返回的快路径）。
// 官方 116335 墓碑：markMutationDispatched/consumeReferencedState 已从本函数退役
// （索引按最新观察解析 + Helper 元素 token 被动失效，取代主动作废）。──
async function postActionObserve(deps, opts) {
  const { note } = opts;
  const consistency = opts.stateConsistency;
  const receipt = consistency?.dispatch ?? opts.dispatch ?? normalizeActionDispatchReceipt(null);
  const isError = receipt.action_sent === false ? true : void 0;
  const dispatchRecordBlock =
    opts.dispatchRecord && typeof opts.dispatchRecord === "object"
      ? textBlock(JSON.stringify(stripDeliveryForModelText(opts.dispatchRecord)))
      : null;
  const readbackLine = opts.readback ? readbackNoteLine(opts.readback) : null;
  // select_text 有自己的逐字段读回校验，粗粒度效果证据对它必然误报 unchanged。
  const effectApplies = opts.effectEvidenceApplies !== false && opts.readback === void 0;
  const effectKind = opts.readback ? void 0 : opts.effectKind;
  void consistency;
  if (!receipt.action_sent) {
    opts.onEffect?.("unknown");
    return {
      // 0.6.6 对齐（官方 3.19.1 引擎切段，0.6.5 切段 :42109-42113 → 0.6.6 同位）：
      // 拒绝恢复详情（refusal_details）以单行 JSON 文本块**同时进入 content**——
      // 官方注释：兼容只读取模型内容的 MCP 客户端；structuredContent 投影保持不变。
      content: [
        textBlock(receipt.dispatch_error ?? "Action was not sent."),
        actionReceiptBlock(receipt),
        ...(receipt.refusal_details
          ? [textBlock(JSON.stringify(receipt.refusal_details))]
          : []),
      ],
      ...(receipt.refusal_details ? { structuredContent: { ...receipt.refusal_details } } : {}),
      isError: true,
    };
  }
  const hasAppRef = opts.app_ref !== void 0 && opts.app_ref !== null;
  if (opts.return_state === "none") {
    // 官方 dist server.js:118929-118941（#12）：动作前观察指纹寄存台账，
    // 由下一次观察的 takePendingEffectBaseline 取出判定效果。
    if (hasAppRef && effectApplies) {
      const beforeState = observationForIndex(toolSession(deps), opts.app_ref);
      if (beforeState) {
        toolSession(deps).recordPendingEffectBaseline(
          beforeState,
          effectFingerprint(beforeState),
          effectKind ?? opts.effectKind,
        );
      }
    }
    opts.onEffect?.("unknown");
    return {
      content: dispatchRecordBlock
        ? [
            textBlock(note),
            ...(readbackLine ? [textBlock(readbackLine)] : []),
            dispatchRecordBlock,
            actionReceiptBlock(receipt),
          ]
        : [textBlock(note), ...(readbackLine ? [textBlock(readbackLine)] : []), actionReceiptBlock(receipt)],
      isError,
    };
  }
  if (!hasAppRef) {
    opts.onEffect?.("unknown");
    return {
      content: [
        textBlock(note),
        actionReceiptBlock(receipt),
        textBlock(
          JSON.stringify({
            state_observation: {
              schema_version: "zcode-cua-state-observation-v1",
              status: "unavailable",
              retry_action: false,
              verification_reason: "app_unknown",
              message:
                "No app_ref was available for an optional post-action observation. Call get_app_state only if the next step needs UI state.",
            },
          }),
        ),
      ],
      isError,
    };
  }
  try {
    const beforeState = effectApplies ? observationForIndex(toolSession(deps), opts.app_ref) : null;
    const beforeFingerprint = beforeState ? effectFingerprint(beforeState) : null;
    const settler = toolSettler(deps);
    const settleKey = settleTargetKey(opts.app_ref);
    settler.defer(settleKey);
    const raw = await settler.settleObservation(settleKey, {
      // 官方 dist server.js:118985-118992（#15）：不再无条件 force_full——
      // Helper 的三态响应都带 elements 全表 + 新 state_id，动作后的复观察因此
      // 可以拿 delta / no_change（省的是文本，不是结构）。
      capture: () =>
        callBroker(
          deps,
          "capture_app",
          { app_ref: opts.app_ref, include_screenshot: false },
          { kind: "read", timeoutMs: CAPTURE_APP_TIMEOUT_MS },
        ),
      fingerprint: captureSettleFingerprint,
    });
    const mapped = await mapRawCaptureAppResult(raw, true, {
      session: toolSession(deps),
    });
    if (mapped === null) {
      throw new Error("capture_app did not return a full app state");
    }
    // 官方 dist server.js:119000-119005（#12）：复观察前后各取一次最新观察，
    // 指纹相同 → unchanged、不同 → changed，随回执下发（effect_evidence）。
    const afterState = effectApplies ? observationForIndex(toolSession(deps), opts.app_ref) : null;
    const effect =
      beforeFingerprint === null || afterState === null
        ? "unknown"
        : effectFingerprint(afterState) === beforeFingerprint
          ? "unchanged"
          : "changed";
    opts.onEffect?.(effect);
    return {
      ...mapped,
      content: [
        textBlock(`${note} (state below)`),
        // 根因：长 AX tree 会被宿主从尾部截断；receipt 必须先于可选状态详情，
        // 否则 possibly_sent/retry_action=false 的防重放契约会丢失。
        actionReceiptBlock(receipt, effect, { effectKind: opts.effectKind }),
        ...mapped.content,
      ],
      isError,
    };
  } catch (e) {
    opts.onEffect?.("unknown");
    return {
      content: [textBlock(note), actionReceiptBlock(receipt), stateUnavailableBlock(e)],
      isError,
    };
  }
}
// 2026-11-19 退役：mapZoomResult（含导出）——唯一消费 zoomTool handler 已随六
// ToolDef 退役批（台账 55）删除，余零消费；官方 0.6.5/0.6.3 切段 rg 零命中。先例：
// waitNote/defaultSleep2（台账 55）。
function observationFingerprint(raw) {
  const app = raw.app ?? {};
  const window2 = raw.window ?? {};
  const elements = Array.isArray(raw.elements) ? raw.elements : [];
  const elementSigs = elements
    .map((el) => {
      if (!el || typeof el !== "object") return "?";
      const e = el;
      const b = Array.isArray(e.bounds) ? e.bounds.map(Number).join(",") : "?";
      return [
        e.role ?? "",
        e.kind ?? "",
        e.title ?? "",
        e.value ?? "",
        b,
        e.enabled ?? true,
        e.editable ?? false,
        e.focused ?? false,
        e.pressable ?? false,
        e.has_menu ?? false,
      ].join(":");
    })
    .sort();
  const appIdentity =
    typeof app.pid === "number"
      ? app.pid
      : typeof app.bundle_id === "string"
        ? app.bundle_id
        : typeof app.name === "string"
          ? app.name
          : null;
  const windowBounds = Array.isArray(window2.bounds) ? window2.bounds.map(Number).join(",") : "?";
  const screenshotData = raw.screenshot?.data;
  return JSON.stringify({
    app: appIdentity,
    window: [window2.title ?? "", windowBounds, window2.window_id ?? null],
    elements: elementSigs,
    has_image: typeof screenshotData === "string" && screenshotData.length > 0,
  });
}
// 官方 dist server.js:119053-119062：captureSettleFingerprint——settleObservation
// 的指纹步：回复不带 elements 全表（异常形态）时返回 null，settler 视为不可比对、
// 直接过（不进入树稳定等待循环）。
function captureSettleFingerprint(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw;
  if (!Array.isArray(value.elements)) return null;
  return observationFingerprint(value);
}
function noteObservation(raw, session = getDefaultSession()) {
  const key = observationFingerprint(raw);
  return session.noteObservation(key);
}
var listAppsTool = {
  name: "list_apps",
  title: "List Apps",
  // 修复还原错误：bundle_id 的 Windows 含义按官方 0.6.5 修正为 "Windows executable path"
  // （upstream/zcode-cua-0.6.5.index.js:42282，紧邻 :42281 的 title 行）。旧文案 "Windows AUMID"
  // 是 0.6.3 的滞后还原（upstream/zcode-cua-0.6.3.index.js:34568），与同文件 get_app_state
  // 描述里官方逐字一致的 "Windows executable path"（0.6.5 :42318）自相矛盾，且 specs 台账
  // 无 AUMID 工具文案的有意分歧登记。
  description:
    "List running applications only: name, bundle_id (macOS bundle id / Windows executable path / often empty on Linux), pid, active. A target missing from this list does not mean it is not installed. Do not substitute a different running application for the user-requested app. On Linux/Windows prefer name or pid. Read-only.",
  inputSchema: listAppsSchema,
  buildHandler: (deps) => async () => {
    try {
      const result = await callBroker(deps, "list_applications", {}, { kind: "read" });
      return textResult(toText(result));
    } catch (e) {
      if (shouldPropagateToWrapper(e)) throw e;
      return toolError(e instanceof Error ? e.message : String(e));
    }
  },
};
var listWindowsTool = {
  name: "list_windows",
  title: "List Windows",
  // 还原勘误（官方 dist :42297，2026-11-18）：旧稿 description 落后于 0.6.5——
  // 字段清单缺 onscreen，且缺「onscreen=false 是 CoreGraphics 在应用关闭真实窗口后
  // 仍持有的残留行，不可见不可操作，选目标时应跳过（遮挡/最小化窗口仍可操作、仍为
  // true）」与「index 是本响应行号而非元素索引」两句。数据面 handler 两边一致
  // （helper 已产 onscreen，zcode-cua-helper axReadOnly.ts:790），仅模型面契约文案
  // 滞后，故整段替换为官方 :42297 原文，其余文字逐字节保持一致。
  description:
    "List an application's windows: index, window_id, title, bounds, main, focused, onscreen. Every window bounds=[x,y,width,height] tuple uses global screen points. `main` is the application's AX main window; `focused` identifies the application's AX focused/key window. Neither field means the application is the macOS system-frontmost application \u2014 use list_apps.active for that. `onscreen` is false for a window CoreGraphics still owns after the application closed its real windows: that row is neither visible nor operable, so skip it when choosing a target. An occluded or minimized window stays operable and stays true. `index` is this response's row position, not an element index. For a multi-window app, capture a SPECIFIC window by passing its `window_id` back inside app_ref (get_app_state / left_click / set_value), e.g. {\"pid\":123,\"window_id\":4567}; otherwise the app's main/key window is returned. Read-only.",
  inputSchema: listWindowsSchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    try {
      const result = await callBroker(
        deps,
        "list_windows",
        { app_ref: args.app_ref },
        { kind: "read" },
      );
      return textResult(toText(result));
    } catch (e) {
      if (shouldPropagateToWrapper(e)) throw e;
      return toolError(e instanceof Error ? e.message : String(e));
    }
  },
};
var getAppStateTool = {
  name: "get_app_state",
  title: "Get App State",
  description:
    'Observe an app ONCE, then ACT on the next turn. Returns the filtered accessibility tree. Element targets address its entries by integer index.\n\nObserve-then-act is the core loop: call this ONCE to read the current UI, then act (left_click / type / set_value / perform_action) using an element index from that observation. Do NOT call get_app_state again on the SAME unchanged state before acting -- re-observing an identical state wastes your limited turn budget and is the leading cause of task failure. Re-observe only when (a) the server returned an element_stale error, (b) you just took an action that should have changed the UI and need to verify the result, or (c) the app/frontmost/occlusion state may have changed. Every observation returns a COMPLETE app state (the full element list); when nothing but a few element values changed since your last observation of this window, the tree TEXT is compressed into an `ax_snapshot: mode=delta|no_change` change summary whose element indices still address that same latest observation.\n\napp_ref = {"pid": 1234} (preferred; from list_apps), {"name": "..."} (must resolve uniquely), or {"bundle_id": "..."} (macOS bundle id / Windows executable path). For a multi-window app, add "window_id" (integer, from list_windows or the window tuple this tool returns) to observe a SPECIFIC window, e.g. {"pid":1234,"window_id":4567}; without it the main/key window is returned (a window_id_fallback note is surfaced if the requested window could not be resolved). macOS and Windows accept a stable window_id returned by list_windows; Linux support is backend-dependent, so never invent one. macOS also uses it for window-scoped pointer and synthetic-focus dispatch.\n\nThe tree has a single rendering level: each element is index + kind + name + value + capability flags (pressable/editable/has_menu/focused) + its `actions` list. `actions` is always present because it is the only legal source of a perform_action name -- never guess one. Element bounds are intentionally NOT rendered: they are diagnostic global screen points and must never become a coordinate target. An element\'s integer `index` addresses the app\'s MOST RECENT observation, so re-observing renumbers it -- re-read the index after any observation, and pass app_ref with the action when several apps are in play.\n\nCoordinate contract: image-derived actions use integer x/y pixels from the latest returned raster; CUA binds its frame internally. app/window/element bounds=[x,y,width,height] remain diagnostic global screen points and must never be copied into a coordinate target.\n\ninclude_screenshot=false (default) keeps AX-first observations text-only so normal app control does not require or consume visual input. Set include_screenshot=true only when the task explicitly requires visual reading or frame-pixel coordinates. When present, the response emits image_ref immediately beside the image for internal integrity; do not invent or transform coordinates.\n\nIf an action fails unexpectedly or the app state looks wrong, check whether a modal dialog may be intercepting an unrelated action -- it shows up as a frontmost window here. Inspect its contents first; dismiss it only when it is NOT the intended target (press Escape, or use the dialog\'s own cancel/close control), then re-observe with get_app_state. If the dialog IS your task, read its contents before choosing an option.',
  inputSchema: getAppStateSchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    try {
      const session = toolSession(deps);
      // 还原自官方 dist server.js:119135-119160（2026-11-18 契约换代）：不再
      // 无条件 force_full——disable_diffing=true 才翻成 force_full（SDK 默认拿
      // delta），tree_shown_to_model 原样传给装配层（位移台账只在树真的展示
      // 给模型时记账）。
      const params = { app_ref: args.app_ref };
      if (args.disable_diffing === true) (params as any).force_full = true;
      if (args.include_screenshot !== void 0) {
        (params as any).include_screenshot = args.include_screenshot;
      }
      // 官方 dist server.js:119119-119127（字节偏移 0x476a26，#15/清单外-1
      // 复核修正）：get_app_state 主观察与 postActionObserve 同样包
      // settler.settleObservation——树指纹未变时轮询等待指纹变化（快路径
      // dist:115666-115700），一变即返回，同树递增至 5s ceiling；此处官方
      // 不调 settler.defer（defer 仅出现在动作后复观察，dist:118985），直接
      // settle。此前还原直连 callBroker，模型主动复观察退化为一次性 capture。
      const settler = toolSettler(deps);
      const settleKey = settleTargetKey(args.app_ref);
      const result = await settler.settleObservation(settleKey, {
        capture: () =>
          callBroker(deps, "capture_app", params, {
            kind: "read",
            timeoutMs: CAPTURE_APP_TIMEOUT_MS,
          }),
        fingerprint: captureSettleFingerprint,
      });
      const raw = await mapRawCaptureAppResult(result, true, {
        session,
        treeShownToModel: args.tree_shown_to_model,
      });
      if (raw) return raw;
      if (lacksStructuredAppState(result)) {
        return toolError(
          "capture_app did not return a full app state. The broker replied with a capture envelope that carries no structured element tree, which is not model-executable; call get_app_state again.",
        );
      }
      return mapAppStateResult(result);
    } catch (e) {
      if (shouldPropagateToWrapper(e)) throw e;
      return toolError(e instanceof Error ? e.message : String(e));
    }
  },
};
// 官方 dist server.js:119160-119168：快照信封缺结构化树（snapshot_mode 字符串
// 存在但 elements/app/window 不完整）时的判定。0.5.x 的增量快照打回判定已于
// 2026-11-19 随官方退役：官方 0.6.5 切片 :42355-42361 仅有本判定、紧接
// observationTools，全切片 rg 零命中；delta/no_change 回复是合法模型输出。
function lacksStructuredAppState(result) {
  if (!result || typeof result !== "object" || Array.isArray(result)) return false;
  const envelope = result;
  if (typeof envelope.snapshot_mode !== "string") return false;
  return (
    !Array.isArray(envelope.elements) ||
    typeof envelope.app !== "object" ||
    envelope.app === null ||
    typeof envelope.window !== "object" ||
    envelope.window === null
  );
}
// 2026-11-19 退役：publicDisplayList（含导出）——唯一消费 listDisplaysTool/
// switchDisplayTool 已随六 ToolDef 退役批（台账 55）删除，余零消费；官方 0.6.5/
// 0.6.3 切段 rg 零命中。先例：waitNote/defaultSleep2（台账 55）。
// 退役收敛（2026-11-19 收口批，follow-official）：openApplicationTool/screenshotTool/
// zoomTool/listDisplaysTool/switchDisplayTool/cursorPositionTool 六个 ToolDef 连同
// schema 与专用辅助按官方 0.6.5 退役——官方切段 :42361-42366 observationTools 仅
// listAppsTool/listWindowsTool/getAppStateTool 三项、displayActionTools 为空数组，
// 六符号（含 broker set_display/list_displays 调用面）在 0.6.5/0.6.3 切段与 3.18.2
// server.js 均零命中；先例：台账 45（mouse 三残留）、P2-11（holdKey/wait/
// readClipboard/writeClipboard 四 ToolDef）。MCP 暴露面 TOOL_NAMES 14 项不受影响
// （六项自 R4.3 起本就未注册，属死数据收敛）。
var observationTools = [listAppsTool, listWindowsTool, getAppStateTool];
var displayActionTools = [];
var observationToolsByName = new Map(
  [...observationTools, ...displayActionTools].map((t) => [t.name, t]),
);
function textBlock2(text) {
  return { type: "text", text };
}
function textResult2(text) {
  return { content: [textBlock2(text)] };
}
// 0.6.6 对齐（官方 3.19.1 引擎切段，0.6.5 切段 :42350-42356 → 0.6.6 同位）：带 details
// 的错误结果除 structuredContent 外，同时把剥 delivery 后的结构化内容以单行 JSON 文本块
// 镜像进 content——只读取 content 的 MCP 客户端也能拿到错误元数据。0.6.5 时期的还原修复
// 注释（stripDeliveryForModelText 包裹防 delivery 泄漏）语义保留在实现里。
// 签名对齐官方：两参 `function toolError2(text, details)`（0.6.5 切段 :42376 起）。
function toolError2(text, details?) {
  const structuredContent =
    details === void 0 ? void 0 : { ...stripDeliveryForModelText(details) };
  return structuredContent === void 0
    ? { isError: true, content: [textBlock2(text)] }
    : {
        isError: true,
        content: [textBlock2(text), textBlock2(JSON.stringify(structuredContent))],
        structuredContent,
      };
}
function pointerResolveError(error51) {
  if (error51 instanceof TargetResolveError || error51 instanceof FrameRegistryError) {
    return toolError2(`${error51.message} action_sent=false.`);
  }
  if (shouldPropagateToWrapper(error51)) throw error51;
  return toolError2(error51 instanceof Error ? error51.message : String(error51));
}
function bindPointerTarget(deps, rawTarget) {
  const target = parseTarget(rawTarget);
  if (target.type !== "coordinate") return target;
  return bindFramePixelTarget(target, {
    frame_registry: toolSession(deps).frameRegistry,
  });
}
function resolveCoordinateFrame(deps, target, bindingKind = frameBindingKind(target)) {
  const session = toolSession(deps);
  const { frame_id } = resolveFramePixelTarget(target, {
    frame_registry: session.frameRegistry,
    binding_kind: bindingKind,
  });
  return session.frameRegistry.resolveForAction(frame_id);
}
var POINTER_MODIFIER_ALIASES = {
  cmd: "cmd",
  command: "cmd",
  super: "cmd",
  meta: "cmd",
  shift: "shift",
  opt: "opt",
  option: "opt",
  alt: "opt",
  ctrl: "ctrl",
  control: "ctrl",
};
function normalizePointerModifiers(value, method) {
  const normalized = [];
  const seen = /* @__PURE__ */ new Set();
  for (const token of value
    .split("+")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0 && part !== "none")) {
    const canonical = POINTER_MODIFIER_ALIASES[token];
    if (!canonical) {
      throw new Error(
        `${method} modifiers must be a '+'-separated chord of cmd/shift/opt/ctrl (got '${token}'). action_sent=false.`,
      );
    }
    if (!seen.has(canonical)) {
      seen.add(canonical);
      normalized.push(canonical);
    }
  }
  return normalized.join("+");
}
function pointerActionError(error51, method) {
  if (shouldPropagateToWrapper(error51)) throw error51;
  if (error51 instanceof TargetResolveError || error51 instanceof FrameRegistryError) {
    return pointerResolveError(error51);
  }
  const message = error51 instanceof Error ? error51.message : String(error51);
  const attributed = /\braw foreground event\b.*\brefused because\b/i.test(message)
    ? message.replace(/^click:/i, `${method}:`)
    : message;
  const brokerDetails = error51?.details;
  return toolError2(
    attributed,
    brokerDetails && typeof brokerDetails === "object" ? brokerDetails : void 0,
  );
}
function pointerDispatchErrorResult(deps, error51, options) {
  const dispatch = actionDispatchReceiptFromError(error51);
  if (!dispatch) return pointerActionError(error51, options.method);
  return postActionObserve(deps, {
    note: options.note,
    app_ref: options.appRef,
    return_state: options.returnState,
    dispatch,
  });
}
function toText2(value) {
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}
function resolvedActionAppRef(result, fallback) {
  if (!result || typeof result !== "object" || Array.isArray(result)) return fallback;
  const resolved = result.resolved_app_ref;
  if (!resolved || typeof resolved !== "object" || Array.isArray(resolved)) return fallback;
  const record2 = resolved;
  if (
    !Number.isSafeInteger(record2.pid) ||
    record2.pid <= 0 ||
    typeof record2.bundle_id !== "string" ||
    record2.bundle_id.length === 0
  ) {
    return fallback;
  }
  return {
    pid: record2.pid,
    bundle_id: record2.bundle_id,
    ...(Number.isSafeInteger(record2.window_id) && record2.window_id > 0
      ? { window_id: record2.window_id }
      : {}),
  };
}
async function resolveTargetForClick(deps, target, appRef2) {
  try {
    const resolved = resolveTarget(target, {
      session: toolSession(deps),
      appRef: appRef2,
      // click 是本轮唯一接线重取的动作：探针复现的、以及 ZCodeArena 1d17d234 里
      // 静默点错的都是它。下面 runClick 会把 relocation 讲给模型 —— 这是开启它的前提。
      // 其余动作（scroll/drag/键盘族）保持默认关闭 = 拒绝，不会悄悄改道。
      allowRelocation: true,
    });
    if (!(resolved as any).point && !((resolved as any).native && (resolved as any).fingerprint)) {
      return toolError2(
        "target did not resolve to a screen point; use an element target with on-screen bounds or a coordinate target.",
      );
    }
    return {
      point: (resolved as any).point,
      app_ref: resolved.app_ref ?? null,
      fingerprint: (resolved as any).fingerprint,
      native: (resolved as any).native,
      ...((resolved as any).relocation ? { relocation: (resolved as any).relocation } : {}),
    };
  } catch (e) {
    return pointerResolveError(e);
  }
}
function extractAppRefPid(appRef2) {
  if (appRef2 && typeof appRef2 === "object" && !Array.isArray(appRef2)) {
    const pid = appRef2.pid;
    if (typeof pid === "number" && Number.isInteger(pid) && pid > 0) return pid;
  }
  return void 0;
}
function unsentPointerIdentityError(error51) {
  const message = error51 instanceof Error ? error51.message : String(error51);
  return new Error(`${message.replace(/\s*action_sent=false\.?\s*$/i, "")} action_sent=false.`);
}
async function callPointerAction(deps, method, params, targets) {
  const dispatchCheckedDeps = {
    broker: {
      call: async (queuedMethod, queuedParams, queuedOpts) => {
        try {
          const session = toolSession(deps);
          for (const rawTarget of targets) {
            const bindingKind = frameBindingKind(rawTarget);
            const target = parseTarget(rawTarget);
            if (target.type === "coordinate") {
              resolveFramePixelTarget(target, {
                frame_registry: session.frameRegistry,
                binding_kind: bindingKind,
              });
            }
          }
        } catch (error51) {
          throw unsentPointerIdentityError(error51);
        }
        return deps.broker.call(queuedMethod, queuedParams, queuedOpts);
      },
    },
  };
  return callBroker(dispatchCheckedDeps, method, params, { kind: "action" });
}
// 还原自 0.6.5 切段 :42543-42546（R4.3）：element_scroll/raw 动作把命中的 native
// 元素指纹作为 element_provenance 下推（仅 win32），供 Helper 侧 AX 派发溯源。
function elementPointerProvenance(...resolved) {
  const records =
    process.platform === "win32"
      ? resolved.flatMap((target: any, endpoint_index: number) =>
          target?.native && target?.fingerprint
            ? [{ native: target.native, bounds: target.fingerprint.bounds, endpoint_index }]
            : [],
        )
      : [];
  return records.length ? { element_provenance: records } : {};
}
async function resolveExpectedPid(deps, appRef2, alreadyVerified = false) {
  if (appRef2 === void 0 || appRef2 === null) return void 0;
  const directPid = extractAppRefPid(appRef2);
  if (alreadyVerified && directPid !== void 0) return directPid;
  const record2 =
    appRef2 && typeof appRef2 === "object" && !Array.isArray(appRef2) ? appRef2 : null;
  const hasAdditionalIdentityConstraint =
    typeof appRef2 === "string" ||
    (record2 !== null &&
      ((typeof record2.bundle_id === "string" && record2.bundle_id.trim().length > 0) ||
        (typeof record2.name === "string" && record2.name.trim().length > 0) ||
        (typeof record2.window_id === "number" && Number.isSafeInteger(record2.window_id))));
  if (directPid !== void 0 && !hasAdditionalIdentityConstraint) {
    return directPid;
  }
  let captured;
  let captureError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      captured = await callBroker(
        deps,
        "capture_app",
        { app_ref: appRef2, include_screenshot: false },
        { kind: "read" },
      );
      captureError = void 0;
      break;
    } catch (error51) {
      if (isBrokerUnavailableException(error51)) throw error51;
      captureError = error51;
      const message = error51 instanceof Error ? error51.message : String(error51);
      if (!/target app could not be resolved/i.test(message)) break;
    }
  }
  if (captureError !== void 0) {
    throw unsentPointerIdentityError(captureError);
  }
  const app =
    captured && typeof captured === "object" && !Array.isArray(captured) ? captured.app : void 0;
  const pid = extractAppRefPid(app);
  if (pid === void 0) {
    throw unsentPointerIdentityError(
      "coordinate target app_ref could not be bound to a verified live pid; raw pointer input was refused to prevent acting on the frontmost application. Call list_apps and retry with app_ref.pid.",
    );
  }
  const capturedApp = app && typeof app === "object" && !Array.isArray(app) ? app : null;
  const capturedWindow =
    captured && typeof captured === "object" && !Array.isArray(captured) ? captured.window : null;
  const capturedWindowRecord =
    capturedWindow && typeof capturedWindow === "object" && !Array.isArray(capturedWindow)
      ? capturedWindow
      : null;
  const requestedBundle =
    record2 && typeof record2.bundle_id === "string" ? record2.bundle_id.trim() : "";
  const requestedName = record2 && typeof record2.name === "string" ? record2.name.trim() : "";
  const requestedWindowId =
    record2 && typeof record2.window_id === "number" && Number.isSafeInteger(record2.window_id)
      ? record2.window_id
      : void 0;
  const capturedBundle =
    capturedApp && typeof capturedApp.bundle_id === "string" ? capturedApp.bundle_id : "";
  const capturedName = capturedApp && typeof capturedApp.name === "string" ? capturedApp.name : "";
  const capturedWindowId =
    capturedWindowRecord && typeof capturedWindowRecord.window_id === "number"
      ? capturedWindowRecord.window_id
      : capturedWindowRecord && typeof capturedWindowRecord.id === "number"
        ? capturedWindowRecord.id
        : void 0;
  if (
    (directPid !== void 0 && pid !== directPid) ||
    (requestedBundle && capturedBundle !== requestedBundle) ||
    (requestedName && capturedName !== requestedName) ||
    (requestedWindowId !== void 0 && capturedWindowId !== requestedWindowId)
  ) {
    throw unsentPointerIdentityError(
      "coordinate target app_ref identity conflict: pid, bundle_id, name, and window_id must describe the same live application/window. Call list_apps and list_windows, then retry with one consistent app_ref.",
    );
  }
  return pid;
}
function verifiedPointerAppRef(appRef2, pid) {
  if (pid === void 0) return void 0;
  if (appRef2 && typeof appRef2 === "object" && !Array.isArray(appRef2)) {
    return { ...appRef2, pid };
  }
  return { pid };
}
function frameActionProvenance(deps, ...targets) {
  const session = toolSession(deps);
  return targets.flatMap((rawTarget, endpointIndex) => {
    const bindingKind = frameBindingKind(rawTarget);
    const target = parseTarget(rawTarget);
    if (target.type !== "coordinate") return [];
    const frame = resolveCoordinateFrame(deps, target, bindingKind);
    const resolved = resolveTarget(rawTarget, { session });
    if (!(resolved as any).point) return [];
    return [
      {
        contract: "frame_pixel_projection_v1",
        frame_id: frame.frame_id,
        expires_at_ms: frame.expires_at_ms,
        delivered: {
          width: frame.delivered.width,
          height: frame.delivered.height,
        },
        source: frame.source,
        pointer: frame.pointer,
        app: frame.app,
        window: frame.window,
        display: {
          display_id: frame.display.display_id,
          topology_fingerprint: frame.display.topology_fingerprint,
        },
        capture_windows: frame.capture_windows ?? null,
        capture_surfaces: frame.capture_surfaces ?? null,
        pixel: { x: (target as any).x, y: (target as any).y },
        projected_point: (resolved as any).point,
        endpoint_index: endpointIndex,
      },
    ];
  });
}
function appRefMatchesFrame(rawAppRef, frame) {
  if (rawAppRef === void 0 || rawAppRef === null) return true;
  let appRef2;
  try {
    appRef2 = parseAppRef(rawAppRef);
  } catch {
    return false;
  }
  if (
    frame.app.pid !== null &&
    appRef2.pid !== null &&
    appRef2.pid !== void 0 &&
    appRef2.pid !== frame.app.pid
  ) {
    return false;
  }
  if (
    frame.app.bundle_id !== null &&
    appRef2.bundle_id !== null &&
    appRef2.bundle_id !== void 0 &&
    appRef2.bundle_id.toLocaleLowerCase() !== frame.app.bundle_id.toLocaleLowerCase()
  ) {
    return false;
  }
  if (
    frame.window.window_id !== null &&
    appRef2.window_id !== null &&
    appRef2.window_id !== void 0 &&
    appRef2.window_id !== frame.window.window_id
  ) {
    return false;
  }
  return (
    (frame.app.pid !== null && appRef2.pid === frame.app.pid) ||
    (frame.app.bundle_id !== null &&
      appRef2.bundle_id?.toLocaleLowerCase() === frame.app.bundle_id.toLocaleLowerCase()) ||
    (frame.window.window_id !== null && appRef2.window_id === frame.window.window_id)
  );
}
function frameScopedAppRef(deps, fallback, ...targets) {
  for (const rawTarget of targets) {
    const bindingKind = frameBindingKind(rawTarget);
    const target = parseTarget(rawTarget);
    if (target.type !== "coordinate") continue;
    const frame = resolveCoordinateFrame(deps, target, bindingKind);
    if (frame.app.pid === null && frame.app.bundle_id === null) continue;
    return {
      ...(frame.app.pid !== null ? { pid: frame.app.pid } : {}),
      ...(frame.app.bundle_id !== null ? { bundle_id: frame.app.bundle_id } : {}),
      ...(frame.window.window_id !== null ? { window_id: frame.window.window_id } : {}),
    };
  }
  return fallback;
}
function frameDispatchIdentityError(deps, appRef2, ...targets) {
  if (appRef2 === void 0 || appRef2 === null) return null;
  try {
    for (const rawTarget of targets) {
      const bindingKind = frameBindingKind(rawTarget);
      const target = parseTarget(rawTarget);
      if (target.type !== "coordinate") continue;
      const frame = resolveCoordinateFrame(deps, target, bindingKind);
      if (
        (frame.app.pid !== null || frame.app.bundle_id !== null) &&
        !appRefMatchesFrame(appRef2, frame)
      ) {
        return toolError2(
          `app_ref for frame_id "${frame.frame_id}" does not match the application/window that produced the image; capture a new image from the intended app or omit app_ref. action_sent=false.`,
        );
      }
    }
  } catch (error51) {
    return pointerResolveError(error51);
  }
  return null;
}
function targetHasFrameAuthority(rawTarget) {
  try {
    return parseTarget(rawTarget).type === "coordinate";
  } catch {
    return false;
  }
}
// 官方 dist server.js:119488-119492：元素点击改走前台事件链的逃生开关
// （默认关；0.6.5 新增，配合 semanticAxPress 条件消费）。
function elementClickEventFirst() {
  const raw = process.env.ZCODE_CUA_ELEMENT_CLICK_EVENT_FIRST;
  if (raw === void 0) return false;
  const value = raw.trim().toLowerCase();
  return value === "1" || value === "true" || value === "on" || value === "yes";
}
async function runClick(deps, input) {
  // 还原自官方 dist server.js:119493-119648（2026-11-18 left_click 折叠换代）：
  // 0.5.x 世代 runClick 靠 clickToolDef 闭包注入 button/clicks（double/triple/
  // right/middle 四个工具各焊死一组 profile）；0.6.5 折叠为入参
  // mouse_button/click_count，四个变体工具与 schema 一并退役。
  const args = input;
  const button = args.mouse_button ?? "left";
  const clicks = args.click_count ?? 1;
  let modifiers;
  try {
    modifiers = normalizePointerModifiers(args.modifiers ?? "", "click");
  } catch (error51) {
    return pointerActionError(error51, "click");
  }
  let target;
  try {
    target = bindPointerTarget(deps, args.target);
  } catch (error51) {
    return pointerResolveError(error51);
  }
  const strategy = args.strategy ?? "auto";
  const identityError = frameDispatchIdentityError(deps, args.app_ref, target);
  if (identityError) return identityError;
  let frameProvenance;
  try {
    frameProvenance = frameActionProvenance(deps, target);
  } catch (error51) {
    return pointerResolveError(error51);
  }
  const resolved = await resolveTargetForClick(deps, target, args.app_ref);
  if ("content" in resolved) return resolved;
  try {
    const relocationNote = resolved.relocation
      ? `Note: element index ${resolved.relocation.requested_index} had shifted; acted on the ${resolved.relocation.seen} you saw there, now at index ${resolved.relocation.actual_index} (matched by ${resolved.relocation.match_criteria}, ${resolved.relocation.confidence} confidence). Re-observe before using indices from the older tree. `
      : "";
    const parsedClickTarget = target;
    const actionAppRef = frameScopedAppRef(deps, args.app_ref ?? resolved.app_ref, target);
    const elementTarget = parsedClickTarget.type === "element";
    const expectedPid = await resolveExpectedPid(
      deps,
      actionAppRef,
      frameProvenance.length > 0 || elementTarget,
    );
    const elementStateId = void 0;
    const elementMutation = elementTarget
      ? toolSession(deps).beginMutation(
          actionAppRef,
          typeof elementStateId === "string" ? elementStateId : void 0,
        )
      : null;
    let result;
    let fellThroughActionUnavailable = false;
    const eventFirst = elementClickEventFirst();
    const semanticAxPress =
      resolved.native &&
      resolved.fingerprint &&
      button === "left" &&
      (clicks === 1 || (process.platform === "win32" && clicks === 2)) &&
      !modifiers &&
      strategy !== "event" &&
      !eventFirst;
    const eventFirstNote =
      eventFirst && elementTarget && button === "left" && clicks === 1 && !modifiers
        ? "[element_click_event_first] Skipped AXPress; dispatched a window-scoped event click at the element center. "
        : "";
    if (semanticAxPress) {
      const native = resolved.native;
      const mutation = elementMutation;
      try {
        const axResult = await callPointerAction(
          deps,
          "element_perform_action",
          { native, action: "AXPress", ...(clicks === 2 ? { click_count: 2 } : {}) },
          [target],
        );
        return postActionObserve(deps, {
          note:
            relocationNote +
            (axResult === null || axResult === void 0
              ? "Dispatched the click to the element."
              : toText2(stripDeliveryForModelText(axResult))) +
            " (element click dispatched through the accessibility path.)",
          app_ref: actionAppRef,
          return_state: args.return_state,
          stateConsistency: {
            mutation,
            dispatch: normalizeActionDispatchReceipt(axResult),
          },
        });
      } catch (e) {
        const dispatch = actionDispatchReceiptFromError(e);
        if (dispatch) {
          return postActionObserve(deps, {
            note: relocationNote + "AXPress may already have reached the target element.",
            app_ref: actionAppRef,
            return_state: args.return_state,
            stateConsistency: { mutation, dispatch },
          });
        }
        const code = e?.code;
        const details = e?.details;
        const actionProvenUnsent =
          details !== null &&
          typeof details === "object" &&
          !Array.isArray(details) &&
          details.action_sent === false;
        if (code !== "action_unavailable" || !actionProvenUnsent) throw e;
        if (strategy === "a11y") {
          throw e;
        }
        fellThroughActionUnavailable = true;
      }
    }
    const effStrategy =
      elementTarget && (button === "left" || clicks > 1 || fellThroughActionUnavailable)
        ? "event"
        : strategy;
    try {
      if (resolved.fingerprint && resolved.native) {
        result = await callPointerAction(
          deps,
          "click",
          {
            point: elementCenter(resolved.fingerprint.bounds),
            button,
            clicks,
            modifiers,
            // P2-3: forward strategy so the broker can honor strategy=event
            // (force raw CGEvent, skip the AX hit-test path).
            strategy: effStrategy,
            // BUG-1/2: an element target is already resolved to a known app, so
            // the broker's AX hit-test owner gate is redundant — and it mis-fires
            // (ax_error) for non-pressable elements (textarea) after a semantic
            // AXPress attempt. Drop it whenever we force a raw click.
            expected_pid: expectedPid,
            app_ref: verifiedPointerAppRef(actionAppRef, expectedPid),
            ...elementPointerProvenance(resolved),
            ...(frameProvenance.length > 0 ? { frame_provenance: frameProvenance } : {}),
            expected_window_id: (resolved as any).app_ref?.window_id,
            expected_bundle_id: (resolved as any).app_ref?.bundle_id,
          },
          [target],
        );
      } else {
        result = await callPointerAction(
          deps,
          "click",
          {
            point: resolved.point,
            button,
            clicks,
            modifiers,
            strategy: effStrategy,
            expected_pid: expectedPid,
            app_ref: verifiedPointerAppRef(actionAppRef, expectedPid),
            ...(frameProvenance.length > 0 ? { frame_provenance: frameProvenance } : {}),
            expected_window_id: (resolved as any).app_ref?.window_id,
            expected_bundle_id: (resolved as any).app_ref?.bundle_id,
          },
          [target],
        );
      }
    } catch (error51) {
      const dispatch = actionDispatchReceiptFromError(error51);
      if (!dispatch) throw error51;
      return postActionObserve(deps, {
        note:
          eventFirstNote +
          relocationNote +
          (elementMutation
            ? "Element click may already have reached the target window."
            : "Coordinate click may already have reached the target window."),
        app_ref: actionAppRef,
        // 两个分支派发的都是 broker 的 `click`（窗口定向指针），所以都吃 #45 那条：
        // 有的 toolkit 不读事件里的位置、按真实光标取位，"同一坐标再点一次"是徒劳的。
        effectKind: "coordinate_pointer",
        return_state: args.return_state,
        ...(elementMutation
          ? { stateConsistency: { mutation: elementMutation, dispatch } }
          : { dispatch }),
      });
    }
    return postActionObserve(deps, {
      // 坐标回落路径同样要披露：那个坐标就是从重取到的元素 bounds 算出来的。
      // 文本化前剥离 delivery（broker 元数据不进模型文本）。
      note: eventFirstNote + relocationNote + toText2(stripDeliveryForModelText(result)),
      app_ref: resolvedActionAppRef(result, actionAppRef),
      effectKind: "coordinate_pointer",
      return_state: args.return_state,
      ...(elementMutation
        ? {
            stateConsistency: {
              mutation: elementMutation,
              dispatch: normalizeActionDispatchReceipt(result),
            },
          }
        : { dispatch: normalizeActionDispatchReceipt(result) }),
    });
  } catch (e) {
    if (shouldPropagateToWrapper(e)) throw e;
    return toolError2(e instanceof Error ? e.message : String(e));
  }
}
function clickToolDef(opts) {
  return {
    name: opts.name,
    title: opts.title,
    description: opts.description,
    inputSchema: opts.schema,
    buildHandler: (deps) => async (input) => runClick(deps, input),
  };
}
var SKILL_REF = 'See SKILL.md "Choose the target".';
var leftClickTool = clickToolDef({
  name: "left_click",
  title: "Left Click",
  schema: leftClickSchema,
  description:
    `Left-click a target. Element target {"type":"element","index":4} is PREFERRED: an accessibility press that works on a BACKGROUND app (no focus steal). A coordinate target is still a11y-first under auto -- the server hit-tests and presses via accessibility when a pressable element is found; a raw click is the fallback only when no pressable element is hit, strategy="event", or a modifier is held. On macOS that fallback stays background/window-scoped. A coordinate is {"type":"coordinate","x","y"}; x/y are integer pixels in the latest returned raster, and CUA binds its frame internally. strategy: auto|a11y|event; modifiers are OS-specific (macOS cmd/shift/ctrl/alt; Linux ctrl/shift/alt/super; Windows ctrl/shift/alt/win -- use ctrl, not cmd, on Linux/Windows); return_state compact|full|none. For an element target, app_ref is the authoritative app/window scope; omit app_ref (a redundant top-level app_ref is validated and ignored for compatibility). A coordinate inherits its observed app/window scope from CUA's internal frame binding; top-level app_ref may only narrow it. Example: left_click(target={"type":"element","index":4}). ` +
    SKILL_REF,
});
// 还原自 0.6.5 切段 :42883-43014（R4.3，方案 specs/cua-gap-remediation-2026-11-09.md）：
// 0.5.14 面 scroll 无 a11y 派发；0.6.5 起 element target 在 strategy=auto/a11y 下先走
// broker 方法 element_scroll（Helper 侧 AX 滚动容器派发），仅当能力确认缺失
// （action_unavailable+action_sent=false 或 method_not_found）且 strategy 允许时回退
// raw scroll；raw 参数同步下推 strategy 与 element_provenance。R4.3 曾暂缓的
// postActionObserve dispatch/effectKind 增量已按官方 dist server.js:119782-119788
// 补齐（effectKind 前批已回；dispatch 收据本批 #19 补回，含 settle 记账依据）。
var scrollTool = {
  name: "scroll",
  title: "Scroll",
  description:
    'Scroll at a target. scroll_amount is clamped to 0..100. An element target scrolls through accessibility when available (Windows UIA Scroll pattern on the element\'s scroll container \u2014 background-safe, no focus move): amount maps to ~10% of the scroll range per unit (10 \u2248 full range, 100 = end), and a call already at the range end is a successful no-op \u2014 re-observe to confirm position. strategy=a11y requires an element target and fails closed when a11y scroll is unavailable; strategy=auto tries a11y first and falls back to the raw coordinate scroll only when a11y scroll is proven unavailable (the Windows raw route requires the target app frontmost); strategy=event is always raw. A coordinate target is always raw (macOS background/window-scoped; Linux/Windows foreground-gated). A coordinate is bound to the current raster inside CUA. Example: scroll(target={"type":"element","index":4}, scroll_direction="down", scroll_amount=10). ' +
    SKILL_REF,
  inputSchema: scrollSchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    const strategy = args.strategy ?? "auto";
    const { value: applied, requested } = clampScrollAmount(args.scroll_amount);
    if (applied < 1) {
      const requestedAmount = requested ?? args.scroll_amount;
      return textResult2(
        `Scrolled 0 (requested ${requestedAmount}, applied ${applied}; nothing to scroll). action_sent=false.`,
      );
    }
    let target;
    try {
      target = bindPointerTarget(deps, args.target);
    } catch (error51) {
      return pointerResolveError(error51);
    }
    const identityError = frameDispatchIdentityError(deps, args.app_ref, target);
    if (identityError) return identityError;
    const frameProvenance = frameActionProvenance(deps, target);
    let point;
    let targetAppRef;
    let targetIsElement = false;
    let targetNative;
    let elementProvenance = {};
    try {
      const resolved = resolveTarget(target, {
        session: toolSession(deps),
        appRef: args.app_ref,
      });
      if (!(resolved as any).point) {
        return toolError2(
          "target did not resolve to a screen point; use a coordinate target with on-screen bounds.",
        );
      }
      point = (resolved as any).point;
      targetAppRef = resolved.app_ref;
      targetIsElement = resolved.isElement;
      targetNative = (resolved as any).native ?? null;
      elementProvenance = elementPointerProvenance(resolved);
      if (strategy === "a11y" && !targetNative) {
        return toolError2(
          "strategy=a11y scroll requires an element target: accessibility scrolling actuates the element's scroll container (Windows UIA). A coordinate target is raw-only \u2014 use strategy=event, or target an element (e.g. a list item) to scroll its container.",
        );
      }
    } catch (e) {
      return pointerResolveError(e);
    }
    if (targetNative && strategy !== "event") {
      const native = targetNative;
      try {
        await callPointerAction(
          deps,
          "element_scroll",
          {
            native,
            direction: args.scroll_direction,
            amount: applied,
          },
          [target],
        );
        return postActionObserve(deps, {
          note:
            scrollNote(applied, requested) +
            " (scrolled via accessibility on the element's scroll container; re-observe to confirm position.)",
          app_ref: targetAppRef,
          return_state: args.return_state,
        });
      } catch (e) {
        const code = (e as any)?.code;
        const details = (e as any)?.details;
        const actionProvenUnsent =
          details !== null &&
          typeof details === "object" &&
          !Array.isArray(details) &&
          details.action_sent === false;
        const capabilityMiss =
          (code === "action_unavailable" && actionProvenUnsent) || code === "method_not_found";
        if (strategy === "a11y" || !capabilityMiss) {
          return pointerDispatchErrorResult(deps, e, {
            method: "element_scroll",
            note: "Scroll may already have reached the target container.",
            appRef: args.app_ref ?? targetAppRef,
            returnState: args.return_state ?? "none",
          });
        }
      }
    }
    try {
      const scopedAppRef = frameScopedAppRef(deps, args.app_ref ?? targetAppRef, target);
      const expectedPid = await resolveExpectedPid(
        deps,
        scopedAppRef,
        frameProvenance.length > 0 || targetIsElement,
      );
      const result = await callPointerAction(
        deps,
        "scroll",
        {
          point,
          direction: args.scroll_direction,
          amount: applied,
          // 漏传会把显式物理滚轮降成后台窗口消息，发送成功也可能没有滚动效果。
          strategy,
          ...elementProvenance,
          ...(frameProvenance.length > 0 ? { frame_provenance: frameProvenance } : {}),
          ...(expectedPid !== void 0
            ? {
                app_ref: verifiedPointerAppRef(scopedAppRef, expectedPid),
              }
            : {}),
        },
        [target],
      );
      return postActionObserve(deps, {
        note: scrollNote(applied, requested),
        // 官方 dist server.js:119784：合成滚轮是坐标指针族——有的 toolkit 按真实
        // 光标位置滚动，同参数重滚无效，unchanged 提示要带这条分流。
        effectKind: "coordinate_pointer",
        app_ref: resolvedActionAppRef(result, scopedAppRef),
        return_state: args.return_state,
        // 官方 dist server.js:119787：成功回执同样带 dispatch 收据（settle 记账
        // 依赖；此前还原稿漏了这行，滚动成功后 settle 链拿不到派发回执）。
        dispatch: normalizeActionDispatchReceipt(result),
      });
    } catch (e) {
      return pointerDispatchErrorResult(deps, e, {
        method: "scroll",
        note: "Scroll may already have reached the target window.",
        appRef: args.app_ref ?? targetAppRef,
        returnState: args.return_state ?? "none",
      });
    }
  },
};
var DRAG_NOTE = "Dragged.";
var leftClickDragTool = {
  name: "left_click_drag",
  title: "Left Click Drag",
  description:
    'Drag from one target to another (each an element or coordinate). ADVANCED/RAW: a drag has no accessibility equivalent, so both endpoints must be scoped to the same app. Per-OS delivery: macOS is background/window-scoped; Windows tries a background PostMessage tier first and escalates to the foreground (activating the window, then restoring the previous one) only for apps the tier cannot deliver to; Linux is foreground raw. modifiers (e.g. cmd/shift/opt/ctrl) are held for the whole drag and are OS-specific: macOS cmd/shift/ctrl/alt; Linux ctrl/shift/alt/super; Windows ctrl/shift/alt/win -- use ctrl, not cmd, on Linux/Windows. strategy=event skips the background tier and drags in the foreground (Windows/Linux). A coordinate endpoint is bound to the current raster inside CUA. return_state/app_ref as on left_click. Example: left_click_drag(from_target={"type":"element","index":2}, to={"type":"coordinate","x":40,"y":60}). ' +
    SKILL_REF,
  inputSchema: leftClickDragSchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    let dispatchAppRef = args.app_ref;
    try {
      const fromTarget = bindPointerTarget(deps, args.from_target);
      const toTarget = bindPointerTarget(deps, args.to);
      const identityError = frameDispatchIdentityError(deps, args.app_ref, fromTarget, toTarget);
      if (identityError) return identityError;
      const frameProvenance = frameActionProvenance(deps, fromTarget, toTarget);
      const modifiers = normalizePointerModifiers(args.modifiers ?? "", "drag");
      const start = resolveTarget(fromTarget, {
        session: toolSession(deps),
        appRef: args.app_ref,
      });
      const end = resolveTarget(toTarget, {
        session: toolSession(deps),
        appRef: args.app_ref,
      });
      if (!(start as any).point || !(end as any).point) {
        return toolError2("drag endpoints must resolve to on-screen points.");
      }
      const explicitPid = await resolveExpectedPid(
        deps,
        args.app_ref,
        (start as any).isElement && (end as any).isElement,
      );
      const startPid = await resolveExpectedPid(
        deps,
        start.app_ref,
        start.isElement || targetHasFrameAuthority(fromTarget),
      );
      const endPid = await resolveExpectedPid(
        deps,
        end.app_ref,
        end.isElement || targetHasFrameAuthority(toTarget),
      );
      const endpointPids = [startPid, endPid].filter((pid) => pid !== void 0);
      if (endpointPids.length > 1 && endpointPids.some((pid) => pid !== endpointPids[0])) {
        return toolError2(
          "drag endpoints resolve to different applications; both endpoints must belong to the same live pid. action_sent=false.",
        );
      }
      if (explicitPid !== void 0 && endpointPids.some((pid) => pid !== explicitPid)) {
        return toolError2(
          "drag app_ref does not match the application owning both endpoints. action_sent=false.",
        );
      }
      const expectedPid = explicitPid ?? endpointPids[0];
      const scopedAppRef = frameScopedAppRef(
        deps,
        args.app_ref ?? start.app_ref ?? end.app_ref,
        fromTarget,
        toTarget,
      );
      dispatchAppRef = scopedAppRef;
      const result = await callPointerAction(
        deps,
        "drag",
        {
          start: (start as any).point,
          end: (end as any).point,
          modifiers,
          // 显式 strategy 透传（2026-10-21）：event = 跳过 PostMessage 中间级
          // 直走前台链（激活 → SendInput 拖拽 → 条件式恢复），auto/缺省保持
          // 既有三级行为。schema 已补字段，此处不再吞掉。
          strategy: args.strategy ?? "auto",
          ...elementPointerProvenance(start, end),
          ...(frameProvenance.length > 0 ? { frame_provenance: frameProvenance } : {}),
          ...(expectedPid !== void 0
            ? { app_ref: verifiedPointerAppRef(scopedAppRef, expectedPid) }
            : {}),
        },
        [fromTarget, toTarget],
      );
      return postActionObserve(deps, {
        note: DRAG_NOTE,
        effectKind: "coordinate_pointer",
        app_ref: resolvedActionAppRef(result, scopedAppRef),
        return_state: args.return_state,
        dispatch: normalizeActionDispatchReceipt(result),
      });
    } catch (e) {
      return pointerDispatchErrorResult(deps, e, {
        method: "drag",
        note: "Drag may already have reached the target window.",
        appRef: dispatchAppRef,
        returnState: args.return_state ?? "none",
      });
    }
  },
};
var pointerTools = [
  // 2026-09 折叠（官方 dist server.js:119899-119907）：double/triple/right/middle
  // click 四个变体 ToolDef 随 left_click 折叠退役（mouse_button/click_count 参数化）；
  // mouse_move/left_mouse_down/left_mouse_up 三残留 ToolDef 亦随 0.6.5 世代退役
  // 删除（官方 pointerTools 仅 leftClick/scroll/leftClickDrag 三项，台账 45）。
  leftClickTool,
  scrollTool,
  leftClickDragTool,
];
var pointerToolsByName = new Map(pointerTools.map((t) => [t.name, t]));
async function closePipForEndedSession(_deps) {}
// releaseHeldPointer 及 cleanupStdioSession 对它的调用随 mouse_down/up 世代退役
// 一并删除（官方 dist server.js:119909-119916：会话清理只有 cancelHeldKeys +
// closePipForEndedSession + lifecycleCleanup，无指针回收腿——左键持有回收由
// stop_computer_control 链路的 broker cancel_input_holds 承担，见台账 45）。
async function cleanupStdioSession(deps, lifecycleCleanup) {
  try {
    await cancelHeldKeys(deps);
  } finally {
    await closePipForEndedSession(deps);
    await lifecycleCleanup?.();
  }
}
async function cancelHeldKeys(deps) {
  if (!deps) return false;
  const trackedKeys = deps.inputHolds?.activeKeys() ?? [];
  const activeKeys = trackedKeys.filter((key) => deps.inputHolds?.claimCancellation(key));
  const keys = trackedKeys.length > 0 ? activeKeys : [toolSessionKey(deps)];
  if (keys.length === 0) return true;
  const outcomes = await Promise.all(
    keys.map(async (sessionKey) => {
      try {
        await callBrokerControl(
          deps,
          "cancel_input_holds",
          { session_key: sessionKey },
          { kind: "action", timeoutMs: 2e3 },
        );
        return true;
      } catch {
        return false;
      }
    }),
  );
  return outcomes.some(Boolean);
}
function softError(message) {
  return { isError: true, content: [{ type: "text", text: message }] };
}
async function resolveCoordinateToNative(deps, target) {
  let parsed;
  try {
    parsed = parseTarget(target);
  } catch {
    return null;
  }
  if (parsed.type !== "coordinate") return null;
  let resolved;
  try {
    resolved = resolveTarget(target, { session: getDefaultSession() });
  } catch (e) {
    const message = e instanceof TargetResolveError ? e.message : String(e);
    return softError(`${message} action_sent=false.`);
  }
  const point = resolved.point;
  if (!point) {
    return softError(
      "coordinate target did not resolve to a screen point; call get_app_state and use its element or image coordinates. action_sent=false.",
    );
  }
  const reply = await deps.broker.call("element_at_point", {
    x: point.x,
    y: point.y,
  });
  if (!reply || typeof reply !== "object") {
    return softError(
      `no actionable element at (${point.x}, ${point.y}); the point is empty or not accessibility-exposed. Re-observe with get_app_state and target an element. action_sent=false.`,
    );
  }
  const native = reply.native;
  if (typeof native !== "string" || native.length === 0) {
    return softError(
      `the element at (${point.x}, ${point.y}) has no native accessibility token; it cannot be actuated semantically. Use a coordinate click (strategy=event) or re-observe with get_app_state. action_sent=false.`,
    );
  }
  const ownerPid = reply.owner_pid;
  const pid = typeof ownerPid === "number" ? ownerPid : void 0;
  if (pid === void 0) {
    return softError(
      `the element at (${point.x}, ${point.y}) did not report an owning pid; refusing to actuate without owner verification. action_sent=false.`,
    );
  }
  return { native, app_ref: { pid } };
}
// 还原自官方 dist server.js:119990-120003（2026-11-18 索引换代）：元素索引按
// app_ref 圈定的最新观察解析，所以解析器必须收到动作的 app_ref；options 仅
// 透传 allowRelocation（click/perform_action 等显式开启重取的动作）。
function resolveTargetOrSoftError(target, session, appRef2, options?: { allowRelocation?: boolean }) {
  try {
    return {
      resolved: resolveTarget(target, {
        session,
        appRef: appRef2,
        ...(options?.allowRelocation === true ? { allowRelocation: true } : {}),
      }),
    };
  } catch (e) {
    if (e instanceof TargetResolveError) {
      return softError(`${e.message} action_sent=false.`);
    }
    return softError(e instanceof Error ? e.message : String(e));
  }
}
function splitsUtf16SurrogatePair(text, offset) {
  if (offset <= 0 || offset >= text.length) return false;
  const before = text.charCodeAt(offset - 1);
  const after = text.charCodeAt(offset);
  return before >= 55296 && before <= 56319 && after >= 56320 && after <= 57343;
}
function textRangeSplitsUtf16SurrogatePair(text, range) {
  const [start, length] = range;
  return splitsUtf16SurrogatePair(text, start) || splitsUtf16SurrogatePair(text, start + length);
}
var CUA_REQUEST_ACCESS_STATUS_META_KEY = "zcode.cua/request-access-status-v1";
var cuaRequestAccessStatusSchema = z
  .object({
    schemaVersion: z.literal(1),
    platform: z.literal("darwin"),
    grantOwner: z.string().trim().min(1).max(512),
    accessibility: z.enum(["granted", "stale", "denied"]),
    screenRecording: z.enum(["granted", "denied", "unknown"]),
  })
  .strict();
function readCuaRequestAccessStatus(platform, report) {
  if (platform !== "darwin") return void 0;
  const parsed = cuaRequestAccessStatusSchema.safeParse({
    schemaVersion: 1,
    platform,
    grantOwner: report.grant_owner,
    accessibility: report.accessibility,
    screenRecording: report.screen_recording,
  });
  return parsed.success ? parsed.data : void 0;
}
function attachCuaRequestAccessStatusMeta(result, platform, report) {
  const status = readCuaRequestAccessStatus(platform, report);
  if (!status) return result;
  return {
    ...result,
    _meta: {
      ...result._meta,
      [CUA_REQUEST_ACCESS_STATUS_META_KEY]: status,
    },
  };
}
function explicitElementTarget(target) {
  const parsed = parseTarget(target);
  return parsed.type === "element" ? parsed : null;
}
// 还原自官方 dist server.js:120050-120062（2026-11-18 #17）：element_set_value
// 成功回执从 broker 结果的 delivery.readback 提取逐字段读回校验（五态 verify +
// idempotent/axEchoDemoted 两个布尔增补，仅在 true 时携带），喂给
// postActionObserve 的 readbackLine（readbackNoteLine 五态文案，118821-118836）。
function readbackFromBrokerResult(result) {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return void 0;
  }
  const delivery = (result as any).delivery;
  const readback = delivery?.readback;
  if (!readback || typeof readback.verify !== "string") return void 0;
  return {
    verify: readback.verify,
    ...(readback.idempotent === true ? { idempotent: true } : {}),
    ...(readback.axEchoDemoted === true ? { axEchoDemoted: true } : {}),
  };
}
// 还原自官方 dist server.js:120063-120067（2026-11-18 索引换代）：元素 target
// 不再携带 state_id，此取值点在 0.6.5 是恒 void 0 的桩——保留调用形参位置，
// beginMutation 由此退回「该 app 最新观察」语义，而非钉死某次快照。
function explicitElementStateId(target) {
  void explicitElementTarget;
  void target;
  return void 0;
}
function keyboardIdentityConstraints(appRef2) {
  if (!appRef2 || typeof appRef2 !== "object" || Array.isArray(appRef2)) return null;
  const record2 = appRef2;
  if (
    typeof record2.window_id !== "number" ||
    !Number.isSafeInteger(record2.window_id) ||
    record2.window_id === 0
  ) {
    return null;
  }
  const constrained = ["pid", "bundle_id", "name", "window_id"].filter((field) => {
    const value = record2[field];
    return (
      (field === "pid" && typeof value === "number" && Number.isSafeInteger(value) && value > 0) ||
      (field === "window_id" &&
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value !== 0) ||
      ((field === "bundle_id" || field === "name") &&
        typeof value === "string" &&
        value.trim().length > 0)
    );
  });
  return constrained.length > 1 ? record2 : null;
}
function processScopedKeyboardAppRef(appRef2) {
  return appRef2;
}
async function verifyCompoundKeyboardAppRef(deps, appRef2, method) {
  const expected = keyboardIdentityConstraints(appRef2);
  if (!expected) return;
  let captured;
  try {
    captured = await callBroker(
      deps,
      "capture_app",
      { app_ref: appRef2, include_screenshot: false },
      { kind: "read" },
    );
  } catch (error51) {
    if (isBrokerUnavailableException(error51)) throw error51;
    const details = brokerErrorDetails(error51);
    if (details?.reason === "surface_replaced") throw error51;
    const detail = error51 instanceof Error ? error51.message : String(error51);
    throw new Error(
      `${method}: compound app_ref could not be bound to one live application before keyboard dispatch (${detail}). action_sent=false.`,
    );
  }
  const app =
    captured && typeof captured === "object" && !Array.isArray(captured) ? captured.app : null;
  const live = app && typeof app === "object" && !Array.isArray(app) ? app : null;
  const window2 =
    captured && typeof captured === "object" && !Array.isArray(captured) ? captured.window : null;
  const liveWindow =
    window2 && typeof window2 === "object" && !Array.isArray(window2) ? window2 : null;
  const appMismatch =
    !live ||
    (typeof expected.pid === "number" && live.pid !== expected.pid) ||
    (typeof expected.bundle_id === "string" &&
      (typeof live.bundle_id !== "string" ||
        live.bundle_id.trim().toLowerCase() !== expected.bundle_id.trim().toLowerCase())) ||
    (typeof expected.name === "string" &&
      (typeof live.name !== "string" ||
        live.name.trim().toLowerCase() !== expected.name.trim().toLowerCase()));
  const windowMismatch =
    typeof expected.window_id === "number" &&
    (!liveWindow || liveWindow.window_id !== expected.window_id);
  if (!appMismatch && windowMismatch) {
    throw Object.assign(
      new Error(
        `${method}: surface_replaced; app_ref.window_id ${String(expected.window_id)} does not identify the current attached surface. Call get_app_state and use the new actual_window_id. action_sent=false.`,
      ),
      {
        details: {
          action_sent: false,
          reason: "surface_replaced",
          recovery:
            "Call get_app_state and use the new attached surface identity; do not reuse the old window_id.",
        },
      },
    );
  }
  if (appMismatch) {
    throw new Error(
      `${method}: pid, bundle_id, name, and window_id in app_ref must identify the same live application/window. Call list_apps/list_windows and reuse one row's identity fields. action_sent=false.`,
    );
  }
}
var SKILL_REF2 = 'See SKILL.md "Choose the target".';
function textBlock3(text) {
  return { type: "text", text };
}
function textResult3(text) {
  return { content: [textBlock3(text)] };
}
function brokerErrorDetails(error51) {
  const details = error51?.details;
  return details && typeof details === "object" ? details : void 0;
}
// 0.6.6 对齐（官方 3.19.1 引擎切段，0.6.5 切段 :43324-43332 → 0.6.6 同位）：同
// toolError2——structuredContent 以单行 JSON 文本块镜像进 content。签名保持本仓
// 还原形态（details 后的 _cause/_meta 为休眠占位）。
function toolError3(text, details?: unknown, _cause?: unknown, _meta?: unknown) {
  const structuredContent =
    details === void 0 ? void 0 : { ...stripDeliveryForModelText(details) };
  return structuredContent === void 0
    ? { isError: true, content: [textBlock3(text)] }
    : {
        isError: true,
        content: [textBlock3(text), textBlock3(JSON.stringify(structuredContent))],
        structuredContent,
      };
}
function keyboardDispatchErrorResult(deps, error51, options) {
  const dispatch = actionDispatchReceiptFromError(error51);
  if (!dispatch) return null;
  return postActionObserve(deps, {
    note: options.note,
    app_ref: options.appRef,
    return_state: options.returnState,
    dispatch,
  });
}
function appRefHasIdentity(appRef2) {
  if (appRef2 === null || appRef2 === void 0 || typeof appRef2 !== "object") {
    return false;
  }
  const r = appRef2;
  return (
    (typeof r.pid === "number" && r.pid > 0) ||
    (typeof r.bundle_id === "string" && r.bundle_id.trim() !== "") ||
    (typeof r.name === "string" && r.name.trim() !== "")
  );
}
function toText3(value) {
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}
function typedTextNote(text) {
  const codePoints = Array.from(text).length;
  const utf16Units = text.length;
  return codePoints === utf16Units
    ? `Typed ${codePoints} character(s).`
    : `Typed ${codePoints} Unicode code point(s) (${utf16Units} UTF-16 code unit(s)).`;
}
// 官方 dist server.js:120174-120189：typeViaAppOrFocus 第六参 elementNative——
// 元素回落键盘输入时把已解析的 native token 随 broker 参数透传（element_native），
// 让 Helper 把键入锚定到该元素所属窗口；仅 hasRef 时携带（焦点态无锚点）。
async function typeViaAppOrFocus(
  deps,
  text,
  returnState,
  appRef2,
  strategy,
  elementNative,
) {
  if (text.length === 0) {
    return textResult3("Typed 0 character(s). action_sent=false.");
  }
  const hasRef = appRef2 !== void 0 && appRef2 !== null;
  if (hasRef && !appRefHasIdentity(appRef2)) {
    return toolError3(
      'type was called with an app_ref that has no pid, bundle_id, or name, so it cannot be scoped to a target app. Either pass an element target (target={"type":"element",...}) or call get_app_state first to bind a pid, then type(app_ref={"pid":...}). action_sent=false.',
    );
  }
  const method = hasRef ? "type_text_to_app" : "type_text";
  const params = { text };
  if (hasRef) (params as any).app_ref = processScopedKeyboardAppRef(appRef2);
  if (strategy === "event") (params as any).strategy = strategy;
  // 官方 dist server.js:120189：element_native 仅在元素回落且有 app_ref 时透传。
  if (elementNative && hasRef) (params as any).element_native = elementNative;
  try {
    const result = await callBroker(deps, method, params, { kind: "action" });
    return postActionObserve(deps, {
      note: typedTextNote(text),
      app_ref: appRef2,
      return_state: returnState,
      // 官方 dist server.js:120196：键盘输入族——canvas/GTK/部分 web host 的 AX 树
      // 不反映已键入文本，unchanged 提示必须带"先核实落点再重发"的分流。
      effectKind: "keyboard_input",
      dispatch: normalizeActionDispatchReceipt(result),
      dispatchRecord:
        result && typeof result === "object" && !Array.isArray(result) ? result : null,
    });
  } catch (error51) {
    const result = keyboardDispatchErrorResult(deps, error51, {
      note: "Typing may already have reached the target app.",
      appRef: appRef2,
      returnState,
    });
    if (result) return result;
    throw error51;
  }
}
async function coordinateHitTestPreflight(deps, target, resolved) {
  if (resolved.native || resolved.kind !== "coordinate") {
    return { native: resolved.native, app_ref: resolved.app_ref, note: "", softError: void 0 };
  }
  const hit = await resolveCoordinateToNative(deps, target);
  if (hit === null) {
    return { native: resolved.native, app_ref: resolved.app_ref, note: "", softError: void 0 };
  }
  if ("content" in hit) return { softError: hit };
  return {
    native: hit.native,
    app_ref: hit.app_ref,
    note: " (element resolved from the coordinate via the accessibility hit-test)",
    softError: void 0,
  };
}
var typeTool = {
  name: "type",
  title: "Type",
  description:
    'Type text into an editable element, a target app, or the current focus.\n\nPrefer element targets: `target` is an element target ({"type":"element","index":4}); a coordinate target is accepted and first hit-tested through accessibility to the element owning that point (an empty or non-actuable point is refused with action_sent=false). With an editable element the default (strategy=auto/a11y) sets the field\'s value via accessibility -- no focus move, no global keystrokes -- so it works on a background/non-frontmost app and never steals focus; it REPLACES the field\'s contents (select_text first, or strategy=event, to insert). With `app_ref` and no element, this is app-scoped input: macOS posts to the target window through a synthetic-focus SkyLight session -- it works on a background app and never steals focus, but a web-content editor (Electron/Chromium) may not consume these keys: the dispatch succeeds while the field stays unchanged, so prefer setValue on the editable element, or re-read the value to confirm the text landed; app_ref.window_id is preserved and verified immediately before dispatch. On Linux (no pid-targeted keyboard) the app MUST be frontmost or the call is refused. On Windows the call brings the verified target app/window to the foreground first (skipped when already frontmost; nothing is sent if activation cannot be verified) -- this steals focus once; prefer an editable element target to type into a background app without focus changes. On macOS strategy=event requires the app and exact app_ref.window_id already frontmost and focused; it never activates implicitly. After Cmd+Shift+G, observe by pid/bundle without the old panel window_id, then type against the fresh attached_dialog actual_window_id. Without target/app_ref, a11y backends refuse because raw foreground text can hit the user\'s current-focus app; only non-a11y fallback backends use targetless current-focus typing.\nExample: type(text="hello", target={"type":"element","index":1}).\n' +
    SKILL_REF2,
  inputSchema: typeSchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    const hasTarget = args.target !== void 0 && args.target !== null;
    const hasAppRef = args.app_ref !== void 0 && args.app_ref !== null;
    // 还原自官方 dist server.js:120231-120241（2026-11-18 索引换代）：0.5.x 对
    // target+app_ref 共存做互斥硬拒；0.6.5 起元素索引按 app_ref 圈定的最新观察
    // 解析，两者共存恰好是 index-scope 语义（app_ref 说明索引属于哪个 app），
    // 只有「无 target 的纯 app 键盘输入」才需要 compound 校验。
    const appRefIsIndexScope = hasTarget && hasAppRef;
    try {
      if (hasAppRef && !appRefIsIndexScope) {
        await verifyCompoundKeyboardAppRef(deps, args.app_ref, "type");
      }
      if (hasTarget) {
        const r = resolveTargetOrSoftError(args.target, toolSession(deps), args.app_ref);
        if ("content" in r) return r;
        const hit = await coordinateHitTestPreflight(deps, args.target, r.resolved);
        if (hit.softError) return hit.softError;
        const hitNote = hit.note;
        const nativeToken = hit.native;
        const nativeAppRef = hit.native ? hit.app_ref : (r.resolved.app_ref ?? null);
        if (nativeToken && args.strategy !== "event") {
          const fingerprint = (r.resolved as any).fingerprint ?? null;
          const targetStateId = explicitElementStateId(args.target);
          const mutation = toolSession(deps).beginMutation(
            nativeAppRef,
            typeof targetStateId === "string" ? targetStateId : null,
          );
          if (fingerprint) {
            try {
              const result = await callBroker(
                deps,
                "element_set_value",
                { native: nativeToken, value: args.text },
                { kind: "action" },
              );
              return postActionObserve(deps, {
                note:
                  args.text.length === 0
                    ? "Cleared the target element value by typing an empty string."
                    : typedTextNote(args.text),
                app_ref: r.resolved.app_ref ?? null,
                return_state: args.return_state,
                // 官方 dist server.js:120267：set_value 读回校验随回执披露（五态）。
                ...(readbackFromBrokerResult(result)
                  ? { readback: readbackFromBrokerResult(result) }
                  : {}),
                stateConsistency: {
                  mutation,
                  dispatch: normalizeActionDispatchReceipt(result),
                },
              });
            } catch (error51) {
              const dispatch = actionDispatchReceiptFromError(error51);
              if (!dispatch) throw error51;
              return postActionObserve(deps, {
                note: "Type element value may already have reached the app.",
                app_ref: r.resolved.app_ref ?? null,
                return_state: args.return_state,
                stateConsistency: { mutation, dispatch },
              });
            }
          }
          try {
            const result = await callBroker(
              deps,
              "element_set_value",
              { native: nativeToken, value: args.text },
              { kind: "action" },
            );
            return postActionObserve(deps, {
              note:
                (args.text.length === 0
                  ? "Cleared the target element value by typing an empty string."
                  : typedTextNote(args.text)) + hitNote,
              app_ref: nativeAppRef,
              return_state: args.return_state,
              // 官方 dist server.js:120295：坐标命中元素分支同样披露读回校验。
              ...(readbackFromBrokerResult(result)
                ? { readback: readbackFromBrokerResult(result) }
                : {}),
              stateConsistency: {
                mutation,
                dispatch: normalizeActionDispatchReceipt(result),
              },
            });
          } catch (error51) {
            const dispatch = actionDispatchReceiptFromError(error51);
            if (!dispatch) throw error51;
            return postActionObserve(deps, {
              note: "Type element value may already have reached the app.",
              app_ref: nativeAppRef,
              return_state: args.return_state,
              stateConsistency: { mutation, dispatch },
            });
          }
        }
        // 官方 dist server.js:120309-120315：元素回落键盘链路把 nativeToken 作为
        // 第六参透传（element_native 锚定键入窗口）；无 target 的纯 app/焦点链路
        // （120316-120321）不带该参。
        return await typeViaAppOrFocus(
          deps,
          args.text,
          args.return_state,
          nativeAppRef,
          args.strategy,
          nativeToken,
        );
      }
      return await typeViaAppOrFocus(
        deps,
        args.text,
        args.return_state,
        args.app_ref ?? null,
        args.strategy,
        // 官方 dist server.js:120316-120321：无 target 的纯 app/焦点链路不带
        // element_native（无元素锚点），第六参保持 void 0。
        void 0,
      );
    } catch (e) {
      if (shouldPropagateToWrapper(e)) throw e;
      return toolError3(e instanceof Error ? e.message : String(e), brokerErrorDetails(e));
    }
  },
};
var setValueTool = {
  name: "set_value",
  title: "Set Value",
  description:
    `Set a settable element's value directly via accessibility (BACKGROUND-safe; no focus move, no keystrokes). target is an element target ({"type":"element","index":4}); a coordinate target is accepted and first hit-tested through accessibility to the element owning that point. Use this for sliders/steppers/controls that type refuses. For a document-backed text entry whose app must receive real edit notifications, strategy=event focuses that element and replaces its text through PID+bundle-verified keyboard input; non-text controls reject event strategy.
Example: set_value(target={"type":"element","index":0}, value="72").
` + SKILL_REF2,
  inputSchema: setValueSchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    const r = resolveTargetOrSoftError(args.target, toolSession(deps), args.app_ref);
    if ("content" in r) return r;
    const hit = await coordinateHitTestPreflight(deps, args.target, r.resolved);
    if (hit.softError) return hit.softError;
    const nativeToken = hit.native;
    const nativeAppRef = (hit.native ? hit.app_ref : r.resolved.app_ref) ?? null;
    const hitNote = hit.note;
    if (!nativeToken) {
      return toolError3(
        "target did not resolve to a native element token; pass an element target from get_app_state.",
      );
    }
    const observedFingerprint = (r.resolved as any).fingerprint ?? null;
    const targetStateId = explicitElementStateId(args.target);
    const mutation = toolSession(deps).beginMutation(
      nativeAppRef,
      typeof targetStateId === "string" ? targetStateId : null,
    );
    if (!observedFingerprint) {
      try {
        const result = await callBroker(
          deps,
          "element_set_value",
          { native: nativeToken, value: args.value, strategy: args.strategy },
          { kind: "action" },
        );
        return postActionObserve(deps, {
          note: `Set value request dispatched.${hitNote}`,
          app_ref: nativeAppRef,
          return_state: args.return_state,
          // 官方 dist server.js:120376：读回校验五态随成功回执披露。
          ...(readbackFromBrokerResult(result)
            ? { readback: readbackFromBrokerResult(result) }
            : {}),
          stateConsistency: {
            mutation,
            dispatch: normalizeActionDispatchReceipt(result),
          },
        });
      } catch (e) {
        const dispatch = actionDispatchReceiptFromError(e);
        if (dispatch) {
          return postActionObserve(deps, {
            note: "Set value request may already have reached the app.",
            app_ref: nativeAppRef,
            return_state: args.return_state,
            stateConsistency: { mutation, dispatch },
          });
        }
        if (shouldPropagateToWrapper(e)) throw e;
        return toolError3(e instanceof Error ? e.message : String(e));
      }
    }
    try {
      const result = await callBroker(
        deps,
        "element_set_value",
        {
          native: nativeToken,
          value: args.value,
          strategy: args.strategy,
        },
        { kind: "action" },
      );
      return postActionObserve(deps, {
        note: "Set value request dispatched.",
        app_ref: r.resolved.app_ref ?? null,
        return_state: args.return_state,
        // 官方 dist server.js:120411：fingerprint 分支同样披露读回校验。
        ...(readbackFromBrokerResult(result)
          ? { readback: readbackFromBrokerResult(result) }
          : {}),
        stateConsistency: {
          mutation,
          dispatch: normalizeActionDispatchReceipt(result),
        },
      });
    } catch (e) {
      const dispatch = actionDispatchReceiptFromError(e);
      if (dispatch) {
        return postActionObserve(deps, {
          note: "Set value request may already have reached the app.",
          app_ref: r.resolved.app_ref ?? null,
          return_state: args.return_state,
          stateConsistency: { mutation, dispatch },
        });
      }
      if (shouldPropagateToWrapper(e)) throw e;
      return toolError3(e instanceof Error ? e.message : String(e), brokerErrorDetails(e));
    }
  },
};
var selectTextTool = {
  name: "select_text",
  title: "Select Text",
  description:
    'Select a text range [start, length] in a text element, or place the caret. target must an element target ({"type":"element","index":4}); a coordinate target is accepted. Background-safe via accessibility. Omit text_range to place the caret.\nExample: select_text(target={"type":"element","index":1}, text_range=[0,3]).\n' +
    SKILL_REF2,
  inputSchema: selectTextSchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    let pendingMutation = null;
    let pendingAppRef = null;
    try {
      let textRangeParam = {};
      if (args.text_range !== void 0 && args.text_range !== null) {
        try {
          const validated = validateTextRange(args.text_range);
          if (validated !== null) textRangeParam = { text_range: validated };
        } catch (e) {
          if (e instanceof InvalidTextRangeError) {
            return toolError3(`${e.message}. action_sent=false.`);
          }
          throw e;
        }
      }
      const r = resolveTargetOrSoftError(args.target, toolSession(deps), args.app_ref);
      if ("content" in r) return r;
      const hit = await coordinateHitTestPreflight(deps, args.target, r.resolved);
      if (hit.softError) return hit.softError;
      const nativeToken = hit.native;
      const nativeAppRef = (hit.native ? hit.app_ref : r.resolved.app_ref) ?? null;
      const hitNote = hit.note;
      if (!nativeToken) {
        return toolError3(
          "target did not resolve to a native element token; pass an element target from get_app_state.",
        );
      }
      const observedFingerprint = (r.resolved as any).fingerprint ?? null;
      const selectTargetStateId = explicitElementStateId(args.target);
      const mutation = toolSession(deps).beginMutation(
        nativeAppRef,
        typeof selectTargetStateId === "string" ? selectTargetStateId : null,
      );
      pendingMutation = mutation;
      pendingAppRef = nativeAppRef;
      if (!observedFingerprint) {
        const result2 = await callBroker(
          deps,
          "element_select_text",
          { native: nativeToken, ...textRangeParam },
          { kind: "action" },
        );
        const selRange = (textRangeParam as any).text_range;
        const selIsCaret = !selRange || selRange[1] === 0;
        return postActionObserve(deps, {
          note:
            (selIsCaret
              ? `Caret placed at ${selRange ? selRange[0] : "current position"} (no text selected).`
              : `Text selected.`) + hitNote,
          app_ref: nativeAppRef,
          return_state: args.return_state,
          // 官方 dist server.js:120492：选中范围不在 observationFingerprint 里
          // （不收 selected_text_range/selected），粗粒度效果证据对它必然误报
          // unchanged。它自己有逐字段的读回校验。
          effectEvidenceApplies: false,
          stateConsistency: {
            mutation,
            dispatch: normalizeActionDispatchReceipt(result2),
          },
        });
      }
      const fingerprint = (r.resolved as any).fingerprint;
      const requestedRange = (textRangeParam as any).text_range;
      if (
        requestedRange &&
        typeof (r.resolved as any).observedValue === "string" &&
        textRangeSplitsUtf16SurrogatePair((r.resolved as any).observedValue, requestedRange)
      ) {
        const fresh = await captureFreshFingerprintMatch(deps, {
          appRef: r.resolved.app_ref,
          fingerprint,
        });
        if (
          typeof fresh?.value === "string" &&
          textRangeSplitsUtf16SurrogatePair(fresh.value, requestedRange)
        ) {
          return toolError3(
            "select_text refused: text_range boundary splits a UTF-16 surrogate pair; start and end must fall between complete Unicode characters. action_sent=false.",
          );
        }
      }
      const result = await callBroker(
        deps,
        "element_select_text",
        { native: nativeToken, ...textRangeParam },
        { kind: "action" },
      );
      const range = (textRangeParam as any).text_range;
      const isCaret = !range || range[1] === 0;
      const note = isCaret
        ? `Caret placed at ${range ? range[0] : "current position"} (no text selected).`
        : `Text selected.`;
      return postActionObserve(deps, {
        note,
        app_ref: r.resolved.app_ref ?? null,
        return_state: args.return_state,
        // 官方 dist server.js:120530：同上——选中范围不进指纹，效果证据必然误报。
        effectEvidenceApplies: false,
        stateConsistency: {
          mutation,
          dispatch: normalizeActionDispatchReceipt(result),
        },
      });
    } catch (e) {
      const dispatch = actionDispatchReceiptFromError(e);
      if (dispatch && pendingMutation) {
        return postActionObserve(deps, {
          note: "Text-selection request may already have reached the app.",
          app_ref: pendingAppRef,
          return_state: args.return_state,
          // 官方 dist server.js:120545：错误路径同样豁免效果证据。
          effectEvidenceApplies: false,
          stateConsistency: { mutation: pendingMutation, dispatch },
        });
      }
      if (shouldPropagateToWrapper(e)) throw e;
      return toolError3(e instanceof Error ? e.message : String(e), brokerErrorDetails(e));
    }
  },
};
// 还原自官方 dist server.js:120557-120648（2026-11-18 hold_key 折叠换代）：
// hold_key 工具退役，按住语义折叠为 key(hold_seconds=...)——负值拒绝、0 为 no-op、
// [0,30] clamp 与 broker 方法选择（hold_key / hold_key_to_app）逐字保留自旧工具。
async function runKeyHold(deps, input) {
  const args = input;
  // 官方 dist server.js:120559（#11）：chord 先归一成 canonical 再校验/下发——
  // 别名（cmd/⌘/meta/win/super…）在这里就变成 command，broker 收到的永远是白名单形态。
  args.text = normalizeKeyChordText(args.text);
  const unsupportedToken = findUnsupportedKeyToken(args.text);
  if (unsupportedToken) {
    return toolError3(
      `key text contains unsupported key token '${unsupportedToken}'. action_sent=false.`,
    );
  }
  const hasAppRef = args.app_ref !== void 0 && args.app_ref !== null;
  if (hasAppRef && !appRefHasIdentity(args.app_ref)) {
    return toolError3(
      'key(hold_seconds=...) was called with an app_ref that has no pid, bundle_id, or name, so it cannot be scoped to a target app. Call get_app_state first to bind a pid, then key(text=..., hold_seconds=..., app_ref={"pid":...}). action_sent=false.',
    );
  }
  const duration3 = args.hold_seconds;
  if (duration3 < 0) {
    return toolError3(
      `key hold_seconds must be non-negative (got ${duration3}). action_sent=false.`,
    );
  }
  if (duration3 === 0) {
    return textResult3(
      "No key event sent because key hold_seconds is 0 (no-op). action_sent=false.",
    );
  }
  try {
    if (hasAppRef) {
      await verifyCompoundKeyboardAppRef(deps, args.app_ref, "hold_key");
    }
    const result = boundDuration(duration3, "duration");
    const bounded = result.value;
    const method = hasAppRef ? "hold_key_to_app" : "hold_key";
    const hold = deps.inputHolds?.begin();
    const holdSessionKey = hold?.key ?? toolSessionKey(deps);
    const params = {
      text: args.text,
      duration: bounded,
      session_key: holdSessionKey,
    };
    if (hasAppRef) (params as any).app_ref = processScopedKeyboardAppRef(args.app_ref);
    if (args.strategy) (params as any).strategy = args.strategy;
    const cancelSignal = currentBrokerCancelSignal();
    const unsubscribe = (cancelSignal as any)?.onCancel?.(() => {
      if (deps.inputHolds && !deps.inputHolds.claimCancellation(holdSessionKey)) {
        return;
      }
      void callBrokerControl(
        deps,
        "cancel_input_holds",
        { session_key: holdSessionKey },
        { kind: "action", timeoutMs: 2e3 },
      ).catch(() => void 0);
    });
    try {
      try {
        await callBroker(deps, method, params, { kind: "action" });
      } catch (error51) {
        const detail = error51 instanceof Error ? error51.message : String(error51);
        const legacyCancelledHold =
          method === "hold_key_to_app" &&
          /hold_key_to_app: verified pid-scoped input(?: to \d+)? failed \(rejected\)/u.test(
            detail,
          );
        if (legacyCancelledHold && deps.inputHolds?.cancellationWasClaimed(holdSessionKey)) {
          throw new Error(
            `hold_key was cancelled while native input was in flight; events may have been sent and cancellation cleanup was requested. Native terminal detail: ${detail}`,
          );
        }
        throw error51;
      }
    } finally {
      unsubscribe?.();
      hold?.end();
    }
    const note =
      bounded !== duration3
        ? `Key held for ${bounded}s (requested ${duration3}, clamped to 0..30).`
        : `Key held for ${bounded}s.`;
    return postActionObserve(deps, {
      note,
      app_ref: args.app_ref,
      return_state: args.return_state,
      effectKind: "keyboard_input",
    });
  } catch (e) {
    const receiptResult = keyboardDispatchErrorResult(deps, e, {
      note: "Key hold may already have reached the target app.",
      appRef: args.app_ref,
      returnState: args.return_state,
    });
    if (receiptResult) return receiptResult;
    if (shouldPropagateToWrapper(e)) throw e;
    return toolError3(e instanceof Error ? e.message : String(e), brokerErrorDetails(e));
  }
}
var keyTool = {
  name: "key",
  title: "Key",
  description:
    'Press a non-text key or explicit chord (Return, Escape, Tab, cmd+a, arrows). Not for typing ordinary text -- use type(app_ref=..., text=...) for that. Negative repeat is refused, repeat=0 is a no-op, and positive values are clamped to 1..100. With `app_ref`, sends an app-scoped chord (macOS binds it to the verified CGWindowID through synthetic focus); on Linux (no pid-targeted keyboard) the app MUST be frontmost or the call is refused; on Windows the call brings the verified target app/window to the foreground first (skipped when already frontmost; nothing is sent if activation cannot be verified) -- this steals focus once -- prefer an element target / perform_action when the app must stay in the background. Without `app_ref` this is a FOREGROUND-ONLY raw fallback: a11y backends refuse it because a GLOBAL key would reach the user\'s frontmost app; only non-a11y fallback backends use targetless current-focus keys. Modifiers are OS-specific: macOS cmd/shift/ctrl/alt; Linux ctrl/shift/alt/super; Windows ctrl/shift/alt/win. Use ctrl (not cmd) for shortcuts on Linux/Windows.\nOn macOS strategy="event" requires an already-frontmost, freshly verified app_ref.window_id; it never activates implicitly. For file panels, after Cmd+Shift+G omit the old panel window_id once to discover and pin the focused attached_dialog. auto keeps the synthetic-focus background route. A focused submit button + Enter is auto-routed through the element action path, no strategy needed.\nExample: key(text="return", app_ref={"pid":1}).\n' +
    SKILL_REF2,
  inputSchema: keySchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    // 官方 dist server.js（keyTool buildHandler 开头）：hold_seconds 显式出现时
    // 整个调用走按住分流（runKeyHold），普通按压路径不动。
    if (args.hold_seconds !== void 0 && args.hold_seconds !== null) {
      return await runKeyHold(deps, input);
    }
    // 官方 dist server.js:120661（#11）：同 runKeyHold，先归一成 canonical 再校验。
    args.text = normalizeKeyChordText(args.text);
    const unsupportedToken = findUnsupportedKeyToken(args.text);
    if (unsupportedToken) {
      return toolError3(
        `key text contains unsupported key token '${unsupportedToken}'. action_sent=false.`,
      );
    }
    const hasAppRef = args.app_ref !== void 0 && args.app_ref !== null;
    if (hasAppRef && !appRefHasIdentity(args.app_ref)) {
      return toolError3(
        'key was called with an app_ref that has no pid, bundle_id, or name, so it cannot be scoped to a target app. Call get_app_state first to bind a pid, then key(text=..., app_ref={"pid":...}). action_sent=false.',
      );
    }
    const requested = args.repeat ?? 1;
    if (requested < 0) {
      return toolError3(`key repeat must be non-negative (got ${requested}). action_sent=false.`);
    }
    if (requested === 0) {
      return textResult3("No key event sent because key repeat is 0 (no-op). action_sent=false.");
    }
    try {
      if (hasAppRef) {
        await verifyCompoundKeyboardAppRef(deps, args.app_ref, "key");
      }
      const clamped = clampKeyRepeat(requested);
      const method = hasAppRef ? "press_key_to_app" : "press_key";
      const params = { text: args.text };
      if (hasAppRef) (params as any).app_ref = processScopedKeyboardAppRef(args.app_ref);
      if (args.strategy) (params as any).strategy = args.strategy;
      const note = clamped.clamped
        ? `Key pressed ${clamped.value} time(s) (requested ${requested}, clamped to 1..100).`
        : `Key pressed ${clamped.value} time(s).`;
      let dispatch;
      let dispatchRecord = null;
      for (let i = 0; i < clamped.value; i++) {
        const result = await callBroker(deps, method, params, { kind: "action" });
        dispatch = normalizeActionDispatchReceipt(result);
        dispatchRecord =
          result && typeof result === "object" && !Array.isArray(result) ? result : null;
      }
      return postActionObserve(deps, {
        note,
        app_ref: args.app_ref,
        return_state: args.return_state,
        // 官方 dist server.js:120706：key 工具同 type——键盘输入族的效果分流。
        effectKind: "keyboard_input",
        ...(dispatch ? { dispatch } : {}),
        dispatchRecord,
      });
    } catch (e) {
      const receiptResult = keyboardDispatchErrorResult(deps, e, {
        note: "Key press may already have reached the target app.",
        appRef: args.app_ref,
        returnState: args.return_state,
      });
      if (receiptResult) return receiptResult;
      if (shouldPropagateToWrapper(e)) throw e;
      return toolError3(e instanceof Error ? e.message : String(e), brokerErrorDetails(e));
    }
  },
};
// holdKeyTool（hold_key ToolDef）已按官方 0.6.5 形态退役（2026-11-19 P2-11，先例
// 台账 45）：官方切段 upstream/zcode-cua-0.6.5.index.js（45106 行）rg holdKeyTool
// 零命中，keyboardRuntimeTools 官方仅 8 项（切段 :44184-44197）；按住语义由
// key(hold_seconds=...) 折叠承担（runKeyHold，官方 dist server.js:120557-120648）。
// 登记：specs/cua-gap-remediation-2026-11-09.md R4.3 P2-11 注。
function resolveActionAlias(requested, allowed) {
  if (allowed.includes(requested)) return requested;
  const families = [
    ["press", "axpress", "invoke", "click"],
    ["show_menu", "showmenu", "axshowmenu", "menu"],
    ["pick", "axpick", "select", "selection"],
  ];
  const normalizedRequested = requested.trim().toLowerCase().replaceAll("-", "_");
  const family = families.find((names) => names.includes(normalizedRequested));
  if (!family) return requested;
  return (
    allowed.find((action) => family.includes(action.trim().toLowerCase().replaceAll("-", "_"))) ??
    requested
  );
}
var performActionTool = {
  name: "perform_action",
  title: "Perform Action",
  description:
    "Invoke a named accessibility action on an element. `action` must be one of that element's `actions` from the current state (server-validated). For ordinary buttons, activation is the element's listed Press/Invoke action; a scroll-to-visible action only scrolls an element into view and does not activate/click it. An open/activate action opens or launches the target (like a double-click) \u2014 it does NOT merely select it; to just select a list or table row, click it rather than opening it, since opening will launch the item.",
  inputSchema: performActionSchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    // 还原自官方 dist server.js:120747-120754（2026-11-18 复核接线）：
    // resolveTargetOrSoftError 收动作的 app_ref（索引按该 app 最新观察解析）。
    // perform_action 与 click 是同一形状：模型按索引指名元素。真机 5b3f266f 那次
    // 位移拦截里，模型要的 BIT 在新树的 [36] 上唯一可命中 —— 接上重取就省掉一次
    // 「拒绝 → 重新观察 → 重选索引」的往返。下面的 note 会把改道讲给模型。
    const r = resolveTargetOrSoftError(args.target, toolSession(deps), args.app_ref, {
      allowRelocation: true,
    });
    if ("content" in r) return r;
    const relocationNote = (r.resolved as any).relocation
      ? `Note: element index ${(r.resolved as any).relocation.requested_index} had shifted; acted on the ${(r.resolved as any).relocation.seen} you saw there, now at index ${(r.resolved as any).relocation.actual_index} (matched by ${(r.resolved as any).relocation.match_criteria}, ${(r.resolved as any).relocation.confidence} confidence). Re-observe before using indices from the older tree. `
      : "";
    const hit = await coordinateHitTestPreflight(deps, args.target, r.resolved);
    if (hit.softError) return hit.softError;
    const nativeToken = hit.native;
    const nativeAppRef = (hit.native ? hit.app_ref : r.resolved.app_ref) ?? null;
    const hitNote = hit.note;
    if (!nativeToken) {
      return toolError3(
        "target did not resolve to a native element token; pass an element target from get_app_state.",
      );
    }
    const observedFingerprint = (r.resolved as any).fingerprint ?? null;
    const performTargetStateId = explicitElementStateId(args.target);
    const mutation = toolSession(deps).beginMutation(
      nativeAppRef,
      typeof performTargetStateId === "string" ? performTargetStateId : null,
    );
    if (!observedFingerprint) {
      try {
        const result = await callBroker(
          deps,
          "element_perform_action",
          { native: nativeToken, action: args.action },
          { kind: "action" },
        );
        return postActionObserve(deps, {
          note: relocationNote + `Dispatched ${args.action}.` + hitNote,
          app_ref: nativeAppRef,
          return_state: args.return_state,
          stateConsistency: {
            mutation,
            dispatch: normalizeActionDispatchReceipt(result),
          },
        });
      } catch (e) {
        const dispatch = actionDispatchReceiptFromError(e);
        if (dispatch) {
          return postActionObserve(deps, {
            note: relocationNote + `Dispatch of ${args.action} may already have reached the app.`,
            app_ref: nativeAppRef,
            return_state: args.return_state,
            stateConsistency: { mutation, dispatch },
          });
        }
        if (shouldPropagateToWrapper(e)) throw e;
        return toolError3(e instanceof Error ? e.message : String(e));
      }
    }
    const tgt = explicitElementTarget(args.target);
    let action = args.action;
    if (tgt) {
      // 官方 dist server.js:120805：动作校验（enabled/actions 白名单）也按
      // app_ref 圈定的最新观察取元素，不再钉 state_id 快照。
      const el = observationForIndex(toolSession(deps), args.app_ref)?.elements[tgt.index];
      if (el && el.enabled === false) {
        return toolError3(
          `perform_action refused: element [${tgt.index}] is disabled (enabled=false). Disabled controls must not be activated. action_sent=false.`,
        );
      }
      if (el) action = resolveActionAlias(args.action, el.actions);
      if (el && !el.actions.includes(action)) {
        return toolError3(
          `perform_action refused: action ${JSON.stringify(args.action)} is not available on element [${tgt.index}]; allowed: ${JSON.stringify(el.actions)}. action_sent=false. Call get_app_state and pass one of the target element's \`actions\`.`,
        );
      }
    }
    try {
      const result = await callBroker(
        deps,
        "element_perform_action",
        { native: nativeToken, action },
        { kind: "action" },
      );
      return postActionObserve(deps, {
        note:
          relocationNote +
          `Dispatched ${action}.` +
          (action !== args.action ? ` (normalized from ${args.action})` : ""),
        app_ref: r.resolved.app_ref ?? null,
        return_state: args.return_state,
        stateConsistency: {
          mutation,
          dispatch: normalizeActionDispatchReceipt(result),
        },
      });
    } catch (e) {
      const dispatch = actionDispatchReceiptFromError(e);
      if (dispatch) {
        return postActionObserve(deps, {
          note: relocationNote + `Dispatch of ${action} may already have reached the app.`,
          app_ref: r.resolved.app_ref ?? null,
          return_state: args.return_state,
          stateConsistency: { mutation, dispatch },
        });
      }
      if (shouldPropagateToWrapper(e)) throw e;
      return toolError3(e instanceof Error ? e.message : String(e), brokerErrorDetails(e));
    }
  },
};
var requestAccessTool = {
  name: "request_access",
  title: "Request Access",
  description:
    "Report OS permission readiness and the current server action-policy mode.\n\nThis tool is permanently read-only: it probes OS permission records, the broker's declared capabilities, and live permission health without popping native permission dialogs or changing authorization. A live health probe may internally validate an already-granted capture path, but no image is returned.\n\nCapabilities are probes, not grants, and calling this tool cannot approve mutating or sensitive actions. Missing grants must be requested through the trusted ZCode host UI, outside the model-visible MCP surface.\n\nOn macOS this surfaces TCC grants; on Linux and Windows there are no TCC-style gates -- a healthy report means the broker + AX bus are reachable.",
  inputSchema: requestAccessSchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    try {
      const params = {};
      if (args.capabilities !== void 0 && args.capabilities !== null) {
        (params as any).capabilities = args.capabilities;
      }
      const brokerInfo = await callBroker(
        deps,
        "broker_info",
        {},
        {
          kind: "read",
        },
      );
      if (!brokerInfo || typeof brokerInfo !== "object" || Array.isArray(brokerInfo)) {
        throw new Error("request_access expected an object from broker_info");
      }
      const result =
        brokerInfo.platform === "darwin"
          ? await callBroker(deps, "permission_status", {}, { kind: "read" })
          : await callBroker(deps, "request_access", params, { kind: "read" });
      if (!result || typeof result !== "object" || Array.isArray(result)) {
        throw new Error("request_access expected an object permission report from the Helper");
      }
      const guardPayload = {
        ...result,
        requested_capabilities: args.capabilities ?? [],
        // A successful authenticated broker_info round trip is itself the
        // authoritative connectivity proof. Older Helpers omit `connected`
        // from broker_info, which made request_access report an indeterminate
        // broker and caused product-owner E2E reconciliation to fail despite
        // the live socket having just answered.
        broker: { ...brokerInfo, connected: true },
        side_effects: {
          permission_prompted: false,
          automation_warmup_attempted: false,
          screen_capture_attempted: false,
        },
        guard: toolKillSwitch(deps).status(),
      };
      return attachCuaRequestAccessStatusMeta(
        textResult3(toText3(guardPayload)),
        brokerInfo.platform,
        result,
      );
    } catch (e) {
      if (shouldPropagateToWrapper(e)) throw e;
      return toolError3(e instanceof Error ? e.message : String(e), brokerErrorDetails(e));
    }
  },
};
var stopComputerControlTool = {
  name: "stop_computer_control",
  title: "Stop Computer Control",
  description:
    "Stop computer control for this session: refuses all further actions and releases a left mouse button held by this session (or recovers an orphaned button no session owns \u2014 e.g. a drag interrupted mid-gesture). Enforced, not just cooperative.",
  inputSchema: stopComputerControlSchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    const killSwitch = toolKillSwitch(deps);
    killSwitch.stop(args.reason ?? null);
    // 官方 dist server.js:120913-120916：stop 链只做 cancelHeldKeys（broker 侧
    // cancel_input_holds 一并回收键盘按住与左键持有）；还原稿曾自研 recoverMouse
    // 腿与 released_left_mouse 回执字段（超集），随 mouse_down/up 工具世代退役
    // 删除，payload 恢复官方三键 stopped/reason/guard（台账 45）。
    try {
      await cancelHeldKeys(deps);
    } catch {}
    const guardStatus = killSwitch.status();
    const payload = {
      stopped: true,
      // Report the effective, latched reason. A repeated stop is intentionally
      // idempotent and must not claim that its ignored reason took effect.
      reason: guardStatus.stop_reason,
      guard: guardStatus,
    };
    return textResult3(JSON.stringify(payload));
  },
};
// waitTool/readClipboardTool/writeClipboardTool（wait/read_clipboard/write_clipboard
// 三 ToolDef）已按官方 0.6.5 形态退役（2026-11-19 P2-11，先例台账 45）：官方切段
// （45106 行）rg waitTool/readClipboardTool/writeClipboardTool 均零命中，
// keyboardRuntimeTools 官方仅 8 项（切段 :44184-44197）；剪贴板写入由 paste 的
// broker 原生原子方法承担（见下方 pasteTool）。登记：
// specs/cua-gap-remediation-2026-11-09.md R4.3 P2-11 注。
// 还原自 0.6.5 切段 :44138-44183（R4.3）：paste 走 broker 原生方法（Helper 内原子
// 「保存剪贴板 → 写入 → 发粘贴键 → 还原」），取代 host 侧 read/write_clipboard
// 四步拼装；rich format（md/html）仅在 provided-paste 路径可用，否则 Helper 拒绝。
// 修复还原错误：description 结尾与 SKILL_REF2 的分隔符，官方切片 :44141 为模板字面量
// 真实换行（`…1234}).` 后换行闭合再 ` + SKILL_REF2`），还原稿误写成空格，已按官方字节改回 \n。
var pasteTool = {
  name: "paste",
  title: "Paste",
  description:
    'Paste text into the target app through the system pasteboard, then restore the user\'s previous clipboard contents. Use it for rich text, or for a target set_value cannot set; for plain text into a settable element, set_value is the better path. A paste no app reads fails with a timeout rather than reporting success. format="md"/"html" declare rich pasteboard flavors where the provided-paste path exists; without it they are refused as unimplemented and "text" is the fallback. Example: paste(text="line one\nline two", app_ref={"pid":1234}).\n' +
    SKILL_REF2,
  inputSchema: pasteSchema,
  buildHandler: (deps) => async (input) => {
    const args = input;
    const hasAppRef = args.app_ref !== void 0 && args.app_ref !== null;
    if (hasAppRef && !appRefHasIdentity(args.app_ref)) {
      return toolError3(
        'paste was called with an app_ref that has no pid, bundle_id, or name, so it cannot be scoped to a target app. Call get_app_state first to bind a pid, then paste(text=..., app_ref={"pid":...}). action_sent=false.',
      );
    }
    try {
      if (hasAppRef) {
        await verifyCompoundKeyboardAppRef(deps, args.app_ref, "paste");
      }
      await callBroker(
        deps,
        "paste",
        { app_ref: args.app_ref, text: args.text, format: args.format },
        { kind: "action" },
      );
    } catch (error51) {
      const receipt = keyboardDispatchErrorResult(deps, error51, {
        note: "Paste may already have reached the target app.",
        appRef: args.app_ref,
        returnState: args.return_state,
      });
      if (receipt) return receipt;
      if (shouldPropagateToWrapper(error51)) throw error51;
      return toolError3(
        error51 instanceof Error ? error51.message : String(error51),
        brokerErrorDetails(error51),
      );
    }
    return postActionObserve(deps, {
      note: "Paste delivered: an app read the pasted text from the pasteboard. The paste shortcut cannot name a target field, so confirm the text landed in the field you meant. If it landed elsewhere, use set_value on a settable element instead.",
      app_ref: args.app_ref,
      return_state: args.return_state,
      effectKind: "keyboard_input",
    });
  },
};
// 还原自 0.6.5 切段 :44184-44197：官方 8 项，分区注释逐字对齐（KEYBOARD (4)/
// SEMANTIC (1)/PASTE (1)/RUNTIME (2)）。PASTE 为 0.6.5 十四工具面新增（R4.3）；
// hold_key/wait/read_clipboard/write_clipboard 四 ToolDef 已按官方零命中退役
// （2026-11-19 P2-11，先例台账 45，登记 specs/cua-gap-remediation-2026-11-09.md R4.3）。
var keyboardRuntimeTools = [
  // KEYBOARD (4)
  typeTool,
  setValueTool,
  selectTextTool,
  keyTool,
  // SEMANTIC (1)
  performActionTool,
  // PASTE (1)
  pasteTool,
  // RUNTIME (2)
  requestAccessTool,
  stopComputerControlTool,
];

// —— ActionSettler / withActionPolicy（还原自官方 ZCode.app 3.18.x dist
// glm/packages/node-repl-host/dist/mcp/server.js；此前还原稿只有 stdio 面的
// withKillSwitchPreflight（子集），官方 znrc runtime 与 stdio 面统一挂
// withActionPolicy（:121714 全 dist 唯一挂载点）——2026-11-18 按 dist 全文补齐）——

// 官方 dist:115598-115608：settle 常量与系统时钟。
var DEFAULT_POST_ACTION_MS = 300;
var DEFAULT_OBSERVATION_BASE_MS = 1e3;
var DEFAULT_OBSERVATION_CEILING_MS = 5e3;
var DEFAULT_STABILITY_POLL_MS = 250;
var systemSettlerClock: SettlerClock = {
  now: () => Date.now(),
  // 官方 dist:115597-115603：负延迟钳 0；timer.unref 保证 settle 睡眠不撑住
  // Node 事件循环（最长 5s ceiling 内进程可自然退出）。
  sleep: (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, Math.max(0, ms));
      timer.unref?.();
    }),
};

// 官方 dist:115624-115722：ActionSettler。动作成功后 defer（deadline 只推高不回退），
// 观察/下一动作前 wait；动作后观察 settleObservation 快路径 300ms（树一变即返回），
// 「树逐字节相同」才递增等待（1s 基线 ×250ms 起步指数翻倍，5s 上限）。
/** settle 目标桶：deadline 只推高不回退；pendingActionAt 记未被观察的动作时刻。 */
interface SettlerBucket {
  deadline: number;
  pendingActionAt: number | null;
  fingerprint: unknown;
}
interface SettlerClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}
var ActionSettler = class {
  buckets = new Map<string, SettlerBucket>();
  clock: SettlerClock;
  postActionMs: number;
  observationBaseMs: number;
  observationCeilingMs: number;
  stabilityPollMs: number;
  constructor(options: {
    clock?: SettlerClock;
    postActionMs?: number;
    observationBaseMs?: number;
    observationCeilingMs?: number;
    stabilityPollMs?: number;
  } = {}) {
    this.clock = options.clock ?? systemSettlerClock;
    this.postActionMs = options.postActionMs ?? DEFAULT_POST_ACTION_MS;
    this.observationBaseMs = options.observationBaseMs ?? DEFAULT_OBSERVATION_BASE_MS;
    this.observationCeilingMs = options.observationCeilingMs ?? DEFAULT_OBSERVATION_CEILING_MS;
    this.stabilityPollMs = options.stabilityPollMs ?? DEFAULT_STABILITY_POLL_MS;
  }
  defer(key) {
    const bucket = this.bucketFor(key);
    const now = this.clock.now();
    bucket.deadline = Math.max(bucket.deadline, now + this.postActionMs);
    bucket.pendingActionAt = now;
  }
  async wait(key) {
    const bucket = this.buckets.get(key);
    if (!bucket) return;
    await this.sleepUntil(bucket.deadline);
  }
  async settleObservation(key, steps) {
    await this.wait(key);
    const bucket = this.bucketFor(key);
    const actionAt = bucket.pendingActionAt;
    bucket.pendingActionAt = null;
    let value = await steps.capture();
    let fingerprint = steps.fingerprint(value);
    if (actionAt === null || fingerprint === null || fingerprint !== bucket.fingerprint) {
      if (fingerprint !== null) bucket.fingerprint = fingerprint;
      return value;
    }
    const ceiling = actionAt + this.observationCeilingMs;
    const baseDeadline = actionAt + this.observationBaseMs;
    let interval = this.stabilityPollMs;
    for (;;) {
      const now = this.clock.now();
      if (now >= ceiling) break;
      const target = Math.min(Math.max(baseDeadline, now + interval), ceiling);
      interval *= 2;
      const advanced = await this.sleepUntil(target);
      const next = await steps.capture();
      const nextFingerprint = steps.fingerprint(next);
      value = next;
      const agreed = nextFingerprint !== null && nextFingerprint === fingerprint;
      if (nextFingerprint !== null) fingerprint = nextFingerprint;
      if (agreed && this.clock.now() >= baseDeadline) break;
      if (!advanced) break;
    }
    if (fingerprint !== null) bucket.fingerprint = fingerprint;
    return value;
  }
  forget(key) {
    this.buckets.delete(key);
  }
  bucketFor(key: string): SettlerBucket {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { deadline: 0, pendingActionAt: null, fingerprint: null };
      this.buckets.set(key, bucket);
    }
    return bucket;
  }
  async sleepUntil(deadline) {
    let advanced = false;
    for (;;) {
      const now = this.clock.now();
      const remaining = deadline - now;
      if (remaining <= 0) return advanced;
      // 官方 dist:115710-115712：假时钟不前进（now 未变）时立即返回 false，
      // 供 settleObservation 的 !advanced 分支收敛——缺此守卫在注入非推进时钟
      // （测试假时钟）时死循环（2026-11-18 对齐审查定位）。
      await this.clock.sleep(remaining);
      if (this.clock.now() <= now) return advanced;
      advanced = true;
    }
  }
};

// 官方 dist:115609-115623：settle 目标键（bundle/pid/name 三形态，缺省 *）。
function settleTargetKey(appRef) {
  if (typeof appRef === "string" && appRef.trim()) return `bundle:${appRef.trim().toLowerCase()}`;
  if (!appRef || typeof appRef !== "object" || Array.isArray(appRef)) return "*";
  const ref = appRef;
  if (typeof ref.pid === "number" && Number.isInteger(ref.pid) && ref.pid > 0) {
    return `pid:${ref.pid}`;
  }
  if (typeof ref.bundle_id === "string" && ref.bundle_id.trim()) {
    return `bundle:${ref.bundle_id.trim().toLowerCase()}`;
  }
  if (typeof ref.name === "string" && ref.name.trim()) {
    return `name:${ref.name.trim().toLowerCase()}`;
  }
  return "*";
}

// 官方 dist:115722-115729：会话级 settler 回收表（无 deps.settler 时的 fallback）。
var settlersBySession = new WeakMap();
function settlerForSession(scope) {
  let settler = settlersBySession.get(scope);
  if (!settler) {
    settler = new ActionSettler();
    settlersBySession.set(scope, settler);
  }
  return settler;
}

// 官方 dist:116601-116603：deps.settler 缺省回落会话表。
function toolSettler(deps) {
  return deps.settler ?? settlerForSession(toolSession(deps));
}

// 官方 dist:117275-117282：入参里的 app_ref/app 提取与 settle 键派生 id。
function appRefFromInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const args = input;
  return args.app_ref ?? args.app ?? null;
}
function appIdFromAppRef(appRef) {
  const key = settleTargetKey(appRef);
  return key === "*" ? null : key;
}

// 官方 dist:121677-121680：已删工具的迁移指引（未知工具名时附给模型）。
var REMOVED_TOOL_GUIDANCE = Object.freeze({
  open_application:
    "It no longer exists on any platform: get_app_state binds an app and transparently launches it in the background when it is not running, so there is nothing to open first. Nothing in this surface fronts a window or takes the user's focus.",
});

export {
  AGENT_B64_BUDGET,
  APP_INSTRUCTIONS,
  AccessibilitySession,
  ActionSettler,
  ActionTier,
  REMOVED_TOOL_GUIDANCE,
  BLANK_CANDIDATE,
  CAPTURE_APP_TIMEOUT_MS,
  CUA_REQUEST_ACCESS_STATUS_META_KEY,
  DEFAULT_FRAME_TTL_MS,
  DEFAULT_MAX_FRAMES,
  DEFAULT_MAX_STATES,
  DEFAULT_MCP_SESSION_KEY,
  DRAG_NOTE,
  EMPTY_CAPTURE_GUIDANCE,
  FINITE_BOOL_MSG,
  FINITE_MSG,
  FINITE_STRING_MSG,
  FRAME_PIXEL_TRANSFORM_VERSION,
  FrameRegistry,
  FrameRegistryError,
  HEAL_MAX_DISPLACEMENT_PX,
  InputHoldRegistry,
  InvalidTextRangeError,
  JFIF_APP0,
  KEY_REPEAT_MAX,
  KEY_REPEAT_MIN,
  KillSwitch,
  MAX_EDGE,
  MAX_EMPTY_TREE_WARMUPS,
  MIN_QUALITY,
  NUM_INT_BOOL_MSG,
  NUM_INT_INT_MSG,
  NUM_INT_STRING_MSG,
  NegativeDurationError,
  OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY,
  PNG_SIG,
  POINTER_MODIFIER_ALIASES,
  PUBLIC_KEY_TOKENS,
  QUALITY_STEP,
  READ_ONLY_TOOLS,
  RESTRICTED_MODE_TIERS,
  SAFETY_CONTROL_TOOLS,
  SCROLL_AMOUNT_MAX,
  SCROLL_AMOUNT_MIN,
  SHRINK_FACTOR,
  SHRINK_MIN_EDGE,
  SKILL_REF,
  SKILL_REF2,
  TIER_TABLE,
  TargetResolveError,
  actionDispatchReceiptFromError,
  actionReceiptBlock,
  appRef,
  appRefFromState,
  appRefHasIdentity,
  appRefMatchesFrame,
  appRefNullable,
  applicationName,
  asBounds,
  asBounds2,
  asElements,
  asSnapshotMode,
  asRgbRawFromBuffer,
  asSurfaceKind,
  asSurfaceKind2,
  attachCuaRequestAccessStatusMeta,
  b64Len,
  bindFramePixelTarget,
  bindPointerTarget,
  boundDuration,
  boundsCenter,
  boundsNear,
  brokerErrorDetails,
  buildFromElement,
  bundleBranch,
  callPointerAction,
  cancelHeldKeys,
  captureFingerprint,
  captureFreshElements,
  captureFreshFingerprintMatch,
  clampKeyRepeat,
  clampScrollAmount,
  classifyTier,
  cleanupStdioSession,
  clickShape,
  clickToolDef,
  cloneAndFreeze,
  closePipForEndedSession,
  coercePixel,
  composeSourceCrop,
  compositeAlphaOntoWhite,
  computeAgentSize,
  coordinateHitTestPreflight,
  coordinateTargetJSONSchema,
  cuaRequestAccessStatusSchema,
  deepFreeze,
  defaultKillSwitch,
  defaultSession,
  displayActionTools,
  elementCenter,
  elementPriority,
  elementRow,
  elementTargetJSONSchema,
  encodeJpegFromSharp,
  encodeScreenshotFromPng,
  encodeScreenshotRaw,
  encodeUnderBudget,
  explicitElementStateId,
  explicitElementTarget,
  extractAppRefPid,
  findAppInstruction,
  findFingerprintMatch,
  findUnsupportedKeyToken,
  finiteFloat,
  flag,
  formatAppInstructions,
  formatAppStateTree,
  frameActionProvenance,
  frameBindingKind,
  frameDispatchIdentityError,
  frameScopedAppRef,
  freshSurfaceMatches,
  getAppStateSchema,
  getAppStateTool,
  getDefaultKillSwitch,
  getDefaultSession,
  imageBlock,
  imageRefBlock,
  imageWithRef,
  implicitFrameBindings,
  ingestCaptureAppResult,
  injectJfifApp0,
  isOfficialCuaImageRefText,
  issueCaptureFrame,
  keySchema,
  keyTool,
  keyboardDispatchErrorResult,
  keyboardIdentityConstraints,
  keyboardRuntimeTools,
  leftClickDragSchema,
  leftClickDragTool,
  leftClickSchema,
  leftClickTool,
  listAppsSchema,
  listAppsTool,
  listWindowsSchema,
  listWindowsTool,
  loadRgbaRawFromBuffer,
  loadSharp,
  mapAppStateResult,
  mapRawCaptureAppResult,
  mimeTypeFor,
  mutationScopeFrom,
  mutationScopeHasAppIdentity,
  nameBranch,
  norm,
  normalizeActionDispatchReceipt,
  normalizeCandidate,
  mouseButtonEnum,
  normalizeImageFormat,
  normalizePointerModifiers,
  normalizeTitle,
  normalizeValue,
  noteObservation,
  numInt,
  observationFingerprint,
  observationTools,
  observationToolsByName,
  parseAppFrameSurfaceSet,
  parseAppRef,
  publicAppState,
  parseTarget,
  pasteSchema,
  pasteTool,
  performActionSchema,
  performActionTool,
  pidBranch,
  pointerActionError,
  pointerDispatchErrorResult,
  pointerResolveError,
  pointerTools,
  pointerToolsByName,
  postActionObserve,
  present,
  probeScreenshotSize,
  processScopedKeyboardAppRef,
  projectFramePixelToPointer,
  readCuaRequestAccessStatus,
  renderInstructionBlock,
  requestAccessSchema,
  requestAccessTool,
  resizeLanczos,
  resolveActionAlias,
  observationForIndex,
  resolveCoordinate,
  resolveCoordinateFrame,
  resolveShiftedIndex,
  resolveCoordinateToNative,
  resolveElement,
  resolveExpectedPid,
  resolveFramePixelTarget,
  resolveTarget,
  resolveTargetForClick,
  resolveTargetOrSoftError,
  resolvedActionAppRef,
  returnStateEnum,
  rgbRawToSharp,
  appRefFromInput,
  appIdFromAppRef,
  currentAccessibilitySession,
  toolSettler,
  roundHalfToEven,
  runKeyHold,
  runClick,
  runWithSession,
  settleTargetKey,
  settlerForSession,
  sameApp,
  sameWindow,
  scrollDirectionEnum,
  scrollNote,
  scrollSchema,
  scrollTool,
  selectTextSchema,
  selectTextTool,
  sessionContext,
  setValueSchema,
  setValueTool,
  sharedAppProperties,
  sharpPromise,
  softError,
  splitsUtf16SurrogatePair,
  stateUnavailableBlock,
  stopComputerControlSchema,
  stopComputerControlTool,
  strategyEnum,
  stripDeliveryForModelText,
  stringifiedJsonArray,
  stripPngIcc,
  targetArg,
  targetArgJSONSchema,
  targetArgNullable,
  targetHasFrameAuthority,
  textBlock,
  textBlock2,
  textBlock3,
  textRangeSplitsUtf16SurrogatePair,
  textResult,
  textResult2,
  textResult3,
  toText,
  toText2,
  toText3,
  toolAnnotationsFor,
  toolError,
  toolError2,
  toolError3,
  toolKillSwitch,
  toolSession,
  toolSessionKey,
  truncate,
  typeSchema,
  typeTool,
  typeViaAppOrFocus,
  typedTextNote,
  unsentPointerIdentityError,
  unwrapStringifiedObject,
  validateTextRange,
  verifiedPointerAppRef,
  verifyCompoundKeyboardAppRef,
  visibleElementCenter,
  withOfficialFrameIntegrity,
};
