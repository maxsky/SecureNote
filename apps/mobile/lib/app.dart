// App 的根部件：主题、界面语言、路由、屏幕底部系统栏的样式、应用锁的门、私密页面的保护、root 提示。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/platform/system_bars.dart';
import 'core/platform/upload_keep_alive.dart';
import 'core/router/router.dart';
import 'core/theme/app_theme.dart';
import 'core/theme/theme_providers.dart';
import 'domain/instances/instances_controller.dart';
import 'domain/sync/local_data.dart';
import 'features/device/root_warning.dart';
import 'features/update/update_prompt.dart';
import 'features/lock/app_lock_gate.dart';
import 'features/vault/vault_guard_view.dart';
import 'l10n/app_localizations.dart';

/// 登录前的界面语言跟系统：按系统的语言列表依次找中文或英文，都没有时用英文。
/// 登录后跟当前实例在服务器上的语言偏好（instanceLocaleProvider）。
Locale resolveLocale(List<Locale>? preferred, Iterable<Locale> supported) {
  for (final locale in preferred ?? const <Locale>[]) {
    if (locale.languageCode == 'zh') return const Locale('zh');
    if (locale.languageCode == 'en') return const Locale('en');
  }
  return const Locale('en');
}

class SecureNoteApp extends ConsumerStatefulWidget {
  const SecureNoteApp({super.key});

  @override
  ConsumerState<SecureNoteApp> createState() => _SecureNoteAppState();
}

class _SecureNoteAppState extends ConsumerState<SecureNoteApp> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // 本地库的密钥只在手机解锁时可用（D44）：从启动起就听着息屏、解锁
    ref.read(localDataGuardProvider);
    // 会话失效满 7 天还没重新登录的，清掉本地库（D46）
    unawaited(ref.read(instancesProvider.notifier).purgeLapsed());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) return;
    unawaited(ref.read(instancesProvider.notifier).purgeLapsed());
    // 系统重建过界面时，新的界面不带全面屏的设置
    applySystemBars();
    // 改了壁纸配色回来，马上跟上
    ref.read(systemAccentProvider.notifier).refresh();
  }

  @override
  Widget build(BuildContext context) => CupertinoApp.router(
    debugShowCheckedModeBanner: false,
    onGenerateTitle: (context) => AppLocalizations.of(context).appTitle,
    theme: appTheme(ref.watch(primaryProvider)),
    routerConfig: ref.watch(routerProvider),
    localizationsDelegates: const [AppLocalizations.delegate, ...GlobalCupertinoLocalizations.delegates],
    supportedLocales: AppLocalizations.supportedLocales,
    locale: ref.watch(instanceLocaleProvider),
    localeListResolutionCallback: resolveLocale,
    // Cupertino 的导航栏自带的系统栏样式写死了「导航栏黑底」，页面上只有它一份时 Flutter 拿它同时管状态栏和导航栏，
    // Android 14 及以下就成了黑底。外面包一层管屏幕底部的样式：导航栏透明，图标随深浅色
    builder: (context, child) => _localizeNotices(
      context,
      AnnotatedRegion<SystemUiOverlayStyle>(
        value: SystemUiOverlayStyle(
          systemNavigationBarColor: const Color(0x00000000),
          systemNavigationBarIconBrightness: MediaQuery.platformBrightnessOf(context) == Brightness.dark
              ? Brightness.light
              : Brightness.dark,
          systemNavigationBarContrastEnforced: false,
        ),
        // 应用锁盖在导航器、提示条和弹出的面板上面；私密页面的遮罩、进入前的无障碍检查在它下面（M11 阶段 7）
        // root 提示（M13 阶段 1）：检查有了结果、应用锁解开之后，在导航器里弹一次；更新提示（D57）也一样
        child: AppLockGate(
          child: VaultGuardView(
            child: RootWarningListener(child: UpdatePromptListener(child: child!)),
          ),
        ),
      ),
    ),
  );
}

/// 上传时通知栏里的说法跟着界面语言（upload_keep_alive.dart）
Widget _localizeNotices(BuildContext context, Widget child) {
  final l10n = AppLocalizations.of(context);
  UploadNoticeTexts.channel = l10n.uploadNoticeChannel;
  UploadNoticeTexts.progress = l10n.uploadingFiles;
  return child;
}
