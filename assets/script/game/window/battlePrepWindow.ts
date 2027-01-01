import { _decorator, Color, instantiate, Label, Layout, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { isValid, view } from 'cc';
import { LobbyPage } from './lobbyPage';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { BattleMode } from '../../model/combatData';
import { TipsPopUpConfirmType, TipsPopUpWindowData } from './tipsPopUpWindow';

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
    /** 进入关卡消耗的体力 */
    physical: number;
}

@ccclass('battlePrepWindow')
export class BattlePrepWindow extends BaseWindow {
    /** 按钮防重复点击时间戳 */
    private _buttonClickTimeMap: { [buttonKey: string]: number } = Object.create(null);

    /** 按钮防重复点击间隔毫秒 */
    private readonly _repeatClickIntervalMs: number = 300;

    /** 当前选中的地图编号 */
    private readonly _selectedMapId = 1;

    /** 掉落品级节点按需扩容，切换关卡时复用。 */
    private readonly _dropGradeNodes: Node[] = [];
    /** 已经提交开战，不重复扣费。 */
    private entering = false;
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
        this.views.through.active = false;
        this.bindClickEvent(this.views['change'], this.onClickChange);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.updateHeroHeadIcon, this);
        this.views.sceleLevel.getChildByName('levelList').active = false;
        this.views.map.active = this.views.role.active = false;
        this.createLoadout();
        this.views.change.setPosition(192, 36);
        this.views.sceleLevel.getChildByName('drop').setPosition(0, 22);
        this.selectLevel(1);
        this.updateHeroHeadIcon();
    }

    /** 首关图帧由大厅缓存复用，等待齐备后才播放窗口入场。 */
    private readonly cityFrames = new Map<string, SpriteFrame>();
    private async prepareWindow() {
        /** 使用独立切图，避免把文字或交互烘进背景。 */
        const keys = ['city', 'vignette', 'title', 'panel', 'btn_dark', 'btn_gold',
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

    /** 展示城市配装与首关掉落。 */
    private createLoadout() {
        /** 背景始终在掉落列表和操作按钮下方。 */
        const root = this.box(this.node, 'cityPrep', 0, 0, 750, 1334);
        root.setSiblingIndex(0);
        this.views.bg.active = this.views.bg_1.active = this.views.sceleLevel.getChildByName('bg').active = false;
        /** 城市图长边铺满，长屏只裁两侧。 */
        const size = view.getVisibleSize();
        const scale = Math.max(size.width / 941, size.height / 1672);
        this.image(root, 'city', 0, 0, 941 * scale, 1672 * scale);
        this.image(root, 'vignette', 0, 0, size.width, size.height);
        this.image(root, 'title', 0, 565, 462, 110);
        this.caption(root, 0, 565, 42, '城市路口', '#FFDA63');
        this.image(root, 'bar', 0, -6, 400, 72);
        this.createDeployment(root);
        this.createActions();
        /** 配装按账号保存，不授予装备。 */
        const panel = this.image(root, 'panel', 0, 339, 636, 338).node;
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
                if (this._selectedMapId !== 1 || this.entering || app.combatData.isBattleFlowActive) return;
                if (!app.userModel.selectCityLoadout(id)) {
                    /** 试用不改变账号配装权限，沿用现有选择即可出战。 */
                    const trial = app.developmentAccess && !app.userModel.trainingWriteBlocked
                        && !app.heroDataSystem.isHeroUnlocked(app.userModel.useHeroId);
                    app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW,
                        trial ? '试用角色沿用当前配装，可直接出战' : '配装未保存，请检查账号状态');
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
        /** 更换角色复用原有按钮事件。 */
        const swap = this.image(change, 'btn_dark', 0, 0, 146, 74).node;
        this.caption(swap, 0, 0, 28, '更换');
    }

    /** 底部仅保留出战和返回操作。 */
    private createActions() {
        /** 仅切换显示层，原有战力与体力数值继续由业务更新。 */
        const ready = this.views.btnReady;
        const back = this.views.btnBack;
        const price = this.views.physicalCost;
        for (const action of [ready, back]) action.getChildByName('btn').active = false;
        price.getChildByName('costIcon').active = this.views.combat.getChildByName('bg').active = false;
        /** 金色出战按钮。 */
        const start = this.image(ready, 'btn_gold', 0, 0, 281, 100).node;
        this.caption(start, 0, 0, 35, '开始战斗', '#182332').enableOutline = false;
        /** 体力与推荐值在街道明暗变化处保持对比。 */
        const power = this.image(this.views.combat, 'bar', 0, 0, 326, 58).node;
        power.setSiblingIndex(0);
        this.image(back, 'back', 0, 0, 74, 74);
        this.image(price, 'energy', -51, 0, 53, 53);
    }

    /** 只展示首关配置，忽略旧选关回调。 */
    private selectLevel(mapId: number) {
        if (mapId !== 1) return;
        /** 城市路口配置。 */
        const mapData = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData')['1'];
        /** 本关推荐战力文本，达标为金色，不足为红色。 */
        const combatLabel = this.views['combat'].getChildByName('num').getComponent(Label);
        combatLabel.string = String(mapData.recommendedPower);
        combatLabel.color = app.heroDataSystem.getHeroPower(app.userModel.useHeroId).totalPower >= mapData.recommendedPower
            ? new Color(255, 204, 0, 255) : new Color(255, 0, 0, 255);
        this.updatePhysicalCost();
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
        if (LobbyPage.isLocked(LobbyPage.unlock.hero)) {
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
        this.soldier.spriteFrame = this.cityFrames.get(currentHeroId === 1 ? 'airborne' : 'marine');
        this.soldierClass.string = currentHeroId === 1 ? '空降兵' : '海军陆战队';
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
        if (this.entering || this.isClosing || this._selectedMapId !== 1 || app.combatData.mapId !== 1
            || app.combatData.battleMode !== BattleMode.NORMAL || app.combatData.isSweep || app.combatData.isBattleFlowActive) return;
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
            const missing = '未装备武器，缺少武器属性加成';
            /** 取消或首次确认后作废本次入场请求。 */
            let finished = false;
            const confirmData: TipsPopUpWindowData = {
                title: '提示',
                content: isPowerInsufficient
                    ? `${hasNoWeapon ? missing + '。' : ''}当前<color=#FF0000>战力低于关卡推荐值</color> 是否确定进入？`
                    : `${missing}，是否仍要进入游戏？`,
                confirmType: TipsPopUpConfirmType.NORMAL,
                showPowerTips: isPowerInsufficient,
                cityWarning: { frames: this.cityFrames, missingWeapon: hasNoWeapon },
                onConfirm: () => {
                    if (finished) return;
                    finished = true;
                    this.enterSelectedBattle();
                },
                onCancel: () => { finished = true; },
            };
            await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, confirmData);
            return;
        }
        this.enterSelectedBattle();
    }

    /** 延迟确认也要重新检查场次和存档，只有城市新局可以扣体力。 */
    private enterSelectedBattle() {
        if (this.entering || this.isClosing || !isValid(this.node, true) || this._selectedMapId !== 1
            || app.combatData.mapId !== 1 || app.combatData.battleMode !== BattleMode.NORMAL
            || app.combatData.isSweep || app.combatData.isBattleFlowActive) return;
        if (app.userModel.trainingWriteBlocked) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '账号待核对，请重启');
            return;
        }
        if (app.battleSaveSystem.hasPendingResume || !app.battleSaveSystem.canStartCityBattle()) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '存档已变化，请返回大厅重新选择');
            return;
        }
        this.entering = true;
        if (!app.battleSaveSystem.requestCityEntry()) {
            this.entering = false;
            return;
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
