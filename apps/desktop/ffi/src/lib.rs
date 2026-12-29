//! 把 securenote-core 包成 Swift 能调的接口（UniFFI）。这里只转换类型、管锁，规则都在核心里。
//!
//! 全部是阻塞的函数：[`Library`] 的读取很快，可以在主线程调；`probe`、`login`、`Syncer::sync`、`logout`
//! 要等网络，由 Swift 放到后台线程。
mod allocator;
mod library;
mod session;
mod transport;

uniffi::setup_scaffolding!();

#[global_allocator]
static ALLOCATOR: allocator::Allocator = allocator::Allocator;

/// 拿到锁：上一个持有者崩了也接着用（SQLite 的事务自己会回滚）
pub(crate) fn lock<T>(mutex: &std::sync::Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}
