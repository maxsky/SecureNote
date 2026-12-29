// 检查更新（docs/15-mobile-client.md 第 9 节，D57）：由当前实例到 GitHub 的发布页查，App 只连自己的实例。
// 打开 App 时离上次检查满 7 天（或 30 天）才查，没有后台定时；设置 · 关于里可以立即查、可以关掉。
// 装着测试版时测试版、正式版都给，装着正式版时只给正式版。下载和安装在平台那一侧（core/platform/update_platform.dart）。
import 'package:clock/clock.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';

import '../../core/app_info.dart';
import '../../core/platform/update_platform.dart';
import '../../core/theme/theme_providers.dart';
import '../../data/settings/app_settings.dart';
import '../instances/instance_api.dart';
import '../instances/instances_controller.dart';

part 'app_update.g.dart';

/// 装着的版本。测试里换成别的
@Riverpod(keepAlive: true)
String installedVersion(Ref ref) => appVersion;

sealed class UpdateCheck {
  const UpdateCheck();
}

/// 有比装着的新的版本
class UpdateFound extends UpdateCheck {
  const UpdateFound(this.release);

  final AppRelease release;
}

class UpdateNone extends UpdateCheck {
  const UpdateNone();
}

/// 有新版本，但它要的 Android 比这台手机的高
class UpdateNeedsNewerAndroid extends UpdateCheck {
  const UpdateNeedsNewerAndroid(this.version);

  final String version;
}

enum UpdateCheckProblem { needsLogin, instanceTooOld, unreachable, unavailable }

class UpdateCheckFailed extends UpdateCheck {
  const UpdateCheckFailed(this.problem);

  final UpdateCheckProblem problem;
}

/// 多久自动检查一次（天），0 是关闭。只在这台手机上
@Riverpod(keepAlive: true)
class UpdateCheckDays extends _$UpdateCheckDays {
  @override
  int build() => ref.watch(initialAppSettingsProvider).updateCheckDays;

  Future<void> set(int days) async {
    state = days;
    await saveSettings(ref, (settings) => settings.copyWith(updateCheckDays: days));
  }
}

Future<void> saveSettings(Ref ref, AppSettings Function(AppSettings settings) change) async {
  final store = ref.read(appSettingsStoreProvider);
  if (store == null) return;
  await store.save(change(await store.load()));
}

/// 检查更新。状态是「正在查」
@Riverpod(keepAlive: true)
class UpdateChecker extends _$UpdateChecker {
  /// 自动检查没查成时，App 一直开着的话隔这么久再试
  static const retryAfter = Duration(days: 1);

  late DateTime? _lastCheck = ref.read(initialAppSettingsProvider).updateLastCheck;
  late String? _dismissed = ref.read(initialAppSettingsProvider).updateDismissed;
  DateTime? _triedAt;

  @override
  bool build() => false;

  /// 打开 App、回到前台时调：到时间了才查。返回要提示的版本；没有、没查成、取消过的都是 null
  Future<AppRelease?> checkIfDue() async {
    final days = ref.read(updateCheckDaysProvider);
    if (days == 0 || state || ref.read(instancesProvider).current == null) return null;
    final now = clock.now();
    // 时间在将来（手机的时间往回调过）的不算数
    bool within(DateTime? at, Duration span) => at != null && !at.isAfter(now) && now.difference(at) < span;
    if (within(_lastCheck, Duration(days: days)) || within(_triedAt, retryAfter)) return null;
    _triedAt = now;
    return switch (await check()) {
      UpdateFound(:final release) when release.version != _dismissed => release,
      _ => null,
    };
  }

  /// 立即检查
  Future<UpdateCheck> check() async {
    state = true;
    try {
      final installed = ref.read(installedVersionProvider);
      final channel = installed.contains('-') ? GetAppUpdateChannel.beta : GetAppUpdateChannel.stable;
      final answer = await ref.read(instanceApiProvider)((api) => api.appUpdate.getAppUpdate(channel: channel));
      _lastCheck = clock.now();
      await saveSettings(ref, (settings) => settings.copyWith(updateLastCheck: _lastCheck));
      final release = answer.release;
      if (release == null || compareVersions(release.version, installed) <= 0) return const UpdateNone();
      if (release.minSdk > await ref.read(updatePlatformProvider).sdk()) {
        return UpdateNeedsNewerAndroid(release.version);
      }
      return UpdateFound(release);
    } on NoSessionException {
      return const UpdateCheckFailed(UpdateCheckProblem.needsLogin);
    } on ApiException catch (error) {
      return UpdateCheckFailed(switch (error) {
        ApiException(kind: ApiFailureKind.unauthenticated) => UpdateCheckProblem.needsLogin,
        ApiException(kind: ApiFailureKind.network) => UpdateCheckProblem.unreachable,
        // 旧的实例没有这个接口
        ApiException(status: 404) => UpdateCheckProblem.instanceTooOld,
        _ => UpdateCheckProblem.unavailable,
      });
    } finally {
      state = false;
    }
  }

  /// 点了「取消」：这个版本不再自动提示
  Future<void> dismiss(String version) async {
    _dismissed = version;
    await saveSettings(ref, (settings) => settings.copyWith(updateDismissed: version));
  }
}

/// 下载到哪了
@Riverpod(keepAlive: true)
class UpdateDownload extends _$UpdateDownload {
  @override
  UpdateProgress build() {
    _attach();
    return const UpdateProgress();
  }

  Future<void> _attach() async {
    final current = await ref.read(updatePlatformProvider).attach((progress) {
      if (ref.mounted) state = progress;
    });
    if (ref.mounted) state = current;
  }

  /// 从当前实例下载 [release]。没有登录时抛 [NoSessionException]
  Future<void> start(AppRelease release, Map<String, String> texts) async {
    final record = ref.read(instancesProvider).current;
    if (record == null || record.needsLogin) throw const NoSessionException();
    final secrets = await ref.read(instanceSecretsProvider).load(record.id);
    final token = secrets.sessionToken;
    if (token == null) throw const NoSessionException();
    await ref
        .read(updatePlatformProvider)
        .start(
          UpdateDownloadRequest(
            url: '${record.origin}/api/v1/app-update/${Uri.encodeComponent(release.tag)}/apk',
            headers: {'Authorization': 'Bearer $token', ...secrets.accessHeaders},
            version: release.version,
            size: release.size,
            sha256: release.sha256,
            texts: texts,
          ),
        );
  }

  Future<void> cancel() => ref.read(updatePlatformProvider).cancel();

  Future<void> install() => ref.read(updatePlatformProvider).install();
}
