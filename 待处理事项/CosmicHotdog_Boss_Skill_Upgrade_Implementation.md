# Boss 技能升级实施说明

## 当前状态

已完成技能机制、等级配置、独立升级节点入口、难度间隔入口、对象池与取消处理，并同步本次涉及的七张 Excel 源表及资源、发布 JSON。

**尚未启用新的正式成长节点和间隔倍率。** 方案明确这些数值尚未确认，当前怪物表未新增节点字段，因此正常关卡仍使用原来的解锁节点、环形弹幕等级和三至六秒全局间隔。新增高等级可以通过技能工厂按指定等级创建并验证；确认节点后填表即可启用，无须再改技能逻辑。

散弹一级配置中的分裂距离 200、可选分裂时间 2 秒、总夹角 60°是待确认体验值；母弹速度100、伤害780、子弹射程700参照运行配置，子弹速度现按母弹的1.5倍计算（当前为150）。散弹未加入现有正式技能池。散弹现已参照环形弹幕配置为1～8级，母弹每级增加2颗，依次为6、8、10、12、14、16、18、20颗；每颗固定分裂3颗子弹，理论子弹总数依次为18、24、30、36、42、48、54、60颗。各级其余参数相同，正式升级节点仍待确认。

## 技能映射

| 技能编号 | 策划名 | 脚本 / 配置表 | 已实现等级 |
| --- | --- | --- | --- |
| 101 | 死亡冲撞 | DeathCharge / deathCharge | 1～4 |
| 103 | 钢铁冲击 | Shockwave / shockwave | 1～2 |
| 104 | 月环冲击 | DonutBlast / donutBlast | 1～2 |
| 105 | 波纹齐射 | WaveBarrage / waveBarrage | 1～4 |
| 106 | 地火 | GroundFire / groundFire | 1～4 |
| 108 | 环形弹幕 | RadialBarrage / radialBarrage | 原有1～8 |
| 109 | 散弹弹幕 | ScatterBarrage / scatterBarrage | 1～8 |

当前波纹齐射的真实配置是 **12方向**，第二轮旋转 `360 / (2 × 12) = 15°`，没有写死示例中的22.5°。地火现有“持续时间”表示连续生成地火的时段，每个地火在预警结束时实际爆发一次；附加弹幕接在该爆发事件，保留原位置和伤害语义。首次攻击动画结束后仍可释放其他主技能，不等待地火全部消失。

## 字段说明

### 技能分表

| 字段 | 用途 |
| --- | --- |
| chargeCount | 当前一次死亡冲撞内的冲锋段数，最多3段 |
| followupReactionScale | 后续冲锋相对首段实际前摇的倍率 |
| extraBarrageId | 附加弹幕技能编号，缺省不触发 |
| extraBarrageLevel | 附加弹幕的固定配置等级 |
| extraBarrageCountScale | 附加弹幕数量的局部倍率，向下取整且至少1颗 |
| rounds | 环形弹幕发射轮数或波纹齐射内部轮数 |
| projectileCount / projectileSpeed | 每轮母弹数量或普通环形弹丸数量、速度 |
| splitCount | 母弹分裂数量，本次限定3颗 |
| splitMode | distance按距离，time按飞行时间 |
| splitDistance / splitTime | 对应模式的分裂阈值 |
| splitAngle | 子弹扇形总夹角，角度制 |
| childSpeedMultiplier / childRange | 子弹相对母弹速度倍率（1.5）和射程 |

时间阈值转换为 `母弹速度 × 分裂时间` 的飞行距离，复用原有弹丸更新、暂停、末段命中检测与回收，无额外计时器。母弹提前命中不分裂，正常终点回调先清除再执行，子弹不携带分裂回调。母弹使用 `bulletData[3]`（bullet_3），子弹使用 `bulletData[2]`（bullet_2）；两者分别登记对象池，均复用 `PrimaryBullet` 脚本。母弹分裂时播放已有 `bullet_1_hit` 火焰爆炸动效，仅视觉效果，不追加范围伤害。

附加弹幕直接读取指定技能和固定等级，不另挂一个技能组件，不参与主技能选技，不占用全局间隔，也不消耗被触发技能的独立CD。冲锋连段及第二轮齐射期间保留当前施法锁，只在整次施法结束后结算一次主技能CD。

### 怪物表中的独立升级节点

在对应Boss的 `unitData` 行配置 `bossSkill<技能编号>Levels`，字段类型为现有导表器支持的 `number[]`。数组依次表示解锁一级、升二级、升三级等所需的地图 `bossLevel`，必须为递增正整数。未达到第一个节点时不加入技能池；未配置节点的技能维持原规则。节点数超过实现等级时，实际等级截断到当前技能分表的最高等级。

下面仅为**未启用、待确认的填表示例**，不代表正式成长数值：

```json
{
  "bossSkill101Levels": [1, 3, 6, 9],
  "bossSkill103Levels": [2, 5],
  "bossSkill104Levels": [3, 7],
  "bossSkill105Levels": [4, 6, 10, 14],
  "bossSkill106Levels": [5, 8, 11, 15],
  "bossSkill109Levels": [4]
}
```

Excel数值数组按项目惯例填 `1,3,6,9`，无需嵌套JSON或修改导表器。节点字段从源表导出后同步 `配置表_程序/gameConfig/unitData.json` 和 `assets/res/gameConfig/unitData.json`。运行时 `bossSkillLevels` 是出生计算结果，不是需要策划填写的字段。既有存档不需要迁移。

### 全局技能间隔

同一Boss行使用以下普通数值、数组字段；未配置 `bossSkillIntervalMultipliers` 时继续原有三至六秒随机间隔：

| 字段 | 用途 |
| --- | --- |
| bossSkillIntervalMin | 基础随机间隔的下界，秒 |
| bossSkillIntervalMax | 基础随机间隔的上界，秒 |
| bossSkillIntervalMinimum | 最终间隔下限，秒 |
| bossSkillIntervalMultipliers | 按bossLevel从1开始索引的倍率，必须非递增；超出末档后延用末档 |

```text
最终间隔 = max(间隔下限, 基础随机间隔 × 当前难度倍率)
```

仅在一次主技能按原语义完成后计算，不改变独立CD、前摇、权重、弹速或持续时间。当前项目选技实际为等权蓄水池抽样，本次保持原样。

## 修改范围

- 技能：`baseEnemySkill.ts`、`radialBarrage.ts`、`deathCharge.ts`、`groundFire.ts`、`waveBarrage.ts`、`shockwave.ts`、`donutBlast.ts`；新增 `scatterBarrage.ts`、`enemyBarrageEmitter.ts` 及对应meta。
- 装配和成长：`enemySkillFactory.ts`、`enemySkillConfig.ts`、`enemyBrain.ts`、`eliteBrain.ts`、`bossBrain.ts`、`unitController.ts`。
- 弹丸和资源：`primaryBullet.ts`、`mapInitSystems.ts`、`dataConfig.ts`；新增散弹JSON及meta。
- 配置：死亡冲撞、钢铁冲击、月环冲击、波纹齐射、地火、怪物技能索引、散弹共七张源表，以及对应两处JSON。
- 验证：新增 `scripts/bossSkillUpgrade.test.cjs`；同步现有技能测试的引擎边界与新增等级依赖。

## 验证结论

- `npm run typecheck` 通过。
- 下列九个测试文件共 **62项通过，0失败**，其中新增Boss专项12项；覆盖六母弹分裂十八子弹、时间模式、提前命中、分裂去重、取消/死亡/战斗切换/结算/对象池复用、迟到对象池和预警结果、连段半前摇、交错齐射、地火弹幕替换、蓄力附加弹幕、独立成长与间隔。
- 新增专项还通过项目正式Excel导表器核对七张表，源表、资源JSON、发布JSON逐字段一致。
- 七张源表已渲染检查，保持既有表头、类型行和数值行结构。
- `git diff --check` 通过；修改内容按UTF-8复检，没有新增可选链、数值@property、乱码占位符或静默异常捕获。
- Cocos-MCP 的initialize与tools/list正常，服务为cocos-mcp-server；尚未进行游戏内实战、真机性能和躲避空间验收。

```powershell
node --test scripts/bossSkillUpgrade.test.cjs scripts/monsterEcology.test.cjs scripts/bossWander.test.cjs scripts/monsterSkillRuntime.test.cjs scripts/enemySkillConfig.test.cjs scripts/enemySkillAnimation.test.cjs scripts/enemyBulletPreload.test.cjs scripts/deathChargeMovement.test.cjs scripts/skillRuntimeIndex.test.cjs
```

## 已确认的原有问题

1. `scripts/bossWaveHatred.test.cjs` 的6项测试缺少 `app.dataConfig` 测试边界。已用修改前HEAD源码重跑确认同样失败；本次未改动该测试或相关仇恨逻辑。
2. `108_环形低速弹幕.xlsx` 原有数据为前摇0、弹速168～378，当前运行 `radialBarrage.json` 为前摇1.5、弹速100～128。此差异在本次修改前已存在，使全量 `node scripts/checkMonsterConfig.cjs` 无法通过。两份环形弹幕数值均未擅自改动，等待确认权威来源；本次七张表的专项一致性检查独立通过。

## 尚待确认

- 各Boss正式独立升级/解锁节点与是否将散弹加入技能池。
- 全局间隔正式基础区间、倍率数组、下限。
- 散弹分裂距离/时间、夹角、速度、子弹射程。母弹数量已确认采用每级增加2颗。
- 原有环形弹幕Excel和JSON中哪份数值为准。
- 正式数值填表并启用后，完成Cocos内实战与真机性能验收。

## 散弹数量成长补充

散弹现配置8级，母弹每级增加2颗（6～20颗），仅修改等级和数量，其余继承各自一级参数。已通过技能工厂逐级读取、Excel数量和两处JSON一致性核对，类型检查通过。

当前散弹Excel源表原有前摇为0秒、运行JSON为1.5秒，本次保留该差异；因此专项回归为11项行为测试通过、1项源表完整一致性检查失败，失败字段仅为散弹reaction。上文62项通过记录属于首次机制落地时的验证结果，不代表当前所有表仍完全一致。

## 散弹弹体与分裂调整

- 母弹使用bullet_3，分裂子弹使用bullet_2；母弹命中后按原标准技能伤害结算并回收，提前命中不分裂。
- 到达分裂阈值时，在母弹当前位置播放bullet_1_hit爆炸动画，再产生三颗子弹；爆炸不额外结算伤害。
- 子弹速度由childSpeedMultiplier=1.5计算，不再使用childSpeed绝对值；各级标准伤害继续沿用当前技能damage及出生攻击倍率，走原有命中与减伤流程。
- bulletData新增第三号资源登记，战斗初始化同时预加载母弹、子弹及共享爆炸特效，运行时不临时加载。
- 本次两张Excel源表和两处JSON同步通过正式导表检查，类型检查通过；散弹与预加载9项、既有技能回归15项均通过。
- 扩展回归共28项中26项通过；其余2项为现有冲锋后续蓄力倍率0.75、地火间隔和持续时间已调参，与旧测试硬编码断言不一致。本次保留当前调参，未修改这些技能或旧断言。
