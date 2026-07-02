import { Node, Vec3 } from 'cc';
import app from '../../../../app';
import { BattleUnitRuntime } from '../unitRegistrySystem';
import { BattleAttributeStats } from '../../../entity/common/battleAttributeStats';
import { BattleSkillCastResult, BattleSkillSourceRuntime, BattleSkillTargetRelation } from './battleSkillTypes';
import {
    readSkillHitAngle,
    readSkillHitKey,
    readSkillHitLength,
    readSkillHitRadius,
    readSkillHitWidth,
    readSkillTargetRelation,
} from './prefabSkillConfigUtils';

/** 技能命中解析器 */
export class SkillHitResolver {
    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 技能命中矩形方向右向量缓存 */
    private _rightDirection: Vec3 = new Vec3();

    /** 技能命中目标方向缓存 */
    private _targetDirection: Vec3 = new Vec3();

    /** 技能随机落点偏移缓存 */
    private _randomOffset: Vec3 = new Vec3();

    /**
     * 解析命中目标列表
     * @param skillSource 技能来源运行时
     * @param castResult 技能目标解析结果
     */
    public resolveHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const hitKey = readSkillHitKey(skillSource.skillPreview);
        if (hitKey === 'circle') {
            return this.resolveCircleHitTargetList(skillSource, castResult);
        }
        if (hitKey === 'rect') {
            return this.resolveRectHitTargetList(skillSource, castResult);
        }
        if (hitKey === 'sector') {
            return this.resolveSectorHitTargetList(skillSource, castResult);
        }
        if (hitKey === 'point') {
            return this.resolvePointHitTargetList(skillSource, castResult);
        }

        throw new Error(`[SkillHitResolver] 未处理的命中类型: hitKey=${hitKey}, skillId=${skillSource.skillId}`);
    }

    /** 在技能命中区域内随机采样一个世界坐标 */
    public sampleRandomPointInHitArea(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult, out: Vec3) {
        const hitKey = readSkillHitKey(skillSource.skillPreview);
        if (hitKey === 'circle') {
            this.sampleRandomPointInCircleHitArea(skillSource, castResult, out);
            return;
        }
        if (hitKey === 'rect') {
            this.sampleRandomPointInRectHitArea(skillSource, castResult, out);
            return;
        }
        if (hitKey === 'sector') {
            this.sampleRandomPointInSectorHitArea(skillSource, castResult, out);
            return;
        }
        if (hitKey === 'point') {
            out.set(castResult.targetWorldPosition);
            return;
        }

        throw new Error(`[SkillHitResolver] 未处理的随机落点命中类型: hitKey=${hitKey}, skillId=${skillSource.skillId}`);
    }

    /** 解析圆形命中目标列表 */
    private resolveCircleHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const targetRelation = readSkillTargetRelation(skillSource.skillPreview) as BattleSkillTargetRelation;
        const hitRadius = this.buildSkillRangeValue(
            skillSource,
            readSkillHitRadius(skillSource.skillPreview, skillSource.skillLevel),
        );
        if (hitRadius <= 0) {
            throw new Error(`[SkillHitResolver] 圆形命中半径必须大于0: skillId=${skillSource.skillId}, radius=${hitRadius}`);
        }

        const targetNodeList: Node[] = [];
        const unitList = app.combatData.unitRegistrySystem.getAllUnits();
        for (let i = 0; i < unitList.length; i++) {
            const unitRuntime = unitList[i];
            if (!this.matchTargetRelation(skillSource, unitRuntime, targetRelation)) {
                continue;
            }

            this.readUnitWorldPosition(unitRuntime, this._targetWorldPosition);
            const distance = Vec3.distance(castResult.centerWorldPosition, this._targetWorldPosition);
            if (distance > hitRadius) {
                continue;
            }

            targetNodeList.push(unitRuntime.node);
        }
        return targetNodeList;
    }

    /** 解析矩形命中目标列表 */
    private resolveRectHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const targetRelation = readSkillTargetRelation(skillSource.skillPreview) as BattleSkillTargetRelation;
        const hitLength = this.buildSkillRangeValue(
            skillSource,
            readSkillHitLength(skillSource.skillPreview, skillSource.skillLevel),
        );
        const hitWidth = this.buildSkillRangeValue(
            skillSource,
            readSkillHitWidth(skillSource.skillPreview, skillSource.skillLevel),
        );
        if (hitLength <= 0) {
            throw new Error(`[SkillHitResolver] 矩形命中长度必须大于0: skillId=${skillSource.skillId}, length=${hitLength}`);
        }
        if (hitWidth <= 0) {
            throw new Error(`[SkillHitResolver] 矩形命中宽度必须大于0: skillId=${skillSource.skillId}, width=${hitWidth}`);
        }
        if (castResult.castDirection.lengthSqr() <= 0) {
            throw new Error(`[SkillHitResolver] 矩形命中方向为空: skillId=${skillSource.skillId}`);
        }

        const halfWidth = hitWidth * 0.5;
        this._rightDirection.set(-castResult.castDirection.y, castResult.castDirection.x, 0);

        const targetNodeList: Node[] = [];
        const unitList = app.combatData.unitRegistrySystem.getAllUnits();
        for (let i = 0; i < unitList.length; i++) {
            const unitRuntime = unitList[i];
            if (!this.matchTargetRelation(skillSource, unitRuntime, targetRelation)) {
                continue;
            }

            this.readUnitWorldPosition(unitRuntime, this._targetWorldPosition);
            const offsetX = this._targetWorldPosition.x - castResult.centerWorldPosition.x;
            const offsetY = this._targetWorldPosition.y - castResult.centerWorldPosition.y;
            const forwardDistance = offsetX * castResult.castDirection.x + offsetY * castResult.castDirection.y;
            if (forwardDistance < 0 || forwardDistance > hitLength) {
                continue;
            }

            const lateralDistance = Math.abs(offsetX * this._rightDirection.x + offsetY * this._rightDirection.y);
            if (lateralDistance > halfWidth) {
                continue;
            }

            targetNodeList.push(unitRuntime.node);
        }
        return targetNodeList;
    }

    /** 解析点命中目标列表 */
    private resolvePointHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const targetNode = castResult.targetNode;
        if (targetNode === null) {
            throw new Error(`[SkillHitResolver] point 命中需要明确目标节点: skillId=${skillSource.skillId}`);
        }

        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (!targetRuntime) {
            throw new Error(`[SkillHitResolver] point 命中目标未注册到单位系统: skillId=${skillSource.skillId}, node=${targetNode.name}`);
        }

        const targetRelation = readSkillTargetRelation(skillSource.skillPreview) as BattleSkillTargetRelation;
        if (!this.matchTargetRelation(skillSource, targetRuntime, targetRelation)) {
            throw new Error(`[SkillHitResolver] point 命中目标关系不匹配: skillId=${skillSource.skillId}, targetNode=${targetNode.name}, targetRelation=${targetRelation}`);
        }

        return [targetNode];
    }

    /** 解析扇形命中目标列表 */
    private resolveSectorHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const targetRelation = readSkillTargetRelation(skillSource.skillPreview) as BattleSkillTargetRelation;
        const hitRadius = this.buildSkillRangeValue(
            skillSource,
            readSkillHitRadius(skillSource.skillPreview, skillSource.skillLevel),
        );
        const hitAngle = readSkillHitAngle(skillSource.skillPreview, skillSource.skillLevel);
        if (hitRadius <= 0) {
            throw new Error(`[SkillHitResolver] 扇形命中半径必须大于0: skillId=${skillSource.skillId}, radius=${hitRadius}`);
        }
        if (hitAngle <= 0) {
            throw new Error(`[SkillHitResolver] 扇形命中角度必须大于0: skillId=${skillSource.skillId}, angle=${hitAngle}`);
        }
        if (castResult.castDirection.lengthSqr() <= 0) {
            throw new Error(`[SkillHitResolver] 扇形命中方向为空: skillId=${skillSource.skillId}`);
        }

        const cosHalfAngle = Math.cos(hitAngle * 0.5 * Math.PI / 180);
        const targetNodeList: Node[] = [];
        const unitList = app.combatData.unitRegistrySystem.getAllUnits();
        for (let i = 0; i < unitList.length; i++) {
            const unitRuntime = unitList[i];
            if (!this.matchTargetRelation(skillSource, unitRuntime, targetRelation)) {
                continue;
            }

            this.readUnitWorldPosition(unitRuntime, this._targetWorldPosition);
            Vec3.subtract(this._targetDirection, this._targetWorldPosition, castResult.centerWorldPosition);
            const distance = this._targetDirection.length();
            if (distance > hitRadius) {
                continue;
            }
            if (distance <= 0) {
                targetNodeList.push(unitRuntime.node);
                continue;
            }

            this._targetDirection.normalize();
            const dotValue = Vec3.dot(this._targetDirection, castResult.castDirection);
            if (dotValue < cosHalfAngle) {
                continue;
            }

            targetNodeList.push(unitRuntime.node);
        }
        return targetNodeList;
    }

    /** 在圆形命中区内随机采样 */
    private sampleRandomPointInCircleHitArea(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult, out: Vec3) {
        const hitRadius = this.buildSkillRangeValue(
            skillSource,
            readSkillHitRadius(skillSource.skillPreview, skillSource.skillLevel),
        );
        if (hitRadius <= 0) {
            throw new Error(`[SkillHitResolver] 圆形随机落点半径必须大于0: skillId=${skillSource.skillId}, radius=${hitRadius}`);
        }

        const randomAngle = Math.random() * Math.PI * 2;
        const randomRadius = Math.sqrt(Math.random()) * hitRadius;
        out.set(castResult.centerWorldPosition);
        out.x += Math.cos(randomAngle) * randomRadius;
        out.y += Math.sin(randomAngle) * randomRadius;
    }

    /** 在矩形命中区内随机采样 */
    private sampleRandomPointInRectHitArea(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult, out: Vec3) {
        const hitLength = this.buildSkillRangeValue(
            skillSource,
            readSkillHitLength(skillSource.skillPreview, skillSource.skillLevel),
        );
        const hitWidth = this.buildSkillRangeValue(
            skillSource,
            readSkillHitWidth(skillSource.skillPreview, skillSource.skillLevel),
        );
        if (hitLength <= 0) {
            throw new Error(`[SkillHitResolver] 矩形随机落点长度必须大于0: skillId=${skillSource.skillId}, length=${hitLength}`);
        }
        if (hitWidth <= 0) {
            throw new Error(`[SkillHitResolver] 矩形随机落点宽度必须大于0: skillId=${skillSource.skillId}, width=${hitWidth}`);
        }
        if (castResult.castDirection.lengthSqr() <= 0) {
            throw new Error(`[SkillHitResolver] 矩形随机落点方向为空: skillId=${skillSource.skillId}`);
        }

        this._rightDirection.set(-castResult.castDirection.y, castResult.castDirection.x, 0);
        out.set(castResult.centerWorldPosition);
        const forwardDistance = Math.random() * hitLength;
        const lateralDistance = (Math.random() - 0.5) * hitWidth;
        out.x += castResult.castDirection.x * forwardDistance + this._rightDirection.x * lateralDistance;
        out.y += castResult.castDirection.y * forwardDistance + this._rightDirection.y * lateralDistance;
    }

    /** 在扇形命中区内随机采样 */
    private sampleRandomPointInSectorHitArea(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult, out: Vec3) {
        const hitRadius = this.buildSkillRangeValue(
            skillSource,
            readSkillHitRadius(skillSource.skillPreview, skillSource.skillLevel),
        );
        const hitAngle = readSkillHitAngle(skillSource.skillPreview, skillSource.skillLevel);
        if (hitRadius <= 0) {
            throw new Error(`[SkillHitResolver] 扇形随机落点半径必须大于0: skillId=${skillSource.skillId}, radius=${hitRadius}`);
        }
        if (hitAngle <= 0) {
            throw new Error(`[SkillHitResolver] 扇形随机落点角度必须大于0: skillId=${skillSource.skillId}, angle=${hitAngle}`);
        }
        if (castResult.castDirection.lengthSqr() <= 0) {
            throw new Error(`[SkillHitResolver] 扇形随机落点方向为空: skillId=${skillSource.skillId}`);
        }

        const randomRadius = Math.sqrt(Math.random()) * hitRadius;
        const halfAngleRadian = hitAngle * 0.5 * Math.PI / 180;
        const randomAngle = (Math.random() * 2 - 1) * halfAngleRadian;
        const cosValue = Math.cos(randomAngle);
        const sinValue = Math.sin(randomAngle);
        this._rightDirection.set(-castResult.castDirection.y, castResult.castDirection.x, 0);
        this._randomOffset.set(
            castResult.castDirection.x * cosValue + this._rightDirection.x * sinValue,
            castResult.castDirection.y * cosValue + this._rightDirection.y * sinValue,
            0,
        );

        out.set(castResult.centerWorldPosition);
        out.x += this._randomOffset.x * randomRadius;
        out.y += this._randomOffset.y * randomRadius;
    }

    /** 判断目标关系是否匹配 */
    private matchTargetRelation(
        skillSource: BattleSkillSourceRuntime,
        unitRuntime: BattleUnitRuntime,
        targetRelation: BattleSkillTargetRelation,
    ) {
        const sourceCampId = skillSource.campId;
        if (targetRelation === BattleSkillTargetRelation.SELF) {
            return unitRuntime.node === skillSource.casterNode;
        }
        if (targetRelation === BattleSkillTargetRelation.ALLY) {
            return unitRuntime.campId === sourceCampId;
        }
        if (targetRelation === BattleSkillTargetRelation.ALLY_EXCEPT_SELF) {
            if (unitRuntime.campId !== sourceCampId) {
                return false;
            }
            return unitRuntime.node !== skillSource.casterNode;
        }
        if (targetRelation === BattleSkillTargetRelation.ENEMY) {
            return unitRuntime.campId !== sourceCampId;
        }
        throw new Error(`[SkillHitResolver] 未处理的目标关系: targetRelation=${targetRelation}`);
    }

    /** 读取单位世界坐标 */
    private readUnitWorldPosition(unitRuntime: BattleUnitRuntime, out: Vec3) {
        if (unitRuntime.damagePos !== null) {
            unitRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, out);
    }

    /** 计算技能范围最终值 */
    private buildSkillRangeValue(skillSource: BattleSkillSourceRuntime, baseValue: number) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[SkillHitResolver] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        return this.getAttributeStats(casterRuntime.stats).buildSkillRangeValue(baseValue, skillSource.skillPreview);
    }

    /** 获取可参与战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error('[SkillHitResolver] 施法者数值脚本不支持技能范围计算');
        }
        return stats as BattleAttributeStats;
    }
}
