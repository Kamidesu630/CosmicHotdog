import { _decorator, Vec3 } from 'cc';
import { PrimaryBullet } from './primaryBullet';

const { ccclass } = _decorator;

/** 火弓弹丸脚本 */
@ccclass('FireBowBullet')
export class FireBowBullet extends PrimaryBullet {
    /** 命中后生成火圈的回调 */
    public onHitCreateDotArea: ((worldPosition: Vec3) => void) | null = null;

    /** 命中点世界坐标缓存 */
    private _hitWorldPosition: Vec3 = new Vec3();

    protected onResetBulletState() {
        this.onHitCreateDotArea = null;
    }

    protected onBulletHitTarget() {
        if (this.onHitCreateDotArea === null) {
            throw new Error(`[FireBowBullet] 命中火圈回调未设置: node=${this.node.name}`);
        }

        this.node.getWorldPosition(this._hitWorldPosition);
        this.onHitCreateDotArea(this._hitWorldPosition);
    }
}
