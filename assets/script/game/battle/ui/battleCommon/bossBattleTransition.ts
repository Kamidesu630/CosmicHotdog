import { _decorator, Animation, Node, Vec3 } from 'cc';
import app from '../../../../app';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { HeroController } from '../../../entity/hero/heroController';
import { clampWorldPositionInsidePolygon, isWorldPositionInsidePolygon } from '../../common/bossArenaUtils';

const { ccclass } = _decorator;

/** Boss 战转场脚本 */
@ccclass('BossBattleTransition')
export class BossBattleTransition extends BaseWindow {
    /** 黑幕动画组件 */
    private _animation: Animation = null;

    /** 是否正在播放转场 */
    private _isPlaying: boolean = false;

    /** Boss 战玩家传送半径 */
    private _bossTeleportRadius: number = 150;

    /** Boss 战玩家圆周传送尝试次数 */
    private _bossTeleportTryCount: number = 16;

    /** Boss 世界坐标缓存 */
    private _bossWorldPosition: Vec3 = new Vec3();

    /** 玩家传送世界坐标缓存 */
    private _teleportWorldPosition: Vec3 = new Vec3();

    /** 玩家传送边界裁剪坐标缓存 */
    private _clampedTeleportWorldPosition: Vec3 = new Vec3();

    public initUI(data?: unknown) {
        super.initUI(data);
        this._animation = this.node.getComponent(Animation);
        if (this._animation === null) {
            throw new Error('[BossBattleTransition] 黑幕节点缺少 Animation 组件');
        }
        this.node.active = false;
    }

    /** 播放 Boss 战黑幕转场 */
    public async playTransition(bossNode: Node) {
        if (this._isPlaying) {
            throw new Error('[BossBattleTransition] Boss 战转场重复触发');
        }

        this._isPlaying = true;
        app.combatData.isBossBattleTransitionPlaying = true;
        this.node.active = true;
        try {
            await this.playAnimationOnce('blackInAnim');
            this.teleportHeroAroundBoss(bossNode);
            await this.playAnimationOnce('blackOutAnim');
        } finally {
            this.node.active = false;
            app.combatData.isBossBattleTransitionPlaying = false;
            this._isPlaying = false;
        }
    }

    /** 播放靶场黑幕转场，并在黑幕内执行靶场准备 */
    public async playTargetRangeTransition(targetWorldPosition: Vec3, prepareTargetRange: () => Promise<void>) {
        if (this._isPlaying) {
            throw new Error('[BossBattleTransition] Boss 战转场重复触发');
        }

        this._isPlaying = true;
        app.combatData.isBossBattleTransitionPlaying = true;
        this.node.active = true;
        try {
            await this.playAnimationOnce('blackInAnim');
            this.teleportHeroAroundWorldPosition(targetWorldPosition);
            await prepareTargetRange();
            await this.playAnimationOnce('blackOutAnim');
        } finally {
            this.node.active = false;
            app.combatData.isBossBattleTransitionPlaying = false;
            this._isPlaying = false;
        }
    }

    /** 单次播放指定黑幕动画并等待结束 */
    private playAnimationOnce(animationName: string) {
        return new Promise<void>((resolve) => {
            /** 动画结束回调 */
            const onFinished = () => {
                this._animation.off(Animation.EventType.FINISHED, onFinished, this);
                resolve();
            };
            this._animation.off(Animation.EventType.FINISHED, onFinished, this);
            this._animation.on(Animation.EventType.FINISHED, onFinished, this);
            this._animation.play(animationName);
        });
    }

    /** Boss 出生后将玩家传送到周围圆周 */
    private teleportHeroAroundBoss(bossNode: Node) {
        bossNode.getWorldPosition(this._bossWorldPosition);
        this.teleportHeroAroundWorldPosition(this._bossWorldPosition);
    }

    /** 将玩家传送到指定靶点周围的合法位置 */
    private teleportHeroAroundWorldPosition(targetWorldPosition: Vec3) {
        /** 英雄节点 */
        const heroNode = app.combatData.heroData.node;
        /** 英雄控制器 */
        const heroController = heroNode.getComponent(HeroController);
        if (heroController === null) {
            throw new Error('[BossBattleTransition] 英雄控制器不存在，无法执行 Boss 战传送');
        }

        /** 随机起始角度 */
        const startAngle = Math.random() * Math.PI * 2;
        /** 单次角度步进 */
        const angleStep = Math.PI * 2 / this._bossTeleportTryCount;
        /** 英雄碰撞半径 */
        const heroRadius = heroController.heroStatsScript.size;
        /** 寻路系统 */
        const pathfindingSystems = app.combatData.mapPathfindingSystems;

        for (let i = 0; i < this._bossTeleportTryCount; i++) {
            /** 当前角度 */
            const currentAngle = startAngle + angleStep * i;
            this._teleportWorldPosition.set(
                targetWorldPosition.x + Math.cos(currentAngle) * this._bossTeleportRadius,
                targetWorldPosition.y + Math.sin(currentAngle) * this._bossTeleportRadius,
                targetWorldPosition.z,
            );
            if (!isWorldPositionInsidePolygon(this._teleportWorldPosition, app.combatData.bossArenaWorldPointList)) {
                continue;
            }
            pathfindingSystems.clampWorldPosInsideMapBounds(
                this._teleportWorldPosition,
                heroRadius,
                this._clampedTeleportWorldPosition,
            );
            clampWorldPositionInsidePolygon(
                this._clampedTeleportWorldPosition,
                app.combatData.bossArenaWorldPointList,
                this._clampedTeleportWorldPosition,
            );
            if (!pathfindingSystems.isWalkableWorldWithRadius(this._clampedTeleportWorldPosition, heroRadius)) {
                continue;
            }

            heroController.heroMoveScript.teleportToWorldPosition(this._clampedTeleportWorldPosition);
            return;
        }

        throw new Error('[BossBattleTransition] Boss 战玩家传送失败：Boss 周围 150 半径圆周上不存在合法落点');
    }
}
