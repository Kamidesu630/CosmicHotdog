import { _decorator, assetManager, ImageAsset, isValid, Label, Node, ScrollView, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { VerticalVirtualList } from '../../framework/base/verticalVirtualList';
import { IaaRankItem } from '../../framework/manager/iaaMgr';

const { ccclass } = _decorator;

/** 榜单最大显示数量 */
const RANK_MAX_COUNT = 100;
/** 排行项垂直间距 */
const RANK_ITEM_SPACING = 16.5;
/** 可视区域外预加载排行项数量 */
const RANK_ITEM_BUFFER_COUNT = 2;
/** 无后缀微信头像的远程图片类型 */
const WECHAT_AVATAR_IMAGE_EXTENSION = '.png';

/** 排行项复用节点运行时数据 */
interface RankItemRuntime {
    /** 玩家昵称文本 */
    nameLabel: Label;
    /** 排行数值文本 */
    valueLabel: Label;
    /** 前三名图标节点 */
    iconNode: Node;
    /** 前三名图标组件 */
    iconSprite: Sprite;
    /** 其余名次文本节点 */
    rankLabelNode: Node;
    /** 其余名次文本组件 */
    rankLabel: Label;
    /** 前三名背景节点 */
    topRankBackgroundNode: Node;
    /** 前三名背景组件 */
    topRankBackgroundSprite: Sprite;
    /** 其余名次背景节点 */
    normalRankBackgroundNode: Node;
    /** 玩家头像组件 */
    avatarSprite: Sprite;
    /** 当前头像地址 */
    avatarUrl: string;
    /** 头像异步加载序号 */
    avatarLoadVersion: number;
}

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
    /** 服务端排名，未登录时为 0 */
    rank: number;
}


/** 排行榜窗口 */
@ccclass('RankPopWindow')
export class RankPopWindow extends BaseWindow {
    /** 前三名图标帧 */
    private _topRankIconFrameList: SpriteFrame[] = [];
    /** 前三名背景帧 */
    private _topRankBackgroundFrameList: SpriteFrame[] = [];
    /** 排行项运行时数据映射 */
    private _rankItemRuntimeMap: Map<Node, RankItemRuntime> = new Map();
    /** 排行榜虚拟列表控制器 */
    private _rankVirtualList: VerticalVirtualList<RankItemData> = null;
    /** 当前玩家头像异步加载序号 */
    private _playerAvatarLoadVersion: number = 0;
    /** 当前榜单请求序号 */
    private _rankRequestVersion: number = 0;
    /** 预制体默认头像精灵帧 */
    private _defaultAvatarSpriteFrame: SpriteFrame = null;
    /** 头像地址对应的运行时精灵帧缓存 */
    private _avatarSpriteFrameMap: Map<string, SpriteFrame> = new Map();
    /** 正在加载的头像任务，用于合并同地址请求 */
    private _avatarLoadTaskMap: Map<string, Promise<SpriteFrame | null>> = new Map();
    /** 头像缓存是否已释放 */
    private _isAvatarCacheReleased: boolean = false;

    constructor() {
        super();
        this.views['close'] = null;
        this.views['player'] = null;
        this.views['content'] = null;
        this.views['scrollview'] = null;
        this.views['view'] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data?: any) {
        this.bindClickEvent(this.views['close'], this.closeSelf, true, 'close');
        this.initializeRankVirtualList();
        this.loadRankView(data);
    }

    /** 外部刷新榜单展示 */
    public updateRankList(data: any) {
        this.loadRankView(data);
    }

    /** 加载榜单展示资源并刷新界面 */
    private async loadRankView(data?: any) {
        const requestVersion = this._rankRequestVersion + 1;
        this._rankRequestVersion = requestVersion;
        await this.loadTopRankStyleFrames();
        if (requestVersion !== this._rankRequestVersion) {
            return;
        }
        if (data !== undefined) {
            this.renderRankList(data.rankList, data.selfItem);
            return;
        }
        try {
            const totalRankData = await app.iaaMgr.loadTotalRank();
            if (requestVersion !== this._rankRequestVersion) {
                return;
            }
            if (totalRankData === null) {
                this.renderRankList([], this.getDefaultSelfItem());
                return;
            }
            const selfItem = totalRankData.user === null
                ? this.getDefaultSelfItem()
                : this.convertIaaRankItem(totalRankData.user);
            this.renderRankList(
                totalRankData.list.map((item) => this.convertIaaRankItem(item)),
                selfItem,
            );
        } catch (error) {
            console.warn('[RankWindow] 总榜加载失败', error);
            if (requestVersion === this._rankRequestVersion) {
                this.renderRankList([], this.getDefaultSelfItem());
            }
        }
    }

    /** 构建默认当前玩家数据 */
    private getDefaultSelfItem(): RankItemData {
        /** 本地已授权的玩家公开资料 */
        const userProfile = app.iaaMgr.getAuthorizedUserProfile();
        return {
            uid: '',
            nickname: userProfile === null ? '游客' : userProfile.nickname,
            profile: userProfile === null ? '' : userProfile.profile,
            value: app.userModel.level,
            rank: 0,
        };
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

    /** 预加载前三名图标和背景 */
    private async loadTopRankStyleFrames() {
        if (this._topRankIconFrameList.length === 3 && this._topRankBackgroundFrameList.length === 3) {
            return;
        }
        const iconPathList = [
            'img/icon_leaderboardWindow_1/spriteFrame',
            'img/icon_leaderboardWindow_2/spriteFrame',
            'img/icon_leaderboardWindow_3/spriteFrame',
        ];
        const backgroundPathList = [
            'img/img_leaderboardWindow_bg_1/spriteFrame',
            'img/img_leaderboardWindow_bg_2/spriteFrame',
            'img/img_leaderboardWindow_bg_3/spriteFrame',
        ];
        for (let i = 0; i < iconPathList.length; i++) {
            const topRankAssetList = await Promise.all([
                app.loadResMgr.loadAsset<SpriteFrame>(iconPathList[i], SpriteFrame, 'rankWindow'),
                app.loadResMgr.loadAsset<SpriteFrame>(backgroundPathList[i], SpriteFrame, 'rankWindow'),
            ]);
            this._topRankIconFrameList[i] = topRankAssetList[0];
            this._topRankBackgroundFrameList[i] = topRankAssetList[1];
        }
    }

    /** 使用服务端排名刷新全部榜单 */
    private renderRankList(sourceRankList: RankItemData[], selfItem: RankItemData) {
        const rankList = sourceRankList.slice(0, RANK_MAX_COUNT);
        this.renderPlayer(selfItem);
        this.views['scrollview'].getComponent(ScrollView).scrollToTop(0);
        this._rankVirtualList.setDataList(rankList);
    }

    /** 渲染当前玩家信息 */
    private renderPlayer(selfItem: RankItemData) {
        const playerNode = this.views['player'];
        playerNode.getChildByName('nameTxt').getComponent(Label).string = selfItem.nickname;
        playerNode.getChildByName('valueTxt').getComponent(Label).string = String(selfItem.value);
        this.updateRankVisual(playerNode, selfItem.rank);
        const avatarSprite = playerNode.getChildByName('headshot').getChildByName('head').getComponent(Sprite);
        this._playerAvatarLoadVersion++;
        this.loadAvatar(avatarSprite, selfItem.profile, this._playerAvatarLoadVersion);
        this.views['player'].active = true;
    }

    /** 初始化排行榜虚拟列表 */
    private initializeRankVirtualList() {
        const templateNode = this.views['content'];
        const contentNode = templateNode.parent;
        const templateTransform = templateNode.getComponent(UITransform);
        const itemStepHeight = templateTransform.height + RANK_ITEM_SPACING;
        const paddingTop = -templateNode.position.y - itemStepHeight / 2;
        this._rankVirtualList = new VerticalVirtualList<RankItemData>(this, {
            scrollView: this.views['scrollview'].getComponent(ScrollView),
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
        const iconNode = rankNode.getChildByName('icon');
        const rankLabelNode = rankNode.getChildByName('levelTxt');
        const topRankBackgroundNode = rankNode.getChildByName('img');
        const rankItemRuntime: RankItemRuntime = {
            nameLabel: rankNode.getChildByName('nameTxt').getComponent(Label),
            valueLabel: rankNode.getChildByName('valueTxt').getComponent(Label),
            iconNode: iconNode,
            iconSprite: iconNode.getComponent(Sprite),
            rankLabelNode: rankLabelNode,
            rankLabel: rankLabelNode.getComponent(Label),
            topRankBackgroundNode: topRankBackgroundNode,
            topRankBackgroundSprite: topRankBackgroundNode.getComponent(Sprite),
            normalRankBackgroundNode: rankNode.getChildByName('img_2'),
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
            throw new Error('[RankWindow] 未找到排行项运行时数据');
        }
        rankItemRuntime.nameLabel.string = rankItemData.nickname;
        rankItemRuntime.valueLabel.string = String(rankItemData.value);
        this.updateRankItemVisual(rankItemRuntime, rankItemData.rank);
        this.loadRankItemAvatar(rankItemRuntime, rankItemData.profile);
    }

    /** 更新名次图标和数字 */
    private updateRankVisual(rankNode: Node, rank: number) {
        const iconNode = rankNode.getChildByName('icon');
        const rankLabelNode = rankNode.getChildByName('levelTxt');
        const rankIndex = rank - 1;
        const isTopRank = rankIndex >= 0 && rankIndex < 3;
        iconNode.active = isTopRank;
        rankLabelNode.active = !isTopRank;
        rankNode.getChildByName('img').active = isTopRank;
        rankNode.getChildByName('img_2').active = !isTopRank;
        if (isTopRank) {
            iconNode.getComponent(Sprite).spriteFrame = this._topRankIconFrameList[rankIndex];
            rankNode.getChildByName('img').getComponent(Sprite).spriteFrame = this._topRankBackgroundFrameList[rankIndex];
            return;
        }
        rankLabelNode.getComponent(Label).string = rank > 0 ? String(rank) : '-';
    }

    /** 更新复用排行项的名次显示 */
    private updateRankItemVisual(rankItemRuntime: RankItemRuntime, rank: number) {
        const rankIndex = rank - 1;
        const isTopRank = rankIndex >= 0 && rankIndex < 3;
        rankItemRuntime.iconNode.active = isTopRank;
        rankItemRuntime.rankLabelNode.active = !isTopRank;
        rankItemRuntime.topRankBackgroundNode.active = isTopRank;
        rankItemRuntime.normalRankBackgroundNode.active = !isTopRank;
        if (isTopRank) {
            rankItemRuntime.iconSprite.spriteFrame = this._topRankIconFrameList[rankIndex];
            rankItemRuntime.topRankBackgroundSprite.spriteFrame = this._topRankBackgroundFrameList[rankIndex];
            return;
        }
        rankItemRuntime.rankLabel.string = String(rank);
    }

    /** 刷新复用排行项头像 */
    private loadRankItemAvatar(rankItemRuntime: RankItemRuntime, avatarUrl: string) {
        if (avatarUrl.length <= 0) {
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
        this.loadAvatar(rankItemRuntime.avatarSprite, avatarUrl, rankItemRuntime.avatarLoadVersion, rankItemRuntime);
    }

    /** 加载远程头像 */
    private async loadAvatar(
        avatarSprite: Sprite,
        avatarUrl: string,
        avatarLoadVersion: number,
        rankItemRuntime?: RankItemRuntime,
    ) {
        /** 头像默认精灵帧 */
        const defaultAvatarSpriteFrame = this.getDefaultAvatarSpriteFrame(avatarSprite);
        if (avatarUrl.length <= 0) {
            avatarSprite.spriteFrame = defaultAvatarSpriteFrame;
            return;
        }
        avatarSprite.spriteFrame = defaultAvatarSpriteFrame;
        const avatarSpriteFrame = await this.loadAvatarSpriteFrame(avatarUrl);
        if (avatarSpriteFrame === null) {
            return;
        }
        if (!isValid(avatarSprite.node, true)) {
            return;
        }
        if (rankItemRuntime !== undefined && avatarLoadVersion !== rankItemRuntime.avatarLoadVersion) {
            return;
        }
        if (rankItemRuntime === undefined && avatarLoadVersion !== this._playerAvatarLoadVersion) {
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
                    console.warn(`[RankWindow] 头像加载失败: ${avatarUrl}`, error);
                    resolve(null);
                    return;
                }
                if (imageAsset === null) {
                    console.warn(`[RankWindow] 头像加载结果为空: ${avatarUrl}`);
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
            throw new Error('[RankWindow] 头像节点缺少默认精灵帧');
        }
        this._defaultAvatarSpriteFrame = defaultSpriteFrame;
        return this._defaultAvatarSpriteFrame;
    }
}
