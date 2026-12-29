// library 那条链（e2e/chains.mjs）：文件夹、笔记、编辑器、离线和草稿、设置、附件、备份。
// 用一个全新的实例（由 e2e/run.mjs 启动），开始前在界面上认领好；和另外几条链同时跑，链内按顺序走。
import { finishFlow, startFlow } from './flow';
import { registerLibraryTests } from './library.steps';
import { registerOutlineTests } from './outline.steps';

const flow = startFlow({ claim: true });

// 目录、专注编辑、全屏阅读（D49）：自己建笔记、跑完删掉，不影响后面的用例；放在最前面，单跑它（--until）时快
registerOutlineTests(flow);
registerLibraryTests(flow);

finishFlow(flow);
