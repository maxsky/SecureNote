// vault 那条链（e2e/chains.mjs）：私密笔记本的创建、读写、上锁和解锁、设置（vault.steps.ts），
// 然后接着用这个私密笔记本：私密附件、区间移动、Passkey 解锁、导出导入、恢复演练、删除和重建（vault-more.steps.ts）。
// 用一个全新的实例（由 e2e/run.mjs 启动），开始前在界面上认领好；和另外几条链同时跑，链内按顺序走。
import { finishFlow, startFlow } from './flow';
import { registerVaultMoreTests } from './vault-more.steps';
import { registerVaultTests } from './vault.steps';

const flow = startFlow({ claim: true });

registerVaultTests(flow);

registerVaultMoreTests(flow);

finishFlow(flow);
