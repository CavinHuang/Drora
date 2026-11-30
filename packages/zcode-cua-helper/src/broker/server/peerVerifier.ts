// oxlint-disable-file
// 还原自原版 helper SEA payload（未混淆 esbuild bundle，模块边界注释保留原始路径）。
// broker 对端校验（2026-11-10 R10 认证模型换代逐字还原，官方 3.17.2 SEA
// createPeerVerifier @ 85656175）：verifyPeer 返回 **verdict 对象**
// （{ok:true, pid, parentPid, teamIdentifier?, identifier?}）供 authenticate 的
// presentation 角色门复核；false=拒连。uid 门 → dev 逃生 → audit_token 签名门 →
// 父进程签名门，全部 fail-closed。旧血统（3.11.2 形态）的 launcher 祖先链布尔版
// 一并退役——官方 3.14.3 起 peer 校验即签名门模型，launcher 归责只保留在
// presentation 资格（isPresentationPeerEligible 的世系回溯，官方在 helperVerifier.js）里。
// 模块边界与官方一致（peerVerifier.js @85655250 只有 createPeerVerifier / formatError /
// isLauncherTrustedZCode 三件；presentation 资格三件 2026-11-26 归位到 helperVerifier.ts）。

export function createPeerVerifier(options) {
  return (socket) => {
    const cred = options.resolvePeerCredentials(socket);
    if (!cred) {
      options.logger?.warn(
        void 0,
        "cua broker verifyPeer: peer credentials unavailable; rejecting",
      );
      return false;
    }
    if (cred.uid !== options.currentUid) {
      options.logger?.warn(
        void 0,
        `cua broker verifyPeer: peer uid ${cred.uid} != ${options.currentUid}; rejecting`,
      );
      return false;
    }
    if (options.allowSameUidExternalPeerLocalDev === true) {
      return { ok: true, pid: cred.pid, parentPid: null };
    }
    if (!cred.auditToken || cred.auditToken.byteLength === 0) {
      options.logger?.warn(
        void 0,
        `cua broker verifyPeer: peer pid ${cred.pid} delivered no audit_token; rejecting`,
      );
      return false;
    }
    let summary = null;
    if (options.describePeer) {
      try {
        summary = options.describePeer(cred.auditToken);
      } catch {
        summary = null;
      }
    }
    const forensic = `pid=${cred.pid} team=${summary?.teamIdentifier ?? "?"} identifier=${summary?.identifier ?? "?"}`;
    let senderSigned = false;
    try {
      senderSigned = options.verifyPeerCodeSignature(cred.auditToken) === true;
    } catch (error51) {
      options.logger?.warn(
        void 0,
        `cua broker verifyPeer: audit_token code-sig check threw (${formatError(error51)}); rejecting`,
      );
      return false;
    }
    if (!senderSigned) {
      options.logger?.warn(
        void 0,
        `cua broker verifyPeer: peer is not signed by an allowed Team (${forensic}); rejecting`,
      );
      return false;
    }
    const parentPid = options.resolveResponsibleOrParentPid(cred.pid);
    if (parentPid === null || !Number.isInteger(parentPid) || parentPid <= 1 || parentPid === cred.pid) {
      options.logger?.warn(
        void 0,
        `cua broker verifyPeer: peer has no verifiable responsible/parent process (${forensic} parent=${String(parentPid)}); rejecting`,
      );
      return false;
    }
    let parentSigned = false;
    try {
      parentSigned = options.verifyProcessCodeSignature(parentPid) === true;
    } catch (error51) {
      options.logger?.warn(
        void 0,
        `cua broker verifyPeer: parent pid ${parentPid} code-sig check threw (${formatError(error51)}); rejecting`,
      );
      return false;
    }
    if (!parentSigned) {
      options.logger?.warn(
        void 0,
        `cua broker verifyPeer: parent pid ${parentPid} is not signed by an allowed Team (${forensic}); rejecting`,
      );
      return false;
    }
    return {
      ok: true,
      pid: cred.pid,
      parentPid,
      ...summary ? { teamIdentifier: summary.teamIdentifier, identifier: summary.identifier } : {},
    };
  };
}
function formatError(error51) {
  return error51 instanceof Error ? error51.message : String(error51);
}

export function isLauncherTrustedZCode(gate) {
  if (gate.launcherPid === null || !Number.isInteger(gate.launcherPid) || gate.launcherPid <= 1) {
    gate.logger?.warn(
      void 0,
      "cua broker launcher identity: missing/invalid launcher pid; rejecting",
    );
    return false;
  }
  if (typeof gate.verifyProcessCodeSignature !== "function") {
    gate.logger?.warn(
      void 0,
      "cua broker launcher identity: native verifyProcessCodeSignature unavailable; rejecting",
    );
    return false;
  }
  if (!gate.requirement.trim()) return false;
  try {
    return gate.verifyProcessCodeSignature(gate.launcherPid, gate.requirement) === true;
  } catch {
    gate.logger?.warn(void 0, "cua broker launcher identity: native verify threw; rejecting");
    return false;
  }
}
