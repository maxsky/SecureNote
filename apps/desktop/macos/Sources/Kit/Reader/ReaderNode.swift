import Foundation

/// 整理好的正文节点，形状由 packages/editor/src/reader/prepare.ts 定：颜色、链接、媒体地址都核对过了，只管画
public indirect enum ReaderNode: Sendable {
    case text(TextRun)
    case lineBreak
    case math(latex: String, isBlock: Bool)
    case code(CodeBlock)
    case media(Media)
    /// 更新的版本才有的内容，值是它的名字
    case unknown(String)
    case paragraph([ReaderNode])
    case heading(level: Int, [ReaderNode])
    case quote([ReaderNode])
    case bulletList([ReaderNode])
    case orderedList(start: Int, [ReaderNode])
    case taskList([ReaderNode])
    case listItem([ReaderNode])
    case taskItem(checked: Bool, [ReaderNode])
    case table([ReaderNode])
    case row([ReaderNode])
    case cell(TableCell, [ReaderNode])
    case rule
}

/// 预设的颜色是名字；自定义的是浅色、深色下的两个 #rrggbb
public enum NoteColor: Hashable, Sendable {
    case preset(String)
    case custom(light: String, dark: String)
}

public struct TextRun: Sendable {
    public struct Style: OptionSet, Sendable {
        public let rawValue: Int
        public init(rawValue: Int) { self.rawValue = rawValue }

        public static let bold = Style(rawValue: 1)
        public static let italic = Style(rawValue: 2)
        public static let strike = Style(rawValue: 4)
        public static let underline = Style(rawValue: 8)
        public static let code = Style(rawValue: 16)
        public static let superscript = Style(rawValue: 32)
        public static let `subscript` = Style(rawValue: 64)

        private static let letters: [Character: Style] = [
            "b": .bold, "i": .italic, "s": .strike, "u": .underline, "c": .code, "^": .superscript, "_": .subscript,
        ]

        init(letters: String) {
            self = letters.reduce(into: []) { $0.formUnion(Self.letters[$1] ?? []) }
        }
    }

    public let text: String
    public let style: Style
    public let color: NoteColor?
    public let highlight: NoteColor?
    public let link: URL?
}

public struct CodeBlock: Sendable {
    public struct Run: Sendable {
        /// 颜色的名字（keyword、string……），见 packages/editor/src/reader/highlight.ts
        public let token: String
        public let text: String
        public let isItalic: Bool
        public let isBold: Bool

        public init(token: String, text: String, isItalic: Bool = false, isBold: Bool = false) {
            self.token = token
            self.text = text
            self.isItalic = isItalic
            self.isBold = isBold
        }
    }

    public let text: String
    /// 显示的语言名，没写语言时为空
    public let label: String
    /// 高亮好的。不认识的语言没有
    public let runs: [Run]?
    /// Mermaid 图表
    public let isDiagram: Bool

    public init(text: String, label: String = "", runs: [Run]? = nil, isDiagram: Bool = false) {
        self.isDiagram = isDiagram
        self.text = text
        self.label = label
        self.runs = runs
    }
}

public struct Media: Hashable, Sendable {
    public enum Kind: String, Sendable { case image, video, audio, file }
    public enum Source: Hashable, Sendable {
        case attachment(String)
        /// https 的外部地址
        case external(URL, host: String)
        /// http 的：只当链接，不加载
        case link(URL)
        /// 不能加载的地址，值是原文
        case invalid(String)
        /// 附件的 id 不对
        case missing
    }

    public let kind: Kind
    public let source: Source
    public let name: String?
    public let width: Double?
    public let size: Int64?
}

public struct TableCell: Sendable {
    public let isHeader: Bool
    public let columnSpan: Int
    public let rowSpan: Int
    /// left、center、right
    public let align: String?
}

// MARK: 从 JSON 读

extension ReaderNode {
    static func list(json: String) throws -> [ReaderNode] {
        let value = try JSONSerialization.jsonObject(with: Data(json.utf8))
        return (value as? [[String: Any]] ?? []).map(ReaderNode.init)
    }

    private init(_ json: [String: Any]) {
        let string = { (key: String) in json[key] as? String }
        let flag = { (key: String) in json[key] as? Bool ?? false }
        let number = { (key: String) in (json[key] as? NSNumber)?.intValue ?? 1 }
        var content: [ReaderNode] { (json["content"] as? [[String: Any]] ?? []).map(ReaderNode.init) }
        let type = string("type") ?? ""
        switch type {
        case "text": self = .text(TextRun(json))
        case "break": self = .lineBreak
        case "math": self = .math(latex: string("latex") ?? "", isBlock: flag("block"))
        case "code": self = .code(CodeBlock(json))
        case "image", "video", "audio", "file": self = .media(Media(json, Media.Kind(rawValue: type) ?? .file))
        case "paragraph": self = .paragraph(content)
        case "heading": self = .heading(level: number("level"), content)
        case "quote": self = .quote(content)
        case "bullet": self = .bulletList(content)
        case "ordered": self = .orderedList(start: number("start"), content)
        case "tasks": self = .taskList(content)
        case "item": self = .listItem(content)
        case "task": self = .taskItem(checked: flag("checked"), content)
        case "table": self = .table(content)
        case "row": self = .row(content)
        case "cell":
            let cell = TableCell(
                isHeader: flag("header"), columnSpan: number("colspan"), rowSpan: number("rowspan"),
                align: string("align"))
            self = .cell(cell, content)
        case "rule": self = .rule
        default: self = .unknown(string("name") ?? type)
        }
    }
}

extension NoteColor {
    init?(json: Any?) {
        if let name = json as? String {
            self = .preset(name)
        } else if let pair = json as? [String], pair.count == 2 {
            self = .custom(light: pair[0], dark: pair[1])
        } else {
            return nil
        }
    }
}

extension TextRun {
    init(_ json: [String: Any]) {
        text = json["text"] as? String ?? ""
        style = Style(letters: json["style"] as? String ?? "")
        color = NoteColor(json: json["color"])
        highlight = NoteColor(json: json["highlight"])
        link = (json["href"] as? String).flatMap { URL(string: $0) }
    }
}

extension CodeBlock {
    init(_ json: [String: Any]) {
        text = json["text"] as? String ?? ""
        label = json["label"] as? String ?? ""
        isDiagram = json["diagram"] as? Bool ?? false
        runs = (json["runs"] as? [[String]])?.compactMap { run in
            guard run.count >= 2 else { return nil }
            let style = run.count > 2 ? run[2] : ""
            return Run(token: run[0], text: run[1], isItalic: style == "i", isBold: style == "b")
        }
    }
}

extension Media {
    init(_ json: [String: Any], _ kind: Kind) {
        self.kind = kind
        name = json["name"] as? String
        width = (json["width"] as? NSNumber)?.doubleValue
        size = (json["size"] as? NSNumber)?.int64Value
        let address = json["url"] as? String
        if let id = json["id"] as? String {
            source = .attachment(id)
        } else if let address {
            let url = URL(string: address)
            if let url, let host = json["host"] as? String {
                source = .external(url, host: host)
            } else if let url, json["link"] as? Bool == true {
                source = .link(url)
            } else {
                source = .invalid(address)
            }
        } else {
            source = .missing
        }
    }
}
