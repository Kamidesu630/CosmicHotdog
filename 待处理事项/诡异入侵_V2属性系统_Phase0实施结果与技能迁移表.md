# 《诡异入侵》V2 属性系统 Phase 0 实施结果与技能迁移表

日期：2026-10-09。状态：**独立原型和基线完成，未切换现有战斗入口**。

依据 V2 主方案、Phase 0 补充规范与用户最后确认：默认施法锁定进攻属性、命中读取目标状态；Modifier 保留局外/局内双层；连锁衰减、眩晕增伤、金钟罩转盾首轮保留旧口径。本说明是本阶段交付记录，不表示线上技能已迁移。

## 1. 修改范围与隔离方式

| 文件 | 作用 |
| --- | --- |
| `assets/script/game/battle/attribute/attributeTypes.ts` | 属性来源、双层、操作、堆叠、作用域、曲线与轨迹契约 |
| `assets/script/game/battle/attribute/attributeCalculator.ts` | 确定性双层纯计算与覆盖/乘区/阈值规则 |
| `assets/script/game/battle/attribute/attributeRuntime.ts` | 独立生命周期、来源原子替换、版本、缓存 |
| `assets/script/game/battle/damage/damageContracts.ts` | 深拷贝冻结的施法及命中上下文 |
| `assets/script/game/battle/damage/phase0DamageCalculator.ts` | 独立伤害模拟、兼容公式、追踪批次、动态冷却样例 |
| `scripts/fixtures/phase0SkillMigration.json` | 26技能的迁移策略、旧调用次数、继承维度及周期边界，仅供测试/实施核对 |
| `scripts/phase0TestHelpers.cjs` | 转译纯模块及提取正式源码方法，避免加载引擎 |
| `scripts/phase0Attribute.test.cjs` | Modifier、生命周期、版本与缓存测试 |
| `scripts/phase0Damage.test.cjs` | 快照、多段、兼容机制、逐技能旧调用链测试 |
| `scripts/phase0Baseline.cjs` | 采集各等级旧计算与新原型输出 |
| `scripts/phase0Baseline.test.cjs` | 精确对照冻结基线，并检查新模块未接入旧入口 |
| `scripts/fixtures/phase0LegacyBaseline.json` | 26技能配置、27个相关源码摘要、308条数值记录 |
| `tsconfig.phase0.json` | 新独立模块的严格类型检查，不依赖Cocos |
| `package.json` | 新增 `test:phase0` 与 `typecheck:phase0` 命令 |

新增脚本及目录附带 Cocos `.meta`；没有搬迁现有脚本。没有修改任何技能JSON、Excel、英雄/装备成长、场景或预制体。原 `HeroStats`、`BattleAttributeStats`、`BattleEffect`、`BulletBase` 均不引用这些新模块，运行行为保持现状。

收尾时已把 `phase0SkillMigration.ts` 从游戏目录移除，改为测试目录JSON清单，并同步移除其.meta。游戏目录保留6个计算契约/计算模块；迁移清单、旧源码测试工具与冻结基线均位于 `scripts`，后续正式配置落地后可删除迁移清单。

没有向现有受击函数插入开发日志。本阶段用提取的正式方法记录可重现基线，避免改动正在使用的入口；新原型自身输出逐事件追踪结果。后续接入时再增加实际运行追踪。

## 2. 已确定的计算契约

### 2.1 双层流水线

```text
角色配置基础值
  → 局外：基础覆盖 → 固定加算 → 百分比加算 → 同组独立百分比加算/跨组乘算 → 结算前覆盖
  → 局内：基础覆盖 → 固定加算 → 百分比加算 → 同组独立百分比加算/跨组乘算 → 结算前覆盖
  → 统一软阈值 → 强制边界/取整
  → 授权最终覆盖 → 再执行强制边界/取整
```

每层输入是上一层输出，不提前做软阈值。普通百分比倍率最低为0，保持主方案负减益语义；独立乘区非正倍率直接拒绝。有限输入发生溢出同样报错，不返回0掩盖错误。

`BASE` 与 `PRE_CAP` 覆盖属于各自计算层。`FINAL` 为全局特权覆盖，跨层按优先级、来源ID、实例ID稳定决议，只允许临时状态/条件来源并填写授权原因；它绕过软阈值，但不能绕过最终硬边界。装备和词条不能声明此特权。

规则调用方必须明确提供上下限与曲线。本阶段没有把95%暴击上限、移速软上限、0.2秒最低冷却等推荐参数写入现有配置；测试曲线仅用于验证算法。

### 2.2 Modifier 的实例语义

- `stackGroup` 连同计算层、对象类型、对象ID、属性键决定分组，因此局外组和局内组不相互排斥。
- 同组操作、覆盖阶段、乘区、条件、标签、计时及堆叠配置必须一致；不一致显式报错。
- `ADD` 汇总全部存续实例；`REFRESH` 同来源保留最新触发，旧实例被移除，不在新实例到期后复活。
- `REPLACE` 按优先级选择胜者，未胜出实例继续计时；`MAX` 必须声明 `higher/lower` 比较方向，负减益可明确选择更低的值。
- `STACK` 可独立计时或共享最近触发的到期时间。超限明确选择拒绝或替换最早到期层，被替换层永久移除。
- 所有同优先级和同时间决议使用稳定ID；固定池及乘区也稳定排序求和，不依赖插入顺序和系统语言环境。

永久实例 `expiresAt=null`；限时实例使用战斗到期时间，不使用系统时钟。到期边界为 `now >= expiresAt`。

### 2.3 原子变更、缓存与时间

`replaceSource(sourceId, modifiers)` 先验证候选事务，再整组提交；词条升级、换装不会发出“先减旧再加新”的中间版本。失败事务不改变已持有状态。`addModifier` 用于临时来源追加实例，允许同来源不同STACK层；`removeSource` 整组撤销。

`advanceTime` 是独立运行时唯一时间入口，不允许倒退；未发生到期时不使缓存失效。同一作用域/标签/条件查询命中缓存直接返回冻结快照，不再次遍历全部来源。条件组合缓存上限128，防止无界增长。

纯计算器不代替历史生命周期管理；需要过期、刷新及永久移除超限层时，应使用 `AttributeRuntime` 管理输入集合。

### 2.4 施法与命中快照

- 每次施法/定义的周期生成新 `castId`，锁定技能等级、配置版本、属性版本、攻击、暴击数值、施法者乘区、特殊转伤输入/结果，以及几何行为数值。
- `payload` 与 `specialInputs` 只接受有限数值记录，并深拷贝冻结；不保留 `HeroStats`、组件、可变Set或节点引用。
- 已生成弹丸、散射及火圈沿用所属施法快照；不存在当前26技能的 `onSpawn` 重新采样例外。
- 每次命中有独立 `hitId`，读取目标实时护甲、易伤、生命、护盾、无敌、冰甲阻挡、状态及最低生命保护。
- 暴击数值锁定，随机样本每个命中独立传入；同一个 `castId:hitId` 在追踪批次内重复结算直接报错。
- 普通弹丸、DOT与无限发波分别有自动化样例。DOT/直击不同基础伤害应建各自不可变上下文，使用同次进攻采样，不能重复采样施法者。
- 冷却实时更新独立于伤害快照，保留已完成进度；主动倒计时加速仅由主动技能调用方提供，自动技能传0。

### 2.5 特殊机制首轮兼容

```text
连锁基础值 = x × max(0,1-decay)^jumpIndex
目标已眩晕时基础值 = x × 1.5
Raw = 修改后的基础值 + 快照攻击×攻击系数 + 快照特殊转伤
护甲后 = 护甲前伤害×100/(实时目标护甲+100)
金钟罩转盾 = Σ旧返回口径伤害×0.5
```

连锁和眩晕不会额外放大攻击池。金钟罩旧返回口径为穿盾且未阻挡时交给普通扣血的护甲后伤害，允许包含过量伤害及被直玩最低生命保护挡住的部分；同时独立记录实际生命损失、过量伤害、保护挡伤。

数值护盾先吸收护甲后伤害；余伤为正时才消耗冰甲。死亡/无敌不消耗两种盾。处决在未来接入时仍必须独立分流，Phase0原型普通伤害函数不伪造极大伤害模拟处决。

## 3. 自动化验收结果

```text
npm run test:phase0
npm run typecheck:phase0
npm run typecheck
```

最终收尾结果：`test:phase0` 共56项，56通过、0失败；`typecheck:phase0` 严格检查与项目 `typecheck` 均通过。现有27个相关源码摘要及26技能配置与冻结基线一致。

测试覆盖：双层手算204→304.2；同组加算与跨组乘算；三阶段覆盖；所有堆叠策略；到期及撤销；事务失败不污染状态；100次插入乱序完整结果一致；500组有限合法输入；快照深冻结；Buff飞行中到期；目标实时防御；十跳独立暴击；无限周期刷新；三项特殊机制；直玩保护；重复命中拒绝；原配置与原代码未改。

旧基线通过AST提取正式 `buildSkillFinalDamage`、各技能的效果构建、`BattleEffect.applyDamage/buildDamageResult`、`BattleAttributeStats.takeDamage` 方法执行；引擎注册、音效、任务上报和显示使用明确替身。直接原始效果技能使用配置原始伤害，连锁衰减和眩晕计数另外直接执行正式方法。

308条记录覆盖所有配置伤害等级，含无Buff、攻击相对+30%、技能增伤+20%、允许暴击技能的必暴击；火弓直击与DOT各自覆盖。两项无直接伤害被动另有迁移记录，不伪造伤害数据。

冻结基线保留原配置及源码摘要，未来阶段故意修改这些文件时应评审后明确更新，不能为使测试通过无条件重采集。

## 4. 性能证据与验证边界

缓存测试连续读取10000次相同快照只重算一次；推进未到期时间不重算，事务或到期后按需重算。此结果证明原型缓存行为，不代表真机帧率收益。

本阶段没有切换或预览新战斗，所以没有200怪真机帧率、实战命中次数、动画时序及回放数据。技能周期边界是未来适配器的明确实现契约，本阶段不改现有循环。Phase1/2仍需在Cocos预览和真机上验证生命周期、取消施法、目标销毁与动画回调。

## 5. 风险与后续衔接

1. 修复重复G会改变部分技能输出；对照表保留差异，不通过二次加攻击恢复旧Bug数值。
2. 默认全施法快照会改变旧版部分“预计算+命中实时”的混合行为。已生成弹、DOT不追随施法者Buff到期，是用户确认的目标行为。
3. 永久剑每圈刷新进攻快照，几何配置变化仍沿用原来重施法路径；未来适配器不能为了刷新攻击而销毁并重新出场全部剑。
4. 冰甲在盾激活时锁定进攻，持续期间没有伤害事件；消耗后下一次盾激活刷新。永久等待期间不会为了属性变更触发爆发。
5. 主动范围自建配置问题（102/104）首轮不默认打开范围/数量继承；后续若选择修复其继承能力，需单独列为变化并验收。
6. 特殊乘区和最终覆盖必须由规则配置明确授权；目前纯原型使用受信输入，接入配置加载层时继续做完整校验。
7. Phase0按方法提取执行，仍需未来接入阶段验证整个引擎事件链；这不是26个技能的实战通关验证。

回退本阶段不会涉及存档迁移或技能数值恢复：仅移除新增独立模块、对应.meta、测试/基线、独立类型配置及新增npm命令即可。本记录不执行回退操作。

## 6. 全26技能快照迁移表

以下系数及继承策略是未来迁移契约，当前技能配置未写入这些字段。原G/攻击池/技能倍率次数是普通直击每事件的旧链路；火弓DOT相同，进化回旋镖的正自定义散射伤害见专属说明。目标结算次数不等于一次施法命中总数。

| ID / 配置名称 | 快照周期边界 | 攻击系数 | 旧G / 攻击池 / Q / 目标结算次数 | 已读取继承维度 |
| --- | --- | --- | --- | --- |
| 101 贯穿攻击 | 完整施法周期 | 1 | 1 / 1 / 1 / 1 | attack |
| 102 惊涛骇浪 | 完整施法周期 | 1 | 1 / 1 / 1 / 1 | attack、activeCooldownSpeed |
| 103 杀戮加速 | 每次Buff触发 | 无伤害 | 0 / 0 / 0 / 0 |  |
| 104 灵符爆发 | 完整施法周期 | 1 | 2 / 1 / 2 / 1 | attack |
| 105 金钟罩 | 完整施法周期 | 0 | 2 / 0 / 2 / 1 |  |
| 106 双生火焰 | 每次武器施法事件 | 无伤害 | 0 / 0 / 0 / 0 |  |
| 107 狐爷冲击 | 完整施法周期 | 1 | 1 / 1 / 1 / 1 | attack |
| 1001 咒灵力 | 完整施法周期 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、cooldown、projectileCount |
| 10001 超级咒术娃 | 每波 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、projectileCount |
| 1002 五雷法 | 完整施法周期 | 1 | 1 / 1 / 1 / 1 | attack、critRate、critDamage、range、cooldown、projectileCount |
| 10002 奔雷决 | 完整施法周期 | 1 | 1 / 1 / 1 / 1 | attack、critRate、critDamage、range、cooldown、projectileCount |
| 1003 灵车漂移 | 完整施法周期 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、cooldown |
| 1004 穿风刺 | 完整施法周期 | 1 | 1 / 1 / 1 / 1 | attack、critRate、critDamage、range、duration、cooldown |
| 10004 狂暴扎 | 完整施法周期 | 1 | 1 / 1 / 1 / 1 | attack、critRate、critDamage、range、duration、cooldown |
| 1005 辟邪剑 | 完整施法周期 | 1 | 1 / 1 / 1 / 1 | attack、critRate、critDamage、range、duration、cooldown、projectileCount |
| 10005 黄金回旋 | 永久环绕每圈 | 1 | 1 / 1 / 1 / 1 | attack、critRate、critDamage、range、projectileCount |
| 1006 符箓 | 完整施法周期 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、cooldown、projectileCount |
| 10006 通天箓 | 完整施法周期 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、cooldown、projectileCount |
| 1007 火弓 | 完整施法周期 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、duration、cooldown、projectileCount |
| 1008 冰甲 | 每次盾激活 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、duration、cooldown |
| 10008 永续冰甲 | 每次盾激活 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、cooldown |
| 1009 血滴子 | 完整施法周期 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、cooldown、projectileCount |
| 10009 子母回旋刃 | 完整施法周期 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、cooldown、projectileCount |
| 1010 跟你爆了！ | 完整施法周期 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、cooldown |
| 10010 超级大爆 | 完整施法周期 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、cooldown |
| 1011 炎炎焰 | 完整施法周期 | 1 | 2 / 2 / 2 / 1 | attack、critRate、critDamage、range、cooldown、projectileCount |

全表均采用 **onCast进攻、onHit目标、onSpawn沿用所属cast**；冷却查询保持实时。

- **101**：一次手动施法锁定；所有穿透目标共享进攻快照；宽度/距离直配。 源码：[pierceProjectile.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/pierceProjectile.ts)。
- **102**：沿途与爆炸沿用同次快照，分别独立hitId；自建范围当前无继承，首轮保留；初始冷却不变。 源码：[explodeProjectile.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/explodeProjectile.ts)。
- **103**：20次击杀触发时快照Buff配置；施法者时长增益仍按旧Buff生命周期处理；无伤害事件。 源码：[killingSpree.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/killingSpree.ts)。
- **104**：完整3波周期共享快照；当前自建阶段仅乘Q，不继承攻击；数量范围当前不继承，首轮保留。 源码：[shotgunBurst.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/shotgunBurst.ts)。
- **105**：范围所有目标共享施法快照，各目标独立hitId；旧返回伤害乘0.5转盾，覆盖旧盾。 源码：[goldenShield.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/goldenShield.ts)。
- **106**：每次武器施法事件采样概率配置；额外弹药先消费后触发事件，无伤害事件。 源码：[extraAmmo.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/extraAmmo.ts)。
- **107**：贯穿弹和区域配置同次锁定；出入区域Buff状态保持实时；区域6秒不改数值。 源码：[foxRush.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/foxRush.ts)。
- **1001**：有限波次整个发射周期一个快照；每弹每目标独立hitId；爆炸沿用所属弹丸。 源码：[rocketStorm.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/rocketStorm.ts)。
- **10001**：runInfiniteWaveLoop每次cast一波重新快照；-1无限波哨兵和波间隔保留，已生成弹不更新。 源码：[trackingRocketStorm.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/trackingRocketStorm.ts)。
- **1002**：整条闪电链共享快照；各跳独立暴击，衰减只作用基础伤害x，不衰减攻击池。 源码：[chainLightning.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/chainLightning.ts)。
- **10002**：同轮全部延迟落雷共享施法快照，实际落雷时目标状态实时读取。 源码：[lightningStrike.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/lightningStrike.ts)。
- **1003**：整个冲撞周期锁定长度/宽度，各沿途目标独立hitId。 源码：[trainCharge.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/trainCharge.ts)。
- **1004**：完整有限喷射期共享快照，转向/目标实时，跳点和扇形不改。 源码：[rabbitGun.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/rabbitGun.ts)。
- **10004**：第12次命中后施加眩晕；命中时已眩晕仅将原始基础伤害乘1.5，攻击不乘。 源码：[rabbitGun.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/rabbitGun.ts)。
- **1005**：有限环绕周期锁定；每剑每圈命中集合保持；现有配置变化重施法视作新castId。 源码：[orbitSword.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/orbitSword.ts)。
- **10005**：永久剑以根节点每360度一圈为新快照边界（现有速度360度/秒）；不重置角度或本圈命中。几何变更沿用原配置变化重施法规则，-1持续保留。 源码：[orbitSword.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/orbitSword.ts)。
- **1006**：整轮符箓各波共享快照，数量影响波数，每波弹数单独锁定。 源码：[runeStrike.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/runeStrike.ts)。
- **10006**：整轮穿透符箓共享快照；各弹穿透各目标独立hitId。 源码：[runeStrikePierce.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/runeStrikePierce.ts)。
- **1007**：直击和火圈各自基础伤害共享进攻快照，命中生成火圈不重新采样；立即首跳与0.2秒间隔保留。 源码：[fireBow.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/fireBow.ts)。
- **1008**：每次盾激活锁定爆发进攻/转伤和半径；受击或到期不重新采样；护甲×0.3+生命×0.15一次构建。 源码：[iceArmor.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/iceArmor.ts)。
- **10008**：无伤害的永久盾不产生伤害事件；盾激活时快照，实际消耗时沿用，下一次盾激活刷新；冻结5秒保持。 源码：[iceArmor.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/iceArmor.ts)。
- **1009**：castSingleCycle整个发射批次一个快照，回收后重分配目标不刷新；移速×0.3锁定。 源码：[boomerang.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/boomerang.ts)。
- **10009**：首次锁定目标命中触发的散射沿用主弹cast；散射自定义伤害0沿用原始基础/转伤，不沿用已计算最终值；正自定义值旧G次数为1。 源码：[boomerang.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/boomerang.ts)。
- **1010**：延迟爆炸共享施法快照；累计正经验×0.1只采样一次，爆炸前获得经验不改变既有伤害。 源码：[orbitalCannon.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/orbitalCannon.ts)。
- **10010**：普通怪处决独立分流，非普通怪按正常伤害；伤害回调处决顺序及1.5倍经验保留。 源码：[orbitalCannon.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/orbitalCannon.ts)。
- **1011**：额外弹药消费后锁定总数，武器事件不影响本次已消费弹数；多波上限3发共享快照。 源码：[shotgunPierce.ts](../assets/script/game/battle/systems/battleSkillSystem/skill/shotgunPierce.ts)。

## 7. 第1级受控伤害对照

测试输入：角色攻击30、护甲100、最大生命200、移速150、累计正经验100；目标无护甲无护盾且生命10000。特殊属性用于对应技能转伤，不表示真实英雄配置。表中每个数值为一次命中，不是DPS或整次施法伤害。

| ID | 无Buff 旧→独立新值 | 攻击+30% 旧→独立新值 | 技能增伤+20% 旧→独立新值 |
| --- | --- | --- | --- |
| 101 | 130 → 130 | 139 → 139 | 156 → 156 |
| 102 | 1030 → 1030 | 1039 → 1039 | 1236 → 1236 |
| 104 | 100 → 100 | 109 → 109 | 136.8 → 120 |
| 105 | 100 → 100 | 100 → 100 | 144 → 120 |
| 107 | 130 → 130 | 139 → 139 | 156 → 156 |
| 1001 | 105 → 75 | 123 → 84 | 144 → 90 |
| 10001 | 125 → 95 | 143 → 104 | 172.8 → 114 |
| 1002 | 130 → 130 | 139 → 139 | 156 → 156 |
| 10002 | 490 → 490 | 499 → 499 | 588 → 588 |
| 1003 | 210 → 180 | 228 → 189 | 295.2 → 216 |
| 1004 | 50 → 50 | 59 → 59 | 60 → 60 |
| 10004 | 150 → 150 | 159 → 159 | 180 → 180 |
| 1005 | 80 → 80 | 89 → 89 | 96 → 96 |
| 10005 | 80 → 80 | 89 → 89 | 96 → 96 |
| 1006 | 120 → 90 | 138 → 99 | 165.6 → 108 |
| 10006 | 200 → 170 | 218 → 179 | 280.8 → 204 |
| 1007 | 100 → 70 | 118 → 79 | 136.8 → 84 |
| 1008 | 170 → 140 | 188 → 149 | 223.2 → 168 |
| 10008 | 130 → 100 | 148 → 109 | 165.6 → 120 |
| 1009 | 145 → 115 | 163 → 124 | 190.8 → 138 |
| 10009 | 185 → 155 | 203 → 164 | 248.4 → 186 |
| 1010 | 1070 → 1040 | 1088 → 1049 | 1531.2 → 1248 |
| 10010 | 2070 → 2040 | 2088 → 2049 | 2971.2 → 2448 |
| 1011 | 120 → 90 | 138 → 99 | 165.6 → 108 |

两项无直接伤害被动103/106没有伪造数值。火弓DOT、更高等级、必暴击样例以及每事件G次数、攻击次数、目标结算次数详见 [冻结基线](../scripts/fixtures/phase0LegacyBaseline.json)。
