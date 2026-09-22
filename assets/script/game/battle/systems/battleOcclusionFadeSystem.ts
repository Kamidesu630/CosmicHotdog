import { _decorator, Color, Node, Sprite, UITransform, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { ChunkOcclusionFadeRegistry } from './mapGeneration/chunkStreamingWorld';

const { ccclass } = _decorator;

/** 遮挡物空间哈希网格 */
interface OccluderGridCell {
    /** 网格横坐标 */
    cellX: number;
    /** 网格纵坐标 */
    cellY: number;
    /** 网格内遮挡物列表 */
    recordList: OccluderRecord[];
}

/** 单个遮挡物的运行记录 */
interface OccluderRecord {
    /** 遮挡物根节点 */
    node: Node;
    /** 遮挡物图片精灵 */
    sprite: Sprite;
    /** 正常显示颜色 */
    normalColor: Color;
    /** 半透明显示颜色 */
    fadedColor: Color;
    /** 图片世界包围盒左边界 */
    left: number;
    /** 图片世界包围盒右边界 */
    right: number;
    /** 图片世界包围盒下边界 */
    bottom: number;
    /** 图片世界包围盒上边界 */
    top: number;
    /** 遮挡物根节点世界纵坐标 */
    worldY: number;
    /** 当前是否处于半透明状态 */
    faded: boolean;
    /** 顺序列表下标 */
    listIndex: number;
    /** 当前占用的空间哈希网格列表 */
    gridCellList: OccluderGridCell[];
    /** 最近一次进入候选列表的查询代次 */
    queryGeneration: number;
    /** 最近一次确认遮挡角色的查询代次 */
    occlusionGeneration: number;
}

/** 角色遮挡物半透明系统 */
@ccclass('BattleOcclusionFadeSystem')
export class BattleOcclusionFadeSystem extends BaseWindow implements ChunkOcclusionFadeRegistry {
    /** 检测帧间隔 */
    private readonly _checkIntervalFrame: number = 4;
    /** 空间哈希单格边长 */
    private readonly _spatialHashCellSize: number = 256;
    /** 角色检测区域左偏移 */
    private readonly _areaLeft: number = -30;
    /** 角色检测区域右偏移 */
    private readonly _areaRight: number = 30;
    /** 角色检测区域下偏移 */
    private readonly _areaBottom: number = 0;
    /** 角色检测区域上偏移 */
    private readonly _areaTop: number = 110;
    /** 当前检测帧编号 */
    private _frameIndex: number = 0;
    /** 角色世界坐标缓存 */
    private readonly _heroWorldPosition: Vec3 = new Vec3();
    /** 上次检测时的角色世界坐标 */
    private readonly _lastHeroWorldPosition: Vec3 = new Vec3();
    /** 遮挡物世界坐标缓存 */
    private readonly _occluderWorldPosition: Vec3 = new Vec3();
    /** 遮挡物记录映射 */
    private readonly _recordMap: Map<Node, OccluderRecord> = new Map<Node, OccluderRecord>();
    /** 遮挡物顺序列表 */
    private readonly _recordList: OccluderRecord[] = [];
    /** 按横纵坐标组织的遮挡物空间哈希 */
    private readonly _spatialHashColumnMap: Map<number, Map<number, OccluderGridCell>> = new Map<number, Map<number, OccluderGridCell>>();
    /** 当前查询候选遮挡物复用列表 */
    private readonly _queryRecordList: OccluderRecord[] = [];
    /** 当前处于半透明状态的遮挡物集合 */
    private readonly _fadedRecordSet: Set<OccluderRecord> = new Set<OccluderRecord>();
    /** 当前空间查询代次 */
    private _queryGeneration: number = 0;

    public initUI() {
        super.initUI();
        this.addListener();
    }

    /** 初始化检测状态 */
    private addListener() {
        this._frameIndex = 0;
        this._queryGeneration = 0;
        app.combatData.heroData.node.getWorldPosition(this._lastHeroWorldPosition);
    }

    protected update() {
        this._frameIndex += 1;
        if (this._frameIndex % this._checkIntervalFrame !== 0) {
            return;
        }
        this.refreshOcclusionState();
    }

    /** 注册不会移动的程序化遮挡物 */
    public registerOccluder(node: Node) {
        if (this._recordMap.has(node)) {
            throw new Error(`[BattleOcclusionFadeSystem] 遮挡物重复注册: node=${node.name}`);
        }
        /** 遮挡物图片节点 */
        const imageNode = node.getChildByName('img');
        /** 遮挡物图片精灵 */
        const sprite = imageNode.getComponent(Sprite);
        /** 遮挡物图片变换组件 */
        const transform = imageNode.getComponent(UITransform);
        /** 图片世界包围盒 */
        const bounds = transform.getBoundingBoxToWorld();
        /** 正常显示颜色 */
        const normalColor = sprite.color.clone();
        /** 半透明显示颜色 */
        const fadedColor = new Color(normalColor.r, normalColor.g, normalColor.b, Math.floor(normalColor.a * 0.3));
        node.getWorldPosition(this._occluderWorldPosition);
        /** 新增遮挡物记录 */
        const record: OccluderRecord = {
            node: node,
            sprite: sprite,
            normalColor: normalColor,
            fadedColor: fadedColor,
            left: bounds.xMin,
            right: bounds.xMax,
            bottom: bounds.yMin,
            top: bounds.yMax,
            worldY: this._occluderWorldPosition.y,
            faded: false,
            listIndex: this._recordList.length,
            gridCellList: [],
            queryGeneration: 0,
            occlusionGeneration: 0,
        };
        this.insertRecordIntoSpatialHash(record);
        app.combatData.heroData.node.getWorldPosition(this._heroWorldPosition);
        record.faded = this.isOccludingHero(record);
        sprite.color = record.faded ? fadedColor : normalColor;
        if (record.faded) {
            this._fadedRecordSet.add(record);
        }
        this._recordMap.set(node, record);
        this._recordList.push(record);
    }

    /** 注销遮挡物并恢复对象池节点颜色 */
    public unregisterOccluder(node: Node) {
        const record = this._recordMap.get(node);
        if (record === undefined) {
            throw new Error(`[BattleOcclusionFadeSystem] 注销未注册的遮挡物: node=${node.name}`);
        }
        record.sprite.color = record.normalColor;
        this.removeRecordFromSpatialHash(record);
        this._fadedRecordSet.delete(record);
        /** 列表末尾记录 */
        const lastRecord = this._recordList[this._recordList.length - 1];
        this._recordList[record.listIndex] = lastRecord;
        lastRecord.listIndex = record.listIndex;
        this._recordList.pop();
        this._recordMap.delete(node);
    }

    /** 刷新全部遮挡物透明状态 */
    private refreshOcclusionState() {
        app.combatData.heroData.node.getWorldPosition(this._heroWorldPosition);
        if (this._heroWorldPosition.x === this._lastHeroWorldPosition.x
            && this._heroWorldPosition.y === this._lastHeroWorldPosition.y) {
            return;
        }
        this._lastHeroWorldPosition.set(this._heroWorldPosition);
        /** 当前位置附近的候选遮挡物列表 */
        const candidateList = this.collectCandidateList();
        for (let index = 0; index < candidateList.length; index++) {
            /** 当前遮挡物记录 */
            const record = candidateList[index];
            /** 当前遮挡物是否位于角色前方并与检测区域相交 */
            const faded = this.isOccludingHero(record);
            if (!faded) {
                continue;
            }
            record.occlusionGeneration = this._queryGeneration;
            if (record.faded) {
                continue;
            }
            record.faded = true;
            record.sprite.color = record.fadedColor;
            this._fadedRecordSet.add(record);
        }
        for (const record of this._fadedRecordSet) {
            if (record.occlusionGeneration === this._queryGeneration) {
                continue;
            }
            record.faded = false;
            record.sprite.color = record.normalColor;
            this._fadedRecordSet.delete(record);
        }
    }

    /** 将遮挡物加入其世界包围盒覆盖的全部空间网格 */
    private insertRecordIntoSpatialHash(record: OccluderRecord) {
        /** 最小网格横坐标 */
        const minCellX = Math.floor(record.left / this._spatialHashCellSize);
        /** 最大网格横坐标 */
        const maxCellX = Math.floor(record.right / this._spatialHashCellSize);
        /** 最小网格纵坐标 */
        const minCellY = Math.floor(record.bottom / this._spatialHashCellSize);
        /** 最大网格纵坐标 */
        const maxCellY = Math.floor(record.top / this._spatialHashCellSize);
        for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
            let rowMap = this._spatialHashColumnMap.get(cellX);
            if (rowMap === undefined) {
                rowMap = new Map<number, OccluderGridCell>();
                this._spatialHashColumnMap.set(cellX, rowMap);
            }
            for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
                let gridCell = rowMap.get(cellY);
                if (gridCell === undefined) {
                    gridCell = { cellX: cellX, cellY: cellY, recordList: [] };
                    rowMap.set(cellY, gridCell);
                }
                gridCell.recordList.push(record);
                record.gridCellList.push(gridCell);
            }
        }
    }

    /** 将遮挡物从其占用的全部空间网格移除 */
    private removeRecordFromSpatialHash(record: OccluderRecord) {
        for (let cellIndex = 0; cellIndex < record.gridCellList.length; cellIndex++) {
            /** 当前占用网格 */
            const gridCell = record.gridCellList[cellIndex];
            /** 遮挡物在网格列表中的下标 */
            const recordIndex = gridCell.recordList.indexOf(record);
            if (recordIndex < 0) {
                throw new Error(`[BattleOcclusionFadeSystem] 空间网格缺少待移除遮挡物: node=${record.node.name}`);
            }
            /** 网格列表末尾记录 */
            const lastRecord = gridCell.recordList[gridCell.recordList.length - 1];
            gridCell.recordList[recordIndex] = lastRecord;
            gridCell.recordList.pop();
            if (gridCell.recordList.length > 0) {
                continue;
            }
            const rowMap = this._spatialHashColumnMap.get(gridCell.cellX);
            if (rowMap === undefined) {
                throw new Error(`[BattleOcclusionFadeSystem] 空间哈希缺少待移除列: cellX=${gridCell.cellX}`);
            }
            rowMap.delete(gridCell.cellY);
            if (rowMap.size === 0) {
                this._spatialHashColumnMap.delete(gridCell.cellX);
            }
        }
        record.gridCellList.length = 0;
    }

    /** 收集角色检测区域覆盖网格内的去重候选遮挡物 */
    private collectCandidateList() {
        this._queryGeneration += 1;
        this._queryRecordList.length = 0;
        /** 检测区域最小网格横坐标 */
        const minCellX = Math.floor((this._heroWorldPosition.x + this._areaLeft) / this._spatialHashCellSize);
        /** 检测区域最大网格横坐标 */
        const maxCellX = Math.floor((this._heroWorldPosition.x + this._areaRight) / this._spatialHashCellSize);
        /** 检测区域最小网格纵坐标 */
        const minCellY = Math.floor((this._heroWorldPosition.y + this._areaBottom) / this._spatialHashCellSize);
        /** 检测区域最大网格纵坐标 */
        const maxCellY = Math.floor((this._heroWorldPosition.y + this._areaTop) / this._spatialHashCellSize);
        for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
            const rowMap = this._spatialHashColumnMap.get(cellX);
            if (rowMap === undefined) {
                continue;
            }
            for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
                const gridCell = rowMap.get(cellY);
                if (gridCell === undefined) {
                    continue;
                }
                for (let recordIndex = 0; recordIndex < gridCell.recordList.length; recordIndex++) {
                    /** 当前网格内遮挡物 */
                    const record = gridCell.recordList[recordIndex];
                    if (record.queryGeneration === this._queryGeneration) {
                        continue;
                    }
                    record.queryGeneration = this._queryGeneration;
                    this._queryRecordList.push(record);
                }
            }
        }
        return this._queryRecordList;
    }

    /** 判断指定遮挡物是否遮挡当前角色区域 */
    private isOccludingHero(record: OccluderRecord) {
        /** 检测区域左边界 */
        const areaLeft = this._heroWorldPosition.x + this._areaLeft;
        /** 检测区域右边界 */
        const areaRight = this._heroWorldPosition.x + this._areaRight;
        /** 检测区域下边界 */
        const areaBottom = this._heroWorldPosition.y + this._areaBottom;
        /** 检测区域上边界 */
        const areaTop = this._heroWorldPosition.y + this._areaTop;
        return record.worldY <= this._heroWorldPosition.y
            && record.left <= areaRight
            && record.right >= areaLeft
            && record.bottom <= areaTop
            && record.top >= areaBottom;
    }
}
