import { _decorator, Animation, } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
const { ccclass, property } = _decorator;

@ccclass('AnimationPlay')
export class AnimationPlay extends BaseWindow {
    //缓存动画组件
    private _animation: any = null;
    constructor(){
        super();
        this.views['img'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data){
        this.playAnimation(data);
    }

    //播放动画
    public playAnimation(data){
        if(!this._animation){
            this._animation = this.views['img'].getComponent(Animation);
        }
        
        this._animation.once(Animation.EventType.FINISHED, () => {
            this.recycleAnimation(data);
        });

        this._animation.play();
    }

    /**回收动画*/
    public recycleAnimation(key:string){
        app.objectPoolManager.recycle(key, this.node);
    }



} 