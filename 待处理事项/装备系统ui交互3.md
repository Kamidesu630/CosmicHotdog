装备系统交互优化3：
equipmentPowerPanel内容取消掉
调整为套装效果槽 新增equipmentSetData，equipmentData也新增对应的effectKey等内容

stats_2/stats_1槽位，该系列装备有多少个套装效果克隆多少个槽位
stats_1/txt对应的equipmentSetData配置表中effectDesc字段；

套装效果对应组合满足条件激活后对应的txt文本颜色为00E0FF；
未激活状态为444444


节点获取方式采用this.views['left'].getChildByName('equip_1')；类似这样的形式，不改节点名称

先处理ui内容，暂时不处理套装实际生效内容


补充内容v1：
套装效果的txt，达到上限会自动换行 文本高度会 + 行高，需要将父节点stats_1也需要加一次行高，预计19个字符左右为一行

补充内容v2：
stats_2/title/txt；调整为富文本，
结构为 “套装效果 · XXXX套装名称 ” 全文吧加粗，2黑描边，套装效果为白色，套装名称为00E0FF，对应的套装名称即为equipmentSetData配置表中setName字段