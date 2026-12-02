// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.0.0 引擎 bundle（packages/zcode-cua/src/broker/server/helperInstaller.ts；仓内锚 upstream/zcode-cua-0.6.6.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。
import { createWriteStream, existsSync, constants as fsConstants, fstatSync, lstatSync } from "node:fs";
import { cp, lstat, mkdir, mkdtemp, open, readFile, readdir, readlink, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CUA_HELPER_INSTALL_VARIANT_ENV, HELPER_APP_NAME, HELPER_TEAM_ID } from "../helperConstants.js";
import { CuaHelperError } from "../helperErrors.js";
import { execFileText, formatErrorMessage } from "./execFileHelpers.js";
import { resolveCuaHelperInstallRoot, resolveHelperAppName, resolveZcodeHome } from "./helperLauncher.js";
import { isUnsignedHelperLocalDevRequested, resolveExpectedCuaHelperBundleId } from "./helperLocalDevAuthorization.js";
import { isCuaLocalDevelopmentRuntime } from "./helperRuntimeTrustPolicy.js";
import { defaultCuaHelperVerifierDependencies, verifyCuaHelperBundle } from "./helperVerifier.js";
import { MACOS_SYSTEM_COMMANDS } from "./macosSystemCommands.js";
import { ZCODE_CUA_HELPER_BUILD_ID } from "../shared/cua-version.js";
import { resolveIntranetDepsBaseUrl } from "../../vendor-shared/intranetDefaults.js";
import { ZCODE_VERSION } from "../../vendor-shared/version.js";
export const HELPER_META_FILE = ".zcode-cua-helper-meta.json";
export const DEFAULT_HELPER_DOWNLOAD_TIMEOUT_MS = 3e4;
export const HELPER_DOWNLOAD_TIMEOUT_ENV = "ZCODE_CUA_HELPER_DOWNLOAD_TIMEOUT_MS";
export const DEFAULT_HELPER_MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
export const HELPER_MAX_DOWNLOAD_BYTES_ENV = "ZCODE_CUA_HELPER_MAX_DOWNLOAD_BYTES";
export const HELPER_INSTALL_LOCK_FILE = ".zcode-cua-helper-install.lock";
export const HELPER_INSTALL_LOCK_WAIT_MS = 12e4;
export const HELPER_INSTALL_LOCK_RETRY_INTERVAL_MS = 50;
export const O_EXLOCK = 32;
export const helperInstallInFlight = /* @__PURE__ */ new Map();
export class HelperInstallLockContendedError extends Error {
    constructor(lockPath) {
        super(`Drora Computer Use install lock is held by another owner: ${lockPath}`);
        this.name = "HelperInstallLockContendedError";
    }
}
;
export const LOCAL_DEV_RUNTIME_PAYLOAD_PATHS = [
    ["Contents", "Info.plist"]
];
export function resolveMaxDownloadBytes(env = process.env) {
    const raw = env[HELPER_MAX_DOWNLOAD_BYTES_ENV]?.trim();
    if (!raw)
        return DEFAULT_HELPER_MAX_DOWNLOAD_BYTES;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_HELPER_MAX_DOWNLOAD_BYTES;
}
export function createDownloadSizeLimiter(maxBytes) {
    let received = 0;
    return new Transform({
        transform(chunk, _enc, callback) {
            received += chunk.length;
            if (received > maxBytes) {
                callback(new Error(`Drora Computer Use download exceeded max size ${maxBytes} bytes`));
                return;
            }
            callback(null, chunk);
        }
    });
}
export function resolveCuaHelperInstallPlan(options = {}) {
    const env = options.env ?? process.env;
    const localDevelopmentRuntime = isCuaLocalDevelopmentRuntime(env);
    const platform2 = normalizeHelperPlatform((localDevelopmentRuntime ? options.targetPlatform ?? env.ZCODE_TARGET_OS : void 0) ?? process.platform);
    if (platform2 !== "darwin") {
        throw new CuaHelperError("install_failed", `Drora Computer Use auto-install is only supported on macOS, got ${platform2}`);
    }
    const arch = normalizeHelperArch((localDevelopmentRuntime ? options.targetArch ?? env.ZCODE_TARGET_ARCH ?? env.npm_config_arch : void 0) ?? process.arch);
    const version22 = resolveCuaHelperRuntimeVersion({
        env,
        explicitVersion: options.version,
        localDevelopmentRuntime
    }) ?? "0.0.0";
    const zcodeHome = resolveZcodeHome(env);
    if (!zcodeHome) {
        throw new CuaHelperError("install_failed", "Cannot resolve ${ZCODE_HOME:-$HOME/.zcode}; set ZCODE_HOME or HOME before installing Drora Computer Use.");
    }
    const platformKey = `${platform2}-${arch}`;
    const expectedBuildId = resolveExpectedCuaHelperBuildId(env, options.embeddedBuildId ?? ZCODE_CUA_HELPER_BUILD_ID);
    if (!localDevelopmentRuntime && !expectedBuildId) {
        throw new CuaHelperError("install_failed", "Packaged ZCode is missing its embedded Computer Use Helper build identity; refusing an unpinned Helper install");
    }
    const bundledAppPath = options.bundledAppPath?.trim() || null;
    if (!localDevelopmentRuntime && !bundledAppPath) {
        throw new CuaHelperError("install_failed", "Packaged ZCode is missing its bundled Drora Computer Use.app path");
    }
    const source = bundledAppPath ? { kind: "bundled", appPath: bundledAppPath } : (() => {
        const fileName = `ZCode-CUA-Helper-${version22}-mac-${arch}.zip`;
        return {
            kind: "download",
            fileName,
            url: env.ZCODE_CUA_HELPER_DOWNLOAD_URL?.trim() || `${resolveCuaHelperDownloadBaseUrl(version22, expectedBuildId, env)}/${fileName}`
        };
    })();
    const installRoot = resolveCuaHelperInstallRoot(env);
    if (!installRoot) {
        throw new CuaHelperError("install_failed", `Cannot resolve a safe Computer Use Helper install root from ${CUA_HELPER_INSTALL_VARIANT_ENV}.`);
    }
    return {
        version: version22,
        platform: platform2,
        arch,
        platformKey,
        installRoot,
        appPath: join(installRoot, resolveHelperAppName(env)),
        source,
        expectedBundleId: resolveExpectedCuaHelperBundleId(env),
        expectedTeamIdentifier: localDevelopmentRuntime ? env.ZCODE_CUA_HELPER_TEAM_ID?.trim() || HELPER_TEAM_ID : HELPER_TEAM_ID,
        expectedBuildId,
        allowUnsignedLocalDev: options.allowUnsignedDistribution === true ? true : isUnsignedHelperLocalDevRequested(env)
    };
}
export function resolveCuaHelperRuntimeVersion(options = {}) {
    const env = options.env ?? process.env;
    const localDevelopmentRuntime = options.localDevelopmentRuntime ?? isCuaLocalDevelopmentRuntime(env);
    // Drora 有意分歧（version）：显式注入的随包 Helper 版本优先；缺省才回退构建期 ZCODE_VERSION。
    if (!localDevelopmentRuntime)
        return options.explicitVersion?.trim() || ZCODE_VERSION;
    return options.explicitVersion?.trim() || env.ZCODE_CUA_HELPER_VERSION?.trim() || void 0;
}
export function resolveExpectedCuaHelperBuildId(env = process.env, embeddedBuildId = ZCODE_CUA_HELPER_BUILD_ID) {
    const runtimeOverride = isCuaLocalDevelopmentRuntime(env) ? env.ZCODE_CUA_HELPER_BUILD_ID?.trim() : void 0;
    return normalizeHelperBuildId(embeddedBuildId.trim() || runtimeOverride);
}
export function createCuaHelperInstaller(options = {}) {
    const plan = options.plan ?? resolveCuaHelperInstallPlan({
        env: options.env,
        bundledAppPath: options.bundledAppPath,
        // Drora 有意分歧（passthrough）：桌面包装层从随包 .app 的 Info.plist 读出的真实构建身份，与路线 A 放行
        embeddedBuildId: options.embeddedBuildId,
        version: options.version,
        ...(options.allowUnsignedDistribution === true ? { allowUnsignedDistribution: true } : {})
    });
    const context = {
        plan,
        logger: options.logger,
        dependencies: {
            downloadFile: defaultDownloadFile,
            extractZip: defaultExtractZip,
            clearQuarantine: defaultClearQuarantine,
            acquireInstallLease: acquireMacOSCuaHelperInstallLease,
            ...defaultCuaHelperVerifierDependencies,
            ...options.dependencies
        }
    };
    return {
        ensureInstalled: () => ensureCuaHelperInstalledSingleFlight(context),
        verifyInstalled: async (appPath, verifyOptions) => {
            await verifyCuaHelperBundle(appPath, context.plan, context.dependencies, verifyOptions);
        }
    };
}
export function currentUid() {
    return typeof process.getuid === "function" ? process.getuid() : void 0;
}
export function assertOwnedSecureDirectory(directoryPath, directoryStat) {
    const uid = currentUid();
    if (directoryStat.isSymbolicLink() || !directoryStat.isDirectory() || uid !== void 0 && directoryStat.uid !== uid || (Number(directoryStat.mode) & 18) !== 0) {
        throw new CuaHelperError("install_failed", `Refusing insecure Drora Computer Use install-lock directory ${directoryPath}; it must be a real owner-controlled directory without group/other write access`);
    }
}
export function assertOwnedSecureLockFile(lockPath, lockStat) {
    const uid = currentUid();
    if (lockStat.isSymbolicLink() || !lockStat.isFile() || lockStat.nlink !== 1 || uid !== void 0 && lockStat.uid !== uid || (Number(lockStat.mode) & 511) !== 384) {
        throw new CuaHelperError("install_failed", `Refusing insecure Drora Computer Use install lock ${lockPath}; it must be a real owner-only regular file with exactly one link`);
    }
}
export function isLockContendedError(error622) {
    const code = error622?.code;
    return code === "EAGAIN" || code === "EWOULDBLOCK";
}
export async function prepareHelperInstallLockFile(installRoot) {
    const canonicalRoot = await realpath(installRoot).catch((error622) => {
        throw new CuaHelperError("install_failed", `Cannot resolve Drora Computer Use install-lock directory ${installRoot}: ${formatErrorMessage(error622)}`, { cause: error622 });
    });
    assertOwnedSecureDirectory(installRoot, await lstat(installRoot));
    const lockPath = join(installRoot, HELPER_INSTALL_LOCK_FILE);
    const lockOpenFlags = fsConstants.O_RDWR | fsConstants.O_NOFOLLOW | O_EXLOCK | fsConstants.O_NONBLOCK;
    let handle;
    try {
        handle = await open(lockPath, fsConstants.O_CREAT | fsConstants.O_EXCL | lockOpenFlags, 384);
    }
    catch (error622) {
        if (error622.code !== "EEXIST") {
            throw new CuaHelperError("install_failed", `Cannot create Drora Computer Use install lock ${lockPath}: ${formatErrorMessage(error622)}`, { cause: error622 });
        }
        try {
            assertOwnedSecureLockFile(lockPath, await lstat(lockPath));
            handle = await open(lockPath, lockOpenFlags);
        }
        catch (openError) {
            if (isLockContendedError(openError)) {
                throw new HelperInstallLockContendedError(lockPath);
            }
            throw new CuaHelperError("install_failed", `Refusing unsafe Drora Computer Use install lock ${lockPath}: ${formatErrorMessage(openError)}`, { cause: openError });
        }
    }
    try {
        const [handleStat, pathStat, canonicalLockPath] = await Promise.all([
            handle.stat(),
            lstat(lockPath),
            realpath(lockPath)
        ]);
        assertOwnedSecureLockFile(lockPath, handleStat);
        assertOwnedSecureLockFile(lockPath, pathStat);
        if (canonicalLockPath !== join(canonicalRoot, HELPER_INSTALL_LOCK_FILE) || handleStat.dev !== pathStat.dev || handleStat.ino !== pathStat.ino) {
            throw new CuaHelperError("install_failed", `Drora Computer Use install lock changed while it was being opened: ${lockPath}`);
        }
        return {
            lockPath,
            identity: { device: pathStat.dev, inode: pathStat.ino },
            handle
        };
    }
    catch (error622) {
        await handle.close();
        throw error622;
    }
}
export function assertInstallLeaseDescriptorHeld(prepared, released) {
    if (released) {
        throw new CuaHelperError("install_failed", "Drora Computer Use install lease has already been released");
    }
    try {
        const descriptorStat = fstatSync(prepared.handle.fd);
        const pathStat = lstatSync(prepared.lockPath);
        assertOwnedSecureLockFile(prepared.lockPath, descriptorStat);
        assertOwnedSecureLockFile(prepared.lockPath, pathStat);
        if (descriptorStat.dev !== prepared.identity.device || descriptorStat.ino !== prepared.identity.inode || pathStat.dev !== prepared.identity.device || pathStat.ino !== prepared.identity.inode) {
            throw new CuaHelperError("install_failed", `Drora Computer Use install lock changed while its lease was held: ${prepared.lockPath}`);
        }
    }
    catch (error622) {
        if (error622 instanceof CuaHelperError)
            throw error622;
        throw new CuaHelperError("install_failed", `Drora Computer Use install lease is no longer verifiable: ${formatErrorMessage(error622)}`, { cause: error622 });
    }
}
export function delayWithAbort(ms, signal) {
    return new Promise((resolveDelay, rejectDelay) => {
        const onAbort = () => {
            clearTimeout(timer);
            rejectDelay(installLeaseAbortedError());
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolveDelay();
        }, ms);
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}
export function installLeaseAbortedError() {
    return new CuaHelperError("install_failed", "Drora Computer Use install lease acquisition was aborted");
}
export async function acquireLockedInstallLockFile(installRoot, waitTimeoutMs, signal) {
    const deadline = Date.now() + waitTimeoutMs;
    for (;;) {
        if (signal?.aborted)
            throw installLeaseAbortedError();
        try {
            return await prepareHelperInstallLockFile(installRoot);
        }
        catch (error622) {
            if (!(error622 instanceof HelperInstallLockContendedError))
                throw error622;
            if (Date.now() >= deadline) {
                throw new CuaHelperError("install_failed", `Failed to acquire Drora Computer Use install lease: timed out after ${waitTimeoutMs}ms; ${error622.message}`, { cause: error622 });
            }
            await delayWithAbort(HELPER_INSTALL_LOCK_RETRY_INTERVAL_MS, signal);
        }
    }
}
export async function acquireMacOSCuaHelperInstallLease(plan, options = {}) {
    if (process.platform !== "darwin") {
        throw new CuaHelperError("install_failed", `Drora Computer Use install lease requires macOS (O_EXLOCK); got ${process.platform}`);
    }
    if (options.signal?.aborted)
        throw installLeaseAbortedError();
    const waitTimeoutMs = typeof options.waitTimeoutMs === "number" && Number.isFinite(options.waitTimeoutMs) && options.waitTimeoutMs > 0 ? options.waitTimeoutMs : HELPER_INSTALL_LOCK_WAIT_MS;
    const prepared = await acquireLockedInstallLockFile(plan.installRoot, waitTimeoutMs, options.signal);
    try {
        await options.faultInjection?.afterLockFilePrepared?.(prepared.lockPath);
        const lockedStat = await lstat(prepared.lockPath);
        assertOwnedSecureLockFile(prepared.lockPath, lockedStat);
        if (lockedStat.dev !== prepared.identity.device || lockedStat.ino !== prepared.identity.inode) {
            throw new CuaHelperError("install_failed", `Drora Computer Use install lock changed before its lease was used: ${prepared.lockPath}`);
        }
    }
    catch (error622) {
        await prepared.handle.close().catch(() => {
        });
        if (error622 instanceof CuaHelperError)
            throw error622;
        throw new CuaHelperError("install_failed", `Failed to acquire Drora Computer Use install lease: ${formatErrorMessage(error622)}`, { cause: error622 });
    }
    let released = false;
    let releasePromise;
    return {
        assertHeld() {
            assertInstallLeaseDescriptorHeld(prepared, released);
        },
        release() {
            releasePromise ??= (async () => {
                if (released)
                    return;
                await prepared.handle.close();
                released = true;
            })();
            return releasePromise;
        }
    };
}
export function ensureCuaHelperInstalledSingleFlight(context) {
    const key = resolve(context.plan.appPath);
    const existing = helperInstallInFlight.get(key);
    if (existing)
        return existing;
    const operation = (async () => {
        await mkdir(context.plan.installRoot, { recursive: true, mode: 448 });
        const lease = await context.dependencies.acquireInstallLease(context.plan);
        try {
            lease.assertHeld();
            return await ensureCuaHelperInstalledUnderLease(context, lease);
        }
        finally {
            await lease.release();
        }
    })();
    const tracked = operation.finally(() => {
        if (helperInstallInFlight.get(key) === tracked)
            helperInstallInFlight.delete(key);
    });
    helperInstallInFlight.set(key, tracked);
    return tracked;
}
export async function ensureCuaHelperInstalledUnderLease(context, lease) {
    const { plan, logger, dependencies } = context;
    lease.assertHeld();
    if (existsSync(plan.appPath)) {
        try {
            const installedVerification = await verifyCuaHelperBundle(plan.appPath, plan, dependencies);
            const refreshLocalDevBundle = await shouldRefreshLocalDevBundledHelper(plan, installedVerification.bundleInfo.executableName);
            if (refreshLocalDevBundle) {
                logger?.info(void 0, `local bundled cua helper payload changed; replacing ${plan.appPath}`);
            }
            else {
                lease.assertHeld();
                await clearHelperQuarantine(plan.appPath, context);
                try {
                    await writeInstallMeta(plan, installedVerification);
                }
                catch (error622) {
                    logger?.warn(void 0, `verified installed cua helper but failed to refresh install metadata: ${formatErrorMessage(error622)}`);
                }
                logger?.info(void 0, plan.allowUnsignedLocalDev ? `local unsigned cua helper ${plan.version} already installed at ${plan.appPath}` : `cua helper ${plan.version} already installed at ${plan.appPath}`);
                return plan.appPath;
            }
        }
        catch (error622) {
            if (plan.allowUnsignedLocalDev && plan.source.kind !== "bundled") {
                throw new CuaHelperError("verification_failed", `Local unsigned Drora Computer Use.app failed dev verification: ${formatErrorMessage(error622)}. Rebuild and reinstall it at ${plan.appPath}, or unset ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL for the signed release path.`, { cause: error622 });
            }
            logger?.warn(void 0, `installed cua helper is not usable, reinstalling: ${formatErrorMessage(error622)}`);
        }
    }
    if (plan.allowUnsignedLocalDev && plan.source.kind !== "bundled") {
        throw new CuaHelperError("helper_missing", `Local unsigned Drora Computer Use.app is not installed at ${plan.appPath}. Build the Helper locally and copy it there, or unset ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL for the signed release installer.`);
    }
    const workDir = await mkdtemp(join(plan.installRoot, ".cua-helper-install-"));
    try {
        const stagedAppPath = plan.source.kind === "bundled" ? await stageBundledHelperApp(plan.source.appPath, workDir) : await stageDownloadedHelperApp(context, workDir, plan.source);
        const verification = await verifyCuaHelperBundle(stagedAppPath, plan, dependencies);
        lease.assertHeld();
        await promoteHelperApp(stagedAppPath, plan.appPath);
        lease.assertHeld();
        await clearHelperQuarantine(plan.appPath, context);
        try {
            await writeInstallMeta(plan, verification);
        }
        catch (error622) {
            logger?.warn(void 0, `installed cua helper but failed to write install metadata: ${formatErrorMessage(error622)}`);
        }
        logger?.info(void 0, `installed cua helper ${plan.version} at ${plan.appPath}`);
        return plan.appPath;
    }
    finally {
        await rm(workDir, { recursive: true, force: true });
    }
}
export async function localDevPayloadTreeChanged(installedRoot, bundledRoot) {
    const readEntries = async (root) => {
        try {
            return await readdir(root, { withFileTypes: true });
        }
        catch {
            return null;
        }
    };
    const [installedEntries, bundledEntries] = await Promise.all([
        readEntries(installedRoot),
        readEntries(bundledRoot)
    ]);
    if (installedEntries === null || bundledEntries === null) {
        return installedEntries !== bundledEntries;
    }
    const installedByName = new Map(installedEntries.map((entry) => [entry.name, entry]));
    const bundledByName = new Map(bundledEntries.map((entry) => [entry.name, entry]));
    if (installedByName.size !== bundledByName.size)
        return true;
    for (const [name, bundledEntry] of bundledByName) {
        const installedEntry = installedByName.get(name);
        if (!installedEntry)
            return true;
        const installedPath = join(installedRoot, name);
        const bundledPath = join(bundledRoot, name);
        if (bundledEntry.isDirectory() !== installedEntry.isDirectory())
            return true;
        if (bundledEntry.isSymbolicLink() !== installedEntry.isSymbolicLink())
            return true;
        if (bundledEntry.isDirectory()) {
            if (await localDevPayloadTreeChanged(installedPath, bundledPath))
                return true;
            continue;
        }
        if (bundledEntry.isSymbolicLink()) {
            const [installedTarget, bundledTarget] = await Promise.all([
                readlink(installedPath),
                readlink(bundledPath)
            ]);
            if (installedTarget !== bundledTarget)
                return true;
            continue;
        }
        const [installed, bundled] = await Promise.all([
            readFile(installedPath),
            readFile(bundledPath)
        ]);
        if (!installed.equals(bundled))
            return true;
    }
    return false;
}
export async function shouldRefreshLocalDevBundledHelper(plan, executableName) {
    if (!plan.allowUnsignedLocalDev || plan.source.kind !== "bundled" || !executableName) {
        return false;
    }
    const relativePayloads = [
        ["Contents", "MacOS", executableName],
        ...LOCAL_DEV_RUNTIME_PAYLOAD_PATHS
    ];
    for (const relativePath of relativePayloads) {
        const installedPath = join(plan.appPath, ...relativePath);
        const bundledPath = join(plan.source.appPath, ...relativePath);
        try {
            const [installed, bundled] = await Promise.all([
                readFile(installedPath),
                readFile(bundledPath)
            ]);
            if (!installed.equals(bundled))
                return true;
        }
        catch {
            return true;
        }
    }
    return localDevPayloadTreeChanged(join(plan.appPath, "Contents", "Resources"), join(plan.source.appPath, "Contents", "Resources"));
}
export async function stageBundledHelperApp(bundledAppPath, workDir) {
    if (!existsSync(bundledAppPath)) {
        throw new CuaHelperError("helper_missing", `Bundled Drora Computer Use.app is missing at ${bundledAppPath}`);
    }
    const stagedAppPath = join(workDir, HELPER_APP_NAME);
    await cp(bundledAppPath, stagedAppPath, {
        recursive: true,
        errorOnExist: true,
        preserveTimestamps: true
    }).catch((error622) => {
        throw new CuaHelperError("install_failed", `Failed to stage bundled Drora Computer Use.app: ${formatErrorMessage(error622)}`, { cause: error622 });
    });
    return stagedAppPath;
}
export async function stageDownloadedHelperApp(context, workDir, source) {
    const { plan, logger, dependencies } = context;
    logger?.info(void 0, `installing local-development cua helper ${plan.version} ${plan.platformKey} from ${redactHelperDownloadUrl(source.url)}`);
    const archivePath = join(workDir, source.fileName);
    const extractDir = join(workDir, "extract");
    await dependencies.downloadFile(source.url, archivePath).catch((error622) => {
        const redactedUrl = redactHelperDownloadUrl(source.url);
        const detail = formatErrorMessage(error622).split(source.url).join(redactedUrl);
        throw new CuaHelperError("download_failed", `Failed to download Drora Computer Use from ${redactedUrl}: ${detail}`, { cause: error622 });
    });
    await mkdir(extractDir, { recursive: true });
    await dependencies.extractZip(archivePath, extractDir).catch((error622) => {
        throw new CuaHelperError("install_failed", `Failed to extract Drora Computer Use archive ${archivePath}: ${formatErrorMessage(error622)}`, { cause: error622 });
    });
    const stagedAppPath = await findHelperAppRecursively(extractDir);
    if (!stagedAppPath) {
        throw new CuaHelperError("install_failed", `Drora Computer Use archive did not contain ${HELPER_APP_NAME}`);
    }
    return stagedAppPath;
}
export function resolveCuaHelperDownloadBaseUrl(version22, buildId, env) {
    const explicit = env.ZCODE_CUA_HELPER_DOWNLOAD_BASE_URL?.trim();
    if (explicit) {
        return explicit.replace(/\/+$/, "");
    }
    const versionRoot = `${resolveIntranetDepsBaseUrl(env)}/zcode-cua-helper-${version22}`;
    return buildId ? `${versionRoot}/${buildId}` : versionRoot;
}
export function normalizeHelperBuildId(raw) {
    const buildId = raw?.trim();
    if (!buildId)
        return null;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(buildId)) {
        throw new CuaHelperError("install_failed", "ZCODE_CUA_HELPER_BUILD_ID must use 1-128 ASCII letters, digits, dots, underscores, or hyphens");
    }
    return buildId;
}
export function normalizeHelperPlatform(raw) {
    switch (raw.toLowerCase()) {
        case "mac":
        case "macos":
        case "osx":
        case "darwin":
            return "darwin";
        default:
            return raw;
    }
}
export function normalizeHelperArch(raw) {
    switch (raw.toLowerCase()) {
        case "aarch64":
        case "arm64":
            return "arm64";
        case "amd64":
        case "x86_64":
        case "x64":
            return "x64";
        default:
            throw new CuaHelperError("install_failed", `Unsupported Drora Computer Use arch: ${raw}`);
    }
}
export function assertSafeHelperDownloadUrl(rawUrl) {
    let parsed;
    try {
        parsed = new URL(rawUrl);
    }
    catch {
        throw new CuaHelperError("download_failed", `invalid Drora Computer Use download URL: ${redactHelperDownloadUrl(rawUrl)}`);
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new CuaHelperError("download_failed", `refusing to download Drora Computer Use over unsupported scheme "${parsed.protocol}" (only http/https are allowed)`);
    }
}
export async function defaultDownloadFile(url22, destinationPath) {
    assertSafeHelperDownloadUrl(url22);
    const timeoutMs = resolveDownloadTimeoutMs(process.env);
    const controller = new AbortController();
    const timeout = setTimeout(() => {
        controller.abort(new Error(`download timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timeout.unref?.();
    try {
        const response = await fetch(url22, {
            redirect: "follow",
            signal: controller.signal
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} ${response.statusText}`);
        }
        if (!response.body) {
            throw new Error("empty response body");
        }
        const maxBytes = resolveMaxDownloadBytes(process.env);
        const declaredLength = Number(response.headers.get("content-length"));
        if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
            throw new Error(`Drora Computer Use download declares ${declaredLength} bytes, exceeding max ${maxBytes}`);
        }
        await pipeline(Readable.fromWeb(response.body), createDownloadSizeLimiter(maxBytes), createWriteStream(destinationPath));
    }
    catch (error622) {
        if (controller.signal.aborted) {
            throw new Error(`download timed out after ${timeoutMs}ms`, {
                cause: error622
            });
        }
        throw error622;
    }
    finally {
        clearTimeout(timeout);
    }
}
export function resolveDownloadTimeoutMs(env) {
    const raw = env[HELPER_DOWNLOAD_TIMEOUT_ENV]?.trim();
    if (!raw)
        return DEFAULT_HELPER_DOWNLOAD_TIMEOUT_MS;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_HELPER_DOWNLOAD_TIMEOUT_MS;
}
export function compareHelperVersions(a, b) {
    const parse32 = (v) => v.trim().split(/[.+-]/u).map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
    });
    const pa = parse32(a);
    const pb = parse32(b);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i += 1) {
        const da = pa[i] ?? 0;
        const db = pb[i] ?? 0;
        if (da !== db)
            return da > db ? 1 : -1;
    }
    return 0;
}
export function redactHelperDownloadUrl(rawUrl) {
    try {
        const url22 = new URL(rawUrl);
        url22.username = "";
        url22.password = "";
        url22.search = "";
        url22.hash = "";
        return url22.toString();
    }
    catch {
        const withoutQuery = rawUrl.split(/[?#]/u)[0] ?? rawUrl;
        const segments = withoutQuery.split("/");
        return segments[segments.length - 1] || "<redacted-url>";
    }
}
export function isUnsafeZipEntryName(name) {
    if (name.length === 0 || name.includes("\0"))
        return true;
    if (name.startsWith("/") || name.startsWith("\\") || /^[A-Za-z]:[\\/]/.test(name))
        return true;
    const segments = name.split(/[\\/]/u);
    return segments.some((segment) => segment === "..");
}
export async function assertSafeZipArchiveEntries(archivePath) {
    const { stdout } = await execFileText(MACOS_SYSTEM_COMMANDS.unzip, [
        "-Z1",
        archivePath
    ]);
    const entries = stdout.split("\n").map((line) => line.replace(/\r$/u, "")).filter((line) => line.length > 0);
    for (const entry of entries) {
        if (isUnsafeZipEntryName(entry)) {
            throw new CuaHelperError("install_failed", `refusing to extract Computer Use Helper archive: unsafe zip entry path ${JSON.stringify(entry)}`);
        }
    }
}
export async function assertNoSymlinkEscape(destinationDir) {
    const root = await realpath(destinationDir);
    const withinRoot = (target) => target === root || target.startsWith(`${root}${sep}`);
    const stack = [destinationDir];
    while (stack.length > 0) {
        const dir = stack.pop();
        const entries = await readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
            const fullPath = join(dir, entry.name);
            if (entry.isSymbolicLink()) {
                const linkTarget = await readlink(fullPath);
                const resolvedTarget = resolve(dir, linkTarget);
                if (!withinRoot(resolvedTarget)) {
                    throw new CuaHelperError("install_failed", `refusing extracted Computer Use Helper: symlink escapes staging (${fullPath} -> ${linkTarget})`);
                }
            }
            else if (entry.isDirectory()) {
                stack.push(fullPath);
            }
        }
    }
}
export async function defaultExtractZip(archivePath, destinationDir) {
    await assertSafeZipArchiveEntries(archivePath);
    await execFileText(MACOS_SYSTEM_COMMANDS.ditto, [
        "-x",
        "-k",
        archivePath,
        destinationDir
    ]);
    await assertNoSymlinkEscape(destinationDir);
}
export async function defaultClearQuarantine(appPath) {
    if (process.platform !== "darwin")
        return;
    await execFileText(MACOS_SYSTEM_COMMANDS.xattr, [
        "-dr",
        "com.apple.quarantine",
        appPath
    ]).catch((error622) => {
        const message = formatErrorMessage(error622);
        if (/No such xattr|No such file|No such file or directory|not found/iu.test(message)) {
            return;
        }
        throw error622;
    });
}
export async function clearHelperQuarantine(appPath, context) {
    await context.dependencies.clearQuarantine(appPath).catch((error622) => {
        context.logger?.warn(void 0, `cua helper installed and verified, but quarantine cleanup failed: ${formatErrorMessage(error622)}`);
    });
}
export async function findHelperAppRecursively(rootDir) {
    const entries = await readdir(rootDir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = join(rootDir, entry.name);
        if (!entry.isDirectory())
            continue;
        if (entry.name === HELPER_APP_NAME)
            return fullPath;
        const nested = await findHelperAppRecursively(fullPath);
        if (nested)
            return nested;
    }
    return null;
}
export async function promoteHelperApp(stagedAppPath, finalAppPath) {
    const installRoot = dirname(finalAppPath);
    await mkdir(installRoot, { recursive: true });
    const backupPath = join(installRoot, `.${HELPER_APP_NAME}.backup-${process.pid}-${Date.now()}`);
    let hasBackup = false;
    if (existsSync(finalAppPath)) {
        await rm(backupPath, { recursive: true, force: true });
        await rename(finalAppPath, backupPath);
        hasBackup = true;
    }
    try {
        await rename(stagedAppPath, finalAppPath);
    }
    catch (error622) {
        if (hasBackup) {
            await rm(finalAppPath, { recursive: true, force: true });
            await rename(backupPath, finalAppPath);
        }
        throw new CuaHelperError("install_failed", `Failed to promote ${HELPER_APP_NAME} into ${finalAppPath}: ${formatErrorMessage(error622)}`, { cause: error622 });
    }
    if (hasBackup) {
        await rm(backupPath, { recursive: true, force: true });
    }
}
export async function writeInstallMeta(plan, verification) {
    await writeFile(join(plan.installRoot, HELPER_META_FILE), `${JSON.stringify({
        provider: "zcode-cua-helper",
        version: plan.version,
        buildId: verification.bundleInfo.buildId,
        platform: plan.platformKey,
        source: plan.source.kind === "bundled" ? "bundled:zcode-app" : redactHelperDownloadUrl(plan.source.url),
        bundleId: verification.bundleInfo.bundleId,
        // App 目录名与打包时 CFBundleDisplayName 同源（stable/dev 独立）；写入安装 metadata 后，权限
        // hot poll 不再每次同步 fork PlistBuddy 阻塞 host event loop。
        displayName: basename(plan.appPath, ".app"),
        teamIdentifier: verification.codesign?.teamIdentifier ?? null,
        verificationMode: verification.mode,
        releaseEligible: verification.releaseEligible
    }, null, 2)}
`, "utf8");
}
