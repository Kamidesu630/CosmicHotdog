import { _decorator, Animation, instantiate, isValid, Label, Node, Prefab, Sprite, SpriteFrame, Tween, tween } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { HeroRuntime } from '../../cfg/heroRuntimeData';
import { HERO_MAX_STAR } from '../../cfg/heroStarGrowthData';

const { ccclass } = _decorator;

/** 角色与装备界面的初始化参数及逐级返回记录 */
export interface HeroEquipWindowData {
    /** 初始浏览角色，不传时采用出战角色 */
    heroId?: number;
    /** 上一级界面的参数，两种界面交替进入 */
    previous?: HeroEquipWindowData;
}

/** 姜世梅被动技能编号 */
const HERO_1_PASSIVE_SKILL_ID = 103;

/** 霍燃燃被动技能编号 */
const HERO_2_PASSIVE_SKILL_ID = 106;

/** 技能图标固定资源分包 */
const SKILL_ICON_BUNDLE_NAME = 'common';

/** 技能图标固定目录 */
const SKILL_ICON_DIRECTORY = 'icon/';

/** 技能说明展开动画名称 */
const SKILL_TIPS_IN_ANIMATION_NAME = 'descTipsIn';

/** 技能说明收起动画名称 */
const SKILL_TIPS_OUT_ANIMATION_NAME = 'descTipsOut';

/** 技能索引配置 */
interface SkillIndexRow {
    /** 技能拆分表名称 */
    table: string;
}

/** 技能拆分表配置 */
interface SkillDataRow {
    /** 技能业务编号 */
    skillId: number;
    /** 配置行等级 */
    level: number;
    /** 技能名称 */
    name: string;
    /** 图标资源名 */
    iconPath: string;
    /** 技能说明文本 */
    desc: string;
}

/** 技能说明展示节点集合 */
interface SkillTipsView {
    /** 技能按钮节点 */
    skillNode: Node;
    /** 技能说明节点 */
    tipsNode: Node;
    /** 技能说明文本 */
    tipsLabel: Label;
    /** 技能说明动画组件 */
    tipsAnimation: Animation;
}

@ccclass('heroWindow')
export class HeroWindow extends BaseWindow {
    /** 上一级装备界面的返回参数，空值表示返回原入口 */
    private _previousWindowData: HeroEquipWindowData = null;
    /** 是否正在切换或关闭界面，防止重复点击 */
    private _isSwitchingWindow = false;
    /** 固定五颗星的点亮节点 */
    private _starImages: Node[] = [];
    /** 碎片进度条 */
    private _fragmentBar: Sprite;
    /** 碎片数量文本 */
    private _fragmentNum: Label;
    /** 碎片名称文本 */
    private _fragmentName: Label;
    /** 碎片图标组件 */
    private _fragmentSprite: Sprite;
    /** 可进阶按钮 */
    private _advanceButton: Node;
    /** 禁用进阶按钮 */
    private _advanceDisable: Node;
    /** 角色大立绘挂载点 */
    private _mainHeroNode: Node = null;

    /** 角色战斗预制体挂载点 */
    private _heroSpineNode: Node = null;

    /** 角色名称文本 */
    private _heroNameLabel: Label = null;

    /** 角色头像列表容器 */
    private _heroHeadContentNode: Node = null;

    /** 生命值预览进度条 */
    private _healthBarSprite: Sprite = null;

    /** 生命值预览数值文本 */
    private _healthValueLabel: Label = null;

    /** 攻击力预览进度条 */
    private _attackBarSprite: Sprite = null;

    /** 攻击力预览数值文本 */
    private _attackValueLabel: Label = null;

    /** 角色说明文本 */
    private _descLabel: Label = null;

    /** 出战按钮根节点 */
    private _actionButtonNode: Node = null;

    /** 可出战按钮节点 */
    private _normalButtonNode: Node = null;

    /** 可出战按钮文本 */
    private _normalButtonLabel: Label = null;

    /** 当前出战状态节点 */
    private _disableButtonNode: Node = null;

    /** 头像项预制体 */
    private _heroHeadPrefab: Prefab = null;

    /** 被动技能展示节点 */
    private _passiveSkillNode: Node = null;

    /** 常规技能展示节点列表 */
    private _normalSkillNodeList: Node[] = [];

    /** 技能说明展示节点列表 */
    private _skillTipsViewList: SkillTipsView[] = [];

    /** 技能说明关闭点击区域 */
    private _descTouchNode: Node = null;

    /** 当前展开的技能说明 */
    private _openedSkillTipsView: SkillTipsView = null;

    /** 技能说明点击请求序号 */
    private _skillTipsRequestVersion: number = 0;

    /** 技能说明是否正在收起 */
    private _isSkillTipsClosing: boolean = false;

    /** 英雄头像项索引 */
    private _heroHeadNodeMap: Map<number, Node> = new Map();

    /** 当前浏览的英雄编号 */
    private _selectedHeroId: number = 0;

    /** 头像资源刷新序号 */
    private _heroHeadRefreshVersion: number = 0;

    /** 详情资源刷新序号 */
    private _detailRefreshVersion: number = 0;

    /** 生命值进度条满值 */
    private readonly _healthBarMaxValue: number = 1000;

    /** 攻击力进度条满值 */
    private readonly _attackBarMaxValue: number = 100;

    /** 属性进度条过渡时长秒 */
    private readonly _attributeBarAnimationDuration: number = 0.25;

    constructor() {
        super();
        this.views['close'] = null;
        this.views['equip'] = null;
        this.views['equipButton'] = null;
        this.views['mainHero'] = null;
        this.views['heroSpine'] = null;
        this.views['name'] = null;
        this.views['heroHead'] = null;
        this.views['heal'] = null;
        this.views['attack'] = null;
        this.views['desc'] = null;
        this.views['skill_1'] = null;
        this.views['skill_2'] = null;
        this.views['skill_3'] = null;
        this.views['appearance'] = null;
        this.views['descTouch'] = null;
        this.views['upgrading'] = null;
        this.views['starLayout'] = null;
    }

    public initUI(data?: HeroEquipWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 缓存固定界面节点 */
    private cacheNode() {
        this._mainHeroNode = this.views['mainHero'];
        this._heroSpineNode = this.views['heroSpine'];
        this._heroNameLabel = this.views['name'].getChildByName('txt').getComponent(Label);
        this._heroHeadContentNode = this.views['heroHead'];
        this._healthBarSprite = this.views['heal'].getChildByName('bar').getComponent(Sprite);
        this._healthValueLabel = this.views['heal'].getChildByName('barNum').getComponent(Label);
        this._attackBarSprite = this.views['attack'].getChildByName('bar').getComponent(Sprite);
        this._attackValueLabel = this.views['attack'].getChildByName('barNum').getComponent(Label);
        this._descLabel = this.views['desc'].getComponent(Label);
        this._passiveSkillNode = this.views['skill_1'];
        this._normalSkillNodeList = [this.views['skill_2'], this.views['skill_3']];
        this._skillTipsViewList = [
            this.createSkillTipsView(this._passiveSkillNode),
            this.createSkillTipsView(this._normalSkillNodeList[0]),
            this.createSkillTipsView(this._normalSkillNodeList[1]),
        ];
        this._descTouchNode = this.views['descTouch'];
        this._descTouchNode.active = false;
        this._actionButtonNode = this.views['appearance'];
        this._normalButtonNode = this._actionButtonNode.getChildByName('normal');
        this._normalButtonLabel = this._normalButtonNode.getChildByName('img').getChildByName('txt').getComponent(Label);
        this._disableButtonNode = this._actionButtonNode.getChildByName('disable');
    }

    /** 绑定窗口交互与数据事件 */
    private addListener(data?: HeroEquipWindowData) {
        this._previousWindowData = data !== undefined && data.previous !== undefined ? data.previous : null;
        this.views['equip'].active = false;
        this.bindClickEvent(this.views['equipButton'], this.onClickEquip);
        this.cacheNode();
        /** 星级布局及模板 */
        const starLayout = this.views['starLayout'];
        /** 星星模板 */
        const starTemplate = starLayout.getChildByName('star_1');
        for (let index = 0; index < HERO_MAX_STAR; index++) {
            /** 当前星星节点 */
            const star = index === 0 ? starTemplate : instantiate(starTemplate);
            if (index > 0) starLayout.addChild(star);
            this._starImages.push(star.getChildByName('img_2'));
        }
        /** 进阶碎片展示区 */
        const fragment = this.views['upgrading'].getChildByName('hero');
        this._fragmentBar = fragment.getChildByName('bar').getComponent(Sprite);
        this._fragmentNum = fragment.getChildByName('num').getComponent(Label);
        this._fragmentName = fragment.getChildByName('name').getComponent(Label);
        this._fragmentSprite = fragment.getChildByName('fragment').getComponent(Sprite);
        /** 进阶按钮容器 */
        const advanceButtons = this.views['upgrading'].getChildByName('btn');
        this._advanceButton = advanceButtons.getChildByName('confirm');
        this._advanceDisable = advanceButtons.getChildByName('disable');
        this.bindClickEvent(this._advanceButton, this.onClickAdvanceHero);
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.onClickClose,true,'close');
        this.bindClickEvent(this._normalButtonNode, this.onClickUseHero,true);
        for (let i = 0; i < this._skillTipsViewList.length; i++) {
            /** 当前技能说明展示节点 */
            const skillTipsView = this._skillTipsViewList[i];
            this.bindClickEvent(skillTipsView.skillNode, () => {
                this.onClickSkillTips(skillTipsView);
            });
        }
        this.bindClickEvent(this._descTouchNode, this.onClickDescTouch);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refreshHeroProfileState, this);
        app.notification.on(AppEventType.UPDATE_TASK_PROGRESS_EVENT, this.refreshHeroProfileState, this);
        this.initializeHeroWindow(data).catch((error) => console.error('[HeroWindow] 界面初始化失败', error));
    }

    /** 初始化头像列表与当前英雄详情 */
    private async initializeHeroWindow(data?: HeroEquipWindowData) {
        /** 本次头像资源刷新序号 */
        const refreshVersion = ++this._heroHeadRefreshVersion;
        await app.heroRuntimeData.ensureInitialized();
        await app.skillRuntimeData.ensureInitialized();

        /** 头像项预制体 */
        const heroHeadPrefab = await app.loadResMgr.loadAsset<Prefab>('prefab/heroHead', Prefab, 'common');
        if (!this.isHeroHeadRefreshValid(refreshVersion)) {
            return;
        }

        this._heroHeadPrefab = heroHeadPrefab;
        /** 当前出战英雄编号 */
        const currentHeroId = data !== undefined && data.heroId !== undefined ? data.heroId : app.userModel.useHeroId;
        this._selectedHeroId = currentHeroId;
        await Promise.all([
            this.buildHeroHeadList(refreshVersion),
            this.selectHero(currentHeroId),
        ]);
        if (!this.isHeroHeadRefreshValid(refreshVersion)) {
            return;
        }
        this.prewarmOtherHeroPreviewAssets(currentHeroId);
    }

    /** 后台预热非当前角色的详情预览资源 */
    private async prewarmOtherHeroPreviewAssets(currentHeroId: number) {
        /** 预热资源任务列表 */
        const preloadTaskList: Promise<unknown>[] = [];
        /** 全部英雄运行时列表 */
        const heroRuntimeList = Array.from(app.heroRuntimeData.heroRuntimeMap.values());
        for (let i = 0; i < heroRuntimeList.length; i++) {
            /** 当前英雄运行时数据 */
            const heroRuntime = heroRuntimeList[i];
            if (heroRuntime.heroId === currentHeroId) {
                continue;
            }

            preloadTaskList.push(app.loadResMgr.loadAsset<Prefab>(
                heroRuntime.bigSpinePath,
                Prefab,
                heroRuntime.bundle,
            ));
            preloadTaskList.push(app.loadResMgr.loadAsset<Prefab>(
                heroRuntime.battlePreviewPath,
                Prefab,
                heroRuntime.bundle,
            ));

            for (let skillIndex = 0; skillIndex < heroRuntime.useSkillList.length; skillIndex++) {
                /** 当前技能编号 */
                const skillId = heroRuntime.useSkillList[skillIndex];
                /** 当前技能配置 */
                const skillData = this.getSkillData(skillId);
                preloadTaskList.push(app.loadResMgr.loadAsset<SpriteFrame>(
                    `${SKILL_ICON_DIRECTORY}${skillData.iconPath}/spriteFrame`,
                    SpriteFrame,
                    SKILL_ICON_BUNDLE_NAME,
                ));
            }
        }
        await Promise.all(preloadTaskList);
    }

    /** 创建所有英雄头像项 */
    private async buildHeroHeadList(refreshVersion: number) {
        this._heroHeadContentNode.destroyAllChildren();
        this._heroHeadNodeMap.clear();

        /** 全部英雄运行时列表 */
        const heroRuntimeList = Array.from(app.heroRuntimeData.heroRuntimeMap.values());
        heroRuntimeList.sort((left, right) => left.heroId - right.heroId);

        /** 头像加载任务列表 */
        const loadTaskList: Promise<void>[] = [];
        for (let i = 0; i < heroRuntimeList.length; i++) {
            /** 当前英雄运行时数据 */
            const heroRuntime = heroRuntimeList[i];
            /** 当前英雄头像项 */
            const heroHeadNode = instantiate(this._heroHeadPrefab);
            this._heroHeadContentNode.addChild(heroHeadNode);
            this._heroHeadNodeMap.set(heroRuntime.heroId, heroHeadNode);
            this.bindClickEvent(heroHeadNode, () => {
                if (this._selectedHeroId !== heroRuntime.heroId) {
                    this.selectHero(heroRuntime.heroId).catch(error => console.error('[HeroWindow] 切换角色失败', error));
                }
            });
            loadTaskList.push(this.loadHeroHeadSprite(heroHeadNode, heroRuntime, refreshVersion));
        }

        await Promise.all(loadTaskList);
        if (!this.isHeroHeadRefreshValid(refreshVersion)) {
            return;
        }
        this.refreshHeroProfileState();
    }

    /** 加载单个头像项的角色头像 */
    private async loadHeroHeadSprite(heroHeadNode: Node, heroRuntime: HeroRuntime, refreshVersion: number) {
        /** 角色头像资源 */
        const heroHeadSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `${heroRuntime.headPath}/spriteFrame`,
            SpriteFrame,
            heroRuntime.bundle,
        );
        if (!this.isHeroHeadRefreshValid(refreshVersion) || !isValid(heroHeadNode, true)) {
            return;
        }
        heroHeadNode.getChildByName('head').getComponent(Sprite).spriteFrame = heroHeadSpriteFrame;
    }

    /** 选择英雄并刷新详情 */
    private async selectHero(heroId: number) {
        /** 当前英雄运行时数据 */
        const heroRuntime = app.heroRuntimeData.getHeroRuntime(heroId);
        /** 本次详情资源刷新序号 */
        const refreshVersion = ++this._detailRefreshVersion;
        this._selectedHeroId = heroRuntime.heroId;
        this.refreshHeroProfileState();

        await Promise.all([
            this.refreshHeroPrefab(this._mainHeroNode, heroRuntime.bigSpinePath, heroRuntime.bundle, refreshVersion),
            this.refreshHeroPrefab(this._heroSpineNode, heroRuntime.battlePreviewPath, heroRuntime.bundle, refreshVersion),
            this.refreshSkillList(heroRuntime, refreshVersion),
            this.refreshFragmentIcon(heroRuntime, refreshVersion),
        ]);
    }

    /** 刷新角色基础信息 */
    private refreshHeroBasicInfo(heroRuntime: HeroRuntime) {
        /** 当前角色基础属性与现有局外养成后的最终属性 */
        const attributes = app.heroDataSystem.getHeroPreviewAttributes(heroRuntime.heroId);
        /** 生命值预览比例 */
        const healthRate = Math.max(0, Math.min(1, attributes.health / this._healthBarMaxValue));
        /** 攻击力预览比例 */
        const attackRate = Math.max(0, Math.min(1, attributes.attack / this._attackBarMaxValue));
        this._heroNameLabel.string = heroRuntime.name;
        this.playAttributeBarAnimation(this._healthBarSprite, healthRate);
        this._healthValueLabel.string = `${attributes.health}`;
        this.playAttributeBarAnimation(this._attackBarSprite, attackRate);
        this._attackValueLabel.string = `${attributes.attack}`;
        this._descLabel.string = heroRuntime.desc;
    }

    /** 播放属性进度条过渡动画 */
    private playAttributeBarAnimation(barSprite: Sprite, targetRate: number) {
        Tween.stopAllByTarget(barSprite);
        tween(barSprite)
            .to(this._attributeBarAnimationDuration, { fillRange: targetRate }, { easing: 'quadOut' })
            .start();
    }

    /** 刷新角色预制体 */
    private async refreshHeroPrefab(parentNode: Node, prefabPath: string, bundleName: string, refreshVersion: number) {
        /** 角色预制体资源 */
        const heroPrefab = await app.loadResMgr.loadAsset<Prefab>(prefabPath, Prefab, bundleName);
        if (!this.isDetailRefreshValid(refreshVersion)) {
            return;
        }
        parentNode.destroyAllChildren();
        parentNode.addChild(instantiate(heroPrefab));
    }

    /** 刷新技能预览列表 */
    private async refreshSkillList(heroRuntime: HeroRuntime, refreshVersion: number) {
        this.hideAllSkillTipsImmediately();
        /** 本次刷新共用角色进阶技能等级，避免各技能重复计算 */
        const skillLevels = app.heroDataSystem.getHeroSkillLevels(heroRuntime.heroId);
        /** 英雄被动技能编号 */
        let passiveSkillId = 0;
        /** 常规技能编号列表 */
        const normalSkillIdList: number[] = [];
        for (let i = 0; i < heroRuntime.useSkillList.length; i++) {
            /** 当前技能编号 */
            const skillId = heroRuntime.useSkillList[i];
            if (this.isHeroPassiveSkill(skillId)) {
                passiveSkillId = skillId;
                continue;
            }
            normalSkillIdList.push(skillId);
        }
        if (passiveSkillId === 0) {
            throw new Error(`[HeroWindow] 英雄缺少固定被动技能: heroId=${heroRuntime.heroId}`);
        }
        if (normalSkillIdList.length > this._normalSkillNodeList.length) {
            throw new Error(`[HeroWindow] 英雄常规技能数量超过固定技能槽: heroId=${heroRuntime.heroId}, skillCount=${normalSkillIdList.length}`);
        }

        /** 技能图标加载任务列表 */
        const loadTaskList: Promise<void>[] = [];
        /** 被动技能配置 */
        const passiveSkillData = this.getSkillData(passiveSkillId, skillLevels.get(passiveSkillId));
        this._passiveSkillNode.active = true;
        this._passiveSkillNode.getChildByName('txt').getComponent(Label).string = passiveSkillData.name;
        this._skillTipsViewList[0].tipsLabel.string = passiveSkillData.desc;
        loadTaskList.push(this.loadSkillIcon(this._passiveSkillNode, passiveSkillData, refreshVersion));

        for (let i = 0; i < this._normalSkillNodeList.length; i++) {
            /** 当前常规技能展示节点 */
            const skillNode = this._normalSkillNodeList[i];
            /** 当前常规技能编号 */
            const skillId = normalSkillIdList[i];
            if (skillId === undefined) {
                skillNode.active = false;
                continue;
            }
            /** 当前技能配置 */
            const skillData = this.getSkillData(skillId, skillLevels.get(skillId));
            skillNode.active = true;
            skillNode.getChildByName('txt').getComponent(Label).string = skillData.name;
            this._skillTipsViewList[i + 1].tipsLabel.string = skillData.desc;
            loadTaskList.push(this.loadSkillIcon(skillNode, skillData, refreshVersion));
        }
        await Promise.all(loadTaskList);
    }

    /** 按技能编号读取拆分表配置 */
    private getSkillData(skillId: number, skillLevel: number = 1) {
        /** 技能索引表 */
        const skillIndexTable = app.dataConfig.getTable<Record<string, SkillIndexRow>>('skillData');
        /** 技能索引 */
        const skillIndex = skillIndexTable[String(skillId)];
        /** 技能拆分表 */
        const skillTable = app.dataConfig.getTable<Record<string, SkillDataRow>>(skillIndex.table);
        /** 按角色已取得的等级及行内技能编号定位 */
        let skillData: SkillDataRow = null;
        for (const rowKey of Object.keys(skillTable)) {
            /** 当前技能配置行 */
            const row = skillTable[rowKey];
            if (row.skillId === skillId && row.level === skillLevel) {
                if (skillData !== null) {
                    throw new Error(`[HeroWindow] 技能等级配置重复: table=${skillIndex.table}, skillId=${skillId}, level=${skillLevel}`);
                }
                skillData = row;
            }
        }
        if (skillData === null) {
            throw new Error(`[HeroWindow] 技能等级配置不存在: table=${skillIndex.table}, skillId=${skillId}, level=${skillLevel}`);
        }
        return skillData;
    }

    /** 判断技能是否为当前英雄被动技能 */
    private isHeroPassiveSkill(skillId: number) {
        return skillId === HERO_1_PASSIVE_SKILL_ID || skillId === HERO_2_PASSIVE_SKILL_ID;
    }

    /** 创建单个技能说明展示节点集合 */
    private createSkillTipsView(skillNode: Node) {
        /** 技能说明节点 */
        const tipsNode = skillNode.getChildByName('tips');
        /** 技能说明背景节点 */
        const tipsBackgroundNode = tipsNode.getChildByName('bg');
        return {
            skillNode: skillNode,
            tipsNode: tipsNode,
            tipsLabel: tipsBackgroundNode.getChildByName('txt').getComponent(Label),
            tipsAnimation: tipsNode.getComponent(Animation),
        };
    }

    /** 点击技能说明按钮 */
    private onClickSkillTips(skillTipsView: SkillTipsView) {
        this.switchSkillTips(skillTipsView);
    }

    /** 点击说明关闭区域 */
    private onClickDescTouch() {
        this._skillTipsRequestVersion++;
        this.closeOpenedSkillTips();
    }

    /** 切换当前展开的技能说明 */
    private async switchSkillTips(skillTipsView: SkillTipsView) {
        if (this._isSkillTipsClosing) {
            return;
        }
        /** 本次技能说明点击请求序号 */
        const requestVersion = ++this._skillTipsRequestVersion;
        if (this._openedSkillTipsView === skillTipsView) {
            await this.closeOpenedSkillTips();
            return;
        }
        await this.closeOpenedSkillTips();
        if (requestVersion !== this._skillTipsRequestVersion) {
            return;
        }
        skillTipsView.tipsNode.active = true;
        skillTipsView.tipsAnimation.play(SKILL_TIPS_IN_ANIMATION_NAME);
        this._openedSkillTipsView = skillTipsView;
        this._descTouchNode.active = true;
    }

    /** 收起当前展开的技能说明 */
    private async closeOpenedSkillTips() {
        /** 当前展开的技能说明 */
        const openedSkillTipsView = this._openedSkillTipsView;
        if (openedSkillTipsView === null) {
            return;
        }
        if (this._isSkillTipsClosing) {
            return;
        }
        this._isSkillTipsClosing = true;
        openedSkillTipsView.tipsAnimation.play(SKILL_TIPS_OUT_ANIMATION_NAME);
        await new Promise<void>((resolve) => {
            openedSkillTipsView.tipsAnimation.once(Animation.EventType.FINISHED, resolve);
        });
        this._isSkillTipsClosing = false;
        openedSkillTipsView.tipsNode.active = false;
        if (this._openedSkillTipsView === openedSkillTipsView) {
            this._openedSkillTipsView = null;
            this._descTouchNode.active = false;
        }
    }

    /** 立即收起全部技能说明 */
    private hideAllSkillTipsImmediately() {
        this._skillTipsRequestVersion++;
        for (let i = 0; i < this._skillTipsViewList.length; i++) {
            this._skillTipsViewList[i].tipsNode.active = false;
        }
        this._openedSkillTipsView = null;
        this._isSkillTipsClosing = false;
        this._descTouchNode.active = false;
    }

    /** 加载单个技能图标 */
    private async loadSkillIcon(skillNode: Node, skillData: SkillDataRow, refreshVersion: number) {
        /** 技能图标资源 */
        const skillIconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `${SKILL_ICON_DIRECTORY}${skillData.iconPath}/spriteFrame`,
            SpriteFrame,
            SKILL_ICON_BUNDLE_NAME,
        );
        if (!this.isDetailRefreshValid(refreshVersion) || !isValid(skillNode, true)) {
            return;
        }
        skillNode.getChildByName('bg').getChildByName('icon').getComponent(Sprite).spriteFrame = skillIconSpriteFrame;
    }

    /** 刷新头像状态与出战按钮状态 */
    private refreshHeroProfileState() {
        for (const [heroId, heroHeadNode] of this._heroHeadNodeMap) {
            heroHeadNode.getChildByName('scele').active = heroId === this._selectedHeroId;
            heroHeadNode.getChildByName('stats').active = heroId === app.userModel.useHeroId;
        }
        /** 当前浏览英雄是否已解锁 */
        const isSelectedHeroUnlocked = app.heroDataSystem.isHeroUnlocked(this._selectedHeroId);
        this.views['equip'].active = isSelectedHeroUnlocked;
        /** 当前浏览英雄是否正在出战 */
        const isSelectedHeroUsing = this._selectedHeroId === app.userModel.useHeroId;
        /** 当前浏览英雄的解锁任务是否可领取 */
        const isHeroUnlockClaimable = !isSelectedHeroUnlocked && app.taskSystem.hasClaimableHeroUnlockReward(this._selectedHeroId);
        this._normalButtonNode.active = !isSelectedHeroUsing;
        this._normalButtonLabel.string = isSelectedHeroUnlocked ? '出战' : isHeroUnlockClaimable ? '解锁' : '未解锁';
        this._disableButtonNode.active = isSelectedHeroUsing;
        this.refreshAdvanceState();
        this.refreshHeroBasicInfo(app.heroRuntimeData.getHeroRuntime(this._selectedHeroId));
    }

    /** 按当前存档刷新星级、进度及进阶按钮 */
    private refreshAdvanceState() {
        /** 当前角色存档 */
        const heroData = app.heroDataSystem.getHeroData(this._selectedHeroId);
        /** 下一星配置，满星时为空 */
        const growth = app.heroDataSystem.getNextHeroStarGrowth(this._selectedHeroId);
        for (let index = 0; index < this._starImages.length; index++) {
            this._starImages[index].active = index < heroData.outGameLevel;
        }
        this._fragmentBar.fillRange = growth === null ? 1 : Math.min(1, heroData.fragmentCount / growth.fragmentCost);
        this._fragmentNum.string = growth === null ? '已满星' : `${heroData.fragmentCount}/${growth.fragmentCost}`;
        this._advanceButton.active = heroData.unlocked && growth !== null && heroData.fragmentCount >= growth.fragmentCost;
        this._advanceDisable.active = !this._advanceButton.active;
        this._advanceDisable.getChildByName('txt').getComponent(Label).string = growth === null ? '已满星' : heroData.unlocked ? '碎片不足' : '未解锁';
    }

    /** 选择角色时加载对应碎片外观，旧请求不覆盖新角色 */
    private async refreshFragmentIcon(hero: HeroRuntime, refreshVersion: number) {
        /** 角色碎片配置 */
        const fragment = app.dataConfig.getTable<Record<string, { name: string; itemPath: string }>>('consumableData')[String(hero.fragmentItemId)];
        this._fragmentName.string = fragment.name;
        this._fragmentSprite.spriteFrame = null;
        /** 对应角色碎片图片 */
        const frame = await app.loadResMgr.loadAsset<SpriteFrame>(`${fragment.itemPath}/spriteFrame`, SpriteFrame, 'common');
        if (!this.isDetailRefreshValid(refreshVersion)) return;
        this._fragmentSprite.spriteFrame = frame;
    }

    /** 执行进阶并打开本次属性变化弹窗 */
    private onClickAdvanceHero() {
        /** 已成功保存的本次进阶结果 */
        const result = app.heroDataSystem.advanceHero(this._selectedHeroId);
        if (result === null) return;
        this.refreshSkillList(app.heroRuntimeData.getHeroRuntime(this._selectedHeroId), this._detailRefreshVersion)
            .catch(error => console.error('[HeroWindow] 进阶后技能说明刷新失败', error));
        app.uiMgr.showWindow(AppEventType.GAME_HERO_ADVANCE_POP_WINDOW, result)
            .catch(error => console.error('[HeroWindow] 进阶成功弹窗打开失败', error));
    }

    /** 点击出战按钮 */
    private onClickUseHero() {
        if (!app.heroDataSystem.isHeroUnlocked(this._selectedHeroId)) {
            if (app.taskSystem.claimHeroUnlockReward(this._selectedHeroId)) {
                return;
            }
            app.uiMgr.showTopWindow(
                AppEventType.GAME_TIPS_WINDOW,
                app.taskSystem.getHeroUnlockRequirement(this._selectedHeroId),
            );
            return;
        }
        app.userModel.useHeroId = this._selectedHeroId;
    }

    /** 判断头像资源刷新是否仍有效 */
    private isHeroHeadRefreshValid(refreshVersion: number) {
        return this._heroHeadRefreshVersion === refreshVersion && isValid(this.node, true);
    }

    /** 判断详情资源刷新是否仍有效 */
    private isDetailRefreshValid(refreshVersion: number) {
        return this._detailRefreshVersion === refreshVersion && isValid(this.node, true);
    }

    /** 打开当前角色的装备，已从装备页进入时退回原层级 */
    private onClickEquip() {
        this.switchToEquipWindow({
            heroId: this._selectedHeroId,
            previous: this._previousWindowData === null
                ? { heroId: this._selectedHeroId, previous: null }
                : this._previousWindowData.previous,
        });
    }

    /** 成功打开装备页后释放当前界面，失败时保留原界面 */
    private async switchToEquipWindow(data: HeroEquipWindowData) {
        if (this._isSwitchingWindow) return;
        this._isSwitchingWindow = true;
        try {
            /** 本次打开的装备界面，空值表示打开请求已取消 */
            const window = await app.uiMgr.showWindow(AppEventType.GAME_EQUIP_WINDOW, data);
            if (window !== null) {
                if (isValid(this.node, true)) {
                    this.closeSelf();
                } else {
                    window.closeSelf();
                }
            } else {
                this._isSwitchingWindow = false;
            }
        } catch (error) {
            this._isSwitchingWindow = false;
            console.error('[HeroWindow] 切换装备界面失败', error);
        }
    }

    /** 返回上一级装备界面，无返回记录时关闭到原入口 */
    private onClickClose() {
        if (this._isSwitchingWindow) return;
        if (this._previousWindowData !== null) {
            this.switchToEquipWindow(this._previousWindowData);
        } else {
            this._isSwitchingWindow = true;
            this.closeSelf();
        }
    }
}


