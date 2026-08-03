import { _decorator, Camera, Layers, Node, Sprite, tween, Tween, UITransform, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { DROP_ITEM_HUD_POOL_KEY, DropItem } from '../common/dropItem';

const { ccclass } = _decorator;

/** 场上可拾取掉落物全局上限 */
const MAX_ACTIVE_DROP_COUNT = 100;

/** 生命回复掉落物固定拾取半径 */
const HEAL_DROP_PICKUP_RADIUS = 50;

/** 掉落物空间哈希单格边长 */
const DROP_SPATIAL_CELL_SIZE = 200;

/**
 * 掉落运行时缓存
 * 用途
 * - 表示一个已经进入掉落注册系统管理的单个地面掉落物；
 * - 供拾取检测、回收、动画回调等链路复用。
 */
export interface DropRuntime {
    /** 掉落唯一编号 */
    dropId: number;
    /** 物品编号 */
    itemId: number;
    /** 物品数量 */
    count: number;
    /** 经验拾取倍率 */
    experienceMultiplier: number;
    /** 自动回收时长，0 表示永不自动回收 */
    autoRecycleDelaySec: number;
    /** 是否计入全局活跃掉落物上限 */
    countsTowardGlobalActiveLimit: boolean;
    /** 掉落节点 */
    node: Node;
    /** 掉落脚本 */
    dropItem: DropItem;
    /** 落地后的世界坐标缓存 */
    worldPosition: Vec3;
    /** 是否正在被拾取 */
    isPicking: boolean;
    /** 已存在时间 */
    elapsedLifetime: number;
    /** 掉落物空间哈希所在列 */
    spatialCellX: number;
    /** 掉落物空间哈希所在行 */
    spatialCellY: number;
}

@ccclass('DropRegistrySystem')
export class DropRegistrySystem extends BaseWindow {
    /** 自增掉落编号 */
    private _nextDropId: number = 1;

    /** 全量掉落表 */
    private _dropMap: Map<number, DropRuntime> = new Map();

    /** 节点 uuid 到掉落编号映射 */
    private _nodeDropIdMap: Map<string, number> = new Map();

    /** 当前计入全局活跃上限的掉落数量 */
    private _activeLimitDropCount: number = 0;

    /** 掉落物空间哈希桶 */
    private _dropSpatialBucketMap: Map<string, Map<number, DropRuntime>> = new Map();

    /** 需要自动回收计时的掉落物集合 */
    private _autoRecycleDropSet: Set<DropRuntime> = new Set();

    /** 玩家世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();

    /** 超时待回收掉落缓存 */
    private _expiredDropList: DropRuntime[] = [];

    /** HUD 代理拾取起点本地坐标缓存 */
    private _hudPickupStartLocalPosition: Vec3 = new Vec3();

    /** HUD 代理拾取终点本地坐标缓存 */
    private _hudPickupEndLocalPosition: Vec3 = new Vec3();

    /** HUD 代理拾取终点世界坐标缓存 */
    private _hudPickupEndWorldPosition: Vec3 = new Vec3();

    /** HUD 代理父节点尺寸组件缓存 */
    private _hudEffectParentTransform: UITransform = null;

    /** HUD 代理拾取缩放起点缓存 */
    private _hudPickupStartScale: Vec3 = new Vec3(1, 1, 1);

    /** HUD 代理拾取缩放终点缓存 */
    private _hudPickupEndScale: Vec3 = new Vec3(0.45, 0.45, 1);

    /** 主相机缓存 */
    private _mainCamera: Camera = null;

    public initUI(data?: any): void {
        super.initUI(data);
    }

    update(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (this._dropMap.size <= 0) {
            return;
        }

        this.recycleExpiredDrops(dt);
    }

    /**
     * 注册一个可拾取掉落物
     * @param node 掉落物节点，通常是挂了 DropItem 的地面物体
     * @param itemId 物品编号，对应 itemData 表主键
     * @param count 物品数量，表示这一个掉落节点拾取后发放几次该物品
     * @param dropItem 掉落表现脚本，用于绑定 dropId 和回收动画
     * @returns DropRuntime 掉落运行时结构
     * - `dropId`：掉落唯一编号
     * - `itemId`：物品编号
     * - `count`：物品数量
     * - `worldPosition`：当前掉落物落地后的世界坐标缓存
     * - `isPicking`：是否已经进入拾取流程
     */
    public registerDrop(
        node: Node,
        itemId: number,
        count: number,
        dropItem: DropItem,
    ) {
        const nodeUuid = node.uuid;
        const oldDropId = this._nodeDropIdMap.get(nodeUuid);
        if (oldDropId !== undefined) {
            this.unregisterDrop(oldDropId);
        }

        const dropId = this._nextDropId;
        this._nextDropId += 1;

        /** 掉落世界坐标缓存 */
        const worldPosition = node.getWorldPosition(new Vec3());
        /** 掉落运行时缓存 */
        const runtime: DropRuntime = {
            dropId: dropId,
            itemId: itemId,
            count: count,
            experienceMultiplier: dropItem.experienceMultiplier,
            autoRecycleDelaySec: dropItem.autoRecycleDelaySec,
            countsTowardGlobalActiveLimit: dropItem.countsTowardGlobalActiveLimit,
            node: node,
            dropItem: dropItem,
            worldPosition: worldPosition,
            isPicking: false,
            elapsedLifetime: 0,
            spatialCellX: Math.floor(worldPosition.x / DROP_SPATIAL_CELL_SIZE),
            spatialCellY: Math.floor(worldPosition.y / DROP_SPATIAL_CELL_SIZE),
        };

        this._dropMap.set(dropId, runtime);
        this._nodeDropIdMap.set(nodeUuid, dropId);
        this.addDropToSpatialBucket(runtime);
        if (runtime.countsTowardGlobalActiveLimit) {
            this._activeLimitDropCount += 1;
        }
        if (runtime.autoRecycleDelaySec > 0) {
            this._autoRecycleDropSet.add(runtime);
        }
        dropItem.bindDropId(dropId);
        this.recycleExcessDrops();
        this.tryPickupNearbyByHero();
        return runtime;
    }

    /**
     * 注销一个掉落物
     * @param dropId 掉落唯一编号，对应 DropRuntime.dropId
     */
    public unregisterDrop(dropId: number) {
        const runtime = this._dropMap.get(dropId);
        if (runtime === undefined) {
            return;
        }

        this._dropMap.delete(dropId);
        this._nodeDropIdMap.delete(runtime.node.uuid);
        this.removeDropFromSpatialBucket(runtime);
        this._autoRecycleDropSet.delete(runtime);
        if (runtime.countsTowardGlobalActiveLimit) {
            this._activeLimitDropCount -= 1;
        }
    }

    /**
     * 按节点注销掉落物
     * @param node 掉落物节点
     */
    public unregisterDropByNode(node: Node) {
        const dropId = this._nodeDropIdMap.get(node.uuid);
        if (dropId === undefined) {
            return;
        }

        this.unregisterDrop(dropId);
    }

    /**
     * 获取当前掉落总数
     * @returns number 当前已经注册、可参与拾取检测的掉落物数量
     */
    public get dropCount() {
        return this._dropMap.size;
    }

    /** 获取当前全部已落地掉落物运行时数据 */
    public getAllDrops() {
        return Array.from(this._dropMap.values());
    }

    /**
     * 玩家移动后主动尝试拾取附近掉落
     * @param heroNode 玩家节点；不传时默认读取 `app.combatData.heroData.node`
     * @param heroWorldPosition 玩家世界坐标缓存；不传时会从单位注册系统实时读取
     */
    public tryPickupNearbyByHero(heroNode?: Node, heroWorldPosition?: Vec3) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        let targetHeroNode = heroNode;
        if (!targetHeroNode) {
            targetHeroNode = app.combatData.heroData.node;
        }
        if (!targetHeroNode) {
            return;
        }

        if (heroWorldPosition) {
            this._heroWorldPosition.set(heroWorldPosition);
        } else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetHeroNode, this._heroWorldPosition);
        }
        /** 玩家当前拾取半径 */
        const heroPickupRadius = app.combatData.heroData.stats.pickupRadius;

        const maxPickupRadius = Math.max(heroPickupRadius, HEAL_DROP_PICKUP_RADIUS);
        const minCellX = Math.floor((this._heroWorldPosition.x - maxPickupRadius) / DROP_SPATIAL_CELL_SIZE);
        const maxCellX = Math.floor((this._heroWorldPosition.x + maxPickupRadius) / DROP_SPATIAL_CELL_SIZE);
        const minCellY = Math.floor((this._heroWorldPosition.y - maxPickupRadius) / DROP_SPATIAL_CELL_SIZE);
        const maxCellY = Math.floor((this._heroWorldPosition.y + maxPickupRadius) / DROP_SPATIAL_CELL_SIZE);

        for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
            for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
                const bucket = this._dropSpatialBucketMap.get(this.getDropSpatialCellKey(cellX, cellY));
                if (bucket === undefined) {
                    continue;
                }
                for (const runtime of bucket.values()) {
                    if (runtime.isPicking) {
                        continue;
                    }

                    /** 当前掉落物的拾取半径，生命回复掉落物使用固定范围 */
                    const pickupRadius = runtime.dropItem.isSpecialHealDrop
                        ? HEAL_DROP_PICKUP_RADIUS
                        : heroPickupRadius;
                    const distance = Vec3.distance(this._heroWorldPosition, runtime.worldPosition);
                    if (distance > pickupRadius) {
                        continue;
                    }
                    this.pickupDrop(runtime, targetHeroNode);
                }
            }
        }
    }

    /** 清空整局掉落缓存 */
    public clearAllDrops() {
        this._dropMap.clear();
        this._nodeDropIdMap.clear();
        this._activeLimitDropCount = 0;
        this._dropSpatialBucketMap.clear();
        this._autoRecycleDropSet.clear();
        this._expiredDropList.length = 0;
    }

    protected onDestroy() {
        this.clearAllDrops();
    }

    /** 执行一次掉落拾取 */
    private pickupDrop(runtime: DropRuntime, heroNode: Node) {
        runtime.isPicking = true;
        this.unregisterDrop(runtime.dropId);
        /** 当前拾取物品配置 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(runtime.itemId);
        app.notification.emit(AppEventType.HERO_PICKUP_ITEM_EVENT, runtime.itemId, runtime.count);
        /** 任务拾取分类键，普通与大经验共用经验灵魂进度 */
        const taskPickupKey = itemRuntime.itemType === 'exp' ? 'exp' : itemRuntime.key;
        app.taskSystem.recordTaskProgressByAdd('pickupItem', taskPickupKey, runtime.count);
        if (this.isExpDrop(runtime.itemId)) {
            void this.playExpHudPickupAndApply(runtime, heroNode);
            return;
        }
        if (runtime.dropItem.isSpecialHealDrop) {
            for (let i = 0; i < runtime.count; i++) {
                app.combatData.battleItemSystem.applyItemById(runtime.itemId, heroNode, runtime.experienceMultiplier);
            }
            runtime.dropItem.playSpecialHealPickupAnimation(() => {
                runtime.dropItem.recycleSelf();
            });
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(heroNode, this._heroWorldPosition);
        runtime.dropItem.playPickupAnimation(heroNode, () => {
            for (let i = 0; i < runtime.count; i++) {
                app.combatData.battleItemSystem.applyItemById(runtime.itemId, heroNode, runtime.experienceMultiplier);
            }
        }, () => {
            runtime.dropItem.recycleSelf();
        });
    }

    /** 回收超时未拾取的掉落物 */
    private recycleExpiredDrops(dt: number) {
        this._expiredDropList.length = 0;

        const runtimeIterator = this._autoRecycleDropSet.values();
        for (const runtime of runtimeIterator) {
            runtime.elapsedLifetime += dt;
            if (runtime.autoRecycleDelaySec <= 0 || runtime.elapsedLifetime < runtime.autoRecycleDelaySec) {
                continue;
            }

            this._expiredDropList.push(runtime);
        }

        for (let i = 0; i < this._expiredDropList.length; i++) {
            this._expiredDropList[i].dropItem.recycleSelf();
        }
    }

    /** 超出全局上限时，按注册顺序立即回收最早的掉落物 */
    private recycleExcessDrops() {
        while (this._activeLimitDropCount > MAX_ACTIVE_DROP_COUNT) {
            let oldestDropRuntime: DropRuntime = null;
            for (const runtime of this._dropMap.values()) {
                if (!runtime.countsTowardGlobalActiveLimit) {
                    continue;
                }
                oldestDropRuntime = runtime;
                break;
            }
            if (oldestDropRuntime === null) {
                throw new Error('[DropRegistrySystem] 活跃掉落计数异常：未找到可计入上限的掉落物');
            }
            oldestDropRuntime.dropItem.recycleSelf();
        }
    }

    /** 将掉落物加入所属空间哈希桶 */
    private addDropToSpatialBucket(runtime: DropRuntime) {
        const cellKey = this.getDropSpatialCellKey(runtime.spatialCellX, runtime.spatialCellY);
        let bucket = this._dropSpatialBucketMap.get(cellKey);
        if (bucket === undefined) {
            bucket = new Map<number, DropRuntime>();
            this._dropSpatialBucketMap.set(cellKey, bucket);
        }
        bucket.set(runtime.dropId, runtime);
    }

    /** 将掉落物从所属空间哈希桶移除 */
    private removeDropFromSpatialBucket(runtime: DropRuntime) {
        const cellKey = this.getDropSpatialCellKey(runtime.spatialCellX, runtime.spatialCellY);
        const bucket = this._dropSpatialBucketMap.get(cellKey);
        if (bucket === undefined) {
            throw new Error(`[DropRegistrySystem] 掉落物空间哈希桶缺失: dropId=${runtime.dropId}, cell=(${runtime.spatialCellX}, ${runtime.spatialCellY})`);
        }
        bucket.delete(runtime.dropId);
        if (bucket.size === 0) {
            this._dropSpatialBucketMap.delete(cellKey);
        }
    }

    /** 获取掉落物空间哈希桶键 */
    private getDropSpatialCellKey(cellX: number, cellY: number) {
        return `${cellX}:${cellY}`;
    }

    /** 经验掉落播放 HUD 代理飞行动画并在到达后结算 */
    private async playExpHudPickupAndApply(runtime: DropRuntime, heroNode: Node) {
        /** HUD 特效父节点 */
        const hudEffectParent = app.combatData.commonBattleHUD.getHudEffectParent;
        /** HUD 经验飞行代理节点 */
        const hudProxyNode = await app.objectPoolManager.spawnAndInit(
            DROP_ITEM_HUD_POOL_KEY,
            undefined,
            hudEffectParent,
        );
        this.initExpHudProxyNode(hudProxyNode, runtime.itemId, runtime.worldPosition);
        runtime.dropItem.recycleSelf();
        this.playHudProxyFlightAnimation(hudProxyNode, () => {
            app.combatData.commonBattleHUD.playExpArriveEffect();
            for (let i = 0; i < runtime.count; i++) {
                app.combatData.battleItemSystem.applyItemById(runtime.itemId, heroNode, runtime.experienceMultiplier);
            }
            app.objectPoolManager.recycle(DROP_ITEM_HUD_POOL_KEY, hudProxyNode);
        });
    }

    /** 初始化经验 HUD 飞行代理节点 */
    private initExpHudProxyNode(hudProxyNode: Node, itemId: number, startWorldPosition: Vec3) {
        /** 当前物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
        this.ensureMainCameraReady();
        hudProxyNode.active = true;
        this.setNodeLayerRecursively(hudProxyNode, Layers.Enum.UI_2D);
        hudProxyNode.setScale(this._hudPickupStartScale);
        hudProxyNode.setRotationFromEuler(0, 0, 0);
        this.convertWorldPositionToHudLocal(startWorldPosition, hudProxyNode.parent, this._hudPickupStartLocalPosition);
        hudProxyNode.setPosition(this._hudPickupStartLocalPosition);
        hudProxyNode.getChildByName('img').getComponent(Sprite).spriteFrame = itemRuntime.spriteFrame;
    }

    /** 播放 HUD 代理飞行动画 */
    private playHudProxyFlightAnimation(hudProxyNode: Node, finishCallback: () => void) {
        /** HUD 特效父节点 */
        const hudEffectParent = app.combatData.commonBattleHUD.getHudEffectParent;
        /** 经验飞入目标节点 */
        const expFlyTargetNode = app.combatData.commonBattleHUD.getExpFlyTarget;
        /** 飞行起点横坐标 */
        const startPositionX = hudProxyNode.position.x;
        /** 飞行起点纵坐标 */
        const startPositionY = hudProxyNode.position.y;
        /** 飞行起点纵深坐标 */
        const startPositionZ = hudProxyNode.position.z;

        Tween.stopAllByTarget(hudProxyNode);
        tween(hudProxyNode)
            .to(0.5, {}, {
                easing: 'quartIn',
                onUpdate: (target: Node, ratio: number) => {
                    this.convertUiNodeToHudLocal(expFlyTargetNode, hudEffectParent, this._hudPickupEndLocalPosition);
                    const positionX = startPositionX + (this._hudPickupEndLocalPosition.x - startPositionX) * ratio;
                    const positionY = startPositionY + (this._hudPickupEndLocalPosition.y - startPositionY) * ratio;
                    target.setPosition(positionX, positionY, startPositionZ);
                },
            })
            .call(() => {
                this.convertUiNodeToHudLocal(expFlyTargetNode, hudEffectParent, this._hudPickupEndLocalPosition);
                hudProxyNode.setPosition(this._hudPickupEndLocalPosition);
                hudProxyNode.setScale(this._hudPickupEndScale);
                finishCallback();
            })
            .start();
    }

    /** 是否为经验掉落 */
    private isExpDrop(itemId: number) {
        /** 当前物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
        return itemRuntime.itemType === 'exp';
    }

    /** 确保主相机已就绪 */
    private ensureMainCameraReady() {
        if (this._mainCamera !== null) {
            return;
        }

        /** 英雄节点 */
        const heroNode = app.combatData.heroData.node;
        /** 主相机节点 */
        const cameraNode = heroNode.getChildByName('mainCamera');
        this._mainCamera = cameraNode.getComponent(Camera);
    }

    /** 把世界坐标转换为 HUD 父节点下的本地坐标 */
    private convertWorldPositionToHudLocal(worldPosition: Vec3, targetParent: Node, outLocalPosition: Vec3) {
        this._mainCamera.convertToUINode(worldPosition, targetParent, outLocalPosition);
    }

    /** 把 HUD 节点中心点转换为目标 HUD 父节点下的本地坐标 */
    private convertUiNodeToHudLocal(sourceNode: Node, targetParent: Node, outLocalPosition: Vec3) {
        sourceNode.getComponent(UITransform).convertToWorldSpaceAR(Vec3.ZERO, this._hudPickupEndWorldPosition);
        this.getHudEffectParentTransform(targetParent).convertToNodeSpaceAR(this._hudPickupEndWorldPosition, outLocalPosition);
    }

    /** 获取 HUD 特效父节点尺寸组件 */
    private getHudEffectParentTransform(targetParent: Node) {
        if (this._hudEffectParentTransform !== null) {
            return this._hudEffectParentTransform;
        }

        this._hudEffectParentTransform = targetParent.getComponent(UITransform);
        return this._hudEffectParentTransform;
    }

    /** 递归设置节点层级 */
    private setNodeLayerRecursively(targetNode: Node, layer: number) {
        targetNode.layer = layer;
        const childList = targetNode.children;
        for (let i = 0; i < childList.length; i++) {
            this.setNodeLayerRecursively(childList[i], layer);
        }
    }
}
