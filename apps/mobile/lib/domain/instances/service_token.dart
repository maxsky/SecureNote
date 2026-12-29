// 改已登记的实例的 Cloudflare Access 服务令牌（docs/15-mobile-client.md 第 3.1 节）：先带着新的值读一次 meta，
// 确认还是同一个实例才写进安全存储；没通过时旧的不动。不用重新登录，本地数据也不动。
// 接口客户端都是用的时候按安全存储里的机密现建的，写进去之后的请求就带新的请求头；当前实例再马上同步一次。
import 'dart:async';

import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../data/instances/instance_store.dart';
import '../sync/sync_controller.dart';
import 'connect_service.dart';
import 'instances_controller.dart';

part 'service_token.g.dart';

/// 换成 [access]，null 是清除。返回探测没通过的原因，成功时返回 null
typedef ServiceTokenUpdater = Future<ProbeFailure?> Function(String instanceId, AccessToken? access);

@Riverpod(keepAlive: true)
ServiceTokenUpdater serviceTokenUpdater(Ref ref) => (instanceId, access) async {
  InstanceRecord record() =>
      ref.read(instancesProvider).byId(instanceId) ?? (throw StateError('the instance was removed'));

  final outcome = await ref.read(connectServiceProvider).probe(record().origin, access: access, expectedId: instanceId);
  if (outcome case ProbeFailed(:final failure)) return failure;
  // 探测的这一会儿被移除了：不能再写它的机密
  record();
  await ref.read(instanceSecretsProvider).saveAccess(instanceId, access);
  if (ref.read(instancesProvider).currentId == instanceId) {
    unawaited(ref.read(syncControllerProvider.notifier).syncNow());
  }
  return null;
};
