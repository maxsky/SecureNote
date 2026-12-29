import Foundation

/// 界面上的时间，和网页、App 一样：接口里是 Unix 毫秒，默认按本机时区，偏好选了 UTC 时按 UTC
public struct TimeFormat: Equatable, Sendable {
    public var utc: Bool

    public init(utc: Bool) {
        self.utc = utc
    }

    /// 列表里的简短说法：今天「时:分」，今年「月-日」，更早「年-月-日」
    public func list(_ timestamp: Int64, now: Date = Date()) -> String {
        let date = parts(Self.date(timestamp))
        let today = parts(now)
        if (date.year, date.month, date.day) == (today.year, today.month, today.day) {
            return "\(Self.pad(date.hour)):\(Self.pad(date.minute))"
        }
        let monthDay = "\(Self.pad(date.month))-\(Self.pad(date.day))"
        return date.year == today.year ? monthDay : "\(date.year ?? 0)-\(monthDay)"
    }

    /// 完整的时间，按 UTC 时后面带「UTC」
    public func full(_ timestamp: Int64) -> String { full(Self.date(timestamp)) }

    public func full(_ time: Date) -> String {
        let date = parts(time)
        let day = "\(date.year ?? 0)-\(Self.pad(date.month))-\(Self.pad(date.day))"
        return "\(day) \(Self.pad(date.hour)):\(Self.pad(date.minute))\(utc ? " UTC" : "")"
    }

    private func parts(_ date: Date) -> DateComponents {
        var calendar = Calendar(identifier: .gregorian)
        if utc { calendar.timeZone = .gmt }
        return calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
    }

    private static func date(_ timestamp: Int64) -> Date { Date(timeIntervalSince1970: Double(timestamp) / 1000) }

    private static func pad(_ value: Int?) -> String {
        let value = value ?? 0
        return value < 10 ? "0\(value)" : "\(value)"
    }
}
