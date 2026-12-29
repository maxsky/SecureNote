// 构建时收集的第三方许可声明（packages/shared/build/licenses/plugin.ts 的 module()）：一个按需加载的代码块。
// 默认导出是全文相同的几个包合成的一项项（和 Web 的设置 · 关于 · 开源许可一样），packages 是每个包的名字、版本、许可证。
// 开发服务器里都是空列表
declare module 'virtual:sn-third-party-licenses' {
    const entries: { packages: string[]; text: string }[];
    export const packages: { name: string; version: string; license: string }[];
    export default entries;
}
