import { _decorator, Game, game, Node, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import {
    hasSkillRuntimeAffectedAttrKey,
    readSkillRuntimeLevelNumberValue,
    readSkillRuntimeNumber,
} from '../../../../cfg/skillRuntimeData';
import {
    BaseSkillConfig,
    BattleSkillRuntimeConfig,
    BattleSkillCastResult,
    BattleSkillSourceRuntime,
} from './skill/baseSkillConfig';
import { ORBIT_SWORD_ORBIT_RADIUS } from './skill/orbitSword';
import { BaseManualSkillConfig } from './skill/baseManualSkillConfig';
import { BaseHeroPassiveSkillConfig } from './skill/baseHeroPassiveSkillConfig';
import { BattleFrameTaskCategory } from '../battleFrameScheduler';
import type { BattleFrameScheduler } from '../battleFrameScheduler';
import { BattlePauseReason } from '../battlePauseSystem';

const { ccclass } = _decorator;

/** 敌方矩形指示器对象池键 */
const ENEMY_RECT_INDICATOR_POOL_KEY = 'redRect_1';

/** 敌方矩形指示器资源路径 */
const ENEMY_RECT_INDICATOR_PREFAB_PATH = 'commonSkill/prefab/enemyIndi_rect_red';

/** 敌方矩形指示器资源分包 */
const ENEMY_RECT_INDICATOR_BUNDLE = 'battleCommon';

/** 敌方极简矩形指示器对象池键 */
const ENEMY_SIMPLE_RECT_INDICATOR_POOL_KEY = 'redRect_2';

/** 敌方极简矩形指示器资源路径 */
const ENEMY_SIMPLE_RECT_INDICATOR_PREFAB_PATH = 'commonSkill/prefab/enemyIndi_rect_red_2';

/** 敌方极简矩形指示器资源分包 */
const ENEMY_SIMPLE_RECT_INDICATOR_BUNDLE = 'battleCommon';

/** 敌方圆形指示器对象池键 */
const ENEMY_CIRCLE_INDICATOR_POOL_KEY = 'redCircle_1';

/** 敌方圆形指示器资源路径 */
const ENEMY_CIRCLE_INDICATOR_PREFAB_PATH = 'commonSkill/prefab/enemyIndi_circle_red';

/** 敌方圆形指示器资源分包 */
const ENEMY_CIRCLE_INDICATOR_BUNDLE = 'battleCommon';

/** 敌方圆环指示器对象池键 */
const ENEMY_RING_INDICATOR_POOL_KEY = 'redRing_1';

/** 敌方圆环指示器资源路径 */
const ENEMY_RING_INDICATOR_PREFAB_PATH = 'commonSkill/prefab/enemyIndi_ring_red';

/** 敌方圆环指示器资源分包 */
const ENEMY_RING_INDICATOR_BUNDLE = 'battleCommon';

/** 玩家矩形指示器对象池键 */
const HERO_RECT_INDICATOR_POOL_KEY = 'blueRect_1';

/** 玩家矩形指示器资源路径 */
const HERO_RECT_INDICATOR_PREFAB_PATH = 'commonSkill/prefab/heroIndi_rect_blue';

/** 玩家矩形指示器资源分包 */
const HERO_RECT_INDICATOR_BUNDLE = 'battleCommon';

/** 玩家锥形指示器对象池键 */
const HERO_CONICAL_INDICATOR_POOL_KEY = 'blueConical_1';

/** 玩家锥形指示器资源路径 */
const HERO_CONICAL_INDICATOR_PREFAB_PATH = 'commonSkill/prefab/heroIndi_conical_blue';

/** 玩家锥形指示器资源分包 */
const HERO_CONICAL_INDICATOR_BUNDLE = 'battleCommon';

/** 技能注册记录 */
interface BattleSkillRecord {
    /** 当前等级运行时配置，升级时更新 */
    skillRuntimeConfig: BattleSkillRuntimeConfig;
    /** 来源唯一键 */
    sourceKey: string;
    /** 施法者节点 */
    casterNode: Node;
    /** 阵营编号 */
    campId: number;
    /** 技能编号 */
    skillId: number;
    /** 技能等级 */
    skillLevel: number;
    /** 是否已完成首次技能等级设置 */
    isSkillLevelInitialized: boolean;
    /** 技能脚本节点 */
    configNode: Node;
    /** 技能脚本实例 */
    skillConfig: BaseSkillConfig;
    /** 手动技能总冷却时长 */
    manualCooldownTotal: number;
    /** 手动技能剩余冷却时长 */
    manualCooldownRemaining: number;
    /** 手动技能基础冷却时长 */
    manualCooldownBase: number;
    /** 手动技能冷却进度比例 */
    manualCooldownProgress: number;
    /** 是否需要按首次设置的技能等级刷新默认冷却 */
    needRefreshDefaultCooldownByInitialLevel: boolean;
    /** 主动技能是否开启自动施法 */
    isManualAutoCastEnabled: boolean;
    /** 自动技能总冷却时长 */
    autoCooldownTotal: number;
    /** 自动技能剩余冷却时长 */
    autoCooldownRemaining: number;
    /** 上次执行分帧逻辑时的技能累计时间 */
    lastFrameProcessTime: number;
}

/** 全新技能实例管理器，只负责加载、缓存、入口调度 */
@ccclass('BattleSkillSystem')
export class BattleSkillSystem extends BaseWindow {
    /** 教程每次刷新武器冷却的批次，自管理武器据此结束等待 */
    public noviceCooldownVersion = 0;
    /** 技能来源记录索引 */
    private _skillRecordMap: Map<string, BattleSkillRecord> = new Map();

    /** 当前是否暂停 */
    private _isPaused: boolean = false;
    /** Boss 死亡后是否禁止玩家自动施法 */
    private _isHeroAutoCastStopped: boolean = false;
    /** 是否已注册到战斗分帧调度器 */
    private _isFrameTaskRegistered: boolean = false;
    /** 注册时绑定的战斗分帧调度器 */
    private _battleFrameScheduler: BattleFrameScheduler = null;
    /** 单轮技能逻辑分摊帧数 */
    private readonly _skillLogicBatchFrameCount: number = 4;
    /** 技能分帧累计时间 */
    private _skillFrameElapsedTime: number = 0;
    /** 下一批技能记录起始下标 */
    private _skillFrameCursor: number = 0;

    /** 世界坐标缓存 */
    private _worldPositionCache: Vec3 = new Vec3();

    /** 默认目标坐标缓存 */
    private _targetWorldPositionCache: Vec3 = new Vec3();

    /** 默认施法方向缓存 */
    private _directionCache: Vec3 = new Vec3();

    /** 自动施法结果缓存 */
    private _autoCastResultCache: BattleSkillCastResult = {
        centerNode: null,
        centerWorldPosition: new Vec3(),
        targetNode: null,
        targetWorldPosition: new Vec3(),
        castDirection: new Vec3(),
    };

    public initUI() {
        super.initUI();
        this._isPaused = !app.commonModel.gameStatus;
        this._isHeroAutoCastStopped = false;
        app.notification.on(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this.onGameStart, this);
        app.notification.on(AppEventType.BOSS_DEAD_EVENT, this.onBossDead, this);
        this._battleFrameScheduler = app.combatData.battleFrameScheduler;
        this._battleFrameScheduler.registerTask(BattleFrameTaskCategory.SKILL_LOGIC, this);
        this._isFrameTaskRegistered = true;
        this.preloadBattleIndicatorPools();
    }

    /** 注册技能实例 */
    public registerSkillById(casterNode: Node, campId: number, skillId: number) {
        const sourceKey = this.buildSourceKey(casterNode, skillId);
        if (this._skillRecordMap.has(sourceKey)) {
            throw new Error(`[BattleSkillSystem] 技能已重复注册: sourceKey=${sourceKey}`);
        }

        const skillDefinition = app.skillRuntimeData.getSkillDefinition(skillId);
        const configNode = app.skillRuntimeData.createSkillConfigNode(skillId);
        const skillConfig = this.findSkillConfig(configNode, skillId);
        skillConfig.applyRuntimeConfig(skillDefinition.config);
        this.node.addChild(configNode);

        const record: BattleSkillRecord = {
            skillRuntimeConfig: skillDefinition.config,
            sourceKey: sourceKey,
            casterNode: casterNode,
            campId: campId | 0,
            skillId: skillId | 0,
            skillLevel: 1,
            isSkillLevelInitialized: false,
            configNode: configNode,
            skillConfig: skillConfig,
            manualCooldownTotal: 0,
            manualCooldownRemaining: 0,
            manualCooldownBase: 0,
            manualCooldownProgress: 0,
            needRefreshDefaultCooldownByInitialLevel: false,
            isManualAutoCastEnabled: false,
            autoCooldownTotal: 0,
            autoCooldownRemaining: 0,
            lastFrameProcessTime: this._skillFrameElapsedTime,
        };
        this._skillRecordMap.set(sourceKey, record);

        const skillSource = this.buildSkillSourceRuntime(record);
        if (skillConfig.onSkillSourceRegistered) {
            skillConfig.onSkillSourceRegistered(skillSource);
        }
        this.startDefaultManualCooldown(record, skillSource);
    }

    /** 注销技能实例 */
    public unregisterSkillById(casterNode: Node, skillId: number) {
        const sourceKey = this.buildSourceKey(casterNode, skillId);
        const record = this.requireSkillRecord(sourceKey);
        const skillSource = this.buildSkillSourceRuntime(record);
        if (record.skillConfig.onSkillSourceUnregistered) {
            record.skillConfig.onSkillSourceUnregistered(skillSource);
        }
        record.skillConfig.cancelAllSkillWaitTask();
        if (record.configNode.isValid) {
            record.configNode.destroy();
        }
        this._skillRecordMap.delete(sourceKey);
    }

    /** 判断技能是否仍处于已注册状态 */
    public hasRegisteredSkillById(casterNode: Node, skillId: number) {
        return this._skillRecordMap.has(this.buildSourceKey(casterNode, skillId));
    }

    /** 设置技能等级 */
    public setSkillLevel(casterNode: Node, skillId: number, skillLevel: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        const safeSkillLevel = skillLevel | 0;
        if (safeSkillLevel <= 0) {
            throw new Error(`[BattleSkillSystem] 技能等级非法: skillId=${skillId}, skillLevel=${skillLevel}`);
        }
        /** 当前等级配置，只有配置行切换时重新应用组件参数 */
        const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(record.skillId, safeSkillLevel);
        if (record.skillRuntimeConfig !== skillRuntimeConfig) {
            record.skillConfig.applyRuntimeConfig(skillRuntimeConfig);
            record.skillRuntimeConfig = skillRuntimeConfig;
        }
        record.skillLevel = safeSkillLevel;
        if (!record.isSkillLevelInitialized && record.needRefreshDefaultCooldownByInitialLevel) {
            this.startDefaultManualCooldown(record, this.buildSkillSourceRuntime(record));
        }
        record.needRefreshDefaultCooldownByInitialLevel = false;
        record.isSkillLevelInitialized = true;
    }

    /** 按辟邪剑各等级的最大实际攻击半径计算托管间隔，无需持有该武器 */
    public getAutoPlayKeepDistance() {
        /** 辟邪剑完整等级定义 */
        const definition = app.skillRuntimeData.getSkillDefinition(1005);
        /** 最大剑身命中长度，包含角色当前范围属性 */
        let maxLength = 0;
        for (const config of definition.configByLevel.values()) {
            /** 当前等级配置的实际剑身长度 */
            const length = app.combatData.heroData.stats.buildSkillRangeValue(Number(config['hitDiameter']), config);
            maxLength = Math.max(maxLength, length);
        }
        if (!Number.isFinite(maxLength) || maxLength <= 0) throw new Error('[BattleSkillSystem] 辟邪剑最大范围配置非法');
        return (ORBIT_SWORD_ORBIT_RADIUS + maxLength + 5) * 0.2;
    }

    /** 获取技能等级 */
    public getSkillLevel(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        return record.skillLevel;
    }

    /** 教程恢复战斗前刷新本角色全部武器和技能冷却 */
    public refreshNoviceCooldowns() {
        this.noviceCooldownVersion++;
        for (const record of this._skillRecordMap.values()) {
            if (record.casterNode === app.combatData.heroData.node) {
                record.manualCooldownTotal = 0;
                record.manualCooldownRemaining = 0;
                record.manualCooldownBase = 0;
                record.manualCooldownProgress = 1;
                record.autoCooldownTotal = 0;
                record.autoCooldownRemaining = 0;
            }
        }
    }

    /** 是否允许手动释放 */
    public canManualCast(casterNode: Node, skillId: number) {
        if (app.combatData.mapId === 0) {
            if (app.combatData.noviceTutorial === null || !app.combatData.noviceTutorial.allowsSkill(skillId)) return false;
            if (!app.commonModel.gameStatus && !app.combatData.battlePauseSystem.hasOnlyReason(BattlePauseReason.NOVICE)) return false;
        } else if (!app.commonModel.gameStatus) {
            return false;
        }
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        if (!record.skillConfig.isManualCastSkill()) {
            return false;
        }
        if (record.isManualAutoCastEnabled) {
            return false;
        }
        return record.manualCooldownRemaining <= 0;
    }

    /** 设置主动技能自动施法开关 */
    public setManualSkillAutoCastEnabled(casterNode: Node, skillId: number, enabled: boolean) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        if (!(record.skillConfig instanceof BaseManualSkillConfig)) {
            throw new Error(`[BattleSkillSystem] 当前技能不是主动技能配置: skillId=${skillId}`);
        }
        record.isManualAutoCastEnabled = enabled;
    }

    /** 查询主动技能自动施法是否开启 */
    public isManualSkillAutoCastEnabled(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        if (!(record.skillConfig instanceof BaseManualSkillConfig)) {
            throw new Error(`[BattleSkillSystem] 当前技能不是主动技能配置: skillId=${skillId}`);
        }
        return record.isManualAutoCastEnabled;
    }

    /** 读取主动技能配置脚本 */
    public getManualSkillConfig(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        const skillConfig = record.skillConfig;
        if (!(skillConfig instanceof BaseManualSkillConfig)) {
            throw new Error(`[BattleSkillSystem] 当前技能不是主动技能配置: skillId=${skillId}`);
        }
        return skillConfig;
    }

    /** 手动释放技能 */
    public castManualSkill(casterNode: Node, skillId: number, aimDirection: Vec3) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        if (!record.skillConfig.isManualCastSkill()) {
            throw new Error(`[BattleSkillSystem] 非手动技能不可手动释放: skillId=${skillId}`);
        }
        if (record.isManualAutoCastEnabled) {
            throw new Error(`[BattleSkillSystem] 主动技能已开启自动施法，不可手动释放: skillId=${skillId}`);
        }
        if (!record.skillConfig.cast) {
            throw new Error(`[BattleSkillSystem] 技能脚本未实现 cast 入口: skillId=${skillId}`);
        }
        if (record.manualCooldownRemaining > 0) {
            throw new Error(`[BattleSkillSystem] 主动技能冷却中不可释放: skillId=${skillId}, remain=${record.manualCooldownRemaining}`);
        }

        const castResult = this.buildManualCastResult(record, aimDirection);
        this.castManualSkillRecord(record, castResult);
    }

    /** 手动技能冷却进度 */
    public getManualSkillCooldownProgress(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        if (record.manualCooldownRemaining <= 0) {
            return 0;
        }
        if (record.manualCooldownTotal <= 0) {
            return 0;
        }
        return record.manualCooldownRemaining / record.manualCooldownTotal;
    }

    /** 手动技能剩余冷却 */
    public getManualSkillCooldownRemaining(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        return Math.max(0, record.manualCooldownRemaining);
    }

    /** 自动技能冷却进度 */
    public getAutoSkillCooldownProgress(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        if (record.autoCooldownRemaining <= 0) {
            return 0;
        }
        if (record.autoCooldownTotal <= 0) {
            return 0;
        }
        return record.autoCooldownRemaining / record.autoCooldownTotal;
    }

    /** 自动技能剩余冷却 */
    public getAutoSkillCooldownRemaining(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        return Math.max(0, record.autoCooldownRemaining);
    }

    /** 判断技能是否为英雄被动技能 */
    public isHeroPassiveSkill(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        return record.skillConfig instanceof BaseHeroPassiveSkillConfig;
    }

    /** 判断英雄被动技能是否显示进度条 */
    public isHeroPassiveSkillProgressEnabled(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        if (!(record.skillConfig instanceof BaseHeroPassiveSkillConfig)) {
            return false;
        }
        return record.skillConfig.configEnablePassiveSkillProgress;
    }

    /** 判断英雄被动技能是否显示进度文本 */
    public isHeroPassiveSkillProgressTextEnabled(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        if (!(record.skillConfig instanceof BaseHeroPassiveSkillConfig)) {
            return false;
        }
        return record.skillConfig.configEnablePassiveSkillProgressText;
    }

    /** 获取英雄被动技能 HUD 进度 */
    public getHeroPassiveSkillHudProgress(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        if (!(record.skillConfig instanceof BaseHeroPassiveSkillConfig)) {
            throw new Error(`[BattleSkillSystem] 非英雄被动技能不可读取 HUD 进度: skillId=${skillId}`);
        }
        return record.skillConfig.getPassiveSkillHudProgress();
    }

    /** 获取英雄被动技能 HUD 进度文本 */
    public getHeroPassiveSkillHudProgressText(casterNode: Node, skillId: number) {
        const record = this.requireSkillRecord(this.buildSourceKey(casterNode, skillId));
        if (!(record.skillConfig instanceof BaseHeroPassiveSkillConfig)) {
            throw new Error(`[BattleSkillSystem] 非英雄被动技能不可读取 HUD 进度文本: skillId=${skillId}`);
        }
        return record.skillConfig.getPassiveSkillHudProgressText();
    }

    /** 同步自动技能冷却显示状态 */
    public syncAutoSkillCooldownState(sourceKey: string, cooldownTotal: number, cooldownRemaining: number) {
        const record = this.requireSkillRecord(sourceKey);
        if (cooldownTotal <= 0) {
            record.autoCooldownTotal = 0;
            record.autoCooldownRemaining = 0;
            return;
        }
        record.autoCooldownTotal = cooldownTotal;
        if (cooldownRemaining <= 0) {
            record.autoCooldownRemaining = 0;
            return;
        }
        if (cooldownRemaining >= cooldownTotal) {
            record.autoCooldownRemaining = cooldownTotal;
            return;
        }
        record.autoCooldownRemaining = cooldownRemaining;
    }

    /** 标记自动技能冷却结束 */
    public markAutoSkillCooldownReady(sourceKey: string) {
        const record = this.requireSkillRecord(sourceKey);
        record.autoCooldownTotal = 0;
        record.autoCooldownRemaining = 0;
    }

    /** 击杀通知入口，当前仅累积状态 */
    public notifyEnemyKilled(casterNode: Node, campId: number) {
        const recordList = Array.from(this._skillRecordMap.values());
        for (let i = 0; i < recordList.length; i++) {
            const record = recordList[i];
            if (record.casterNode !== casterNode) {
                continue;
            }
            if (record.campId !== (campId | 0)) {
                continue;
            }
            if (record.skillConfig.onKillEnemy) {
                record.skillConfig.onKillEnemy(this.buildSkillSourceRuntime(record), 1);
            }
        }
    }

    /** 分发英雄武器完成一次施放的公共回调 */
    public notifyHeroWeaponSkillCast(
        weaponSkillSource: BattleSkillSourceRuntime,
        castResult?: BattleSkillCastResult,
    ) {
        for (const record of this._skillRecordMap.values()) {
            if (record.casterNode !== weaponSkillSource.casterNode) {
                continue;
            }
            if (record.skillConfig.onHeroWeaponSkillCast) {
                record.skillConfig.onHeroWeaponSkillCast(
                    this.buildSkillSourceRuntime(record),
                    weaponSkillSource,
                    castResult,
                );
            }
        }
    }

    /** 暂停通知 */
    private onGamePause() {
        this._isPaused = true;
    }

    /** 恢复通知 */
    private onGameStart() {
        this._isPaused = false;
    }

    /** Boss 死亡后停止玩家后续自动施法 */
    private onBossDead() {
        this._isHeroAutoCastStopped = true;
    }

    /** 无尽模式 Boss 拾取阶段结束后恢复玩家自动施法 */
    public async resumeHeroAutoCastAfterBoss() {
        this._isHeroAutoCastStopped = false;
        /** 让已退出的自动施法循环先完成异步收尾 */
        await Promise.resolve();
        for (const record of this._skillRecordMap.values()) {
            if (record.casterNode !== app.combatData.heroData.node) {
                continue;
            }
            const isSelfManagedAutoSkill = record.skillConfig.isSelfManagedAutoSkill;
            if (isSelfManagedAutoSkill === undefined || !isSelfManagedAutoSkill.call(record.skillConfig)) {
                continue;
            }
            const onSkillSourceRegistered = record.skillConfig.onSkillSourceRegistered;
            if (onSkillSourceRegistered === undefined) {
                throw new Error(`[BattleSkillSystem] 自管理自动技能缺少启动入口: skillId=${record.skillId}`);
            }
            /** 当前英雄自管理自动技能重启任务 */
            const restartTask = onSkillSourceRegistered.call(
                record.skillConfig,
                this.buildSkillSourceRuntime(record),
            );
            restartTask.catch((error) => {
                console.error(`[BattleSkillSystem] 自管理自动技能重启失败: skillId=${record.skillId}`, error);
            });
        }
    }

    /** 统一预热战斗技能指示器对象池 */
    private async preloadBattleIndicatorPools() {
        await Promise.all([
            app.objectPoolManager.registerConfigByPath(
                ENEMY_RECT_INDICATOR_POOL_KEY,
                ENEMY_RECT_INDICATOR_PREFAB_PATH,
                1,
                100,
                ENEMY_RECT_INDICATOR_BUNDLE,
                'LinearSkillIndicator',
            ),
            app.objectPoolManager.registerConfigByPath(
                ENEMY_SIMPLE_RECT_INDICATOR_POOL_KEY,
                ENEMY_SIMPLE_RECT_INDICATOR_PREFAB_PATH,
                1,
                100,
                ENEMY_SIMPLE_RECT_INDICATOR_BUNDLE,
                'CircularSkillIndicator',
            ),
            app.objectPoolManager.registerConfigByPath(
                HERO_RECT_INDICATOR_POOL_KEY,
                HERO_RECT_INDICATOR_PREFAB_PATH,
                1,
                100,
                HERO_RECT_INDICATOR_BUNDLE,
                'LinearSkillIndicator',
            ),
            app.objectPoolManager.registerConfigByPath(
                HERO_CONICAL_INDICATOR_POOL_KEY,
                HERO_CONICAL_INDICATOR_PREFAB_PATH,
                1,
                100,
                HERO_CONICAL_INDICATOR_BUNDLE,
                'ConicalSkillIndicator',
            ),
            app.objectPoolManager.registerConfigByPath(
                ENEMY_CIRCLE_INDICATOR_POOL_KEY,
                ENEMY_CIRCLE_INDICATOR_PREFAB_PATH,
                1,
                100,
                ENEMY_CIRCLE_INDICATOR_BUNDLE,
                'CircularSkillIndicator',
            ),
            app.objectPoolManager.registerConfigByPath(
                ENEMY_RING_INDICATOR_POOL_KEY,
                ENEMY_RING_INDICATOR_PREFAB_PATH,
                1,
                100,
                ENEMY_RING_INDICATOR_BUNDLE,
                'RingSkillIndicator',
            ),
        ]);
    }

    /** 监听前台恢复，排除后台停留时间 */
    protected onEnable() {
        game.on(Game.EVENT_SHOW, this.onBattleForeground, this);
    }

    /** 禁用时移除前台恢复监听 */
    protected onDisable() {
        game.off(Game.EVENT_SHOW, this.onBattleForeground, this);
    }

    /** 切回前台后重新开始累计关卡帧时间 */
    private onBattleForeground() {
        app.combatData.battleTimeSystem.resetFrameDelta();
    }

    /** 每帧推进战斗时钟与已运行技能的表现等待队列 */
    protected update(deltaTime: number) {
        app.combatData.battleTimeSystem.update(deltaTime);
        if (this._isPaused || !app.commonModel.gameStatus) {
            return;
        }

        for (const record of this._skillRecordMap.values()) {
            record.skillConfig.updateSkillWaitTask(deltaTime);
        }
    }

    /** 执行一批技能冷却与自动施法状态 */
    public processFrameTask(deltaTime: number) {
        if (this._isPaused) {
            return;
        }
        if (!app.commonModel.gameStatus) {
            return;
        }
        this._skillFrameElapsedTime += deltaTime;
        const recordList = Array.from(this._skillRecordMap.values());
        const recordCount = recordList.length;
        if (recordCount <= 0) {
            return;
        }
        if (this._skillFrameCursor >= recordCount) {
            this._skillFrameCursor = 0;
        }

        const processCount = Math.ceil(recordCount / this._skillLogicBatchFrameCount);
        let recordIndex = this._skillFrameCursor;
        for (let i = 0; i < processCount; i++) {
            const record = recordList[recordIndex];
            const recordDeltaTime = this._skillFrameElapsedTime - record.lastFrameProcessTime;
            record.lastFrameProcessTime = this._skillFrameElapsedTime;
            this.updateManualCooldown(record, recordDeltaTime);
            this.tryAutoCastManualSkill(record);
            recordIndex += 1;
            if (recordIndex >= recordCount) {
                recordIndex = 0;
            }
        }
        this._skillFrameCursor = recordIndex;
    }

    /** 构建来源唯一键 */
    private buildSourceKey(casterNode: Node, skillId: number) {
        return `${casterNode.uuid}_${skillId | 0}`;
    }

    /** 查找技能脚本 */
    private findSkillConfig(configNode: Node, skillId: number) {
        const skillConfig = configNode.getComponent(BaseSkillConfig);
        if (skillConfig === null) {
            throw new Error(`[BattleSkillSystem] 技能运行节点缺少 BaseSkillConfig: skillId=${skillId}`);
        }
        return skillConfig;
    }

    /** 构建技能来源运行时 */
    private buildSkillSourceRuntime(record: BattleSkillRecord) {
        const skillSource = {
            sourceKey: record.sourceKey,
            casterNode: record.casterNode,
            campId: record.campId,
            skillId: record.skillId,
            skillConfig: record.skillConfig,
        } as BattleSkillSourceRuntime;
        Object.defineProperty(skillSource, 'skillRuntimeConfig', {
            configurable: true,
            enumerable: true,
            get: () => record.skillRuntimeConfig,
        });
        Object.defineProperty(skillSource, 'skillLevel', {
            configurable: true,
            enumerable: true,
            get: () => record.skillLevel,
        });
        skillSource.syncAutoCooldownState = (cooldownTotal: number, cooldownRemaining: number) => {
            this.syncAutoSkillCooldownState(record.sourceKey, cooldownTotal, cooldownRemaining);
        };
        skillSource.markAutoCooldownReady = () => {
            this.markAutoSkillCooldownReady(record.sourceKey);
        };
        skillSource.isAutoCastAllowed = () => {
            return !this._isHeroAutoCastStopped || record.casterNode !== app.combatData.heroData.node;
        };
        return skillSource;
    }

    /** 构建手动施法结果 */
    private buildManualCastResult(record: BattleSkillRecord, aimDirection: Vec3) {
        this.readCasterWorldPosition(record.casterNode, this._worldPositionCache);
        this._directionCache.set(aimDirection);
        if (this._directionCache.lengthSqr() <= 0) {
            this._directionCache.set(1, 0, 0);
        } else {
            this._directionCache.normalize();
        }
        this._targetWorldPositionCache.set(this._worldPositionCache);
        this._targetWorldPositionCache.add(this._directionCache);
        return {
            centerNode: record.casterNode,
            centerWorldPosition: new Vec3(this._worldPositionCache.x, this._worldPositionCache.y, this._worldPositionCache.z),
            targetNode: null,
            targetWorldPosition: new Vec3(this._targetWorldPositionCache.x, this._targetWorldPositionCache.y, this._targetWorldPositionCache.z),
            castDirection: new Vec3(this._directionCache.x, this._directionCache.y, this._directionCache.z),
        } as BattleSkillCastResult;
    }

    /** 尝试自动释放冷却完成的主动技能 */
    private tryAutoCastManualSkill(record: BattleSkillRecord) {
        if (this._isHeroAutoCastStopped && record.casterNode === app.combatData.heroData.node) {
            return;
        }
        if (!record.isManualAutoCastEnabled) {
            return;
        }
        if (record.manualCooldownRemaining > 0) {
            return;
        }
        if (!(record.skillConfig instanceof BaseManualSkillConfig)) {
            throw new Error(`[BattleSkillSystem] 自动施法技能不是主动技能配置: skillId=${record.skillId}`);
        }

        const skillSource = this.buildSkillSourceRuntime(record);
        if (!record.skillConfig.tryBuildAutoCastResult(skillSource, this._autoCastResultCache)) {
            return;
        }
        const castResult: BattleSkillCastResult = {
            centerNode: this._autoCastResultCache.centerNode,
            centerWorldPosition: this._autoCastResultCache.centerWorldPosition.clone(),
            targetNode: this._autoCastResultCache.targetNode,
            targetWorldPosition: this._autoCastResultCache.targetWorldPosition.clone(),
            castDirection: this._autoCastResultCache.castDirection.clone(),
        };
        this.castManualSkillRecord(record, castResult);
    }

    /** 执行主动技能释放并启动冷却 */
    private castManualSkillRecord(record: BattleSkillRecord, castResult: BattleSkillCastResult) {
        const skillSource = this.buildSkillSourceRuntime(record);
        this.startManualCooldown(record, skillSource);
        if (record.casterNode === app.combatData.heroData.node) {
            app.taskSystem.recordTaskProgressByAdd('heroSkillCast', 'all', 1);
        }
        record.skillConfig.cast(skillSource, castResult);
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(casterNode: Node, out: Vec3) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(casterNode);
        if (unitRuntime !== null) {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterNode, out);
            return;
        }
        casterNode.getWorldPosition(out);
    }

    /** 启动主动技能冷却 */
    private startManualCooldown(record: BattleSkillRecord, skillSource: BattleSkillSourceRuntime) {
        const baseCooldown = this.readManualBaseCooldownSeconds(record, skillSource);
        if (baseCooldown <= 0) {
            record.manualCooldownTotal = 0;
            record.manualCooldownRemaining = 0;
            record.manualCooldownBase = 0;
            record.manualCooldownProgress = 0;
            return;
        }
        record.manualCooldownBase = baseCooldown;
        record.manualCooldownProgress = 0;
        this.refreshManualCooldownState(record, skillSource);
    }

    /** 按技能表配置启动主动技能默认冷却 */
    private startDefaultManualCooldown(record: BattleSkillRecord, skillSource: BattleSkillSourceRuntime) {
        if (!record.skillConfig.isManualCastSkill()) {
            return;
        }
        if (skillSource.skillRuntimeConfig['defaultCooldown'] !== true) {
            return;
        }
        this.startManualCooldown(record, skillSource);
        record.needRefreshDefaultCooldownByInitialLevel = record.manualCooldownRemaining > 0;
    }

    /** 逐帧推进主动技能冷却 */
    private updateManualCooldown(record: BattleSkillRecord, deltaTime: number) {
        if (record.manualCooldownRemaining <= 0) {
            return;
        }
        if (deltaTime <= 0) {
            return;
        }
        const skillSource = this.buildSkillSourceRuntime(record);
        const currentCooldownTotal = this.buildManualCooldownSeconds(record, skillSource);
        if (currentCooldownTotal <= 0) {
            record.manualCooldownRemaining = 0;
            record.manualCooldownTotal = 0;
            record.manualCooldownBase = 0;
            record.manualCooldownProgress = 1;
            return;
        }

        /** 当前主动技能冷却倒计时速度倍率 */
        const cooldownCountdownSpeedScale = this.buildManualCooldownCountdownSpeedScale(record, skillSource);
        record.manualCooldownProgress += deltaTime * cooldownCountdownSpeedScale / currentCooldownTotal;
        if (record.manualCooldownProgress >= 1) {
            record.manualCooldownProgress = 1;
            record.manualCooldownRemaining = 0;
            record.manualCooldownTotal = 0;
            record.manualCooldownBase = 0;
            return;
        }
        this.refreshManualCooldownState(record, skillSource);
    }

    /** 读取主动技能基础冷却时间 */
    private readManualBaseCooldownSeconds(record: BattleSkillRecord, skillSource: BattleSkillSourceRuntime) {
        if (app.combatData.mapId === 0 && record.skillId === 102) return 3;
        const skillRuntimeConfig = skillSource.skillRuntimeConfig;
        let baseCooldown = 0;
        if (skillRuntimeConfig['cooldownByLevel'] !== undefined) {
            baseCooldown = readSkillRuntimeLevelNumberValue(
                skillRuntimeConfig,
                'cooldownByLevel',
                record.skillLevel,
            );
        } else if (skillRuntimeConfig['cooldown'] !== undefined) {
            baseCooldown = readSkillRuntimeNumber(skillRuntimeConfig, 'cooldown');
        }
        if (baseCooldown < 0) {
            throw new Error(`[BattleSkillSystem] 主动技能冷却时间不能小于0: skillId=${record.skillId}, cooldown=${baseCooldown}`);
        }
        return baseCooldown;
    }

    /** 计算主动技能最终冷却时间 */
    private buildManualCooldownSeconds(record: BattleSkillRecord, skillSource: BattleSkillSourceRuntime) {
        const skillRuntimeConfig = skillSource.skillRuntimeConfig;
        const baseCooldown = record.manualCooldownBase > 0
            ? record.manualCooldownBase
            : this.readManualBaseCooldownSeconds(record, skillSource);

        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(record.casterNode);
        if (unitRuntime === null) {
            return baseCooldown;
        }
        if (unitRuntime.stats === null) {
            return baseCooldown;
        }
        return unitRuntime.stats.buildActiveSkillCooldown(baseCooldown, skillRuntimeConfig);
    }

    /** 计算当前主动技能冷却倒计时速度倍率 */
    private buildManualCooldownCountdownSpeedScale(record: BattleSkillRecord, skillSource: BattleSkillSourceRuntime) {
        if (!hasSkillRuntimeAffectedAttrKey(skillSource.skillRuntimeConfig, 'skillCooldown')) {
            return 1;
        }
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(record.casterNode);
        if (unitRuntime === null) {
            return 1;
        }
        if (unitRuntime.stats === null) {
            return 1;
        }
        /** 主动技能冷却倒计时速度百分比 */
        const countdownSpeedPercent = unitRuntime.stats.skillCooldownPercent;
        if (countdownSpeedPercent <= -100) {
            throw new Error(`[BattleSkillSystem] 主动技能冷却倒计时速度百分比必须大于-100: percent=${countdownSpeedPercent}`);
        }
        return (100 + countdownSpeedPercent) / 100;
    }

    /** 刷新主动技能当前冷却显示状态 */
    private refreshManualCooldownState(record: BattleSkillRecord, skillSource: BattleSkillSourceRuntime) {
        const currentCooldownTotal = this.buildManualCooldownSeconds(record, skillSource);
        if (currentCooldownTotal <= 0) {
            record.manualCooldownTotal = 0;
            record.manualCooldownRemaining = 0;
            record.manualCooldownBase = 0;
            record.manualCooldownProgress = 1;
            return;
        }
        record.manualCooldownTotal = currentCooldownTotal;
        record.manualCooldownRemaining = currentCooldownTotal * (1 - record.manualCooldownProgress);
    }

    /** 读取技能记录 */
    private requireSkillRecord(sourceKey: string) {
        const record = this._skillRecordMap.get(sourceKey);
        if (!record) {
            throw new Error(`[BattleSkillSystem] 技能未注册: sourceKey=${sourceKey}`);
        }
        return record;
    }
}
