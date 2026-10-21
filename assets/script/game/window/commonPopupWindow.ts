import { instantiate, isValid, Prefab } from 'cc';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';
import { ComWindowBg } from './comWindowBg';
import { VerticalVirtualList, VerticalVirtualListConfig } from '../../framework/base/verticalVirtualList';

/** 通用居中弹窗基类 */
export class CommonPopupWindow extends BaseWindow {
    /** 创建固定高度纵向虚拟列表 */
    protected createVerticalVirtualList<T>(config: VerticalVirtualListConfig<T>) {
        return new VerticalVirtualList<T>(this, config);
    }

    /** 创建并挂载通用弹窗背景 */
    protected async spawnWindowBg(title: string | null, prefabPath: string = 'prefab/windowBg') {
        /** 通用弹窗背景预制体 */
        const windowBgPrefab = await app.loadResMgr.loadAsset<Prefab>(prefabPath, Prefab, 'commonWindow');
        // 窗口可能在资源加载期间随场景退出销毁，此时不再创建背景。
        if (!isValid(this.node, true)) return null;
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
