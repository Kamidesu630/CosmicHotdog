import { Color, Graphics, Node, UITransform } from 'cc';
import { PathfindingBlockMap } from './pathfindingBlockMap';
import { PathfindingGrid } from './pathfindingGrid';

/** 调试绘制层，负责网格可视化 */
export class PathfindingDebugDrawer {
    /** 调试网格节点 */
    private _debugGridNode: Node = null;
    /** 调试网格绘制组件 */
    private _debugGraphics: Graphics = null;
    /** 调试网格是否显示 */
    private _isVisible: boolean = false;
    /** 地图节点 */
    private _mapNode: Node = null;

    /** 调试网格线颜色 */
    private readonly _debugGridLineColor: Color = new Color(80, 180, 255, 255);
    /** 静态阻塞填充颜色 */
    private readonly _debugStaticBlockedColor: Color = new Color(255, 80, 80, 255);
    /** 动态阻塞填充颜色 */
    private readonly _debugDynamicBlockedColor: Color = new Color(255, 210, 80, 255);

    constructor(
        private readonly _grid: PathfindingGrid,
        private readonly _blockMap: PathfindingBlockMap
    ) {
    }

    /** 绑定当前地图节点 */
    public bindMapNode(mapNode: Node) {
        this._mapNode = mapNode;
        if (this._debugGridNode) {
            this._debugGridNode.destroy();
            this._debugGridNode = null;
            this._debugGraphics = null;
        }
    }

    /** 显示调试网格 */
    public show() {
        this.ensureDebugGridNode();
        this._isVisible = true;
        this._debugGridNode.active = true;
        this.refresh();
    }

    /** 隐藏调试网格 */
    public hide() {
        this.ensureDebugGridNode();
        this._isVisible = false;
        this._debugGridNode.active = false;
    }

    /** 手动刷新调试网格 */
    public refresh() {
        this.ensureDebugGridNode();
        this._debugGraphics.clear();
        this.drawBlockedCells();
        this.drawGridLines();
    }

    /** 调试网格当前是否显示 */
    public get isVisible(): boolean {
        return this._isVisible;
    }

    /** 按需创建调试网格节点与绘制组件 */
    private ensureDebugGridNode(): void {
        if (this._debugGridNode) {
            return;
        }

        const debugNode = new Node('pathfindingDebugGrid');
        debugNode.setParent(this._mapNode);
        debugNode.setPosition(0, 0, 0);

        const debugTransform = debugNode.addComponent(UITransform);
        debugTransform.width = this._grid.mapWidth;
        debugTransform.height = this._grid.mapHeight;

        this._debugGraphics = debugNode.addComponent(Graphics);
        this._debugGridNode = debugNode;
        this._debugGridNode.active = false;
    }

    /** 绘制静态阻塞与动态阻塞填充 */
    private drawBlockedCells(): void {
        const validGridList = this._grid.allValidGridList;
        for (let i = 0; i < validGridList.length; i++) {
            /** 当前有效格 */
            const grid = validGridList[i];
            if (this._blockMap.isStaticBlocked(grid.x, grid.y)) {
                this._debugGraphics.fillColor = this._debugStaticBlockedColor;
                this.drawDiamondCell(grid.x, grid.y, true);
            }
            if (this._blockMap.isDynamicBlocked(grid.x, grid.y)) {
                this._debugGraphics.fillColor = this._debugDynamicBlockedColor;
                this.drawDiamondCell(grid.x, grid.y, true);
            }
        }
    }

    /** 绘制整张地图的网格线 */
    private drawGridLines(): void {
        this._debugGraphics.strokeColor = this._debugGridLineColor;
        this._debugGraphics.lineWidth = 2;
        const validGridList = this._grid.allValidGridList;
        for (let i = 0; i < validGridList.length; i++) {
            /** 当前有效格 */
            const grid = validGridList[i];
            this.drawDiamondCell(grid.x, grid.y, false);
        }
    }

    /** 绘制单个棱形格 */
    private drawDiamondCell(gridX: number, gridY: number, fill: boolean): void {
        /** 当前格四个角点 */
        const diamondCornerList = this._grid.buildDiamondCornerList(gridX, gridY);
        this._debugGraphics.moveTo(diamondCornerList[0].x, diamondCornerList[0].y);
        this._debugGraphics.lineTo(diamondCornerList[1].x, diamondCornerList[1].y);
        this._debugGraphics.lineTo(diamondCornerList[2].x, diamondCornerList[2].y);
        this._debugGraphics.lineTo(diamondCornerList[3].x, diamondCornerList[3].y);
        this._debugGraphics.close();
        if (fill) {
            this._debugGraphics.fill();
            return;
        }
        this._debugGraphics.stroke();
    }
}
