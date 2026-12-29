import AppKit

// 小进程先退了的时候，往管道里写要得到一个错误，不是整个程序被信号结束
signal(SIGPIPE, SIG_IGN)

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
