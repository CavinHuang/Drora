// 请求安全版还原校验的共用工具（分歧台账 88、specs/request-security-edition.md §5、§7）。
// 把官方发行包切片与本仓源码都拆成字面量集合来比：字符串（含模板，${…} 折成 ${}）、数字、正则。
// 只被同目录的两个 node:test 与 packages/ui 的一个 node:test 使用；不依赖发行包的部分是纯函数。
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// 对齐基线的官方版本（2026-12-10 由 4.0.0 改为 4.2.0，台账 110）。换基线＝改这里的一个版本号与下面两个哈希。
export const OFFICIAL_BASELINE = "4.2.0";
export const OFFICIAL_APP = "/Applications/ZCode.app";
// 持久参照目录里的副本（与 CUA 的官方参照登记表同一约定：~/zcode-ref/official-<版本>-mac/）。
const PERSISTENT_DIR = join(homedir(), "zcode-ref", `official-${OFFICIAL_BASELINE}-mac`);
export const OFFICIAL_CLI_SHA256 =
  "cef22d5b7c8fd5dcc068a6638fe1c588b07c65a1e84b75565d5b221569357c9b";
export const OFFICIAL_ASAR_SHA256 =
  "0768f37ce7b01365d59f2d63e74f849611dffaa1cd050997d438d75dd56bdd1b";

export const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

// 官方件的两个位置：随包位置（随官方自动升级漂移）与持久参照目录里的副本。依次取哈希等于登记值的第一份；
// 都不符时返回第一个存在的（由调用方的哈希断言报出漂移，不静默换件）；都不在返回 undefined。
// 结果按种类缓存：app.asar 有三百多兆，一次测试里会被读很多次。
const OFFICIAL_FILES = Object.freeze({
  cli: {
    sha256: OFFICIAL_CLI_SHA256,
    candidates: [
      `${OFFICIAL_APP}/Contents/Resources/glm/zcode.cjs`,
      join(PERSISTENT_DIR, "zcode.cjs"),
    ],
  },
  asar: {
    sha256: OFFICIAL_ASAR_SHA256,
    candidates: [`${OFFICIAL_APP}/Contents/Resources/app.asar`, join(PERSISTENT_DIR, "app.asar")],
  },
});
const resolved = new Map();
export function readOfficialFile(kind) {
  if (resolved.has(kind)) return resolved.get(kind);
  const { sha256: expected, candidates } = OFFICIAL_FILES[kind];
  let firstExisting;
  for (const file of candidates) {
    let buffer;
    try {
      buffer = readFileSync(file);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      continue;
    }
    firstExisting ??= buffer;
    if (sha256(buffer) === expected) {
      resolved.set(kind, buffer);
      return buffer;
    }
  }
  resolved.set(kind, firstExisting);
  return firstExisting;
}

/** 读官方 CLI 包；不在本机返回 undefined。 */
export const readOfficialCli = () => readOfficialFile("cli");
/** 读官方 app.asar 整件；不在本机返回 undefined。 */
export const readOfficialAsar = () => readOfficialFile("asar");

/** 读 app.asar 里的一个文件（未压缩归档，按头部 JSON 的 offset/size 切片）；不在本机返回 undefined。 */
export function readOfficialAsarEntry(entryPath) {
  const asar = readOfficialAsar();
  if (!asar) return undefined;
  const headerLength = asar.readUInt32LE(8);
  // 头部 JSON 之后有 pickle 对齐填充，从尾部逐个回退到上一个 '}' 直到能解析。
  const rawHeader = asar.subarray(16, 16 + headerLength).toString("utf8");
  let header;
  for (let end = rawHeader.length; ; end = rawHeader.lastIndexOf("}", end - 1) + 1) {
    try {
      header = JSON.parse(rawHeader.slice(0, end));
      break;
    } catch {
      if (end <= 0) throw new Error("app.asar 头部不是合法 JSON");
    }
  }
  const walk = (node, prefix) =>
    Object.entries(node.files ?? {}).flatMap(([name, meta]) =>
      meta.files ? walk(meta, `${prefix}/${name}`) : [[`${prefix}/${name}`, meta]],
    );
  const entry = walk(header, "").find(([path]) => path === entryPath)?.[1];
  if (!entry || entry.offset === undefined) throw new Error(`app.asar 里没有 ${entryPath}`);
  const base = 16 + headerLength;
  const start = base + Number(entry.offset);
  return asar.subarray(start, start + entry.size);
}

/** 去掉 __name 注解调用（r(fn,"name") / i(fn,"name")），名字另行核对。 */
export const withoutNameAnnotations = (code) =>
  code.replace(/\b[a-zA-Z_$][\w$]*\([A-Za-z_$][\w$]*,"[^"]+"\)/gu, "");
export const nameAnnotations = (code) =>
  [...code.matchAll(/\b[a-zA-Z_$][\w$]*\([A-Za-z_$][\w$]*,"([^"]+)"\)/gu)].map((m) => m[1]);

/** 把源码里的转义序列解回字符：发行包把非 ASCII 写成 \uXXXX，本仓源码写原字。 */
export function decodeEscapes(value) {
  return value.replace(
    /\\(u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|([\s\S]))/gu,
    (_match, _brace, codePoint, unicode, hex, other) => {
      if (codePoint) return String.fromCodePoint(Number.parseInt(codePoint, 16));
      if (unicode) return String.fromCharCode(Number.parseInt(unicode, 16));
      if (hex) return String.fromCharCode(Number.parseInt(hex, 16));
      return { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" }[other] ?? other;
    },
  );
}

/** 词法扫描：跳过注释，收集字符串／模板／数字／正则字面量。模板里的 ${…} 折成 ${}。 */
export function collectLiterals(code) {
  const strings = [];
  const numbers = [];
  const regexes = [];
  let last = "";
  const regexAllowedBefore = new Set([
    "(",
    ",",
    "=",
    ":",
    "[",
    "!",
    "&",
    "|",
    "?",
    "{",
    "}",
    ";",
    "+",
    "-",
    "*",
    "%",
    "<",
    ">",
    "^",
    "~",
  ]);
  const numericLiteral =
    /^(?:0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)$/u;
  for (let i = 0; i < code.length; ) {
    const c = code[i];
    if (c === "/" && code[i + 1] === "/") {
      while (i < code.length && code[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && code[i + 1] === "*") {
      i += 2;
      while (i < code.length && !(code[i] === "*" && code[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let value = "";
      while (j < code.length && code[j] !== c) {
        if (code[j] === "\\") {
          value += code.slice(j, j + 2);
          j += 2;
        } else {
          value += code[j++];
        }
      }
      strings.push(decodeEscapes(value));
      last = c;
      i = j + 1;
      continue;
    }
    if (c === "`") {
      let j = i + 1;
      let value = "";
      let depth = 0;
      while (j < code.length) {
        if (code[j] === "\\") {
          value += code.slice(j, j + 2);
          j += 2;
          continue;
        }
        if (depth === 0 && code[j] === "`") break;
        if (depth === 0 && code[j] === "$" && code[j + 1] === "{") {
          value += "${}";
          depth = 1;
          j += 2;
          continue;
        }
        if (depth > 0) {
          if (code[j] === "{") depth++;
          else if (code[j] === "}") depth--;
          j++;
          continue;
        }
        value += code[j++];
      }
      strings.push(decodeEscapes(value));
      last = "`";
      i = j + 1;
      continue;
    }
    if (c === "/") {
      const keywordBefore =
        /(?:^|[^\w$.])(return|case|typeof|else|in|of|yield|await|new|delete|void|throw)$/u.test(
          code.slice(Math.max(0, i - 12), i),
        );
      if (regexAllowedBefore.has(last) || keywordBefore) {
        let j = i + 1;
        let inClass = false;
        while (j < code.length) {
          if (code[j] === "\\") {
            j += 2;
            continue;
          }
          if (code[j] === "[") inClass = true;
          else if (code[j] === "]") inClass = false;
          else if (code[j] === "/" && !inClass) break;
          else if (code[j] === "\n") break;
          j++;
        }
        let k = j + 1;
        while (k < code.length && /[a-z]/u.test(code[k])) k++;
        regexes.push(code.slice(i, k));
        i = k;
        last = "/";
        continue;
      }
    }
    if (/[0-9]/u.test(c) && !/[\w$.]/u.test(last)) {
      let j = i;
      while (j < code.length && /[\w$.]/u.test(code[j])) j++;
      const raw = code.slice(i, j).replaceAll("_", "");
      if (numericLiteral.test(raw)) numbers.push(Number(raw));
      i = j;
      last = "0";
      continue;
    }
    if (!/\s/u.test(c)) last = c;
    i++;
  }
  return { strings, numbers, regexes };
}

/** 本仓源码里的字面量按官方命名归一后再比（改名规则：drora- → zcode-；消息 id；包名；遥测属性前缀）。 */
export const normalizeSourceString = (value) =>
  value
    .replaceAll("drora-", "zcode-")
    .replaceAll("drora.error.", "zcode.error.")
    .replaceAll("drora.model_attempt.", "zcode.model_attempt.")
    .replaceAll("@drora/", "@zcode/");

/**
 * 断言：发行包切片里的每个字面量都能在本仓源码里找到。
 * 字符串与数字按「去重后集合包含」比（产物会内联、本仓会常量化，次数不可比）；0 和 1 不比。
 */
export function missingBundleLiterals({ bundle, sources, skipStrings = [], skipStringIf }) {
  const bundleLiterals = collectLiterals(withoutNameAnnotations(bundle));
  const sourceLiterals = collectLiterals(sources.map((code) => code).join("\n"));
  const sourceStrings = new Set(sourceLiterals.strings.map(normalizeSourceString));
  const sourceNumbers = new Set(sourceLiterals.numbers);
  const sourceRegexes = new Set(sourceLiterals.regexes);
  return {
    strings: [...new Set(bundleLiterals.strings)].filter(
      (value) =>
        !sourceStrings.has(value) &&
        !skipStrings.includes(value) &&
        !(skipStringIf ? skipStringIf(value) : false),
    ),
    numbers: [...new Set(bundleLiterals.numbers)].filter(
      (value) => value > 1 && !sourceNumbers.has(value),
    ),
    regexes: bundleLiterals.regexes.filter((value) => !sourceRegexes.has(value)),
  };
}

/**
 * 按首尾锚点切出闭区间切片；锚点失效说明发行包换了版本，直接失败。
 * 锚点是字符串或不带 g 的正则（产物里压掉的标识符写成 \w+，只认稳定的文本形态）。
 * 起点在整件里必须恰好命中一次——松一点的形态命中多处时切片就不唯一，宁可在这里失败；终点取起点之后第一个命中。
 */
export function sliceBetween(code, from, to, label) {
  const start = anchorHit(code, from, 0, label, "起点", true);
  const end = anchorHit(code, to, start.index, label, "终点", false);
  return code.slice(start.index, end.index + end.length);
}

function anchorHit(code, anchor, from, label, side, unique) {
  const fail = (detail) => {
    throw new Error(`切片${side}${detail}（${label}）：${String(anchor).slice(0, 80)}`);
  };
  if (typeof anchor === "string") {
    const index = code.indexOf(anchor, from);
    if (index < 0) fail("锚点失效");
    if (unique && code.indexOf(anchor, index + 1) >= 0) fail("锚点在整件里命中多处，应恰好一次");
    return { index, length: anchor.length };
  }
  const scanner = new RegExp(anchor.source, anchor.flags.replaceAll("g", "") + "g");
  if (unique) {
    const total = [...code.matchAll(scanner)].length;
    if (total !== 1) fail(`锚点在整件里命中 ${total} 次，应恰好一次`);
  }
  const match = scanner.exec(code.slice(from));
  if (!match) fail("锚点失效");
  return { index: from + match.index, length: match[0].length };
}

// zcode.cjs 的 __name 注解是 r(标识符,"原名")：压掉的标识符每版都变，注解里的原名不变，CLI 包的切片按注解名定位。
// 只认 r(标识符,"名字")，不把 this.sendUnsigned(o,"bypass") 这类调用当成函数注解。
const FUNCTION_ANNOTATION = /\br\(([A-Za-z_$][\w$]*),"([^"]+)"\)/gu;

/**
 * 切出「带注解 first 的那个函数的定义头」到「其后第一条带注解 last 的注解」为止的闭区间切片（CLI 包用）。
 * first 在整件里必须恰好注解一次；last 取它之后第一个同名注解，first 与 last 相同即单个函数。
 * 切片覆盖模块里的函数与模块常量；模块收尾（包装的 `});`、惰性初始化语句）不带字面量，不在切片里。
 */
export function sliceByAnnotations(code, first, last, label) {
  const notes = [...code.matchAll(FUNCTION_ANNOTATION)].map((m) => ({
    id: m[1],
    name: m[2],
    at: m.index,
    end: m.index + m[0].length,
  }));
  const fail = (detail) => {
    throw new Error(`切片${detail}（${label}）`);
  };
  const firsts = notes.filter((note) => note.name === first);
  if (firsts.length !== 1) fail(`起点注解 ${first} 在整件里命中 ${firsts.length} 次，应恰好一次`);
  const head = new RegExp(
    `(?:async\\s+)?function\\s+${firsts[0].id.replaceAll("$", "\\$")}\\(`,
    "gu",
  );
  const definition = [...code.slice(0, firsts[0].at).matchAll(head)].at(-1);
  if (!definition) fail(`起点注解 ${first} 之前找不到它的函数定义头`);
  const lastNote = notes.find((note) => note.name === last && note.at >= firsts[0].at);
  if (!lastNote) fail(`终点注解 ${last} 失效`);
  return code.slice(definition.index, lastNote.end);
}
