import { _decorator, Animation, Node, Sprite, Tween, tween, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { ItemRuntime } from '../../../cfg/itemRuntimeData';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { clampWorldPositionInsidePolygon } from './bossArenaUtils';
const { ccclass } = _decorator;

/** 生命回复掉落物地面循环动画名称 */
const HEAL_SPIN_ANIMATION_NAME = 'healSpinAnim';

/** 生命回复掉落物入场动画名称 */
const HEAL_IN_ANIMATION_NAME = 'healInAnim';

/** 生命回复掉落物拾取动画名称 */
const HEAL_PICKUP_ANIMATION_NAME = 'healPickupAnim';

/** Boss 掉落金色光柱特效对象池键名 */
const BOSS_DROP_GOLD_LINE_POOL_KEY = 'bossDropGoldLine';

/** 获取物品对应的掉落对象池键名 */
export function getDropItemPoolKey(itemRuntime: ItemRuntime) {
    if (!itemRuntime.isSpecialDrop) {
        return 'dropItem';
    }
    return `dropItem_special_${itemRuntime.itemId}`;
}

/** 掉落物初始化参数 */
export interface DropItemInitData {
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

@ccclass('DropItem')
export class DropItem extends BaseWindow {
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

    /** 对象池键名 */
    private _poolKey: string = 'dropItem';

    /** 物品图片组件 */
    private _itemSprite: Sprite = null;

    /** 特殊掉落物循环动画组件 */
    private _specialDropAnimation: Animation = null;

    /** 当前是否为特殊生命回复掉落物 */
    private _isSpecialHealDrop: boolean = false;

    /** 当前掉落物视觉是否因离屏裁剪而隐藏 */
    private _isVisualCulled: boolean = false;

    /** Boss 掉落金色光柱特效节点 */
    private _bossDropGoldLineNode: Node = null;

    /** Boss 掉落金色光柱加载版本 */
    private _bossDropGoldLineLoadVersion: number = 0;

    /** 生命回复拾取动画结束回调 */
    private _healPickupFinishedCallback: (() => void) | null = null;

    /** 生命回复入场动画结束回调 */
    private _healInFinishedCallback: (() => void) | null = null;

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

    /** Boss 散落路径点世界坐标缓存 */
    private _bossScatterPathWorldPosition: Vec3 = new Vec3();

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
    }

    public initUI(data?: any) {
        super.initUI();
        this.node.active = true;
        this.setVisualCulled(false);
        this.registerPauseListener();
        const initData = data as DropItemInitData;
        this.resetRuntimeState();
        this.initDropData(initData);
        this.refreshBossDropGoldLine();
        this.playSpawnAnimation(initData.spawnDelaySec);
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
        this.node.getChildByName('img').active = !isVisualCulled;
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
        this.playPickupFlightAnimation(this._pickupStartLocalPosition, heroNode, () => {
            pickupCallback();
            finishCallback();
        });
    }

    /** 播放特殊生命回复掉落物的拾取动画 */
    public playSpecialHealPickupAnimation(finishCallback: () => void) {
        if (!this._isSpecialHealDrop) {
            throw new Error('[DropItem] 非特殊生命回复掉落物不能播放生命拾取动画');
        }
        this.setVisualCulled(false);
        Tween.stopAllByTarget(this.node);
        this.playHealPickupAnimation(finishCallback);
    }

    /** 回收到对象池 */
    public recycleSelf() {
        this.recycleBossDropGoldLine();
        app.combatData.dropRegistrySystem.unregisterDropByNode(this.node);
        app.objectPoolManager.recycle(this._poolKey, this.node);
    }

    /** 初始化掉落运行时数据 */
    private initDropData(initData: DropItemInitData) {
        this._itemId = initData.itemId | 0;
        this._count = initData.count | 0;
        /** 目标物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(this._itemId);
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
        if (itemRuntime.dropDuration === -1) {
            this._autoRecycleDelaySec = 0;
            this._countsTowardGlobalActiveLimit = false;
        } else if (itemRuntime.dropDuration > 0) {
            this._autoRecycleDelaySec = itemRuntime.dropDuration;
        }
        this._spawnWorldPosition.set(initData.spawnWorldPosition);
        this._targetWorldPosition.set(initData.targetWorldPosition);

        this._poolKey = getDropItemPoolKey(itemRuntime);
        this._isSpecialHealDrop = itemRuntime.isSpecialDrop && itemRuntime.itemType === 'heal';
        if (itemRuntime.isSpecialDrop) {
            const specialDropAnimation = this.ensureSpecialDropAnimation();
            if (!this._isSpecialHealDrop) {
                specialDropAnimation.play();
            }
        } else {
            this.ensureItemSprite().spriteFrame = itemRuntime.spriteFrame;
            this.resetChildLocalPosition();
        }

        this.node.setScale(this._defaultScale);
        this.node.setRotationFromEuler(0, 0, 0);
        this.node.setWorldPosition(this._spawnWorldPosition);
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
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
        if (this._isBossDrop) {
            this.clampBossScatterLocalPosition(this._apexLocalPosition);
            this.clampBossScatterLocalPosition(this._overshootLocalPosition);
        }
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
                    this.playHealInAnimation(() => {
                        this.ensureSpecialDropAnimation().play(HEAL_SPIN_ANIMATION_NAME);
                        this.registerDropAtTargetPosition();
                    });
                    return;
                }
                this.registerDropAtTargetPosition();
            })
            .start();
    }

    /** 将 Boss 掉落散布路径点限制在活动区域内 */
    private clampBossScatterLocalPosition(localPosition: Vec3) {
        /** 掉落物所在世界根节点 */
        const parentNode = this.node.parent;
        Vec3.transformMat4(this._bossScatterPathWorldPosition, localPosition, parentNode.worldMatrix);
        clampWorldPositionInsidePolygon(
            this._bossScatterPathWorldPosition,
            app.combatData.bossArenaWorldPointList,
            this._bossScatterPathWorldPosition,
        );
        parentNode.inverseTransformPoint(localPosition, this._bossScatterPathWorldPosition);
    }

    /** 在落点注册掉落物 */
    private registerDropAtTargetPosition() {
        app.combatData.dropRegistrySystem.registerDrop(
            this.node,
            this._itemId,
            this._count,
            this,
        );
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 按掉落来源刷新 Boss 金色光柱特效 */
    private refreshBossDropGoldLine() {
        this.views['goldLine'].active = this._isBossDrop;
        if (!this._isBossDrop) {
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
        goldLineNode.active = true;
        goldLineNode.setPosition(0, 0, 0);
        goldLineNode.getComponent(Animation).play();
        this._bossDropGoldLineNode = goldLineNode;
    }

    /** 回收 Boss 掉落金色光柱特效 */
    private recycleBossDropGoldLine() {
        this._bossDropGoldLineLoadVersion += 1;
        if (!this._isBossDrop && this._bossDropGoldLineNode === null) {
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
        Tween.stopAllByTarget(this.node);
        this.recycleBossDropGoldLine();
        this._dropId = 0;
        this._itemId = 0;
        this._isBossDrop = false;
        this._count = 0;
        this._experienceMultiplier = 1;
        this._autoRecycleDelaySec = 10;
        this._countsTowardGlobalActiveLimit = true;
        this._poolKey = 'dropItem';
        this._isSpecialHealDrop = false;
        this.clearHealPickupFinishedCallback();
        this._healPickupFinishedCallback = null;
        this.clearHealInFinishedCallback();
        this._healInFinishedCallback = null;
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
        this._itemSprite = this.node.getChildByName('img').getComponent(Sprite);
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

    /** 播放生命回复掉落物拾取动画 */
    private playHealPickupAnimation(finishCallback: () => void) {
        const specialDropAnimation = this.ensureSpecialDropAnimation();
        this.clearHealPickupFinishedCallback();
        this._healPickupFinishedCallback = finishCallback;
        specialDropAnimation.on(Animation.EventType.FINISHED, this.onHealPickupAnimationFinished, this);
        specialDropAnimation.play(HEAL_PICKUP_ANIMATION_NAME);
    }

    /** 播放生命回复掉落物入场动画 */
    private playHealInAnimation(finishCallback: () => void) {
        const specialDropAnimation = this.ensureSpecialDropAnimation();
        this.clearHealInFinishedCallback();
        this._healInFinishedCallback = finishCallback;
        specialDropAnimation.on(Animation.EventType.FINISHED, this.onHealInAnimationFinished, this);
        specialDropAnimation.play(HEAL_IN_ANIMATION_NAME);
    }

    /** 生命回复掉落物入场动画结束 */
    private onHealInAnimationFinished() {
        const finishCallback = this._healInFinishedCallback;
        this.clearHealInFinishedCallback();
        this._healInFinishedCallback = null;
        if (finishCallback === null) {
            return;
        }
        finishCallback();
    }

    /** 生命回复掉落物拾取动画结束 */
    private onHealPickupAnimationFinished() {
        const finishCallback = this._healPickupFinishedCallback;
        this.clearHealPickupFinishedCallback();
        this._healPickupFinishedCallback = null;
        if (finishCallback === null) {
            return;
        }
        finishCallback();
    }

    /** 清理生命回复拾取动画结束回调 */
    private clearHealPickupFinishedCallback() {
        if (this._specialDropAnimation !== null) {
            this._specialDropAnimation.off(Animation.EventType.FINISHED, this.onHealPickupAnimationFinished, this);
        }
    }

    /** 清理生命回复入场动画结束回调 */
    private clearHealInFinishedCallback() {
        if (this._specialDropAnimation !== null) {
            this._specialDropAnimation.off(Animation.EventType.FINISHED, this.onHealInAnimationFinished, this);
        }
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
