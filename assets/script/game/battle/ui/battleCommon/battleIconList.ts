import { _decorator, Animation, instantiate, Label, Node, Prefab, Sprite, SpriteFrame } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import app from '../../../../app';
import { HeroStats } from '../../../entity/hero/heroStats';
import { BattleWeaponIcon } from './battleWeaponIcon';
const { ccclass } = _decorator;

/** 状态栏类型 */
export enum expandType {
    weapon = 'weapon',
    stats = 'stats',
}
@ccclass('BattleIconList')
export class BattleIconList extends BaseWindow {
    /** 状态栏节点索引 */
    private _statusMap: Map<number, Node> = new Map();

    /** 初始化任务 */
    private _initTask: Promise<void> = null;

    /** 武器图标脚本索引 */
    private _weaponIconMap: Map<number, BattleWeaponIcon> = new Map();

    /**列表类型*/
    public expandType: expandType = expandType.stats;


    constructor(){
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.expandType = data;
        this.addListener();
    }
    
    public addListener(){
    }

    /** 初始化状态栏 */
    public async initStatusIcon(){
        /** 英雄属性脚本 */
        const heroStats = app.combatData.heroData.stats as HeroStats;
        if (this._statusMap.size > 0) {
            return;
        }
        if(this.expandType === expandType.stats){
            const statusIcon = await app.loadResMgr.loadAsset<Prefab>(
                'prefab/common/statusIcon',
                Prefab,
                'battleCommon'
            );

            for(let i = 0; i < heroStats.entryTypeCapacity; i++){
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

            for(let i = 0; i < heroStats.weaponEntryTypeCapacity; i++){
                const newStatusIcon = instantiate(statusIcon);
                const weaponIcon = newStatusIcon.addComponent(BattleWeaponIcon);
                weaponIcon.initUI();
                this.node.addChild(newStatusIcon);
                this._statusMap.set(i + 1, newStatusIcon);
                this._weaponIconMap.set(i + 1, weaponIcon);
            }
        }
    }

    /** 刷新整个属性状态栏 */
    public async refreshStatusIconList(heroStats: HeroStats) {
        await this.ensureInitialized();
        for (let i = 1; i <= heroStats.entryTypeCapacity; i++) {
            if (i > heroStats.entryTypeLimit) {
                this.showLockedIcon(i);
                continue;
            }

            const entryId = heroStats.statusSlotEntryMap.get(i);
            if (entryId === undefined) {
                this.showEmptyIcon(i);
                continue;
            }

            const currentLevel = heroStats.getEntryLevel(entryId);
            const entryRuntime = app.entryRuntimeData.getEntryRuntime(entryId);
            const entryLevelRuntime = app.combatData.isEndlessMode
                ? app.entryRuntimeData.getEntryLevelRuntime(entryId, currentLevel, true) : entryRuntime.levelMap.get(currentLevel);
            if (entryLevelRuntime === undefined) {
                throw new Error(`[BattleIconList] 词条等级配置不存在: entryId=${entryId}, level=${currentLevel}`);
            }
            await this.updateEntryIcon(i, entryLevelRuntime.bundle, entryLevelRuntime.icon, currentLevel);
        }
    }

    /** 刷新整个武器图标栏 */
    public async refreshWeaponIconList(heroStats: HeroStats) {
        await this.ensureInitialized();
        const skillIdList = this.buildWeaponSkillDisplayList(heroStats);
        for (let i = 1; i <= this._statusMap.size; i++) {
            if (i > heroStats.weaponEntryTypeLimit) {
                this.showLockedIcon(i);
                continue;
            }

            if (i > skillIdList.length) {
                this.showEmptyIcon(i);
                continue;
            }

            const skillId = skillIdList[i - 1];
            const skillLevel = heroStats.getWeaponSkillLevel(skillId);
            const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntimeBySkillId(skillId);
            const weaponEntryLevelRuntime = app.combatData.isEndlessMode
                ? app.weaponEntryRuntimeData.getWeaponEntryLevelRuntime(weaponEntryRuntime.entryId, skillLevel, true)
                : weaponEntryRuntime.levelMap.get(skillLevel);
            if (weaponEntryLevelRuntime === undefined) {
                throw new Error(`[BattleIconList] 武器词条等级配置不存在: skillId=${skillId}, level=${skillLevel}, entryId=${weaponEntryRuntime.entryId}`);
            }
            await this.updateWeaponIcon(
                i,
                skillId,
                weaponEntryLevelRuntime.bundle,
                weaponEntryLevelRuntime.icon,
                skillLevel,
                weaponEntryRuntime.isAdvance,
            );
        }
        this.refreshWeaponCooldown();
    }

    /** 刷新武器冷却显示 */
    public refreshWeaponCooldown() {
        if (this.expandType !== expandType.weapon) {
            return;
        }
        const heroNode = app.combatData.heroData.node;
        if (heroNode === null) {
            return;
        }
        const iconList = Array.from(this._weaponIconMap.values());
        for (let i = 0; i < iconList.length; i++) {
            const weaponIcon = iconList[i];
            const skillId = weaponIcon.skillId;
            if (skillId <= 0) {
                continue;
            }
            if (!app.combatData.battleSkillSystem.hasRegisteredSkillById(heroNode, skillId)) {
                continue;
            }
            const cooldownProgress = app.combatData.battleSkillSystem.getAutoSkillCooldownProgress(heroNode, skillId);
            weaponIcon.updateCooldown(cooldownProgress);
        }
    }

    /** 构建武器图标显示顺序 */
    private buildWeaponSkillDisplayList(heroStats: HeroStats) {
        if (app.combatData.useCityRifle) return [];
        const heroWeapon = app.combatData.heroData.weapon;
        const weaponSkillIdList: number[] = [];
        if (heroWeapon !== null) {
            const ownedWeaponSkillIdList = heroWeapon.getOwnedWeaponSkillIdList();
            for (let i = 0; i < ownedWeaponSkillIdList.length; i++) {
                weaponSkillIdList.push(ownedWeaponSkillIdList[i] | 0);
            }
            return weaponSkillIdList;
        }

        const fallbackSkillIdList = Array.from(heroStats.weaponSkillLevelMap.keys());
        for (let i = 0; i < fallbackSkillIdList.length; i++) {
            weaponSkillIdList.push(fallbackSkillIdList[i] | 0);
        }
        return weaponSkillIdList;
    }

    /** 更新指定状态位词条图标 */
    public async updateEntryIcon(statusId: number, bundle: string, iconPath: string, levelValue: number, isAdvance: boolean = false) {
        const statusIcon = this._statusMap.get(statusId);
        const activeIcon = statusIcon.getChildByName('active');
        const lockIcon = statusIcon.getChildByName('lock');
        const lightNode = statusIcon.getChildByName('light');
        activeIcon.active = true;
        lockIcon.active = false;
        /** 当前词条等级图标 */
        const icon = activeIcon.getChildByName('icon').getChildByName('icon').getComponent(Sprite);
        /** 当前词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            iconPath + '/spriteFrame',
            SpriteFrame,
            bundle,
        );
        icon.spriteFrame = iconSpriteFrame;

        /** 属性词条等级容器 */
        const levelNode = statusIcon.getChildByName('level');
        levelNode.active = true;
        levelNode.getChildByName('txt').getComponent(Label).string = `Lv.${levelValue}`;
        if (isAdvance) {
            lightNode.active = true;
            const lightAnimation = lightNode.getComponent(Animation);
            lightAnimation.play();
            return;
        }

        lightNode.active = false;
    }

    /** 更新指定武器槽图标 */
    private async updateWeaponIcon(
        statusId: number,
        skillId: number,
        bundle: string,
        iconPath: string,
        levelValue: number,
        isAdvance: boolean = false,
    ) {
        const weaponIcon = this._weaponIconMap.get(statusId);
        if (weaponIcon === undefined) {
            throw new Error(`[BattleIconList] 武器图标脚本不存在: statusId=${statusId}`);
        }
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            iconPath + '/spriteFrame',
            SpriteFrame,
            bundle,
        );
        weaponIcon.showWeapon(skillId, iconSpriteFrame, levelValue, isAdvance);
    }

    /** 清空指定状态位显示 */
    private clearEntryIcon(statusId: number) {
        const statusIcon = this._statusMap.get(statusId);
        statusIcon.getChildByName('level').active = false;
        const activeIcon = statusIcon.getChildByName('active');
        const lightNode = statusIcon.getChildByName('light');
        activeIcon.active = false;
        lightNode.active = false;
    }

    /** 显示空槽图标 */
    private showEmptyIcon(statusId: number) {
        if (this.expandType === expandType.weapon) {
            const weaponIcon = this._weaponIconMap.get(statusId);
            if (weaponIcon === undefined) {
                throw new Error(`[BattleIconList] 武器空槽脚本不存在: statusId=${statusId}`);
            }
            weaponIcon.showEmpty();
            return;
        }
        const statusIcon = this._statusMap.get(statusId);
        const lockIcon = statusIcon.getChildByName('lock');
        this.clearEntryIcon(statusId);
        lockIcon.active = false;
    }

    /** 显示锁定槽图标 */
    private showLockedIcon(statusId: number) {
        if (this.expandType === expandType.weapon) {
            const weaponIcon = this._weaponIconMap.get(statusId);
            if (weaponIcon === undefined) {
                throw new Error(`[BattleIconList] 武器锁槽脚本不存在: statusId=${statusId}`);
            }
            weaponIcon.showLocked();
            return;
        }
        const statusIcon = this._statusMap.get(statusId);
        const activeIcon = statusIcon.getChildByName('active');
        const lockIcon = statusIcon.getChildByName('lock');
        const lightNode = statusIcon.getChildByName('light');
        activeIcon.active = false;
        lockIcon.active = true;
        lightNode.active = false;
        statusIcon.getChildByName('level').active = false;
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
