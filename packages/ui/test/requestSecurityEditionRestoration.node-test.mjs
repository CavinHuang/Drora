// 请求安全版（Start Plan 请求校验）UI／main／CLI 重试三处的还原校验（分歧台账 88、specs/request-security-edition.md §7）。
//   1. 行为：UI 报错归属按官方 4.0.0 发行包里读出的条件逐条断言。
//   2. 还原：本机装有官方 4.0.0 发行包时，把发行包对应切片里的字符串、数字、正则字面量逐个在本仓源码里
//      找得到；没装就跳过——校验依赖发行包，行为断言不依赖。renderer 产物不保留函数名，
// 所以这一层能钉住的是常量、字段集、文案、阈值与日志字符串，钉不住控制流；控制流靠逐段对读与真机冒烟。
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as errors from "../src/request-security-edition/errors.js";
import {
  OFFICIAL_APP,
  OFFICIAL_ASAR_SHA256,
  OFFICIAL_CLI_SHA256,
  missingBundleLiterals,
  readOfficialAsarEntry,
  readOfficialCli,
  sha256,
  sliceBetween,
} from "../../shared/test/requestSecurityEditionLiterals.mjs";

const editionDir = new URL("../src/request-security-edition/", import.meta.url);
const mainEdition = new URL(
  "../../desktop/src/main/request-security-edition/index.ts",
  import.meta.url,
);
const cliRecovery = new URL(
  "../../../apps/drora-cli/packages/adapters/src/model/request-security-edition/recovery.ts",
  import.meta.url,
);

// ---------- 1. 行为 ----------

test("3007 归属：验证码被拒的各种措辞都按 3007 处理", () => {
  const {
    isRequestVerificationRejectedMessage: rejected,
    resolveRequestVerificationBusinessCode: code,
  } = errors;
  assert.equal(code("3007", undefined), "3007");
  assert.equal(code("CAPTCHA_VERIFY_FAILED", undefined), "3007");
  assert.equal(
    code(undefined, "Captcha verification failed or the verify token was rejected."),
    "3007",
  );
  assert.equal(code(undefined, "verify token was rejected"), "3007");
  assert.equal(code(undefined, "CAPTCHA VERIFY FAILED"), "3007");
  assert.equal(code(undefined, "验证码校验失败"), "3007");
  assert.equal(code(undefined, "Captcha verification failed."), "3007");
  assert.equal(code("1005", "captcha verify failed"), "3007");
  assert.equal(code("1005", "quota exceeded"), undefined);
  assert.equal(code(undefined, "  "), undefined);
  assert.equal(rejected(undefined), false);
  assert.equal(rejected(""), false);
  assert.equal(rejected("verify token was rejected"), true);
});

test("恢复动作、归属表、弹层选择器与领取失败文案", () => {
  assert.equal(errors.requestVerificationRecoveryAction, "retry-captcha");
  assert.deepEqual(
    { ...errors.requestVerificationActionMessages },
    {
      "retry-captcha": "chat.error.action.retryCaptcha",
    },
  );
  assert.deepEqual(
    { ...errors.requestVerificationErrorAttribution },
    {
      CAPTCHA_VERIFY_FAILED: { source: "provider", reason: "auth_failed" },
    },
  );
  assert.equal(
    errors.requestVerificationClaimFailureMessageId,
    "manualClaimPlan.claim.failure.captcha",
  );
  assert.deepEqual(
    [...errors.additionalRequestModalSelectors],
    [".aliyunCaptcha-mask", ".aliyunCaptcha-window"],
  );
});

test("Host 回传的两种配置失败各有专属文案，其它错误不处理", () => {
  const networkCode = "request_verification_config_network";
  const invalidCode = "request_verification_config_invalid";
  assert.equal(
    errors.resolveRequestSecurityErrorMessageId({ code: networkCode }),
    "chat.configReadFailed",
  );
  assert.equal(
    errors.resolveRequestSecurityErrorMessageId({
      message: "Request verification configuration read failed",
    }),
    "chat.configReadFailed",
  );
  assert.equal(
    errors.resolveRequestSecurityErrorMessageId({
      message: "Request verification configuration is invalid",
    }),
    "chat.configInvalid",
  );
  assert.equal(errors.resolveRequestSecurityErrorMessageId({ code: invalidCode }), undefined);
  assert.equal(errors.resolveRequestSecurityErrorMessageId({ message: "boom" }), undefined);
  assert.equal(errors.resolveRequestSecurityErrorMessageId({}), undefined);
  assert.equal(errors.isRequestVerificationConfigNetworkError({ code: networkCode }), true);
  assert.equal(
    errors.isRequestVerificationConfigNetworkError({
      message: "Request verification configuration read failed",
    }),
    true,
  );
  assert.equal(
    errors.isRequestVerificationConfigNetworkError({
      message: "Request verification configuration is invalid",
    }),
    false,
  );
  assert.equal(errors.isRequestVerificationConfigNetworkError(null), false);
  assert.equal(errors.isRequestVerificationConfigNetworkError(undefined), false);
});

test("文案对象：键集与发行版一致", async () => {
  const { requestSecurityMessagesEnUS: en, requestSecurityMessagesZhCN: zh } =
    await import("../src/request-security-edition/messages.js");
  assert.deepEqual(Object.keys(en), [
    "chat.configReadRetryStatus",
    "chat.configReadFailed",
    "chat.configInvalid",
    "manualClaimPlan.claim.failure.captcha",
    "chat.error.action.retryCaptcha",
    "chat.captcha.verifyFailed",
    "drora.error.providerBusiness.3007",
    "drora.error.modelSuspiciousEmpty",
  ]);
  assert.deepEqual(Object.keys(zh), [
    "chat.configReadRetryStatus",
    "chat.configReadFailed",
    "chat.configInvalid",
    "manualClaimPlan.claim.failure.captcha",
    "chat.error.action.retryCaptcha",
    "chat.captcha.verifyFailed",
    "drora.error.providerBusiness.3007",
  ]);
  assert.equal(en["chat.error.action.retryCaptcha"], "Retry captcha");
  assert.equal(zh["chat.error.action.retryCaptcha"], "重试验证码");
});

// ---------- 2. 还原校验（依赖本机发行包） ----------

const STYLES = "/out/renderer/assets/styles-D2WmIVpU.js";
const INTL = "/out/renderer/assets/IntlProvider-CWWc_lf7.js";
const MAIN = "/out/main/index.js";
const stylesSha256 = "409394dc0d291b4a48c8db8761ed96ab744e733c17a56eb6373fa5e968cddf81";
const intlSha256 = "006a92a3f2c526391a9489235d6e2afbeb38995620fdd800e891f9cb7d6a8815";
const mainSha256 = "b8a0a139ad39752e8b6d23ca7a1dd7715de27532811fc78bdebcffb66d4c0d63";

function readEditionSources() {
  return readdirSync(editionDir)
    .filter((name) => /\.tsx?$/u.test(name) && !name.endsWith(".d.ts"))
    .map((name) => readFileSync(new URL(name, editionDir), "utf8"));
}

async function readAsarEntries(t) {
  const styles = readOfficialAsarEntry(STYLES);
  if (!styles) {
    t.skip(`官方发行包不在本机：${OFFICIAL_APP}`);
    return undefined;
  }
  const asar = readFileSync(`${OFFICIAL_APP}/Contents/Resources/app.asar`);
  assert.equal(sha256(asar), OFFICIAL_ASAR_SHA256, "app.asar");
  const stylesCode = styles.toString("utf8");
  const intlCode = readOfficialAsarEntry(INTL).toString("utf8");
  const mainCode = readOfficialAsarEntry(MAIN).toString("utf8");
  assert.equal(sha256(styles), stylesSha256, STYLES);
  assert.equal(sha256(readOfficialAsarEntry(INTL)), intlSha256, INTL);
  assert.equal(sha256(readOfficialAsarEntry(MAIN)), mainSha256, MAIN);
  return { stylesCode, intlCode, mainCode };
}

test("UI 安全版与官方 4.0.0 renderer 产物逐字面量对得上", async (t) => {
  const entries = await readAsarEntries(t);
  if (!entries) return;
  const { stylesCode, intlCode } = entries;
  const sources = readEditionSources();
  // 官方的验证码角标是 ZCode 品牌位图，本仓按改名规则换成 Drora 品牌图（规格 §6）。
  const skipStringIf = (value) => value.startsWith("data:image/png;base64,");
  // 宿主组件在产物里是编译后的 jsx("div", {…, "aria-hidden": …})：标签名与属性名成了字符串字面量，
  // 本仓源码是 JSX，不以字符串形态出现。
  const jsxArtifactStrings = ["div", "aria-hidden"];
  const captchaModule = sliceBetween(
    stylesCode,
    "function Jzt(e){let t=e instanceof Error",
    "function dVt(e,t,n=!1){let r=TP()",
    "captcha module",
  );
  const errorSlice = sliceBetween(
    stylesCode,
    "function ytt(e){if(!e?.trim())return!1",
    "function Ttt(e){return!!(e&&OO(e)===`chat.configReadFailed`)}",
    "errors",
  );
  const bridge = sliceBetween(
    stylesCode,
    "function D6n({workspacePath:e,workspaceIdentity:t})",
    ".map(e=>(0,$.jsx)(A6n,{tab:e},O6n(e)))})}",
    "workspace bridge",
  );
  const parity = sliceBetween(
    stylesCode,
    "function Llr(){let e=[]",
    "function zlr(){let e=[],t=U.zaiStartPlan",
    "parity",
  );
  for (const [label, bundle] of [
    ["captcha module", captchaModule],
    ["errors", errorSlice],
    ["workspace bridge", bridge],
    ["parity", parity],
  ]) {
    assert.deepEqual(
      missingBundleLiterals({ bundle, sources, skipStrings: jsxArtifactStrings, skipStringIf }),
      { strings: [], numbers: [], regexes: [] },
      label,
    );
  }
  const messagesEn = sliceBetween(
    intlCode,
    'var g={"chat.configReadRetryStatus":',
    "Send again and captcha verification will run before the request.`}",
    "messages en-US",
  );
  const messagesZh = sliceBetween(
    intlCode,
    '"chat.configReadRetryStatus":`正在重新读取请求校验配置',
    '"zcode.error.providerBusiness.3007":`验证码校验失败，请重试。`}',
    "messages zh-CN",
  );
  const messagesSource = readFileSync(new URL("messages.ts", editionDir), "utf8");
  for (const [label, bundle] of [
    ["messages en-US", messagesEn],
    ["messages zh-CN", messagesZh],
  ]) {
    assert.deepEqual(
      missingBundleLiterals({ bundle, sources: [messagesSource] }),
      {
        strings: [],
        numbers: [],
        regexes: [],
      },
      label,
    );
  }
});

test("desktop main 安全版与官方 4.0.0 main 产物逐字面量对得上", async (t) => {
  const entries = await readAsarEntries(t);
  if (!entries) return;
  const mainSlice = sliceBetween(
    entries.mainCode,
    'var Su={urls:["https://*.alicdn.com/*"',
    'function vu(e,t){return e[0]==="[captcha-diagnostics]"?[...e,{webContentsId:t}]:e}',
    "main edition",
  );
  assert.deepEqual(
    missingBundleLiterals({
      bundle: mainSlice,
      sources: [readFileSync(mainEdition, "utf8")],
      // i(s=>{…},"prune")、i(s=>{…},"finish") 是箭头函数的 __name 注解，去注解的正则不认；
      // 本仓里两者都是标识符。
      skipStrings: ["prune", "finish"],
    }),
    { strings: [], numbers: [], regexes: [] },
  );
});

test("CLI 重试模块与官方 4.0.0 CLI 包逐字面量对得上", async (t) => {
  const official = readOfficialCli();
  if (!official) return t.skip("官方发行包不在本机");
  assert.equal(sha256(official), OFFICIAL_CLI_SHA256);
  const code = official.toString("utf8");
  const recoverySlice = sliceBetween(
    code,
    "function Bwe(e){return c2(e).providerErrorCode===$ba}",
    'r(hEn,"createZcodePlanCaptchaEmptyStreamBusinessError")});',
    "recovery",
  );
  const source = readFileSync(cliRecovery, "utf8");
  // 切片尾部带进了模块初始化段的 "use strict" 指令，不是本模块的常量。
  assert.deepEqual(
    missingBundleLiterals({
      bundle: recoverySlice,
      sources: [source],
      skipStrings: ["use strict"],
    }),
    { strings: [], numbers: [], regexes: [] },
  );
  // 发行版函数名（__name 注解）：开源树端口名不同的三个，本仓沿用端口名并在注释里登记对应关系；
  // 私有辅助函数名与发行版相同。
  for (const name of ["isCaptchaRejection", "readCaptchaVerifyParam"]) {
    assert.match(source, new RegExp(`function ${name}\\(`), name);
  }
});
