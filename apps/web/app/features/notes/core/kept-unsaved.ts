// 会话自己失效之后，这台设备上还没存到服务器的东西（2026-12-12 定的，D46，docs/14-web-client.md 第 5.3 节）。
//
// 会话自己失效：过期、在别的设备上被登出、主密码被重置，或者打开页面时已经没有登录。这时普通区的草稿、
// 断网时新建还没上传的笔记都留着，最多 7 天；在这个浏览器重新登录后自动存上。主动登出照旧先问、确认后清掉；
// 私密笔记本的照旧清掉（它不能离线写）。
//
// 留着的这段时间它们是明文，和登录期间的草稿一样。服务端分不出「过期」和「被你在别的设备上登出」，
// 所以这台设备丢了、你在别处把它登出时，它们同样会留到期限（docs/05-threat-model.md 第 8 节）。
//
// 从什么时候开始留，记在 localStorage 里（只有时间，没有内容）。
import type { NotesGateway } from './notes.gateway';
import { CLIENT_ERROR, isApiError } from '../../shell/core/api';
import { type DraftArchive, normalUnsaved } from './drafts';
import { contentRequest } from './note-session';
import type { KeepOnLapse } from './unsaved';

/** 会话失效之后最多留几天 */
export const KEEP_DAYS = 7;
const DAY_MS = 86_400_000;
const STORAGE_KEY = 'sn-kept-unsaved';

/** 网页会话的闲置时长（偏好 web_session_idle）换成毫秒，和服务端的 WEB_SESSION_IDLE_MS 一致 */
export const SESSION_IDLE_MS: Record<string, number> = {
    '1h': 3_600_000,
    '6h': 6 * 3_600_000,
    '12h': 12 * 3_600_000,
    '1d': DAY_MS,
    '3d': 3 * DAY_MS,
    '7d': 7 * DAY_MS,
};

export interface KeptUnsavedDeps {
    /** 这台设备上没存到服务器的有几篇（草稿和没上传的新笔记，同一篇算一篇） */
    count(): Promise<number>;
    /** 全部清掉 */
    clear(): Promise<void>;
    now(): number;
    storage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
}

export class KeptUnsaved implements KeepOnLapse {
    /** 最近一次会话失效后的收拾。登录页要等它做完再数 */
    private settling: Promise<void> = Promise.resolve();

    constructor(private readonly deps: KeptUnsavedDeps) {}

    /** 从什么时候开始留着的。没有留着的是 null */
    since(): number | null {
        try {
            const raw = this.deps.storage()?.getItem(STORAGE_KEY);
            if (!raw) return null;
            const since = (JSON.parse(raw) as { since?: unknown }).since;
            return typeof since === 'number' && Number.isFinite(since) ? since : null;
        } catch {
            return null;
        }
    }

    lapsed(): Promise<void> {
        this.settling = this.settle();
        return this.settling;
    }

    private async settle(): Promise<void> {
        const count = await this.deps.count().catch(() => 0);
        if (count === 0) {
            this.forget();
            return;
        }
        const since = this.since();
        if (since === null) {
            this.deps.storage()?.setItem(STORAGE_KEY, JSON.stringify({ since: this.deps.now() }));
            return;
        }
        // 留得太久了（这期间没有在这个浏览器里登录过）：清掉
        if (this.deps.now() - since >= KEEP_DAYS * DAY_MS) {
            await this.deps.clear().catch(() => undefined);
            this.forget();
        }
    }

    forget(): void {
        try {
            this.deps.storage()?.removeItem(STORAGE_KEY);
        } catch {
            // 浏览器禁用了本地存储：本来也记不下
        }
    }

    /**
     * 重新登录后处理过一轮留着的东西：都做完了就不再记着；还有没做完的，从现在重新算 7 天。
     * 没做完的可能一直做不完：服务端明确拒绝的新建（库满、这一篇在别处建好又被彻底删除）、连续几天的暂停写入。
     * 一直沿用上次失效的时间的话，下次会话失效时它早就「到期」了，这次登录期间写的草稿会被一起清掉
     */
    afterRound(done: boolean): void {
        if (done) {
            this.forget();
            return;
        }
        if (this.since() === null) return;
        try {
            this.deps.storage()?.setItem(STORAGE_KEY, JSON.stringify({ since: this.deps.now() }));
        } catch {
            // 浏览器禁用了本地存储：本来也记不下
        }
    }

    /** 登录页上的说明：留着几篇、到什么时候清掉。没有留着的是 null */
    async info(): Promise<{ count: number; until: number } | null> {
        await this.settling;
        const count = await this.deps.count().catch(() => 0);
        if (count === 0) return null;
        return { count, until: (this.since() ?? this.deps.now()) + KEEP_DAYS * DAY_MS };
    }
}

export interface KeptDraftsDeps {
    gateway: Pick<NotesGateway, 'saveContent'>;
    drafts: Pick<DraftArchive, 'keys' | 'get' | 'remove'>;
    /** 不在这里存的：断网时新建、还没上传的（由它们自己的补传存），编辑页上打开着的（由编辑页存） */
    skip(id: string): boolean;
    newMutationId(): string;
}

export interface KeptDraftsResult {
    /** 存上了几篇 */
    saved: number;
    /** 别处已经改过、没有覆盖的（草稿留着，打开时提示恢复） */
    conflicted: number;
    /** 连不上、暂停写入：没做完，下次再来 */
    interrupted: boolean;
}

/**
 * 重新登录后把留着的草稿存上：按草稿当时的版本保存，别处改过的会冲突，这时不覆盖、草稿留着。
 * 笔记已经不在了的（被彻底删除）草稿删掉
 */
export async function saveKeptDrafts(deps: KeptDraftsDeps): Promise<KeptDraftsResult> {
    const result: KeptDraftsResult = { saved: 0, conflicted: 0, interrupted: false };
    for (const id of await deps.drafts.keys()) {
        if (deps.skip(id)) continue;
        const draft = await deps.drafts.get(id);
        if (!draft) continue;
        try {
            await deps.gateway.saveContent(
                id,
                contentRequest(draft.document, {
                    mutationId: deps.newMutationId(),
                    baseVersion: draft.baseVersion,
                    updatedAt: draft.savedAt,
                }),
            );
            await deps.drafts.remove(id);
            result.saved += 1;
        } catch (error) {
            const code = isApiError(error) ? error.code : null;
            if (code === CLIENT_ERROR.network || code === 'write_protected' || code === 'quota_exhausted') {
                result.interrupted = true;
                break;
            }
            if (code === 'not_found' || code === 'gone') await deps.drafts.remove(id).catch(() => undefined);
            else result.conflicted += 1;
        }
    }
    return result;
}

/** 普通区的那一份。 */
export const keptUnsaved = new KeptUnsaved({
    count: () => normalUnsaved.count(),
    clear: () => normalUnsaved.clear(),
    now: () => Date.now(),
    storage: () => (typeof localStorage === 'undefined' ? null : localStorage),
});
