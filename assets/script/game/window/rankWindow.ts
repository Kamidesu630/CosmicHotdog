import { _decorator, assetManager, ImageAsset, instantiate, Label, Node, ScrollView, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';

const { ccclass } = _decorator;

/** 榜单最大显示数量。 */
const RANK_MAX_COUNT = 100;
/** 排行项垂直间距。 */
const RANK_ITEM_SPACING = 16.5;

/** 单条排行榜数据。 */
export interface RankItemData {
    /** 玩家唯一编号。 */
    uid: string;
    /** 玩家昵称。 */
    nickname: string;
    /** 玩家头像地址。 */
    profile: string;
    /** 排行数值。 */
    value: number;
}

/** 排行榜窗口初始化数据。 */
export interface RankWindowData {
    /** 榜单数据。 */
    rankList: RankItemData[];
    /** 当前玩家数据。 */
    selfItem: RankItemData;
}

/** 排行榜窗口。 */
@ccclass('RankWindow')
export class RankWindow extends BaseWindow {
    /** 动态创建的榜单行。 */
    private _rankNodeList: Node[] = [];
    /** 前三名图标帧。 */
    private _topRankIconFrameList: SpriteFrame[] = [];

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
    }

    /** 外部刷新榜单展示。 */
    public updateRankList(data: RankWindowData) {
        this.loadRankView(data);
    }

    /** 加载榜单展示资源并刷新界面。 */
    private async loadRankView(data?: RankWindowData) {
        await this.loadTopRankIcons();
        if (data === undefined) {
            this.renderRankList([], this.getDefaultSelfItem());
            return;
        }
        this.renderRankList(data.rankList, data.selfItem);
    }

    /** 构建默认当前玩家数据。 */
    private getDefaultSelfItem(): RankItemData {
        return {
            uid: '',
            nickname: '游客',
            profile: '',
            value: app.userModel.level,
        };
    }

    /** 预加载前三名图标。 */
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

    /** 排序、合并当前玩家并刷新全部榜单。 */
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
        this.renderRankRows(rankList);
    }

    /** 渲染当前玩家信息。 */
    private renderPlayer(selfItem: RankItemData, rankIndex: number) {
        const playerNode = this.views['player'];
        playerNode.getChildByName('nameTxt').getComponent(Label).string = selfItem.nickname;
        playerNode.getChildByName('valueTxt').getComponent(Label).string = String(selfItem.value);
        this.updateRankVisual(playerNode, rankIndex);
        this.loadAvatar(playerNode.getChildByName('headshot').getChildByName('head').getComponent(Sprite), selfItem.profile);
    }

    /** 渲染榜单行。 */
    private renderRankRows(rankList: RankItemData[]) {
        this.clearRankRows();
        const templateNode = this.views['content'];
        const templateTransform = templateNode.getComponent(UITransform);
        const templatePosition = templateNode.position;
        const itemHeight = templateTransform.height;
        for (let i = 0; i < rankList.length; i++) {
            const rankNode = instantiate(templateNode);
            templateNode.parent.addChild(rankNode);
            rankNode.active = true;
            rankNode.setPosition(new Vec3(templatePosition.x, templatePosition.y - i * (itemHeight + RANK_ITEM_SPACING), templatePosition.z));
            rankNode.getChildByName('nameTxt').getComponent(Label).string = rankList[i].nickname;
            rankNode.getChildByName('valueTxt').getComponent(Label).string = String(rankList[i].value);
            this.updateRankVisual(rankNode, i);
            this.loadAvatar(rankNode.getChildByName('headshot').getChildByName('head').getComponent(Sprite), rankList[i].profile);
            this._rankNodeList.push(rankNode);
        }
        templateNode.active = false;
        const layoutTransform = templateNode.parent.getComponent(UITransform);
        const viewHeight = this.views['view'].getComponent(UITransform).height;
        layoutTransform.setContentSize(layoutTransform.width, Math.max(viewHeight, rankList.length * (itemHeight + RANK_ITEM_SPACING)));
        this.views['scrollview'].getComponent(ScrollView).scrollToTop(0);
    }

    /** 更新名次图标和数字。 */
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

    /** 加载远程头像。 */
    private loadAvatar(avatarSprite: Sprite, avatarUrl: string) {
        if (avatarUrl.length <= 0) {
            return;
        }
        assetManager.loadRemote<ImageAsset>(avatarUrl, (error, imageAsset) => {
            if (error || imageAsset === null || !avatarSprite.node.isValid) {
                return;
            }
            avatarSprite.spriteFrame = SpriteFrame.createWithImage(imageAsset);
        });
    }

    /** 销毁动态创建的榜单行。 */
    private clearRankRows() {
        for (let i = 0; i < this._rankNodeList.length; i++) {
            this._rankNodeList[i].destroy();
        }
        this._rankNodeList.length = 0;
    }

    protected onDestroy() {
        this.clearRankRows();
        super.onDestroy();
    }
}
