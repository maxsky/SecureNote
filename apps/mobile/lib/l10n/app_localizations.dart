import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:cupertino_ui/cupertino_ui.dart' show GlobalCupertinoLocalizations;
import 'package:intl/intl.dart' as intl;

import 'app_localizations_en.dart';
import 'app_localizations_zh.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of AppLocalizations
/// returned by `AppLocalizations.of(context)`.
///
/// Applications need to include `AppLocalizations.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'l10n/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: AppLocalizations.localizationsDelegates,
///   supportedLocales: AppLocalizations.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the AppLocalizations.supportedLocales
/// property.
abstract class AppLocalizations {
  AppLocalizations(String locale) : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static AppLocalizations of(BuildContext context) {
    return Localizations.of<AppLocalizations>(context, AppLocalizations)!;
  }

  static const LocalizationsDelegate<AppLocalizations> delegate = _AppLocalizationsDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalCupertinoLocalizations.delegates.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates = <LocalizationsDelegate<dynamic>>[
    delegate,
    ...GlobalCupertinoLocalizations.delegates,
  ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[Locale('en'), Locale('zh')];

  /// App 的名字，不翻译
  ///
  /// In zh, this message translates to:
  /// **'SecureNote'**
  String get appTitle;

  /// No description provided for @ok.
  ///
  /// In zh, this message translates to:
  /// **'好'**
  String get ok;

  /// No description provided for @cancel.
  ///
  /// In zh, this message translates to:
  /// **'取消'**
  String get cancel;

  /// No description provided for @waitMinutes.
  ///
  /// In zh, this message translates to:
  /// **'{count, plural, other{{count} 分钟}}'**
  String waitMinutes(int count);

  /// No description provided for @waitHours.
  ///
  /// In zh, this message translates to:
  /// **'{count, plural, other{{count} 小时}}'**
  String waitHours(int count);

  /// No description provided for @connectTitle.
  ///
  /// In zh, this message translates to:
  /// **'连接实例'**
  String get connectTitle;

  /// No description provided for @connectIntro.
  ///
  /// In zh, this message translates to:
  /// **'连接你部署的 SecureNote 实例后，笔记同步到本机，断网也能看、能写。'**
  String get connectIntro;

  /// No description provided for @connectAddressLabel.
  ///
  /// In zh, this message translates to:
  /// **'实例地址'**
  String get connectAddressLabel;

  /// No description provided for @connectAddressPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'note.example.com'**
  String get connectAddressPlaceholder;

  /// No description provided for @connectAddressFooter.
  ///
  /// In zh, this message translates to:
  /// **'和在浏览器里打开的地址一样。'**
  String get connectAddressFooter;

  /// No description provided for @connectAdvanced.
  ///
  /// In zh, this message translates to:
  /// **'高级'**
  String get connectAdvanced;

  /// No description provided for @connectAccessHeader.
  ///
  /// In zh, this message translates to:
  /// **'Cloudflare Access 服务令牌'**
  String get connectAccessHeader;

  /// No description provided for @connectAccessClientId.
  ///
  /// In zh, this message translates to:
  /// **'Client ID'**
  String get connectAccessClientId;

  /// No description provided for @connectAccessClientSecret.
  ///
  /// In zh, this message translates to:
  /// **'Client Secret'**
  String get connectAccessClientSecret;

  /// No description provided for @connectAccessFooter.
  ///
  /// In zh, this message translates to:
  /// **'实例前加了 Cloudflare Access 才要填：在 Zero Trust 里建服务令牌，并在应用策略里放行。'**
  String get connectAccessFooter;

  /// No description provided for @connectAccessHelp.
  ///
  /// In zh, this message translates to:
  /// **'如何获取'**
  String get connectAccessHelp;

  /// No description provided for @connectAccessIncomplete.
  ///
  /// In zh, this message translates to:
  /// **'Client ID 和 Client Secret 要一起填。'**
  String get connectAccessIncomplete;

  /// No description provided for @connectNext.
  ///
  /// In zh, this message translates to:
  /// **'下一步'**
  String get connectNext;

  /// No description provided for @connectChecking.
  ///
  /// In zh, this message translates to:
  /// **'正在连接…'**
  String get connectChecking;

  /// No description provided for @probeInvalidAddress.
  ///
  /// In zh, this message translates to:
  /// **'地址写得不对。'**
  String get probeInvalidAddress;

  /// No description provided for @probeInsecure.
  ///
  /// In zh, this message translates to:
  /// **'要用 https 开头的地址。'**
  String get probeInsecure;

  /// No description provided for @probeUnreachable.
  ///
  /// In zh, this message translates to:
  /// **'连接失败，请检查地址和网络。'**
  String get probeUnreachable;

  /// No description provided for @probeNotSecureNote.
  ///
  /// In zh, this message translates to:
  /// **'这个地址上不是 SecureNote 实例。'**
  String get probeNotSecureNote;

  /// No description provided for @probeAccessRequired.
  ///
  /// In zh, this message translates to:
  /// **'这个实例前面有 Cloudflare Access，请在「高级」里填写服务令牌。'**
  String get probeAccessRequired;

  /// No description provided for @probeAccessRejected.
  ///
  /// In zh, this message translates to:
  /// **'Cloudflare Access 没有放行这个服务令牌，请检查令牌和应用策略。'**
  String get probeAccessRejected;

  /// No description provided for @probeUnclaimed.
  ///
  /// In zh, this message translates to:
  /// **'这个实例还没有认领，请先在浏览器里打开它完成认领。'**
  String get probeUnclaimed;

  /// No description provided for @probeUnavailable.
  ///
  /// In zh, this message translates to:
  /// **'实例暂时出错，请稍后再试。'**
  String get probeUnavailable;

  /// No description provided for @probeAppTooOld.
  ///
  /// In zh, this message translates to:
  /// **'这个实例需要更新版本的 App，请先更新 App。'**
  String get probeAppTooOld;

  /// No description provided for @probeServerTooOld.
  ///
  /// In zh, this message translates to:
  /// **'这个实例的版本太旧，App 用不了。请先把实例更新到最新版本。'**
  String get probeServerTooOld;

  /// No description provided for @probeAlreadyAdded.
  ///
  /// In zh, this message translates to:
  /// **'这个实例已经添加过了。'**
  String get probeAlreadyAdded;

  /// No description provided for @probeInstanceChanged.
  ///
  /// In zh, this message translates to:
  /// **'这个地址已换成另一个实例，请先移除，再重新添加。'**
  String get probeInstanceChanged;

  /// No description provided for @loginTitle.
  ///
  /// In zh, this message translates to:
  /// **'登录'**
  String get loginTitle;

  /// No description provided for @loginPasswordLabel.
  ///
  /// In zh, this message translates to:
  /// **'主密码'**
  String get loginPasswordLabel;

  /// No description provided for @loginPasswordPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'输入主密码'**
  String get loginPasswordPlaceholder;

  /// No description provided for @loginFooter.
  ///
  /// In zh, this message translates to:
  /// **'主密码只在这台手机上用来算出登录凭据，不会发给服务器。'**
  String get loginFooter;

  /// No description provided for @loginPasswordRequired.
  ///
  /// In zh, this message translates to:
  /// **'请输入主密码。'**
  String get loginPasswordRequired;

  /// No description provided for @loginSubmit.
  ///
  /// In zh, this message translates to:
  /// **'登录'**
  String get loginSubmit;

  /// No description provided for @loginSigningIn.
  ///
  /// In zh, this message translates to:
  /// **'正在登录…'**
  String get loginSigningIn;

  /// No description provided for @loginWrongPassword.
  ///
  /// In zh, this message translates to:
  /// **'主密码不正确。'**
  String get loginWrongPassword;

  /// No description provided for @loginTurnstileRequired.
  ///
  /// In zh, this message translates to:
  /// **'实例刚开启了人机验证，请再登录一次。'**
  String get loginTurnstileRequired;

  /// No description provided for @loginTurnstileFailed.
  ///
  /// In zh, this message translates to:
  /// **'人机验证没有通过，请再登录一次。'**
  String get loginTurnstileFailed;

  /// No description provided for @loginTurnstileUnavailable.
  ///
  /// In zh, this message translates to:
  /// **'暂时无法完成人机验证，请稍后再试。'**
  String get loginTurnstileUnavailable;

  /// No description provided for @loginLockedOut.
  ///
  /// In zh, this message translates to:
  /// **'失败次数太多，请 {wait}后再试。'**
  String loginLockedOut(String wait);

  /// No description provided for @loginDisabled.
  ///
  /// In zh, this message translates to:
  /// **'今天的密码登录已暂停，{wait}后恢复。已经登录的设备不受影响。'**
  String loginDisabled(String wait);

  /// No description provided for @loginRateLimited.
  ///
  /// In zh, this message translates to:
  /// **'操作太频繁，请稍后再试。'**
  String get loginRateLimited;

  /// No description provided for @loginBadKdf.
  ///
  /// In zh, this message translates to:
  /// **'服务器给的密钥派生参数不安全或者不支持，已停止。请确认连接的是自己的实例。'**
  String get loginBadKdf;

  /// No description provided for @loginFailed.
  ///
  /// In zh, this message translates to:
  /// **'登录没有成功，请稍后再试。'**
  String get loginFailed;

  /// No description provided for @turnstileTitle.
  ///
  /// In zh, this message translates to:
  /// **'人机验证'**
  String get turnstileTitle;

  /// No description provided for @turnstileIntro.
  ///
  /// In zh, this message translates to:
  /// **'这个实例开启了人机验证。通常几秒钟就会自动通过，有时要点一下。'**
  String get turnstileIntro;

  /// No description provided for @turnstileSlow.
  ///
  /// In zh, this message translates to:
  /// **'还没通过？请更新「Android System WebView」后重试，或在 Web 的设置里关掉人机验证。'**
  String get turnstileSlow;

  /// No description provided for @turnstileSlowOldWebView.
  ///
  /// In zh, this message translates to:
  /// **'还没通过？本机 WebView（{version}）可能太旧，请更新「Android System WebView」后重试，或在 Web 的设置里关掉人机验证。'**
  String turnstileSlowOldWebView(String version);

  /// No description provided for @turnstileLoadFailed.
  ///
  /// In zh, this message translates to:
  /// **'人机验证没有加载出来，请检查网络后重试。'**
  String get turnstileLoadFailed;

  /// No description provided for @turnstileOldServer.
  ///
  /// In zh, this message translates to:
  /// **'实例版本太旧，不支持在 App 里做人机验证。请升级实例，或在 Web 的设置里关掉人机验证。'**
  String get turnstileOldServer;

  /// No description provided for @turnstileRetry.
  ///
  /// In zh, this message translates to:
  /// **'重试'**
  String get turnstileRetry;

  /// No description provided for @instancesTitle.
  ///
  /// In zh, this message translates to:
  /// **'实例'**
  String get instancesTitle;

  /// No description provided for @instancesAdd.
  ///
  /// In zh, this message translates to:
  /// **'添加实例'**
  String get instancesAdd;

  /// No description provided for @instancesCurrent.
  ///
  /// In zh, this message translates to:
  /// **'当前'**
  String get instancesCurrent;

  /// No description provided for @instancesNeedsLogin.
  ///
  /// In zh, this message translates to:
  /// **'要重新登录'**
  String get instancesNeedsLogin;

  /// No description provided for @instancesRemove.
  ///
  /// In zh, this message translates to:
  /// **'移除'**
  String get instancesRemove;

  /// No description provided for @instancesRemoveTitle.
  ///
  /// In zh, this message translates to:
  /// **'移除「{title}」？'**
  String instancesRemoveTitle(String title);

  /// No description provided for @instancesRemoveMessage.
  ///
  /// In zh, this message translates to:
  /// **'本机上它的数据会被删除，并退出登录。服务器上的笔记不受影响。'**
  String get instancesRemoveMessage;

  /// No description provided for @instancesRemovePending.
  ///
  /// In zh, this message translates to:
  /// **'{count, plural, other{有 {count} 项改动未上传，移除后会丢失。}}'**
  String instancesRemovePending(int count);

  /// No description provided for @instancesRemoveOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，没能退出登录。请在 Web 的「设置 · 安全 · 登录的设备」里移除本机。'**
  String get instancesRemoveOffline;

  /// No description provided for @instancesRemoved.
  ///
  /// In zh, this message translates to:
  /// **'已移除'**
  String get instancesRemoved;

  /// No description provided for @instancesServiceToken.
  ///
  /// In zh, this message translates to:
  /// **'服务令牌'**
  String get instancesServiceToken;

  /// No description provided for @serviceTokenSet.
  ///
  /// In zh, this message translates to:
  /// **'已设置'**
  String get serviceTokenSet;

  /// No description provided for @serviceTokenClear.
  ///
  /// In zh, this message translates to:
  /// **'清除'**
  String get serviceTokenClear;

  /// No description provided for @serviceTokenClearTitle.
  ///
  /// In zh, this message translates to:
  /// **'清除服务令牌？'**
  String get serviceTokenClearTitle;

  /// No description provided for @serviceTokenCleared.
  ///
  /// In zh, this message translates to:
  /// **'已清除'**
  String get serviceTokenCleared;

  /// No description provided for @serviceTokenStillRequired.
  ///
  /// In zh, this message translates to:
  /// **'Cloudflare Access 还要求服务令牌，不能清除。'**
  String get serviceTokenStillRequired;

  /// No description provided for @serviceTokenFailed.
  ///
  /// In zh, this message translates to:
  /// **'没有保存成功，请稍后再试。'**
  String get serviceTokenFailed;

  /// No description provided for @homeNeedsLogin.
  ///
  /// In zh, this message translates to:
  /// **'登录已失效，点这里重新登录。本机笔记保留到 {until}。'**
  String homeNeedsLogin(String until);

  /// No description provided for @homeNeedsLoginCleared.
  ///
  /// In zh, this message translates to:
  /// **'登录已失效，本机笔记已清除。点这里重新登录。'**
  String get homeNeedsLoginCleared;

  /// No description provided for @homeSyncOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，改动已存在本机'**
  String get homeSyncOffline;

  /// No description provided for @homeSyncFailed.
  ///
  /// In zh, this message translates to:
  /// **'同步出错了，稍后会再试'**
  String get homeSyncFailed;

  /// No description provided for @homeLockScreenRemoved.
  ///
  /// In zh, this message translates to:
  /// **'手机没有锁屏密码，「只在手机解锁时打开」暂不生效，设回锁屏密码后自动恢复。'**
  String get homeLockScreenRemoved;

  /// No description provided for @homeSyncPaused.
  ///
  /// In zh, this message translates to:
  /// **'服务器今天的请求额度用完了，明天再同步'**
  String get homeSyncPaused;

  /// No description provided for @homeSyncLocked.
  ///
  /// In zh, this message translates to:
  /// **'这个会话在 Web 上锁着屏，解锁后再同步'**
  String get homeSyncLocked;

  /// No description provided for @homeInstanceChanged.
  ///
  /// In zh, this message translates to:
  /// **'这个地址上已经不是原来的实例了，同步已停止。请在实例列表里移除它再重新添加。'**
  String get homeInstanceChanged;

  /// No description provided for @homeServerTooOld.
  ///
  /// In zh, this message translates to:
  /// **'这个实例的版本太旧，同步已停止。请先把实例更新到最新版本。'**
  String get homeServerTooOld;

  /// No description provided for @homeAppTooOld.
  ///
  /// In zh, this message translates to:
  /// **'这个实例需要更新版本的 App，同步已停止。请先更新 App。'**
  String get homeAppTooOld;

  /// No description provided for @tabNotes.
  ///
  /// In zh, this message translates to:
  /// **'笔记'**
  String get tabNotes;

  /// No description provided for @tabSettings.
  ///
  /// In zh, this message translates to:
  /// **'设置'**
  String get tabSettings;

  /// No description provided for @libraryRecent.
  ///
  /// In zh, this message translates to:
  /// **'最新'**
  String get libraryRecent;

  /// No description provided for @libraryFolders.
  ///
  /// In zh, this message translates to:
  /// **'文件夹'**
  String get libraryFolders;

  /// No description provided for @libraryNotes.
  ///
  /// In zh, this message translates to:
  /// **'笔记'**
  String get libraryNotes;

  /// No description provided for @libraryNewNote.
  ///
  /// In zh, this message translates to:
  /// **'新建笔记'**
  String get libraryNewNote;

  /// No description provided for @libraryNewRichNote.
  ///
  /// In zh, this message translates to:
  /// **'新建富文本笔记'**
  String get libraryNewRichNote;

  /// No description provided for @libraryNewMarkdownNote.
  ///
  /// In zh, this message translates to:
  /// **'新建 Markdown 笔记'**
  String get libraryNewMarkdownNote;

  /// No description provided for @libraryMore.
  ///
  /// In zh, this message translates to:
  /// **'更多'**
  String get libraryMore;

  /// No description provided for @libraryTrash.
  ///
  /// In zh, this message translates to:
  /// **'回收站'**
  String get libraryTrash;

  /// No description provided for @librarySwitchInstance.
  ///
  /// In zh, this message translates to:
  /// **'切换实例'**
  String get librarySwitchInstance;

  /// No description provided for @libraryEmpty.
  ///
  /// In zh, this message translates to:
  /// **'这里还没有笔记'**
  String get libraryEmpty;

  /// No description provided for @libraryUntitled.
  ///
  /// In zh, this message translates to:
  /// **'无标题'**
  String get libraryUntitled;

  /// No description provided for @libraryEmptyExcerpt.
  ///
  /// In zh, this message translates to:
  /// **'没有内容'**
  String get libraryEmptyExcerpt;

  /// No description provided for @libraryMarkdownTag.
  ///
  /// In zh, this message translates to:
  /// **'Markdown'**
  String get libraryMarkdownTag;

  /// No description provided for @libraryRejectedTag.
  ///
  /// In zh, this message translates to:
  /// **'没存上'**
  String get libraryRejectedTag;

  /// No description provided for @libraryUnsentOffline.
  ///
  /// In zh, this message translates to:
  /// **'离线，未上传'**
  String get libraryUnsentOffline;

  /// No description provided for @libraryUnsentPaused.
  ///
  /// In zh, this message translates to:
  /// **'暂停写入，未上传'**
  String get libraryUnsentPaused;

  /// No description provided for @libraryPinnedLabel.
  ///
  /// In zh, this message translates to:
  /// **'已置顶'**
  String get libraryPinnedLabel;

  /// No description provided for @folderNew.
  ///
  /// In zh, this message translates to:
  /// **'新建文件夹'**
  String get folderNew;

  /// No description provided for @folderNewChild.
  ///
  /// In zh, this message translates to:
  /// **'新建子文件夹'**
  String get folderNewChild;

  /// No description provided for @folderRename.
  ///
  /// In zh, this message translates to:
  /// **'重命名'**
  String get folderRename;

  /// No description provided for @folderDelete.
  ///
  /// In zh, this message translates to:
  /// **'删除'**
  String get folderDelete;

  /// No description provided for @folderNamePlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'文件夹名称'**
  String get folderNamePlaceholder;

  /// No description provided for @folderNameRequired.
  ///
  /// In zh, this message translates to:
  /// **'请输入文件夹名称'**
  String get folderNameRequired;

  /// No description provided for @folderNameTooLong.
  ///
  /// In zh, this message translates to:
  /// **'文件夹名称最长 200 个字符'**
  String get folderNameTooLong;

  /// No description provided for @folderDeleteTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除文件夹'**
  String get folderDeleteTitle;

  /// No description provided for @folderDeleteMessage.
  ///
  /// In zh, this message translates to:
  /// **'「{name}」和里面的内容会移入回收站，保留期内可恢复。'**
  String folderDeleteMessage(String name);

  /// No description provided for @folderDeleted.
  ///
  /// In zh, this message translates to:
  /// **'已移入回收站'**
  String get folderDeleted;

  /// No description provided for @folderMoveTo.
  ///
  /// In zh, this message translates to:
  /// **'移到…'**
  String get folderMoveTo;

  /// No description provided for @folderMoveTitle.
  ///
  /// In zh, this message translates to:
  /// **'把文件夹移到'**
  String get folderMoveTitle;

  /// No description provided for @folderMoveRoot.
  ///
  /// In zh, this message translates to:
  /// **'最外层'**
  String get folderMoveRoot;

  /// No description provided for @folderMoved.
  ///
  /// In zh, this message translates to:
  /// **'已移动'**
  String get folderMoved;

  /// No description provided for @folderMoveUp.
  ///
  /// In zh, this message translates to:
  /// **'上移'**
  String get folderMoveUp;

  /// No description provided for @folderMoveDown.
  ///
  /// In zh, this message translates to:
  /// **'下移'**
  String get folderMoveDown;

  /// No description provided for @folderCycle.
  ///
  /// In zh, this message translates to:
  /// **'不能把文件夹移到它自己下面。'**
  String get folderCycle;

  /// No description provided for @folderTooDeep.
  ///
  /// In zh, this message translates to:
  /// **'文件夹最多 16 层。'**
  String get folderTooDeep;

  /// No description provided for @folderMissing.
  ///
  /// In zh, this message translates to:
  /// **'这个文件夹已经不在了。'**
  String get folderMissing;

  /// No description provided for @folderSwitchedToManual.
  ///
  /// In zh, this message translates to:
  /// **'文件夹已改为按「自定义」顺序排列，可在 Web 的「设置 · 偏好」里改回。'**
  String get folderSwitchedToManual;

  /// No description provided for @folderShiftOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，调整顺序失败。'**
  String get folderShiftOffline;

  /// No description provided for @dialogCreate.
  ///
  /// In zh, this message translates to:
  /// **'新建'**
  String get dialogCreate;

  /// No description provided for @dialogSave.
  ///
  /// In zh, this message translates to:
  /// **'保存'**
  String get dialogSave;

  /// No description provided for @notePin.
  ///
  /// In zh, this message translates to:
  /// **'置顶'**
  String get notePin;

  /// No description provided for @noteUnpin.
  ///
  /// In zh, this message translates to:
  /// **'取消置顶'**
  String get noteUnpin;

  /// No description provided for @noteMove.
  ///
  /// In zh, this message translates to:
  /// **'移动到…'**
  String get noteMove;

  /// No description provided for @noteDelete.
  ///
  /// In zh, this message translates to:
  /// **'删除'**
  String get noteDelete;

  /// No description provided for @noteDeleted.
  ///
  /// In zh, this message translates to:
  /// **'已移入回收站'**
  String get noteDeleted;

  /// No description provided for @noteMoveTitle.
  ///
  /// In zh, this message translates to:
  /// **'移动笔记'**
  String get noteMoveTitle;

  /// No description provided for @noteMoveRoot.
  ///
  /// In zh, this message translates to:
  /// **'最外层（不放进文件夹）'**
  String get noteMoveRoot;

  /// No description provided for @noteMoved.
  ///
  /// In zh, this message translates to:
  /// **'已移动'**
  String get noteMoved;

  /// No description provided for @notePageMissing.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记不存在，或已被彻底删除。'**
  String get notePageMissing;

  /// No description provided for @notePageNoContent.
  ///
  /// In zh, this message translates to:
  /// **'正文还没下载下来，联网后会自动下载。'**
  String get notePageNoContent;

  /// No description provided for @notePageEdited.
  ///
  /// In zh, this message translates to:
  /// **'编辑于 {time}'**
  String notePageEdited(String time);

  /// No description provided for @trashTitle.
  ///
  /// In zh, this message translates to:
  /// **'回收站'**
  String get trashTitle;

  /// No description provided for @trashHint.
  ///
  /// In zh, this message translates to:
  /// **'回收站里的内容保留 {days} 天，之后自动彻底删除。'**
  String trashHint(int days);

  /// No description provided for @trashEmpty.
  ///
  /// In zh, this message translates to:
  /// **'回收站是空的'**
  String get trashEmpty;

  /// No description provided for @trashFolders.
  ///
  /// In zh, this message translates to:
  /// **'文件夹'**
  String get trashFolders;

  /// No description provided for @trashNotes.
  ///
  /// In zh, this message translates to:
  /// **'笔记'**
  String get trashNotes;

  /// No description provided for @trashRestore.
  ///
  /// In zh, this message translates to:
  /// **'恢复'**
  String get trashRestore;

  /// No description provided for @trashPurge.
  ///
  /// In zh, this message translates to:
  /// **'彻底删除'**
  String get trashPurge;

  /// No description provided for @trashRestored.
  ///
  /// In zh, this message translates to:
  /// **'已恢复'**
  String get trashRestored;

  /// No description provided for @trashRestoredToRoot.
  ///
  /// In zh, this message translates to:
  /// **'原文件夹已不存在，已恢复到最外层。'**
  String get trashRestoredToRoot;

  /// No description provided for @trashPurged.
  ///
  /// In zh, this message translates to:
  /// **'已彻底删除'**
  String get trashPurged;

  /// No description provided for @trashPurgeTitle.
  ///
  /// In zh, this message translates to:
  /// **'彻底删除'**
  String get trashPurgeTitle;

  /// No description provided for @trashPurgeNote.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」将被彻底删除，无法恢复。'**
  String trashPurgeNote(String title);

  /// No description provided for @trashPurgeFolder.
  ///
  /// In zh, this message translates to:
  /// **'文件夹「{name}」和里面的笔记将被彻底删除，无法恢复。'**
  String trashPurgeFolder(String name);

  /// No description provided for @trashDeletedAt.
  ///
  /// In zh, this message translates to:
  /// **'删除于 {time}'**
  String trashDeletedAt(String time);

  /// No description provided for @trashEmptyAll.
  ///
  /// In zh, this message translates to:
  /// **'清空'**
  String get trashEmptyAll;

  /// No description provided for @trashEmptyTitle.
  ///
  /// In zh, this message translates to:
  /// **'清空回收站'**
  String get trashEmptyTitle;

  /// No description provided for @trashEmptyMessage.
  ///
  /// In zh, this message translates to:
  /// **'回收站里的文件夹和笔记将全部彻底删除，无法恢复。'**
  String get trashEmptyMessage;

  /// No description provided for @trashEmptied.
  ///
  /// In zh, this message translates to:
  /// **'回收站已清空'**
  String get trashEmptied;

  /// No description provided for @searchTitle.
  ///
  /// In zh, this message translates to:
  /// **'搜索'**
  String get searchTitle;

  /// No description provided for @searchPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'搜索标题和正文，按回车'**
  String get searchPlaceholder;

  /// No description provided for @searchHint.
  ///
  /// In zh, this message translates to:
  /// **'输入关键词，搜索标题和正文'**
  String get searchHint;

  /// No description provided for @searchEmpty.
  ///
  /// In zh, this message translates to:
  /// **'没有找到匹配的笔记'**
  String get searchEmpty;

  /// No description provided for @noticeConflictCopy.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」在别处也改了正文，这台手机上的版本另存为了冲突副本。'**
  String noticeConflictCopy(String title);

  /// No description provided for @noticeSavedAsNew.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」已在别处彻底删除，这台手机上的改动另存为了新笔记。'**
  String noticeSavedAsNew(String title);

  /// No description provided for @noticeTrashedElsewhere.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」在别处移进了回收站。'**
  String noticeTrashedElsewhere(String title);

  /// No description provided for @noticeRejected.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」保存失败：{reason}。改动留在本机，改好后自动重新保存。'**
  String noticeRejected(String title, String reason);

  /// No description provided for @noticeRejectedTooLarge.
  ///
  /// In zh, this message translates to:
  /// **'太长了'**
  String get noticeRejectedTooLarge;

  /// No description provided for @noticeRejectedInvalid.
  ///
  /// In zh, this message translates to:
  /// **'不符合服务器的要求'**
  String get noticeRejectedInvalid;

  /// No description provided for @noticeRejectedOther.
  ///
  /// In zh, this message translates to:
  /// **'服务器拒绝了'**
  String get noticeRejectedOther;

  /// No description provided for @noticeOpen.
  ///
  /// In zh, this message translates to:
  /// **'查看'**
  String get noticeOpen;

  /// No description provided for @noticeFix.
  ///
  /// In zh, this message translates to:
  /// **'去修改'**
  String get noticeFix;

  /// No description provided for @noticeDiscardNew.
  ///
  /// In zh, this message translates to:
  /// **'丢弃'**
  String get noticeDiscardNew;

  /// No description provided for @noticeDiscardEdit.
  ///
  /// In zh, this message translates to:
  /// **'放弃改动'**
  String get noticeDiscardEdit;

  /// No description provided for @noticeDismiss.
  ///
  /// In zh, this message translates to:
  /// **'知道了'**
  String get noticeDismiss;

  /// No description provided for @noticeDiscardNewTitle.
  ///
  /// In zh, this message translates to:
  /// **'丢弃「{title}」？'**
  String noticeDiscardNewTitle(String title);

  /// No description provided for @noticeDiscardNewMessage.
  ///
  /// In zh, this message translates to:
  /// **'它是新建的，还没存到服务器上，丢弃后就没有了。'**
  String get noticeDiscardNewMessage;

  /// No description provided for @noticeDiscardEditTitle.
  ///
  /// In zh, this message translates to:
  /// **'放弃这次改动？'**
  String get noticeDiscardEditTitle;

  /// No description provided for @noticeDiscardEditMessage.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」会还原成服务器上的版本，这次的改动不保存。'**
  String noticeDiscardEditMessage(String title);

  /// No description provided for @settingsInstance.
  ///
  /// In zh, this message translates to:
  /// **'实例'**
  String get settingsInstance;

  /// No description provided for @settingsManageInstances.
  ///
  /// In zh, this message translates to:
  /// **'管理实例'**
  String get settingsManageInstances;

  /// No description provided for @settingsPreferences.
  ///
  /// In zh, this message translates to:
  /// **'偏好'**
  String get settingsPreferences;

  /// No description provided for @settingsSecurity.
  ///
  /// In zh, this message translates to:
  /// **'安全'**
  String get settingsSecurity;

  /// No description provided for @settingsSyncAndCache.
  ///
  /// In zh, this message translates to:
  /// **'同步和缓存'**
  String get settingsSyncAndCache;

  /// No description provided for @settingsAppearance.
  ///
  /// In zh, this message translates to:
  /// **'外观'**
  String get settingsAppearance;

  /// No description provided for @settingsFollowAccent.
  ///
  /// In zh, this message translates to:
  /// **'跟随手机配色'**
  String get settingsFollowAccent;

  /// No description provided for @settingsFollowAccentFooter.
  ///
  /// In zh, this message translates to:
  /// **'打开后用手机壁纸的颜色作主色（Android 12 起）。'**
  String get settingsFollowAccentFooter;

  /// No description provided for @settingsAppIcon.
  ///
  /// In zh, this message translates to:
  /// **'启动图标'**
  String get settingsAppIcon;

  /// No description provided for @settingsAppIconNib.
  ///
  /// In zh, this message translates to:
  /// **'笔尖'**
  String get settingsAppIconNib;

  /// No description provided for @settingsAppIconNoteLock.
  ///
  /// In zh, this message translates to:
  /// **'便签'**
  String get settingsAppIconNoteLock;

  /// No description provided for @settingsAppIconFooter.
  ///
  /// In zh, this message translates to:
  /// **'换了之后 App 会从新图标重新打开。'**
  String get settingsAppIconFooter;

  /// No description provided for @settingsSync.
  ///
  /// In zh, this message translates to:
  /// **'同步'**
  String get settingsSync;

  /// No description provided for @settingsLastSynced.
  ///
  /// In zh, this message translates to:
  /// **'上次同步'**
  String get settingsLastSynced;

  /// No description provided for @settingsNeverSynced.
  ///
  /// In zh, this message translates to:
  /// **'还没同步过'**
  String get settingsNeverSynced;

  /// No description provided for @settingsPending.
  ///
  /// In zh, this message translates to:
  /// **'等待上传的改动'**
  String get settingsPending;

  /// No description provided for @settingsSyncNow.
  ///
  /// In zh, this message translates to:
  /// **'立即同步'**
  String get settingsSyncNow;

  /// No description provided for @settingsPreferencesFooter.
  ///
  /// In zh, this message translates to:
  /// **'新建笔记的默认类型、界面语言在 Web 的「设置 · 偏好」里改。'**
  String get settingsPreferencesFooter;

  /// No description provided for @settingsAbout.
  ///
  /// In zh, this message translates to:
  /// **'关于'**
  String get settingsAbout;

  /// No description provided for @settingsVersion.
  ///
  /// In zh, this message translates to:
  /// **'版本'**
  String get settingsVersion;

  /// No description provided for @settingsHelp.
  ///
  /// In zh, this message translates to:
  /// **'帮助'**
  String get settingsHelp;

  /// No description provided for @settingsDownloadPage.
  ///
  /// In zh, this message translates to:
  /// **'官网的下载页'**
  String get settingsDownloadPage;

  /// No description provided for @settingsUpdateCheck.
  ///
  /// In zh, this message translates to:
  /// **'检查更新'**
  String get settingsUpdateCheck;

  /// No description provided for @settingsUpdateEvery.
  ///
  /// In zh, this message translates to:
  /// **'每 {days} 天'**
  String settingsUpdateEvery(int days);

  /// No description provided for @settingsUpdateOff.
  ///
  /// In zh, this message translates to:
  /// **'关闭'**
  String get settingsUpdateOff;

  /// No description provided for @settingsUpdateNow.
  ///
  /// In zh, this message translates to:
  /// **'立即检查更新'**
  String get settingsUpdateNow;

  /// No description provided for @settingsUpdateChecking.
  ///
  /// In zh, this message translates to:
  /// **'检查中'**
  String get settingsUpdateChecking;

  /// No description provided for @settingsUpdateDownloading.
  ///
  /// In zh, this message translates to:
  /// **'下载中 {percent}%'**
  String settingsUpdateDownloading(int percent);

  /// No description provided for @settingsUpdateInstall.
  ///
  /// In zh, this message translates to:
  /// **'安装 {version}'**
  String settingsUpdateInstall(String version);

  /// No description provided for @settingsUpdateFooter.
  ///
  /// In zh, this message translates to:
  /// **'由你的实例到 GitHub 查询和下载。'**
  String get settingsUpdateFooter;

  /// No description provided for @updateTitle.
  ///
  /// In zh, this message translates to:
  /// **'新版本 {version}'**
  String updateTitle(String version);

  /// No description provided for @updateSize.
  ///
  /// In zh, this message translates to:
  /// **'大小 {size}'**
  String updateSize(String size);

  /// No description provided for @updateConfirm.
  ///
  /// In zh, this message translates to:
  /// **'更新'**
  String get updateConfirm;

  /// No description provided for @updateStarted.
  ///
  /// In zh, this message translates to:
  /// **'开始下载，进度在通知栏'**
  String get updateStarted;

  /// No description provided for @updateLatest.
  ///
  /// In zh, this message translates to:
  /// **'已是最新版本'**
  String get updateLatest;

  /// No description provided for @updateNeedsLogin.
  ///
  /// In zh, this message translates to:
  /// **'先登录实例'**
  String get updateNeedsLogin;

  /// No description provided for @updateInstanceTooOld.
  ///
  /// In zh, this message translates to:
  /// **'实例还不支持，先升级实例'**
  String get updateInstanceTooOld;

  /// No description provided for @updateInstanceUnreachable.
  ///
  /// In zh, this message translates to:
  /// **'连不上实例'**
  String get updateInstanceUnreachable;

  /// No description provided for @updateUnavailable.
  ///
  /// In zh, this message translates to:
  /// **'实例查不到新版本，稍后再试'**
  String get updateUnavailable;

  /// No description provided for @updateAndroidTooOld.
  ///
  /// In zh, this message translates to:
  /// **'新版本 {version} 不支持这台手机的系统'**
  String updateAndroidTooOld(String version);

  /// No description provided for @updateStopTitle.
  ///
  /// In zh, this message translates to:
  /// **'停止下载？'**
  String get updateStopTitle;

  /// No description provided for @updateStopConfirm.
  ///
  /// In zh, this message translates to:
  /// **'停止'**
  String get updateStopConfirm;

  /// No description provided for @updateStopKeep.
  ///
  /// In zh, this message translates to:
  /// **'继续下载'**
  String get updateStopKeep;

  /// No description provided for @updateNoticeChannel.
  ///
  /// In zh, this message translates to:
  /// **'App 更新'**
  String get updateNoticeChannel;

  /// No description provided for @updateNoticeDownloading.
  ///
  /// In zh, this message translates to:
  /// **'正在下载 SecureNote {version}'**
  String updateNoticeDownloading(String version);

  /// No description provided for @updateNoticeReady.
  ///
  /// In zh, this message translates to:
  /// **'SecureNote {version} 已下载'**
  String updateNoticeReady(String version);

  /// No description provided for @updateNoticeReadyText.
  ///
  /// In zh, this message translates to:
  /// **'点此安装'**
  String get updateNoticeReadyText;

  /// No description provided for @updateNoticeFailed.
  ///
  /// In zh, this message translates to:
  /// **'更新没有下载完'**
  String get updateNoticeFailed;

  /// No description provided for @updateNoticeFailedText.
  ///
  /// In zh, this message translates to:
  /// **'点此回到 App'**
  String get updateNoticeFailedText;

  /// No description provided for @updateFailedNetwork.
  ///
  /// In zh, this message translates to:
  /// **'下载中断，再点更新会接着下'**
  String get updateFailedNetwork;

  /// No description provided for @updateFailedSpace.
  ///
  /// In zh, this message translates to:
  /// **'手机空间不够'**
  String get updateFailedSpace;

  /// No description provided for @updateFailedSession.
  ///
  /// In zh, this message translates to:
  /// **'登录已失效，重新登录后再更新'**
  String get updateFailedSession;

  /// No description provided for @updateFailedUntrusted.
  ///
  /// In zh, this message translates to:
  /// **'安装包没通过核对，已删除'**
  String get updateFailedUntrusted;

  /// No description provided for @updateFailedInstaller.
  ///
  /// In zh, this message translates to:
  /// **'打不开系统的安装界面'**
  String get updateFailedInstaller;

  /// No description provided for @updateFailedOther.
  ///
  /// In zh, this message translates to:
  /// **'没有下载成功，稍后再试'**
  String get updateFailedOther;

  /// No description provided for @settingsLogout.
  ///
  /// In zh, this message translates to:
  /// **'登出'**
  String get settingsLogout;

  /// No description provided for @settingsLogoutTitle.
  ///
  /// In zh, this message translates to:
  /// **'登出「{title}」？'**
  String settingsLogoutTitle(String title);

  /// No description provided for @settingsLogoutMessage.
  ///
  /// In zh, this message translates to:
  /// **'本机上它的数据会被删除，重新登录后再同步下来。服务器上的笔记不受影响。'**
  String get settingsLogoutMessage;

  /// No description provided for @settingsLogoutPending.
  ///
  /// In zh, this message translates to:
  /// **'{count, plural, other{有 {count} 项改动未上传，登出后会丢失。}}'**
  String settingsLogoutPending(int count);

  /// No description provided for @loginKeptPending.
  ///
  /// In zh, this message translates to:
  /// **'{count, plural, other{有 {count} 项改动未上传，{until} 前登录会自动上传，否则清除。}}'**
  String loginKeptPending(int count, String until);

  /// No description provided for @settingsLogoutOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，没能退出登录。请在 Web 的「设置 · 安全 · 登录的设备」里移除本机。'**
  String get settingsLogoutOffline;

  /// No description provided for @noteMoveShort.
  ///
  /// In zh, this message translates to:
  /// **'移动'**
  String get noteMoveShort;

  /// No description provided for @settingsSort.
  ///
  /// In zh, this message translates to:
  /// **'排序'**
  String get settingsSort;

  /// No description provided for @settingsFolderSort.
  ///
  /// In zh, this message translates to:
  /// **'文件夹的排序'**
  String get settingsFolderSort;

  /// No description provided for @settingsNoteSort.
  ///
  /// In zh, this message translates to:
  /// **'笔记的排序'**
  String get settingsNoteSort;

  /// No description provided for @settingsSortFooter.
  ///
  /// In zh, this message translates to:
  /// **'在文件夹菜单里上移、下移会切换成「自定义」。置顶的笔记始终在最前。'**
  String get settingsSortFooter;

  /// No description provided for @settingsSortOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，保存失败。'**
  String get settingsSortOffline;

  /// No description provided for @settingsTime.
  ///
  /// In zh, this message translates to:
  /// **'时间'**
  String get settingsTime;

  /// No description provided for @settingsTimeDisplay.
  ///
  /// In zh, this message translates to:
  /// **'时间显示'**
  String get settingsTimeDisplay;

  /// No description provided for @settingsTimeDisplayLocal.
  ///
  /// In zh, this message translates to:
  /// **'本地时间'**
  String get settingsTimeDisplayLocal;

  /// No description provided for @settingsTimeDisplayUtc.
  ///
  /// In zh, this message translates to:
  /// **'UTC'**
  String get settingsTimeDisplayUtc;

  /// No description provided for @settingsTimeDisplayFooter.
  ///
  /// In zh, this message translates to:
  /// **'选 UTC 时，完整的时间后面带「UTC」。'**
  String get settingsTimeDisplayFooter;

  /// No description provided for @settingsEditor.
  ///
  /// In zh, this message translates to:
  /// **'编辑'**
  String get settingsEditor;

  /// No description provided for @settingsEndSpace.
  ///
  /// In zh, this message translates to:
  /// **'编辑区底部留白'**
  String get settingsEndSpace;

  /// No description provided for @settingsEndSpacePercent.
  ///
  /// In zh, this message translates to:
  /// **'留白占可见高度'**
  String get settingsEndSpacePercent;

  /// No description provided for @settingsEndSpaceFooter.
  ///
  /// In zh, this message translates to:
  /// **'写到最后时，最后一行能往上滚，不必贴着底边。'**
  String get settingsEndSpaceFooter;

  /// No description provided for @settingsExternalMedia.
  ///
  /// In zh, this message translates to:
  /// **'外部图片和媒体'**
  String get settingsExternalMedia;

  /// No description provided for @settingsExternalMediaNormal.
  ///
  /// In zh, this message translates to:
  /// **'普通笔记'**
  String get settingsExternalMediaNormal;

  /// No description provided for @settingsExternalMediaNormalTitle.
  ///
  /// In zh, this message translates to:
  /// **'普通笔记里的外部图片和媒体'**
  String get settingsExternalMediaNormalTitle;

  /// No description provided for @settingsExternalMediaVaultTitle.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本里的外部图片和媒体'**
  String get settingsExternalMediaVaultTitle;

  /// No description provided for @settingsExternalMediaClick.
  ///
  /// In zh, this message translates to:
  /// **'点击后加载'**
  String get settingsExternalMediaClick;

  /// No description provided for @settingsExternalMediaProxy.
  ///
  /// In zh, this message translates to:
  /// **'安全加载'**
  String get settingsExternalMediaProxy;

  /// No description provided for @settingsExternalMediaAlways.
  ///
  /// In zh, this message translates to:
  /// **'始终加载'**
  String get settingsExternalMediaAlways;

  /// No description provided for @settingsExternalMediaNever.
  ///
  /// In zh, this message translates to:
  /// **'不加载'**
  String get settingsExternalMediaNever;

  /// No description provided for @settingsExternalMediaFooter.
  ///
  /// In zh, this message translates to:
  /// **'加载外部图片会让那个网站知道此刻有人在看这张图，并得到你的 IP。'**
  String get settingsExternalMediaFooter;

  /// No description provided for @settingsExternalMediaProxyFooter.
  ///
  /// In zh, this message translates to:
  /// **'图片由实例代取：图床看不到你的 IP，但会看到实例的域名。视频和音频点击后直连。'**
  String get settingsExternalMediaProxyFooter;

  /// No description provided for @settingsExternalMediaVaultFooter.
  ///
  /// In zh, this message translates to:
  /// **'与普通笔记分开设置。'**
  String get settingsExternalMediaVaultFooter;

  /// No description provided for @settingsPreferenceOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，保存失败。'**
  String get settingsPreferenceOffline;

  /// No description provided for @sortManual.
  ///
  /// In zh, this message translates to:
  /// **'自定义（上移、下移调整）'**
  String get sortManual;

  /// No description provided for @sortNameAsc.
  ///
  /// In zh, this message translates to:
  /// **'名称 A → Z'**
  String get sortNameAsc;

  /// No description provided for @sortNameDesc.
  ///
  /// In zh, this message translates to:
  /// **'名称 Z → A'**
  String get sortNameDesc;

  /// No description provided for @sortCreatedDesc.
  ///
  /// In zh, this message translates to:
  /// **'创建时间，新的在前'**
  String get sortCreatedDesc;

  /// No description provided for @sortCreatedAsc.
  ///
  /// In zh, this message translates to:
  /// **'创建时间，旧的在前'**
  String get sortCreatedAsc;

  /// No description provided for @sortModifiedDesc.
  ///
  /// In zh, this message translates to:
  /// **'修改时间，新的在前'**
  String get sortModifiedDesc;

  /// No description provided for @sortModifiedAsc.
  ///
  /// In zh, this message translates to:
  /// **'修改时间，旧的在前'**
  String get sortModifiedAsc;

  /// No description provided for @sortEditedDesc.
  ///
  /// In zh, this message translates to:
  /// **'编辑时间，新的在前'**
  String get sortEditedDesc;

  /// No description provided for @sortEditedAsc.
  ///
  /// In zh, this message translates to:
  /// **'编辑时间，旧的在前'**
  String get sortEditedAsc;

  /// No description provided for @sortTitleAsc.
  ///
  /// In zh, this message translates to:
  /// **'标题 A → Z'**
  String get sortTitleAsc;

  /// No description provided for @sortTitleDesc.
  ///
  /// In zh, this message translates to:
  /// **'标题 Z → A'**
  String get sortTitleDesc;

  /// No description provided for @editorEdit.
  ///
  /// In zh, this message translates to:
  /// **'编辑'**
  String get editorEdit;

  /// No description provided for @editorDone.
  ///
  /// In zh, this message translates to:
  /// **'完成'**
  String get editorDone;

  /// No description provided for @outlineTitle.
  ///
  /// In zh, this message translates to:
  /// **'目录'**
  String get outlineTitle;

  /// No description provided for @outlineEmpty.
  ///
  /// In zh, this message translates to:
  /// **'没有标题'**
  String get outlineEmpty;

  /// No description provided for @outlineUntitled.
  ///
  /// In zh, this message translates to:
  /// **'（空标题）'**
  String get outlineUntitled;

  /// No description provided for @readingOpen.
  ///
  /// In zh, this message translates to:
  /// **'全屏阅读'**
  String get readingOpen;

  /// No description provided for @readingClose.
  ///
  /// In zh, this message translates to:
  /// **'退出'**
  String get readingClose;

  /// No description provided for @editorTitlePlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'无标题'**
  String get editorTitlePlaceholder;

  /// No description provided for @editorViewSource.
  ///
  /// In zh, this message translates to:
  /// **'源码'**
  String get editorViewSource;

  /// No description provided for @editorViewPreview.
  ///
  /// In zh, this message translates to:
  /// **'预览'**
  String get editorViewPreview;

  /// No description provided for @saveClean.
  ///
  /// In zh, this message translates to:
  /// **'已保存'**
  String get saveClean;

  /// No description provided for @saveDirty.
  ///
  /// In zh, this message translates to:
  /// **'有未保存的改动'**
  String get saveDirty;

  /// No description provided for @saveSaving.
  ///
  /// In zh, this message translates to:
  /// **'正在保存…'**
  String get saveSaving;

  /// No description provided for @saveOffline.
  ///
  /// In zh, this message translates to:
  /// **'离线，稍后自动重试'**
  String get saveOffline;

  /// No description provided for @saveWriteProtected.
  ///
  /// In zh, this message translates to:
  /// **'写保护中，改动存在本机'**
  String get saveWriteProtected;

  /// No description provided for @saveQuotaExhausted.
  ///
  /// In zh, this message translates to:
  /// **'今日额度已用完，改动存在本机'**
  String get saveQuotaExhausted;

  /// No description provided for @saveRejected.
  ///
  /// In zh, this message translates to:
  /// **'保存失败'**
  String get saveRejected;

  /// No description provided for @editorReadOnlyTrashed.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记在回收站里，恢复后才能编辑。'**
  String get editorReadOnlyTrashed;

  /// No description provided for @noteUnsentOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，已存在本机，连上后自动上传。'**
  String get noteUnsentOffline;

  /// No description provided for @noteUnsentPaused.
  ///
  /// In zh, this message translates to:
  /// **'暂停写入中，已存在本机，恢复后自动上传。'**
  String get noteUnsentPaused;

  /// No description provided for @vaultNoteOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，私密笔记暂时只读。'**
  String get vaultNoteOffline;

  /// No description provided for @vaultNoteUnsent.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，保存失败。离开此页内容会丢失。'**
  String get vaultNoteUnsent;

  /// No description provided for @vaultNoteLost.
  ///
  /// In zh, this message translates to:
  /// **'新笔记保存失败，内容没有保留。'**
  String get vaultNoteLost;

  /// No description provided for @vaultNewOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，不能新建私密笔记。'**
  String get vaultNewOffline;

  /// No description provided for @vaultNewFailed.
  ///
  /// In zh, this message translates to:
  /// **'现在不能新建私密笔记，请稍后再试。'**
  String get vaultNewFailed;

  /// No description provided for @vaultChangeOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，私密笔记本暂时只读。'**
  String get vaultChangeOffline;

  /// No description provided for @vaultChangeFailed.
  ///
  /// In zh, this message translates to:
  /// **'现在改不了私密笔记本，请稍后再试。'**
  String get vaultChangeFailed;

  /// No description provided for @editorReadOnlyNewer.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记由更新的版本创建，请更新 App 后再编辑。'**
  String get editorReadOnlyNewer;

  /// No description provided for @editorReadOnlyInvalid.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记的内容格式有误，已改为只读。'**
  String get editorReadOnlyInvalid;

  /// No description provided for @editorReadOnlyUnknownFormat.
  ///
  /// In zh, this message translates to:
  /// **'当前版本不认识这种笔记类型，请更新 App 后再打开。'**
  String get editorReadOnlyUnknownFormat;

  /// No description provided for @editorWebViewOutdated.
  ///
  /// In zh, this message translates to:
  /// **'需要 Android System WebView {min} 或更高版本（本机是 {current}），请更新。现在只显示纯文本（Markdown 源码，一些符号前会有转义用的反斜杠）。'**
  String editorWebViewOutdated(String min, String current);

  /// No description provided for @editorWebViewMissing.
  ///
  /// In zh, this message translates to:
  /// **'没有可用的版本'**
  String get editorWebViewMissing;

  /// No description provided for @notePageNotDownloaded.
  ///
  /// In zh, this message translates to:
  /// **'正文还没下载到这台手机上，联网后再打开。'**
  String get notePageNotDownloaded;

  /// No description provided for @editorExternalMedia.
  ///
  /// In zh, this message translates to:
  /// **'本篇有 {count} 个外部媒体未加载'**
  String editorExternalMedia(int count);

  /// No description provided for @editorExternalMediaBlocked.
  ///
  /// In zh, this message translates to:
  /// **'本篇有 {count} 个外部媒体，按设置不加载'**
  String editorExternalMediaBlocked(int count);

  /// No description provided for @editorLoadExternalMedia.
  ///
  /// In zh, this message translates to:
  /// **'全部加载'**
  String get editorLoadExternalMedia;

  /// No description provided for @editorNoticeAttachmentsDisabled.
  ///
  /// In zh, this message translates to:
  /// **'此实例未启用附件，不能插入图片和文件。可以用 https:// 开头的外部图片。'**
  String get editorNoticeAttachmentsDisabled;

  /// No description provided for @editorNoticeUploadUnavailable.
  ///
  /// In zh, this message translates to:
  /// **'现在不能上传文件。'**
  String get editorNoticeUploadUnavailable;

  /// No description provided for @editorNoticeSizeWarning.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记快到大小上限了，建议拆分。'**
  String get editorNoticeSizeWarning;

  /// No description provided for @editorNoticeSizeExceeded.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记超过了大小上限，存不到服务器上。请删减或拆分。'**
  String get editorNoticeSizeExceeded;

  /// No description provided for @editorNoticeExternalMediaRejected.
  ///
  /// In zh, this message translates to:
  /// **'外部图片和媒体的地址必须以 https:// 开头。'**
  String get editorNoticeExternalMediaRejected;

  /// No description provided for @editorTooLarge.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记超过了大小上限，存不到服务器上。改动存在本机，请删减或拆分。'**
  String get editorTooLarge;

  /// No description provided for @editorConflictCopied.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记在别处被修改了，你的版本已另存为冲突副本。'**
  String get editorConflictCopied;

  /// No description provided for @editorRemoteUpdated.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记在别处被修改，已载入最新内容。'**
  String get editorRemoteUpdated;

  /// No description provided for @editorGone.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记已在别处被彻底删除，你的修改已另存为新笔记。'**
  String get editorGone;

  /// No description provided for @noteRejectedNew.
  ///
  /// In zh, this message translates to:
  /// **'新笔记保存失败：{reason}。改好后自动重新保存，不改就离开会丢弃这篇笔记。'**
  String noteRejectedNew(String reason);

  /// No description provided for @noteRejectedEdit.
  ///
  /// In zh, this message translates to:
  /// **'保存失败：{reason}。改好后自动重新保存，不改就离开会放弃这次改动。'**
  String noteRejectedEdit(String reason);

  /// No description provided for @noteDiscardedNew.
  ///
  /// In zh, this message translates to:
  /// **'已丢弃这篇新笔记'**
  String get noteDiscardedNew;

  /// No description provided for @noteDiscardedEdit.
  ///
  /// In zh, this message translates to:
  /// **'已放弃改动，还原成服务器上的版本'**
  String get noteDiscardedEdit;

  /// No description provided for @convertToMarkdown.
  ///
  /// In zh, this message translates to:
  /// **'转换为 Markdown 笔记'**
  String get convertToMarkdown;

  /// No description provided for @convertToRich.
  ///
  /// In zh, this message translates to:
  /// **'转换为富文本笔记'**
  String get convertToRich;

  /// No description provided for @convertTitle.
  ///
  /// In zh, this message translates to:
  /// **'转换笔记类型'**
  String get convertTitle;

  /// No description provided for @convertToMarkdownLoss.
  ///
  /// In zh, this message translates to:
  /// **'图片宽度等 Markdown 表达不了的内容会丢失。'**
  String get convertToMarkdownLoss;

  /// No description provided for @convertToRichLoss.
  ///
  /// In zh, this message translates to:
  /// **'编辑器不认识的语法会变成普通文字，源码的排版不再保留。'**
  String get convertToRichLoss;

  /// No description provided for @convertInPlace.
  ///
  /// In zh, this message translates to:
  /// **'转换'**
  String get convertInPlace;

  /// No description provided for @convertAsCopy.
  ///
  /// In zh, this message translates to:
  /// **'转换为副本'**
  String get convertAsCopy;

  /// No description provided for @convertTooLarge.
  ///
  /// In zh, this message translates to:
  /// **'转换成富文本后超过大小上限，无法转换。'**
  String get convertTooLarge;

  /// No description provided for @convertFailed.
  ///
  /// In zh, this message translates to:
  /// **'转换失败，请稍后再试。'**
  String get convertFailed;

  /// No description provided for @convertConverted.
  ///
  /// In zh, this message translates to:
  /// **'已转换'**
  String get convertConverted;

  /// No description provided for @convertCopied.
  ///
  /// In zh, this message translates to:
  /// **'已转换为副本'**
  String get convertCopied;

  /// No description provided for @toolbarLabel.
  ///
  /// In zh, this message translates to:
  /// **'格式工具栏'**
  String get toolbarLabel;

  /// No description provided for @toolUndo.
  ///
  /// In zh, this message translates to:
  /// **'撤销'**
  String get toolUndo;

  /// No description provided for @toolRedo.
  ///
  /// In zh, this message translates to:
  /// **'重做'**
  String get toolRedo;

  /// No description provided for @toolHeadingLevel.
  ///
  /// In zh, this message translates to:
  /// **'标题级别'**
  String get toolHeadingLevel;

  /// No description provided for @toolParagraph.
  ///
  /// In zh, this message translates to:
  /// **'正文'**
  String get toolParagraph;

  /// No description provided for @toolHeading.
  ///
  /// In zh, this message translates to:
  /// **'标题 {level}'**
  String toolHeading(int level);

  /// No description provided for @toolBold.
  ///
  /// In zh, this message translates to:
  /// **'加粗'**
  String get toolBold;

  /// No description provided for @toolItalic.
  ///
  /// In zh, this message translates to:
  /// **'斜体'**
  String get toolItalic;

  /// No description provided for @toolStrike.
  ///
  /// In zh, this message translates to:
  /// **'删除线'**
  String get toolStrike;

  /// No description provided for @toolCode.
  ///
  /// In zh, this message translates to:
  /// **'行内代码'**
  String get toolCode;

  /// No description provided for @toolHighlight.
  ///
  /// In zh, this message translates to:
  /// **'高亮'**
  String get toolHighlight;

  /// No description provided for @toolTextColor.
  ///
  /// In zh, this message translates to:
  /// **'文字颜色'**
  String get toolTextColor;

  /// No description provided for @toolClearFormat.
  ///
  /// In zh, this message translates to:
  /// **'清除格式'**
  String get toolClearFormat;

  /// No description provided for @toolBulletList.
  ///
  /// In zh, this message translates to:
  /// **'无序列表'**
  String get toolBulletList;

  /// No description provided for @toolOrderedList.
  ///
  /// In zh, this message translates to:
  /// **'有序列表'**
  String get toolOrderedList;

  /// No description provided for @toolTaskList.
  ///
  /// In zh, this message translates to:
  /// **'任务列表'**
  String get toolTaskList;

  /// No description provided for @toolBlockquote.
  ///
  /// In zh, this message translates to:
  /// **'引用'**
  String get toolBlockquote;

  /// No description provided for @toolCodeBlock.
  ///
  /// In zh, this message translates to:
  /// **'代码块'**
  String get toolCodeBlock;

  /// No description provided for @toolTable.
  ///
  /// In zh, this message translates to:
  /// **'表格'**
  String get toolTable;

  /// No description provided for @toolHorizontalRule.
  ///
  /// In zh, this message translates to:
  /// **'分隔线'**
  String get toolHorizontalRule;

  /// No description provided for @toolLink.
  ///
  /// In zh, this message translates to:
  /// **'链接'**
  String get toolLink;

  /// No description provided for @toolImage.
  ///
  /// In zh, this message translates to:
  /// **'图片'**
  String get toolImage;

  /// No description provided for @toolImageTitle.
  ///
  /// In zh, this message translates to:
  /// **'插入外部图片'**
  String get toolImageTitle;

  /// No description provided for @toolInlineMath.
  ///
  /// In zh, this message translates to:
  /// **'行内公式'**
  String get toolInlineMath;

  /// No description provided for @toolBlockMath.
  ///
  /// In zh, this message translates to:
  /// **'公式块'**
  String get toolBlockMath;

  /// No description provided for @toolDiagram.
  ///
  /// In zh, this message translates to:
  /// **'图表'**
  String get toolDiagram;

  /// No description provided for @toolCustomColor.
  ///
  /// In zh, this message translates to:
  /// **'自定义颜色'**
  String get toolCustomColor;

  /// No description provided for @toolTextColorDefault.
  ///
  /// In zh, this message translates to:
  /// **'默认颜色'**
  String get toolTextColorDefault;

  /// No description provided for @toolHighlightNone.
  ///
  /// In zh, this message translates to:
  /// **'去掉高亮'**
  String get toolHighlightNone;

  /// No description provided for @toolColorNames.
  ///
  /// In zh, this message translates to:
  /// **'red:红,orange:橙,yellow:黄,green:绿,blue:蓝,purple:紫,gray:灰'**
  String get toolColorNames;

  /// No description provided for @toolHighlightColorNames.
  ///
  /// In zh, this message translates to:
  /// **'yellow:黄（默认）,red:红,orange:橙,green:绿,blue:蓝,purple:紫,gray:灰'**
  String get toolHighlightColorNames;

  /// No description provided for @toolImageSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'插入图片'**
  String get toolImageSheetTitle;

  /// No description provided for @toolImagePhotos.
  ///
  /// In zh, this message translates to:
  /// **'从相册选择'**
  String get toolImagePhotos;

  /// No description provided for @toolImageCamera.
  ///
  /// In zh, this message translates to:
  /// **'拍照'**
  String get toolImageCamera;

  /// No description provided for @toolImageUrl.
  ///
  /// In zh, this message translates to:
  /// **'填外部图片地址'**
  String get toolImageUrl;

  /// No description provided for @toolUpload.
  ///
  /// In zh, this message translates to:
  /// **'上传图片、视频或文件'**
  String get toolUpload;

  /// No description provided for @uploadRefusedTooLarge.
  ///
  /// In zh, this message translates to:
  /// **'「{name}」超过单个附件的大小上限（{max}），没有上传。'**
  String uploadRefusedTooLarge(String name, String max);

  /// No description provided for @uploadRefusedVideo.
  ///
  /// In zh, this message translates to:
  /// **'此实例不允许上传视频，「{name}」未上传。可在 Web 的设置 · 附件存储里打开。'**
  String uploadRefusedVideo(Object name);

  /// No description provided for @uploadRefusedEmpty.
  ///
  /// In zh, this message translates to:
  /// **'「{name}」是空文件，没有上传。'**
  String uploadRefusedEmpty(Object name);

  /// No description provided for @uploadRefusedDisabled.
  ///
  /// In zh, this message translates to:
  /// **'此实例未启用附件。'**
  String get uploadRefusedDisabled;

  /// No description provided for @uploadAddFailed.
  ///
  /// In zh, this message translates to:
  /// **'「{name}」没有加进笔记：读不出这个文件。'**
  String uploadAddFailed(Object name);

  /// No description provided for @uploadPickFailed.
  ///
  /// In zh, this message translates to:
  /// **'打不开选择器。'**
  String get uploadPickFailed;

  /// No description provided for @uploadingFiles.
  ///
  /// In zh, this message translates to:
  /// **'正在上传 {count} 个文件（{percent}%）'**
  String uploadingFiles(int count, int percent);

  /// No description provided for @uploadingWaiting.
  ///
  /// In zh, this message translates to:
  /// **'{count} 个文件等着上传，联网后自动上传'**
  String uploadingWaiting(Object count);

  /// No description provided for @noticeUploadFailed.
  ///
  /// In zh, this message translates to:
  /// **'「{name}」上传失败：{reason}。笔记里显示为「附件不可用」，可以删掉。'**
  String noticeUploadFailed(String name, String reason);

  /// No description provided for @uploadReasonTooLarge.
  ///
  /// In zh, this message translates to:
  /// **'超过单个附件的大小上限'**
  String get uploadReasonTooLarge;

  /// No description provided for @uploadReasonStorageFull.
  ///
  /// In zh, this message translates to:
  /// **'附件总容量已达上限'**
  String get uploadReasonStorageFull;

  /// No description provided for @uploadReasonVideo.
  ///
  /// In zh, this message translates to:
  /// **'此实例不允许上传视频'**
  String get uploadReasonVideo;

  /// No description provided for @uploadReasonDisabled.
  ///
  /// In zh, this message translates to:
  /// **'此实例未启用附件'**
  String get uploadReasonDisabled;

  /// No description provided for @uploadReasonGone.
  ///
  /// In zh, this message translates to:
  /// **'这个附件已被删除'**
  String get uploadReasonGone;

  /// No description provided for @uploadReasonMissing.
  ///
  /// In zh, this message translates to:
  /// **'这台手机上的文件不见了'**
  String get uploadReasonMissing;

  /// No description provided for @uploadReasonOther.
  ///
  /// In zh, this message translates to:
  /// **'服务器不接受这个文件'**
  String get uploadReasonOther;

  /// No description provided for @attachmentDownloading.
  ///
  /// In zh, this message translates to:
  /// **'正在下载「{name}」'**
  String attachmentDownloading(Object name);

  /// No description provided for @attachmentDownloadFailed.
  ///
  /// In zh, this message translates to:
  /// **'下载失败，请稍后再试。'**
  String get attachmentDownloadFailed;

  /// No description provided for @attachmentUnavailable.
  ///
  /// In zh, this message translates to:
  /// **'这个附件不可用。'**
  String get attachmentUnavailable;

  /// No description provided for @attachmentNoApp.
  ///
  /// In zh, this message translates to:
  /// **'手机上没有能打开这种文件的应用。'**
  String get attachmentNoApp;

  /// No description provided for @settingsAttachmentsSection.
  ///
  /// In zh, this message translates to:
  /// **'附件'**
  String get settingsAttachmentsSection;

  /// No description provided for @settingsCacheLimit.
  ///
  /// In zh, this message translates to:
  /// **'缓存上限'**
  String get settingsCacheLimit;

  /// No description provided for @settingsCacheUsed.
  ///
  /// In zh, this message translates to:
  /// **'已用 {size}'**
  String settingsCacheUsed(Object size);

  /// No description provided for @settingsClearCache.
  ///
  /// In zh, this message translates to:
  /// **'清空缓存'**
  String get settingsClearCache;

  /// No description provided for @settingsClearCacheMessage.
  ///
  /// In zh, this message translates to:
  /// **'删掉这台手机上缓存的附件，用到时再下载。还没传完的不会删。'**
  String get settingsClearCacheMessage;

  /// No description provided for @settingsCacheCleared.
  ///
  /// In zh, this message translates to:
  /// **'已清空缓存'**
  String get settingsCacheCleared;

  /// No description provided for @settingsPrefetchImages.
  ///
  /// In zh, this message translates to:
  /// **'Wi-Fi 下预先下载图片'**
  String get settingsPrefetchImages;

  /// No description provided for @settingsAttachmentsHint.
  ///
  /// In zh, this message translates to:
  /// **'缓存满了先删最久没看的。预先下载的图片断网也能看。'**
  String get settingsAttachmentsHint;

  /// No description provided for @shareAction.
  ///
  /// In zh, this message translates to:
  /// **'分享'**
  String get shareAction;

  /// No description provided for @shareTitle.
  ///
  /// In zh, this message translates to:
  /// **'分享「{title}」'**
  String shareTitle(String title);

  /// No description provided for @shareIntro.
  ///
  /// In zh, this message translates to:
  /// **'拿到链接的人无需登录即可查看，只能看、不能改；之后的修改他们刷新就能看到。'**
  String get shareIntro;

  /// No description provided for @shareTtl.
  ///
  /// In zh, this message translates to:
  /// **'有效期'**
  String get shareTtl;

  /// No description provided for @shareTtlHour.
  ///
  /// In zh, this message translates to:
  /// **'1 小时'**
  String get shareTtlHour;

  /// No description provided for @shareTtlDay.
  ///
  /// In zh, this message translates to:
  /// **'24 小时'**
  String get shareTtlDay;

  /// No description provided for @shareTtlWeek.
  ///
  /// In zh, this message translates to:
  /// **'7 天'**
  String get shareTtlWeek;

  /// No description provided for @shareTtlMonth.
  ///
  /// In zh, this message translates to:
  /// **'30 天'**
  String get shareTtlMonth;

  /// No description provided for @shareTtlCustom.
  ///
  /// In zh, this message translates to:
  /// **'自定义'**
  String get shareTtlCustom;

  /// No description provided for @shareUnitHours.
  ///
  /// In zh, this message translates to:
  /// **'小时'**
  String get shareUnitHours;

  /// No description provided for @shareUnitDays.
  ///
  /// In zh, this message translates to:
  /// **'天'**
  String get shareUnitDays;

  /// No description provided for @shareHours.
  ///
  /// In zh, this message translates to:
  /// **'{count, plural, other{{count} 小时}}'**
  String shareHours(int count);

  /// No description provided for @shareDays.
  ///
  /// In zh, this message translates to:
  /// **'{count, plural, other{{count} 天}}'**
  String shareDays(int count);

  /// No description provided for @shareTtlMax.
  ///
  /// In zh, this message translates to:
  /// **'最长 {limit}（可在 Web 的设置 · 分享里调整）'**
  String shareTtlMax(String limit);

  /// No description provided for @shareTtlValue.
  ///
  /// In zh, this message translates to:
  /// **'时长'**
  String get shareTtlValue;

  /// No description provided for @sharePassword.
  ///
  /// In zh, this message translates to:
  /// **'访问密码（可选）'**
  String get sharePassword;

  /// No description provided for @sharePasswordPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'不设密码'**
  String get sharePasswordPlaceholder;

  /// No description provided for @sharePasswordHint.
  ///
  /// In zh, this message translates to:
  /// **'至少 4 个字符。建议把链接和密码分开发给对方。'**
  String get sharePasswordHint;

  /// No description provided for @shareMaxViews.
  ///
  /// In zh, this message translates to:
  /// **'访问次数上限（可选）'**
  String get shareMaxViews;

  /// No description provided for @shareMaxViewsPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'不限'**
  String get shareMaxViewsPlaceholder;

  /// No description provided for @shareMaxViewsHint.
  ///
  /// In zh, this message translates to:
  /// **'内容被打开约这么多次后链接作废。计数是近似的，无法严格限制为一次。'**
  String get shareMaxViewsHint;

  /// No description provided for @shareCreate.
  ///
  /// In zh, this message translates to:
  /// **'创建分享链接'**
  String get shareCreate;

  /// No description provided for @shareCreatedTitle.
  ///
  /// In zh, this message translates to:
  /// **'分享链接已创建'**
  String get shareCreatedTitle;

  /// No description provided for @shareNew.
  ///
  /// In zh, this message translates to:
  /// **'新建一个分享链接'**
  String get shareNew;

  /// No description provided for @shareJustCreated.
  ///
  /// In zh, this message translates to:
  /// **'刚创建'**
  String get shareJustCreated;

  /// No description provided for @shareExistingPrompt.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记已有分享链接，可以直接复制或发送，也可以新建一个'**
  String get shareExistingPrompt;

  /// No description provided for @shareLinksLocal.
  ///
  /// In zh, this message translates to:
  /// **'完整链接只存在本机，在 Web 和别的设备上看不到。'**
  String get shareLinksLocal;

  /// No description provided for @shareLinkElsewhere.
  ///
  /// In zh, this message translates to:
  /// **'完整链接不在本机（在 Web 或别的设备上创建的），需要的话撤销后重建。'**
  String get shareLinkElsewhere;

  /// No description provided for @shareCreatedPasswordHint.
  ///
  /// In zh, this message translates to:
  /// **'分享链接已创建。访问密码不在链接里，记得另外告诉对方。'**
  String get shareCreatedPasswordHint;

  /// No description provided for @shareCopy.
  ///
  /// In zh, this message translates to:
  /// **'复制链接'**
  String get shareCopy;

  /// No description provided for @shareCopied.
  ///
  /// In zh, this message translates to:
  /// **'链接已复制'**
  String get shareCopied;

  /// No description provided for @shareSend.
  ///
  /// In zh, this message translates to:
  /// **'发送给…'**
  String get shareSend;

  /// No description provided for @shareExisting.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记的分享'**
  String get shareExisting;

  /// No description provided for @shareClose.
  ///
  /// In zh, this message translates to:
  /// **'关闭'**
  String get shareClose;

  /// No description provided for @shareRetry.
  ///
  /// In zh, this message translates to:
  /// **'重试'**
  String get shareRetry;

  /// No description provided for @shareErrorTtlRequired.
  ///
  /// In zh, this message translates to:
  /// **'请填写有效期。'**
  String get shareErrorTtlRequired;

  /// No description provided for @shareErrorTtlTooLong.
  ///
  /// In zh, this message translates to:
  /// **'有效期最长 {limit}。'**
  String shareErrorTtlTooLong(String limit);

  /// No description provided for @shareErrorPasswordTooShort.
  ///
  /// In zh, this message translates to:
  /// **'访问密码至少 4 个字符。'**
  String get shareErrorPasswordTooShort;

  /// No description provided for @shareErrorTooMany.
  ///
  /// In zh, this message translates to:
  /// **'有效分享已达上限（{max} 个）。请撤销不用的，或在 Web 的设置 · 分享里调高上限。'**
  String shareErrorTooMany(int max);

  /// No description provided for @shareErrorDisabled.
  ///
  /// In zh, this message translates to:
  /// **'分享已停用：Web 的设置 · 分享里「分享页每日请求预算」是 0。'**
  String get shareErrorDisabled;

  /// No description provided for @shareErrorInTrash.
  ///
  /// In zh, this message translates to:
  /// **'回收站里的笔记不能分享。'**
  String get shareErrorInTrash;

  /// No description provided for @shareErrorOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，请联网后重试。'**
  String get shareErrorOffline;

  /// No description provided for @shareErrorSession.
  ///
  /// In zh, this message translates to:
  /// **'要重新登录这个实例才能分享。'**
  String get shareErrorSession;

  /// No description provided for @shareErrorNotOnServer.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记还没传到服务器，同步之后才能分享。'**
  String get shareErrorNotOnServer;

  /// No description provided for @shareErrorOther.
  ///
  /// In zh, this message translates to:
  /// **'没有成功，请稍后再试。'**
  String get shareErrorOther;

  /// No description provided for @shareItemSummary.
  ///
  /// In zh, this message translates to:
  /// **'{time} 到期 已访问：{views}'**
  String shareItemSummary(String time, String views);

  /// No description provided for @shareItemLimitReached.
  ///
  /// In zh, this message translates to:
  /// **'（已到上限）'**
  String get shareItemLimitReached;

  /// No description provided for @shareItemPassword.
  ///
  /// In zh, this message translates to:
  /// **'有访问密码'**
  String get shareItemPassword;

  /// No description provided for @shareItemNoPassword.
  ///
  /// In zh, this message translates to:
  /// **'无密码'**
  String get shareItemNoPassword;

  /// No description provided for @shareRevoke.
  ///
  /// In zh, this message translates to:
  /// **'撤销'**
  String get shareRevoke;

  /// No description provided for @shareRevokeTitle.
  ///
  /// In zh, this message translates to:
  /// **'撤销分享'**
  String get shareRevokeTitle;

  /// No description provided for @shareRevokeMessage.
  ///
  /// In zh, this message translates to:
  /// **'撤销后链接立即失效，无法恢复。已打开页面的人刷新后也看不到了。'**
  String get shareRevokeMessage;

  /// No description provided for @shareRevoked.
  ///
  /// In zh, this message translates to:
  /// **'已撤销'**
  String get shareRevoked;

  /// No description provided for @settingsShares.
  ///
  /// In zh, this message translates to:
  /// **'分享'**
  String get settingsShares;

  /// No description provided for @sharesAll.
  ///
  /// In zh, this message translates to:
  /// **'所有分享'**
  String get sharesAll;

  /// No description provided for @sharesCount.
  ///
  /// In zh, this message translates to:
  /// **'当前有效 {active} 个，上限 {max} 个'**
  String sharesCount(int active, int max);

  /// No description provided for @sharesEmpty.
  ///
  /// In zh, this message translates to:
  /// **'还没有分享过笔记'**
  String get sharesEmpty;

  /// No description provided for @sharesRowExpires.
  ///
  /// In zh, this message translates to:
  /// **'到期时间 {time}'**
  String sharesRowExpires(String time);

  /// No description provided for @sharesRowPassword.
  ///
  /// In zh, this message translates to:
  /// **'密码 有'**
  String get sharesRowPassword;

  /// No description provided for @sharesRowNoPassword.
  ///
  /// In zh, this message translates to:
  /// **'密码 无'**
  String get sharesRowNoPassword;

  /// No description provided for @sharesRowViews.
  ///
  /// In zh, this message translates to:
  /// **'访问次数 {views}'**
  String sharesRowViews(String views);

  /// No description provided for @sharesRowRequests.
  ///
  /// In zh, this message translates to:
  /// **'今日请求 {count}'**
  String sharesRowRequests(int count);

  /// No description provided for @sharesApprox.
  ///
  /// In zh, this message translates to:
  /// **'访问次数和今日请求数是近似值，可能偏低。'**
  String get sharesApprox;

  /// No description provided for @sharesRevokeSelected.
  ///
  /// In zh, this message translates to:
  /// **'撤销选中的 {count} 个'**
  String sharesRevokeSelected(int count);

  /// No description provided for @sharesRevokeSelectedTitle.
  ///
  /// In zh, this message translates to:
  /// **'批量撤销'**
  String get sharesRevokeSelectedTitle;

  /// No description provided for @sharesRevokeSelectedMessage.
  ///
  /// In zh, this message translates to:
  /// **'选中的 {count} 个分享链接将立即失效，无法恢复。'**
  String sharesRevokeSelectedMessage(int count);

  /// No description provided for @sharesRevokedCount.
  ///
  /// In zh, this message translates to:
  /// **'已撤销 {count} 个'**
  String sharesRevokedCount(int count);

  /// No description provided for @sharesSelectAll.
  ///
  /// In zh, this message translates to:
  /// **'全选'**
  String get sharesSelectAll;

  /// No description provided for @sharesDisabled.
  ///
  /// In zh, this message translates to:
  /// **'分享已停用：「分享页每日请求预算」是 0。在 Web 的设置 · 分享里调大后，已有链接恢复可用。'**
  String get sharesDisabled;

  /// No description provided for @sharesLimitsInWeb.
  ///
  /// In zh, this message translates to:
  /// **'分享的限额和熔断在 Web 的设置 · 分享里改，改之前要再次验证主密码。'**
  String get sharesLimitsInWeb;

  /// No description provided for @settingsAppLock.
  ///
  /// In zh, this message translates to:
  /// **'应用锁'**
  String get settingsAppLock;

  /// No description provided for @settingsAppLockAfter.
  ///
  /// In zh, this message translates to:
  /// **'离开多久后要验证'**
  String get settingsAppLockAfter;

  /// No description provided for @settingsAppLockFooter.
  ///
  /// In zh, this message translates to:
  /// **'启动 App、或离开超过设定的时长再回来时，要验证指纹或锁屏密码。'**
  String get settingsAppLockFooter;

  /// No description provided for @appLockAfterImmediately.
  ///
  /// In zh, this message translates to:
  /// **'立即'**
  String get appLockAfterImmediately;

  /// No description provided for @settingsLocalData.
  ///
  /// In zh, this message translates to:
  /// **'本地数据'**
  String get settingsLocalData;

  /// No description provided for @settingsUnlockedOnly.
  ///
  /// In zh, this message translates to:
  /// **'只在手机解锁时打开'**
  String get settingsUnlockedOnly;

  /// No description provided for @settingsUnlockedOnlyOn.
  ///
  /// In zh, this message translates to:
  /// **'手机锁着时本地数据读不出来，后台同步和附件续传暂停，解锁后继续。'**
  String get settingsUnlockedOnlyOn;

  /// No description provided for @settingsUnlockedOnlyOff.
  ///
  /// In zh, this message translates to:
  /// **'关着时，开机解锁过一次后，即使锁着屏，借系统漏洞提取数据的人也可能读到本地数据。'**
  String get settingsUnlockedOnlyOff;

  /// No description provided for @settingsUnlockedOnlyNoLock.
  ///
  /// In zh, this message translates to:
  /// **'手机没有设锁屏密码，这一项不起作用；设了锁屏密码之后自动生效。'**
  String get settingsUnlockedOnlyNoLock;

  /// No description provided for @settingsUnlockedOnlyRemoveWarning.
  ///
  /// In zh, this message translates to:
  /// **'去掉锁屏密码前，先在这一页点「立即同步」，确认「等待上传的改动」是 0，否则没上传的改动会丢失。'**
  String get settingsUnlockedOnlyRemoveWarning;

  /// No description provided for @appLockAfterMinutes.
  ///
  /// In zh, this message translates to:
  /// **'{minutes} 分钟'**
  String appLockAfterMinutes(int minutes);

  /// No description provided for @appLockAfterSeconds.
  ///
  /// In zh, this message translates to:
  /// **'{seconds} 秒'**
  String appLockAfterSeconds(int seconds);

  /// No description provided for @appLockNoCredentials.
  ///
  /// In zh, this message translates to:
  /// **'手机还没有锁屏密码，请先在系统设置里设置，再打开应用锁。'**
  String get appLockNoCredentials;

  /// No description provided for @appLockLocked.
  ///
  /// In zh, this message translates to:
  /// **'已锁定'**
  String get appLockLocked;

  /// No description provided for @appLockUnlock.
  ///
  /// In zh, this message translates to:
  /// **'解锁'**
  String get appLockUnlock;

  /// No description provided for @appLockLockedOut.
  ///
  /// In zh, this message translates to:
  /// **'错的次数太多，过一会儿再试。'**
  String get appLockLockedOut;

  /// No description provided for @appLockFailed.
  ///
  /// In zh, this message translates to:
  /// **'没能验证，再试一次。'**
  String get appLockFailed;

  /// No description provided for @appLockTurnedOff.
  ///
  /// In zh, this message translates to:
  /// **'这台手机已经没有锁屏密码，应用锁已关闭。'**
  String get appLockTurnedOff;

  /// No description provided for @appLockPromptUnlock.
  ///
  /// In zh, this message translates to:
  /// **'解锁 SecureNote'**
  String get appLockPromptUnlock;

  /// No description provided for @appLockPromptEnable.
  ///
  /// In zh, this message translates to:
  /// **'打开应用锁'**
  String get appLockPromptEnable;

  /// No description provided for @appLockPromptDisable.
  ///
  /// In zh, this message translates to:
  /// **'关闭应用锁'**
  String get appLockPromptDisable;

  /// No description provided for @appLockPromptChange.
  ///
  /// In zh, this message translates to:
  /// **'修改应用锁'**
  String get appLockPromptChange;

  /// No description provided for @appLockPromptHint.
  ///
  /// In zh, this message translates to:
  /// **'用指纹或手机的锁屏密码验证'**
  String get appLockPromptHint;

  /// No description provided for @appLockReasonUnlock.
  ///
  /// In zh, this message translates to:
  /// **'应用锁开着，验证之后才能看到笔记。'**
  String get appLockReasonUnlock;

  /// No description provided for @appLockReasonEnable.
  ///
  /// In zh, this message translates to:
  /// **'先验证一次，确认这台手机能用指纹或锁屏密码解锁。'**
  String get appLockReasonEnable;

  /// No description provided for @appLockReasonDisable.
  ///
  /// In zh, this message translates to:
  /// **'关闭之后，打开 App 不再需要验证。'**
  String get appLockReasonDisable;

  /// No description provided for @appLockReasonChange.
  ///
  /// In zh, this message translates to:
  /// **'改长之后，离开更久才需要验证。'**
  String get appLockReasonChange;

  /// No description provided for @vaultName.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本'**
  String get vaultName;

  /// No description provided for @vaultLoading.
  ///
  /// In zh, this message translates to:
  /// **'正在读取私密笔记本的状态…'**
  String get vaultLoading;

  /// No description provided for @vaultLoadFailed.
  ///
  /// In zh, this message translates to:
  /// **'读不到私密笔记本的状态。第一次打开要联网。'**
  String get vaultLoadFailed;

  /// No description provided for @vaultRetry.
  ///
  /// In zh, this message translates to:
  /// **'重试'**
  String get vaultRetry;

  /// No description provided for @vaultUnlockTitle.
  ///
  /// In zh, this message translates to:
  /// **'解锁私密笔记本'**
  String get vaultUnlockTitle;

  /// No description provided for @vaultUnlockIntro.
  ///
  /// In zh, this message translates to:
  /// **'输入二级密码。它只在本机使用，不会发给服务端。用二级密码解锁要联网。'**
  String get vaultUnlockIntro;

  /// No description provided for @vaultUnlockRecoveryIntro.
  ///
  /// In zh, this message translates to:
  /// **'输入创建时保存的恢复密钥。用恢复密钥解锁要联网。'**
  String get vaultUnlockRecoveryIntro;

  /// No description provided for @vaultPasswordLabel.
  ///
  /// In zh, this message translates to:
  /// **'二级密码'**
  String get vaultPasswordLabel;

  /// No description provided for @vaultRecoveryPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'XXXXX-XXXXX-…（11 组，可带空格，不分大小写）'**
  String get vaultRecoveryPlaceholder;

  /// No description provided for @vaultUnlockSubmit.
  ///
  /// In zh, this message translates to:
  /// **'解锁'**
  String get vaultUnlockSubmit;

  /// No description provided for @vaultUseRecovery.
  ///
  /// In zh, this message translates to:
  /// **'忘记二级密码？用恢复密钥解锁'**
  String get vaultUseRecovery;

  /// No description provided for @vaultUsePassword.
  ///
  /// In zh, this message translates to:
  /// **'用二级密码解锁'**
  String get vaultUsePassword;

  /// No description provided for @vaultForgotAll.
  ///
  /// In zh, this message translates to:
  /// **'二级密码和恢复密钥都找不到了？'**
  String get vaultForgotAll;

  /// No description provided for @vaultForgotAllTitle.
  ///
  /// In zh, this message translates to:
  /// **'二级密码和恢复密钥都找不到了'**
  String get vaultForgotAllTitle;

  /// No description provided for @vaultForgotAllMessage.
  ///
  /// In zh, this message translates to:
  /// **'内容已无法解开，只能重建私密笔记本并删除全部内容。重建请到网页版的「设置 · 安全 · 私密笔记本」。'**
  String get vaultForgotAllMessage;

  /// No description provided for @vaultPasswordRequired.
  ///
  /// In zh, this message translates to:
  /// **'请输入二级密码'**
  String get vaultPasswordRequired;

  /// No description provided for @vaultRecoveryRequired.
  ///
  /// In zh, this message translates to:
  /// **'请输入恢复密钥'**
  String get vaultRecoveryRequired;

  /// No description provided for @vaultStageDeriving.
  ///
  /// In zh, this message translates to:
  /// **'正在派生密钥…'**
  String get vaultStageDeriving;

  /// No description provided for @vaultStageVerifying.
  ///
  /// In zh, this message translates to:
  /// **'正在验证…'**
  String get vaultStageVerifying;

  /// No description provided for @vaultStageDecrypting.
  ///
  /// In zh, this message translates to:
  /// **'正在解密…'**
  String get vaultStageDecrypting;

  /// No description provided for @vaultReasonManual.
  ///
  /// In zh, this message translates to:
  /// **'已上锁。'**
  String get vaultReasonManual;

  /// No description provided for @vaultReasonBackground.
  ///
  /// In zh, this message translates to:
  /// **'离开 App 超过设定的时长，已自动上锁。'**
  String get vaultReasonBackground;

  /// No description provided for @vaultReasonExpired.
  ///
  /// In zh, this message translates to:
  /// **'解锁已满 8 小时，已自动上锁。'**
  String get vaultReasonExpired;

  /// No description provided for @vaultReasonServer.
  ///
  /// In zh, this message translates to:
  /// **'解锁已过期，请重新解锁。'**
  String get vaultReasonServer;

  /// No description provided for @vaultErrorAbsent.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本还没有创建。'**
  String get vaultErrorAbsent;

  /// No description provided for @vaultErrorKeyslotUnreadable.
  ///
  /// In zh, this message translates to:
  /// **'服务端给的密钥槽解不开，可能已损坏。换一种办法解锁试试。'**
  String get vaultErrorKeyslotUnreadable;

  /// No description provided for @vaultErrorWeakKdf.
  ///
  /// In zh, this message translates to:
  /// **'服务端给的密钥参数低于安全下限，实例数据可能被改过，请不要输入二级密码。'**
  String get vaultErrorWeakKdf;

  /// No description provided for @vaultErrorUnsupportedKdf.
  ///
  /// In zh, this message translates to:
  /// **'这个版本算不了服务端给的密钥派生参数，请更新 App。'**
  String get vaultErrorUnsupportedKdf;

  /// No description provided for @vaultErrorRecoveryCharacter.
  ///
  /// In zh, this message translates to:
  /// **'恢复密钥里有用不到的字符。它只有数字和大写字母（没有 I、L、O、U）。'**
  String get vaultErrorRecoveryCharacter;

  /// No description provided for @vaultErrorRecoveryLength.
  ///
  /// In zh, this message translates to:
  /// **'恢复密钥的长度不对：应该是 11 组，每组 5 个字符。'**
  String get vaultErrorRecoveryLength;

  /// No description provided for @vaultErrorRecoveryChecksum.
  ///
  /// In zh, this message translates to:
  /// **'恢复密钥没有通过校验。对照保存的那份看看有没有抄错。'**
  String get vaultErrorRecoveryChecksum;

  /// No description provided for @vaultErrorNeedsLogin.
  ///
  /// In zh, this message translates to:
  /// **'要先重新登录这个实例。'**
  String get vaultErrorNeedsLogin;

  /// No description provided for @vaultErrorOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，请联网后重试。'**
  String get vaultErrorOffline;

  /// No description provided for @vaultErrorWrongPassword.
  ///
  /// In zh, this message translates to:
  /// **'二级密码不对。'**
  String get vaultErrorWrongPassword;

  /// No description provided for @vaultErrorWrongRecoveryKey.
  ///
  /// In zh, this message translates to:
  /// **'恢复密钥不对。'**
  String get vaultErrorWrongRecoveryKey;

  /// No description provided for @vaultErrorLockedOutGlobal.
  ///
  /// In zh, this message translates to:
  /// **'所有设备上失败的次数太多，暂停用二级密码和恢复密钥解锁，{wait}后再试。'**
  String vaultErrorLockedOutGlobal(String wait);

  /// No description provided for @vaultErrorLockedOut.
  ///
  /// In zh, this message translates to:
  /// **'失败的次数太多，这台手机暂停解锁，{wait}后再试。'**
  String vaultErrorLockedOut(String wait);

  /// No description provided for @vaultErrorChangedElsewhere.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本刚在别处改过，请重试。'**
  String get vaultErrorChangedElsewhere;

  /// No description provided for @vaultErrorOther.
  ///
  /// In zh, this message translates to:
  /// **'没有成功，请稍后再试。'**
  String get vaultErrorOther;

  /// No description provided for @vaultLock.
  ///
  /// In zh, this message translates to:
  /// **'上锁'**
  String get vaultLock;

  /// No description provided for @vaultBrokenCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 个条目无法解密'**
  String vaultBrokenCount(int count);

  /// No description provided for @vaultBrokenTitle.
  ///
  /// In zh, this message translates to:
  /// **'无法解密的条目'**
  String get vaultBrokenTitle;

  /// No description provided for @vaultBrokenIntro.
  ///
  /// In zh, this message translates to:
  /// **'下面这些条目的密文解不开：可能已损坏，或不属于这个私密笔记本。其余内容不受影响。'**
  String get vaultBrokenIntro;

  /// No description provided for @vaultBrokenFolder.
  ///
  /// In zh, this message translates to:
  /// **'文件夹'**
  String get vaultBrokenFolder;

  /// No description provided for @vaultBrokenNote.
  ///
  /// In zh, this message translates to:
  /// **'笔记'**
  String get vaultBrokenNote;

  /// No description provided for @vaultBrokenFolderHint.
  ///
  /// In zh, this message translates to:
  /// **'重新命名即可修好，里面的内容不受影响。'**
  String get vaultBrokenFolderHint;

  /// No description provided for @vaultBrokenNoteHint.
  ///
  /// In zh, this message translates to:
  /// **'内容已读不出来，只能删除。'**
  String get vaultBrokenNoteHint;

  /// No description provided for @vaultBrokenUpdatedAt.
  ///
  /// In zh, this message translates to:
  /// **'最后修改于 {time}'**
  String vaultBrokenUpdatedAt(String time);

  /// No description provided for @vaultBrokenInTrash.
  ///
  /// In zh, this message translates to:
  /// **'在回收站里'**
  String get vaultBrokenInTrash;

  /// No description provided for @vaultBrokenPurge.
  ///
  /// In zh, this message translates to:
  /// **'彻底删除'**
  String get vaultBrokenPurge;

  /// No description provided for @vaultBrokenPurgeMessage.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记将被彻底删除，无法恢复。'**
  String get vaultBrokenPurgeMessage;

  /// No description provided for @vaultBrokenPurged.
  ///
  /// In zh, this message translates to:
  /// **'已彻底删除'**
  String get vaultBrokenPurged;

  /// No description provided for @vaultCreateStep.
  ///
  /// In zh, this message translates to:
  /// **'第 {step} 步，共 3 步：{name}'**
  String vaultCreateStep(int step, String name);

  /// No description provided for @vaultStepPassword.
  ///
  /// In zh, this message translates to:
  /// **'设置二级密码'**
  String get vaultStepPassword;

  /// No description provided for @vaultStepRecovery.
  ///
  /// In zh, this message translates to:
  /// **'保存恢复密钥'**
  String get vaultStepRecovery;

  /// No description provided for @vaultStepConfirm.
  ///
  /// In zh, this message translates to:
  /// **'确认恢复密钥'**
  String get vaultStepConfirm;

  /// No description provided for @vaultCreateIntro1.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本的内容在本机加密后才上传，服务端（包括 Cloudflare 账号）只能看到密文。'**
  String get vaultCreateIntro1;

  /// No description provided for @vaultCreateIntro2.
  ///
  /// In zh, this message translates to:
  /// **'进入它需要另一个密码：二级密码。主密码用来登录，二级密码用来解开私密笔记本。'**
  String get vaultCreateIntro2;

  /// No description provided for @vaultCreateIntro3.
  ///
  /// In zh, this message translates to:
  /// **'二级密码不会发给服务端，忘了没人能找回。恢复密钥是忘记后唯一的办法。'**
  String get vaultCreateIntro3;

  /// No description provided for @vaultNewPasswordPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'二级密码（至少 8 个字符）'**
  String get vaultNewPasswordPlaceholder;

  /// No description provided for @vaultPasswordConfirm.
  ///
  /// In zh, this message translates to:
  /// **'再输入一次'**
  String get vaultPasswordConfirm;

  /// No description provided for @vaultNext.
  ///
  /// In zh, this message translates to:
  /// **'下一步'**
  String get vaultNext;

  /// No description provided for @vaultBack.
  ///
  /// In zh, this message translates to:
  /// **'上一步'**
  String get vaultBack;

  /// No description provided for @vaultWeakTitle.
  ///
  /// In zh, this message translates to:
  /// **'二级密码偏弱'**
  String get vaultWeakTitle;

  /// No description provided for @vaultWeakMessage.
  ///
  /// In zh, this message translates to:
  /// **'这个二级密码容易被猜到，仍然使用吗？'**
  String get vaultWeakMessage;

  /// No description provided for @vaultWeakConfirm.
  ///
  /// In zh, this message translates to:
  /// **'仍然使用'**
  String get vaultWeakConfirm;

  /// No description provided for @vaultWeakCancel.
  ///
  /// In zh, this message translates to:
  /// **'换一个'**
  String get vaultWeakCancel;

  /// No description provided for @vaultPasswordTooShort.
  ///
  /// In zh, this message translates to:
  /// **'二级密码至少 8 个字符'**
  String get vaultPasswordTooShort;

  /// No description provided for @vaultPasswordMismatch.
  ///
  /// In zh, this message translates to:
  /// **'两次输入的二级密码不一致'**
  String get vaultPasswordMismatch;

  /// No description provided for @vaultPasswordSameAsMaster.
  ///
  /// In zh, this message translates to:
  /// **'不能和主密码相同'**
  String get vaultPasswordSameAsMaster;

  /// No description provided for @vaultStrength.
  ///
  /// In zh, this message translates to:
  /// **'强度：{level}'**
  String vaultStrength(String level);

  /// No description provided for @vaultStrengthWeak.
  ///
  /// In zh, this message translates to:
  /// **'偏弱'**
  String get vaultStrengthWeak;

  /// No description provided for @vaultStrengthFair.
  ///
  /// In zh, this message translates to:
  /// **'一般'**
  String get vaultStrengthFair;

  /// No description provided for @vaultStrengthStrong.
  ///
  /// In zh, this message translates to:
  /// **'强'**
  String get vaultStrengthStrong;

  /// No description provided for @vaultRecoveryIntro.
  ///
  /// In zh, this message translates to:
  /// **'这是你的恢复密钥，只显示这一次，请现在保存好。忘记二级密码时只有它能打开私密笔记本。'**
  String get vaultRecoveryIntro;

  /// No description provided for @vaultRecoveryCopy.
  ///
  /// In zh, this message translates to:
  /// **'复制'**
  String get vaultRecoveryCopy;

  /// No description provided for @vaultRecoveryCopied.
  ///
  /// In zh, this message translates to:
  /// **'已复制到剪贴板'**
  String get vaultRecoveryCopied;

  /// No description provided for @vaultRecoverySave.
  ///
  /// In zh, this message translates to:
  /// **'存成文件'**
  String get vaultRecoverySave;

  /// No description provided for @vaultRecoverySaved.
  ///
  /// In zh, this message translates to:
  /// **'已保存'**
  String get vaultRecoverySaved;

  /// No description provided for @vaultRecoverySaveFailed.
  ///
  /// In zh, this message translates to:
  /// **'没有保存成功。'**
  String get vaultRecoverySaveFailed;

  /// No description provided for @vaultRecoveryLocalOnly.
  ///
  /// In zh, this message translates to:
  /// **'复制和保存都在本机完成，恢复密钥不会发给服务端。'**
  String get vaultRecoveryLocalOnly;

  /// No description provided for @vaultRecoverySavedCheck.
  ///
  /// In zh, this message translates to:
  /// **'我已保存好恢复密钥'**
  String get vaultRecoverySavedCheck;

  /// No description provided for @vaultConfirmIntro.
  ///
  /// In zh, this message translates to:
  /// **'为确认抄对了，请对照保存的那份，输入下面几组。'**
  String get vaultConfirmIntro;

  /// No description provided for @vaultGroupLabel.
  ///
  /// In zh, this message translates to:
  /// **'第 {index} 组'**
  String vaultGroupLabel(int index);

  /// No description provided for @vaultGroupPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'5 个字符'**
  String get vaultGroupPlaceholder;

  /// No description provided for @vaultGroupWrong.
  ///
  /// In zh, this message translates to:
  /// **'标红的几组和恢复密钥对不上'**
  String get vaultGroupWrong;

  /// No description provided for @vaultCreateFinish.
  ///
  /// In zh, this message translates to:
  /// **'完成创建'**
  String get vaultCreateFinish;

  /// No description provided for @vaultCreating.
  ///
  /// In zh, this message translates to:
  /// **'正在创建…'**
  String get vaultCreating;

  /// No description provided for @vaultCreated.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本已创建'**
  String get vaultCreated;

  /// No description provided for @vaultCreateExists.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本已在别处创建过了。'**
  String get vaultCreateExists;

  /// No description provided for @vaultSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'SecureNote 私密笔记本恢复密钥'**
  String get vaultSheetTitle;

  /// No description provided for @vaultSheetRecoveryKey.
  ///
  /// In zh, this message translates to:
  /// **'恢复密钥'**
  String get vaultSheetRecoveryKey;

  /// No description provided for @vaultSheetInstance.
  ///
  /// In zh, this message translates to:
  /// **'实例地址'**
  String get vaultSheetInstance;

  /// No description provided for @vaultSheetGeneratedAt.
  ///
  /// In zh, this message translates to:
  /// **'生成日期'**
  String get vaultSheetGeneratedAt;

  /// No description provided for @vaultSheetNote1.
  ///
  /// In zh, this message translates to:
  /// **'忘记二级密码时，在解锁界面选「用恢复密钥解锁」，输入上面的恢复密钥。'**
  String get vaultSheetNote1;

  /// No description provided for @vaultSheetNote2.
  ///
  /// In zh, this message translates to:
  /// **'拿到它的人能解开私密笔记本的全部内容。'**
  String get vaultSheetNote2;

  /// No description provided for @vaultSheetNote3.
  ///
  /// In zh, this message translates to:
  /// **'二级密码和恢复密钥都丢失时，私密笔记本里的内容无法找回，服务端也帮不上忙。'**
  String get vaultSheetNote3;

  /// No description provided for @vaultSheetNote4.
  ///
  /// In zh, this message translates to:
  /// **'在设置里重新生成恢复密钥后，这一份即作废。'**
  String get vaultSheetNote4;

  /// No description provided for @reauthTitle.
  ///
  /// In zh, this message translates to:
  /// **'验证主密码'**
  String get reauthTitle;

  /// No description provided for @reauthMessage.
  ///
  /// In zh, this message translates to:
  /// **'这个操作需要再次输入主密码。'**
  String get reauthMessage;

  /// No description provided for @reauthPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'主密码'**
  String get reauthPlaceholder;

  /// No description provided for @reauthSubmit.
  ///
  /// In zh, this message translates to:
  /// **'验证'**
  String get reauthSubmit;

  /// No description provided for @reauthWrong.
  ///
  /// In zh, this message translates to:
  /// **'主密码不对。'**
  String get reauthWrong;

  /// No description provided for @vaultSearchTitle.
  ///
  /// In zh, this message translates to:
  /// **'搜索私密笔记'**
  String get vaultSearchTitle;

  /// No description provided for @vaultSearchPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'搜索标题和正文，按回车'**
  String get vaultSearchPlaceholder;

  /// No description provided for @vaultTrashTitle.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本的回收站'**
  String get vaultTrashTitle;

  /// No description provided for @vaultContentUndecryptable.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记的正文解不开：密文可能已损坏，或不属于这个私密笔记本。'**
  String get vaultContentUndecryptable;

  /// No description provided for @noticeVaultReset.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本在别处重建过，这台手机上 {count} 个没推上去的改动已丢弃。'**
  String noticeVaultReset(int count);

  /// No description provided for @noticeStoreReset.
  ///
  /// In zh, this message translates to:
  /// **'本地数据的密钥失效（可能去掉了锁屏密码），已重新同步，{count} 个未上传的改动丢失。'**
  String noticeStoreReset(int count);

  /// No description provided for @noticeStoreResetNone.
  ///
  /// In zh, this message translates to:
  /// **'本地数据的密钥失效（可能去掉了锁屏密码），已重新同步，没有丢失改动。'**
  String get noticeStoreResetNone;

  /// No description provided for @noticeStoreResetUnknown.
  ///
  /// In zh, this message translates to:
  /// **'本地数据的密钥失效（可能去掉了锁屏密码），已重新同步，未上传的改动（如有）已丢失。'**
  String get noticeStoreResetUnknown;

  /// No description provided for @vaultUseFingerprint.
  ///
  /// In zh, this message translates to:
  /// **'用指纹解锁'**
  String get vaultUseFingerprint;

  /// No description provided for @vaultUnlockIntroDevice.
  ///
  /// In zh, this message translates to:
  /// **'指纹解锁不用联网，用二级密码解锁要联网。'**
  String get vaultUnlockIntroDevice;

  /// No description provided for @vaultFingerprintPromptTitle.
  ///
  /// In zh, this message translates to:
  /// **'解锁私密笔记本'**
  String get vaultFingerprintPromptTitle;

  /// No description provided for @vaultFingerprintPromptNegative.
  ///
  /// In zh, this message translates to:
  /// **'改用二级密码'**
  String get vaultFingerprintPromptNegative;

  /// No description provided for @vaultFingerprintEnableTitle.
  ///
  /// In zh, this message translates to:
  /// **'打开指纹解锁'**
  String get vaultFingerprintEnableTitle;

  /// No description provided for @vaultFingerprintEnableSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'按一下指纹。以后可以用指纹解锁私密笔记本，不用联网。'**
  String get vaultFingerprintEnableSubtitle;

  /// No description provided for @vaultDeviceInvalidated.
  ///
  /// In zh, this message translates to:
  /// **'指纹解锁已失效，请用二级密码解锁，再到「设置 · 安全 · 私密笔记本」里重新打开。'**
  String get vaultDeviceInvalidated;

  /// No description provided for @vaultDeviceRevoked.
  ///
  /// In zh, this message translates to:
  /// **'指纹解锁已失效，请用二级密码解锁，再到「设置 · 安全 · 私密笔记本」里重新打开。'**
  String get vaultDeviceRevoked;

  /// No description provided for @vaultDeviceLockout.
  ///
  /// In zh, this message translates to:
  /// **'指纹错的次数太多，暂时不能用。过一会儿再试，或者改用二级密码。'**
  String get vaultDeviceLockout;

  /// No description provided for @vaultDeviceLockoutPermanent.
  ///
  /// In zh, this message translates to:
  /// **'指纹错的次数太多，已经停用。先用锁屏密码解开手机再试，或者改用二级密码。'**
  String get vaultDeviceLockoutPermanent;

  /// No description provided for @vaultDeviceNoBiometrics.
  ///
  /// In zh, this message translates to:
  /// **'这台手机还没有录入指纹。先在系统设置里录入指纹，再打开指纹解锁。'**
  String get vaultDeviceNoBiometrics;

  /// No description provided for @vaultDeviceUnavailable.
  ///
  /// In zh, this message translates to:
  /// **'指纹识别暂时用不了，请改用二级密码。'**
  String get vaultDeviceUnavailable;

  /// No description provided for @vaultDeviceUnsupported.
  ///
  /// In zh, this message translates to:
  /// **'这台设备不支持指纹解锁。'**
  String get vaultDeviceUnsupported;

  /// No description provided for @vaultDeviceFailed.
  ///
  /// In zh, this message translates to:
  /// **'指纹解锁没有成功，请改用二级密码。'**
  String get vaultDeviceFailed;

  /// No description provided for @vaultErrorLocked.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本已上锁，请先解锁。'**
  String get vaultErrorLocked;

  /// No description provided for @vaultErrorRebuilt.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本在别处重建过，请重新解锁。'**
  String get vaultErrorRebuilt;

  /// No description provided for @vaultErrorServerLocked.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本的解锁已过期，请重新解锁后再试。'**
  String get vaultErrorServerLocked;

  /// No description provided for @settingsVaultUnlocked.
  ///
  /// In zh, this message translates to:
  /// **'已解锁'**
  String get settingsVaultUnlocked;

  /// No description provided for @settingsVaultLocked.
  ///
  /// In zh, this message translates to:
  /// **'已上锁'**
  String get settingsVaultLocked;

  /// No description provided for @settingsVaultLockNow.
  ///
  /// In zh, this message translates to:
  /// **'立即上锁'**
  String get settingsVaultLockNow;

  /// No description provided for @settingsVaultGoUnlock.
  ///
  /// In zh, this message translates to:
  /// **'去解锁'**
  String get settingsVaultGoUnlock;

  /// No description provided for @settingsVaultCreate.
  ///
  /// In zh, this message translates to:
  /// **'创建私密笔记本'**
  String get settingsVaultCreate;

  /// No description provided for @settingsVaultAbsentFooter.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本端到端加密：内容在本机加密后才上传，服务端只存密文。进入要用二级密码。'**
  String get settingsVaultAbsentFooter;

  /// No description provided for @settingsVaultLoading.
  ///
  /// In zh, this message translates to:
  /// **'正在读取私密笔记本的状态…'**
  String get settingsVaultLoading;

  /// No description provided for @settingsVaultLoadFailed.
  ///
  /// In zh, this message translates to:
  /// **'读不到私密笔记本的状态，点这里重试'**
  String get settingsVaultLoadFailed;

  /// No description provided for @settingsVaultFingerprint.
  ///
  /// In zh, this message translates to:
  /// **'用指纹解锁'**
  String get settingsVaultFingerprint;

  /// No description provided for @settingsVaultLockAfter.
  ///
  /// In zh, this message translates to:
  /// **'离开多久后上锁'**
  String get settingsVaultLockAfter;

  /// No description provided for @settingsVaultChangePassword.
  ///
  /// In zh, this message translates to:
  /// **'修改二级密码'**
  String get settingsVaultChangePassword;

  /// No description provided for @settingsVaultRegenerate.
  ///
  /// In zh, this message translates to:
  /// **'重新生成恢复密钥'**
  String get settingsVaultRegenerate;

  /// No description provided for @settingsVaultFooter.
  ///
  /// In zh, this message translates to:
  /// **'息屏或解锁满 8 小时会自动上锁，私密笔记本里禁止截屏。删除和重建要到网页版操作。'**
  String get settingsVaultFooter;

  /// No description provided for @settingsVaultDates.
  ///
  /// In zh, this message translates to:
  /// **'创建于 {created}，二级密码上次修改于 {changed}。'**
  String settingsVaultDates(String created, String changed);

  /// No description provided for @settingsVaultNeedUnlockTitle.
  ///
  /// In zh, this message translates to:
  /// **'要先解锁私密笔记本'**
  String get settingsVaultNeedUnlockTitle;

  /// No description provided for @settingsVaultNeedUnlockFingerprint.
  ///
  /// In zh, this message translates to:
  /// **'打开指纹解锁要用到私密笔记本的钥匙，请先解锁。'**
  String get settingsVaultNeedUnlockFingerprint;

  /// No description provided for @vaultFingerprintEnabled.
  ///
  /// In zh, this message translates to:
  /// **'已打开指纹解锁'**
  String get vaultFingerprintEnabled;

  /// No description provided for @vaultFingerprintDisabled.
  ///
  /// In zh, this message translates to:
  /// **'已关闭指纹解锁'**
  String get vaultFingerprintDisabled;

  /// No description provided for @vaultNeedUnlock.
  ///
  /// In zh, this message translates to:
  /// **'修改二级密码、重新生成恢复密钥都要先解锁私密笔记本。'**
  String get vaultNeedUnlock;

  /// No description provided for @vaultChangePasswordIntro.
  ///
  /// In zh, this message translates to:
  /// **'只换二级密码，里面的内容、恢复密钥和指纹解锁都不变。'**
  String get vaultChangePasswordIntro;

  /// No description provided for @vaultCurrentPassword.
  ///
  /// In zh, this message translates to:
  /// **'当前的二级密码'**
  String get vaultCurrentPassword;

  /// No description provided for @vaultCurrentRequired.
  ///
  /// In zh, this message translates to:
  /// **'请输入当前的二级密码'**
  String get vaultCurrentRequired;

  /// No description provided for @vaultCurrentWrong.
  ///
  /// In zh, this message translates to:
  /// **'当前的二级密码不正确。'**
  String get vaultCurrentWrong;

  /// No description provided for @vaultCurrentUseRecovery.
  ///
  /// In zh, this message translates to:
  /// **'忘记了？用恢复密钥'**
  String get vaultCurrentUseRecovery;

  /// No description provided for @vaultCurrentUsePassword.
  ///
  /// In zh, this message translates to:
  /// **'用当前的二级密码'**
  String get vaultCurrentUsePassword;

  /// No description provided for @vaultResetOfferTitle.
  ///
  /// In zh, this message translates to:
  /// **'设置新的二级密码？'**
  String get vaultResetOfferTitle;

  /// No description provided for @vaultResetOfferMessage.
  ///
  /// In zh, this message translates to:
  /// **'忘了二级密码的话，现在可以用恢复密钥设一个新的。'**
  String get vaultResetOfferMessage;

  /// No description provided for @vaultResetOfferConfirm.
  ///
  /// In zh, this message translates to:
  /// **'去设置'**
  String get vaultResetOfferConfirm;

  /// No description provided for @vaultResetOfferLater.
  ///
  /// In zh, this message translates to:
  /// **'以后再说'**
  String get vaultResetOfferLater;

  /// No description provided for @vaultChangeSubmit.
  ///
  /// In zh, this message translates to:
  /// **'修改二级密码'**
  String get vaultChangeSubmit;

  /// No description provided for @vaultSaving.
  ///
  /// In zh, this message translates to:
  /// **'正在保存…'**
  String get vaultSaving;

  /// No description provided for @vaultChanged.
  ///
  /// In zh, this message translates to:
  /// **'二级密码已修改'**
  String get vaultChanged;

  /// No description provided for @vaultRegenerateIntro.
  ///
  /// In zh, this message translates to:
  /// **'旧的恢复密钥随即作废。恢复密钥丢了或担心泄露时使用。请先输入当前的二级密码。'**
  String get vaultRegenerateIntro;

  /// No description provided for @vaultStepVerify.
  ///
  /// In zh, this message translates to:
  /// **'核对二级密码'**
  String get vaultStepVerify;

  /// No description provided for @vaultStepNewRecovery.
  ///
  /// In zh, this message translates to:
  /// **'保存新的恢复密钥'**
  String get vaultStepNewRecovery;

  /// No description provided for @vaultRegenerateShow.
  ///
  /// In zh, this message translates to:
  /// **'这是新的恢复密钥，只显示这一次，请现在保存好。完成下一步后，旧的才会作废。'**
  String get vaultRegenerateShow;

  /// No description provided for @vaultRegenerateSaved.
  ///
  /// In zh, this message translates to:
  /// **'我已保存好新的恢复密钥'**
  String get vaultRegenerateSaved;

  /// No description provided for @vaultRegenerateFinish.
  ///
  /// In zh, this message translates to:
  /// **'启用新的恢复密钥'**
  String get vaultRegenerateFinish;

  /// No description provided for @vaultRegenerating.
  ///
  /// In zh, this message translates to:
  /// **'正在启用…'**
  String get vaultRegenerating;

  /// No description provided for @vaultRegenerated.
  ///
  /// In zh, this message translates to:
  /// **'恢复密钥已更换，旧的已作废'**
  String get vaultRegenerated;

  /// No description provided for @vaultOpenTitle.
  ///
  /// In zh, this message translates to:
  /// **'交给别的应用打开？'**
  String get vaultOpenTitle;

  /// No description provided for @vaultOpenMessage.
  ///
  /// In zh, this message translates to:
  /// **'「{name}」会解密后交给别的应用，那个应用可能自己留一份。'**
  String vaultOpenMessage(String name);

  /// No description provided for @vaultOpenConfirm.
  ///
  /// In zh, this message translates to:
  /// **'打开'**
  String get vaultOpenConfirm;

  /// No description provided for @noticeVaultUploadFailed.
  ///
  /// In zh, this message translates to:
  /// **'一个私密附件上传失败：{reason}。笔记里显示为「附件不可用」，可以删掉。'**
  String noticeVaultUploadFailed(String reason);

  /// No description provided for @vaultReasonScreenOff.
  ///
  /// In zh, this message translates to:
  /// **'息屏时已自动上锁。'**
  String get vaultReasonScreenOff;

  /// No description provided for @a11yTitle.
  ///
  /// In zh, this message translates to:
  /// **'已开启无障碍服务'**
  String get a11yTitle;

  /// No description provided for @a11yMessage.
  ///
  /// In zh, this message translates to:
  /// **'下面的服务能读取屏幕上的内容，私密笔记本里的文字可能被它们读到：'**
  String get a11yMessage;

  /// No description provided for @a11yMessageOtp.
  ///
  /// In zh, this message translates to:
  /// **'下面的服务能读取屏幕上的内容，验证码器里的账号和验证码可能被它们读到：'**
  String get a11yMessageOtp;

  /// No description provided for @a11yToolSuffix.
  ///
  /// In zh, this message translates to:
  /// **'（声明为辅助工具）'**
  String get a11yToolSuffix;

  /// No description provided for @a11yContinue.
  ///
  /// In zh, this message translates to:
  /// **'继续'**
  String get a11yContinue;

  /// No description provided for @a11yTurnOff.
  ///
  /// In zh, this message translates to:
  /// **'去关闭'**
  String get a11yTurnOff;

  /// No description provided for @a11yImpostorTitle.
  ///
  /// In zh, this message translates to:
  /// **'发现可疑的无障碍服务'**
  String get a11yImpostorTitle;

  /// No description provided for @a11yImpostorMessage.
  ///
  /// In zh, this message translates to:
  /// **'它自称辅助工具，但不是预装或从应用商店安装的，存在冒充风险，能读取私密笔记的内容。关闭它才能进入私密笔记本。'**
  String get a11yImpostorMessage;

  /// No description provided for @a11yImpostorMessageOtp.
  ///
  /// In zh, this message translates to:
  /// **'它自称辅助工具，但不是预装或从应用商店安装的，存在冒充风险，能读取验证码器里的内容。关闭它才能进入验证码器。'**
  String get a11yImpostorMessageOtp;

  /// No description provided for @a11yImpostorDetails.
  ///
  /// In zh, this message translates to:
  /// **'查看这个 App'**
  String get a11yImpostorDetails;

  /// No description provided for @a11yWarning.
  ///
  /// In zh, this message translates to:
  /// **'已开启无障碍服务：{names}。私密笔记本里的内容可能被它们读到。'**
  String a11yWarning(String names);

  /// No description provided for @a11yWarningOtp.
  ///
  /// In zh, this message translates to:
  /// **'已开启无障碍服务：{names}。验证码器里的账号和验证码可能被它们读到。'**
  String a11yWarningOtp(String names);

  /// No description provided for @a11yNamesSeparator.
  ///
  /// In zh, this message translates to:
  /// **'、'**
  String get a11yNamesSeparator;

  /// No description provided for @a11yVerifyTitle.
  ///
  /// In zh, this message translates to:
  /// **'验证后进入私密笔记本'**
  String get a11yVerifyTitle;

  /// No description provided for @a11yVerifyOtpTitle.
  ///
  /// In zh, this message translates to:
  /// **'验证后进入验证码器'**
  String get a11yVerifyOtpTitle;

  /// No description provided for @a11yVerifyHint.
  ///
  /// In zh, this message translates to:
  /// **'按一下指纹'**
  String get a11yVerifyHint;

  /// No description provided for @a11yPasswordTitle.
  ///
  /// In zh, this message translates to:
  /// **'输入二级密码'**
  String get a11yPasswordTitle;

  /// No description provided for @a11yPasswordConfirm.
  ///
  /// In zh, this message translates to:
  /// **'确定'**
  String get a11yPasswordConfirm;

  /// No description provided for @screenshotAskTitle.
  ///
  /// In zh, this message translates to:
  /// **'截图为敏感操作，是否允许？'**
  String get screenshotAskTitle;

  /// No description provided for @screenshotAskMessage.
  ///
  /// In zh, this message translates to:
  /// **'刚才那张截图是黑的，允许之后请再截一次。放开期间录屏也能录到内容。'**
  String get screenshotAskMessage;

  /// No description provided for @screenshotAllowOnce.
  ///
  /// In zh, this message translates to:
  /// **'允许一次'**
  String get screenshotAllowOnce;

  /// No description provided for @screenshotAllowFive.
  ///
  /// In zh, this message translates to:
  /// **'允许 5 分钟'**
  String get screenshotAllowFive;

  /// No description provided for @screenshotAuthTitle.
  ///
  /// In zh, this message translates to:
  /// **'允许截屏'**
  String get screenshotAuthTitle;

  /// No description provided for @screenshotAuthHint.
  ///
  /// In zh, this message translates to:
  /// **'用指纹或手机的锁屏密码验证'**
  String get screenshotAuthHint;

  /// No description provided for @screenshotAuthReason.
  ///
  /// In zh, this message translates to:
  /// **'验证之后放开私密笔记本里的截屏。'**
  String get screenshotAuthReason;

  /// No description provided for @screenshotAuthReasonOtp.
  ///
  /// In zh, this message translates to:
  /// **'验证之后放开验证码器里的截屏。'**
  String get screenshotAuthReasonOtp;

  /// No description provided for @screenshotNoCredentials.
  ///
  /// In zh, this message translates to:
  /// **'这台手机没有设置锁屏密码，不能放开截屏。'**
  String get screenshotNoCredentials;

  /// No description provided for @screenshotAuthFailed.
  ///
  /// In zh, this message translates to:
  /// **'没有验证通过，截屏仍然禁止。'**
  String get screenshotAuthFailed;

  /// No description provided for @screenshotAllowedOnce.
  ///
  /// In zh, this message translates to:
  /// **'截屏已允许（一张）'**
  String get screenshotAllowedOnce;

  /// No description provided for @screenshotAllowedFor.
  ///
  /// In zh, this message translates to:
  /// **'截屏已允许 {time}'**
  String screenshotAllowedFor(String time);

  /// No description provided for @screenshotEnd.
  ///
  /// In zh, this message translates to:
  /// **'结束'**
  String get screenshotEnd;

  /// No description provided for @zoneMoveIn.
  ///
  /// In zh, this message translates to:
  /// **'移入私密笔记本'**
  String get zoneMoveIn;

  /// No description provided for @zoneMoveOut.
  ///
  /// In zh, this message translates to:
  /// **'移出到普通区'**
  String get zoneMoveOut;

  /// No description provided for @zoneInNoteTitle.
  ///
  /// In zh, this message translates to:
  /// **'把这篇笔记移入私密笔记本'**
  String get zoneInNoteTitle;

  /// No description provided for @zoneInFolderTitle.
  ///
  /// In zh, this message translates to:
  /// **'把这个文件夹移入私密笔记本'**
  String get zoneInFolderTitle;

  /// No description provided for @zoneOutNoteTitle.
  ///
  /// In zh, this message translates to:
  /// **'把这篇笔记移出到普通区'**
  String get zoneOutNoteTitle;

  /// No description provided for @zoneOutFolderTitle.
  ///
  /// In zh, this message translates to:
  /// **'把这个文件夹移出到普通区'**
  String get zoneOutFolderTitle;

  /// No description provided for @zoneInNote.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」和附件会加密后放进私密笔记本的最外层，原来的彻底删除，不进回收站。'**
  String zoneInNote(String title);

  /// No description provided for @zoneInFolder.
  ///
  /// In zh, this message translates to:
  /// **'文件夹「{name}」里的全部内容会加密后放进私密笔记本的最外层，原来的彻底删除，不进回收站。内容多时会比较慢。'**
  String zoneInFolder(String name);

  /// No description provided for @zoneOutNote.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」和附件会解密后以明文放到普通区的最外层，私密笔记本里的彻底删除。'**
  String zoneOutNote(String title);

  /// No description provided for @zoneOutFolder.
  ///
  /// In zh, this message translates to:
  /// **'文件夹「{name}」里的全部内容会解密后以明文放到普通区的最外层，私密笔记本里的彻底删除。'**
  String zoneOutFolder(String name);

  /// No description provided for @zoneInResidue.
  ///
  /// In zh, this message translates to:
  /// **'之前的明文还会留在备份里：Cloudflare 的历史备份最长 7 天，定期备份到轮换为止，导出的文件里一直都在。'**
  String get zoneInResidue;

  /// No description provided for @zoneOutResidue.
  ///
  /// In zh, this message translates to:
  /// **'移出后服务端（包括 Cloudflare 账号）能读到这些内容，之后的备份里也是明文。'**
  String get zoneOutResidue;

  /// No description provided for @zoneInNoteShares.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记的分享会被撤销。'**
  String get zoneInNoteShares;

  /// No description provided for @zoneInFolderShares.
  ///
  /// In zh, this message translates to:
  /// **'这些笔记的分享会被撤销。'**
  String get zoneInFolderShares;

  /// No description provided for @zoneTrashedGoAlong.
  ///
  /// In zh, this message translates to:
  /// **'其中已在回收站里的内容也一并移过去，到那边仍在回收站里。'**
  String get zoneTrashedGoAlong;

  /// No description provided for @zonePurgeBackups.
  ///
  /// In zh, this message translates to:
  /// **'同时删除现有的全部备份'**
  String get zonePurgeBackups;

  /// No description provided for @zonePurgeBackupsHint.
  ///
  /// In zh, this message translates to:
  /// **'此前的每份定期备份里都有这些内容的明文。删除后，下次定期备份会重新生成。'**
  String get zonePurgeBackupsHint;

  /// No description provided for @zonePreparing.
  ///
  /// In zh, this message translates to:
  /// **'正在准备…'**
  String get zonePreparing;

  /// No description provided for @zoneStageReading.
  ///
  /// In zh, this message translates to:
  /// **'正在读取…'**
  String get zoneStageReading;

  /// No description provided for @zoneStageAttachments.
  ///
  /// In zh, this message translates to:
  /// **'正在转存附件 {done} / {total}'**
  String zoneStageAttachments(int done, int total);

  /// No description provided for @zoneStageCreating.
  ///
  /// In zh, this message translates to:
  /// **'正在写入…'**
  String get zoneStageCreating;

  /// No description provided for @zoneStagePurging.
  ///
  /// In zh, this message translates to:
  /// **'正在删除原来的那份…'**
  String get zoneStagePurging;

  /// No description provided for @zoneFolderProgress.
  ///
  /// In zh, this message translates to:
  /// **'正在移动 {done} / {total}'**
  String zoneFolderProgress(int done, int total);

  /// No description provided for @zoneRunningHint.
  ///
  /// In zh, this message translates to:
  /// **'移完之前请留在这一页，屏幕会保持常亮。'**
  String get zoneRunningHint;

  /// No description provided for @zoneResultTitle.
  ///
  /// In zh, this message translates to:
  /// **'移动结果'**
  String get zoneResultTitle;

  /// No description provided for @zoneClose.
  ///
  /// In zh, this message translates to:
  /// **'知道了'**
  String get zoneClose;

  /// No description provided for @zoneInMovedNote.
  ///
  /// In zh, this message translates to:
  /// **'已移入私密笔记本'**
  String get zoneInMovedNote;

  /// No description provided for @zoneInMovedFolder.
  ///
  /// In zh, this message translates to:
  /// **'已把 {count} 篇笔记移入私密笔记本'**
  String zoneInMovedFolder(int count);

  /// No description provided for @zoneOutMovedNote.
  ///
  /// In zh, this message translates to:
  /// **'已移出到普通区'**
  String get zoneOutMovedNote;

  /// No description provided for @zoneOutMovedFolder.
  ///
  /// In zh, this message translates to:
  /// **'已把 {count} 篇笔记移出到普通区'**
  String zoneOutMovedFolder(int count);

  /// No description provided for @zoneInSourcePending.
  ///
  /// In zh, this message translates to:
  /// **'普通区里原来的那份这次没能从服务器上删掉（请求没推上去），下次同步时会删掉。'**
  String get zoneInSourcePending;

  /// No description provided for @zoneOutSourcePending.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本里原来的那份这次没能从服务器上删掉，下次解锁着同步时会删掉。'**
  String get zoneOutSourcePending;

  /// No description provided for @zoneLostAttachments.
  ///
  /// In zh, this message translates to:
  /// **'有 {count} 个附件没带过去，在正文里显示为占位。'**
  String zoneLostAttachments(int count);

  /// No description provided for @zoneFailedNotes.
  ///
  /// In zh, this message translates to:
  /// **'有 {count} 篇笔记没移过去，它们和原来的文件夹都还在原处。'**
  String zoneFailedNotes(int count);

  /// No description provided for @zoneInBackupsPurged.
  ///
  /// In zh, this message translates to:
  /// **'现有的备份已全部删除'**
  String get zoneInBackupsPurged;

  /// No description provided for @zoneInBackupsKept.
  ///
  /// In zh, this message translates to:
  /// **'备份没有删除：{reason} 可在网页版的「设置 · 备份」里删除。'**
  String zoneInBackupsKept(String reason);

  /// No description provided for @zoneBackupsKeptCancelled.
  ///
  /// In zh, this message translates to:
  /// **'没有通过再次验证。'**
  String get zoneBackupsKeptCancelled;

  /// No description provided for @zoneNeedUnlockTitle.
  ///
  /// In zh, this message translates to:
  /// **'先解锁私密笔记本'**
  String get zoneNeedUnlockTitle;

  /// No description provided for @zoneNeedUnlock.
  ///
  /// In zh, this message translates to:
  /// **'要先创建私密笔记本并解锁，才能移入内容。'**
  String get zoneNeedUnlock;

  /// No description provided for @zoneGoUnlock.
  ///
  /// In zh, this message translates to:
  /// **'去私密笔记本'**
  String get zoneGoUnlock;

  /// No description provided for @zoneGone.
  ///
  /// In zh, this message translates to:
  /// **'要移动的内容已不存在。'**
  String get zoneGone;

  /// No description provided for @zoneUnsynced.
  ///
  /// In zh, this message translates to:
  /// **'这篇笔记还有改动没同步完，没有移动，请同步完成后再移。'**
  String get zoneUnsynced;

  /// No description provided for @zoneFailed.
  ///
  /// In zh, this message translates to:
  /// **'没有移动：{reason}'**
  String zoneFailed(String reason);

  /// No description provided for @zoneReasonOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败。'**
  String get zoneReasonOffline;

  /// No description provided for @zoneReasonLocked.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本上锁了。'**
  String get zoneReasonLocked;

  /// No description provided for @zoneReasonNeedsLogin.
  ///
  /// In zh, this message translates to:
  /// **'要重新登录这个实例。'**
  String get zoneReasonNeedsLogin;

  /// No description provided for @zoneReasonBusy.
  ///
  /// In zh, this message translates to:
  /// **'后台正在同步，请稍后再试。'**
  String get zoneReasonBusy;

  /// No description provided for @zoneReasonTooLarge.
  ///
  /// In zh, this message translates to:
  /// **'有附件超过了单个附件的大小上限。'**
  String get zoneReasonTooLarge;

  /// No description provided for @zoneReasonStorageFull.
  ///
  /// In zh, this message translates to:
  /// **'实例的存储空间满了。'**
  String get zoneReasonStorageFull;

  /// No description provided for @zoneReasonVideoDisabled.
  ///
  /// In zh, this message translates to:
  /// **'实例不允许上传视频。'**
  String get zoneReasonVideoDisabled;

  /// No description provided for @zoneReasonRefused.
  ///
  /// In zh, this message translates to:
  /// **'服务器没有接受（{code}）。'**
  String zoneReasonRefused(String code);

  /// No description provided for @zoneReasonOther.
  ///
  /// In zh, this message translates to:
  /// **'出了点问题，请稍后再试。'**
  String get zoneReasonOther;

  /// No description provided for @zoneResumeTitle.
  ///
  /// In zh, this message translates to:
  /// **'接着做上次的移动'**
  String get zoneResumeTitle;

  /// No description provided for @zoneResumeContinue.
  ///
  /// In zh, this message translates to:
  /// **'继续'**
  String get zoneResumeContinue;

  /// No description provided for @zoneResumeDiscard.
  ///
  /// In zh, this message translates to:
  /// **'放弃'**
  String get zoneResumeDiscard;

  /// No description provided for @zoneDiscardHint.
  ///
  /// In zh, this message translates to:
  /// **'放弃后不再提示。正在移的那篇可能两边各有一份，请自己检查并删除多余的。'**
  String get zoneDiscardHint;

  /// No description provided for @zoneInResumeNote.
  ///
  /// In zh, this message translates to:
  /// **'上次把笔记「{name}」移入私密笔记本时中断了。'**
  String zoneInResumeNote(String name);

  /// No description provided for @zoneInResumeNoteUnnamed.
  ///
  /// In zh, this message translates to:
  /// **'上次把笔记移入私密笔记本时中断了。'**
  String get zoneInResumeNoteUnnamed;

  /// No description provided for @zoneInResumeFolder.
  ///
  /// In zh, this message translates to:
  /// **'上次把文件夹「{name}」移入私密笔记本时中断了。'**
  String zoneInResumeFolder(String name);

  /// No description provided for @zoneInResumeFolderUnnamed.
  ///
  /// In zh, this message translates to:
  /// **'上次把文件夹移入私密笔记本时中断了。'**
  String get zoneInResumeFolderUnnamed;

  /// No description provided for @zoneOutResumeNote.
  ///
  /// In zh, this message translates to:
  /// **'上次把笔记「{name}」移出到普通区时中断了。'**
  String zoneOutResumeNote(String name);

  /// No description provided for @zoneOutResumeNoteUnnamed.
  ///
  /// In zh, this message translates to:
  /// **'上次把笔记移出到普通区时中断了。'**
  String get zoneOutResumeNoteUnnamed;

  /// No description provided for @zoneOutResumeFolder.
  ///
  /// In zh, this message translates to:
  /// **'上次把文件夹「{name}」移出到普通区时中断了。'**
  String zoneOutResumeFolder(String name);

  /// No description provided for @zoneOutResumeFolderUnnamed.
  ///
  /// In zh, this message translates to:
  /// **'上次把文件夹移出到普通区时中断了。'**
  String get zoneOutResumeFolderUnnamed;

  /// No description provided for @zoneResumeLeft.
  ///
  /// In zh, this message translates to:
  /// **'还剩 {count} 篇没处理。'**
  String zoneResumeLeft(int count);

  /// No description provided for @zoneResumeOnlyFolder.
  ///
  /// In zh, this message translates to:
  /// **'只差删除原来的文件夹。'**
  String get zoneResumeOnlyFolder;

  /// No description provided for @zoneResumed.
  ///
  /// In zh, this message translates to:
  /// **'上次的移动已经做完了'**
  String get zoneResumed;

  /// No description provided for @zoneInterrupted.
  ///
  /// In zh, this message translates to:
  /// **'移动中断了，下次解锁私密笔记本时接着做。'**
  String get zoneInterrupted;

  /// No description provided for @zoneInInterrupted.
  ///
  /// In zh, this message translates to:
  /// **'移动中断了，原来的那份（含分享链接）还在普通区，下次解锁私密笔记本时接着做完。'**
  String get zoneInInterrupted;

  /// No description provided for @zoneInDiscardHint.
  ///
  /// In zh, this message translates to:
  /// **'放弃后不再提示。正在移的那篇可能两边各有一份，普通区里的明文和分享链接请自己检查并删除。'**
  String get zoneInDiscardHint;

  /// No description provided for @zoneBackupsPending.
  ///
  /// In zh, this message translates to:
  /// **'移入时选了同时删除现有的全部备份：还没有删，接着做完时再删。'**
  String get zoneBackupsPending;

  /// No description provided for @zoneResumeBackups.
  ///
  /// In zh, this message translates to:
  /// **'做完之后会删除现有的全部备份（上次移入时选的）。'**
  String get zoneResumeBackups;

  /// No description provided for @zoneDiscardBackups.
  ///
  /// In zh, this message translates to:
  /// **'现有的备份没有删除，可在网页版的设置 · 备份里手动删除。'**
  String get zoneDiscardBackups;

  /// No description provided for @zoneInChangedElsewhere.
  ///
  /// In zh, this message translates to:
  /// **'有 {count} 篇在中断期间被别处改过，普通区里的明文没删，两边各有一份。确认无误后请在普通区删除。'**
  String zoneInChangedElsewhere(int count);

  /// No description provided for @zoneOutChangedElsewhere.
  ///
  /// In zh, this message translates to:
  /// **'有 {count} 篇在中断期间被别处改过，私密笔记本里的没删，两边各有一份。'**
  String zoneOutChangedElsewhere(int count);

  /// No description provided for @zoneFolderKept.
  ///
  /// In zh, this message translates to:
  /// **'原来的文件夹没删，还在原处（里面有在别处改过的笔记，或中断期间放进去的东西）。'**
  String get zoneFolderKept;

  /// No description provided for @receiveTitle.
  ///
  /// In zh, this message translates to:
  /// **'保存到 SecureNote'**
  String get receiveTitle;

  /// No description provided for @receiveTitleLabel.
  ///
  /// In zh, this message translates to:
  /// **'标题'**
  String get receiveTitleLabel;

  /// No description provided for @receiveBodyLabel.
  ///
  /// In zh, this message translates to:
  /// **'正文'**
  String get receiveBodyLabel;

  /// No description provided for @receiveBodyPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'可以补充几句（可以不填）'**
  String get receiveBodyPlaceholder;

  /// No description provided for @receiveAttachments.
  ///
  /// In zh, this message translates to:
  /// **'附件（{count}）'**
  String receiveAttachments(int count);

  /// No description provided for @receiveRemove.
  ///
  /// In zh, this message translates to:
  /// **'去掉「{name}」'**
  String receiveRemove(String name);

  /// No description provided for @receiveSkipFooter.
  ///
  /// In zh, this message translates to:
  /// **'标红的文件不会加进笔记。'**
  String get receiveSkipFooter;

  /// No description provided for @receiveTarget.
  ///
  /// In zh, this message translates to:
  /// **'存到'**
  String get receiveTarget;

  /// No description provided for @receiveFolder.
  ///
  /// In zh, this message translates to:
  /// **'位置'**
  String get receiveFolder;

  /// No description provided for @receiveFolderRoot.
  ///
  /// In zh, this message translates to:
  /// **'最外层'**
  String get receiveFolderRoot;

  /// No description provided for @receiveSave.
  ///
  /// In zh, this message translates to:
  /// **'保存'**
  String get receiveSave;

  /// No description provided for @receiveSaving.
  ///
  /// In zh, this message translates to:
  /// **'正在保存（{done}/{total}）'**
  String receiveSaving(int done, int total);

  /// No description provided for @receiveSavingText.
  ///
  /// In zh, this message translates to:
  /// **'正在保存'**
  String get receiveSavingText;

  /// No description provided for @receiveSaved.
  ///
  /// In zh, this message translates to:
  /// **'已保存到 SecureNote'**
  String get receiveSaved;

  /// No description provided for @receiveSkippedTitle.
  ///
  /// In zh, this message translates to:
  /// **'有 {count} 个文件没有加进笔记'**
  String receiveSkippedTitle(int count);

  /// No description provided for @receiveSkippedLine.
  ///
  /// In zh, this message translates to:
  /// **'「{name}」：{reason}'**
  String receiveSkippedLine(String name, String reason);

  /// No description provided for @receiveReasonTooLarge.
  ///
  /// In zh, this message translates to:
  /// **'超过单个附件的大小上限（{max}）'**
  String receiveReasonTooLarge(String max);

  /// No description provided for @receiveReasonEmpty.
  ///
  /// In zh, this message translates to:
  /// **'是空文件'**
  String get receiveReasonEmpty;

  /// No description provided for @receiveReasonUnreadable.
  ///
  /// In zh, this message translates to:
  /// **'读不出来（分享它的 App 不给读，或者文件已经不在了）'**
  String get receiveReasonUnreadable;

  /// No description provided for @receiveNoInstance.
  ///
  /// In zh, this message translates to:
  /// **'先连接一个实例，才能保存分享来的内容。'**
  String get receiveNoInstance;

  /// No description provided for @receiveVaultLocked.
  ///
  /// In zh, this message translates to:
  /// **'私密笔记本上锁了，没有保存。'**
  String get receiveVaultLocked;

  /// No description provided for @receiveMarkdownOnly.
  ///
  /// In zh, this message translates to:
  /// **'本机 WebView 版本太低，会存成 Markdown 笔记。本机上显示源码，一些符号前会多出转义用的反斜杠；别的设备上正常。'**
  String get receiveMarkdownOnly;

  /// No description provided for @receiveTooLong.
  ///
  /// In zh, this message translates to:
  /// **'文字太长，超过了笔记的大小上限，没有保存。'**
  String get receiveTooLong;

  /// No description provided for @receiveFailed.
  ///
  /// In zh, this message translates to:
  /// **'没有保存：出了点问题，请再试一次。'**
  String get receiveFailed;

  /// No description provided for @uploadNoticeChannel.
  ///
  /// In zh, this message translates to:
  /// **'附件上传'**
  String get uploadNoticeChannel;

  /// No description provided for @rootWarningTitle.
  ///
  /// In zh, this message translates to:
  /// **'这台手机可能已被 root'**
  String get rootWarningTitle;

  /// No description provided for @rootWarningBody.
  ///
  /// In zh, this message translates to:
  /// **'发现：{hits}。\n\n拿到 root 权限的 App 能读取本 App 的数据，去掉防截屏等保护。\n\n只是提醒，不影响使用；定制的系统也可能误报。'**
  String rootWarningBody(String hits);

  /// No description provided for @rootWarningToolsTitle.
  ///
  /// In zh, this message translates to:
  /// **'发现了 root 工具的痕迹'**
  String get rootWarningToolsTitle;

  /// No description provided for @rootWarningToolsBody.
  ///
  /// In zh, this message translates to:
  /// **'发现：{hits}。\n\n这类工具一般要 root 才能运行，能读取本 App 的数据、去掉防截屏等保护，也能把 root 藏起来。\n\n只是提醒，不影响使用。'**
  String rootWarningToolsBody(String hits);

  /// No description provided for @rootWarningMute.
  ///
  /// In zh, this message translates to:
  /// **'不再提醒'**
  String get rootWarningMute;

  /// No description provided for @rootWarningOk.
  ///
  /// In zh, this message translates to:
  /// **'知道了'**
  String get rootWarningOk;

  /// No description provided for @rootWarningMuted.
  ///
  /// In zh, this message translates to:
  /// **'之后不再提醒，可以在设置里重新打开'**
  String get rootWarningMuted;

  /// No description provided for @rootHitSuExecutable.
  ///
  /// In zh, this message translates to:
  /// **'本 App 能执行的 su（{path}）'**
  String rootHitSuExecutable(String path);

  /// No description provided for @rootHitRootManager.
  ///
  /// In zh, this message translates to:
  /// **'root 管理器（{name}）'**
  String rootHitRootManager(String name);

  /// No description provided for @rootHitBootloaderUnlocked.
  ///
  /// In zh, this message translates to:
  /// **'bootloader 已解锁'**
  String get rootHitBootloaderUnlocked;

  /// No description provided for @rootHitBootNotVerified.
  ///
  /// In zh, this message translates to:
  /// **'系统没有通过校验'**
  String get rootHitBootNotVerified;

  /// No description provided for @rootHitSuNotExecutable.
  ///
  /// In zh, this message translates to:
  /// **'本 App 不能执行的 su（{path}）'**
  String rootHitSuNotExecutable(String path);

  /// No description provided for @rootHitFramework.
  ///
  /// In zh, this message translates to:
  /// **'注入框架（{name}）'**
  String rootHitFramework(String name);

  /// No description provided for @rootHitHider.
  ///
  /// In zh, this message translates to:
  /// **'隐藏工具（{name}）'**
  String rootHitHider(String name);

  /// No description provided for @rootHitRevoked.
  ///
  /// In zh, this message translates to:
  /// **'因为密钥泄露被 Google 吊销的证明证书（伪造证明的工具常用这种）'**
  String get rootHitRevoked;

  /// No description provided for @rootInjectionAdb.
  ///
  /// In zh, this message translates to:
  /// **'/data/adb 下的模块'**
  String get rootInjectionAdb;

  /// No description provided for @rootHitInjection.
  ///
  /// In zh, this message translates to:
  /// **'本 App 里有注入框架的痕迹（{names}）'**
  String rootHitInjection(String names);

  /// No description provided for @rootHitDebuggable.
  ///
  /// In zh, this message translates to:
  /// **'调试版的系统'**
  String get rootHitDebuggable;

  /// No description provided for @rootHitTestKeys.
  ///
  /// In zh, this message translates to:
  /// **'测试密钥签名的系统'**
  String get rootHitTestKeys;

  /// No description provided for @settingsRoot.
  ///
  /// In zh, this message translates to:
  /// **'root 检测'**
  String get settingsRoot;

  /// No description provided for @settingsRootWarning.
  ///
  /// In zh, this message translates to:
  /// **'检测到 root 时提醒'**
  String get settingsRootWarning;

  /// No description provided for @settingsRootFooter.
  ///
  /// In zh, this message translates to:
  /// **'每次启动 App 时检查一次，发现 root 的迹象就提醒，不影响使用。'**
  String get settingsRootFooter;

  /// No description provided for @settingsRootChecking.
  ///
  /// In zh, this message translates to:
  /// **'正在检查……'**
  String get settingsRootChecking;

  /// No description provided for @settingsRootUnavailable.
  ///
  /// In zh, this message translates to:
  /// **'这台手机上检查不了。'**
  String get settingsRootUnavailable;

  /// No description provided for @settingsRootFound.
  ///
  /// In zh, this message translates to:
  /// **'这次发现：{hits}。'**
  String settingsRootFound(String hits);

  /// No description provided for @settingsRootClean.
  ///
  /// In zh, this message translates to:
  /// **'这次没有发现 root 的迹象。'**
  String get settingsRootClean;

  /// No description provided for @settingsRootWeak.
  ///
  /// In zh, this message translates to:
  /// **'另有{hits}，单凭这些不提醒。'**
  String settingsRootWeak(String hits);

  /// No description provided for @settingsRootAttested.
  ///
  /// In zh, this message translates to:
  /// **'密钥证明：{lock}，{boot}。'**
  String settingsRootAttested(String lock, String boot);

  /// No description provided for @settingsRootLocked.
  ///
  /// In zh, this message translates to:
  /// **'bootloader 已锁定'**
  String get settingsRootLocked;

  /// No description provided for @settingsRootUnlocked.
  ///
  /// In zh, this message translates to:
  /// **'bootloader 已解锁'**
  String get settingsRootUnlocked;

  /// No description provided for @settingsRootBootVerified.
  ///
  /// In zh, this message translates to:
  /// **'系统校验通过'**
  String get settingsRootBootVerified;

  /// No description provided for @settingsRootBootSelfSigned.
  ///
  /// In zh, this message translates to:
  /// **'系统用自己的密钥签名（第三方系统）'**
  String get settingsRootBootSelfSigned;

  /// No description provided for @settingsRootBootUnverified.
  ///
  /// In zh, this message translates to:
  /// **'系统没有校验'**
  String get settingsRootBootUnverified;

  /// No description provided for @settingsRootBootFailed.
  ///
  /// In zh, this message translates to:
  /// **'系统校验失败'**
  String get settingsRootBootFailed;

  /// No description provided for @settingsRootUnattested.
  ///
  /// In zh, this message translates to:
  /// **'密钥证明无法验证（{reason}），只看本机的检查。'**
  String settingsRootUnattested(String reason);

  /// No description provided for @settingsRootIssueError.
  ///
  /// In zh, this message translates to:
  /// **'生成密钥失败'**
  String get settingsRootIssueError;

  /// No description provided for @settingsRootIssueBadChain.
  ///
  /// In zh, this message translates to:
  /// **'证书链验签不通过'**
  String get settingsRootIssueBadChain;

  /// No description provided for @settingsRootIssueNotGoogle.
  ///
  /// In zh, this message translates to:
  /// **'证书链不是 Google 的，模拟器一般是这样'**
  String get settingsRootIssueNotGoogle;

  /// No description provided for @settingsRootIssueRevoked.
  ///
  /// In zh, this message translates to:
  /// **'证书已被吊销'**
  String get settingsRootIssueRevoked;

  /// No description provided for @settingsRootIssueUnreadable.
  ///
  /// In zh, this message translates to:
  /// **'证明的内容读不懂'**
  String get settingsRootIssueUnreadable;

  /// No description provided for @settingsRootIssueChallenge.
  ///
  /// In zh, this message translates to:
  /// **'挑战值对不上'**
  String get settingsRootIssueChallenge;

  /// No description provided for @settingsRootIssueSoftware.
  ///
  /// In zh, this message translates to:
  /// **'只有软件级的证明'**
  String get settingsRootIssueSoftware;

  /// No description provided for @settingsRootIssueNoRootOfTrust.
  ///
  /// In zh, this message translates to:
  /// **'证明里没有启动状态'**
  String get settingsRootIssueNoRootOfTrust;

  /// No description provided for @tabOtp.
  ///
  /// In zh, this message translates to:
  /// **'验证码'**
  String get tabOtp;

  /// No description provided for @otpName.
  ///
  /// In zh, this message translates to:
  /// **'验证码器'**
  String get otpName;

  /// No description provided for @otpLoading.
  ///
  /// In zh, this message translates to:
  /// **'正在读取验证码器的状态…'**
  String get otpLoading;

  /// No description provided for @otpLoadFailed.
  ///
  /// In zh, this message translates to:
  /// **'读不到验证码器的状态。第一次打开要联网。'**
  String get otpLoadFailed;

  /// No description provided for @otpRetry.
  ///
  /// In zh, this message translates to:
  /// **'重试'**
  String get otpRetry;

  /// No description provided for @otpUnsupported.
  ///
  /// In zh, this message translates to:
  /// **'这个实例的版本还不支持验证码器。'**
  String get otpUnsupported;

  /// No description provided for @otpIntroTitle.
  ///
  /// In zh, this message translates to:
  /// **'两步验证码，存在你自己的实例里'**
  String get otpIntroTitle;

  /// No description provided for @otpIntroBody.
  ///
  /// In zh, this message translates to:
  /// **'验证码器只在 App 里用，可在几台手机间同步。账号在手机上加密后才上传，实例看不到。'**
  String get otpIntroBody;

  /// No description provided for @otpIntroPoint1.
  ///
  /// In zh, this message translates to:
  /// **'不用另设密码：每次打开都用指纹、人脸或手机的锁屏密码解锁。'**
  String get otpIntroPoint1;

  /// No description provided for @otpIntroPoint2.
  ///
  /// In zh, this message translates to:
  /// **'启用时会生成恢复密钥。换手机或去掉锁屏后，要用它或旧手机恢复。'**
  String get otpIntroPoint2;

  /// No description provided for @otpIntroPoint3.
  ///
  /// In zh, this message translates to:
  /// **'所有手机都丢了、恢复密钥也丢了，验证码就再也找不回来。'**
  String get otpIntroPoint3;

  /// No description provided for @otpEnable.
  ///
  /// In zh, this message translates to:
  /// **'启用验证码器'**
  String get otpEnable;

  /// No description provided for @otpEnableTitle.
  ///
  /// In zh, this message translates to:
  /// **'启用验证码器'**
  String get otpEnableTitle;

  /// No description provided for @otpKeyTitle.
  ///
  /// In zh, this message translates to:
  /// **'保存恢复密钥'**
  String get otpKeyTitle;

  /// No description provided for @otpKeyIntro.
  ///
  /// In zh, this message translates to:
  /// **'这是验证码器的恢复密钥，和私密笔记本的不同。请存到本机以外的地方。'**
  String get otpKeyIntro;

  /// No description provided for @otpKeyWarning.
  ///
  /// In zh, this message translates to:
  /// **'所有手机都丢了、这个恢复密钥也丢了，就再也找不回验证码。它只显示这一次。'**
  String get otpKeyWarning;

  /// No description provided for @otpRecoveryKeyLabel.
  ///
  /// In zh, this message translates to:
  /// **'恢复密钥，共 11 组，显示在屏幕上'**
  String get otpRecoveryKeyLabel;

  /// No description provided for @otpRecoveryCopy.
  ///
  /// In zh, this message translates to:
  /// **'复制'**
  String get otpRecoveryCopy;

  /// No description provided for @otpRecoveryCopied.
  ///
  /// In zh, this message translates to:
  /// **'已复制，30 秒后从剪贴板清除'**
  String get otpRecoveryCopied;

  /// No description provided for @otpRecoverySave.
  ///
  /// In zh, this message translates to:
  /// **'存成文件'**
  String get otpRecoverySave;

  /// No description provided for @otpRecoverySaved.
  ///
  /// In zh, this message translates to:
  /// **'已保存'**
  String get otpRecoverySaved;

  /// No description provided for @otpRecoverySaveFailed.
  ///
  /// In zh, this message translates to:
  /// **'没有保存成功'**
  String get otpRecoverySaveFailed;

  /// No description provided for @otpSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'SecureNote 验证码器的恢复密钥'**
  String get otpSheetTitle;

  /// No description provided for @otpSheetInstance.
  ///
  /// In zh, this message translates to:
  /// **'实例'**
  String get otpSheetInstance;

  /// No description provided for @otpSheetGeneratedAt.
  ///
  /// In zh, this message translates to:
  /// **'生成时间'**
  String get otpSheetGeneratedAt;

  /// No description provided for @otpSheetWarning.
  ///
  /// In zh, this message translates to:
  /// **'换手机或去掉锁屏后，用它恢复验证码器。拿到它又能登录你实例的人，能读出全部验证码。'**
  String get otpSheetWarning;

  /// No description provided for @otpKeyNext.
  ///
  /// In zh, this message translates to:
  /// **'已经保存，下一步'**
  String get otpKeyNext;

  /// No description provided for @otpConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'核对恢复密钥'**
  String get otpConfirmTitle;

  /// No description provided for @otpConfirmGroup.
  ///
  /// In zh, this message translates to:
  /// **'第 {index} 组'**
  String otpConfirmGroup(int index);

  /// No description provided for @otpConfirmWrong.
  ///
  /// In zh, this message translates to:
  /// **'这一组不对，再输一次。'**
  String get otpConfirmWrong;

  /// No description provided for @otpConfirmBack.
  ///
  /// In zh, this message translates to:
  /// **'回去看恢复密钥'**
  String get otpConfirmBack;

  /// No description provided for @otpKeyBackspace.
  ///
  /// In zh, this message translates to:
  /// **'退格'**
  String get otpKeyBackspace;

  /// No description provided for @otpFinishTitle.
  ///
  /// In zh, this message translates to:
  /// **'最后一步'**
  String get otpFinishTitle;

  /// No description provided for @otpFinishIntro.
  ///
  /// In zh, this message translates to:
  /// **'用指纹、人脸或锁屏密码确认，在这台手机上保存验证码器的钥匙，再交给实例登记。'**
  String get otpFinishIntro;

  /// No description provided for @otpFinish.
  ///
  /// In zh, this message translates to:
  /// **'完成'**
  String get otpFinish;

  /// No description provided for @otpFinishing.
  ///
  /// In zh, this message translates to:
  /// **'正在保存…'**
  String get otpFinishing;

  /// No description provided for @otpEnabled.
  ///
  /// In zh, this message translates to:
  /// **'验证码器已启用'**
  String get otpEnabled;

  /// No description provided for @otpPromptEnableTitle.
  ///
  /// In zh, this message translates to:
  /// **'在这台手机上保存验证码器'**
  String get otpPromptEnableTitle;

  /// No description provided for @otpPromptUnlockTitle.
  ///
  /// In zh, this message translates to:
  /// **'解锁验证码器'**
  String get otpPromptUnlockTitle;

  /// No description provided for @otpCancelEnableTitle.
  ///
  /// In zh, this message translates to:
  /// **'放弃启用？'**
  String get otpCancelEnableTitle;

  /// No description provided for @otpCancelEnableMessage.
  ///
  /// In zh, this message translates to:
  /// **'刚才生成的恢复密钥会作废，存下的那份也就没用了。'**
  String get otpCancelEnableMessage;

  /// No description provided for @otpCancelEnableConfirm.
  ///
  /// In zh, this message translates to:
  /// **'放弃'**
  String get otpCancelEnableConfirm;

  /// No description provided for @otpCancelEnableKeep.
  ///
  /// In zh, this message translates to:
  /// **'继续启用'**
  String get otpCancelEnableKeep;

  /// No description provided for @otpUnlockTitle.
  ///
  /// In zh, this message translates to:
  /// **'验证码器上着锁'**
  String get otpUnlockTitle;

  /// No description provided for @otpUnlockIntro.
  ///
  /// In zh, this message translates to:
  /// **'用指纹、人脸或手机的锁屏密码解锁。离开 App、关掉屏幕时会马上锁上。'**
  String get otpUnlockIntro;

  /// No description provided for @otpUnlock.
  ///
  /// In zh, this message translates to:
  /// **'解锁'**
  String get otpUnlock;

  /// No description provided for @otpUnlocking.
  ///
  /// In zh, this message translates to:
  /// **'正在解锁…'**
  String get otpUnlocking;

  /// No description provided for @otpLockedManual.
  ///
  /// In zh, this message translates to:
  /// **'已上锁。'**
  String get otpLockedManual;

  /// No description provided for @otpLockedBackground.
  ///
  /// In zh, this message translates to:
  /// **'离开了 App，已自动上锁。'**
  String get otpLockedBackground;

  /// No description provided for @otpLockedScreenOff.
  ///
  /// In zh, this message translates to:
  /// **'屏幕关了，已自动上锁。'**
  String get otpLockedScreenOff;

  /// No description provided for @otpLockedExpired.
  ///
  /// In zh, this message translates to:
  /// **'解锁满 1 小时，已自动上锁。'**
  String get otpLockedExpired;

  /// No description provided for @otpLockedServer.
  ///
  /// In zh, this message translates to:
  /// **'实例上的解锁状态没有了，已上锁。'**
  String get otpLockedServer;

  /// No description provided for @otpProblemNoLockScreen.
  ///
  /// In zh, this message translates to:
  /// **'这台手机没有设锁屏，不能使用验证码器。先在系统设置里设一个锁屏密码。'**
  String get otpProblemNoLockScreen;

  /// No description provided for @otpProblemInvalidated.
  ///
  /// In zh, this message translates to:
  /// **'本机保存的钥匙失效了，请用恢复密钥或旧手机重新设置。'**
  String get otpProblemInvalidated;

  /// No description provided for @otpProblemReplaced.
  ///
  /// In zh, this message translates to:
  /// **'验证码器在别处停用后又重新启用过，本机保存的是之前那一个。'**
  String get otpProblemReplaced;

  /// No description provided for @otpProblemWard.
  ///
  /// In zh, this message translates to:
  /// **'系统不让 App 锁住一小块内存，验证码器不能在这台手机上使用。'**
  String get otpProblemWard;

  /// No description provided for @otpProblemOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，暂不同步。验证码按本机时间计算。'**
  String get otpProblemOffline;

  /// No description provided for @otpNoDeviceTitle.
  ///
  /// In zh, this message translates to:
  /// **'这台手机还没有设置验证码器'**
  String get otpNoDeviceTitle;

  /// No description provided for @otpNoDeviceIntro.
  ///
  /// In zh, this message translates to:
  /// **'验证码器是在别的手机上启用的。用旧手机扫码或输入恢复密钥即可使用。'**
  String get otpNoDeviceIntro;

  /// No description provided for @otpReset.
  ///
  /// In zh, this message translates to:
  /// **'恢复密钥和手机都丢了？重置验证码器'**
  String get otpReset;

  /// No description provided for @otpResetTitle.
  ///
  /// In zh, this message translates to:
  /// **'重置验证码器？'**
  String get otpResetTitle;

  /// No description provided for @otpResetMessage.
  ///
  /// In zh, this message translates to:
  /// **'验证码器和全部账号都会删除，无法恢复，之后可以重新启用。'**
  String get otpResetMessage;

  /// No description provided for @otpResetConfirm.
  ///
  /// In zh, this message translates to:
  /// **'重置'**
  String get otpResetConfirm;

  /// No description provided for @otpResetDone.
  ///
  /// In zh, this message translates to:
  /// **'验证码器已重置'**
  String get otpResetDone;

  /// No description provided for @otpEmpty.
  ///
  /// In zh, this message translates to:
  /// **'还没有账号'**
  String get otpEmpty;

  /// No description provided for @otpLock.
  ///
  /// In zh, this message translates to:
  /// **'上锁'**
  String get otpLock;

  /// No description provided for @otpMore.
  ///
  /// In zh, this message translates to:
  /// **'更多'**
  String get otpMore;

  /// No description provided for @otpDisable.
  ///
  /// In zh, this message translates to:
  /// **'停用验证码器'**
  String get otpDisable;

  /// No description provided for @otpDisableTitle.
  ///
  /// In zh, this message translates to:
  /// **'停用验证码器？'**
  String get otpDisableTitle;

  /// No description provided for @otpDisableMessage.
  ///
  /// In zh, this message translates to:
  /// **'所有设备上的验证码器和账号都会删除，无法恢复。停用前请先在各网站关闭两步验证，或换用别的验证器。'**
  String get otpDisableMessage;

  /// No description provided for @otpDisableConfirm.
  ///
  /// In zh, this message translates to:
  /// **'停用'**
  String get otpDisableConfirm;

  /// No description provided for @otpDisabled.
  ///
  /// In zh, this message translates to:
  /// **'验证码器已停用'**
  String get otpDisabled;

  /// No description provided for @otpErrorLockout.
  ///
  /// In zh, this message translates to:
  /// **'错的次数太多，过一会儿再试。'**
  String get otpErrorLockout;

  /// No description provided for @otpErrorLockoutPermanent.
  ///
  /// In zh, this message translates to:
  /// **'错的次数太多，先用锁屏密码解开手机再试。'**
  String get otpErrorLockoutPermanent;

  /// No description provided for @otpErrorUnsupported.
  ///
  /// In zh, this message translates to:
  /// **'这个平台还不支持验证码器。'**
  String get otpErrorUnsupported;

  /// No description provided for @otpErrorOffline.
  ///
  /// In zh, this message translates to:
  /// **'连接服务器失败，请稍后再试。'**
  String get otpErrorOffline;

  /// No description provided for @otpErrorExists.
  ///
  /// In zh, this message translates to:
  /// **'实例上已经启用了验证码器（可能刚在别的手机上启用）。'**
  String get otpErrorExists;

  /// No description provided for @otpErrorChangedElsewhere.
  ///
  /// In zh, this message translates to:
  /// **'验证码器刚在别处换过密钥或重新启用了，什么都没删。'**
  String get otpErrorChangedElsewhere;

  /// No description provided for @otpErrorGeneric.
  ///
  /// In zh, this message translates to:
  /// **'没有成功，稍后再试。'**
  String get otpErrorGeneric;

  /// No description provided for @otpConfirmIntro.
  ///
  /// In zh, this message translates to:
  /// **'照着保存的那份，用下面的键盘输入其中 {count} 组。'**
  String otpConfirmIntro(int count);

  /// No description provided for @otpConfirmProgress.
  ///
  /// In zh, this message translates to:
  /// **'第 {current} 组，共 {total} 组'**
  String otpConfirmProgress(int current, int total);

  /// No description provided for @otpConfirmTyped.
  ///
  /// In zh, this message translates to:
  /// **'已输入 {typed} 个，共 {total} 个'**
  String otpConfirmTyped(int typed, int total);

  /// No description provided for @otpSearch.
  ///
  /// In zh, this message translates to:
  /// **'搜索'**
  String get otpSearch;

  /// No description provided for @otpAdd.
  ///
  /// In zh, this message translates to:
  /// **'添加账号'**
  String get otpAdd;

  /// No description provided for @otpAddScan.
  ///
  /// In zh, this message translates to:
  /// **'扫描二维码'**
  String get otpAddScan;

  /// No description provided for @otpAddImage.
  ///
  /// In zh, this message translates to:
  /// **'从图片识别'**
  String get otpAddImage;

  /// No description provided for @otpAddPaste.
  ///
  /// In zh, this message translates to:
  /// **'粘贴链接'**
  String get otpAddPaste;

  /// No description provided for @otpAddManual.
  ///
  /// In zh, this message translates to:
  /// **'手动输入'**
  String get otpAddManual;

  /// No description provided for @otpPinned.
  ///
  /// In zh, this message translates to:
  /// **'置顶'**
  String get otpPinned;

  /// No description provided for @otpUngrouped.
  ///
  /// In zh, this message translates to:
  /// **'未分组'**
  String get otpUngrouped;

  /// No description provided for @otpEmptyHint.
  ///
  /// In zh, this message translates to:
  /// **'点右上角的 + 添加：扫码、从图片识别、粘贴链接或者手动输入。'**
  String get otpEmptyHint;

  /// No description provided for @otpSearchEmpty.
  ///
  /// In zh, this message translates to:
  /// **'没有找到'**
  String get otpSearchEmpty;

  /// No description provided for @otpCodeCopied.
  ///
  /// In zh, this message translates to:
  /// **'验证码已复制，30 秒后从剪贴板清除'**
  String get otpCodeCopied;

  /// No description provided for @otpCopyHint.
  ///
  /// In zh, this message translates to:
  /// **'点一下复制验证码'**
  String get otpCopyHint;

  /// No description provided for @otpNextCode.
  ///
  /// In zh, this message translates to:
  /// **'下一个 {code}'**
  String otpNextCode(String code);

  /// No description provided for @otpSecondsLeft.
  ///
  /// In zh, this message translates to:
  /// **'还剩 {seconds} 秒'**
  String otpSecondsLeft(int seconds);

  /// No description provided for @otpPin.
  ///
  /// In zh, this message translates to:
  /// **'置顶'**
  String get otpPin;

  /// No description provided for @otpUnpin.
  ///
  /// In zh, this message translates to:
  /// **'取消置顶'**
  String get otpUnpin;

  /// No description provided for @otpEdit.
  ///
  /// In zh, this message translates to:
  /// **'编辑'**
  String get otpEdit;

  /// No description provided for @otpDelete.
  ///
  /// In zh, this message translates to:
  /// **'删除'**
  String get otpDelete;

  /// No description provided for @otpDeletedToast.
  ///
  /// In zh, this message translates to:
  /// **'已移到最近删除，{days} 天后彻底删除'**
  String otpDeletedToast(int days);

  /// No description provided for @otpUnreadable.
  ///
  /// In zh, this message translates to:
  /// **'有 {count} 条解不开（不是这个验证码器的，或者被改过），没有显示。'**
  String otpUnreadable(int count);

  /// No description provided for @otpNoIssuer.
  ///
  /// In zh, this message translates to:
  /// **'未命名'**
  String get otpNoIssuer;

  /// No description provided for @otpNewGroup.
  ///
  /// In zh, this message translates to:
  /// **'新建分组'**
  String get otpNewGroup;

  /// No description provided for @otpGroupName.
  ///
  /// In zh, this message translates to:
  /// **'分组名'**
  String get otpGroupName;

  /// No description provided for @otpCreate.
  ///
  /// In zh, this message translates to:
  /// **'新建'**
  String get otpCreate;

  /// No description provided for @otpGroupCreated.
  ///
  /// In zh, this message translates to:
  /// **'分组已建好'**
  String get otpGroupCreated;

  /// No description provided for @otpPickGroup.
  ///
  /// In zh, this message translates to:
  /// **'放进哪个分组'**
  String get otpPickGroup;

  /// No description provided for @otpNoGroup.
  ///
  /// In zh, this message translates to:
  /// **'不分组'**
  String get otpNoGroup;

  /// No description provided for @otpNewGroupEllipsis.
  ///
  /// In zh, this message translates to:
  /// **'新建分组…'**
  String get otpNewGroupEllipsis;

  /// No description provided for @otpPasteEmpty.
  ///
  /// In zh, this message translates to:
  /// **'剪贴板里没有文字'**
  String get otpPasteEmpty;

  /// No description provided for @otpPasteUnknown.
  ///
  /// In zh, this message translates to:
  /// **'剪贴板里不是验证码的链接（otpauth://）'**
  String get otpPasteUnknown;

  /// No description provided for @otpLinkUnsupported.
  ///
  /// In zh, this message translates to:
  /// **'这个账号的验证码存不了（比如 HOTP、Steam、超过 8 位）'**
  String get otpLinkUnsupported;

  /// No description provided for @otpImageNoCode.
  ///
  /// In zh, this message translates to:
  /// **'图片里没有找到二维码'**
  String get otpImageNoCode;

  /// No description provided for @otpImageBad.
  ///
  /// In zh, this message translates to:
  /// **'图片打不开，只支持 PNG 和 JPEG'**
  String get otpImageBad;

  /// No description provided for @otpAddTitle.
  ///
  /// In zh, this message translates to:
  /// **'添加账号'**
  String get otpAddTitle;

  /// No description provided for @otpManualTitle.
  ///
  /// In zh, this message translates to:
  /// **'手动输入'**
  String get otpManualTitle;

  /// No description provided for @otpFieldIssuer.
  ///
  /// In zh, this message translates to:
  /// **'网站或服务'**
  String get otpFieldIssuer;

  /// No description provided for @otpFieldIssuerPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'例如 GitHub'**
  String get otpFieldIssuerPlaceholder;

  /// No description provided for @otpFieldAccount.
  ///
  /// In zh, this message translates to:
  /// **'账号'**
  String get otpFieldAccount;

  /// No description provided for @otpFieldAccountPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'例如邮箱或用户名'**
  String get otpFieldAccountPlaceholder;

  /// No description provided for @otpFieldSecret.
  ///
  /// In zh, this message translates to:
  /// **'密钥'**
  String get otpFieldSecret;

  /// No description provided for @otpSecretHint.
  ///
  /// In zh, this message translates to:
  /// **'网站在「无法扫码」时给出的那串字母和数字，空格不用输。'**
  String get otpSecretHint;

  /// No description provided for @otpSecretTyped.
  ///
  /// In zh, this message translates to:
  /// **'已输入 {count} 个字符'**
  String otpSecretTyped(int count);

  /// No description provided for @otpSecretInvalid.
  ///
  /// In zh, this message translates to:
  /// **'密钥不对：只能有 A 到 Z 和 2 到 7，检查一下有没有输错。'**
  String get otpSecretInvalid;

  /// No description provided for @otpAdvanced.
  ///
  /// In zh, this message translates to:
  /// **'高级'**
  String get otpAdvanced;

  /// No description provided for @otpAlgorithm.
  ///
  /// In zh, this message translates to:
  /// **'算法'**
  String get otpAlgorithm;

  /// No description provided for @otpDigits.
  ///
  /// In zh, this message translates to:
  /// **'位数'**
  String get otpDigits;

  /// No description provided for @otpPeriod.
  ///
  /// In zh, this message translates to:
  /// **'周期'**
  String get otpPeriod;

  /// No description provided for @otpPeriodSeconds.
  ///
  /// In zh, this message translates to:
  /// **'{seconds} 秒'**
  String otpPeriodSeconds(int seconds);

  /// No description provided for @otpSettingsSummary.
  ///
  /// In zh, this message translates to:
  /// **'{algorithm} · {digits} 位 · 每 {period} 秒'**
  String otpSettingsSummary(String algorithm, int digits, int period);

  /// No description provided for @otpAddSubmit.
  ///
  /// In zh, this message translates to:
  /// **'添加'**
  String get otpAddSubmit;

  /// No description provided for @otpAdded.
  ///
  /// In zh, this message translates to:
  /// **'已添加'**
  String get otpAdded;

  /// No description provided for @otpDuplicateTitle.
  ///
  /// In zh, this message translates to:
  /// **'已经有了'**
  String get otpDuplicateTitle;

  /// No description provided for @otpDuplicateAlert.
  ///
  /// In zh, this message translates to:
  /// **'已经有了：下面这一条用的是同一个密钥，不会重复添加。'**
  String get otpDuplicateAlert;

  /// No description provided for @otpDuplicateMessage.
  ///
  /// In zh, this message translates to:
  /// **'「{name}」用的是同一个密钥，不会重复添加。'**
  String otpDuplicateMessage(String name);

  /// No description provided for @otpDuplicateOpen.
  ///
  /// In zh, this message translates to:
  /// **'打开那一条'**
  String get otpDuplicateOpen;

  /// No description provided for @otpCloudflareWarning.
  ///
  /// In zh, this message translates to:
  /// **'实例就在 Cloudflare 上，手机丢了可能连 Cloudflare 都登录不了，务必另存它的备用恢复码。'**
  String get otpCloudflareWarning;

  /// No description provided for @otpFieldNote.
  ///
  /// In zh, this message translates to:
  /// **'备注'**
  String get otpFieldNote;

  /// No description provided for @otpFieldGroup.
  ///
  /// In zh, this message translates to:
  /// **'分组'**
  String get otpFieldGroup;

  /// No description provided for @otpPinSwitch.
  ///
  /// In zh, this message translates to:
  /// **'置顶'**
  String get otpPinSwitch;

  /// No description provided for @otpSave.
  ///
  /// In zh, this message translates to:
  /// **'保存'**
  String get otpSave;

  /// No description provided for @otpSaved.
  ///
  /// In zh, this message translates to:
  /// **'已保存'**
  String get otpSaved;

  /// No description provided for @otpReadOnly.
  ///
  /// In zh, this message translates to:
  /// **'这一条是更新版本的 App 存的，这个版本只能看、不能改。'**
  String get otpReadOnly;

  /// No description provided for @otpItemTitle.
  ///
  /// In zh, this message translates to:
  /// **'账号'**
  String get otpItemTitle;

  /// No description provided for @otpDeleteTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除这个账号？'**
  String get otpDeleteTitle;

  /// No description provided for @otpDeleteMessage.
  ///
  /// In zh, this message translates to:
  /// **'先放进「最近删除」，{days} 天内可恢复。删除前请先在网站上关闭两步验证，或换用别的验证器。'**
  String otpDeleteMessage(int days);

  /// No description provided for @otpImageUnknown.
  ///
  /// In zh, this message translates to:
  /// **'图片里的二维码不是验证码的链接（otpauth://）'**
  String get otpImageUnknown;

  /// No description provided for @otpScanHint.
  ///
  /// In zh, this message translates to:
  /// **'把二维码放进框里'**
  String get otpScanHint;

  /// No description provided for @otpScanUnknown.
  ///
  /// In zh, this message translates to:
  /// **'这个二维码不是验证码的链接（otpauth://）'**
  String get otpScanUnknown;

  /// No description provided for @otpScanTorchOn.
  ///
  /// In zh, this message translates to:
  /// **'打开手电筒'**
  String get otpScanTorchOn;

  /// No description provided for @otpScanTorchOff.
  ///
  /// In zh, this message translates to:
  /// **'关掉手电筒'**
  String get otpScanTorchOff;

  /// No description provided for @otpScanClose.
  ///
  /// In zh, this message translates to:
  /// **'关闭'**
  String get otpScanClose;

  /// No description provided for @otpCameraDenied.
  ///
  /// In zh, this message translates to:
  /// **'扫码要用相机。相机只在这一页打开，画面只在这台手机上找二维码，不保存、不上传。'**
  String get otpCameraDenied;

  /// No description provided for @otpCameraAllow.
  ///
  /// In zh, this message translates to:
  /// **'允许使用相机'**
  String get otpCameraAllow;

  /// No description provided for @otpCameraBlocked.
  ///
  /// In zh, this message translates to:
  /// **'相机权限关着，请到系统设置里打开。'**
  String get otpCameraBlocked;

  /// No description provided for @otpCameraSettings.
  ///
  /// In zh, this message translates to:
  /// **'打开系统设置'**
  String get otpCameraSettings;

  /// No description provided for @otpCameraFailed.
  ///
  /// In zh, this message translates to:
  /// **'打不开相机，可能正被别的 App 占用。可以从图片识别，或粘贴链接、手动输入。'**
  String get otpCameraFailed;

  /// No description provided for @otpTapToReveal.
  ///
  /// In zh, this message translates to:
  /// **'点击显示'**
  String get otpTapToReveal;

  /// No description provided for @otpRevealHint.
  ///
  /// In zh, this message translates to:
  /// **'点击显示验证码，30 秒后隐藏'**
  String get otpRevealHint;

  /// No description provided for @settingsOtp.
  ///
  /// In zh, this message translates to:
  /// **'验证码器'**
  String get settingsOtp;

  /// No description provided for @settingsOtpShowCodes.
  ///
  /// In zh, this message translates to:
  /// **'直接显示验证码'**
  String get settingsOtpShowCodes;

  /// No description provided for @settingsOtpShowNext.
  ///
  /// In zh, this message translates to:
  /// **'显示下一个验证码'**
  String get settingsOtpShowNext;

  /// No description provided for @settingsOtpLockAfter.
  ///
  /// In zh, this message translates to:
  /// **'离开多久后上锁'**
  String get settingsOtpLockAfter;

  /// No description provided for @settingsOtpLockAfterFooter.
  ///
  /// In zh, this message translates to:
  /// **'只对本机生效。不选「立即」时，这段时间里密钥留在内存中，root 过的手机能读到。'**
  String get settingsOtpLockAfterFooter;

  /// No description provided for @settingsOtpFooter.
  ///
  /// In zh, this message translates to:
  /// **'只对本机生效。点击显示 30 秒。开启「显示下一个验证码」时，后续验证码将被显示。'**
  String get settingsOtpFooter;

  /// No description provided for @otpRecentlyDeleted.
  ///
  /// In zh, this message translates to:
  /// **'最近删除'**
  String get otpRecentlyDeleted;

  /// No description provided for @otpManageGroups.
  ///
  /// In zh, this message translates to:
  /// **'管理分组'**
  String get otpManageGroups;

  /// No description provided for @otpReorder.
  ///
  /// In zh, this message translates to:
  /// **'调整顺序'**
  String get otpReorder;

  /// No description provided for @otpReorderDone.
  ///
  /// In zh, this message translates to:
  /// **'完成'**
  String get otpReorderDone;

  /// No description provided for @otpReorderHint.
  ///
  /// In zh, this message translates to:
  /// **'按住右边的把手拖动，调整同一处里的顺序。要换分组，在账号的编辑页里改。'**
  String get otpReorderHint;

  /// No description provided for @otpDeletedEmpty.
  ///
  /// In zh, this message translates to:
  /// **'「最近删除」是空的'**
  String get otpDeletedEmpty;

  /// No description provided for @otpDeletedFooter.
  ///
  /// In zh, this message translates to:
  /// **'删除的账号和分组在这里保留 {days} 天，之后彻底删除。'**
  String otpDeletedFooter(int days);

  /// No description provided for @otpChangeRetention.
  ///
  /// In zh, this message translates to:
  /// **'改保留天数'**
  String get otpChangeRetention;

  /// No description provided for @otpDaysLeft.
  ///
  /// In zh, this message translates to:
  /// **'{days} 天后彻底删除'**
  String otpDaysLeft(int days);

  /// No description provided for @otpDaysLeftNow.
  ///
  /// In zh, this message translates to:
  /// **'马上彻底删除'**
  String get otpDaysLeftNow;

  /// No description provided for @otpDeletedGroupLabel.
  ///
  /// In zh, this message translates to:
  /// **'分组'**
  String get otpDeletedGroupLabel;

  /// No description provided for @otpRestore.
  ///
  /// In zh, this message translates to:
  /// **'恢复'**
  String get otpRestore;

  /// No description provided for @otpRestored.
  ///
  /// In zh, this message translates to:
  /// **'已恢复'**
  String get otpRestored;

  /// No description provided for @otpPurge.
  ///
  /// In zh, this message translates to:
  /// **'彻底删除'**
  String get otpPurge;

  /// No description provided for @otpPurgeTitle.
  ///
  /// In zh, this message translates to:
  /// **'彻底删除这一条？'**
  String get otpPurgeTitle;

  /// No description provided for @otpPurgeMessage.
  ///
  /// In zh, this message translates to:
  /// **'彻底删除后无法恢复。如果是账号，请先在网站上关闭两步验证，或换用别的验证器。'**
  String get otpPurgeMessage;

  /// No description provided for @otpPurged.
  ///
  /// In zh, this message translates to:
  /// **'已彻底删除'**
  String get otpPurged;

  /// No description provided for @otpPurgeAll.
  ///
  /// In zh, this message translates to:
  /// **'全部彻底删除'**
  String get otpPurgeAll;

  /// No description provided for @otpPurgeAllTitle.
  ///
  /// In zh, this message translates to:
  /// **'彻底删除全部 {count} 条？'**
  String otpPurgeAllTitle(int count);

  /// No description provided for @otpGroupsEmpty.
  ///
  /// In zh, this message translates to:
  /// **'还没有分组'**
  String get otpGroupsEmpty;

  /// No description provided for @otpGroupsFooter.
  ///
  /// In zh, this message translates to:
  /// **'拖动右边的把手调整顺序，点击改名，左滑删除。删除分组时，里面的账号回到「未分组」。'**
  String get otpGroupsFooter;

  /// No description provided for @otpRename.
  ///
  /// In zh, this message translates to:
  /// **'改名'**
  String get otpRename;

  /// No description provided for @otpRenameGroup.
  ///
  /// In zh, this message translates to:
  /// **'改分组名'**
  String get otpRenameGroup;

  /// No description provided for @otpGroupRenamed.
  ///
  /// In zh, this message translates to:
  /// **'分组已改名'**
  String get otpGroupRenamed;

  /// No description provided for @otpDeleteGroupTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除这个分组？'**
  String get otpDeleteGroupTitle;

  /// No description provided for @otpDeleteGroupMessage.
  ///
  /// In zh, this message translates to:
  /// **'里面的 {count} 个账号回到「未分组」，分组先放进「最近删除」。'**
  String otpDeleteGroupMessage(int count);

  /// No description provided for @otpGroupDeletedToast.
  ///
  /// In zh, this message translates to:
  /// **'分组已移到最近删除'**
  String get otpGroupDeletedToast;

  /// No description provided for @otpGroupAccounts.
  ///
  /// In zh, this message translates to:
  /// **'{count} 个账号'**
  String otpGroupAccounts(int count);

  /// No description provided for @otpNoticeUnknownItem.
  ///
  /// In zh, this message translates to:
  /// **'一个账号'**
  String get otpNoticeUnknownItem;

  /// No description provided for @otpNoticeKeptAfterDelete.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」在一台手机上删了、在另一台上又改过，已经保留。'**
  String otpNoticeKeptAfterDelete(String title);

  /// No description provided for @otpNoticeRollback.
  ///
  /// In zh, this message translates to:
  /// **'服务端的「{title}」比本机见过的更旧，没有采用。可能是服务端出错，也可能被人改过。'**
  String otpNoticeRollback(String title);

  /// No description provided for @otpNoticeSwapped.
  ///
  /// In zh, this message translates to:
  /// **'服务端的「{title}」和本机见过的同一版内容不同，没有采用。可能是服务端出错，也可能被人改过。'**
  String otpNoticeSwapped(String title);

  /// No description provided for @otpNoticeInvalid.
  ///
  /// In zh, this message translates to:
  /// **'服务端上有一条解不开（不是这个验证码器的，或者被改过），没有收下。'**
  String get otpNoticeInvalid;

  /// No description provided for @otpNoticeServerDeleted.
  ///
  /// In zh, this message translates to:
  /// **'服务端彻底删除了「{title}」，但本机的还不该删，已保留，可以重新上传。'**
  String otpNoticeServerDeleted(String title);

  /// No description provided for @otpNoticeRejected.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」没能推上去（{reason}），过一会儿会再试。'**
  String otpNoticeRejected(String title, String reason);

  /// No description provided for @otpRejectTooMany.
  ///
  /// In zh, this message translates to:
  /// **'验证码器的条目到了上限'**
  String get otpRejectTooMany;

  /// No description provided for @otpRejectDatabaseFull.
  ///
  /// In zh, this message translates to:
  /// **'实例的数据库满了'**
  String get otpRejectDatabaseFull;

  /// No description provided for @otpRejectOther.
  ///
  /// In zh, this message translates to:
  /// **'服务端拒绝了'**
  String get otpRejectOther;

  /// No description provided for @otpRejectBadVersion.
  ///
  /// In zh, this message translates to:
  /// **'服务端回报的版本号不对'**
  String get otpRejectBadVersion;

  /// No description provided for @otpNoticeMergeFailed.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」两边的改动合并不了，已采用服务端的版本，本机未上传的改动没有保留。'**
  String otpNoticeMergeFailed(String title);

  /// No description provided for @otpNoticeReupload.
  ///
  /// In zh, this message translates to:
  /// **'重新上传'**
  String get otpNoticeReupload;

  /// No description provided for @otpNoticeDismiss.
  ///
  /// In zh, this message translates to:
  /// **'知道了'**
  String get otpNoticeDismiss;

  /// No description provided for @otpReuploaded.
  ///
  /// In zh, this message translates to:
  /// **'已重新上传'**
  String get otpReuploaded;

  /// No description provided for @settingsOtpDeleted.
  ///
  /// In zh, this message translates to:
  /// **'最近删除'**
  String get settingsOtpDeleted;

  /// No description provided for @settingsOtpRetention.
  ///
  /// In zh, this message translates to:
  /// **'保留'**
  String get settingsOtpRetention;

  /// No description provided for @settingsOtpRetentionDays.
  ///
  /// In zh, this message translates to:
  /// **'{days} 天'**
  String settingsOtpRetentionDays(int days);

  /// No description provided for @settingsOtpRetentionLocked.
  ///
  /// In zh, this message translates to:
  /// **'解锁后显示'**
  String get settingsOtpRetentionLocked;

  /// No description provided for @settingsOtpRetentionFooter.
  ///
  /// In zh, this message translates to:
  /// **'删除的账号和分组在「最近删除」里保留这么多天，之后彻底删除。'**
  String get settingsOtpRetentionFooter;

  /// No description provided for @otpRetentionTitle.
  ///
  /// In zh, this message translates to:
  /// **'最近删除保留几天'**
  String get otpRetentionTitle;

  /// No description provided for @otpRetentionHint.
  ///
  /// In zh, this message translates to:
  /// **'30 到 3650 天（10 年）'**
  String get otpRetentionHint;

  /// No description provided for @otpRetentionPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'天数'**
  String get otpRetentionPlaceholder;

  /// No description provided for @otpRetentionInvalid.
  ///
  /// In zh, this message translates to:
  /// **'请填 30 到 3650 之间的整数'**
  String get otpRetentionInvalid;

  /// No description provided for @otpRetentionShortenTitle.
  ///
  /// In zh, this message translates to:
  /// **'改成只保留 {days} 天？'**
  String otpRetentionShortenTitle(int days);

  /// No description provided for @otpRetentionShortenMessage.
  ///
  /// In zh, this message translates to:
  /// **'以后删除的账号和分组只保留 {days} 天，到期彻底删除，无法恢复。'**
  String otpRetentionShortenMessage(int days);

  /// No description provided for @otpRetentionShortenPurge.
  ///
  /// In zh, this message translates to:
  /// **'「最近删除」里超过 {days} 天的 {count} 条会马上彻底删除，无法恢复。'**
  String otpRetentionShortenPurge(int days, int count);

  /// No description provided for @otpRetentionShortenConfirm.
  ///
  /// In zh, this message translates to:
  /// **'确认改短'**
  String get otpRetentionShortenConfirm;

  /// No description provided for @otpRetentionAuthTitle.
  ///
  /// In zh, this message translates to:
  /// **'改短保留天数'**
  String get otpRetentionAuthTitle;

  /// No description provided for @otpRetentionSaved.
  ///
  /// In zh, this message translates to:
  /// **'「最近删除」改成保留 {days} 天'**
  String otpRetentionSaved(int days);

  /// No description provided for @otpVerifyFailed.
  ///
  /// In zh, this message translates to:
  /// **'没有通过验证，什么都没改'**
  String get otpVerifyFailed;

  /// No description provided for @otpVerifyNoCredential.
  ///
  /// In zh, this message translates to:
  /// **'这台手机没有设锁屏，验证不了，什么都没改'**
  String get otpVerifyNoCredential;

  /// No description provided for @otpVerifyLockedOut.
  ///
  /// In zh, this message translates to:
  /// **'验证错的次数太多，稍后再试'**
  String get otpVerifyLockedOut;

  /// No description provided for @otpVerifyFailedView.
  ///
  /// In zh, this message translates to:
  /// **'没有通过验证'**
  String get otpVerifyFailedView;

  /// No description provided for @otpVerifyNoCredentialView.
  ///
  /// In zh, this message translates to:
  /// **'这台手机没有设锁屏，验证不了'**
  String get otpVerifyNoCredentialView;

  /// No description provided for @otpDaysUnit.
  ///
  /// In zh, this message translates to:
  /// **'天'**
  String get otpDaysUnit;

  /// No description provided for @otpAccounts.
  ///
  /// In zh, this message translates to:
  /// **'账号'**
  String get otpAccounts;

  /// No description provided for @otpRecentlyDeletedCount.
  ///
  /// In zh, this message translates to:
  /// **'最近删除（{count}）'**
  String otpRecentlyDeletedCount(int count);

  /// No description provided for @settingsOtpRetentionUnlock.
  ///
  /// In zh, this message translates to:
  /// **'先在「验证码」里解锁，再改这一项'**
  String get settingsOtpRetentionUnlock;

  /// No description provided for @otpPurgeAuthTitle.
  ///
  /// In zh, this message translates to:
  /// **'彻底删除'**
  String get otpPurgeAuthTitle;

  /// No description provided for @otpRetentionAuthReason.
  ///
  /// In zh, this message translates to:
  /// **'改短后，「最近删除」里超过天数的会彻底删除，无法恢复。'**
  String get otpRetentionAuthReason;

  /// No description provided for @otpPurgeAuthReason.
  ///
  /// In zh, this message translates to:
  /// **'彻底删除后无法恢复，所有手机上都会删除。'**
  String get otpPurgeAuthReason;

  /// No description provided for @otpSkewFast.
  ///
  /// In zh, this message translates to:
  /// **'本机时间比服务器快 {amount}，验证码已按服务器时间计算。请检查手机的时间设置。'**
  String otpSkewFast(String amount);

  /// No description provided for @otpSkewSlow.
  ///
  /// In zh, this message translates to:
  /// **'本机时间比服务器慢 {amount}，验证码已按服务器时间计算。请检查手机的时间设置。'**
  String otpSkewSlow(String amount);

  /// No description provided for @otpSkewSeconds.
  ///
  /// In zh, this message translates to:
  /// **'{count} 秒'**
  String otpSkewSeconds(int count);

  /// No description provided for @otpSkewMinutes.
  ///
  /// In zh, this message translates to:
  /// **'{count} 分钟'**
  String otpSkewMinutes(int count);

  /// No description provided for @otpSkewHours.
  ///
  /// In zh, this message translates to:
  /// **'{count} 小时'**
  String otpSkewHours(int count);

  /// No description provided for @otpSkewDays.
  ///
  /// In zh, this message translates to:
  /// **'{count} 天'**
  String otpSkewDays(int count);

  /// No description provided for @otpTimeSyncing.
  ///
  /// In zh, this message translates to:
  /// **'正在和服务器对时，稍等一下'**
  String get otpTimeSyncing;

  /// No description provided for @otpTimeSyncingShort.
  ///
  /// In zh, this message translates to:
  /// **'对时中'**
  String get otpTimeSyncingShort;

  /// No description provided for @otpTimePhone.
  ///
  /// In zh, this message translates to:
  /// **'没能和服务器对时，验证码先按这台手机的时间算，手机的时间不准时会对不上。'**
  String get otpTimePhone;

  /// No description provided for @otpFieldIcon.
  ///
  /// In zh, this message translates to:
  /// **'图标'**
  String get otpFieldIcon;

  /// No description provided for @otpIconAuto.
  ///
  /// In zh, this message translates to:
  /// **'自动'**
  String get otpIconAuto;

  /// No description provided for @otpIconLetter.
  ///
  /// In zh, this message translates to:
  /// **'首字母'**
  String get otpIconLetter;

  /// No description provided for @otpIconSearch.
  ///
  /// In zh, this message translates to:
  /// **'搜索图标'**
  String get otpIconSearch;

  /// No description provided for @otpIconSuggested.
  ///
  /// In zh, this message translates to:
  /// **'按发行方找到的'**
  String get otpIconSuggested;

  /// No description provided for @otpIconCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 个'**
  String otpIconCount(int count);

  /// No description provided for @otpIconNoPacks.
  ///
  /// In zh, this message translates to:
  /// **'还没有图标包，可以在「设置 · 验证码器 · 图标」里下载或导入。'**
  String get otpIconNoPacks;

  /// No description provided for @otpIconNotFound.
  ///
  /// In zh, this message translates to:
  /// **'没有找到'**
  String get otpIconNotFound;

  /// No description provided for @settingsOtpIcons.
  ///
  /// In zh, this message translates to:
  /// **'图标'**
  String get settingsOtpIcons;

  /// No description provided for @settingsOtpIconsPacks.
  ///
  /// In zh, this message translates to:
  /// **'{count} 个图标包'**
  String settingsOtpIconsPacks(int count);

  /// No description provided for @settingsOtpIconsNone.
  ///
  /// In zh, this message translates to:
  /// **'还没下载'**
  String get settingsOtpIconsNone;

  /// No description provided for @settingsOtpIconsOff.
  ///
  /// In zh, this message translates to:
  /// **'不下载'**
  String get settingsOtpIconsOff;

  /// No description provided for @settingsOtpIconsDownloadHeader.
  ///
  /// In zh, this message translates to:
  /// **'下载'**
  String get settingsOtpIconsDownloadHeader;

  /// No description provided for @settingsOtpIconsDownload.
  ///
  /// In zh, this message translates to:
  /// **'下载图标包'**
  String get settingsOtpIconsDownload;

  /// No description provided for @settingsOtpIconsDownloadFooter.
  ///
  /// In zh, this message translates to:
  /// **'只对本机生效。在 Wi-Fi 下从你的实例下载整个图标包，不会透露你用了哪些网站。'**
  String get settingsOtpIconsDownloadFooter;

  /// No description provided for @settingsOtpIconsPackInfo.
  ///
  /// In zh, this message translates to:
  /// **'版本 {version} · {count} 个图标'**
  String settingsOtpIconsPackInfo(String version, int count);

  /// No description provided for @settingsOtpIconsChecking.
  ///
  /// In zh, this message translates to:
  /// **'正在检查新版本…'**
  String get settingsOtpIconsChecking;

  /// No description provided for @settingsOtpIconsDownloading.
  ///
  /// In zh, this message translates to:
  /// **'正在下载，约 {size}…'**
  String settingsOtpIconsDownloading(String size);

  /// No description provided for @settingsOtpIconsWaitingWifi.
  ///
  /// In zh, this message translates to:
  /// **'连上 Wi-Fi 后下载，约 {size}；也可以现在用流量下载。'**
  String settingsOtpIconsWaitingWifi(String size);

  /// No description provided for @settingsOtpIconsFailed.
  ///
  /// In zh, this message translates to:
  /// **'下载失败，下次打开验证码器时再试。'**
  String get settingsOtpIconsFailed;

  /// No description provided for @settingsOtpIconsFailedIntegrity.
  ///
  /// In zh, this message translates to:
  /// **'下载的图标包和实例给的校验值对不上，没有使用。'**
  String get settingsOtpIconsFailedIntegrity;

  /// No description provided for @settingsOtpIconsNow.
  ///
  /// In zh, this message translates to:
  /// **'现在下载'**
  String get settingsOtpIconsNow;

  /// No description provided for @settingsOtpIconsImportHeader.
  ///
  /// In zh, this message translates to:
  /// **'导入的图标包'**
  String get settingsOtpIconsImportHeader;

  /// No description provided for @settingsOtpIconsImportFooter.
  ///
  /// In zh, this message translates to:
  /// **'只对本机生效。支持 Aegis 格式的图标包（zip），优先于下载的图标包。'**
  String get settingsOtpIconsImportFooter;

  /// No description provided for @settingsOtpIconsImport.
  ///
  /// In zh, this message translates to:
  /// **'导入图标包'**
  String get settingsOtpIconsImport;

  /// No description provided for @settingsOtpIconsImported.
  ///
  /// In zh, this message translates to:
  /// **'已导入 {name}，{count} 个图标'**
  String settingsOtpIconsImported(String name, int count);

  /// No description provided for @settingsOtpIconsImportFailed.
  ///
  /// In zh, this message translates to:
  /// **'{name} 不是 Aegis 格式的图标包'**
  String settingsOtpIconsImportFailed(String name);

  /// No description provided for @settingsOtpIconsRemoveTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除 {name}？'**
  String settingsOtpIconsRemoveTitle(String name);

  /// No description provided for @settingsOtpIconsRemoveMessage.
  ///
  /// In zh, this message translates to:
  /// **'用了这个包里图标的账号会改用别的图标包或首字母。以后可以再导入。'**
  String get settingsOtpIconsRemoveMessage;

  /// No description provided for @settingsOtpIconsRemove.
  ///
  /// In zh, this message translates to:
  /// **'删除'**
  String get settingsOtpIconsRemove;

  /// No description provided for @otpNoDeviceTransfer.
  ///
  /// In zh, this message translates to:
  /// **'用旧手机扫码'**
  String get otpNoDeviceTransfer;

  /// No description provided for @otpNoDeviceRecover.
  ///
  /// In zh, this message translates to:
  /// **'输入恢复密钥'**
  String get otpNoDeviceRecover;

  /// No description provided for @otpPromptSaveTitle.
  ///
  /// In zh, this message translates to:
  /// **'在这台手机上保存验证码器'**
  String get otpPromptSaveTitle;

  /// No description provided for @otpRecoverTitle.
  ///
  /// In zh, this message translates to:
  /// **'输入恢复密钥'**
  String get otpRecoverTitle;

  /// No description provided for @otpRecoverIntro.
  ///
  /// In zh, this message translates to:
  /// **'输入验证码器的恢复密钥（11 组，每组 5 个字符），不是私密笔记本的。'**
  String get otpRecoverIntro;

  /// No description provided for @otpRecoverTyped.
  ///
  /// In zh, this message translates to:
  /// **'已输入 {count}/55'**
  String otpRecoverTyped(int count);

  /// No description provided for @otpRecoverSubmit.
  ///
  /// In zh, this message translates to:
  /// **'找回'**
  String get otpRecoverSubmit;

  /// No description provided for @otpRecoverSubmitting.
  ///
  /// In zh, this message translates to:
  /// **'正在找回…'**
  String get otpRecoverSubmitting;

  /// No description provided for @otpRecoverClear.
  ///
  /// In zh, this message translates to:
  /// **'清空'**
  String get otpRecoverClear;

  /// No description provided for @otpRecoverMalformed.
  ///
  /// In zh, this message translates to:
  /// **'恢复密钥不对，检查有没有输错。'**
  String get otpRecoverMalformed;

  /// No description provided for @otpRecoverVaultKey.
  ///
  /// In zh, this message translates to:
  /// **'这是私密笔记本的恢复密钥，要输入验证码器的。'**
  String get otpRecoverVaultKey;

  /// No description provided for @otpRecoverWrong.
  ///
  /// In zh, this message translates to:
  /// **'恢复密钥不对。'**
  String get otpRecoverWrong;

  /// No description provided for @otpRecoverMismatch.
  ///
  /// In zh, this message translates to:
  /// **'实例上的数据和这个恢复密钥对不上，没有找回。'**
  String get otpRecoverMismatch;

  /// No description provided for @otpSetUpDone.
  ///
  /// In zh, this message translates to:
  /// **'验证码器已在这台手机上设置好'**
  String get otpSetUpDone;

  /// No description provided for @otpSaveRetry.
  ///
  /// In zh, this message translates to:
  /// **'还没在这台手机上保存。用指纹、人脸或锁屏密码确认。'**
  String get otpSaveRetry;

  /// No description provided for @otpSaveHere.
  ///
  /// In zh, this message translates to:
  /// **'保存到这台手机'**
  String get otpSaveHere;

  /// No description provided for @otpReceiveTitle.
  ///
  /// In zh, this message translates to:
  /// **'用旧手机扫码'**
  String get otpReceiveTitle;

  /// No description provided for @otpReceiveSteps.
  ///
  /// In zh, this message translates to:
  /// **'在旧手机上打开验证码器，点左上角「⋯」→「授权新手机」，扫这个码。'**
  String get otpReceiveSteps;

  /// No description provided for @otpReceiveExpires.
  ///
  /// In zh, this message translates to:
  /// **'{time} 后过期'**
  String otpReceiveExpires(String time);

  /// No description provided for @otpReceiveExpired.
  ///
  /// In zh, this message translates to:
  /// **'二维码过期了。'**
  String get otpReceiveExpired;

  /// No description provided for @otpReceiveRetry.
  ///
  /// In zh, this message translates to:
  /// **'重新生成'**
  String get otpReceiveRetry;

  /// No description provided for @otpReceiveReceived.
  ///
  /// In zh, this message translates to:
  /// **'收到了，正在保存…'**
  String get otpReceiveReceived;

  /// No description provided for @otpReceiveMismatch.
  ///
  /// In zh, this message translates to:
  /// **'收到的内容和实例上的验证码器对不上，没有保存。'**
  String get otpReceiveMismatch;

  /// No description provided for @otpQrLabel.
  ///
  /// In zh, this message translates to:
  /// **'二维码'**
  String get otpQrLabel;

  /// No description provided for @otpAuthorizeDevice.
  ///
  /// In zh, this message translates to:
  /// **'授权新手机'**
  String get otpAuthorizeDevice;

  /// No description provided for @otpSendTitle.
  ///
  /// In zh, this message translates to:
  /// **'授权新手机'**
  String get otpSendTitle;

  /// No description provided for @otpSendIntro.
  ///
  /// In zh, this message translates to:
  /// **'确认是你自己的手机再授权。授权后它能打开全部验证码。'**
  String get otpSendIntro;

  /// No description provided for @otpSendDevice.
  ///
  /// In zh, this message translates to:
  /// **'设备'**
  String get otpSendDevice;

  /// No description provided for @otpSendSignedIn.
  ///
  /// In zh, this message translates to:
  /// **'登录时间'**
  String get otpSendSignedIn;

  /// No description provided for @otpSendUnknown.
  ///
  /// In zh, this message translates to:
  /// **'未知'**
  String get otpSendUnknown;

  /// No description provided for @otpSendConfirm.
  ///
  /// In zh, this message translates to:
  /// **'授权'**
  String get otpSendConfirm;

  /// No description provided for @otpSendSending.
  ///
  /// In zh, this message translates to:
  /// **'正在授权…'**
  String get otpSendSending;

  /// No description provided for @otpSendDone.
  ///
  /// In zh, this message translates to:
  /// **'已授权，新手机上马上就能用'**
  String get otpSendDone;

  /// No description provided for @otpSendBadCode.
  ///
  /// In zh, this message translates to:
  /// **'这不是换手机的二维码。'**
  String get otpSendBadCode;

  /// No description provided for @otpSendOtherInstance.
  ///
  /// In zh, this message translates to:
  /// **'新手机登录的不是这个实例。'**
  String get otpSendOtherInstance;

  /// No description provided for @otpSendExpired.
  ///
  /// In zh, this message translates to:
  /// **'二维码过期了，在新手机上重新生成。'**
  String get otpSendExpired;

  /// No description provided for @otpSendOwnSession.
  ///
  /// In zh, this message translates to:
  /// **'这个码是用这台手机自己的登录发起的，不是新手机的，不能授权。'**
  String get otpSendOwnSession;

  /// No description provided for @otpSendScanAgain.
  ///
  /// In zh, this message translates to:
  /// **'重新扫码'**
  String get otpSendScanAgain;

  /// No description provided for @otpSendAuthReason.
  ///
  /// In zh, this message translates to:
  /// **'授权后那台手机能打开全部验证码。只授权你手上的新手机。'**
  String get otpSendAuthReason;

  /// No description provided for @otpTransferCameraOnly.
  ///
  /// In zh, this message translates to:
  /// **'换手机的码要用相机扫。'**
  String get otpTransferCameraOnly;

  /// No description provided for @otpScanTransferTitle.
  ///
  /// In zh, this message translates to:
  /// **'扫新手机上的码'**
  String get otpScanTransferTitle;

  /// No description provided for @otpScanImportTitle.
  ///
  /// In zh, this message translates to:
  /// **'扫 Google Authenticator 的导出码'**
  String get otpScanImportTitle;

  /// No description provided for @otpAddImport.
  ///
  /// In zh, this message translates to:
  /// **'从文件导入'**
  String get otpAddImport;

  /// No description provided for @otpImportTitle.
  ///
  /// In zh, this message translates to:
  /// **'导入'**
  String get otpImportTitle;

  /// No description provided for @otpImportIntro.
  ///
  /// In zh, this message translates to:
  /// **'支持 Aegis、2FAS、Ente Auth 的导出文件、本 App 的加密备份，以及每行一个 otpauth:// 链接的文本。'**
  String get otpImportIntro;

  /// No description provided for @otpImportPickFile.
  ///
  /// In zh, this message translates to:
  /// **'选择文件'**
  String get otpImportPickFile;

  /// No description provided for @otpImportScan.
  ///
  /// In zh, this message translates to:
  /// **'扫描 Google Authenticator 导出码'**
  String get otpImportScan;

  /// No description provided for @otpImportPasswordTitle.
  ///
  /// In zh, this message translates to:
  /// **'输入文件的密码'**
  String get otpImportPasswordTitle;

  /// No description provided for @otpImportPasswordIntro.
  ///
  /// In zh, this message translates to:
  /// **'这个文件是加密的，输入导出时设的密码。'**
  String get otpImportPasswordIntro;

  /// No description provided for @otpImportPassword.
  ///
  /// In zh, this message translates to:
  /// **'密码'**
  String get otpImportPassword;

  /// No description provided for @otpImportOpen.
  ///
  /// In zh, this message translates to:
  /// **'打开'**
  String get otpImportOpen;

  /// No description provided for @otpImportWrongPassword.
  ///
  /// In zh, this message translates to:
  /// **'密码不对。'**
  String get otpImportWrongPassword;

  /// No description provided for @otpImportRecoveryTitle.
  ///
  /// In zh, this message translates to:
  /// **'输入备份的恢复密钥'**
  String get otpImportRecoveryTitle;

  /// No description provided for @otpImportRecoveryIntro.
  ///
  /// In zh, this message translates to:
  /// **'这是 SecureNote 验证码器的加密备份，输入导出时的恢复密钥。'**
  String get otpImportRecoveryIntro;

  /// No description provided for @otpImportSkipFile.
  ///
  /// In zh, this message translates to:
  /// **'不导入这个文件'**
  String get otpImportSkipFile;

  /// No description provided for @otpImportFrom.
  ///
  /// In zh, this message translates to:
  /// **'来自 {source}'**
  String otpImportFrom(String source);

  /// No description provided for @otpImportFromLinks.
  ///
  /// In zh, this message translates to:
  /// **'来自链接列表'**
  String get otpImportFromLinks;

  /// No description provided for @otpImportFromBackup.
  ///
  /// In zh, this message translates to:
  /// **'来自 SecureNote 备份'**
  String get otpImportFromBackup;

  /// No description provided for @otpImportAccounts.
  ///
  /// In zh, this message translates to:
  /// **'将导入 {count} 个账号'**
  String otpImportAccounts(int count);

  /// No description provided for @otpImportGroups.
  ///
  /// In zh, this message translates to:
  /// **'{count} 个分组'**
  String otpImportGroups(int count);

  /// No description provided for @otpImportSkipped.
  ///
  /// In zh, this message translates to:
  /// **'跳过 {count} 个'**
  String otpImportSkipped(int count);

  /// No description provided for @otpImportSkippedUnlisted.
  ///
  /// In zh, this message translates to:
  /// **'还有 {count} 个跳过的没有列出。'**
  String otpImportSkippedUnlisted(int count);

  /// No description provided for @otpImportShortened.
  ///
  /// In zh, this message translates to:
  /// **'{count} 个账号的名字太长，截短了。'**
  String otpImportShortened(int count);

  /// No description provided for @otpImportBatches.
  ///
  /// In zh, this message translates to:
  /// **'这次导出有 {size} 张二维码，已扫 {seen} 张。'**
  String otpImportBatches(int size, int seen);

  /// No description provided for @otpImportScanNext.
  ///
  /// In zh, this message translates to:
  /// **'扫下一张'**
  String get otpImportScanNext;

  /// No description provided for @otpImportAnotherFile.
  ///
  /// In zh, this message translates to:
  /// **'再选一个文件'**
  String get otpImportAnotherFile;

  /// No description provided for @otpImportSubmit.
  ///
  /// In zh, this message translates to:
  /// **'导入'**
  String get otpImportSubmit;

  /// No description provided for @otpImportSaving.
  ///
  /// In zh, this message translates to:
  /// **'正在导入…'**
  String get otpImportSaving;

  /// No description provided for @otpImportNothing.
  ///
  /// In zh, this message translates to:
  /// **'没有可以导入的账号。'**
  String get otpImportNothing;

  /// No description provided for @otpImportDone.
  ///
  /// In zh, this message translates to:
  /// **'已导入 {count} 个账号'**
  String otpImportDone(int count);

  /// No description provided for @otpImportErrorFormat.
  ///
  /// In zh, this message translates to:
  /// **'这个文件不能导入。'**
  String get otpImportErrorFormat;

  /// No description provided for @otpImportErrorDamaged.
  ///
  /// In zh, this message translates to:
  /// **'文件损坏了。'**
  String get otpImportErrorDamaged;

  /// No description provided for @otpImportErrorTooLarge.
  ///
  /// In zh, this message translates to:
  /// **'文件太大。'**
  String get otpImportErrorTooLarge;

  /// No description provided for @otpImportErrorIo.
  ///
  /// In zh, this message translates to:
  /// **'读取文件失败。'**
  String get otpImportErrorIo;

  /// No description provided for @otpImportErrorScan.
  ///
  /// In zh, this message translates to:
  /// **'这不是 Google Authenticator 的导出码。'**
  String get otpImportErrorScan;

  /// No description provided for @otpSkippedNoName.
  ///
  /// In zh, this message translates to:
  /// **'（没有名字）'**
  String get otpSkippedNoName;

  /// No description provided for @otpSkipDuplicate.
  ///
  /// In zh, this message translates to:
  /// **'已经有了'**
  String get otpSkipDuplicate;

  /// No description provided for @otpSkipHotp.
  ///
  /// In zh, this message translates to:
  /// **'计数器型（HOTP），不支持'**
  String get otpSkipHotp;

  /// No description provided for @otpSkipType.
  ///
  /// In zh, this message translates to:
  /// **'类型不支持（如 Steam）'**
  String get otpSkipType;

  /// No description provided for @otpSkipAlgorithm.
  ///
  /// In zh, this message translates to:
  /// **'算法不支持'**
  String get otpSkipAlgorithm;

  /// No description provided for @otpSkipDigits.
  ///
  /// In zh, this message translates to:
  /// **'位数不支持'**
  String get otpSkipDigits;

  /// No description provided for @otpSkipPeriod.
  ///
  /// In zh, this message translates to:
  /// **'周期不支持'**
  String get otpSkipPeriod;

  /// No description provided for @otpSkipSeed.
  ///
  /// In zh, this message translates to:
  /// **'密钥无效'**
  String get otpSkipSeed;

  /// No description provided for @otpSkipLimit.
  ///
  /// In zh, this message translates to:
  /// **'超出条目上限'**
  String get otpSkipLimit;

  /// No description provided for @otpSkipInvalid.
  ///
  /// In zh, this message translates to:
  /// **'读不出来'**
  String get otpSkipInvalid;

  /// No description provided for @otpSkipTrashed.
  ///
  /// In zh, this message translates to:
  /// **'在原 App 的回收站里'**
  String get otpSkipTrashed;

  /// No description provided for @otpExport.
  ///
  /// In zh, this message translates to:
  /// **'导出'**
  String get otpExport;

  /// No description provided for @otpExportTitle.
  ///
  /// In zh, this message translates to:
  /// **'导出'**
  String get otpExportTitle;

  /// No description provided for @otpExportBackup.
  ///
  /// In zh, this message translates to:
  /// **'加密备份'**
  String get otpExportBackup;

  /// No description provided for @otpExportBackupNote.
  ///
  /// In zh, this message translates to:
  /// **'全部账号和分组，用恢复密钥才能打开，可以导入到 SecureNote 验证码器。'**
  String get otpExportBackupNote;

  /// No description provided for @otpExportLinks.
  ///
  /// In zh, this message translates to:
  /// **'明文链接'**
  String get otpExportLinks;

  /// No description provided for @otpExportLinksNote.
  ///
  /// In zh, this message translates to:
  /// **'每个账号一行 otpauth:// 链接，大多数验证码 App 能导入。不加密。'**
  String get otpExportLinksNote;

  /// No description provided for @otpExportQr.
  ///
  /// In zh, this message translates to:
  /// **'逐个显示二维码'**
  String get otpExportQr;

  /// No description provided for @otpExportQrNote.
  ///
  /// In zh, this message translates to:
  /// **'用别的验证码 App 逐个扫。'**
  String get otpExportQrNote;

  /// No description provided for @otpExportPlainTitle.
  ///
  /// In zh, this message translates to:
  /// **'导出明文？'**
  String get otpExportPlainTitle;

  /// No description provided for @otpExportPlainMessage.
  ///
  /// In zh, this message translates to:
  /// **'拿到这个文件的人能生成你全部账号的验证码。用完马上删掉。'**
  String get otpExportPlainMessage;

  /// No description provided for @otpExportQrTitle.
  ///
  /// In zh, this message translates to:
  /// **'显示二维码？'**
  String get otpExportQrTitle;

  /// No description provided for @otpExportQrMessage.
  ///
  /// In zh, this message translates to:
  /// **'拍到二维码的人能生成这个账号的验证码。确认周围没有人和摄像头。'**
  String get otpExportQrMessage;

  /// No description provided for @otpExportContinue.
  ///
  /// In zh, this message translates to:
  /// **'继续'**
  String get otpExportContinue;

  /// No description provided for @otpExportPlainAuthTitle.
  ///
  /// In zh, this message translates to:
  /// **'导出明文'**
  String get otpExportPlainAuthTitle;

  /// No description provided for @otpExportBackupAuthTitle.
  ///
  /// In zh, this message translates to:
  /// **'导出加密备份'**
  String get otpExportBackupAuthTitle;

  /// No description provided for @otpExportBackupAuthReason.
  ///
  /// In zh, this message translates to:
  /// **'备份里是全部账号，用恢复密钥才能打开。'**
  String get otpExportBackupAuthReason;

  /// No description provided for @otpExportQrAuthTitle.
  ///
  /// In zh, this message translates to:
  /// **'显示二维码'**
  String get otpExportQrAuthTitle;

  /// No description provided for @otpExportDone.
  ///
  /// In zh, this message translates to:
  /// **'已导出 {count} 个账号'**
  String otpExportDone(int count);

  /// No description provided for @otpExportFailed.
  ///
  /// In zh, this message translates to:
  /// **'导出失败。'**
  String get otpExportFailed;

  /// No description provided for @otpExportEmpty.
  ///
  /// In zh, this message translates to:
  /// **'没有账号可以导出。'**
  String get otpExportEmpty;

  /// No description provided for @otpExportSlotUnverified.
  ///
  /// In zh, this message translates to:
  /// **'没能核对实例上的恢复信息，加密备份没有导出。'**
  String get otpExportSlotUnverified;

  /// No description provided for @otpQrTitle.
  ///
  /// In zh, this message translates to:
  /// **'二维码'**
  String get otpQrTitle;

  /// No description provided for @otpQrCounter.
  ///
  /// In zh, this message translates to:
  /// **'{index}/{count}'**
  String otpQrCounter(int index, int count);

  /// No description provided for @otpQrPrevious.
  ///
  /// In zh, this message translates to:
  /// **'上一个'**
  String get otpQrPrevious;

  /// No description provided for @otpQrNext.
  ///
  /// In zh, this message translates to:
  /// **'下一个'**
  String get otpQrNext;

  /// No description provided for @otpItemShowQr.
  ///
  /// In zh, this message translates to:
  /// **'显示二维码'**
  String get otpItemShowQr;

  /// No description provided for @otpRekey.
  ///
  /// In zh, this message translates to:
  /// **'换恢复密钥'**
  String get otpRekey;

  /// No description provided for @otpRekeyTitle.
  ///
  /// In zh, this message translates to:
  /// **'换恢复密钥'**
  String get otpRekeyTitle;

  /// No description provided for @otpRekeyIntro.
  ///
  /// In zh, this message translates to:
  /// **'旧的恢复密钥随即作废，其他手机要用新的恢复密钥或本机扫码重新设置。之前导出的加密备份仍要用旧的打开。'**
  String get otpRekeyIntro;

  /// No description provided for @otpRekeyDeleteBackups.
  ///
  /// In zh, this message translates to:
  /// **'同时删除实例备份'**
  String get otpRekeyDeleteBackups;

  /// No description provided for @otpRekeyDeleteBackupsNote.
  ///
  /// In zh, this message translates to:
  /// **'实例备份里有旧的恢复密钥能打开的副本。笔记的备份也会一起删掉。'**
  String get otpRekeyDeleteBackupsNote;

  /// No description provided for @otpRekeyMarkRebind.
  ///
  /// In zh, this message translates to:
  /// **'全部账号标成建议重新绑定'**
  String get otpRekeyMarkRebind;

  /// No description provided for @otpRekeyMarkRebindNote.
  ///
  /// In zh, this message translates to:
  /// **'列表上会标出每个账号，到网站换好一个去掉一个。'**
  String get otpRekeyMarkRebindNote;

  /// No description provided for @otpRekeyStart.
  ///
  /// In zh, this message translates to:
  /// **'继续'**
  String get otpRekeyStart;

  /// No description provided for @otpRekeyPreparing.
  ///
  /// In zh, this message translates to:
  /// **'正在准备…'**
  String get otpRekeyPreparing;

  /// No description provided for @otpRekeyKeyTitle.
  ///
  /// In zh, this message translates to:
  /// **'保存新的恢复密钥'**
  String get otpRekeyKeyTitle;

  /// No description provided for @otpRekeyKeyIntro.
  ///
  /// In zh, this message translates to:
  /// **'换好后旧的恢复密钥作废。把新的存成文件或者抄下来，放在这台手机以外的地方。'**
  String get otpRekeyKeyIntro;

  /// No description provided for @otpRekeyFinishIntro.
  ///
  /// In zh, this message translates to:
  /// **'用指纹、人脸或锁屏密码确认，换上新的钥匙。'**
  String get otpRekeyFinishIntro;

  /// No description provided for @otpRekeyCommit.
  ///
  /// In zh, this message translates to:
  /// **'更换'**
  String get otpRekeyCommit;

  /// No description provided for @otpRekeyCommitting.
  ///
  /// In zh, this message translates to:
  /// **'正在更换…'**
  String get otpRekeyCommitting;

  /// No description provided for @otpRekeySealRetry.
  ///
  /// In zh, this message translates to:
  /// **'已经换好了，还要在这台手机上保存新的钥匙。不保存的话，下次要用新的恢复密钥解锁。'**
  String get otpRekeySealRetry;

  /// No description provided for @otpRekeyDoneTitle.
  ///
  /// In zh, this message translates to:
  /// **'换好了'**
  String get otpRekeyDoneTitle;

  /// No description provided for @otpRekeyDoneIntro.
  ///
  /// In zh, this message translates to:
  /// **'旧的恢复密钥已作废。其他手机要用新的恢复密钥或这台手机扫码重新设置。'**
  String get otpRekeyDoneIntro;

  /// No description provided for @otpRekeyDoneRebind.
  ///
  /// In zh, this message translates to:
  /// **'需要重新绑定的账号已在列表里标出。到网站换好后，在账号编辑页点「更换密钥」扫新的二维码。'**
  String get otpRekeyDoneRebind;

  /// No description provided for @otpRekeyBackupsDeleted.
  ///
  /// In zh, this message translates to:
  /// **'{count, plural, =0{没有实例备份。} other{删除了 {count} 份实例备份。}}'**
  String otpRekeyBackupsDeleted(int count);

  /// No description provided for @otpRekeyBackupsKept.
  ///
  /// In zh, this message translates to:
  /// **'实例备份没有删掉，可以在网页的设置里删。'**
  String get otpRekeyBackupsKept;

  /// No description provided for @otpRekeyPending.
  ///
  /// In zh, this message translates to:
  /// **'有改动还没同步，或者有在别处彻底删除的账号还没处理。处理完再换。'**
  String get otpRekeyPending;

  /// No description provided for @otpRekeyChanged.
  ///
  /// In zh, this message translates to:
  /// **'别的手机正在改动，稍后再试。'**
  String get otpRekeyChanged;

  /// No description provided for @otpRekeyKeyChanged.
  ///
  /// In zh, this message translates to:
  /// **'验证码器在别处换过密钥了。'**
  String get otpRekeyKeyChanged;

  /// No description provided for @otpRekeyTooMany.
  ///
  /// In zh, this message translates to:
  /// **'条目超过了实例的上限，没有换。'**
  String get otpRekeyTooMany;

  /// No description provided for @otpRekeyDatabaseFull.
  ///
  /// In zh, this message translates to:
  /// **'实例的数据库满了，没有换。'**
  String get otpRekeyDatabaseFull;

  /// No description provided for @otpRekeyDone.
  ///
  /// In zh, this message translates to:
  /// **'完成'**
  String get otpRekeyDone;

  /// No description provided for @otpCancelRekeyTitle.
  ///
  /// In zh, this message translates to:
  /// **'放弃更换？'**
  String get otpCancelRekeyTitle;

  /// No description provided for @otpCancelRekeyMessage.
  ///
  /// In zh, this message translates to:
  /// **'刚生成的新恢复密钥会作废，存下的那份也就没用了。'**
  String get otpCancelRekeyMessage;

  /// No description provided for @otpCancelRekeyKeep.
  ///
  /// In zh, this message translates to:
  /// **'继续更换'**
  String get otpCancelRekeyKeep;

  /// No description provided for @otpRebindBadge.
  ///
  /// In zh, this message translates to:
  /// **'建议重新绑定'**
  String get otpRebindBadge;

  /// No description provided for @otpRekeyOrder.
  ///
  /// In zh, this message translates to:
  /// **'怀疑恢复密钥泄露时：先在这里换恢复密钥，再到各网站重新绑定。'**
  String get otpRekeyOrder;

  /// No description provided for @otpRekeyDoneOrder.
  ///
  /// In zh, this message translates to:
  /// **'怀疑恢复密钥泄露的话，现在到各网站重新绑定，换上新的密钥。'**
  String get otpRekeyDoneOrder;

  /// No description provided for @otpProblemRekeyed.
  ///
  /// In zh, this message translates to:
  /// **'验证码器在别的手机上换过恢复密钥，请用新的恢复密钥或那台手机扫码重新设置。'**
  String get otpProblemRekeyed;

  /// No description provided for @otpNoticeStaleKey.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」本机的改动早于更换恢复密钥，打不开了，已采用服务端的版本。'**
  String otpNoticeStaleKey(String title);

  /// No description provided for @otpReplaceSeed.
  ///
  /// In zh, this message translates to:
  /// **'更换密钥'**
  String get otpReplaceSeed;

  /// No description provided for @otpReplaceSeedIntro.
  ///
  /// In zh, this message translates to:
  /// **'输入网站给的新密钥。名字和分组不变，「建议重新绑定」的标记会去掉。'**
  String get otpReplaceSeedIntro;

  /// No description provided for @otpReplaceSeedSubmit.
  ///
  /// In zh, this message translates to:
  /// **'更换'**
  String get otpReplaceSeedSubmit;

  /// No description provided for @otpReplaceSeedTitle.
  ///
  /// In zh, this message translates to:
  /// **'更换密钥？'**
  String get otpReplaceSeedTitle;

  /// No description provided for @otpReplaceSeedMessage.
  ///
  /// In zh, this message translates to:
  /// **'换好后旧的密钥不能再用。先确认网站上已经换成了新的。'**
  String get otpReplaceSeedMessage;

  /// No description provided for @otpReplaceSeedScanned.
  ///
  /// In zh, this message translates to:
  /// **'二维码里是：{name}'**
  String otpReplaceSeedScanned(String name);

  /// No description provided for @otpReplaceSeedDone.
  ///
  /// In zh, this message translates to:
  /// **'密钥已更换'**
  String get otpReplaceSeedDone;

  /// No description provided for @otpScanSeedTitle.
  ///
  /// In zh, this message translates to:
  /// **'扫网站给的新二维码'**
  String get otpScanSeedTitle;

  /// No description provided for @otpSeedNotLink.
  ///
  /// In zh, this message translates to:
  /// **'这不是一个账号的二维码。'**
  String get otpSeedNotLink;

  /// No description provided for @otpRebindHint.
  ///
  /// In zh, this message translates to:
  /// **'建议到网站重新绑定。换好后点下面的「更换密钥」，扫进新的二维码。'**
  String get otpRebindHint;

  /// No description provided for @settingsLicenses.
  ///
  /// In zh, this message translates to:
  /// **'开源许可'**
  String get settingsLicenses;

  /// No description provided for @licensesIntro.
  ///
  /// In zh, this message translates to:
  /// **'SecureNote 按 GNU AGPL 3.0 或更新版本发布。下面是它用到的开源软件。'**
  String get licensesIntro;

  /// No description provided for @licenseGroupFlutter.
  ///
  /// In zh, this message translates to:
  /// **'Flutter 和 Dart'**
  String get licenseGroupFlutter;

  /// No description provided for @licenseGroupAndroid.
  ///
  /// In zh, this message translates to:
  /// **'安卓库'**
  String get licenseGroupAndroid;

  /// No description provided for @licenseGroupNative.
  ///
  /// In zh, this message translates to:
  /// **'加密和原生库'**
  String get licenseGroupNative;

  /// No description provided for @licenseGroupCode.
  ///
  /// In zh, this message translates to:
  /// **'代码编辑'**
  String get licenseGroupCode;

  /// No description provided for @licenseGroupRichtext.
  ///
  /// In zh, this message translates to:
  /// **'富文本'**
  String get licenseGroupRichtext;

  /// No description provided for @licenseGroupDiagrams.
  ///
  /// In zh, this message translates to:
  /// **'图表和公式'**
  String get licenseGroupDiagrams;

  /// No description provided for @licenseGroupUi.
  ///
  /// In zh, this message translates to:
  /// **'界面和基础库'**
  String get licenseGroupUi;
}

class _AppLocalizationsDelegate extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) => <String>['en', 'zh'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'en':
      return AppLocalizationsEn();
    case 'zh':
      return AppLocalizationsZh();
  }

  throw FlutterError(
    'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
