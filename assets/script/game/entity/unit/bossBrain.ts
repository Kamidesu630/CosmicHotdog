import { _decorator, Node } from 'cc';
import app from '../../../app';
import { BattleFrameTaskCategory } from '../../battle/systems/battleFrameScheduler';
import { EliteBrain } from './eliteBrain';

const { ccclass } = _decorator;

/** Boss 复用精英怪的技能冷却、索敌、随机选技与施法间隔逻辑。 */
@ccclass('BossBrain')
export class BossBrain extends EliteBrain {
    /** 是否已激活仇恨，激活后持续执行 Boss 决策 */
    private _hasHatred: boolean = true;

    /** Boss 使用独立的 AI 分帧调度分类 */
    protected get frameTaskCategory() {
        return BattleFrameTaskCategory.BOSS_AI;
    }

    /** 初始化仇恨状态与精英怪共用的技能运行时 */
    public addListener() {
        this._hasHatred = this.unitController.unitData.hatred !== false;
        super.addListener();
    }

    /** 存档读取当前仇恨状态 */
    public get hasHatred() {
        return this._hasHatred;
    }

    /** 玩家首次攻击激活仇恨并开始 Boss 决策 */
    public activateHatredByPlayerAttack(casterNode: Node | undefined) {
        if (this._hasHatred || casterNode !== this._heroNode) {
            return;
        }
        this._hasHatred = true;
        this.registerToCurrentBattleFrameScheduler();
        app.combatData.commonBattleHUD.startBossBattleByHatred(this.unitStats);
    }

    /** 战斗过场期间暂停 Boss 决策 */
    public processFrameTask(deltaTime: number) {
        if (app.combatData.isBattleTransitionPlaying) {
            return;
        }
        super.processFrameTask(deltaTime);
    }

    /** 被动 Boss 在玩家首次攻击后才注册 AI 任务 */
    protected registerToCurrentBattleFrameScheduler() {
        if (this._hasHatred) {
            super.registerToCurrentBattleFrameScheduler();
        }
    }
}
