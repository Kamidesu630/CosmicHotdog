import { _decorator, Animation, BlockInputEvents, Color, EventTouch, Graphics, instantiate, isValid, Label, Node, RichText, Sprite, SpriteFrame, tween, Tween, UITransform, Vec3, Widget } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { CITY_SUPPORT_ICONS } from '../citySupportIcons';
import { LobbyPage } from './lobbyPage';
import { LobbyPortrait } from './lobbyPortrait';
import { HERO_MAX_STAR } from '../../cfg/heroStarGrowthData';

const { ccclass } = _decorator;

/** 角色与装备界面的初始化参数 */
export interface HeroEquipWindowData {
    /** 初始浏览角色，不传时采用出战角色 */
    heroId?: number;
}

/** 技能说明展开动画名称 */
const SKILL_TIPS_IN_ANIMATION_NAME = 'descTipsIn';

/** 首关初始能力，与局内词条叠加前的基础范围一致。 */
const CITY_SKILLS = {
    1: [
        { name: '轻装上阵', icon: 'speed', desc: '被动：移动速度提高15%。' },
        { name: '空袭支援', icon: CITY_SUPPORT_ICONS.airstrike, desc: '在300范围内选点，\n沿道路横向或纵向投下4枚航弹，\n每枚爆炸半径128。\n基础冷却150秒。' },
        { name: '机炮扫射', icon: CITY_SUPPORT_ICONS.strafe, desc: '在300范围内选点，\n从落点沿瞄准方向向前扫射。\n长480，宽128。\n基础冷却20秒。' },
    ],
    2: [
        { name: '扩容弹匣', icon: 'attack', desc: '被动：所有武器初始弹容量提高10%，\n四舍五入至整数。' },
        { name: '舰炮支援', icon: CITY_SUPPORT_ICONS.naval, desc: '在300范围内选点，\n持续炮击半径210的区域，\n15秒内攻击15次。\n基础冷却75秒。' },
        { name: '地毯式轰炸', icon: CITY_SUPPORT_ICONS.barrage, desc: '在300范围内选点，\n覆盖半径360的区域，\n对范围内敌人造成一次伤害。\n基础冷却180秒。' },
    ],
};

/** 技能说明展示节点集合 */
interface SkillTipsView {
    /** 技能按钮节点 */
    skillNode: Node;
    /** 技能说明节点 */
    tipsNode: Node;
    /** 技能说明文本 */
    tipsLabel: RichText;
    /** 技能说明动画组件 */
    tipsAnimation: Animation;
    /** 技能名称文本 */
    titleLabel: Label;
    /** 标题顶部对齐组件 */
    titleWidget: Widget;
    /** 背景尺寸组件 */
    background: UITransform;
    /** 描述尺寸组件 */
    contentTransform: UITransform;
    /** 背景原始高度 */
    baseHeight: number;
    /** 描述原始高度 */
    baseContentHeight: number;
}

@ccclass('heroWindow')
export class HeroWindow extends BaseWindow {
    /** 交付图层 */
    private page: LobbyPage;
    /** 立绘 */
    private portrait: LobbyPortrait;
    /** 浏览角色 */
    private heroId: number;
    /** 出战按钮 */
    private deploy: Node;
    /** 进阶弹窗打开前锁定操作 */
    private advancing = false;
    /** 技能说明展示节点列表 */
    private _skillTipsViewList: SkillTipsView[] = [];
    /** 当前展开的技能说明 */
    private _openedSkillTipsView: SkillTipsView = null;
    /** 快速切换角色时的图标请求版本 */
    private skillVersion = 0;
    /** 只切换说明，不改变实际出战模式。 */
    private citySkills = true;
    /** 当前查看的技能范围 */
    private skillScope: Label;
    /** 切换查看另一套技能的按钮文案 */
    private modeCaption: Label;

    /** 首关共享说明板 */
    private cityPanel: Node;
    /** 当前技能标题 */
    private cityTitle: Label;
    /** 高亮数值的正文 */
    private cityBody: RichText;
    /** 选中槽上沿的尖角 */
    private cityPointer: Node;

    constructor() {
        super();
        this.views['skill_1'] = null;
        this.views['skill_2'] = null;
        this.views['skill_3'] = null;
    }

    public initUI(data?: HeroEquipWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data?: HeroEquipWindowData) {
        this.uiReady = this.initializeHeroWindow(data).catch(error => {
            console.error('[HeroWindow] 界面初始化失败', error);
            return false;
        });
    }

    private async initializeHeroWindow(data?: HeroEquipWindowData) {
        /** 等待真实配置和页面图层同时就绪 */
        const [page] = await Promise.all([
            LobbyPage.mount(this, '03_Character'),
            app.heroRuntimeData.ensureInitialized(),
            app.skillRuntimeData.ensureInitialized(),
        ]);
        if (!isValid(this.node, true) || this.isClosing) return false;
        this.bindPage(page);
        /** 从装备页返回时继续浏览原角色 */
        const initial = data !== undefined && data.heroId !== undefined ? data.heroId : LobbyPage.heroId;
        await this.selectHero(initial === 0 ? app.userModel.useHeroId : initial);
        return isValid(this.node, true) && !this.isClosing;
    }

    private bindPage(page: LobbyPage) {
        this.page = page;
        this.portrait = new LobbyPortrait(page, 21);
        // 压缩两行属性间距，为通用预览说明和技能切换留出空间。
        for (let i = 32; i <= 64; i++) {
            /** 保持同一行的图标、底板与数值整体移动。 */
            const layer = page.layers[i];
            layer.setPosition(layer.position.x, layer.position.y + (i < 44 ? 6 : i < 56 ? 15 : 10));
        }
        page.layers[56].active = page.layers[65].active = false;
        /** 复用技能标题样式。 */
        const note = instantiate(page.layers[68]);
        note.name = 'attributeScope';
        note.setPosition(0, 667 - 851);
        note.getComponent(Label).fontSize = 20;
        note.getComponent(Label).string = '通用属性预览 · 不含首关专属加成和战术训练';
        page.root.addChild(note);
        this.skillScope = instantiate(note).getComponent(Label);
        this.skillScope.node.name = 'skillScope';
        this.skillScope.node.setPosition(-104, 667 - 978);
        page.root.addChild(this.skillScope.node);
        /** 技能说明切换与出战、进阶各自独立。 */
        const mode = instantiate(page.layers[63]);
        mode.name = 'skillMode';
        mode.setPosition(215, 667 - 978);
        mode.getComponent(UITransform).setContentSize(202, 52);
        this.modeCaption = instantiate(page.layers[64]).getComponent(Label);
        this.modeCaption.fontSize = 21;
        this.modeCaption.node.setPosition(0, 1);
        mode.addChild(this.modeCaption.node);
        page.root.addChild(mode);
        this.bindClickEvent(mode, this.onClickSkillMode);
        // 复用同页金色按钮制作交接稿的出战状态，解锁操作放在碎片行。
        this.deploy = instantiate(page.layers[63]);
        this.deploy.name = 'deploy';
        this.deploy.setPosition(0, 180);
        this.deploy.getComponent(UITransform).setContentSize(222, 72);
        page.root.addChild(this.deploy);
        /** 出战文案 */
        const caption = instantiate(page.layers[64]);
        caption.setPosition(0, 2);
        caption.getComponent(Label).string = '出战';
        this.deploy.addChild(caption);
        this.bindClickEvent(this.deploy, this.onClickUseHero);
        page.click(24, () => this.browse(1));
        page.click(26, () => this.browse(2));
        // 两名角色首尾相连，两个方向均切换至另一人。
        for (const index of [29, 30]) page.click(index, () => this.browse(3 - this.heroId));
        page.click(63, () => this.onClickAdvanceHero());
        for (let i = 0; i < 3; i++) {
            /** 每组依次为底板、图标、名称 */
            const tile = 66 + i * 3;
            for (const index of [tile, tile + 1]) {
                page.layers[index].setScale(0.9, 0.9, 1);
                page.layers[index].setPosition(page.layers[index].position.x, 667 - 1052);
            }
            /** 旧模式沿用原预制体的说明动画与富文本 */
            const view = this.createSkillTipsView(this.views[`skill_${i + 1}`]);
            view.skillNode = page.layers[tile];
            view.tipsNode.setParent(page.root);
            view.tipsNode.setPosition((i - 1) * 202, view.skillNode.position.y);
            this._skillTipsViewList.push(view);
            page.click(tile, () => this.switchSkillTips(view));
        }
        this.createCityPanel();
        this.node.on(Node.EventType.TOUCH_START, this.onSkillTipsTouchStart, this, true);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refreshHeroProfileState, this);
        app.notification.on(AppEventType.UPDATE_TASK_PROGRESS_EVENT, this.refreshHeroProfileState, this);
    }

    private browse(heroId: number) {
        if (this.heroId === heroId || this.advancing) return;
        this.selectHero(heroId).catch(error => console.error('[HeroWindow] 技能图标加载失败', error));
    }

    private selectHero(heroId: number) {
        this.heroId = LobbyPage.heroId = heroId;
        this.refreshHeroProfileState();
        return this.refreshSkillList();
    }

    private refreshHeroProfileState() {
        /** 当前页布局 */
        const page = this.page;
        /** 角色配置 */
        const hero = app.heroRuntimeData.getHeroRuntime(this.heroId);
        /** 角色存档 */
        const profile = app.heroDataSystem.getHeroData(this.heroId);
        /** 出战角色编号 */
        const active = app.userModel.useHeroId;
        this.portrait.refresh(this.heroId);
        page.layers[22].setPosition(page.layers[this.heroId === 1 ? 24 : 26].position);
        /** 出战标签始终跟随实际出战头像 */
        const activeX = page.layers[active === 1 ? 24 : 26].position.x;
        for (const index of [27, 28]) page.layers[index].setPosition(activeX, page.layers[index].position.y);
        this.deploy.active = profile.unlocked && this.heroId !== active;
        for (let i = 0; i < 3; i++) page.text(13 + i, hero.name.charAt(i));
        /** 通用预览不计首关专属被动和训练。 */
        const stats = app.heroDataSystem.getHeroPreviewAttributes(this.heroId).displayAttributes;
        page.text(35, Math.floor(stats.attack));
        page.text(39, Math.floor(stats.armor));
        page.text(43, Math.floor(stats.maxHp));
        page.text(47, Math.floor(stats.critRate) + '%');
        page.text(51, Math.floor(stats.critDamage) + '%');
        page.text(55, Math.floor(stats.moveSpeed));
        this.refreshAdvanceState();
    }

    private refreshAdvanceState() {
        /** 进阶图层 */
        const page = this.page;
        /** 目标角色及其星级 */
        const hero = app.heroRuntimeData.getHeroRuntime(this.heroId);
        /** 已有碎片和解锁情况 */
        const profile = app.heroDataSystem.getHeroData(this.heroId);
        for (let i = 0; i < HERO_MAX_STAR; i++) page.sprite(7 + i, i < profile.outGameLevel ? 'star' : 'star_off');
        page.sprite(58, this.heroId === 1 ? 'airborne_face' : 'marine_face');
        page.text(59, app.dataConfig.getTable<Record<string, { name: string }>>('consumableData')[hero.fragmentItemId].name);
        /** 下一星碎片消耗，满星时无下一档 */
        const growth = app.heroDataSystem.getNextHeroStarGrowth(this.heroId);
        /** 已持有碎片比例 */
        const ratio = growth === null ? 1 : Math.min(1, profile.fragmentCount / growth.fragmentCost);
        /** 使用左锚点固定进度起点 */
        const fill = page.layers[61];
        fill.getComponent(UITransform).setAnchorPoint(0, 0.5);
        fill.setPosition(page.layers[62].position.x - fill.getComponent(UITransform).width / 2, fill.position.y);
        fill.setScale(ratio, 1, 1);
        page.text(62, growth === null ? '已满星' : `${profile.fragmentCount} / ${growth.fragmentCost}`);
        /** 未解锁时通过任务系统查询可领取状态 */
        const claimable = !profile.unlocked && app.taskSystem.hasClaimableHeroUnlockReward(this.heroId);
        page.layers[63].getComponent(Sprite).grayscale = profile.unlocked ? growth === null || ratio < 1 : !claimable;
        page.text(64, !profile.unlocked ? (claimable ? '解锁' : '未解锁')
            : growth === null ? '已满星' : ratio < 1 ? '碎片不足' : '升阶');
    }

    /** 旧模式技能仍按当前星级加载，不改变战斗选择。 */
    private onClickSkillMode() {
        this.citySkills = !this.citySkills;
        if (!this.citySkills) {
            this.skillScope.string = '旧模式专用技能 · 首关不生效';
            this.modeCaption.string = '查看首关';
        }
        this.refreshSkillList().catch(error => console.error('[HeroWindow] 技能切换失败', error));
    }

    /** 首关优先展示，旧模式保留原始技能顺序和等级。 */
    private async refreshSkillList() {
        this.hideAllSkillTipsImmediately();
        /** 技能图标异步版本 */
        const version = ++this.skillVersion;
        if (this.citySkills) {
            this.skillScope.string = (this.heroId === 1 ? '首关 · 空降兵' : '首关 · 海军陆战队') + '  |  被动与支援';
            this.modeCaption.string = '查看旧模式';
            /** 当前职业的被动与两项军事支援。 */
            const skills = CITY_SKILLS[this.heroId];
            for (let i = 0; i < skills.length; i++) {
                /** 仅更新技能槽，首关浮层在点开时排版。 */
                const skill = skills[i];
                this.page.sprite(67 + i * 3, skill.icon);
                this.page.text(68 + i * 3, skill.name);
            }
            return;
        }
        /** 角色技能配置 */
        const hero = app.heroRuntimeData.getHeroRuntime(this.heroId);
        /** 当前星级技能等级 */
        const levels = app.heroDataSystem.getHeroSkillLevels(this.heroId);
        /** 固定被动编号 */
        const passive = this.heroId === 1 ? 103 : 108;
        /** 三个技能槽的显示顺序 */
        const ids = [passive, ...hero.useSkillList.filter(id => id !== passive)];
        await Promise.all(ids.map(async (id, i) => {
            /** 本技能的当前成长等级 */
            const level = levels.get(id);
            /** 战斗使用的技能名称、图标和描述 */
            const skill = app.skillRuntimeData.getSkillRuntimeConfig(id, level);
            /** 技能浮窗 */
            const view = this._skillTipsViewList[i];
            view.titleLabel.string = `${skill.skillName}·Lv.${level}`;
            view.tipsLabel.string = `<color=#1D0D27><b>${skill.desc.replace(/\d+(?:\.\d+)?%?/g, '<color=#CA5100>$&</color>')}</b></color>`;
            this.page.text(68 + i * 3, skill.skillName);
            /** 技能图标 */
            const icon = this.page.layers[67 + i * 3].getComponent(Sprite);
            icon.spriteFrame = null;
            /** 真实技能资源 */
            const frame = await app.loadResMgr.loadAsset<SpriteFrame>(`${skill.iconPath}/spriteFrame`, SpriteFrame, 'common');
            if (version === this.skillVersion && isValid(icon, true)) icon.spriteFrame = frame;
        }));
    }


    /** 立绘内部独占阅读区。页面按 750×1334 等比适配，底边固定在出战键上方。 */
    private createCityPanel() {
        /** 同页节点沿用相机层。 */
        const child = (parent: Node, name: string) => {
            /** 动态视觉节点 */
            const node = new Node(name);
            node.layer = parent.layer;
            parent.addChild(node);
            return node;
        };
        /** 说明底板不使用旧气泡的动画与材质。 */
        const panel = this.cityPanel = child(this.page.root, 'citySkillPanel');
        /** 军事九宫格 */
        const plate = panel.addComponent(Sprite);
        plate.sizeMode = Sprite.SizeMode.CUSTOM;
        plate.type = Sprite.Type.SLICED;
        plate.spriteFrame = this.page.frame('panel');
        panel.getComponent(UITransform).setAnchorPoint(0.5, 0);
        panel.setPosition(0, 231);
        panel.addComponent(BlockInputEvents);
        this.cityTitle = child(panel, 'title').addComponent(Label);
        this.cityTitle.fontSize = 30;
        this.cityTitle.lineHeight = 36;
        this.cityTitle.isBold = true;
        this.cityTitle.color = new Color(255, 211, 77);
        this.cityBody = child(panel, 'body').addComponent(RichText);
        this.cityBody.fontSize = 26;
        this.cityBody.lineHeight = 36;
        this.cityBody.maxWidth = 446;
        this.cityBody.horizontalAlign = Label.HorizontalAlign.CENTER;
        /** 将关闭触区与字形尺寸分离。 */
        const close = child(panel, 'close');
        close.addComponent(UITransform).setContentSize(72, 72);
        /** 关闭符号 */
        const cross = child(close, 'cross').addComponent(Label);
        cross.string = '×';
        cross.fontSize = 44;
        cross.lineHeight = 52;
        cross.isBold = true;
        close.on(Node.EventType.TOUCH_END, this.closeCityPanel, this);
        /** 尖角贴在选中技能上沿，不压住查看旧模式按钮。 */
        this.cityPointer = child(this.page.root, 'skillPointer');
        /** 金色选中标记 */
        const arrow = this.cityPointer.addComponent(Graphics);
        arrow.fillColor = this.cityTitle.color;
        arrow.moveTo(-13, 0);
        arrow.lineTo(13, 0);
        arrow.lineTo(0, -12);
        arrow.close();
        arrow.fill();
        this.cityPointer.active = panel.active = false;
    }

    /** 三槽共享一张说明面板，按实际富文本高度向上展开。 */
    private openCityPanel(view: SkillTipsView) {
        /** 当前浏览角色的显示项 */
        const skill = CITY_SKILLS[this.heroId][this._skillTipsViewList.indexOf(view)];
        this.cityPanel.active = true;
        this.cityTitle.string = skill.name;
        this.cityBody.string = `<color=#F4F7FF>${skill.desc.replace(/\d+%?/g, '<color=#51F0DA><b>$&</b></color>')}</color>`;
        /** 正文行高由 RichText 完成排版后读取 */
        const height = this.cityBody.node.getComponent(UITransform).height;
        this.cityPanel.getComponent(UITransform).setContentSize(510, height + 94);
        this.cityTitle.node.setPosition(0, height + 51);
        this.cityBody.node.setPosition(0, height / 2 + 25);
        this.cityPanel.getChildByName('close').setPosition(210, height + 51);
        view.skillNode.getComponent(Sprite).spriteFrame = this.page.frame('tile_on');
        this.cityPointer.setPosition(view.skillNode.position.x, view.skillNode.position.y + 44);
        this.cityPointer.active = true;
        this.cityPanel.setScale(0.9, 0.9, 1);
        tween(this.cityPanel).to(0.14, { scale: new Vec3(1, 1, 1) }, { easing: 'quadOut' }).start();
    }

    /** 恢复原槽位，不改技能图标。 */
    private clearCitySelection() {
        this._openedSkillTipsView.skillNode.getComponent(Sprite).spriteFrame = this.page.frame('tile');
        this.cityPointer.active = false;
        this._openedSkillTipsView = null;
    }

    /** 主动收起时保留短动画，切换其他内容时直接中止。 */
    private closeCityPanel() {
        // 收起动画期间仍可能收到第二次关闭触摸。
        if (!this.cityPointer.active) return;
        Tween.stopAllByTarget(this.cityPanel);
        this.clearCitySelection();
        tween(this.cityPanel).to(0.09, { scale: new Vec3(0.9, 0.9, 1) })
            .call(() => { this.cityPanel.active = false; }).start();
    }

    /** 创建单个技能说明展示节点集合 */
    private createSkillTipsView(skillNode: Node) {
        /** 技能说明节点 */
        const tipsNode = skillNode.getChildByName('tips');
        /** 技能说明背景节点 */
        const tipsBackgroundNode = tipsNode.getChildByName('bg');
        /** 技能描述文本 */
        const tipsLabel = tipsBackgroundNode.getChildByName('txt').getComponent(RichText);
        /** 技能说明标题节点 */
        const titleNode = tipsBackgroundNode.getChildByName('title');
        /** 技能说明背景尺寸 */
        const background = tipsBackgroundNode.getComponent(UITransform);
        /** 技能描述尺寸 */
        const contentTransform = tipsLabel.node.getComponent(UITransform);
        return {
            skillNode: skillNode,
            tipsNode: tipsNode,
            tipsLabel: tipsLabel,
            tipsAnimation: tipsNode.getComponent(Animation),
            titleLabel: titleNode.getComponent(Label),
            titleWidget: titleNode.getComponent(Widget),
            background: background,
            contentTransform: contentTransform,
            baseHeight: background.height,
            baseContentHeight: contentTransform.height,
        };
    }

    /** 捕获其他区域触摸，技能按钮自身交给点击逻辑切换 */
    private onSkillTipsTouchStart(event: EventTouch) {
        if (this._openedSkillTipsView !== null) {
            /** 本次触摸目标节点 */
            const target = event.target as Node;
            if (this.citySkills && (target === this.cityPanel || target.isChildOf(this.cityPanel))) return;
            for (const view of this._skillTipsViewList) {
                if (target === view.skillNode || target.isChildOf(view.skillNode)) {
                    return;
                }
            }
            if (this.citySkills) this.closeCityPanel();
            else this.hideAllSkillTipsImmediately();
        }
    }

    /** 切换提示并按实际文本高度更新背景与标题位置 */
    private switchSkillTips(skillTipsView: SkillTipsView) {
        /** 重复点击当前技能时只收起 */
        const wasOpened = this._openedSkillTipsView === skillTipsView;
        if (wasOpened && this.citySkills) {
            this.closeCityPanel();
            return;
        }
        this.hideAllSkillTipsImmediately();
        if (wasOpened) return;
        if (this.citySkills) {
            this._openedSkillTipsView = skillTipsView;
            this.openCityPanel(skillTipsView);
            return;
        }
        skillTipsView.tipsNode.active = true;
        skillTipsView.background.height = skillTipsView.baseHeight + Math.max(0, skillTipsView.contentTransform.height - skillTipsView.baseContentHeight);
        skillTipsView.titleWidget.updateAlignment();
        skillTipsView.tipsAnimation.play(SKILL_TIPS_IN_ANIMATION_NAME);
        this._openedSkillTipsView = skillTipsView;
    }

    /** 立即收起全部技能说明 */
    private hideAllSkillTipsImmediately() {
        Tween.stopAllByTarget(this.cityPanel);
        if (this.cityPointer.active) this.clearCitySelection();
        this.cityPanel.active = false;
        for (let i = 0; i < this._skillTipsViewList.length; i++) {
            this._skillTipsViewList[i].tipsAnimation.stop();
            this._skillTipsViewList[i].tipsNode.active = false;
        }
        this._openedSkillTipsView = null;
    }

    /** 同步扣费后等待结果弹窗，避免连续点击扣除多次 */
    private async onClickAdvanceHero() {
        if (this.advancing) return;
        if (!app.heroDataSystem.isHeroUnlocked(this.heroId)) {
            if (!app.taskSystem.claimHeroUnlockReward(this.heroId)) {
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, app.taskSystem.getHeroUnlockRequirement(this.heroId));
            }
            return;
        }
        this.advancing = true;
        try {
            /** 由业务系统校验碎片、满星状态并扣费 */
            const result = app.heroDataSystem.advanceHero(this.heroId);
            if (result === null) return;
            await Promise.all([
                this.refreshSkillList(),
                app.uiMgr.showWindow(AppEventType.GAME_HERO_ADVANCE_POP_WINDOW, result),
            ]);
        } catch (error) {
            console.error('[HeroWindow] 进阶或结果展示失败', error);
        } finally {
            this.advancing = false;
        }
    }

    /** 存档成功后由角色变更事件统一刷新各页 */
    private onClickUseHero() {
        if (this.advancing || this.heroId === app.userModel.useHeroId || !app.heroDataSystem.isHeroUnlocked(this.heroId)) return;
        try {
            app.userModel.deployHero(this.heroId);
        } catch (error) {
            console.error('[HeroWindow] 出战保存失败', error);
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '出战保存失败，请重试');
        }
    }
}
