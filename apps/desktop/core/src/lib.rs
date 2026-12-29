//! SecureNote 桌面版的核心（docs/25-desktop-client.md）：接口、加密、本地库、只拉取的同步、搜索。
//!
//! 不依赖界面和操作系统：网络由外面实现 [`http::Transport`]，时钟由调用方传进来，库的密钥由调用方保管。
//! 全部是阻塞的函数，由界面放到后台线程里调用；没有自己的线程和异步运行时。

pub mod api;
pub mod crypto;
pub mod http;
pub mod instance;
pub mod models;
pub mod store;
pub mod sync;
pub mod version;
