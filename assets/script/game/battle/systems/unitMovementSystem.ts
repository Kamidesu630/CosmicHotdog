import { _decorator, Component, Vec3 } from 'cc';
import app from '../../../app';
import type { UnitMove } from '../../entity/unit/unitMove';
import type { UnitController } from '../../entity/unit/unitController';
import { BattleUnitRuntime, BattleUnitType } from './unitRegistrySystem';
import { RadialCrowdAgent, RadialCrowdSolver } from './radialCrowdSolver';

const { ccclass } = _decorator;

/** 带本次出生身份的避让快照，隔离跨帧回收与对象池复用 */
interface CrowdRuntimeAgent extends RadialCrowdAgent {
    /** 快照绑定的单位注册记录 */
    runtime: BattleUnitRuntime;
}

/** 统一推进活跃移动，复用空间分桶为敌群和召唤物执行分帧避让 */
@ccclass('UnitMovementSystem')
export class UnitMovementSystem extends Component {
    /** 当前正在移动的单位组件 */
    private readonly _activeMoves: Set<UnitMove> = new Set<UnitMove>();
    /** 本帧移动回调期间新登记的单位 */
    private readonly _pendingMoves: Set<UnitMove> = new Set<UnitMove>();
    /** 当前是否正在遍历移动单位 */
    private _isProcessing: boolean = false;
    /** 玩家中心避让求解器 */
    private readonly _crowdSolver = new RadialCrowdSolver();
    /** 一轮避让开始之间的最小时间间隔 */
    private readonly _crowdInterval = 0.1;
    /** 每帧最多处理的空间格与邻居配对操作数 */
    private readonly _crowdOperationBudget = 4096;
    /** 距本轮开始经过的时间，整轮完成前不重排队列 */
    private _crowdRoundElapsed = 0;
    /** 当前一轮的有效快照 */
    private readonly _crowdAgents: CrowdRuntimeAgent[] = [];
    /** 复用的快照对象，避免每轮为每只怪分配对象 */
    private readonly _crowdAgentPool: CrowdRuntimeAgent[] = [];
    /** 已发布结果的单位数量 */
    private _crowdPublishedCount = 0;
    /** 玩家世界坐标缓存 */
    private readonly _crowdHeroPosition = new Vec3();
    /** 移动系统战斗时间，用于淘汰过期修正 */
    private _elapsedSeconds = 0;

    /** 读取移动系统战斗时间 */
    public get elapsedSeconds() {
        return this._elapsedSeconds;
    }

    /** 登记开始移动的单位 */
    public registerMove(move: UnitMove) {
        if (this._activeMoves.has(move) || this._pendingMoves.has(move)) {
            throw new Error('[UnitMovementSystem] 移动单位重复登记');
        }
        if (this._isProcessing) {
            this._pendingMoves.add(move);
        } else {
            this._activeMoves.add(move);
        }
    }

    /** 注销停止移动的单位 */
    public unregisterMove(move: UnitMove) {
        if (!this._activeMoves.delete(move) && !this._pendingMoves.delete(move)) {
            throw new Error('[UnitMovementSystem] 移动单位注销失败，单位未登记');
        }
    }

    /** 推进本帧所有活跃移动 */
    protected update(deltaTime: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        this._elapsedSeconds += deltaTime;
        this._isProcessing = true;
        try {
            /** 本帧开始时已登记的活跃移动单位 */
            for (const move of this._activeMoves) {
                move.processMovement(deltaTime);
            }
        } finally {
            this._isProcessing = false;
            /** 移动回调中新加入的单位留到下一帧执行 */
            for (const move of this._pendingMoves) {
                this._activeMoves.add(move);
            }
            this._pendingMoves.clear();
        }
        this.processRadialCrowd(deltaTime);
    }

    /** 从玩家近处向外推进一轮，完成的内圈立即发布，同圈结果一起发布 */
    private processRadialCrowd(deltaTime: number) {
        this._crowdRoundElapsed += deltaTime;
        if (this._crowdSolver.isComplete && this._crowdRoundElapsed >= this._crowdInterval) {
            this.beginRadialCrowd();
        }
        this._crowdSolver.process(this._crowdOperationBudget);
        /** 当前战斗的单位登记表 */
        const registry = app.combatData.unitRegistrySystem;
        while (this._crowdPublishedCount < this._crowdSolver.readyCount) {
            /** 当前已完成圈层中的快照 */
            const agent = this._crowdAgents[this._crowdPublishedCount];
            // 单位可能在跨帧求解期间死亡、回收并复用，旧出生结果不能写入新单位。
            if (registry.getUnit(agent.id) === agent.runtime) {
                (agent.runtime.move as UnitMove).acceptRadialCrowdResult(agent);
            }
            this._crowdPublishedCount += 1;
        }
    }

    /** 每轮固定玩家中心与敌群、召唤物快照，排序与空间格均只建立一次 */
    private beginRadialCrowd() {
        this._crowdAgents.length = 0;
        this._crowdPublishedCount = 0;
        this._crowdRoundElapsed = 0;
        /** 当前敌群和友军快照，包含停止移动的前排，召唤物由独立避让组隔离 */
        const units = app.combatData.isEnemyRetreating ? [] : app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY);
        units.push(...app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ALLY));
        app.combatData.heroData.node.getWorldPosition(this._crowdHeroPosition);
        for (const runtime of units) {
            // Boss不进入避让快照，也不作为普通怪和精英怪的邻居参与计算。
            if ((runtime.controller as UnitController).unitType === 'boss') continue;
            /** 当前有效快照在复用池中的下标 */
            const index = this._crowdAgents.length;
            if (index === this._crowdAgentPool.length) {
                this._crowdAgentPool.push({
                    id: 0, group: 0, x: 0, y: 0, radius: 0, speed: 0, mobility: 0,
                    preferredX: 0, preferredY: 0, distanceSq: 0, ring: 0,
                    correctionX: 0, correctionY: 0, velocityX: 0, velocityY: 0, runtime,
                });
            }
            /** 复用的当前单位快照 */
            const agent = this._crowdAgentPool[index];
            if ((runtime.move as UnitMove).writeRadialCrowdAgent(agent)) {
                agent.runtime = runtime;
                this._crowdAgents.push(agent);
            }
        }
        this._crowdSolver.begin(this._crowdAgents, this._crowdHeroPosition.x, this._crowdHeroPosition.y);
    }

    protected onDestroy() {
        this._activeMoves.clear();
        this._pendingMoves.clear();
        this._crowdSolver.clear();
        this._crowdAgents.length = 0;
        this._crowdAgentPool.length = 0;
    }
}
