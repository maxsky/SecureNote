// 数据库、存储桶所在的区域怎么显示：Cloudflare 的区域代码换成名字。
import { SHELL_TEXT } from './texts';

/** 区域代码的名字，不认识的原样显示 */
export function regionName(code: string): string {
    const names: Readonly<Record<string, string>> = SHELL_TEXT.regions;
    return Object.hasOwn(names, code) ? names[code]! : code;
}
