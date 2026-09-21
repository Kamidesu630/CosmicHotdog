import { _decorator, Component, Node, Vec3 } from 'cc';
import { ChunkStreamingWorld } from './mapGeneration/chunkStreamingWorld';

const { ccclass } = _decorator;

/** 玩家驱动的低频地块流送系统 */
@ccclass('ChunkStreamingSystem')
export class ChunkStreamingSystem extends Component {
    /** 动态世界实例 */
    private _streamingWorld: ChunkStreamingWorld = null;
    /** 玩家节点 */
    private _playerNode: Node = null;
    /** 玩家世界坐标缓存 */
    private readonly _worldPosition: Vec3 = new Vec3();
    /** 地块检测间隔秒数 */
    private readonly _checkInterval: number = 0.1;

    /** 初始化并启动玩家位置检测 */
    public initialize(streamingWorld: ChunkStreamingWorld, playerNode: Node) {
        this._streamingWorld = streamingWorld;
        this._playerNode = playerNode;
        this.schedule(this.checkPlayerChunk, this._checkInterval);
    }

    /** 检查玩家是否跨越地块边界 */
    private checkPlayerChunk = () => {
        this._playerNode.getWorldPosition(this._worldPosition);
        this._streamingWorld.refreshByWorldPosition(this._worldPosition.x, this._worldPosition.y);
    };

    protected onDestroy() {
        this.unschedule(this.checkPlayerChunk);
        this._streamingWorld.clear();
    }
}
