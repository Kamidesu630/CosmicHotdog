import { _decorator, instantiate, Label, Node, ScrollView, Sprite, SpriteFrame } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { HeroRuntime } from '../../cfg/heroRuntimeData';
const { ccclass } = _decorator;

/** 攻击力图标路径 */
const ATTACK_ICON_PATH = "img/icon_heroWindow_attack";
/** 护甲图标路径 */
const ARMOR_ICON_PATH = "img/icon_heroWindow_armor";
/** 暴击伤害图标路径 */
const CRIT_DAMAGE_ICON_PATH = "img/icon_heroWindow_critDamage";
/** 暴击率图标路径 */
const CRIT_RATE_ICON_PATH = "img/icon_heroWindow_critRate";
/** 最大生命图标路径 */
const MAX_HEALTH_ICON_PATH = "img/icon_heroWindow_health";
/** 生命回复图标路径 */
const HEALTH_REGEN_ICON_PATH = "img/icon_heroWindow_hpRegen";
/** 拾取范围图标路径 */
const PICKUP_RANGE_ICON_PATH = "img/icon_heroWindow_pickupRadius";
/** 移动速度图标路径 */
const MOVE_SPEED_ICON_PATH = "img/icon_heroWindow_speed";

/** 英雄属性展示数据 */
interface HeroStatDisplayData {
    /** 属性名称 */
    name: string;
    /** 属性数值 */
    value: number;
    /** 图标资源路径 */
    iconPath: string;
}

@ccclass('heroWindow')
export class HeroWindow extends BaseWindow {
    /** 属性列表节点缓存 */
    private _statsNodeList: Node[] = [];

    constructor(){
        super();
        this.views['home'] = null;
        this.views['statsList'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener(data);
        void this.initializeStatsList();
    }
    
    public addListener(data?:any){
        this.bindClickEvent(this.views['home'].getChildByName('btn'), this.onClickHome);
    }

    /**点击返回启动页*/
    private onClickHome() {
        this.node.destroy();
        app.notification.emit(AppEventType.GAME_START_TAB_WINDOW_CLOSE, 'hero');
    }

    /** 初始化当前选中英雄的属性列表 */
    private async initializeStatsList() {
        await app.heroRuntimeData.ensureInitialized();
        if (!this.isValid) {
            return;
        }

        /** 当前使用英雄编号 */
        const currentHeroId = app.userModel.useHeroId;
        /** 当前使用英雄运行时属性 */
        const heroRuntime = app.heroRuntimeData.getHeroRuntime(currentHeroId);
        /** 属性展示数据列表 */
        const statDisplayDataList = this.buildStatDisplayDataList(heroRuntime);
        /** 属性滚动内容节点 */
        const statsContent = this.views['statsList'].getComponent(ScrollView).content;
        /** 通用属性模板节点 */
        const statsTemplateNode = statsContent.getChildByName('stats');

        this.clearStatsCloneNode();
        this._statsNodeList.push(statsTemplateNode);

        /** 图标加载任务列表 */
        const iconLoadTaskList: Promise<void>[] = [];
        for (let i = 0; i < statDisplayDataList.length; i++) {
            /** 当前属性展示数据 */
            const statDisplayData = statDisplayDataList[i];
            /** 当前属性节点 */
            const statsNode = i === 0 ? statsTemplateNode : this.cloneStatsNode(statsContent, statsTemplateNode);
            this._statsNodeList.push(statsNode);
            this.updateStatText(statsNode, statDisplayData);
            iconLoadTaskList.push(this.updateStatIcon(statsNode, statDisplayData));
        }
        await Promise.all(iconLoadTaskList);
    }

    /** 构建英雄属性展示数据 */
    private buildStatDisplayDataList(heroRuntime: HeroRuntime) {
        return [
            { name: '攻击力', value: heroRuntime.baseAttack, iconPath: ATTACK_ICON_PATH },
            { name: '护甲', value: heroRuntime.armor, iconPath: ARMOR_ICON_PATH },
            { name: '暴击伤害', value: heroRuntime.baseCritDamage, iconPath: CRIT_DAMAGE_ICON_PATH },
            { name: '暴击率', value: heroRuntime.baseCritRate, iconPath: CRIT_RATE_ICON_PATH },
            { name: '生命值', value: heroRuntime.health, iconPath: MAX_HEALTH_ICON_PATH },
            { name: '生命回复', value: heroRuntime.hpRegen, iconPath: HEALTH_REGEN_ICON_PATH },
            { name: '拾取范围', value: heroRuntime.pickupRadius, iconPath: PICKUP_RANGE_ICON_PATH },
            { name: '移动速度', value: heroRuntime.speed, iconPath: MOVE_SPEED_ICON_PATH },
        ] as HeroStatDisplayData[];
    }

    /** 清理此前创建的属性列表克隆节点 */
    private clearStatsCloneNode() {
        for (let i = 1; i < this._statsNodeList.length; i++) {
            /** 当前属性克隆节点 */
            const statsNode = this._statsNodeList[i];
            statsNode.destroy();
        }
        this._statsNodeList.length = 0;
    }

    /** 克隆一个属性通用模板 */
    private cloneStatsNode(statsContent: Node, statsTemplateNode: Node) {
        /** 新属性节点 */
        const newStatsNode = instantiate(statsTemplateNode);
        statsContent.addChild(newStatsNode);
        return newStatsNode;
    }

    /** 更新属性文本 */
    private updateStatText(statsNode: Node, statDisplayData: HeroStatDisplayData) {
        /** 属性文本组件 */
        const statText = statsNode.getChildByName('txt').getComponent(Label);
        statText.string = `${statDisplayData.name}：${statDisplayData.value}`;
    }

    /** 异步加载并更新属性图标 */
    private async updateStatIcon(statsNode: Node, statDisplayData: HeroStatDisplayData) {
        /** 属性图标资源 */
        const statIconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `${statDisplayData.iconPath}/spriteFrame`,
            SpriteFrame,
            'heroWindow',
        );
        if (!this.isValid) {
            return;
        }
        /** 属性图标组件 */
        const statIcon = statsNode.getChildByName('icon').getComponent(Sprite);
        statIcon.spriteFrame = statIconSpriteFrame;
    }

}
