// 认证一类接口的日志脱敏（docs/16-deployment.md 第 10 节、docs/17-testing.md 第 7 节）。
// 分享接口的同一项检查在 shares.test.ts 的「日志」。
import { beforeEach, describe, expect, it } from 'vitest';
import { toBase64Url } from '../src/infra/crypto';
import type { RequestLogEntry } from '../src/middleware/request-log';
import { authValue, createClaimedApp, KDF, PASSWORD, resetDatabase, SETUP_TOKEN, sessionCookie } from './helpers';

const RESET_TOKEN = 'test-reset-token-for-log-check-0123456789';
const NEW_PASSWORD = authValue(42);
const NEW_SALT = toBase64Url(new Uint8Array(16).fill(9));
const DEVICE = '某人的笔记本电脑';

beforeEach(resetDatabase);

describe('日志', () => {
    it('登录、会话、Passkey、改密码、重置：只记路由模板，密码、令牌、cookie、会话 id、设备名都不进日志', async () => {
        const logs: RequestLogEntry[] = [];
        const t = await createClaimedApp({}, { log: (entry) => logs.push(entry), webSessionIdle: null });
        const loginBody = (loginAuth: string) => ({ login_auth: loginAuth, device_name: DEVICE, client: 'web' });

        expect((await t.post('/api/v1/auth/login', loginBody(authValue(9)))).status).toBe(401);
        const login = await t.post('/api/v1/auth/login', loginBody(PASSWORD));
        expect(login.status).toBe(200);
        const second = sessionCookie(login);
        expect((await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie })).status).toBe(200);
        const sessions = (await (await t.request('/api/v1/sessions', { headers: { cookie: t.cookie } })).json()) as {
            items: { id: string; current: boolean }[];
        };
        const other = sessions.items.find((item) => !item.current);
        expect(other).toBeDefined();
        expect((await t.send('DELETE', `/api/v1/sessions/${other!.id}`, undefined, { cookie: t.cookie })).status).toBe(
            204,
        );
        expect((await t.post('/api/v1/auth/passkey/options', {})).status).toBe(200);
        const change = await t.send(
            'PUT',
            '/api/v1/auth/password',
            { current_login_auth: PASSWORD, salt: NEW_SALT, kdf: KDF, login_auth: NEW_PASSWORD },
            { cookie: t.cookie },
        );
        expect(change.status).toBe(204);
        const recover = await t.post(
            '/api/v1/recover',
            { reset_token: RESET_TOKEN, salt: NEW_SALT, kdf: KDF, login_auth: authValue(43) },
            {},
            { RESET_TOKEN },
        );
        expect(recover.status).toBe(204);

        expect(logs.map((entry) => [entry.method, entry.route, entry.status])).toEqual([
            ['POST', '/api/v1/setup', 200],
            ['POST', '/api/v1/auth/login', 401],
            ['POST', '/api/v1/auth/login', 200],
            ['POST', '/api/v1/auth/reauth', 200],
            ['GET', '/api/v1/sessions', 200],
            ['DELETE', '/api/v1/sessions/:id', 204],
            ['POST', '/api/v1/auth/passkey/options', 200],
            ['PUT', '/api/v1/auth/password', 204],
            ['POST', '/api/v1/recover', 204],
        ]);
        const text = JSON.stringify(logs);
        const cookieValue = (cookie: string) => cookie.split('=')[1]?.split(';')[0] ?? '';
        for (const secret of [
            PASSWORD,
            NEW_PASSWORD,
            SETUP_TOKEN,
            RESET_TOKEN,
            cookieValue(t.cookie),
            cookieValue(second),
            other!.id,
            DEVICE,
        ]) {
            expect(secret.length).toBeGreaterThan(0);
            expect(text).not.toContain(secret);
        }
        for (const entry of logs) {
            expect(Object.keys(entry).sort()).toEqual(
                ['message', 'method', 'ms', 'route', 'rows_read', 'rows_written', 'status'].sort(),
            );
        }
    });
});
