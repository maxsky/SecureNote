// 开着的无障碍服务可不可信（docs/15-mobile-client.md 第 6.3 节，2026-11-30 定的）。
//
// 「辅助工具」是对方 App 自己声明的，系统只认声明，所以另看这个服务所属的 App 是怎么装上的，下面任何一种都算来源可信：
// - 手机预装的系统应用；
// - 从 Google Play 或手机厂商自己的商店安装的，而且这个商店本身是预装的（防止有人给自己的 App 起商店的包名）。看系统记下的
//   「发起安装的 App」，安装方改不了；adb 装的是 com.android.shell，手动点安装包装的是系统的安装程序，它们也是预装的，
//   所以一定要对照商店的名单；
// - 签名和已知读屏一致（先放 TalkBack 的两个证书）。
// 声明了辅助工具、来源又不可信的当作冒充，开着时不给「继续」。Android 10、11 读不到声明，认不出冒充。
import '../../core/platform/accessibility.dart';

/// 可信的应用商店：Google Play 和手机厂商自己的商店（要实名、要审核）。和清单里的 `<queries>` 一致
const trustedStores = {
  'com.android.vending',
  'com.huawei.appmarket',
  'com.hihonor.appmarket',
  'com.xiaomi.market',
  'com.heytap.market',
  'com.oppo.market',
  'com.bbk.appstore',
  'com.sec.android.app.samsungapps',
  'com.meizu.mstore',
};

/// 已知读屏的签名证书（SHA-256）：TalkBack，模拟器镜像里预装的那份（CN=TalkBack）和 Google Play 上发布的那份
const knownReaderCerts = {
  '93c9fc6d5af13c4e802dc1caf68f2e00688475b0b28f29487852cc9d550b6f27',
  '7b5ad55180a48a1f30f35377c0f9e5f911bf942fb4cf83eba255a0ebf580beef',
};

/// 来源可信：预装、从可信的商店装的、签名在已知读屏的名单里
bool trustedSource(A11yService service) =>
    service.system ||
    (trustedStores.contains(service.initiator) && service.initiatorSystem == true) ||
    service.certs.any(knownReaderCerts.contains);

/// 可信的辅助工具：声明了辅助工具，来源也可信（TalkBack 这类读屏）
bool trustedTool(A11yService service) => service.tool == true && trustedSource(service);

/// 冒充辅助工具：声明了，来源不可信。开着时不给「继续」
bool impostor(A11yService service) => service.tool == true && !trustedSource(service);

/// 选「继续」之后要不要再验证一次：开着的服务里只要有一个不是可信的辅助工具（无障碍服务能替用户点「继续」）。
/// Android 10、11 读不到声明，开着任何服务都要验证
bool needsVerification(Iterable<A11yService> services) => services.any((service) => !trustedTool(service));
