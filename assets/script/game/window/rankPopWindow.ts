import { _decorator, assetManager, ImageAsset, isValid, Label, Node, ScrollView, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import app from '../../app';
import { Color } from 'cc';
import { LobbyEquipmentSkin } from './equipPopWindow';
import { VerticalVirtualList } from '../../framework/base/verticalVirtualList';
import { HERO_AVATAR_PROFILE_PREFIX, IaaRankItem } from '../../framework/manager/iaaMgr';
import { CommonPopupWindow } from './commonPopupWindow';
import { ComWindowBg } from './comWindowBg';

const { ccclass } = _decorator;

/** 榜单最大显示数量 */
const RANK_MAX_COUNT = 100;
/** 排行项垂直间距 */
const RANK_ITEM_SPACING = 16.5;
/** 可视区域外预加载排行项数量 */
const RANK_ITEM_BUFFER_COUNT = 2;
/** 无后缀微信头像的远程图片类型 */
const WECHAT_AVATAR_IMAGE_EXTENSION = '.png';

/** 单条排行榜数据 */
export interface RankItemData {
    /** 玩家唯一编号 */
    uid: string;
    /** 玩家昵称 */
    nickname: string;
    /** 玩家头像地址 */
    profile: string;
    /** 排行数值 */
    value: number;
    /** 服务端排名 */
    rank: number;
}

/** 弹窗排行榜初始化数据 */
export interface RankPopInitData {
    /** 排行榜条目 */
    rankList: RankItemData[];
}

/** 排行项复用节点运行时数据 */
interface RankItemRuntime {
    /** 玩家昵称文本 */
    nameLabel: Label;
    /** 排行数值文本 */
    valueLabel: Label;
    /** 排名文本 */
    rankLabel: Label;
    /** 排名图标组件 */
    rankIconSprite: Sprite;
    /** 排行项背景组件 */
    backgroundSprite: Sprite;
    /** 玩家头像组件 */
    avatarSprite: Sprite;
    /** 当前头像地址 */
    avatarUrl: string;
    /** 头像异步加载序号 */
    avatarLoadVersion: number;
}

/** 排行榜弹窗 */
@ccclass('RankPopWindow')
export class RankPopWindow extends CommonPopupWindow {
    /** 当前选中榜单：关卡榜、无尽榜、战力榜 */
    private _modeIndex = 0;
    /** 三个榜单的数值单位 */
    private readonly _modeUnits = ['关卡', '波次', '战力值'];
    /** 榜单标签节点 */
    private _modeTags: Node[] = [];
    /** 榜单标签的选中背景 */
    private _modeImages: Node[] = [];
    /** 排行数值单位文本 */
    private _unitLabel: Label;
    /** 大厅独立切图 */
    private readonly _skin = new LobbyEquipmentSkin();
    /** 无数据或等待中的列表说明 */
    private _status: Label;
    /** 前三名色章承托真实名次 */
    private readonly _badges = ['slot_gold', 'slot_gray', 'slot_blue'];
    /** 排名样式加载任务，同一窗口只加载一次 */
    private _rankStyleTask: Promise<void>;
    /** 当前榜单请求序号，用于丢弃切榜或销毁后的异步结果 */
    private _rankRequestVersion = 0;
    /** 排行榜虚拟列表控制器 */
    private _rankVirtualList: VerticalVirtualList<RankItemData> = null;
    /** 排行榜滚动组件 */
    private _rankScrollView: ScrollView = null;
    /** 排行项运行时数据映射 */
    private _rankItemRuntimeMap: Map<Node, RankItemRuntime> = new Map();
    /** 预制体默认头像精灵帧 */
    private _defaultAvatarSpriteFrame: SpriteFrame = null;
    /** 头像地址对应的运行时精灵帧缓存 */
    private _avatarSpriteFrameMap: Map<string, SpriteFrame> = new Map();
    /** 正在加载的头像任务，用于合并同地址请求 */
    private _avatarLoadTaskMap: Map<string, Promise<SpriteFrame | null>> = new Map();
    /** 头像缓存是否已释放 */
    private _isAvatarCacheReleased: boolean = false;
    /** 角色编号对应的本地头像缓存 */
    private _heroAvatarSpriteFrameMap: Map<number, SpriteFrame> = new Map();

    constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['rankList'] = null;
        this.views['content'] = null;
        this.views['list_1'] = null;
        this.views['txt_3'] = null;
    }

    public initUI(data?: RankPopInitData) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data?: RankPopInitData) {
        /** 预制体内置背景，沿用通用背景的标题和关闭交互 */
        const background = this.views['windowBg'].getChildByName('windowBg');
        background.addComponent(ComWindowBg).initUI({
            title: '排行榜',
            closeCallback: this.closeWindow.bind(this),
        });
        // 保留原两片拦截层与关闭按钮。
        for (const sprite of background.getComponentsInChildren(Sprite)) sprite.spriteFrame = null;
        this._skin.text(background.getChildByName('close').getChildByName('btn'), 'cross', '×', 52)
            .getComponent(Label).color = Color.WHITE;
        this._status = this._skin.text(this.node, 'rankStatus', '', 30).getComponent(Label);
        this._status.node.setPosition(0, -76);
        this._unitLabel = this.views['txt_3'].getComponent(Label);
        for (const heading of this._unitLabel.node.parent.children) {
            heading.getComponent(Label).color = new Color(201, 222, 243);
        }
        this.initializeModeTags();
        this.initializeRankVirtualList();
        this.renderRankList([], true);
        this._rankStyleTask = this.loadRankStyleFrames();
        this.loadRankView(data);
    }

    /** 沿用背包标签页的选中背景和放大交互 */
    private initializeModeTags() {
        /** 内置背景中的标签布局 */
        const layout = this.views['windowBg'].getChildByName('windowBg').getChildByName('layout');
        for (let index = 0; index < this._modeUnits.length; index++) {
            /** 当前榜单标签 */
            const tag = layout.getChildByName(`tag_${index + 1}`);
            /** 标签背景容器 */
            const root = tag.getChildByName('btn').getChildByName('root');
            root.getChildByName('img_1').active = true;
            this._modeTags.push(tag);
            this._modeImages.push(root.getChildByName('img_2'));
            this.bindClickEvent(tag, () => {
                if (this._modeIndex === index) return;
                this._modeIndex = index;
                this.refreshModeSelection();
                this.renderRankList([], true);
                this.loadRankView();
            });
        }
        this.refreshModeSelection();
    }

    /** 刷新榜单标签和排行数值单位 */
    private refreshModeSelection() {
        for (let index = 0; index < this._modeTags.length; index++) {
            /** 当前标签是否选中 */
            const selected = index === this._modeIndex;
            /** 标签显示缩放 */
            const scale = selected ? 1.2 : 1;
            this._modeImages[index].active = selected;
            /** 金底页签配深色字 */
            const caption = this._modeImages[index].parent.getChildByName('txt').getComponent(Label);
            caption.enableOutline = false;
            caption.color = selected && this._skin.frame('tab_on') ? new Color(40, 26, 10) : Color.WHITE;
            this._modeTags[index].setScale(scale, scale, this._modeTags[index].scale.z);
        }
        this._unitLabel.string = this._modeUnits[this._modeIndex];
    }

    /** 外部刷新已接入的关卡榜数据 */
    public updateRankList(data: RankPopInitData) {
        if (this._modeIndex === 0) this.loadRankView(data);
    }

    /** 并行加载排名图标和背景，复用资源管理器缓存 */
    private async loadRankStyleFrames() {
        await this._skin.load(['panel', 'title', 'btn_dark', 'tab_on', 'tab_off', 'bar', 'avatar', 'helmet', 'rank', ...this._badges]);
        if (!isValid(this.node, true) || this.isClosing) return;
        /** 背景和铭牌 */
        const background = this.views['windowBg'].getChildByName('windowBg');
        this._skin.image(background.getChildByName('bg_2'), 'panel', 680, 924);
        this._skin.image(background.getChildByName('close').getChildByName('btn').getChildByName('img'), 'btn_dark', 82, 82);
        /** 标题 */
        const title = background.getChildByName('title');
        this._skin.image(title, 'title', 420, 100);
        title.getChildByName('titleTxt').getComponent(Label).color = new Color(255, 219, 101);
        /** 原灯笼节点改为空榜图标 */
        const badge = background.getChildByName('bg_3');
        badge.parent = this._status.node;
        badge.setPosition(0, 112);
        this._skin.image(badge, 'rank', 122, 122);
        for (const selected of this._modeImages) {
            this._skin.image(selected.parent.getChildByName('img_1'), 'tab_off', 178, 78);
            this._skin.image(selected, 'tab_on', 178, 78);
        }
        this.refreshModeSelection();
        this._defaultAvatarSpriteFrame = this._skin.frame('helmet');
        for (const [row, runtime] of this._rankItemRuntimeMap) {
            this._skin.image(runtime.backgroundSprite.node, 'bar', 530, 112);
            this._skin.image(row.getChildByName('headBg'), 'avatar', 92, 92);
            this._skin.image(runtime.avatarSprite.node, 'helmet', 72, 72);
            runtime.rankIconSprite.node.setSiblingIndex(1);
            this._skin.image(runtime.rankIconSprite.node, 'slot_gold', 68, 68);
            runtime.rankLabel.node.getComponent(UITransform).setContentSize(84, 52);
            runtime.nameLabel.fontSize = 25;
            runtime.nameLabel.lineHeight = 31;
            runtime.nameLabel.node.setPosition(-65, 0);
            runtime.nameLabel.node.getComponent(UITransform).setContentSize(170, 94);
            runtime.valueLabel.node.getComponent(UITransform).setContentSize(126, 50);
            for (const label of [runtime.nameLabel, runtime.valueLabel, runtime.rankLabel]) {
                label.enableOutline = false;
                label.color = Color.WHITE;
            }
            runtime.valueLabel.color = new Color(255, 219, 101);
        }
    }

    /** 加载榜单数据并刷新列表 */
    private async loadRankView(data?: RankPopInitData) {
        /** 本次榜单请求序号 */
        const requestVersion = ++this._rankRequestVersion;
        try {
            await this._rankStyleTask;
            if (requestVersion !== this._rankRequestVersion) return;
            if (this._modeIndex === 0 && data !== undefined) {
                this.renderRankList(data.rankList);
                return;
            }
            /** 服务端返回的当前榜单数据 */
            const totalRankData = await app.iaaMgr.loadTotalRank(
                this._modeIndex === 1 ? 'exp' : this._modeIndex === 2 ? 'power' : 'all');
            if (requestVersion !== this._rankRequestVersion) return;
            this.renderRankList(totalRankData === null
                ? []
                : totalRankData.list.map(item => this.convertIaaRankItem(item)));
        } catch (error) {
            console.warn('[RankPopWindow] 排行榜数据或样式加载失败', error);
            if (requestVersion === this._rankRequestVersion) this.renderRankList([]);
        }
    }

    /** 将 IAA 排行数据转换为窗口展示数据 */
    private convertIaaRankItem(item: IaaRankItem): RankItemData {
        return {
            uid: String(item.uid),
            nickname: item.nickname,
            profile: item.profile,
            value: item.value,
            rank: item.rank,
        };
    }

    /** 使用服务端排名刷新全部榜单 */
    private renderRankList(sourceRankList: RankItemData[], pending = false) {
        this._status.node.active = sourceRankList.length === 0;
        this._status.string = pending ? '正在加载榜单…' : '暂无排行数据';
        this._rankScrollView.scrollToTop(0);
        this._rankVirtualList.setDataList(sourceRankList.slice(0, RANK_MAX_COUNT));
    }

    /** 初始化排行榜虚拟列表 */
    private initializeRankVirtualList() {
        const rankListNode = this.views['rankList'];
        const contentNode = this.views['content'];
        const templateNode = this.views['list_1'];
        const templateTransform = templateNode.getComponent(UITransform);
        const itemStepHeight = templateTransform.height + RANK_ITEM_SPACING;
        const paddingTop = -templateNode.position.y - itemStepHeight / 2;
        this._rankScrollView = rankListNode.getComponent(ScrollView);
        this._rankVirtualList = this.createVerticalVirtualList<RankItemData>({
            scrollView: this._rankScrollView,
            contentNode: contentNode,
            templateNode: templateNode,
            itemStepHeight: itemStepHeight,
            paddingTop: paddingTop,
            itemLocalX: templateNode.position.x,
            bufferCount: RANK_ITEM_BUFFER_COUNT,
            initItemNode: this.initializeRankItemNode.bind(this),
            renderItem: this.renderRankItem.bind(this),
        });
    }

    /** 缓存复用排行项的节点与组件 */
    private initializeRankItemNode(rankNode: Node) {
        const rankLabelNode = rankNode.getChildByName('levelTxt');
        const rankItemRuntime: RankItemRuntime = {
            nameLabel: rankNode.getChildByName('nameTxt').getComponent(Label),
            valueLabel: rankNode.getChildByName('valueTxt').getComponent(Label),
            rankLabel: rankLabelNode.getComponent(Label),
            rankIconSprite: rankNode.getChildByName('rankIcon').getComponent(Sprite),
            backgroundSprite: rankNode.getChildByName('bg').getComponent(Sprite),
            avatarSprite: rankNode.getChildByName('headshot').getChildByName('head').getComponent(Sprite),
            avatarUrl: '',
            avatarLoadVersion: 0,
        };
        this._rankItemRuntimeMap.set(rankNode, rankItemRuntime);
    }

    /** 将排行数据渲染到复用节点 */
    private renderRankItem(rankNode: Node, rankItemData: RankItemData) {
        const rankItemRuntime = this._rankItemRuntimeMap.get(rankNode);
        if (rankItemRuntime === undefined) {
            throw new Error('[RankPopWindow] 未找到排行项运行时数据');
        }
        rankItemRuntime.nameLabel.string = rankItemData.nickname;
        rankItemRuntime.valueLabel.string = String(rankItemData.value);
        /** 是否使用前三名图标和专属背景 */
        const isTopRank = rankItemData.rank >= 1 && rankItemData.rank <= 3;
        rankItemRuntime.rankLabel.string = String(rankItemData.rank);
        rankItemRuntime.rankIconSprite.node.active = isTopRank;
        if (isTopRank) rankItemRuntime.rankIconSprite.spriteFrame = this._skin.frame(this._badges[rankItemData.rank - 1]);
        this.loadRankItemAvatar(rankItemRuntime, rankItemData.profile);
    }

    /** 刷新复用排行项头像 */
    private loadRankItemAvatar(rankItemRuntime: RankItemRuntime, avatarUrl: string) {
        if (avatarUrl.startsWith(HERO_AVATAR_PROFILE_PREFIX)) {
            const heroId = this.getHeroAvatarId(avatarUrl);
            if (heroId > 0) {
                if (rankItemRuntime.avatarUrl === avatarUrl) {
                    return;
                }
                rankItemRuntime.avatarUrl = avatarUrl;
                rankItemRuntime.avatarLoadVersion++;
                this.loadHeroAvatar(rankItemRuntime, heroId);
                return;
            }
            rankItemRuntime.avatarUrl = avatarUrl;
            rankItemRuntime.avatarLoadVersion++;
            rankItemRuntime.avatarSprite.spriteFrame = this.getDefaultAvatarSpriteFrame(rankItemRuntime.avatarSprite);
            return;
        }
        if (avatarUrl.length <= 0) {
            if (rankItemRuntime.avatarUrl === avatarUrl) {
                return;
            }
            rankItemRuntime.avatarUrl = avatarUrl;
            rankItemRuntime.avatarLoadVersion++;
            rankItemRuntime.avatarSprite.spriteFrame = this.getDefaultAvatarSpriteFrame(rankItemRuntime.avatarSprite);
            return;
        }
        if (rankItemRuntime.avatarUrl === avatarUrl) {
            return;
        }
        rankItemRuntime.avatarUrl = avatarUrl;
        rankItemRuntime.avatarLoadVersion++;
        this.loadAvatar(rankItemRuntime, avatarUrl);
    }

    /** 解析服务端返回的本地角色头像标识 */
    private getHeroAvatarId(profile: string) {
        if (!profile.startsWith(HERO_AVATAR_PROFILE_PREFIX)) {
            return 0;
        }
        const heroId = Number(profile.slice(HERO_AVATAR_PROFILE_PREFIX.length));
        if (!Number.isInteger(heroId) || heroId <= 0) {
            console.warn(`[RankPopWindow] 本地角色头像标识非法: ${profile}`);
            return 0;
        }
        return heroId;
    }

    /** 加载本地角色头像 */
    private async loadHeroAvatar(rankItemRuntime: RankItemRuntime, heroId: number) {
        const avatarSprite = rankItemRuntime.avatarSprite;
        avatarSprite.spriteFrame = this.getDefaultAvatarSpriteFrame(avatarSprite);
        const avatarLoadVersion = rankItemRuntime.avatarLoadVersion;
        let heroAvatarSpriteFrame: SpriteFrame;
        try {
            heroAvatarSpriteFrame = await this.loadHeroAvatarSpriteFrame(heroId);
        } catch (error) {
            console.warn(`[RankPopWindow] 本地角色头像加载失败: heroId=${heroId}`, error);
            return;
        }
        if (!isValid(avatarSprite.node, true)) {
            return;
        }
        if (avatarLoadVersion !== rankItemRuntime.avatarLoadVersion) {
            return;
        }
        avatarSprite.spriteFrame = heroAvatarSpriteFrame;
    }

    /** 获取本地角色头像精灵帧 */
    private async loadHeroAvatarSpriteFrame(heroId: number) {
        const cachedSpriteFrame = this._heroAvatarSpriteFrameMap.get(heroId);
        if (cachedSpriteFrame !== undefined) {
            return cachedSpriteFrame;
        }
        await app.heroRuntimeData.ensureInitialized();
        const heroRuntime = app.heroRuntimeData.getHeroRuntime(heroId);
        /** 与大厅展示角色保持相同编号和头像 */
        const localFace = heroId === 1 || heroId === 2;
        const heroAvatarSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            localFace ? (heroId === 1 ? 'airborne_face' : 'marine_face') + '/spriteFrame' : `${heroRuntime.headPath}/spriteFrame`,
            SpriteFrame,
            localFace ? 'lobbyArt' : heroRuntime.bundle,
        );
        this._heroAvatarSpriteFrameMap.set(heroId, heroAvatarSpriteFrame);
        return heroAvatarSpriteFrame;
    }

    /** 加载远程头像 */
    private async loadAvatar(rankItemRuntime: RankItemRuntime, avatarUrl: string) {
        const avatarSprite = rankItemRuntime.avatarSprite;
        avatarSprite.spriteFrame = this.getDefaultAvatarSpriteFrame(avatarSprite);
        const avatarLoadVersion = rankItemRuntime.avatarLoadVersion;
        const avatarSpriteFrame = await this.loadAvatarSpriteFrame(avatarUrl);
        if (avatarSpriteFrame === null || !isValid(avatarSprite.node, true)) {
            return;
        }
        if (avatarLoadVersion !== rankItemRuntime.avatarLoadVersion) {
            return;
        }
        avatarSprite.spriteFrame = avatarSpriteFrame;
    }

    /** 获取头像运行时精灵帧，相同地址只创建一次 */
    private loadAvatarSpriteFrame(avatarUrl: string) {
        const cachedSpriteFrame = this._avatarSpriteFrameMap.get(avatarUrl);
        if (cachedSpriteFrame !== undefined) {
            return Promise.resolve(cachedSpriteFrame);
        }
        const loadingTask = this._avatarLoadTaskMap.get(avatarUrl);
        if (loadingTask !== undefined) {
            return loadingTask;
        }
        const avatarLoadTask = new Promise<SpriteFrame | null>((resolve) => {
            assetManager.loadRemote<ImageAsset>(avatarUrl, { ext: WECHAT_AVATAR_IMAGE_EXTENSION }, (error, imageAsset) => {
                if (error) {
                    console.warn(`[RankPopWindow] 头像加载失败: ${avatarUrl}`, error);
                    resolve(null);
                    return;
                }
                if (imageAsset === null) {
                    console.warn(`[RankPopWindow] 头像加载结果为空: ${avatarUrl}`);
                    resolve(null);
                    return;
                }
                if (this._isAvatarCacheReleased) {
                    resolve(null);
                    return;
                }
                /** 头像纹理 */
                const avatarTexture = new Texture2D();
                avatarTexture.image = imageAsset;
                /** 头像精灵帧 */
                const avatarSpriteFrame = new SpriteFrame();
                avatarSpriteFrame.texture = avatarTexture;
                this._avatarSpriteFrameMap.set(avatarUrl, avatarSpriteFrame);
                resolve(avatarSpriteFrame);
            });
        });
        this._avatarLoadTaskMap.set(avatarUrl, avatarLoadTask);
        avatarLoadTask.finally(() => {
            this._avatarLoadTaskMap.delete(avatarUrl);
        });
        return avatarLoadTask;
    }

    /** 释放本窗口创建的远程头像资源 */
    private releaseAvatarSpriteFrameCache() {
        this._isAvatarCacheReleased = true;
        this._avatarLoadTaskMap.clear();
        this._avatarSpriteFrameMap.forEach((avatarSpriteFrame) => {
            avatarSpriteFrame.texture.destroy();
            avatarSpriteFrame.destroy();
        });
        this._avatarSpriteFrameMap.clear();
    }

    protected onDestroy() {
        this._rankRequestVersion++;
        this.releaseAvatarSpriteFrameCache();
        super.onDestroy();
    }

    /** 获取预制体配置的默认头像精灵帧 */
    private getDefaultAvatarSpriteFrame(avatarSprite: Sprite): SpriteFrame {
        if (this._defaultAvatarSpriteFrame !== null) {
            return this._defaultAvatarSpriteFrame;
        }
        const defaultSpriteFrame = avatarSprite.spriteFrame;
        if (defaultSpriteFrame === null) {
            throw new Error('[RankPopWindow] 头像节点缺少默认精灵帧');
        }
        this._defaultAvatarSpriteFrame = defaultSpriteFrame;
        return this._defaultAvatarSpriteFrame;
    }
}
