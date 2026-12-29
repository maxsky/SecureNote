// 对本机起的真实实例跑的测试共用的（test/real_instance_test.dart、test/joint/）：实例的地址、主密码、登录、用二级密码解锁。
// 实例用 apps/mobile/tool/test-instance.ts 起，地址放在环境变量 SN_BASE_URL 里；没有时这些测试跳过（CI 里另有工作流起实例）。
import 'dart:io';

import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_crypto/vault_items.dart' show VaultKeyring;

/// 和 tool/test-instance.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';

/// 测试里建的私密笔记本的二级密码
const vaultPassword = 'sn_store real test 二级密码';

final baseUrl = Platform.environment['SN_BASE_URL'];

/// 用主密码登录（client: app），返回会话令牌。登录每分钟最多 5 次（RL_AUTH）：令牌按实例地址和设备名存在临时目录里，
/// 还能用就接着用；碰上限流就等服务端说的时间再试
Future<String> login(String deviceName) async {
  final cache = File(
    '${Directory.systemTemp.path}/securenote-test-session-'
    '${Uri.parse(baseUrl!).port}-${deviceName.replaceAll(RegExp(r'[^A-Za-z0-9]+'), '_')}.token',
  );
  if (cache.existsSync()) {
    final token = cache.readAsStringSync().trim();
    final client = ApiClient(baseUrl: baseUrl!, token: token);
    try {
      await client.call((api) => api.sync.getSyncHead());
      return token;
    } on ApiException {
      // 实例是新起的、会话过期了：重新登录
    } finally {
      client.close();
    }
  }
  final client = ApiClient(baseUrl: baseUrl!);
  try {
    final params = await client.call((api) => api.auth.getAuthParams());
    final crypto = await sc.SnCrypto.init();
    final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
    for (var attempt = 0; ; attempt++) {
      try {
        final grant = await client.call(
          (api) => api.auth.login(
            body: LoginRequest(loginAuth: auth, deviceName: deviceName, client: ClientKind.app),
          ),
        );
        cache.writeAsStringSync(grant.token!);
        return grant.token!;
      } on ApiException catch (error) {
        if (error.code != 'rate_limited' || attempt >= 3) rethrow;
        final wait = (error.details['retry_after'] as num?)?.toInt() ?? 60;
        await Future<void>.delayed(Duration(seconds: wait + 1));
      }
    }
  } finally {
    client.close();
  }
}

/// 用二级密码解锁，返回解出的 Vault Key
Future<VaultKeyring> unlockVault(
  ApiClient client,
  sc.SnCrypto crypto,
  String instanceId, {
  String password = vaultPassword,
}) async {
  final status = await client.call((api) => api.vault.getVault());
  final params = status.params!;
  final keys = await crypto.deriveVaultPasswordKeys(
    password,
    params.kdfSalt,
    sc.KdfParams.fromJson(params.kdf.toJson()),
  );
  final grant = await client.call(
    (api) => api.vault.unlockVault(
      body: VaultUnlockRequest(method: VaultUnlockRequestMethod.password, auth: keys.auth),
    ),
  );
  final vk = crypto.unwrapVaultKey(
    keys.kek,
    sc.fromBase64Url(grant.keyslot.wrappedVk),
    instanceId: instanceId,
    vkId: grant.vkId,
    slotId: grant.keyslot.id,
  );
  return VaultKeyring(crypto, instanceId: instanceId, vkId: grant.vkId, vaultKey: vk);
}
