const fs = require('node:fs');
/** 新增词条配置与两处正式配置，统一写为无字节序标记的UTF-8。 */
const addition = JSON.parse(fs.readFileSync('outputs/instant-heal-20261030/instant-row.json', 'utf8'));
for (const target of ['配置表_程序/gameConfig/optionData.json', 'assets/res/gameConfig/optionData.json']) {
    const config = JSON.parse(fs.readFileSync(target, 'utf8').replace(/^\uFEFF/, ''));
    config[addition.rowId] = addition.row;
    fs.writeFileSync(target, JSON.stringify(config, null, 2) + '\n', 'utf8');
}
