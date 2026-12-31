import { Color, isValid, Label, Node, Sprite, SpriteFrame, tween, UITransform, Vec3, view } from 'cc';
import app from '../../app';
import { ItemIcon } from '../common/itemIcon';

/** 正式关卡的过渡与结算共用独立图层。 */
export class CitySettlement {
    /** 仅首关城市战斗使用独立角色快照。 */
    public static get active() {
        return app.combatData.mapId === 1 && app.combatData.useCityRifle && !app.combatData.isSweep && !app.combatData.isEndlessMode;
    }

    /** 旧关、扫荡与无尽沿用原出战角色，教程不接入。 */
    public static get otherMode() {
        return !this.active && (app.combatData.mapId > 0 || app.combatData.isEndlessMode);
    }

    /** 当前窗口使用的独立帧。 */
    private readonly frames = new Map<string, SpriteFrame>();
    /** 采用本局角色快照，切关后不跟随账号选择。 */
    private readonly hero = (CitySettlement.active ? app.combatData.cityHeroId : app.userModel.useHeroId) === 2 ? 'marine' : 'airborne';
    /** 扫荡不展示计时，无尽结束不表示通关。 */
    private readonly title = app.combatData.isSweep ? '扫荡完成' : app.combatData.isEndlessMode ? '无尽结算' :
        app.combatData.isEvacuated ? '撤离成功' : '任务完成';

    /** 无尽只追加拾取，招财猫已经加倍的关卡奖励只再补原始单份。 */
    private get bonusCaption() {
        if (app.combatData.isEndlessMode) return app.combatData.settledBattleGoldReward > 0 ? '拾取翻倍' : '无额外金币';
        return app.combatData.settledMapGoldReward > 0 && app.combatData.battleBuffs.includes(20008) ? '追加金币' : '金币翻倍';
    }

    /** 过渡与结算共用已验城市、人物和金属件。 */
    public async show(root: Node, transition: boolean) {
        /** 过渡期间不显示旧立绘和文字。 */
        if (transition) for (const child of root.children) child.active = false;
        /** 仅按本次要显示的元素取图。 */
        const keys = transition ? ['city', 'evacWin', 'title'] :
            ['city', 'evacWin', 'title', this.hero, 'shadow', 'panel', 'btn_gold', 'btn_dark', 'slot_gold', 'tag_bg'];
        try {
            await Promise.all(keys.map(async key => {
                /** 独立徽章归属战场包。 */
                const win = key === 'evacWin';
                this.frames.set(key, await app.loadResMgr.loadAsset<SpriteFrame>(
                    (win ? 'citySettlement/' : '') + key + '/spriteFrame', SpriteFrame, win ? 'battleCommon' : 'lobbyArt',
                ));
            }));
        } catch (error) {
            /** 过渡仍按时结束，结算保留可用的原始操作区。 */
            console.error('[CitySettlement] 结算装饰读取失败', error);
            if (!transition && isValid(root, true) && CitySettlement.otherMode) {
                root.getChildByName('title').active = false;
                this.text(root, this.title, 485, 46);
                this.buttonText(root.getChildByPath('btnLayout/btn_2/btn/bg'), 'btn_dark', this.bonusCaption);
            }
            return isValid(root, true);
        }
        if (!isValid(root, true)) return false;
        /** 背景等比覆盖当前可视区。 */
        const height = Math.max(view.getVisibleSize().height, 1334);
        /** 独立底层不截获原按钮点击。 */
        const layer = new Node('cityResult');
        layer.layer = root.layer;
        root.addChild(layer);
        layer.setSiblingIndex(0);
        this.image(layer, 'city', 0, height * 941 / 1672, height);
        if (transition) {
            /** 用金属徽章快速入场，保留原窗口触发结算时间。 */
            const badge = this.image(layer, 'evacWin', 94, 448, 280);
            badge.setScale(0.45, 0.45, 1);
            tween(badge).to(0.28, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
            this.heading(layer, -101);
            return true;
        }
        this.image(layer, 'evacWin', 501, 320, 200);
        this.heading(layer, 361);
        this.image(layer, 'shadow', 44, 340, 68);
        this.image(layer, this.hero, 171, 304, 304);
        this.image(layer, 'panel', -298, 692, 650);
        this.decorateResult(root, layer);
        return true;
    }

    /** 使用指定节点装饰，布局与业务事件保持分离。 */
    private frame(node: Node, key: string, width: number, height: number) {
        /** 原图有边距时只拉伸中心。 */
        const sprite = node.getComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = this.frames.get(key);
        sprite.type = sprite.spriteFrame.insetLeft > 0 ? Sprite.Type.SLICED : Sprite.Type.SIMPLE;
        sprite.color = Color.WHITE;
        node.getComponent(UITransform).setContentSize(width, height);
    }

    /** 居中独立图元。 */
    private image(parent: Node, key: string, y: number, width: number, height: number) {
        /** 静态装饰节点。 */
        const node = new Node(key);
        node.layer = parent.layer;
        parent.addChild(node);
        node.addComponent(Sprite);
        node.setPosition(0, y);
        this.frame(node, key, width, height);
        return node;
    }

    /** 独立动态标题。 */
    private text(parent: Node, value: string, y: number, size: number) {
        /** 标题文字节点。 */
        const node = new Node('caption');
        node.layer = parent.layer;
        parent.addChild(node);
        node.setPosition(0, y);
        /** 标题标签。 */
        const label = node.addComponent(Label);
        label.fontSize = size;
        label.lineHeight = size + 8;
        label.isBold = true;
        label.color = new Color('#FFD758');
        label.enableOutline = true;
        label.outlineWidth = 3;
        label.outlineColor = new Color('#071328');
        label.string = value;
    }

    /** 金属牌与文案各自独立。 */
    private heading(parent: Node, y: number) {
        this.image(parent, 'title', y, 462, 110);
        this.text(parent, this.title, y, 46);
    }

    /** 原奖励滚动列表和动态按钮继续由胜利窗口控制。 */
    private decorateResult(root: Node, layer: Node) {
        for (const name of ['bg','bg_1','title','time/bg','reward/bg','reward/title']) {
            root.getChildByPath(name).active = false;
        }
        root.getChildByName('time').setPosition(0, -49);
        if (!app.combatData.isSweep) this.image(layer, 'tag_bg', -49, 438, 57);
        this.text(layer, app.combatData.isSweep ? '扫荡奖励' : '本局奖励', app.combatData.isSweep ? -87 : -119, 32);
        /** 奖励少时收窄可视区居中，多时保持原滚动宽度。 */
        const list = root.getChildByPath('reward/list');
        const viewport = list.getChildByName('view');
        const content = viewport.getChildByName('rewardList');
        if (app.combatData.isEvacuated && !content.children.some(item => item.active)) this.text(layer, '暂无战利品', -228, 28);
        const width = Math.min(453, Math.max(76, content.getComponent(UITransform).width));
        list.getComponent(UITransform).width = width;
        viewport.getComponent(UITransform).width = width;
        content.setPosition(-width / 2, 0);
        root.getChildByName('reward').setPosition(0, -228);
        /** 说明悬于面板上方，不盖住用时、奖励及操作区。 */
        const anchor = new Node('coinTipAnchor');
        anchor.layer = layer.layer;
        layer.addChild(anchor);
        anchor.setPosition(0, 34);
        for (const item of content.children) {
            if (!item.active) continue;
            /** 仅处理本窗口创建的金币实例，其他物品保留品质框。 */
            const icon = item.getComponent(ItemIcon);
            icon.setCityGoldTip(anchor, this.frames.get('panel'));
            if (!icon.cityGold) continue;
            this.frame(item.getChildByPath('bg/bg'), 'slot_gold', 100, 100);
            this.frame(item.getChildByPath('tag/bg'), 'tag_bg', 78, 34);
        }
        root.getChildByName('btnLayout').setPosition(0, -376);
        root.getChildByName('home').setPosition(0, -531);
        this.button(root.getChildByPath('btnLayout/btn_1/btn/bg'), 'btn_gold', '下一关');
        this.button(root.getChildByPath('btnLayout/btn_2/btn/bg'), 'btn_dark', this.bonusCaption);
        this.button(root.getChildByPath('btnLayout/home_1/btn_1/btn/bg'), 'btn_gold', '返回备战');
        this.button(root.getChildByPath('home/btn_1/btn/bg'), 'btn_dark', '返回大厅');
    }

    /** 复用原按钮和独立视频标志。 */
    private button(bg: Node, key: string, value: string) {
        this.frame(bg, key, 260, 76);
        this.buttonText(bg, key, value);
    }

    /** 装饰缺失时也可单独更新按钮文字。 */
    private buttonText(bg: Node, key: string, value: string) {
        /** 按钮名称。 */
        const label = bg.getChildByName('txt').getComponent(Label);
        label.fontSize = value.length > 4 ? 26 : 32;
        label.string = value;
        label.color = key === 'btn_gold' ? new Color('#372007') : Color.WHITE;
        label.outlineWidth = key === 'btn_gold' ? 0 : 2;
    }
}
