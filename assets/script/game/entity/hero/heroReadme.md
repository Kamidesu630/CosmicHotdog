# Hero 玩家系统文档

## 一、系统概述

Hero 玩家系统是一个基于 **Cocos Creator** 的射击游戏玩家控制系统，采用 **组件化 + 事件驱动** 的架构设计。

### 架构图

```
┌─────────────────────────────────────────────────────────────┐
│                    HeroController (总控)                     │
│                      主状态机管理                            │
├─────────────────────────────────────────────────────────────┤
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐    │
│  │HeroMove  │  │HeroBattle│  │HeroStats │  │HeroWeapon│    │
│  │ 移动控制 │  │ 战斗逻辑 │  │ 数值管理 │  │ 武器管理 │    │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘    │
│                      ┌──────────┐                           │
│                      │HeroAnim  │                           │
│                      │ 动画控制 │                           │
│                      └──────────┘                           │
└─────────────────────────────────────────────────────────────┘
```

---

## 二、文件结构

```
assets/script/game/hero/
├── heroController.ts   # 总控制器 - 状态机管理
├── heroMove.ts         # 移动控制
├── heroBattle.ts       # 战斗逻辑
├── heroStats.ts        # 数值管理
├── heroWeapon.ts       # 武器管理
├── heroAnimation.ts    # 动画控制
├── heroEvent.ts        # 事件类型定义
└── heroReadme.md       # 本文档
```

---

## 三、组件详解

### 3.1 HeroController - 总控制器

**文件**: `heroController.ts`

**职责**: 英雄状态机管理 + 组件装配中枢

#### 状态枚举

```typescript
export enum HeroStatus {
    STAND = 0,      // 站立
    RUN = 1,        // 跑动
    ATTACK = 2,     // 攻击
    RUN_ATTACK = 3  // 跑步攻击
}
```

#### 状态机流转

```
     ┌─────────┐  HERO_RUN   ┌─────────┐
     │  STAND  │ ──────────> │   RUN   │
     └────┬────┘             └────┬────┘
          │                       │
    HERO_ATTACK              HERO_RUN_ATTACK
          │                       │
          v                       v
     ┌─────────┐             ┌─────────────┐
     │ ATTACK  │             │ RUN_ATTACK  │
     └─────────┘             └─────────────┘
```

#### Inspector 配置

| 属性 | 类型 | 说明 |
|------|------|------|
| heroAnimation | Node | 角色动画子节点 |

#### 关键方法

| 方法 | 说明 |
|------|------|
| `initUI()` | 初始化入口 |
| `initScript()` | 初始化所有子组件并注入依赖 |
| `setStatus(val)` | 状态切换 + 动画播放 |

#### 使用示例

```typescript
// 获取控制器
const heroController = heroNode.getComponent(HeroController);

// 手动设置状态
heroController.setStatus(HeroStatus.ATTACK);
```

---

### 3.2 HeroMove - 移动控制

**文件**: `heroMove.ts`

**职责**: 摇杆输入处理 + 物理移动 + 碰撞检测

#### Inspector 配置

| 属性 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| enableGeometricCollision | boolean | true | 启用几何碰撞检测 |
| characterRadius | number | 0.8 | 角色碰撞半径（米） |
| rotationSpeed | number | 10 | 旋转平滑速度 |

#### 核心特性

- **动态速度**: 根据摇杆力度 0~1 映射速度
- **几何碰撞**: Circle vs OBB 贴墙滑行
- **NavMesh修正**: 可选的导航网格吸附
- **区域禁行**: 检测禁止通行区域
- **平滑旋转**: Slerp 插值朝向

#### 速度计算公式

```typescript
const baseSpeed = 2;  // 最低移动速率
const maxSpeed = heroStatsScript.moveSpeed;
const dynamicSpeed = (baseSpeed + (maxSpeed - baseSpeed) * inputStrength) * pauseMultiplier;
```

#### 数据来源

```typescript
// 摇杆输入数据
app.commonModel.joystickData.joystickRawDir  // Vec3, 方向×力度
app.commonModel.joystickData.joystickAngle   // number, 角度
```

---

### 3.3 HeroBattle - 战斗逻辑

**文件**: `heroBattle.ts`

**职责**: 自动索敌 + 射击控制 + 目标锁定

#### Inspector 配置

| 属性 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| rotationSpeed | number | 10 | 战斗状态下朝向目标的旋转平滑速度 |

#### 索敌流程

```
每帧 update()
    │
    ├─ 无目标 → autoFindTarget()
    │           ├─ 四叉树查询（优先）
    │           └─ 遍历 enemyMap（降级）
    │
    └─ 有目标 → checkTargetUnlock() 检测脱锁
              → updatePlayerFaceTarget() 平滑朝向
              → battleStatusShoot() 射击判定
```

#### 关键方法

| 方法 | 说明 |
|------|------|
| `autoFindTarget()` | 自动索敌 |
| `checkTargetUnlock()` | 检测目标是否脱锁 |
| `updatePlayerFaceTarget(dt)` | 平滑朝向目标 |
| `battleStatusShoot(dt)` | 战斗状态射击 |
| `clearTarget()` | 清空目标 |

#### 喷火器特殊处理

- 延迟关闭机制（0.3秒）
- 防止频繁开关特效

---

### 3.4 HeroStats - 数值管理

**文件**: `heroStats.ts`

**职责**: 生命值 + 移动速度 + 受击反馈

#### Inspector 配置

| 属性 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| moveSpeed | number | 1 | 玩家移动速度 |
| maxHealth | number | 1 | 最大生命值 |
| hpUiOffset | Vec3 | (0,80,0) | 玩家血条偏移 |

#### 关键方法

| 方法 | 说明 |
|------|------|
| `takeDamage(damage)` | 受到伤害 |
| `heal(amount)` | 回复生命值 |
| `resetStats()` | 重置英雄状态 |
| `hitFlashRed()` | 播放受击闪红动画 |

#### 使用示例

```typescript
// 造成伤害
app.notification.emit(HeroEventType.HERO_TAKES_DAMAGE, 10);

// 回复生命
app.notification.emit(HeroEventType.HERO_HEAL, 20);
```

---

### 3.5 HeroWeapon - 武器管理

**文件**: `heroWeapon.ts`

**职责**: 武器切换 + 射击调用 + 攻击范围

#### Inspector 配置

| 属性 | 类型 | 说明 |
|------|------|------|
| weaponNode | Node | 武器父节点，包含所有武器子节点 |
| weaponId | string | 初始武器ID，对应武器节点名称 |

#### 架构说明

- 所有武器预挂载在 `weaponNode` 下
- 每个武器节点挂载 `WeaponScript` + `WeaponConfig`
- 通过激活/隐藏节点切换武器（无需动态加载）

#### 关键方法

| 方法 | 说明 |
|------|------|
| `switchWeapon(weaponId)` | 切换武器 |
| `stopShooting()` | 停止射击（喷火器专用） |
| `shootAtDirection(direction)` | 按指定方向射击 |
| `getAttackRange()` | 获取当前武器攻击范围 |
| `getCurrentWeaponConfig()` | 获取当前武器配置 |
| `getCurrentWeaponScript()` | 获取当前武器脚本 |

#### 使用示例

```typescript
// 切换武器
app.notification.emit(HeroEventType.HERO_CHANGE_WEAPON, "weapon_rifle");

// 获取武器配置
const config = heroWeaponScript.getCurrentWeaponConfig();
console.log(config.attackRange, config.attackSpeed);
```

---

### 3.6 HeroAnimation - 动画控制

**文件**: `heroAnimation.ts`

**职责**: 骨骼动画播放 + 特效管理

#### Inspector 配置

| 属性 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| ANIM_IDLE | string | 'Idle' | 待机动画名称 |
| ANIM_RUN | string | 'Run' | 跑动动画名称 |
| ANIM_SHOOT | string | 'Shoot' | 射击动画名称 |
| ANIM_RUN_SHOOT | string | 'RunShoot' | 跑步射击动画名称 |
| ANIM_SHOOT_IDLE | string | 'ShootIdel' | 站立持枪待机动画名称 |
| ANIM_ROLL_FORWARD | string | 'RollForward' | 翻滚动画名称 |
| useSingleShotAnimation | boolean | true | 使用单次射击动画模式 |

#### 动画模式说明

| 模式 | useSingleShotAnimation | 适用场景 |
|------|------------------------|----------|
| 单次射击 | true | 低射速武器，每次射击播放一次动画 |
| 循环射击 | false | 高射速武器，循环播放射击动画 |

#### 关键方法

| 方法 | 说明 |
|------|------|
| `playIdleAnimation()` | 播放待机动画 |
| `playRunAnimation()` | 播放跑动动画 |
| `playAttackAnimation()` | 播放站立攻击动画 |
| `playRunShootAnimation()` | 播放跑步射击动画 |
| `playStandShootAnimation()` | 播放站立持枪待机动画 |
| `playSingleShotAnimation()` | 播放单次站立射击动画 |
| `playUpgradeEffect()` | 播放升级特效 |
| `pauseAnimation()` | 暂停动画 |
| `resumeAnimation()` | 恢复动画 |

---

## 四、事件系统

**文件**: `heroEvent.ts`

### 核心事件列表

| 事件 | 说明 | 参数 |
|------|------|------|
| `HERO_RUN` | 开始移动 | 无 |
| `HERO_STAND` | 停止移动 | 无 |
| `HERO_ATTACK` | 站立攻击 | 无 |
| `HERO_RUN_ATTACK` | 移动攻击 | 无 |
| `HERO_ENTER_BATTLE` | 进入战斗 | 无 |
| `HERO_EXIT_BATTLE` | 退出战斗 | 无 |
| `HERO_SHOOT_START` | 开始射击 | targetDamagePos: Node |
| `HERO_TAKES_DAMAGE` | 受到伤害 | damage: number |
| `HERO_HEAL` | 恢复生命 | amount: number |
| `HERO_CHANGE_WEAPON` | 切换武器 | weaponId: string |
| `HERO_HP_UPDATE` | 血量更新 | currentHp, maxHp |
| `HERO_HOLD_GUN` | 持枪动作 | 无 |

### 事件使用示例

```typescript
import { HeroEventType } from './heroEvent';
import app from '../../app';

// 发送事件
app.notification.emit(HeroEventType.HERO_TAKES_DAMAGE, 10);

// 监听事件
app.notification.on(HeroEventType.HERO_HP_UPDATE, (current, max) => {
    console.log(`血量: ${current}/${max}`);
}, this);

// 移除监听
app.notification.off(HeroEventType.HERO_HP_UPDATE, callback, this);
```

---

## 五、数据流向

```
┌──────────────┐
│   Joystick   │ ─── joystickRawDir ───┐
└──────────────┘                       │
                                       v
┌──────────────┐    ┌──────────────────────────────┐
│ app.combatData│<──│         HeroMove             │
│   .heroData   │   │  (读取输入 → 计算移动)        │
└──────────────┘    └──────────────────────────────┘
                                       │
                                       │ emit(HERO_RUN/STAND)
                                       v
┌──────────────────────────────────────────────────┐
│              HeroController                       │
│         (状态机切换 → 调用动画)                   │
└──────────────────────────────────────────────────┘
                                       │
                                       v
┌──────────────────────────────────────────────────┐
│              HeroAnimation                        │
│           (播放对应动画)                          │
└──────────────────────────────────────────────────┘
```

---

## 六、使用指南

### 6.1 场景配置

1. 创建英雄根节点
2. 挂载 `HeroController` 组件
3. 挂载 `HeroStats` 组件
4. 挂载 `HeroWeapon` 组件
5. 创建动画子节点，挂载 `HeroAnimation` 组件
6. 在 Inspector 中配置各组件属性

### 6.2 节点结构示例

```
Hero (根节点)
├── HeroController
├── HeroStats
├── HeroWeapon
├── HeroMove (运行时添加)
├── HeroBattle (运行时添加)
│
├── Model (动画子节点)
│   └── HeroAnimation
│
├── WeaponNode (武器父节点)
│   ├── weapon_pistol
│   ├── weapon_rifle
│   └── weapon_shotgun
│
└── UI
    ├── damagePos
    └── effectPos
```

### 6.3 初始化流程

```
AppBoot.initScript()
    │
    └── HeroController.initUI()
            │
            ├── addListener() - 注册事件监听
            │
            └── initScript() - 初始化子组件
                    │
                    ├── HeroStats.initUI()
                    ├── HeroAnimation.initUI()
                    ├── HeroMove.initUI()
                    ├── HeroWeapon.initUI()
                    └── HeroBattle.initUI()
```

---

## 七、扩展指南

### 7.1 添加新状态

1. 在 `HeroStatus` 枚举中添加新状态
2. 在 `HeroController.setStatus()` 中添加对应动画处理
3. 在 `HeroAnimation` 中添加对应动画播放方法
4. 在 `HeroEventType` 中添加对应事件（如需要）

### 7.2 添加新武器

1. 在 `weaponNode` 下创建新武器节点
2. 挂载 `WeaponScript` 和 `WeaponConfig` 组件
3. 配置武器参数
4. 通过 `HERO_CHANGE_WEAPON` 事件切换

### 7.3 添加新事件

1. 在 `heroEvent.ts` 中添加新事件类型
2. 在相应组件中发送/监听事件
3. 记得在 `onDestroy` 中移除监听

---

## 八、注意事项

1. **依赖注入**: HeroController 会自动将 HeroStats 注入到其他组件
2. **事件清理**: 组件销毁时务必移除事件监听
3. **状态防抖**: 状态切换有 0.1 秒延迟，避免频繁切换
4. **四叉树优化**: 索敌优先使用四叉树查询，提升性能
5. **喷火器特殊处理**: 喷火器有 0.3 秒延迟关闭机制
