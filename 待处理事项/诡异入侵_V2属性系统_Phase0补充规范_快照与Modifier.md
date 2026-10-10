# 《诡异入侵》V2 属性与技能伤害系统——Phase 0 补充规范

> 适用文档：《诡异入侵》V2 统一属性与技能伤害计算系统——重构实施方案。本文为**补充规范**，与主方案配套执行；先落实本规范，再进入伤害入口替换。日期：2026-10-09。

> 2026-10-10 V2.2实施修订：正式伤害为 `(角色最终攻击×damage/100+特殊转伤)×(1+普通增伤百分比总和/100)`；范围、持续及冷却速度百分比跨层加算，范围60%以上部分按50%收益。角色攻击继续分层。Phase 2 已接入，旧 Phase 0 原型与契约归档到测试 fixture，历史基线不重录；正式代码使用 `SkillDamageSnapshot`，不要求把下列诊断元数据全部加入游戏脚本。
>
> **性质区分**：本文“必须”条款为本次拟定的 V2 目标行为；“兼容”条款指迁移第一阶段应保留的旧行为。文中参数、优先级枚举是设计建议，并非已存在于当前代码。

## 1. 优先级与实施边界

1. 保留原有技能发射、索敌、碰撞、跳伤、持续时间与升级配置；本阶段只建立统一的属性语义、快照协议和 Modifier 决议规则。
2. 三项未定策划口径（连锁闪电衰减、眩晕增伤、金钟罩转盾）首轮必须保留旧行为，并用兼容测试固定；之后逐项由策划决策变更。
3. 技能不允许各自重新汇总角色攻击、暴击或技能增伤；`AttributeCalculator` 生成角色属性，`CastContext` 保存施法属性，`DamageResolver` 只在命中时完成一次伤害结算。
4. 若主方案与本补充规范在快照时机、Modifier 操作顺序上有歧义，以本规范为准；其他事项仍按主方案执行。

## 2. onCast 快照协议

### 2.1 生命周期与时机

- `onCast`：每次**施法周期**创建一个不可变 `CastContext`。生成弹丸、持续区域或多段攻击时共享该次快照；不得在命中时再次读取施法者进攻属性。
- `onHit`：每次有效命中创建独立 `HitContext`；读取目标实时防御状态、执行独立暴击随机判定及伤害结算。
- `onCooldownUpdate`：冷却进度按当前属性动态更新，保持现有“保留已完成进度”的规则，不锁进施法快照。
- `onSpawn`：如技能存在独立的生成时机，默认仍使用所属 `CastContext`；只有明确配置 `snapshotPolicy=onSpawn` 才重新采样，必须写入技能例外清单。
- **无限持续技能**（如持续发射的进化武器）：以每个发射周期/波次作为新快照边界，而不是永久锁定首次激活属性；周期边界须在对应技能适配器中明确标记。

### 2.2 字段锁定表

| 字段 | 时机 | 说明 |
| --- | --- | --- |
| `skillId`、`skillLevel`、`castId`、配置版本 | onCast | 固定本次施法的身份和等级 |
| 当前等级伤害系数 damage、特殊属性转伤 | onCast | damage=100表示100%，禁止另加固定技能伤害或完整攻击池 |
| 角色最终攻击力、暴击率、暴击伤害 | onCast | 暴击数值锁定，随机数每次命中独立抽取 |
| 武器增伤、技能增伤、施法者条件增伤 | onCast | 条件需在施法时确定；目标相关条件除外 |
| 护甲/生命/移速/经验转伤的输入值及转伤结果 | onCast | 转伤只构建一次；经验累计量按施法时读取 |
| 发射数量、波数、范围、弹速、持续时长、跳伤间隔 | onCast | 每个技能只读取并转换一次；负数哨兵值如 -1 保留语义 |
| 目标护甲、减伤、易伤、无敌、护盾、阻挡器 | onHit | 每次命中读取目标实时状态 |
| 目标眩晕、冻结等条件状态 | onHit | 与目标状态相关的特殊增伤在命中时判定 |
| 冷却速度、冷却固定减秒 | onCooldownUpdate | 保持动态冷却规则，不写入伤害快照 |

**明确约束**：技能范围、弹数、持续时间等影响几何和行为的字段也应在施法时锁定；对跨周期持续技能按周期重新快照。已经创建的火圈即使施法者 Buff 到期，仍沿用所属施法快照；每跳的目标护甲与状态实时更新。

### 2.3 推荐数据结构（示意）

```ts
interface CastContext {
  readonly castId: number;
  readonly skillId: number;
  readonly skillLevel: number;
  readonly configVersion: string;
  readonly attackerStatsVersion: number;
  readonly attack: number;
  readonly critRatePct: number;
  readonly critBonusPct: number;
  readonly bonusPercent: number;
  readonly damagePercent: number;
  readonly specialDamage: number;
  readonly projectileCount: number;
  readonly waveCount: number;
  readonly range: number;
  readonly projectileSpeed: number;
  readonly durationSeconds: number;
  readonly tickIntervalSeconds: number;
}

interface HitContext {
  readonly cast: CastContext;
  readonly hitId: number;
  readonly targetId: string;
  readonly targetArmor: number;
  readonly targetDamageTakenMultiplier: number;
  readonly targetStates: ReadonlySet<string>;
}
```

实际项目中可按技能类型将非通用字段放入 `CastContext.payload`，但不得退化成命中时临时读取施法者属性。`CastContext` 不应持有可变的 `HeroStats` 引用作为数值来源。对伤害类型/异常状态的例外必须显式配置和测试。

## 3. Modifier 完整计算语义

### 3.1 必填字段

每个 Modifier 至少记录：`modifierId`、`sourceId`、`attributeKey`、`operation`、`value`、`priority`、`stackGroup`、`stackPolicy`、`maxStacks`、`duration`/到期时间、`scope`（角色/武器/技能/目标）、`condition`、`multiplierGroup`（独立乘算时必填）、`overrideStage`（覆盖时必填）。

### 3.2 统一流水线（严格顺序）

1. **过滤**：根据有效时间、来源、对象、技能标签和条件筛选 Modifier；无效实例不得参与后续计算。
2. **堆叠/互斥决议**：按 `(stackGroup, scope, attributeKey)` 处理刷新、替换、取最大和层数上限；此步骤输出“生效实例集”。
3. **覆盖决议**：按 `overrideStage` 和优先级选择覆盖值，禁止将互斥失败实例继续纳入固定值/百分比池。
4. **基础与固定值**：`X0 = BaseOverride ?? Base`，`X1 = X0 + ΣFlat`。
5. **百分比加算**：`X2 = X1 × (1 + ΣAddPct/100)`。同组同类百分比只加算。
6. **独立乘算**：先按 `multiplierGroup` 汇总同组百分比，再将不同组倍率相乘：`X3 = X2 × ∏(1 + ΣGroupPct/100)`。同组不得逐实例连乘。
7. **结算前覆盖**：`X4 = PreCapOverride ?? X3`。
8. **软阈值与强制边界**：`X5 = Clamp(SoftCap(X4), min, max)`；强制合法值、非负限制、冷却分母保护必须在此执行。
9. **最终覆盖（特权操作）**：`FinalOverride` 仅用于明确授权的控制/脚本效果；覆盖后**再次执行强制安全边界**，并记录来源与原因。一般装备/词条禁止使用。
10. **缓存与版本更新**：写入最终属性快照，更新 `statsVersion`；相同输入应产生相同输出。

默认公式：

```text
Base' = resolveBaseOverride(Base)
X = (Base' + ΣFlat) × (1 + ΣAddPct / 100)
X = X × ∏group(1 + ΣIndependentPct[group] / 100)
X = resolvePreCapOverride(X)
X = HardClamp(SoftCap(X))
X = HardClamp(resolveAuthorizedFinalOverride(X))
```

> **特别注意**：对于暴击率、闪避率等“百分点属性”，必须明确 `Flat` 是百分点，`AddPct` 是对已有数值的相对增幅；例如基础5% + `AddPct=30` 得到6.5%，不是35%。如果希望直接加30个百分点，必须使用 `Flat=30`。这一语义与现有词条保持兼容。

### 3.3 堆叠操作定义

| `stackPolicy` | 行为 | 时间语义 |
| --- | --- | --- |
| `ADD` | 所有不同实例按其 operation 汇总 | 各实例独立到期 |
| `REFRESH` | 同来源同组仅一个有效实例；再次触发更新值/时长 | 从刷新时重新计时 |
| `REPLACE` | 同组保留优先级最高者 | 未选中的实例不参与结算；其存续按配置处理 |
| `MAX` | 同组保留数值效果最大的有效实例 | 其他实例可继续计时，胜出者到期后重新决议 |
| `STACK` | 同组允许最多 `maxStacks` 层 | 必须配置 `independent` 或 `shared` 计时；超过上限时按明确的 `overflowPolicy` 处理 |

`MULTIPLY` 是 **operation**，不是与 `STACK` 平行的堆叠策略。它必须指定 `multiplierGroup`。`OVERRIDE` 也是 operation，必须指定覆盖阶段。这样避免把“如何组合数值”与“实例如何堆叠”混为一谈。

### 3.4 优先级和确定性

- 优先级越高越先胜出；相同优先级先按 `sourceId`，再按 `modifierId` 的稳定字典序决议，**不得依赖加入列表的先后顺序**。
- `MAX` 对负值和减益要根据“最终效果大小”比较，不能简单 `Math.max(rawValue)`；必要时配置比较方向。
- `STACK` 超限推荐默认替换最早到期层；同到期时间按稳定 ID 选择。不能依赖帧遍历顺序。
- 独立乘算组如出现 `1+ΣPct/100 <= 0`，必须由属性规则定义最小倍率或拒绝非法配置，不允许产生 NaN/Infinity。
- 计算器应输出调试轨迹：生效来源、覆盖胜出者、各加算池、独立乘区、软阈值前后、最终值。

## 4. 伤害入口与特殊技能兼容

正式入口读取效果中的施法快照与目标实时状态；`CastContext + HitContext` 为历史完整诊断模型，实际无需创建额外事件管理器。标准非暴击基础伤害：

```text
AttackDamage = applyTargetConditionalBonus(AttackSnapshot × DamagePercent/100, HitContext)
RawDamage = AttackDamage + SpecialDamageSnapshot
OffenseDamage = RawDamage × max(0,1+BonusPercent/100)
HitDamage = OffenseDamage
CritDamage = applyOneCritRoll(HitDamage, CastContext.critRatePct, CastContext.critBonusPct)
FinalDamage = applyTargetDefenseShieldInvincibility(CritDamage, HitContext)
```

- 技能只负责提供原始配置和特殊转伤项，不能先调用完整伤害公式后再将“已计算伤害”交给效果系统。
- 每个 `castId + hitId` 只能进行一次完整伤害构建；多段伤害必须使用不同 `hitId`。
- 伤害、护盾消耗、实际扣血、过量伤害分别记录，避免混用 `takeDamage` 返回值。

### 4.1 三项待决定策划口径（首轮兼容）

| 项目 | 现有行为，首轮保持 | 可选后续变更 | 验收重点 |
| --- | --- | --- | --- |
| 连锁闪电跳跃衰减 | 原固定基础项改为 `x=AttackSnapshot×DamagePercent/100`，仅对x应用衰减，不另加完整攻击池 | 将特殊转伤一并纳入整体衰减 | 连锁各跳手算对照，攻击系数只应用一次 |
| 眩晕目标增伤 | 原固定基础项改为上述x，眩晕时仅x乘1.5，不另加完整攻击池 | 将特殊转伤一并乘1.5 | 第12次命中触发眩晕后，从下一次命中按实时状态判定 |
| 金钟罩转盾 | 按现有 `takeDamage` 返回伤害累计后乘0.5，可能包含过量伤害 | 按实际生命损失或护甲后有效伤害转盾 | 低血量目标、护甲、无敌、护盾与过量伤害分别测试 |

**迁移提示**：修复通用重复构建会改变旧伤害数值；“保留兼容”仅指以上三项特殊机制的口径，不能误解为所有技能伤害都必须与旧 Bug 数值完全相同。应保留旧版回归记录，并明确标记有意修复的差异。

## 5. Phase 0 前置任务（Codex 必须先完成）

1. 建立当前26个技能的施法周期边界表：每个技能标明 `onCast`、`onSpawn`、`onHit`、周期性重新快照的时机。
2. 实现 Modifier 数据契约、堆叠决议、覆盖阶段、独立乘区和计算追踪；先以单元测试验证，不直接切换线上属性读取。
3. 实现不可变 `CastContext`、`HitContext` 与 `statsVersion`；至少为普通弹丸、持续伤害、无限发射技能分别编写样例。
4. 对三项待决定项建立旧行为兼容测试并标注“策划待决”。
5. 产出新旧计算对照表，明确每个技能的原始伤害、攻击继承次数、技能增伤次数和目标结算次数。

## 6. 自动化验收清单

- [ ] Modifier 插入顺序随机打乱100次，输出完全一致（浮点允许明确的误差容忍；推荐稳定排序求和）。
- [ ] 同组百分比加算、跨组独立乘算，结果符合手算；相同 `multiplierGroup` 不重复连乘。
- [ ] `BASE_OVERRIDE`、`PRE_CAP_OVERRIDE`、`FINAL_OVERRIDE` 各有测试，最终覆盖不能绕过强制安全边界。
- [ ] `REFRESH`、`REPLACE`、`MAX`、`STACK` 分别覆盖刷新、到期、同优先级、超层数和计时策略。
- [ ] 弹丸飞行期间施法者攻击 Buff 结束，既有弹丸伤害不变；下一次施法使用新值。
- [ ] 持续区域各跳使用同一施法进攻快照，但每跳读取目标实时护甲/易伤/控制状态。
- [ ] 无限持续技能按定义的周期刷新快照，避免永久锁定首次 Buff。
- [ ] 多段攻击各命中独立暴击，攻击池、技能增伤不重复计算。
- [ ] 冷却进度使用实时冷却速度，Buff 中途变化不重置已完成进度。
- [ ] 连锁闪电、眩晕增伤、金钟罩转盾三项首轮保持原特殊机制口径。
- [ ] 伤害日志能追踪 `castId`、`hitId`、快照版本、各乘区、护甲前后、护盾消耗、实际 HP 损失及过量伤害。

## 7. 直接交给 Codex 的执行指令

> 请先阅读《诡异入侵》V2 统一属性与技能伤害计算系统——重构实施方案与本补充规范。将本补充规范作为 Phase 0 的强制前置条件：先核对26个技能施法/快照边界，建立 Modifier 的过滤→堆叠互斥→覆盖→固定值→百分比加算→独立乘算→阈值→安全边界的确定性计算规则，并实现不可变 CastContext / HitContext。不要在本阶段擅自改变连锁闪电衰减范围、眩晕增伤范围和金钟罩转盾口径。先输出代码影响面、风险清单、测试结果及新旧差异，再申请切换统一伤害入口。
