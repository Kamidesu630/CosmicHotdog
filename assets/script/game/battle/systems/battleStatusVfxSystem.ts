import { _decorator, Animation, Node } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EffectPlayAnim } from '../../common/effectPlayAnim';
import { UnitController } from '../../entity/unit/unitController';

const { ccclass } = _decorator;

/** 状态视觉特效键 */
export type BattleStatusVfxKey = 'slow' | 'stun' | 'freeze';

/** 状态特效来源 */
interface StatusVfxSource {
    /** 效果来源类型 */
    sourceType: string;
    /** 效果来源编号 */
    sourceId: number;
}

/** 状态视觉特效实例 */
interface StatusVfxInstance {
    /** 目标单位编号 */
    unitId: number;
    /** 状态视觉特效键 */
    effectKey: BattleStatusVfxKey;
    /** 对象池键 */
    poolKey: string;
    /** 生效来源键集合 */
    sourceKeySet: Set<string>;
    /** 已生成的特效节点 */
    effectNode: Node | null;
}

/** 战斗状态视觉特效管理器 */
@ccclass('BattleStatusVfxSystem')
export class BattleStatusVfxSystem extends BaseWindow {
    /** 状态特效实例表 */
    private _statusVfxInstanceMap: Map<string, StatusVfxInstance> = new Map();

    public initUI(data?: unknown) {
        super.initUI(data);
    }

    /** 预加载当前战斗使用的状态特效 */
    public async preload() {
        await Promise.all([
            app.objectPoolManager.registerConfigByPath(
                'vertigo',
                'prefab/effect/buffEffect/vertigo',
                30,
                999,
                'battleCommon',
                'EffectPlayAnim',
            ),
            app.objectPoolManager.registerConfigByPath(
                'slow',
                'prefab/effect/buffEffect/slow',
                30,
                999,
                'battleCommon',
                'EffectPlayAnim',
            ),
            app.objectPoolManager.registerConfigByPath(
                'freeze',
                'prefab/effect/buffEffect/freeze',
                30,
                999,
                'battleCommon',
                'EffectPlayAnim',
            ),
        ]);
    }

    /** 对单位施加状态视觉特效 */
    public applyControlStatusVfx(
        effectKey: BattleStatusVfxKey,
        unitId: number,
        targetNode: Node,
        context: StatusVfxSource,
    ) {
        const instanceKey = this.buildInstanceKey(unitId, effectKey);
        const sourceKey = this.buildSourceKey(context);
        const existingInstance = this._statusVfxInstanceMap.get(instanceKey);
        if (existingInstance !== undefined) {
            existingInstance.sourceKeySet.add(sourceKey);
            return;
        }
        /** 当前状态特效挂载节点 */
        const effectAnchorNode = this.resolveEffectAnchorNode(effectKey, targetNode);
        if (effectAnchorNode === null) {
            return;
        }
        /** 状态特效实例 */
        const statusVfxInstance: StatusVfxInstance = {
            unitId: unitId,
            effectKey: effectKey,
            poolKey: this.readPoolKey(effectKey),
            sourceKeySet: new Set([sourceKey]),
            effectNode: null,
        };
        this._statusVfxInstanceMap.set(instanceKey, statusVfxInstance);
        void this.spawnControlStatusVfx(instanceKey, statusVfxInstance, effectAnchorNode);
    }

    /** 移除指定来源的状态视觉特效 */
    public removeControlStatusVfx(
        effectKey: BattleStatusVfxKey,
        unitId: number,
        context: StatusVfxSource,
    ) {
        const instanceKey = this.buildInstanceKey(unitId, effectKey);
        const statusVfxInstance = this._statusVfxInstanceMap.get(instanceKey);
        if (statusVfxInstance === undefined) {
            return;
        }
        statusVfxInstance.sourceKeySet.delete(this.buildSourceKey(context));
        if (statusVfxInstance.sourceKeySet.size > 0) {
            return;
        }
        this._statusVfxInstanceMap.delete(instanceKey);
        this.recycleStatusVfx(statusVfxInstance);
    }

    /** 移除指定单位的全部状态视觉特效 */
    public clearStatusVfxByUnitId(unitId: number) {
        const instanceKeyList = Array.from(this._statusVfxInstanceMap.keys());
        for (let i = 0; i < instanceKeyList.length; i++) {
            const instanceKey = instanceKeyList[i];
            const statusVfxInstance = this._statusVfxInstanceMap.get(instanceKey);
            if (statusVfxInstance === undefined || statusVfxInstance.unitId !== unitId) {
                continue;
            }
            this._statusVfxInstanceMap.delete(instanceKey);
            this.recycleStatusVfx(statusVfxInstance);
        }
    }

    /** 异步生成状态视觉特效 */
    private async spawnControlStatusVfx(
        instanceKey: string,
        statusVfxInstance: StatusVfxInstance,
        targetNode: Node,
    ) {
        const effectNode = await app.objectPoolManager.spawnAndInit(
            statusVfxInstance.poolKey,
            {
                poolKey: statusVfxInstance.poolKey,
                autoRecycleOnFinished: false,
            },
            targetNode,
        );
        const currentInstance = this._statusVfxInstanceMap.get(instanceKey);
        if (currentInstance !== statusVfxInstance) {
            app.objectPoolManager.recycle(statusVfxInstance.poolKey, effectNode);
            return;
        }
        statusVfxInstance.effectNode = effectNode;
        effectNode.active = true;
        const effectPlayAnim = effectNode.getComponent(EffectPlayAnim);
        if (effectPlayAnim === null) {
            throw new Error(`[BattleStatusVfxSystem] 状态特效缺少 EffectPlayAnim 组件: effectKey=${statusVfxInstance.effectKey}`);
        }
        effectPlayAnim.playAnimation();
    }

    /** 回收状态视觉特效 */
    private recycleStatusVfx(statusVfxInstance: StatusVfxInstance) {
        if (statusVfxInstance.effectNode === null) {
            return;
        }
        if (statusVfxInstance.effectKey === 'freeze') {
            this.playFreezeOutAnimation(statusVfxInstance);
            return;
        }
        app.objectPoolManager.recycle(statusVfxInstance.poolKey, statusVfxInstance.effectNode);
        statusVfxInstance.effectNode = null;
    }

    /** 播放冻结结束动画后回收特效 */
    private playFreezeOutAnimation(statusVfxInstance: StatusVfxInstance) {
        const effectNode = statusVfxInstance.effectNode;
        statusVfxInstance.effectNode = null;
        if (!effectNode.isValid) {
            return;
        }
        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error('[BattleStatusVfxSystem] 冻结特效缺少 Animation 组件');
        }
        animation.off(Animation.EventType.FINISHED);
        animation.once(Animation.EventType.FINISHED, () => {
            if (!effectNode.isValid) {
                return;
            }
            app.objectPoolManager.recycle(statusVfxInstance.poolKey, effectNode);
        });
        animation.play('freezeOutAnim');
    }

    /** 读取状态特效对象池键 */
    private readPoolKey(effectKey: BattleStatusVfxKey) {
        switch (effectKey) {
            case 'slow':
                return 'slow';
            case 'stun':
                return 'vertigo';
            case 'freeze':
                return 'freeze';
        }
        throw new Error(`[BattleStatusVfxSystem] 未支持的状态特效键: effectKey=${effectKey}`);
    }

    /** 读取状态特效对应的预制体挂载节点 */
    private resolveEffectAnchorNode(effectKey: BattleStatusVfxKey, targetNode: Node) {
        /** 单位特效根节点 */
        const effectRootNode = targetNode.getChildByName('effect');
        /** 建筑等非怪物单位不包含状态特效挂点 */
        if (effectRootNode === null) {
            return null;
        }
        switch (effectKey) {
            case 'slow':
                return effectRootNode.getChildByName('bodyEffect');
            case 'stun':
                return effectRootNode.getChildByName('headEffect');
            case 'freeze': {
                const unitController = targetNode.getComponent(UnitController);
                if (unitController.unitType === 'elites' || unitController.unitType === 'boss') {
                    return effectRootNode.getChildByName('bodyEffect').getChildByName('freezeRoot');
                }
                return effectRootNode.getChildByName('bodyEffect');
            }
        }
        throw new Error(`[BattleStatusVfxSystem] 未支持的状态特效挂载节点: effectKey=${effectKey}`);
    }

    /** 构建状态特效实例键 */
    private buildInstanceKey(unitId: number, effectKey: BattleStatusVfxKey) {
        return `${unitId}:${effectKey}`;
    }

    /** 构建状态特效来源键 */
    private buildSourceKey(context: StatusVfxSource) {
        return `${context.sourceType}:${context.sourceId}`;
    }

    protected onDestroy() {
        const statusVfxInstanceList = Array.from(this._statusVfxInstanceMap.values());
        for (let i = 0; i < statusVfxInstanceList.length; i++) {
            this.recycleStatusVfx(statusVfxInstanceList[i]);
        }
        this._statusVfxInstanceMap.clear();
        super.onDestroy();
    }
}
