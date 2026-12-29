// 二级密码不能和主密码相同（docs/06-crypto-spec.md 第 6 节）。
//
// 用主密码通过一次验证之后（登录、认领、再次验证、修改主密码），在内存里留一份加盐的摘要，连同登录用的盐和 KDF 参数。
// 要比较时把新的二级密码按同样的参数派生一遍、做同样的摘要。主密码和登录认证值本身都不留；刷新页面、会话结束就没有了。
import { fromBase64Url, type KdfParams } from '@securenote/crypto/lite';
import type { DeriveLoginAuth } from './auth.service';

interface Known {
    salt: string;
    kdf: KdfParams;
    digestSalt: Uint8Array<ArrayBuffer>;
    digest: Uint8Array;
}

let known: Known | null = null;
/** 每次记下或忘掉加 1：算摘要的那一会儿会话结束了，算出来的就不要了 */
let generation = 0;

async function digestOf(salt: Uint8Array, loginAuth: string): Promise<Uint8Array> {
    const auth = fromBase64Url(loginAuth);
    const input = new Uint8Array(salt.length + auth.length);
    input.set(salt);
    input.set(auth, salt.length);
    auth.fill(0);
    try {
        return new Uint8Array(await crypto.subtle.digest('SHA-256', input));
    } finally {
        input.fill(0);
    }
}

/** 主密码刚通过了服务端的验证：记下它的摘要。 */
export async function rememberMasterPassword(loginAuth: string, salt: string, kdf: KdfParams): Promise<void> {
    const mine = ++generation;
    const digestSalt = crypto.getRandomValues(new Uint8Array(16));
    const digest = await digestOf(digestSalt, loginAuth);
    if (mine === generation) known = { salt, kdf: { ...kdf }, digestSalt, digest };
}

/** 会话结束时忘掉。 */
export function forgetMasterPassword(): void {
    generation += 1;
    known = null;
}

/** 这个口令是不是主密码。没有记下过（刷新过页面、用 Passkey 登录的）时无从比较，返回 false。 */
export async function isMasterPassword(password: string, derive: DeriveLoginAuth): Promise<boolean> {
    const current = known;
    if (!current) return false;
    const digest = await digestOf(current.digestSalt, await derive(password, current.salt, current.kdf));
    return digest.every((byte, index) => byte === current.digest[index]);
}
