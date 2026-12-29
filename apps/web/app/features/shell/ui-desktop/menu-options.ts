// 把菜单项（shell/core/menu.ts）换成 Naive UI 下拉菜单的选项。
// 下拉菜单的图标只能用渲染函数给出，用到的图标名要同时列在 nuxt.config.ts 的 clientBundle.icons 里。
import type { DropdownOption } from 'naive-ui';
import { h } from 'vue';
import { Icon } from '#components';
import type { MenuAction } from '../core/menu';

export const menuIcon = (name: string) => () => h(Icon, { name });

export function toDropdownOptions(actions: readonly MenuAction[]): DropdownOption[] {
    return actions.map((action) => ({ key: action.key, label: action.label, icon: menuIcon(action.icon) }));
}
