import { _decorator, Sprite, Tween, tween } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import app from '../../../../app';

const { ccclass } = _decorator;

/** Boss 血条初始化参数 */
interface BossHpBarInitData {
    /** Boss 当前血量 */
    curHp: number;

    /** Boss 最大血量 */
    maxHp: number;
}

/** Boss 顶部血条组件 */
@ccclass('BossHpBar')
export class BossHpBar extends BaseWindow {
    /** 实时血条填充精灵 */
    private _barSprite: Sprite = null;

    /** 延迟血条填充精灵 */
    private _delayBarSprite: Sprite = null;

    /** 当前最大血量 */
    private _maxHp: number = 1;

    /** 延迟血条开始追赶前的停顿时长 */
    private _delayTweenStartDelay: number = 0.1;

    /** 延迟血条追赶过渡时长 */
    private _delayTweenDuration: number = 0.24;

    /** 实时血条显示进度代理 */
    private _barProgress: { value: number } = { value: 1 };

    /** 延迟血条显示进度代理 */
    private _delayBarProgress: { value: number } = { value: 1 };

    constructor() {
        super();
        this.views['bar'] = null;
        this.views['delayBar'] = null;
    }

    public initUI(data?: BossHpBarInitData) {
        super.initUI();
        this.node.active = true;
        this._barSprite = this.views['bar'].getComponent(Sprite);
        this._delayBarSprite = this.views['delayBar'].getComponent(Sprite);
        this.applyHpImmediately(data.curHp, data.maxHp);
    }

    /** 刷新 Boss 血量显示 */
    public refreshHp(curHp: number, maxHp: number) {
        this._maxHp = Math.max(1, maxHp);
        const safeCurHp = Math.max(0, Math.min(curHp, this._maxHp));
        const targetFillRange = safeCurHp / this._maxHp;
        if (targetFillRange >= this._barProgress.value) {
            this.applyFillRangeImmediately(targetFillRange);
            this.applyDelayFillRangeImmediately(targetFillRange);
            return;
        }

        this.applyFillRangeImmediately(targetFillRange);
        Tween.stopAllByTarget(this._delayBarProgress);
        tween(this._delayBarProgress)
            .delay(this._delayTweenStartDelay)
            .to(this._delayTweenDuration, { value: targetFillRange }, {
                onUpdate: () => {
                    this._delayBarSprite.fillRange = this._delayBarProgress.value;
                },
            })
            .start();
    }

    /** 回收 Boss 血条节点 */
    public recycleSelf() {
        Tween.stopAllByTarget(this._barProgress);
        Tween.stopAllByTarget(this._delayBarProgress);
        this._barProgress.value = 0;
        this._delayBarProgress.value = 0;
        this._barSprite.fillRange = 0;
        this._delayBarSprite.fillRange = 0;
        app.objectPoolManager.recycle('bossHp', this.node);
    }

    /** 立即应用血量显示 */
    private applyHpImmediately(curHp: number, maxHp: number) {
        this._maxHp = Math.max(1, maxHp);
        const safeCurHp = Math.max(0, Math.min(curHp, this._maxHp));
        const fillRange = safeCurHp / this._maxHp;
        this.applyFillRangeImmediately(fillRange);
        this.applyDelayFillRangeImmediately(fillRange);
    }

    /** 立即设置实时血条进度 */
    private applyFillRangeImmediately(fillRange: number) {
        Tween.stopAllByTarget(this._barProgress);
        this._barProgress.value = fillRange;
        this._barSprite.fillRange = fillRange;
    }

    /** 立即设置延迟血条进度 */
    private applyDelayFillRangeImmediately(fillRange: number) {
        Tween.stopAllByTarget(this._delayBarProgress);
        this._delayBarProgress.value = fillRange;
        this._delayBarSprite.fillRange = fillRange;
    }
}
