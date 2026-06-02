import { _decorator, Color, Node, UITransform, Vec3, Sprite } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

export enum HpBarType {
    PLAYER = 1,
    ENEMY = 2,
}

@ccclass('HpBar')
export class HpBar extends BaseWindow {
    /** 跟随目标 */
    private _target: Node | null = null;

    /** 最大血量 */
    private _maxHp: number = 1;

    /** 当前血量 */
    private _curHp: number = 1;

    /** 跟随偏移 */
    private _offset: Vec3 = new Vec3(0, 80, 0);

    /** 血条类型 */
    private _type: HpBarType = HpBarType.ENEMY;

    constructor() {
        super();

        this.views["bg"] = null;
        this.views["fill"] = null;
    }

    public initUI(data?: {
        target?: Node,
        type?: HpBarType,
        maxHp?: number,
        curHp?: number,
    }): void {
        super.initUI();

        this._target = data?.target || null;
        this._type = data?.type ?? HpBarType.ENEMY;
        this._maxHp = Math.max(1, data?.maxHp ?? 1);
        this._curHp = Math.max(0, data?.curHp ?? this._maxHp);
        this._offset = this._getDefaultOffset(this._type);
        this.addListener();
    }

    public addListener() {
        this._applyStyle();
        this.refreshHp(this._curHp, this._maxHp);
    }

    /**
     * 绑定目标
     */
    public bind(target: Node, type: HpBarType, maxHp: number, curHp?: number) {
        this._target = target;
        this._type = type;
        this._maxHp = Math.max(1, maxHp);
        this._curHp = Math.max(0, curHp ?? maxHp);
        this._offset = this._getDefaultOffset(type);
;
        this._applyStyle();
        this.refreshHp(this._curHp, this._maxHp);

        this.node.active = true;
    }

    /**
     * 刷新血量
     */
    public refreshHp(curHp: number, maxHp?: number) {
        if (maxHp !== undefined) {
            this._maxHp = Math.max(1, maxHp);
        }

        this._curHp = Math.max(0, Math.min(curHp, this._maxHp));

        const ratio = this._curHp / this._maxHp;

        const sprite = this.views["fill"].getComponent(Sprite);
        sprite.fillRange = ratio;
    }

    /**
     * 设置跟随偏移
     */
    public setOffset(offset: Vec3) {
        this._offset = offset;
    }

    /**
     * 每帧跟随目标
     */
    protected update(dt: number): void {
        if (!this._target || !this._target.isValid) {
            this.hide();
            return;
        }

        const targetWorldPos = this._target.worldPosition;
        this.node.setWorldPosition(
            targetWorldPos.x + this._offset.x,
            targetWorldPos.y + this._offset.y,
            targetWorldPos.z + this._offset.z
        );
    }

    /**
     * 隐藏血条
     */
    public hide() {
        this._target = null;
        this.node.active = false;
    }

    /**
     * 回收前重置
     */
    public reset() {
        this._target = null;
        this._curHp = 1;
        this._maxHp = 1;
        this.node.active = false;
    }

    /**
     * 根据类型应用样式
     */
    private _applyStyle() {
        const fill = this.views["fill"] as Node;
        const sprite = fill?.getComponent(Sprite);

        if (!sprite) {
            return;
        }

        switch (this._type) {
            case HpBarType.PLAYER:
                sprite.color = new Color(0, 255, 0, 255);
                break;

            case HpBarType.ENEMY:
                sprite.color = new Color(255, 0, 0, 255);
                break;
        }
    }

    /**
     * 默认偏移
     */
    private _getDefaultOffset(type: HpBarType): Vec3 {
        switch (type) {
            case HpBarType.PLAYER:
                return new Vec3(0, 90, 0);

            case HpBarType.ENEMY:
                return new Vec3(0, 70, 0);

            default:
                return new Vec3(0, 70, 0);
        }
    }
}