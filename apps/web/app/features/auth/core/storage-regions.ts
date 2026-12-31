// 认领页上的「存储区域」：数据库和附件各在哪里。区域建好以后改不了，认领之前要让人看到。
import type { Meta } from '@securenote/api-contract';
import { helpArticle } from '../../shell/core/about';
import { AUTH_TEXT } from './texts';

export interface StorageRegionsView {
    database: string;
    attachments: string;
    /** 帮助里「已经在用了，想换区域」一节 */
    helpUrl: string;
}

/** 区域代码的名字，不认识的原样显示 */
function regionName(code: string): string {
    const names: Readonly<Record<string, string>> = AUTH_TEXT.regions.names;
    return Object.hasOwn(names, code) ? names[code]! : code;
}

/** 要显示的内容。两个区域都取不到时（本地开发、旧的服务端）是 null，页面上不显示这一块 */
export function describeStorageRegions(meta: Meta | null): StorageRegionsView | null {
    const regions = meta?.storage_regions;
    if (!meta || !regions || (regions.database === null && regions.attachments === null)) return null;
    const text = AUTH_TEXT.regions;
    const nameOf = (code: string | null) => (code === null ? text.unknown : regionName(code));
    return {
        database: nameOf(regions.database),
        attachments: meta.capabilities.includes('attachments') ? nameOf(regions.attachments) : text.disabled,
        helpUrl: helpArticle('deploy', text.helpAnchor),
    };
}
