// 单元测试会引用路由表，路由表里用 import() 指向 .vue 页面。
// 这里的类型检查不经过 vue-tsc（那是 nuxt typecheck 的事），只需要让 tsc 认得这类模块。
declare module '*.vue' {
    import type { DefineComponent } from 'vue';

    const component: DefineComponent;
    export default component;
}
