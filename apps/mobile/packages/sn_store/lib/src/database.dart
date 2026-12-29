// App 的本地库（docs/15-mobile-client.md 第 4 节、docs/09-sync-protocol.md 第 11 节）。每个实例一个库，
// 放在实例目录里，整库用 SQLite3MultipleCiphers 加密，密钥是随机的、存在系统安全存储里。
//
// 文件夹和笔记的每一行有两份状态：
// - 各列是本地看到的样子：服务端的状态，加上待推送队列里还没推上去的改动；
// - `server` 列是服务端最近一次给出的状态（JSON），只在本地新建、还没推上去时为 null。
// 推送被拒绝时，用 `server` 加上队列里剩下的改动重新算出各列，不用再问服务端。
//
// 私密笔记本（M11）的文件夹、笔记、正文、附件在另外四张表里，和服务端一样只有密文（docs/15-mobile-client.md 第 4.2 节）：
// 不进全文索引，解锁后由 App 在内存里解密。待推送队列和同步通知按 `scope` 分两边。
//
// 验证码器（M13）的条目在 otp_items 里，也只有密文（信封种类 8），解锁时交给 OTPWard 在 Rust 里解开、合并，这里不解密
// （docs/15-mobile-client.md 第 4.9 节）。
//
// 每次改表都把 schemaVersion 加一，在 onUpgrade 里写迁移，旧库打开时补上。
import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:sqlite3/sqlite3.dart' as sqlite;

import 'suspendable.dart';

part 'database.g.dart';

@DataClassName('FolderRow')
class Folders extends Table {
  TextColumn get id => text()();
  TextColumn get parentId => text().nullable()();
  TextColumn get name => text()();
  TextColumn get sortKey => text()();
  IntColumn get createdAt => integer()();
  IntColumn get updatedAt => integer()();
  IntColumn get deletedAt => integer().nullable()();

  /// 服务端的同步序号；本地新建、还没推上去时为 0
  IntColumn get changeSeq => integer().withDefault(const Constant(0))();

  /// 服务端最近一次给出的状态（接口里 Folder 的 JSON）。本地新建、还没推上去时为 null
  TextColumn get server => text().nullable()();

  /// 全量重同步时拉到它就记下这一轮的编号，拉完后编号不对的就是服务端已经没有的（第 8.3 节）
  IntColumn get seenGen => integer().withDefault(const Constant(0))();

  @override
  Set<Column> get primaryKey => {id};
}

@DataClassName('NoteRow')
class Notes extends Table {
  /// 显式的整数主键：全文索引按它关联。不能靠 SQLite 隐式的 rowid，VACUUM 之后会变
  IntColumn get rid => integer().autoIncrement()();
  TextColumn get id => text().unique()();
  TextColumn get folderId => text().nullable()();
  TextColumn get title => text()();
  TextColumn get excerpt => text()();
  TextColumn get format => text()();
  BoolColumn get pinned => boolean()();
  IntColumn get schemaVersion => integer()();

  /// 服务端最新的正文版本（不含本地没推上去的修改）。本地正文基于哪个版本见 [NoteContents.baseVersion]
  IntColumn get contentVersion => integer().withDefault(const Constant(0))();
  IntColumn get contentSize => integer().withDefault(const Constant(0))();
  IntColumn get createdAt => integer()();
  IntColumn get updatedAt => integer()();
  IntColumn get deletedAt => integer().nullable()();
  IntColumn get changeSeq => integer().withDefault(const Constant(0))();

  /// 服务端最近一次给出的元数据（接口里 Note 的 JSON）。本地新建、还没推上去时为 null
  TextColumn get server => text().nullable()();
  IntColumn get seenGen => integer().withDefault(const Constant(0))();
}

/// 正文。没有这一行，或者 [baseVersion] 比笔记的 contentVersion 旧（而且没有本地修改），就是还没下载到最新的
@DataClassName('NoteContentRow')
class NoteContents extends Table {
  TextColumn get noteId => text()();
  TextColumn get format => text()();

  /// 富文本笔记的 JSON；Markdown 笔记没有
  TextColumn get doc => text().nullable()();

  /// 富文本笔记派生的 Markdown，或 Markdown 笔记的源码。全文索引用它
  TextColumn get markdown => text()();
  IntColumn get schemaVersion => integer()();

  /// 这份正文基于服务端的哪个版本：推送时作为基准版本。本地新建的是 0；推送被拒绝、要重新下载时是 -1
  IntColumn get baseVersion => integer()();

  /// 本地保存时声明的附件引用（JSON 数组），推送时带上；null 表示不改服务端记着的引用
  TextColumn get attachmentIds => text().nullable()();

  @override
  Set<Column> get primaryKey => {noteId};
}

@DataClassName('AttachmentRow')
class Attachments extends Table {
  TextColumn get id => text()();
  TextColumn get kind => text()();
  TextColumn get status => text()();
  IntColumn get size => integer()();
  TextColumn get name => text()();
  TextColumn get mime => text()();
  IntColumn get width => integer().nullable()();
  IntColumn get height => integer().nullable()();
  IntColumn get durationMs => integer().nullable()();
  TextColumn get sha256 => text().nullable()();
  BoolColumn get hasThumb => boolean()();
  IntColumn get createdAt => integer()();
  IntColumn get changeSeq => integer()();
  IntColumn get seenGen => integer().withDefault(const Constant(0))();

  @override
  Set<Column> get primaryKey => {id};
}

/// 私密笔记本的文件夹（M11）。名称在 [metaEnc] 里，用文件夹自己的 DEK 加密；DEK 由 Vault Key 加密在 [wrappedDek] 里。
/// 各列是本地看到的样子，`server` 是服务端最近一次给出的 JSON（接口里的 VaultFolder），规则和 [Folders] 一样
@DataClassName('VaultFolderRow')
class VaultFolders extends Table {
  TextColumn get id => text()();
  TextColumn get parentId => text().nullable()();

  /// 文件夹元数据的密文（种类 5）：{"name": …}
  TextColumn get metaEnc => text()();

  /// 被 Vault Key 加密的 DEK（种类 2）
  TextColumn get wrappedDek => text()();
  TextColumn get sortKey => text()();
  IntColumn get createdAt => integer()();
  IntColumn get updatedAt => integer()();
  IntColumn get deletedAt => integer().nullable()();
  IntColumn get changeSeq => integer().withDefault(const Constant(0))();
  TextColumn get server => text().nullable()();
  IntColumn get seenGen => integer().withDefault(const Constant(0))();

  @override
  Set<Column> get primaryKey => {id};
}

/// 私密笔记本的笔记元数据（M11）。标题和摘要在 [metaEnc] 里；类型、置顶、时间是明文，和服务端一样
@DataClassName('VaultNoteRow')
class VaultNotes extends Table {
  TextColumn get id => text()();
  TextColumn get folderId => text().nullable()();

  /// 笔记元数据的密文（种类 3）：{"title": …, "excerpt": …}
  TextColumn get metaEnc => text()();
  TextColumn get wrappedDek => text()();
  TextColumn get format => text()();
  BoolColumn get pinned => boolean()();
  IntColumn get schemaVersion => integer()();
  IntColumn get contentVersion => integer().withDefault(const Constant(0))();

  /// 正文密文的字符数（服务端这样算）
  IntColumn get contentSize => integer().withDefault(const Constant(0))();
  IntColumn get createdAt => integer()();
  IntColumn get updatedAt => integer()();
  IntColumn get deletedAt => integer().nullable()();
  IntColumn get changeSeq => integer().withDefault(const Constant(0))();
  TextColumn get server => text().nullable()();
  IntColumn get seenGen => integer().withDefault(const Constant(0))();

  @override
  Set<Column> get primaryKey => {id};
}

/// 私密笔记的正文（M11），规则和 [NoteContents] 一样，只是内容是密文
@DataClassName('VaultContentRow')
class VaultContents extends Table {
  TextColumn get noteId => text()();
  TextColumn get format => text()();

  /// 正文的密文（种类 4）。附加认证数据里的修订号是 [revision]
  TextColumn get contentEnc => text()();

  /// [contentEnc] 加密时用的修订号。从服务端下载的是它的版本号；本地保存的是「基准版本 + 1」，
  /// 推送时基准版本变了（新建刚被确认）就按新的基准重新加密（sync_engine.dart）
  IntColumn get revision => integer()();
  IntColumn get schemaVersion => integer()();
  IntColumn get baseVersion => integer()();
  TextColumn get attachmentIds => text().nullable()();

  @override
  Set<Column> get primaryKey => {noteId};
}

/// 私密附件（M11）：文件名、类型、尺寸都在 [metaEnc] 里，[size] 是密文的字节数
@DataClassName('VaultAttachmentRow')
class VaultAttachments extends Table {
  TextColumn get id => text()();
  TextColumn get status => text()();
  IntColumn get size => integer()();

  /// 附件元数据的密文（种类 6）
  TextColumn get metaEnc => text()();
  TextColumn get wrappedDek => text()();

  /// 分块加密的 nonce 前缀（19 字节，Base64URL）
  TextColumn get noncePrefix => text()();
  TextColumn get sha256 => text().nullable()();
  BoolColumn get hasThumb => boolean()();
  IntColumn get createdAt => integer()();
  IntColumn get changeSeq => integer()();
  IntColumn get seenGen => integer().withDefault(const Constant(0))();

  @override
  Set<Column> get primaryKey => {id};
}

/// 本机要上传的附件（docs/11-attachments.md 第 2.2 节，D37）：选好就插入笔记，这里排队，传完删掉这一行。
/// 文件在实例目录的 files/ 下（[AttachmentFiles]），缓存里登记为 pinned，传完之前不会被淘汰。
///
/// 私密附件（M11 阶段 6，[scope] 是 vault）：排队之前就加密好了，files/ 下是密文，这一行和传给服务端的一样只有密文：
/// [name] 是空的、[mime] 是 application/octet-stream、[kind] 是 file、[size] 是密文的字节数，没有尺寸、时长和哈希；
/// 真正的文件名、类型、尺寸在 [metaEnc] 里
@DataClassName('UploadRow')
class Uploads extends Table {
  TextColumn get id => text()();

  /// normal 或 vault
  TextColumn get scope => text().withDefault(const Constant('normal'))();

  /// 插入时所在的笔记：编辑页按它显示这一篇的上传进度
  TextColumn get noteId => text().nullable()();
  TextColumn get name => text()();
  TextColumn get mime => text()();

  /// image、video、audio、file
  TextColumn get kind => text()();
  IntColumn get size => integer()();

  /// 文件内容的 SHA-256（Base64URL）。大于 16 MiB 的不算，为 null
  TextColumn get sha256 => text().nullable()();
  IntColumn get width => integer().nullable()();
  IntColumn get height => integer().nullable()();
  IntColumn get durationMs => integer().nullable()();

  /// 缩略图的字节数，0 表示没有
  IntColumn get thumbSize => integer().withDefault(const Constant(0))();

  /// 私密附件：附件元数据的密文（种类 6）、被 Vault Key 加密的 DEK、分块加密的 nonce 前缀。普通附件没有
  TextColumn get metaEnc => text().nullable()();
  TextColumn get wrappedDek => text().nullable()();
  TextColumn get noncePrefix => text().nullable()();

  /// 服务端出错（不算连不上）的次数和最近一次的错误码
  IntColumn get attempts => integer().withDefault(const Constant(0))();
  TextColumn get lastError => text().nullable()();
  IntColumn get createdAt => integer()();

  @override
  Set<Column> get primaryKey => {id};
}

/// 附件缓存里的文件（docs/15-mobile-client.md 第 4.4 节）：按最近使用淘汰。pinned 的是本机还没传完的，不淘汰。
/// 普通附件加密存放，每个文件一把钥匙记在这里（M12 阶段 5，D44）：本地库是加密的，手机锁着时打不开，缓存也就解不开
@DataClassName('CachedFileRow')
class AttachmentCache extends Table {
  TextColumn get id => text()();

  /// body（文件本身）或 thumb（缩略图）
  TextColumn get variant => text()();

  /// 磁盘上的字节数（加密存放的是密文的）
  IntColumn get size => integer()();
  IntColumn get lastUsedAt => integer()();
  BoolColumn get pinned => boolean().withDefault(const Constant(false))();

  /// `normal` 或 `vault`（私密附件，本来就是密文，原样存放）
  TextColumn get scope => text().withDefault(const Constant('normal'))();

  /// 普通附件的文件的钥匙（32 字节）和 nonce 前缀（19 字节），分块的格式和私密附件一样。私密附件没有；
  /// 升级到第 8 版之前的普通附件也没有（明文，[AttachmentFiles] 处理掉）
  BlobColumn get fileKey => blob().nullable()();
  BlobColumn get noncePrefix => blob().nullable()();

  @override
  Set<Column> get primaryKey => {id, variant};
}

/// 验证码器的条目（M13）：账号和分组都在这里，和服务端一样只有密文。状态而不是操作：有没推上去的改动就是 [dirty]，
/// 推送时按 [base] 发出整份（docs/09-sync-protocol.md 第 12 节）
@DataClassName('OtpItemRow')
class OtpItems extends Table {
  TextColumn get id => text()();

  /// [envelope] 加密时绑定的版本号。本地连改几次还没推上去时会比 [base] 大不止 1，推送前由 OTPWard 拉回 base + 1
  IntColumn get version => integer()();
  BlobColumn get envelope => blob()();

  /// 这一份所基于的服务端版本；0 表示服务端还没有（本地新建、还没推上去）
  IntColumn get base => integer().withDefault(const Constant(0))();

  /// 有没推上去的改动
  BoolColumn get dirty => boolean().withDefault(const Constant(false))();

  /// 推送时定下的变更 id，和当时的 [envelope] 对应：响应丢了重发时原样再发。内容再变（本地改、合并）就清空
  TextColumn get pushId => text().nullable()();

  /// 被拒绝（条目数到了上限、数据库满了）时，到这个时间之前不推
  IntColumn get retryAt => integer().nullable()();

  /// 服务端彻底删除了这一条，而本机这份不算删除或者还有没推上去的改动：留着，不推，提示主人（docs/06-crypto-spec.md 第 9.6 节）
  BoolColumn get serverDeleted => boolean().withDefault(const Constant(false))();

  /// 要彻底删除（最近删除满 30 天，由 App 发起）
  BoolColumn get purge => boolean().withDefault(const Constant(false))();
  IntColumn get changeSeq => integer().withDefault(const Constant(0))();

  /// 全量重同步时拉到它就记下这一轮的编号
  IntColumn get seenGen => integer().withDefault(const Constant(0))();

  @override
  Set<Column> get primaryKey => {id};
}

/// 每个条目在本机见过的最高版本（服务端给的、推上去被接受的），彻底删除之后也留着：服务端给出更低的版本时不收，
/// 防止把旧的密文换回来（docs/06-crypto-spec.md 第 9.6 节）。[digest] 是那一版密文的 SHA-256：同一个版本换成另一份
/// 密文（两台手机同时改时被拒的那一份）也不收（第 11 版起；之前见过的没有，下次见到时补上）
@DataClassName('OtpSeenRow')
class OtpSeen extends Table {
  TextColumn get id => text()();
  IntColumn get maxVersion => integer()();
  BlobColumn get digest => blob().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// 待推送队列（docs/09-sync-protocol.md 第 5、11 节）。按 [seq] 的顺序推送，同一条数据串行。
@DataClassName('PendingRow')
class PendingMutations extends Table {
  IntColumn get seq => integer().autoIncrement()();
  TextColumn get mutationId => text().unique()();

  /// `normal` 或 `vault`（私密笔记本，M11）。两边分开推：私密的只在解锁时推，请求内容是密文
  TextColumn get scope => text().withDefault(const Constant('normal'))();

  /// `folder` 或 `note`
  TextColumn get entity => text()();
  TextColumn get entityId => text()();

  /// 接口里的变更类型，如 `note.put_meta`
  TextColumn get type => text()();

  /// 这个变更改了哪些字段（JSON 数组）。`["*"]` 表示新建，所有字段都以本地为准
  TextColumn get fields => text().nullable()();

  /// 第一次发出时定下的请求内容（JSON）。之后重试原样再发，不再改（第 5.3 节）；还没发过时为 null
  TextColumn get wire => text().nullable()();
  IntColumn get createdAt => integer()();
  IntColumn get attempts => integer().withDefault(const Constant(0))();

  /// 暂时推不上去（比如服务端数据库满了）时，到这个时间之前跳过它
  IntColumn get retryAt => integer().nullable()();
  TextColumn get lastError => text().nullable()();

  /// 被服务端拒绝（标题、正文超长等）、等用户改了再存时，是服务端的错误码。本地的改动原样保留（新建的笔记也不删），
  /// 这期间不推这条数据的变更；用户再改一次就重新推，用户放弃时才恢复成服务端的样子（[LocalLibrary.discardRejected]）
  TextColumn get rejectedCode => text().nullable()();
}

/// 同步状态，只有一行（id = 1）
@DataClassName('SyncStateRow')
class SyncState extends Table {
  IntColumn get id => integer()();

  /// 服务端的纪元；还没同步过时为 null（第 8.2 节）
  IntColumn get epoch => integer().nullable()();

  /// 普通流的游标
  IntColumn get cursor => integer().withDefault(const Constant(0))();

  /// 正在做全量重同步时是这一轮的编号，否则为 null。做到一半被打断，下次接着做
  IntColumn get resyncGen => integer().nullable()();

  /// 写保护、额度用完时，到这个时间之前不推送
  IntColumn get pushPausedUntil => integer().nullable()();

  /// 推送为什么暂停：服务端的错误码（write_protected、quota_exhausted、rate_limited），编辑页的保存状态按它说
  TextColumn get pushPauseReason => text().nullable()();

  /// 实例有没有启用附件（meta 的 capabilities 里有 `attachments`）。还没读到时为 null，按启用了算
  BoolColumn get attachmentsEnabled => boolean().nullable()();

  /// 附件的限额（`GET /instance/settings` 的 limits）：单个附件的上限、允许不允许上传视频。还没读到时为 null，
  /// 只靠服务端检查（docs/11-attachments.md 第 5 节）
  IntColumn get attachmentMaxBytes => integer().nullable()();
  BoolColumn get allowVideoUpload => boolean().nullable()();

  /// 实例能不能分享（meta 的 capabilities 里有 `shares`，「分享页每日请求预算」是 0 时没有）。还没读到时为 null，按能算
  BoolColumn get sharesEnabled => boolean().nullable()();

  /// 实例能不能代取外部图片（meta 的 capabilities 里有 `external_image_proxy`，D50）。还没读到时为 null，按不能算
  /// （设置里不给「安全加载」）
  BoolColumn get externalImageProxy => boolean().nullable()();

  /// 实例认不认「凭恢复密钥设新的二级密码」（meta 的 capabilities 里有 `vault_password_reset`）。还没读到时为 null，按不认算
  BoolColumn get vaultPasswordReset => boolean().nullable()();

  /// 今天的请求额度用完时，到这个时间之前什么请求都不发
  IntColumn get pausedUntil => integer().nullable()();

  /// 前台探测的间隔，来自 meta 的 client_hints.sync_poll_interval_sec
  IntColumn get pollIntervalSec => integer().withDefault(const Constant(60))();

  /// 最近一次核对 meta（instance_id、探测间隔）的时间
  IntColumn get metaCheckedAt => integer().nullable()();
  IntColumn get lastSyncedAt => integer().nullable()();

  /// 私密流（M11）：纪元、游标、全量重同步的编号，规则和普通流的三项一样
  IntColumn get vaultEpoch => integer().nullable()();
  IntColumn get vaultCursor => integer().withDefault(const Constant(0))();
  IntColumn get vaultResyncGen => integer().nullable()();

  /// 本地的私密数据属于哪一把 Vault Key。解锁时拿到的不一样，说明私密笔记本在别处重建过：本地的私密数据全部清掉
  TextColumn get vaultVkId => text().nullable()();

  /// 普通区和私密笔记本之间没做完的那次移动的记录（JSON，App 的 zone_move.dart 读写）。只有 id 和做到了哪一步，
  /// 没有明文；没有时为 null（M12，D44）
  TextColumn get zoneMove => text().nullable()();

  /// 验证码器的流（M13）：本地的条目属于哪一个验证码器（启用时生成的 otp_id，和附加认证数据绑定）。和服务端的不一样时
  /// 不同步，由界面处理（别处停用后重新启用过）
  TextColumn get otpId => text().nullable()();

  /// 实例支不支持验证码器（meta 的 capabilities 里有 `otp`）。还没读到时为 null，按不支持算（App 不显示入口）
  BoolColumn get otpCapable => boolean().nullable()();
  IntColumn get otpEpoch => integer().nullable()();

  /// 验证码器的游标是「序号加 id」：断在一个序号中间时 [otpAfter] 是这一页最后一条的 id（docs/09-sync-protocol.md 第 12 节）
  IntColumn get otpCursor => integer().withDefault(const Constant(0))();
  TextColumn get otpAfter => text().nullable()();
  IntColumn get otpResyncGen => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// 同步租约，只有一行（id = 1）。前台和后台可能同时想同步，同一时刻只让一个在跑（docs/15-mobile-client.md 第 7 节）
@DataClassName('SyncLeaseRow')
class SyncLease extends Table {
  IntColumn get id => integer()();
  TextColumn get owner => text().nullable()();
  IntColumn get expiresAt => integer().withDefault(const Constant(0))();

  @override
  Set<Column> get primaryKey => {id};
}

/// 这台设备上建的分享的完整链接（M10 阶段 7½，2026-12-01 定的，D37）。服务器只存令牌的哈希，完整链接只在创建时
/// 出现一次；记在这里（本地库是加密的），以后打开分享面板还能复制、发送。Web 和别的设备上建的分享这里没有
@DataClassName('ShareLinkRow')
class ShareLinks extends Table {
  /// 分享的 id
  TextColumn get id => text()();
  TextColumn get noteId => text()();

  /// `<规范地址>/s/<id>#<令牌>`
  TextColumn get url => text()();
  IntColumn get expiresAt => integer()();
  IntColumn get createdAt => integer()();

  @override
  Set<Column> get primaryKey => {id};
}

/// 同步过程中要告诉用户的事：生成了冲突副本、另存为新笔记、改动被拒绝等。后台同步时界面不在，先记下来
@DataClassName('SyncNoticeRow')
class SyncNotices extends Table {
  IntColumn get id => integer().autoIncrement()();

  /// 见 [NoticeKind]
  TextColumn get kind => text()();

  /// `note` 或 `folder`
  TextColumn get entity => text().withDefault(const Constant('note'))();

  /// `normal` 或 `vault`。私密笔记本的通知只在私密笔记本里显示，[title] 为空：标题由界面解密后显示
  TextColumn get scope => text().withDefault(const Constant('normal'))();

  /// 相关的条目：冲突副本、另存的新笔记，或被拒绝的那一条
  TextColumn get entityId => text().nullable()();

  /// 发生时笔记的标题（或文件夹的名称），界面里用来说是哪一篇
  TextColumn get title => text()();

  /// 被拒绝时服务端的错误码
  TextColumn get code => text().nullable()();
  IntColumn get createdAt => integer()();
  BoolColumn get seen => boolean().withDefault(const Constant(false))();
}

/// [SyncNotices.kind] 的取值
abstract final class NoticeKind {
  /// 两边都改了正文：本地的改动另存成了冲突副本（entityId 是副本）
  static const conflictCopy = 'conflict_copy';

  /// 笔记已经在别处被彻底删除：本地的改动另存成了新笔记（entityId 是新笔记）
  static const savedAsNew = 'saved_as_new';

  /// 改正文期间笔记在别处进了回收站：改动保存了，笔记在回收站里
  static const trashedElsewhere = 'trashed_elsewhere';

  /// 改动被服务端拒绝（code 是原因）：本地的改动留着，等用户修改后再存或者放弃
  static const rejected = 'rejected';

  /// 附件没传上去（code 是原因：too_large、storage_full、attachment_type_disabled……）。entityId 是附件，
  /// title 是文件名。笔记里的这个附件显示为「附件不可用」
  static const uploadFailed = 'upload_failed';

  /// 私密笔记本在别处重建或删除过，本地属于旧 Vault Key 的私密数据已经清掉（M11）。code 是丢掉的待推送改动的条数
  static const vaultReset = 'vault_reset';

  /// 本地库的密钥永久失效了（比如 Android 12 到 14 去掉锁屏密码时删掉了包住它的密钥），本地库删掉重建、
  /// 从服务端重新同步（M12 阶段 4，D44）。code 是上次关库时还没推上去的改动的条数，不知道时为空
  static const storeReset = 'store_reset';
}

/// 建表之后另外要执行的语句：索引、全文索引和保持它同步的触发器、两张单行表的初始行。
///
/// 全文索引用 FTS5 的 trigram 分词（中文按任意三个字匹配，docs/15-mobile-client.md 第 4.3 节），
/// 建成 contentless-delete 表：只存索引、不另存一份标题和正文，删除和修改按 rowid（笔记的 rid）进行，
/// 不需要给出原来的值。标题在 notes、正文在 note_contents，两张表的触发器都把最新的标题和正文写进去。
const _setupStatements = [
  'CREATE INDEX folders_parent ON folders (parent_id)',
  'CREATE INDEX notes_folder ON notes (folder_id)',
  'CREATE INDEX pending_entity ON pending_mutations (entity_id, seq)',
  'CREATE INDEX notices_entity ON sync_notices (entity_id)',
  "CREATE VIRTUAL TABLE note_fts USING fts5(title, body, content='', contentless_delete=1, tokenize='trigram')",
  '''
CREATE TRIGGER notes_fts_insert AFTER INSERT ON notes BEGIN
  INSERT INTO note_fts (rowid, title, body)
  VALUES (NEW.rid, NEW.title, COALESCE((SELECT markdown FROM note_contents WHERE note_id = NEW.id), ''));
END''',
  '''
CREATE TRIGGER notes_fts_update AFTER UPDATE OF title ON notes BEGIN
  UPDATE note_fts
     SET title = NEW.title, body = COALESCE((SELECT markdown FROM note_contents WHERE note_id = NEW.id), '')
   WHERE rowid = NEW.rid;
END''',
  'CREATE TRIGGER notes_fts_delete AFTER DELETE ON notes BEGIN DELETE FROM note_fts WHERE rowid = OLD.rid; END',
  '''
CREATE TRIGGER contents_fts_insert AFTER INSERT ON note_contents BEGIN
  UPDATE note_fts SET title = (SELECT title FROM notes WHERE id = NEW.note_id), body = NEW.markdown
   WHERE rowid = (SELECT rid FROM notes WHERE id = NEW.note_id);
END''',
  '''
CREATE TRIGGER contents_fts_update AFTER UPDATE OF markdown ON note_contents BEGIN
  UPDATE note_fts SET title = (SELECT title FROM notes WHERE id = NEW.note_id), body = NEW.markdown
   WHERE rowid = (SELECT rid FROM notes WHERE id = NEW.note_id);
END''',
  '''
CREATE TRIGGER contents_fts_delete AFTER DELETE ON note_contents BEGIN
  UPDATE note_fts SET title = (SELECT title FROM notes WHERE id = OLD.note_id), body = ''
   WHERE rowid = (SELECT rid FROM notes WHERE id = OLD.note_id);
END''',
  'INSERT INTO sync_state (id) VALUES (1)',
  'INSERT INTO sync_lease (id) VALUES (1)',
  ..._attachmentSetup,
  ..._shareSetup,
  ..._vaultSetup,
];

/// 分享的链接（M10 阶段 7½）：按笔记查
const _shareSetup = ['CREATE INDEX share_links_note ON share_links (note_id)'];

/// 私密笔记本（M11）。列表在 App 的内存里算，不需要列表索引
const _vaultSetup = [
  'CREATE INDEX vault_folders_parent ON vault_folders (parent_id)',
  'CREATE INDEX vault_notes_folder ON vault_notes (folder_id)',
  'CREATE INDEX pending_scope ON pending_mutations (scope, seq)',
];

/// 附件（M10 阶段 7）：上传用另一份租约（id = 2，前台和后台同一时刻只有一个在传），缓存按最近使用淘汰的索引
const _attachmentSetup = [
  'INSERT INTO sync_lease (id) VALUES (2)',
  'CREATE INDEX attachment_cache_lru ON attachment_cache (pinned, last_used_at)',
  'CREATE INDEX uploads_order ON uploads (created_at, id)',
];

/// 列表查询用的索引（queries.dart，docs/15-mobile-client.md 第 4.1 节）。都是部分索引：列表只看没进回收站的
/// （回收站只看进了的），索引里不放另一半，写入时少维护一些。
///
/// - 笔记列表按置顶分两次查（先置顶的、再其余的），每次按编辑时间或创建时间排：同一个索引正着读是降序、倒着读是升序，
///   不用为升序再建一份。默认的「编辑时间降序」和 Web 完全一样；升序时同一毫秒的两篇按 id 倒序（Web 是正序），可以忽略。
/// - 按标题排要拼音，在 App 里排，只用到前面的筛选列。
/// - 文件夹很少，整张表读出来在 App 里排（按名称排同样要拼音）。
const _listIndexes = [
  'CREATE INDEX notes_list_updated ON notes (pinned, updated_at DESC, id) WHERE deleted_at IS NULL',
  'CREATE INDEX notes_list_created ON notes (pinned, created_at DESC, id) WHERE deleted_at IS NULL',
  'CREATE INDEX notes_folder_updated ON notes (folder_id, pinned, updated_at DESC, id) WHERE deleted_at IS NULL',
  'CREATE INDEX notes_folder_created ON notes (folder_id, pinned, created_at DESC, id) WHERE deleted_at IS NULL',
  'CREATE INDEX notes_trash ON notes (deleted_at DESC, id) WHERE deleted_at IS NOT NULL',
  'CREATE INDEX folders_trash ON folders (deleted_at DESC, id) WHERE deleted_at IS NOT NULL',
];

@DriftDatabase(
  tables: [
    Folders,
    Notes,
    NoteContents,
    Attachments,
    PendingMutations,
    SyncState,
    SyncLease,
    SyncNotices,
    Uploads,
    AttachmentCache,
    ShareLinks,
    VaultFolders,
    VaultNotes,
    VaultContents,
    VaultAttachments,
    OtpItems,
    OtpSeen,
  ],
)
class StoreDatabase extends _$StoreDatabase {
  StoreDatabase(super.executor);

  /// 打开（没有时新建）一个实例的本地库。[key] 是十六进制的随机密钥（[newDatabaseKey]）。
  /// 查询在后台 isolate 里执行，界面线程只做显示（drift 默认如此）。
  factory StoreDatabase.open(File file, {required String key}) {
    if (!_keyPattern.hasMatch(key)) throw ArgumentError('database key must be 64 hex characters');
    return StoreDatabase.openWith(file, key: () async => key);
  }

  /// 同 [StoreDatabase.open]，密钥在每次打开连接时取（[key]）：连接可以暂时关掉（[suspend]）、再打开（[resume]），
  /// 关着的时候内存里不留密钥（M12 阶段 4，D44：手机锁着时本地库关着）。[key] 抛出的异常原样交给打开连接的那个操作
  factory StoreDatabase.openWith(File file, {required Future<String> Function() key}) => StoreDatabase(
    SuspendableExecutor(() async {
      final hex = await key();
      if (!_keyPattern.hasMatch(hex)) throw ArgumentError('database key must be 64 hex characters');
      return NativeDatabase.createInBackground(file, setup: (db) => configure(db, key: hex));
    }),
  );

  static final _keyPattern = RegExp(r'^[0-9a-f]{64}$');

  SuspendableExecutor? get _suspendable => switch (executor) {
    final SuspendableExecutor suspendable => suspendable,
    _ => null,
  };

  /// 连接关着（等手机解锁）
  bool get suspended => _suspendable?.suspended ?? false;

  /// 暂时关掉连接：之后的操作等着，手里正在做的做完就关，密钥随之从内存里去掉
  Future<void> suspend() async => _suspendable?.suspend();

  /// 重新打开连接，等着的操作接着做。打不开时抛出（取密钥时的异常），仍然关着
  Future<void> resume() async => _suspendable?.resume();

  /// 再也打不开了（密钥永久失效）：等着的操作都以 [error] 失败
  void failSuspended(Object error) => _suspendable?.fail(error);

  /// 每个连接打开时的设置。[key] 为 null 时不加密（只在测试里用）。
  ///
  /// 密钥本身是随机的，不需要靠密钥派生的迭代次数防猜测，kdf_iter 设为 1（docs/15-mobile-client.md 第 4.2 节）。
  /// WAL：前台和后台同步的两个连接可以一个读一个写。busy_timeout：另一个连接正在写时等一会儿，不马上报错。
  static void configure(sqlite.Database db, {String? key}) {
    if (key != null) {
      db.execute("PRAGMA cipher = 'chacha20'");
      db.execute('PRAGMA kdf_iter = 1');
      db.execute("PRAGMA key = '$key'");
    }
    db.execute('PRAGMA journal_mode = WAL');
    db.execute('PRAGMA busy_timeout = 10000');
  }

  @override
  int get schemaVersion => 13;

  @override
  MigrationStrategy get migration => MigrationStrategy(
    onCreate: (m) async {
      await m.createAll();
      for (final statement in [..._setupStatements, ..._listIndexes]) {
        await customStatement(statement);
      }
    },
    onUpgrade: (m, from, to) async {
      // 2：列表查询的索引（M10 阶段 5）
      if (from < 2) {
        for (final statement in _listIndexes) {
          await customStatement(statement);
        }
      }
      // 3：推送暂停的原因（M10 阶段 6）
      if (from < 3) await m.addColumn(syncState, syncState.pushPauseReason);
      // 4：附件（M10 阶段 7）。下次同步重新核对 meta，读到附件启用没有、限额是多少
      if (from < 4) {
        await m.addColumn(syncState, syncState.attachmentsEnabled);
        await m.addColumn(syncState, syncState.attachmentMaxBytes);
        await m.addColumn(syncState, syncState.allowVideoUpload);
        await m.createTable(uploads);
        await m.createTable(attachmentCache);
        for (final statement in _attachmentSetup) {
          await customStatement(statement);
        }
        await customStatement('UPDATE sync_state SET meta_checked_at = NULL');
      }
      // 5：分享（M10 阶段 7½）：这台设备上建的分享的链接。下次同步重新核对 meta，读到实例能不能分享
      if (from < 5) {
        await m.addColumn(syncState, syncState.sharesEnabled);
        await m.createTable(shareLinks);
        for (final statement in _shareSetup) {
          await customStatement(statement);
        }
        await customStatement('UPDATE sync_state SET meta_checked_at = NULL');
      }
      // 6：私密笔记本（M11）
      if (from < 6) {
        await m.addColumn(pendingMutations, pendingMutations.scope);
        await m.addColumn(syncNotices, syncNotices.scope);
        await m.addColumn(syncState, syncState.vaultEpoch);
        await m.addColumn(syncState, syncState.vaultCursor);
        await m.addColumn(syncState, syncState.vaultResyncGen);
        await m.addColumn(syncState, syncState.vaultVkId);
        await m.createTable(vaultFolders);
        await m.createTable(vaultNotes);
        await m.createTable(vaultContents);
        await m.createTable(vaultAttachments);
        for (final statement in _vaultSetup) {
          await customStatement(statement);
        }
      }
      // 7：私密附件（M11 阶段 6）：上传队列分作用域，私密的带着密文的元数据和钥匙。第 4 版之前的库在上面
      // 新建 uploads 表时已经是最新的样子，不用再补
      if (from >= 4 && from < 7) {
        await m.addColumn(uploads, uploads.scope);
        await m.addColumn(uploads, uploads.metaEnc);
        await m.addColumn(uploads, uploads.wrappedDek);
        await m.addColumn(uploads, uploads.noncePrefix);
      }
      // 8：附件缓存加密（M12 阶段 5）：普通附件的文件每个一把钥匙；私密附件的本来就是密文，标成 vault、原样放着。
      // 原来的普通附件是明文：没传完的在上传之前就地加密（AttachmentFiles.sealLegacy），其余的删掉
      // （AttachmentFiles.dropLegacy），用到时重新下载。第 4 版之前的库在上面新建表时已经是最新的样子
      if (from >= 4 && from < 8) {
        await m.addColumn(attachmentCache, attachmentCache.scope);
        await m.addColumn(attachmentCache, attachmentCache.fileKey);
        await m.addColumn(attachmentCache, attachmentCache.noncePrefix);
        await customStatement(
          "UPDATE attachment_cache SET scope = 'vault' WHERE id IN (SELECT id FROM vault_attachments) "
          "OR id IN (SELECT id FROM uploads WHERE scope = 'vault')",
        );
      }
      // 9：普通区和私密笔记本之间的移动能接着做（M12 阶段 8）：没做完的那次的记录
      if (from < 9) await m.addColumn(syncState, syncState.zoneMove);
      // 10：验证码器（M13 阶段 6）：条目、见过的最高版本，同步状态里的流
      if (from < 10) {
        await m.createTable(otpItems);
        await m.createTable(otpSeen);
        await m.addColumn(syncState, syncState.otpId);
        await m.addColumn(syncState, syncState.otpCapable);
        await m.addColumn(syncState, syncState.otpEpoch);
        await m.addColumn(syncState, syncState.otpCursor);
        await m.addColumn(syncState, syncState.otpAfter);
        await m.addColumn(syncState, syncState.otpResyncGen);
        // 下次同步重新核对 meta，读到实例支不支持验证码器
        await customStatement('UPDATE sync_state SET meta_checked_at = NULL');
      }
      // 11：见过的最高版本记下密文的摘要（安全审查 A-8）。第 10 版之前的库在上面新建表时已经是最新的样子
      if (from >= 10 && from < 11) await m.addColumn(otpSeen, otpSeen.digest);
      // 12：实例能不能代取外部图片（D50）。下次同步重新核对 meta 就读到
      if (from < 12) {
        await m.addColumn(syncState, syncState.externalImageProxy);
        await customStatement('UPDATE sync_state SET meta_checked_at = NULL');
      }
      // 13：能不能凭恢复密钥设新的二级密码。下次同步重新核对 meta 就读到
      if (from < 13) {
        await m.addColumn(syncState, syncState.vaultPasswordReset);
        await customStatement('UPDATE sync_state SET meta_checked_at = NULL');
      }
    },
  );

  Future<SyncStateRow> readState() => (select(syncState)..where((t) => t.id.equals(1))).getSingle();

  Future<void> writeState(SyncStateCompanion changes) =>
      (update(syncState)..where((t) => t.id.equals(1))).write(changes);
}
