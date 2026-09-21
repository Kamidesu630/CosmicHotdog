# Phase 3B：动态 3×3 Chunk Streaming 大世界执行方案

## 0. 本阶段定位

项目：Cocos Creator 3.8.x 2D 割草 / 肉鸽游戏地图系统。

前置阶段：

-   Phase 1：单个 `2048×2048` 地块，Seed 确定性生成。
-   Phase 2：单地块类型化，支持 `Open / Forest / Ruins` 与
    GenerationProfile。
-   Phase 3A：固定 `3×3` 九宫格，WorldSeed + ChunkCoordinate 决定
    ChunkSeed / ChunkType，并实现 Shared Edge Connection、Reserved
    Area、出生安全区。

Phase 3B 的目标非常明确：

> **将固定 3×3 九宫格升级为玩家可以持续向任意方向移动的动态 3×3
> 大世界。**

本阶段只处理世界地图加载、卸载和坐标管理。

**寻路系统本阶段完全不处理。**

旧寻路系统后续将整体重构，因此 Phase 3B 不要接入：

-   Flow Field；
-   A\*；
-   怪物 AI；
-   怪物跨 Chunk 导航；
-   动态寻路网格；
-   任何旧寻路兼容逻辑。

------------------------------------------------------------------------

# 1. 最终运行目标

玩家无论移动到世界哪个位置，内存中只维护玩家当前 Chunk 周围的：

``` text
3 × 3
```

共约：

``` text
9 个有效 Chunk
```

例如玩家当前：

``` text
CurrentChunk = (0,0)
```

加载：

``` text
(-1, 1)   (0, 1)   (1, 1)

(-1, 0)   (0, 0)   (1, 0)

(-1,-1)   (0,-1)   (1,-1)
```

玩家向右进入：

``` text
CurrentChunk = (1,0)
```

加载范围变成：

``` text
(0, 1)   (1, 1)   (2, 1)

(0, 0)   (1, 0)   (2, 0)

(0,-1)   (1,-1)   (2,-1)
```

不重新生成全部九块。

应该：

``` text
保留 6 块
卸载 3 块
生成 3 块
```

------------------------------------------------------------------------

# 2. 核心原则：使用集合差集

不要针对：

``` text
向左
向右
向上
向下
```

分别写四套 Chunk 更新逻辑。

统一计算：

``` text
OldLoadedSet
NewRequiredSet
```

然后：

``` text
Keep
= Old ∩ New

Unload
= Old - New

Load
= New - Old
```

例如：

``` text
旧：

(-1,1) (0,1) (1,1)
(-1,0) (0,0) (1,0)
(-1,-1)(0,-1)(1,-1)

玩家进入 (1,0)

新：

(0,1) (1,1) (2,1)
(0,0) (1,0) (2,0)
(0,-1)(1,-1)(2,-1)
```

则：

``` text
Unload:
(-1,1)
(-1,0)
(-1,-1)

Load:
(2,1)
(2,0)
(2,-1)

Keep:
其余6块
```

------------------------------------------------------------------------

# 3. 为什么必须使用 Set Diff

这样可以天然支持：

### 普通横向移动

``` text
更新 3 块
```

### 普通纵向移动

``` text
更新 3 块
```

### 斜向跨区

例如：

``` text
(0,0) → (1,1)
```

旧九宫格与新九宫格只有 4 块重叠。

因此：

``` text
保留 4
卸载 5
生成 5
```

### 瞬移

例如：

``` text
(0,0) → (10,20)
```

两个九宫格没有交集：

``` text
保留 0
卸载 9
生成 9
```

因此不要写死：

``` text
向右 → 删除左边3块
```

统一 Set Diff 后，正常移动、斜向移动、传送都使用同一套逻辑。

------------------------------------------------------------------------

# 4. Chunk 基础尺寸

继续沿用：

``` ts
const CHUNK_SIZE = 2048;
```

Phase 3B 不修改单地块尺寸。

------------------------------------------------------------------------

# 5. 世界坐标转 Chunk 坐标

必须建立统一接口：

``` ts
worldToChunk(worldPosition)
```

返回：

``` ts
{
    x: number;
    y: number;
}
```

具体公式必须根据当前 Chunk 原点定义实现。

如果 `(0,0)` Chunk 的世界中心为 `(0,0)`，理论上可能类似：

``` ts
chunkX = Math.floor(
    (worldX + CHUNK_SIZE * 0.5) / CHUNK_SIZE
);

chunkY = Math.floor(
    (worldY + CHUNK_SIZE * 0.5) / CHUNK_SIZE
);
```

但 Codex 必须先检查 Phase 3A 当前 ChunkRoot / Ground 的 Anchor、Pivot
和世界坐标定义。

**不要机械照抄公式。**

最终必须保证：

``` text
世界坐标
↓
ChunkCoordinate
```

在整个项目中只有一套统一规则。

------------------------------------------------------------------------

# 6. 当前 Chunk 判断

维护：

``` ts
currentChunkX: number;
currentChunkY: number;
```

游戏运行时可以每帧或低频检查玩家当前世界坐标。

但只有当 ChunkCoordinate 发生变化时才刷新九宫格。

概念：

``` ts
const coord = worldToChunk(playerWorldPosition);

if (
    coord.x !== currentChunkX ||
    coord.y !== currentChunkY
) {
    currentChunkX = coord.x;
    currentChunkY = coord.y;

    refreshLoadedChunks(coord);
}
```

玩家在同一个 `2048×2048` 地块内部移动时：

``` text
不要重新生成地图
不要刷新九宫格
```

------------------------------------------------------------------------

# 7. Loaded Chunk 管理

建议维护：

``` ts
Map<string, ChunkInstance>
```

例如：

``` ts
loadedChunks: Map<string, ChunkInstance>;
```

Key 可以使用统一函数：

``` ts
getChunkKey(x, y)
```

例如：

``` text
"0,0"
"1,-2"
"-10,25"
```

注意 Key 生成规则必须避免冲突。

不要在不同脚本中自行拼接不同格式的坐标 Key。

------------------------------------------------------------------------

# 8. 目标九宫格计算

给定：

``` text
CurrentChunk = (cx, cy)
```

目标加载范围：

``` text
x = cx - 1 ~ cx + 1
y = cy - 1 ~ cy + 1
```

生成 9 个坐标：

``` ts
for (let y = cy - 1; y <= cy + 1; y++) {
    for (let x = cx - 1; x <= cx + 1; x++) {
        ...
    }
}
```

得到：

``` text
RequiredChunkSet
```

然后与：

``` text
loadedChunks
```

进行 Set Diff。

------------------------------------------------------------------------

# 9. Chunk 加载

对于：

``` text
NewRequiredSet - OldLoadedSet
```

中的坐标执行：

``` text
loadChunk(x, y)
```

流程：

``` text
ChunkCoordinate
      ↓
WorldSeed
      ↓
ChunkSeed
      ↓
ChunkType
      ↓
Shared Edge
      ↓
Reserved Area
      ↓
调用 Phase 2 / Phase 3A Generator
      ↓
生成 Chunk
      ↓
放置到正确世界坐标
      ↓
加入 loadedChunks
```

必须继续保证：

``` text
WorldSeed + Coordinate
```

决定全部地图内容。

------------------------------------------------------------------------

# 10. Chunk 卸载

对于：

``` text
OldLoadedSet - NewRequiredSet
```

执行：

``` text
unloadChunk(x, y)
```

第一版可以采用当前项目最简单、最稳定的方式。

例如：

``` text
移除 Chunk 内生成节点
↓
销毁或回收 ChunkRoot
↓
从 loadedChunks 删除
```

重点是保证：

-   不留下旧节点；
-   不留下旧坐标引用；
-   不留下旧 ReservedArea；
-   不留下旧 ChunkData；
-   不出现重复 Chunk。

------------------------------------------------------------------------

# 11. 第一版不要强制复杂对象池

Phase 3B 第一目标是：

``` text
动态大世界逻辑正确
```

因此第一版可以先：

``` text
Unload → destroy
Load   → instantiate / generate
```

确认 Streaming 完全正确后，再根据 Profiler 判断是否增加对象池。

不要一开始同时重构：

``` text
世界坐标
+
Streaming
+
Chunk Pool
+
Prefab Pool
+
异步生成
```

否则 Bug 难以定位。

------------------------------------------------------------------------

# 12. 对象池作为 Phase 3B 优化项

如果测试发现跨 Chunk 时：

``` text
instantiate / destroy
```

产生明显卡顿、GC 或内存波动，则增加：

``` text
ChunkRoot Pool
```

概念：

``` text
Chunk离开范围
↓
reset
↓
回收到Pool

新Chunk需要生成
↓
从Pool获取ChunkRoot
↓
绑定新Coordinate
↓
重新生成内容
```

Tree / Stone / Grass Prefab 是否进一步池化，根据 Profiler 决定。

当前不要求为了对象池重写整个 Phase 2 Generator。

------------------------------------------------------------------------

# 13. 分帧生成作为优化项

玩家普通跨区时通常新增：

``` text
3 个 Chunk
```

如果三个 Chunk 同帧生成造成明显帧尖峰，可以增加简单分帧策略。

例如：

``` text
Frame N
生成第1个新Chunk

Frame N+1
生成第2个新Chunk

Frame N+2
生成第3个新Chunk
```

或者：

``` text
每帧限制最大生成预算
```

但第一版先测试同步生成性能。

只有确认存在明显卡顿后再增加分帧。

------------------------------------------------------------------------

# 14. 如果增加分帧，优先加载玩家前进方向

若后续实现分帧生成，应优先保证玩家即将进入的 Chunk。

例如玩家向右移动：

``` text
优先：
(2,0)

其次：
(2,1)
(2,-1)
```

但这属于优化。

第一版 Phase 3B 不要求复杂优先级调度器。

------------------------------------------------------------------------

# 15. Seed 是地图数据

当前地图如果没有：

``` text
砍树
永久破坏石头
建造建筑
永久开启宝箱
永久改变地形
```

等持久化修改，则无需保存玩家访问过的所有 ChunkData。

例如：

``` text
玩家第一次进入 (5,3)
↓
根据 WorldSeed + (5,3) 生成

离开
↓
Chunk 被卸载

再次回来
↓
重新根据 WorldSeed + (5,3) 生成
```

必须得到完全相同的：

-   ChunkType；
-   Tree；
-   Stone；
-   Grass；
-   Cluster；
-   Shared Edge；
-   Connection；
-   Reserved Area。

因此：

> 当前阶段 WorldSeed + Coordinate 本身就是静态地图数据。

不要建立无限增长的"访问过 Chunk 缓存"。

------------------------------------------------------------------------

# 16. Shared Edge 必须继续成立

Phase 3A 的 Shared Edge 机制在动态 Streaming 中不能失效。

例如：

``` text
Chunk (5,3)
```

第一次生成：

``` text
Right Edge = X
```

被卸载后重新进入：

``` text
Right Edge
```

必须仍然为：

``` text
X
```

相邻：

``` text
Chunk (6,3).Left
```

也必须始终与其一致。

Shared Edge 不能依赖：

-   Chunk 是否同时存在；
-   哪一个 Chunk 先生成；
-   Chunk 是否曾经被卸载。

------------------------------------------------------------------------

# 17. 不需要保存相邻 Chunk 才能计算 Edge

生成一个 Chunk 时，应能够仅通过：

``` text
WorldSeed
+
自身 Coordinate
+
相邻边的规范化坐标
```

独立计算四条边。

不要要求：

``` text
必须先找到相邻 Chunk Node
```

才能知道 Connection。

这是实现无限世界的重要条件。

------------------------------------------------------------------------

# 18. 大世界连续移动测试

Phase 3B 完成后进行连续移动压力测试。

建议路线：

``` text
(0,0)
 ↓
(1,0)
 ↓
(2,0)
 ↓
...
 ↓
(20,0)
 ↓
(20,10)
 ↓
(10,10)
 ↓
(0,10)
 ↓
(-10,10)
 ↓
(-10,0)
 ↓
回到 (0,0)
```

观察：

-   Chunk 是否持续正确加载；
-   Chunk 是否持续正确卸载；
-   世界坐标是否发生累计误差；
-   地块之间是否有缝；
-   是否出现重复地块；
-   是否出现空洞；
-   是否残留旧节点；
-   返回 `(0,0)` 是否与最初完全一致。

------------------------------------------------------------------------

# 19. Loaded Chunk 数量测试

正常连续移动过程中：

``` text
loadedChunks.size
```

应稳定为：

``` text
9
```

在切换瞬间如果实现顺序导致短暂：

``` text
9 → 12 → 9
```

可以接受，但不能长期增长。

如果使用先卸载再加载，则可能始终接近 9。

关键是：

> 玩家走过 100 个 Chunk 后，内存中不能仍保留 100 个 Chunk。

------------------------------------------------------------------------

# 20. 内存测试

连续移动大量 Chunk 后观察：

``` text
Node 数量
Texture / Asset 引用
内存
GC
```

重点验证：

``` text
玩家走得越远
```

不会导致内存持续线性增长。

允许引擎自身缓存资源导致一定波动。

但 Chunk 实例、生成节点、业务数据不能无限累积。

------------------------------------------------------------------------

# 21. 瞬移测试

Phase 3B 必须支持非连续移动。

例如：

``` text
Current = (0,0)

Teleport

Target = (10,20)
```

此时：

``` text
旧九宫格全部卸载
新九宫格全部生成
```

不能假设玩家一次只会移动到相邻 Chunk。

这对未来：

-   传送；
-   复活；
-   GM；
-   调试跳转；
-   特殊事件；

都很重要。

------------------------------------------------------------------------

# 22. 斜向跨区测试

必须测试：

``` text
(0,0) → (1,1)
```

Set Diff 应自动得到：

``` text
Keep = 4
Unload = 5
Load = 5
```

不要出现：

-   少加载一块；
-   多加载一块；
-   坐标重复；
-   错误回收仍需要的 Chunk。

------------------------------------------------------------------------

# 23. Debug 信息

建议继续沿用 Phase 3A Debug，并增加：

``` text
Current Chunk Coordinate
Loaded Chunk Count
Loaded Chunk Coordinates
```

例如屏幕角落：

``` text
Current Chunk: (5,-3)
Loaded: 9
WorldSeed: 9527
```

也可以在 Chunk 上继续显示：

``` text
Coordinate
ChunkType
ChunkSeed
```

Debug 必须可关闭。

------------------------------------------------------------------------

# 24. 建议的核心接口

名称可以根据现有代码风格调整。

概念上建议存在：

``` ts
worldToChunk(...)
getRequiredChunkCoords(...)
refreshLoadedChunks(...)
loadChunk(...)
unloadChunk(...)
getChunkKey(...)
getChunkSeed(...)
getChunkType(...)
```

不要要求所有逻辑都塞在一个巨大脚本中。

但也不要为了 Phase 3B 提前创建大量无实际用途的 Manager。

------------------------------------------------------------------------

# 25. 推荐实施顺序

## Step 1

实现统一：

``` text
worldToChunk()
```

并验证：

-   Chunk 中心；
-   四条边；
-   正负坐标；
-   边界前后 1 个单位；

都能得到正确 ChunkCoordinate。

------------------------------------------------------------------------

## Step 2

把 Phase 3A 固定九宫格生成改成：

``` text
getRequiredChunkCoords(currentChunk)
```

由当前 Chunk 动态计算 9 个目标坐标。

------------------------------------------------------------------------

## Step 3

建立：

``` ts
loadedChunks: Map<...>
```

能够记录当前已经加载的 Chunk。

------------------------------------------------------------------------

## Step 4

实现 Set Diff：

``` text
Keep
Unload
Load
```

先通过日志验证，不急着真正销毁。

------------------------------------------------------------------------

## Step 5

接入：

``` text
unloadChunk()
loadChunk()
```

实现普通左右、上下跨区。

------------------------------------------------------------------------

## Step 6

测试斜向跨区。

------------------------------------------------------------------------

## Step 7

测试瞬移。

------------------------------------------------------------------------

## Step 8

连续移动几十到上百个 Chunk。

验证：

``` text
loadedChunks ≈ 9
```

且内存不持续增长。

------------------------------------------------------------------------

## Step 9

返回旧区域。

验证：

``` text
Seed 确定性
Shared Edge
ChunkType
内部布局
```

完全复现。

------------------------------------------------------------------------

## Step 10：可选性能优化

只有 Profiler 确认有必要时再增加：

``` text
ChunkRoot Pool
Prefab Pool
分帧生成
加载优先级
```

------------------------------------------------------------------------

# 26. Phase 3B 验收标准

完成后必须满足：

### 动态九宫格

玩家当前 Chunk 周围始终维护：

``` text
3×3
```

加载区域。

### 普通跨区

横向或纵向移动一个 Chunk：

``` text
Keep 6
Unload 3
Load 3
```

### 斜向跨区

例如：

``` text
(0,0) → (1,1)
```

正确执行：

``` text
Keep 4
Unload 5
Load 5
```

### 瞬移

远距离跳转能够正确：

``` text
Unload 9
Load 9
```

### Seed 确定性

离开某 Chunk 后再次返回，必须生成完全相同的静态地图。

### Shared Edge

卸载、重新加载后 Connection 仍与邻接 Chunk 一致。

### 内存

连续经过大量 Chunk 后：

``` text
Chunk 实例数量
业务数据
地图节点
```

不得随探索距离线性增长。

### 世界连续性

不得出现：

-   Chunk 重叠；
-   Chunk 缝隙；
-   Chunk 错位；
-   重复 Chunk；
-   缺失 Chunk；
-   旧 Chunk 残留。

------------------------------------------------------------------------

# 27. 本阶段明确禁止实现寻路

Phase 3B **不要实现或修改寻路系统**。

明确禁止将以下内容加入本阶段：

``` text
Flow Field
A*
Navigation Grid
怪物 AI
怪物追踪
怪物跨 Chunk 导航
局部寻路窗口
动态障碍寻路
可视区域寻路
屏外怪物寻路
怪物合法位置修正
```

原因：

> 当前寻路系统后续需要整体重做。

Phase 3B 只负责建立稳定的大世界地图底层。

不要为了兼容旧寻路系统污染 Chunk Streaming 架构。

------------------------------------------------------------------------

# 28. 地图系统与未来寻路的边界

Phase 3B 不实现寻路，但地图架构不要阻止未来提供基础查询。

未来可能由地图系统提供：

``` ts
worldToChunk(...)
isWalkable(worldX, worldY)
getObstacleData(...)
```

但当前如果 Phase 2 / Phase 3A 尚未存在这些接口：

> 不需要为了 Phase 3B 强行提前实现。

后续寻路重构时再根据新方案设计。

------------------------------------------------------------------------

# 29. 当前阶段也不要增加新的世界玩法

Phase 3B 暂时不要增加：

-   Camp；
-   Boss Chunk；
-   SafeZone Chunk；
-   River；
-   Event；
-   Village；
-   道路系统；
-   连续 Biome；
-   地图永久修改；
-   建造；
-   地图存档。

保持 Phase 3A 当前：

``` text
Open 70
Forest 20
Ruins 10
```

即可。

Phase 3B 只验证"大世界能不能稳定跑起来"。

------------------------------------------------------------------------

# 30. 给 Codex 的执行要求

请先阅读 Phase 1、Phase 2、Phase 3A 当前实现。

不要推翻：

-   SeededRandom；
-   ChunkGenerator；
-   GenerationProfile；
-   ChunkType；
-   SpawnRadius；
-   Cluster；
-   Shared Edge；
-   Reserved Area。

Phase 3B 是在其上新增：

``` text
Chunk Streaming Layer
```

核心链路：

``` text
Player World Position
        ↓
worldToChunk()
        ↓
CurrentChunk
        ↓
Required 3×3 Set
        ↓
与 loadedChunks 做 Set Diff
        ↓
Keep / Unload / Load
        ↓
WorldSeed + Coordinate
        ↓
重新生成所需 Chunk
```

完成后请说明：

1.  新增了哪些脚本；
2.  修改了哪些脚本；
3.  `worldToChunk()` 在哪里；
4.  当前 Chunk 如何判断；
5.  `loadedChunks` 如何保存；
6.  九宫格目标集合如何计算；
7.  Set Diff 如何实现；
8.  `loadChunk()` 流程；
9.  `unloadChunk()` 流程；
10. 如何处理斜向跨区；
11. 如何处理瞬移；
12. 是否使用对象池；
13. 是否使用分帧生成；
14. 如何验证内存不会持续增长；
15. 如何验证返回旧 Chunk 后地图完全一致；
16. 当前已知限制。

------------------------------------------------------------------------

# 31. Phase 3B 最终结构

``` text
                Player Position
                       │
                       ▼
                worldToChunk()
                       │
                       ▼
                 CurrentChunk
                       │
                       ▼
             Required 3×3 Chunks
                       │
                       ▼
              ┌────────────────┐
              │    Set Diff    │
              └────────────────┘
                │      │      │
                ▼      ▼      ▼
              Keep   Unload   Load
                               │
                               ▼
                  WorldSeed + Coordinate
                               │
                               ▼
                         ChunkSeed
                               │
                               ▼
                         ChunkType
                               │
                               ▼
                       Shared Edge
                               │
                               ▼
                     Phase 2 Generator
                               │
                               ▼
                        New Chunk
```

玩家持续移动：

``` text
3×3
 ↓
移动
 ↓
新的3×3
 ↓
只更新差异部分
 ↓
移动
 ↓
新的3×3
 ↓
只更新差异部分
 ↓
……
```

理论世界范围不再受固定 `6144×6144` 限制。

只要坐标和 Seed 允许：

``` text
(0,0)
(100,50)
(-500,200)
(10000,-3000)
```

都可以确定性生成。

------------------------------------------------------------------------

# 32. Phase 3B 最终目的

本阶段最终不是优化寻路，也不是增加更多玩法。

最终目标只有一个：

> **把 Phase 3A 的固定九宫格升级成稳定、确定、可持续向任意方向探索的动态
> 3×3 Chunk Streaming
> 大世界，并保证探索距离增加时实际加载的地图规模基本保持恒定。**

Phase 3B 完成后，再单独开启新的阶段整体设计和重构寻路系统。
