<!-- 桌面主界面（普通区）：三栏布局，左栏下方多一个去私密笔记本的入口（带钥匙孔的盾牌，和手机上一样）。 -->
<script setup lang="ts">
import { useVaultEntry } from '../core/useVaultEntry';
import LibraryLayout from './LibraryLayout.vue';

const { text, available, open } = useVaultEntry();
</script>

<template>
    <LibraryLayout>
        <template v-if="available" #sider-bottom="{ collapsed }">
            <n-divider style="margin: 0" />
            <!-- 左栏折起来时只剩图标 -->
            <n-flex v-if="collapsed" justify="center" style="padding: 8px 0">
                <n-tooltip placement="right">
                    <template #trigger>
                        <n-button quaternary :aria-label="text.entry" data-testid="open-vault" @click="open">
                            <template #icon>
                                <Icon name="lucide:shield-keyhole" />
                            </template>
                        </n-button>
                    </template>
                    {{ text.entry }}
                </n-tooltip>
            </n-flex>
            <n-flex v-else vertical :size="4" style="padding: 8px">
                <!-- 图标和上面树里的对齐（树的每一行前面留着展开箭头的位置） -->
                <n-button
                    quaternary
                    block
                    style="justify-content: flex-start; padding-left: 28px"
                    data-testid="open-vault"
                    @click="open"
                >
                    <template #icon>
                        <Icon name="lucide:shield-keyhole" />
                    </template>
                    {{ text.entry }}
                </n-button>
            </n-flex>
        </template>
    </LibraryLayout>
</template>
