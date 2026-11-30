// 还原自发行 bundle（官方 4.0.0）：app.asar!/out/renderer/assets/IntlProvider-CWWc_lf7.js
// （sha256 006a92a3f2c526391a9489235d6e2afbeb38995620fdd800e891f9cb7d6a8815）
// en-US @761 起、zh-CN @399542 起的两段目录就是本文件的两个对象（键序同产物）。
// 开源树同路径文件只有 3007 两条占位文案；导出面不变。文案逐字对原版。分歧台账 88、specs/request-security-edition.md §4。

export const requestSecurityMessagesEnUS = {
  "chat.configReadRetryStatus":
    "Retrying request verification configuration ({attempt}/{maxRetries})…",
  "chat.configReadFailed":
    "Temporarily unable to read request verification configuration; this message has not been sent. Check your network and retry.",
  "chat.configInvalid":
    "Request verification configuration is invalid. Check your account or contact support.",
  "manualClaimPlan.claim.failure.captcha": "Captcha verification failed. Please try again.",
  "chat.error.action.retryCaptcha": "Retry captcha",
  "chat.captcha.verifyFailed": "Captcha verification failed. Please try again.",
  "drora.error.providerBusiness.3007": "Captcha verification failed. Please try again.",
  "drora.error.modelSuspiciousEmpty":
    "The model returned no content (often caused by captcha not completed, an expired token, or plan issues). Send again and captcha verification will run before the request.",
};

export const requestSecurityMessagesZhCN = {
  "chat.configReadRetryStatus": "正在重新读取请求校验配置（{attempt}/{maxRetries}）…",
  "chat.configReadFailed": "暂时无法读取请求校验配置，消息尚未发送。请检查网络后重试。",
  "chat.configInvalid": "请求校验配置无效，请检查账号或联系支持。",
  "manualClaimPlan.claim.failure.captcha": "验证码校验失败，请重试。",
  "chat.error.action.retryCaptcha": "重试验证码",
  "chat.captcha.verifyFailed": "验证码校验失败，请重试。",
  "drora.error.providerBusiness.3007": "验证码校验失败，请重试。",
};
