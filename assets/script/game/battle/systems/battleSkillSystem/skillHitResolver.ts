import { Node, Vec3 } from 'cc';
import app from '../../../../app';
import { readSkillHitAngle, readSkillHitKey, readSkillHitLength, readSkillHitRadius, readSkillHitWidth } from './prefabSkillConfigUtils';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './battleSkillTypes';

/** 最小命中解析器，仅保留当前技能脚本编译与基础运行所需能力 */
export class SkillHitResolver {
    /** 中心点缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 解析命中目标列表 */
    public resolveHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const hitKey = readSkillHitKey(skillSource.skillPreview);
        if (hitKey === 'rect') {
            return this.resolveRectHitTargetList(skillSource, castResult);
        }
        if (hitKey === 'circle') {
            return this.resolveCircleHitTargetList(skillSource, castResult);
        }
        if (hitKey === 'point') {
            return this.resolvePointHitTargetList(skillSource, castResult);
        }
        throw new Error(`[SkillHitResolver] 未支持的命中类型: skillId=${skillSource.skillId}, hitKey=${hitKey}`);
    }

    /** 解析点命中 */
    private resolvePointHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        if (castResult.targetNode !== null) {
            return [castResult.targetNode];
        }
        return [];
    }

    /** 解析圆形命中 */
    private resolveCircleHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const radius = readSkillHitRadius(skillSource.skillPreview, skillSource.skillLevel);
        if (radius <= 0) {
            throw new Error(`[SkillHitResolver] 圆形命中半径非法: skillId=${skillSource.skillId}, radius=${radius}`);
        }
        const targetList = app.combatData.unitRegistrySystem.getAllUnits();
        const result: Node[] = [];
        for (let i = 0; i < targetList.length; i++) {
            const unitRuntime = targetList[i];
            if (unitRuntime.campId === skillSource.campId) {
                continue;
            }
            if (!unitRuntime.node.active) {
                continue;
            }
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, this._targetWorldPosition);
            if (Vec3.distance(castResult.centerWorldPosition, this._targetWorldPosition) > radius) {
                continue;
            }
            result.push(unitRuntime.node);
        }
        return result;
    }

    /** 解析矩形命中 */
    private resolveRectHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const hitLength = readSkillHitLength(skillSource.skillPreview, skillSource.skillLevel);
        const hitWidth = readSkillHitWidth(skillSource.skillPreview, skillSource.skillLevel);
        const hitAngle = readSkillHitAngle(skillSource.skillPreview, skillSource.skillLevel);
        if (hitLength <= 0 || hitWidth <= 0) {
            throw new Error(`[SkillHitResolver] 矩形命中尺寸非法: skillId=${skillSource.skillId}, length=${hitLength}, width=${hitWidth}`);
        }

        const halfWidth = hitWidth * 0.5;
        const maxDistance = hitLength;
        const targetList = app.combatData.unitRegistrySystem.getAllUnits();
        const result: Node[] = [];
        const castDirection = castResult.castDirection.clone();
        if (castDirection.lengthSqr() <= 0) {
            throw new Error(`[SkillHitResolver] 矩形命中缺少施法方向: skillId=${skillSource.skillId}`);
        }
        castDirection.normalize();

        for (let i = 0; i < targetList.length; i++) {
            const unitRuntime = targetList[i];
            if (unitRuntime.campId === skillSource.campId) {
                continue;
            }
            if (!unitRuntime.node.active) {
                continue;
            }

            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, this._targetWorldPosition);
            const offsetX = this._targetWorldPosition.x - castResult.centerWorldPosition.x;
            const offsetY = this._targetWorldPosition.y - castResult.centerWorldPosition.y;
            const forward = offsetX * castDirection.x + offsetY * castDirection.y;
            if (forward < 0 || forward > maxDistance) {
                continue;
            }

            const side = Math.abs(offsetX * (-castDirection.y) + offsetY * castDirection.x);
            if (side > halfWidth) {
                continue;
            }

            if (hitAngle > 0) {
                const distance = Math.sqrt(offsetX * offsetX + offsetY * offsetY);
                if (distance > 0) {
                    const dot = (offsetX * castDirection.x + offsetY * castDirection.y) / distance;
                    const angle = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
                    if (angle > hitAngle * 0.5) {
                        continue;
                    }
                }
            }
            result.push(unitRuntime.node);
        }
        return result;
    }
}
