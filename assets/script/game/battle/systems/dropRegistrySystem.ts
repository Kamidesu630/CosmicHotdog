import { _decorator, Camera, Layers, Node, Sprite, tween, Tween, UITransform, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { DropItem } from '../common/dropItem';
import { BattleSpatialHashChannel, BattleSpatialHashSystem } from './battleSpatialHashSystem';
import { CLOSE_PICKUP_RADIUS } from '../common/dropPickupRules';
import type { TreasureBoxSystem } from './treasureBoxSystem';
import { TreasureLocationSystem } from './treasureLocationSystem';

const { ccclass } = _decorator;

/** 场上可拾取掉落物全局上限 */
const MAX_ACTIVE_DROP_COUNT = 100;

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
    /** 是否由 Boss 死亡生成 */
    isBossDrop: boolean;
    /** 已存在时间 */
    elapsedLifetime: number;
}

@ccclass('DropRegistrySystem')
export class DropRegistrySystem extends BaseWindow {
    /** 宝箱定位与各来源的被动冷却 */
    public treasureLocation: TreasureLocationSystem;
    /** 当前战斗的宝箱系统，使用同一次玩家坐标采样检测近身交互 */
    private _treasureBoxSystem: TreasureBoxSystem = null;

    /** 在地图生成前绑定地块宝箱系统 */
    public bindTreasureBoxSystem(system: TreasureBoxSystem) {
        this._treasureBoxSystem = system;
        this.treasureLocation = new TreasureLocationSystem(system);
    }

    /** 获取本局已知地块的宝箱存档 */
    public getTreasureBoxSaveData() {
        return this._treasureBoxSystem.getSaveData();
    }

    /** 获取需要参与现有视觉裁剪的宝箱 */
    public getTreasureBoxes() {
        return this._treasureBoxSystem.getActiveBoxes();
    }

    /** GM立即刷新宝箱，并覆盖本局后续新地块的生成概率 */
    public spawnTreasureBoxesByGm() {
        this._treasureBoxSystem.spawnByGm();
    }

    /** 掉落物宝箱复用地图宝箱的奖励与地块生命周期 */
    public spawnDroppedTreasureBox(position: Vec3, isBossDrop: boolean, spawnWorldPosition: Vec3) {
        this._treasureBoxSystem.spawnDroppedBox(position, isBossDrop, spawnWorldPosition);
    }

    /** Boss 宝箱及其奖励是否仍在完成过程中 */
    public get hasPendingBossBoxes() {
        return this._treasureBoxSystem.hasPendingBossDrops;
    }

    /** 开箱动画与奖励生成完成后检查全场收取 */
    public finishTreasureBoxPickup() {
        this.tryFinishPickupAllDrops();
    }
    /** 本局通用空间哈希，销毁阶段不能再依赖已重置的 CombatData */
    private _battleSpatialHashSystem: BattleSpatialHashSystem = null;

    /** 自增掉落编号 */
    private _nextDropId: number = 1;

    /** 全量掉落表 */
    private _dropMap: Map<number, DropRuntime> = new Map();

    /** 节点 uuid 到掉落编号映射 */
    private _nodeDropIdMap: Map<string, number> = new Map();

    /** 当前计入全局活跃上限的掉落数量 */
    private _activeLimitDropCount: number = 0;

    /** 需要自动回收计时的掉落物集合 */
    private _autoRecycleDropSet: Set<DropRuntime> = new Set();

    /** 玩家世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();

    /** 超时待回收掉落缓存 */
    private _expiredDropList: DropRuntime[] = [];

    /** 拾取范围内掉落物候选缓存 */
    private _pickupCandidateDropList: DropRuntime[] = [];

    /** 当前正在播放完成流程的掉落物数量 */
    private _activePickupCount: number = 0;

    /** 是否正在执行全场掉落收取 */
    private _isPickingAllDrops: boolean = false;

    /** 全场掉落收取完成回调 */
    private _pickupAllFinishedCallback: (() => void) | null = null;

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

    /** 对象池满载时回收掉落物的处理器 */
    private _fullPoolRecycleHandler = this.recycleOldestActiveDropItem.bind(this);

    public initUI(data?: any) {
        super.initUI(data);
        const battleSpatialHashSystem = app.combatData.battleSpatialHashSystem;
        if (battleSpatialHashSystem === null) {
            throw new Error('[DropRegistrySystem] 初始化失败：战斗空间哈希系统不存在');
        }
        this._battleSpatialHashSystem = battleSpatialHashSystem;
        app.objectPoolManager.registerFullPoolRecycleHandler(this._fullPoolRecycleHandler);
    }

    /**
     * 回收指定掉落池中最早出池的节点
     *
     * 掉落物可能仍处于出生动画，尚未注册到掉落表；
     * 因此必须以对象池提供的活跃节点为准，不能只遍历已注册掉落物。
     */
    private recycleOldestActiveDropItem(poolKey: string, oldestActiveNode: Node) {
        if (poolKey !== 'dropItem' && poolKey !== 'dropExp' && !poolKey.startsWith('dropItem_special_')) {
            return false;
        }
        const dropItem = oldestActiveNode.getComponent(DropItem);
        if (dropItem === null) {
            throw new Error(`[DropRegistrySystem] 掉落对象池节点缺少 DropItem 组件: node=${oldestActiveNode.name}`);
        }
        dropItem.recycleSelf();
        return true;
    }

    update(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        this.treasureLocation.tick();
        if (this._dropMap.size <= 0) {
            return;
        }

        this.recycleExpiredDrops(dt);
    }

    /**
     * 注册一个可拾取掉落物
     * @param node 掉落物节点，通常是挂了 DropItem 的地面物体
     * @param itemId 物品编号，对应 dropItemData 表主键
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
            isBossDrop: dropItem.isBossDrop,
            elapsedLifetime: 0,
        };

        this._dropMap.set(dropId, runtime);
        this._nodeDropIdMap.set(nodeUuid, dropId);
        this._battleSpatialHashSystem.register(
            BattleSpatialHashChannel.DROP,
            runtime.dropId,
            runtime,
            runtime.worldPosition,
        );
        if (runtime.countsTowardGlobalActiveLimit) {
            this._activeLimitDropCount += 1;
        }
        if (runtime.autoRecycleDelaySec > 0) {
            this._autoRecycleDropSet.add(runtime);
        }
        dropItem.bindDropId(dropId);
        if (this._isPickingAllDrops) {
            this.pickupDrop(runtime, app.combatData.heroData.node);
        } else {
            this.recycleExcessDrops();
            this.tryPickupNearbyByHero();
        }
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
        this._battleSpatialHashSystem.unregister(BattleSpatialHashChannel.DROP, runtime.dropId);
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

        const maxPickupRadius = Math.max(heroPickupRadius, CLOSE_PICKUP_RADIUS);
        this._battleSpatialHashSystem.queryWorldBounds(
            BattleSpatialHashChannel.DROP,
            this._heroWorldPosition.x - maxPickupRadius,
            this._heroWorldPosition.y - maxPickupRadius,
            this._heroWorldPosition.x + maxPickupRadius,
            this._heroWorldPosition.y + maxPickupRadius,
            this._pickupCandidateDropList,
        );
        for (let i = 0; i < this._pickupCandidateDropList.length; i++) {
            const runtime = this._pickupCandidateDropList[i];
            if (runtime.isPicking) {
                continue;
            }
            /** 当前掉落物的拾取半径，生命回复掉落物使用近身拾取范围 */
            const pickupRadius = runtime.dropItem.isSpecialHealDrop
                ? CLOSE_PICKUP_RADIUS
                : heroPickupRadius;
            const distance = Vec3.distance(this._heroWorldPosition, runtime.worldPosition);
            if (distance > pickupRadius) {
                continue;
            }
            this.pickupDrop(runtime, targetHeroNode);
        }
        if (app.commonModel.gameStatus) {
            this._treasureBoxSystem.tryPickupNearby(this._heroWorldPosition);
            this.treasureLocation.tick();
        }
    }

    /** 触发场上全部掉落物拾取，并在全部效果完成后回调 */
    public pickupAllDropsByHero(finishedCallback: () => void) {
        this._isPickingAllDrops = true;
        this._pickupAllFinishedCallback = finishedCallback;
        this._treasureBoxSystem.pickupBossDrops();
        /** 本次全场收取开始时的掉落物列表 */
        const dropRuntimeList = Array.from(this._dropMap.values());
        /** 当前玩家节点 */
        const heroNode = app.combatData.heroData.node;
        for (let i = 0; i < dropRuntimeList.length; i++) {
            this.pickupDrop(dropRuntimeList[i], heroNode);
        }
        this.tryFinishPickupAllDrops();
    }

    /** 结束全场掉落收取状态，不影响已经开始的拾取动画 */
    public stopPickupAllDrops() {
        this._isPickingAllDrops = false;
        this._pickupAllFinishedCallback = null;
    }

    /** 清空整局掉落缓存 */
    public clearAllDrops(shouldClearSpatialHash: boolean = true) {
        this._dropMap.clear();
        this._nodeDropIdMap.clear();
        this._activeLimitDropCount = 0;
        if (shouldClearSpatialHash) {
            this._battleSpatialHashSystem.clearChannel(BattleSpatialHashChannel.DROP);
        }
        this._autoRecycleDropSet.clear();
        this._pickupCandidateDropList.length = 0;
        this._expiredDropList.length = 0;
        this._activePickupCount = 0;
        this._isPickingAllDrops = false;
        this._pickupAllFinishedCallback = null;
    }

    protected onDestroy() {
        app.objectPoolManager.unregisterFullPoolRecycleHandler(this._fullPoolRecycleHandler);
    }

    /** 执行一次掉落拾取 */
    private pickupDrop(runtime: DropRuntime, heroNode: Node) {
        runtime.isPicking = true;
        this._activePickupCount += 1;
        this.unregisterDrop(runtime.dropId);
        if (runtime.dropItem.equipmentItemId > 0) {
            runtime.dropItem.playPickupAnimation(heroNode, () => {
                /** 暂存的装备逐件显示战力与图标，胜利后才入库 */
                const items = app.combatData.addBattleEquipment(runtime.dropItem.equipmentItemId, runtime.count);
                app.combatData.commonBattleHUD.showEquipmentPickupNotice(items);
            }, () => {
                runtime.dropItem.recycleSelf();
                this.finishDropPickup(runtime);
            });
            return;
        }
        /** 当前拾取物品配置 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(runtime.itemId);
        app.notification.emit(AppEventType.HERO_PICKUP_ITEM_EVENT, runtime.itemId, runtime.count);
        /** 任务拾取分类键，普通与大经验共用经验灵魂进度 */
        const taskPickupKey = itemRuntime.itemType === 'exp' ? 'exp' : itemRuntime.key;
        app.taskSystem.recordTaskProgressByAdd('pickupItem', taskPickupKey, runtime.count);
        if (this.isExpDrop(runtime.itemId)) {
            this.playExpHudPickupAndApply(runtime, heroNode);
            return;
        }
        if (runtime.dropItem.isSpecialHealDrop) {
            app.audioMgr.playHealthPackHealClip();
            for (let i = 0; i < runtime.count; i++) {
                app.combatData.battleItemSystem.applyItemById(runtime.itemId, heroNode, runtime.experienceMultiplier);
            }
            runtime.dropItem.playSpecialHealPickupAnimation(() => {
                runtime.dropItem.recycleSelf();
                this.finishDropPickup(runtime);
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
            this.finishDropPickup(runtime);
        });
    }

    /** 记录单个掉落物完成拾取动画与效果结算 */
    private finishDropPickup(runtime: DropRuntime) {
        if (this._activePickupCount <= 0) {
            throw new Error('[DropRegistrySystem] 掉落拾取完成计数异常');
        }
        this._activePickupCount -= 1;
        if (runtime.isBossDrop) {
            app.notification.emit(AppEventType.BOSS_DROP_PICKUP_FINISHED_EVENT);
        }
        this.tryFinishPickupAllDrops();
    }

    /** 检查全场掉落物是否已经全部拾取完成 */
    private tryFinishPickupAllDrops() {
        if (!this._isPickingAllDrops || this._dropMap.size > 0 || this._activePickupCount > 0
            || this.hasPendingBossBoxes) {
            return;
        }
        this._isPickingAllDrops = false;
        /** 本次全场掉落收取完成回调 */
        const finishedCallback = this._pickupAllFinishedCallback;
        this._pickupAllFinishedCallback = null;
        finishedCallback();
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


    /** 经验掉落播放 HUD 代理飞行动画并在到达后结算 */
    private async playExpHudPickupAndApply(runtime: DropRuntime, heroNode: Node) {
        /** HUD 特效父节点 */
        const hudEffectParent = app.combatData.commonBattleHUD.getHudEffectParent;
        /** HUD 经验飞行代理节点 */
        const hudProxyNode = await app.objectPoolManager.spawnAndInit(
            'dropItemHud',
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
            app.objectPoolManager.recycle('dropItemHud', hudProxyNode);
            this.finishDropPickup(runtime);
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
