import { _decorator, Node } from 'cc';
import { getEnemySkillConfig } from '../../../../entity/unit/enemySkillConfig';
import { BaseEnemySkill } from './baseEnemySkill';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;

/** 环形低速弹幕，只复用直线弹丸，不改变波纹齐射的矩形伤害。 */
@ccclass('RadialBarrage')
export class RadialBarrage extends BaseEnemySkill {
    /** 每轮弹丸数量 */
    public configProjectileCount = 12;
    /** 弹丸飞行速度 */
    public configProjectileSpeed = 100;
    /** 发射扇形总夹角，三百六十表示环形 */
    public configProjectileAngle = 360;
    /** 独立弹丸射程，零表示沿用弹丸表 */
    public configProjectileRange = 0;
    /** 弹丸资源编号，二为普通弹，三为大弹 */
    public configBulletId = 2;
    /** 本次施法锁定的瞄准角度 */
    private _aimAngle = 0;
    /** 发射轮数 */
    public configRounds = 1;
    /** 轮次间隔 */
    public configRoundInterval = 1;
    /** 当前是否正在施法 */
    private _casting = false;
    /** 当前是否正在等待对象池弹丸 */
    private _emitting = false;
    /** 本次施法版本 */
    private _version = 0;
    /** 下一轮等待时间 */
    private _remaining = 0;
    /** 已发射轮数 */
    private _round = 0;
    /** 施法结果回调 */
    private _resolve: ((completed: boolean) => void) = null;

    public initializeEnemySkillConfig(skillId: number) {
        this.configSkillId = skillId;
    }

    public get isCasting() {
        return this._casting;
    }

    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown = false) {
        if (this._casting || !this.canStartSkill(ignoreCooldown)) return Promise.resolve(false);
        this.validateBaseConfig('RadialBarrage');
        if (!Number.isInteger(this.configProjectileCount) || this.configProjectileCount < 1 || this.configProjectileCount > 24
            || !Number.isInteger(this.configRounds) || this.configRounds < 1 || this.configRounds > 3
            || this.configProjectileSpeed <= 0 || this.configRoundInterval <= 0) {
            throw new Error('[RadialBarrage] 弹幕参数超出配置与性能边界');
        }
        this._casting = true;
        this._aimAngle = Math.atan2(targetNode.worldPosition.y - this.node.worldPosition.y,
            targetNode.worldPosition.x - this.node.worldPosition.x);
        this.resetTriggeredFinishState();
        this._version += 1;
        this._round = 0;
        this._remaining = this.readReactionDuration('RadialBarrage', reactionSeconds);
        this.lockSkillState();
        return new Promise<boolean>(resolve => { this._resolve = resolve; });
    }

    public cancelSkill() {
        this.invalidateBarrage();
        this.finish(false);
    }

    protected update(deltaTime: number) {
        super.update(deltaTime);
        if (!this._casting || this.shouldPauseSkillUpdate()) return;
        this.updateTriggeredStateLock(deltaTime);
        if (this._round >= this.configRounds) {
            if (this.shouldFinalizePendingTriggeredFinish()) this.finish(true);
            return;
        }
        if (this._emitting) return;
        this._remaining -= deltaTime;
        if (this._remaining > 0) return;
        this._emitting = true;
        /** 异步失败只结束所属施法，不取消对象池复用后的新施法。 */
        const version = this._version;
        this.emitRound(version).catch(error => {
            if (version === this._version) this.finish(false);
            console.error('[RadialBarrage] 环形弹丸生成失败', error);
        });
    }

    /** 多轮偏移半个角间距，伤害与阵营继续由已有弹丸结算。 */
    private async emitRound(version: number) {
        this.playTriggeredStageAnimation();
        this.startTriggeredStateLock();
        await this.emitBarrage(getEnemySkillConfig(this.configSkillId, this.configLevel).row,
            this.node.worldPosition, 1, this.configProjectileAngle === 360
                ? (this._round % 2) * Math.PI / this.configProjectileCount : this._aimAngle);
        if (version !== this._version) return;
        this._round += 1;
        this._emitting = false;
        if (this._round >= this.configRounds) this.finish(true);
        else this._remaining = this.configRoundInterval;
    }

    /** 所有结束路径统一解锁并结算单位内置冷却。 */
    private finish(completed: boolean) {
        if (completed && this.requestTriggeredStateLockedFinish(true)) return;
        this.resetTriggeredFinishState();
        this._version += 1;
        this._casting = false;
        this._emitting = false;
        this.unlockSkillState();
        this.consumeCooldownOnCompleted(completed);
        /** 本次施法等待方 */
        const resolve = this._resolve;
        this._resolve = null;
        if (resolve !== null) resolve(completed);
    }
}
