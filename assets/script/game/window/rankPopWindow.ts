import { _decorator, assetManager, ImageAsset, isValid, Label, Node, ScrollView, Sprite, SpriteFrame, Texture2D, tween, UITransform, Vec3 } from 'cc';
import app from '../../app';
import { VerticalVirtualList } from '../../framework/base/verticalVirtualList';
import { HERO_AVATAR_PROFILE_PREFIX, IaaRankItem } from '../../framework/manager/iaaMgr';
import { CommonPopupWindow } from './commonPopupWindow';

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
    /** 可选择的榜单名称 */
    private readonly _modeList: string[] = ['关卡榜', '无尽榜'];
    /** 当前选中榜单的索引 */
    private _modeIndex: number = 0;
    /** 当前居中的榜单名称节点 */
    private _currentModeText: Node = null;
    /** 等待滑入的榜单名称节点 */
    private _standbyModeText: Node = null;
    /** 榜单名称是否正在切换 */
    private _isModeSwitching: boolean = false;
    /** 当前关卡榜请求序号 */
    private _rankRequestVersion: number = 0;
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
        this.views['modeText_1'] = null;
        this.views['modeText_2'] = null;
        this.views['rightModeArrow'] = null;
        this.views['leftModeArrow'] = null;
    }

    public initUI(data?: RankPopInitData) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data?: RankPopInitData) {
        this.spawnWindowBg('排行榜', 'prefab/windowBg');
        this.bindClickEvent(this.views['rightModeArrow'], this.switchToNextMode, true);
        this.bindClickEvent(this.views['leftModeArrow'], this.switchToPrevMode, true);
        this._currentModeText = this.views['modeText_2'];
        this._standbyModeText = this.views['modeText_1'];
        this.refreshModeSelection();
        this.initializeRankVirtualList();
        this.loadRankView(data);
    }

    /** 向右侧榜单切换 */
    public switchToNextMode() {
        this.animateModeSwitch(1);
    }

    /** 向左侧榜单切换 */
    public switchToPrevMode() {
        this.animateModeSwitch(-1);
    }

    /** 按箭头方向滑动切换榜单名称 */
    private animateModeSwitch(direction: number) {
        /** 切换后的榜单索引 */
        const nextModeIndex = this._modeIndex + direction;
        if (this._isModeSwitching || nextModeIndex < 0 || nextModeIndex >= this._modeList.length) {
            return;
        }
        this._isModeSwitching = true;
        this._rankRequestVersion++;
        this.views['leftModeArrow'].active = false;
        this.views['rightModeArrow'].active = false;
        this._standbyModeText.getComponent(Label).string = this._modeList[nextModeIndex];
        this._standbyModeText.setPosition(direction * 215, this._standbyModeText.position.y, this._standbyModeText.position.z);
        tween(this._currentModeText)
            .to(0.3, { position: new Vec3(-direction * 215, this._currentModeText.position.y, this._currentModeText.position.z) },{easing: 'sineOut'})
            .start();
        tween(this._standbyModeText)
            .to(0.3, { position: new Vec3(0, this._standbyModeText.position.y, this._standbyModeText.position.z) },{easing: 'sineOut'})
            .call(() => {
                /** 切换前居中的榜单名称节点 */
                const previousModeText = this._currentModeText;
                this._currentModeText = this._standbyModeText;
                this._standbyModeText = previousModeText;
                this._modeIndex = nextModeIndex;
                this._isModeSwitching = false;
                this.refreshModeSelection();
                if (this._modeIndex === 0) {
                    this.loadRankView();
                } else {
                    this.renderRankList([]);
                }
            })
            .start();
    }

    /** 刷新榜单名称和可用箭头 */
    private refreshModeSelection() {
        this._currentModeText.getComponent(Label).string = this._modeList[this._modeIndex];
        this.views['leftModeArrow'].active = this._modeIndex > 0;
        this.views['rightModeArrow'].active = this._modeIndex < this._modeList.length - 1;
    }

    /** 外部刷新榜单展示 */
    public updateRankList(data: RankPopInitData) {
        if (this._isModeSwitching || this._modeIndex !== 0) {
            return;
        }
        this.loadRankView(data);
    }

    /** 加载榜单数据并刷新列表 */
    private async loadRankView(data?: RankPopInitData) {
        if (this._isModeSwitching || this._modeIndex !== 0) {
            return;
        }
        /** 本次关卡榜请求序号 */
        const requestVersion = ++this._rankRequestVersion;
        if (data !== undefined) {
            this.renderRankList(data.rankList);
            return;
        }
        try {
            const totalRankData = await app.iaaMgr.loadTotalRank();
            if (requestVersion !== this._rankRequestVersion) {
                return;
            }
            if (totalRankData === null) {
                this.renderRankList([]);
                return;
            }
            this.renderRankList(totalRankData.list.map((item) => this.convertIaaRankItem(item)));
        } catch (error) {
            if (requestVersion === this._rankRequestVersion) {
                console.warn('[RankPopWindow] 总榜加载失败', error);
                this.renderRankList([]);
            }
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
    private renderRankList(sourceRankList: RankItemData[]) {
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
        rankItemRuntime.rankLabel.string = String(rankItemData.rank);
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
        const heroAvatarSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `${heroRuntime.headPath}/spriteFrame`,
            SpriteFrame,
            heroRuntime.bundle,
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
