const zipSignatureLocal = 0x04034b50; // ZIP 本地文件头标记
const zipSignatureCentral = 0x02014b50; // ZIP 中央目录标记
const zipSignatureEnd = 0x06054b50; // ZIP 结束标记

/** 构建关卡数据压缩包。 */
export function buildZipBlob(fileMap: { [fileName: string]: string }): Blob {
    const encoder = new TextEncoder(); // 文本编码器
    const fileNames = Object.keys(fileMap).sort((a, b) => a.localeCompare(b)); // 需要打包的文件名
    const localChunks: Uint8Array[] = []; // 本地文件头与数据块
    const centralChunks: Uint8Array[] = []; // 中央目录块
    let offset = 0; // 本地文件头偏移量累计值

    for (let i = 0; i < fileNames.length; i++) {
        const fileName = fileNames[i]; // 当前文件名
        const nameBytes = encoder.encode(fileName); // 文件名字节
        const dataBytes = encoder.encode(fileMap[fileName] || ""); // 文件内容字节
        const crc = crc32(dataBytes); // 文件内容 CRC32

        const localHeader = createLocalHeader(nameBytes, dataBytes.length, crc); // 本地文件头
        localChunks.push(localHeader, dataBytes);

        const centralHeader = createCentralHeader(nameBytes, dataBytes.length, crc, offset); // 中央目录头
        centralChunks.push(centralHeader);

        offset += localHeader.length + dataBytes.length;
    }

    const centralSize = sumChunkSize(centralChunks); // 中央目录大小
    const endRecord = createEndRecord(fileNames.length, centralSize, offset); // ZIP 结束记录

    const totalSize = offset + centralSize + endRecord.length; // 输出总长度
    const output = new Uint8Array(totalSize); // ZIP 输出缓冲
    let cursor = 0; // 写入游标

    cursor = writeChunks(output, localChunks, cursor);
    cursor = writeChunks(output, centralChunks, cursor);
    writeChunks(output, [endRecord], cursor);

    return new Blob([output], { type: "application/zip" });
}

function createLocalHeader(fileName: Uint8Array, dataSize: number, crc: number): Uint8Array {
    const buffer = new ArrayBuffer(30 + fileName.length); // 本地文件头缓冲
    const view = new DataView(buffer); // 数据视图
    let offset = 0; // 写入偏移

    offset = writeUint32(view, offset, zipSignatureLocal);
    offset = writeUint16(view, offset, 20);
    offset = writeUint16(view, offset, 0);
    offset = writeUint16(view, offset, 0);
    offset = writeUint16(view, offset, 0);
    offset = writeUint16(view, offset, 0);
    offset = writeUint32(view, offset, crc);
    offset = writeUint32(view, offset, dataSize);
    offset = writeUint32(view, offset, dataSize);
    offset = writeUint16(view, offset, fileName.length);
    offset = writeUint16(view, offset, 0);

    new Uint8Array(buffer, offset).set(fileName);
    return new Uint8Array(buffer);
}

function createCentralHeader(
    fileName: Uint8Array,
    dataSize: number,
    crc: number,
    localOffset: number,
): Uint8Array {
    const buffer = new ArrayBuffer(46 + fileName.length); // 中央目录头缓冲
    const view = new DataView(buffer); // 数据视图
    let offset = 0; // 写入偏移

    offset = writeUint32(view, offset, zipSignatureCentral);
    offset = writeUint16(view, offset, 20);
    offset = writeUint16(view, offset, 20);
    offset = writeUint16(view, offset, 0);
    offset = writeUint16(view, offset, 0);
    offset = writeUint16(view, offset, 0);
    offset = writeUint16(view, offset, 0);
    offset = writeUint32(view, offset, crc);
    offset = writeUint32(view, offset, dataSize);
    offset = writeUint32(view, offset, dataSize);
    offset = writeUint16(view, offset, fileName.length);
    offset = writeUint16(view, offset, 0);
    offset = writeUint16(view, offset, 0);
    offset = writeUint16(view, offset, 0);
    offset = writeUint16(view, offset, 0);
    offset = writeUint32(view, offset, 0);
    offset = writeUint32(view, offset, localOffset);

    new Uint8Array(buffer, offset).set(fileName);
    return new Uint8Array(buffer);
}

function createEndRecord(fileCount: number, centralSize: number, centralOffset: number): Uint8Array {
    const buffer = new ArrayBuffer(22); // 结束记录缓冲
    const view = new DataView(buffer); // 数据视图
    let offset = 0; // 写入偏移

    offset = writeUint32(view, offset, zipSignatureEnd);
    offset = writeUint16(view, offset, 0);
    offset = writeUint16(view, offset, 0);
    offset = writeUint16(view, offset, fileCount);
    offset = writeUint16(view, offset, fileCount);
    offset = writeUint32(view, offset, centralSize);
    offset = writeUint32(view, offset, centralOffset);
    writeUint16(view, offset, 0);

    return new Uint8Array(buffer);
}

function writeUint16(view: DataView, offset: number, value: number): number {
    view.setUint16(offset, value, true);
    return offset + 2;
}

function writeUint32(view: DataView, offset: number, value: number): number {
    view.setUint32(offset, value >>> 0, true);
    return offset + 4;
}

function writeChunks(target: Uint8Array, chunks: Uint8Array[], start: number): number {
    let offset = start; // 当前写入偏移
    for (let i = 0; i < chunks.length; i++) {
        target.set(chunks[i], offset);
        offset += chunks[i].length;
    }
    return offset;
}

function sumChunkSize(chunks: Uint8Array[]): number {
    let total = 0; // 总长度
    for (let i = 0; i < chunks.length; i++) {
        total += chunks[i].length;
    }
    return total;
}

function crc32(data: Uint8Array): number {
    let crc = 0xffffffff; // CRC 初始值
    for (let i = 0; i < data.length; i++) {
        const byte = data[i]; // 当前字节
        crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
    }
    return (crc ^ 0xffffffff) >>> 0;
}

const CRC_TABLE = (() => {
    const table = new Uint32Array(256); // CRC 查找表
    for (let i = 0; i < table.length; i++) {
        let value = i; // 当前 CRC 值
        for (let j = 0; j < 8; j++) {
            if ((value & 1) === 1) {
                value = 0xedb88320 ^ (value >>> 1);
            }
            else {
                value >>>= 1;
            }
        }
        table[i] = value >>> 0;
    }
    return table;
})();
