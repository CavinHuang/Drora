import { createHash } from "node:crypto";

export const WIN97_EVIDENCE_LIMITS = Object.freeze({
  valueBytes: 4096,
  prefixBytes: 256,
  noteChars: 768,
});

function digest(bytes) {
  return { byteLength: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export function boundEvidence(value) {
  if (value === undefined) return undefined;
  const bytes = Buffer.from(JSON.stringify(value));
  return bytes.length <= WIN97_EVIDENCE_LIMITS.valueBytes
    ? value
    : {
        ...digest(bytes),
        prefixBase64: bytes.subarray(0, WIN97_EVIDENCE_LIMITS.prefixBytes).toString("base64"),
      };
}

export function observation(result) {
  if (!result) return { kind: "not_observed" };
  const { kind, value, thrown, reason, error, ms } = result;
  return {
    kind,
    value: boundEvidence(value),
    thrown: boundEvidence(thrown),
    reason: boundEvidence(reason),
    error: boundEvidence(error),
    ms,
  };
}

// 报告里的长异常原文已由 observation 保全，重复出现的摘要只留有限文本。
export function shortNote(note) {
  const limit = WIN97_EVIDENCE_LIMITS.noteChars;
  return note.length > limit ? `${note.slice(0, limit - 1)}…` : note;
}

// 仅限跨进程或跨时刻确有不同来源的值。实际命中才计缺口并记录这里的依据。
const KEY_REASONS = {
  producer_id: "两侧隔离宿主各有自己的 producer 标识",
  window_generation: "窗口代数由各隔离宿主独立分配",
  mutation_sequence: "各隔离宿主的操作事件计数独立推进",
  external_input_sequence: "各隔离宿主各自启动输入事件计数",
  input_monitor_counters: "各隔离宿主各自开始记录输入事件",
  element: "UIA 元素指针是对应隔离宿主的地址",
  token: "ProvidedPaste 事务令牌由对应隔离宿主分配",
  x: "Ghost 移动期间，横坐标随动画采样时刻插值",
  y: "Ghost 移动期间，纵坐标随动画采样时刻插值",
  displayGeneration: "Ghost 显示拓扑代数由各隔离宿主独立推进",
  idleAlpha: "Ghost 空闲淡出进度随采样时刻变化",
  occlusionAlpha: "Ghost 遮挡淡入淡出进度随采样时刻变化",
  feedbackAlpha: "Ghost 反馈动画透明度随采样时刻变化",
  animating: "Ghost 动画完成时刻随隔离宿主的调度改变",
};

const MASK_REASONS = {
  array: "旧用例只比较数组是否为空和首项，其余数组内容未判定",
  buffer: "动态截图字节只比较长度，内容散列留作证据",
  bigint: "旧用例只比较 BigInt 类型",
  string: "仅归一化隔离宿主的指针地址和独立分配的代数",
  keys: "旧用例只比较顶层键集，键值未判定",
  type: "旧用例只比较返回值类型",
  exact: "旧用例只比较指定顶层键的值",
};

export function maskRecorder() {
  const rows = new Map();
  return {
    record(side, path, kind, value, key) {
      const id = JSON.stringify([path, kind]);
      const reason = kind === "key" ? KEY_REASONS[key] : MASK_REASONS[kind];
      if (typeof reason !== "string") throw new Error(`掩码未声明依据: ${path} (${kind})`);
      if (!rows.has(id)) rows.set(id, { path, reason, official: null, rebuilt: null });
      rows.get(id)[side] =
        kind === "buffer" ? digest(Buffer.from(value[1], "base64")) : boundEvidence(value);
    },
    entries: () => [...rows.values()],
  };
}

export function win97Coverage(cases) {
  const steps = cases.flatMap((c) => c.steps);
  const casesSkipped = cases.filter((c) => c.skipped).length;
  const stepsSkipped = steps.filter((s) => s.skipped).length;
  const masked = steps.reduce((n, s) => n + s.masks.length, 0);
  const unchecked = cases.reduce((n, c) => n + (c.unchecked?.length ?? 0), 0);
  return {
    casesSkipped,
    stepsSkipped,
    masked,
    unchecked,
    coverageGaps: casesSkipped + stepsSkipped + masked + unchecked,
  };
}
