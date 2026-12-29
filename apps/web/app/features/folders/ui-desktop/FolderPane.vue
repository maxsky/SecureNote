<!-- 桌面的文件夹栏：「最新」入口，和以「我的文件夹」为根的文件夹树。右键菜单里有新建子文件夹、重命名、删除；拖动可以移动和排序。 -->
<script setup lang="ts">
import type { TreeDropInfo, TreeOption } from 'naive-ui';
import { NButton } from 'naive-ui';
import { computed, h } from 'vue';
import { Icon } from '#components';
import { useContextMenu } from '../../../utils/helper/context-menu';
import { runMenuAction } from '../../shell/core/menu';
import { toDropdownOptions } from '../../shell/ui-desktop/menu-options';
import { RECENT_KEY, ROOT_KEY, useFolderPane } from '../core/useFolderPane';

const {
    text,
    tree,
    selectedKeys,
    expandedKeys,
    select,
    dialog,
    dialogTitle,
    startCreate,
    submitName,
    drop,
    folderActions,
} = useFolderPane();

// 树形组件的图标只能用渲染函数给出，图标名要同时列在 nuxt.config.ts 的 clientBundle.icons 里
const renderPrefix = ({ option }: { option: TreeOption }) =>
    h(Icon, { name: option.key === RECENT_KEY ? 'item:recent' : 'item:folder', size: 18 });
/** 根那一行的末尾：在最外层新建文件夹 */
const renderSuffix = ({ option }: { option: TreeOption }) =>
    option.key === ROOT_KEY
        ? h(
              NButton,
              {
                  quaternary: true,
                  circle: true,
                  size: 'tiny',
                  title: text.folders.create,
                  'aria-label': text.folders.create,
                  'data-testid': 'folder-create',
                  onClick: (event: MouseEvent) => {
                      event.stopPropagation();
                      startCreate(null);
                  },
              },
              { icon: () => h(Icon, { name: 'lucide:plus' }) },
          )
        : null;

// 右键菜单：菜单项在视图模型里（移动端的动作面板用同一份）；桌面靠拖拽移动，不要「移到…」和上移下移
const { menu, open: openMenu, onClickoutside: onMenuClickoutside, close: closeMenu } = useContextMenu<string>();
const menuActions = computed(() => (menu.target === null ? [] : folderActions(menu.target)));
const menuOptions = computed(() => toDropdownOptions(menuActions.value));

/** 不是文件夹的两行：「最新」和「我的文件夹」 */
const isFixed = (key: unknown): boolean => key === RECENT_KEY || key === ROOT_KEY;

const nodeProps = ({ option }: { option: TreeOption }) =>
    isFixed(option.key)
        ? {
              'data-testid': option.key === ROOT_KEY ? 'folder-root' : 'recent-notes',
              // 这两行不能拖
              onDragstart: (event: DragEvent) => event.preventDefault(),
          }
        : {
              'data-testid': 'folder-node',
              onContextmenu: (event: MouseEvent) => openMenu(event, String(option.key)),
          };

function onMenuSelect(key: string): void {
    const actions = menuActions.value;
    closeMenu();
    runMenuAction(actions, key);
}

function onSelect(keys: Array<string | number>): void {
    // 再点一次已经选中的文件夹时组件会给出空数组，这里保持选中，不当作取消。
    // 「最新」和「我的文件夹」例外：正看着一篇笔记时点它，关掉笔记回到列表
    if (keys.length > 0) void select(String(keys[0]));
    else if (isFixed(selectedKeys.value[0])) void select(selectedKeys.value[0]!);
}

// 任何文件夹都能接收拖进来的文件夹，包括空的。组件默认不让往没有子节点的节点「里面」放，
// 那样就没法把文件夹拖进一个空文件夹（桌面只有拖动这一种移动方式）。成环、超过层数由 drop 里的 planDrop 拒绝
// 「最新」不接收；根的前面和后面没有位置，只能放进它里面（就是最外层）
const allowDrop = ({ node, dropPosition }: { node: TreeOption; dropPosition: string }): boolean =>
    !isFixed(node.key) || (node.key === ROOT_KEY && dropPosition === 'inside');

function onDrop({ node, dragNode, dropPosition }: TreeDropInfo): void {
    void drop(String(dragNode.key), String(node.key), dropPosition);
}

/** 对话框的确定按钮：提交之后由视图模型决定关不关，这里一律先不关 */
function onDialogConfirm(): boolean {
    void submitName();
    return false;
}
</script>

<template>
    <n-flex vertical :size="4" style="padding: 12px 8px">
        <n-tree
            v-model:expanded-keys="expandedKeys"
            block-line
            draggable
            :data="tree"
            :selected-keys="selectedKeys"
            :node-props="nodeProps"
            :allow-drop="allowDrop"
            :render-prefix="renderPrefix"
            :render-suffix="renderSuffix"
            data-testid="folder-tree"
            @update:selected-keys="onSelect"
            @drop="onDrop"
        />
    </n-flex>
    <n-dropdown
        trigger="manual"
        placement="bottom-start"
        :show="menu.show"
        :x="menu.x"
        :y="menu.y"
        :options="menuOptions"
        @select="onMenuSelect"
        @clickoutside="onMenuClickoutside"
    />
    <n-modal
        v-model:show="dialog.show"
        preset="dialog"
        :title="dialogTitle"
        :positive-text="text.confirm"
        :negative-text="text.cancel"
        :loading="dialog.submitting"
        :on-positive-click="onDialogConfirm"
        data-testid="folder-name-dialog"
    >
        <n-form-item
            :show-label="false"
            :validation-status="dialog.error ? 'error' : undefined"
            :feedback="dialog.error ?? undefined"
        >
            <n-input
                v-model:value="dialog.value"
                autofocus
                :placeholder="text.folders.namePlaceholder"
                :input-props="{ name: 'folder-name', autocomplete: 'off' }"
                data-testid="folder-name"
                @keydown.enter.prevent="submitName"
            />
        </n-form-item>
    </n-modal>
</template>
