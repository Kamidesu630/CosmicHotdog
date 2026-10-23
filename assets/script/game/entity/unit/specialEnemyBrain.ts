import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { CircularSkillIndicator } from '../../battle/ui/indicator/circularSkillIndicator';
import { EnemyBrain } from './enemyBrain';
import { UnitStatus } from './unitStatus';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;

/** 普通特殊怪复用普通怪分帧任务，仅施法期间推进计时。 */
@ccclass('SpecialEnemyBrain')
export class SpecialEnemyBrain extends EnemyBrain {
    /** 当前怪物行为 */
    private _behavior = '';
    /** 施法剩余时间，零表示尚未开始 */
    private _castRemaining = 0;
    /** 施法总时间 */
    private _castDuration = 0;
    /** 下一次技能的剩余冷却 */
    private _cooldown = 0;
    /** 技能触发距离平方 */
    private _triggerRangeSq = 0;
    /** 技能作用半径 */
    private _radius = 0;
    /** 两次施法之间的冷却秒数 */
    private _cooldownSeconds = 0;
    /** 技能相对普通攻击的伤害倍率 */
    private _damageMultiplier = 0;
    /** 对象池生命周期与施法版本 */
    private _castVersion = 0;
    /** 预警节点，未显示时为空 */
    private _indicator: Node = null;
    /** 预警脚本 */
    private _indicatorView: CircularSkillIndicator = null;
    /** 当前施法中心 */
    private _center = new Vec3();

    public addListener() {
        this.cancelSpecialBehavior();
        super.addListener();
        this._behavior = String(this.unitController.unitData.behaviorType);
        this._castDuration = Number(this.unitController.unitData.castDuration);
        /** 本次怪物配置，初始化时校验并缓存，分帧时不重复转换。 */
        const data = this.unitController.unitData;
        /** 技能触发距离 */
        const range = Number(data.triggerRange);
        this._radius = Number(data.effectRadius);
        this._cooldownSeconds = Number(data.behaviorCooldown);
        this._damageMultiplier = Number(data.skillDamageMultiplier);
        if (!['selfDestruct', 'summoner', 'bell'].includes(this._behavior)
            || [range, this._radius, this._castDuration, this._damageMultiplier].some(value => !Number.isFinite(value) || value <= 0)
            || !Number.isFinite(this._cooldownSeconds) || this._cooldownSeconds < 0) {
            throw new Error('[SpecialEnemyBrain] 怪物特殊行为配置非法: ' + data.name);
        }
        this._triggerRangeSq = range * range;
        this._cooldown = 0;
    }

    public onRecycle() {
        this.cancelSpecialBehavior();
        super.onRecycle();
    }

    /** 死亡和回收同步撤掉预警，使未完成倒计时不能结算。 */
    public cancelSpecialBehavior() {
        this._castVersion += 1;
        if (this._castRemaining > 0) this.unitController.unlockEnemySkillBehavior();
        this._castRemaining = 0;
        if (this._indicator !== null) {
            app.objectPoolManager.recycle('redCircle_1', this._indicator);
            this._indicator = null;
            this._indicatorView = null;
        }
    }

    public processFrameTask(deltaTime: number) {
        if (!app.commonModel.gameStatus || this.unitStats.isDead || !this.node.activeInHierarchy) return;
        this._cooldown = Math.max(0, this._cooldown - deltaTime);
        if (this._castRemaining > 0) {
            this._castRemaining = Math.max(0, this._castRemaining - deltaTime);
            this.node.getWorldPosition(this._center);
            if (this._indicatorView !== null) {
                this._indicatorView.setAnchorWorldPosition(this._center);
                this._indicatorView.setProgress(1 - this._castRemaining / this._castDuration);
            }
            if (this._castRemaining === 0) this.completeSpecialBehavior();
            return;
        }
        super.processFrameTask(deltaTime);
        if (this._cooldown > 0 || this.unitController.isBusy()
            || app.combatData.battleEffectSystem.isUnitHardControlled(this.node)) return;
        /** 自身位置与玩家身体位置均采用既有攻击坐标 */
        const hero = app.combatData.heroData;
        if (hero.stats.isDead || Vec3.squaredDistance(this.node.worldPosition, hero.node.worldPosition) > this._triggerRangeSq) return;
        this.unitController.setStatus(UnitStatus.IDLE);
        this.unitController.lockEnemySkillBehavior();
        this._castRemaining = this._castDuration;
        this._castVersion += 1;
        this.showWarning(this._castVersion).catch(error => console.error('[SpecialEnemyBrain] 加载怪物施法预警失败', error));
    }

    /** 复用圆形读条范围预警，跨帧完成后核对所属施法。 */
    private async showWarning(version: number) {
        this.node.getWorldPosition(this._center);
        /** 异步期间锁定当前预警所属战斗 */
        const registry = app.combatData.unitRegistrySystem;
        /** 从对象池取得范围指示器 */
        const indicator = await app.objectPoolManager.spawnAndInit('redCircle_1', null, app.combatData.worldRoot.mapRoot, this._center);
        if (version !== this._castVersion || registry !== app.combatData.unitRegistrySystem || !this.node.isValid) {
            app.objectPoolManager.recycle('redCircle_1', indicator);
            return;
        }
        this._indicator = indicator;
        this._indicatorView = app.objectPoolManager.getCachedScript<CircularSkillIndicator>(indicator);
        this._indicatorView.setRadius(this._radius);
        this._indicatorView.setProgress(0);
        this._indicatorView.refreshIndicator(this.node.worldPosition, Vec3.UP);
        indicator.active = true;
    }

    /** 只有倒计时自然结束才结算，击杀只会走取消流程。 */
    private completeSpecialBehavior() {
        this.cancelSpecialBehavior();
        this.unitController.unlockEnemySkillBehavior();
        this.unitController.setStatus(UnitStatus.IDLE);
        this._cooldown = this._cooldownSeconds;
        if (this._behavior === 'summoner') {
            app.combatData.enemySpawnSystems.spawnSummonedWolves(this.unitController)
                .catch(error => console.error('[SpecialEnemyBrain] 老巫婆召唤失败', error));
            return;
        }
        /** 本次范围内敌对单位，仅在触发帧查询一次 */
        const targets = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this.node.worldPosition, this.unitController.campId, this._radius);
        for (const target of targets) {
            target.stats.takeDamage(this.unitStats.attack * this._damageMultiplier, this.node);
            if (this._behavior === 'bell' && !target.stats.isDead) {
                app.combatData.battleEffectSystem.applyControlEffect('slow', 30, 5,
                    { sourceType: 'monsterBell', sourceId: 103, casterNode: this.node }, target.node);
            }
        }
        if (this._behavior === 'selfDestruct') this.unitStats.currentHp = 0;
    }
}
