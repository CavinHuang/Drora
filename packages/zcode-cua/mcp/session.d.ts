import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
declare var KillSwitch: {
    new (): {
        stopped: boolean;
        stopReason: any;
        /** Latch the kill-switch. Idempotent — calling twice keeps the first
         * reason (Python: `stopped=True` assignment + `stop_reason` overwrite,
         * but we keep the original reason to preserve audit order). */
        stop(reason: any): void;
        /**
         * Tool-entry preflight. Throws {@link ControlStopped} after `stop()` has
         * fired. Call before any backend read or target revalidation so the
         * kill-switch fails hard before touching the machine (Python:
         * `state.guard.ensure_running()` at the top of every tool body).
         */
        ensureRunning(): void;
        isStopped(): boolean;
        status(): {
            stopped: boolean;
            stop_reason: any;
        };
        /** Test hook — reset to the un-stopped state. */
        resetForTest(): void;
    };
};
declare var defaultKillSwitch: any;
declare function getDefaultKillSwitch(): any;
declare var InputHoldRegistry: {
    new (sessionKey: any): {
        nextId: number;
        active: Set<unknown>;
        cancellationClaimed: Set<unknown>;
        begin(): {
            key: string;
            end: () => void;
        };
        activeKeys(): unknown[];
        claimCancellation(key: any): boolean;
        cancellationWasClaimed(key: any): boolean;
    };
};
declare var FRAME_PIXEL_TRANSFORM_VERSION: string;
declare var FrameRegistryError: {
    new (reason: any, message: any, frame_id?: any): {
        reason: any;
        frame_id: any;
        name: string;
        message: string;
        stack?: string;
        cause?: unknown;
    };
    captureStackTrace(targetObject: object, constructorOpt?: Function): void;
    prepareStackTrace(err: Error, stackTraces: NodeJS.CallSite[]): any;
    stackTraceLimit: number;
};
declare function cloneAndFreeze(value: any): any;
declare function deepFreeze(value: any): any;
declare var FrameRegistry: {
    new (options: any): {
        session_id: any;
        maxFrames: any;
        maxTombstones: any;
        now: any;
        frames: Map<any, any>;
        latestActionableFrameId: any;
        tombstones: Map<any, any>;
        register(input: any): any;
        resolve(frame_id: any): any;
        /**
         * Resolve model-supplied pixel authority. Retained descriptors remain
         * actionable until TTL/LRU/actionability checks fail them closed.
         */
        resolveForAction(frame_id: any): any;
        /**
         * Bind model-visible pixels to this transport's current raster authority.
         *
         * frame_id 是 transport 内部权限，默认坐标动作不要求模型转抄。这里仍复用
         * resolveForAction 的 TTL/actionability 检查；没有权威帧时 fail-closed。
         */
        resolveLatestForAction(): any;
        get(frame_id: any): any;
        tombstoneReason(frame_id: any): any;
        clear(): void;
        evictOverflow(): void;
        rememberTombstone(frame_id: any, reason: any): void;
        recoveryMessage(frame_id: any, reason: any): string;
    };
};
declare var DEFAULT_MAX_STATES: number;
declare var DEFAULT_MAX_FRAMES: number;
declare var DEFAULT_FRAME_TTL_MS: number;
declare var MAX_EMPTY_TREE_WARMUPS: number;
declare var AccessibilitySession: {
    new (maxStates?: number): {
        windowsOperationGeneration: number;
        windowsOperationPending: any;
        windowsOperationAssociations: any[];
        /** Insertion-ordered map — `Map` iteration is insertion order, so the
         * first entry is the least-recently-used. Re-touching on `get` moves an
         * entry to the end (most-recently-used). */
        entries: Map<any, any>;
        maxStates: any;
        counter: number;
        frameRegistry: any;
        frameSessionId: any;
        issuedFrameIds: Set<unknown>;
        frameGeneration: number;
        /** Stable native display id selected by this MCP transport. */
        /** Consecutive observation state is transport-scoped just like state ids
         * and visual frames. One HTTP client must not nudge another client to act. */
        lastObservationKey: any;
        observationRepeatCount: number;
        /** App/window identities that already received the one-shot empty AX-tree warmup. */
        emptyTreeWarmups: Set<unknown>;
        /** 模型可见树台账（官方 dist:116425-116490，2026-11-18 元素位移防护）：
         * 只在树真的跨越到模型时记录（publicAppState 处），供 resolveElement 把
         * 「模型看到的第 N 项」与当前树同位置对照。LRU 上限 MAX_MODEL_VISIBLE_TREES。 */
        modelVisibleTrees: Map<any, any>;
        /**
         * app/窗口 → 「上一次以 return_state=none 派发的动作，其动作前观察的指纹」。
         * 由下一次观察取出比较，见 recordPendingEffectBaseline（官方 dist:116244-116246）。
         */
        pendingEffectBaselines: Map<any, any>;
        windowsOperationContext(params: any, mutation: any): {
            associations: any[];
            operation_surface_ids: any[];
            pending?: any;
            independent_root?: boolean;
            presentation_independent_root?: boolean;
            presentation_window_id?: any;
            session_id: any;
            session_generation: number;
            root_window_id: any;
        };
        acceptWindowsOperationResult(context: any, result: any): void;
        issueFrame(input: any): any;
        /** Next monotonic state_id `s-N`, matching Python's `f"s-{self._counter}"`. */
        nextStateId(): string;
        /** Cache a freshly observed state. Re-inserting an existing state_id
         * refreshes its LRU position (mirrors `_states[state_id] = state` followed
         * by the move_to_end in Python's per-app LRU). Evicts the oldest entry
         * when over capacity. */
        remember(state: any): void;
        /** Look up a cached state. Returns null if unknown/evicted (mirrors
         * Python's `StateError` path — callers surface that as a soft MCP error
         * so the model re-runs `get_app_state`). Touches the entry to refresh its
         * LRU position on hit. */
        get(state_id: any): any;
        has(state_id: any): boolean;
        /** 在原生调用前冻结基线，不改变任何可执行状态。 */
        beginMutation(appRef2: any, preStateId: any): {
            scope: {
                pid: any;
                bundle_id: any;
                name: any;
                window_id: any;
            };
            preActionState: any;
        };
        requiresRefresh(appRef2: any): boolean;
        /** 会话里最近一次观察（不限 app）。元素索引在调用方完全没给 app_ref 时退到这里。
         * 还原自官方 dist server.js:116359-116365（observationForIndex 的 fallback）。 */
        latestState(): any;
        /**
         * The most-recently-used state_id (last key — `Map` iteration is touch
         * order, so the last key is MRU), or null when no state is cached. Used to
         * tell the model which state_id to reuse for a delta/no_change response,
         * which does not ingest a fresh tree and therefore does not assign a new
         * session id. Never surface the broker's own snapshot counter id — the
         * resolver only knows session-assigned ids.
         */
        lastStateId(): any;
        /**
         * Return the newest cached state that belongs to the observed app/window.
         * Incremental broker replies carry no element tree, so their frontend
         * state_id may only reuse a baseline with the same ownership boundary.
         */
        lastStateIdFor(app: any, window2: any, options?: any): any;
        /**
         * Return the newest cached pre-action state matching an app_ref. Action
         * verification uses this immutable observation as its baseline; the broker
         * may successfully accept an input event while the target UI ignores it.
         */
        latestStateForAppRef(appRef2: any, options?: any): any;
        /** Record a fingerprint and return its consecutive count in this session. */
        noteObservation(key: any): number;
        /** Reset only the repeat-observation streak (test/diagnostic helper). */
        resetObservationFingerprint(): void;
        /**
         * 记下这棵树的元素身份——**只在树真的跨越到模型时调用**（observation.ts 的
         * publicAppState 处），否则台账会把模型没看过的树当成看过的，校验反而失真。
         * 还原自官方 dist server.js:116425-116443（2026-11-18 元素位移防护）。
         */
        recordModelVisibleTree(state: any): void;
        /** 模型上次在这个 app/窗口 的第 index 项看到的**完整指纹**（重取判据）。
         * 还原自官方 dist server.js:116444-116447。 */
        modelVisibleFingerprintAt(state: any, index: any): any;
        /** 模型上次在该位置看到的**原样**标题（仅用于面向模型的文案）。
         * 还原自官方 dist server.js:116448-116451。 */
        modelVisibleDisplayTitleAt(state: any, index: any): any;
        /**
         * 模型看到的那棵树里，该身份出现过几次。
         *
         * 用途是「重取无从开始」那一档：判据在**原始树**里就已经不唯一时，重取无从开始，
         * 应该直接告诉模型
         * 「你选的这个锚点从一开始就不唯一」，而不是先去当前树里捞一把再报歧义。
         * 真机地图树实测：可按元素里有 20% 落在重复身份组，所以这一档不是理论情况。
         * 还原自官方 dist server.js:116452-116464。
         */
        modelVisibleIdentityCount(state: any, identity: any): number;
        /**
         * 模型上次在这个 app/窗口 看到的第 index 项是什么身份。undefined = 无从对照
         * （没记录过，或该位置当时不存在），此时调用方**不得**据此拒绝：证明不了就别拦。
         * 还原自官方 dist server.js:116465-116470。
         */
        modelVisibleIdentityAt(state: any, index: any): string;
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
        recordPendingEffectBaseline(state: any, fingerprint: any, kind: any): void;
        /**
         * 取出并清除该 app/窗口 待判定的动作前指纹。一次性：判过就不再重复提醒，
         * 否则同一次没生效的动作会在后续每一次观察里反复出现。
         * 还原自官方 dist server.js:116497-116503。
         */
        takePendingEffectBaseline(state: any): any;
        /**
         * Claim the one allowed empty-tree warmup for this app/window in this
         * transport session. Stable canvas/video windows may legitimately expose
         * no AX nodes, so repeated observations must not pay another capture.
         */
        claimEmptyTreeWarmup(app: any, window2: any): boolean;
        /** Test hook — drop every cached state and reset the counter. */
        clear(): void;
        /** Current cache size (test/diagnostic helper). */
        get size(): number;
    };
};
declare function mutationScopeFrom(appRef2: any, fallback: any): {
    pid: any;
    bundle_id: any;
    name: any;
    window_id: any;
};
declare function mutationScopeHasAppIdentity(scope: any): boolean;
declare function sameApp(cached2: any, observed: any): boolean;
declare function sameWindow(cached2: any, observed: any): any;
declare var defaultSession: any;
declare var sessionContext: AsyncLocalStorage<unknown>;
declare function currentAccessibilitySession(): unknown;
declare function getDefaultSession(): any;
declare function runWithSession(session: any, callback: any): unknown;
declare var ActionTier: {
    READ_ONLY: string;
    T1_INPUT: string;
    SAFETY_CONTROL: string;
};
declare var READ_ONLY_TOOLS: Set<string>;
declare var SAFETY_CONTROL_TOOLS: Set<string>;
declare var TIER_TABLE: Readonly<{
    list_apps: string;
    list_windows: string;
    get_app_state: string;
    left_click: string;
    scroll: string;
    left_click_drag: string;
    type: string;
    set_value: string;
    select_text: string;
    key: string;
    perform_action: string;
    paste: string;
    request_access: string;
    stop_computer_control: string;
}>;
declare function classifyTier(name: any): string;
declare var RESTRICTED_MODE_TIERS: Set<string>;
declare function toolAnnotationsFor(name: any): {
    readOnlyHint: boolean;
    destructiveHint: boolean;
};
declare var DEFAULT_MCP_SESSION_KEY: string;
declare function toolSession(deps: any): any;
declare function toolSessionKey(deps: any): any;
declare function toolKillSwitch(deps: any): any;
declare var sharpPromise: any;
declare function loadSharp(): any;
declare function asSurfaceKind(value: any): any;
declare function parseAppFrameSurfaceSet(value: any): {
    presentation_window_id: any;
    before_fingerprint: any;
    after_fingerprint: any;
    order: string;
    surfaces: any;
};
declare function asBounds(value: any, where: any): number[];
declare function asElements(raw: any): any;
declare function asSurfaceKind2(value: any): any;
declare function probeScreenshotSize(screenshot: any): Promise<{
    width: any;
    height: any;
}>;
declare function issueCaptureFrame(raw: any, app: any, window2: any, session: any): Promise<{
    imageRef: any;
    nonActionableReason: string;
}>;
declare function ingestCaptureAppResult(raw: any, options: any): Promise<{
    screenshot_composition?: any;
    decorative_summaries?: {
        label: any;
        count: any;
        representative_window_id: any;
    }[];
    independent_candidates?: {
        window_id: any;
        pid: any;
        class_name: any;
        title: any;
        bounds: any[];
        layer: any;
        attribution_failure: any;
    }[];
    frame_surfaces?: any[];
    state_id: any;
    app: {
        bundle_id: any;
        pid: any;
        name: any;
        window_id: any;
        aumid: any;
        executable_path: any;
        icon_png: any;
    };
    window: {
        title: any;
        bounds: number[];
        window_id: any;
        window_id_fallback: true;
        empty_capture_reason: any;
        note: any;
        actual_window_id: any;
        presentation_window_id: any;
        surface_kind: any;
        surface_lifecycle: any;
        actual_owner_pid?: any;
        actual_owner_bundle_id?: any;
        presentation_independent_root?: boolean;
        independent_root?: boolean;
        modal_blocker?: any;
    };
    elements: any;
    has_image: boolean;
    image_size: {
        width: any;
        height: any;
    };
    screenshot_blank: true;
}>;
declare var EMPTY_CAPTURE_GUIDANCE: {
    "cg-only-no-ax-window": string;
    "ax-window-empty-tree": string;
};
declare function flag(value: any, label: any): any;
declare function elementRow(index: any, el: any): string;
declare function truncate(text: any, max: any): any;
declare function formatAppStateTree(state: any): string;
declare function elementPriority(el: any, windowBounds: any): number;
declare function projectFramePixelToPointer(frame: any, pixel: any): {
    x: any;
    y: any;
};
declare var implicitFrameBindings: WeakSet<WeakKey>;
declare function frameBindingKind(target: any): "implicit" | "explicit";
declare function bindFramePixelTarget(target: any, context: any): {
    type: string;
    frame_id: any;
    x: any;
    y: any;
};
declare function resolveFramePixelTarget(target: any, context: any): {
    frame_id: any;
    point: {
        x: any;
        y: any;
    };
};
declare function unwrapStringifiedObject(value: any): any;
declare function present(value: any, key: any, obj: any): boolean;
declare function parseAppRef(value: any): {};
declare var appRef: z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>;
declare var appRefNullable: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
declare var elementTargetJSONSchema: {
    type: string;
    required: string[];
    description: string;
    properties: {
        type: {
            const: string;
        };
        index: {
            type: string;
            minimum: number;
            description: string;
        };
    };
    additionalProperties: boolean;
};
declare var coordinateTargetJSONSchema: {
    type: string;
    required: string[];
    description: string;
    properties: {
        type: {
            const: string;
        };
        frame_id: {
            type: string;
            minLength: number;
            description: string;
        };
        x: {
            type: string;
            minimum: number;
        };
        y: {
            type: string;
            minimum: number;
        };
    };
    additionalProperties: boolean;
};
declare var targetArgJSONSchema: {
    description: string;
    anyOf: ({
        type: string;
        required: string[];
        description: string;
        properties: {
            type: {
                const: string;
            };
            index: {
                type: string;
                minimum: number;
                description: string;
            };
        };
        additionalProperties: boolean;
    } | {
        type: string;
        required: string[];
        description: string;
        properties: {
            type: {
                const: string;
            };
            frame_id: {
                type: string;
                minLength: number;
                description: string;
            };
            x: {
                type: string;
                minimum: number;
            };
            y: {
                type: string;
                minimum: number;
            };
        };
        additionalProperties: boolean;
    })[];
};
declare function coercePixel(value: any, name: any): number;
declare function parseTarget(value: any): {
    type: string;
    index: number;
} | {
    x: number;
    y: number;
    frame_id?: any;
    type: string;
    index?: undefined;
};
declare var targetArg: z.ZodUnknown;
declare var targetArgNullable: z.ZodOptional<z.ZodUnknown>;
declare function boundsCenter(bounds: any): {
    x: any;
    y: any;
};
declare function normalizeTitle(title: any): any;
declare function normalizeValue(value: any): string;
declare var HEAL_MAX_DISPLACEMENT_PX: number;
declare function boundsNear(a: any, b: any, maxPx?: number): boolean;
declare function captureFingerprint(element: any, bundleId: any, surface: any): {
    role: any;
    title: any;
    value: string;
    bounds: any;
    editable: any;
    bundle_id: string;
    actual_window_id: any;
    presentation_window_id: any;
};
declare function findFingerprintMatch(stored: any, candidates: any, options?: any): {
    reason: string;
    match_criteria: string;
    confidence: string;
    value_matched: boolean;
    native: any;
    bounds: any;
    value: any;
};
declare function captureFreshElements(deps: any, appRef2: any): Promise<{
    elements: {
        role: any;
        kind: any;
        title: any;
        value: any;
        bounds: number[];
        enabled: any;
        editable: any;
        actions: any;
        focused: any;
        pressable: any;
        has_menu: any;
        native: any;
        owner_pid: any;
    }[];
    actual_window_id: any;
    presentation_window_id: any;
}>;
declare function freshSurfaceMatches(stored: any, fresh: any): boolean;
declare function captureFreshFingerprintMatch(deps: any, ctx: any): Promise<{
    reason: string;
    match_criteria: string;
    confidence: string;
    value_matched: boolean;
    native: any;
    bounds: any;
    value: any;
}>;
declare function normalizeCandidate(entry: any): {
    role: any;
    kind: any;
    title: any;
    value: any;
    bounds: number[];
    enabled: any;
    editable: any;
    actions: any;
    focused: any;
    pressable: any;
    has_menu: any;
    native: any;
    owner_pid: any;
};
declare var BLANK_CANDIDATE: {
    role: string;
    kind: string;
    title: any;
    value: any;
    bounds: number[];
    enabled: boolean;
    editable: boolean;
    actions: any[];
    focused: boolean;
    pressable: boolean;
    has_menu: boolean;
    native: string;
    owner_pid: any;
};
declare function asBounds2(value: any): number[];
declare var TargetResolveError: {
    new (reason: any, message: any, stateId?: any): {
        reason: any;
        stateId: any;
        name: string;
        message: string;
        stack?: string;
        cause?: unknown;
    };
    captureStackTrace(targetObject: object, constructorOpt?: Function): void;
    prepareStackTrace(err: Error, stackTraces: NodeJS.CallSite[]): any;
    stackTraceLimit: number;
};
declare function elementCenter(bounds: any): {
    x: any;
    y: any;
};
declare function visibleElementCenter(elementBounds: any, windowBounds: any): {
    x: any;
    y: any;
};
declare function appRefFromState(state: any): {};
declare function observationForIndex(session: any, appRef2: any): any;
declare function resolveElement(target: any, ctx: any): {
    app_ref: {};
    isElement: boolean;
    kind: string;
    observedValue: any;
};
declare function resolveShiftedIndex(ctx: any, state: any, index: any, seenIdentity: any, live: any): {
    relocation: {
        requested_index: any;
        actual_index: any;
        match_criteria: string;
        confidence: string;
        seen: any;
    };
    app_ref: {};
    isElement: boolean;
    kind: string;
    observedValue: any;
};
declare function buildFromElement(element: any, state: any): {
    app_ref: {};
    isElement: boolean;
    kind: string;
    observedValue: any;
};
declare function resolveCoordinate(target: any, ctx: any, bindingKind: any): {
    point: {
        x: any;
        y: any;
    };
    app_ref: {
        window_id?: any;
        pid?: any;
        bundle_id?: any;
    };
    isElement: boolean;
    kind: string;
};
declare function resolveTarget(target: any, ctx: any): {
    app_ref: {};
    isElement: boolean;
    kind: string;
    observedValue: any;
} | {
    point: {
        x: any;
        y: any;
    };
    app_ref: {
        window_id?: any;
        pid?: any;
        bundle_id?: any;
    };
    isElement: boolean;
    kind: string;
};
declare function roundHalfToEven(n: any): number;
declare var MAX_EDGE: number;
declare function computeAgentSize(w: any, h: any, maxEdge?: number): {
    w: any;
    h: any;
};
declare function resizeLanczos(input: any, w: any, h: any): Promise<any>;
declare var AGENT_B64_BUDGET: number;
declare var MIN_QUALITY: number;
declare var QUALITY_STEP: number;
declare var SHRINK_FACTOR: number;
declare var SHRINK_MIN_EDGE: number;
declare function b64Len(byteLen: any): number;
declare var JFIF_APP0: Buffer<ArrayBuffer>;
declare function injectJfifApp0(jpeg: any): any;
declare function encodeJpegFromSharp(img: any, quality: any): Promise<any>;
declare function encodeUnderBudget(inputRgb: any, inputW: any, inputH: any, quality: any, maxB64: any): Promise<{
    bytes: any;
    finalQuality: any;
    finalWidth: any;
    finalHeight: any;
    shrinkTrail: any[];
}>;
declare var NUM_INT_BOOL_MSG: string;
declare var NUM_INT_STRING_MSG: string;
declare var NUM_INT_INT_MSG: string;
declare var numInt: z.ZodUnknown;
declare var FINITE_BOOL_MSG: string;
declare var FINITE_STRING_MSG: string;
declare var FINITE_MSG: string;
declare var finiteFloat: z.ZodUnknown;
declare var SCROLL_AMOUNT_MAX: number;
declare var SCROLL_AMOUNT_MIN: number;
declare var KEY_REPEAT_MAX: number;
declare var KEY_REPEAT_MIN: number;
declare var CAPTURE_APP_TIMEOUT_MS: number;
declare var NegativeDurationError: {
    new (field: any): {
        name: string;
        message: string;
        stack?: string;
        cause?: unknown;
    };
    captureStackTrace(targetObject: object, constructorOpt?: Function): void;
    prepareStackTrace(err: Error, stackTraces: NodeJS.CallSite[]): any;
    stackTraceLimit: number;
};
declare var InvalidTextRangeError: {
    new (reason: any): {
        name: string;
        message: string;
        stack?: string;
        cause?: unknown;
    };
    captureStackTrace(targetObject: object, constructorOpt?: Function): void;
    prepareStackTrace(err: Error, stackTraces: NodeJS.CallSite[]): any;
    stackTraceLimit: number;
};
declare function boundDuration(duration3: any, field: any): {
    value: number;
    clamped: boolean;
    requested: any;
} | {
    value: any;
    clamped: boolean;
    requested?: undefined;
};
declare function clampScrollAmount(scrollAmount: any): {
    value: number;
    clamped: boolean;
    requested: any;
} | {
    value: any;
    clamped: boolean;
    requested?: undefined;
};
declare function clampKeyRepeat(repeat: any): {
    value: number;
    clamped: boolean;
    requested: any;
} | {
    value: any;
    clamped: boolean;
    requested?: undefined;
};
declare function validateTextRange(textRange: any): number[];
declare function scrollNote(applied: any, requested: any): string;
declare var strategyEnum: z.ZodEnum<{
    auto: "auto";
    a11y: "a11y";
    event: "event";
}>;
declare var returnStateEnum: z.ZodEnum<{
    none: "none";
    compact: "compact";
    full: "full";
}>;
declare var scrollDirectionEnum: z.ZodEnum<{
    up: "up";
    down: "down";
    left: "left";
    right: "right";
}>;
declare function stringifiedJsonArray(schema: any): z.ZodPreprocess<any, unknown>;
declare var applicationName: z.ZodString;
declare var sharedAppProperties: {
    bundle_id: z.ZodOptional<z.ZodString>;
    name: z.ZodOptional<z.ZodString>;
    pid: z.ZodOptional<z.ZodNumber>;
    window_id: z.ZodOptional<z.ZodNumber>;
    url: z.ZodOptional<z.ZodString>;
    urls: z.ZodOptional<z.ZodPreprocess<any, unknown>>;
};
declare var bundleBranch: z.ZodObject<{
    bundle_id: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    pid: z.ZodOptional<z.ZodNumber>;
    window_id: z.ZodOptional<z.ZodNumber>;
    url: z.ZodOptional<z.ZodString>;
    urls: z.ZodOptional<z.ZodPreprocess<any, unknown>>;
}, z.core.$strict>;
declare var nameBranch: z.ZodObject<{
    name: z.ZodString;
    bundle_id: z.ZodOptional<z.ZodString>;
    pid: z.ZodOptional<z.ZodNumber>;
    window_id: z.ZodOptional<z.ZodNumber>;
    url: z.ZodOptional<z.ZodString>;
    urls: z.ZodOptional<z.ZodPreprocess<any, unknown>>;
}, z.core.$strict>;
declare var pidBranch: z.ZodObject<{
    pid: z.ZodNumber;
    bundle_id: z.ZodOptional<z.ZodString>;
    name: z.ZodOptional<z.ZodString>;
    window_id: z.ZodOptional<z.ZodNumber>;
    url: z.ZodOptional<z.ZodString>;
    urls: z.ZodOptional<z.ZodPreprocess<any, unknown>>;
}, z.core.$strict>;
declare var listAppsSchema: z.ZodObject<{}, z.core.$strict>;
declare var listWindowsSchema: z.ZodObject<{
    app_ref: z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>;
}, z.core.$strict>;
declare var getAppStateSchema: z.ZodObject<{
    app_ref: z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>;
    include_screenshot: z.ZodDefault<z.ZodBoolean>;
    disable_diffing: z.ZodDefault<z.ZodBoolean>;
    tree_shown_to_model: z.ZodDefault<z.ZodBoolean>;
}, z.core.$strict>;
declare var mouseButtonEnum: z.ZodEnum<{
    left: "left";
    right: "right";
    middle: "middle";
}>;
declare var clickShape: {
    target: z.ZodUnknown;
    modifiers: z.ZodDefault<z.ZodString>;
    strategy: z.ZodDefault<z.ZodEnum<{
        auto: "auto";
        a11y: "a11y";
        event: "event";
    }>>;
    return_state: z.ZodDefault<z.ZodEnum<{
        none: "none";
        compact: "compact";
        full: "full";
    }>>;
    app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    mouse_button: z.ZodDefault<z.ZodEnum<{
        left: "left";
        right: "right";
        middle: "middle";
    }>>;
    click_count: z.ZodDefault<z.ZodUnknown>;
};
declare var leftClickSchema: z.ZodObject<{
    target: z.ZodUnknown;
    modifiers: z.ZodDefault<z.ZodString>;
    strategy: z.ZodDefault<z.ZodEnum<{
        auto: "auto";
        a11y: "a11y";
        event: "event";
    }>>;
    return_state: z.ZodDefault<z.ZodEnum<{
        none: "none";
        compact: "compact";
        full: "full";
    }>>;
    app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    mouse_button: z.ZodDefault<z.ZodEnum<{
        left: "left";
        right: "right";
        middle: "middle";
    }>>;
    click_count: z.ZodDefault<z.ZodUnknown>;
}, z.core.$strict>;
declare var scrollSchema: z.ZodObject<{
    target: z.ZodUnknown;
    scroll_direction: z.ZodEnum<{
        up: "up";
        down: "down";
        left: "left";
        right: "right";
    }>;
    scroll_amount: z.ZodUnknown;
    strategy: z.ZodDefault<z.ZodEnum<{
        auto: "auto";
        a11y: "a11y";
        event: "event";
    }>>;
    return_state: z.ZodDefault<z.ZodEnum<{
        none: "none";
        compact: "compact";
        full: "full";
    }>>;
    app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
}, z.core.$strict>;
declare var leftClickDragSchema: z.ZodObject<{
    from_target: z.ZodUnknown;
    to: z.ZodUnknown;
    modifiers: z.ZodDefault<z.ZodString>;
    strategy: z.ZodDefault<z.ZodEnum<{
        auto: "auto";
        a11y: "a11y";
        event: "event";
    }>>;
    return_state: z.ZodDefault<z.ZodEnum<{
        none: "none";
        compact: "compact";
        full: "full";
    }>>;
    app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
}, z.core.$strict>;
declare var PUBLIC_KEY_TOKENS: Set<string>;
declare function findUnsupportedKeyToken(text: any): any;
declare var typeSchema: z.ZodObject<{
    text: z.ZodString;
    target: z.ZodOptional<z.ZodUnknown>;
    app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    strategy: z.ZodDefault<z.ZodEnum<{
        auto: "auto";
        a11y: "a11y";
        event: "event";
    }>>;
    return_state: z.ZodDefault<z.ZodEnum<{
        none: "none";
        compact: "compact";
        full: "full";
    }>>;
}, z.core.$strict>;
declare var setValueSchema: z.ZodObject<{
    target: z.ZodUnknown;
    value: z.ZodString;
    strategy: z.ZodDefault<z.ZodEnum<{
        auto: "auto";
        a11y: "a11y";
        event: "event";
    }>>;
    return_state: z.ZodDefault<z.ZodEnum<{
        none: "none";
        compact: "compact";
        full: "full";
    }>>;
    app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
}, z.core.$strict>;
declare var selectTextSchema: z.ZodObject<{
    target: z.ZodUnknown;
    text_range: z.ZodOptional<z.ZodNullable<z.ZodPreprocess<any, unknown>>>;
    return_state: z.ZodDefault<z.ZodEnum<{
        none: "none";
        compact: "compact";
        full: "full";
    }>>;
    app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
}, z.core.$strict>;
declare var keySchema: z.ZodObject<{
    text: z.ZodString;
    repeat: z.ZodOptional<z.ZodNullable<z.ZodUnknown>>;
    hold_seconds: z.ZodOptional<z.ZodNullable<z.ZodUnknown>>;
    app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    strategy: z.ZodDefault<z.ZodEnum<{
        auto: "auto";
        a11y: "a11y";
        event: "event";
    }>>;
    return_state: z.ZodDefault<z.ZodEnum<{
        none: "none";
        compact: "compact";
        full: "full";
    }>>;
}, z.core.$strict>;
declare var pasteSchema: z.ZodObject<{
    text: z.ZodString;
    format: z.ZodDefault<z.ZodEnum<{
        text: "text";
        md: "md";
        html: "html";
    }>>;
    app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    return_state: z.ZodDefault<z.ZodEnum<{
        none: "none";
        compact: "compact";
        full: "full";
    }>>;
}, z.core.$strict>;
declare var performActionSchema: z.ZodObject<{
    target: z.ZodUnknown;
    action: z.ZodString;
    return_state: z.ZodDefault<z.ZodEnum<{
        none: "none";
        compact: "compact";
        full: "full";
    }>>;
    app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
}, z.core.$strict>;
declare var requestAccessSchema: z.ZodObject<{
    capabilities: z.ZodOptional<z.ZodNullable<z.ZodPreprocess<any, unknown>>>;
}, z.core.$strict>;
declare var stopComputerControlSchema: z.ZodObject<{
    reason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, z.core.$strict>;
declare function composeSourceCrop(parent: any, crop: any): {
    left: any;
    top: any;
    right: any;
    bottom: any;
};
declare var APP_INSTRUCTIONS: {
    app: string;
    bundle_ids: string[];
    name_patterns: string[];
    instructions: string[];
}[];
declare function norm(value: any): any;
declare function findAppInstruction(input: any): {
    app: string;
    bundle_ids: string[];
    name_patterns: string[];
    instructions: string[];
};
declare function formatAppInstructions(input: any): string;
declare function renderInstructionBlock(entry: any): string;
declare var PNG_SIG: Buffer<ArrayBuffer>;
declare function stripPngIcc(png: any): any;
declare function loadRgbaRawFromBuffer(png: any): Promise<{
    data: any;
    width: any;
    height: any;
    channels: any;
}>;
declare function compositeAlphaOntoWhite(rgba: any): {
    data: Buffer<ArrayBuffer>;
    width: any;
    height: any;
    channels: number;
};
declare function asRgbRawFromBuffer(png: any): Promise<{
    data: any;
    width: any;
    height: any;
    channels: any;
}>;
declare function rgbRawToSharp(rgb: any): Promise<any>;
declare function encodeScreenshotRaw(rgb: any, opts?: any): Promise<{
    agentBytes: any;
    mediaFormat: string;
    geometry: {
        original: {
            width: any;
            height: any;
        };
        agent: {
            width: any;
            height: any;
        };
    };
    finalQuality: any;
    shrinkTrail: any[];
}>;
declare function encodeScreenshotFromPng(png: any, opts: any): Promise<{
    agentBytes: any;
    mediaFormat: string;
    geometry: {
        original: {
            width: any;
            height: any;
        };
        agent: {
            width: any;
            height: any;
        };
    };
    finalQuality: any;
    shrinkTrail: any[];
}>;
declare var OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY: string;
declare function textBlock(text: any): {
    type: string;
    text: any;
};
declare function imageBlock(data: any, format: any): {
    type: string;
    data: any;
    mimeType: string;
};
declare function imageRefBlock(imageRef: any): {
    type: string;
    text: any;
};
declare function imageWithRef(imageRef: any, data: any, format: any, nonActionableReason?: any): ({
    type: string;
    text: any;
} | {
    type: string;
    data: any;
    mimeType: string;
})[];
declare function withOfficialFrameIntegrity(result: any, imageRef: any, data: any, format: any, session: any): any;
declare function mimeTypeFor(format: any): string;
declare function isOfficialCuaImageRefText(text: any): boolean;
declare function stripDeliveryForModelText(result: any): any;
declare function normalizeImageFormat(format: any): any;
declare function textResult(text: any): {
    content: {
        type: string;
        text: any;
    }[];
};
declare function toolError(text: any, details?: unknown): {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent?: undefined;
} | {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent: any;
};
declare function toText(value: any): string;
declare function mapAppStateResult(result: any): {
    content: {
        type: string;
        text: any;
    }[];
} | {
    isError?: boolean;
    content: any;
};
declare function asSnapshotMode(value: any): any;
declare function publicAppState(state: any, text: any, snapshot: any): {
    text: any;
    base_state_id?: any;
    snapshot_mode: any;
    device_pixel_ratio?: any;
    screenshot_composition?: any;
    non_actionable_reason?: any;
    screenshot_blank?: any;
    image_size?: any;
    independent_candidates?: any;
    frame_surfaces?: any;
    state_id: any;
    app: any;
    window: any;
    elements: any;
    has_image: any;
};
declare function mapRawCaptureAppResult(result: any, includeTree: any, options: any): Promise<any>;
declare function actionReceiptBlock(receipt: any, effectEvidence?: any, opts?: any): {
    type: string;
    text: any;
};
declare function stateUnavailableBlock(error51: any): {
    type: string;
    text: any;
};
declare function normalizeActionDispatchReceipt(result: any): {
    target_verification_status?: any;
    ax_error?: any;
    dispatch_surface?: any;
    action_sent: boolean;
    dispatch_status: string;
};
declare function actionDispatchReceiptFromError(error51: any): any;
declare function postActionObserve(deps: any, opts: any): Promise<any>;
declare function observationFingerprint(raw: any): string;
declare function noteObservation(raw: any, session?: any): any;
declare var listAppsTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{}, z.core.$strict>;
    buildHandler: (deps: any) => () => Promise<{
        content: {
            type: string;
            text: any;
        }[];
    }>;
};
declare var listWindowsTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        app_ref: z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<{
        content: {
            type: string;
            text: any;
        }[];
    }>;
};
declare var getAppStateTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        app_ref: z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>;
        include_screenshot: z.ZodDefault<z.ZodBoolean>;
        disable_diffing: z.ZodDefault<z.ZodBoolean>;
        tree_shown_to_model: z.ZodDefault<z.ZodBoolean>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare var observationTools: ({
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{}, z.core.$strict>;
    buildHandler: (deps: any) => () => Promise<{
        content: {
            type: string;
            text: any;
        }[];
    }>;
} | {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        app_ref: z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<{
        content: {
            type: string;
            text: any;
        }[];
    }>;
} | {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        app_ref: z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>;
        include_screenshot: z.ZodDefault<z.ZodBoolean>;
        disable_diffing: z.ZodDefault<z.ZodBoolean>;
        tree_shown_to_model: z.ZodDefault<z.ZodBoolean>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
})[];
declare var displayActionTools: any[];
declare var observationToolsByName: Map<any, any>;
declare function textBlock2(text: any): {
    type: string;
    text: any;
};
declare function textResult2(text: any): {
    content: {
        type: string;
        text: any;
    }[];
};
declare function toolError2(text: any, details?: any): {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent?: undefined;
} | {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent: any;
};
declare function pointerResolveError(error51: any): {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent?: undefined;
} | {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent: any;
};
declare function bindPointerTarget(deps: any, rawTarget: any): {
    type: string;
    frame_id: any;
    x: any;
    y: any;
} | {
    type: string;
    index: number;
} | {
    x: number;
    y: number;
    frame_id?: any;
    type: string;
    index?: undefined;
};
declare function resolveCoordinateFrame(deps: any, target: any, bindingKind?: string): any;
declare var POINTER_MODIFIER_ALIASES: {
    cmd: string;
    command: string;
    super: string;
    meta: string;
    shift: string;
    opt: string;
    option: string;
    alt: string;
    ctrl: string;
    control: string;
};
declare function normalizePointerModifiers(value: any, method: any): string;
declare function pointerActionError(error51: any, method: any): {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent?: undefined;
} | {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent: any;
};
declare function pointerDispatchErrorResult(deps: any, error51: any, options: any): Promise<any> | {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent?: undefined;
} | {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent: any;
};
declare function toText2(value: any): string;
declare function resolvedActionAppRef(result: any, fallback: any): any;
declare function resolveTargetForClick(deps: any, target: any, appRef2: any): Promise<{
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent?: undefined;
} | {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent: any;
} | {
    relocation?: any;
    point: any;
    app_ref: {};
    fingerprint: any;
    native: any;
}>;
declare function extractAppRefPid(appRef2: any): number;
declare function unsentPointerIdentityError(error51: any): Error;
declare function callPointerAction(deps: any, method: any, params: any, targets: any): Promise<any>;
declare function resolveExpectedPid(deps: any, appRef2: any, alreadyVerified?: boolean): Promise<number>;
declare function verifiedPointerAppRef(appRef2: any, pid: any): any;
declare function frameActionProvenance(deps: any, ...targets: any[]): {
    contract: string;
    frame_id: any;
    expires_at_ms: any;
    delivered: {
        width: any;
        height: any;
    };
    source: any;
    pointer: any;
    app: any;
    window: any;
    display: {
        display_id: any;
        topology_fingerprint: any;
    };
    capture_windows: any;
    capture_surfaces: any;
    pixel: {
        x: any;
        y: any;
    };
    projected_point: any;
    endpoint_index: number;
}[];
declare function appRefMatchesFrame(rawAppRef: any, frame: any): boolean;
declare function frameScopedAppRef(deps: any, fallback: any, ...targets: any[]): any;
declare function frameDispatchIdentityError(deps: any, appRef2: any, ...targets: any[]): {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent?: undefined;
} | {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent: any;
};
declare function targetHasFrameAuthority(rawTarget: any): boolean;
declare function runClick(deps: any, input: any): Promise<any>;
declare function clickToolDef(opts: any): {
    name: any;
    title: any;
    description: any;
    inputSchema: any;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare var SKILL_REF: string;
declare var leftClickTool: {
    name: any;
    title: any;
    description: any;
    inputSchema: any;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare var scrollTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        target: z.ZodUnknown;
        scroll_direction: z.ZodEnum<{
            up: "up";
            down: "down";
            left: "left";
            right: "right";
        }>;
        scroll_amount: z.ZodUnknown;
        strategy: z.ZodDefault<z.ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare var DRAG_NOTE: string;
declare var leftClickDragTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        from_target: z.ZodUnknown;
        to: z.ZodUnknown;
        modifiers: z.ZodDefault<z.ZodString>;
        strategy: z.ZodDefault<z.ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare var pointerTools: {
    name: any;
    title: any;
    description: any;
    inputSchema: any;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
}[];
declare var pointerToolsByName: Map<any, {
    name: any;
    title: any;
    description: any;
    inputSchema: any;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
}>;
declare function closePipForEndedSession(_deps: any): Promise<void>;
declare function cleanupStdioSession(deps: any, lifecycleCleanup: any): Promise<void>;
declare function cancelHeldKeys(deps: any): Promise<boolean>;
declare function softError(message: any): {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
};
declare function resolveCoordinateToNative(deps: any, target: any): Promise<{
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
} | {
    native: string;
    app_ref: {
        pid: number;
    };
}>;
declare function resolveTargetOrSoftError(target: any, session: any, appRef2: any, options?: {
    allowRelocation?: boolean;
}): {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
} | {
    resolved: {
        app_ref: {};
        isElement: boolean;
        kind: string;
        observedValue: any;
    } | {
        point: {
            x: any;
            y: any;
        };
        app_ref: {
            window_id?: any;
            pid?: any;
            bundle_id?: any;
        };
        isElement: boolean;
        kind: string;
    };
};
declare function splitsUtf16SurrogatePair(text: any, offset: any): boolean;
declare function textRangeSplitsUtf16SurrogatePair(text: any, range: any): boolean;
declare var CUA_REQUEST_ACCESS_STATUS_META_KEY: string;
declare var cuaRequestAccessStatusSchema: z.ZodObject<{
    schemaVersion: z.ZodLiteral<1>;
    platform: z.ZodLiteral<"darwin">;
    grantOwner: z.ZodString;
    accessibility: z.ZodEnum<{
        granted: "granted";
        stale: "stale";
        denied: "denied";
    }>;
    screenRecording: z.ZodEnum<{
        granted: "granted";
        denied: "denied";
        unknown: "unknown";
    }>;
}, z.core.$strict>;
declare function readCuaRequestAccessStatus(platform: any, report: any): {
    schemaVersion: 1;
    platform: "darwin";
    grantOwner: string;
    accessibility: "granted" | "stale" | "denied";
    screenRecording: "granted" | "denied" | "unknown";
};
declare function attachCuaRequestAccessStatusMeta(result: any, platform: any, report: any): any;
declare function explicitElementTarget(target: any): {
    type: string;
    index: number;
} | {
    x: number;
    y: number;
    frame_id?: any;
    type: string;
    index?: undefined;
};
declare function explicitElementStateId(target: any): any;
declare function keyboardIdentityConstraints(appRef2: any): any;
declare function processScopedKeyboardAppRef(appRef2: any): any;
declare function verifyCompoundKeyboardAppRef(deps: any, appRef2: any, method: any): Promise<void>;
declare var SKILL_REF2: string;
declare function textBlock3(text: any): {
    type: string;
    text: any;
};
declare function textResult3(text: any): {
    content: {
        type: string;
        text: any;
    }[];
};
declare function brokerErrorDetails(error51: any): any;
declare function toolError3(text: any, details?: unknown, _cause?: unknown, _meta?: unknown): {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent?: undefined;
} | {
    isError: boolean;
    content: {
        type: string;
        text: any;
    }[];
    structuredContent: any;
};
declare function keyboardDispatchErrorResult(deps: any, error51: any, options: any): Promise<any>;
declare function appRefHasIdentity(appRef2: any): boolean;
declare function toText3(value: any): string;
declare function typedTextNote(text: any): string;
declare function typeViaAppOrFocus(deps: any, text: any, returnState: any, appRef2: any, strategy: any, elementNative: any): Promise<any>;
declare function coordinateHitTestPreflight(deps: any, target: any, resolved: any): Promise<{
    native: any;
    app_ref: any;
    note: string;
    softError: any;
} | {
    softError: {
        isError: boolean;
        content: {
            type: string;
            text: any;
        }[];
    };
    native?: undefined;
    app_ref?: undefined;
    note?: undefined;
}>;
declare var typeTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        text: z.ZodString;
        target: z.ZodOptional<z.ZodUnknown>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
        strategy: z.ZodDefault<z.ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare var setValueTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        target: z.ZodUnknown;
        value: z.ZodString;
        strategy: z.ZodDefault<z.ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare var selectTextTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        target: z.ZodUnknown;
        text_range: z.ZodOptional<z.ZodNullable<z.ZodPreprocess<any, unknown>>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare function runKeyHold(deps: any, input: any): Promise<any>;
declare var keyTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        text: z.ZodString;
        repeat: z.ZodOptional<z.ZodNullable<z.ZodUnknown>>;
        hold_seconds: z.ZodOptional<z.ZodNullable<z.ZodUnknown>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
        strategy: z.ZodDefault<z.ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare function resolveActionAlias(requested: any, allowed: any): any;
declare var performActionTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        target: z.ZodUnknown;
        action: z.ZodString;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare var requestAccessTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        capabilities: z.ZodOptional<z.ZodNullable<z.ZodPreprocess<any, unknown>>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare var stopComputerControlTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        reason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<{
        content: {
            type: string;
            text: any;
        }[];
    }>;
};
declare var pasteTool: {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        text: z.ZodString;
        format: z.ZodDefault<z.ZodEnum<{
            text: "text";
            md: "md";
            html: "html";
        }>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
};
declare var keyboardRuntimeTools: ({
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        text: z.ZodString;
        target: z.ZodOptional<z.ZodUnknown>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
        strategy: z.ZodDefault<z.ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
} | {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        target: z.ZodUnknown;
        value: z.ZodString;
        strategy: z.ZodDefault<z.ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
} | {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        target: z.ZodUnknown;
        text_range: z.ZodOptional<z.ZodNullable<z.ZodPreprocess<any, unknown>>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
} | {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        text: z.ZodString;
        repeat: z.ZodOptional<z.ZodNullable<z.ZodUnknown>>;
        hold_seconds: z.ZodOptional<z.ZodNullable<z.ZodUnknown>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
        strategy: z.ZodDefault<z.ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
} | {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        target: z.ZodUnknown;
        action: z.ZodString;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
} | {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        capabilities: z.ZodOptional<z.ZodNullable<z.ZodPreprocess<any, unknown>>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
} | {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        reason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<{
        content: {
            type: string;
            text: any;
        }[];
    }>;
} | {
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodObject<{
        text: z.ZodString;
        format: z.ZodDefault<z.ZodEnum<{
            text: "text";
            md: "md";
            html: "html";
        }>>;
        app_ref: z.ZodOptional<z.ZodPipe<z.ZodUnknown, z.ZodTransform<any, unknown>>>;
        return_state: z.ZodDefault<z.ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
    }, z.core.$strict>;
    buildHandler: (deps: any) => (input: any) => Promise<any>;
})[];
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
declare var ActionSettler: {
    new (options?: {
        clock?: SettlerClock;
        postActionMs?: number;
        observationBaseMs?: number;
        observationCeilingMs?: number;
        stabilityPollMs?: number;
    }): {
        buckets: Map<string, SettlerBucket>;
        clock: SettlerClock;
        postActionMs: number;
        observationBaseMs: number;
        observationCeilingMs: number;
        stabilityPollMs: number;
        defer(key: any): void;
        wait(key: any): Promise<void>;
        settleObservation(key: any, steps: any): Promise<any>;
        forget(key: any): void;
        bucketFor(key: string): SettlerBucket;
        sleepUntil(deadline: any): Promise<boolean>;
    };
};
declare function settleTargetKey(appRef: any): string;
declare function settlerForSession(scope: any): any;
declare function toolSettler(deps: any): any;
declare function appRefFromInput(input: any): any;
declare function appIdFromAppRef(appRef: any): string;
declare var REMOVED_TOOL_GUIDANCE: Readonly<{
    open_application: "It no longer exists on any platform: get_app_state binds an app and transparently launches it in the background when it is not running, so there is nothing to open first. Nothing in this surface fronts a window or takes the user's focus.";
}>;
export { AGENT_B64_BUDGET, APP_INSTRUCTIONS, AccessibilitySession, ActionSettler, ActionTier, REMOVED_TOOL_GUIDANCE, BLANK_CANDIDATE, CAPTURE_APP_TIMEOUT_MS, CUA_REQUEST_ACCESS_STATUS_META_KEY, DEFAULT_FRAME_TTL_MS, DEFAULT_MAX_FRAMES, DEFAULT_MAX_STATES, DEFAULT_MCP_SESSION_KEY, DRAG_NOTE, EMPTY_CAPTURE_GUIDANCE, FINITE_BOOL_MSG, FINITE_MSG, FINITE_STRING_MSG, FRAME_PIXEL_TRANSFORM_VERSION, FrameRegistry, FrameRegistryError, HEAL_MAX_DISPLACEMENT_PX, InputHoldRegistry, InvalidTextRangeError, JFIF_APP0, KEY_REPEAT_MAX, KEY_REPEAT_MIN, KillSwitch, MAX_EDGE, MAX_EMPTY_TREE_WARMUPS, MIN_QUALITY, NUM_INT_BOOL_MSG, NUM_INT_INT_MSG, NUM_INT_STRING_MSG, NegativeDurationError, OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY, PNG_SIG, POINTER_MODIFIER_ALIASES, PUBLIC_KEY_TOKENS, QUALITY_STEP, READ_ONLY_TOOLS, RESTRICTED_MODE_TIERS, SAFETY_CONTROL_TOOLS, SCROLL_AMOUNT_MAX, SCROLL_AMOUNT_MIN, SHRINK_FACTOR, SHRINK_MIN_EDGE, SKILL_REF, SKILL_REF2, TIER_TABLE, TargetResolveError, actionDispatchReceiptFromError, actionReceiptBlock, appRef, appRefFromState, appRefHasIdentity, appRefMatchesFrame, appRefNullable, applicationName, asBounds, asBounds2, asElements, asSnapshotMode, asRgbRawFromBuffer, asSurfaceKind, asSurfaceKind2, attachCuaRequestAccessStatusMeta, b64Len, bindFramePixelTarget, bindPointerTarget, boundDuration, boundsCenter, boundsNear, brokerErrorDetails, buildFromElement, bundleBranch, callPointerAction, cancelHeldKeys, captureFingerprint, captureFreshElements, captureFreshFingerprintMatch, clampKeyRepeat, clampScrollAmount, classifyTier, cleanupStdioSession, clickShape, clickToolDef, cloneAndFreeze, closePipForEndedSession, coercePixel, composeSourceCrop, compositeAlphaOntoWhite, computeAgentSize, coordinateHitTestPreflight, coordinateTargetJSONSchema, cuaRequestAccessStatusSchema, deepFreeze, defaultKillSwitch, defaultSession, displayActionTools, elementCenter, elementPriority, elementRow, elementTargetJSONSchema, encodeJpegFromSharp, encodeScreenshotFromPng, encodeScreenshotRaw, encodeUnderBudget, explicitElementStateId, explicitElementTarget, extractAppRefPid, findAppInstruction, findFingerprintMatch, findUnsupportedKeyToken, finiteFloat, flag, formatAppInstructions, formatAppStateTree, frameActionProvenance, frameBindingKind, frameDispatchIdentityError, frameScopedAppRef, freshSurfaceMatches, getAppStateSchema, getAppStateTool, getDefaultKillSwitch, getDefaultSession, imageBlock, imageRefBlock, imageWithRef, implicitFrameBindings, ingestCaptureAppResult, injectJfifApp0, isOfficialCuaImageRefText, issueCaptureFrame, keySchema, keyTool, keyboardDispatchErrorResult, keyboardIdentityConstraints, keyboardRuntimeTools, leftClickDragSchema, leftClickDragTool, leftClickSchema, leftClickTool, listAppsSchema, listAppsTool, listWindowsSchema, listWindowsTool, loadRgbaRawFromBuffer, loadSharp, mapAppStateResult, mapRawCaptureAppResult, mimeTypeFor, mutationScopeFrom, mutationScopeHasAppIdentity, nameBranch, norm, normalizeActionDispatchReceipt, normalizeCandidate, mouseButtonEnum, normalizeImageFormat, normalizePointerModifiers, normalizeTitle, normalizeValue, noteObservation, numInt, observationFingerprint, observationTools, observationToolsByName, parseAppFrameSurfaceSet, parseAppRef, publicAppState, parseTarget, pasteSchema, pasteTool, performActionSchema, performActionTool, pidBranch, pointerActionError, pointerDispatchErrorResult, pointerResolveError, pointerTools, pointerToolsByName, postActionObserve, present, probeScreenshotSize, processScopedKeyboardAppRef, projectFramePixelToPointer, readCuaRequestAccessStatus, renderInstructionBlock, requestAccessSchema, requestAccessTool, resizeLanczos, resolveActionAlias, observationForIndex, resolveCoordinate, resolveCoordinateFrame, resolveShiftedIndex, resolveCoordinateToNative, resolveElement, resolveExpectedPid, resolveFramePixelTarget, resolveTarget, resolveTargetForClick, resolveTargetOrSoftError, resolvedActionAppRef, returnStateEnum, rgbRawToSharp, appRefFromInput, appIdFromAppRef, currentAccessibilitySession, toolSettler, roundHalfToEven, runKeyHold, runClick, runWithSession, settleTargetKey, settlerForSession, sameApp, sameWindow, scrollDirectionEnum, scrollNote, scrollSchema, scrollTool, selectTextSchema, selectTextTool, sessionContext, setValueSchema, setValueTool, sharedAppProperties, sharpPromise, softError, splitsUtf16SurrogatePair, stateUnavailableBlock, stopComputerControlSchema, stopComputerControlTool, strategyEnum, stripDeliveryForModelText, stringifiedJsonArray, stripPngIcc, targetArg, targetArgJSONSchema, targetArgNullable, targetHasFrameAuthority, textBlock, textBlock2, textBlock3, textRangeSplitsUtf16SurrogatePair, textResult, textResult2, textResult3, toText, toText2, toText3, toolAnnotationsFor, toolError, toolError2, toolError3, toolKillSwitch, toolSession, toolSessionKey, truncate, typeSchema, typeTool, typeViaAppOrFocus, typedTextNote, unsentPointerIdentityError, unwrapStringifiedObject, validateTextRange, verifiedPointerAppRef, verifyCompoundKeyboardAppRef, visibleElementCenter, withOfficialFrameIntegrity, };
