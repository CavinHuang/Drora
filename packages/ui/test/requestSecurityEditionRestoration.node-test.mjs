// 请求安全版（Start Plan 请求校验）UI／main／CLI 重试三处的还原校验（分歧台账 88、specs/request-security-edition.md §7）。
//   1. 行为：UI 报错归属按官方发行包里读出的条件逐条断言。
//   2. 还原：本机有登记的那一版官方发行包（随包位置或持久参照目录）时，把发行包对应切片里的字符串、数字、正则字面量逐个在本仓源码里
//      找得到；没装就跳过——校验依赖发行包，行为断言不依赖。renderer 产物不保留函数名，
// 所以这一层能钉住的是常量、字段集、文案、阈值与日志字符串，钉不住控制流；控制流靠逐段对读与真机冒烟。
// renderer／main 产物的锚点写稳定的文本形态（压掉的标识符写成 \w+），切片起点在整件里必须唯一。
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as errors from "../src/request-security-edition/errors.js";
import {
  OFFICIAL_ASAR_SHA256,
  OFFICIAL_BASELINE,
  OFFICIAL_CLI_SHA256,
  missingBundleLiterals,
  readOfficialAsar,
  readOfficialAsarEntry,
  readOfficialCli,
  sha256,
  sliceBetween,
  sliceByAnnotations,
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

const STYLES = "/out/renderer/assets/styles-Cwfo78n0.js";
const INTL = "/out/renderer/assets/IntlProvider-Dl_W2UzI.js";
const MAIN = "/out/main/index.js";
const stylesSha256 = "10dceaee94365ece5bac5a5d9b08773737a72e7c77949aa2da658688fd96ea1d";
const intlSha256 = "0059be180cf0498104598bc1e63b06a88920b97653300969ddc1efcb2aa56ebf";
const mainSha256 = "7cf487f12de04a5e70bccc03e66f2015d81227fcf161ec14f52a16dc78927151";

function readEditionSources() {
  return readdirSync(editionDir)
    .filter((name) => /\.tsx?$/u.test(name) && !name.endsWith(".d.ts"))
    .map((name) => readFileSync(new URL(name, editionDir), "utf8"));
}

async function readAsarEntries(t) {
  const styles = readOfficialAsarEntry(STYLES);
  if (!styles) {
    t.skip("官方发行包不在本机（随包位置与持久参照目录都没有）");
    return undefined;
  }
  const asar = readOfficialAsar();
  assert.equal(sha256(asar), OFFICIAL_ASAR_SHA256, "app.asar");
  const stylesCode = styles.toString("utf8");
  const intlCode = readOfficialAsarEntry(INTL).toString("utf8");
  const mainCode = readOfficialAsarEntry(MAIN).toString("utf8");
  assert.equal(sha256(styles), stylesSha256, STYLES);
  assert.equal(sha256(readOfficialAsarEntry(INTL)), intlSha256, INTL);
  assert.equal(sha256(readOfficialAsarEntry(MAIN)), mainSha256, MAIN);
  return { stylesCode, intlCode, mainCode };
}

test(`UI 安全版与官方 ${OFFICIAL_BASELINE} renderer 产物逐字面量对得上`, async (t) => {
  const entries = await readAsarEntries(t);
  if (!entries) return;
  const { stylesCode, intlCode } = entries;
  const sources = readEditionSources();
  // 官方的验证码角标是 ZCode 品牌位图，本仓按改名规则换成 Drora 品牌图（规格 §6）。
  const skipStringIf = (value) => value.startsWith("data:image/png;base64,");
  // 宿主组件在产物里是编译后的 jsx("div", {…, "aria-hidden": …})：标签名与属性名成了字符串字面量，
  // 本仓源码是 JSX，不以字符串形态出现。
  const jsxArtifactStrings = ["div", "aria-hidden"];
  // 终点取紧随采集模块的下一个函数的头（不带字面量的部分），模块边界与 4.0.0 时的切片相同。
  const captchaModule = sliceBetween(
    stylesCode,
    /function \w+\(e\)\{let t=e instanceof Error\?e\.message:``;return t\.startsWith\(`Captcha instance timed out after `\)/u,
    /function \w+\(e,t,n=!1\)\{let r=\w+\(\);return \w+\(t,\{\.\.\.\w+\(\w+\.state\.status===/u,
    "captcha module",
  );
  const errorSlice = sliceBetween(
    stylesCode,
    /function \w+\(e\)\{if\(!e\?\.trim\(\)\)return!1/u,
    /function \w+\(e\)\{return!!\(e&&\w+\(e\)===`chat\.configReadFailed`\)\}/u,
    "errors",
  );
  const bridge = sliceBetween(
    stylesCode,
    /function \w+\(\{workspacePath:e,workspaceIdentity:t\}\)\{let\{codingPlanSubscriptionService:/u,
    /\.map\(e=>\(0,[\w$]+\.jsx\)\([\w$]+,\{tab:e\},[\w$]+\(e\)\)\)\}\)\}/u,
    "workspace bridge",
  );
  const parity = sliceBetween(
    stylesCode,
    /function \w+\(\)\{let e=\[\];return \w+\(\w+\(\{taskMeta:\{model:`\$\{[\w$.]+\}\/glm-5\.2`\}\}\)===[\w$.]+,`captcha:exact-provider`,e\),e\}/u,
    /function \w+\(\)\{let e=\[\],t=[\w$]+\.zaiStartPlan/u,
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
    /var \w+=\{"chat\.configReadRetryStatus":/u,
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

test(`desktop main 安全版与官方 ${OFFICIAL_BASELINE} main 产物逐字面量对得上`, async (t) => {
  const entries = await readAsarEntries(t);
  if (!entries) return;
  const mainSlice = sliceBetween(
    entries.mainCode,
    /var \w+=\{urls:\["https:\/\/\*\.alicdn\.com\/\*"/u,
    /function \w+\(e,t\)\{return e\[0\]==="\[captcha-diagnostics\]"\?\[\.\.\.e,\{webContentsId:t\}\]:e\}/u,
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

test(`CLI 重试模块与官方 ${OFFICIAL_BASELINE} CLI 包逐字面量对得上`, async (t) => {
  const official = readOfficialCli();
  if (!official) return t.skip("官方发行包不在本机");
  assert.equal(sha256(official), OFFICIAL_CLI_SHA256);
  const code = official.toString("utf8");
  // 切片从 isCaptchaRejection 的定义头到入口模块的末尾注解，带上夹在中间的常量与模块初始化段。
  const recoverySlice = sliceByAnnotations(
    code,
    "isCaptchaRejection",
    "createZcodePlanCaptchaEmptyStreamBusinessError",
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
