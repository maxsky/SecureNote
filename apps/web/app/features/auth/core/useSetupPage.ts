// 认领页的视图模型：页面需要的全部数据和操作。桌面和移动的页面组件只负责把它画出来。
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { currentDeviceName } from '../../../utils/helper/device-name';
import { currentLocale, type Locale, LOCALE_NAMES, LOCALES, switchLocale } from '../../../utils/helper/locale';
import { isApiError } from '../../shell/core/api';
import { useInstanceStore } from '../../shell/core/instance.store';
import { ROUTE } from '../../shell/core/navigation';
import { useNotify } from '../../shell/core/notify';
import { authGateway } from './auth.gateway';
import { type AuthStage, claimInstance } from './auth.service';
import { deriveLoginAuthInWorker } from './kdf.client';
import { rememberMasterPassword } from './master-password-check';
import { useSessionStore } from './session.store';
import { describeStorageRegions } from './storage-regions';
import { AUTH_TEXT, describeAuthError } from './texts';
import { hasErrors, type SetupForm, validateSetupForm } from './validation';

export function useSetupPage() {
    const router = useRouter();
    const notify = useNotify();
    const instance = useInstanceStore();
    const session = useSessionStore();

    /** 打开页面时取一次：认领成功后重新读到的实例信息里没有它，跳走之前这一块不能先消失 */
    const regions = describeStorageRegions(instance.meta);

    const form = reactive<SetupForm>({ setupToken: '', password: '', passwordConfirm: '' });
    /** 当前进行到哪一步；null 表示空闲 */
    const stage = ref<AuthStage | null>(null);
    const errorMessage = ref<string | null>(null);
    /** 第一次提交之后才显示各字段的校验结果，免得一打开页面就是一片红 */
    const submitted = ref(false);

    const submitting = computed(() => stage.value !== null);
    const stageText = computed(() => (stage.value ? AUTH_TEXT.stage[stage.value] : null));
    const fieldErrors = computed(() => (submitted.value ? validateSetupForm(form) : {}));

    async function submit(): Promise<void> {
        if (submitting.value) return;
        submitted.value = true;
        errorMessage.value = null;
        if (hasErrors(validateSetupForm(form))) return;

        try {
            const created = await claimInstance(
                {
                    gateway: authGateway,
                    deriveLoginAuth: deriveLoginAuthInWorker,
                    onVerified: rememberMasterPassword,
                    onStage: (s) => (stage.value = s),
                },
                {
                    setupToken: form.setupToken.trim(),
                    password: form.password,
                    deviceName: currentDeviceName(),
                    language: currentLocale,
                },
            );
            session.set(created);
            session.setupTokenReminder = true;
            // 认领之后实例才有规范源，重新读一次实例信息
            await instance.load();
            await router.replace({ name: ROUTE.home });
        } catch (error) {
            if (isApiError(error) && error.code === 'already_claimed') {
                // 别人（或另一个标签页）已经认领了：刷新实例信息，带到登录页
                notify.info(AUTH_TEXT.setup.alreadyClaimed);
                await instance.load().catch(() => undefined);
                await router.replace({ name: ROUTE.login });
                return;
            }
            errorMessage.value = describeAuthError(error, 'setup');
        } finally {
            stage.value = null;
        }
    }

    /**
     * 界面语言：初次使用时在这里选好，认领时存进服务器；之后只能在设置里改（docs/14-web-client.md 第 9 节）。
     * 页面上的文字在载入时就定了，换语言要重新载入：表单里填的内容会清空，所以选择框放在最上面
     */
    const languages = LOCALES.map((value) => ({ value, label: LOCALE_NAMES[value] }));
    const language = currentLocale;
    const changeLanguage = (value: Locale) => switchLocale(value);

    return {
        text: AUTH_TEXT.setup,
        regionsText: AUTH_TEXT.regions,
        regions,
        form,
        fieldErrors,
        errorMessage,
        submitting,
        stageText,
        submit,
        languages,
        language,
        changeLanguage,
    };
}
