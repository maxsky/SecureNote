// 编辑页的入口。编辑器在模块加载时读一次 <html lang>（packages/editor/src/core/strings.ts），
// 所以先按地址里的参数设好语言和主题，再动态加载编辑器。这个文件不能静态引入编辑器包里的任何东西。
import './page.css';

import { installBridge, post } from './bridge';

const params = new URLSearchParams(location.search);
document.documentElement.lang = params.get('lang') === 'en' ? 'en' : 'zh-CN';
document.documentElement.dataset.theme = params.get('theme') === 'dark' ? 'dark' : 'light';
installBridge();

const entryMs = performance.now();
import('./host')
    .then(({ start }) => start({ entryMs }))
    .catch((error: unknown) => post('fatal', { message: String((error as Error)?.message ?? error) }));
