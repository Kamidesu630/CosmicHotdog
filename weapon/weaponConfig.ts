import { _decorator, CCString, CCFloat, CCInteger, CCBoolean } from 'cc';
const { ccclass, property } = _decorator;

/**
 * WeaponConfig - 武器配置类
 *
 * 用途：
 * - 集中管理武器的所有配置参数
 * - 支持在编辑器中可视化配置
 * - 避免代码硬编码，方便调整和扩展
 * - 参考 BulletConfig 的设计模式
 *
 * 使用方法：
 * - 在武器预制体上添加此组件
 * - 在编辑器中配置各项参数
 * - 通过 WeaponScript 访问配置
 */
@ccclass('WeaponConfig')
export class WeaponConfig {
    // ==================== 基础属性 ====================

    /**
     * 武器ID（用于识别和加载）
     * 例如：'heroWeapon', 'Rifle', 'Shotgun'
     */
    @property({
        displayName: "武器ID，用于识别和加载"
    })
    weaponId: string = 'heroWeapon';

    /**
     * 武器名称（显示用）
     */
    @property({
        displayName: "武器名称，用于UI显示"
    })
    weaponName: string = '步枪';

    /**
     * 武器类型
     * 'gun' - 步枪
     * 'shotgun' - 霰弹枪
     * 'bow' - 弓箭
     * 'flamethrower' - 喷火器
     */
    @property({
        displayName: "武器类型（gun/shotgun/bow/flamethrower）"
    })
    weaponType: string = 'gun';

    /**
     * 武器图标路径
     */
    @property({
        displayName: "武器图标路径"
    })
    icon: string = '无图标';

    /**
     * 是否替换武器模型
     */
    @property({
        displayName: "是否替换武器模型（true时从预制体加载模型）"
    })
    weaponReplace: boolean = false;

    // ==================== 战斗属性 ====================

    /**
     * 基础伤害值
     */
    @property({
        displayName: "基础伤害值"
    })
    damage: number = 10;

    /**
     * 攻击间隔（秒）
     * 值越小，射速越快
     */
    @property({
        displayName: "攻击间隔（秒），值越小射速越快"
    })
    attackSpeed: number = 0.5;

    /**
     * 攻击范围（米）
     */
    @property({
        displayName: "攻击范围（米）"
    })
    attackRange: number = 20;

    /**
     * 暴击加成（百分比）
     * 例如：50 表示暴击时伤害提升50%
     */
    @property({
        displayName: "暴击加成（%），例如50表示暴击时伤害提升50%"
    })
    critical: number = 0;

    // ==================== 弹药系统 ====================

    /**
     * 弹匣容量
     * 999 表示无限弹药
     */
    @property({
        displayName: "弹匣容量，999表示无限弹药",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower'; }
    })
    magazine: number = 30;

    /**
     * 装弹时间（秒）
     */
    @property({
        displayName: "装弹时间（秒）",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower'; }
    })
    reloadTime: number = 2;

    /**
     * 子弹类型
     * 例如：'yellowBullet', 'blueBullet', 'redBullet'
     */
    @property({
        displayName: "子弹类型（yellowBullet/blueBullet/redBullet）",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower'; }
    })
    bulletType: string = 'yellowBullet';

    /**
     * 单次发射子弹数量
     * 1 - 单发
     * >1 - 霰弹枪模式
     */
    @property({
        displayName: "单次发射子弹数量，1为单发，>1为霰弹枪模式",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower'; }
    })
    bulletNum: number = 1;

    // ==================== 后坐力配置 ====================

    /**
     * 是否启用后坐力
     */
    @property({
        displayName: "是否启用第一人称枪械后坐力系统",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower'; }
    })
    recoil: boolean = false;

    /**
     * 垂直后坐力强度
     */
    @property({
        displayName: "垂直后坐力强度",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower' && this.recoil; }
    })
    recoilVertical: number = 0.3;

    /**
     * 水平后坐力强度
     */
    @property({
        displayName: "水平后坐力强度",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower' && this.recoil; }
    })
    recoilHorizontal: number = 0.3;

    /**
     * 后坐力恢复速度
     */
    @property({
        displayName: "后坐力恢复速度",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower' && this.recoil; }
    })
    recoilRecovery: number = 0.2;

    /**
     * 后坐力累积系数（连续射击时）
     */
    @property({
        displayName: "后坐力累积系数，连续射击时后坐力递增",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower' && this.recoil; }
    })
    recoilAccumulation: number = 1.1;

    /**
     * 相机抖动强度
     */
    @property({
        displayName: "相机抖动强度",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower' && this.recoil; }
    })
    cameraShake: number = 0.01;

    /**
     * 相机抖动持续时间（秒）
     */
    @property({
        displayName: "相机抖动持续时间（秒）",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower' && this.recoil; }
    })
    cameraShakeDuration: number = 0.03;

    /**
     * 相机抖动重复次数
     */
    @property({
        displayName: "相机抖动重复次数",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower' && this.recoil; }
    })
    cameraShakeRepeat: number = 5;

    // ==================== 特殊效果 ====================

    /**
     * 减速比例（0~1）
     * 0 - 无减速
     * 0.5 - 减速50%
     * 1 - 完全静止
     */
    @property({
        displayName: "减速比例（0~1），0表示无减速，1表示减速100%"
    })
    slowDown: number = 0;

    /**
     * 减速持续时间（秒）
     */
    @property({
        displayName: "减速持续时间（秒）"
    })
    slowDownTime: number = 0;

    // ==================== FOV配置 ====================

    /**
     * 是否启用FOV变化
     */
    @property({
        displayName: "是否启用FOV变化（瞄准时缩放视野）"
    })
    fovActive: boolean = false;

    /**
     * 目标FOV值
     */
    @property({
        displayName: "目标FOV值（视野角度）"
    })
    fov: number = 40;

    // ==================== 散布配置 ====================
    @property({
        displayName: "是否启用第三人称散布系统",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower'; }
    })
    spread: boolean = false;

    /**
     * 霰弹枪散布角度（度）
     * 用于多发子弹的角度均分
     * 例如：8 表示每发子弹间隔8度
     */
    @property({
        displayName: "霰弹枪散布角度（度），每发子弹间隔角度",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower' && this.spread && this.bulletNum > 1; }
    })
    shotgunSpreadAngle: number = 8;

    /**
     * 随机散布最大角度（度）
     * 用于单发子弹的随机散布
     * 例如：2 表示 [-2, +2] 度的随机抖动
     */
    @property({
        displayName: "随机散布最大角度（度），单发子弹随机抖动范围",
        visible: function(this: WeaponConfig) { return this.weaponType !== 'flamethrower' && this.spread; }
    })
    randomSpreadMaxAngle: number = 2;

    // ==================== 喷火器专属配置 ====================

    /**
     * 火焰锥形角度（单侧，度）
     * 例如：15 表示 ±15° 的锥形范围（总共30°）
     */
    @property({
        displayName: "火焰锥形角度（单侧，度），例如15表示±15°",
        visible: function(this: WeaponConfig) { return this.weaponType === 'flamethrower'; }
    })
    flameConeAngle: number = 15;

    /**
     * 火焰射程（米）
     */
    @property({
        displayName: "火焰射程（米）",
        visible: function(this: WeaponConfig) { return this.weaponType === 'flamethrower'; }
    })
    flameRange: number = 15;

    /**
     * 火焰伤害间隔（秒）
     * 例如：0.1 表示每0.1秒造成一次伤害
     */
    @property({
        displayName: "火焰伤害间隔（秒），例如0.1表示每0.1秒造成一次伤害",
        visible: function(this: WeaponConfig) { return this.weaponType === 'flamethrower'; }
    })
    flameDamageInterval: number = 0.1;

    /**
     * 每次火焰伤害值
     */
    @property({
        displayName: "每次火焰伤害值",
        visible: function(this: WeaponConfig) { return this.weaponType === 'flamethrower'; }
    })
    flameDamagePerTick: number = 5;

    /**
     * 近距离伤害范围（米）
     * 以枪口为中心的球形范围，在此范围内的敌人也会受到伤害
     */
    @property({
        displayName: "近距离伤害范围（米），以枪口为中心的球形范围",
        visible: function(this: WeaponConfig) { return this.weaponType === 'flamethrower'; }
    })
    flameCloseRange: number = 1.5;

    // ==================== 工具方法 ====================

    /**
     * 是否为无限弹药模式
     */
    isInfiniteAmmo(): boolean {
        return this.magazine === 999;
    }

    /**
     * 是否为霰弹枪模式
     */
    isShotgunMode(): boolean {
        return this.bulletNum > 1;
    }

    /**
     * 是否为喷火器模式
     */
    isFlamethrowerMode(): boolean {
        return this.weaponType === 'flamethrower';
    }

    /**
     * 获取实际的攻击间隔（毫秒）
     */
    getAttackIntervalMs(): number {
        return this.attackSpeed * 1000;
    }
}
