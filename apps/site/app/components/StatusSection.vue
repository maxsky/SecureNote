<!--
    06 进度：Web 版的版本号取自根目录 package.json；Android App 只列路线图的里程碑，每个一句话，不给日期。
    两边的标签按版本号定：带预发布后缀的是「发布候选」或「测试版」（utils/version.ts），App 的版本取自 data/android.json
-->
<script setup lang="ts">
import { useSiteText } from '~/composables/useSiteText';
import { ANDROID_PRERELEASE } from '~/utils/download';
import { APP_PRERELEASE, APP_VERSION, LINKS } from '~/utils/site';

const t = useSiteText();

/** Android App 的里程碑（docs/18-roadmap.md），文案在 texts 的 status.android.milestones。做完一个就把它改成 true */
const ANDROID_MILESTONES = [
    { id: 'm10', done: true },
    { id: 'm11', done: true },
    { id: 'm12', done: true },
    { id: 'm13', done: true },
] as const;

/** 接下来要做的（docs/18-roadmap.md 第 3 节），文案在 texts 的 status.next.items；state 是标签：开发中、计划中、暂缓 */
const NEXT = [
    { id: 'desktop', state: 'developing' },
    { id: 'ios', state: 'onHold' },
] as const satisfies readonly { id: string; state: 'developing' | 'planned' | 'onHold' }[];
</script>

<template>
    <SiteSection id="status" folio="06" :label="t.sections.status" :title="t.status.title" narrow>
        <n-flex vertical :size="20">
            <n-list>
                <n-list-item>
                    <n-thing>
                        <template #avatar>
                            <n-text type="primary">
                                <Icon name="lucide:globe" size="24" />
                            </n-text>
                        </template>
                        <template #header>
                            <n-text class="t-heading">{{ t.status.web.name }}</n-text>
                        </template>
                        <template #header-extra>
                            <n-tag size="small" type="primary" :bordered="false">
                                {{ APP_PRERELEASE ? t.prerelease[APP_PRERELEASE] : t.status.web.release }}
                            </n-tag>
                        </template>
                        <template #description>
                            <n-text depth="3" class="t-small">{{ APP_VERSION }}</n-text>
                        </template>
                        <n-text tag="p" depth="2" class="t-body">{{ t.status.web.body }}</n-text>
                    </n-thing>
                </n-list-item>
                <n-list-item>
                    <n-thing>
                        <template #avatar>
                            <n-text type="primary">
                                <Icon name="lucide:smartphone" size="24" />
                            </n-text>
                        </template>
                        <template #header>
                            <n-text class="t-heading">{{ t.status.android.name }}</n-text>
                        </template>
                        <template #header-extra>
                            <n-tag size="small" type="primary" :bordered="false">
                                {{ ANDROID_PRERELEASE ? t.prerelease[ANDROID_PRERELEASE] : t.status.android.state }}
                            </n-tag>
                        </template>
                        <n-flex vertical :size="16">
                            <n-text tag="p" depth="2" class="t-body">{{ t.status.android.body }}</n-text>
                            <n-timeline>
                                <n-timeline-item
                                    v-for="milestone in ANDROID_MILESTONES"
                                    :key="milestone.id"
                                    :type="milestone.done ? 'success' : 'info'"
                                    :title="t.status.android.milestones[milestone.id].title"
                                    :content="t.status.android.milestones[milestone.id].body"
                                    :time="milestone.done ? t.status.android.done : t.status.android.current"
                                />
                            </n-timeline>
                        </n-flex>
                    </n-thing>
                </n-list-item>
                <n-list-item>
                    <n-thing>
                        <template #avatar>
                            <n-text depth="3">
                                <Icon name="lucide:compass" size="24" />
                            </n-text>
                        </template>
                        <template #header>
                            <n-text class="t-heading">{{ t.status.next.name }}</n-text>
                        </template>
                        <n-flex vertical :size="16">
                            <n-text tag="p" depth="2" class="t-body">{{ t.status.next.body }}</n-text>
                            <n-timeline>
                                <n-timeline-item
                                    v-for="item in NEXT"
                                    :key="item.id"
                                    type="default"
                                    :title="t.status.next.items[item.id].title"
                                    :content="t.status.next.items[item.id].body"
                                    :time="t.status.next[item.state]"
                                />
                            </n-timeline>
                        </n-flex>
                    </n-thing>
                </n-list-item>
            </n-list>
            <n-flex :size="20">
                <n-button text tag="a" :href="LINKS.changelog">
                    <template #icon>
                        <Icon name="lucide:history" />
                    </template>
                    {{ t.status.changelog }}
                </n-button>
                <n-button text tag="a" :href="LINKS.roadmap">
                    <template #icon>
                        <Icon name="lucide:map" />
                    </template>
                    {{ t.status.roadmap }}
                </n-button>
            </n-flex>
        </n-flex>
    </SiteSection>
</template>
