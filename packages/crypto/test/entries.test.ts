import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as main from '../src';
import * as lite from '../src/lite';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const IMPORT_PATTERN = /(?:import|export)\s[^;]*?from\s+'([^']+)'/g;

/** 从一个入口文件出发，顺着相对路径的 import / export 走，列出所有会被加载的模块和外部依赖。 */
function importGraph(entry: string): { files: Set<string>; packages: Set<string> } {
    const files = new Set<string>();
    const packages = new Set<string>();
    const visit = (file: string): void => {
        if (files.has(file)) return;
        files.add(file);
        for (const match of readFileSync(file, 'utf8').matchAll(IMPORT_PATTERN)) {
            const specifier = match[1]!;
            if (specifier.startsWith('.')) visit(`${resolve(dirname(file), specifier)}.ts`);
            else packages.add(specifier);
        }
    };
    visit(resolve(SRC, entry));
    return { files, packages };
}

describe('包的入口', () => {
    it('package.json 只暴露主入口和 lite，internal 不在其中', () => {
        const manifest = JSON.parse(readFileSync(resolve(SRC, '../package.json'), 'utf8')) as {
            exports: Record<string, string>;
        };
        expect(manifest.exports).toEqual({ '.': './src/index.ts', './lite': './src/lite.ts' });
    });

    it('lite 入口不会加载 libsodium', () => {
        const graph = importGraph('lite.ts');
        expect([...graph.packages]).toEqual([]);
        expect([...graph.files].some((file) => file.includes('internal'))).toBe(false);
    });

    it('主入口会加载 libsodium（对照：上面的检查方法是有效的）', () => {
        expect([...importGraph('index.ts').packages]).toEqual(['libsodium-wrappers-sumo']);
    });

    it('主入口包含 lite 的全部导出', () => {
        for (const name of Object.keys(lite)) expect(Object.keys(main), name).toContain(name);
    });

    it('lite 入口有恢复密钥的格式、参数检查、尺寸换算和错误类型', () => {
        expect(Object.keys(lite).sort()).toEqual(
            [
                'CHUNK_CIPHER_BYTES',
                'CHUNK_PLAIN_BYTES',
                'CHUNK_TAG_BYTES',
                'DEFAULT_KDF_PARAMS',
                'DecryptError',
                'InvalidRecoveryKeyError',
                'KDF_CEILING',
                'KDF_FLOOR',
                'KEY_BYTES',
                'MAX_CHUNK_COUNT',
                'NONCE_PREFIX_BYTES',
                'RECOVERY_KEY_BYTES',
                'RECOVERY_KEY_CHARS',
                'RECOVERY_KEY_GROUP_CHARS',
                'SALT_BYTES',
                'UnsupportedKdfParamsError',
                'WeakKdfParamsError',
                'assertKdfParams',
                'chunkCount',
                'cipherSize',
                'formatRecoveryKey',
                'fromBase64Url',
                'generateDek',
                'generateNoncePrefix',
                'generateRecoveryKey',
                'generateSalt',
                'generateVaultKey',
                'parseRecoveryKey',
                'plainSize',
                'toBase64Url',
            ].sort(),
        );
    });

    it('主入口在 lite 之外只多出派生和加解密的函数', () => {
        const extra = Object.keys(main).filter((name) => !(name in lite));
        expect(extra.sort()).toEqual(
            [
                'ENVELOPE_KIND',
                'ENVELOPE_OVERHEAD_BYTES',
                'ENVELOPE_VERSION',
                'HKDF_INFO_PREFIX',
                'LOGIN_AUTH_LABEL',
                'PRF_KEK_LABEL',
                'RECOVERY_AUTH_LABEL',
                'RECOVERY_KEK_LABEL',
                'VAULT_AUTH_LABEL',
                'VAULT_KEK_LABEL',
                'argon2id',
                'decryptBytes',
                'decryptChunk',
                'deriveLoginAuth',
                'derivePrfKek',
                'deriveRecoveryKeys',
                'deriveVaultPasswordKeys',
                'encryptBytes',
                'encryptChunk',
                'envelopeFromText',
                'envelopeToText',
                'hkdfSha256',
                'openEnvelope',
                'openJson',
                'sealEnvelope',
                'sealJson',
                'unwrapDek',
                'unwrapVaultKey',
                'wrapDek',
                'wrapVaultKey',
            ].sort(),
        );
    });
});
