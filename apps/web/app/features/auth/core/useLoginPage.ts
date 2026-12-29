// 登录页的视图模型。
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { currentDeviceName } from '../../../utils/helper/device-name';
import { formatDateTime } from '../../../utils/helper/time';
import { keptUnsaved } from '../../notes/core/kept-unsaved';
import { LIBRARY_TEXT } from '../../notes/core/texts';
import { passkeysGateway } from '../../passkeys/core/passkeys.gateway';
import { loginWithPasskey } from '../../passkeys/core/passkeys.service';
import { describePasskeyError, PASSKEY_TEXT } from '../../passkeys/core/texts';
import { createCredential, getCredential, isWebAuthnAvailable } from '../../passkeys/core/webauthn';
import { isWrongSecret } from '../../shell/core/api';
import { DEFAULT_APP_TITLE } from '../../shell/core/app-title';
import { useInstanceStore } from '../../shell/core/instance.store';
import { ROUTE, safeRedirectPath } from '../../shell/core/navigation';
import { authGateway } from './auth.gateway';
import { type AuthStage, loginWithPassword } from './auth.service';
import { deriveLoginAuthInWorker } from './kdf.client';
import { rememberMasterPassword } from './master-password-check';
import { useSessionStore } from './session.store';
import { AUTH_TEXT, describeAuthError } from './texts';
import { useTurnstile } from './turnstile';
import { hasErrors, type LoginForm, validateLoginForm } from './validation';

export function useLoginPage() {
    const route = useRoute();
    const router = useRouter();
    const session = useSessionStore();

    const form = reactive<LoginForm>({ password: '' });
    /** 当前进行到哪一步；null 表示空闲 */
    const stage = ref<AuthStage | null>(null);
    const errorMessage = ref<string | null>(null);
    const submitted = ref(false);

    /** 正在等认证器（指纹、面容、安全密钥） */
    const passkeyBusy = ref(false);
    // 实例支持、浏览器也支持时才显示入口。有没有登记过要点了才知道：匿名的人不应该能直接看到
    const passkeyAvailable = useInstanceStore().hasCapability('passkey') && isWebAuthnAvailable();

    /**
     * 上次登录失效时留在这台设备上、还没存到服务器的（notes/core/kept-unsaved.ts）：说明登录后会存上、
     * 到什么时候会被清掉。只说篇数，不露内容
     */
    const keptNotice = ref<string | null>(null);
    onMounted(() => {
        void keptUnsaved.info().then((info) => {
            keptNotice.value = info ? LIBRARY_TEXT.kept.login(info.count, formatDateTime(info.until)) : null;
        });
    });

    const submitting = computed(() => stage.value !== null || passkeyBusy.value);
    const stageText = computed(() => (stage.value ? AUTH_TEXT.stage[stage.value] : null));
    const fieldErrors = computed(() => (submitted.value ? validateLoginForm(form) : {}));

    /** 登录成功之后：回到登录前想去的页面。网址里的 redirect 只接受站内路径 */
    async function enter(): Promise<void> {
        const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : null;
        await router.replace(safeRedirectPath(redirect) ?? '/');
    }

    /** 用 Passkey 登录：不需要主密码。 */
    // 人机验证（实例启用了才有）：只挡主密码登录，Passkey 本身就不怕被猜
    const turnstile = useTurnstile('login');

    async function submitPasskey(): Promise<void> {
        if (submitting.value) return;
        errorMessage.value = null;
        passkeyBusy.value = true;
        try {
            const current = await loginWithPasskey(
                { gateway: passkeysGateway, authenticator: { create: createCredential, get: getCredential } },
                currentDeviceName(),
            );
            session.set(current);
            await enter();
        } catch (error) {
            // 用户自己取消的不提示
            errorMessage.value = describePasskeyError(error);
        } finally {
            passkeyBusy.value = false;
        }
    }

    async function submit(): Promise<void> {
        if (submitting.value) return;
        submitted.value = true;
        errorMessage.value = null;
        if (hasErrors(validateLoginForm(form))) return;
        if (turnstile.required.value && !turnstile.token.value) {
            errorMessage.value = AUTH_TEXT.turnstile.required;
            return;
        }

        try {
            const current = await loginWithPassword(
                {
                    gateway: authGateway,
                    deriveLoginAuth: deriveLoginAuthInWorker,
                    onVerified: rememberMasterPassword,
                    onStage: (s) => (stage.value = s),
                },
                { password: form.password, deviceName: currentDeviceName(), turnstileToken: turnstile.token.value },
            );
            session.set(current);
            await enter();
        } catch (error) {
            errorMessage.value = describeAuthError(error, 'login');
            // 密码错了（或被锁定）就清空，方便重新输入；断网、服务器出错时留着（isWrongSecret）
            if (isWrongSecret(error)) form.password = '';
            submitted.value = false;
        } finally {
            stage.value = null;
            // 令牌只能用一次：不管成没成功都换一个新的
            turnstile.reset();
        }
    }

    /** 忘记主密码：去重置页。 */
    const openRecover = () => router.push({ name: ROUTE.recover });

    return {
        text: AUTH_TEXT.login,
        turnstileText: AUTH_TEXT.turnstile,
        turnstileRequired: turnstile.required,
        turnstileBox: turnstile.container,
        turnstileFailed: turnstile.failed,
        /** 登录页一律显示产品名，不显示主人自定义的标题：没登录的人不该看出这是谁的笔记本 */
        appTitle: DEFAULT_APP_TITLE,
        /** 正在访问的地址。一台设备上开着好几个实例时，靠它认出是哪一个 */
        origin: window.location.origin,
        passkeyText: PASSKEY_TEXT.login,
        form,
        fieldErrors,
        errorMessage,
        keptNotice,
        submitting,
        stageText,
        submit,
        openRecover,
        passkeyAvailable,
        passkeyBusy,
        submitPasskey,
    };
}
