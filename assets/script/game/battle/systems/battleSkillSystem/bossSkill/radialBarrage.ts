import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../../../app';
import { PrimaryBullet } from '../../../../weapon/bullet/primaryBullet';
import { UnitController } from '../../../../entity/unit/unitController';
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
        this.resetTriggeredFinishState();
        this._version += 1;
        this._round = 0;
        this._remaining = this.readReactionDuration('RadialBarrage', reactionSeconds);
        this.lockSkillState();
        return new Promise<boolean>(resolve => { this._resolve = resolve; });
    }

    public cancelSkill() {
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
        /** 当前施法者 */
        const controller = this.node.getComponent(UnitController);
        /** 当前战斗注册表，用于跨帧隔离 */
        const registry = app.combatData.unitRegistrySystem;
        /** 本轮发射中心快照 */
        const center = this.node.worldPosition.clone();
        /** Boss 专用直线弹丸资源，资源和命中参数由子弹表第二行提供 */
        const row = app.dataConfig.getTable<Record<string, { key: string; hitKey: string; flyDistance: number; hitRadius: number }>>('bulletData')['2'];
        /** 锁定本轮伤害，避免异步期间读取回收后的施法者 */
        const damage = this.buildScaledSkillDamage(this.configDamage);
        /** 锁定本轮阵营 */
        const campId = controller.campId;
        for (let index = 0; index < this.configProjectileCount; index++) {
            /** 当前弹丸节点 */
            const bulletNode = await app.objectPoolManager.spawnAndInit(row.key, null, app.combatData.worldRoot.bulletRoot, center);
            if (version !== this._version || registry !== app.combatData.unitRegistrySystem) {
                app.objectPoolManager.recycle(row.key, bulletNode);
                return;
            }
            /** 当前弹丸角度 */
            const angle = (index + (this._round % 2) * 0.5) * Math.PI * 2 / this.configProjectileCount;
            /** 对象池已缓存的直线弹丸 */
            const bullet = app.objectPoolManager.getCachedScript<PrimaryBullet>(bulletNode);
            bullet.poolKey = row.key;
            bullet.hitEffectKey = row.hitKey;
            bullet.attack = damage;
            bullet.critRate = 0;
            bullet.critDamage = 0;
            bullet.flySpeed = this.configProjectileSpeed;
            bullet.flyDistance = row.flyDistance;
            bullet.hitRadius = row.hitRadius;
            bullet.skillHitRadius = 0;
            bullet.damageRange = 0;
            bullet.casterNode = this.node;
            bulletNode.angle = angle * 180 / Math.PI;
            bulletNode.active = true;
            bullet.initBullet(new Vec3(Math.cos(angle), Math.sin(angle), 0), campId);
        }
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
