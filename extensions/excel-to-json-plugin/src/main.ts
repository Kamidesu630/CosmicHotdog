/**
 * Excel 转换插件主入口
 */

const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

exports.load = function () {
    console.log('[Excel Plugin] Plugin loaded!');
};

exports.unload = function () {
    console.log('[Excel Plugin] Plugin unloaded!');
};

exports.methods = {
    'open-panel': function () {
        console.log('[Excel Plugin] open-panel method called!');

        try {
            // @ts-ignore
            if (Editor && Editor.Panel) {
                // @ts-ignore
                Editor.Panel.open('excel-to-json.excel-panel');
                console.log('[Excel Plugin] Panel opened');
            } else {
                console.error('[Excel Plugin] Editor.Panel not available');
            }
        } catch (error) {
            console.error('[Excel Plugin] Error opening panel:', error);
        }
    },

    'set-output-path': function (path: string) {
        console.log('[Excel Plugin] Setting output path:', path);
    },

    'convert-files': function (data: { files: string[], outputPath: string, generateTypes: boolean }) {
        console.log('[Excel Plugin] Converting files:', data);
        console.log('[Excel Plugin] Files:', data.files);
        console.log('[Excel Plugin] Output path:', data.outputPath);
        console.log('[Excel Plugin] Generate types:', data.generateTypes);

        try {
            const shouldGenerateTypes = data.generateTypes === true;
            convertExcelFiles(data.files, data.outputPath, shouldGenerateTypes);
        } catch (error) {
            console.error('[Excel Plugin] Error converting files:', error);
            // @ts-ignore
            Editor.Dialog.error('转换失败', error.message);
        }
    },

    'open-output-folder': function (outputPath: string) {
        console.log('[Excel Plugin] Opening output folder:', outputPath);

        try {
            const { exec } = require('child_process');
            const resolvedPath = path.resolve(outputPath);

            // 检查路径是否存在
            if (!fs.existsSync(resolvedPath)) {
                // @ts-ignore
                Editor.Dialog.warn('文件夹不存在', `路径 "${resolvedPath}" 不存在`);
                return;
            }

            // 在Windows上使用explorer命令打开文件夹
            if (process.platform === 'win32') {
                // Windows explorer命令，使用不同的处理方式
                exec(`explorer "${resolvedPath}"`, { timeout: 5000 }, (error: any) => {
                    // Windows explorer经常返回非零退出码但实际成功打开
                    // 只有在真正无法执行命令时才显示错误
                    if (error && error.code === 'ENOENT') {
                        console.error('[Excel Plugin] Explorer not found:', error);
                        // @ts-ignore
                        Editor.Dialog.error('打开文件夹失败', '无法找到Windows资源管理器');
                    } else {
                        console.log('[Excel Plugin] Folder opened successfully with explorer');
                    }
                });
            } else {
                // Mac和Linux系统
                const command = process.platform === 'darwin' ?
                    `open "${resolvedPath}"` :
                    `xdg-open "${resolvedPath}"`;

                exec(command, (error: any) => {
                    if (error) {
                        console.error('[Excel Plugin] Error opening folder:', error);
                        // @ts-ignore
                        Editor.Dialog.error('打开文件夹失败', error.message);
                    } else {
                        console.log('[Excel Plugin] Folder opened successfully');
                    }
                });
            }
        } catch (error) {
            console.error('[Excel Plugin] Error opening folder:', error);
            // @ts-ignore
            Editor.Dialog.error('打开文件夹失败', error.message);
        }
    }
};

function convertExcelFiles(files: string[], outputPath: string, generateTypes: boolean) {
    files.forEach(file => {
        try {
            console.log('[Excel Plugin] Processing file:', file);
            const workbook = XLSX.readFile(file);
            const baseName = path.basename(file, path.extname(file));

            // 处理多工作表情况
            const hasMultipleSheets = workbook.SheetNames.length > 1;

            workbook.SheetNames.forEach((sheetName: string) => {
                const worksheet = workbook.Sheets[sheetName];
                // A1 字段固定作为 JSON 索引，字段名称不受限制。
                const keyFieldName = worksheet['A1'].v;
                if (typeof keyFieldName !== 'string' || keyFieldName.trim() === '') {
                    throw new Error(`工作表 ${sheetName} 的 A1 必须填写索引字段名`);
                }
                const rawData = XLSX.utils.sheet_to_json(worksheet, { raw: false });

                // 智能处理Excel数据，转换为键值对对象格式
                const processedData = processExcelData(rawData, keyFieldName);

                // 导出文件直接使用工作表名，避免叠加Excel文件名前缀
                const jsonFileName = `${sheetName}.json`;

                const jsonFilePath = path.join(outputPath, jsonFileName);

                // 确保输出目录存在
                fs.mkdirSync(path.dirname(jsonFilePath), { recursive: true });

                // 写入JSON文件
                fs.writeFileSync(jsonFilePath, JSON.stringify(processedData, null, 2), 'utf8');
                console.log('[Excel Plugin] Generated JSON file:', jsonFilePath);

                // 生成TypeScript类型定义
                if (generateTypes && Object.keys(processedData).length > 0) {
                    generateTypeDefinitionForObject(processedData, outputPath, baseName, sheetName, hasMultipleSheets);
                }
            });

            // @ts-ignore
            Editor.Dialog.info('转换完成', `成功转换文件: ${file}`);

        } catch (error) {
            console.error('[Excel Plugin] Error processing file:', file, error);
            // @ts-ignore
            Editor.Dialog.error('文件转换失败', `处理文件 ${file} 时出错: ${error.message}`);
        }
    });
}

function parseExcelCellValue(value: any, fieldType: any): any {
    if (value === undefined || value === null || value === '') {
        return value;
    }

    const trimmedType = typeof fieldType === 'string' ? fieldType.trim().toLowerCase() : '';

    if (isArrayFieldType(trimmedType)) {
        return parseArrayValueByType(String(value).trim(), trimmedType);
    }

    if (typeof value !== 'string') {
        return value;
    }

    const trimmedValue = value.trim();
    if (trimmedValue === '') {
        return value;
    }

    if (trimmedType === 'number') {
        // 数值字段的解析结果
        const parsedNumber = Number(trimmedValue);
        if (Number.isNaN(parsedNumber)) {
            throw new Error(`数值字段解析失败，原始值: ${value}`);
        }
        return parsedNumber;
    }

    if (trimmedType === 'boolean') {
        // 布尔字段的小写值
        const lowerValue = trimmedValue.toLowerCase();
        if (lowerValue === 'true' || lowerValue === '1') {
            return true;
        }
        if (lowerValue === 'false' || lowerValue === '0') {
            return false;
        }
        throw new Error(`布尔字段解析失败，原始值: ${value}`);
    }

    return value;
}

function isArrayFieldType(fieldType: string): boolean {
    if (fieldType === '') {
        return false;
    }

    if (fieldType.includes('[]')) {
        return true;
    }

    if (fieldType.includes('array')) {
        return true;
    }

    if (fieldType.includes('list')) {
        return true;
    }

    return false;
}

function parseArrayValueByType(value: string, fieldType: string): any[] {
    const parts = splitArrayParts(value);

    if (fieldType.includes('number')) {
        return parts.map((part) => {
            const parsedNumber = Number(part);
            if (Number.isNaN(parsedNumber)) {
                throw new Error(`数组字段数值解析失败，原始值: ${value}`);
            }
            return parsedNumber;
        });
    }

    if (fieldType.includes('boolean')) {
        return parts.map((part) => {
            const lowerPart = part.toLowerCase();
            if (lowerPart === 'true' || lowerPart === '1') {
                return true;
            }
            if (lowerPart === 'false' || lowerPart === '0') {
                return false;
            }
            throw new Error(`数组字段布尔解析失败，原始值: ${value}`);
        });
    }

    return parts;
}

function splitArrayParts(value: string): string[] {
    return value.split(',').map((part) => part.trim()).filter((part) => part !== '');
}

function inferTypeScriptType(value: any): string {
    if (Array.isArray(value)) {
        if (value.length === 0) {
            return 'any[]';
        }

        const itemType = inferTypeScriptType(value[0]);
        return `${itemType}[]`;
    }

    if (typeof value === 'string') {
        return 'string';
    }

    if (typeof value === 'number') {
        return 'number';
    }

    if (typeof value === 'boolean') {
        return 'boolean';
    }

    if (value instanceof Date) {
        return 'Date';
    }

    return 'any';
}

function generateTypeDefinition(jsonData: any[], outputPath: string, baseName: string, sheetName: string, hasMultipleSheets: boolean) {
    try {
        const sampleRow = jsonData[0];
        const interfaceName = hasMultipleSheets ?
            `${toPascalCase(baseName)}${toPascalCase(sheetName)}` :
            toPascalCase(baseName);

        let typeContent = `// Auto-generated TypeScript interface\n\n`;
        typeContent += `export interface ${interfaceName} {\n`;

        Object.keys(sampleRow).forEach(key => {
            const value = sampleRow[key];
            const type = inferTypeScriptType(value);

            // 智能处理属性名：保持有效标识符，转换中文为拼音或使用引号
            const cleanKey = generateValidPropertyName(key);
            typeContent += `  ${cleanKey}: ${type};\n`;
        });

        typeContent += `}\n\n`;
        typeContent += `export type ${interfaceName}Array = ${interfaceName}[];\n`;

        // 确定输出文件名
        const typeFileName = `${sheetName}.d.ts`;
        const typeFilePath = path.join(outputPath, typeFileName);

        fs.writeFileSync(typeFilePath, typeContent, 'utf8');
        console.log('[Excel Plugin] Generated TypeScript types:', typeFilePath);

    } catch (typeError) {
        console.error('[Excel Plugin] Error generating types:', typeError);
    }
}

function generateValidPropertyName(key: string): string {
    // 如果包含中文或特殊字符，使用引号包围
    if (/[^\w$]/.test(key)) {
        return `"${key}"`;
    }

    // 如果以数字开头，添加引号
    if (/^\d/.test(key)) {
        return `"${key}"`;
    }

    // 如果是纯英文数字下划线，直接使用
    return key;
}

function toPascalCase(str: string): string {
    return str.replace(/[^a-zA-Z0-9]/g, ' ')
        .replace(/\b\w/g, l => l.toUpperCase())
        .replace(/\s/g, '');
}

/**
 * 处理Excel数据，将数组转换为键值对对象
 * 表结构约定：
 * 第1行：字段名
 * 第2行：中文注释（不参与转换）
 * 第3行：类型说明（不参与转换）
 * 第4行开始：实际数据
 */
function processExcelData(rawData: any[], keyFieldName: string): Record<string, any> {
    if (!rawData || rawData.length === 0) {
        return {};
    }

    console.log('[Excel Plugin] Processing raw data:', rawData.length, 'rows');

    // 第1行字段名由 sheet_to_json 作为对象键，这里直接使用
    const fieldNames = Object.keys(rawData[0]);
    if (fieldNames.length === 0) {
        return {};
    }

    console.log('[Excel Plugin] Using KEY field:', keyFieldName);

    const typeRow = rawData[1];
    const fieldTypeMap: Record<string, string> = {};

    if (typeRow) {
        fieldNames.forEach(fieldName => {
            const fieldTypeValue = typeRow[fieldName];
            if (typeof fieldTypeValue === 'string' && fieldTypeValue.trim() !== '') {
                fieldTypeMap[fieldName] = fieldTypeValue.trim();
            }
        });
    }

    // 过滤数据行：跳过中文注释和类型说明，只处理实际数据
    const dataRows = rawData.filter((row, index) => {
        if (index < 2) return false; // 跳过第2行中文注释和第3行类型说明

        const keyValue = row[keyFieldName];
        // 检查KEY值是否为有效的数据ID（数字）
        return keyValue !== undefined && keyValue !== null &&
            !isNaN(Number(keyValue)) && keyValue !== '';
    });

    console.log('[Excel Plugin] Found data rows:', dataRows.length);

    const result: Record<string, any> = {};

    dataRows.forEach(row => {
        const keyValue = row[keyFieldName];
        if (keyValue === undefined || keyValue === null) return;
        if (Object.prototype.hasOwnProperty.call(result, keyValue)) {
            throw new Error(`索引字段 ${keyFieldName} 存在重复值: ${keyValue}`);
        }

        const dataObject: Record<string, any> = {};

        // 使用字段名直接作为导出字段
        fieldNames.forEach(fieldName => {
            const value = row[fieldName];

            // 跳过KEY字段，因为它已经作为对象的键
            if (fieldName === keyFieldName) return;

            // 添加到数据对象
            if (value !== undefined && value !== null && value !== '') {
                dataObject[fieldName] = parseExcelCellValue(value, fieldTypeMap[fieldName]);
            }
        });

        result[keyValue] = dataObject;
    });

    console.log('[Excel Plugin] Generated object with keys:', Object.keys(result));
    return result;
}

/**
 * 为对象格式数据生成TypeScript类型定义
 */
function generateTypeDefinitionForObject(data: Record<string, any>, outputPath: string, baseName: string, sheetName: string, hasMultipleSheets: boolean) {
    try {
        const keys = Object.keys(data);
        if (keys.length === 0) return;

        const sampleObject = data[keys[0]];
        const interfaceName = hasMultipleSheets ?
            `${toPascalCase(baseName)}${toPascalCase(sheetName)}` :
            toPascalCase(baseName);

        let typeContent = `// Auto-generated TypeScript interface for object-format data\n\n`;

        // 数据项接口
        typeContent += `export interface ${interfaceName}Item {\n`;

        Object.keys(sampleObject).forEach(key => {
            const value = sampleObject[key];
            const type = inferTypeScriptType(value);

            const cleanKey = generateValidPropertyName(key);
            typeContent += `  ${cleanKey}: ${type};\n`;
        });

        typeContent += `}\n\n`;

        // 整个数据集合接口
        typeContent += `export interface ${interfaceName}Data {\n`;
        typeContent += `  [key: string]: ${interfaceName}Item;\n`;
        typeContent += `}\n\n`;

        // 类型别名
        typeContent += `export type ${interfaceName} = ${interfaceName}Data;\n`;

        // 确定输出文件名
        const typeFileName = `${sheetName}.d.ts`;
        const typeFilePath = path.join(outputPath, typeFileName);

        fs.writeFileSync(typeFilePath, typeContent, 'utf8');
        console.log('[Excel Plugin] Generated TypeScript types for object format:', typeFilePath);

    } catch (typeError) {
        console.error('[Excel Plugin] Error generating object types:', typeError);
    }
}
