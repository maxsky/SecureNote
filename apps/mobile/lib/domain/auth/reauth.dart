// 再次验证主密码（docs/07-auth.md 第 6 节）：创建私密笔记本、删除全部备份这类操作，服务端要求最近 5 分钟内验证过。
// 和 Web 的 settings/core/reauth.ts 一样「先直接做，服务端说要再次验证时才问」：刚登录不久的，不会被多问一次。
// 验证用登录时的那一套：取认证参数，在本机派生登录认证值，交给 POST /auth/reauth。主密码不离开这台手机。
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;

import '../instances/instance_api.dart';
import '../instances/instances_controller.dart';

part 'reauth.g.dart';

/// 用户在再次验证的对话框里取消了
class ReauthCancelled implements Exception {
  const ReauthCancelled();
}

/// 服务端给的派生参数低于下限（可能被篡改过）：不派生，不提交
class ReauthBadKdf implements Exception {
  const ReauthBadKdf();
}

/// 执行一个可能需要再次验证的操作：服务端回 `reauth_required` 时调 [prompt]（弹主密码框，验证成功返回 true），
/// 再做一次。别的错误原样抛出；用户取消时抛出 [ReauthCancelled]
Future<T> withReauth<T>(Future<T> Function() action, Future<bool> Function() prompt) async {
  try {
    return await action();
  } on ApiException catch (error) {
    if (error.code != 'reauth_required') rethrow;
  }
  if (!await prompt()) throw const ReauthCancelled();
  return action();
}

typedef MasterPasswordVerifier = Future<void> Function(String password);

/// 用主密码向服务端再次验证。密码不对时抛出 401 invalid_credentials 的 [ApiException]
@Riverpod(keepAlive: true)
MasterPasswordVerifier masterPasswordVerifier(Ref ref) => (password) async {
  final call = ref.read(instanceApiProvider);
  final params = await call((api) => api.auth.getAuthParams());
  final kdf = sc.KdfParams.fromJson(params.kdf.toJson());
  try {
    kdf.check();
  } on sc.KdfError {
    throw const ReauthBadKdf();
  }
  final auth = await ref.read(connectServiceProvider).deriveLoginAuth(password, params.salt, kdf);
  await call((api) => api.auth.reauthenticate(body: ReauthRequest(loginAuth: auth)));
};
