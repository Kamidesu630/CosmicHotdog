import { _decorator, Component, Node } from 'cc';
import { BaseWindow } from '../base/baseWindow';
import { BaseGameSystem } from '../base/baseGameSystem';

const { ccclass, property } = _decorator;

@ccclass('GameSystemManager')
export class GameSystemManager extends BaseWindow {
    @property({ type: Node, tooltip: '鎵弿鏍硅妭鐐癸紝鐣欑┖=鑷韩' })
    public scanRoot: Node = null;

    @property({ type: [Node], tooltip: '蹇界暐杩欎簺鑺傜偣(鍙婂叾瀛愭爲)涓嬬殑绯荤粺' })
    public ignoreNodes: Node[] = [];

    @property({ tooltip: '鍒濆鍖栨椂鑷姩婵€娲诲苟鍚姩绯荤粺' })
    public autoActivateOnInit: boolean = true;

    constructor(){
        super();
    }


    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
        if (this.autoActivateOnInit) {
            this._activateSystems();
        }
    }

    public addListener() {
    }

    /** 鎵嬪姩瑙﹀彂涓€娆＄郴缁熸壂鎻忓苟婵€娲?*/
    public activateAllSystems(): void {
        this._activateSystems();
    }

    private _activateSystems(): void {
        const root = this.scanRoot || this.node;
        if (!root) return;

        const systems = this._collectSystems(root)
            .filter(sys => sys && sys.node && !this._isUnderIgnored(sys.node))
            .sort((a, b) => a.startOrder - b.startOrder);

        for (const sys of systems) {
            if (!sys.node) continue;
            // 鍙惎鍔?autoStart 涓?true 鐨勭郴缁?
            if (!sys.autoStart) continue;
            sys.node.active = true;
            sys.enabled = true;
            sys.initUI?.();
            sys.onSystemStart?.();
        }
    }

    private _collectSystems(root: Node): BaseGameSystem[] {
        const collected: BaseGameSystem[] = [];
        const stack: Node[] = [root];
        while (stack.length > 0) {
            const n = stack.pop();
            if (!n) continue;
            const comps = n.getComponents(BaseGameSystem) || [];
            for (let i = 0; i < comps.length; i++) collected.push(comps[i]);
            const children = n.children || [];
            for (let i = 0; i < children.length; i++) stack.push(children[i]);
        }
        return collected;
    }

    private _isUnderIgnored(node: Node): boolean {
        if (!this.ignoreNodes || this.ignoreNodes.length === 0) return false;
        for (const ign of this.ignoreNodes) {
            if (!ign) continue;
            if (node === ign) return true;
            // isChildOf: 鍒ゆ柇鏄惁鍦ㄥ拷鐣ヨ妭鐐圭殑瀛愭爲鍐?
            if ((node as any).isChildOf && node.isChildOf(ign)) return true;
            // 鍏煎锛氳嫢鏃?isChildOf锛屽彲鍚戜笂閬嶅巻
            let p = node.parent;
            while (p) {
                if (p === ign) return true;
                p = p.parent;
            }
        }
        return false;
    }
}



