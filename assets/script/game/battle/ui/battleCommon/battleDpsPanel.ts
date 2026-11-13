import { _decorator, instantiate, Label, Layout, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import app from '../../../../app';
import { readSkillIconBundle, readSkillIconPath } from '../../../../cfg/skillRuntimeData';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 单个技能 DPS 统计行缓存 */
interface SkillStatisticsRowRuntime {
    /** 当前统计行节点 */
    rowNode: Node;
    /** 当前伤害文本组件 */
    damageLabel: Label;
}

/** 汇总统计行缓存 */
interface SummaryStatisticsRowRuntime {
    /** 当前统计行节点 */
    rowNode: Node;
    /** 当前数值文本组件 */
    valueLabel: Label;
}

/** 靶场 DPS 面板 */
@ccclass('BattleDpsPanel')
export class BattleDpsPanel extends BaseWindow {
    /** 汇总图标所属分包 */
    private static readonly SUMMARY_ICON_BUNDLE = 'common';

    /** 总伤图标路径 */
    private static readonly TOTAL_DAMAGE_ICON_PATH = 'icon/icon_common_statistics';

    /** DPS 图标路径 */
    private static readonly DPS_ICON_PATH = 'icon/icon_common_dps';

    /** 技能累计伤害映射 */
    private _skillDamageMap: Map<number, number> = new Map();

    /** 技能统计行映射 */
    private _skillRowMap: Map<number, SkillStatisticsRowRuntime> = new Map();

    /** 总伤统计行 */
    private _totalDamageRow: SummaryStatisticsRowRuntime = null;

    /** DPS 统计行 */
    private _dpsRow: SummaryStatisticsRowRuntime = null;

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

    /** 重置统计按钮节点 */
    private _btnResetNode: Node = null;

    /** 是否正在统计靶场伤害 */
    private _isTracking: boolean = false;

    /** 当前靶场累计秒数 */
    private _trackingElapsedSeconds: number = 0;

    /** DPS 文本刷新间隔 */
    private _dpsRefreshInterval: number = 0.1;

    /** DPS 文本刷新累计时间 */
    private _dpsRefreshAccumulator: number = 0;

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
        this._btnResetNode = this._dpsListNode.getChildByName('btn_1');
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
        this.bindClickEvent(this._btnResetNode, this.onClickResetStatistics, true);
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
        this._trackingElapsedSeconds = 0;
        this._dpsRefreshAccumulator = 0;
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
        await this.resetStatistics();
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
            throw new Error(`[BattleDpsPanel] 技能统计行不存在: skillId=${safeSkillId}`);
        }
        rowRuntime.damageLabel.string = this.formatDamageValue(nextDamage);
        this.refreshSummaryRowDisplay();
    }

    /** 当前是否正在统计 */
    public get isTracking() {
        return this._isTracking;
    }

    protected update(dt: number) {
        if (!this._isTracking) {
            return;
        }
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (app.combatData.isBattleTransitionPlaying) {
            return;
        }
        if (dt <= 0) {
            return;
        }
        this._trackingElapsedSeconds += dt;
        this._dpsRefreshAccumulator += dt;
        if (this._dpsRefreshAccumulator < this._dpsRefreshInterval) {
            return;
        }
        this._dpsRefreshAccumulator = 0;
        this.refreshDpsRowDisplay();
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

    /** 点击重置全部伤害统计 */
    private async onClickResetStatistics() {
        await this.resetStatistics();
    }

    /** 重建技能统计列表 */
    private async rebuildSkillStatisticsList() {
        this.clearStatisticsRowList();

        /** 当前技能列表 */
        const currentSkillList = app.combatData.heroData.currentSkillList;
        /** 当前技能等级映射 */
        const currentSkillLevelMap = app.combatData.heroData.currentSkillLevelMap;
        await this.createSummaryStatisticsRow(
            BattleDpsPanel.TOTAL_DAMAGE_ICON_PATH,
            this.formatDamageValue(this.getTotalDamageValue()),
            true,
        );
        await this.createSummaryStatisticsRow(
            BattleDpsPanel.DPS_ICON_PATH,
            this.formatDamageValue(this.buildCurrentDpsValue()),
            false,
        );
        for (let i = 0; i < currentSkillList.length; i++) {
            const skillId = currentSkillList[i] | 0;
            const skillLevel = currentSkillLevelMap.get(skillId);
            if (skillLevel === undefined) {
                throw new Error(`[BattleDpsPanel] 当前技能等级不存在: skillId=${skillId}`);
            }
            await this.createSkillStatisticsRow(skillId, skillLevel);
        }
        this.refreshContentHeight(currentSkillList.length + 2);
    }

    /** 创建汇总统计行 */
    private async createSummaryStatisticsRow(iconPath: string, valueText: string, isTotalDamage: boolean) {
        /** 当前统计行节点 */
        const rowNode = instantiate(this._statisticsTemplateNode);
        rowNode.active = true;
        this._contentNode.addChild(rowNode);

        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            iconPath + '/spriteFrame',
            SpriteFrame,
            BattleDpsPanel.SUMMARY_ICON_BUNDLE,
        );
        const iconSprite = rowNode.getChildByName('icon').getComponent(Sprite);
        iconSprite.spriteFrame = iconSpriteFrame;

        const valueLabel = rowNode.getChildByName('txt_1').getComponent(Label);
        valueLabel.string = valueText;

        const summaryRowRuntime: SummaryStatisticsRowRuntime = {
            rowNode: rowNode,
            valueLabel: valueLabel,
        };
        if (isTotalDamage) {
            this._totalDamageRow = summaryRowRuntime;
            return;
        }
        this._dpsRow = summaryRowRuntime;
    }

    /** 创建单个技能统计行 */
    private async createSkillStatisticsRow(skillId: number, skillLevel: number) {
        /** 当前统计行节点 */
        const rowNode = instantiate(this._statisticsTemplateNode);
        rowNode.active = true;
        this._contentNode.addChild(rowNode);

        const iconSpriteFrame = await this.loadSkillIconSpriteFrame(skillId, skillLevel);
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
    private async loadSkillIconSpriteFrame(skillId: number, skillLevel: number) {
        const weaponEntryRuntime = app.weaponEntryRuntimeData.findWeaponEntryRuntimeBySkillId(skillId);
        if (weaponEntryRuntime !== null) {
            const weaponEntryLevelRuntime = app.combatData.isEndlessMode
                ? app.weaponEntryRuntimeData.getWeaponEntryLevelRuntime(weaponEntryRuntime.entryId, skillLevel, true)
                : weaponEntryRuntime.levelMap.get(skillLevel);
            if (weaponEntryLevelRuntime === undefined) {
                throw new Error(`[BattleDpsPanel] 武器词条等级配置不存在: skillId=${skillId}, level=${skillLevel}, entryId=${weaponEntryRuntime.entryId}`);
            }
            return app.loadResMgr.loadAsset<SpriteFrame>(
                weaponEntryLevelRuntime.icon + '/spriteFrame',
                SpriteFrame,
                weaponEntryLevelRuntime.bundle,
            );
        }

        const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(skillId);
        const bundleName = readSkillIconBundle(skillRuntimeConfig);
        const iconPath = readSkillIconPath(skillRuntimeConfig);
        if (iconPath.length <= 0) {
            throw new Error(`[BattleDpsPanel] 主动技能图标路径为空: skillId=${skillId}`);
        }
        return app.loadResMgr.loadAsset<SpriteFrame>(
            iconPath + '/spriteFrame',
            SpriteFrame,
            bundleName,
        );
    }

    /** 清空全部统计行 */
    private clearStatisticsRowList() {
        if (this._totalDamageRow !== null) {
            this._totalDamageRow.rowNode.destroy();
            this._totalDamageRow = null;
        }
        if (this._dpsRow !== null) {
            this._dpsRow.rowNode.destroy();
            this._dpsRow = null;
        }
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

    /** 重置全部统计并重新开始计时 */
    private async resetStatistics() {
        this._trackingElapsedSeconds = 0;
        this._dpsRefreshAccumulator = 0;
        this._skillDamageMap.clear();
        await this.rebuildSkillStatisticsList();
        this.refreshSummaryRowDisplay();
    }

    /** 刷新汇总统计行显示 */
    private refreshSummaryRowDisplay() {
        this.refreshTotalDamageRowDisplay();
        this.refreshDpsRowDisplay();
    }

    /** 刷新总伤统计行显示 */
    private refreshTotalDamageRowDisplay() {
        if (this._totalDamageRow === null) {
            return;
        }
        this._totalDamageRow.valueLabel.string = this.formatDamageValue(this.getTotalDamageValue());
    }

    /** 刷新 DPS 统计行显示 */
    private refreshDpsRowDisplay() {
        if (this._dpsRow === null) {
            return;
        }
        this._dpsRow.valueLabel.string = this.formatDamageValue(this.buildCurrentDpsValue());
    }

    /** 获取总伤累计值 */
    private getTotalDamageValue() {
        let totalDamage = 0;
        const damageValueIterator = this._skillDamageMap.values();
        for (let currentValue = damageValueIterator.next(); !currentValue.done; currentValue = damageValueIterator.next()) {
            totalDamage += currentValue.value;
        }
        return totalDamage;
    }

    /** 计算当前 DPS 数值 */
    private buildCurrentDpsValue() {
        if (this._trackingElapsedSeconds <= 0) {
            return 0;
        }
        return this.getTotalDamageValue() / this._trackingElapsedSeconds;
    }
}
