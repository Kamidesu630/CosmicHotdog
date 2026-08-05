/** 词条槽固定总上限 */
export const BATTLE_ENTRY_SLOT_CAPACITY: number = 6;

/** 武器槽固定总上限 */
export const BATTLE_WEAPON_SLOT_CAPACITY: number = 5;

/** 战斗规则配置 */
export class BattleRuleConfig {
    /** 是否已完成初始化 */
    private _isReady: boolean = false;

    /** 确保规则配置初始化完成 */
    public async ensureInitialized() {
        if (this._isReady) {
            return;
        }
        this._isReady = true;
    }
}
