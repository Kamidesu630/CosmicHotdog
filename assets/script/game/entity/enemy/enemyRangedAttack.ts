import { _decorator, Component, js, Node, Vec3 } from 'cc';
import app from '../../../app';
import { SkillHitRuntime } from '../../../cfg/skillRuntimeData';
import { bulletBase } from '../../weapon/base/bulletBase';
import '../../weapon/bullet/piercingBullet';
import '../../weapon/bullet/primaryBullet';
import '../../weapon/bullet/missileBullet';
import { EnemyAttackBase } from './enemyAttackBase';

const { ccclass } = _decorator;
const RADIAN_TO_DEGREE = 180 / Math.PI;
const DEGREE_TO_RADIAN = Math.PI / 180;
const ENEMY_CAMP_ID = 2;

/** 敌人远程攻击快照 */
interface EnemyShotCombatData {
    /** 本次攻击伤害 */
    attack: number;
    /** 本次攻击暴击率 */
    critRate: number;
    /** 本次攻击暴击伤害 */
    critDamage: number;
    /** 本次攻击弹丸数量 */
    bulletNum: number;
}

/**
 * EnemyRangedAttack - 敌人远程攻击脚本
 *
 * 用途
 * - 根据怪物配置发射单发或散射弹丸；
 * - 复用现有弹丸对象池与弹丸脚本；
 * - 将远程行为从动画层拆出，保持职责清晰。
 */
@ccclass('EnemyRangedAttack')
export class EnemyRangedAttack extends EnemyAttackBase {
    /** 已发起的弹丸池注册任务 */
    private static _bulletRegisterTaskMap: Map<string, Promise<void>> = new Map();

    /** 当前远程怪物使用的弹丸配置 */
    private _bulletData: any = null;

    /** 当前远程怪物散射角度 */
    private _angle: number = 0;

    /** 当前远程怪物弹丸数量 */
    private _baseBulletNum: number = 1;

    /** 单发弹丸方向缓存 */
    private _singleBulletDirection: Vec3 = new Vec3();

    /** 当前怪物发射点世界坐标缓存 */
    private _fireWorldPosition: Vec3 = new Vec3();

    /** 当前目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    public initUI(data?: any) {
        super.initUI(data);
        this._initializeRangedConfig();
    }

    /** 初始化远程攻击配置 */
    private _initializeRangedConfig() {
        /** 当前怪物弹丸配置编号 */
        const bulletId = Number(this.enemyController.enemyData.useBulletId);
        if (!Number.isFinite(bulletId) || bulletId <= 0) {
            throw new Error(`[EnemyRangedAttack] 远程怪物缺少有效 useBulletId: enemy=${this.enemyController.enemyData.name}, value=${this.enemyController.enemyData.useBulletId}`);
        }

        /** 当前远程怪物散射角度 */
        const angle = Number(this.enemyController.enemyData.angle);
        if (!Number.isFinite(angle)) {
            throw new Error(`[EnemyRangedAttack] 远程怪物 angle 非法: enemy=${this.enemyController.enemyData.name}, value=${this.enemyController.enemyData.angle}`);
        }

        /** 当前远程怪物基础弹丸数量 */
        const bulletNum = Number(this.enemyController.enemyData.bulletNum);
        if (!Number.isFinite(bulletNum) || bulletNum <= 0) {
            throw new Error(`[EnemyRangedAttack] 远程怪物 bulletNum 非法: enemy=${this.enemyController.enemyData.name}, value=${this.enemyController.enemyData.bulletNum}`);
        }

        const bulletTable: any = app.dataConfig.getTable('bulletData');
        this._bulletData = bulletTable[String(bulletId)];
        if (!this._bulletData) {
            throw new Error(`[EnemyRangedAttack] 弹丸配置不存在: enemy=${this.enemyController.enemyData.name}, bulletId=${bulletId}`);
        }

        this._angle = angle;
        this._baseBulletNum = Math.max(1, Math.floor(bulletNum));
        this._ensureBulletPoolRegistered();
    }

    public async executeAttack() {
        this.enemyController.views['damagePos'].getWorldPosition(this._fireWorldPosition);
        this._targetWorldPosition.set(this.enemyBrain.attackTargetPosition);
        Vec3.subtract(this._singleBulletDirection, this._targetWorldPosition, this._fireWorldPosition);
        this._singleBulletDirection.normalize();

        /** 当前远程攻击快照 */
        const shotCombatData = this._buildShotCombatData();
        await this._spawnBulletsByDirection(this._singleBulletDirection, shotCombatData);
    }

    /** 确保弹丸对象池已注册 */
    private _ensureBulletPoolRegistered() {
        const registerKey = this._bulletData.key;
        let registerTask = EnemyRangedAttack._bulletRegisterTaskMap.get(registerKey);
        if (registerTask === undefined) {
            registerTask = app.objectPoolManager.registerConfigByPath(
                this._bulletData.key,
                this._bulletData.prefab,
                20,
                9999,
                this._bulletData.bundle,
                this._bulletData.scriptName,
            );
            EnemyRangedAttack._bulletRegisterTaskMap.set(registerKey, registerTask);
        }
        return registerTask;
    }

    /** 按方向生成弹丸 */
    private async _spawnBulletsByDirection(direction: Vec3, shotCombatData: EnemyShotCombatData) {
        await this._ensureBulletPoolRegistered();

        const bulletCount = shotCombatData.bulletNum;
        if (bulletCount === 1) {
            await this._spawnSingleBullet(direction, 0, shotCombatData);
            return;
        }

        /** 当前散射起始偏移角度 */
        const startOffset = -(bulletCount - 1) * 0.5 * this._angle;
        for (let i = 0; i < bulletCount; i++) {
            /** 当前弹丸偏移角 */
            const angleOffset = startOffset + i * this._angle;
            await this._spawnSingleBullet(direction, angleOffset, shotCombatData);
        }
    }

    /** 生成单颗弹丸 */
    private async _spawnSingleBullet(baseDirection: Vec3, angleOffset: number, shotCombatData: EnemyShotCombatData) {
        /** 当前弹丸节点 */
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            this._bulletData.key,
            null,
            app.combatData.worldRoot.bulletRoot,
        );

        /** 当前弹丸飞行方向 */
        const bulletDirection = this._rotateDirection2D(baseDirection, angleOffset);
        bulletNode.setWorldPosition(this._fireWorldPosition);

        /** 当前弹丸朝向角 */
        const bulletAngle = Math.atan2(bulletDirection.y, bulletDirection.x) * RADIAN_TO_DEGREE;
        bulletNode.angle = bulletAngle;
        this._initializeBulletNode(bulletNode, bulletDirection, shotCombatData, this.enemyBrain.attackTarget, this._targetWorldPosition);
    }

    /** 初始化弹丸运行时数据 */
    private _initializeBulletNode(
        bulletNode: Node,
        direction: Vec3,
        shotCombatData: EnemyShotCombatData,
        targetNode: Node | null,
        targetWorldPosition: Vec3,
    ) {
        /** 当前弹丸脚本实例 */
        const bulletScript = this._getBulletScript(bulletNode);
        bulletScript.poolKey = this._bulletData.key;
        bulletScript.setTargetData(targetNode, targetWorldPosition);
        bulletScript.attack = shotCombatData.attack;
        bulletScript.critRate = shotCombatData.critRate;
        bulletScript.critDamage = shotCombatData.critDamage;
        bulletScript.flySpeed = this._bulletData.flySpeed + this.enemyStats.projectileSpeed;
        bulletScript.flyDistance = this._bulletData.flyDistance;
        bulletScript.hitRadius = this._bulletData.hitRadius;
        bulletScript.skillHitId = Number(this._bulletData.skillHitId) | 0;
        bulletScript.skillHitLength = 0;
        bulletScript.skillHitWidth = 0;

        if (this._bulletData.damageRang > 0) {
            bulletScript.damageRange = this.enemyStats.buildSkillRangeValue(this._bulletData.damageRang);
        } else {
            bulletScript.damageRange = 0;
        }

        this._applyBulletSkillRangeProfile(bulletScript);
        bulletScript.initBullet(direction, ENEMY_CAMP_ID);
    }

    /** 读取弹丸脚本 */
    private _getBulletScript(bulletNode: Node) {
        /** 当前弹丸脚本类名 */
        const scriptName = String(this._bulletData.scriptName).trim();
        if (!scriptName) {
            throw new Error(`[EnemyRangedAttack] 弹丸配置缺少 scriptName: bulletKey=${this._bulletData.key}`);
        }

        /** 当前弹丸脚本构造函数 */
        const bulletScriptCtor = js.getClassByName(scriptName) as new () => Component;
        if (!bulletScriptCtor) {
            throw new Error(`[EnemyRangedAttack] 弹丸脚本未注册: scriptName=${scriptName}, bulletKey=${this._bulletData.key}`);
        }

        /** 当前弹丸脚本实例 */
        const bulletScript = bulletNode.getComponent(bulletScriptCtor) as bulletBase & {
            initBullet(direction: Vec3, campId: number): void;
        };
        if (!bulletScript) {
            throw new Error(`[EnemyRangedAttack] 弹丸节点缺少脚本组件: scriptName=${scriptName}, bulletKey=${this._bulletData.key}`);
        }
        return bulletScript;
    }

    /** 应用弹丸技能范围快照 */
    private _applyBulletSkillRangeProfile(bulletScript: bulletBase) {
        const safeSkillHitId = bulletScript.skillHitId | 0;
        if (safeSkillHitId <= 0) {
            return;
        }

        /** 当前技能命中运行时 */
        const hitRuntime = app.skillRuntimeData.getSkillHitRuntime(safeSkillHitId);
        this._fillBulletSkillRangeSnapshot(bulletScript, hitRuntime);
    }

    /** 填充弹丸矩形命中范围快照 */
    private _fillBulletSkillRangeSnapshot(bulletScript: bulletBase, hitRuntime: SkillHitRuntime) {
        if (hitRuntime.hitKey !== 'rect') {
            return;
        }
        bulletScript.skillHitLength = this.enemyStats.buildSkillRangeValue(
            app.skillRuntimeData.resolveSkillLevelNumberValue(hitRuntime.length, 1, 'hit.length'),
        );
        bulletScript.skillHitWidth = this.enemyStats.buildSkillRangeValue(
            app.skillRuntimeData.resolveSkillLevelNumberValue(hitRuntime.width, 1, 'hit.width'),
        );
    }

    /** 组装一次远程攻击快照 */
    private _buildShotCombatData(): EnemyShotCombatData {
        /** 当前最终弹丸数量 */
        const bulletNum = Math.max(1, this._baseBulletNum + this.enemyStats.currentBulletNum);
        return {
            attack: this.enemyStats.currentAttack,
            critRate: this.enemyStats.currentCritRate,
            critDamage: this.enemyStats.currentCritDamage,
            bulletNum: bulletNum,
        };
    }

    /** 计算旋转后的二维方向 */
    private _rotateDirection2D(baseDirection: Vec3, angleOffset: number) {
        /** 当前角度弧度值 */
        const angleRad = angleOffset * DEGREE_TO_RADIAN;
        /** 当前余弦值 */
        const cosValue = Math.cos(angleRad);
        /** 当前正弦值 */
        const sinValue = Math.sin(angleRad);
        return new Vec3(
            baseDirection.x * cosValue - baseDirection.y * sinValue,
            baseDirection.x * sinValue + baseDirection.y * cosValue,
            0,
        );
    }
}
