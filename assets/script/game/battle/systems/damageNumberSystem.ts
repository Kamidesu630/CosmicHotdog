import { _decorator, Component, Vec3 } from 'cc';
import app from '../../../app';
import { BattleFrameTaskCategory } from './battleFrameScheduler';
import type { BattleFrameScheduler } from './battleFrameScheduler';
import type { ShowNumberInitData } from '../ui/showNumber';

const { ccclass } = _decorator;

/** 单条伤害飘字请求 */
export interface DamageNumberRequest {
    /** 飘字初始化数据 */
    initData: ShowNumberInitData;
    /** 飘字世界坐标快照 */
    worldPosition: Vec3;
}

/**
 * 伤害飘字分帧系统
 *
 * 所有伤害数字均完整保留，只限制每帧创建数量以平滑对象池取用、标签刷新与 Tween 启动开销。
 */
@ccclass('DamageNumberSystem')
export class DamageNumberSystem extends Component {
    /** 每帧最多创建的伤害飘字数量 */
    private readonly _maxProcessCountPerFrame: number = 10;
    /** 等待创建的伤害飘字队列 */
    private _pendingRequestList: DamageNumberRequest[] = [];
    /** 队列下一个待处理下标 */
    private _pendingRequestCursor: number = 0;
    /** 注册时绑定的战斗分帧调度器 */
    private _battleFrameScheduler: BattleFrameScheduler = null;
    /** 是否已注册伤害飘字分帧任务 */
    private _isFrameTaskRegistered: boolean = false;

    protected onLoad() {
        this._battleFrameScheduler = app.combatData.battleFrameScheduler;
        this._battleFrameScheduler.registerTask(BattleFrameTaskCategory.DAMAGE_NUMBER, this);
        this._isFrameTaskRegistered = true;
    }

    /** 压入一条伤害飘字请求 */
    public enqueue(initData: ShowNumberInitData, worldPosition: Vec3) {
        this._pendingRequestList.push({
            initData: initData,
            worldPosition: worldPosition,
        });
    }

    /** 执行本帧的伤害飘字创建任务 */
    public processFrameTask() {
        const pendingCount = this._pendingRequestList.length - this._pendingRequestCursor;
        const processCount = Math.min(pendingCount, this._maxProcessCountPerFrame);
        for (let i = 0; i < processCount; i++) {
            const request = this._pendingRequestList[this._pendingRequestCursor];
            this._pendingRequestCursor += 1;
            void app.objectPoolManager.spawnAndInit(
                'showNumber',
                request.initData,
                app.combatData.worldRoot.uiRoot,
                request.worldPosition,
            );
        }
        if (this._pendingRequestCursor === this._pendingRequestList.length) {
            this._pendingRequestList.length = 0;
            this._pendingRequestCursor = 0;
        }
    }

    protected onDestroy() {
        if (this._isFrameTaskRegistered) {
            if (this._battleFrameScheduler.isValid) {
                this._battleFrameScheduler.unregisterTask(BattleFrameTaskCategory.DAMAGE_NUMBER, this);
            }
            this._isFrameTaskRegistered = false;
        }
        this._pendingRequestList.length = 0;
        this._pendingRequestCursor = 0;
    }
}
