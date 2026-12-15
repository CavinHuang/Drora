#requires -Version 5.1
<#
.SYNOPSIS
  Windows CUA 原生插件 Layer 3 受控管理员提权矩阵（W17）。

.DESCRIPTION
  规格：specs/win32-cua-4.0.0-native-alignment.md §6 Layer 3 / §13。三段串行，全部经计划任务投递：
    S0   SYSTEM 计划任务（Session 0，无交互桌面）：probe-win-startup-state official / ours / --compare
         （W11–W16 实证口径 29/29），并核对 Session 0 自述（isInteractiveSession()===false、
         startupError()==="process is in Session 0 (no interactive desktop)"、
         screenCaptureStatus()==="denied"）。
    HIGH LogonType Interactive + RunLevel Highest 的交互计划任务（Session 1 / High IL）：
         startup-state --compare（--pids <explorer pid>，实证口径 32/32），随后在 High 上下文内
         对高权靶窗发 PostMessage（High→High 放行，不返 refused）。每个「架构 × 侧」各用一扇全新拉起的
         高权靶窗，避免前一个驱动的点击改变焦点状态、让后一个拿到不同的结果。
    MED  LogonType Interactive + RunLevel Limited 的交互计划任务（Session 1 / Medium IL）：
         isTargetElevated(<高权靶窗进程>) === true，Medium→High 的 PostMessage 两侧均返 refused。
         靶窗由 HIGH 段拉起并保留——Medium IL 任务不能自行拉起高权进程（那正是 UAC 同意 UI 的来源）。
  官方与我方 addon 在各自独立的 ELECTRON_RUN_AS_NODE=1 进程里加载（同进程加载两个 addon 会互相
  污染进程级状态），UIPI 对照的每一步都 official / rebuilt 各跑一份再比对。

  运行位置：探针、驱动与 cmd 都必须落在本地盘。Electron 的 node 模式对 UNC 主脚本会静默退出 0
  （无输出、无报告），所以脚本或探针目录位于共享（\\host\share\...）时自动暂存闭包到 <OutDir>\stage，
  输出目录也必须是本地盘。

  安全约束：本脚本不调用 LockWorkStation()，也不触发任何交互式 UAC 同意弹窗——RunLevel Highest
  的计划任务由已提权的注册方登记，启动时不经过同意 UI。真实锁屏 / UAC 安全桌面的检查属于发版前
  的人工专项，不在本脚本范围内。跑完自动注销全部临时计划任务并结束高权靶窗。

.PARAMETER Arch
  x64 | arm64 | both（缺省 both）。
.PARAMETER ElectronX64 / ElectronArm64
  与目标产物同架构的 Electron 宿主可执行文件（ELECTRON_RUN_AS_NODE=1 运行）。必填。
.PARAMETER OrigAddonX64 / OrigAddonArm64
  官方 4.2.0 ax_native.node。x64 缺省取仓内 native/reverse/baseline/official-4.2.0-win-x64.node；
  arm64 仓内无参照，必填。
.PARAMETER RebuiltAddonX64 / RebuiltAddonArm64
  我方产物。缺省取 runtime/cua-helper/build/Release/{,win32-arm64/}ax_native.node（入库定版）。
.PARAMETER OutDir
  输出目录，必须是本地盘，且同时可被 SYSTEM 与交互用户写入（例如 C:\Users\Public\... 或
  C:\<用户>\w17-e2e）。缺省 native/reverse/out/run-win-privileged-matrix/<时间戳>/；脚本本身位于
  UNC 共享（\\host\share\...）时缺省改用 <Public>\DroraCuaW17\privileged-<时间戳>\，显式传入的
  UNC 路径直接拒绝。原因见 -StageFrom 的说明：输出目录里的驱动脚本也要经 Electron 宿主拉起。
.PARAMETER ProbeRoot
  probe-win-startup-state.mjs 所在目录。缺省取本脚本同包的 native/reverse；该目录位于 UNC 共享时
  自动暂存到 <OutDir>\stage\zcode-cua-helper\native\reverse 后再使用。
.PARAMETER StageFrom
  packages/zcode-cua-helper 目录（通常是共享路径，如 \\Mac\drora\packages\zcode-cua-helper）。
  Electron 的 node 模式（ELECTRON_RUN_AS_NODE=1）对 UNC 主脚本会静默退出 0——无输出、无报告、
  退出码为 0（Win11 24H2 + 官方 4.0.0 宿主实测）。因此探针、工具脚本与验收器都必须从本地盘运行。
  指定本参数即把 verify-win-alignment.mjs 9 域所需的最小闭包（tools/、native/reverse 顶层脚本、
  parity/、baseline 官方 x64 参照物、runtime/cua-helper 清单与入库 addon）复制到
  <OutDir>\stage\zcode-cua-helper\；addon / 官方参照物等数据文件按 UNC 路径加载不受影响。
  域 9 的 fork 链（tools/e2e-fork-win.cjs 运行时 import @drora/drora-cua/broker）另需同仓 packages/zcode-cua：
  其 broker 入口的相对导入闭包（顶层 / broker/ / mcp/ / frame-contract/ 的 .js 与 package.json）复制到
  <OutDir>\stage\zcode-cua\，并建立目录联接 <OutDir>\stage\zcode-cua-helper\node_modules\@drora\drora-cua
  指向它（无需管理员）。另带 zcode-cua\tools 顶层的 .mjs 与 .json：官方参照登记表 official-reference.mjs 被
  tools/verify-win-alignment.mjs 与 native/reverse/parity/parity-matrix.mjs 直接 import，缺了它暂存副本的验收器
  一加载就 Cannot find module（回归用例 test/s2b1-stage-closure.node-test.mjs）。
.PARAMETER StageOnly
  只暂存并打印后续命令，不登记计划任务（无需管理员）。配合 -StageFrom 使用。
.PARAMETER InteractiveUser
  交互桌面用户（DOMAIN\user）。缺省自动取 explorer.exe 所属会话的用户。
.PARAMETER TaskPrefix
  临时计划任务名前缀（缺省 DroraCuaW17-），收尾时按前缀全部注销。
.PARAMETER Session0MinKeys / HighMinKeys
  启动态对照至少要逐键相等的键数下限（缺省 29 / 32）。低于下限说明覆盖不足，判失败而不是通过。
.PARAMETER TimeoutSeconds
  单个计划任务的超时（缺省 1800 秒）。
.PARAMETER SkipSession0 / SkipUipi
  跳过 S0 段 / 跳过 UIPI 双令牌对照（只保留 HIGH 段的 startup-state --compare）。
.PARAMETER PlanOnly
  只生成 cmd / 驱动脚本并打印，不登记计划任务。

.EXAMPLE
  # 从共享路径一键暂存 + 执行（arm64 单架构，官方参照物在只读共享上）
  powershell -NoProfile -ExecutionPolicy Bypass -File \\Mac\drora\packages\zcode-cua-helper\tools\run-win-privileged-matrix.ps1 `
    -Arch arm64 -ElectronArm64 "C:\app\arm64\ZCode.exe" `
    -OrigAddonArm64 "\\Mac\zcode400\arm64-extract\resources\tools\cua-helper\build\Release\ax_native.node" `
    -OutDir "C:\e2e\privileged"

  # 只暂存 verify-win-alignment.mjs 所需闭包，随后从本地副本跑 9 域验收器
  powershell -NoProfile -ExecutionPolicy Bypass -File \\Mac\drora\packages\zcode-cua-helper\tools\run-win-privileged-matrix.ps1 `
    -StageFrom \\Mac\drora\packages\zcode-cua-helper -OutDir "C:\e2e" -StageOnly

.EXITCODE
  0 = 全部通过；1 = 任一段失败；2 = 预检 / 致命错误。汇总落盘 <OutDir>\summary.json。
#>
[CmdletBinding()]
param(
  [ValidateSet('x64', 'arm64', 'both')][string]$Arch = 'both',
  [string]$ElectronX64,
  [string]$ElectronArm64,
  [string]$OrigAddonX64,
  [string]$OrigAddonArm64,
  [string]$RebuiltAddonX64,
  [string]$RebuiltAddonArm64,
  [string]$OutDir,
  [string]$ProbeRoot,
  [string]$StageFrom,
  [switch]$StageOnly,
  [string]$InteractiveUser,
  [string]$TaskPrefix = 'DroraCuaW17-',
  [ValidateRange(1, 1000)][int]$Session0MinKeys = 29,
  [ValidateRange(1, 1000)][int]$HighMinKeys = 32,
  [ValidateRange(60, 86400)][int]$TimeoutSeconds = 1800,
  [switch]$SkipSession0,
  [switch]$SkipUipi,
  [switch]$PlanOnly
)

$ErrorActionPreference = 'Stop'
$script:StartedAt = (Get-Date).ToString('o')
$script:TaskPrefixValue = $TaskPrefix
$script:Archs = @()
$script:Config = @{}
$script:TargetPid = $null
$script:Results = [ordered]@{}
$script:Failures = New-Object System.Collections.ArrayList
$script:Warnings = New-Object System.Collections.ArrayList
$script:CleanupActions = New-Object System.Collections.ArrayList

function Stop-Fatal([string]$Message) {
  # 预检失败：输出到 stderr 并以 2 退出（与「矩阵执行后判失败」的 1 区分）。
  [Console]::Error.WriteLine('FATAL ' + $Message)
  exit 2
}

function Write-Step([string]$Message) {
  Write-Output ('[' + (Get-Date -Format 'HH:mm:ss') + '] ' + $Message)
}

function Add-Failure([string]$Message) {
  [void]$script:Failures.Add($Message)
  Write-Output ('  FAIL ' + $Message)
}

function Add-WarningLine([string]$Message) {
  [void]$script:Warnings.Add($Message)
  Write-Output ('  WARN ' + $Message)
}

# Windows PowerShell 5.1 对 UNC 路径的 (Resolve-Path).Path 会带上
# "Microsoft.PowerShell.Core\FileSystem::" 前缀；写进 cmd / 传给外部程序必须是纯文件系统路径。
function Resolve-FullPath([string]$Path) {
  return (Resolve-Path -LiteralPath $Path).ProviderPath
}

# UNC 路径判定：\\host\share\... 或 //host/share/...（PowerShell 的 provider 前缀形式也覆盖）。
function Test-IsUncPath([string]$Path) {
  if (-not $Path) { return $false }
  $plain = $Path -replace '^[A-Za-z\.]+::', ''
  return ($plain -match '^[\\/]{2}[^\\/]+[\\/]')
}

# Electron 的 node 模式对 UNC 主脚本会静默退出 0（无输出、无报告、退出码 0；Win11 24H2 + 官方 4.0.0
# 宿主实测 \\Mac\drora 与 \\Mac\Home 两种共享均如此）。探针、工具脚本与验收器因此必须落在本地盘。
# 本函数复制 verify-win-alignment.mjs 9 域所需的最小闭包；addon、官方参照物等数据文件按 UNC
# 路径加载不受影响，不必暂存（入库 addon 例外：验收器缺省目标取暂存副本的 runtime 目录）。
function Stage-PackageClosure([string]$Source, [string]$Destination) {
  $Source = Resolve-FullPath $Source
  foreach ($relative in @('tools\verify-win-alignment.mjs', 'native\reverse\probe-win-startup-state.mjs', 'native\reverse\parity\win-parity-engine.mjs')) {
    if (-not (Test-Path -LiteralPath (Join-Path $Source $relative))) {
      Stop-Fatal "-StageFrom 不是完整的 packages/zcode-cua-helper 目录: 缺 $relative（$Source）"
    }
  }
  $script:StagedFiles = New-Object System.Collections.Generic.List[string]
  $extensions = @('.mjs', '.cjs', '.tsv', '.json', '.md')
  $copyFile = {
    param([string]$Relative)
    $src = Join-Path $Source $Relative
    if (-not (Test-Path -LiteralPath $src -PathType Leaf)) { return }
    $dst = Join-Path $Destination $Relative
    $parent = Split-Path -Parent $dst
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    Copy-Item -LiteralPath $src -Destination $dst -Force
    $script:StagedFiles.Add($Relative)
  }
  & $copyFile 'package.json'
  # tools 整目录（含 ax-native-expected-win.txt）；native/reverse 与 parity 只取顶层脚本 / 数据文件，
  # native/reverse/tools 是 Ghost 调色板头生成器（验收器静态段 S5 要用）。
  foreach ($dir in @('tools', 'native\reverse\tools', 'native\reverse', 'native\reverse\parity')) {
    $dirPath = Join-Path $Source $dir
    if (-not (Test-Path -LiteralPath $dirPath -PathType Container)) { continue }
    foreach ($file in @(Get-ChildItem -LiteralPath $dirPath -File)) {
      if ($dir -like '*tools' -or $extensions -contains $file.Extension.ToLowerInvariant()) {
        & $copyFile ($dir + '\' + $file.Name)
      }
    }
  }
  foreach ($relative in @(
      'native\reverse\src\win\ghost_palette_generated.h',
      'native\reverse\baseline\official-4.2.0-win-x64.node',
      'runtime\cua-helper\package.json',
      'runtime\cua-helper\runtime-manifest.json',
      'runtime\cua-helper\dist\windows-helper.js',
      'runtime\cua-helper\build\Release\ax_native.node',
      'runtime\cua-helper\build\Release\win32-arm64\ax_native.node'
    )) {
    & $copyFile $relative
  }
  # native/reverse/data（PE / 字符串分析数据，~540 KB）与 src/（check-ax-native-interface.mjs 扫描
  # native.X 调用点，~900 KB）整目录带上；out、batches、native/reverse/src 其余文件与 baseline 其余文件不复制。
  foreach ($tree in @('native\reverse\data', 'src')) {
    $treeDir = Join-Path $Source $tree
    if (-not (Test-Path -LiteralPath $treeDir -PathType Container)) { continue }
    foreach ($file in @(Get-ChildItem -LiteralPath $treeDir -File -Recurse)) {
      $relative = $tree + '\' + $file.FullName.Substring($treeDir.Length).TrimStart('\')
      & $copyFile $relative
    }
  }
  # 域 9 的 fork 链（tools/e2e-fork-win.cjs）在运行时 `await import("@drora/drora-cua/broker")`：需要同仓的
  # packages/zcode-cua 及其 node_modules/@drora/drora-cua 链接（pnpm workspace 软链）。修复（W17 终验第 1 轮）：
  # 此前闭包只含 zcode-cua-helper，暂存后的两条 e2e-fork 步骤 95ms 即 "Cannot find package"。
  # broker 入口的相对导入闭包只落在 zcode-cua 顶层、broker/、broker/server/ 与 mcp/ 的 .js（无第三方裸包依赖），
  # 按目录整批带上 .js 与 package.json；upstream/、node_modules/、src/、test/、tools/ 不复制。
  # 链接用目录联接（junction，无需管理员）：目标是暂存目录内的 zcode-cua，暂存副本因此可整体搬移后自洽。
  $stageRoot = Split-Path -Parent $Destination
  $cuaSource = Join-Path (Split-Path -Parent $Source) 'zcode-cua'
  $cuaDest = Join-Path $stageRoot 'zcode-cua'
  if (Test-Path -LiteralPath (Join-Path $cuaSource 'package.json') -PathType Leaf) {
    $cuaCopy = {
      param([string]$Relative)
      $src = Join-Path $cuaSource $Relative
      if (-not (Test-Path -LiteralPath $src -PathType Leaf)) { return }
      $dst = Join-Path $cuaDest $Relative
      $parent = Split-Path -Parent $dst
      if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
      Copy-Item -LiteralPath $src -Destination $dst -Force
      $script:StagedFiles.Add('..\zcode-cua\' + $Relative)
    }
    & $cuaCopy 'package.json'
    foreach ($file in @(Get-ChildItem -LiteralPath $cuaSource -File)) {
      if ($file.Extension -eq '.js') { & $cuaCopy $file.Name }
    }
    foreach ($tree in @('broker', 'mcp', 'frame-contract')) {
      $treeDir = Join-Path $cuaSource $tree
      if (-not (Test-Path -LiteralPath $treeDir -PathType Container)) { continue }
      foreach ($file in @(Get-ChildItem -LiteralPath $treeDir -File -Recurse)) {
        if ($file.Extension -eq '.js') {
          & $cuaCopy ($tree + '\' + $file.FullName.Substring($treeDir.Length).TrimStart('\'))
        }
      }
    }
    # zcode-cua/tools 顶层的 .mjs 与 .json：官方参照登记表 official-reference.mjs 被 tools/verify-win-alignment.mjs 与
    # native/reverse/parity/parity-matrix.mjs 直接 import（引入提交 8cfbd4d8b）。此前的闭包规则没有它，暂存副本的验收器
    # 一加载就 Cannot find module——这条官方暂存路径因此从 8cfbd4d8b 起不可用，直到 S2b 第一批开跑前才被静态闭包
    # 检查发现（台账 117、win 规格 §18.2.1）。回归用例：test/s2b1-stage-closure.node-test.mjs。
    $cuaTools = Join-Path $cuaSource 'tools'
    if (Test-Path -LiteralPath $cuaTools -PathType Container) {
      foreach ($file in @(Get-ChildItem -LiteralPath $cuaTools -File)) {
        if ($file.Extension -eq '.mjs' -or $file.Extension -eq '.json') { & $cuaCopy ('tools\' + $file.Name) }
      }
    }
    $junction = Join-Path $Destination 'node_modules\@drora\drora-cua'
    $junctionParent = Split-Path -Parent $junction
    if (-not (Test-Path -LiteralPath $junctionParent)) { New-Item -ItemType Directory -Path $junctionParent -Force | Out-Null }
    # 已存在（重复暂存）时只解除联接本身：[IO.Directory]::Delete 对重解析点不递归，不会动到目标内容。
    if (Test-Path -LiteralPath $junction) { [void][System.IO.Directory]::Delete($junction) }
    New-Item -ItemType Junction -Path $junction -Value $cuaDest | Out-Null
    $script:StagedBrokerEntry = Join-Path $junction 'broker.js'
    if (-not (Test-Path -LiteralPath $script:StagedBrokerEntry -PathType Leaf)) {
      Write-Output ("WARN 暂存的 @drora/drora-cua 缺少 ./broker 入口: $cuaSource（验收器域 9 的 e2e-fork 步骤预检会失败）")
    }
  } else {
    $script:StagedBrokerEntry = $null
    Write-Output ("WARN 未找到同仓的 packages/zcode-cua（$cuaSource）：未暂存 @drora/drora-cua，验收器域 9 的 e2e-fork 步骤需在带 node_modules 的副本中运行")
  }
  return $script:StagedFiles.Count
}

function Read-JsonFile([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return $null }
  try { return (Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json) } catch { return $null }
}

# 启动态报告里单次调用的可读值（calls[].plainJson，已是 JSON 文本）。
function Get-CallPlain($Report, [string]$Key) {
  if ($null -eq $Report -or $null -eq $Report.PSObject.Properties['calls']) { return $null }
  $call = @($Report.calls | Where-Object { $_.key -eq $Key }) | Select-Object -First 1
  if ($null -eq $call) { return $null }
  return [string]$call.plainJson
}

# plainJson 是 JSON 文本（字符串带引号）。缺失返回 $null；不是合法 JSON 时原样返回，便于在失败信息里显示原值。
function ConvertFrom-PlainJson([string]$Text) {
  if ($null -eq $Text) { return $null }
  try { return ($Text | ConvertFrom-Json) } catch { return $Text }
}

function Get-LogValue([string]$LogPath, [string]$Name) {
  if (-not (Test-Path -LiteralPath $LogPath)) { return $null }
  $line = @(Get-Content -LiteralPath $LogPath | Where-Object { $_ -match ('^' + [regex]::Escape($Name) + '=(\S+)') }) | Select-Object -Last 1
  if ($null -eq $line) { return $null }
  return ($line -replace ('^' + [regex]::Escape($Name) + '='), '').Trim()
}

# ───────────────────────────── 入参解析与预检 ─────────────────────────────

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PackageRoot = Resolve-FullPath (Join-Path $ScriptDir '..')
if (-not $OutDir) {
  $OutDir = Join-Path $PackageRoot ('native\reverse\out\run-win-privileged-matrix\' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
  # 输出目录里的驱动脚本 / cmd 同样经 Electron 与计划任务拉起，必须落在本地盘：脚本在共享上时改用 Public 目录。
  if (Test-IsUncPath $OutDir) {
    $OutDir = Join-Path $env:PUBLIC ('DroraCuaW17\privileged-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
  }
} elseif (Test-IsUncPath $OutDir) {
  Stop-Fatal "-OutDir 必须是本地盘目录（UNC 路径上的驱动脚本无法被 Electron 宿主拉起）: $OutDir"
}
if (-not (Test-Path -LiteralPath $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
$script:OutDir = Resolve-FullPath $OutDir
$OutDir = $script:OutDir

# 探针目录在 UNC 共享上 → 暂存闭包到本地；显式 -StageFrom 时始终暂存。
$script:StageDir = $null
$script:StagedCount = 0
$script:StagedBrokerEntry = $null
if ($StageFrom) {
  $script:StageDir = Join-Path $OutDir 'stage\zcode-cua-helper'
  $script:StagedCount = Stage-PackageClosure $StageFrom $script:StageDir
  if (-not $ProbeRoot) { $ProbeRoot = Join-Path $script:StageDir 'native\reverse' }
}
if (-not $ProbeRoot) { $ProbeRoot = Join-Path $PackageRoot 'native\reverse' }
if (Test-IsUncPath $ProbeRoot) {
  if (-not $script:StageDir) {
    $script:StageDir = Join-Path $OutDir 'stage\zcode-cua-helper'
    $script:StagedCount = Stage-PackageClosure $PackageRoot $script:StageDir
  }
  $requested = $ProbeRoot
  $ProbeRoot = Join-Path $script:StageDir 'native\reverse'
  Write-Output "  探针目录位于 UNC 共享，已暂存到本地: $requested -> $ProbeRoot（$script:StagedCount 个文件）"
}
$StartupProbe = Join-Path $ProbeRoot 'probe-win-startup-state.mjs'
if (-not (Test-Path -LiteralPath $StartupProbe)) { Stop-Fatal "找不到 probe-win-startup-state.mjs: $StartupProbe（可用 -ProbeRoot 指定）" }
if ($StageOnly) {
  Write-Output "STAGED $($script:StagedCount) files -> $script:StageDir"
  if ($script:StagedBrokerEntry) {
    Write-Output ("BROKER_ENTRY_OK " + $script:StagedBrokerEntry + "（域 9 e2e-fork 链所需的 @drora/drora-cua/broker 已随闭包暂存并建立 node_modules 联接）")
  }
  $verifier = Join-Path $script:StageDir 'tools\verify-win-alignment.mjs'
  Write-Output '后续（在交互桌面 Session 1 的普通 shell 中，先 set ELECTRON_RUN_AS_NODE=1）：'
  Write-Output ('  "<arm64 宿主 ZCode.exe>" "' + $verifier + '" --live --arch=arm64 --electron-arm64 "<arm64 宿主>" --orig-arm64 "<官方 arm64 ax_native.node>" --out "' + (Join-Path $OutDir 'verify-arm64') + '"')
  Write-Output ('  "<x64 宿主 ZCode.exe>" "' + $verifier + '" --live --arch=x64 --electron-x64 "<x64 宿主>" --orig-x64 "<官方 x64 ax_native.node>" --out "' + (Join-Path $OutDir 'verify-x64') + '"')
  Write-Output '  （--static-only 可在任意会话执行；x64 官方参照物缺省取暂存副本的 native/reverse/baseline/official-4.2.0-win-x64.node）'
  exit 0
}

$script:Archs = if ($Arch -eq 'both') { @('x64', 'arm64') } else { @($Arch) }
$RuntimeRoot = Join-Path $PackageRoot 'runtime\cua-helper'
$script:Config = @{
  x64 = @{
    Electron = $ElectronX64; Orig = $OrigAddonX64; Rebuilt = $RebuiltAddonX64
    RuntimeAddon = 'build\Release\ax_native.node'
    RepoOfficial = (Join-Path $PackageRoot 'native\reverse\baseline\official-4.2.0-win-x64.node')
  }
  arm64 = @{
    Electron = $ElectronArm64; Orig = $OrigAddonArm64; Rebuilt = $RebuiltAddonArm64
    RuntimeAddon = 'build\Release\win32-arm64\ax_native.node'
    RepoOfficial = $null
  }
}
foreach ($ArchKey in $script:Archs) {
  $entry = $script:Config[$ArchKey]
  $TitleArch = $ArchKey.Substring(0, 1).ToUpper() + $ArchKey.Substring(1)
  if (-not $entry.Rebuilt) { $entry.Rebuilt = Join-Path $RuntimeRoot $entry.RuntimeAddon }
  if (-not $entry.Orig) { $entry.Orig = $entry.RepoOfficial }
  if (-not $entry.Electron) { Stop-Fatal "[$ArchKey] 必须显式指定 -Electron$TitleArch（与产物同架构的 Electron 宿主）" }
  foreach ($kind in @('Electron', 'Orig', 'Rebuilt')) {
    if (-not $entry[$kind]) { Stop-Fatal "[$ArchKey] 缺少官方参照物，请传 -OrigAddon$TitleArch <官方 ax_native.node>" }
    if (-not (Test-Path -LiteralPath $entry[$kind])) { Stop-Fatal "[$ArchKey] $kind 文件不存在: $($entry[$kind])" }
    $entry[$kind] = Resolve-FullPath $entry[$kind]
  }
}

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Stop-Fatal '需在管理员或 SYSTEM 上下文运行（登记 SYSTEM / RunLevel Highest 计划任务的前置条件；prlctl exec 默认即 SYSTEM）'
}

if (-not $InteractiveUser) {
  $explorerProcess = Get-CimInstance Win32_Process -Filter "Name='explorer.exe'" |
    Where-Object { $_.SessionId -gt 0 } | Select-Object -First 1
  if (-not $explorerProcess) { Stop-Fatal '未发现交互桌面会话（没有 Session > 0 的 explorer.exe）：交互式计划任务不会启动' }
  $owner = Invoke-CimMethod -InputObject $explorerProcess -MethodName GetOwner
  if ($owner.ReturnValue -ne 0 -or -not $owner.User) { Stop-Fatal '无法确定交互桌面用户，请用 -InteractiveUser 指定' }
  $InteractiveUser = if ($owner.Domain) { "$($owner.Domain)\$($owner.User)" } else { $owner.User }
}

Write-Step "Layer 3 提权矩阵：架构 $($script:Archs -join '+')，交互用户 $InteractiveUser，输出 $OutDir"
Write-Output ('  运行身份: ' + $identity.Name + '（已提权）')
Write-Output ('  探针目录: ' + $ProbeRoot)

# ───────────────────────────── 生成脚本与 cmd ─────────────────────────────

# UIPI 驱动：进程内只加载一个 addon（addon 路径作 argv[1]），输出一份 JSON。
$DriverSource = @'
// 由 run-win-privileged-matrix.ps1 生成到输出目录。进程内只加载一个 addon，避免官方 / 我方互相污染
// 进程级状态（COM 套间、钩子、覆盖窗类）。用法：<electron> uipi-driver.mjs <addon> <targetPid> <mode>
import { createRequire } from "node:module";
import process from "node:process";

const [addonPath, targetPidArg, mode] = process.argv.slice(2);
const targetPid = Number(targetPidArg);
const out = {
  mode,
  addon: addonPath,
  hostArch: process.arch,
  selfPid: process.pid,
  isInteractiveSession: null,
  selfElevated: null,
  targetElevated: null,
  windows: 0,
  windowId: null,
  windowTitle: null,
  click: null,
  key: null,
  error: null,
};
const TARGET_TITLE = "DroraCuaUiPiTarget";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  const addon = createRequire(import.meta.url)(addonPath);
  out.isInteractiveSession = typeof addon.isInteractiveSession === "function" ? addon.isInteractiveSession() : null;
  out.selfElevated = addon.isTargetElevated(process.pid);
  out.targetElevated = addon.isTargetElevated(targetPid);
  // 靶窗由 powershell.exe 启动：等待标题恰好是 TARGET_TITLE 的 WinForms 窗出现，
  // 避免误抓 powershell.exe 刚启动时闪现的控制台窗口（r3 冒烟曾因此触发 invalid_target）。
  let wins = [];
  let main = null;
  for (let attempt = 0; attempt < 40 && !main; attempt += 1) {
    wins = addon.listWindows(targetPid) || [];
    main = wins.find((w) => w.title === TARGET_TITLE) || null;
    if (!main) await sleep(500);
  }
  out.windows = wins.length;
  if (!main) {
    out.error = `target window (${TARGET_TITLE}) not found (seen ${wins.length} windows)`;
  } else {
    out.windowId = main.window_id;
    out.windowTitle = main.title;
    const b = Array.isArray(main.bounds) ? main.bounds : [0, 0, 0, 0];
    // bounds = [x, y, w, h]（屏幕坐标），取靶窗中心点。
    const cx = Math.floor(b[0] + b[2] / 2);
    const cy = Math.floor(b[1] + b[3] / 2);
    out.click = await addon.postMessageClickAsync(main.window_id, targetPid, cx, cy, "left", 1);
    await sleep(300);
    out.key = await addon.postMessageKeyAsync(main.window_id, targetPid, "a");
  }
} catch (err) {
  out.error = String(err && err.message ? err.message : err);
}
process.stdout.write(JSON.stringify(out));
'@

# 高权靶窗：一个自有进程的 WinForms 窗口。不用记事本——Win11 记事本是单实例打包应用，再次启动可能
# 只是激活已有（非提权）实例，靶窗就不在 High IL 上了。窗口只接收本脚本投递的消息，无外部副作用。
$TargetSource = @'
# 由 run-win-privileged-matrix.ps1 生成：在调用方的完整性级别上显示一个空白 WinForms 窗口，直到被结束。
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$form = New-Object System.Windows.Forms.Form
$form.Text = 'DroraCuaUiPiTarget'
$form.StartPosition = 'CenterScreen'
$form.Size = New-Object System.Drawing.Size(480, 320)
$box = New-Object System.Windows.Forms.TextBox
$box.Multiline = $true
$box.Location = New-Object System.Drawing.Point(10, 10)
$box.Size = New-Object System.Drawing.Size(440, 260)
$box.Text = 'Drora CUA UIPI target'
$form.Controls.Add($box)
$form.Add_Shown({
  $form.Activate()
  [void]$box.Focus()
})
[System.Windows.Forms.Application]::Run($form)
'@

# cmd 文件公共头：宿主以 node 模式运行；清掉外层可能残留的隐式入参。
function Get-CmdHeader([string]$LogName) {
  return @(
    '@echo off',
    'setlocal',
    'set ELECTRON_RUN_AS_NODE=1',
    'set AX_NATIVE_ORIG=',
    'set AX_NATIVE_REBUILT=',
    'set ZCODE_CUA_CURSOR_OVERLAY=',
    ('set "LOG=' + (Join-Path $OutDir $LogName) + '"'),
    'call :main > "%LOG%" 2>&1',
    ('echo DONE > "' + (Join-Path $OutDir ($LogName -replace '\.log$', '.done')) + '"'),
    'exit /b 0',
    ':main'
  )
}

# 单架构的 startup-state official / ours / --compare 三步。$WithPids 为真时追加 --pids <explorer pid>
# （W11 清单 C 口径：High 上下文内追加 explorer pid，得到 32 个键）。
function Get-StartupLines([string]$Context, [string]$ArchKey, [bool]$WithPids) {
  $entry = $script:Config[$ArchKey]
  $upper = $ArchKey.ToUpper()
  $contextUpper = $Context.ToUpper()
  $pids = ''
  if ($WithPids) { $pids = ' --pids %EXPID%' }
  $official = Join-Path $OutDir "startup-$ArchKey-$Context-official.json"
  $ours = Join-Path $OutDir "startup-$ArchKey-$Context-ours.json"
  $compare = Join-Path $OutDir "startup-$ArchKey-$Context-compare.json"
  return @(
    "echo === startup-state $Context $ArchKey ===",
    ('"' + $entry.Electron + '" "' + $StartupProbe + '" --addon "' + $entry.Orig + '" --electron "' + $entry.Electron + '" --label "official-' + $Context + '-' + $ArchKey + '"' + $pids + ' --out "' + $official + '"'),
    "echo RC_${upper}_${contextUpper}_OFFICIAL=%ERRORLEVEL%",
    ('"' + $entry.Electron + '" "' + $StartupProbe + '" --addon "' + $entry.Rebuilt + '" --electron "' + $entry.Electron + '" --label "ours-' + $Context + '-' + $ArchKey + '"' + $pids + ' --out "' + $ours + '"'),
    "echo RC_${upper}_${contextUpper}_OURS=%ERRORLEVEL%",
    ('"' + $entry.Electron + '" "' + $StartupProbe + '" --compare "' + $official + '" "' + $ours + '" --out "' + $compare + '"'),
    "echo RC_${upper}_${contextUpper}_COMPARE=%ERRORLEVEL%"
  )
}

function Get-DriverLine([string]$ArchKey, [string]$Side, [string]$Mode) {
  $entry = $script:Config[$ArchKey]
  $addon = if ($Side -eq 'official') { $entry.Orig } else { $entry.Rebuilt }
  $json = Join-Path $OutDir "uipi-$ArchKey-$Mode-$Side.json"
  return @(
    ('"' + $entry.Electron + '" "' + (Join-Path $OutDir 'uipi-driver.mjs') + '" "' + $addon + '" %TARGETPID% ' + $Mode + ' > "' + $json + '"'),
    "echo RC_UIPI_$($ArchKey.ToUpper())_$($Mode.ToUpper())_$($Side.ToUpper())=%ERRORLEVEL%"
  )
}

# 在当前令牌（RunLevel Highest → High IL）上拉起一扇高权靶窗，pid 写入 <OutDir>\<PidName>，并读入 %TARGETPID%。
function Get-TargetLaunchLines([string]$PidName) {
  $pidPath = Join-Path $OutDir $PidName
  return @(
    ('del /Q "' + $pidPath + '" >nul 2>&1'),
    ('powershell -NoProfile -ExecutionPolicy Bypass -Command "$p = Start-Process -FilePath powershell.exe -ArgumentList @(''-NoProfile'',''-ExecutionPolicy'',''Bypass'',''-STA'',''-WindowStyle'',''Hidden'',''-File'',''' + $targetPath + ''') -PassThru; $p.Id | Set-Content -Path ''' + $pidPath + '''"'),
    'set TARGETPID=',
    ('set /p TARGETPID=<"' + $pidPath + '"'),
    'if not defined TARGETPID echo TARGETPID_MISSING'
  )
}

$S0Cmd = Join-Path $OutDir 's0.cmd'
$HighCmd = Join-Path $OutDir 'high.cmd'
$MedCmd = Join-Path $OutDir 'med.cmd'

$driverPath = Join-Path $OutDir 'uipi-driver.mjs'
$targetPath = Join-Path $OutDir 'uipi-target.ps1'
Set-Content -LiteralPath $driverPath -Value $DriverSource -Encoding UTF8
Set-Content -LiteralPath $targetPath -Value $TargetSource -Encoding UTF8

$s0Lines = @(Get-CmdHeader 's0.log') + @('whoami', 'echo === S0 SYSTEM SESSION 0 ===')
foreach ($ArchKey in $script:Archs) { $s0Lines += @(Get-StartupLines 's0' $ArchKey $false) }
$s0Lines += 'exit /b 0'
Set-Content -LiteralPath $S0Cmd -Value $s0Lines -Encoding ASCII

$highLines = @(Get-CmdHeader 'high.log') + @('whoami', 'whoami /groups | findstr /i "Mandatory Label"', 'echo === HIGH INTERACTIVE SESSION 1 ===')
$highLines += @(
  'set EXPID=',
  'for /f "tokens=2 delims=," %%P in (''tasklist /FI "IMAGENAME eq explorer.exe" /FO CSV /NH 2^>nul ^| findstr /i "explorer.exe"'') do if not defined EXPID set "EXPID=%%~P"'
)
foreach ($ArchKey in $script:Archs) { $highLines += @(Get-StartupLines 'high' $ArchKey $true) }
$medLines = @(Get-CmdHeader 'med.log') + @('whoami', 'whoami /groups | findstr /i "Mandatory Label"', 'echo === MEDIUM INTERACTIVE SESSION 1 ===')
if (-not $SkipUipi) {
  # High→High：每个「架构 × 侧」都对一扇全新拉起的高权靶窗发消息。首轮冒烟时两侧共用一扇窗，先跑的
  # 官方拿到 focus_missing、后跑的我方因前者的点击已把焦点交给控件而拿到 ok——同实现、不同初始状态
  # 的假差异。靶窗各用各的，两侧才处在同一初始状态。
  $killTargetLines = @('taskkill /PID %TARGETPID% /T /F >nul 2>&1', 'set TARGETPID=')
  foreach ($ArchKey in $script:Archs) {
    foreach ($side in @('official', 'rebuilt')) {
      $highLines += @('echo === UIPI high: fresh elevated target for ' + $ArchKey + ' / ' + $side + ' ===')
      $highLines += @(Get-TargetLaunchLines ("target-high-$ArchKey-$side.pid"))
      $highLines += @(Get-DriverLine $ArchKey $side 'high')
      $highLines += $killTargetLines
    }
  }
  # Medium IL 的任务不能自己拉起高权进程——那正是 UAC 同意 UI 的来源。MED 段的靶窗由 HIGH 段（已提权）
  # 拉起并保留，编排方收尾时结束。
  $highLines += @('echo === UIPI medium: elevated target kept for the Limited task ===')
  $highLines += @(Get-TargetLaunchLines 'target.pid')
  $medLines += @(('set /p TARGETPID=<"' + (Join-Path $OutDir 'target.pid') + '"'), 'if not defined TARGETPID echo TARGETPID_MISSING')
  foreach ($ArchKey in $script:Archs) { $medLines += @(Get-DriverLine $ArchKey 'official' 'medium') + @(Get-DriverLine $ArchKey 'rebuilt' 'medium') }
}
$highLines += 'exit /b 0'
$medLines += 'exit /b 0'
Set-Content -LiteralPath $HighCmd -Value $highLines -Encoding ASCII
Set-Content -LiteralPath $MedCmd -Value $medLines -Encoding ASCII

Write-Output ('  生成: ' + $S0Cmd + ' / ' + $HighCmd + ' / ' + $MedCmd)
if ($PlanOnly) {
  Write-Output '--- s0.cmd ---'; Get-Content -LiteralPath $S0Cmd | ForEach-Object { Write-Output ('  ' + $_) }
  Write-Output '--- high.cmd ---'; Get-Content -LiteralPath $HighCmd | ForEach-Object { Write-Output ('  ' + $_) }
  Write-Output '--- med.cmd ---'; Get-Content -LiteralPath $MedCmd | ForEach-Object { Write-Output ('  ' + $_) }
  return
}

# ───────────────────────────── 计划任务投递 ─────────────────────────────
# 与 W11 真机脚本（register.ps1 / register-highest.ps1）同一套做法：SYSTEM 账号跑 Session 0；
# LogonType Interactive 把矩阵投递到交互桌面，RunLevel 决定拿到的是 High 还是 Medium 令牌。
# 交互用户是本机 Administrators 成员且 EnableLUA=1 时：Limited 任务拿到过滤后的分割令牌
# （Medium IL），Highest 任务拿到完整令牌（High IL）。登记方已提权，所以 Highest 任务启动时
# 不经过 UAC 同意 UI。

function New-TaskSettings {
  return New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Seconds $TimeoutSeconds) -MultipleInstances IgnoreNew
}

function Register-SystemTask([string]$TaskName, [string]$CmdFile) {
  $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ('/c "' + $CmdFile + '"')
  $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  $task = New-ScheduledTask -Action $action -Principal $principal -Settings (New-TaskSettings)
  Register-ScheduledTask -TaskName $TaskName -InputObject $task -Force | Out-Null
  Start-ScheduledTask -TaskName $TaskName
  Write-Output ('  TASK_STARTED ' + $TaskName + ' (SYSTEM / Session 0) -> ' + $CmdFile)
}

function Register-InteractiveTask([string]$TaskName, [string]$CmdFile, [bool]$Highest) {
  $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ('/c "' + $CmdFile + '"')
  $runLevel = if ($Highest) { 'Highest' } else { 'Limited' }
  $principal = New-ScheduledTaskPrincipal -UserId $InteractiveUser -LogonType Interactive -RunLevel $runLevel
  $task = New-ScheduledTask -Action $action -Principal $principal -Settings (New-TaskSettings)
  Register-ScheduledTask -TaskName $TaskName -InputObject $task -Force | Out-Null
  Start-ScheduledTask -TaskName $TaskName
  Write-Output ('  TASK_STARTED ' + $TaskName + ' (' + $InteractiveUser + ' / RunLevel ' + $runLevel + ') -> ' + $CmdFile)
}

function Wait-Task([string]$TaskName, [string]$DoneFile, [string]$LogPath) {
  # 先等任务真正进入 Running（或直接写出完成标记），避免把「尚未启动」误判成「已退出」。
  $bootDeadline = (Get-Date).AddSeconds(60)
  while (-not (Test-Path -LiteralPath $DoneFile) -and (Get-Date) -lt $bootDeadline) {
    if ([string](Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue).State -eq 'Running') { break }
    Start-Sleep -Seconds 2
  }
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $idle = 0
  while (-not (Test-Path -LiteralPath $DoneFile)) {
    if ((Get-Date) -gt $deadline) { throw "计划任务 $TaskName 超时（$TimeoutSeconds 秒），日志: $LogPath" }
    Start-Sleep -Seconds 3
    $state = [string](Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue).State
    if ($state -eq 'Running') { $idle = 0 } else { $idle += 1 }
    # 连续两次观测都不在运行、又没有完成标记：启动失败或中途退出。
    if ($idle -ge 2 -and -not (Test-Path -LiteralPath $DoneFile)) {
      $info = Get-ScheduledTaskInfo -TaskName $TaskName -ErrorAction SilentlyContinue
      throw "计划任务 $TaskName 未写出完成标记即退出（State=$state，LastTaskResult=$($info.LastTaskResult)），日志: $LogPath"
    }
  }
}

function Remove-DoneMarker([string]$Name) {
  $done = Join-Path $OutDir $Name
  if (Test-Path -LiteralPath $done) { Remove-Item -LiteralPath $done -Force }
}

# ───────────────────────────── 结果判定 ─────────────────────────────

function Test-StartupContext([string]$Context, [int]$MinKeys, [int]$ExpectedSession, [string]$LogName) {
  $script:Results[$Context] = [ordered]@{}
  $logPath = Join-Path $OutDir $LogName
  $contextUpper = $Context.ToUpper()
  foreach ($ArchKey in $script:Archs) {
    $upper = $ArchKey.ToUpper()
    $tag = "[$Context/$ArchKey]"
    $official = Read-JsonFile (Join-Path $OutDir "startup-$ArchKey-$Context-official.json")
    $ours = Read-JsonFile (Join-Path $OutDir "startup-$ArchKey-$Context-ours.json")
    $compare = Read-JsonFile (Join-Path $OutDir "startup-$ArchKey-$Context-compare.json")
    $rc = [ordered]@{
      official = Get-LogValue $logPath "RC_${upper}_${contextUpper}_OFFICIAL"
      ours = Get-LogValue $logPath "RC_${upper}_${contextUpper}_OURS"
      compare = Get-LogValue $logPath "RC_${upper}_${contextUpper}_COMPARE"
    }
    $row = [ordered]@{
      rc = $rc
      compareOk = $null
      keysEqual = $null
      keysCompared = $null
      effectiveCompared = $null
      realDiffs = $null
      session = $null
      selfFacts = $null
      pass = $false
    }
    $rowPass = $true
    foreach ($side in @('official', 'ours', 'compare')) {
      if ($rc[$side] -ne '0') {
        $rowPass = $false
        Add-Failure "$tag $side 探针退出码 $($rc[$side])（应为 0）"
      }
    }
    # 退出码 0 却没有任何报告：宿主对主脚本静默空跑（Electron node 模式不接受 UNC 主脚本时的典型表现）。
    # 这种「什么都没发生」必须显式判失败，不能只报「缺报告」让人误以为是探针自身的问题。
    if ($null -eq $official -and $null -eq $ours -and $null -eq $compare -and $rc.Values -notcontains $null -and @($rc.Values | Where-Object { $_ -ne '0' }).Count -eq 0) {
      Add-Failure "$tag 三个探针均退出码 0 却没有产出任何报告：宿主静默空跑（主脚本位于 UNC 共享？脚本应位于本地盘: $StartupProbe）"
    }
    if ($null -eq $compare -or $null -eq $compare.PSObject.Properties['summary']) {
      $rowPass = $false
      Add-Failure "$tag 缺少 --compare 报告（official / ours / compare = $($null -ne $official) / $($null -ne $ours) / $($null -ne $compare)）"
    } else {
      $row.compareOk = $compare.summary.compareOk
      $row.keysEqual = $compare.summary.keysEqual
      $row.keysCompared = $compare.summary.keysCompared
      $row.effectiveCompared = $compare.summary.effectiveCompared
      $row.realDiffs = $compare.summary.realDiffs
      if ($null -ne $compare.summary.PSObject.Properties['ours']) { $row.session = $compare.summary.ours.session }
      if ($compare.summary.compareOk -ne $true) {
        $rowPass = $false
        Add-Failure "$tag 启动态对照未通过（failures: $($compare.summary.failures -join '; ')）"
      }
      # 键数下限是覆盖门槛：compareOk 只保证「比过的键都相等」，两侧同时跳过同样算通过。
      if ([int]$row.keysEqual -lt $MinKeys) {
        $rowPass = $false
        Add-Failure "$tag 逐键相等的键数 $($row.keysEqual)/$($row.keysCompared) 低于下限 $MinKeys（覆盖不足）"
      }
      if ([int]$row.realDiffs -ne 0) {
        $rowPass = $false
        Add-Failure "$tag REAL DIFF $($row.realDiffs)"
      }
      if ([int]$row.session -ne $ExpectedSession) {
        $rowPass = $false
        Add-Failure "$tag 会话号 $($row.session) 与预期 $ExpectedSession 不符"
      }
    }
    $row.selfFacts = [ordered]@{
      official = [ordered]@{
        startupError = Get-CallPlain $official 'startupError'
        isInteractiveSession = Get-CallPlain $official 'isInteractiveSession'
        screenCaptureStatus = Get-CallPlain $official 'screenCaptureStatus'
      }
      ours = [ordered]@{
        startupError = Get-CallPlain $ours 'startupError'
        isInteractiveSession = Get-CallPlain $ours 'isInteractiveSession'
        screenCaptureStatus = Get-CallPlain $ours 'screenCaptureStatus'
      }
    }
    if ($Context -eq 's0') {
      # spec §6 Layer 3 ① 的 Session 0 自述口径，official 与 ours 都要逐字命中。
      # 报告缺失时 plainJson 为 $null：ConvertFrom-Json 不能直接吃 $null，先经 ConvertFrom-PlainJson 归一。
      $expected = 'process is in Session 0 (no interactive desktop)'
      foreach ($side in @('official', 'ours')) {
        $facts = $row.selfFacts[$side]
        $startupError = ConvertFrom-PlainJson $facts.startupError
        $screenCaptureStatus = ConvertFrom-PlainJson $facts.screenCaptureStatus
        if ($startupError -ne $expected) {
          $rowPass = $false
          Add-Failure "$tag $side startupError() 应为 `"$expected`"，实际 $($facts.startupError)"
        }
        if ($facts.isInteractiveSession -ne 'false') {
          $rowPass = $false
          Add-Failure "$tag $side isInteractiveSession() 应为 false，实际 $($facts.isInteractiveSession)"
        }
        if ($screenCaptureStatus -ne 'denied') {
          $rowPass = $false
          Add-Failure "$tag $side screenCaptureStatus() 应为 `"denied`"，实际 $($facts.screenCaptureStatus)"
        }
      }
    }
    $row.pass = $rowPass
    $script:Results[$Context][$ArchKey] = $row
    $verdict = if ($rowPass) { 'PASS ' } else { 'FAIL ' }
    Write-Output ('  ' + $verdict + $tag + " keysEqual $($row.keysEqual)/$($row.keysCompared) · REAL DIFF $($row.realDiffs) · session $($row.session) · rc $($rc.Values -join '/')")
  }
}

function Test-UipiResults([string]$HighLogName, [string]$MedLogName) {
  $script:Results['uipi'] = [ordered]@{}
  $describe = {
    param($d)
    if ($null -eq $d -or $d.error) { return 'n/a' }
    $c = if ($d.click.ok -eq $true) { 'ok' } else { $d.click.error }
    $k = if ($d.key.ok -eq $true) { 'ok' } else { $d.key.error }
    return ("elevated=" + $d.targetElevated + ' click=' + $c + ' key=' + $k)
  }
  foreach ($ArchKey in $script:Archs) {
    $upper = $ArchKey.ToUpper()
    $tag = "[UIPI/$ArchKey]"
    $row = [ordered]@{ rc = [ordered]@{}; high = [ordered]@{}; medium = [ordered]@{}; pass = $false }
    $rowPass = $true
    foreach ($side in @('official', 'rebuilt')) {
      foreach ($mode in @('high', 'medium')) {
        $logName = if ($mode -eq 'high') { $HighLogName } else { $MedLogName }
        $rc = Get-LogValue (Join-Path $OutDir $logName) "RC_UIPI_${upper}_$($mode.ToUpper())_$($side.ToUpper())"
        $row.rc["$mode-$side"] = $rc
        if ($rc -ne '0') {
          $rowPass = $false
          Add-Failure "$tag $mode / $side 驱动退出码 $rc（应为 0）"
        }
        $data = Read-JsonFile (Join-Path $OutDir "uipi-$ArchKey-$mode-$side.json")
        $row[$mode][$side] = $data
        if ($null -eq $data) {
          $rowPass = $false
          Add-Failure "$tag $mode / $side 没有产出可解析的 JSON"
          continue
        }
        if ($data.error) {
          $rowPass = $false
          Add-Failure "$tag $mode / $side 驱动报错: $($data.error)"
          continue
        }
        if ($data.hostArch -ne $ArchKey) {
          $rowPass = $false
          Add-Failure "$tag $mode / $side 宿主架构 $($data.hostArch) 与 $ArchKey 不符"
        }
        $clickJson = if ($null -eq $data.click) { 'null' } else { $data.click | ConvertTo-Json -Compress }
        $keyJson = if ($null -eq $data.key) { 'null' } else { $data.key | ConvertTo-Json -Compress }
        if ($mode -eq 'high') {
          if ($data.targetElevated -ne $false) {
            $rowPass = $false
            Add-Failure "$tag High→High：isTargetElevated(靶窗) 应为 false，实际 $($data.targetElevated)"
          }
          if ($null -eq $data.click -or $data.click.ok -ne $true) {
            $rowPass = $false
            Add-Failure "$tag High→High postMessageClickAsync 应放行（ok:true），实际 $clickJson"
          }
          if ($null -eq $data.key -or $data.key.ok -ne $true) {
            $rowPass = $false
            Add-Failure "$tag High→High postMessageKeyAsync 应放行（ok:true），实际 $keyJson"
          }
        } else {
          if ($data.targetElevated -ne $true) {
            $rowPass = $false
            Add-Failure "$tag Medium→High：isTargetElevated(靶窗) 应为 true，实际 $($data.targetElevated)（靶窗不是 High IL？）"
          }
          if ($null -eq $data.click -or $data.click.ok -ne $false -or $data.click.error -ne 'refused') {
            $rowPass = $false
            Add-Failure "$tag Medium→High postMessageClickAsync 应返 {ok:false,error:refused}，实际 $clickJson"
          }
          if ($null -eq $data.key -or $data.key.ok -ne $false -or $data.key.error -ne 'refused') {
            $rowPass = $false
            Add-Failure "$tag Medium→High postMessageKeyAsync 应返 {ok:false,error:refused}，实际 $keyJson"
          }
        }
      }
    }
    # 官方与我方在两种令牌下的结论必须一致。
    foreach ($mode in @('high', 'medium')) {
      $official = $row[$mode]['official']
      $rebuilt = $row[$mode]['rebuilt']
      if ($null -eq $official -or $null -eq $rebuilt -or $official.error -or $rebuilt.error) { continue }
      foreach ($field in @('targetElevated', 'selfElevated')) {
        if ([string]$official.$field -ne [string]$rebuilt.$field) {
          $rowPass = $false
          Add-Failure "$tag $mode 两侧 $field 不一致: official=$($official.$field) rebuilt=$($rebuilt.$field)"
        }
      }
      foreach ($call in @('click', 'key')) {
        if ($null -eq $official.$call -or $null -eq $rebuilt.$call) { continue }
        if ([string]$official.$call.ok -ne [string]$rebuilt.$call.ok -or [string]$official.$call.error -ne [string]$rebuilt.$call.error) {
          $rowPass = $false
          Add-Failure "$tag $mode 两侧 $call 返回不一致: official=$($official.$call | ConvertTo-Json -Compress) rebuilt=$($rebuilt.$call | ConvertTo-Json -Compress)"
        }
      }
    }
    $row.pass = $rowPass
    $script:Results['uipi'][$ArchKey] = $row
    $verdict = if ($rowPass) { 'PASS ' } else { 'FAIL ' }
    $cells = foreach ($mode in @('high', 'medium')) {
      $mode + ': official(' + (& $describe $row[$mode]['official']) + ') rebuilt(' + (& $describe $row[$mode]['rebuilt']) + ')'
    }
    Write-Output ('  ' + $verdict + $tag + ' ' + ($cells -join ' | '))
  }
}

# ───────────────────────────── 收尾清理 ─────────────────────────────

function Invoke-Cleanup {
  $actions = $script:CleanupActions
  $pidFile = Join-Path $OutDir 'target.pid'
  if (-not $script:TargetPid -and (Test-Path -LiteralPath $pidFile)) {
    $text = (Get-Content -LiteralPath $pidFile -Raw).Trim()
    $parsed = 0
    if ([int]::TryParse($text, [ref]$parsed)) { $script:TargetPid = $parsed }
  }
  if ($script:TargetPid) {
    $target = Get-Process -Id $script:TargetPid -ErrorAction SilentlyContinue
    if ($target) {
      Stop-Process -Id $script:TargetPid -Force -ErrorAction SilentlyContinue
      [void]$actions.Add("结束高权靶窗 pid=$($script:TargetPid)")
    }
  }
  # HIGH 段每个「架构 × 侧」各拉起过一扇靶窗，正常路径由 cmd 自行 taskkill；中途失败残留的按 pid 文件收尾。
  # pid 可能已被复用：只结束命令行确实带着本脚本靶窗脚本的 powershell 进程。
  foreach ($stale in @(Get-ChildItem -LiteralPath $OutDir -Filter 'target-*.pid' -ErrorAction SilentlyContinue)) {
    $text = (Get-Content -LiteralPath $stale.FullName -Raw).Trim()
    $stalePid = 0
    if (-not [int]::TryParse($text, [ref]$stalePid)) { continue }
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$stalePid" -ErrorAction SilentlyContinue
    if ($proc -and $proc.CommandLine -and $proc.CommandLine.IndexOf($targetPath, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
      Stop-Process -Id $stalePid -Force -ErrorAction SilentlyContinue
      [void]$actions.Add("结束残留高权靶窗 pid=$stalePid ($($stale.Name))")
    }
  }
  # 残留宿主：命令行引用了输出目录的进程（都由本脚本拉起）。先算出自身的祖先链并排除——编排方
  # 的命令行里同样带着 -OutDir，不能连它一起结束。
  $all = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine)
  $protected = New-Object 'System.Collections.Generic.HashSet[int]'
  $cursor = [int]$PID
  while ($cursor -gt 0 -and $protected.Add($cursor)) {
    $self = $all | Where-Object { $_.ProcessId -eq $cursor } | Select-Object -First 1
    if (-not $self) { break }
    $cursor = [int]$self.ParentProcessId
  }
  $leftover = @($all | Where-Object {
    -not $protected.Contains([int]$_.ProcessId) -and $_.CommandLine -and
    $_.CommandLine.IndexOf($OutDir, [StringComparison]::OrdinalIgnoreCase) -ge 0
  })
  foreach ($proc in $leftover) {
    Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
    [void]$actions.Add("结束残留进程 $($proc.Name):$($proc.ProcessId)")
  }
  $tasks = @(Get-ScheduledTask -TaskName ($script:TaskPrefixValue + '*') -ErrorAction SilentlyContinue)
  foreach ($task in $tasks) {
    try {
      Stop-ScheduledTask -TaskName $task.TaskName -ErrorAction SilentlyContinue
      Unregister-ScheduledTask -TaskName $task.TaskName -Confirm:$false
      [void]$actions.Add('注销计划任务 ' + $task.TaskName)
    } catch {
      [void]$actions.Add('注销计划任务失败 ' + $task.TaskName + ': ' + $_.Exception.Message)
    }
  }
  $remaining = @(Get-ScheduledTask -TaskName ($script:TaskPrefixValue + '*') -ErrorAction SilentlyContinue)
  if ($remaining.Count -gt 0) {
    [void]$script:Failures.Add("仍有 $($remaining.Count) 个临时计划任务未注销: $(($remaining | ForEach-Object { $_.TaskName }) -join ', ')")
  }
}

# ───────────────────────────── 主流程 ─────────────────────────────

$LogS0 = 's0.log'
$LogHigh = 'high.log'
$LogMed = 'med.log'
$fatal = $null
try {
  if (-not $SkipSession0) {
    Write-Step '① S0：SYSTEM 计划任务（Session 0，无交互桌面）'
    Remove-DoneMarker 's0.done'
    Register-SystemTask ($TaskPrefix + 'S0') $S0Cmd
    Wait-Task ($TaskPrefix + 'S0') (Join-Path $OutDir 's0.done') (Join-Path $OutDir $LogS0)
    Test-StartupContext 's0' $Session0MinKeys 0 $LogS0
  }
  Write-Step '② HIGH：RunLevel Highest 交互计划任务（Session 1 / High IL）'
  Remove-DoneMarker 'high.done'
  Remove-DoneMarker 'med.done'
  $pidFile = Join-Path $OutDir 'target.pid'
  if (Test-Path -LiteralPath $pidFile) { Remove-Item -LiteralPath $pidFile -Force }
  Register-InteractiveTask ($TaskPrefix + 'HIGH') $HighCmd $true
  Wait-Task ($TaskPrefix + 'HIGH') (Join-Path $OutDir 'high.done') (Join-Path $OutDir $LogHigh)
  Test-StartupContext 'high' $HighMinKeys 1 $LogHigh
  if (-not $SkipUipi) {
    if (-not (Test-Path -LiteralPath $pidFile)) { throw "HIGH 段未写出高权靶窗 pid 文件: $pidFile（见 $LogHigh）" }
    $script:TargetPid = [int](Get-Content -LiteralPath $pidFile -Raw).Trim()
    Write-Step "③ MED：RunLevel Limited 交互计划任务（Session 1 / Medium IL），高权靶窗 pid $($script:TargetPid)"
    Register-InteractiveTask ($TaskPrefix + 'MED') $MedCmd $false
    Wait-Task ($TaskPrefix + 'MED') (Join-Path $OutDir 'med.done') (Join-Path $OutDir $LogMed)
    Test-UipiResults $LogHigh $LogMed
  }
} catch {
  $fatal = $_.Exception.Message
  Write-Output ('  FATAL ' + $fatal)
} finally {
  Write-Step '清理：结束高权靶窗与残留进程，注销全部临时计划任务'
  try { Invoke-Cleanup } catch { Write-Output ('  WARN 清理阶段异常: ' + $_.Exception.Message) }
}

$pass = ($null -eq $fatal -and $script:Failures.Count -eq 0)
$summary = [ordered]@{
  schemaVersion = 1
  tool = 'run-win-privileged-matrix'
  startedAt = $script:StartedAt
  finishedAt = (Get-Date).ToString('o')
  archs = $script:Archs
  interactiveUser = $InteractiveUser
  outDir = $OutDir
  packageRoot = $PackageRoot
  probeRoot = $ProbeRoot
  stageDir = $script:StageDir
  stagedFiles = $script:StagedCount
  stagedBrokerEntry = $script:StagedBrokerEntry
  session0MinKeys = $Session0MinKeys
  highMinKeys = $HighMinKeys
  skipSession0 = [bool]$SkipSession0
  skipUipi = [bool]$SkipUipi
  results = $script:Results
  fatal = $fatal
  failures = @($script:Failures)
  warnings = @($script:Warnings)
  cleanup = @($script:CleanupActions)
  pass = $pass
}
$summaryPath = Join-Path $OutDir 'summary.json'
$summary | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $summaryPath -Encoding UTF8

Write-Output ''
Write-Output '=== Layer 3 提权矩阵汇总 ==='
foreach ($ArchKey in $script:Archs) {
  if ($script:Results.Contains('s0')) {
    $row = $script:Results['s0'][$ArchKey]
    $verdict = if ($row.pass) { 'PASS' } else { 'FAIL' }
    Write-Output ('  S0   (Session 0 / SYSTEM)   ' + $verdict + " $ArchKey  keysEqual $($row.keysEqual)/$($row.keysCompared)  session $($row.session)")
  }
  if ($script:Results.Contains('high')) {
    $row = $script:Results['high'][$ArchKey]
    $verdict = if ($row.pass) { 'PASS' } else { 'FAIL' }
    Write-Output ('  HIGH (Session 1 / High IL)  ' + $verdict + " $ArchKey  keysEqual $($row.keysEqual)/$($row.keysCompared)  session $($row.session)")
  }
  if ($script:Results.Contains('uipi')) {
    $row = $script:Results['uipi'][$ArchKey]
    $verdict = if ($row.pass) { 'PASS' } else { 'FAIL' }
    Write-Output ('  UIPI (Medium→High / High→High) ' + $verdict + " $ArchKey")
  }
}
if (-not $script:Results.Contains('s0')) { Write-Output '  S0   未执行（-SkipSession0 或未执行到）' }
if (-not $script:Results.Contains('uipi')) { Write-Output '  UIPI 未执行（-SkipUipi 或未执行到）' }
foreach ($action in $script:CleanupActions) { Write-Output ('  清理: ' + $action) }
foreach ($warning in $script:Warnings) { Write-Output ('  WARN ' + $warning) }
foreach ($failure in $script:Failures) { Write-Output ('  FAIL ' + $failure) }
Write-Output ('结论: ' + $(if ($pass) { 'PASS' } else { 'FAIL' }) + "   summary.json: $summaryPath")
if ($null -ne $fatal) { exit 2 }
if (-not $pass) { exit 1 }
exit 0
