import { _decorator, CCFloat, CCInteger, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { SnakeRuneBullet } from '../../../../weapon/bullet/snakeRuneBullet';
import {
    BattleManualSkillIndicatorShape,
    BattleManualSkillIndicatorSize,
    BattleSkillCastResult,
    BattleSkillPrefabConfigPreview,
    BattleSkillSourceRuntime,
} from './baseSkillConfig';
import { BaseManualSkillConfig } from './baseManualSkillConfig';

const { ccclass, property } = _decorator;
const DEGREE_TO_RADIAN = Math.PI / 180;

/** 单发散弹计划 */
interface ShotgunBurstShotPlan {
    /** 当前通道索引 */
    channelIndex: number;
    /** 当前最终角度偏移 */
    angleOffset: number;
    /** 当前发射延迟 */
    delaySeconds: number;
}

/** 霰弹爆发技能脚本 */
@ccclass('ShotgunBurst')
export class ShotgunBurst extends BaseManualSkillConfig {
    /** 散弹预制体 */
    @property({
        type: Prefab,
        displayName: '散弹预制体',
        tooltip: '拖入 shotgunBurst 实际发射的弹丸预制体，要求根节点挂有 SnakeRuneBullet',
    })
    public configProjectilePrefab: Prefab | null = null;

    /** 命中特效预制体 */
    @property({
        type: Prefab,
        displayName: '命中特效预制体',
        tooltip: '拖入散弹命中时播放的特效预制体',
    })
    public configHitEffectPrefab: Prefab | null = null;

    /** 每级发射波次 */
    @property({
        type: [CCInteger],
        displayName: '发射波次',
        tooltip: '每次释放总共发射多少波散弹',
    })
    public configWaveCountByLevel: number[] = [3, 4, 5, 6, 7];

    /** 每级单波弹丸数 */
    @property({
        type: [CCInteger],
        displayName: '单波弹丸数',
        tooltip: '每一波内总共发射多少颗散弹，必须大于等于3',
    })
    public configProjectileCountByLevel: number[] = [6, 7, 8, 9, 10];

    /** 单波持续时间 */
    @property({
        type: CCFloat,
        displayName: '单波持续时间',
        tooltip: '同一波所有散弹在该时间窗口内随机错开发射',
    })
    public configWaveEmitDuration: number = 0.18;

    /** 波次间隔 */
    @property({
        type: CCFloat,
        displayName: '波次间隔',
        tooltip: '相邻两波散弹之间的等待时间',
    })
    public configWaveInterval: number = 0.12;

    /** 弹丸飞行速度 */
    @property({
        type: CCFloat,
        displayName: '弹丸飞行速度',
        tooltip: '散弹飞行速度',
    })
    public configProjectileFlySpeed: number = 900;

    /** 弹丸飞行距离 */
    @property({
        type: CCFloat,
        displayName: '弹丸飞行距离',
        tooltip: '散弹最大飞行距离，同时用于锥形指示器长度',
    })
    public configProjectileFlyDistance: number = 700;

    /** 弹丸命中半径 */
    @property({
        type: CCFloat,
        displayName: '弹丸命中半径',
        tooltip: '单颗散弹飞行碰撞半径',
    })
    public configProjectileHitRadius: number = 18;

    /** 蛇形摆动振幅 */
    @property({
        type: CCFloat,
        displayName: '蛇形振幅',
        tooltip: '单颗散弹围绕主路径左右摆动的最大偏移距离',
    })
    public configSnakeAmplitude: number = 42;

    /** 蛇形摆动波次数 */
    @property({
        type: CCFloat,
        displayName: '蛇形波次数',
        tooltip: '单颗散弹从起点飞到终点过程中总共摆动多少个完整波形',
    })
    public configSnakeWaveCount: number = 1.75;

    /** 抵达终点判定距离 */
    @property({
        type: CCFloat,
        displayName: '抵达阈值',
        tooltip: '散弹距离终点小于该值时，直接收束到终点并结束',
    })
    public configArriveThreshold: number = 12;

    /** 扇形张角 */
    @property({
        type: CCFloat,
        displayName: '扇形张角',
        tooltip: '所有散弹围绕瞄准方向分布的总扇形角度',
    })
    public configSpreadAngle: number = 60;

    /** 通道角度步长 */
    @property({
        type: CCFloat,
        displayName: '通道步长',
        tooltip: '每条火力通道之间的固定角度间隔',
    })
    public configChannelStepAngle: number = 5;

    /** 单颗散弹随机偏移角度 */
    @property({
        type: CCFloat,
        displayName: '随机偏移角度',
        tooltip: '单颗散弹在通道中心角基础上附加的随机偏移角度上限',
    })
    public configRandomOffsetAngle: number = 1.5;

    /** 弹丸对象池预热数量 */
    @property({
        type: CCInteger,
        displayName: '弹丸预热数量',
        tooltip: '技能注册成功时预热的弹丸数量',
    })
    public configProjectileWarmCount: number = 24;

    /** 命中特效对象池预热数量 */
    @property({
        type: CCInteger,
        displayName: '命中特效预热数量',
        tooltip: '技能注册成功时预热的命中特效数量',
    })
    public configHitEffectWarmCount: number = 24;

    /** 已注册弹丸对象池键集合 */
    private _registeredProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键集合 */
    private _registeredHitEffectPoolKeySet: Set<string> = new Set<string>();

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 当前弹丸落点缓存 */
    private _landingWorldPosition: Vec3 = new Vec3();

    /** 当前发射方向缓存 */
    private _shotDirection: Vec3 = new Vec3();

    /** 当前通道中心角缓存 */
    private _channelCenterAngleList: number[] = [];

    /** 当前左区通道索引列表 */
    private _leftChannelIndexList: number[] = [];

    /** 当前中区通道索引列表 */
    private _middleChannelIndexList: number[] = [];

    /** 当前右区通道索引列表 */
    private _rightChannelIndexList: number[] = [];

    constructor() {
        super();
        this.configDesc = '点击释放后，朝瞄准方向连续打出多波散弹，对前方扇形范围内敌人造成伤害。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 103, 108, 109];
        this.configCooldownByLevel = [8, 8, 8, 8, 8];
        this.configDamageByLevel = [45, 65, 85, 105, 125];
        this.configIndicatorShape = BattleManualSkillIndicatorShape.CONICAL;
    }

    /** 注册时预注册对象池 */
    public onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
        return Promise.resolve();
    }

    /** 读取主动技能瞄准器形状 */
    public getManualIndicatorShape() {
        return BattleManualSkillIndicatorShape.CONICAL;
    }

    /** 读取主动技能瞄准器尺寸 */
    public getManualIndicatorSize(skillLevel: number) {
        void skillLevel;
        const indicatorLength = this.buildProjectileFlyDistance(this.configProjectileFlyDistance);
        const indicatorWidth = this.buildIndicatorWidth(indicatorLength, this.buildSpreadAngle(this.configSpreadAngle));
        const indicatorSize: BattleManualSkillIndicatorSize = {
            length: indicatorLength,
            width: indicatorWidth,
            radius: 0,
        };
        return indicatorSize;
    }

    /** 构建当前预制体配置快照 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'aimDirection',
            triggerKey: 'activeCast',
            projectilePrefab: this.configProjectilePrefab,
            hitEffectPrefab: this.configHitEffectPrefab,
            waveCountByLevel: this.configWaveCountByLevel.slice(),
            projectileCountByLevel: this.configProjectileCountByLevel.slice(),
            waveEmitDuration: this.configWaveEmitDuration,
            waveInterval: this.configWaveInterval,
            projectileFlySpeed: this.configProjectileFlySpeed,
            projectileFlyDistance: this.configProjectileFlyDistance,
            projectileHitRadius: this.configProjectileHitRadius,
            snakeAmplitude: this.configSnakeAmplitude,
            snakeWaveCount: this.configSnakeWaveCount,
            arriveThreshold: this.configArriveThreshold,
            spreadAngle: this.configSpreadAngle,
            channelStepAngle: this.configChannelStepAngle,
            randomOffsetAngle: this.configRandomOffsetAngle,
        };
    }

    /** 手动触发一次霰弹爆发 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
        if (castResult.castDirection.lengthSqr() <= 0) {
            throw new Error(`[ShotgunBurst] 技能缺少有效瞄准方向: skillId=${skillSource.skillId}`);
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ShotgunBurst] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const waveCount = this.buildWaveCount(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configWaveCountByLevel, skillSource.skillLevel, 'waveCountByLevel'),
        );
        const projectileCount = this.buildProjectileCount(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configProjectileCountByLevel, skillSource.skillLevel, 'projectileCountByLevel'),
        );
        const waveEmitDuration = this.buildWaveEmitDuration(this.configWaveEmitDuration);
        const waveInterval = this.buildWaveInterval(this.configWaveInterval);
        const spreadAngle = this.buildSpreadAngle(this.configSpreadAngle);
        const channelStepAngle = this.buildChannelStepAngle(this.configChannelStepAngle);
        const randomOffsetAngle = this.buildRandomOffsetAngle(this.configRandomOffsetAngle, channelStepAngle);
        const effectList = this.buildEffectList(skillSource, attributeStats);
        const effectContext = this.buildEffectContext(skillSource);
        this.rebuildChannelIndexGroups(spreadAngle, channelStepAngle);

        const baseDirection = new Vec3(castResult.castDirection.x, castResult.castDirection.y, castResult.castDirection.z);
        baseDirection.normalize();
        for (let waveIndex = 0; waveIndex < waveCount; waveIndex++) {
            const shotPlanList = this.buildWaveShotPlanList(projectileCount, waveEmitDuration, randomOffsetAngle);
            const hasWaveCompleted = await this.executeWaveShotPlanList(
                skillSource,
                attributeStats,
                effectList,
                effectContext,
                baseDirection,
                shotPlanList,
            );
            if (!hasWaveCompleted) {
                return;
            }
            if (waveIndex >= waveCount - 1) {
                continue;
            }
            const hasWaveWaitCompleted = await this.waitForSeconds(waveInterval);
            if (!hasWaveWaitCompleted) {
                return;
            }
        }
    }

    /** 执行单波散弹计划 */
    private async executeWaveShotPlanList(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        baseDirection: Vec3,
        shotPlanList: ShotgunBurstShotPlan[],
    ) {
        let elapsedDelay = 0;
        for (let i = 0; i < shotPlanList.length; i++) {
            const shotPlan = shotPlanList[i];
            const waitSeconds = shotPlan.delaySeconds - elapsedDelay;
            if (waitSeconds > 0) {
                const hasWaitCompleted = await this.waitForSeconds(waitSeconds);
                if (!hasWaitCompleted) {
                    return false;
                }
            }
            elapsedDelay = shotPlan.delaySeconds;
            await this.spawnSingleProjectile(
                skillSource,
                attributeStats,
                effectList,
                effectContext,
                baseDirection,
                shotPlan.angleOffset,
            );
        }
        return true;
    }

    /** 生成单颗散弹 */
    private async spawnSingleProjectile(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        baseDirection: Vec3,
        angleOffset: number,
    ) {
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        this.rotateDirection(baseDirection, angleOffset, this._shotDirection);
        const finalFlyDistance = this.buildFinalProjectileFlyDistance(
            skillSource,
            attributeStats,
            this.configProjectileFlyDistance,
        );
        this._landingWorldPosition.set(
            this._casterWorldPosition.x + this._shotDirection.x * finalFlyDistance,
            this._casterWorldPosition.y + this._shotDirection.y * finalFlyDistance,
            this._casterWorldPosition.z,
        );

        const projectilePoolKey = this.buildProjectilePoolKey(skillSource.skillId);
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            projectilePoolKey,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        bulletNode.active = true;
        bulletNode.setWorldPosition(this._casterWorldPosition);
        bulletNode.angle = Math.atan2(this._shotDirection.y, this._shotDirection.x) * 180 / Math.PI;

        const bulletScript = this.getBulletScript(bulletNode, skillSource.skillId);
        const finalHitRadius = this.buildFinalProjectileHitRadius(
            skillSource,
            attributeStats,
            this.configProjectileHitRadius,
        );
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = this.buildHitEffectPoolKey(skillSource.skillId);
        bulletScript.flySpeed = this.buildProjectileFlySpeed(this.configProjectileFlySpeed);
        bulletScript.flyDistance = finalFlyDistance;
        bulletScript.hitRadius = finalHitRadius;
        bulletScript.damageRange = 0;
        bulletScript.projectileVisualScale = this.buildProjectileVisualScale(finalHitRadius);
        bulletScript.hitEffectScale = this.buildExplosionEffectScale(finalHitRadius);
        bulletScript.snakeAmplitude = this.buildSnakeAmplitude(this.configSnakeAmplitude);
        bulletScript.snakeWaveCount = this.buildSnakeWaveCount(this.configSnakeWaveCount);
        bulletScript.arriveThreshold = this.buildArriveThreshold(this.configArriveThreshold);
        bulletScript.rotateByTangent = true;
        bulletScript.skillHitLength = 0;
        bulletScript.skillHitWidth = 0;
        bulletScript.skillHitRadius = 0;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.skillEffectList = effectList;
        bulletScript.skillEffectContext = effectContext;
        bulletScript.setTargetData(null, this._landingWorldPosition);
        bulletScript.initBullet(this._shotDirection, skillSource.campId);
    }

    /** 构建单波散弹计划 */
    private buildWaveShotPlanList(
        projectileCount: number,
        waveEmitDuration: number,
        randomOffsetAngle: number,
    ) {
        const usedChannelIndexSet: Set<number> = new Set<number>();
        const shotPlanList: ShotgunBurstShotPlan[] = [];
        const channelIndexList = this.buildChannelIndexList();
        const slotIndexList = this.buildRandomizedSlotIndexList(projectileCount);

        shotPlanList.push(this.buildGuaranteeShotPlan(this._leftChannelIndexList, usedChannelIndexSet, randomOffsetAngle, slotIndexList[0], projectileCount, waveEmitDuration));
        shotPlanList.push(this.buildGuaranteeShotPlan(this._middleChannelIndexList, usedChannelIndexSet, randomOffsetAngle, slotIndexList[1], projectileCount, waveEmitDuration));
        shotPlanList.push(this.buildGuaranteeShotPlan(this._rightChannelIndexList, usedChannelIndexSet, randomOffsetAngle, slotIndexList[2], projectileCount, waveEmitDuration));

        for (let i = 3; i < projectileCount; i++) {
            const channelIndex = this.pickRemainingChannelIndex(channelIndexList, usedChannelIndexSet);
            usedChannelIndexSet.add(channelIndex);
            shotPlanList.push(this.buildShotPlan(channelIndex, randomOffsetAngle, slotIndexList[i], projectileCount, waveEmitDuration));
        }

        shotPlanList.sort((leftPlan, rightPlan) => leftPlan.delaySeconds - rightPlan.delaySeconds);
        return shotPlanList;
    }

    /** 构建左中右保底散弹计划 */
    private buildGuaranteeShotPlan(
        regionChannelIndexList: number[],
        usedChannelIndexSet: Set<number>,
        randomOffsetAngle: number,
        slotIndex: number,
        projectileCount: number,
        waveEmitDuration: number,
    ) {
        const channelIndex = this.pickRandomChannelIndex(regionChannelIndexList);
        usedChannelIndexSet.add(channelIndex);
        return this.buildShotPlan(channelIndex, randomOffsetAngle, slotIndex, projectileCount, waveEmitDuration);
    }

    /** 构建单颗散弹计划 */
    private buildShotPlan(
        channelIndex: number,
        randomOffsetAngle: number,
        slotIndex: number,
        projectileCount: number,
        waveEmitDuration: number,
    ) {
        const channelCenterAngle = this._channelCenterAngleList[channelIndex];
        if (channelCenterAngle === undefined) {
            throw new Error(`[ShotgunBurst] 通道中心角不存在: channelIndex=${channelIndex}`);
        }
        const angleOffset = channelCenterAngle + this.buildRandomAngleOffset(randomOffsetAngle);
        return {
            channelIndex: channelIndex,
            angleOffset: angleOffset,
            delaySeconds: this.buildShotDelaySeconds(slotIndex, projectileCount, waveEmitDuration),
        } as ShotgunBurstShotPlan;
    }

    /** 构建随机通道顺序槽位列表 */
    private buildRandomizedSlotIndexList(projectileCount: number) {
        const slotIndexList: number[] = [];
        for (let i = 0; i < projectileCount; i++) {
            slotIndexList.push(i);
        }
        this.shuffleNumberList(slotIndexList);
        return slotIndexList;
    }

    /** 优先挑选当前波未使用通道 */
    private pickRemainingChannelIndex(channelIndexList: number[], usedChannelIndexSet: Set<number>) {
        const unusedChannelIndexList: number[] = [];
        for (let i = 0; i < channelIndexList.length; i++) {
            const channelIndex = channelIndexList[i];
            if (usedChannelIndexSet.has(channelIndex)) {
                continue;
            }
            unusedChannelIndexList.push(channelIndex);
        }
        if (unusedChannelIndexList.length > 0) {
            return this.pickRandomChannelIndex(unusedChannelIndexList);
        }
        return this.pickRandomChannelIndex(channelIndexList);
    }

    /** 构建完整通道索引列表 */
    private buildChannelIndexList() {
        const channelIndexList: number[] = [];
        for (let i = 0; i < this._channelCenterAngleList.length; i++) {
            channelIndexList.push(i);
        }
        return channelIndexList;
    }

    /** 重建火力通道分组 */
    private rebuildChannelIndexGroups(spreadAngle: number, channelStepAngle: number) {
        this._channelCenterAngleList.length = 0;
        this._leftChannelIndexList.length = 0;
        this._middleChannelIndexList.length = 0;
        this._rightChannelIndexList.length = 0;

        const halfSpreadAngle = spreadAngle * 0.5;
        const channelCount = Math.floor(spreadAngle / channelStepAngle) + 1;
        if (channelCount < 3) {
            throw new Error(`[ShotgunBurst] 火力通道数量必须大于等于3: spreadAngle=${spreadAngle}, channelStepAngle=${channelStepAngle}`);
        }

        for (let i = 0; i < channelCount; i++) {
            this._channelCenterAngleList.push(-halfSpreadAngle + i * channelStepAngle);
        }

        const leftCount = Math.floor(channelCount / 3);
        const rightCount = Math.floor(channelCount / 3);
        const middleCount = channelCount - leftCount - rightCount;
        if (leftCount <= 0 || middleCount <= 0 || rightCount <= 0) {
            throw new Error(`[ShotgunBurst] 左中右区域通道划分失败: channelCount=${channelCount}`);
        }

        for (let i = 0; i < leftCount; i++) {
            this._leftChannelIndexList.push(i);
        }
        for (let i = leftCount; i < leftCount + middleCount; i++) {
            this._middleChannelIndexList.push(i);
        }
        for (let i = leftCount + middleCount; i < channelCount; i++) {
            this._rightChannelIndexList.push(i);
        }
    }

    /** 构建锥形指示器末端宽度 */
    private buildIndicatorWidth(length: number, spreadAngle: number) {
        const halfSpreadRadian = spreadAngle * 0.5 * DEGREE_TO_RADIAN;
        const width = Math.tan(halfSpreadRadian) * length * 2;
        if (width <= 0) {
            throw new Error(`[ShotgunBurst] 锥形指示器宽度必须大于0: length=${length}, spreadAngle=${spreadAngle}`);
        }
        return width;
    }

    /** 构建随机角度偏移 */
    private buildRandomAngleOffset(randomOffsetAngle: number) {
        if (randomOffsetAngle <= 0) {
            return 0;
        }
        return (Math.random() * 2 - 1) * randomOffsetAngle;
    }

    /** 构建单颗散弹发射延迟 */
    private buildShotDelaySeconds(slotIndex: number, projectileCount: number, waveEmitDuration: number) {
        const slotSpan = waveEmitDuration / projectileCount;
        const slotStart = slotSpan * slotIndex;
        return slotStart + Math.random() * slotSpan;
    }

    /** 随机打乱数字列表 */
    private shuffleNumberList(numberList: number[]) {
        for (let i = numberList.length - 1; i > 0; i--) {
            const swapIndex = Math.floor(Math.random() * (i + 1));
            const currentValue = numberList[i];
            numberList[i] = numberList[swapIndex];
            numberList[swapIndex] = currentValue;
        }
    }

    /** 随机抽取一个通道索引 */
    private pickRandomChannelIndex(channelIndexList: number[]) {
        if (channelIndexList.length <= 0) {
            throw new Error('[ShotgunBurst] 通道索引列表不能为空');
        }
        const randomIndex = Math.floor(Math.random() * channelIndexList.length);
        return channelIndexList[randomIndex];
    }

    /** 旋转基础方向得到当前散弹方向 */
    private rotateDirection(baseDirection: Vec3, angleOffset: number, out: Vec3) {
        const angleRadian = angleOffset * DEGREE_TO_RADIAN;
        const cosValue = Math.cos(angleRadian);
        const sinValue = Math.sin(angleRadian);
        out.set(
            baseDirection.x * cosValue - baseDirection.y * sinValue,
            baseDirection.x * sinValue + baseDirection.y * cosValue,
            0,
        );
        out.normalize();
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ShotgunBurst] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 构建波次数量 */
    private buildWaveCount(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        waveCount: number,
    ) {
        const safeWaveCount = waveCount | 0;
        if (safeWaveCount <= 0) {
            throw new Error(`[ShotgunBurst] 波次数必须大于0: skillId=${skillSource.skillId}, waveCount=${waveCount}`);
        }
        const finalWaveCount = attributeStats.buildSkillCountValue(this.buildAttributeSkillPreview(), safeWaveCount);
        if (finalWaveCount <= 0) {
            throw new Error(`[ShotgunBurst] 最终波次数必须大于0: skillId=${skillSource.skillId}, finalWaveCount=${finalWaveCount}`);
        }
        return finalWaveCount;
    }

    /** 构建单波弹丸数 */
    private buildProjectileCount(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        projectileCount: number,
    ) {
        const safeProjectileCount = projectileCount | 0;
        if (safeProjectileCount < 3) {
            throw new Error(`[ShotgunBurst] 单波弹丸数必须大于等于3: skillId=${skillSource.skillId}, projectileCount=${projectileCount}`);
        }
        const finalProjectileCount = attributeStats.buildSkillCountValue(this.buildAttributeSkillPreview(), safeProjectileCount);
        if (finalProjectileCount < 3) {
            throw new Error(`[ShotgunBurst] 最终单波弹丸数必须大于等于3: skillId=${skillSource.skillId}, finalProjectileCount=${finalProjectileCount}`);
        }
        return finalProjectileCount;
    }

    /** 构建单波持续时间 */
    private buildWaveEmitDuration(waveEmitDuration: number) {
        if (waveEmitDuration <= 0) {
            throw new Error(`[ShotgunBurst] 单波持续时间必须大于0: waveEmitDuration=${waveEmitDuration}`);
        }
        return waveEmitDuration;
    }

    /** 构建波次间隔 */
    private buildWaveInterval(waveInterval: number) {
        if (waveInterval < 0) {
            throw new Error(`[ShotgunBurst] 波次间隔不能小于0: waveInterval=${waveInterval}`);
        }
        return waveInterval;
    }

    /** 构建弹丸飞行速度 */
    private buildProjectileFlySpeed(projectileFlySpeed: number) {
        if (projectileFlySpeed <= 0) {
            throw new Error(`[ShotgunBurst] 弹丸飞行速度必须大于0: projectileFlySpeed=${projectileFlySpeed}`);
        }
        return projectileFlySpeed;
    }

    /** 构建弹丸飞行距离 */
    private buildProjectileFlyDistance(projectileFlyDistance: number) {
        if (projectileFlyDistance <= 0) {
            throw new Error(`[ShotgunBurst] 弹丸飞行距离必须大于0: projectileFlyDistance=${projectileFlyDistance}`);
        }
        return projectileFlyDistance;
    }

    /** 构建扇形张角 */
    private buildSpreadAngle(spreadAngle: number) {
        if (spreadAngle <= 0) {
            throw new Error(`[ShotgunBurst] 扇形张角必须大于0: spreadAngle=${spreadAngle}`);
        }
        return spreadAngle;
    }

    /** 构建通道角度步长 */
    private buildChannelStepAngle(channelStepAngle: number) {
        if (channelStepAngle <= 0) {
            throw new Error(`[ShotgunBurst] 通道角度步长必须大于0: channelStepAngle=${channelStepAngle}`);
        }
        return channelStepAngle;
    }

    /** 构建随机偏移角度 */
    private buildRandomOffsetAngle(randomOffsetAngle: number, channelStepAngle: number) {
        if (randomOffsetAngle < 0) {
            throw new Error(`[ShotgunBurst] 随机偏移角度不能小于0: randomOffsetAngle=${randomOffsetAngle}`);
        }
        if (randomOffsetAngle > channelStepAngle * 0.5) {
            throw new Error(`[ShotgunBurst] 随机偏移角度不能超过通道半步长: randomOffsetAngle=${randomOffsetAngle}, channelStepAngle=${channelStepAngle}`);
        }
        return randomOffsetAngle;
    }

    /** 构建弹丸命中半径 */
    private buildProjectileHitRadius(projectileHitRadius: number) {
        if (projectileHitRadius <= 0) {
            throw new Error(`[ShotgunBurst] 弹丸命中半径必须大于0: projectileHitRadius=${projectileHitRadius}`);
        }
        return projectileHitRadius;
    }

    /** 构建蛇形振幅 */
    private buildSnakeAmplitude(snakeAmplitude: number) {
        if (snakeAmplitude < 0) {
            throw new Error(`[ShotgunBurst] 蛇形振幅不能小于0: snakeAmplitude=${snakeAmplitude}`);
        }
        return snakeAmplitude;
    }

    /** 构建蛇形波次数 */
    private buildSnakeWaveCount(snakeWaveCount: number) {
        if (snakeWaveCount < 0) {
            throw new Error(`[ShotgunBurst] 蛇形波次数不能小于0: snakeWaveCount=${snakeWaveCount}`);
        }
        return snakeWaveCount;
    }

    /** 构建抵达终点阈值 */
    private buildArriveThreshold(arriveThreshold: number) {
        if (arriveThreshold <= 0) {
            throw new Error(`[ShotgunBurst] 抵达终点阈值必须大于0: arriveThreshold=${arriveThreshold}`);
        }
        return arriveThreshold;
    }

    /** 构建最终弹丸飞行距离 */
    private buildFinalProjectileFlyDistance(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        projectileFlyDistance: number,
    ) {
        void skillSource;
        const baseProjectileFlyDistance = this.buildProjectileFlyDistance(projectileFlyDistance);
        const finalProjectileFlyDistance = attributeStats.buildSkillRangeValue(baseProjectileFlyDistance, this.buildAttributeSkillPreview());
        if (finalProjectileFlyDistance <= 0) {
            throw new Error(`[ShotgunBurst] 最终弹丸飞行距离必须大于0: finalProjectileFlyDistance=${finalProjectileFlyDistance}`);
        }
        return finalProjectileFlyDistance;
    }

    /** 构建最终弹丸命中半径 */
    private buildFinalProjectileHitRadius(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        projectileHitRadius: number,
    ) {
        void skillSource;
        const baseProjectileHitRadius = this.buildProjectileHitRadius(projectileHitRadius);
        const finalProjectileHitRadius = attributeStats.buildSkillRangeValue(baseProjectileHitRadius, this.buildAttributeSkillPreview());
        if (finalProjectileHitRadius <= 0) {
            throw new Error(`[ShotgunBurst] 最终弹丸命中半径必须大于0: finalProjectileHitRadius=${finalProjectileHitRadius}`);
        }
        return finalProjectileHitRadius;
    }

    /** 构建弹丸对象池预热数量 */
    private buildProjectileWarmCount(projectileWarmCount: number) {
        const safeProjectileWarmCount = projectileWarmCount | 0;
        if (safeProjectileWarmCount <= 0) {
            throw new Error(`[ShotgunBurst] 弹丸对象池预热数量必须大于0: projectileWarmCount=${projectileWarmCount}`);
        }
        return safeProjectileWarmCount;
    }

    /** 构建命中特效对象池预热数量 */
    private buildHitEffectWarmCount(hitEffectWarmCount: number) {
        const safeHitEffectWarmCount = hitEffectWarmCount | 0;
        if (safeHitEffectWarmCount <= 0) {
            throw new Error(`[ShotgunBurst] 命中特效对象池预热数量必须大于0: hitEffectWarmCount=${hitEffectWarmCount}`);
        }
        return safeHitEffectWarmCount;
    }

    /** 构建供属性系统使用的最小技能预览 */
    private buildAttributeSkillPreview(): BattleSkillPrefabConfigPreview {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
        };
    }

    /** 构建伤害效果列表 */
    private buildEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        const baseDamage = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'damageByLevel');
        const finalDamage = attributeStats.buildSkillFinalDamage(this.buildAttributeSkillPreview(), baseDamage);
        const damageEffectTemplate = this.findEffectTemplateByKey('damage');
        return [{
            effectId: damageEffectTemplate.effectId,
            name: damageEffectTemplate.name,
            effectKey: damageEffectTemplate.effectKey,
            value: finalDamage,
            duration: 0,
        }];
    }

    /** 构建效果上下文 */
    private buildEffectContext(skillSource: BattleSkillSourceRuntime) {
        return {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        } as EffectApplyContext;
    }

    /** 按效果键查找效果模板 */
    private findEffectTemplateByKey(effectKey: string) {
        const effectRuntimeMap = app.effectRuntimeData.effectRuntimeMap;
        const effectRuntimeList = Array.from(effectRuntimeMap.values());
        for (let i = 0; i < effectRuntimeList.length; i++) {
            const effectRuntime = effectRuntimeList[i];
            if (effectRuntime.effectKey === effectKey) {
                return effectRuntime;
            }
        }
        throw new Error(`[ShotgunBurst] 效果模板不存在: effectKey=${effectKey}`);
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[ShotgunBurst] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 确保弹丸对象池已注册 */
    private ensureProjectilePoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredProjectilePoolKeySet.has(projectilePoolKey)) {
            if (this.configProjectilePrefab === null) {
                throw new Error(`[ShotgunBurst] 弹丸预制体未配置: skillId=${skillId}`);
            }
            app.objectPoolManager.registerConfig(
                projectilePoolKey,
                this.configProjectilePrefab,
                this.buildProjectileWarmCount(this.configProjectileWarmCount),
                9999,
                'SnakeRuneBullet',
            );
            this._registeredProjectilePoolKeySet.add(projectilePoolKey);
        }

        const hitEffectPoolKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectPoolKeySet.has(hitEffectPoolKey)) {
            return;
        }
        if (this.configHitEffectPrefab === null) {
            throw new Error(`[ShotgunBurst] 命中特效预制体未配置: skillId=${skillId}`);
        }
        app.objectPoolManager.registerConfig(
            hitEffectPoolKey,
            this.configHitEffectPrefab,
            this.buildHitEffectWarmCount(this.configHitEffectWarmCount),
            9999,
        );
        this._registeredHitEffectPoolKeySet.add(hitEffectPoolKey);
    }

    /** 获取标准子弹脚本 */
    private getBulletScript(bulletNode: Node, skillId: number) {
        const bulletScript = bulletNode.getComponent(SnakeRuneBullet);
        if (bulletScript === null) {
            throw new Error(`[ShotgunBurst] 弹丸节点缺少 SnakeRuneBullet 组件: skillId=${skillId}, node=${bulletNode.name}`);
        }
        return bulletScript;
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_shotgunBurst_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildHitEffectPoolKey(skillId: number) {
        return `skill_${skillId}_shotgunBurst_hit`;
    }
}
