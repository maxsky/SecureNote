// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Chinese (`zh`).
class AppLocalizationsZh extends AppLocalizations {
  AppLocalizationsZh([String locale = 'zh']) : super(locale);

  @override
  String get appTitle => 'SecureNote';

  @override
  String get ok => '好';

  @override
  String get cancel => '取消';

  @override
  String waitMinutes(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count 分钟');
    return '$_temp0';
  }

  @override
  String waitHours(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count 小时');
    return '$_temp0';
  }

  @override
  String get connectTitle => '连接实例';

  @override
  String get connectIntro => '连接你部署的 SecureNote 实例后，笔记同步到本机，断网也能看、能写。';

  @override
  String get connectAddressLabel => '实例地址';

  @override
  String get connectAddressPlaceholder => 'note.example.com';

  @override
  String get connectAddressFooter => '和在浏览器里打开的地址一样。';

  @override
  String get connectAdvanced => '高级';

  @override
  String get connectAccessHeader => 'Cloudflare Access 服务令牌';

  @override
  String get connectAccessClientId => 'Client ID';

  @override
  String get connectAccessClientSecret => 'Client Secret';

  @override
  String get connectAccessFooter => '实例前加了 Cloudflare Access 才要填：在 Zero Trust 里建服务令牌，并在应用策略里放行。';

  @override
  String get connectAccessHelp => '如何获取';

  @override
  String get connectAccessIncomplete => 'Client ID 和 Client Secret 要一起填。';

  @override
  String get connectNext => '下一步';

  @override
  String get connectChecking => '正在连接…';

  @override
  String get probeInvalidAddress => '地址写得不对。';

  @override
  String get probeInsecure => '要用 https 开头的地址。';

  @override
  String get probeUnreachable => '连接失败，请检查地址和网络。';

  @override
  String get probeNotSecureNote => '这个地址上不是 SecureNote 实例。';

  @override
  String get probeAccessRequired => '这个实例前面有 Cloudflare Access，请在「高级」里填写服务令牌。';

  @override
  String get probeAccessRejected => 'Cloudflare Access 没有放行这个服务令牌，请检查令牌和应用策略。';

  @override
  String get probeUnclaimed => '这个实例还没有认领，请先在浏览器里打开它完成认领。';

  @override
  String get probeUnavailable => '实例暂时出错，请稍后再试。';

  @override
  String get probeAppTooOld => '这个实例需要更新版本的 App，请先更新 App。';

  @override
  String get probeServerTooOld => '这个实例的版本太旧，App 用不了。请先把实例更新到最新版本。';

  @override
  String get probeAlreadyAdded => '这个实例已经添加过了。';

  @override
  String get probeInstanceChanged => '这个地址已换成另一个实例，请先移除，再重新添加。';

  @override
  String get loginTitle => '登录';

  @override
  String get loginPasswordLabel => '主密码';

  @override
  String get loginPasswordPlaceholder => '输入主密码';

  @override
  String get loginFooter => '主密码只在这台手机上用来算出登录凭据，不会发给服务器。';

  @override
  String get loginPasswordRequired => '请输入主密码。';

  @override
  String get loginSubmit => '登录';

  @override
  String get loginSigningIn => '正在登录…';

  @override
  String get loginWrongPassword => '主密码不正确。';

  @override
  String get loginTurnstileRequired => '实例刚开启了人机验证，请再登录一次。';

  @override
  String get loginTurnstileFailed => '人机验证没有通过，请再登录一次。';

  @override
  String get loginTurnstileUnavailable => '暂时无法完成人机验证，请稍后再试。';

  @override
  String loginLockedOut(String wait) {
    return '失败次数太多，请 $wait后再试。';
  }

  @override
  String loginDisabled(String wait) {
    return '今天的密码登录已暂停，$wait后恢复。已经登录的设备不受影响。';
  }

  @override
  String get loginRateLimited => '操作太频繁，请稍后再试。';

  @override
  String get loginBadKdf => '服务器给的密钥派生参数不安全或者不支持，已停止。请确认连接的是自己的实例。';

  @override
  String get loginFailed => '登录没有成功，请稍后再试。';

  @override
  String get turnstileTitle => '人机验证';

  @override
  String get turnstileIntro => '这个实例开启了人机验证。通常几秒钟就会自动通过，有时要点一下。';

  @override
  String get turnstileSlow => '还没通过？请更新「Android System WebView」后重试，或在 Web 的设置里关掉人机验证。';

  @override
  String turnstileSlowOldWebView(String version) {
    return '还没通过？本机 WebView（$version）可能太旧，请更新「Android System WebView」后重试，或在 Web 的设置里关掉人机验证。';
  }

  @override
  String get turnstileLoadFailed => '人机验证没有加载出来，请检查网络后重试。';

  @override
  String get turnstileOldServer => '实例版本太旧，不支持在 App 里做人机验证。请升级实例，或在 Web 的设置里关掉人机验证。';

  @override
  String get turnstileRetry => '重试';

  @override
  String get instancesTitle => '实例';

  @override
  String get instancesAdd => '添加实例';

  @override
  String get instancesCurrent => '当前';

  @override
  String get instancesNeedsLogin => '要重新登录';

  @override
  String get instancesRemove => '移除';

  @override
  String instancesRemoveTitle(String title) {
    return '移除「$title」？';
  }

  @override
  String get instancesRemoveMessage => '本机上它的数据会被删除，并退出登录。服务器上的笔记不受影响。';

  @override
  String instancesRemovePending(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '有 $count 项改动未上传，移除后会丢失。');
    return '$_temp0';
  }

  @override
  String get instancesRemoveOffline => '连接服务器失败，没能退出登录。请在 Web 的「设置 · 安全 · 登录的设备」里移除本机。';

  @override
  String get instancesRemoved => '已移除';

  @override
  String get instancesServiceToken => '服务令牌';

  @override
  String get serviceTokenSet => '已设置';

  @override
  String get serviceTokenClear => '清除';

  @override
  String get serviceTokenClearTitle => '清除服务令牌？';

  @override
  String get serviceTokenCleared => '已清除';

  @override
  String get serviceTokenStillRequired => 'Cloudflare Access 还要求服务令牌，不能清除。';

  @override
  String get serviceTokenFailed => '没有保存成功，请稍后再试。';

  @override
  String homeNeedsLogin(String until) {
    return '登录已失效，点这里重新登录。本机笔记保留到 $until。';
  }

  @override
  String get homeNeedsLoginCleared => '登录已失效，本机笔记已清除。点这里重新登录。';

  @override
  String get homeSyncOffline => '连接服务器失败，改动已存在本机';

  @override
  String get homeSyncFailed => '同步出错了，稍后会再试';

  @override
  String get homeLockScreenRemoved => '手机没有锁屏密码，「只在手机解锁时打开」暂不生效，设回锁屏密码后自动恢复。';

  @override
  String get homeSyncPaused => '服务器今天的请求额度用完了，明天再同步';

  @override
  String get homeSyncLocked => '这个会话在 Web 上锁着屏，解锁后再同步';

  @override
  String get homeInstanceChanged => '这个地址上已经不是原来的实例了，同步已停止。请在实例列表里移除它再重新添加。';

  @override
  String get homeServerTooOld => '这个实例的版本太旧，同步已停止。请先把实例更新到最新版本。';

  @override
  String get homeAppTooOld => '这个实例需要更新版本的 App，同步已停止。请先更新 App。';

  @override
  String get tabNotes => '笔记';

  @override
  String get tabSettings => '设置';

  @override
  String get libraryRecent => '最新';

  @override
  String get libraryFolders => '文件夹';

  @override
  String get libraryNotes => '笔记';

  @override
  String get libraryNewNote => '新建笔记';

  @override
  String get libraryNewRichNote => '新建富文本笔记';

  @override
  String get libraryNewMarkdownNote => '新建 Markdown 笔记';

  @override
  String get libraryMore => '更多';

  @override
  String get libraryTrash => '回收站';

  @override
  String get librarySwitchInstance => '切换实例';

  @override
  String get libraryEmpty => '这里还没有笔记';

  @override
  String get libraryUntitled => '无标题';

  @override
  String get libraryEmptyExcerpt => '没有内容';

  @override
  String get libraryMarkdownTag => 'Markdown';

  @override
  String get libraryRejectedTag => '没存上';

  @override
  String get libraryUnsentOffline => '离线，未上传';

  @override
  String get libraryUnsentPaused => '暂停写入，未上传';

  @override
  String get libraryPinnedLabel => '已置顶';

  @override
  String get folderNew => '新建文件夹';

  @override
  String get folderNewChild => '新建子文件夹';

  @override
  String get folderRename => '重命名';

  @override
  String get folderDelete => '删除';

  @override
  String get folderNamePlaceholder => '文件夹名称';

  @override
  String get folderNameRequired => '请输入文件夹名称';

  @override
  String get folderNameTooLong => '文件夹名称最长 200 个字符';

  @override
  String get folderDeleteTitle => '删除文件夹';

  @override
  String folderDeleteMessage(String name) {
    return '「$name」和里面的内容会移入回收站，保留期内可恢复。';
  }

  @override
  String get folderDeleted => '已移入回收站';

  @override
  String get folderMoveTo => '移到…';

  @override
  String get folderMoveTitle => '把文件夹移到';

  @override
  String get folderMoveRoot => '最外层';

  @override
  String get folderMoved => '已移动';

  @override
  String get folderMoveUp => '上移';

  @override
  String get folderMoveDown => '下移';

  @override
  String get folderCycle => '不能把文件夹移到它自己下面。';

  @override
  String get folderTooDeep => '文件夹最多 16 层。';

  @override
  String get folderMissing => '这个文件夹已经不在了。';

  @override
  String get folderSwitchedToManual => '文件夹已改为按「自定义」顺序排列，可在 Web 的「设置 · 偏好」里改回。';

  @override
  String get folderShiftOffline => '连接服务器失败，调整顺序失败。';

  @override
  String get dialogCreate => '新建';

  @override
  String get dialogSave => '保存';

  @override
  String get notePin => '置顶';

  @override
  String get noteUnpin => '取消置顶';

  @override
  String get noteMove => '移动到…';

  @override
  String get noteDelete => '删除';

  @override
  String get noteDeleted => '已移入回收站';

  @override
  String get noteMoveTitle => '移动笔记';

  @override
  String get noteMoveRoot => '最外层（不放进文件夹）';

  @override
  String get noteMoved => '已移动';

  @override
  String get notePageMissing => '这篇笔记不存在，或已被彻底删除。';

  @override
  String get notePageNoContent => '正文还没下载下来，联网后会自动下载。';

  @override
  String notePageEdited(String time) {
    return '编辑于 $time';
  }

  @override
  String get trashTitle => '回收站';

  @override
  String trashHint(int days) {
    return '回收站里的内容保留 $days 天，之后自动彻底删除。';
  }

  @override
  String get trashEmpty => '回收站是空的';

  @override
  String get trashFolders => '文件夹';

  @override
  String get trashNotes => '笔记';

  @override
  String get trashRestore => '恢复';

  @override
  String get trashPurge => '彻底删除';

  @override
  String get trashRestored => '已恢复';

  @override
  String get trashRestoredToRoot => '原文件夹已不存在，已恢复到最外层。';

  @override
  String get trashPurged => '已彻底删除';

  @override
  String get trashPurgeTitle => '彻底删除';

  @override
  String trashPurgeNote(String title) {
    return '「$title」将被彻底删除，无法恢复。';
  }

  @override
  String trashPurgeFolder(String name) {
    return '文件夹「$name」和里面的笔记将被彻底删除，无法恢复。';
  }

  @override
  String trashDeletedAt(String time) {
    return '删除于 $time';
  }

  @override
  String get trashEmptyAll => '清空';

  @override
  String get trashEmptyTitle => '清空回收站';

  @override
  String get trashEmptyMessage => '回收站里的文件夹和笔记将全部彻底删除，无法恢复。';

  @override
  String get trashEmptied => '回收站已清空';

  @override
  String get searchTitle => '搜索';

  @override
  String get searchPlaceholder => '搜索标题和正文，按回车';

  @override
  String get searchHint => '输入关键词，搜索标题和正文';

  @override
  String get searchEmpty => '没有找到匹配的笔记';

  @override
  String noticeConflictCopy(String title) {
    return '「$title」在别处也改了正文，这台手机上的版本另存为了冲突副本。';
  }

  @override
  String noticeSavedAsNew(String title) {
    return '「$title」已在别处彻底删除，这台手机上的改动另存为了新笔记。';
  }

  @override
  String noticeTrashedElsewhere(String title) {
    return '「$title」在别处移进了回收站。';
  }

  @override
  String noticeRejected(String title, String reason) {
    return '「$title」保存失败：$reason。改动留在本机，改好后自动重新保存。';
  }

  @override
  String get noticeRejectedTooLarge => '太长了';

  @override
  String get noticeRejectedInvalid => '不符合服务器的要求';

  @override
  String get noticeRejectedOther => '服务器拒绝了';

  @override
  String get noticeOpen => '查看';

  @override
  String get noticeFix => '去修改';

  @override
  String get noticeDiscardNew => '丢弃';

  @override
  String get noticeDiscardEdit => '放弃改动';

  @override
  String get noticeDismiss => '知道了';

  @override
  String noticeDiscardNewTitle(String title) {
    return '丢弃「$title」？';
  }

  @override
  String get noticeDiscardNewMessage => '它是新建的，还没存到服务器上，丢弃后就没有了。';

  @override
  String get noticeDiscardEditTitle => '放弃这次改动？';

  @override
  String noticeDiscardEditMessage(String title) {
    return '「$title」会还原成服务器上的版本，这次的改动不保存。';
  }

  @override
  String get settingsInstance => '实例';

  @override
  String get settingsManageInstances => '管理实例';

  @override
  String get settingsPreferences => '偏好';

  @override
  String get settingsSecurity => '安全';

  @override
  String get settingsSyncAndCache => '同步和缓存';

  @override
  String get settingsAppearance => '外观';

  @override
  String get settingsFollowAccent => '跟随手机配色';

  @override
  String get settingsFollowAccentFooter => '打开后用手机壁纸的颜色作主色（Android 12 起）。';

  @override
  String get settingsAppIcon => '启动图标';

  @override
  String get settingsAppIconNib => '笔尖';

  @override
  String get settingsAppIconNoteLock => '便签';

  @override
  String get settingsAppIconFooter => '换了之后 App 会从新图标重新打开。';

  @override
  String get settingsSync => '同步';

  @override
  String get settingsLastSynced => '上次同步';

  @override
  String get settingsNeverSynced => '还没同步过';

  @override
  String get settingsPending => '等待上传的改动';

  @override
  String get settingsSyncNow => '立即同步';

  @override
  String get settingsPreferencesFooter => '新建笔记的默认类型、界面语言在 Web 的「设置 · 偏好」里改。';

  @override
  String get settingsAbout => '关于';

  @override
  String get settingsVersion => '版本';

  @override
  String get settingsHelp => '帮助';

  @override
  String get settingsDownloadPage => '官网的下载页';

  @override
  String get settingsUpdateCheck => '检查更新';

  @override
  String settingsUpdateEvery(int days) {
    return '每 $days 天';
  }

  @override
  String get settingsUpdateOff => '关闭';

  @override
  String get settingsUpdateNow => '立即检查更新';

  @override
  String get settingsUpdateChecking => '检查中';

  @override
  String settingsUpdateDownloading(int percent) {
    return '下载中 $percent%';
  }

  @override
  String settingsUpdateInstall(String version) {
    return '安装 $version';
  }

  @override
  String get settingsUpdateFooter => '由你的实例到 GitHub 查询和下载。';

  @override
  String updateTitle(String version) {
    return '新版本 $version';
  }

  @override
  String updateSize(String size) {
    return '大小 $size';
  }

  @override
  String get updateConfirm => '更新';

  @override
  String get updateStarted => '开始下载，进度在通知栏';

  @override
  String get updateLatest => '已是最新版本';

  @override
  String get updateNeedsLogin => '先登录实例';

  @override
  String get updateInstanceTooOld => '实例还不支持，先升级实例';

  @override
  String get updateInstanceUnreachable => '连不上实例';

  @override
  String get updateUnavailable => '实例查不到新版本，稍后再试';

  @override
  String updateAndroidTooOld(String version) {
    return '新版本 $version 不支持这台手机的系统';
  }

  @override
  String get updateStopTitle => '停止下载？';

  @override
  String get updateStopConfirm => '停止';

  @override
  String get updateStopKeep => '继续下载';

  @override
  String get updateNoticeChannel => 'App 更新';

  @override
  String updateNoticeDownloading(String version) {
    return '正在下载 SecureNote $version';
  }

  @override
  String updateNoticeReady(String version) {
    return 'SecureNote $version 已下载';
  }

  @override
  String get updateNoticeReadyText => '点此安装';

  @override
  String get updateNoticeFailed => '更新没有下载完';

  @override
  String get updateNoticeFailedText => '点此回到 App';

  @override
  String get updateFailedNetwork => '下载中断，再点更新会接着下';

  @override
  String get updateFailedSpace => '手机空间不够';

  @override
  String get updateFailedSession => '登录已失效，重新登录后再更新';

  @override
  String get updateFailedUntrusted => '安装包没通过核对，已删除';

  @override
  String get updateFailedInstaller => '打不开系统的安装界面';

  @override
  String get updateFailedOther => '没有下载成功，稍后再试';

  @override
  String get settingsLogout => '登出';

  @override
  String settingsLogoutTitle(String title) {
    return '登出「$title」？';
  }

  @override
  String get settingsLogoutMessage => '本机上它的数据会被删除，重新登录后再同步下来。服务器上的笔记不受影响。';

  @override
  String settingsLogoutPending(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '有 $count 项改动未上传，登出后会丢失。');
    return '$_temp0';
  }

  @override
  String loginKeptPending(int count, String until) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '有 $count 项改动未上传，$until 前登录会自动上传，否则清除。');
    return '$_temp0';
  }

  @override
  String get settingsLogoutOffline => '连接服务器失败，没能退出登录。请在 Web 的「设置 · 安全 · 登录的设备」里移除本机。';

  @override
  String get noteMoveShort => '移动';

  @override
  String get settingsSort => '排序';

  @override
  String get settingsFolderSort => '文件夹的排序';

  @override
  String get settingsNoteSort => '笔记的排序';

  @override
  String get settingsSortFooter => '在文件夹菜单里上移、下移会切换成「自定义」。置顶的笔记始终在最前。';

  @override
  String get settingsSortOffline => '连接服务器失败，保存失败。';

  @override
  String get settingsTime => '时间';

  @override
  String get settingsTimeDisplay => '时间显示';

  @override
  String get settingsTimeDisplayLocal => '本地时间';

  @override
  String get settingsTimeDisplayUtc => 'UTC';

  @override
  String get settingsTimeDisplayFooter => '选 UTC 时，完整的时间后面带「UTC」。';

  @override
  String get settingsEditor => '编辑';

  @override
  String get settingsEndSpace => '编辑区底部留白';

  @override
  String get settingsEndSpacePercent => '留白占可见高度';

  @override
  String get settingsEndSpaceFooter => '写到最后时，最后一行能往上滚，不必贴着底边。';

  @override
  String get settingsExternalMedia => '外部图片和媒体';

  @override
  String get settingsExternalMediaNormal => '普通笔记';

  @override
  String get settingsExternalMediaNormalTitle => '普通笔记里的外部图片和媒体';

  @override
  String get settingsExternalMediaVaultTitle => '私密笔记本里的外部图片和媒体';

  @override
  String get settingsExternalMediaClick => '点击后加载';

  @override
  String get settingsExternalMediaProxy => '安全加载';

  @override
  String get settingsExternalMediaAlways => '始终加载';

  @override
  String get settingsExternalMediaNever => '不加载';

  @override
  String get settingsExternalMediaFooter => '加载外部图片会让那个网站知道此刻有人在看这张图，并得到你的 IP。';

  @override
  String get settingsExternalMediaProxyFooter => '图片由实例代取：图床看不到你的 IP，但会看到实例的域名。视频和音频点击后直连。';

  @override
  String get settingsExternalMediaVaultFooter => '与普通笔记分开设置。';

  @override
  String get settingsPreferenceOffline => '连接服务器失败，保存失败。';

  @override
  String get sortManual => '自定义（上移、下移调整）';

  @override
  String get sortNameAsc => '名称 A → Z';

  @override
  String get sortNameDesc => '名称 Z → A';

  @override
  String get sortCreatedDesc => '创建时间，新的在前';

  @override
  String get sortCreatedAsc => '创建时间，旧的在前';

  @override
  String get sortModifiedDesc => '修改时间，新的在前';

  @override
  String get sortModifiedAsc => '修改时间，旧的在前';

  @override
  String get sortEditedDesc => '编辑时间，新的在前';

  @override
  String get sortEditedAsc => '编辑时间，旧的在前';

  @override
  String get sortTitleAsc => '标题 A → Z';

  @override
  String get sortTitleDesc => '标题 Z → A';

  @override
  String get editorEdit => '编辑';

  @override
  String get editorDone => '完成';

  @override
  String get outlineTitle => '目录';

  @override
  String get outlineEmpty => '没有标题';

  @override
  String get outlineUntitled => '（空标题）';

  @override
  String get readingOpen => '全屏阅读';

  @override
  String get readingClose => '退出';

  @override
  String get editorTitlePlaceholder => '无标题';

  @override
  String get editorViewSource => '源码';

  @override
  String get editorViewPreview => '预览';

  @override
  String get saveClean => '已保存';

  @override
  String get saveDirty => '有未保存的改动';

  @override
  String get saveSaving => '正在保存…';

  @override
  String get saveOffline => '离线，稍后自动重试';

  @override
  String get saveWriteProtected => '写保护中，改动存在本机';

  @override
  String get saveQuotaExhausted => '今日额度已用完，改动存在本机';

  @override
  String get saveRejected => '保存失败';

  @override
  String get editorReadOnlyTrashed => '这篇笔记在回收站里，恢复后才能编辑。';

  @override
  String get noteUnsentOffline => '连接服务器失败，已存在本机，连上后自动上传。';

  @override
  String get noteUnsentPaused => '暂停写入中，已存在本机，恢复后自动上传。';

  @override
  String get vaultNoteOffline => '连接服务器失败，私密笔记暂时只读。';

  @override
  String get vaultNoteUnsent => '连接服务器失败，保存失败。离开此页内容会丢失。';

  @override
  String get vaultNoteLost => '新笔记保存失败，内容没有保留。';

  @override
  String get vaultNewOffline => '连接服务器失败，不能新建私密笔记。';

  @override
  String get vaultNewFailed => '现在不能新建私密笔记，请稍后再试。';

  @override
  String get vaultChangeOffline => '连接服务器失败，私密笔记本暂时只读。';

  @override
  String get vaultChangeFailed => '现在改不了私密笔记本，请稍后再试。';

  @override
  String get editorReadOnlyNewer => '这篇笔记由更新的版本创建，请更新 App 后再编辑。';

  @override
  String get editorReadOnlyInvalid => '这篇笔记的内容格式有误，已改为只读。';

  @override
  String get editorReadOnlyUnknownFormat => '当前版本不认识这种笔记类型，请更新 App 后再打开。';

  @override
  String editorWebViewOutdated(String min, String current) {
    return '需要 Android System WebView $min 或更高版本（本机是 $current），请更新。现在只显示纯文本（Markdown 源码，一些符号前会有转义用的反斜杠）。';
  }

  @override
  String get editorWebViewMissing => '没有可用的版本';

  @override
  String get notePageNotDownloaded => '正文还没下载到这台手机上，联网后再打开。';

  @override
  String editorExternalMedia(int count) {
    return '本篇有 $count 个外部媒体未加载';
  }

  @override
  String editorExternalMediaBlocked(int count) {
    return '本篇有 $count 个外部媒体，按设置不加载';
  }

  @override
  String get editorLoadExternalMedia => '全部加载';

  @override
  String get editorNoticeAttachmentsDisabled => '此实例未启用附件，不能插入图片和文件。可以用 https:// 开头的外部图片。';

  @override
  String get editorNoticeUploadUnavailable => '现在不能上传文件。';

  @override
  String get editorNoticeSizeWarning => '这篇笔记快到大小上限了，建议拆分。';

  @override
  String get editorNoticeSizeExceeded => '这篇笔记超过了大小上限，存不到服务器上。请删减或拆分。';

  @override
  String get editorNoticeExternalMediaRejected => '外部图片和媒体的地址必须以 https:// 开头。';

  @override
  String get editorTooLarge => '这篇笔记超过了大小上限，存不到服务器上。改动存在本机，请删减或拆分。';

  @override
  String get editorConflictCopied => '这篇笔记在别处被修改了，你的版本已另存为冲突副本。';

  @override
  String get editorRemoteUpdated => '这篇笔记在别处被修改，已载入最新内容。';

  @override
  String get editorGone => '这篇笔记已在别处被彻底删除，你的修改已另存为新笔记。';

  @override
  String noteRejectedNew(String reason) {
    return '新笔记保存失败：$reason。改好后自动重新保存，不改就离开会丢弃这篇笔记。';
  }

  @override
  String noteRejectedEdit(String reason) {
    return '保存失败：$reason。改好后自动重新保存，不改就离开会放弃这次改动。';
  }

  @override
  String get noteDiscardedNew => '已丢弃这篇新笔记';

  @override
  String get noteDiscardedEdit => '已放弃改动，还原成服务器上的版本';

  @override
  String get convertToMarkdown => '转换为 Markdown 笔记';

  @override
  String get convertToRich => '转换为富文本笔记';

  @override
  String get convertTitle => '转换笔记类型';

  @override
  String get convertToMarkdownLoss => '图片宽度等 Markdown 表达不了的内容会丢失。';

  @override
  String get convertToRichLoss => '编辑器不认识的语法会变成普通文字，源码的排版不再保留。';

  @override
  String get convertInPlace => '转换';

  @override
  String get convertAsCopy => '转换为副本';

  @override
  String get convertTooLarge => '转换成富文本后超过大小上限，无法转换。';

  @override
  String get convertFailed => '转换失败，请稍后再试。';

  @override
  String get convertConverted => '已转换';

  @override
  String get convertCopied => '已转换为副本';

  @override
  String get toolbarLabel => '格式工具栏';

  @override
  String get toolUndo => '撤销';

  @override
  String get toolRedo => '重做';

  @override
  String get toolHeadingLevel => '标题级别';

  @override
  String get toolParagraph => '正文';

  @override
  String toolHeading(int level) {
    return '标题 $level';
  }

  @override
  String get toolBold => '加粗';

  @override
  String get toolItalic => '斜体';

  @override
  String get toolStrike => '删除线';

  @override
  String get toolCode => '行内代码';

  @override
  String get toolHighlight => '高亮';

  @override
  String get toolTextColor => '文字颜色';

  @override
  String get toolClearFormat => '清除格式';

  @override
  String get toolBulletList => '无序列表';

  @override
  String get toolOrderedList => '有序列表';

  @override
  String get toolTaskList => '任务列表';

  @override
  String get toolBlockquote => '引用';

  @override
  String get toolCodeBlock => '代码块';

  @override
  String get toolTable => '表格';

  @override
  String get toolHorizontalRule => '分隔线';

  @override
  String get toolLink => '链接';

  @override
  String get toolImage => '图片';

  @override
  String get toolImageTitle => '插入外部图片';

  @override
  String get toolInlineMath => '行内公式';

  @override
  String get toolBlockMath => '公式块';

  @override
  String get toolDiagram => '图表';

  @override
  String get toolCustomColor => '自定义颜色';

  @override
  String get toolTextColorDefault => '默认颜色';

  @override
  String get toolHighlightNone => '去掉高亮';

  @override
  String get toolColorNames => 'red:红,orange:橙,yellow:黄,green:绿,blue:蓝,purple:紫,gray:灰';

  @override
  String get toolHighlightColorNames => 'yellow:黄（默认）,red:红,orange:橙,green:绿,blue:蓝,purple:紫,gray:灰';

  @override
  String get toolImageSheetTitle => '插入图片';

  @override
  String get toolImagePhotos => '从相册选择';

  @override
  String get toolImageCamera => '拍照';

  @override
  String get toolImageUrl => '填外部图片地址';

  @override
  String get toolUpload => '上传图片、视频或文件';

  @override
  String uploadRefusedTooLarge(String name, String max) {
    return '「$name」超过单个附件的大小上限（$max），没有上传。';
  }

  @override
  String uploadRefusedVideo(Object name) {
    return '此实例不允许上传视频，「$name」未上传。可在 Web 的设置 · 附件存储里打开。';
  }

  @override
  String uploadRefusedEmpty(Object name) {
    return '「$name」是空文件，没有上传。';
  }

  @override
  String get uploadRefusedDisabled => '此实例未启用附件。';

  @override
  String uploadAddFailed(Object name) {
    return '「$name」没有加进笔记：读不出这个文件。';
  }

  @override
  String get uploadPickFailed => '打不开选择器。';

  @override
  String uploadingFiles(int count, int percent) {
    return '正在上传 $count 个文件（$percent%）';
  }

  @override
  String uploadingWaiting(Object count) {
    return '$count 个文件等着上传，联网后自动上传';
  }

  @override
  String noticeUploadFailed(String name, String reason) {
    return '「$name」上传失败：$reason。笔记里显示为「附件不可用」，可以删掉。';
  }

  @override
  String get uploadReasonTooLarge => '超过单个附件的大小上限';

  @override
  String get uploadReasonStorageFull => '附件总容量已达上限';

  @override
  String get uploadReasonVideo => '此实例不允许上传视频';

  @override
  String get uploadReasonDisabled => '此实例未启用附件';

  @override
  String get uploadReasonGone => '这个附件已被删除';

  @override
  String get uploadReasonMissing => '这台手机上的文件不见了';

  @override
  String get uploadReasonOther => '服务器不接受这个文件';

  @override
  String attachmentDownloading(Object name) {
    return '正在下载「$name」';
  }

  @override
  String get attachmentDownloadFailed => '下载失败，请稍后再试。';

  @override
  String get attachmentUnavailable => '这个附件不可用。';

  @override
  String get attachmentNoApp => '手机上没有能打开这种文件的应用。';

  @override
  String get settingsAttachmentsSection => '附件';

  @override
  String get settingsCacheLimit => '缓存上限';

  @override
  String settingsCacheUsed(Object size) {
    return '已用 $size';
  }

  @override
  String get settingsClearCache => '清空缓存';

  @override
  String get settingsClearCacheMessage => '删掉这台手机上缓存的附件，用到时再下载。还没传完的不会删。';

  @override
  String get settingsCacheCleared => '已清空缓存';

  @override
  String get settingsPrefetchImages => 'Wi-Fi 下预先下载图片';

  @override
  String get settingsAttachmentsHint => '缓存满了先删最久没看的。预先下载的图片断网也能看。';

  @override
  String get shareAction => '分享';

  @override
  String shareTitle(String title) {
    return '分享「$title」';
  }

  @override
  String get shareIntro => '拿到链接的人无需登录即可查看，只能看、不能改；之后的修改他们刷新就能看到。';

  @override
  String get shareTtl => '有效期';

  @override
  String get shareTtlHour => '1 小时';

  @override
  String get shareTtlDay => '24 小时';

  @override
  String get shareTtlWeek => '7 天';

  @override
  String get shareTtlMonth => '30 天';

  @override
  String get shareTtlCustom => '自定义';

  @override
  String get shareUnitHours => '小时';

  @override
  String get shareUnitDays => '天';

  @override
  String shareHours(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count 小时');
    return '$_temp0';
  }

  @override
  String shareDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count 天');
    return '$_temp0';
  }

  @override
  String shareTtlMax(String limit) {
    return '最长 $limit（可在 Web 的设置 · 分享里调整）';
  }

  @override
  String get shareTtlValue => '时长';

  @override
  String get sharePassword => '访问密码（可选）';

  @override
  String get sharePasswordPlaceholder => '不设密码';

  @override
  String get sharePasswordHint => '至少 4 个字符。建议把链接和密码分开发给对方。';

  @override
  String get shareMaxViews => '访问次数上限（可选）';

  @override
  String get shareMaxViewsPlaceholder => '不限';

  @override
  String get shareMaxViewsHint => '内容被打开约这么多次后链接作废。计数是近似的，无法严格限制为一次。';

  @override
  String get shareCreate => '创建分享链接';

  @override
  String get shareCreatedTitle => '分享链接已创建';

  @override
  String get shareNew => '新建一个分享链接';

  @override
  String get shareJustCreated => '刚创建';

  @override
  String get shareExistingPrompt => '这篇笔记已有分享链接，可以直接复制或发送，也可以新建一个';

  @override
  String get shareLinksLocal => '完整链接只存在本机，在 Web 和别的设备上看不到。';

  @override
  String get shareLinkElsewhere => '完整链接不在本机（在 Web 或别的设备上创建的），需要的话撤销后重建。';

  @override
  String get shareCreatedPasswordHint => '分享链接已创建。访问密码不在链接里，记得另外告诉对方。';

  @override
  String get shareCopy => '复制链接';

  @override
  String get shareCopied => '链接已复制';

  @override
  String get shareSend => '发送给…';

  @override
  String get shareExisting => '这篇笔记的分享';

  @override
  String get shareClose => '关闭';

  @override
  String get shareRetry => '重试';

  @override
  String get shareErrorTtlRequired => '请填写有效期。';

  @override
  String shareErrorTtlTooLong(String limit) {
    return '有效期最长 $limit。';
  }

  @override
  String get shareErrorPasswordTooShort => '访问密码至少 4 个字符。';

  @override
  String shareErrorTooMany(int max) {
    return '有效分享已达上限（$max 个）。请撤销不用的，或在 Web 的设置 · 分享里调高上限。';
  }

  @override
  String get shareErrorDisabled => '分享已停用：Web 的设置 · 分享里「分享页每日请求预算」是 0。';

  @override
  String get shareErrorInTrash => '回收站里的笔记不能分享。';

  @override
  String get shareErrorOffline => '连接服务器失败，请联网后重试。';

  @override
  String get shareErrorSession => '要重新登录这个实例才能分享。';

  @override
  String get shareErrorNotOnServer => '这篇笔记还没传到服务器，同步之后才能分享。';

  @override
  String get shareErrorOther => '没有成功，请稍后再试。';

  @override
  String shareItemSummary(String time, String views) {
    return '$time 到期 已访问：$views';
  }

  @override
  String get shareItemLimitReached => '（已到上限）';

  @override
  String get shareItemPassword => '有访问密码';

  @override
  String get shareItemNoPassword => '无密码';

  @override
  String get shareRevoke => '撤销';

  @override
  String get shareRevokeTitle => '撤销分享';

  @override
  String get shareRevokeMessage => '撤销后链接立即失效，无法恢复。已打开页面的人刷新后也看不到了。';

  @override
  String get shareRevoked => '已撤销';

  @override
  String get settingsShares => '分享';

  @override
  String get sharesAll => '所有分享';

  @override
  String sharesCount(int active, int max) {
    return '当前有效 $active 个，上限 $max 个';
  }

  @override
  String get sharesEmpty => '还没有分享过笔记';

  @override
  String sharesRowExpires(String time) {
    return '到期时间 $time';
  }

  @override
  String get sharesRowPassword => '密码 有';

  @override
  String get sharesRowNoPassword => '密码 无';

  @override
  String sharesRowViews(String views) {
    return '访问次数 $views';
  }

  @override
  String sharesRowRequests(int count) {
    return '今日请求 $count';
  }

  @override
  String get sharesApprox => '访问次数和今日请求数是近似值，可能偏低。';

  @override
  String sharesRevokeSelected(int count) {
    return '撤销选中的 $count 个';
  }

  @override
  String get sharesRevokeSelectedTitle => '批量撤销';

  @override
  String sharesRevokeSelectedMessage(int count) {
    return '选中的 $count 个分享链接将立即失效，无法恢复。';
  }

  @override
  String sharesRevokedCount(int count) {
    return '已撤销 $count 个';
  }

  @override
  String get sharesSelectAll => '全选';

  @override
  String get sharesDisabled => '分享已停用：「分享页每日请求预算」是 0。在 Web 的设置 · 分享里调大后，已有链接恢复可用。';

  @override
  String get sharesLimitsInWeb => '分享的限额和熔断在 Web 的设置 · 分享里改，改之前要再次验证主密码。';

  @override
  String get settingsAppLock => '应用锁';

  @override
  String get settingsAppLockAfter => '离开多久后要验证';

  @override
  String get settingsAppLockFooter => '启动 App、或离开超过设定的时长再回来时，要验证指纹或锁屏密码。';

  @override
  String get appLockAfterImmediately => '立即';

  @override
  String get settingsLocalData => '本地数据';

  @override
  String get settingsUnlockedOnly => '只在手机解锁时打开';

  @override
  String get settingsUnlockedOnlyOn => '手机锁着时本地数据读不出来，后台同步和附件续传暂停，解锁后继续。';

  @override
  String get settingsUnlockedOnlyOff => '关着时，开机解锁过一次后，即使锁着屏，借系统漏洞提取数据的人也可能读到本地数据。';

  @override
  String get settingsUnlockedOnlyNoLock => '手机没有设锁屏密码，这一项不起作用；设了锁屏密码之后自动生效。';

  @override
  String get settingsUnlockedOnlyRemoveWarning => '去掉锁屏密码前，先在这一页点「立即同步」，确认「等待上传的改动」是 0，否则没上传的改动会丢失。';

  @override
  String appLockAfterMinutes(int minutes) {
    return '$minutes 分钟';
  }

  @override
  String appLockAfterSeconds(int seconds) {
    return '$seconds 秒';
  }

  @override
  String get appLockNoCredentials => '手机还没有锁屏密码，请先在系统设置里设置，再打开应用锁。';

  @override
  String get appLockLocked => '已锁定';

  @override
  String get appLockUnlock => '解锁';

  @override
  String get appLockLockedOut => '错的次数太多，过一会儿再试。';

  @override
  String get appLockFailed => '没能验证，再试一次。';

  @override
  String get appLockTurnedOff => '这台手机已经没有锁屏密码，应用锁已关闭。';

  @override
  String get appLockPromptUnlock => '解锁 SecureNote';

  @override
  String get appLockPromptEnable => '打开应用锁';

  @override
  String get appLockPromptDisable => '关闭应用锁';

  @override
  String get appLockPromptChange => '修改应用锁';

  @override
  String get appLockPromptHint => '用指纹或手机的锁屏密码验证';

  @override
  String get appLockReasonUnlock => '应用锁开着，验证之后才能看到笔记。';

  @override
  String get appLockReasonEnable => '先验证一次，确认这台手机能用指纹或锁屏密码解锁。';

  @override
  String get appLockReasonDisable => '关闭之后，打开 App 不再需要验证。';

  @override
  String get appLockReasonChange => '改长之后，离开更久才需要验证。';

  @override
  String get vaultName => '私密笔记本';

  @override
  String get vaultLoading => '正在读取私密笔记本的状态…';

  @override
  String get vaultLoadFailed => '读不到私密笔记本的状态。第一次打开要联网。';

  @override
  String get vaultRetry => '重试';

  @override
  String get vaultUnlockTitle => '解锁私密笔记本';

  @override
  String get vaultUnlockIntro => '输入二级密码。它只在本机使用，不会发给服务端。用二级密码解锁要联网。';

  @override
  String get vaultUnlockRecoveryIntro => '输入创建时保存的恢复密钥。用恢复密钥解锁要联网。';

  @override
  String get vaultPasswordLabel => '二级密码';

  @override
  String get vaultRecoveryPlaceholder => 'XXXXX-XXXXX-…（11 组，可带空格，不分大小写）';

  @override
  String get vaultUnlockSubmit => '解锁';

  @override
  String get vaultUseRecovery => '忘记二级密码？用恢复密钥解锁';

  @override
  String get vaultUsePassword => '用二级密码解锁';

  @override
  String get vaultForgotAll => '二级密码和恢复密钥都找不到了？';

  @override
  String get vaultForgotAllTitle => '二级密码和恢复密钥都找不到了';

  @override
  String get vaultForgotAllMessage => '内容已无法解开，只能重建私密笔记本并删除全部内容。重建请到网页版的「设置 · 安全 · 私密笔记本」。';

  @override
  String get vaultPasswordRequired => '请输入二级密码';

  @override
  String get vaultRecoveryRequired => '请输入恢复密钥';

  @override
  String get vaultStageDeriving => '正在派生密钥…';

  @override
  String get vaultStageVerifying => '正在验证…';

  @override
  String get vaultStageDecrypting => '正在解密…';

  @override
  String get vaultReasonManual => '已上锁。';

  @override
  String get vaultReasonBackground => '离开 App 超过设定的时长，已自动上锁。';

  @override
  String get vaultReasonExpired => '解锁已满 8 小时，已自动上锁。';

  @override
  String get vaultReasonServer => '解锁已过期，请重新解锁。';

  @override
  String get vaultErrorAbsent => '私密笔记本还没有创建。';

  @override
  String get vaultErrorKeyslotUnreadable => '服务端给的密钥槽解不开，可能已损坏。换一种办法解锁试试。';

  @override
  String get vaultErrorWeakKdf => '服务端给的密钥参数低于安全下限，实例数据可能被改过，请不要输入二级密码。';

  @override
  String get vaultErrorUnsupportedKdf => '这个版本算不了服务端给的密钥派生参数，请更新 App。';

  @override
  String get vaultErrorRecoveryCharacter => '恢复密钥里有用不到的字符。它只有数字和大写字母（没有 I、L、O、U）。';

  @override
  String get vaultErrorRecoveryLength => '恢复密钥的长度不对：应该是 11 组，每组 5 个字符。';

  @override
  String get vaultErrorRecoveryChecksum => '恢复密钥没有通过校验。对照保存的那份看看有没有抄错。';

  @override
  String get vaultErrorNeedsLogin => '要先重新登录这个实例。';

  @override
  String get vaultErrorOffline => '连接服务器失败，请联网后重试。';

  @override
  String get vaultErrorWrongPassword => '二级密码不对。';

  @override
  String get vaultErrorWrongRecoveryKey => '恢复密钥不对。';

  @override
  String vaultErrorLockedOutGlobal(String wait) {
    return '所有设备上失败的次数太多，暂停用二级密码和恢复密钥解锁，$wait后再试。';
  }

  @override
  String vaultErrorLockedOut(String wait) {
    return '失败的次数太多，这台手机暂停解锁，$wait后再试。';
  }

  @override
  String get vaultErrorChangedElsewhere => '私密笔记本刚在别处改过，请重试。';

  @override
  String get vaultErrorOther => '没有成功，请稍后再试。';

  @override
  String get vaultLock => '上锁';

  @override
  String vaultBrokenCount(int count) {
    return '$count 个条目无法解密';
  }

  @override
  String get vaultBrokenTitle => '无法解密的条目';

  @override
  String get vaultBrokenIntro => '下面这些条目的密文解不开：可能已损坏，或不属于这个私密笔记本。其余内容不受影响。';

  @override
  String get vaultBrokenFolder => '文件夹';

  @override
  String get vaultBrokenNote => '笔记';

  @override
  String get vaultBrokenFolderHint => '重新命名即可修好，里面的内容不受影响。';

  @override
  String get vaultBrokenNoteHint => '内容已读不出来，只能删除。';

  @override
  String vaultBrokenUpdatedAt(String time) {
    return '最后修改于 $time';
  }

  @override
  String get vaultBrokenInTrash => '在回收站里';

  @override
  String get vaultBrokenPurge => '彻底删除';

  @override
  String get vaultBrokenPurgeMessage => '这篇笔记将被彻底删除，无法恢复。';

  @override
  String get vaultBrokenPurged => '已彻底删除';

  @override
  String vaultCreateStep(int step, String name) {
    return '第 $step 步，共 3 步：$name';
  }

  @override
  String get vaultStepPassword => '设置二级密码';

  @override
  String get vaultStepRecovery => '保存恢复密钥';

  @override
  String get vaultStepConfirm => '确认恢复密钥';

  @override
  String get vaultCreateIntro1 => '私密笔记本的内容在本机加密后才上传，服务端（包括 Cloudflare 账号）只能看到密文。';

  @override
  String get vaultCreateIntro2 => '进入它需要另一个密码：二级密码。主密码用来登录，二级密码用来解开私密笔记本。';

  @override
  String get vaultCreateIntro3 => '二级密码不会发给服务端，忘了没人能找回。恢复密钥是忘记后唯一的办法。';

  @override
  String get vaultNewPasswordPlaceholder => '二级密码（至少 8 个字符）';

  @override
  String get vaultPasswordConfirm => '再输入一次';

  @override
  String get vaultNext => '下一步';

  @override
  String get vaultBack => '上一步';

  @override
  String get vaultWeakTitle => '二级密码偏弱';

  @override
  String get vaultWeakMessage => '这个二级密码容易被猜到，仍然使用吗？';

  @override
  String get vaultWeakConfirm => '仍然使用';

  @override
  String get vaultWeakCancel => '换一个';

  @override
  String get vaultPasswordTooShort => '二级密码至少 8 个字符';

  @override
  String get vaultPasswordMismatch => '两次输入的二级密码不一致';

  @override
  String get vaultPasswordSameAsMaster => '不能和主密码相同';

  @override
  String vaultStrength(String level) {
    return '强度：$level';
  }

  @override
  String get vaultStrengthWeak => '偏弱';

  @override
  String get vaultStrengthFair => '一般';

  @override
  String get vaultStrengthStrong => '强';

  @override
  String get vaultRecoveryIntro => '这是你的恢复密钥，只显示这一次，请现在保存好。忘记二级密码时只有它能打开私密笔记本。';

  @override
  String get vaultRecoveryCopy => '复制';

  @override
  String get vaultRecoveryCopied => '已复制到剪贴板';

  @override
  String get vaultRecoverySave => '存成文件';

  @override
  String get vaultRecoverySaved => '已保存';

  @override
  String get vaultRecoverySaveFailed => '没有保存成功。';

  @override
  String get vaultRecoveryLocalOnly => '复制和保存都在本机完成，恢复密钥不会发给服务端。';

  @override
  String get vaultRecoverySavedCheck => '我已保存好恢复密钥';

  @override
  String get vaultConfirmIntro => '为确认抄对了，请对照保存的那份，输入下面几组。';

  @override
  String vaultGroupLabel(int index) {
    return '第 $index 组';
  }

  @override
  String get vaultGroupPlaceholder => '5 个字符';

  @override
  String get vaultGroupWrong => '标红的几组和恢复密钥对不上';

  @override
  String get vaultCreateFinish => '完成创建';

  @override
  String get vaultCreating => '正在创建…';

  @override
  String get vaultCreated => '私密笔记本已创建';

  @override
  String get vaultCreateExists => '私密笔记本已在别处创建过了。';

  @override
  String get vaultSheetTitle => 'SecureNote 私密笔记本恢复密钥';

  @override
  String get vaultSheetRecoveryKey => '恢复密钥';

  @override
  String get vaultSheetInstance => '实例地址';

  @override
  String get vaultSheetGeneratedAt => '生成日期';

  @override
  String get vaultSheetNote1 => '忘记二级密码时，在解锁界面选「用恢复密钥解锁」，输入上面的恢复密钥。';

  @override
  String get vaultSheetNote2 => '拿到它的人能解开私密笔记本的全部内容。';

  @override
  String get vaultSheetNote3 => '二级密码和恢复密钥都丢失时，私密笔记本里的内容无法找回，服务端也帮不上忙。';

  @override
  String get vaultSheetNote4 => '在设置里重新生成恢复密钥后，这一份即作废。';

  @override
  String get reauthTitle => '验证主密码';

  @override
  String get reauthMessage => '这个操作需要再次输入主密码。';

  @override
  String get reauthPlaceholder => '主密码';

  @override
  String get reauthSubmit => '验证';

  @override
  String get reauthWrong => '主密码不对。';

  @override
  String get vaultSearchTitle => '搜索私密笔记';

  @override
  String get vaultSearchPlaceholder => '搜索标题和正文，按回车';

  @override
  String get vaultTrashTitle => '私密笔记本的回收站';

  @override
  String get vaultContentUndecryptable => '这篇笔记的正文解不开：密文可能已损坏，或不属于这个私密笔记本。';

  @override
  String noticeVaultReset(int count) {
    return '私密笔记本在别处重建过，这台手机上 $count 个没推上去的改动已丢弃。';
  }

  @override
  String noticeStoreReset(int count) {
    return '本地数据的密钥失效（可能去掉了锁屏密码），已重新同步，$count 个未上传的改动丢失。';
  }

  @override
  String get noticeStoreResetNone => '本地数据的密钥失效（可能去掉了锁屏密码），已重新同步，没有丢失改动。';

  @override
  String get noticeStoreResetUnknown => '本地数据的密钥失效（可能去掉了锁屏密码），已重新同步，未上传的改动（如有）已丢失。';

  @override
  String get vaultUseFingerprint => '用指纹解锁';

  @override
  String get vaultUnlockIntroDevice => '指纹解锁不用联网，用二级密码解锁要联网。';

  @override
  String get vaultFingerprintPromptTitle => '解锁私密笔记本';

  @override
  String get vaultFingerprintPromptNegative => '改用二级密码';

  @override
  String get vaultFingerprintEnableTitle => '打开指纹解锁';

  @override
  String get vaultFingerprintEnableSubtitle => '按一下指纹。以后可以用指纹解锁私密笔记本，不用联网。';

  @override
  String get vaultDeviceInvalidated => '指纹解锁已失效，请用二级密码解锁，再到「设置 · 安全 · 私密笔记本」里重新打开。';

  @override
  String get vaultDeviceRevoked => '指纹解锁已失效，请用二级密码解锁，再到「设置 · 安全 · 私密笔记本」里重新打开。';

  @override
  String get vaultDeviceLockout => '指纹错的次数太多，暂时不能用。过一会儿再试，或者改用二级密码。';

  @override
  String get vaultDeviceLockoutPermanent => '指纹错的次数太多，已经停用。先用锁屏密码解开手机再试，或者改用二级密码。';

  @override
  String get vaultDeviceNoBiometrics => '这台手机还没有录入指纹。先在系统设置里录入指纹，再打开指纹解锁。';

  @override
  String get vaultDeviceUnavailable => '指纹识别暂时用不了，请改用二级密码。';

  @override
  String get vaultDeviceUnsupported => '这台设备不支持指纹解锁。';

  @override
  String get vaultDeviceFailed => '指纹解锁没有成功，请改用二级密码。';

  @override
  String get vaultErrorLocked => '私密笔记本已上锁，请先解锁。';

  @override
  String get vaultErrorRebuilt => '私密笔记本在别处重建过，请重新解锁。';

  @override
  String get vaultErrorServerLocked => '私密笔记本的解锁已过期，请重新解锁后再试。';

  @override
  String get settingsVaultUnlocked => '已解锁';

  @override
  String get settingsVaultLocked => '已上锁';

  @override
  String get settingsVaultLockNow => '立即上锁';

  @override
  String get settingsVaultGoUnlock => '去解锁';

  @override
  String get settingsVaultCreate => '创建私密笔记本';

  @override
  String get settingsVaultAbsentFooter => '私密笔记本端到端加密：内容在本机加密后才上传，服务端只存密文。进入要用二级密码。';

  @override
  String get settingsVaultLoading => '正在读取私密笔记本的状态…';

  @override
  String get settingsVaultLoadFailed => '读不到私密笔记本的状态，点这里重试';

  @override
  String get settingsVaultFingerprint => '用指纹解锁';

  @override
  String get settingsVaultLockAfter => '离开多久后上锁';

  @override
  String get settingsVaultChangePassword => '修改二级密码';

  @override
  String get settingsVaultRegenerate => '重新生成恢复密钥';

  @override
  String get settingsVaultFooter => '息屏或解锁满 8 小时会自动上锁，私密笔记本里禁止截屏。删除和重建要到网页版操作。';

  @override
  String settingsVaultDates(String created, String changed) {
    return '创建于 $created，二级密码上次修改于 $changed。';
  }

  @override
  String get settingsVaultNeedUnlockTitle => '要先解锁私密笔记本';

  @override
  String get settingsVaultNeedUnlockFingerprint => '打开指纹解锁要用到私密笔记本的钥匙，请先解锁。';

  @override
  String get vaultFingerprintEnabled => '已打开指纹解锁';

  @override
  String get vaultFingerprintDisabled => '已关闭指纹解锁';

  @override
  String get vaultNeedUnlock => '修改二级密码、重新生成恢复密钥都要先解锁私密笔记本。';

  @override
  String get vaultChangePasswordIntro => '只换二级密码，里面的内容、恢复密钥和指纹解锁都不变。';

  @override
  String get vaultCurrentPassword => '当前的二级密码';

  @override
  String get vaultCurrentRequired => '请输入当前的二级密码';

  @override
  String get vaultCurrentWrong => '当前的二级密码不正确。';

  @override
  String get vaultCurrentUseRecovery => '忘记了？用恢复密钥';

  @override
  String get vaultCurrentUsePassword => '用当前的二级密码';

  @override
  String get vaultResetOfferTitle => '设置新的二级密码？';

  @override
  String get vaultResetOfferMessage => '忘了二级密码的话，现在可以用恢复密钥设一个新的。';

  @override
  String get vaultResetOfferConfirm => '去设置';

  @override
  String get vaultResetOfferLater => '以后再说';

  @override
  String get vaultChangeSubmit => '修改二级密码';

  @override
  String get vaultSaving => '正在保存…';

  @override
  String get vaultChanged => '二级密码已修改';

  @override
  String get vaultRegenerateIntro => '旧的恢复密钥随即作废。恢复密钥丢了或担心泄露时使用。请先输入当前的二级密码。';

  @override
  String get vaultStepVerify => '核对二级密码';

  @override
  String get vaultStepNewRecovery => '保存新的恢复密钥';

  @override
  String get vaultRegenerateShow => '这是新的恢复密钥，只显示这一次，请现在保存好。完成下一步后，旧的才会作废。';

  @override
  String get vaultRegenerateSaved => '我已保存好新的恢复密钥';

  @override
  String get vaultRegenerateFinish => '启用新的恢复密钥';

  @override
  String get vaultRegenerating => '正在启用…';

  @override
  String get vaultRegenerated => '恢复密钥已更换，旧的已作废';

  @override
  String get vaultOpenTitle => '交给别的应用打开？';

  @override
  String vaultOpenMessage(String name) {
    return '「$name」会解密后交给别的应用，那个应用可能自己留一份。';
  }

  @override
  String get vaultOpenConfirm => '打开';

  @override
  String noticeVaultUploadFailed(String reason) {
    return '一个私密附件上传失败：$reason。笔记里显示为「附件不可用」，可以删掉。';
  }

  @override
  String get vaultReasonScreenOff => '息屏时已自动上锁。';

  @override
  String get a11yTitle => '已开启无障碍服务';

  @override
  String get a11yMessage => '下面的服务能读取屏幕上的内容，私密笔记本里的文字可能被它们读到：';

  @override
  String get a11yMessageOtp => '下面的服务能读取屏幕上的内容，验证码器里的账号和验证码可能被它们读到：';

  @override
  String get a11yToolSuffix => '（声明为辅助工具）';

  @override
  String get a11yContinue => '继续';

  @override
  String get a11yTurnOff => '去关闭';

  @override
  String get a11yImpostorTitle => '发现可疑的无障碍服务';

  @override
  String get a11yImpostorMessage => '它自称辅助工具，但不是预装或从应用商店安装的，存在冒充风险，能读取私密笔记的内容。关闭它才能进入私密笔记本。';

  @override
  String get a11yImpostorMessageOtp => '它自称辅助工具，但不是预装或从应用商店安装的，存在冒充风险，能读取验证码器里的内容。关闭它才能进入验证码器。';

  @override
  String get a11yImpostorDetails => '查看这个 App';

  @override
  String a11yWarning(String names) {
    return '已开启无障碍服务：$names。私密笔记本里的内容可能被它们读到。';
  }

  @override
  String a11yWarningOtp(String names) {
    return '已开启无障碍服务：$names。验证码器里的账号和验证码可能被它们读到。';
  }

  @override
  String get a11yNamesSeparator => '、';

  @override
  String get a11yVerifyTitle => '验证后进入私密笔记本';

  @override
  String get a11yVerifyOtpTitle => '验证后进入验证码器';

  @override
  String get a11yVerifyHint => '按一下指纹';

  @override
  String get a11yPasswordTitle => '输入二级密码';

  @override
  String get a11yPasswordConfirm => '确定';

  @override
  String get screenshotAskTitle => '截图为敏感操作，是否允许？';

  @override
  String get screenshotAskMessage => '刚才那张截图是黑的，允许之后请再截一次。放开期间录屏也能录到内容。';

  @override
  String get screenshotAllowOnce => '允许一次';

  @override
  String get screenshotAllowFive => '允许 5 分钟';

  @override
  String get screenshotAuthTitle => '允许截屏';

  @override
  String get screenshotAuthHint => '用指纹或手机的锁屏密码验证';

  @override
  String get screenshotAuthReason => '验证之后放开私密笔记本里的截屏。';

  @override
  String get screenshotAuthReasonOtp => '验证之后放开验证码器里的截屏。';

  @override
  String get screenshotNoCredentials => '这台手机没有设置锁屏密码，不能放开截屏。';

  @override
  String get screenshotAuthFailed => '没有验证通过，截屏仍然禁止。';

  @override
  String get screenshotAllowedOnce => '截屏已允许（一张）';

  @override
  String screenshotAllowedFor(String time) {
    return '截屏已允许 $time';
  }

  @override
  String get screenshotEnd => '结束';

  @override
  String get zoneMoveIn => '移入私密笔记本';

  @override
  String get zoneMoveOut => '移出到普通区';

  @override
  String get zoneInNoteTitle => '把这篇笔记移入私密笔记本';

  @override
  String get zoneInFolderTitle => '把这个文件夹移入私密笔记本';

  @override
  String get zoneOutNoteTitle => '把这篇笔记移出到普通区';

  @override
  String get zoneOutFolderTitle => '把这个文件夹移出到普通区';

  @override
  String zoneInNote(String title) {
    return '「$title」和附件会加密后放进私密笔记本的最外层，原来的彻底删除，不进回收站。';
  }

  @override
  String zoneInFolder(String name) {
    return '文件夹「$name」里的全部内容会加密后放进私密笔记本的最外层，原来的彻底删除，不进回收站。内容多时会比较慢。';
  }

  @override
  String zoneOutNote(String title) {
    return '「$title」和附件会解密后以明文放到普通区的最外层，私密笔记本里的彻底删除。';
  }

  @override
  String zoneOutFolder(String name) {
    return '文件夹「$name」里的全部内容会解密后以明文放到普通区的最外层，私密笔记本里的彻底删除。';
  }

  @override
  String get zoneInResidue => '之前的明文还会留在备份里：Cloudflare 的历史备份最长 7 天，定期备份到轮换为止，导出的文件里一直都在。';

  @override
  String get zoneOutResidue => '移出后服务端（包括 Cloudflare 账号）能读到这些内容，之后的备份里也是明文。';

  @override
  String get zoneInNoteShares => '这篇笔记的分享会被撤销。';

  @override
  String get zoneInFolderShares => '这些笔记的分享会被撤销。';

  @override
  String get zoneTrashedGoAlong => '其中已在回收站里的内容也一并移过去，到那边仍在回收站里。';

  @override
  String get zonePurgeBackups => '同时删除现有的全部备份';

  @override
  String get zonePurgeBackupsHint => '此前的每份定期备份里都有这些内容的明文。删除后，下次定期备份会重新生成。';

  @override
  String get zonePreparing => '正在准备…';

  @override
  String get zoneStageReading => '正在读取…';

  @override
  String zoneStageAttachments(int done, int total) {
    return '正在转存附件 $done / $total';
  }

  @override
  String get zoneStageCreating => '正在写入…';

  @override
  String get zoneStagePurging => '正在删除原来的那份…';

  @override
  String zoneFolderProgress(int done, int total) {
    return '正在移动 $done / $total';
  }

  @override
  String get zoneRunningHint => '移完之前请留在这一页，屏幕会保持常亮。';

  @override
  String get zoneResultTitle => '移动结果';

  @override
  String get zoneClose => '知道了';

  @override
  String get zoneInMovedNote => '已移入私密笔记本';

  @override
  String zoneInMovedFolder(int count) {
    return '已把 $count 篇笔记移入私密笔记本';
  }

  @override
  String get zoneOutMovedNote => '已移出到普通区';

  @override
  String zoneOutMovedFolder(int count) {
    return '已把 $count 篇笔记移出到普通区';
  }

  @override
  String get zoneInSourcePending => '普通区里原来的那份这次没能从服务器上删掉（请求没推上去），下次同步时会删掉。';

  @override
  String get zoneOutSourcePending => '私密笔记本里原来的那份这次没能从服务器上删掉，下次解锁着同步时会删掉。';

  @override
  String zoneLostAttachments(int count) {
    return '有 $count 个附件没带过去，在正文里显示为占位。';
  }

  @override
  String zoneFailedNotes(int count) {
    return '有 $count 篇笔记没移过去，它们和原来的文件夹都还在原处。';
  }

  @override
  String get zoneInBackupsPurged => '现有的备份已全部删除';

  @override
  String zoneInBackupsKept(String reason) {
    return '备份没有删除：$reason 可在网页版的「设置 · 备份」里删除。';
  }

  @override
  String get zoneBackupsKeptCancelled => '没有通过再次验证。';

  @override
  String get zoneNeedUnlockTitle => '先解锁私密笔记本';

  @override
  String get zoneNeedUnlock => '要先创建私密笔记本并解锁，才能移入内容。';

  @override
  String get zoneGoUnlock => '去私密笔记本';

  @override
  String get zoneGone => '要移动的内容已不存在。';

  @override
  String get zoneUnsynced => '这篇笔记还有改动没同步完，没有移动，请同步完成后再移。';

  @override
  String zoneFailed(String reason) {
    return '没有移动：$reason';
  }

  @override
  String get zoneReasonOffline => '连接服务器失败。';

  @override
  String get zoneReasonLocked => '私密笔记本上锁了。';

  @override
  String get zoneReasonNeedsLogin => '要重新登录这个实例。';

  @override
  String get zoneReasonBusy => '后台正在同步，请稍后再试。';

  @override
  String get zoneReasonTooLarge => '有附件超过了单个附件的大小上限。';

  @override
  String get zoneReasonStorageFull => '实例的存储空间满了。';

  @override
  String get zoneReasonVideoDisabled => '实例不允许上传视频。';

  @override
  String zoneReasonRefused(String code) {
    return '服务器没有接受（$code）。';
  }

  @override
  String get zoneReasonOther => '出了点问题，请稍后再试。';

  @override
  String get zoneResumeTitle => '接着做上次的移动';

  @override
  String get zoneResumeContinue => '继续';

  @override
  String get zoneResumeDiscard => '放弃';

  @override
  String get zoneDiscardHint => '放弃后不再提示。正在移的那篇可能两边各有一份，请自己检查并删除多余的。';

  @override
  String zoneInResumeNote(String name) {
    return '上次把笔记「$name」移入私密笔记本时中断了。';
  }

  @override
  String get zoneInResumeNoteUnnamed => '上次把笔记移入私密笔记本时中断了。';

  @override
  String zoneInResumeFolder(String name) {
    return '上次把文件夹「$name」移入私密笔记本时中断了。';
  }

  @override
  String get zoneInResumeFolderUnnamed => '上次把文件夹移入私密笔记本时中断了。';

  @override
  String zoneOutResumeNote(String name) {
    return '上次把笔记「$name」移出到普通区时中断了。';
  }

  @override
  String get zoneOutResumeNoteUnnamed => '上次把笔记移出到普通区时中断了。';

  @override
  String zoneOutResumeFolder(String name) {
    return '上次把文件夹「$name」移出到普通区时中断了。';
  }

  @override
  String get zoneOutResumeFolderUnnamed => '上次把文件夹移出到普通区时中断了。';

  @override
  String zoneResumeLeft(int count) {
    return '还剩 $count 篇没处理。';
  }

  @override
  String get zoneResumeOnlyFolder => '只差删除原来的文件夹。';

  @override
  String get zoneResumed => '上次的移动已经做完了';

  @override
  String get zoneInterrupted => '移动中断了，下次解锁私密笔记本时接着做。';

  @override
  String get zoneInInterrupted => '移动中断了，原来的那份（含分享链接）还在普通区，下次解锁私密笔记本时接着做完。';

  @override
  String get zoneInDiscardHint => '放弃后不再提示。正在移的那篇可能两边各有一份，普通区里的明文和分享链接请自己检查并删除。';

  @override
  String get zoneBackupsPending => '移入时选了同时删除现有的全部备份：还没有删，接着做完时再删。';

  @override
  String get zoneResumeBackups => '做完之后会删除现有的全部备份（上次移入时选的）。';

  @override
  String get zoneDiscardBackups => '现有的备份没有删除，可在网页版的设置 · 备份里手动删除。';

  @override
  String zoneInChangedElsewhere(int count) {
    return '有 $count 篇在中断期间被别处改过，普通区里的明文没删，两边各有一份。确认无误后请在普通区删除。';
  }

  @override
  String zoneOutChangedElsewhere(int count) {
    return '有 $count 篇在中断期间被别处改过，私密笔记本里的没删，两边各有一份。';
  }

  @override
  String get zoneFolderKept => '原来的文件夹没删，还在原处（里面有在别处改过的笔记，或中断期间放进去的东西）。';

  @override
  String get receiveTitle => '保存到 SecureNote';

  @override
  String get receiveTitleLabel => '标题';

  @override
  String get receiveBodyLabel => '正文';

  @override
  String get receiveBodyPlaceholder => '可以补充几句（可以不填）';

  @override
  String receiveAttachments(int count) {
    return '附件（$count）';
  }

  @override
  String receiveRemove(String name) {
    return '去掉「$name」';
  }

  @override
  String get receiveSkipFooter => '标红的文件不会加进笔记。';

  @override
  String get receiveTarget => '存到';

  @override
  String get receiveFolder => '位置';

  @override
  String get receiveFolderRoot => '最外层';

  @override
  String get receiveSave => '保存';

  @override
  String receiveSaving(int done, int total) {
    return '正在保存（$done/$total）';
  }

  @override
  String get receiveSavingText => '正在保存';

  @override
  String get receiveSaved => '已保存到 SecureNote';

  @override
  String receiveSkippedTitle(int count) {
    return '有 $count 个文件没有加进笔记';
  }

  @override
  String receiveSkippedLine(String name, String reason) {
    return '「$name」：$reason';
  }

  @override
  String receiveReasonTooLarge(String max) {
    return '超过单个附件的大小上限（$max）';
  }

  @override
  String get receiveReasonEmpty => '是空文件';

  @override
  String get receiveReasonUnreadable => '读不出来（分享它的 App 不给读，或者文件已经不在了）';

  @override
  String get receiveNoInstance => '先连接一个实例，才能保存分享来的内容。';

  @override
  String get receiveVaultLocked => '私密笔记本上锁了，没有保存。';

  @override
  String get receiveMarkdownOnly => '本机 WebView 版本太低，会存成 Markdown 笔记。本机上显示源码，一些符号前会多出转义用的反斜杠；别的设备上正常。';

  @override
  String get receiveTooLong => '文字太长，超过了笔记的大小上限，没有保存。';

  @override
  String get receiveFailed => '没有保存：出了点问题，请再试一次。';

  @override
  String get uploadNoticeChannel => '附件上传';

  @override
  String get rootWarningTitle => '这台手机可能已被 root';

  @override
  String rootWarningBody(String hits) {
    return '发现：$hits。\n\n拿到 root 权限的 App 能读取本 App 的数据，去掉防截屏等保护。\n\n只是提醒，不影响使用；定制的系统也可能误报。';
  }

  @override
  String get rootWarningToolsTitle => '发现了 root 工具的痕迹';

  @override
  String rootWarningToolsBody(String hits) {
    return '发现：$hits。\n\n这类工具一般要 root 才能运行，能读取本 App 的数据、去掉防截屏等保护，也能把 root 藏起来。\n\n只是提醒，不影响使用。';
  }

  @override
  String get rootWarningMute => '不再提醒';

  @override
  String get rootWarningOk => '知道了';

  @override
  String get rootWarningMuted => '之后不再提醒，可以在设置里重新打开';

  @override
  String rootHitSuExecutable(String path) {
    return '本 App 能执行的 su（$path）';
  }

  @override
  String rootHitRootManager(String name) {
    return 'root 管理器（$name）';
  }

  @override
  String get rootHitBootloaderUnlocked => 'bootloader 已解锁';

  @override
  String get rootHitBootNotVerified => '系统没有通过校验';

  @override
  String rootHitSuNotExecutable(String path) {
    return '本 App 不能执行的 su（$path）';
  }

  @override
  String rootHitFramework(String name) {
    return '注入框架（$name）';
  }

  @override
  String rootHitHider(String name) {
    return '隐藏工具（$name）';
  }

  @override
  String get rootHitRevoked => '因为密钥泄露被 Google 吊销的证明证书（伪造证明的工具常用这种）';

  @override
  String get rootInjectionAdb => '/data/adb 下的模块';

  @override
  String rootHitInjection(String names) {
    return '本 App 里有注入框架的痕迹（$names）';
  }

  @override
  String get rootHitDebuggable => '调试版的系统';

  @override
  String get rootHitTestKeys => '测试密钥签名的系统';

  @override
  String get settingsRoot => 'root 检测';

  @override
  String get settingsRootWarning => '检测到 root 时提醒';

  @override
  String get settingsRootFooter => '每次启动 App 时检查一次，发现 root 的迹象就提醒，不影响使用。';

  @override
  String get settingsRootChecking => '正在检查……';

  @override
  String get settingsRootUnavailable => '这台手机上检查不了。';

  @override
  String settingsRootFound(String hits) {
    return '这次发现：$hits。';
  }

  @override
  String get settingsRootClean => '这次没有发现 root 的迹象。';

  @override
  String settingsRootWeak(String hits) {
    return '另有$hits，单凭这些不提醒。';
  }

  @override
  String settingsRootAttested(String lock, String boot) {
    return '密钥证明：$lock，$boot。';
  }

  @override
  String get settingsRootLocked => 'bootloader 已锁定';

  @override
  String get settingsRootUnlocked => 'bootloader 已解锁';

  @override
  String get settingsRootBootVerified => '系统校验通过';

  @override
  String get settingsRootBootSelfSigned => '系统用自己的密钥签名（第三方系统）';

  @override
  String get settingsRootBootUnverified => '系统没有校验';

  @override
  String get settingsRootBootFailed => '系统校验失败';

  @override
  String settingsRootUnattested(String reason) {
    return '密钥证明无法验证（$reason），只看本机的检查。';
  }

  @override
  String get settingsRootIssueError => '生成密钥失败';

  @override
  String get settingsRootIssueBadChain => '证书链验签不通过';

  @override
  String get settingsRootIssueNotGoogle => '证书链不是 Google 的，模拟器一般是这样';

  @override
  String get settingsRootIssueRevoked => '证书已被吊销';

  @override
  String get settingsRootIssueUnreadable => '证明的内容读不懂';

  @override
  String get settingsRootIssueChallenge => '挑战值对不上';

  @override
  String get settingsRootIssueSoftware => '只有软件级的证明';

  @override
  String get settingsRootIssueNoRootOfTrust => '证明里没有启动状态';

  @override
  String get tabOtp => '验证码';

  @override
  String get otpName => '验证码器';

  @override
  String get otpLoading => '正在读取验证码器的状态…';

  @override
  String get otpLoadFailed => '读不到验证码器的状态。第一次打开要联网。';

  @override
  String get otpRetry => '重试';

  @override
  String get otpUnsupported => '这个实例的版本还不支持验证码器。';

  @override
  String get otpIntroTitle => '两步验证码，存在你自己的实例里';

  @override
  String get otpIntroBody => '验证码器只在 App 里用，可在几台手机间同步。账号在手机上加密后才上传，实例看不到。';

  @override
  String get otpIntroPoint1 => '不用另设密码：每次打开都用指纹、人脸或手机的锁屏密码解锁。';

  @override
  String get otpIntroPoint2 => '启用时会生成恢复密钥。换手机或去掉锁屏后，要用它或旧手机恢复。';

  @override
  String get otpIntroPoint3 => '所有手机都丢了、恢复密钥也丢了，验证码就再也找不回来。';

  @override
  String get otpEnable => '启用验证码器';

  @override
  String get otpEnableTitle => '启用验证码器';

  @override
  String get otpKeyTitle => '保存恢复密钥';

  @override
  String get otpKeyIntro => '这是验证码器的恢复密钥，和私密笔记本的不同。请存到本机以外的地方。';

  @override
  String get otpKeyWarning => '所有手机都丢了、这个恢复密钥也丢了，就再也找不回验证码。它只显示这一次。';

  @override
  String get otpRecoveryKeyLabel => '恢复密钥，共 11 组，显示在屏幕上';

  @override
  String get otpRecoveryCopy => '复制';

  @override
  String get otpRecoveryCopied => '已复制，30 秒后从剪贴板清除';

  @override
  String get otpRecoverySave => '存成文件';

  @override
  String get otpRecoverySaved => '已保存';

  @override
  String get otpRecoverySaveFailed => '没有保存成功';

  @override
  String get otpSheetTitle => 'SecureNote 验证码器的恢复密钥';

  @override
  String get otpSheetInstance => '实例';

  @override
  String get otpSheetGeneratedAt => '生成时间';

  @override
  String get otpSheetWarning => '换手机或去掉锁屏后，用它恢复验证码器。拿到它又能登录你实例的人，能读出全部验证码。';

  @override
  String get otpKeyNext => '已经保存，下一步';

  @override
  String get otpConfirmTitle => '核对恢复密钥';

  @override
  String otpConfirmGroup(int index) {
    return '第 $index 组';
  }

  @override
  String get otpConfirmWrong => '这一组不对，再输一次。';

  @override
  String get otpConfirmBack => '回去看恢复密钥';

  @override
  String get otpKeyBackspace => '退格';

  @override
  String get otpFinishTitle => '最后一步';

  @override
  String get otpFinishIntro => '用指纹、人脸或锁屏密码确认，在这台手机上保存验证码器的钥匙，再交给实例登记。';

  @override
  String get otpFinish => '完成';

  @override
  String get otpFinishing => '正在保存…';

  @override
  String get otpEnabled => '验证码器已启用';

  @override
  String get otpPromptEnableTitle => '在这台手机上保存验证码器';

  @override
  String get otpPromptUnlockTitle => '解锁验证码器';

  @override
  String get otpCancelEnableTitle => '放弃启用？';

  @override
  String get otpCancelEnableMessage => '刚才生成的恢复密钥会作废，存下的那份也就没用了。';

  @override
  String get otpCancelEnableConfirm => '放弃';

  @override
  String get otpCancelEnableKeep => '继续启用';

  @override
  String get otpUnlockTitle => '验证码器上着锁';

  @override
  String get otpUnlockIntro => '用指纹、人脸或手机的锁屏密码解锁。离开 App、关掉屏幕时会马上锁上。';

  @override
  String get otpUnlock => '解锁';

  @override
  String get otpUnlocking => '正在解锁…';

  @override
  String get otpLockedManual => '已上锁。';

  @override
  String get otpLockedBackground => '离开了 App，已自动上锁。';

  @override
  String get otpLockedScreenOff => '屏幕关了，已自动上锁。';

  @override
  String get otpLockedExpired => '解锁满 1 小时，已自动上锁。';

  @override
  String get otpLockedServer => '实例上的解锁状态没有了，已上锁。';

  @override
  String get otpProblemNoLockScreen => '这台手机没有设锁屏，不能使用验证码器。先在系统设置里设一个锁屏密码。';

  @override
  String get otpProblemInvalidated => '本机保存的钥匙失效了，请用恢复密钥或旧手机重新设置。';

  @override
  String get otpProblemReplaced => '验证码器在别处停用后又重新启用过，本机保存的是之前那一个。';

  @override
  String get otpProblemWard => '系统不让 App 锁住一小块内存，验证码器不能在这台手机上使用。';

  @override
  String get otpProblemOffline => '连接服务器失败，暂不同步。验证码按本机时间计算。';

  @override
  String get otpNoDeviceTitle => '这台手机还没有设置验证码器';

  @override
  String get otpNoDeviceIntro => '验证码器是在别的手机上启用的。用旧手机扫码或输入恢复密钥即可使用。';

  @override
  String get otpReset => '恢复密钥和手机都丢了？重置验证码器';

  @override
  String get otpResetTitle => '重置验证码器？';

  @override
  String get otpResetMessage => '验证码器和全部账号都会删除，无法恢复，之后可以重新启用。';

  @override
  String get otpResetConfirm => '重置';

  @override
  String get otpResetDone => '验证码器已重置';

  @override
  String get otpEmpty => '还没有账号';

  @override
  String get otpLock => '上锁';

  @override
  String get otpMore => '更多';

  @override
  String get otpDisable => '停用验证码器';

  @override
  String get otpDisableTitle => '停用验证码器？';

  @override
  String get otpDisableMessage => '所有设备上的验证码器和账号都会删除，无法恢复。停用前请先在各网站关闭两步验证，或换用别的验证器。';

  @override
  String get otpDisableConfirm => '停用';

  @override
  String get otpDisabled => '验证码器已停用';

  @override
  String get otpErrorLockout => '错的次数太多，过一会儿再试。';

  @override
  String get otpErrorLockoutPermanent => '错的次数太多，先用锁屏密码解开手机再试。';

  @override
  String get otpErrorUnsupported => '这个平台还不支持验证码器。';

  @override
  String get otpErrorOffline => '连接服务器失败，请稍后再试。';

  @override
  String get otpErrorExists => '实例上已经启用了验证码器（可能刚在别的手机上启用）。';

  @override
  String get otpErrorChangedElsewhere => '验证码器刚在别处换过密钥或重新启用了，什么都没删。';

  @override
  String get otpErrorGeneric => '没有成功，稍后再试。';

  @override
  String otpConfirmIntro(int count) {
    return '照着保存的那份，用下面的键盘输入其中 $count 组。';
  }

  @override
  String otpConfirmProgress(int current, int total) {
    return '第 $current 组，共 $total 组';
  }

  @override
  String otpConfirmTyped(int typed, int total) {
    return '已输入 $typed 个，共 $total 个';
  }

  @override
  String get otpSearch => '搜索';

  @override
  String get otpAdd => '添加账号';

  @override
  String get otpAddScan => '扫描二维码';

  @override
  String get otpAddImage => '从图片识别';

  @override
  String get otpAddPaste => '粘贴链接';

  @override
  String get otpAddManual => '手动输入';

  @override
  String get otpPinned => '置顶';

  @override
  String get otpUngrouped => '未分组';

  @override
  String get otpEmptyHint => '点右上角的 + 添加：扫码、从图片识别、粘贴链接或者手动输入。';

  @override
  String get otpSearchEmpty => '没有找到';

  @override
  String get otpCodeCopied => '验证码已复制，30 秒后从剪贴板清除';

  @override
  String get otpCopyHint => '点一下复制验证码';

  @override
  String otpNextCode(String code) {
    return '下一个 $code';
  }

  @override
  String otpSecondsLeft(int seconds) {
    return '还剩 $seconds 秒';
  }

  @override
  String get otpPin => '置顶';

  @override
  String get otpUnpin => '取消置顶';

  @override
  String get otpEdit => '编辑';

  @override
  String get otpDelete => '删除';

  @override
  String otpDeletedToast(int days) {
    return '已移到最近删除，$days 天后彻底删除';
  }

  @override
  String otpUnreadable(int count) {
    return '有 $count 条解不开（不是这个验证码器的，或者被改过），没有显示。';
  }

  @override
  String get otpNoIssuer => '未命名';

  @override
  String get otpNewGroup => '新建分组';

  @override
  String get otpGroupName => '分组名';

  @override
  String get otpCreate => '新建';

  @override
  String get otpGroupCreated => '分组已建好';

  @override
  String get otpPickGroup => '放进哪个分组';

  @override
  String get otpNoGroup => '不分组';

  @override
  String get otpNewGroupEllipsis => '新建分组…';

  @override
  String get otpPasteEmpty => '剪贴板里没有文字';

  @override
  String get otpPasteUnknown => '剪贴板里不是验证码的链接（otpauth://）';

  @override
  String get otpLinkUnsupported => '这个账号的验证码存不了（比如 HOTP、Steam、超过 8 位）';

  @override
  String get otpImageNoCode => '图片里没有找到二维码';

  @override
  String get otpImageBad => '图片打不开，只支持 PNG 和 JPEG';

  @override
  String get otpAddTitle => '添加账号';

  @override
  String get otpManualTitle => '手动输入';

  @override
  String get otpFieldIssuer => '网站或服务';

  @override
  String get otpFieldIssuerPlaceholder => '例如 GitHub';

  @override
  String get otpFieldAccount => '账号';

  @override
  String get otpFieldAccountPlaceholder => '例如邮箱或用户名';

  @override
  String get otpFieldSecret => '密钥';

  @override
  String get otpSecretHint => '网站在「无法扫码」时给出的那串字母和数字，空格不用输。';

  @override
  String otpSecretTyped(int count) {
    return '已输入 $count 个字符';
  }

  @override
  String get otpSecretInvalid => '密钥不对：只能有 A 到 Z 和 2 到 7，检查一下有没有输错。';

  @override
  String get otpAdvanced => '高级';

  @override
  String get otpAlgorithm => '算法';

  @override
  String get otpDigits => '位数';

  @override
  String get otpPeriod => '周期';

  @override
  String otpPeriodSeconds(int seconds) {
    return '$seconds 秒';
  }

  @override
  String otpSettingsSummary(String algorithm, int digits, int period) {
    return '$algorithm · $digits 位 · 每 $period 秒';
  }

  @override
  String get otpAddSubmit => '添加';

  @override
  String get otpAdded => '已添加';

  @override
  String get otpDuplicateTitle => '已经有了';

  @override
  String get otpDuplicateAlert => '已经有了：下面这一条用的是同一个密钥，不会重复添加。';

  @override
  String otpDuplicateMessage(String name) {
    return '「$name」用的是同一个密钥，不会重复添加。';
  }

  @override
  String get otpDuplicateOpen => '打开那一条';

  @override
  String get otpCloudflareWarning => '实例就在 Cloudflare 上，手机丢了可能连 Cloudflare 都登录不了，务必另存它的备用恢复码。';

  @override
  String get otpFieldNote => '备注';

  @override
  String get otpFieldGroup => '分组';

  @override
  String get otpPinSwitch => '置顶';

  @override
  String get otpSave => '保存';

  @override
  String get otpSaved => '已保存';

  @override
  String get otpReadOnly => '这一条是更新版本的 App 存的，这个版本只能看、不能改。';

  @override
  String get otpItemTitle => '账号';

  @override
  String get otpDeleteTitle => '删除这个账号？';

  @override
  String otpDeleteMessage(int days) {
    return '先放进「最近删除」，$days 天内可恢复。删除前请先在网站上关闭两步验证，或换用别的验证器。';
  }

  @override
  String get otpImageUnknown => '图片里的二维码不是验证码的链接（otpauth://）';

  @override
  String get otpScanHint => '把二维码放进框里';

  @override
  String get otpScanUnknown => '这个二维码不是验证码的链接（otpauth://）';

  @override
  String get otpScanTorchOn => '打开手电筒';

  @override
  String get otpScanTorchOff => '关掉手电筒';

  @override
  String get otpScanClose => '关闭';

  @override
  String get otpCameraDenied => '扫码要用相机。相机只在这一页打开，画面只在这台手机上找二维码，不保存、不上传。';

  @override
  String get otpCameraAllow => '允许使用相机';

  @override
  String get otpCameraBlocked => '相机权限关着，请到系统设置里打开。';

  @override
  String get otpCameraSettings => '打开系统设置';

  @override
  String get otpCameraFailed => '打不开相机，可能正被别的 App 占用。可以从图片识别，或粘贴链接、手动输入。';

  @override
  String get otpTapToReveal => '点击显示';

  @override
  String get otpRevealHint => '点击显示验证码，30 秒后隐藏';

  @override
  String get settingsOtp => '验证码器';

  @override
  String get settingsOtpShowCodes => '直接显示验证码';

  @override
  String get settingsOtpShowNext => '显示下一个验证码';

  @override
  String get settingsOtpLockAfter => '离开多久后上锁';

  @override
  String get settingsOtpLockAfterFooter => '只对本机生效。不选「立即」时，这段时间里密钥留在内存中，root 过的手机能读到。';

  @override
  String get settingsOtpFooter => '只对本机生效。点击显示 30 秒。开启「显示下一个验证码」时，后续验证码将被显示。';

  @override
  String get otpRecentlyDeleted => '最近删除';

  @override
  String get otpManageGroups => '管理分组';

  @override
  String get otpReorder => '调整顺序';

  @override
  String get otpReorderDone => '完成';

  @override
  String get otpReorderHint => '按住右边的把手拖动，调整同一处里的顺序。要换分组，在账号的编辑页里改。';

  @override
  String get otpDeletedEmpty => '「最近删除」是空的';

  @override
  String otpDeletedFooter(int days) {
    return '删除的账号和分组在这里保留 $days 天，之后彻底删除。';
  }

  @override
  String get otpChangeRetention => '改保留天数';

  @override
  String otpDaysLeft(int days) {
    return '$days 天后彻底删除';
  }

  @override
  String get otpDaysLeftNow => '马上彻底删除';

  @override
  String get otpDeletedGroupLabel => '分组';

  @override
  String get otpRestore => '恢复';

  @override
  String get otpRestored => '已恢复';

  @override
  String get otpPurge => '彻底删除';

  @override
  String get otpPurgeTitle => '彻底删除这一条？';

  @override
  String get otpPurgeMessage => '彻底删除后无法恢复。如果是账号，请先在网站上关闭两步验证，或换用别的验证器。';

  @override
  String get otpPurged => '已彻底删除';

  @override
  String get otpPurgeAll => '全部彻底删除';

  @override
  String otpPurgeAllTitle(int count) {
    return '彻底删除全部 $count 条？';
  }

  @override
  String get otpGroupsEmpty => '还没有分组';

  @override
  String get otpGroupsFooter => '拖动右边的把手调整顺序，点击改名，左滑删除。删除分组时，里面的账号回到「未分组」。';

  @override
  String get otpRename => '改名';

  @override
  String get otpRenameGroup => '改分组名';

  @override
  String get otpGroupRenamed => '分组已改名';

  @override
  String get otpDeleteGroupTitle => '删除这个分组？';

  @override
  String otpDeleteGroupMessage(int count) {
    return '里面的 $count 个账号回到「未分组」，分组先放进「最近删除」。';
  }

  @override
  String get otpGroupDeletedToast => '分组已移到最近删除';

  @override
  String otpGroupAccounts(int count) {
    return '$count 个账号';
  }

  @override
  String get otpNoticeUnknownItem => '一个账号';

  @override
  String otpNoticeKeptAfterDelete(String title) {
    return '「$title」在一台手机上删了、在另一台上又改过，已经保留。';
  }

  @override
  String otpNoticeRollback(String title) {
    return '服务端的「$title」比本机见过的更旧，没有采用。可能是服务端出错，也可能被人改过。';
  }

  @override
  String otpNoticeSwapped(String title) {
    return '服务端的「$title」和本机见过的同一版内容不同，没有采用。可能是服务端出错，也可能被人改过。';
  }

  @override
  String get otpNoticeInvalid => '服务端上有一条解不开（不是这个验证码器的，或者被改过），没有收下。';

  @override
  String otpNoticeServerDeleted(String title) {
    return '服务端彻底删除了「$title」，但本机的还不该删，已保留，可以重新上传。';
  }

  @override
  String otpNoticeRejected(String title, String reason) {
    return '「$title」没能推上去（$reason），过一会儿会再试。';
  }

  @override
  String get otpRejectTooMany => '验证码器的条目到了上限';

  @override
  String get otpRejectDatabaseFull => '实例的数据库满了';

  @override
  String get otpRejectOther => '服务端拒绝了';

  @override
  String get otpRejectBadVersion => '服务端回报的版本号不对';

  @override
  String otpNoticeMergeFailed(String title) {
    return '「$title」两边的改动合并不了，已采用服务端的版本，本机未上传的改动没有保留。';
  }

  @override
  String get otpNoticeReupload => '重新上传';

  @override
  String get otpNoticeDismiss => '知道了';

  @override
  String get otpReuploaded => '已重新上传';

  @override
  String get settingsOtpDeleted => '最近删除';

  @override
  String get settingsOtpRetention => '保留';

  @override
  String settingsOtpRetentionDays(int days) {
    return '$days 天';
  }

  @override
  String get settingsOtpRetentionLocked => '解锁后显示';

  @override
  String get settingsOtpRetentionFooter => '删除的账号和分组在「最近删除」里保留这么多天，之后彻底删除。';

  @override
  String get otpRetentionTitle => '最近删除保留几天';

  @override
  String get otpRetentionHint => '30 到 3650 天（10 年）';

  @override
  String get otpRetentionPlaceholder => '天数';

  @override
  String get otpRetentionInvalid => '请填 30 到 3650 之间的整数';

  @override
  String otpRetentionShortenTitle(int days) {
    return '改成只保留 $days 天？';
  }

  @override
  String otpRetentionShortenMessage(int days) {
    return '以后删除的账号和分组只保留 $days 天，到期彻底删除，无法恢复。';
  }

  @override
  String otpRetentionShortenPurge(int days, int count) {
    return '「最近删除」里超过 $days 天的 $count 条会马上彻底删除，无法恢复。';
  }

  @override
  String get otpRetentionShortenConfirm => '确认改短';

  @override
  String get otpRetentionAuthTitle => '改短保留天数';

  @override
  String otpRetentionSaved(int days) {
    return '「最近删除」改成保留 $days 天';
  }

  @override
  String get otpVerifyFailed => '没有通过验证，什么都没改';

  @override
  String get otpVerifyNoCredential => '这台手机没有设锁屏，验证不了，什么都没改';

  @override
  String get otpVerifyLockedOut => '验证错的次数太多，稍后再试';

  @override
  String get otpVerifyFailedView => '没有通过验证';

  @override
  String get otpVerifyNoCredentialView => '这台手机没有设锁屏，验证不了';

  @override
  String get otpDaysUnit => '天';

  @override
  String get otpAccounts => '账号';

  @override
  String otpRecentlyDeletedCount(int count) {
    return '最近删除（$count）';
  }

  @override
  String get settingsOtpRetentionUnlock => '先在「验证码」里解锁，再改这一项';

  @override
  String get otpPurgeAuthTitle => '彻底删除';

  @override
  String get otpRetentionAuthReason => '改短后，「最近删除」里超过天数的会彻底删除，无法恢复。';

  @override
  String get otpPurgeAuthReason => '彻底删除后无法恢复，所有手机上都会删除。';

  @override
  String otpSkewFast(String amount) {
    return '本机时间比服务器快 $amount，验证码已按服务器时间计算。请检查手机的时间设置。';
  }

  @override
  String otpSkewSlow(String amount) {
    return '本机时间比服务器慢 $amount，验证码已按服务器时间计算。请检查手机的时间设置。';
  }

  @override
  String otpSkewSeconds(int count) {
    return '$count 秒';
  }

  @override
  String otpSkewMinutes(int count) {
    return '$count 分钟';
  }

  @override
  String otpSkewHours(int count) {
    return '$count 小时';
  }

  @override
  String otpSkewDays(int count) {
    return '$count 天';
  }

  @override
  String get otpTimeSyncing => '正在和服务器对时，稍等一下';

  @override
  String get otpTimeSyncingShort => '对时中';

  @override
  String get otpTimePhone => '没能和服务器对时，验证码先按这台手机的时间算，手机的时间不准时会对不上。';

  @override
  String get otpFieldIcon => '图标';

  @override
  String get otpIconAuto => '自动';

  @override
  String get otpIconLetter => '首字母';

  @override
  String get otpIconSearch => '搜索图标';

  @override
  String get otpIconSuggested => '按发行方找到的';

  @override
  String otpIconCount(int count) {
    return '$count 个';
  }

  @override
  String get otpIconNoPacks => '还没有图标包，可以在「设置 · 验证码器 · 图标」里下载或导入。';

  @override
  String get otpIconNotFound => '没有找到';

  @override
  String get settingsOtpIcons => '图标';

  @override
  String settingsOtpIconsPacks(int count) {
    return '$count 个图标包';
  }

  @override
  String get settingsOtpIconsNone => '还没下载';

  @override
  String get settingsOtpIconsOff => '不下载';

  @override
  String get settingsOtpIconsDownloadHeader => '下载';

  @override
  String get settingsOtpIconsDownload => '下载图标包';

  @override
  String get settingsOtpIconsDownloadFooter => '只对本机生效。在 Wi-Fi 下从你的实例下载整个图标包，不会透露你用了哪些网站。';

  @override
  String settingsOtpIconsPackInfo(String version, int count) {
    return '版本 $version · $count 个图标';
  }

  @override
  String get settingsOtpIconsChecking => '正在检查新版本…';

  @override
  String settingsOtpIconsDownloading(String size) {
    return '正在下载，约 $size…';
  }

  @override
  String settingsOtpIconsWaitingWifi(String size) {
    return '连上 Wi-Fi 后下载，约 $size；也可以现在用流量下载。';
  }

  @override
  String get settingsOtpIconsFailed => '下载失败，下次打开验证码器时再试。';

  @override
  String get settingsOtpIconsFailedIntegrity => '下载的图标包和实例给的校验值对不上，没有使用。';

  @override
  String get settingsOtpIconsNow => '现在下载';

  @override
  String get settingsOtpIconsImportHeader => '导入的图标包';

  @override
  String get settingsOtpIconsImportFooter => '只对本机生效。支持 Aegis 格式的图标包（zip），优先于下载的图标包。';

  @override
  String get settingsOtpIconsImport => '导入图标包';

  @override
  String settingsOtpIconsImported(String name, int count) {
    return '已导入 $name，$count 个图标';
  }

  @override
  String settingsOtpIconsImportFailed(String name) {
    return '$name 不是 Aegis 格式的图标包';
  }

  @override
  String settingsOtpIconsRemoveTitle(String name) {
    return '删除 $name？';
  }

  @override
  String get settingsOtpIconsRemoveMessage => '用了这个包里图标的账号会改用别的图标包或首字母。以后可以再导入。';

  @override
  String get settingsOtpIconsRemove => '删除';

  @override
  String get otpNoDeviceTransfer => '用旧手机扫码';

  @override
  String get otpNoDeviceRecover => '输入恢复密钥';

  @override
  String get otpPromptSaveTitle => '在这台手机上保存验证码器';

  @override
  String get otpRecoverTitle => '输入恢复密钥';

  @override
  String get otpRecoverIntro => '输入验证码器的恢复密钥（11 组，每组 5 个字符），不是私密笔记本的。';

  @override
  String otpRecoverTyped(int count) {
    return '已输入 $count/55';
  }

  @override
  String get otpRecoverSubmit => '找回';

  @override
  String get otpRecoverSubmitting => '正在找回…';

  @override
  String get otpRecoverClear => '清空';

  @override
  String get otpRecoverMalformed => '恢复密钥不对，检查有没有输错。';

  @override
  String get otpRecoverVaultKey => '这是私密笔记本的恢复密钥，要输入验证码器的。';

  @override
  String get otpRecoverWrong => '恢复密钥不对。';

  @override
  String get otpRecoverMismatch => '实例上的数据和这个恢复密钥对不上，没有找回。';

  @override
  String get otpSetUpDone => '验证码器已在这台手机上设置好';

  @override
  String get otpSaveRetry => '还没在这台手机上保存。用指纹、人脸或锁屏密码确认。';

  @override
  String get otpSaveHere => '保存到这台手机';

  @override
  String get otpReceiveTitle => '用旧手机扫码';

  @override
  String get otpReceiveSteps => '在旧手机上打开验证码器，点左上角「⋯」→「授权新手机」，扫这个码。';

  @override
  String otpReceiveExpires(String time) {
    return '$time 后过期';
  }

  @override
  String get otpReceiveExpired => '二维码过期了。';

  @override
  String get otpReceiveRetry => '重新生成';

  @override
  String get otpReceiveReceived => '收到了，正在保存…';

  @override
  String get otpReceiveMismatch => '收到的内容和实例上的验证码器对不上，没有保存。';

  @override
  String get otpQrLabel => '二维码';

  @override
  String get otpAuthorizeDevice => '授权新手机';

  @override
  String get otpSendTitle => '授权新手机';

  @override
  String get otpSendIntro => '确认是你自己的手机再授权。授权后它能打开全部验证码。';

  @override
  String get otpSendDevice => '设备';

  @override
  String get otpSendSignedIn => '登录时间';

  @override
  String get otpSendUnknown => '未知';

  @override
  String get otpSendConfirm => '授权';

  @override
  String get otpSendSending => '正在授权…';

  @override
  String get otpSendDone => '已授权，新手机上马上就能用';

  @override
  String get otpSendBadCode => '这不是换手机的二维码。';

  @override
  String get otpSendOtherInstance => '新手机登录的不是这个实例。';

  @override
  String get otpSendExpired => '二维码过期了，在新手机上重新生成。';

  @override
  String get otpSendOwnSession => '这个码是用这台手机自己的登录发起的，不是新手机的，不能授权。';

  @override
  String get otpSendScanAgain => '重新扫码';

  @override
  String get otpSendAuthReason => '授权后那台手机能打开全部验证码。只授权你手上的新手机。';

  @override
  String get otpTransferCameraOnly => '换手机的码要用相机扫。';

  @override
  String get otpScanTransferTitle => '扫新手机上的码';

  @override
  String get otpScanImportTitle => '扫 Google Authenticator 的导出码';

  @override
  String get otpAddImport => '从文件导入';

  @override
  String get otpImportTitle => '导入';

  @override
  String get otpImportIntro => '支持 Aegis、2FAS、Ente Auth 的导出文件、本 App 的加密备份，以及每行一个 otpauth:// 链接的文本。';

  @override
  String get otpImportPickFile => '选择文件';

  @override
  String get otpImportScan => '扫描 Google Authenticator 导出码';

  @override
  String get otpImportPasswordTitle => '输入文件的密码';

  @override
  String get otpImportPasswordIntro => '这个文件是加密的，输入导出时设的密码。';

  @override
  String get otpImportPassword => '密码';

  @override
  String get otpImportOpen => '打开';

  @override
  String get otpImportWrongPassword => '密码不对。';

  @override
  String get otpImportRecoveryTitle => '输入备份的恢复密钥';

  @override
  String get otpImportRecoveryIntro => '这是 SecureNote 验证码器的加密备份，输入导出时的恢复密钥。';

  @override
  String get otpImportSkipFile => '不导入这个文件';

  @override
  String otpImportFrom(String source) {
    return '来自 $source';
  }

  @override
  String get otpImportFromLinks => '来自链接列表';

  @override
  String get otpImportFromBackup => '来自 SecureNote 备份';

  @override
  String otpImportAccounts(int count) {
    return '将导入 $count 个账号';
  }

  @override
  String otpImportGroups(int count) {
    return '$count 个分组';
  }

  @override
  String otpImportSkipped(int count) {
    return '跳过 $count 个';
  }

  @override
  String otpImportSkippedUnlisted(int count) {
    return '还有 $count 个跳过的没有列出。';
  }

  @override
  String otpImportShortened(int count) {
    return '$count 个账号的名字太长，截短了。';
  }

  @override
  String otpImportBatches(int size, int seen) {
    return '这次导出有 $size 张二维码，已扫 $seen 张。';
  }

  @override
  String get otpImportScanNext => '扫下一张';

  @override
  String get otpImportAnotherFile => '再选一个文件';

  @override
  String get otpImportSubmit => '导入';

  @override
  String get otpImportSaving => '正在导入…';

  @override
  String get otpImportNothing => '没有可以导入的账号。';

  @override
  String otpImportDone(int count) {
    return '已导入 $count 个账号';
  }

  @override
  String get otpImportErrorFormat => '这个文件不能导入。';

  @override
  String get otpImportErrorDamaged => '文件损坏了。';

  @override
  String get otpImportErrorTooLarge => '文件太大。';

  @override
  String get otpImportErrorIo => '读取文件失败。';

  @override
  String get otpImportErrorScan => '这不是 Google Authenticator 的导出码。';

  @override
  String get otpSkippedNoName => '（没有名字）';

  @override
  String get otpSkipDuplicate => '已经有了';

  @override
  String get otpSkipHotp => '计数器型（HOTP），不支持';

  @override
  String get otpSkipType => '类型不支持（如 Steam）';

  @override
  String get otpSkipAlgorithm => '算法不支持';

  @override
  String get otpSkipDigits => '位数不支持';

  @override
  String get otpSkipPeriod => '周期不支持';

  @override
  String get otpSkipSeed => '密钥无效';

  @override
  String get otpSkipLimit => '超出条目上限';

  @override
  String get otpSkipInvalid => '读不出来';

  @override
  String get otpSkipTrashed => '在原 App 的回收站里';

  @override
  String get otpExport => '导出';

  @override
  String get otpExportTitle => '导出';

  @override
  String get otpExportBackup => '加密备份';

  @override
  String get otpExportBackupNote => '全部账号和分组，用恢复密钥才能打开，可以导入到 SecureNote 验证码器。';

  @override
  String get otpExportLinks => '明文链接';

  @override
  String get otpExportLinksNote => '每个账号一行 otpauth:// 链接，大多数验证码 App 能导入。不加密。';

  @override
  String get otpExportQr => '逐个显示二维码';

  @override
  String get otpExportQrNote => '用别的验证码 App 逐个扫。';

  @override
  String get otpExportPlainTitle => '导出明文？';

  @override
  String get otpExportPlainMessage => '拿到这个文件的人能生成你全部账号的验证码。用完马上删掉。';

  @override
  String get otpExportQrTitle => '显示二维码？';

  @override
  String get otpExportQrMessage => '拍到二维码的人能生成这个账号的验证码。确认周围没有人和摄像头。';

  @override
  String get otpExportContinue => '继续';

  @override
  String get otpExportPlainAuthTitle => '导出明文';

  @override
  String get otpExportBackupAuthTitle => '导出加密备份';

  @override
  String get otpExportBackupAuthReason => '备份里是全部账号，用恢复密钥才能打开。';

  @override
  String get otpExportQrAuthTitle => '显示二维码';

  @override
  String otpExportDone(int count) {
    return '已导出 $count 个账号';
  }

  @override
  String get otpExportFailed => '导出失败。';

  @override
  String get otpExportEmpty => '没有账号可以导出。';

  @override
  String get otpExportSlotUnverified => '没能核对实例上的恢复信息，加密备份没有导出。';

  @override
  String get otpQrTitle => '二维码';

  @override
  String otpQrCounter(int index, int count) {
    return '$index/$count';
  }

  @override
  String get otpQrPrevious => '上一个';

  @override
  String get otpQrNext => '下一个';

  @override
  String get otpItemShowQr => '显示二维码';

  @override
  String get otpRekey => '换恢复密钥';

  @override
  String get otpRekeyTitle => '换恢复密钥';

  @override
  String get otpRekeyIntro => '旧的恢复密钥随即作废，其他手机要用新的恢复密钥或本机扫码重新设置。之前导出的加密备份仍要用旧的打开。';

  @override
  String get otpRekeyDeleteBackups => '同时删除实例备份';

  @override
  String get otpRekeyDeleteBackupsNote => '实例备份里有旧的恢复密钥能打开的副本。笔记的备份也会一起删掉。';

  @override
  String get otpRekeyMarkRebind => '全部账号标成建议重新绑定';

  @override
  String get otpRekeyMarkRebindNote => '列表上会标出每个账号，到网站换好一个去掉一个。';

  @override
  String get otpRekeyStart => '继续';

  @override
  String get otpRekeyPreparing => '正在准备…';

  @override
  String get otpRekeyKeyTitle => '保存新的恢复密钥';

  @override
  String get otpRekeyKeyIntro => '换好后旧的恢复密钥作废。把新的存成文件或者抄下来，放在这台手机以外的地方。';

  @override
  String get otpRekeyFinishIntro => '用指纹、人脸或锁屏密码确认，换上新的钥匙。';

  @override
  String get otpRekeyCommit => '更换';

  @override
  String get otpRekeyCommitting => '正在更换…';

  @override
  String get otpRekeySealRetry => '已经换好了，还要在这台手机上保存新的钥匙。不保存的话，下次要用新的恢复密钥解锁。';

  @override
  String get otpRekeyDoneTitle => '换好了';

  @override
  String get otpRekeyDoneIntro => '旧的恢复密钥已作废。其他手机要用新的恢复密钥或这台手机扫码重新设置。';

  @override
  String get otpRekeyDoneRebind => '需要重新绑定的账号已在列表里标出。到网站换好后，在账号编辑页点「更换密钥」扫新的二维码。';

  @override
  String otpRekeyBackupsDeleted(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '删除了 $count 份实例备份。', zero: '没有实例备份。');
    return '$_temp0';
  }

  @override
  String get otpRekeyBackupsKept => '实例备份没有删掉，可以在网页的设置里删。';

  @override
  String get otpRekeyPending => '有改动还没同步，或者有在别处彻底删除的账号还没处理。处理完再换。';

  @override
  String get otpRekeyChanged => '别的手机正在改动，稍后再试。';

  @override
  String get otpRekeyKeyChanged => '验证码器在别处换过密钥了。';

  @override
  String get otpRekeyTooMany => '条目超过了实例的上限，没有换。';

  @override
  String get otpRekeyDatabaseFull => '实例的数据库满了，没有换。';

  @override
  String get otpRekeyDone => '完成';

  @override
  String get otpCancelRekeyTitle => '放弃更换？';

  @override
  String get otpCancelRekeyMessage => '刚生成的新恢复密钥会作废，存下的那份也就没用了。';

  @override
  String get otpCancelRekeyKeep => '继续更换';

  @override
  String get otpRebindBadge => '建议重新绑定';

  @override
  String get otpRekeyOrder => '怀疑恢复密钥泄露时：先在这里换恢复密钥，再到各网站重新绑定。';

  @override
  String get otpRekeyDoneOrder => '怀疑恢复密钥泄露的话，现在到各网站重新绑定，换上新的密钥。';

  @override
  String get otpProblemRekeyed => '验证码器在别的手机上换过恢复密钥，请用新的恢复密钥或那台手机扫码重新设置。';

  @override
  String otpNoticeStaleKey(String title) {
    return '「$title」本机的改动早于更换恢复密钥，打不开了，已采用服务端的版本。';
  }

  @override
  String get otpReplaceSeed => '更换密钥';

  @override
  String get otpReplaceSeedIntro => '输入网站给的新密钥。名字和分组不变，「建议重新绑定」的标记会去掉。';

  @override
  String get otpReplaceSeedSubmit => '更换';

  @override
  String get otpReplaceSeedTitle => '更换密钥？';

  @override
  String get otpReplaceSeedMessage => '换好后旧的密钥不能再用。先确认网站上已经换成了新的。';

  @override
  String otpReplaceSeedScanned(String name) {
    return '二维码里是：$name';
  }

  @override
  String get otpReplaceSeedDone => '密钥已更换';

  @override
  String get otpScanSeedTitle => '扫网站给的新二维码';

  @override
  String get otpSeedNotLink => '这不是一个账号的二维码。';

  @override
  String get otpRebindHint => '建议到网站重新绑定。换好后点下面的「更换密钥」，扫进新的二维码。';

  @override
  String get settingsLicenses => '开源许可';

  @override
  String get licensesIntro => 'SecureNote 按 GNU AGPL 3.0 或更新版本发布。下面是它用到的开源软件。';

  @override
  String get licenseGroupFlutter => 'Flutter 和 Dart';

  @override
  String get licenseGroupAndroid => '安卓库';

  @override
  String get licenseGroupNative => '加密和原生库';

  @override
  String get licenseGroupCode => '代码编辑';

  @override
  String get licenseGroupRichtext => '富文本';

  @override
  String get licenseGroupDiagrams => '图表和公式';

  @override
  String get licenseGroupUi => '界面和基础库';
}
