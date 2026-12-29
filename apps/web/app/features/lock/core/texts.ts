// 锁屏的界面文案：中文和英文各一份，按界面语言挑（docs/14-web-client.md 第 9 节）。
import { pickLocale, type Translation } from '../../../utils/helper/locale';

const zh = {
    title: '已锁屏',
    /** 盖住页面、锁屏界面还没换上来的时候 */
    covering: '正在锁屏…',
    /** 要锁屏、但连不上服务器：一直盖着，联网后重新判断 */
    offline: '没有网络，联网后继续。',
    reason: {
        manual: '',
        idle: '闲置太久，已自动锁屏。',
        elsewhere: '这个会话已在别处锁屏。',
    },
    intro: '输入主密码或用 Passkey 解锁。',
    device: '设备',
    origin: '访问地址',
    password: '主密码',
    passwordRequired: '请输入主密码',
    unlock: '解锁',
    unlocking: '正在验证…',
    passkey: '用 Passkey 解锁',
    passkeyHint: '指纹、面容、Windows Hello 的 PIN 或安全密钥',
    logout: '登出',
    lockNow: '锁屏',
};

const en: Translation<typeof zh> = {
    title: 'Locked',
    covering: 'Locking…',
    offline: 'No network connection. This page continues once you are back online.',
    reason: {
        manual: '',
        idle: 'Locked automatically after being idle.',
        elsewhere: 'This session was locked elsewhere.',
    },
    intro: 'Unlock with your master password or a passkey.',
    device: 'Device',
    origin: 'Address',
    password: 'Master password',
    passwordRequired: 'Enter the master password',
    unlock: 'Unlock',
    unlocking: 'Verifying…',
    passkey: 'Unlock with a passkey',
    passkeyHint: 'Fingerprint, face, Windows Hello PIN or a security key',
    logout: 'Sign out',
    lockNow: 'Lock',
};

export const LOCK_TEXT = pickLocale({ 'zh-CN': zh, en });
