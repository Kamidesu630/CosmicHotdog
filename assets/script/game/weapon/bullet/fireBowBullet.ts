import { _decorator, Vec3 } from 'cc';
import app from '../../../app';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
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

    protected onBulletHitTarget(runtime: BattleUnitRuntime) {
        if (this.onHitCreateDotArea === null) {
            throw new Error(`[FireBowBullet] 命中火圈回调未设置: node=${this.node.name}`);
        }

        if (runtime.damagePos !== null) {
            runtime.damagePos.getWorldPosition(this._hitWorldPosition);
        }
        else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(runtime.node, this._hitWorldPosition);
        }
        this.onHitCreateDotArea(this._hitWorldPosition);
    }
}
