// 这台手机上 App 自己的设置（不分实例、不上服务器）：「跟随手机配色」、每篇 Markdown 笔记上次用的视图、
// 附件缓存的上限、Wi-Fi 下预先下载图片、应用锁、检测到 root 时提醒、验证码器直接显示验证码和下一个验证码（都默认关）、
// 在 Wi-Fi 下自动下载验证码器的图标包（默认开，2026-12-15 定的每台手机各自设）、验证码器离开多久后上锁（默认立即，D55）、
// 多久检查一次更新（默认 7 天，D57）。
// 存在 App 私有目录的 settings.json，启动时在 runApp 之前读好，首屏就是对的颜色。
import 'dart:convert';
import 'dart:io';

class AppSettings {
  const AppSettings({
    this.followSystemAccent = false,
    this.markdownViews = const {},
    this.attachmentCacheLimit = defaultAttachmentCacheLimit,
    this.prefetchImages = true,
    this.appLock = false,
    this.appLockAfter = defaultAppLockAfter,
    this.vaultLockAfter = defaultAppLockAfter,
    this.rootWarning = true,
    this.otpShowCodes = false,
    this.otpShowNext = false,
    this.otpIconDownload = true,
    this.otpLockAfter = 0,
    this.updateCheckDays = defaultUpdateCheckDays,
    this.updateLastCheck,
    this.updateDismissed,
  });

  factory AppSettings.fromJson(Map<String, Object?> json) => AppSettings(
    followSystemAccent: json['follow_system_accent'] as bool? ?? false,
    markdownViews: {
      for (final MapEntry(:key, :value) in (json['markdown_views'] as Map<String, Object?>? ?? const {}).entries)
        if (value is String) key: value,
    },
    attachmentCacheLimit: switch (json['attachment_cache_limit']) {
      final int limit when attachmentCacheLimits.contains(limit) => limit,
      _ => defaultAttachmentCacheLimit,
    },
    prefetchImages: json['prefetch_images'] as bool? ?? true,
    appLock: json['app_lock'] as bool? ?? false,
    appLockAfter: switch (json['app_lock_after']) {
      final int seconds when appLockAfters.contains(seconds) => seconds,
      _ => defaultAppLockAfter,
    },
    vaultLockAfter: switch (json['vault_lock_after']) {
      final int seconds when appLockAfters.contains(seconds) => seconds,
      _ => defaultAppLockAfter,
    },
    rootWarning: json['root_warning'] as bool? ?? true,
    otpShowCodes: json['otp_show_codes'] as bool? ?? false,
    otpShowNext: json['otp_show_next'] as bool? ?? false,
    otpIconDownload: json['otp_icon_download'] as bool? ?? true,
    otpLockAfter: switch (json['otp_lock_after']) {
      final int seconds when otpLockAfters.contains(seconds) => seconds,
      _ => 0,
    },
    updateCheckDays: switch (json['update_check_days']) {
      final int days when updateCheckIntervals.contains(days) => days,
      _ => defaultUpdateCheckDays,
    },
    updateLastCheck: switch (json['update_last_check']) {
      final int at => DateTime.fromMillisecondsSinceEpoch(at),
      _ => null,
    },
    updateDismissed: json['update_dismissed'] as String?,
  );

  /// 跟随手机配色，默认关（docs/15-mobile-client.md 第 2.1 节）
  final bool followSystemAccent;

  /// 每篇 Markdown 笔记上次编辑时用的视图（source / preview），和 Web 一样记在这台设备上。
  /// 只留最近的 [maxMarkdownViews] 篇（按记下的先后，新的在后）
  final Map<String, String> markdownViews;

  static const maxMarkdownViews = 200;

  /// 附件缓存的上限（每个实例各算各的），默认 1 GB（docs/15-mobile-client.md 第 4.4 节）
  final int attachmentCacheLimit;

  /// Wi-Fi（不计流量的网络）下同步之后预先下载图片，断网时也能看。默认开
  final bool prefetchImages;

  /// 应用锁，默认关（docs/15-mobile-client.md 第 6 节）：整个 App 一个，不分实例
  final bool appLock;

  /// 离开 App 多久（秒）之后回来要验证，默认 1 分钟
  final int appLockAfter;

  static const defaultAppLockAfter = 60;

  /// 私密笔记本：离开 App 多久（秒）就上锁，默认 1 分钟，可选的和应用锁一样（docs/15-mobile-client.md 第 6.2 节）。
  /// 按实例分的不需要：同一时刻只有当前实例的私密笔记本能解锁
  final int vaultLockAfter;

  /// 检测到 root 时，每次启动 App 提醒一次，默认开（docs/05-threat-model.md 第 8.6 节）
  final bool rootWarning;

  /// 验证码器的列表直接显示验证码，默认关：关着时点一下那一行就显示并复制，30 秒后藏起来（2026-12-11 定的）
  final bool otpShowCodes;

  /// 验证码器显示下一个周期的验证码，默认关（很多网站现在就认它，2026-12-11 定的）
  final bool otpShowNext;

  /// 验证码器的图标包：在 Wi-Fi 下自动从实例下载（关掉时删掉已经下载的，导入的不动）
  final bool otpIconDownload;

  /// 验证码器：离开 App、息屏多久（秒）之后上锁，默认立即（D55）
  final int otpLockAfter;

  /// 打开 App 时，离上次检查更新满这么多天就再查一次，0 是不自动查（D57）
  final int updateCheckDays;

  static const defaultUpdateCheckDays = 7;
  static const updateCheckIntervals = [7, 30, 0];

  /// 上次查成的时间
  final DateTime? updateLastCheck;

  /// 在更新提示里点过「取消」的版本，不再自动提示
  final String? updateDismissed;

  /// 验证码器能选的：立即、15 秒、30 秒、1 分钟、5 分钟
  static const otpLockAfters = [0, 15, 30, 60, 300];

  /// 设置里能选的：立即、1、5、15 分钟
  static const appLockAfters = [0, 60, 300, 900];

  static const _mb = 1024 * 1024;
  static const defaultAttachmentCacheLimit = 1024 * _mb;

  /// 设置里能选的上限
  static const attachmentCacheLimits = [256 * _mb, 512 * _mb, 1024 * _mb, 2048 * _mb, 5120 * _mb];

  Map<String, Object?> toJson() => {
    'follow_system_accent': followSystemAccent,
    'markdown_views': markdownViews,
    'attachment_cache_limit': attachmentCacheLimit,
    'prefetch_images': prefetchImages,
    'app_lock': appLock,
    'app_lock_after': appLockAfter,
    'vault_lock_after': vaultLockAfter,
    'root_warning': rootWarning,
    'otp_show_codes': otpShowCodes,
    'otp_show_next': otpShowNext,
    'otp_icon_download': otpIconDownload,
    'otp_lock_after': otpLockAfter,
    'update_check_days': updateCheckDays,
    'update_last_check': ?updateLastCheck?.millisecondsSinceEpoch,
    'update_dismissed': ?updateDismissed,
  };

  AppSettings copyWith({
    bool? followSystemAccent,
    Map<String, String>? markdownViews,
    int? attachmentCacheLimit,
    bool? prefetchImages,
    bool? appLock,
    int? appLockAfter,
    int? vaultLockAfter,
    bool? rootWarning,
    bool? otpShowCodes,
    bool? otpShowNext,
    bool? otpIconDownload,
    int? otpLockAfter,
    int? updateCheckDays,
    DateTime? updateLastCheck,
    String? updateDismissed,
  }) => AppSettings(
    followSystemAccent: followSystemAccent ?? this.followSystemAccent,
    markdownViews: markdownViews ?? this.markdownViews,
    attachmentCacheLimit: attachmentCacheLimit ?? this.attachmentCacheLimit,
    prefetchImages: prefetchImages ?? this.prefetchImages,
    appLock: appLock ?? this.appLock,
    appLockAfter: appLockAfter ?? this.appLockAfter,
    vaultLockAfter: vaultLockAfter ?? this.vaultLockAfter,
    rootWarning: rootWarning ?? this.rootWarning,
    otpShowCodes: otpShowCodes ?? this.otpShowCodes,
    otpShowNext: otpShowNext ?? this.otpShowNext,
    otpIconDownload: otpIconDownload ?? this.otpIconDownload,
    otpLockAfter: otpLockAfter ?? this.otpLockAfter,
    updateCheckDays: updateCheckDays ?? this.updateCheckDays,
    updateLastCheck: updateLastCheck ?? this.updateLastCheck,
    updateDismissed: updateDismissed ?? this.updateDismissed,
  );
}

class AppSettingsStore {
  AppSettingsStore(this.root);

  /// App 的私有目录（和实例的清单在一起）
  final Directory root;

  File get _file => File('${root.path}/settings.json');

  /// 文件不存在或者坏了时是默认的
  Future<AppSettings> load() async {
    try {
      return AppSettings.fromJson(jsonDecode(await _file.readAsString()) as Map<String, Object?>);
    } on PathNotFoundException {
      return const AppSettings();
    } on FormatException {
      return const AppSettings();
    } on TypeError {
      return const AppSettings();
    }
  }

  /// 先写临时文件再改名
  Future<void> save(AppSettings settings) async {
    await root.create(recursive: true);
    final temp = File('${_file.path}.tmp');
    await temp.writeAsString(jsonEncode(settings.toJson()), flush: true);
    await temp.rename(_file.path);
  }
}
