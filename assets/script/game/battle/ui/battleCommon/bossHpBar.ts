import { _decorator, Sprite } from 'cc';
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
    /** 血条填充精灵 */
    private _barSprite: Sprite = null;

    /** 当前最大血量 */
    private _maxHp: number = 1;

    constructor() {
        super();
        this.views['bar'] = null;
    }

    public initUI(data?: BossHpBarInitData) {
        super.initUI();
        this._barSprite = this.views['bar'].getComponent(Sprite);
        this.refreshHp(data.curHp, data.maxHp);
    }

    /** 刷新 Boss 血量显示 */
    public refreshHp(curHp: number, maxHp: number) {
        this._maxHp = Math.max(1, maxHp);
        const safeCurHp = Math.max(0, Math.min(curHp, this._maxHp));
        this._barSprite.fillRange = safeCurHp / this._maxHp;
    }

    /** 回收 Boss 血条节点 */
    public recycleSelf() {
        this._barSprite.fillRange = 0;
        app.objectPoolManager.recycle('bossHp', this.node);
    }
}
