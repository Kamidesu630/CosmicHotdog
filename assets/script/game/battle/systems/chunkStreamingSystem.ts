import { _decorator, Component, Node, Vec3 } from 'cc';
import { ChunkStreamingWorld } from './mapGeneration/chunkStreamingWorld';
import { BattleFrameScheduler, BattleFrameTask, BattleFrameTaskCategory } from './battleFrameScheduler';

const { ccclass } = _decorator;

/** 玩家驱动的低频地块流送系统 */
@ccclass('ChunkStreamingSystem')
export class ChunkStreamingSystem extends Component implements BattleFrameTask {
    /** 动态世界实例 */
    private _streamingWorld: ChunkStreamingWorld = null;
    /** 玩家节点 */
    private _playerNode: Node = null;
    /** 战斗分帧调度器 */
    private _battleFrameScheduler: BattleFrameScheduler = null;
    /** 玩家世界坐标缓存 */
    private readonly _worldPosition: Vec3 = new Vec3();
    /** 地块检测间隔秒数 */
    private readonly _checkInterval: number = 0.1;
    /** 单帧最多回收的地形元素数量 */
    private readonly _unloadItemBudgetPerFrame: number = 12;
    /** 单帧最多生成的地形元素数量 */
    private readonly _generationItemBudgetPerFrame: number = 2;

    /** 初始化并启动玩家位置检测 */
    public initialize(streamingWorld: ChunkStreamingWorld, playerNode: Node, battleFrameScheduler: BattleFrameScheduler) {
        this._streamingWorld = streamingWorld;
        this._playerNode = playerNode;
        this._battleFrameScheduler = battleFrameScheduler;
        this._battleFrameScheduler.registerTask(BattleFrameTaskCategory.SPAWN, this);
        this.schedule(this.checkPlayerChunk, this._checkInterval);
    }

    /** 检查玩家是否跨越地块边界 */
    private checkPlayerChunk = () => {
        this._playerNode.getWorldPosition(this._worldPosition);
        this._streamingWorld.refreshByWorldPosition(this._worldPosition.x, this._worldPosition.y);
    };

    /** 由战斗分帧调度器执行本帧地块工作 */
    public processFrameTask(deltaTime: number) {
        this._streamingWorld.processStreamingWork(
            this._unloadItemBudgetPerFrame,
            this._generationItemBudgetPerFrame,
            deltaTime,
        );
    }

    protected onDestroy() {
        this.unschedule(this.checkPlayerChunk);
        this._battleFrameScheduler.unregisterTask(BattleFrameTaskCategory.SPAWN, this);
        this._streamingWorld.clear();
    }
}
