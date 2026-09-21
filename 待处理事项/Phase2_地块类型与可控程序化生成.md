# Phase 2：地块类型与可控程序化生成执行方案

## 0. 本阶段定位

项目：Cocos Creator 3.8.x 2D 割草 / 肉鸽游戏地图系统。

Phase 1 已实现或正在验证：

> Seed → 固定的单个 2048×2048 地块（Chunk）→ 相同 Seed
> 可重复生成完全一致的地图。

Phase 2 不做九宫格、不做 Chunk Streaming、不做 Flow Field。

本阶段目标是在 Phase 1 基础上增加 **地块类型（ChunkType / Terrain
Type）** 和对应的 **Generation
Profile**，让不同类型地块拥有明显不同、但仍然由 Seed 确定的生成规则。

当前统一称 Chunk 为"地块"，代码内部仍可继续使用 Chunk 命名。

------------------------------------------------------------------------

# 1. 核心目标

将原来的：

``` text
Seed
 ↓
随机生成草 / 树 / 石头
 ↓
2048×2048 地块
```

升级为：

``` text
Seed + ChunkType
        ↓
GenerationProfile
        ↓
不同类型的生成规则
        ↓
确定性的 2048×2048 地块
```

当前至少支持三种基础地块：

``` ts
enum ChunkType {
    Open,       // 空地
    Forest,     // 密林
    Ruins,      // 遗迹
}
```

当前阶段由编辑器手动选择 `ChunkType`，暂时不要根据 Seed
自动决定地块类型。

这样可以分别连续测试：

``` text
Open + Seed 1001
Open + Seed 1002
Open + Seed 1003

Forest + Seed 1001
Forest + Seed 1002
Forest + Seed 1003

Ruins + Seed 1001
Ruins + Seed 1002
Ruins + Seed 1003
```

目标是观察每种类型在大量不同 Seed 下的稳定性和视觉质量。

------------------------------------------------------------------------

# 2. 地块基础尺寸

单个地块固定：

``` ts
CHUNK_WIDTH = 2048;
CHUNK_HEIGHT = 2048;
```

基础 `map` Prefab 继续作为地面。

所有生成物继续使用地块本地坐标。

------------------------------------------------------------------------

# 3. 地块类型设计

## 3.1 Open：空地地块

目标：

> 大面积保持开放，适合割草战斗，障碍物少且分布范围较广。

### 草地装饰

草属于非碰撞视觉装饰。

建议：

``` text
数量：保持 Phase 1 数量或适当增加
建议初始范围：60~120
```

草不需要参与树木/石头的障碍间距检测。

允许较自由地随机散布。

### 树木 + 石头

带碰撞属性的障碍物明显减少。

建议初始目标：

``` text
树木 + 石头总障碍数量：
约 10 个左右
```

不是强制必须恰好 10 个，允许根据合法位置检测略有浮动。

树木整体分布范围较大，不形成大型树林。

允许出现少量：

``` text
3~5 棵树
```

组成的小树丛。

例如：

``` text
      🌲 🌲

   🌲      🌲
       🌲


                 🪨


                           🌲
```

核心目标：

-   大面积可活动；
-   不形成连续树林墙；
-   不形成大面积障碍封锁；
-   障碍主要承担视觉层次和轻量走位作用。

------------------------------------------------------------------------

# 4. Forest：密林地块

目标：

> 树木数量明显增加，并形成局部连续树林、树林带或树林墙，但地块中仍需要存在玩家可以活动的空间。

## 4.1 树木数量

建议初始测试：

``` text
Tree Count：30~50
```

具体数值必须放入配置，不要硬编码。

## 4.2 Cluster 树林生成

密林不要简单地在整个 2048×2048 区域均匀撒树。

引入：

``` text
Tree Cluster
```

即先决定树林聚集区域，再在该区域内部生成树木。

例如：

``` text
2048×2048

┌────────────────────────────┐
│                            │
│ ███████                    │
│ █████████                  │
│ ███████                    │
│                            │
│          大片活动空间       │
│                            │
│                   ███████  │
│                  ████████  │
│                    █████   │
│                            │
└────────────────────────────┘
```

建议初始：

``` text
Cluster Count：2~3
Trees Per Cluster：10~20
```

可以根据 Seed 决定具体数量。

例如：

``` ts
clusterCount = random.rangeInt(2, 4);
treeCount = random.rangeInt(10, 21);
```

注意 `rangeInt` 的上限语义由现有 SeededRandom 实现决定，确保最终目标为
10\~20。

## 4.3 树木间距

由于当前树木素材尺寸和 Collider 占用范围较大，树木之间需要合法性检测。

视觉上希望树林内部相邻树木大致：

``` text
100~150 世界单位
```

但不要把 150 实现成严格的最大距离硬约束。

建议定义两个概念：

``` ts
spawnRadius
preferredSpacing
```

其中：

``` text
spawnRadius
```

用于真正的合法性检测。

而：

``` text
preferredSpacing ≈ 100~150
```

用于控制树林内部视觉密度。

## 4.4 石头

密林中允许适量石头：

``` text
Stone Count：5~15
```

以零散分布为主，不应该抢占树木作为主要视觉结构的地位。

------------------------------------------------------------------------

# 5. Ruins：遗迹地块

目标：

> 石头 / 遗迹类障碍成为主要视觉元素，树木明显减少且不形成大片树林。

当前如果尚未准备完整遗迹 Prefab，可以先使用现有 Stone Prefab
代替遗迹障碍，验证生成规则。

## 5.1 石头

建议初始：

``` text
Stone / Ruins Count：20~40
```

特点：

-   数量明显高于 Open；
-   可以出现少量小型聚集；
-   但整体不要形成像密林一样的大型连续墙体；
-   分布相对零散。

## 5.2 树木

建议：

``` text
Tree Count：3~10
```

规则：

-   零散出现；
-   不生成大型 Tree Cluster；
-   不允许 10\~20 棵形成树林墙；
-   主要承担废墟中自然生长的点缀作用。

## 5.3 草

草正常生成：

``` text
建议：40~100
```

具体数量继续通过配置调整。

------------------------------------------------------------------------

# 6. Spawn Radius：生成占用范围

Phase 2 引入生成合法性检测。

注意：

**生成占用范围与游戏运行时 Collider 不要强绑定。**

例如：

``` text
Tree Collider Radius = 45

Tree Spawn Radius = 70
```

Collider 用于游戏运行时碰撞。

Spawn Radius 仅用于程序生成阶段，保证不同素材不会视觉上严重重叠。

建议资源配置：

``` ts
interface SpawnItemConfig {
    prefab: Prefab;

    weight: number;

    spawnRadius: number;

    obstacle: boolean;

    minScale: number;
    maxScale: number;

    randomRotation: boolean;
}
```

不同 Prefab 可以拥有不同 `spawnRadius`。

例如：

``` text
tree_1
spawnRadius = 60

tree_2
spawnRadius = 75

stone_1
spawnRadius = 40

stone_2
spawnRadius = 50

grass_1
spawnRadius = 0
obstacle = false
```

以上仅为示例值，应允许在编辑器/配置中调整。

------------------------------------------------------------------------

# 7. 障碍合法性检测

生成树木、石头等障碍物时，需要检查候选位置是否与已有障碍过度重叠。

不要直接调用开平方距离。

使用平方距离：

``` ts
const dx = candidateX - existingX;
const dy = candidateY - existingY;

const minDistance =
    candidate.spawnRadius +
    existing.spawnRadius;

const valid =
    dx * dx + dy * dy >=
    minDistance * minDistance;
```

如果不合法：

``` text
候选位置
 ↓
与已有障碍冲突
 ↓
重新获取候选位置
```

------------------------------------------------------------------------

# 8. 必须限制随机重试次数

禁止实现无限：

``` ts
while (true) {
    ...
}
```

避免高密度区域因为找不到合法位置产生死循环或严重生成尖峰。

建议：

``` ts
MAX_SPAWN_ATTEMPTS = 20;
```

或：

``` ts
MAX_SPAWN_ATTEMPTS = 30;
```

例如：

``` ts
for (
    let attempt = 0;
    attempt < MAX_SPAWN_ATTEMPTS;
    attempt++
) {
    const candidate = getCandidatePosition();

    if (isValidSpawnPosition(candidate)) {
        spawn(candidate);
        success = true;
        break;
    }
}
```

如果达到最大尝试次数仍然失败：

``` text
本次物体直接放弃生成
```

允许：

``` text
目标 40 棵树
最终实际生成 37 棵
```

当前阶段不要求为了凑满数量而无限寻找位置。

------------------------------------------------------------------------

# 9. 当前阶段暂时不做 Spatial Hash

Phase 2 预计单地块障碍物通常只有几十个。

当前合法性检测可以直接：

``` text
候选障碍
 ↓
遍历当前地块已生成的障碍
 ↓
执行距离平方检测
```

即简单 O(n²) 实现。

当前不要提前实现：

``` text
Spatial Hash
Uniform Grid
Quadtree
```

原因：

-   当前数据量很小；
-   简单实现更容易验证；
-   更容易发现地图规则问题；
-   生成性能预计足够。

后续如果单地块障碍规模显著增加，再考虑空间索引优化。

------------------------------------------------------------------------

# 10. Cluster 与 Spawn Radius 的职责必须分离

Cluster 决定：

> 树林整体生成在哪里。

Spawn Radius / Spacing 决定：

> Cluster 内的每棵树能不能合法放在这个位置。

例如：

``` text
Forest Profile
      ↓
随机选择 Cluster Center
      ↓
确定 Cluster Range
      ↓
在 Cluster 内生成候选位置
      ↓
Spawn Radius 合法性检测
      ↓
合法 → 生成
非法 → 重试
```

不要把 Cluster 与 Collider/Spawn Radius 混成一个系统。

------------------------------------------------------------------------

# 11. Generation Profile

不要在 `ChunkGenerator` 中写大量：

``` ts
if (type === ChunkType.Forest) {
    ...
}
```

应引入配置层。

建议：

``` ts
interface ChunkGenerationProfile {
    type: ChunkType;

    grassRule: SpawnRule;
    treeRule: SpawnRule;
    stoneRule: SpawnRule;

    treeCluster?: ClusterRule;
    stoneCluster?: ClusterRule;
}
```

例如：

``` ts
interface SpawnRule {
    items: SpawnItemConfig[];

    minCount: number;
    maxCount: number;

    mapPadding: number;

    useCluster: boolean;
}
```

Cluster：

``` ts
interface ClusterRule {
    minClusterCount: number;
    maxClusterCount: number;

    minItemsPerCluster: number;
    maxItemsPerCluster: number;

    minRadius: number;
    maxRadius: number;

    preferredSpacingMin: number;
    preferredSpacingMax: number;
}
```

字段可以根据现有代码结构调整，不要求机械照抄。

核心原则：

> ChunkGenerator 负责执行算法，GenerationProfile
> 负责告诉算法"这一类地块应该长什么样"。

------------------------------------------------------------------------

# 12. Seed 确定性继续保持

Phase 1 的 Seed 确定性必须继续成立。

要求：

``` text
Seed = 12345
ChunkType = Forest
```

每次生成：

-   Cluster 数量；
-   Cluster 位置；
-   树木数量；
-   树木位置；
-   石头位置；
-   草的位置；
-   Prefab 选择；
-   Scale；
-   Rotation；

全部保持一致。

建议继续使用派生 Seed。

例如：

``` ts
const treeSeed = hash(seed, "tree");
const treeClusterSeed = hash(seed, "tree_cluster");
const stoneSeed = hash(seed, "stone");
const grassSeed = hash(seed, "grass");
```

这样未来修改草的生成逻辑时，不应该导致树林整体发生变化。

------------------------------------------------------------------------

# 13. 推荐的生成流程

单地块生成流程建议调整为：

``` text
generate(seed, chunkType)

        ↓

读取 GenerationProfile

        ↓

生成 Ground

        ↓

生成大型结构 / Cluster 信息

        ↓

生成 Tree Obstacles

        ↓

生成 Stone Obstacles

        ↓

生成 Grass Decorations

        ↓

完成
```

障碍物应维护简单的数据记录，例如：

``` ts
interface SpawnedObstacle {
    x: number;
    y: number;

    spawnRadius: number;

    type: string;
}
```

用于后续合法性检测。

------------------------------------------------------------------------

# 14. 编辑器调试能力

当前阶段建议暴露：

``` text
Seed
ChunkType
Generate
Clear
```

如果现有实现适合，也可以增加调试参数：

``` text
Show Spawn Radius
Show Cluster Range
```

但这两个调试显示不是强制要求。

至少需要能够方便地：

1.  选择 Open；
2.  连续修改 Seed；
3.  查看大量空地结果；
4.  切换 Forest；
5.  使用相同 Seed；
6.  查看密林结果；
7.  切换 Ruins；
8.  查看遗迹结果。

------------------------------------------------------------------------

# 15. Phase 2 验收标准

## Seed

同一个：

``` text
Seed + ChunkType
```

必须 100% 复现相同地图。

------------------------------------------------------------------------

## Open

视觉上：

-   明显以开放区域为主；
-   障碍物少；
-   树木允许形成 3\~5 棵的小树丛；
-   不出现大片连续树林；
-   草可以较多；
-   适合作为主要割草战斗区域。

------------------------------------------------------------------------

## Forest

视觉上：

-   树木明显多于 Open；
-   树木形成 2\~3 个明显 Cluster；
-   单个 Cluster 可有约 10\~20 棵；
-   树木之间满足素材/碰撞所需的合法间距；
-   可以形成树林带/树林墙；
-   仍保留部分玩家活动空间；
-   石头数量适中。

------------------------------------------------------------------------

## Ruins

视觉上：

-   石头/遗迹类障碍明显增多；
-   树木较少；
-   树木不形成大片 Cluster；
-   障碍整体比 Open 丰富；
-   视觉结构与 Forest 明显不同。

------------------------------------------------------------------------

## 性能

禁止：

``` text
无限随机重试
```

每个生成目标必须存在最大尝试次数。

当前无需 Spatial Hash。

------------------------------------------------------------------------

# 16. 当前阶段明确不要实现

Phase 2 不要实现：

-   3×3 九宫格；
-   ChunkManager；
-   Chunk Streaming；
-   Chunk 动态回收；
-   WorldSeed 自动分配 ChunkType；
-   Chunk 边缘 Socket；
-   相邻地块连通；
-   Flow Field；
-   A\*；
-   怪物寻路；
-   地图存档；
-   营地；
-   Boss 地块；
-   安全区；
-   河流；
-   WFC；
-   Quadtree；
-   Spatial Hash。

这些全部留给后续阶段。

------------------------------------------------------------------------

# 17. 后续扩展目标

Phase 2 的架构必须能够未来继续增加：

``` ts
enum ChunkType {
    Open,
    Forest,
    Ruins,

    Camp,
    Pass,
    SafeZone,
    Boss,
    River,
    SpecialEvent,
}
```

例如未来 Camp 地块可以拥有：

``` text
中心区域禁止随机障碍
外围生成树木 / 石头 / 栅栏
中心生成营火
附近生成帐篷
预留固定入口
```

但 Phase 2 不需要实现这些内容。

当前只需要保证 `GenerationProfile`
架构能够支持未来增加特殊地块类型，而不需要推翻整个 ChunkGenerator。

------------------------------------------------------------------------

# 18. 给 Codex 的具体执行要求

请先阅读并理解 Phase 1 当前已有实现，不要重新推翻已经工作的 Seed / Chunk
生成代码。

在现有实现基础上增量修改。

执行顺序建议：

``` text
1. 增加 ChunkType
2. 增加 GenerationProfile
3. 增加 SpawnItemConfig / SpawnRadius
4. 增加障碍位置合法性检测
5. 增加最大随机尝试次数
6. 实现 Open Profile
7. 实现 Forest Cluster
8. 实现 Forest Profile
9. 实现 Ruins Profile
10. 验证 Seed 确定性
11. 提供方便的编辑器测试方式
```

实现过程中优先：

-   简单；
-   可调；
-   可测试；
-   确定性；
-   不过度设计。

不要为了后续 Phase 提前创建大量当前不需要的 Manager。

完成后请说明：

1.  新增了哪些脚本；
2.  修改了哪些现有脚本；
3.  每个 GenerationProfile 的参数在哪里调整；
4.  Spawn Radius 在哪里调整；
5.  如何切换 ChunkType；
6.  如何修改 Seed；
7.  如何验证相同 Seed + ChunkType 的生成结果完全一致；
8.  当前是否存在已知限制。

------------------------------------------------------------------------

# 19. Phase 2 最终目标

本阶段完成后，应实现：

``` text
              Seed
                +
            ChunkType
                ↓
       GenerationProfile
                ↓
       可控的程序化生成
       ↙       ↓       ↘
    Open     Forest    Ruins
      ↓        ↓         ↓
   大空地    成片树林   遗迹石群
```

最终不是追求"随机程度最大"，而是：

> **让随机地图始终落在设计者可接受的规则范围内，并且能够通过地块类型明确控制地图玩法和视觉结构。**
