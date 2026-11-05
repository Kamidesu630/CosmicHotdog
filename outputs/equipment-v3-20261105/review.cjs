/** 检查所有变更文本的UTF-8与新增代码约束，不改写文件。 */
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
/** 已跟踪的本次变更文本及新增专项测试。 */
const files = execFileSync('git', ['-c', 'core.quotepath=false', 'diff', '--name-only'], {encoding:'utf8'}).trim().split('\n').filter(file => /\.(ts|cjs|json|md)$/.test(file));
files.push('scripts/battleEquipmentSession.test.cjs');
for (const file of files) {
    const text = new TextDecoder('utf-8', {fatal:true}).decode(fs.readFileSync(file));
    if (text.includes('\uFFFD')) throw new Error('发现乱码替代符：' + file);
}
/** 只检查本次新增行，旧文件已有写法不做无关批量重构。 */
const diff = execFileSync('git', ['diff', '--unified=0', '--', 'assets/script'], {encoding:'utf8'});
const added = diff.split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++'));
if (added.some(line => line.includes('?.') || line.includes('@property'))) throw new Error('新增代码包含禁止写法');
console.log(JSON.stringify({utf8Files:files.length,addedCodeLines:added.length,optionalChainingAdded:false,propertyAdded:false}));
