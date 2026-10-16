import { _decorator, Animation, ParticleSystem2D } from 'cc';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';
import { ItemIcon, ItemIconData } from '../common/itemIcon';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 获得物品展示弹窗，复用通用物品图标数据 */
@ccclass('getItemWindow')
export class GetItemWindow extends BaseWindow {
    constructor() {
        super();
        this.views['item'] = null;
        this.views['touch'] = null;
        this.views['startParticle'] = null;
    }

    public initUI(data: ItemIconData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 显示实际获得物品和数量，点击触摸层关闭弹窗 */
    private addListener(data: ItemIconData) {
        this.views['item'].getComponent(ItemIcon).initUI(data);
        this.bindClickEvent(this.views['touch'], this.closeSelf, true, 'close');
        this.node.getComponent(Animation).play();
        this.views['startParticle'].getComponent(ParticleSystem2D).resetSystem();
        app.audioMgr.playGetItemClip();
    }
}

