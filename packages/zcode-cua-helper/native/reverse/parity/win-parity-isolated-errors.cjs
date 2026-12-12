"use strict";

// 工具自己的结论性报错、入口打印异常、异常种类白名单的单一出处（2026-12-12，台账 114 第四轮返修，第四次独立复核
// 第 2、7 条）。CommonJS：能力套件与矩阵（ESM）经 win-parity-isolated-results.mjs 转出；fork E2E 与它的 helper 是
// CommonJS，直接 require 这一份。两边共用同一个登记表，不需要 CommonJS 去 require ESM 模块，也没有第二份白名单。
// 修复原因（施工方集成 fork E2E 那一路时改）：第一版把登记表留在 ESM 的 results 模块里、在 helper 里另抄了一份
// 种类白名单，helper 抛出的结论性报错是普通 Error——经 describeError 只剩「种类与文案长度」，工具自己的结论
//（会话契约为什么不成立）反而看不到。

// 工具自己的结论性报错：文案由工具写成，不含路径与用户数据，入口原样打印（describeError）。
// 此前 describeError 只凭 name === "SuiteError" 认定工具自己的报错——任何异常改个 name 就会被当成结论性文案原样
// 打进日志，其它异常的 name 也被原样输出。现在用模块私有的 WeakSet 登记：suiteError() 与 new SuiteError() 都登记，
// isSuiteError 只认登记。
const suiteErrors = new WeakSet();
class SuiteError extends Error {
  name = "SuiteError";
  constructor(message) {
    super(message);
    suiteErrors.add(this);
  }
}
const suiteError = (message) => new SuiteError(message);
const isSuiteError = (error) => suiteErrors.has(error);

// 入口打印异常：工具自己的结论性报错原样打印；其它异常（addon 抛出的、worker 的、意外的）只给种类与文案长度——
// 它们的文案可能带着模块路径、报告原文或界面内容。本地排查时设 CUA_PARITY_LOG_RAW_ERROR=1 打印原文，CI 不设。
// 「种类」只认白名单：白名单外的 name（子类名可能带着路径或界面内容）一律写 Error。
const RAW_ERROR = "CUA_PARITY_LOG_RAW_ERROR";
const ERROR_KIND_WHITELIST = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "NativeCallError",
  "DataCloneError",
]);
const errorKind = (error) => (ERROR_KIND_WHITELIST.has(error?.name) ? error.name : "Error");
const describeError = (error, env = process.env) => {
  const message = String(error?.message ?? error);
  if (isSuiteError(error) || env[RAW_ERROR] === "1") return message;
  return `${errorKind(error)}（文案 字符串(${message.length})，不进日志；本地排查可设 ${RAW_ERROR}=1）`;
};

// 异常的错误码（ERR_DLOPEN_FAILED 一类的大写下划线字面量）：Node 的固定字面量，不是用户数据，可以进日志。
// 形如错误码才返回原值，其余返回 undefined。Error 经 IPC（结构化克隆）送达后自有属性会丢，code 要由发送一侧
// 单独送出（见 win-parity-isolated-worker.mjs）。
const ERROR_CODE_SHAPE = /^[A-Z][A-Z0-9_]{0,63}$/;
const errorCode = (value) =>
  typeof value === "string" && ERROR_CODE_SHAPE.test(value) ? value : undefined;

module.exports = { SuiteError, suiteError, isSuiteError, describeError, errorKind, errorCode };
