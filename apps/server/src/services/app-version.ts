// 发布标签的认法和先后（检查更新用）。只认正式版、rc 和 beta。
export const RELEASE_TAG = /^v\d+\.\d+\.\d+(-(beta|rc)\.\d+)?$/;

export const UPDATE_CHANNELS = ['stable', 'beta'] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];

/** 同一个版本号里的先后：beta < rc < 正式版 */
const STAGE = { beta: 0n, rc: 1n } as const;
const FINAL_STAGE = 2n;

/** 比较时逐位看的数字。用 BigInt：标签里的数字没有位数上限 */
function rank(tag: string): bigint[] {
    const [core = '', suffix] = tag.slice(1).split('-');
    const numbers = core.split('.').map(BigInt);
    if (suffix === undefined) return [...numbers, FINAL_STAGE, 0n];
    const [stage, number = '0'] = suffix.split('.');
    return [...numbers, STAGE[stage as keyof typeof STAGE], BigInt(number)];
}

/** 语义化版本的先后，小的在前。两个标签都要是 RELEASE_TAG 认得的 */
export function compareTags(a: string, b: string): number {
    const right = rank(b);
    for (const [i, left] of rank(a).entries()) {
        if (left !== right[i]) return left < right[i]! ? -1 : 1;
    }
    return 0;
}

/** 这个渠道里可以考虑的标签，从高到低 */
export function candidateTags(tags: readonly string[], channel: UpdateChannel): string[] {
    return [...new Set(tags)]
        .filter((tag) => RELEASE_TAG.test(tag) && (channel === 'beta' || !tag.includes('-')))
        .sort((a, b) => compareTags(b, a));
}
