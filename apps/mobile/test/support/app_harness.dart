// 部件测试共用的：把 App 接在假的实例、内存里的清单、机密和本地库上跑起来。
import 'dart:async';
import 'dart:io';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/attachments/vault_attachments.dart';
import 'package:securenote/domain/device/root_check.dart';
import 'package:securenote/app.dart';
import 'package:securenote/core/platform/collator.dart';
import 'package:securenote/core/platform/device_auth.dart';
import 'package:securenote/core/platform/accessibility.dart';
import 'package:securenote/core/platform/window_guard.dart';
import 'package:securenote/core/platform/system_accent.dart';
import 'package:securenote/core/platform/share_platform.dart';
import 'package:securenote/core/platform/system_share.dart';
import 'package:securenote/core/platform/update_platform.dart';
import 'package:securenote/core/platform/upload_keep_alive.dart';
import 'package:securenote/core/platform/otp_platform.dart';
import 'package:securenote/core/platform/vault_key.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/data/settings/app_settings.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/instances/connect_service.dart';
import 'package:securenote/domain/instances/instances_controller.dart';
import 'package:securenote/domain/library/library_providers.dart';
import 'package:securenote/domain/sync/local_data.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/core/theme/theme_providers.dart';
import 'package:securenote/domain/otp/icons/icon_store.dart';
import 'package:securenote/domain/otp/icons/otp_icons.dart' show otpIconStoreProvider;
import 'package:securenote/domain/otp/otp_ward.dart';
import 'package:securenote/domain/vault/recovery_file.dart';
import 'package:securenote/domain/vault/vault_session.dart';
import 'package:sn_crypto/sn_crypto.dart' show SnCrypto;
import 'package:sn_store/sn_store.dart';
import 'package:sn_store/testing.dart' show suspendableMemoryStore;

import 'fake_attachments.dart';
import 'fake_device_keystore.dart';
import 'fake_guard.dart';
import 'fake_editor.dart';
import 'fake_instance.dart';
import 'fake_otp.dart';
import 'fake_root_signals.dart';
import 'fake_share.dart';
import 'fake_update.dart';
import 'fake_vault.dart';
import 'fake_vault_key.dart';

/// 清单只放在内存里：部件测试的假时钟下真实的文件读写不会完成
class MemoryRegistry extends InstanceRegistry {
  MemoryRegistry([this.saved = const InstancesSnapshot()]) : super(Directory('/nonexistent'));

  InstancesSnapshot saved;
  final dirs = <String>{};

  @override
  Future<InstancesSnapshot> load() async => saved;

  @override
  Future<void> save(InstancesSnapshot snapshot) async => saved = snapshot;

  @override
  Future<void> createInstanceDir(String id) async => dirs.add(id);

  @override
  Future<void> deleteInstanceDir(String id) async => dirs.remove(id);

  Directory? _temp;

  /// 附件的文件放在临时目录里（用同步的方式建，假时钟下也能用），测试结束时删掉
  @override
  Directory instanceDir(String id) {
    _temp ??= Directory.systemTemp.createTempSync('sn-widget-');
    return Directory('${_temp!.path}/$id');
  }

  void dispose() {
    if (_temp?.existsSync() ?? false) _temp!.deleteSync(recursive: true);
  }
}

/// 验证身份（应用锁、放开截屏、无障碍检查之后的验证）：按 [outcomes] 的顺序回，用完了一律通过。
/// [prompts] 是弹过的指纹框的标题。只认指纹的另按 [biometricOutcomes] 回，[biometricPrompts] 记下弹过的文字
class FakeDeviceAuth implements DeviceAuth {
  /// 手机设了锁屏密码
  bool secure = true;

  /// 录了指纹
  bool biometrics = true;
  final outcomes = <AuthOutcome>[];
  final prompts = <String>[];
  final biometricOutcomes = <AuthOutcome>[];
  final biometricPrompts = <AuthTexts>[];

  /// 给了时，指纹框一直开着，直到它完成（测试里在这期间切走、回来）
  Completer<AuthOutcome>? hold;

  @override
  Future<bool> available() async => secure;

  @override
  Future<AuthOutcome> authenticate(AuthTexts texts) async {
    prompts.add(texts.title);
    if (hold case final hold?) return hold.future;
    if (!secure) return AuthOutcome.noCredentials;
    return outcomes.isEmpty ? AuthOutcome.ok : outcomes.removeAt(0);
  }

  @override
  Future<bool> hasBiometrics() async => biometrics;

  @override
  Future<AuthOutcome> verifyBiometric(AuthTexts texts) async {
    biometricPrompts.add(texts);
    if (!biometrics) return AuthOutcome.noCredentials;
    return biometricOutcomes.isEmpty ? AuthOutcome.ok : biometricOutcomes.removeAt(0);
  }
}

class Harness {
  Harness({
    FakeInstance? server,
    InstancesSnapshot initial = const InstancesSnapshot(),
    this.settings = const AppSettings(),
    this.crypto,
  }) : server = server ?? healthyInstance(),
       registry = MemoryRegistry(initial);

  /// libsodium（私密笔记本的测试要用；在 setUpAll 里加载好，假时钟下加载不完）
  final SnCrypto? crypto;

  /// 存成的文本文件（恢复密钥单）：文件名和内容
  final savedFiles = <String, String>{};

  /// 启动时读到的本机设置
  final AppSettings settings;

  /// 验证身份（应用锁）
  final auth = FakeDeviceAuth();

  /// 窗口的保护、无障碍服务（私密页面的保护用，假的）
  final window = FakeWindow();
  final a11y = FakeAccessibility();

  /// 指纹解锁私密笔记本的 Keystore 密钥（假的）
  final vaultKey = FakeVaultKey();

  /// 包住本地库密钥的 Keystore、手机锁没锁（假的，D44）
  final keystore = FakeDeviceKeystore();

  /// root 的信号（假的，M13 阶段 1）：默认什么都没找到
  final root = FakeRootSignals();

  /// 验证码器（M13 阶段 6）：假的 OTPWard 和平台那一侧（Keystore、剪贴板、新建文件）
  final otpWard = FakeOtpWard();
  late final otp = FakeOtpPlatform(otpWard);

  final FakeInstance server;
  final MemoryRegistry registry;
  final secrets = MemorySecretStore();

  /// 打开过本地库的实例，和打开的库（测试里直接往库里放数据、查结果）
  final opened = <String>[];
  final stores = <String, StoreDatabase>{};

  /// 删过本地库的实例（登出）
  final erased = <String>[];

  /// 选文件、取信息、交给系统打开（假的）
  final attachments = FakeAttachmentPlatform();

  /// 验证码器的图标包放在这里（M13 阶段 7 第 7 步）。真的文件读写，测试里用 runAsync 等它（settleIcons）
  final iconsDir = Directory.systemTemp.createTempSync('sn-icons-');

  /// 交给系统分享面板的文字（「发送给…」）
  final shared = <String>[];

  /// 别的 App 分享来的内容（M12 阶段 6）、上传时让 App 活着的前台服务（假的）
  final sharing = FakeSharePlatform();
  final keepAlive = FakeUploadKeepAlive();

  /// 更新 App：下载、安装（假的，D57）
  final update = FakeUpdatePlatform();
  late ProviderContainer container;
}

SnCrypto? _sharedCrypto;

Future<Harness> pumpApp(
  WidgetTester tester, {
  Locale locale = const Locale('zh', 'CN'),
  AccentColors? accent,
  Harness? harness,
  FakeEditorRuntime? editor,
}) async {
  final h = harness ?? Harness();
  // 缓存里的普通附件是加密的（M12 阶段 5），每个测试都要 libsodium：没给的用一份共用的（假时钟下加载不完，用真的异步加载）
  final crypto = h.crypto ?? (_sharedCrypto ??= await tester.runAsync(SnCrypto.init));
  // App 在前台（部件测试里一开始没有生命周期，上一条测试改过的也不会还原；应用锁回到前台时才弹指纹框）
  tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
  tester.platformDispatcher.localesTestValue = [locale];
  addTearDown(tester.platformDispatcher.clearLocalesTestValue);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        initialAccentProvider.overrideWithValue(accent),
        initialAppSettingsProvider.overrideWithValue(h.settings),
        deviceAuthProvider.overrideWithValue(h.auth),
        windowPlatformProvider.overrideWithValue(h.window),
        accessibilityPlatformProvider.overrideWithValue(h.a11y),
        vaultKeyPlatformProvider.overrideWithValue(h.vaultKey),
        otpWardProvider.overrideWithValue(h.otpWard),
        otpPlatformProvider.overrideWithValue(h.otp),
        instanceRegistryProvider.overrideWithValue(h.registry),
        initialInstancesProvider.overrideWithValue(h.registry.saved),
        secretStoreProvider.overrideWithValue(h.secrets),
        instanceSecretsProvider.overrideWithValue(InstanceSecretsStore(h.secrets)),
        // 包住本地库密钥的 Keystore、手机锁没锁（D44）
        deviceKeystoreProvider.overrideWithValue(h.keystore),
        rootSignalSourceProvider.overrideWithValue(h.root),
        deviceNameProvider.overrideWith((ref) async => 'Test Phone'),
        connectServiceProvider.overrideWithValue(
          ConnectService(deriveLoginAuth: fakeDerive, bundledEditorSchema: 3, adapter: h.server),
        ),
        // 本地库在内存里（真实的文件读写在部件测试的假时钟下不会完成），接口走假的网络层
        storeOpenerProvider.overrideWithValue((id) async {
          h.opened.add(id);
          // 连接可以关掉、再打开（手机锁着时关库，D44）
          return h.stores[id] = suspendableMemoryStore();
        }),
        storeEraserProvider.overrideWithValue((id) async {
          await InstanceSecretsStore(h.secrets).dropDatabase(id);
          h.erased.add(id);
        }),
        httpAdapterProvider.overrideWithValue(h.server),
        bundledEditorSchemaProvider.overrideWithValue(3),
        // 部件测试里没有平台那一侧：按名称排序的通道不会回话，换成退回的比较规则（小写的 UTF-8）
        nameCollatorProvider.overrideWithValue(NameCollator(keys: (_) async => null)),
        // 部件测试里没有 WebView：编辑页用假的（不给时是「系统 WebView 太旧」，只显示纯文本）
        editorManifestProvider.overrideWithValue(testManifest),
        editorEngineProvider.overrideWith(() => FakeEditorEngine(editor)),
        // 附件：选择器、取信息、交给系统打开都是假的；交出去的副本放在临时目录
        attachmentPlatformProvider.overrideWithValue(h.attachments),
        otpIconStoreProvider.overrideWithValue(OtpIconStore(h.iconsDir)),
        attachmentOpenDirProvider.overrideWith((ref) async => Directory('${h.attachments.dir.path}/open')),
        vaultScratchDirProvider.overrideWith((ref) async => Directory('${h.attachments.dir.path}/vault-scratch')),
        attachmentScratchDirProvider.overrideWith((ref) async => Directory('${h.attachments.dir.path}/scratch')),
        systemShareProvider.overrideWithValue((text) async => h.shared.add(text)),
        sharePlatformProvider.overrideWithValue(h.sharing),
        uploadKeepAliveProvider.overrideWithValue(h.keepAlive),
        updatePlatformProvider.overrideWithValue(h.update),
        // 私密笔记本：真的加解密，二级密码的派生换成快的；恢复密钥单「存成文件」记在 savedFiles 里
        snCryptoProvider.overrideWith((ref) async => crypto!),
        if (h.crypto case final crypto?) vaultPasswordDeriverProvider.overrideWithValue(fastVaultDerive(crypto)),
        textFileSaverProvider.overrideWithValue((name, text) async {
          h.savedFiles[name] = text;
          return true;
        }),
      ],
      child: const SecureNoteApp(),
    ),
  );
  await tester.pumpAndSettle();
  h.container = ProviderScope.containerOf(tester.element(find.byType(CupertinoPageScaffold).first));
  // 测试结束前先拆掉界面：关本地库、取消同步的定时器时留下的零延时定时器要在检查之前走完
  addTearDown(() async {
    await tester.pumpWidget(const SizedBox());
    h.registry.dispose();
    h.attachments.dispose();
    // 提示条两秒后消失
    await tester.pump(const Duration(seconds: 3));
  });
  return h;
}

InstanceRecord record(
  String id,
  String title, {
  bool needsLogin = false,
  LibraryPreferences preferences = const LibraryPreferences(),
}) => InstanceRecord(
  id: id,
  origin: id == instanceId ? origin : 'https://work.example.com',
  title: title,
  addedAt: DateTime.utc(2026, 11, 30),
  preferences: preferences,
  needsLogin: needsLogin,
);

Future<void> tapKey(WidgetTester tester, String key) async {
  await tester.ensureVisible(find.byKey(Key(key)));
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

/// 进私密笔记本（D53）：在笔记首页点导航栏左边的盾牌（「私密笔记本」）。不在笔记首页时先回去：切到「笔记」标签，
/// 里面开着别的页面（文件夹、私密笔记本）就再点一下「笔记」回到首页
Future<void> openVault(WidgetTester tester) async {
  final entry = find.byKey(const Key('library-vault'));
  if (entry.evaluate().isEmpty) await tapKey(tester, 'tab-notes');
  if (entry.evaluate().isEmpty) await tapKey(tester, 'tab-notes');
  await tapKey(tester, 'library-vault');
}

/// 进设置的某一页（D54）：切到「设置」回到最上一层，点 [section] 那一行（preferences、security、otp、sync、shares、about）
Future<void> openSettings(WidgetTester tester, String section) async {
  final entry = find.byKey(Key('settings-section-$section'));
  await tapKey(tester, 'tab-settings');
  if (entry.evaluate().isEmpty) await tapKey(tester, 'tab-settings');
  await scrollAndTap(tester, 'settings-section-$section');
}

/// 点一个还没建出来的（按需建的长页面下面的）：先滚到它，停在屏幕中间（别在底部的标签栏下面）再点
Future<void> scrollAndTap(WidgetTester tester, String key) async {
  final target = find.byKey(Key(key));
  await tester.scrollUntilVisible(target, 200, scrollable: find.byType(Scrollable).first);
  await Scrollable.ensureVisible(tester.element(target), alignment: 0.5);
  await tester.pumpAndSettle();
  await tester.tap(target);
  await tester.pumpAndSettle();
}

/// 从首页的「更多」打开实例列表
Future<void> openInstances(WidgetTester tester) async {
  await tapKey(tester, 'library-more');
  await tapKey(tester, 'library-instances');
}
