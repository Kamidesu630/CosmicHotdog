import { Animation, AnimationClip, isValid, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import app from '../../../../app';

/** 战斗经验面板 */
export class ExpPanel {
    /** 经验根节点 */
    private _expRoot: Node;

    /** 经验文本缓存 */
    private _expText: Label = null;

    /** 等级文本 */
    private _levelText: Label = null;

    /** 经验进度条 */
    private _expProgress: Sprite = null;

    /** 常驻经验火焰节点 */
    private _effectNode: Node = null;

    /** 城市进度亮点，保留父节点作为飞行目标与抵达缩放容器。 */
    private _cityTip: Sprite = null;

    /** 火焰零进度横坐标 */
    private _effectStartPositionX: number = 0;

    /** 火焰满进度横坐标 */
    private _effectEndPositionX: number = 0;

    /** 火焰纵坐标 */
    private _effectPositionY: number = 0;

    /** 经验目标值 */
    private _targetExp: number = 0;

    /** 经验显示值 */
    private _displayExp: number = 0;

    /** 下一级经验目标值 */
    private _targetNextLevelExp: number = 1;

    /** 下一级经验显示值 */
    private _displayNextLevelExp: number = 1;

    /** 经验条目标进度 */
    private _targetExpProgress: number = 0;

    /** 经验条显示进度 */
    private _displayExpProgress: number = 0;

    /** 当前等级显示值 */
    private _displayLevel: number = 1;

    /** 经验数字过渡速度 */
    private _expNumberSmoothSpeed: number = 18;

    /** 经验条过渡速度 */
    private _expBarSmoothSpeed: number = 12;

    constructor(expRoot: Node) {
        this._expRoot = expRoot;
    }

    /** 初始化经验显示 */
    public init(experience: number, nextLevelExp: number, level: number) {
        this._expText = this._expRoot.getChildByName('txt').getComponent(Label);
        this._levelText = this._expRoot.getChildByName('level').getComponent(Label);
        this._expProgress = this._expRoot.getChildByName('bar').getComponent(Sprite);
        this.initExpEffect();
        this.updateExp(experience, nextLevelExp, level);
        this._displayExp = this._targetExp;
        this._displayNextLevelExp = this._targetNextLevelExp;
        this._displayExpProgress = this._targetExpProgress;
        this.refreshExpText(this._displayExp, this._displayNextLevelExp);
        this.refreshLevelText(this._displayLevel);
        this.updateExpProgress(this._displayExpProgress);
    }

    /** 更新经验目标值 */
    public updateExp(experience: number, nextLevelExp: number, level: number) {
        if (level !== this._displayLevel) {
            this._displayLevel = level;
            this.refreshLevelText(level);
            this._displayExp = 0;
            this._displayNextLevelExp = nextLevelExp;
            this._displayExpProgress = 0;
            this.refreshExpText(this._displayExp, this._displayNextLevelExp);
            this.updateExpProgress(this._displayExpProgress);
        }

        this._targetExp = experience;
        this._targetNextLevelExp = nextLevelExp;
        this._targetExpProgress = this.buildExpProgress(experience, nextLevelExp);
    }

    /** 逐帧刷新经验显示 */
    public tick(dt: number) {
        if (this._displayExp !== this._targetExp) {
            this._displayExp = this.moveDisplayValue(this._displayExp, this._targetExp, dt, this._expNumberSmoothSpeed);
        }

        if (this._displayNextLevelExp !== this._targetNextLevelExp) {
            this._displayNextLevelExp = this.moveDisplayValue(this._displayNextLevelExp, this._targetNextLevelExp, dt, this._expNumberSmoothSpeed);
        }

        if (this._displayExpProgress !== this._targetExpProgress) {
            this._displayExpProgress = this.moveDisplayProgress(this._displayExpProgress, this._targetExpProgress, dt, this._expBarSmoothSpeed);
            this.updateExpProgress(this._displayExpProgress);
        }

        this.refreshExpText(this._displayExp, this._displayNextLevelExp);
    }

    /** 更新经验进度条 */
    private updateExpProgress(fillRange: number) {
        this._expProgress.fillRange = fillRange;
        this.updateExpEffectPosition(fillRange);
    }

    /** 初始化常驻经验火焰 */
    private initExpEffect() {
        this._effectNode = this._expRoot.getChildByName('effect');
        /** 经验条尺寸组件 */
        const progressTransform = this._expProgress.node.getComponent(UITransform);
        /** 经验条实际宽度 */
        const progressWidth = progressTransform.contentSize.width * this._expProgress.node.scale.x;
        this._effectStartPositionX = this._expProgress.node.position.x - progressWidth * progressTransform.anchorX;
        this._effectEndPositionX = this._effectStartPositionX + progressWidth;
        this._effectPositionY = this._effectNode.position.y;

        /** 常驻火焰动画组件 */
        const effectAnimation = this._effectNode.getChildByName('blueFire').getComponent(Animation);
        if (app.combatData.mapId !== 0 || app.combatData.isEndlessMode) {
            /** 复用抵达时缩放的子树，正式关与无尽不播放旧序列帧。 */
            const tip = effectAnimation.node.getChildByName('img').getComponent(Sprite);
            this._cityTip = tip;
            tip.spriteFrame = null;
            /** 抵消原火焰基线下移的 3.109 设计点，保留飞行目标和抵达缩放。 */
            tip.node.setPosition(0, 17.6, 0);
            tip.node.setScale(1, 1, 1);
            tip.node.getComponent(UITransform).setContentSize(108, 108);
            this.loadCityTip(tip);
            return;
        }
        /** 常驻火焰动画状态 */
        effectAnimation.play();
        const effectAnimationState = effectAnimation.getState(effectAnimation.defaultClip.name);
        effectAnimationState.wrapMode = AnimationClip.WrapMode.Loop;
    }

    /** HUD 与地图并发初始化，离场后不回填异步图帧。 */
    private async loadCityTip(tip: Sprite) {
        /** 城市经验进度端点图。 */
        const frame = await app.loadResMgr.loadAsset<SpriteFrame>('cityFeedback/xpTip/spriteFrame', SpriteFrame, 'battleCommon');
        if (isValid(tip, true)) tip.spriteFrame = frame;
    }

    /** 根据长条进度刷新游标位置 */
    private updateExpEffectPosition(fillRange: number) {
        if (this._cityTip) this._cityTip.enabled = fillRange > 0;
        /** 游标当前横坐标 */
        const positionX = this._effectStartPositionX
            + (this._effectEndPositionX - this._effectStartPositionX) * fillRange;
        this._effectNode.setPosition(positionX, this._effectPositionY, 0);
    }

    /** 推进整数显示值 */
    private moveDisplayValue(currentValue: number, targetValue: number, dt: number, smoothSpeed: number) {
        if (currentValue === targetValue) {
            return currentValue;
        }

        const distance = targetValue - currentValue;
        let step = Math.ceil(Math.abs(distance) * dt * smoothSpeed);
        if (step < 1) {
            step = 1;
        }
        if (step > Math.abs(distance)) {
            step = Math.abs(distance);
        }

        if (distance > 0) {
            return currentValue + step;
        }
        return currentValue - step;
    }

    /** 推进进度条显示值 */
    private moveDisplayProgress(currentValue: number, targetValue: number, dt: number, smoothSpeed: number) {
        const distance = targetValue - currentValue;
        if (Math.abs(distance) <= 0.001) {
            return targetValue;
        }
        return currentValue + distance * Math.min(1, dt * smoothSpeed);
    }

    /** 刷新经验文本 */
    private refreshExpText(experience: number, nextLevelExp: number) {
        if (nextLevelExp <= 0) {
            this._expText.string = '-/-';
            return;
        }
        this._expText.string = experience + ' / ' + nextLevelExp;
    }

    /** 刷新等级文本 */
    private refreshLevelText(level: number) {
        this._levelText.string = 'Lv.' + level;
    }

    /** 构建经验进度值 */
    private buildExpProgress(experience: number, nextLevelExp: number) {
        if (nextLevelExp <= 0) {
            return 1;
        }
        const progress = experience / nextLevelExp;
        if (progress < 0) {
            return 0;
        }
        if (progress > 1) {
            return 1;
        }
        return progress;
    }
}
