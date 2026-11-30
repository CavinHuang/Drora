// 请求安全版还原校验的共用工具（分歧台账 88、specs/request-security-edition.md §5、§7）。
// 把官方 4.0.0 发行包切片与本仓源码都拆成字面量集合来比：字符串（含模板，${…} 折成 ${}）、数字、正则。
// 只被同目录的两个 node:test 使用；不依赖发行包的部分是纯函数。
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const OFFICIAL_APP = "/Applications/ZCode.app";
export const OFFICIAL_CLI_SHA256 =
  "0de95ddd65d7712a3beeccc8ee6de53ea0ce96338eb427e52b2717ba2f3afe19";
export const OFFICIAL_ASAR_SHA256 =
  "80a5109cb1cc5c63e443a5af5ba846e34f1d35473a411fa71668e178a77ebc70";

/** 读官方 CLI 包；不在本机返回 undefined。 */
export function readOfficialCli() {
  try {
    return readFileSync(`${OFFICIAL_APP}/Contents/Resources/glm/zcode.cjs`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  }
}

/** 读 app.asar 里的一个文件（未压缩归档，按头部 JSON 的 offset/size 切片）；不在本机返回 undefined。 */
export function readOfficialAsarEntry(entryPath) {
  let asar;
  try {
    asar = readFileSync(`${OFFICIAL_APP}/Contents/Resources/app.asar`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  }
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

export const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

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

/** 按首尾锚点切出闭区间切片；锚点失效说明发行包换了版本，直接失败。 */
export function sliceBetween(code, from, to, label) {
  const start = code.indexOf(from);
  if (start < 0) throw new Error(`切片起点失效（${label}）：${from.slice(0, 60)}`);
  const end = code.indexOf(to, start);
  if (end < start) throw new Error(`切片终点失效（${label}）：${to.slice(0, 60)}`);
  return code.slice(start, end + to.length);
}
