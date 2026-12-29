// 认领、登录、重置主密码表单的校验。纯函数，两套界面共用。
import { AUTH_TEXT, MIN_PASSWORD_LENGTH } from './texts';

export interface SetupForm {
    setupToken: string;
    password: string;
    passwordConfirm: string;
}

export interface LoginForm {
    password: string;
}

export interface RecoverForm {
    resetToken: string;
    password: string;
    passwordConfirm: string;
}

/** 每个字段的问题说明；没有问题的字段不出现。 */
export type FieldErrors<T> = Partial<Record<keyof T, string>>;

/** 设置新主密码时的两个字段：主密码原样使用，不做任何裁剪。 */
function validateNewPassword(form: { password: string; passwordConfirm: string }) {
    const errors: { password?: string; passwordConfirm?: string } = {};
    const text = AUTH_TEXT.validation;
    if (form.password === '') errors.password = text.passwordRequired;
    else if ([...form.password].length < MIN_PASSWORD_LENGTH) errors.password = text.passwordTooShort;
    if (form.passwordConfirm === '') errors.passwordConfirm = text.passwordConfirmRequired;
    else if (form.passwordConfirm !== form.password) errors.passwordConfirm = text.passwordMismatch;
    return errors;
}

export function validateSetupForm(form: SetupForm): FieldErrors<SetupForm> {
    const errors: FieldErrors<SetupForm> = {};
    // 认领密钥是从别处复制来的，首尾的空白一定是误带的
    if (form.setupToken.trim() === '') errors.setupToken = AUTH_TEXT.validation.setupTokenRequired;
    return { ...errors, ...validateNewPassword(form) };
}

export function validateLoginForm(form: LoginForm): FieldErrors<LoginForm> {
    return form.password === '' ? { password: AUTH_TEXT.validation.passwordRequired } : {};
}

export function validateRecoverForm(form: RecoverForm): FieldErrors<RecoverForm> {
    const errors: FieldErrors<RecoverForm> = {};
    if (form.resetToken.trim() === '') errors.resetToken = AUTH_TEXT.validation.resetTokenRequired;
    return { ...errors, ...validateNewPassword(form) };
}

export const hasErrors = (errors: FieldErrors<unknown>): boolean => Object.keys(errors).length > 0;
