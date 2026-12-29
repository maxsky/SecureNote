// App 的指纹解锁：设备解锁凭据（docs/06-crypto-spec.md 第 4.3 节，docs/07-auth.md 第 7.2、8.2 节，docs/10-api.md 第 2.5 节）。
//
// 手机上的 Vault Key 由指纹解开，服务端只需要确认「这是登记过的那台手机上的那个会话」，然后给出解锁态。
// 这里测的是：凭据只认登记它的那个 App 会话；不计入、也不受二级密码的失败锁定；关掉、删除或重建私密笔记本之后作废。
import { beforeEach, describe, expect, it } from 'vitest';
import { ENVELOPE_KIND, SESSION, THROTTLE, VAULT } from '../src/config';
import { authValue, createClaimedApp, PASSWORD, resetDatabase } from './helpers';
import { type Claimed, row } from './notes-helpers';
import { createVault, VAULT_PASSWORD, VK_ID, wrappedKey, WRONG_VAULT_PASSWORD } from './vault-helpers';

const CREDENTIAL = authValue(0x41);
const OTHER_CREDENTIAL = authValue(0x42);
/** 换恢复密钥时要一个形状合法的密钥槽密文 */
const NEW_RECOVERY_SLOT = wrappedKey(ENVELOPE_KIND.keyslot, 9);

let t: Claimed;

beforeEach(async () => {
    await resetDatabase();
    t = await createClaimedApp();
});

/** 用 App 登录，得到一个只认 Bearer 令牌的会话。 */
async function appSession(name = '手机'): Promise<string> {
    const res = await t.post('/api/v1/auth/login', {
        login_auth: PASSWORD,
        device_name: name,
        client: 'app',
    });
    if (res.status !== 200) throw new Error(`App 登录失败：${res.status} ${await res.text()}`);
    return ((await res.json()) as { token: string }).token;
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

const call = (token: string, method: string, path: string, body?: unknown): Promise<Response> =>
    t.request(path, {
        method,
        headers: { ...bearer(token), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

const unlockWithPassword = (token: string, auth = VAULT_PASSWORD) =>
    call(token, 'POST', '/api/v1/vault/unlock', { method: 'password', auth });
const register = (token: string, credential = CREDENTIAL) => call(token, 'PUT', '/api/v1/vault/device', { credential });
const forget = (token: string) => call(token, 'DELETE', '/api/v1/vault/device');
const unlockWithDevice = (token: string, credential = CREDENTIAL) =>
    call(token, 'POST', '/api/v1/vault/unlock/device', { credential });
const lockVault = (token: string) => call(token, 'POST', '/api/v1/vault/lock');

const statusOf = async (token: string) =>
    (await (await call(token, 'GET', '/api/v1/vault')).json()) as { unlocked: boolean; device_unlock: boolean };

const code = async (res: Response): Promise<string> => ((await res.json()) as { error: { code: string } }).error.code;

/** 一部开着指纹解锁的手机：用二级密码解锁、登记凭据，再上锁。 */
async function enrolledPhone(): Promise<string> {
    const token = await appSession();
    expect((await unlockWithPassword(token)).status).toBe(200);
    expect((await register(token)).status).toBe(204);
    expect((await lockVault(token)).status).toBe(204);
    return token;
}

describe('设备解锁凭据', () => {
    beforeEach(async () => {
        await createVault(t);
    });

    it('登记之后，同一个会话凭它解锁：不交密钥槽，只给 vk_id；状态里 device_unlock 为 true', async () => {
        const token = await enrolledPhone();
        expect(await statusOf(token)).toMatchObject({ unlocked: false, device_unlock: true });

        const res = await unlockWithDevice(token);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ unlocked_until: t.clock.now() + VAULT.unlockTtlMs, vk_id: VK_ID });
        expect(await statusOf(token)).toMatchObject({ unlocked: true, device_unlock: true });
        const changes = await call(token, 'GET', '/api/v1/sync/changes?scope=vault&cursor=0');
        expect(changes.status).toBe(200);
    });

    it('数据库里存的是凭据的 HMAC，不是凭据本身', async () => {
        await enrolledPhone();
        const stored = await row<{ device_unlock_verifier: string }>(
            `SELECT device_unlock_verifier FROM sessions WHERE kind = 'app'`,
        );
        expect(stored?.device_unlock_verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(stored?.device_unlock_verifier).not.toBe(CREDENTIAL);
    });

    it('登记要解锁态；网页的会话不能登记；凭据不是 32 字节时拒绝', async () => {
        const token = await appSession();
        const locked = await register(token);
        expect(locked.status).toBe(423);
        expect(await code(locked)).toBe('vault_locked');

        expect((await unlockWithPassword(token)).status).toBe(200);
        expect((await register(token, 'AAAA')).status).toBe(400);

        // 创建私密笔记本的网页会话本来就是解锁态
        const web = await t.send('PUT', '/api/v1/vault/device', { credential: CREDENTIAL }, { cookie: t.cookie });
        expect(web.status).toBe(400);
        expect(await code(web)).toBe('invalid_request');
    });

    it('登记要最近 5 分钟内再次验证过主密码：偷到令牌、碰上解锁态的人不能借它把解锁态变成随时能续', async () => {
        const token = await appSession();
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        expect((await unlockWithPassword(token)).status).toBe(200);
        const denied = await register(token);
        expect(denied.status).toBe(403);
        expect(await code(denied)).toBe('reauth_required');
        expect((await statusOf(token)).device_unlock).toBe(false);

        expect((await call(token, 'POST', '/api/v1/auth/reauth', { login_auth: PASSWORD })).status).toBe(200);
        expect((await register(token)).status).toBe(204);
        expect((await statusOf(token)).device_unlock).toBe(true);
    });

    it('凭据不对、别的会话拿来用、从没登记过：都是 401，不进入解锁态', async () => {
        const token = await enrolledPhone();
        const wrong = await unlockWithDevice(token, OTHER_CREDENTIAL);
        expect(wrong.status).toBe(401);
        expect(await code(wrong)).toBe('invalid_credentials');
        expect((await statusOf(token)).unlocked).toBe(false);

        // 凭据记在会话上：同一部手机重新登录得到的新会话没有它
        const other = await appSession('同一部手机，重新登录');
        expect((await unlockWithDevice(other)).status).toBe(401);
        expect(await statusOf(other)).toMatchObject({ unlocked: false, device_unlock: false });
    });

    it('不计入二级密码的失败计数，也不受它的锁定影响', async () => {
        const token = await enrolledPhone();
        for (let i = 0; i < THROTTLE.threshold + 2; i++) {
            expect((await unlockWithDevice(token, OTHER_CREDENTIAL)).status).toBe(401);
        }
        // 设备凭据猜错多少次，二级密码照样能用
        expect((await unlockWithPassword(token)).status).toBe(200);
        expect((await lockVault(token)).status).toBe(204);

        // 二级密码被锁住时，指纹照样能解锁
        for (let i = 0; i < THROTTLE.threshold; i++) {
            expect((await unlockWithPassword(token, WRONG_VAULT_PASSWORD)).status).toBe(401);
        }
        expect((await unlockWithPassword(token)).status).toBe(423);
        expect((await unlockWithDevice(token)).status).toBe(200);
    });

    it('再登记一次换掉旧的；关掉之后作废，关掉不要求解锁态，重复关掉也没事', async () => {
        const token = await enrolledPhone();
        expect((await unlockWithDevice(token)).status).toBe(200);
        expect((await register(token, OTHER_CREDENTIAL)).status).toBe(204);
        expect((await lockVault(token)).status).toBe(204);
        expect((await unlockWithDevice(token)).status).toBe(401);
        expect((await unlockWithDevice(token, OTHER_CREDENTIAL)).status).toBe(200);
        expect((await lockVault(token)).status).toBe(204);

        expect((await forget(token)).status).toBe(204);
        expect((await forget(token)).status).toBe(204);
        expect((await statusOf(token)).device_unlock).toBe(false);
        expect((await unlockWithDevice(token, OTHER_CREDENTIAL)).status).toBe(401);
    });

    it('上锁不影响凭据；解锁态同样受 8 小时的绝对上限约束', async () => {
        const token = await enrolledPhone();
        expect((await unlockWithDevice(token)).status).toBe(200);
        t.clock.advance(VAULT.unlockMaxMs);
        expect((await statusOf(token)).unlocked).toBe(false);
        // 上限到了重新解锁一次就行，凭据还在
        expect((await unlockWithDevice(token)).status).toBe(200);
    });

    it('删除私密笔记本之后：所有会话的凭据作废；重新创建之后旧凭据也解不开', async () => {
        const token = await enrolledPhone();
        await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        expect((await t.send('DELETE', '/api/v1/vault', {}, { cookie: t.cookie })).status).toBe(204);
        expect((await statusOf(token)).device_unlock).toBe(false);
        expect((await unlockWithDevice(token)).status).toBe(404);

        await createVault(t);
        const res = await unlockWithDevice(token);
        expect(res.status).toBe(401);
    });

    it('重建私密笔记本之后：凭据作废', async () => {
        const token = await enrolledPhone();
        await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        const reset = await t.post('/api/v1/vault/reset', {}, { cookie: t.cookie });
        expect(reset.status).toBe(200);
        expect(((await reset.json()) as { done: boolean }).done).toBe(true);
        await createVault(t);
        expect((await statusOf(token)).device_unlock).toBe(false);
        expect((await unlockWithDevice(token)).status).toBe(401);
    });

    it('改二级密码、换恢复密钥不影响凭据：Vault Key 没变', async () => {
        const token = await enrolledPhone();
        expect((await unlockWithPassword(token)).status).toBe(200);
        const changed = await call(token, 'PUT', '/api/v1/vault/recovery', {
            current_auth: VAULT_PASSWORD,
            recovery_auth: authValue(0x55),
            recovery_slot: { id: '01900000-0000-7000-8000-00000000c001', wrapped_vk: NEW_RECOVERY_SLOT },
        });
        expect(changed.status).toBe(204);
        expect((await lockVault(token)).status).toBe(204);
        expect((await unlockWithDevice(token)).status).toBe(200);
    });

    it('吊销会话（登出）之后凭据随会话一起没了', async () => {
        const token = await enrolledPhone();
        expect((await call(token, 'POST', '/api/v1/auth/logout')).status).toBe(204);
        expect((await unlockWithDevice(token)).status).toBe(401);
        expect(await row(`SELECT 1 FROM sessions WHERE device_unlock_verifier IS NOT NULL`)).toBeNull();
    });
});

describe('没有私密笔记本时', () => {
    it('用凭据解锁是 404；状态里 device_unlock 为 false', async () => {
        const token = await appSession();
        expect((await unlockWithDevice(token)).status).toBe(404);
        expect(await statusOf(token)).toMatchObject({ unlocked: false, device_unlock: false });
    });
});
