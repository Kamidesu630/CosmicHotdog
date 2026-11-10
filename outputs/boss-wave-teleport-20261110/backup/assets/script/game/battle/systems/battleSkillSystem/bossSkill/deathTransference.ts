import { _decorator, Animation, AnimationState, Color, Node, ParticleSystem2D, Prefab, sp, Sprite, Vec3 } from 'cc';
import app from '../../../../../app';
import type { BossBrain } from '../../../../entity/unit/bossBrain';
import { getEnemySkillConfig } from '../../../../entity/unit/enemySkillConfig';
import { BaseEnemySkill } from './baseEnemySkill';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;
/** 传送粒子使用独立对象池，前后摇复用同一类资源 */
const EFFECT_POOL_KEY = 'bossDeathTransference';

/** 死亡传送：待机前摇、贴近玩家传送、待机后摇，完成后由首领大脑刷新其他技能。 */
@ccclass('DeathTransference')
export class DeathTransference extends BaseEnemySkill {
    /** 概率开始增长的距离 */
    public configTriggerDistance = 0;
    /** 概率增长到上限的距离 */
    public configGuaranteedDistance = 0;
    /** 起始触发概率，使用零至一百的百分数 */
    public configTriggerProbability = -1;
    /** 上限触发概率，使用零至一百的百分数 */
    public configMaxTriggerProbability = -1;
    /** 当前是否处于传送流程 */
    private _casting = false;
    /** 当前是否已传送并进入后摇 */
    private _transferred = false;
    /** 是否正在等待对象池返回特效 */
    private _waitingForEffect = false;
    /** 当前阶段剩余秒数 */
    private _remaining = 0;
    /** 每段施法时长 */
    private readonly _stageDuration = 1.5;
    /** 隔离取消、死亡和对象池复用后的异步请求 */
    private _version = 0;
    /** 尚未到期的粒子节点及各自剩余秒数 */
    private readonly _effects: { node: Node; remaining: number }[] = [];
    /** 每个粒子节点自生成起保留五秒 */
    private readonly _effectDuration = 5;
    /** 根节点的传送表现动画 */
    private _animation: Animation = null;
    /** 当前动画状态，由技能计时采样以保持暂停及阶段时长一致 */
    private _stageAnimation: AnimationState = null;
    /** 首领美术骨骼 */
    private _skeleton: sp.Skeleton = null;
    /** 首领脚下光效 */
    private _light: Sprite = null;
    /** 施法前骨骼颜色，取消或完成时恢复 */
    private readonly _originalSkeletonColor = new Color();
    /** 施法前光效颜色 */
    private readonly _originalLightColor = new Color();
    /** 传送落点复用缓存 */
    private readonly _landing = new Vec3();
    /** 当前施法的结果回调 */
    private _resolve: ((completed: boolean) => void) = null;

    public initializeEnemySkillConfig(skillId: number) {
        /** 资源准备会跨帧，先关闭更新，待addListener绑定施法者后再启用。 */
        this.enabled = false;
        this.configSkillId = skillId;
    }

    /** 出生阶段准备粒子资源，施法期间仅从对象池取用 */
    public async prepareEnemySkillResources() {
        /** 传送粒子预制体 */
        const prefab = await app.loadResMgr.loadAsset<Prefab>(
            'commonEnemy/prefab/deathTransference', Prefab, 'battleCommon');
        app.objectPoolManager.registerConfig(EFFECT_POOL_KEY, prefab, 1, 8);
    }

    protected addListener() {
        super.addListener();
        if (!Number.isFinite(this.configTriggerDistance) || this.configTriggerDistance < 0
            || !Number.isFinite(this.configGuaranteedDistance) || this.configGuaranteedDistance <= this.configTriggerDistance) {
            throw new Error('[DeathTransference] 传送距离阈值配置非法，上限距离必须大于起始距离');
        }
        if (!Number.isFinite(this.configTriggerProbability) || this.configTriggerProbability < 0
            || !Number.isFinite(this.configMaxTriggerProbability) || this.configMaxTriggerProbability > 100
            || this.configMaxTriggerProbability < this.configTriggerProbability) {
            throw new Error('[DeathTransference] 传送概率配置非法，概率须在零至一百之间且上限不得低于起始值');
        }
        this._animation = this.node.getComponent(Animation);
        this._skeleton = this.caster.views['enemyAnim'].getComponent(sp.Skeleton);
        this._light = this.node.getChildByName('enemy').getChildByName('light').getComponent(Sprite);
        this.consumeCooldown();
        this.enabled = true;
    }

    public get isCasting() {
        return this._casting;
    }

    /** 按配置的距离和概率端点线性增长，仅在选技时计算 */
    public getSelectionProbability(distanceSq: number) {
        if (distanceSq < this.configTriggerDistance * this.configTriggerDistance) return 0;
        /** 达到上限距离后保持上限概率 */
        const progress = Math.min(1, (Math.sqrt(distanceSq) - this.configTriggerDistance)
            / (this.configGuaranteedDistance - this.configTriggerDistance));
        return (this.configTriggerProbability
            + (this.configMaxTriggerProbability - this.configTriggerProbability) * progress) / 100;
    }

    /** 白天无仇恨及过场期间不推进首次冷却 */
    protected shouldPauseSkillUpdate() {
        return super.shouldPauseSkillUpdate() || !(this.caster.unitBrain as BossBrain).hasHatred
            || app.combatData.isBattleTransitionPlaying;
    }

    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown = false) {
        if (this._casting || !this.canStartSkill(ignoreCooldown)) return Promise.resolve(false);
        this._casting = true;
        this._transferred = false;
        this._version += 1;
        this._originalSkeletonColor.set(this._skeleton.color);
        this._originalLightColor.set(this._light.color);
        this.lockSkillState();
        this.caster.unitAnimation.playIdleAnimation();
        this.enabled = true;
        /** 先登记回调，确保资源失败时也能完成本次调用 */
        const result = new Promise<boolean>(resolve => { this._resolve = resolve; });
        // 每次成功开始施法仅播放一次笑声，后摇不重复播放。
        app.audioMgr.playBossLaughClip();
        this.startStage('deathTransferenceInAnim');
        return result;
    }

    public cancelSkill() {
        this.invalidateBarrage();
        this.finish(false);
        this.enabled = false;
    }

    protected update(deltaTime: number) {
        if (this.shouldPauseSkillUpdate()) return;
        super.update(deltaTime);
        for (let index = this._effects.length - 1; index >= 0; index--) {
            this._effects[index].remaining -= deltaTime;
            if (this._effects[index].remaining <= 0) this.recycleEffect(index);
        }
        if (!this._casting) {
            if (this._effects.length === 0 && this.isSkillReady()) this.enabled = false;
            return;
        }
        if (this._waitingForEffect) return;
        this._remaining = Math.max(0, this._remaining - deltaTime);
        this._stageAnimation.time = (1 - this._remaining / this._stageDuration) * this._stageAnimation.duration;
        this._stageAnimation.sample();
        if (this._remaining > 0) return;
        if (this._transferred) {
            /** 复用首领当前环形弹幕等级，后摇结束立即额外发射一轮 */
            const barrage = this.node.getComponents(BaseEnemySkill).find(skill => skill.configSkillId === 108);
            this.emitBarrage(getEnemySkillConfig(108, barrage.configLevel).row, this.node.worldPosition)
                .catch(error => console.error('[DeathTransference] 后摇环形弹幕生成失败', error));
            this.finish(true);
            return;
        }
        this.transferToHero();
        this._transferred = true;
        this.caster.unitAnimation.playIdleAnimation();
        this.startStage('deathTransferenceOutAnim');
    }

    /** 有摇杆输入时落在玩家前方两百处，无输入时沿用圆内随机落点 */
    private transferToHero() {
        /** 传送发生时的玩家位置，前摇期间仍允许玩家移动 */
        const center = app.combatData.heroData.node.worldPosition;
        /** 当前摇杆方向与力度，不使用松手后保留的历史移动方向 */
        const input = app.combatData.joystickData.joystickRawDir;
        /** 与玩家移动一致的有效输入判定 */
        const inputLengthSq = input.lengthSqr();
        if (inputLengthSq > 0.01 * 0.01) {
            /** 归一化后固定前移两百，避免摇杆力度影响落点距离 */
            const scale = 200 / Math.sqrt(inputLengthSq);
            this._landing.set(center.x + input.x * scale, center.y + input.y * scale, this.node.worldPosition.z);
        } else {
            /** 无有效输入时随机选择落点方向 */
            const angle = Math.random() * Math.PI * 2;
            /** 平方根采样保证圆内面积均匀 */
            const radius = Math.sqrt(Math.random()) * 200;
            this._landing.set(center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius, this.node.worldPosition.z);
        }
        this.caster.unitMove.teleportToWorldPosition(this._landing);
    }

    /** 异步阶段异常显式记录并释放行为锁，不影响复用后的新施法 */
    private startStage(animationName: string) {
        /** 当前施法版本 */
        const version = this._version;
        this._waitingForEffect = true;
        this.showStageEffect(animationName, version).catch(error => {
            if (version === this._version) this.finish(false);
            console.error('[DeathTransference] 传送表现启动失败', error);
        });
    }

    /** 每段开始时重启粒子，迟到的旧请求仅回池 */
    private async showStageEffect(animationName: string, version: number) {
        /** 当前战斗实例 */
        const registry = app.combatData.unitRegistrySystem;
        /** 当前阶段的粒子节点 */
        const effect = await app.objectPoolManager.spawnAndInit(EFFECT_POOL_KEY, undefined, this.caster.views['body']);
        if (version !== this._version || registry !== app.combatData.unitRegistrySystem) {
            app.objectPoolManager.recycle(EFFECT_POOL_KEY, effect);
            return;
        }
        this._effects.push({ node: effect, remaining: this._effectDuration });
        effect.setPosition(0, 0, 0);
        effect.active = true;
        effect.getChildByName('particle').getComponent(ParticleSystem2D).resetSystem();
        this._animation.play(animationName);
        this._stageAnimation = this._animation.getState(animationName);
        this._stageAnimation.speed = 0;
        this._stageAnimation.time = 0;
        this._stageAnimation.sample();
        this._remaining = this._stageDuration;
        this._waitingForEffect = false;
    }

    /** 粒子到期或技能取消时回收对应节点 */
    private recycleEffect(index: number) {
        /** 本次需要回收的粒子节点 */
        const effect = this._effects[index].node;
        effect.getChildByName('particle').getComponent(ParticleSystem2D).stopSystem();
        app.objectPoolManager.recycle(EFFECT_POOL_KEY, effect);
        this._effects.splice(index, 1);
    }

    /** 正常完成保留粒子至五秒，取消、死亡和回收立即清理 */
    private finish(completed: boolean) {
        this._version += 1;
        if (!completed) {
            while (this._effects.length > 0) this.recycleEffect(this._effects.length - 1);
        }
        if (!this._casting) return;
        this._casting = false;
        this._waitingForEffect = false;
        if (this._stageAnimation !== null) {
            this._stageAnimation.stop();
            this._stageAnimation = null;
        }
        this._skeleton.color = this._originalSkeletonColor;
        this._light.color = this._originalLightColor;
        this.consumeCooldownOnCompleted(completed);
        this.unlockSkillState();
        /** 清空回调后再通知大脑，避免回收重入 */
        const resolve = this._resolve;
        this._resolve = null;
        resolve(completed);
    }
}
