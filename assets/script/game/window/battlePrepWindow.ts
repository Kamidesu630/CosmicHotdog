import { _decorator, instantiate, Label, Layout, Node, ScrollView, Sprite, SpriteFrame, UITransform, Vec2 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

interface MapDataRow {
    /** 地图显示名称 */
    name: string;
    /** 地图稳定键 */
    mapKey: string;
}

@ccclass('battlePrepWindow')
export class BattlePrepWindow extends BaseWindow {
    /** 按钮防重复点击时间戳 */
    private _buttonClickTimeMap: { [buttonKey: string]: number } = Object.create(null);

    /** 按钮防重复点击间隔毫秒 */
    private readonly _repeatClickIntervalMs: number = 300;

    /** 当前选中的地图编号 */
    private _selectedMapId: number = 1;

    /** 当前选中的难度节点 */
    private _selectedLevelNode: Node = null;

    constructor() {
        super();
        this.views['btnReady'] = null;
        this.views['btnBack'] = null;
        this.views['sceleLevel'] = null;
        this.views['change'] = null;
        this.views['role'] = null;

    }

    public initUI(data?: any) {
        super.initUI();
        this.initLevelList();
        this.addListener();
        this.updateHeroHeadIcon();
    }

    public addListener() {
        this.bindClickEvent(this.views["btnBack"],this.onClickHome);
        this.bindClickEvent(this.views["btnReady"],this.startGame);
        this.bindClickEvent(this.views['change'], this.onClickChange);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.updateHeroHeadIcon, this);
    }

    /** 初始化难度列表 */
    private initLevelList() {
        /** 难度列表内容节点 */
        const contentNode = this.views['sceleLevel']
            .getChildByName('levelList')
            .getChildByName('view')
            .getChildByName('content');
        /** 难度节点模板 */
        const levelTemplateNode = contentNode.getChildByName('level');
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
            /** 当前地图最高已解锁难度 */
            const highestUnlockedLevel = app.userModel.getMapHighestUnlockedLevel(mapData.mapKey);
            return mapId <= highestUnlockedLevel;
        });

        if (unlockedMapIdList.length === 0) {
            throw new Error('[BattlePrepWindow] 地图配置为空，无法初始化难度列表');
        }

        levelTemplateNode.active = false;
        this._selectedMapId = unlockedMapIdList[unlockedMapIdList.length - 1];

        for (let i = 0; i < mapIdList.length; i++) {
            /** 当前地图编号 */
            const mapId = mapIdList[i];
            /** 当前地图配置 */
            const mapData = mapDataTable[String(mapId)];
            /** 当前难度节点 */
            const levelNode = instantiate(levelTemplateNode);
            /** 难度文本组件 */
            const levelLabel = levelNode.getChildByName('txt').getComponent(Label);
            /** 是否锁定当前难度 */
            const isLocked = mapId > app.userModel.getMapHighestUnlockedLevel(mapData.mapKey);

            levelNode.active = true;
            levelLabel.string = String(mapId);
            levelNode.getChildByName('lock').active = isLocked;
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
        /** 难度滚动列表节点 */
        const levelListNode = this.views['sceleLevel'].getChildByName('levelList');
        /** 难度滚动组件 */
        const levelScrollView = levelListNode.getComponent(ScrollView);
        /** 难度网格布局组件 */
        const levelLayout = contentNode.getComponent(Layout);
        /** 难度节点尺寸组件 */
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

    /** 选择指定难度 */
    private selectLevel(mapId: number, levelNode: Node) {
        if (this._selectedLevelNode !== null) {
            this._selectedLevelNode.getChildByName('scele').active = false;
        }

        this._selectedMapId = mapId;
        this._selectedLevelNode = levelNode;
        levelNode.getChildByName('scele').active = true;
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
    public startGame() {
        if (!this.consumeOpenActionClick('btnReady')) {
            return;
        }
        if (!app.combatData.isBattleFlowActive) {
            app.battleSaveSystem.clearSave();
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
