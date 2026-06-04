import { _decorator, Node } from 'cc';
import app from '../../../app';
import { EffectRuntime } from '../../../cfg/effectRuntimeData';
import { ItemRuntime } from '../../../cfg/itemRuntimeData';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 战斗效果执行上下文 */
export interface BattleEffectContext {
    /** 受效目标节点 */
    targetNode: Node;
    /** 效果来源节点 */
    sourceNode?: Node;
    /** 物品编号 */
    itemId?: number;
}

@ccclass('BattleEffectSystem')
export class BattleEffectSystem extends BaseWindow {
    constructor() {
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
    }

    /** 按物品编号执行物品效果 */
    public async applyItemById(
        /** 物品编号 */
        itemId: number,
        /** 效果上下文 */
        context: BattleEffectContext,
    ) {
        await app.itemRuntimeData.ensureInitialized();

        /** 目标物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
        this.applyItemRuntime(itemRuntime, context);
    }

    /** 按物品运行时数据执行物品效果 */
    public applyItemRuntime(
        /** 物品运行时数据 */
        itemRuntime: ItemRuntime,
        /** 效果上下文 */
        context: BattleEffectContext,
    ) {
        const nextContext: BattleEffectContext = {
            targetNode: context.targetNode,
            sourceNode: context.sourceNode,
            itemId: itemRuntime.itemId,
        };
        this.applyEffectList(itemRuntime.effectList, nextContext);
    }

    /** 执行效果列表 */
    public applyEffectList(
        /** 效果列表 */
        effectList: EffectRuntime[],
        /** 效果上下文 */
        context: BattleEffectContext,
    ) {
        this.ensureContext(context);

        for (let i = 0; i < effectList.length; i++) {
            /** 当前效果运行时数据 */
            const effectRuntime = effectList[i];
            this.applySingleEffect(effectRuntime, context);
        }
    }

    /** 执行单条效果 */
    private applySingleEffect(
        /** 当前效果运行时数据 */
        effectRuntime: EffectRuntime,
        /** 效果上下文 */
        context: BattleEffectContext,
    ) {
        if (effectRuntime.duration > 0) {
            throw new Error(`[BattleEffectSystem] 暂未实现持续效果: effectKey=${effectRuntime.effectKey}, duration=${effectRuntime.duration}`);
        }

        if (effectRuntime.effectKey === 'addGold') {
            this.applyAddGold(effectRuntime);
            return;
        }

        if (effectRuntime.effectKey === 'addExp') {
            this.applyAddExp(effectRuntime);
            return;
        }

        throw new Error(`[BattleEffectSystem] 未处理的效果类型: effectKey=${effectRuntime.effectKey}, itemId=${context.itemId}`);
    }

    /** 执行加金币效果 */
    private applyAddGold(
        /** 当前效果运行时数据 */
        effectRuntime: EffectRuntime,
    ) {
        const nextGold = app.userModel.gold + effectRuntime.value;
        app.userModel.gold = nextGold;
    }

    /** 执行加经验效果 */
    private applyAddExp(
        /** 当前效果运行时数据 */
        effectRuntime: EffectRuntime,
    ) {
        /** 当前背包物品数据 */
        const currentItemMap = app.userModel.item;
        /** 当前经验原始值 */
        const rawExp = Number(currentItemMap.exp);
        /** 经验物品当前数量 */
        let currentExp = 0;
        if (Number.isFinite(rawExp)) {
            currentExp = rawExp;
        }
        /** 下一份背包物品数据 */
        const nextItemMap: { [key: string]: number } = {
            ...currentItemMap,
        };
        nextItemMap.exp = currentExp + effectRuntime.value;
        app.userModel.item = nextItemMap;
    }

    /** 检查效果执行上下文 */
    private ensureContext(
        /** 效果上下文 */
        context: BattleEffectContext,
    ) {
        if (!context) {
            throw new Error('[BattleEffectSystem] effect context 为空');
        }
        if (!context.targetNode) {
            throw new Error('[BattleEffectSystem] targetNode 为空');
        }
    }
}
