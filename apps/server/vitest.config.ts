import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// 用类型别名而不是 interface：插件要求绑定的值是 JSON，接口类型不满足它的索引签名
type Migration = {
    name: string;
    queries: string[];
};

/**
 * 读取 drizzle-kit 生成的迁移。它的目录结构是 <时间戳>_<名字>/migration.sql，
 * 插件自带的读取函数只认平铺的 .sql 文件，所以自己读。
 */
function loadMigrations(dir: string): Migration[] {
    const out: Migration[] = [];
    for (const entry of readdirSync(dir).sort()) {
        const file = join(dir, entry, 'migration.sql');
        if (!statSync(join(dir, entry)).isDirectory()) continue;
        const queries = readFileSync(file, 'utf8')
            .split('--> statement-breakpoint')
            .map((s) => s.trim())
            .filter(Boolean);
        out.push({ name: `${entry}/migration.sql`, queries });
    }
    return out;
}

/**
 * 附件存储走哪一条路：默认是 R2 绑定；TEST_STORAGE=s3 时走 S3 接口（见 test/helpers.ts 的 STORAGE_MODE）。
 * S3 模式只跑和存储有关的测试文件。
 */
const storage = process.env.TEST_STORAGE === 's3' ? 's3' : 'binding';
const STORAGE_TESTS = ['attachments', 'backups', 'vault-attachments', 'shares'].map((name) => `test/${name}.test.ts`);

// 测试跑在真实的 Workers 运行时（workerd）里，带一个本地的 D1。
export default defineConfig({
    plugins: [
        cloudflareTest({
            wrangler: { configPath: './wrangler.test.jsonc' },
            miniflare: { bindings: { TEST_MIGRATIONS: loadMigrations('./migrations'), TEST_STORAGE: storage } },
        }),
    ],
    test: {
        include: storage === 's3' ? STORAGE_TESTS : ['test/**/*.test.ts'],
        setupFiles: ['./test/setup.ts'],
    },
});
