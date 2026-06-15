import { _decorator, Animation, Vec3 } from 'cc';
import type { EffectRuntime } from '../../../cfg/effectRuntimeData';
import type { EffectApplyContext } from '../../battle/systems/battleEffectSystem/battleEffectSystem';
import type { Node } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import type { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';

const { ccclass } = _decorator;

@ccclass('bulletBase')
export class bulletBase extends BaseWindow {
    /** 对象池键名 */
    public poolKey: string = '';

    /** 飞行距离 */
    public flyDistance: number = 0;

    /** 弹丸伤害 */
    public attack: number = 0;

    /** 暴击率 */
    public critRate: number = 0;

    /** 暴击伤害 */
    public critDamage: number = 0;

    /** 飞行速度 */
    public flySpeed: number = 0;

    /** 命中判定半径 */
    public hitRadius: number = 0;

    /** 技能命中配置编号，0 表示使用普通弹丸判定 */
    public skillHitId: number = 0;

    /** 范围伤害半径 */
    public damageRange: number = 0;

    /** 技能 rect 命中最终长度快照，0 表示沿用命中配置 */
    public skillHitLength: number = 0;

    /** 技能 rect 命中最终宽度快照，0 表示沿用命中配置 */
    public skillHitWidth: number = 0;

    /** 技能 circle 命中最终半径快照，0 表示沿用命中配置 */
    public skillHitRadius: number = 0;

    /** 技能效果列表，为空表示沿用普通弹丸伤害逻辑 */
    public skillEffectList: EffectRuntime[] | null = null;

    /** 技能效果上下文 */
    public skillEffectContext: EffectApplyContext | null = null;

    /** 弹丸施法者节点 */
    public casterNode: Node | null = null;

    /** 导弹锁定目标节点 */
    public targetNode: Node | null = null;

    /** 导弹目标世界坐标缓存 */
    public targetWorldPosition: Vec3 = new Vec3();

    /** 缓存飞行动画组件 */
    public flyAnim: Animation = null;

    /** 缓存爆炸动画组件 */
    public boomAnim: Animation = null;

    /** 是否初始化完成 */
    public isInit: boolean = false;

    /** 当前是否处于暂停状态 */
    protected _isPaused: boolean = false;

    /** 是否已经注册暂停事件 */
    private _isPauseListenerRegistered: boolean = false;

    public initUI(data?: unknown): void {
        super.initUI();
        this._registerPauseListener();
    }

    /**
     * 写入导弹目标数据
     * @param targetNode 导弹锁定目标节点
     * @param targetWorldPosition 导弹目标世界坐标
     */
    public setTargetData(targetNode: Node | null, targetWorldPosition: Vec3) {
        this.targetNode = targetNode;
        this.targetWorldPosition.set(targetWorldPosition);
    }

    /** 注册暂停恢复事件 */
    private _registerPauseListener() {
        this._isPaused = !app.commonModel.gameStatus;
        if (this._isPauseListenerRegistered) {
            this._syncBulletAnimationPauseState();
            return;
        }

        app.notification.on(AppEventType.GAME_PAUSE, this._onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this._onGameStart, this);
        this._isPauseListenerRegistered = true;
        this._syncBulletAnimationPauseState();
    }

    /** 游戏暂停 */
    private _onGamePause() {
        this._isPaused = true;
        this._syncBulletAnimationPauseState();
    }

    /** 游戏恢复 */
    private _onGameStart() {
        this._isPaused = false;
        this._syncBulletAnimationPauseState();
    }

    /** 同步弹丸动画暂停状态 */
    protected _syncBulletAnimationPauseState() {
        if (this.flyAnim) {
            if (this._isPaused) {
                this.flyAnim.pause();
            } else {
                this.flyAnim.resume();
            }
        }

        if (this.boomAnim) {
            if (this._isPaused) {
                this.boomAnim.pause();
            } else {
                this.boomAnim.resume();
            }
        }
    }

    /** 判断当前目标是否仍可接受本次弹丸结算 */
    protected canApplyDamageToRuntime(runtime: BattleUnitRuntime) {
        if (!runtime) {
            return false;
        }
        const currentRuntime = app.combatData.unitRegistrySystem.getUnit(runtime.unitId);
        if (currentRuntime !== runtime) {
            return false;
        }
        if (runtime.stats === null || runtime.stats === undefined) {
            return false;
        }

        const rawIsDead = (runtime.stats as { isDead?: unknown }).isDead;
        if (typeof rawIsDead !== 'boolean') {
            throw new Error(`[bulletBase] 目标数值脚本缺少 isDead 状态: unitId=${runtime.unitId}, node=${runtime.node.name}`);
        }
        return !rawIsDead;
    }
}
