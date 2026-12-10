// 请求安全版还原校验的共用工具（分歧台账 88、111，specs/request-security-edition.md §5、§7、§9）。
// 把官方发行包切片与本仓源码都拆成字面量集合来比：字符串（含模板，${…} 折成 ${}）、数字、正则。
// 只被同目录的两个 node:test 与 packages/ui 的一个 node:test 使用；不依赖发行包的部分是纯函数。
import { createHash } from "node:crypto";
// 官方件不在这里另立登记：整件哈希、查找顺序（显式指定 → 持久参照目录 → 随包位置）与状态判定
// 都取全仓唯一的官方参照登记表——app.asar 是登记表的 macAppAsar，zcode.cjs 是 macCliBundle。
// 本机放着别的版本时登记表直接判为不可用（不静默换件）；不在本机时这里返回 undefined，由调用方记缺口。
import {
  OFFICIAL_BASELINE,
  OFFICIAL_REFERENCE,
  readOfficialReference,
} from "../../zcode-cua/tools/official-reference.mjs";

export { OFFICIAL_BASELINE };
export const OFFICIAL_CLI_SHA256 = OFFICIAL_REFERENCE.macCliBundle.sha256;
export const OFFICIAL_ASAR_SHA256 = OFFICIAL_REFERENCE.macAppAsar.sha256;

export const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

// 结果按种类缓存：app.asar 有三百多兆，而登记表每解析一次都整件读盘并算哈希，一次测试里会被读很多次。
const resolved = new Map();
function readOfficial(key) {
  if (!resolved.has(key)) resolved.set(key, readOfficialReference(key));
  return resolved.get(key)?.buf;
}

/** 读官方 CLI 包（桌面包内 glm/zcode.cjs）；不在本机返回 undefined。 */
export const readOfficialCli = () => readOfficial("macCliBundle");
/** 读官方 app.asar 整件；不在本机返回 undefined。 */
export const readOfficialAsar = () => readOfficial("macAppAsar");
/** app.asar 里一个条目的登记（`/` 开头的条目路径与条目哈希）：renderer／intl／main 三个条目，名字见登记表的 macAppAsar.entries。 */
export const officialAsarEntry = (name) => {
  const entry = OFFICIAL_REFERENCE.macAppAsar.entries[name];
  if (!entry) throw new Error(`登记表的 macAppAsar.entries 里没有条目：${name}`);
  return entry;
};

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
 * 空串与零宽锚点一律拒绝：零宽命中会切出空串，而空切片没有字面量可比，下游算出的「缺口」是 0，看起来就像通过。
 */
export function sliceBetween(code, from, to, label) {
  const start = anchorHit(code, from, 0, label, "起点");
  const end = anchorHit(code, to, start.index, label, "终点");
  return code.slice(start.index, end.index + end.length);
}

function anchorHit(code, anchor, from, label, side) {
  const fail = (detail) => {
    throw new Error(`切片${side}${detail}（${label}）：${String(anchor).slice(0, 80)}`);
  };
  if (typeof anchor === "string") {
    if (anchor === "") fail("锚点是空串");
    const index = code.indexOf(anchor, from);
    if (index < 0) fail("锚点失效");
    if (side === "起点" && code.indexOf(anchor, index + 1) >= 0)
      fail("锚点在整件里命中多处，应恰好一次");
    return { index, length: anchor.length };
  }
  // 只去掉 g、y：靠它逐个数命中，其余标志（u、i 这类）原样保留。锚点按约定不带 g、y。
  const flags = anchor.flags.replaceAll("g", "").replaceAll("y", "");
  // 能匹配空串的正则（^、$、(?=…)、(?:)、\b 这类）在整件里处处命中，切出来的东西没有意义。
  // 先按「对空串能否命中」判一次，再按实际命中的长度判一次：带条件的零宽（如 ^(?=x)）对空串不命中，命中时也不吃字符。
  if (new RegExp(anchor.source, flags).test("")) fail("锚点是零宽的，能匹配空串");
  const scanner = new RegExp(anchor.source, flags + "g");
  // 在整件上数命中，不在 code.slice(from) 上：切片上 `^` 会改指到起点锚点所在的位置，整件语义就变了。
  const matches = [...code.matchAll(scanner)];
  if (matches.some((m) => m[0].length === 0)) fail("锚点是零宽的，能匹配空串");
  if (side === "起点" && matches.length !== 1) {
    fail(`锚点在整件里命中 ${matches.length} 次，应恰好一次`);
  }
  const match = matches.find((m) => m.index >= from);
  if (!match) fail("锚点失效");
  return { index: match.index, length: match[0].length };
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
