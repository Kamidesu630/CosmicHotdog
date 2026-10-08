import { Vec3 } from 'cc';
import app from '../../../app';
import type { UnitMove } from '../../entity/unit/unitMove';

/** 单位 RVO 避让总开关 */
export const UNIT_RVO_AVOIDANCE_ENABLED = true;

/** 怪物分组时复用的导航快照 */
export interface CrowdRvoCandidate {
    /** 当前世界坐标 */
    position: Vec3;
    /** 当前导航速度 */
    preferredVelocity: Vec3;
    /** 当前实际速度 */
    currentVelocity: Vec3;
    /** 怪物碰撞半径 */
    radius: number;
    /** 本次对象池生命周期的单位编号 */
    unitId: number;
}

/** 仅用于共享局部避让决策的临时小组 */
export interface CrowdRvoGroup {
    /** 小组编号 */
    id: number;
    /** 小组中心 */
    position: Vec3;
    /** 成员平均期望速度 */
    preferredVelocity: Vec3;
    /** 成员平均实际速度 */
    currentVelocity: Vec3;
    /** 包含所有成员的代理半径 */
    radius: number;
    /** 小组成员 */
    members: UnitMove[];
    /** 本轮是否已完成避让求解 */
    solved: boolean;
    /** 本轮避让速度 */
    safeVelocity: Vec3;
}

/** 以固定小组容量降低密集怪群的 RVO 求解次数 */
export class CrowdRvoGroups {
    /** 小组刷新间隔 */
    private readonly _updateInterval = 0.1;
    /** 小组索引单格边长 */
    private readonly _cellSize = 128;
    /** 单组最多成员数 */
    private readonly _maxMembers = 12;
    /** 最大代理半径 */
    private readonly _maxGroupRadius = 80;
    /** 加入或合并小组时允许的中心距离 */
    private readonly _joinDistance = 64;
    /** 加入小组的方向余弦下限 */
    private readonly _joinDirectionDot = 0.8660254;
    /** 成员留在小组的方向余弦下限 */
    private readonly _stayDirectionDot = 0.819152;
    /** 加入小组的相对速度容差 */
    private readonly _speedTolerance = 0.15;
    /** 成员留在小组的相对速度容差 */
    private readonly _staySpeedTolerance = 0.2;
    /** 小组刷新计时 */
    private _elapsed = 0;
    /** 当前有效小组 */
    private readonly _groups: CrowdRvoGroup[] = [];
    /** 可复用的小组对象 */
    private readonly _pool: CrowdRvoGroup[] = [];
    /** 当前小组空间桶 */
    private readonly _buckets: Map<string, CrowdRvoGroup[]> = new Map();
    /** 可复用的单位导航快照 */
    private readonly _candidate: CrowdRvoCandidate = {
        position: new Vec3(),
        preferredVelocity: new Vec3(),
        currentVelocity: new Vec3(),
        radius: 0,
        unitId: 0,
    };
    /** 验证已有成员时复用的快照，避免覆盖待加入成员的数据 */
    private readonly _memberCandidate: CrowdRvoCandidate = {
        position: new Vec3(),
        preferredVelocity: new Vec3(),
        currentVelocity: new Vec3(),
        radius: 0,
        unitId: 0,
    };
    /** 合并阶段复用的邻组查询列表 */
    private readonly _mergeQueryGroups: CrowdRvoGroup[] = [];

    /** 成员方向退出阈值，与加入阈值形成迟滞 */
    public get stayDirectionDot() {
        return this._stayDirectionDot;
    }

    /** 成员速度退出阈值 */
    public get staySpeedTolerance() {
        return this._staySpeedTolerance;
    }

    /** 组间查询需要预留的最大代理尺寸 */
    public get maxGroupRadius() {
        return this._maxGroupRadius;
    }

    /** 当前有效代理数量，供真机性能采样读取 */
    public get groupCount() {
        /** 非空代理数量 */
        let count = 0;
        /** 逐组统计活跃代理 */
        for (const group of this._groups) {
            if (group.members.length > 0) {
                count += 1;
            }
        }
        return count;
    }

    /** 当前由多成员代理覆盖的怪物数量 */
    public get groupedMemberCount() {
        /** 多成员代理覆盖的单位数 */
        let count = 0;
        /** 逐组统计共享求解的成员 */
        for (const group of this._groups) {
            if (group.members.length > 1) {
                count += group.members.length;
            }
        }
        return count;
    }

    /** 要求下一帧刷新成员状态 */
    public requestRefresh() {
        this._elapsed = this._updateInterval;
    }

    /** 单位停止移动时立即从小组移除，避免对象池成员继续参与避让 */
    public removeMove(move: UnitMove) {
        /** 单位所属代理 */
        const group = move.crowdRvoGroup;
        if (group === null) {
            return;
        }
        /** 单位在代理中的位置 */
        const index = group.members.indexOf(move);
        if (index < 0) {
            throw new Error('[CrowdRvoGroups] 小组缺少待移除单位');
        }
        group.members.splice(index, 1);
        group.solved = false;
        move.setCrowdRvoGroup(null);
    }

    /** 定期按上一移动帧的方向重建临时小组 */
    public update(deltaTime: number, activeMoves: Set<UnitMove>) {
        this._elapsed += deltaTime;
        if (this._elapsed < this._updateInterval) {
            return;
        }
        this._elapsed = 0;
        /** 清理上一轮代理成员关系 */
        for (const group of this._groups) {
            /** 解除旧成员关联 */
            for (const member of group.members) {
                member.setCrowdRvoGroup(null);
            }
            group.members.length = 0;
        }
        this._buckets.clear();
        this._pool.push(...this._groups);
        this._groups.length = 0;
        /** 按活跃单位重建代理 */
        for (const move of activeMoves) {
            if (!move.writeCrowdRvoCandidate(this._candidate)) {
                continue;
            }
            /** 可加入的邻近代理 */
            const group = this.findGroup(this._candidate);
            if (group === null) {
                this.createGroup(move, this._candidate);
            } else {
                this.addMember(group, move, this._candidate);
            }
        }
        /** 刷新代理包围范围 */
        for (const group of this._groups) {
            this.refreshGroupRadius(group);
        }
        /** 均值移动后重建索引，确保组间查询使用最终中心坐标 */
        this._buckets.clear();
        /** 按最终中心重新索引代理 */
        for (const group of this._groups) {
            this.indexGroup(group);
        }
        this.mergeNearbyGroups();
        /** 合并后移除空组并按最终中心更新索引 */
        this._buckets.clear();
        /** 合并后仍然有效的组数 */
        let writeIndex = 0;
        /** 回收已被其他组吸收的代理 */
        for (const group of this._groups) {
            if (group.members.length === 0) {
                this._pool.push(group);
            } else {
                this._groups[writeIndex] = group;
                writeIndex += 1;
                this.indexGroup(group);
            }
        }
        this._groups.length = writeIndex;
    }

    /** 查询小组附近的其他代理，结果列表由调用方复用 */
    public queryGroups(group: CrowdRvoGroup, radius: number, result: CrowdRvoGroup[]) {
        result.length = 0;
        /** 查询范围覆盖的最左单元 */
        const minX = Math.floor((group.position.x - radius) / this._cellSize);
        /** 查询范围覆盖的最右单元 */
        const maxX = Math.floor((group.position.x + radius) / this._cellSize);
        /** 查询范围覆盖的最下单元 */
        const minY = Math.floor((group.position.y - radius) / this._cellSize);
        /** 查询范围覆盖的最上单元 */
        const maxY = Math.floor((group.position.y + radius) / this._cellSize);
        /** 遍历查询范围内的行 */
        for (let y = minY; y <= maxY; y++) {
            /** 遍历当前行内的列 */
            for (let x = minX; x <= maxX; x++) {
                /** 当前单元内的代理列表 */
                const bucket = this._buckets.get(this.cellKey(x, y));
                if (bucket === undefined) {
                    continue;
                }
                /** 加入当前单元内的其他活跃代理 */
                for (const neighbor of bucket) {
                    if (neighbor !== group && neighbor.members.length > 0) {
                        result.push(neighbor);
                    }
                }
            }
        }
        return result;
    }

    /** 释放战斗期间的分组状态 */
    public clear() {
        /** 解除当前代理的成员关联 */
        for (const group of this._groups) {
            /** 当前代理的成员 */
            for (const member of group.members) {
                member.setCrowdRvoGroup(null);
            }
            group.members.length = 0;
        }
        this._groups.length = 0;
        this._pool.length = 0;
        this._buckets.clear();
        this._mergeQueryGroups.length = 0;
        this._elapsed = 0;
    }

    /** 将首次分组后仍然零散的邻组继续合并 */
    private mergeNearbyGroups() {
        /** 逐组寻找可吸收当前成员的邻组 */
        for (const source of this._groups) {
            if (source.members.length === 0 || source.members.length >= this._maxMembers) {
                continue;
            }
            this.queryGroups(source, this._joinDistance, this._mergeQueryGroups);
            /** 当前最合适的合并目标 */
            let nearestGroup: CrowdRvoGroup = null;
            /** 当前最近合并目标的距离平方 */
            let nearestDistanceSq = this._joinDistance * this._joinDistance;
            /** 只向编号更小的代理合并，避免互相吸收 */
            for (const target of this._mergeQueryGroups) {
                if (target.members.length === 0 || target.id >= source.id
                    || source.members.length + target.members.length > this._maxMembers) {
                    continue;
                }
                /** 两组中心的横向距离 */
                const dx = source.position.x - target.position.x;
                /** 两组中心的纵向距离 */
                const dy = source.position.y - target.position.y;
                /** 两组中心的距离平方 */
                const distanceSq = dx * dx + dy * dy;
                if (distanceSq <= nearestDistanceSq && this.canMergeGroups(source, target)) {
                    nearestGroup = target;
                    nearestDistanceSq = distanceSq;
                }
            }
            if (nearestGroup !== null) {
                this.mergeGroups(source, nearestGroup);
            }
        }
    }

    /** 验证合并后所有成员仍满足方向、速度和空间范围要求 */
    private canMergeGroups(source: CrowdRvoGroup, target: CrowdRvoGroup) {
        /** 来源组期望速度大小 */
        const sourceSpeed = source.preferredVelocity.length();
        /** 目标组期望速度大小 */
        const targetSpeed = target.preferredVelocity.length();
        if (Math.abs(sourceSpeed - targetSpeed) > Math.max(sourceSpeed, targetSpeed) * this._speedTolerance
            || Vec3.dot(source.preferredVelocity, target.preferredVelocity)
                < sourceSpeed * targetSpeed * this._joinDirectionDot) {
            return false;
        }
        /** 来源组参与合并均值的权重 */
        const ratio = source.members.length / (source.members.length + target.members.length);
        /** 合并后的中心横坐标 */
        const nextX = target.position.x + (source.position.x - target.position.x) * ratio;
        /** 合并后的中心纵坐标 */
        const nextY = target.position.y + (source.position.y - target.position.y) * ratio;
        /** 合并后的期望横向速度 */
        const nextVelocityX = target.preferredVelocity.x
            + (source.preferredVelocity.x - target.preferredVelocity.x) * ratio;
        /** 合并后的期望纵向速度 */
        const nextVelocityY = target.preferredVelocity.y
            + (source.preferredVelocity.y - target.preferredVelocity.y) * ratio;
        /** 合并后的期望速度大小 */
        const nextSpeed = Math.sqrt(nextVelocityX * nextVelocityX + nextVelocityY * nextVelocityY);
        return this.canKeepMergedMembers(source, nextX, nextY, nextVelocityX, nextVelocityY, nextSpeed)
            && this.canKeepMergedMembers(target, nextX, nextY, nextVelocityX, nextVelocityY, nextSpeed)
            && app.combatData.playerCollisionSystem.isDirectPathClear(source.position, target.position,
                Math.min(source.members[0].unitStats.size, target.members[0].unitStats.size));
    }

    /** 检查原小组的每个成员是否能留在合并后的代理中 */
    private canKeepMergedMembers(group: CrowdRvoGroup, centerX: number, centerY: number,
        velocityX: number, velocityY: number, groupSpeed: number) {
        /** 验证各成员独立导航快照 */
        for (const member of group.members) {
            if (!member.writeCrowdRvoCandidate(this._memberCandidate)) {
                return false;
            }
            /** 成员在代理内允许的最大中心距离 */
            const allowedDistance = this._maxGroupRadius - this._memberCandidate.radius;
            /** 成员到新中心的横向距离 */
            const dx = this._memberCandidate.position.x - centerX;
            /** 成员到新中心的纵向距离 */
            const dy = this._memberCandidate.position.y - centerY;
            if (allowedDistance <= 0 || dx * dx + dy * dy > allowedDistance * allowedDistance) {
                return false;
            }
            /** 成员独立导航速度大小 */
            const memberSpeed = this._memberCandidate.preferredVelocity.length();
            if (Math.abs(memberSpeed - groupSpeed) > Math.max(memberSpeed, groupSpeed) * this._staySpeedTolerance
                || this._memberCandidate.preferredVelocity.x * velocityX + this._memberCandidate.preferredVelocity.y * velocityY
                    < memberSpeed * groupSpeed * this._stayDirectionDot) {
                return false;
            }
        }
        return true;
    }

    /** 将来源组成员与运动均值合入目标组 */
    private mergeGroups(source: CrowdRvoGroup, target: CrowdRvoGroup) {
        /** 来源组参与合并均值的权重 */
        const ratio = source.members.length / (source.members.length + target.members.length);
        target.position.x += (source.position.x - target.position.x) * ratio;
        target.position.y += (source.position.y - target.position.y) * ratio;
        target.preferredVelocity.x += (source.preferredVelocity.x - target.preferredVelocity.x) * ratio;
        target.preferredVelocity.y += (source.preferredVelocity.y - target.preferredVelocity.y) * ratio;
        target.currentVelocity.x += (source.currentVelocity.x - target.currentVelocity.x) * ratio;
        target.currentVelocity.y += (source.currentVelocity.y - target.currentVelocity.y) * ratio;
        /** 重新关联来源组的独立成员 */
        for (const member of source.members) {
            target.members.push(member);
            member.setCrowdRvoGroup(target);
        }
        source.members.length = 0;
        target.solved = false;
        this.refreshGroupRadius(target);
    }

    /** 查找附近方向与速度相近的小组 */
    private findGroup(candidate: CrowdRvoCandidate) {
        if (candidate.radius >= this._maxGroupRadius) {
            return null;
        }
        /** 候选单位所在索引列 */
        const cellX = Math.floor(candidate.position.x / this._cellSize);
        /** 候选单位所在索引行 */
        const cellY = Math.floor(candidate.position.y / this._cellSize);
        /** 候选单位期望速度大小 */
        const speed = candidate.preferredVelocity.length();
        /** 当前最合适的邻组 */
        let nearestGroup: CrowdRvoGroup = null;
        /** 当前最近有效邻组的距离平方 */
        let nearestDistanceSq = this._joinDistance * this._joinDistance;
        /** 遍历邻近索引行 */
        for (let y = cellY - 1; y <= cellY + 1; y++) {
            /** 遍历邻近索引列 */
            for (let x = cellX - 1; x <= cellX + 1; x++) {
                /** 当前单元已有的小组 */
                const bucket = this._buckets.get(this.cellKey(x, y));
                if (bucket === undefined) {
                    continue;
                }
                /** 检查小组容量与运动相似度 */
                for (const group of bucket) {
                    if (group.members.length >= this._maxMembers) {
                        continue;
                    }
                    /** 候选单位到小组中心的横向距离 */
                    const dx = candidate.position.x - group.position.x;
                    /** 候选单位到小组中心的纵向距离 */
                    const dy = candidate.position.y - group.position.y;
                    /** 候选单位到小组中心的距离平方 */
                    const distanceSq = dx * dx + dy * dy;
                    /** 允许加入的中心距离 */
                    const joinDistance = this._joinDistance;
                    if (distanceSq > joinDistance * joinDistance || distanceSq > nearestDistanceSq) {
                        continue;
                    }
                    /** 小组平均期望速度大小 */
                    const groupSpeed = group.preferredVelocity.length();
                    if (Math.abs(speed - groupSpeed) > Math.max(speed, groupSpeed) * this._speedTolerance) {
                        continue;
                    }
                    /** 期望移动方向的相似度 */
                    const dot = Vec3.dot(candidate.preferredVelocity, group.preferredVelocity) / (speed * groupSpeed);
                    if (dot >= this._joinDirectionDot && this.canFitGroup(group, candidate)) {
                        /** 墙体两侧即使方向一致也不能合用避让代理 */
                        if (app.combatData.playerCollisionSystem.isDirectPathClear(
                            candidate.position, group.position, Math.min(candidate.radius, group.radius))) {
                            nearestGroup = group;
                            nearestDistanceSq = distanceSq;
                        }
                    }
                }
            }
        }
        return nearestGroup;
    }

    /** 确保加入新成员后所有个体仍处于小尺寸代理内 */
    private canFitGroup(group: CrowdRvoGroup, candidate: CrowdRvoCandidate) {
        /** 加入新成员后的均值权重 */
        const ratio = 1 / (group.members.length + 1);
        /** 加入新成员后的中心横坐标 */
        const nextX = group.position.x + (candidate.position.x - group.position.x) * ratio;
        /** 加入新成员后的中心纵坐标 */
        const nextY = group.position.y + (candidate.position.y - group.position.y) * ratio;
        /** 加入新成员后的期望横向速度 */
        const nextVelocityX = group.preferredVelocity.x
            + (candidate.preferredVelocity.x - group.preferredVelocity.x) * ratio;
        /** 加入新成员后的期望纵向速度 */
        const nextVelocityY = group.preferredVelocity.y
            + (candidate.preferredVelocity.y - group.preferredVelocity.y) * ratio;
        /** 加入新成员后的期望速度大小 */
        const nextSpeed = Math.sqrt(nextVelocityX * nextVelocityX + nextVelocityY * nextVelocityY);
        if (!this.canKeepMergedMembers(group, nextX, nextY, nextVelocityX, nextVelocityY, nextSpeed)) {
            return false;
        }
        /** 候选成员到新中心的横向距离 */
        const candidateDx = candidate.position.x - nextX;
        /** 候选成员到新中心的纵向距离 */
        const candidateDy = candidate.position.y - nextY;
        /** 候选成员可占用的最大中心距离 */
        const candidateAllowed = this._maxGroupRadius - candidate.radius;
        return candidateDx * candidateDx + candidateDy * candidateDy <= candidateAllowed * candidateAllowed;
    }

    /** 建立单成员代理 */
    private createGroup(move: UnitMove, candidate: CrowdRvoCandidate) {
        /** 优先复用上一轮的小组对象 */
        const group = this._pool.pop() || {
            id: 0,
            position: new Vec3(),
            preferredVelocity: new Vec3(),
            currentVelocity: new Vec3(),
            radius: 0,
            members: [],
            solved: false,
            safeVelocity: new Vec3(),
        };
        group.id = candidate.unitId;
        group.position.set(candidate.position);
        group.preferredVelocity.set(candidate.preferredVelocity);
        group.currentVelocity.set(candidate.currentVelocity);
        group.radius = candidate.radius;
        group.members.push(move);
        group.solved = false;
        move.setCrowdRvoGroup(group);
        this._groups.push(group);
        this.indexGroup(group);
    }

    /** 将小组中心加入空间索引 */
    private indexGroup(group: CrowdRvoGroup) {
        /** 小组中心对应的索引键 */
        const key = this.cellKey(Math.floor(group.position.x / this._cellSize),
            Math.floor(group.position.y / this._cellSize));
        /** 索引键对应的小组列表 */
        let bucket = this._buckets.get(key);
        if (bucket === undefined) {
            bucket = [];
            this._buckets.set(key, bucket);
        }
        bucket.push(group);
    }

    /** 将独立单位纳入临时代理并更新均值 */
    private addMember(group: CrowdRvoGroup, move: UnitMove, candidate: CrowdRvoCandidate) {
        /** 原有成员数量 */
        const count = group.members.length;
        /** 新成员参与均值的权重 */
        const ratio = 1 / (count + 1);
        group.position.x += (candidate.position.x - group.position.x) * ratio;
        group.position.y += (candidate.position.y - group.position.y) * ratio;
        group.preferredVelocity.x += (candidate.preferredVelocity.x - group.preferredVelocity.x) * ratio;
        group.preferredVelocity.y += (candidate.preferredVelocity.y - group.preferredVelocity.y) * ratio;
        group.currentVelocity.x += (candidate.currentVelocity.x - group.currentVelocity.x) * ratio;
        group.currentVelocity.y += (candidate.currentVelocity.y - group.currentVelocity.y) * ratio;
        group.members.push(move);
        move.setCrowdRvoGroup(group);
    }

    /** 根据实际成员位置计算代理覆盖范围 */
    private refreshGroupRadius(group: CrowdRvoGroup) {
        /** 覆盖所有成员的代理半径 */
        let radius = 0;
        /** 逐个成员扩张代理范围 */
        for (const move of group.members) {
            move.writeCrowdWorldPosition(this._candidate.position);
            /** 成员到小组中心的横向距离 */
            const dx = this._candidate.position.x - group.position.x;
            /** 成员到小组中心的纵向距离 */
            const dy = this._candidate.position.y - group.position.y;
            radius = Math.max(radius, Math.sqrt(dx * dx + dy * dy) + move.unitStats.size);
        }
        group.radius = radius;
    }

    /** 取得空间桶键 */
    private cellKey(x: number, y: number) {
        return `${x}:${y}`;
    }
}
