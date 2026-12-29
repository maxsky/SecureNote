// Passkey：登记、登录、再次验证、解锁私密笔记本（docs/07-auth.md 第 5 节）。
//
// 只在 Web 端用。登录和再次验证只需要认证器的签名；解锁私密笔记本除了签名，
// 还要认证器的 PRF 输出，但那个输出只在客户端使用、从不发给服务端。
// 服务端这边「用 Passkey 解锁」的意思是：签名验证通过之后，把这个 Passkey 对应的密钥槽交给客户端。
import {
    generateAuthenticationOptions,
    generateRegistrationOptions,
    verifyAuthenticationResponse,
    verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { PASSKEYS } from '../config';
import type { Env } from '../env';
import { AppError } from '../errors';
import type { Clock } from '../infra/clock';
import { fromBase64Url, toBase64Url, utf8 } from '../infra/crypto';
import { type Database, isCasFailure } from '../infra/database';
import { ipSegment } from '../infra/http';
import { INSTANCE_SECRET_MIN_LENGTH, isUsableSecret, ServerKeys } from '../infra/secrets';
import { type ChallengePurpose, issueChallenge, readChallenge } from '../infra/webauthn-challenge';
import type { PasskeyListRow, PasskeyRepository, PasskeyRow } from '../repositories/passkey.repository';
import type { SessionKind, SessionRow } from '../repositories/session.repository';
import type { NewKeyslot, VaultRepository } from '../repositories/vault.repository';
import type { AuthService, SessionGrant } from './auth.service';
import type { InstanceService } from './instance.service';
import type { NotifyService } from './notify.service';
import type { UnlockGrant, VaultService } from './vault.service';

/** 交给浏览器的参数，以及要种下的 challenge cookie。 */
export interface CeremonyStart<T> {
    options: T;
    cookie: string;
    expiresAt: number;
}

type CreationOptions = Awaited<ReturnType<typeof generateRegistrationOptions>>;
type RequestOptions = Awaited<ReturnType<typeof generateAuthenticationOptions>>;

export interface UnlockCeremony extends CeremonyStart<RequestOptions> {
    /** 每个可以解锁的凭据对应的 PRF 输入。客户端把它放进 PRF 扩展的 evalByCredential 里 */
    prfSalts: { credentialId: string; prfSalt: string }[];
}

const parseTransports = (row: PasskeyRow): string[] | undefined => {
    try {
        const parsed = row.transports ? (JSON.parse(row.transports) as unknown) : null;
        return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : undefined;
    } catch {
        return undefined;
    }
};

const descriptor = (row: PasskeyRow) => ({ id: row.credential_id, transports: parseTransports(row) });

export class PasskeyService {
    constructor(
        private readonly env: Env,
        private readonly clock: Clock,
        private readonly db: Database,
        private readonly passkeys: PasskeyRepository,
        private readonly vaults: VaultRepository,
        private readonly instance: InstanceService,
        private readonly auth: AuthService,
        private readonly vault: VaultService,
        private readonly notify: NotifyService,
    ) {}

    // ---------------------------------------------------------------- 登记

    /** 登记一个新 Passkey 的参数。调用前路由已经要求「最近再次验证过」。 */
    async registrationOptions(): Promise<CeremonyStart<CreationOptions>> {
        const { rpId, instanceId } = await this.relyingParty();
        const existing = await this.passkeys.list();
        if (existing.length >= PASSKEYS.max) {
            throw new AppError(409, 'conflict', 'The passkey limit has been reached', { max: PASSKEYS.max });
        }
        const issued = await issueChallenge(this.keys(), 'register', this.clock.now());
        const options = await generateRegistrationOptions({
            rpName: PASSKEYS.rpName,
            rpID: rpId,
            // 实例只有一个用户。这个名字会显示在主人的密码管理器里，用域名最容易认出是哪个实例
            userName: rpId,
            userDisplayName: PASSKEYS.rpName,
            userID: utf8(instanceId) as Uint8Array<ArrayBuffer>,
            challenge: issued.challenge as Uint8Array<ArrayBuffer>,
            attestationType: 'none',
            // 已经登记过的认证器不能再登记一次
            excludeCredentials: existing.map(descriptor) as never,
            authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
            supportedAlgorithmIDs: [...PASSKEYS.algorithms],
            // 问一下认证器支不支持 PRF。支持的才能用来解锁私密笔记本
            extensions: { prf: {} } as never,
        });
        return { options, cookie: issued.cookie, expiresAt: issued.expiresAt };
    }

    /** 完成登记：核对认证器的回应，存下公钥。 */
    async register(cookie: string | undefined, response: RegistrationResponseJSON, name: string): Promise<PasskeyRow> {
        const { rpId, origin } = await this.relyingParty();
        const challenge = await this.challenge(cookie, 'register');
        let info: Awaited<ReturnType<typeof verifyRegistrationResponse>>['registrationInfo'];
        try {
            const result = await verifyRegistrationResponse({
                response,
                expectedChallenge: challenge,
                expectedOrigin: origin,
                expectedRPID: rpId,
                requireUserVerification: true,
                supportedAlgorithmIDs: [...PASSKEYS.algorithms],
            });
            info = result.verified ? result.registrationInfo : undefined;
        } catch {
            info = undefined;
        }
        if (!info) throw new AppError(400, 'invalid_request', 'The authenticator response failed verification');

        const now = this.clock.now();
        const row: PasskeyRow = {
            id: crypto.randomUUID(),
            credential_id: info.credential.id,
            public_key: toBase64Url(info.credential.publicKey),
            sign_count: info.credential.counter,
            transports: JSON.stringify(info.credential.transports ?? []),
            name,
            prf_capable: 0,
            created_at: now,
            last_used_at: null,
        };
        try {
            await this.db.batch(this.passkeys.insertStatements(row, PASSKEYS.max));
        } catch (err) {
            if (isCasFailure(err))
                throw new AppError(409, 'conflict', 'The passkey limit has been reached', { max: PASSKEYS.max });
            if (err instanceof Error && /UNIQUE/i.test(err.message)) {
                throw new AppError(409, 'conflict', 'This passkey is already registered');
            }
            throw err;
        }
        return row;
    }

    // ---------------------------------------------------------------- 列表与管理

    list(): Promise<PasskeyListRow[]> {
        return this.passkeys.list();
    }

    async update(id: string, patch: { name?: string; prfCapable?: boolean }): Promise<PasskeyRow> {
        if (!(await this.passkeys.update(id, patch))) throw new AppError(404, 'not_found', 'Passkey not found');
        return (await this.passkeys.find(id))!;
    }

    /** 删除一个 Passkey，连同它的密钥槽。二级密码槽和恢复密钥槽不受影响。 */
    async remove(id: string): Promise<void> {
        const [, result] = await this.db.batch([
            this.vaults.deletePasskeySlotsStatement(id),
            this.passkeys.deleteStatement(id),
        ]);
        if ((result?.meta.changes ?? 0) === 0) throw new AppError(404, 'not_found', 'Passkey not found');
    }

    /**
     * 给一个 Passkey 建立私密笔记本的密钥槽。调用前路由已经要求解锁态：
     * 客户端手里有 Vault Key，才包得出这个密钥槽。
     */
    async putKeyslot(passkeyId: string, prfSalt: string, slot: NewKeyslot): Promise<void> {
        const salt = fromBase64Url(prfSalt);
        if (!salt || salt.length !== PASSKEYS.prfSaltBytes) {
            throw new AppError(400, 'invalid_request', `prf_salt must be ${PASSKEYS.prfSaltBytes} bytes`);
        }
        try {
            await this.db.batch(this.vaults.putPasskeySlotStatements(passkeyId, prfSalt, slot, this.clock.now()));
        } catch (err) {
            if (isCasFailure(err)) {
                throw new AppError(
                    409,
                    'conflict',
                    'This passkey does not exist or has not been confirmed to support PRF',
                );
            }
            if (err instanceof Error && /UNIQUE|PRIMARY KEY/i.test(err.message)) {
                throw new AppError(409, 'conflict', 'The key slot id is already in use');
            }
            throw err;
        }
    }

    // ---------------------------------------------------------------- 登录与再次验证

    /**
     * 登录（或再次验证）用的 challenge。匿名可调用，不写数据库。
     * 列出已登记的凭据 id：不带「可发现凭据」的安全密钥靠它才能用。凭据 id 是不透明的随机数，不泄露别的信息。
     */
    async loginOptions(): Promise<CeremonyStart<RequestOptions>> {
        const { rpId } = await this.relyingParty();
        const rows = await this.passkeys.list();
        const issued = await issueChallenge(this.keys(), 'login', this.clock.now());
        const options = await generateAuthenticationOptions({
            rpID: rpId,
            challenge: issued.challenge as Uint8Array<ArrayBuffer>,
            allowCredentials: rows.map(descriptor) as never,
            userVerification: 'required',
        });
        return { options, cookie: issued.cookie, expiresAt: issued.expiresAt };
    }

    /** 用 Passkey 登录：验证通过后创建会话。不受主密码失败锁定的影响。 */
    async login(
        cookie: string | undefined,
        response: AuthenticationResponseJSON,
        deviceName: string,
        client: SessionKind,
        ip: string,
        /** 设备 cookie 里的设备令牌 */
        deviceToken?: string,
    ): Promise<SessionGrant> {
        const { statement } = await this.assert(cookie, 'login', response);
        const grant = await this.auth.createSession(client, deviceName, [statement], deviceToken);
        if (grant.newDevice) {
            this.notify.queue({ kind: 'new_device', device: deviceName, method: 'passkey', ipSegment: ipSegment(ip) });
        }
        return grant;
    }

    /** 用 Passkey 再次验证身份（敏感操作之前）。 */
    async reauthenticate(
        session: SessionRow,
        cookie: string | undefined,
        response: AuthenticationResponseJSON,
    ): Promise<number> {
        const { statement } = await this.assert(cookie, 'login', response);
        return this.auth.markReauthenticated(session, [statement]);
    }

    // ---------------------------------------------------------------- 解锁私密笔记本

    /** 解锁用的 challenge，以及每个可用的凭据对应的 PRF 输入。只列有密钥槽的 Passkey。 */
    async unlockOptions(): Promise<UnlockCeremony> {
        const { rpId } = await this.relyingParty();
        const rows = await this.passkeys.listUnlockable();
        if (rows.length === 0) throw new AppError(404, 'not_found', 'No passkey can unlock the vault');
        const issued = await issueChallenge(this.keys(), 'unlock', this.clock.now());
        const options = await generateAuthenticationOptions({
            rpID: rpId,
            challenge: issued.challenge as Uint8Array<ArrayBuffer>,
            allowCredentials: rows.map(descriptor) as never,
            userVerification: 'required',
        });
        return {
            options,
            cookie: issued.cookie,
            expiresAt: issued.expiresAt,
            prfSalts: rows.map((row) => ({ credentialId: row.credential_id, prfSalt: row.prf_salt })),
        };
    }

    /**
     * 用 Passkey 解锁：签名验证通过后，让会话进入解锁态，并交出这个 Passkey 的密钥槽。
     * 不计入二级密码的失败计数，也不受它的锁定影响（docs/07-auth.md 第 8.2 节）。
     */
    async unlock(
        session: SessionRow,
        cookie: string | undefined,
        response: AuthenticationResponseJSON,
    ): Promise<UnlockGrant> {
        const { passkey, statement } = await this.assert(cookie, 'unlock', response);
        const [vault, slot] = await Promise.all([this.vaults.find(), this.vaults.findPasskeySlot(passkey.id)]);
        if (!vault || !slot) throw new AppError(404, 'not_found', 'This passkey has no vault key slot');
        await this.db.batch([statement]);
        return this.vault.grant(session, vault.vk_id, slot);
    }

    // ---------------------------------------------------------------- 内部

    /**
     * 验证一次断言：challenge 来自 cookie，签名用登记时存下的公钥核对。
     * 返回用的是哪个 Passkey，以及「记下新的签名计数」的语句（由调用方和它自己的写入放在一批里）。
     * 任何一步不通过都是同一个 401，不说明原因。
     */
    private async assert(
        cookie: string | undefined,
        purpose: ChallengePurpose,
        response: AuthenticationResponseJSON,
    ): Promise<{ passkey: PasskeyRow; statement: D1PreparedStatement }> {
        const { rpId, origin } = await this.relyingParty();
        const challenge = await this.challenge(cookie, purpose);
        const denied = new AppError(401, 'invalid_credentials', 'Passkey verification failed');

        const passkey = typeof response.id === 'string' ? await this.passkeys.findByCredentialId(response.id) : null;
        const publicKey = passkey ? fromBase64Url(passkey.public_key) : null;
        if (!passkey || !publicKey) throw denied;

        let newCounter: number;
        try {
            const result = await verifyAuthenticationResponse({
                response,
                expectedChallenge: challenge,
                expectedOrigin: origin,
                expectedRPID: rpId,
                credential: {
                    id: passkey.credential_id,
                    publicKey: publicKey as Uint8Array<ArrayBuffer>,
                    counter: passkey.sign_count,
                    transports: parseTransports(passkey) as never,
                },
                requireUserVerification: true,
            });
            if (!result.verified) throw denied;
            newCounter = result.authenticationInfo.newCounter;
        } catch {
            throw denied;
        }
        return { passkey, statement: this.passkeys.usedStatement(passkey.id, newCounter, this.clock.now()) };
    }

    private async challenge(cookie: string | undefined, purpose: ChallengePurpose): Promise<string> {
        const challenge = await readChallenge(this.keys(), cookie, purpose, this.clock.now());
        if (!challenge)
            throw new AppError(400, 'invalid_request', 'The challenge does not exist or has expired; start again');
        return challenge;
    }

    /** RP ID 取规范源的主机名。换了规范源，所有 Passkey 就都对不上了。 */
    private async relyingParty(): Promise<{ rpId: string; origin: string; instanceId: string }> {
        const instance = await this.instance.getCached();
        if (!instance) throw new AppError(404, 'not_found', 'The instance has not been claimed');
        return {
            rpId: new URL(instance.canonical_origin).hostname,
            origin: instance.canonical_origin,
            instanceId: instance.instance_id,
        };
    }

    private keys(): ServerKeys {
        if (!isUsableSecret(this.env.INSTANCE_SECRET, INSTANCE_SECRET_MIN_LENGTH)) {
            throw new AppError(503, 'not_configured', 'INSTANCE_SECRET is missing or invalid');
        }
        return new ServerKeys(this.env.INSTANCE_SECRET);
    }
}
