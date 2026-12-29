// 分享页的状态与流程（docs/12-sharing.md 第 4、7 节）：读取 → 可能要输密码 → 显示内容，或者说明为什么打不开。
// 这里不碰路由、不碰 DOM，需要的外部能力都从参数里来，所以可以直接测试。
import { type BlockedAttachments, type DocNode, EDITOR_SCHEMA_VERSION, type EditorHost } from '@securenote/editor';
import { ref, shallowRef } from 'vue';
import {
    type ShareFailure,
    shareFileUrl,
    type SharePageGateway,
    type ShareReadOutcome,
    shareThumbUrl,
} from './share-page.gateway';
import { SHARE_PAGE_TEXT } from './texts';

export type SharePhase = 'loading' | 'password' | 'ready' | 'failed';

/** 要显示的笔记。Markdown 笔记已经解析成了和富文本笔记一样的文档结构。 */
export interface SharedDocument {
    title: string;
    doc: DocNode;
    updatedAt: number;
    /** 笔记的 schema 版本比这个页面认识的新：照样显示，不认识的部分会是占位文字 */
    newerSchema: boolean;
}

export interface SharePageDeps {
    gateway: SharePageGateway;
    /** 分享 id（网址路径里的）和令牌（网址 # 后面的） */
    shareId: string;
    token: string;
    /** 把 Markdown 源码解析成文档。实现里按需加载解析器：富文本笔记用不到它 */
    parseMarkdown(markdown: string): Promise<DocNode>;
    /** 整页跳到另一个源上的同一个分享（当前地址不是规范源时） */
    redirect(origin: string): void;
    /** 让浏览器下载一个地址 */
    download(url: string): void;
}

/** 令牌是 Base64URL。别的字符放不进请求头，不用发请求就知道链接不对。 */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

/** 没有密码的分享续期访问 cookie 时用的占位：接口要求密码不为空，而它对没有密码的分享不做校验。 */
const NO_PASSWORD = '-';

const emptyDoc = (): DocNode => ({ type: 'doc', content: [] });

export function createSharePage(deps: SharePageDeps) {
    const { gateway, shareId, token } = deps;

    const phase = ref<SharePhase>('loading');
    const failure = ref<ShareFailure | null>(null);
    const document = shallowRef<SharedDocument | null>(null);
    const expiresAt = ref<number | null>(null);
    /** 实例是否启用了附件 */
    const attachments = ref(false);
    /** 主人不让访客拿到的附件种类 */
    const blocked = shallowRef<BlockedAttachments | null>(null);
    /** 有缩略图的附件。视频的封面只对它们去取，别的取了也只会得到 404 */
    let thumbnails: ReadonlySet<string> = new Set();

    const password = ref('');
    const passwordError = ref<string | null>(null);
    const submitting = ref(false);
    /** 通过校验的密码。只留在内存里，给访问 cookie 续期时用 */
    let verifiedPassword: string | null = null;

    function fail(reason: ShareFailure): void {
        failure.value = reason;
        phase.value = 'failed';
    }

    async function show(outcome: ShareReadOutcome): Promise<void> {
        if (outcome.type === 'redirect') return deps.redirect(outcome.origin);
        if (outcome.type === 'failure') return fail(outcome.reason);
        if (outcome.type === 'password') {
            expiresAt.value = outcome.expiresAt;
            phase.value = 'password';
            return;
        }
        const { shared } = outcome;
        const note = shared.note!;
        let doc: DocNode;
        try {
            doc =
                note.format === 'rich'
                    ? ((note.doc ? JSON.parse(note.doc) : emptyDoc()) as DocNode)
                    : await deps.parseMarkdown(note.markdown ?? '');
        } catch {
            // 正文解析不了（不合法的 JSON，或者解析器没加载成功）
            return fail('unavailable');
        }
        document.value = {
            title: note.title,
            doc,
            updatedAt: note.updated_at,
            newerSchema: note.format === 'rich' && note.schema_version > EDITOR_SCHEMA_VERSION,
        };
        expiresAt.value = shared.expires_at;
        attachments.value = shared.attachments;
        thumbnails = new Set(shared.thumbnails);
        blocked.value = shared.allow_media
            ? null
            : { kinds: ['video', 'audio', 'file'], note: SHARE_PAGE_TEXT.mediaBlocked };
        phase.value = 'ready';
    }

    /** 打开分享。页面加载时调用一次；失败后点「重试」再调用。 */
    async function load(): Promise<void> {
        phase.value = 'loading';
        failure.value = null;
        if (!shareId || !TOKEN_PATTERN.test(token)) return fail('invalid_link');
        await show(await gateway.read(shareId, token));
    }

    /** 提交访问密码。通过之后再读一次内容。 */
    async function submitPassword(): Promise<void> {
        if (submitting.value || password.value === '') return;
        submitting.value = true;
        passwordError.value = null;
        try {
            const given = password.value;
            const verified = await gateway.verify(shareId, token, given);
            if (verified.type === 'wrong_password') {
                passwordError.value = SHARE_PAGE_TEXT.password.wrong;
                password.value = '';
                return;
            }
            if (verified.type === 'redirect') return deps.redirect(verified.origin);
            if (verified.type === 'failure') {
                // 被限流了还留在输密码的界面上，等一会儿可以接着试；别的失败说明这条分享已经打不开了
                if (verified.reason === 'rate_limited') passwordError.value = SHARE_PAGE_TEXT.password.tooMany;
                else fail(verified.reason);
                return;
            }
            verifiedPassword = given;
            password.value = '';
            await show(await gateway.read(shareId, token));
        } finally {
            submitting.value = false;
        }
    }

    /**
     * 给分享访问 cookie 续期。它只有一小时，页面开得久了（比如在看一段长视频）图片和视频就会加载不出来。
     * 走的是校验密码的接口：它重新发一个 cookie，而且不算一次访问。失败了不用管，下一次再试。
     */
    async function keepAlive(): Promise<void> {
        if (phase.value !== 'ready' || !attachments.value) return;
        await gateway.verify(shareId, token, verifiedPassword ?? NO_PASSWORD);
    }

    /** 只读渲染器向页面要的能力：附件的地址、文件卡片的下载。 */
    const host: EditorHost = {
        resolveAttachment: async (id) => ({ url: shareFileUrl(shareId, id), release() {} }),
        resolveThumbnail: async (id) => {
            // 渲染器把「取不到」当作没有封面，不影响播放
            if (!thumbnails.has(id)) throw new Error('This attachment has no thumbnail');
            return { url: shareThumbUrl(shareId, id), release() {} };
        },
        openAttachment: (id) => deps.download(shareFileUrl(shareId, id)),
    };

    return {
        phase,
        failure,
        document,
        expiresAt,
        attachments,
        blocked,
        password,
        passwordError,
        submitting,
        host,
        load,
        submitPassword,
        keepAlive,
    };
}
