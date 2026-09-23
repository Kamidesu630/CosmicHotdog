import { _decorator, Animation, Node, Sprite, SpriteFrame } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 武器技能图标脚本 */
@ccclass('BattleWeaponIcon')
export class BattleWeaponIcon extends BaseWindow {
    /** 激活态节点 */
    private _activeNode: Node = null;

    /** 锁定态节点 */
    private _lockNode: Node = null;

    /** 进阶光效节点 */
    private _lightNode: Node = null;

    /** 冷却根节点 */
    private _cooldownNode: Node = null;

    /** 冷却黑遮罩节点 */
    private _cooldownMaskNode: Node = null;

    /** 冷却进度条组件 */
    private _cooldownProgressSprite: Sprite = null;

    /** 图标组件 */
    private _iconSprite: Sprite = null;

    // 武器等级显示暂时停用
    // private _levelBgNode: Node = null;
    // private _levelLabel: Label = null;

    /** 光效动画组件 */
    private _lightAnimation: Animation = null;

    /** 当前绑定技能编号 */
    private _skillId: number = 0;

    constructor() {
        super();
        this.views['active'] = null;
        this.views['lock'] = null;
        this.views['light'] = null;
        this.views['cooldown'] = null;
        this.views['mask'] = null;
        this.views['cooldownProgress'] = null;
        this.views['iconImage'] = null;
        // 武器等级节点注册暂时停用
        // this.views['levelBg'] = null;
        // this.views['level'] = null;
    }

    /** 初始化图标节点缓存 */
    public initUI() {
        super.initUI();
        this.addListener();
    }

    /** 初始化图标节点与展示状态 */
    private addListener() {
        this._activeNode = this.views['active'];
        this._lockNode = this.views['lock'];
        this._lightNode = this.views['light'];
        this._cooldownNode = this.views['cooldown'];
        this._cooldownMaskNode = this.views['mask'];
        this._cooldownProgressSprite = this.views['cooldownProgress'].getComponent(Sprite);
        this._iconSprite = this.views['iconImage'].getComponent(Sprite);
        // 武器等级节点缓存暂时停用
        // this._levelBgNode = this.views['levelBg'];
        // this._levelLabel = this.views['level'].getComponent(Label);
        this._lightAnimation = this._lightNode.getComponent(Animation);
        this.showEmpty();
    }

    /** 显示武器图标 */
    public showWeapon(skillId: number, iconSpriteFrame: SpriteFrame, levelValue: number, isAdvance: boolean) {
        this._skillId = skillId | 0;
        this._activeNode.active = true;
        this._lockNode.active = false;
        this._cooldownNode.active = true;
        this._iconSprite.spriteFrame = iconSpriteFrame;
        if (isAdvance) {
            // this._levelBgNode.active = false;
            this._lightNode.active = true;
            this._lightAnimation.play();
        }
        else {
            // 武器等级显示暂时停用，仅保留武器图标
            // this._levelBgNode.active = true;
            this._lightNode.active = false;
            // this._levelLabel.string = `Lv.${levelValue}`;
        }
        this.showReady();
    }

    /** 显示空槽 */
    public showEmpty() {
        this._skillId = 0;
        this._activeNode.active = false;
        this._lockNode.active = false;
        this._lightNode.active = false;
        this._cooldownNode.active = false;
        this._cooldownMaskNode.active = false;
        this._cooldownProgressSprite.fillRange = 0;
    }

    /** 显示锁定槽 */
    public showLocked() {
        this._skillId = 0;
        this._activeNode.active = false;
        this._lockNode.active = true;
        this._lightNode.active = false;
        this._cooldownNode.active = false;
        this._cooldownMaskNode.active = false;
        this._cooldownProgressSprite.fillRange = 0;
    }

    /** 刷新冷却显示 */
    public updateCooldown(progress: number) {
        if (this._skillId <= 0) {
            return;
        }
        const safeProgress = this.clampProgress(progress);
        this._cooldownNode.active = true;
        if (safeProgress > 0) {
            this._cooldownMaskNode.active = true;
            this._cooldownProgressSprite.fillRange = safeProgress;
            return;
        }
        this.showReady();
    }

    /** 显示技能已就绪 */
    public showReady() {
        this._cooldownNode.active = true;
        this._cooldownMaskNode.active = false;
        this._cooldownProgressSprite.fillRange = 0;
    }

    /** 当前绑定技能编号 */
    public get skillId() {
        return this._skillId;
    }

    /** 限制冷却进度范围 */
    private clampProgress(progress: number) {
        if (progress <= 0) {
            return 0;
        }
        if (progress >= 1) {
            return 1;
        }
        return progress;
    }
}
