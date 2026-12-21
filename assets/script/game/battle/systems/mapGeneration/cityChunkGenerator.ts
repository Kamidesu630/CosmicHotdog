import { BoxCollider2D, Node, Sprite, UITransform } from 'cc';
import { CityVisual } from './cityRoadLayout';

/** 城市贴图接入现有地块的分帧生成、视觉裁剪与回收。 */
export class CityChunkGenerator {
    /** 当前地块实际生成的预制体及其对象池键。 */
    private readonly _nodes: { pool: string; node: Node }[] = [];
    /** 下一张待生成的道路或建筑。 */
    private _next = 0;

    constructor(
        private readonly _root: Node,
        private readonly _overlayLayer: Node,
        private readonly _visuals: CityVisual[],
        private readonly _poolPrefix: string,
        private readonly _spawn: (pool: string, parent: Node) => Node,
        private readonly _recycle: (pool: string, node: Node) => void,
        private readonly _register: (node: Node) => void,
        private readonly _unregister: (node: Node) => void,
    ) {
        // 预制体包含相邻样块，中心样块也嵌有一条直道样板。流式地块只显示地基。
        for (const child of _root.children) child.active = child.name === 'scene';
        for (const child of _root.getChildByName('scene').children) child.active = child.name === 'terrain';
    }

    /** 每次生成一个贴图节点，路面先于建筑绘制。 */
    public processGenerationItem() {
        const visual = this._visuals[this._next++];
        const pool = this._poolPrefix + '_' + visual.prefab;
        /** 跨区的贴图使用共享覆盖层，避免被相邻地基遮挡。 */
        const node = this._spawn(pool, this._overlayLayer);
        const origin = this._root.position;
        node.getComponent(BoxCollider2D).enabled = false;
        node.setPosition(origin.x + visual.x, origin.y + visual.y, 0);
        node.angle = visual.angle;
        if (visual.prefab.startsWith('road_')) {
            const image = node.getChildByName('img');
            // 直道图片四周有透明画布，保留原始画布才能和十字路口对齐。
            const sprite = image.getComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.trim = false;
            image.getComponent(UITransform).setContentSize(visual.width, visual.height);
        } else {
            node.setScale(visual.mirrorX ? -1 : 1, 1, 1);
        }
        // 对象池回收时关闭节点，摆好后重新开启再接入裁剪注册。
        node.active = true;
        this._nodes.push({ pool, node });
        this._register(node);
        return this._next === this._visuals.length;
    }

    /** 分帧回收时同步移除裁剪注册。 */
    public processClearItem() {
        const current = this._nodes.pop();
        if (current === undefined) return true;
        this._unregister(current.node);
        current.node.angle = 0;
        current.node.setScale(1, 1, 1);
        this._recycle(current.pool, current.node);
        return this._nodes.length === 0;
    }

    /** 裁剪系统启动时补登记初始九宫格。 */
    public forEachGeneratedNode(callback: (node: Node, occludesPlayer: boolean) => void) {
        for (const { node } of this._nodes) callback(node, false);
    }
}
