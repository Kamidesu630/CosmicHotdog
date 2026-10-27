'use strict';
/** 读取正式源码 */
const fs = require('node:fs');
/** 定位项目文件 */
const path = require('node:path');
/** 项目锁定编译器 */
const ts = require('typescript');
/** 项目根目录 */
const root = path.resolve(__dirname, '../..');
/** 隔离引擎的二维向量计算 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z = 0) {
        if (typeof x === 'object') { this.x = x.x; this.y = x.y; this.z = x.z; }
        else { this.x = x; this.y = y; this.z = z; }
        return this;
    }
    clone() { return new Vec3(this.x, this.y, this.z); }
    lengthSqr() { return this.x * this.x + this.y * this.y + this.z * this.z; }
    length() { return Math.sqrt(this.lengthSqr()); }
    normalize() { /** 当前向量长度。 */ const length = this.length(); if (length > 0) this.multiplyScalar(1 / length); return this; }
    multiplyScalar(value) { this.x *= value; this.y *= value; this.z *= value; return this; }
    add(value) { this.x += value.x; this.y += value.y; this.z += value.z; return this; }
    subtract(value) { this.x -= value.x; this.y -= value.y; this.z -= value.z; return this; }
    static subtract(out, left, right) { return out.set(left.x - right.x, left.y - right.y, left.z - right.z); }
    static add(out, left, right) { return out.set(left.x + right.x, left.y + right.y, left.z + right.z); }
    static distance(left, right) { return Math.sqrt(Vec3.squaredDistance(left, right)); }
    static squaredDistance(left, right) { return (left.x - right.x) ** 2 + (left.y - right.y) ** 2 + (left.z - right.z) ** 2; }
    static dot(left, right) { return left.x * right.x + left.y * right.y + left.z * right.z; }
}

function createBullet(direction, bounce = true, count = 3, width = 600, height = 600) {
    /** 已结算的线段 */
    const segments = [];
    /** 同一敌人的命中次数 */
    let hits = 0;
    /** 仅隔离图形与调度基类 */
    class BulletBase {
        constructor() { this.views = { img: { active: false } }; this._isPaused = false; this.projectileVisualScale = 1; }
        registerProjectileFrameTask() {}
        unregisterProjectileFrameTask() {}
        _syncBulletAnimationPauseState() {}
        applyDamageToRuntime() { hits++; }
    }
    /** 战斗相机及其世界坐标 */
    const camera = { orthoHeight: 300, node: { getWorldPosition: out => out.set(0, 0, 0) } };
    /** 相机与命中查询的明确边界 */
    const app = { combatData: { heroData: { node: { getChildByName: () => ({ getComponent: () => camera }) } },
        unitRegistrySystem: { findTargetsInBulletSegment(start, end) {
            segments.push([start.clone(), end.clone()]);
            return [{ unitId: 1 }];
        } } }, objectPoolManager: { recycle() {} } };
    /** 最小引擎接口，不替换弹道与命中去重代码 */
    const cc = { Vec3, Camera: class {}, view: { getVisibleSize: () => ({ width, height }) },
        _decorator: { ccclass: () => Type => Type } };
    /** 正式组件的完整转译结果 */
    const compiled = ts.transpileModule(fs.readFileSync(path.join(root, 'assets/script/game/weapon/bullet/piercingBullet.ts'), 'utf8'),
        { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true } }).outputText;
    /** 当前组件导出 */
    const exports = {};
    new Function('require', 'exports', compiled)(name => {
        if (name === 'cc') return cc;
        if (name === '../../../app') return { default: app };
        if (name === '../base/bulletBase') return { bulletBase: BulletBase };
        throw new Error(`未声明的测试依赖：${name}`);
    }, exports);
    /** 待验证的正式穿透弹 */
    const bullet = new exports.PiercingBullet();
    bullet.views.img = { active: false, scale: new Vec3(1, 1, 1), setScale() {} };
    /** 节点世界坐标 */
    const position = new Vec3();
    bullet.node = { getWorldPosition: out => out.set(position), setWorldPosition: value => position.set(value), setScale() {}, getComponent: () => null };
    bullet.flyDistance = 2000;
    bullet.flySpeed = 750;
    bullet.maxBounceCount = count;
    bullet.hitRadius = 10;
    bullet.bounceAtVisibleBounds = bounce;
    bullet.flipVisualOnBounce = true;
    bullet.playEndHitEffect = false;
    bullet.playHitEffectOnTarget = false;
    bullet.initBullet(direction, 1);
    return { bullet, position, segments, hits: () => hits, camera };
}


module.exports = {createBullet, Vec3};
