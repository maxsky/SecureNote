// 路由现在的样子里有没有某种地址。用 push 打开的页面不在 uri 里，在 matches 里（在标签的分支里 push 的，嵌在分支的
// 匹配里面），所以一层层往里找。私密页面的保护（vault_screen.dart）、上锁时回到解锁页（router.dart）、笔记标签里开着
// 私密笔记本没有（main_shell.dart）都用它。
import 'package:go_router/go_router.dart';

/// [config] 里有没有地址满足 [test] 的页面（含用 push 打开的）
bool anyRouteMatch(RouteMatchList config, bool Function(String path) test) =>
    test(config.uri.path) || _any(config.matches, test);

/// 标签分支（ShellRouteMatch）自己的 matchedLocation 不算：它是匹配时的地址，返回（pop）之后不跟着变，
/// 从 go('/vault') 进去的私密笔记本退回首页后它还是 /vault。只看它里面的页面
bool _any(List<RouteMatchBase> matches, bool Function(String path) test) => matches.any(
  (match) => switch (match) {
    ShellRouteMatch() => _any(match.matches, test),
    ImperativeRouteMatch() => test(match.matchedLocation) || anyRouteMatch(match.matches, test),
    _ => test(match.matchedLocation),
  },
);

/// 私密笔记本的页面：/vault（创建向导、解锁页、首页）和它下面的
bool isVaultNotebookPath(String path) => path == '/vault' || path.startsWith('/vault/');

/// 私密笔记本里往下一层的页面（文件夹、回收站、搜索、私密笔记页）：上着锁时不能待在这里，回到 /vault
bool isVaultInnerPath(String path) => path.startsWith('/vault/');
