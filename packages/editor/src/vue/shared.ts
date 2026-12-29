// 三个 Vue 组件共用的部分。组件用 defineComponent 加渲染函数写成普通的 .ts 文件：
// 这个包没有构建步骤，Web 应用和 Vitest 都把它当 TypeScript 源码直接引用，不能有单文件组件。
import { type PropType, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import type { EditorHost, ExternalMediaPolicy, ThemeName } from '../core/types';

/** 三个组件都有的属性 */
export const commonProps = {
    /** 宿主接口。可以整体换成另一个对象，下一次调用时生效 */
    host: { type: Object as PropType<EditorHost>, default: (): EditorHost => ({}) },
    theme: { type: String as PropType<ThemeName>, default: 'light' },
    /** 外部媒体的加载策略。宿主按笔记所在的区域（普通区或私密笔记本）传入对应的设置 */
    externalMedia: { type: String as PropType<ExternalMediaPolicy>, default: 'click' },
    /** 当前实例是否启用了附件 */
    attachments: { type: Boolean, default: false },
} as const;

interface CommonProps {
    host: EditorHost;
    theme: ThemeName;
    externalMedia: ExternalMediaPolicy;
    attachments: boolean;
}

/** 三种核心都有的设置方法 */
interface Configurable {
    setTheme(theme: ThemeName): void;
    setExternalMedia(policy: ExternalMediaPolicy): void;
    setCapabilities(capabilities: { attachments: boolean }): void;
    destroy(): void;
}

/**
 * 核心在创建时拿到的宿主对象。它只是转一层：每次用到某个接口时再去取 props.host 上当前的那一个。
 * 用代理而不是固定的方法表，是因为核心靠「有没有这个接口」决定行为（例如没有 openLink 时保留链接的默认行为）。
 */
function liveHost(current: () => EditorHost): EditorHost {
    return new Proxy({} as EditorHost, {
        get: (_target, key) => (current() as Record<PropertyKey, unknown>)[key],
        has: (_target, key) => key in current(),
    });
}

/**
 * 挂载时创建核心，卸载时销毁，属性变化时同步过去。
 * 返回根元素的 ref 和一个取核心的函数（还没挂载时抛错：这时调用它的方法没有意义）。
 */
export function useCore<T extends Configurable>(
    props: CommonProps,
    create: (root: HTMLElement, host: EditorHost) => T,
    name: string,
) {
    const root = ref<HTMLElement | null>(null);
    let core: T | null = null;

    onMounted(() => {
        if (!root.value) return;
        core = create(
            root.value,
            liveHost(() => props.host),
        );
        core.setTheme(props.theme);
        core.setExternalMedia(props.externalMedia);
        core.setCapabilities({ attachments: props.attachments });
    });
    onBeforeUnmount(() => {
        core?.destroy();
        core = null;
    });
    watch(
        () => props.theme,
        (theme) => core?.setTheme(theme),
    );
    watch(
        () => props.externalMedia,
        (policy) => core?.setExternalMedia(policy),
    );
    watch(
        () => props.attachments,
        (attachments) => core?.setCapabilities({ attachments }),
    );

    const get = (): T => {
        if (!core) throw new Error(`${name} is not mounted yet`);
        return core;
    };
    return { root, get, peek: () => core };
}
