import { _decorator, Component, Node } from 'cc';
import app from '../../app';
const { ccclass, property } = _decorator;

@ccclass('BaseView')
export class BaseView extends Component {
    public views:{[nodeName:string]:Node};
    private _hasParsedView:boolean
    /**是否执行过自动初始化 */
    private _hasAutoInit :boolean;

    constructor(){
        super();
        this.views = Object.create(null);
        this._hasAutoInit = false;
        this._hasParsedView = false;
    }

    /**
     * 全自动初始化脚本，在initUI前
     * 获取节点、获取和绑定脚本，绑定点击事件
     */
    private autoInit() {
        if (this._hasAutoInit) return;
        this._hasAutoInit = true;

        // 获取节点
        this.parseView(this.node, true);
        this._hasParsedView = true;
    }
    /**
     * 初始化开始
     * 请先super.initUI();
    */
    public initUI(data?:any){
        this.autoInit();
    }
    

    //遍历节点，节点关联类变量，方便访问
    protected onParseView(node:Node, name:string = ""){
        let childrenCount = node.children.length;
        for (let i = 0; i < childrenCount; i++){
            let child = node.children[i];
            let childName:string = child.name;                    
            //if prop name duplicate ...,use the first node
            if(this.views[childName] === null){
                this.views[childName] = child;
            }
            if(child.children.length > 0){
                let key = name === undefined || name === "" ? childName : [name, "/" , childName].join("");
                this.onParseView(child,  key)
            }
        }
    }

    /**
     * parseView 可能已经在onLoad之前就已经被调用，避免二次调用
     * @param node
     * @param forceParse
     */
    public parseView(node:Node, forceParse:boolean = false){
        if(forceParse || !this._hasParsedView){
            this.onParseView(node);
        }
    }

    // /**绑定组件 */
    // protected bindCommonView<T extends BaseView>(node:Node,com:{new(): T},data?:any):T{
    //     let viewCom = node.getComponent(typeof com)
    //     if(viewCom)return viewCom;
    //     viewCom = node.addComponent(com);
    //     viewCom.initUI(data);
    //     return viewCom;
    // }

    /**
     * 绑定点击事件
     * @param node
     * @callback 点击回调
     * @isCilckSound 是否需要点击音效
     * @autioSound 特殊音效
     */
    protected bindClickEvent(node:Node,callback:Function,isCilckSound:boolean = true,autioSound?:string){
        node.on(Node.EventType.TOUCH_END,()=>{
            callback.call(this);
            if(isCilckSound){
                if(autioSound === 'close'){
                    app.audioMgr.playClickClip2();
                }
                else{
                    app.audioMgr.playClickClip();
                }
            }
            // /**装备窗口音效*/
            // if(autioSound === "equipOpen")app.autioMgr.playEquipAudio();
            // /**装备音效*/
            // if(autioSound === "equipClick")app.autioMgr.playClickEquipAudio();
            // /**购买音效*/
            // if(autioSound === "buy")app.autioMgr.playBuyAudio();

        },this);
    }

    protected onDestroy() {
        app.notification.targetOff(this);
    }
    /**销毁 */
    public closeSelf(){
        this.node.parent.destroy();
    }
}


