import { createCuaHelperInstaller } from "./helperInstaller.js";
import { defaultCuaHelperVerifierDependencies } from "./helperVerifier.js"; // oxlint-disable-file
export function normalizeCuaHelperArch(e) {
    switch (e.trim().toLowerCase()) {
        case "amd64":
        case "x86_64":
        case "x64":
            return "x64";
        case "aarch64":
        case "arm64":
            return "arm64";
        default:
            return e.trim();
    }
}
normalizeCuaHelperArch;
export function normalizeCuaHelperArchs(e) {
    return [...new Set(e.map(normalizeCuaHelperArch).filter(Boolean))];
}
normalizeCuaHelperArchs;
export function canonicalizeCuaHelperInstallerOptions(e) {
    let t = e.dependencies?.readExecutableArchs ?? defaultCuaHelperVerifierDependencies.readExecutableArchs;
    return {
        ...e,
        dependencies: {
            ...e.dependencies,
            readExecutableArchs: async (n) => normalizeCuaHelperArchs(await t(n)),
        },
    };
}
canonicalizeCuaHelperInstallerOptions;
export function createCanonicalCuaHelperInstaller(e, t = createCuaHelperInstaller) {
    return t(canonicalizeCuaHelperInstallerOptions(e));
}
