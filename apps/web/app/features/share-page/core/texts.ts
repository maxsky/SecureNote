// 分享页的界面文案：中文和英文各一份。访客的浏览器里没有记下的语言，所以跟着访客自己的浏览器语言（docs/14-web-client.md 第 9 节）。
import { pickLocale, type Translation } from '../../../utils/helper/locale';
import type { ShareFailure } from './share-page.gateway';

const zh = {
    loading: '正在打开分享…',
    untitled: '无标题',
    updated: (time: string) => `最后修改于 ${time}`,
    expires: (time: string) => `链接将于 ${time} 失效`,
    readonly: '只读分享',
    /** 主人关闭了「分享页提供视频和文件」时，这两类附件的位置上显示的说明 */
    mediaBlocked: '分享者未开放下载',
    newerSchema: '这篇笔记由更新版本的编辑器写成，部分内容可能显示不全。',
    password: {
        title: '这条分享需要访问密码',
        hint: '密码由分享者另外告诉你。',
        placeholder: '访问密码',
        submit: '查看',
        submitting: '正在验证…',
        wrong: '密码不正确。',
        tooMany: '尝试太频繁，请一分钟后再试。',
    },
    retry: '重试',
    /** 目录（D49）：宽屏是页面右侧的一栏，窄屏点右下角的按钮从底部弹出 */
    outline: {
        title: '目录',
        show: '显示目录',
        hide: '收起目录',
        close: '关闭',
        /** 标题里没有字时目录里显示的占位 */
        untitledHeading: '（空标题）',
    },
    /** 页面底部：这个页面由什么软件提供，以及它的源代码（AGPL 要求让访客也能拿到） */
    poweredBy: '由 SecureNote 提供',
    source: '源代码',
    failures: {
        invalid_link: {
            title: '链接不正确',
            detail: '这个分享链接不完整或被改动过，请向分享者确认。',
        },
        expired: {
            title: '分享已失效',
            detail: '这条分享已过期、被撤销，或达到了访问次数上限。',
        },
        busy: {
            title: '今日访问量已达上限',
            detail: '这条分享今天不能再访问了，请明天再来。',
        },
        rate_limited: {
            title: '操作太频繁',
            detail: '请一分钟后再试。',
        },
        unavailable: {
            title: '暂时无法访问',
            detail: '服务暂时不可用，请稍后再试。',
        },
        offline: {
            title: '无法连接',
            detail: '请检查网络后重试。',
        },
    } satisfies Record<ShareFailure, { title: string; detail: string }>,
};

const en: Translation<typeof zh> = {
    loading: 'Opening the share…',
    untitled: 'Untitled',
    updated: (time) => `Last edited ${time}`,
    expires: (time) => `This link expires ${time}`,
    readonly: 'Read-only share',
    mediaBlocked: 'Downloads are not available on this share',
    newerSchema: 'This note was written with a newer editor; some content may not display fully.',
    password: {
        title: 'This share needs a password',
        hint: 'The person who shared it will give you the password separately.',
        placeholder: 'Password',
        submit: 'View',
        submitting: 'Verifying…',
        wrong: 'Incorrect password.',
        tooMany: 'Too many attempts. Wait a minute and try again.',
    },
    retry: 'Retry',
    outline: {
        title: 'Contents',
        show: 'Show contents',
        hide: 'Hide contents',
        close: 'Close',
        untitledHeading: '(Empty heading)',
    },
    poweredBy: 'Powered by SecureNote',
    source: 'Source code',
    failures: {
        invalid_link: {
            title: 'Invalid link',
            detail: 'This share link is incomplete or has been altered. Check it with the person who shared it.',
        },
        expired: {
            title: 'Share no longer available',
            detail: 'This share has expired, been revoked, or reached its view limit.',
        },
        busy: {
            title: "Today's view limit reached",
            detail: "This share can't be viewed again today. Come back tomorrow.",
        },
        rate_limited: {
            title: 'Too many requests',
            detail: 'Wait a minute and try again.',
        },
        unavailable: {
            title: 'Temporarily unavailable',
            detail: 'The service is unavailable right now. Try again later.',
        },
        offline: {
            title: "Can't connect",
            detail: 'Check your connection and try again.',
        },
    },
};

export const SHARE_PAGE_TEXT = pickLocale({ 'zh-CN': zh, en });

/** 这些原因过一会儿可能就好了，页面上给一个「重试」按钮。其余的重试也没有用。 */
export const RETRYABLE_FAILURES: ReadonlySet<ShareFailure> = new Set(['rate_limited', 'unavailable', 'offline']);
