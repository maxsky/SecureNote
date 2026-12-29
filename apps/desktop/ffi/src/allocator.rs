//! 大块内存直接向系统要，释放时马上还回去。
//!
//! macOS 的分配器会把释放了的大块留着备用：登录时算 Argon2id 用的 64 MiB 要过约半分钟才还，
//! `malloc_zone_pressure_relief` 也不起作用（2026-12-24 在 macOS 26 上量的）。
use std::alloc::{GlobalAlloc, Layout, System};
use std::ptr;

/// 从这么大起直接用 mmap
const LARGE: usize = 1 << 20;
/// mmap 给的地址至少按这么多对齐（arm64 是 16 KiB，这里取小的）
const PAGE: usize = 4096;

pub struct Allocator;

fn is_large(layout: &Layout) -> bool {
    layout.size() >= LARGE && layout.align() <= PAGE
}

// SAFETY: 同一个 layout 的分配和释放走同一条路（只看 layout 判断）；小块原样交给系统的分配器。
unsafe impl GlobalAlloc for Allocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if !is_large(&layout) {
            // SAFETY: 调用方保证 layout 合法
            return unsafe { System.alloc(layout) };
        }
        // SAFETY: 匿名的私有映射，不碰已有的内存
        let address = unsafe {
            libc::mmap(
                ptr::null_mut(),
                layout.size(),
                libc::PROT_READ | libc::PROT_WRITE,
                libc::MAP_PRIVATE | libc::MAP_ANON,
                -1,
                0,
            )
        };
        if address == libc::MAP_FAILED {
            ptr::null_mut()
        } else {
            address.cast()
        }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        if is_large(&layout) {
            // SAFETY: 同上；新映射的内存本来就是零
            return unsafe { self.alloc(layout) };
        }
        // SAFETY: 调用方保证 layout 合法
        unsafe { System.alloc_zeroed(layout) }
    }

    unsafe fn dealloc(&self, address: *mut u8, layout: Layout) {
        // SAFETY: address 来自 alloc，layout 和当时的一样
        unsafe {
            if is_large(&layout) {
                libc::munmap(address.cast(), layout.size());
            } else {
                System.dealloc(address, layout);
            }
        }
    }

    unsafe fn realloc(&self, address: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        // SAFETY: 调用方保证 new_size 不为零、按 align 取整后不溢出
        let new_layout = unsafe { Layout::from_size_align_unchecked(new_size, layout.align()) };
        if !is_large(&layout) && !is_large(&new_layout) {
            // SAFETY: 两边都是系统分配器的
            return unsafe { System.realloc(address, layout, new_size) };
        }
        // SAFETY: 新旧两块不重叠，只复制两边都有的部分
        unsafe {
            let moved = self.alloc(new_layout);
            if !moved.is_null() {
                ptr::copy_nonoverlapping(address, moved, layout.size().min(new_size));
                self.dealloc(address, layout);
            }
            moved
        }
    }
}

#[cfg(test)]
mod tests {
    /// 从小长到大、再缩回去，内容不变
    #[test]
    fn growing_and_shrinking_across_the_threshold_keeps_the_content() {
        let mut bytes = Vec::new();
        for i in 0..3 * super::LARGE {
            bytes.push(u8::try_from(i % 251).unwrap());
        }
        bytes.truncate(1000);
        bytes.shrink_to_fit();
        assert!(
            bytes
                .iter()
                .enumerate()
                .all(|(i, byte)| *byte == u8::try_from(i % 251).unwrap())
        );
        assert!(vec![0u8; 2 * super::LARGE].iter().all(|byte| *byte == 0));
    }
}
