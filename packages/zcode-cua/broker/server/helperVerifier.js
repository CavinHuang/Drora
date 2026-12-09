// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/src/broker/server/helperVerifier.ts；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。
import { existsSync } from "node:fs";
import { join } from "node:path";
import { HELPER_APP_NAME } from "../helperConstants.js";
import { CuaHelperError } from "../helperErrors.js";
import { execFileText } from "./execFileHelpers.js";
import { readMachoArchNames } from "./machoArchs.js";
import { MACOS_SYSTEM_COMMANDS } from "./macosSystemCommands.js";
export const DEFAULT_CUA_LAUNCHER_BUNDLE_ID = "dev.zcode.app";
export const PREVIEW_CUA_LAUNCHER_BUNDLE_ID = "dev.zcode.app.preview";
export const DEFAULT_CUA_LAUNCHER_BUNDLE_IDS = Object.freeze([
    DEFAULT_CUA_LAUNCHER_BUNDLE_ID,
    PREVIEW_CUA_LAUNCHER_BUNDLE_ID
]);
export const defaultCuaHelperVerifierDependencies = {
    readBundleInfo: defaultReadBundleInfo,
    // 绝不能换回 `lipo -archs`：/usr/bin/lipo 是 Xcode CLT shim，用户升级 macOS 大版本后 CLT
    // 失效即报 xcrun error，arch 校验先于 codesign/spctl 抛 verification_failed，Helper 永不
    // 启动（工单 ZCT-2100530104986714112）。宿主自读 Mach-O header 无外部依赖。
    readExecutableArchs: readMachoArchNames,
    verifyCodeSignature: defaultVerifyCodeSignature,
    inspectCodesignDetails: defaultInspectCodesignDetails,
    assessGatekeeper: defaultAssessGatekeeper
};
export function canonicalizeCuaHelperArch(raw) {
    const arch = raw.trim();
    switch (arch.toLowerCase()) {
        case "x64":
        case "x86_64":
        case "x86_64h":
        case "amd64":
            return "x64";
        case "arm64":
        case "aarch64":
            return "arm64";
        default:
            return arch;
    }
}
export async function verifyCuaHelperBundle(appPath, plan, dependencies, options = {}) {
    const bundleInfo = await dependencies.readBundleInfo(appPath);
    if (bundleInfo.bundleId !== plan.expectedBundleId) {
        throw new CuaHelperError("verification_failed", `${HELPER_APP_NAME} bundle id ${bundleInfo.bundleId ?? "<missing>"} does not match ${plan.expectedBundleId}`);
    }
    const expectedVersion = plan.source.kind === "bundled" ? void 0 : plan.version;
    if (!isExpectedHelperVersion(bundleInfo, expectedVersion)) {
        throw new CuaHelperError("verification_failed", describeHelperVersionMismatch(bundleInfo, plan.version));
    }
    if (plan.expectedBuildId && bundleInfo.buildId !== plan.expectedBuildId) {
        throw new CuaHelperError("verification_failed", `${HELPER_APP_NAME} build id ${bundleInfo.buildId ?? "<missing>"} does not match ${plan.expectedBuildId}`);
    }
    if (!bundleInfo.executableName) {
        throw new CuaHelperError("verification_failed", `${HELPER_APP_NAME} Info.plist is missing CFBundleExecutable`);
    }
    const executablePath = join(appPath, "Contents", "MacOS", bundleInfo.executableName);
    const archs = await dependencies.readExecutableArchs(executablePath);
    if (!archs.some((arch) => canonicalizeCuaHelperArch(arch) === plan.arch)) {
        throw new CuaHelperError("verification_failed", `${HELPER_APP_NAME} executable archs [${archs.join(", ") || "<none>"}] do not include ${plan.arch}`);
    }
    if (plan.allowUnsignedLocalDev) {
        const codesign2 = await inspectCodesignDetailsBestEffort(appPath, dependencies);
        return {
            bundleInfo,
            codesign: codesign2,
            releaseEligible: false,
            mode: "local_dev_unsigned"
        };
    }
    await dependencies.verifyCodeSignature(appPath);
    const codesign = await dependencies.inspectCodesignDetails(appPath);
    if (codesign.adHoc || !codesign.teamIdentifier) {
        throw new CuaHelperError("verification_failed", `${HELPER_APP_NAME} is not signed with a stable Apple TeamIdentifier`);
    }
    if (!plan.expectedTeamIdentifier) {
        throw new CuaHelperError("verification_failed", `${HELPER_APP_NAME} release verification requires a pinned Apple TeamIdentifier; refusing to trust an unpinned signing team as the TCC owner`);
    }
    if (codesign.teamIdentifier !== plan.expectedTeamIdentifier) {
        throw new CuaHelperError("verification_failed", `${HELPER_APP_NAME} TeamIdentifier ${codesign.teamIdentifier} does not match ${plan.expectedTeamIdentifier}`);
    }
    if (!options.skipGatekeeperAssessment) {
        await dependencies.assessGatekeeper(appPath);
    }
    return { bundleInfo, codesign, releaseEligible: true, mode: "release" };
}
export async function inspectCodesignDetailsBestEffort(appPath, dependencies) {
    try {
        return await dependencies.inspectCodesignDetails(appPath);
    }
    catch {
        return null;
    }
}
export async function defaultReadBundleInfo(appPath) {
    const plistPath = join(appPath, "Contents", "Info.plist");
    const { stdout } = await execFileText(MACOS_SYSTEM_COMMANDS.plist, [
        "-convert",
        "json",
        "-o",
        "-",
        plistPath
    ]);
    const plist = JSON.parse(stdout);
    return {
        bundleId: readString(plist.CFBundleIdentifier),
        version: readString(plist.CFBundleShortVersionString),
        buildVersion: readString(plist.CFBundleVersion),
        executableName: readString(plist.CFBundleExecutable),
        buildId: readString(plist.ZCodeCUAHelperBuildId)
    };
}
export async function defaultVerifyCodeSignature(appPath) {
    await execFileText(MACOS_SYSTEM_COMMANDS.codesign, [
        "--verify",
        "--deep",
        "--strict",
        appPath
    ]);
}
export async function defaultInspectCodesignDetails(appPath) {
    const { stdout, stderr } = await execFileText(MACOS_SYSTEM_COMMANDS.codesign, ["-dv", "--verbose=4", appPath]);
    const rawOutput = `${stdout}
${stderr}`;
    const teamIdentifier = rawOutput.match(/^TeamIdentifier=(.+)$/mu)?.[1]?.trim() || null;
    const authorities = [...rawOutput.matchAll(/^Authority=(.+)$/gmu)].map((match) => match[1]?.trim()).filter((authority) => Boolean(authority));
    return {
        teamIdentifier: teamIdentifier === "not set" ? null : teamIdentifier,
        authorities,
        rawOutput,
        adHoc: /^Signature=adhoc$/mu.test(rawOutput)
    };
}
export async function defaultAssessGatekeeper(appPath) {
    if (existsSync(MACOS_SYSTEM_COMMANDS.syspolicyCheck)) {
        await execFileText(MACOS_SYSTEM_COMMANDS.syspolicyCheck, [
            "distribution",
            appPath
        ]);
        return;
    }
    await execFileText(MACOS_SYSTEM_COMMANDS.spctl, [
        "-a",
        "-vv",
        "-t",
        "exec",
        appPath
    ]);
}
export function isExpectedHelperVersion(bundleInfo, expectedVersion) {
    if (expectedVersion === void 0)
        return true;
    return bundleInfo.version === expectedVersion && bundleInfo.buildVersion === expectedVersion;
}
export function describeHelperVersionMismatch(bundleInfo, expectedVersion) {
    const shortVersion = bundleInfo.version ?? "<missing>";
    const buildVersion = bundleInfo.buildVersion ?? "<missing>";
    return `${HELPER_APP_NAME} version mismatch: expected short/build ${expectedVersion}, got short ${shortVersion}, build ${buildVersion}`;
}
export function readString(value) {
    return typeof value === "string" && value.trim() ? value.trim() : null;
}
