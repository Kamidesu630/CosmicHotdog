return (async () => {
    /** 仅加载资源，临时节点不加入当前场景 */
    const load = uuid => new Promise((resolve, reject) => cc.assetManager.loadAny({ uuid }, (error, asset) => {
        if (error) reject(error);
        else resolve(asset);
    }));
    /** 首领及传送特效预制体 */
    const bossPrefab = await load('746db4db-256d-42ce-ac43-fa30c192a216');
    const effectPrefab = await load('2e3aa252-7126-44d1-bcdb-abad969186b8');
    /** 用于固定结构和动画采样的临时首领 */
    const boss = cc.instantiate(bossPrefab);
    const effect = cc.instantiate(effectPrefab);
    try {
        const animation = boss.getComponent(cc.Animation);
        animation.onLoad();
        const skeleton = boss.getChildByName('enemy').getChildByName('enemyAnim').getComponent('sp.Skeleton');
        console.log(JSON.stringify({ clips: animation.clips.map(clip => clip.name), skeleton: skeleton !== null,
            particleComponents: effect.getChildByName('particle').components.map(component => component.constructor.name) }));
        const values = [];
        for (const name of ['deathTransferenceInAnim', 'deathTransferenceOutAnim']) {
            const state = animation.getState(name);
            if (state === null) throw new Error('引擎缓存的首领预制体缺少剪辑: ' + name);
            for (const ratio of [0, 0.5, 1]) {
                state.time = state.duration * ratio;
                state.sample();
                values.push({ name, ratio, alpha: skeleton.color.a });
            }
        }
        return {
            animations: animation.clips.map(clip => clip.name),
            idleExists: Object.hasOwn(skeleton.skeletonData.skeletonJson.animations, 'idle'),
            bodyAnchor: boss.getChildByName('anchors').getChildByName('body').name,
            particle: effect.getChildByName('particle').getComponent('cc.ParticleSystem2D').duration,
            values,
        };
    } finally {
        boss.destroy();
        effect.destroy();
    }
})();
