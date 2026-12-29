// 验证码器（M13）：只认 App 的会话、签名解锁、恢复、停用和重置、拉取和推送、换密钥、换手机的中转、清理。
// 设计见 docs/07-auth.md 第 12 节、docs/08-data-model.md 第 13 节、docs/09-sync-protocol.md 第 12 节、docs/10-api.md 第 2.9 节。
import { beforeEach, describe, expect, it } from 'vitest';
import vectors from '../../../packages/shared/vectors/otp.json';
import { OTP, THROTTLE } from '../src/config';
import { toBase64Url } from '../src/infra/crypto';
import {
    isSmallOrderPublicKey,
    isValidSlotSignature,
    type OtpPurpose,
    otpSignedMessage,
    otpSlotMessage,
    rekeyListDigest,
    verifyEd25519,
} from '../src/infra/otp-signature';
import { createServices } from '../src/container';
import type { SessionRow } from '../src/repositories/session.repository';
import { runScheduled } from '../src/scheduled';
import { createClaimedApp, deployBindings, PASSWORD, resetDatabase } from './helpers';
import { type Claimed, get, row } from './notes-helpers';
import {
    appSession,
    call,
    challenge,
    code,
    type Enabled,
    enable,
    fromB64,
    fromHex,
    itemData,
    itemId,
    json,
    newSigner,
    OTP_ID,
    type OtpChangesJson,
    otpChanges,
    pullAll,
    purge,
    pushOtp,
    put,
    recoverySlot,
    rekey,
    signerFromSeed,
    signFor,
    signSlot,
    transferContent,
    unlock,
} from './otp-helpers';

let t: Claimed;

beforeEach(async () => {
    await resetDatabase();
    t = await createClaimedApp();
});

interface StatusJson {
    enabled: boolean;
    otp?: { otp_id: string; root_public_key: string; recovery_public_key: string; rekeyed_at?: number };
    unlocked: boolean;
    unlocked_until?: number;
    seq?: number;
    recovery_slot?: string;
    recovery_slot_signature?: string | null;
}

const status = async (token: string): Promise<StatusJson> => json(await call(t, token, 'GET', '/api/v1/otp'));

// ---------------------------------------------------------------- 签名和消息（对照 otp.json）

describe('签名和消息的拼法和另外两套实现一致', () => {
    const content = (parts: { hex: string }[] | undefined): Uint8Array[] | null =>
        parts && parts.length > 0 ? parts.map((part) => fromHex(part.hex)) : null;

    it('每个用途的消息逐字节一致，签名都核对得过（Workers 的 WebCrypto）', async () => {
        for (const vector of vectors.signatures) {
            const message = await otpSignedMessage(
                vector.purpose as OtpPurpose,
                vector.otp_id,
                vector.challenge,
                content(vector.content_parts),
            );
            expect(toHex(message), vector.name).toBe(vector.message_hex);
            const ok = await verifyEd25519(fromHex(vector.public_key_hex), message, fromHex(vector.signature_hex));
            expect(ok, vector.name).toBe(true);
            // 由种子导入的私钥签出来的也一样（Ed25519 的签名是确定的）
            const signer = await signerFromSeed(fromHex(vector.seed_hex), fromHex(vector.public_key_hex));
            expect(toHex(fromB64(await signer.sign(message))), vector.name).toBe(vector.signature_hex);
        }
    });

    it('反例的签名一律不通过（用途、otp_id、挑战、内容被换过，S ≥ L）', async () => {
        for (const vector of vectors.negative.signatures) {
            const ok = await verifyEd25519(
                fromHex(vector.public_key_hex),
                new TextEncoder().encode(vector.message_utf8),
                fromHex(vector.signature_hex),
            );
            expect(ok, vector.name).toBe(false);
        }
    });

    it('小阶的签名公钥都认得出来', () => {
        for (const vector of vectors.negative.ed25519_small_order_public_keys) {
            expect(isSmallOrderPublicKey(fromHex(vector.public_key_hex)), vector.name).toBe(true);
        }
        for (const vector of vectors.signatures) {
            expect(isSmallOrderPublicKey(fromHex(vector.public_key_hex)), vector.name).toBe(false);
        }
    });

    it('恢复密钥槽的签名（otp-slot）：消息逐字节一致；向量里的签名能过，改一个字节、换一把公钥都不过', async () => {
        expect(vectors.slot_signatures.length).toBeGreaterThan(0);
        const keys = vectors.slot_signatures.map((vector) => vector.public_key_hex);
        expect(new Set(keys).size).toBeGreaterThan(1);
        for (const vector of vectors.slot_signatures) {
            const slot = fromHex(vector.recovery_slot_hex);
            const publicKey = fromHex(vector.public_key_hex);
            const signature = toBase64Url(fromHex(vector.signature_hex));
            const message = await otpSlotMessage(vector.otp_id, slot);
            expect(new TextDecoder().decode(message), vector.name).toBe(vector.message_utf8);
            expect(toHex(message), vector.name).toBe(vector.message_hex);
            expect(await isValidSlotSignature(publicKey, vector.otp_id, slot, signature), vector.name).toBe(true);
            // 由种子导入的私钥签出来的也一样
            const signer = await signerFromSeed(fromHex(vector.seed_hex), publicKey);
            expect(await signer.sign(message), vector.name).toBe(signature);

            const flipped = fromHex(vector.signature_hex);
            flipped[10]! ^= 1;
            expect(await isValidSlotSignature(publicKey, vector.otp_id, slot, toBase64Url(flipped))).toBe(false);
            const otherSlot = slot.slice();
            otherSlot[40]! ^= 1;
            expect(await isValidSlotSignature(publicKey, vector.otp_id, otherSlot, signature)).toBe(false);
            // 另一项的公钥（enable 和 rekey 是两把不同的根签名公钥）
            const wrongKey = fromHex(keys.find((key) => key !== vector.public_key_hex)!);
            expect(await isValidSlotSignature(wrongKey, vector.otp_id, slot, signature), vector.name).toBe(false);
        }
    });

    it('换密钥的条目清单摘要一致', async () => {
        const list = vectors.rekey.item_list as unknown as {
            entries: { item_id: string; version: number; envelope_sha256_hex: string }[];
            digest_hex: string;
        };
        const digest = await rekeyListDigest(
            list.entries.map((entry) => ({
                id: entry.item_id,
                version: entry.version,
                digest: fromHex(entry.envelope_sha256_hex),
            })),
        );
        expect(toHex(digest)).toBe(list.digest_hex);
    });
});

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

// ---------------------------------------------------------------- 只认 App 的会话

describe('只认 App 的会话', () => {
    it('网页的会话一律 403 app_only', async () => {
        for (const path of ['/api/v1/otp', '/api/v1/otp/challenge?purpose=unlock', '/api/v1/otp/changes?cursor=0']) {
            const res = await get(t, path);
            expect(res.status, path).toBe(403);
            expect(await code(res)).toBe('app_only');
        }
        const res = await t.post('/api/v1/otp/lock', {}, { cookie: t.cookie });
        expect(res.status).toBe(403);
    });

    it('令牌换个地方放也不行：网页的令牌放进 Authorization、App 的令牌放进 cookie，都是 403 app_only', async () => {
        const [cookieName, webToken] = t.cookie.split('=') as [string, string];
        const asBearer = await call(t, webToken, 'GET', '/api/v1/otp');
        expect(asBearer.status).toBe(403);
        expect(await code(asBearer)).toBe('app_only');

        const appToken = await appSession(t);
        const appCookie = `${cookieName}=${appToken}`;
        const read = await t.request('/api/v1/otp', { headers: { cookie: appCookie } });
        expect(read.status).toBe(403);
        expect(await code(read)).toBe('app_only');
        const write = await t.post('/api/v1/otp/lock', {}, { cookie: appCookie });
        expect(write.status).toBe(403);
        expect(await code(write)).toBe('app_only');
        // 同一个请求两样都带：按 cookie 认，也不行
        const both = await t.request('/api/v1/otp', {
            headers: { cookie: t.cookie, authorization: `Bearer ${appToken}` },
        });
        expect(both.status).toBe(403);
        expect(await code(both)).toBe('app_only');
        // App 自己照常
        expect((await call(t, appToken, 'GET', '/api/v1/otp')).status).toBe(200);
    });

    it('没有会话是 401', async () => {
        expect((await t.request('/api/v1/otp')).status).toBe(401);
    });

    it('实例的能力里有 otp', async () => {
        const meta = await json<{ capabilities: string[] }>(await t.request('/api/v1/meta'));
        expect(meta.capabilities).toContain('otp');
    });
});

// ---------------------------------------------------------------- 启用

describe('启用', () => {
    it('启用后状态里有两把公钥，启用的会话直接处于解锁态', async () => {
        const token = await appSession(t);
        expect(await status(token)).toEqual({ enabled: false, unlocked: false });
        const otp = await enable(t, token);
        const after = await status(token);
        expect(after.enabled).toBe(true);
        expect(after.otp).toMatchObject({
            otp_id: OTP_ID,
            root_public_key: otp.root.publicKey,
            recovery_public_key: otp.recovery.publicKey,
        });
        expect(after.unlocked).toBe(true);
        expect(after.seq).toBe(0);
        // 解锁着才给恢复密钥槽和它的签名（写加密备份用）
        expect(after.recovery_slot).toBe(otp.slot);
        expect(after.recovery_slot_signature).toBe(await signSlot(otp.root, otp.otpId, otp.slot));
        // 另一部手机看得到公钥，但没有解锁
        const other = await appSession(t, '新手机');
        const locked = await status(other);
        expect(locked).toMatchObject({ enabled: true, unlocked: false });
        expect(locked.recovery_slot).toBeUndefined();
        expect(locked.recovery_slot_signature).toBeUndefined();
    });

    it('已经启用了：409 otp_exists', async () => {
        const token = await appSession(t);
        await enable(t, token);
        await expect(enable(t, token, '4e8f1b63-0d52-4f9c-b7e4-6c3f9a2d1b08')).rejects.toThrow(/409/);
    });

    it('签名对不上、小阶的公钥、槽的种类不对都被拒绝', async () => {
        const token = await appSession(t);
        const root = await newSigner();
        const recovery = await newSigner();
        const slot = recoverySlot();
        const body = async (over: Record<string, unknown> = {}) => {
            const text = await challenge(t, token, 'enable');
            const content = [root.publicKeyBytes, recovery.publicKeyBytes, fromB64(slot)];
            return {
                otp_id: OTP_ID,
                root_public_key: root.publicKey,
                recovery_public_key: recovery.publicKey,
                recovery_slot: slot,
                recovery_slot_signature: await signSlot(root, OTP_ID, slot),
                challenge: text,
                root_signature: await signFor(root, 'enable', OTP_ID, text, content),
                recovery_signature: await signFor(recovery, 'enable', OTP_ID, text, content),
                ...over,
            };
        };
        // 恢复签名用根密钥签：401
        const swapped = await body();
        swapped.recovery_signature = swapped.root_signature;
        const res = await call(t, token, 'POST', '/api/v1/otp/enable', swapped);
        expect(res.status).toBe(401);
        expect(await code(res)).toBe('invalid_signature');

        // 槽的签名：恢复签名私钥签的、签的是别的槽、别的 otp_id，都是 401（和别的签名不对一样，计入失败锁定）
        for (const wrong of [
            await signSlot(recovery, OTP_ID, slot),
            await signSlot(root, OTP_ID, recoverySlot(2)),
            await signSlot(root, '4e8f1b63-0d52-4f9c-b7e4-6c3f9a2d1b08', slot),
        ]) {
            const bad = await call(
                t,
                token,
                'POST',
                '/api/v1/otp/enable',
                await body({ recovery_slot_signature: wrong }),
            );
            expect(bad.status).toBe(401);
            expect(await code(bad)).toBe('invalid_signature');
        }
        expect(await row(`SELECT fail_count FROM auth_throttle WHERE bucket LIKE 'otp:%'`)).toEqual({ fail_count: 4 });
        // 没带：接口的 schema 就挡住了
        const { recovery_slot_signature: _omitted, ...missing } = await body();
        expect((await call(t, token, 'POST', '/api/v1/otp/enable', missing)).status).toBe(400);

        // 小阶的公钥：400，不进签名核对
        const small = toBase64Url(fromHex(vectors.negative.ed25519_small_order_public_keys[0]!.public_key_hex));
        expect(
            (await call(t, token, 'POST', '/api/v1/otp/enable', await body({ root_public_key: small }))).status,
        ).toBe(400);
        // 槽不是种类 9 的信封
        const wrongSlot = toBase64Url(new Uint8Array(76).fill(1));
        expect(
            (await call(t, token, 'POST', '/api/v1/otp/enable', await body({ recovery_slot: wrongSlot }))).status,
        ).toBe(400);
        // id 写法不对（大写）
        expect(
            (await call(t, token, 'POST', '/api/v1/otp/enable', await body({ otp_id: OTP_ID.toUpperCase() }))).status,
        ).toBe(400);
        expect(await status(token)).toMatchObject({ enabled: false });
    });

    it('挑战：过期、用途不对、别的会话的都是 400 invalid_challenge', async () => {
        const token = await appSession(t);
        const otp = await enable(t, token);
        await call(t, token, 'POST', '/api/v1/otp/lock');

        const unlockWith = async (text: string, purpose: OtpPurpose = 'unlock') =>
            call(t, token, 'POST', '/api/v1/otp/unlock', {
                challenge: text,
                signature: await signFor(otp.root, purpose, otp.otpId, text, null),
            });

        // 用途不对
        const forDisable = await challenge(t, token, 'disable');
        let res = await unlockWith(forDisable, 'disable');
        expect(res.status).toBe(400);
        expect(await code(res)).toBe('invalid_challenge');

        // 别的会话的
        const other = await appSession(t, '别的手机');
        res = await unlockWith(await challenge(t, other, 'unlock'));
        expect(await code(res)).toBe('invalid_challenge');

        // 挑战顺带给出服务端此刻的时间：App 解锁时拿它对时
        const timed = await json<{ expires_at: number; server_time: number }>(
            await call(t, token, 'GET', '/api/v1/otp/challenge?purpose=unlock'),
        );
        expect(timed.server_time).toBe(t.clock.now());
        expect(timed.expires_at).toBe(t.clock.now() + OTP.challengeTtlMs);

        // 过期的
        const stale = await challenge(t, token, 'unlock');
        t.clock.advance(OTP.challengeTtlMs + 1);
        res = await unlockWith(stale);
        expect(await code(res)).toBe('invalid_challenge');

        // 改过的
        const fresh = await challenge(t, token, 'unlock');
        res = await unlockWith(`${fresh.slice(0, -2)}AA`);
        expect(await code(res)).toBe('invalid_challenge');

        // 挑战不计入失败锁定
        expect(await row(`SELECT 1 FROM auth_throttle WHERE bucket LIKE 'otp:%'`)).toBeNull();
        expect((await unlockWith(await challenge(t, token, 'unlock'))).status).toBe(200);
    });
});

// ---------------------------------------------------------------- 解锁

describe('解锁', () => {
    let owner: string;
    let otp: Enabled;

    beforeEach(async () => {
        owner = await appSession(t);
        otp = await enable(t, owner);
    });

    it('没解锁时拉取、推送是 423 otp_locked；签名解锁之后能用，上锁后又不能', async () => {
        const phone = await appSession(t, '另一部手机');
        let res = await otpChanges(t, phone);
        expect(res.status).toBe(423);
        expect(await code(res)).toBe('otp_locked');
        expect((await call(t, phone, 'POST', '/api/v1/otp/push', { mutations: [put(1, 0)] })).status).toBe(423);

        const unlocked = await json<{ unlocked_until: number }>(await unlock(t, phone, otp));
        expect(unlocked.unlocked_until).toBe(t.clock.now() + OTP.unlockTtlMs);
        expect((await otpChanges(t, phone)).status).toBe(200);

        expect((await call(t, phone, 'POST', '/api/v1/otp/lock')).status).toBe(204);
        res = await otpChanges(t, phone);
        expect(await code(res)).toBe('otp_locked');
        // 另一部手机上锁不影响启用的那部
        expect((await otpChanges(t, owner)).status).toBe(200);
    });

    it('有请求时顺延，自解锁起最长 1 小时', async () => {
        const start = t.clock.now();
        for (let i = 0; i < 12; i++) {
            t.clock.advance(6 * 60_000);
            const res = await otpChanges(t, owner);
            if (t.clock.now() < start + OTP.unlockMaxMs) expect(res.status, `第 ${i} 次`).toBe(200);
            else expect(res.status).toBe(423);
        }
        // 再签一次就好了
        expect((await unlock(t, owner, otp)).status).toBe(200);
        expect((await otpChanges(t, owner)).status).toBe(200);
    });

    it('10 分钟没有请求就过期', async () => {
        t.clock.advance(OTP.unlockTtlMs);
        expect((await otpChanges(t, owner)).status).toBe(423);
    });

    it('签名不对计入这个会话的失败锁定；锁着时对的签名也是 423', async () => {
        const phone = await appSession(t, '另一部手机');
        const stranger = await newSigner();
        for (let i = 0; i < THROTTLE.threshold; i++) {
            const res = await unlock(t, phone, otp, stranger);
            expect(res.status).toBe(401);
            expect(await code(res)).toBe('invalid_signature');
        }
        const res = await unlock(t, phone, otp);
        expect(res.status).toBe(423);
        expect(await code(res)).toBe('locked_out');
        // 别的会话不受影响：没有全局的桶
        await call(t, owner, 'POST', '/api/v1/otp/lock');
        expect((await unlock(t, owner, otp)).status).toBe(200);
        // 锁定过去之后，对的签名能解锁，计数清零
        t.clock.advance(THROTTLE.baseLockMs + 1);
        expect((await unlock(t, phone, otp)).status).toBe(200);
        expect(
            await row(`SELECT 1 FROM auth_throttle WHERE bucket = 'otp:' || ?`, await sessionIdOf(phone)),
        ).toBeNull();
    });

    it('网页锁屏时验证码器也上锁', async () => {
        await row(`UPDATE sessions SET locked_at = ?1 WHERE kind = 'app'`, t.clock.now());
        // 锁着屏的会话当作没有会话
        expect((await otpChanges(t, owner)).status).toBe(423);
    });

    it('写保护期间也能解锁、上锁，但不能推送', async () => {
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        await row(
            `INSERT INTO usage_daily (day, rows_written) VALUES (?, 99000)
             ON CONFLICT (day) DO UPDATE SET rows_written = excluded.rows_written`,
            day,
        );
        expect((await call(t, owner, 'POST', '/api/v1/otp/lock')).status).toBe(204);
        expect((await unlock(t, owner, otp)).status).toBe(200);
        expect((await otpChanges(t, owner)).status).toBe(200);
        const res = await call(t, owner, 'POST', '/api/v1/otp/push', { mutations: [put(1, 0)] });
        expect(res.status).toBe(503);
        expect(await code(res)).toBe('write_protected');
    });
});

async function sessionIdOf(token: string): Promise<string> {
    const me = await json<{ id: string }>(await call(t, token, 'GET', '/api/v1/auth/session'));
    return me.id;
}

// ---------------------------------------------------------------- 恢复

describe('恢复', () => {
    it('恢复签名取回恢复密钥槽，不解锁；根签名不能拿来恢复', async () => {
        const owner = await appSession(t);
        const otp = await enable(t, owner);
        const phone = await appSession(t, '新手机');
        const recover = async (signer = otp.recovery) => {
            const text = await challenge(t, phone, 'recovery');
            return call(t, phone, 'POST', '/api/v1/otp/recovery', {
                challenge: text,
                signature: await signFor(signer, 'recovery', otp.otpId, text, null),
            });
        };
        expect(await json(await recover())).toEqual({ otp_id: OTP_ID, recovery_slot: otp.slot });
        expect(await status(phone)).toMatchObject({ unlocked: false });
        expect((await recover(otp.root)).status).toBe(401);
        // 恢复签名也不能拿来解锁
        expect((await unlock(t, phone, otp, otp.recovery)).status).toBe(401);
    });

    it('没有启用时 404', async () => {
        const phone = await appSession(t);
        const res = await call(t, phone, 'POST', '/api/v1/otp/recovery', {
            challenge: await challenge(t, phone, 'recovery'),
            signature: toBase64Url(new Uint8Array(64)),
        });
        expect(res.status).toBe(404);
    });
});

// ---------------------------------------------------------------- 恢复密钥槽的签名

describe('补上恢复密钥槽的签名', () => {
    let owner: string;
    let otp: Enabled;
    const sign = (token: string, signature: string) =>
        call(t, token, 'POST', '/api/v1/otp/recovery-slot-signature', { recovery_slot_signature: signature });

    beforeEach(async () => {
        owner = await appSession(t);
        otp = await enable(t, owner);
        // 启用得早的验证码器没有签名
        await row(`UPDATE otp SET recovery_slot_signature = NULL`);
    });

    it('没有时 GET /otp 给 null；用现在的根签名私钥签现在的槽就存下', async () => {
        expect((await status(owner)).recovery_slot_signature).toBeNull();
        const signature = await signSlot(otp.root, otp.otpId, otp.slot);
        expect(await json(await sign(owner, signature))).toEqual({ ok: true });
        expect((await status(owner)).recovery_slot_signature).toBe(signature);
    });

    it('签得不对是 401，计入失败锁定；没解锁是 423；网页的会话 403', async () => {
        for (const wrong of [
            await signSlot(otp.recovery, otp.otpId, otp.slot),
            await signSlot(otp.root, otp.otpId, recoverySlot(5)),
            await signSlot(otp.root, '4e8f1b63-0d52-4f9c-b7e4-6c3f9a2d1b08', otp.slot),
        ]) {
            const res = await sign(owner, wrong);
            expect(res.status).toBe(401);
            expect(await code(res)).toBe('invalid_signature');
        }
        expect(await row(`SELECT recovery_slot_signature FROM otp`)).toEqual({ recovery_slot_signature: null });
        expect(await row(`SELECT fail_count FROM auth_throttle WHERE bucket LIKE 'otp:%'`)).toEqual({ fail_count: 3 });

        const phone = await appSession(t, '另一部手机');
        const good = await signSlot(otp.root, otp.otpId, otp.slot);
        const locked = await sign(phone, good);
        expect(locked.status).toBe(423);
        expect(await code(locked)).toBe('otp_locked');
        expect(
            (
                await t.post(
                    '/api/v1/otp/recovery-slot-signature',
                    { recovery_slot_signature: good },
                    { cookie: t.cookie },
                )
            ).status,
        ).toBe(403);
    });
});

// ---------------------------------------------------------------- 推送和拉取

describe('推送和拉取', () => {
    let owner: string;

    beforeEach(async () => {
        owner = await appSession(t);
        await enable(t, owner);
    });

    it('新建、更新、彻底删除，序号和版本号各自前进', async () => {
        const [created] = await pushOtp(t, owner, put(1, 0));
        expect(created).toMatchObject({ status: 'ok', change_seq: 1, version: 1 });
        const [updated] = await pushOtp(t, owner, put(1, 1, 99));
        expect(updated).toMatchObject({ status: 'ok', change_seq: 2, version: 2 });

        let page = await json<OtpChangesJson>(await otpChanges(t, owner));
        expect(page.items).toEqual([{ id: itemId(1), version: 2, data: itemData(99), change_seq: 2 }]);
        expect(page).toMatchObject({ seq: 2, next_cursor: 2, has_more: false });
        expect(page.next_after).toBeUndefined();

        const [purged] = await pushOtp(t, owner, purge(1, 2));
        expect(purged).toMatchObject({ status: 'ok', change_seq: 3 });
        page = await json<OtpChangesJson>(await otpChanges(t, owner, 2));
        expect(page.items).toEqual([]);
        expect(page.deleted).toEqual([{ id: itemId(1), change_seq: 3 }]);
        expect(await row(`SELECT scope, entity_type FROM tombstones WHERE id = ?`, itemId(1))).toEqual({
            scope: 'otp',
            entity_type: 'otp_item',
        });
    });

    it('基准版本过期是 conflict，带服务端当前的那一份；新建时已经有了也是 conflict', async () => {
        await pushOtp(t, owner, put(1, 0, 1));
        await pushOtp(t, owner, put(1, 1, 2));
        const [stale] = await pushOtp(t, owner, put(1, 1, 3));
        expect(stale).toMatchObject({
            status: 'conflict',
            item: { id: itemId(1), version: 2, data: itemData(2), change_seq: 2 },
        });
        const [again] = await pushOtp(t, owner, put(1, 0, 4));
        expect(again?.status).toBe('conflict');
        // 彻底删除也要基准版本对
        const [purgeStale] = await pushOtp(t, owner, purge(1, 1));
        expect(purgeStale?.status).toBe('conflict');
        expect(await row(`SELECT version FROM otp_items WHERE id = ?`, itemId(1))).toEqual({ version: 2 });
    });

    it('彻底删除过的 id 不能再用：gone；重复的彻底删除按成功处理；从来没有过的也是 gone', async () => {
        await pushOtp(t, owner, put(1, 0));
        const mutation = purge(1, 1);
        await pushOtp(t, owner, mutation);
        expect((await pushOtp(t, owner, put(1, 0)))[0]?.status).toBe('gone');
        expect((await pushOtp(t, owner, mutation))[0]).toMatchObject({ status: 'ok', change_seq: 2 });
        expect((await pushOtp(t, owner, put(2, 3)))[0]?.status).toBe('gone');
        expect((await pushOtp(t, owner, purge(3, 1)))[0]?.status).toBe('gone');
    });

    it('重发的变更返回当时的结果，不再写', async () => {
        const create = put(1, 0);
        const update = put(1, 1, 7);
        await pushOtp(t, owner, create, update);
        // 别处又改了一次
        await pushOtp(t, owner, put(1, 2, 8));
        const before = await row(`SELECT seq FROM sync_meta WHERE scope = 'otp'`);
        const replays = await pushOtp(t, owner, create, update);
        expect(replays).toMatchObject([
            { status: 'ok', change_seq: 1, version: 1 },
            { status: 'ok', change_seq: 2, version: 2 },
        ]);
        expect(await row(`SELECT seq FROM sync_meta WHERE scope = 'otp'`)).toEqual(before);
        expect(await row(`SELECT version, data FROM otp_items WHERE id = ?`, itemId(1))).toEqual({
            version: 3,
            data: itemData(8),
        });
        expect(
            await row(`SELECT scope, entity_type FROM applied_mutations WHERE mutation_id = ?`, update.mutation_id),
        ).toEqual({ scope: 'otp', entity_type: 'otp_item' });
    });

    it('信封不对、id 写法不对的被拒绝', async () => {
        const bad = [
            { ...put(1, 0), data: toBase64Url(new Uint8Array(300)) }, // 头不对
            { ...put(2, 0), data: itemData(1).slice(0, -8) }, // 长度不是整块
            { ...put(3, 0), data: undefined }, // put 没带 data
            { ...put(4, 0), id: 'ABCDEF01-2222-4333-8444-000000000004' },
        ];
        // 大写的 id 过不了接口的 schema，整个请求是 400；其余三个逐个 rejected
        expect((await call(t, owner, 'POST', '/api/v1/otp/push', { mutations: bad })).status).toBe(400);
        const results = await pushOtp(t, owner, ...bad.slice(0, 3));
        expect(results.map((r) => [r.status, r.error?.code])).toEqual([
            ['rejected', 'invalid_request'],
            ['rejected', 'invalid_request'],
            ['rejected', 'invalid_request'],
        ]);
        // 16 块（4096 字节）可以，17 块在接口的 schema 就挡住了
        expect((await pushOtp(t, owner, { ...put(5, 0), data: itemData(5, 16) }))[0]?.status).toBe('ok');
        const tooLong = await call(t, owner, 'POST', '/api/v1/otp/push', {
            mutations: [{ ...put(6, 0), data: itemData(6, 17) }],
        });
        expect(tooLong.status).toBe(400);
    });

    it('条目数到了上限：新建被拒绝（too_many_items），改、删照常', async () => {
        const set = await t.send(
            'PATCH',
            '/api/v1/instance/settings',
            { limits: { max_otp_items: 10 } },
            {
                cookie: t.cookie,
            },
        );
        expect(set.status, await set.clone().text()).toBe(200);
        await pushOtp(t, owner, ...Array.from({ length: 10 }, (_, i) => put(i + 1, 0)));
        const [over] = await pushOtp(t, owner, put(11, 0));
        expect(over).toMatchObject({ status: 'rejected', error: { code: 'too_many_items' } });
        expect((await pushOtp(t, owner, put(1, 1, 50)))[0]?.status).toBe('ok');
        expect((await pushOtp(t, owner, purge(2, 1)))[0]?.status).toBe('ok');
        expect((await pushOtp(t, owner, put(11, 0)))[0]?.status).toBe('ok');
    });

    it('拉取按 (序号, id) 分页，每页最多 100 条；游标为负、after 不是 UUID 是 400', async () => {
        for (let n = 0; n < 130; n += 10) {
            await pushOtp(t, owner, ...Array.from({ length: 10 }, (_, i) => put(n + i + 1, 0)));
        }
        await pushOtp(t, owner, purge(5, 1));
        const first = await json<OtpChangesJson>(await otpChanges(t, owner));
        expect(first.items.length + first.deleted.length).toBe(OTP.changesPageSize);
        // 带着服务端此刻的时间，App 用它估算本机时钟的偏差
        expect(first.server_time).toBe(t.clock.now());
        expect(first.has_more).toBe(true);
        const all = await pullAll(t, owner);
        expect(all.items.size).toBe(129);
        expect(all.deleted).toEqual(new Set([itemId(5)]));
        expect(all.pages).toBe(2);
        expect(all.cursor).toBe(131);
        expect((await call(t, owner, 'GET', '/api/v1/otp/changes?cursor=-1')).status).toBe(400);
        expect((await call(t, owner, 'GET', '/api/v1/otp/changes?cursor=0&after=x')).status).toBe(400);
    });

    it('笔记的流里看不到验证码器的墓碑；同步接口不认 otp 这条流', async () => {
        await pushOtp(t, owner, put(1, 0));
        await pushOtp(t, owner, purge(1, 1));
        for (const scope of ['normal']) {
            const page = await json<{ deleted: unknown[] }>(
                await get(t, `/api/v1/sync/changes?scope=${scope}&cursor=0`),
            );
            expect(page.deleted).toEqual([]);
        }
        expect((await get(t, '/api/v1/sync/changes?scope=otp&cursor=0')).status).toBe(400);
        const head = await json<Record<string, unknown>>(await get(t, '/api/v1/sync/head'));
        expect(Object.keys(head).sort()).toEqual(['epoch', 'normal', 'vault']);
    });
});

// ---------------------------------------------------------------- 换密钥

describe('换密钥', () => {
    let owner: string;
    let otp: Enabled;

    beforeEach(async () => {
        owner = await appSession(t);
        otp = await enable(t, owner);
    });

    async function commit(
        rekeyId: string,
        staged: { id: string; version: number; data: string }[],
        signers?: { old?: typeof otp.root; slot?: typeof otp.root },
    ) {
        const root = await newSigner();
        const recovery = await newSigner();
        const slot = recoverySlot(2);
        const text = await challenge(t, owner, 'rekey');
        const digest = await rekeyListDigest(
            await Promise.all(
                staged.map(async (item) => ({
                    id: item.id,
                    version: item.version,
                    digest: new Uint8Array(await crypto.subtle.digest('SHA-256', fromB64(item.data))),
                })),
            ),
        );
        const content = [root.publicKeyBytes, recovery.publicKeyBytes, fromB64(slot), digest];
        const res = await call(t, owner, 'POST', `/api/v1/otp/rekeys/${rekeyId}/commit`, {
            challenge: text,
            root_signature: await signFor(signers?.old ?? otp.root, 'rekey', otp.otpId, text, content),
            new_root_signature: await signFor(root, 'rekey', otp.otpId, text, content),
            new_recovery_signature: await signFor(recovery, 'rekey', otp.otpId, text, content),
            root_public_key: root.publicKey,
            recovery_public_key: recovery.publicKey,
            recovery_slot: slot,
            recovery_slot_signature: await signSlot(signers?.slot ?? root, otp.otpId, slot),
        });
        return { res, root, recovery, slot };
    }

    const begin = async () => (await json<{ id: string }>(await call(t, owner, 'POST', '/api/v1/otp/rekeys'))).id;
    const stage = (rekeyId: string, items: { id: string; version: number; data: string }[]) =>
        call(t, owner, 'POST', `/api/v1/otp/rekeys/${rekeyId}/items`, { items });

    it('分批上传、一次换上：全部条目同一个序号、版本各加 1，公钥换掉，其它手机上锁', async () => {
        for (let n = 0; n < 150; n += 10) {
            await pushOtp(t, owner, ...Array.from({ length: 10 }, (_, i) => put(n + i + 1, 0)));
        }
        await pushOtp(t, owner, put(3, 1, 300)); // 一条是版本 2
        const other = await appSession(t, '另一部手机');
        expect((await unlock(t, other, otp)).status).toBe(200);

        const rekeyId = await begin();
        const staged = Array.from({ length: 150 }, (_, i) => ({
            id: itemId(i + 1),
            version: i + 1 === 3 ? 3 : 2,
            data: itemData(1000 + i),
        }));
        for (let i = 0; i < staged.length; i += OTP.rekeyBatchSize) {
            expect((await stage(rekeyId, staged.slice(i, i + OTP.rekeyBatchSize))).status).toBe(204);
        }
        const { res, root, recovery, slot } = await commit(rekeyId, staged);
        const done = await json<{ seq: number }>(res);
        expect(done.seq).toBe(152);

        const after = await status(owner);
        expect(after.otp).toMatchObject({ root_public_key: root.publicKey, recovery_public_key: recovery.publicKey });
        expect(after.recovery_slot).toBe(slot);
        expect(after.recovery_slot_signature).toBe(await signSlot(root, otp.otpId, slot));
        expect(after.otp?.rekeyed_at).toBe(t.clock.now());
        expect(after.unlocked).toBe(true);
        expect(await status(other)).toMatchObject({ unlocked: false });
        // 旧的根签名解不开了
        const res2 = await unlock(t, other, otp);
        expect(await code(res2)).toBe('invalid_signature');
        // 一页 100 条，在同一个序号中间断开，再接着拉
        const first = await json<OtpChangesJson>(await otpChanges(t, owner, 151));
        expect(first.items).toHaveLength(100);
        expect(first.items.every((item) => item.change_seq === 152)).toBe(true);
        expect(first).toMatchObject({ has_more: true, next_cursor: 152, next_after: first.items[99]!.id });
        const all = await pullAll(t, owner, 151);
        expect(all.items.size).toBe(150);
        expect(all.items.get(itemId(3))).toBe(3);
        expect(all.items.get(itemId(4))).toBe(2);
        expect(await row(`SELECT COUNT(*) AS n FROM otp_rekey_items`)).toEqual({ n: 0 });
        expect(await row(`SELECT data FROM otp_items WHERE id = ?`, itemId(7))).toEqual({ data: itemData(1006) });
    });

    it('暂存的条数不超过条数上限和现在的条数里大的那个；库满时不收', async () => {
        await pushOtp(t, owner, ...Array.from({ length: 10 }, (_, i) => put(i + 1, 0)));
        await pushOtp(t, owner, put(11, 0), put(12, 0));
        // 限额调到比现在的条数还低：正常的换密钥不受影响
        const set = await t.send(
            'PATCH',
            '/api/v1/instance/settings',
            { limits: { max_otp_items: 10 } },
            { cookie: t.cookie },
        );
        expect(set.status, await set.clone().text()).toBe(200);
        const items = (from: number, n: number, seed = 100) =>
            Array.from({ length: n }, (_, i) => ({
                id: itemId(from + i),
                version: 2,
                data: itemData(seed + from + i),
            }));
        const rekeyId = await begin();
        expect((await stage(rekeyId, items(1, 12))).status).toBe(204);
        // 同一条再传是覆盖，不算多
        expect((await stage(rekeyId, items(1, 12))).status).toBe(204);
        // 多出来一条：超过 12，整批不写
        const over = await stage(rekeyId, items(12, 2, 500));
        expect(over.status).toBe(409);
        expect(await code(over)).toBe('too_many_items');
        expect(await row(`SELECT COUNT(*) AS n FROM otp_rekey_items`)).toEqual({ n: 12 });
        expect(await row(`SELECT data FROM otp_rekey_items WHERE id = ?`, itemId(12))).toEqual({
            data: itemData(112),
        });

        t.runtime.usage.databaseBytes = 490_000_000;
        const full = await stage(rekeyId, items(1, 1));
        expect(full.status).toBe(507);
        expect(await code(full)).toBe('database_full');
    });

    it('暂存对不上现在的条目：409，details 里是缺的、版本不对的、多出来的条数', async () => {
        await pushOtp(t, owner, put(1, 0), put(2, 0), put(3, 0));
        const rekeyId = await begin();
        await stage(rekeyId, [
            { id: itemId(1), version: 2, data: itemData(11) },
            { id: itemId(2), version: 5, data: itemData(12) },
            { id: itemId(9), version: 2, data: itemData(19) },
        ]);
        const { res } = await commit(rekeyId, [
            { id: itemId(1), version: 2, data: itemData(11) },
            { id: itemId(2), version: 5, data: itemData(12) },
            { id: itemId(9), version: 2, data: itemData(19) },
        ]);
        expect(res.status).toBe(409);
        expect(((await res.json()) as { error: { details: unknown } }).error.details).toEqual({
            reason: 'items_changed',
            missing: 1,
            stale: 1,
            extra: 1,
        });
        expect(await row(`SELECT version FROM otp_items WHERE id = ?`, itemId(1))).toEqual({ version: 1 });
    });

    it('暂存之后别的手机推过：409，补传之后再提交就成了', async () => {
        await pushOtp(t, owner, put(1, 0), put(2, 0));
        const rekeyId = await begin();
        const staged = [
            { id: itemId(1), version: 2, data: itemData(11) },
            { id: itemId(2), version: 2, data: itemData(12) },
        ];
        await stage(rekeyId, staged);
        const other = await appSession(t, '另一部手机');
        await unlock(t, other, otp);
        await pushOtp(t, other, put(2, 1, 22));
        expect((await commit(rekeyId, staged)).res.status).toBe(409);
        staged[1] = { id: itemId(2), version: 3, data: itemData(13) };
        await stage(rekeyId, [staged[1]]);
        expect((await commit(rekeyId, staged)).res.status).toBe(200);
    });

    it('签名的内容要和暂存的一致：签的清单少一条就 401', async () => {
        await pushOtp(t, owner, put(1, 0), put(2, 0));
        const rekeyId = await begin();
        const staged = [
            { id: itemId(1), version: 2, data: itemData(11) },
            { id: itemId(2), version: 2, data: itemData(12) },
        ];
        await stage(rekeyId, staged);
        const { res } = await commit(rekeyId, staged.slice(0, 1));
        expect(res.status).toBe(401);
        expect(await code(res)).toBe('invalid_signature');
        // 旧的根签名必须是现在的那一把
        const { res: wrongOld } = await commit(rekeyId, staged, { old: await newSigner() });
        expect(wrongOld.status).toBe(401);
        // 新槽的签名要由新的根签名私钥签：旧的根签名私钥签的不行
        const { res: oldSlot } = await commit(rekeyId, staged, { slot: otp.root });
        expect(oldSlot.status).toBe(401);
        expect(await code(oldSlot)).toBe('invalid_signature');
        expect(await row(`SELECT root_public_key FROM otp`)).toEqual({ root_public_key: otp.root.publicKey });
    });

    it('暂存只有开它的会话能用，30 分钟过期；放弃后就没了', async () => {
        await pushOtp(t, owner, put(1, 0));
        const rekeyId = await begin();
        const other = await appSession(t, '另一部手机');
        await unlock(t, other, otp);
        expect(
            (
                await call(t, other, 'POST', `/api/v1/otp/rekeys/${rekeyId}/items`, {
                    items: [{ id: itemId(1), version: 2, data: itemData(2) }],
                })
            ).status,
        ).toBe(404);
        expect((await call(t, owner, 'DELETE', `/api/v1/otp/rekeys/${rekeyId}`)).status).toBe(204);
        expect((await stage(rekeyId, [{ id: itemId(1), version: 2, data: itemData(2) }])).status).toBe(404);

        const second = await begin();
        t.clock.advance(OTP.rekeyTtlMs);
        await unlock(t, owner, otp);
        expect((await stage(second, [{ id: itemId(1), version: 2, data: itemData(2) }])).status).toBe(404);
    });
});

// ---------------------------------------------------------------- 在途的请求和别处的操作撞在一起

describe('在途的请求', () => {
    /** 让这个服务下一次读到的验证码器那一行是 value（之后照常读库） */
    function staleOnce(services: ReturnType<typeof createServices>, value: unknown) {
        const rows = (services.otp as unknown as { rows: { find(): Promise<unknown> } }).rows;
        const find = rows.find.bind(rows);
        rows.find = async () => {
            rows.find = find;
            return value;
        };
    }

    /**
     * 模拟一个已经过了「解锁」这一关、还没写库的请求：会话行和验证码器那一行是之前读到的（快照），
     * 之后别处做了什么，这个请求都看不到，只有批次里的断言、有条件的写入能挡住它。
     */
    async function inFlight(token: string) {
        const services = createServices(deployBindings(), t.runtime, t.clock);
        const session = (await services.auth.authenticate(token))!;
        const otp = (await services.otp.requireEnabled())!;
        const snapshot: SessionRow = { ...session };
        return {
            services,
            /** 带着快照推送：requireUnlocked 读到的还是之前那一行 */
            push: (...mutations: Parameters<typeof services.otp.push>[1]) => {
                staleOnce(services, otp);
                return services.otp.push({ ...snapshot }, mutations);
            },
            snapshot,
        };
    }

    const newItem = (n: number) => ({
        mutationId: `in-flight-${n}`,
        type: 'item.put' as const,
        id: itemId(n),
        baseVersion: 0,
        data: itemData(n),
    });

    it('推送在途时别的手机提交了换密钥：新建不会落在旧密钥下（423，条目不写进去）', async () => {
        const owner = await appSession(t, '手机 A');
        const otp = await enable(t, owner);
        await pushOtp(t, owner, put(1, 0));
        const phoneB = await appSession(t, '手机 B');
        expect((await unlock(t, phoneB, otp)).status).toBe(200);
        const request = await inFlight(phoneB);

        // 手机 A 换密钥（换密钥不改 otp_id）
        await rekey(t, owner, otp, [{ id: itemId(1), version: 2, data: itemData(101) }]);

        // 手机 B 在途的新建（用旧的条目密钥加密的）到这时才执行
        const error = await request.push(newItem(2)).catch((err: unknown) => err);
        expect(error).toMatchObject({ status: 423, code: 'otp_locked' });
        expect(await row(`SELECT COUNT(*) AS n FROM otp_items`)).toEqual({ n: 1 });
        // 彻底删除、更新带的是旧版本号时照常是 conflict；版本号碰巧对得上的，也被密钥的断言挡住
        const [stale] = await request.push({
            mutationId: 'in-flight-stale',
            type: 'item.purge',
            id: itemId(1),
            baseVersion: 1,
        });
        expect(stale?.status).toBe('conflict');
        const purgeError = await request
            .push({ mutationId: 'in-flight-purge', type: 'item.purge', id: itemId(1), baseVersion: 2 })
            .catch((err: unknown) => err);
        expect(purgeError).toMatchObject({ status: 423, code: 'otp_locked' });
        expect(await row(`SELECT version FROM otp_items WHERE id = ?`, itemId(1))).toEqual({ version: 2 });
    });

    it('推送在途时验证码器被停用：404，什么都不写', async () => {
        const owner = await appSession(t);
        const otp = await enable(t, owner);
        const request = await inFlight(owner);
        await call(t, owner, 'POST', '/api/v1/auth/reauth', { login_auth: PASSWORD });
        const text = await challenge(t, owner, 'disable');
        const disabled = await call(t, owner, 'POST', '/api/v1/otp/disable', {
            challenge: text,
            signature: await signFor(otp.root, 'disable', otp.otpId, text, null),
        });
        expect(disabled.status).toBe(204);
        const error = await request.push(newItem(1)).catch((err: unknown) => err);
        expect(error).toMatchObject({ status: 404, code: 'not_found' });
        expect(await row(`SELECT COUNT(*) AS n FROM otp_items`)).toEqual({ n: 0 });
    });

    it('顺延在途时会话被上锁：不会重新解开，这次请求也是 423', async () => {
        const owner = await appSession(t);
        await enable(t, owner);
        // 剩不到 5 分钟，下一个请求会顺延
        t.clock.advance(6 * 60_000);
        const request = await inFlight(owner);
        // App 进后台：上锁
        expect((await call(t, owner, 'POST', '/api/v1/otp/lock')).status).toBe(204);
        const error = await request.services.otp.requireUnlocked({ ...request.snapshot }).catch((err: unknown) => err);
        expect(error).toMatchObject({ status: 423, code: 'otp_locked' });
        expect(await row(`SELECT otp_unlocked_until, otp_unlock_started FROM sessions WHERE kind = 'app'`)).toEqual({
            otp_unlocked_until: null,
            otp_unlock_started: null,
        });
        expect((await otpChanges(t, owner)).status).toBe(423);
    });

    it('顺延在途时别的手机换了密钥：这个会话不会被重新解开', async () => {
        const owner = await appSession(t, '手机 A');
        const otp = await enable(t, owner);
        const phoneB = await appSession(t, '手机 B');
        expect((await unlock(t, phoneB, otp)).status).toBe(200);
        t.clock.advance(6 * 60_000);
        const request = await inFlight(phoneB);
        expect((await unlock(t, owner, otp)).status).toBe(200);
        await rekey(t, owner, otp, []);
        const error = await request.services.otp.requireUnlocked({ ...request.snapshot }).catch((err: unknown) => err);
        expect(error).toMatchObject({ status: 423 });
        expect((await status(phoneB)).unlocked).toBe(false);
        expect((await status(owner)).unlocked).toBe(true);
    });

    it('停用核对过签名、还没删时别处换了密钥：409，换过的不会被旧的根签名删掉', async () => {
        const owner = await appSession(t);
        const otp = await enable(t, owner);
        const services = createServices(deployBindings(), t.runtime, t.clock);
        const session = (await services.auth.authenticate(owner))!;
        const stale = await services.otp.requireEnabled();
        const text = await challenge(t, owner, 'disable');
        const signature = await signFor(otp.root, 'disable', otp.otpId, text, null);
        const next = await rekey(t, owner, otp, []);
        staleOnce(services, stale);
        const error = await services.otp.disable(session, { challenge: text, signature }).catch((err: unknown) => err);
        expect(error).toMatchObject({ status: 409, code: 'conflict' });
        expect(await row(`SELECT root_public_key FROM otp`)).toEqual({ root_public_key: next.root.publicKey });
    });

    it('重置读到没启用、删之前别的手机刚启用了：409，刚启用的不会被删掉', async () => {
        const owner = await appSession(t);
        const services = createServices(deployBindings(), t.runtime, t.clock);
        await enable(t, owner);
        staleOnce(services, null);
        const error = await services.otp.reset().catch((err: unknown) => err);
        expect(error).toMatchObject({ status: 409, code: 'conflict' });
        expect(await row(`SELECT otp_id FROM otp`)).toEqual({ otp_id: OTP_ID });
    });

    it('没有在途的冲突时照常顺延', async () => {
        const owner = await appSession(t);
        await enable(t, owner);
        t.clock.advance(6 * 60_000);
        const request = await inFlight(owner);
        await request.services.otp.requireUnlocked(request.snapshot);
        expect(request.snapshot.otp_unlocked_until).toBe(t.clock.now() + OTP.unlockTtlMs);
        expect(await row(`SELECT otp_unlocked_until FROM sessions WHERE kind = 'app'`)).toEqual({
            otp_unlocked_until: t.clock.now() + OTP.unlockTtlMs,
        });
    });
});

// ---------------------------------------------------------------- 停用和重置

describe('停用和重置', () => {
    it('停用要根签名和再次验证；删掉全部数据，所有会话上锁，旧游标失效', async () => {
        const owner = await appSession(t);
        const otp = await enable(t, owner);
        await pushOtp(t, owner, put(1, 0), put(2, 0));
        await pushOtp(t, owner, purge(2, 1));
        const other = await appSession(t, '另一部手机');
        await unlock(t, other, otp);

        const disable = async (token: string, signer = otp.root) => {
            const text = await challenge(t, token, 'disable');
            return call(t, token, 'POST', '/api/v1/otp/disable', {
                challenge: text,
                signature: await signFor(signer, 'disable', otp.otpId, text, null),
            });
        };
        // 登录 5 分钟之后要再次验证
        t.clock.advance(6 * 60_000);
        let res = await disable(owner);
        expect(res.status).toBe(403);
        expect(await code(res)).toBe('reauth_required');
        expect((await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, appHeaders(owner))).status).toBe(200);
        res = await disable(owner, otp.recovery);
        expect(res.status).toBe(401);
        expect((await disable(owner)).status).toBe(204);

        expect(await status(owner)).toEqual({ enabled: false, unlocked: false });
        for (const table of ['otp', 'otp_items', 'otp_transfers', 'otp_rekeys']) {
            expect(await row(`SELECT COUNT(*) AS n FROM ${table}`), table).toEqual({ n: 0 });
        }
        expect(await row(`SELECT COUNT(*) AS n FROM tombstones WHERE scope = 'otp'`)).toEqual({ n: 0 });
        expect(await row(`SELECT seq, min_valid_seq FROM sync_meta WHERE scope = 'otp'`)).toEqual({
            seq: 3,
            min_valid_seq: 3,
        });
        expect(await row(`SELECT COUNT(*) AS n FROM sessions WHERE otp_unlocked_until IS NOT NULL`)).toEqual({ n: 0 });

        // 重新启用（新的 id）之后，旧游标 410，从 0 拉起
        const again = await enable(t, other, '4e8f1b63-0d52-4f9c-b7e4-6c3f9a2d1b08');
        res = await otpChanges(t, other, 2);
        expect(res.status).toBe(410);
        expect(await code(res)).toBe('cursor_expired');
        await pushOtp(t, other, put(1, 0));
        expect((await pullAll(t, other)).items.size).toBe(1);
        expect(again.otpId).not.toBe(otp.otpId);
    });

    it('重置不要签名，只要再次验证；没启用时也成功', async () => {
        const owner = await appSession(t);
        expect((await call(t, owner, 'POST', '/api/v1/otp/reset')).status).toBe(204);
        await enable(t, owner);
        await pushOtp(t, owner, put(1, 0));
        const lost = await appSession(t, '新手机');
        expect((await call(t, lost, 'POST', '/api/v1/otp/reset')).status).toBe(204);
        expect(await status(owner)).toEqual({ enabled: false, unlocked: false });
        // 网页的会话不行
        expect((await t.post('/api/v1/otp/reset', {}, { cookie: t.cookie })).status).toBe(403);
    });
});

const appHeaders = (token: string) => ({ authorization: `Bearer ${token}` });

// ---------------------------------------------------------------- 换手机的中转

describe('换手机的中转', () => {
    let owner: string;
    let otp: Enabled;

    beforeEach(async () => {
        owner = await appSession(t, '旧手机');
        otp = await enable(t, owner);
    });

    it('新手机发起，旧手机看来历、放入，新手机取走即删', async () => {
        const fresh = await appSession(t, '新手机');
        const created = await json<{ id: string; expires_at: number }>(
            await call(t, fresh, 'POST', '/api/v1/otp/transfers'),
        );
        expect(created.expires_at).toBe(t.clock.now() + OTP.transferTtlMs);
        expect(await json(await call(t, fresh, 'POST', `/api/v1/otp/transfers/${created.id}/take`))).toEqual({
            ready: false,
        });

        const info = await json<Record<string, unknown>>(
            await call(t, owner, 'GET', `/api/v1/otp/transfers/${created.id}`),
        );
        expect(info).toEqual({
            id: created.id,
            device_name: '新手机',
            signed_in_at: t.clock.now(),
            created_at: t.clock.now(),
            expires_at: created.expires_at,
            ready: false,
            own: false,
        });
        const content = transferContent(3);
        expect((await call(t, owner, 'PUT', `/api/v1/otp/transfers/${created.id}`, { content })).status).toBe(204);
        expect(
            (await call(t, owner, 'PUT', `/api/v1/otp/transfers/${created.id}`, { content: transferContent(4) }))
                .status,
        ).toBe(409);

        // 别的会话取不走
        const stranger = await appSession(t, '别人');
        expect((await call(t, stranger, 'POST', `/api/v1/otp/transfers/${created.id}/take`)).status).toBe(404);
        expect(await json(await call(t, fresh, 'POST', `/api/v1/otp/transfers/${created.id}/take`))).toEqual({
            ready: true,
            content,
        });
        expect((await call(t, fresh, 'POST', `/api/v1/otp/transfers/${created.id}/take`)).status).toBe(404);
        expect(await row(`SELECT COUNT(*) AS n FROM otp_transfers`)).toEqual({ n: 0 });
    });

    it('旧手机要解锁；内容不对被拒绝；5 分钟过期；新手机再发起时旧的作废', async () => {
        const fresh = await appSession(t, '新手机');
        const { id } = await json<{ id: string }>(await call(t, fresh, 'POST', '/api/v1/otp/transfers'));
        // 新手机自己没解锁，看不了、放不了
        expect((await call(t, fresh, 'GET', `/api/v1/otp/transfers/${id}`)).status).toBe(423);
        // 内容不是 108 字节、或者后面不是种类 10 的信封
        const bad = toBase64Url(new Uint8Array(108).fill(9));
        expect((await call(t, owner, 'PUT', `/api/v1/otp/transfers/${id}`, { content: bad })).status).toBe(400);

        const { id: second } = await json<{ id: string }>(await call(t, fresh, 'POST', '/api/v1/otp/transfers'));
        expect((await call(t, owner, 'GET', `/api/v1/otp/transfers/${id}`)).status).toBe(404);
        t.clock.advance(OTP.transferTtlMs);
        await unlock(t, owner, otp);
        expect((await call(t, owner, 'GET', `/api/v1/otp/transfers/${second}`)).status).toBe(404);
        expect(
            (await call(t, owner, 'PUT', `/api/v1/otp/transfers/${second}`, { content: transferContent() })).status,
        ).toBe(404);
    });

    it('旧手机自己的会话发起的中转：own 为真，放入是 403 transfer_own_session', async () => {
        // 拿着旧手机会话令牌的人发起中转，把自己生成的码送到主人手里
        const { id } = await json<{ id: string }>(await call(t, owner, 'POST', '/api/v1/otp/transfers'));
        const info = await json<{ own: boolean; device_name: string }>(
            await call(t, owner, 'GET', `/api/v1/otp/transfers/${id}`),
        );
        expect(info).toMatchObject({ own: true, device_name: '旧手机' });
        const res = await call(t, owner, 'PUT', `/api/v1/otp/transfers/${id}`, { content: transferContent() });
        expect(res.status).toBe(403);
        expect(await code(res)).toBe('transfer_own_session');
        expect(await row(`SELECT content FROM otp_transfers WHERE id = ?`, id)).toEqual({ content: null });
        // 别的会话（新手机）发起的照常
        const fresh = await appSession(t, '新手机');
        const { id: other } = await json<{ id: string }>(await call(t, fresh, 'POST', '/api/v1/otp/transfers'));
        expect(
            (await call(t, owner, 'PUT', `/api/v1/otp/transfers/${other}`, { content: transferContent() })).status,
        ).toBe(204);
    });

    it('取消；没启用时发起是 404', async () => {
        const fresh = await appSession(t, '新手机');
        const { id } = await json<{ id: string }>(await call(t, fresh, 'POST', '/api/v1/otp/transfers'));
        expect((await call(t, fresh, 'DELETE', `/api/v1/otp/transfers/${id}`)).status).toBe(204);
        expect((await call(t, owner, 'GET', `/api/v1/otp/transfers/${id}`)).status).toBe(404);
        await call(t, owner, 'POST', '/api/v1/otp/reset');
        expect((await call(t, fresh, 'POST', '/api/v1/otp/transfers')).status).toBe(404);
    });
});

// ---------------------------------------------------------------- 定时清理

describe('定时清理', () => {
    it('过期的中转和换密钥的暂存被删掉；满 90 天的墓碑回收，min_valid_seq 跟着推进', async () => {
        const owner = await appSession(t);
        await enable(t, owner);
        await pushOtp(t, owner, put(1, 0), put(2, 0));
        await pushOtp(t, owner, purge(1, 1));
        const fresh = await appSession(t, '新手机');
        await call(t, fresh, 'POST', '/api/v1/otp/transfers');
        await call(t, owner, 'POST', '/api/v1/otp/rekeys');

        t.clock.advance(91 * 24 * 60 * 60_000);
        const report = await runScheduled(deployBindings(), t.runtime, t.clock, true);
        expect(report).toMatchObject({ otpExpired: 2 });
        expect(await row(`SELECT COUNT(*) AS n FROM otp_transfers`)).toEqual({ n: 0 });
        expect(await row(`SELECT COUNT(*) AS n FROM otp_rekeys`)).toEqual({ n: 0 });
        expect(await row(`SELECT COUNT(*) AS n FROM tombstones WHERE scope = 'otp'`)).toEqual({ n: 0 });
        expect(await row(`SELECT min_valid_seq FROM sync_meta WHERE scope = 'otp'`)).toEqual({ min_valid_seq: 3 });
    });
});
