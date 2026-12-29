<!--
    移动端的「移入私密笔记本」「移出到普通区」对话框：确认 → 进度 → 结果。
    上次没做完的移动：先问「接着做吗」（继续 / 放弃），之后同样是进度 → 结果。
    状态来自 core/useZoneMove.ts，由主界面提供；主界面在第一次用到时才加载这个组件，「再次验证」的那一套跟着它一起来。
-->
<script setup lang="ts">
import ReauthDialog from '../../settings/ui-mobile/ReauthDialog.vue';
import { useZoneMoveDialog } from '../core/useZoneMoveDialog';

const {
    text,
    side,
    state,
    direction,
    title,
    messages,
    confirmText,
    cancelText,
    run,
    close,
    cancel,
    reauthDialog,
    submitReauth,
    cancelReauth,
} = useZoneMoveDialog();

const LINE_ICON = {
    success: { name: 'lucide:circle-check', color: 'var(--van-success-color)' },
    warning: { name: 'lucide:triangle-alert', color: 'var(--van-warning-color)' },
    error: { name: 'lucide:circle-x', color: 'var(--van-danger-color)' },
} as const;

/** 确认、继续：开始移动，对话框留着显示进度；问「接着做吗」时左边是放弃；其余的按钮都是关掉 */
function beforeClose(action: string): boolean {
    const asking = state.phase === 'confirm' || state.phase === 'resume';
    if (asking && action === 'confirm') {
        void run();
        return false;
    }
    if (asking && action === 'cancel') cancel();
    else close();
    return true;
}
</script>

<template>
    <van-dialog
        :show="state.show"
        :title="state.phase === 'done' ? text.resultTitle : title"
        :show-confirm-button="state.phase !== 'running'"
        :show-cancel-button="state.phase === 'confirm' || state.phase === 'resume'"
        :confirm-button-text="state.phase === 'confirm' || state.phase === 'resume' ? confirmText : text.close"
        :confirm-button-color="state.phase === 'confirm' && direction === 'out' ? 'var(--van-danger-color)' : undefined"
        :cancel-button-text="cancelText"
        :before-close="beforeClose"
        data-testid="zone-move-dialog"
        :data-phase="state.phase"
    >
        <van-cell-group v-if="state.phase === 'confirm' || state.phase === 'resume'" :border="false">
            <van-cell v-for="line in messages" :key="line" :title="line" data-testid="zone-move-message" />
            <van-cell v-if="state.canPurgeBackups" :label="side.purgeBackupsHint">
                <template #title>
                    <van-checkbox v-model="state.purgeBackups" shape="square" data-testid="zone-move-purge-backups">
                        {{ side.purgeBackups }}
                    </van-checkbox>
                </template>
            </van-cell>
        </van-cell-group>
        <van-cell-group v-else-if="state.phase === 'running'" :border="false" data-testid="zone-move-progress">
            <van-cell :title="state.progress">
                <template #label>
                    <van-progress
                        v-if="state.percentage !== null"
                        track-color="var(--van-border-color)"
                        :percentage="state.percentage"
                        :show-pivot="false"
                        style="margin-top: 8px"
                    />
                    <van-loading v-else size="20" style="margin-top: 8px" />
                </template>
            </van-cell>
        </van-cell-group>
        <van-cell-group v-else :border="false" data-testid="zone-move-result">
            <van-cell
                v-for="line in state.lines"
                :key="line.text"
                :title="line.text"
                :data-testid="`zone-move-line-${line.type}`"
            >
                <template #icon>
                    <Icon
                        :name="LINE_ICON[line.type].name"
                        :style="{ color: LINE_ICON[line.type].color, marginRight: '8px', marginTop: '4px' }"
                    />
                </template>
            </van-cell>
        </van-cell-group>
    </van-dialog>
    <ReauthDialog
        :dialog="reauthDialog"
        @update:password="reauthDialog.password = $event"
        @submit="submitReauth"
        @cancel="cancelReauth"
    />
</template>
