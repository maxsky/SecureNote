// SecureNote 的 App（docs/15-mobile-client.md）。
import 'dart:async';
import 'dart:io';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:path_provider/path_provider.dart';
import 'package:otpward/otpward.dart' show OtpWardLicenses;

import 'app.dart';
import 'core/editor_bundle.dart';
import 'core/licenses/app_licenses.dart';
import 'core/platform/system_accent.dart';
import 'core/platform/system_bars.dart';
import 'core/theme/theme_providers.dart';
import 'data/instances/instance_store.dart';
import 'data/settings/app_settings.dart';
import 'domain/editor/editor_providers.dart';
import 'domain/instances/instances_controller.dart';
import 'domain/sync/background_sync.dart';

Future<void> main() => runSecureNote();

/// 启动 App。集成测试经 [overrides] 换掉某个设备能力（比如 root 的信号，截提醒框的图时用假的）
Future<void> runSecureNote({List<Override> overrides = const []}) async {
  WidgetsFlutterBinding.ensureInitialized();
  // 链进 OTPWard 的 Rust 包、Android 的 Maven 库、SQLite3MultipleCiphers、编辑页离线包的许可声明，
  // 和 pub 包的一起出现在设置 · 关于 · 开源许可里
  OtpWardLicenses.register();
  AppLicenses.register();
  await applySystemBars();
  // runApp 之前读好的几样，启动时不先闪一下别的：
  // 系统的取色和本机设置（第 2.1 节）、登记的实例（决定首屏是连接页还是首页）、编辑器离线包的清单（schema 版本等）
  final accent = await readSystemAccent();
  final support = await getApplicationSupportDirectory();
  final registry = InstanceRegistry(support);
  final instances = await registry.load();
  final settingsStore = AppSettingsStore(support);
  final settings = await settingsStore.load();
  final editorManifest = await readEditorManifest();
  // 后台定时同步（第 7 节）。登记失败不影响前台使用
  try {
    await scheduleBackgroundSync();
  } catch (_) {}
  runApp(
    ProviderScope(
      overrides: [
        initialAccentProvider.overrideWithValue(accent),
        appSettingsStoreProvider.overrideWithValue(settingsStore),
        initialAppSettingsProvider.overrideWithValue(settings),
        instanceRegistryProvider.overrideWithValue(registry),
        initialInstancesProvider.overrideWithValue(instances),
        bundledEditorSchemaProvider.overrideWithValue(editorManifest?.schemaVersion ?? 0),
        editorManifestProvider.overrideWithValue(editorManifest),
        ...overrides,
      ],
      child: const SecureNoteApp(),
    ),
  );
  unawaited(_clearOpenedCopies());
}

/// 上次打开附件时交给别的 App 的副本（缓存目录 open/，attachment_actions.dart，普通的在 open/files/，私密的在 open/vault/）、
/// 附件加密前的暂存（attachment-scratch/、vault-scratch/）：启动时删掉。上次可能在私密笔记本开着时、手机锁上之前被系统结束，
/// 来不及走上锁的清理。
///
/// 选择器留下的副本也删（2026-12-08 安全自查）：一次选了好几个文件、逐个加密的途中 App 被结束时，还没处理的那些
/// 明文副本留在缓存目录里——file_picker 的 file_picker/、相册选择器每次建的 `<uuid>/`、自己复制的 picked-*。
/// 启动时不会有正在进行的选择：选的途中进程被结束，选择器也是在 App 重新起来之后才交回文件
Future<void> _clearOpenedCopies() async {
  final temp = await getTemporaryDirectory();
  for (final name in ['open', 'attachment-scratch', 'vault-scratch', 'file_picker']) {
    try {
      final dir = Directory('${temp.path}/$name');
      if (await dir.exists()) await dir.delete(recursive: true);
    } catch (_) {}
  }
  final uuid = RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', caseSensitive: false);
  try {
    await for (final entry in temp.list(followLinks: false)) {
      final name = entry.uri.pathSegments.where((part) => part.isNotEmpty).last;
      if (entry is File && name.startsWith('picked-') || entry is Directory && uuid.hasMatch(name)) {
        await entry.delete(recursive: true);
      }
    }
  } catch (_) {}
}
