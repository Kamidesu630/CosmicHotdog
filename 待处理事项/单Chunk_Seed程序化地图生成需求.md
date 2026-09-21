# 第一阶段：单 Chunk Seed 随机地图生成

## 1. 目标

在 **Cocos Creator 3.8.x** 项目中实现第一阶段的单 Chunk 程序化地图生成。

当前资源目录已经准备基础地图和装饰 Prefab，例如：

``` text
map_2/
├─ img/
└─ prefab/
   ├─ grass_1
   ├─ grass_2
   ├─ map
   ├─ stone_1
   ├─ stone_2
   ├─ stone_3
   ├─ tree_1
   ├─ tree_2
   └─ ...
```

当前阶段只实现：

**Seed-Based Single Chunk Procedural Generation**

即：

> 输入一个 Seed → 生成一个 2000×2000 Chunk → 随机摆放草、树、石头等内容
> → 相同 Seed 永远得到完全相同的地图。

暂时不要实现九宫格 Chunk Streaming、跨 Chunk 拼接、Flow
Field、寻路等功能。

------------------------------------------------------------------------

## 2. Chunk 尺寸

单个 Chunk 固定尺寸：

``` ts
const CHUNK_WIDTH = 2048;
const CHUNK_HEIGHT = 2048;
```

`map.prefab` 作为整个 Chunk 的基础地面。

生成节点结构：
现阶段地图生成逻辑是游戏加载后，动态加载一个world节点，地图是挂载该节点下的'mapRoot'节点
grass系列的资源，即草地直接放置在map/grass节点下
tree、stone系列资源，放置在world/worldRoot/entityRoot节点下，参与与玩家的层级渲染

------------------------------------------------------------------------

## 3. Seed 随机系统

实现一个独立的 `SeededRandom`。

### 禁止

地图生成逻辑不要直接使用：

``` ts
Math.random()
```

### 使用确定性 PRNG

所有随机行为必须来源于 Seed：

``` ts
const random = new SeededRandom(seed);
```

建议至少提供：

``` ts
random.next();             // 返回 0~1
random.range(min, max);
random.rangeInt(min, max);
random.pick(array);
```

要求：

``` text
Seed = 12345
```

每次生成时，下列内容都必须完全一致：

-   草的位置
-   树的位置
-   石头的位置
-   Prefab 类型选择
-   旋转
-   缩放
-   数量（如果数量本身也参与随机）

例如：

``` ts
generateChunk(12345);
```

无论执行多少次，都必须生成完全相同的 Chunk。

而：

``` ts
generateChunk(54321);
```

应该生成另外一种地图。

再次使用 `12345` 时，应恢复为第一次生成的相同地图。

------------------------------------------------------------------------

## 4. 使用派生 Seed，避免随机序列互相影响

不要让所有地图元素完全共用一个连续随机序列，例如不推荐长期使用：

``` ts
const rng = new SeededRandom(seed);

generateGrass(rng);
generateTrees(rng);
generateStones(rng);
```

因为以后如果在中间增加：

``` ts
generateFlowers(rng);
```

它会消耗随机数，从而导致后续树木和石头的位置全部发生变化。

建议从第一版开始使用 **派生 Seed**：

``` text
Chunk Seed = 12345

        ↓

Grass Seed = hash(12345, "grass")
Tree Seed  = hash(12345, "tree")
Stone Seed = hash(12345, "stone")
```

示例：

``` ts
generateGrass(
    new SeededRandom(hash(seed, "grass"))
);

generateTrees(
    new SeededRandom(hash(seed, "tree"))
);

generateStones(
    new SeededRandom(hash(seed, "stone"))
);
```

这样以后增加：

``` ts
generateFlowers(
    new SeededRandom(hash(seed, "flower"))
);
```

不会改变原来的草、树和石头。

未来扩展到多 Chunk 世界后，可以自然升级为：

``` text
WorldSeed
   +
ChunkX
   +
ChunkY
   ↓
ChunkSeed
```

然后：

``` ts
const chunkSeed = hash(worldSeed, chunkX, chunkY);

const treeSeed  = hash(chunkSeed, "tree");
const grassSeed = hash(chunkSeed, "grass");
const stoneSeed = hash(chunkSeed, "stone");
```

这样从单 Chunk 扩展到九宫格乃至更大的地图时，不需要推翻 Seed 系统。

------------------------------------------------------------------------

## 5. 第一版生成规则

第一版暂时不要做复杂 PCG 算法。

先使用简单随机散布验证：

1.  Seed 系统是否正确；
2.  Prefab 是否能正常生成；
3.  同 Seed 是否能够复现完全相同地图。

例如：

``` ts
grassCount = 40;
treeCount = 20;
stoneCount = 15;
```

随机位置：

``` ts
x = random.range(-1000, 1000);
y = random.range(-1000, 1000);
```

需要预留地图边缘安全距离，例如：

``` ts
const MAP_PADDING = 100;
```

那么实际生成范围为：

``` text
X = -900 ~ 900
Y = -900 ~ 900
```

随机选择具体 Prefab：

``` ts
treePrefabs = [
    tree_1,
    tree_2
];

stonePrefabs = [
    stone_1,
    stone_2,
    stone_3
];

grassPrefabs = [
    grass_1,
    grass_2
];
```

例如：

``` ts
random.pick(treePrefabs);
```

------------------------------------------------------------------------

## 6. 随机变化

为了减少重复感，可以让装饰物具有轻微随机变化：

-   Prefab 类型
-   Position
-   Rotation
-   Scale

例如：

``` ts
const rotation = random.range(0, 360);
const scale = random.range(0.9, 1.1);
```

但需要注意：

如果树木、石头等美术资源不适合任意角度旋转，则随机旋转必须可以通过配置关闭。

------------------------------------------------------------------------

## 7. 配置与生成逻辑分离

不要把数量、Prefab、缩放范围等全部硬编码在生成函数中。

建议定义：

``` ts
interface SpawnRule {
    prefabs: Prefab[];

    count: number;

    minScale: number;
    maxScale: number;

    randomRotation: boolean;

    padding: number;
}
```

让：

``` text
Grass
Tree
Stone
```

分别拥有自己的 `SpawnRule`。

后续可以继续扩展：

``` ts
interface SpawnRule {
    prefabs: Prefab[];

    minCount: number;
    maxCount: number;

    minScale: number;
    maxScale: number;

    randomRotation: boolean;

    padding: number;

    minDistance?: number;
    spawnWeight?: number;
}
```

当前阶段无需一次性实现全部字段，但架构应方便后续扩展。

------------------------------------------------------------------------

## 8. ChunkGenerator

实现独立：

``` text
ChunkGenerator.ts
```

职责：

``` text
Seed
 ↓
计算派生 Seed
 ↓
SeededRandom
 ↓
生成基础地面
 ↓
生成草
 ↓
生成树
 ↓
生成石头
```

提供测试接口：

``` ts
generate(seed: number): void;
clear(): void;
```

这样可以直接在编辑器中修改 Seed：

``` text
12345
```

运行后观察地图。

修改为：

``` text
54321
```

应该得到另一张地图。

再次修改为：

``` text
12345
```

必须恢复第一次生成的地图。

------------------------------------------------------------------------

## 9. 当前阶段暂时不要实现

当前不要实现：

-   九宫格 Chunk
-   ChunkManager
-   Chunk 动态加载/卸载
-   无限世界
-   Chunk 边缘连接
-   Edge / Socket
-   Flow Field
-   A\*
-   怪物寻路
-   地图存档
-   Noise 地形
-   WFC
-   复杂道路
-   连通性检测

当前阶段唯一目标：

> **验证「一个 Seed → 一个固定的 2000×2000 随机 Chunk」这一基础机制。**

优先保持代码简单、独立、容易调试，并为后续扩展预留接口。

------------------------------------------------------------------------

## 10. 后续阶段规划

第一阶段完成后，再逐步实现：

### Phase 2：自然地图生成

解决简单均匀随机散布看起来像"撒芝麻"的问题。

目标包括：

-   树木形成树林
-   石头形成自然石堆
-   草丛形成局部聚集
-   黄土地形成自然斑块
-   保留大片战斗空地

可以考虑：

-   区域权重
-   Cluster 聚类
-   Poisson Disk Sampling
-   Noise
-   大模块锚点 + 小装饰散布

### Phase 3：Chunk 边缘规则

实现 Chunk Edge / Socket，保证相邻 Chunk 可以自然拼接。

### Phase 4：多 Chunk 拼接

依次测试：

``` text
1×2
2×2
3×3
```

### Phase 5：Chunk Streaming

玩家跨越 Chunk 后：

-   保留仍然需要的 Chunk
-   回收离开的 Chunk
-   创建新进入范围的 Chunk

### Phase 6：局部寻路

最终接入 Local Flow Field Pathfinding。

Flow Field 与 Chunk 系统保持解耦，由地图系统统一提供：

``` ts
isWalkable(worldX: number, worldY: number): boolean;
```

------------------------------------------------------------------------

## 11. 给 AI / Codex 的执行要求

请先分析现有项目结构和 `map_2/prefab` 中现有资源，再设计具体代码。

当前只实现 **Phase 1**。

不要为了未来功能提前创建大量暂时用不到的 Manager。

重点保证：

1.  Seed 确定性；
2.  相同 Seed 100% 可复现；
3.  不使用 `Math.random()`；
4.  不同资源类型使用派生 Seed，避免互相影响；
5.  地图生成逻辑与 Prefab 配置尽量解耦；
6.  代码方便未来扩展到 `WorldSeed + ChunkX + ChunkY`；
7.  当前先把单个 `2048x2048 Chunk` 跑通。
