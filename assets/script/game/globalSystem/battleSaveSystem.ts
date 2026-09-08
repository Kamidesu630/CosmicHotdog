import app from '../../app';
import { AppEventType } from '../../appEventType';
import { ColorAffixRuntime } from '../../cfg/colorAffixRuntimeData';
import { EntryLevelRuntime } from '../../cfg/entryRuntimeData';
import { WeaponEntryLevelRuntime } from '../../cfg/weaponEntryRuntimeData';
import { LocalCacheMgr, LocalCacheModule } from '../../framework/manager/localCacheMgr';
import { EnemySpawnData } from '../battle/systems/spawn/enemySpawnData';
import { HeroController } from '../entity/hero/heroController';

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
    /** 存档结构版本 */
    version: number;
    /** 地图编号 */
    mapId: number;
    /** 英雄编号 */
    heroId: number;
    /** 需要重开的波次编号 */
    wave: number;
    /** 是否重开 Boss 波 */
    isBossWave: boolean;
    /** 局内累计战斗时间 */
    battleElapsedSeconds: number;
    /** 局内剩余倒计时 */
    battleRemainTime: number;
    /** 英雄当前生命值 */
    heroHp: number;
    /** 英雄当前等级 */
    heroLevel: number;
    /** 当前等级经验 */
    heroExperience: number;
    /** 本局累计获得经验 */
    totalBattleExperience: number;
    /** 本局暂存金币 */
    battleGoldGain?: number;
    /** 本局完整观看的激励广告次数 */
    rewardedAdCount?: number;
    /** 本局剩余免费刷新词条次数 */
    affixRerollRemainCount?: number;
    /** 本局剩余广告刷新词条次数 */
    affixAdRerollRemainCount?: number;
    /** 本局剩余全都要广告次数 */
    takeAllAdRemainCount?: number;
    /** 已选属性词条 */
    entryList: BattleSaveEntryData[];
    /** 已选武器 */
    weaponList: BattleSaveWeaponData[];
    /** 已选彩词条编号，0 表示未选择 */
    colorAffixId: number;
}

/** 局内战斗存档系统 */
export class BattleSaveSystem {
    /** 存档缓存键 */
    private readonly _cacheKey: string = 'battle_save';
    /** 当前支持的存档结构版本 */
    private readonly _saveVersion: number = 6;
    /** 不含词条选择广告次数字段的旧版存档版本 */
    private readonly _legacySaveVersionWithoutEntrySelectAdCount: number = 5;
    /** 不含局内金币字段的旧版存档版本 */
    private readonly _legacySaveVersionWithoutBattleGold: number = 3;
    /** 不含局内广告次数字段的旧版存档版本 */
    private readonly _legacySaveVersionWithoutRewardedAdCount: number = 4;
    /** 本地缓存管理器 */
    private _localCacheMgr: LocalCacheMgr;
    /** 本次进入战斗待恢复的存档 */
    private _pendingSnapshot: BattleSaveSnapshot = null;
    /** 本次恢复战斗需要继承的完整观看广告次数 */
    private _resumedRewardedAdCount: number = 0;

    constructor(localCacheMgr: LocalCacheMgr) {
        this._localCacheMgr = localCacheMgr;
    }

    /** 保存当前局内战斗进度 */
    public saveCurrentBattle() {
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

        const snapshot: BattleSaveSnapshot = {
            version: this._saveVersion,
            mapId: app.combatData.mapId,
            heroId: app.userModel.useHeroId,
            wave: waveProgress.wave,
            isBossWave: waveProgress.isBossWave,
            battleElapsedSeconds: app.combatData.battleTimeSystem.elapsedSeconds,
            battleRemainTime: app.combatData.battleRemainTime,
            heroHp: heroStats.currentHp,
            heroLevel: heroStats.currentLevel,
            heroExperience: heroStats.currentExperience,
            totalBattleExperience: heroStats.currentTotalBattleExperience,
            battleGoldGain: app.combatData.battleGoldGain,
            rewardedAdCount: app.sdkMgr.currentLevelRewardedAdCount,
            affixRerollRemainCount: app.combatData.affixRerollRemainCount,
            affixAdRerollRemainCount: app.combatData.affixAdRerollRemainCount,
            takeAllAdRemainCount: app.combatData.takeAllAdRemainCount,
            entryList,
            weaponList,
            colorAffixId: app.combatData.colorAffixId,
        };
        this._localCacheMgr.setObject(LocalCacheModule.BATTLE, this._cacheKey, snapshot);
    }

    /** 判断是否存在可继续的局内存档 */
    public async hasUsableSave() {
        const snapshot = this.readSnapshot();
        if (snapshot === null) {
            return false;
        }
        try {
            await this.validateSnapshot(snapshot);
            return true;
        }
        catch (error) {
            console.warn('[BattleSaveSystem] 局内存档不可用，已删除', error);
            this.clearSave();
            return false;
        }
    }

    /** 是否存在当前局内存档 */
    public get hasCurrentSave() {
        return this._localCacheMgr.has(LocalCacheModule.BATTLE, this._cacheKey);
    }

    /** 读取并设置本次战斗待恢复的存档 */
    public async prepareResume() {
        const snapshot = this.readSnapshot();
        if (snapshot === null) {
            throw new Error('[BattleSaveSystem] 不存在可继续的局内存档');
        }
        try {
            await this.validateSnapshot(snapshot);
        }
        catch (error) {
            this.clearSave();
            throw new Error(`[BattleSaveSystem] 局内存档校验失败: ${error}`);
        }
        this._pendingSnapshot = snapshot;
        this._resumedRewardedAdCount = Number.isInteger(snapshot.rewardedAdCount)
            ? snapshot.rewardedAdCount as number
            : 0;
        app.combatData.mapId = snapshot.mapId;
        app.userModel.useHeroId = snapshot.heroId;
    }

    /** 是否存在待恢复存档 */
    public get hasPendingResume() {
        return this._pendingSnapshot !== null;
    }

    /** 读取并清空本次恢复战斗需要继承的完整观看广告次数 */
    public consumeResumedRewardedAdCount() {
        const rewardedAdCount = this._resumedRewardedAdCount;
        this._resumedRewardedAdCount = 0;
        return rewardedAdCount;
    }

    /** 放弃局内存档并按存档进度上报关卡退出 */
    public abandonSave() {
        const snapshot = this.readSnapshot();
        if (snapshot === null) {
            throw new Error('[BattleSaveSystem] 局内存档不存在，无法放弃');
        }
        /** 旧版存档未记录局内暂存金币时按零处理 */
        const battleGoldGain = Number.isInteger(snapshot.battleGoldGain)
            ? snapshot.battleGoldGain as number
            : 0;
        /** 旧版存档未记录完整观看广告次数时按零处理 */
        const rewardedAdCount = Number.isInteger(snapshot.rewardedAdCount)
            ? snapshot.rewardedAdCount as number
            : 0;
        app.sdkMgr.trackSavedLevelExit(
            snapshot.mapId,
            snapshot.battleElapsedSeconds,
            snapshot.wave,
            battleGoldGain,
            rewardedAdCount,
        );
        this.clearSave();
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
            app.combatData.battleRemainTime = snapshot.battleRemainTime;
            /** 旧版金币已在拾取时入账，恢复时不再重复计入局内暂存 */
            const battleGoldGain = snapshot.version === this._legacySaveVersionWithoutBattleGold
                ? 0
                : snapshot.battleGoldGain as number;
            app.combatData.setBattleGoldGain(battleGoldGain);
            if (snapshot.version === this._saveVersion) {
                app.combatData.initializeAffixRerollRemainCount(snapshot.affixRerollRemainCount as number);
                app.combatData.initializeEntrySelectAdRemainCount(
                    snapshot.affixAdRerollRemainCount as number,
                    snapshot.takeAllAdRemainCount as number,
                );
            }
            app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
            await app.combatData.enemySpawnSystems.resumeFromSaveWave(snapshot.wave, snapshot.isBossWave);
            this._pendingSnapshot = null;
        }
        catch (error) {
            this.clearSave();
            throw error;
        }
    }

    /** 删除局内存档 */
    public clearSave() {
        this._pendingSnapshot = null;
        this._resumedRewardedAdCount = 0;
        this._localCacheMgr.remove(LocalCacheModule.BATTLE, this._cacheKey);
    }

    /** 读取原始存档 */
    private readSnapshot() {
        if (!this._localCacheMgr.has(LocalCacheModule.BATTLE, this._cacheKey)) {
            return null;
        }
        const snapshot = this._localCacheMgr.getObject<BattleSaveSnapshot>(
            LocalCacheModule.BATTLE,
            this._cacheKey,
            null,
        );
        if (snapshot === null) {
            return null;
        }
        return snapshot;
    }

    /** 校验局内存档与当前配置是否匹配 */
    private async validateSnapshot(snapshot: BattleSaveSnapshot) {
        if (
            snapshot.version !== this._saveVersion
            && snapshot.version !== this._legacySaveVersionWithoutEntrySelectAdCount
            && snapshot.version !== this._legacySaveVersionWithoutRewardedAdCount
            && snapshot.version !== this._legacySaveVersionWithoutBattleGold
        ) {
            throw new Error(`[BattleSaveSystem] 存档版本不兼容: version=${snapshot.version}`);
        }
        if (!Number.isInteger(snapshot.mapId) || !Number.isInteger(snapshot.heroId)) {
            throw new Error('[BattleSaveSystem] 地图或英雄编号非法');
        }
        if (!Number.isFinite(snapshot.battleElapsedSeconds) || snapshot.battleElapsedSeconds < 0) {
            throw new Error(`[BattleSaveSystem] 局内累计战斗时间非法: battleElapsedSeconds=${snapshot.battleElapsedSeconds}`);
        }
        if (!Number.isFinite(snapshot.battleRemainTime) || snapshot.battleRemainTime < 0) {
            throw new Error(`[BattleSaveSystem] 局内剩余倒计时非法: battleRemainTime=${snapshot.battleRemainTime}`);
        }
        if (!Number.isFinite(snapshot.heroHp) || snapshot.heroHp <= 0) {
            throw new Error(`[BattleSaveSystem] 英雄生命值非法: heroHp=${snapshot.heroHp}`);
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
        if (snapshot.version === this._saveVersion) {
            if (!Number.isInteger(snapshot.battleGoldGain) || snapshot.battleGoldGain < 0) {
                throw new Error(`[BattleSaveSystem] 本局暂存金币非法: battleGoldGain=${snapshot.battleGoldGain}`);
            }
            if (!Number.isInteger(snapshot.rewardedAdCount) || snapshot.rewardedAdCount < 0) {
                throw new Error(`[BattleSaveSystem] 本局完整观看广告次数非法: rewardedAdCount=${snapshot.rewardedAdCount}`);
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
        }
        if (
            snapshot.rewardedAdCount !== undefined
            && (!Number.isInteger(snapshot.rewardedAdCount) || snapshot.rewardedAdCount < 0)
        ) {
            throw new Error(`[BattleSaveSystem] 本局完整观看广告次数非法: rewardedAdCount=${snapshot.rewardedAdCount}`);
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

        const enemySpawnData = new EnemySpawnData();
        enemySpawnData.initUI(snapshot.mapId);
        const saveWaveRuntime = enemySpawnData.getCurrentStageRuntime().waveMap.get(snapshot.wave);
        if (saveWaveRuntime === undefined || saveWaveRuntime.bossWave !== snapshot.isBossWave) {
            throw new Error(`[BattleSaveSystem] 存档波次不存在或类型不匹配: wave=${snapshot.wave}`);
        }
        for (let i = 0; i < snapshot.entryList.length; i++) {
            const entryData = snapshot.entryList[i];
            const entryRuntime = app.entryRuntimeData.getEntryRuntime(entryData.entryId);
            if (entryRuntime.levelMap.get(entryData.level) === undefined) {
                throw new Error(`[BattleSaveSystem] 词条等级不存在: entryId=${entryData.entryId}, level=${entryData.level}`);
            }
        }
        for (let i = 0; i < snapshot.weaponList.length; i++) {
            const weaponData = snapshot.weaponList[i];
            const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(weaponData.entryId);
            if (weaponEntryRuntime.levelMap.get(weaponData.level) === undefined) {
                throw new Error(`[BattleSaveSystem] 武器等级不存在: entryId=${weaponData.entryId}, level=${weaponData.level}`);
            }
        }
        if (snapshot.colorAffixId !== 0) {
            app.colorAffixRuntimeData.getRuntime(snapshot.colorAffixId);
        }
    }

    /** 恢复英雄构筑与生命值 */
    private restoreHeroBuild(snapshot: BattleSaveSnapshot) {
        const heroStats = app.combatData.heroData.stats;
        const heroWeapon = app.combatData.heroData.weapon;
        const heroController = app.combatData.heroData.node.getComponent(HeroController);
        if (heroController === null) {
            throw new Error('[BattleSaveSystem] 英雄控制器不存在，无法恢复局内存档');
        }

        for (let i = 0; i < snapshot.entryList.length; i++) {
            const entryData = snapshot.entryList[i];
            const entryLevelRuntime = app.entryRuntimeData.getEntryRuntime(entryData.entryId).levelMap.get(entryData.level) as EntryLevelRuntime;
            const hasApplied = heroStats.applyEntryLevelByGm(entryLevelRuntime, entryData.slotIndex);
            if (!hasApplied) {
                throw new Error(`[BattleSaveSystem] 词条恢复失败: entryId=${entryData.entryId}`);
            }
        }
        for (let i = 0; i < snapshot.weaponList.length; i++) {
            const weaponData = snapshot.weaponList[i];
            const weaponEntryLevelRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(weaponData.entryId).levelMap.get(weaponData.level) as WeaponEntryLevelRuntime;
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
        heroStats.restoreBattleExperience(
            snapshot.heroLevel,
            snapshot.heroExperience,
            snapshot.totalBattleExperience,
        );
        heroStats.currentHp = snapshot.heroHp;
    }
}
