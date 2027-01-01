import { validateWeaponFeatures } from '../../model/weaponEquipmentFeatures';
import app from '../../app';
import { PREVIEW } from 'cc/env';
import { AppEventType } from '../../appEventType';
import { ColorAffixRuntime } from '../../cfg/colorAffixRuntimeData';
import { EntryLevelRuntime } from '../../cfg/entryRuntimeData';
import { WeaponEntryLevelRuntime } from '../../cfg/weaponEntryRuntimeData';
import { LocalCacheMgr, LocalCacheModule } from '../../framework/manager/localCacheMgr';
import { BattlePauseReason } from '../battle/systems/battlePauseSystem';
import { EnemySpawnData, SpawnWaveRuntime } from '../battle/systems/spawn/enemySpawnData';
import { HeroController } from '../entity/hero/heroController';
import { BattleMode, BattleBackpackItem, type CombatData } from '../../model/combatData';
import type { SideQuestSaveData } from '../battle/systems/battleSideQuestSystem';
import type { BattleBossSaveData, BattleEnemySaveState } from '../battle/systems/spawn/enemySpawnSystems';
import type { TreasureBoxSaveEntry } from '../battle/systems/treasureBoxSystem';
import type { TreasureLocationSaveData } from '../battle/systems/treasureLocationData';
import type { WeaponLoadout, EquipmentSnapshot } from '../../model/equipmentData';
import type { LogicalDropSave } from '../battle/systems/dropRegistrySystem';
import { validateEnemySpawnScaling } from '../battle/systems/spawn/enemyStageBalance';
import { endlessModeRules } from '../battle/systems/spawn/endlessModeRules';
import { NAVAL, BARRAGE } from '../battle/systems/cityAirstrike';
import { type CityTraining, freezeCityTraining, restoreCityTraining } from '../../model/trainingModel';
import { CityEntrySession, CityEntrySave } from '../battle/ui/EntrySelect/cityEntrySession';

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
    /** 仅新版首关试验局写入，缺失时沿用原战斗。 */
    useCityRifle?: boolean;
    /** 首关职业独立保存，不覆盖局外英雄与装备归属。 */
    cityHeroId?: number;
    /** 旧进行局缺此字段，后续保存仍沿用原规则。 */
    cityTraining?: CityTraining;
    /** 首关成长独立于旧槽位，旧档缺失不追补。 */
    cityEntries?: CityEntrySave;
    /** 空降兵释放瞬间的完整冷却，用于还原进度条。 */
    airstrikeCastCooldown?: number;
    /** 扫射释放瞬间的完整冷却。 */
    strafeCastCooldown?: number;
    /** 仅首关存储移动和支援托管状态。 */
    cityControls?: { move: boolean; support: boolean };
    /** 空降兵已释放的空袭只保存剩余冷却，不重播已结算的爆炸。 */
    airstrikeRemaining?: number;
    /** 旧空降兵档没有扫射冷却，恢复时可直接使用。 */
    strafeRemaining?: number;
    /** 舰炮与存档战斗时钟一起恢复。 */
    navalSupport?: CombatData['navalSupport'];
    /** 单轮轰炸不与舰炮共用冷却或已命中标记。 */
    barrageSupport?: BattleSaveSnapshot['navalSupport'];
    /** 试验枪型缺失的旧档保持突击步枪。 */
    cityShotgun?: boolean;
    /** 新版试验局枪型，老档仍可从 cityShotgun 恢复。 */
    cityWeapon?: 'rifle' | 'shotgun' | 'smg' | 'hmg';
    /** 旧首关试验存档没有弹匣时，从满弹开始。 */
    magazine?: import('../entity/hero/heroWeapon').MagazineSave;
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
    /** 大厅校验通过的原文，仅用于明确放弃。 */
    private _checkedText = '';
    /** 正在恢复的原文，恢复完成前禁止写回或删除。 */
    private _pendingText = '';
    /** 当前战斗已保存或成功恢复的原文，不可覆盖其他战斗的记录。 */
    private _activeText = '';
    /** 返回大厅后使尚未完成的异步核验失效。 */
    private _resumeVersion = 0;
    /** 仅当本次读取的成长字段损坏时允许恢复基础弹仓。 */
    private cityEntryFallback = false;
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

    /** 仅在本次同步通知期间有效，费用和训练均不取自外部参数。 */
    private _entryRequest: object = null;
    /** 一个通知只能由一个控制器接管。 */
    private _entryClaimed = false;
    /** 地图、界面和恢复全部就绪前，禁止将半成品写为可续局。 */
    public loadingCityBattle = false;

    /** 同步确认接管，异步加载失败由接管方负责退款和回厅。 */
    public requestCityEntry() {
        if (this._entryRequest || this.loadingCityBattle || app.combatData.isBattleFlowActive) return false;
        this._entryRequest = {};
        this._entryClaimed = false;
        try {
            app.notification.emit(AppEventType.GAME_BATTLE_WINDOW, this._entryRequest);
            return this.isAcceptedEntry(this._entryRequest);
        } finally {
            this._entryRequest = null;
            this._entryClaimed = false;
        }
    }

    /** 拒绝空事件、复制的参数和迟到的重复通知。 */
    public claimCityEntry(request: unknown) {
        if (!this._entryRequest || this._entryRequest !== request || this._entryClaimed) return false;
        this._entryClaimed = true;
        return true;
    }

    /** 只有本次被接管且已开始加载的请求才允许关闭旧窗口。 */
    public isAcceptedEntry(request: unknown) {
        return this._entryRequest === request && this._entryClaimed && this.loadingCityBattle;
    }

    /** 保存当前局内战斗进度 */
    public saveCurrentBattle() {
        // 直玩、扫荡、载入中或结算中的战斗不写档。
        if (!this._isEnabled || this.loadingCityBattle || this._pendingSnapshot || !app.combatData.isBattleFlowActive
            || app.combatData.battleMode !== BattleMode.NORMAL || app.combatData.mapId !== 1
            || app.combatData.useCityRifle !== true || app.combatData.isSweep || app.combatData.isEvacuated
            || app.combatData.isSunriseVictoryPending || app.combatData.gameOverReason) return false;
        if (!this.canStartCityBattle(true)) throw new Error('[战斗] 存档已变化或账号待核对，禁止覆盖');
        if (app.combatData.battlePauseSystem.hasReason(BattlePauseReason.VICTORY)) return false;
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
            useCityRifle: app.combatData.useCityRifle || undefined,
            cityControls: app.combatData.useCityRifle
                ? { move: app.combatData.autoPlay.enabled, support: app.combatData.cityAutoSupport } : undefined,
            cityHeroId: app.combatData.useCityRifle ? app.combatData.cityHeroId : undefined,
            cityTraining: app.combatData.useCityRifle && app.combatData.cityTraining || undefined,
            cityEntries: app.combatData.useCityRifle && app.combatData.cityEntries ? app.combatData.cityEntries.snapshot() : undefined,
            airstrikeCastCooldown: app.combatData.hasCityAirstrike ? app.combatData.airstrikeCastCooldown : undefined,
            strafeCastCooldown: app.combatData.hasCityAirstrike ? app.combatData.strafeCastCooldown : undefined,
            airstrikeRemaining: app.combatData.hasCityAirstrike ? app.combatData.airstrikeRemaining : undefined,
            navalSupport: app.combatData.hasNavalSupport && app.combatData.navalSupport
                ? { ...app.combatData.navalSupport } : undefined,
            barrageSupport: app.combatData.hasNavalSupport && app.combatData.barrageSupport
                ? { ...app.combatData.barrageSupport } : undefined,
            strafeRemaining: app.combatData.hasCityAirstrike ? app.combatData.strafeRemaining : undefined,
            cityWeapon: app.combatData.useCityRifle ? app.combatData.cityWeapon : undefined,
            magazine: app.combatData.useCityRifle ? app.combatData.heroData.weapon.magazine.snapshot() : undefined,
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
        /** 本局后续只认实际写入的原文。 */
        const text = JSON.stringify(snapshot);
        try {
            this._localCacheMgr.setString(LocalCacheModule.BATTLE, this._normalCacheKey, text);
        } catch (error) {
            // 主键写入后索引仍可能失败，读回一致才能让本局继续重试保存。
            if (this.getSaveText(BattleMode.NORMAL) === text) this._activeText = text;
            throw error;
        }
        this._activeText = text;
        return true;
    }

    /** 新局必须无档；续局和主动重开只能接管已核实的原文。 */
    public canStartCityBattle(restart = false) {
        if (!this._isEnabled) return true;
        if (app.userModel.trainingWriteBlocked) return false;
        /** 不把存在但内容为空的损坏存档视为无档。 */
        const current = this.getSaveText(BattleMode.NORMAL);
        if (this._pendingSnapshot) return !restart && current === this._pendingText;
        if (current === '' && this._localCacheMgr.has(LocalCacheModule.BATTLE, this._normalCacheKey)) return false;
        return restart ? current === this._activeText : current === '';
    }

    /** 释放本局及异步请求，不删除磁盘上的存档。 */
    public cancelResume() {
        this._resumeVersion++;
        this._pendingSnapshot = null;
        this._resumedRewardedAdCount = 0;
        this._checkedText = this._pendingText = this._activeText = '';
    }

    /** 大厅只预检；确认续局时必须重新读取。 */
    public async hasUsableSave(battleMode: BattleMode = BattleMode.NORMAL, stillCurrent?: () => boolean) {
        return this.checkCitySave(battleMode, false, stillCurrent);
    }

    /** 是否存在当前局内存档 */
    public get hasCurrentSave() {
        if (!this._isEnabled) {
            return false;
        }
        return this._localCacheMgr.has(LocalCacheModule.BATTLE, this.getCacheKey(app.combatData.battleMode));
    }

    /** 只在续局交互边界比较原文，避免旧弹窗操作后来替换的战斗档。 */
    public getSaveText(battleMode: BattleMode) {
        if (!this._isEnabled) return '';
        return this._localCacheMgr.getString(LocalCacheModule.BATTLE, this.getCacheKey(battleMode));
    }

    /** 读取并设置本次战斗待恢复的存档，异步校验后由大厅核实请求仍有效。 */
    public async prepareResume(battleMode: BattleMode = BattleMode.NORMAL, stillCurrent?: () => boolean) {
        return this.checkCitySave(battleMode, true, stillCurrent);
    }

    /** 校验期间保持原档不变，迟到结果不能接管新战斗。 */
    private async checkCitySave(battleMode: BattleMode, prepare: boolean, stillCurrent?: () => boolean) {
        if (battleMode !== BattleMode.NORMAL) throw new Error('[战斗] 仅支持城市首关');
        if (app.combatData.isBattleFlowActive || this._pendingSnapshot || (stillCurrent && !stillCurrent())) return false;
        /** 请求发起时的存档与界面版本。 */
        const text = this.getSaveText(battleMode);
        const version = this._resumeVersion;
        if (!text) {
            if (this._isEnabled && this._localCacheMgr.has(LocalCacheModule.BATTLE, this._normalCacheKey)) {
                throw new Error('[战斗] 记录为空，已保留');
            }
            if (prepare) throw new Error('[战斗] 没有可恢复的记录');
            return false;
        }
        /** 无调用方回调的首次启动同样需防止异步切换档案。 */
        const current = () => version === this._resumeVersion && !app.combatData.isBattleFlowActive && !this._pendingSnapshot
            && (!stillCurrent || stillCurrent()) && this.getSaveText(battleMode) === text;
        const snapshot = this.readSnapshot(text);
        await this.ensureSnapshotConfig(snapshot, battleMode);
        if (!current()) return false;
        await this.validateSnapshot(snapshot, battleMode);
        if (!current()) return false;
        if (app.userModel.trainingWriteBlocked) throw new Error('[训练] 账号待核对，请重启');
        if (!prepare) {
            this._checkedText = text;
            return true;
        }
        this._resumeVersion++;
        this._checkedText = '';
        this._pendingText = text;
        this._pendingSnapshot = snapshot;
        this._resumedRewardedAdCount = snapshot.rewardedAdCount;
        app.combatData.mapId = snapshot.mapId;
        app.combatData.battleMode = snapshot.battleMode;
        return true;
    }

    /** 续局角色取战斗档的实际编号，独立于职业预览和大厅选择。 */
    public get pendingHeroId() {
        return this._pendingSnapshot === null ? 0 : this._pendingSnapshot.heroId;
    }

    /** 是否存在待恢复存档 */
    public get hasPendingResume() {
        return this._pendingSnapshot !== null;
    }

    /** 普通首关的新局启用步枪，续局沿用创建时的规则。 */
    public get useCityRifle() {
        return app.combatData.mapId === 1 && app.combatData.battleMode === BattleMode.NORMAL
            && (this._pendingSnapshot === null || this._pendingSnapshot.useCityRifle === true);
    }

    /** 新局默认自动移动、手动支援。旧试验档保持原先双自动。 */
    public get cityControls() {
        if (this._pendingSnapshot === null) return { move: true, support: false };
        /** 两项分别恢复，旧档缺项沿用原开局行为。 */
        const saved = this._pendingSnapshot.cityControls;
        return { move: !saved || saved.move !== false, support: !saved || saved.support !== false };
    }

    /** 首关新局默认沿用大厅选择，旧试验档不追补被动。 */
    public get cityHeroId() {
        if (!this.useCityRifle) return 0;
        if (this._pendingSnapshot !== null) {
            /** 缺失或非法编号保持原角色。 */
            const saved = this._pendingSnapshot.cityHeroId;
            return saved === 1 || saved === 2 ? saved : 0;
        }
        /** 开放试玩时以大厅出战选择为准，避免残留的预览参数覆盖职业和强化池。 */
        const choice = PREVIEW && !app.developmentAccess && new URLSearchParams(window.location.search).get('cityHero');
        if (choice === 'marine') return 2;
        if (choice === 'airborne') return 1;
        return app.userModel.useHeroId === 2 ? 2 : 1;
    }

    /** 普通首关新局读取账号配装，读档严格沿用原枪型。 */
    public get cityWeapon(): 'rifle' | 'shotgun' | 'smg' | 'hmg' {
        if (!this.useCityRifle) return 'rifle';
        if (this._pendingSnapshot !== null) {
            /** 顶层枪型也来自外部，避免错误编号传入词条和枪械配置。 */
            const saved = this._pendingSnapshot.cityWeapon;
            if (saved === 'rifle' || saved === 'shotgun' || saved === 'smg' || saved === 'hmg') return saved;
            if (saved !== undefined) console.warn('[BattleSaveSystem] 城市枪型非法，按旧版枪型标志恢复');
            return this._pendingSnapshot.cityShotgun === true ? 'shotgun' : 'rifle';
        }
        /** 预览参数只在首关新局读取一次。 */
        const choice = PREVIEW && new URLSearchParams(window.location.search).get('cityWeapon');
        if (choice === 'shotgun' || choice === 'smg' || choice === 'hmg' || choice === 'rifle') return choice;
        return app.userModel.cityLoadout || 'rifle';
    }

    /** 在英雄初始化前恢复成长。异常可选数据只隔离该字段，保留原有战斗进度。 */
    public createCityEntries() {
        this.cityEntryFallback = false;
        /** 已由本局入口锁定的角色和武器。 */
        const { useCityRifle, cityHeroId, cityWeapon } = app.combatData;
        if (!useCityRifle || (cityHeroId !== 1 && cityHeroId !== 2)) return null;
        /** 新局从一级起算，旧城市档从存档等级开始。 */
        const saved = this._pendingSnapshot;
        if (saved === null) return new CityEntrySession(cityHeroId, cityWeapon);
        try {
            return CityEntrySession.restore(cityHeroId, cityWeapon, saved.heroLevel, saved.cityEntries);
        } catch (error) {
            console.warn('[BattleSaveSystem] 城市词条快照无效，保留战斗并从当前等级重新累计', error);
            this.cityEntryFallback = true;
            return new CityEntrySession(cityHeroId, cityWeapon, saved.heroLevel);
        }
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
        /** 仅接受二次确认前已完整校验且仍未变化的记录。 */
        const text = this.getSaveText(battleMode);
        if (battleMode !== BattleMode.NORMAL || !text || text !== this._checkedText
            || app.combatData.isBattleFlowActive || this._pendingSnapshot || app.userModel.trainingWriteBlocked) {
            throw new Error('[战斗] 记录未核实，不能放弃');
        }
        const snapshot = this.readSnapshot(text);
        this._localCacheMgr.remove(LocalCacheModule.BATTLE, this._normalCacheKey);
        this.cancelResume();
        app.sdkMgr.trackSavedLevelExit(snapshot.mapId, snapshot.battleElapsedSeconds,
            snapshot.wave, snapshot.battleGoldGain, snapshot.rewardedAdCount);
    }

    /** 在英雄与刷怪系统初始化完成后恢复战斗 */
    public async restorePendingBattle() {
        const snapshot = this._pendingSnapshot;
        if (snapshot === null) {
            return;
        }
        try {
            /** 每次跨帧后核对同一份请求，恢复失败也不取得原档写权限。 */
            const verify = () => {
                if (this._pendingSnapshot !== snapshot || !this.canStartCityBattle() || !app.combatData.useCityRifle
                    || app.combatData.mapId !== 1 || app.combatData.battleMode !== BattleMode.NORMAL) {
                    throw new Error('[战斗] 续局请求已失效');
                }
            };
            verify();
            this.restoreHeroBuild(snapshot);
            app.combatData.battleTimeSystem.restoreElapsedSeconds(snapshot.battleElapsedSeconds);
            if (app.combatData.hasNavalSupport) {
                app.combatData.navalSupport = this.readNavalSupport(snapshot);
                app.combatData.barrageSupport = this.readNavalSupport(snapshot, true);
            }
            if (app.combatData.hasCityAirstrike) {
                app.combatData.airstrikeRemaining = snapshot.airstrikeRemaining ?? 0;
                app.combatData.strafeRemaining = snapshot.strafeRemaining === undefined ? 0 : snapshot.strafeRemaining;
                /** 当前等级只限制可接受的最短历史冷却。 */
                const data = app.combatData;
                /** 各支援分别校验通用与专属倍率。 */
                const entries = data.cityEntries;
                /** 缺失字段沿用旧版完整冷却，异常值不影响已保存的剩余秒数。 */
                const readCooldown = (saved: number, base: number, remaining: number, minimumScale: number) => {
                    if (saved === undefined) return base;
                    // 释放同帧存档时，战斗时钟先加再减可能使剩余秒数略大于原值。
                    if (Number.isFinite(saved) && saved + 1e-8 >= remaining && saved >= base * minimumScale && saved <= base) return saved;
                    console.warn('[BattleSaveSystem] 支援冷却快照异常，按基础时长显示进度');
                    return base;
                };
                data.airstrikeCastCooldown = readCooldown(snapshot.airstrikeCastCooldown, data.airstrikeCooldown, data.airstrikeRemaining,
                    entries ? entries.airstrikeCooldownScale : 1);
                data.strafeCastCooldown = readCooldown(snapshot.strafeCastCooldown, data.strafeCooldown, data.strafeRemaining,
                    entries ? entries.strafeCooldownScale : 1);
            }
            if (app.combatData.useCityRifle && snapshot.magazine !== undefined) this.restoreCityMagazine(snapshot);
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
                verify();
            }
            app.combatData.initializeAffixRerollRemainCount(snapshot.affixRerollRemainCount);
            app.combatData.initializeEntrySelectAdRemainCount(
                snapshot.affixAdRerollRemainCount,
                snapshot.takeAllAdRemainCount,
            );
            app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
            await app.combatData.enemySpawnSystems.resumeFromSaveWave(snapshot.wave, snapshot.isBossWave, snapshot.bosses);
            verify();
            await app.combatData.commonBattleHUD.restoreSideQuests(snapshot.sideQuests, snapshot.battleElapsedSeconds);
            verify();
            this._activeText = this._pendingText;
            this._pendingText = '';
            this._pendingSnapshot = null;
        }
        catch (error) {
            if (this._pendingSnapshot === snapshot) this.cancelResume();
            throw error;
        }
    }

    /** 地图初始化前只读取当前存档的本局定位快照 */
    public get pendingTreasureLocation() {
        return this._pendingSnapshot === null ? undefined : this._pendingSnapshot.treasureLocation;
    }

    /** 删除局内存档 */
    public clearSave(battleMode: BattleMode = app.combatData.battleMode) {
        if (!this._isEnabled || battleMode !== BattleMode.NORMAL || this._pendingSnapshot
            || !this._activeText || app.userModel.trainingWriteBlocked || app.combatData.isSweep
            || app.combatData.battleMode !== BattleMode.NORMAL || app.combatData.mapId !== 1 || !app.combatData.useCityRifle) return;
        if (this.getSaveText(battleMode) === this._activeText) {
            this._localCacheMgr.remove(LocalCacheModule.BATTLE, this._normalCacheKey);
        }
        this._activeText = '';
    }

    /** 普通首关扣体力前取样。直玩不读取本地账号。 */
    public get newCityTraining(): CityTraining | null {
        return this._isEnabled ? freezeCityTraining(app.userModel.trainingSource) : null;
    }

    /** 直玩没有正式账号，旧进行局没有快照，两者均保留原路径。 */
    public get cityTraining(): CityTraining | null {
        if (!this.useCityRifle || !this._isEnabled) return null;
        if (this._pendingSnapshot) return this._pendingSnapshot.cityTraining || null;
        return this.newCityTraining;
    }

    /** 直接解析原文，不调用解析失败会删除记录的通用缓存读取。 */
    private readSnapshot(text: string) {
        /** 外部档案必须先核对可玩范围，绝不按旧档请求其它关卡波次。 */
        const snapshot: BattleSaveSnapshot = JSON.parse(text);
        if (!snapshot || snapshot.version !== this._saveVersion || snapshot.battleMode !== BattleMode.NORMAL
            || snapshot.mapId !== 1 || snapshot.useCityRifle !== true
            || (snapshot.heroId !== 1 && snapshot.heroId !== 2)) {
            throw new Error('[战斗] 记录不属于当前城市首关，已保留');
        }
        if (snapshot.cityTraining !== undefined) {
            snapshot.cityTraining = restoreCityTraining(app.userModel.trainingSource.catalog, snapshot.cityTraining);
        }
        return snapshot;
    }

    /** 枪型或职业损坏导致配置回退时，不能把原弹匣装入另一种容量的武器。 */
    private restoreCityMagazine(snapshot: BattleSaveSnapshot) {
        /** 缺少新版标记的旧档仍沿用原枪型与弹匣。 */
        const data = app.combatData;
        if ((snapshot.cityWeapon !== undefined && snapshot.cityWeapon !== data.cityWeapon)
            || (snapshot.cityHeroId !== undefined && snapshot.cityHeroId !== data.cityHeroId)) {
            console.warn('[BattleSaveSystem] 城市枪型或职业已回退，跳过不匹配的弹匣');
            return;
        }
        /** 成长快照损坏且已回退时，保留基础容量内的合法余弹，不恢复失效扩容量。 */
        const magazine = data.heroData.weapon.magazine;
        /** 仅允许回退五级成长可解释的额外余弹。 */
        const maxExtra = data.cityWeapon === 'hmg' ? 50 : data.cityWeapon === 'smg' ? 15 : data.cityWeapon === 'shotgun' ? 5 : 0;
        if (maxExtra > 0 && this.cityEntryFallback
            && snapshot.magazine && Number.isInteger(snapshot.magazine.rounds) && snapshot.magazine.rounds > magazine.capacity
            && snapshot.magazine.rounds <= magazine.capacity + maxExtra && snapshot.magazine.reloadRemaining === 0) {
            console.warn('[BattleSaveSystem] 武器成长已回退，余弹截至基础容量');
            magazine.restore({ rounds: magazine.capacity, reloadRemaining: 0 });
            return;
        }
        magazine.restore(snapshot.magazine);
    }

    /** 只舍弃异常的可选支援数据，旧档及其他战斗进度仍然可用。 */
    private readNavalSupport(snapshot: BattleSaveSnapshot, barrage = false) {
        /** 落区和序号来自持久化数据，必须在进入逐次结算前校验。 */
        let state = barrage ? snapshot.barrageSupport : snapshot.navalSupport;
        if (state === undefined) return null;
        /** 只允许已有成长范围内、成对保存的舰炮参数。 */
        const entries = app.combatData.cityEntries;
        if (state && state.barrageCount !== undefined && (!barrage || !Number.isInteger(state.barrageCount)
            || state.barrageCount < BARRAGE.count || state.barrageCount > (entries ? entries.barrageCount : BARRAGE.count))) {
            console.warn('[BattleSaveSystem] 轰炸数量异常，已跳过该支援状态');
            return null;
        }
        if (state && (state.focus !== undefined || state.count !== undefined)
            && (barrage || !Number.isInteger(state.focus) || state.focus < 0 || state.focus > (entries ? entries.navalFocus : 0)
                || !Number.isInteger(state.count) || state.count < NAVAL.duration || (state.count - NAVAL.duration) % 3 !== 0
                || state.count > (entries ? entries.navalCount : NAVAL.duration))) {
            console.warn('[BattleSaveSystem] 舰炮成长快照异常，已跳过该支援状态');
            return null;
        }
        /** 旧档为十五次，单轮轰炸仍只允许一次。 */
        const limit = barrage ? 1 : state && state.count !== undefined ? state.count : NAVAL.duration;
        /** 与运行时采用同一分段，避免浮点尾差使临界时刻的快照被拒。 */
        const elapsed = state ? snapshot.battleElapsedSeconds - state.start : 0;
        const completed = Math.min(limit, Math.floor(NAVAL.progress(elapsed, limit)));
        if (!state || !Number.isFinite(state.x) || !Number.isFinite(state.y)
            || !Number.isFinite(state.start) || state.start < 0 || !Number.isFinite(elapsed) || elapsed < 0
            || !Number.isFinite(state.damage) || state.damage < 0
            || !Number.isInteger(state.next) || state.next < 0 || state.next > limit
            || (barrage ? state.next === 1 && snapshot.battleElapsedSeconds < state.start + BARRAGE.delay : state.next > completed + 1)) {
            console.warn('[BattleSaveSystem] 陆战队支援快照异常，已跳过该支援状态');
            return null;
        }
        if (state.radius !== undefined || state.cooldown !== undefined) {
            /** 旧档省略两个字段，已释放效果只允许使用当前等级以内的历史倍率。 */
            const profile = barrage ? BARRAGE : NAVAL;
            /** 分别按本技能当前等级校验，不把新成长补到旧施放。 */
            const scale = !entries ? 1 : barrage ? entries.barrageCooldownScale : entries.navalCooldownScale;
            const radiusScale = !entries ? 1 : barrage ? entries.barrageRadiusScale : entries.blastScale;
            if (!Number.isFinite(state.radius) || state.radius < profile.radius || state.radius > profile.radius * radiusScale
                || !Number.isFinite(state.cooldown) || state.cooldown > profile.cooldown || state.cooldown < profile.cooldown * scale) {
                console.warn('[BattleSaveSystem] 陆战队落区或冷却异常，使用基础范围和冷却');
                state = { ...state, radius: undefined, cooldown: undefined };
            }
        }
        if (barrage) {
            // 落地前保存的有效指令可继续，过期特效不重播伤害。
            return { ...state, next: snapshot.battleElapsedSeconds >= state.start + BARRAGE.duration ? 1 : state.next };
        }
        // 保留当前分段尚未结算的一次，不重放之前的过期次数。
        return { ...state, next: Math.max(completed, state.next) };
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
        // 迁移只作用于本次解析的副本，恢复成功并正常保存后才落盘。
        this.migrateCombatValues(snapshot);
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
        heroStats.restoreBattleHealth(snapshot.heroHp, snapshot.battleElapsedSeconds);
    }
}
