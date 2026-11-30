// 还原自发行 bundle（官方 4.0.0）：Resources/glm/zcode.cjs（sha256 0de95ddd65d7712a3beeccc8ee6de53ea0ce96338eb427e52b2717ba2f3afe19）
// readRequestObservationId @3928976、RequestObservationStore @3929170（上限 64 在类体内）。
// 开源树（a4b444514）没有这两个符号。类名与函数名取原版名注解，文件划分为还原时自拟。分歧台账 92、specs/request-security-edition.md §8。
import type { ModelRequestObservation } from "@drora/contracts";

/** 按请求 id 暂存签名观测，runner 在请求结束时一次性取走投递 telemetry；最多保留 64 个请求 id，超了丢最老的。 */
export class RequestObservationStore {
  private readonly entries = new Map<string, ModelRequestObservation[]>();

  record(requestId: string, observation: ModelRequestObservation): void {
    let observations = this.entries.get(requestId);
    if (!observations) {
      if (this.entries.size >= 64) {
        const oldest = this.entries.keys().next().value;
        if (oldest !== undefined) this.entries.delete(oldest);
      }
      observations = [];
      this.entries.set(requestId, observations);
    }
    observations.push(observation);
  }

  take(requestId: string): ModelRequestObservation[] {
    const observations = this.entries.get(requestId) ?? [];
    this.entries.delete(requestId);
    return observations;
  }

  get size(): number {
    return this.entries.size;
  }
}

export function readRequestObservationId(
  input: Parameters<typeof globalThis.fetch>[0],
  init?: RequestInit,
): string | undefined {
  return (
    (init?.headers ? new Headers(init.headers).get("x-request-id") : null) ??
    (input instanceof Request ? input.headers.get("x-request-id") : null)
  )?.trim() || undefined;
}
