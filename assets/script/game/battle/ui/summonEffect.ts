import { _decorator, Animation, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BattlePauseReason } from '../systems/battlePauseSystem';
import { BaseWindow } from '../../../framework/base/baseWindow';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 统一召唤特效初始化参数 */
interface SummonEffectData {
    /** 动画指定帧实际生成单位 */
    onSummon: () => Promise<void>;
}

/** 播放一次召唤特效，在动画事件帧生成单位，结束后回收。 */
@ccclass('SummonEffect')
export class SummonEffect extends BaseWindow {
    /** 特效根节点上的动画组件 */
    private _animation: Animation = null;
    /** 本次播放尚未触发的召唤回调 */
    private _onSummon: (() => Promise<void>) = null;

    /** 玩家和敌方召唤共用同一特效入口，坐标固定在本次召唤位置。 */
    public static async play(position: Vec3, onSummon: () => Promise<void>) {
        await app.objectPoolManager.spawnAndInit('summonEffect', { onSummon },
            app.combatData.worldRoot.effectRoot, position);
    }

    public initUI(data: SummonEffectData) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data: SummonEffectData) {
        // 对象池回收会禁用节点，每次出池先激活再播放动画。
        this.node.active = true;
        this._onSummon = data.onSummon;
        this._animation = this.node.getComponent(Animation);
        this._animation.off(Animation.EventType.FINISHED, this.onFinished, this);
        this._animation.on(Animation.EventType.FINISHED, this.onFinished, this);
        app.notification.on(AppEventType.GAME_PAUSE, this.pauseAnimation, this);
        app.notification.on(AppEventType.GAME_START, this.resumeAnimation, this);
        this._animation.play();
        if (!app.commonModel.gameStatus) this.pauseAnimation();
    }

    /** 动画事件：每次播放只允许生成一次，重复事件不重复召唤。 */
    public summonStart() {
        if (this._onSummon === null) return;
        /** 先消费回调，避免异步生成期间重复触发 */
        const onSummon = this._onSummon;
        this._onSummon = null;
        onSummon().catch(error => console.error('[SummonEffect] 动画回调生成单位失败', error));
    }

    /** 动画必须通过指定事件帧召唤，不在结束时补生成。 */
    private onFinished() {
        /** 动画是否遗漏召唤事件 */
        const missingSummonEvent = this._onSummon !== null;
        this._animation.off(Animation.EventType.FINISHED, this.onFinished, this);
        this._animation.stop();
        app.objectPoolManager.recycle('summonEffect', this.node);
        if (missingSummonEvent) throw new Error('[SummonEffect] 动画结束前未触发 summonStart');
    }

    private pauseAnimation() {
        if (app.combatData.mapId === 0 && app.combatData.battlePauseSystem.hasOnlyReason(BattlePauseReason.NOVICE)) return;
        this._animation.pause();
    }

    private resumeAnimation() {
        this._animation.resume();
    }

    /** 回收或场景销毁时释放未触发的召唤及暂停事件。 */
    protected onDisable() {
        this._onSummon = null;
        app.notification.off(AppEventType.GAME_PAUSE, this.pauseAnimation, this);
        app.notification.off(AppEventType.GAME_START, this.resumeAnimation, this);
    }
}
