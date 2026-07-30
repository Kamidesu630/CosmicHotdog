import { _decorator, Component, Node, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BattleFrameTaskCategory } from './battleFrameScheduler';
import type { BattleFrameScheduler } from './battleFrameScheduler';
import type { ShowNumber, ShowNumberInitData } from '../ui/showNumber';

const { ccclass } = _decorator;

/** 单条伤害飘字请求 */
export interface DamageNumberRequest {
    /** 飘字初始化数据 */
    initData: ShowNumberInitData;
    /** 飘字世界坐标快照 */
    worldPosition: Vec3;
}

/** 当前活跃飘字记录 */
interface ActiveDamageNumber {
    /** 飘字节点 */
    node: Node;
    /** 飘字脚本 */
    showNumber: ShowNumber;
}

/**
 * 伤害飘字分帧系统
 *
 * 限制待创建与活跃数量，避免高频伤害在同一时段堆积过多节点和 Tween。
 */
@ccclass('DamageNumberSystem')
export class DamageNumberSystem extends Component {
    /** 每帧最多创建的伤害飘字数量 */
    private readonly _maxProcessCountPerFrame: number = 10;
    /** 最多保留的待创建伤害飘字数量 */
    private readonly _maxPendingCount: number = 60;
    /** 屏幕上最多同时活跃的伤害飘字数量 */
    private readonly _maxActiveCount: number = 30;
    /** 等待创建的伤害飘字队列 */
    private _pendingRequestList: DamageNumberRequest[] = [];
    /** 队列下一个待处理下标 */
    private _pendingRequestCursor: number = 0;
    /** 已发起但尚未完成对象池取用的飘字数量 */
    private _pendingSpawnCount: number = 0;
    /** 当前正在显示的飘字列表，队首为最早创建的飘字 */
    private _activeDamageNumberList: ActiveDamageNumber[] = [];
    /** 注册时绑定的战斗分帧调度器 */
    private _battleFrameScheduler: BattleFrameScheduler = null;
    /** 是否已注册伤害飘字分帧任务 */
    private _isFrameTaskRegistered: boolean = false;
    /** 用于丢弃暂停前异步创建完成的飘字版本号 */
    private _displayVersion: number = 0;
    /** 是否已注册游戏暂停事件 */
    private _isPauseListenerRegistered: boolean = false;

    protected onLoad() {
        this._battleFrameScheduler = app.combatData.battleFrameScheduler;
        this._battleFrameScheduler.registerTask(BattleFrameTaskCategory.DAMAGE_NUMBER, this);
        this._isFrameTaskRegistered = true;
        app.notification.on(AppEventType.GAME_PAUSE, this._onGamePause, this);
        this._isPauseListenerRegistered = true;
    }

    /** 压入一条伤害飘字请求 */
    public enqueue(initData: ShowNumberInitData, worldPosition: Vec3) {
        /** 当前尚未创建的飘字数量 */
        const pendingCount = this._pendingRequestList.length - this._pendingRequestCursor;
        if (pendingCount >= this._maxPendingCount) {
            this._pendingRequestList.splice(this._pendingRequestCursor, 1);
        }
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
            this._showDamageNumber(request);
        }
        if (this._pendingRequestCursor === this._pendingRequestList.length) {
            this._pendingRequestList.length = 0;
            this._pendingRequestCursor = 0;
        }
    }

    /** 创建飘字或复用最早的活跃飘字 */
    private _showDamageNumber(request: DamageNumberRequest) {
        /** 活跃与已发起创建的飘字总数 */
        const occupiedCount = this._activeDamageNumberList.length + this._pendingSpawnCount;
        if (occupiedCount < this._maxActiveCount) {
            this._pendingSpawnCount += 1;
            void this._spawnDamageNumber(request, this._displayVersion);
            return;
        }

        /** 最早创建且仍在显示的飘字 */
        const oldestDamageNumber = this._activeDamageNumberList.shift();
        oldestDamageNumber.node.setWorldPosition(request.worldPosition);
        oldestDamageNumber.showNumber.refresh(request.initData);
        this._activeDamageNumberList.push(oldestDamageNumber);
    }

    /** 从对象池取出一个新飘字并登记为活跃状态 */
    private async _spawnDamageNumber(request: DamageNumberRequest, displayVersion: number) {
        try {
            /** 本次从对象池取出的飘字节点 */
            const node = await app.objectPoolManager.spawnAndInit(
                'showNumber',
                request.initData,
                app.combatData.worldRoot.uiRoot,
                request.worldPosition,
            );
            /** 飘字节点缓存的显示脚本 */
            const showNumber = app.objectPoolManager.getCachedScript<ShowNumber>(node);
            showNumber.setRecycleHandler(this._onDamageNumberRecycled);
            if (displayVersion !== this._displayVersion) {
                showNumber.recycleImmediately();
                return;
            }
            this._activeDamageNumberList.push({
                node: node,
                showNumber: showNumber,
            });
        } finally {
            this._pendingSpawnCount -= 1;
        }
    }

    /** 游戏暂停时清除未显示与正在显示的伤害飘字 */
    private _onGamePause() {
        this._displayVersion += 1;
        this._pendingRequestList.length = 0;
        this._pendingRequestCursor = 0;
        while (this._activeDamageNumberList.length > 0) {
            /** 当前最早创建的活跃飘字 */
            const activeDamageNumber = this._activeDamageNumberList[0];
            activeDamageNumber.showNumber.recycleImmediately();
        }
    }

    /** 飘字动画完成后的活跃列表清理回调 */
    private _onDamageNumberRecycled = (node: Node) => {
        /** 已回收飘字在活跃列表中的下标 */
        const activeIndex = this._activeDamageNumberList.findIndex((damageNumber) => damageNumber.node === node);
        if (activeIndex >= 0) {
            this._activeDamageNumberList.splice(activeIndex, 1);
        }
    };

    protected onDestroy() {
        if (this._isPauseListenerRegistered) {
            app.notification.off(AppEventType.GAME_PAUSE, this._onGamePause, this);
            this._isPauseListenerRegistered = false;
        }
        if (this._isFrameTaskRegistered) {
            if (this._battleFrameScheduler.isValid) {
                this._battleFrameScheduler.unregisterTask(BattleFrameTaskCategory.DAMAGE_NUMBER, this);
            }
            this._isFrameTaskRegistered = false;
        }
        this._pendingRequestList.length = 0;
        this._pendingRequestCursor = 0;
        this._pendingSpawnCount = 0;
        this._activeDamageNumberList.length = 0;
    }
}
