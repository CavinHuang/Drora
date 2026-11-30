import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

test("official assembly, entry surface and ordered shutdown", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "cua-assembly-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const outfile = join(dir, "assembly.mjs");
  const imports = new Map([
    ["../server/helperAddonLoader.js", "loadRealNativeAddon"],
    ["../server/controllerLease.js", "createCuaControllerLease"],
    ["../server/helperReaper.js", "createDefaultHelperPidEvidenceProvider"],
    ["../server/controllerCoordinator.js", "createCuaControllerCoordinator"],
    ["../server/nodeSystemSurface.js", "createNodeSystemSurface"],
    ["../server/helperMain.js", "runHelper"],
    ["@drora/drora-cua/broker/socketPath", "mintBrokerSocketPath"],
  ]);
  await build({
    stdin: {
      resolveDir: join(import.meta.dirname, "../src/broker/in-process"),
      contents: `
        export { startInProcessComputerUseBroker } from "./inProcessBroker.ts";
        export { startInProcessComputerUseBroker as entryStart } from "./index.ts";
        export { slots } from "test-slots";`,
    },
    plugins: [
      {
        name: "helper-slots",
        setup(plugin) {
          plugin.onResolve({ filter: /.*/ }, ({ path }) => {
            if (imports.has(path) || path === "test-slots")
              return { path, namespace: "fixture" };
          });
          plugin.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => {
            const name = imports.get(path);
            return {
              contents: name
                ? `import { slots } from "test-slots"; export const ${name} = (...args) => slots.${name}(...args);`
                : "export const slots = {};",
            };
          });
        },
      },
    ],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
  });

  const { slots, startInProcessComputerUseBroker, entryStart } = await import(
    pathToFileURL(outfile)
  );
  const env = { CUSTOM: "original" };
  const native = {},
    lease = {},
    evidence = {},
    system = {};
  const logger = { debug() {}, info() {}, warn() {}, error() {} };
  const calls = [];
  const controller = {
    admitAction() {},
    status() {},
    takeover() {},
    stop() {},
    ownsLease() {},
    async release() {
      calls.push("release");
    },
  };
  let coordinatorOptions, helperOptions, loaderEnv;
  Object.assign(slots, {
    loadRealNativeAddon({ env }) {
      calls.push("loadNative");
      loaderEnv = env;
      return native;
    },
    mintBrokerSocketPath(options) {
      calls.push("mint");
      assert.equal(options.env, env);
      return "minted";
    },
    createCuaControllerLease(options) {
      calls.push("lease");
      assert.equal(options.env, env);
      return lease;
    },
    createDefaultHelperPidEvidenceProvider(options) {
      calls.push("evidence");
      assert.equal(options.env, env);
      return evidence;
    },
    createCuaControllerCoordinator(options) {
      calls.push("coordinator");
      coordinatorOptions = options;
      return controller;
    },
    createNodeSystemSurface(...args) {
      calls.push("system");
      assert.deepEqual(args, []);
      return system;
    },
    async runHelper(options) {
      calls.push("runHelper");
      helperOptions = options;
      return {
        socketPath: "x",
        async stop() {
          calls.push("stop");
        },
      };
    },
  });

  const handle = await startInProcessComputerUseBroker({
    env,
    logger,
    socketPath: "given",
    loadNative() {
      calls.push("injectedNative");
      return native;
    },
  });
  assert.deepEqual(calls, [
    "injectedNative",
    "lease",
    "evidence",
    "coordinator",
    "system",
    "runHelper",
  ]);
  assert.deepEqual(coordinatorOptions, {
    lease,
    visuals: native,
    helperPidEvidence: evidence,
    owner: {
      pid: process.pid,
      appIdentity: { bundleId: null, name: "ZCode CLI", teamId: null },
      variant: "standalone",
      version: "in-process",
      socketPath: "given",
      helperPath: process.execPath,
    },
    wantsGhostCursor: false,
    wantsGhostCapture: false,
    wantsPip: false,
  });
  assert.equal(coordinatorOptions.lease, lease);
  assert.equal(coordinatorOptions.visuals, native);
  assert.equal(coordinatorOptions.helperPidEvidence, evidence);
  assert.deepEqual(helperOptions, {
    native,
    system,
    socketPath: "given",
    startupClaimTtlMs: 0,
    logger,
    admitControllerAction: controller.admitAction,
    getControllerStatus: controller.status,
    takeoverController: controller.takeover,
    stopController: controller.stop,
    releaseController: controller.release,
    isController: controller.ownsLease,
  });
  assert.equal(helperOptions.native, native);
  assert.equal(helperOptions.system, system);
  assert.equal(helperOptions.logger, logger);
  assert.deepEqual(Object.keys(handle).sort(), ["socketPath", "stop"]);
  assert.equal(handle.socketPath, "x");
  calls.length = 0;
  await handle.stop();
  assert.deepEqual(calls, ["release", "stop"]);

  calls.length = 0;
  const minted = await entryStart({ env, addonPath: "explicit.node", logger });
  assert.deepEqual(calls, [
    "loadNative",
    "mint",
    "lease",
    "evidence",
    "coordinator",
    "system",
    "runHelper",
  ]);
  assert.deepEqual(loaderEnv, {
    CUSTOM: "original",
    ZCODE_CUA_HELPER_ADDON: "explicit.node",
  });
  assert.deepEqual(env, { CUSTOM: "original" });
  assert.equal(helperOptions.socketPath, "minted");
  assert.equal(coordinatorOptions.owner.socketPath, "minted");
  assert.equal(helperOptions.logger, logger);

  // Hold release pending: stop must wait even when that release eventually rejects.
  const releasing = Promise.withResolvers();
  controller.release = () => {
    calls.push("release");
    return releasing.promise;
  };
  calls.length = 0;
  const stopping = minted.stop();
  assert.deepEqual(calls, ["release"]);
  releasing.reject(new Error("failed release"));
  await stopping;
  assert.deepEqual(calls, ["release", "stop"]);

  // Official default: each start without an injected logger mints helperRuntimeLogger().
  calls.length = 0;
  await entryStart({ env });
  const defaultLogger = helperOptions.logger;
  assert.deepEqual(Object.keys(defaultLogger).sort(), [
    "debug",
    "error",
    "info",
    "warn",
  ]);
  assert.equal(loaderEnv, env);

  // A rejected runHelper propagates unchanged and leaves nothing to stop: no lease is
  // taken before the first admitted action and no handle is returned.
  const failure = new Error("broker failed to start");
  slots.runHelper = async () => {
    calls.push("runHelper");
    throw failure;
  };
  calls.length = 0;
  await assert.rejects(entryStart({ env, logger }), (error) => error === failure);
  assert.equal(calls.at(-1), "runHelper");
});
