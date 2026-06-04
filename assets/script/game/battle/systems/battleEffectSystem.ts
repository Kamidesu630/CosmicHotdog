import { _decorator, Node } from 'cc';
import app from '../../../app';
import { EffectRuntime } from '../../../cfg/effectRuntimeData';
import { ItemRuntime } from '../../../cfg/itemRuntimeData';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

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
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        await app.itemRuntimeData.ensureInitialized();

        /** 目标物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
        this.applyItemRuntime(itemRuntime, targetNode);
    }

    /** 按物品运行时数据执行物品效果 */
    public applyItemRuntime(
        /** 物品运行时数据 */
        itemRuntime: ItemRuntime,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        this.ensureTargetNode(targetNode);
        this.applyEffectList(itemRuntime.effectList, itemRuntime.itemId, targetNode);
    }

    /** 执行效果列表 */
    public applyEffectList(
        /** 效果列表 */
        effectList: EffectRuntime[],
        /** 物品编号 */
        itemId: number,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        for (let i = 0; i < effectList.length; i++) {
            /** 当前效果运行时数据 */
            const effectRuntime = effectList[i];
            this.applySingleEffect(effectRuntime, itemId, targetNode);
        }
    }

    /** 执行单条效果 */
    private applySingleEffect(
        /** 当前效果运行时数据 */
        effectRuntime: EffectRuntime,
        /** 物品编号 */
        itemId: number,
        /** 生效目标节点 */
        targetNode: Node,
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

        throw new Error(`[BattleEffectSystem] 未处理的效果类型: effectKey=${effectRuntime.effectKey}, itemId=${itemId}`);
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

    /** 检查生效目标节点 */
    private ensureTargetNode(targetNode: Node) {
        if (!targetNode) {
            throw new Error('[BattleEffectSystem] targetNode 为空');
        }
    }

}
