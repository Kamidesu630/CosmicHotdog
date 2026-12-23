import { _decorator, instantiate, isValid, Label, Node, Prefab, Sprite, SpriteFrame } from 'cc';
import { CommonPopupWindow } from './commonPopupWindow';
import app from '../../app';
import { HeroRuntime } from '../../cfg/heroRuntimeData';
const { ccclass } = _decorator;

@ccclass('HeadSelectWindow')
export class HeadSelectWindow extends CommonPopupWindow {
    /** 头像列表容器 */
    private _heroHeadLayoutNode: Node = null;

    /** 头像项预制体 */
    private _heroHeadPrefab: Prefab = null;

    /** 英雄头像项索引 */
    private _heroHeadNodeMap: Map<number, Node> = new Map();

    /** 头像资源刷新序号 */
    private _heroHeadRefreshVersion: number = 0;

    constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['layout'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this._heroHeadLayoutNode = this.views['layout'];
        this.addListener();
        this.initializeHeroHeadList();
    }

    public addListener() {
        this.spawnWindowBg('选择看板娘', 'prefab/windowMinBg_1');
    }

    /** 初始化已解锁英雄头像列表 */
    private async initializeHeroHeadList() {
        /** 本次头像资源刷新序号 */
        const refreshVersion = ++this._heroHeadRefreshVersion;
        await app.heroRuntimeData.ensureInitialized();
        /** 英雄头像项预制体 */
        const heroHeadPrefab = await app.loadResMgr.loadAsset<Prefab>('prefab/heroHead', Prefab, 'common');
        if (!this.isHeroHeadRefreshValid(refreshVersion)) {
            return;
        }
        this._heroHeadPrefab = heroHeadPrefab;
        await this.buildHeroHeadList(refreshVersion);
    }

    /** 创建已解锁英雄的头像项 */
    private async buildHeroHeadList(refreshVersion: number) {
        this._heroHeadLayoutNode.destroyAllChildren();
        this._heroHeadNodeMap.clear();

        /** 全部英雄运行时列表 */
        const heroRuntimeList = Array.from(app.heroRuntimeData.heroRuntimeMap.values());
        heroRuntimeList.sort((left, right) => left.heroId - right.heroId);
        /** 头像加载任务列表 */
        const loadTaskList: Promise<void>[] = [];
        for (let i = 0; i < heroRuntimeList.length; i++) {
            /** 当前英雄运行时数据 */
            const heroRuntime = heroRuntimeList[i];
            if (!app.heroDataSystem.isHeroUnlocked(heroRuntime.heroId)) {
                continue;
            }
            /** 当前英雄头像项 */
            const heroHeadNode = instantiate(this._heroHeadPrefab);
            this._heroHeadLayoutNode.addChild(heroHeadNode);
            this._heroHeadNodeMap.set(heroRuntime.heroId, heroHeadNode);
            this.bindClickEvent(heroHeadNode, () => {
                this.selectDisplayHero(heroRuntime.heroId);
            });
            loadTaskList.push(this.loadHeroHeadSprite(heroHeadNode, heroRuntime, refreshVersion));
        }
        await Promise.all(loadTaskList);
        if (!this.isHeroHeadRefreshValid(refreshVersion)) {
            return;
        }
        this.refreshHeroHeadState();
    }

    /** 加载单个头像项的角色头像 */
    private async loadHeroHeadSprite(heroHeadNode: Node, heroRuntime: HeroRuntime, refreshVersion: number) {
        /** 角色头像资源 */
        const heroHeadSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            (heroRuntime.heroId === 1 ? 'airborne_face' : 'marine_face') + '/spriteFrame',
            SpriteFrame,
            'lobbyArt',
        );
        if (!this.isHeroHeadRefreshValid(refreshVersion) || !isValid(heroHeadNode, true)) {
            return;
        }
        heroHeadNode.getChildByName('head').getComponent(Sprite).spriteFrame = heroHeadSpriteFrame;
    }

    /** 选择启动页展示英雄 */
    private selectDisplayHero(heroId: number) {
        app.userModel.displayHeroId = heroId;
        this.closeSelf();
    }

    /** 刷新头像选中与展示状态 */
    private refreshHeroHeadState() {
        for (const [heroId, heroHeadNode] of this._heroHeadNodeMap) {
            const isDisplaying = heroId === app.userModel.displayHeroId;
            heroHeadNode.getChildByName('scele').active = isDisplaying;
            /** 展示状态文本 */
            const displayStateLabel = heroHeadNode.getChildByName('stats').getChildByName('txt').getComponent(Label);
            displayStateLabel.string = '展 示 中';
            heroHeadNode.getChildByName('stats').active = isDisplaying;
        }
    }

    /** 判断头像资源刷新是否仍有效 */
    private isHeroHeadRefreshValid(refreshVersion: number) {
        return this._heroHeadRefreshVersion === refreshVersion && isValid(this.node, true);
    }
}
