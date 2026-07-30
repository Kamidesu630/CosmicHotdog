import { _decorator, Color, Label, Node, Tween, tween, UIOpacity, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';

const { ccclass } = _decorator;

/** 飘字初始化数据 */
export interface ShowNumberInitData {
    /** 最终显示文本 */
    text: string;
    /** 是否为暴击 */
    isCritical: boolean;
}

@ccclass('ShowNumber')
export class ShowNumber extends BaseWindow {
    /** 普通伤害颜色 */
    private _normalColor: Color = new Color(255, 255, 255, 255);

    /** 暴击伤害颜色 */
    private _criticalColor: Color = new Color(255, 65, 65, 255);

    /** 普通伤害描边颜色 */
    private _normalOutlineColor: Color = new Color(0, 0, 0, 255);

    /** 暴击伤害描边颜色 */
    private _criticalOutlineColor: Color = new Color(255, 255, 255, 255);

    /** 普通伤害字体大小 */
    private _normalFontSize: number = 40;

    /** 暴击伤害字体大小 */
    private _criticalFontSize: number = 55;

    /** 根节点透明度组件 */
    private _uiOpacity: UIOpacity = null;

    /** 根节点文本组件 */
    private _label: Label = null;

    /** 暴击标识图片节点 */
    private _criticalImage: Node = null;

    /** 起始随机偏移范围 X */
    private _startRandomOffsetX: number = 24;

    /** 起始随机偏移范围 Y */
    private _startRandomOffsetY: number = 12;

    /** 横向弹跳最小距离 */
    private _jumpOffsetMinX: number = 30;

    /** 横向弹跳最大距离 */
    private _jumpOffsetMaxX: number = 70;

    /** 纵向上跳最小距离 */
    private _jumpOffsetMinY: number = 60;

    /** 纵向上跳最大距离 */
    private _jumpOffsetMaxY: number = 100;

    /** 纵向落点最小距离 */
    private _fallOffsetMinY: number = 20;

    /** 纵向落点最大距离 */
    private _fallOffsetMaxY: number = 45;

    /** 上跳时长 */
    private _jumpDuration: number = 0.10;

    /** 下落时长 */
    private _fallDuration: number = 0.65;

    /** 渐隐延迟 */
    private _fadeDelay: number = 0.3;

    /** 飘字回收时通知活跃列表的回调 */
    private _recycleHandler: (node: Node) => void = null;

    constructor(){
        super();
    }

    /** 在目标头顶显示受击数值 */
    public static showDamage(targetNode: Node, damageValue: number, isCritical: boolean) {
        /** 当前显示数值 */
        const displayDamage = Math.round(damageValue);
        if (displayDamage <= 0) {
            return;
        }

        /** 当前受击点节点 */
        /** 目标身体锚点 */
        const bodyNode = app.combatData.unitRegistrySystem.getBodyByNode(targetNode);
        /** 当前飘字世界坐标快照 */
        const worldPosition = new Vec3();
        bodyNode.getWorldPosition(worldPosition);

        /** 当前飘字初始化数据 */
        const initData: ShowNumberInitData = {
            text: displayDamage.toLocaleString(),
            isCritical: isCritical,
        };
        app.combatData.damageNumberSystem.enqueue(initData, worldPosition);
    }

    public initUI(data?: ShowNumberInitData): void {
        super.initUI();
        this.refresh(data);
    }

    /** 重置显示内容并重新播放飘字动画 */
    public refresh(data: ShowNumberInitData) {
        this.node.active = true;
        this._ensureComponentCache();
        this._uiOpacity.opacity = 255;
        this._label.string = data.text;
        this._label.fontSize = data.isCritical ? this._criticalFontSize : this._normalFontSize;
        this._label.color = data.isCritical ? this._criticalColor : this._normalColor;
        this._label.outlineColor = data.isCritical ? this._criticalOutlineColor : this._normalOutlineColor;
        this._criticalImage.active = data.isCritical;
        this.addListener();
    }

    /** 设置飘字回收通知 */
    public setRecycleHandler(handler: (node: Node) => void) {
        this._recycleHandler = handler;
    }

    /** 立即停止动画并回收飘字 */
    public recycleImmediately() {
        this._recycleSelf();
    }
    
    public addListener(){
        /** 当前初始坐标 */
        const startPosition = this.node.position.clone();
        /** 当前随机起始坐标 */
        const randomStartPosition = this._buildRandomStartPosition(startPosition);
        this.node.setPosition(randomStartPosition);
        this._playTween(randomStartPosition);
    }

    /** 确保缓存组件 */
    private _ensureComponentCache() {
        if (this._label === null) {
            this._label = this.node.getComponent(Label);
        }
        if (this._criticalImage === null) {
            this._criticalImage = this.node.getChildByName('img');
        }
        if (this._uiOpacity === null) {
            const cachedOpacity = this.node.getComponent(UIOpacity);
            if (cachedOpacity !== null) {
                this._uiOpacity = cachedOpacity;
            } else {
                this._uiOpacity = this.node.addComponent(UIOpacity);
            }
        }
    }

    /** 构建随机起始坐标 */
    private _buildRandomStartPosition(basePosition: Vec3) {
        /** 当前随机偏移 X */
        const randomOffsetX = this._randomRange(-this._startRandomOffsetX, this._startRandomOffsetX);
        /** 当前随机偏移 Y */
        const randomOffsetY = this._randomRange(-this._startRandomOffsetY, this._startRandomOffsetY);
        return new Vec3(
            basePosition.x + randomOffsetX,
            basePosition.y + randomOffsetY,
            basePosition.z,
        );
    }

    /** 播放飘字动画 */
    private _playTween(startPosition: Vec3) {
        Tween.stopAllByTarget(this.node);
        Tween.stopAllByTarget(this._uiOpacity);

        /** 当前横向方向 */
        const directionX = Math.random() < 0.5 ? -1 : 1;
        /** 当前横向弹跳距离 */
        const jumpOffsetX = directionX * this._randomRange(this._jumpOffsetMinX, this._jumpOffsetMaxX);
        /** 当前纵向上跳距离 */
        const jumpOffsetY = this._randomRange(this._jumpOffsetMinY, this._jumpOffsetMaxY);
        /** 当前纵向落点距离 */
        const fallOffsetY = this._randomRange(this._fallOffsetMinY, this._fallOffsetMaxY);
        /** 当前上跳坐标 */
        const jumpPosition = new Vec3(
            startPosition.x + jumpOffsetX,
            startPosition.y + jumpOffsetY,
            startPosition.z,
        );
        /** 当前落点坐标 */
        const fallPosition = new Vec3(
            startPosition.x + jumpOffsetX * 1.25,
            startPosition.y + fallOffsetY,
            startPosition.z,
        );

        tween(this.node)
            .to(this._jumpDuration, { position: jumpPosition }, { easing: 'quadOut' })
            .to(this._fallDuration, { position: fallPosition }, { easing: 'quadIn' })
            .start();

        tween(this._uiOpacity)
            .delay(this._fadeDelay)
            .to(this._jumpDuration + this._fallDuration - this._fadeDelay, { opacity: 0 })
            .call(() => {
                this._recycleSelf();
            })
            .start();
    }

    /** 回收自身 */
    private _recycleSelf() {
        Tween.stopAllByTarget(this.node);
        Tween.stopAllByTarget(this._uiOpacity);
        this._uiOpacity.opacity = 255;
        const recycleHandler = this._recycleHandler;
        this._recycleHandler = null;
        recycleHandler(this.node);
        app.objectPoolManager.recycle('showNumber', this.node);
    }

    /** 生成随机区间数值 */
    private _randomRange(minValue: number, maxValue: number) {
        return minValue + Math.random() * (maxValue - minValue);
    }
}
