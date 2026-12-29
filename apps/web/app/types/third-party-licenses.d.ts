// 构建时收集的第三方许可声明（packages/shared/build/licenses/plugin.ts 的 module()）：一个按需加载的代码块，
// 格式和编辑页离线包的 licenses.json 一样。开发服务器里是空列表
declare module 'virtual:sn-third-party-licenses' {
    const entries: { packages: string[]; text: string; group: string }[];
    export default entries;
}
