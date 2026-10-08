import { _decorator, Label, Sprite, Tween, UIOpacity, Vec3, tween } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
const { ccclass } = _decorator;

/** 通用消耗提示对象池键 */
export const TIPS_CONST_POOL_KEY = 'tipsConst';

/** 通用消耗提示初始化数据 */
export interface TipsConstInitData {
    /** 消耗物品编号，对应 dropItemData 顶层键 */
    itemId: number;
    /** 消耗数量，传入正数后自动显示为负数 */
    count: number;
}

@ccclass('TipsConst')
export class TipsConst extends BaseWindow {
    /** 上飘距离 */
    private readonly _floatOffsetY: number = 100;
    /** 上飘与淡出时长 */
    private readonly _animationDuration: number = 0.5;
    constructor() {
        super();
        this.views['txt'] = null;
        this.views['icon'] = null;
    }

    public initUI(data: TipsConstInitData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 初始化展示内容并播放消耗提示动画 */
    private addListener(data: TipsConstInitData) {
        /** 消耗物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(data.itemId);
        /** 消耗数量文本组件 */
        const textLabel = this.views['txt'].getComponent(Label);
        /** 消耗物品图标组件 */
        const iconSprite = this.views['icon'].getComponent(Sprite);
        /** 根节点透明度组件 */
        const opacity = this.node.getComponent(UIOpacity);

        this.node.active = true;
        textLabel.string = `-${data.count}`;
        iconSprite.spriteFrame = itemRuntime.spriteFrame;
        this.playFloatFadeAnimation(opacity);
    }

    /** 播放上飘淡出动画并在结束后回收 */
    private playFloatFadeAnimation(opacity: UIOpacity) {
        Tween.stopAllByTarget(this.node);
        Tween.stopAllByTarget(opacity);
        opacity.opacity = 255;

        tween(this.node)
            .by(this._animationDuration, { position: new Vec3(0, this._floatOffsetY, 0) })
            .start();

        tween(opacity)
            .to(this._animationDuration, { opacity: 0 })
            .call(() => {
                app.globalObjectPoolManager.recycle(TIPS_CONST_POOL_KEY, this.node);
            })
            .start();
    }

}
