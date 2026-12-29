// 验证码器（M13）：状态、启用、签名解锁、恢复、停用和重置、拉取和推送、换密钥、换手机的中转。
// 设计见 docs/07-auth.md 第 12 节、docs/08-data-model.md 第 13 节、docs/09-sync-protocol.md 第 12 节、docs/10-api.md 第 2.9 节；
// 签名和挑战的格式见 docs/06-crypto-spec.md 第 9.8 节。
//
// 服务端从不解密、从不合并：每一条都是不透明的信封加一个版本号。它能做的只有核对签名、核对信封的形状和版本号。
import { ENVELOPE_KIND, OTP, THROTTLE } from '../config';
import type { Env } from '../env';
import { AppError, type ErrorCode } from '../errors';
import type { Clock } from '../infra/clock';
import { fromBase64Url, sha256, toBase64Url } from '../infra/crypto';
import { type Database, isCasFailure } from '../infra/database';
import {
    issueOtpChallenge,
    isSmallOrderPublicKey,
    isValidOtpChallenge,
    isValidSlotSignature,
    type OtpPurpose,
    otpSignedMessage,
    rekeyListDigest,
    verifyEd25519,
} from '../infra/otp-signature';
import { INSTANCE_SECRET_MIN_LENGTH, isUsableSecret, ServerKeys } from '../infra/secrets';
import { type AppliedMutationRepository, isDuplicateMutation } from '../repositories/applied-mutation.repository';
import {
    AFTER_ALL,
    type NewOtpItem,
    type OtpItemRow,
    type OtpRepository,
    type OtpRow,
    type OtpTransferRow,
    type StagedOtpItem,
} from '../repositories/otp.repository';
import type { SessionRepository, SessionRow } from '../repositories/session.repository';
import type { SyncRepository } from '../repositories/sync.repository';
import type { ThrottleRepository, ThrottleRow } from '../repositories/throttle.repository';
import type { TombstoneRepository } from '../repositories/tombstone.repository';
import type { InstanceService } from './instance.service';
import { afterFailure, assertNotLocked } from './lockout';

// ---------------------------------------------------------------- 类型

export interface OtpStatus {
    enabled: boolean;
    otp: OtpRow | null;
    unlocked: boolean;
    unlockedUntil: number | null;
    /** 这条流当前的序号。只在解锁时给 */
    seq: number | null;
}

/** 一个签名：用哪把公钥核对由用途决定，这里只有签名本身（Base64URL）。 */
export interface SignedRequest {
    challenge: string;
    signature: string;
}

export interface EnableInput {
    otpId: string;
    rootPublicKey: string;
    recoveryPublicKey: string;
    recoverySlot: string;
    /** 根签名私钥对恢复密钥槽的签名（06 第 9.8 节的 otp-slot） */
    recoverySlotSignature: string;
    challenge: string;
    rootSignature: string;
    recoverySignature: string;
}

export interface OtpItem {
    id: string;
    version: number;
    data: string;
    changeSeq: number;
}

export interface OtpChanges {
    epoch: number;
    seq: number;
    items: OtpItem[];
    deleted: { id: string; changeSeq: number }[];
    nextCursor: number;
    /** 没拉完、而且断在一个序号中间时，下一页从这个 id 之后接着拉 */
    nextAfter: string | null;
    hasMore: boolean;
    /** 服务端此刻的时间（Unix 毫秒）：App 用它估算本机时钟的偏差（docs/20-otp-authenticator-plan.md 第 5.4 节） */
    serverTime: number;
}

export type OtpMutationInput =
    | { mutationId: string; type: 'item.put'; id: string; baseVersion: number; data: string }
    | { mutationId: string; type: 'item.purge'; id: string; baseVersion: number };

export type OtpMutationStatus = 'ok' | 'conflict' | 'gone' | 'rejected';

export interface OtpMutationResult {
    mutationId: string;
    status: OtpMutationStatus;
    changeSeq: number | null;
    version: number | null;
    /** conflict 时服务端当前的那一份 */
    item: OtpItem | null;
    error: { code: ErrorCode; message: string } | null;
}

export interface RekeyCommitInput {
    challenge: string;
    rootSignature: string;
    newRootSignature: string;
    newRecoverySignature: string;
    rootPublicKey: string;
    recoveryPublicKey: string;
    recoverySlot: string;
    /** 新的根签名私钥对新的恢复密钥槽的签名 */
    recoverySlotSignature: string;
}

export interface StageItemInput {
    id: string;
    version: number;
    data: string;
}

export interface TransferInfo {
    id: string;
    deviceName: string | null;
    signedInAt: number | null;
    createdAt: number;
    expiresAt: number;
    ready: boolean;
    /** 这条中转是不是这个会话自己发起的。正常换手机不会这样：旧手机只授权别的会话发起的 */
    own: boolean;
}

/** 恢复密钥槽的签名，用哪把根签名公钥核对。 */
interface SlotSignature {
    publicKey: Uint8Array;
    slot: Uint8Array;
    signature: string;
}

// ---------------------------------------------------------------- 校验

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 06 第 9.1 节：id 一律是小写、带短横线的 36 个字符，别的写法直接报错（附加认证数据逐字节比较）。 */
export const isOtpUuid = (value: string): boolean => UUID.test(value);

const invalid = (message: string): AppError => new AppError(400, 'invalid_request', message);

/** 严格的 Base64URL：不带 =，解码后再编码必须和原文相同（最后一个字符的填充位不为 0 的拒绝）。 */
function strictBytes(text: string, length: number | null, what: string): Uint8Array {
    const bytes = /^[A-Za-z0-9_-]*$/.test(text) ? fromBase64Url(text) : null;
    if (!bytes || toBase64Url(bytes) !== text || (length !== null && bytes.length !== length)) {
        throw invalid(`${what} is not valid`);
    }
    return bytes;
}

const envelopeHeaderIs = (bytes: Uint8Array, kind: number): boolean =>
    bytes[0] === 0x53 && bytes[1] === 0x4e && bytes[2] === 1 && bytes[3] === kind;

/** 种类 8 的信封：头对、长度在范围里、去掉 44 字节之后是 256 的整数倍。返回解出的字节，不合格返回 null。 */
export function otpItemEnvelope(text: string): Uint8Array | null {
    const maxChars = Math.ceil(((OTP.itemRecordMaxBytes + OTP.itemOverheadBytes) * 4) / 3);
    if (text.length > maxChars || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
    const bytes = fromBase64Url(text);
    if (!bytes || toBase64Url(bytes) !== text) return null;
    const record = bytes.length - OTP.itemOverheadBytes;
    if (record < OTP.itemBlockBytes || record > OTP.itemRecordMaxBytes || record % OTP.itemBlockBytes !== 0)
        return null;
    return envelopeHeaderIs(bytes, ENVELOPE_KIND.otpItem) ? bytes : null;
}

function recoverySlotBytes(text: string): Uint8Array {
    const bytes = strictBytes(text, OTP.recoverySlotBytes, 'The recovery slot');
    if (!envelopeHeaderIs(bytes, ENVELOPE_KIND.otpRecovery))
        throw invalid('The recovery slot is not a kind 9 envelope');
    return bytes;
}

/** 启用、换密钥时上传的签名公钥：32 字节，不是小阶点（06 第 9.8 节）。 */
function signPublicKey(text: string, what: string): Uint8Array {
    const bytes = strictBytes(text, OTP.publicKeyBytes, what);
    if (isSmallOrderPublicKey(bytes)) throw invalid(`${what} is a small-order point`);
    return bytes;
}

/** 从备份恢复时核对清单里的那一节：和启用时上传的要求一样。不合格抛 400。 */
export function checkOtpKeys(keys: {
    otpId: string;
    rootPublicKey: string;
    recoveryPublicKey: string;
    recoverySlot: string;
}) {
    if (!isOtpUuid(keys.otpId)) throw invalid('otp_id must be a lowercase UUID');
    signPublicKey(keys.rootPublicKey, 'The root public key');
    signPublicKey(keys.recoveryPublicKey, 'The recovery public key');
    recoverySlotBytes(keys.recoverySlot);
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (text: string): Uint8Array =>
    new Uint8Array((text.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16)));

const toItem = (row: OtpItemRow): OtpItem => ({
    id: row.id,
    version: row.version,
    data: row.data,
    changeSeq: row.change_seq,
});

const result = (
    mutationId: string,
    status: OtpMutationStatus,
    fields: Partial<Omit<OtpMutationResult, 'mutationId' | 'status'>> = {},
): OtpMutationResult => ({
    mutationId,
    status,
    changeSeq: fields.changeSeq ?? null,
    version: fields.version ?? null,
    item: fields.item ?? null,
    error: fields.error ?? null,
});

const rejected = (mutationId: string, code: ErrorCode, message: string): OtpMutationResult =>
    result(mutationId, 'rejected', { error: { code, message } });

const sessionBucket = (session: SessionRow): string => `otp:${session.id}`;

/** 合并条目和墓碑时比较 (序号, id)。 */
const before = (a: { change_seq: number; id: string }, b: { change_seq: number; id: string }): boolean =>
    a.change_seq < b.change_seq || (a.change_seq === b.change_seq && a.id < b.id);

// ---------------------------------------------------------------- 服务

export class OtpService {
    constructor(
        private readonly env: Env,
        private readonly clock: Clock,
        private readonly db: Database,
        private readonly rows: OtpRepository,
        private readonly sessions: SessionRepository,
        private readonly throttle: ThrottleRepository,
        private readonly sync: SyncRepository,
        private readonly tombstones: TombstoneRepository,
        private readonly applied: AppliedMutationRepository,
        private readonly instance: InstanceService,
    ) {}

    // ---------------------------------------------------------------- 状态和解锁态

    async status(session: SessionRow): Promise<OtpStatus> {
        const otp = await this.rows.find();
        const unlocked = otp !== null && this.isUnlocked(session);
        return {
            enabled: otp !== null,
            otp,
            unlocked,
            unlockedUntil: unlocked ? session.otp_unlocked_until : null,
            seq: unlocked ? (await this.sync.head()).otp : null,
        };
    }

    /** 两个条件：单次时长没过期；自解锁起没有超过 1 小时。 */
    isUnlocked(session: SessionRow): boolean {
        const now = this.clock.now();
        return (
            session.otp_unlocked_until !== null &&
            session.otp_unlocked_until > now &&
            session.otp_unlock_started !== null &&
            session.otp_unlock_started + OTP.unlockMaxMs > now
        );
    }

    /** 验证码器得是启用着的。返回它的那一行。 */
    async requireEnabled(): Promise<OtpRow> {
        const otp = await this.rows.find();
        if (!otp) throw new AppError(404, 'not_found', 'The authenticator is not enabled');
        return otp;
    }

    /**
     * 要求启用着、而且这个会话处于解锁态。拉取、推送、换密钥、旧手机那一侧的换手机都要过这一关。
     * 剩余时间不多时顺延，但不超过 1 小时的绝对上限。顺延是有条件的写入（sessions.otpExtendStatement）：
     * 请求开始之后别处上了锁（App 进后台、别的手机换密钥、停用、重置、锁屏）的，不会被它重新解开，这次请求也是 423。
     *
     * 返回的这一行是之后写入时的基准：推送、放入中转的批次里断言验证码器和根公钥还是它（assertCurrentKeyStatement）。
     */
    async requireUnlocked(session: SessionRow): Promise<OtpRow> {
        const otp = await this.requireEnabled();
        const locked = () => new AppError(423, 'otp_locked', 'The authenticator is locked');
        if (!this.isUnlocked(session)) throw locked();
        const now = this.clock.now();
        const until = session.otp_unlocked_until!;
        const started = session.otp_unlock_started!;
        if (until - now < OTP.extendBelowMs) {
            const next = Math.min(now + OTP.unlockTtlMs, started + OTP.unlockMaxMs);
            if (next > until) {
                const [extended] = await this.db.batch([this.sessions.otpExtendStatement(session.id, next, started)]);
                if ((extended?.meta.changes ?? 0) === 0) {
                    session.otp_unlocked_until = null;
                    session.otp_unlock_started = null;
                    throw locked();
                }
                session.otp_unlocked_until = next;
            }
        }
        return otp;
    }

    /**
     * 写入的批次断言失败之后，看是不是验证码器本身变了：停用、重置了是 404；换过密钥、重新启用了是 423
     * （这个会话已经被那一步上了锁，用新的密钥重新解锁、拉取之后再推）。没变就是别的原因，什么都不做。
     */
    private async assertSameKey(otp: OtpRow): Promise<void> {
        const current = await this.rows.find();
        if (!current) throw new AppError(404, 'not_found', 'The authenticator is not enabled');
        if (current.otp_id !== otp.otp_id || current.root_public_key !== otp.root_public_key) {
            throw new AppError(423, 'otp_locked', 'The authenticator was rekeyed or reset elsewhere');
        }
    }

    // ---------------------------------------------------------------- 签名

    /** 签名用的挑战。顺带给出服务端此刻的时间：App 解锁时先拿它对时，验证码一开始就按服务器时间算 */
    async challenge(
        session: SessionRow,
        purpose: OtpPurpose,
    ): Promise<{ challenge: string; expiresAt: number; serverTime: number }> {
        const now = this.clock.now();
        return { ...(await issueOtpChallenge(this.keys(), session.id, purpose, now)), serverTime: now };
    }

    /**
     * 核对一组签名（同一个挑战、同一段内容，各用各的公钥），启用、换密钥时再加上恢复密钥槽的签名。
     * 挑战不对是 400，不计入失败；签名不对是 401，计入这个会话的失败锁定；锁着时是 423。
     */
    private async verify(
        session: SessionRow,
        purpose: OtpPurpose,
        otpId: string,
        challenge: string,
        content: readonly Uint8Array[] | null,
        signatures: readonly { publicKey: Uint8Array; signature: string }[],
        slotSignature: SlotSignature | null = null,
    ): Promise<void> {
        const keys = this.keys();
        if (!(await isValidOtpChallenge(keys, session.id, purpose, challenge, this.clock.now()))) {
            throw new AppError(
                400,
                'invalid_challenge',
                'The challenge has expired or does not belong to this request',
            );
        }
        await this.throttled(session, async () => {
            const message = await otpSignedMessage(purpose, otpId, challenge, content);
            let valid = true;
            for (const { publicKey, signature } of signatures) {
                const bytes = /^[A-Za-z0-9_-]{86}$/.test(signature) ? fromBase64Url(signature) : null;
                if (!bytes || !(await verifyEd25519(publicKey, message, bytes))) valid = false;
            }
            if (slotSignature && !(await this.isValidSlot(otpId, slotSignature))) valid = false;
            return valid;
        });
    }

    private isValidSlot(otpId: string, slot: SlotSignature): Promise<boolean> {
        return isValidSlotSignature(slot.publicKey, otpId, slot.slot, slot.signature);
    }

    /**
     * 按这个会话的失败锁定核对：锁着时 423；check 不通过时记一次失败、401 invalid_signature；通过时清零。
     */
    private async throttled(session: SessionRow, check: () => Promise<boolean>): Promise<void> {
        const now = this.clock.now();
        const bucket = sessionBucket(session);
        const attempts = await this.throttle.find(bucket);
        assertNotLocked(attempts, now);
        if (!(await check())) {
            await this.recordFailure(bucket, attempts, now);
            throw new AppError(401, 'invalid_signature', 'The signature does not match');
        }
        if (attempts) await this.db.batch([this.throttle.clearStatement(bucket)]);
    }

    private async recordFailure(bucket: string, attempts: ThrottleRow | null, now: number): Promise<void> {
        const next = afterFailure(attempts, THROTTLE, now);
        await this.db.batch([this.throttle.recordFailureStatement(bucket, next.failCount, next.lockedUntil, now)]);
    }

    // ---------------------------------------------------------------- 启用、解锁、恢复、停用

    async enable(session: SessionRow, input: EnableInput): Promise<OtpStatus> {
        if (!isOtpUuid(input.otpId)) throw invalid('otp_id must be a lowercase UUID');
        const rootKey = signPublicKey(input.rootPublicKey, 'The root public key');
        const recoveryKey = signPublicKey(input.recoveryPublicKey, 'The recovery public key');
        const slot = recoverySlotBytes(input.recoverySlot);
        if (await this.rows.find()) throw new AppError(409, 'otp_exists', 'The authenticator is already enabled');

        await this.verify(
            session,
            'enable',
            input.otpId,
            input.challenge,
            [rootKey, recoveryKey, slot],
            [
                { publicKey: rootKey, signature: input.rootSignature },
                { publicKey: recoveryKey, signature: input.recoverySignature },
            ],
            { publicKey: rootKey, slot, signature: input.recoverySlotSignature },
        );
        const now = this.clock.now();
        try {
            await this.db.batch([
                ...this.rows.enableStatements({
                    otpId: input.otpId,
                    signAlg: OTP.signAlg,
                    rootPublicKey: input.rootPublicKey,
                    recoveryPublicKey: input.recoveryPublicKey,
                    recoverySlot: input.recoverySlot,
                    recoverySlotSignature: input.recoverySlotSignature,
                    now,
                }),
                // 启用的这个会话直接处于解锁态：它刚证明过手里有根密钥
                this.sessions.otpUnlockStatement(session.id, now + OTP.unlockTtlMs, now),
            ]);
        } catch (err) {
            if (isCasFailure(err)) throw new AppError(409, 'otp_exists', 'The authenticator is already enabled');
            throw err;
        }
        session.otp_unlocked_until = now + OTP.unlockTtlMs;
        session.otp_unlock_started = now;
        return this.status(session);
    }

    async unlock(session: SessionRow, input: SignedRequest): Promise<{ unlockedUntil: number }> {
        const otp = await this.requireEnabled();
        await this.verify(session, 'unlock', otp.otp_id, input.challenge, null, [
            { publicKey: this.storedKey(otp.root_public_key), signature: input.signature },
        ]);
        const now = this.clock.now();
        const until = now + OTP.unlockTtlMs;
        await this.db.batch([this.sessions.otpUnlockStatement(session.id, until, now)]);
        session.otp_unlocked_until = until;
        session.otp_unlock_started = now;
        return { unlockedUntil: until };
    }

    async lock(session: SessionRow): Promise<void> {
        if (session.otp_unlocked_until === null && session.otp_unlock_started === null) return;
        await this.db.batch([this.sessions.otpUnlockStatement(session.id, null, null)]);
        session.otp_unlocked_until = null;
        session.otp_unlock_started = null;
    }

    /** 用恢复签名取回恢复密钥槽。不解锁：恢复签名只能做这一件事（06 第 9.2 节）。 */
    async recovery(session: SessionRow, input: SignedRequest): Promise<{ otpId: string; recoverySlot: string }> {
        const otp = await this.requireEnabled();
        await this.verify(session, 'recovery', otp.otp_id, input.challenge, null, [
            { publicKey: this.storedKey(otp.recovery_public_key), signature: input.signature },
        ]);
        return { otpId: otp.otp_id, recoverySlot: otp.recovery_slot };
    }

    /**
     * 补上恢复密钥槽的签名（启用得早、还没有签名的；已有时覆盖）。用现在的根签名公钥核对现在的槽，
     * 不对时和别的签名不对一样：401，计入这个会话的失败锁定。
     */
    async signRecoverySlot(session: SessionRow, signature: string): Promise<void> {
        const otp = await this.requireUnlocked(session);
        const slot = fromBase64Url(otp.recovery_slot);
        if (!slot) throw new Error('A stored recovery slot is not Base64URL');
        await this.throttled(session, () =>
            this.isValidSlot(otp.otp_id, { publicKey: this.storedKey(otp.root_public_key), slot, signature }),
        );
        try {
            await this.db.batch(this.rows.slotSignatureStatements(otp, signature));
        } catch (err) {
            if (isCasFailure(err)) {
                throw new AppError(409, 'conflict', 'The authenticator was rekeyed or reset elsewhere', {
                    reason: 'key_changed',
                });
            }
            throw err;
        }
    }

    /** 停用：根签名证明手里有根密钥（另要最近再次验证过身份，由路由把关）。 */
    async disable(session: SessionRow, input: SignedRequest): Promise<void> {
        const otp = await this.requireEnabled();
        await this.verify(session, 'disable', otp.otp_id, input.challenge, null, [
            { publicKey: this.storedKey(otp.root_public_key), signature: input.signature },
        ]);
        // 验证码器和根公钥都还是核对签名时的那一份：这期间别处换过密钥的，旧的根签名不能拿来停用
        await this.wipe(this.rows.assertCurrentKeyStatement(otp));
    }

    /** 所有手机都丢了、恢复密钥也丢了时重置：效果同停用，不要签名（20 第 4.4 节）。 */
    async reset(): Promise<void> {
        const otp = await this.rows.find();
        // 验证码器还是读到的那一个；读到没启用的，执行时也还没启用
        await this.wipe(otp ? this.rows.assertCurrentStatement(otp.otp_id) : this.rows.assertNotEnabledStatement());
    }

    /** 删掉验证码器的全部数据。assertion 不成立时整批回滚：别处刚换了密钥、重置又重新启用的，不会被顺手删掉。 */
    private async wipe(assertion: D1PreparedStatement): Promise<void> {
        try {
            await this.db.batch([assertion, ...this.rows.wipeStatements(), this.sessions.otpLockOthersStatement(null)]);
        } catch (err) {
            if (isCasFailure(err)) {
                throw new AppError(
                    409,
                    'conflict',
                    'The authenticator was rekeyed, or reset and enabled again elsewhere',
                );
            }
            throw err;
        }
    }

    // ---------------------------------------------------------------- 拉取

    async changes(session: SessionRow, cursor: number, after: string | null): Promise<OtpChanges> {
        await this.requireUnlocked(session);
        const limit = OTP.changesPageSize;
        const [itemsStatement, tombstonesStatement] = this.rows.changesStatements(
            cursor,
            after ?? AFTER_ALL,
            limit + 1,
        );
        const [headResult, itemsResult, tombstonesResult] = await this.db.batch([
            this.sync.headStatement(),
            itemsStatement,
            tombstonesStatement,
        ]);
        const head = this.sync.headFrom(headResult);
        // 和笔记的流一样（sync.service.ts）：游标太旧，或者比服务端的序号还大（数据库被恢复到过去），都要从 0 重新拉；
        // 游标 0 始终可用，它表示「我什么都没有」
        if ((cursor !== 0 && cursor < head.min_valid_otp) || cursor > head.otp) {
            throw new AppError(410, 'cursor_expired', 'The cursor is too old; sync again from 0');
        }
        const items = (itemsResult?.results ?? []) as OtpItemRow[];
        const deleted = (tombstonesResult?.results ?? []) as { id: string; change_seq: number }[];

        // 两路按 (序号, id) 合并，取前 limit 条
        const page: (
            { kind: 'item'; row: OtpItemRow } | { kind: 'deleted'; row: { id: string; change_seq: number } }
        )[] = [];
        let i = 0;
        let j = 0;
        while (page.length < limit && (i < items.length || j < deleted.length)) {
            const item = items[i];
            const tomb = deleted[j];
            if (item && (!tomb || before(item, tomb))) {
                page.push({ kind: 'item', row: item });
                i++;
            } else if (tomb) {
                page.push({ kind: 'deleted', row: tomb });
                j++;
            }
        }
        const hasMore = i < items.length || j < deleted.length;
        const last = page.at(-1)?.row;
        return {
            epoch: head.epoch,
            seq: head.otp,
            items: page.flatMap((entry) => (entry.kind === 'item' ? [toItem(entry.row)] : [])),
            deleted: page.flatMap((entry) =>
                entry.kind === 'deleted' ? [{ id: entry.row.id, changeSeq: entry.row.change_seq }] : [],
            ),
            nextCursor: hasMore && last ? last.change_seq : head.otp,
            nextAfter: hasMore && last ? last.id : null,
            hasMore,
            serverTime: this.clock.now(),
        };
    }

    // ---------------------------------------------------------------- 推送

    async push(session: SessionRow, mutations: OtpMutationInput[]): Promise<OtpMutationResult[]> {
        const otp = await this.requireUnlocked(session);
        const results: OtpMutationResult[] = [];
        for (const mutation of mutations) results.push(await this.apply(otp, mutation));
        return results;
    }

    private async apply(otp: OtpRow, mutation: OtpMutationInput): Promise<OtpMutationResult> {
        const { mutationId } = mutation;
        if (!isOtpUuid(mutation.id)) return rejected(mutationId, 'invalid_request', 'The id must be a lowercase UUID');
        let envelope: Uint8Array | null = null;
        if (mutation.type === 'item.put') {
            envelope = otpItemEnvelope(mutation.data);
            if (!envelope) return rejected(mutationId, 'invalid_request', 'The data is not a valid kind 8 envelope');
        }
        // 同一个变更同时到了两次、或者读和写之间别处改过：再来一轮就会认出来。
        // 别处换了密钥、停用、重置的，再来也没用，整个请求停下（assertSameKey）
        for (let round = 0; round < 2; round++) {
            try {
                return mutation.type === 'item.put'
                    ? await this.put(otp, mutation, { id: mutation.id, data: mutation.data, size: envelope!.length })
                    : await this.purge(otp, mutation);
            } catch (err) {
                if (!isCasFailure(err) && !isDuplicateMutation(err)) throw err;
                if (isCasFailure(err)) await this.assertSameKey(otp);
            }
        }
        return rejected(mutationId, 'conflict', 'The same item is being modified elsewhere; try again');
    }

    private async put(
        otp: OtpRow,
        mutation: { mutationId: string; baseVersion: number },
        item: NewOtpItem,
    ): Promise<OtpMutationResult> {
        const { mutationId, baseVersion } = mutation;
        const [existing, applied] = await Promise.all([this.rows.findItem(item.id), this.applied.find(mutationId)]);
        if (applied && applied.scope === 'otp' && applied.entity_type === 'otp_item' && applied.entity_id === item.id) {
            // 重发：上一回已经生效。版本号是那一次写成的（新建是 1，更新是基准加 1）
            return result(mutationId, 'ok', {
                changeSeq: applied.change_seq,
                version: baseVersion + 1,
            });
        }
        if (existing?.mutation_id === mutationId) {
            return result(mutationId, 'ok', { changeSeq: existing.change_seq, version: existing.version });
        }
        const now = this.clock.now();

        if (baseVersion === 0) {
            if (existing) return result(mutationId, 'conflict', { item: toItem(existing) });
            if (await this.tombstones.find('otp_item', item.id)) return result(mutationId, 'gone');
            const { max_otp_items: max } = await this.instance.limits();
            if ((await this.rows.itemCount()) >= max) {
                return rejected(mutationId, 'too_many_items', `The authenticator holds at most ${max} items`);
            }
            if (await this.instance.isDatabaseFull())
                return rejected(mutationId, 'database_full', 'The database is full');
            const results = await this.db.batch([
                this.rows.assertCurrentKeyStatement(otp),
                this.rows.assertAbsentStatement(item.id),
                this.tombstones.assertAbsentStatement('otp_item', item.id),
                this.rows.assertRoomStatement(max),
                this.sync.bumpStatement('otp'),
                this.rows.insertItemStatement(item, mutationId, now),
                this.applied.insertStatement('otp', mutationId, { type: 'otp_item', id: item.id }, 'ok', null, now),
            ]);
            return result(mutationId, 'ok', { changeSeq: this.sync.seqFrom(results[4]), version: 1 });
        }

        if (!existing) return result(mutationId, 'gone');
        if (existing.version !== baseVersion) return result(mutationId, 'conflict', { item: toItem(existing) });
        const results = await this.db.batch([
            this.rows.assertCurrentKeyStatement(otp),
            this.rows.assertVersionStatement(item.id, baseVersion),
            this.sync.bumpStatement('otp'),
            this.rows.updateItemStatement(item, mutationId, now),
            this.applied.insertStatement('otp', mutationId, { type: 'otp_item', id: item.id }, 'ok', null, now),
        ]);
        return result(mutationId, 'ok', { changeSeq: this.sync.seqFrom(results[2]), version: baseVersion + 1 });
    }

    private async purge(otp: OtpRow, mutation: { mutationId: string; id: string; baseVersion: number }) {
        const { mutationId, id, baseVersion } = mutation;
        const existing = await this.rows.findItem(id);
        if (!existing) {
            // 重复的彻底删除按成功处理
            const tombstone = await this.tombstones.find('otp_item', id);
            return tombstone
                ? result(mutationId, 'ok', { changeSeq: tombstone.change_seq })
                : result(mutationId, 'gone');
        }
        if (existing.version !== baseVersion) return result(mutationId, 'conflict', { item: toItem(existing) });
        const now = this.clock.now();
        const results = await this.db.batch([
            this.rows.assertCurrentKeyStatement(otp),
            this.rows.assertVersionStatement(id, baseVersion),
            this.sync.bumpStatement('otp'),
            this.rows.deleteItemStatement(id),
            this.tombstones.insertStatement('otp', 'otp_item', [id], now),
        ]);
        return result(mutationId, 'ok', { changeSeq: this.sync.seqFrom(results[2]) });
    }

    // ---------------------------------------------------------------- 换密钥

    async beginRekey(session: SessionRow): Promise<{ id: string; expiresAt: number }> {
        await this.requireUnlocked(session);
        const now = this.clock.now();
        const id = crypto.randomUUID();
        const expiresAt = now + OTP.rekeyTtlMs;
        await this.db.batch(this.rows.beginRekeyStatements(id, session.id, now, expiresAt));
        return { id, expiresAt };
    }

    async stageRekeyItems(session: SessionRow, rekeyId: string, items: StageItemInput[]): Promise<void> {
        await this.requireUnlocked(session);
        await this.requireRekey(session, rekeyId);
        const staged: StagedOtpItem[] = [];
        for (const item of items) {
            if (!isOtpUuid(item.id)) throw invalid('Item ids must be lowercase UUIDs');
            const envelope = otpItemEnvelope(item.data);
            if (!envelope) throw invalid(`Item ${item.id} is not a valid kind 8 envelope`);
            staged.push({ ...item, size: envelope.length, digest: hex(await sha256(envelope)) });
        }
        // 暂存是新写进库的数据：库满时和新建条目一样不收
        if (await this.instance.isDatabaseFull()) throw new AppError(507, 'database_full', 'The database is full');
        const { max_otp_items: max } = await this.instance.limits();
        try {
            await this.db.batch(
                this.rows.stageRekeyItemsStatements(rekeyId, session.id, staged, this.clock.now(), max),
            );
        } catch (err) {
            if (!isCasFailure(err)) throw err;
            const rekey = await this.rows.findRekey(rekeyId);
            if (!rekey || rekey.expires_at <= this.clock.now()) {
                throw new AppError(404, 'not_found', 'The rekey has expired');
            }
            throw new AppError(409, 'too_many_items', `The authenticator holds at most ${max} items`);
        }
    }

    /**
     * 提交换密钥：三个签名（旧的根签名、新的根签名、新的恢复签名）都核对过，
     * 再一次换上全部条目、两把公钥和恢复密钥槽（06 第 9.10 节）。
     */
    async commitRekey(session: SessionRow, rekeyId: string, input: RekeyCommitInput): Promise<{ seq: number }> {
        const otp = await this.requireUnlocked(session);
        await this.requireRekey(session, rekeyId);
        const rootKey = signPublicKey(input.rootPublicKey, 'The new root public key');
        const recoveryKey = signPublicKey(input.recoveryPublicKey, 'The new recovery public key');
        const slot = recoverySlotBytes(input.recoverySlot);

        const entries = await this.rows.rekeyEntries(rekeyId);
        const digest = await rekeyListDigest(
            entries.map((entry) => ({ id: entry.id, version: entry.version, digest: fromHex(entry.digest) })),
        );
        await this.verify(
            session,
            'rekey',
            otp.otp_id,
            input.challenge,
            [rootKey, recoveryKey, slot, digest],
            [
                { publicKey: this.storedKey(otp.root_public_key), signature: input.rootSignature },
                { publicKey: rootKey, signature: input.newRootSignature },
                { publicKey: recoveryKey, signature: input.newRecoverySignature },
            ],
            // 新的槽由新的根签名私钥签
            { publicKey: rootKey, slot, signature: input.recoverySlotSignature },
        );
        try {
            await this.db.batch([
                ...this.rows.commitRekeyStatements({
                    rekeyId,
                    sessionId: session.id,
                    oldRootPublicKey: otp.root_public_key,
                    rootPublicKey: input.rootPublicKey,
                    recoveryPublicKey: input.recoveryPublicKey,
                    recoverySlot: input.recoverySlot,
                    recoverySlotSignature: input.recoverySlotSignature,
                    now: this.clock.now(),
                }),
                // 其它手机的解锁态作废：它们手里是旧的根密钥，要用新的恢复密钥或扫码重新授权
                this.sessions.otpLockOthersStatement(session.id),
            ]);
        } catch (err) {
            if (!isCasFailure(err)) throw err;
            const current = await this.rows.find();
            if (!current || current.root_public_key !== otp.root_public_key) {
                throw new AppError(409, 'conflict', 'The authenticator was rekeyed or reset elsewhere', {
                    reason: 'key_changed',
                });
            }
            throw new AppError(409, 'conflict', 'The staged items do not match the current items', {
                reason: 'items_changed',
                ...(await this.rows.rekeyMismatch(rekeyId)),
            });
        }
        return { seq: (await this.sync.head()).otp };
    }

    async cancelRekey(session: SessionRow, rekeyId: string): Promise<void> {
        await this.requireUnlocked(session);
        await this.requireRekey(session, rekeyId);
        await this.db.batch(this.rows.dropRekeyStatements(rekeyId));
    }

    private async requireRekey(session: SessionRow, rekeyId: string): Promise<void> {
        const rekey = await this.rows.findRekey(rekeyId);
        if (!rekey || rekey.session_id !== session.id || rekey.expires_at <= this.clock.now()) {
            throw new AppError(404, 'not_found', 'The rekey does not exist or has expired');
        }
    }

    // ---------------------------------------------------------------- 换手机的中转

    /** 新手机发起。它还解不了锁，只要求验证码器启用着。 */
    async createTransfer(session: SessionRow): Promise<{ id: string; expiresAt: number }> {
        await this.requireEnabled();
        const now = this.clock.now();
        const id = crypto.randomUUID();
        const expiresAt = now + OTP.transferTtlMs;
        try {
            await this.db.batch(this.rows.createTransferStatements(id, session.id, now, expiresAt, OTP.maxTransfers));
        } catch (err) {
            if (isCasFailure(err)) throw new AppError(429, 'rate_limited', 'Too many pending transfers');
            throw err;
        }
        return { id, expiresAt };
    }

    /** 旧手机确认之前看：发起的设备名和登录时间（会话已经没了的是空）。 */
    async transferInfo(session: SessionRow, id: string): Promise<TransferInfo> {
        await this.requireUnlocked(session);
        const transfer = await this.liveTransfer(id);
        const initiator = await this.sessions.findById(transfer.session_id);
        return {
            id: transfer.id,
            deviceName: initiator?.device_name ?? null,
            signedInAt: initiator?.created_at ?? null,
            createdAt: transfer.created_at,
            expiresAt: transfer.expires_at,
            ready: transfer.content !== null,
            own: transfer.session_id === session.id,
        };
    }

    /** 旧手机放入中转内容：epk_O（32 字节）‖ 种类 10 的信封（76 字节）。只能放一次。 */
    async fillTransfer(session: SessionRow, id: string, content: string): Promise<void> {
        const otp = await this.requireUnlocked(session);
        const bytes = strictBytes(content, OTP.transferContentBytes, 'The transfer content');
        if (!envelopeHeaderIs(bytes.subarray(OTP.publicKeyBytes), ENVELOPE_KIND.otpTransfer)) {
            throw invalid('The transfer content does not carry a kind 10 envelope');
        }
        const transfer = await this.liveTransfer(id);
        // 正常换手机是旧手机授权新手机发起的中转。这个会话自己发起的，是有人拿着这台手机的会话令牌、
        // 把自己生成的码经粘贴、图片送了过来：不放入
        if (transfer.session_id === session.id) {
            throw new AppError(403, 'transfer_own_session', 'This session started the transfer itself');
        }
        if (transfer.content !== null) throw new AppError(409, 'conflict', 'The transfer has already been filled');
        try {
            // 放进去的是这台手机解锁时的根密钥：这期间别处换过密钥的不放（新手机拿到旧的根密钥也解不了锁）
            await this.db.batch([
                this.rows.assertCurrentKeyStatement(otp),
                ...this.rows.fillTransferStatements(id, content, this.clock.now()),
            ]);
        } catch (err) {
            if (!isCasFailure(err)) throw err;
            await this.assertSameKey(otp);
            throw new AppError(409, 'conflict', 'The transfer has already been filled');
        }
    }

    /** 新手机取：还没放入时 ready 为假；放入了就返回内容，同时删掉这一条。 */
    async takeTransfer(session: SessionRow, id: string): Promise<{ ready: boolean; content: string | null }> {
        await this.requireEnabled();
        const transfer = await this.liveTransfer(id);
        if (transfer.session_id !== session.id) throw new AppError(404, 'not_found', 'The transfer does not exist');
        if (transfer.content === null) return { ready: false, content: null };
        const content = await this.rows.takeTransfer(id, session.id, this.clock.now());
        if (content === null) throw new AppError(404, 'not_found', 'The transfer does not exist');
        return { ready: true, content };
    }

    async cancelTransfer(session: SessionRow, id: string): Promise<void> {
        await this.db.batch([this.rows.deleteTransferStatement(id, session.id)]);
    }

    private async liveTransfer(id: string): Promise<OtpTransferRow> {
        const transfer = isOtpUuid(id) ? await this.rows.findTransfer(id) : null;
        if (!transfer || transfer.expires_at <= this.clock.now()) {
            throw new AppError(404, 'not_found', 'The transfer does not exist or has expired');
        }
        return transfer;
    }

    // ---------------------------------------------------------------- 清理和内部

    /** 定时任务：过期的中转和换密钥的暂存。 */
    removeExpired(now: number): Promise<number> {
        return this.rows.removeExpired(now);
    }

    /** 库里存的公钥（启用、换密钥时核对过）。 */
    private storedKey(text: string): Uint8Array {
        const bytes = fromBase64Url(text);
        if (!bytes) throw new Error('A stored authenticator public key is not Base64URL');
        return bytes;
    }

    private keys(): ServerKeys {
        if (!isUsableSecret(this.env.INSTANCE_SECRET, INSTANCE_SECRET_MIN_LENGTH)) {
            throw new AppError(503, 'not_configured', 'INSTANCE_SECRET is missing or invalid');
        }
        return new ServerKeys(this.env.INSTANCE_SECRET);
    }
}
