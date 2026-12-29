// 用当前实例的会话直接调一次接口：同步之外偶尔要问服务端的几件事（改排序方式、回收站保留几天）。
// 离线可写的操作都走本地库和同步，不经过这里。
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';

import '../sync/sync_controller.dart';
import 'instances_controller.dart';

part 'instance_api.g.dart';

/// 没有当前实例，或者要重新登录
class NoSessionException implements Exception {
  const NoSessionException();
}

typedef InstanceApiCall = Future<T> Function<T>(Future<T> Function(SecureNoteApi api) action);

/// 调当前实例的接口。会话失效（401 unauthenticated）时和同步一样标记要重新登录，再把异常抛给调用的地方。
/// 密码不对（再次验证、解锁私密笔记本时的 401 invalid_credentials）不算会话失效
@Riverpod(keepAlive: true)
InstanceApiCall instanceApi(Ref ref) => <T>(Future<T> Function(SecureNoteApi api) action) async {
  final record = ref.read(instancesProvider).current;
  if (record == null || record.needsLogin) throw const NoSessionException();
  final secrets = await ref.read(instanceSecretsProvider).load(record.id);
  final token = secrets.sessionToken;
  if (token == null) throw const NoSessionException();
  final client = ApiClient(
    baseUrl: record.origin,
    token: token,
    accessHeaders: secrets.accessHeaders,
    adapter: ref.read(httpAdapterProvider),
  );
  try {
    return await client.call(action);
  } on ApiException catch (error) {
    if (error.kind == ApiFailureKind.unauthenticated) {
      await ref.read(instancesProvider.notifier).markNeedsLogin(record.id);
    }
    rethrow;
  } finally {
    client.close();
  }
};

/// 打开当前实例的接口客户端：上传、下载附件要用 [ApiClient] 本身（流式的读写）。用完要 close。
/// 没有当前实例、要重新登录时返回 null；请求收到 401 时和同步一样标记要重新登录
typedef InstanceClientOpener = Future<ApiClient?> Function();

@Riverpod(keepAlive: true)
InstanceClientOpener instanceClient(Ref ref) => () async {
  final record = ref.read(instancesProvider).current;
  if (record == null || record.needsLogin) return null;
  final secrets = await ref.read(instanceSecretsProvider).load(record.id);
  final token = secrets.sessionToken;
  if (token == null) return null;
  return ApiClient(
    baseUrl: record.origin,
    token: token,
    accessHeaders: secrets.accessHeaders,
    adapter: ref.read(httpAdapterProvider),
    onUnauthenticated: (_) => ref.read(instancesProvider.notifier).markNeedsLogin(record.id),
  );
};
