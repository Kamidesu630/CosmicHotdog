import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { CircularSkillIndicator } from '../../battle/ui/indicator/circularSkillIndicator';
import { EnemyBrain } from './enemyBrain';
import { EnemySkillConfigRow, getEnemySkillConfig } from './enemySkillConfig';
import { UnitStatus } from './unitStatus';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;

/** 普通决策复用AI分帧，只有施法和触发动作期间启用逐帧推进。 */
@ccclass('SpecialEnemyBrain')
export class SpecialEnemyBrain extends EnemyBrain {
    /** 当前怪物行为 */
    private _behavior = '';
    /** 施法剩余时间，零表示尚未开始 */
    private _castRemaining = 0;
    /** 施法总时间 */
    private _castDuration = 0;
    /** 技能生效后攻击动作的配置时长 */
    private _triggeredAnimationDuration = 0.5;
    /** 技能生效后动作剩余时间，逐帧推进至结束 */
    private _triggeredRemaining = 0;
    /** 技能冷却结束的局内时间，不随AI抽帧重复累计 */
    private _cooldownUntil = 0;
    /** 技能触发距离平方 */
    private _triggerRangeSq = 0;
    /** 技能作用半径 */
    private _radius = 0;
    /** 两次施法之间的冷却秒数 */
    private _cooldownSeconds = 0;
    /** 技能相对普通攻击的伤害倍率 */
    private _damageMultiplier = 0;
    /** 技能来源编号，供同技能控制效果刷新使用 */
    private _skillId = 0;
    /** 召唤目标编号，与数量数组逐项对应 */
    private _summonUnitIds: number[] = [];
    /** 各召唤目标数量 */
    private _summonCounts: number[] = [];
    /** 召唤出生散布半径 */
    private _spawnRadius = 0;
    /** 钟声减速百分比 */
    private _slowPercent = 0;
    /** 钟声减速持续秒数 */
    private _slowDuration = 0;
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
        this._behavior = '';
        this._summonUnitIds = [];
        this._summonCounts = [];
        this._spawnRadius = 0;
        this._slowPercent = 0;
        this._slowDuration = 0;
        /** 本次主动技能参数，普通特殊怪仅持有一个主动技能。 */
        let data: EnemySkillConfigRow = null;
        for (const skillId of this.unitController.unitData.useSkill as number[]) {
            /** 共享技能索引及参数 */
            const config = getEnemySkillConfig(skillId);
            if (config.index.activationType === 'PASSIVE') continue;
            if (data !== null) throw new Error('[SpecialEnemyBrain] 普通特殊怪只允许配置一个主动技能');
            this._skillId = skillId;
            this._behavior = config.index.skillType;
            data = config.row;
        }
        if (data === null) throw new Error('[SpecialEnemyBrain] 缺少主动技能配置');
        this._castDuration = Number(data.reaction);
        this._triggeredAnimationDuration = Number(data.triggeredAnimationDuration);
        /** 技能触发距离 */
        const range = Number(data.searchRange);
        this._radius = Number(data.radius);
        this._cooldownSeconds = Number(data.cooldown);
        this._damageMultiplier = this._behavior === 'summoner' ? 0 : Number(data.damageMultiplier);
        if (!['selfDestruct', 'summoner', 'bell'].includes(this._behavior)
            || [range, this._radius, this._castDuration].some(value => !Number.isFinite(value) || value <= 0)
            || !Number.isFinite(this._damageMultiplier) || this._damageMultiplier < 0
            || !Number.isFinite(this._triggeredAnimationDuration) || this._triggeredAnimationDuration < 0
            || !Number.isFinite(this._cooldownSeconds) || this._cooldownSeconds < 0) {
            throw new Error('[SpecialEnemyBrain] 怪物特殊行为配置非法: ' + data.name);
        }
        if (this._behavior === 'summoner') {
            this._summonUnitIds = data.summonUnitIds as number[];
            this._summonCounts = data.summonCounts as number[];
            this._spawnRadius = Number(data.spawnRadius);
            /** 单位源表用于检查召唤目标是否存在 */
            const units = app.dataConfig.getTable<Record<string, { unitType: string }>>('unitData');
            if (!Array.isArray(this._summonUnitIds) || !Array.isArray(this._summonCounts)
                || this._summonUnitIds.length === 0 || this._summonUnitIds.length !== this._summonCounts.length
                || !Number.isFinite(this._spawnRadius) || this._spawnRadius < 0
                || this._summonUnitIds.some(id => !Number.isSafeInteger(id) || id <= 0 || units[id] === undefined || units[id].unitType !== 'enemy')
                || this._summonCounts.some(count => !Number.isSafeInteger(count) || count <= 0)) {
                throw new Error('[SpecialEnemyBrain] 召唤目标、数量或出生半径非法: skillId=' + this._skillId);
            }
        }
        if (this._behavior === 'bell') {
            this._slowPercent = Number(data.slowPercent);
            this._slowDuration = Number(data.slowDuration);
            if (!Number.isFinite(this._slowPercent) || this._slowPercent <= 0 || this._slowPercent > 100
                || !Number.isFinite(this._slowDuration) || this._slowDuration <= 0) {
                throw new Error('[SpecialEnemyBrain] 钟声减速配置非法: skillId=' + this._skillId);
            }
        }
        this._triggerRangeSq = range * range;
        this._cooldownUntil = 0;
    }

    public onRecycle() {
        this.cancelSpecialBehavior();
        super.onRecycle();
    }

    /** 死亡和回收同步撤掉预警，使未完成倒计时不能结算。 */
    public cancelSpecialBehavior() {
        this.enabled = false;
        this._castVersion += 1;
        if (this._castRemaining > 0 || this._triggeredRemaining > 0) this.unitController.unlockEnemySkillBehavior();
        this._castRemaining = 0;
        this._triggeredRemaining = 0;
        if (this._indicator !== null) {
            app.objectPoolManager.recycle('redCircle_1', this._indicator);
            this._indicator = null;
            this._indicatorView = null;
        }
    }

    public processFrameTask(deltaTime: number) {
        if (!app.commonModel.gameStatus || this.unitStats.isDead || !this.node.activeInHierarchy) return;
        /** 活跃技能由逐帧更新负责，AI任务不重复推进施法计时。 */
        if (this._castRemaining > 0 || this._triggeredRemaining > 0) return;
        /** 当前动作完成后先判断技能，避免普通攻击先占用忙碌状态。 */
        if (app.combatData.battleTimeSystem.elapsedSeconds >= this._cooldownUntil && !this.unitController.isBusy()
            && !app.combatData.battleEffectSystem.isUnitHardControlled(this.node)) {
            /** 自身位置与玩家身体位置均采用既有攻击坐标 */
            const hero = app.combatData.heroData;
            if (!hero.stats.isDead && Vec3.squaredDistance(this.node.worldPosition, hero.node.worldPosition) <= this._triggerRangeSq) {
                this.unitController.setStatus(UnitStatus.IDLE);
                this.unitController.lockEnemySkillBehavior();
                this._castRemaining = this._castDuration;
                this._castVersion += 1;
                this.enabled = true;
                this.showWarning(this._castVersion).catch(error => console.error('[SpecialEnemyBrain] 加载怪物施法预警失败', error));
                return;
            }
        }
        /** 技能未就绪或不满足范围时，继续既有追击和普通攻击流程。 */
        super.processFrameTask(deltaTime);
    }

    /** 只为活跃技能逐帧更新读条、跟随和动作，结束后立即停用。 */
    protected update(deltaTime: number) {
        if (!app.commonModel.gameStatus || this.unitStats.isDead || !this.node.activeInHierarchy) return;
        if (this._triggeredRemaining > 0) {
            this._triggeredRemaining = Math.max(0, this._triggeredRemaining - deltaTime);
            if (this._triggeredRemaining === 0) this.finishTriggeredAnimation();
            return;
        }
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
        this._indicatorView.setProgress(1 - this._castRemaining / this._castDuration);
        this._indicatorView.refreshIndicator(this.node.worldPosition, Vec3.UP);
        indicator.active = true;
    }

    /** 只有倒计时自然结束才结算，击杀只会走取消流程。 */
    private completeSpecialBehavior() {
        this.cancelSpecialBehavior();
        this._triggeredRemaining = this._triggeredAnimationDuration;
        this.enabled = this._triggeredRemaining > 0;
        this.unitController.unitAnimation.playCustomOnceAnimation('attack');
        this._cooldownUntil = app.combatData.battleTimeSystem.elapsedSeconds + this._cooldownSeconds;
        if (this._behavior === 'summoner') {
            app.combatData.enemySpawnSystems.spawnSummonedUnits(this.unitController, this._summonUnitIds, this._summonCounts, this._spawnRadius)
                .catch(error => console.error('[SpecialEnemyBrain] 召唤技能生成单位失败', error));
            if (this._triggeredRemaining === 0) this.finishTriggeredAnimation();
            return;
        }
        /** 本次范围内敌对单位，仅在触发帧查询一次 */
        const targets = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this.node.worldPosition, this.unitController.campId, this._radius);
        for (const target of targets) {
            target.stats.takeDamage(this.unitStats.attack * this._damageMultiplier, this.node);
            if (this._behavior === 'bell' && !target.stats.isDead) {
                app.combatData.battleEffectSystem.applyControlEffect('slow', this._slowPercent, this._slowDuration,
                    { sourceType: 'monsterBell', sourceId: this._skillId, casterNode: this.node }, target.node);
            }
        }
        if (this._triggeredRemaining === 0) this.finishTriggeredAnimation();
    }

    /** 动作完成后恢复追踪；自爆先结算一次伤害，播放动作后死亡。 */
    private finishTriggeredAnimation() {
        this.enabled = false;
        this.unitController.unlockEnemySkillBehavior();
        if (this._behavior === 'selfDestruct') this.unitStats.currentHp = 0;
        else this.unitController.refreshCurrentStatusAnimation();
    }
}
