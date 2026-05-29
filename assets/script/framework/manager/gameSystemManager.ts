import { _decorator, Component, Node } from 'cc';
import { BaseWindow } from '../base/baseWindow';
import { BaseGameSystem } from '../base/baseGameSystem';

const { ccclass, property } = _decorator;

@ccclass('GameSystemManager')
export class GameSystemManager extends BaseWindow {
    @property({ type: Node, tooltip: '扫描根节点，留空则使用当前节点' })
    public scanRoot: Node = null;

    @property({ type: [Node], tooltip: '忽略这些节点及其子树下的系统' })
    public ignoreNodes: Node[] = [];

    @property({ tooltip: '初始化时自动激活并启动系统' })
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

    /** 手动触发一次系统扫描并激活 */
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
            // 只启动 autoStart 为 true 的系统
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
            // isChildOf：判断是否位于忽略节点的子树中
            if ((node as any).isChildOf && node.isChildOf(ign)) return true;
            // 兼容处理：若运行环境没有 isChildOf，则向上遍历父节点
            let p = node.parent;
            while (p) {
                if (p === ign) return true;
                p = p.parent;
            }
        }
        return false;
    }
}



