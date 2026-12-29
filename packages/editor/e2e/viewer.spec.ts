// 只读渲染器、外部媒体的加载策略、恶意内容。页面带着与线上相同的内容安全策略。
import {
    FLOWCHART,
    SEQUENCE,
    d,
    expect,
    expectClean,
    openDemo,
    previewReady,
    records,
    setMarkdown,
    setRich,
    setSetting,
    setViewerDoc,
    test,
} from './support';

const IMAGE_A = 'https://img.example.com/photos/a.png';
const IMAGE_B = 'https://img.example.com/photos/b.png';
const VIDEO = 'https://cdn.example.com/clips/demo.mp4';

/** 一篇带各种外部媒体的文档 */
const mediaDoc = d.doc(
    d.p(d.text('外部媒体')),
    d.image(IMAGE_A, '图甲'),
    d.image(IMAGE_B, '图乙'),
    { type: 'video', attrs: { src: VIDEO, title: '演示视频' } },
    // http:// 的地址：显示为链接，不交给浏览器加载
    d.image('http://insecure.example.com/c.png', '不安全的图'),
    d.image('https://broken.example.com/missing.png', '坏图'),
);

test.describe('只读渲染器', () => {
    test.beforeEach(async ({ page, traffic }) => {
        void traffic;
        await openDemo(page, 'viewer');
    });

    test('显示公式、流程图、时序图、代码高亮；不认识的节点显示占位', async ({ page, traffic }) => {
        await setViewerDoc(
            page,
            d.doc(
                { type: 'heading', attrs: { level: 2 }, content: [d.text('只读')] },
                d.p(d.text('行内公式 '), d.inlineMath('E = mc^2')),
                d.blockMath('\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}'),
                d.code('mermaid', FLOWCHART),
                d.code('mermaid', SEQUENCE),
                d.code('ts', 'const a: number = 1;'),
                { type: 'callout', content: [d.p(d.text('新版本的节点'))] },
                d.p(d.text('写错的公式 '), d.inlineMath('\\frac{'), d.text(' 后面的文字')),
                d.code('mermaid', 'notADiagram\n  A --> B'),
                d.p(d.text('最后一段')),
            ),
        );
        const content = page.locator('.sn-content');
        await expect(content.locator('.sn-math:not(.sn-render-error) .katex')).toHaveCount(2);
        await expect(content.locator('.sn-diagram-view.sn-diagram-ready svg')).toHaveCount(2);
        await expect(content.locator('pre .hljs-keyword')).toHaveText('const');
        await expect(content.locator('.sn-unknown')).toHaveText('[此内容需要更新版本才能显示：callout]');
        await expect(content.locator('.sn-math.sn-render-error')).toHaveCount(1);
        await expect(content.locator('.sn-diagram-error:not(:empty)')).toHaveCount(1);
        await expect(content).toContainText('后面的文字');
        await expect(content).toContainText('最后一段');
        // 公式的字体从本站加载
        const fonts = traffic.local.filter((url) => /\.woff2$/.test(url));
        expect(fonts.length).toBeGreaterThan(0);
        expect(fonts.every((url) => /\/assets\/KaTeX_[\w-]+\.woff2$/.test(url))).toBe(true);
        await expectClean(page, traffic);
    });

    test('图表的文字里写公式：图照样画出来，不报错；公式本身不显示（Mermaid 把它放在 foreignObject 里，按安全规则去掉）', async ({
        page,
        traffic,
    }) => {
        // Mermaid 遇到 $$…$$ 会动态加载 KaTeX（根目录的依赖覆盖让它和编辑器用同一份 0.19）
        await setViewerDoc(page, d.doc(d.code('mermaid', 'sequenceDiagram\n  A->>B: $$x^2$$\n  B->>A: 普通文字')));
        const diagram = page.locator('.sn-content .sn-diagram-view.sn-diagram-ready svg');
        await expect(diagram).toHaveCount(1);
        await expect(diagram).toContainText('普通文字');
        await expect(diagram.locator('foreignObject')).toHaveCount(0);
        await expect(page.locator('.sn-content .sn-diagram-error:not(:empty)')).toHaveCount(0);
        await expectClean(page, traffic);
    });

    test('明暗主题：图表跟着重画', async ({ page, traffic }) => {
        await setViewerDoc(page, d.doc(d.code('mermaid', FLOWCHART)));
        const svg = page.locator('.sn-diagram-ready svg');
        await expect(svg).toHaveCount(1);
        const light = await svg
            .locator('.node rect, .node polygon')
            .first()
            .evaluate((el) => getComputedStyle(el).fill);
        await setSetting(page, 'theme', 'dark');
        await expect(page.locator('.sn-root')).toHaveAttribute('data-theme', 'dark');
        await expect
            .poll(() =>
                svg
                    .locator('.node rect, .node polygon')
                    .first()
                    .evaluate((el) => getComputedStyle(el).fill),
            )
            .not.toBe(light);
        // 正文的颜色来自 CSS 变量
        const color = await page.locator('.sn-content').evaluate((el) => getComputedStyle(el).color);
        expect(color).toBe('rgb(230, 237, 243)');
        await expectClean(page, traffic);
    });

    test('图表的规模上限：边数过多或源码过长时不画，显示提示，不影响别的图', async ({ page, traffic }) => {
        const manyEdges = `flowchart TD\n${Array.from({ length: 600 }, (_, i) => `  A${i}-->B${i}`).join('\n')}`;
        const tooLong = `flowchart TD\n${Array.from({ length: 3000 }, (_, i) => `  N${i}[节点${i}] --> N${i + 1}`).join('\n')}`;
        expect(manyEdges.length).toBeLessThan(20_000);
        expect(tooLong.length).toBeGreaterThan(20_000);
        await setViewerDoc(
            page,
            d.doc(d.code('mermaid', manyEdges), d.code('mermaid', tooLong), d.code('mermaid', FLOWCHART)),
        );
        const views = page.locator('.sn-diagram-view');
        await expect(views.nth(2)).toHaveClass(/sn-diagram-ready/);
        await expect(views.nth(0).locator('.sn-diagram-error')).toContainText(/edge/i);
        await expect(views.nth(0)).not.toHaveClass(/sn-diagram-ready/);
        await expect(views.nth(1).locator('.sn-diagram-error')).toHaveText('图表源码过长');
        await expect(page.locator('.sn-diagram-ready svg')).toHaveCount(1);
        await expectClean(page, traffic);
    });

    test('打开纯文字文档时不加载 KaTeX、Mermaid 和代码高亮', async ({ page, traffic }) => {
        await setViewerDoc(
            page,
            d.doc(
                { type: 'heading', attrs: { level: 1 }, content: [d.text('纯文字')] },
                d.p(d.text('一段正文，'), d.text('粗体', 'bold'), d.text('。')),
                // 没有语言标记的代码块不需要高亮
                d.code(null, 'plain text'),
            ),
        );
        await expect(page.locator('.sn-content h1')).toHaveText('纯文字');
        await page.waitForTimeout(500);
        const scripts = () => traffic.local.filter((url) => /\.(js|css|woff2)$/.test(url));
        expect(scripts().filter((url) => /katex|mermaid|highlight/i.test(url))).toEqual([]);
        const before = scripts().length;

        // 出现公式：只多出 KaTeX（脚本、样式、用到的字体），没有 Mermaid
        await setViewerDoc(page, d.doc(d.p(d.inlineMath('x^2'))));
        await expect(page.locator('.sn-math .katex')).toHaveCount(1);
        const added = scripts().slice(before);
        expect(added.some((url) => /katex-[\w-]+\.js$/.test(url))).toBe(true);
        expect(added.some((url) => /katex-[\w-]+\.css$/.test(url))).toBe(true);
        expect(added.filter((url) => /mermaid/i.test(url))).toEqual([]);
        await expectClean(page, traffic);
    });
});

for (const name of ['viewer', 'rich', 'markdown'] as const) {
    test.describe(`外部媒体（${name}）`, () => {
        /** 把同一篇内容放进这个入口 */
        const load = async (page: import('@playwright/test').Page, policy = 'click') => {
            await openDemo(page, name);
            await setSetting(page, 'externalMedia', policy);
            if (name === 'viewer') await setViewerDoc(page, mediaDoc);
            else if (name === 'rich') await setRich(page, mediaDoc);
            else {
                await setMarkdown(
                    page,
                    [
                        '外部媒体',
                        `![图甲](${IMAGE_A})`,
                        `![图乙](${IMAGE_B})`,
                        `![演示视频](${VIDEO})`,
                        '![不安全的图](http://insecure.example.com/c.png)',
                        '![坏图](https://broken.example.com/missing.png)',
                    ].join('\n\n'),
                );
                await setSetting(page, 'view', 'preview');
                await previewReady(page);
            }
        };
        const scope = name === 'markdown' ? '.sn-md-preview' : '.sn-root';

        test('点击后加载：点击前没有任何外部请求，点击后只有那一个', async ({ page, traffic }) => {
            await load(page);
            const root = page.locator(scope);
            const placeholders = root.locator('button.sn-media-load');
            await expect(placeholders).toHaveCount(4);
            // 占位框上写着来源的域名
            await expect(placeholders.nth(0)).toContainText('img.example.com');
            await expect(placeholders.nth(2)).toContainText('cdn.example.com');
            await expect(placeholders.nth(2)).toContainText('外部视频');
            expect((await records(page)).media).toEqual({ total: 4, pending: 4 });
            // http:// 的媒体显示为指向原地址的链接
            await expect(root.locator('a[href="http://insecure.example.com/c.png"]')).toHaveText('不安全的图');
            await expect(root.locator('img, video, audio')).toHaveCount(0);
            await page.waitForTimeout(300);
            expect(traffic.external).toEqual([]);

            await placeholders.nth(0).click();
            const image = root.locator('.sn-media img');
            await expect(image).toHaveCount(1);
            await expect(image).toHaveAttribute('src', IMAGE_A);
            await expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
            await expect.poll(() => traffic.external).toEqual([`image ${IMAGE_A}`]);
            expect((await records(page)).media).toEqual({ total: 4, pending: 3 });
            await page.waitForTimeout(300);
            await expectClean(page, traffic, [`image ${IMAGE_A}`]);
        });

        test('「全部加载」一次加载全部；加载失败时显示提示和原地址', async ({ page, traffic }) => {
            await load(page);
            const root = page.locator(scope);
            await expect(root.locator('button.sn-media-load')).toHaveCount(4);
            // 宿主的「全部加载」按钮调用 loadExternalMedia()
            await page.getByRole('button', { name: '全部加载' }).click();
            await expect(root.locator('button.sn-media-load')).toHaveCount(0);
            await expect(root.locator('.sn-media img')).toHaveCount(2);
            expect((await records(page)).media).toEqual({ total: 4, pending: 0 });
            // 坏图：显示「图片无法加载」和原地址，其它内容不受影响
            const failedImage = root.locator('.sn-media-image .sn-media-failed');
            await expect(failedImage).toContainText('图片无法加载');
            await expect(failedImage.locator('a')).toHaveAttribute('href', 'https://broken.example.com/missing.png');
            // 视频的请求在测试里被拦下了（不向第三方发请求），所以它也走到「无法加载」
            const failedVideo = root.locator('.sn-media-video .sn-media-failed');
            await expect(failedVideo).toContainText('视频无法加载');
            await expect(failedVideo.locator('a')).toHaveAttribute('href', VIDEO);
            await expect(root).toContainText('外部媒体');
            const requested = [...new Set(traffic.external)].sort();
            expect(requested).toEqual(
                [
                    `image ${IMAGE_A}`,
                    `image ${IMAGE_B}`,
                    'image https://broken.example.com/missing.png',
                    `media ${VIDEO}`,
                ].sort(),
            );
            // http:// 的那张始终没有请求，也没有被浏览器升级成 https 去请求
            expect(traffic.external.some((entry) => entry.includes('insecure.example.com'))).toBe(false);
            expect(traffic.referers).toEqual([]);
            expect((await records(page)).csp).toEqual([]);
        });

        test('始终加载与不加载', async ({ page, traffic }) => {
            await load(page);
            const root = page.locator(scope);
            await expect(root.locator('button.sn-media-load')).toHaveCount(4);
            // 策略可以随时切换（宿主按笔记所在的区域传入对应的设置）
            await setSetting(page, 'externalMedia', 'never');
            await expect(root.locator('.sn-media-placeholder')).toHaveCount(4);
            // 不加载时占位框不是按钮，点了也不会加载
            await expect(root.locator('button.sn-media-load')).toHaveCount(0);
            await expect(root.locator('.sn-media-placeholder').first()).toContainText('img.example.com');
            await root.locator('.sn-media-placeholder').first().click();
            await page.waitForTimeout(300);
            expect(traffic.external).toEqual([]);

            await setSetting(page, 'externalMedia', 'always');
            await expect(root.locator('.sn-media img')).toHaveCount(2);
            await expect.poll(() => new Set(traffic.external).size).toBe(4);
            expect(traffic.external.some((entry) => entry.includes('insecure.example.com'))).toBe(false);
            expect(traffic.referers).toEqual([]);
            expect((await records(page)).csp).toEqual([]);
        });

        test('安全加载：图片经宿主代取，不直接向图床请求；取不到的点「直接加载」才直连；视频点了才加载', async ({
            page,
            traffic,
        }) => {
            const BROKEN = 'https://broken.example.com/missing.png';
            await load(page, 'proxy');
            const root = page.locator(scope);
            await expect(root.locator('.sn-media img')).toHaveCount(2);
            const failed = root.locator('.sn-media-image .sn-media-failed');
            await expect(failed).toContainText('图片无法加载');
            await expect(failed.locator('a')).toHaveAttribute('href', BROKEN);
            // 复制到别的笔记里粘贴时认 data-src，不会把代取地址存进笔记
            await expect(root.locator('.sn-media img').first()).toHaveAttribute('data-src', IMAGE_A);
            // 还要点的只有视频
            await expect(root.locator('button.sn-media-load')).toHaveCount(1);
            expect((await records(page)).media).toEqual({ total: 4, pending: 1 });
            expect([...new Set(traffic.proxied)].sort()).toEqual([BROKEN, IMAGE_A, IMAGE_B].sort());
            expect(traffic.external).toEqual([]);

            // 设置变了会重画：取不到的那张不再请求
            const before = traffic.proxied.filter((url) => url === BROKEN).length;
            await setSetting(page, 'attachments', true);
            await expect(failed).toContainText('图片无法加载');
            await page.waitForTimeout(300);
            expect(traffic.proxied.filter((url) => url === BROKEN)).toHaveLength(before);

            await failed.getByRole('button', { name: '直接加载' }).click();
            await expect.poll(() => traffic.external).toEqual([`image ${BROKEN}`]);
            // 直连也不行：和平时一样，没有「直接加载」了
            await expect(failed).toContainText('图片无法加载');
            await expect(failed.locator('button')).toHaveCount(0);

            // 「全部加载」只加载视频，图片还是代取的那份
            await page.getByRole('button', { name: '全部加载' }).click();
            await expect.poll(() => traffic.external.some((entry) => entry === `media ${VIDEO}`)).toBe(true);
            expect((await records(page)).media).toEqual({ total: 4, pending: 0 });
            expect(traffic.external.filter((entry) => entry.includes('img.example.com'))).toEqual([]);

            // 换成点击后加载：刚才的「全部加载」只同意了视频，图片要重新点
            await setSetting(page, 'externalMedia', 'click');
            await expect(root.locator('button.sn-media-load')).toHaveCount(4);
            await page.waitForTimeout(300);
            expect(traffic.external.filter((entry) => entry.includes('img.example.com'))).toEqual([]);
            expect(traffic.referers).toEqual([]);
            expect((await records(page)).csp).toEqual([]);
        });
    });
}

test.describe('恶意内容不产生请求、不执行脚本', () => {
    const tracker = (name: string) => `https://tracker.example.com/${name}.png`;
    /** 图表源码：标签里的 HTML、试图改配置的初始化指令和 front matter、点击回调 */
    const diagrams = [
        `flowchart TD\n  A["<img src='${tracker('label')}'> 图"] --> B["<a href='https://evil.example.com/phish'>链接</a>"]\n  B --> C["<img src=x onerror=alert(1)>"]\n  C --> D["<script>alert(2)</script>"]`,
        `%%{init: {"htmlLabels": true, "securityLevel": "loose", "flowchart": {"htmlLabels": true}}}%%\nflowchart TD\n  A["<img src='${tracker('init-directive')}'> 图"]\n  click A call alert("3")`,
        `---\nconfig:\n  htmlLabels: true\n  securityLevel: loose\n  flowchart:\n    htmlLabels: true\n---\nflowchart TD\n  A["<img src='${tracker('front-matter')}'> 图"]`,
        'flowchart TD\n  A[点我] --> B[也点我]\n  click A call alert("4")\n  click B href "javascript:alert(5)" "提示"',
        `sequenceDiagram\n  A->>B: <img src='${tracker('sequence')}' onerror=alert(6)>\n  Note over A,B: <script>alert(7)</script>`,
        `classDiagram\n  class A["<img src='${tracker('class')}' onerror=alert(8)>"]\n  link A "javascript:alert(9)"`,
        'flowchart TD\n  A["`**粗** <img src=x onerror=alert(10)> [x](javascript:alert(11))`"]',
        '%%{init: {"themeCSS": "body{display:none} .demo-bar{display:none}"}}%%\nflowchart TD\n  A[主题注入]',
        // 图片节点、样式里的 url()：画的过程中就会发出请求，所以整张不画
        `flowchart TD\n  A@{ img: "${tracker('img-node')}", label: "x", w: 60, h: 60 }`,
        `flowchart TD\n  A@{ "\\x69mg": "${tracker('img-escaped')}" }`,
        `%%{init: {"themeCSS": ".node rect{fill:url(${tracker('theme-css')})}"}}%%\nflowchart TD\n  A[x]`,
        `---\nconfig:\n  themeCSS: ".node rect{fill:url(${tracker('front-matter-css')})}"\n---\nflowchart TD\n  A[x]`,
        `%%{init: {"themeVariables": {"xyChart": {"backgroundColor": "url(${tracker('theme-var')})"}}}}%%\nxychart-beta\n  x-axis [a]\n  bar [1]`,
        `stateDiagram-v2\n  classDef q fill:\\75 rl("${tracker('css-escaped')}")\n  [*] --> S1:::q`,
        `classDiagram\n  class A\n  style A fill:url(${tracker('class-style')})`,
        `sequenceDiagram\n  rect url(${tracker('sequence-rect')})\n  A->>B: x\n  end`,
        `sequenceDiagram\n  participant A\n  properties A: {"icon": "${tracker('sequence-icon')}", "class": "x"}\n  A->>A: x`,
        // 同样的内容换写法：YAML 的八位转义、没闭合的指令、JSON 的换行、CSS 注释、HTML 注释和实体
        `flowchart TD\n  A@{ "\\U00000069mg": "${tracker('img-long-escape')}" }`,
        `flowchart TD\n  A@{ i%%{a b mg: "${tracker('img-open-directive')}" }`,
        `stateDiagram-v2\n  classDef q fill:u%%{a b rl(${tracker('css-open-directive')})\n  [*] --> S1:::q`,
        `%%{init: {"themeCSS": ".node rect{fill:\\\\75\\nrl(${tracker('css-json-newline')})}"}}%%\nflowchart TD\n  A[x]`,
        `%%{init: {"fontFamily": "x;background:u/**/rl(${tracker('css-comment')})"}}%%\nflowchart TD\n  A[x]`,
        `sequenceDiagram\n  participant A\n  properties A: {"ic<!-- > -->on": "${tracker('icon-comment')}"}\n  A->>A: x`,
        `classDiagram\n  class A["$$x$$ <b style='background:url&lpar;${tracker('css-entity')})'>q</b>"]`,
        // 带公式的文字、架构图的图标文字按 HTML 画：图照常画，里面会加载的元素去掉
        `sequenceDiagram\n  participant A as $$x$$ <img src="${tracker('math-participant')}">\n  A->>A: $$x$$ <img src="${tracker('math-message')}">\n  Note over A: $$x$$ <video poster="${tracker('math-poster')}" src="${tracker('math-video')}"></video>`,
        `sequenceDiagram\n  A->>B: $$x$$ <svg><image href="${tracker('math-svg')}"/></svg>`,
        `classDiagram\n  class A["$$x$$ <img src='${tracker('math-class')}'>"]`,
        `architecture-beta\n  service a "<img src='${tracker('architecture')}'>" [A]\n  service b(cloud)[B]\n  a:R -- L:b`,
    ];
    const formulas = [
        '\\href{javascript:alert(20)}{x}',
        '\\url{javascript:alert(21)}',
        `\\includegraphics[height=1em]{${tracker('katex')}}`,
        '\\htmlStyle{position:fixed;inset:0;background:red}{x}',
        '\\htmlClass{demo-bar}{x}',
        '\\text{<script>alert(22)</script><img src=x onerror=alert(23)>}',
        // 无限递归和指数展开：应当很快报错，而不是卡死页面
        '\\def\\x{\\x}\\x',
        '\\def\\a{\\a\\a}\\a',
    ];
    const hostile = d.doc(
        d.p(d.text('恶意内容')),
        ...diagrams.map((source) => d.code('mermaid', source)),
        ...formulas.map((latex) => d.p(d.inlineMath(latex))),
        d.p(d.text('哨兵：这一段应当始终可见')),
    );

    const settle = async (page: import('@playwright/test').Page, scope: string) => {
        const root = page.locator(scope);
        // 每张图要么画出来了，要么报了错
        await expect
            .poll(() => root.locator('.sn-diagram-view.sn-diagram-ready, .sn-diagram-view.sn-render-error').count())
            .toBe(diagrams.length);
        await expect
            .poll(() => root.locator('.sn-math .katex, .sn-math.sn-render-error').count())
            .toBe(formulas.length);
        // 把图里的元素挨个点一遍：点击回调不应该被触发
        for (const node of await root.locator('.sn-diagram-svg .node, .sn-diagram-svg a, .sn-diagram-svg text').all()) {
            await node.click({ force: true, timeout: 2000 }).catch(() => {});
        }
        await page.waitForTimeout(300);
        // 画出来的图里没有图片、外链、脚本、事件属性
        const audit = await root.evaluate((host) => {
            const all = [...host.querySelectorAll('.sn-diagram-view *, .sn-math *')];
            return {
                elements: all
                    .filter((el) => /^(img|image|script|iframe|object|embed|foreignobject)$/i.test(el.tagName))
                    .map((el) => el.tagName.toLowerCase()),
                links: all
                    .filter((el) => el.tagName.toLowerCase() === 'a')
                    .map((el) => el.getAttribute('href') ?? el.getAttribute('xlink:href'))
                    .filter(Boolean),
                handlers: all.flatMap((el) =>
                    [...el.attributes].filter((attr) => /^on/i.test(attr.name)).map((attr) => attr.name),
                ),
                fixed: all.filter((el) => /position\s*:\s*fixed/i.test(el.getAttribute('style') ?? '')).length,
                stolenClass: all.filter((el) => el.classList.contains('demo-bar')).length,
            };
        });
        expect(audit).toEqual({ elements: [], links: [], handlers: [], fixed: 0, stolenClass: 0 });
        await expect(root).toContainText('哨兵：这一段应当始终可见');
        await expect(page.locator('.demo-bar')).toBeVisible();
    };

    test('正常的图表照常画', async ({ page, traffic }) => {
        const normal = [
            'flowchart TD\n  A@{ shape: rect, label: "上传" } --> B["保存 img 到磁盘"]\n  B --> C["见 https://example.com/x.png"]',
            'sequenceDiagram\n  A->>B: getUrl(id: string)\n  B->>A: url(path)\n  A->>B: order details: icon properties',
            'sequenceDiagram\n  participant A\n  properties A: {"class": "internal"}\n  A->>B: $$\\sqrt{2}$$',
            'classDiagram\n  class A {\n    +String url\n    +url(path: String) String\n  }',
            'architecture-beta\n  group g(cloud)[API]\n  service img(disk)[Image] in g',
        ];
        await openDemo(page, 'viewer');
        await setViewerDoc(page, d.doc(...normal.map((source) => d.code('mermaid', source))));
        await expect(page.locator('.sn-diagram-view.sn-diagram-ready')).toHaveCount(normal.length);
        await expect(page.locator('.sn-diagram-view.sn-render-error')).toHaveCount(0);
        await expectClean(page, traffic);
    });

    test('只读渲染器', async ({ page, traffic }) => {
        await openDemo(page, 'viewer');
        await setViewerDoc(page, hostile);
        await settle(page, '.sn-root');
        await expectClean(page, traffic);
    });

    test('富文本编辑器', async ({ page, traffic }) => {
        await openDemo(page, 'rich');
        await setRich(page, hostile);
        await settle(page, '.sn-root');
        await expectClean(page, traffic);
    });

    test('Markdown 预览', async ({ page, traffic }) => {
        await openDemo(page, 'markdown');
        await setMarkdown(
            page,
            [
                '恶意内容',
                ...diagrams.map((source) => `\`\`\`mermaid\n${source}\n\`\`\``),
                ...formulas.map((latex) => `$$\n${latex}\n$$`),
                `<img src="${tracker('raw-html')}" onerror="alert(30)">`,
                '<script>alert(31)</script>',
                `<iframe src="https://evil.example.com/frame"></iframe>`,
                '[x](javascript:alert(32)) ![y](javascript:alert(33))',
                '哨兵：这一段应当始终可见',
            ].join('\n\n'),
        );
        await setSetting(page, 'view', 'preview');
        await previewReady(page);
        await settle(page, '.sn-md-preview');
        await expect(page.locator('.sn-md-preview img, .sn-md-preview iframe, .sn-md-preview script')).toHaveCount(0);
        await expectClean(page, traffic);
    });
});
