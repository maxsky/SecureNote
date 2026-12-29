// 官网截图用的示例数据，中英文各一套（scripts/web-shots.mjs 写进实例）。
// 和 App 的截图（apps/mobile/integration_test/site_screens_test.dart）是同一套：同样的文件夹、同样几篇笔记，
// 看起来像真的在用，但不带真实的人名、邮箱、地址。

/** @param {string} value */
const text = (value) => ({ type: 'text', text: value });
/** @param {string} value @param {string[]} marks */
const marked = (value, ...marks) => ({ type: 'text', text: value, marks: marks.map((type) => ({ type })) });
/** @param {...object} content */
const paragraph = (...content) => ({ type: 'paragraph', content });
/** @param {string} value @param {number} [level] */
const heading = (value, level = 2) => ({ type: 'heading', attrs: { level }, content: [text(value)] });
/** @param {[string, boolean][]} items */
const tasks = (items) => ({
    type: 'taskList',
    content: items.map(([value, checked]) => ({
        type: 'taskItem',
        attrs: { checked },
        content: [paragraph(text(value))],
    })),
});
/** @param {string[]} items */
const bullets = (items) => ({
    type: 'bulletList',
    content: items.map((value) => ({ type: 'listItem', content: [paragraph(text(value))] })),
});
/** @param {string} value */
const quote = (value) => ({ type: 'blockquote', content: [paragraph(marked(value, 'italic'))] });
/** @param {string} latex */
const math = (latex) => ({ type: 'inlineMath', attrs: { latex } });
/** @param {string} language @param {string} code */
const codeBlock = (language, code) => ({ type: 'codeBlock', attrs: { language }, content: [text(code)] });

/**
 * @typedef {{ key: string; name: string }} Folder
 * @typedef {{
 *     key: string;
 *     title: string;
 *     folder: string | null;
 *     pinned?: boolean;
 *     format: 'rich' | 'markdown';
 *     doc?: object;
 *     markdown: string;
 *     excerpt: string;
 * }} Note
 * @typedef {{ title: string; body: string[] }} VaultNote 正文一行一段，照着打进编辑器：「- 」开头变成列表，空行结束列表
 * @typedef {{
 *     locale: string;
 *     htmlLang: string;
 *     gotIt: string;
 *     folders: Folder[];
 *     notes: Note[];
 *     photo: Note;
 *     vault: { password: string; folder: string; notes: (VaultNote & { inFolder: boolean })[] };
 * }} Sample photo 是带外部图片的那篇，只在 Web 版拍「安全加载」时才建
 */

/** 发布流程（Markdown，带图表）。图表的写法两种语言一样，只换文字；截图里看得到前面三张 */
const releaseMarkdown = (/** @type {Record<string, string>} */ t) => `${t.lead}

## ${t.flow}

\`\`\`mermaid
flowchart LR
    A[${t.freeze}] --> B[${t.candidate}]
    B --> C{${t.approved}}
    C -- ${t.yes} --> D[${t.release}]
    C -- ${t.no} --> E[${t.fix}]
    E --> B
\`\`\`

## ${t.checklist}

\`\`\`mermaid
mindmap
  root((${t.release}))
    ${t.tests}
      ${t.unit}
      ${t.e2e}
    ${t.docs}
      ${t.changelog}
    ${t.rollout}
      ${t.backup}
      ${t.monitor}
\`\`\`

## ${t.handoff}

\`\`\`mermaid
sequenceDiagram
    participant D as ${t.dev}
    participant Q as ${t.qa}
    participant P as ${t.prod}
    D->>Q: ${t.candidate}
    Q-->>D: ${t.passed}
    D->>P: ${t.release}
    P-->>D: ${t.healthy}
\`\`\`

## ${t.schedule}

\`\`\`mermaid
gantt
    dateFormat YYYY-MM-DD
    axisFormat %m-%d
    todayMarker off
    section ${t.build}
    ${t.freeze} :done, a1, 2026-12-01, 2d
    ${t.fix} :active, a2, after a1, 3d
    section ${t.ship}
    ${t.verify} :b1, after a2, 2d
    ${t.release} :milestone, after b1, 0d
\`\`\`
`;

/**
 * 入职指南（富文本，两级标题）：目录和分享页的截图用它，排在「发布流程」之后建。
 * 第一节先有一段话和一句引用：目录高亮的是可见区上方四分之一那条线以上的最后一个标题，第一节太短时刚打开就高亮到第二个
 *
 * @param {{ title: string; day: string; dayBody: string[]; dayQuote: string; accounts: string; accountItems: string[];
 *     team: string; teamBody: string; week: string; code: string; codeBody: string; task: string; taskBody: string;
 *     links: string; linkItems: string[] }} t
 * @returns {Note}
 */
const guideNote = (t) => ({
    key: 'guide',
    title: t.title,
    folder: 'work',
    format: 'rich',
    doc: {
        type: 'doc',
        content: [
            heading(t.day),
            ...t.dayBody.map((value) => paragraph(text(value))),
            quote(t.dayQuote),
            heading(t.accounts, 3),
            bullets(t.accountItems),
            heading(t.team, 3),
            paragraph(text(t.teamBody)),
            heading(t.week),
            heading(t.code, 3),
            paragraph(text(t.codeBody)),
            heading(t.task, 3),
            paragraph(text(t.taskBody)),
            heading(t.links),
            bullets(t.linkItems),
        ],
    },
    markdown: [
        `## ${t.day}`,
        ...t.dayBody,
        `> *${t.dayQuote}*`,
        `### ${t.accounts}`,
        t.accountItems.map((item) => `- ${item}`).join('\n'),
        `### ${t.team}`,
        t.teamBody,
        `## ${t.week}`,
        `### ${t.code}`,
        t.codeBody,
        `### ${t.task}`,
        t.taskBody,
        `## ${t.links}`,
        `${t.linkItems.map((item) => `- ${item}`).join('\n')}\n`,
    ].join('\n\n'),
    // 摘要最长 200 个字符（服务端的 excerptChars）：取到第一段为止
    excerpt: `${t.day} ${t.dayBody[0]}`,
});

/** @type {Record<'zh-CN' | 'en', Sample>} */
export const SAMPLES = {
    'zh-CN': {
        locale: 'zh-CN',
        htmlLang: 'zh-CN',
        gotIt: '知道了',
        folders: [
            { key: 'work', name: '工作' },
            { key: 'life', name: '生活' },
            { key: 'reading', name: '读书笔记' },
        ],
        // 按建的先后：最后建的在列表最上面（置顶的另算）
        notes: [
            {
                key: 'review',
                title: '季度复盘要点',
                folder: 'work',
                format: 'markdown',
                markdown: '## 做得好的\n\n- 新版同步按时上线\n- 部署文档写完了\n\n## 要改进的\n\n- 测试覆盖还不够\n',
                excerpt: '做得好的 新版同步按时上线 部署文档写完了 要改进的 测试覆盖还不够',
            },
            {
                key: 'book',
                title: '《深度工作》摘录',
                folder: 'reading',
                format: 'rich',
                doc: {
                    type: 'doc',
                    content: [
                        paragraph(text('专注是一种能力，需要刻意练习。')),
                        paragraph(text('把浅层工作集中在固定的时段处理，其余时间留给需要思考的事。')),
                    ],
                },
                markdown:
                    '专注是一种能力，需要刻意练习。\n\n把浅层工作集中在固定的时段处理，其余时间留给需要思考的事。\n',
                excerpt: '专注是一种能力，需要刻意练习。 把浅层工作集中在固定的时段处理，其余时间留给需要思考的事。',
            },
            {
                key: 'shopping',
                title: '购物清单',
                folder: null,
                format: 'rich',
                doc: { type: 'doc', content: [bullets(['牛奶', '鸡蛋', '全麦面包', '咖啡豆'])] },
                markdown: '- 牛奶\n- 鸡蛋\n- 全麦面包\n- 咖啡豆\n',
                excerpt: '牛奶 鸡蛋 全麦面包 咖啡豆',
            },
            {
                key: 'release',
                title: '发布流程',
                folder: 'work',
                format: 'markdown',
                markdown: releaseMarkdown({
                    lead: '每次发布的流程、排期和检查项。',
                    flow: '流程',
                    approved: '验收通过？',
                    yes: '是',
                    no: '否',
                    handoff: '上线',
                    dev: '开发',
                    qa: '测试',
                    prod: '线上',
                    candidate: '提交候选版',
                    passed: '验收通过',
                    release: '发布',
                    healthy: '运行正常',
                    schedule: '排期',
                    build: '开发',
                    freeze: '功能冻结',
                    fix: '修复问题',
                    ship: '上线',
                    verify: '候选版验收',
                    checklist: '检查项',
                    tests: '测试',
                    unit: '单元测试',
                    e2e: '端到端测试',
                    docs: '文档',
                    changelog: '更新日志',
                    rollout: '部署',
                    backup: '先备份',
                    monitor: '看监控',
                }),
                excerpt: '每次发布的流程、排期和检查项。',
            },
            guideNote({
                title: '新人入职指南',
                day: '第一天',
                dayBody: [
                    '上午九点到前台报到，领工牌和门禁卡。导师会带你熟悉办公区，中午和团队一起吃饭。',
                    '下午装好电脑，把这篇指南从头读一遍。',
                ],
                dayQuote: '有问题随时问，没有傻问题。',
                accounts: '账号和设备',
                accountItems: ['领取电脑，装好开发环境', '开通邮箱、代码仓库和文档的权限', '所有账号都开两步验证'],
                team: '认识团队',
                teamBody: '和导师、产品、测试各聊半小时，了解大家在做什么。',
                week: '第一周',
                code: '读代码',
                codeBody: '从部署脚本和同步模块读起，遇到的问题记在这篇笔记里。',
                task: '第一个任务',
                taskBody: '挑一个标了「新人友好」的问题，走完一次评审和发布。',
                links: '常用资料',
                linkItems: ['发布流程', '值班表', '部署文档'],
            }),
            {
                key: 'meeting',
                title: '产品周会 12-01',
                folder: 'work',
                format: 'rich',
                doc: {
                    type: 'doc',
                    content: [
                        heading('本周进展'),
                        paragraph(
                            text('新版官网'),
                            marked('已经上线', 'bold'),
                            text('，下周开始做'),
                            marked('移动端适配', 'highlight'),
                            text('。'),
                        ),
                        bullets(['首页改版', '注册流程简化', '帮助文档整理']),
                        quote('先把核心流程做顺，再考虑锦上添花的功能。'),
                        paragraph(
                            text('目标转化率 '),
                            math('r \\geq 5\\%'),
                            text('，上线命令 '),
                            marked('yarn deploy', 'code'),
                            text('。'),
                        ),
                        codeBlock('bash', 'git tag v2.4.0\ngit push origin v2.4.0'),
                    ],
                },
                markdown:
                    '## 本周进展\n\n新版官网**已经上线**，下周开始做==移动端适配==。\n\n- 首页改版\n- 注册流程简化\n- 帮助文档整理\n',
                excerpt: '本周进展 新版官网已经上线，下周开始做移动端适配。 首页改版 注册流程简化 帮助文档整理',
            },
            {
                key: 'hike',
                title: '周末徒步计划',
                folder: 'life',
                pinned: true,
                format: 'rich',
                doc: {
                    type: 'doc',
                    content: [
                        heading('路线'),
                        paragraph(text('从北门上山，经过观景台到山顶，下山走东门，全程约 3 小时。')),
                        heading('要带的'),
                        tasks([
                            ['两瓶水', true],
                            ['防晒霜', true],
                            ['雨衣', false],
                            ['充电宝', false],
                        ]),
                    ],
                },
                markdown:
                    '## 路线\n\n从北门上山，经过观景台到山顶，下山走东门，全程约 3 小时。\n\n## 要带的\n\n- [x] 两瓶水\n- [x] 防晒霜\n- [ ] 雨衣\n- [ ] 充电宝\n',
                excerpt: '路线 从北门上山，经过观景台到山顶，下山走东门，全程约 3 小时。',
            },
        ],
        photo: {
            key: 'photo',
            title: '周末去山里',
            folder: 'life',
            format: 'markdown',
            markdown:
                '傍晚到的，正好赶上日落。\n\n![山顶的日落](https://photos.example.com/sunset.jpg)\n\n路上录了一段：\n\n![](https://photos.example.com/trail.mp4)\n',
            excerpt: '傍晚到的，正好赶上日落。 路上录了一段：',
        },
        vault: {
            password: 'site screenshots 二级密码 vault',
            folder: '证件和账单',
            notes: [
                { title: '体检报告摘要', body: ['血压、血糖都正常，明年三月复查。'], inFolder: true },
                {
                    title: '旅行预算',
                    body: ['五天四晚，两个人。', '- 机票 3,200', '住宿 2,400', '餐饮和交通 1,500', '', '合计 7,100。'],
                    inFolder: false,
                },
            ],
        },
    },
    en: {
        locale: 'en-US',
        htmlLang: 'en',
        gotIt: 'Got it',
        folders: [
            { key: 'work', name: 'Work' },
            { key: 'life', name: 'Personal' },
            { key: 'reading', name: 'Reading' },
        ],
        notes: [
            {
                key: 'review',
                title: 'Quarterly review',
                folder: 'work',
                format: 'markdown',
                markdown:
                    '## What went well\n\n- New sync shipped on time\n- Deployment guide finished\n\n## To improve\n\n- Test coverage is still thin\n',
                excerpt:
                    'What went well New sync shipped on time Deployment guide finished To improve Test coverage is still thin',
            },
            {
                key: 'book',
                title: 'Deep Work: highlights',
                folder: 'reading',
                format: 'rich',
                doc: {
                    type: 'doc',
                    content: [
                        paragraph(text('Focus is a skill that takes deliberate practice.')),
                        paragraph(
                            text('Batch shallow work into fixed blocks and keep the rest of the day for deep work.'),
                        ),
                    ],
                },
                markdown:
                    'Focus is a skill that takes deliberate practice.\n\nBatch shallow work into fixed blocks and keep the rest of the day for deep work.\n',
                excerpt:
                    'Focus is a skill that takes deliberate practice. Batch shallow work into fixed blocks and keep the rest of the day for deep work.',
            },
            {
                key: 'shopping',
                title: 'Shopping list',
                folder: null,
                format: 'rich',
                doc: { type: 'doc', content: [bullets(['Milk', 'Eggs', 'Whole-wheat bread', 'Coffee beans'])] },
                markdown: '- Milk\n- Eggs\n- Whole-wheat bread\n- Coffee beans\n',
                excerpt: 'Milk Eggs Whole-wheat bread Coffee beans',
            },
            {
                key: 'release',
                title: 'Release process',
                folder: 'work',
                format: 'markdown',
                markdown: releaseMarkdown({
                    lead: 'How each release goes: the flow, the schedule and the checklist.',
                    flow: 'Flow',
                    approved: 'Approved?',
                    yes: 'yes',
                    no: 'no',
                    handoff: 'Handoff',
                    dev: 'Dev',
                    qa: 'QA',
                    prod: 'Production',
                    candidate: 'Release candidate',
                    passed: 'Approved',
                    release: 'Release',
                    healthy: 'All healthy',
                    schedule: 'Schedule',
                    build: 'Build',
                    freeze: 'Feature freeze',
                    fix: 'Bug fixes',
                    ship: 'Ship',
                    verify: 'RC testing',
                    checklist: 'Checklist',
                    tests: 'Tests',
                    unit: 'Unit tests',
                    e2e: 'End-to-end',
                    docs: 'Docs',
                    changelog: 'Changelog',
                    rollout: 'Rollout',
                    backup: 'Back up first',
                    monitor: 'Watch metrics',
                }),
                excerpt: 'How each release goes: the flow, the schedule and the checklist.',
            },
            guideNote({
                title: 'Onboarding guide',
                day: 'Day one',
                dayBody: [
                    'Check in at reception at 9 to pick up your badge. Your mentor will show you around, and the team has lunch together.',
                    'In the afternoon, set up your laptop and read this guide from top to bottom.',
                ],
                dayQuote: 'Ask anything, any time. There are no silly questions.',
                accounts: 'Accounts and devices',
                accountItems: [
                    'Pick up your laptop and set up the dev environment',
                    'Get access to email, the code repository and the docs',
                    'Turn on two-step verification for every account',
                ],
                team: 'Meet the team',
                teamBody: 'Half an hour each with your mentor, product and QA to hear what everyone is working on.',
                week: 'First week',
                code: 'Read the code',
                codeBody: 'Start with the deploy scripts and the sync module, and note your questions here.',
                task: 'Your first task',
                taskBody: 'Pick an issue labeled "good first issue" and take it through review and release.',
                links: 'Useful links',
                linkItems: ['Release process', 'On-call rota', 'Deployment docs'],
            }),
            {
                key: 'meeting',
                title: 'Product sync, Dec 1',
                folder: 'work',
                format: 'rich',
                doc: {
                    type: 'doc',
                    content: [
                        heading('This week'),
                        paragraph(
                            text('The new website '),
                            marked('is live', 'bold'),
                            text('; next week we start on the '),
                            marked('mobile layout', 'highlight'),
                            text('.'),
                        ),
                        bullets(['Home page redesign', 'Simpler sign-up', 'Help center cleanup']),
                        quote('Get the core flow right first, then add the extras.'),
                        paragraph(
                            text('Target conversion '),
                            math('r \\geq 5\\%'),
                            text(', ship with '),
                            marked('yarn deploy', 'code'),
                            text('.'),
                        ),
                        codeBlock('bash', 'git tag v2.4.0\ngit push origin v2.4.0'),
                    ],
                },
                markdown:
                    '## This week\n\nThe new website **is live**; next week we start on the ==mobile layout==.\n\n- Home page redesign\n- Simpler sign-up\n- Help center cleanup\n',
                excerpt:
                    'This week The new website is live; next week we start on the mobile layout. Home page redesign Simpler sign-up Help center cleanup',
            },
            {
                key: 'hike',
                title: 'Weekend hike',
                folder: 'life',
                pinned: true,
                format: 'rich',
                doc: {
                    type: 'doc',
                    content: [
                        heading('Route'),
                        paragraph(
                            text(
                                'Up from the north gate, past the lookout to the summit, down via the east gate. About 3 hours.',
                            ),
                        ),
                        heading('What to bring'),
                        tasks([
                            ['Two bottles of water', true],
                            ['Sunscreen', true],
                            ['Rain jacket', false],
                            ['Power bank', false],
                        ]),
                    ],
                },
                markdown:
                    '## Route\n\nUp from the north gate, past the lookout to the summit, down via the east gate. About 3 hours.\n\n## What to bring\n\n- [x] Two bottles of water\n- [x] Sunscreen\n- [ ] Rain jacket\n- [ ] Power bank\n',
                excerpt:
                    'Route Up from the north gate, past the lookout to the summit, down via the east gate. About 3 hours.',
            },
        ],
        photo: {
            key: 'photo',
            title: 'A weekend in the mountains',
            folder: 'life',
            format: 'markdown',
            markdown:
                'We got there at dusk, just in time for the sunset.\n\n![Sunset over the ridge](https://photos.example.com/sunset.jpg)\n\nA clip from the trail:\n\n![](https://photos.example.com/trail.mp4)\n',
            excerpt: 'We got there at dusk, just in time for the sunset. A clip from the trail:',
        },
        vault: {
            password: 'site screenshots vault passphrase',
            folder: 'Documents and bills',
            notes: [
                {
                    title: 'Health checkup summary',
                    body: ['Blood pressure and blood sugar both normal. Next checkup in March.'],
                    inFolder: true,
                },
                {
                    title: 'Trip budget',
                    body: [
                        'Five days, four nights, two people.',
                        '- Flights 820',
                        'Hotel 610',
                        'Food and transport 380',
                        '',
                        'Total 1,810.',
                    ],
                    inFolder: false,
                },
            ],
        },
    },
};
