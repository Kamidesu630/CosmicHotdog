import { instantiate, Node, Sprite, UITransform } from 'cc';
import app from '../../app';
import { LobbyPage } from './lobbyPage';

/** 大厅、装备、角色页共享的立绘，持枪外观依据实际武器槽切换。 */
export class LobbyPortrait {
    /** 默认持枪空降兵 */
    private readonly armed: Node;
    /** 无枪身体及陆战队员底图 */
    private readonly body: Node;
    /** 枪和前手依次压在身体上方 */
    private readonly rifle: Node;
    /** 陆战队员前手 */
    private readonly hand: Node;

    constructor(private page: LobbyPage, heroIndex: number, home = false) {
        this.armed = page.layers[heroIndex];
        /** 两页交付的身体宽度和垂直中心分别取自 Marine 布局。 */
        const size = home ? 540 : heroIndex === 21 ? 430.08 : 373.76;
        /** 在居中坐标系下的位置 */
        const centerY = 667 - (home ? 507.82 : heroIndex === 21 ? 355.84 : 412.48);
        this.body = instantiate(this.armed);
        this.body.setPosition(home ? -11 : 0, centerY);
        this.body.getComponent(UITransform).setContentSize(size, size);
        this.armed.parent.addChild(this.body);
        this.body.setSiblingIndex(this.armed.getSiblingIndex() + 1);
        this.rifle = instantiate(this.body);
        this.rifle.getComponent(UITransform).setContentSize(size * 1.25, size * 0.5);
        this.rifle.setPosition(size * 0.2168, -size * 0.0293);
        this.rifle.getComponent(Sprite).spriteFrame = page.frame('rifle_hand');
        this.body.addChild(this.rifle);
        this.hand = instantiate(this.armed);
        this.hand.getComponent(UITransform).setContentSize(size, size);
        this.hand.setPosition(0, 0);
        this.hand.getComponent(Sprite).spriteFrame = page.frame('marine_hand');
        this.body.addChild(this.hand);
    }

    public refresh(heroId: number) {
        /** 第四槽固定为武器 */
        const equipped = app.userModel.equipment.getSlotInstances(heroId)[3] !== null;
        this.armed.active = heroId === 1 && equipped;
        this.body.active = !this.armed.active;
        this.body.getComponent(Sprite).spriteFrame = this.page.frame(heroId === 1 ? 'airborne' : 'marine');
        this.rifle.active = this.hand.active = heroId === 2 && equipped;
    }
}
