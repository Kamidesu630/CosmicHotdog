import { _decorator, Component, Vec3 } from 'cc';
import { AIMove } from './AIMove';
import { MobAnimation } from './mobAnimation';
import { MonsterStats } from './monsterStats';
import { MobController, MonsterStatus } from '../mob/mobController';
import app from '../../../app';

const { ccclass, property } = _decorator;

@ccclass('AIWander')
export class AIWander extends Component {
    /**
     * AIWander - 怪物游荡系统
     *
     * 用途
     * - 在玩家未进入追击范围时，使怪物在锚点周围随机游走（走停走停）；
     * - 与 `AIMove` 组合使用，通过 `moveTo()` 逐点前进；
     * - 与 `MobController` 协作，状态为 IDLE 且可被锁定时才生效。
     *
     * 使用方法
     * - 控制器在初始化时注入 `controller/move/stats/animation` 并调用 `initUI()`；
     * - 可通过 `resetAnchor(pos?)` 重新定位游荡锚点；
     * - 根据 `dwellMin/Max` 控制停顿区间，`repathCooldown` 节流下发 `moveTo`。
     */
    @property({ tooltip: '启用游荡逻辑（需在控制器上勾选以挂载该脚本）' })
    public wanderEnabled: boolean = true;

    @property({ tooltip: '到点停顿最短时长（秒）' })
    public dwellMin: number = 1.5;

    @property({ tooltip: '到点停顿最长时长（秒）' })
    public dwellMax: number = 1.5;

    @property({ tooltip: '重复下发 moveTo 的冷却（秒）' })
    public repathCooldown: number = 0.3;

    @property({ tooltip: '到达判定距离（米）' })
    public arrivalDist: number = 0.25;

    @property({ tooltip: '疑似卡死重采样超时（秒）' })
    public stuckTimeout: number = 1.5;

    /** 控制器注入 */
    public controller: MobController;
    /** 移动脚本注入 */
    public move: AIMove;
    /** 数值脚本注入 */
    public stats: MonsterStats;
    /** 动画脚本（可选），游荡时播跑步/停顿播待机 */
    public animation: MobAnimation | null = null;

    private _anchor: Vec3 | null = null;
    private _target: Vec3 | null = null;
    private _dwellRemain: number = 0;
    private _repathRemain: number = 0;
    private _stuckRemain: number = 0;
    private _lastPos: Vec3 | null = null;

    public initUI(): void {
        this._anchor = this.node.getWorldPosition().clone();
        this._target = null;
        this._dwellRemain = 0;
        this._repathRemain = 0;
        this._stuckRemain = this.stuckTimeout;
        this._lastPos = this.node.getWorldPosition().clone();
    }

    public resetAnchor(pos?: Vec3): void {
        this._anchor = (pos ?? this.node.getWorldPosition()).clone();
        this._target = null;
        this._dwellRemain = 0;
        this._repathRemain = 0;
        this._stuckRemain = this.stuckTimeout;
        this._lastPos = this.node.getWorldPosition().clone();
    }

    update(dt: number) {
        if (!this.wanderEnabled || !this.controller || !this.move) return;

        // 仅在空闲、非忙、且允许被锁定（不在靠拢出口阶段）时生效
        if (this.controller.isBusy()) return;
        if (this.controller.getCurrentStatus() !== MonsterStatus.IDLE) return;
        if (!this.controller.canBeLocked()) return;

        const radius = this.stats?.chaseRange ?? this.controller.chaseRange;

        // 玩家进入追击范围 -> 切到 CHASE 由现有逻辑接管
        const playerNode = this.controller.BrainScript?.getPlayerNode?.();
        if (playerNode) {
            const d = Vec3.distance(playerNode.worldPosition, this.node.worldPosition);
            if (d <= radius) {
                this.controller.setStatus(MonsterStatus.CHASE);
                return;
            }
        }

        // 锚点初始化
        if (!this._anchor) {
            this.initUI();
        }

        // 停顿阶段：仅播放待机动画
        if (this._dwellRemain > 0) {
            this._dwellRemain -= dt;
            this.animation?.playIdleAnimation?.();
            return;
        }

        // 卡死检测：位置几乎未变化则倒计时，归零则强制重采样
        if (this._lastPos) {
            const moved = Vec3.distance(this._lastPos, this.node.getWorldPosition());
            if (moved < 0.02) {
                this._stuckRemain -= dt;
            } else {
                this._stuckRemain = this.stuckTimeout;
                this._lastPos = this.node.getWorldPosition().clone();
            }
        }

        const reached = this._target
            ? Vec3.distance(this.node.getWorldPosition(), this._target) <= this.arrivalDist
            : true;

        if (reached || !this._target || this._stuckRemain <= 0) {
            this._target = this._sampleTarget(this._anchor!, radius);
            // 走停走停：起步前先停顿一段时间
            this._dwellRemain = this._rand(this.dwellMin, this.dwellMax);
            this._repathRemain = 0;
            this._stuckRemain = this.stuckTimeout;
            return;
        }

        // 行进阶段：节流下发 moveTo，并播放跑步动画
        this._repathRemain -= dt;
        if (this._repathRemain <= 0 && this._target) {
            this.move.moveTo(this._target);
            this._repathRemain = this.repathCooldown;
            this.animation?.playRunAnimation?.();
        }
    }

    private _sampleTarget(anchor: Vec3, radius: number): Vec3 {
        const angle = Math.random() * Math.PI * 2;
        const dist = Math.random() * radius;
        const candidate = new Vec3(
            anchor.x + Math.cos(angle) * dist,
            anchor.y,
            anchor.z + Math.sin(angle) * dist
        );
        // 吸附到导航网格最近点，确保不出网格
        // @ts-ignore
        const closest = app.combatData?.navMeshMgr?.getClosestPoint(candidate) || candidate;
        return closest;
    }

    private _rand(min: number, max: number): number {
        if (max < min) return min;
        return min + Math.random() * (max - min);
    }
}


