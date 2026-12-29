import Foundation
import Testing

@testable import SecureNoteKit

/// 小进程用几行脚本代替：只测这一边怎么应对
@Suite("画图的小进程")
struct DrawingProcessTests {
    private func run(_ script: String, timeout: TimeInterval = 5, count: Int = 1) async throws -> [DrawnPicture] {
        let file = URL.temporaryDirectory.appending(path: "sn-drawing-\(UUID())")
        try Data("#!/bin/sh\n\(script)\n".utf8).write(to: file)
        try FileManager.default.setAttributes(
            [.posixPermissions: 0o700], ofItemAtPath: file.path(percentEncoded: false))
        defer { try? FileManager.default.removeItem(at: file) }
        let process = DrawingProcess(executable: file, timeout: timeout, idle: 0.1)
        var drawn: [DrawnPicture] = []
        for index in 0..<count { drawn.append(try await process.draw(drawing("\(index)"), language: "en")) }
        return drawn
    }

    private func drawing(_ source: String) -> Drawing {
        Drawing(kind: .diagram, source: source, isDark: false, fontSize: 15)
    }

    private let answer = #"echo '{"pdf":"AAEC","width":3,"height":2,"baseline":1}'"#

    @Test func reusesOneProcess() async throws {
        let drawn = try await run(
            "n=0; while read line; do n=$((n+1)); \(answer.replacing(":3", with: ":'$n'")); done", count: 3)
        #expect(drawn.map(\.width) == [1, 2, 3])
        #expect(drawn.first?.pdf == Data([0, 1, 2]))
    }

    @Test func startsAgainAfterItExits() async throws {
        #expect(try await run("read line; \(answer)", count: 2).count == 2)
    }

    @Test func reportsMistakesInTheSource() async {
        await #expect(throws: DrawingProcess.Failure.source("第 2 行", detail: "line 2")) {
            try await run(#"read line; echo '{"error":"第 2 行","detail":"line 2","width":0,"height":0,"baseline":0}'"#)
        }
    }

    /// 崩了、答得不对、一直不答
    @Test(arguments: ["exit 1", "read line; echo nonsense", "read line; echo '{\"width\":1}'", "exec sleep 30"])
    func survivesABrokenHelper(_ script: String) async {
        await #expect(throws: DrawingProcess.Failure.broken) { try await run(script, timeout: 0.5) }
    }

    /// 换了一篇，前一篇的图还在算：不等到超时
    @Test func cancellingFreesTheHelper() async throws {
        let process = DrawingProcess(executable: URL(filePath: "/bin/sleep"), timeout: 20)
        let started = Date()
        async let slow = process.draw(drawing("x"), language: "30")
        try await Task.sleep(for: .milliseconds(200))
        process.cancel()
        _ = try? await slow
        #expect(Date().timeIntervalSince(started) < 5)
    }

    @Test func missingHelper() async {
        let process = DrawingProcess(executable: URL(filePath: "/nonexistent"))
        await #expect(throws: DrawingProcess.Failure.broken) { try await process.draw(drawing(""), language: "en") }
    }

    @Test func cancelledDrawingsAreSkipped() async throws {
        let process = DrawingProcess(executable: URL(filePath: "/bin/sleep"), timeout: 0.3)
        async let first = process.draw(drawing("30"), language: "30")
        async let second = process.draw(drawing("x"), language: "30")
        try await Task.sleep(for: .milliseconds(100))
        process.cancel()
        let results = [try? await first, try? await second]
        #expect(results.allSatisfy { $0 == nil })
        _ = await #expect(throws: DrawingProcess.Failure.self) { try await process.draw(drawing("y"), language: "30") }
    }
}
