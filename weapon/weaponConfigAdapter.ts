import { WeaponConfig } from './weaponConfig';

/**
 * WeaponConfigAdapter - 武器配置适配器
 *
 * 用途：
 * - 将旧的 data.json 配置格式转换为新的 WeaponConfig 格式
 * - 保证向后兼容性，平滑迁移
 * - 提供配置验证和默认值填充
 *
 * 使用方法：
 * ```typescript
 * const jsonData = app.combatData.dataJson.weapons[0];
 * const config = WeaponConfigAdapter.fromDataJson(jsonData);
 * ```
 */
export class WeaponConfigAdapter {
    /**
     * 从 data.json 配置转换为 WeaponConfig
     * @param jsonData data.json 中的武器配置对象
     * @returns WeaponConfig 实例
     */
    static fromDataJson(jsonData: any): WeaponConfig {
        const config = new WeaponConfig();

        // ==================== 基础属性映射 ====================
        config.weaponId = jsonData.id || 'heroWeapon';
        config.weaponName = jsonData.name || '未命名武器';
        config.weaponType = jsonData.type || 'gun';
        config.icon = jsonData.icon || '无图标';
        config.weaponReplace = jsonData.weaponReplace !== undefined ? jsonData.weaponReplace : false;

        // ==================== 战斗属性映射 ====================
        config.damage = jsonData.damage || 10;
        config.attackSpeed = jsonData.attack_speed || 0.5;
        config.attackRange = jsonData.radius || 20;
        config.critical = jsonData.critical || 0;

        // ==================== 弹药系统映射 ====================
        config.magazine = jsonData.magazine || 30;
        config.reloadTime = jsonData.reloadTime || 2;
        config.bulletType = jsonData.arrowType || 'yellowBullet';
        config.bulletNum = jsonData.num || 1;

        // ==================== 后坐力配置映射 ====================
        config.recoil = jsonData.recoil !== undefined ? jsonData.recoil : false;
        config.recoilVertical = jsonData.recoilVertical || 0;
        config.recoilHorizontal = jsonData.recoilHorizontal || 0;
        config.recoilRecovery = jsonData.recoilRecovery || 0;
        config.recoilAccumulation = jsonData.recoilAccumulation || 1.0;
        config.cameraShake = jsonData.cameraShake || 0;
        config.cameraShakeDuration = jsonData.cameraShakeDuration || 0.03;
        config.cameraShakeRepeat = jsonData.cameraShakeRepeat || 5;

        // ==================== 特殊效果映射 ====================
        config.slowDown = jsonData.slowDown || 0;
        config.slowDownTime = jsonData.slowDownTime || 0;

        // ==================== FOV配置映射 ====================
        config.fovActive = jsonData.fovActive !== undefined ? jsonData.fovActive : false;
        config.fov = jsonData.fov || 40;

        // ==================== 散布配置映射 ====================
        config.spread = jsonData.spread !== undefined ? jsonData.spread : false;
        config.shotgunSpreadAngle = jsonData.shotgunSpreadAngle || 8;
        config.randomSpreadMaxAngle = jsonData.randomSpreadMaxAngle || 2;

        return config;
    }

    /**
     * 将 WeaponConfig 转换为 data.json 格式
     * @param config WeaponConfig 实例
     * @returns data.json 格式的配置对象
     */
    static toDataJson(config: WeaponConfig): any {
        return {
            weaponReplace: config.weaponReplace,
            id: config.weaponId,
            name: config.weaponName,
            type: config.weaponType,
            icon: config.icon,
            damage: config.damage,
            attack_speed: config.attackSpeed,
            radius: config.attackRange,
            critical: config.critical,
            reloadTime: config.reloadTime,
            fovActive: config.fovActive,
            fov: config.fov,
            magazine: config.magazine,
            num: config.bulletNum,
            arrowType: config.bulletType,
            recoil: config.recoil,
            cameraShake: config.cameraShake,
            recoilVertical: config.recoilVertical,
            recoilHorizontal: config.recoilHorizontal,
            recoilRecovery: config.recoilRecovery,
            recoilAccumulation: config.recoilAccumulation,
            slowDown: config.slowDown,
            slowDownTime: config.slowDownTime,
            spread: config.spread,
            shotgunSpreadAngle: config.shotgunSpreadAngle,
            randomSpreadMaxAngle: config.randomSpreadMaxAngle
        };
    }

    /**
     * 验证配置完整性
     * @param config WeaponConfig 实例
     * @returns 验证结果 {valid: boolean, errors: string[]}
     */
    static validate(config: WeaponConfig): {valid: boolean, errors: string[]} {
        const errors: string[] = [];

        // 基础属性验证
        if (!config.weaponId || config.weaponId.trim() === '') {
            errors.push('武器ID不能为空');
        }

        if (config.damage <= 0) {
            errors.push('伤害值必须大于0');
        }

        if (config.attackSpeed <= 0) {
            errors.push('攻击间隔必须大于0');
        }

        if (config.attackRange <= 0) {
            errors.push('攻击范围必须大于0');
        }

        // 弹药系统验证
        if (config.magazine <= 0) {
            errors.push('弹匣容量必须大于0');
        }

        if (config.reloadTime < 0) {
            errors.push('装弹时间不能为负数');
        }

        if (config.bulletNum <= 0) {
            errors.push('子弹数量必须大于0');
        }

        return {
            valid: errors.length === 0,
            errors: errors
        };
    }
}
