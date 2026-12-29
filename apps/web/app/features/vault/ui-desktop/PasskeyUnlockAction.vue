<!--
    设置 · Passkey 里每一行的「用于解锁私密笔记本」。放在 Passkey 分区给每一行留的位置里（#actions）。
    只在这个标签页已经解锁、这个 Passkey 能给出 PRF 输出而且还没有密钥槽时出现。
-->
<script setup lang="ts">
import type { Passkey } from '@securenote/api-contract';
import { toRef } from 'vue';
import { useVaultPasskey } from '../core/useVaultPasskey';

const props = defineProps<{ passkey: Passkey }>();
const emit = defineEmits<{ changed: [] }>();

const { text, available, busy, enroll } = useVaultPasskey(toRef(props, 'passkey'), () => emit('changed'));
</script>

<template>
    <n-tooltip v-if="available" :width="260">
        <template #trigger>
            <n-button
                size="small"
                type="primary"
                ghost
                :loading="busy"
                data-testid="passkey-use-for-vault"
                @click="enroll"
            >
                <template #icon>
                    <Icon name="lucide:lock-keyhole-open" />
                </template>
                {{ text.use }}
            </n-button>
        </template>
        {{ text.hint }}
    </n-tooltip>
</template>
