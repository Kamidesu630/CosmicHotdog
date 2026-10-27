'use strict';

// This file is bundled into 一键转化.exe. Keep the plugin import static so the
// packager can include its Excel conversion logic and xlsx dependency.
const fs = require('fs');
const path = require('path');
const plugin = require('../extensions/excel-to-json-plugin/dist/main.cjs');

const configDirectory = process.pkg ? path.dirname(process.execPath) : __dirname;
const outputDirectory = path.join(configDirectory, 'gameConfig');
let successCount = 0;
let failureCount = 0;

global.Editor = {
    Dialog: {
        info: (_title, message) => {
            successCount += 1;
            console.log(`[OK] ${message}`);
        },
        warn: (title, message) => console.warn(`[WARN] ${title}: ${message || ''}`),
        error: (title, message) => {
            failureCount += 1;
            console.error(`[ERROR] ${title}: ${message || ''}`);
        },
    },
};

function findExcelFiles(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            return entry.name === 'gameConfig' ? [] : findExcelFiles(entryPath);
        }
        return entry.isFile() && /\.xlsx?$/i.test(entry.name) ? [entryPath] : [];
    });
}

function main() {
    const excelFiles = findExcelFiles(configDirectory);
    if (excelFiles.length === 0) {
        throw new Error('No .xls or .xlsx files were found.');
    }

    fs.mkdirSync(outputDirectory, { recursive: true });
    const convert = plugin.methods && plugin.methods['convert-files'];
    if (typeof convert !== 'function') {
        throw new Error('The plugin does not provide a convert-files method.');
    }

    console.log(`Found ${excelFiles.length} workbook(s). Output: ${outputDirectory}`);
    convert({ files: excelFiles, outputPath: outputDirectory, generateTypes: false });
    console.log(`Finished. Succeeded: ${successCount}; failed: ${failureCount}.`);
    if (failureCount > 0) process.exitCode = 1;
}

try {
    main();
} catch (error) {
    console.error(`[ERROR] ${error.message}`);
    process.exitCode = 1;
}
