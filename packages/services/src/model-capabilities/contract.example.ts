/**
 * services-model-capabilities 标准调用示例：agent 靠模仿写代码，这里放的就是该模仿的那份。
 * 分歧台账 83（2026-11-29）：asr/tts 随语音自研实现撤销，本域现存面只有图像生成。
 */
import { createModelCapabilitiesService } from "./node.js";
import type { IModelCapabilitiesService } from "./contract.js";

/** Host 装配（desktop host 唯一构造点）：§13 迁移在首次 get 时执行一次。 */
export function exampleConstruct(): IModelCapabilitiesService {
  return createModelCapabilitiesService({});
}

/** 读快照：消费方按 enabled/providerRef 读路由（照此读，不自建第二份状态）。 */
export async function exampleRead(service: IModelCapabilitiesService): Promise<boolean> {
  const snapshot = await service.get();
  return snapshot.capabilities["image-generation"].enabled;
}

/** 唯一写路径：条目浅合并，随后 onDidChange 广播（凭据面在官方供应商卡，§13）。 */
export async function exampleUpdate(service: IModelCapabilitiesService): Promise<void> {
  await service.update({
    capabilities: {
      "image-generation": {
        enabled: true,
        providerRef: "my-provider",
        modelId: "cogview-4-flash",
      },
    },
  });
}
