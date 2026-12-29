<!--
    首页的一个板块。开头是一条通栏的细线，左边一栏是大号的编号和板块名，右边三栏是标题和导语，
    板块的内容在下面，占满整个版心。内容只占右边三栏的（进度、问答，没有导语）开 narrow：直接接在标题下面、和左栏并排，
    不然左栏比标题高，标题下面会空一大块。
-->
<script setup lang="ts">
defineProps<{
    id: string;
    folio: string;
    label: string;
    title: string;
    intro?: string;
    narrow?: boolean;
}>();
</script>

<template>
    <section :id="id" class="site-section">
        <div class="site-container">
            <n-flex vertical :size="56">
                <n-grid
                    responsive="screen"
                    cols="1 s:4"
                    :x-gap="32"
                    :y-gap="20"
                    class="rule-strong"
                    style="padding-top: 28px"
                >
                    <n-gi>
                        <n-flex vertical :size="14">
                            <n-text type="primary" class="t-folio">{{ folio }}</n-text>
                            <n-text depth="3" class="t-label">{{ label }}</n-text>
                        </n-flex>
                    </n-gi>
                    <n-gi span="1 s:3">
                        <n-flex vertical :size="32">
                            <n-flex vertical :size="16">
                                <n-text tag="h2" class="t-title">{{ title }}</n-text>
                                <n-text v-if="intro" tag="p" depth="3" class="t-lead">{{ intro }}</n-text>
                            </n-flex>
                            <slot v-if="narrow" />
                        </n-flex>
                    </n-gi>
                </n-grid>
                <slot v-if="!narrow" />
            </n-flex>
        </div>
    </section>
</template>
