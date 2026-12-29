// 向外发请求的两处（人机验证的 siteverify、分享熔断调用 Cloudflare 的接口）不能带着别的 this 调用 fetch：
// Workers 里那样会抛 Illegal invocation，请求根本发不出去，以前被当成「连不上 Cloudflare」。
// 这里用一个和 Workers 的 fetch 一样挑剔的假函数：this 不是空的就报错。
import { describe, expect, it } from 'vitest';
import { EdgeFirewall } from '../src/infra/edge-firewall';
import { TurnstileVerifier } from '../src/infra/turnstile';

function pickyFetch(reply: unknown): typeof fetch {
    return function (this: unknown) {
        if (this !== undefined && this !== globalThis) {
            throw new TypeError('Illegal invocation: function called with incorrect `this` reference.');
        }
        return Promise.resolve(Response.json(reply));
    } as typeof fetch;
}

describe('向外发请求时不带着别的 this 调用 fetch', () => {
    it('人机验证的 siteverify', async () => {
        const verifier = new TurnstileVerifier('secret', pickyFetch({ success: true, hostname: 'h', action: 'login' }));
        await expect(verifier.verify('token', '203.0.113.1')).resolves.toMatchObject({ success: true });
    });

    it('分享熔断调用 Cloudflare 的接口', async () => {
        const firewall = new EdgeFirewall('token', pickyFetch({ success: true, errors: [], result: [] }));
        await expect(firewall.findZone('note.example.com')).resolves.toBeNull();
    });
});
