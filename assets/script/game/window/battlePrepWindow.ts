import { _decorator, Color, instantiate, Label, Layout, Node, ScrollView, Sprite, SpriteFrame, UITransform, Vec2 } from 'cc';
import { isValid, view } from 'cc';
import { LobbyPage } from './lobbyPage';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { TIPS_CONST_POOL_KEY } from '../common/tipsConst';
import { BattleMode } from '../../model/combatData';
import { TipsPopUpConfirmType, TipsPopUpWindowData } from './tipsPopUpWindow';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';
import { VerticalVirtualList } from '../../framework/base/verticalVirtualList';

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

/** 单个复用关卡格子的组件与当前绑定编号 */
interface LevelView {
    /** 当前地图编号，零表示末行空格 */
    mapId: number;
    /** 关卡编号文本 */
    label: Label;
    /** 格子底图 */
    grid: Sprite;
    /** 锁定标记 */
    lock: Node;
    /** 选中标记 */
    selected: Node;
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

    /** 按可见行复用的关卡列表 */
    private _levelList: VerticalVirtualList<number[]>;
    /** 复用节点当前绑定的关卡与组件 */
    private _levelViews = new Map<Node, LevelView>();
    /** 掉落品级节点按需扩容，切换关卡时复用。 */
    private readonly _dropGradeNodes: Node[] = [];
    /** 广告及扫荡结算期间阻止重复启动其他操作。 */
    private _isSweepProcessing = false;
    /** 首关专属配装板和选择反馈，切换关卡时复用。 */
    private _loadoutPanel: Node;
    /** 只更新当前选项和说明。 */
    private _refreshLoadout: () => void;

    /** 城市出战立绘与实际身份。 */
    private soldier: Sprite;
    /** 出战角色名称。 */
    private soldierName: Label;
    /** 出战兵种。 */
    private soldierClass: Label;

    constructor() {
        super();
        this.views['bg'] = null;
        this.views['bg_1'] = null;
        this.views['map'] = null;
        this.views['sceleRole'] = null;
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
        this.uiReady = this.prepareWindow();
    }

    /** 只在资源准备好后绑定实际备战交互。 */
    private bindPrep() {
        this._dropGradeNodes.push(this.views['sceleLevel'].getChildByName('drop').getChildByName('layout').getChildByName('type_1'));
        this._dropGradeNodes[0].active = false;
        this.bindClickEvent(this.views["btnBack"],this.onClickHome);
        this.bindClickEvent(this.views["btnReady"],this.startGame);
        this.bindClickEvent(this.views['through'], this.startSweep);
        this.bindClickEvent(this.views['change'], this.onClickChange);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.updateHeroHeadIcon, this);
        this.initLevelList();
        this.createLoadout();
        for (const [node, item] of this._levelViews) this.styleLevel(node, item);
        /** 共用出战卡和换将点击区。 */
        this.views.change.setPosition(192, 36);
        /** 军主题底板共用三行遮罩，保留列表初始化时的选关偏移。 */
        const drop = this.views.sceleLevel.getChildByName('drop');
        drop.setPosition(drop.position.x, drop.position.y + 12);
        /** 虚拟列表滚动位置。 */
        const scroll = this.views.sceleLevel.getChildByName('levelList').getComponent(ScrollView);
        /** 调整遮罩前的偏移。 */
        const offset = scroll.getScrollOffset();
        scroll.view.getComponent(UITransform).height = 222;
        scroll.scrollToOffset(offset, 0);
        this._levelList.refreshVisibleItems();
        this.showCity(this._selectedMapId === 1);
    }

    /** 首关图帧由大厅缓存复用，等待齐备后才播放窗口入场。 */
    private readonly cityFrames = new Map<string, SpriteFrame>();
    /** 城市关专属标题。 */
    private cityTitle: Label;

    private async prepareWindow() {
        /** 使用独立切图，避免把文字或交互烘进背景。 */
        const keys = ['city', 'vignette', 'title', 'panel', 'btn_dark', 'btn_gold', 'slot_gold', 'slot_gray', 'lock',
            'rifle_icon', 'shotgun_icon', 'submachine_gun_icon', 'machine_gun_icon',
            'airborne', 'marine', 'shadow', 'energy', 'back', 'bar', 'tag_bg'];
        await Promise.all(keys.map(async key => {
            this.cityFrames.set(key, await app.loadResMgr.loadAsset<SpriteFrame>(key + '/spriteFrame', SpriteFrame, 'lobbyArt'));
        }));
        if (!isValid(this.node, true) || this.isClosing) return false;
        this.bindPrep();
        return true;
    }

    /** 新增图层统一使用中心锚点。 */
    private box(parent: Node, name: string, x: number, y: number, width: number, height: number) {
        /** 使用父节点所属 UI 层。 */
        const node = new Node(name);
        node.layer = parent.layer;
        node.setParent(parent);
        node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(width, height);
        return node;
    }

    /** 仅拉伸已有九宫格的中部，其余贴图按原始比例布局。 */
    private image(parent: Node, key: string, x: number, y: number, width: number, height: number) {
        /** 对应大厅独立子图帧。 */
        const sprite = this.box(parent, key, x, y, width, height).addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = this.cityFrames.get(key);
        if (sprite.spriteFrame.insetLeft > 0) sprite.type = Sprite.Type.SLICED;
        return sprite;
    }

    /** 文案独立于皮肤，默认居中，深色描边。 */
    private caption(parent: Node, x: number, y: number, size: number, value: string, color = '#FFFFFF') {
        /** 固定单行标签。 */
        const label = this.box(parent, 'caption', x, y, 0, 0).addComponent(Label);
        label.fontSize = size;
        label.lineHeight = size + 6;
        label.isBold = true;
        label.color = new Color(color);
        label.enableOutline = true;
        label.outlineWidth = 2;
        label.outlineColor = new Color('#071222');
        label.string = value;
        return label;
    }

    /** 首关替换地图展示，保留原有滚动容器和奖励数据。 */
    private createLoadout() {
        /** 背景始终在虚拟列表和操作按钮下方。 */
        const root = this.box(this.node, 'cityPrep', 0, 0, 750, 1334);
        root.setSiblingIndex(0);
        this.views.bg.active = this.views.bg_1.active = this.views.sceleLevel.getChildByName('bg').active = false;
        this.styleForest();
        /** 城市图长边铺满，长屏只裁两侧。 */
        const size = view.getVisibleSize();
        const scale = Math.max(size.width / 941, size.height / 1672);
        this.image(root, 'city', 0, 0, 941 * scale, 1672 * scale);
        this.image(root, 'vignette', 0, 0, size.width, size.height);
        this.image(root, 'title', 0, 565, 462, 110);
        this.cityTitle = this.caption(root, 0, 565, 42, '城市路口', '#FFDA63');
        this.image(root, 'bar', 0, 132, 362, 56);
        this.image(root, 'panel', 0, -19, 540, 248);
        this.createDeployment(root);
        this.createActions();
        /** 配装按账号保存，不授予装备。 */
        const panel = this._loadoutPanel = this.image(root, 'panel', 0, 339, 636, 338).node;
        panel.name = 'cityLoadout';
        this.caption(panel, 0, 128, 28, '新局配装', '#FFDA63');
        /** 局内四种基础配装及其独立图标。 */
        const options = [
            ['rifle', '突击步枪', '均衡输出', 'rifle_icon'], ['shotgun', '霰弹枪', '近距清场', 'shotgun_icon'],
            ['smg', '冲锋枪', '机动爆发', 'submachine_gun_icon'], ['hmg', '重机枪', '持续压制', 'machine_gun_icon'],
        ] as const;
        /** 每组按钮只创建一次。 */
        const choices = options.map(([id, name, hint, icon], i) => {
            /** 金色与灰蓝两态使用相同的九宫格尺寸。 */
            const bg = this.image(panel, 'btn_dark', i % 2 ? 148 : -148, i < 2 ? 54 : -49, 288, 98);
            /** 触控节点与两行动态文本。 */
            const button = bg.node;
            button.name = id;
            this.image(button, icon, -82, 0, 94, 94);
            const title = this.caption(button, 45, 17, 26, name);
            const detail = this.caption(button, 45, -16, 21, hint);
            this.bindClickEvent(button, () => {
                if (this._selectedMapId !== 1 || this._isSweepProcessing || app.combatData.isBattleFlowActive) return;
                if (!app.userModel.selectCityLoadout(id)) {
                    app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '配装未保存，请检查账号状态');
                    return;
                }
                this._refreshLoadout();
            });
            return { id, name, bg, title, detail };
        });
        this.caption(panel, 0, -127, 22, '点选即保存 · 装备另计 · 续局沿用原配装', '#CDDAEC');
        this._refreshLoadout = () => {
            for (const item of choices) {
                /** 文字和颜色同时区分选中状态。 */
                const selected = item.id === app.userModel.cityLoadout;
                item.bg.spriteFrame = this.cityFrames.get(selected ? 'btn_gold' : 'btn_dark');
                item.title.string = (selected ? '已选 · ' : '') + item.name;
                item.title.fontSize = selected ? 22 : 26;
                item.title.enableOutline = item.detail.enableOutline = !selected;
                item.title.color = new Color(selected ? '#172031' : '#FFFFFF');
                item.detail.color = new Color(selected ? '#493217' : '#C9DBF3');
            }
        };
        this._refreshLoadout();
    }

    /** 保留森林原始缩略图与动态关名，移除旧装饰框。 */
    private styleForest() {
        /** 地图容器和同名的缩略图子节点。 */
        const map = this.views.map;
        const thumb = map.getChildByName('map');
        map.getChildByName('kuang').active = false;
        this.image(map, 'panel', 0, 339, 508, 338).node.setSiblingIndex(0);
        thumb.setPosition(0, 339);
        thumb.setScale(0.93, 0.93);
        /** 关名跟随表配置，沿用城市铭牌底图。 */
        const title = this.views.titleBg;
        title.getComponent(Sprite).enabled = false;
        title.setPosition(0, 565);
        const label = title.getChildByName('txt').getComponent(Label);
        label.fontSize = 42;
        label.lineHeight = 48;
        label.isBold = true;
        label.color = new Color('#FFDA63');
        this.views.role.active = false;
    }

    /** 按实战模型展示两名角色，换将沿用原触控节点。 */
    private createDeployment(root: Node) {
        /** 旧框、旧立绘及烘字的更换按钮。 */
        const role = this.views.sceleRole;
        const change = this.views.change;
        for (const name of ['currentPanel', 'kuang', 'currentBg']) role.getChildByName(name).active = false;
        change.getChildByName('bg').active = false;
        /** 立绘与兵种不表达武器槽和新局配装。 */
        const card = this.image(root, 'panel', 0, -290, 636, 246).node;
        card.name = 'deployment';
        this.image(card, 'shadow', -181, -95, 200, 40);
        this.soldier = this.image(card, 'airborne', -181, 1, 232, 232);
        this.soldier.node.name = 'soldier';
        this.image(card, 'tag_bg', 16, 66, 180, 50);
        this.caption(card, 16, 66, 24, '当前出战', '#FFDA63');
        this.soldierName = this.caption(card, 16, 6, 36, '');
        this.soldierClass = this.caption(card, 16, -48, 25, '', '#C9DBF3');
        /** 复用原有按钮事件，两种模式共用动态标签。 */
        const swap = this.image(change, 'btn_dark', 0, 0, 146, 74).node;
        this.caption(swap, 0, 0, 28, '更换');
    }

    /** 底部操作仍由原布局控制是否显示扫荡。 */
    private createActions() {
        /** 仅切换显示层，原有战力与体力数值继续由业务更新。 */
        const ready = this.views.btnReady;
        const sweep = this.views.through;
        const back = this.views.btnBack;
        const price = this.views.physicalCost;
        for (const action of [ready, sweep, back]) action.getChildByName('btn').active = false;
        price.getChildByName('costIcon').active = this.views.combat.getChildByName('bg').active = false;
        /** 金色主按钮和蓝色次按钮。 */
        const start = this.image(ready, 'btn_gold', 0, 0, 281, 100).node;
        const secondary = this.image(sweep, 'btn_dark', 61, 0, 230, 100).node;
        this.caption(start, 0, 0, 35, '开始战斗', '#182332').enableOutline = false;
        this.caption(secondary, 0, 0, 34, '扫荡');
        /** 体力与推荐值在街道明暗变化处保持对比。 */
        const power = this.image(this.views.combat, 'bar', 0, 0, 326, 58).node;
        power.setSiblingIndex(0);
        this.image(back, 'back', 0, 0, 74, 74);
        this.image(price, 'energy', -51, 0, 53, 53);
    }

    /** 关卡复用格保留原选中与锁定节点，状态仍由虚拟列表驱动。 */
    private styleLevel(node: Node, view: LevelView) {
        /** 首关底框压在原编号下方。 */
        const tile = this.image(node, 'slot_gray', 0, 0, 64, 64).node;
        tile.setSiblingIndex(0);
        this.image(view.lock, 'lock', 0, 0, 48, 48);
        this.image(view.selected, 'slot_gold', 0, 0, 68, 68);
        view.selected.setSiblingIndex(1);
        view.grid.node.active = view.lock.getChildByName('img').active = view.selected.getChildByName('img').active = false;
    }

    /** 切换时复用城市图层，不修改旧关地图配置。 */
    private showCity(city: boolean) {
        this.cityTitle.node.active = this._loadoutPanel.active = city;
        this.views.map.active = !city;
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

        /** 关卡滚动组件 */
        const scrollView = this.views['sceleLevel'].getChildByName('levelList').getComponent(ScrollView);
        /** 沿用原网格的间距与留白 */
        const layout = contentNode.getComponent(Layout);
        /** 内容容器尺寸 */
        const contentTransform = contentNode.getComponent(UITransform);
        /** 单个关卡格子尺寸 */
        const itemSize = levelTemplateNode.getComponent(UITransform).contentSize;
        /** 每行关卡数量 */
        const columnCount = Math.floor((contentTransform.width - layout.paddingLeft - layout.paddingRight + layout.spacingX)
            / (itemSize.width + layout.spacingX));
        /** 相邻两行的纵向距离 */
        const stepHeight = itemSize.height + layout.spacingY;
        /** 复用关卡行模板 */
        const rowNode = new Node('levelRow');
        rowNode.layer = levelTemplateNode.layer;
        rowNode.addComponent(UITransform).setContentSize(contentTransform.width, stepHeight);
        rowNode.addChild(levelTemplateNode);
        levelTemplateNode.active = true;
        for (let column = 0; column < columnCount; column++) {
            /** 当前列关卡格子 */
            const levelNode = column === 0 ? levelTemplateNode : instantiate(levelTemplateNode);
            if (column > 0) rowNode.addChild(levelNode);
            levelNode.setPosition(-contentTransform.width / 2 + layout.paddingLeft + itemSize.width / 2
                + column * (itemSize.width + layout.spacingX), layout.spacingY / 2);
        }
        layout.enabled = false;
        contentTransform.setAnchorPoint(0.5, 1);
        contentNode.setPosition(0, scrollView.view.getComponent(UITransform).height / 2);
        contentNode.addChild(rowNode);
        this._levelList = new VerticalVirtualList<number[]>(this, {
            scrollView,
            contentNode,
            templateNode: rowNode,
            itemStepHeight: stepHeight,
            paddingTop: layout.paddingTop,
            // 保留列表末尾一整行空白；行步进已包含最后一行后的间距。
            paddingBottom: itemSize.height,
            itemLocalX: 0,
            bufferCount: 2,
            initItemNode: row => {
                for (const levelNode of row.children) {
                    /** 事件只绑定一次，点击时读取节点当前关卡编号 */
                    const view: LevelView = {
                        mapId: 0,
                        label: levelNode.getChildByName('txt').getComponent(Label),
                        grid: levelNode.getChildByName('grid').getComponent(Sprite),
                        lock: levelNode.getChildByName('lock'),
                        selected: levelNode.getChildByName('scele'),
                    };
                    this._levelViews.set(levelNode, view);
                    this.bindClickEvent(levelNode, () => {
                        if (view.mapId > 0 && !view.lock.active) {
                            this.selectLevel(view.mapId);
                            app.audioMgr.playClickClip();
                        }
                    }, false);
                }
            },
            renderItem: (row, mapIds) => {
                for (let column = 0; column < columnCount; column++) {
                    /** 本列关卡节点 */
                    const levelNode = row.children[column];
                    /** 当前节点的固定组件 */
                    const view = this._levelViews.get(levelNode);
                    /** 最后一行允许存在空格 */
                    const mapId = mapIds[column];
                    levelNode.active = mapId !== undefined;
                    view.mapId = mapId === undefined ? 0 : mapId;
                    view.selected.active = mapId === this._selectedMapId;
                    if (mapId !== undefined) {
                        /** 当前关卡配置 */
                        const mapData = mapDataTable[String(mapId)];
                        view.label.string = String(mapData.smallLevel);
                        view.lock.active = mapId > app.userModel.getMapHighestUnlockedLevel(mapData.mapKey);
                        view.grid.color = NORMAL_LEVEL_GRID_COLOR;
                    }
                }
            },
        });
        this.selectLevel(unlockedMapIdList[unlockedMapIdList.length - 1]);
        /** 地图编号按行分组，数据量不影响节点池容量 */
        const rows: number[][] = [];
        for (let index = 0; index < mapIdList.length; index += columnCount) {
            rows.push(mapIdList.slice(index, index + columnCount));
        }
        this._levelList.setDataList(rows);
        /** 默认选中关卡所在的虚拟行 */
        const selectedRow = Math.floor(mapIdList.indexOf(this._selectedMapId) / columnCount);
        this.scrollSelectedLevelToCenter(contentNode, layout.paddingTop + selectedRow * stepHeight + itemSize.height / 2);
    }

    /** 将默认选中关卡滚动至可视区域中心 */
    private scrollSelectedLevelToCenter(contentNode: Node, selectedLevelTopOffset: number) {
        /** 关卡滚动列表节点 */
        const levelListNode = this.views['sceleLevel'].getChildByName('levelList');
        /** 关卡滚动组件 */
        const levelScrollView = levelListNode.getComponent(ScrollView);
        /** 列表内容尺寸组件 */
        const contentTransform = contentNode.getComponent(UITransform);
        /** 滚动可视区域尺寸组件 */
        const viewTransform = levelScrollView.view.getComponent(UITransform);
        /** 选中关卡居中时的目标滚动距离 */
        const targetScrollOffset = selectedLevelTopOffset - viewTransform.height / 2;
        /** 列表允许的最大滚动距离 */
        const maxScrollOffset = Math.max(0, contentTransform.height - viewTransform.height);
        /** 收敛至列表边界后的滚动距离 */
        const scrollOffset = Math.max(0, Math.min(targetScrollOffset, maxScrollOffset));

        levelScrollView.scrollToOffset(new Vec2(0, scrollOffset), 0);
        this._levelList.refreshVisibleItems();
    }

    /** 选择指定关卡 */
    private selectLevel(mapId: number) {
        /** 仅跨模式切关时切换图层，初始化在虚拟行创建后统一应用。 */
        const changed = (this._selectedMapId === 1) !== (mapId === 1);
        this._selectedMapId = mapId;
        if (changed && this._loadoutPanel) this.showCity(mapId === 1);
        for (const view of this._levelViews.values()) view.selected.active = view.mapId === mapId;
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
        if (app.userModel.trainingWriteBlocked) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '账号待核对，请重启');
            return;
        }
        if (!this.consumeOpenActionClick('change')) {
            return;
        }
        if (app.userModel.highestClearedMapId < LobbyPage.unlock.hero) {
            /** 与大厅角色入口使用同一通关条件。 */
            const map = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData')[String(LobbyPage.unlock.hero)];
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, `需要通关${map.bigLevel}-${map.smallLevel}解锁`);
            return;
        }
        app.uiMgr.showWindow(AppEventType.GAME_HERO_WINDOW);
    }

    /** 加载当前使用英雄头像 */
    private async updateHeroHeadIcon() {
        await app.heroRuntimeData.ensureInitialized();
        if (!isValid(this.node, true) || this.isClosing) return;
        /** 当前使用英雄编号 */
        const currentHeroId = app.userModel.useHeroId;
        /** 当前使用英雄运行时数据 */
        const heroRuntime = app.heroRuntimeData.getHeroRuntime(currentHeroId);
        this.soldierName.string = heroRuntime.name;
        /** 两种关卡使用相同的出战角色模型，武器仍按模式显示。 */
        this.soldier.spriteFrame = this.cityFrames.get(currentHeroId === 1 ? 'airborne' : 'marine');
        if (this._selectedMapId === 1) {
            this.soldierClass.string = currentHeroId === 1 ? '空降兵' : '海军陆战队';
        } else {
            /** 旧关展示当前武器槽原物品，与城市配装分离。 */
            const equipment = app.userModel.equipment;
            const weapon = equipment.getSlotInstances(currentHeroId)[3];
            this.soldierClass.string = weapon === null ? '未装备武器' : equipment.getRow(weapon.itemId).name;
        }
        /** 切换角色后按当前所选关卡重新判断战力颜色。 */
        const recommendedPower = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData')[String(this._selectedMapId)].recommendedPower;
        this.views['combat'].getChildByName('num').getComponent(Label).color = app.heroDataSystem.getHeroPower(currentHeroId).totalPower >= recommendedPower
            ? new Color(255, 204, 0, 255) : new Color(255, 0, 0, 255);
    }

    /**启动游戏*/
    public async startGame() {
        if (app.userModel.trainingWriteBlocked) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '账号待核对，请重启');
            return;
        }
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
            const missing = this._selectedMapId === 1 ? '未装备武器，仅缺少装备加成，首关配装仍生效' : '当前角色未装备武器';
            const confirmData: TipsPopUpWindowData = {
                title: '提示',
                content: isPowerInsufficient
                    ? `${hasNoWeapon ? missing + '。' : ''}当前<color=#FF0000>战力低于关卡推荐值</color> 是否确定进入？`
                    : `${missing}，是否仍要进入游戏？`,
                confirmType: TipsPopUpConfirmType.NORMAL,
                showPowerTips: isPowerInsufficient,
                cityWarning: this._selectedMapId === 1 ? { frames: this.cityFrames, missingWeapon: hasNoWeapon } : undefined,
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
        if (app.userModel.trainingWriteBlocked) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '账号待核对，请重启');
            return;
        }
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
                    if (app.userModel.trainingWriteBlocked) {
                        app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '账号待核对，请重启');
                        return;
                    }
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
        if (app.userModel.trainingWriteBlocked) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '账号待核对，请重启');
            return;
        }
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
        if (app.userModel.trainingWriteBlocked) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '账号待核对，请重启');
            return;
        }
        if (!app.combatData.isBattleFlowActive) {
            // 备战期间若同步了另一份普通档，不扣体力、不覆盖新档。
            if (app.battleSaveSystem.hasPendingResume || app.battleSaveSystem.getSaveText(BattleMode.NORMAL) !== '') {
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '存档已变化，请返回大厅重新选择');
                return;
            }
            /** 校验失败时留在备战，不扣体力、不关闭大厅。 */
            let cityTraining: import('../../model/trainingModel').CityTraining | null = null;
            if (this._selectedMapId === 1) {
                try {
                    cityTraining = app.battleSaveSystem.newCityTraining;
                } catch (error) {
                    console.warn('[训练] 无法开始城市战斗', error);
                    app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '训练记录无法核对，未扣体力');
                    return;
                }
            }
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
            app.notification.emit(AppEventType.GAME_BATTLE_WINDOW, cityTraining ? { cityTraining } : undefined);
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
