<!--
    每个页面的外框：页头、正文、页脚。至少一屏高，内容少的页面（404）页脚也在最底下。
    n-el 把当前主题的颜色作为 CSS 变量给到里面的元素，assets/css/site.css 的细线和边框用的就是它们。
-->
<template>
    <n-el tag="div" class="site-root">
        <n-layout content-style="min-height: 100vh; display: flex; flex-direction: column">
            <SiteHeader />
            <n-layout-content style="flex: 1 0 auto">
                <main>
                    <slot />
                </main>
            </n-layout-content>
            <SiteFooter />
        </n-layout>
    </n-el>
</template>
