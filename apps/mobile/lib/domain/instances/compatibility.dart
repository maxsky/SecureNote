// 实例和这个 App 能不能一起用（docs/10-api.md 第 1.1 节）。连接时（connect_service.dart）和同步中
// （SyncEngine 每隔一段时间读 meta 时）用的是同一个判断。
import 'package:sn_api/sn_api.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/app_info.dart';

/// 不能一起用时返回原因，能用时返回 null：
/// - [SyncStatus.serverTooOld]：实例的版本低于 App 要求的 [minServerVersion]；
/// - [SyncStatus.appTooOld]：App 的版本低于实例要求的 min_client_version，或者实例的编辑器 schema 比 App 内置的新
///   （不允许带着旧 schema 写入，docs/13-editor-spec.md 第 3 节）。
SyncStatus? compatibilityOf(Meta meta, {required int bundledEditorSchema}) {
  if (compareVersions(meta.serverVersion, minServerVersion) < 0) return SyncStatus.serverTooOld;
  if (compareVersions(appVersion, meta.minClientVersion) < 0 || meta.editorSchemaVersion > bundledEditorSchema) {
    return SyncStatus.appTooOld;
  }
  return null;
}
