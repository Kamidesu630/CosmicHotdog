import { _decorator, CCFloat, CCInteger, Enum, instantiate, Node, Prefab, tween, Vec3 } from 'cc';
import app from '../../../../../app';
import { resolveLevelNumberValue } from '../../../../../cfg/levelValueResolver';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from '../battleSkillTypes';
import { BattleFrameTimer } from '../battleFrameTimer';
import { buildSkillPreviewEffectList } from '../prefabSkillConfigUtils';
import { BaseSkillConfig } from './baseSkillConfig';

const { ccclass, property } = _decorator;

/** 环绕剑刷新步长秒数 */
const ORBIT_SWORD_UPDATE_INTERVAL = 1 / 60;
/** 环绕剑每秒旋转角速度 */
const ORBIT_SWORD_ROTATE_SPEED = 360;
/** 环绕剑出场缩放时长 */
const ORBIT_SWORD_SCALE_IN_DURATION = 0.25;
/** 环绕剑命中判定半径 */
const ORBIT_SWORD_HIT_RADIUS = 75;
/** 通用命中特效对象池键 */
const COMMON_HIT_EFFECT_POOL_KEY = 'commonHitEffect';

interface OrbitSwordInstance {
    /** 单把剑根节点 */
    rootNode: Node;
    /** 真正带半径偏移的剑节点 */
    swordNode: Node;
    /** 当前是否已经出场 */
    isSpawned: boolean;
    /** 当前正在接触的目标编号集合 */
    touchingUnitIdSet: Set<number>;
}

/** 技能释放模式配置 */
enum OrbitSwordConfigCastMode {
    AUTO = 0,
    MANUAL = 1,
}

/** 旋风切割技能脚本执行器 */
@ccclass('OrbitSword')
export class OrbitSword extends BaseSkillConfig {
    /** 技能编号 */
    @property({
        type: CCInteger,
        displayName: '技能编号',
        tooltip: '当前配置预制体对应的技能ID，仅用于配置预览',
    })
    public configSkillId: number = 9;

    /** 技能名称 */
    @property({
        displayName: '技能名称',
        tooltip: '用于策划识别当前技能配置',
    })
    public configSkillName: string = '旋风切割器';

    /** 技能图标路径 */
    @property({
        displayName: '技能图标路径',
        tooltip: '大厅或战斗界面的技能图标资源路径',
    })
    public configIconPath: string = 'icon/icon_common_weapon_5';

    /** 技能说明 */
    @property({
        displayName: '技能说明',
        multiline: true,
        tooltip: '用于直接对照文案与参数是否一致',
    })
    public configDesc: string = '每{triggerValue}秒，在自身周围召唤{waveCount}把环绕飞剑，持续{duration}秒。';

    /** 是否可升级 */
    @property({
        displayName: '是否可升级',
        tooltip: '当前技能是否允许在局内升级',
    })
    public configIsUpgrade: boolean = true;

    /** 释放模式 */
    @property({
        displayName: '释放模式',
        type: Enum(OrbitSwordConfigCastMode),
        tooltip: '当前原型只保留自动与手动两种释放方式',
    })
    public configCastMode: OrbitSwordConfigCastMode = OrbitSwordConfigCastMode.AUTO;

    /** 图标资源分包 */
    @property({
        displayName: '图标分包',
        tooltip: '当前技能图标所在分包',
    })
    public configBundleName: string = 'common';

    /** 飞剑表现预制体 */
    @property({
        type: Prefab,
        displayName: '飞剑表现预制体',
        tooltip: '拖入环绕飞剑实际使用的表现预制体',
    })
    public configSwordEffectPrefab: Prefab | null = null;

    /** 命中特效预制体 */
    @property({
        type: Prefab,
        displayName: '命中特效预制体',
        tooltip: '拖入飞剑命中敌人时播放的受击特效',
    })
    public configHitEffectPrefab: Prefab | null = null;

    /** 受影响基础属性编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响基础属性ID',
        tooltip: '1 代表吃全部基础属性；当前沿用旧配表含义',
    })
    public configAffectedAttrIdList: number[] = [1];

    /** 受影响词条编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响词条ID',
        tooltip: '当前技能会被这些武器词条放大或改变',
    })
    public configAffectedEntryIdList: number[] = [1, 3, 8, 6, 9, 7];

    /** 每级冷却时间 */
    @property({
        type: [CCFloat],
        displayName: '冷却时间',
        tooltip: '按技能等级配置的主动释放冷却秒数',
    })
    public configCooldownByLevel: number[] = [3, 3, 3, 3, 3];

    /** 每级基础伤害 */
    @property({
        type: [CCFloat],
        displayName: '伤害数值',
        tooltip: '每把飞剑命中时使用的基础伤害',
    })
    public configDamageByLevel: number[] = [50, 50, 55, 55, 60];

    /** 每级飞剑数量 */
    @property({
        type: [CCInteger],
        displayName: '飞剑数量',
        tooltip: '每次召唤后围绕自身存在的飞剑数量',
    })
    public configSwordCountByLevel: number[] = [2, 3, 4, 5, 6];

    /** 每级持续时间 */
    @property({
        type: [CCFloat],
        displayName: '持续时间',
        tooltip: '飞剑持续存在并旋转攻击的时间',
    })
    public configDurationByLevel: number[] = [7, 8, 8, 9, 9];

    /** 单次命中半径 */
    @property({
        type: CCFloat,
        displayName: '命中半径',
        tooltip: '单把飞剑接触敌人时的判定半径',
    })
    public configHitRadius: number = 75;

    /** 战斗帧计时器 */
    private _timer: BattleFrameTimer;

    /** 预制体缓存 */

    /** 剑世界坐标缓存 */
    private _swordWorldPosition: Vec3 = new Vec3();

    /** 候选目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 自动施法结果缓存 */
    private _autoCastResult: BattleSkillCastResult;

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否正在自动施法 */
    private _isAutoCasting: boolean = false;

    constructor(timer: BattleFrameTimer | null = null) {
        super();
        this._timer = timer;
        this._autoCastResult = {
            centerNode: null,
            centerWorldPosition: new Vec3(),
            targetNode: null,
            targetWorldPosition: new Vec3(),
            castDirection: new Vec3(1, 0, 0),
        };
    }

    /** 绑定战斗帧计时器 */
    public bindBattleFrameTimer(timer: BattleFrameTimer) {
        this._timer = timer;
    }

    /** 当前技能是否由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return this.configCastMode === OrbitSwordConfigCastMode.AUTO;
    }

    /** 注册后启动自动循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        if (!this.isSelfManagedAutoSkill()) {
            return;
        }
        if (this._isAutoCasting) {
            return;
        }

        this._isAutoCasting = true;
        this._autoCastLoopVersion += 1;
        const loopVersion = this._autoCastLoopVersion;
        try {
            await this.runAutoCastLoop(skillSource, loopVersion);
        } finally {
            if (this._autoCastLoopVersion === loopVersion) {
                this._isAutoCasting = false;
            }
        }
    }

    /** 注销时停止自动循环 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        void skillSource;
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
    }

    /** 构建当前预制体配置快照，便于后续正式接入技能读取流程 */
    public buildPrefabConfigPreview() {
        return {
            skillId: this.configSkillId,
            skillName: this.configSkillName,
            iconPath: this.configIconPath,
            desc: this.configDesc,
            isUpgrade: this.configIsUpgrade,
            castMode: this.buildConfigCastModeName(),
            targetRelation: 'enemy',
            targetKey: 'self',
            triggerKey: 'activeCast',
            bundleName: this.configBundleName,
            swordEffectPrefab: this.configSwordEffectPrefab,
            hitEffectPrefab: this.configHitEffectPrefab,
            affectedAttrIdList: this.configAffectedAttrIdList.slice(),
            affectedEntryIdList: this.configAffectedEntryIdList.slice(),
            cooldownByLevel: this.configCooldownByLevel.slice(),
            damageByLevel: this.configDamageByLevel.slice(),
            swordCountByLevel: this.configSwordCountByLevel.slice(),
            durationByLevel: this.configDurationByLevel.slice(),
            hitRadius: this.configHitRadius,
        };
    }

    /** 把当前枚举释放模式转换成运行时更容易消费的字符串 */
    private buildConfigCastModeName() {
        if (this.configCastMode === OrbitSwordConfigCastMode.MANUAL) {
            return 'manual';
        }
        return 'auto';
    }

    /** 执行一次环绕剑技能 */
    public async cast(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
        void castResult;

        /** 环绕剑表现预制体 */
        const swordPrefab = skillSource.skillPreview['swordEffectPrefab'] as Prefab | null;
        if (swordPrefab === null) {
            throw new Error(`[OrbitSword] 环绕剑特效资源未配置: skillId=${skillSource.skillId}`);
        }

        /** 玩家特效挂点 */
        const effectRootNode = app.combatData.heroData.effectNode;
        if (effectRootNode === null) {
            throw new Error('[OrbitSword] 玩家环绕剑挂点 effectNode 未初始化');
        }

        /** 施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[OrbitSword] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        /** 施法者属性脚本 */
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        /** 最终剑数量 */
        const swordCount = this.buildSwordCount(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configSwordCountByLevel, skillSource.skillLevel, 'swordCountByLevel'),
        );
        /** 最终持续时间 */
        const duration = this.buildDuration(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configDurationByLevel, skillSource.skillLevel, 'durationByLevel'),
        );
        /** 命中效果列表 */
        const effectList = buildSkillPreviewEffectList(skillSource.skillPreview, skillSource.skillLevel);
        /** 效果上下文 */
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        /** 环绕根节点 */
        const orbitRootNode = new Node('orbitSwordRoot');
        orbitRootNode.parent = effectRootNode;
        orbitRootNode.active = true;
        orbitRootNode.angle = 0;
        orbitRootNode.setPosition(0, 0, 0);
        orbitRootNode.setScale(1, 1, 1);

        /** 当前全部环绕剑实例 */
        const swordInstanceList = this.createSwordInstanceList(
            orbitRootNode,
            swordPrefab,
            swordCount,
        );
        /** 基础半径 */
        const baseOrbitRadius = swordInstanceList[0].swordNode.position.y;
        /** 最终半径 */
        const finalOrbitRadius = attributeStats.buildSkillRangeValue(baseOrbitRadius, skillSource.skillPreview);
        this.applyOrbitRadius(swordInstanceList, finalOrbitRadius);

        /** 相邻两把剑的基础夹角 */
        const angleStep = 360 / swordCount;
        /** 相邻两把剑的出场间隔 */
        const spawnInterval = this.buildSpawnInterval(angleStep);

        /** 已累计持续时间 */
        let elapsedDuration = 0;
        /** 下一把剑出场时间 */
        let nextSpawnTime = spawnInterval;
        /** 下一把待出场剑索引 */
        let nextSpawnIndex = 1;

        try {
            this.spawnSingleSword(swordInstanceList[0]);
            while (elapsedDuration <= duration) {
                const deltaSeconds = await this._timer.waitAndMeasure(ORBIT_SWORD_UPDATE_INTERVAL);
                if (deltaSeconds < 0) {
                    return;
                }
                elapsedDuration += deltaSeconds;
                orbitRootNode.angle += ORBIT_SWORD_ROTATE_SPEED * deltaSeconds;

                while (nextSpawnIndex < swordInstanceList.length) {
                    if (elapsedDuration < nextSpawnTime) {
                        break;
                    }
                    this.spawnSingleSword(swordInstanceList[nextSpawnIndex]);
                    nextSpawnIndex += 1;
                    nextSpawnTime = spawnInterval * nextSpawnIndex;
                }

                this.tryApplySwordHit(
                    skillSource,
                    effectList,
                    effectContext,
                    swordInstanceList,
                );
            }
        } finally {
            if (orbitRootNode.isValid) {
                orbitRootNode.destroy();
            }
        }
    }

    /** 自动释放循环 */
    private async runAutoCastLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
            this._autoCastResult.centerNode = skillSource.casterNode;
            this._autoCastResult.targetNode = null;
            this._autoCastResult.targetWorldPosition.set(0, 0, 0);
            this._autoCastResult.castDirection.set(1, 0, 0);
            await this.cast(skillSource, this._autoCastResult);
            if (!this.isAutoCastLoopActive(skillSource, loopVersion)) {
                return;
            }

            const cooldownSeconds = this.buildCooldownDuration(skillSource);
            if (cooldownSeconds <= 0) {
                continue;
            }
            const hasWaitCompleted = await this._timer.wait(cooldownSeconds);
            if (!hasWaitCompleted) {
                return;
            }
        }
    }

    /** 创建全部环绕剑实例 */
    private createSwordInstanceList(
        orbitRootNode: Node,
        swordPrefab: Prefab,
        swordCount: number,
    ) {
        /** 当前实例列表 */
        const swordInstanceList: OrbitSwordInstance[] = [];
        /** 单把剑角度步进 */
        const angleStep = 360 / swordCount;
        for (let i = 0; i < swordCount; i++) {
            /** 当前剑根节点 */
            const rootNode = instantiate(swordPrefab);
            rootNode.parent = orbitRootNode;
            rootNode.active = false;
            rootNode.angle = angleStep * i;
            rootNode.setPosition(0, 0, 0);
            rootNode.setScale(0, 0, 1);

            /** 当前剑表现节点 */
            const swordNode = rootNode.getChildByName('sword') as Node;
            swordInstanceList.push({
                rootNode: rootNode,
                swordNode: swordNode,
                isSpawned: false,
                touchingUnitIdSet: new Set(),
            });
        }
        return swordInstanceList;
    }

    /** 应用最终环绕半径 */
    private applyOrbitRadius(swordInstanceList: OrbitSwordInstance[], orbitRadius: number) {
        for (let i = 0; i < swordInstanceList.length; i++) {
            const swordNode = swordInstanceList[i].swordNode;
            swordNode.setPosition(0, orbitRadius, 0);
        }
    }

    /** 让单把剑出场 */
    private spawnSingleSword(swordInstance: OrbitSwordInstance) {
        if (swordInstance.isSpawned) {
            return;
        }

        swordInstance.isSpawned = true;
        swordInstance.rootNode.active = true;
        swordInstance.rootNode.setScale(0, 0, 1);
        tween(swordInstance.rootNode)
            .to(ORBIT_SWORD_SCALE_IN_DURATION, {
                scale: new Vec3(1, 1, 1),
            })
            .start();
    }

    /** 尝试让已经出场的剑按“进入接触时”结算一次伤害 */
    private tryApplySwordHit(
        skillSource: BattleSkillSourceRuntime,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        swordInstanceList: OrbitSwordInstance[],
    ) {
        for (let i = 0; i < swordInstanceList.length; i++) {
            /** 当前剑实例 */
            const swordInstance = swordInstanceList[i];
            if (!swordInstance.isSpawned) {
                continue;
            }

            swordInstance.swordNode.getWorldPosition(this._swordWorldPosition);
            /** 当前正在接触的目标列表 */
            const targetRuntimeList = this.findEnemyListInSwordRange(skillSource.campId, this._swordWorldPosition);
            /** 本帧接触目标编号集合 */
            const currentTouchingUnitIdSet: Set<number> = new Set();
            for (let j = 0; j < targetRuntimeList.length; j++) {
                /** 当前接触目标 */
                const targetRuntime = targetRuntimeList[j];
                currentTouchingUnitIdSet.add(targetRuntime.unitId);
                if (swordInstance.touchingUnitIdSet.has(targetRuntime.unitId)) {
                    continue;
                }
                app.combatData.battleEffectSystem.applyEffectList(effectList, effectContext, targetRuntime.node);
                void this.playCommonHitEffect(targetRuntime);
            }

            swordInstance.touchingUnitIdSet = currentTouchingUnitIdSet;
        }
    }

    /** 查找当前剑判定范围内全部敌人 */
    private findEnemyListInSwordRange(campId: number, swordWorldPosition: Vec3) {
        /** 全部单位列表 */
        const unitList = app.combatData.unitRegistrySystem.getAllUnits();
        /** 当前命中目标列表 */
        const targetRuntimeList: BattleUnitRuntime[] = [];
        for (let i = 0; i < unitList.length; i++) {
            /** 当前候选单位 */
            const unitRuntime = unitList[i];
            if (unitRuntime.campId === campId) {
                continue;
            }
            if (!unitRuntime.node.active) {
                continue;
            }

            this.readUnitWorldPosition(unitRuntime, this._targetWorldPosition);
            const distance = Vec3.distance(swordWorldPosition, this._targetWorldPosition);
            if (distance > ORBIT_SWORD_HIT_RADIUS) {
                continue;
            }
            targetRuntimeList.push(unitRuntime);
        }
        return targetRuntimeList;
    }

    /** 构建最终剑数量 */
    private buildSwordCount(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        swordCount: number,
    ) {
        const safeSwordCount = swordCount | 0;
        if (safeSwordCount <= 0) {
            throw new Error(`[OrbitSword] 环绕剑数量必须大于0: swordCount=${swordCount}`);
        }
        return attributeStats.buildSkillCountValue(skillSource.skillPreview, safeSwordCount);
    }

    /** 构建最终持续时间 */
    private buildDuration(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        duration: number,
    ) {
        if (duration <= 0) {
            throw new Error(`[OrbitSword] 环绕剑持续时间必须大于0: duration=${duration}`);
        }
        return attributeStats.buildSkillDurationValue(skillSource.skillPreview, duration);
    }

    /** 构建自动冷却 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[OrbitSword] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'cooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[OrbitSword] 技能冷却时间不能小于0: cooldown=${baseCooldown}`);
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        return attributeStats.buildActiveSkillCooldown(baseCooldown, skillSource.skillPreview);
    }

    /** 按技能等级读取脚本配置数值 */
    private readLevelNumberConfigValue(levelValue: number | number[], skillLevel: number, fieldName: string) {
        if (Array.isArray(levelValue)) {
            return resolveLevelNumberValue(levelValue, skillLevel, 'orbitSword', fieldName);
        }
        const numberValue = Number(levelValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[OrbitSword] 技能脚本配置字段不是数字: field=${fieldName}, value=${levelValue}`);
        }
        return numberValue;
    }

    /** 按当前夹角与旋转速度换算出场间隔 */
    private buildSpawnInterval(angleStep: number) {
        if (angleStep <= 0) {
            throw new Error(`[OrbitSword] 环绕剑夹角必须大于0: angleStep=${angleStep}`);
        }
        return angleStep / ORBIT_SWORD_ROTATE_SPEED;
    }

    /** 在目标受击点播放通用命中特效 */
    private async playCommonHitEffect(targetRuntime: BattleUnitRuntime) {
        /** 受击点世界坐标 */
        const hitWorldPosition = targetRuntime.damagePos.getWorldPosition(this._targetWorldPosition);
        await app.objectPoolManager.spawnEffectAndRecycle(
            COMMON_HIT_EFFECT_POOL_KEY,
            app.combatData.worldRoot.effectRoot,
            hitWorldPosition,
        );
    }

    /** 读取单位世界坐标 */
    private readUnitWorldPosition(unitRuntime: BattleUnitRuntime, out: Vec3) {
        if (unitRuntime.damagePos !== null) {
            if (!unitRuntime.damagePos.isValid) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, out);
                return;
            }
            unitRuntime.damagePos.getWorldPosition(out);
            return;
        }

        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, out);
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[OrbitSword] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 判断自动循环是否仍然有效 */
    private isAutoCastLoopActive(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        if (this._autoCastLoopVersion !== loopVersion) {
            return false;
        }
        if (!this._isAutoCasting) {
            return false;
        }
        if (!skillSource.casterNode.isValid) {
            return false;
        }
        if (!this.node.isValid) {
            return false;
        }
        return true;
    }
}
