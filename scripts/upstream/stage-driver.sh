#!/usr/bin/env bash
# 在集成工作区根目录运行：bash scripts/upstream/stage-driver.sh <preview|apply|conflicts|finish> <S1..S9>
# 运行配置的位置可由 UPSTREAM_RUN_CONFIG 指定（缺省沿用 v4.0.0 轮的位置）；每轮同步各用一个运行目录，
# 提交说明里的版本区间取配置里的 LABEL（缺省不带）。
set -euo pipefail
export GIT_OPTIONAL_LOCKS=0 LC_ALL=C

mode=${1:-}
seg=${2:-}
if [[ $# != 2 || ! "$mode" =~ ^(preview|apply|conflicts|finish)$ || ! "$seg" =~ ^S[1-9]$ ]]; then
  echo "用法: stage-driver.sh <preview|apply|conflicts|finish> <S1..S9>" >&2
  exit 2
fi
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=/dev/null
source "${UPSTREAM_RUN_CONFIG:-out/upstream-v4/run/config.env}"
: "${BASE:?}" "${TARGET:?}" "${OURS:?}" "${W:?}" "${RUN:?}"
label=${LABEL:-}
cd "$W"
root=$(git rev-parse --show-toplevel)
[[ $(pwd -P) == "$(cd "$root" && pwd -P)" ]] || { echo "W 必须指向工作区根目录" >&2; exit 1; }
git merge-base --is-ancestor "$OURS" HEAD
head=$(git rev-parse HEAD)
dir="$RUN/dryrun/$seg/$head"
decisions="$RUN/decisions/$seg.json"
allow="$RUN/allowlists/$seg.txt"

fail() {
  printf '[%s %s] %s\n' "$seg" "$mode" "$*" >&2
  exit 1
}

require_clean() {
  local status
  status=$(git status --porcelain --untracked-files=normal)
  [[ -z "$status" ]] || fail "工作树不干净，拒绝执行"
}

apply_segment() {
  local extra=()
  if [[ -e "$decisions" ]]; then extra=(--decisions "$decisions"); fi
  node "$scripts/apply-segment.mjs" --segment "$seg" --inventory "$dir/inventory.json" \
    --base-dir "$RUN/base-transformed" --theirs-dir "$RUN/theirs-transformed" \
    "${extra[@]+"${extra[@]}"}" "$@"
}

check_scope() {
  local file
  : > "$dir/out-of-segment-staged.txt"
  while IFS= read -r -d '' file; do
    if ! grep -Fxq -- "$file" "$dir/segment-paths.txt"; then
      printf '%s\n' "$file" >> "$dir/out-of-segment-staged.txt"
    fi
  done < "$1"
  if [[ -s "$dir/out-of-segment-staged.txt" ]]; then
    sort -u "$dir/out-of-segment-staged.txt" >&2
    fail "存在未登记的段外路径。段外责任块须在规格和 $allow 中登记"
  fi
}

case "$mode" in
  preview)
    require_clean
    [[ ! -e "$dir/applied.json" ]] || fail "当前 HEAD 已有 apply 报告，请先收口"
    mkdir -p "$dir"
    rm -f "$dir/preview.json"
    if ! node "$scripts/merge-dryrun.mjs" --base-ref "$BASE" --theirs-ref "$TARGET" \
      --base-dir "$RUN/base-transformed" --theirs-dir "$RUN/theirs-transformed" \
      --rules "$RUN/03-segment-rules.json" --out "$dir" 2> "$dir/dryrun.stderr.log"; then
      cat "$dir/dryrun.stderr.log" >&2
      fail "预演失败"
    fi
    apply_segment --dry --report "$dir/preview.json"
    jq -r '.decisions[]' "$dir/preview.json"
    echo "[$seg] 预演报告 $dir/preview.json"
    ;;
  apply)
    require_clean
    [[ -f "$dir/preview.json" ]] || fail "当前 HEAD 无预演，请先执行 preview"
    [[ ! -e "$dir/applied.json" ]] || fail "当前 HEAD 已有 apply 报告，请先收口"
    jq -e '.errors | type == "array" and length == 0' "$dir/preview.json" > /dev/null || fail "预演报告有错误"
    apply_segment --dry --require-decisions --report "$dir/apply-check.json"
    # 工作树可能已部分写入，失败报告也保留，防止重跑覆盖人工处理。
    apply_segment --require-decisions --report "$dir/applied.json"
    jq -r '.conflictPaths[]' "$dir/applied.json" > "$dir/conflict-paths.txt"
    echo "[$seg] 冲突清单 $dir/conflict-paths.txt"
    ;;
  conflicts|finish)
    [[ -f "$dir/applied.json" ]] || fail "当前 HEAD 无 apply 报告"
    jq -e '.errors | type == "array" and length == 0' "$dir/applied.json" > /dev/null || fail "apply 报告有错误"
    if [[ "$mode" == conflicts ]]; then
      jq -r '.conflictPaths[]' "$dir/applied.json"
      exit 0
    fi

    # 暂存、未暂存与未跟踪路径都先核范围，避免将段外文件加入 index。
    jq -r --arg seg "$seg" '.[] | select(.segment == $seg) | .droraPath' \
      "$dir/inventory.json" > "$dir/segment-paths.txt"
    if [[ -f "$allow" ]]; then
      printf '\n' >> "$dir/segment-paths.txt"
      cat "$allow" >> "$dir/segment-paths.txt"
    fi
    git diff --no-renames --name-only -z --cached -- > "$dir/staged-paths.zlist"
    git diff --no-renames --name-only -z -- > "$dir/unstaged-paths.zlist"
    git ls-files --others --exclude-standard -z -- > "$dir/untracked-paths.zlist"
    # Git 已暂存的删除路径两边均已消失，只参与范围校验，不能再作为 git add 的路径。
    cat "$dir/"{unstaged,untracked}-paths.zlist > "$dir/to-stage-paths.zlist"
    cat "$dir/staged-paths.zlist" "$dir/to-stage-paths.zlist" > "$dir/changed-paths.zlist"
    check_scope "$dir/changed-paths.zlist"
    jq -j '.conflictPaths[] | . + "\u0000"' "$dir/applied.json" > "$dir/conflict-paths.zlist"
    cat "$dir/"{conflict,changed}-paths.zlist > "$dir/marker-check-paths.zlist"
    while IFS= read -r -d '' file; do
      if [[ -f "$file" ]] && grep -qE '^(<{7}|>{7}|\|{7})( |$)' "$file"; then
        fail "冲突标记残留: $file"
      fi
    done < "$dir/marker-check-paths.zlist"
    case "$seg" in
      S1) node "$scripts/check-channel-duplicate-keys.mjs" packages/shared/src/channels.ts ;;
      S2|S5) node "$scripts/check-app-nav-residue.mjs" ;;
    esac
    if [[ -s "$dir/to-stage-paths.zlist" ]]; then
      git --literal-pathspecs add -A --pathspec-from-file="$dir/to-stage-paths.zlist" --pathspec-file-nul
    fi
    git diff --no-renames --name-only -z --cached -- > "$dir/staged-paths.zlist"
    check_scope "$dir/staged-paths.zlist"
    # Git 按新增行识别孤立的 =======，避免把原有 Markdown 标题下划线误判为冲突。
    check_status=0
    git diff --cached --no-ext-diff --check > "$dir/whitespace.txt" 2>&1 || check_status=$?
    if [[ $check_status != 0 && $check_status != 2 ]]; then
      cat "$dir/whitespace.txt" >&2
      fail "Git 暂存差异检查失败"
    fi
    if grep -E ':[0-9]+: leftover conflict marker$' "$dir/whitespace.txt" >&2; then
      fail "冲突标记残留"
    fi
    if git diff --cached --quiet; then
      echo "[$seg] 无暂存改动，跳过提交"
    else
      git commit -m "feat(upstream): ${seg} 段合并${label:+（${label}）}"
    fi
    require_clean
    ;;
esac
