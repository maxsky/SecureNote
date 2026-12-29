// 路由表里用到的自定义 meta 字段。
import 'vue-router';

declare module 'vue-router' {
    interface RouteMeta {
        /** 不登录也能访问的页面（认领页、登录页、重置主密码页）。其余页面一律需要登录 */
        public?: boolean;
        /**
         * 独立的页面（分享页）：不读实例信息和会话，不做认领、登录、规范源的跳转。
         * 它只依赖 /s/*、/api/v1/public/*、/_nuxt/* 这三类路径（docs/16-deployment.md 第 5.1 节）
         */
        standalone?: boolean;
    }
}
