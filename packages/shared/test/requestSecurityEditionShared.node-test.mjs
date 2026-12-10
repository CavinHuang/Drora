// 请求安全版（Start Plan 请求校验）shared 策略层的还原校验（分歧台账 88、specs/request-security-edition.md §7）。
// 两部分：
//   1. 行为：按发行版里读出的条件逐条断言（truth table、文案、头集合）。
//   2. 还原：本机装有登记的那一版官方发行包（OFFICIAL_BASELINE，随包位置或持久参照目录）时，把发行包对应切片里的字符串、数字、
//      正则字面量逐个在本仓源码里找得到（函数名注解里的导出名另按名核对）；没装就跳过——校验依赖发行包，行为断言不依赖。
//      压掉的标识符每版都变、__name 注解里的原名不变，切片按注解名定位（sliceByAnnotations）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as policy from "../src/request-security-edition/policy.js";
import * as verification from "../src/request-security-edition/verification-policy.js";
import {
  OFFICIAL_BASELINE,
  OFFICIAL_CLI_SHA256,
  missingBundleLiterals,
  nameAnnotations,
  readOfficialCli,
  sha256,
  sliceBetween,
  sliceByAnnotations,
} from "./requestSecurityEditionLiterals.mjs";

const editionDir = new URL("../src/request-security-edition/", import.meta.url);

// ---------- 1. 行为 ----------

test("reason 枚举、超时文案与可用性开关与发行版一致", () => {
  assert.deepEqual(
    [...verification.requestVerificationReasons],
    ["model-request", "captcha-retry"],
  );
  assert.equal(
    verification.requestVerificationTimeoutMessage,
    "Captcha verification request timed out. Please send your message again.",
  );
  assert.equal(
    verification.REQUEST_VERIFICATION_REQUIRED,
    "coding_plan_security_verification_required",
  );
  assert.equal(verification.requestVerificationInteractionAvailable, true);
});

test("requiresRequestVerification：只有 Start Plan 且未关闭、未跳过时才需要", () => {
  const { requiresRequestVerification: requires } = verification;
  assert.equal(requires({ mode: "start-plan" }), true);
  assert.equal(requires({ mode: "start-plan" }, null), true);
  assert.equal(requires({ mode: "start-plan" }, undefined), true);
  assert.equal(requires({ mode: "start-plan" }, { enabled: true }), true);
  assert.equal(requires({ mode: "start-plan" }, { enabled: false }), false);
  assert.equal(requires({ mode: "start-plan" }, { enabled: true, skipModelRequest: true }), false);
  assert.equal(requires({ mode: "start-plan" }, { skipModelRequest: false }), true);
  for (const mode of ["individual-coding-plan", "team-coding-plan", "off-peak", "highspeed"]) {
    assert.equal(requires({ mode }, { enabled: true }), false, mode);
  }
  assert.equal(requires(undefined, { enabled: true }), false);
});

test("readRequestVerificationConfig：只认 configs.captcha，skip_model_request 折成 skipModelRequest", () => {
  const { readRequestVerificationConfig: read } = verification;
  assert.equal(read(null), null);
  assert.equal(read(undefined), null);
  assert.equal(read({}), null);
  assert.equal(read({ captcha: undefined }), null);
  assert.deepEqual(
    read({
      captcha: {
        enabled: true,
        region: "cn",
        prefix: "p",
        sceneId: "s",
        skip_model_request: false,
      },
    }),
    { enabled: true, region: "cn", prefix: "p", sceneId: "s", skipModelRequest: false },
  );
  // skip_model_request 不是 boolean 时不带出 skipModelRequest 键，其余字段原样。
  assert.deepEqual(read({ captcha: { region: "cn", skip_model_request: "yes", extra: 1 } }), {
    region: "cn",
    extra: 1,
  });
});

test("readValidatedRequestVerificationConfig：坏配置一律抛同一条文案", () => {
  const { readValidatedRequestVerificationConfig: read } = verification;
  const invalid = "Request verification configuration is invalid";
  const ok = { enabled: true, region: "cn", prefix: "p", sceneId: "s", skip_model_request: false };
  assert.deepEqual(read({ captcha: ok }), {
    enabled: true,
    region: "cn",
    prefix: "p",
    sceneId: "s",
    skipModelRequest: false,
  });
  // configs 或 captcha 整个缺失同样按无效处理（Host 侧回 configInvalid），不按「未配置」放行。
  assert.throws(() => read({}), { message: invalid });
  assert.throws(() => read(null), { message: invalid });
  assert.throws(() => read({ captcha: "cn" }), { message: invalid });
  assert.throws(() => read({ captcha: ["cn"] }), { message: invalid });
  assert.throws(() => read({ captcha: { ...ok, enabled: "yes" } }), { message: invalid });
  assert.throws(() => read({ captcha: { ...ok, skip_model_request: 1 } }), { message: invalid });
  assert.throws(() => read({ captcha: { region: "", prefix: "p", sceneId: "s" } }), {
    message: invalid,
  });
  assert.throws(() => read({ captcha: { region: "cn", prefix: " ", sceneId: "s" } }), {
    message: invalid,
  });
  assert.throws(() => read({ captcha: { region: "cn", prefix: "p", sceneId: 7 } }), {
    message: invalid,
  });
  // 明确关闭或明确跳过时，region/prefix/sceneId 不全也放行。
  assert.deepEqual(read({ captcha: { enabled: false } }), { enabled: false });
  assert.deepEqual(read({ captcha: { skip_model_request: true } }), { skipModelRequest: true });
});

test("验证码头：放行名单只有两个、不分大小写并 trim；剔除按小写比较", () => {
  const claim = verification.requestVerificationClaimHeaders({
    captchaVerifyParam: "abc",
    captchaRegion: "cn",
  });
  assert.deepEqual(claim, {
    "X-Aliyun-Captcha-Verify-Param": "abc",
    "X-Aliyun-Captcha-Verify-Region": "cn",
  });
  assert.deepEqual(verification.requestVerificationClaimHeaders({ captchaVerifyParam: "abc" }), {
    "X-Aliyun-Captcha-Verify-Param": "abc",
  });
  assert.deepEqual(
    verification.allowRequestVerificationHeaders({
      " x-aliyun-captcha-verify-param ": " p ",
      "X-ALIYUN-CAPTCHA-VERIFY-REGION": "cn",
      Authorization: "Bearer x",
      "X-Aliyun-Captcha-Verify-Param": "",
    }),
    { "X-Aliyun-Captcha-Verify-Param": "p", "X-Aliyun-Captcha-Verify-Region": "cn" },
  );
  assert.deepEqual(verification.withoutRequestVerificationHeaders(undefined), {});
  assert.deepEqual(
    verification.withoutRequestVerificationHeaders({
      "x-aliyun-captcha-verify-param": "p",
      "X-Aliyun-Captcha-Verify-Region": "cn",
      Authorization: "Bearer x",
    }),
    { Authorization: "Bearer x" },
  );
});

test("观测摘要只报有无与长度，不带参数内容", () => {
  assert.deepEqual(verification.summarizeRequestVerificationHeaders({}), {
    hasCaptchaVerifyParam: false,
    captchaParamLength: 0,
  });
  assert.deepEqual(
    verification.summarizeRequestVerificationHeaders({ "X-Aliyun-Captcha-Verify-Param": " ab " }),
    { hasCaptchaVerifyParam: true, captchaParamLength: 2 },
  );
  assert.deepEqual(verification.requestVerificationDiagnostics({}), {
    hasCaptchaVerifyParam: false,
    captchaParamLength: 0,
  });
  assert.deepEqual(
    verification.requestVerificationDiagnostics({
      hasCaptchaVerifyParam: "yes",
      captchaParamLength: 9,
    }),
    { hasCaptchaVerifyParam: false, captchaParamLength: 9 },
  );
});

test("被拒文案判定与安全失败判定", () => {
  assert.equal(verification.isRequestVerificationMessage("请完成安全验证"), true);
  assert.equal(verification.isRequestVerificationMessage("Security Verification required"), true);
  assert.equal(verification.isRequestVerificationMessage("rate limited"), false);

  assert.deepEqual(
    [...policy.requestSecuritySensitiveHeaders],
    ["x-client-sig", "x-client-pow", "x-aliyun-captcha-verify-param"],
  );
  const { isRequestSecurityFailure: failed } = policy;
  assert.equal(failed(undefined, ["3007"]), true);
  assert.equal(failed(undefined, ["VERIFY_APIKEY_EXPIRED"]), true);
  assert.equal(failed(undefined, ["VERIFY_SIGNATURE_INVALID"]), true);
  assert.equal(failed(undefined, [undefined, "1005"]), false);
  assert.equal(failed({ msg: "VERIFY_APIKEY_EXPIRED" }, []), true);
  assert.equal(failed({ data: { reason: "VERIFY_SIGNATURE_INVALID" } }, []), true);
  assert.equal(failed({ error: { message: "VERIFY_APIKEY_EXPIRED" } }, []), true);
  // 载荷的 msg、reason、data.reason、error.reason、error.message 五个位置都算。
  assert.equal(failed({ msg: "VERIFY_SIGNATURE_INVALID" }, []), true);
  assert.equal(failed({ reason: "VERIFY_APIKEY_EXPIRED" }, []), true);
  assert.equal(failed("VERIFY_APIKEY_EXPIRED", []), false);
  assert.equal(failed({ msg: "VERIFY_APIKEY_EXPIRED " }, []), false);
  assert.equal(failed({ msg: "other" }, []), false);
});

// ---------- 切片工具自身的回归（不依赖发行包；三份还原校验都靠它切官方包） ----------
// 空切片没有字面量可比，下游算出的「缺口」是 0，看起来就像通过——所以锚点失效、不唯一、零宽都必须在这里失败。

test("切片工具：锚点零次、多次、零宽、空串都判失败，不会静默切出空切片", () => {
  const code = 'var s="one";\nfunction foo(e){return e}\nfunction bar(e){return e}\nvar s="two";';
  // 字符串锚点：起点零次、多次、空串；终点零次（终点取起点之后第一个命中，不要求唯一）。
  assert.throws(
    () => sliceBetween(code, "function baz", "return e", "样例"),
    /切片起点锚点失效（样例）：function baz/u,
  );
  assert.throws(
    () => sliceBetween(code, "function ", "return e", "样例"),
    /切片起点锚点在整件里命中多处，应恰好一次（样例）/u,
  );
  assert.throws(() => sliceBetween(code, "", "return e", "样例"), /切片起点锚点是空串（样例）/u);
  assert.throws(
    () => sliceBetween(code, 'var s="one"', "nothing-here", "样例"),
    /切片终点锚点失效（样例）/u,
  );
  // 正则锚点：零次、多次。
  assert.throws(
    () => sliceBetween(code, /function baz/u, /return e/u, "样例"),
    /切片起点锚点在整件里命中 0 次，应恰好一次（样例）/u,
  );
  assert.throws(
    () => sliceBetween(code, /function \w+?\(e\)/u, /return e/u, "样例"),
    /切片起点锚点在整件里命中 2 次，应恰好一次（样例）/u,
  );
  // 零宽：能匹配空串的锚点在整件里处处命中，起点与终点都拒绝（复核意见：零宽正则能切出空串并判通过）。
  // 前四个对空串就命中；^(?=v) 对空串不命中、命中时也不吃字符，样例以 v 开头所以它命中一次、长度 0，同样要拒。
  for (const zeroWidth of [/^/u, /(?=$)/u, /(?:)/u, /\b/u, /^(?=v)/u]) {
    assert.throws(
      () => sliceBetween(code, zeroWidth, /return e/u, "样例"),
      /切片起点锚点是零宽的，能匹配空串（样例）/u,
    );
    assert.throws(
      () => sliceBetween(code, "function bar", zeroWidth, "样例"),
      /切片终点锚点是零宽的，能匹配空串（样例）/u,
    );
  }
  // 带条件的零宽在整件里一次都不命中时，按「命中次数」与「失效」拒绝，不会落到「零宽」以外的通过路径上。
  assert.throws(
    () => sliceBetween(code, /^(?=zzz)/u, /return e/u, "样例"),
    /切片起点锚点在整件里命中 0 次，应恰好一次（样例）/u,
  );
  assert.throws(
    () => sliceBetween(code, "function bar", /^(?=zzz)/u, "样例"),
    /切片终点锚点失效（样例）/u,
  );
  // 终点带 `^` 的锚点按整件语义算：样例不以 function 开头，整件里零次命中，判失效。
  // 若改成在切片上找（返修前的写法），`^` 会落到起点锚点上，切出 "function" 这个非空切片并判通过。
  assert.throws(
    () => sliceBetween(code, "function bar", /^function/u, "样例"),
    /切片终点锚点失效（样例）/u,
  );
  // 正常用法：字符串与正则、带其余标志的正则都照常可用，切出来非空且首尾就是锚点。
  assert.equal(sliceBetween(code, "function bar", "return e", "样例"), "function bar(e){return e");
  assert.equal(
    sliceBetween(code, "function bar", /RETURN E/iu, "样例"),
    "function bar(e){return e",
  );
  // 终点取起点之后第一个命中：终点在起点处就命中时，切出来就是起点那一段（非空）。
  assert.equal(sliceBetween(code, 'var s="one"', /var s="\w+"/u, "样例"), 'var s="one"');
  // 终点是空串、或字面的行尾锚点 $：与起点一样拒绝（返修复核：这两条此前只有等价形态的用例，没有逐字覆盖）。
  assert.throws(
    () => sliceBetween(code, "function bar", "", "样例"),
    /切片终点锚点是空串（样例）/u,
  );
  assert.throws(
    () => sliceBetween(code, "function bar", /$/u, "样例"),
    /切片终点锚点是零宽的，能匹配空串（样例）/u,
  );

  // 注解切片：注解名零次、多次，或起点之后找不到终点，都判失败。
  // 不同作用域里的两个函数可以带同一个原名（foo 出现两次）；qux 在最后，它之后没有叫 bar 的注解。
  const bundle =
    'function foo(e){return e}\nr(foo,"foo");\nfunction bar(e){return e}\nr(bar,"bar");\nfunction baz(e){return e}\nr(baz,"foo");\nfunction qux(e){return e}\nr(qux,"qux");';
  assert.equal(
    sliceByAnnotations(bundle, "bar", "bar", "样例"),
    'function bar(e){return e}\nr(bar,"bar")',
  );
  assert.throws(
    () => sliceByAnnotations(bundle, "nope", "bar", "样例"),
    /切片起点注解 nope 在整件里命中 0 次，应恰好一次（样例）/u,
  );
  assert.throws(
    () => sliceByAnnotations(bundle, "foo", "bar", "样例"),
    /切片起点注解 foo 在整件里命中 2 次，应恰好一次（样例）/u,
  );
  assert.throws(
    () => sliceByAnnotations(bundle, "qux", "bar", "样例"),
    /切片终点注解 bar 失效（样例）/u,
  );
});

// ---------- 2. 还原校验（依赖本机发行包；字面量比对工具在 requestSecurityEditionLiterals.mjs） ----------

test(`shared 策略层与官方 ${OFFICIAL_BASELINE} 发行包逐字面量对得上`, async (t) => {
  const official = readOfficialCli();
  if (!official) return t.skip("官方发行包不在本机");
  assert.equal(sha256(official), OFFICIAL_CLI_SHA256);
  const code = official.toString("utf8");
  const verificationSlice = sliceByAnnotations(
    code,
    "readRequestVerificationConfig",
    "requestVerificationDiagnostics",
    "verification-policy",
  );
  const policySlice = sliceByAnnotations(
    code,
    "isRequestSecurityFailure",
    "isRequestSecurityFailure",
    "policy",
  );
  // 签名失败原因读取在 client-signing.ts（台账 92 还原签名半边时落位），policy.ts 经导入使用；切片只取它，连同模块开头的两个原因常量。
  const reasonConstants = /\w+="VERIFY_SIGNATURE_INVALID",\w+="VERIFY_APIKEY_EXPIRED"/u;
  const signatureReasonSlice = `${sliceBetween(code, reasonConstants, reasonConstants, "signature reason 常量")}\n${sliceByAnnotations(code, "readClientSignatureFailureReason", "asRecord", "signature reason")}`;

  // 函数名注解里的导出名：本仓 shared 的导出函数名集合必须与之相同。
  const exportedFunctions = new Set(
    [
      ...readFileSync(new URL("verification-policy.ts", editionDir), "utf8").matchAll(
        /^export function (\w+)/gmu,
      ),
    ].map((m) => m[1]),
  );
  assert.deepEqual(new Set(nameAnnotations(verificationSlice)), exportedFunctions);

  const read = (file) => readFileSync(new URL(file, editionDir), "utf8");
  assert.deepEqual(
    missingBundleLiterals({ bundle: verificationSlice, sources: [read("verification-policy.ts")] }),
    { strings: [], numbers: [], regexes: [] },
  );
  assert.deepEqual(
    missingBundleLiterals({
      bundle: `${policySlice}\n${signatureReasonSlice}`,
      sources: [read("policy.ts"), read("client-signing.ts")],
    }),
    { strings: [], numbers: [], regexes: [] },
  );
});
