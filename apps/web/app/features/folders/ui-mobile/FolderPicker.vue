<!--
    从底部弹出的「移到哪里」：最外层和全部文件夹平铺开，按层级缩进，选一个再点确定。
    移动笔记和移动文件夹共用；哪些不能选由视图模型给出（folder-tree.ts 的 moveTargets、flattenTree）。
-->
<script setup lang="ts">
import { ref, watch } from 'vue';
import type { MoveTarget } from '../core/folder-tree';
import { LIBRARY_TEXT } from '../../notes/core/texts';

const props = defineProps<{
    title: string;
    targets: readonly MoveTarget[];
    /** 打开时选中的那一项。null 是最外层，不给时什么都不选 */
    initial?: string | null;
    submitting?: boolean;
}>();
const show = defineModel<boolean>('show', { required: true });
const emit = defineEmits<{ confirm: [folderId: string | null] }>();

// 单选组的值不能是 null：最外层用空串表示。还没选时是 undefined
const ROOT = '';
const selected = ref<string | undefined>();
watch(
    show,
    (opened) => {
        if (opened) selected.value = props.initial === undefined ? undefined : (props.initial ?? ROOT);
    },
    { immediate: true },
);

function pick(target: MoveTarget): void {
    if (!target.disabled) selected.value = target.id ?? ROOT;
}

function confirm(): void {
    if (selected.value !== undefined) emit('confirm', selected.value === ROOT ? null : selected.value);
}
</script>

<template>
    <van-popup v-model:show="show" position="bottom" round safe-area-inset-bottom style="max-height: 80%">
        <van-nav-bar :title="title" />
        <van-radio-group v-model="selected">
            <van-cell-group :border="false">
                <van-cell
                    v-for="target in targets"
                    :key="target.id ?? ROOT"
                    :title="target.label"
                    :clickable="!target.disabled"
                    :style="{ paddingLeft: `${16 + target.depth * 20}px` }"
                    data-testid="move-target"
                    @click="pick(target)"
                >
                    <template #icon>
                        <Icon
                            :name="target.id === null ? 'lucide:house' : 'item:folder'"
                            style="margin-right: 8px; align-self: center"
                        />
                    </template>
                    <template #right-icon>
                        <van-radio :name="target.id ?? ROOT" :disabled="target.disabled" />
                    </template>
                </van-cell>
            </van-cell-group>
        </van-radio-group>
        <van-row justify="center" style="padding: 16px 0">
            <van-col span="22">
                <van-button
                    round
                    block
                    type="primary"
                    :loading="submitting"
                    :disabled="selected === undefined"
                    data-testid="move-confirm"
                    @click="confirm"
                >
                    {{ LIBRARY_TEXT.confirm }}
                </van-button>
            </van-col>
        </van-row>
    </van-popup>
</template>
