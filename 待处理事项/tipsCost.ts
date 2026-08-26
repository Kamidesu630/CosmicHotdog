import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, Sprite, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
const { ccclass, property } = _decorator;
export const item_icon: string[] = [
    "gold",
    "physical",
];

const item_icon_map: { [item: string]: string } = {
    "gold": "icon_common_gold/spriteFrame",
    "physical": "icon_common_physical_2/spriteFrame",
};

@ccclass('tipsCost')
export class TipsCost extends BaseWindow {
    constructor(){
        super();
        this.views["txt"] = null;
        this.views["txt_1"] = null;
        this.views["icon"] = null;
    }

    /**
     * 初始化界面
     * @param data 界面数据
     * @param data.string 提示文本
     * @param data.icon 图标
     * @param data.type 类型
    */
    public initUI(data?: any): void {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?:any){
        if(data.isSurvival){
            this.views["txt"].active = false;
            this.views["txt_1"].active = true;
            this.showTips2(data.string);
            
            this.upOpacityAnimation(data.posY,data.time);
            return;
        }
        if(data){
            this.views["txt"].active = true;
            this.views["txt_1"].active = false;
            this.showTips(data.string);
            this.updateIcon(data.icon);
        }
        this.upOpacityAnimation(data.posY,data.time);
    }

    /**显示提示*/
    public showTips(string: string) {
        this.views["txt"].getComponent(Label).string = string;
    }

    /**更新提示图标*/
    public updateIcon(string:string) {
        let sprite = this.views["icon"].getComponent(Sprite);

        app.loadResMgr.tryLoadSpriteFrame(item_icon_map[string]).then((spriteFrame) => {

            sprite.spriteFrame = spriteFrame;
        });
    }

    /**更新提示2*/
    public showTips2(string:string) {
        this.views["txt_1"].getComponent(Label).string = string;
    }

    /**上浮渐隐动画
     * @param node 节点
     * @param posY Y轴坐标偏移量
     * @param time 渐隐时间
    */
    public upOpacityAnimation(posY:number = 235,time:number = 2) {
        let opacity = this.node.getComponent(UIOpacity);
        tween(this.node)
            .to(time, { position: new Vec3(this.node.position.x, this.node.position.y + posY, this.node.position.z) })
            .start();

        tween(opacity)
            .to(time, { opacity: 0 })
            .call(() => {
                this.views["txt"].active = false;
                this.views["txt_1"].active = false;
                opacity.opacity = 255;
                app.objectPoolMgr.recycle("tipsCost", this.node);
            })
            .start();
    }

} 
