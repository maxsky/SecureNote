import AppKit
import SecureNoteCore
import SecureNoteKit

/// 连接、登录两页共用的骨架：图标、标题、说明、输入框、错误、按钮
@MainActor
class FormView: NSView, NSTextFieldDelegate {
    static let width: CGFloat = 340

    var firstField: NSTextField? { nil }
    /// 内容的高度变了
    var onResize: (() -> Void)?

    let fields = NSStackView()
    private let buttons = NSStackView()
    private let error = NSTextField.label(.systemFont(ofSize: 12), .systemRed, lines: 0)
    private let spinner = NSProgressIndicator()
    private let submitButton: NSButton
    private let idleTitle: String
    private let busyTitle: String
    private(set) var isBusy = false

    init(title: String, intro: String, submit: String, busy: String) {
        idleTitle = submit
        busyTitle = busy
        submitButton = NSButton(title: submit, target: nil, action: nil)
        super.init(frame: .zero)

        let icon = NSImageView(image: NSApp.applicationIconImage)
        let heading = NSTextField.label(.systemFont(ofSize: 20, weight: .semibold))
        heading.stringValue = title
        heading.alignment = .center
        let text = NSTextField.label(.systemFont(ofSize: 13), .secondaryLabelColor, lines: 0)
        text.stringValue = intro
        text.alignment = .center

        fields.orientation = .vertical
        fields.alignment = .leading
        fields.spacing = 8
        error.isHidden = true
        error.preferredMaxLayoutWidth = Self.width
        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.isHidden = true
        submitButton.target = self
        submitButton.action = #selector(submitClicked)
        submitButton.keyEquivalent = "\r"
        submitButton.controlSize = .large
        buttons.addArrangedSubview(spinner)
        buttons.addArrangedSubview(submitButton)

        let stack = NSStackView(views: [icon, heading, text, fields, error, buttons])
        stack.orientation = .vertical
        stack.spacing = 12
        stack.setCustomSpacing(6, after: heading)
        stack.setCustomSpacing(20, after: text)
        stack.setCustomSpacing(20, after: fields)
        fill(with: stack, inset: NSEdgeInsets(top: 20, left: 40, bottom: 28, right: 40))
        NSLayoutConstraint.activate([
            icon.widthAnchor.constraint(equalToConstant: 64),
            icon.heightAnchor.constraint(equalToConstant: 64),
            text.widthAnchor.constraint(equalToConstant: Self.width),
            fields.widthAnchor.constraint(equalToConstant: Self.width),
            error.widthAnchor.constraint(equalToConstant: Self.width),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    /// 子类：检查输入，没问题就往外报
    func submit() {}

    @objc private func submitClicked() {
        if !isBusy { submit() }
    }

    func addLeadingButton(_ title: String, _ action: Selector) {
        let button = NSButton(title: title, target: self, action: action)
        button.controlSize = .large
        buttons.insertArrangedSubview(button, at: 0)
    }

    func addField(_ label: String, _ field: NSTextField) {
        let caption = NSTextField.label(.systemFont(ofSize: 12), .secondaryLabelColor)
        caption.stringValue = label
        field.controlSize = .large
        field.font = .systemFont(ofSize: 14)
        field.lineBreakMode = .byTruncatingTail
        field.usesSingleLineMode = true
        field.setAccessibilityLabel(label)
        fields.addArrangedSubview(caption)
        fields.addArrangedSubview(field)
        fields.setCustomSpacing(4, after: caption)
        field.widthAnchor.constraint(equalToConstant: Self.width).isActive = true
    }

    func addFootnote(_ text: String) {
        let note = NSTextField.label(.systemFont(ofSize: 11), .secondaryLabelColor, lines: 0)
        note.stringValue = text
        note.preferredMaxLayoutWidth = Self.width
        fields.addArrangedSubview(note)
    }

    func setBusy(_ busy: Bool) {
        isBusy = busy
        submitButton.isEnabled = !busy
        submitButton.title = busy ? busyTitle : idleTitle
        spinner.isHidden = !busy
        busy ? spinner.startAnimation(nil) : spinner.stopAnimation(nil)
    }

    func show(error text: String?) {
        guard error.stringValue != text ?? "" else { return }
        error.stringValue = text ?? ""
        error.isHidden = text == nil
        onResize?()
        if let text {
            NSAccessibility.post(
                element: NSApp.mainWindow ?? self, notification: .announcementRequested,
                userInfo: [.announcement: text, .priority: NSAccessibilityPriorityLevel.high.rawValue])
        }
    }
}

/// 填实例地址
final class AddressForm: FormView {
    var onSubmit: ((String, AccessToken?) -> Void)?
    override var firstField: NSTextField? { address }

    private let address = NSTextField()
    private let clientId = NSTextField()
    private let clientSecret = NSTextField()
    private let access = NSStackView()
    private let disclosure = NSButton()
    private let texts: Texts
    /// 上次的地址和它的服务令牌：只给原来那台主机
    private let saved: (host: String?, access: AccessToken?)

    init(_ texts: Texts, address saved: String?, access savedAccess: AccessToken?) {
        self.texts = texts
        self.saved = (saved.flatMap(Self.host), savedAccess)
        super.init(
            title: texts.connectTitle, intro: texts.connectIntro, submit: texts.next, busy: texts.connecting)
        address.placeholderString = "note.example.com"
        address.stringValue = saved ?? ""
        addField(texts.address, address)

        disclosure.setButtonType(.pushOnPushOff)
        disclosure.isBordered = false
        disclosure.imagePosition = .imageLeading
        disclosure.title = texts.advanced
        disclosure.target = self
        disclosure.action = #selector(toggleAdvanced)
        fields.addArrangedSubview(disclosure)

        clientId.stringValue = savedAccess?.clientId ?? ""
        if let secret = savedAccess?.clientSecret {
            clientSecret.placeholderString = texts.secretSaved(String(secret.suffix(4)))
        }
        let before = fields.arrangedSubviews.count
        addField("Client ID", clientId)
        addField("Client Secret", clientSecret)
        addFootnote(texts.accessFooter)
        let help = NSButton(title: texts.accessHelp, target: self, action: #selector(openAccessHelp))
        help.isBordered = false
        help.font = .systemFont(ofSize: 11)
        help.contentTintColor = .linkColor
        help.setAccessibilityRole(.link)
        fields.addArrangedSubview(help)
        // 刚加进去的几个收进折叠区
        access.orientation = .vertical
        access.alignment = .leading
        access.spacing = 8
        fields.arrangedSubviews[before...].forEach(access.addArrangedSubview)
        fields.addArrangedSubview(access)
        setAdvanced(savedAccess != nil)
    }

    override func submit() {
        var id = clientId.stringValue.trimmingCharacters(in: .whitespaces)
        var secret = clientSecret.stringValue.trimmingCharacters(in: .whitespaces)
        if let access = saved.access, id == access.clientId, secret.isEmpty {
            if Self.host(address.stringValue) == saved.host {
                secret = access.clientSecret
            } else {
                // 换了主机：不把原来那台的令牌发过去
                id = ""
                clientId.stringValue = ""
                clientSecret.placeholderString = nil
            }
        }
        guard id.isEmpty == secret.isEmpty else { return show(error: texts.accessIncomplete) }
        onSubmit?(address.stringValue, id.isEmpty ? nil : AccessToken(clientId: id, clientSecret: secret))
    }

    override func show(error text: String?) {
        // 要填或者填错了服务令牌：展开折叠区
        if text == texts.accessRequired || text == texts.accessRejected { setAdvanced(true) }
        super.show(error: text)
    }

    private static func host(_ address: String) -> String? {
        let text = address.trimmingCharacters(in: .whitespaces)
        guard let url = URLComponents(string: text.contains("://") ? text : "https://\(text)") else { return nil }
        return url.host.map { "\($0.lowercased()):\(url.port ?? 443)" }
    }

    @objc private func openAccessHelp() { NSWorkspace.shared.open(texts.accessHelpPage) }

    @objc private func toggleAdvanced() {
        setAdvanced(access.isHidden)
        onResize?()
    }

    private func setAdvanced(_ shown: Bool) {
        access.isHidden = !shown
        disclosure.state = shown ? .on : .off
        disclosure.image = NSImage(
            systemSymbolName: shown ? "chevron.down" : "chevron.right", accessibilityDescription: nil)?
            .withSymbolConfiguration(.init(pointSize: 10, weight: .semibold))
    }
}

/// 填主密码
final class PasswordForm: FormView {
    var onSubmit: ((String) -> Void)?
    var onBack: (() -> Void)?
    override var firstField: NSTextField? { password }

    private let password = NSSecureTextField()
    private let texts: Texts

    init(_ texts: Texts, title: String, origin: String) {
        self.texts = texts
        super.init(title: title, intro: origin, submit: texts.signIn, busy: texts.signingIn)
        addField(texts.password, password)
        addFootnote(texts.loginFooter)
        addLeadingButton(texts.back, #selector(back))
    }

    override func submit() {
        guard !password.stringValue.isEmpty else { return show(error: texts.passwordRequired) }
        onSubmit?(password.stringValue)
    }

    override func show(error text: String?) {
        super.show(error: text)
        if text == texts.wrongPassword { password.selectText(nil) }
    }

    @objc private func back() { onBack?() }
}
