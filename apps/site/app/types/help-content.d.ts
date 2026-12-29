// modules/help-content.ts 提供的模块
declare module 'virtual:help-index' {
    interface HelpEntry {
        title: string;
        description: string;
        /** 二级标题，目录里列在当前文章下面 */
        sections: { anchor: string; title: string }[];
    }
    const index: Record<import('../utils/locale').Locale, Record<string, HelpEntry>>;
    export default index;
}
