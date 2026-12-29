// 本地开发：wrangler dev，带上附件存储。
//
// wrangler.jsonc 里不写 R2（原因见 scripts/r2-binding.mjs），但本地运行时的 R2 是模拟的，不碰账号，
// 所以本地开发默认带上它，附件和定期备份都能用。生成的配置放在仓库根目录（相对路径不用改），退出时删掉。
// 和部署一样可以用 --config 叠加自己的部署配置（scripts/deploy-config.mjs），例如在本地试一试发信的配置。
//
// 用法：node scripts/dev.mjs [--config <部署配置>] [--no-r2] [传给 wrangler dev 的其它参数]
//   --config <文件>   自己的部署配置，叠加在 wrangler.jsonc 上。也可以用 -c <文件> 或 SECURENOTE_CONFIG
//   --no-r2           不带附件存储，看「没有启用附件」时的样子
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadDeployConfig, takeConfigArg } from './deploy-config.mjs';
import { declaresR2, withR2 } from './r2-binding.mjs';

const root = resolve(import.meta.dirname, '..');
const NO_R2_FLAG = '--no-r2';
const args = process.argv.slice(2);
const withoutR2 = args.includes(NO_R2_FLAG);
const { path: overridePath, rest: passthrough } = takeConfigArg(args.filter((arg) => arg !== NO_R2_FLAG));

const { base, config } = await loadDeployConfig(root, overridePath);
const final = withoutR2 || declaresR2(config) ? config : withR2(config);

let temporaryConfig = null;
if (final !== base) {
    temporaryConfig = resolve(root, '.wrangler.dev.json');
    writeFileSync(temporaryConfig, `${JSON.stringify(final, null, 4)}\n`);
    passthrough.unshift('-c', '.wrangler.dev.json');
}

const cleanup = () => {
    if (temporaryConfig) rmSync(temporaryConfig, { force: true });
};
const child = spawn('yarn', ['wrangler', 'dev', ...passthrough], { cwd: root, stdio: 'inherit', shell: true });
for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => child.kill(signal));
}
child.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
});
