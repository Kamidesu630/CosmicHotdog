import { _decorator, instantiate, Label, Layout, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import app from '../../../../app';
import { readSkillIconBundle, readSkillIconPath } from '../../../../cfg/prefabSkillRuntimeData';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { HeroWeapon } from '../../../entity/hero/heroWeapon';

const { ccclass } = _decorator;

/** 单个技能 DPS 统计行缓存 */
interface SkillStatisticsRowRuntime {
    /** 当前统计行节点 */
    rowNode: Node;
    /** 当前伤害文本组件 */
    damageLabel: Label;
}

/** 靶场 DPS 面板 */
@ccclass('BattleDpsPanel')
export class BattleDpsPanel extends BaseWindow {
    /** 技能累计伤害映射 */
    private _skillDamageMap: Map<number, number> = new Map();

    /** 技能统计行映射 */
    private _skillRowMap: Map<number, SkillStatisticsRowRuntime> = new Map();

    /** 统计模板节点 */
    private _statisticsTemplateNode: Node = null;

    /** 统计内容节点 */
    private _contentNode: Node = null;

    /** 统计视口节点 */
    private _viewNode: Node = null;

    /** 开启按钮节点 */
    private _btnOpenNode: Node = null;

    /** 关闭按钮节点 */
    private _btnCloseNode: Node = null;

    /** 列表节点 */
    private _dpsListNode: Node = null;

    /** 是否正在统计靶场伤害 */
    private _isTracking: boolean = false;

    public initUI(data?: unknown) {
        super.initUI(data);
        this.cacheNodeReference();
        this.initDefaultState();
        this.addListener();
    }

    /** 缓存固定节点引用 */
    private cacheNodeReference() {
        this._btnOpenNode = this.node.getChildByName('btnOpen');
        this._btnCloseNode = this.node.getChildByName('btnClose');
        this._dpsListNode = this.node.getChildByName('dpsList');
        this._viewNode = this._dpsListNode.getChildByName('view');
        this._contentNode = this._viewNode.getChildByName('content');
        this._statisticsTemplateNode = this._contentNode.getChildByName('statistics');
    }

    /** 初始化默认显隐状态 */
    private initDefaultState() {
        this.node.active = false;
        this._btnOpenNode.active = true;
        this._btnCloseNode.active = false;
        this._dpsListNode.active = false;
        this._statisticsTemplateNode.active = false;
    }

    /** 绑定按钮事件 */
    private addListener() {
        this.bindClickEvent(this._btnOpenNode, this.onClickOpenDpsList, true);
        this.bindClickEvent(this._btnCloseNode, this.onClickCloseDpsList, true);
    }

    /** 显示靶场 DPS 节点 */
    public showForTargetRange() {
        this.node.active = true;
        this._btnOpenNode.active = true;
        this._btnCloseNode.active = false;
        this._dpsListNode.active = false;
    }

    /** 隐藏靶场 DPS 节点 */
    public hidePanel() {
        this._isTracking = false;
        this.node.active = false;
        this._btnOpenNode.active = true;
        this._btnCloseNode.active = false;
        this._dpsListNode.active = false;
        this.clearStatisticsRowList();
        this._skillDamageMap.clear();
    }

    /** 开始靶场伤害统计 */
    public async startTracking() {
        this._isTracking = true;
        this._skillDamageMap.clear();
        await this.rebuildSkillStatisticsList();
    }

    /** 刷新靶场技能列表 */
    public async refreshSkillStatisticsList() {
        if (!this._isTracking) {
            return;
        }
        await this.rebuildSkillStatisticsList();
    }

    /** 记录单个技能累计伤害 */
    public recordSkillDamage(skillId: number, damage: number) {
        if (!this._isTracking) {
            return;
        }
        const safeSkillId = skillId | 0;
        if (safeSkillId <= 0) {
            throw new Error(`[BattleDpsPanel] 技能编号非法: skillId=${skillId}`);
        }
        if (!Number.isFinite(damage) || damage < 0) {
            throw new Error(`[BattleDpsPanel] 技能累计伤害非法: skillId=${safeSkillId}, damage=${damage}`);
        }

        const currentDamage = this._skillDamageMap.get(safeSkillId) || 0;
        const nextDamage = currentDamage + damage;
        this._skillDamageMap.set(safeSkillId, nextDamage);
        const rowRuntime = this._skillRowMap.get(safeSkillId);
        if (rowRuntime === undefined) {
            return;
        }
        rowRuntime.damageLabel.string = this.formatDamageValue(nextDamage);
    }

    /** 当前是否正在统计 */
    public get isTracking() {
        return this._isTracking;
    }

    /** 点击展开 DPS 列表 */
    private onClickOpenDpsList() {
        this._dpsListNode.active = true;
        this._btnOpenNode.active = false;
        this._btnCloseNode.active = true;
    }

    /** 点击收起 DPS 列表 */
    private onClickCloseDpsList() {
        this._dpsListNode.active = false;
        this._btnCloseNode.active = false;
        this._btnOpenNode.active = true;
    }

    /** 重建技能统计列表 */
    private async rebuildSkillStatisticsList() {
        this.clearStatisticsRowList();

        /** 当前英雄武器数据 */
        const heroWeapon = app.combatData.heroData.weapon;
        if (!(heroWeapon instanceof HeroWeapon)) {
            throw new Error('[BattleDpsPanel] 当前英雄武器数据不存在');
        }

        /** 当前技能列表 */
        const currentSkillList = app.combatData.heroData.currentSkillList;
        /** 当前技能等级映射 */
        const currentSkillLevelMap = app.combatData.heroData.currentSkillLevelMap;
        for (let i = 0; i < currentSkillList.length; i++) {
            const skillId = currentSkillList[i] | 0;
            const skillLevel = currentSkillLevelMap.get(skillId);
            if (skillLevel === undefined) {
                throw new Error(`[BattleDpsPanel] 当前技能等级不存在: skillId=${skillId}`);
            }
            await this.createSkillStatisticsRow(skillId, skillLevel, heroWeapon);
        }
        this.refreshContentHeight(currentSkillList.length);
    }

    /** 创建单个技能统计行 */
    private async createSkillStatisticsRow(skillId: number, skillLevel: number, heroWeapon: HeroWeapon) {
        /** 当前统计行节点 */
        const rowNode = instantiate(this._statisticsTemplateNode);
        rowNode.active = true;
        this._contentNode.addChild(rowNode);

        const iconSpriteFrame = await this.loadSkillIconSpriteFrame(skillId, skillLevel, heroWeapon);
        const iconSprite = rowNode.getChildByName('icon').getComponent(Sprite);
        iconSprite.spriteFrame = iconSpriteFrame;

        const damageLabel = rowNode.getChildByName('txt_1').getComponent(Label);
        const totalDamage = this._skillDamageMap.get(skillId) || 0;
        damageLabel.string = this.formatDamageValue(totalDamage);

        this._skillRowMap.set(skillId, {
            rowNode: rowNode,
            damageLabel: damageLabel,
        });
    }

    /** 读取单个技能图标资源 */
    private async loadSkillIconSpriteFrame(skillId: number, skillLevel: number, heroWeapon: HeroWeapon) {
        const weaponEntryRuntime = app.weaponEntryRuntimeData.findWeaponEntryRuntimeBySkillId(skillId);
        if (weaponEntryRuntime !== null) {
            const weaponEntryLevelRuntime = weaponEntryRuntime.levelMap.get(skillLevel);
            if (weaponEntryLevelRuntime === undefined) {
                throw new Error(`[BattleDpsPanel] 武器词条等级配置不存在: skillId=${skillId}, level=${skillLevel}, entryId=${weaponEntryRuntime.entryId}`);
            }
            return app.loadResMgr.loadAsset<SpriteFrame>(
                weaponEntryLevelRuntime.icon + '/spriteFrame',
                SpriteFrame,
                weaponEntryLevelRuntime.bundle,
            );
        }

        const skillPreview = app.prefabSkillRuntimeData.getSkillPreview(skillId);
        const bundleName = readSkillIconBundle(skillPreview);
        const iconPath = readSkillIconPath(skillPreview);
        if (iconPath.length <= 0) {
            throw new Error(`[BattleDpsPanel] 主动技能图标路径为空: skillId=${skillId}`);
        }
        void heroWeapon;
        return app.loadResMgr.loadAsset<SpriteFrame>(
            iconPath + '/spriteFrame',
            SpriteFrame,
            bundleName,
        );
    }

    /** 清空全部统计行 */
    private clearStatisticsRowList() {
        const rowRuntimeList = Array.from(this._skillRowMap.values());
        this._skillRowMap.clear();
        for (let i = 0; i < rowRuntimeList.length; i++) {
            rowRuntimeList[i].rowNode.destroy();
        }
    }

    /** 刷新滚动内容高度 */
    private refreshContentHeight(rowCount: number) {
        const contentTransform = this._contentNode.getComponent(UITransform);
        const viewTransform = this._viewNode.getComponent(UITransform);
        const templateTransform = this._statisticsTemplateNode.getComponent(UITransform);
        const layout = this._contentNode.getComponent(Layout);

        const itemHeight = templateTransform.height;
        const spacingY = layout.spacingY;
        let contentHeight = viewTransform.height;
        if (rowCount > 0) {
            contentHeight = itemHeight + (rowCount - 1) * (itemHeight + spacingY);
            if (contentHeight < viewTransform.height) {
                contentHeight = viewTransform.height;
            }
        }
        contentTransform.setContentSize(contentTransform.width, contentHeight);
    }

    /** 格式化伤害显示 */
    private formatDamageValue(totalDamage: number) {
        return String(Math.floor(totalDamage));
    }
}
