import { _decorator, Color, Node, Sprite, UITransform, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { ChunkOcclusionFadeRegistry } from './mapGeneration/chunkStreamingWorld';

const { ccclass } = _decorator;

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
}

/** 角色遮挡物半透明系统 */
@ccclass('BattleOcclusionFadeSystem')
export class BattleOcclusionFadeSystem extends BaseWindow implements ChunkOcclusionFadeRegistry {
    /** 检测帧间隔 */
    private readonly _checkIntervalFrame: number = 4;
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

    public initUI() {
        super.initUI();
        this.addListener();
    }

    /** 初始化检测状态 */
    private addListener() {
        this._frameIndex = 0;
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
        };
        app.combatData.heroData.node.getWorldPosition(this._heroWorldPosition);
        record.faded = this.isOccludingHero(record);
        sprite.color = record.faded ? fadedColor : normalColor;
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
        for (let index = 0; index < this._recordList.length; index++) {
            /** 当前遮挡物记录 */
            const record = this._recordList[index];
            /** 当前遮挡物是否位于角色前方并与检测区域相交 */
            const faded = this.isOccludingHero(record);
            if (record.faded === faded) {
                continue;
            }
            record.faded = faded;
            record.sprite.color = faded ? record.fadedColor : record.normalColor;
        }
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
