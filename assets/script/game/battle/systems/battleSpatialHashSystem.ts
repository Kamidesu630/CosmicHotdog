import { _decorator, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 战斗空间哈希频道 */
export enum BattleSpatialHashChannel {
    /** 单位根节点坐标 */
    UNIT = 'unit',
    /** 单位近邻避让专用坐标 */
    UNIT_RVO = 'unitRvo',
    /** 单位受击锚点坐标 */
    UNIT_TARGET = 'unitTarget',
    /** 敌方单位可攻击的非敌方阵营受击锚点 */
    ENEMY_OPPONENT_TARGET = 'enemyOpponentTarget',
    /** 已落地掉落物坐标 */
    DROP = 'drop',
    /** 已生成的近身交互宝箱 */
    TREASURE_BOX = 'treasureBox',
}

/** 空间哈希条目 */
interface BattleSpatialHashEntry {
    /** 唯一编号 */
    id: number;
    /** 业务对象 */
    data: unknown;
    /** 所在列 */
    cellX: number;
    /** 所在行 */
    cellY: number;
}

/**
 * 战斗通用空间哈希系统
 *
 * 用途：
 * - 按频道维护单位、受击锚点、掉落物等世界坐标对象；
 * - 提供统一的注册、更新、移除与矩形粗筛；
 * - 不承担寻路阻塞数据，寻路网格仍由 PathfindingSystems 独立维护。
 */
@ccclass('BattleSpatialHashSystem')
export class BattleSpatialHashSystem extends BaseWindow {
    /** 空间哈希单格边长 */
    public readonly cellSize: number = 320;

    /** 避让邻居索引单格边长 */
    private readonly _rvoCellSize: number = 128;

    /** 各频道条目表 */
    private _entryMapByChannel: Map<BattleSpatialHashChannel, Map<number, BattleSpatialHashEntry>> = new Map();

    /** 各频道空间桶表 */
    private _bucketMapByChannel: Map<BattleSpatialHashChannel, Map<string, Map<number, BattleSpatialHashEntry>>> = new Map();

    public initUI() {
        super.initUI();
        this.addListener();
    }

    /** 初始化空间哈希系统 */
    private addListener() {
    }

    /** 注册空间对象 */
    public register(channel: BattleSpatialHashChannel, id: number, data: unknown, worldPosition: Vec3) {
        const cellSize = this.getCellSize(channel);
        const entryMap = this.getEntryMap(channel);
        if (entryMap.has(id)) {
            throw new Error(`[BattleSpatialHashSystem] 空间对象重复注册: channel=${channel}, id=${id}`);
        }
        const entry: BattleSpatialHashEntry = {
            id: id,
            data: data,
            cellX: Math.floor(worldPosition.x / cellSize),
            cellY: Math.floor(worldPosition.y / cellSize),
        };
        entryMap.set(id, entry);
        this.addEntryToBucket(channel, entry);
    }

    /** 更新空间对象位置，仅跨格时移动桶成员 */
    public updateWorldPosition(channel: BattleSpatialHashChannel, id: number, data: unknown, worldPosition: Vec3) {
        const cellSize = this.getCellSize(channel);
        const entryMap = this.getEntryMap(channel);
        const entry = entryMap.get(id);
        if (entry === undefined) {
            this.register(channel, id, data, worldPosition);
            return;
        }
        const cellX = Math.floor(worldPosition.x / cellSize);
        const cellY = Math.floor(worldPosition.y / cellSize);
        entry.data = data;
        if (entry.cellX === cellX && entry.cellY === cellY) {
            return;
        }
        this.removeEntryFromBucket(channel, entry);
        entry.cellX = cellX;
        entry.cellY = cellY;
        this.addEntryToBucket(channel, entry);
    }

    /** 移除空间对象 */
    public unregister(channel: BattleSpatialHashChannel, id: number) {
        const entryMap = this.getEntryMap(channel);
        const entry = entryMap.get(id);
        if (entry === undefined) {
            return;
        }
        this.removeEntryFromBucket(channel, entry);
        entryMap.delete(id);
    }

    /** 查询指定世界矩形覆盖的频道对象 */
    public queryWorldBounds<T>(
        channel: BattleSpatialHashChannel,
        minX: number,
        minY: number,
        maxX: number,
        maxY: number,
        result: T[],
    ) {
        result.length = 0;
        const cellSize = this.getCellSize(channel);
        const minCellX = Math.floor(minX / cellSize);
        const maxCellX = Math.floor(maxX / cellSize);
        const minCellY = Math.floor(minY / cellSize);
        const maxCellY = Math.floor(maxY / cellSize);
        const bucketMap = this.getBucketMap(channel);
        for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
            for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
                const bucket = bucketMap.get(this.getCellKey(cellX, cellY));
                if (bucket === undefined) {
                    continue;
                }
                for (const entry of bucket.values()) {
                    result.push(entry.data as T);
                }
            }
        }
    }

    /** 清空指定频道 */
    public clearChannel(channel: BattleSpatialHashChannel) {
        this.getEntryMap(channel).clear();
        this.getBucketMap(channel).clear();
    }

    /** 获取频道条目表 */
    private getEntryMap(channel: BattleSpatialHashChannel) {
        let entryMap = this._entryMapByChannel.get(channel);
        if (entryMap === undefined) {
            entryMap = new Map<number, BattleSpatialHashEntry>();
            this._entryMapByChannel.set(channel, entryMap);
        }
        return entryMap;
    }

    /** 获取频道空间桶表 */
    private getBucketMap(channel: BattleSpatialHashChannel) {
        let bucketMap = this._bucketMapByChannel.get(channel);
        if (bucketMap === undefined) {
            bucketMap = new Map<string, Map<number, BattleSpatialHashEntry>>();
            this._bucketMapByChannel.set(channel, bucketMap);
        }
        return bucketMap;
    }

    /** 将条目加入空间桶 */
    private addEntryToBucket(channel: BattleSpatialHashChannel, entry: BattleSpatialHashEntry) {
        const bucketMap = this.getBucketMap(channel);
        const cellKey = this.getCellKey(entry.cellX, entry.cellY);
        let bucket = bucketMap.get(cellKey);
        if (bucket === undefined) {
            bucket = new Map<number, BattleSpatialHashEntry>();
            bucketMap.set(cellKey, bucket);
        }
        bucket.set(entry.id, entry);
    }

    /** 将条目从空间桶移除 */
    private removeEntryFromBucket(channel: BattleSpatialHashChannel, entry: BattleSpatialHashEntry) {
        const bucketMap = this.getBucketMap(channel);
        const cellKey = this.getCellKey(entry.cellX, entry.cellY);
        const bucket = bucketMap.get(cellKey);
        if (bucket === undefined) {
            throw new Error(`[BattleSpatialHashSystem] 空间桶缺失: channel=${channel}, id=${entry.id}, cell=(${entry.cellX}, ${entry.cellY})`);
        }
        bucket.delete(entry.id);
        if (bucket.size === 0) {
            bucketMap.delete(cellKey);
        }
    }

    /** 获取空间桶键 */
    private getCellKey(cellX: number, cellY: number) {
        return `${cellX}:${cellY}`;
    }

    /** 按用途选取空间索引粒度 */
    private getCellSize(channel: BattleSpatialHashChannel) {
        return channel === BattleSpatialHashChannel.UNIT_RVO ? this._rvoCellSize : this.cellSize;
    }

}
