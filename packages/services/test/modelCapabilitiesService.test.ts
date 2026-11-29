/**
 * 模型能力档案服务单测（specs/model-capabilities.md §4 / MC-1、MC-4 可单测部分）。
 *
 * 断言：首启无档案 → 全默认；update → 档案原子落盘 → onDidChange 收到新快照；条目浅合并
 * 不清空兄弟字段；坏 JSON 启动降级为全默认 + 按内容确定性备份原文件（fail-closed）。
 * 分歧台账 83（2026-11-29）：asr/tts 随语音自研实现撤销，档案只剩图像生成一条目——
 * 旧档案文件里残留的 asr/tts 键在读入时按未知键 strip；§13 迁移只迁移图像生成一条腿。
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "vitest";
import {
  MODEL_CAPABILITIES_FILE_NAME,
  MODEL_CAPABILITIES_LEGACY_CREDENTIAL_KEYS,
  type ModelCapabilitiesFile,
} from "@drora/shared";
import { setDataBaseDir } from "../src/paths.js";
import {
  createModelCapabilitiesService,
  type ModelCapabilitiesServiceDependencies,
} from "../src/model-capabilities/node.js";

const tempRoots: string[] = [];

function createFakeCredentialStore(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    load: async (key: string) => store.get(key) ?? null,
    save: async (key: string, value: string) => {
      store.set(key, value);
    },
    delete: async (key: string) => {
      store.delete(key);
    },
  };
}

function createService(overrides: Partial<ModelCapabilitiesServiceDependencies> = {}) {
  const credentials = createFakeCredentialStore();
  const service = createModelCapabilitiesService({ credentialService: credentials, ...overrides });
  return { service, credentials };
}

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "drora-model-cap-"));
  tempRoots.push(root);
  setDataBaseDir(root);
  return root;
}

function archivePath(root: string): string {
  return join(root, ".drora", "v2", MODEL_CAPABILITIES_FILE_NAME);
}

async function writeArchive(root: string, content: unknown): Promise<void> {
  await mkdir(join(root, ".drora", "v2"), { recursive: true });
  await writeFile(archivePath(root), JSON.stringify(content), "utf-8");
}

afterEach(async () => {
  setDataBaseDir(null);
  while (tempRoots.length > 0) {
    const root = tempRoots.pop();
    if (root) await rm(root, { recursive: true, force: true });
  }
});

it("MC-1：首启无档案 → get 返回全默认且读路径不落盘；update → 原子落盘 + onDidChange 新快照", async () => {
  const root = await makeRoot();
  const { service } = createService();
  const received: ModelCapabilitiesFile[] = [];
  service.onDidChange((snapshot) => received.push(snapshot));

  const initial = await service.get();
  assert.equal(initial.schemaVersion, 2);
  assert.equal(initial.capabilities["image-generation"].enabled, false);
  assert.equal(initial.migratedFromLegacySettings, false);
  assert.equal(
    existsSync(archivePath(root)),
    false,
    "读路径不落盘（旧语音设置迁移已随台账 83 撤销，首启不再写档案）",
  );

  const updated = await service.update({
    capabilities: {
      "image-generation": {
        enabled: true,
        // 档案按原样持久化（spec §3.2 schema 无 trim transform）；消费方解析时 trim。
        providerRef: "custom:img",
        modelId: "cogview-4-flash",
        baseUrlOverride: "https://img.example/api",
      },
    },
  });
  assert.equal(updated.capabilities["image-generation"].enabled, true);
  assert.equal(updated.capabilities["image-generation"].baseUrlOverride, "https://img.example/api");

  const onDisk = JSON.parse(await readFile(archivePath(root), "utf-8")) as ModelCapabilitiesFile;
  assert.equal(onDisk.capabilities["image-generation"].providerRef, "custom:img");
  assert.equal(onDisk.migratedFromLegacySettings, false, "已撤销的旧键迁移不再改写标记");

  assert.equal(received.length, 1, "update 触发一次广播");
  assert.equal(received[0].capabilities["image-generation"].enabled, true);
});

it("MC-1：条目浅合并——补丁只覆盖给定字段，兄弟字段不动", async () => {
  await makeRoot();
  const { service } = createService();
  await service.update({
    capabilities: {
      "image-generation": { enabled: true, providerRef: "custom:img", modelId: "cogview" },
    },
  });
  const updated = await service.update({
    capabilities: { "image-generation": { baseUrlOverride: "https://gw.example/v1" } },
  });
  assert.equal(updated.capabilities["image-generation"].enabled, true, "兄弟字段不被清空");
  assert.equal(updated.capabilities["image-generation"].providerRef, "custom:img");
  assert.equal(updated.capabilities["image-generation"].modelId, "cogview");
  assert.equal(updated.capabilities["image-generation"].baseUrlOverride, "https://gw.example/v1");
});

it("MC-1：旧档案里已撤销的 asr/tts 条目读入时被丢弃，图像生成条目原样保留", async () => {
  const root = await makeRoot();
  await writeArchive(root, {
    schemaVersion: 2,
    capabilities: {
      asr: { engine: "remote", providerRef: "p", modelId: "m", baseUrlOverride: "" },
      tts: { engine: "cloud", providerRef: "p", modelId: "m", voice: "v", baseUrlOverride: "" },
      "image-generation": { enabled: true, providerRef: "custom:img", modelId: "cogview" },
    },
    migratedFromLegacySettings: true,
    migratedToProviderRef: true,
  });
  const { service } = createService();
  const snapshot = await service.get();
  assert.deepEqual(Object.keys(snapshot.capabilities), ["image-generation"]);
  assert.equal(snapshot.capabilities["image-generation"].providerRef, "custom:img");
  // 下一次写盘不再带回已撤销的键。
  await service.update({ capabilities: { "image-generation": { modelId: "cogview-4" } } });
  const onDisk = await readFile(archivePath(root), "utf-8");
  assert.equal(onDisk.includes('"asr"'), false);
  assert.equal(onDisk.includes('"tts"'), false);
});

it("MC-1：v1 档案的图像生成自含条目 → 升级后自动建供应商卡并转 providerRef；建卡成功才删旧凭据键", async () => {
  const root = await makeRoot();
  const legacyKey = MODEL_CAPABILITIES_LEGACY_CREDENTIAL_KEYS.selfContained.imageGeneration;
  const credentials = createFakeCredentialStore({ [legacyKey]: "sk-legacy-img" });
  const created: Array<{ name: string; baseUrl: string; apiKey: string }> = [];
  const creator: NonNullable<ModelCapabilitiesServiceDependencies["createProviderCard"]> = async (
    input,
  ) => {
    created.push(input);
    return "custom:img";
  };
  const { service } = createService({ credentialService: credentials, createProviderCard: creator });
  await writeArchive(root, {
    schemaVersion: 1,
    capabilities: {
      asr: { engine: "remote", baseUrl: "https://asr.example", modelId: "asr-model" },
      "image-generation": {
        enabled: true,
        baseUrl: "https://img.example/v1",
        modelId: "cogview-4-flash",
      },
    },
  });
  const snapshot = await service.get();
  assert.equal(snapshot.schemaVersion, 2);
  assert.equal(snapshot.migratedToProviderRef, true);
  assert.deepEqual(Object.keys(snapshot.capabilities), ["image-generation"], "asr 条目被丢弃");
  assert.deepEqual(snapshot.capabilities["image-generation"], {
    enabled: true,
    providerRef: "custom:img",
    modelId: "cogview-4-flash",
    baseUrlOverride: "",
  });
  assert.deepEqual(created, [
    { name: "图像生成", baseUrl: "https://img.example/v1", apiKey: "sk-legacy-img" },
  ]);
  assert.equal(credentials.store.has(legacyKey), false, "建卡成功后删旧凭据键");
});

it("MC-1：§13 建卡器缺席时条目保持空路由形态（fail-closed），旧凭据键保留待下次重试", async () => {
  const root = await makeRoot();
  const legacyKey = MODEL_CAPABILITIES_LEGACY_CREDENTIAL_KEYS.selfContained.imageGeneration;
  const credentials = createFakeCredentialStore({ [legacyKey]: "sk-legacy-img" });
  const { service } = createService({ credentialService: credentials });
  await writeArchive(root, {
    schemaVersion: 1,
    capabilities: {
      "image-generation": { enabled: true, baseUrl: "https://img.example/v1", modelId: "cogview" },
    },
  });
  const snapshot = await service.get();
  assert.equal(snapshot.migratedToProviderRef, false, "未迁移：标记保持 false");
  assert.equal(snapshot.capabilities["image-generation"].providerRef, "");
  assert.equal(
    snapshot.capabilities["image-generation"].baseUrlOverride,
    "https://img.example/v1",
    "v1 自含 baseUrl 保底进 baseUrlOverride",
  );
  assert.equal(credentials.store.get(legacyKey), "sk-legacy-img", "旧凭据键保留");
});

it("MC-1：坏 JSON → 备份原文件 + 降级全默认（fail-closed），不阻断读路径", async () => {
  const root = await makeRoot();
  const corrupt = "{ not valid json !!";
  const file = archivePath(root);
  await mkdir(join(root, ".drora", "v2"), { recursive: true });
  await writeFile(file, corrupt, "utf-8");

  const { service } = createService();
  const snapshot = await service.get();
  assert.equal(snapshot.capabilities["image-generation"].enabled, false, "降级全默认");

  const backups = readdirSync(join(root, ".drora", "v2")).filter((name) =>
    /\.corrupt-[0-9a-f]+\.bak$/.test(name),
  );
  assert.equal(backups.length, 1, "按内容确定性备份一份");
  assert.equal(await readFile(join(root, ".drora", "v2", backups[0]), "utf-8"), corrupt);
});

it("MC-1：坏 schema（未来版本号）同样降级；get 返回克隆快照", async () => {
  const root = await makeRoot();
  await writeArchive(root, { schemaVersion: 99, capabilities: {} });
  const { service } = createService();
  const snapshot = await service.get();
  assert.equal(snapshot.schemaVersion, 2);
  assert.equal(snapshot.capabilities["image-generation"].enabled, false);

  snapshot.capabilities["image-generation"].enabled = true;
  const reread = await service.get();
  assert.notEqual(
    reread.capabilities["image-generation"].enabled,
    true,
    "返回克隆，外部改动不回写服务状态",
  );
});
