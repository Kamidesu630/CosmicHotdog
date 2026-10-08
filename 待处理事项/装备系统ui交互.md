新增装备系统界面：
界面预制体名称为equipWindow，对应界面脚本逻辑为：equipWindow
battleHero战斗角色预览，结构与heroWindow选择界面一致，根据sceleHeroRoot选定的角色动态切换；sceleHeroRoot结构与heroWindow一致，逻辑是点击头像及切换角色，每个角色装备的装备互相独立；

新增equip，下辖两个子节点left、right，各自3个子节点，左边equip_1~3右边equip_4~6；equip_1~3分别是头部、服饰、腿部装备；equip_4~6分别是武器、饰品1、饰品2；equip节点grade带有img节点动态替换common/item/img_common_grade_1~5；根据物品表中grade等级，如果是1则替换为img_common_grade_1以此类推；
icon是图标同理也有一个img图片节点，动态替换物品表中的icon字段；level为道具等级，带有一个txt节点，动态修改为物品表中的level字段，格式为Lv.xx；
scele为选定框，点击后选定该物品，再次点击取消；为唯一状态，如果点击equip_1后再次点击equip_2则1灭，2亮；

equipAll为一键装备道具，点击后将玩家所有部位，替换为玩家仓库中持有的同类战力值即物品表中combat字段最大的装备，如果仓库中没有战力大于已装备战力则不替换；
combat为战力值统计，带有一个num子节点，统计玩家携带装备的战力值直接赋值

mainContent_1带有三个子节点heal、attack、details，heal、attack主要修改玩家生命值与对应的攻击力，参数为角色+装备携带后的最后加成；
details下辖一个btn子节点，点击btn按钮后跳转角色选择界面；

mainContent_2为仓库节点mainContent_2/warehouse/view/content/item重点是这个，玩家仓库每有一个道具则克隆一个item节点，并动态修改节点内容，结构与equip节点一致，逻辑同equip节点一致；区别在于equip_1点亮的时候，在点击仓库中的item，如果装备类型一致则两者互相替换如果不一致则equip_1灭item亮，反之如果玩家先点击仓库中的item，在点击equip_1如果装备类型一致则两者互相替换，反之则取消点击，点亮equip_1，item则灭；

节点获取方式采用this.views['left'].getChildByName('equip_1')；类似这样的形式，不改节点名称

实现约定：
- dismantle 暂不处理。
- 装备配置沿用 itemData 表。itemType 依次使用 head、clothing、legs、weapon、accessory；两个饰品槽共用 accessory 类型。
- 图标沿用现有 itemPath 字段（物品运行时的 icon 字段由 itemPath 映射），bundle 指定图标分包。
- 装备配置必须提供 grade（1~5）、level（正整数）、combat（非负数）。itemData 不使用 health、attack 字段计算装备加成。
- 装备的生命值、攻击力加成计算方式待定，当前仅统计装备战力；生命、攻击展示及战斗属性沿用角色基础属性与现有局外养成逻辑。
- 仓库及角色装备写入用户快照 progress.equipment，本地保存与云端同步沿用现有快照链路。旧存档缺少该模块时初始化为空仓库和空槽，不自动发放装备。
- 获得装备入口为 app.userModel.equipment.addItem(物品编号, 数量)，默认数量 1；例如 addItem(506) 获得一件当前配置的武器。
- 同编号的不同装备按独立件数保存。装备只属于仓库或一个角色，同类型换装后原装备返回仓库。一键装备不会从其他角色身上拿装备。
- 换装成功后取消选中。仓库展示项按最大已展示数量复用，关闭窗口后随界面释放。
- 数据规则验证命令：node scripts/equipmentData.test.cjs；类型检查：npm run typecheck。
