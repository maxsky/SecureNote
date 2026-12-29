// App 的本地库和同步引擎（docs/15-mobile-client.md 第 4、7 节，docs/09-sync-protocol.md）。纯 Dart：
// Android 和以后的 iOS 共用，电脑上用 dart test 就能测。
library;

export 'src/attachments.dart';
export 'src/database.dart';
export 'src/folder_tree.dart';
export 'src/ids.dart';
export 'src/library.dart';
export 'src/library_writer.dart';
export 'src/ops.dart' show StoreOps;
export 'src/otp_store.dart';
export 'src/queries.dart';
export 'src/records.dart' show MutationKind;
export 'src/sealed_files.dart';
export 'src/share_links.dart';
export 'src/sort_key.dart';
export 'src/suspendable.dart';
export 'src/sync_engine.dart';
export 'src/vault_library.dart';
export 'src/vault_ops.dart';
export 'src/vault_reader.dart';
