// 菜单项写成数据：桌面的右键菜单和移动端的动作面板用同一份，各自画出来。

export interface MenuAction {
    key: string;
    label: string;
    /** @nuxt/icon 的图标名。桌面的下拉菜单是用渲染函数画图标的，用到的名字要列在 nuxt.config.ts 的 clientBundle.icons 里 */
    icon: string;
    /** 危险的操作（删除）：移动端的动作面板里用红色 */
    danger?: boolean;
    run: () => unknown;
}

/** 按 key 找到菜单项执行。菜单组件只告诉选中了哪个 key。 */
export function runMenuAction(actions: readonly MenuAction[], key: string | number): void {
    void actions.find((action) => action.key === String(key))?.run();
}
