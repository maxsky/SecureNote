// 实例的清单和机密（lib/data/instances/instance_store.dart）、版本比较、设备名、人机验证页面的消息。
import 'dart:io';

import 'package:clock/clock.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/app_info.dart';
import 'package:securenote/core/platform/device_name.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/features/connect/turnstile_page.dart';

import 'support/fake_instance.dart';

InstanceRecord record(String id, {String title = 'Notes'}) =>
    InstanceRecord(id: id, origin: origin, title: title, addedAt: DateTime.utc(2026, 11, 30));

void main() {
  group('清单', () {
    late Directory root;
    setUp(() => root = Directory.systemTemp.createTempSync('sn-registry-'));
    tearDown(() => root.deleteSync(recursive: true));

    test('第一次打开是空的；写进去再读出来一样', () async {
      final registry = InstanceRegistry(root);
      expect((await registry.load()).records, isEmpty);
      final snapshot = const InstancesSnapshot()
          .upsert(record(instanceId))
          .upsert(record(otherInstanceId, title: 'Work').copyWith(language: 'en', needsLogin: true))
          .withCurrent(instanceId);
      await registry.save(snapshot);
      final loaded = await registry.load();
      expect(loaded.currentId, instanceId);
      expect([for (final r in loaded.records) r.toJson()], [for (final r in snapshot.records) r.toJson()]);
      expect(File('${root.path}/instances.json.tmp').existsSync(), isFalse);
    });

    test('文件坏了当作空的，不让 App 打不开；当前实例不在清单里时用第一个', () async {
      final registry = InstanceRegistry(root);
      File('${root.path}/instances.json').writeAsStringSync('{not json');
      expect((await registry.load()).records, isEmpty);
      File('${root.path}/instances.json').writeAsStringSync(
        '{"version":1,"current":"gone","instances":[${'{"id":"$instanceId","origin":"$origin","title":"A","added_at":0}'}]}',
      );
      expect((await registry.load()).currentId, instanceId);
    });

    test('会话失效的时间（D46）：写进去再读出来一样；1.0 的清单没有这一项，已经失效的从这次打开算起，并马上写回去', () async {
      final registry = InstanceRegistry(root);
      final lapsed = DateTime.utc(2026, 12, 15, 8);
      await registry.save(
        const InstancesSnapshot().upsert(record(instanceId).copyWith(needsLogin: true, lapsedAt: lapsed)),
      );
      expect((await registry.load()).current?.lapsedAt, lapsed);
      expect((await registry.load()).current?.copyWith(clearLapsed: true).lapsedAt, isNull);

      File('${root.path}/instances.json').writeAsStringSync(
        '{"version":1,"current":"$instanceId","instances":['
        '{"id":"$instanceId","origin":"$origin","title":"A","added_at":0,"needs_login":true},'
        '{"id":"$otherInstanceId","origin":"$origin","title":"B","added_at":0,"needs_login":false}]}',
      );
      final opened = DateTime.utc(2026, 12, 16, 9);
      final loaded = await withClock(Clock.fixed(opened), registry.load);
      expect(loaded.byId(instanceId)?.lapsedAt, opened);
      expect(loaded.byId(otherInstanceId)?.lapsedAt, isNull);
      // 写回去了：过几天再打开还是那个时间，不会每次重新算
      final again = await withClock(Clock.fixed(opened.add(const Duration(days: 3))), registry.load);
      expect(again.byId(instanceId)?.lapsedAt, opened);
    });

    test('实例目录按 id 分开；不像 id 的不认（防止拼出别的路径）', () {
      final registry = InstanceRegistry(root);
      expect(registry.instanceDir(instanceId).path, '${root.path}/instances/$instanceId');
      expect(() => registry.instanceDir('../escape'), throwsArgumentError);
    });

    test('添加、替换、移除；移除当前实例时换成剩下的第一个', () {
      var snapshot = const InstancesSnapshot().upsert(record(instanceId)).upsert(record(otherInstanceId));
      expect(snapshot.currentId, otherInstanceId);
      snapshot = snapshot.upsert(record(instanceId, title: 'Renamed'));
      expect(snapshot.records.map((r) => r.title), ['Renamed', 'Notes']);
      expect(snapshot.currentId, instanceId);
      snapshot = snapshot.without(instanceId);
      expect(snapshot.currentId, otherInstanceId);
      expect(snapshot.without(otherInstanceId).currentId, isNull);
    });
  });

  group('服务器上的偏好', () {
    test('外部图片和媒体：普通笔记的「安全加载」（proxy）存取不变；私密笔记不代取，收到 proxy 按点击后加载', () {
      final read = LibraryPreferences.fromJson({'external_media_normal': 'proxy', 'external_media_vault': 'proxy'});
      expect(read.externalMediaFor(vault: false), 'proxy');
      expect(read.externalMediaFor(vault: true), 'click');
      expect(LibraryPreferences.fromJson(read.toJson()), read);
      for (final policy in ['always', 'click', 'never']) {
        expect(LibraryPreferences(externalMediaVault: policy).externalMediaFor(vault: true), policy);
      }
    });

    test('编辑区底部留白（D46）：旧的清单、旧的实例没有这两项时开着、50%；数值收成 10–90 的 10 的倍数', () {
      const old = {'folder_sort': 'manual', 'note_sort': 'updated_desc'};
      final read = LibraryPreferences.fromJson(old);
      expect(read.endSpaceEnabled, isTrue);
      expect(read.endSpace, 50);
      expect(read.editorEndSpace, 50);
      final off = LibraryPreferences.fromJson({'editor_end_space_enabled': false, 'editor_end_space': 70});
      expect(off.endSpace, 70, reason: '关掉时数值留着，再打开还是它');
      expect(off.editorEndSpace, 0);
      expect(LibraryPreferences.fromJson(off.toJson()), off);
      expect([null, 'x', 0, 4, 5, 55, 91, 200, double.nan].map(normalizeEndSpace), [
        50,
        50,
        10,
        10,
        10,
        60,
        90,
        90,
        50,
      ]);
    });
  });

  group('机密', () {
    test('按实例 id 分开存；会话失效只删会话令牌；移除时全删', () async {
      final memory = MemorySecretStore();
      final store = InstanceSecretsStore(memory);
      await store.save(
        instanceId,
        const InstanceSecrets(sessionToken: 's', deviceToken: 'd', kdf: '{}', access: AccessToken('id', 'secret')),
      );
      await store.save(otherInstanceId, const InstanceSecrets(sessionToken: 'other'));
      expect(memory.values.keys, contains('instance.$instanceId.session_token'));
      final loaded = await store.load(instanceId);
      expect(loaded.accessHeaders, {'CF-Access-Client-Id': 'id', 'CF-Access-Client-Secret': 'secret'});

      await store.dropSession(instanceId);
      final dropped = await store.load(instanceId);
      expect(dropped.sessionToken, isNull);
      expect(dropped.deviceToken, 'd');
      expect(dropped.access, isNotNull);

      await store.clear(instanceId);
      expect(memory.values.keys.where((key) => key.contains(instanceId)), isEmpty);
      expect((await store.load(otherInstanceId)).sessionToken, 'other');
    });

    test('重新保存时去掉 Access 的服务令牌', () async {
      final memory = MemorySecretStore();
      final store = InstanceSecretsStore(memory);
      await store.save(instanceId, const InstanceSecrets(sessionToken: 's', access: AccessToken('id', 'secret')));
      await store.save(instanceId, const InstanceSecrets(sessionToken: 's2'));
      expect((await store.load(instanceId)).access, isNull);
    });
  });

  group('版本', () {
    test('App 的版本和 pubspec.yaml 一致', () {
      final pubspec = File('pubspec.yaml').readAsStringSync();
      final version = RegExp(r'^version: ([^+\s]+)', multiLine: true).firstMatch(pubspec)!.group(1);
      expect(appVersion, version);
    });

    test('同一次提交里的 App 和服务端能一起用：App 不低于服务端要求的，服务端不低于 App 要求的', () {
      final source = File('../server/src/version.ts').readAsStringSync();
      String constant(String name) => RegExp("$name = '([^']+)'").firstMatch(source)!.group(1)!;
      expect(compareVersions(appVersion, constant('MIN_CLIENT_VERSION')), greaterThanOrEqualTo(0));
      expect(compareVersions(constant('SERVER_VERSION'), minServerVersion), greaterThanOrEqualTo(0));
    });

    test('语义化版本的比较', () {
      expect(compareVersions('0.1.0', '0.1.0'), 0);
      expect(compareVersions('0.1.0', '0.2.0'), lessThan(0));
      expect(compareVersions('1.10.0', '1.9.9'), greaterThan(0));
      expect(compareVersions('1.0.0-rc.1', '1.0.0'), lessThan(0));
      expect(compareVersions('1.0.0-rc.2', '1.0.0-rc.10'), lessThan(0));
      expect(compareVersions('1.0.0-alpha', '1.0.0-beta'), lessThan(0));
      expect(compareVersions('1.0.0+5', '1.0.0+9'), 0);
      expect(compareVersions('1.0', '1.0.0'), 0);
    });
  });

  test('设备名：厂商加型号，型号已经带厂商时不重复，太长时截断', () {
    expect(composeDeviceName('Google', 'Pixel 9', fallback: 'Android'), 'Google Pixel 9');
    expect(composeDeviceName('samsung', 'SM-S9180', fallback: 'Android'), 'Samsung SM-S9180');
    expect(composeDeviceName('Xiaomi', 'Xiaomi 14', fallback: 'Android'), 'Xiaomi 14');
    expect(composeDeviceName('', '', fallback: 'Android'), 'Android');
    expect(composeDeviceName('A', 'x' * 200, fallback: 'Android').length, 100);
  });

  test('人机验证页面的消息：令牌、已关掉、出错；认不出的不理', () {
    final errors = <String>[];
    void onError(String reason, String? code) => errors.add('$reason:$code');
    expect((parseTurnstileMessage('{"type":"token","token":"abc"}', onError) as TurnstilePassed).token, 'abc');
    expect(parseTurnstileMessage('{"type":"disabled"}', onError), isA<TurnstileNotNeeded>());
    expect(parseTurnstileMessage('{"type":"error","reason":"widget","code":"300030"}', onError), isNull);
    expect(errors, ['widget:300030']);
    expect(parseTurnstileMessage('{"type":"token","token":""}', onError), isNull);
    expect(parseTurnstileMessage('{"type":"token","token":"${'x' * 2049}"}', onError), isNull);
    expect(parseTurnstileMessage('not json', onError), isNull);
    expect(parseTurnstileMessage('[1]', onError), isNull);
  });
}
