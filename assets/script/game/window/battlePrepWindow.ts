import { _decorator, Color, instantiate, Label, Layout, Node, ScrollView, Sprite, SpriteFrame, UITransform, Vec2 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { TIPS_CONST_POOL_KEY } from '../common/tipsConst';
import { BattleMode } from '../../model/combatData';
import { TipsPopUpConfirmType, TipsPopUpWindowData } from './tipsPopUpWindow';

const { ccclass } = _decorator;

interface MapDataRow {
    /** 大关与小关组成的显示编号 */
    levelName: string;
    /** 地图显示名称 */
    name: string;
    /** 地图稳定键 */
    mapKey: string;
    /** 刷怪波次配置表名称 */
    spawnWave: string;
    /** 进入关卡消耗的体力 */
    physical: number;
}

interface SpawnWaveDataRow {
    /** 是否为 Boss 波次 */
    bossWave?: boolean;
}

/** 常规关卡格子颜色 */
const NORMAL_LEVEL_GRID_COLOR = new Color(46, 106, 120, 255);
/** Boss 关卡格子颜色 */
const BOSS_LEVEL_GRID_COLOR = new Color(255, 255, 255, 255);
/** 体力物品编号 */
const PHYSICAL_ITEM_ID = 505;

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

    /** Boss 关卡警示图片帧 */
    private _bossGridSpriteFrame: SpriteFrame = null;

    /** 常规关卡白色图片帧 */
    private _normalGridSpriteFrame: SpriteFrame = null;

    /** 等待应用警示图片的 Boss 关卡格子列表 */
    private _bossLevelGridSpriteList: Sprite[] = [];

    constructor() {
        super();
        this.views['btnReady'] = null;
        this.views['btnBack'] = null;
        this.views['sceleLevel'] = null;
        this.views['change'] = null;
        this.views['role'] = null;
        this.views['physicalCost'] = null;

    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    private addListener() {
        this.bindClickEvent(this.views["btnBack"],this.onClickHome);
        this.bindClickEvent(this.views["btnReady"],this.startGame);
        this.bindClickEvent(this.views['change'], this.onClickChange);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.updateHeroHeadIcon, this);
        this.initLevelList();
        this.loadBossGridSpriteFrame();
        this.updateHeroHeadIcon();
    }

    /** 初始化关卡列表 */
    private initLevelList() {
        /** 关卡列表内容节点 */
        const contentNode = this.views['sceleLevel']
            .getChildByName('levelList')
            .getChildByName('view')
            .getChildByName('content');
        /** 关卡节点模板 */
        const levelTemplateNode = contentNode.getChildByName('level');
        /** 常规关卡格子图片帧 */
        const normalGridSpriteFrame = levelTemplateNode.getChildByName('grid').getComponent(Sprite).spriteFrame;
        /** 地图配置表 */
        const mapDataTable = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData');
        /** 当前地图配置 */
        const currentMapData = mapDataTable[String(app.combatData.mapId)];
        /** 地图编号列表 */
        const mapIdList = Object.keys(mapDataTable)
            .map((mapIdKey) => Number(mapIdKey))
            .filter((mapId) => mapDataTable[String(mapId)].mapKey === currentMapData.mapKey)
            .sort((leftMapId, rightMapId) => leftMapId - rightMapId);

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
        this._normalGridSpriteFrame = normalGridSpriteFrame;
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
            levelLabel.string = mapData.levelName;
            levelNode.getChildByName('lock').active = isLocked;
            this.refreshLevelGridStyle(levelGridSprite, mapData);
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

    /** 加载 Boss 关卡警示图片并刷新已生成格子 */
    private async loadBossGridSpriteFrame() {
        /** Boss 关卡警示图片 */
        const bossGridSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            'img/img_battlePrep_waringTips/spriteFrame',
            SpriteFrame,
            'battlePrepWindow',
        );
        if (!this.isValid) {
            return;
        }
        this._bossGridSpriteFrame = bossGridSpriteFrame;
        for (let i = 0; i < this._bossLevelGridSpriteList.length; i++) {
            const levelGridSprite = this._bossLevelGridSpriteList[i];
            levelGridSprite.spriteFrame = this._bossGridSpriteFrame;
            levelGridSprite.color = BOSS_LEVEL_GRID_COLOR;
        }
    }

    /** 刷新关卡格子的 Boss 提示样式 */
    private refreshLevelGridStyle(levelGridSprite: Sprite, mapData: MapDataRow) {
        if (!this.hasBossWave(mapData)) {
            levelGridSprite.spriteFrame = this._normalGridSpriteFrame;
            levelGridSprite.color = NORMAL_LEVEL_GRID_COLOR;
            return;
        }
        this._bossLevelGridSpriteList.push(levelGridSprite);
        if (this._bossGridSpriteFrame !== null) {
            levelGridSprite.spriteFrame = this._bossGridSpriteFrame;
            levelGridSprite.color = BOSS_LEVEL_GRID_COLOR;
        }
    }

    /** 判断地图配置是否包含 Boss 波次 */
    private hasBossWave(mapData: MapDataRow) {
        /** 当前地图波次配置表 */
        const spawnWaveTable = app.dataConfig.getTable<Record<string, SpawnWaveDataRow>>(mapData.spawnWave);
        /** 波次配置键列表 */
        const waveKeyList = Object.keys(spawnWaveTable);
        for (let i = 0; i < waveKeyList.length; i++) {
            /** 当前波次配置 */
            const waveData = spawnWaveTable[waveKeyList[i]];
            if (waveData.bossWave === true) {
                return true;
            }
        }
        return false;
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
        this.updatePhysicalCost();
    }

    /** 更新当前选中关卡的体力消耗文本 */
    private updatePhysicalCost() {
        /** 体力消耗文本组件 */
        const physicalCostLabel = this.views['physicalCost'].getComponent(Label);
        physicalCostLabel.string = `-${this.getMapPhysicalCost(this._selectedMapId)}`;
    }

    /** 获取指定关卡本次需要消耗的体力 */
    private getMapPhysicalCost(mapId: number) {
        if (app.userModel.isFirstMapClearFree(mapId)) {
            return 0;
        }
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
    }

    /**启动游戏*/
    public async startGame() {
        if (!this.consumeOpenActionClick('btnReady')) {
            return;
        }
        if (app.userModel.equipment.getWeaponLoadout(app.userModel.useHeroId).entryId === 0) {
            /** 未装备时先确认，取消不消耗体力、不清理存档 */
            const confirmData: TipsPopUpWindowData = {
                title: '提示',
                content: '当前角色未装备武器，是否仍要进入游戏？',
                confirmType: TipsPopUpConfirmType.NORMAL,
                onConfirm: () => this.enterSelectedBattle(),
                onCancel: () => {},
            };
            await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, confirmData);
            return;
        }
        this.enterSelectedBattle();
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
