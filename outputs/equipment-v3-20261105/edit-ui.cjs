/** 局内与局外界面共用装备数据访问入口，保留既有布局。 */
const fs = require('node:fs');
for (const file of ['assets/script/game/window/equipWindow.ts', 'assets/script/game/window/equipPopWindow.ts']) {
    let source = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    source = source.replaceAll('app.userModel.equipment', 'this.equipment');
    fs.writeFileSync(file, source, 'utf8');
}
