import AppKit
import SecureNoteCore
import SecureNoteKit

/// 连接和登录：先填地址，找到实例之后填主密码。登录成功后由 AppDelegate 换成主窗口
@MainActor
final class ConnectWindowController: NSWindowController {
    private let accounts: AccountController
    private let texts: Texts
    private let addressForm: AddressForm
    private var passwordForm: PasswordForm?
    private var task: Task<Void, Never>?

    init(accounts: AccountController, texts: Texts) {
        self.accounts = accounts
        self.texts = texts
        let record = accounts.record
        addressForm = AddressForm(texts, address: record?.origin, access: accounts.savedAccess())
        let window = NSWindow(contentRect: .zero, styleMask: [.titled, .closable], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.title = "SecureNote"
        super.init(window: window)
        addressForm.onSubmit = { [weak self] address, access in self?.connect(address, access) }
        display(addressForm)
        window.center()
        if let record, record.needsLogin {
            // 重新登录：地址已经知道，直接去找实例
            if record.lapsedAt == nil { addressForm.show(error: texts.localCleared) }
            addressForm.submit()
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func close() {
        task?.cancel()
        super.close()
    }

    #if DEV_TOOLS
        /// 像用户那样填当前这一页再点按钮
        func devSubmit(_ text: String) {
            guard let form = window?.contentView as? FormView else { return }
            form.firstField?.stringValue = text
            form.submit()
        }

        var devState: String {
            guard let form = window?.contentView as? FormView else { return "none" }
            return "\(type(of: form)) busy=\(form.isBusy)"
        }
    #endif

    /// 换内容，窗口的顶边不动
    private func display(_ form: FormView) {
        guard let window else { return }
        let top = window.frame.maxY
        window.contentView = form
        window.setContentSize(form.fittingSize)
        window.setFrameTopLeftPoint(NSPoint(x: window.frame.minX, y: top))
        window.makeFirstResponder(form.firstField)
        form.onResize = { [weak self, weak form] in
            guard let form else { return }
            self?.display(form)
        }
    }

    private func connect(_ address: String, _ access: AccessToken?) {
        run(addressForm) { [self] in
            let found = try await accounts.probe(address: address, access: access)
            let form = PasswordForm(texts, title: found.title, origin: found.origin)
            form.onSubmit = { [weak self] password in self?.login(found, access, password) }
            form.onBack = { [weak self] in
                guard let self else { return }
                task?.cancel()
                display(addressForm)
            }
            passwordForm = form
            display(form)
        }
    }

    private func login(_ found: Probe, _ access: AccessToken?, _ password: String) {
        guard let form = passwordForm else { return }
        run(form) { [self] in
            var token: String?
            if let siteKey = found.turnstileSiteKey {
                let dark = NSApp.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
                let outcome = try await HumanCheck.run(
                    origin: found.origin, siteKey: siteKey, behindAccess: access != nil, dark: dark, texts: texts)
                switch outcome {
                case .token(let value): token = value
                case .disabled: break
                case .cancelled: return
                }
            }
            try Task.checkCancellation()
            do {
                try await accounts.login(found, access: access, password: password, turnstileToken: token)
            } catch LoginError.TurnstileRequired {
                // 找到实例之后才开的人机验证：重新找一次，下次登录就会先验证
                connect(found.origin, access)
                throw LoginError.TurnstileRequired
            }
        }
    }

    /// 跑一件事：按钮禁用到有结果，出错写在表单下面
    private func run(_ form: FormView, _ work: @escaping @MainActor () async throws -> Void) {
        form.setBusy(true)
        form.show(error: nil)
        task = Task { [weak form, texts] in
            defer { form?.setBusy(false) }
            do {
                try await work()
            } catch is CancellationError {
            } catch let error as ProbeError {
                form?.show(error: texts.describe(error))
            } catch let error as LoginError {
                form?.show(error: texts.describe(error))
            } catch {
                form?.show(error: "\(texts.loginFailed)\n\(error)")
            }
        }
    }
}
