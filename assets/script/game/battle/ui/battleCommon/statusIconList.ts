import { _decorator, instantiate, Label, Node, Prefab, Sprite, SpriteFrame } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import app from '../../../../app';
import { HeroStats } from '../../../entity/hero/heroStats';
const { ccclass, property } = _decorator;

/** 状态栏类型 */
export enum expandType {
    weapon = 'weapon',
    stats = 'stats',
}
@ccclass('StatusIconList')
export class StatusIconList extends BaseWindow {
    /** 状态栏节点索引 */
    private _statusMap: Map<number, Node> = new Map();

    /** 初始化任务 */
    private _initTask: Promise<void> = null;

    /**列表类型*/
    public expandType: expandType = expandType.stats;


    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.expandType = data;
        this.addListener();
    }
    
    public addListener(){
        this._initTask = this.initStatusIcon();
    }

    /** 初始化状态栏 */
    public async initStatusIcon(){
        if (this._statusMap.size > 0) {
            return;
        }
        if(this.expandType === expandType.stats){
            const statusIcon = await app.loadResMgr.loadAsset<Prefab>(
                'prefab/common/statusIcon',
                Prefab,
                'battleCommon'
            );

            for(let i = 0; i < app.combatData.heroData.stats.entryTypeLimit; i++){
                const newStatusIcon = instantiate(statusIcon);
                this.node.addChild(newStatusIcon);
                this._statusMap.set(i + 1, newStatusIcon);
            }
        }
        else if(this.expandType === expandType.weapon){
            const statusIcon = await app.loadResMgr.loadAsset<Prefab>(
                'prefab/common/weaponIcon',
                Prefab,
                'battleCommon'
            );

            for(let i = 0; i < app.combatData.heroData.stats.weaponEntryTypeLimit; i++){
                const newStatusIcon = instantiate(statusIcon);
                this.node.addChild(newStatusIcon);
                this._statusMap.set(i + 1, newStatusIcon);
            }
        }
    }

    /** 刷新整个属性状态栏 */
    public async refreshStatusIconList(heroStats: HeroStats) {
        await this.ensureInitialized();
        for (let i = 1; i <= heroStats.entryTypeLimit; i++) {
            const entryId = heroStats.statusSlotEntryMap.get(i);
            if (entryId === undefined) {
                this.clearEntryIcon(i);
                continue;
            }

            const currentLevel = heroStats.getEntryLevel(entryId);
            const entryRuntime = app.entryRuntimeData.getEntryRuntime(entryId);
            const entryLevelRuntime = entryRuntime.levelMap.get(currentLevel);
            if (entryLevelRuntime === undefined) {
                throw new Error(`[StatusIconList] 词条等级配置不存在: entryId=${entryId}, level=${currentLevel}`);
            }
            await this.updateEntryIcon(i, entryLevelRuntime.bundle, entryLevelRuntime.icon, currentLevel);
        }
    }

    /** 刷新整个武器图标栏 */
    public async refreshWeaponIconList(heroStats: HeroStats) {
        await this.ensureInitialized();
        const weaponSkillLevelMap = heroStats.weaponSkillLevelMap;
        const skillIdList = Array.from(weaponSkillLevelMap.keys());
        await this.ensureWeaponIconCount(skillIdList.length);

        for (let i = 1; i <= this._statusMap.size; i++) {
            if (i > skillIdList.length) {
                this.clearEntryIcon(i);
                continue;
            }

            const skillId = skillIdList[i - 1];
            const skillLevel = heroStats.getWeaponSkillLevel(skillId);
            const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
            await this.updateEntryIcon(i, skillRuntime.bundle, skillRuntime.icon, skillLevel);
        }
    }

    /** 更新指定状态位词条图标 */
    public async updateEntryIcon(statusId: number, bundle: string, iconPath: string, levelValue: number) {
        const statusIcon = this._statusMap.get(statusId);
        const activeIcon = statusIcon.getChildByName('active');
        activeIcon.active = true;
        /** 当前词条等级图标 */
        const icon = activeIcon.getChildByName('icon').getChildByName('icon').getComponent(Sprite);
        /** 当前词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            iconPath + '/spriteFrame',
            SpriteFrame,
            bundle,
        );
        icon.spriteFrame = iconSpriteFrame;

        /** 当前词条等级文本 */
        const level = activeIcon.getChildByName('level').getComponent(Label);
        level.string = `Lv.${levelValue}`;
    }

    /** 清空指定状态位显示 */
    private clearEntryIcon(statusId: number) {
        const statusIcon = this._statusMap.get(statusId);
        const activeIcon = statusIcon.getChildByName('active');
        activeIcon.active = false;
    }

    /** 按数量补齐图标节点 */
    private async ensureIconCount(needCount: number) {
        if (needCount <= this._statusMap.size) {
            return;
        }

        const statusIconPrefab = await app.loadResMgr.loadAsset<Prefab>(
            'prefab/common/statusIcon',
            Prefab,
            'battleCommon'
        );
        for (let i = this._statusMap.size; i < needCount; i++) {
            const newStatusIcon = instantiate(statusIconPrefab);
            this.node.addChild(newStatusIcon);
            this._statusMap.set(i + 1, newStatusIcon);
        }
    }

    /** 按数量补齐武器图标节点 */
    private async ensureWeaponIconCount(needCount: number) {
        if (needCount <= this._statusMap.size) {
            return;
        }

        const statusIconPrefab = await app.loadResMgr.loadAsset<Prefab>(
            'prefab/common/weaponIcon',
            Prefab,
            'battleCommon'
        );
        for (let i = this._statusMap.size; i < needCount; i++) {
            const newStatusIcon = instantiate(statusIconPrefab);
            this.node.addChild(newStatusIcon);
            this._statusMap.set(i + 1, newStatusIcon);
        }
    }

    /** 确保状态栏节点初始化完成 */
    private async ensureInitialized() {
        if (this._initTask) {
            await this._initTask;
            return;
        }
        this._initTask = this.initStatusIcon();
        await this._initTask;
    }

} 
