import { _decorator, Color, instantiate, Label, Layout, Node, ScrollView, Sprite, SpriteFrame, UITransform, Vec2 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { TIPS_CONST_POOL_KEY } from '../common/tipsConst';
import { BattleMode } from '../../model/combatData';
import { TipsPopUpConfirmType, TipsPopUpWindowData } from './tipsPopUpWindow';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';

const { ccclass } = _decorator;

interface MapDataRow {
    /** 当前关卡装备品质使用的奖励组编号。 */
    dropGroupId: number;
    /** 本关推荐的局外养成战力。 */
    recommendedPower: number;
    /** 所属大关编号 */
    bigLevel: number;
    /** 大关内的小关编号 */
    smallLevel: number;
    /** 地图显示名称 */
    name: string;
    /** 地图稳定键 */
    mapKey: string;
    /** 进入关卡消耗的体力 */
    physical: number;
}

/** 常规关卡格子颜色 */
const NORMAL_LEVEL_GRID_COLOR = new Color(46, 106, 120, 255);
/** 体力物品编号 */
const PHYSICAL_ITEM_ID = 505;
/** 每日免费扫荡次数。 */
const SWEEP_FREE_COUNT = 2;
/** 每日扫荡次数计数键。 */
const SWEEP_DAILY_KEY = 'battleSweep';

@ccclass('battlePrepWindow')
export class BattlePrepWindow extends BaseWindow {
    /** 按钮防重复点击时间戳 */
    private _buttonClickTimeMap: { [buttonKey: string]: number } = Object.create(null);

    /** 按钮防重复点击间隔毫秒 */
    private readonly _repeatClickIntervalMs: number = 300;

    /** 当前选中的地图编号 */
    private _selectedMapId: number = 1;

    /** 当前选中的关卡节点 */
    private _selectedLevelNode: Node = null;
    /** 掉落品级节点按需扩容，切换关卡时复用。 */
    private readonly _dropGradeNodes: Node[] = [];
    /** 广告及扫荡结算期间阻止重复启动其他操作。 */
    private _isSweepProcessing = false;

    constructor() {
        super();
        this.views['btnReady'] = null;
        this.views['through'] = null;
        this.views['btnBack'] = null;
        this.views['sceleLevel'] = null;
        this.views['change'] = null;
        this.views['role'] = null;
        this.views['physicalCost'] = null;
        this.views['titleBg'] = null;
        this.views['combat'] = null;

    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    private addListener() {
        this._dropGradeNodes.push(this.views['sceleLevel'].getChildByName('drop').getChildByName('layout').getChildByName('type_1'));
        this._dropGradeNodes[0].active = false;
        this.bindClickEvent(this.views["btnBack"],this.onClickHome);
        this.bindClickEvent(this.views["btnReady"],this.startGame);
        this.bindClickEvent(this.views['through'], this.startSweep);
        this.bindClickEvent(this.views['change'], this.onClickChange);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.updateHeroHeadIcon, this);
        this.initLevelList();
        this.updateHeroHeadIcon();
    }

    /** 初始化关卡列表 */
    private initLevelList() {
        // 第0关只由新手流程进入，教程返回后准备界面切回正式第一大关。
        if (app.combatData.mapId === 0) app.combatData.mapId = 1;
        /** 关卡列表内容节点 */
        const contentNode = this.views['sceleLevel']
            .getChildByName('levelList')
            .getChildByName('view')
            .getChildByName('content');
        /** 关卡节点模板 */
        const levelTemplateNode = contentNode.getChildByName('level');
        /** 地图配置表 */
        const mapDataTable = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData');
        /** 当前地图配置 */
        const currentMapData = mapDataTable[String(app.combatData.mapId)];
        /** 地图编号列表 */
        const mapIdList = Object.keys(mapDataTable)
            .map((mapIdKey) => Number(mapIdKey))
            .filter((mapId) => mapId > 0 && mapDataTable[String(mapId)].bigLevel === currentMapData.bigLevel)
            .sort((leftMapId, rightMapId) => mapDataTable[String(leftMapId)].smallLevel - mapDataTable[String(rightMapId)].smallLevel);

        /** 已解锁地图编号列表 */
        const unlockedMapIdList = mapIdList.filter((mapId) => {
            /** 当前地图配置 */
            const mapData = mapDataTable[String(mapId)];
            /** 当前地图最高已解锁关卡 */
            const highestUnlockedLevel = app.userModel.getMapHighestUnlockedLevel(mapData.mapKey);
            return mapId <= highestUnlockedLevel;
        });

        if (unlockedMapIdList.length === 0) {
            throw new Error('[BattlePrepWindow] 地图配置为空，无法初始化关卡列表');
        }

        levelTemplateNode.active = false;
        this._selectedMapId = unlockedMapIdList[unlockedMapIdList.length - 1];

        for (let i = 0; i < mapIdList.length; i++) {
            /** 当前地图编号 */
            const mapId = mapIdList[i];
            /** 当前地图配置 */
            const mapData = mapDataTable[String(mapId)];
            /** 当前关卡节点 */
            const levelNode = instantiate(levelTemplateNode);
            /** 关卡文本组件 */
            const levelLabel = levelNode.getChildByName('txt').getComponent(Label);
            /** 关卡格子图片组件 */
            const levelGridSprite = levelNode.getChildByName('grid').getComponent(Sprite);
            /** 是否锁定当前关卡 */
            const isLocked = mapId > app.userModel.getMapHighestUnlockedLevel(mapData.mapKey);

            levelNode.active = true;
            levelLabel.string = String(mapData.smallLevel);
            levelNode.getChildByName('lock').active = isLocked;
            levelGridSprite.color = NORMAL_LEVEL_GRID_COLOR;
            contentNode.addChild(levelNode);
            if (!isLocked) {
                this.bindClickEvent(levelNode, () => {
                    this.selectLevel(mapId, levelNode);
                });
            }

            if (mapId === this._selectedMapId) {
                this.selectLevel(mapId, levelNode);
            }
        }

        this.scrollSelectedLevelToCenter(contentNode);
    }

    /** 将默认选中关卡滚动至可视区域中心 */
    private scrollSelectedLevelToCenter(contentNode: Node) {
        /** 关卡滚动列表节点 */
        const levelListNode = this.views['sceleLevel'].getChildByName('levelList');
        /** 关卡滚动组件 */
        const levelScrollView = levelListNode.getComponent(ScrollView);
        /** 关卡网格布局组件 */
        const levelLayout = contentNode.getComponent(Layout);
        /** 关卡节点尺寸组件 */
        const levelTransform = contentNode.getChildByName('level').getComponent(UITransform);

        // 为列表末尾预留一整行空白，避免最后一行选中关卡紧贴可视区域底部。
        levelLayout.paddingBottom = levelTransform.height + levelLayout.spacingY;

        levelLayout.updateLayout();

        /** 列表内容尺寸组件 */
        const contentTransform = contentNode.getComponent(UITransform);
        /** 滚动可视区域尺寸组件 */
        const viewTransform = levelScrollView.view.getComponent(UITransform);
        /** 选中关卡到内容顶部的距离 */
        const selectedLevelTopOffset = -this._selectedLevelNode.position.y;
        /** 选中关卡居中时的目标滚动距离 */
        const targetScrollOffset = selectedLevelTopOffset - viewTransform.height / 2;
        /** 列表允许的最大滚动距离 */
        const maxScrollOffset = Math.max(0, contentTransform.height - viewTransform.height);
        /** 收敛至列表边界后的滚动距离 */
        const scrollOffset = Math.max(0, Math.min(targetScrollOffset, maxScrollOffset));

        levelScrollView.scrollToOffset(new Vec2(0, scrollOffset), 0);
    }

    /** 选择指定关卡 */
    private selectLevel(mapId: number, levelNode: Node) {
        if (this._selectedLevelNode !== null) {
            this._selectedLevelNode.getChildByName('scele').active = false;
        }

        this._selectedMapId = mapId;
        this._selectedLevelNode = levelNode;
        levelNode.getChildByName('scele').active = true;
        /** 当前选中关卡的地图配置 */
        const mapData = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData')[String(mapId)];
        this.views['titleBg'].getChildByName('txt').getComponent(Label).string = mapData.name;
        /** 本关推荐战力文本，达标为金色，不足为红色。 */
        const combatLabel = this.views['combat'].getChildByName('num').getComponent(Label);
        combatLabel.string = String(mapData.recommendedPower);
        combatLabel.color = app.heroDataSystem.getHeroPower(app.userModel.useHeroId).totalPower >= mapData.recommendedPower
            ? new Color(255, 204, 0, 255) : new Color(255, 0, 0, 255);
        this.updatePhysicalCost();
        this.views['through'].active = app.userModel.hasClearedMap(mapId);
        this.updateDropGrades(mapId).catch(error => console.error('[BattlePrepWindow] 掉落品级图片加载失败', error));
    }

    /** 按本关真实品质权重展示可能掉落的品级，由低到高排列。 */
    private async updateDropGrades(mapId: number) {
        /** 固定掉落图标布局。 */
        const layoutNode = this.views['sceleLevel'].getChildByName('drop').getChildByName('layout');
        layoutNode.active = false;
        /** 当前所选关卡和装备品质权重。 */
        const mapData = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData')[String(mapId)];
        /** 零权重品级不会掉落，不在预览中展示。 */
        const weights = app.dataConfig.getTable<Record<string, { equipmentQualityWeights: number[] }>>('globalDropData')[String(mapData.dropGroupId)].equipmentQualityWeights;
        /** 当前关卡可能出现的品级，数组顺序天然从低到高。 */
        const grades = weights.map((weight, index) => weight > 0 ? index + 1 : 0).filter(grade => grade > 0);
        /** 并行读取品级图片，沿用资源管理器缓存。 */
        const frames = await Promise.all(grades.map(grade => app.loadResMgr.loadAsset<SpriteFrame>(
            `icon/bg_item_type_${grade}/spriteFrame`, SpriteFrame, 'common')));
        // 图片加载期间可能关闭窗口或切换关卡，旧请求不得覆盖当前预览。
        if (!this.isValid || this._selectedMapId !== mapId) return;
        for (let index = 0; index < grades.length; index++) {
            if (index === this._dropGradeNodes.length) {
                /** 仅在所需图标数量增加时克隆模板。 */
                const node = instantiate(this._dropGradeNodes[0]);
                node.name = `type_${index + 1}`;
                layoutNode.addChild(node);
                this._dropGradeNodes.push(node);
            }
            this._dropGradeNodes[index].getComponent(Sprite).spriteFrame = frames[index];
        }
        for (let index = 0; index < this._dropGradeNodes.length; index++) {
            this._dropGradeNodes[index].active = index < grades.length;
        }
        layoutNode.active = true;
        layoutNode.getComponent(Layout).updateLayout();
    }

    /** 更新当前选中关卡的体力消耗文本 */
    private updatePhysicalCost() {
        /** 体力消耗文本组件 */
        const physicalCostLabel = this.views['physicalCost'].getComponent(Label);
        physicalCostLabel.string = `-${this.getMapPhysicalCost(this._selectedMapId)}`;
    }

    /** 获取指定关卡本次需要消耗的体力 */
    private getMapPhysicalCost(mapId: number) {
        /** 地图配置表 */
        const mapDataTable = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData');
        /** 当前地图配置 */
        const mapData = mapDataTable[String(mapId)];
        return mapData.physical;
    }

    /**返回界面*/
    public onClickHome() {
        if (!this.consumeOpenActionClick('btnBack')) {
            return;
        }
        this.closeSelf();
    }

    /** 打开角色选择界面 */
    private onClickChange() {
        if (!this.consumeOpenActionClick('change')) {
            return;
        }
        app.uiMgr.showWindow(AppEventType.GAME_HERO_WINDOW);
    }

    /** 加载当前使用英雄头像 */
    private async updateHeroHeadIcon() {
        await app.heroRuntimeData.ensureInitialized();
        /** 当前使用英雄编号 */
        const currentHeroId = app.userModel.useHeroId;
        /** 当前使用英雄运行时数据 */
        const heroRuntime = app.heroRuntimeData.getHeroRuntime(currentHeroId);
        /** 英雄头像资源 */
        const heroHeadIconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `${heroRuntime.middlePath}/spriteFrame`,
            SpriteFrame,
            heroRuntime.bundle,
        );
        if (!this.isValid) {
            return;
        }
        /** 英雄头像组件 */
        const heroHeadIcon = this.views['role'].getComponent(Sprite);
        heroHeadIcon.spriteFrame = heroHeadIconSpriteFrame;
        /** 切换角色后按当前所选关卡重新判断战力颜色。 */
        const recommendedPower = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData')[String(this._selectedMapId)].recommendedPower;
        this.views['combat'].getChildByName('num').getComponent(Label).color = app.heroDataSystem.getHeroPower(currentHeroId).totalPower >= recommendedPower
            ? new Color(255, 204, 0, 255) : new Color(255, 0, 0, 255);
    }

    /**启动游戏*/
    public async startGame() {
        if (this._isSweepProcessing) return;
        if (!this.consumeOpenActionClick('btnReady')) {
            return;
        }
        /** 缺少武器和战力不足共用一次确认，不连续弹出两个窗口。 */
        const hasNoWeapon = app.userModel.equipment.getWeaponLoadout(app.userModel.useHeroId).entryId === 0;
        /** 当前所选关卡的推荐战力。 */
        const recommendedPower = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData')[String(this._selectedMapId)].recommendedPower;
        /** 按局外战力判断本次入场是否需要难度确认。 */
        const isPowerInsufficient = app.heroDataSystem.getHeroPower(app.userModel.useHeroId).totalPower < recommendedPower;
        if (hasNoWeapon || isPowerInsufficient) {
            /** 确认前不消耗体力、不清理存档、不切换关卡。 */
            const confirmData: TipsPopUpWindowData = {
                title: '提示',
                content: isPowerInsufficient
                    ? `${hasNoWeapon ? '当前角色未装备武器，且' : ''}当前<color=#FF0000>战力低于关卡推荐值</color> 是否确定进入？`
                    : '当前角色未装备武器，是否仍要进入游戏？',
                confirmType: TipsPopUpConfirmType.NORMAL,
                showPowerTips: isPowerInsufficient,
                onConfirm: () => this.enterSelectedBattle(),
                onCancel: () => {},
            };
            await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, confirmData);
            return;
        }
        this.enterSelectedBattle();
    }

    /** 打开扫荡确认并处理每日免费次数或激励广告。 */
    private async startSweep() {
        if (this._isSweepProcessing || !this.consumeOpenActionClick('through')) return;
        /** 确认弹窗固定绑定本次所选关卡，广告期间切换不改变目标。 */
        const mapId = this._selectedMapId;
        if (app.combatData.isBattleFlowActive || !app.userModel.hasClearedMap(mapId)) return;
        if (app.userModel.physical.physical < this.getMapPhysicalCost(mapId)) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '体力不足');
            return;
        }
        /** 本日已使用的免费次数。 */
        const usedCount = app.timeMgr.getTodayCount(SWEEP_DAILY_KEY);
        /** 当前剩余免费额度。 */
        const freeRemain = Math.max(0, SWEEP_FREE_COUNT - usedCount);
        /** 确认窗口文本与按钮类型。 */
        const confirmData: TipsPopUpWindowData = {
            title: '是否扫荡',
            content: freeRemain > 0 ? `今日免费扫荡次数:${freeRemain}/${SWEEP_FREE_COUNT}` : '是否观看广告进行扫荡？',
            confirmType: freeRemain > 0 ? TipsPopUpConfirmType.NORMAL : TipsPopUpConfirmType.REWARDED_AD,
            onConfirm: async () => {
                if (this._isSweepProcessing) return;
                this._isSweepProcessing = true;
                try {
                    /** 波次表按关卡延迟加载，先完成依赖再看广告和扣除体力。 */
                    const mapData = app.dataConfig.getTable<Record<string, { spawnWave: string }>>('mapData')[String(mapId)];
                    await app.dataConfig.ensureSpawnWaveLoaded(mapData.spawnWave);
                    // 配置加载期间可能关闭窗口或启动战斗，过期请求不再继续。
                    if (!this.isValid || app.combatData.isBattleFlowActive) return;
                    if (app.timeMgr.getTodayCount(SWEEP_DAILY_KEY) >= SWEEP_FREE_COUNT) {
                        /** 只有完整观看广告才继续扣费结算。 */
                        const isRewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.SWEEP);
                        if (!isRewarded) return;
                    }
                    // 广告等待期间可能关闭窗口或已启动战斗，过期请求不得扣费。
                    if (!this.isValid || app.combatData.isBattleFlowActive) return;
                    this.confirmSweep(mapId);
                } finally {
                    this._isSweepProcessing = false;
                }
            },
            onCancel: () => {},
        };
        await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, confirmData);
    }

    /** 扣除体力并发出扫荡结算请求。 */
    private confirmSweep(mapId: number) {
        /** 本次扫荡体力消耗。 */
        const physicalCost = this.getMapPhysicalCost(mapId);
        if (!app.userModel.tryConsumePhysical(physicalCost)) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '体力不足');
            return;
        }
        if (app.timeMgr.getTodayCount(SWEEP_DAILY_KEY) < SWEEP_FREE_COUNT) app.timeMgr.addTodayCount(SWEEP_DAILY_KEY);
        // 准备窗口保留在结算下方，关闭结算后继续使用原选中关卡和滚动位置。
        app.notification.emit(AppEventType.GAME_SWEEP_EVENT, mapId);
    }

    /** 确认装备状态后按当前关卡进入战斗，只在此处扣除体力 */
    private enterSelectedBattle() {
        if (!app.combatData.isBattleFlowActive) {
            /** 本次进入关卡消耗的体力 */
            const physicalCost = this.getMapPhysicalCost(this._selectedMapId);
            if (!app.userModel.tryConsumePhysical(physicalCost)) {
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '体力不足');
                return;
            }
            // 暂时关闭进入战斗时的体力消耗提示。
            // if (physicalCost > 0) {
            //     await app.globalObjectPoolManager.spawnAndInit(TIPS_CONST_POOL_KEY, {
            //         itemId: PHYSICAL_ITEM_ID,
            //         count: physicalCost,
            //     }, app.uiMgr.topWindowNode);
            // }
            app.combatData.battleMode = BattleMode.NORMAL;
            app.battleSaveSystem.clearSave(BattleMode.NORMAL);
            app.combatData.mapId = this._selectedMapId;
            app.notification.emit(AppEventType.GAME_BATTLE_WINDOW);
        }
        this.closeSelf();
    }

    /** 消耗一次打开类按钮点击 */
    private consumeOpenActionClick(buttonKey: string) {
        /** 当前时间戳 */
        const nowTime = Date.now();
        /** 上一次点击时间戳 */
        const lastClickTime = this._buttonClickTimeMap[buttonKey];
        if (typeof lastClickTime === 'number') {
            if (nowTime - lastClickTime < this._repeatClickIntervalMs) {
                return false;
            }
        }
        this._buttonClickTimeMap[buttonKey] = nowTime;
        return true;
    }

}
