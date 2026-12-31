import { _decorator, Animation, Color, Node, Sprite, SpriteFrame, Tween, tween, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { ItemRuntime } from '../../../cfg/itemRuntimeData';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { DeopHeal } from './deopHeal';
import type { TargetLootEntry } from '../systems/dropRegistrySystem';
const { ccclass } = _decorator;

/** Boss 掉落金色光柱特效对象池键名 */
const BOSS_DROP_GOLD_LINE_POOL_KEY = 'bossDropGoldLine';

/** 装备、武器与碎片的掉落光柱颜色，复用颜色对象避免重复分配 */
const EQUIPMENT_FRAGMENT_GOLD_LINE_COLOR = new Color(255, 235, 0, 255);

/** 宝箱装备奖励独立对象池键，避免普通掉落满载时回收装备 */
export const TREASURE_EQUIPMENT_DROP_POOL_KEY = 'treasureEquipmentDrop';

/** 获取物品对应的掉落对象池键名 */
export function getDropItemPoolKey(itemRuntime: ItemRuntime) {
    if (!itemRuntime.isSpecialDrop) {
        return itemRuntime.itemType === 'exp' ? 'dropExp' : 'dropItem';
    }
    return `dropItem_special_${itemRuntime.itemId}`;
}

/** 掉落物初始化参数 */
export interface DropItemInitData {
    /** 当前托管目标的可选收取记录 */
    targetLoot?: TargetLootEntry;
    /** 自然落地并完成注册后回调，用于衔接后续拾取流程 */
    onSpawnFinished?: () => void;
    /** 生成请求进入对象池队列前已登记的逻辑奖励编号。 */
    logicalRewardId?: number;
    /** 掉落来源；旧入口未填写时视为地图资源，避免误吸。 */
    source?: 'monster' | 'map' | 'chest';
    /** 装备奖励外观，传入时使用装备拾取流程 */
    equipmentReward?: { itemId: number; spriteFrame: SpriteFrame };
    /** 物品编号 */
    itemId: number;
    /** 物品数量 */
    count: number;
    /** 掉落出生世界坐标 */
    spawnWorldPosition: Vec3;
    /** 掉落目标世界坐标 */
    targetWorldPosition: Vec3;
    /** 出生延迟 */
    spawnDelaySec: number;
    /** 经验拾取倍率 */
    experienceMultiplier: number;
    /** 生成入口提供的默认自动回收时长，物品配置为正数时会覆盖该值 */
    autoRecycleDelaySec: number;
    /** 是否计入全局活跃掉落物上限 */
    countsTowardGlobalActiveLimit?: boolean;
    /** 是否由 Boss 死亡生成 */
    isBossDrop: boolean;
}

/** 逻辑奖励载荷，用于对象池满载时聚合，不能依赖视觉节点存活。 */
export interface DropRewardPayload {
    /** 逻辑奖励保留托管收取记录，表现回收不丢失 */
    targetLoot?: TargetLootEntry;
    /** 物品编号。 */
    itemId: number;
    /** 尚未发放数量。 */
    count: number;
    /** 已锁定经验倍率。 */
    experienceMultiplier: number;
    /** 真实奖励来源。 */
    source: 'monster' | 'map' | 'chest';
}

@ccclass('DropItem')
export class DropItem extends BaseWindow {
    /** 本次掉落落地后的完成回调，出池时重新设置 */
    private _onSpawnFinished: (() => void) | null = null;
    /** 未登记逻辑账本的地图旧入口使用0。 */
    public logicalRewardId = 0;
    /** 本次出生绑定的托管收取记录 */
    public targetLoot: TargetLootEntry = undefined;
    /** 拾取效果已记账后，只剩表现完成回调，满池可安全结束。 */
    private _pickupComplete: (() => void) | null = null;

    /** 奖励载荷与表现节点隔离，旧节点回收不会丢数量。 */
    public get rewardPayload(): DropRewardPayload {
        return { itemId: this._itemId, count: this._count, experienceMultiplier: this._experienceMultiplier, source: this.source, targetLoot: this.targetLoot };
    }

    /** 聚合进同一个节点后同步逻辑数量，下一次回收仍能完整转移。 */
    public addRewardCount(count: number) {
        this._count += count;
        if (!Number.isSafeInteger(this._count)) throw new Error('[DropItem] 聚合奖励数量超出安全范围');
    }

    /** 磁吸时结束出生动画，立即进入已存在的注册和拾取流程。 */
    public finishPendingSpawn() {
        if (this._dropId === 0) {
            Tween.stopAllByTarget(this.node);
            this.registerDropAtTargetPosition();
        }
    }

    /** 满池时完成已开始的拾取，不重复发奖，不遗留完成计数。 */
    public finishActivePickup() {
        if (this._pickupComplete === null) return false;
        Tween.stopAllByTarget(this.node);
        /** 清空后再回调，避免回收重入。 */
        const complete = this._pickupComplete;
        this._pickupComplete = null;
        complete();
        return true;
    }
    /** 当前生命周期的来源，复用节点时重新写入。 */
    public source: 'monster' | 'map' | 'chest' = 'map';
    /** 掉落唯一编号 */
    private _dropId: number = 0;

    /** 物品编号 */
    private _itemId: number = 0;

    /** 物品数量 */
    private _count: number = 0;

    /** 经验拾取倍率 */
    private _experienceMultiplier: number = 1;

    /** 落地后自动回收时长 */
    private _autoRecycleDelaySec: number = 10;

    /** 是否计入全局活跃掉落物上限 */
    private _countsTowardGlobalActiveLimit: boolean = true;

    /** 是否由 Boss 死亡生成 */
    private _isBossDrop: boolean = false;

    /** 当前是否需要显示金色光柱 */
    private _showGoldLine: boolean = false;

    /** 装备奖励编号，0表示普通掉落物品 */
    private _equipmentItemId: number = 0;

    /** 对象池键名 */
    private _poolKey: string = 'dropItem';

    /** 物品图片组件 */
    private _itemSprite: Sprite = null;

    /** 特殊掉落物循环动画组件 */
    private _specialDropAnimation: Animation = null;

    /** 生命回复掉落物的独立动画控制组件 */
    private _healDropAnimation: DeopHeal = null;

    /** 当前是否为特殊生命回复掉落物 */
    private _isSpecialHealDrop: boolean = false;

    /** 当前掉落物视觉是否因离屏裁剪而隐藏 */
    private _isVisualCulled: boolean = false;

    /** Boss 掉落金色光柱特效节点 */
    private _bossDropGoldLineNode: Node = null;

    /** Boss 掉落金色光柱加载版本 */
    private _bossDropGoldLineLoadVersion: number = 0;

    /** 出生世界坐标缓存 */
    private _spawnWorldPosition: Vec3 = new Vec3();

    /** 落点世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 落点本地坐标缓存 */
    private _targetLocalPosition: Vec3 = new Vec3();

    /** 抛物线顶点本地坐标缓存 */
    private _apexLocalPosition: Vec3 = new Vec3();

    /** 过冲本地坐标缓存 */
    private _overshootLocalPosition: Vec3 = new Vec3();

    /** 随机缩放缓存 */
    private _randomScale: Vec3 = new Vec3();

    /** 标准缩放缓存 */
    private _defaultScale: Vec3 = new Vec3(1, 1, 1);

    /** 拾取起点本地坐标缓存 */
    private _pickupStartLocalPosition: Vec3 = new Vec3();

    /** 拾取终点本地坐标缓存 */
    private _pickupEndLocalPosition: Vec3 = new Vec3();

    /** 拾取控制点本地坐标缓存 */
    private _pickupControlLocalPosition: Vec3 = new Vec3();

    /** 拾取实时目标本地坐标缓存 */
    private _pickupFollowLocalPosition: Vec3 = new Vec3();

    /** 拾取放大缩放缓存 */
    private _pickupEnlargeScale: Vec3 = new Vec3(1.08, 1.08, 1);

    /** 拾取结束缩放缓存 */
    private _pickupEndScale: Vec3 = new Vec3(0.3, 0.3, 1);

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    /** 是否已经注册暂停事件 */
    private _isPauseListenerRegistered: boolean = false;

    constructor() {
        super();
        this.views['goldLine'] = null;
        this.views['img'] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 初始化掉落数据、展示状态与暂停事件 */
    private addListener(data: DropItemInitData) {
        this.node.active = true;
        this.setVisualCulled(false);
        this.registerPauseListener();
        this.resetRuntimeState();
        this._onSpawnFinished = data.onSpawnFinished === undefined ? null : data.onSpawnFinished;
        this.initDropData(data);
        if (this.logicalRewardId > 0 && !app.combatData.dropRegistrySystem.canSpawnLogicalReward(this.logicalRewardId)) {
            this.recycleSelf();
            return;
        }
        app.combatData.dropRegistrySystem.trackPendingDrop(this);
        this.refreshBossDropGoldLine();
        this.playSpawnAnimation(data.spawnDelaySec);
    }

    /** 绑定注册后的掉落编号 */
    public bindDropId(dropId: number) {
        this._dropId = dropId;
    }

    /** 获取经验拾取倍率 */
    public get experienceMultiplier() {
        return this._experienceMultiplier;
    }

    /** 获取落地后自动回收时长 */
    public get autoRecycleDelaySec() {
        return this._autoRecycleDelaySec;
    }

    /** 是否计入全局活跃掉落物上限 */
    public get countsTowardGlobalActiveLimit() {
        return this._countsTowardGlobalActiveLimit;
    }

    /** 是否由 Boss 死亡生成 */
    public get isBossDrop() {
        return this._isBossDrop;
    }

    /** 获取需要发放到仓库的装备编号 */
    public get equipmentItemId() {
        return this._equipmentItemId;
    }

    /** 是否为特殊生命回复掉落物 */
    public get isSpecialHealDrop() {
        return this._isSpecialHealDrop;
    }

    /** 设置掉落物视觉节点的离屏裁剪状态 */
    public setVisualCulled(isVisualCulled: boolean) {
        if (this._isVisualCulled === isVisualCulled) {
            return;
        }
        this._isVisualCulled = isVisualCulled;
        this.views['img'].active = !isVisualCulled;
    }

    /** 播放被拾取动画 */
    public playPickupAnimation(
        heroNode: Node,
        pickupCallback: () => void,
        finishCallback: () => void,
    ) {
        this.setVisualCulled(false);
        Tween.stopAllByTarget(this.node);
        this.node.getPosition(this._pickupStartLocalPosition);
        /** 逻辑与表现完成只执行一次。 */
        let completed = false;
        /** 当前拾取生命周期的唯一完成回调。 */
        const complete = () => {
            if (completed) return;
            completed = true;
            this._pickupComplete = null;
            pickupCallback();
            finishCallback();
        };
        this._pickupComplete = complete;
        this.playPickupFlightAnimation(this._pickupStartLocalPosition, heroNode, complete);
    }

    /** 播放特殊生命回复掉落物的拾取动画 */
    public playSpecialHealPickupAnimation(finishCallback: () => void) {
        if (!this._isSpecialHealDrop) {
            throw new Error('[DropItem] 非特殊生命回复掉落物不能播放生命拾取动画');
        }
        this.setVisualCulled(false);
        Tween.stopAllByTarget(this.node);
        /** 特殊动画可能在回池后通知完成，局部标记防止旧回调再次结算。 */
        let completed = false;
        this._pickupComplete = () => { if (completed) return; completed = true; this._pickupComplete = null; finishCallback(); };
        this._healDropAnimation.playPickupAnimation(this._pickupComplete);
    }

    /** 回收到对象池 */
    public recycleSelf() {
        this._onSpawnFinished = null;
        app.combatData.dropRegistrySystem.untrackPendingDrop(this);
        this.recycleBossDropGoldLine();
        app.combatData.dropRegistrySystem.unregisterDropByNode(this.node);
        app.objectPoolManager.recycle(this._poolKey, this.node);
    }

    /** 初始化掉落运行时数据 */
    private initDropData(initData: DropItemInitData) {
        this.targetLoot = initData.targetLoot;
        this.logicalRewardId = initData.logicalRewardId === undefined ? 0 : initData.logicalRewardId;
        this.source = initData.source === undefined ? (initData.isBossDrop ? 'monster' : 'map') : initData.source;
        this._itemId = initData.itemId | 0;
        this._count = initData.count | 0;
        if (!Number.isFinite(initData.experienceMultiplier) || initData.experienceMultiplier <= 0) {
            throw new Error(`[DropItem] 经验拾取倍率非法: itemId=${this._itemId}, multiplier=${initData.experienceMultiplier}`);
        }
        this._experienceMultiplier = initData.experienceMultiplier;
        this._isBossDrop = initData.isBossDrop;
        if (!Number.isFinite(initData.autoRecycleDelaySec) || initData.autoRecycleDelaySec < 0) {
            throw new Error(`[DropItem] 自动回收时长非法: itemId=${this._itemId}, delay=${initData.autoRecycleDelaySec}`);
        }
        this._autoRecycleDelaySec = initData.autoRecycleDelaySec;
        if (initData.countsTowardGlobalActiveLimit === undefined) {
            this._countsTowardGlobalActiveLimit = true;
        } else {
            this._countsTowardGlobalActiveLimit = initData.countsTowardGlobalActiveLimit;
        }
        this._spawnWorldPosition.set(initData.spawnWorldPosition);
        this._targetWorldPosition.set(initData.targetWorldPosition);

        this.initDropAppearance(initData);

        this.node.setScale(this._defaultScale);
        this.node.setRotationFromEuler(0, 0, 0);
        this.node.setWorldPosition(this._spawnWorldPosition);
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 装备奖励共用散落表现，普通物品继续使用物品运行时配置 */
    private initDropAppearance(initData: DropItemInitData) {
        if (initData.equipmentReward !== undefined) {
            this._showGoldLine = true;
            this._equipmentItemId = initData.equipmentReward.itemId;
            this._poolKey = TREASURE_EQUIPMENT_DROP_POOL_KEY;
            this.ensureItemSprite().spriteFrame = initData.equipmentReward.spriteFrame;
            this.resetChildLocalPosition();
            return;
        }
        /** 目标物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(this._itemId);
        // 经验和回血包不显示光效，其余物品统一开启，不受来源和数量影响。
        this._showGoldLine = itemRuntime.itemType !== 'exp' && itemRuntime.itemType !== 'heal';
        if (itemRuntime.dropDuration === -1) {
            this._autoRecycleDelaySec = 0;
            this._countsTowardGlobalActiveLimit = false;
        } else if (itemRuntime.dropDuration > 0) {
            this._autoRecycleDelaySec = itemRuntime.dropDuration;
        }
        this._poolKey = getDropItemPoolKey(itemRuntime);
        this._isSpecialHealDrop = itemRuntime.isSpecialDrop && itemRuntime.itemType === 'heal';
        if (itemRuntime.isSpecialDrop) {
            if (this._isSpecialHealDrop) {
                if (this._healDropAnimation === null) {
                    this._healDropAnimation = this.node.addComponent(DeopHeal);
                }
                this._healDropAnimation.initUI();
            } else {
                this.ensureSpecialDropAnimation().play();
            }
        } else {
            /** 普通物品共池，每次出池按本局和物品重新绑定。 */
            const sprite = this.ensureItemSprite();
            if (this._itemId === 501 && app.combatData.useCityRifle) {
                sprite.spriteFrame = app.combatData.dropRegistrySystem.cityGoldFrame;
            } else {
                sprite.spriteFrame = itemRuntime.itemType === 'exp' && itemRuntime.key === 'exp' && app.combatData.useCityRifle
                    ? app.combatData.dropRegistrySystem.cityExpFrame : itemRuntime.spriteFrame;
            }
            this.resetChildLocalPosition();
        }

    }

    /** 播放出生散落动画 */
    private playSpawnAnimation(delaySec: number) {
        const parent = this.node.parent;
        if (parent) {
            parent.inverseTransformPoint(this._targetLocalPosition, this._targetWorldPosition);
        } else {
            this._targetLocalPosition.set(this._targetWorldPosition);
        }

        /** 当前本地坐标 */
        const startLocalPosition = this.node.getPosition();
        /** 抛物线高度 */
        const riseHeight = 60 + Math.random() * 20;
        /** 目标点中值 X */
        const middleX = (startLocalPosition.x + this._targetLocalPosition.x) * 0.5;
        /** 目标点中值 Z */
        const middleZ = (startLocalPosition.z + this._targetLocalPosition.z) * 0.5;
        /** 顶点 Y */
        const apexY = Math.max(startLocalPosition.y, this._targetLocalPosition.y) + riseHeight;
        /** 随机缩放值 */
        const randomScaleValue = 0.96 + Math.random() * 0.08;
        /** 随机旋转 */
        const randomRotationZ = (Math.random() - 0.5) * 30;

        this._apexLocalPosition.set(middleX, apexY, middleZ);
        this._overshootLocalPosition.set(
            this._targetLocalPosition.x + (Math.random() - 0.5) * 8,
            this._targetLocalPosition.y + 6 + Math.random() * 6,
            this._targetLocalPosition.z,
        );
        this._randomScale.set(randomScaleValue, randomScaleValue, 1);

        tween(this.node)
            .delay(delaySec)
            .to(0.1, { position: this._apexLocalPosition, scale: this._randomScale }, { easing: 'quadOut' })
            .to(0.2, { position: this._overshootLocalPosition, eulerAngles: new Vec3(0, 0, randomRotationZ) }, { easing: 'quadIn' })
            .to(0.18, { position: this._targetLocalPosition, scale: this._defaultScale, eulerAngles: new Vec3(0, 0, 0) }, { easing: 'bounceOut' })
            .call(() => {
                this.node.setPosition(this._targetLocalPosition);
                this.node.setScale(this._defaultScale);
                this.node.setRotationFromEuler(0, 0, 0);
                if (this._isSpecialHealDrop) {
                    this._healDropAnimation.playInAnimation(() => {
                        this.registerDropAtTargetPosition();
                    });
                    return;
                }
                this.registerDropAtTargetPosition();
            })
            .start();
    }

    /** 在落点注册掉落物 */
    private registerDropAtTargetPosition() {
        /** 注册可能立即拾取并回收节点，先保留本次落地回调 */
        const onSpawnFinished = this._onSpawnFinished;
        this._onSpawnFinished = null;
        app.combatData.dropRegistrySystem.registerDrop(
            this.node,
            this._itemId,
            this._count,
            this,
        );
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
        if (onSpawnFinished !== null) onSpawnFinished();
    }

    /** 按掉落物类型刷新金色光柱特效 */
    private refreshBossDropGoldLine() {
        this.views['goldLine'].active = this._showGoldLine;
        if (!this._showGoldLine) {
            return;
        }
        this.spawnBossDropGoldLine();
    }

    /** 创建并播放 Boss 掉落金色光柱特效 */
    private async spawnBossDropGoldLine() {
        /** 本次金色光柱创建版本 */
        const loadVersion = ++this._bossDropGoldLineLoadVersion;
        /** Boss 掉落金色光柱特效节点 */
        const goldLineNode = await app.objectPoolManager.spawnAndInit(
            BOSS_DROP_GOLD_LINE_POOL_KEY,
            undefined,
            this.views['goldLine'],
        );
        if (loadVersion !== this._bossDropGoldLineLoadVersion) {
            app.objectPoolManager.recycle(BOSS_DROP_GOLD_LINE_POOL_KEY, goldLineNode);
            return;
        }
        /** 装备独立于普通物品配置，武器沿用装备类型 */
        const itemType = this._equipmentItemId > 0 ? 'equipment' : app.itemRuntimeData.getItemRuntime(this._itemId).itemType;
        goldLineNode.getChildByName('img').getComponent(Sprite).color =
            itemType === 'equipment' || itemType === 'fragment' || itemType === 'randomFragment'
                ? EQUIPMENT_FRAGMENT_GOLD_LINE_COLOR : Color.WHITE;
        goldLineNode.active = true;
        goldLineNode.setPosition(0, 0, 0);
        goldLineNode.getComponent(Animation).play();
        this._bossDropGoldLineNode = goldLineNode;
    }

    /** 回收 Boss 掉落金色光柱特效 */
    private recycleBossDropGoldLine() {
        this._bossDropGoldLineLoadVersion += 1;
        if (!this._showGoldLine && this._bossDropGoldLineNode === null) {
            return;
        }
        this.views['goldLine'].active = false;
        if (this._bossDropGoldLineNode === null) {
            return;
        }
        app.objectPoolManager.recycle(BOSS_DROP_GOLD_LINE_POOL_KEY, this._bossDropGoldLineNode);
        this._bossDropGoldLineNode = null;
    }

    /** 重置运行时状态 */
    private resetRuntimeState() {
        this._pickupComplete = null;
        Tween.stopAllByTarget(this.node);
        this.recycleBossDropGoldLine();
        this._dropId = 0;
        this._itemId = 0;
        this._isBossDrop = false;
        this._showGoldLine = false;
        this._equipmentItemId = 0;
        this._count = 0;
        this._experienceMultiplier = 1;
        this._autoRecycleDelaySec = 10;
        this._countsTowardGlobalActiveLimit = true;
        this._poolKey = 'dropItem';
        this._isSpecialHealDrop = false;
        this.node.setScale(this._defaultScale);
        this.node.setRotationFromEuler(0, 0, 0);
        this.syncTweenPauseState();
    }

    /** 重置子节点局部坐标 */
    private resetChildLocalPosition() {
        const childList = this.node.children;
        for (let i = 0; i < childList.length; i++) {
            childList[i].setPosition(Vec3.ZERO);
        }
    }

    /** 获取物品图片组件 */
    private ensureItemSprite() {
        if (this._itemSprite !== null) {
            return this._itemSprite;
        }
        this._itemSprite = this.views['img'].getComponent(Sprite);
        return this._itemSprite;
    }

    /** 获取特殊掉落物循环动画组件 */
    private ensureSpecialDropAnimation() {
        if (this._specialDropAnimation !== null) {
            return this._specialDropAnimation;
        }
        this._specialDropAnimation = this.node.getComponent(Animation);
        return this._specialDropAnimation;
    }

    /** 注册暂停恢复事件 */
    private registerPauseListener() {
        this._isPaused = !app.commonModel.gameStatus;
        if (this._isPauseListenerRegistered) {
            this.syncTweenPauseState();
            return;
        }

        app.notification.on(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this.onGameStart, this);
        this._isPauseListenerRegistered = true;
        this.syncTweenPauseState();
    }

    /** 游戏暂停 */
    private onGamePause() {
        this._isPaused = true;
        this.syncTweenPauseState();
    }

    /** 游戏恢复 */
    private onGameStart() {
        this._isPaused = false;
        this.syncTweenPauseState();
    }

    /** 同步掉落物 Tween 暂停状态 */
    private syncTweenPauseState() {
        if (this._isPaused) {
            Tween.pauseAllByTarget(this.node);
            return;
        }
        Tween.resumeAllByTarget(this.node);
    }

    /**
     * 播放拾取飞行动画
     * @param startLocalPosition 起点局部坐标
     * @param heroNode 玩家节点
     * @param finishCallback 完毕回调
     * @param peakHeight 曲线高度
     * @param flightTime 飞行时间
     */
    private playPickupFlightAnimation(
        startLocalPosition: Vec3,
        heroNode: Node,
        finishCallback: (() => void) | null,
        peakHeight: number = 60,
        flightTime: number = 0.26,
    ) {
        heroNode.getPosition(this._pickupEndLocalPosition);
        this._pickupEndLocalPosition.y += 30;

        const distanceX = this._pickupEndLocalPosition.x - startLocalPosition.x;
        const distanceY = this._pickupEndLocalPosition.y - startLocalPosition.y;
        const curveHeight = Math.max(peakHeight, Math.abs(distanceX) * 0.18 + Math.abs(distanceY) * 0.1);

        this._pickupControlLocalPosition.set(
            startLocalPosition.x + distanceX * 0.5,
            Math.max(startLocalPosition.y, this._pickupEndLocalPosition.y) + curveHeight,
            startLocalPosition.z,
        );

        this.node.setPosition(startLocalPosition);
        this.node.setScale(this._defaultScale);

        tween(this.node)
            .to(0.06, { scale: this._pickupEnlargeScale }, { easing: 'quadOut' })
            .to(flightTime, {}, {
                onUpdate: (target: Node, ratio: number) => {
                    heroNode.getPosition(this._pickupFollowLocalPosition);
                    this._pickupFollowLocalPosition.y += 30;

                    const t = ratio;
                    const u = 1 - t;
                    const x = u * u * startLocalPosition.x + 2 * u * t * this._pickupControlLocalPosition.x + t * t * this._pickupFollowLocalPosition.x;
                    const y = u * u * startLocalPosition.y + 2 * u * t * this._pickupControlLocalPosition.y + t * t * this._pickupFollowLocalPosition.y;
                    const scaleValue = 1 - t * 0.7;
                    target.setPosition(x, y, startLocalPosition.z);
                    target.setScale(scaleValue, scaleValue, 1);
                },
                easing: 'linear',
            })
            .call(() => {
                heroNode.getPosition(this._pickupEndLocalPosition);
                this._pickupEndLocalPosition.y += 30;
                this.node.setPosition(this._pickupEndLocalPosition);
                this.node.setScale(this._pickupEndScale);
                if (finishCallback) {
                    finishCallback();
                }
            })
            .start();
    }
}
