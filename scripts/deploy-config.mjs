// 自己的部署配置（docs/16-deployment.md 第 2.3 节）。
//
// 仓库根目录的 wrangler.jsonc 属于项目，升级时跟着上游变。主人自己的设置（Worker 的名字、自定义域名、
// 发信、限额的封顶……）写在另一个文件里，部署时用 --config 指定（Workers Builds 里也可以用构建变量 SECURENOTE_CONFIG），
// 在这里叠加到 wrangler.jsonc 上，得到这次用的配置。fork 之后把这个文件提交进自己的仓库，
// 和上游合并时不会冲突：上游只提供 deploy/example.jsonc。
//
// 叠加的规则：
// - 普通的值：覆盖。
// - 对象（vars、observability、triggers……）：逐个键叠加。
// - 绑定的列表（d1_databases、r2_buckets、send_email、ratelimits……）：按绑定名（binding 或 name）对上的那一项叠加，
//   对不上的追加。例如只写 [{ "binding": "DB", "database_name": "my-notes" }] 就只改数据库的名字。
// - 别的列表（routes、triggers.crons……）：整个换掉。
// - 值为 null：删掉这一项。
// 生成的配置放在仓库根目录，所以文件里的相对路径按仓库根目录算。
// 机密（INSTANCE_SECRET 等）不能写在这里：它们要用 wrangler secret put 或在控制台添加，写进文件就进了仓库。
import { resolve } from 'node:path';

/** Workers Builds 里指定部署配置用的构建变量 */
export const CONFIG_ENV = 'SECURENOTE_CONFIG';

/** 只能作为机密添加、不能写进配置文件的变量 */
const SECRET_NAMES = ['INSTANCE_SECRET', 'SETUP_TOKEN', 'RESET_TOKEN', 'CF_API_TOKEN'];

/** @param {unknown} value */
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * 绑定列表里一项的绑定名。不是绑定（没有 binding、name）时是 null
 * @param {unknown} item
 */
const bindingName = (item) => {
    if (!isPlainObject(item)) return null;
    const record = /** @type {Record<string, unknown>} */ (item);
    const name = record.binding ?? record.name;
    return typeof name === 'string' ? name : null;
};

/** @param {unknown[]} list */
const isBindingList = (list) => list.length > 0 && list.every((item) => bindingName(item) !== null);

/**
 * 把 patch 叠加到 base 上，返回新的值（不改动传入的对象）。返回 undefined 表示删掉这一项。
 * @param {unknown} base
 * @param {unknown} patch
 * @returns {unknown}
 */
export function overlay(base, patch) {
    if (patch === null) return undefined;
    if (Array.isArray(patch)) {
        if (!Array.isArray(base) || !isBindingList(base) || !isBindingList(patch)) return patch;
        const merged = [...base];
        for (const item of patch) {
            const index = merged.findIndex((existing) => bindingName(existing) === bindingName(item));
            if (index >= 0) merged[index] = overlay(merged[index], item);
            else merged.push(item);
        }
        return merged;
    }
    if (isPlainObject(patch)) {
        /** @type {Record<string, unknown>} */
        const merged = isPlainObject(base) ? { .../** @type {Record<string, unknown>} */ (base) } : {};
        for (const [key, value] of Object.entries(/** @type {Record<string, unknown>} */ (patch))) {
            const next = overlay(merged[key], value);
            if (next === undefined) delete merged[key];
            else merged[key] = next;
        }
        return merged;
    }
    return patch;
}

/**
 * 从命令行参数里取出部署配置：--config <文件>、--config=<文件> 或 -c <文件>；没有时看 SECURENOTE_CONFIG。
 * 返回配置文件的路径（没有时是 null）和剩下的参数
 * @param {string[]} args
 * @param {Record<string, string | undefined>} env
 * @returns {{ path: string | null, rest: string[] }}
 */
export function takeConfigArg(args, env = process.env) {
    /** @type {string[]} */
    const rest = [];
    /** @type {string | null} */
    let path = null;
    for (let i = 0; i < args.length; i++) {
        const arg = args[i] ?? '';
        if (arg === '--config' || arg === '-c') {
            path = args[i + 1] ?? '';
            i++;
        } else if (arg.startsWith('--config=')) {
            path = arg.slice('--config='.length);
        } else {
            rest.push(arg);
        }
    }
    if (path === null) path = env[CONFIG_ENV]?.trim() || null;
    if (path === '') throw new Error('--config needs a file path, e.g. --config deploy/production.jsonc');
    return { path, rest };
}

/**
 * 配置里写着的机密的名字。有的话不能部署：它们会以明文进了仓库，也会被当作普通变量发布出去
 * @param {Record<string, unknown>} config
 * @returns {string[]}
 */
export function secretsIn(config) {
    const vars = isPlainObject(config.vars) ? /** @type {Record<string, unknown>} */ (config.vars) : {};
    return SECRET_NAMES.filter((name) => name in vars);
}

/**
 * 读出这次要用的配置：wrangler.jsonc，叠加上部署配置（给了的话）。
 * @param {string} root 仓库根目录
 * @param {string | null} overridePath 部署配置的路径（相对于仓库根目录，或绝对路径）
 * @returns {Promise<{ base: Record<string, unknown>, config: Record<string, unknown>, overridden: string[] }>}
 *   base 是 wrangler.jsonc 本身，config 是叠加之后的，overridden 是部署配置里写了的顶层的键
 */
export async function loadDeployConfig(root, overridePath) {
    const { experimental_readRawConfig: read } = await import('wrangler');
    const base = /** @type {Record<string, unknown>} */ (read({ config: resolve(root, 'wrangler.jsonc') }).rawConfig);
    if (!overridePath) return { base, config: base, overridden: [] };
    const patch = read({ config: resolve(root, overridePath) }).rawConfig;
    if (!isPlainObject(patch)) throw new Error(`${overridePath} must contain a JSON object`);
    const secrets = secretsIn(/** @type {Record<string, unknown>} */ (patch));
    if (secrets.length > 0) {
        throw new Error(
            `${overridePath} sets ${secrets.join(', ')} under vars. Secrets must not be in a config file (it is committed ` +
                'to the repository and deployed as plain text). Remove them and add them with `yarn wrangler secret put <NAME>` ' +
                'or in the dashboard.',
        );
    }
    return {
        base,
        config: /** @type {Record<string, unknown>} */ (overlay(base, patch)),
        overridden: Object.keys(/** @type {Record<string, unknown>} */ (patch)),
    };
}
