# Hybrid Crowd Navigation / Dynamic Crowd Cluster

## 300～800+ 敌人割草游戏：怪潮行动与避障重构规格

> **用途**：提供给 Codex 阅读、分析和后续实施。\
> **核心目标**：让数百只怪物在视觉上像"流体/怪潮"一样移动，同时显著降低全量
> Agent 独立 RVO、邻居查询和障碍避让带来的 CPU 开销。\
> **重要原则**：现有 Flow Field 保留；现有 RVO
> 不删除，而是降级为近场（Near Field）精细局部避障。

------------------------------------------------------------------------

## 1. 当前问题

当前游戏目标同屏约 **300～800+
Enemy**，地图存在树木、遗迹、墙体等障碍物。

如果所有 Enemy 都作为独立 Agent 持续执行：

-   邻居查询
-   Separation / 防重叠
-   RVO 局部避障
-   障碍检测
-   速度修正

那么高密度情况下，主要 CPU 压力会集中在：

1.  Agent 邻居搜索；
2.  Agent ↔ Agent 防重叠；
3.  Agent ↔ Obstacle 避障；
4.  大量 Agent 同时拥挤时产生的反复速度修正；
5.  高密度区域 Separation / RVO 震荡。

现有 Flow Field 已经适合承担全局导航，因此下一阶段不应继续让所有 Enemy
都进行同等精度的局部避障。

------------------------------------------------------------------------

# 2. 总体设计思想

## 2.1 Far-field enemies behave as a fluid; near-field enemies behave as agents

核心原则：

> **远处的怪物像流体一样行动，靠近玩家后才恢复为独立 Agent。**

逻辑上 Enemy 永远是独立游戏实体：

-   独立生命值；
-   独立受击；
-   独立死亡；
-   独立攻击；
-   独立渲染。

但在**导航层**允许多个 Enemy 临时共享一个宏观移动决策。

因此：

``` text
800 Render / Combat Entities
            ↓
Dynamic Crowd Cluster
            ↓
几十个 Cluster Navigation Objects
            +
少量 Near-field Independent Agents
```

目标是将"数百个高成本避障对象"降低为"几十个群体导航对象 +
玩家附近少量精算 Agent"。

------------------------------------------------------------------------

# 3. 总体导航层级

``` text
                    Flow Field
                全局导航 / 目标方向
                       │
                       ▼
             Dynamic Crowd Cluster
                动态群体识别
                       │
                       ▼
              Cluster Navigation
               群体宏观移动
                       │
             ┌─────────┴─────────┐
             │                   │
          无障碍              遇到障碍
             │                   │
             │              Split Decision
             │             左绕 / 右绕分流
             │                   │
             │            Cluster A / B
             │                   │
             └─────────┬─────────┘
                       │
                    绕过障碍
                       │
                    Re-Merge
                       │
                       ▼
              Local Separation
               廉价防止完全重叠
                       │
             ┌─────────┴─────────┐
             │                   │
          远/中距离             近距离
             │                   │
        Cluster Mode         Agent Mode
                                 │
                                 ▼
                           Existing RVO
                          精细局部避障
```

------------------------------------------------------------------------

# 4. Dynamic Cluster：动态成组

## 4.1 Cluster 不是固定编队

不要预先规定：

``` text
Enemy 1～20 = Group A
Enemy 21～40 = Group B
```

Cluster 应根据运行时状态自动形成。

例如：

``` text
A → →
B → →
```

A、B：

-   距离接近；
-   速度接近；
-   移动方向一致；
-   目标一致；

则可以组成：

``` text
Cluster #7
[A B]
```

随后 C 靠近：

``` text
A → →
B → →
C → →
```

满足条件则：

``` text
Cluster #7
[A B C]
```

------------------------------------------------------------------------

## 4.2 建议的 Merge 条件

可使用 Spatial Hash / Grid 查询附近 Enemy。

候选成员满足：

``` text
distance < MergeDistance
directionAngle < MergeDirectionAngle
speedDifference < MergeSpeedThreshold
target / navigation goal compatible
cluster.memberCount < MaxClusterSize
not in NearFieldAgentMode
```

初始测试参数可以从类似范围开始：

``` text
MergeDistance          ≈ 80～150
MergeDirectionAngle    ≈ 15°～30°
MaxClusterSize         ≈ 10～30
```

**具体参数必须通过真机压测与视觉效果调整，不应写死为最终值。**

------------------------------------------------------------------------

# 5. Cluster 内部运动

Cluster 不应该表现为整齐军阵。

错误目标：

``` text
● ● ● ●
● ● ● ●
● ● ● ●
```

期望效果：

``` text
 ● ●●
●●  ● ●
  ●●●
 ●   ●
```

即：

> **松散、有机、类似尸潮/流体。**

Cluster 只决定：

-   大方向；
-   宏观速度；
-   障碍绕行方向。

每个 Enemy 仍允许保留轻量级局部修正：

``` text
FinalVelocity =
    ClusterVelocity
  + LocalSeparation
  + SmallLocalNoise
```

LocalSeparation 只用于：

> 防止大量 Enemy 完全重叠成一个点。

不要求严格保持物理间距。

------------------------------------------------------------------------

# 6. 不追求绝对无重叠

割草游戏允许一定程度的视觉重叠。

建议按严重程度处理：

``` text
轻微重叠
    ↓
允许

中度重叠
    ↓
Cheap Separation

严重重叠
    ↓
Strong Push

极端堆叠 / 卡死
    ↓
Position Correction / Escape
```

不要让所有 Enemy 每帧为了保持严格安全距离而持续进行复杂计算。

目标是：

> **看起来是自然怪潮，而不是 RTS 精确单位阵型。**

------------------------------------------------------------------------

# 7. Cluster 遇到障碍物

这是系统最重要的部分之一。

假设：

``` text
        ●●●●●●●
         Cluster
            ↓

        ┌────────┐
        │ Obstacle│
        │        │
        └────────┘
```

传统方案可能让每只 Enemy 独立计算：

``` text
Enemy 1 → obstacle avoidance
Enemy 2 → obstacle avoidance
Enemy 3 → obstacle avoidance
...
Enemy 20 → obstacle avoidance
```

新方案：

``` text
Cluster → obstacle avoidance
```

只进行少量宏观决策。

------------------------------------------------------------------------

# 8. 障碍物分流 Split

当障碍物位于 Cluster 前方时，计算可行绕行方向。

例如：

``` text
          Cluster
        ●●●●●●●●
             ↓

          █████
          █   █
          █████
```

判断：

``` text
Left Route Cost
Right Route Cost
```

如果整个 Cluster 明显适合走同一侧：

``` text
Cluster
   ↓
统一左绕 / 统一右绕
```

但如果障碍物从 Cluster 中间切入：

``` text
●●●●●●●●●
     ███
     ███
```

则根据成员相对于障碍物的位置及绕行代价拆分：

``` text
Cluster A
    ↓

A1              A2
●●●             ●●●
 ↙               ↘
    ███████
    █     █
    ███████
```

此时高成本导航对象仍然只是：

``` text
Cluster A1
Cluster A2
```

而不是每个 Enemy。

------------------------------------------------------------------------

# 9. Split 的核心判定

每个成员不需要执行完整 RVO。

可以使用非常廉价的分类：

``` text
成员当前位置
+
Cluster 前进方向
+
障碍边界 / 拐角
+
左绕预计 Cost
+
右绕预计 Cost
```

得到：

``` text
member.routeSide = LEFT
```

或者：

``` text
member.routeSide = RIGHT
```

然后：

``` text
LEFT members  → Child Cluster A
RIGHT members → Child Cluster B
```

形成类似水流撞击石头后的自然分流。

------------------------------------------------------------------------

# 10. 绕过障碍后的 Re-Merge

当两个 Cluster：

-   空间重新接近；
-   Flow Field 方向一致；
-   移动方向一致；
-   速度接近；
-   当前不再被障碍隔开；

则允许重新 Merge。

视觉目标：

``` text
        障碍
      ███████
     ↙       ↘

Cluster A   Cluster B
     ↘       ↙
        Merge
          ↓
      Cluster C
```

即：

> 怪潮分流 → 绕过障碍 → 汇流。

------------------------------------------------------------------------

# 11. 必须使用 Hysteresis 防止 Cluster 抖动

禁止：

``` text
Frame 1 → Merge
Frame 2 → Split
Frame 3 → Merge
Frame 4 → Split
```

建议 Merge / Split 使用不同阈值。

例如：

``` text
MergeDistance < 100
SplitDistance > 160
```

并增加时间确认：

``` text
满足 Merge 条件持续 0.2～0.5 秒
→ Merge

满足 Split 条件持续 0.3～0.8 秒
→ Split
```

具体值后续压测。

核心原则：

> **Cluster 状态变化必须具有迟滞，不允许边界条件下每帧震荡。**

------------------------------------------------------------------------

# 12. Near Field：靠近玩家恢复 Independent Agent

Cluster 不是全程存在。

当 Enemy 靠近玩家、进入攻击区域或者进入高冲突区域后：

``` text
Cluster
   ↓
逐渐拆小
   ↓
Independent Agent
   ↓
Existing RVO / ORCA
```

例如：

``` text
远距离：

[20 Enemy]
    ↓
1 Cluster


中距离：

[8 Enemy] [6 Enemy] [6 Enemy]
    ↓        ↓        ↓
Small Clusters


近距离：

● ● ● ● ● ●
↓ ↓ ↓ ↓ ↓ ↓
Independent Agents
```

RVO 只处理：

> **玩家附近真正需要高质量局部互相避让的 Enemy。**

------------------------------------------------------------------------

# 13. 推荐三级 Navigation LOD

## Level A：Far Field

``` text
Flow Field
+
Large Cluster
+
Cluster Obstacle Avoidance
```

特点：

-   不运行 Agent RVO；
-   Cluster Tick 可低频；
-   允许较大程度重叠；
-   主要追求整体怪潮运动。

------------------------------------------------------------------------

## Level B：Middle Field

``` text
Flow Field
+
Small Cluster
+
Cheap Separation
+
Cluster Obstacle Avoidance
```

特点：

-   Cluster 更小；
-   成员局部位置更重要；
-   可适当提高 Tick。

------------------------------------------------------------------------

## Level C：Near Field

``` text
Flow Field
+
Independent Agent
+
Existing RVO
+
Local Obstacle Avoidance
```

特点：

-   高精度；
-   处理玩家周围拥挤；
-   攻击站位；
-   Agent ↔ Agent 避让。

------------------------------------------------------------------------

# 14. 时间 LOD

不同区域无需相同更新频率。

示意：

``` text
Far Cluster       5～10 Hz
Middle Cluster   10～20 Hz
Near RVO Agent   20～30 Hz
Render               60 FPS
```

Movement 可以持续插值，不要求 Navigation Decision 与 Render 同帧率。

------------------------------------------------------------------------

# 15. 与现有 Flow Field 的关系

**Flow Field 不应该被替换。**

它负责：

> Enemy / Cluster 最终应该朝哪里前进。

Dynamic Cluster 负责：

> 哪些 Enemy 当前可以共享导航决策。

Cluster Avoidance 负责：

> 这一团怪遇到障碍应该怎么分流。

RVO 负责：

> 玩家附近的独立 Enemy 如何精细互相避让。

因此：

``` text
Flow Field
    ↓
Preferred Global Direction
    ↓
Dynamic Cluster
    ↓
Cluster Obstacle Decision
    ↓
Local Separation / Near RVO
    ↓
Final Velocity
```

------------------------------------------------------------------------

# 16. 与现有 RVO 的关系

## 不删除现有 RVO

现有 RVO 应重新定义为：

``` text
Near-Field Local Avoidance
```

而不是：

``` text
Global Enemy Avoidance System
```

第一阶段实施时甚至可以：

``` text
Flow Field
    ↓
Cluster System
    ↓
Preferred Velocity
    ↓
Existing RVO
    ↓
Final Velocity
```

先验证 Cluster 行为。

验证成功后再逐步：

``` text
Far Field
RVO OFF

Middle Field
RVO OFF / Simplified

Near Field
RVO ON
```

这样可以避免一次性推翻现有可运行系统。

------------------------------------------------------------------------

# 17. Spatial Hash / Grid

Dynamic Cluster、Separation、Near-field Agent 查询都不应该：

``` text
Enemy A
→ 检查另外 799 个 Enemy
```

应该统一使用 Spatial Hash / Grid。

例如：

``` text
┌────┬────┬────┐
│ 3  │ 6  │ 2  │
├────┼────┼────┤
│ 5  │ A  │ 7  │
├────┼────┼────┤
│ 1  │ 4  │ 3  │
└────┴────┴────┘
```

Agent A 只查询：

-   当前 Cell；
-   周围相邻 Cell。

Dynamic Cluster 的 Merge Candidate 也从空间索引中获取。

------------------------------------------------------------------------

# 18. 期望性能结构

假设：

``` text
Total Enemy = 800
```

理想状态可能变成：

``` text
500 Far Enemies
→ 25～40 Large Clusters

200 Middle Enemies
→ 20～30 Small Clusters

100 Near Enemies
→ 100 Independent RVO Agents
```

最终：

``` text
800 Render Entities
800 Combat Entities

但只有：

约 50～70 Cluster Navigation Objects
+
约 100 High Precision RVO Agents
```

实际数量必须由运行时动态决定，这里仅表示目标方向。

------------------------------------------------------------------------

# 19. 视觉目标

最终怪潮应该表现为：

``` text
                  Player
                    ★

               ● ● ● ●
             ● ● ● ● ●
               ↑
          Independent Agents


──────────────────────────


          ●●●●●●
       ●●●●●●●●●
             ↓

          ███████
       ↙  █     █  ↘
     ●●●  ███████  ●●●
       ↘             ↙
          ●●●●●●

       Dynamic Crowd Flow
```

玩家应该感受到：

-   怪物形成潮水；
-   怪潮撞上树林/遗迹会自然分流；
-   绕过障碍以后重新汇聚；
-   玩家高速移动时怪潮重新调整；
-   两面、三面怪群可以形成包抄；
-   玩家附近怪物恢复明显的个体行为；
-   不出现大量怪物完全堆叠成一个点；
-   不要求每只远距离怪物拥有完美独立避障。

------------------------------------------------------------------------

# 20. 第一阶段实施要求

**第一阶段不要直接重写现有 RVO。**

Codex 首先应：

1.  阅读当前 Flow Field、Enemy Movement、RVO、Obstacle、Spatial Query
    相关代码；
2.  画出当前 Enemy Navigation 数据流；
3.  找出 Dynamic Cluster 最合理的插入位置；
4.  判断现有 Spatial Grid 是否可以复用；
5.  判断障碍物数据是否足够支持 Cluster 左/右绕行；
6.  设计 ClusterManager；
7.  设计 Cluster 数据结构；
8.  设计 Merge / Split / Re-Merge 状态机；
9.  设计 Near / Middle / Far Navigation LOD；
10. 明确哪些逻辑继续复用现有 RVO。

**在完成架构分析前，不进行大规模代码重构。**

------------------------------------------------------------------------

# 21. 建议模块

可考虑：

``` text
CrowdNavigationSystem
│
├── CrowdSpatialGrid
│
├── CrowdClusterManager
│
├── CrowdCluster
│
├── ClusterFormation
│
├── ClusterNavigation
│
├── ClusterObstacleAvoidance
│
├── ClusterSplitMerge
│
├── CrowdNavigationLOD
│
└── NearFieldAvoidanceAdapter
        ↓
     Existing RVO
```

名称可根据现有项目规范调整。

------------------------------------------------------------------------

# 22. 第一阶段必须记录的性能指标

测试：

``` text
100 Enemy
300 Enemy
500 Enemy
800 Enemy
```

至少记录：

``` text
FPS
Frame Time
Navigation CPU Time
RVO CPU Time
Cluster CPU Time
Spatial Query Time
Active Cluster Count
Average Cluster Size
Active RVO Agent Count
Neighbor Query Count
Obstacle Query Count
Merge Count / sec
Split Count / sec
```

尤其关注：

``` text
Active RVO Agent Count
```

目标是随着总 Enemy 数量上升：

> **RVO Agent 数量不要近似线性增长到 Enemy 总数。**

------------------------------------------------------------------------

# 23. A/B 测试

必须保留开关：

``` text
CrowdMode = Legacy
```

以及：

``` text
CrowdMode = HybridCluster
```

同一地图、同一随机种子、同一怪物数量进行：

``` text
Legacy:
Flow Field + Full RVO

VS

Hybrid:
Flow Field
+ Dynamic Cluster
+ Cluster Avoidance
+ Near-field RVO
```

比较：

-   FPS；
-   CPU ms；
-   RVO ms；
-   Navigation ms；
-   卡顿峰值；
-   怪物重叠程度；
-   怪潮视觉自然程度；
-   障碍分流效果；
-   玩家高速拉扯时的稳定性。

------------------------------------------------------------------------

# 24. 成功标准

本系统最终追求的不是：

> 800 个 Agent 都获得最精确的物理避障。

而是：

> **300～800+ 个 Enemy
> 在玩家视觉上形成自然、连续、类似流体的怪潮；能够围绕障碍分流和汇流；玩家附近保持足够可靠的独立避障与战斗行为，同时将高成本
> Agent 级避障限制在真正需要的局部区域。**

最终架构原则：

``` text
Global Direction
      =
  Flow Field

Crowd Structure
      =
Dynamic Cluster

Macro Avoidance
      =
Cluster Navigation

Micro Separation
      =
Cheap Separation

High Precision Avoidance
      =
Near-field RVO
```

------------------------------------------------------------------------

## 给 Codex 的一句话总结

> **Do not optimize the current system by making 800 RVO agents cheaper.
> Redesign the navigation hierarchy so that far-field enemies behave
> like a fluid through dynamic clusters, while only near-field enemies
> behave as independent high-precision agents. Preserve the existing
> Flow Field and RVO systems, but change their responsibilities rather
> than replacing them outright.**
