import { instantiate, Prefab } from 'cc';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';
import { ComWindowBg } from './comWindowBg';

/** 通用居中弹窗基类 */
export class CommonPopupWindow extends BaseWindow {
    /** 创建并挂载通用弹窗背景 */
    protected async spawnWindowBg(title: string, prefabPath: string = 'prefab/windowBg') {
        /** 通用弹窗背景预制体 */
        const windowBgPrefab = await app.loadResMgr.loadAsset<Prefab>(prefabPath, Prefab, 'commonWindow');
        /** 通用弹窗背景实例 */
        const windowBgNode = instantiate(windowBgPrefab);
        /** 通用弹窗背景挂载节点 */
        const windowBgParentNode = this.views['windowBg'];
        windowBgParentNode.addChild(windowBgNode);

        /** 通用弹窗背景控制组件 */
        const comWindowBg = windowBgNode.addComponent(ComWindowBg);
        comWindowBg.initUI({
            title,
            closeCallback: this.closeWindow.bind(this),
        });
        return windowBgNode;
    }

    /** 关闭弹窗 */
    public closeWindow() {
        this.closeSelf();
    }
}
