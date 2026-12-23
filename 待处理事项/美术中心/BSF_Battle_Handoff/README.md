# 生化特工队 · 局内 HUD 和设置

打开 Preview.html 可离线操作。右上暂停打开设置，右上叉号返回。底部黄色箭头切换技能栏。技能布局直接点选左侧或右侧。自动移动和自动技能可单独切换。背包、释放、存档和放弃仅演示入口或确认，不产生真实业务结果。场景是预览用示意图，正式资源不替换地图或人物。

## 文件与拼装

- Pages/06_HUD 与 Pages/07_Settings 按界面存放透明切图。00_ 开头是最终效果图，导入时排除。Preview 下 HUD、Expanded、Settings 为透明合成对照，Mock 为示意底图，Left 与 Alternate 为切换后的例图。
- Layouts/HUD.json 与 HUD_Expanded.json 任选其一作为战斗层。设置弹出时在当前战斗层上叠加 Settings.json，包含全屏半透明遮罩。布局文件路径相对 Pages，按 layers 顺序由后往前绘制。两个文件夹里的 panel 使用各自资源路径。
- 基准为 750 × 1334。图片左上为 (x,y)，显示大小 w × h。Canvas 中心原点时，图片中心位置 (x+w/2−375,667−y−h/2)。文字为中心坐标，粗体思源黑体或项目现有中文字体，stroke 为深色描边全宽。slice 非零时四边使用此像素值九宫格拉伸，保留 PNG 透明边距。异形屏按安全区调整四边锚点，遮罩铺满。
- UI 数字由 Label 实时绑定。balance、mission、progress、level、uid 与 ownedLevel 取自现有游戏。xpFill 按真实经验比例裁切，显示区域从 x=231 起，满宽 375。12 个格子用 slot0 至 slot11，owned 和 ownedLevel 是一个示例占位。三枚技能图标使用主界面已有军事技能，实际按技能 ID 更换。
- skill0、skill1 各自包含底框、图标、遮罩、环和倒计时。radial 为从顶部顺时针绘制的剩余比例，可用 Sprite FILLED RADIAL 或扇形遮罩。就绪时隐藏 Mask、CD、Time。support 为六角主动技能。
- 开启自动控制后将对应 tile 替换为 tile_on 并显示 Led，文字高亮。切换技能侧时仅移动 support、skill0、skill1 的所有子层。位置镜像，图形和数字保持正向。
- 前四行开关使用 switch_on、switch_off，文字中心分别在 x=483、563。音效、音乐、震动显示开关，摇杆显示自动或手动。布局使用 side_left、side_right，选中项用深色字。仅选择另一侧时触发 toggleSetting('skillSide')。默认摇杆与自动移动联动，可以关闭。

## 接入与验证

交互状态及回调见 Code/Integration.md 和 BattleState.ts。预览使用同一状态模块。接入时将演示中的二次确认绑定原项目弹窗。请用项目自己的存档、音频、震动及战斗接口。示例值与冷却数字为静态样本。交付内容不含 Cocos 场景或预制体，未经 Creator 真机验证。
