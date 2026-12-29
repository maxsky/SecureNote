import { describe, expect, test } from 'vitest';

import { cssLoadsExternal, diagramLoadsExternal } from '../src/viewer/diagram-guard';

const URL_ = 'https://evil.example.com/x.png';

describe('图表源码有没有引用外部资源', () => {
    test.each([
        ['图片节点', `flowchart TD\n  A@{ img: "${URL_}" }`],
        ['图片节点，键写成转义', `flowchart TD\n  A@{ "\\x69mg": "${URL_}" }`],
        ['图片节点，键跨行续写', `flowchart TD\n  A@{ "i\\\n   mg": "${URL_}" }`],
        ['主题样式', `%%{init: {"themeCSS": "a{fill:url(${URL_})}"}}%%\nflowchart TD\n  A`],
        ['主题样式，JSON 转义', `%%{init: {"themeCSS": "a{fill:\\u0075rl(${URL_})}"}}%%\nflowchart TD\n  A`],
        ['JSON 里再套 CSS 转义', `%%{init: {"themeCSS": "a{fill:\\\\75 rl(${URL_})}"}}%%\nflowchart TD\n  A`],
        ['字符串形式的 image-set', `%%{init: {"themeCSS": "a{background:image-set('${URL_}' 1x)}"}}%%\nflowchart TD`],
        ['@import', `---\nconfig:\n  themeCSS: "@import '${URL_}';"\n---\nflowchart TD\n  A`],
        ['大小写和空格', `classDiagram\n  class A\n  style A fill:URL(  "${URL_}")`],
        ['去掉指令后才拼成', `classDiagram\n  class A\n  style A fill:ur%%{init: {}}%%l(${URL_})`],
        ['去掉标签后才拼成', `sequenceDiagram\n  rect ur<b></b>l(${URL_})\n  end`],
        ['时序图的图标', `sequenceDiagram\n  participant A\n  properties A: {"icon": "${URL_}"}`],
        ['从页面元素里读属性', 'sequenceDiagram\n  participant A\n  A->>A: x;details A: some-id'],
        ['图片节点，YAML 的八位转义', `flowchart TD\n  A@{ "\\U00000069mg": "${URL_}" }`],
        ['图片节点，键是别名', `flowchart TD\n  A@{ label: &k "\\x69mg", ? *k : "${URL_}" }`],
        ['图片节点，引号和花括号写成转义', `flowchart TD\n  A@{ label: "\\x22}\\x22", "\\x69mg": "${URL_}" }`],
        ['没闭合的指令夹在键里', `flowchart TD\n  A@{ i%%{a b mg: "${URL_}" }`],
        ['没闭合的指令夹在 @ 后面', `flowchart TD\n  A@%%{a b { img: "${URL_}" }`],
        ['front matter 里有没闭合的指令', `---\ntitle: "x %%{a:"\n---\nflowchart TD\n  A@{ i%%{a b mg: "${URL_}" }`],
        ['没闭合的指令夹在 url 里', `stateDiagram-v2\n  classDef q fill:u%%{a b rl(${URL_})\n  [*] --> S1:::q`],
        ['JSON 的换行当 CSS 转义的结尾', `%%{init: {"themeCSS": "a{fill:\\\\75\\nrl(${URL_})}"}}%%\nflowchart TD\n  A`],
        ['夹着 CSS 注释', `%%{init: {"fontFamily": "x;background:u/**/rl(${URL_})"}}%%\nflowchart TD\n  A`],
        ['标签的样式里用 HTML 实体', `classDiagram\n  class A["$$x$$ <b style='background:url&lpar;${URL_})'>q</b>"]`],
        ['数字实体省了分号', `classDiagram\n  class A["$$x$$ <b style='background:&#117rl(${URL_})'>q</b>"]`],
        ['没有斜杠的地址', 'classDiagram\n  class A\n  style A fill:url(https:evil.example.com)'],
        ['时序图的图标，键里夹 HTML 注释', `sequenceDiagram\n  properties A: {"ic<!-- > -->on": "${URL_}"}`],
        ['时序图的图标，标签属性里有 >', `sequenceDiagram\n  properties A: {"ic<foo title='>'>on": "${URL_}"}`],
        ['时序图的图标，关键字里夹指令', `sequence%%{a b Diagram\n  prop%%{a b erties A: {"icon": "${URL_}"}`],
        ['时序图的图标，前面有别的转义', `sequenceDiagram\n  properties A: {"x": "\\n", "\\u0069con": "${URL_}"}`],
        ['details 不在行首', 'sequenceDiagram\n  participant A\n  autonumber details A: some-id'],
        ['单独成行的 --- 太多', `${'---\n'.repeat(20)}flowchart TD\n  A`],
        ['转义套了太多层', `flowchart TD\n  A["${'\\'.repeat(1024)}"]`],
    ])('有：%s', (_name, code) => {
        expect(diagramLoadsExternal(code)).toBe(true);
    });

    test.each([
        ['普通流程图', 'flowchart TD\n  A[开始] --> B{判断}\n  style A fill:#f9f,stroke:#333'],
        ['新写法的节点', 'flowchart TD\n  A@{ shape: rect, label: "图片 image" }'],
        ['文字里有网址', `flowchart TD\n  A["见 ${URL_}"]\n  click A href "${URL_}"`],
        ['文字里有 img', 'flowchart TD\n  A["<img> 标签"]'],
        ['图里自己的渐变', '%%{init: {"themeCSS": "a{fill:url(#g)} b{fill:url( \'#h\')}"}}%%\nflowchart TD\n  A'],
        ['换行的写法', 'flowchart TD\n  A["第一行\\n第二行"]'],
        ['时序图里的 details', 'sequenceDiagram\n  A->>B: details of the order'],
        ['名字以 url 结尾的方法', 'sequenceDiagram\n  A->>B: getUrl(https://a.example.com)\n  B->>A: url(path)'],
        ['叫 url 的方法', 'classDiagram\n  class A {\n    +url() String\n    +url(path: String, id: Int) String\n  }'],
        ['节点文字里有 img，别处用了新写法', 'flowchart TD\n  A@{ shape: rect }\n  B["保存 img 到磁盘"]'],
        ['时序图的文字里有 properties 和 icon', 'sequenceDiagram\n  A->>B: update properties and icon'],
        ['时序图的文字里有 details 和冒号', 'sequenceDiagram\n  A->>B: order details: list'],
        ['时序图的属性', 'sequenceDiagram\n  participant A\n  properties A: {"class": "internal"}'],
        ['front matter 里的标题和主题', '---\ntitle: 标题\nconfig:\n  theme: forest\n---\nflowchart TD\n  A'],
        ['颜色和文字里的实体', 'flowchart TD\n  A["#40;a#41; &amp; #9829;"]\n  classDef q fill:#123,stroke:#fff'],
        ['公式', 'flowchart TD\n  A["$$\\frac{1}{2} \\begin{matrix}a\\\\b\\end{matrix}$$"]'],
        ['类图的成员', 'classDiagram\n  class A {\n    +String url\n    +properties icon\n  }'],
    ])('没有：%s', (_name, code) => {
        expect(diagramLoadsExternal(code)).toBe(false);
    });
});

test('画好的图里的样式和属性：指向图里自己的不算外部', () => {
    expect(cssLoadsExternal('url(#arrow)')).toBe(false);
    expect(cssLoadsExternal('url("#arrow")')).toBe(false);
    expect(cssLoadsExternal('M0,0 L10,10')).toBe(false);
    expect(cssLoadsExternal(`fill: url(${URL_})`)).toBe(true);
    expect(cssLoadsExternal(`fill: u\\72 l('${URL_}')`)).toBe(true);
});
