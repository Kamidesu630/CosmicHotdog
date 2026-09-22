# Local Flow Field Phase 1 增量方向修订案

> 本文基于现有《Local Flow Field Codex Implementation》与《Local Flow Field 第一阶段补充与修正规格》继续修订。
>
> 若本文与前两份文档在“玩家 Target Cell 变化后的 Flow 更新策略”上存在冲突，以本文为准。
>
> 本次修订不改变现有 2048×2048 Local Flow、32×32 Cell、64×64 Grid、DIRECT / FLOW / RECOVER、Obstacle Inflation、Corner Cutting、Recovery、Window 滑动 Cost 更新等基础架构。
>
> 本次只重点修订：
>
> **玩家移动导致 Target Cell 改变时，不再默认要求每次立即 Full Rebuild 全部 4096 Cell 的 Integration + Direction。**
>
> 新方案改为：
>
> **权威 Full Flow + 高频 Local Direction Patch + 条件式 Full Rebuild。**

---

# 1. 当前固定规格保持不变

```text
Flow World Size : 2048 × 2048 px
Flow Cell Size  : 32 × 32 px
Flow Grid       : 64 × 64
Cell Count      : 4096
```

Flow Window 仍跟随玩家附近区域。

Flow Window 外：

```text
DIRECT
直接追玩家
不使用高精度导航
允许忽略地形
```

Flow Window 内：

```text
FLOW
共享 Local Flow Field
正常绕障碍
```

原有以下机制全部保留：

- World / World Cell / Local Cell 三套坐标严格区分。
- Cost Field 与地图系统解耦。
- Cost Field 考虑 NAV_AGENT_RADIUS / Obstacle Inflation。
- 八方向移动，正交 Cost=10，对角 Cost=14。
- 禁止 Corner Cutting。
- Target Blocked 时解析最近合法 Target。
- DIRECT / FLOW 使用 Enter Rect / Exit Rect Hysteresis。
- RECOVER / RECOVER_FAILED。
- Flow Window 可一次移动多格。
- Window 移动只更新新进入区域的 Cost。
- TypedArray 与低 GC 原则。
- Separation 不得破坏导航合法性。

---

# 2. 本次修订的核心问题

旧方案规定：

```text
Player进入新的32px World Cell
        ↓
Target Cell变化
        ↓
Integration Full Rebuild
        ↓
Direction Full Rebuild
```

对于 64×64 Flow Grid：

```text
4096 Cell
```

玩家如果高速移动，例如：

```text
3 ~ 5 Cell / second
```

则可能出现：

```text
3 ~ 5 次 Full Rebuild / second
```

从绝对 Integration Cost 看，这是正确的：

玩家目标从 A 移动到 B 后，绝大部分 Cell 到目标的累计距离都会发生变化。

但是怪物运行时真正消费的是：

```text
Direction Field
```

而不是：

```text
绝对 Integration Cost
```

典型情况下：

```text
Target A → 相邻 Target B
```

虽然大量 Integration 数值变化，但大部分远场 Cell 的最佳移动方向仍然完全一致。

因此：

> “Integration 数值发生变化”不应自动等价为“Direction 必须全场重建”。

---

# 3. 新设计原则

Flow 数据分为两层：

```text
Authoritative Base Flow
+
Local Direction Patch
```

即：

```text
Cost Field
    ↓
Base Integration Field
    ↓
Base Direction Field
    ↓
Local Direction Patch
    ↓
Monster最终导航方向
```

其中：

## Base Flow

由最近一次完整 Flow Rebuild 生成。

包含：

```text
baseIntegrationField
baseDirectionField
baseTargetCell
```

它是当前导航系统的：

```text
Authoritative / Ground Truth Base
```

负责：

- 大尺度绕障。
- Reachable 判断。
- Recovery 合法区域判断。
- 障碍物两侧路线选择。
- 复杂地形全局路径结构。

## Local Direction Patch

用于玩家在 Base Target 附近移动时，对最终几格路径进行实时修正。

包含：

```text
patchDirectionField
patchValidField
patchTargetCell
```

负责：

- 高频跟随当前 Player Target。
- 修正 Base Flow 最终仍指向旧 Target 的问题。
- 避免玩家每跨一个 Cell 都 Full Rebuild 4096 Cell。

---

# 4. Integration 的语义不得破坏

本次修订明确：

> 不把旧 Integration Field 改造成“半正确”或“允许随意过期的当前目标距离场”。

它改名/明确语义为：

```text
baseIntegrationField
```

其含义严格为：

```text
到 baseTargetCell 的精确最低累计 Cost
```

因此：

```text
baseIntegrationField
```

仍可以安全用于：

- Reachable。
- RECOVER。
- Full Flow 校验。
- Base Direction 生成。
- Debug。
- Full Rebuild Ground Truth。

禁止：

```text
baseIntegrationField 明明仍对应 Target A，
却对外宣称它是到当前 Player Target B 的精确距离。
```

所有接口必须明确区分：

```text
baseTargetCell
currentTargetCell
```

---

# 5. Base Target 与 Current Target

新增两个 Target 概念：

```ts
baseTargetCell: number;
currentTargetCell: number;
```

含义：

## currentTargetCell

当前玩家经过 Target Resolve 后的实际导航目标。

玩家每跨一个 32px World Cell：

```text
Player Cell变化
    ↓
Resolve Target
    ↓
currentTargetCell更新
```

## baseTargetCell

最近一次 Full Rebuild 时使用的 Target。

只有 Full Rebuild 完成后：

```text
baseTargetCell = currentTargetCell
```

因此允许短时间存在：

```text
baseTargetCell != currentTargetCell
```

---

# 6. 玩家普通跨格不再直接 Full Rebuild

旧：

```text
Target变化
    ↓
Full Integration
    ↓
Full Direction
```

新：

```text
Target变化
    ↓
Resolve currentTarget
    ↓
判断能否 Local Patch
       /        \
     YES         NO
      |           |
Local Patch   Full Rebuild
```

---

# 7. Local Patch 的核心思想

假设：

```text
Base Target = A
Current Target = B
```

旧 Base Flow 会把怪物送向：

```text
A
```

如果 A 与 B 距离很近，而且二者处于相同局部可通行区域：

```text
远场怪物
    ↓
Base Direction
    ↓
接近 A
    ↓
Local Patch
    ↓
B
```

因此不要求远场所有 Cell 立即知道：

```text
“我到 B 的绝对距离是多少”
```

只要求：

```text
“原有路径仍然可以把我送到 B 附近，
进入 Patch 区域后能够继续正确到达 B。”
```

---

# 8. Patch Region

Local Patch 必须是一个明确的局部区域。

建议第一版：

```ts
PATCH_RADIUS_CELLS = 6;
```

即围绕：

```text
baseTargetCell
currentTargetCell
```

构造局部 Dirty / Patch 区域。

Patch Region 必须至少覆盖：

```text
Base Target
Current Target
二者之间区域
周围一定 Safety Margin
```

不能只固定以 Current Target 为中心而忽略 Base Target。

概念：

```text
        Patch Region

   ┌─────────────────┐
   │                 │
   │      A → B      │
   │                 │
   └─────────────────┘
```

A = Base Target

B = Current Target

---

# 9. Patch 不是简单“朝玩家直线走”

禁止实现为：

```ts
patchDirection = normalize(player - cell);
```

因为 Patch Region 内仍可能存在：

- 树木。
- 墙体。
- 遗迹。
- Blocked Cell。
- Corner Cutting。
- 狭窄通道。

Patch 必须继续遵守：

```text
Cost Field
Walkable
10 / 14 Cost
Corner Cutting
```

因此 Local Patch 本质仍是：

```text
一个小范围局部导航场
```

而不是 Direct Chase。

---

# 10. Local Patch 的生成

推荐第一阶段实现方式：

在 Patch Region 内，以：

```text
currentTargetCell
```

作为局部目标。

生成：

```text
patchIntegration
patchDirection
```

但是 Patch Integration 只存在于局部工作区，不替换 Base Integration。

数据可使用固定预分配 TypedArray：

```ts
patchIntegrationField: Uint16Array;
patchDirectionField: Uint8Array;
patchValidField: Uint8Array;
```

禁止每次 Patch：

```text
new Array
new Map
new Set
new Vec2
```

---

# 11. Patch 必须与 Base Flow 正确衔接

这是本方案最重要的正确性条件。

Local Patch 不能仅保证：

```text
Patch内部可以到Current Target
```

还必须保证：

```text
Base Flow进入Patch Region后
可以被Patch接管
```

因此 Patch Region 的边界需要检查：

```text
Boundary Compatibility
```

对 Patch 边界上的可达 Cell：

如果 Base Direction 会把怪物引入 Patch Region，并且该 Cell 在 Patch 中可以到达 Current Target：

```text
Compatible
```

否则：

```text
Potentially Invalid
```

如果出现明显的边界断裂、不可达或路径反转：

```text
Local Patch失败
    ↓
Full Rebuild
```

---

# 12. 不采用“Direction不变就绝对停止传播”作为唯一正确性规则

本次修订明确避免一种危险实现：

```text
Target变化
↓
从Target向外传播
↓
发现某一圈Direction没变
↓
立即认为外部全部安全
```

这在复杂地形下不一定成立。

例如：

```text
两个远距离通道
障碍物两侧绕行
狭窄门洞
U形障碍
```

玩家只移动一个 Cell，也可能改变远处某个分岔点的最优路线。

因此：

> Direction 稳定可以作为优化信号，但不能单独作为全局正确性的数学证明。

第一版修订优先采用：

```text
有限 Local Patch
+
严格 Fallback
```

而不是未经验证的无限 Direction 增量传播。

---

# 13. 什么时候允许 Local Patch

建议同时满足：

```text
1. Cost Field没有变化
2. Flow Window Origin没有变化
3. Base Flow当前为READY
4. currentTarget合法
5. baseTarget合法
6. Base Target与Current Target距离较近
7. 二者位于同一局部可通行区域
8. Patch可以成功建立
9. Patch边界兼容检查通过
```

才允许：

```text
PATCH_READY
```

---

# 14. Patch 最大 Target 偏移

新增：

```ts
PATCH_MAX_TARGET_DISTANCE_CELLS = 4;
```

含义：

如果：

```text
distance(baseTargetCell, currentTargetCell)
<= 4 Cell
```

可以尝试 Local Patch。

超过：

```text
4 Cell
```

直接：

```text
Full Rebuild
```

第一版建议从：

```text
4 Cell
```

开始测试。

32px Cell 下：

```text
4 Cell = 128px
```

玩家即使 1 秒移动 3~5 Cell：

通常也只需要约：

```text
1次左右 Full Rebuild / second
```

其余跨格由 Local Patch 接管。

具体数值必须通过真机与导航正确性测试调整。

---

# 15. Flow Window 移动时仍优先 Full Rebuild

如果：

```text
Window Origin变化
```

则：

```text
Cost坐标映射变化
新区域进入Flow
旧区域离开Flow
```

第一版不要同时叠加：

```text
Window Incremental Cost
+
Target Local Patch
+
Base Flow继续复用
```

导致状态过于复杂。

因此 Phase 1 修订版规定：

```text
windowDirty == true
    ↓
更新 Cost Field
    ↓
Full Rebuild Base Integration
    ↓
Full Rebuild Base Direction
    ↓
清空 Patch
```

后续 Profile 证明 Window Full Rebuild 成为瓶颈，再单独优化。

---

# 16. Cost Dirty 时必须 Full Rebuild

如果：

```text
costDirty == true
```

包括：

- Window滑动。
- 动态障碍。
- 地形改变。
- 导航障碍数据改变。

则必须：

```text
Resolve Target
↓
Full Base Integration
↓
Full Base Direction
↓
baseTarget = currentTarget
↓
Clear Patch
```

禁止在旧 Base Flow 上继续叠加 Patch。

---

# 17. Full Rebuild 仍然是权威兜底

Full Rebuild 永远保留。

触发条件至少包括：

```text
INITIAL BUILD

Window移动

Cost Dirty

Teleport

Patch Target距离超过阈值

Patch构建失败

Patch无法到达Current Target

Patch边界兼容失败

Base Flow状态异常

Target Recovery发生大幅跳变

Debug验证发现Patch与Ground Truth明显冲突
```

Full Rebuild 完成：

```text
baseIntegrationField = 精确
baseDirectionField = 精确
baseTargetCell = currentTargetCell

patchValidField = clear
```

---

# 18. 怪物最终 Direction 查询

原：

```text
Direction = directionField[cell]
```

修订为：

```text
如果 Cell 存在有效 Patch Direction
    ↓
使用 Patch Direction
否则
    ↓
使用 Base Direction
```

伪代码：

```ts
queryDirection(cell): FlowQueryStatus {

    if (!isInsideFlow(cell)) {
        return OUTSIDE;
    }

    if (!isWalkable(cell)) {
        return BLOCKED;
    }

    if (isCurrentTargetCell(cell)) {
        return AT_TARGET;
    }

    if (patchValidField[cell]) {
        return PATCH_DIRECTION;
    }

    if (baseIntegrationField[cell] == UNREACHABLE) {
        return UNREACHABLE;
    }

    return BASE_DIRECTION;
}
```

实际枚举名称可按工程现状调整。

---

# 19. AT_TARGET 必须基于 Current Target

旧逻辑可能使用：

```text
monsterCell == targetCell
```

修订后必须明确：

```text
monsterCell == currentTargetCell
```

才属于：

```text
AT_TARGET
```

如果怪物到达：

```text
baseTargetCell
```

但：

```text
baseTargetCell != currentTargetCell
```

不能认为已经到达目标。

此时应该：

```text
读取Patch
↓
继续前往Current Target
```

---

# 20. Reachable 的语义

由于 Base Integration 对应：

```text
baseTargetCell
```

所以：

```text
baseIntegration != UNREACHABLE
```

表示：

```text
该Cell可以到达Base Target
```

在 PATCH_READY 状态下，还需要保证：

```text
Base Target / Base Flow
与
Current Target / Patch
```

已经成功连接。

只有 Patch Compatibility 成功后，才允许继续把 Base Reachable 视为：

```text
可以通过Base Flow + Patch最终到达Current Target
```

如果 Patch 无法建立：

```text
不得继续使用旧Base Flow假装Current Target可达
```

必须 Full Rebuild 或进入明确失败状态。

---

# 21. Recovery 保持使用权威 Base 数据

RECOVER 不直接依赖 Patch 做大范围合法性判断。

Recovery Cell 至少满足：

```text
Walkable
&&
Base Reachable
```

并且当前 Flow 状态必须保证：

```text
Base → Patch → Current Target
```

链路有效。

如果 Recovery 发生在 Patch Region：

可以优先选择：

```text
Walkable
+
Patch Reachable
```

Cell。

如果无法保证：

```text
Full Rebuild
```

优先正确性，不在 Recovery 内叠加复杂猜测。

---

# 22. 新 Flow 状态建议

可在现有状态基础上增加：

```ts
enum FlowFieldState {
    UNINITIALIZED,
    BUILDING,
    READY,
    PATCH_BUILDING,
    PATCH_READY,
    INVALID_TARGET,
    BUILD_FAILED,
}
```

或者保持：

```text
FlowFieldState
+
PatchState
```

两个状态机。

更推荐拆分：

```ts
enum PatchState {
    NONE,
    BUILDING,
    READY,
    FAILED,
}
```

避免 Base Flow 与 Patch 状态混在一起。

---

# 23. Dirty Flag 修订

原：

```ts
targetDirty
windowDirty
costDirty
flowDirty
```

修订建议：

```ts
targetDirty: boolean;
windowDirty: boolean;
costDirty: boolean;

baseFlowDirty: boolean;
patchDirty: boolean;
```

关系：

```text
Player跨Cell
    ↓
targetDirty
    ↓
如果可Patch
    ↓
patchDirty

否则
    ↓
baseFlowDirty
```

Window：

```text
windowDirty
    ↓
costDirty
    ↓
baseFlowDirty
```

Cost：

```text
costDirty
    ↓
baseFlowDirty
```

---

# 24. 修订后的 Update 流程

```text
Player Update
    ↓
计算 Player World Cell
    ↓
Player Cell变化？
    ├─ NO
    │
    └─ YES
         ↓
      targetDirty
         ↓
Resolve Current Target
         ↓
检查 Window Recenter
         ↓
Window Origin变化？
    ├─ YES
    │    ↓
    │ windowDirty
    │    ↓
    │ costDirty
    │    ↓
    │ 更新Cost
    │    ↓
    │ Full Rebuild
    │
    └─ NO
         ↓
      costDirty？
       ├─ YES → Full Rebuild
       │
       └─ NO
            ↓
       Target变化？
            ↓
    Can Build Local Patch？
        /            \
      YES             NO
       |               |
 Build Patch      Full Rebuild
       |
 Patch Valid？
   /       \
 YES        NO
  |          |
PATCH_READY  Full Rebuild
```

---

# 25. Full Rebuild 流程

```text
Resolve Current Target
    ↓
Clear Patch
    ↓
Build Base Integration
    ↓
Build Base Direction
    ↓
baseTarget = currentTarget
    ↓
Base READY
    ↓
Patch NONE
```

---

# 26. Local Patch 流程

```text
currentTarget变化
    ↓
baseTarget保持不变
    ↓
计算Target距离
    ↓
超过PATCH_MAX？
    ├─ YES → Full Rebuild
    │
    └─ NO
         ↓
确定Patch Region
         ↓
读取现有Cost Field
         ↓
Build Local Patch Integration
         ↓
Build Local Patch Direction
         ↓
检查Current Target可达
         ↓
检查Patch与Base边界兼容
         ↓
成功？
   /            \
 YES             NO
  |               |
PATCH_READY    Full Rebuild
```

---

# 27. Patch Region 数据不要覆盖 Base 数据

禁止：

```text
直接修改 baseIntegrationField
```

建议：

```text
Base数据始终保持完整
Patch单独覆盖查询结果
```

原因：

- Fallback 可以立即回到 Base。
- Debug 可以同时绘制 Base / Patch。
- 可以与 Full Rebuild Ground Truth 对比。
- 避免增量更新失败后难以恢复。
- Codex 实现与调试更简单。

---

# 28. Patch 数据布局

第一版为了实现简单，可以仍使用：

```text
4096长度 Patch Array
```

例如：

```ts
patchDirectionField: Uint8Array(4096);
patchValidField: Uint8Array(4096);
```

虽然实际只使用局部几十到几百格，但：

```text
4096 Byte级别
```

内存成本非常低。

这样可以避免：

```text
Local Patch坐标映射
Sparse Map
Hash Map
复杂Region Index
```

后续确认 Patch 清理成为瓶颈，再使用：

```text
Generation ID
```

避免每次 fill(0)。

---

# 29. Patch Integration 工作区

如果：

```text
PATCH_RADIUS = 6
```

理论局部尺寸约：

```text
13 × 13
```

但考虑：

```text
Base Target 与 Current Target可能偏移
+
Safety Margin
```

建议工作区不要写死 13×13。

可以预分配一个最大：

```text
PATCH_MAX_SIZE_CELLS
```

例如：

```text
20 × 20
或
24 × 24
```

最终以配置和测试为准。

不要每次动态分配。

---

# 30. Patch 与复杂障碍

必须专门测试：

## Case A：纯空地

```text
A → B
```

预期：

- 大部分 Base Direction 不变。
- Patch只修正目标附近。
- 不触发 Full Rebuild。

## Case B：玩家沿墙移动

```text
████████
      A→B
```

预期：

- Patch遵守墙体。
- 不穿墙。
- 不 Corner Cutting。

## Case C：玩家绕到墙另一侧

```text
A █ B
```

预期：

- Local Patch如果无法与Base正确连接，必须 Full Rebuild。

禁止：

```text
怪物仍被Base送到A后卡墙
```

## Case D：U形障碍

验证：

```text
玩家移动后最优入口可能变化
```

Patch无法证明安全时 Full Rebuild。

## Case E：双通道

```text
上通道
████████

怪物          玩家

████████
下通道
```

验证玩家移动是否导致远处分岔改变。

第一版允许：

```text
触发Full Rebuild
```

不要求 Local Patch 覆盖所有复杂拓扑变化。

---

# 31. Ground Truth 验证模式

这是本修订强制建议加入的开发功能。

增加：

```ts
FLOW_PATCH_VALIDATION_ENABLED
```

开发模式下：

每隔一定次数 Patch，或者按 Debug 按键：

```text
保存当前 Patch Result
    ↓
额外执行一次 Full Rebuild 到临时工作区
    ↓
得到 Ground Truth Direction
    ↓
逐格 Compare
```

统计：

```text
directionMismatchCount
directionMismatchRate
patchCellCount
fullRebuildEquivalentChangedDirectionCount
```

注意：

不同 Direction 在等长路径情况下可能都合法。

因此不能简单要求：

```text
Direction Code 100%相同
```

更重要的是验证：

```text
Patch路径是否最终可达Current Target
是否进入Blocked
是否形成Loop
是否出现明显更差路径
```

Direction mismatch 主要作为 Debug 信号。

---

# 32. 必须检测 Navigation Loop

由于 Patch + Base 混合，开发阶段必须增加路径模拟检查。

从若干测试 Cell 出发：

```text
读取最终Direction
↓
移动到Next Cell
↓
继续读取
```

限制最大步数：

```ts
FLOW_DEBUG_MAX_TRACE_STEPS
```

如果：

```text
重复访问同一Cell
```

则：

```text
LOOP DETECTED
```

Patch 判定失败：

```text
Full Rebuild
```

正式版可以关闭昂贵 Trace，仅保留开发验证。

---

# 33. Full Rebuild 阈值不是性能假设

本方案不能预设：

```text
Local Patch一定比Full Rebuild快
```

必须统计实际数据。

新增：

```text
patchBuildCount
patchBuildMs
patchBuildMaxMs

patchSuccessCount
patchFallbackCount

fullRebuildCount
fullRebuildMs

patchCellCount
patchAverageCellCount

baseTargetDistanceCells
```

重点观察：

```text
Patch Success Rate
Patch Average Cost
Full Rebuild Frequency
P95 / P99
```

---

# 34. 性能目标

目标不是“永远不 Full Rebuild”。

目标是把：

```text
玩家每跨1 Cell
=
1次4096 Full Rebuild
```

改成：

```text
普通跨格
=
小范围 Patch

复杂拓扑变化
=
Full Rebuild

Window / Cost变化
=
Full Rebuild
```

理想情况下，高速玩家：

```text
3~5 Cell / second
```

不再对应：

```text
3~5 Full Rebuild / second
```

而是：

```text
多次廉价Patch
+
低频Full Rebuild
```

---

# 35. 不允许为了减少 Full Rebuild 牺牲正确性

优先级：

```text
正确性
>
帧稳定
>
减少Full Rebuild次数
```

出现以下任意不确定情况：

```text
Patch不可达
Patch与Base断裂
Patch产生Loop
复杂拓扑变化
Target跳跃过大
Cost变化
Window变化
状态异常
```

统一：

```text
Fallback → Full Rebuild
```

4096 Cell Full Rebuild 本身就是系统的安全底线。

---

# 36. 与旧 Phase 1 文档的具体冲突修正

旧规则：

```text
Player进入新的32×32 World Cell
→ Target变化
→ Integration必须重建
→ Direction必须重建
```

修订为：

```text
Player进入新的32×32 World Cell
→ Current Target变化
→ 必须更新导航结果

但不再强制：
每次都Full Rebuild全部4096 Cell

优先：
Local Direction Patch

无法安全Patch：
Full Rebuild
```

---

# 37. flowDirty 语义修正

旧：

```text
targetDirty
→ flowDirty
→ Full Rebuild
```

新：

```text
targetDirty
→ navigationDirty
```

然后：

```text
navigationDirty
    ↓
判断变化类型

Target-only Change
    ↓
Patch Candidate

Cost / Window Change
    ↓
Base Full Rebuild
```

建议逐步废弃含义模糊的：

```ts
flowDirty
```

改为：

```ts
baseFlowDirty
patchDirty
```

---

# 38. 第一版不要实现的内容

即使采用本修订，第一版仍不要直接实现：

- 无限范围 Dynamic Shortest Path。
- D* / D* Lite。
- LPA*。
- Sector / Portal。
- Hierarchical Flow。
- Worker。
- GPU Flow。
- 多线程。
- 复杂 Sparse Patch。
- 动态全局 Direction Propagation。
- “Direction不变即证明全局稳定”的激进算法。

本次目标只是：

```text
Full Base Flow
+
Local Target Patch
+
Strict Fallback
```

---

# 39. 推荐 Codex 实施顺序

## Step 1：保留现有 Full Rebuild

必须先确保现有：

```text
Cost
Integration
Direction
```

全量版本正确。

不要删除。

## Step 2：重命名 Target 语义

明确：

```text
baseTargetCell
currentTargetCell
```

## Step 3：Base 数据语义固定

明确：

```text
baseIntegrationField
baseDirectionField
```

永远对应：

```text
baseTargetCell
```

## Step 4：加入 Patch 数据

增加：

```text
patchDirectionField
patchValidField
PatchState
```

## Step 5：实现局部 Patch Build

只处理：

```text
Cost不变
Window不变
Target小范围移动
```

## Step 6：实现 Patch / Base Direction 查询优先级

```text
Patch
>
Base
```

## Step 7：实现 Fallback

任何 Patch Failure：

```text
Full Rebuild
```

## Step 8：加入 Debug Overlay

分别绘制：

```text
Base Direction
Patch Direction
Current Target
Base Target
Patch Region
```

建议颜色区分。

## Step 9：加入 Ground Truth Validation

开发模式对比 Full Rebuild。

## Step 10：真机 Profile

测试：

```text
1 / 50 / 100 / 200 Monsters

玩家：
慢速移动
3 Cell/s
5 Cell/s
高速转向
绕墙
绕U形障碍
连续穿过地图区块
```

---

# 40. Debug 可视化要求

必须能直观看到：

```text
Base Target
Current Target
Patch Region
Patch Direction
Base Direction
Blocked Cell
Unreachable Cell
Flow Window
Enter Rect
Exit Rect
```

否则 Patch 错误很难定位。

特别需要观察：

```text
Base → Patch
```

接管边界是否产生：

- 箭头对冲。
- 环路。
- 断流。
- 指向 Blocked。
- 在 Patch 边缘来回跳。

---

# 41. 验收 Case

## Case 1：玩家原地

```text
baseTarget == currentTarget
```

预期：

```text
Patch NONE
仅Base Flow
```

## Case 2：玩家移动1 Cell，纯空地

预期：

```text
Patch成功
不Full Rebuild
怪物最终到Current Target
```

## Case 3：连续移动4 Cell

预期：

```text
Patch持续更新
Base Target保持旧位置
```

达到配置阈值后允许：

```text
Full Rebuild
```

## Case 4：超过 PATCH_MAX

预期：

```text
Full Rebuild
baseTarget = currentTarget
Patch清空
```

## Case 5：Window移动

预期：

```text
Cost边缘更新
Full Rebuild
Patch清空
```

## Case 6：Target Blocked

预期：

```text
ResolveNearestTarget
```

Patch 使用解析后的 Current Target。

## Case 7：玩家跨墙到另一侧

预期：

```text
Patch失败或兼容检查失败
→ Full Rebuild
```

不得继续追旧 Base Target。

## Case 8：复杂双通道

允许：

```text
Full Rebuild
```

正确性优先。

## Case 9：高速5 Cell/s

观察：

```text
Patch Count
Full Rebuild Count
P95/P99
```

目标：

```text
Full Rebuild次数明显低于Target变化次数
```

## Case 10：200怪

验证：

```text
Patch Build成本与怪物数量基本无关
```

怪物只进行 O(1) Direction Query。

---

# 42. 第一阶段修订后的最终架构

```text
                    Random World / Navigation Source
                               │
                               ▼
                         Cost Field
                               │
                ┌──────────────┴──────────────┐
                │                             │
                ▼                             ▼
        Base Integration                Target Update
                │                             │
                ▼                             ▼
        Base Direction               Current Target
                │                             │
                │                      Local Patch Build
                │                             │
                └──────────────┬──────────────┘
                               ▼
                       Final Direction Query
                               │
                     Patch有效？ / Base
                               │
                               ▼
                         Monster Movement
```

---

# 43. 最终设计原则

本次修订后的核心原则：

```text
Cost Field
只在地图导航数据变化时更新。

Base Integration / Base Direction
负责稳定、完整、权威的大尺度路径。

Current Target
实时跟随玩家有效导航格。

Local Direction Patch
负责玩家小范围高速移动。

Full Rebuild
负责复杂拓扑变化与所有异常兜底。
```

最重要的一句话：

> **玩家移动一格，并不意味着所有怪物的“正确移动方向”都发生了变化。**

因此系统不再强制：

```text
Target每变化1格
=
4096 Cell Full Rebuild
```

而改为：

```text
Target小范围变化
=
Local Patch

拓扑 / Window / Cost / 大幅Target变化
=
Full Rebuild
```

最终目标不是消灭 Full Rebuild，而是让 Full Rebuild 从：

```text
高频常规操作
```

变成：

```text
低频校准 + 正确性兜底
```

同时保留原方案所有可验证的导航正确性基础。
