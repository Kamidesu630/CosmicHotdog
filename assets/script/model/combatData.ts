import type { WeaponFeature } from './weaponEquipmentFeatures';
import type { CityEntrySession } from '../game/battle/ui/EntrySelect/cityEntrySession';
import { Camera, Node, NodePool, Vec3 } from "cc";
import app from "../app";
import { AppEventType } from "../appEventType";
import { BattleEffectSystem } from "../game/battle/systems/battleEffectSystem/battleEffectSystem";
import { BattleStatusVfxSystem } from "../game/battle/systems/battleStatusVfxSystem";
import { BattleItemSystem } from "../game/battle/systems/battleItemSystem";
import { BattleSkillSystem } from "../game/battle/systems/battleSkillSystem/battleSkillSystem";
import { BattleCameraSystem } from "../game/battle/systems/battleCameraSystem";
import { DropRegistrySystem } from "../game/battle/systems/dropRegistrySystem";
import { PlayerCollisionSystem } from "../game/battle/systems/playerCollisionSystem";
import { Sorting2DSystem } from "../game/battle/systems/sorting2DSystem";
import { UnitRegistrySystem } from "../game/battle/systems/unitRegistrySystem";
import { BattleSpatialHashSystem } from "../game/battle/systems/battleSpatialHashSystem";
import { HeroStats } from "../game/entity/hero/heroStats";
import { PathfindingSystems } from "../game/battle/systems/pathfindingSystems/pathfindingSystems";
import { BattleCommon } from "../game/battle/ui/battleCommon/battleCommon";
import { BattlePauseSystem } from "../game/battle/systems/battlePauseSystem";
import { BattleTimeSystem } from "../game/battle/systems/battleTimeSystem";
import { BattleFrameScheduler } from "../game/battle/systems/battleFrameScheduler";
import type { EnemyAiScheduler } from "../game/battle/systems/enemyAiScheduler";
import type { UnitMovementSystem } from "../game/battle/systems/unitMovementSystem";
import type { DamageNumberSystem } from "../game/battle/systems/damageNumberSystem";
import type { EnemySpawnSystems } from "../game/battle/systems/spawn/enemySpawnSystems";
import type { ChunkStreamingWorld } from '../game/battle/systems/mapGeneration/chunkStreamingWorld';
import type { HeroWeapon } from "../game/entity/hero/heroWeapon";
import type { HeroSkillController } from "../game/entity/hero/heroSkillController";
import type { LocalFlowFieldManager } from "../game/battle/systems/localFlowField/localFlowFieldManager";
import type { BattleVisualCullingSystem } from "../game/battle/systems/battleVisualCullingSystem";
import type { EquipmentData, EquipmentReward, EquipmentSource, EquipmentSnapshot } from './equipmentData';
import type { TreasureLocationProfile } from '../game/battle/systems/treasureLocationData';
import { BattleAutoPlay } from '../game/battle/systems/battleAutoPlay';

/** 局内暂存道具条目，装备字段仅兼容旧版续关记录 */
export interface BattleBackpackItem {
    /** 物品配置编号 */
    itemId: number;
    /** 暂存数量 */
    count: number;
    /** 装备初始强化等级，非装备不填写 */
    enhanceLevel?: number;
    /** 拾取时锁定的装备初始属性，续关与胜利入库沿用 */
    baseValues?: readonly number[];
    /** 随装备实例锁定的随机特性 */
    weaponFeatures?: readonly WeaponFeature[];
    /** 随陈列或掉落武器锁定的第二槽伤害加成 */
    weaponDamageBonusPercent?: number;
}

/** 游戏结束原因 */
export enum GameOverReason {
    /** 无结束原因 */
    NONE = '',
    /** 玩家角色死亡 */
    HERO_DEAD = 'hero_dead',
    /** 倒计时归零 */
    TIME_OUT = 'time_out',
}

/** 战斗模式 */
export enum BattleMode {
    /** 普通关卡 */
    NORMAL = 'normal',
    /** 无尽模式 */
    ENDLESS = 'endless',
}

export class CombatData{
    /** 与账号库存隔离的本局装备，失败或退出直接丢弃 */
    private _battleEquipment: EquipmentData = null;

    /** 新局复制入场装备，续关恢复保存时的临时标记与穿戴状态 */
    public beginBattleEquipment(snapshot?: EquipmentSnapshot) {
        this._battleEquipment = app.userModel.equipment.createBattleCopy(app.userModel.useHeroId,
            () => app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT), snapshot);
    }

    /** 所有局内换装和属性查询使用同一份装备状态 */
    public get battleEquipment() {
        if (this._battleEquipment === null) throw new Error('[CombatData] 局内装备尚未初始化');
        return this._battleEquipment;
    }

    /** 换装只重算装备来源，不重置本局技能、经验或生命 */
    public refreshBattleEquipment() {
        this.heroData.stats.refreshEquipmentAttributes();
        app.battleSaveSystem.saveCurrentBattle();
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }

    /** 道具固定在装备栏前部，已有消耗品全部可见，角色碎片不带入 */
    public getBattleConsumableItems() {
        /** 原有库存与本局新拾取道具合并后展示 */
        const items = new Map<number, { itemId: number; count: number }>();
        /** 可带入的道具配置，不改变碎片获取与结算逻辑 */
        const table = app.dataConfig.getTable<Record<string, { itemType: string }>>('consumableData');
        for (const item of app.userModel.getConsumableItems()) {
            if (table[item.itemId].itemType !== 'fragment' && table[item.itemId].itemType !== 'randomFragment') items.set(item.itemId, { ...item });
        }
        for (const item of this._battleBackpack) {
            if (item.enhanceLevel !== undefined) continue;
            /** 新拾取的碎片继续沿用原有胜利发放规则，不进入局内道具栏 */
            const row = table[item.itemId];
            if (row !== undefined && (row.itemType === 'fragment' || row.itemType === 'randomFragment')) continue;
            /** 本局和局外的同种道具合计数量 */
            const previous = items.get(item.itemId);
            if (previous === undefined) items.set(item.itemId, { itemId: item.itemId, count: item.count });
            else previous.count += item.count;
        }
        return [{ itemId: 501, count: this._battleGoldGain }, ...Array.from(items.values()).sort((left, right) => left.itemId - right.itemId)];
    }

    /** 优先消耗本局拾取的道具，再扣除带入库存；已消耗道具不随失败返还 */
    public consumeBattleItem(itemId: number) {
        /** 本局暂存的同类道具 */
        const item = this._battleBackpackStackMap.get(itemId);
        if (item === undefined) return app.userModel.consumeConsumableItem(itemId);
        item.count--;
        if (item.count === 0) {
            this._battleBackpackStackMap.delete(itemId);
            this._battleBackpack.splice(this._battleBackpack.indexOf(item), 1);
        }
        return true;
    }

    /** 复活界面读取本局新拾取的道具数量，不遍历物品列表 */
    public getBattlePickupItemCount(itemId: number) {
        /** 未拾取的道具没有局内记录 */
        const item = this._battleBackpackStackMap.get(itemId);
        return item === undefined ? 0 : item.count;
    }

    /** 增益与宝图每次使用都消耗一件，同种效果只保留一份 */
    public useBattleItem(itemId: number) {
        /** 固定道具配置，未知编号直接暴露错误 */
        const row = app.dataConfig.getTable<Record<string, { itemType: string }>>('consumableData')[itemId];
        if (row.itemType !== 'battleBuff' && row.itemType !== 'treasureMap') return 'unavailable';
        /** 重复使用仍扣数量，但不重复添加效果或重置宝图定位状态 */
        const alreadyActive = this.battleBuffs.includes(itemId)
            || (row.itemType === 'treasureMap' && this.dropRegistrySystem.treasureLocation.mapToken !== '');
        if (!this.consumeBattleItem(itemId)) return 'empty';
        if (!alreadyActive) {
            this.battleBuffs.push(itemId);
            if (row.itemType === 'treasureMap') {
                /** 宝图复用当前对局的寻宝定位来源及冷却 */
                const location = this.dropRegistrySystem.treasureLocation;
                location.mapToken = `battle-${this.mapId}-${this.battleTimeSystem.elapsedSeconds}`;
                location.setSource('item:20006', app.dataConfig.getTable<Record<string, TreasureLocationProfile>>('consumableData')[itemId]);
            }
        }
        app.battleSaveSystem.saveCurrentBattle();
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
        return 'success';
    }
    /** 本局托管与危险区域登记 */
    public readonly autoPlay = new BattleAutoPlay();
    /** 当前第0关教程控制器，普通关卡为空 */
    public noviceTutorial: import('../game/battle/ui/battleCommon/noviceTutorial').NoviceTutorial = null;

    /** 消耗本场刚拾取的传送符，不扣局外库存。 */
    public consumeBattleTeleport() {
        if (this.isEndlessMode) return false;
        return this.consumeBattleItem(20012);
    }
    /** 本场已经使用并生效的道具，重复使用不叠加。 */
    public battleBuffs: number[] = [];

    /** 目标增伤接入同一个条件增伤池，不在伤害入口重复相乘。 */
    public getConsumableDamageBonus(isBoss: boolean) {
        return this.battleBuffs.includes(isBoss ? 20009 : 20010) ? (isBoss ? 20 : 10) : 0;
    }
    /** 本局按拾取顺序排列的背包物品 */
    private _battleBackpack: BattleBackpackItem[] = [];
    /** 扫荡宝箱生成的装备奖励快照。 */
    private _sweepRewardEquipmentList: BattleBackpackItem[] = [];
    /** 可叠加物品索引，拾取时常数时间累计 */
    private _battleBackpackStackMap = new Map<number, BattleBackpackItem>();
    /** 本局背包是否已经发放 */
    private _hasBattleBackpackSettled = false;

    /** 读取背包快照，金币始终排在第一格 */
    public getBattleBackpackItems() {
        /** 按拾取顺序复制的条目 */
        const items = this._battleBackpack.map(item => this.copyBackpackItem(item));
        if (this.isSweep) items.push(...this._sweepRewardEquipmentList.map(item => this.copyBackpackItem(item)));
        if (this._battleGoldGain > 0) items.unshift({ itemId: 501, count: this._battleGoldGain });
        return items;
    }

    /** 累计非金币物品，金币统一使用已有暂存数值 */
    public addBattleBackpackItem(itemId: number, count: number) {
        if (!Number.isSafeInteger(count) || count <= 0) throw new Error(`[CombatData] 背包物品数量非法: itemId=${itemId}, count=${count}`);
        /** 已经存在的叠加条目 */
        const item = this._battleBackpackStackMap.get(itemId);
        if (item === undefined) {
            /** 首次拾取的条目 */
            const added = { itemId, count };
            this._battleBackpack.push(added);
            this._battleBackpackStackMap.set(itemId, added);
        } else {
            item.count += count;
        }
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }

    /** 暂存装备并返回提示数据，胜利前不分配局外实例编号 */
    public addBattleEquipment(itemId: number, count: number, source: EquipmentSource = 'chest') {
        if (!Number.isSafeInteger(count) || count <= 0) throw new Error(`[CombatData] 背包装备数量非法: count=${count}`);
        /** 本次逐件获得的装备 */
        const items: EquipmentReward[] = [];
        for (let i = 0; i < count; i++) {
            /** 单件装备展示数据 */
            const item = this.battleEquipment.rollReward(itemId, source);
            items.push(item);
        }
        /** 实际生成的临时装备实例，扫荡保存对应展示快照。 */
        const addedItems = this.battleEquipment.addRewardItems(items, true);
        if (this.isSweep) {
            for (const item of addedItems) {
                this._sweepRewardEquipmentList.push({
                    itemId: item.itemId,
                    count: 1,
                    enhanceLevel: item.enhanceLevel,
                    baseValues: item.baseValues,
                    weaponFeatures: item.weaponFeatures,
                    weaponDamageBonusPercent: item.weaponDamageBonusPercent,
                });
            }
        }
        return addedItems;
    }

    /** 校验外部续关存档中的背包内容 */
    public validateBattleBackpack(items: BattleBackpackItem[]) {
        if (!Array.isArray(items)) throw new Error('[CombatData] 背包存档不是数组');
        /** 叠加物品存档编号，防止重复条目破坏恢复后的索引 */
        const stackIds = new Set<number>();
        /** 本次清理的局内暂存装备编号 */
        const removedIds = new Set<number>();
        for (let index = items.length - 1; index >= 0; index--) {
            /** 当前外部背包存档条目 */
            const item = items[index];
            if (item === null || !Number.isSafeInteger(item.itemId) || item.itemId <= 0 || !Number.isSafeInteger(item.count) || item.count <= 0) {
                throw new Error('[CombatData] 背包存档条目非法');
            }
            if (item.enhanceLevel !== undefined) {
                if (app.dataConfig.getTable('equipmentData')[String(item.itemId)] === undefined) {
                    items.splice(index, 1);
                    removedIds.add(item.itemId);
                    continue;
                }
                if (item.count !== 1 || item.enhanceLevel !== app.userModel.equipment.getRow(item.itemId).initEnhanceLevel) {
                    throw new Error(`[CombatData] 背包装备存档非法: itemId=${item.itemId}`);
                }
                app.userModel.equipment.validateBaseValues(item);
            } else {
                if (item.itemId === 501 || (app.dataConfig.getTable('dropItemData')[String(item.itemId)] === undefined
                    && app.dataConfig.getTable('consumableData')[String(item.itemId)] === undefined) || stackIds.has(item.itemId)) {
                    throw new Error(`[CombatData] 背包物品存档编号非法或重复: itemId=${item.itemId}`);
                }
                stackIds.add(item.itemId);
            }
        }
        if (removedIds.size > 0) {
            console.warn('[CombatData] 已清理局内存档中配置不存在的装备', Array.from(removedIds));
        }
    }

    /** 背包存档不重复保存金币，金币沿用已有独立字段 */
    public getBattleBackpackSaveData() {
        return this._battleBackpack.map(item => this.copyBackpackItem(item));
    }

    /** 隔离初始属性数组，续关和展示快照不能改写本局装备 */
    private copyBackpackItem(item: BattleBackpackItem) {
        return { ...item, ...(item.baseValues === undefined ? {} : { baseValues: [...item.baseValues] }),
            ...(item.weaponFeatures === undefined ? {} : { weaponFeatures: item.weaponFeatures.map(feature => ({ ...feature })) }) };
    }

    /** 恢复暂存条目及叠加索引 */
    public restoreBattleBackpack(items: BattleBackpackItem[]) {
        this.validateBattleBackpack(items);
        // 旧续关背包中的装备迁移成可穿戴临时实例，属性不重新抽取。
        this.battleEquipment.addRewardItems(items.filter(item => item.enhanceLevel !== undefined)
            .map(item => ({ itemId: item.itemId, enhanceLevel: item.enhanceLevel, baseValues: item.baseValues,
                weaponFeatures: item.weaponFeatures, weaponDamageBonusPercent: item.weaponDamageBonusPercent })), true);
        this._battleBackpack = items.filter(item => item.enhanceLevel === undefined
            && (item.itemId === 505 || app.dataConfig.getTable('consumableData')[item.itemId] !== undefined)).map(item => this.copyBackpackItem(item));
        this._battleBackpackStackMap.clear();
        for (const item of this._battleBackpack) {
            if (item.enhanceLevel === undefined) this._battleBackpackStackMap.set(item.itemId, item);
        }
    }

    /** 胜利时发放装备与体力，经验和回血已经在局内生效 */
    public settleBattleBackpack() {
        if (this._hasBattleBackpackSettled) return;
        app.userModel.equipment.commitBattle(app.userModel.useHeroId, this.battleEquipment, this.isEndlessMode);
        for (const item of this._battleBackpack) {
            if (item.enhanceLevel === undefined && app.dataConfig.getTable('consumableData')[String(item.itemId)] !== undefined) {
                app.userModel.addConsumableItem(item.itemId, item.count);
            }
        }
        /** 本局暂存体力 */
        const physical = this._battleBackpackStackMap.get(505);
        if (physical !== undefined) app.userModel.addPhysical(physical.count, '关卡获得');
        this._hasBattleBackpackSettled = true;
    }
    /** 当前战斗模式 */
    private _battleMode: BattleMode = BattleMode.NORMAL;

    /** 首关步枪试验按对局锁定，旧存档保留原武器。 */
    public useCityRifle = false;
    /** 零训练的新局也有明确快照。 */
    public cityTraining: import('./trainingModel').CityTraining | null = null;
    /** 首关职业，0 表示沿用原角色且不追加被动。 */
    public cityHeroId = 0;
    /** 首关已锁定职业的单局成长，旧模式不创建。 */
    public cityEntries: CityEntrySession = null;
    /** 首关支援托管独立于局外技能偏好。 */
    public cityAutoSupport = false;
    /** 陆战队固定落区与战斗时钟，保存下一枚序号防止续局重复。 */
    public navalSupport: {
        x: number; y: number; start: number; next: number; damage: number; radius?: number; cooldown?: number;
        /** 舰炮释放时的集中等级和总次数，旧档缺失。 */
        focus?: number; count?: number;
        /** 单轮轰炸的光点总数，伤害已在施放时合并。 */
        barrageCount?: number;
    } = null;
    /** 地毯式轰炸的独立快照，序号 0 等待落地，1 已结算。 */
    public barrageSupport: CombatData['navalSupport'] = null;
    /** 仅首关陆战队启用。 */
    public get hasNavalSupport() {
        return this.useCityRifle && this.cityHeroId === 2;
    }
    /** 空袭冷却按战斗累计秒数结算，独立于技能栏重建。 */
    public readonly airstrikeCooldown = 150;
    /** 释放时的完整冷却，后续升级不回改本轮。 */
    public airstrikeCastCooldown = this.airstrikeCooldown;
    /** 下一次空袭可用的战斗时刻。 */
    private airstrikeReadyAt = 0;
    /** 扫射使用独立战斗时钟终点。 */
    public readonly strafeCooldown = 20;
    /** 扫射独立保存释放时冷却。 */
    public strafeCastCooldown = this.strafeCooldown;
    /** 扫射下次可用的战斗时刻。 */
    private strafeReadyAt = 0;

    public get strafeRemaining() {
        return Math.max(0, this.strafeReadyAt - this.battleTimeSystem.elapsedSeconds);
    }

    public set strafeRemaining(seconds: number) {
        this.strafeReadyAt = this.battleTimeSystem.elapsedSeconds
            + (Number.isFinite(seconds) ? Math.min(this.strafeCooldown, Math.max(0, seconds)) : 0);
    }

    /** 旧试验档不补发职业技能，陆战队保留原技能栏。 */
    public get hasCityAirstrike() {
        return this.useCityRifle && this.cityHeroId === 1;
    }

    public get airstrikeRemaining() {
        return Math.max(0, this.airstrikeReadyAt - this.battleTimeSystem.elapsedSeconds);
    }

    /** 读档先恢复战斗时钟，再恢复剩余冷却，离线不推进。 */
    public set airstrikeRemaining(seconds: number) {
        this.airstrikeReadyAt = this.battleTimeSystem.elapsedSeconds
            + (Number.isFinite(seconds) ? Math.min(this.airstrikeCooldown, Math.max(0, seconds)) : 0);
    }
    /** 城市试验局开局选定的武器，非试验局不启用。 */
    public cityWeapon: 'rifle' | 'shotgun' | 'smg' | 'hmg' = 'rifle';

    /** 设置当前战斗模式 */
    public set battleMode(val: BattleMode) {
        this._battleMode = val;
    }

    /** 获取当前战斗模式 */
    public get battleMode() {
        return this._battleMode;
    }

    /** 当前是否为无尽模式 */
    public get isEndlessMode() {
        return this._battleMode === BattleMode.ENDLESS;
    }
    /** 当前是否处于战斗进入、战斗运行或结算流程 */
    private _isBattleFlowActive: boolean = false;

    /** 本局剩余免费刷新词条次数 */
    private _affixRerollRemainCount: number = 0;

    /** 本局剩余广告刷新词条次数 */
    private _affixAdRerollRemainCount: number = 0;

    /** 本局剩余全都要广告次数 */
    private _takeAllAdRemainCount: number = 0;

    /** 本局通过战斗拾取获得的金币总数 */
    private _battleGoldGain: number = 0;

    /** 本局金币是否已完成胜利结算 */
    private _hasBattleGoldSettled: boolean = false;

    /** 本局胜利结算实际发放的拾取金币 */
    private _settledBattleGoldReward: number = 0;

    /** 本局已实际发放的通关金币，包含招财猫和广告补发 */
    public settledMapGoldReward = 0;

    /** 本局是否使用传送符成功撤离 */
    public isEvacuated = false;
    /** 当前结算是否来自扫荡，装备奖励直接展示临时仓库快照。 */
    public isSweep = false;

    /** 传送蓄力期间锁定英雄移动，不暂停战斗时钟 */
    public isEvacuationCharging = false;

    /** 本局关卡额外奖励是否已完成胜利结算 */
    private _hasMapRewardSettled: boolean = false;

    /** 本局关卡额外奖励是否已完成双倍结算 */
    private _hasMapRewardDoubled: boolean = false;

    /** 设置当前战斗流程状态 */
    public set isBattleFlowActive(val: boolean) {
        this._isBattleFlowActive = val;
    }

    /** 获取当前战斗流程状态 */
    public get isBattleFlowActive() {
        return this._isBattleFlowActive;
    }

    /** 初始化本局免费刷新词条次数 */
    public initializeAffixRerollRemainCount(count: number) {
        this._affixRerollRemainCount = Math.max(0, count | 0);
    }

    /** 获取本局剩余免费刷新词条次数 */
    public get affixRerollRemainCount() {
        return this._affixRerollRemainCount;
    }

    /** 尝试消耗一次本局免费刷新词条次数 */
    public tryConsumeAffixReroll() {
        if (this._affixRerollRemainCount <= 0) {
            return false;
        }
        this._affixRerollRemainCount -= 1;
        return true;
    }

    /** 初始化本局词条选择广告次数 */
    public initializeEntrySelectAdRemainCount(affixAdRerollCount: number, takeAllAdCount: number) {
        if (!Number.isInteger(affixAdRerollCount) || affixAdRerollCount < 0) {
            throw new Error(`[CombatData] 本局广告刷新词条次数非法: affixAdRerollCount=${affixAdRerollCount}`);
        }
        if (!Number.isInteger(takeAllAdCount) || takeAllAdCount < 0) {
            throw new Error(`[CombatData] 本局全都要广告次数非法: takeAllAdCount=${takeAllAdCount}`);
        }
        this._affixAdRerollRemainCount = affixAdRerollCount;
        this._takeAllAdRemainCount = takeAllAdCount;
    }

    /** 获取本局剩余广告刷新词条次数 */
    public get affixAdRerollRemainCount() {
        return this._affixAdRerollRemainCount;
    }

    /** 获取本局剩余全都要广告次数 */
    public get takeAllAdRemainCount() {
        return this._takeAllAdRemainCount;
    }

    /** 消耗一次本局广告刷新词条次数 */
    public consumeAffixAdReroll() {
        if (this._affixAdRerollRemainCount <= 0) {
            throw new Error('[CombatData] 本局广告刷新词条次数已耗尽');
        }
        this._affixAdRerollRemainCount -= 1;
    }

    /** 消耗一次本局全都要广告次数 */
    public consumeTakeAllAd() {
        if (this._takeAllAdRemainCount <= 0) {
            throw new Error('[CombatData] 本局全都要广告次数已耗尽');
        }
        this._takeAllAdRemainCount -= 1;
    }

    /** 累加本局通过战斗拾取获得的金币 */
    public addBattleGoldGain(gold: number) {
        this._battleGoldGain = this._battleGoldGain + gold;
    }

    /** 恢复本局通过战斗拾取获得的金币总数 */
    public setBattleGoldGain(gold: number) {
        this._battleGoldGain = gold;
    }

    /** 按奖励比例结算本局金币并返回本次应入账数量 */
    public settleBattleGoldGain(rewardRate: number) {
        if (this._hasBattleGoldSettled) {
            return 0;
        }
        this._hasBattleGoldSettled = true;
        this._settledBattleGoldReward = Math.round(this._battleGoldGain * rewardRate);
        return this._settledBattleGoldReward;
    }

    /** 获取本局通过战斗拾取获得的金币总数 */
    public get battleGoldGain() {
        return this._battleGoldGain;
    }

    /** 获取本局胜利结算实际发放的拾取金币 */
    public get settledBattleGoldReward() {
        return this._settledBattleGoldReward;
    }

    /** 标记并判断本局关卡额外奖励是否允许结算 */
    public trySettleMapReward() {
        if (this._hasMapRewardSettled) {
            return false;
        }
        this._hasMapRewardSettled = true;
        return true;
    }

    /** 标记并判断本局关卡额外奖励是否允许双倍结算 */
    public tryDoubleMapReward() {
        if (!this._hasMapRewardSettled || this._hasMapRewardDoubled) {
            return false;
        }
        this._hasMapRewardDoubled = true;
        return true;
    }

    /** 本局已获得的彩词条编号，0 表示尚未获得 */
    private _colorAffixId: number = 0;

    /** 设置本局已获得的彩词条编号 */
    public set colorAffixId(val: number) {
        this._colorAffixId = val | 0;
    }

    /** 获取本局已获得的彩词条编号 */
    public get colorAffixId() {
        return this._colorAffixId;
    }
    /**摇杆数据*/
    private _joystickData:{joystickDir:Vec3,joystickAngle:number,joystickRawDir:Vec3} = {
        joystickDir:new Vec3(),
        joystickAngle:0,
        joystickRawDir:new Vec3()
    }

    /** 玩家最后一次有效移动方向 */
    private _heroLastMoveDirection: Vec3 = new Vec3(1, 0, 0);

    /** 玩家根据实际位移计算的世界速度 */
    private _heroWorldVelocity: Vec3 = new Vec3();

    /**设置方向盘数据*/
    set joystickData(val:{joystickDir:Vec3,joystickAngle:number,joystickRawDir:Vec3}){
        this._joystickData = val;
    }
    /**获取方向盘数据*/
    get joystickData():{joystickDir:Vec3,joystickAngle:number,joystickRawDir:Vec3}{
        return this._joystickData;
    }

    /** 设置玩家最后一次有效移动方向 */
    set heroLastMoveDirection(val: Vec3) {
        this._heroLastMoveDirection.set(val);
    }
    /** 获取玩家最后一次有效移动方向 */
    get heroLastMoveDirection() {
        return this._heroLastMoveDirection;
    }

    /** 获取玩家实际世界速度，供追击中的怪物共享 */
    get heroWorldVelocity() {
        return this._heroWorldVelocity;
    }

    /** 技能瞄准方向 */
    private _skillAimDirection: Vec3 = new Vec3();
    /** 设置技能瞄准方向 */
    set skillAimDirection(val: Vec3) {
        this._skillAimDirection.set(val);
    }
    /** 获取技能瞄准方向 */
    get skillAimDirection() {
        return this._skillAimDirection;
    }

    /**触摸坐标*/
    private _touchPos:Vec3 = new Vec3();
    /**设置触摸坐标*/
    set touchPos(val:Vec3) {
        this._touchPos = val;
    }
    /**获取触摸坐标*/
    get touchPos(){
        return this._touchPos;
    }
    /**选定的局内地图*/
    private _mapId:number = 1;
    /**设置选定的局内地图*/
    set mapId(val:number) {
        this._mapId = val;
    }
    /**获取选定的局内地图*/
    get mapId(){
        return this._mapId;
    }


    /**角色数据 角色状态 角色节点*/
    private _heroData:{
        stats:HeroStats,
        weapon: HeroWeapon,
        skillController: HeroSkillController,
        node:Node,
        bodyBack:Node,
        bodyFlip: Node,
        currentSkillList:number[],
        currentSkillLevelMap: Map<number, number>
    } = {
        stats:null,
        weapon: null,
        skillController: null,
        node:null,
        bodyBack:null,
        bodyFlip: null,
        currentSkillList:[],
        currentSkillLevelMap: new Map()
    };


    /**设置角色数据 角色状态 角色节点*/
    set heroData(val:{
        stats:HeroStats,
        weapon: HeroWeapon,
        skillController: HeroSkillController,
        node:Node,
        bodyBack:Node,
        bodyFlip: Node,
        currentSkillList:number[],
        currentSkillLevelMap: Map<number, number>
    }){
        this._heroData = val;
    }

    /**获取角色数据 角色状态 角色节点*/
    get heroData():{
        stats:HeroStats,
        weapon: HeroWeapon,
        skillController: HeroSkillController,
        node:Node,
        bodyBack:Node,
        bodyFlip: Node,
        currentSkillList:number[],
        currentSkillLevelMap: Map<number, number>
    }{
        return this._heroData;
    }

    /** 当前战斗的地图种子，随局内进度保存 */
    public worldSeed = 0;
    /** 本局出生地块，玩家移动和续局后保持不变 */
    public spawnChunk = { x: 0, y: 0 };
    /** 当前地图已加载的程序化地块，供支线按空地类型选点 */
    public chunkStreamingWorld: ChunkStreamingWorld = null;
    /**世界根节点*/
    private _worldRoot:{mapRoot:Node,mapLightRoot:Node,entityRoot:Node,bulletRoot:Node,effectRoot:Node,uiRoot:Node} = null;
    /**设置地图根节点*/
    set worldRoot(val:{mapRoot:Node,mapLightRoot:Node,entityRoot:Node,bulletRoot:Node,effectRoot:Node,uiRoot:Node}){
        this._worldRoot = val;
    }
    /**获取地图根节点*/
    get worldRoot():{mapRoot:Node,mapLightRoot:Node,entityRoot:Node,bulletRoot:Node,effectRoot:Node,uiRoot:Node}{
        return this._worldRoot;
    }

    /**通用战斗HUD*/
    private _commonBattleHUD:BattleCommon = null;
    /**设置通用战斗HUD*/
    set commonBattleHUD(val:BattleCommon){
        this._commonBattleHUD = val;
    }
    /**获取通用战斗HUD*/
    get commonBattleHUD():BattleCommon{
        return this._commonBattleHUD;
    }

    /** 战斗暂停状态管理器 */
    private _battlePauseSystem: BattlePauseSystem = null;
    /** 设置战斗暂停状态管理器 */
    public set battlePauseSystem(val: BattlePauseSystem) {
        this._battlePauseSystem = val;
    }
    /** 获取战斗暂停状态管理器 */
    public get battlePauseSystem(): BattlePauseSystem {
        return this._battlePauseSystem;
    }

    /** 战斗分帧调度器 */
    private _battleFrameScheduler: BattleFrameScheduler = null;
    /** 设置战斗分帧调度器 */
    public set battleFrameScheduler(val: BattleFrameScheduler) {
        this._battleFrameScheduler = val;
    }
    /** 获取战斗分帧调度器 */
    public get battleFrameScheduler(): BattleFrameScheduler {
        return this._battleFrameScheduler;
    }

    /** 普通怪距离分层 AI 调度器 */
    private _enemyAiScheduler: EnemyAiScheduler = null;
    /** 设置普通怪距离分层 AI 调度器 */
    public set enemyAiScheduler(val: EnemyAiScheduler) {
        this._enemyAiScheduler = val;
    }
    /** 获取普通怪距离分层 AI 调度器 */
    public get enemyAiScheduler(): EnemyAiScheduler {
        return this._enemyAiScheduler;
    }

    /** 战斗单位统一移动调度器 */
    private _unitMovementSystem: UnitMovementSystem = null;

    /** 设置战斗单位统一移动调度器 */
    public set unitMovementSystem(val: UnitMovementSystem) {
        this._unitMovementSystem = val;
    }

    /** 获取战斗单位统一移动调度器 */
    public get unitMovementSystem(): UnitMovementSystem {
        return this._unitMovementSystem;
    }

    /** 伤害飘字分帧系统 */
    private _damageNumberSystem: DamageNumberSystem = null;
    /** 设置伤害飘字分帧系统 */
    public set damageNumberSystem(val: DamageNumberSystem) {
        this._damageNumberSystem = val;
    }
    /** 获取伤害飘字分帧系统 */
    public get damageNumberSystem(): DamageNumberSystem {
        return this._damageNumberSystem;
    }

    /** 敌人刷怪系统 */
    private _enemySpawnSystems: EnemySpawnSystems = null;
    /** 设置敌人刷怪系统 */
    public set enemySpawnSystems(val: EnemySpawnSystems) {
        this._enemySpawnSystems = val;
    }
    /** 获取敌人刷怪系统 */
    public get enemySpawnSystems(): EnemySpawnSystems {
        return this._enemySpawnSystems;
    }
    

    /** 寻路系统 */
    private _mapPathfindingSystems:PathfindingSystems = null;
    /** 设置寻路系统 */
    public set mapPathfindingSystems(val:PathfindingSystems){ 
        this._mapPathfindingSystems = val;
    }
    /** 获取寻路系统 */
    public get mapPathfindingSystems():PathfindingSystems{
        return this._mapPathfindingSystems;
    }

    /** 玩家中心局部流场 */
    private _localFlowFieldManager: LocalFlowFieldManager = null;
    /** 设置玩家中心局部流场 */
    public set localFlowFieldManager(val: LocalFlowFieldManager) {
        this._localFlowFieldManager = val;
    }
    /** 获取玩家中心局部流场 */
    public get localFlowFieldManager() {
        return this._localFlowFieldManager;
    }

    /** 玩家碰撞系统 */
    private _playerCollisionSystem: PlayerCollisionSystem = null;
    /** 设置玩家碰撞系统 */
    public set playerCollisionSystem(val: PlayerCollisionSystem) {
        this._playerCollisionSystem = val;
    }
    /** 获取玩家碰撞系统 */
    public get playerCollisionSystem(): PlayerCollisionSystem {
        return this._playerCollisionSystem;
    }

    /** 单位注册系统 */
    private _unitRegistrySystem: UnitRegistrySystem = null;
    /** 设置单位注册系统 */
    public set unitRegistrySystem(val: UnitRegistrySystem) {
        this._unitRegistrySystem = val;
    }
    /** 获取单位注册系统 */
    public get unitRegistrySystem(): UnitRegistrySystem {
        return this._unitRegistrySystem;
    }

    /** 战斗通用空间哈希系统 */
    private _battleSpatialHashSystem: BattleSpatialHashSystem = null;
    /** 设置战斗通用空间哈希系统 */
    public set battleSpatialHashSystem(val: BattleSpatialHashSystem) {
        this._battleSpatialHashSystem = val;
    }
    /** 获取战斗通用空间哈希系统 */
    public get battleSpatialHashSystem(): BattleSpatialHashSystem {
        return this._battleSpatialHashSystem;
    }

    /** 战斗单位视觉裁剪系统 */
    private _battleVisualCullingSystem: BattleVisualCullingSystem = null;
    /** 设置战斗单位视觉裁剪系统 */
    public set battleVisualCullingSystem(val: BattleVisualCullingSystem) {
        this._battleVisualCullingSystem = val;
    }
    /** 获取战斗单位视觉裁剪系统 */
    public get battleVisualCullingSystem(): BattleVisualCullingSystem {
        return this._battleVisualCullingSystem;
    }

    /** 2D 排序系统 */
    private _sorting2DSystem: Sorting2DSystem = null;
    /** 设置 2D 排序系统 */
    public set sorting2DSystem(val: Sorting2DSystem) {
        this._sorting2DSystem = val;
    }
    /** 获取 2D 排序系统 */
    public get sorting2DSystem(): Sorting2DSystem {
        return this._sorting2DSystem;
    }

    /** 战斗效果执行系统 */
    private _battleEffectSystem: BattleEffectSystem = null;
    /** 设置战斗效果执行系统 */
    public set battleEffectSystem(val: BattleEffectSystem) {
        this._battleEffectSystem = val;
    }
    /** 获取战斗效果执行系统 */
    public get battleEffectSystem(): BattleEffectSystem {
        return this._battleEffectSystem;
    }

    /** 战斗状态视觉特效系统 */
    private _battleStatusVfxSystem: BattleStatusVfxSystem = null;
    /** 设置战斗状态视觉特效系统 */
    public set battleStatusVfxSystem(val: BattleStatusVfxSystem) {
        this._battleStatusVfxSystem = val;
    }
    /** 获取战斗状态视觉特效系统 */
    public get battleStatusVfxSystem(): BattleStatusVfxSystem {
        return this._battleStatusVfxSystem;
    }

    /** 物品效果入口系统 */
    private _battleItemSystem: BattleItemSystem = null;
    /** 设置物品效果入口系统 */
    public set battleItemSystem(val: BattleItemSystem) {
        this._battleItemSystem = val;
    }
    /** 获取物品效果入口系统 */
    public get battleItemSystem(): BattleItemSystem {
        return this._battleItemSystem;
    }

    /** 技能效果入口系统 */
    private _battleSkillSystem: BattleSkillSystem = null;
    /** 设置技能效果入口系统 */
    public set battleSkillSystem(val: BattleSkillSystem) {
        this._battleSkillSystem = val;
    }
    /** 获取技能效果入口系统 */
    public get battleSkillSystem(): BattleSkillSystem {
        return this._battleSkillSystem;
    }

    /** 局内游戏时间系统 */
    private _battleTimeSystem: BattleTimeSystem = null;
    /** 设置局内游戏时间系统 */
    public set battleTimeSystem(val: BattleTimeSystem) {
        this._battleTimeSystem = val;
    }
    /** 获取局内游戏时间系统 */
    public get battleTimeSystem(): BattleTimeSystem {
        return this._battleTimeSystem;
    }

    /** 战斗镜头系统 */
    private _battleCameraSystem: BattleCameraSystem = null;
    /** 设置战斗镜头系统 */
    public set battleCameraSystem(val: BattleCameraSystem) {
        this._battleCameraSystem = val;
    }
    /** 获取战斗镜头系统 */
    public get battleCameraSystem(): BattleCameraSystem {
        return this._battleCameraSystem;
    }

    /** 掉落注册系统 */
    private _dropRegistrySystem: DropRegistrySystem = null;
    /** 设置掉落注册系统 */
    public set dropRegistrySystem(val: DropRegistrySystem) {
        this._dropRegistrySystem = val;
    }
    /** 获取掉落注册系统 */
    public get dropRegistrySystem(): DropRegistrySystem {
        return this._dropRegistrySystem;
    }

    /** 当前战斗剩余时间 */
    private _battleRemainTime:number = 0;
    /** 设置当前战斗剩余时间 */
    public set battleRemainTime(val:number) {
        this._battleRemainTime = val;
    }
    /** 获取当前战斗剩余时间 */
    public get battleRemainTime():number {
        return this._battleRemainTime;
    }

    /** 本局已使用复活次数 */
    private _reviveCount: number = 0;
    /** 本局已使用复活币次数，无尽限制一次，独立于广告复活。 */
    private _reviveCoinUseCount = 0;
    /** 本局复活币使用进度。 */
    public get reviveCoinUseCount() {
        return this._reviveCoinUseCount;
    }
    /** 成功完成道具复活后计次。 */
    public addReviveCoinUseCount() {
        this._reviveCoinUseCount += 1;
    }
    /** 从已校验的局内存档恢复复活次数。 */
    public restoreReviveCounts(adCount: number, coinCount: number) {
        this._reviveCount = adCount;
        this._reviveCoinUseCount = coinCount;
    }
    /** 获取本局已使用复活次数 */
    public get reviveCount(): number {
        return this._reviveCount;
    }
    /** 增加本局已使用复活次数 */
    public addReviveCount() {
        this._reviveCount += 1;
    }

    /** 当前正在进行的关卡波次，未进入波次时为 0 */
    private _currentBattleWave: number = 0;
    /** 无尽当前阶段对标的主线奖励档位，不改变地图编号。 */
    public endlessRewardMapId = 1;
    /** 设置当前正在进行的关卡波次 */
    public set currentBattleWave(val: number) {
        this._currentBattleWave = val | 0;
    }
    /** 获取当前正在进行的关卡波次 */
    public get currentBattleWave(): number {
        return this._currentBattleWave;
    }

    /** 是否已经抵达 Boss 波次 */
    private _isBossWaveReached: boolean = false;
    /** 设置是否已经抵达 Boss 波次 */
    public set isBossWaveReached(val: boolean) {
        this._isBossWaveReached = val;
    }
    /** 获取是否已经抵达 Boss 波次 */
    public get isBossWaveReached(): boolean {
        return this._isBossWaveReached;
    }

    /** 白天超时后是否进入怪物狂暴阶段 */
    public isEnemyRampage = false;
    /** 黑夜日出后是否正在播放敌人退散阶段 */
    public isSunriseVictoryPending = false;
    /** 日出或Boss胜利后的敌人退散状态，独立于各自结算计时 */
    public isEnemyRetreating = false;

    /** 当前战斗结束原因 */
    private _gameOverReason:GameOverReason = GameOverReason.NONE;
    /** 设置当前战斗结束原因 */
    public set gameOverReason(val:GameOverReason) {
        this._gameOverReason = val;
    }
    /** 获取当前战斗结束原因 */
    public get gameOverReason():GameOverReason {
        return this._gameOverReason;
    }

    /** 是否请求重置失败预警显示 */
    private _resetGameOverWarningRequested:boolean = false;
    /** 设置是否请求重置失败预警显示 */
    public set resetGameOverWarningRequested(val:boolean) {
        this._resetGameOverWarningRequested = val;
    }
    /** 获取是否请求重置失败预警显示 */
    public get resetGameOverWarningRequested():boolean {
        return this._resetGameOverWarningRequested;
    }

    /** 是否正在播放战斗转场 */
    private _isBattleTransitionPlaying: boolean = false;
    /** 设置战斗转场状态 */
    public set isBattleTransitionPlaying(val: boolean) {
        this._isBattleTransitionPlaying = val;
    }
    /** 获取战斗转场状态 */
    public get isBattleTransitionPlaying(): boolean {
        return this._isBattleTransitionPlaying;
    }

    /** 是否处于 GM 靶场模式 */
    private _isTargetRangeActive: boolean = false;
    /** 设置 GM 靶场模式状态 */
    public set isTargetRangeActive(val: boolean) {
        this._isTargetRangeActive = val;
    }
    /** 获取 GM 靶场模式状态 */
    public get isTargetRangeActive(): boolean {
        return this._isTargetRangeActive;
    }

    /** 玩家死亡世界坐标 */
    private _heroDeathWorldPosition: Vec3 = new Vec3();
    /** 设置玩家死亡世界坐标 */
    public set heroDeathWorldPosition(val: Vec3) {
        this._heroDeathWorldPosition.set(val);
    }
    /** 获取玩家死亡世界坐标 */
    public get heroDeathWorldPosition(): Vec3 {
        return this._heroDeathWorldPosition;
    }

    /** 重置当前战斗运行时数据 */
    public resetBattleRuntimeState() {
        this.useCityRifle = false;
        this.cityTraining = null;
        this.cityHeroId = 0;
        this.cityEntries = null;
        this.airstrikeCastCooldown = this.airstrikeCooldown;
        this.strafeCastCooldown = this.strafeCooldown;
        this.cityAutoSupport = false;
        this.navalSupport = null;
        this.barrageSupport = null;
        this.airstrikeReadyAt = 0;
        this.strafeReadyAt = 0;
        this.cityWeapon = 'rifle';
        this.autoPlay.reset();
        this.battleBuffs = [];
        this._battleEquipment = null;
        this._battleBackpack.length = 0;
        this._sweepRewardEquipmentList.length = 0;
        this._battleBackpackStackMap.clear();
        this._hasBattleBackpackSettled = false;
        this._isBattleFlowActive = false;
        this._affixRerollRemainCount = 0;
        this._affixAdRerollRemainCount = 0;
        this._takeAllAdRemainCount = 0;
        this._battleGoldGain = 0;
        this._hasBattleGoldSettled = false;
        this._settledBattleGoldReward = 0;
        this.settledMapGoldReward = 0;
        this.isEvacuated = false;
        this.isSweep = false;
        this.isEvacuationCharging = false;
        this._hasMapRewardSettled = false;
        this._hasMapRewardDoubled = false;
        this._colorAffixId = 0;
        this._heroData = {
            stats: null,
            weapon: null,
            skillController: null,
            node: null,
            bodyBack: null,
            bodyFlip: null,
            currentSkillList: [],
            currentSkillLevelMap: new Map(),
        };
        this._worldRoot = null;
        this.chunkStreamingWorld = null;
        this._commonBattleHUD = null;
        this._battlePauseSystem = null;
        this._battleFrameScheduler = null;
        this._enemyAiScheduler = null;
        this._unitMovementSystem = null;
        this._damageNumberSystem = null;
        this._enemySpawnSystems = null;
        this._mapPathfindingSystems = null;
        this._localFlowFieldManager = null;
        this._playerCollisionSystem = null;
        this._battleSpatialHashSystem = null;
        this._battleVisualCullingSystem = null;
        this._unitRegistrySystem = null;
        this._sorting2DSystem = null;
        this._battleEffectSystem = null;
        this._battleItemSystem = null;
        this._battleSkillSystem = null;
        this._battleTimeSystem = null;
        this._battleCameraSystem = null;
        this.noviceTutorial = null;
        this._dropRegistrySystem = null;
        this._battleRemainTime = 0;
        this._reviveCount = 0;
        this._reviveCoinUseCount = 0;
        this._currentBattleWave = 0;
        this.endlessRewardMapId = 1;
        this._isBossWaveReached = false;
        this._gameOverReason = GameOverReason.NONE;
        this.isEnemyRampage = false;
        this.isSunriseVictoryPending = false;
        this.isEnemyRetreating = false;
        this._resetGameOverWarningRequested = false;
        this._isBattleTransitionPlaying = false;
        this._isTargetRangeActive = false;
        this._heroDeathWorldPosition.set(0, 0, 0);
        this._heroLastMoveDirection.set(1, 0, 0);
        this._heroWorldVelocity.set(0, 0, 0);
        this._skillAimDirection.set(0, 0, 0);
        app.commonModel.battleElapsedSecond = 0;
        app.commonModel.gameStatus = false;
    }

}
