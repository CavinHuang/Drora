// R/B/C 首跑、换序和自噪音证据由同一条记录持有，后续失败不能擦掉先前观测。
import { classifyObs, crossSideSwap, sideFlipExplains } from "./parity-engine.mjs";
import { interruptCase, shouldRerun } from "./parity-coverage.mjs";

export async function recordReruns(rec, { run, userBack, selfNoise }) {
  if (!shouldRerun(rec.cls)) {
    rec.verdict = rec.cls;
    return;
  }
  Object.assign(rec, interruptCase(rec, "复跑尚未完成", "blocked"));
  const plan = [["swapped", ["our", "off"]]];
  // 首跑一致也要换序。自噪音轮只为解释已观察到的差异。
  if (rec.cls !== "exact" && selfNoise) {
    plan.push(["selfOff", ["off", "off"]], ["selfOur", ["our", "our"]]);
  }
  for (const [attempt, order] of plan) {
    if (userBack()) {
      Object.assign(rec, interruptCase(rec, `USER-ACTIVE：未执行 ${attempt}`, "blocked"));
      return;
    }
    const packed = await run(order, attempt);
    rec[attempt] = packed;
    const c = classifyObs(packed.off, packed.our);
    if (attempt === "swapped") {
      rec.clsSwapped = c.cls;
      rec.pathsSwapped = c.paths;
    } else rec[attempt + "Cls"] = c.cls;
    if (!shouldRerun(c.cls)) {
      Object.assign(rec, interruptCase(rec, `${attempt}: ${c.cls}`, c.cls));
      return;
    }
  }
  const { first, swapped, clsSwapped } = rec;
  rec.notChecked = false;
  delete rec.note;
  if (rec.cls === "exact") {
    rec.verdict = clsSwapped === "exact" ? "same" : "order-sensitive";
    if (rec.verdict === "same" && [first, swapped].some((p) => p.anchorFallbacks?.length || p.offResetFallback || p.ourResetFallback)) {
      rec.verdict = "unexecuted";
      rec.note = "两轮结果相同，夹具回退使场景证据不完整";
    }
    return;
  }
  let noisy = [rec.selfOffCls, rec.selfOurCls].some((cls) => cls && cls !== "exact");
  if (!noisy && clsSwapped !== "exact" && rec.cls !== "timing-only" && clsSwapped !== "timing-only") {
    rec.swap = crossSideSwap(rec.paths, first.off, first.our, swapped.off, swapped.our);
    noisy = rec.swap;
  }
  if (!noisy && clsSwapped !== "exact" && rec.cls === "value") {
    const offFlip = classifyObs(first.off, swapped.off).paths.map((d) => d.path);
    const ourFlip = classifyObs(first.our, swapped.our).paths.map((d) => d.path);
    rec.flip = sideFlipExplains(rec.paths, offFlip, ourFlip);
    noisy = rec.flip;
  }
  rec.verdict = noisy ? "noisy" : clsSwapped === "exact" ? "order-sensitive"
    : rec.cls === "timing-only" && clsSwapped === "timing-only" ? "timing" : "stable";
}
