import { _decorator, CCString, Enum } from 'cc';
const { ccclass, property } = _decorator;

/**
 * HitDetectionMode - 子弹命中计算模式
 *
 * 用途：
 * - Raycast: 射线检测模式，使用物理射线检测碰撞体
 * - Distance: 距离检测模式，检测与目标 damagePos 节点的距离
 */
export enum HitDetectionMode {
    /** 射线检测模式：使用物理射线检测碰撞体（精确但开销较大） */
    Raycast = 0,
    /** 距离检测模式：检测与目标 damagePos 的距离（简单高效） */
    Distance = 1
}

/**
 * BulletHitEffects - 子弹命中特效配置
 *
 * 用途：
 * - 定义子弹命中不同目标时播放的特效列表
 * - 支持多个特效叠加播放
 */
@ccclass('BulletHitEffects')
export class BulletHitEffects {
    /** 命中敌人目标时的特效列表 */
    @property([CCString])
    onTarget: string[] = ['VFX_Character_bullet', 'VFX_Character_bullet_3'];

    /** 命中场景障碍物时的特效列表 */
    @property([CCString])
    onObstacle: string[] = ['VFX_Character_bullet_2'];

    /** 命中奖励目标时的特效列表 */
    @property([CCString])
    onReward: string[] = ['VFX_Character_bullet'];
}

/**
 * BulletSoundEffects - 子弹音效配置
 *
 * 用途：
 * - 定义子弹命中不同目标时播放的音效
 */
@ccclass('BulletSoundEffects')
export class BulletSoundEffects {
    /** 命中目标时的音效名称（可选）*/
    @property({
        displayName: "命中目标时的音效名称（可选）"
    })
    onHitTarget: string = '';

    /** 命中障碍物时的音效名称（可选）*/
    @property({
        displayName: "命中障碍物时的音效名称（可选）"
    })
    onHitObstacle: string = 'bulletHitObstacle';
}

/**
 * BulletConfig - 子弹配置类
 *
 * 用途：
 * - 集中管理子弹的所有配置参数
 * - 支持在编辑器中可视化配置
 * - 避免代码硬编码，方便调整和扩展
 *
 * 使用方法：
 * - 在 BulletScript 组件上配置不同的参数
 * - 或者通过代码动态设置（如武器系统创建子弹时）
 */
@ccclass('BulletConfig')
export class BulletConfig {
    /**
     * 预制体名称（用于对象池回收）
     * 例如：'bullet_blue', 'bullet_yellow', 'bullet_red'
     */
    @property({
        displayName: "预制体名称，用于对象池回收"
    })
    prefabName: string = 'bullet_blue';

    /**
     * 子弹拥有者
     * 'hero' - 玩家/防御塔子弹
     * 'enemy' - 敌人子弹
     * 说明：由发射者设置，不再通过颜色判断
     */
    @property({
        displayName: "子弹拥有者（hero/enemy），由发射者设置"
    })
    owner: string = 'hero';

    /**
     * 飞行速度（米/秒）
     * - 默认：500（普通子弹）
     * - 防御塔：250（较慢，便于观察轨迹）
     */
    @property({
        displayName: "子弹飞行速度（米/秒）"
    })
    speed: number = 500;

    /**
     * 命中特效配置
     */
    @property({
        type: BulletHitEffects,
        displayName: "子弹命中不同目标时播放的特效配置"
    })
    hitEffects: BulletHitEffects = new BulletHitEffects();

    /**
     * 音效配置
     */
    @property({
        type: BulletSoundEffects,
        displayName: "子弹音效配置"
    })
    sounds: BulletSoundEffects = new BulletSoundEffects();

    /**
     * 拖尾特效名称（可选）
     * 例如："tuowei" 动画节点
     */
    @property({
        displayName: "拖尾特效节点名称（可选）"
    })
    trailEffectNode: string = 'tuowei2';

    /**
     * 是否启用拖尾特效
     */
    @property({
        displayName: "是否启用拖尾特效"
    })
    enableTrail: boolean = true;

    /**
     * 是否播放子弹动画（蓝色子弹专用）
     */
    @property({
        displayName: "是否播放子弹自身动画"
    })
    enableAnimation: boolean = false;

    /**
     * 暴击特效名称（预留）
     * 未来可扩展暴击时播放的额外特效
     */
    @property({
        displayName: "暴击特效名称（预留）"
    })
    criticalEffect: string = '';

    /**
     * 自定义命中判定半径（米）
     * - null：使用默认值 0.4
     * - 防御塔子弹可以设置为 2.5（更大的判定范围）
     */
    @property({
        displayName: "自定义命中判定半径（米），为0时使用默认值0.4"
    })
    customHitRadius: number = 0;

    /**
     * 最小Y坐标限制（米）
     * - null：无限制
     * - 防御塔俯射子弹可以设置，防止穿地
     */
    @property({
        displayName: "最小Y坐标限制（米），为0时无限制"
    })
    minY: number = 0;

    /**
     * 特殊子弹
     */
    @property({
        displayName: "特殊子弹"
    })
    special: boolean = false;

    /**
     * 减速比例（0~1）
     * - 0：无减速
     * - 0.5：减速50%
     * - 1：完全静止（减速100%）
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

    /**
     * AOE 范围伤害半径（米）
     * - 0：无 AOE，单体伤害
     * - >0：到达目标后对范围内所有敌人造成伤害
     * - 主要用于曲射炮弹的爆炸伤害
     */
    @property({
        displayName: "AOE 范围伤害半径（米），0表示无 AOE"
    })
    aoeDamageRadius: number = 0;

    /**
     * AOE 命中特效名称
     * - 用于播放范围伤害的爆炸特效
     * - 例如："hitJDAM"（爆炸特效）
     */
    @property({
        displayName: "AOE 命中特效名称（可选）"
    })
    aoeHitEffectName: string = '';

    /**
     * 命中检测模式
     * - Raycast: 射线检测模式，精确检测物理碰撞体（适合需要区分头部/身体命中的场景）
     * - Distance: 距离检测模式，检测与 damagePos 的距离（高效，适合大量怪物场景）
     */
    @property({
        type: Enum(HitDetectionMode),
        displayName: "命中检测模式"
    })
    hitDetectionMode: HitDetectionMode = HitDetectionMode.Raycast;

    /**
     * 距离检测模式的命中距离阈值（米）
     * - 仅在 hitDetectionMode = Distance 时生效
     * - 当子弹与目标 damagePos 的距离 <= 此值时判定为命中
     * - 默认值：1.0 米
     */
    @property({
        displayName: "距离命中阈值（米）",
        tooltip: "仅在距离检测模式下生效，子弹与目标距离小于等于此值时判定命中",
        min: 0.1,
        max: 10,
        step: 0.1
    })
    distanceHitThreshold: number = 1.0;

    /**
     * 获取实际的命中半径
     */
    getHitRadius(): number {
        return this.customHitRadius > 0 ? this.customHitRadius : 0.4;
    }

    /**
     * 获取实际的最小Y坐标
     */
    getMinY(): number | null {
        return this.minY > 0 ? this.minY : null;
    }

    /**
     * 静态工厂方法：创建预设配置
     * 便于快速创建常用子弹类型的配置
     */
    static createPreset(type: 'blue' | 'yellow' | 'red' | 'tower'): BulletConfig {
        const config = new BulletConfig();

        switch (type) {
            case 'blue':
                // 玩家蓝色子弹配置
                config.prefabName = 'bullet_blue';
                config.owner = 'hero';
                config.speed = 500;
                config.hitEffects.onTarget = ['VFX_Character_bullet', 'VFX_Character_bullet_3'];
                config.hitEffects.onObstacle = ['VFX_Character_bullet_2'];
                config.hitEffects.onReward = ['VFX_Character_bullet'];
                config.sounds.onHitObstacle = 'bulletHitObstacle';
                config.enableTrail = true;
                config.enableAnimation = true;  // 蓝色子弹播放动画
                break;

            case 'yellow':
                // 玩家黄色子弹配置
                config.prefabName = 'bullet_yellow';
                config.owner = 'hero';
                config.speed = 500;
                config.hitEffects.onTarget = ['VFX_Character_bullet', 'VFX_Character_bullet_3'];
                config.hitEffects.onObstacle = ['VFX_Character_bullet_2'];
                config.hitEffects.onReward = ['VFX_Character_bullet'];
                config.sounds.onHitObstacle = 'bulletHitObstacle';
                config.enableTrail = true;
                config.enableAnimation = false;
                break;

            case 'red':
                // 敌人子弹配置
                config.prefabName = 'bullet_red';
                config.owner = 'enemy';
                config.speed = 500;
                config.hitEffects.onTarget = ['VFX_Character_bullet'];
                config.hitEffects.onObstacle = ['VFX_Character_bullet_2'];
                config.sounds.onHitObstacle = 'bulletHitObstacle';
                config.enableTrail = false;
                config.enableAnimation = false;
                break;

            case 'tower':
                // 防御塔子弹配置
                config.prefabName = 'bullet_yellow';  // 复用黄色子弹池
                config.owner = 'hero';
                config.speed = 250;  // 防御塔子弹速度较慢
                config.hitEffects.onTarget = ['VFX_Character_bullet', 'VFX_Character_bullet_3'];
                config.hitEffects.onObstacle = ['VFX_Character_bullet_2'];
                config.sounds.onHitObstacle = 'bulletHitObstacle';
                config.customHitRadius = 2.5;  // 更大的判定范围
                config.enableTrail = true;
                config.enableAnimation = false;
                break;
        }

        return config;
    }

    /**
     * 兼容旧的 arrowType 字符串
     * 将旧的 'blueBullet', 'yellowBullet', 'redBullet' 映射为新的预制体名
     */
    static getPrefabNameFromLegacyType(arrowType: string): string {
        const LEGACY_MAP: { [key: string]: string } = {
            // 'blueBullet': 'bullet_blue',
            // 'yellowBullet': 'bullet_yellow',
            // 'redBullet': 'bullet_red',
            // 'blue': 'bullet_blue',
            // 'yellow': 'bullet_yellow',
            // 'red': 'bullet_red'
        };
        return LEGACY_MAP[arrowType] || arrowType;
    }
}
