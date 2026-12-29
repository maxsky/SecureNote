// 实例和 App 能不能一起用（lib/domain/instances/compatibility.dart，docs/10-api.md 第 1.1 节）
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/app_info.dart';
import 'package:securenote/domain/instances/compatibility.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_store/sn_store.dart';

import 'support/fake_instance.dart';

Meta meta({String server = minServerVersion, String minClient = '0.1.0', int editorSchema = 3}) =>
    Meta.fromJson(metaJson(server: server, minClient: minClient, editorSchema: editorSchema));

void main() {
  test('实例的版本不低于 App 要求的就能用', () {
    expect(compatibilityOf(meta(), bundledEditorSchema: 3), isNull);
    expect(compatibilityOf(meta(server: '1.0.0'), bundledEditorSchema: 3), isNull);
    expect(compatibilityOf(meta(server: '1.2.0'), bundledEditorSchema: 3), isNull);
  });

  test('rc.1 的实例太旧：它的登录返回里缺后来加的必填字段', () {
    expect(compatibilityOf(meta(server: '1.0.0-rc.1'), bundledEditorSchema: 3), SyncStatus.serverTooOld);
    expect(compatibilityOf(meta(server: '0.9.0'), bundledEditorSchema: 3), SyncStatus.serverTooOld);
  });

  test('实例要求更新的 App：min_client_version 更高，或者编辑器的 schema 比内置的新', () {
    expect(compatibilityOf(meta(minClient: '99.0.0'), bundledEditorSchema: 3), SyncStatus.appTooOld);
    expect(compatibilityOf(meta(editorSchema: 4), bundledEditorSchema: 3), SyncStatus.appTooOld);
    expect(compatibilityOf(meta(editorSchema: 4), bundledEditorSchema: 4), isNull);
  });

  test('两样都不满足时先说实例太旧：先更新实例，再看要不要更新 App', () {
    expect(
      compatibilityOf(meta(server: '1.0.0-rc.1', minClient: '99.0.0'), bundledEditorSchema: 3),
      SyncStatus.serverTooOld,
    );
  });
}
