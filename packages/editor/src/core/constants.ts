// 版本号与大小上限。服务端有同名的常量（apps/server/src/version.ts），两边要一起改。

/**
 * 本编辑器认识的最高 schema 版本（规范第 3 节）。
 * 新增节点或属性时加 1；已有节点的含义和属性不改，只做加法。
 */
export const EDITOR_SCHEMA_VERSION = 3;

/** 正文大小上限，单位是 UTF-8 字节（规范第 8 节） */
export const SIZE_LIMITS = {
    /** 富文本笔记的文档 JSON：512 KiB */
    richJson: 512 * 1024,
    /** 富文本笔记派生的 Markdown：256 KiB */
    richMarkdown: 256 * 1024,
    /** Markdown 笔记的源码：768 KiB */
    markdownSource: 768 * 1024,
} as const;

/** 达到上限的这个比例时提示 */
export const SIZE_WARNING_RATIO = 0.8;

/** 摘要的最大长度（字符数），与数据库里 excerpt 列的约定一致 */
export const EXCERPT_MAX_LENGTH = 200;
