# Phase 3A：固定 3×3 九宫格世界生成与区域连接测试

## 0. 本阶段定位

项目：Cocos Creator 3.8.x 2D 割草 / 肉鸽游戏地图系统。

前置阶段已经实现或验证：

-   Phase 1：`Seed → 固定的 2048×2048 单地块`
-   Phase
    2：`Seed + ChunkType → GenerationProfile → Open / Forest / Ruins`

Phase 3A 将单地块升级为**固定 3×3 九宫格测试地图**。

当前阶段不做动态 Chunk Streaming。先让 9 个地块始终存在，用于验证世界
Seed、地块类型、拼接和区域连接。

------------------------------------------------------------------------

## 1. 核心目标

一次性生成出生点周围 9 个地块：

``` text
(-1, 1)    (0, 1)    (1, 1)

(-1, 0)    (0, 0)    (1, 0)

(-1,-1)    (0,-1)    (1,-1)
```

每个地块：

``` ts
const CHUNK_SIZE = 2048;
```

完整测试区域约为：

``` text
6144 × 6144
```

重点验证：

1.  WorldSeed；
2.  WorldSeed + 坐标确定 ChunkSeed；
3.  ChunkSeed 自动决定 ChunkType；
4.  Open / Forest / Ruins 权重；
5.  固定 3×3 正确拼接；
6.  相邻地块 Shared Edge Connection；
7.  Connection Safe Zone；
8.  出生安全区域；
9.  同 WorldSeed 完全确定性。

------------------------------------------------------------------------

## 2. WorldSeed 与 ChunkSeed

整个九宫格共享一个：

``` ts
worldSeed: number;
```

每个地块 Seed 由：

``` text
WorldSeed
    +
ChunkX
    +
ChunkY
    ↓
ChunkSeed
```

计算，例如：

``` ts
const chunkSeed = hash(worldSeed, chunkX, chunkY);
```

必须正确支持负坐标，并避免简单字符串拼接造成 Seed 冲突。

要求：

``` text
WorldSeed = 9527
Chunk = (1,-1)
```

无论什么时候计算，都得到相同 ChunkSeed。

生成顺序不能影响结果。

------------------------------------------------------------------------

## 3. 地块类型自动选择

Phase 2 中 ChunkType 由编辑器手动选择。

Phase 3A 开始，普通地块由 Seed 自动决定：

``` text
WorldSeed
    +
ChunkX / ChunkY
        ↓
ChunkSeed
        ↓
TypeSeed
        ↓
Weighted Random
        ↓
ChunkType
```

建议继续使用派生 Seed：

``` ts
const typeSeed = hash(chunkSeed, "type");
```

不要让类型抽取消耗树木、石头、草、Cluster 的随机序列。

------------------------------------------------------------------------

## 4. 出生地块特殊规则

出生地：

``` text
(0,0)
```

永远固定：

``` ts
ChunkType.Open
```

例如：

``` ts
if (chunkX === 0 && chunkY === 0) {
    return ChunkType.Open;
}
```

但其内部树木、石头、草、Prefab、Scale、Rotation 等仍由 WorldSeed 派生的
ChunkSeed 决定。

即：

> 出生地类型固定为空地，但内部布局仍然受到 WorldSeed 影响。

------------------------------------------------------------------------

## 5. ChunkType 权重

当前权重：

``` text
Open      70
Forest    20
Ruins     10
```

不要硬编码为 `random < 0.7`。

建议：

``` ts
interface ChunkTypeWeight {
    type: ChunkType;
    weight: number;
}
```

配置：

``` ts
[
    { type: ChunkType.Open, weight: 70 },
    { type: ChunkType.Forest, weight: 20 },
    { type: ChunkType.Ruins, weight: 10 },
]
```

权重表示长期概率，不要求单个九宫格必须严格出现 7 个 Open、2 个 Forest、1
个 Ruins。

未来增加 Camp、Boss、SafeZone、River、Event
等类型时，不需要重写权重算法。

------------------------------------------------------------------------

## 6. 复用 Phase 2 Generator

不要重新实现树、草、石头生成。

Phase 3A 负责：

``` text
世界
 ↓
坐标
 ↓
ChunkSeed
 ↓
ChunkType
```

Phase 2 继续负责：

``` text
ChunkSeed + ChunkType
 ↓
GenerationProfile
 ↓
地块内部内容
```

概念接口：

``` ts
const chunkSeed = getChunkSeed(worldSeed, chunkX, chunkY);
const chunkType = getChunkType(chunkSeed, chunkX, chunkY);

generateChunk(chunkSeed, chunkType);
```

------------------------------------------------------------------------

## 7. 固定 3×3 生成

建议节点结构：

``` text
WorldRoot
│
├── Chunk_-1_1
├── Chunk_0_1
├── Chunk_1_1
├── Chunk_-1_0
├── Chunk_0_0
├── Chunk_1_0
├── Chunk_-1_-1
├── Chunk_0_-1
└── Chunk_1_-1
```

每个 ChunkRoot 内继续沿用 Phase 2 结构。

世界位置原则上：

``` ts
worldX = chunkX * CHUNK_SIZE;
worldY = chunkY * CHUNK_SIZE;
```

但应结合当前 Prefab Anchor / Pivot 实际结构处理，不要破坏 Phase 1/2
已正确工作的坐标体系。

当前 9 块生成后始终保留，不做动态回收。

------------------------------------------------------------------------

## 8. Shared Edge Connection

Phase 3A 同时实现基础的相邻地块连接机制。

目标不是生成道路，而是：

> 相邻两个地块之间始终存在一段不会被 Tree / Stone / Ruins
> 等碰撞障碍堵死的连接区域。

例如：

``` text
Chunk A                  Chunk B

██████      ███│███      ██████
               │
        ←──────┼──────→
               │
██████      ███│███      ██████
```

建议初始：

``` text
Connection Width = 300~500
```

具体值必须配置化。

Connection 区域：

``` text
Tree      禁止
Stone     禁止
Ruins     禁止
Grass     允许
```

------------------------------------------------------------------------

## 9. Shared Edge Seed

禁止相邻双方分别随机自己的出口。

例如：

``` text
Chunk A.Right
Chunk B.Left
```

必须引用同一份逻辑 Edge 数据。

EdgeSeed 应由：

``` text
WorldSeed
+
Canonical Edge Coordinate
+
Edge Orientation
```

确定。

必须满足：

``` text
getRightEdge(0,0)
==
getLeftEdge(1,0)
```

以及：

``` text
getTopEdge(0,0)
==
getBottomEdge(0,1)
```

不能依赖哪个 Chunk 先生成。

建议数据：

``` ts
interface EdgeConnectionData {
    center: number;
    width: number;
}
```

统一规定：

-   水平边 center 使用 X；
-   垂直边 center 使用 Y；
-   明确 center 是相对 Chunk 中心还是边界起点。

------------------------------------------------------------------------

## 10. Connection Safe Zone

Shared Edge 得到 ConnectionData 后，在相邻地块对应边缘生成：

``` text
Reserved Area
```

Phase 2 的障碍 Spawn Validation 增加：

``` text
候选位置
   ↓
SpawnRadius 合法性
   +
ReservedArea 合法性
   ↓
最终是否合法
```

如果 Tree / Stone / Ruins 候选位置进入 Connection Safe
Zone，则拒绝该位置并重新尝试。

Grass 不参与此限制。

------------------------------------------------------------------------

## 11. 出生安全区域

为 `(0,0)` 增加出生安全区域。

建议初始：

``` text
Spawn Safe Radius = 300~400
```

区域内：

``` text
Tree      禁止
Stone     禁止
Ruins     禁止
Grass     允许
```

建议将其与 Connection 一样纳入通用 Reserved Area
系统，而不是写死成只针对出生点的特殊判断。

未来该机制可复用于：

-   Camp；
-   Boss 区；
-   NPC 区；
-   宝箱；
-   传送点；
-   特殊事件区域。

------------------------------------------------------------------------

## 12. Reserved Area

建议建立简单通用结构：

``` ts
interface ReservedArea {
    // 具体字段根据现有架构设计
}
```

Phase 3A 至少支持：

``` text
Edge Connection Safe Zone
Spawn Safe Zone
```

当前只需要矩形 / 圆形等简单区域，不需要复杂多边形。

障碍生成器应能统一查询：

``` ts
isInsideReservedArea(position, spawnRadius): boolean;
```

------------------------------------------------------------------------

## 13. 当前不要实现道路

Connection 当前只负责：

``` text
跨 Chunk 边界存在无障碍通道
```

不要扩展成：

``` text
Connection
 ↓
道路
 ↓
道路延伸到中心
 ↓
道路弯曲
 ↓
道路纹理
 ↓
道路交叉
```

道路属于后续高级世界生成阶段。

------------------------------------------------------------------------

## 14. 调试显示

建议增加可关闭的开发调试信息。

每个地块至少能够看到：

``` text
Chunk Coordinate
Chunk Type
Chunk Seed
```

例如：

``` text
(0,1)
Forest
Seed: XXXXX
```

如果实现成本较低，也显示：

``` text
Connection Safe Zone
Spawn Safe Zone
```

调试显示不能成为正式地图资源的一部分。

------------------------------------------------------------------------

## 15. WorldSeed 编辑器测试

编辑器暴露：

``` text
WorldSeed
Generate World
Clear World
```

测试：

``` text
WorldSeed = 9527
```

生成九宫格。

修改：

``` text
WorldSeed = 12345
```

生成另一组九宫格。

再次使用：

``` text
WorldSeed = 9527
```

必须恢复第一次完全相同的：

-   九块 ChunkType；
-   地块内部布局；
-   Tree；
-   Stone；
-   Grass；
-   Cluster；
-   Edge Connection；
-   Spawn Safe Zone。

------------------------------------------------------------------------

## 16. 权重统计测试

提供简单开发测试函数，仅计算 ChunkType，不实例化 Prefab。

例如采样：

``` text
1000
5000
10000
```

个不同 Chunk 坐标。

统计：

``` text
Open
Forest
Ruins
```

长期比例应大致接近：

``` text
70%
20%
10%
```

`(0,0)` 强制 Open 可排除在统计之外。

------------------------------------------------------------------------

## 17. 推荐实施顺序

### Step 1：WorldSeed

建立：

``` text
WorldSeed + ChunkCoordinate → ChunkSeed
```

验证正、负坐标结果稳定。

### Step 2：ChunkType 自动选择

实现：

``` text
ChunkSeed
 ↓
TypeSeed
 ↓
Weighted Random
 ↓
Open / Forest / Ruins
```

并加入 `(0,0) → Open`。

### Step 3：固定九宫格

一次性生成：

``` text
X = -1~1
Y = -1~1
```

先不实现 Connection。

确认：

-   九块坐标正确；
-   没有重叠；
-   没有明显缝隙；
-   类型正确；
-   Phase 2 内部生成正常。

### Step 4：Shared Edge

实现共享边界 Seed。

验证：

``` text
A.Right == B.Left
A.Top == B.Bottom
```

### Step 5：Connection Safe Zone

将 EdgeData 转换成 Reserved Area，禁止障碍占用连接区。

### Step 6：Spawn Safe Zone

为 `(0,0)` 中心加入出生安全区域。

### Step 7：确定性与统计测试

切换多个 WorldSeed，并验证完全复现和 70/20/10 权重。

------------------------------------------------------------------------

## 18. Phase 3A 验收标准

必须满足：

1.  正确生成 9 个 `2048×2048` 地块；
2.  组成约 `6144×6144` 的固定测试世界；
3.  `(0,0)` 永远为 Open；
4.  其余普通地块通过 70/20/10 权重自动选择类型；
5.  同一 `WorldSeed + ChunkCoordinate` 永远得到相同 ChunkSeed；
6.  同一坐标永远得到相同 ChunkType 和内部地图；
7.  生成顺序不影响结果；
8.  相邻双方 Shared Edge 数据完全一致；
9.  Connection Safe Zone 不生成碰撞障碍；
10. `(0,0)` 出生点附近不生成碰撞障碍；
11. Phase 2 的 SpawnRadius、Cluster、最大重试次数、GenerationProfile
    等继续正常工作；
12. 更换 WorldSeed 后世界发生变化，再换回来可以完全恢复。

------------------------------------------------------------------------

## 19. 当前阶段明确不要实现

Phase 3A 暂时不要实现：

-   玩家跨 Chunk 后动态加载；
-   Chunk 回收；
-   Chunk 对象池；
-   3×3 Streaming；
-   无限世界实际运行；
-   Flow Field；
-   A\*；
-   怪物寻路；
-   道路；
-   河流；
-   Camp；
-   Boss 地块；
-   SafeZone 特殊地块；
-   Event 地块；
-   连续 Biome；
-   地图存档；
-   Quadtree；
-   Spatial Hash。

Seed + 坐标体系理论上已经能够计算无限世界，但当前只实例化固定 3×3。

------------------------------------------------------------------------

## 20. 下一阶段 Phase 3B 预留

Phase 3A 成功后再实现动态九宫格。

例如玩家当前位于：

``` text
(0,0)
```

加载：

``` text
X = -1~1
Y = -1~1
```

玩家进入：

``` text
(1,0)
```

新的加载范围：

``` text
X = 0~2
Y = -1~1
```

届时：

``` text
保留 6 个旧地块
回收 3 个旧地块
生成 3 个新地块
```

Phase 3A 当前只需保证：

-   Chunk 坐标独立；
-   ChunkSeed 可独立计算；
-   ChunkType 可独立计算；
-   Chunk 可独立生成；
-   Shared Edge 不依赖生成顺序。

不要提前实现 Phase 3B Streaming。

------------------------------------------------------------------------

## 21. 给 Codex 的执行要求

请先阅读 Phase 1 / Phase 2 当前代码。

不要重新设计已经稳定工作的单地块生成器。

Phase 3A 主要增加"世界层"：

``` text
WorldSeed
    ↓
ChunkCoordinate
    ↓
ChunkSeed
    ↓
ChunkType
    ↓
调用 Phase 2 ChunkGenerator
```

同时增加：

``` text
Shared Edge
Reserved Area
```

并与 Phase 2 障碍 Spawn Validation 结合。

完成后请说明：

1.  新增了哪些脚本；
2.  修改了哪些脚本；
3.  WorldSeed 在哪里配置；
4.  ChunkType 权重在哪里配置；
5.  `(0,0)` 特殊规则在哪里；
6.  ChunkSeed 如何计算；
7.  Shared Edge 如何保证双方一致；
8.  Connection Width 在哪里配置；
9.  Spawn Safe Radius 在哪里配置；
10. 如何打开/关闭 Debug 显示；
11. 如何验证 70/20/10 权重；
12. 如何验证相同 WorldSeed 完全复现；
13. 当前已知限制。

------------------------------------------------------------------------

## 22. 最终数据结构目标

``` text
                     WorldSeed
                         │
            ┌────────────┴────────────┐
            │                         │
            ▼                         ▼
     Chunk Coordinate            Shared Edge
            │                         │
            ▼                         ▼
        ChunkSeed                  EdgeSeed
            │                         │
            ▼                         ▼
        TypeSeed                ConnectionData
            │                         │
            ▼                         │
      Weighted Random                 │
            │                         │
            ▼                         │
        ChunkType                     │
            │                         │
            ▼                         │
   GenerationProfile                 │
            │                         │
            └──────────┬──────────────┘
                       ▼
                Reserved Areas
                       │
                       ▼
              Phase 2 Generator
                       │
                       ▼
                2048×2048 Chunk
```

固定九宫格：

``` text
┌──────────┬──────────┬──────────┐
│ (-1, 1)  │ (0, 1)   │ (1, 1)   │
├──────────┼──────────┼──────────┤
│ (-1, 0)  │ (0, 0)   │ (1, 0)   │
│          │  Spawn   │          │
├──────────┼──────────┼──────────┤
│ (-1,-1)  │ (0,-1)   │ (1,-1)   │
└──────────┴──────────┴──────────┘
```

本阶段最终目的：

> **证明 9 个由同一个 WorldSeed
> 驱动的独立程序化地块，可以稳定、确定、自然地组成一张约 6144×6144
> 的完整测试地图，并且相邻地块始终存在可靠的无障碍连接区域。**
