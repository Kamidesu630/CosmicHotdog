import { validateWeaponFeatures } from '../../model/weaponEquipmentFeatures';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { ColorAffixRuntime } from '../../cfg/colorAffixRuntimeData';
import { EntryLevelRuntime } from '../../cfg/entryRuntimeData';
import { WeaponEntryLevelRuntime } from '../../cfg/weaponEntryRuntimeData';
import { LocalCacheMgr, LocalCacheModule } from '../../framework/manager/localCacheMgr';
import { EnemySpawnData, SpawnWaveRuntime } from '../battle/systems/spawn/enemySpawnData';
import { HeroController } from '../entity/hero/heroController';
import { BattleMode, BattleBackpackItem } from '../../model/combatData';
import type { SideQuestSaveData } from '../battle/systems/battleSideQuestSystem';
import type { BattleBossSaveData, BattleEnemySaveState } from '../battle/systems/spawn/enemySpawnSystems';
import type { TreasureBoxSaveEntry } from '../battle/systems/treasureBoxSystem';
import type { TreasureLocationSaveData } from '../battle/systems/treasureLocationData';
import type { WeaponLoadout, EquipmentSnapshot } from '../../model/equipmentData';
import type { LogicalDropSave } from '../battle/systems/dropRegistrySystem';
import { validateEnemySpawnScaling } from '../battle/systems/spawn/enemyStageBalance';
import { endlessModeRules } from '../battle/systems/spawn/endlessModeRules';

/** 局内词条存档数据 */
interface BattleSaveEntryData {
    /** 词条编号 */
    entryId: number;
    /** 词条等级 */
    level: number;
    /** 词条状态栏槽位 */
    slotIndex: number;
}

/** 局内武器存档数据 */
interface BattleSaveWeaponData {
    /** 武器词条编号 */
    entryId: number;
    /** 武器等级 */
    level: number;
    /** 武器栏槽位 */
    slotIndex: number;
}

/** 局内战斗存档数据 */
export interface BattleSaveSnapshot {
    /** 本局装备穿戴与临时实例，账号原装备不随局内换装改变 */
    equipment?: EquipmentSnapshot;
    /** 保存时的战斗固定数值尺度，旧存档缺失时按原始尺度换算 */
    combatValueScale?: number;
    /** 未领取的怪物经验/勾玉账本，旧版本没有。 */
    logicalDrops?: LogicalDropSave[];
    /** 本场已经锁定的增益，旧存档缺失时不补吃下场道具。 */
    battleBuffs?: number[];
    /** 本局定位来源与剩余冷却，旧存档没有 */
    treasureLocation?: TreasureLocationSaveData;
    /** 本局初始武器绑定及增伤，旧存档没有此字段 */
    initialWeaponLoadout?: WeaponLoadout;
    /** 存档结构版本 */
    version: number;
    /** 新无尽规则版本，旧无尽存档不能套入新波次。 */
    endlessRulesVersion?: number;
    /** 战斗模式 */
    battleMode: BattleMode;
    /** 地图编号 */
    mapId: number;
    /** 地图生成种子，旧存档使用开发阶段固定种子 */
    worldSeed?: number;
    /** 本局最初的出生地块，旧存档固定为原点地块 */
    spawnChunk?: { x: number; y: number };
    /** 英雄编号 */
    heroId: number;
    /** 需要重开的波次编号 */
    wave: number;
    /** 是否重开 Boss 波 */
    isBossWave: boolean;
    /** 场上 Boss 及生成进度，旧存档没有此字段 */
    bosses?: BattleBossSaveData;
    /** 已知地块的宝箱记录，旧存档没有此字段 */
    treasureBoxes?: TreasureBoxSaveEntry[];
    /** 局内累计战斗时间 */
    battleElapsedSeconds: number;
    /** 局内剩余倒计时 */
    battleRemainTime: number;
    /** 白天超时后的狂暴状态，旧存档没有此字段 */
    isEnemyRampage?: boolean;
    /** 随机奖励任务存档，旧版本没有此字段 */
    sideQuests?: SideQuestSaveData;
    /** 英雄当前生命值 */
    heroHp: number;
    /** 英雄世界坐标，旧存档没有此字段 */
    heroWorldPosition?: {
        /** 世界横坐标 */
        x: number;
        /** 世界纵坐标 */
        y: number;
        /** 世界深度坐标 */
        z: number;
    };
    /** 英雄当前等级 */
    heroLevel: number;
    /** 当前等级经验 */
    heroExperience: number;
    /** 本局累计获得经验 */
    totalBattleExperience: number;
    /** 保存时普通鬼火的经验单位，旧存档使用一；用于配置换算后的续局兼容。 */
    experienceUnit?: number;
    /** 本局暂存金币 */
    battleGoldGain: number;
    /** 局内暂存背包，旧版八号存档没有该字段且装备已入库 */
    battleBackpack?: BattleBackpackItem[];
    /** 本局完整观看的激励广告次数 */
    rewardedAdCount: number;
    /** 本局已使用的广告复活次数，旧存档没有此字段。 */
    reviveCount?: number;
    /** 本局已使用的复活币次数，旧存档没有此字段。 */
    reviveCoinUseCount?: number;
    /** 本局剩余免费刷新词条次数 */
    affixRerollRemainCount: number;
    /** 本局剩余广告刷新词条次数 */
    affixAdRerollRemainCount: number;
    /** 本局剩余全都要广告次数 */
    takeAllAdRemainCount: number;
    /** 已选属性词条 */
    entryList: BattleSaveEntryData[];
    /** 已选武器 */
    weaponList: BattleSaveWeaponData[];
    /** 已选彩词条编号，0 表示未选择 */
    colorAffixId: number;
}

/** 局内战斗存档系统 */
export class BattleSaveSystem {
    /** 普通关卡存档缓存键 */
    private readonly _normalCacheKey: string = 'battle_save';
    /** 无尽模式存档缓存键 */
    private readonly _endlessCacheKey: string = 'endless_battle_save';
    /** 当前支持的存档结构版本 */
    private readonly _saveVersion: number = 8;
    /** 本地缓存管理器 */
    private _localCacheMgr: LocalCacheMgr;
    /** 当前会话是否允许读写局内战斗存档 */
    private _isEnabled: boolean;
    /** 本次进入战斗待恢复的存档 */
    private _pendingSnapshot: BattleSaveSnapshot = null;
    /** 本次恢复战斗需要继承的完整观看广告次数 */
    private _resumedRewardedAdCount: number = 0;

    constructor(localCacheMgr: LocalCacheMgr, isEnabled: boolean = true) {
        this._localCacheMgr = localCacheMgr;
        this._isEnabled = isEnabled;
    }

    /** 恢复当前会话的局内战斗存档能力 */
    public enable() {
        this._isEnabled = true;
    }

    /** 保存当前局内战斗进度 */
    public saveCurrentBattle() {
        // 教程退出后从头开始，不生成常规续局快照。
        if (app.combatData.mapId === 0) return;
        // 日出退散已确定胜利，避免切后台时重新写入待结算战斗。
        if (app.combatData.isSunriseVictoryPending) return;
        if (!this._isEnabled) {
            return;
        }
        if (!app.combatData.isBattleFlowActive) {
            return;
        }
        const heroStats = app.combatData.heroData.stats;
        const enemySpawnSystems = app.combatData.enemySpawnSystems;
        if (heroStats === null || enemySpawnSystems === null) {
            throw new Error('[BattleSaveSystem] 战斗运行时尚未初始化，无法保存局内进度');
        }
        const waveProgress = enemySpawnSystems.getSaveWaveProgress();
        const entryList: BattleSaveEntryData[] = [];
        heroStats.entryLevelMap.forEach((level, entryId) => {
            const slotIndex = heroStats.entryStatusSlotMap.get(entryId);
            if (slotIndex === undefined) {
                throw new Error(`[BattleSaveSystem] 词条缺少状态栏槽位: entryId=${entryId}`);
            }
            entryList.push({ entryId, level, slotIndex });
        });
        entryList.sort((leftEntry, rightEntry) => leftEntry.slotIndex - rightEntry.slotIndex);

        const weaponList: BattleSaveWeaponData[] = [];
        const ownedWeaponList = app.combatData.heroData.weapon.ownedWeaponList;
        for (let i = 0; i < ownedWeaponList.length; i++) {
            const weaponData = ownedWeaponList[i];
            weaponList.push({
                entryId: weaponData.entryId,
                level: weaponData.level,
                slotIndex: weaponData.slotIndex,
            });
        }

        /** 保存时英雄所在的世界坐标 */
        const heroWorldPosition = app.combatData.heroData.node.worldPosition;
        const snapshot: BattleSaveSnapshot = {
            equipment: app.combatData.battleEquipment.snapshot(),
            combatValueScale: 10,
            logicalDrops: app.combatData.dropRegistrySystem.getLogicalRewardSaveData(),
            battleBuffs: app.combatData.battleBuffs.slice(),
            experienceUnit: app.dataConfig.getTable('dropItemData')['502'].effectValue[0],
            version: this._saveVersion,
            endlessRulesVersion: app.combatData.isEndlessMode ? 4 : undefined,
            battleMode: app.combatData.battleMode,
            mapId: app.combatData.mapId,
            worldSeed: app.combatData.worldSeed,
            spawnChunk: { ...app.combatData.spawnChunk },
            heroId: app.userModel.useHeroId,
            initialWeaponLoadout: { ...app.combatData.heroData.weapon.initialWeaponLoadout },
            wave: waveProgress.wave,
            isBossWave: waveProgress.isBossWave,
            bosses: enemySpawnSystems.getBossSaveData(),
            treasureBoxes: app.combatData.dropRegistrySystem.getTreasureBoxSaveData(),
            treasureLocation: app.combatData.dropRegistrySystem.treasureLocation.getSaveData(),
            battleElapsedSeconds: app.combatData.battleTimeSystem.elapsedSeconds,
            battleRemainTime: app.combatData.battleRemainTime,
            isEnemyRampage: app.combatData.isEnemyRampage,
            sideQuests: app.combatData.commonBattleHUD.getSideQuestSaveData(),
            heroHp: heroStats.currentHp,
            heroWorldPosition: {
                x: heroWorldPosition.x,
                y: heroWorldPosition.y,
                z: heroWorldPosition.z,
            },
            heroLevel: heroStats.currentLevel,
            heroExperience: heroStats.currentExperience,
            totalBattleExperience: heroStats.currentTotalBattleExperience,
            battleGoldGain: app.combatData.battleGoldGain,
            battleBackpack: app.combatData.getBattleBackpackSaveData(),
            rewardedAdCount: app.sdkMgr.currentLevelRewardedAdCount,
            reviveCount: app.combatData.reviveCount,
            reviveCoinUseCount: app.combatData.reviveCoinUseCount,
            affixRerollRemainCount: app.combatData.affixRerollRemainCount,
            affixAdRerollRemainCount: app.combatData.affixAdRerollRemainCount,
            takeAllAdRemainCount: app.combatData.takeAllAdRemainCount,
            entryList,
            weaponList,
            colorAffixId: app.combatData.colorAffixId,
        };
        this._localCacheMgr.setObject(LocalCacheModule.BATTLE, this.getCacheKey(snapshot.battleMode), snapshot);
    }

    /** 判断是否存在可继续的局内存档 */
    public async hasUsableSave(battleMode: BattleMode = BattleMode.NORMAL) {
        const snapshot = this.readSnapshot(battleMode);
        if (snapshot === null) {
            return false;
        }
        if (snapshot.version !== this._saveVersion) {
            this.clearSave(battleMode);
            return false;
        }
        // 配置加载异常向上暴露并保留存档，不能进入下方损坏存档删除分支。
        await this.ensureSnapshotConfig(snapshot, battleMode);
        try {
            await this.validateSnapshot(snapshot, battleMode);
            return true;
        }
        catch (error) {
            console.warn('[BattleSaveSystem] 局内存档不可用，已删除', error);
            this.clearSave(battleMode);
            return false;
        }
    }

    /** 是否存在当前局内存档 */
    public get hasCurrentSave() {
        if (!this._isEnabled) {
            return false;
        }
        return this._localCacheMgr.has(LocalCacheModule.BATTLE, this.getCacheKey(app.combatData.battleMode));
    }

    /** 读取并设置本次战斗待恢复的存档 */
    public async prepareResume(battleMode: BattleMode = BattleMode.NORMAL) {
        const snapshot = this.readSnapshot(battleMode);
        if (snapshot === null) {
            throw new Error('[BattleSaveSystem] 不存在可继续的局内存档');
        }
        // 直接续局也必须等待目标波次，不能依赖此前是否检查过存档。
        await this.ensureSnapshotConfig(snapshot, battleMode);
        try {
            await this.validateSnapshot(snapshot, battleMode);
        }
        catch (error) {
            this.clearSave(battleMode);
            throw new Error(`[BattleSaveSystem] 局内存档校验失败: ${error}`);
        }
        this._pendingSnapshot = snapshot;
        this._resumedRewardedAdCount = snapshot.rewardedAdCount;
        app.combatData.mapId = snapshot.mapId;
        app.combatData.battleMode = snapshot.battleMode;
        app.userModel.useHeroId = snapshot.heroId;
    }

    /** 是否存在待恢复存档 */
    public get hasPendingResume() {
        return this._pendingSnapshot !== null;
    }

    /** 恢复本局增益，永不读取当前账号待生效道具。 */
    public get pendingBattleBuffs() {
        /** 已通过版本和关卡校验的快照。 */
        const buffs = this._pendingSnapshot.battleBuffs;
        if (buffs !== undefined && (!Array.isArray(buffs) || new Set(buffs).size !== buffs.length
            || buffs.some(id => ![20006, 20008, 20009, 20010, 20011].includes(id)))) throw new Error('[BattleSaveSystem] 本局增益存档非法');
        return buffs === undefined ? [] : buffs.slice();
    }

    /** 待恢复的英雄世界坐标，新开战斗或旧存档没有坐标 */
    public get pendingHeroWorldPosition() {
        if (this._pendingSnapshot === null) {
            return undefined;
        }
        return this._pendingSnapshot.heroWorldPosition;
    }

    /** 地图与英雄创建前恢复本局装备，旧存档从账号原有装备开始 */
    public get pendingEquipment() {
        if (this._pendingSnapshot === null) throw new Error('[BattleSaveSystem] 没有待恢复的局内装备');
        return this._pendingSnapshot.equipment;
    }

    /** 恢复原局地形，旧存档必须保留当时使用的固定种子 */
    public get pendingWorldSeed() {
        if (this._pendingSnapshot === null) {
            throw new Error('[BattleSaveSystem] 没有待恢复的地图种子');
        }
        return this._pendingSnapshot.worldSeed === undefined ? 9527 : this._pendingSnapshot.worldSeed;
    }

    /** 出生地块独立于英雄当前坐标，旧存档保留原点规则 */
    public get pendingSpawnChunk() {
        if (this._pendingSnapshot === null) {
            throw new Error('[BattleSaveSystem] 没有待恢复的出生地块');
        }
        return this._pendingSnapshot.spawnChunk === undefined ? { x: 0, y: 0 } : this._pendingSnapshot.spawnChunk;
    }

    /** 旧局内存档不凭当前装备额外增加武器或增伤 */
    public get pendingWeaponLoadout(): WeaponLoadout {
        if (this._pendingSnapshot === null) throw new Error('[BattleSaveSystem] 没有待恢复的武器绑定');
        return this._pendingSnapshot.initialWeaponLoadout === undefined
            ? { entryId: 0, skillDamageBonusPercent: 0 }
            : { ...this._pendingSnapshot.initialWeaponLoadout };
    }

    /** 待恢复的已知宝箱记录，新开战斗及旧存档没有此字段 */
    public get pendingTreasureBoxes() {
        if (this._pendingSnapshot === null) {
            return undefined;
        }
        return this._pendingSnapshot.treasureBoxes;
    }

    /** 读取并清空本次恢复战斗需要继承的完整观看广告次数 */
    public consumeResumedRewardedAdCount() {
        const rewardedAdCount = this._resumedRewardedAdCount;
        this._resumedRewardedAdCount = 0;
        return rewardedAdCount;
    }

    /** 放弃局内存档并按存档进度上报关卡退出 */
    public abandonSave(battleMode: BattleMode = BattleMode.NORMAL) {
        const snapshot = this.readSnapshot(battleMode);
        if (snapshot === null) {
            throw new Error('[BattleSaveSystem] 局内存档不存在，无法放弃');
        }
        if (battleMode === BattleMode.NORMAL) {
            app.sdkMgr.trackSavedLevelExit(
                snapshot.mapId,
                snapshot.battleElapsedSeconds,
                snapshot.wave,
                snapshot.battleGoldGain,
                snapshot.rewardedAdCount,
            );
        }
        this.clearSave(battleMode);
    }

    /** 在英雄与刷怪系统初始化完成后恢复战斗 */
    public async restorePendingBattle() {
        const snapshot = this._pendingSnapshot;
        if (snapshot === null) {
            return;
        }
        try {
            this.restoreHeroBuild(snapshot);
            app.combatData.battleTimeSystem.restoreElapsedSeconds(snapshot.battleElapsedSeconds);
            app.combatData.dropRegistrySystem.treasureLocation.rebaseRestoredTime(snapshot.battleElapsedSeconds);
            app.combatData.battleRemainTime = snapshot.battleRemainTime;
            // 旧存档的超时狂暴状态不再带入无时间限制的关卡。
            app.combatData.isEnemyRampage = false;
            if (snapshot.reviveCount !== undefined || snapshot.reviveCoinUseCount !== undefined) {
                app.combatData.restoreReviveCounts(snapshot.reviveCount === undefined ? 0 : snapshot.reviveCount,
                    snapshot.reviveCoinUseCount === undefined ? 0 : snapshot.reviveCoinUseCount);
            }
            app.combatData.setBattleGoldGain(snapshot.battleGoldGain);
            // 旧存档的装备已发放，不能再次补发，只恢复新增字段内的暂存物品。
            if (snapshot.battleBackpack !== undefined) app.combatData.restoreBattleBackpack(snapshot.battleBackpack);
            if (snapshot.logicalDrops !== undefined) {
                await app.combatData.dropRegistrySystem.restoreLogicalRewards(
                    snapshot.logicalDrops, app.combatData.playerCollisionSystem.cityRoads,
                );
            }
            app.combatData.initializeAffixRerollRemainCount(snapshot.affixRerollRemainCount);
            app.combatData.initializeEntrySelectAdRemainCount(
                snapshot.affixAdRerollRemainCount,
                snapshot.takeAllAdRemainCount,
            );
            app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
            await app.combatData.enemySpawnSystems.resumeFromSaveWave(snapshot.wave, snapshot.isBossWave, snapshot.bosses);
            await app.combatData.commonBattleHUD.restoreSideQuests(snapshot.sideQuests, snapshot.battleElapsedSeconds);
            // 普通怪沿用原有读档重刷规则，狂暴阶段恢复时重新追加本阶段狼群。
            this._pendingSnapshot = null;
        }
        catch (error) {
            this.clearSave();
            throw error;
        }
    }

    /** 地图初始化前只读取当前存档的本局定位快照 */
    public get pendingTreasureLocation() {
        return this._pendingSnapshot === null ? undefined : this._pendingSnapshot.treasureLocation;
    }

    /** 删除局内存档 */
    public clearSave(battleMode: BattleMode = app.combatData.battleMode) {
        this._pendingSnapshot = null;
        this._resumedRewardedAdCount = 0;
        if (!this._isEnabled) {
            return;
        }
        this._localCacheMgr.remove(LocalCacheModule.BATTLE, this.getCacheKey(battleMode));
    }

    /** 读取原始存档 */
    private readSnapshot(battleMode: BattleMode) {
        if (!this._isEnabled) {
            return null;
        }
        const cacheKey = this.getCacheKey(battleMode);
        if (!this._localCacheMgr.has(LocalCacheModule.BATTLE, cacheKey)) {
            return null;
        }
        const snapshot = this._localCacheMgr.getObject<BattleSaveSnapshot>(
            LocalCacheModule.BATTLE,
            cacheKey,
            null,
        );
        if (snapshot === null) {
            return null;
        }
        return snapshot;
    }

    /** 校验存档前加载目标波次，加载失败不视为存档损坏。 */
    private async ensureSnapshotConfig(snapshot: BattleSaveSnapshot, expectedBattleMode: BattleMode) {
        await app.dataConfig.ensureLoaded();
        // 存档属于外部输入；非法模式或地图交由完整校验报错，不请求错误的波次资源。
        if (snapshot.battleMode === BattleMode.NORMAL && expectedBattleMode === BattleMode.NORMAL
            && Number.isInteger(snapshot.mapId)) {
            /** 当前存档地图对应的固定波次表。 */
            const map = app.dataConfig.getTable<Record<string, { spawnWave: string }>>('mapData')[String(snapshot.mapId)];
            if (map !== undefined) await app.dataConfig.ensureSpawnWaveLoaded(map.spawnWave);
        }
    }

    /** 校验局内存档与当前配置是否匹配 */
    private async validateSnapshot(snapshot: BattleSaveSnapshot, expectedBattleMode: BattleMode) {
        if (snapshot.combatValueScale !== undefined && snapshot.combatValueScale !== 10) {
            throw new Error(`[BattleSaveSystem] 战斗数值尺度不兼容: scale=${snapshot.combatValueScale}`);
        }
        /** 校验前的局内背包条目数，用于持久化已删除装备的清理结果 */
        const backpackCount = snapshot.battleBackpack === undefined ? 0 : snapshot.battleBackpack.length;
        if (snapshot.battleBackpack !== undefined) app.combatData.validateBattleBackpack(snapshot.battleBackpack);
        if (snapshot.version !== this._saveVersion) {
            throw new Error(`[BattleSaveSystem] 存档版本不兼容: version=${snapshot.version}`);
        }
        if (snapshot.battleMode !== BattleMode.NORMAL && snapshot.battleMode !== BattleMode.ENDLESS) {
            throw new Error(`[BattleSaveSystem] 存档战斗模式非法: battleMode=${snapshot.battleMode}`);
        }
        if (snapshot.battleMode !== expectedBattleMode) {
            throw new Error(`[BattleSaveSystem] 存档战斗模式不匹配: expected=${expectedBattleMode}, actual=${snapshot.battleMode}`);
        }
        if (!Number.isInteger(snapshot.mapId) || !Number.isInteger(snapshot.heroId)) {
            throw new Error('[BattleSaveSystem] 地图或英雄编号非法');
        }
        if (snapshot.worldSeed !== undefined && (!Number.isInteger(snapshot.worldSeed)
            || snapshot.worldSeed < 0 || snapshot.worldSeed > 4294967295)) {
            throw new Error('[BattleSaveSystem] 地图种子非法');
        }
        if (snapshot.spawnChunk !== undefined && (snapshot.spawnChunk === null
            || !Number.isSafeInteger(snapshot.spawnChunk.x) || !Number.isSafeInteger(snapshot.spawnChunk.y))) {
            throw new Error('[BattleSaveSystem] 出生地块坐标非法');
        }
        if (!Number.isFinite(snapshot.battleElapsedSeconds) || snapshot.battleElapsedSeconds < 0) {
            throw new Error(`[BattleSaveSystem] 局内累计战斗时间非法: battleElapsedSeconds=${snapshot.battleElapsedSeconds}`);
        }
        if (!Number.isFinite(snapshot.battleRemainTime) || snapshot.battleRemainTime < 0) {
            throw new Error(`[BattleSaveSystem] 局内剩余倒计时非法: battleRemainTime=${snapshot.battleRemainTime}`);
        }
        if (snapshot.isEnemyRampage !== undefined && typeof snapshot.isEnemyRampage !== 'boolean') {
            throw new Error('[BattleSaveSystem] 怪物狂暴状态非法');
        }
        if (!Number.isFinite(snapshot.heroHp) || snapshot.heroHp <= 0) {
            throw new Error(`[BattleSaveSystem] 英雄生命值非法: heroHp=${snapshot.heroHp}`);
        }
        if (snapshot.heroWorldPosition !== undefined) {
            /** 存档提供的英雄世界坐标 */
            const heroWorldPosition = snapshot.heroWorldPosition;
            if (heroWorldPosition === null || !Number.isFinite(heroWorldPosition.x)
                || !Number.isFinite(heroWorldPosition.y) || !Number.isFinite(heroWorldPosition.z)) {
                throw new Error('[BattleSaveSystem] 英雄世界坐标非法');
            }
        }
        if (!Number.isInteger(snapshot.heroLevel) || snapshot.heroLevel <= 0) {
            throw new Error(`[BattleSaveSystem] 英雄等级非法: heroLevel=${snapshot.heroLevel}`);
        }
        if (!Number.isFinite(snapshot.heroExperience) || snapshot.heroExperience < 0) {
            throw new Error(`[BattleSaveSystem] 英雄经验非法: heroExperience=${snapshot.heroExperience}`);
        }
        if (!Number.isFinite(snapshot.totalBattleExperience) || snapshot.totalBattleExperience < 0) {
            throw new Error(`[BattleSaveSystem] 本局累计经验非法: totalBattleExperience=${snapshot.totalBattleExperience}`);
        }
        if (snapshot.experienceUnit !== undefined && (!Number.isFinite(snapshot.experienceUnit) || snapshot.experienceUnit <= 0)) {
            throw new Error('[BattleSaveSystem] 存档经验单位非法');
        }
        if (!Number.isInteger(snapshot.battleGoldGain) || snapshot.battleGoldGain < 0) {
            throw new Error(`[BattleSaveSystem] 本局暂存金币非法: battleGoldGain=${snapshot.battleGoldGain}`);
        }
        if (!Number.isInteger(snapshot.rewardedAdCount) || snapshot.rewardedAdCount < 0) {
            throw new Error(`[BattleSaveSystem] 本局完整观看广告次数非法: rewardedAdCount=${snapshot.rewardedAdCount}`);
        }
        for (const key of ['reviveCount', 'reviveCoinUseCount'] as const) {
            if (snapshot[key] !== undefined && (!Number.isSafeInteger(snapshot[key]) || snapshot[key] < 0)) {
                throw new Error(`[BattleSaveSystem] 本局复活次数非法: ${key}=${snapshot[key]}`);
            }
        }
        if (!Number.isInteger(snapshot.affixRerollRemainCount) || snapshot.affixRerollRemainCount < 0) {
            throw new Error(`[BattleSaveSystem] 本局免费刷新词条次数非法: affixRerollRemainCount=${snapshot.affixRerollRemainCount}`);
        }
        if (!Number.isInteger(snapshot.affixAdRerollRemainCount) || snapshot.affixAdRerollRemainCount < 0) {
            throw new Error(`[BattleSaveSystem] 本局广告刷新词条次数非法: affixAdRerollRemainCount=${snapshot.affixAdRerollRemainCount}`);
        }
        if (!Number.isInteger(snapshot.takeAllAdRemainCount) || snapshot.takeAllAdRemainCount < 0) {
            throw new Error(`[BattleSaveSystem] 本局全都要广告次数非法: takeAllAdRemainCount=${snapshot.takeAllAdRemainCount}`);
        }
        if (!Array.isArray(snapshot.entryList) || !Array.isArray(snapshot.weaponList)) {
            throw new Error('[BattleSaveSystem] 词条或武器存档列表非法');
        }
        const mapDataTable = app.dataConfig.getTable<Record<string, unknown>>('mapData');
        if (mapDataTable[String(snapshot.mapId)] === undefined) {
            throw new Error(`[BattleSaveSystem] 存档地图不存在: mapId=${snapshot.mapId}`);
        }

        await app.heroRuntimeData.ensureInitialized();
        await app.entryRuntimeData.ensureInitialized();
        await app.weaponEntryRuntimeData.ensureInitialized();
        await app.colorAffixRuntimeData.ensureInitialized();
        app.heroRuntimeData.getHeroRuntime(snapshot.heroId);
        if (snapshot.initialWeaponLoadout !== undefined) {
            /** 外部存档提供的开局武器绑定 */
            const loadout = snapshot.initialWeaponLoadout;
            if (loadout === null || !Number.isSafeInteger(loadout.entryId) || loadout.entryId < 0 ||
                !Number.isFinite(loadout.skillDamageBonusPercent) || loadout.skillDamageBonusPercent < 0 ||
                (loadout.entryId === 0 && loadout.skillDamageBonusPercent !== 0)) {
                throw new Error('[BattleSaveSystem] 初始武器绑定存档非法');
            }
            if (loadout.features !== undefined) validateWeaponFeatures(loadout.features, loadout.entryId);
            if (loadout.entryId > 0 && app.weaponEntryRuntimeData.getWeaponEntryRuntime(loadout.entryId).isAdvance) {
                throw new Error('[BattleSaveSystem] 初始武器绑定必须为基础词条');
            }
        }

        const enemySpawnData = new EnemySpawnData();
        enemySpawnData.initUI(snapshot.mapId, snapshot.battleMode);
        /** 怪物配置，用于校验外部存档目标。 */
        const unitTable = app.dataConfig.getTable<Record<string, { unitType: string }>>('unitData');
        /** 旧考核保留原名单完成当前波，下一新波开始使用随机精英。 */
        const endlessRulesMigrated = snapshot.battleMode === BattleMode.ENDLESS && snapshot.endlessRulesVersion < 3;
        if (snapshot.battleMode === BattleMode.ENDLESS) {
            if (![1, 2, 3, 4].includes(snapshot.endlessRulesVersion)) throw new Error('[BattleSaveSystem] 旧无尽存档与新版波次不兼容');
            if (snapshot.bosses === undefined || snapshot.bosses.endlessWave === undefined) throw new Error('[BattleSaveSystem] 无尽缺少考核进度');
            if (snapshot.endlessRulesVersion === 4 && snapshot.bosses.endlessSchedule === undefined) throw new Error('[BattleSaveSystem] 无尽缺少独立考核调度');
            /** 旧版重建原精英名单，新版必须记录完整随机名单。 */
            const eliteIds = endlessRulesMigrated
                ? enemySpawnData.buildLegacyEndlessWave(snapshot.wave, snapshot.endlessRulesVersion).enemySpawnList
                    .filter(entry => unitTable[String(entry.enemyId)].unitType === 'elites').map(entry => entry.enemyId)
                : snapshot.bosses.endlessWave.eliteIds;
            if (!Array.isArray(eliteIds)) throw new Error('[BattleSaveSystem] 无尽精英名单缺失');
            enemySpawnData.prepareEndlessWave(snapshot.wave, eliteIds, snapshot.worldSeed === undefined ? 0 : snapshot.worldSeed);
        }
        const saveWaveRuntime = enemySpawnData.getCurrentStageRuntime().waveMap.get(snapshot.wave);
        if (saveWaveRuntime === undefined || saveWaveRuntime.bossWave !== snapshot.isBossWave) {
            throw new Error(`[BattleSaveSystem] 存档波次不存在或类型不匹配: wave=${snapshot.wave}`);
        }
        /** 旧人口规则按原模板校验后迁移考核条目，普通怪仍沿用当前波重开。 */
        const endlessPopulationMigrated = snapshot.battleMode === BattleMode.ENDLESS && snapshot.endlessRulesVersion === 1;
        if (endlessPopulationMigrated) {
            this.migrateEndlessWavePopulation(snapshot, enemySpawnData.buildLegacyEndlessWave(snapshot.wave), saveWaveRuntime, unitTable);
        }
        if (endlessRulesMigrated) {
            snapshot.bosses.endlessWave.eliteIds = saveWaveRuntime.enemySpawnList
                .filter(entry => unitTable[String(entry.enemyId)].unitType === 'elites').map(entry => entry.enemyId);
            snapshot.endlessRulesVersion = 3;
        }
        if (snapshot.bosses !== undefined) {
            if (snapshot.bosses.endlessSchedule !== undefined && snapshot.battleMode !== BattleMode.ENDLESS) {
                throw new Error('[BattleSaveSystem] 普通模式不能包含无尽考核调度');
            }
            if (snapshot.bosses.finalEliteSpawned !== undefined
                && (typeof snapshot.bosses.finalEliteSpawned !== 'boolean'
                    || (snapshot.bosses.finalEliteSpawned && (snapshot.mapId !== 1 || snapshot.battleMode !== BattleMode.NORMAL)))) {
                throw new Error('[BattleSaveSystem] 第一关通关精英生成状态非法');
            }
            if (snapshot.bosses.finalElite !== undefined) {
                this.validateEnemyState(snapshot.bosses.finalElite, 'elites', unitTable);
                /** 通关精英必须来自第一关配置中的最后一个精英条目 */
                const target = enemySpawnData.getCurrentStageRuntime().finalEliteTarget;
                /** 独立恢复的精英状态 */
                const entry = snapshot.bosses.finalElite;
                if (snapshot.mapId !== 1 || snapshot.battleMode !== BattleMode.NORMAL || snapshot.bosses.finalEliteSpawned !== true || target === undefined
                    || target.wave !== entry.wave || target.entryIndex !== entry.entryIndex
                    || enemySpawnData.getCurrentStageRuntime().waveMap.get(target.wave).enemySpawnList[target.entryIndex].enemyId !== entry.enemyId) {
                    throw new Error('[BattleSaveSystem] 第一关通关精英来源非法');
                }
            }
            if (snapshot.bosses.sequenceSupport !== undefined && (typeof snapshot.bosses.sequenceSupport !== 'boolean'
                || !enemySpawnData.getCurrentStageRuntime().advanceByRemaining || !saveWaveRuntime.bossWave)) {
                throw new Error('[BattleSaveSystem] 顺序Boss支援存档标记非法');
            }
            if (snapshot.bosses.supportElapsedSeconds !== undefined
                && (!Number.isFinite(snapshot.bosses.supportElapsedSeconds) || snapshot.bosses.supportElapsedSeconds < 0
                    || snapshot.battleMode !== BattleMode.NORMAL || snapshot.mapId <= 1 || !saveWaveRuntime.bossWave)) {
                throw new Error('[BattleSaveSystem] 首领战程序刷怪存档时间非法');
            }
            if (snapshot.bosses.supportRound !== undefined
                && (!Number.isSafeInteger(snapshot.bosses.supportRound) || snapshot.bosses.supportRound < 0)) {
                throw new Error('[BattleSaveSystem] 首领支援轮次非法');
            }
            if (snapshot.bosses.settlement !== undefined
                && (!Number.isFinite(snapshot.bosses.settlement.remainingSeconds)
                    || snapshot.bosses.settlement.remainingSeconds < -1
                    || typeof snapshot.bosses.settlement.ready !== 'boolean')) {
                throw new Error('[BattleSaveSystem] Boss 结算状态非法');
            }
            /** 本次地图的波次配置 */
            const stage = enemySpawnData.getCurrentStageRuntime();
            if (snapshot.bosses.eliteSchedule !== undefined) {
                /** 精英独立调度只属于普通顺序波次模式。 */
                const schedule = snapshot.bosses.eliteSchedule;
                if (!stage.advanceByRemaining || !Array.isArray(schedule.waves) || !Array.isArray(schedule.entries)
                    || !Number.isFinite(schedule.cooldownRemaining) || schedule.cooldownRemaining < 0 || schedule.cooldownRemaining > 45) {
                    throw new Error('[BattleSaveSystem] 精英队列或冷却非法');
                }
                /** 已到达精英波的生成进度，禁止重复或越过主序列。 */
                const eliteProgress = new Map<number, number[]>();
                /** 校验队列按原波次顺序排列。 */
                let previousEliteIndex = -1;
                for (const progress of schedule.waves) {
                    /** 当前精英配置与主表位置。 */
                    const source = stage.waveMap.get(progress.wave);
                    /** 当前精英波在主表的位置。 */
                    const sourceIndex = stage.waveList.indexOf(source);
                    if (source === undefined || source.bossWave || source.advanceTimeout !== 0
                        || sourceIndex <= previousEliteIndex
                        || (snapshot.bosses.sequenceSupport !== true && sourceIndex > stage.waveList.indexOf(saveWaveRuntime))
                        || !Array.isArray(progress.spawnedCounts) || progress.spawnedCounts.length !== source.enemySpawnList.length
                        || source.enemySpawnList.some((entry, index) => unitTable[String(entry.enemyId)].unitType !== 'elites'
                            || !Number.isSafeInteger(progress.spawnedCounts[index]) || progress.spawnedCounts[index] < 0
                            || progress.spawnedCounts[index] > entry.count)) {
                        throw new Error('[BattleSaveSystem] 精英波生成进度非法');
                    }
                    previousEliteIndex = sourceIndex;
                    eliteProgress.set(progress.wave, progress.spawnedCounts);
                }
                if ((schedule.lastWave !== undefined && !eliteProgress.has(schedule.lastWave))
                    || (schedule.lastWave === undefined && schedule.cooldownRemaining !== 0)) {
                    throw new Error('[BattleSaveSystem] 最近精英波非法');
                }
                /** 各精英条目的存活快照数不能超过实际生成数量。 */
                const aliveCounts = new Map<string, number>();
                for (const entry of schedule.entries) {
                    this.validateEnemyState(entry, 'elites', unitTable);
                    /** 快照对应的原生成条目。 */
                    const progress = eliteProgress.get(entry.wave);
                    if (progress === undefined || !Number.isInteger(entry.entryIndex) || entry.entryIndex < 0
                        || entry.entryIndex >= progress.length
                        || stage.waveMap.get(entry.wave).enemySpawnList[entry.entryIndex].enemyId !== entry.enemyId) {
                        throw new Error('[BattleSaveSystem] 精英快照来源非法');
                    }
                    /** 当前条目的唯一计数键。 */
                    const key = `${entry.wave}:${entry.entryIndex}`;
                    aliveCounts.set(key, (aliveCounts.has(key) ? aliveCounts.get(key) : 0) + 1);
                    if (aliveCounts.get(key) > progress[entry.entryIndex]) throw new Error('[BattleSaveSystem] 精英存活数量超过生成数量');
                }
            }
            /** 防止同一生成条目重复记录 */
            const progressKeys = new Set<string>();
            for (const progress of snapshot.bosses.endlessSchedule === undefined ? snapshot.bosses.spawnCounts : []) {
                /** 生成条目的来源波次 */
                const waveRuntime = stage.waveMap.get(progress.wave);
                if (waveRuntime === undefined || !Number.isInteger(progress.entryIndex)
                    || progress.entryIndex < 0 || progress.entryIndex >= waveRuntime.enemySpawnList.length
                    || !Number.isInteger(progress.count) || progress.count < 0
                    || progress.count > waveRuntime.enemySpawnList[progress.entryIndex].count
                    || waveRuntime.startTime > saveWaveRuntime.startTime
                    || unitTable[String(waveRuntime.enemySpawnList[progress.entryIndex].enemyId)].unitType !== 'boss'
                    || progressKeys.has(`${progress.wave}:${progress.entryIndex}`)) {
                    throw new Error('[BattleSaveSystem] Boss 生成进度非法');
                }
                progressKeys.add(`${progress.wave}:${progress.entryIndex}`);
            }
            for (const entry of snapshot.bosses.entries) {
                this.validateEnemyState(entry, 'boss', unitTable);
                if (entry.wave !== undefined && snapshot.bosses.endlessSchedule === undefined) {
                    /** 存档 Boss 的来源波次 */
                    const waveRuntime = stage.waveMap.get(entry.wave);
                    if (waveRuntime === undefined || !Number.isInteger(entry.entryIndex)
                        || entry.entryIndex < 0 || entry.entryIndex >= waveRuntime.enemySpawnList.length
                        || waveRuntime.enemySpawnList[entry.entryIndex].enemyId !== entry.enemyId
                        || !progressKeys.has(`${entry.wave}:${entry.entryIndex}`)) {
                        throw new Error('[BattleSaveSystem] Boss 来源波次非法');
                    }
                }
            }
        }
        if (snapshot.battleMode === BattleMode.ENDLESS) {
            if (snapshot.bosses.endlessSchedule === undefined) this.validateEndlessWaveState(snapshot, saveWaveRuntime, unitTable);
            else this.validateEndlessIndependentSchedule(snapshot, saveWaveRuntime, enemySpawnData, unitTable);
        }
        if (snapshot.sideQuests !== undefined) {
            if (snapshot.sideQuests.endlessKillCount !== undefined
                && (!Number.isSafeInteger(snapshot.sideQuests.endlessKillCount) || snapshot.sideQuests.endlessKillCount < 0)) {
                throw new Error('[BattleSaveSystem] 无尽击杀数量非法');
            }
            for (const entry of snapshot.sideQuests.entries) {
                if (entry.targetState !== undefined) {
                    this.validateEnemyState(entry.targetState, 'elites', unitTable);
                    if (entry.targetState.enemyId !== entry.enemyId) {
                        throw new Error('[BattleSaveSystem] 支线精英存档目标不匹配');
                    }
                }
            }
        }
        for (let i = 0; i < snapshot.entryList.length; i++) {
            const entryData = snapshot.entryList[i];
            const entryRuntime = app.entryRuntimeData.getEntryRuntime(entryData.entryId);
            if ((snapshot.battleMode === BattleMode.ENDLESS
                ? app.entryRuntimeData.getEntryLevelRuntime(entryData.entryId, entryData.level, true) : entryRuntime.levelMap.get(entryData.level)) === undefined) {
                throw new Error(`[BattleSaveSystem] 词条等级不存在: entryId=${entryData.entryId}, level=${entryData.level}`);
            }
        }
        for (let i = 0; i < snapshot.weaponList.length; i++) {
            const weaponData = snapshot.weaponList[i];
            const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(weaponData.entryId);
            if ((snapshot.battleMode === BattleMode.ENDLESS
                ? app.weaponEntryRuntimeData.getWeaponEntryLevelRuntime(weaponData.entryId, weaponData.level, true) : weaponEntryRuntime.levelMap.get(weaponData.level)) === undefined) {
                throw new Error(`[BattleSaveSystem] 武器等级不存在: entryId=${weaponData.entryId}, level=${weaponData.level}`);
            }
        }
        if (snapshot.colorAffixId !== 0) {
            app.colorAffixRuntimeData.getRuntime(snapshot.colorAffixId);
        }
        /** 完整校验后才换算旧战斗的剩余生命，并与背包清理共用一次保存 */
        const combatValuesMigrated = this.migrateCombatValues(snapshot);
        if (endlessRulesMigrated || combatValuesMigrated || snapshot.battleBackpack !== undefined && snapshot.battleBackpack.length !== backpackCount) {
            this._localCacheMgr.setObject(LocalCacheModule.BATTLE, this.getCacheKey(snapshot.battleMode), snapshot);
        }
    }

    /** v3增加群数后重定位精英和首领条目，保留已生成、已死亡和存活快照。 */
    private migrateEndlessWavePopulation(snapshot: BattleSaveSnapshot, previous: SpawnWaveRuntime, current: SpawnWaveRuntime,
        units: Record<string, { unitType: string }>) {
        this.validateEndlessWaveState(snapshot, previous, units);
        /** 两版考核条目顺序不变，只有前置常规怪条目数量发生变化。 */
        const oldTargets = previous.enemySpawnList.map((entry, index) => ({ entry, index }))
            .filter(value => units[String(value.entry.enemyId)].unitType !== 'enemy');
        const newTargets = current.enemySpawnList.map((entry, index) => ({ entry, index }))
            .filter(value => units[String(value.entry.enemyId)].unitType !== 'enemy');
        if (oldTargets.length !== newTargets.length) throw new Error('[BattleSaveSystem] 无尽考核目标数量不匹配，无法迁移');
        /** 旧条目到新条目的固定映射。 */
        const targetIndices = new Map<number, number>();
        /** 常规怪按新模板重开，考核目标恢复旧生成进度。 */
        const counts = current.enemySpawnList.map(() => 0);
        for (let index = 0; index < oldTargets.length; index++) {
            /** 同一序号的考核目标，编号必须保持一致。 */
            const before = oldTargets[index], after = newTargets[index];
            if (before.entry.enemyId !== after.entry.enemyId) throw new Error('[BattleSaveSystem] 无尽考核物种不匹配，无法迁移');
            targetIndices.set(before.index, after.index);
            counts[after.index] = snapshot.bosses.endlessWave.spawnedCounts[before.index];
        }
        /** 迁移入口只接受原有考核条目，不能把非法索引兜底成普通怪。 */
        const remap = (index: number) => {
            if (!targetIndices.has(index)) throw new Error('[BattleSaveSystem] 无尽考核来源非法，无法迁移');
            return targetIndices.get(index);
        };
        for (const entry of snapshot.bosses.endlessWave.elites) entry.entryIndex = remap(entry.entryIndex);
        for (const entry of snapshot.bosses.entries) {
            if (entry.wave !== undefined) entry.entryIndex = remap(entry.entryIndex);
        }
        for (const progress of snapshot.bosses.spawnCounts) progress.entryIndex = remap(progress.entryIndex);
        snapshot.bosses.endlessWave.spawnedCounts = counts;
        snapshot.endlessRulesVersion = 2;
    }

    /** 独立无尽考核跨普通波校验，禁止读档重复生成或伪造完成进度。 */
    private validateEndlessIndependentSchedule(snapshot: BattleSaveSnapshot, wave: SpawnWaveRuntime,
        data: EnemySpawnData, units: Record<string, { unitType: string }>) {
        /** 当前普通波及独立考核调度快照。 */
        const state = snapshot.bosses.endlessWave;
        /** 独立调度的有效时间与完成进度。 */
        const schedule = snapshot.bosses.endlessSchedule;
        /** 普通波只恢复普通怪，精英和首领由独立考核恢复。 */
        const normalEntries = wave.enemySpawnList.filter(entry => units[String(entry.enemyId)].unitType === 'enemy');
        if (!Number.isFinite(schedule.elapsedSeconds) || schedule.elapsedSeconds < 0
            || !Number.isSafeInteger(schedule.lastWave) || schedule.lastWave < 0 || schedule.lastWave % 5 !== 0
            || schedule.lastWave < Math.floor(wave.wave / 5) * 5
            || schedule.lastWave > endlessModeRules.getAssessmentWave(wave.wave, schedule.elapsedSeconds)
            || !Number.isSafeInteger(schedule.completedBossWave) || schedule.completedBossWave < 0
            || schedule.completedBossWave % 10 !== 0 || schedule.completedBossWave > schedule.lastWave
            || schedule.completedBossWave >= wave.wave
            || !Number.isSafeInteger(schedule.completedWave) || schedule.completedWave < 0 || schedule.completedWave >= wave.wave
            || !Array.isArray(schedule.assessments) || !Array.isArray(state.elites)
            || !Array.isArray(state.spawnedCounts) || state.spawnedCounts.length !== normalEntries.length
            || state.spawnedCounts.some((count, index) => !Number.isSafeInteger(count) || count < 0 || count > normalEntries[index].count)) {
            throw new Error('[BattleSaveSystem] 无尽独立调度进度非法');
        }
        /** 保存目标与已经生成的数量逐项对应。 */
        const targets = new Map<string, { enemyId: number; spawnedCount: number; alive: number }>();
        /** 考核必须保持严格递增，完成的首领阶段不可重刷。 */
        let previousWave = schedule.completedBossWave;
        /** 待完成首领来源，核对正式首领的生成进度。 */
        const bossTargets = new Set<string>();
        for (const assessment of schedule.assessments) {
            if (!Number.isSafeInteger(assessment.wave) || assessment.wave <= previousWave || assessment.wave % 5 !== 0
                || assessment.wave > schedule.lastWave || !Array.isArray(assessment.eliteIds)) {
                throw new Error('[BattleSaveSystem] 无尽考核顺序非法');
            }
            previousWave = assessment.wave;
            /** 指定名单重新构建本次独立考核，不改变当前普通波。 */
            const source = data.buildEndlessAssessment(assessment.wave, assessment.eliteIds);
            if (!Array.isArray(assessment.spawnedCounts) || assessment.spawnedCounts.length !== source.enemySpawnList.length) {
                throw new Error('[BattleSaveSystem] 无尽考核条目数量非法');
            }
            source.enemySpawnList.forEach((entry, index) => {
                /** 已生成数量只允许零至配置数量。 */
                const count = assessment.spawnedCounts[index];
                if (!Number.isSafeInteger(count) || count < 0 || count > entry.count) throw new Error('[BattleSaveSystem] 无尽考核生成进度非法');
                /** 同波同下标唯一标识目标。 */
                const key = assessment.wave + ':' + index;
                targets.set(key, { enemyId: entry.enemyId, spawnedCount: count, alive: 0 });
                if (units[String(entry.enemyId)].unitType === 'boss') bossTargets.add(key);
            });
            if (schedule.completedWave >= assessment.wave) throw new Error('[BattleSaveSystem] 无尽成绩越过未完成考核');
        }
        if (schedule.assessments.filter(assessment => assessment.wave % 10 === 0).length
            !== Math.floor(schedule.lastWave / 10) - schedule.completedBossWave / 10) {
            throw new Error('[BattleSaveSystem] 无尽未完成首领考核缺失');
        }
        for (const entry of state.elites) this.validateEnemyState(entry, 'elites', units);
        for (const entry of [...state.elites, ...snapshot.bosses.entries.filter(entry => !entry.skipBossDeathSettlement)]) {
            /** 存活目标必须来自已生成考核条目。 */
            const target = targets.get(entry.wave + ':' + entry.entryIndex);
            if (target === undefined || target.enemyId !== entry.enemyId || ++target.alive > target.spawnedCount) {
                throw new Error('[BattleSaveSystem] 无尽考核存活目标来源非法');
            }
        }
        for (const progress of snapshot.bosses.spawnCounts) {
            /** 首领生成记录与独立考核共用相同下标。 */
            const key = progress.wave + ':' + progress.entryIndex;
            if (!bossTargets.delete(key) || targets.get(key).spawnedCount !== progress.count) {
                throw new Error('[BattleSaveSystem] 无尽首领生成进度不一致');
            }
        }
        if (bossTargets.size > 0 || (snapshot.bosses.settlement !== undefined && snapshot.bosses.settlement.ready)) {
            throw new Error('[BattleSaveSystem] 无尽首领进度或拾取阶段非法');
        }
    }

    /** 旧无尽考核目标与生成条目逐项核对，仅用于历史存档迁移。 */
    private validateEndlessWaveState(snapshot: BattleSaveSnapshot, wave: SpawnWaveRuntime,
        units: Record<string, { unitType: string }>) {
        if (snapshot.bosses === undefined || snapshot.bosses.endlessWave === undefined) throw new Error('[BattleSaveSystem] 无尽缺少考核进度');
        /** 当前波完整生成进度。 */
        const state = snapshot.bosses.endlessWave;
        if (!Array.isArray(state.spawnedCounts) || state.spawnedCounts.length !== wave.enemySpawnList.length
            || !Array.isArray(state.elites) || state.spawnedCounts.some((count, index) =>
                !Number.isSafeInteger(count) || count < 0 || count > wave.enemySpawnList[index].count)) {
            throw new Error('[BattleSaveSystem] 无尽生成进度非法');
        }
        /** 各精英条目已经恢复的存活数量。 */
        const aliveCounts = new Map<number, number>();
        for (const entry of state.elites) {
            this.validateEnemyState(entry, 'elites', units);
            if (entry.wave !== wave.wave || !Number.isInteger(entry.entryIndex) || entry.entryIndex < 0
                || entry.entryIndex >= wave.enemySpawnList.length || wave.enemySpawnList[entry.entryIndex].enemyId !== entry.enemyId) {
                throw new Error('[BattleSaveSystem] 无尽精英来源非法');
            }
            aliveCounts.set(entry.entryIndex, (aliveCounts.has(entry.entryIndex) ? aliveCounts.get(entry.entryIndex) : 0) + 1);
            if (aliveCounts.get(entry.entryIndex) > state.spawnedCounts[entry.entryIndex]) throw new Error('[BattleSaveSystem] 无尽存活精英超过生成数量');
        }
        /** 调试追加首领不属于考核，也不参与主波阻塞。 */
        const mainBosses = snapshot.bosses.entries.filter(entry => !entry.skipBossDeathSettlement);
        if (mainBosses.length > 1 || (snapshot.bosses.settlement !== undefined
            && (!wave.bossWave || mainBosses.length > 0 || snapshot.bosses.settlement.ready))) {
            throw new Error('[BattleSaveSystem] 无尽首领拾取阶段非法');
        }
        for (const progress of snapshot.bosses.spawnCounts) {
            if (progress.wave !== wave.wave || progress.count !== state.spawnedCounts[progress.entryIndex]) {
                throw new Error('[BattleSaveSystem] 无尽首领生成进度不一致');
            }
        }
        for (const entry of mainBosses) {
            if (entry.wave !== wave.wave || state.spawnedCounts[entry.entryIndex] !== 1) throw new Error('[BattleSaveSystem] 无尽首领存活进度非法');
        }
        if (wave.bossWave && snapshot.bosses.spawnCounts.length !== 1) throw new Error('[BattleSaveSystem] 无尽首领缺少生成进度');
    }

    /** 只换算存档中的绝对生命，角色养成与敌方基础属性会从新配置重建 */
    private migrateCombatValues(snapshot: BattleSaveSnapshot) {
        if (snapshot.combatValueScale === 10) return false;
        snapshot.heroHp *= 10;
        if (snapshot.bosses !== undefined) {
            if (snapshot.bosses.finalElite !== undefined) snapshot.bosses.finalElite.hp *= 10;
            if (snapshot.bosses.eliteSchedule !== undefined) {
                for (const enemy of snapshot.bosses.eliteSchedule.entries) enemy.hp *= 10;
            }
            for (const enemy of snapshot.bosses.entries) enemy.hp *= 10;
        }
        if (snapshot.sideQuests !== undefined) {
            for (const quest of snapshot.sideQuests.entries) {
                if (quest.targetState !== undefined) quest.targetState.hp *= 10;
            }
        }
        snapshot.combatValueScale = 10;
        return true;
    }

    /** 校验需要恢复的 Boss 与支线精英必要状态 */
    private validateEnemyState(entry: BattleEnemySaveState, unitType: string, table: Record<string, { unitType: string }>) {
        if (entry.spawnScaling !== undefined) validateEnemySpawnScaling(entry.spawnScaling);
        if (!Number.isInteger(entry.enemyId) || table[String(entry.enemyId)] === undefined
            || table[String(entry.enemyId)].unitType !== unitType
            || !Number.isFinite(entry.hp) || entry.hp <= 0
            || !Number.isFinite(entry.baseMultiplier) || entry.baseMultiplier <= 0
            || typeof entry.hatred !== 'boolean' || typeof entry.skipBossDeathSettlement !== 'boolean'
            || !Number.isFinite(entry.position.x) || !Number.isFinite(entry.position.y) || !Number.isFinite(entry.position.z)) {
            throw new Error('[BattleSaveSystem] Boss 或支线精英状态非法');
        }
    }

    /** 获取指定战斗模式的独立存档键 */
    private getCacheKey(battleMode: BattleMode) {
        if (battleMode === BattleMode.NORMAL) {
            return this._normalCacheKey;
        }
        if (battleMode === BattleMode.ENDLESS) {
            return this._endlessCacheKey;
        }
        throw new Error(`[BattleSaveSystem] 不支持的战斗模式: battleMode=${battleMode}`);
    }

    /** 恢复英雄构筑与生命值 */
    private restoreHeroBuild(snapshot: BattleSaveSnapshot) {
        const heroStats = app.combatData.heroData.stats;
        const heroWeapon = app.combatData.heroData.weapon;
        const heroController = app.combatData.heroData.node.getComponent(HeroController);
        if (heroController === null) {
            throw new Error('[BattleSaveSystem] 英雄控制器不存在，无法恢复局内存档');
        }
        // 续局完全按保存的武器列表恢复，不能残留初始化时加入的一级武器。
        heroWeapon.ownedWeaponList.length = 0;

        for (let i = 0; i < snapshot.entryList.length; i++) {
            const entryData = snapshot.entryList[i];
            const entryLevelRuntime = (app.combatData.isEndlessMode
                ? app.entryRuntimeData.getEntryLevelRuntime(entryData.entryId, entryData.level, true)
                : app.entryRuntimeData.getEntryRuntime(entryData.entryId).levelMap.get(entryData.level)) as EntryLevelRuntime;
            const hasApplied = heroStats.applyEntryLevelByGm(entryLevelRuntime, entryData.slotIndex);
            if (!hasApplied) {
                throw new Error(`[BattleSaveSystem] 词条恢复失败: entryId=${entryData.entryId}`);
            }
        }
        for (let i = 0; i < snapshot.weaponList.length; i++) {
            const weaponData = snapshot.weaponList[i];
            const weaponEntryLevelRuntime = (app.combatData.isEndlessMode
                ? app.weaponEntryRuntimeData.getWeaponEntryLevelRuntime(weaponData.entryId, weaponData.level, true)
                : app.weaponEntryRuntimeData.getWeaponEntryRuntime(weaponData.entryId).levelMap.get(weaponData.level)) as WeaponEntryLevelRuntime;
            const hasApplied = heroWeapon.applyWeaponEntryLevelByGm(
                weaponEntryLevelRuntime,
                heroStats.weaponEntryTypeLimit,
                weaponData.slotIndex,
            );
            if (!hasApplied) {
                throw new Error(`[BattleSaveSystem] 武器恢复失败: entryId=${weaponData.entryId}`);
            }
        }
        if (snapshot.colorAffixId !== 0) {
            const colorAffixRuntime = app.colorAffixRuntimeData.getRuntime(snapshot.colorAffixId) as ColorAffixRuntime;
            app.combatData.colorAffixId = colorAffixRuntime.affixId;
            heroStats.applyColorAffix(colorAffixRuntime);
        }
        heroController.refreshHeroSkillBySources();
        /** 普通鬼火单位变化时同比换算累计经验，经验曲线变更保留等级并限制本级余量。 */
        const experienceUnit = app.dataConfig.getTable('dropItemData')['502'].effectValue[0];
        /** 旧存档没有经验单位，按旧版本一经验单位换算。 */
        const experienceRatio = experienceUnit / (snapshot.experienceUnit === undefined ? 1 : snapshot.experienceUnit);
        /** 当前角色该等级的升级需求。 */
        /** 无尽超过末级后沿用末档经验需求，正常关卡仍按原等级精确读取。 */
        const levelList = app.heroRuntimeData.getHeroLevelRuntimeList(heroStats.heroData.expGroupId);
        const needExp = levelList[snapshot.battleMode === BattleMode.ENDLESS
            ? Math.min(snapshot.heroLevel - 1, levelList.length - 1) : snapshot.heroLevel - 1].needExp;
        heroStats.restoreBattleExperience(
            snapshot.heroLevel,
            Math.min(snapshot.heroExperience * experienceRatio, needExp - 1),
            snapshot.totalBattleExperience * experienceRatio,
        );
        heroStats.currentHp = snapshot.heroHp;
    }
}
