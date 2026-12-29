import Foundation

/// 界面文案。一种语言一个值，少写一条编译不过。说法和 App 的一致（apps/mobile/lib/l10n）
public struct Texts: Sendable {
    public let language: String

    // 连接
    public let connectTitle: String
    public let connectIntro: String
    public let address: String
    public let advanced: String
    public let accessHeader: String
    public let accessFooter: String
    public let accessHelp: String
    public let accessHelpPage: URL
    public let accessIncomplete: String
    public let next: String
    public let connecting: String
    // 登录
    public let loginTitle: String
    public let password: String
    public let loginFooter: String
    public let passwordRequired: String
    public let signIn: String
    public let signingIn: String
    public let back: String
    public let cancel: String
    // 连接的失败原因
    public let invalidAddress: String
    public let insecure: String
    public let unreachable: String
    public let notSecureNote: String
    public let accessRequired: String
    public let accessRejected: String
    public let unclaimed: String
    public let unavailable: String
    public let clientTooOld: String
    public let serverTooOld: String
    public let instanceChanged: String
    // 登录的失败原因
    public let wrongPassword: String
    public let turnstileRequired: String
    public let turnstileFailed: String
    public let turnstileUnavailable: String
    public let lockedOut: @Sendable (String) -> String
    public let loginDisabled: @Sendable (String) -> String
    public let rateLimited: String
    public let badKdf: String
    public let loginFailed: String
    public let minutes: @Sendable (Int) -> String
    public let hours: @Sendable (Int) -> String
    // 人机验证
    public let humanCheckTitle: String
    public let humanCheckIntro: String
    public let humanCheckSlow: String
    public let humanCheckLoadFailed: String
    public let humanCheckOldServer: String
    public let retry: String
    // 主窗口
    /// 所有文件夹里的笔记，最近编辑的在前
    public let recent: String
    /// 文件夹树的根：最外层的文件夹，和没放进文件夹的笔记
    public let root: String
    public let folders: String
    /// 读屏念列表里的一个文件夹
    public let folder: String
    public let search: String
    public let searchEmpty: String
    public let searchCount: @Sendable (Int) -> String
    public let searchTruncated: @Sendable (Int) -> String
    public let empty: String
    public let untitled: String
    public let emptyExcerpt: String
    public let pinned: String
    public let noSelection: String
    public let edited: @Sendable (String) -> String
    // 正文
    public let open: String
    public let openInBrowser: String
    public let downloading: String
    public let downloadFailed: String
    public let attachmentUnavailable: String
    public let attachmentFailed: String
    public let clickToLoad: String
    public let loadDirectly: String
    public let externalDisabled: String
    public let imageFailed: String
    public let externalInvalid: String
    public let emptyFormula: String
    public let drawing: String
    public let noteBody: String
    public let image: String
    public let secretSaved: @Sendable (String) -> String
    public let noteList: String
    public let drawingFailed: String
    public let diagram: String
    public let bodyNotDownloaded: String
    public let copied: String
    public let findInNote: String
    public let findNext: String
    public let findPrevious: String
    public let externalKind: @Sendable (Media.Kind) -> String
    public let unknownContent: @Sendable (String) -> String
    // 同步
    public let sync: String
    public let syncing: String
    public let syncedAt: @Sendable (String) -> String
    public let neverSynced: String
    public let needsLogin: @Sendable (String) -> String
    public let signInAgain: String
    public let localCleared: String
    public let syncOffline: String
    public let syncFailed: String
    public let syncPaused: String
    public let syncLocked: String
    public let syncInstanceChanged: String
    public let syncServerTooOld: String
    public let syncClientTooOld: String
    // 登出
    public let signOut: String
    public let signOutTitle: String
    public let signOutMessage: String
    public let signOutOffline: String
    public let ok: String
    // 出错
    public let openFailed: String
    // 菜单
    public let about: String
    public let hide: String
    public let hideOthers: String
    public let showAll: String
    public let quit: String
    public let edit: String
    public let undo: String
    public let redo: String
    public let cut: String
    public let copy: String
    public let paste: String
    public let selectAll: String
    public let find: String
    public let view: String
    public let toggleSidebar: String
    public let window: String
    public let minimize: String
    public let zoom: String
    public let close: String

    /// 实例偏好里的界面语言；没登录过时跟系统
    public static func forLanguage(_ language: String?) -> Texts {
        let code = language ?? Locale.preferredLanguages.first ?? "en"
        return code.hasPrefix("zh") ? .zh : .en
    }
}
