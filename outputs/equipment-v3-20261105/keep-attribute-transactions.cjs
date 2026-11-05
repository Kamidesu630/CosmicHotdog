/** 移除新增但不需要的属性封装，复用项目现有来源事务。 */
const fs = require('node:fs');
const file = 'assets/script/game/battle/attribute/characterAttributeState.ts';
let source = fs.readFileSync(file, 'utf8');
const begin = source.indexOf('    /** 换装时整体替换套装常驻属性');
const finish = source.indexOf('    /** 当前临时效果已经由效果系统', begin);
if (begin < 0 || finish < 0) throw new Error('属性来源边界不存在');
source = source.slice(0, begin) + source.slice(finish);
fs.writeFileSync(file, source, 'utf8');
const testFile = 'scripts/battleEquipmentSession.test.cjs';
let tests = fs.readFileSync(testFile, 'utf8').replaceAll('getSlotInstances(1)[3]', 'getSlotInstances(1)[0]');
const testBegin = tests.indexOf("test('换装只替换装备和套装属性来源");
const testFinish = tests.indexOf("test('局内装备图标", testBegin);
tests = tests.slice(0, testBegin) + tests.slice(testFinish);
fs.writeFileSync(testFile, tests, 'utf8');
