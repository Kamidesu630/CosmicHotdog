import { Animation, AnimationClip, Label, Node, Sprite } from 'cc';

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

    /** 火焰零进度横坐标 */
    private _effectStartPositionX: number = 0;

    /** 火焰零进度纵坐标 */
    private _effectStartPositionY: number = 0;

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
        this._effectStartPositionX = this._effectNode.position.x;
        this._effectStartPositionY = this._effectNode.position.y;

        /** 常驻火焰动画组件 */
        const effectAnimation = this._effectNode.getChildByName('blueFire').getComponent(Animation);
        /** 常驻火焰动画状态 */
        effectAnimation.play();
        const effectAnimationState = effectAnimation.getState(effectAnimation.defaultClip.name);
        effectAnimationState.wrapMode = AnimationClip.WrapMode.Loop;
    }

    /** 根据圆环进度刷新火焰位置 */
    private updateExpEffectPosition(fillRange: number) {
        /** 正向填充经 X 镜像后在画面中为顺时针 */
        const radians = -fillRange * Math.PI * 2;
        const cos = Math.cos(radians);
        const sin = Math.sin(radians);
        const positionX = this._effectStartPositionX * cos - this._effectStartPositionY * sin;
        const positionY = this._effectStartPositionX * sin + this._effectStartPositionY * cos;
        this._effectNode.setPosition(positionX, positionY, 0);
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
        this._levelText.string = '' + level;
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
