import { _decorator, Component, Node, tween, Vec3, UIOpacity, view } from 'cc';
import { BaseView } from './baseView';

const { ccclass, property } = _decorator;

/** 底部窗口入场动画时长 */
export const BOTTOM_WINDOW_SHOW_DURATION: number = 0.5;

@ccclass('BaseWindow')
export class BaseWindow extends BaseView {

    /**是否为弹窗 */
    public isPopUpWindow: boolean = false;

    /**是否滑出动画 */
    public isBottomAnimation: boolean = false;

    /**是否提示动画 */
    public isTipsAnimation: boolean = false;

    /**原始宽度*/
    public originalWidth: number = 0;

    // 设计分辨率宽度
    private designWidth: number = 750; 

    private lastScreenWidth: number = 0;

    /**UI根节点 */
    public UiAutoScaler: Node[] = [];

    /** 窗口入场完成回调 */
    private _onWindowShowFinished: () => void = null;

    /** 窗口开始关闭回调 */
    private _onWindowCloseStarted: () => void = null;

    /** 窗口是否已经开始关闭 */
    private _hasWindowCloseStarted: boolean = false;

    constructor() {
        super();
    }

    /**弹窗动画 */
    public showPopUpAnimation() {
        this.node.setScale(new Vec3(0, 0, 0));
        tween(this.node)
            .to(0.3, { scale: new Vec3(1, 1, 1) }, { easing: "backInOut" })
            .call(() => this.notifyWindowShowFinished())
            .start();
    }

    /**底部弹出动画 */
    public showBottomAnimation() {
        const opacity = this.node.getComponent(UIOpacity);
        opacity.opacity = 0;
        this.node.setPosition(0, -1500, 0);
        tween(this.node)
            .to(BOTTOM_WINDOW_SHOW_DURATION, { position: new Vec3(0, 0, 0) }, { easing: 'quartOut' })
            .call(() => this.notifyWindowShowFinished())
            .start();

        tween(opacity)
            .to(0.2, { opacity: 255 })
            .start();
    }

    /**提示窗口动画 */
    public showBTipsAnimation(time?:number) {
        let posY = this.node.position.y;

        tween(this.node)
            .to(2, { position: new Vec3(this.node.position.x, posY + 235, 0) })
            .start();

        let opacity = this.node.getComponent(UIOpacity);

        if(!time){
            tween(opacity)
                .to(2, { opacity: 0 })
                .call(() => {
                    this.node.destroy();
                })
                .start();
        }
        else{
            tween(opacity)
                .to(time, { opacity: 0 })
                .call(() => {
                    this.node.destroy();
                })
                .start();
        }

    }

    /**关闭提示窗口动画（未实现） */
    public hideTipsAnimation() {
        // 可根据需要补上动画
    }

    /**播放关闭底部动画并销毁 */
    public hideBottomAnimation() {
        this.node.parent.getChildByName('black').destroy();
        const opacity = this.node.getComponent(UIOpacity);
        tween(this.node)
            .to(0.5, { position: new Vec3(0, -2000, 0) }, { easing: 'quartOut' })
            .call(() => {
                this.node.parent.destroy();
            })
            .start();
        tween(opacity)
            .to(0.5, { opacity: 0 })
            .start();
    }

    /**播放关闭弹窗动画并销毁 */
    public hidePopUpAnimation() {
        tween(this.node)
            .to(0.3, { scale: new Vec3(0, 0, 0) }, { easing: "backInOut" })
            .call(() => {
                this.node.parent.destroy();
            })
            .start();
    }

    /**关闭自身窗口（带动画） */
    public closeSelf(pop?:boolean) {
        this.notifyWindowCloseStarted();
        if (this.isTipsAnimation) {
            this.hideTipsAnimation();
            return;
        }
        if(pop || this.isPopUpWindow){
            this.hidePopUpAnimation();
        }
        else if(this.isBottomAnimation){
            this.hideBottomAnimation();
        }
        else if(this.isBottomAnimation){
            this.showBottomAnimation();
        }
        else{
            this.node.parent.destroy();
        }
    }

    /** 设置窗口生命周期回调 */
    public setWindowLifecycleCallbacks(onShowFinished: () => void, onCloseStarted: () => void) {
        this._onWindowShowFinished = onShowFinished;
        this._onWindowCloseStarted = onCloseStarted;
    }

    /** 通知窗口入场展示完成 */
    public notifyWindowShowFinished() {
        if (this._hasWindowCloseStarted) {
            return;
        }
        const onShowFinished = this._onWindowShowFinished;
        this._onWindowShowFinished = null;
        if (onShowFinished !== null) {
            onShowFinished();
        }
    }

    /** 通知窗口开始关闭 */
    private notifyWindowCloseStarted() {
        if (this._hasWindowCloseStarted) {
            return;
        }
        this._hasWindowCloseStarted = true;
        this._onWindowShowFinished = null;
        const onCloseStarted = this._onWindowCloseStarted;
        this._onWindowCloseStarted = null;
        if (onCloseStarted !== null) {
            onCloseStarted();
        }
    }

    public onLandscape(node: Node) {
        let visibleSize = view.getVisibleSize();
    
        const maxWidth = 2000;
        const maxOffset = 250;

        let scale = 1;
        if (visibleSize.width > 800) {
            // 比例 = 当前宽度 / 最大宽度
            let ratio = visibleSize.width / maxWidth;
            scale = Math.min(ratio, 3);  // 控制最大缩放比例为3
    
            node.setScale(scale, scale, scale);
        } else {
            node.setScale(1, 1, 1); // 恢复原始大小
        }
    }

    
    /**初始化适配*/
    initAutoScaler(minScale: number, maxScale: number) {
        this.lastScreenWidth = this.getScreenSize().width;
        this.updateScale(minScale, maxScale);
    }

    updateAutoScaler(minScale: number, maxScale: number) {
        const currentScreenWidth = this.getScreenSize().width;
        if (this.lastScreenWidth !== currentScreenWidth) {
            this.updateScale(minScale, maxScale);
            this.lastScreenWidth = currentScreenWidth;
        }
    }

    getScreenSize() {
        return view.getVisibleSize();
    }

    updateScale(minScale: number, maxScale: number) {
        const screenSize = this.getScreenSize();
        let scale = screenSize.width / this.designWidth;
        
        // 限制缩放比例范围
        scale = Math.min(Math.max(scale, minScale), maxScale);

        for(let i = 0; i < this.UiAutoScaler.length; i++){
            this.scaleNode(this.UiAutoScaler[i], scale);
        }
    }

    scaleNode(node: Node, scale: number) {
        if (node) {
            node.setScale(scale, scale, 1);
        }
    }

    // /**按钮缩放*/
    // public buttonScale(node: Node) {
    //     const scale = 0.8;
    //     if (node) {
    //         tween(node)
    //         .to(0.1, { scale: new Vec3(scale, scale, scale) }, { easing: "backInOut" })
    //         .to(0.1, { scale: new Vec3(1, 1, 1) }, { easing: "backInOut" })
    //         .start();
    //     }
    // }
}
