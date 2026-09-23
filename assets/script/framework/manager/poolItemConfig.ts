import { _decorator, CCInteger, Prefab } from 'cc';

const { ccclass, property } = _decorator;

/** 对象池容量策略 */
export enum PoolCapacityPolicy {
    /** 仅限制空闲缓存数量，活跃实例由业务系统控制 */
    CACHE_ONLY,
    /** 达到总实例上限后复用最早的活跃节点 */
    REUSE_OLDEST,
    /** 达到总实例上限后交由业务处理器安全回收 */
    BUSINESS_RECYCLE,
}

/**
 * PoolItemConfig - 对象池配置项（可序列化）
 *
 * 用途：
 * - 在编辑器中可视化配置单个对象池条目的参数
 * - 支持拖拽预制体、自定义 key、预加载数量、最大数量
 *
 * 使用方法：
 * - 在 ObjectPoolManager 组件中添加此配置项数组
 * - 在编辑器中拖拽预制体并配置参数
 *
 * 预设配置参考（根据之前硬编码整理）：
 * ┌─────────────────────┬──────────────────────────────────────────┬──────┬──────┐
 * │ key                 │ 说明                                     │ warm │ max  │
 * ├─────────────────────┼──────────────────────────────────────────┼──────┼──────┤
 * │ VFX_Character_bullet│ 子弹受击表现                             │  20  │  40  │
 * │ VFX_Arrow_big       │ 引导系统大箭头                           │   2  │   5  │
 * └─────────────────────┴──────────────────────────────────────────┴──────┴──────┘
 */
@ccclass('PoolItemConfig')
export class PoolItemConfig {
    /** 容量处理策略，默认只限制空闲缓存数量 */
    public capacityPolicy: PoolCapacityPolicy = PoolCapacityPolicy.CACHE_ONLY;

    @property({
        displayName: "中文备注",
        tooltip: "配置项的中文说明（仅用于编辑器标识，不影响运行）"
    })
    public description: string = "";

    @property({
        displayName: "对象池 Key",
        tooltip: "对象池唯一标识（用于代码中 spawn/recycle 时引用，如：'yellowBullet'、'VFX_Character_gun'）"
    })
    public key: string = "";

    @property({
        type: Prefab,
        displayName: "预制体",
        tooltip: "对象预制体（直接从资源面板拖拽）"
    })
    public prefab: Prefab = null;

    @property({
        type: CCInteger,
        displayName: "预加载数量",
        tooltip: "启动时预先创建并放入对象池的实例数量（建议：子弹类 20-60，轻量表现类 2-20，UI类 10-25）",
        min: 0
    })
    public warmCount: number = 20;

    @property({
        type: CCInteger,
        displayName: "最大缓存数量",
        tooltip: "空闲对象最大缓存数量；特殊容量策略下同时作为总实例上限",
        min: 1
    })
    public maxCount: number = 50;

    @property({
        displayName: "脚本类名",
        tooltip: "预热或实例化时自动挂载到根节点的脚本类名，例如：HpBar。留空表示不自动挂脚本。"
    })
    public scriptName: string = "";
}
