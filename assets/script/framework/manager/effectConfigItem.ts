import { _decorator, CCInteger, Prefab } from 'cc';

const { ccclass, property } = _decorator;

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
 * │ JDAM                │ 曲射炮弹                                 │  20  │  50  │
 * │ hitJDAM             │ 曲射炮弹爆炸表现                         │  20  │  40  │
 * │ gold                │ 金币                                     │  20  │ 300  │
 * │ yellowBullet        │ 黄色子弹                                 │  60  │ 250  │
 * │ VFX_Character_gun   │ 枪口火焰表现                             │  60  │ 250  │
 * │ VFX_Prop_upgrade    │ 升级表现                                 │   2  │   5  │
 * │ hp_ui               │ 跟随血条 UI                              │  15  │ 200  │
 * │ VFX_Arrow           │ 引导系统小箭头                           │  25  │  64  │
 * │ VFX_Arrow_big       │ 引导系统大箭头                           │   2  │   5  │
 * └─────────────────────┴──────────────────────────────────────────┴──────┴──────┘
 */
// 兼容说明：ccclass 名称保留旧值，避免历史序列化数据失效。
@ccclass('EffectConfigItem')
export class PoolItemConfig {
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
        displayName: "最大容量",
        tooltip: "对象池最大容量（超出时不再回收，直接销毁；建议：子弹类 50-250，轻量表现类 5-40，UI类 50-200）",
        min: 1
    })
    public maxCount: number = 50;

    @property({
        displayName: "数据接收方法",
        tooltip: "spawnAndInit 传参时调用的方法名，默认 initUI。"
    })
    public initMethod: string = "initUI";

    @property({
        displayName: "回收前方法",
        tooltip: "recycle 回收前调用的方法名。留空表示不调用。"
    })
    public recycleMethod: string = "";
}

// 兼容旧导入名：import { EffectConfigItem } from './effectConfigItem'
export { PoolItemConfig as EffectConfigItem };
