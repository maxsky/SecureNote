// 私密笔记本的门和私密流（docs/07-auth.md 第 7、8.2、10 节，docs/09-sync-protocol.md，docs/10-api.md 第 2.5 节）。
//
// 服务端不解密。这里测的是：没有解锁态的会话读不到任何私密数据；二级密码猜错会被锁住；
// 私密流里只有密文，放错了地方的明文被拒绝；普通区的接口看不到私密条目。
import { beforeEach, describe, expect, it } from 'vitest';
import { ENVELOPE_KIND, SESSION, SYNC, THROTTLE, VAULT } from '../src/config';
import { createServices } from '../src/container';
import { authValue, createClaimedApp, deployBindings, KDF, PASSWORD, resetDatabase, SALT } from './helpers';
import {
    apply,
    changes,
    type Claimed,
    count,
    db,
    folderPut,
    get,
    id,
    noteCreate,
    push,
    relogin,
    row,
    seqOf,
} from './notes-helpers';
import {
    createVault,
    envelope,
    lock,
    PASSWORD_SLOT,
    RECOVERY_SLOT,
    status,
    unlock,
    VAULT_PASSWORD,
    VAULT_RECOVERY,
    vaultApply,
    vaultBody,
    vaultChanges,
    vaultContentPut,
    vaultFolderPut,
    vaultNoteCreate,
    vaultPush,
    VK_ID,
    wrappedKey,
    WRONG_VAULT_PASSWORD,
} from './vault-helpers';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let t: Claimed;

beforeEach(async () => {
    await resetDatabase();
    t = await createClaimedApp();
});

const code = async (res: Response): Promise<string> => ((await res.json()) as { error: { code: string } }).error.code;

const errorOf = async (res: Response) =>
    ((await res.json()) as { error: { code: string; details?: Record<string, unknown> } }).error;

/** 再登录一次，得到另一个会话。原来的会话不受影响。 */
async function anotherSession(): Promise<Claimed> {
    const other = { ...t };
    await relogin(other);
    return other;
}

const head = async (as: Claimed = t) =>
    (await (await get(as, '/api/v1/sync/head')).json()) as { normal: number; vault: number | null };

const vaultSeq = async (): Promise<number> =>
    (await row<{ seq: number }>(`SELECT seq FROM sync_meta WHERE scope = 'vault'`))?.seq ?? -1;

const put = (path: string, body: unknown, as: Claimed = t) => as.send('PUT', path, body, { cookie: as.cookie });

describe('创建私密笔记本', () => {
    it('没有创建时：状态是「不存在」，能力列表里有 vault', async () => {
        expect(await status(t)).toEqual({
            exists: false,
            unlocked: false,
            unlocked_until: null,
            passkey_unlock: false,
            device_unlock: false,
        });
        const meta = (await (await t.request('/api/v1/meta')).json()) as { capabilities: string[] };
        expect(meta.capabilities).toContain('vault');
    });

    it('创建之后：状态里有盐和参数，创建它的会话直接处于解锁态', async () => {
        await createVault(t);
        const now = t.clock.now();
        expect(await status(t)).toEqual({
            exists: true,
            unlocked: true,
            unlocked_until: now + VAULT.unlockTtlMs,
            params: { vk_id: VK_ID, kdf_salt: SALT, kdf: KDF, created_at: now, password_changed_at: now },
            passkey_unlock: false,
            device_unlock: false,
        });
    });

    it('数据库里存的是认证值的 HMAC，不是认证值本身；两个必备的密钥槽各一行', async () => {
        await createVault(t);
        const stored = await row<{ password_verifier: string; recovery_verifier: string }>(
            `SELECT password_verifier, recovery_verifier FROM vault`,
        );
        expect(stored?.password_verifier).not.toBe(VAULT_PASSWORD);
        expect(stored?.recovery_verifier).not.toBe(VAULT_RECOVERY);
        expect(stored?.password_verifier).not.toBe(stored?.recovery_verifier);
        const kinds = await row<{ kinds: string }>(
            `SELECT group_concat(kind, ',') AS kinds FROM (SELECT kind FROM vault_keyslots ORDER BY kind)`,
        );
        expect(kinds?.kinds).toBe('password,recovery');
    });

    it('需要最近再次验证过身份', async () => {
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        const denied = await t.post('/api/v1/vault', vaultBody(), { cookie: t.cookie });
        expect(denied.status).toBe(403);
        expect(await code(denied)).toBe('reauth_required');
        expect(await count('vault')).toBe(0);

        await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        expect((await t.post('/api/v1/vault', vaultBody(), { cookie: t.cookie })).status).toBe(200);
    });

    it('只能创建一次', async () => {
        await createVault(t);
        const again = await t.post('/api/v1/vault', vaultBody({ password_auth: authValue(50) }), { cookie: t.cookie });
        expect(again.status).toBe(409);
        // 原来的密码仍然有效
        expect((await unlock(t)).status).toBe(200);
    });

    it('不合格的参数被拒绝，什么都不写', async () => {
        const bad: Record<string, unknown>[] = [
            { kdf: { ...KDF, memory_kib: 1024 } },
            { kdf: { ...KDF, iterations: 1 } },
            { kdf: { ...KDF, parallelism: 2 } },
            { kdf_salt: 'AAAA' },
            { password_auth: 'AAAA' },
            { recovery_auth: 'AAAA' },
            // 不是「种类 1」的信封
            { password_slot: { id: PASSWORD_SLOT.id, wrapped_vk: wrappedKey(ENVELOPE_KIND.wrappedDek) } },
            // 长度不对：包着的不是 32 字节
            { recovery_slot: { id: RECOVERY_SLOT.id, wrapped_vk: envelope(ENVELOPE_KIND.keyslot, 16) } },
            // 明文冒充密文
            { password_slot: { id: PASSWORD_SLOT.id, wrapped_vk: 'A'.repeat(VAULT.wrappedKeyChars) } },
            { recovery_slot: { ...RECOVERY_SLOT, id: PASSWORD_SLOT.id } },
            { vk_id: 'not-a-uuid' },
        ];
        for (const fields of bad) {
            const res = await t.post('/api/v1/vault', vaultBody(fields), { cookie: t.cookie });
            expect(res.status, JSON.stringify(fields)).toBe(400);
        }
        expect(await count('vault')).toBe(0);
        expect(await count('vault_keyslots')).toBe(0);
    });

    it('未登录不能查看状态，也不能创建', async () => {
        expect((await t.request('/api/v1/vault')).status).toBe(401);
        expect((await t.post('/api/v1/vault', vaultBody())).status).toBe(401);
    });
});

describe('解锁与上锁', () => {
    beforeEach(async () => {
        await createVault(t);
    });

    it('解锁态是按会话的：另一个会话要自己解锁', async () => {
        const other = await anotherSession();
        expect((await status(other)).unlocked).toBe(false);
        expect((await head(other)).vault).toBeNull();
        expect((await get(other, '/api/v1/sync/changes?scope=vault&cursor=0')).status).toBe(423);

        const res = await unlock(other);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            unlocked_until: other.clock.now() + VAULT.unlockTtlMs,
            vk_id: VK_ID,
            keyslot: { id: PASSWORD_SLOT.id, kind: 'password', wrapped_vk: PASSWORD_SLOT.wrapped_vk },
        });
        expect((await head(other)).vault).toBe(0);
        expect((await get(other, '/api/v1/sync/changes?scope=vault&cursor=0')).status).toBe(200);
    });

    it('用恢复密钥解锁，拿到的是恢复密钥槽', async () => {
        const other = await anotherSession();
        const res = await unlock(other, VAULT_RECOVERY, 'recovery');
        expect(res.status).toBe(200);
        expect(((await res.json()) as { keyslot: unknown }).keyslot).toEqual({ ...RECOVERY_SLOT, kind: 'recovery' });
        // 两种认证值不能混用
        expect((await unlock(other, VAULT_RECOVERY, 'password')).status).toBe(401);
        expect((await unlock(other, VAULT_PASSWORD, 'recovery')).status).toBe(401);
    });

    it('密码不对：401，不进入解锁态，也拿不到密钥槽', async () => {
        const other = await anotherSession();
        const res = await unlock(other, WRONG_VAULT_PASSWORD);
        expect(res.status).toBe(401);
        expect(await res.text()).not.toContain(PASSWORD_SLOT.wrapped_vk);
        expect((await status(other)).unlocked).toBe(false);
    });

    it('同一会话连续失败 5 次后锁定，之后每次失败锁定时间翻倍；成功后清零', async () => {
        const other = await anotherSession();
        for (let i = 0; i < THROTTLE.threshold; i++)
            expect((await unlock(other, WRONG_VAULT_PASSWORD)).status).toBe(401);

        // 锁着的时候，对的密码也不行
        const locked = await unlock(other);
        expect(locked.status).toBe(423);
        const error = await errorOf(locked);
        expect(error.code).toBe('locked_out');
        expect(error.details?.retry_after).toBe(THROTTLE.baseLockMs / 1000);
        expect(locked.headers.get('Retry-After')).toBe(String(THROTTLE.baseLockMs / 1000));

        // 别的会话不受影响
        expect((await unlock(await anotherSession())).status).toBe(200);

        t.clock.advance(THROTTLE.baseLockMs + 1000);
        expect((await unlock(other, WRONG_VAULT_PASSWORD)).status).toBe(401);
        // 第 6 次失败：锁 2 分钟
        t.clock.advance(THROTTLE.baseLockMs + 1000);
        expect((await unlock(other)).status).toBe(423);
        t.clock.advance(THROTTLE.baseLockMs);
        expect((await unlock(other)).status).toBe(200);
        expect(await count('auth_throttle')).toBe(0);
    });

    it('所有会话合计连续失败 10 次后全局锁定：新会话用对的密码也不行，直到锁定期过去', async () => {
        // 每个会话错 4 次，不触发它自己的锁定；三个会话合计 10 次
        for (const tries of [4, 4, 2]) {
            const session = await anotherSession();
            for (let i = 0; i < tries; i++) expect((await unlock(session, WRONG_VAULT_PASSWORD)).status).toBe(401);
        }
        const fresh = await anotherSession();
        const locked = await unlock(fresh);
        expect(locked.status).toBe(423);
        expect(await errorOf(locked)).toMatchObject({
            code: 'locked_out',
            details: { scope: 'global', retry_after: VAULT.globalBaseLockMs / 1000 },
        });
        // 恢复密钥同样被挡住
        expect((await unlock(fresh, VAULT_RECOVERY, 'recovery')).status).toBe(423);

        t.clock.advance(VAULT.globalBaseLockMs + 1000);
        expect((await unlock(fresh)).status).toBe(200);
        // 成功之后全局的计数清零
        expect(await row(`SELECT 1 FROM auth_throttle WHERE bucket = 'unlock:global'`)).toBeNull();
    });

    it('上锁立即生效', async () => {
        expect((await head()).vault).toBe(0);
        expect((await lock(t)).status).toBe(204);
        expect((await status(t)).unlocked).toBe(false);
        expect((await head()).vault).toBeNull();
        expect((await get(t, '/api/v1/sync/changes?scope=vault&cursor=0')).status).toBe(423);
        // 再上一次锁没有副作用
        expect((await lock(t)).status).toBe(204);
    });

    it('15 分钟没有私密笔记本的请求：解锁态过期', async () => {
        t.clock.advance(VAULT.unlockTtlMs - 1000);
        expect((await status(t)).unlocked).toBe(true);
        t.clock.advance(2000);
        expect((await status(t)).unlocked).toBe(false);
        const res = await get(t, '/api/v1/sync/changes?scope=vault&cursor=0');
        expect(res.status).toBe(423);
        expect(await code(res)).toBe('vault_locked');
    });

    it('剩余不足 5 分钟时，有私密笔记本的请求把它顺延 15 分钟；剩余还多时不写库', async () => {
        const started = t.clock.now();
        t.clock.advance(5 * MINUTE);
        await vaultChanges(t);
        // 还剩 10 分钟，不顺延
        expect((await status(t)).unlocked_until).toBe(started + VAULT.unlockTtlMs);

        t.clock.advance(6 * MINUTE);
        await vaultChanges(t);
        expect((await status(t)).unlocked_until).toBe(t.clock.now() + VAULT.unlockTtlMs);

        // 探测同步序号也算
        t.clock.advance(11 * MINUTE);
        expect((await head()).vault).toBe(0);
        expect((await status(t)).unlocked_until).toBe(t.clock.now() + VAULT.unlockTtlMs);
    });

    it('自解锁起 8 小时是绝对上限：一直有请求也要重新解锁', async () => {
        // 不从头走满 8 小时（每 11 分钟一次请求要四十多次）：把这次解锁的开始时间往前挪，只走最后 40 分钟。
        // 顺延和封顶看的都是开始时间，检查的还是同一段逻辑
        const skipped = VAULT.unlockMaxMs - 40 * MINUTE;
        const { env } = await import('cloudflare:workers');
        await (env as unknown as { DB: D1Database }).DB.prepare(
            'UPDATE sessions SET vault_unlock_started = vault_unlock_started - ?',
        )
            .bind(skipped)
            .run();
        const started = t.clock.now() - skipped;
        let requests = 0;
        while (t.clock.now() - started < VAULT.unlockMaxMs - 12 * MINUTE) {
            t.clock.advance(11 * MINUTE);
            await vaultChanges(t);
            requests++;
        }
        // 确实是一路靠请求顺延过来的
        expect(requests).toBeGreaterThanOrEqual(2);
        // 最后一次顺延不超过上限
        expect((await status(t)).unlocked_until).toBeLessThanOrEqual(started + VAULT.unlockMaxMs);
        t.clock.advance(12 * MINUTE);
        expect((await get(t, '/api/v1/sync/changes?scope=vault&cursor=0')).status).toBe(423);
        // 重新解锁之后重新计时
        expect((await unlock(t)).status).toBe(200);
        expect((await status(t)).unlocked_until).toBe(t.clock.now() + VAULT.unlockTtlMs);
    });

    it('顺延在途时上了锁：不会被重新解开，这次请求也是 423', async () => {
        // 剩不到 5 分钟，下一个请求会顺延
        t.clock.advance(11 * MINUTE);
        // 一个已经读到会话行（还解锁着）、还没顺延的请求
        const services = createServices(deployBindings(), t.runtime, t.clock);
        const session = (await services.auth.authenticate(t.cookie.slice(t.cookie.indexOf('=') + 1)))!;
        expect(services.vault.isUnlocked(session)).toBe(true);
        // 这时另一个页面上了锁
        expect((await lock(t)).status).toBe(204);
        const error = await services.vault.requireUnlocked({ ...session }).catch((err: unknown) => err);
        expect(error).toMatchObject({ status: 423, code: 'vault_locked' });
        expect(await services.vault.touch({ ...session })).toBe(false);
        expect(await row(`SELECT vault_unlocked_until, vault_unlock_started FROM sessions`)).toEqual({
            vault_unlocked_until: null,
            vault_unlock_started: null,
        });
        expect((await status(t)).unlocked).toBe(false);
    });

    it('普通区的请求不会顺延解锁态', async () => {
        const until = (await status(t)).unlocked_until;
        t.clock.advance(12 * MINUTE);
        await changes(t);
        await apply(t, noteCreate(1));
        expect((await status(t)).unlocked_until).toBe(until);
    });

    it('没有创建私密笔记本时解锁：404', async () => {
        await resetDatabase();
        t = await createClaimedApp();
        expect((await unlock(t)).status).toBe(404);
    });

    it('写保护期间也能解锁和上锁，但不能往私密流里写', async () => {
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        await row(
            `INSERT INTO usage_daily (day, rows_written) VALUES (?, 99000)
             ON CONFLICT (day) DO UPDATE SET rows_written = excluded.rows_written`,
            day,
        );
        expect((await lock(t)).status).toBe(204);
        expect((await unlock(t)).status).toBe(200);
        expect((await get(t, '/api/v1/sync/changes?scope=vault&cursor=0')).status).toBe(200);
        const res = await t.post(
            '/api/v1/sync/push',
            { scope: 'vault', mutations: [{ mutation_id: 'mutation-wp-0001', ...vaultFolderPut(1) }] },
            { cookie: t.cookie },
        );
        expect(res.status).toBe(503);
        expect(await code(res)).toBe('write_protected');
    });
});

describe('修改二级密码、重新生成恢复密钥', () => {
    const NEW_PASSWORD = authValue(31);
    const NEW_SLOT = { id: id(0xb011), wrapped_vk: wrappedKey(ENVELOPE_KIND.keyslot, 9) };
    const NEW_SALT = SALT.replace(/^./, 'B');

    const passwordBody = (fields: Record<string, unknown> = {}) => ({
        current_auth: VAULT_PASSWORD,
        kdf_salt: NEW_SALT,
        kdf: { ...KDF, iterations: 4 },
        password_auth: NEW_PASSWORD,
        password_slot: NEW_SLOT,
        ...fields,
    });

    beforeEach(async () => {
        await createVault(t);
    });

    it('换密码之后：旧密码不能解锁，新密码可以，拿到的是新的密钥槽；恢复密钥不受影响', async () => {
        t.clock.advance(MINUTE);
        expect((await put('/api/v1/vault/password', passwordBody())).status).toBe(204);

        const state = await status(t);
        expect(state.params).toMatchObject({
            vk_id: VK_ID,
            kdf_salt: NEW_SALT,
            kdf: { ...KDF, iterations: 4 },
            password_changed_at: t.clock.now(),
        });

        const other = await anotherSession();
        expect((await unlock(other, VAULT_PASSWORD)).status).toBe(401);
        const res = await unlock(other, NEW_PASSWORD);
        expect(((await res.json()) as { keyslot: unknown }).keyslot).toEqual({ ...NEW_SLOT, kind: 'password' });
        expect((await unlock(other, VAULT_RECOVERY, 'recovery')).status).toBe(200);
        expect(await count('vault_keyslots')).toBe(2);
    });

    it('忘了二级密码：凭恢复密钥设新的，旧密码作废，恢复密钥照旧能用', async () => {
        const body = passwordBody({ current_method: 'recovery', current_auth: VAULT_RECOVERY });
        expect((await put('/api/v1/vault/password', body)).status).toBe(204);
        const other = await anotherSession();
        expect((await unlock(other, VAULT_PASSWORD)).status).toBe(401);
        expect((await unlock(other, NEW_PASSWORD)).status).toBe(200);
        expect((await unlock(other, VAULT_RECOVERY, 'recovery')).status).toBe(200);
        expect(await count('vault_keyslots')).toBe(2);
    });

    it('凭恢复密钥改时：同样要解锁态；密钥不对是 401 并计入失败锁定；两种认证值不能混用', async () => {
        // 不说明是恢复密钥，就按二级密码核对
        expect((await put('/api/v1/vault/password', passwordBody({ current_auth: VAULT_RECOVERY }))).status).toBe(401);
        const wrong = passwordBody({ current_method: 'recovery', current_auth: VAULT_PASSWORD });
        for (let i = 1; i < THROTTLE.threshold; i++) {
            expect((await put('/api/v1/vault/password', wrong)).status).toBe(401);
        }
        const right = passwordBody({ current_method: 'recovery', current_auth: VAULT_RECOVERY });
        expect((await put('/api/v1/vault/password', right)).status).toBe(423);
        expect((await status(t)).params?.kdf_salt).toBe(SALT);
        expect((await unlock(await anotherSession(), VAULT_PASSWORD)).status).toBe(200);
    });

    it('没解锁时凭恢复密钥也不能改', async () => {
        await lock(t);
        const body = passwordBody({ current_method: 'recovery', current_auth: VAULT_RECOVERY });
        expect(await code(await put('/api/v1/vault/password', body))).toBe('vault_locked');
    });

    it('需要解锁态', async () => {
        await lock(t);
        const res = await put('/api/v1/vault/password', passwordBody());
        expect(res.status).toBe(423);
        expect(await code(res)).toBe('vault_locked');
    });

    it('当前的二级密码不对：401，什么都不改；猜错同样计入失败锁定', async () => {
        for (let i = 0; i < THROTTLE.threshold; i++) {
            const res = await put('/api/v1/vault/password', passwordBody({ current_auth: WRONG_VAULT_PASSWORD }));
            expect(res.status).toBe(401);
        }
        expect((await put('/api/v1/vault/password', passwordBody())).status).toBe(423);
        expect((await status(t)).params?.kdf_salt).toBe(SALT);
        expect((await unlock(await anotherSession(), VAULT_PASSWORD)).status).toBe(200);
    });

    it('新的参数不合格时被拒绝', async () => {
        const bad: Record<string, unknown>[] = [
            { kdf: { ...KDF, memory_kib: 1024 } },
            { kdf_salt: 'AAAA' },
            { password_auth: 'AAAA' },
            { password_slot: { id: NEW_SLOT.id, wrapped_vk: wrappedKey(ENVELOPE_KIND.wrappedDek) } },
        ];
        for (const fields of bad) {
            expect((await put('/api/v1/vault/password', passwordBody(fields))).status, JSON.stringify(fields)).toBe(
                400,
            );
        }
        expect((await unlock(await anotherSession(), VAULT_PASSWORD)).status).toBe(200);
    });

    it('重新生成恢复密钥：旧的恢复密钥作废，二级密码不受影响', async () => {
        const next = { id: id(0xb012), wrapped_vk: wrappedKey(ENVELOPE_KIND.keyslot, 8) };
        const res = await put('/api/v1/vault/recovery', {
            current_auth: VAULT_PASSWORD,
            recovery_auth: authValue(32),
            recovery_slot: next,
        });
        expect(res.status).toBe(204);

        const other = await anotherSession();
        expect((await unlock(other, VAULT_RECOVERY, 'recovery')).status).toBe(401);
        const ok = await unlock(other, authValue(32), 'recovery');
        expect(((await ok.json()) as { keyslot: unknown }).keyslot).toEqual({ ...next, kind: 'recovery' });
        expect((await unlock(other, VAULT_PASSWORD)).status).toBe(200);
    });

    it('重新生成恢复密钥也要解锁态和当前的二级密码', async () => {
        const body = {
            current_auth: WRONG_VAULT_PASSWORD,
            recovery_auth: authValue(32),
            recovery_slot: { id: id(0xb012), wrapped_vk: wrappedKey(ENVELOPE_KIND.keyslot, 8) },
        };
        expect((await put('/api/v1/vault/recovery', body)).status).toBe(401);
        await lock(t);
        expect((await put('/api/v1/vault/recovery', { ...body, current_auth: VAULT_PASSWORD })).status).toBe(423);
        expect((await unlock(t, VAULT_RECOVERY, 'recovery')).status).toBe(200);
    });
});

describe('删除私密笔记本', () => {
    const remove = (as: Claimed = t) => as.send('DELETE', '/api/v1/vault', {}, { cookie: as.cookie });

    beforeEach(async () => {
        await createVault(t);
    });

    it('空的可以删除：校验值、密钥槽、所有会话的解锁态、失败计数都清掉；之后可以重新创建', async () => {
        const other = await anotherSession();
        await unlock(other);
        await unlock(await anotherSession(), WRONG_VAULT_PASSWORD);
        expect(await count('auth_throttle')).toBe(2);

        expect((await remove()).status).toBe(204);
        expect(await count('vault')).toBe(0);
        expect(await count('vault_keyslots')).toBe(0);
        expect(await count('auth_throttle')).toBe(0);
        expect(await status(t)).toMatchObject({ exists: false, unlocked: false });
        expect((await status(other)).unlocked).toBe(false);
        expect((await get(other, '/api/v1/sync/changes?scope=vault&cursor=0')).status).toBe(423);
        expect((await unlock(t)).status).toBe(404);

        // 重新创建：换一个二级密码，旧的不再有效
        await createVault(t, { password_auth: authValue(41), vk_id: id(0xa002) });
        expect((await unlock(await anotherSession(), VAULT_PASSWORD)).status).toBe(401);
        expect((await unlock(await anotherSession(), authValue(41))).status).toBe(200);
    });

    it('里面还有内容（回收站里的也算）时拒绝，并说明还剩多少；什么都不删', async () => {
        await vaultPush(t, vaultFolderPut(1), vaultNoteCreate(2), vaultNoteCreate(3));
        const res = await remove();
        expect(res.status).toBe(409);
        expect(await errorOf(res)).toMatchObject({
            code: 'conflict',
            details: { reason: 'vault_not_empty', notes: 2, folders: 1 },
        });
        expect(await count('vault')).toBe(1);
        expect(await count('vault_keyslots')).toBe(2);
        expect((await status(t)).unlocked).toBe(true);

        // 进了回收站还不算删掉
        await vaultPush(
            t,
            { type: 'note.delete', id: id(2) },
            { type: 'note.delete', id: id(3) },
            { type: 'folder.delete', id: id(1) },
        );
        expect(await errorOf(await remove())).toMatchObject({ details: { notes: 2, folders: 1 } });

        // 彻底删除之后才行
        await vaultPush(
            t,
            { type: 'note.purge', id: id(2) },
            { type: 'note.purge', id: id(3) },
            { type: 'folder.purge', id: id(1) },
        );
        expect((await remove()).status).toBe(204);
    });

    it('上着锁也可以删除空的（忘了二级密码和恢复密钥、里面又没有东西时重新开始）；普通区的内容不受影响', async () => {
        await apply(t, noteCreate(1));
        await lock(t);
        expect((await remove()).status).toBe(204);
        expect(await count('notes')).toBe(1);
    });

    it('需要最近再次验证过身份；没有创建时是 404；未登录是 401', async () => {
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        const denied = await remove();
        expect(denied.status).toBe(403);
        expect(await code(denied)).toBe('reauth_required');
        expect(await count('vault')).toBe(1);

        await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        expect((await remove()).status).toBe(204);
        expect((await remove()).status).toBe(404);
        expect((await t.send('DELETE', '/api/v1/vault', {})).status).toBe(401);
    });

    it('运维手册里直接清库的语句（忘了二级密码和恢复密钥、里面又有内容时用）能跑通，普通区不受影响', async () => {
        await apply(t, noteCreate(1));
        await vaultPush(t, vaultFolderPut(2), vaultNoteCreate(3, { folder_id: id(2) }), vaultNoteCreate(4));
        await vaultPush(t, { type: 'note.delete', id: id(4) });
        const epoch = (await head()) as unknown as { epoch: number };

        // 与 docs/16-deployment.md 第 8.6 节的语句一致，改一处要改另一处
        const statements = [
            `DELETE FROM note_attachments WHERE note_id IN (SELECT id FROM notes WHERE scope = 'vault')`,
            `DELETE FROM note_contents WHERE note_id IN (SELECT id FROM notes WHERE scope = 'vault')`,
            `DELETE FROM notes WHERE scope = 'vault'`,
            `DELETE FROM folders WHERE scope = 'vault'`,
            `UPDATE attachments SET unreferenced_at = 0 WHERE scope = 'vault' AND status = 'committed'`,
            `DELETE FROM vault_keyslots`,
            `DELETE FROM vault`,
            `UPDATE sessions SET vault_unlocked_until = NULL, vault_unlock_started = NULL`,
            `UPDATE instance SET sync_epoch = sync_epoch + 1`,
        ];
        for (const sql of statements) await row(sql);

        expect(await status(t)).toMatchObject({ exists: false, unlocked: false });
        expect(await count('notes')).toBe(1);
        expect(await count('note_contents')).toBe(1);
        expect(await count('folders')).toBe(0);
        expect(((await head()) as unknown as { epoch: number }).epoch).toBe(epoch.epoch + 1);
        // 可以重新创建
        await createVault(t, { vk_id: id(0xa003) });
        expect((await vaultChanges(t)).vault_notes).toEqual([]);
    });

    it('Passkey 的密钥槽一起删除，Passkey 本身留着（还能用来登录）', async () => {
        await row(
            `INSERT INTO passkeys (id, credential_id, public_key, sign_count, name, prf_capable, created_at)
             VALUES ('p1', 'c1', 'x', 0, 'n', 1, 0)`,
        );
        await row(
            `INSERT INTO vault_keyslots (id, kind, passkey_id, prf_salt, wrapped_vk, created_at)
             VALUES ('s1', 'passkey', 'p1', 'salt', 'x', 0)`,
        );
        expect((await remove()).status).toBe(204);
        expect(await count('vault_keyslots')).toBe(0);
        expect(await count('passkeys')).toBe(1);
    });
});

describe('重建私密笔记本：整个清空', () => {
    const reset = (as: Claimed = t) => as.post('/api/v1/vault/reset', {}, { cookie: as.cookie });

    beforeEach(async () => {
        await createVault(t);
    });

    it('不要求里面是空的，也不要求解锁：内容全部清掉，私密笔记本不存在了，之后可以重新创建', async () => {
        await apply(t, noteCreate(1));
        await vaultPush(
            t,
            vaultFolderPut(2),
            vaultFolderPut(3, { parent_id: id(2) }),
            vaultNoteCreate(4, { folder_id: id(3) }),
            vaultNoteCreate(5),
        );
        await vaultPush(t, { type: 'note.delete', id: id(5) });
        const other = await anotherSession();
        await unlock(other);
        // 模拟「二级密码和恢复密钥都丢了」：这个会话上着锁
        await lock(t);

        const res = await reset();
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ done: true, notes: 0, folders: 0 });

        expect(await status(t)).toMatchObject({ exists: false, unlocked: false });
        expect((await status(other)).unlocked).toBe(false);
        expect(await row(`SELECT COUNT(*) AS n FROM notes WHERE scope = 'vault'`)).toEqual({ n: 0 });
        expect(await row(`SELECT COUNT(*) AS n FROM folders WHERE scope = 'vault'`)).toEqual({ n: 0 });
        expect(await count('vault_keyslots')).toBe(0);
        // 密文的正文也没了；普通区的内容不受影响
        expect(await count('note_contents')).toBe(1);
        expect(await count('notes')).toBe(1);
        // 别的设备靠墓碑得知这些条目没了
        const gone = await row<{ n: number }>(`SELECT COUNT(*) AS n FROM tombstones WHERE scope = 'vault'`);
        expect(gone?.n).toBe(4);

        // 重新创建：新的二级密码，里面是空的
        await createVault(t, { password_auth: authValue(51), vk_id: id(0xa004) });
        const page = await vaultChanges(t);
        expect(page.vault_notes).toEqual([]);
        expect(page.vault_folders).toEqual([]);
        expect(page.deleted.length).toBe(4);
    });

    it('内容很多时分几次完成：没清完时说明还剩多少，再来一次接着清', async () => {
        const total = SYNC.purgeBatchSize * SYNC.purgeBatchesPerRequest + 150;
        await db
            .prepare(
                `INSERT INTO notes (id, scope, meta_enc, wrapped_dek, format, schema_version, content_version,
                                    content_size, created_at, updated_at, change_seq)
                 SELECT printf('00000000-0000-7000-9000-%012x', i), 'vault', 'm', 'w', 'markdown', 0, 1, 1, 0, 0, 0
                 FROM (WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1) SELECT i FROM n)`,
            )
            .bind(total)
            .run();

        const first = (await (await reset()).json()) as { done: boolean; notes: number; folders: number };
        expect(first).toEqual({ done: false, notes: 150, folders: 0 });
        expect((await status(t)).exists).toBe(true);

        const second = (await (await reset()).json()) as { done: boolean };
        expect(second.done).toBe(true);
        expect(await count('vault')).toBe(0);
    });

    it('需要最近再次验证过身份；没有创建时是 404；未登录是 401', async () => {
        await vaultPush(t, vaultNoteCreate(1));
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        const denied = await reset();
        expect(denied.status).toBe(403);
        expect(await code(denied)).toBe('reauth_required');
        expect(await count('notes')).toBe(1);

        await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        expect((await reset()).status).toBe(200);
        expect((await reset()).status).toBe(404);
        expect((await t.post('/api/v1/vault/reset', {})).status).toBe(401);
    });

    it('与删除是两条路：有内容时删除被拒绝，重建不受这个限制', async () => {
        await vaultPush(t, vaultNoteCreate(1));
        expect((await t.send('DELETE', '/api/v1/vault', {}, { cookie: t.cookie })).status).toBe(409);
        expect(await count('vault')).toBe(1);
        expect(((await (await reset()).json()) as { done: boolean }).done).toBe(true);
    });
});

describe('加密导出用的密钥材料', () => {
    beforeEach(async () => {
        await createVault(t);
    });

    it('解锁态加最近再次验证过：给出盐、参数和两个必备的密钥槽；不含校验值', async () => {
        const res = await get(t, '/api/v1/vault/keyslots');
        expect(res.status).toBe(200);
        const body = (await res.json()) as { params: unknown; keyslots: unknown[] };
        expect(body.params).toMatchObject({ vk_id: VK_ID, kdf_salt: SALT, kdf: KDF });
        expect(body.keyslots).toEqual([
            { ...PASSWORD_SLOT, kind: 'password' },
            { ...RECOVERY_SLOT, kind: 'recovery' },
        ]);
        expect(JSON.stringify(body)).not.toContain('verifier');
    });

    it('没有解锁是 423；解锁了但没有再次验证是 403', async () => {
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        const stale = await get(t, '/api/v1/vault/keyslots');
        expect(stale.status).toBe(403);
        expect(await code(stale)).toBe('reauth_required');

        await lock(t);
        await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        const locked = await get(t, '/api/v1/vault/keyslots');
        expect(locked.status).toBe(423);
        expect(await locked.text()).not.toContain(PASSWORD_SLOT.wrapped_vk);
    });
});

describe('私密流：文件夹和笔记', () => {
    beforeEach(async () => {
        await createVault(t);
    });

    it('新建的私密文件夹和笔记：数据库里没有任何明文列', async () => {
        const [folder, note] = await vaultPush(t, vaultFolderPut(1), vaultNoteCreate(10, { folder_id: id(1) }));
        expect(folder).toMatchObject({ status: 'ok', change_seq: 1 });
        expect(folder?.folder).toBeUndefined();
        expect(folder?.vault_folder).toMatchObject({
            id: id(1),
            parent_id: null,
            meta_enc: envelope(ENVELOPE_KIND.folderMeta, 12, 1),
            wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek, 1),
            sort_key: 'a1',
            deleted_at: null,
        });
        expect(folder?.vault_folder).not.toHaveProperty('name');

        expect(note).toMatchObject({ status: 'ok', change_seq: 2, content_version: 1 });
        expect(note?.note).toBeUndefined();
        expect(note?.vault_note).toMatchObject({
            id: id(10),
            folder_id: id(1),
            meta_enc: envelope(ENVELOPE_KIND.noteMeta, 20, 10),
            format: 'markdown',
            pinned: false,
            content_version: 1,
        });
        expect(note?.vault_note).not.toHaveProperty('title');

        expect(await row(`SELECT scope, name FROM folders WHERE id = ?`, id(1))).toEqual({
            scope: 'vault',
            name: null,
        });
        expect(await row(`SELECT scope, title, excerpt FROM notes WHERE id = ?`, id(10))).toEqual({
            scope: 'vault',
            title: null,
            excerpt: null,
        });
        expect(await row(`SELECT doc, markdown, content_enc FROM note_contents WHERE note_id = ?`, id(10))).toEqual({
            doc: null,
            markdown: null,
            content_enc: envelope(ENVELOPE_KIND.noteContent, 100, 10),
        });
    });

    it('两条流的序号互相独立', async () => {
        await push(t, folderPut(1), noteCreate(2));
        await vaultPush(t, vaultFolderPut(3));
        expect(await seqOf()).toBe(2);
        expect(await vaultSeq()).toBe(1);
        expect(await head()).toMatchObject({ normal: 2, vault: 1 });
    });

    it('拉取私密流：只有私密条目，放在 vault_ 开头的数组里；普通流里没有它们', async () => {
        await push(t, folderPut(1), noteCreate(2));
        await vaultPush(t, vaultFolderPut(3), vaultNoteCreate(4, { format: 'rich', schema_version: 1 }));

        const page = await vaultChanges(t);
        expect(page).toMatchObject({
            seq: 2,
            folders: [],
            notes: [],
            attachments: [],
            next_cursor: 2,
            has_more: false,
        });
        expect(page.vault_folders.map((f) => f.id)).toEqual([id(3)]);
        expect(page.vault_notes.map((n) => [n.id, n.format, n.schema_version])).toEqual([[id(4), 'rich', 1]]);
        expect(JSON.stringify(page)).not.toContain('content_enc');

        const normal = await changes(t);
        expect(normal.folders.map((f) => f.id)).toEqual([id(1)]);
        expect(normal.notes.map((n) => n.id)).toEqual([id(2)]);
        expect(normal).toMatchObject({ vault_folders: [], vault_notes: [], vault_attachments: [] });
    });

    it('批量取正文：私密流返回密文', async () => {
        await vaultPush(t, vaultNoteCreate(4), vaultNoteCreate(5));
        const res = await t.post(
            '/api/v1/sync/contents',
            { scope: 'vault', ids: [id(5), id(4), id(9)] },
            { cookie: t.cookie },
        );
        expect(await res.json()).toEqual({
            contents: [],
            vault_contents: [
                {
                    id: id(5),
                    format: 'markdown',
                    schema_version: 0,
                    content_version: 1,
                    content_enc: envelope(ENVELOPE_KIND.noteContent, 100, 5),
                },
                {
                    id: id(4),
                    format: 'markdown',
                    schema_version: 0,
                    content_version: 1,
                    content_enc: envelope(ENVELOPE_KIND.noteContent, 100, 4),
                },
            ],
            remaining_ids: [],
            missing_ids: [id(9)],
        });
        // 用普通流的名义取不到私密笔记的正文
        const asNormal = await t.post('/api/v1/sync/contents', { scope: 'normal', ids: [id(4)] }, { cookie: t.cookie });
        expect(await asNormal.json()).toMatchObject({ contents: [], vault_contents: [], missing_ids: [id(4)] });
    });

    it('上锁之后：拉取、取正文、推送都是 423', async () => {
        await vaultPush(t, vaultNoteCreate(4));
        await lock(t);
        const calls = [
            get(t, '/api/v1/sync/changes?scope=vault&cursor=0'),
            t.post('/api/v1/sync/contents', { scope: 'vault', ids: [id(4)] }, { cookie: t.cookie }),
            t.post(
                '/api/v1/sync/push',
                { scope: 'vault', mutations: [{ mutation_id: 'mutation-locked-01', ...vaultFolderPut(1) }] },
                { cookie: t.cookie },
            ),
        ];
        for (const res of await Promise.all(calls)) {
            expect(res.status).toBe(423);
            expect(await res.text()).not.toContain(envelope(ENVELOPE_KIND.noteContent, 100, 4));
        }
        expect(await count('folders')).toBe(0);
    });

    it('私密流里带了明文字段的变更被拒绝，什么都不写', async () => {
        const results = await vaultPush(
            t,
            vaultFolderPut(1, { name: '工资' }),
            vaultNoteCreate(2, { title: '日记' }),
            vaultNoteCreate(3, { markdown: '# 正文' }),
            vaultNoteCreate(4, { excerpt: '摘要' }),
            vaultNoteCreate(5, { format: 'rich', schema_version: 1, doc: '{"type":"doc"}' }),
        );
        for (const result of results) {
            expect(result).toMatchObject({
                status: 'rejected',
                error: { code: 'invalid_request', details: { reason: 'plaintext_in_vault' } },
            });
        }
        expect(await count('folders')).toBe(0);
        expect(await count('notes')).toBe(0);
        expect(await vaultSeq()).toBe(0);

        // 已有的条目改名、改标题、改正文时带明文同样不行
        await vaultPush(t, vaultFolderPut(1), vaultNoteCreate(2));
        const updates = await vaultPush(
            t,
            { type: 'folder.put', id: id(1), name: '工资' },
            { type: 'note.put_meta', id: id(2), title: '日记' },
            vaultContentPut(2, 1, 7, { markdown: '# 正文' }),
        );
        expect(updates.map((r) => r.error?.details?.reason)).toEqual(Array(3).fill('plaintext_in_vault'));
        expect(await vaultSeq()).toBe(2);
    });

    it('普通流里带了密文字段的变更被拒绝', async () => {
        const results = await push(
            t,
            folderPut(1, { meta_enc: envelope(ENVELOPE_KIND.folderMeta) }),
            noteCreate(2, { wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek) }),
            noteCreate(3, { content_enc: envelope(ENVELOPE_KIND.noteContent, 100) }),
        );
        expect(results.map((r) => r.error?.details?.reason)).toEqual(Array(3).fill('ciphertext_in_normal'));
        expect(await count('folders')).toBe(0);
        expect(await count('notes')).toBe(0);
    });

    it('不是合法信封的密文被拒绝：缺字段、种类不对、长度不对、明文冒充', async () => {
        const results = await vaultPush(
            t,
            { type: 'folder.put', id: id(1), sort_key: 'a', wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek) },
            vaultFolderPut(2, { wrapped_dek: undefined }),
            // 把笔记的元数据密文放进了文件夹
            vaultFolderPut(3, { meta_enc: envelope(ENVELOPE_KIND.noteMeta) }),
            vaultFolderPut(4, { wrapped_dek: wrappedKey(ENVELOPE_KIND.keyslot) }),
            vaultFolderPut(5, { wrapped_dek: envelope(ENVELOPE_KIND.wrappedDek, 31) }),
            vaultNoteCreate(6, { meta_enc: 'x'.repeat(80) }),
            vaultNoteCreate(7, { content_enc: envelope(ENVELOPE_KIND.noteMeta, 100) }),
            vaultNoteCreate(8, { wrapped_dek: undefined }),
            vaultNoteCreate(9, { content_enc: undefined }),
        );
        expect(results.map((r) => [r.status, r.error?.code])).toEqual(Array(9).fill(['rejected', 'invalid_request']));
        expect(await count('folders')).toBe(0);
        expect(await count('notes')).toBe(0);
    });

    it('密文超长：too_large', async () => {
        // 正文密文的上限是 768 KiB（Base64URL 之后的字符数）
        const exact = envelope(ENVELOPE_KIND.noteContent, 768 * 1024 - 44);
        expect(exact.length).toBe(VAULT.contentEncChars);
        expect((await vaultApply(t, vaultNoteCreate(1, { content_enc: exact }))).status).toBe('ok');
        expect(await row(`SELECT content_size FROM notes WHERE id = ?`, id(1))).toEqual({ content_size: exact.length });

        const over = envelope(ENVELOPE_KIND.noteContent, 768 * 1024 - 44 + 3);
        expect(await vaultApply(t, vaultNoteCreate(2, { content_enc: over }))).toMatchObject({
            status: 'rejected',
            error: { code: 'too_large', details: { field: 'content_enc' } },
        });
        const bigMeta = envelope(ENVELOPE_KIND.noteMeta, VAULT.noteMetaEncChars);
        expect((await vaultApply(t, vaultNoteCreate(3, { meta_enc: bigMeta }))).error?.code).toBe('too_large');
    });

    it('笔记的类型和 schema 版本是明文，规则与普通区相同', async () => {
        const results = await vaultPush(
            t,
            vaultNoteCreate(1, { format: 'rich', schema_version: 0 }),
            vaultNoteCreate(2, { format: 'markdown', schema_version: 1 }),
            vaultNoteCreate(3, { format: 'pdf' }),
        );
        expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
    });

    it('保存正文：乐观并发。版本对上才写，版本号加 1；过期的得到 conflict 和当前的元数据', async () => {
        await vaultApply(t, vaultNoteCreate(1));
        const saved = await vaultApply(t, vaultContentPut(1, 1, 7));
        expect(saved).toMatchObject({ status: 'ok', content_version: 2, change_seq: 2 });
        expect(await row(`SELECT content_enc FROM note_contents WHERE note_id = ?`, id(1))).toEqual({
            content_enc: envelope(ENVELOPE_KIND.noteContent, 100, 7),
        });

        const stale = await vaultApply(t, vaultContentPut(1, 1, 8));
        expect(stale).toMatchObject({ status: 'conflict', content_version: 2 });
        expect(stale.vault_note).toMatchObject({ id: id(1), content_version: 2 });
        expect(stale.note).toBeUndefined();
        expect(await vaultSeq()).toBe(2);
    });

    it('同一个保存再来一次（响应丢了）：按成功处理，不是冲突', async () => {
        await vaultApply(t, vaultNoteCreate(1));
        const mutation = { ...vaultContentPut(1, 1, 7), mutation_id: 'mutation-retry-0001' };
        expect((await vaultApply(t, mutation)).status).toBe('ok');
        expect(await vaultApply(t, mutation)).toMatchObject({ status: 'ok', content_version: 2 });
        expect(await vaultSeq()).toBe(2);
    });

    it('响应丢了、重发之前别处改了标题：正文的密文和现在的一样，按已经存上处理，不算冲突、不再写（D44）', async () => {
        await vaultApply(t, vaultNoteCreate(1));
        const mutation = { ...vaultContentPut(1, 1, 7), mutation_id: 'mutation-retry-0002' };
        expect((await vaultApply(t, mutation)).status).toBe('ok');
        const renamed = envelope(ENVELOPE_KIND.noteMeta, 24, 9);
        await vaultApply(t, { type: 'note.put_meta', id: id(1), meta_enc: renamed });
        const before = await vaultSeq();
        expect(await vaultApply(t, mutation)).toMatchObject({ status: 'ok', content_version: 2 });
        expect(await vaultSeq()).toBe(before);
        expect(await row(`SELECT meta_enc FROM notes WHERE id = ?`, id(1))).toEqual({ meta_enc: renamed });
    });

    it('改标题的响应丢了、重发之前别处又改了标题：处理过的变更里有它，重发不再写，别处的标题留着（D44）', async () => {
        await vaultApply(t, vaultNoteCreate(1));
        const mine = envelope(ENVELOPE_KIND.noteMeta, 24, 3);
        const mutation = { type: 'note.put_meta', id: id(1), meta_enc: mine, mutation_id: 'mutation-retry-0003' };
        expect((await vaultApply(t, mutation)).status).toBe('ok');
        const theirs = envelope(ENVELOPE_KIND.noteMeta, 24, 4);
        await vaultApply(t, { type: 'note.put_meta', id: id(1), meta_enc: theirs });
        const before = await vaultSeq();
        expect(await vaultApply(t, mutation)).toMatchObject({ status: 'ok', vault_note: { meta_enc: theirs } });
        expect(await vaultSeq()).toBe(before);
        expect(
            await row(`SELECT scope, entity_type FROM applied_mutations WHERE mutation_id = ?1`, mutation.mutation_id),
        ).toEqual({ scope: 'vault', entity_type: 'note' });
    });

    it('保存正文时可以一起换元数据的密文（摘要变了）；不带就保持原样', async () => {
        await vaultApply(t, vaultNoteCreate(1));
        const original = envelope(ENVELOPE_KIND.noteMeta, 20, 1);
        await vaultApply(t, vaultContentPut(1, 1, 7));
        expect(await row(`SELECT meta_enc FROM notes WHERE id = ?`, id(1))).toEqual({ meta_enc: original });

        const next = envelope(ENVELOPE_KIND.noteMeta, 30, 5);
        await vaultApply(t, vaultContentPut(1, 2, 8, { meta_enc: next }));
        expect(await row(`SELECT meta_enc, content_version FROM notes WHERE id = ?`, id(1))).toEqual({
            meta_enc: next,
            content_version: 3,
        });
    });

    it('改标题、移动、置顶：只改出现的字段；值没变时不写', async () => {
        await vaultPush(t, vaultFolderPut(1), vaultNoteCreate(2));
        const renamed = envelope(ENVELOPE_KIND.noteMeta, 24, 9);
        const result = await vaultApply(t, { type: 'note.put_meta', id: id(2), meta_enc: renamed, pinned: true });
        expect(result.vault_note).toMatchObject({ meta_enc: renamed, pinned: true, folder_id: null });

        const moved = await vaultApply(t, { type: 'note.put_meta', id: id(2), folder_id: id(1) });
        expect(moved.vault_note).toMatchObject({ meta_enc: renamed, pinned: true, folder_id: id(1) });

        const before = await vaultSeq();
        await vaultApply(t, { type: 'note.put_meta', id: id(2), meta_enc: renamed, pinned: true, folder_id: id(1) });
        expect(await vaultSeq()).toBe(before);

        const folderRenamed = envelope(ENVELOPE_KIND.folderMeta, 16, 9);
        const folder = await vaultApply(t, { type: 'folder.put', id: id(1), meta_enc: folderRenamed });
        expect(folder.vault_folder).toMatchObject({
            meta_enc: folderRenamed,
            wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek, 1),
        });
    });

    it('两棵树互不相连：私密条目不能放进普通区的文件夹，反过来也不行', async () => {
        await apply(t, folderPut(1));
        await vaultApply(t, vaultFolderPut(2));
        // 目标文件夹在另一棵树上，等于不存在：改放到根下
        expect(await vaultApply(t, vaultNoteCreate(3, { folder_id: id(1) }))).toMatchObject({
            status: 'adjusted',
            vault_note: { folder_id: null },
        });
        expect(await vaultApply(t, vaultFolderPut(4, { parent_id: id(1) }))).toMatchObject({
            status: 'adjusted',
            vault_folder: { parent_id: null },
        });
        expect(await apply(t, noteCreate(5, { folder_id: id(2) }))).toMatchObject({
            status: 'adjusted',
            note: { folder_id: null },
        });
    });

    it('一个 id 只能属于一棵树：普通区已有的 id 不能在私密流里新建', async () => {
        await apply(t, noteCreate(1));
        const result = await vaultApply(t, vaultNoteCreate(1));
        expect(result.status).toBe('rejected');
        expect(await row(`SELECT scope FROM notes WHERE id = ?`, id(1))).toEqual({ scope: 'normal' });
        // 用私密流去改普通区的笔记：对私密流来说它不存在
        expect((await vaultApply(t, vaultContentPut(1, 1, 7))).status).toBe('gone');
        expect((await vaultApply(t, { type: 'note.delete', id: id(1) })).status).toBe('gone');
        expect((await vaultApply(t, { type: 'note.purge', id: id(1) })).status).toBe('gone');
        expect(await count('notes')).toBe(1);
    });

    it('回收站、恢复、物理删除：墓碑进私密流，不进普通流', async () => {
        await vaultPush(t, vaultFolderPut(1), vaultNoteCreate(2, { folder_id: id(1) }), vaultNoteCreate(3));
        const trashed = await vaultApply(t, { type: 'note.delete', id: id(3) });
        expect(trashed.vault_note?.deleted_at).toBe(t.clock.now());
        expect((await vaultApply(t, { type: 'note.restore', id: id(3) })).vault_note?.deleted_at).toBeNull();

        await vaultApply(t, { type: 'note.purge', id: id(3) });
        await vaultApply(t, { type: 'folder.purge', id: id(1) });
        const page = await vaultChanges(t);
        expect(page.vault_folders).toEqual([]);
        expect(page.vault_notes).toEqual([]);
        expect(page.deleted.map((d) => `${d.type}:${d.id}`).sort()).toEqual(
            [`folder:${id(1)}`, `note:${id(2)}`, `note:${id(3)}`].sort(),
        );
        expect((await changes(t)).deleted).toEqual([]);
        // 物理删除过的 id 不能再用
        expect((await vaultApply(t, vaultNoteCreate(3))).status).toBe('gone');
    });
});

describe('普通区的接口看不到私密条目', () => {
    beforeEach(async () => {
        await createVault(t);
        await push(t, folderPut(1), noteCreate(2, { title: '公开的笔记', markdown: '公开的正文' }));
        await vaultPush(t, vaultFolderPut(3), vaultNoteCreate(4), vaultNoteCreate(5));
        await vaultApply(t, { type: 'note.delete', id: id(5) });
    });

    it('文件夹树、笔记列表、单篇、回收站、搜索里都没有', async () => {
        const folders = (await (await get(t, '/api/v1/folders')).json()) as { items: { id: string }[] };
        expect(folders.items.map((f) => f.id)).toEqual([id(1)]);

        const notes = (await (await get(t, '/api/v1/notes')).json()) as { items: { id: string }[] };
        expect(notes.items.map((n) => n.id)).toEqual([id(2)]);

        expect((await get(t, `/api/v1/notes/${id(4)}`)).status).toBe(404);

        const trash = (await (await get(t, '/api/v1/trash')).json()) as { notes: unknown[]; folders: unknown[] };
        expect(trash.notes).toEqual([]);

        // 密文是 Base64URL，搜它里面出现的字符也搜不到私密笔记
        const search = (await (await get(t, '/api/v1/search?q=A')).json()) as { items: { id: string }[] };
        expect(search.items.map((n) => n.id)).not.toContain(id(4));
    });

    it('普通区的写接口动不了私密条目', async () => {
        const headers = { cookie: t.cookie };
        const patched = await t.send(
            'PATCH',
            `/api/v1/notes/${id(4)}`,
            { mutation_id: 'mutation-x-000001', title: 'x' },
            headers,
        );
        expect(patched.status).toBe(410);
        const trashed = await t.send('DELETE', `/api/v1/notes/${id(4)}`, {}, headers);
        expect(trashed.status).toBe(410);
        const purged = await t.send('DELETE', `/api/v1/trash/note/${id(5)}`, {}, headers);
        expect(purged.status).toBe(410);
        const restored = await t.post(`/api/v1/trash/note/${id(5)}/restore`, {}, headers);
        expect(restored.status).toBe(410);
        expect(await count('notes')).toBe(3);
    });

    it('私密笔记不能分享', async () => {
        const res = await t.post(`/api/v1/notes/${id(4)}/shares`, { expires_in_hours: 24 }, { cookie: t.cookie });
        expect(res.status).toBe(404);
        expect(await count('shares')).toBe(0);
    });

    it('回收站到期清理对私密流同样生效，墓碑进私密流', async () => {
        const { runScheduled } = await import('../src/scheduled');
        const { env } = await import('cloudflare:workers');
        const { INSTANCE_SECRET, SETUP_TOKEN } = await import('./helpers');
        t.clock.advance(31 * 24 * HOUR);
        await runScheduled(
            { ...(env as never as object), INSTANCE_SECRET, SETUP_TOKEN } as never,
            t.runtime,
            t.clock,
            true,
        );
        expect(await row(`SELECT 1 FROM notes WHERE id = ?`, id(5))).toBeNull();
        expect(await row(`SELECT scope FROM tombstones WHERE id = ?`, id(5))).toEqual({ scope: 'vault' });
    });
});
