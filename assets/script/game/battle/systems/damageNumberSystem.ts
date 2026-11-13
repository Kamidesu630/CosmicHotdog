import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleFrameTaskCategory } from './battleFrameScheduler';
import type { BattleFrameScheduler } from './battleFrameScheduler';
import type { DamageNumberPoolKey, ShowNumber, ShowNumberInitData } from '../ui/showNumber';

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
export class DamageNumberSystem extends BaseWindow {
    /** 每帧最多创建的伤害飘字数量 */
    private readonly _maxProcessCountPerFrame: number = 10;
    /** 最多保留的待创建伤害飘字数量 */
    private readonly _maxPendingCount: number = 60;
    /** 每种飘字样式最多同时活跃的数量 */
    private readonly _maxActiveCountPerPool: number = 30;
    /** 等待创建的伤害飘字队列 */
    private _pendingRequestList: DamageNumberRequest[] = [];
    /** 队列下一个待处理下标 */
    private _pendingRequestCursor: number = 0;
    /** 已发起但尚未完成对象池取用的普通飘字数量 */
    private _pendingNormalSpawnCount: number = 0;
    /** 已发起但尚未完成对象池取用的暴击飘字数量 */
    private _pendingCriticalSpawnCount: number = 0;
    /** 当前正在显示的普通飘字列表，队首为最早创建的飘字 */
    private _activeNormalDamageNumberList: ActiveDamageNumber[] = [];
    /** 当前正在显示的暴击飘字列表，队首为最早创建的飘字 */
    private _activeCriticalDamageNumberList: ActiveDamageNumber[] = [];
    /** 注册时绑定的战斗分帧调度器 */
    private _battleFrameScheduler: BattleFrameScheduler = null;
    /** 是否已注册伤害飘字分帧任务 */
    private _isFrameTaskRegistered: boolean = false;
    /** 用于丢弃暂停前异步创建完成的飘字版本号 */
    private _displayVersion: number = 0;
    protected onLoad() {
        this._battleFrameScheduler = app.combatData.battleFrameScheduler;
        this._battleFrameScheduler.registerTask(BattleFrameTaskCategory.DAMAGE_NUMBER, this);
        this._isFrameTaskRegistered = true;
        app.notification.on(AppEventType.GAME_PAUSE, this._onGamePause, this);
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
            if (!this._showDamageNumber(request)) {
                break;
            }
            this._pendingRequestCursor += 1;
        }
        if (this._pendingRequestCursor === this._pendingRequestList.length) {
            this._pendingRequestList.length = 0;
            this._pendingRequestCursor = 0;
        }
    }

    /** 创建或复用同类型飘字，返回本条请求是否已受理 */
    private _showDamageNumber(request: DamageNumberRequest) {
        /** 当前飘字类型的活跃列表 */
        const activeDamageNumberList = this._getActiveDamageNumberList(request.initData.poolKey);
        /** 当前类型活跃与已发起创建的飘字总数 */
        const occupiedCount = activeDamageNumberList.length + this._getPendingSpawnCount(request.initData.poolKey);
        if (occupiedCount < this._maxActiveCountPerPool) {
            this._increasePendingSpawnCount(request.initData.poolKey);
            this._spawnDamageNumber(request, this._displayVersion);
            return true;
        }
        // 名额全被异步创建占用时暂无可复用飘字，请求留在队列等待后续帧处理。
        if (activeDamageNumberList.length === 0) {
            return false;
        }

        /** 当前类型最早创建且仍在显示的飘字 */
        const reusableDamageNumber = activeDamageNumberList.shift();
        reusableDamageNumber.node.setWorldPosition(request.worldPosition);
        reusableDamageNumber.showNumber.refresh(request.initData);
        activeDamageNumberList.push(reusableDamageNumber);
        return true;
    }

    /** 从对象池取出一个新飘字并登记为活跃状态 */
    private async _spawnDamageNumber(request: DamageNumberRequest, displayVersion: number) {
        try {
            /** 本次从对象池取出的飘字节点 */
            const node = await app.objectPoolManager.spawnAndInit(
                request.initData.poolKey,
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
            this._getActiveDamageNumberList(request.initData.poolKey).push({
                node: node,
                showNumber: showNumber,
            });
        } finally {
            this._decreasePendingSpawnCount(request.initData.poolKey);
        }
    }

    /** 游戏暂停时清除未显示与正在显示的伤害飘字 */
    private _onGamePause() {
        this._displayVersion += 1;
        this._pendingRequestList.length = 0;
        this._pendingRequestCursor = 0;
        this._recycleActiveDamageNumberList(this._activeNormalDamageNumberList);
        this._recycleActiveDamageNumberList(this._activeCriticalDamageNumberList);
    }

    /** 回收指定类型的全部活跃飘字 */
    private _recycleActiveDamageNumberList(activeDamageNumberList: ActiveDamageNumber[]) {
        while (activeDamageNumberList.length > 0) {
            /** 当前最早创建的活跃飘字 */
            const activeDamageNumber = activeDamageNumberList[0];
            activeDamageNumber.showNumber.recycleImmediately();
        }
    }

    /** 飘字动画完成后的活跃列表清理回调 */
    private _onDamageNumberRecycled = (node: Node) => {
        /** 已回收飘字在暴击活跃列表中的下标 */
        const criticalActiveIndex = this._activeCriticalDamageNumberList.findIndex((damageNumber) => damageNumber.node === node);
        if (criticalActiveIndex >= 0) {
            this._activeCriticalDamageNumberList.splice(criticalActiveIndex, 1);
            return;
        }
        /** 已回收飘字在普通活跃列表中的下标 */
        const normalActiveIndex = this._activeNormalDamageNumberList.findIndex((damageNumber) => damageNumber.node === node);
        if (normalActiveIndex >= 0) {
            this._activeNormalDamageNumberList.splice(normalActiveIndex, 1);
        }
    };

    /** 获取指定类型的活跃飘字列表 */
    private _getActiveDamageNumberList(poolKey: DamageNumberPoolKey) {
        return poolKey === 'critRed'
            ? this._activeCriticalDamageNumberList
            : this._activeNormalDamageNumberList;
    }

    /** 获取指定类型正在创建的飘字数量 */
    private _getPendingSpawnCount(poolKey: DamageNumberPoolKey) {
        return poolKey === 'critRed'
            ? this._pendingCriticalSpawnCount
            : this._pendingNormalSpawnCount;
    }

    /** 增加指定类型正在创建的飘字数量 */
    private _increasePendingSpawnCount(poolKey: DamageNumberPoolKey) {
        if (poolKey === 'critRed') {
            this._pendingCriticalSpawnCount += 1;
            return;
        }
        this._pendingNormalSpawnCount += 1;
    }

    /** 减少指定类型正在创建的飘字数量 */
    private _decreasePendingSpawnCount(poolKey: DamageNumberPoolKey) {
        if (poolKey === 'critRed') {
            this._pendingCriticalSpawnCount -= 1;
            return;
        }
        this._pendingNormalSpawnCount -= 1;
    }

}
