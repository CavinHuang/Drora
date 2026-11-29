# λ 类型参数 __func 族·OpenApp 双子族 $_17+$_18 + extra 侧同修归一（批次 18-F1，2026-11-22）——batch18-f1-openapp-lambda-batch18.md

任务面=收官施工1 F1：OpenApp block-literal 双子族 missing **14 枚/1,004B**（std-template
桶 0x41b58-0x41d20：plain `$_17` 族 7 枚 0x41b58-0x41bb4/360B + NonBlockingCall
`<TU ns T,$_18>` 族 7 枚 0x41cc0-0x41d20/644B）+ extra 域内 **10 行**（0x641f8
DroraBgOpenWorkItem dtor 88B／0x64250 `Function::New<$_0>` 252B／0x6434c
`TSF::New<String,$_1>` 364B／0x649a8-0x64a18 函数域 T `$_16` 族 7 枚）+连带监控
2 行（0x645fc/0x64620 shared_ptr<atomic\<bool\>\> block helper 对）。

**终局（F2 叠栈）：missing 14→0（双侧完整 raw mangled 名 join 14/14 实测）；
extra 10→8 清除+2 枚 compiler-inline-cost-model 门登记（第五类先例=F3 §五，见
§五.3）；canon（nmdiff15 冻结口径）official-only 173→**151**（F2 −8 后本批
**−14**）、ours-extra 229→**222**（F2 +1 后本批 **−8**）；missing 侧 ADDED=0；
extra 侧新名 +1（`Deferred::Deferred(napi_env*)`）伴同机制旧名 −1（`Deferred::
New`，基线 extra）——见 §五.3 门登记。**

施工域=沙箱 /tmp/batch18-f1-openapp（repo 生成器/binding.gyp/ax_native_mac.node
零触碰——施工域只读+最终两交付物写入；基线 sha256 `5ce546c7…`/957,192B 本会话
钉扎实测）。度量=canon v2 冻结件 nmdiff15.mjs 面内拷贝（仅改两输出路径，度量
逻辑 diff=0 实证；shuangcan16 先例）。

## 一、机制定谳（[S] 官方反汇编 + [T] 触发实验）

### 1.1 官方结构全解（otool/objdump 本会话实录）

- **主函数体**（0x10010-0x1102c，4,108B）：门（TypeError/Error 内联）→ url 解析
  （0x1097c-0x109e4，stringWithUTF8String/fullPathForApplication/fileURLWithPath）
  失败→`ResolvedBoolPromise`（0x10bc8）→ **nothrow new 24B 堆 Deferred**
  （0x109f4 `__ZnwmRKSt9nothrow_t`，[0]=env 0x10a04，napi_create_promise **三参**
  0x10a10 stub 0x94824 实读——napi.h:1481-1484 `Deferred{_env,_deferred,_promise}`
  24B 布局定谳）失败→ResolvedBoolPromise（0x10bac）→ jsCb `Function::New` 内联
  （0x10a5c-0x10aac，napi_create_function+napi_add_finalizer）→ TSFN `New` 内联
  （0x10b04-0x10b5c，ThreadSafeFinalize 16B `{nullptr,λ$_1{d}}` 0x10b0c stp
  xzr,x25）→ done `make_shared`（0x10be8-0x10c08）→ cfg（0x10c18-0x10c38 内联）→
  block（0x10c3c-0x10c8c，捕获 {done shared_ptr,tsfn,d} sp+0x40/sp+0x50 实读）→
  返回 `d->Promise()`（0x10d10 ldr {[d],[d+0x10]} 对）。
- **block_invoke**（0x414a8-0x41650）：swpalb 单次门（0x414e4）→ r=new(nothrow)
  24B（0x414f4，无预清零=非值初始化）→ 失败面（cbz 0x414fc）→ **NonBlockingCall
  单参重载**（0x41534-0x41560：CallbackWrapper 32B 直构自 λ，vtable 0xb4728=
  plain `$_17` 族+0x10）→ 成功面填 r（ok 0x41504-0x41510/code 0x41518/pid
  0x41524）→ **NonBlockingCall 双参重载**（0x41594-0x415c0，vtable 0xb4770=
  `$_18` 族+0x10，__func 捕获 {r,λ$_18{d}}）→ 入队失败 delete cw+r（0x415f4/
  0x415f8）→ 双路汇合 `Release()`（0x41600/0x41628→0x41634）。
- **λ$_17 operator()**（0x41bb4/268B）：`d->Resolve(Boolean::New(e,false))`——
  napi_get_boolean(env,0) 0x41bd4 + napi_resolve_deferred(d->_env,d->_deferred)
  0x41c44；单指针捕获 d。
- **λ$_18 wrapper operator()**（0x41d20/548B，官方值面定谳）：`ok && pid>=1 →
  Number(pid)`（napi_create_double 0x41d8c，ucvtf w8 int32→double）；`ok &&
  pid<1`（b.lt 有符号门 0x41d78）`→ true`（napi_get_boolean(env,1) 0x41e5c）；
  `!ok →` code!=0 时 NSLog（0x41d44-0x41d60，格式=同步版 0xb5ad8 同串，
  "%ld"×64 位 code）`+ false`（0x41df4）；尾 `delete res`（0x41ed8）。
  **旧稿「Resolve(bool(ok)) 单值面」系把 λ17 侧 0x41bd4 误读为整体 CallJS 面
  ——本批勘误（[S] 勘误登记）**。
- **finalizer λ$_1**（0x41770 Wrapper 反汇编）：`[d](Napi::Env){ delete d; }`——
  cbz x1 早退+ldr [data+8]→`__ZdlPv` 删 d+tail 删 data。TSFN 终结时释放堆
  Deferred（旧稿空 finalizer 零捕获形在堆 Deferred 引入后=泄漏面）。
- 机制载体（node-addon-api 7.1.1 实读）：单参重载 napi-inl.h:6000-6002
  （CallbackWrapper 直构自用户 λ）=plain 族；双参重载 napi-inl.h:6006-6011
  （体内 wrapper λ）=`$_18` 族。

### 1.2 TU 级 block-λ 计数机制（[T] 本会话探针矩阵）

小 TU 探针（/tmp/batch18-f1-openapp/probe/varB-D,F-N 共 13 件）：未调用 λ 占号
（varI $_2/varF $_1）、block 字面量本身不占（varH $_0）、未使用 block 内 λ 占号
（varJ $_1）、全局作用域 λ 跨 ns 占号且**位置无关**（varL/varM 均 $_1）。
**大 TU（make -O3 实测）与小 TU 判别**：宿主 λ 占位四轮全 +0（§三）——大 TU
计数仅被「符号名内 λ 闭包 mangling 事件」推进（发射符号的 λ 名），与 bibao17
「collect/enqueue 14→16」的真实机制一致（两 λ=noinline 发射）；未发射闭包（未
调用/内联消隐/死 block）不占号。**结论：本域无合规新增档位源，+1 档由 F2
（DragAsync `$_0` 族 8 枚发射=C1/__func 符号名 λ mangling 事件+1）供给。**

## 二、逐枚甄别表

### 2.1 missing 14 枚（→0=F2+F1 叠栈双侧完整 raw mangled 名 join 14/14）

| # | 官方锚（地址/字节） | 族 | 施工承载 | 状态 |
|---|---|---|---|---|
| 1-7 | 0x41b58/4B、0x41b5c/4B、0x41b60/52B、0x41b94/24B、0x41bac/4B、0x41bb0/4B、0x41bb4/268B | plain `$_17`（D1/D0/__clone/__clone(base)/destroy/destroy_deallocate/cl） | block 内 alloc 失败面 `tsfn.NonBlockingCall([d](Env,Function){d->Resolve(Boolean::New(e,false));})` 单参重载→CallbackWrapper 直构 | ✅join |
| 8-14 | 0x41cc0/4B、0x41cc4/4B、0x41cc8/56B、0x41d00/24B、0x41d18/4B、0x41d1c/4B、0x41d20/548B | NonBlockingCall`<N12_GLOBAL__N_131BackgroundApplicationOpenResult,$_18>`（同 7 法） | ① TU 匿名 ns struct+成功面 `tsfn.NonBlockingCall(r,[d](Env,Function,T*){官方值面})` 双参重载 | ✅join |

### 2.2 extra 10 行处置

| 行 | 官方侧名（地址/字节） | 处置 | 状态 |
|---|---|---|---|
| 175 | `OpenApp…DroraBgOpenWorkItem::~D1` 0x641f8/88B | ③退役：std::string 双字段非平凡 dtor 结构撤销，主函数体 nothrow 负载改官方形（堆 Deferred） | ✅消除 |
| 176 | `Function::New<$_0>` 0x64250/252B | §五.3 门（compiler-inline-cost-model） | ◐登记 |
| 177 | `TSF::New<String,$_1>` 0x6434c/364B | §五.3 门 | ◐登记 |
| 180-186 | 函数域 T `$_16` 族 7 枚 0x649a8-0x64a18 | ① TU 级化+②双 λ 后族整体转型 join | ✅消除 |

### 2.3 连带监控 2 行（域外，前后态核验）

0x645fc/0x64620 `___copy/destroy_helper_block…ZTSNSt3__110shared_ptrINS_6atomicIbEEEE`：
本批前后均为 extra 恰 1 对（终态 0x64c2c/0x64c50 nm 实测）——OpenApp block 仍
恰一个 done(shared_ptr) 捕获，shared_ptr 捕获 block 总数 8 对不变。**非本批
域，不施工不claim**。

## 三、②档位校准记录（一次一档，过冲回退）

| 轮 | 档位动作 | make 构建 block λ 实测 | 裁定 |
|---|---|---|---|
| 0 | 基线（repo 产物） | `$_16`（单 block λ） | 起点 |
| 1 | 未调用无捕获 λ（同步版宿主） | `$_16/$_17` +0 | 占位不占号 |
| 2 | 未调用有捕获 λ（同位） | `$_16/$_17` +0 | 同上 |
| 3 | 未调用 λ 移 blockless 宿主（BgAppOpenMakeConfig） | `$_16/$_17` +0 | 同上 |
| 4 | 同函数已调用 trivial λ（withinDeadline 先例形）+未使用 block 内 λ（varJ 形） | `$_16/$_17` +0 | 同上；§1.2 机制定谳 |
| 5 | **F2 叠栈**（DragAsync `$_0` 族 8 枚发射） | `$_17/$_18` ✅ | 终态（join 14/14） |

四轮占位全部撤除（终态生成器无任何占位 λ——过冲回退执行）；F2 为唯一合规 +1
源。**护栏实测：OpenApp 直系 λ `$_0`(jsCb)/`$_1`(finalizer) 函数内序全轮不变
（CallbackData<$_0,void>/ThreadSafeFinalize<void,$_1> canon 恒 join）。**

## 四、演练记录（全链路实测，沙箱 /tmp/batch18-f1-openapp）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 基线钉扎 | repo ax_native_mac.node sha256 | `5ce546c7…`/957,192B（第八十七轮） |
| 基线度量 | nmdiff15 面内拷贝（逻辑 diff=0）官方 vs repo 产物 | official-only **173/45,088B**、ours-extra **229/62,284B** |
| 沙箱快照 | cp -R repo reverse+node-addon-api 拷顶层（packages/…/native/reverse 同构路径） | cmp 生成器逐字节一致 |
| 叠栈应用 | F2（repo batches/batch18-f2…py）→本批 .py --check(0)→apply(0) | 2/2 ops+5/5 witnesses；与施工态+哨兵外逐字节一致 |
| 生成/构建 | generate→node-gyp configure→make Release | 136 exports/136 implemented；960,840B、0 error |
| 导出验收 | node require Object.keys | **136** |
| λ 编号 | nm t/T `Ub_E4$_N` | **`$_17`×7+`$_18`×7**（NBC 族=$_18 确认） |
| 终态度量 | 同基线链 | official-only **151/43,372B**（−22 vs 基线=F2 −8+本批 −14）、ours-extra **222/61,940B**（F2 +1 后本批 −8）；faces std-template 54→32 |
| 「→0」断言 | 双侧 nm -p raw mangled 名逐串 join | **14/14 JOIN**；域残留 0x41b58-0x41d20=0；域内 extra 名残留=0 |
| missing 集合差分 | canon 名级 diff（终态 vs 基线） | 本批恰删 14 行=目标域；ADDED=空 |
| extra 集合差分 | 同上（vs 基线含 F2 面） | 本批删 8+新增 1（Deferred ctor，§五.3）+F2 面（outlined/族改）——净 −8（229→222 含 F2 +1） |
| 行为探针（只读面） | node require：双空→false；4096→false；不存在 bundle→false；0 参→TypeError 文案逐字 | 四面全符（未真实注入/未碰剪贴板/未画窗——有效参路径=真 app 启动面禁触不探针） |
| 二次复演 | 新鲜 reverse cp→F2→本批→generate→cmp .mm | **MM-OUTPUT-IDENTICAL**；重建 960,824B（16B=LC_UUID/签名回声，F3 同记）+`$_17/$_18` 复现 |
| 批次脚本语义 | pristine --check(0)→apply(0)→reapply(3)→applied --check(0) | 全过；pristine(无 F2)应用 exit 0（锚 F2 无关——序独立） |
| F1 单独对照 | 无 F2 仅本批 | 173/45,088B+**235**/62,760B（族落 `$_16/$_17` 未 join=叠栈序差，非锚失败） |

## 五、关键取证（[S]/[I]/[T]/[E] 四级）

1. **[S] 官方 21 枚 OpenApp 族符号 nm+五段反汇编**（主函数体 0x10010-0x1102c/
   block_invoke 0x414a8-0x41650/λ17 0x41bb4-0x41c98/λ18 0x41d20-0x41ef0/
   finalizer 0x41770-0x417a0；stub 解析 otool -Iv：0x94500 nothrow new、
   0x94824 napi_create_promise、0x947f4 napi_create_double、0x94278 NSLog、
   0x94a04 napi_resolve_deferred）——§1.1 全部锚点在案。
2. **[T] 计数机制 13 探针+大 TU 四轮**（§1.2/§三）；**[T] mini V1-V7 内联二分**
   （V1/V3/V4/V6 内联、V5 +TypeError 门起外联、V7 helper 法破坏 λ 上下文）。
3. **◐compiler-inline-cost-model 门登记（3 枚，第五类先例=F3 §五）**：
   `Function::New<$_0>`（0x64250）/`TSF::New<String,$_1>`（0x6434c）/伴生
   `Deferred::Deferred(napi_env*)`（新名，替换同机制基线 extra `Deferred::New`
   ——net 0）。官方 4,108B 调用体全内联（0x10a5c/0x10b04/0x10a04 序列实录）；
   我方 -O3 同构 [S] 钉扎调用面外联（mini 二分=调用体超内联代价阈；helper/
   改序/旗面（F3 K 系全域对照）均不可采或全域扰动）。**门=两侧编译器内联
   代价模型代差（物理差），循「物理差走升级裁定先例」**，解锁面=官方同代
   编译器，非本域施工权限；账簿行建议改注本台账（整合员终局更新权）。
4. **[E] 值面勘误与登记**：λ18 官方三值面（Number(pid)/true/false+NSLog）=
   [S] 反汇编定谳后忠实还原（旧稿 bool(ok) 单值面勘误，.py 注释在案）；运行
   时值面不可探针（真实 app 启动=注入面禁触），以反汇编+只读门探针（§四）
   为证。pid<1→true、code!=0 NSLog 门=官方实录逐位承载。
5. **[I] 推断面**：官方主函数体 nothrow 负载=Deferred（[S] 24B+三参 create_
   promise+env 存逐位）；返回对 {d->_env,d->_promise}（0x10d10 实录）。

## 六、锚清单（batch18-f1-openapp-lambda-batch18.py）

- op F1-1-TU-NS-STRUCT-AND-RENAME：`Napi::Value OpenApplicationInBackgroundAsync
  (const Napi::CallbackInfo &info) {` 前插 TU 匿名 ns struct 注释块+定义
  （①③）；
- op F1-2-OPENAPP-BODY-RESTRUCTURE：S6 注释块（`// [S] micro-stray S6…`）起至
  `return d.Promise();\n}` 整段替换（③主函数体官方形+②block 双 λ+哨兵
  `[BATCH18-F1-OPENAPP-APPLIED]`）；
- witnesses W1-W5：Async 宿主/同步版宿主/BgAppOpenResolveUrl/BgAppOpenMakeConfig/
  DragAsync 宿主（W5=叠栈前提见证）。重复应用 exit 3；--check 已应用 exit 0；
  锚失配 exit 2。

## 七、整合员交接（第八十八轮）

1. **叠栈序**：F1 的 `$_17/$_18` join 依赖 F2 先行（§三轮 5；F1 单独=族落
   `$_16/$_17`，173/235——非缺陷）。F3 无源差分（零影响）。
2. **门登记 3 枚**（§五.3）+监控行 2 枚（§2.3）随本台账；豁免账簿终局更新权
   在整合员。
3. 产物升格：F2+F1 叠栈构建（960,840B，136 导出）为 canon 151/222 实测载体。
