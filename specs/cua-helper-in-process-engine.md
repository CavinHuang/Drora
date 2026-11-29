# CUA Helper 库化与进程内 broker 引擎装配

状态：**阶段 1 已实现，阶段 2 待对齐**（2026-11-28 起草并实现阶段 1）。承接 [独立 CLI 的进程内 broker](../apps/drora-cli/docs/design/v2/cua-standalone-in-process-broker.md)（契约与端口已落、引擎未装配）与台账 66 的替换条件。上游 v4.0.0 落地后调查把它列为 CUA 待对齐第一项（`specs/upstream-v4.0.0-migration.md` §9）。对官方的核实结果见 §8。

本稿只定设计：接口、依赖方向、状态所有者与事件顺序、副作用边界、验收场景、实施顺序。实现待本稿对齐后另起。

> **2026-11-30 修订（分歧台账 87，用户裁定「CUA 进程内 broker 引擎（Helper 库化） 完整的按照 zcode 的实现对其」）**：阶段 2 不再走「宿主注册引擎」的端口方案，改为构建期组合。下列条目取代原文对应处：
>
> - §2 第一行「SDK 已有注册端口」与 §3.1 的依赖图：SDK 子路径回到开源占位原文，注册端口撤销；宿主源码保持官方原文，由 `apps/drora-cli/packages/node-repl-host/scripts/build.mjs` 在打包时把 `@drora/drora-cua/broker/in-process` 指向本库入口源码。
> - §3.2 的库入口契约：导出面改为官方模块面——`startInProcessComputerUseBroker` 与 `StartInProcessComputerUseBrokerOptions`、`InProcessComputerUseBroker`；引擎工厂 `createInProcessComputerUseBrokerEngine` 及其两个类型撤销。`logger`、`loadNative` 仍是装配函数的内部注入点，不公开。
> - §3.4 约束 4 与 §6.1 P1：`runHelper` 透传 `idleExit`／`onIdleExit` 已随在途改动入库，前置项已满足。§6.1 P2 维持零触碰。
> - §5 的 D、F：D 由官方自带的 `in-process-cua-runtime.test.ts`（启动失败后重试）与本库装配测试（`runHelper` 拒绝时错误原样上抛、没有句柄产生）共同覆盖；F 改为对构建出的宿主 bundle 做静态断言——还原装配的标识行在 bundle 里。
> - §7：待裁定 1 已消解；2、3 按默认（官方同形、沿用官方字面量）；4 随 P1 那批改动落地。
> - §6.2 阶段 2 已实现；阶段 3 的真机验收（G–K）做到哪一步见台账 87 落地记录。

## 1. 目标

让独立 CLI 的首次 CUA 调用真正可用：`node_repl` 进程内按**官方装配顺序**组合 Helper 的既有模块，起一个进程内 broker，并把它注册到 SDK 的进程内引擎端口。达成后台账 66 的替换条件。

非目标（本阶段不做）：

- 对端校验、token 握手（沿用既有设计文档「安全边界与已接受风险」的裁定）；
- 虚拟光标、PiP；
- 把 Helper 包整体改成严格类型；
- Windows 独立 Helper 接入 controller lease；
- Linux。

## 2. 现状（事实与证据）

行号以 `eb5b24df0` 的已提交树为准；主检出另有未提交改动，见 §6.1。

| 事实                                                                                                                                                          | 证据                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SDK 已有注册端口，但可执行代码里没有任何注册调用，只有契约测试注册过假引擎                                                                                    | `packages/zcode-cua/broker-in-process.d.ts:19-25`、`packages/zcode-cua/src/broker/in-process.ts:46-64`、`packages/zcode-cua/test/in-process-broker-contract.mjs:99`                                                                                            |
| 未注册时 `startInProcessComputerUseBroker` 拒绝为 `CuaHelperError`（`unavailable`），宿主把失败传给本次 `execute`，下次调用重试                               | `packages/zcode-cua/src/broker/in-process.ts:53-64`、`apps/drora-cli/packages/node-repl-host/src/server.ts:490-509`                                                                                                                                            |
| 官方装配组合 8 个模块，owner 为 `standalone`，启动认领 TTL 为 0，关闭先释放 controller 再停 broker                                                            | 官方 4.0.0 `dist/mcp/server.js` 122016–122061；仓内还原注释 `packages/zcode-cua/src/broker/in-process.ts:1-14`                                                                                                                                                 |
| 这 8 个模块在 Helper 源码里都有对应实现，但散在各文件、无库入口；`helperRuntimeLogger` 是模块私有函数                                                         | `packages/zcode-cua-helper/src/broker/server/{helperAddonLoader.ts:67, controllerLease.ts:191, controllerCoordinator.ts:30, helperReaper.ts:103, nodeSystemSurface.ts:14, helperMain.ts:192/:660}`、`packages/zcode-cua-helper/src/broker/socketPath.ts:16-60` |
| Helper 包没有库子路径：`main` 指向 `dist/windows-helper.js`，无 `exports`、无 `types`，`build.mjs` 只打 Windows 独立入口                                      | `packages/zcode-cua-helper/package.json`、`packages/zcode-cua-helper/src/windows-helper.ts:1-3`                                                                                                                                                                |
| Helper 包 `strict: false`、`declaration: false`；`runHelper(options: any)`、loader、lease、PID 证据、系统面的入参或返回带 `any`                               | `packages/zcode-cua-helper/tsconfig.json:8-10`                                                                                                                                                                                                                 |
| 已提交的 `runHelper` 在 `launcherPid == null` 时安装 300 秒空闲退出并 `process.exit(0)`；官方进程内调用不传 `launcherPid`，直接复用会在空闲时杀掉 `node_repl` | `packages/zcode-cua-helper/src/broker/server/helperMain.ts:436-458`                                                                                                                                                                                            |
| `helperMain.ts` 顶层有 IIFE：argv 含 `--exit-log` 时改写整个进程的 `process.stderr.write`，无还原路径                                                         | `packages/zcode-cua-helper/src/broker/server/helperMain.ts:548-564`                                                                                                                                                                                            |
| 宿主 bundle 只把 SDK **根包名**替换到冻结的 0.6.5 切段；`/broker/in-process` 子路径仍走包出口                                                                 | `apps/drora-cli/packages/node-repl-host/scripts/build.mjs:41-79`                                                                                                                                                                                               |
| 宿主已实现：哨兵识别、构造期 mint socket 并显式传给引擎、启动 Promise 复用、失败清除、`dispose` 时等待 `stop()`                                               | `apps/drora-cli/packages/node-repl-host/src/server.ts:450-518`                                                                                                                                                                                                 |
| 宿主进程退出不等 `cuaRuntime.dispose()`：`main()` 只等 stdio handle 关闭就 `process.exit(0)`                                                                  | `apps/drora-cli/packages/node-repl-host/src/server.ts:295-305, 409-424`、`process-lifecycle.ts:28-79`                                                                                                                                                          |
| Helper 内有一处静态循环 `nodeSystemSurface.ts:5` ↔ `linuxSystemSurface.ts:5`（反向边只读常量，调用时求值）                                                    | 同左                                                                                                                                                                                                                                                           |
| 台账 66：SDK 不得反向依赖 Helper                                                                                                                              | `specs/drora-divergence-ledger.md` 台账 66                                                                                                                                                                                                                     |

## 3. 设计

### 3.1 模块与依赖方向

```text
node-repl-host (宿主)
  │  import { registerInProcessComputerUseBrokerEngine, startInProcessComputerUseBroker }
  ├──────────────────────────────▶ @drora/drora-cua/broker/in-process   （SDK，注册槽，不改）
  │  import { createInProcessComputerUseBrokerEngine }
  └──────────────────────────────▶ @drora/drora-cua-helper/broker/in-process   （新：库入口）
                                        │  按官方顺序组合（全部为 Helper 既有模块）
                                        ├─ loadRealNativeAddon          helperAddonLoader.ts
                                        ├─ mintBrokerSocketPath         SDK 公共 socketPath 或 Helper socketPath
                                        ├─ createCuaControllerLease     controllerLease.ts
                                        ├─ createDefaultHelperPidEvidenceProvider  helperReaper.ts
                                        ├─ createCuaControllerCoordinator        controllerCoordinator.ts
                                        ├─ createNodeSystemSurface     nodeSystemSurface.ts
                                        ├─ helperRuntimeLogger         helperMain.ts（改为导出，或搬入新模块）
                                        └─ runHelper                   helperMain.ts
```

规则：

- **依赖只许单向**：宿主 → 库；库 → Helper 内部模块。库不得 import SDK 的运行时代价（类型可以用本地结构类型表达，由契约测试钉成与 SDK 公开声明同形）。SDK 永远不 import 库（台账 66）。
- **新文件、新模块接入**：库入口、类型、装配文件一律新增，阶段 1 **零触碰还原件**。库里的官方装配本体与 `helperRuntimeLogger` 都是带证据的逐字还原（新文件），不是对既有还原件的修改。
- **注册发生在宿主模块初始化**（`server.ts` 顶层、任何 `execute` 之前），注册与 `startInProcessComputerUseBroker` 必须取自同一个 SDK 子路径导入——esbuild 才会把两者落进同一个模块实例。

### 3.2 库入口契约

```ts
// packages/zcode-cua-helper/src/broker/in-process/index.ts（新）
export interface InProcessEngineLogger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface CreateInProcessComputerUseBrokerEngineOptions {
  /** 缺省为 helperRuntimeLogger()：JSON 行写 stderr（与官方一致）。 */
  logger?: InProcessEngineLogger;
}

export interface StartInProcessComputerUseBrokerOptions {
  socketPath?: string;
  addonPath?: string;
  env?: NodeJS.ProcessEnv;
}

export interface InProcessComputerUseBroker {
  readonly socketPath: string;
  stop(): Promise<void>;
}

export interface InProcessComputerUseBrokerEngine {
  start(
    options?: StartInProcessComputerUseBrokerOptions,
  ): Promise<InProcessComputerUseBroker>;
}

export function createInProcessComputerUseBrokerEngine(
  options?: CreateInProcessComputerUseBrokerEngineOptions,
): InProcessComputerUseBrokerEngine;
```

- `StartInProcessComputerUseBrokerOptions` 与 `InProcessComputerUseBroker` 的形状**等于** SDK 公开声明（`packages/zcode-cua/broker-in-process.d.ts:4-17`），由契约测试逐字段钉住；库不 import 这些类型。
- `loadNative` 注入点不公开：官方 `options.loadNative` 只被进程内装配用于测试与 addon 路径覆盖，本仓公开端口只有 `socketPath / addonPath / env`，与官方公开面一致。
- `logger` 放在**引擎工厂层**而不是 `start` 层：SDK 的 `start` 选项形状不可扩，且日志发射器与进程同寿命。

**`start` 的实现逐字还原官方装配本体**，不手写等价组合。证据：官方 4.0.0 `node-repl-host/dist/mcp/server.js`（本机 `/Applications/ZCode.app`，sha256 `d8250951…c6b38`）122016–122061 行、字节 4990281–4992005，源模块头 `packages/zcode-cua/dist/broker/server/inProcessBroker.js`。其中 `HELPER_ADDON_ENV2 = "ZCODE_CUA_HELPER_ADDON"`（同文件 108718 行）对应本仓 `helperConstants.ts` 的 `HELPER_ADDON_ENV`。库入口只做两件事：这份还原函数，加一层把它接到引擎端口的适配器（工厂层 `logger` 经 `start` 选项的 `logger` 下传）。

### 3.3 装配顺序、状态所有者与事件顺序

```text
宿主 execute（首次 CUA 调用）
  │ ensureBroker(): 构造期已 mint 的 socketPath + env + 探测到的 addonPath
  ▼
engine.start(options)
  1 env        = options.env ?? process.env
  2 addonEnv   = options.addonPath ? { ...env, ZCODE_CUA_HELPER_ADDON: options.addonPath } : env
  3 native     = loadRealNativeAddon({ env: addonEnv })            ← 同步，加载 .node
  4 socketPath = options.socketPath ?? mintBrokerSocketPath({ env })   （宿主恒显式传入，本仓不 mint）
  5 lease      = createCuaControllerLease({ env })                 ← 只算路径，不落盘
  6 evidence   = createDefaultHelperPidEvidenceProvider({ env })
  7 controller = createCuaControllerCoordinator({ lease, owner, visuals: native,
                  wantsGhostCursor: false, wantsGhostCapture: false, wantsPip: false, helperPidEvidence: evidence })
                  owner = { pid: process.pid, appIdentity: { bundleId: null, name: "ZCode CLI", teamId: null },
                            variant: "standalone", version: "in-process", socketPath, helperPath: process.execPath }
  8 system     = createNodeSystemSurface()
  9 running    = await runHelper({ native, system, socketPath, startupClaimTtlMs: 0, logger,
                  admitControllerAction: controller.admitAction, getControllerStatus: controller.status,
                  takeoverController: controller.takeover, stopController: controller.stop,
                  releaseController: controller.release, isController: controller.ownsLease })
  ▼ 返回 { socketPath: running.socketPath, stop }
```

状态所有者：

| 状态                             | 所有者                           | 写入时机         | 清除时机                                |
| -------------------------------- | -------------------------------- | ---------------- | --------------------------------------- |
| 启动 Promise、失败重试           | 宿主 `broker` 缓存（现状，不改） | 首次 `execute`   | 成功后长驻；拒绝且仍是当前那一份时清空  |
| native addon 句柄                | 库（每次 `start` 一份）          | 步骤 3           | 进程退出（原生无卸载接口，§7 待裁定 2） |
| socket 监听、请求 drain          | `runHelper` 返回的 `running`     | 步骤 9           | `running.stop()`                        |
| controller lease（用户级文件锁） | `controller`                     | 首个被接纳的动作 | `controller.release()`                  |
| 日志发射器                       | 引擎工厂                         | 创建引擎时       | 进程退出                                |

关闭顺序（与官方一致，不得调换）：

```text
handle.stop()
  ├─ await controller.release()   // 释放失败吞掉，不阻断后续
  └─ await running.stop()         // broker drain；内层再调 releaseController 与 PiP 清理
```

事件顺序约束：

- 步骤 3–8 任一步同步抛错：没有任何句柄产生，直接向上抛，宿主清空启动 Promise。
- 步骤 9 拒绝：错误原样上抛，库不做额外回收——官方装配本体就是这样。此时没有任何租约被持有（租约在首个被接纳的动作才申请），`running` 句柄也不存在。
- 两个 `execute` 并发：只有一个 `start` 在途（宿主缓存保证，现状已有测试）。
- `stop` 与在途 `start` 竞争：宿主 `dispose()` 先等缓存的启动 Promise、忽略其拒绝、再 `stop()`（现状）。

### 3.4 进程级副作用边界

库入口模块（及其传递导入的模块）在 **import 时** 必须满足：

1. 不替换 `process.stderr.write` / `process.stdout.write`；
2. 不注册 `process.on("exit" | "SIGINT" | "SIGTERM" | …)`；
3. 不留任何能让事件循环常驻的定时器（允许 `unref`）。

库入口在 **`start()` 时** 必须：

4. 不安装空闲退出，不调用 `process.exit`；
5. 不改 `process.title`、不改 `process.argv`。

现状与达成方式：

- 约束 1：`helperMain.ts` 的顶层 IIFE 只在 argv 含 `--exit-log` 时动作；`node_repl` 的 argv 不含该旗标，所以当前 import 是惰性的。这是**事实上的无副作用**而非构造上的——用契约测试钉住（§5 场景 B），不在本阶段搬动还原件的 IIFE。
- 约束 4：依赖 §6.1 的前置项（`runHelper` 的 idle 透传）落地。落地前本设计无法实施：已提交版 `runHelper` 在无 `launcherPid` 时必装 `process.exit(0)`。

### 3.5 类型边界

- 库入口、类型文件、装配文件在一个**独立 tsconfig**（`tsconfig.in-process.json`：`strict: true`、`declaration: true`）下编译，只含新文件。
- 公开类型声明由独立 strict 项目（`tsconfig.in-process.json`，`emitDeclarationOnly`）从入口源码生成，不手写，避免声明与实现漂移；它经项目引用（`tsconfig.helper-declarations.json`）拿到既有 Helper 源码的内部声明，还原件沿用原编译选项、不被 strict 波及。
- 入口调用还原件处的 `any` 收口在 `inProcessBroker.ts` 内部：公开声明里不得出现 `any`，由契约测试钉住。
- Helper 包其余文件的 `strict: false` 保持不动（还原件不做顺手重构）。

### 3.6 构建与打包

- `packages/zcode-cua-helper/package.json` 新增 `exports["./broker/in-process"]`（`types` + `import`），并声明对 SDK 的 workspace 依赖（`@drora/drora-cua`，只用 `./broker/socketPath` 子路径的 `mintBrokerSocketPath`）。`build.mjs` 增打该入口为 ESM `.js`（`sharp` 与该 SDK 子路径保持 external，不内联 SDK 代码）并生成 `.d.ts`。现有 Windows 独立入口产物不变（重建前后 sha256 相同）。
- 宿主 `build.mjs`：库作为普通依赖被 esbuild 打进宿主 bundle（与 SDK 子路径同一处理），`sharp` 维持 external。包名不走根包名别名插件（`filter` 只匹配 SDK 根包名，已核）。
- SEA：库随宿主 bundle 进 SEA，不需要单独资产。addon 与 sharp 仍按既有设计文档「发布物（SEA）」预种。

### 3.7 生命周期与退出

- 进程内 broker 的寿命等于 `node_repl` 进程，无空闲自退、无 socket 单例锁（既有设计文档的裁定，不变）。
- 宿主进程退出**不等待** `stop()` 完成（现状）。后果与兜底：租约文件可能残留，下一次获取靠 lease 的 PID 存活探测判定 `stale` 后回收（`controllerLease.ts:204-349` 现有逻辑）。这是已记录的限制，不在本阶段改进程生命周期；验收场景 E 专门验证这条兜底。

## 4. 与官方的有意分歧（实现时登记台账）

| 分歧             | 说明                                                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 引擎实现来源     | 官方在发行 bundle 内组合；开源上游 `broker-in-process.js` 恒抛不可用。本仓用还原的 Helper 模块自行组合，装配顺序与参数对齐官方。                                      |
| socket mint 时点 | 官方在引擎内按需 mint；本仓宿主在构造期 mint 并显式传入（SDK 客户端 runtime 构造时就要路径）。`options.socketPath ?? mint` 的官方分支在本仓不触发。                   |
| addon 来源优先级 | 官方 loader 依次查 env、应用 Resources、`build/Release`；本仓多一条仓内 macOS addon 回退（台账 15 记录）。独立 CLI 传显式 `addonPath`（SEA 预种产物）时前两条不触发。 |
| 品牌             | owner 的 `appIdentity.name` 等按官方字面量 `ZCode CLI`；是否 Drora 化见 §7 待裁定 3。                                                                                 |

## 5. 验收场景（可重复）

工程测试先行（node:test 面，登记进 CI 显式清单）：

- **A 装配顺序**：官方只留了 `loadNative`、`logger`、`socketPath` 三个注入点，其余槽位不可注入。测试用 esbuild 把库入口连同「替换了 lease、PID 证据、coordinator、系统面、`runHelper` 的假模块」打成一份临时 bundle 再 import，断言调用顺序、各槽位入参（owner 字段、TTL 0、三个 `wants*` 为 false、`isController` 绑定）、`start` 返回 `{ socketPath, stop }`。另有一条还原校验：编译后的 `startInProcessComputerUseBroker` 函数体与官方片段逐 token 相等（只允许导入名的差别）。
- **B import 无副作用**：子进程里 import 库入口后，`process.stderr.write === Process.prototype.stderr.write` 的原始引用、`process.listenerCount("exit" | "SIGINT" | "SIGTERM")` 与 import 前相等、事件循环自行退出。
- **C 关闭顺序**：`stop()` 先 `controller.release()` 后 `running.stop()`；`release` 拒绝被吞掉且仍执行 `stop`。
- **D 启动失败重试**：`runHelper` 拒绝时错误原样上抛、没有租约被持有（§3.3）；宿主清空启动 Promise 后再次 `execute` 重新 `start`（扩 `in-process-cua-runtime.test.ts`，用真引擎 + 假槽位，阶段 2 做）。
- **E 契约钉形**：库的类型形状与 SDK `broker-in-process.d.ts` 逐字段一致（扩 `in-process-broker-contract.mjs`）。
- **F 宿主 bundle**：`bundle-smoke.test.ts` 增加「import 后注册槽已被占用」的断言，stderr 仍为空。

真机验收（macOS，先源码后 SEA）：

- **G 首次调用**：终端运行 `drora`，模型调 `list_apps` → `get_app_state`；授权对象是终端 App。
- **H 并发启动**：一次回合内并发两次 CUA 调用，只起一个 broker。
- **I 启动失败重试**：把 `ZCODE_CUA_PLUGIN_ROOT` 指到没有 addon 的目录，首次调用报不可用；指回后下一次调用成功。
- **J 退出清理**：正常退出后租约文件不存在；`kill -9` 后租约残留，下一次 `drora` 能判定 `stale` 并接管。
- **K 与桌面 Helper 互斥**：桌面端持有 controller 时，独立 CLI 收到 `CUA_CONTROLLER_BUSY`；反之亦然。

Windows 的 G–K 需要 win 机，随 W1–W3 一并排。

## 6. 实施顺序与依赖

### 6.1 前置项（不在本设计内，但阻塞本设计）

- **P1 `runHelper` 的 idle 透传**：主检出未提交改动已把空闲退出挪回独立入口 `main()`，`runHelper` 透传 `options.idleExit / onIdleExit`。本设计以该改动为基线。落地方式二选一见 §7 待裁定 1。
- **P2 `helperRuntimeLogger` 的来源**：官方装配直接调用它，本仓它是 `helperMain.ts` 的模块私有函数（`:660`），而该文件在你的未提交改动里。本稿定为**零触碰**：库内按官方片段（同文件 121999–122014 行）再还原一份，并用源码文本测试钉住它与 `helperMain.ts` 那份逐字相同。待该文件可改时再改为导出并去重（记入台账的替换条件）。

### 6.2 阶段

1. **库入口**：类型、装配文件、独立 tsconfig、构建出口；测试 A–C、E。——**已实现**（2026-11-28）：`packages/zcode-cua-helper/src/broker/in-process/`，测试入口 `test/in-process.node-test.mjs`（保留集可发现，CI 的 CUA 作业显式登记）。
2. **宿主装配**：`server.ts` 注册引擎、`build.mjs` 打包；测试 D、F。
3. **真机验收**：G–K（源码），随后 SEA `darwin-arm64`。
4. **台账**：更新台账 66 为「替换条件已满足」，登记 §4 的四条分歧。

每阶段独立提交、独立可验证；阶段 2 之前独立 CLI 行为不变（未注册 → unavailable）。

## 7. 待裁定

1. **P1 的落地方式**：(a) 等主检出那批 Helper 还原修复整体复核提交后再开工；(b) 经你同意后，只把 `runHelper` idle 透传这一个 hunk 单独摘出先行提交。本稿默认 (a)——那批改动是你名下的在途工作，我不替你拆。
2. **native 句柄的重启语义**：`start → stop → start` 在同一进程里是否允许（原生 addon 无卸载接口）。默认按官方同形：一个 `node_repl` 进程只 `start` 一次，失败重试除外。
3. **owner 品牌字面量**：`appIdentity.name: "ZCode CLI"` 沿用官方，还是 Drora 化。默认沿用官方（它只进日志与证据，不进签名身份）。
4. **Windows 独立入口的空闲策略**：P1 的透传会让 Windows 独立入口两条调用路径不再命中旧的 `launcherPid == null` 默认值，需要你定它的预期空闲行为。属于 P1 那批改动的范围。

## 8. 对官方的核实结果（2026-11-28，直接读官方 4.0.0 bundle）

对照物同 §3.2 的证据文件。以下三项起草时列为待核实，现已核实：

| 项                                      | 结论                                                                                                                                                                                                                                                | 证据                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| R1 `runHelper` 对 `isController` 的消费 | **不是缺口**。官方 `runHelper`（121652–121909）函数体同样不读 `isController`、`useSocketLock`、`launcherPid`；装配传入的 `isController` 在官方也不被消费。                                                                                          | 官方 121652–121909 全函数 grep 零命中 |
| R2 `onReady` 抛错时的句柄泄漏           | **不是缺口**。官方 `options.onReady?.()`（121896）同样位于启动回滚块（121867–121876）之外。进程内装配不传 `onReady`，不触发。                                                                                                                       | 官方 121867–121896                    |
| R3 `idleExit` / `onIdleExit`            | **已提交版是缺口，你的未提交改动修对了**。官方 `runHelper` 原样透传 `options.idleExit` / `options.onIdleExit`（121845–121846），不按 `launcherPid` 派生；已提交版（`helperMain.ts:436-458`）按 `launcherPid == null` 自行派生并 `process.exit(0)`。 | 官方 121845–121846                    |
| R4 Windows 独立入口的调用路径           | **未复核**，随 P1 那批改动一并看。                                                                                                                                                                                                                  | —                                     |

`onIdleExit` 与 drain 的先后（R3 后半）本轮没有读官方 broker 的空闲轮询段，不下结论。
