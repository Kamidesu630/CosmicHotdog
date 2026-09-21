# Cocos Creator 3.8.x 玩家中心局部流场寻路实施方案

## 1. 目标

为割草 / 肉鸽类大世界地图实现一套适用于大量怪物追击玩家的 2D 寻路系统。

核心目标：

-   支持大地图，世界地图尺寸不直接影响寻路成本。
-   玩家附近怪物能够正确绕过树林、遗迹、墙体等不可通行区域。
-   玩家远处怪物不执行昂贵导航逻辑。
-   大量怪物共享同一份流场数据，而不是每只怪物独立 A\*。
-   避免全地图 Flow Field 重建造成的 Frame Spike。
-   优先保证微信小游戏真机帧率稳定。
-   第一阶段以可验证、低复杂度实现为主，不提前实现复杂的增量流场或
    Sector/Portal 系统。

------------------------------------------------------------------------

## 2. 核心架构

采用：

**Player-Centered Local Flow Field + Navigation LOD**

即：

``` text
超大世界地图

        Flow 外怪物
        Direct Chase
        无视地形碰撞
             ↓
             ↓

    ┌──────────────────────────┐
    │                          │
    │    Local Flow Field      │
    │       2048×2048          │
    │                          │
    │         怪物 ●           │
    │              ↘           │
    │        █████             │
    │        █████   ★ Player  │
    │                          │
    └──────────────────────────┘

        Flow 外怪物
        Direct Chase
```

世界地图可以是：

-   4096×4096
-   10000×10000
-   30000×30000
-   更大的模块化随机地图

但高精度 Flow Field 始终只维护玩家周围固定的 **2048×2048** 区域。

------------------------------------------------------------------------

## 3. 第一阶段固定参数

建议先按以下参数实现，后续通过真机测试调整：

``` ts
FLOW_WORLD_SIZE = 2048;
FLOW_GRID_SIZE = 64;

FLOW_GRID_WIDTH  = 32;
FLOW_GRID_HEIGHT = 32;

FLOW_CELL_COUNT = 1024;
```

计算：

``` text
2048 / 64 = 32

32 × 32 = 1024 Cell
```

因此一次完整局部 Flow Field 最多处理约 1024 个格子。

### 为什么第一版使用 64px Grid

当前项目障碍物主要属于：

-   树木
-   树林
-   遗迹
-   建筑
-   河流
-   关隘
-   大型地形阻挡

不属于极细密迷宫。

因此第一阶段优先使用 64px Grid，避免过早增加网格数量。

后续若发现导航精度不足，再测试 32px / 48px 等尺寸。

------------------------------------------------------------------------

## 4. 导航 LOD

怪物导航分为两个主要层级。

### 4.1 Local Flow Field 内

怪物位于玩家附近 2048×2048 范围：

``` text
Monster
   ↓
World Position
   ↓
Flow Grid Cell
   ↓
读取 Flow Direction
   ↓
移动
```

怪物共享同一份 Flow Field。

注意：

**共享的是导航方向数据，不是 AI。**

每只怪物仍然独立维护：

-   HP
-   移动速度
-   攻击
-   技能
-   状态机
-   动画
-   受击
-   Buff
-   目标逻辑
-   其他战斗行为

------------------------------------------------------------------------

### 4.2 Local Flow Field 外

超过 Local Flow Field 范围的怪物：

``` ts
direction = normalize(playerPosition - monsterPosition);
```

直接朝玩家移动。

关闭：

-   Flow Field 查询
-   A\*
-   Raycast 地形避障
-   地形碰撞
-   墙体碰撞
-   精确导航
-   其他非必要环境检测

允许：

-   穿树
-   穿墙
-   穿遗迹
-   穿越其他不可通行地形

原因：

这些单位位于玩家不可见或远距离区域，其精确移动过程没有表现价值。

目标是让远距离怪物以极低 CPU 成本持续向玩家靠近。

------------------------------------------------------------------------

## 5. Flow Field 数据结构

禁止为每个 Cell 创建复杂对象。

优先使用 TypedArray。

示例：

``` ts
class LocalFlowField {
    readonly width = 32;
    readonly height = 32;
    readonly cellCount = 1024;

    // 0 = blocked
    // 1+ = terrain cost
    costField: Uint8Array;

    // 到目标的积分距离
    integrationField: Uint16Array;

    // 方向编码
    flowDirection: Int8Array;

    // BFS / Dijkstra 工作队列
    queue: Uint16Array;
}
```

方向建议使用整数编码，例如：

``` text
0 = None

1 = Up
2 = UpRight
3 = Right
4 = DownRight
5 = Down
6 = DownLeft
7 = Left
8 = UpLeft
```

不要为每个格子保存 `Vec2`。

------------------------------------------------------------------------

## 6. 禁止的高频内存操作

Flow Field 重建期间尽量禁止：

``` ts
new Vec2()
new GridNode()
new Array()
new Map()
new Set()

Array.shift()
Array.splice()
```

避免 GC 导致 Frame Spike。

所有核心数组应在初始化时一次性创建并复用。

------------------------------------------------------------------------

## 7. Cost Field

Cost Field 表示：

``` text
这个格子是否可以通过？
通过这个格子的成本是多少？
```

第一阶段至少支持：

``` text
0   = Blocked
1   = Normal
```

未来可以扩展：

``` text
1 = Normal
2 = Slow Terrain
3 = Difficult Terrain
...
```

### 重要原则

**Cost Field 不因为玩家移动而全部重建。**

地图障碍是世界空间数据。

Flow Window 移动时，只读取新进入窗口的 Grid。

------------------------------------------------------------------------

## 8. Flow Window 必须 Grid-Aligned

禁止 Flow Field 每跟随玩家移动 1px 就更新。

例如：

``` text
GRID_SIZE = 64
```

玩家：

``` text
X = 1000
1001
1002
...
1063
```

Flow Window Origin 不变。

当玩家跨越对应 Grid 边界时：

``` text
Flow Origin += 64
```

也就是说：

**Local Flow Field 以 Grid 为单位移动，而不是像素移动。**

------------------------------------------------------------------------

## 9. Flow Window 中心策略

玩家应长期保持在 Flow Field 中央附近。

概念：

``` text
┌───────────────────────────┐
│                           │
│                           │
│             ★             │
│           Player          │
│                           │
│                           │
└───────────────────────────┘
```

不要求玩家永远处于精确几何中心。

可以设置移动阈值，例如：

``` ts
FLOW_RECENTER_THRESHOLD = 64;
// 或测试 128
```

只有玩家偏离 Flow Center 超过阈值，才整体平移窗口。

这样可以进一步减少 Flow 更新次数。

------------------------------------------------------------------------

## 10. Cost Grid 滑动更新

当 Flow Window 向右移动一格：

``` text
旧：

ABCDEFGHIJKLMNOP
ABCDEFGHIJKLMNOP
ABCDEFGHIJKLMNOP

新：

BCDEFGHIJKLMNOPQ
BCDEFGHIJKLMNOPQ
BCDEFGHIJKLMNOPQ
```

无需重新读取全部 1024 个 Cell。

只需要更新新进入的最右侧一列：

``` text
32 Cell
```

向左移动：

更新最左侧新列。

向上 / 下移动：

更新新进入的一行：

``` text
32 Cell
```

推荐使用：

**Ring Buffer / Circular Grid**

目标：

``` text
窗口平移成本：
O(width) 或 O(height)

而不是：
O(width × height)
```

------------------------------------------------------------------------

## 11. Integration Field

玩家作为 Flow Field 的目标。

目标 Cell：

``` ts
targetCell = worldToLocalGrid(playerPosition);
```

从 Target Cell 开始进行 BFS / Dijkstra 扩散：

``` text
        4
      3 3 3
    2 2 2 2 2
  1 1 1 ★ 1 1
    ...
```

每个 Cell 保存到玩家的最低累计 Cost。

不可到达区域：

``` ts
INTEGRATION_UNREACHABLE
```

------------------------------------------------------------------------

## 12. Flow Direction Field

Integration Field 完成后，为每个可达 Cell 找邻居中 Integration Cost
最低的方向。

例如：

``` text
↘ ↓ ↓ ↙
→ ↘ ↓ ←
→ → ★ ←
→ ↗ ↑ ←
```

怪物运行时只需要：

``` ts
const dir = flowField.getDirection(monster.position);
```

查询应接近 O(1)。

------------------------------------------------------------------------

## 13. 玩家移动后的 Flow 更新

第一阶段不要实现复杂的 Incremental Flow Field。

先采用：

``` text
玩家跨越有效Grid / Flow Window移动
        ↓
更新Cost Field边缘
        ↓
重新计算Integration Field
        ↓
重新生成Direction Field
```

原因：

当前只有：

``` text
32 × 32 = 1024 Cell
```

先验证一次完整同步重建在微信真机上的实际 P95 / P99 成本。

如果性能足够：

**保持简单实现。**

只有确认 1024 Cell 重算仍产生明显 Frame Spike，第二阶段才考虑：

-   Incremental Integration
-   分帧传播
-   Dirty Region
-   Double Buffer
-   Sector / Portal

不要第一阶段提前增加复杂度。

------------------------------------------------------------------------

## 14. 怪物导航模式

建议定义：

``` ts
enum MonsterNavigationMode {
    DIRECT,
    FLOW,
    RECOVER,
}
```

### DIRECT

Local Flow Field 外：

``` text
直接朝玩家移动
无视地形
```

### FLOW

Local Flow Field 内：

``` text
读取Flow Direction
正常绕过地形
```

### RECOVER

怪物从 DIRECT 进入 FLOW 时，如果处于非法位置：

``` text
寻找最近合法 Walkable Cell
↓
位置修正
↓
切换 FLOW
```

------------------------------------------------------------------------

## 15. 边界切换不能硬切

不要：

``` text
2049px → DIRECT
2047px → FLOW
```

否则边缘单位可能频繁：

``` text
DIRECT
FLOW
DIRECT
FLOW
...
```

必须加入 Hysteresis。

例如：

``` text
FLOW Active Area:
2048 × 2048

Exit Buffer:
128px
```

概念：

``` text
┌──────────────────────────────┐
│        DIRECT / BUFFER       │
│                              │
│   ┌──────────────────────┐   │
│   │                      │   │
│   │    FLOW ACTIVE       │   │
│   │        ★             │   │
│   │                      │   │
│   └──────────────────────┘   │
│                              │
└──────────────────────────────┘
```

进入条件和退出条件必须不同。

------------------------------------------------------------------------

## 16. DIRECT → FLOW 接管检查

由于 Flow 外怪物允许穿越地形，所以进入 Flow 区域时可能出现：

``` text
██████████
████ ● ███
██████████
```

怪物当前 Cell 可能是 Blocked。

因此不能直接开启 Flow。

流程：

``` text
进入Flow范围
      ↓
worldToGrid()
      ↓
当前Cell Walkable?
   ┌───────┴───────┐
  YES             NO
   ↓               ↓
Reachable?       RECOVER
   ↓
  YES
   ↓
FLOW
```

------------------------------------------------------------------------

## 17. Reachable 检查

即使当前 Cell 是 Walkable，也可能和玩家不连通。

例如：

``` text
████████████████
●

████████████████

            ★
```

所以还必须判断：

``` ts
integrationField[cell] != UNREACHABLE
```

只有：

``` text
Walkable == true
&&
Reachable == true
```

才能切换为 FLOW。

否则继续 DIRECT / RECOVER。

------------------------------------------------------------------------

## 18. Recovery

Recovery 用于处理：

-   DIRECT 模式穿入墙体
-   Flow Window 移动后怪物落入非法格
-   动态障碍导致当前格失效
-   其他异常卡墙

第一阶段可以使用简单方案：

``` text
当前Grid非法
↓
从当前Cell向外搜索
↓
找到最近Walkable + Reachable Cell
↓
Snap Monster Position
↓
FLOW
```

因为发生位置通常位于 Camera 外部，所以不需要复杂动画。

优先：

**稳定性 \> 视觉连续性。**

如果未来 Recovery 可能发生在可视范围内，再增加平滑推出 /
临时无碰撞等表现处理。

------------------------------------------------------------------------

## 19. Flow Field 与 Camera 的关系

当前 Camera 可视区域约：

``` text
1334 × 750
```

Local Flow Field：

``` text
2048 × 2048
```

因此 Flow Field 比 Camera 大。

横向缓冲：

``` text
(2048 - 1334) / 2
≈ 357px
```

纵向缓冲：

``` text
(2048 - 750) / 2
≈ 649px
```

这意味着怪物在进入 Camera 之前已经提前进入 Flow 导航区域。

目标：

**玩家看到怪物时，怪物已经完成 DIRECT → FLOW 切换。**

------------------------------------------------------------------------

## 20. 怪物每帧逻辑

伪代码：

``` ts
updateNavigation(dt: number) {
    if (this.navigationMode === MonsterNavigationMode.DIRECT) {

        if (flowField.canTryEnter(this.position)) {
            if (flowField.isWalkableAndReachable(this.position)) {
                this.navigationMode = MonsterNavigationMode.FLOW;
            } else {
                this.navigationMode = MonsterNavigationMode.RECOVER;
            }
        }

        this.moveDirectToPlayer(dt);
        return;
    }

    if (this.navigationMode === MonsterNavigationMode.FLOW) {

        if (flowField.shouldExit(this.position)) {
            this.navigationMode = MonsterNavigationMode.DIRECT;
            return;
        }

        const direction = flowField.getDirection(this.position);

        if (directionValid(direction)) {
            this.move(direction, dt);
        } else {
            this.navigationMode = MonsterNavigationMode.RECOVER;
        }

        return;
    }

    if (this.navigationMode === MonsterNavigationMode.RECOVER) {
        this.recoverNavigation();
    }
}
```

------------------------------------------------------------------------

## 21. FlowFieldManager 职责

建议建立独立：

``` ts
LocalFlowFieldManager
```

职责：

``` text
1. 维护2048×2048窗口
2. World ↔ Local Grid转换
3. 维护Cost Field
4. 维护Integration Field
5. 维护Direction Field
6. Flow Window移动
7. Ring Buffer更新
8. Flow重建
9. Walkable查询
10. Reachable查询
11. Direction查询
12. 最近合法Cell搜索
13. 性能统计
```

不要把 Flow 逻辑写进 Monster。

Monster 只调用接口。

------------------------------------------------------------------------

## 22. 推荐接口

``` ts
interface ILocalFlowField {

    update(playerWorldPosition: Vec2): void;

    contains(worldPosition: Vec2): boolean;

    shouldEnter(worldPosition: Vec2): boolean;

    shouldExit(worldPosition: Vec2): boolean;

    isWalkable(worldPosition: Vec2): boolean;

    isReachable(worldPosition: Vec2): boolean;

    isWalkableAndReachable(worldPosition: Vec2): boolean;

    getDirection(worldPosition: Vec2, outDirection: Vec2): boolean;

    findNearestValidPosition(
        worldPosition: Vec2,
        outPosition: Vec2
    ): boolean;
}
```

注意：

`getDirection()` 尽量由调用方传入复用的 `outDirection`，避免每帧创建新
Vec2。

------------------------------------------------------------------------

## 23. 地图系统需要提供的接口

Flow Field 不负责理解地图生成逻辑。

地图系统只需要提供类似：

``` ts
interface IWorldNavigationSource {

    isWorldPositionWalkable(
        worldX: number,
        worldY: number
    ): boolean;

    getNavigationCost(
        worldX: number,
        worldY: number
    ): number;
}
```

因此未来地图无论使用：

-   随机种子
-   九宫格
-   无限区块
-   森林
-   密林
-   遗迹
-   空地
-   河流
-   关隘

Flow Field 都只读取最终导航结果。

------------------------------------------------------------------------

## 24. 地图与导航彻底解耦

目标架构：

``` text
Random World Generator
        ↓
World Terrain Data
        ↓
IWorldNavigationSource
        ↓
LocalFlowFieldManager
        ↓
MonsterNavigation
        ↓
Monster Movement
```

禁止：

``` text
Monster
直接查询地图生成器
```

也禁止：

``` text
地图生成器
直接控制Monster
```

------------------------------------------------------------------------

## 25. 动态障碍

第一阶段如果地图障碍全部静态：

无需实现复杂动态 Dirty 更新。

未来支持：

-   防御塔
-   临时墙体
-   可破坏建筑
-   Boss障碍
-   地形技能

时增加：

``` ts
markDirty(worldBounds);
```

只刷新对应 Local Cost Cell。

如果动态障碍位于 Flow Field 外：

无需立即影响 Local Flow Field。

------------------------------------------------------------------------

## 26. Separation

Flow Field 只负责：

``` text
如何绕过地形到达玩家
```

不负责：

``` text
怪物之间不要重叠
```

怪物之间仍可以使用现有的 Separation / 简单局部分离逻辑。

最终移动方向可以是：

``` text
finalDirection =
    flowDirection * flowWeight
    +
    separationDirection * separationWeight;
```

注意 Separation 不应强到覆盖主要 Flow Direction，否则容易重新产生卡墙。

------------------------------------------------------------------------

## 27. Flow 外怪物不需要 Separation

第一阶段建议：

``` text
FLOW 外：
关闭 Separation
```

因为玩家不可见这些怪物。

允许远处怪物互相重叠。

进入 Local Flow Field 后再恢复 Separation。

这样可以进一步降低大量远距离怪物的 CPU 成本。

------------------------------------------------------------------------

## 28. 性能目标

第一阶段必须加入统计，不允许只看平均 FPS。

至少统计：

``` text
flowRebuildCount
flowRebuildTime
flowRebuildMaxTime

integrationBuildTime
directionBuildTime
costUpdateTime

activeFlowMonsterCount
directMonsterCount
recoverMonsterCount

invalidCellCount
recoverCount
```

建议记录：

-   Average
-   P95
-   P99
-   Max

尤其关注：

**Flow Rebuild P99 / Max**

因为目标是消除肉眼可见的 Frame Spike。

------------------------------------------------------------------------

## 29. 压力测试

至少测试：

### Case A

``` text
50 Monsters
玩家持续移动
低障碍地图
```

### Case B

``` text
100 Monsters
玩家持续移动
中等障碍地图
```

### Case C

``` text
200 Monsters
玩家持续移动
高障碍地图
```

### Case D

``` text
200 Monsters
大量单位持续穿过Flow边界
```

### Case E

``` text
200 Monsters
玩家高速移动
Flow Window频繁平移
```

### Case F

``` text
怪物从Flow外穿过大型障碍
然后进入Flow区域
```

重点验证 Recovery。

------------------------------------------------------------------------

## 30. 验收指标

第一阶段重点不是要求某个固定毫秒数，而是验证：

### 功能

-   怪物可以正确绕过主要障碍。
-   Flow 外怪物可以正常向玩家聚集。
-   DIRECT → FLOW 不出现大量卡墙。
-   FLOW → DIRECT 不发生边界抖动。
-   玩家看不到明显导航模式切换。
-   Flow Window 可以随玩家长期移动。
-   大世界地图尺寸增加不会明显增加 Flow Field CPU。

### 性能

-   50 / 100 / 200怪情况下无明显周期性卡顿。
-   Flow Rebuild 不产生明显 Frame Spike。
-   无明显 GC Spike。
-   Flow 查询成本随怪物数量近似线性增长，但单怪查询极低。
-   世界地图扩大不导致 Flow 重建规模增加。

------------------------------------------------------------------------

## 31. 第一阶段明确不做

避免 Codex 过度设计。

第一阶段暂时不要实现：

-   全地图 Flow Field
-   每只怪独立 A\*
-   Sector Graph
-   Portal Graph
-   Hierarchical Flow Field
-   Incremental Flow Field
-   Worker
-   多线程
-   分帧 Flow 重建
-   GPU Flow Field
-   超远距离 MonsterGroup 聚合
-   动态复杂 Cost Propagation

先完成：

``` text
2048×2048
+
64 Grid
+
32×32 Cell
+
Local Flow
+
Direct Chase
+
Hysteresis
+
Recovery
+
Ring Buffer / 边缘Cost更新
+
性能统计
```

------------------------------------------------------------------------

## 32. 推荐开发顺序

### Step 1：静态 Local Flow Field

固定玩家位置。

实现：

``` text
Cost
↓
Integration
↓
Direction
```

Debug 绘制所有 Grid 和方向。

------------------------------------------------------------------------

### Step 2：单怪验证

1只怪物读取 Flow Direction。

确认：

-   绕墙
-   绕树林
-   不进入 Blocked Cell
-   能到玩家附近

------------------------------------------------------------------------

### Step 3：大量怪共享

测试：

``` text
50
100
200
```

只共享 Flow，不做窗口移动。

------------------------------------------------------------------------

### Step 4：玩家移动

实现：

``` text
Grid-Aligned Flow Window
```

玩家移动时更新 Flow。

记录 Rebuild Time。

------------------------------------------------------------------------

### Step 5：Flow Window 滑动

实现 Cost Field 边缘更新。

优先尝试 Ring Buffer。

------------------------------------------------------------------------

### Step 6：DIRECT / FLOW 切换

Flow 外：

``` text
Direct Chase
```

Flow 内：

``` text
Flow
```

加入 Hysteresis。

------------------------------------------------------------------------

### Step 7：Recovery

处理：

``` text
DIRECT怪物穿墙
↓
进入Flow时位于Blocked Cell
```

Snap 最近 Walkable + Reachable Cell。

------------------------------------------------------------------------

### Step 8：接入现有 Monster 系统

保持：

``` text
Monster AI
Monster Battle
Monster Animation
Monster Stats
```

与导航系统解耦。

Navigation 只输出：

``` text
desiredMoveDirection
```

------------------------------------------------------------------------

### Step 9：微信真机压力测试

最终以微信真机数据决定是否进入 Phase 2 优化。

------------------------------------------------------------------------

## 33. Phase 2 的触发条件

只有当 Phase 1 真机数据证明存在问题时才继续。

例如：

``` text
1024 Cell同步Flow重建
仍然产生明显P99 Spike
```

再考虑：

### 方案 A

Double Buffer

``` text
activeField
buildingField
```

### 方案 B

Incremental Integration

只重新传播受影响区域。

### 方案 C

Time-Sliced Build

设置每帧固定导航预算。

### 方案 D

Sector / Portal

用于进一步扩大复杂地图导航。

不要在没有性能证据的情况下提前实现。

------------------------------------------------------------------------

# 最终设计原则

整个系统最重要的原则：

``` text
世界地图可以非常大，
但高精度导航永远只存在于玩家附近。
```

Flow Field 的职责不是模拟整个世界。

它只负责：

``` text
玩家附近怪物
如何正确穿过当前地形
并最终接近玩家。
```

远距离怪物：

``` text
只需要“朝玩家靠近”
```

近距离怪物：

``` text
才需要“知道怎么绕过去”
```

因此最终复杂度从：

``` text
世界地图面积
×
怪物数量
```

转变为：

``` text
固定2048×2048局部导航区域
+
区域内活跃怪物数量
```

这也是该方案支持超大随机地图的核心。
