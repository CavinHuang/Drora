// 还原自发行 bundle（官方 4.0.0）：开源树（a4b444514）本文件是返回 null／空函数的端口桩；发行版的
// RequestSecurityHost（SDK 挂载 DOM）、RequestSecurityWorkspaceBridge（每个工作区一条运行时请求头应答方）
// 与 setRequestSecurityReporter 在 requestSecurityHost.tsx 与 aliyunCaptchaVerification.ts 里，这里保持
// 开源树的导出面不变。证据与边界见 specs/request-security-edition.md §2、§5；分歧台账 88。
export {
  RequestSecurityHost,
  RequestSecurityWorkspaceBridge,
  setRequestSecurityReporter,
} from "./requestSecurityHost.js";
