import { _decorator, assetManager, ImageAsset, isValid, Label, Node, ScrollView, Sprite, SpriteFrame, UITransform } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { VerticalVirtualList } from '../../framework/base/verticalVirtualList';

const { ccclass } = _decorator;

/** 榜单最大显示数量 */
const RANK_MAX_COUNT = 100;
/** 排行项垂直间距 */
const RANK_ITEM_SPACING = 16.5;
/** 可视区域外预加载排行项数量 */
const RANK_ITEM_BUFFER_COUNT = 2;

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
}

/** 排行榜窗口初始化数据 */
export interface RankWindowData {
    /** 榜单数据 */
    rankList: RankItemData[];
    /** 当前玩家数据 */
    selfItem: RankItemData;
}

/** 排行榜窗口 */
@ccclass('RankWindow')
export class RankWindow extends BaseWindow {
    /** 前三名图标帧 */
    private _topRankIconFrameList: SpriteFrame[] = [];
    /** 排行项运行时数据映射 */
    private _rankItemRuntimeMap: Map<Node, RankItemRuntime> = new Map();
    /** 排行榜虚拟列表控制器 */
    private _rankVirtualList: VerticalVirtualList<RankItemData> = null;
    /** 当前玩家头像异步加载序号 */
    private _playerAvatarLoadVersion: number = 0;

    constructor() {
        super();
        this.views['close'] = null;
        this.views['player'] = null;
        this.views['content'] = null;
        this.views['scrollview'] = null;
        this.views['view'] = null;
    }

    public initUI(data?: RankWindowData) {
        super.initUI(data);
        this.addListener();
        this.loadRankView(data);
    }

    private addListener() {
        this.bindClickEvent(this.views['close'], this.closeSelf, true, 'close');
        this.initializeRankVirtualList();
    }

    /** 外部刷新榜单展示 */
    public updateRankList(data: RankWindowData) {
        this.loadRankView(data);
    }

    /** 加载榜单展示资源并刷新界面 */
    private async loadRankView(data?: RankWindowData) {
        await this.loadTopRankIcons();
        if (data === undefined) {
            this.renderRankList([], this.getDefaultSelfItem());
            return;
        }
        this.renderRankList(data.rankList, data.selfItem);
    }

    /** 构建默认当前玩家数据 */
    private getDefaultSelfItem(): RankItemData {
        return {
            uid: '',
            nickname: '游客',
            profile: '',
            value: app.userModel.level,
        };
    }

    /** 预加载前三名图标 */
    private async loadTopRankIcons() {
        if (this._topRankIconFrameList.length === 3) {
            return;
        }
        const pathList = [
            'img/icon_leaderboardWindow_1/spriteFrame',
            'img/icon_leaderboardWindow_2/spriteFrame',
            'img/icon_leaderboardWindow_3/spriteFrame',
        ];
        for (let i = 0; i < pathList.length; i++) {
            this._topRankIconFrameList[i] = await app.loadResMgr.loadAsset<SpriteFrame>(pathList[i], SpriteFrame, 'rankWindow');
        }
    }

    /** 排序、合并当前玩家并刷新全部榜单 */
    private renderRankList(sourceRankList: RankItemData[], selfItem: RankItemData) {
        const rankList = sourceRankList.slice();
        let hasSelfItem = false;
        for (let i = 0; i < rankList.length; i++) {
            if (rankList[i].uid !== selfItem.uid) {
                continue;
            }
            rankList[i] = selfItem;
            hasSelfItem = true;
            break;
        }
        if (!hasSelfItem) {
            rankList.push(selfItem);
        }
        rankList.sort((leftItem, rightItem) => rightItem.value - leftItem.value);
        const selfRankIndex = rankList.indexOf(selfItem);
        if (rankList.length > RANK_MAX_COUNT) {
            rankList.length = RANK_MAX_COUNT;
        }
        this.renderPlayer(selfItem, selfRankIndex);
        this.views['scrollview'].getComponent(ScrollView).scrollToTop(0);
        this._rankVirtualList.setDataList(rankList);
    }

    /** 渲染当前玩家信息 */
    private renderPlayer(selfItem: RankItemData, rankIndex: number) {
        const playerNode = this.views['player'];
        playerNode.getChildByName('nameTxt').getComponent(Label).string = selfItem.nickname;
        playerNode.getChildByName('valueTxt').getComponent(Label).string = String(selfItem.value);
        this.updateRankVisual(playerNode, rankIndex);
        const avatarSprite = playerNode.getChildByName('headshot').getChildByName('head').getComponent(Sprite);
        this._playerAvatarLoadVersion++;
        this.loadAvatar(avatarSprite, selfItem.profile, this._playerAvatarLoadVersion);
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
        const rankItemRuntime: RankItemRuntime = {
            nameLabel: rankNode.getChildByName('nameTxt').getComponent(Label),
            valueLabel: rankNode.getChildByName('valueTxt').getComponent(Label),
            iconNode: iconNode,
            iconSprite: iconNode.getComponent(Sprite),
            rankLabelNode: rankLabelNode,
            rankLabel: rankLabelNode.getComponent(Label),
            topRankBackgroundNode: rankNode.getChildByName('img'),
            normalRankBackgroundNode: rankNode.getChildByName('img_2'),
            avatarSprite: rankNode.getChildByName('headshot').getChildByName('head').getComponent(Sprite),
            avatarUrl: '',
            avatarLoadVersion: 0,
        };
        this._rankItemRuntimeMap.set(rankNode, rankItemRuntime);
    }

    /** 将排行数据渲染到复用节点 */
    private renderRankItem(rankNode: Node, rankItemData: RankItemData, dataIndex: number) {
        const rankItemRuntime = this._rankItemRuntimeMap.get(rankNode);
        if (rankItemRuntime === undefined) {
            throw new Error(`[RankWindow] 未找到排行项运行时数据: index=${dataIndex}`);
        }
        rankItemRuntime.nameLabel.string = rankItemData.nickname;
        rankItemRuntime.valueLabel.string = String(rankItemData.value);
        this.updateRankItemVisual(rankItemRuntime, dataIndex);
        this.loadRankItemAvatar(rankItemRuntime, rankItemData.profile);
    }

    /** 更新名次图标和数字 */
    private updateRankVisual(rankNode: Node, rankIndex: number) {
        const iconNode = rankNode.getChildByName('icon');
        const rankLabelNode = rankNode.getChildByName('levelTxt');
        iconNode.active = rankIndex < 3;
        rankLabelNode.active = rankIndex >= 3;
        rankNode.getChildByName('img').active = rankIndex < 3;
        rankNode.getChildByName('img_2').active = rankIndex >= 3;
        if (rankIndex < 3) {
            iconNode.getComponent(Sprite).spriteFrame = this._topRankIconFrameList[rankIndex];
            return;
        }
        rankLabelNode.getComponent(Label).string = String(rankIndex + 1);
    }

    /** 更新复用排行项的名次显示 */
    private updateRankItemVisual(rankItemRuntime: RankItemRuntime, rankIndex: number) {
        const isTopRank = rankIndex < 3;
        rankItemRuntime.iconNode.active = isTopRank;
        rankItemRuntime.rankLabelNode.active = !isTopRank;
        rankItemRuntime.topRankBackgroundNode.active = isTopRank;
        rankItemRuntime.normalRankBackgroundNode.active = !isTopRank;
        if (isTopRank) {
            rankItemRuntime.iconSprite.spriteFrame = this._topRankIconFrameList[rankIndex];
            return;
        }
        rankItemRuntime.rankLabel.string = String(rankIndex + 1);
    }

    /** 刷新复用排行项头像 */
    private loadRankItemAvatar(rankItemRuntime: RankItemRuntime, avatarUrl: string) {
        if (avatarUrl.length <= 0) {
            rankItemRuntime.avatarUrl = avatarUrl;
            rankItemRuntime.avatarLoadVersion++;
            rankItemRuntime.avatarSprite.spriteFrame = null;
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
    private loadAvatar(
        avatarSprite: Sprite,
        avatarUrl: string,
        avatarLoadVersion: number,
        rankItemRuntime?: RankItemRuntime,
    ) {
        if (avatarUrl.length <= 0) {
            avatarSprite.spriteFrame = null;
            return;
        }
        avatarSprite.spriteFrame = null;
        assetManager.loadRemote<ImageAsset>(avatarUrl, (error, imageAsset) => {
            if (error) {
                console.warn(`[RankWindow] 头像加载失败: ${avatarUrl}`, error);
                return;
            }
            if (imageAsset === null) {
                throw new Error(`[RankWindow] 头像加载结果为空: ${avatarUrl}`);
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
            avatarSprite.spriteFrame = SpriteFrame.createWithImage(imageAsset);
        });
    }
}
