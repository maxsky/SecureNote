// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get appTitle => 'SecureNote';

  @override
  String get ok => 'OK';

  @override
  String get cancel => 'Cancel';

  @override
  String waitMinutes(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count minutes', one: '1 minute');
    return '$_temp0';
  }

  @override
  String waitHours(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count hours', one: '1 hour');
    return '$_temp0';
  }

  @override
  String get connectTitle => 'Connect';

  @override
  String get connectIntro =>
      'Connect to your SecureNote instance and your notes sync to this device, readable and editable even offline.';

  @override
  String get connectAddressLabel => 'Instance address';

  @override
  String get connectAddressPlaceholder => 'note.example.com';

  @override
  String get connectAddressFooter => 'The same address you open in a browser.';

  @override
  String get connectAdvanced => 'Advanced';

  @override
  String get connectAccessHeader => 'Cloudflare Access service token';

  @override
  String get connectAccessClientId => 'Client ID';

  @override
  String get connectAccessClientSecret => 'Client Secret';

  @override
  String get connectAccessFooter =>
      'Only needed when the instance is behind Cloudflare Access: create a service token in Zero Trust and allow it in the application\'s policy.';

  @override
  String get connectAccessHelp => 'How to get one';

  @override
  String get connectAccessIncomplete => 'Enter both the Client ID and the Client Secret.';

  @override
  String get connectNext => 'Next';

  @override
  String get connectChecking => 'Connecting…';

  @override
  String get probeInvalidAddress => 'That address doesn\'t look right.';

  @override
  String get probeInsecure => 'The address must start with https.';

  @override
  String get probeUnreachable => 'Connection failed. Check the address and your network.';

  @override
  String get probeNotSecureNote => 'There\'s no SecureNote instance at this address.';

  @override
  String get probeAccessRequired => 'This instance is behind Cloudflare Access. Enter a service token under Advanced.';

  @override
  String get probeAccessRejected =>
      'Cloudflare Access rejected this service token. Check the token and the application\'s policy.';

  @override
  String get probeUnclaimed => 'This instance hasn\'t been claimed yet. Open it in a browser and claim it first.';

  @override
  String get probeUnavailable => 'The instance is having trouble right now. Try again later.';

  @override
  String get probeAppTooOld => 'This instance needs a newer version of the app. Update the app first.';

  @override
  String get probeServerTooOld =>
      'This instance is too old for this app. Update the instance to the latest version first.';

  @override
  String get probeAlreadyAdded => 'This instance has already been added.';

  @override
  String get probeInstanceChanged =>
      'This address now points to a different instance. Remove it first, then add it again.';

  @override
  String get loginTitle => 'Sign in';

  @override
  String get loginPasswordLabel => 'Master password';

  @override
  String get loginPasswordPlaceholder => 'Enter your master password';

  @override
  String get loginFooter =>
      'Your master password is only used on this phone to derive the sign-in credential. It is never sent to the server.';

  @override
  String get loginPasswordRequired => 'Enter your master password.';

  @override
  String get loginSubmit => 'Sign in';

  @override
  String get loginSigningIn => 'Signing in…';

  @override
  String get loginWrongPassword => 'Incorrect master password.';

  @override
  String get loginTurnstileRequired => 'The instance has just turned on the human check. Sign in again.';

  @override
  String get loginTurnstileFailed => 'The human check didn\'t pass. Sign in again.';

  @override
  String get loginTurnstileUnavailable => 'The human check is unavailable right now. Try again later.';

  @override
  String loginLockedOut(String wait) {
    return 'Too many failed attempts. Try again in $wait.';
  }

  @override
  String loginDisabled(String wait) {
    return 'Password sign-in is paused for today and resumes in $wait. Devices that are already signed in are not affected.';
  }

  @override
  String get loginRateLimited => 'Too many attempts. Try again in a moment.';

  @override
  String get loginBadKdf =>
      'The server sent key derivation parameters that are unsafe or unsupported, so sign-in stopped. Make sure this is your own instance.';

  @override
  String get loginFailed => 'Sign-in failed. Try again later.';

  @override
  String get turnstileTitle => 'Human check';

  @override
  String get turnstileIntro =>
      'This instance requires a human check. It usually passes by itself in a few seconds; sometimes you need to tap it.';

  @override
  String get turnstileSlow =>
      'Still waiting? Update \"Android System WebView\" and try again, or turn off the human check in the web app\'s settings.';

  @override
  String turnstileSlowOldWebView(String version) {
    return 'Still waiting? This device\'s WebView ($version) may be too old. Update \"Android System WebView\" and try again, or turn off the human check in the web app\'s settings.';
  }

  @override
  String get turnstileLoadFailed => 'The human check didn\'t load. Check your network and try again.';

  @override
  String get turnstileOldServer =>
      'This instance is too old to do the human check in the app. Upgrade the instance, or turn off the human check in the web app\'s settings.';

  @override
  String get turnstileRetry => 'Try again';

  @override
  String get instancesTitle => 'Instances';

  @override
  String get instancesAdd => 'Add instance';

  @override
  String get instancesCurrent => 'Current';

  @override
  String get instancesNeedsLogin => 'Sign-in needed';

  @override
  String get instancesRemove => 'Remove';

  @override
  String instancesRemoveTitle(String title) {
    return 'Remove \"$title\"?';
  }

  @override
  String get instancesRemoveMessage =>
      'Its data on this device will be deleted and it will be signed out. Notes on the server aren\'t affected.';

  @override
  String instancesRemovePending(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count changes haven\'t been uploaded and will be lost when you remove the instance.',
      one: '1 change hasn\'t been uploaded and will be lost when you remove the instance.',
    );
    return '$_temp0';
  }

  @override
  String get instancesRemoveOffline =>
      'Couldn\'t connect to the server, so you\'re still signed in. Remove this device under Settings · Security · Signed-in devices on the web.';

  @override
  String get instancesRemoved => 'Removed';

  @override
  String get instancesServiceToken => 'Service token';

  @override
  String get serviceTokenSet => 'Set';

  @override
  String get serviceTokenClear => 'Clear';

  @override
  String get serviceTokenClearTitle => 'Clear the service token?';

  @override
  String get serviceTokenCleared => 'Cleared';

  @override
  String get serviceTokenStillRequired => 'Cloudflare Access still requires a service token, so it can\'t be cleared.';

  @override
  String get serviceTokenFailed => 'Couldn\'t save it. Try again later.';

  @override
  String homeNeedsLogin(String until) {
    return 'Session expired. Tap to sign in. Notes on this phone are kept until $until.';
  }

  @override
  String get homeNeedsLoginCleared => 'Session expired and notes on this phone were cleared. Tap to sign in.';

  @override
  String get homeSyncOffline => 'Couldn\'t connect to the server. Changes are saved on this phone.';

  @override
  String get homeSyncFailed => 'Sync failed. It will try again later.';

  @override
  String get homeLockScreenRemoved =>
      'The phone has no screen lock, so Open only while unlocked has no effect for now. It resumes once you set a screen lock again.';

  @override
  String get homeSyncPaused => 'The server\'s request quota for today is used up. Sync resumes tomorrow.';

  @override
  String get homeSyncLocked => 'This session is locked in the web app. Unlock it there to sync.';

  @override
  String get homeInstanceChanged =>
      'This address no longer serves the same instance, so sync has stopped. Remove it from the instance list and add it again.';

  @override
  String get homeServerTooOld =>
      'This instance is too old for this app, so sync has stopped. Update the instance to the latest version first.';

  @override
  String get homeAppTooOld =>
      'This instance needs a newer version of the app, so sync has stopped. Update the app first.';

  @override
  String get tabNotes => 'Notes';

  @override
  String get tabSettings => 'Settings';

  @override
  String get libraryRecent => 'Recent';

  @override
  String get libraryFolders => 'Folders';

  @override
  String get libraryNotes => 'Notes';

  @override
  String get libraryNewNote => 'New note';

  @override
  String get libraryNewRichNote => 'New rich text note';

  @override
  String get libraryNewMarkdownNote => 'New Markdown note';

  @override
  String get libraryMore => 'More';

  @override
  String get libraryTrash => 'Trash';

  @override
  String get librarySwitchInstance => 'Switch instance';

  @override
  String get libraryEmpty => 'No notes here yet';

  @override
  String get libraryUntitled => 'Untitled';

  @override
  String get libraryEmptyExcerpt => 'No content';

  @override
  String get libraryMarkdownTag => 'Markdown';

  @override
  String get libraryRejectedTag => 'Not saved';

  @override
  String get libraryUnsentOffline => 'Offline, not uploaded';

  @override
  String get libraryUnsentPaused => 'Writes paused, not uploaded';

  @override
  String get libraryPinnedLabel => 'Pinned';

  @override
  String get folderNew => 'New folder';

  @override
  String get folderNewChild => 'New subfolder';

  @override
  String get folderRename => 'Rename';

  @override
  String get folderDelete => 'Delete';

  @override
  String get folderNamePlaceholder => 'Folder name';

  @override
  String get folderNameRequired => 'Enter a folder name';

  @override
  String get folderNameTooLong => 'Folder names can be up to 200 characters';

  @override
  String get folderDeleteTitle => 'Delete folder';

  @override
  String folderDeleteMessage(String name) {
    return '\"$name\" and everything in it will move to the trash. You can restore it until it expires.';
  }

  @override
  String get folderDeleted => 'Moved to the trash';

  @override
  String get folderMoveTo => 'Move to…';

  @override
  String get folderMoveTitle => 'Move folder to';

  @override
  String get folderMoveRoot => 'Top level';

  @override
  String get folderMoved => 'Moved';

  @override
  String get folderMoveUp => 'Move up';

  @override
  String get folderMoveDown => 'Move down';

  @override
  String get folderCycle => 'A folder can\'t be moved into itself.';

  @override
  String get folderTooDeep => 'Folders can be nested up to 16 levels.';

  @override
  String get folderMissing => 'This folder no longer exists.';

  @override
  String get folderSwitchedToManual =>
      'Folders now use the custom order. You can change this in Settings → Preferences on the web.';

  @override
  String get folderShiftOffline => 'Couldn\'t connect to the server. The order wasn\'t changed.';

  @override
  String get dialogCreate => 'Create';

  @override
  String get dialogSave => 'Save';

  @override
  String get notePin => 'Pin';

  @override
  String get noteUnpin => 'Unpin';

  @override
  String get noteMove => 'Move to…';

  @override
  String get noteDelete => 'Delete';

  @override
  String get noteDeleted => 'Moved to the trash';

  @override
  String get noteMoveTitle => 'Move note';

  @override
  String get noteMoveRoot => 'Top level (no folder)';

  @override
  String get noteMoved => 'Moved';

  @override
  String get notePageMissing => 'This note doesn\'t exist or has been deleted permanently.';

  @override
  String get notePageNoContent =>
      'The content hasn\'t been downloaded yet. It downloads automatically when you\'re online.';

  @override
  String notePageEdited(String time) {
    return 'Edited $time';
  }

  @override
  String get trashTitle => 'Trash';

  @override
  String trashHint(int days) {
    return 'Items stay in the trash for $days days, then are deleted permanently.';
  }

  @override
  String get trashEmpty => 'The trash is empty';

  @override
  String get trashFolders => 'Folders';

  @override
  String get trashNotes => 'Notes';

  @override
  String get trashRestore => 'Restore';

  @override
  String get trashPurge => 'Delete permanently';

  @override
  String get trashRestored => 'Restored';

  @override
  String get trashRestoredToRoot => 'The original folder no longer exists, so it was restored to the top level.';

  @override
  String get trashPurged => 'Deleted permanently';

  @override
  String get trashPurgeTitle => 'Delete permanently';

  @override
  String trashPurgeNote(String title) {
    return '\"$title\" will be deleted permanently. This can\'t be undone.';
  }

  @override
  String trashPurgeFolder(String name) {
    return 'The folder \"$name\" and its notes will be deleted permanently. This can\'t be undone.';
  }

  @override
  String trashDeletedAt(String time) {
    return 'Deleted $time';
  }

  @override
  String get trashEmptyAll => 'Empty';

  @override
  String get trashEmptyTitle => 'Empty trash';

  @override
  String get trashEmptyMessage =>
      'Every folder and note in the trash will be deleted permanently. This can\'t be undone.';

  @override
  String get trashEmptied => 'Trash emptied';

  @override
  String get searchTitle => 'Search';

  @override
  String get searchPlaceholder => 'Search titles and content, press Enter';

  @override
  String get searchHint => 'Enter a keyword to search titles and content';

  @override
  String get searchEmpty => 'No matching notes';

  @override
  String noticeConflictCopy(String title) {
    return '\"$title\" was also edited elsewhere. The version on this phone was saved as a conflicted copy.';
  }

  @override
  String noticeSavedAsNew(String title) {
    return '\"$title\" was deleted permanently elsewhere. The changes on this phone were saved as a new note.';
  }

  @override
  String noticeTrashedElsewhere(String title) {
    return '\"$title\" was moved to the trash elsewhere.';
  }

  @override
  String noticeRejected(String title, String reason) {
    return '\"$title\" couldn\'t be saved: $reason. The changes stay on this device and save again once you fix them.';
  }

  @override
  String get noticeRejectedTooLarge => 'it\'s too long';

  @override
  String get noticeRejectedInvalid => 'it doesn\'t meet the server\'s requirements';

  @override
  String get noticeRejectedOther => 'the server refused it';

  @override
  String get noticeOpen => 'View';

  @override
  String get noticeFix => 'Fix';

  @override
  String get noticeDiscardNew => 'Discard';

  @override
  String get noticeDiscardEdit => 'Discard changes';

  @override
  String get noticeDismiss => 'Dismiss';

  @override
  String noticeDiscardNewTitle(String title) {
    return 'Discard \"$title\"?';
  }

  @override
  String get noticeDiscardNewMessage => 'It\'s new and was never saved to the server, so it will be gone.';

  @override
  String get noticeDiscardEditTitle => 'Discard these changes?';

  @override
  String noticeDiscardEditMessage(String title) {
    return '\"$title\" goes back to the version on the server. These changes aren\'t saved.';
  }

  @override
  String get settingsInstance => 'Instance';

  @override
  String get settingsManageInstances => 'Manage instances';

  @override
  String get settingsPreferences => 'Preferences';

  @override
  String get settingsSecurity => 'Security';

  @override
  String get settingsSyncAndCache => 'Sync and cache';

  @override
  String get settingsAppearance => 'Appearance';

  @override
  String get settingsFollowAccent => 'Match phone colors';

  @override
  String get settingsFollowAccentFooter => 'Uses your wallpaper colors as the accent (Android 12 and later).';

  @override
  String get settingsAppIcon => 'App icon';

  @override
  String get settingsAppIconNib => 'Nib';

  @override
  String get settingsAppIconNoteLock => 'Sticky note';

  @override
  String get settingsAppIconFooter => 'After switching, the app reopens from the new icon.';

  @override
  String get settingsSync => 'Sync';

  @override
  String get settingsLastSynced => 'Last synced';

  @override
  String get settingsNeverSynced => 'Not yet';

  @override
  String get settingsPending => 'Changes waiting to upload';

  @override
  String get settingsSyncNow => 'Sync now';

  @override
  String get settingsPreferencesFooter =>
      'The default note type and the language are set in Settings → Preferences on the web.';

  @override
  String get settingsAbout => 'About';

  @override
  String get settingsVersion => 'Version';

  @override
  String get settingsHelp => 'Help';

  @override
  String get settingsDownloadPage => 'Download page';

  @override
  String get settingsUpdateCheck => 'Check for updates';

  @override
  String settingsUpdateEvery(int days) {
    return 'Every $days days';
  }

  @override
  String get settingsUpdateOff => 'Off';

  @override
  String get settingsUpdateNow => 'Check now';

  @override
  String get settingsUpdateChecking => 'Checking';

  @override
  String settingsUpdateDownloading(int percent) {
    return 'Downloading $percent%';
  }

  @override
  String settingsUpdateInstall(String version) {
    return 'Install $version';
  }

  @override
  String get settingsUpdateFooter => 'Your instance checks and downloads from GitHub.';

  @override
  String updateTitle(String version) {
    return 'Version $version is available';
  }

  @override
  String updateSize(String size) {
    return 'Size: $size';
  }

  @override
  String get updateConfirm => 'Update';

  @override
  String get updateStarted => 'Downloading. See the notification for progress';

  @override
  String get updateLatest => 'You\'re up to date';

  @override
  String get updateNeedsLogin => 'Log in to an instance first';

  @override
  String get updateInstanceTooOld => 'Not supported by your instance yet. Upgrade the instance first';

  @override
  String get updateInstanceUnreachable => 'Can\'t reach your instance';

  @override
  String get updateUnavailable => 'Your instance couldn\'t check for updates. Try again later';

  @override
  String updateAndroidTooOld(String version) {
    return 'Version $version doesn\'t support this Android version';
  }

  @override
  String get updateStopTitle => 'Stop downloading?';

  @override
  String get updateStopConfirm => 'Stop';

  @override
  String get updateStopKeep => 'Keep downloading';

  @override
  String get updateNoticeChannel => 'App updates';

  @override
  String updateNoticeDownloading(String version) {
    return 'Downloading SecureNote $version';
  }

  @override
  String updateNoticeReady(String version) {
    return 'SecureNote $version downloaded';
  }

  @override
  String get updateNoticeReadyText => 'Tap to install';

  @override
  String get updateNoticeFailed => 'Update not downloaded';

  @override
  String get updateNoticeFailedText => 'Tap to open the app';

  @override
  String get updateFailedNetwork => 'Download interrupted. Update again to resume';

  @override
  String get updateFailedSpace => 'Not enough storage';

  @override
  String get updateFailedSession => 'Session expired. Log in again, then update';

  @override
  String get updateFailedUntrusted => 'The package failed verification and was deleted';

  @override
  String get updateFailedInstaller => 'Can\'t open the system installer';

  @override
  String get updateFailedOther => 'Download failed. Try again later';

  @override
  String get settingsLogout => 'Sign out';

  @override
  String settingsLogoutTitle(String title) {
    return 'Sign out of \"$title\"?';
  }

  @override
  String get settingsLogoutMessage =>
      'Its data on this device will be deleted and syncs again after you sign back in. Notes on the server aren\'t affected.';

  @override
  String settingsLogoutPending(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count changes haven\'t been uploaded and will be lost when you sign out.',
      one: '1 change hasn\'t been uploaded and will be lost when you sign out.',
    );
    return '$_temp0';
  }

  @override
  String loginKeptPending(int count, String until) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count changes haven\'t been uploaded. Sign in before $until to upload them, or they\'re cleared.',
      one: '1 change hasn\'t been uploaded. Sign in before $until to upload it, or it\'s cleared.',
    );
    return '$_temp0';
  }

  @override
  String get settingsLogoutOffline =>
      'Couldn\'t connect to the server, so you\'re still signed in. Remove this device under Settings · Security · Signed-in devices on the web.';

  @override
  String get noteMoveShort => 'Move';

  @override
  String get settingsSort => 'Sort order';

  @override
  String get settingsFolderSort => 'Folder order';

  @override
  String get settingsNoteSort => 'Note order';

  @override
  String get settingsSortFooter =>
      'Move up or Move down in a folder\'s menu switches to \"Custom\". Pinned notes always come first.';

  @override
  String get settingsSortOffline => 'Couldn\'t connect to the server. Not saved.';

  @override
  String get settingsTime => 'Time';

  @override
  String get settingsTimeDisplay => 'Show times in';

  @override
  String get settingsTimeDisplayLocal => 'Local time';

  @override
  String get settingsTimeDisplayUtc => 'UTC';

  @override
  String get settingsTimeDisplayFooter => 'With UTC, full times end in \"UTC\".';

  @override
  String get settingsEditor => 'Editing';

  @override
  String get settingsEndSpace => 'Space below the last line';

  @override
  String get settingsEndSpacePercent => 'Share of visible height';

  @override
  String get settingsEndSpaceFooter => 'Lets you scroll the last line up instead of writing at the bottom edge.';

  @override
  String get settingsExternalMedia => 'External images and media';

  @override
  String get settingsExternalMediaNormal => 'Regular notes';

  @override
  String get settingsExternalMediaNormalTitle => 'External images and media in regular notes';

  @override
  String get settingsExternalMediaVaultTitle => 'External images and media in the vault';

  @override
  String get settingsExternalMediaClick => 'Load on click';

  @override
  String get settingsExternalMediaProxy => 'Load safely';

  @override
  String get settingsExternalMediaAlways => 'Always load';

  @override
  String get settingsExternalMediaNever => 'Don\'t load';

  @override
  String get settingsExternalMediaFooter =>
      'Loading an external image tells that site someone is viewing it right now, and reveals your IP.';

  @override
  String get settingsExternalMediaProxyFooter =>
      'Your instance fetches the images: the host sees its domain, not your IP. Video and audio load directly when clicked.';

  @override
  String get settingsExternalMediaVaultFooter => 'Set separately from regular notes.';

  @override
  String get settingsPreferenceOffline => 'Couldn\'t connect to the server. Not saved.';

  @override
  String get sortManual => 'Custom (move up and down)';

  @override
  String get sortNameAsc => 'Name A → Z';

  @override
  String get sortNameDesc => 'Name Z → A';

  @override
  String get sortCreatedDesc => 'Created, newest first';

  @override
  String get sortCreatedAsc => 'Created, oldest first';

  @override
  String get sortModifiedDesc => 'Modified, newest first';

  @override
  String get sortModifiedAsc => 'Modified, oldest first';

  @override
  String get sortEditedDesc => 'Edited, newest first';

  @override
  String get sortEditedAsc => 'Edited, oldest first';

  @override
  String get sortTitleAsc => 'Title A → Z';

  @override
  String get sortTitleDesc => 'Title Z → A';

  @override
  String get editorEdit => 'Edit';

  @override
  String get editorDone => 'Done';

  @override
  String get outlineTitle => 'Contents';

  @override
  String get outlineEmpty => 'No headings';

  @override
  String get outlineUntitled => '(Empty heading)';

  @override
  String get readingOpen => 'Reading view';

  @override
  String get readingClose => 'Close';

  @override
  String get editorTitlePlaceholder => 'Untitled';

  @override
  String get editorViewSource => 'Source';

  @override
  String get editorViewPreview => 'Preview';

  @override
  String get saveClean => 'Saved';

  @override
  String get saveDirty => 'Unsaved changes';

  @override
  String get saveSaving => 'Saving…';

  @override
  String get saveOffline => 'Offline, will retry';

  @override
  String get saveWriteProtected => 'Write-protected, saved locally';

  @override
  String get saveQuotaExhausted => 'Daily quota used up, saved locally';

  @override
  String get saveRejected => 'Save failed';

  @override
  String get editorReadOnlyTrashed => 'This note is in the trash. Restore it to edit.';

  @override
  String get noteUnsentOffline =>
      'Couldn\'t connect to the server. Saved on this device; it uploads once you\'re back online.';

  @override
  String get noteUnsentPaused => 'Writes are paused. Saved on this device; it uploads once writes resume.';

  @override
  String get vaultNoteOffline => 'Couldn\'t connect to the server. Private notes are read-only for now.';

  @override
  String get vaultNoteUnsent => 'Couldn\'t connect to the server. Not saved; leaving this page discards it.';

  @override
  String get vaultNoteLost => 'The new note wasn\'t saved, so its content wasn\'t kept.';

  @override
  String get vaultNewOffline => 'Couldn\'t connect to the server, so private notes can\'t be created.';

  @override
  String get vaultNewFailed => 'A private note can\'t be created right now. Try again later.';

  @override
  String get vaultChangeOffline => 'Couldn\'t connect to the server. The vault is read-only for now.';

  @override
  String get vaultChangeFailed => 'The vault can\'t be changed right now. Try again later.';

  @override
  String get editorReadOnlyNewer => 'This note was created by a newer version. Update the app before editing.';

  @override
  String get editorReadOnlyInvalid => 'This note\'s content is malformed, so it is shown read-only.';

  @override
  String get editorReadOnlyUnknownFormat =>
      'This version doesn\'t recognize this note type. Update the app and open it again.';

  @override
  String editorWebViewOutdated(String min, String current) {
    return 'Needs Android System WebView $min or later (this device has $current). Please update it. Only plain text is shown for now (the Markdown source, where some symbols have an escaping backslash).';
  }

  @override
  String get editorWebViewMissing => 'none available';

  @override
  String get notePageNotDownloaded =>
      'The content hasn\'t been downloaded to this phone yet. Open it again when you\'re online.';

  @override
  String editorExternalMedia(int count) {
    return '$count external media item(s) not loaded';
  }

  @override
  String editorExternalMediaBlocked(int count) {
    return '$count external media item(s), not loaded per your settings';
  }

  @override
  String get editorLoadExternalMedia => 'Load all';

  @override
  String get editorNoticeAttachmentsDisabled =>
      'Attachments aren\'t enabled on this instance, so images and files can\'t be inserted. You can use external image URLs starting with https://.';

  @override
  String get editorNoticeUploadUnavailable => 'Files can\'t be uploaded right now.';

  @override
  String get editorNoticeSizeWarning => 'This note is close to the size limit. Consider splitting it.';

  @override
  String get editorNoticeSizeExceeded =>
      'This note exceeds the size limit and can\'t be saved to the server. Shorten or split it.';

  @override
  String get editorNoticeExternalMediaRejected => 'External images and media must use https:// URLs.';

  @override
  String get editorTooLarge =>
      'This note exceeds the size limit and can\'t be saved to the server. Your changes are kept on this phone; shorten or split the note.';

  @override
  String get editorConflictCopied => 'This note was changed elsewhere. Your version was saved as a conflicted copy.';

  @override
  String get editorRemoteUpdated => 'This note was changed elsewhere; the latest content has been loaded.';

  @override
  String get editorGone => 'This note was deleted permanently elsewhere. Your changes were saved as a new note.';

  @override
  String noteRejectedNew(String reason) {
    return 'The new note couldn\'t be saved: $reason. It saves again once you fix it; leaving without changes discards the note.';
  }

  @override
  String noteRejectedEdit(String reason) {
    return 'Couldn\'t save: $reason. It saves again once you fix it; leaving without changes discards these changes.';
  }

  @override
  String get noteDiscardedNew => 'New note discarded';

  @override
  String get noteDiscardedEdit => 'Changes discarded; back to the server\'s version';

  @override
  String get convertToMarkdown => 'Convert to Markdown note';

  @override
  String get convertToRich => 'Convert to rich text note';

  @override
  String get convertTitle => 'Convert note type';

  @override
  String get convertToMarkdownLoss => 'Things Markdown can\'t express, such as image widths, are lost.';

  @override
  String get convertToRichLoss =>
      'Syntax the editor doesn\'t know becomes plain text, and the source formatting isn\'t kept.';

  @override
  String get convertInPlace => 'Convert';

  @override
  String get convertAsCopy => 'Convert as a copy';

  @override
  String get convertTooLarge => 'As rich text it would exceed the size limit, so it can\'t be converted.';

  @override
  String get convertFailed => 'Couldn\'t convert. Try again later.';

  @override
  String get convertConverted => 'Converted';

  @override
  String get convertCopied => 'Converted as a copy';

  @override
  String get toolbarLabel => 'Formatting toolbar';

  @override
  String get toolUndo => 'Undo';

  @override
  String get toolRedo => 'Redo';

  @override
  String get toolHeadingLevel => 'Heading level';

  @override
  String get toolParagraph => 'Text';

  @override
  String toolHeading(int level) {
    return 'Heading $level';
  }

  @override
  String get toolBold => 'Bold';

  @override
  String get toolItalic => 'Italic';

  @override
  String get toolStrike => 'Strikethrough';

  @override
  String get toolCode => 'Inline code';

  @override
  String get toolHighlight => 'Highlight';

  @override
  String get toolTextColor => 'Text color';

  @override
  String get toolClearFormat => 'Clear formatting';

  @override
  String get toolBulletList => 'Bulleted list';

  @override
  String get toolOrderedList => 'Numbered list';

  @override
  String get toolTaskList => 'Task list';

  @override
  String get toolBlockquote => 'Quote';

  @override
  String get toolCodeBlock => 'Code block';

  @override
  String get toolTable => 'Table';

  @override
  String get toolHorizontalRule => 'Divider';

  @override
  String get toolLink => 'Link';

  @override
  String get toolImage => 'Image';

  @override
  String get toolImageTitle => 'Insert external image';

  @override
  String get toolInlineMath => 'Inline math';

  @override
  String get toolBlockMath => 'Math block';

  @override
  String get toolDiagram => 'Diagram';

  @override
  String get toolCustomColor => 'Custom color';

  @override
  String get toolTextColorDefault => 'Default color';

  @override
  String get toolHighlightNone => 'Remove highlight';

  @override
  String get toolColorNames => 'red:Red,orange:Orange,yellow:Yellow,green:Green,blue:Blue,purple:Purple,gray:Gray';

  @override
  String get toolHighlightColorNames =>
      'yellow:Yellow (default),red:Red,orange:Orange,green:Green,blue:Blue,purple:Purple,gray:Gray';

  @override
  String get toolImageSheetTitle => 'Insert image';

  @override
  String get toolImagePhotos => 'Choose from photos';

  @override
  String get toolImageCamera => 'Take a photo';

  @override
  String get toolImageUrl => 'Enter an image URL';

  @override
  String get toolUpload => 'Upload images, videos or files';

  @override
  String uploadRefusedTooLarge(String name, String max) {
    return '\"$name\" exceeds the per-attachment limit ($max) and wasn\'t uploaded.';
  }

  @override
  String uploadRefusedVideo(Object name) {
    return 'Video uploads are disabled on this instance, so \"$name\" wasn\'t uploaded. You can allow them in Settings → Attachment storage on the web.';
  }

  @override
  String uploadRefusedEmpty(Object name) {
    return '\"$name\" is empty and wasn\'t uploaded.';
  }

  @override
  String get uploadRefusedDisabled => 'Attachments aren\'t enabled on this instance.';

  @override
  String uploadAddFailed(Object name) {
    return '\"$name\" wasn\'t added: the file can\'t be read.';
  }

  @override
  String get uploadPickFailed => 'The picker couldn\'t be opened.';

  @override
  String uploadingFiles(int count, int percent) {
    return 'Uploading $count file(s) ($percent%)';
  }

  @override
  String uploadingWaiting(Object count) {
    return '$count file(s) waiting; they upload once you\'re online';
  }

  @override
  String noticeUploadFailed(String name, String reason) {
    return '\"$name\" wasn\'t uploaded: $reason. It shows as \"Attachment unavailable\" in the note; you can delete it.';
  }

  @override
  String get uploadReasonTooLarge => 'it exceeds the per-attachment limit';

  @override
  String get uploadReasonStorageFull => 'attachment storage is full';

  @override
  String get uploadReasonVideo => 'video uploads are disabled on this instance';

  @override
  String get uploadReasonDisabled => 'attachments aren\'t enabled on this instance';

  @override
  String get uploadReasonGone => 'the attachment was deleted';

  @override
  String get uploadReasonMissing => 'the file on this phone is gone';

  @override
  String get uploadReasonOther => 'the server didn\'t accept it';

  @override
  String attachmentDownloading(Object name) {
    return 'Downloading \"$name\"';
  }

  @override
  String get attachmentDownloadFailed => 'Download failed. Try again later.';

  @override
  String get attachmentUnavailable => 'This attachment is unavailable.';

  @override
  String get attachmentNoApp => 'No app on this phone can open this file.';

  @override
  String get settingsAttachmentsSection => 'Attachments';

  @override
  String get settingsCacheLimit => 'Cache limit';

  @override
  String settingsCacheUsed(Object size) {
    return '$size used';
  }

  @override
  String get settingsClearCache => 'Clear cache';

  @override
  String get settingsClearCacheMessage =>
      'Delete attachments cached on this phone; they\'re downloaded again when needed. Files still uploading are kept.';

  @override
  String get settingsCacheCleared => 'Cache cleared';

  @override
  String get settingsPrefetchImages => 'Download images on Wi-Fi';

  @override
  String get settingsAttachmentsHint =>
      'When the cache is full, files viewed longest ago go first. Images downloaded in advance can be viewed offline.';

  @override
  String get shareAction => 'Share';

  @override
  String shareTitle(String title) {
    return 'Share \"$title\"';
  }

  @override
  String get shareIntro =>
      'Anyone with the link can view it without signing in, but can\'t edit; they see your later changes after reloading.';

  @override
  String get shareTtl => 'Expires after';

  @override
  String get shareTtlHour => '1 hour';

  @override
  String get shareTtlDay => '24 hours';

  @override
  String get shareTtlWeek => '7 days';

  @override
  String get shareTtlMonth => '30 days';

  @override
  String get shareTtlCustom => 'Custom';

  @override
  String get shareUnitHours => 'hours';

  @override
  String get shareUnitDays => 'days';

  @override
  String shareHours(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count hours', one: '1 hour');
    return '$_temp0';
  }

  @override
  String shareDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count days', one: '1 day');
    return '$_temp0';
  }

  @override
  String shareTtlMax(String limit) {
    return 'Up to $limit (adjustable in Settings → Sharing on the web)';
  }

  @override
  String get shareTtlValue => 'Length';

  @override
  String get sharePassword => 'Password (optional)';

  @override
  String get sharePasswordPlaceholder => 'No password';

  @override
  String get sharePasswordHint => 'At least 4 characters. Send the link and the password through different channels.';

  @override
  String get shareMaxViews => 'View limit (optional)';

  @override
  String get shareMaxViewsPlaceholder => 'Unlimited';

  @override
  String get shareMaxViewsHint =>
      'The link stops working after the content has been opened about this many times. The count is approximate and can\'t be limited to exactly one.';

  @override
  String get shareCreate => 'Create share link';

  @override
  String get shareCreatedTitle => 'Share link created';

  @override
  String get shareNew => 'Create a new link';

  @override
  String get shareJustCreated => 'New';

  @override
  String get shareExistingPrompt => 'This note already has a share link. Copy or send it, or create a new one';

  @override
  String get shareLinksLocal =>
      'Full links are stored only on this device and can\'t be seen on the web or other devices.';

  @override
  String get shareLinkElsewhere =>
      'The full link isn\'t on this device (it was created on the web or another device). Revoke it and create a new one if you need it.';

  @override
  String get shareCreatedPasswordHint =>
      'Share link created. The password isn\'t part of the link; send it separately.';

  @override
  String get shareCopy => 'Copy link';

  @override
  String get shareCopied => 'Link copied';

  @override
  String get shareSend => 'Send to…';

  @override
  String get shareExisting => 'Shares of this note';

  @override
  String get shareClose => 'Close';

  @override
  String get shareRetry => 'Retry';

  @override
  String get shareErrorTtlRequired => 'Enter an expiry.';

  @override
  String shareErrorTtlTooLong(String limit) {
    return 'The expiry can be at most $limit.';
  }

  @override
  String get shareErrorPasswordTooShort => 'The password needs at least 4 characters.';

  @override
  String shareErrorTooMany(int max) {
    return 'You\'ve reached the limit of $max active shares. Revoke ones you no longer need, or raise the limit in Settings → Sharing on the web.';
  }

  @override
  String get shareErrorDisabled =>
      'Sharing is disabled: the daily share page budget in Settings → Sharing on the web is 0.';

  @override
  String get shareErrorInTrash => 'Notes in the trash can\'t be shared.';

  @override
  String get shareErrorOffline => 'Couldn\'t connect to the server. Try again once you\'re online.';

  @override
  String get shareErrorSession => 'Sign in to this instance again to share.';

  @override
  String get shareErrorNotOnServer => 'This note hasn\'t reached the server yet. You can share it after it syncs.';

  @override
  String get shareErrorOther => 'That didn\'t work. Try again later.';

  @override
  String shareItemSummary(String time, String views) {
    return 'Expires $time  Views: $views';
  }

  @override
  String get shareItemLimitReached => ' (limit reached)';

  @override
  String get shareItemPassword => 'Password protected';

  @override
  String get shareItemNoPassword => 'No password';

  @override
  String get shareRevoke => 'Revoke';

  @override
  String get shareRevokeTitle => 'Revoke share';

  @override
  String get shareRevokeMessage =>
      'The link stops working immediately and can\'t be restored. Anyone who already has the page open won\'t see it after reloading.';

  @override
  String get shareRevoked => 'Revoked';

  @override
  String get settingsShares => 'Sharing';

  @override
  String get sharesAll => 'All shares';

  @override
  String sharesCount(int active, int max) {
    return '$active active, limit $max';
  }

  @override
  String get sharesEmpty => 'No notes shared yet';

  @override
  String sharesRowExpires(String time) {
    return 'Expires $time';
  }

  @override
  String get sharesRowPassword => 'Password: yes';

  @override
  String get sharesRowNoPassword => 'Password: no';

  @override
  String sharesRowViews(String views) {
    return 'Views $views';
  }

  @override
  String sharesRowRequests(int count) {
    return 'Requests today $count';
  }

  @override
  String get sharesApprox => 'View and request counts are approximate and may read low.';

  @override
  String sharesRevokeSelected(int count) {
    return 'Revoke $count selected';
  }

  @override
  String get sharesRevokeSelectedTitle => 'Revoke selected';

  @override
  String sharesRevokeSelectedMessage(int count) {
    return '$count share links will stop working immediately and can\'t be restored.';
  }

  @override
  String sharesRevokedCount(int count) {
    return 'Revoked $count';
  }

  @override
  String get sharesSelectAll => 'Select all';

  @override
  String get sharesDisabled =>
      'Sharing is off: the daily share page budget is 0. Raise it in Settings → Sharing on the web, and existing links work again.';

  @override
  String get sharesLimitsInWeb =>
      'Sharing limits and the circuit breaker are changed in Settings → Sharing on the web, after confirming your master password.';

  @override
  String get settingsAppLock => 'App lock';

  @override
  String get settingsAppLockAfter => 'Require after';

  @override
  String get settingsAppLockFooter =>
      'Starting the app, or coming back after being away longer than this, requires your fingerprint or screen lock.';

  @override
  String get appLockAfterImmediately => 'Immediately';

  @override
  String get settingsLocalData => 'Local data';

  @override
  String get settingsUnlockedOnly => 'Open only while unlocked';

  @override
  String get settingsUnlockedOnlyOn =>
      'While the phone is locked, local data can\'t be read; background sync and attachment uploads pause until you unlock.';

  @override
  String get settingsUnlockedOnlyOff =>
      'When off, once the phone has been unlocked after starting, someone extracting data through a system vulnerability may read the local data even while it\'s locked.';

  @override
  String get settingsUnlockedOnlyNoLock =>
      'The phone has no screen lock, so this has no effect. It takes effect once you set one.';

  @override
  String get settingsUnlockedOnlyRemoveWarning =>
      'Before removing the screen lock, tap Sync now on this page and make sure Changes waiting to upload is 0, or unsent changes will be lost.';

  @override
  String appLockAfterMinutes(int minutes) {
    return '$minutes min';
  }

  @override
  String appLockAfterSeconds(int seconds) {
    return '$seconds s';
  }

  @override
  String get appLockNoCredentials =>
      'This phone has no screen lock. Set one in the system settings first, then turn on app lock.';

  @override
  String get appLockLocked => 'Locked';

  @override
  String get appLockUnlock => 'Unlock';

  @override
  String get appLockLockedOut => 'Too many attempts. Try again in a while.';

  @override
  String get appLockFailed => 'Couldn\'t verify. Try again.';

  @override
  String get appLockTurnedOff => 'This phone no longer has a screen lock, so app lock has been turned off.';

  @override
  String get appLockPromptUnlock => 'Unlock SecureNote';

  @override
  String get appLockPromptEnable => 'Turn on app lock';

  @override
  String get appLockPromptDisable => 'Turn off app lock';

  @override
  String get appLockPromptChange => 'Change app lock';

  @override
  String get appLockPromptHint => 'Use your fingerprint or screen lock';

  @override
  String get appLockReasonUnlock => 'App lock is on. Verify to see your notes.';

  @override
  String get appLockReasonEnable => 'Verify once to make sure this phone can unlock with a fingerprint or screen lock.';

  @override
  String get appLockReasonDisable => 'After this, opening the app won\'t ask to verify.';

  @override
  String get appLockReasonChange => 'After this, you\'ll need to verify only after being away longer.';

  @override
  String get vaultName => 'Vault';

  @override
  String get vaultLoading => 'Reading the vault status…';

  @override
  String get vaultLoadFailed => 'Couldn\'t read the vault status. Opening it for the first time needs a connection.';

  @override
  String get vaultRetry => 'Retry';

  @override
  String get vaultUnlockTitle => 'Unlock vault';

  @override
  String get vaultUnlockIntro =>
      'Enter the vault password. It\'s used only on this phone and never sent to the server. Unlocking with it needs a connection.';

  @override
  String get vaultUnlockRecoveryIntro =>
      'Enter the recovery key you saved when creating the vault. Unlocking with it needs a connection.';

  @override
  String get vaultPasswordLabel => 'Vault password';

  @override
  String get vaultRecoveryPlaceholder => 'XXXXX-XXXXX-… (11 groups; spaces and case don\'t matter)';

  @override
  String get vaultUnlockSubmit => 'Unlock';

  @override
  String get vaultUseRecovery => 'Forgot the vault password? Unlock with recovery key';

  @override
  String get vaultUsePassword => 'Unlock with vault password';

  @override
  String get vaultForgotAll => 'Can\'t find the vault password or the recovery key?';

  @override
  String get vaultForgotAllTitle => 'Both the vault password and the recovery key are lost';

  @override
  String get vaultForgotAllMessage =>
      'The contents can no longer be decrypted. The only way forward is to reset the vault, which erases everything in it. Reset it under Settings · Security · Vault on the web.';

  @override
  String get vaultPasswordRequired => 'Enter the vault password';

  @override
  String get vaultRecoveryRequired => 'Enter the recovery key';

  @override
  String get vaultStageDeriving => 'Deriving keys…';

  @override
  String get vaultStageVerifying => 'Verifying…';

  @override
  String get vaultStageDecrypting => 'Decrypting…';

  @override
  String get vaultReasonManual => 'Locked.';

  @override
  String get vaultReasonBackground => 'Locked automatically after you left the app for the set time.';

  @override
  String get vaultReasonExpired => 'Locked automatically after 8 hours unlocked.';

  @override
  String get vaultReasonServer => 'The unlock has expired. Unlock again.';

  @override
  String get vaultErrorAbsent => 'The vault hasn\'t been created yet.';

  @override
  String get vaultErrorKeyslotUnreadable =>
      'The key slot from the server can\'t be opened; it may be damaged. Try another way to unlock.';

  @override
  String get vaultErrorWeakKdf =>
      'The server sent key parameters below the safe minimum. The instance\'s data may have been tampered with; don\'t enter your vault password.';

  @override
  String get vaultErrorUnsupportedKdf =>
      'This version can\'t compute the server\'s key derivation parameters. Update the app.';

  @override
  String get vaultErrorRecoveryCharacter =>
      'The recovery key has characters that aren\'t used. It contains only digits and capital letters (no I, L, O or U).';

  @override
  String get vaultErrorRecoveryLength =>
      'The recovery key has the wrong length: it should be 11 groups of 5 characters.';

  @override
  String get vaultErrorRecoveryChecksum =>
      'The recovery key failed its check. Compare it with the copy you saved for typos.';

  @override
  String get vaultErrorNeedsLogin => 'Sign in to this instance again first.';

  @override
  String get vaultErrorOffline => 'Couldn\'t connect to the server. Try again once you\'re online.';

  @override
  String get vaultErrorWrongPassword => 'Incorrect vault password.';

  @override
  String get vaultErrorWrongRecoveryKey => 'Incorrect recovery key.';

  @override
  String vaultErrorLockedOutGlobal(String wait) {
    return 'Too many failed attempts across all devices, so unlocking with the vault password or recovery key is paused. Try again in $wait.';
  }

  @override
  String vaultErrorLockedOut(String wait) {
    return 'Too many failed attempts, so unlocking is paused on this phone. Try again in $wait.';
  }

  @override
  String get vaultErrorChangedElsewhere => 'The vault was just changed elsewhere. Try again.';

  @override
  String get vaultErrorOther => 'That didn\'t work. Try again later.';

  @override
  String get vaultLock => 'Lock';

  @override
  String vaultBrokenCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count items can\'t be decrypted',
      one: '1 item can\'t be decrypted',
    );
    return '$_temp0';
  }

  @override
  String get vaultBrokenTitle => 'Items that can\'t be decrypted';

  @override
  String get vaultBrokenIntro =>
      'The ciphertext of these items can\'t be opened: it may be damaged or belong to another vault. Everything else is unaffected.';

  @override
  String get vaultBrokenFolder => 'Folder';

  @override
  String get vaultBrokenNote => 'Note';

  @override
  String get vaultBrokenFolderHint => 'Rename it to fix it; its contents aren\'t affected.';

  @override
  String get vaultBrokenNoteHint => 'The content can\'t be read anymore; it can only be deleted.';

  @override
  String vaultBrokenUpdatedAt(String time) {
    return 'Last edited $time';
  }

  @override
  String get vaultBrokenInTrash => 'In the trash';

  @override
  String get vaultBrokenPurge => 'Delete permanently';

  @override
  String get vaultBrokenPurgeMessage => 'This note will be deleted permanently. This can\'t be undone.';

  @override
  String get vaultBrokenPurged => 'Deleted permanently';

  @override
  String vaultCreateStep(int step, String name) {
    return 'Step $step of 3: $name';
  }

  @override
  String get vaultStepPassword => 'Set vault password';

  @override
  String get vaultStepRecovery => 'Save recovery key';

  @override
  String get vaultStepConfirm => 'Confirm recovery key';

  @override
  String get vaultCreateIntro1 =>
      'Vault contents are encrypted on this device before upload. The server, including the Cloudflare account, sees only ciphertext.';

  @override
  String get vaultCreateIntro2 =>
      'Opening it takes a second password, the vault password. Your master password signs you in; the vault password unlocks the vault.';

  @override
  String get vaultCreateIntro3 =>
      'The vault password is never sent to the server, so no one can recover it. The recovery key is the only way back if you forget it.';

  @override
  String get vaultNewPasswordPlaceholder => 'Vault password (at least 8 characters)';

  @override
  String get vaultPasswordConfirm => 'Enter it again';

  @override
  String get vaultNext => 'Next';

  @override
  String get vaultBack => 'Back';

  @override
  String get vaultWeakTitle => 'Weak vault password';

  @override
  String get vaultWeakMessage => 'This vault password is easy to guess. Use it anyway?';

  @override
  String get vaultWeakConfirm => 'Use anyway';

  @override
  String get vaultWeakCancel => 'Choose another';

  @override
  String get vaultPasswordTooShort => 'The vault password needs at least 8 characters';

  @override
  String get vaultPasswordMismatch => 'The vault passwords don\'t match';

  @override
  String get vaultPasswordSameAsMaster => 'Must be different from your master password';

  @override
  String vaultStrength(String level) {
    return 'Strength: $level';
  }

  @override
  String get vaultStrengthWeak => 'Weak';

  @override
  String get vaultStrengthFair => 'Fair';

  @override
  String get vaultStrengthStrong => 'Strong';

  @override
  String get vaultRecoveryIntro =>
      'This is your recovery key. It\'s shown only this once, so save it now. If you forget the vault password, only this key can open the vault.';

  @override
  String get vaultRecoveryCopy => 'Copy';

  @override
  String get vaultRecoveryCopied => 'Copied to clipboard';

  @override
  String get vaultRecoverySave => 'Save as file';

  @override
  String get vaultRecoverySaved => 'Saved';

  @override
  String get vaultRecoverySaveFailed => 'Couldn\'t save the file.';

  @override
  String get vaultRecoveryLocalOnly =>
      'Copying and saving happen on this device; the recovery key is never sent to the server.';

  @override
  String get vaultRecoverySavedCheck => 'I\'ve saved the recovery key';

  @override
  String get vaultConfirmIntro => 'To make sure it\'s copied correctly, enter these groups from the copy you saved.';

  @override
  String vaultGroupLabel(int index) {
    return 'Group $index';
  }

  @override
  String get vaultGroupPlaceholder => '5 characters';

  @override
  String get vaultGroupWrong => 'The groups marked in red don\'t match the recovery key';

  @override
  String get vaultCreateFinish => 'Create vault';

  @override
  String get vaultCreating => 'Creating…';

  @override
  String get vaultCreated => 'Vault created';

  @override
  String get vaultCreateExists => 'The vault has already been created elsewhere.';

  @override
  String get vaultSheetTitle => 'SecureNote vault recovery key';

  @override
  String get vaultSheetRecoveryKey => 'Recovery key';

  @override
  String get vaultSheetInstance => 'Instance address';

  @override
  String get vaultSheetGeneratedAt => 'Generated on';

  @override
  String get vaultSheetNote1 =>
      'If you forget the vault password, choose \"Unlock with recovery key\" on the unlock screen and enter the key above.';

  @override
  String get vaultSheetNote2 => 'Anyone who has it can decrypt everything in the vault.';

  @override
  String get vaultSheetNote3 =>
      'If both the vault password and the recovery key are lost, the vault\'s contents can\'t be recovered, and the server can\'t help.';

  @override
  String get vaultSheetNote4 => 'Generating a new recovery key in Settings makes this one invalid.';

  @override
  String get reauthTitle => 'Confirm master password';

  @override
  String get reauthMessage => 'This action needs your master password again.';

  @override
  String get reauthPlaceholder => 'Master password';

  @override
  String get reauthSubmit => 'Confirm';

  @override
  String get reauthWrong => 'Incorrect master password.';

  @override
  String get vaultSearchTitle => 'Search vault';

  @override
  String get vaultSearchPlaceholder => 'Search titles and content, press Enter';

  @override
  String get vaultTrashTitle => 'Vault trash';

  @override
  String get vaultContentUndecryptable =>
      'This note\'s content can\'t be decrypted: the ciphertext may be damaged or belong to another vault.';

  @override
  String noticeVaultReset(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count unsynced changes',
      one: '1 unsynced change',
    );
    return 'The vault was reset elsewhere, so $_temp0 on this phone were discarded.';
  }

  @override
  String noticeStoreReset(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          'The local data key stopped working (perhaps the screen lock was removed), so it was synced again. $count unsent changes were lost.',
      one: 'The local data key stopped working (perhaps the screen lock was removed), so it was synced again. 1 unsent change was lost.',
    );
    return '$_temp0';
  }

  @override
  String get noticeStoreResetNone =>
      'The local data key stopped working (perhaps the screen lock was removed), so it was synced again. No changes were lost.';

  @override
  String get noticeStoreResetUnknown =>
      'The local data key stopped working (perhaps the screen lock was removed), so it was synced again. Any unsent changes were lost.';

  @override
  String get vaultUseFingerprint => 'Unlock with fingerprint';

  @override
  String get vaultUnlockIntroDevice =>
      'Fingerprint unlock works offline; unlocking with the vault password needs a connection.';

  @override
  String get vaultFingerprintPromptTitle => 'Unlock the vault';

  @override
  String get vaultFingerprintPromptNegative => 'Use vault password';

  @override
  String get vaultFingerprintEnableTitle => 'Turn on fingerprint unlock';

  @override
  String get vaultFingerprintEnableSubtitle =>
      'Touch the sensor. You can then unlock the vault with your fingerprint, even offline.';

  @override
  String get vaultDeviceInvalidated =>
      'Fingerprint unlock no longer works. Unlock with the vault password, then turn it on again in Settings › Security › Vault.';

  @override
  String get vaultDeviceRevoked =>
      'Fingerprint unlock no longer works. Unlock with the vault password, then turn it on again in Settings › Security › Vault.';

  @override
  String get vaultDeviceLockout =>
      'Too many failed fingerprint attempts. Try again in a moment, or use the vault password.';

  @override
  String get vaultDeviceLockoutPermanent =>
      'Too many failed fingerprint attempts, so fingerprints are disabled. Unlock the phone with its screen lock and try again, or use the vault password.';

  @override
  String get vaultDeviceNoBiometrics =>
      'No fingerprints are set up on this phone. Add one in the system settings first, then turn on fingerprint unlock.';

  @override
  String get vaultDeviceUnavailable => 'Fingerprint recognition isn\'t available right now. Use the vault password.';

  @override
  String get vaultDeviceUnsupported => 'Fingerprint unlock is not available on this device.';

  @override
  String get vaultDeviceFailed => 'Fingerprint unlock didn\'t work. Use the vault password.';

  @override
  String get vaultErrorLocked => 'The vault is locked. Unlock it first.';

  @override
  String get vaultErrorRebuilt => 'The vault was reset elsewhere. Unlock it again.';

  @override
  String get vaultErrorServerLocked => 'The vault\'s unlock has expired. Unlock it again and retry.';

  @override
  String get settingsVaultUnlocked => 'Unlocked';

  @override
  String get settingsVaultLocked => 'Locked';

  @override
  String get settingsVaultLockNow => 'Lock now';

  @override
  String get settingsVaultGoUnlock => 'Unlock';

  @override
  String get settingsVaultCreate => 'Create vault';

  @override
  String get settingsVaultAbsentFooter =>
      'The vault is end-to-end encrypted: contents are encrypted on this device before upload, and the server stores only ciphertext. Opening it takes the vault password.';

  @override
  String get settingsVaultLoading => 'Reading the vault status…';

  @override
  String get settingsVaultLoadFailed => 'Couldn\'t read the vault status. Tap to retry';

  @override
  String get settingsVaultFingerprint => 'Unlock with fingerprint';

  @override
  String get settingsVaultLockAfter => 'Lock after leaving for';

  @override
  String get settingsVaultChangePassword => 'Change vault password';

  @override
  String get settingsVaultRegenerate => 'New recovery key';

  @override
  String get settingsVaultFooter =>
      'The vault locks when the screen turns off or 8 hours after unlocking, and screenshots are blocked inside it. Delete or reset it on the web.';

  @override
  String settingsVaultDates(String created, String changed) {
    return 'Created $created; vault password last changed $changed.';
  }

  @override
  String get settingsVaultNeedUnlockTitle => 'Unlock the vault first';

  @override
  String get settingsVaultNeedUnlockFingerprint =>
      'Turning on fingerprint unlock needs the vault\'s key, so unlock the vault first.';

  @override
  String get vaultFingerprintEnabled => 'Fingerprint unlock is on';

  @override
  String get vaultFingerprintDisabled => 'Fingerprint unlock is off';

  @override
  String get vaultNeedUnlock => 'Unlock the vault to change its password or generate a new recovery key.';

  @override
  String get vaultChangePasswordIntro =>
      'Only the vault password changes; the contents, the recovery key and fingerprint unlock stay the same.';

  @override
  String get vaultCurrentPassword => 'Current vault password';

  @override
  String get vaultCurrentRequired => 'Enter the current vault password';

  @override
  String get vaultCurrentWrong => 'The current vault password is incorrect.';

  @override
  String get vaultCurrentUseRecovery => 'Forgot it? Use the recovery key';

  @override
  String get vaultCurrentUsePassword => 'Use the current password';

  @override
  String get vaultResetOfferTitle => 'Set a new vault password?';

  @override
  String get vaultResetOfferMessage => 'If you forgot the old one, you can set a new one with your recovery key.';

  @override
  String get vaultResetOfferConfirm => 'Set it now';

  @override
  String get vaultResetOfferLater => 'Later';

  @override
  String get vaultChangeSubmit => 'Change vault password';

  @override
  String get vaultSaving => 'Saving…';

  @override
  String get vaultChanged => 'Vault password changed';

  @override
  String get vaultRegenerateIntro =>
      'The old recovery key stops working. Use this if you lost the recovery key or worry it leaked. Enter the current vault password first.';

  @override
  String get vaultStepVerify => 'Verify vault password';

  @override
  String get vaultStepNewRecovery => 'Save the new recovery key';

  @override
  String get vaultRegenerateShow =>
      'This is the new recovery key. It\'s shown only this once, so save it now. The old one stops working after the next step.';

  @override
  String get vaultRegenerateSaved => 'I\'ve saved the new recovery key';

  @override
  String get vaultRegenerateFinish => 'Activate the new recovery key';

  @override
  String get vaultRegenerating => 'Activating…';

  @override
  String get vaultRegenerated => 'Recovery key replaced; the old one no longer works';

  @override
  String get vaultOpenTitle => 'Open in another app?';

  @override
  String vaultOpenMessage(String name) {
    return '\"$name\" will be decrypted and handed to another app, which may keep its own copy.';
  }

  @override
  String get vaultOpenConfirm => 'Open';

  @override
  String noticeVaultUploadFailed(String reason) {
    return 'A private attachment wasn\'t uploaded: $reason. It shows as \"Attachment unavailable\" in the note; you can delete it.';
  }

  @override
  String get vaultReasonScreenOff => 'Locked automatically when the screen turned off.';

  @override
  String get a11yTitle => 'Accessibility services are on';

  @override
  String get a11yMessage => 'These services can read what\'s on the screen, including the text in your vault:';

  @override
  String get a11yMessageOtp =>
      'These services can read what\'s on the screen, including the accounts and codes in your authenticator:';

  @override
  String get a11yToolSuffix => ' (declared as an accessibility tool)';

  @override
  String get a11yContinue => 'Continue';

  @override
  String get a11yTurnOff => 'Turn off';

  @override
  String get a11yImpostorTitle => 'Suspicious accessibility service';

  @override
  String get a11yImpostorMessage =>
      'It claims to be an accessibility tool, but it wasn\'t preinstalled or installed from an app store, so it may be an impostor. It can read your vault notes. Turn it off to open the vault.';

  @override
  String get a11yImpostorMessageOtp =>
      'It claims to be an accessibility tool, but it wasn\'t preinstalled or installed from an app store, so it may be an impostor. It can read what\'s in the authenticator. Turn it off to open the authenticator.';

  @override
  String get a11yImpostorDetails => 'View this app';

  @override
  String a11yWarning(String names) {
    return 'Accessibility services are on: $names. They may be able to read what\'s in your vault.';
  }

  @override
  String a11yWarningOtp(String names) {
    return 'Accessibility services are on: $names. They may be able to read the accounts and codes in your authenticator.';
  }

  @override
  String get a11yNamesSeparator => ', ';

  @override
  String get a11yVerifyTitle => 'Verify to open the vault';

  @override
  String get a11yVerifyOtpTitle => 'Verify to open the authenticator';

  @override
  String get a11yVerifyHint => 'Touch the fingerprint sensor';

  @override
  String get a11yPasswordTitle => 'Enter vault password';

  @override
  String get a11yPasswordConfirm => 'Confirm';

  @override
  String get screenshotAskTitle => 'Screenshots are sensitive. Allow them?';

  @override
  String get screenshotAskMessage =>
      'The screenshot you just took is black. After allowing, take it again. Screen recordings will also capture the content while allowed.';

  @override
  String get screenshotAllowOnce => 'Allow once';

  @override
  String get screenshotAllowFive => 'Allow for 5 minutes';

  @override
  String get screenshotAuthTitle => 'Allow screenshots';

  @override
  String get screenshotAuthHint => 'Use your fingerprint or screen lock';

  @override
  String get screenshotAuthReason => 'Verify to allow screenshots in the vault.';

  @override
  String get screenshotAuthReasonOtp => 'Verify to allow screenshots in the authenticator.';

  @override
  String get screenshotNoCredentials => 'This phone has no screen lock, so screenshots can\'t be allowed.';

  @override
  String get screenshotAuthFailed => 'Not verified. Screenshots are still blocked.';

  @override
  String get screenshotAllowedOnce => 'Screenshots allowed (one)';

  @override
  String screenshotAllowedFor(String time) {
    return 'Screenshots allowed $time';
  }

  @override
  String get screenshotEnd => 'End';

  @override
  String get zoneMoveIn => 'Move to vault';

  @override
  String get zoneMoveOut => 'Move to normal area';

  @override
  String get zoneInNoteTitle => 'Move this note to the vault';

  @override
  String get zoneInFolderTitle => 'Move this folder to the vault';

  @override
  String get zoneOutNoteTitle => 'Move this note to the normal area';

  @override
  String get zoneOutFolderTitle => 'Move this folder to the normal area';

  @override
  String zoneInNote(String title) {
    return '\"$title\" and its attachments will be encrypted and placed at the top level of the vault. The original is deleted permanently, without going to the trash.';
  }

  @override
  String zoneInFolder(String name) {
    return 'Everything in the folder \"$name\" will be encrypted and placed at the top level of the vault. The originals are deleted permanently, without going to the trash. Large folders take a while.';
  }

  @override
  String zoneOutNote(String title) {
    return '\"$title\" and its attachments will be decrypted and saved as plaintext at the top level of the normal area. The vault copy is deleted permanently.';
  }

  @override
  String zoneOutFolder(String name) {
    return 'Everything in the folder \"$name\" will be decrypted and saved as plaintext at the top level of the normal area. The vault copies are deleted permanently.';
  }

  @override
  String get zoneInResidue =>
      'Earlier plaintext stays in backups: up to 7 days in Cloudflare\'s history, in scheduled backups until they rotate out, and in exported files for good.';

  @override
  String get zoneOutResidue =>
      'After moving, the server (including the Cloudflare account) can read this content, and later backups hold it as plaintext.';

  @override
  String get zoneInNoteShares => 'This note\'s shares will be revoked.';

  @override
  String get zoneInFolderShares => 'These notes\' shares will be revoked.';

  @override
  String get zoneTrashedGoAlong =>
      'Items in it that are already in the trash move along and stay in the trash on the other side.';

  @override
  String get zonePurgeBackups => 'Also delete all existing backups';

  @override
  String get zonePurgeBackupsHint =>
      'Every earlier scheduled backup contains these notes in plaintext. After deleting, the next scheduled backup creates a new one.';

  @override
  String get zonePreparing => 'Preparing…';

  @override
  String get zoneStageReading => 'Reading…';

  @override
  String zoneStageAttachments(int done, int total) {
    return 'Copying attachments $done / $total';
  }

  @override
  String get zoneStageCreating => 'Writing…';

  @override
  String get zoneStagePurging => 'Deleting the original…';

  @override
  String zoneFolderProgress(int done, int total) {
    return 'Moving $done / $total';
  }

  @override
  String get zoneRunningHint => 'Stay on this screen until the move finishes. The screen stays on.';

  @override
  String get zoneResultTitle => 'Move result';

  @override
  String get zoneClose => 'Got it';

  @override
  String get zoneInMovedNote => 'Moved to the vault';

  @override
  String zoneInMovedFolder(int count) {
    return 'Moved $count note(s) to the vault';
  }

  @override
  String get zoneOutMovedNote => 'Moved to the normal area';

  @override
  String zoneOutMovedFolder(int count) {
    return 'Moved $count note(s) to the normal area';
  }

  @override
  String get zoneInSourcePending =>
      'The original in the normal area couldn\'t be deleted from the server this time (the request didn\'t go through). It will be deleted at the next sync.';

  @override
  String get zoneOutSourcePending =>
      'The original in the vault couldn\'t be deleted from the server this time. It will be deleted at the next sync while the vault is unlocked.';

  @override
  String zoneLostAttachments(int count) {
    return '$count attachment(s) didn\'t come along and show as placeholders.';
  }

  @override
  String zoneFailedNotes(int count) {
    return '$count note(s) weren\'t moved. They and their original folders are still in place.';
  }

  @override
  String get zoneInBackupsPurged => 'All existing backups were deleted';

  @override
  String zoneInBackupsKept(String reason) {
    return 'Backups were not deleted: $reason You can delete them in Settings → Backups on the web.';
  }

  @override
  String get zoneBackupsKeptCancelled => 'Re-authentication was not completed.';

  @override
  String get zoneNeedUnlockTitle => 'Unlock the vault first';

  @override
  String get zoneNeedUnlock => 'Create the vault and unlock it before moving anything into it.';

  @override
  String get zoneGoUnlock => 'Go to vault';

  @override
  String get zoneGone => 'What you tried to move no longer exists.';

  @override
  String get zoneUnsynced =>
      'This note has changes that haven\'t finished syncing, so it wasn\'t moved. Try again after it syncs.';

  @override
  String zoneFailed(String reason) {
    return 'Not moved: $reason';
  }

  @override
  String get zoneReasonOffline => 'Couldn\'t connect to the server.';

  @override
  String get zoneReasonLocked => 'The vault got locked.';

  @override
  String get zoneReasonNeedsLogin => 'You need to sign in to this instance again.';

  @override
  String get zoneReasonBusy => 'A background sync is running. Try again shortly.';

  @override
  String get zoneReasonTooLarge => 'An attachment is larger than the size limit.';

  @override
  String get zoneReasonStorageFull => 'The instance\'s storage is full.';

  @override
  String get zoneReasonVideoDisabled => 'The instance doesn\'t allow video uploads.';

  @override
  String zoneReasonRefused(String code) {
    return 'The server refused it ($code).';
  }

  @override
  String get zoneReasonOther => 'Something went wrong. Try again later.';

  @override
  String get zoneResumeTitle => 'Continue the last move';

  @override
  String get zoneResumeContinue => 'Continue';

  @override
  String get zoneResumeDiscard => 'Discard';

  @override
  String get zoneDiscardHint =>
      'After discarding you won\'t be asked again. The note being moved may exist on both sides; check and delete the extra copy yourself.';

  @override
  String zoneInResumeNote(String name) {
    return 'Moving the note \"$name\" to the vault was interrupted last time.';
  }

  @override
  String get zoneInResumeNoteUnnamed => 'Moving a note to the vault was interrupted last time.';

  @override
  String zoneInResumeFolder(String name) {
    return 'Moving the folder \"$name\" to the vault was interrupted last time.';
  }

  @override
  String get zoneInResumeFolderUnnamed => 'Moving a folder to the vault was interrupted last time.';

  @override
  String zoneOutResumeNote(String name) {
    return 'Moving the note \"$name\" to the normal area was interrupted last time.';
  }

  @override
  String get zoneOutResumeNoteUnnamed => 'Moving a note to the normal area was interrupted last time.';

  @override
  String zoneOutResumeFolder(String name) {
    return 'Moving the folder \"$name\" to the normal area was interrupted last time.';
  }

  @override
  String get zoneOutResumeFolderUnnamed => 'Moving a folder to the normal area was interrupted last time.';

  @override
  String zoneResumeLeft(int count) {
    return '$count note(s) are left.';
  }

  @override
  String get zoneResumeOnlyFolder => 'Only deleting the original folder is left.';

  @override
  String get zoneResumed => 'The last move is already finished';

  @override
  String get zoneInterrupted => 'The move was interrupted. You can continue it the next time you unlock the vault.';

  @override
  String get zoneInInterrupted =>
      'The move was interrupted. The original (with its share links) is still in the normal area; finish the move the next time you unlock the vault.';

  @override
  String get zoneInDiscardHint =>
      'After discarding you won\'t be asked again. The note being moved may exist on both sides; check and delete the plaintext and share links in the normal area yourself.';

  @override
  String get zoneBackupsPending =>
      'You chose to delete all existing backups when moving in. They haven\'t been deleted yet; that happens once the move is finished.';

  @override
  String get zoneResumeBackups =>
      'Once it is finished, all existing backups are deleted (as you chose when moving in).';

  @override
  String get zoneDiscardBackups =>
      'The existing backups weren\'t deleted. You can delete them in Settings · Backups on the web.';

  @override
  String zoneInChangedElsewhere(int count) {
    return '$count note(s) were changed elsewhere during the interruption. The plaintext in the normal area wasn\'t deleted, so there are two copies. Delete it there once you\'ve checked.';
  }

  @override
  String zoneOutChangedElsewhere(int count) {
    return '$count note(s) were changed elsewhere during the interruption. The vault copies weren\'t deleted, so there are two copies.';
  }

  @override
  String get zoneFolderKept =>
      'The original folder was kept (it has notes changed elsewhere, or things added while the move was interrupted).';

  @override
  String get receiveTitle => 'Save to SecureNote';

  @override
  String get receiveTitleLabel => 'Title';

  @override
  String get receiveBodyLabel => 'Text';

  @override
  String get receiveBodyPlaceholder => 'Add a few words (optional)';

  @override
  String receiveAttachments(int count) {
    return 'Attachments ($count)';
  }

  @override
  String receiveRemove(String name) {
    return 'Remove \"$name\"';
  }

  @override
  String get receiveSkipFooter => 'Files marked in red won\'t be added to the note.';

  @override
  String get receiveTarget => 'Save to';

  @override
  String get receiveFolder => 'Location';

  @override
  String get receiveFolderRoot => 'Top level';

  @override
  String get receiveSave => 'Save';

  @override
  String receiveSaving(int done, int total) {
    return 'Saving ($done/$total)';
  }

  @override
  String get receiveSavingText => 'Saving';

  @override
  String get receiveSaved => 'Saved to SecureNote';

  @override
  String receiveSkippedTitle(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count files weren\'t added',
      one: '1 file wasn\'t added',
    );
    return '$_temp0';
  }

  @override
  String receiveSkippedLine(String name, String reason) {
    return '\"$name\": $reason';
  }

  @override
  String receiveReasonTooLarge(String max) {
    return 'larger than the per-attachment limit ($max)';
  }

  @override
  String get receiveReasonEmpty => 'it\'s empty';

  @override
  String get receiveReasonUnreadable => 'it can\'t be read (the sharing app doesn\'t allow it, or the file is gone)';

  @override
  String get receiveNoInstance => 'Connect an instance first to save shared content.';

  @override
  String get receiveVaultLocked => 'The vault is locked. Nothing was saved.';

  @override
  String get receiveMarkdownOnly =>
      'This device\'s WebView is too old, so this is saved as a Markdown note. It shows as source here, where some symbols get an extra escaping backslash; other devices show it normally.';

  @override
  String get receiveTooLong => 'The text is longer than a note can be. Nothing was saved.';

  @override
  String get receiveFailed => 'Not saved: something went wrong. Please try again.';

  @override
  String get uploadNoticeChannel => 'Attachment uploads';

  @override
  String get rootWarningTitle => 'This phone may be rooted';

  @override
  String rootWarningBody(String hits) {
    return 'Found: $hits.\n\nApps with root access can read this app\'s data and remove protections such as screenshot blocking.\n\nThis is only a warning; you can keep using the app. Custom systems can also trigger false alarms.';
  }

  @override
  String get rootWarningToolsTitle => 'Signs of root tools found';

  @override
  String rootWarningToolsBody(String hits) {
    return 'Found: $hits.\n\nTools like these usually need root to run. They can read this app\'s data, remove protections such as screenshot blocking, and hide root.\n\nThis is only a warning; you can keep using the app.';
  }

  @override
  String get rootWarningMute => 'Don\'t remind me';

  @override
  String get rootWarningOk => 'OK';

  @override
  String get rootWarningMuted => 'You won\'t be reminded again. You can turn this back on in Settings.';

  @override
  String rootHitSuExecutable(String path) {
    return 'su this app can run ($path)';
  }

  @override
  String rootHitRootManager(String name) {
    return 'root manager ($name)';
  }

  @override
  String get rootHitBootloaderUnlocked => 'unlocked bootloader';

  @override
  String get rootHitBootNotVerified => 'system failed verification';

  @override
  String rootHitSuNotExecutable(String path) {
    return 'su this app can\'t run ($path)';
  }

  @override
  String rootHitFramework(String name) {
    return 'hooking framework ($name)';
  }

  @override
  String rootHitHider(String name) {
    return 'hiding tool ($name)';
  }

  @override
  String get rootHitRevoked =>
      'an attestation certificate Google revoked for a leaked key (common with attestation-spoofing tools)';

  @override
  String get rootInjectionAdb => 'modules under /data/adb';

  @override
  String rootHitInjection(String names) {
    return 'traces of a hooking framework in this app ($names)';
  }

  @override
  String get rootHitDebuggable => 'debug build of the system';

  @override
  String get rootHitTestKeys => 'system signed with test keys';

  @override
  String get settingsRoot => 'Root detection';

  @override
  String get settingsRootWarning => 'Warn when rooted';

  @override
  String get settingsRootFooter =>
      'Checked once each time the app starts. If there are signs of root, you get a warning; you can keep using the app.';

  @override
  String get settingsRootChecking => 'Checking…';

  @override
  String get settingsRootUnavailable => 'Can\'t check on this phone.';

  @override
  String settingsRootFound(String hits) {
    return 'Found this time: $hits.';
  }

  @override
  String get settingsRootClean => 'No signs of root this time.';

  @override
  String settingsRootWeak(String hits) {
    return 'Also found: $hits. These alone don\'t trigger a warning.';
  }

  @override
  String settingsRootAttested(String lock, String boot) {
    return 'Key attestation: $lock, $boot.';
  }

  @override
  String get settingsRootLocked => 'bootloader locked';

  @override
  String get settingsRootUnlocked => 'bootloader unlocked';

  @override
  String get settingsRootBootVerified => 'system verified';

  @override
  String get settingsRootBootSelfSigned => 'system signed with its own key (third-party system)';

  @override
  String get settingsRootBootUnverified => 'system not verified';

  @override
  String get settingsRootBootFailed => 'system verification failed';

  @override
  String settingsRootUnattested(String reason) {
    return 'Key attestation can\'t be verified ($reason), so only the on-device checks count.';
  }

  @override
  String get settingsRootIssueError => 'the key couldn\'t be created';

  @override
  String get settingsRootIssueBadChain => 'the certificate chain doesn\'t verify';

  @override
  String get settingsRootIssueNotGoogle => 'the certificate chain isn\'t Google\'s, as on emulators';

  @override
  String get settingsRootIssueRevoked => 'a certificate has been revoked';

  @override
  String get settingsRootIssueUnreadable => 'the attestation can\'t be read';

  @override
  String get settingsRootIssueChallenge => 'the challenge doesn\'t match';

  @override
  String get settingsRootIssueSoftware => 'software-only attestation';

  @override
  String get settingsRootIssueNoRootOfTrust => 'no boot state in the attestation';

  @override
  String get tabOtp => 'Codes';

  @override
  String get otpName => 'Authenticator';

  @override
  String get otpLoading => 'Reading the authenticator\'s status…';

  @override
  String get otpLoadFailed => 'Could not read the authenticator\'s status. The first time needs a connection.';

  @override
  String get otpRetry => 'Retry';

  @override
  String get otpUnsupported => 'This instance\'s version does not support the authenticator yet.';

  @override
  String get otpIntroTitle => 'Two-step codes, kept on your own instance';

  @override
  String get otpIntroBody =>
      'The authenticator is only in the app and syncs between your phones. Accounts are encrypted on the phone before upload, so the instance can\'t read them.';

  @override
  String get otpIntroPoint1 =>
      'No extra password: unlock it each time with your fingerprint, face or the phone\'s screen lock.';

  @override
  String get otpIntroPoint2 =>
      'Turning it on creates a recovery key. On a new phone, or after the screen lock is removed, restore with it or an old phone.';

  @override
  String get otpIntroPoint3 => 'If every phone and the recovery key are lost, the codes cannot be recovered.';

  @override
  String get otpEnable => 'Turn on the authenticator';

  @override
  String get otpEnableTitle => 'Turn on';

  @override
  String get otpKeyTitle => 'Save the recovery key';

  @override
  String get otpKeyIntro =>
      'This is the authenticator\'s recovery key, not the vault\'s. Keep it somewhere other than this device.';

  @override
  String get otpKeyWarning =>
      'If every phone and this recovery key are lost, the codes cannot be recovered. It is shown only this once.';

  @override
  String get otpRecoveryKeyLabel => 'Recovery key, 11 groups, shown on screen';

  @override
  String get otpRecoveryCopy => 'Copy';

  @override
  String get otpRecoveryCopied => 'Copied; it will be cleared from the clipboard in 30 seconds';

  @override
  String get otpRecoverySave => 'Save as file';

  @override
  String get otpRecoverySaved => 'Saved';

  @override
  String get otpRecoverySaveFailed => 'Could not save the file';

  @override
  String get otpSheetTitle => 'SecureNote authenticator recovery key';

  @override
  String get otpSheetInstance => 'Instance';

  @override
  String get otpSheetGeneratedAt => 'Created';

  @override
  String get otpSheetWarning =>
      'Use it to restore the authenticator on a new phone or after the screen lock is removed. Anyone who has it and can sign in to your instance can read every code.';

  @override
  String get otpKeyNext => 'Saved it, next';

  @override
  String get otpConfirmTitle => 'Check the recovery key';

  @override
  String otpConfirmGroup(int index) {
    return 'Group $index';
  }

  @override
  String get otpConfirmWrong => 'That group does not match. Try again.';

  @override
  String get otpConfirmBack => 'Back to the recovery key';

  @override
  String get otpKeyBackspace => 'Backspace';

  @override
  String get otpFinishTitle => 'Last step';

  @override
  String get otpFinishIntro =>
      'Confirm with your fingerprint, face or screen lock to keep the authenticator\'s key on this phone, then register it with the instance.';

  @override
  String get otpFinish => 'Done';

  @override
  String get otpFinishing => 'Saving…';

  @override
  String get otpEnabled => 'The authenticator is on';

  @override
  String get otpPromptEnableTitle => 'Keep the authenticator on this phone';

  @override
  String get otpPromptUnlockTitle => 'Unlock the authenticator';

  @override
  String get otpCancelEnableTitle => 'Stop turning it on?';

  @override
  String get otpCancelEnableMessage =>
      'The recovery key just created will be discarded; any copy you saved becomes useless.';

  @override
  String get otpCancelEnableConfirm => 'Stop';

  @override
  String get otpCancelEnableKeep => 'Keep going';

  @override
  String get otpUnlockTitle => 'The authenticator is locked';

  @override
  String get otpUnlockIntro =>
      'Unlock with your fingerprint, face or the phone\'s screen lock. It locks as soon as you leave the app or the screen turns off.';

  @override
  String get otpUnlock => 'Unlock';

  @override
  String get otpUnlocking => 'Unlocking…';

  @override
  String get otpLockedManual => 'Locked.';

  @override
  String get otpLockedBackground => 'Locked because you left the app.';

  @override
  String get otpLockedScreenOff => 'Locked because the screen turned off.';

  @override
  String get otpLockedExpired => 'Locked after being unlocked for an hour.';

  @override
  String get otpLockedServer => 'Locked because the instance no longer holds it unlocked.';

  @override
  String get otpProblemNoLockScreen =>
      'This phone has no screen lock, so the authenticator cannot be used. Set a screen lock in the system settings first.';

  @override
  String get otpProblemInvalidated =>
      'The key saved on this device no longer works. Set it up again with the recovery key or an old phone.';

  @override
  String get otpProblemReplaced =>
      'The authenticator was turned off and on again elsewhere; this device still has the previous one.';

  @override
  String get otpProblemWard =>
      'The system does not let the app lock a small piece of memory, so the authenticator cannot be used on this phone.';

  @override
  String get otpProblemOffline => 'Couldn\'t connect to the server. Not syncing; codes use this phone\'s clock.';

  @override
  String get otpNoDeviceTitle => 'The authenticator is not set up on this phone';

  @override
  String get otpNoDeviceIntro =>
      'The authenticator was turned on on another phone. Scan with the old phone or enter the recovery key to use it.';

  @override
  String get otpReset => 'Lost the recovery key and every phone? Reset the authenticator';

  @override
  String get otpResetTitle => 'Reset the authenticator?';

  @override
  String get otpResetMessage =>
      'The authenticator and all accounts will be deleted for good. You can turn it on again afterwards.';

  @override
  String get otpResetConfirm => 'Reset';

  @override
  String get otpResetDone => 'The authenticator was reset';

  @override
  String get otpEmpty => 'No accounts yet';

  @override
  String get otpLock => 'Lock';

  @override
  String get otpMore => 'More';

  @override
  String get otpDisable => 'Turn off the authenticator';

  @override
  String get otpDisableTitle => 'Turn off the authenticator?';

  @override
  String get otpDisableMessage =>
      'The authenticator and all accounts will be deleted from every device for good. Before turning it off, disable two-step verification on each website or move it to another authenticator.';

  @override
  String get otpDisableConfirm => 'Turn off';

  @override
  String get otpDisabled => 'The authenticator is off';

  @override
  String get otpErrorLockout => 'Too many attempts. Try again later.';

  @override
  String get otpErrorLockoutPermanent => 'Too many attempts. Unlock the phone with its screen lock first.';

  @override
  String get otpErrorUnsupported => 'The authenticator is not available on this platform yet.';

  @override
  String get otpErrorOffline => 'Couldn\'t connect to the server. Try again later.';

  @override
  String get otpErrorExists => 'The instance already has an authenticator (perhaps just turned on on another phone).';

  @override
  String get otpErrorChangedElsewhere =>
      'The authenticator was just rekeyed or set up again elsewhere, so nothing was deleted.';

  @override
  String get otpErrorGeneric => 'That did not work. Try again later.';

  @override
  String otpConfirmIntro(int count) {
    return 'Using the copy you saved, type $count of its groups with the keyboard below.';
  }

  @override
  String otpConfirmProgress(int current, int total) {
    return 'Group $current of $total';
  }

  @override
  String otpConfirmTyped(int typed, int total) {
    return '$typed of $total typed';
  }

  @override
  String get otpSearch => 'Search';

  @override
  String get otpAdd => 'Add account';

  @override
  String get otpAddScan => 'Scan QR code';

  @override
  String get otpAddImage => 'From an image';

  @override
  String get otpAddPaste => 'Paste link';

  @override
  String get otpAddManual => 'Enter manually';

  @override
  String get otpPinned => 'Pinned';

  @override
  String get otpUngrouped => 'Not in a group';

  @override
  String get otpEmptyHint =>
      'Tap + at the top right to scan a QR code, read one from an image, paste a link or enter it manually.';

  @override
  String get otpSearchEmpty => 'No matches';

  @override
  String get otpCodeCopied => 'Code copied; it leaves the clipboard in 30 seconds';

  @override
  String get otpCopyHint => 'Tap to copy the code';

  @override
  String otpNextCode(String code) {
    return 'Next $code';
  }

  @override
  String otpSecondsLeft(int seconds) {
    return '$seconds seconds left';
  }

  @override
  String get otpPin => 'Pin';

  @override
  String get otpUnpin => 'Unpin';

  @override
  String get otpEdit => 'Edit';

  @override
  String get otpDelete => 'Delete';

  @override
  String otpDeletedToast(int days) {
    return 'Moved to Recently deleted; removed for good after $days days';
  }

  @override
  String otpUnreadable(int count) {
    return '$count items could not be opened (from another authenticator, or modified) and are not shown.';
  }

  @override
  String get otpNoIssuer => 'Untitled';

  @override
  String get otpNewGroup => 'New group';

  @override
  String get otpGroupName => 'Group name';

  @override
  String get otpCreate => 'Create';

  @override
  String get otpGroupCreated => 'Group created';

  @override
  String get otpPickGroup => 'Put it in which group';

  @override
  String get otpNoGroup => 'No group';

  @override
  String get otpNewGroupEllipsis => 'New group…';

  @override
  String get otpPasteEmpty => 'The clipboard has no text';

  @override
  String get otpPasteUnknown => 'The clipboard does not hold an authenticator link (otpauth://)';

  @override
  String get otpLinkUnsupported =>
      'This account uses codes that cannot be stored (such as HOTP, Steam, or more than 8 digits)';

  @override
  String get otpImageNoCode => 'No QR code found in the image';

  @override
  String get otpImageBad => 'The image cannot be opened; only PNG and JPEG work';

  @override
  String get otpAddTitle => 'Add account';

  @override
  String get otpManualTitle => 'Enter manually';

  @override
  String get otpFieldIssuer => 'Website or service';

  @override
  String get otpFieldIssuerPlaceholder => 'e.g. GitHub';

  @override
  String get otpFieldAccount => 'Account';

  @override
  String get otpFieldAccountPlaceholder => 'e.g. email or user name';

  @override
  String get otpFieldSecret => 'Secret key';

  @override
  String get otpSecretHint => 'The letters and digits a website shows when you can\'t scan; leave out the spaces.';

  @override
  String otpSecretTyped(int count) {
    return '$count characters typed';
  }

  @override
  String get otpSecretInvalid => 'That secret key is not valid: only A to Z and 2 to 7. Check for typos.';

  @override
  String get otpAdvanced => 'Advanced';

  @override
  String get otpAlgorithm => 'Algorithm';

  @override
  String get otpDigits => 'Digits';

  @override
  String get otpPeriod => 'Period';

  @override
  String otpPeriodSeconds(int seconds) {
    return '$seconds s';
  }

  @override
  String otpSettingsSummary(String algorithm, int digits, int period) {
    return '$algorithm · $digits digits · every $period s';
  }

  @override
  String get otpAddSubmit => 'Add';

  @override
  String get otpAdded => 'Added';

  @override
  String get otpDuplicateTitle => 'Already added';

  @override
  String get otpDuplicateAlert =>
      'Already added: the account below uses the same secret key, so it won\'t be added again.';

  @override
  String otpDuplicateMessage(String name) {
    return '“$name” uses the same secret key, so it won\'t be added again.';
  }

  @override
  String get otpDuplicateOpen => 'Open it';

  @override
  String get otpCloudflareWarning =>
      'Your instance runs on Cloudflare. If you lose your phone, you may not be able to sign in to Cloudflare either, so keep its backup recovery codes somewhere else.';

  @override
  String get otpFieldNote => 'Note';

  @override
  String get otpFieldGroup => 'Group';

  @override
  String get otpPinSwitch => 'Pin to top';

  @override
  String get otpSave => 'Save';

  @override
  String get otpSaved => 'Saved';

  @override
  String get otpReadOnly => 'A newer version of the app saved this item; this version can show it but not change it.';

  @override
  String get otpItemTitle => 'Account';

  @override
  String get otpDeleteTitle => 'Delete this account?';

  @override
  String otpDeleteMessage(int days) {
    return 'It goes to Recently deleted and can be restored within $days days. Before deleting, disable two-step verification on the website or move it to another authenticator.';
  }

  @override
  String get otpImageUnknown => 'The QR code in the image is not an authenticator link (otpauth://)';

  @override
  String get otpScanHint => 'Fit the QR code inside the frame';

  @override
  String get otpScanUnknown => 'This QR code is not an authenticator link (otpauth://)';

  @override
  String get otpScanTorchOn => 'Turn on flashlight';

  @override
  String get otpScanTorchOff => 'Turn off flashlight';

  @override
  String get otpScanClose => 'Close';

  @override
  String get otpCameraDenied =>
      'Scanning needs the camera. It is only on while this page is open, and frames are only searched for a QR code on this phone, never saved or uploaded.';

  @override
  String get otpCameraAllow => 'Allow camera';

  @override
  String get otpCameraBlocked => 'Camera access is off. Turn it on in the system settings.';

  @override
  String get otpCameraSettings => 'Open system settings';

  @override
  String get otpCameraFailed =>
      'Can\'t open the camera; another app may be using it. You can read an image, paste a link or enter it manually instead.';

  @override
  String get otpTapToReveal => 'Tap to show';

  @override
  String get otpRevealHint => 'Tap to show the code; it hides after 30 seconds';

  @override
  String get settingsOtp => 'Authenticator';

  @override
  String get settingsOtpShowCodes => 'Show codes right away';

  @override
  String get settingsOtpShowNext => 'Show the next code';

  @override
  String get settingsOtpLockAfter => 'Lock after leaving for';

  @override
  String get settingsOtpLockAfterFooter =>
      'Only on this device. With anything but Immediately, the key stays in memory meanwhile, where a rooted phone can read it.';

  @override
  String get settingsOtpFooter =>
      'Only on this device. Tap to show a code for 30 seconds. With Show the next code on, the upcoming code is shown too.';

  @override
  String get otpRecentlyDeleted => 'Recently deleted';

  @override
  String get otpManageGroups => 'Manage groups';

  @override
  String get otpReorder => 'Reorder';

  @override
  String get otpReorderDone => 'Done';

  @override
  String get otpReorderHint =>
      'Drag the handle on the right to reorder within a section. To move an account to another group, change it on its edit page.';

  @override
  String get otpDeletedEmpty => 'Nothing in Recently deleted';

  @override
  String otpDeletedFooter(int days) {
    return 'Deleted accounts and groups stay here for $days days, then are deleted for good.';
  }

  @override
  String get otpChangeRetention => 'Change how long';

  @override
  String otpDaysLeft(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'Removed for good in $days days',
      one: 'Removed for good in 1 day',
    );
    return '$_temp0';
  }

  @override
  String get otpDaysLeftNow => 'Being removed for good';

  @override
  String get otpDeletedGroupLabel => 'Group';

  @override
  String get otpRestore => 'Restore';

  @override
  String get otpRestored => 'Restored';

  @override
  String get otpPurge => 'Delete for good';

  @override
  String get otpPurgeTitle => 'Delete this for good?';

  @override
  String get otpPurgeMessage =>
      'This can\'t be undone. For an account, first disable two-step verification on the website or move it to another authenticator.';

  @override
  String get otpPurged => 'Deleted for good';

  @override
  String get otpPurgeAll => 'Delete all for good';

  @override
  String otpPurgeAllTitle(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Delete all $count items for good?',
      one: 'Delete 1 item for good?',
    );
    return '$_temp0';
  }

  @override
  String get otpGroupsEmpty => 'No groups yet';

  @override
  String get otpGroupsFooter =>
      'Drag the handle on the right to reorder, tap to rename, swipe left to delete. Deleting a group moves its accounts to No group.';

  @override
  String get otpRename => 'Rename';

  @override
  String get otpRenameGroup => 'Rename group';

  @override
  String get otpGroupRenamed => 'Group renamed';

  @override
  String get otpDeleteGroupTitle => 'Delete this group?';

  @override
  String otpDeleteGroupMessage(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Its $count accounts move to No group, and the group goes to Recently deleted.',
      one: 'Its account moves to No group, and the group goes to Recently deleted.',
      zero: 'The group goes to Recently deleted.',
    );
    return '$_temp0';
  }

  @override
  String get otpGroupDeletedToast => 'Group moved to Recently deleted';

  @override
  String otpGroupAccounts(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count accounts', one: '1 account');
    return '$_temp0';
  }

  @override
  String get otpNoticeUnknownItem => 'an account';

  @override
  String otpNoticeKeptAfterDelete(String title) {
    return '\"$title\" was deleted on one phone and edited on another, so it was kept.';
  }

  @override
  String otpNoticeRollback(String title) {
    return 'The server\'s \"$title\" is older than the one this device has seen, so it wasn\'t used. The server may have an error, or it may have been tampered with.';
  }

  @override
  String otpNoticeSwapped(String title) {
    return 'The server\'s \"$title\" differs from the same version this device has seen, so it wasn\'t used. The server may have an error, or it may have been tampered with.';
  }

  @override
  String get otpNoticeInvalid =>
      'An item on the server could not be opened (it is from another authenticator, or was modified), so it was not accepted.';

  @override
  String otpNoticeServerDeleted(String title) {
    return 'The server deleted \"$title\" for good, but it shouldn\'t be deleted on this device yet. It was kept and can be uploaded again.';
  }

  @override
  String otpNoticeRejected(String title, String reason) {
    return '\"$title\" could not be uploaded ($reason); it will be tried again later.';
  }

  @override
  String get otpRejectTooMany => 'the authenticator is full';

  @override
  String get otpRejectDatabaseFull => 'the instance\'s database is full';

  @override
  String get otpRejectOther => 'the server refused it';

  @override
  String get otpRejectBadVersion => 'the server reported the wrong version';

  @override
  String otpNoticeMergeFailed(String title) {
    return 'Changes to \"$title\" couldn\'t be merged. The server\'s version was kept, and this device\'s unsent changes were dropped.';
  }

  @override
  String get otpNoticeReupload => 'Upload again';

  @override
  String get otpNoticeDismiss => 'Got it';

  @override
  String get otpReuploaded => 'Uploaded again';

  @override
  String get settingsOtpDeleted => 'Recently deleted';

  @override
  String get settingsOtpRetention => 'Keep for';

  @override
  String settingsOtpRetentionDays(int days) {
    String _temp0 = intl.Intl.pluralLogic(days, locale: localeName, other: '$days days', one: '1 day');
    return '$_temp0';
  }

  @override
  String get settingsOtpRetentionLocked => 'Unlock to see';

  @override
  String get settingsOtpRetentionFooter =>
      'Deleted accounts and groups stay in Recently deleted for this many days, then are deleted for good.';

  @override
  String get otpRetentionTitle => 'Keep recently deleted for';

  @override
  String get otpRetentionHint => '30 to 3650 days (10 years)';

  @override
  String get otpRetentionPlaceholder => 'Days';

  @override
  String get otpRetentionInvalid => 'Enter a whole number from 30 to 3650';

  @override
  String otpRetentionShortenTitle(int days) {
    return 'Keep only $days days?';
  }

  @override
  String otpRetentionShortenMessage(int days) {
    return 'From now on, deleted accounts and groups are kept for only $days days, then deleted for good and can\'t be recovered.';
  }

  @override
  String otpRetentionShortenPurge(int days, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count items in Recently deleted are older than $days days and will be deleted for good right away.',
      one: '1 item in Recently deleted is older than $days days and will be deleted for good right away.',
    );
    return '$_temp0';
  }

  @override
  String get otpRetentionShortenConfirm => 'Shorten';

  @override
  String get otpRetentionAuthTitle => 'Shorten how long to keep';

  @override
  String otpRetentionSaved(int days) {
    return 'Recently deleted now keeps items for $days days';
  }

  @override
  String get otpVerifyFailed => 'Not verified; nothing was changed';

  @override
  String get otpVerifyNoCredential => 'This phone has no screen lock, so it can\'t verify you; nothing was changed';

  @override
  String get otpVerifyLockedOut => 'Too many attempts; try again later';

  @override
  String get otpVerifyFailedView => 'Not verified';

  @override
  String get otpVerifyNoCredentialView => 'This phone has no screen lock, so it can\'t verify you';

  @override
  String get otpDaysUnit => 'days';

  @override
  String get otpAccounts => 'Accounts';

  @override
  String otpRecentlyDeletedCount(int count) {
    return 'Recently deleted ($count)';
  }

  @override
  String get settingsOtpRetentionUnlock => 'Unlock the authenticator first, then change this';

  @override
  String get otpPurgeAuthTitle => 'Delete for good';

  @override
  String get otpRetentionAuthReason =>
      'Items in Recently deleted older than this are deleted for good and can\'t be recovered.';

  @override
  String get otpPurgeAuthReason => 'It can\'t be recovered, and it is deleted from every phone.';

  @override
  String otpSkewFast(String amount) {
    return 'This phone\'s clock is $amount ahead of the server; codes use the server\'s time. Check the phone\'s time settings.';
  }

  @override
  String otpSkewSlow(String amount) {
    return 'This phone\'s clock is $amount behind the server; codes use the server\'s time. Check the phone\'s time settings.';
  }

  @override
  String otpSkewSeconds(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count seconds', one: '1 second');
    return '$_temp0';
  }

  @override
  String otpSkewMinutes(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count minutes', one: '1 minute');
    return '$_temp0';
  }

  @override
  String otpSkewHours(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count hours', one: '1 hour');
    return '$_temp0';
  }

  @override
  String otpSkewDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count days', one: '1 day');
    return '$_temp0';
  }

  @override
  String get otpTimeSyncing => 'Checking the time with the server; one moment';

  @override
  String get otpTimeSyncingShort => 'Checking time';

  @override
  String get otpTimePhone =>
      'Couldn\'t check the time with the server, so codes use this phone\'s clock for now and won\'t work if it is off.';

  @override
  String get otpFieldIcon => 'Icon';

  @override
  String get otpIconAuto => 'Automatic';

  @override
  String get otpIconLetter => 'Initial';

  @override
  String get otpIconSearch => 'Search icons';

  @override
  String get otpIconSuggested => 'Matching the issuer';

  @override
  String otpIconCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count icons', one: '1 icon');
    return '$_temp0';
  }

  @override
  String get otpIconNoPacks => 'No icon packs yet. Download or import one in Settings › Authenticator › Icons.';

  @override
  String get otpIconNotFound => 'No icons found';

  @override
  String get settingsOtpIcons => 'Icons';

  @override
  String settingsOtpIconsPacks(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count icon packs', one: '1 icon pack');
    return '$_temp0';
  }

  @override
  String get settingsOtpIconsNone => 'Not downloaded';

  @override
  String get settingsOtpIconsOff => 'Off';

  @override
  String get settingsOtpIconsDownloadHeader => 'Download';

  @override
  String get settingsOtpIconsDownload => 'Download icon packs';

  @override
  String get settingsOtpIconsDownloadFooter =>
      'Only on this device. Whole icon packs are downloaded from your instance on Wi-Fi, so nobody learns which websites you use.';

  @override
  String settingsOtpIconsPackInfo(String version, int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count icons', one: '1 icon');
    return 'Version $version · $_temp0';
  }

  @override
  String get settingsOtpIconsChecking => 'Checking for updates…';

  @override
  String settingsOtpIconsDownloading(String size) {
    return 'Downloading, about $size…';
  }

  @override
  String settingsOtpIconsWaitingWifi(String size) {
    return 'Will download on Wi-Fi (about $size), or download now over mobile data.';
  }

  @override
  String get settingsOtpIconsFailed =>
      'Download failed. It will be tried again the next time you open the authenticator.';

  @override
  String get settingsOtpIconsFailedIntegrity =>
      'The downloaded icon pack didn\'t match the checksum from your instance, so it wasn\'t used.';

  @override
  String get settingsOtpIconsNow => 'Download now';

  @override
  String get settingsOtpIconsImportHeader => 'Imported icon packs';

  @override
  String get settingsOtpIconsImportFooter =>
      'Only on this device. Icon packs in Aegis format (zip), used before the downloaded packs.';

  @override
  String get settingsOtpIconsImport => 'Import icon pack';

  @override
  String settingsOtpIconsImported(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count icons', one: '1 icon');
    return 'Imported $name: $_temp0';
  }

  @override
  String settingsOtpIconsImportFailed(String name) {
    return '$name isn\'t an Aegis icon pack';
  }

  @override
  String settingsOtpIconsRemoveTitle(String name) {
    return 'Delete $name?';
  }

  @override
  String get settingsOtpIconsRemoveMessage =>
      'Accounts using icons from this pack fall back to other packs or initials. You can import it again later.';

  @override
  String get settingsOtpIconsRemove => 'Delete';

  @override
  String get otpNoDeviceTransfer => 'Use my old phone';

  @override
  String get otpNoDeviceRecover => 'Enter recovery key';

  @override
  String get otpPromptSaveTitle => 'Save the authenticator on this phone';

  @override
  String get otpRecoverTitle => 'Enter recovery key';

  @override
  String get otpRecoverIntro => 'Enter the authenticator\'s recovery key (11 groups of 5), not the vault\'s.';

  @override
  String otpRecoverTyped(int count) {
    return '$count of 55 entered';
  }

  @override
  String get otpRecoverSubmit => 'Recover';

  @override
  String get otpRecoverSubmitting => 'Recovering…';

  @override
  String get otpRecoverClear => 'Clear';

  @override
  String get otpRecoverMalformed => 'That isn\'t a valid recovery key. Check for typos.';

  @override
  String get otpRecoverVaultKey => 'That\'s the vault\'s recovery key. Enter the authenticator\'s.';

  @override
  String get otpRecoverWrong => 'Wrong recovery key.';

  @override
  String get otpRecoverMismatch => 'The server\'s data doesn\'t match this recovery key. Nothing was recovered.';

  @override
  String get otpSetUpDone => 'The authenticator is set up on this phone';

  @override
  String get otpSaveRetry => 'Not saved on this phone yet. Confirm with fingerprint, face or screen lock.';

  @override
  String get otpSaveHere => 'Save on this phone';

  @override
  String get otpReceiveTitle => 'Scan with old phone';

  @override
  String get otpReceiveSteps =>
      'On your old phone, open the authenticator, tap ⋯ → Authorize new phone, and scan this code.';

  @override
  String otpReceiveExpires(String time) {
    return 'Expires in $time';
  }

  @override
  String get otpReceiveExpired => 'The code expired.';

  @override
  String get otpReceiveRetry => 'New code';

  @override
  String get otpReceiveReceived => 'Received. Saving…';

  @override
  String get otpReceiveMismatch => 'What arrived doesn\'t match the server\'s authenticator. Nothing was saved.';

  @override
  String get otpQrLabel => 'QR code';

  @override
  String get otpAuthorizeDevice => 'Authorize new phone';

  @override
  String get otpSendTitle => 'Authorize new phone';

  @override
  String get otpSendIntro => 'Only authorize a phone that is yours. It will be able to open every code.';

  @override
  String get otpSendDevice => 'Device';

  @override
  String get otpSendSignedIn => 'Signed in';

  @override
  String get otpSendUnknown => 'Unknown';

  @override
  String get otpSendConfirm => 'Authorize';

  @override
  String get otpSendSending => 'Authorizing…';

  @override
  String get otpSendDone => 'Authorized. The new phone will be ready in a moment';

  @override
  String get otpSendBadCode => 'That\'s not a transfer code.';

  @override
  String get otpSendOtherInstance => 'The new phone is signed in to a different server.';

  @override
  String get otpSendExpired => 'The code expired. Make a new one on the new phone.';

  @override
  String get otpSendOwnSession =>
      'This code was started with this phone\'s own sign-in, not by a new phone, so it can\'t be authorized.';

  @override
  String get otpSendScanAgain => 'Scan again';

  @override
  String get otpSendAuthReason =>
      'That phone will be able to open every code. Only authorize the new phone in your hand.';

  @override
  String get otpTransferCameraOnly => 'Scan a transfer code with the camera.';

  @override
  String get otpScanTransferTitle => 'Scan the new phone\'s code';

  @override
  String get otpScanImportTitle => 'Scan a Google Authenticator export';

  @override
  String get otpAddImport => 'Import from file';

  @override
  String get otpImportTitle => 'Import';

  @override
  String get otpImportIntro =>
      'Supports exports from Aegis, 2FAS and Ente Auth, this app\'s encrypted backups, and text with one otpauth:// link per line.';

  @override
  String get otpImportPickFile => 'Choose file';

  @override
  String get otpImportScan => 'Scan Google Authenticator export';

  @override
  String get otpImportPasswordTitle => 'Enter the file\'s password';

  @override
  String get otpImportPasswordIntro => 'This file is encrypted. Enter the password set when it was exported.';

  @override
  String get otpImportPassword => 'Password';

  @override
  String get otpImportOpen => 'Open';

  @override
  String get otpImportWrongPassword => 'Wrong password.';

  @override
  String get otpImportRecoveryTitle => 'Enter the backup\'s recovery key';

  @override
  String get otpImportRecoveryIntro =>
      'This is a SecureNote authenticator backup. Enter the recovery key it was made with.';

  @override
  String get otpImportSkipFile => 'Skip this file';

  @override
  String otpImportFrom(String source) {
    return 'From $source';
  }

  @override
  String get otpImportFromLinks => 'From a link list';

  @override
  String get otpImportFromBackup => 'From a SecureNote backup';

  @override
  String otpImportAccounts(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count accounts will be imported',
      one: '1 account will be imported',
    );
    return '$_temp0';
  }

  @override
  String otpImportGroups(int count) {
    String _temp0 = intl.Intl.pluralLogic(count, locale: localeName, other: '$count groups', one: '1 group');
    return '$_temp0';
  }

  @override
  String otpImportSkipped(int count) {
    return '$count skipped';
  }

  @override
  String otpImportSkippedUnlisted(int count) {
    return '$count more skipped entries are not listed.';
  }

  @override
  String otpImportShortened(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count names were too long and were shortened.',
      one: '1 name was too long and was shortened.',
    );
    return '$_temp0';
  }

  @override
  String otpImportBatches(int size, int seen) {
    return 'This export has $size codes; $seen scanned.';
  }

  @override
  String get otpImportScanNext => 'Scan next';

  @override
  String get otpImportAnotherFile => 'Choose another file';

  @override
  String get otpImportSubmit => 'Import';

  @override
  String get otpImportSaving => 'Importing…';

  @override
  String get otpImportNothing => 'Nothing to import.';

  @override
  String otpImportDone(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Imported $count accounts',
      one: 'Imported 1 account',
    );
    return '$_temp0';
  }

  @override
  String get otpImportErrorFormat => 'This file can\'t be imported.';

  @override
  String get otpImportErrorDamaged => 'The file is damaged.';

  @override
  String get otpImportErrorTooLarge => 'The file is too large.';

  @override
  String get otpImportErrorIo => 'Couldn\'t read the file.';

  @override
  String get otpImportErrorScan => 'That\'s not a Google Authenticator export code.';

  @override
  String get otpSkippedNoName => '(no name)';

  @override
  String get otpSkipDuplicate => 'Already added';

  @override
  String get otpSkipHotp => 'Counter-based (HOTP), not supported';

  @override
  String get otpSkipType => 'Unsupported type (e.g. Steam)';

  @override
  String get otpSkipAlgorithm => 'Unsupported algorithm';

  @override
  String get otpSkipDigits => 'Unsupported number of digits';

  @override
  String get otpSkipPeriod => 'Unsupported period';

  @override
  String get otpSkipSeed => 'Invalid secret';

  @override
  String get otpSkipLimit => 'Over the item limit';

  @override
  String get otpSkipInvalid => 'Unreadable';

  @override
  String get otpSkipTrashed => 'In the other app\'s trash';

  @override
  String get otpExport => 'Export';

  @override
  String get otpExportTitle => 'Export';

  @override
  String get otpExportBackup => 'Encrypted backup';

  @override
  String get otpExportBackupNote =>
      'All accounts and groups, opened with the recovery key. Can be imported into the SecureNote authenticator.';

  @override
  String get otpExportLinks => 'Plain-text links';

  @override
  String get otpExportLinksNote =>
      'One otpauth:// link per account; most authenticator apps can import it. Not encrypted.';

  @override
  String get otpExportQr => 'Show QR codes one by one';

  @override
  String get otpExportQrNote => 'Scan them one by one with another authenticator app.';

  @override
  String get otpExportPlainTitle => 'Export in plain text?';

  @override
  String get otpExportPlainMessage =>
      'Anyone with this file can generate all your codes. Delete it as soon as you\'re done.';

  @override
  String get otpExportQrTitle => 'Show QR codes?';

  @override
  String get otpExportQrMessage =>
      'Anyone who captures a code can generate that account\'s codes. Make sure no one can see your screen.';

  @override
  String get otpExportContinue => 'Continue';

  @override
  String get otpExportPlainAuthTitle => 'Export as plain text';

  @override
  String get otpExportBackupAuthTitle => 'Export an encrypted backup';

  @override
  String get otpExportBackupAuthReason => 'The backup holds every account and opens with the recovery key.';

  @override
  String get otpExportQrAuthTitle => 'Show QR codes';

  @override
  String otpExportDone(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Exported $count accounts',
      one: 'Exported 1 account',
    );
    return '$_temp0';
  }

  @override
  String get otpExportFailed => 'Export failed.';

  @override
  String get otpExportEmpty => 'No accounts to export.';

  @override
  String get otpExportSlotUnverified =>
      'The recovery data on the instance couldn\'t be verified, so the encrypted backup wasn\'t exported.';

  @override
  String get otpQrTitle => 'QR code';

  @override
  String otpQrCounter(int index, int count) {
    return '$index of $count';
  }

  @override
  String get otpQrPrevious => 'Previous';

  @override
  String get otpQrNext => 'Next';

  @override
  String get otpItemShowQr => 'Show QR code';

  @override
  String get otpRekey => 'New recovery key';

  @override
  String get otpRekeyTitle => 'New recovery key';

  @override
  String get otpRekeyIntro =>
      'The old recovery key stops working right away. Other phones must be set up again with the new key or by scanning with this phone. Encrypted backups exported before still open with the old key.';

  @override
  String get otpRekeyDeleteBackups => 'Also delete server backups';

  @override
  String get otpRekeyDeleteBackupsNote =>
      'Server backups hold copies the old recovery key can open. Note backups are deleted too.';

  @override
  String get otpRekeyMarkRebind => 'Mark all accounts to re-link';

  @override
  String get otpRekeyMarkRebindNote => 'Every account gets marked in the list; the mark goes once you re-link it.';

  @override
  String get otpRekeyStart => 'Continue';

  @override
  String get otpRekeyPreparing => 'Preparing…';

  @override
  String get otpRekeyKeyTitle => 'Save the new recovery key';

  @override
  String get otpRekeyKeyIntro =>
      'Once changed, the old recovery key stops working. Save the new one as a file or write it down, somewhere other than this phone.';

  @override
  String get otpRekeyFinishIntro => 'Confirm with fingerprint, face or screen lock to switch to the new key.';

  @override
  String get otpRekeyCommit => 'Change';

  @override
  String get otpRekeyCommitting => 'Changing…';

  @override
  String get otpRekeySealRetry =>
      'The key is changed, but not yet saved on this phone. Without saving, you\'ll need the new recovery key to unlock next time.';

  @override
  String get otpRekeyDoneTitle => 'Done';

  @override
  String get otpRekeyDoneIntro =>
      'The old recovery key no longer works. Set up other phones again with the new recovery key or by scanning with this phone.';

  @override
  String get otpRekeyDoneRebind =>
      'Accounts to re-link are marked in the list. After re-linking on the website, tap Replace secret on the account\'s edit page and scan the new QR code.';

  @override
  String otpRekeyBackupsDeleted(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Deleted $count server backups.',
      one: 'Deleted 1 server backup.',
      zero: 'There were no server backups.',
    );
    return '$_temp0';
  }

  @override
  String get otpRekeyBackupsKept => 'Server backups weren\'t deleted. You can delete them in Settings on the web.';

  @override
  String get otpRekeyPending =>
      'Some changes haven\'t synced, or an account deleted elsewhere is waiting for you. Sort that out first.';

  @override
  String get otpRekeyChanged => 'Another phone is making changes. Try again later.';

  @override
  String get otpRekeyKeyChanged => 'The authenticator\'s key was changed elsewhere.';

  @override
  String get otpRekeyTooMany => 'There are more items than the instance allows, so nothing was changed.';

  @override
  String get otpRekeyDatabaseFull => 'The instance\'s database is full, so nothing was changed.';

  @override
  String get otpRekeyDone => 'Done';

  @override
  String get otpCancelRekeyTitle => 'Stop changing the key?';

  @override
  String get otpCancelRekeyMessage => 'The new recovery key will be discarded, and any copy you saved won\'t work.';

  @override
  String get otpCancelRekeyKeep => 'Keep going';

  @override
  String get otpRebindBadge => 'Re-link suggested';

  @override
  String get otpRekeyOrder =>
      'If the recovery key may have leaked: change it here first, then re-link each account on its website.';

  @override
  String get otpRekeyDoneOrder =>
      'If the recovery key may have leaked, now re-link each account on its website to get a new secret.';

  @override
  String get otpProblemRekeyed =>
      'The recovery key was changed on another phone. Set it up again with the new recovery key, or by scanning with that phone.';

  @override
  String otpNoticeStaleKey(String title) {
    return 'Changes to \"$title\" on this device predate the recovery key change and can\'t be opened. The server\'s version was kept.';
  }

  @override
  String get otpReplaceSeed => 'Replace secret';

  @override
  String get otpReplaceSeedIntro =>
      'Enter the new secret from the website. The name and group stay, and the re-link mark goes away.';

  @override
  String get otpReplaceSeedSubmit => 'Replace';

  @override
  String get otpReplaceSeedTitle => 'Replace the secret?';

  @override
  String get otpReplaceSeedMessage =>
      'The old secret stops working here. Make sure the website has switched to the new one.';

  @override
  String otpReplaceSeedScanned(String name) {
    return 'The code is for: $name';
  }

  @override
  String get otpReplaceSeedDone => 'Secret replaced';

  @override
  String get otpScanSeedTitle => 'Scan the website\'s new code';

  @override
  String get otpSeedNotLink => 'That isn\'t a code for one account.';

  @override
  String get otpRebindHint =>
      'Re-link this account on its website, then tap Replace secret below and scan the new code.';

  @override
  String get settingsLicenses => 'Open-source licenses';

  @override
  String get licensesIntro =>
      'SecureNote is released under the GNU AGPL 3.0 or later. Below is the open-source software it uses.';

  @override
  String get licenseGroupFlutter => 'Flutter and Dart';

  @override
  String get licenseGroupAndroid => 'Android libraries';

  @override
  String get licenseGroupNative => 'Encryption and native libraries';

  @override
  String get licenseGroupCode => 'Code editing';

  @override
  String get licenseGroupRichtext => 'Rich text';

  @override
  String get licenseGroupDiagrams => 'Diagrams and math';

  @override
  String get licenseGroupUi => 'Interface and utilities';
}
