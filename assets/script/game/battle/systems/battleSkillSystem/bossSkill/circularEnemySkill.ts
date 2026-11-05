import { _decorator, Node, Vec3 } from 'cc';
import type { BattleDangerZones } from '../../battleDangerZones';
import app from '../../../../../app';
import { CircularSkillIndicator } from '../../../ui/indicator/circularSkillIndicator';
import { BaseEnemySkill } from './baseEnemySkill';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;

/** 跟随施法者的圆形预警流程；具体效果由独立技能实现。 */
@ccclass('CircularEnemySkill')
export abstract class CircularEnemySkill extends BaseEnemySkill {
    /** 圆形作用半径 */
    public configRadius = 0;
    /** 一表示锁定目标施法时的位置，零表示跟随施法者 */
    public configAnchorTarget = 0;
    /** 当前是否仍在技能流程中 */
    private _isCasting = false;
    /** 生效前剩余读条秒数 */
    protected _castRemaining = 0;
    /** 本次读条总秒数 */
    protected _castDuration = 0;
    /** 局内冷却结束时间，空闲时无需启用逐帧更新 */
    private _cooldownUntil = 0;
    /** 异步预警所属的施法版本 */
    private _castVersion = 0;
    /** 当前圆形预警节点 */
    private _indicator: Node = null;
    /** 当前圆形预警脚本 */
    private _indicatorView: CircularSkillIndicator = null;
    /** 施法者坐标缓存 */
    protected _center = new Vec3();
    /** 本次技能完成通知 */
    private _finishResolver: ((completed: boolean) => void) = null;

    /** 召唤本身无伤害，其他圆形技能按锁定位置或施法者位置规避 */
    public collectAutoPlayDangers(zones: BattleDangerZones) {
        if (this._castRemaining > 0) {
            if (this.configAnchorTarget === 0) this.node.getWorldPosition(this._center);
            zones.circle(this._center.x, this._center.y, this.configRadius, this._castRemaining);
        }
    }

    protected addListener() {
        super.addListener();
        this.cancelSkill();
        this.validateConfig();
    }

    public get isCasting() {
        return this._isCasting;
    }

    /** 初始化三种圆形技能共有的表外表现配置 */
    public initializeEnemySkillConfig(skillId: number) {
        this.configSkillId = skillId;
        this.enableCastAnimationName = true;
        this.castAnimationName = 'idle';
        this.enableTriggeredAnimationName = true;
        this.triggeredAnimationName = 'attack';
        this.triggeredAnimationDuration = 0.5;
    }

    protected canStartSkill(ignoreCooldown: boolean) {
        return !app.combatData.battleEffectSystem.isUnitHardControlled(this.node)
            && (ignoreCooldown || app.combatData.battleTimeSystem.elapsedSeconds >= this._cooldownUntil);
    }

    protected resetCooldownState() {
        this._cooldownUntil = 0;
    }

    protected consumeCooldown() {
        this._cooldownUntil = app.combatData.battleTimeSystem.elapsedSeconds + this.configCooldownSeconds;
    }

    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown = false) {
        if (this._isCasting || !this.canStartSkill(ignoreCooldown)) return Promise.resolve(false);
        this.validateConfig();
        this._castDuration = this.readReactionDuration(this.constructor.name, reactionSeconds);
        this._castRemaining = this._castDuration;
        this._isCasting = true;
        this._castVersion += 1;
        if (this.configAnchorTarget === 1) targetNode.getWorldPosition(this._center);
        else this.node.getWorldPosition(this._center);
        this.resetTriggeredFinishState();
        this.lockSkillState();
        this.playCastStageAnimation();
        this.enabled = true;
        /** 先建立完成通知，零读条也能同步结算。 */
        const result = new Promise<boolean>(resolve => { this._finishResolver = resolve; });
        /** 捕获本次施法版本，旧资源失败不能中断后一次施法。 */
        const version = this._castVersion;
        if (this._castRemaining === 0) this.completeCast();
        else this.showWarning(version).catch(error => {
            if (version === this._castVersion) this.cancelSkill();
            console.error('[' + this.constructor.name + '] 加载施法预警失败', error);
        });
        return result;
    }

    /** 仅活跃读条与触发动作启用逐帧推进，不重复累计AI抽帧时间。 */
    protected update(deltaTime: number) {
        if (this.shouldPauseSkillUpdate()) return;
        if (this.caster.unitStats.isDead || !this.node.activeInHierarchy) {
            this.cancelSkill();
            return;
        }
        this.updateTriggeredStateLock(deltaTime);
        if (this.shouldFinalizePendingTriggeredFinish()) {
            this.finishSkill(true);
            return;
        }
        if (this._castRemaining <= 0) return;
        this._castRemaining = Math.max(0, this._castRemaining - deltaTime);
        if (this.configAnchorTarget === 0) this.node.getWorldPosition(this._center);
        if (this._indicatorView !== null) {
            this._indicatorView.setAnchorWorldPosition(this._center);
            this._indicatorView.setProgress(1 - this._castRemaining / this._castDuration);
        }
        if (this._castRemaining === 0) this.completeCast();
    }

    /** 读条结束先结算冷却，再由具体技能执行效果。 */
    private completeCast() {
        this.recycleWarning();
        this.consumeCooldown();
        this.playTriggeredStageAnimation();
        this.startTriggeredStateLock();
        try {
            this.applySkillEffect();
        } catch (error) {
            this.finishSkill(false);
            throw error;
        }
        // 自爆会同步进入死亡与回收，不能继续访问已结束的技能流程。
        if (!this._isCasting) return;
        if (!this.requestTriggeredStateLockedFinish(true)) this.finishSkill(true);
    }

    /** 特效生效、伤害或召唤由对应技能脚本负责。 */
    protected abstract applySkillEffect(): void;

    protected validateConfig() {
        this.validateBaseConfig(this.constructor.name);
        if (this.configAnchorTarget !== 0 && this.configAnchorTarget !== 1) throw new Error('[CircularEnemySkill] 预警锚点配置非法');
        if (!Number.isFinite(this.configRadius) || this.configRadius <= 0) {
            throw new Error('[' + this.constructor.name + '] 技能半径必须大于0');
        }
    }

    private async showWarning(version: number) {
        if (this.configAnchorTarget === 0) this.node.getWorldPosition(this._center);
        /** 捕获当前战斗，避免迟到资源进入新战斗。 */
        const registry = app.combatData.unitRegistrySystem;
        /** 当前读条的预警节点 */
        const indicator = await app.objectPoolManager.spawnAndInit('redCircle_1', null,
            app.combatData.worldRoot.mapRoot, this._center);
        if (version !== this._castVersion || registry !== app.combatData.unitRegistrySystem || !this.node.isValid) {
            app.objectPoolManager.recycle('redCircle_1', indicator);
            return;
        }
        this._indicator = indicator;
        this._indicatorView = app.objectPoolManager.getCachedScript<CircularSkillIndicator>(indicator);
        this._indicatorView.setRadius(this.configRadius);
        this._indicatorView.setProgress(1 - this._castRemaining / this._castDuration);
        this._indicatorView.refreshIndicator(this._center, Vec3.UP);
        indicator.active = true;
    }

    private recycleWarning() {
        this._castVersion += 1;
        if (this._indicator !== null) {
            app.objectPoolManager.recycle('redCircle_1', this._indicator);
            this._indicator = null;
            this._indicatorView = null;
        }
    }

    public cancelSkill() {
        this.finishSkill(false);
    }

    protected finishSkill(completed: boolean) {
        // 触发动作结束前仍属于施法流程，打断时撤销已结算的冷却。
        if (this._isCasting && !completed) this.resetCooldownState();
        this.enabled = false;
        this._isCasting = false;
        this._castRemaining = 0;
        this.recycleWarning();
        this.resetTriggeredFinishState();
        this.unlockSkillState();
        /** 先清引用再回调，避免回收重入重复通知。 */
        const resolve = this._finishResolver;
        this._finishResolver = null;
        if (resolve !== null) resolve(completed);
    }
}
