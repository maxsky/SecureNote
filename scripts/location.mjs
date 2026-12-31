// D1 数据库和 R2 存储桶建在哪个区域，以及存储桶叫什么（docs/16-deployment.md 第 2.4 节）。
//
// wrangler.jsonc 里没有写位置的字段：wrangler 部署时自动创建的数据库和存储桶，落在发起创建的地方附近，
// 在 Workers Builds 里就是构建机所在的地方。要指定区域，由部署脚本（scripts/deploy.mjs）在部署之前
// 用 `wrangler d1 create --location`、`wrangler r2 bucket create --location` 先建好。
//
// 两者的规矩不一样：
// - D1：区域可选，不指定时自动。建错了可以删掉、用同一个名字在别的区域重建。
// - R2：部署脚本替你带 R2 时必须指定区域，桶名带上区域（securenote-files-apac）。同名的桶删掉再建，
//   R2 用的仍是这个名字第一次建桶时的区域，所以建错了只能换名字；名字带上区域，一眼就知道它在哪里。

const D1_FLAG = '--d1-location';
const R2_FLAG = '--r2-location';
export const D1_LOCATION_ENV = 'SECURENOTE_D1_LOCATION';
export const R2_LOCATION_ENV = 'SECURENOTE_R2_LOCATION';
/** 早先的写法，一个参数同时管 D1 和 R2。现在拆成两个，用到它就报错，免得被悄悄忽略 */
const OLD_FLAG = '--location';
const OLD_ENV = 'SECURENOTE_LOCATION';

/** 存储桶名的前缀，后面接区域 */
export const BUCKET_PREFIX = 'securenote-files';

/** Cloudflare 的位置提示（D1 和 R2 一样） */
export const LOCATIONS = {
    weur: 'Western Europe',
    eeur: 'Eastern Europe',
    apac: 'Asia Pacific',
    oc: 'Oceania',
    wnam: 'Western North America',
    enam: 'Eastern North America',
};

function validLocation(value, from) {
    const location = value.trim().toLowerCase();
    if (!Object.hasOwn(LOCATIONS, location)) {
        throw new Error(
            `Unrecognized location in ${from}: ${value}. Use one of: ${Object.keys(LOCATIONS).join(', ')}.`,
        );
    }
    return location;
}

/**
 * 从命令行参数里取出 --d1-location、--r2-location（`--r2-location apac` 或 `--r2-location=apac`），
 * 没有时看环境变量 SECURENOTE_D1_LOCATION、SECURENOTE_R2_LOCATION。返回两个区域（没有指定的是 null）和剩下的参数。
 * @param {string[]} args
 * @param {Record<string, string | undefined>} env
 * @returns {{ d1: string | null, r2: string | null, rest: string[] }}
 */
export function takeLocationArgs(args, env = process.env) {
    const rest = [];
    const fromFlags = { [D1_FLAG]: null, [R2_FLAG]: null };
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        const [name, inline] = arg.startsWith('--') && arg.includes('=') ? arg.split(/=(.*)/s) : [arg, undefined];
        if (name === OLD_FLAG) {
            throw new Error(`${OLD_FLAG} has been split into ${D1_FLAG} (optional) and ${R2_FLAG}.`);
        }
        if (!(name in fromFlags)) {
            rest.push(arg);
            continue;
        }
        const value = inline ?? args[i + 1];
        if (value === undefined || value === '' || value.startsWith('-')) {
            throw new Error(`${name} needs a value, e.g. ${name} apac`);
        }
        fromFlags[name] = validLocation(value, name);
        if (inline === undefined) i++;
    }
    if ((env[OLD_ENV] ?? '').trim()) {
        throw new Error(
            `${OLD_ENV} has been split into ${D1_LOCATION_ENV} (optional) and ${R2_LOCATION_ENV}. Rename the variable.`,
        );
    }
    const fromEnv = (key) => {
        const value = (env[key] ?? '').trim();
        return value ? validLocation(value, key) : null;
    };
    return {
        d1: fromFlags[D1_FLAG] ?? fromEnv(D1_LOCATION_ENV),
        r2: fromFlags[R2_FLAG] ?? fromEnv(R2_LOCATION_ENV),
        rest,
    };
}

/** 某个区域的存储桶名，例如 securenote-files-apac */
export const bucketNameFor = (location) => `${BUCKET_PREFIX}-${location}`;

/**
 * 部署脚本替你带 R2 时用哪个存储桶（配置里自己写了 r2_buckets 的不走这里）：securenote-files-<区域>。
 * 线上的版本绑着别的桶时，switchFrom 是那个桶：换过去之后，旧桶里的附件和备份在实例里就看不到了，调用的一方要警告
 * @param {{ r2Location: string, liveBucket: string | null }} input
 */
export function chooseBucket({ r2Location, liveBucket }) {
    const bucket = bucketNameFor(r2Location);
    return { bucket, switchFrom: liveBucket && liveBucket !== bucket ? liveBucket : null };
}

/** 配置里数据库的那个绑定（DB） */
export const databaseBinding = (config) => config.d1_databases?.find((entry) => entry.binding === 'DB');

/** 配置里存储桶的那个绑定（FILES），没有 R2 时是 undefined */
export const bucketBinding = (config) => config.r2_buckets?.find((entry) => entry.binding === 'FILES');

/**
 * 把数据库的 id 写进 DB 绑定。不改动传入的对象。
 * 不写 id 时，wrangler 会先去沿用线上版本绑着的那个数据库，那个数据库已经删掉时部署会出错（错误码 7404）
 */
export function withDatabaseId(config, id) {
    return {
        ...config,
        d1_databases: config.d1_databases.map((entry) =>
            entry.binding === 'DB' ? { ...entry, database_id: id } : entry,
        ),
    };
}

/**
 * 交给 wrangler deploy 的参数：把存储桶所在的区域注入 Worker 的代码（apps/server/src/bucket-region.ts 的
 * __BUCKET_REGION__），认领页上显示。Worker 自己问不到存储桶在哪里。命令经过 shell，值不像区域代码的不带
 * @param {string | null} region
 */
export const bucketRegionArgs = (region) =>
    typeof region === 'string' && /^[A-Z]{2,10}$/.test(region) ? [`--define __BUCKET_REGION__:'"${region}"'`] : [];

/** `wrangler d1 info --json` 的输出里数据库所在的区域（大写，例如 APAC），取不到时是 null */
export function regionOf(info) {
    const region = info?.running_in_region ?? info?.created_in_region ?? info?.primary_location_hint;
    return typeof region === 'string' && region ? region.toUpperCase() : null;
}
