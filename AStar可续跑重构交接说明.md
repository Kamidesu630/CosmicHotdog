# A* 可续跑节点预算重构交接说明

## 强制规范

严格遵守根目录 `RULES.md`：UTF-8、中文注释、性能优先；业务数值不加 `@property`；禁止 `?.`、静默吞错和无意义兜底判空。修改后执行 `git diff --check` 与相关 TypeScript 检查。

## 目标

将当前同步完整 A* 改为可续跑搜索：每帧最多扩展固定数量节点，建议初始预算为 `300`。目标是消除复杂隘口和远距离追击时单帧完整 A* 造成的掉帧、持续升频和发热。

不要采用以下替代方案：

- 每四帧才运行一次完整 A*：只是降频，不能限制单帧峰值。
- 搜索超过固定节点数后直接返回无路：会让复杂隘口误判不可达。

## 当前调用链与根因

关键文件：

- `assets/script/game/battle/systems/pathfindingSystems/pathfindingAStar.ts`
- `assets/script/game/battle/systems/pathfindingSystems/pathfindingSystems.ts`
- `assets/script/game/entity/unit/unitMove.ts`
- `assets/script/game/battle/systems/pathfindingSystems/pathfindingBlockMap.ts`
- `assets/script/game/battle/systems/pathfindingSystems/pathfindingClusterGraph.ts`

当前流程：

1. `PathfindingSystems` 的 `_unitPathfindingQueue` 保存等待单位。
2. `processFrameTask()` 取出一个单位并调用 `UnitMove.executeQueuedPathfinding()`。
3. 单位再次进行 LOS 检查；不可直达时同步调用 `queryPathByWorldWithRadius()`。
4. `PathfindingAStar.queryPathByWorldWithRadius()` 会在一次调用内完整清空 OpenList，直到找到路径或确认无路。

现有实现已包含 TypedArray、二叉堆、16×16 区块走廊、共享路径缓存和同单位去重。但队列非空时，单一寻路系统任务仍会每帧执行一次完整 A*。复杂地形中，节点扩展会叠加 8 邻居检查、带半径的圆形格碰撞检查，以及走廊失败后的整图回退搜索，因此持续占用主线程。

## 改造设计

### 1. PathfindingAStar：持久化搜索状态

新增内部状态，例如：

```ts
interface PathfindingSearchRuntime {
    startIndex: number;
    endIndex: number;
    endGridX: number;
    endGridY: number;
    radius: number;
    allowedClusterMask: Uint8Array | null;
    isFallbackSearch: boolean;
}
```

新增 API：

```ts
beginPathSearchByWorldWithRadius(startWorldPos, endWorldPos, radius): WorldPathResult | null;
stepActivePathSearch(maxExpandCount): WorldPathResult | null;
cancelActivePathSearch(): void;
get isPathSearchActive(): boolean;
```

约定：返回 `null` 代表搜索尚未完成；返回结果代表成功、失败或起终点非法。

`begin...` 负责：最近可走格检查、同格处理、区块路径和走廊 Mask 构建、初始化 searchId / G 值 / parent / state / OpenList，但不能完整跑完搜索。

`step...` 每帧最多 pop 并扩展 `maxExpandCount` 个节点：

- 命中终点：构建路径、清空 active 状态、返回成功。
- 走廊 OpenList 耗尽：重新初始化一次搜索，切到 `allowedClusterMask = null` 的整图回退阶段。
- 整图 OpenList 耗尽：返回无路结果。
- 不能在 step 内无限循环。

当前 TypedArray 和 OpenList 可继续复用，但同一时刻只能有一个进行中的 A*。

### 2. PathfindingSystems：管理进行中任务

新增字段：

```ts
private readonly _pathfindingExpandCountPerFrame: number = 300;
private _activePathfindingUnitMove: UnitMove = null;
```

`processFrameTask()`：

1. 有 active 单位时，调用 `_aStar.stepActivePathSearch(300)`；未完成则结束本帧。
2. 完成时，将结果交给单位并清理 active；成功结果需要写入既有共享路径缓存。
3. 无 active 单位时，从队列取一只单位，启动单位寻路；命中 LOS 或共享缓存时直接返回，不启动 A*。

共享缓存仍由 `PathfindingSystems` 管理。启动 A* 前，半径大于零时先沿用现有 `buildSharedPathCacheKey`、`getSharedPathCacheEntry` 与 `tryBuildSharedPathResult`。

`cancelUnitPathfinding(unitMove)` 除了移除等待队列，也必须在该单位为 active 时：

```ts
this._aStar.cancelActivePathSearch();
this._activePathfindingUnitMove = null;
```

`onDestroy()` 同样取消 active 搜索。

### 3. UnitMove：异步应用路径结果

将当前 `executeQueuedPathfinding()` 拆为：

```ts
beginQueuedPathfinding(): void;
completeQueuedPathfinding(result: WorldPathResult): void;
```

启动阶段：

- 保留有效性检查、当前世界坐标读取和 LOS 优先直追。
- LOS 可达时沿用现有直追写法。
- 不可达时调用 `PathfindingSystems` 的启动接口。
- 返回 `null` 代表 A* 正在续跑；不要重复入队。
- 返回即时结果（共享缓存、非法起终点、同步失败）时直接调用完成方法。

完成阶段复用原有同步查询后的逻辑：成功则写入 `worldPath`、设置下一个路径点并移动；失败则停止并清空路径。

建议加入递增请求版本号：每次 `moveTo()` 递增，启动任务带上版本；完成时版本不一致直接丢弃，防止玩家移动后旧路径覆盖新直追目标。

## 重要限制

- 不要同时运行多个 A*，否则共享 TypedArray / OpenList 会被覆盖。
- 保留现有 LOS 优先和共享路径缓存。
- 走廊失败必须进入整图续跑，而不是直接失败。
- 当前动态阻塞 API 没有外部调用，不要为本次改造额外引入动态阻塞更新。
- 若保留旧同步查询 API，仅供非战斗调试使用；不能与 active 搜索同时复用内部搜索缓存。

## 验证清单

1. 开阔区域怪物直追，不启动 A*。
2. 两侧隔着隘口时，多怪最终均可找到路径。
3. 高密度怪物同时被阻挡时，每帧只扩展固定数量节点，无完整 A* 单帧尖峰。
4. 搜索中目标重新直线可达、目标移动、单位死亡/回收、战斗退出时，旧搜索可取消且结果不会覆盖新状态。
5. 暂停时寻路分帧任务不继续推进。
6. 执行 `git diff --check`、`npx tsc -p tsconfig.json --noEmit`；若项目存在既有 Cocos 声明兼容问题，至少确认修改文件无诊断。
