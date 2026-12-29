// 手写的 Markdown 输入（不是序列化器的输出）：导入场景和安全场景。
export interface MdCase {
    id: string;
    title: string;
    md: string;
}

/** 普通导入场景：Markdown → JSON */
export const importCases: MdCase[] = [
    { id: 'imageOnly', title: '独占一段的外部图片', md: '![图](https://img.example.com/a.png)' },
    { id: 'imageInline', title: '夹在文字中间的图片', md: '前面 ![图](https://img.example.com/a.png) 后面' },
    {
        id: 'imageTwo',
        title: '同一段两张图',
        md: '![a](https://img.example.com/a.png)\n![b](https://img.example.com/b.jpg)',
    },
    { id: 'imageTitle', title: '带 title 的图片', md: '![图](https://img.example.com/a.png "标题")' },
    { id: 'videoByExt', title: '按扩展名识别视频', md: '![演示](https://cdn.example.com/v/a.MP4?token=abc#t=10)' },
    { id: 'audioByExt', title: '按扩展名识别音频', md: '![录音](https://cdn.example.com/a/b.m4a)' },
    { id: 'imageHttp', title: 'http:// 图片', md: '![图](http://img.example.com/a.png)' },
    { id: 'imageRelative', title: '相对地址图片', md: '![图](./img/a.png)' },
    { id: 'attachmentImage', title: '附件图片', md: '![架构图](sn-attachment:att_img_01HZX3)' },
    { id: 'attachmentVideo', title: '附件视频（类型写在地址末尾）', md: '![演示](sn-attachment:att_vid_01HZX4#video)' },
    { id: 'attachmentAudio', title: '附件音频', md: '![录音](sn-attachment:att_aud_01HZX5#audio)' },
    { id: 'attachmentFile', title: '附件文件（独占一段）', md: '[报告.pdf](sn-attachment:att_file_01HZX6)' },
    {
        id: 'attachmentFileInline',
        title: '附件文件（夹在文字里）',
        md: '见 [报告.pdf](sn-attachment:att_file_01HZX6) 第三页',
    },
    { id: 'attachmentBadId', title: '附件地址格式不对', md: '![x](sn-attachment:../../etc/passwd)' },
    {
        id: 'linkedImage',
        title: '带链接的图片',
        md: '[![徽章](https://img.example.com/badge.svg)](https://example.com)',
    },
    { id: 'h5h6', title: '五级、六级标题（schema 只到四级）', md: '##### 五级\n\n###### 六级' },
    { id: 'setext', title: 'Setext 标题', md: '标题\n===\n\n副标题\n---' },
    { id: 'starBullets', title: '星号列表、四空格缩进', md: '* a\n* b\n    * c' },
    { id: 'looseList', title: '松散列表', md: '- a\n\n- b' },
    { id: 'orderedParen', title: '括号式有序列表，从 5 开始', md: '5) a\n6) b' },
    { id: 'mixedTask', title: '任务项和普通项混排', md: '- [ ] 任务\n- 普通\n- [x] 完成' },
    { id: 'tableAlign', title: '带对齐的表格', md: '| 左 | 右 | 中 |\n|:--|--:|:-:|\n| 1 | 2 | 3 |' },
    {
        id: 'autolink',
        title: '自动链接',
        md: '<https://example.com> 和 https://example.org 和 www.example.net 和 a@example.com',
    },
    { id: 'refLink', title: '引用式链接', md: '[文字][r]\n\n[r]: https://example.com "标题"' },
    {
        id: 'relativeLink',
        title: '相对链接、锚点',
        md: '[另一篇](./other.md) [锚点](#top) [电话](tel:10086) [ftp](ftp://example.com/a)',
    },
    { id: 'backslashBreak', title: '反斜杠硬换行', md: 'a\\\nb' },
    { id: 'softBreak', title: '软换行', md: 'a\nb' },
    { id: 'entities', title: 'HTML 实体', md: '&copy; &amp; &lt;b&gt; &#x4e2d;' },
    { id: 'indentedCode', title: '缩进代码块', md: '    code line' },
    { id: 'tildeFence', title: '波浪线围栏 + 信息串', md: '~~~python title="a.py"\nprint(1)\n~~~' },
    { id: 'underscoreEm', title: '下划线式强调、单波浪线', md: '_a_ __b__ ~c~ ~~d~~' },
    {
        id: 'allowedInline',
        title: '放行的行内标签',
        md: '<u>下划线</u> <mark>高亮</mark> x<sup>2</sup> H<sub>2</sub>O 一<br>二<br/>三',
    },
    {
        id: 'allowedNested',
        title: '放行标签里嵌 Markdown',
        md: '<u>**粗**</u> <mark>*斜* 和 `code`</mark> <sup>[链](https://example.com)</sup>',
    },
    {
        id: 'allowedUpper',
        title: '大写、未闭合、带属性的放行标签',
        md: '<U>大写</U> <mark>没闭合 <sup class="x">带属性</sup> <u onclick="alert(1)">带事件</u>',
    },
    { id: 'eqHighlight', title: '==高亮== 写法', md: '==高亮== 和 a == b == c' },
    { id: 'emptyDoc', title: '空文档', md: '' },
    { id: 'onlySpaces', title: '只有空白', md: '   \n\n  ' },
];

/** 原始 HTML、危险地址、schema 之外的语法（规范 10.4） */
export const securityCases: MdCase[] = [
    { id: 'scriptInline', title: '行内 <script>', md: '前 <script>alert(1)</script> 后' },
    { id: 'scriptBlock', title: '块级 <script>', md: '<script>\nalert(1)\n</script>' },
    { id: 'imgOnerror', title: '<img onerror>', md: '<img src=x onerror=alert(1)>' },
    { id: 'imgOnerrorInline', title: '行内 <img onerror>', md: '前 <img src=x onerror=alert(1)> 后' },
    {
        id: 'imgHttps',
        title: '<img> 指向 https（追踪像素）',
        md: '<img src="https://tracker.example.com/p.gif" onerror="alert(1)" onload="alert(2)">',
    },
    { id: 'iframe', title: '<iframe>', md: '<iframe src="https://example.com"></iframe>' },
    { id: 'iframeInline', title: '行内 <iframe>', md: '前 <iframe src="https://example.com"></iframe> 后' },
    { id: 'aJavascript', title: '<a href=javascript:>', md: '<a href="javascript:alert(1)">x</a>' },
    { id: 'aJavascriptInline', title: '行内 <a href=javascript:>', md: '前 <a href="javascript:alert(1)">x</a> 后' },
    {
        id: 'divStyle',
        title: '<div style>',
        md: '<div style="position:fixed;inset:0;background:red" onclick="alert(1)">\n\n**里面**\n\n</div>',
    },
    {
        id: 'details',
        title: '<details>',
        md: '<details open ontoggle="alert(1)">\n<summary>摘要</summary>\n正文\n</details>',
    },
    { id: 'svgOnload', title: '<svg onload>', md: '<svg onload="alert(1)"><script>alert(2)</script></svg>' },
    { id: 'styleTag', title: '<style>', md: '<style>body{display:none}</style>' },
    {
        id: 'formInput',
        title: '<form>/<input autofocus onfocus>',
        md: '<form action="https://evil.example.com"><input autofocus onfocus="alert(1)"></form>',
    },
    {
        id: 'videoTag',
        title: '<video>/<audio> 原始标签',
        md: '<video src="https://evil.example.com/a.mp4" onerror="alert(1)" autoplay></video>\n\n<audio src=x onerror=alert(1)></audio>',
    },
    {
        id: 'objectEmbed',
        title: '<object>/<embed>/<meta refresh>/<base>/<link>',
        md: '<object data="https://evil.example.com/x"></object><embed src="https://evil.example.com/y"><meta http-equiv="refresh" content="0;url=https://evil.example.com"><base href="https://evil.example.com/"><link rel="stylesheet" href="https://evil.example.com/a.css">',
    },
    {
        id: 'mathAttr',
        title: '伪造公式节点的 HTML',
        md: '<span data-type="inline-math" data-latex="\\href{javascript:alert(1)}{x}"></span>\n\n<div data-type="block-math" data-latex="\\htmlClass{x}{y}"></div>',
    },
    { id: 'linkJavascript', title: '[x](javascript:)', md: '[x](javascript:alert(1))' },
    {
        id: 'linkJavascriptObf',
        title: '[x](JaVaScRiPt:) 大小写、实体、换行',
        md: '[a](JaVaScRiPt:alert(1)) [b](&#106;avascript:alert(1)) [c](java&#x09;script:alert(1)) [d](  javascript:alert(1)) [e](vbscript:msgbox(1))',
    },
    { id: 'imageJavascript', title: '![x](javascript:)', md: '![x](javascript:alert(1))' },
    { id: 'linkData', title: '[x](data:text/html)', md: '[x](data:text/html,<script>alert(1)</script>)' },
    {
        id: 'linkDataB64',
        title: '[x](data:text/html;base64)',
        md: '[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
    },
    {
        id: 'imageData',
        title: '![x](data:image/svg+xml)',
        md: '![x](data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20onload=%22alert(1)%22/%3E)',
    },
    { id: 'autolinkJavascript', title: '<javascript:> 自动链接', md: '<javascript:alert(1)>' },
    { id: 'refJavascript', title: '引用式链接指向 javascript:', md: '[x][r]\n\n[r]: javascript:alert(1)' },
    {
        id: 'linkTitleBreakout',
        title: '链接 title / 图片 alt 里塞引号和标签',
        md: '[x](https://example.com "\\"><img src=x onerror=alert(1)>") ![\\"><img src=x onerror=alert(1)>](https://img.example.com/a.png "\\" onerror=\\"alert(1)")',
    },
    {
        id: 'allowedTags',
        title: '规范放行的行内标签',
        md: '<u>下划线</u> <mark>高亮</mark> x<sup>2</sup> H<sub>2</sub>O 一<br>二',
    },
    {
        id: 'allowedTagsEvil',
        title: '放行标签带事件属性',
        md: '<u onmouseover="alert(1)">u</u> <mark style="position:fixed" onclick="alert(1)">m</mark> <sup onclick=alert(1)>s</sup> <br onclick=alert(1)>',
    },
    { id: 'footnote', title: '脚注', md: '正文[^1]。\n\n[^1]: 脚注内容' },
    { id: 'defList', title: '定义列表', md: '术语\n: 定义一\n: 定义二' },
    { id: 'toc', title: '[TOC]', md: '[TOC]\n\n# 标题' },
    {
        id: 'comment',
        title: 'HTML 注释',
        md: '前 <!-- 行内注释 --> 后\n\n<!--\n块级注释\n<script>alert(1)</script>\n-->',
    },
    {
        id: 'callout',
        title: '提示块 / 其它方言',
        md: '> [!NOTE]\n> 提示内容\n\n:::tip\n容器\n:::\n\n{{< shortcode >}} [[wiki link]] :smile: ^[inline note]',
    },
    { id: 'frontMatter', title: 'YAML front matter', md: '---\ntitle: x\ntags: [a, b]\n---\n\n正文' },
    {
        id: 'cdata',
        title: 'CDATA / 处理指令 / DOCTYPE',
        md: '<![CDATA[ <script>alert(1)</script> ]]>\n\n<?php echo 1 ?>\n\n<!DOCTYPE html>',
    },
    {
        id: 'unclosed',
        title: '未闭合 / 畸形标签',
        md: '<script\n\n<img src=x onerror=alert(1)\n\n<<script>alert(1)//<</script>\n\n<scr<script>ipt>alert(1)</scr</script>ipt>',
    },
    {
        id: 'entityScript',
        title: '实体编码的标签',
        md: '&lt;script&gt;alert(1)&lt;/script&gt; &#60;img src=x onerror=alert(1)&#62;',
    },
    {
        id: 'codeScript',
        title: '代码里的标签（应原样显示）',
        md: '`<script>alert(1)</script>`\n\n```html\n<img src=x onerror=alert(1)>\n```',
    },
    {
        id: 'tableHtml',
        title: '表格 / 列表 / 引用里的 HTML',
        md: '| a | b |\n|---|---|\n| <img src=x onerror=alert(1)> | <script>alert(1)</script> |\n\n- <iframe src="https://example.com"></iframe>\n\n> <a href="javascript:alert(1)">x</a>',
    },
    { id: 'headingHtml', title: '标题里的 HTML', md: '# <img src=x onerror=alert(1)> 标题 <script>alert(1)</script>' },
];
