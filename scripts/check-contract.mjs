// 检查接口契约有没有漂移：重新从服务端导出一份，与仓库里提交的 openapi.json 逐字节比较。
// 改了接口却忘了更新契约的提交，过不了这项检查（docs/10-api.md 第 4 节）。
//
// 契约有意变更时，先运行 `yarn contract:export` 再提交。
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const committed = join(root, 'packages/api-contract/openapi.json');
const dir = mkdtempSync(join(tmpdir(), 'securenote-contract-'));
const fresh = join(dir, 'openapi.json');

try {
    // 路径是本脚本自己生成的临时目录，不含需要转义的字符
    execSync(`yarn workspace @securenote/server run openapi:export "${fresh}"`, {
        cwd: root,
        stdio: ['ignore', 'ignore', 'inherit'],
    });
    const a = readFileSync(committed, 'utf8');
    const b = readFileSync(fresh, 'utf8');
    if (a !== b) {
        console.error('The API contract is out of date: packages/api-contract/openapi.json does not match the code.');
        console.error('If the API change is intended, run `yarn contract:export` and commit the updated files.');
        process.exit(1);
    }
    console.log('The API contract matches the code.');
} finally {
    rmSync(dir, { recursive: true, force: true });
}
