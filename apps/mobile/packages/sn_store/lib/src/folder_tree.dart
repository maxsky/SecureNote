// 文件夹树的纯逻辑：哪些还在树上、某一层的子文件夹、「移到…」能选哪里、上移下移之后的排序键。
// 照着 Web 的 apps/web/app/features/folders/core/folder-tree.ts 写，规则一样。
import 'database.dart';
import 'sort_key.dart';

/// 文件夹层级的深度上限，和服务端一致（docs/08-data-model.md 第 12 节）
const maxFolderDepth = 16;

/// 按手动排出来的顺序比较（排序键，一样时按 id）
int compareFoldersBySortKey(FolderRow a, FolderRow b) =>
    compareBySortKey((sortKey: a.sortKey, id: a.id), (sortKey: b.sortKey, id: b.id));

/// 「移到…」能不能放过去
enum MovePlanError {
  /// 放到自己下面
  cycle,

  /// 超过层数上限
  tooDeep,

  /// 文件夹不在了
  unknown,
}

/// 移动之后的上级和排序键；放不过去时 [error] 不为 null
class MovePlan {
  const MovePlan(this.parentId, this.sortKey) : error = null;
  const MovePlan.rejected(MovePlanError this.error) : parentId = null, sortKey = '';

  final String? parentId;
  final String sortKey;
  final MovePlanError? error;
}

/// 调整顺序时要写的一步
typedef ReorderStep = ({String id, String? parentId, String sortKey});

/// 「移到…」里的一项
class MoveTarget {
  const MoveTarget({required this.id, required this.label, required this.depth, required this.disabled});

  /// null 是最外层
  final String? id;
  final String label;

  /// 最外层是 0，它下面的文件夹是 1
  final int depth;
  final bool disabled;
}

/// 还在树上的文件夹（自己和上级都没进回收站）。[compare] 是同一层里怎么排，不传时按手动的顺序
class FolderTree {
  FolderTree(Iterable<FolderRow> all, {int Function(FolderRow a, FolderRow b)? compare})
    : _compare = compare ?? compareFoldersBySortKey {
    final rows = {for (final row in all) row.id: row};
    final alive = <String, bool>{};
    bool isAlive(String id, int depth) {
      if (alive[id] case final known?) return known;
      final row = rows[id]!;
      // 上级不在本地（数据不一致）时当作在根下，不让它消失；成环的坏数据到层数上限的两倍就停
      final parent = row.parentId;
      final result =
          row.deletedAt == null &&
          (parent == null || !rows.containsKey(parent) || (depth < maxFolderDepth * 2 && isAlive(parent, depth + 1)));
      return alive[id] = result;
    }

    for (final row in rows.values) {
      if (isAlive(row.id, 0)) byId[row.id] = row;
    }
    for (final row in byId.values) {
      final parent = row.parentId != null && byId.containsKey(row.parentId) ? row.parentId : null;
      (_children[parent] ??= []).add(row);
    }
    for (final siblings in _children.values) {
      siblings.sort(_compare);
    }
  }

  final int Function(FolderRow a, FolderRow b) _compare;

  /// 还在树上的文件夹
  final byId = <String, FolderRow>{};
  final _children = <String?, List<FolderRow>>{};

  bool contains(String id) => byId.containsKey(id);

  /// 直接的子文件夹，排好序。[parentId] 为 null 是最外层
  List<FolderRow> childrenOf(String? parentId) => _children[parentId] ?? const [];

  /// 从最外层到这个文件夹（含它自己）。不在树上时是空的
  List<FolderRow> pathOf(String id) {
    final path = <FolderRow>[];
    var current = byId[id];
    while (current != null && path.length <= maxFolderDepth * 2) {
      path.insert(0, current);
      current = current.parentId == null ? null : byId[current.parentId];
    }
    return path;
  }

  /// 以它为根的子树有几层（只有它自己是 1）
  int subtreeHeight(String id, [int depth = 0]) {
    if (depth > maxFolderDepth * 2) return 1;
    var below = 0;
    for (final child in childrenOf(id)) {
      final height = subtreeHeight(child.id, depth + 1);
      if (height > below) below = height;
    }
    return 1 + below;
  }

  /// 放进 [parentId] 下面（null 是最外层），排在那一层的最后
  MovePlan planMoveInto(String id, String? parentId) {
    if (!byId.containsKey(id)) return const MovePlan.rejected(MovePlanError.unknown);
    if (parentId != null) {
      if (!byId.containsKey(parentId)) return const MovePlan.rejected(MovePlanError.unknown);
      final path = pathOf(parentId);
      if (path.any((folder) => folder.id == id)) return const MovePlan.rejected(MovePlanError.cycle);
      if (path.length + subtreeHeight(id) > maxFolderDepth) return const MovePlan.rejected(MovePlanError.tooDeep);
    }
    return MovePlan(parentId, sortKeyAtEnd(parentId, excluding: id));
  }

  /// 新建在 [parentId] 下面时能不能建（层数）
  bool canCreateIn(String? parentId) => parentId == null || pathOf(parentId).length < maxFolderDepth;

  /// 排在某一层最后用的排序键。最后要按手动的顺序（排序键）找，不是按界面上的顺序
  String sortKeyAtEnd(String? parentId, {String? excluding}) {
    String? last;
    for (final folder in childrenOf(parentId)) {
      if (folder.id == excluding) continue;
      if (last == null || folder.sortKey.compareTo(last) > 0) last = folder.sortKey;
    }
    return keyBetween(last, null);
  }

  /// 和同一层里上一个（[by] 为 -1）或下一个（1）换位置，要写的变更。按界面上此刻的顺序重新给这一层每个文件夹排序键，
  /// 只写变了的：排序方式不是「手动」时，换完改成「手动」，看到的顺序不跳（Web 拖拽时的做法，planReorder）。
  /// 已经在最上面（最下面）时是空的。
  List<ReorderStep> planShift(String id, int by) {
    final folder = byId[id];
    if (folder == null) return const [];
    final parentId = folder.parentId != null && byId.containsKey(folder.parentId) ? folder.parentId : null;
    final order = [...childrenOf(parentId)];
    final index = order.indexWhere((item) => item.id == id);
    final target = index + by;
    if (index < 0 || target < 0 || target >= order.length) return const [];
    order
      ..removeAt(index)
      ..insert(target, folder);
    final steps = <ReorderStep>[];
    String? previous;
    for (final item in order) {
      final sortKey = keyBetween(previous, null);
      previous = sortKey;
      if (item.sortKey != sortKey) steps.add((id: item.id, parentId: parentId, sortKey: sortKey));
    }
    return steps;
  }

  /// 手动排序时上移下移：只改它自己的排序键，放到相邻的那个前面（后面）。
  /// 两个键相等（两台设备同时插入）插不进中间时，退回 [planShift] 重排这一层
  List<ReorderStep> planShiftManual(String id, int by) {
    final folder = byId[id];
    if (folder == null) return const [];
    final parentId = folder.parentId != null && byId.containsKey(folder.parentId) ? folder.parentId : null;
    final siblings = childrenOf(parentId).where((item) => item.id != id).toList();
    final all = childrenOf(parentId);
    final index = all.indexWhere((item) => item.id == id);
    final neighborIndex = index + by;
    if (index < 0 || neighborIndex < 0 || neighborIndex >= all.length) return const [];
    final neighbor = all[neighborIndex];
    final at = siblings.indexWhere((item) => item.id == neighbor.id);
    final before = by < 0 ? (at > 0 ? siblings[at - 1].sortKey : null) : neighbor.sortKey;
    final after = by < 0 ? neighbor.sortKey : (at + 1 < siblings.length ? siblings[at + 1].sortKey : null);
    if (before != null && after != null && before.compareTo(after) >= 0) return planShift(id, by);
    return [(id: id, parentId: parentId, sortKey: keyBetween(before, after))];
  }

  /// 「移到…」能选的位置：最外层，然后按树的顺序列出所有文件夹。不能选的：它自己下面的（不列）、它现在就在的那一层、
  /// 放进去会超过层数上限的
  List<MoveTarget> moveTargets(String id, String rootLabel) {
    final current = byId[id];
    final targets = [MoveTarget(id: null, label: rootLabel, depth: 0, disabled: current?.parentId == null)];
    void walk(String? parentId, int depth) {
      for (final folder in childrenOf(parentId)) {
        final disabled = folder.id == current?.parentId || planMoveInto(id, folder.id).error != null;
        targets.add(MoveTarget(id: folder.id, label: folder.name, depth: depth, disabled: disabled));
        if (folder.id != id) walk(folder.id, depth + 1);
      }
    }

    walk(null, 1);
    return targets;
  }

  /// 整棵树按界面上的顺序平铺开，最前面是最外层：移动笔记时选，每一项都能选
  List<MoveTarget> flatten(String rootLabel) {
    final targets = [MoveTarget(id: null, label: rootLabel, depth: 0, disabled: false)];
    void walk(String? parentId, int depth) {
      for (final folder in childrenOf(parentId)) {
        targets.add(MoveTarget(id: folder.id, label: folder.name, depth: depth, disabled: false));
        walk(folder.id, depth + 1);
      }
    }

    walk(null, 1);
    return targets;
  }
}
