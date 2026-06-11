import { _decorator, instantiate, Label, Node, Prefab, Sprite, SpriteFrame } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { HeroStats } from '../../entity/hero/heroStats';
const { ccclass, property } = _decorator;

@ccclass('StatusIconList')
export class StatusIconList extends BaseWindow {
    /** 状态栏节点索引 */
    private _statusMap: Map<number, Node> = new Map();

    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this.initStatusIcon();
    }

    /** 初始化状态栏 */
    public async initStatusIcon(){
        const statusIcon = await app.loadResMgr.loadAsset<Prefab>(
            'prefab/common/statusIcon',
            Prefab,
            'battleCommon'
        );

        for(let i = 0; i < 6; i++){
            const newStatusIcon = instantiate(statusIcon);
            this.node.addChild(newStatusIcon);
            this._statusMap.set(i + 1, newStatusIcon);
        }
    }

    /** 刷新整个属性状态栏 */
    public async refreshStatusIconList(heroStats: HeroStats) {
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

} 
