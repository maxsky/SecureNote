// 重置主密码页的视图模型（docs/07-auth.md 第 9 节）。
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ROUTE } from '../../shell/core/navigation';
import { useNotify } from '../../shell/core/notify';
import { authGateway } from './auth.gateway';
import { type AuthStage, resetMasterPassword } from './auth.service';
import { deriveLoginAuthInWorker } from './kdf.client';
import { useSessionStore } from './session.store';
import { AUTH_TEXT, describeAuthError } from './texts';
import { useTurnstile } from './turnstile';
import { hasErrors, type RecoverForm, validateRecoverForm } from './validation';

export function useRecoverPage() {
    const router = useRouter();
    const notify = useNotify();
    const session = useSessionStore();

    const form = reactive<RecoverForm>({ resetToken: '', password: '', passwordConfirm: '' });
    /** 当前进行到哪一步；null 表示空闲 */
    const stage = ref<AuthStage | null>(null);
    const errorMessage = ref<string | null>(null);
    const submitted = ref(false);

    const submitting = computed(() => stage.value !== null);
    const stageText = computed(() => (stage.value ? AUTH_TEXT.stage[stage.value] : null));
    const fieldErrors = computed(() => (submitted.value ? validateRecoverForm(form) : {}));

    const turnstile = useTurnstile('recover');

    async function submit(): Promise<void> {
        if (submitting.value) return;
        submitted.value = true;
        errorMessage.value = null;
        if (hasErrors(validateRecoverForm(form))) return;
        if (turnstile.required.value && !turnstile.token.value) {
            errorMessage.value = AUTH_TEXT.turnstile.required;
            return;
        }

        try {
            await resetMasterPassword(
                { gateway: authGateway, deriveLoginAuth: deriveLoginAuthInWorker, onStage: (s) => (stage.value = s) },
                { resetToken: form.resetToken.trim(), password: form.password, turnstileToken: turnstile.token.value },
            );
            // 服务端已经吊销了全部会话，包括这个浏览器里的
            session.clear();
            notify.success(AUTH_TEXT.recover.done);
            await router.replace({ name: ROUTE.login });
        } catch (error) {
            errorMessage.value = describeAuthError(error, 'recover');
        } finally {
            stage.value = null;
            turnstile.reset();
        }
    }

    const backToLogin = () => router.push({ name: ROUTE.login });

    return {
        text: AUTH_TEXT.recover,
        turnstileText: AUTH_TEXT.turnstile,
        turnstileRequired: turnstile.required,
        turnstileBox: turnstile.container,
        turnstileFailed: turnstile.failed,
        form,
        fieldErrors,
        errorMessage,
        submitting,
        stageText,
        submit,
        backToLogin,
    };
}
