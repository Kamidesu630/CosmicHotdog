import { _decorator, Node, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { WeaponScript } from '../../weapon/weaponScript';
import { WeaponConfig } from '../../weapon/weaponConfig';
import { MonsterStats } from '../common/monsterStats';

const { ccclass, property } = _decorator;

/**
 * MobWeapon - 怪物武器管理器（与 NPCWeapon 对齐）
 *
 * 用途：
 * - 管理 weaponNode 下的武器子节点
 * - 根据 weaponId 激活/隐藏武器节点
 * - 调用当前激活武器的 WeaponScript.shoot()
 * - 支持从 MonsterStats 覆盖伤害值
 */
@ccclass('MobWeapon')
export class MobWeapon extends BaseWindow {

    /**
     * 武器父节点（包含所有武器子节点）
     */
    @property({
        type: Node,
        tooltip: "武器父节点，包含所有武器子节点"
    })
    public weaponNode: Node = null;

    /**
     * 初始武器ID
     */
    @property({
        tooltip: "初始武器ID，对应武器节点名称"
    })
    public weaponId: string = '';

    /**
     * 当前激活的武器脚本
     */
    private _currentWeaponScript: WeaponScript = null;

    /**
     * 当前激活的武器节点
     */
    private _currentWeaponNode: Node = null;

    /**
     * 关联的怪物数值脚本（用于覆盖伤害）
     */
    public stats: MonsterStats = null;

    constructor() {
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();

        // 初始化武器
        this._initializeWeapon();
    }

    public addListener() {
        // 怪物武器不需要监听事件，由 AI 控制
    }

    /**
     * 初始化武器（激活初始武器）
     */
    private _initializeWeapon(): void {
        if (!this.weaponNode) {
            console.error('[MobWeapon] weaponNode 未配置');
            return;
        }

        if (!this.weaponId || this.weaponId === '') {
            console.error('[MobWeapon] weaponId 未配置');
            return;
        }

        // 激活初始武器
        this.switchWeapon(this.weaponId);
    }

    /**
     * 切换武器（激活指定武器节点，隐藏其他）
     * @param weaponId 武器ID字符串（对应武器节点名称）
     */
    public switchWeapon(weaponId: string): void {
        if (!this.weaponNode) {
            console.error('[MobWeapon] weaponNode 未配置');
            return;
        }

        // 查找目标武器节点
        let targetWeaponNode: Node = null;
        for (let i = 0; i < this.weaponNode.children.length; i++) {
            const child = this.weaponNode.children[i];
            if (child.name === weaponId) {
                targetWeaponNode = child;
                break;
            }
        }

        if (!targetWeaponNode) {
            console.error(`[MobWeapon] 未找到武器节点: ${weaponId}`);
            return;
        }

        // 隐藏所有武器节点
        for (let i = 0; i < this.weaponNode.children.length; i++) {
            this.weaponNode.children[i].active = false;
        }

        // 激活目标武器节点
        targetWeaponNode.active = true;
        this._currentWeaponNode = targetWeaponNode;

        // 获取武器脚本
        this._currentWeaponScript = targetWeaponNode.getComponent(WeaponScript);
        if (!this._currentWeaponScript) {
            console.error(`[MobWeapon] 武器节点 ${weaponId} 缺少 WeaponScript 组件`);
            return;
        }
    }

    /**
     * 射击方法（AI 控制）
     * @param targetDamagePos 目标伤害位置节点（玩家/建筑身上的 damagePos）
     */
    public shoot(targetDamagePos: Node): void {
        if (!this._currentWeaponScript) {
            console.warn('[MobWeapon] 当前没有装备武器');
            return;
        }

        if (!targetDamagePos || !targetDamagePos.isValid) {
            console.warn('[MobWeapon] 目标位置无效');
            return;
        }

        // 计算从枪口指向目标的方向
        const direction = this._calculateShootDirection(targetDamagePos);
        if (!direction) {
            return;
        }

        // 调用武器脚本射击
        this._currentWeaponScript.shoot(direction);
    }

    /**
     * 计算射击方向（AI 模式）
     * @param targetDamagePos 目标伤害位置节点
     * @returns 射击方向向量（已归一化），失败返回null
     */
    private _calculateShootDirection(targetDamagePos: Node): Vec3 | null {
        // 1. 获取枪口位置
        const firePos = this._currentWeaponScript?.firePosition;
        if (!firePos || !firePos.isValid) {
            console.warn('[MobWeapon] 枪口位置无效');
            return null;
        }

        // 2. 获取目标位置
        const muzzlePos = firePos.getWorldPosition();
        const targetWorldPos = targetDamagePos.getWorldPosition();

        // 3. 计算从枪口指向目标的方向向量
        const direction = new Vec3();
        Vec3.subtract(direction, targetWorldPos, muzzlePos);
        direction.normalize();

        return direction;
    }

    /**
     * 获取当前武器配置
     */
    public getCurrentWeaponConfig(): WeaponConfig | null {
        return this._currentWeaponScript?.config || null;
    }

    /**
     * 获取当前武器脚本
     */
    public getCurrentWeaponScript(): WeaponScript | null {
        return this._currentWeaponScript;
    }

    /**
     * 获取攻击范围
     */
    public getAttackRange(): number {
        if (!this._currentWeaponScript) {
            return 10; // 默认攻击范围
        }
        return this._currentWeaponScript.config.attackRange;
    }

    /**
     * 检查是否可以射击
     */
    public canShoot(): boolean {
        return this._currentWeaponScript?.canShoot() ?? false;
    }

    public onDestroy(): void {
        // 清理资源
    }
}
