import Foundation
import SecureNoteCore

/// 什么时候同步：打开、回到前台、手动，和开着时每隔实例指定的秒数一次
@MainActor
public final class SyncController {
    public enum Problem: Equatable, Sendable {
        case offline, paused, sessionLocked, instanceChanged, serverTooOld, clientTooOld, failed

        /// 等多久都好不了，不再自动同步
        var isFinal: Bool { self == .instanceChanged || self == .serverTooOld || self == .clientTooOld }
    }

    public private(set) var isRunning = false
    public private(set) var problem: Problem?
    /// `isRunning`、`problem`、上次同步的时间变了
    public var onStateChange: (() -> Void)?
    /// 本地库里的内容变了，重新查
    public var onLibraryChange: (() -> Void)?

    private let accounts: AccountController
    private let queue = DispatchQueue(label: "cc.maxsky.securenote.sync", qos: .utility)
    private var timer: Timer?
    private var active = false
    /// 换过账号后，之前那次同步的结果不再理会
    private var generation = 0
    private var changePending = false
    /// 刚换过规范地址，还没同步成功过
    private var hasMoved = false

    /// 首次同步时一页接一页地写，列表最多这么久重查一次
    private static let changeInterval: TimeInterval = 0.3

    public init(accounts: AccountController) {
        self.accounts = accounts
    }

    /// 账号换了：从头来
    public func reset() {
        generation += 1
        isRunning = false
        problem = nil
        timer?.invalidate()
        onStateChange?()
        if active { syncNow(refreshPreferences: true) }
    }

    /// 程序在前台时才按时同步
    public func setActive(_ active: Bool) {
        guard active != self.active else { return }
        self.active = active
        timer?.invalidate()
        if active { syncNow(refreshPreferences: true) }
    }

    public func syncNow(refreshPreferences: Bool = false) {
        guard !isRunning, let syncer = accounts.account?.connection?.syncer else { return }
        timer?.invalidate()
        isRunning = true
        onStateChange?()
        let generation = generation
        let observer = Observer { [weak self] in self?.libraryChanged(generation) }
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        queue.async { [weak self] in
            let result = Result {
                try syncer.sync(now: now, refreshPreferences: refreshPreferences, observer: observer)
            }
            DispatchQueue.main.async {
                MainActor.assumeIsolated { self?.finished(result, generation) }
            }
        }
    }

    private func finished(_ result: Result<SyncReport, Error>, _ generation: Int) {
        guard generation == self.generation else { return }
        isRunning = false
        do {
            problem = try Self.problem(result)
            if problem == nil {
                hasMoved = false
                try readPreferences()
            }
        } catch SyncError.NeedsLogin {
            problem = nil
            if logged("session lapsed", { try accounts.sessionLapsed() }) != nil { return }
            problem = .failed
        } catch SyncError.WrongOrigin(canonical: let canonical?) where !hasMoved {
            // 只跟一次：两个地址互相指的时候不能一直换下去
            hasMoved = true
            if logged("origin moved", { try accounts.moved(to: canonical) }) != nil { return }
            problem = .failed
        } catch {
            logged("sync") { throw error }
            problem = .failed
        }
        onStateChange?()
        schedule()
    }

    private static func problem(_ result: Result<SyncReport, Error>) throws -> Problem? {
        do {
            _ = try result.get()
            return nil
        } catch let error as SyncError {
            switch error {
            case .Offline: return .offline
            case .Cancelled: return nil
            case .SessionLocked: return .sessionLocked
            case .Paused: return .paused
            case .InstanceChanged: return .instanceChanged
            case .ServerTooOld: return .serverTooOld
            case .ClientTooOld: return .clientTooOld
            case .Failed, .WrongOrigin(canonical: nil):
                logged("sync") { throw error }
                return .failed
            case .NeedsLogin, .WrongOrigin: throw error
            }
        }
    }

    /// 偏好（排序、语言、时间）可能在别处改了：和内容变了一样重新查
    private func readPreferences() throws {
        guard let preferences = try accounts.account?.library.status().preferences else { return }
        try accounts.updated(title: preferences.appTitle, language: preferences.language)
        onLibraryChange?()
    }

    private func schedule() {
        guard active, problem?.isFinal != true, let library = accounts.account?.library else { return }
        let interval = logged("poll interval") { try library.status().pollIntervalSec } ?? 60
        let timer = Timer(timeInterval: TimeInterval(interval), repeats: false) { [weak self] _ in
            MainActor.assumeIsolated { self?.syncNow() }
        }
        // 允许系统和别的定时器合并着唤醒，省电
        timer.tolerance = TimeInterval(interval) / 5
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    private func libraryChanged(_ generation: Int) {
        guard generation == self.generation, !changePending else { return }
        changePending = true
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.changeInterval) { [weak self] in
            MainActor.assumeIsolated {
                self?.changePending = false
                self?.onLibraryChange?()
            }
        }
    }

    private final class Observer: SyncObserver {
        let notify: @MainActor @Sendable () -> Void

        init(notify: @escaping @MainActor @Sendable () -> Void) {
            self.notify = notify
        }

        func changed(report: SyncReport) {
            DispatchQueue.main.async { [notify] in MainActor.assumeIsolated { notify() } }
        }
    }
}
