import { _decorator, instantiate, Node, Prefab } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
const { ccclass } = _decorator;

@ccclass('PathfindingSystems')
export class PathfindingSystems extends BaseWindow {
    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
    }

    //     /** 示例：从 hero_1 分包加载 prefab/heroRoot 并实例化到当前节点 */
    // private async loadHeroFromBundle(): Promise<void> {
    //     const heroBundleName = 'hero_1';
    //     const heroPrefabPath = 'prefab/heroRoot';
    //     try {
    //         await app.loadResMgr.loadBundle(heroBundleName);
    //         const heroPrefab = await app.loadResMgr.loadAsset<Prefab>(heroPrefabPath, Prefab, heroBundleName);
    //         const heroNode = instantiate(heroPrefab);
    //         this.node.addChild(heroNode);
    //         heroNode.setPosition(0, 0, 0);
    //     }
    //     catch (error) {
    //         console.error('[PathfindingSystems] 加载 hero_1/prefab/heroRoot 失败', error);
    //     }
    // }

} 
