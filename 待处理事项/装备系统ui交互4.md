装备系统优化迭代下；
itemIcon通用物品图标新增type节点，装备类物品需要显示该type；type/bg/icon为图标对应的是icon_item_type_1~6；分别为“头、衣服、鞋子、武器、项链、护符”
bg需用根据品级动态替换为bg_item_type_1~6，

equipWindow新增name

name/txt为对应角色名称，layout/start_1为对应星级，角色目前默认是5级，所以初始化需要克隆5个星星，角色已经进阶多少级则点亮多少颗星星star_1/img_2显示则为点亮星星；

mainContent_2/新增列表title/layout/type_1~5，分别为全部、武器、防具、饰品、排序；
type_1/img_dis为常态，选中某个类别后，对应按钮的img_nor显示，其他按钮的熄灭，这是唯一；选定后，装备根据类别进行筛选，隐藏排除的装备；type_5为排序，逻辑是点击后显示btn/list，list带有type_1、type_2、type_3三个按钮，1为按等级排列，默认选定为升序，再次选定则为降序；2为按品级排序，默认也是升序，再次选定则为降序；3为默认，逻辑是按部位排序，即将手部、脚部、头、衣服、鞋子、武器、项链、护符进行排序，排序规则为部位品级升序，再次选定则为品级降序；选定后type_5/btn/txt改为对应选定的排序模式；

选定后隐藏list，如果不选择按钮，点击该按钮外的其他触摸事件也隐藏list；
list列表展开是arrow x轴缩放为-1，收起为1

节点获取方式采用this.views['left'].getChildByName('equip_1')；类似这样的形式，不改节点名称


补充内容2：
sceleHeroRoot追加两个节点right/btn  left/btn，除了点击头像直接切换人物外，点击这两个按钮也可以切换人物