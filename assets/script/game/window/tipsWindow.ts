import { _decorator, Color, isValid, Label, Sprite, SpriteFrame, UITransform } from 'cc';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';
/** 组件注册装饰器 */
const { ccclass } = _decorator;

@ccclass('tipsWindow')
export class TipsWindow extends BaseWindow {
    constructor(){
        super();
        this.views["txt"] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?:any){
        if(data){
            this.showTips(data);
        }
    }

    /**显示提示*/
    public showTips(string: string) {
        /** 先用原底图即时显示，失败提示本身不等待资源。 */
        const label = this.views.txt.getComponent(Label);
        label.fontSize = 32;
        label.lineHeight = 44;
        label.isBold = true;
        label.color = Color.WHITE;
        label.overflow = Label.Overflow.NONE;
        label.string = string;
        label.updateRenderData(true);
        /** 短提示贴合文本，长提示限宽后自动增高。 */
        const bounds = label.node.getComponent(UITransform);
        if (bounds.width > 604) {
            bounds.width = 604;
            label.overflow = Label.Overflow.RESIZE_HEIGHT;
            label.enableWrapText = true;
            label.updateRenderData(true);
        }
        /** 商店和装备详情会另行定位并设置专用底图。 */
        const bg = label.node.parent.getChildByName('bg').getComponent(Sprite);
        /** 当前原始底图 */
        const original = bg.spriteFrame;
        bg.sizeMode = Sprite.SizeMode.CUSTOM;
        bg.node.getComponent(UITransform).setContentSize(Math.max(252, bounds.width + 76), bounds.height + 34);
        app.loadResMgr.loadAsset<SpriteFrame>('bar/spriteFrame', SpriteFrame, 'lobbyArt').then(frame => {
            if (!isValid(bg, true) || bg.spriteFrame !== original) return;
            bg.spriteFrame = frame;
            bg.type = Sprite.Type.SLICED;
            bg.color = Color.WHITE;
        }).catch(error => console.warn('[TipsWindow] 提示条加载失败，保留原底图', error));
    }

}
