// 当前会话。会话令牌在 HttpOnly 的 cookie 里，页面脚本读不到；这里只有会话的描述信息。
import type { Session } from '@securenote/api-contract';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { isApiError } from '../../shell/core/api';
import { authGateway } from './auth.gateway';

export const useSessionStore = defineStore('session', () => {
    const session = ref<Session | null>(null);
    /** 刚完成认领：提醒主人去删除 SETUP_TOKEN。只在本次打开页面期间保留 */
    const setupTokenReminder = ref(false);

    const isAuthenticated = computed(() => session.value !== null);
    /**
     * 上一个会话是用户自己登出的。会话结束后的收拾据此决定：主动登出清掉本机没存上的改动，
     * 会话自己失效（过期、被吊销）时留着，重新登录后存上（notes/core/kept-unsaved.ts）
     */
    const endedByUser = ref(false);

    /** 向服务端查询当前会话。没有登录不是错误，结果是 null。 */
    async function load(): Promise<Session | null> {
        try {
            session.value = await authGateway.getSession();
        } catch (error) {
            if (!isApiError(error) || error.code !== 'unauthenticated') throw error;
            session.value = null;
        }
        return session.value;
    }

    function set(value: Session): void {
        session.value = value;
        endedByUser.value = false;
    }

    function clear(): void {
        session.value = null;
        setupTokenReminder.value = false;
    }

    /** 登出。会话已经失效时服务端返回「未登录」，对用户来说结果相同。 */
    async function logout(): Promise<void> {
        try {
            await authGateway.logout();
        } catch (error) {
            if (!isApiError(error) || error.code !== 'unauthenticated') throw error;
        }
        endedByUser.value = true;
        clear();
    }

    return { session, setupTokenReminder, isAuthenticated, endedByUser, load, set, clear, logout };
});
