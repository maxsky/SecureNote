//! 版本比较，和实例能不能一起用（docs/10-api.md 第 1.1 节）。规则和 App 的 `app_info.dart`、`compatibility.dart` 一样。
use std::cmp::Ordering;

use crate::models::Meta;

/// 桌面版相当于哪个版本的 App：实例的 `min_client_version` 按 App 的版本号定，桌面版自己的版本号另算
pub const EQUIVALENT_APP_VERSION: &str = "1.1.0";

/// 要求的最低服务端版本
pub const MIN_SERVER_VERSION: &str = "1.0.0";

/// 认识的编辑器 schema 版本，和 `packages/editor/src/core/constants.ts` 一致（有测试核对）
pub const EDITOR_SCHEMA_VERSION: i64 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Incompatible {
    /// 实例的版本太旧，要先更新实例
    ServerTooOld,
    /// 桌面版太旧，要先更新桌面版
    ClientTooOld,
}

pub fn check_compatibility(meta: &Meta) -> Result<(), Incompatible> {
    if compare_versions(&meta.server_version, MIN_SERVER_VERSION).is_lt() {
        return Err(Incompatible::ServerTooOld);
    }
    if compare_versions(EQUIVALENT_APP_VERSION, &meta.min_client_version).is_lt()
        || meta.editor_schema_version > EDITOR_SCHEMA_VERSION
    {
        return Err(Incompatible::ClientTooOld);
    }
    Ok(())
}

/// 按语义化版本比较，`+` 后面的构建号不算；认不出的数字当作 0
pub fn compare_versions(a: &str, b: &str) -> Ordering {
    let (core_a, pre_a) = split(a);
    let (core_b, pre_b) = split(b);
    core_a.cmp(&core_b).then_with(|| match (pre_a, pre_b) {
        (None, None) => Ordering::Equal,
        // 有预发布标记的排在正式版前面
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(a), Some(b)) => compare_prerelease(a, b),
    })
}

fn split(version: &str) -> ([u64; 3], Option<&str>) {
    let version = version.trim();
    let version = version.split_once('+').map_or(version, |(head, _)| head);
    let (core, pre) = match version.split_once('-') {
        Some((core, pre)) => (core, Some(pre)),
        None => (version, None),
    };
    let mut numbers = [0; 3];
    for (slot, part) in numbers.iter_mut().zip(core.split('.')) {
        *slot = part.parse().unwrap_or(0);
    }
    (numbers, pre)
}

fn compare_prerelease(a: &str, b: &str) -> Ordering {
    let (mut a, mut b) = (a.split('.'), b.split('.'));
    loop {
        let order = match (a.next(), b.next()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(a), Some(b)) => match (a.parse::<u64>(), b.parse::<u64>()) {
                (Ok(a), Ok(b)) => a.cmp(&b),
                (Ok(_), Err(_)) => Ordering::Less,
                (Err(_), Ok(_)) => Ordering::Greater,
                (Err(_), Err(_)) => a.cmp(b),
            },
        };
        if order.is_ne() {
            return order;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_ordered() {
        let ordered = [
            "0.9.9",
            "1.0.0-beta.2",
            "1.0.0-beta.10",
            "1.0.0-rc.1",
            "1.0.0",
            "1.0.1",
            "1.10.0",
        ];
        for pair in ordered.windows(2) {
            assert_eq!(
                compare_versions(pair[0], pair[1]),
                Ordering::Less,
                "{pair:?}"
            );
            assert_eq!(
                compare_versions(pair[1], pair[0]),
                Ordering::Greater,
                "{pair:?}"
            );
        }
        assert_eq!(compare_versions("1.1.0+abc", "1.1.0"), Ordering::Equal);
        assert_eq!(
            compare_versions("1.0.0-beta", "1.0.0-beta.1"),
            Ordering::Less
        );
    }

    #[test]
    fn schema_version_matches_the_editor_package() {
        let source = include_str!("../../../../packages/editor/src/core/constants.ts");
        assert!(source.contains(&format!("EDITOR_SCHEMA_VERSION = {EDITOR_SCHEMA_VERSION};")));
    }
}
