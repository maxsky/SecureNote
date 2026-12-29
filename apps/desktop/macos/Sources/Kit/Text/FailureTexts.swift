import SecureNoteCore

extension Texts {
    public func describe(_ error: ProbeError) -> String {
        switch error {
        case .InvalidAddress: invalidAddress
        case .Insecure: insecure
        case .Unreachable: unreachable
        case .NotSecureNote: notSecureNote
        case .AccessRequired: accessRequired
        case .AccessRejected: accessRejected
        case .Unclaimed: unclaimed
        case .Unavailable: unavailable
        case .ClientTooOld: clientTooOld
        case .ServerTooOld: serverTooOld
        case .InstanceChanged: instanceChanged
        }
    }

    public func describe(_ error: LoginError) -> String {
        switch error {
        case .WrongPassword: wrongPassword
        case .TurnstileRequired: turnstileRequired
        case .TurnstileFailed: turnstileFailed
        case .TurnstileUnavailable: turnstileUnavailable
        case .LockedOut(let seconds): lockedOut(wait(seconds))
        case .LoginDisabled(let seconds): loginDisabled(wait(seconds))
        case .RateLimited: rateLimited
        case .BadKdf: badKdf
        case .InstanceChanged: instanceChanged
        case .ServerTooOld: serverTooOld
        case .Unclaimed: unclaimed
        case .Unreachable: unreachable
        case .Unavailable: unavailable
        case .Unexpected: loginFailed
        }
    }

    public func describe(_ problem: SyncController.Problem) -> String {
        switch problem {
        case .offline: syncOffline
        case .paused: syncPaused
        case .sessionLocked: syncLocked
        case .instanceChanged: syncInstanceChanged
        case .serverTooOld: syncServerTooOld
        case .clientTooOld: syncClientTooOld
        case .failed: syncFailed
        }
    }

    /// 「5 分钟」「2 小时」。不到一分钟、不知道多久都按一分钟
    func wait(_ seconds: UInt64?) -> String {
        /// 往上取整。先除再加：服务端给多大的数都不会溢出
        func roundedUp(_ value: Int, by unit: Int) -> Int { value / unit + (value % unit > 0 ? 1 : 0) }
        let minutes = max(1, roundedUp(Int(clamping: seconds ?? 60), by: 60))
        return minutes < 120 ? self.minutes(minutes) : hours(roundedUp(minutes, by: 60))
    }
}
