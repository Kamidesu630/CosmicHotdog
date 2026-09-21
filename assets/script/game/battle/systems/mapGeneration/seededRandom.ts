/** 确定性随机数生成器 */
export class SeededRandom {
    /** 当前随机状态 */
    private _state: number;

    constructor(seed: number) {
        this._state = seed >>> 0;
    }

    /** 返回左闭右开区间 [0, 1) 内的随机数 */
    public next() {
        this._state = (this._state + 0x6D2B79F5) | 0;
        /** 当前轮次的混合值 */
        let value = Math.imul(this._state ^ (this._state >>> 15), 1 | this._state);
        value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    }

    /** 返回左闭右开区间 [min, max) 内的随机数 */
    public range(min: number, max: number) {
        return min + (max - min) * this.next();
    }

    /** 返回左闭右开整数区间 [min, max) 内的随机整数 */
    public rangeInt(min: number, max: number) {
        return Math.floor(this.range(min, max));
    }

    /** 从非空数组中确定性选择一个元素 */
    public pick<T>(itemList: readonly T[]) {
        if (itemList.length === 0) {
            throw new Error('[SeededRandom] 无法从空数组中选择元素');
        }
        return itemList[this.rangeInt(0, itemList.length)];
    }
}

/** 根据基础 Seed 和标签生成稳定的派生 Seed */
export function deriveSeed(seed: number, label: string) {
    /** FNV-1a 哈希状态 */
    let hash = 2166136261;
    /** 无符号基础 Seed */
    const unsignedSeed = seed >>> 0;
    for (let byteIndex = 0; byteIndex < 4; byteIndex++) {
        hash ^= (unsignedSeed >>> (byteIndex * 8)) & 0xFF;
        hash = Math.imul(hash, 16777619);
    }
    for (let charIndex = 0; charIndex < label.length; charIndex++) {
        /** 当前标签字符编码 */
        const charCode = label.charCodeAt(charIndex);
        hash ^= charCode & 0xFF;
        hash = Math.imul(hash, 16777619);
        hash ^= charCode >>> 8;
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

/** 根据基础 Seed 和多个数字参数生成稳定派生 Seed */
export function deriveSeedFromNumbers(seed: number, ...valueList: number[]) {
    /** FNV-1a 哈希状态 */
    let hash = 2166136261;
    /** 全部哈希数字 */
    const numberList = [seed, ...valueList];
    for (let valueIndex = 0; valueIndex < numberList.length; valueIndex++) {
        /** 当前无符号数字 */
        const value = numberList[valueIndex] >>> 0;
        for (let byteIndex = 0; byteIndex < 4; byteIndex++) {
            hash ^= (value >>> (byteIndex * 8)) & 0xFF;
            hash = Math.imul(hash, 16777619);
        }
    }
    return hash >>> 0;
}
