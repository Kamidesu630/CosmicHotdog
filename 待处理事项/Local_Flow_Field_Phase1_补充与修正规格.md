# Local Flow Field 第一阶段补充与修正规格

> 本文作为原《Local Flow Field Codex
> Implementation》方案的补充/修正文档。\
> 若本文与旧文档存在冲突，以本文为准。

## 0. 本次修正后的固定规格

第一阶段统一采用：

``` text
Flow World Size : 2048 × 2048 px
Flow Cell Size  : 32 × 32 px
Flow Grid       : 64 × 64
Cell Count      : 4096
```

核心架构不变：

``` text
Flow Window 外：
Direct Chase
不使用导航
无视地形碰撞

Flow Window 内：
共享 Local Flow Field
正常绕障碍
```

本次重点修正以下正确性问题：

1.  Target Cell 更新与 Flow Window 移动必须解耦。
2.  玩家 Target Cell 可能 Blocked。
3.  Cost Field 必须考虑导航单位半径和障碍膨胀。
4.  八方向必须禁止对角穿角。
5.  Recovery 必须有严格边界和失败状态。
6.  DIRECT / FLOW 的进入、退出边界必须精确定义。
7.  Flow Window 必须支持一次移动多格。
8.  第一阶段不强制 Ring Buffer。
9.  Separation 后的最终移动必须再次满足导航约束。
10. Target Cell 的 Direction=None 不属于导航失败。

------------------------------------------------------------------------

# 1. 三套坐标必须明确区分

系统中必须明确区分：

``` text
World Position
World Grid Cell
Local Flow Cell
```

以及：

``` text
Flow Window Origin
Player Target Cell
```

不得混用。

建议提供统一底层转换函数：

``` ts
worldPositionToWorldCell()
worldCellToLocalCell()
localCellToIndex()
localCellToWorldCell()
worldCellToWorldPosition()
```

怪物层、AI层不得自行复制坐标换算公式。

------------------------------------------------------------------------

# 2. Target Cell 与 Flow Window 是两个独立状态

旧方案容易产生误解：

``` text
玩家跨格
→ Window移动
→ Flow重建
```

修正为：

``` text
玩家进入新的32×32 World Cell
→ Target可能变化

Flow Window达到重新居中条件
→ Window Origin可能变化
```

二者互相独立。

例如：

``` text
Flow Window保持不动

┌────────────────────────────┐
│                            │
│        ★ → ★               │
│       Cell A Cell B         │
│                            │
└────────────────────────────┘
```

玩家从 Cell A 进入 Cell B：

``` text
Window Origin：不变
Cost Field：不变

Target Cell：变化
Integration：必须重建
Direction：必须重建
```

------------------------------------------------------------------------

# 3. Dirty Flag 模型

建议至少维护：

``` ts
targetDirty: boolean;
windowDirty: boolean;
costDirty: boolean;
flowDirty: boolean;
```

关系：

``` text
Player进入新的World Cell
        ↓
targetDirty = true
        ↓
flowDirty = true
```

窗口移动：

``` text
Window Origin变化
        ↓
windowDirty = true
        ↓
costDirty = true
        ↓
flowDirty = true
```

执行顺序：

``` text
Update Player World Cell
        ↓
Check Window Recenter
        ↓
Update Cost if dirty
        ↓
Resolve Target Cell
        ↓
Rebuild Integration if flowDirty
        ↓
Rebuild Direction
        ↓
Publish Flow Ready
```

不得只监听 `windowDirty`。

------------------------------------------------------------------------

# 4. 玩家跨32px Cell即触发 Target 更新

当前固定：

``` text
CELL_SIZE = 32
```

例如：

``` ts
playerWorldCellX = Math.floor(playerX / 32);
playerWorldCellY = Math.floor(playerY / 32);
```

只要：

``` text
newPlayerWorldCell != previousPlayerWorldCell
```

就必须重新解析 Target Cell。

如果 Window 没移动：

``` text
Cost不变
Integration重建
Direction重建
```

------------------------------------------------------------------------

# 5. Window 不必每次随玩家跨格移动

Flow Window 仍可采用"玩家偏离中心一定距离后再重新居中"的策略。

例如：

``` text
64 × 64 Local Grid

┌────────────────────────────┐
│                            │
│            ★               │
│                            │
└────────────────────────────┘
```

玩家允许在中心附近移动若干 Cell。

只有超过 `RECENTER_THRESHOLD_CELLS` 才移动 Window。

示例参数：

``` ts
RECENTER_THRESHOLD_CELLS = 2;
// 后续根据实际表现调整
```

因此：

``` text
Target Cell更新频率
≠
Window移动频率
```

------------------------------------------------------------------------

# 6. Target Cell 必须验证 Walkable

禁止默认：

``` text
Player所在Cell
=
Integration Source
```

正确流程：

``` text
Player World Cell
        ↓
转换Local Cell
        ↓
当前Cell Walkable?
      /     \
    YES      NO
     |        |
  Target    搜索最近Walkable Cell
              |
          找到合法Target?
            /     \
          YES      NO
           |        |
        Target   FLOW_INVALID
```

------------------------------------------------------------------------

# 7. Target Cell Blocked 的处理

如果玩家所在 Cell：

``` text
costField[cell] == BLOCKED
```

必须调用：

``` ts
resolveNearestTargetCell(...)
```

目标格至少满足：

``` text
位于当前Flow Window内
&&
Walkable
```

建议设置最大 Target 修正搜索半径。

例如：

``` ts
TARGET_RECOVERY_MAX_RADIUS = 4;
```

具体值作为配置，不写死在算法内部。

如果搜索失败：

``` text
Flow State = INVALID_TARGET
```

不得：

-   静默使用旧 Flow。
-   把 Blocked Cell 作为积分源。
-   返回一张全部不可达但仍标记 Ready 的 Flow。
-   自动把所有怪物切换 FLOW。

必须记录异常。

------------------------------------------------------------------------

# 8. Flow 状态

建议定义：

``` ts
enum FlowFieldState {
    UNINITIALIZED,
    BUILDING,
    READY,
    INVALID_TARGET,
    BUILD_FAILED,
}
```

怪物只有在：

``` text
FlowFieldState.READY
```

时才允许正常进入 FLOW 模式。

------------------------------------------------------------------------

# 9. Cost Field 不能只检查 Cell 中心

错误实现：

``` ts
isWalkable(cellCenterX, cellCenterY)
```

这种方法会漏掉：

-   细长墙体
-   树木边缘
-   石块边缘
-   狭窄缝隙
-   怪物自身碰撞半径

Flow Field 计算的是：

> 一个具有标准导航体积的怪物是否可以安全通过该 Cell。

------------------------------------------------------------------------

# 10. 导航单位半径

定义统一导航半径：

``` ts
NAV_AGENT_RADIUS
```

Cost Field 构建时必须考虑：

``` text
Obstacle Bounds
+
NAV_AGENT_RADIUS
+
可选Safety Margin
```

概念：

``` text
真实障碍：

████████


导航阻挡：

  ← Agent Radius →
██████████████████
```

即：

**Obstacle Inflation / 障碍膨胀。**

------------------------------------------------------------------------

# 11. 标准怪物与特殊怪物

Local Flow Field 默认服务于：

``` text
普通怪物标准体型
```

如果 Boss / 巨型怪物的碰撞半径明显不同：

第一阶段不要强行共用同一份导航可通行性。

可以：

``` text
普通怪物
→ Local Flow Field

巨型怪 / Boss
→ 独立移动规则
```

后续再决定是否增加不同 Agent Radius 的 Flow Layer。

------------------------------------------------------------------------

# 12. Cost 查询接口

地图导航数据源建议提供：

``` ts
interface IWorldNavigationSource {

    queryCellNavigationCost(
        cellWorldMinX: number,
        cellWorldMinY: number,
        cellWorldMaxX: number,
        cellWorldMaxY: number,
        agentRadius: number
    ): number;
}
```

不要要求 Flow Field 自己遍历场景节点。

地图系统应尽可能维护低成本的静态障碍数据。

------------------------------------------------------------------------

# 13. 八方向移动

第一阶段采用八方向。

移动代价：

``` text
正交：
10

对角：
14
```

即：

``` text
↑ ↓ ← →
cost = 10

↖ ↗ ↙ ↘
cost = 14
```

不要所有方向统一为相同 Cost。

------------------------------------------------------------------------

# 14. 禁止 Corner Cutting

对角移动必须检查两个正交邻居。

例如从：

``` text
(x, y)
```

移动到：

``` text
(x + 1, y + 1)
```

必须同时满足：

``` ts
walkable(x + 1, y)
&&
walkable(x, y + 1)
&&
walkable(x + 1, y + 1)
```

否则该对角邻居无效。

示例：

``` text
    █
 ●  ↗

 █
```

上方和右侧存在阻挡时，不允许从夹角穿过。

Integration 和 Direction 两个阶段必须使用一致的邻居合法性规则。

------------------------------------------------------------------------

# 15. Integration Field

建议：

``` ts
integrationField: Uint16Array;
```

定义：

``` ts
const UNREACHABLE = 0xffff;
```

初始化：

``` text
所有Cell = UNREACHABLE
Target Cell = 0
```

然后从 Target 进行 Dijkstra / Bucket Queue / 合适的固定队列传播。

由于存在：

``` text
正交10
对角14
未来可能存在Terrain Cost
```

实现时不能错误地假设所有边权完全相同。

如果第一版 Terrain Cost 只有：

``` text
Blocked / Normal
```

仍应保留移动代价接口，避免未来重构。

------------------------------------------------------------------------

# 16. Uint16 最大积分检查

必须验证：

``` text
最大可能Integration Cost < 65535
```

当前：

``` text
64 × 64
```

普通 10/14 Cost 下远低于限制。

未来如果：

-   Grid扩大
-   Terrain Cost提高
-   引入额外权重

必须重新核算。

如果可能超过：

``` text
0xffff
```

升级为：

``` ts
Uint32Array
```

------------------------------------------------------------------------

# 17. Direction Field

建议：

``` ts
directionField: Uint8Array;
```

编码：

``` text
0 = NONE
1 = UP
2 = UP_RIGHT
3 = RIGHT
4 = DOWN_RIGHT
5 = DOWN
6 = DOWN_LEFT
7 = LEFT
8 = UP_LEFT
```

不需要 `Int8Array`。

------------------------------------------------------------------------

# 18. Direction=None 必须区分原因

`direction == NONE` 不等于 Recovery。

至少存在三种情况：

``` text
A. 当前Cell == Target Cell
B. 当前Cell不可达
C. Direction数据异常
```

必须分别处理。

------------------------------------------------------------------------

# 19. 怪物到达 Target Cell

如果：

``` text
monsterLocalCell == targetLocalCell
```

则：

``` text
Direction NONE
```

属于正常情况。

此时交由：

-   攻击逻辑
-   近战逻辑
-   停留逻辑
-   近距离 Direct Chase
-   其他战斗行为

接管。

禁止进入 RECOVER。

------------------------------------------------------------------------

# 20. 不可达 Cell

如果：

``` ts
integrationField[index] == UNREACHABLE
```

则：

``` text
Navigation Result = UNREACHABLE
```

不能当作 Target Cell。

怪物应进入：

``` text
RECOVER
```

或明确的异常处理流程。

------------------------------------------------------------------------

# 21. 怪物导航状态

建议：

``` ts
enum MonsterNavigationMode {
    DIRECT,
    FLOW,
    RECOVER,
    RECOVER_FAILED,
}
```

------------------------------------------------------------------------

# 22. DIRECT

Flow有效区域外：

``` text
直接朝玩家移动
```

关闭：

-   Flow
-   A\*
-   地形碰撞
-   Raycast避障
-   Separation（第一阶段建议关闭）
-   其他精确导航

允许穿越地形。

------------------------------------------------------------------------

# 23. FLOW

只有满足：

``` text
FlowFieldState == READY
&&
Monster位于有效Flow查询区域
&&
Current Cell Walkable
&&
Current Cell Reachable
```

才能进入 FLOW。

------------------------------------------------------------------------

# 24. RECOVER

触发条件包括：

``` text
DIRECT进入Flow时位于Blocked Cell

DIRECT进入Flow时位于Unreachable Cell

Flow Window移动后当前Cell失效

Direction数据异常

其他导航合法性失败
```

------------------------------------------------------------------------

# 25. Recovery 搜索约束

Recovery 搜索必须：

``` text
只在当前64×64 Flow Window内
```

目标 Cell 必须：

``` text
Walkable
&&
Reachable
```

即：

``` ts
costField[index] != BLOCKED
&&
integrationField[index] != UNREACHABLE
```

------------------------------------------------------------------------

# 26. Recovery 最大范围

必须存在：

``` ts
RECOVERY_MAX_RADIUS
```

例如：

``` ts
RECOVERY_MAX_RADIUS = 6;
```

具体值通过测试调整。

禁止无界搜索。

------------------------------------------------------------------------

# 27. Recovery 内存约束

必须复用：

``` ts
recoveryQueue: Uint16Array;
recoveryVisited: Uint8Array;
```

队列使用：

``` ts
head
tail
```

禁止：

``` ts
Array.shift()
new Array()
new Vec2()
new Set()
new Map()
```

每次 Recovery 后使用 generation id 或必要的低成本 reset 处理 visited。

------------------------------------------------------------------------

# 28. Recovery 失败

如果最大搜索范围内找不到：

``` text
Walkable + Reachable
```

则：

``` text
MonsterNavigationMode.RECOVER_FAILED
```

不得自动切换 FLOW。

应增加统计：

``` text
recoveryAttemptCount
recoverySuccessCount
recoveryFailedCount
```

对于 Camera 外单位，后续可以设计更激进的
fallback，例如重新定位，但第一阶段必须明确记录失败，而不是静默吞掉。

------------------------------------------------------------------------

# 29. Flow Active Area 的精确定义

所有 Flow 边界必须基于：

``` text
Flow Window Origin
```

而不是简单：

``` text
distance(monster, player)
```

因为实际数据是矩形：

``` text
2048 × 2048
```

------------------------------------------------------------------------

# 30. Enter Rect / Exit Rect

定义：

``` text
Flow Data Rect
2048 × 2048
```

在 Flow Data Rect 内再定义：

``` text
Enter Rect
```

用于 DIRECT → FLOW。

Exit Rect 必须保证怪物仍处于实际有效 Flow 数据范围内。

一种安全实现：

``` text
Flow Data Rect
┌──────────────────────────────┐
│                              │
│   Exit Boundary              │
│   ┌──────────────────────┐   │
│   │                      │   │
│   │    Enter Rect        │   │
│   │                      │   │
│   └──────────────────────┘   │
│                              │
└──────────────────────────────┘
```

要求：

``` text
Enter Rect ⊂ Exit Rect ⊂ Flow Data Rect
```

这样产生 Hysteresis。

------------------------------------------------------------------------

# 31. 边界参数

建议使用 Cell 数配置，而不是散落像素值。

例如：

``` ts
FLOW_SIZE_CELLS = 64;

ENTER_MARGIN_CELLS = 4;
EXIT_MARGIN_CELLS = 2;
```

概念：

``` text
Data Rect：64×64

Exit Rect：
距离Data边界至少2格

Enter Rect：
距离Data边界至少4格
```

实际数值通过测试调整。

------------------------------------------------------------------------

# 32. shouldEnter / shouldExit

必须基于 Local Cell：

``` ts
shouldEnter(worldPosition)
```

流程：

``` text
World Position
↓
World Cell
↓
Local Cell
↓
判断是否处于Enter Rect
```

`shouldExit()` 同理使用 Exit Rect。

不得使用圆形距离替代。

------------------------------------------------------------------------

# 33. Window 一次移动多格

必须作为正常逻辑处理。

计算：

``` ts
dxCells = newOriginX - oldOriginX;
dyCells = newOriginY - oldOriginY;
```

------------------------------------------------------------------------

# 34. Window移动1格

例如：

``` text
dx = +1
dy = 0
```

更新：

``` text
新进入的最右侧1列
```

共：

``` text
64 Cell
```

------------------------------------------------------------------------

# 35. Window移动少量多格

例如：

``` text
dx = +3
dy = 0
```

更新：

``` text
新进入的3列
```

共：

``` text
3 × 64 Cell
```

可以逐列更新。

同时存在 X/Y 位移时，要避免重复查询交叉区域。

第一阶段即使存在少量重复，也应优先保证正确性；Profile 后再优化。

------------------------------------------------------------------------

# 36. Window大幅移动 / 传送

如果：

``` text
abs(dx) >= FLOW_GRID_WIDTH
||
abs(dy) >= FLOW_GRID_HEIGHT
```

则旧 Cost Field 已无有效复用价值。

直接：

``` text
Full Cost Rebuild
64 × 64
= 4096 Cell
```

玩家明确发生 Teleport 时，也允许直接走 Full Rebuild 路径。

------------------------------------------------------------------------

# 37. Cost 更新后必须 Flow Rebuild

只要：

``` text
costDirty == true
```

就必须：

``` text
Resolve Target
↓
Rebuild Integration
↓
Rebuild Direction
```

不能只更新 Cost 而继续使用旧 Direction。

------------------------------------------------------------------------

# 38. 第一阶段暂不强制 Ring Buffer

旧文档中的 Ring Buffer 调整为：

> 可选 Phase 2 优化，不作为 Phase 1 必须项。

原因：

当前 Cost Field：

``` text
64 × 64
Uint8Array
≈ 4096 bytes
```

数据量很小。

Ring Buffer 会引入：

``` text
logicalX
logicalY
physicalX
physicalY
ringOffsetX
ringOffsetY
```

并增加：

-   Integration
-   Direction
-   Debug
-   Monster Query
-   Recovery

的索引复杂度。

第一阶段优先：

``` text
连续TypedArray
+
简单行列移动
+
copyWithin / 手动复制
```

先 Profile。

只有 Cost 移动被证明是瓶颈时，再切 Ring Buffer。

------------------------------------------------------------------------

# 39. Separation 不能破坏 Flow 合法性

错误：

``` ts
finalDirection =
    flowDirection +
    separationDirection * weight;
```

然后无条件移动。

因为最终方向可能指向 Blocked Cell。

------------------------------------------------------------------------

# 40. 最终移动约束

推荐：

``` text
Flow Direction
      ↓
加入受限Separation
      ↓
Candidate Direction
      ↓
预测下一位置
      ↓
仍位于合法导航区域？
      /       \
    YES        NO
     |          |
Candidate     降低/取消Separation
                |
           使用Flow Direction
```

Flow Direction 拥有最高导航优先级。

------------------------------------------------------------------------

# 41. Separation 横向限制

可进一步限制 Separation 只对 Flow Direction 进行一定角度范围的偏转。

例如：

``` text
Flow →
```

Separation 不应把最终方向变成：

``` text
←
```

具体角度限制属于参数调优，但架构必须允许约束 Separation。

------------------------------------------------------------------------

# 42. Flow 查询结果建议结构化

不要只返回一个 Direction Code。

建议内部定义：

``` ts
enum FlowQueryStatus {
    VALID_DIRECTION,
    AT_TARGET,
    BLOCKED,
    UNREACHABLE,
    OUTSIDE,
    FLOW_NOT_READY,
    INVALID,
}
```

查询：

``` ts
queryDirection(
    worldPosition,
    outDirection
): FlowQueryStatus
```

这样 Monster 不会把：

``` text
AT_TARGET
```

误判为：

``` text
INVALID
```

------------------------------------------------------------------------

# 43. 数据结构最终建议

``` ts
costField: Uint8Array;           // 4096
integrationField: Uint16Array;  // 4096
directionField: Uint8Array;     // 4096

integrationQueue: Uint16Array;
recoveryQueue: Uint16Array;

recoveryVisited: Uint8Array;
```

如果 Integration 使用真正的带权 Dijkstra，需要选择与 10/14
边权匹配的数据结构。

禁止为了使用固定 FIFO Queue 而错误实现带权传播。

可根据第一阶段实际需求选择：

``` text
Binary Heap
Bucket Queue
Dial-style Queue
```

或者其他无高频分配的优先队列。

------------------------------------------------------------------------

# 44. 性能统计必须低开销

禁止每次 Rebuild：

``` ts
samples.push(...)
samples.sort(...)
```

长期累积全部样本。

建议：

``` text
固定长度环形样本缓冲
+
低频汇总
+
Debug开关
```

例如：

``` ts
FLOW_PROFILE_ENABLED = true;
PROFILE_SAMPLE_COUNT = 256;
```

记录：

``` text
costUpdateMs
integrationBuildMs
directionBuildMs
totalRebuildMs
```

------------------------------------------------------------------------

# 45. P95 / P99

P95 / P99 不需要每帧计算。

可以：

``` text
累计256次Flow Rebuild
↓
低频复制到预分配工作区
↓
统计一次
```

或仅在开发/压测模式下计算。

正式版本：

``` text
关闭详细统计
```

保留必要累计计数即可。

------------------------------------------------------------------------

# 46. 开始编码前必须先检查现有工程

Codex 在正式改代码前，先定位以下四类系统。

## 46.1 地图障碍

确认：

-   当前障碍如何表示。
-   Tree / Ruin / Wall 的碰撞数据来源。
-   是否可以不经过 Physics 查询直接读取静态导航数据。
-   是否已有地图 Grid / Spatial Hash / Chunk 数据。
-   是否可以支持 Agent Radius 膨胀。

------------------------------------------------------------------------

## 46.2 怪物移动

确认：

-   怪物移动入口。
-   当前速度计算位置。
-   当前碰撞处理。
-   当前 Separation。
-   当前卡墙处理。
-   当前 Raycast 避障。

Flow Field 最终只应提供：

``` text
Desired Navigation Direction
```

不要侵入战斗系统。

------------------------------------------------------------------------

## 46.3 坐标系统

确认项目实际使用：

``` text
World Position
Node Local Position
Map Local Position
```

哪些地方存在父节点 Transform。

所有 Flow Field 坐标统一到一种明确的世界/地图逻辑坐标。

禁止依赖"当前场景刚好没有父节点缩放"之类隐含假设。

------------------------------------------------------------------------

## 46.4 怪物生命周期

确认：

-   Spawn
-   Pool Reuse
-   Despawn
-   Teleport
-   Revive
-   Offscreen Activation
-   Camera Activation

Monster Navigation Mode 必须在对象池复用时正确 Reset。

------------------------------------------------------------------------

# 47. 修正后的完整重建流程

``` text
Player Update
     ↓
计算Player World Cell
     ↓
Target World Cell变化？
     ├─ YES → targetDirty
     └─ NO
     ↓
检查Window是否需要Recenter
     ↓
Window Origin变化？
     ├─ YES → windowDirty + costDirty
     └─ NO
     ↓
costDirty?
     ├─ YES → 更新/重建Cost
     └─ NO
     ↓
targetDirty || costDirty?
     ├─ NO → 本帧无需Flow Rebuild
     │
     └─ YES
          ↓
     Resolve Target Cell
          ↓
       Target合法？
       /         \
     NO           YES
      |             |
INVALID_TARGET   Integration Build
                    ↓
                Direction Build
                    ↓
                  READY
```

------------------------------------------------------------------------

# 48. 修正后的怪物导航流程

``` text
Monster
   ↓
Navigation Mode
   ↓

DIRECT
   ↓
进入Enter Rect？
   ├─ NO → Direct Chase
   │
   └─ YES
        ↓
     Flow READY?
        ↓
     Current Cell合法且Reachable?
       /     \
     YES      NO
      |        |
    FLOW    RECOVER


FLOW
   ↓
离开Exit Rect？
   ├─ YES → DIRECT
   │
   └─ NO
        ↓
    Query Flow
        ↓
 ┌──────┼───────────┐
 │      │           │
VALID AT_TARGET   ERROR
 │      │           │
移动   战斗逻辑    RECOVER


RECOVER
   ↓
有限范围搜索
   ↓
找到Walkable + Reachable?
   /              \
 YES               NO
  |                 |
修正位置       RECOVER_FAILED
  |
FLOW
```

------------------------------------------------------------------------

# 49. 第一阶段最终验收重点

除了性能外，必须专门验证以下正确性 Case：

### Case 1：玩家在Window内部连续跨格

Window不移动。

验证：

``` text
Target持续更新
Flow持续指向新的Player Cell
```

### Case 2：玩家站在Blocked Cell

验证：

``` text
Nearest Valid Target
```

以及完全找不到时：

``` text
INVALID_TARGET
```

### Case 3：细墙 / 树边

验证：

``` text
Obstacle Inflation
```

不会出现数学可通行、实际碰撞卡住。

### Case 4：墙角

验证：

``` text
禁止Diagonal Corner Cutting
```

### Case 5：DIRECT怪物从墙内进入Flow

验证：

``` text
RECOVER
```

### Case 6：Recovery失败

验证：

``` text
RECOVER_FAILED
```

不会死循环、不会静默FLOW。

### Case 7：玩家高速移动3\~10格

验证：

``` text
Multi-Cell Window Shift
```

### Case 8：玩家Teleport

验证：

``` text
Full Cost Rebuild
```

### Case 9：怪物到达Target Cell

验证：

``` text
AT_TARGET
```

不会误判为 Recovery。

### Case 10：Separation靠近墙体

验证最终方向不会把单位推入 Blocked Cell。

------------------------------------------------------------------------

# 50. Codex 实施约束

正式编码时遵守：

1.  先阅读并定位现有地图、怪物移动、坐标、对象池系统。
2.  不直接大规模替换现有 Monster AI。
3.  FlowFieldManager 独立实现。
4.  导航只输出 Desired Direction / Query Status。
5.  所有高频数组预分配。
6.  不在 Update / Rebuild / Recovery 中制造临时对象。
7.  第一阶段使用连续 TypedArray，不强制 Ring Buffer。
8.  Target Dirty 与 Window Dirty 必须独立。
9.  八方向统一执行 Corner Cutting 检查。
10. 所有失败状态显式暴露并可统计。
11. 不实现全地图 A\* 作为 Flow 外 fallback。
12. Flow 外仍保持 Direct Chase + 无视地形。
13. 不提前实现 Sector / Portal / Worker / GPU Flow。
14. 完成正确性测试后再进行微信真机性能测试。

------------------------------------------------------------------------

# 51. 最终原则

这套系统必须始终满足：

``` text
世界地图规模
≠
高精度导航规模
```

高精度导航规模固定为：

``` text
2048 × 2048 px
64 × 64 Cell
4096 Cell
```

同时：

``` text
玩家Target变化
```

和：

``` text
Flow Window变化
```

必须被视为两个独立事件。

第一阶段优先级：

``` text
正确性
↓
稳定性
↓
P99 Frame Time
↓
平均性能
↓
进一步复杂优化
```

在 4096 Cell 完整重建经过微信真机验证之前，不引入增量 Flow、Ring
Buffer、Sector/Portal 等复杂机制。
