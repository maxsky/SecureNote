import envelopeVectors from '@securenote/shared/vectors/envelope.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import {
    DecryptError,
    ENVELOPE_KIND,
    ENVELOPE_OVERHEAD_BYTES,
    type EnvelopeAad,
    envelopeFromText,
    type EnvelopeKind,
    envelopeToText,
    generateDek,
    openEnvelope,
    openJson,
    sealEnvelope,
    sealJson,
} from '../src';
import { encodeEnvelopeAad } from '../src/envelope-format';
import { sealEnvelopeWithNonce } from '../src/internal/envelope';
import { fromHex, toAad, toHex, utf8 } from './helpers';

const vectors = envelopeVectors.vectors.map((v) => ({ ...v, kind: v.kind as EnvelopeKind, aad: toAad(v.aad) }));

const AAD: EnvelopeAad = { instanceId: 'instance-1', vkId: 'vk-1', itemId: 'note-1' };
const CONTENT_AAD: EnvelopeAad = { ...AAD, revision: 3 };

describe('测试向量文件本身', () => {
    it('七个种类都有向量', () => {
        expect(new Set(vectors.map((v) => v.kind))).toEqual(new Set([1, 2, 3, 4, 5, 6, 7]));
    });

    it('种类编号与规范一致', () => {
        expect(ENVELOPE_KIND).toEqual({
            keyslot: 1,
            wrappedDek: 2,
            noteMeta: 3,
            noteContent: 4,
            folderMeta: 5,
            attachmentMeta: 6,
            thumbnail: 7,
        });
        expect(envelopeVectors.format.kinds).toEqual({
            keyslot: 1,
            wrapped_dek: 2,
            note_meta: 3,
            note_content: 4,
            folder_meta: 5,
            attachment_meta: 6,
            thumbnail: 7,
        });
    });

    it('同一个值的几种写法互相一致', () => {
        for (const v of vectors) {
            expect(toHex(utf8(v.aad_utf8)), v.name).toBe(v.aad_hex);
            expect(envelopeToText(fromHex(v.envelope_hex)), v.name).toBe(v.envelope_base64url);
            if (v.plaintext_utf8 !== null) expect(toHex(utf8(v.plaintext_utf8)), v.name).toBe(v.plaintext_hex);
            // 信封 = "SN" ‖ 版本 ‖ 种类 ‖ nonce ‖ 密文和标签
            const header = `534e01${v.kind.toString(16).padStart(2, '0')}`;
            expect(v.envelope_hex, v.name).toBe(header + v.nonce_hex + v.ciphertext_and_tag_hex);
        }
    });
});

describe('与测试向量逐字节一致', () => {
    for (const v of vectors) {
        it(`${v.name}：${v.note}`, async () => {
            expect(new TextDecoder().decode(encodeEnvelopeAad(v.kind, v.aad))).toBe(v.aad_utf8);

            const sealed = await sealEnvelopeWithNonce(
                v.kind,
                fromHex(v.key_hex),
                fromHex(v.nonce_hex),
                fromHex(v.plaintext_hex),
                v.aad,
            );
            expect(toHex(sealed)).toBe(v.envelope_hex);

            const opened = await openEnvelope(v.kind, fromHex(v.key_hex), fromHex(v.envelope_hex), v.aad);
            expect(toHex(opened)).toBe(v.plaintext_hex);

            const fromText = await openEnvelope(
                v.kind,
                fromHex(v.key_hex),
                envelopeFromText(v.envelope_base64url),
                v.aad,
            );
            expect(toHex(fromText)).toBe(v.plaintext_hex);
        });
    }

    it('明文是 JSON 的向量能用 openJson 解析', async () => {
        const v = vectors.find((x) => x.name === 'note-meta')!;
        const meta = await openJson<{ title: string }>(v.kind, fromHex(v.key_hex), fromHex(v.envelope_hex), v.aad);
        expect(meta).toEqual(JSON.parse(v.plaintext_utf8!));
    });
});

describe('sealEnvelope', () => {
    it('信封的布局：SN、版本 1、种类、24 字节 nonce、密文和 16 字节标签', async () => {
        const key = generateDek();
        const plaintext = utf8('hello');
        const envelope = await sealEnvelope(ENVELOPE_KIND.noteMeta, key, plaintext, AAD);
        expect(Array.from(envelope.subarray(0, 4))).toEqual([0x53, 0x4e, 1, 3]);
        expect(ENVELOPE_OVERHEAD_BYTES).toBe(44);
        expect(envelope).toHaveLength(plaintext.length + 44);
        expect(toHex(await openEnvelope(ENVELOPE_KIND.noteMeta, key, envelope, AAD))).toBe(toHex(plaintext));
    });

    it('每次加密都用新的随机 nonce', async () => {
        const key = generateDek();
        const nonces = new Set<string>();
        for (let i = 0; i < 20; i++) {
            const envelope = await sealEnvelope(ENVELOPE_KIND.noteMeta, key, utf8('same'), AAD);
            nonces.add(toHex(envelope.subarray(4, 28)));
        }
        expect(nonces.size).toBe(20);
    });

    it('公开接口没有传入 nonce 的参数', async () => {
        const entry = await import('../src');
        expect(sealEnvelope).toHaveLength(4);
        expect(sealJson).toHaveLength(4);
        // 名字里带 nonce 的导出只有附件的 nonce 前缀：它本来就要存在附件行上，由调用方保管
        const nonceRelated = Object.keys(entry).filter((name) => /nonce/i.test(name));
        expect(nonceRelated.sort()).toEqual(['NONCE_PREFIX_BYTES', 'generateNoncePrefix']);
        expect(Object.keys(entry)).not.toContain('sealEnvelopeWithNonce');
    });

    it('不修改传入的密钥和明文', async () => {
        const key = generateDek();
        const keyBefore = toHex(key);
        const plaintext = utf8('不要动我');
        const plaintextBefore = toHex(plaintext);
        const envelope = await sealEnvelope(ENVELOPE_KIND.noteMeta, key, plaintext, AAD);
        await openEnvelope(ENVELOPE_KIND.noteMeta, key, envelope, AAD);
        expect(toHex(key)).toBe(keyBefore);
        expect(toHex(plaintext)).toBe(plaintextBefore);
    });

    it('参数不合法时抛出 TypeError', async () => {
        const key = generateDek();
        const data = utf8('x');
        const bad: Array<[string, () => Promise<unknown>]> = [
            ['密钥不是 32 字节', () => sealEnvelope(ENVELOPE_KIND.noteMeta, key.subarray(0, 31), data, AAD)],
            ['实例 id 为空', () => sealEnvelope(ENVELOPE_KIND.noteMeta, key, data, { ...AAD, instanceId: '' })],
            ['Vault Key 的 id 为空', () => sealEnvelope(ENVELOPE_KIND.noteMeta, key, data, { ...AAD, vkId: '' })],
            ['条目 id 为空', () => sealEnvelope(ENVELOPE_KIND.noteMeta, key, data, { ...AAD, itemId: '' })],
            ['id 里有分隔符', () => sealEnvelope(ENVELOPE_KIND.noteMeta, key, data, { ...AAD, itemId: 'a|b' })],
            ['笔记正文没给修订号', () => sealEnvelope(ENVELOPE_KIND.noteContent, key, data, AAD)],
            ['修订号是负数', () => sealEnvelope(ENVELOPE_KIND.noteContent, key, data, { ...AAD, revision: -1 })],
            ['修订号不是整数', () => sealEnvelope(ENVELOPE_KIND.noteContent, key, data, { ...AAD, revision: 1.5 })],
            ['修订号是 NaN', () => sealEnvelope(ENVELOPE_KIND.noteContent, key, data, { ...AAD, revision: NaN })],
            ['别的种类给了修订号', () => sealEnvelope(ENVELOPE_KIND.noteMeta, key, data, CONTENT_AAD)],
            ['种类是预留的编号', () => sealEnvelope(8 as EnvelopeKind, key, data, AAD)],
            ['种类是 0', () => sealEnvelope(0 as EnvelopeKind, key, data, AAD)],
        ];
        for (const [name, run] of bad) {
            await expect(run(), name).rejects.toThrow(TypeError);
        }
    });
});

describe('openEnvelope', () => {
    it('失败时一律是 DecryptError，消息相同，不带原因', async () => {
        const key = generateDek();
        const envelope = await sealEnvelope(ENVELOPE_KIND.noteContent, key, utf8('secret'), CONTENT_AAD);
        const tampered = new Uint8Array(envelope);
        tampered[40] = tampered[40]! ^ 1;
        const badMagic = new Uint8Array(envelope);
        badMagic[0] = 0;
        const badVersion = new Uint8Array(envelope);
        badVersion[2] = 2;

        const attempts: Array<[string, () => Promise<unknown>]> = [
            ['密钥不对', () => openEnvelope(ENVELOPE_KIND.noteContent, generateDek(), envelope, CONTENT_AAD)],
            ['密文被改', () => openEnvelope(ENVELOPE_KIND.noteContent, key, tampered, CONTENT_AAD)],
            ['魔数不对', () => openEnvelope(ENVELOPE_KIND.noteContent, key, badMagic, CONTENT_AAD)],
            ['版本不对', () => openEnvelope(ENVELOPE_KIND.noteContent, key, badVersion, CONTENT_AAD)],
            ['种类不对', () => openEnvelope(ENVELOPE_KIND.noteMeta, key, envelope, AAD)],
            [
                '修订号不对',
                () => openEnvelope(ENVELOPE_KIND.noteContent, key, envelope, { ...CONTENT_AAD, revision: 4 }),
            ],
            ['太短', () => openEnvelope(ENVELOPE_KIND.noteContent, key, envelope.subarray(0, 43), CONTENT_AAD)],
        ];
        for (const [name, run] of attempts) {
            const error = await run().then(
                () => null,
                (e: unknown) => e,
            );
            expect(error, name).toBeInstanceOf(DecryptError);
            expect((error as DecryptError).message, name).toBe('Decryption failed');
            expect((error as DecryptError).cause, name).toBeUndefined();
        }
    });

    it('参数本身不可能解开时也是 DecryptError，带着说明原因的 cause', async () => {
        const key = generateDek();
        const envelope = await sealEnvelope(ENVELOPE_KIND.noteContent, key, utf8('secret'), CONTENT_AAD);
        const attempts: Array<[string, () => Promise<unknown>]> = [
            ['密钥不是 32 字节', () => openEnvelope(ENVELOPE_KIND.noteContent, key.subarray(1), envelope, CONTENT_AAD)],
            ['笔记正文没给修订号', () => openEnvelope(ENVELOPE_KIND.noteContent, key, envelope, AAD)],
            ['id 为空', () => openEnvelope(ENVELOPE_KIND.noteContent, key, envelope, { ...CONTENT_AAD, itemId: '' })],
            ['种类不认识', () => openEnvelope(9 as EnvelopeKind, key, envelope, AAD)],
        ];
        for (const [name, run] of attempts) {
            const error = await run().then(
                () => null,
                (e: unknown) => e,
            );
            expect(error, name).toBeInstanceOf(DecryptError);
            expect((error as DecryptError).cause, name).toBeInstanceOf(TypeError);
        }
    });

    it('明文为空的信封也能解开', async () => {
        const key = generateDek();
        const envelope = await sealEnvelope(ENVELOPE_KIND.thumbnail, key, new Uint8Array(0), AAD);
        expect(envelope).toHaveLength(44);
        expect(await openEnvelope(ENVELOPE_KIND.thumbnail, key, envelope, AAD)).toHaveLength(0);
    });
});

describe('sealJson / openJson', () => {
    it('明文是 JSON.stringify 的 UTF-8', async () => {
        const key = generateDek();
        const value = { title: '标题 🔐', nested: { list: [1, 2, 3], flag: true, nothing: null } };
        const envelope = await sealJson(ENVELOPE_KIND.noteMeta, key, value, AAD);
        const plaintext = await openEnvelope(ENVELOPE_KIND.noteMeta, key, envelope, AAD);
        expect(new TextDecoder().decode(plaintext)).toBe(JSON.stringify(value));
        expect(await openJson(ENVELOPE_KIND.noteMeta, key, envelope, AAD)).toEqual(value);
    });

    it('不能表示成 JSON 的值被拒绝', async () => {
        await expect(sealJson(ENVELOPE_KIND.noteMeta, generateDek(), undefined, AAD)).rejects.toThrow(TypeError);
    });

    it('明文不是 JSON 或不是合法的 UTF-8 时是 DecryptError', async () => {
        const key = generateDek();
        const notJson = await sealEnvelope(ENVELOPE_KIND.noteMeta, key, utf8('{"title":'), AAD);
        await expect(openJson(ENVELOPE_KIND.noteMeta, key, notJson, AAD)).rejects.toThrow(DecryptError);
        const notUtf8 = await sealEnvelope(ENVELOPE_KIND.noteMeta, key, new Uint8Array([0x22, 0xff, 0x22]), AAD);
        await expect(openJson(ENVELOPE_KIND.noteMeta, key, notUtf8, AAD)).rejects.toThrow(DecryptError);
    });
});

describe('信封的文本形式', () => {
    it('是无填充的 Base64URL，能原样转回来', async () => {
        const envelope = await sealEnvelope(ENVELOPE_KIND.noteMeta, generateDek(), utf8('x'), AAD);
        const text = envelopeToText(envelope);
        expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(toHex(envelopeFromText(text))).toBe(toHex(envelope));
    });

    it('不是 Base64URL 的文本按解密失败处理', () => {
        for (const bad of ['U04=', 'a+b/', '不是密文', 'A']) {
            expect(() => envelopeFromText(bad), bad).toThrow(DecryptError);
        }
    });
});
