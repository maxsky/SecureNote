// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'database.dart';

// ignore_for_file: type=lint
class $FoldersTable extends Folders with TableInfo<$FoldersTable, FolderRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $FoldersTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _parentIdMeta = const VerificationMeta('parentId');
  @override
  late final GeneratedColumn<String> parentId = GeneratedColumn<String>(
    'parent_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sortKeyMeta = const VerificationMeta('sortKey');
  @override
  late final GeneratedColumn<String> sortKey = GeneratedColumn<String>(
    'sort_key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta('createdAt');
  @override
  late final GeneratedColumn<int> createdAt = GeneratedColumn<int>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta('updatedAt');
  @override
  late final GeneratedColumn<int> updatedAt = GeneratedColumn<int>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _deletedAtMeta = const VerificationMeta('deletedAt');
  @override
  late final GeneratedColumn<int> deletedAt = GeneratedColumn<int>(
    'deleted_at',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _changeSeqMeta = const VerificationMeta('changeSeq');
  @override
  late final GeneratedColumn<int> changeSeq = GeneratedColumn<int>(
    'change_seq',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _serverMeta = const VerificationMeta('server');
  @override
  late final GeneratedColumn<String> server = GeneratedColumn<String>(
    'server',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _seenGenMeta = const VerificationMeta('seenGen');
  @override
  late final GeneratedColumn<int> seenGen = GeneratedColumn<int>(
    'seen_gen',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    parentId,
    name,
    sortKey,
    createdAt,
    updatedAt,
    deletedAt,
    changeSeq,
    server,
    seenGen,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'folders';
  @override
  VerificationContext validateIntegrity(Insertable<FolderRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('parent_id')) {
      context.handle(_parentIdMeta, parentId.isAcceptableOrUnknown(data['parent_id']!, _parentIdMeta));
    }
    if (data.containsKey('name')) {
      context.handle(_nameMeta, name.isAcceptableOrUnknown(data['name']!, _nameMeta));
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('sort_key')) {
      context.handle(_sortKeyMeta, sortKey.isAcceptableOrUnknown(data['sort_key']!, _sortKeyMeta));
    } else if (isInserting) {
      context.missing(_sortKeyMeta);
    }
    if (data.containsKey('created_at')) {
      context.handle(_createdAtMeta, createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta));
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(_updatedAtMeta, updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta));
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('deleted_at')) {
      context.handle(_deletedAtMeta, deletedAt.isAcceptableOrUnknown(data['deleted_at']!, _deletedAtMeta));
    }
    if (data.containsKey('change_seq')) {
      context.handle(_changeSeqMeta, changeSeq.isAcceptableOrUnknown(data['change_seq']!, _changeSeqMeta));
    }
    if (data.containsKey('server')) {
      context.handle(_serverMeta, server.isAcceptableOrUnknown(data['server']!, _serverMeta));
    }
    if (data.containsKey('seen_gen')) {
      context.handle(_seenGenMeta, seenGen.isAcceptableOrUnknown(data['seen_gen']!, _seenGenMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  FolderRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return FolderRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}id'])!,
      parentId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}parent_id']),
      name: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}name'])!,
      sortKey: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}sort_key'])!,
      createdAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}created_at'])!,
      updatedAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}updated_at'])!,
      deletedAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}deleted_at']),
      changeSeq: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}change_seq'])!,
      server: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}server']),
      seenGen: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}seen_gen'])!,
    );
  }

  @override
  $FoldersTable createAlias(String alias) {
    return $FoldersTable(attachedDatabase, alias);
  }
}

class FolderRow extends DataClass implements Insertable<FolderRow> {
  final String id;
  final String? parentId;
  final String name;
  final String sortKey;
  final int createdAt;
  final int updatedAt;
  final int? deletedAt;

  /// 服务端的同步序号；本地新建、还没推上去时为 0
  final int changeSeq;

  /// 服务端最近一次给出的状态（接口里 Folder 的 JSON）。本地新建、还没推上去时为 null
  final String? server;

  /// 全量重同步时拉到它就记下这一轮的编号，拉完后编号不对的就是服务端已经没有的（第 8.3 节）
  final int seenGen;
  const FolderRow({
    required this.id,
    this.parentId,
    required this.name,
    required this.sortKey,
    required this.createdAt,
    required this.updatedAt,
    this.deletedAt,
    required this.changeSeq,
    this.server,
    required this.seenGen,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    if (!nullToAbsent || parentId != null) {
      map['parent_id'] = Variable<String>(parentId);
    }
    map['name'] = Variable<String>(name);
    map['sort_key'] = Variable<String>(sortKey);
    map['created_at'] = Variable<int>(createdAt);
    map['updated_at'] = Variable<int>(updatedAt);
    if (!nullToAbsent || deletedAt != null) {
      map['deleted_at'] = Variable<int>(deletedAt);
    }
    map['change_seq'] = Variable<int>(changeSeq);
    if (!nullToAbsent || server != null) {
      map['server'] = Variable<String>(server);
    }
    map['seen_gen'] = Variable<int>(seenGen);
    return map;
  }

  FoldersCompanion toCompanion(bool nullToAbsent) {
    return FoldersCompanion(
      id: Value(id),
      parentId: parentId == null && nullToAbsent ? const Value.absent() : Value(parentId),
      name: Value(name),
      sortKey: Value(sortKey),
      createdAt: Value(createdAt),
      updatedAt: Value(updatedAt),
      deletedAt: deletedAt == null && nullToAbsent ? const Value.absent() : Value(deletedAt),
      changeSeq: Value(changeSeq),
      server: server == null && nullToAbsent ? const Value.absent() : Value(server),
      seenGen: Value(seenGen),
    );
  }

  factory FolderRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return FolderRow(
      id: serializer.fromJson<String>(json['id']),
      parentId: serializer.fromJson<String?>(json['parentId']),
      name: serializer.fromJson<String>(json['name']),
      sortKey: serializer.fromJson<String>(json['sortKey']),
      createdAt: serializer.fromJson<int>(json['createdAt']),
      updatedAt: serializer.fromJson<int>(json['updatedAt']),
      deletedAt: serializer.fromJson<int?>(json['deletedAt']),
      changeSeq: serializer.fromJson<int>(json['changeSeq']),
      server: serializer.fromJson<String?>(json['server']),
      seenGen: serializer.fromJson<int>(json['seenGen']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'parentId': serializer.toJson<String?>(parentId),
      'name': serializer.toJson<String>(name),
      'sortKey': serializer.toJson<String>(sortKey),
      'createdAt': serializer.toJson<int>(createdAt),
      'updatedAt': serializer.toJson<int>(updatedAt),
      'deletedAt': serializer.toJson<int?>(deletedAt),
      'changeSeq': serializer.toJson<int>(changeSeq),
      'server': serializer.toJson<String?>(server),
      'seenGen': serializer.toJson<int>(seenGen),
    };
  }

  FolderRow copyWith({
    String? id,
    Value<String?> parentId = const Value.absent(),
    String? name,
    String? sortKey,
    int? createdAt,
    int? updatedAt,
    Value<int?> deletedAt = const Value.absent(),
    int? changeSeq,
    Value<String?> server = const Value.absent(),
    int? seenGen,
  }) => FolderRow(
    id: id ?? this.id,
    parentId: parentId.present ? parentId.value : this.parentId,
    name: name ?? this.name,
    sortKey: sortKey ?? this.sortKey,
    createdAt: createdAt ?? this.createdAt,
    updatedAt: updatedAt ?? this.updatedAt,
    deletedAt: deletedAt.present ? deletedAt.value : this.deletedAt,
    changeSeq: changeSeq ?? this.changeSeq,
    server: server.present ? server.value : this.server,
    seenGen: seenGen ?? this.seenGen,
  );
  FolderRow copyWithCompanion(FoldersCompanion data) {
    return FolderRow(
      id: data.id.present ? data.id.value : this.id,
      parentId: data.parentId.present ? data.parentId.value : this.parentId,
      name: data.name.present ? data.name.value : this.name,
      sortKey: data.sortKey.present ? data.sortKey.value : this.sortKey,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      deletedAt: data.deletedAt.present ? data.deletedAt.value : this.deletedAt,
      changeSeq: data.changeSeq.present ? data.changeSeq.value : this.changeSeq,
      server: data.server.present ? data.server.value : this.server,
      seenGen: data.seenGen.present ? data.seenGen.value : this.seenGen,
    );
  }

  @override
  String toString() {
    return (StringBuffer('FolderRow(')
          ..write('id: $id, ')
          ..write('parentId: $parentId, ')
          ..write('name: $name, ')
          ..write('sortKey: $sortKey, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('deletedAt: $deletedAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('server: $server, ')
          ..write('seenGen: $seenGen')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(id, parentId, name, sortKey, createdAt, updatedAt, deletedAt, changeSeq, server, seenGen);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is FolderRow &&
          other.id == this.id &&
          other.parentId == this.parentId &&
          other.name == this.name &&
          other.sortKey == this.sortKey &&
          other.createdAt == this.createdAt &&
          other.updatedAt == this.updatedAt &&
          other.deletedAt == this.deletedAt &&
          other.changeSeq == this.changeSeq &&
          other.server == this.server &&
          other.seenGen == this.seenGen);
}

class FoldersCompanion extends UpdateCompanion<FolderRow> {
  final Value<String> id;
  final Value<String?> parentId;
  final Value<String> name;
  final Value<String> sortKey;
  final Value<int> createdAt;
  final Value<int> updatedAt;
  final Value<int?> deletedAt;
  final Value<int> changeSeq;
  final Value<String?> server;
  final Value<int> seenGen;
  final Value<int> rowid;
  const FoldersCompanion({
    this.id = const Value.absent(),
    this.parentId = const Value.absent(),
    this.name = const Value.absent(),
    this.sortKey = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.deletedAt = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.server = const Value.absent(),
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  FoldersCompanion.insert({
    required String id,
    this.parentId = const Value.absent(),
    required String name,
    required String sortKey,
    required int createdAt,
    required int updatedAt,
    this.deletedAt = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.server = const Value.absent(),
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       name = Value(name),
       sortKey = Value(sortKey),
       createdAt = Value(createdAt),
       updatedAt = Value(updatedAt);
  static Insertable<FolderRow> custom({
    Expression<String>? id,
    Expression<String>? parentId,
    Expression<String>? name,
    Expression<String>? sortKey,
    Expression<int>? createdAt,
    Expression<int>? updatedAt,
    Expression<int>? deletedAt,
    Expression<int>? changeSeq,
    Expression<String>? server,
    Expression<int>? seenGen,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (parentId != null) 'parent_id': parentId,
      if (name != null) 'name': name,
      if (sortKey != null) 'sort_key': sortKey,
      if (createdAt != null) 'created_at': createdAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (deletedAt != null) 'deleted_at': deletedAt,
      if (changeSeq != null) 'change_seq': changeSeq,
      if (server != null) 'server': server,
      if (seenGen != null) 'seen_gen': seenGen,
      if (rowid != null) 'rowid': rowid,
    });
  }

  FoldersCompanion copyWith({
    Value<String>? id,
    Value<String?>? parentId,
    Value<String>? name,
    Value<String>? sortKey,
    Value<int>? createdAt,
    Value<int>? updatedAt,
    Value<int?>? deletedAt,
    Value<int>? changeSeq,
    Value<String?>? server,
    Value<int>? seenGen,
    Value<int>? rowid,
  }) {
    return FoldersCompanion(
      id: id ?? this.id,
      parentId: parentId ?? this.parentId,
      name: name ?? this.name,
      sortKey: sortKey ?? this.sortKey,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      deletedAt: deletedAt ?? this.deletedAt,
      changeSeq: changeSeq ?? this.changeSeq,
      server: server ?? this.server,
      seenGen: seenGen ?? this.seenGen,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (parentId.present) {
      map['parent_id'] = Variable<String>(parentId.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (sortKey.present) {
      map['sort_key'] = Variable<String>(sortKey.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<int>(createdAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<int>(updatedAt.value);
    }
    if (deletedAt.present) {
      map['deleted_at'] = Variable<int>(deletedAt.value);
    }
    if (changeSeq.present) {
      map['change_seq'] = Variable<int>(changeSeq.value);
    }
    if (server.present) {
      map['server'] = Variable<String>(server.value);
    }
    if (seenGen.present) {
      map['seen_gen'] = Variable<int>(seenGen.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('FoldersCompanion(')
          ..write('id: $id, ')
          ..write('parentId: $parentId, ')
          ..write('name: $name, ')
          ..write('sortKey: $sortKey, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('deletedAt: $deletedAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('server: $server, ')
          ..write('seenGen: $seenGen, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $NotesTable extends Notes with TableInfo<$NotesTable, NoteRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $NotesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _ridMeta = const VerificationMeta('rid');
  @override
  late final GeneratedColumn<int> rid = GeneratedColumn<int>(
    'rid',
    aliasedName,
    false,
    hasAutoIncrement: true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('PRIMARY KEY AUTOINCREMENT'),
  );
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways('UNIQUE'),
  );
  static const VerificationMeta _folderIdMeta = const VerificationMeta('folderId');
  @override
  late final GeneratedColumn<String> folderId = GeneratedColumn<String>(
    'folder_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _titleMeta = const VerificationMeta('title');
  @override
  late final GeneratedColumn<String> title = GeneratedColumn<String>(
    'title',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _excerptMeta = const VerificationMeta('excerpt');
  @override
  late final GeneratedColumn<String> excerpt = GeneratedColumn<String>(
    'excerpt',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _formatMeta = const VerificationMeta('format');
  @override
  late final GeneratedColumn<String> format = GeneratedColumn<String>(
    'format',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _pinnedMeta = const VerificationMeta('pinned');
  @override
  late final GeneratedColumn<bool> pinned = GeneratedColumn<bool>(
    'pinned',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("pinned" IN (0, 1))'),
  );
  static const VerificationMeta _schemaVersionMeta = const VerificationMeta('schemaVersion');
  @override
  late final GeneratedColumn<int> schemaVersion = GeneratedColumn<int>(
    'schema_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _contentVersionMeta = const VerificationMeta('contentVersion');
  @override
  late final GeneratedColumn<int> contentVersion = GeneratedColumn<int>(
    'content_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _contentSizeMeta = const VerificationMeta('contentSize');
  @override
  late final GeneratedColumn<int> contentSize = GeneratedColumn<int>(
    'content_size',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta('createdAt');
  @override
  late final GeneratedColumn<int> createdAt = GeneratedColumn<int>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta('updatedAt');
  @override
  late final GeneratedColumn<int> updatedAt = GeneratedColumn<int>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _deletedAtMeta = const VerificationMeta('deletedAt');
  @override
  late final GeneratedColumn<int> deletedAt = GeneratedColumn<int>(
    'deleted_at',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _changeSeqMeta = const VerificationMeta('changeSeq');
  @override
  late final GeneratedColumn<int> changeSeq = GeneratedColumn<int>(
    'change_seq',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _serverMeta = const VerificationMeta('server');
  @override
  late final GeneratedColumn<String> server = GeneratedColumn<String>(
    'server',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _seenGenMeta = const VerificationMeta('seenGen');
  @override
  late final GeneratedColumn<int> seenGen = GeneratedColumn<int>(
    'seen_gen',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  @override
  List<GeneratedColumn> get $columns => [
    rid,
    id,
    folderId,
    title,
    excerpt,
    format,
    pinned,
    schemaVersion,
    contentVersion,
    contentSize,
    createdAt,
    updatedAt,
    deletedAt,
    changeSeq,
    server,
    seenGen,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'notes';
  @override
  VerificationContext validateIntegrity(Insertable<NoteRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('rid')) {
      context.handle(_ridMeta, rid.isAcceptableOrUnknown(data['rid']!, _ridMeta));
    }
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('folder_id')) {
      context.handle(_folderIdMeta, folderId.isAcceptableOrUnknown(data['folder_id']!, _folderIdMeta));
    }
    if (data.containsKey('title')) {
      context.handle(_titleMeta, title.isAcceptableOrUnknown(data['title']!, _titleMeta));
    } else if (isInserting) {
      context.missing(_titleMeta);
    }
    if (data.containsKey('excerpt')) {
      context.handle(_excerptMeta, excerpt.isAcceptableOrUnknown(data['excerpt']!, _excerptMeta));
    } else if (isInserting) {
      context.missing(_excerptMeta);
    }
    if (data.containsKey('format')) {
      context.handle(_formatMeta, format.isAcceptableOrUnknown(data['format']!, _formatMeta));
    } else if (isInserting) {
      context.missing(_formatMeta);
    }
    if (data.containsKey('pinned')) {
      context.handle(_pinnedMeta, pinned.isAcceptableOrUnknown(data['pinned']!, _pinnedMeta));
    } else if (isInserting) {
      context.missing(_pinnedMeta);
    }
    if (data.containsKey('schema_version')) {
      context.handle(
        _schemaVersionMeta,
        schemaVersion.isAcceptableOrUnknown(data['schema_version']!, _schemaVersionMeta),
      );
    } else if (isInserting) {
      context.missing(_schemaVersionMeta);
    }
    if (data.containsKey('content_version')) {
      context.handle(
        _contentVersionMeta,
        contentVersion.isAcceptableOrUnknown(data['content_version']!, _contentVersionMeta),
      );
    }
    if (data.containsKey('content_size')) {
      context.handle(_contentSizeMeta, contentSize.isAcceptableOrUnknown(data['content_size']!, _contentSizeMeta));
    }
    if (data.containsKey('created_at')) {
      context.handle(_createdAtMeta, createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta));
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(_updatedAtMeta, updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta));
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('deleted_at')) {
      context.handle(_deletedAtMeta, deletedAt.isAcceptableOrUnknown(data['deleted_at']!, _deletedAtMeta));
    }
    if (data.containsKey('change_seq')) {
      context.handle(_changeSeqMeta, changeSeq.isAcceptableOrUnknown(data['change_seq']!, _changeSeqMeta));
    }
    if (data.containsKey('server')) {
      context.handle(_serverMeta, server.isAcceptableOrUnknown(data['server']!, _serverMeta));
    }
    if (data.containsKey('seen_gen')) {
      context.handle(_seenGenMeta, seenGen.isAcceptableOrUnknown(data['seen_gen']!, _seenGenMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {rid};
  @override
  NoteRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return NoteRow(
      rid: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}rid'])!,
      id: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}id'])!,
      folderId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}folder_id']),
      title: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}title'])!,
      excerpt: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}excerpt'])!,
      format: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}format'])!,
      pinned: attachedDatabase.typeMapping.read(DriftSqlType.bool, data['${effectivePrefix}pinned'])!,
      schemaVersion: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}schema_version'])!,
      contentVersion: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}content_version'])!,
      contentSize: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}content_size'])!,
      createdAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}created_at'])!,
      updatedAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}updated_at'])!,
      deletedAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}deleted_at']),
      changeSeq: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}change_seq'])!,
      server: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}server']),
      seenGen: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}seen_gen'])!,
    );
  }

  @override
  $NotesTable createAlias(String alias) {
    return $NotesTable(attachedDatabase, alias);
  }
}

class NoteRow extends DataClass implements Insertable<NoteRow> {
  /// 显式的整数主键：全文索引按它关联。不能靠 SQLite 隐式的 rowid，VACUUM 之后会变
  final int rid;
  final String id;
  final String? folderId;
  final String title;
  final String excerpt;
  final String format;
  final bool pinned;
  final int schemaVersion;

  /// 服务端最新的正文版本（不含本地没推上去的修改）。本地正文基于哪个版本见 [NoteContents.baseVersion]
  final int contentVersion;
  final int contentSize;
  final int createdAt;
  final int updatedAt;
  final int? deletedAt;
  final int changeSeq;

  /// 服务端最近一次给出的元数据（接口里 Note 的 JSON）。本地新建、还没推上去时为 null
  final String? server;
  final int seenGen;
  const NoteRow({
    required this.rid,
    required this.id,
    this.folderId,
    required this.title,
    required this.excerpt,
    required this.format,
    required this.pinned,
    required this.schemaVersion,
    required this.contentVersion,
    required this.contentSize,
    required this.createdAt,
    required this.updatedAt,
    this.deletedAt,
    required this.changeSeq,
    this.server,
    required this.seenGen,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['rid'] = Variable<int>(rid);
    map['id'] = Variable<String>(id);
    if (!nullToAbsent || folderId != null) {
      map['folder_id'] = Variable<String>(folderId);
    }
    map['title'] = Variable<String>(title);
    map['excerpt'] = Variable<String>(excerpt);
    map['format'] = Variable<String>(format);
    map['pinned'] = Variable<bool>(pinned);
    map['schema_version'] = Variable<int>(schemaVersion);
    map['content_version'] = Variable<int>(contentVersion);
    map['content_size'] = Variable<int>(contentSize);
    map['created_at'] = Variable<int>(createdAt);
    map['updated_at'] = Variable<int>(updatedAt);
    if (!nullToAbsent || deletedAt != null) {
      map['deleted_at'] = Variable<int>(deletedAt);
    }
    map['change_seq'] = Variable<int>(changeSeq);
    if (!nullToAbsent || server != null) {
      map['server'] = Variable<String>(server);
    }
    map['seen_gen'] = Variable<int>(seenGen);
    return map;
  }

  NotesCompanion toCompanion(bool nullToAbsent) {
    return NotesCompanion(
      rid: Value(rid),
      id: Value(id),
      folderId: folderId == null && nullToAbsent ? const Value.absent() : Value(folderId),
      title: Value(title),
      excerpt: Value(excerpt),
      format: Value(format),
      pinned: Value(pinned),
      schemaVersion: Value(schemaVersion),
      contentVersion: Value(contentVersion),
      contentSize: Value(contentSize),
      createdAt: Value(createdAt),
      updatedAt: Value(updatedAt),
      deletedAt: deletedAt == null && nullToAbsent ? const Value.absent() : Value(deletedAt),
      changeSeq: Value(changeSeq),
      server: server == null && nullToAbsent ? const Value.absent() : Value(server),
      seenGen: Value(seenGen),
    );
  }

  factory NoteRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return NoteRow(
      rid: serializer.fromJson<int>(json['rid']),
      id: serializer.fromJson<String>(json['id']),
      folderId: serializer.fromJson<String?>(json['folderId']),
      title: serializer.fromJson<String>(json['title']),
      excerpt: serializer.fromJson<String>(json['excerpt']),
      format: serializer.fromJson<String>(json['format']),
      pinned: serializer.fromJson<bool>(json['pinned']),
      schemaVersion: serializer.fromJson<int>(json['schemaVersion']),
      contentVersion: serializer.fromJson<int>(json['contentVersion']),
      contentSize: serializer.fromJson<int>(json['contentSize']),
      createdAt: serializer.fromJson<int>(json['createdAt']),
      updatedAt: serializer.fromJson<int>(json['updatedAt']),
      deletedAt: serializer.fromJson<int?>(json['deletedAt']),
      changeSeq: serializer.fromJson<int>(json['changeSeq']),
      server: serializer.fromJson<String?>(json['server']),
      seenGen: serializer.fromJson<int>(json['seenGen']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'rid': serializer.toJson<int>(rid),
      'id': serializer.toJson<String>(id),
      'folderId': serializer.toJson<String?>(folderId),
      'title': serializer.toJson<String>(title),
      'excerpt': serializer.toJson<String>(excerpt),
      'format': serializer.toJson<String>(format),
      'pinned': serializer.toJson<bool>(pinned),
      'schemaVersion': serializer.toJson<int>(schemaVersion),
      'contentVersion': serializer.toJson<int>(contentVersion),
      'contentSize': serializer.toJson<int>(contentSize),
      'createdAt': serializer.toJson<int>(createdAt),
      'updatedAt': serializer.toJson<int>(updatedAt),
      'deletedAt': serializer.toJson<int?>(deletedAt),
      'changeSeq': serializer.toJson<int>(changeSeq),
      'server': serializer.toJson<String?>(server),
      'seenGen': serializer.toJson<int>(seenGen),
    };
  }

  NoteRow copyWith({
    int? rid,
    String? id,
    Value<String?> folderId = const Value.absent(),
    String? title,
    String? excerpt,
    String? format,
    bool? pinned,
    int? schemaVersion,
    int? contentVersion,
    int? contentSize,
    int? createdAt,
    int? updatedAt,
    Value<int?> deletedAt = const Value.absent(),
    int? changeSeq,
    Value<String?> server = const Value.absent(),
    int? seenGen,
  }) => NoteRow(
    rid: rid ?? this.rid,
    id: id ?? this.id,
    folderId: folderId.present ? folderId.value : this.folderId,
    title: title ?? this.title,
    excerpt: excerpt ?? this.excerpt,
    format: format ?? this.format,
    pinned: pinned ?? this.pinned,
    schemaVersion: schemaVersion ?? this.schemaVersion,
    contentVersion: contentVersion ?? this.contentVersion,
    contentSize: contentSize ?? this.contentSize,
    createdAt: createdAt ?? this.createdAt,
    updatedAt: updatedAt ?? this.updatedAt,
    deletedAt: deletedAt.present ? deletedAt.value : this.deletedAt,
    changeSeq: changeSeq ?? this.changeSeq,
    server: server.present ? server.value : this.server,
    seenGen: seenGen ?? this.seenGen,
  );
  NoteRow copyWithCompanion(NotesCompanion data) {
    return NoteRow(
      rid: data.rid.present ? data.rid.value : this.rid,
      id: data.id.present ? data.id.value : this.id,
      folderId: data.folderId.present ? data.folderId.value : this.folderId,
      title: data.title.present ? data.title.value : this.title,
      excerpt: data.excerpt.present ? data.excerpt.value : this.excerpt,
      format: data.format.present ? data.format.value : this.format,
      pinned: data.pinned.present ? data.pinned.value : this.pinned,
      schemaVersion: data.schemaVersion.present ? data.schemaVersion.value : this.schemaVersion,
      contentVersion: data.contentVersion.present ? data.contentVersion.value : this.contentVersion,
      contentSize: data.contentSize.present ? data.contentSize.value : this.contentSize,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      deletedAt: data.deletedAt.present ? data.deletedAt.value : this.deletedAt,
      changeSeq: data.changeSeq.present ? data.changeSeq.value : this.changeSeq,
      server: data.server.present ? data.server.value : this.server,
      seenGen: data.seenGen.present ? data.seenGen.value : this.seenGen,
    );
  }

  @override
  String toString() {
    return (StringBuffer('NoteRow(')
          ..write('rid: $rid, ')
          ..write('id: $id, ')
          ..write('folderId: $folderId, ')
          ..write('title: $title, ')
          ..write('excerpt: $excerpt, ')
          ..write('format: $format, ')
          ..write('pinned: $pinned, ')
          ..write('schemaVersion: $schemaVersion, ')
          ..write('contentVersion: $contentVersion, ')
          ..write('contentSize: $contentSize, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('deletedAt: $deletedAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('server: $server, ')
          ..write('seenGen: $seenGen')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    rid,
    id,
    folderId,
    title,
    excerpt,
    format,
    pinned,
    schemaVersion,
    contentVersion,
    contentSize,
    createdAt,
    updatedAt,
    deletedAt,
    changeSeq,
    server,
    seenGen,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is NoteRow &&
          other.rid == this.rid &&
          other.id == this.id &&
          other.folderId == this.folderId &&
          other.title == this.title &&
          other.excerpt == this.excerpt &&
          other.format == this.format &&
          other.pinned == this.pinned &&
          other.schemaVersion == this.schemaVersion &&
          other.contentVersion == this.contentVersion &&
          other.contentSize == this.contentSize &&
          other.createdAt == this.createdAt &&
          other.updatedAt == this.updatedAt &&
          other.deletedAt == this.deletedAt &&
          other.changeSeq == this.changeSeq &&
          other.server == this.server &&
          other.seenGen == this.seenGen);
}

class NotesCompanion extends UpdateCompanion<NoteRow> {
  final Value<int> rid;
  final Value<String> id;
  final Value<String?> folderId;
  final Value<String> title;
  final Value<String> excerpt;
  final Value<String> format;
  final Value<bool> pinned;
  final Value<int> schemaVersion;
  final Value<int> contentVersion;
  final Value<int> contentSize;
  final Value<int> createdAt;
  final Value<int> updatedAt;
  final Value<int?> deletedAt;
  final Value<int> changeSeq;
  final Value<String?> server;
  final Value<int> seenGen;
  const NotesCompanion({
    this.rid = const Value.absent(),
    this.id = const Value.absent(),
    this.folderId = const Value.absent(),
    this.title = const Value.absent(),
    this.excerpt = const Value.absent(),
    this.format = const Value.absent(),
    this.pinned = const Value.absent(),
    this.schemaVersion = const Value.absent(),
    this.contentVersion = const Value.absent(),
    this.contentSize = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.deletedAt = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.server = const Value.absent(),
    this.seenGen = const Value.absent(),
  });
  NotesCompanion.insert({
    this.rid = const Value.absent(),
    required String id,
    this.folderId = const Value.absent(),
    required String title,
    required String excerpt,
    required String format,
    required bool pinned,
    required int schemaVersion,
    this.contentVersion = const Value.absent(),
    this.contentSize = const Value.absent(),
    required int createdAt,
    required int updatedAt,
    this.deletedAt = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.server = const Value.absent(),
    this.seenGen = const Value.absent(),
  }) : id = Value(id),
       title = Value(title),
       excerpt = Value(excerpt),
       format = Value(format),
       pinned = Value(pinned),
       schemaVersion = Value(schemaVersion),
       createdAt = Value(createdAt),
       updatedAt = Value(updatedAt);
  static Insertable<NoteRow> custom({
    Expression<int>? rid,
    Expression<String>? id,
    Expression<String>? folderId,
    Expression<String>? title,
    Expression<String>? excerpt,
    Expression<String>? format,
    Expression<bool>? pinned,
    Expression<int>? schemaVersion,
    Expression<int>? contentVersion,
    Expression<int>? contentSize,
    Expression<int>? createdAt,
    Expression<int>? updatedAt,
    Expression<int>? deletedAt,
    Expression<int>? changeSeq,
    Expression<String>? server,
    Expression<int>? seenGen,
  }) {
    return RawValuesInsertable({
      if (rid != null) 'rid': rid,
      if (id != null) 'id': id,
      if (folderId != null) 'folder_id': folderId,
      if (title != null) 'title': title,
      if (excerpt != null) 'excerpt': excerpt,
      if (format != null) 'format': format,
      if (pinned != null) 'pinned': pinned,
      if (schemaVersion != null) 'schema_version': schemaVersion,
      if (contentVersion != null) 'content_version': contentVersion,
      if (contentSize != null) 'content_size': contentSize,
      if (createdAt != null) 'created_at': createdAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (deletedAt != null) 'deleted_at': deletedAt,
      if (changeSeq != null) 'change_seq': changeSeq,
      if (server != null) 'server': server,
      if (seenGen != null) 'seen_gen': seenGen,
    });
  }

  NotesCompanion copyWith({
    Value<int>? rid,
    Value<String>? id,
    Value<String?>? folderId,
    Value<String>? title,
    Value<String>? excerpt,
    Value<String>? format,
    Value<bool>? pinned,
    Value<int>? schemaVersion,
    Value<int>? contentVersion,
    Value<int>? contentSize,
    Value<int>? createdAt,
    Value<int>? updatedAt,
    Value<int?>? deletedAt,
    Value<int>? changeSeq,
    Value<String?>? server,
    Value<int>? seenGen,
  }) {
    return NotesCompanion(
      rid: rid ?? this.rid,
      id: id ?? this.id,
      folderId: folderId ?? this.folderId,
      title: title ?? this.title,
      excerpt: excerpt ?? this.excerpt,
      format: format ?? this.format,
      pinned: pinned ?? this.pinned,
      schemaVersion: schemaVersion ?? this.schemaVersion,
      contentVersion: contentVersion ?? this.contentVersion,
      contentSize: contentSize ?? this.contentSize,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      deletedAt: deletedAt ?? this.deletedAt,
      changeSeq: changeSeq ?? this.changeSeq,
      server: server ?? this.server,
      seenGen: seenGen ?? this.seenGen,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (rid.present) {
      map['rid'] = Variable<int>(rid.value);
    }
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (folderId.present) {
      map['folder_id'] = Variable<String>(folderId.value);
    }
    if (title.present) {
      map['title'] = Variable<String>(title.value);
    }
    if (excerpt.present) {
      map['excerpt'] = Variable<String>(excerpt.value);
    }
    if (format.present) {
      map['format'] = Variable<String>(format.value);
    }
    if (pinned.present) {
      map['pinned'] = Variable<bool>(pinned.value);
    }
    if (schemaVersion.present) {
      map['schema_version'] = Variable<int>(schemaVersion.value);
    }
    if (contentVersion.present) {
      map['content_version'] = Variable<int>(contentVersion.value);
    }
    if (contentSize.present) {
      map['content_size'] = Variable<int>(contentSize.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<int>(createdAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<int>(updatedAt.value);
    }
    if (deletedAt.present) {
      map['deleted_at'] = Variable<int>(deletedAt.value);
    }
    if (changeSeq.present) {
      map['change_seq'] = Variable<int>(changeSeq.value);
    }
    if (server.present) {
      map['server'] = Variable<String>(server.value);
    }
    if (seenGen.present) {
      map['seen_gen'] = Variable<int>(seenGen.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('NotesCompanion(')
          ..write('rid: $rid, ')
          ..write('id: $id, ')
          ..write('folderId: $folderId, ')
          ..write('title: $title, ')
          ..write('excerpt: $excerpt, ')
          ..write('format: $format, ')
          ..write('pinned: $pinned, ')
          ..write('schemaVersion: $schemaVersion, ')
          ..write('contentVersion: $contentVersion, ')
          ..write('contentSize: $contentSize, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('deletedAt: $deletedAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('server: $server, ')
          ..write('seenGen: $seenGen')
          ..write(')'))
        .toString();
  }
}

class $NoteContentsTable extends NoteContents with TableInfo<$NoteContentsTable, NoteContentRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $NoteContentsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _noteIdMeta = const VerificationMeta('noteId');
  @override
  late final GeneratedColumn<String> noteId = GeneratedColumn<String>(
    'note_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _formatMeta = const VerificationMeta('format');
  @override
  late final GeneratedColumn<String> format = GeneratedColumn<String>(
    'format',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _docMeta = const VerificationMeta('doc');
  @override
  late final GeneratedColumn<String> doc = GeneratedColumn<String>(
    'doc',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _markdownMeta = const VerificationMeta('markdown');
  @override
  late final GeneratedColumn<String> markdown = GeneratedColumn<String>(
    'markdown',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _schemaVersionMeta = const VerificationMeta('schemaVersion');
  @override
  late final GeneratedColumn<int> schemaVersion = GeneratedColumn<int>(
    'schema_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _baseVersionMeta = const VerificationMeta('baseVersion');
  @override
  late final GeneratedColumn<int> baseVersion = GeneratedColumn<int>(
    'base_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _attachmentIdsMeta = const VerificationMeta('attachmentIds');
  @override
  late final GeneratedColumn<String> attachmentIds = GeneratedColumn<String>(
    'attachment_ids',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [noteId, format, doc, markdown, schemaVersion, baseVersion, attachmentIds];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'note_contents';
  @override
  VerificationContext validateIntegrity(Insertable<NoteContentRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('note_id')) {
      context.handle(_noteIdMeta, noteId.isAcceptableOrUnknown(data['note_id']!, _noteIdMeta));
    } else if (isInserting) {
      context.missing(_noteIdMeta);
    }
    if (data.containsKey('format')) {
      context.handle(_formatMeta, format.isAcceptableOrUnknown(data['format']!, _formatMeta));
    } else if (isInserting) {
      context.missing(_formatMeta);
    }
    if (data.containsKey('doc')) {
      context.handle(_docMeta, doc.isAcceptableOrUnknown(data['doc']!, _docMeta));
    }
    if (data.containsKey('markdown')) {
      context.handle(_markdownMeta, markdown.isAcceptableOrUnknown(data['markdown']!, _markdownMeta));
    } else if (isInserting) {
      context.missing(_markdownMeta);
    }
    if (data.containsKey('schema_version')) {
      context.handle(
        _schemaVersionMeta,
        schemaVersion.isAcceptableOrUnknown(data['schema_version']!, _schemaVersionMeta),
      );
    } else if (isInserting) {
      context.missing(_schemaVersionMeta);
    }
    if (data.containsKey('base_version')) {
      context.handle(_baseVersionMeta, baseVersion.isAcceptableOrUnknown(data['base_version']!, _baseVersionMeta));
    } else if (isInserting) {
      context.missing(_baseVersionMeta);
    }
    if (data.containsKey('attachment_ids')) {
      context.handle(
        _attachmentIdsMeta,
        attachmentIds.isAcceptableOrUnknown(data['attachment_ids']!, _attachmentIdsMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {noteId};
  @override
  NoteContentRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return NoteContentRow(
      noteId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}note_id'])!,
      format: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}format'])!,
      doc: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}doc']),
      markdown: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}markdown'])!,
      schemaVersion: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}schema_version'])!,
      baseVersion: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}base_version'])!,
      attachmentIds: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}attachment_ids']),
    );
  }

  @override
  $NoteContentsTable createAlias(String alias) {
    return $NoteContentsTable(attachedDatabase, alias);
  }
}

class NoteContentRow extends DataClass implements Insertable<NoteContentRow> {
  final String noteId;
  final String format;

  /// 富文本笔记的 JSON；Markdown 笔记没有
  final String? doc;

  /// 富文本笔记派生的 Markdown，或 Markdown 笔记的源码。全文索引用它
  final String markdown;
  final int schemaVersion;

  /// 这份正文基于服务端的哪个版本：推送时作为基准版本。本地新建的是 0；推送被拒绝、要重新下载时是 -1
  final int baseVersion;

  /// 本地保存时声明的附件引用（JSON 数组），推送时带上；null 表示不改服务端记着的引用
  final String? attachmentIds;
  const NoteContentRow({
    required this.noteId,
    required this.format,
    this.doc,
    required this.markdown,
    required this.schemaVersion,
    required this.baseVersion,
    this.attachmentIds,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['note_id'] = Variable<String>(noteId);
    map['format'] = Variable<String>(format);
    if (!nullToAbsent || doc != null) {
      map['doc'] = Variable<String>(doc);
    }
    map['markdown'] = Variable<String>(markdown);
    map['schema_version'] = Variable<int>(schemaVersion);
    map['base_version'] = Variable<int>(baseVersion);
    if (!nullToAbsent || attachmentIds != null) {
      map['attachment_ids'] = Variable<String>(attachmentIds);
    }
    return map;
  }

  NoteContentsCompanion toCompanion(bool nullToAbsent) {
    return NoteContentsCompanion(
      noteId: Value(noteId),
      format: Value(format),
      doc: doc == null && nullToAbsent ? const Value.absent() : Value(doc),
      markdown: Value(markdown),
      schemaVersion: Value(schemaVersion),
      baseVersion: Value(baseVersion),
      attachmentIds: attachmentIds == null && nullToAbsent ? const Value.absent() : Value(attachmentIds),
    );
  }

  factory NoteContentRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return NoteContentRow(
      noteId: serializer.fromJson<String>(json['noteId']),
      format: serializer.fromJson<String>(json['format']),
      doc: serializer.fromJson<String?>(json['doc']),
      markdown: serializer.fromJson<String>(json['markdown']),
      schemaVersion: serializer.fromJson<int>(json['schemaVersion']),
      baseVersion: serializer.fromJson<int>(json['baseVersion']),
      attachmentIds: serializer.fromJson<String?>(json['attachmentIds']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'noteId': serializer.toJson<String>(noteId),
      'format': serializer.toJson<String>(format),
      'doc': serializer.toJson<String?>(doc),
      'markdown': serializer.toJson<String>(markdown),
      'schemaVersion': serializer.toJson<int>(schemaVersion),
      'baseVersion': serializer.toJson<int>(baseVersion),
      'attachmentIds': serializer.toJson<String?>(attachmentIds),
    };
  }

  NoteContentRow copyWith({
    String? noteId,
    String? format,
    Value<String?> doc = const Value.absent(),
    String? markdown,
    int? schemaVersion,
    int? baseVersion,
    Value<String?> attachmentIds = const Value.absent(),
  }) => NoteContentRow(
    noteId: noteId ?? this.noteId,
    format: format ?? this.format,
    doc: doc.present ? doc.value : this.doc,
    markdown: markdown ?? this.markdown,
    schemaVersion: schemaVersion ?? this.schemaVersion,
    baseVersion: baseVersion ?? this.baseVersion,
    attachmentIds: attachmentIds.present ? attachmentIds.value : this.attachmentIds,
  );
  NoteContentRow copyWithCompanion(NoteContentsCompanion data) {
    return NoteContentRow(
      noteId: data.noteId.present ? data.noteId.value : this.noteId,
      format: data.format.present ? data.format.value : this.format,
      doc: data.doc.present ? data.doc.value : this.doc,
      markdown: data.markdown.present ? data.markdown.value : this.markdown,
      schemaVersion: data.schemaVersion.present ? data.schemaVersion.value : this.schemaVersion,
      baseVersion: data.baseVersion.present ? data.baseVersion.value : this.baseVersion,
      attachmentIds: data.attachmentIds.present ? data.attachmentIds.value : this.attachmentIds,
    );
  }

  @override
  String toString() {
    return (StringBuffer('NoteContentRow(')
          ..write('noteId: $noteId, ')
          ..write('format: $format, ')
          ..write('doc: $doc, ')
          ..write('markdown: $markdown, ')
          ..write('schemaVersion: $schemaVersion, ')
          ..write('baseVersion: $baseVersion, ')
          ..write('attachmentIds: $attachmentIds')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(noteId, format, doc, markdown, schemaVersion, baseVersion, attachmentIds);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is NoteContentRow &&
          other.noteId == this.noteId &&
          other.format == this.format &&
          other.doc == this.doc &&
          other.markdown == this.markdown &&
          other.schemaVersion == this.schemaVersion &&
          other.baseVersion == this.baseVersion &&
          other.attachmentIds == this.attachmentIds);
}

class NoteContentsCompanion extends UpdateCompanion<NoteContentRow> {
  final Value<String> noteId;
  final Value<String> format;
  final Value<String?> doc;
  final Value<String> markdown;
  final Value<int> schemaVersion;
  final Value<int> baseVersion;
  final Value<String?> attachmentIds;
  final Value<int> rowid;
  const NoteContentsCompanion({
    this.noteId = const Value.absent(),
    this.format = const Value.absent(),
    this.doc = const Value.absent(),
    this.markdown = const Value.absent(),
    this.schemaVersion = const Value.absent(),
    this.baseVersion = const Value.absent(),
    this.attachmentIds = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  NoteContentsCompanion.insert({
    required String noteId,
    required String format,
    this.doc = const Value.absent(),
    required String markdown,
    required int schemaVersion,
    required int baseVersion,
    this.attachmentIds = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : noteId = Value(noteId),
       format = Value(format),
       markdown = Value(markdown),
       schemaVersion = Value(schemaVersion),
       baseVersion = Value(baseVersion);
  static Insertable<NoteContentRow> custom({
    Expression<String>? noteId,
    Expression<String>? format,
    Expression<String>? doc,
    Expression<String>? markdown,
    Expression<int>? schemaVersion,
    Expression<int>? baseVersion,
    Expression<String>? attachmentIds,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (noteId != null) 'note_id': noteId,
      if (format != null) 'format': format,
      if (doc != null) 'doc': doc,
      if (markdown != null) 'markdown': markdown,
      if (schemaVersion != null) 'schema_version': schemaVersion,
      if (baseVersion != null) 'base_version': baseVersion,
      if (attachmentIds != null) 'attachment_ids': attachmentIds,
      if (rowid != null) 'rowid': rowid,
    });
  }

  NoteContentsCompanion copyWith({
    Value<String>? noteId,
    Value<String>? format,
    Value<String?>? doc,
    Value<String>? markdown,
    Value<int>? schemaVersion,
    Value<int>? baseVersion,
    Value<String?>? attachmentIds,
    Value<int>? rowid,
  }) {
    return NoteContentsCompanion(
      noteId: noteId ?? this.noteId,
      format: format ?? this.format,
      doc: doc ?? this.doc,
      markdown: markdown ?? this.markdown,
      schemaVersion: schemaVersion ?? this.schemaVersion,
      baseVersion: baseVersion ?? this.baseVersion,
      attachmentIds: attachmentIds ?? this.attachmentIds,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (noteId.present) {
      map['note_id'] = Variable<String>(noteId.value);
    }
    if (format.present) {
      map['format'] = Variable<String>(format.value);
    }
    if (doc.present) {
      map['doc'] = Variable<String>(doc.value);
    }
    if (markdown.present) {
      map['markdown'] = Variable<String>(markdown.value);
    }
    if (schemaVersion.present) {
      map['schema_version'] = Variable<int>(schemaVersion.value);
    }
    if (baseVersion.present) {
      map['base_version'] = Variable<int>(baseVersion.value);
    }
    if (attachmentIds.present) {
      map['attachment_ids'] = Variable<String>(attachmentIds.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('NoteContentsCompanion(')
          ..write('noteId: $noteId, ')
          ..write('format: $format, ')
          ..write('doc: $doc, ')
          ..write('markdown: $markdown, ')
          ..write('schemaVersion: $schemaVersion, ')
          ..write('baseVersion: $baseVersion, ')
          ..write('attachmentIds: $attachmentIds, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $AttachmentsTable extends Attachments with TableInfo<$AttachmentsTable, AttachmentRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $AttachmentsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _kindMeta = const VerificationMeta('kind');
  @override
  late final GeneratedColumn<String> kind = GeneratedColumn<String>(
    'kind',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _statusMeta = const VerificationMeta('status');
  @override
  late final GeneratedColumn<String> status = GeneratedColumn<String>(
    'status',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sizeMeta = const VerificationMeta('size');
  @override
  late final GeneratedColumn<int> size = GeneratedColumn<int>(
    'size',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _mimeMeta = const VerificationMeta('mime');
  @override
  late final GeneratedColumn<String> mime = GeneratedColumn<String>(
    'mime',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _widthMeta = const VerificationMeta('width');
  @override
  late final GeneratedColumn<int> width = GeneratedColumn<int>(
    'width',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _heightMeta = const VerificationMeta('height');
  @override
  late final GeneratedColumn<int> height = GeneratedColumn<int>(
    'height',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _durationMsMeta = const VerificationMeta('durationMs');
  @override
  late final GeneratedColumn<int> durationMs = GeneratedColumn<int>(
    'duration_ms',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _sha256Meta = const VerificationMeta('sha256');
  @override
  late final GeneratedColumn<String> sha256 = GeneratedColumn<String>(
    'sha256',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _hasThumbMeta = const VerificationMeta('hasThumb');
  @override
  late final GeneratedColumn<bool> hasThumb = GeneratedColumn<bool>(
    'has_thumb',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("has_thumb" IN (0, 1))'),
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta('createdAt');
  @override
  late final GeneratedColumn<int> createdAt = GeneratedColumn<int>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _changeSeqMeta = const VerificationMeta('changeSeq');
  @override
  late final GeneratedColumn<int> changeSeq = GeneratedColumn<int>(
    'change_seq',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _seenGenMeta = const VerificationMeta('seenGen');
  @override
  late final GeneratedColumn<int> seenGen = GeneratedColumn<int>(
    'seen_gen',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    kind,
    status,
    size,
    name,
    mime,
    width,
    height,
    durationMs,
    sha256,
    hasThumb,
    createdAt,
    changeSeq,
    seenGen,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'attachments';
  @override
  VerificationContext validateIntegrity(Insertable<AttachmentRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('kind')) {
      context.handle(_kindMeta, kind.isAcceptableOrUnknown(data['kind']!, _kindMeta));
    } else if (isInserting) {
      context.missing(_kindMeta);
    }
    if (data.containsKey('status')) {
      context.handle(_statusMeta, status.isAcceptableOrUnknown(data['status']!, _statusMeta));
    } else if (isInserting) {
      context.missing(_statusMeta);
    }
    if (data.containsKey('size')) {
      context.handle(_sizeMeta, size.isAcceptableOrUnknown(data['size']!, _sizeMeta));
    } else if (isInserting) {
      context.missing(_sizeMeta);
    }
    if (data.containsKey('name')) {
      context.handle(_nameMeta, name.isAcceptableOrUnknown(data['name']!, _nameMeta));
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('mime')) {
      context.handle(_mimeMeta, mime.isAcceptableOrUnknown(data['mime']!, _mimeMeta));
    } else if (isInserting) {
      context.missing(_mimeMeta);
    }
    if (data.containsKey('width')) {
      context.handle(_widthMeta, width.isAcceptableOrUnknown(data['width']!, _widthMeta));
    }
    if (data.containsKey('height')) {
      context.handle(_heightMeta, height.isAcceptableOrUnknown(data['height']!, _heightMeta));
    }
    if (data.containsKey('duration_ms')) {
      context.handle(_durationMsMeta, durationMs.isAcceptableOrUnknown(data['duration_ms']!, _durationMsMeta));
    }
    if (data.containsKey('sha256')) {
      context.handle(_sha256Meta, sha256.isAcceptableOrUnknown(data['sha256']!, _sha256Meta));
    }
    if (data.containsKey('has_thumb')) {
      context.handle(_hasThumbMeta, hasThumb.isAcceptableOrUnknown(data['has_thumb']!, _hasThumbMeta));
    } else if (isInserting) {
      context.missing(_hasThumbMeta);
    }
    if (data.containsKey('created_at')) {
      context.handle(_createdAtMeta, createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta));
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('change_seq')) {
      context.handle(_changeSeqMeta, changeSeq.isAcceptableOrUnknown(data['change_seq']!, _changeSeqMeta));
    } else if (isInserting) {
      context.missing(_changeSeqMeta);
    }
    if (data.containsKey('seen_gen')) {
      context.handle(_seenGenMeta, seenGen.isAcceptableOrUnknown(data['seen_gen']!, _seenGenMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  AttachmentRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return AttachmentRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}id'])!,
      kind: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}kind'])!,
      status: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}status'])!,
      size: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}size'])!,
      name: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}name'])!,
      mime: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}mime'])!,
      width: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}width']),
      height: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}height']),
      durationMs: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}duration_ms']),
      sha256: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}sha256']),
      hasThumb: attachedDatabase.typeMapping.read(DriftSqlType.bool, data['${effectivePrefix}has_thumb'])!,
      createdAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}created_at'])!,
      changeSeq: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}change_seq'])!,
      seenGen: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}seen_gen'])!,
    );
  }

  @override
  $AttachmentsTable createAlias(String alias) {
    return $AttachmentsTable(attachedDatabase, alias);
  }
}

class AttachmentRow extends DataClass implements Insertable<AttachmentRow> {
  final String id;
  final String kind;
  final String status;
  final int size;
  final String name;
  final String mime;
  final int? width;
  final int? height;
  final int? durationMs;
  final String? sha256;
  final bool hasThumb;
  final int createdAt;
  final int changeSeq;
  final int seenGen;
  const AttachmentRow({
    required this.id,
    required this.kind,
    required this.status,
    required this.size,
    required this.name,
    required this.mime,
    this.width,
    this.height,
    this.durationMs,
    this.sha256,
    required this.hasThumb,
    required this.createdAt,
    required this.changeSeq,
    required this.seenGen,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['kind'] = Variable<String>(kind);
    map['status'] = Variable<String>(status);
    map['size'] = Variable<int>(size);
    map['name'] = Variable<String>(name);
    map['mime'] = Variable<String>(mime);
    if (!nullToAbsent || width != null) {
      map['width'] = Variable<int>(width);
    }
    if (!nullToAbsent || height != null) {
      map['height'] = Variable<int>(height);
    }
    if (!nullToAbsent || durationMs != null) {
      map['duration_ms'] = Variable<int>(durationMs);
    }
    if (!nullToAbsent || sha256 != null) {
      map['sha256'] = Variable<String>(sha256);
    }
    map['has_thumb'] = Variable<bool>(hasThumb);
    map['created_at'] = Variable<int>(createdAt);
    map['change_seq'] = Variable<int>(changeSeq);
    map['seen_gen'] = Variable<int>(seenGen);
    return map;
  }

  AttachmentsCompanion toCompanion(bool nullToAbsent) {
    return AttachmentsCompanion(
      id: Value(id),
      kind: Value(kind),
      status: Value(status),
      size: Value(size),
      name: Value(name),
      mime: Value(mime),
      width: width == null && nullToAbsent ? const Value.absent() : Value(width),
      height: height == null && nullToAbsent ? const Value.absent() : Value(height),
      durationMs: durationMs == null && nullToAbsent ? const Value.absent() : Value(durationMs),
      sha256: sha256 == null && nullToAbsent ? const Value.absent() : Value(sha256),
      hasThumb: Value(hasThumb),
      createdAt: Value(createdAt),
      changeSeq: Value(changeSeq),
      seenGen: Value(seenGen),
    );
  }

  factory AttachmentRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return AttachmentRow(
      id: serializer.fromJson<String>(json['id']),
      kind: serializer.fromJson<String>(json['kind']),
      status: serializer.fromJson<String>(json['status']),
      size: serializer.fromJson<int>(json['size']),
      name: serializer.fromJson<String>(json['name']),
      mime: serializer.fromJson<String>(json['mime']),
      width: serializer.fromJson<int?>(json['width']),
      height: serializer.fromJson<int?>(json['height']),
      durationMs: serializer.fromJson<int?>(json['durationMs']),
      sha256: serializer.fromJson<String?>(json['sha256']),
      hasThumb: serializer.fromJson<bool>(json['hasThumb']),
      createdAt: serializer.fromJson<int>(json['createdAt']),
      changeSeq: serializer.fromJson<int>(json['changeSeq']),
      seenGen: serializer.fromJson<int>(json['seenGen']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'kind': serializer.toJson<String>(kind),
      'status': serializer.toJson<String>(status),
      'size': serializer.toJson<int>(size),
      'name': serializer.toJson<String>(name),
      'mime': serializer.toJson<String>(mime),
      'width': serializer.toJson<int?>(width),
      'height': serializer.toJson<int?>(height),
      'durationMs': serializer.toJson<int?>(durationMs),
      'sha256': serializer.toJson<String?>(sha256),
      'hasThumb': serializer.toJson<bool>(hasThumb),
      'createdAt': serializer.toJson<int>(createdAt),
      'changeSeq': serializer.toJson<int>(changeSeq),
      'seenGen': serializer.toJson<int>(seenGen),
    };
  }

  AttachmentRow copyWith({
    String? id,
    String? kind,
    String? status,
    int? size,
    String? name,
    String? mime,
    Value<int?> width = const Value.absent(),
    Value<int?> height = const Value.absent(),
    Value<int?> durationMs = const Value.absent(),
    Value<String?> sha256 = const Value.absent(),
    bool? hasThumb,
    int? createdAt,
    int? changeSeq,
    int? seenGen,
  }) => AttachmentRow(
    id: id ?? this.id,
    kind: kind ?? this.kind,
    status: status ?? this.status,
    size: size ?? this.size,
    name: name ?? this.name,
    mime: mime ?? this.mime,
    width: width.present ? width.value : this.width,
    height: height.present ? height.value : this.height,
    durationMs: durationMs.present ? durationMs.value : this.durationMs,
    sha256: sha256.present ? sha256.value : this.sha256,
    hasThumb: hasThumb ?? this.hasThumb,
    createdAt: createdAt ?? this.createdAt,
    changeSeq: changeSeq ?? this.changeSeq,
    seenGen: seenGen ?? this.seenGen,
  );
  AttachmentRow copyWithCompanion(AttachmentsCompanion data) {
    return AttachmentRow(
      id: data.id.present ? data.id.value : this.id,
      kind: data.kind.present ? data.kind.value : this.kind,
      status: data.status.present ? data.status.value : this.status,
      size: data.size.present ? data.size.value : this.size,
      name: data.name.present ? data.name.value : this.name,
      mime: data.mime.present ? data.mime.value : this.mime,
      width: data.width.present ? data.width.value : this.width,
      height: data.height.present ? data.height.value : this.height,
      durationMs: data.durationMs.present ? data.durationMs.value : this.durationMs,
      sha256: data.sha256.present ? data.sha256.value : this.sha256,
      hasThumb: data.hasThumb.present ? data.hasThumb.value : this.hasThumb,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      changeSeq: data.changeSeq.present ? data.changeSeq.value : this.changeSeq,
      seenGen: data.seenGen.present ? data.seenGen.value : this.seenGen,
    );
  }

  @override
  String toString() {
    return (StringBuffer('AttachmentRow(')
          ..write('id: $id, ')
          ..write('kind: $kind, ')
          ..write('status: $status, ')
          ..write('size: $size, ')
          ..write('name: $name, ')
          ..write('mime: $mime, ')
          ..write('width: $width, ')
          ..write('height: $height, ')
          ..write('durationMs: $durationMs, ')
          ..write('sha256: $sha256, ')
          ..write('hasThumb: $hasThumb, ')
          ..write('createdAt: $createdAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('seenGen: $seenGen')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    kind,
    status,
    size,
    name,
    mime,
    width,
    height,
    durationMs,
    sha256,
    hasThumb,
    createdAt,
    changeSeq,
    seenGen,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is AttachmentRow &&
          other.id == this.id &&
          other.kind == this.kind &&
          other.status == this.status &&
          other.size == this.size &&
          other.name == this.name &&
          other.mime == this.mime &&
          other.width == this.width &&
          other.height == this.height &&
          other.durationMs == this.durationMs &&
          other.sha256 == this.sha256 &&
          other.hasThumb == this.hasThumb &&
          other.createdAt == this.createdAt &&
          other.changeSeq == this.changeSeq &&
          other.seenGen == this.seenGen);
}

class AttachmentsCompanion extends UpdateCompanion<AttachmentRow> {
  final Value<String> id;
  final Value<String> kind;
  final Value<String> status;
  final Value<int> size;
  final Value<String> name;
  final Value<String> mime;
  final Value<int?> width;
  final Value<int?> height;
  final Value<int?> durationMs;
  final Value<String?> sha256;
  final Value<bool> hasThumb;
  final Value<int> createdAt;
  final Value<int> changeSeq;
  final Value<int> seenGen;
  final Value<int> rowid;
  const AttachmentsCompanion({
    this.id = const Value.absent(),
    this.kind = const Value.absent(),
    this.status = const Value.absent(),
    this.size = const Value.absent(),
    this.name = const Value.absent(),
    this.mime = const Value.absent(),
    this.width = const Value.absent(),
    this.height = const Value.absent(),
    this.durationMs = const Value.absent(),
    this.sha256 = const Value.absent(),
    this.hasThumb = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  AttachmentsCompanion.insert({
    required String id,
    required String kind,
    required String status,
    required int size,
    required String name,
    required String mime,
    this.width = const Value.absent(),
    this.height = const Value.absent(),
    this.durationMs = const Value.absent(),
    this.sha256 = const Value.absent(),
    required bool hasThumb,
    required int createdAt,
    required int changeSeq,
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       kind = Value(kind),
       status = Value(status),
       size = Value(size),
       name = Value(name),
       mime = Value(mime),
       hasThumb = Value(hasThumb),
       createdAt = Value(createdAt),
       changeSeq = Value(changeSeq);
  static Insertable<AttachmentRow> custom({
    Expression<String>? id,
    Expression<String>? kind,
    Expression<String>? status,
    Expression<int>? size,
    Expression<String>? name,
    Expression<String>? mime,
    Expression<int>? width,
    Expression<int>? height,
    Expression<int>? durationMs,
    Expression<String>? sha256,
    Expression<bool>? hasThumb,
    Expression<int>? createdAt,
    Expression<int>? changeSeq,
    Expression<int>? seenGen,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (kind != null) 'kind': kind,
      if (status != null) 'status': status,
      if (size != null) 'size': size,
      if (name != null) 'name': name,
      if (mime != null) 'mime': mime,
      if (width != null) 'width': width,
      if (height != null) 'height': height,
      if (durationMs != null) 'duration_ms': durationMs,
      if (sha256 != null) 'sha256': sha256,
      if (hasThumb != null) 'has_thumb': hasThumb,
      if (createdAt != null) 'created_at': createdAt,
      if (changeSeq != null) 'change_seq': changeSeq,
      if (seenGen != null) 'seen_gen': seenGen,
      if (rowid != null) 'rowid': rowid,
    });
  }

  AttachmentsCompanion copyWith({
    Value<String>? id,
    Value<String>? kind,
    Value<String>? status,
    Value<int>? size,
    Value<String>? name,
    Value<String>? mime,
    Value<int?>? width,
    Value<int?>? height,
    Value<int?>? durationMs,
    Value<String?>? sha256,
    Value<bool>? hasThumb,
    Value<int>? createdAt,
    Value<int>? changeSeq,
    Value<int>? seenGen,
    Value<int>? rowid,
  }) {
    return AttachmentsCompanion(
      id: id ?? this.id,
      kind: kind ?? this.kind,
      status: status ?? this.status,
      size: size ?? this.size,
      name: name ?? this.name,
      mime: mime ?? this.mime,
      width: width ?? this.width,
      height: height ?? this.height,
      durationMs: durationMs ?? this.durationMs,
      sha256: sha256 ?? this.sha256,
      hasThumb: hasThumb ?? this.hasThumb,
      createdAt: createdAt ?? this.createdAt,
      changeSeq: changeSeq ?? this.changeSeq,
      seenGen: seenGen ?? this.seenGen,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (kind.present) {
      map['kind'] = Variable<String>(kind.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(status.value);
    }
    if (size.present) {
      map['size'] = Variable<int>(size.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (mime.present) {
      map['mime'] = Variable<String>(mime.value);
    }
    if (width.present) {
      map['width'] = Variable<int>(width.value);
    }
    if (height.present) {
      map['height'] = Variable<int>(height.value);
    }
    if (durationMs.present) {
      map['duration_ms'] = Variable<int>(durationMs.value);
    }
    if (sha256.present) {
      map['sha256'] = Variable<String>(sha256.value);
    }
    if (hasThumb.present) {
      map['has_thumb'] = Variable<bool>(hasThumb.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<int>(createdAt.value);
    }
    if (changeSeq.present) {
      map['change_seq'] = Variable<int>(changeSeq.value);
    }
    if (seenGen.present) {
      map['seen_gen'] = Variable<int>(seenGen.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('AttachmentsCompanion(')
          ..write('id: $id, ')
          ..write('kind: $kind, ')
          ..write('status: $status, ')
          ..write('size: $size, ')
          ..write('name: $name, ')
          ..write('mime: $mime, ')
          ..write('width: $width, ')
          ..write('height: $height, ')
          ..write('durationMs: $durationMs, ')
          ..write('sha256: $sha256, ')
          ..write('hasThumb: $hasThumb, ')
          ..write('createdAt: $createdAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('seenGen: $seenGen, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $PendingMutationsTable extends PendingMutations with TableInfo<$PendingMutationsTable, PendingRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $PendingMutationsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _seqMeta = const VerificationMeta('seq');
  @override
  late final GeneratedColumn<int> seq = GeneratedColumn<int>(
    'seq',
    aliasedName,
    false,
    hasAutoIncrement: true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('PRIMARY KEY AUTOINCREMENT'),
  );
  static const VerificationMeta _mutationIdMeta = const VerificationMeta('mutationId');
  @override
  late final GeneratedColumn<String> mutationId = GeneratedColumn<String>(
    'mutation_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways('UNIQUE'),
  );
  static const VerificationMeta _scopeMeta = const VerificationMeta('scope');
  @override
  late final GeneratedColumn<String> scope = GeneratedColumn<String>(
    'scope',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
    defaultValue: const Constant('normal'),
  );
  static const VerificationMeta _entityMeta = const VerificationMeta('entity');
  @override
  late final GeneratedColumn<String> entity = GeneratedColumn<String>(
    'entity',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _entityIdMeta = const VerificationMeta('entityId');
  @override
  late final GeneratedColumn<String> entityId = GeneratedColumn<String>(
    'entity_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _typeMeta = const VerificationMeta('type');
  @override
  late final GeneratedColumn<String> type = GeneratedColumn<String>(
    'type',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fieldsMeta = const VerificationMeta('fields');
  @override
  late final GeneratedColumn<String> fields = GeneratedColumn<String>(
    'fields',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _wireMeta = const VerificationMeta('wire');
  @override
  late final GeneratedColumn<String> wire = GeneratedColumn<String>(
    'wire',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta('createdAt');
  @override
  late final GeneratedColumn<int> createdAt = GeneratedColumn<int>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _attemptsMeta = const VerificationMeta('attempts');
  @override
  late final GeneratedColumn<int> attempts = GeneratedColumn<int>(
    'attempts',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _retryAtMeta = const VerificationMeta('retryAt');
  @override
  late final GeneratedColumn<int> retryAt = GeneratedColumn<int>(
    'retry_at',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _lastErrorMeta = const VerificationMeta('lastError');
  @override
  late final GeneratedColumn<String> lastError = GeneratedColumn<String>(
    'last_error',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _rejectedCodeMeta = const VerificationMeta('rejectedCode');
  @override
  late final GeneratedColumn<String> rejectedCode = GeneratedColumn<String>(
    'rejected_code',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    seq,
    mutationId,
    scope,
    entity,
    entityId,
    type,
    fields,
    wire,
    createdAt,
    attempts,
    retryAt,
    lastError,
    rejectedCode,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'pending_mutations';
  @override
  VerificationContext validateIntegrity(Insertable<PendingRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('seq')) {
      context.handle(_seqMeta, seq.isAcceptableOrUnknown(data['seq']!, _seqMeta));
    }
    if (data.containsKey('mutation_id')) {
      context.handle(_mutationIdMeta, mutationId.isAcceptableOrUnknown(data['mutation_id']!, _mutationIdMeta));
    } else if (isInserting) {
      context.missing(_mutationIdMeta);
    }
    if (data.containsKey('scope')) {
      context.handle(_scopeMeta, scope.isAcceptableOrUnknown(data['scope']!, _scopeMeta));
    }
    if (data.containsKey('entity')) {
      context.handle(_entityMeta, entity.isAcceptableOrUnknown(data['entity']!, _entityMeta));
    } else if (isInserting) {
      context.missing(_entityMeta);
    }
    if (data.containsKey('entity_id')) {
      context.handle(_entityIdMeta, entityId.isAcceptableOrUnknown(data['entity_id']!, _entityIdMeta));
    } else if (isInserting) {
      context.missing(_entityIdMeta);
    }
    if (data.containsKey('type')) {
      context.handle(_typeMeta, type.isAcceptableOrUnknown(data['type']!, _typeMeta));
    } else if (isInserting) {
      context.missing(_typeMeta);
    }
    if (data.containsKey('fields')) {
      context.handle(_fieldsMeta, fields.isAcceptableOrUnknown(data['fields']!, _fieldsMeta));
    }
    if (data.containsKey('wire')) {
      context.handle(_wireMeta, wire.isAcceptableOrUnknown(data['wire']!, _wireMeta));
    }
    if (data.containsKey('created_at')) {
      context.handle(_createdAtMeta, createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta));
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('attempts')) {
      context.handle(_attemptsMeta, attempts.isAcceptableOrUnknown(data['attempts']!, _attemptsMeta));
    }
    if (data.containsKey('retry_at')) {
      context.handle(_retryAtMeta, retryAt.isAcceptableOrUnknown(data['retry_at']!, _retryAtMeta));
    }
    if (data.containsKey('last_error')) {
      context.handle(_lastErrorMeta, lastError.isAcceptableOrUnknown(data['last_error']!, _lastErrorMeta));
    }
    if (data.containsKey('rejected_code')) {
      context.handle(_rejectedCodeMeta, rejectedCode.isAcceptableOrUnknown(data['rejected_code']!, _rejectedCodeMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {seq};
  @override
  PendingRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return PendingRow(
      seq: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}seq'])!,
      mutationId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}mutation_id'])!,
      scope: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}scope'])!,
      entity: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}entity'])!,
      entityId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}entity_id'])!,
      type: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}type'])!,
      fields: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}fields']),
      wire: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}wire']),
      createdAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}created_at'])!,
      attempts: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}attempts'])!,
      retryAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}retry_at']),
      lastError: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}last_error']),
      rejectedCode: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}rejected_code']),
    );
  }

  @override
  $PendingMutationsTable createAlias(String alias) {
    return $PendingMutationsTable(attachedDatabase, alias);
  }
}

class PendingRow extends DataClass implements Insertable<PendingRow> {
  final int seq;
  final String mutationId;

  /// `normal` 或 `vault`（私密笔记本，M11）。两边分开推：私密的只在解锁时推，请求内容是密文
  final String scope;

  /// `folder` 或 `note`
  final String entity;
  final String entityId;

  /// 接口里的变更类型，如 `note.put_meta`
  final String type;

  /// 这个变更改了哪些字段（JSON 数组）。`["*"]` 表示新建，所有字段都以本地为准
  final String? fields;

  /// 第一次发出时定下的请求内容（JSON）。之后重试原样再发，不再改（第 5.3 节）；还没发过时为 null
  final String? wire;
  final int createdAt;
  final int attempts;

  /// 暂时推不上去（比如服务端数据库满了）时，到这个时间之前跳过它
  final int? retryAt;
  final String? lastError;

  /// 被服务端拒绝（标题、正文超长等）、等用户改了再存时，是服务端的错误码。本地的改动原样保留（新建的笔记也不删），
  /// 这期间不推这条数据的变更；用户再改一次就重新推，用户放弃时才恢复成服务端的样子（[LocalLibrary.discardRejected]）
  final String? rejectedCode;
  const PendingRow({
    required this.seq,
    required this.mutationId,
    required this.scope,
    required this.entity,
    required this.entityId,
    required this.type,
    this.fields,
    this.wire,
    required this.createdAt,
    required this.attempts,
    this.retryAt,
    this.lastError,
    this.rejectedCode,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['seq'] = Variable<int>(seq);
    map['mutation_id'] = Variable<String>(mutationId);
    map['scope'] = Variable<String>(scope);
    map['entity'] = Variable<String>(entity);
    map['entity_id'] = Variable<String>(entityId);
    map['type'] = Variable<String>(type);
    if (!nullToAbsent || fields != null) {
      map['fields'] = Variable<String>(fields);
    }
    if (!nullToAbsent || wire != null) {
      map['wire'] = Variable<String>(wire);
    }
    map['created_at'] = Variable<int>(createdAt);
    map['attempts'] = Variable<int>(attempts);
    if (!nullToAbsent || retryAt != null) {
      map['retry_at'] = Variable<int>(retryAt);
    }
    if (!nullToAbsent || lastError != null) {
      map['last_error'] = Variable<String>(lastError);
    }
    if (!nullToAbsent || rejectedCode != null) {
      map['rejected_code'] = Variable<String>(rejectedCode);
    }
    return map;
  }

  PendingMutationsCompanion toCompanion(bool nullToAbsent) {
    return PendingMutationsCompanion(
      seq: Value(seq),
      mutationId: Value(mutationId),
      scope: Value(scope),
      entity: Value(entity),
      entityId: Value(entityId),
      type: Value(type),
      fields: fields == null && nullToAbsent ? const Value.absent() : Value(fields),
      wire: wire == null && nullToAbsent ? const Value.absent() : Value(wire),
      createdAt: Value(createdAt),
      attempts: Value(attempts),
      retryAt: retryAt == null && nullToAbsent ? const Value.absent() : Value(retryAt),
      lastError: lastError == null && nullToAbsent ? const Value.absent() : Value(lastError),
      rejectedCode: rejectedCode == null && nullToAbsent ? const Value.absent() : Value(rejectedCode),
    );
  }

  factory PendingRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return PendingRow(
      seq: serializer.fromJson<int>(json['seq']),
      mutationId: serializer.fromJson<String>(json['mutationId']),
      scope: serializer.fromJson<String>(json['scope']),
      entity: serializer.fromJson<String>(json['entity']),
      entityId: serializer.fromJson<String>(json['entityId']),
      type: serializer.fromJson<String>(json['type']),
      fields: serializer.fromJson<String?>(json['fields']),
      wire: serializer.fromJson<String?>(json['wire']),
      createdAt: serializer.fromJson<int>(json['createdAt']),
      attempts: serializer.fromJson<int>(json['attempts']),
      retryAt: serializer.fromJson<int?>(json['retryAt']),
      lastError: serializer.fromJson<String?>(json['lastError']),
      rejectedCode: serializer.fromJson<String?>(json['rejectedCode']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'seq': serializer.toJson<int>(seq),
      'mutationId': serializer.toJson<String>(mutationId),
      'scope': serializer.toJson<String>(scope),
      'entity': serializer.toJson<String>(entity),
      'entityId': serializer.toJson<String>(entityId),
      'type': serializer.toJson<String>(type),
      'fields': serializer.toJson<String?>(fields),
      'wire': serializer.toJson<String?>(wire),
      'createdAt': serializer.toJson<int>(createdAt),
      'attempts': serializer.toJson<int>(attempts),
      'retryAt': serializer.toJson<int?>(retryAt),
      'lastError': serializer.toJson<String?>(lastError),
      'rejectedCode': serializer.toJson<String?>(rejectedCode),
    };
  }

  PendingRow copyWith({
    int? seq,
    String? mutationId,
    String? scope,
    String? entity,
    String? entityId,
    String? type,
    Value<String?> fields = const Value.absent(),
    Value<String?> wire = const Value.absent(),
    int? createdAt,
    int? attempts,
    Value<int?> retryAt = const Value.absent(),
    Value<String?> lastError = const Value.absent(),
    Value<String?> rejectedCode = const Value.absent(),
  }) => PendingRow(
    seq: seq ?? this.seq,
    mutationId: mutationId ?? this.mutationId,
    scope: scope ?? this.scope,
    entity: entity ?? this.entity,
    entityId: entityId ?? this.entityId,
    type: type ?? this.type,
    fields: fields.present ? fields.value : this.fields,
    wire: wire.present ? wire.value : this.wire,
    createdAt: createdAt ?? this.createdAt,
    attempts: attempts ?? this.attempts,
    retryAt: retryAt.present ? retryAt.value : this.retryAt,
    lastError: lastError.present ? lastError.value : this.lastError,
    rejectedCode: rejectedCode.present ? rejectedCode.value : this.rejectedCode,
  );
  PendingRow copyWithCompanion(PendingMutationsCompanion data) {
    return PendingRow(
      seq: data.seq.present ? data.seq.value : this.seq,
      mutationId: data.mutationId.present ? data.mutationId.value : this.mutationId,
      scope: data.scope.present ? data.scope.value : this.scope,
      entity: data.entity.present ? data.entity.value : this.entity,
      entityId: data.entityId.present ? data.entityId.value : this.entityId,
      type: data.type.present ? data.type.value : this.type,
      fields: data.fields.present ? data.fields.value : this.fields,
      wire: data.wire.present ? data.wire.value : this.wire,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      attempts: data.attempts.present ? data.attempts.value : this.attempts,
      retryAt: data.retryAt.present ? data.retryAt.value : this.retryAt,
      lastError: data.lastError.present ? data.lastError.value : this.lastError,
      rejectedCode: data.rejectedCode.present ? data.rejectedCode.value : this.rejectedCode,
    );
  }

  @override
  String toString() {
    return (StringBuffer('PendingRow(')
          ..write('seq: $seq, ')
          ..write('mutationId: $mutationId, ')
          ..write('scope: $scope, ')
          ..write('entity: $entity, ')
          ..write('entityId: $entityId, ')
          ..write('type: $type, ')
          ..write('fields: $fields, ')
          ..write('wire: $wire, ')
          ..write('createdAt: $createdAt, ')
          ..write('attempts: $attempts, ')
          ..write('retryAt: $retryAt, ')
          ..write('lastError: $lastError, ')
          ..write('rejectedCode: $rejectedCode')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    seq,
    mutationId,
    scope,
    entity,
    entityId,
    type,
    fields,
    wire,
    createdAt,
    attempts,
    retryAt,
    lastError,
    rejectedCode,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is PendingRow &&
          other.seq == this.seq &&
          other.mutationId == this.mutationId &&
          other.scope == this.scope &&
          other.entity == this.entity &&
          other.entityId == this.entityId &&
          other.type == this.type &&
          other.fields == this.fields &&
          other.wire == this.wire &&
          other.createdAt == this.createdAt &&
          other.attempts == this.attempts &&
          other.retryAt == this.retryAt &&
          other.lastError == this.lastError &&
          other.rejectedCode == this.rejectedCode);
}

class PendingMutationsCompanion extends UpdateCompanion<PendingRow> {
  final Value<int> seq;
  final Value<String> mutationId;
  final Value<String> scope;
  final Value<String> entity;
  final Value<String> entityId;
  final Value<String> type;
  final Value<String?> fields;
  final Value<String?> wire;
  final Value<int> createdAt;
  final Value<int> attempts;
  final Value<int?> retryAt;
  final Value<String?> lastError;
  final Value<String?> rejectedCode;
  const PendingMutationsCompanion({
    this.seq = const Value.absent(),
    this.mutationId = const Value.absent(),
    this.scope = const Value.absent(),
    this.entity = const Value.absent(),
    this.entityId = const Value.absent(),
    this.type = const Value.absent(),
    this.fields = const Value.absent(),
    this.wire = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.attempts = const Value.absent(),
    this.retryAt = const Value.absent(),
    this.lastError = const Value.absent(),
    this.rejectedCode = const Value.absent(),
  });
  PendingMutationsCompanion.insert({
    this.seq = const Value.absent(),
    required String mutationId,
    this.scope = const Value.absent(),
    required String entity,
    required String entityId,
    required String type,
    this.fields = const Value.absent(),
    this.wire = const Value.absent(),
    required int createdAt,
    this.attempts = const Value.absent(),
    this.retryAt = const Value.absent(),
    this.lastError = const Value.absent(),
    this.rejectedCode = const Value.absent(),
  }) : mutationId = Value(mutationId),
       entity = Value(entity),
       entityId = Value(entityId),
       type = Value(type),
       createdAt = Value(createdAt);
  static Insertable<PendingRow> custom({
    Expression<int>? seq,
    Expression<String>? mutationId,
    Expression<String>? scope,
    Expression<String>? entity,
    Expression<String>? entityId,
    Expression<String>? type,
    Expression<String>? fields,
    Expression<String>? wire,
    Expression<int>? createdAt,
    Expression<int>? attempts,
    Expression<int>? retryAt,
    Expression<String>? lastError,
    Expression<String>? rejectedCode,
  }) {
    return RawValuesInsertable({
      if (seq != null) 'seq': seq,
      if (mutationId != null) 'mutation_id': mutationId,
      if (scope != null) 'scope': scope,
      if (entity != null) 'entity': entity,
      if (entityId != null) 'entity_id': entityId,
      if (type != null) 'type': type,
      if (fields != null) 'fields': fields,
      if (wire != null) 'wire': wire,
      if (createdAt != null) 'created_at': createdAt,
      if (attempts != null) 'attempts': attempts,
      if (retryAt != null) 'retry_at': retryAt,
      if (lastError != null) 'last_error': lastError,
      if (rejectedCode != null) 'rejected_code': rejectedCode,
    });
  }

  PendingMutationsCompanion copyWith({
    Value<int>? seq,
    Value<String>? mutationId,
    Value<String>? scope,
    Value<String>? entity,
    Value<String>? entityId,
    Value<String>? type,
    Value<String?>? fields,
    Value<String?>? wire,
    Value<int>? createdAt,
    Value<int>? attempts,
    Value<int?>? retryAt,
    Value<String?>? lastError,
    Value<String?>? rejectedCode,
  }) {
    return PendingMutationsCompanion(
      seq: seq ?? this.seq,
      mutationId: mutationId ?? this.mutationId,
      scope: scope ?? this.scope,
      entity: entity ?? this.entity,
      entityId: entityId ?? this.entityId,
      type: type ?? this.type,
      fields: fields ?? this.fields,
      wire: wire ?? this.wire,
      createdAt: createdAt ?? this.createdAt,
      attempts: attempts ?? this.attempts,
      retryAt: retryAt ?? this.retryAt,
      lastError: lastError ?? this.lastError,
      rejectedCode: rejectedCode ?? this.rejectedCode,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (seq.present) {
      map['seq'] = Variable<int>(seq.value);
    }
    if (mutationId.present) {
      map['mutation_id'] = Variable<String>(mutationId.value);
    }
    if (scope.present) {
      map['scope'] = Variable<String>(scope.value);
    }
    if (entity.present) {
      map['entity'] = Variable<String>(entity.value);
    }
    if (entityId.present) {
      map['entity_id'] = Variable<String>(entityId.value);
    }
    if (type.present) {
      map['type'] = Variable<String>(type.value);
    }
    if (fields.present) {
      map['fields'] = Variable<String>(fields.value);
    }
    if (wire.present) {
      map['wire'] = Variable<String>(wire.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<int>(createdAt.value);
    }
    if (attempts.present) {
      map['attempts'] = Variable<int>(attempts.value);
    }
    if (retryAt.present) {
      map['retry_at'] = Variable<int>(retryAt.value);
    }
    if (lastError.present) {
      map['last_error'] = Variable<String>(lastError.value);
    }
    if (rejectedCode.present) {
      map['rejected_code'] = Variable<String>(rejectedCode.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('PendingMutationsCompanion(')
          ..write('seq: $seq, ')
          ..write('mutationId: $mutationId, ')
          ..write('scope: $scope, ')
          ..write('entity: $entity, ')
          ..write('entityId: $entityId, ')
          ..write('type: $type, ')
          ..write('fields: $fields, ')
          ..write('wire: $wire, ')
          ..write('createdAt: $createdAt, ')
          ..write('attempts: $attempts, ')
          ..write('retryAt: $retryAt, ')
          ..write('lastError: $lastError, ')
          ..write('rejectedCode: $rejectedCode')
          ..write(')'))
        .toString();
  }
}

class $SyncStateTable extends SyncState with TableInfo<$SyncStateTable, SyncStateRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $SyncStateTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<int> id = GeneratedColumn<int>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _epochMeta = const VerificationMeta('epoch');
  @override
  late final GeneratedColumn<int> epoch = GeneratedColumn<int>(
    'epoch',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _cursorMeta = const VerificationMeta('cursor');
  @override
  late final GeneratedColumn<int> cursor = GeneratedColumn<int>(
    'cursor',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _resyncGenMeta = const VerificationMeta('resyncGen');
  @override
  late final GeneratedColumn<int> resyncGen = GeneratedColumn<int>(
    'resync_gen',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _pushPausedUntilMeta = const VerificationMeta('pushPausedUntil');
  @override
  late final GeneratedColumn<int> pushPausedUntil = GeneratedColumn<int>(
    'push_paused_until',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _pushPauseReasonMeta = const VerificationMeta('pushPauseReason');
  @override
  late final GeneratedColumn<String> pushPauseReason = GeneratedColumn<String>(
    'push_pause_reason',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _attachmentsEnabledMeta = const VerificationMeta('attachmentsEnabled');
  @override
  late final GeneratedColumn<bool> attachmentsEnabled = GeneratedColumn<bool>(
    'attachments_enabled',
    aliasedName,
    true,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("attachments_enabled" IN (0, 1))'),
  );
  static const VerificationMeta _attachmentMaxBytesMeta = const VerificationMeta('attachmentMaxBytes');
  @override
  late final GeneratedColumn<int> attachmentMaxBytes = GeneratedColumn<int>(
    'attachment_max_bytes',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _allowVideoUploadMeta = const VerificationMeta('allowVideoUpload');
  @override
  late final GeneratedColumn<bool> allowVideoUpload = GeneratedColumn<bool>(
    'allow_video_upload',
    aliasedName,
    true,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("allow_video_upload" IN (0, 1))'),
  );
  static const VerificationMeta _sharesEnabledMeta = const VerificationMeta('sharesEnabled');
  @override
  late final GeneratedColumn<bool> sharesEnabled = GeneratedColumn<bool>(
    'shares_enabled',
    aliasedName,
    true,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("shares_enabled" IN (0, 1))'),
  );
  static const VerificationMeta _externalImageProxyMeta = const VerificationMeta('externalImageProxy');
  @override
  late final GeneratedColumn<bool> externalImageProxy = GeneratedColumn<bool>(
    'external_image_proxy',
    aliasedName,
    true,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("external_image_proxy" IN (0, 1))'),
  );
  static const VerificationMeta _vaultPasswordResetMeta = const VerificationMeta('vaultPasswordReset');
  @override
  late final GeneratedColumn<bool> vaultPasswordReset = GeneratedColumn<bool>(
    'vault_password_reset',
    aliasedName,
    true,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("vault_password_reset" IN (0, 1))'),
  );
  static const VerificationMeta _pausedUntilMeta = const VerificationMeta('pausedUntil');
  @override
  late final GeneratedColumn<int> pausedUntil = GeneratedColumn<int>(
    'paused_until',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _pollIntervalSecMeta = const VerificationMeta('pollIntervalSec');
  @override
  late final GeneratedColumn<int> pollIntervalSec = GeneratedColumn<int>(
    'poll_interval_sec',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(60),
  );
  static const VerificationMeta _metaCheckedAtMeta = const VerificationMeta('metaCheckedAt');
  @override
  late final GeneratedColumn<int> metaCheckedAt = GeneratedColumn<int>(
    'meta_checked_at',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _lastSyncedAtMeta = const VerificationMeta('lastSyncedAt');
  @override
  late final GeneratedColumn<int> lastSyncedAt = GeneratedColumn<int>(
    'last_synced_at',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _vaultEpochMeta = const VerificationMeta('vaultEpoch');
  @override
  late final GeneratedColumn<int> vaultEpoch = GeneratedColumn<int>(
    'vault_epoch',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _vaultCursorMeta = const VerificationMeta('vaultCursor');
  @override
  late final GeneratedColumn<int> vaultCursor = GeneratedColumn<int>(
    'vault_cursor',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _vaultResyncGenMeta = const VerificationMeta('vaultResyncGen');
  @override
  late final GeneratedColumn<int> vaultResyncGen = GeneratedColumn<int>(
    'vault_resync_gen',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _vaultVkIdMeta = const VerificationMeta('vaultVkId');
  @override
  late final GeneratedColumn<String> vaultVkId = GeneratedColumn<String>(
    'vault_vk_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _zoneMoveMeta = const VerificationMeta('zoneMove');
  @override
  late final GeneratedColumn<String> zoneMove = GeneratedColumn<String>(
    'zone_move',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _otpIdMeta = const VerificationMeta('otpId');
  @override
  late final GeneratedColumn<String> otpId = GeneratedColumn<String>(
    'otp_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _otpCapableMeta = const VerificationMeta('otpCapable');
  @override
  late final GeneratedColumn<bool> otpCapable = GeneratedColumn<bool>(
    'otp_capable',
    aliasedName,
    true,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("otp_capable" IN (0, 1))'),
  );
  static const VerificationMeta _otpEpochMeta = const VerificationMeta('otpEpoch');
  @override
  late final GeneratedColumn<int> otpEpoch = GeneratedColumn<int>(
    'otp_epoch',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _otpCursorMeta = const VerificationMeta('otpCursor');
  @override
  late final GeneratedColumn<int> otpCursor = GeneratedColumn<int>(
    'otp_cursor',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _otpAfterMeta = const VerificationMeta('otpAfter');
  @override
  late final GeneratedColumn<String> otpAfter = GeneratedColumn<String>(
    'otp_after',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _otpResyncGenMeta = const VerificationMeta('otpResyncGen');
  @override
  late final GeneratedColumn<int> otpResyncGen = GeneratedColumn<int>(
    'otp_resync_gen',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    epoch,
    cursor,
    resyncGen,
    pushPausedUntil,
    pushPauseReason,
    attachmentsEnabled,
    attachmentMaxBytes,
    allowVideoUpload,
    sharesEnabled,
    externalImageProxy,
    vaultPasswordReset,
    pausedUntil,
    pollIntervalSec,
    metaCheckedAt,
    lastSyncedAt,
    vaultEpoch,
    vaultCursor,
    vaultResyncGen,
    vaultVkId,
    zoneMove,
    otpId,
    otpCapable,
    otpEpoch,
    otpCursor,
    otpAfter,
    otpResyncGen,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'sync_state';
  @override
  VerificationContext validateIntegrity(Insertable<SyncStateRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    }
    if (data.containsKey('epoch')) {
      context.handle(_epochMeta, epoch.isAcceptableOrUnknown(data['epoch']!, _epochMeta));
    }
    if (data.containsKey('cursor')) {
      context.handle(_cursorMeta, cursor.isAcceptableOrUnknown(data['cursor']!, _cursorMeta));
    }
    if (data.containsKey('resync_gen')) {
      context.handle(_resyncGenMeta, resyncGen.isAcceptableOrUnknown(data['resync_gen']!, _resyncGenMeta));
    }
    if (data.containsKey('push_paused_until')) {
      context.handle(
        _pushPausedUntilMeta,
        pushPausedUntil.isAcceptableOrUnknown(data['push_paused_until']!, _pushPausedUntilMeta),
      );
    }
    if (data.containsKey('push_pause_reason')) {
      context.handle(
        _pushPauseReasonMeta,
        pushPauseReason.isAcceptableOrUnknown(data['push_pause_reason']!, _pushPauseReasonMeta),
      );
    }
    if (data.containsKey('attachments_enabled')) {
      context.handle(
        _attachmentsEnabledMeta,
        attachmentsEnabled.isAcceptableOrUnknown(data['attachments_enabled']!, _attachmentsEnabledMeta),
      );
    }
    if (data.containsKey('attachment_max_bytes')) {
      context.handle(
        _attachmentMaxBytesMeta,
        attachmentMaxBytes.isAcceptableOrUnknown(data['attachment_max_bytes']!, _attachmentMaxBytesMeta),
      );
    }
    if (data.containsKey('allow_video_upload')) {
      context.handle(
        _allowVideoUploadMeta,
        allowVideoUpload.isAcceptableOrUnknown(data['allow_video_upload']!, _allowVideoUploadMeta),
      );
    }
    if (data.containsKey('shares_enabled')) {
      context.handle(
        _sharesEnabledMeta,
        sharesEnabled.isAcceptableOrUnknown(data['shares_enabled']!, _sharesEnabledMeta),
      );
    }
    if (data.containsKey('external_image_proxy')) {
      context.handle(
        _externalImageProxyMeta,
        externalImageProxy.isAcceptableOrUnknown(data['external_image_proxy']!, _externalImageProxyMeta),
      );
    }
    if (data.containsKey('vault_password_reset')) {
      context.handle(
        _vaultPasswordResetMeta,
        vaultPasswordReset.isAcceptableOrUnknown(data['vault_password_reset']!, _vaultPasswordResetMeta),
      );
    }
    if (data.containsKey('paused_until')) {
      context.handle(_pausedUntilMeta, pausedUntil.isAcceptableOrUnknown(data['paused_until']!, _pausedUntilMeta));
    }
    if (data.containsKey('poll_interval_sec')) {
      context.handle(
        _pollIntervalSecMeta,
        pollIntervalSec.isAcceptableOrUnknown(data['poll_interval_sec']!, _pollIntervalSecMeta),
      );
    }
    if (data.containsKey('meta_checked_at')) {
      context.handle(
        _metaCheckedAtMeta,
        metaCheckedAt.isAcceptableOrUnknown(data['meta_checked_at']!, _metaCheckedAtMeta),
      );
    }
    if (data.containsKey('last_synced_at')) {
      context.handle(_lastSyncedAtMeta, lastSyncedAt.isAcceptableOrUnknown(data['last_synced_at']!, _lastSyncedAtMeta));
    }
    if (data.containsKey('vault_epoch')) {
      context.handle(_vaultEpochMeta, vaultEpoch.isAcceptableOrUnknown(data['vault_epoch']!, _vaultEpochMeta));
    }
    if (data.containsKey('vault_cursor')) {
      context.handle(_vaultCursorMeta, vaultCursor.isAcceptableOrUnknown(data['vault_cursor']!, _vaultCursorMeta));
    }
    if (data.containsKey('vault_resync_gen')) {
      context.handle(
        _vaultResyncGenMeta,
        vaultResyncGen.isAcceptableOrUnknown(data['vault_resync_gen']!, _vaultResyncGenMeta),
      );
    }
    if (data.containsKey('vault_vk_id')) {
      context.handle(_vaultVkIdMeta, vaultVkId.isAcceptableOrUnknown(data['vault_vk_id']!, _vaultVkIdMeta));
    }
    if (data.containsKey('zone_move')) {
      context.handle(_zoneMoveMeta, zoneMove.isAcceptableOrUnknown(data['zone_move']!, _zoneMoveMeta));
    }
    if (data.containsKey('otp_id')) {
      context.handle(_otpIdMeta, otpId.isAcceptableOrUnknown(data['otp_id']!, _otpIdMeta));
    }
    if (data.containsKey('otp_capable')) {
      context.handle(_otpCapableMeta, otpCapable.isAcceptableOrUnknown(data['otp_capable']!, _otpCapableMeta));
    }
    if (data.containsKey('otp_epoch')) {
      context.handle(_otpEpochMeta, otpEpoch.isAcceptableOrUnknown(data['otp_epoch']!, _otpEpochMeta));
    }
    if (data.containsKey('otp_cursor')) {
      context.handle(_otpCursorMeta, otpCursor.isAcceptableOrUnknown(data['otp_cursor']!, _otpCursorMeta));
    }
    if (data.containsKey('otp_after')) {
      context.handle(_otpAfterMeta, otpAfter.isAcceptableOrUnknown(data['otp_after']!, _otpAfterMeta));
    }
    if (data.containsKey('otp_resync_gen')) {
      context.handle(_otpResyncGenMeta, otpResyncGen.isAcceptableOrUnknown(data['otp_resync_gen']!, _otpResyncGenMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  SyncStateRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return SyncStateRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}id'])!,
      epoch: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}epoch']),
      cursor: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}cursor'])!,
      resyncGen: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}resync_gen']),
      pushPausedUntil: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}push_paused_until']),
      pushPauseReason: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}push_pause_reason'],
      ),
      attachmentsEnabled: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}attachments_enabled'],
      ),
      attachmentMaxBytes: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}attachment_max_bytes'],
      ),
      allowVideoUpload: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}allow_video_upload'],
      ),
      sharesEnabled: attachedDatabase.typeMapping.read(DriftSqlType.bool, data['${effectivePrefix}shares_enabled']),
      externalImageProxy: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}external_image_proxy'],
      ),
      vaultPasswordReset: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}vault_password_reset'],
      ),
      pausedUntil: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}paused_until']),
      pollIntervalSec: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}poll_interval_sec'],
      )!,
      metaCheckedAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}meta_checked_at']),
      lastSyncedAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}last_synced_at']),
      vaultEpoch: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}vault_epoch']),
      vaultCursor: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}vault_cursor'])!,
      vaultResyncGen: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}vault_resync_gen']),
      vaultVkId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}vault_vk_id']),
      zoneMove: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}zone_move']),
      otpId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}otp_id']),
      otpCapable: attachedDatabase.typeMapping.read(DriftSqlType.bool, data['${effectivePrefix}otp_capable']),
      otpEpoch: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}otp_epoch']),
      otpCursor: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}otp_cursor'])!,
      otpAfter: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}otp_after']),
      otpResyncGen: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}otp_resync_gen']),
    );
  }

  @override
  $SyncStateTable createAlias(String alias) {
    return $SyncStateTable(attachedDatabase, alias);
  }
}

class SyncStateRow extends DataClass implements Insertable<SyncStateRow> {
  final int id;

  /// 服务端的纪元；还没同步过时为 null（第 8.2 节）
  final int? epoch;

  /// 普通流的游标
  final int cursor;

  /// 正在做全量重同步时是这一轮的编号，否则为 null。做到一半被打断，下次接着做
  final int? resyncGen;

  /// 写保护、额度用完时，到这个时间之前不推送
  final int? pushPausedUntil;

  /// 推送为什么暂停：服务端的错误码（write_protected、quota_exhausted、rate_limited），编辑页的保存状态按它说
  final String? pushPauseReason;

  /// 实例有没有启用附件（meta 的 capabilities 里有 `attachments`）。还没读到时为 null，按启用了算
  final bool? attachmentsEnabled;

  /// 附件的限额（`GET /instance/settings` 的 limits）：单个附件的上限、允许不允许上传视频。还没读到时为 null，
  /// 只靠服务端检查（docs/11-attachments.md 第 5 节）
  final int? attachmentMaxBytes;
  final bool? allowVideoUpload;

  /// 实例能不能分享（meta 的 capabilities 里有 `shares`，「分享页每日请求预算」是 0 时没有）。还没读到时为 null，按能算
  final bool? sharesEnabled;

  /// 实例能不能代取外部图片（meta 的 capabilities 里有 `external_image_proxy`，D50）。还没读到时为 null，按不能算
  /// （设置里不给「安全加载」）
  final bool? externalImageProxy;

  /// 实例认不认「凭恢复密钥设新的二级密码」（meta 的 capabilities 里有 `vault_password_reset`）。还没读到时为 null，按不认算
  final bool? vaultPasswordReset;

  /// 今天的请求额度用完时，到这个时间之前什么请求都不发
  final int? pausedUntil;

  /// 前台探测的间隔，来自 meta 的 client_hints.sync_poll_interval_sec
  final int pollIntervalSec;

  /// 最近一次核对 meta（instance_id、探测间隔）的时间
  final int? metaCheckedAt;
  final int? lastSyncedAt;

  /// 私密流（M11）：纪元、游标、全量重同步的编号，规则和普通流的三项一样
  final int? vaultEpoch;
  final int vaultCursor;
  final int? vaultResyncGen;

  /// 本地的私密数据属于哪一把 Vault Key。解锁时拿到的不一样，说明私密笔记本在别处重建过：本地的私密数据全部清掉
  final String? vaultVkId;

  /// 普通区和私密笔记本之间没做完的那次移动的记录（JSON，App 的 zone_move.dart 读写）。只有 id 和做到了哪一步，
  /// 没有明文；没有时为 null（M12，D44）
  final String? zoneMove;

  /// 验证码器的流（M13）：本地的条目属于哪一个验证码器（启用时生成的 otp_id，和附加认证数据绑定）。和服务端的不一样时
  /// 不同步，由界面处理（别处停用后重新启用过）
  final String? otpId;

  /// 实例支不支持验证码器（meta 的 capabilities 里有 `otp`）。还没读到时为 null，按不支持算（App 不显示入口）
  final bool? otpCapable;
  final int? otpEpoch;

  /// 验证码器的游标是「序号加 id」：断在一个序号中间时 [otpAfter] 是这一页最后一条的 id（docs/09-sync-protocol.md 第 12 节）
  final int otpCursor;
  final String? otpAfter;
  final int? otpResyncGen;
  const SyncStateRow({
    required this.id,
    this.epoch,
    required this.cursor,
    this.resyncGen,
    this.pushPausedUntil,
    this.pushPauseReason,
    this.attachmentsEnabled,
    this.attachmentMaxBytes,
    this.allowVideoUpload,
    this.sharesEnabled,
    this.externalImageProxy,
    this.vaultPasswordReset,
    this.pausedUntil,
    required this.pollIntervalSec,
    this.metaCheckedAt,
    this.lastSyncedAt,
    this.vaultEpoch,
    required this.vaultCursor,
    this.vaultResyncGen,
    this.vaultVkId,
    this.zoneMove,
    this.otpId,
    this.otpCapable,
    this.otpEpoch,
    required this.otpCursor,
    this.otpAfter,
    this.otpResyncGen,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<int>(id);
    if (!nullToAbsent || epoch != null) {
      map['epoch'] = Variable<int>(epoch);
    }
    map['cursor'] = Variable<int>(cursor);
    if (!nullToAbsent || resyncGen != null) {
      map['resync_gen'] = Variable<int>(resyncGen);
    }
    if (!nullToAbsent || pushPausedUntil != null) {
      map['push_paused_until'] = Variable<int>(pushPausedUntil);
    }
    if (!nullToAbsent || pushPauseReason != null) {
      map['push_pause_reason'] = Variable<String>(pushPauseReason);
    }
    if (!nullToAbsent || attachmentsEnabled != null) {
      map['attachments_enabled'] = Variable<bool>(attachmentsEnabled);
    }
    if (!nullToAbsent || attachmentMaxBytes != null) {
      map['attachment_max_bytes'] = Variable<int>(attachmentMaxBytes);
    }
    if (!nullToAbsent || allowVideoUpload != null) {
      map['allow_video_upload'] = Variable<bool>(allowVideoUpload);
    }
    if (!nullToAbsent || sharesEnabled != null) {
      map['shares_enabled'] = Variable<bool>(sharesEnabled);
    }
    if (!nullToAbsent || externalImageProxy != null) {
      map['external_image_proxy'] = Variable<bool>(externalImageProxy);
    }
    if (!nullToAbsent || vaultPasswordReset != null) {
      map['vault_password_reset'] = Variable<bool>(vaultPasswordReset);
    }
    if (!nullToAbsent || pausedUntil != null) {
      map['paused_until'] = Variable<int>(pausedUntil);
    }
    map['poll_interval_sec'] = Variable<int>(pollIntervalSec);
    if (!nullToAbsent || metaCheckedAt != null) {
      map['meta_checked_at'] = Variable<int>(metaCheckedAt);
    }
    if (!nullToAbsent || lastSyncedAt != null) {
      map['last_synced_at'] = Variable<int>(lastSyncedAt);
    }
    if (!nullToAbsent || vaultEpoch != null) {
      map['vault_epoch'] = Variable<int>(vaultEpoch);
    }
    map['vault_cursor'] = Variable<int>(vaultCursor);
    if (!nullToAbsent || vaultResyncGen != null) {
      map['vault_resync_gen'] = Variable<int>(vaultResyncGen);
    }
    if (!nullToAbsent || vaultVkId != null) {
      map['vault_vk_id'] = Variable<String>(vaultVkId);
    }
    if (!nullToAbsent || zoneMove != null) {
      map['zone_move'] = Variable<String>(zoneMove);
    }
    if (!nullToAbsent || otpId != null) {
      map['otp_id'] = Variable<String>(otpId);
    }
    if (!nullToAbsent || otpCapable != null) {
      map['otp_capable'] = Variable<bool>(otpCapable);
    }
    if (!nullToAbsent || otpEpoch != null) {
      map['otp_epoch'] = Variable<int>(otpEpoch);
    }
    map['otp_cursor'] = Variable<int>(otpCursor);
    if (!nullToAbsent || otpAfter != null) {
      map['otp_after'] = Variable<String>(otpAfter);
    }
    if (!nullToAbsent || otpResyncGen != null) {
      map['otp_resync_gen'] = Variable<int>(otpResyncGen);
    }
    return map;
  }

  SyncStateCompanion toCompanion(bool nullToAbsent) {
    return SyncStateCompanion(
      id: Value(id),
      epoch: epoch == null && nullToAbsent ? const Value.absent() : Value(epoch),
      cursor: Value(cursor),
      resyncGen: resyncGen == null && nullToAbsent ? const Value.absent() : Value(resyncGen),
      pushPausedUntil: pushPausedUntil == null && nullToAbsent ? const Value.absent() : Value(pushPausedUntil),
      pushPauseReason: pushPauseReason == null && nullToAbsent ? const Value.absent() : Value(pushPauseReason),
      attachmentsEnabled: attachmentsEnabled == null && nullToAbsent ? const Value.absent() : Value(attachmentsEnabled),
      attachmentMaxBytes: attachmentMaxBytes == null && nullToAbsent ? const Value.absent() : Value(attachmentMaxBytes),
      allowVideoUpload: allowVideoUpload == null && nullToAbsent ? const Value.absent() : Value(allowVideoUpload),
      sharesEnabled: sharesEnabled == null && nullToAbsent ? const Value.absent() : Value(sharesEnabled),
      externalImageProxy: externalImageProxy == null && nullToAbsent ? const Value.absent() : Value(externalImageProxy),
      vaultPasswordReset: vaultPasswordReset == null && nullToAbsent ? const Value.absent() : Value(vaultPasswordReset),
      pausedUntil: pausedUntil == null && nullToAbsent ? const Value.absent() : Value(pausedUntil),
      pollIntervalSec: Value(pollIntervalSec),
      metaCheckedAt: metaCheckedAt == null && nullToAbsent ? const Value.absent() : Value(metaCheckedAt),
      lastSyncedAt: lastSyncedAt == null && nullToAbsent ? const Value.absent() : Value(lastSyncedAt),
      vaultEpoch: vaultEpoch == null && nullToAbsent ? const Value.absent() : Value(vaultEpoch),
      vaultCursor: Value(vaultCursor),
      vaultResyncGen: vaultResyncGen == null && nullToAbsent ? const Value.absent() : Value(vaultResyncGen),
      vaultVkId: vaultVkId == null && nullToAbsent ? const Value.absent() : Value(vaultVkId),
      zoneMove: zoneMove == null && nullToAbsent ? const Value.absent() : Value(zoneMove),
      otpId: otpId == null && nullToAbsent ? const Value.absent() : Value(otpId),
      otpCapable: otpCapable == null && nullToAbsent ? const Value.absent() : Value(otpCapable),
      otpEpoch: otpEpoch == null && nullToAbsent ? const Value.absent() : Value(otpEpoch),
      otpCursor: Value(otpCursor),
      otpAfter: otpAfter == null && nullToAbsent ? const Value.absent() : Value(otpAfter),
      otpResyncGen: otpResyncGen == null && nullToAbsent ? const Value.absent() : Value(otpResyncGen),
    );
  }

  factory SyncStateRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return SyncStateRow(
      id: serializer.fromJson<int>(json['id']),
      epoch: serializer.fromJson<int?>(json['epoch']),
      cursor: serializer.fromJson<int>(json['cursor']),
      resyncGen: serializer.fromJson<int?>(json['resyncGen']),
      pushPausedUntil: serializer.fromJson<int?>(json['pushPausedUntil']),
      pushPauseReason: serializer.fromJson<String?>(json['pushPauseReason']),
      attachmentsEnabled: serializer.fromJson<bool?>(json['attachmentsEnabled']),
      attachmentMaxBytes: serializer.fromJson<int?>(json['attachmentMaxBytes']),
      allowVideoUpload: serializer.fromJson<bool?>(json['allowVideoUpload']),
      sharesEnabled: serializer.fromJson<bool?>(json['sharesEnabled']),
      externalImageProxy: serializer.fromJson<bool?>(json['externalImageProxy']),
      vaultPasswordReset: serializer.fromJson<bool?>(json['vaultPasswordReset']),
      pausedUntil: serializer.fromJson<int?>(json['pausedUntil']),
      pollIntervalSec: serializer.fromJson<int>(json['pollIntervalSec']),
      metaCheckedAt: serializer.fromJson<int?>(json['metaCheckedAt']),
      lastSyncedAt: serializer.fromJson<int?>(json['lastSyncedAt']),
      vaultEpoch: serializer.fromJson<int?>(json['vaultEpoch']),
      vaultCursor: serializer.fromJson<int>(json['vaultCursor']),
      vaultResyncGen: serializer.fromJson<int?>(json['vaultResyncGen']),
      vaultVkId: serializer.fromJson<String?>(json['vaultVkId']),
      zoneMove: serializer.fromJson<String?>(json['zoneMove']),
      otpId: serializer.fromJson<String?>(json['otpId']),
      otpCapable: serializer.fromJson<bool?>(json['otpCapable']),
      otpEpoch: serializer.fromJson<int?>(json['otpEpoch']),
      otpCursor: serializer.fromJson<int>(json['otpCursor']),
      otpAfter: serializer.fromJson<String?>(json['otpAfter']),
      otpResyncGen: serializer.fromJson<int?>(json['otpResyncGen']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<int>(id),
      'epoch': serializer.toJson<int?>(epoch),
      'cursor': serializer.toJson<int>(cursor),
      'resyncGen': serializer.toJson<int?>(resyncGen),
      'pushPausedUntil': serializer.toJson<int?>(pushPausedUntil),
      'pushPauseReason': serializer.toJson<String?>(pushPauseReason),
      'attachmentsEnabled': serializer.toJson<bool?>(attachmentsEnabled),
      'attachmentMaxBytes': serializer.toJson<int?>(attachmentMaxBytes),
      'allowVideoUpload': serializer.toJson<bool?>(allowVideoUpload),
      'sharesEnabled': serializer.toJson<bool?>(sharesEnabled),
      'externalImageProxy': serializer.toJson<bool?>(externalImageProxy),
      'vaultPasswordReset': serializer.toJson<bool?>(vaultPasswordReset),
      'pausedUntil': serializer.toJson<int?>(pausedUntil),
      'pollIntervalSec': serializer.toJson<int>(pollIntervalSec),
      'metaCheckedAt': serializer.toJson<int?>(metaCheckedAt),
      'lastSyncedAt': serializer.toJson<int?>(lastSyncedAt),
      'vaultEpoch': serializer.toJson<int?>(vaultEpoch),
      'vaultCursor': serializer.toJson<int>(vaultCursor),
      'vaultResyncGen': serializer.toJson<int?>(vaultResyncGen),
      'vaultVkId': serializer.toJson<String?>(vaultVkId),
      'zoneMove': serializer.toJson<String?>(zoneMove),
      'otpId': serializer.toJson<String?>(otpId),
      'otpCapable': serializer.toJson<bool?>(otpCapable),
      'otpEpoch': serializer.toJson<int?>(otpEpoch),
      'otpCursor': serializer.toJson<int>(otpCursor),
      'otpAfter': serializer.toJson<String?>(otpAfter),
      'otpResyncGen': serializer.toJson<int?>(otpResyncGen),
    };
  }

  SyncStateRow copyWith({
    int? id,
    Value<int?> epoch = const Value.absent(),
    int? cursor,
    Value<int?> resyncGen = const Value.absent(),
    Value<int?> pushPausedUntil = const Value.absent(),
    Value<String?> pushPauseReason = const Value.absent(),
    Value<bool?> attachmentsEnabled = const Value.absent(),
    Value<int?> attachmentMaxBytes = const Value.absent(),
    Value<bool?> allowVideoUpload = const Value.absent(),
    Value<bool?> sharesEnabled = const Value.absent(),
    Value<bool?> externalImageProxy = const Value.absent(),
    Value<bool?> vaultPasswordReset = const Value.absent(),
    Value<int?> pausedUntil = const Value.absent(),
    int? pollIntervalSec,
    Value<int?> metaCheckedAt = const Value.absent(),
    Value<int?> lastSyncedAt = const Value.absent(),
    Value<int?> vaultEpoch = const Value.absent(),
    int? vaultCursor,
    Value<int?> vaultResyncGen = const Value.absent(),
    Value<String?> vaultVkId = const Value.absent(),
    Value<String?> zoneMove = const Value.absent(),
    Value<String?> otpId = const Value.absent(),
    Value<bool?> otpCapable = const Value.absent(),
    Value<int?> otpEpoch = const Value.absent(),
    int? otpCursor,
    Value<String?> otpAfter = const Value.absent(),
    Value<int?> otpResyncGen = const Value.absent(),
  }) => SyncStateRow(
    id: id ?? this.id,
    epoch: epoch.present ? epoch.value : this.epoch,
    cursor: cursor ?? this.cursor,
    resyncGen: resyncGen.present ? resyncGen.value : this.resyncGen,
    pushPausedUntil: pushPausedUntil.present ? pushPausedUntil.value : this.pushPausedUntil,
    pushPauseReason: pushPauseReason.present ? pushPauseReason.value : this.pushPauseReason,
    attachmentsEnabled: attachmentsEnabled.present ? attachmentsEnabled.value : this.attachmentsEnabled,
    attachmentMaxBytes: attachmentMaxBytes.present ? attachmentMaxBytes.value : this.attachmentMaxBytes,
    allowVideoUpload: allowVideoUpload.present ? allowVideoUpload.value : this.allowVideoUpload,
    sharesEnabled: sharesEnabled.present ? sharesEnabled.value : this.sharesEnabled,
    externalImageProxy: externalImageProxy.present ? externalImageProxy.value : this.externalImageProxy,
    vaultPasswordReset: vaultPasswordReset.present ? vaultPasswordReset.value : this.vaultPasswordReset,
    pausedUntil: pausedUntil.present ? pausedUntil.value : this.pausedUntil,
    pollIntervalSec: pollIntervalSec ?? this.pollIntervalSec,
    metaCheckedAt: metaCheckedAt.present ? metaCheckedAt.value : this.metaCheckedAt,
    lastSyncedAt: lastSyncedAt.present ? lastSyncedAt.value : this.lastSyncedAt,
    vaultEpoch: vaultEpoch.present ? vaultEpoch.value : this.vaultEpoch,
    vaultCursor: vaultCursor ?? this.vaultCursor,
    vaultResyncGen: vaultResyncGen.present ? vaultResyncGen.value : this.vaultResyncGen,
    vaultVkId: vaultVkId.present ? vaultVkId.value : this.vaultVkId,
    zoneMove: zoneMove.present ? zoneMove.value : this.zoneMove,
    otpId: otpId.present ? otpId.value : this.otpId,
    otpCapable: otpCapable.present ? otpCapable.value : this.otpCapable,
    otpEpoch: otpEpoch.present ? otpEpoch.value : this.otpEpoch,
    otpCursor: otpCursor ?? this.otpCursor,
    otpAfter: otpAfter.present ? otpAfter.value : this.otpAfter,
    otpResyncGen: otpResyncGen.present ? otpResyncGen.value : this.otpResyncGen,
  );
  SyncStateRow copyWithCompanion(SyncStateCompanion data) {
    return SyncStateRow(
      id: data.id.present ? data.id.value : this.id,
      epoch: data.epoch.present ? data.epoch.value : this.epoch,
      cursor: data.cursor.present ? data.cursor.value : this.cursor,
      resyncGen: data.resyncGen.present ? data.resyncGen.value : this.resyncGen,
      pushPausedUntil: data.pushPausedUntil.present ? data.pushPausedUntil.value : this.pushPausedUntil,
      pushPauseReason: data.pushPauseReason.present ? data.pushPauseReason.value : this.pushPauseReason,
      attachmentsEnabled: data.attachmentsEnabled.present ? data.attachmentsEnabled.value : this.attachmentsEnabled,
      attachmentMaxBytes: data.attachmentMaxBytes.present ? data.attachmentMaxBytes.value : this.attachmentMaxBytes,
      allowVideoUpload: data.allowVideoUpload.present ? data.allowVideoUpload.value : this.allowVideoUpload,
      sharesEnabled: data.sharesEnabled.present ? data.sharesEnabled.value : this.sharesEnabled,
      externalImageProxy: data.externalImageProxy.present ? data.externalImageProxy.value : this.externalImageProxy,
      vaultPasswordReset: data.vaultPasswordReset.present ? data.vaultPasswordReset.value : this.vaultPasswordReset,
      pausedUntil: data.pausedUntil.present ? data.pausedUntil.value : this.pausedUntil,
      pollIntervalSec: data.pollIntervalSec.present ? data.pollIntervalSec.value : this.pollIntervalSec,
      metaCheckedAt: data.metaCheckedAt.present ? data.metaCheckedAt.value : this.metaCheckedAt,
      lastSyncedAt: data.lastSyncedAt.present ? data.lastSyncedAt.value : this.lastSyncedAt,
      vaultEpoch: data.vaultEpoch.present ? data.vaultEpoch.value : this.vaultEpoch,
      vaultCursor: data.vaultCursor.present ? data.vaultCursor.value : this.vaultCursor,
      vaultResyncGen: data.vaultResyncGen.present ? data.vaultResyncGen.value : this.vaultResyncGen,
      vaultVkId: data.vaultVkId.present ? data.vaultVkId.value : this.vaultVkId,
      zoneMove: data.zoneMove.present ? data.zoneMove.value : this.zoneMove,
      otpId: data.otpId.present ? data.otpId.value : this.otpId,
      otpCapable: data.otpCapable.present ? data.otpCapable.value : this.otpCapable,
      otpEpoch: data.otpEpoch.present ? data.otpEpoch.value : this.otpEpoch,
      otpCursor: data.otpCursor.present ? data.otpCursor.value : this.otpCursor,
      otpAfter: data.otpAfter.present ? data.otpAfter.value : this.otpAfter,
      otpResyncGen: data.otpResyncGen.present ? data.otpResyncGen.value : this.otpResyncGen,
    );
  }

  @override
  String toString() {
    return (StringBuffer('SyncStateRow(')
          ..write('id: $id, ')
          ..write('epoch: $epoch, ')
          ..write('cursor: $cursor, ')
          ..write('resyncGen: $resyncGen, ')
          ..write('pushPausedUntil: $pushPausedUntil, ')
          ..write('pushPauseReason: $pushPauseReason, ')
          ..write('attachmentsEnabled: $attachmentsEnabled, ')
          ..write('attachmentMaxBytes: $attachmentMaxBytes, ')
          ..write('allowVideoUpload: $allowVideoUpload, ')
          ..write('sharesEnabled: $sharesEnabled, ')
          ..write('externalImageProxy: $externalImageProxy, ')
          ..write('vaultPasswordReset: $vaultPasswordReset, ')
          ..write('pausedUntil: $pausedUntil, ')
          ..write('pollIntervalSec: $pollIntervalSec, ')
          ..write('metaCheckedAt: $metaCheckedAt, ')
          ..write('lastSyncedAt: $lastSyncedAt, ')
          ..write('vaultEpoch: $vaultEpoch, ')
          ..write('vaultCursor: $vaultCursor, ')
          ..write('vaultResyncGen: $vaultResyncGen, ')
          ..write('vaultVkId: $vaultVkId, ')
          ..write('zoneMove: $zoneMove, ')
          ..write('otpId: $otpId, ')
          ..write('otpCapable: $otpCapable, ')
          ..write('otpEpoch: $otpEpoch, ')
          ..write('otpCursor: $otpCursor, ')
          ..write('otpAfter: $otpAfter, ')
          ..write('otpResyncGen: $otpResyncGen')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hashAll([
    id,
    epoch,
    cursor,
    resyncGen,
    pushPausedUntil,
    pushPauseReason,
    attachmentsEnabled,
    attachmentMaxBytes,
    allowVideoUpload,
    sharesEnabled,
    externalImageProxy,
    vaultPasswordReset,
    pausedUntil,
    pollIntervalSec,
    metaCheckedAt,
    lastSyncedAt,
    vaultEpoch,
    vaultCursor,
    vaultResyncGen,
    vaultVkId,
    zoneMove,
    otpId,
    otpCapable,
    otpEpoch,
    otpCursor,
    otpAfter,
    otpResyncGen,
  ]);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is SyncStateRow &&
          other.id == this.id &&
          other.epoch == this.epoch &&
          other.cursor == this.cursor &&
          other.resyncGen == this.resyncGen &&
          other.pushPausedUntil == this.pushPausedUntil &&
          other.pushPauseReason == this.pushPauseReason &&
          other.attachmentsEnabled == this.attachmentsEnabled &&
          other.attachmentMaxBytes == this.attachmentMaxBytes &&
          other.allowVideoUpload == this.allowVideoUpload &&
          other.sharesEnabled == this.sharesEnabled &&
          other.externalImageProxy == this.externalImageProxy &&
          other.vaultPasswordReset == this.vaultPasswordReset &&
          other.pausedUntil == this.pausedUntil &&
          other.pollIntervalSec == this.pollIntervalSec &&
          other.metaCheckedAt == this.metaCheckedAt &&
          other.lastSyncedAt == this.lastSyncedAt &&
          other.vaultEpoch == this.vaultEpoch &&
          other.vaultCursor == this.vaultCursor &&
          other.vaultResyncGen == this.vaultResyncGen &&
          other.vaultVkId == this.vaultVkId &&
          other.zoneMove == this.zoneMove &&
          other.otpId == this.otpId &&
          other.otpCapable == this.otpCapable &&
          other.otpEpoch == this.otpEpoch &&
          other.otpCursor == this.otpCursor &&
          other.otpAfter == this.otpAfter &&
          other.otpResyncGen == this.otpResyncGen);
}

class SyncStateCompanion extends UpdateCompanion<SyncStateRow> {
  final Value<int> id;
  final Value<int?> epoch;
  final Value<int> cursor;
  final Value<int?> resyncGen;
  final Value<int?> pushPausedUntil;
  final Value<String?> pushPauseReason;
  final Value<bool?> attachmentsEnabled;
  final Value<int?> attachmentMaxBytes;
  final Value<bool?> allowVideoUpload;
  final Value<bool?> sharesEnabled;
  final Value<bool?> externalImageProxy;
  final Value<bool?> vaultPasswordReset;
  final Value<int?> pausedUntil;
  final Value<int> pollIntervalSec;
  final Value<int?> metaCheckedAt;
  final Value<int?> lastSyncedAt;
  final Value<int?> vaultEpoch;
  final Value<int> vaultCursor;
  final Value<int?> vaultResyncGen;
  final Value<String?> vaultVkId;
  final Value<String?> zoneMove;
  final Value<String?> otpId;
  final Value<bool?> otpCapable;
  final Value<int?> otpEpoch;
  final Value<int> otpCursor;
  final Value<String?> otpAfter;
  final Value<int?> otpResyncGen;
  const SyncStateCompanion({
    this.id = const Value.absent(),
    this.epoch = const Value.absent(),
    this.cursor = const Value.absent(),
    this.resyncGen = const Value.absent(),
    this.pushPausedUntil = const Value.absent(),
    this.pushPauseReason = const Value.absent(),
    this.attachmentsEnabled = const Value.absent(),
    this.attachmentMaxBytes = const Value.absent(),
    this.allowVideoUpload = const Value.absent(),
    this.sharesEnabled = const Value.absent(),
    this.externalImageProxy = const Value.absent(),
    this.vaultPasswordReset = const Value.absent(),
    this.pausedUntil = const Value.absent(),
    this.pollIntervalSec = const Value.absent(),
    this.metaCheckedAt = const Value.absent(),
    this.lastSyncedAt = const Value.absent(),
    this.vaultEpoch = const Value.absent(),
    this.vaultCursor = const Value.absent(),
    this.vaultResyncGen = const Value.absent(),
    this.vaultVkId = const Value.absent(),
    this.zoneMove = const Value.absent(),
    this.otpId = const Value.absent(),
    this.otpCapable = const Value.absent(),
    this.otpEpoch = const Value.absent(),
    this.otpCursor = const Value.absent(),
    this.otpAfter = const Value.absent(),
    this.otpResyncGen = const Value.absent(),
  });
  SyncStateCompanion.insert({
    this.id = const Value.absent(),
    this.epoch = const Value.absent(),
    this.cursor = const Value.absent(),
    this.resyncGen = const Value.absent(),
    this.pushPausedUntil = const Value.absent(),
    this.pushPauseReason = const Value.absent(),
    this.attachmentsEnabled = const Value.absent(),
    this.attachmentMaxBytes = const Value.absent(),
    this.allowVideoUpload = const Value.absent(),
    this.sharesEnabled = const Value.absent(),
    this.externalImageProxy = const Value.absent(),
    this.vaultPasswordReset = const Value.absent(),
    this.pausedUntil = const Value.absent(),
    this.pollIntervalSec = const Value.absent(),
    this.metaCheckedAt = const Value.absent(),
    this.lastSyncedAt = const Value.absent(),
    this.vaultEpoch = const Value.absent(),
    this.vaultCursor = const Value.absent(),
    this.vaultResyncGen = const Value.absent(),
    this.vaultVkId = const Value.absent(),
    this.zoneMove = const Value.absent(),
    this.otpId = const Value.absent(),
    this.otpCapable = const Value.absent(),
    this.otpEpoch = const Value.absent(),
    this.otpCursor = const Value.absent(),
    this.otpAfter = const Value.absent(),
    this.otpResyncGen = const Value.absent(),
  });
  static Insertable<SyncStateRow> custom({
    Expression<int>? id,
    Expression<int>? epoch,
    Expression<int>? cursor,
    Expression<int>? resyncGen,
    Expression<int>? pushPausedUntil,
    Expression<String>? pushPauseReason,
    Expression<bool>? attachmentsEnabled,
    Expression<int>? attachmentMaxBytes,
    Expression<bool>? allowVideoUpload,
    Expression<bool>? sharesEnabled,
    Expression<bool>? externalImageProxy,
    Expression<bool>? vaultPasswordReset,
    Expression<int>? pausedUntil,
    Expression<int>? pollIntervalSec,
    Expression<int>? metaCheckedAt,
    Expression<int>? lastSyncedAt,
    Expression<int>? vaultEpoch,
    Expression<int>? vaultCursor,
    Expression<int>? vaultResyncGen,
    Expression<String>? vaultVkId,
    Expression<String>? zoneMove,
    Expression<String>? otpId,
    Expression<bool>? otpCapable,
    Expression<int>? otpEpoch,
    Expression<int>? otpCursor,
    Expression<String>? otpAfter,
    Expression<int>? otpResyncGen,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (epoch != null) 'epoch': epoch,
      if (cursor != null) 'cursor': cursor,
      if (resyncGen != null) 'resync_gen': resyncGen,
      if (pushPausedUntil != null) 'push_paused_until': pushPausedUntil,
      if (pushPauseReason != null) 'push_pause_reason': pushPauseReason,
      if (attachmentsEnabled != null) 'attachments_enabled': attachmentsEnabled,
      if (attachmentMaxBytes != null) 'attachment_max_bytes': attachmentMaxBytes,
      if (allowVideoUpload != null) 'allow_video_upload': allowVideoUpload,
      if (sharesEnabled != null) 'shares_enabled': sharesEnabled,
      if (externalImageProxy != null) 'external_image_proxy': externalImageProxy,
      if (vaultPasswordReset != null) 'vault_password_reset': vaultPasswordReset,
      if (pausedUntil != null) 'paused_until': pausedUntil,
      if (pollIntervalSec != null) 'poll_interval_sec': pollIntervalSec,
      if (metaCheckedAt != null) 'meta_checked_at': metaCheckedAt,
      if (lastSyncedAt != null) 'last_synced_at': lastSyncedAt,
      if (vaultEpoch != null) 'vault_epoch': vaultEpoch,
      if (vaultCursor != null) 'vault_cursor': vaultCursor,
      if (vaultResyncGen != null) 'vault_resync_gen': vaultResyncGen,
      if (vaultVkId != null) 'vault_vk_id': vaultVkId,
      if (zoneMove != null) 'zone_move': zoneMove,
      if (otpId != null) 'otp_id': otpId,
      if (otpCapable != null) 'otp_capable': otpCapable,
      if (otpEpoch != null) 'otp_epoch': otpEpoch,
      if (otpCursor != null) 'otp_cursor': otpCursor,
      if (otpAfter != null) 'otp_after': otpAfter,
      if (otpResyncGen != null) 'otp_resync_gen': otpResyncGen,
    });
  }

  SyncStateCompanion copyWith({
    Value<int>? id,
    Value<int?>? epoch,
    Value<int>? cursor,
    Value<int?>? resyncGen,
    Value<int?>? pushPausedUntil,
    Value<String?>? pushPauseReason,
    Value<bool?>? attachmentsEnabled,
    Value<int?>? attachmentMaxBytes,
    Value<bool?>? allowVideoUpload,
    Value<bool?>? sharesEnabled,
    Value<bool?>? externalImageProxy,
    Value<bool?>? vaultPasswordReset,
    Value<int?>? pausedUntil,
    Value<int>? pollIntervalSec,
    Value<int?>? metaCheckedAt,
    Value<int?>? lastSyncedAt,
    Value<int?>? vaultEpoch,
    Value<int>? vaultCursor,
    Value<int?>? vaultResyncGen,
    Value<String?>? vaultVkId,
    Value<String?>? zoneMove,
    Value<String?>? otpId,
    Value<bool?>? otpCapable,
    Value<int?>? otpEpoch,
    Value<int>? otpCursor,
    Value<String?>? otpAfter,
    Value<int?>? otpResyncGen,
  }) {
    return SyncStateCompanion(
      id: id ?? this.id,
      epoch: epoch ?? this.epoch,
      cursor: cursor ?? this.cursor,
      resyncGen: resyncGen ?? this.resyncGen,
      pushPausedUntil: pushPausedUntil ?? this.pushPausedUntil,
      pushPauseReason: pushPauseReason ?? this.pushPauseReason,
      attachmentsEnabled: attachmentsEnabled ?? this.attachmentsEnabled,
      attachmentMaxBytes: attachmentMaxBytes ?? this.attachmentMaxBytes,
      allowVideoUpload: allowVideoUpload ?? this.allowVideoUpload,
      sharesEnabled: sharesEnabled ?? this.sharesEnabled,
      externalImageProxy: externalImageProxy ?? this.externalImageProxy,
      vaultPasswordReset: vaultPasswordReset ?? this.vaultPasswordReset,
      pausedUntil: pausedUntil ?? this.pausedUntil,
      pollIntervalSec: pollIntervalSec ?? this.pollIntervalSec,
      metaCheckedAt: metaCheckedAt ?? this.metaCheckedAt,
      lastSyncedAt: lastSyncedAt ?? this.lastSyncedAt,
      vaultEpoch: vaultEpoch ?? this.vaultEpoch,
      vaultCursor: vaultCursor ?? this.vaultCursor,
      vaultResyncGen: vaultResyncGen ?? this.vaultResyncGen,
      vaultVkId: vaultVkId ?? this.vaultVkId,
      zoneMove: zoneMove ?? this.zoneMove,
      otpId: otpId ?? this.otpId,
      otpCapable: otpCapable ?? this.otpCapable,
      otpEpoch: otpEpoch ?? this.otpEpoch,
      otpCursor: otpCursor ?? this.otpCursor,
      otpAfter: otpAfter ?? this.otpAfter,
      otpResyncGen: otpResyncGen ?? this.otpResyncGen,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<int>(id.value);
    }
    if (epoch.present) {
      map['epoch'] = Variable<int>(epoch.value);
    }
    if (cursor.present) {
      map['cursor'] = Variable<int>(cursor.value);
    }
    if (resyncGen.present) {
      map['resync_gen'] = Variable<int>(resyncGen.value);
    }
    if (pushPausedUntil.present) {
      map['push_paused_until'] = Variable<int>(pushPausedUntil.value);
    }
    if (pushPauseReason.present) {
      map['push_pause_reason'] = Variable<String>(pushPauseReason.value);
    }
    if (attachmentsEnabled.present) {
      map['attachments_enabled'] = Variable<bool>(attachmentsEnabled.value);
    }
    if (attachmentMaxBytes.present) {
      map['attachment_max_bytes'] = Variable<int>(attachmentMaxBytes.value);
    }
    if (allowVideoUpload.present) {
      map['allow_video_upload'] = Variable<bool>(allowVideoUpload.value);
    }
    if (sharesEnabled.present) {
      map['shares_enabled'] = Variable<bool>(sharesEnabled.value);
    }
    if (externalImageProxy.present) {
      map['external_image_proxy'] = Variable<bool>(externalImageProxy.value);
    }
    if (vaultPasswordReset.present) {
      map['vault_password_reset'] = Variable<bool>(vaultPasswordReset.value);
    }
    if (pausedUntil.present) {
      map['paused_until'] = Variable<int>(pausedUntil.value);
    }
    if (pollIntervalSec.present) {
      map['poll_interval_sec'] = Variable<int>(pollIntervalSec.value);
    }
    if (metaCheckedAt.present) {
      map['meta_checked_at'] = Variable<int>(metaCheckedAt.value);
    }
    if (lastSyncedAt.present) {
      map['last_synced_at'] = Variable<int>(lastSyncedAt.value);
    }
    if (vaultEpoch.present) {
      map['vault_epoch'] = Variable<int>(vaultEpoch.value);
    }
    if (vaultCursor.present) {
      map['vault_cursor'] = Variable<int>(vaultCursor.value);
    }
    if (vaultResyncGen.present) {
      map['vault_resync_gen'] = Variable<int>(vaultResyncGen.value);
    }
    if (vaultVkId.present) {
      map['vault_vk_id'] = Variable<String>(vaultVkId.value);
    }
    if (zoneMove.present) {
      map['zone_move'] = Variable<String>(zoneMove.value);
    }
    if (otpId.present) {
      map['otp_id'] = Variable<String>(otpId.value);
    }
    if (otpCapable.present) {
      map['otp_capable'] = Variable<bool>(otpCapable.value);
    }
    if (otpEpoch.present) {
      map['otp_epoch'] = Variable<int>(otpEpoch.value);
    }
    if (otpCursor.present) {
      map['otp_cursor'] = Variable<int>(otpCursor.value);
    }
    if (otpAfter.present) {
      map['otp_after'] = Variable<String>(otpAfter.value);
    }
    if (otpResyncGen.present) {
      map['otp_resync_gen'] = Variable<int>(otpResyncGen.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('SyncStateCompanion(')
          ..write('id: $id, ')
          ..write('epoch: $epoch, ')
          ..write('cursor: $cursor, ')
          ..write('resyncGen: $resyncGen, ')
          ..write('pushPausedUntil: $pushPausedUntil, ')
          ..write('pushPauseReason: $pushPauseReason, ')
          ..write('attachmentsEnabled: $attachmentsEnabled, ')
          ..write('attachmentMaxBytes: $attachmentMaxBytes, ')
          ..write('allowVideoUpload: $allowVideoUpload, ')
          ..write('sharesEnabled: $sharesEnabled, ')
          ..write('externalImageProxy: $externalImageProxy, ')
          ..write('vaultPasswordReset: $vaultPasswordReset, ')
          ..write('pausedUntil: $pausedUntil, ')
          ..write('pollIntervalSec: $pollIntervalSec, ')
          ..write('metaCheckedAt: $metaCheckedAt, ')
          ..write('lastSyncedAt: $lastSyncedAt, ')
          ..write('vaultEpoch: $vaultEpoch, ')
          ..write('vaultCursor: $vaultCursor, ')
          ..write('vaultResyncGen: $vaultResyncGen, ')
          ..write('vaultVkId: $vaultVkId, ')
          ..write('zoneMove: $zoneMove, ')
          ..write('otpId: $otpId, ')
          ..write('otpCapable: $otpCapable, ')
          ..write('otpEpoch: $otpEpoch, ')
          ..write('otpCursor: $otpCursor, ')
          ..write('otpAfter: $otpAfter, ')
          ..write('otpResyncGen: $otpResyncGen')
          ..write(')'))
        .toString();
  }
}

class $SyncLeaseTable extends SyncLease with TableInfo<$SyncLeaseTable, SyncLeaseRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $SyncLeaseTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<int> id = GeneratedColumn<int>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _ownerMeta = const VerificationMeta('owner');
  @override
  late final GeneratedColumn<String> owner = GeneratedColumn<String>(
    'owner',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _expiresAtMeta = const VerificationMeta('expiresAt');
  @override
  late final GeneratedColumn<int> expiresAt = GeneratedColumn<int>(
    'expires_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  @override
  List<GeneratedColumn> get $columns => [id, owner, expiresAt];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'sync_lease';
  @override
  VerificationContext validateIntegrity(Insertable<SyncLeaseRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    }
    if (data.containsKey('owner')) {
      context.handle(_ownerMeta, owner.isAcceptableOrUnknown(data['owner']!, _ownerMeta));
    }
    if (data.containsKey('expires_at')) {
      context.handle(_expiresAtMeta, expiresAt.isAcceptableOrUnknown(data['expires_at']!, _expiresAtMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  SyncLeaseRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return SyncLeaseRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}id'])!,
      owner: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}owner']),
      expiresAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}expires_at'])!,
    );
  }

  @override
  $SyncLeaseTable createAlias(String alias) {
    return $SyncLeaseTable(attachedDatabase, alias);
  }
}

class SyncLeaseRow extends DataClass implements Insertable<SyncLeaseRow> {
  final int id;
  final String? owner;
  final int expiresAt;
  const SyncLeaseRow({required this.id, this.owner, required this.expiresAt});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<int>(id);
    if (!nullToAbsent || owner != null) {
      map['owner'] = Variable<String>(owner);
    }
    map['expires_at'] = Variable<int>(expiresAt);
    return map;
  }

  SyncLeaseCompanion toCompanion(bool nullToAbsent) {
    return SyncLeaseCompanion(
      id: Value(id),
      owner: owner == null && nullToAbsent ? const Value.absent() : Value(owner),
      expiresAt: Value(expiresAt),
    );
  }

  factory SyncLeaseRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return SyncLeaseRow(
      id: serializer.fromJson<int>(json['id']),
      owner: serializer.fromJson<String?>(json['owner']),
      expiresAt: serializer.fromJson<int>(json['expiresAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<int>(id),
      'owner': serializer.toJson<String?>(owner),
      'expiresAt': serializer.toJson<int>(expiresAt),
    };
  }

  SyncLeaseRow copyWith({int? id, Value<String?> owner = const Value.absent(), int? expiresAt}) => SyncLeaseRow(
    id: id ?? this.id,
    owner: owner.present ? owner.value : this.owner,
    expiresAt: expiresAt ?? this.expiresAt,
  );
  SyncLeaseRow copyWithCompanion(SyncLeaseCompanion data) {
    return SyncLeaseRow(
      id: data.id.present ? data.id.value : this.id,
      owner: data.owner.present ? data.owner.value : this.owner,
      expiresAt: data.expiresAt.present ? data.expiresAt.value : this.expiresAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('SyncLeaseRow(')
          ..write('id: $id, ')
          ..write('owner: $owner, ')
          ..write('expiresAt: $expiresAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, owner, expiresAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is SyncLeaseRow && other.id == this.id && other.owner == this.owner && other.expiresAt == this.expiresAt);
}

class SyncLeaseCompanion extends UpdateCompanion<SyncLeaseRow> {
  final Value<int> id;
  final Value<String?> owner;
  final Value<int> expiresAt;
  const SyncLeaseCompanion({
    this.id = const Value.absent(),
    this.owner = const Value.absent(),
    this.expiresAt = const Value.absent(),
  });
  SyncLeaseCompanion.insert({
    this.id = const Value.absent(),
    this.owner = const Value.absent(),
    this.expiresAt = const Value.absent(),
  });
  static Insertable<SyncLeaseRow> custom({Expression<int>? id, Expression<String>? owner, Expression<int>? expiresAt}) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (owner != null) 'owner': owner,
      if (expiresAt != null) 'expires_at': expiresAt,
    });
  }

  SyncLeaseCompanion copyWith({Value<int>? id, Value<String?>? owner, Value<int>? expiresAt}) {
    return SyncLeaseCompanion(id: id ?? this.id, owner: owner ?? this.owner, expiresAt: expiresAt ?? this.expiresAt);
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<int>(id.value);
    }
    if (owner.present) {
      map['owner'] = Variable<String>(owner.value);
    }
    if (expiresAt.present) {
      map['expires_at'] = Variable<int>(expiresAt.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('SyncLeaseCompanion(')
          ..write('id: $id, ')
          ..write('owner: $owner, ')
          ..write('expiresAt: $expiresAt')
          ..write(')'))
        .toString();
  }
}

class $SyncNoticesTable extends SyncNotices with TableInfo<$SyncNoticesTable, SyncNoticeRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $SyncNoticesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<int> id = GeneratedColumn<int>(
    'id',
    aliasedName,
    false,
    hasAutoIncrement: true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('PRIMARY KEY AUTOINCREMENT'),
  );
  static const VerificationMeta _kindMeta = const VerificationMeta('kind');
  @override
  late final GeneratedColumn<String> kind = GeneratedColumn<String>(
    'kind',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _entityMeta = const VerificationMeta('entity');
  @override
  late final GeneratedColumn<String> entity = GeneratedColumn<String>(
    'entity',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
    defaultValue: const Constant('note'),
  );
  static const VerificationMeta _scopeMeta = const VerificationMeta('scope');
  @override
  late final GeneratedColumn<String> scope = GeneratedColumn<String>(
    'scope',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
    defaultValue: const Constant('normal'),
  );
  static const VerificationMeta _entityIdMeta = const VerificationMeta('entityId');
  @override
  late final GeneratedColumn<String> entityId = GeneratedColumn<String>(
    'entity_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _titleMeta = const VerificationMeta('title');
  @override
  late final GeneratedColumn<String> title = GeneratedColumn<String>(
    'title',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _codeMeta = const VerificationMeta('code');
  @override
  late final GeneratedColumn<String> code = GeneratedColumn<String>(
    'code',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta('createdAt');
  @override
  late final GeneratedColumn<int> createdAt = GeneratedColumn<int>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _seenMeta = const VerificationMeta('seen');
  @override
  late final GeneratedColumn<bool> seen = GeneratedColumn<bool>(
    'seen',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("seen" IN (0, 1))'),
    defaultValue: const Constant(false),
  );
  @override
  List<GeneratedColumn> get $columns => [id, kind, entity, scope, entityId, title, code, createdAt, seen];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'sync_notices';
  @override
  VerificationContext validateIntegrity(Insertable<SyncNoticeRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    }
    if (data.containsKey('kind')) {
      context.handle(_kindMeta, kind.isAcceptableOrUnknown(data['kind']!, _kindMeta));
    } else if (isInserting) {
      context.missing(_kindMeta);
    }
    if (data.containsKey('entity')) {
      context.handle(_entityMeta, entity.isAcceptableOrUnknown(data['entity']!, _entityMeta));
    }
    if (data.containsKey('scope')) {
      context.handle(_scopeMeta, scope.isAcceptableOrUnknown(data['scope']!, _scopeMeta));
    }
    if (data.containsKey('entity_id')) {
      context.handle(_entityIdMeta, entityId.isAcceptableOrUnknown(data['entity_id']!, _entityIdMeta));
    }
    if (data.containsKey('title')) {
      context.handle(_titleMeta, title.isAcceptableOrUnknown(data['title']!, _titleMeta));
    } else if (isInserting) {
      context.missing(_titleMeta);
    }
    if (data.containsKey('code')) {
      context.handle(_codeMeta, code.isAcceptableOrUnknown(data['code']!, _codeMeta));
    }
    if (data.containsKey('created_at')) {
      context.handle(_createdAtMeta, createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta));
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('seen')) {
      context.handle(_seenMeta, seen.isAcceptableOrUnknown(data['seen']!, _seenMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  SyncNoticeRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return SyncNoticeRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}id'])!,
      kind: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}kind'])!,
      entity: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}entity'])!,
      scope: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}scope'])!,
      entityId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}entity_id']),
      title: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}title'])!,
      code: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}code']),
      createdAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}created_at'])!,
      seen: attachedDatabase.typeMapping.read(DriftSqlType.bool, data['${effectivePrefix}seen'])!,
    );
  }

  @override
  $SyncNoticesTable createAlias(String alias) {
    return $SyncNoticesTable(attachedDatabase, alias);
  }
}

class SyncNoticeRow extends DataClass implements Insertable<SyncNoticeRow> {
  final int id;

  /// 见 [NoticeKind]
  final String kind;

  /// `note` 或 `folder`
  final String entity;

  /// `normal` 或 `vault`。私密笔记本的通知只在私密笔记本里显示，[title] 为空：标题由界面解密后显示
  final String scope;

  /// 相关的条目：冲突副本、另存的新笔记，或被拒绝的那一条
  final String? entityId;

  /// 发生时笔记的标题（或文件夹的名称），界面里用来说是哪一篇
  final String title;

  /// 被拒绝时服务端的错误码
  final String? code;
  final int createdAt;
  final bool seen;
  const SyncNoticeRow({
    required this.id,
    required this.kind,
    required this.entity,
    required this.scope,
    this.entityId,
    required this.title,
    this.code,
    required this.createdAt,
    required this.seen,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<int>(id);
    map['kind'] = Variable<String>(kind);
    map['entity'] = Variable<String>(entity);
    map['scope'] = Variable<String>(scope);
    if (!nullToAbsent || entityId != null) {
      map['entity_id'] = Variable<String>(entityId);
    }
    map['title'] = Variable<String>(title);
    if (!nullToAbsent || code != null) {
      map['code'] = Variable<String>(code);
    }
    map['created_at'] = Variable<int>(createdAt);
    map['seen'] = Variable<bool>(seen);
    return map;
  }

  SyncNoticesCompanion toCompanion(bool nullToAbsent) {
    return SyncNoticesCompanion(
      id: Value(id),
      kind: Value(kind),
      entity: Value(entity),
      scope: Value(scope),
      entityId: entityId == null && nullToAbsent ? const Value.absent() : Value(entityId),
      title: Value(title),
      code: code == null && nullToAbsent ? const Value.absent() : Value(code),
      createdAt: Value(createdAt),
      seen: Value(seen),
    );
  }

  factory SyncNoticeRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return SyncNoticeRow(
      id: serializer.fromJson<int>(json['id']),
      kind: serializer.fromJson<String>(json['kind']),
      entity: serializer.fromJson<String>(json['entity']),
      scope: serializer.fromJson<String>(json['scope']),
      entityId: serializer.fromJson<String?>(json['entityId']),
      title: serializer.fromJson<String>(json['title']),
      code: serializer.fromJson<String?>(json['code']),
      createdAt: serializer.fromJson<int>(json['createdAt']),
      seen: serializer.fromJson<bool>(json['seen']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<int>(id),
      'kind': serializer.toJson<String>(kind),
      'entity': serializer.toJson<String>(entity),
      'scope': serializer.toJson<String>(scope),
      'entityId': serializer.toJson<String?>(entityId),
      'title': serializer.toJson<String>(title),
      'code': serializer.toJson<String?>(code),
      'createdAt': serializer.toJson<int>(createdAt),
      'seen': serializer.toJson<bool>(seen),
    };
  }

  SyncNoticeRow copyWith({
    int? id,
    String? kind,
    String? entity,
    String? scope,
    Value<String?> entityId = const Value.absent(),
    String? title,
    Value<String?> code = const Value.absent(),
    int? createdAt,
    bool? seen,
  }) => SyncNoticeRow(
    id: id ?? this.id,
    kind: kind ?? this.kind,
    entity: entity ?? this.entity,
    scope: scope ?? this.scope,
    entityId: entityId.present ? entityId.value : this.entityId,
    title: title ?? this.title,
    code: code.present ? code.value : this.code,
    createdAt: createdAt ?? this.createdAt,
    seen: seen ?? this.seen,
  );
  SyncNoticeRow copyWithCompanion(SyncNoticesCompanion data) {
    return SyncNoticeRow(
      id: data.id.present ? data.id.value : this.id,
      kind: data.kind.present ? data.kind.value : this.kind,
      entity: data.entity.present ? data.entity.value : this.entity,
      scope: data.scope.present ? data.scope.value : this.scope,
      entityId: data.entityId.present ? data.entityId.value : this.entityId,
      title: data.title.present ? data.title.value : this.title,
      code: data.code.present ? data.code.value : this.code,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      seen: data.seen.present ? data.seen.value : this.seen,
    );
  }

  @override
  String toString() {
    return (StringBuffer('SyncNoticeRow(')
          ..write('id: $id, ')
          ..write('kind: $kind, ')
          ..write('entity: $entity, ')
          ..write('scope: $scope, ')
          ..write('entityId: $entityId, ')
          ..write('title: $title, ')
          ..write('code: $code, ')
          ..write('createdAt: $createdAt, ')
          ..write('seen: $seen')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, kind, entity, scope, entityId, title, code, createdAt, seen);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is SyncNoticeRow &&
          other.id == this.id &&
          other.kind == this.kind &&
          other.entity == this.entity &&
          other.scope == this.scope &&
          other.entityId == this.entityId &&
          other.title == this.title &&
          other.code == this.code &&
          other.createdAt == this.createdAt &&
          other.seen == this.seen);
}

class SyncNoticesCompanion extends UpdateCompanion<SyncNoticeRow> {
  final Value<int> id;
  final Value<String> kind;
  final Value<String> entity;
  final Value<String> scope;
  final Value<String?> entityId;
  final Value<String> title;
  final Value<String?> code;
  final Value<int> createdAt;
  final Value<bool> seen;
  const SyncNoticesCompanion({
    this.id = const Value.absent(),
    this.kind = const Value.absent(),
    this.entity = const Value.absent(),
    this.scope = const Value.absent(),
    this.entityId = const Value.absent(),
    this.title = const Value.absent(),
    this.code = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.seen = const Value.absent(),
  });
  SyncNoticesCompanion.insert({
    this.id = const Value.absent(),
    required String kind,
    this.entity = const Value.absent(),
    this.scope = const Value.absent(),
    this.entityId = const Value.absent(),
    required String title,
    this.code = const Value.absent(),
    required int createdAt,
    this.seen = const Value.absent(),
  }) : kind = Value(kind),
       title = Value(title),
       createdAt = Value(createdAt);
  static Insertable<SyncNoticeRow> custom({
    Expression<int>? id,
    Expression<String>? kind,
    Expression<String>? entity,
    Expression<String>? scope,
    Expression<String>? entityId,
    Expression<String>? title,
    Expression<String>? code,
    Expression<int>? createdAt,
    Expression<bool>? seen,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (kind != null) 'kind': kind,
      if (entity != null) 'entity': entity,
      if (scope != null) 'scope': scope,
      if (entityId != null) 'entity_id': entityId,
      if (title != null) 'title': title,
      if (code != null) 'code': code,
      if (createdAt != null) 'created_at': createdAt,
      if (seen != null) 'seen': seen,
    });
  }

  SyncNoticesCompanion copyWith({
    Value<int>? id,
    Value<String>? kind,
    Value<String>? entity,
    Value<String>? scope,
    Value<String?>? entityId,
    Value<String>? title,
    Value<String?>? code,
    Value<int>? createdAt,
    Value<bool>? seen,
  }) {
    return SyncNoticesCompanion(
      id: id ?? this.id,
      kind: kind ?? this.kind,
      entity: entity ?? this.entity,
      scope: scope ?? this.scope,
      entityId: entityId ?? this.entityId,
      title: title ?? this.title,
      code: code ?? this.code,
      createdAt: createdAt ?? this.createdAt,
      seen: seen ?? this.seen,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<int>(id.value);
    }
    if (kind.present) {
      map['kind'] = Variable<String>(kind.value);
    }
    if (entity.present) {
      map['entity'] = Variable<String>(entity.value);
    }
    if (scope.present) {
      map['scope'] = Variable<String>(scope.value);
    }
    if (entityId.present) {
      map['entity_id'] = Variable<String>(entityId.value);
    }
    if (title.present) {
      map['title'] = Variable<String>(title.value);
    }
    if (code.present) {
      map['code'] = Variable<String>(code.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<int>(createdAt.value);
    }
    if (seen.present) {
      map['seen'] = Variable<bool>(seen.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('SyncNoticesCompanion(')
          ..write('id: $id, ')
          ..write('kind: $kind, ')
          ..write('entity: $entity, ')
          ..write('scope: $scope, ')
          ..write('entityId: $entityId, ')
          ..write('title: $title, ')
          ..write('code: $code, ')
          ..write('createdAt: $createdAt, ')
          ..write('seen: $seen')
          ..write(')'))
        .toString();
  }
}

class $UploadsTable extends Uploads with TableInfo<$UploadsTable, UploadRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $UploadsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _scopeMeta = const VerificationMeta('scope');
  @override
  late final GeneratedColumn<String> scope = GeneratedColumn<String>(
    'scope',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
    defaultValue: const Constant('normal'),
  );
  static const VerificationMeta _noteIdMeta = const VerificationMeta('noteId');
  @override
  late final GeneratedColumn<String> noteId = GeneratedColumn<String>(
    'note_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _mimeMeta = const VerificationMeta('mime');
  @override
  late final GeneratedColumn<String> mime = GeneratedColumn<String>(
    'mime',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _kindMeta = const VerificationMeta('kind');
  @override
  late final GeneratedColumn<String> kind = GeneratedColumn<String>(
    'kind',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sizeMeta = const VerificationMeta('size');
  @override
  late final GeneratedColumn<int> size = GeneratedColumn<int>(
    'size',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sha256Meta = const VerificationMeta('sha256');
  @override
  late final GeneratedColumn<String> sha256 = GeneratedColumn<String>(
    'sha256',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _widthMeta = const VerificationMeta('width');
  @override
  late final GeneratedColumn<int> width = GeneratedColumn<int>(
    'width',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _heightMeta = const VerificationMeta('height');
  @override
  late final GeneratedColumn<int> height = GeneratedColumn<int>(
    'height',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _durationMsMeta = const VerificationMeta('durationMs');
  @override
  late final GeneratedColumn<int> durationMs = GeneratedColumn<int>(
    'duration_ms',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _thumbSizeMeta = const VerificationMeta('thumbSize');
  @override
  late final GeneratedColumn<int> thumbSize = GeneratedColumn<int>(
    'thumb_size',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _metaEncMeta = const VerificationMeta('metaEnc');
  @override
  late final GeneratedColumn<String> metaEnc = GeneratedColumn<String>(
    'meta_enc',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _wrappedDekMeta = const VerificationMeta('wrappedDek');
  @override
  late final GeneratedColumn<String> wrappedDek = GeneratedColumn<String>(
    'wrapped_dek',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _noncePrefixMeta = const VerificationMeta('noncePrefix');
  @override
  late final GeneratedColumn<String> noncePrefix = GeneratedColumn<String>(
    'nonce_prefix',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _attemptsMeta = const VerificationMeta('attempts');
  @override
  late final GeneratedColumn<int> attempts = GeneratedColumn<int>(
    'attempts',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _lastErrorMeta = const VerificationMeta('lastError');
  @override
  late final GeneratedColumn<String> lastError = GeneratedColumn<String>(
    'last_error',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta('createdAt');
  @override
  late final GeneratedColumn<int> createdAt = GeneratedColumn<int>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    scope,
    noteId,
    name,
    mime,
    kind,
    size,
    sha256,
    width,
    height,
    durationMs,
    thumbSize,
    metaEnc,
    wrappedDek,
    noncePrefix,
    attempts,
    lastError,
    createdAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'uploads';
  @override
  VerificationContext validateIntegrity(Insertable<UploadRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('scope')) {
      context.handle(_scopeMeta, scope.isAcceptableOrUnknown(data['scope']!, _scopeMeta));
    }
    if (data.containsKey('note_id')) {
      context.handle(_noteIdMeta, noteId.isAcceptableOrUnknown(data['note_id']!, _noteIdMeta));
    }
    if (data.containsKey('name')) {
      context.handle(_nameMeta, name.isAcceptableOrUnknown(data['name']!, _nameMeta));
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('mime')) {
      context.handle(_mimeMeta, mime.isAcceptableOrUnknown(data['mime']!, _mimeMeta));
    } else if (isInserting) {
      context.missing(_mimeMeta);
    }
    if (data.containsKey('kind')) {
      context.handle(_kindMeta, kind.isAcceptableOrUnknown(data['kind']!, _kindMeta));
    } else if (isInserting) {
      context.missing(_kindMeta);
    }
    if (data.containsKey('size')) {
      context.handle(_sizeMeta, size.isAcceptableOrUnknown(data['size']!, _sizeMeta));
    } else if (isInserting) {
      context.missing(_sizeMeta);
    }
    if (data.containsKey('sha256')) {
      context.handle(_sha256Meta, sha256.isAcceptableOrUnknown(data['sha256']!, _sha256Meta));
    }
    if (data.containsKey('width')) {
      context.handle(_widthMeta, width.isAcceptableOrUnknown(data['width']!, _widthMeta));
    }
    if (data.containsKey('height')) {
      context.handle(_heightMeta, height.isAcceptableOrUnknown(data['height']!, _heightMeta));
    }
    if (data.containsKey('duration_ms')) {
      context.handle(_durationMsMeta, durationMs.isAcceptableOrUnknown(data['duration_ms']!, _durationMsMeta));
    }
    if (data.containsKey('thumb_size')) {
      context.handle(_thumbSizeMeta, thumbSize.isAcceptableOrUnknown(data['thumb_size']!, _thumbSizeMeta));
    }
    if (data.containsKey('meta_enc')) {
      context.handle(_metaEncMeta, metaEnc.isAcceptableOrUnknown(data['meta_enc']!, _metaEncMeta));
    }
    if (data.containsKey('wrapped_dek')) {
      context.handle(_wrappedDekMeta, wrappedDek.isAcceptableOrUnknown(data['wrapped_dek']!, _wrappedDekMeta));
    }
    if (data.containsKey('nonce_prefix')) {
      context.handle(_noncePrefixMeta, noncePrefix.isAcceptableOrUnknown(data['nonce_prefix']!, _noncePrefixMeta));
    }
    if (data.containsKey('attempts')) {
      context.handle(_attemptsMeta, attempts.isAcceptableOrUnknown(data['attempts']!, _attemptsMeta));
    }
    if (data.containsKey('last_error')) {
      context.handle(_lastErrorMeta, lastError.isAcceptableOrUnknown(data['last_error']!, _lastErrorMeta));
    }
    if (data.containsKey('created_at')) {
      context.handle(_createdAtMeta, createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta));
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  UploadRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return UploadRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}id'])!,
      scope: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}scope'])!,
      noteId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}note_id']),
      name: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}name'])!,
      mime: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}mime'])!,
      kind: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}kind'])!,
      size: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}size'])!,
      sha256: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}sha256']),
      width: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}width']),
      height: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}height']),
      durationMs: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}duration_ms']),
      thumbSize: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}thumb_size'])!,
      metaEnc: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}meta_enc']),
      wrappedDek: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}wrapped_dek']),
      noncePrefix: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}nonce_prefix']),
      attempts: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}attempts'])!,
      lastError: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}last_error']),
      createdAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}created_at'])!,
    );
  }

  @override
  $UploadsTable createAlias(String alias) {
    return $UploadsTable(attachedDatabase, alias);
  }
}

class UploadRow extends DataClass implements Insertable<UploadRow> {
  final String id;

  /// normal 或 vault
  final String scope;

  /// 插入时所在的笔记：编辑页按它显示这一篇的上传进度
  final String? noteId;
  final String name;
  final String mime;

  /// image、video、audio、file
  final String kind;
  final int size;

  /// 文件内容的 SHA-256（Base64URL）。大于 16 MiB 的不算，为 null
  final String? sha256;
  final int? width;
  final int? height;
  final int? durationMs;

  /// 缩略图的字节数，0 表示没有
  final int thumbSize;

  /// 私密附件：附件元数据的密文（种类 6）、被 Vault Key 加密的 DEK、分块加密的 nonce 前缀。普通附件没有
  final String? metaEnc;
  final String? wrappedDek;
  final String? noncePrefix;

  /// 服务端出错（不算连不上）的次数和最近一次的错误码
  final int attempts;
  final String? lastError;
  final int createdAt;
  const UploadRow({
    required this.id,
    required this.scope,
    this.noteId,
    required this.name,
    required this.mime,
    required this.kind,
    required this.size,
    this.sha256,
    this.width,
    this.height,
    this.durationMs,
    required this.thumbSize,
    this.metaEnc,
    this.wrappedDek,
    this.noncePrefix,
    required this.attempts,
    this.lastError,
    required this.createdAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['scope'] = Variable<String>(scope);
    if (!nullToAbsent || noteId != null) {
      map['note_id'] = Variable<String>(noteId);
    }
    map['name'] = Variable<String>(name);
    map['mime'] = Variable<String>(mime);
    map['kind'] = Variable<String>(kind);
    map['size'] = Variable<int>(size);
    if (!nullToAbsent || sha256 != null) {
      map['sha256'] = Variable<String>(sha256);
    }
    if (!nullToAbsent || width != null) {
      map['width'] = Variable<int>(width);
    }
    if (!nullToAbsent || height != null) {
      map['height'] = Variable<int>(height);
    }
    if (!nullToAbsent || durationMs != null) {
      map['duration_ms'] = Variable<int>(durationMs);
    }
    map['thumb_size'] = Variable<int>(thumbSize);
    if (!nullToAbsent || metaEnc != null) {
      map['meta_enc'] = Variable<String>(metaEnc);
    }
    if (!nullToAbsent || wrappedDek != null) {
      map['wrapped_dek'] = Variable<String>(wrappedDek);
    }
    if (!nullToAbsent || noncePrefix != null) {
      map['nonce_prefix'] = Variable<String>(noncePrefix);
    }
    map['attempts'] = Variable<int>(attempts);
    if (!nullToAbsent || lastError != null) {
      map['last_error'] = Variable<String>(lastError);
    }
    map['created_at'] = Variable<int>(createdAt);
    return map;
  }

  UploadsCompanion toCompanion(bool nullToAbsent) {
    return UploadsCompanion(
      id: Value(id),
      scope: Value(scope),
      noteId: noteId == null && nullToAbsent ? const Value.absent() : Value(noteId),
      name: Value(name),
      mime: Value(mime),
      kind: Value(kind),
      size: Value(size),
      sha256: sha256 == null && nullToAbsent ? const Value.absent() : Value(sha256),
      width: width == null && nullToAbsent ? const Value.absent() : Value(width),
      height: height == null && nullToAbsent ? const Value.absent() : Value(height),
      durationMs: durationMs == null && nullToAbsent ? const Value.absent() : Value(durationMs),
      thumbSize: Value(thumbSize),
      metaEnc: metaEnc == null && nullToAbsent ? const Value.absent() : Value(metaEnc),
      wrappedDek: wrappedDek == null && nullToAbsent ? const Value.absent() : Value(wrappedDek),
      noncePrefix: noncePrefix == null && nullToAbsent ? const Value.absent() : Value(noncePrefix),
      attempts: Value(attempts),
      lastError: lastError == null && nullToAbsent ? const Value.absent() : Value(lastError),
      createdAt: Value(createdAt),
    );
  }

  factory UploadRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return UploadRow(
      id: serializer.fromJson<String>(json['id']),
      scope: serializer.fromJson<String>(json['scope']),
      noteId: serializer.fromJson<String?>(json['noteId']),
      name: serializer.fromJson<String>(json['name']),
      mime: serializer.fromJson<String>(json['mime']),
      kind: serializer.fromJson<String>(json['kind']),
      size: serializer.fromJson<int>(json['size']),
      sha256: serializer.fromJson<String?>(json['sha256']),
      width: serializer.fromJson<int?>(json['width']),
      height: serializer.fromJson<int?>(json['height']),
      durationMs: serializer.fromJson<int?>(json['durationMs']),
      thumbSize: serializer.fromJson<int>(json['thumbSize']),
      metaEnc: serializer.fromJson<String?>(json['metaEnc']),
      wrappedDek: serializer.fromJson<String?>(json['wrappedDek']),
      noncePrefix: serializer.fromJson<String?>(json['noncePrefix']),
      attempts: serializer.fromJson<int>(json['attempts']),
      lastError: serializer.fromJson<String?>(json['lastError']),
      createdAt: serializer.fromJson<int>(json['createdAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'scope': serializer.toJson<String>(scope),
      'noteId': serializer.toJson<String?>(noteId),
      'name': serializer.toJson<String>(name),
      'mime': serializer.toJson<String>(mime),
      'kind': serializer.toJson<String>(kind),
      'size': serializer.toJson<int>(size),
      'sha256': serializer.toJson<String?>(sha256),
      'width': serializer.toJson<int?>(width),
      'height': serializer.toJson<int?>(height),
      'durationMs': serializer.toJson<int?>(durationMs),
      'thumbSize': serializer.toJson<int>(thumbSize),
      'metaEnc': serializer.toJson<String?>(metaEnc),
      'wrappedDek': serializer.toJson<String?>(wrappedDek),
      'noncePrefix': serializer.toJson<String?>(noncePrefix),
      'attempts': serializer.toJson<int>(attempts),
      'lastError': serializer.toJson<String?>(lastError),
      'createdAt': serializer.toJson<int>(createdAt),
    };
  }

  UploadRow copyWith({
    String? id,
    String? scope,
    Value<String?> noteId = const Value.absent(),
    String? name,
    String? mime,
    String? kind,
    int? size,
    Value<String?> sha256 = const Value.absent(),
    Value<int?> width = const Value.absent(),
    Value<int?> height = const Value.absent(),
    Value<int?> durationMs = const Value.absent(),
    int? thumbSize,
    Value<String?> metaEnc = const Value.absent(),
    Value<String?> wrappedDek = const Value.absent(),
    Value<String?> noncePrefix = const Value.absent(),
    int? attempts,
    Value<String?> lastError = const Value.absent(),
    int? createdAt,
  }) => UploadRow(
    id: id ?? this.id,
    scope: scope ?? this.scope,
    noteId: noteId.present ? noteId.value : this.noteId,
    name: name ?? this.name,
    mime: mime ?? this.mime,
    kind: kind ?? this.kind,
    size: size ?? this.size,
    sha256: sha256.present ? sha256.value : this.sha256,
    width: width.present ? width.value : this.width,
    height: height.present ? height.value : this.height,
    durationMs: durationMs.present ? durationMs.value : this.durationMs,
    thumbSize: thumbSize ?? this.thumbSize,
    metaEnc: metaEnc.present ? metaEnc.value : this.metaEnc,
    wrappedDek: wrappedDek.present ? wrappedDek.value : this.wrappedDek,
    noncePrefix: noncePrefix.present ? noncePrefix.value : this.noncePrefix,
    attempts: attempts ?? this.attempts,
    lastError: lastError.present ? lastError.value : this.lastError,
    createdAt: createdAt ?? this.createdAt,
  );
  UploadRow copyWithCompanion(UploadsCompanion data) {
    return UploadRow(
      id: data.id.present ? data.id.value : this.id,
      scope: data.scope.present ? data.scope.value : this.scope,
      noteId: data.noteId.present ? data.noteId.value : this.noteId,
      name: data.name.present ? data.name.value : this.name,
      mime: data.mime.present ? data.mime.value : this.mime,
      kind: data.kind.present ? data.kind.value : this.kind,
      size: data.size.present ? data.size.value : this.size,
      sha256: data.sha256.present ? data.sha256.value : this.sha256,
      width: data.width.present ? data.width.value : this.width,
      height: data.height.present ? data.height.value : this.height,
      durationMs: data.durationMs.present ? data.durationMs.value : this.durationMs,
      thumbSize: data.thumbSize.present ? data.thumbSize.value : this.thumbSize,
      metaEnc: data.metaEnc.present ? data.metaEnc.value : this.metaEnc,
      wrappedDek: data.wrappedDek.present ? data.wrappedDek.value : this.wrappedDek,
      noncePrefix: data.noncePrefix.present ? data.noncePrefix.value : this.noncePrefix,
      attempts: data.attempts.present ? data.attempts.value : this.attempts,
      lastError: data.lastError.present ? data.lastError.value : this.lastError,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('UploadRow(')
          ..write('id: $id, ')
          ..write('scope: $scope, ')
          ..write('noteId: $noteId, ')
          ..write('name: $name, ')
          ..write('mime: $mime, ')
          ..write('kind: $kind, ')
          ..write('size: $size, ')
          ..write('sha256: $sha256, ')
          ..write('width: $width, ')
          ..write('height: $height, ')
          ..write('durationMs: $durationMs, ')
          ..write('thumbSize: $thumbSize, ')
          ..write('metaEnc: $metaEnc, ')
          ..write('wrappedDek: $wrappedDek, ')
          ..write('noncePrefix: $noncePrefix, ')
          ..write('attempts: $attempts, ')
          ..write('lastError: $lastError, ')
          ..write('createdAt: $createdAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    scope,
    noteId,
    name,
    mime,
    kind,
    size,
    sha256,
    width,
    height,
    durationMs,
    thumbSize,
    metaEnc,
    wrappedDek,
    noncePrefix,
    attempts,
    lastError,
    createdAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is UploadRow &&
          other.id == this.id &&
          other.scope == this.scope &&
          other.noteId == this.noteId &&
          other.name == this.name &&
          other.mime == this.mime &&
          other.kind == this.kind &&
          other.size == this.size &&
          other.sha256 == this.sha256 &&
          other.width == this.width &&
          other.height == this.height &&
          other.durationMs == this.durationMs &&
          other.thumbSize == this.thumbSize &&
          other.metaEnc == this.metaEnc &&
          other.wrappedDek == this.wrappedDek &&
          other.noncePrefix == this.noncePrefix &&
          other.attempts == this.attempts &&
          other.lastError == this.lastError &&
          other.createdAt == this.createdAt);
}

class UploadsCompanion extends UpdateCompanion<UploadRow> {
  final Value<String> id;
  final Value<String> scope;
  final Value<String?> noteId;
  final Value<String> name;
  final Value<String> mime;
  final Value<String> kind;
  final Value<int> size;
  final Value<String?> sha256;
  final Value<int?> width;
  final Value<int?> height;
  final Value<int?> durationMs;
  final Value<int> thumbSize;
  final Value<String?> metaEnc;
  final Value<String?> wrappedDek;
  final Value<String?> noncePrefix;
  final Value<int> attempts;
  final Value<String?> lastError;
  final Value<int> createdAt;
  final Value<int> rowid;
  const UploadsCompanion({
    this.id = const Value.absent(),
    this.scope = const Value.absent(),
    this.noteId = const Value.absent(),
    this.name = const Value.absent(),
    this.mime = const Value.absent(),
    this.kind = const Value.absent(),
    this.size = const Value.absent(),
    this.sha256 = const Value.absent(),
    this.width = const Value.absent(),
    this.height = const Value.absent(),
    this.durationMs = const Value.absent(),
    this.thumbSize = const Value.absent(),
    this.metaEnc = const Value.absent(),
    this.wrappedDek = const Value.absent(),
    this.noncePrefix = const Value.absent(),
    this.attempts = const Value.absent(),
    this.lastError = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  UploadsCompanion.insert({
    required String id,
    this.scope = const Value.absent(),
    this.noteId = const Value.absent(),
    required String name,
    required String mime,
    required String kind,
    required int size,
    this.sha256 = const Value.absent(),
    this.width = const Value.absent(),
    this.height = const Value.absent(),
    this.durationMs = const Value.absent(),
    this.thumbSize = const Value.absent(),
    this.metaEnc = const Value.absent(),
    this.wrappedDek = const Value.absent(),
    this.noncePrefix = const Value.absent(),
    this.attempts = const Value.absent(),
    this.lastError = const Value.absent(),
    required int createdAt,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       name = Value(name),
       mime = Value(mime),
       kind = Value(kind),
       size = Value(size),
       createdAt = Value(createdAt);
  static Insertable<UploadRow> custom({
    Expression<String>? id,
    Expression<String>? scope,
    Expression<String>? noteId,
    Expression<String>? name,
    Expression<String>? mime,
    Expression<String>? kind,
    Expression<int>? size,
    Expression<String>? sha256,
    Expression<int>? width,
    Expression<int>? height,
    Expression<int>? durationMs,
    Expression<int>? thumbSize,
    Expression<String>? metaEnc,
    Expression<String>? wrappedDek,
    Expression<String>? noncePrefix,
    Expression<int>? attempts,
    Expression<String>? lastError,
    Expression<int>? createdAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (scope != null) 'scope': scope,
      if (noteId != null) 'note_id': noteId,
      if (name != null) 'name': name,
      if (mime != null) 'mime': mime,
      if (kind != null) 'kind': kind,
      if (size != null) 'size': size,
      if (sha256 != null) 'sha256': sha256,
      if (width != null) 'width': width,
      if (height != null) 'height': height,
      if (durationMs != null) 'duration_ms': durationMs,
      if (thumbSize != null) 'thumb_size': thumbSize,
      if (metaEnc != null) 'meta_enc': metaEnc,
      if (wrappedDek != null) 'wrapped_dek': wrappedDek,
      if (noncePrefix != null) 'nonce_prefix': noncePrefix,
      if (attempts != null) 'attempts': attempts,
      if (lastError != null) 'last_error': lastError,
      if (createdAt != null) 'created_at': createdAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  UploadsCompanion copyWith({
    Value<String>? id,
    Value<String>? scope,
    Value<String?>? noteId,
    Value<String>? name,
    Value<String>? mime,
    Value<String>? kind,
    Value<int>? size,
    Value<String?>? sha256,
    Value<int?>? width,
    Value<int?>? height,
    Value<int?>? durationMs,
    Value<int>? thumbSize,
    Value<String?>? metaEnc,
    Value<String?>? wrappedDek,
    Value<String?>? noncePrefix,
    Value<int>? attempts,
    Value<String?>? lastError,
    Value<int>? createdAt,
    Value<int>? rowid,
  }) {
    return UploadsCompanion(
      id: id ?? this.id,
      scope: scope ?? this.scope,
      noteId: noteId ?? this.noteId,
      name: name ?? this.name,
      mime: mime ?? this.mime,
      kind: kind ?? this.kind,
      size: size ?? this.size,
      sha256: sha256 ?? this.sha256,
      width: width ?? this.width,
      height: height ?? this.height,
      durationMs: durationMs ?? this.durationMs,
      thumbSize: thumbSize ?? this.thumbSize,
      metaEnc: metaEnc ?? this.metaEnc,
      wrappedDek: wrappedDek ?? this.wrappedDek,
      noncePrefix: noncePrefix ?? this.noncePrefix,
      attempts: attempts ?? this.attempts,
      lastError: lastError ?? this.lastError,
      createdAt: createdAt ?? this.createdAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (scope.present) {
      map['scope'] = Variable<String>(scope.value);
    }
    if (noteId.present) {
      map['note_id'] = Variable<String>(noteId.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (mime.present) {
      map['mime'] = Variable<String>(mime.value);
    }
    if (kind.present) {
      map['kind'] = Variable<String>(kind.value);
    }
    if (size.present) {
      map['size'] = Variable<int>(size.value);
    }
    if (sha256.present) {
      map['sha256'] = Variable<String>(sha256.value);
    }
    if (width.present) {
      map['width'] = Variable<int>(width.value);
    }
    if (height.present) {
      map['height'] = Variable<int>(height.value);
    }
    if (durationMs.present) {
      map['duration_ms'] = Variable<int>(durationMs.value);
    }
    if (thumbSize.present) {
      map['thumb_size'] = Variable<int>(thumbSize.value);
    }
    if (metaEnc.present) {
      map['meta_enc'] = Variable<String>(metaEnc.value);
    }
    if (wrappedDek.present) {
      map['wrapped_dek'] = Variable<String>(wrappedDek.value);
    }
    if (noncePrefix.present) {
      map['nonce_prefix'] = Variable<String>(noncePrefix.value);
    }
    if (attempts.present) {
      map['attempts'] = Variable<int>(attempts.value);
    }
    if (lastError.present) {
      map['last_error'] = Variable<String>(lastError.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<int>(createdAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('UploadsCompanion(')
          ..write('id: $id, ')
          ..write('scope: $scope, ')
          ..write('noteId: $noteId, ')
          ..write('name: $name, ')
          ..write('mime: $mime, ')
          ..write('kind: $kind, ')
          ..write('size: $size, ')
          ..write('sha256: $sha256, ')
          ..write('width: $width, ')
          ..write('height: $height, ')
          ..write('durationMs: $durationMs, ')
          ..write('thumbSize: $thumbSize, ')
          ..write('metaEnc: $metaEnc, ')
          ..write('wrappedDek: $wrappedDek, ')
          ..write('noncePrefix: $noncePrefix, ')
          ..write('attempts: $attempts, ')
          ..write('lastError: $lastError, ')
          ..write('createdAt: $createdAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $AttachmentCacheTable extends AttachmentCache with TableInfo<$AttachmentCacheTable, CachedFileRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $AttachmentCacheTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _variantMeta = const VerificationMeta('variant');
  @override
  late final GeneratedColumn<String> variant = GeneratedColumn<String>(
    'variant',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sizeMeta = const VerificationMeta('size');
  @override
  late final GeneratedColumn<int> size = GeneratedColumn<int>(
    'size',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _lastUsedAtMeta = const VerificationMeta('lastUsedAt');
  @override
  late final GeneratedColumn<int> lastUsedAt = GeneratedColumn<int>(
    'last_used_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _pinnedMeta = const VerificationMeta('pinned');
  @override
  late final GeneratedColumn<bool> pinned = GeneratedColumn<bool>(
    'pinned',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("pinned" IN (0, 1))'),
    defaultValue: const Constant(false),
  );
  static const VerificationMeta _scopeMeta = const VerificationMeta('scope');
  @override
  late final GeneratedColumn<String> scope = GeneratedColumn<String>(
    'scope',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
    defaultValue: const Constant('normal'),
  );
  static const VerificationMeta _fileKeyMeta = const VerificationMeta('fileKey');
  @override
  late final GeneratedColumn<Uint8List> fileKey = GeneratedColumn<Uint8List>(
    'file_key',
    aliasedName,
    true,
    type: DriftSqlType.blob,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _noncePrefixMeta = const VerificationMeta('noncePrefix');
  @override
  late final GeneratedColumn<Uint8List> noncePrefix = GeneratedColumn<Uint8List>(
    'nonce_prefix',
    aliasedName,
    true,
    type: DriftSqlType.blob,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [id, variant, size, lastUsedAt, pinned, scope, fileKey, noncePrefix];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'attachment_cache';
  @override
  VerificationContext validateIntegrity(Insertable<CachedFileRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('variant')) {
      context.handle(_variantMeta, variant.isAcceptableOrUnknown(data['variant']!, _variantMeta));
    } else if (isInserting) {
      context.missing(_variantMeta);
    }
    if (data.containsKey('size')) {
      context.handle(_sizeMeta, size.isAcceptableOrUnknown(data['size']!, _sizeMeta));
    } else if (isInserting) {
      context.missing(_sizeMeta);
    }
    if (data.containsKey('last_used_at')) {
      context.handle(_lastUsedAtMeta, lastUsedAt.isAcceptableOrUnknown(data['last_used_at']!, _lastUsedAtMeta));
    } else if (isInserting) {
      context.missing(_lastUsedAtMeta);
    }
    if (data.containsKey('pinned')) {
      context.handle(_pinnedMeta, pinned.isAcceptableOrUnknown(data['pinned']!, _pinnedMeta));
    }
    if (data.containsKey('scope')) {
      context.handle(_scopeMeta, scope.isAcceptableOrUnknown(data['scope']!, _scopeMeta));
    }
    if (data.containsKey('file_key')) {
      context.handle(_fileKeyMeta, fileKey.isAcceptableOrUnknown(data['file_key']!, _fileKeyMeta));
    }
    if (data.containsKey('nonce_prefix')) {
      context.handle(_noncePrefixMeta, noncePrefix.isAcceptableOrUnknown(data['nonce_prefix']!, _noncePrefixMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id, variant};
  @override
  CachedFileRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return CachedFileRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}id'])!,
      variant: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}variant'])!,
      size: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}size'])!,
      lastUsedAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}last_used_at'])!,
      pinned: attachedDatabase.typeMapping.read(DriftSqlType.bool, data['${effectivePrefix}pinned'])!,
      scope: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}scope'])!,
      fileKey: attachedDatabase.typeMapping.read(DriftSqlType.blob, data['${effectivePrefix}file_key']),
      noncePrefix: attachedDatabase.typeMapping.read(DriftSqlType.blob, data['${effectivePrefix}nonce_prefix']),
    );
  }

  @override
  $AttachmentCacheTable createAlias(String alias) {
    return $AttachmentCacheTable(attachedDatabase, alias);
  }
}

class CachedFileRow extends DataClass implements Insertable<CachedFileRow> {
  final String id;

  /// body（文件本身）或 thumb（缩略图）
  final String variant;

  /// 磁盘上的字节数（加密存放的是密文的）
  final int size;
  final int lastUsedAt;
  final bool pinned;

  /// `normal` 或 `vault`（私密附件，本来就是密文，原样存放）
  final String scope;

  /// 普通附件的文件的钥匙（32 字节）和 nonce 前缀（19 字节），分块的格式和私密附件一样。私密附件没有；
  /// 升级到第 8 版之前的普通附件也没有（明文，[AttachmentFiles] 处理掉）
  final Uint8List? fileKey;
  final Uint8List? noncePrefix;
  const CachedFileRow({
    required this.id,
    required this.variant,
    required this.size,
    required this.lastUsedAt,
    required this.pinned,
    required this.scope,
    this.fileKey,
    this.noncePrefix,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['variant'] = Variable<String>(variant);
    map['size'] = Variable<int>(size);
    map['last_used_at'] = Variable<int>(lastUsedAt);
    map['pinned'] = Variable<bool>(pinned);
    map['scope'] = Variable<String>(scope);
    if (!nullToAbsent || fileKey != null) {
      map['file_key'] = Variable<Uint8List>(fileKey);
    }
    if (!nullToAbsent || noncePrefix != null) {
      map['nonce_prefix'] = Variable<Uint8List>(noncePrefix);
    }
    return map;
  }

  AttachmentCacheCompanion toCompanion(bool nullToAbsent) {
    return AttachmentCacheCompanion(
      id: Value(id),
      variant: Value(variant),
      size: Value(size),
      lastUsedAt: Value(lastUsedAt),
      pinned: Value(pinned),
      scope: Value(scope),
      fileKey: fileKey == null && nullToAbsent ? const Value.absent() : Value(fileKey),
      noncePrefix: noncePrefix == null && nullToAbsent ? const Value.absent() : Value(noncePrefix),
    );
  }

  factory CachedFileRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return CachedFileRow(
      id: serializer.fromJson<String>(json['id']),
      variant: serializer.fromJson<String>(json['variant']),
      size: serializer.fromJson<int>(json['size']),
      lastUsedAt: serializer.fromJson<int>(json['lastUsedAt']),
      pinned: serializer.fromJson<bool>(json['pinned']),
      scope: serializer.fromJson<String>(json['scope']),
      fileKey: serializer.fromJson<Uint8List?>(json['fileKey']),
      noncePrefix: serializer.fromJson<Uint8List?>(json['noncePrefix']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'variant': serializer.toJson<String>(variant),
      'size': serializer.toJson<int>(size),
      'lastUsedAt': serializer.toJson<int>(lastUsedAt),
      'pinned': serializer.toJson<bool>(pinned),
      'scope': serializer.toJson<String>(scope),
      'fileKey': serializer.toJson<Uint8List?>(fileKey),
      'noncePrefix': serializer.toJson<Uint8List?>(noncePrefix),
    };
  }

  CachedFileRow copyWith({
    String? id,
    String? variant,
    int? size,
    int? lastUsedAt,
    bool? pinned,
    String? scope,
    Value<Uint8List?> fileKey = const Value.absent(),
    Value<Uint8List?> noncePrefix = const Value.absent(),
  }) => CachedFileRow(
    id: id ?? this.id,
    variant: variant ?? this.variant,
    size: size ?? this.size,
    lastUsedAt: lastUsedAt ?? this.lastUsedAt,
    pinned: pinned ?? this.pinned,
    scope: scope ?? this.scope,
    fileKey: fileKey.present ? fileKey.value : this.fileKey,
    noncePrefix: noncePrefix.present ? noncePrefix.value : this.noncePrefix,
  );
  CachedFileRow copyWithCompanion(AttachmentCacheCompanion data) {
    return CachedFileRow(
      id: data.id.present ? data.id.value : this.id,
      variant: data.variant.present ? data.variant.value : this.variant,
      size: data.size.present ? data.size.value : this.size,
      lastUsedAt: data.lastUsedAt.present ? data.lastUsedAt.value : this.lastUsedAt,
      pinned: data.pinned.present ? data.pinned.value : this.pinned,
      scope: data.scope.present ? data.scope.value : this.scope,
      fileKey: data.fileKey.present ? data.fileKey.value : this.fileKey,
      noncePrefix: data.noncePrefix.present ? data.noncePrefix.value : this.noncePrefix,
    );
  }

  @override
  String toString() {
    return (StringBuffer('CachedFileRow(')
          ..write('id: $id, ')
          ..write('variant: $variant, ')
          ..write('size: $size, ')
          ..write('lastUsedAt: $lastUsedAt, ')
          ..write('pinned: $pinned, ')
          ..write('scope: $scope, ')
          ..write('fileKey: $fileKey, ')
          ..write('noncePrefix: $noncePrefix')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    variant,
    size,
    lastUsedAt,
    pinned,
    scope,
    $driftBlobEquality.hash(fileKey),
    $driftBlobEquality.hash(noncePrefix),
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is CachedFileRow &&
          other.id == this.id &&
          other.variant == this.variant &&
          other.size == this.size &&
          other.lastUsedAt == this.lastUsedAt &&
          other.pinned == this.pinned &&
          other.scope == this.scope &&
          $driftBlobEquality.equals(other.fileKey, this.fileKey) &&
          $driftBlobEquality.equals(other.noncePrefix, this.noncePrefix));
}

class AttachmentCacheCompanion extends UpdateCompanion<CachedFileRow> {
  final Value<String> id;
  final Value<String> variant;
  final Value<int> size;
  final Value<int> lastUsedAt;
  final Value<bool> pinned;
  final Value<String> scope;
  final Value<Uint8List?> fileKey;
  final Value<Uint8List?> noncePrefix;
  final Value<int> rowid;
  const AttachmentCacheCompanion({
    this.id = const Value.absent(),
    this.variant = const Value.absent(),
    this.size = const Value.absent(),
    this.lastUsedAt = const Value.absent(),
    this.pinned = const Value.absent(),
    this.scope = const Value.absent(),
    this.fileKey = const Value.absent(),
    this.noncePrefix = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  AttachmentCacheCompanion.insert({
    required String id,
    required String variant,
    required int size,
    required int lastUsedAt,
    this.pinned = const Value.absent(),
    this.scope = const Value.absent(),
    this.fileKey = const Value.absent(),
    this.noncePrefix = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       variant = Value(variant),
       size = Value(size),
       lastUsedAt = Value(lastUsedAt);
  static Insertable<CachedFileRow> custom({
    Expression<String>? id,
    Expression<String>? variant,
    Expression<int>? size,
    Expression<int>? lastUsedAt,
    Expression<bool>? pinned,
    Expression<String>? scope,
    Expression<Uint8List>? fileKey,
    Expression<Uint8List>? noncePrefix,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (variant != null) 'variant': variant,
      if (size != null) 'size': size,
      if (lastUsedAt != null) 'last_used_at': lastUsedAt,
      if (pinned != null) 'pinned': pinned,
      if (scope != null) 'scope': scope,
      if (fileKey != null) 'file_key': fileKey,
      if (noncePrefix != null) 'nonce_prefix': noncePrefix,
      if (rowid != null) 'rowid': rowid,
    });
  }

  AttachmentCacheCompanion copyWith({
    Value<String>? id,
    Value<String>? variant,
    Value<int>? size,
    Value<int>? lastUsedAt,
    Value<bool>? pinned,
    Value<String>? scope,
    Value<Uint8List?>? fileKey,
    Value<Uint8List?>? noncePrefix,
    Value<int>? rowid,
  }) {
    return AttachmentCacheCompanion(
      id: id ?? this.id,
      variant: variant ?? this.variant,
      size: size ?? this.size,
      lastUsedAt: lastUsedAt ?? this.lastUsedAt,
      pinned: pinned ?? this.pinned,
      scope: scope ?? this.scope,
      fileKey: fileKey ?? this.fileKey,
      noncePrefix: noncePrefix ?? this.noncePrefix,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (variant.present) {
      map['variant'] = Variable<String>(variant.value);
    }
    if (size.present) {
      map['size'] = Variable<int>(size.value);
    }
    if (lastUsedAt.present) {
      map['last_used_at'] = Variable<int>(lastUsedAt.value);
    }
    if (pinned.present) {
      map['pinned'] = Variable<bool>(pinned.value);
    }
    if (scope.present) {
      map['scope'] = Variable<String>(scope.value);
    }
    if (fileKey.present) {
      map['file_key'] = Variable<Uint8List>(fileKey.value);
    }
    if (noncePrefix.present) {
      map['nonce_prefix'] = Variable<Uint8List>(noncePrefix.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('AttachmentCacheCompanion(')
          ..write('id: $id, ')
          ..write('variant: $variant, ')
          ..write('size: $size, ')
          ..write('lastUsedAt: $lastUsedAt, ')
          ..write('pinned: $pinned, ')
          ..write('scope: $scope, ')
          ..write('fileKey: $fileKey, ')
          ..write('noncePrefix: $noncePrefix, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ShareLinksTable extends ShareLinks with TableInfo<$ShareLinksTable, ShareLinkRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ShareLinksTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _noteIdMeta = const VerificationMeta('noteId');
  @override
  late final GeneratedColumn<String> noteId = GeneratedColumn<String>(
    'note_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _urlMeta = const VerificationMeta('url');
  @override
  late final GeneratedColumn<String> url = GeneratedColumn<String>(
    'url',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _expiresAtMeta = const VerificationMeta('expiresAt');
  @override
  late final GeneratedColumn<int> expiresAt = GeneratedColumn<int>(
    'expires_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta('createdAt');
  @override
  late final GeneratedColumn<int> createdAt = GeneratedColumn<int>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [id, noteId, url, expiresAt, createdAt];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'share_links';
  @override
  VerificationContext validateIntegrity(Insertable<ShareLinkRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('note_id')) {
      context.handle(_noteIdMeta, noteId.isAcceptableOrUnknown(data['note_id']!, _noteIdMeta));
    } else if (isInserting) {
      context.missing(_noteIdMeta);
    }
    if (data.containsKey('url')) {
      context.handle(_urlMeta, url.isAcceptableOrUnknown(data['url']!, _urlMeta));
    } else if (isInserting) {
      context.missing(_urlMeta);
    }
    if (data.containsKey('expires_at')) {
      context.handle(_expiresAtMeta, expiresAt.isAcceptableOrUnknown(data['expires_at']!, _expiresAtMeta));
    } else if (isInserting) {
      context.missing(_expiresAtMeta);
    }
    if (data.containsKey('created_at')) {
      context.handle(_createdAtMeta, createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta));
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  ShareLinkRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return ShareLinkRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}id'])!,
      noteId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}note_id'])!,
      url: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}url'])!,
      expiresAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}expires_at'])!,
      createdAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}created_at'])!,
    );
  }

  @override
  $ShareLinksTable createAlias(String alias) {
    return $ShareLinksTable(attachedDatabase, alias);
  }
}

class ShareLinkRow extends DataClass implements Insertable<ShareLinkRow> {
  /// 分享的 id
  final String id;
  final String noteId;

  /// `<规范地址>/s/<id>#<令牌>`
  final String url;
  final int expiresAt;
  final int createdAt;
  const ShareLinkRow({
    required this.id,
    required this.noteId,
    required this.url,
    required this.expiresAt,
    required this.createdAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['note_id'] = Variable<String>(noteId);
    map['url'] = Variable<String>(url);
    map['expires_at'] = Variable<int>(expiresAt);
    map['created_at'] = Variable<int>(createdAt);
    return map;
  }

  ShareLinksCompanion toCompanion(bool nullToAbsent) {
    return ShareLinksCompanion(
      id: Value(id),
      noteId: Value(noteId),
      url: Value(url),
      expiresAt: Value(expiresAt),
      createdAt: Value(createdAt),
    );
  }

  factory ShareLinkRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return ShareLinkRow(
      id: serializer.fromJson<String>(json['id']),
      noteId: serializer.fromJson<String>(json['noteId']),
      url: serializer.fromJson<String>(json['url']),
      expiresAt: serializer.fromJson<int>(json['expiresAt']),
      createdAt: serializer.fromJson<int>(json['createdAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'noteId': serializer.toJson<String>(noteId),
      'url': serializer.toJson<String>(url),
      'expiresAt': serializer.toJson<int>(expiresAt),
      'createdAt': serializer.toJson<int>(createdAt),
    };
  }

  ShareLinkRow copyWith({String? id, String? noteId, String? url, int? expiresAt, int? createdAt}) => ShareLinkRow(
    id: id ?? this.id,
    noteId: noteId ?? this.noteId,
    url: url ?? this.url,
    expiresAt: expiresAt ?? this.expiresAt,
    createdAt: createdAt ?? this.createdAt,
  );
  ShareLinkRow copyWithCompanion(ShareLinksCompanion data) {
    return ShareLinkRow(
      id: data.id.present ? data.id.value : this.id,
      noteId: data.noteId.present ? data.noteId.value : this.noteId,
      url: data.url.present ? data.url.value : this.url,
      expiresAt: data.expiresAt.present ? data.expiresAt.value : this.expiresAt,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('ShareLinkRow(')
          ..write('id: $id, ')
          ..write('noteId: $noteId, ')
          ..write('url: $url, ')
          ..write('expiresAt: $expiresAt, ')
          ..write('createdAt: $createdAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, noteId, url, expiresAt, createdAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is ShareLinkRow &&
          other.id == this.id &&
          other.noteId == this.noteId &&
          other.url == this.url &&
          other.expiresAt == this.expiresAt &&
          other.createdAt == this.createdAt);
}

class ShareLinksCompanion extends UpdateCompanion<ShareLinkRow> {
  final Value<String> id;
  final Value<String> noteId;
  final Value<String> url;
  final Value<int> expiresAt;
  final Value<int> createdAt;
  final Value<int> rowid;
  const ShareLinksCompanion({
    this.id = const Value.absent(),
    this.noteId = const Value.absent(),
    this.url = const Value.absent(),
    this.expiresAt = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ShareLinksCompanion.insert({
    required String id,
    required String noteId,
    required String url,
    required int expiresAt,
    required int createdAt,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       noteId = Value(noteId),
       url = Value(url),
       expiresAt = Value(expiresAt),
       createdAt = Value(createdAt);
  static Insertable<ShareLinkRow> custom({
    Expression<String>? id,
    Expression<String>? noteId,
    Expression<String>? url,
    Expression<int>? expiresAt,
    Expression<int>? createdAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (noteId != null) 'note_id': noteId,
      if (url != null) 'url': url,
      if (expiresAt != null) 'expires_at': expiresAt,
      if (createdAt != null) 'created_at': createdAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ShareLinksCompanion copyWith({
    Value<String>? id,
    Value<String>? noteId,
    Value<String>? url,
    Value<int>? expiresAt,
    Value<int>? createdAt,
    Value<int>? rowid,
  }) {
    return ShareLinksCompanion(
      id: id ?? this.id,
      noteId: noteId ?? this.noteId,
      url: url ?? this.url,
      expiresAt: expiresAt ?? this.expiresAt,
      createdAt: createdAt ?? this.createdAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (noteId.present) {
      map['note_id'] = Variable<String>(noteId.value);
    }
    if (url.present) {
      map['url'] = Variable<String>(url.value);
    }
    if (expiresAt.present) {
      map['expires_at'] = Variable<int>(expiresAt.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<int>(createdAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ShareLinksCompanion(')
          ..write('id: $id, ')
          ..write('noteId: $noteId, ')
          ..write('url: $url, ')
          ..write('expiresAt: $expiresAt, ')
          ..write('createdAt: $createdAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $VaultFoldersTable extends VaultFolders with TableInfo<$VaultFoldersTable, VaultFolderRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $VaultFoldersTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _parentIdMeta = const VerificationMeta('parentId');
  @override
  late final GeneratedColumn<String> parentId = GeneratedColumn<String>(
    'parent_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _metaEncMeta = const VerificationMeta('metaEnc');
  @override
  late final GeneratedColumn<String> metaEnc = GeneratedColumn<String>(
    'meta_enc',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _wrappedDekMeta = const VerificationMeta('wrappedDek');
  @override
  late final GeneratedColumn<String> wrappedDek = GeneratedColumn<String>(
    'wrapped_dek',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sortKeyMeta = const VerificationMeta('sortKey');
  @override
  late final GeneratedColumn<String> sortKey = GeneratedColumn<String>(
    'sort_key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta('createdAt');
  @override
  late final GeneratedColumn<int> createdAt = GeneratedColumn<int>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta('updatedAt');
  @override
  late final GeneratedColumn<int> updatedAt = GeneratedColumn<int>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _deletedAtMeta = const VerificationMeta('deletedAt');
  @override
  late final GeneratedColumn<int> deletedAt = GeneratedColumn<int>(
    'deleted_at',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _changeSeqMeta = const VerificationMeta('changeSeq');
  @override
  late final GeneratedColumn<int> changeSeq = GeneratedColumn<int>(
    'change_seq',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _serverMeta = const VerificationMeta('server');
  @override
  late final GeneratedColumn<String> server = GeneratedColumn<String>(
    'server',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _seenGenMeta = const VerificationMeta('seenGen');
  @override
  late final GeneratedColumn<int> seenGen = GeneratedColumn<int>(
    'seen_gen',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    parentId,
    metaEnc,
    wrappedDek,
    sortKey,
    createdAt,
    updatedAt,
    deletedAt,
    changeSeq,
    server,
    seenGen,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'vault_folders';
  @override
  VerificationContext validateIntegrity(Insertable<VaultFolderRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('parent_id')) {
      context.handle(_parentIdMeta, parentId.isAcceptableOrUnknown(data['parent_id']!, _parentIdMeta));
    }
    if (data.containsKey('meta_enc')) {
      context.handle(_metaEncMeta, metaEnc.isAcceptableOrUnknown(data['meta_enc']!, _metaEncMeta));
    } else if (isInserting) {
      context.missing(_metaEncMeta);
    }
    if (data.containsKey('wrapped_dek')) {
      context.handle(_wrappedDekMeta, wrappedDek.isAcceptableOrUnknown(data['wrapped_dek']!, _wrappedDekMeta));
    } else if (isInserting) {
      context.missing(_wrappedDekMeta);
    }
    if (data.containsKey('sort_key')) {
      context.handle(_sortKeyMeta, sortKey.isAcceptableOrUnknown(data['sort_key']!, _sortKeyMeta));
    } else if (isInserting) {
      context.missing(_sortKeyMeta);
    }
    if (data.containsKey('created_at')) {
      context.handle(_createdAtMeta, createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta));
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(_updatedAtMeta, updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta));
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('deleted_at')) {
      context.handle(_deletedAtMeta, deletedAt.isAcceptableOrUnknown(data['deleted_at']!, _deletedAtMeta));
    }
    if (data.containsKey('change_seq')) {
      context.handle(_changeSeqMeta, changeSeq.isAcceptableOrUnknown(data['change_seq']!, _changeSeqMeta));
    }
    if (data.containsKey('server')) {
      context.handle(_serverMeta, server.isAcceptableOrUnknown(data['server']!, _serverMeta));
    }
    if (data.containsKey('seen_gen')) {
      context.handle(_seenGenMeta, seenGen.isAcceptableOrUnknown(data['seen_gen']!, _seenGenMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  VaultFolderRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return VaultFolderRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}id'])!,
      parentId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}parent_id']),
      metaEnc: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}meta_enc'])!,
      wrappedDek: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}wrapped_dek'])!,
      sortKey: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}sort_key'])!,
      createdAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}created_at'])!,
      updatedAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}updated_at'])!,
      deletedAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}deleted_at']),
      changeSeq: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}change_seq'])!,
      server: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}server']),
      seenGen: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}seen_gen'])!,
    );
  }

  @override
  $VaultFoldersTable createAlias(String alias) {
    return $VaultFoldersTable(attachedDatabase, alias);
  }
}

class VaultFolderRow extends DataClass implements Insertable<VaultFolderRow> {
  final String id;
  final String? parentId;

  /// 文件夹元数据的密文（种类 5）：{"name": …}
  final String metaEnc;

  /// 被 Vault Key 加密的 DEK（种类 2）
  final String wrappedDek;
  final String sortKey;
  final int createdAt;
  final int updatedAt;
  final int? deletedAt;
  final int changeSeq;
  final String? server;
  final int seenGen;
  const VaultFolderRow({
    required this.id,
    this.parentId,
    required this.metaEnc,
    required this.wrappedDek,
    required this.sortKey,
    required this.createdAt,
    required this.updatedAt,
    this.deletedAt,
    required this.changeSeq,
    this.server,
    required this.seenGen,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    if (!nullToAbsent || parentId != null) {
      map['parent_id'] = Variable<String>(parentId);
    }
    map['meta_enc'] = Variable<String>(metaEnc);
    map['wrapped_dek'] = Variable<String>(wrappedDek);
    map['sort_key'] = Variable<String>(sortKey);
    map['created_at'] = Variable<int>(createdAt);
    map['updated_at'] = Variable<int>(updatedAt);
    if (!nullToAbsent || deletedAt != null) {
      map['deleted_at'] = Variable<int>(deletedAt);
    }
    map['change_seq'] = Variable<int>(changeSeq);
    if (!nullToAbsent || server != null) {
      map['server'] = Variable<String>(server);
    }
    map['seen_gen'] = Variable<int>(seenGen);
    return map;
  }

  VaultFoldersCompanion toCompanion(bool nullToAbsent) {
    return VaultFoldersCompanion(
      id: Value(id),
      parentId: parentId == null && nullToAbsent ? const Value.absent() : Value(parentId),
      metaEnc: Value(metaEnc),
      wrappedDek: Value(wrappedDek),
      sortKey: Value(sortKey),
      createdAt: Value(createdAt),
      updatedAt: Value(updatedAt),
      deletedAt: deletedAt == null && nullToAbsent ? const Value.absent() : Value(deletedAt),
      changeSeq: Value(changeSeq),
      server: server == null && nullToAbsent ? const Value.absent() : Value(server),
      seenGen: Value(seenGen),
    );
  }

  factory VaultFolderRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return VaultFolderRow(
      id: serializer.fromJson<String>(json['id']),
      parentId: serializer.fromJson<String?>(json['parentId']),
      metaEnc: serializer.fromJson<String>(json['metaEnc']),
      wrappedDek: serializer.fromJson<String>(json['wrappedDek']),
      sortKey: serializer.fromJson<String>(json['sortKey']),
      createdAt: serializer.fromJson<int>(json['createdAt']),
      updatedAt: serializer.fromJson<int>(json['updatedAt']),
      deletedAt: serializer.fromJson<int?>(json['deletedAt']),
      changeSeq: serializer.fromJson<int>(json['changeSeq']),
      server: serializer.fromJson<String?>(json['server']),
      seenGen: serializer.fromJson<int>(json['seenGen']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'parentId': serializer.toJson<String?>(parentId),
      'metaEnc': serializer.toJson<String>(metaEnc),
      'wrappedDek': serializer.toJson<String>(wrappedDek),
      'sortKey': serializer.toJson<String>(sortKey),
      'createdAt': serializer.toJson<int>(createdAt),
      'updatedAt': serializer.toJson<int>(updatedAt),
      'deletedAt': serializer.toJson<int?>(deletedAt),
      'changeSeq': serializer.toJson<int>(changeSeq),
      'server': serializer.toJson<String?>(server),
      'seenGen': serializer.toJson<int>(seenGen),
    };
  }

  VaultFolderRow copyWith({
    String? id,
    Value<String?> parentId = const Value.absent(),
    String? metaEnc,
    String? wrappedDek,
    String? sortKey,
    int? createdAt,
    int? updatedAt,
    Value<int?> deletedAt = const Value.absent(),
    int? changeSeq,
    Value<String?> server = const Value.absent(),
    int? seenGen,
  }) => VaultFolderRow(
    id: id ?? this.id,
    parentId: parentId.present ? parentId.value : this.parentId,
    metaEnc: metaEnc ?? this.metaEnc,
    wrappedDek: wrappedDek ?? this.wrappedDek,
    sortKey: sortKey ?? this.sortKey,
    createdAt: createdAt ?? this.createdAt,
    updatedAt: updatedAt ?? this.updatedAt,
    deletedAt: deletedAt.present ? deletedAt.value : this.deletedAt,
    changeSeq: changeSeq ?? this.changeSeq,
    server: server.present ? server.value : this.server,
    seenGen: seenGen ?? this.seenGen,
  );
  VaultFolderRow copyWithCompanion(VaultFoldersCompanion data) {
    return VaultFolderRow(
      id: data.id.present ? data.id.value : this.id,
      parentId: data.parentId.present ? data.parentId.value : this.parentId,
      metaEnc: data.metaEnc.present ? data.metaEnc.value : this.metaEnc,
      wrappedDek: data.wrappedDek.present ? data.wrappedDek.value : this.wrappedDek,
      sortKey: data.sortKey.present ? data.sortKey.value : this.sortKey,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      deletedAt: data.deletedAt.present ? data.deletedAt.value : this.deletedAt,
      changeSeq: data.changeSeq.present ? data.changeSeq.value : this.changeSeq,
      server: data.server.present ? data.server.value : this.server,
      seenGen: data.seenGen.present ? data.seenGen.value : this.seenGen,
    );
  }

  @override
  String toString() {
    return (StringBuffer('VaultFolderRow(')
          ..write('id: $id, ')
          ..write('parentId: $parentId, ')
          ..write('metaEnc: $metaEnc, ')
          ..write('wrappedDek: $wrappedDek, ')
          ..write('sortKey: $sortKey, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('deletedAt: $deletedAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('server: $server, ')
          ..write('seenGen: $seenGen')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    parentId,
    metaEnc,
    wrappedDek,
    sortKey,
    createdAt,
    updatedAt,
    deletedAt,
    changeSeq,
    server,
    seenGen,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is VaultFolderRow &&
          other.id == this.id &&
          other.parentId == this.parentId &&
          other.metaEnc == this.metaEnc &&
          other.wrappedDek == this.wrappedDek &&
          other.sortKey == this.sortKey &&
          other.createdAt == this.createdAt &&
          other.updatedAt == this.updatedAt &&
          other.deletedAt == this.deletedAt &&
          other.changeSeq == this.changeSeq &&
          other.server == this.server &&
          other.seenGen == this.seenGen);
}

class VaultFoldersCompanion extends UpdateCompanion<VaultFolderRow> {
  final Value<String> id;
  final Value<String?> parentId;
  final Value<String> metaEnc;
  final Value<String> wrappedDek;
  final Value<String> sortKey;
  final Value<int> createdAt;
  final Value<int> updatedAt;
  final Value<int?> deletedAt;
  final Value<int> changeSeq;
  final Value<String?> server;
  final Value<int> seenGen;
  final Value<int> rowid;
  const VaultFoldersCompanion({
    this.id = const Value.absent(),
    this.parentId = const Value.absent(),
    this.metaEnc = const Value.absent(),
    this.wrappedDek = const Value.absent(),
    this.sortKey = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.deletedAt = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.server = const Value.absent(),
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  VaultFoldersCompanion.insert({
    required String id,
    this.parentId = const Value.absent(),
    required String metaEnc,
    required String wrappedDek,
    required String sortKey,
    required int createdAt,
    required int updatedAt,
    this.deletedAt = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.server = const Value.absent(),
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       metaEnc = Value(metaEnc),
       wrappedDek = Value(wrappedDek),
       sortKey = Value(sortKey),
       createdAt = Value(createdAt),
       updatedAt = Value(updatedAt);
  static Insertable<VaultFolderRow> custom({
    Expression<String>? id,
    Expression<String>? parentId,
    Expression<String>? metaEnc,
    Expression<String>? wrappedDek,
    Expression<String>? sortKey,
    Expression<int>? createdAt,
    Expression<int>? updatedAt,
    Expression<int>? deletedAt,
    Expression<int>? changeSeq,
    Expression<String>? server,
    Expression<int>? seenGen,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (parentId != null) 'parent_id': parentId,
      if (metaEnc != null) 'meta_enc': metaEnc,
      if (wrappedDek != null) 'wrapped_dek': wrappedDek,
      if (sortKey != null) 'sort_key': sortKey,
      if (createdAt != null) 'created_at': createdAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (deletedAt != null) 'deleted_at': deletedAt,
      if (changeSeq != null) 'change_seq': changeSeq,
      if (server != null) 'server': server,
      if (seenGen != null) 'seen_gen': seenGen,
      if (rowid != null) 'rowid': rowid,
    });
  }

  VaultFoldersCompanion copyWith({
    Value<String>? id,
    Value<String?>? parentId,
    Value<String>? metaEnc,
    Value<String>? wrappedDek,
    Value<String>? sortKey,
    Value<int>? createdAt,
    Value<int>? updatedAt,
    Value<int?>? deletedAt,
    Value<int>? changeSeq,
    Value<String?>? server,
    Value<int>? seenGen,
    Value<int>? rowid,
  }) {
    return VaultFoldersCompanion(
      id: id ?? this.id,
      parentId: parentId ?? this.parentId,
      metaEnc: metaEnc ?? this.metaEnc,
      wrappedDek: wrappedDek ?? this.wrappedDek,
      sortKey: sortKey ?? this.sortKey,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      deletedAt: deletedAt ?? this.deletedAt,
      changeSeq: changeSeq ?? this.changeSeq,
      server: server ?? this.server,
      seenGen: seenGen ?? this.seenGen,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (parentId.present) {
      map['parent_id'] = Variable<String>(parentId.value);
    }
    if (metaEnc.present) {
      map['meta_enc'] = Variable<String>(metaEnc.value);
    }
    if (wrappedDek.present) {
      map['wrapped_dek'] = Variable<String>(wrappedDek.value);
    }
    if (sortKey.present) {
      map['sort_key'] = Variable<String>(sortKey.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<int>(createdAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<int>(updatedAt.value);
    }
    if (deletedAt.present) {
      map['deleted_at'] = Variable<int>(deletedAt.value);
    }
    if (changeSeq.present) {
      map['change_seq'] = Variable<int>(changeSeq.value);
    }
    if (server.present) {
      map['server'] = Variable<String>(server.value);
    }
    if (seenGen.present) {
      map['seen_gen'] = Variable<int>(seenGen.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('VaultFoldersCompanion(')
          ..write('id: $id, ')
          ..write('parentId: $parentId, ')
          ..write('metaEnc: $metaEnc, ')
          ..write('wrappedDek: $wrappedDek, ')
          ..write('sortKey: $sortKey, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('deletedAt: $deletedAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('server: $server, ')
          ..write('seenGen: $seenGen, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $VaultNotesTable extends VaultNotes with TableInfo<$VaultNotesTable, VaultNoteRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $VaultNotesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _folderIdMeta = const VerificationMeta('folderId');
  @override
  late final GeneratedColumn<String> folderId = GeneratedColumn<String>(
    'folder_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _metaEncMeta = const VerificationMeta('metaEnc');
  @override
  late final GeneratedColumn<String> metaEnc = GeneratedColumn<String>(
    'meta_enc',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _wrappedDekMeta = const VerificationMeta('wrappedDek');
  @override
  late final GeneratedColumn<String> wrappedDek = GeneratedColumn<String>(
    'wrapped_dek',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _formatMeta = const VerificationMeta('format');
  @override
  late final GeneratedColumn<String> format = GeneratedColumn<String>(
    'format',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _pinnedMeta = const VerificationMeta('pinned');
  @override
  late final GeneratedColumn<bool> pinned = GeneratedColumn<bool>(
    'pinned',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("pinned" IN (0, 1))'),
  );
  static const VerificationMeta _schemaVersionMeta = const VerificationMeta('schemaVersion');
  @override
  late final GeneratedColumn<int> schemaVersion = GeneratedColumn<int>(
    'schema_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _contentVersionMeta = const VerificationMeta('contentVersion');
  @override
  late final GeneratedColumn<int> contentVersion = GeneratedColumn<int>(
    'content_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _contentSizeMeta = const VerificationMeta('contentSize');
  @override
  late final GeneratedColumn<int> contentSize = GeneratedColumn<int>(
    'content_size',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta('createdAt');
  @override
  late final GeneratedColumn<int> createdAt = GeneratedColumn<int>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta('updatedAt');
  @override
  late final GeneratedColumn<int> updatedAt = GeneratedColumn<int>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _deletedAtMeta = const VerificationMeta('deletedAt');
  @override
  late final GeneratedColumn<int> deletedAt = GeneratedColumn<int>(
    'deleted_at',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _changeSeqMeta = const VerificationMeta('changeSeq');
  @override
  late final GeneratedColumn<int> changeSeq = GeneratedColumn<int>(
    'change_seq',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _serverMeta = const VerificationMeta('server');
  @override
  late final GeneratedColumn<String> server = GeneratedColumn<String>(
    'server',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _seenGenMeta = const VerificationMeta('seenGen');
  @override
  late final GeneratedColumn<int> seenGen = GeneratedColumn<int>(
    'seen_gen',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    folderId,
    metaEnc,
    wrappedDek,
    format,
    pinned,
    schemaVersion,
    contentVersion,
    contentSize,
    createdAt,
    updatedAt,
    deletedAt,
    changeSeq,
    server,
    seenGen,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'vault_notes';
  @override
  VerificationContext validateIntegrity(Insertable<VaultNoteRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('folder_id')) {
      context.handle(_folderIdMeta, folderId.isAcceptableOrUnknown(data['folder_id']!, _folderIdMeta));
    }
    if (data.containsKey('meta_enc')) {
      context.handle(_metaEncMeta, metaEnc.isAcceptableOrUnknown(data['meta_enc']!, _metaEncMeta));
    } else if (isInserting) {
      context.missing(_metaEncMeta);
    }
    if (data.containsKey('wrapped_dek')) {
      context.handle(_wrappedDekMeta, wrappedDek.isAcceptableOrUnknown(data['wrapped_dek']!, _wrappedDekMeta));
    } else if (isInserting) {
      context.missing(_wrappedDekMeta);
    }
    if (data.containsKey('format')) {
      context.handle(_formatMeta, format.isAcceptableOrUnknown(data['format']!, _formatMeta));
    } else if (isInserting) {
      context.missing(_formatMeta);
    }
    if (data.containsKey('pinned')) {
      context.handle(_pinnedMeta, pinned.isAcceptableOrUnknown(data['pinned']!, _pinnedMeta));
    } else if (isInserting) {
      context.missing(_pinnedMeta);
    }
    if (data.containsKey('schema_version')) {
      context.handle(
        _schemaVersionMeta,
        schemaVersion.isAcceptableOrUnknown(data['schema_version']!, _schemaVersionMeta),
      );
    } else if (isInserting) {
      context.missing(_schemaVersionMeta);
    }
    if (data.containsKey('content_version')) {
      context.handle(
        _contentVersionMeta,
        contentVersion.isAcceptableOrUnknown(data['content_version']!, _contentVersionMeta),
      );
    }
    if (data.containsKey('content_size')) {
      context.handle(_contentSizeMeta, contentSize.isAcceptableOrUnknown(data['content_size']!, _contentSizeMeta));
    }
    if (data.containsKey('created_at')) {
      context.handle(_createdAtMeta, createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta));
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(_updatedAtMeta, updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta));
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('deleted_at')) {
      context.handle(_deletedAtMeta, deletedAt.isAcceptableOrUnknown(data['deleted_at']!, _deletedAtMeta));
    }
    if (data.containsKey('change_seq')) {
      context.handle(_changeSeqMeta, changeSeq.isAcceptableOrUnknown(data['change_seq']!, _changeSeqMeta));
    }
    if (data.containsKey('server')) {
      context.handle(_serverMeta, server.isAcceptableOrUnknown(data['server']!, _serverMeta));
    }
    if (data.containsKey('seen_gen')) {
      context.handle(_seenGenMeta, seenGen.isAcceptableOrUnknown(data['seen_gen']!, _seenGenMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  VaultNoteRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return VaultNoteRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}id'])!,
      folderId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}folder_id']),
      metaEnc: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}meta_enc'])!,
      wrappedDek: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}wrapped_dek'])!,
      format: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}format'])!,
      pinned: attachedDatabase.typeMapping.read(DriftSqlType.bool, data['${effectivePrefix}pinned'])!,
      schemaVersion: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}schema_version'])!,
      contentVersion: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}content_version'])!,
      contentSize: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}content_size'])!,
      createdAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}created_at'])!,
      updatedAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}updated_at'])!,
      deletedAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}deleted_at']),
      changeSeq: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}change_seq'])!,
      server: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}server']),
      seenGen: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}seen_gen'])!,
    );
  }

  @override
  $VaultNotesTable createAlias(String alias) {
    return $VaultNotesTable(attachedDatabase, alias);
  }
}

class VaultNoteRow extends DataClass implements Insertable<VaultNoteRow> {
  final String id;
  final String? folderId;

  /// 笔记元数据的密文（种类 3）：{"title": …, "excerpt": …}
  final String metaEnc;
  final String wrappedDek;
  final String format;
  final bool pinned;
  final int schemaVersion;
  final int contentVersion;

  /// 正文密文的字符数（服务端这样算）
  final int contentSize;
  final int createdAt;
  final int updatedAt;
  final int? deletedAt;
  final int changeSeq;
  final String? server;
  final int seenGen;
  const VaultNoteRow({
    required this.id,
    this.folderId,
    required this.metaEnc,
    required this.wrappedDek,
    required this.format,
    required this.pinned,
    required this.schemaVersion,
    required this.contentVersion,
    required this.contentSize,
    required this.createdAt,
    required this.updatedAt,
    this.deletedAt,
    required this.changeSeq,
    this.server,
    required this.seenGen,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    if (!nullToAbsent || folderId != null) {
      map['folder_id'] = Variable<String>(folderId);
    }
    map['meta_enc'] = Variable<String>(metaEnc);
    map['wrapped_dek'] = Variable<String>(wrappedDek);
    map['format'] = Variable<String>(format);
    map['pinned'] = Variable<bool>(pinned);
    map['schema_version'] = Variable<int>(schemaVersion);
    map['content_version'] = Variable<int>(contentVersion);
    map['content_size'] = Variable<int>(contentSize);
    map['created_at'] = Variable<int>(createdAt);
    map['updated_at'] = Variable<int>(updatedAt);
    if (!nullToAbsent || deletedAt != null) {
      map['deleted_at'] = Variable<int>(deletedAt);
    }
    map['change_seq'] = Variable<int>(changeSeq);
    if (!nullToAbsent || server != null) {
      map['server'] = Variable<String>(server);
    }
    map['seen_gen'] = Variable<int>(seenGen);
    return map;
  }

  VaultNotesCompanion toCompanion(bool nullToAbsent) {
    return VaultNotesCompanion(
      id: Value(id),
      folderId: folderId == null && nullToAbsent ? const Value.absent() : Value(folderId),
      metaEnc: Value(metaEnc),
      wrappedDek: Value(wrappedDek),
      format: Value(format),
      pinned: Value(pinned),
      schemaVersion: Value(schemaVersion),
      contentVersion: Value(contentVersion),
      contentSize: Value(contentSize),
      createdAt: Value(createdAt),
      updatedAt: Value(updatedAt),
      deletedAt: deletedAt == null && nullToAbsent ? const Value.absent() : Value(deletedAt),
      changeSeq: Value(changeSeq),
      server: server == null && nullToAbsent ? const Value.absent() : Value(server),
      seenGen: Value(seenGen),
    );
  }

  factory VaultNoteRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return VaultNoteRow(
      id: serializer.fromJson<String>(json['id']),
      folderId: serializer.fromJson<String?>(json['folderId']),
      metaEnc: serializer.fromJson<String>(json['metaEnc']),
      wrappedDek: serializer.fromJson<String>(json['wrappedDek']),
      format: serializer.fromJson<String>(json['format']),
      pinned: serializer.fromJson<bool>(json['pinned']),
      schemaVersion: serializer.fromJson<int>(json['schemaVersion']),
      contentVersion: serializer.fromJson<int>(json['contentVersion']),
      contentSize: serializer.fromJson<int>(json['contentSize']),
      createdAt: serializer.fromJson<int>(json['createdAt']),
      updatedAt: serializer.fromJson<int>(json['updatedAt']),
      deletedAt: serializer.fromJson<int?>(json['deletedAt']),
      changeSeq: serializer.fromJson<int>(json['changeSeq']),
      server: serializer.fromJson<String?>(json['server']),
      seenGen: serializer.fromJson<int>(json['seenGen']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'folderId': serializer.toJson<String?>(folderId),
      'metaEnc': serializer.toJson<String>(metaEnc),
      'wrappedDek': serializer.toJson<String>(wrappedDek),
      'format': serializer.toJson<String>(format),
      'pinned': serializer.toJson<bool>(pinned),
      'schemaVersion': serializer.toJson<int>(schemaVersion),
      'contentVersion': serializer.toJson<int>(contentVersion),
      'contentSize': serializer.toJson<int>(contentSize),
      'createdAt': serializer.toJson<int>(createdAt),
      'updatedAt': serializer.toJson<int>(updatedAt),
      'deletedAt': serializer.toJson<int?>(deletedAt),
      'changeSeq': serializer.toJson<int>(changeSeq),
      'server': serializer.toJson<String?>(server),
      'seenGen': serializer.toJson<int>(seenGen),
    };
  }

  VaultNoteRow copyWith({
    String? id,
    Value<String?> folderId = const Value.absent(),
    String? metaEnc,
    String? wrappedDek,
    String? format,
    bool? pinned,
    int? schemaVersion,
    int? contentVersion,
    int? contentSize,
    int? createdAt,
    int? updatedAt,
    Value<int?> deletedAt = const Value.absent(),
    int? changeSeq,
    Value<String?> server = const Value.absent(),
    int? seenGen,
  }) => VaultNoteRow(
    id: id ?? this.id,
    folderId: folderId.present ? folderId.value : this.folderId,
    metaEnc: metaEnc ?? this.metaEnc,
    wrappedDek: wrappedDek ?? this.wrappedDek,
    format: format ?? this.format,
    pinned: pinned ?? this.pinned,
    schemaVersion: schemaVersion ?? this.schemaVersion,
    contentVersion: contentVersion ?? this.contentVersion,
    contentSize: contentSize ?? this.contentSize,
    createdAt: createdAt ?? this.createdAt,
    updatedAt: updatedAt ?? this.updatedAt,
    deletedAt: deletedAt.present ? deletedAt.value : this.deletedAt,
    changeSeq: changeSeq ?? this.changeSeq,
    server: server.present ? server.value : this.server,
    seenGen: seenGen ?? this.seenGen,
  );
  VaultNoteRow copyWithCompanion(VaultNotesCompanion data) {
    return VaultNoteRow(
      id: data.id.present ? data.id.value : this.id,
      folderId: data.folderId.present ? data.folderId.value : this.folderId,
      metaEnc: data.metaEnc.present ? data.metaEnc.value : this.metaEnc,
      wrappedDek: data.wrappedDek.present ? data.wrappedDek.value : this.wrappedDek,
      format: data.format.present ? data.format.value : this.format,
      pinned: data.pinned.present ? data.pinned.value : this.pinned,
      schemaVersion: data.schemaVersion.present ? data.schemaVersion.value : this.schemaVersion,
      contentVersion: data.contentVersion.present ? data.contentVersion.value : this.contentVersion,
      contentSize: data.contentSize.present ? data.contentSize.value : this.contentSize,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      deletedAt: data.deletedAt.present ? data.deletedAt.value : this.deletedAt,
      changeSeq: data.changeSeq.present ? data.changeSeq.value : this.changeSeq,
      server: data.server.present ? data.server.value : this.server,
      seenGen: data.seenGen.present ? data.seenGen.value : this.seenGen,
    );
  }

  @override
  String toString() {
    return (StringBuffer('VaultNoteRow(')
          ..write('id: $id, ')
          ..write('folderId: $folderId, ')
          ..write('metaEnc: $metaEnc, ')
          ..write('wrappedDek: $wrappedDek, ')
          ..write('format: $format, ')
          ..write('pinned: $pinned, ')
          ..write('schemaVersion: $schemaVersion, ')
          ..write('contentVersion: $contentVersion, ')
          ..write('contentSize: $contentSize, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('deletedAt: $deletedAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('server: $server, ')
          ..write('seenGen: $seenGen')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    folderId,
    metaEnc,
    wrappedDek,
    format,
    pinned,
    schemaVersion,
    contentVersion,
    contentSize,
    createdAt,
    updatedAt,
    deletedAt,
    changeSeq,
    server,
    seenGen,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is VaultNoteRow &&
          other.id == this.id &&
          other.folderId == this.folderId &&
          other.metaEnc == this.metaEnc &&
          other.wrappedDek == this.wrappedDek &&
          other.format == this.format &&
          other.pinned == this.pinned &&
          other.schemaVersion == this.schemaVersion &&
          other.contentVersion == this.contentVersion &&
          other.contentSize == this.contentSize &&
          other.createdAt == this.createdAt &&
          other.updatedAt == this.updatedAt &&
          other.deletedAt == this.deletedAt &&
          other.changeSeq == this.changeSeq &&
          other.server == this.server &&
          other.seenGen == this.seenGen);
}

class VaultNotesCompanion extends UpdateCompanion<VaultNoteRow> {
  final Value<String> id;
  final Value<String?> folderId;
  final Value<String> metaEnc;
  final Value<String> wrappedDek;
  final Value<String> format;
  final Value<bool> pinned;
  final Value<int> schemaVersion;
  final Value<int> contentVersion;
  final Value<int> contentSize;
  final Value<int> createdAt;
  final Value<int> updatedAt;
  final Value<int?> deletedAt;
  final Value<int> changeSeq;
  final Value<String?> server;
  final Value<int> seenGen;
  final Value<int> rowid;
  const VaultNotesCompanion({
    this.id = const Value.absent(),
    this.folderId = const Value.absent(),
    this.metaEnc = const Value.absent(),
    this.wrappedDek = const Value.absent(),
    this.format = const Value.absent(),
    this.pinned = const Value.absent(),
    this.schemaVersion = const Value.absent(),
    this.contentVersion = const Value.absent(),
    this.contentSize = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.deletedAt = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.server = const Value.absent(),
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  VaultNotesCompanion.insert({
    required String id,
    this.folderId = const Value.absent(),
    required String metaEnc,
    required String wrappedDek,
    required String format,
    required bool pinned,
    required int schemaVersion,
    this.contentVersion = const Value.absent(),
    this.contentSize = const Value.absent(),
    required int createdAt,
    required int updatedAt,
    this.deletedAt = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.server = const Value.absent(),
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       metaEnc = Value(metaEnc),
       wrappedDek = Value(wrappedDek),
       format = Value(format),
       pinned = Value(pinned),
       schemaVersion = Value(schemaVersion),
       createdAt = Value(createdAt),
       updatedAt = Value(updatedAt);
  static Insertable<VaultNoteRow> custom({
    Expression<String>? id,
    Expression<String>? folderId,
    Expression<String>? metaEnc,
    Expression<String>? wrappedDek,
    Expression<String>? format,
    Expression<bool>? pinned,
    Expression<int>? schemaVersion,
    Expression<int>? contentVersion,
    Expression<int>? contentSize,
    Expression<int>? createdAt,
    Expression<int>? updatedAt,
    Expression<int>? deletedAt,
    Expression<int>? changeSeq,
    Expression<String>? server,
    Expression<int>? seenGen,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (folderId != null) 'folder_id': folderId,
      if (metaEnc != null) 'meta_enc': metaEnc,
      if (wrappedDek != null) 'wrapped_dek': wrappedDek,
      if (format != null) 'format': format,
      if (pinned != null) 'pinned': pinned,
      if (schemaVersion != null) 'schema_version': schemaVersion,
      if (contentVersion != null) 'content_version': contentVersion,
      if (contentSize != null) 'content_size': contentSize,
      if (createdAt != null) 'created_at': createdAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (deletedAt != null) 'deleted_at': deletedAt,
      if (changeSeq != null) 'change_seq': changeSeq,
      if (server != null) 'server': server,
      if (seenGen != null) 'seen_gen': seenGen,
      if (rowid != null) 'rowid': rowid,
    });
  }

  VaultNotesCompanion copyWith({
    Value<String>? id,
    Value<String?>? folderId,
    Value<String>? metaEnc,
    Value<String>? wrappedDek,
    Value<String>? format,
    Value<bool>? pinned,
    Value<int>? schemaVersion,
    Value<int>? contentVersion,
    Value<int>? contentSize,
    Value<int>? createdAt,
    Value<int>? updatedAt,
    Value<int?>? deletedAt,
    Value<int>? changeSeq,
    Value<String?>? server,
    Value<int>? seenGen,
    Value<int>? rowid,
  }) {
    return VaultNotesCompanion(
      id: id ?? this.id,
      folderId: folderId ?? this.folderId,
      metaEnc: metaEnc ?? this.metaEnc,
      wrappedDek: wrappedDek ?? this.wrappedDek,
      format: format ?? this.format,
      pinned: pinned ?? this.pinned,
      schemaVersion: schemaVersion ?? this.schemaVersion,
      contentVersion: contentVersion ?? this.contentVersion,
      contentSize: contentSize ?? this.contentSize,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      deletedAt: deletedAt ?? this.deletedAt,
      changeSeq: changeSeq ?? this.changeSeq,
      server: server ?? this.server,
      seenGen: seenGen ?? this.seenGen,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (folderId.present) {
      map['folder_id'] = Variable<String>(folderId.value);
    }
    if (metaEnc.present) {
      map['meta_enc'] = Variable<String>(metaEnc.value);
    }
    if (wrappedDek.present) {
      map['wrapped_dek'] = Variable<String>(wrappedDek.value);
    }
    if (format.present) {
      map['format'] = Variable<String>(format.value);
    }
    if (pinned.present) {
      map['pinned'] = Variable<bool>(pinned.value);
    }
    if (schemaVersion.present) {
      map['schema_version'] = Variable<int>(schemaVersion.value);
    }
    if (contentVersion.present) {
      map['content_version'] = Variable<int>(contentVersion.value);
    }
    if (contentSize.present) {
      map['content_size'] = Variable<int>(contentSize.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<int>(createdAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<int>(updatedAt.value);
    }
    if (deletedAt.present) {
      map['deleted_at'] = Variable<int>(deletedAt.value);
    }
    if (changeSeq.present) {
      map['change_seq'] = Variable<int>(changeSeq.value);
    }
    if (server.present) {
      map['server'] = Variable<String>(server.value);
    }
    if (seenGen.present) {
      map['seen_gen'] = Variable<int>(seenGen.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('VaultNotesCompanion(')
          ..write('id: $id, ')
          ..write('folderId: $folderId, ')
          ..write('metaEnc: $metaEnc, ')
          ..write('wrappedDek: $wrappedDek, ')
          ..write('format: $format, ')
          ..write('pinned: $pinned, ')
          ..write('schemaVersion: $schemaVersion, ')
          ..write('contentVersion: $contentVersion, ')
          ..write('contentSize: $contentSize, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('deletedAt: $deletedAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('server: $server, ')
          ..write('seenGen: $seenGen, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $VaultContentsTable extends VaultContents with TableInfo<$VaultContentsTable, VaultContentRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $VaultContentsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _noteIdMeta = const VerificationMeta('noteId');
  @override
  late final GeneratedColumn<String> noteId = GeneratedColumn<String>(
    'note_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _formatMeta = const VerificationMeta('format');
  @override
  late final GeneratedColumn<String> format = GeneratedColumn<String>(
    'format',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _contentEncMeta = const VerificationMeta('contentEnc');
  @override
  late final GeneratedColumn<String> contentEnc = GeneratedColumn<String>(
    'content_enc',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _revisionMeta = const VerificationMeta('revision');
  @override
  late final GeneratedColumn<int> revision = GeneratedColumn<int>(
    'revision',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _schemaVersionMeta = const VerificationMeta('schemaVersion');
  @override
  late final GeneratedColumn<int> schemaVersion = GeneratedColumn<int>(
    'schema_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _baseVersionMeta = const VerificationMeta('baseVersion');
  @override
  late final GeneratedColumn<int> baseVersion = GeneratedColumn<int>(
    'base_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _attachmentIdsMeta = const VerificationMeta('attachmentIds');
  @override
  late final GeneratedColumn<String> attachmentIds = GeneratedColumn<String>(
    'attachment_ids',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    noteId,
    format,
    contentEnc,
    revision,
    schemaVersion,
    baseVersion,
    attachmentIds,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'vault_contents';
  @override
  VerificationContext validateIntegrity(Insertable<VaultContentRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('note_id')) {
      context.handle(_noteIdMeta, noteId.isAcceptableOrUnknown(data['note_id']!, _noteIdMeta));
    } else if (isInserting) {
      context.missing(_noteIdMeta);
    }
    if (data.containsKey('format')) {
      context.handle(_formatMeta, format.isAcceptableOrUnknown(data['format']!, _formatMeta));
    } else if (isInserting) {
      context.missing(_formatMeta);
    }
    if (data.containsKey('content_enc')) {
      context.handle(_contentEncMeta, contentEnc.isAcceptableOrUnknown(data['content_enc']!, _contentEncMeta));
    } else if (isInserting) {
      context.missing(_contentEncMeta);
    }
    if (data.containsKey('revision')) {
      context.handle(_revisionMeta, revision.isAcceptableOrUnknown(data['revision']!, _revisionMeta));
    } else if (isInserting) {
      context.missing(_revisionMeta);
    }
    if (data.containsKey('schema_version')) {
      context.handle(
        _schemaVersionMeta,
        schemaVersion.isAcceptableOrUnknown(data['schema_version']!, _schemaVersionMeta),
      );
    } else if (isInserting) {
      context.missing(_schemaVersionMeta);
    }
    if (data.containsKey('base_version')) {
      context.handle(_baseVersionMeta, baseVersion.isAcceptableOrUnknown(data['base_version']!, _baseVersionMeta));
    } else if (isInserting) {
      context.missing(_baseVersionMeta);
    }
    if (data.containsKey('attachment_ids')) {
      context.handle(
        _attachmentIdsMeta,
        attachmentIds.isAcceptableOrUnknown(data['attachment_ids']!, _attachmentIdsMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {noteId};
  @override
  VaultContentRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return VaultContentRow(
      noteId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}note_id'])!,
      format: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}format'])!,
      contentEnc: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}content_enc'])!,
      revision: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}revision'])!,
      schemaVersion: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}schema_version'])!,
      baseVersion: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}base_version'])!,
      attachmentIds: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}attachment_ids']),
    );
  }

  @override
  $VaultContentsTable createAlias(String alias) {
    return $VaultContentsTable(attachedDatabase, alias);
  }
}

class VaultContentRow extends DataClass implements Insertable<VaultContentRow> {
  final String noteId;
  final String format;

  /// 正文的密文（种类 4）。附加认证数据里的修订号是 [revision]
  final String contentEnc;

  /// [contentEnc] 加密时用的修订号。从服务端下载的是它的版本号；本地保存的是「基准版本 + 1」，
  /// 推送时基准版本变了（新建刚被确认）就按新的基准重新加密（sync_engine.dart）
  final int revision;
  final int schemaVersion;
  final int baseVersion;
  final String? attachmentIds;
  const VaultContentRow({
    required this.noteId,
    required this.format,
    required this.contentEnc,
    required this.revision,
    required this.schemaVersion,
    required this.baseVersion,
    this.attachmentIds,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['note_id'] = Variable<String>(noteId);
    map['format'] = Variable<String>(format);
    map['content_enc'] = Variable<String>(contentEnc);
    map['revision'] = Variable<int>(revision);
    map['schema_version'] = Variable<int>(schemaVersion);
    map['base_version'] = Variable<int>(baseVersion);
    if (!nullToAbsent || attachmentIds != null) {
      map['attachment_ids'] = Variable<String>(attachmentIds);
    }
    return map;
  }

  VaultContentsCompanion toCompanion(bool nullToAbsent) {
    return VaultContentsCompanion(
      noteId: Value(noteId),
      format: Value(format),
      contentEnc: Value(contentEnc),
      revision: Value(revision),
      schemaVersion: Value(schemaVersion),
      baseVersion: Value(baseVersion),
      attachmentIds: attachmentIds == null && nullToAbsent ? const Value.absent() : Value(attachmentIds),
    );
  }

  factory VaultContentRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return VaultContentRow(
      noteId: serializer.fromJson<String>(json['noteId']),
      format: serializer.fromJson<String>(json['format']),
      contentEnc: serializer.fromJson<String>(json['contentEnc']),
      revision: serializer.fromJson<int>(json['revision']),
      schemaVersion: serializer.fromJson<int>(json['schemaVersion']),
      baseVersion: serializer.fromJson<int>(json['baseVersion']),
      attachmentIds: serializer.fromJson<String?>(json['attachmentIds']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'noteId': serializer.toJson<String>(noteId),
      'format': serializer.toJson<String>(format),
      'contentEnc': serializer.toJson<String>(contentEnc),
      'revision': serializer.toJson<int>(revision),
      'schemaVersion': serializer.toJson<int>(schemaVersion),
      'baseVersion': serializer.toJson<int>(baseVersion),
      'attachmentIds': serializer.toJson<String?>(attachmentIds),
    };
  }

  VaultContentRow copyWith({
    String? noteId,
    String? format,
    String? contentEnc,
    int? revision,
    int? schemaVersion,
    int? baseVersion,
    Value<String?> attachmentIds = const Value.absent(),
  }) => VaultContentRow(
    noteId: noteId ?? this.noteId,
    format: format ?? this.format,
    contentEnc: contentEnc ?? this.contentEnc,
    revision: revision ?? this.revision,
    schemaVersion: schemaVersion ?? this.schemaVersion,
    baseVersion: baseVersion ?? this.baseVersion,
    attachmentIds: attachmentIds.present ? attachmentIds.value : this.attachmentIds,
  );
  VaultContentRow copyWithCompanion(VaultContentsCompanion data) {
    return VaultContentRow(
      noteId: data.noteId.present ? data.noteId.value : this.noteId,
      format: data.format.present ? data.format.value : this.format,
      contentEnc: data.contentEnc.present ? data.contentEnc.value : this.contentEnc,
      revision: data.revision.present ? data.revision.value : this.revision,
      schemaVersion: data.schemaVersion.present ? data.schemaVersion.value : this.schemaVersion,
      baseVersion: data.baseVersion.present ? data.baseVersion.value : this.baseVersion,
      attachmentIds: data.attachmentIds.present ? data.attachmentIds.value : this.attachmentIds,
    );
  }

  @override
  String toString() {
    return (StringBuffer('VaultContentRow(')
          ..write('noteId: $noteId, ')
          ..write('format: $format, ')
          ..write('contentEnc: $contentEnc, ')
          ..write('revision: $revision, ')
          ..write('schemaVersion: $schemaVersion, ')
          ..write('baseVersion: $baseVersion, ')
          ..write('attachmentIds: $attachmentIds')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(noteId, format, contentEnc, revision, schemaVersion, baseVersion, attachmentIds);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is VaultContentRow &&
          other.noteId == this.noteId &&
          other.format == this.format &&
          other.contentEnc == this.contentEnc &&
          other.revision == this.revision &&
          other.schemaVersion == this.schemaVersion &&
          other.baseVersion == this.baseVersion &&
          other.attachmentIds == this.attachmentIds);
}

class VaultContentsCompanion extends UpdateCompanion<VaultContentRow> {
  final Value<String> noteId;
  final Value<String> format;
  final Value<String> contentEnc;
  final Value<int> revision;
  final Value<int> schemaVersion;
  final Value<int> baseVersion;
  final Value<String?> attachmentIds;
  final Value<int> rowid;
  const VaultContentsCompanion({
    this.noteId = const Value.absent(),
    this.format = const Value.absent(),
    this.contentEnc = const Value.absent(),
    this.revision = const Value.absent(),
    this.schemaVersion = const Value.absent(),
    this.baseVersion = const Value.absent(),
    this.attachmentIds = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  VaultContentsCompanion.insert({
    required String noteId,
    required String format,
    required String contentEnc,
    required int revision,
    required int schemaVersion,
    required int baseVersion,
    this.attachmentIds = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : noteId = Value(noteId),
       format = Value(format),
       contentEnc = Value(contentEnc),
       revision = Value(revision),
       schemaVersion = Value(schemaVersion),
       baseVersion = Value(baseVersion);
  static Insertable<VaultContentRow> custom({
    Expression<String>? noteId,
    Expression<String>? format,
    Expression<String>? contentEnc,
    Expression<int>? revision,
    Expression<int>? schemaVersion,
    Expression<int>? baseVersion,
    Expression<String>? attachmentIds,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (noteId != null) 'note_id': noteId,
      if (format != null) 'format': format,
      if (contentEnc != null) 'content_enc': contentEnc,
      if (revision != null) 'revision': revision,
      if (schemaVersion != null) 'schema_version': schemaVersion,
      if (baseVersion != null) 'base_version': baseVersion,
      if (attachmentIds != null) 'attachment_ids': attachmentIds,
      if (rowid != null) 'rowid': rowid,
    });
  }

  VaultContentsCompanion copyWith({
    Value<String>? noteId,
    Value<String>? format,
    Value<String>? contentEnc,
    Value<int>? revision,
    Value<int>? schemaVersion,
    Value<int>? baseVersion,
    Value<String?>? attachmentIds,
    Value<int>? rowid,
  }) {
    return VaultContentsCompanion(
      noteId: noteId ?? this.noteId,
      format: format ?? this.format,
      contentEnc: contentEnc ?? this.contentEnc,
      revision: revision ?? this.revision,
      schemaVersion: schemaVersion ?? this.schemaVersion,
      baseVersion: baseVersion ?? this.baseVersion,
      attachmentIds: attachmentIds ?? this.attachmentIds,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (noteId.present) {
      map['note_id'] = Variable<String>(noteId.value);
    }
    if (format.present) {
      map['format'] = Variable<String>(format.value);
    }
    if (contentEnc.present) {
      map['content_enc'] = Variable<String>(contentEnc.value);
    }
    if (revision.present) {
      map['revision'] = Variable<int>(revision.value);
    }
    if (schemaVersion.present) {
      map['schema_version'] = Variable<int>(schemaVersion.value);
    }
    if (baseVersion.present) {
      map['base_version'] = Variable<int>(baseVersion.value);
    }
    if (attachmentIds.present) {
      map['attachment_ids'] = Variable<String>(attachmentIds.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('VaultContentsCompanion(')
          ..write('noteId: $noteId, ')
          ..write('format: $format, ')
          ..write('contentEnc: $contentEnc, ')
          ..write('revision: $revision, ')
          ..write('schemaVersion: $schemaVersion, ')
          ..write('baseVersion: $baseVersion, ')
          ..write('attachmentIds: $attachmentIds, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $VaultAttachmentsTable extends VaultAttachments with TableInfo<$VaultAttachmentsTable, VaultAttachmentRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $VaultAttachmentsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _statusMeta = const VerificationMeta('status');
  @override
  late final GeneratedColumn<String> status = GeneratedColumn<String>(
    'status',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sizeMeta = const VerificationMeta('size');
  @override
  late final GeneratedColumn<int> size = GeneratedColumn<int>(
    'size',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _metaEncMeta = const VerificationMeta('metaEnc');
  @override
  late final GeneratedColumn<String> metaEnc = GeneratedColumn<String>(
    'meta_enc',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _wrappedDekMeta = const VerificationMeta('wrappedDek');
  @override
  late final GeneratedColumn<String> wrappedDek = GeneratedColumn<String>(
    'wrapped_dek',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _noncePrefixMeta = const VerificationMeta('noncePrefix');
  @override
  late final GeneratedColumn<String> noncePrefix = GeneratedColumn<String>(
    'nonce_prefix',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sha256Meta = const VerificationMeta('sha256');
  @override
  late final GeneratedColumn<String> sha256 = GeneratedColumn<String>(
    'sha256',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _hasThumbMeta = const VerificationMeta('hasThumb');
  @override
  late final GeneratedColumn<bool> hasThumb = GeneratedColumn<bool>(
    'has_thumb',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("has_thumb" IN (0, 1))'),
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta('createdAt');
  @override
  late final GeneratedColumn<int> createdAt = GeneratedColumn<int>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _changeSeqMeta = const VerificationMeta('changeSeq');
  @override
  late final GeneratedColumn<int> changeSeq = GeneratedColumn<int>(
    'change_seq',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _seenGenMeta = const VerificationMeta('seenGen');
  @override
  late final GeneratedColumn<int> seenGen = GeneratedColumn<int>(
    'seen_gen',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    status,
    size,
    metaEnc,
    wrappedDek,
    noncePrefix,
    sha256,
    hasThumb,
    createdAt,
    changeSeq,
    seenGen,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'vault_attachments';
  @override
  VerificationContext validateIntegrity(Insertable<VaultAttachmentRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('status')) {
      context.handle(_statusMeta, status.isAcceptableOrUnknown(data['status']!, _statusMeta));
    } else if (isInserting) {
      context.missing(_statusMeta);
    }
    if (data.containsKey('size')) {
      context.handle(_sizeMeta, size.isAcceptableOrUnknown(data['size']!, _sizeMeta));
    } else if (isInserting) {
      context.missing(_sizeMeta);
    }
    if (data.containsKey('meta_enc')) {
      context.handle(_metaEncMeta, metaEnc.isAcceptableOrUnknown(data['meta_enc']!, _metaEncMeta));
    } else if (isInserting) {
      context.missing(_metaEncMeta);
    }
    if (data.containsKey('wrapped_dek')) {
      context.handle(_wrappedDekMeta, wrappedDek.isAcceptableOrUnknown(data['wrapped_dek']!, _wrappedDekMeta));
    } else if (isInserting) {
      context.missing(_wrappedDekMeta);
    }
    if (data.containsKey('nonce_prefix')) {
      context.handle(_noncePrefixMeta, noncePrefix.isAcceptableOrUnknown(data['nonce_prefix']!, _noncePrefixMeta));
    } else if (isInserting) {
      context.missing(_noncePrefixMeta);
    }
    if (data.containsKey('sha256')) {
      context.handle(_sha256Meta, sha256.isAcceptableOrUnknown(data['sha256']!, _sha256Meta));
    }
    if (data.containsKey('has_thumb')) {
      context.handle(_hasThumbMeta, hasThumb.isAcceptableOrUnknown(data['has_thumb']!, _hasThumbMeta));
    } else if (isInserting) {
      context.missing(_hasThumbMeta);
    }
    if (data.containsKey('created_at')) {
      context.handle(_createdAtMeta, createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta));
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('change_seq')) {
      context.handle(_changeSeqMeta, changeSeq.isAcceptableOrUnknown(data['change_seq']!, _changeSeqMeta));
    } else if (isInserting) {
      context.missing(_changeSeqMeta);
    }
    if (data.containsKey('seen_gen')) {
      context.handle(_seenGenMeta, seenGen.isAcceptableOrUnknown(data['seen_gen']!, _seenGenMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  VaultAttachmentRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return VaultAttachmentRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}id'])!,
      status: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}status'])!,
      size: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}size'])!,
      metaEnc: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}meta_enc'])!,
      wrappedDek: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}wrapped_dek'])!,
      noncePrefix: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}nonce_prefix'])!,
      sha256: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}sha256']),
      hasThumb: attachedDatabase.typeMapping.read(DriftSqlType.bool, data['${effectivePrefix}has_thumb'])!,
      createdAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}created_at'])!,
      changeSeq: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}change_seq'])!,
      seenGen: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}seen_gen'])!,
    );
  }

  @override
  $VaultAttachmentsTable createAlias(String alias) {
    return $VaultAttachmentsTable(attachedDatabase, alias);
  }
}

class VaultAttachmentRow extends DataClass implements Insertable<VaultAttachmentRow> {
  final String id;
  final String status;
  final int size;

  /// 附件元数据的密文（种类 6）
  final String metaEnc;
  final String wrappedDek;

  /// 分块加密的 nonce 前缀（19 字节，Base64URL）
  final String noncePrefix;
  final String? sha256;
  final bool hasThumb;
  final int createdAt;
  final int changeSeq;
  final int seenGen;
  const VaultAttachmentRow({
    required this.id,
    required this.status,
    required this.size,
    required this.metaEnc,
    required this.wrappedDek,
    required this.noncePrefix,
    this.sha256,
    required this.hasThumb,
    required this.createdAt,
    required this.changeSeq,
    required this.seenGen,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['status'] = Variable<String>(status);
    map['size'] = Variable<int>(size);
    map['meta_enc'] = Variable<String>(metaEnc);
    map['wrapped_dek'] = Variable<String>(wrappedDek);
    map['nonce_prefix'] = Variable<String>(noncePrefix);
    if (!nullToAbsent || sha256 != null) {
      map['sha256'] = Variable<String>(sha256);
    }
    map['has_thumb'] = Variable<bool>(hasThumb);
    map['created_at'] = Variable<int>(createdAt);
    map['change_seq'] = Variable<int>(changeSeq);
    map['seen_gen'] = Variable<int>(seenGen);
    return map;
  }

  VaultAttachmentsCompanion toCompanion(bool nullToAbsent) {
    return VaultAttachmentsCompanion(
      id: Value(id),
      status: Value(status),
      size: Value(size),
      metaEnc: Value(metaEnc),
      wrappedDek: Value(wrappedDek),
      noncePrefix: Value(noncePrefix),
      sha256: sha256 == null && nullToAbsent ? const Value.absent() : Value(sha256),
      hasThumb: Value(hasThumb),
      createdAt: Value(createdAt),
      changeSeq: Value(changeSeq),
      seenGen: Value(seenGen),
    );
  }

  factory VaultAttachmentRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return VaultAttachmentRow(
      id: serializer.fromJson<String>(json['id']),
      status: serializer.fromJson<String>(json['status']),
      size: serializer.fromJson<int>(json['size']),
      metaEnc: serializer.fromJson<String>(json['metaEnc']),
      wrappedDek: serializer.fromJson<String>(json['wrappedDek']),
      noncePrefix: serializer.fromJson<String>(json['noncePrefix']),
      sha256: serializer.fromJson<String?>(json['sha256']),
      hasThumb: serializer.fromJson<bool>(json['hasThumb']),
      createdAt: serializer.fromJson<int>(json['createdAt']),
      changeSeq: serializer.fromJson<int>(json['changeSeq']),
      seenGen: serializer.fromJson<int>(json['seenGen']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'status': serializer.toJson<String>(status),
      'size': serializer.toJson<int>(size),
      'metaEnc': serializer.toJson<String>(metaEnc),
      'wrappedDek': serializer.toJson<String>(wrappedDek),
      'noncePrefix': serializer.toJson<String>(noncePrefix),
      'sha256': serializer.toJson<String?>(sha256),
      'hasThumb': serializer.toJson<bool>(hasThumb),
      'createdAt': serializer.toJson<int>(createdAt),
      'changeSeq': serializer.toJson<int>(changeSeq),
      'seenGen': serializer.toJson<int>(seenGen),
    };
  }

  VaultAttachmentRow copyWith({
    String? id,
    String? status,
    int? size,
    String? metaEnc,
    String? wrappedDek,
    String? noncePrefix,
    Value<String?> sha256 = const Value.absent(),
    bool? hasThumb,
    int? createdAt,
    int? changeSeq,
    int? seenGen,
  }) => VaultAttachmentRow(
    id: id ?? this.id,
    status: status ?? this.status,
    size: size ?? this.size,
    metaEnc: metaEnc ?? this.metaEnc,
    wrappedDek: wrappedDek ?? this.wrappedDek,
    noncePrefix: noncePrefix ?? this.noncePrefix,
    sha256: sha256.present ? sha256.value : this.sha256,
    hasThumb: hasThumb ?? this.hasThumb,
    createdAt: createdAt ?? this.createdAt,
    changeSeq: changeSeq ?? this.changeSeq,
    seenGen: seenGen ?? this.seenGen,
  );
  VaultAttachmentRow copyWithCompanion(VaultAttachmentsCompanion data) {
    return VaultAttachmentRow(
      id: data.id.present ? data.id.value : this.id,
      status: data.status.present ? data.status.value : this.status,
      size: data.size.present ? data.size.value : this.size,
      metaEnc: data.metaEnc.present ? data.metaEnc.value : this.metaEnc,
      wrappedDek: data.wrappedDek.present ? data.wrappedDek.value : this.wrappedDek,
      noncePrefix: data.noncePrefix.present ? data.noncePrefix.value : this.noncePrefix,
      sha256: data.sha256.present ? data.sha256.value : this.sha256,
      hasThumb: data.hasThumb.present ? data.hasThumb.value : this.hasThumb,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      changeSeq: data.changeSeq.present ? data.changeSeq.value : this.changeSeq,
      seenGen: data.seenGen.present ? data.seenGen.value : this.seenGen,
    );
  }

  @override
  String toString() {
    return (StringBuffer('VaultAttachmentRow(')
          ..write('id: $id, ')
          ..write('status: $status, ')
          ..write('size: $size, ')
          ..write('metaEnc: $metaEnc, ')
          ..write('wrappedDek: $wrappedDek, ')
          ..write('noncePrefix: $noncePrefix, ')
          ..write('sha256: $sha256, ')
          ..write('hasThumb: $hasThumb, ')
          ..write('createdAt: $createdAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('seenGen: $seenGen')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(id, status, size, metaEnc, wrappedDek, noncePrefix, sha256, hasThumb, createdAt, changeSeq, seenGen);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is VaultAttachmentRow &&
          other.id == this.id &&
          other.status == this.status &&
          other.size == this.size &&
          other.metaEnc == this.metaEnc &&
          other.wrappedDek == this.wrappedDek &&
          other.noncePrefix == this.noncePrefix &&
          other.sha256 == this.sha256 &&
          other.hasThumb == this.hasThumb &&
          other.createdAt == this.createdAt &&
          other.changeSeq == this.changeSeq &&
          other.seenGen == this.seenGen);
}

class VaultAttachmentsCompanion extends UpdateCompanion<VaultAttachmentRow> {
  final Value<String> id;
  final Value<String> status;
  final Value<int> size;
  final Value<String> metaEnc;
  final Value<String> wrappedDek;
  final Value<String> noncePrefix;
  final Value<String?> sha256;
  final Value<bool> hasThumb;
  final Value<int> createdAt;
  final Value<int> changeSeq;
  final Value<int> seenGen;
  final Value<int> rowid;
  const VaultAttachmentsCompanion({
    this.id = const Value.absent(),
    this.status = const Value.absent(),
    this.size = const Value.absent(),
    this.metaEnc = const Value.absent(),
    this.wrappedDek = const Value.absent(),
    this.noncePrefix = const Value.absent(),
    this.sha256 = const Value.absent(),
    this.hasThumb = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  VaultAttachmentsCompanion.insert({
    required String id,
    required String status,
    required int size,
    required String metaEnc,
    required String wrappedDek,
    required String noncePrefix,
    this.sha256 = const Value.absent(),
    required bool hasThumb,
    required int createdAt,
    required int changeSeq,
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       status = Value(status),
       size = Value(size),
       metaEnc = Value(metaEnc),
       wrappedDek = Value(wrappedDek),
       noncePrefix = Value(noncePrefix),
       hasThumb = Value(hasThumb),
       createdAt = Value(createdAt),
       changeSeq = Value(changeSeq);
  static Insertable<VaultAttachmentRow> custom({
    Expression<String>? id,
    Expression<String>? status,
    Expression<int>? size,
    Expression<String>? metaEnc,
    Expression<String>? wrappedDek,
    Expression<String>? noncePrefix,
    Expression<String>? sha256,
    Expression<bool>? hasThumb,
    Expression<int>? createdAt,
    Expression<int>? changeSeq,
    Expression<int>? seenGen,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (status != null) 'status': status,
      if (size != null) 'size': size,
      if (metaEnc != null) 'meta_enc': metaEnc,
      if (wrappedDek != null) 'wrapped_dek': wrappedDek,
      if (noncePrefix != null) 'nonce_prefix': noncePrefix,
      if (sha256 != null) 'sha256': sha256,
      if (hasThumb != null) 'has_thumb': hasThumb,
      if (createdAt != null) 'created_at': createdAt,
      if (changeSeq != null) 'change_seq': changeSeq,
      if (seenGen != null) 'seen_gen': seenGen,
      if (rowid != null) 'rowid': rowid,
    });
  }

  VaultAttachmentsCompanion copyWith({
    Value<String>? id,
    Value<String>? status,
    Value<int>? size,
    Value<String>? metaEnc,
    Value<String>? wrappedDek,
    Value<String>? noncePrefix,
    Value<String?>? sha256,
    Value<bool>? hasThumb,
    Value<int>? createdAt,
    Value<int>? changeSeq,
    Value<int>? seenGen,
    Value<int>? rowid,
  }) {
    return VaultAttachmentsCompanion(
      id: id ?? this.id,
      status: status ?? this.status,
      size: size ?? this.size,
      metaEnc: metaEnc ?? this.metaEnc,
      wrappedDek: wrappedDek ?? this.wrappedDek,
      noncePrefix: noncePrefix ?? this.noncePrefix,
      sha256: sha256 ?? this.sha256,
      hasThumb: hasThumb ?? this.hasThumb,
      createdAt: createdAt ?? this.createdAt,
      changeSeq: changeSeq ?? this.changeSeq,
      seenGen: seenGen ?? this.seenGen,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(status.value);
    }
    if (size.present) {
      map['size'] = Variable<int>(size.value);
    }
    if (metaEnc.present) {
      map['meta_enc'] = Variable<String>(metaEnc.value);
    }
    if (wrappedDek.present) {
      map['wrapped_dek'] = Variable<String>(wrappedDek.value);
    }
    if (noncePrefix.present) {
      map['nonce_prefix'] = Variable<String>(noncePrefix.value);
    }
    if (sha256.present) {
      map['sha256'] = Variable<String>(sha256.value);
    }
    if (hasThumb.present) {
      map['has_thumb'] = Variable<bool>(hasThumb.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<int>(createdAt.value);
    }
    if (changeSeq.present) {
      map['change_seq'] = Variable<int>(changeSeq.value);
    }
    if (seenGen.present) {
      map['seen_gen'] = Variable<int>(seenGen.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('VaultAttachmentsCompanion(')
          ..write('id: $id, ')
          ..write('status: $status, ')
          ..write('size: $size, ')
          ..write('metaEnc: $metaEnc, ')
          ..write('wrappedDek: $wrappedDek, ')
          ..write('noncePrefix: $noncePrefix, ')
          ..write('sha256: $sha256, ')
          ..write('hasThumb: $hasThumb, ')
          ..write('createdAt: $createdAt, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('seenGen: $seenGen, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OtpItemsTable extends OtpItems with TableInfo<$OtpItemsTable, OtpItemRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OtpItemsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _versionMeta = const VerificationMeta('version');
  @override
  late final GeneratedColumn<int> version = GeneratedColumn<int>(
    'version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _envelopeMeta = const VerificationMeta('envelope');
  @override
  late final GeneratedColumn<Uint8List> envelope = GeneratedColumn<Uint8List>(
    'envelope',
    aliasedName,
    false,
    type: DriftSqlType.blob,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _baseMeta = const VerificationMeta('base');
  @override
  late final GeneratedColumn<int> base = GeneratedColumn<int>(
    'base',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _dirtyMeta = const VerificationMeta('dirty');
  @override
  late final GeneratedColumn<bool> dirty = GeneratedColumn<bool>(
    'dirty',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("dirty" IN (0, 1))'),
    defaultValue: const Constant(false),
  );
  static const VerificationMeta _pushIdMeta = const VerificationMeta('pushId');
  @override
  late final GeneratedColumn<String> pushId = GeneratedColumn<String>(
    'push_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _retryAtMeta = const VerificationMeta('retryAt');
  @override
  late final GeneratedColumn<int> retryAt = GeneratedColumn<int>(
    'retry_at',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _serverDeletedMeta = const VerificationMeta('serverDeleted');
  @override
  late final GeneratedColumn<bool> serverDeleted = GeneratedColumn<bool>(
    'server_deleted',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("server_deleted" IN (0, 1))'),
    defaultValue: const Constant(false),
  );
  static const VerificationMeta _purgeMeta = const VerificationMeta('purge');
  @override
  late final GeneratedColumn<bool> purge = GeneratedColumn<bool>(
    'purge',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways('CHECK ("purge" IN (0, 1))'),
    defaultValue: const Constant(false),
  );
  static const VerificationMeta _changeSeqMeta = const VerificationMeta('changeSeq');
  @override
  late final GeneratedColumn<int> changeSeq = GeneratedColumn<int>(
    'change_seq',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _seenGenMeta = const VerificationMeta('seenGen');
  @override
  late final GeneratedColumn<int> seenGen = GeneratedColumn<int>(
    'seen_gen',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    version,
    envelope,
    base,
    dirty,
    pushId,
    retryAt,
    serverDeleted,
    purge,
    changeSeq,
    seenGen,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'otp_items';
  @override
  VerificationContext validateIntegrity(Insertable<OtpItemRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('version')) {
      context.handle(_versionMeta, version.isAcceptableOrUnknown(data['version']!, _versionMeta));
    } else if (isInserting) {
      context.missing(_versionMeta);
    }
    if (data.containsKey('envelope')) {
      context.handle(_envelopeMeta, envelope.isAcceptableOrUnknown(data['envelope']!, _envelopeMeta));
    } else if (isInserting) {
      context.missing(_envelopeMeta);
    }
    if (data.containsKey('base')) {
      context.handle(_baseMeta, base.isAcceptableOrUnknown(data['base']!, _baseMeta));
    }
    if (data.containsKey('dirty')) {
      context.handle(_dirtyMeta, dirty.isAcceptableOrUnknown(data['dirty']!, _dirtyMeta));
    }
    if (data.containsKey('push_id')) {
      context.handle(_pushIdMeta, pushId.isAcceptableOrUnknown(data['push_id']!, _pushIdMeta));
    }
    if (data.containsKey('retry_at')) {
      context.handle(_retryAtMeta, retryAt.isAcceptableOrUnknown(data['retry_at']!, _retryAtMeta));
    }
    if (data.containsKey('server_deleted')) {
      context.handle(
        _serverDeletedMeta,
        serverDeleted.isAcceptableOrUnknown(data['server_deleted']!, _serverDeletedMeta),
      );
    }
    if (data.containsKey('purge')) {
      context.handle(_purgeMeta, purge.isAcceptableOrUnknown(data['purge']!, _purgeMeta));
    }
    if (data.containsKey('change_seq')) {
      context.handle(_changeSeqMeta, changeSeq.isAcceptableOrUnknown(data['change_seq']!, _changeSeqMeta));
    }
    if (data.containsKey('seen_gen')) {
      context.handle(_seenGenMeta, seenGen.isAcceptableOrUnknown(data['seen_gen']!, _seenGenMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  OtpItemRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return OtpItemRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}id'])!,
      version: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}version'])!,
      envelope: attachedDatabase.typeMapping.read(DriftSqlType.blob, data['${effectivePrefix}envelope'])!,
      base: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}base'])!,
      dirty: attachedDatabase.typeMapping.read(DriftSqlType.bool, data['${effectivePrefix}dirty'])!,
      pushId: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}push_id']),
      retryAt: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}retry_at']),
      serverDeleted: attachedDatabase.typeMapping.read(DriftSqlType.bool, data['${effectivePrefix}server_deleted'])!,
      purge: attachedDatabase.typeMapping.read(DriftSqlType.bool, data['${effectivePrefix}purge'])!,
      changeSeq: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}change_seq'])!,
      seenGen: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}seen_gen'])!,
    );
  }

  @override
  $OtpItemsTable createAlias(String alias) {
    return $OtpItemsTable(attachedDatabase, alias);
  }
}

class OtpItemRow extends DataClass implements Insertable<OtpItemRow> {
  final String id;

  /// [envelope] 加密时绑定的版本号。本地连改几次还没推上去时会比 [base] 大不止 1，推送前由 OTPWard 拉回 base + 1
  final int version;
  final Uint8List envelope;

  /// 这一份所基于的服务端版本；0 表示服务端还没有（本地新建、还没推上去）
  final int base;

  /// 有没推上去的改动
  final bool dirty;

  /// 推送时定下的变更 id，和当时的 [envelope] 对应：响应丢了重发时原样再发。内容再变（本地改、合并）就清空
  final String? pushId;

  /// 被拒绝（条目数到了上限、数据库满了）时，到这个时间之前不推
  final int? retryAt;

  /// 服务端彻底删除了这一条，而本机这份不算删除或者还有没推上去的改动：留着，不推，提示主人（docs/06-crypto-spec.md 第 9.6 节）
  final bool serverDeleted;

  /// 要彻底删除（最近删除满 30 天，由 App 发起）
  final bool purge;
  final int changeSeq;

  /// 全量重同步时拉到它就记下这一轮的编号
  final int seenGen;
  const OtpItemRow({
    required this.id,
    required this.version,
    required this.envelope,
    required this.base,
    required this.dirty,
    this.pushId,
    this.retryAt,
    required this.serverDeleted,
    required this.purge,
    required this.changeSeq,
    required this.seenGen,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['version'] = Variable<int>(version);
    map['envelope'] = Variable<Uint8List>(envelope);
    map['base'] = Variable<int>(base);
    map['dirty'] = Variable<bool>(dirty);
    if (!nullToAbsent || pushId != null) {
      map['push_id'] = Variable<String>(pushId);
    }
    if (!nullToAbsent || retryAt != null) {
      map['retry_at'] = Variable<int>(retryAt);
    }
    map['server_deleted'] = Variable<bool>(serverDeleted);
    map['purge'] = Variable<bool>(purge);
    map['change_seq'] = Variable<int>(changeSeq);
    map['seen_gen'] = Variable<int>(seenGen);
    return map;
  }

  OtpItemsCompanion toCompanion(bool nullToAbsent) {
    return OtpItemsCompanion(
      id: Value(id),
      version: Value(version),
      envelope: Value(envelope),
      base: Value(base),
      dirty: Value(dirty),
      pushId: pushId == null && nullToAbsent ? const Value.absent() : Value(pushId),
      retryAt: retryAt == null && nullToAbsent ? const Value.absent() : Value(retryAt),
      serverDeleted: Value(serverDeleted),
      purge: Value(purge),
      changeSeq: Value(changeSeq),
      seenGen: Value(seenGen),
    );
  }

  factory OtpItemRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return OtpItemRow(
      id: serializer.fromJson<String>(json['id']),
      version: serializer.fromJson<int>(json['version']),
      envelope: serializer.fromJson<Uint8List>(json['envelope']),
      base: serializer.fromJson<int>(json['base']),
      dirty: serializer.fromJson<bool>(json['dirty']),
      pushId: serializer.fromJson<String?>(json['pushId']),
      retryAt: serializer.fromJson<int?>(json['retryAt']),
      serverDeleted: serializer.fromJson<bool>(json['serverDeleted']),
      purge: serializer.fromJson<bool>(json['purge']),
      changeSeq: serializer.fromJson<int>(json['changeSeq']),
      seenGen: serializer.fromJson<int>(json['seenGen']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'version': serializer.toJson<int>(version),
      'envelope': serializer.toJson<Uint8List>(envelope),
      'base': serializer.toJson<int>(base),
      'dirty': serializer.toJson<bool>(dirty),
      'pushId': serializer.toJson<String?>(pushId),
      'retryAt': serializer.toJson<int?>(retryAt),
      'serverDeleted': serializer.toJson<bool>(serverDeleted),
      'purge': serializer.toJson<bool>(purge),
      'changeSeq': serializer.toJson<int>(changeSeq),
      'seenGen': serializer.toJson<int>(seenGen),
    };
  }

  OtpItemRow copyWith({
    String? id,
    int? version,
    Uint8List? envelope,
    int? base,
    bool? dirty,
    Value<String?> pushId = const Value.absent(),
    Value<int?> retryAt = const Value.absent(),
    bool? serverDeleted,
    bool? purge,
    int? changeSeq,
    int? seenGen,
  }) => OtpItemRow(
    id: id ?? this.id,
    version: version ?? this.version,
    envelope: envelope ?? this.envelope,
    base: base ?? this.base,
    dirty: dirty ?? this.dirty,
    pushId: pushId.present ? pushId.value : this.pushId,
    retryAt: retryAt.present ? retryAt.value : this.retryAt,
    serverDeleted: serverDeleted ?? this.serverDeleted,
    purge: purge ?? this.purge,
    changeSeq: changeSeq ?? this.changeSeq,
    seenGen: seenGen ?? this.seenGen,
  );
  OtpItemRow copyWithCompanion(OtpItemsCompanion data) {
    return OtpItemRow(
      id: data.id.present ? data.id.value : this.id,
      version: data.version.present ? data.version.value : this.version,
      envelope: data.envelope.present ? data.envelope.value : this.envelope,
      base: data.base.present ? data.base.value : this.base,
      dirty: data.dirty.present ? data.dirty.value : this.dirty,
      pushId: data.pushId.present ? data.pushId.value : this.pushId,
      retryAt: data.retryAt.present ? data.retryAt.value : this.retryAt,
      serverDeleted: data.serverDeleted.present ? data.serverDeleted.value : this.serverDeleted,
      purge: data.purge.present ? data.purge.value : this.purge,
      changeSeq: data.changeSeq.present ? data.changeSeq.value : this.changeSeq,
      seenGen: data.seenGen.present ? data.seenGen.value : this.seenGen,
    );
  }

  @override
  String toString() {
    return (StringBuffer('OtpItemRow(')
          ..write('id: $id, ')
          ..write('version: $version, ')
          ..write('envelope: $envelope, ')
          ..write('base: $base, ')
          ..write('dirty: $dirty, ')
          ..write('pushId: $pushId, ')
          ..write('retryAt: $retryAt, ')
          ..write('serverDeleted: $serverDeleted, ')
          ..write('purge: $purge, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('seenGen: $seenGen')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    version,
    $driftBlobEquality.hash(envelope),
    base,
    dirty,
    pushId,
    retryAt,
    serverDeleted,
    purge,
    changeSeq,
    seenGen,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is OtpItemRow &&
          other.id == this.id &&
          other.version == this.version &&
          $driftBlobEquality.equals(other.envelope, this.envelope) &&
          other.base == this.base &&
          other.dirty == this.dirty &&
          other.pushId == this.pushId &&
          other.retryAt == this.retryAt &&
          other.serverDeleted == this.serverDeleted &&
          other.purge == this.purge &&
          other.changeSeq == this.changeSeq &&
          other.seenGen == this.seenGen);
}

class OtpItemsCompanion extends UpdateCompanion<OtpItemRow> {
  final Value<String> id;
  final Value<int> version;
  final Value<Uint8List> envelope;
  final Value<int> base;
  final Value<bool> dirty;
  final Value<String?> pushId;
  final Value<int?> retryAt;
  final Value<bool> serverDeleted;
  final Value<bool> purge;
  final Value<int> changeSeq;
  final Value<int> seenGen;
  final Value<int> rowid;
  const OtpItemsCompanion({
    this.id = const Value.absent(),
    this.version = const Value.absent(),
    this.envelope = const Value.absent(),
    this.base = const Value.absent(),
    this.dirty = const Value.absent(),
    this.pushId = const Value.absent(),
    this.retryAt = const Value.absent(),
    this.serverDeleted = const Value.absent(),
    this.purge = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  OtpItemsCompanion.insert({
    required String id,
    required int version,
    required Uint8List envelope,
    this.base = const Value.absent(),
    this.dirty = const Value.absent(),
    this.pushId = const Value.absent(),
    this.retryAt = const Value.absent(),
    this.serverDeleted = const Value.absent(),
    this.purge = const Value.absent(),
    this.changeSeq = const Value.absent(),
    this.seenGen = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       version = Value(version),
       envelope = Value(envelope);
  static Insertable<OtpItemRow> custom({
    Expression<String>? id,
    Expression<int>? version,
    Expression<Uint8List>? envelope,
    Expression<int>? base,
    Expression<bool>? dirty,
    Expression<String>? pushId,
    Expression<int>? retryAt,
    Expression<bool>? serverDeleted,
    Expression<bool>? purge,
    Expression<int>? changeSeq,
    Expression<int>? seenGen,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (version != null) 'version': version,
      if (envelope != null) 'envelope': envelope,
      if (base != null) 'base': base,
      if (dirty != null) 'dirty': dirty,
      if (pushId != null) 'push_id': pushId,
      if (retryAt != null) 'retry_at': retryAt,
      if (serverDeleted != null) 'server_deleted': serverDeleted,
      if (purge != null) 'purge': purge,
      if (changeSeq != null) 'change_seq': changeSeq,
      if (seenGen != null) 'seen_gen': seenGen,
      if (rowid != null) 'rowid': rowid,
    });
  }

  OtpItemsCompanion copyWith({
    Value<String>? id,
    Value<int>? version,
    Value<Uint8List>? envelope,
    Value<int>? base,
    Value<bool>? dirty,
    Value<String?>? pushId,
    Value<int?>? retryAt,
    Value<bool>? serverDeleted,
    Value<bool>? purge,
    Value<int>? changeSeq,
    Value<int>? seenGen,
    Value<int>? rowid,
  }) {
    return OtpItemsCompanion(
      id: id ?? this.id,
      version: version ?? this.version,
      envelope: envelope ?? this.envelope,
      base: base ?? this.base,
      dirty: dirty ?? this.dirty,
      pushId: pushId ?? this.pushId,
      retryAt: retryAt ?? this.retryAt,
      serverDeleted: serverDeleted ?? this.serverDeleted,
      purge: purge ?? this.purge,
      changeSeq: changeSeq ?? this.changeSeq,
      seenGen: seenGen ?? this.seenGen,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (version.present) {
      map['version'] = Variable<int>(version.value);
    }
    if (envelope.present) {
      map['envelope'] = Variable<Uint8List>(envelope.value);
    }
    if (base.present) {
      map['base'] = Variable<int>(base.value);
    }
    if (dirty.present) {
      map['dirty'] = Variable<bool>(dirty.value);
    }
    if (pushId.present) {
      map['push_id'] = Variable<String>(pushId.value);
    }
    if (retryAt.present) {
      map['retry_at'] = Variable<int>(retryAt.value);
    }
    if (serverDeleted.present) {
      map['server_deleted'] = Variable<bool>(serverDeleted.value);
    }
    if (purge.present) {
      map['purge'] = Variable<bool>(purge.value);
    }
    if (changeSeq.present) {
      map['change_seq'] = Variable<int>(changeSeq.value);
    }
    if (seenGen.present) {
      map['seen_gen'] = Variable<int>(seenGen.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OtpItemsCompanion(')
          ..write('id: $id, ')
          ..write('version: $version, ')
          ..write('envelope: $envelope, ')
          ..write('base: $base, ')
          ..write('dirty: $dirty, ')
          ..write('pushId: $pushId, ')
          ..write('retryAt: $retryAt, ')
          ..write('serverDeleted: $serverDeleted, ')
          ..write('purge: $purge, ')
          ..write('changeSeq: $changeSeq, ')
          ..write('seenGen: $seenGen, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OtpSeenTable extends OtpSeen with TableInfo<$OtpSeenTable, OtpSeenRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OtpSeenTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _maxVersionMeta = const VerificationMeta('maxVersion');
  @override
  late final GeneratedColumn<int> maxVersion = GeneratedColumn<int>(
    'max_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _digestMeta = const VerificationMeta('digest');
  @override
  late final GeneratedColumn<Uint8List> digest = GeneratedColumn<Uint8List>(
    'digest',
    aliasedName,
    true,
    type: DriftSqlType.blob,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [id, maxVersion, digest];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'otp_seen';
  @override
  VerificationContext validateIntegrity(Insertable<OtpSeenRow> instance, {bool isInserting = false}) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('max_version')) {
      context.handle(_maxVersionMeta, maxVersion.isAcceptableOrUnknown(data['max_version']!, _maxVersionMeta));
    } else if (isInserting) {
      context.missing(_maxVersionMeta);
    }
    if (data.containsKey('digest')) {
      context.handle(_digestMeta, digest.isAcceptableOrUnknown(data['digest']!, _digestMeta));
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  OtpSeenRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return OtpSeenRow(
      id: attachedDatabase.typeMapping.read(DriftSqlType.string, data['${effectivePrefix}id'])!,
      maxVersion: attachedDatabase.typeMapping.read(DriftSqlType.int, data['${effectivePrefix}max_version'])!,
      digest: attachedDatabase.typeMapping.read(DriftSqlType.blob, data['${effectivePrefix}digest']),
    );
  }

  @override
  $OtpSeenTable createAlias(String alias) {
    return $OtpSeenTable(attachedDatabase, alias);
  }
}

class OtpSeenRow extends DataClass implements Insertable<OtpSeenRow> {
  final String id;
  final int maxVersion;
  final Uint8List? digest;
  const OtpSeenRow({required this.id, required this.maxVersion, this.digest});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['max_version'] = Variable<int>(maxVersion);
    if (!nullToAbsent || digest != null) {
      map['digest'] = Variable<Uint8List>(digest);
    }
    return map;
  }

  OtpSeenCompanion toCompanion(bool nullToAbsent) {
    return OtpSeenCompanion(
      id: Value(id),
      maxVersion: Value(maxVersion),
      digest: digest == null && nullToAbsent ? const Value.absent() : Value(digest),
    );
  }

  factory OtpSeenRow.fromJson(Map<String, dynamic> json, {ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return OtpSeenRow(
      id: serializer.fromJson<String>(json['id']),
      maxVersion: serializer.fromJson<int>(json['maxVersion']),
      digest: serializer.fromJson<Uint8List?>(json['digest']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'maxVersion': serializer.toJson<int>(maxVersion),
      'digest': serializer.toJson<Uint8List?>(digest),
    };
  }

  OtpSeenRow copyWith({String? id, int? maxVersion, Value<Uint8List?> digest = const Value.absent()}) => OtpSeenRow(
    id: id ?? this.id,
    maxVersion: maxVersion ?? this.maxVersion,
    digest: digest.present ? digest.value : this.digest,
  );
  OtpSeenRow copyWithCompanion(OtpSeenCompanion data) {
    return OtpSeenRow(
      id: data.id.present ? data.id.value : this.id,
      maxVersion: data.maxVersion.present ? data.maxVersion.value : this.maxVersion,
      digest: data.digest.present ? data.digest.value : this.digest,
    );
  }

  @override
  String toString() {
    return (StringBuffer('OtpSeenRow(')
          ..write('id: $id, ')
          ..write('maxVersion: $maxVersion, ')
          ..write('digest: $digest')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(id, maxVersion, $driftBlobEquality.hash(digest));
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is OtpSeenRow &&
          other.id == this.id &&
          other.maxVersion == this.maxVersion &&
          $driftBlobEquality.equals(other.digest, this.digest));
}

class OtpSeenCompanion extends UpdateCompanion<OtpSeenRow> {
  final Value<String> id;
  final Value<int> maxVersion;
  final Value<Uint8List?> digest;
  final Value<int> rowid;
  const OtpSeenCompanion({
    this.id = const Value.absent(),
    this.maxVersion = const Value.absent(),
    this.digest = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  OtpSeenCompanion.insert({
    required String id,
    required int maxVersion,
    this.digest = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       maxVersion = Value(maxVersion);
  static Insertable<OtpSeenRow> custom({
    Expression<String>? id,
    Expression<int>? maxVersion,
    Expression<Uint8List>? digest,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (maxVersion != null) 'max_version': maxVersion,
      if (digest != null) 'digest': digest,
      if (rowid != null) 'rowid': rowid,
    });
  }

  OtpSeenCompanion copyWith({Value<String>? id, Value<int>? maxVersion, Value<Uint8List?>? digest, Value<int>? rowid}) {
    return OtpSeenCompanion(
      id: id ?? this.id,
      maxVersion: maxVersion ?? this.maxVersion,
      digest: digest ?? this.digest,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (maxVersion.present) {
      map['max_version'] = Variable<int>(maxVersion.value);
    }
    if (digest.present) {
      map['digest'] = Variable<Uint8List>(digest.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OtpSeenCompanion(')
          ..write('id: $id, ')
          ..write('maxVersion: $maxVersion, ')
          ..write('digest: $digest, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

abstract class _$StoreDatabase extends GeneratedDatabase {
  _$StoreDatabase(QueryExecutor e) : super(e);
  $StoreDatabaseManager get managers => $StoreDatabaseManager(this);
  late final $FoldersTable folders = $FoldersTable(this);
  late final $NotesTable notes = $NotesTable(this);
  late final $NoteContentsTable noteContents = $NoteContentsTable(this);
  late final $AttachmentsTable attachments = $AttachmentsTable(this);
  late final $PendingMutationsTable pendingMutations = $PendingMutationsTable(this);
  late final $SyncStateTable syncState = $SyncStateTable(this);
  late final $SyncLeaseTable syncLease = $SyncLeaseTable(this);
  late final $SyncNoticesTable syncNotices = $SyncNoticesTable(this);
  late final $UploadsTable uploads = $UploadsTable(this);
  late final $AttachmentCacheTable attachmentCache = $AttachmentCacheTable(this);
  late final $ShareLinksTable shareLinks = $ShareLinksTable(this);
  late final $VaultFoldersTable vaultFolders = $VaultFoldersTable(this);
  late final $VaultNotesTable vaultNotes = $VaultNotesTable(this);
  late final $VaultContentsTable vaultContents = $VaultContentsTable(this);
  late final $VaultAttachmentsTable vaultAttachments = $VaultAttachmentsTable(this);
  late final $OtpItemsTable otpItems = $OtpItemsTable(this);
  late final $OtpSeenTable otpSeen = $OtpSeenTable(this);
  @override
  Iterable<TableInfo<Table, Object?>> get allTables => allSchemaEntities.whereType<TableInfo<Table, Object?>>();
  @override
  List<DatabaseSchemaEntity> get allSchemaEntities => [
    folders,
    notes,
    noteContents,
    attachments,
    pendingMutations,
    syncState,
    syncLease,
    syncNotices,
    uploads,
    attachmentCache,
    shareLinks,
    vaultFolders,
    vaultNotes,
    vaultContents,
    vaultAttachments,
    otpItems,
    otpSeen,
  ];
}

typedef $$FoldersTableCreateCompanionBuilder = FoldersCompanion Function({
  required String id,
  Value<String?> parentId,
  required String name,
  required String sortKey,
  required int createdAt,
  required int updatedAt,
  Value<int?> deletedAt,
  Value<int> changeSeq,
  Value<String?> server,
  Value<int> seenGen,
  Value<int> rowid,
});
typedef $$FoldersTableUpdateCompanionBuilder = FoldersCompanion Function({
  Value<String> id,
  Value<String?> parentId,
  Value<String> name,
  Value<String> sortKey,
  Value<int> createdAt,
  Value<int> updatedAt,
  Value<int?> deletedAt,
  Value<int> changeSeq,
  Value<String?> server,
  Value<int> seenGen,
  Value<int> rowid,
});

class $$FoldersTableFilterComposer extends Composer<_$StoreDatabase, $FoldersTable> {
  $$FoldersTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get parentId =>
      $composableBuilder(column: $table.parentId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get name => $composableBuilder(column: $table.name, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get sortKey =>
      $composableBuilder(column: $table.sortKey, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get deletedAt =>
      $composableBuilder(column: $table.deletedAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get server =>
      $composableBuilder(column: $table.server, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnFilters(column));
}

class $$FoldersTableOrderingComposer extends Composer<_$StoreDatabase, $FoldersTable> {
  $$FoldersTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get parentId =>
      $composableBuilder(column: $table.parentId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get sortKey =>
      $composableBuilder(column: $table.sortKey, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get deletedAt =>
      $composableBuilder(column: $table.deletedAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get server =>
      $composableBuilder(column: $table.server, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnOrderings(column));
}

class $$FoldersTableAnnotationComposer extends Composer<_$StoreDatabase, $FoldersTable> {
  $$FoldersTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get parentId => $composableBuilder(column: $table.parentId, builder: (column) => column);

  GeneratedColumn<String> get name => $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<String> get sortKey => $composableBuilder(column: $table.sortKey, builder: (column) => column);

  GeneratedColumn<int> get createdAt => $composableBuilder(column: $table.createdAt, builder: (column) => column);

  GeneratedColumn<int> get updatedAt => $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get deletedAt => $composableBuilder(column: $table.deletedAt, builder: (column) => column);

  GeneratedColumn<int> get changeSeq => $composableBuilder(column: $table.changeSeq, builder: (column) => column);

  GeneratedColumn<String> get server => $composableBuilder(column: $table.server, builder: (column) => column);

  GeneratedColumn<int> get seenGen => $composableBuilder(column: $table.seenGen, builder: (column) => column);
}

class $$FoldersTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $FoldersTable,
          FolderRow,
          $$FoldersTableFilterComposer,
          $$FoldersTableOrderingComposer,
          $$FoldersTableAnnotationComposer,
          $$FoldersTableCreateCompanionBuilder,
          $$FoldersTableUpdateCompanionBuilder,
          (FolderRow, BaseReferences<_$StoreDatabase, $FoldersTable, FolderRow>),
          FolderRow,
          PrefetchHooks Function()
        > {
  $$FoldersTableTableManager(_$StoreDatabase db, $FoldersTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$FoldersTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$FoldersTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$FoldersTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String?> parentId = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<String> sortKey = const Value.absent(),
                Value<int> createdAt = const Value.absent(),
                Value<int> updatedAt = const Value.absent(),
                Value<int?> deletedAt = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<String?> server = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => FoldersCompanion(
                id: id,
                parentId: parentId,
                name: name,
                sortKey: sortKey,
                createdAt: createdAt,
                updatedAt: updatedAt,
                deletedAt: deletedAt,
                changeSeq: changeSeq,
                server: server,
                seenGen: seenGen,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                Value<String?> parentId = const Value.absent(),
                required String name,
                required String sortKey,
                required int createdAt,
                required int updatedAt,
                Value<int?> deletedAt = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<String?> server = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => FoldersCompanion.insert(
                id: id,
                parentId: parentId,
                name: name,
                sortKey: sortKey,
                createdAt: createdAt,
                updatedAt: updatedAt,
                deletedAt: deletedAt,
                changeSeq: changeSeq,
                server: server,
                seenGen: seenGen,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$FoldersTable, FolderRow>(table),
                  BaseReferences<_$StoreDatabase, $FoldersTable, FolderRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$FoldersTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $FoldersTable,
      FolderRow,
      $$FoldersTableFilterComposer,
      $$FoldersTableOrderingComposer,
      $$FoldersTableAnnotationComposer,
      $$FoldersTableCreateCompanionBuilder,
      $$FoldersTableUpdateCompanionBuilder,
      (FolderRow, BaseReferences<_$StoreDatabase, $FoldersTable, FolderRow>),
      FolderRow,
      PrefetchHooks Function()
    >;
typedef $$NotesTableCreateCompanionBuilder = NotesCompanion Function({
  Value<int> rid,
  required String id,
  Value<String?> folderId,
  required String title,
  required String excerpt,
  required String format,
  required bool pinned,
  required int schemaVersion,
  Value<int> contentVersion,
  Value<int> contentSize,
  required int createdAt,
  required int updatedAt,
  Value<int?> deletedAt,
  Value<int> changeSeq,
  Value<String?> server,
  Value<int> seenGen,
});
typedef $$NotesTableUpdateCompanionBuilder = NotesCompanion Function({
  Value<int> rid,
  Value<String> id,
  Value<String?> folderId,
  Value<String> title,
  Value<String> excerpt,
  Value<String> format,
  Value<bool> pinned,
  Value<int> schemaVersion,
  Value<int> contentVersion,
  Value<int> contentSize,
  Value<int> createdAt,
  Value<int> updatedAt,
  Value<int?> deletedAt,
  Value<int> changeSeq,
  Value<String?> server,
  Value<int> seenGen,
});

class $$NotesTableFilterComposer extends Composer<_$StoreDatabase, $NotesTable> {
  $$NotesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<int> get rid => $composableBuilder(column: $table.rid, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get folderId =>
      $composableBuilder(column: $table.folderId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get title =>
      $composableBuilder(column: $table.title, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get excerpt =>
      $composableBuilder(column: $table.excerpt, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get format =>
      $composableBuilder(column: $table.format, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get pinned =>
      $composableBuilder(column: $table.pinned, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get contentVersion =>
      $composableBuilder(column: $table.contentVersion, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get contentSize =>
      $composableBuilder(column: $table.contentSize, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get deletedAt =>
      $composableBuilder(column: $table.deletedAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get server =>
      $composableBuilder(column: $table.server, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnFilters(column));
}

class $$NotesTableOrderingComposer extends Composer<_$StoreDatabase, $NotesTable> {
  $$NotesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<int> get rid => $composableBuilder(column: $table.rid, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get folderId =>
      $composableBuilder(column: $table.folderId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get title =>
      $composableBuilder(column: $table.title, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get excerpt =>
      $composableBuilder(column: $table.excerpt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get format =>
      $composableBuilder(column: $table.format, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get pinned =>
      $composableBuilder(column: $table.pinned, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get contentVersion =>
      $composableBuilder(column: $table.contentVersion, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get contentSize =>
      $composableBuilder(column: $table.contentSize, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get deletedAt =>
      $composableBuilder(column: $table.deletedAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get server =>
      $composableBuilder(column: $table.server, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnOrderings(column));
}

class $$NotesTableAnnotationComposer extends Composer<_$StoreDatabase, $NotesTable> {
  $$NotesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<int> get rid => $composableBuilder(column: $table.rid, builder: (column) => column);

  GeneratedColumn<String> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get folderId => $composableBuilder(column: $table.folderId, builder: (column) => column);

  GeneratedColumn<String> get title => $composableBuilder(column: $table.title, builder: (column) => column);

  GeneratedColumn<String> get excerpt => $composableBuilder(column: $table.excerpt, builder: (column) => column);

  GeneratedColumn<String> get format => $composableBuilder(column: $table.format, builder: (column) => column);

  GeneratedColumn<bool> get pinned => $composableBuilder(column: $table.pinned, builder: (column) => column);

  GeneratedColumn<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => column);

  GeneratedColumn<int> get contentVersion =>
      $composableBuilder(column: $table.contentVersion, builder: (column) => column);

  GeneratedColumn<int> get contentSize => $composableBuilder(column: $table.contentSize, builder: (column) => column);

  GeneratedColumn<int> get createdAt => $composableBuilder(column: $table.createdAt, builder: (column) => column);

  GeneratedColumn<int> get updatedAt => $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get deletedAt => $composableBuilder(column: $table.deletedAt, builder: (column) => column);

  GeneratedColumn<int> get changeSeq => $composableBuilder(column: $table.changeSeq, builder: (column) => column);

  GeneratedColumn<String> get server => $composableBuilder(column: $table.server, builder: (column) => column);

  GeneratedColumn<int> get seenGen => $composableBuilder(column: $table.seenGen, builder: (column) => column);
}

class $$NotesTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $NotesTable,
          NoteRow,
          $$NotesTableFilterComposer,
          $$NotesTableOrderingComposer,
          $$NotesTableAnnotationComposer,
          $$NotesTableCreateCompanionBuilder,
          $$NotesTableUpdateCompanionBuilder,
          (NoteRow, BaseReferences<_$StoreDatabase, $NotesTable, NoteRow>),
          NoteRow,
          PrefetchHooks Function()
        > {
  $$NotesTableTableManager(_$StoreDatabase db, $NotesTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$NotesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$NotesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$NotesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<int> rid = const Value.absent(),
                Value<String> id = const Value.absent(),
                Value<String?> folderId = const Value.absent(),
                Value<String> title = const Value.absent(),
                Value<String> excerpt = const Value.absent(),
                Value<String> format = const Value.absent(),
                Value<bool> pinned = const Value.absent(),
                Value<int> schemaVersion = const Value.absent(),
                Value<int> contentVersion = const Value.absent(),
                Value<int> contentSize = const Value.absent(),
                Value<int> createdAt = const Value.absent(),
                Value<int> updatedAt = const Value.absent(),
                Value<int?> deletedAt = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<String?> server = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
              }) => NotesCompanion(
                rid: rid,
                id: id,
                folderId: folderId,
                title: title,
                excerpt: excerpt,
                format: format,
                pinned: pinned,
                schemaVersion: schemaVersion,
                contentVersion: contentVersion,
                contentSize: contentSize,
                createdAt: createdAt,
                updatedAt: updatedAt,
                deletedAt: deletedAt,
                changeSeq: changeSeq,
                server: server,
                seenGen: seenGen,
              ),
          createCompanionCallback:
              ({
                Value<int> rid = const Value.absent(),
                required String id,
                Value<String?> folderId = const Value.absent(),
                required String title,
                required String excerpt,
                required String format,
                required bool pinned,
                required int schemaVersion,
                Value<int> contentVersion = const Value.absent(),
                Value<int> contentSize = const Value.absent(),
                required int createdAt,
                required int updatedAt,
                Value<int?> deletedAt = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<String?> server = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
              }) => NotesCompanion.insert(
                rid: rid,
                id: id,
                folderId: folderId,
                title: title,
                excerpt: excerpt,
                format: format,
                pinned: pinned,
                schemaVersion: schemaVersion,
                contentVersion: contentVersion,
                contentSize: contentSize,
                createdAt: createdAt,
                updatedAt: updatedAt,
                deletedAt: deletedAt,
                changeSeq: changeSeq,
                server: server,
                seenGen: seenGen,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$NotesTable, NoteRow>(table),
                  BaseReferences<_$StoreDatabase, $NotesTable, NoteRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$NotesTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $NotesTable,
      NoteRow,
      $$NotesTableFilterComposer,
      $$NotesTableOrderingComposer,
      $$NotesTableAnnotationComposer,
      $$NotesTableCreateCompanionBuilder,
      $$NotesTableUpdateCompanionBuilder,
      (NoteRow, BaseReferences<_$StoreDatabase, $NotesTable, NoteRow>),
      NoteRow,
      PrefetchHooks Function()
    >;
typedef $$NoteContentsTableCreateCompanionBuilder = NoteContentsCompanion Function({
  required String noteId,
  required String format,
  Value<String?> doc,
  required String markdown,
  required int schemaVersion,
  required int baseVersion,
  Value<String?> attachmentIds,
  Value<int> rowid,
});
typedef $$NoteContentsTableUpdateCompanionBuilder = NoteContentsCompanion Function({
  Value<String> noteId,
  Value<String> format,
  Value<String?> doc,
  Value<String> markdown,
  Value<int> schemaVersion,
  Value<int> baseVersion,
  Value<String?> attachmentIds,
  Value<int> rowid,
});

class $$NoteContentsTableFilterComposer extends Composer<_$StoreDatabase, $NoteContentsTable> {
  $$NoteContentsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get noteId =>
      $composableBuilder(column: $table.noteId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get format =>
      $composableBuilder(column: $table.format, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get doc => $composableBuilder(column: $table.doc, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get markdown =>
      $composableBuilder(column: $table.markdown, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get baseVersion =>
      $composableBuilder(column: $table.baseVersion, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get attachmentIds =>
      $composableBuilder(column: $table.attachmentIds, builder: (column) => ColumnFilters(column));
}

class $$NoteContentsTableOrderingComposer extends Composer<_$StoreDatabase, $NoteContentsTable> {
  $$NoteContentsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get noteId =>
      $composableBuilder(column: $table.noteId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get format =>
      $composableBuilder(column: $table.format, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get doc =>
      $composableBuilder(column: $table.doc, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get markdown =>
      $composableBuilder(column: $table.markdown, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get baseVersion =>
      $composableBuilder(column: $table.baseVersion, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get attachmentIds =>
      $composableBuilder(column: $table.attachmentIds, builder: (column) => ColumnOrderings(column));
}

class $$NoteContentsTableAnnotationComposer extends Composer<_$StoreDatabase, $NoteContentsTable> {
  $$NoteContentsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get noteId => $composableBuilder(column: $table.noteId, builder: (column) => column);

  GeneratedColumn<String> get format => $composableBuilder(column: $table.format, builder: (column) => column);

  GeneratedColumn<String> get doc => $composableBuilder(column: $table.doc, builder: (column) => column);

  GeneratedColumn<String> get markdown => $composableBuilder(column: $table.markdown, builder: (column) => column);

  GeneratedColumn<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => column);

  GeneratedColumn<int> get baseVersion => $composableBuilder(column: $table.baseVersion, builder: (column) => column);

  GeneratedColumn<String> get attachmentIds =>
      $composableBuilder(column: $table.attachmentIds, builder: (column) => column);
}

class $$NoteContentsTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $NoteContentsTable,
          NoteContentRow,
          $$NoteContentsTableFilterComposer,
          $$NoteContentsTableOrderingComposer,
          $$NoteContentsTableAnnotationComposer,
          $$NoteContentsTableCreateCompanionBuilder,
          $$NoteContentsTableUpdateCompanionBuilder,
          (NoteContentRow, BaseReferences<_$StoreDatabase, $NoteContentsTable, NoteContentRow>),
          NoteContentRow,
          PrefetchHooks Function()
        > {
  $$NoteContentsTableTableManager(_$StoreDatabase db, $NoteContentsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$NoteContentsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$NoteContentsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$NoteContentsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> noteId = const Value.absent(),
                Value<String> format = const Value.absent(),
                Value<String?> doc = const Value.absent(),
                Value<String> markdown = const Value.absent(),
                Value<int> schemaVersion = const Value.absent(),
                Value<int> baseVersion = const Value.absent(),
                Value<String?> attachmentIds = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => NoteContentsCompanion(
                noteId: noteId,
                format: format,
                doc: doc,
                markdown: markdown,
                schemaVersion: schemaVersion,
                baseVersion: baseVersion,
                attachmentIds: attachmentIds,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String noteId,
                required String format,
                Value<String?> doc = const Value.absent(),
                required String markdown,
                required int schemaVersion,
                required int baseVersion,
                Value<String?> attachmentIds = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => NoteContentsCompanion.insert(
                noteId: noteId,
                format: format,
                doc: doc,
                markdown: markdown,
                schemaVersion: schemaVersion,
                baseVersion: baseVersion,
                attachmentIds: attachmentIds,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$NoteContentsTable, NoteContentRow>(table),
                  BaseReferences<_$StoreDatabase, $NoteContentsTable, NoteContentRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$NoteContentsTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $NoteContentsTable,
      NoteContentRow,
      $$NoteContentsTableFilterComposer,
      $$NoteContentsTableOrderingComposer,
      $$NoteContentsTableAnnotationComposer,
      $$NoteContentsTableCreateCompanionBuilder,
      $$NoteContentsTableUpdateCompanionBuilder,
      (NoteContentRow, BaseReferences<_$StoreDatabase, $NoteContentsTable, NoteContentRow>),
      NoteContentRow,
      PrefetchHooks Function()
    >;
typedef $$AttachmentsTableCreateCompanionBuilder = AttachmentsCompanion Function({
  required String id,
  required String kind,
  required String status,
  required int size,
  required String name,
  required String mime,
  Value<int?> width,
  Value<int?> height,
  Value<int?> durationMs,
  Value<String?> sha256,
  required bool hasThumb,
  required int createdAt,
  required int changeSeq,
  Value<int> seenGen,
  Value<int> rowid,
});
typedef $$AttachmentsTableUpdateCompanionBuilder = AttachmentsCompanion Function({
  Value<String> id,
  Value<String> kind,
  Value<String> status,
  Value<int> size,
  Value<String> name,
  Value<String> mime,
  Value<int?> width,
  Value<int?> height,
  Value<int?> durationMs,
  Value<String?> sha256,
  Value<bool> hasThumb,
  Value<int> createdAt,
  Value<int> changeSeq,
  Value<int> seenGen,
  Value<int> rowid,
});

class $$AttachmentsTableFilterComposer extends Composer<_$StoreDatabase, $AttachmentsTable> {
  $$AttachmentsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get kind => $composableBuilder(column: $table.kind, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get status =>
      $composableBuilder(column: $table.status, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get size => $composableBuilder(column: $table.size, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get name => $composableBuilder(column: $table.name, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get mime => $composableBuilder(column: $table.mime, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get width => $composableBuilder(column: $table.width, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get height =>
      $composableBuilder(column: $table.height, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get durationMs =>
      $composableBuilder(column: $table.durationMs, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get sha256 =>
      $composableBuilder(column: $table.sha256, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get hasThumb =>
      $composableBuilder(column: $table.hasThumb, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnFilters(column));
}

class $$AttachmentsTableOrderingComposer extends Composer<_$StoreDatabase, $AttachmentsTable> {
  $$AttachmentsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get kind =>
      $composableBuilder(column: $table.kind, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get status =>
      $composableBuilder(column: $table.status, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get size =>
      $composableBuilder(column: $table.size, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get mime =>
      $composableBuilder(column: $table.mime, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get width =>
      $composableBuilder(column: $table.width, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get height =>
      $composableBuilder(column: $table.height, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get durationMs =>
      $composableBuilder(column: $table.durationMs, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get sha256 =>
      $composableBuilder(column: $table.sha256, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get hasThumb =>
      $composableBuilder(column: $table.hasThumb, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnOrderings(column));
}

class $$AttachmentsTableAnnotationComposer extends Composer<_$StoreDatabase, $AttachmentsTable> {
  $$AttachmentsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get kind => $composableBuilder(column: $table.kind, builder: (column) => column);

  GeneratedColumn<String> get status => $composableBuilder(column: $table.status, builder: (column) => column);

  GeneratedColumn<int> get size => $composableBuilder(column: $table.size, builder: (column) => column);

  GeneratedColumn<String> get name => $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<String> get mime => $composableBuilder(column: $table.mime, builder: (column) => column);

  GeneratedColumn<int> get width => $composableBuilder(column: $table.width, builder: (column) => column);

  GeneratedColumn<int> get height => $composableBuilder(column: $table.height, builder: (column) => column);

  GeneratedColumn<int> get durationMs => $composableBuilder(column: $table.durationMs, builder: (column) => column);

  GeneratedColumn<String> get sha256 => $composableBuilder(column: $table.sha256, builder: (column) => column);

  GeneratedColumn<bool> get hasThumb => $composableBuilder(column: $table.hasThumb, builder: (column) => column);

  GeneratedColumn<int> get createdAt => $composableBuilder(column: $table.createdAt, builder: (column) => column);

  GeneratedColumn<int> get changeSeq => $composableBuilder(column: $table.changeSeq, builder: (column) => column);

  GeneratedColumn<int> get seenGen => $composableBuilder(column: $table.seenGen, builder: (column) => column);
}

class $$AttachmentsTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $AttachmentsTable,
          AttachmentRow,
          $$AttachmentsTableFilterComposer,
          $$AttachmentsTableOrderingComposer,
          $$AttachmentsTableAnnotationComposer,
          $$AttachmentsTableCreateCompanionBuilder,
          $$AttachmentsTableUpdateCompanionBuilder,
          (AttachmentRow, BaseReferences<_$StoreDatabase, $AttachmentsTable, AttachmentRow>),
          AttachmentRow,
          PrefetchHooks Function()
        > {
  $$AttachmentsTableTableManager(_$StoreDatabase db, $AttachmentsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$AttachmentsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$AttachmentsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$AttachmentsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> kind = const Value.absent(),
                Value<String> status = const Value.absent(),
                Value<int> size = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<String> mime = const Value.absent(),
                Value<int?> width = const Value.absent(),
                Value<int?> height = const Value.absent(),
                Value<int?> durationMs = const Value.absent(),
                Value<String?> sha256 = const Value.absent(),
                Value<bool> hasThumb = const Value.absent(),
                Value<int> createdAt = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => AttachmentsCompanion(
                id: id,
                kind: kind,
                status: status,
                size: size,
                name: name,
                mime: mime,
                width: width,
                height: height,
                durationMs: durationMs,
                sha256: sha256,
                hasThumb: hasThumb,
                createdAt: createdAt,
                changeSeq: changeSeq,
                seenGen: seenGen,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String kind,
                required String status,
                required int size,
                required String name,
                required String mime,
                Value<int?> width = const Value.absent(),
                Value<int?> height = const Value.absent(),
                Value<int?> durationMs = const Value.absent(),
                Value<String?> sha256 = const Value.absent(),
                required bool hasThumb,
                required int createdAt,
                required int changeSeq,
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => AttachmentsCompanion.insert(
                id: id,
                kind: kind,
                status: status,
                size: size,
                name: name,
                mime: mime,
                width: width,
                height: height,
                durationMs: durationMs,
                sha256: sha256,
                hasThumb: hasThumb,
                createdAt: createdAt,
                changeSeq: changeSeq,
                seenGen: seenGen,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$AttachmentsTable, AttachmentRow>(table),
                  BaseReferences<_$StoreDatabase, $AttachmentsTable, AttachmentRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$AttachmentsTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $AttachmentsTable,
      AttachmentRow,
      $$AttachmentsTableFilterComposer,
      $$AttachmentsTableOrderingComposer,
      $$AttachmentsTableAnnotationComposer,
      $$AttachmentsTableCreateCompanionBuilder,
      $$AttachmentsTableUpdateCompanionBuilder,
      (AttachmentRow, BaseReferences<_$StoreDatabase, $AttachmentsTable, AttachmentRow>),
      AttachmentRow,
      PrefetchHooks Function()
    >;
typedef $$PendingMutationsTableCreateCompanionBuilder = PendingMutationsCompanion Function({
  Value<int> seq,
  required String mutationId,
  Value<String> scope,
  required String entity,
  required String entityId,
  required String type,
  Value<String?> fields,
  Value<String?> wire,
  required int createdAt,
  Value<int> attempts,
  Value<int?> retryAt,
  Value<String?> lastError,
  Value<String?> rejectedCode,
});
typedef $$PendingMutationsTableUpdateCompanionBuilder = PendingMutationsCompanion Function({
  Value<int> seq,
  Value<String> mutationId,
  Value<String> scope,
  Value<String> entity,
  Value<String> entityId,
  Value<String> type,
  Value<String?> fields,
  Value<String?> wire,
  Value<int> createdAt,
  Value<int> attempts,
  Value<int?> retryAt,
  Value<String?> lastError,
  Value<String?> rejectedCode,
});

class $$PendingMutationsTableFilterComposer extends Composer<_$StoreDatabase, $PendingMutationsTable> {
  $$PendingMutationsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<int> get seq => $composableBuilder(column: $table.seq, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get mutationId =>
      $composableBuilder(column: $table.mutationId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get scope =>
      $composableBuilder(column: $table.scope, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get entity =>
      $composableBuilder(column: $table.entity, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get entityId =>
      $composableBuilder(column: $table.entityId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get type => $composableBuilder(column: $table.type, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get fields =>
      $composableBuilder(column: $table.fields, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get wire => $composableBuilder(column: $table.wire, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get attempts =>
      $composableBuilder(column: $table.attempts, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get retryAt =>
      $composableBuilder(column: $table.retryAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get lastError =>
      $composableBuilder(column: $table.lastError, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get rejectedCode =>
      $composableBuilder(column: $table.rejectedCode, builder: (column) => ColumnFilters(column));
}

class $$PendingMutationsTableOrderingComposer extends Composer<_$StoreDatabase, $PendingMutationsTable> {
  $$PendingMutationsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<int> get seq => $composableBuilder(column: $table.seq, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get mutationId =>
      $composableBuilder(column: $table.mutationId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get scope =>
      $composableBuilder(column: $table.scope, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get entity =>
      $composableBuilder(column: $table.entity, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get entityId =>
      $composableBuilder(column: $table.entityId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get type =>
      $composableBuilder(column: $table.type, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get fields =>
      $composableBuilder(column: $table.fields, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get wire =>
      $composableBuilder(column: $table.wire, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get attempts =>
      $composableBuilder(column: $table.attempts, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get retryAt =>
      $composableBuilder(column: $table.retryAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get lastError =>
      $composableBuilder(column: $table.lastError, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get rejectedCode =>
      $composableBuilder(column: $table.rejectedCode, builder: (column) => ColumnOrderings(column));
}

class $$PendingMutationsTableAnnotationComposer extends Composer<_$StoreDatabase, $PendingMutationsTable> {
  $$PendingMutationsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<int> get seq => $composableBuilder(column: $table.seq, builder: (column) => column);

  GeneratedColumn<String> get mutationId => $composableBuilder(column: $table.mutationId, builder: (column) => column);

  GeneratedColumn<String> get scope => $composableBuilder(column: $table.scope, builder: (column) => column);

  GeneratedColumn<String> get entity => $composableBuilder(column: $table.entity, builder: (column) => column);

  GeneratedColumn<String> get entityId => $composableBuilder(column: $table.entityId, builder: (column) => column);

  GeneratedColumn<String> get type => $composableBuilder(column: $table.type, builder: (column) => column);

  GeneratedColumn<String> get fields => $composableBuilder(column: $table.fields, builder: (column) => column);

  GeneratedColumn<String> get wire => $composableBuilder(column: $table.wire, builder: (column) => column);

  GeneratedColumn<int> get createdAt => $composableBuilder(column: $table.createdAt, builder: (column) => column);

  GeneratedColumn<int> get attempts => $composableBuilder(column: $table.attempts, builder: (column) => column);

  GeneratedColumn<int> get retryAt => $composableBuilder(column: $table.retryAt, builder: (column) => column);

  GeneratedColumn<String> get lastError => $composableBuilder(column: $table.lastError, builder: (column) => column);

  GeneratedColumn<String> get rejectedCode =>
      $composableBuilder(column: $table.rejectedCode, builder: (column) => column);
}

class $$PendingMutationsTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $PendingMutationsTable,
          PendingRow,
          $$PendingMutationsTableFilterComposer,
          $$PendingMutationsTableOrderingComposer,
          $$PendingMutationsTableAnnotationComposer,
          $$PendingMutationsTableCreateCompanionBuilder,
          $$PendingMutationsTableUpdateCompanionBuilder,
          (PendingRow, BaseReferences<_$StoreDatabase, $PendingMutationsTable, PendingRow>),
          PendingRow,
          PrefetchHooks Function()
        > {
  $$PendingMutationsTableTableManager(_$StoreDatabase db, $PendingMutationsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$PendingMutationsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$PendingMutationsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$PendingMutationsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<int> seq = const Value.absent(),
                Value<String> mutationId = const Value.absent(),
                Value<String> scope = const Value.absent(),
                Value<String> entity = const Value.absent(),
                Value<String> entityId = const Value.absent(),
                Value<String> type = const Value.absent(),
                Value<String?> fields = const Value.absent(),
                Value<String?> wire = const Value.absent(),
                Value<int> createdAt = const Value.absent(),
                Value<int> attempts = const Value.absent(),
                Value<int?> retryAt = const Value.absent(),
                Value<String?> lastError = const Value.absent(),
                Value<String?> rejectedCode = const Value.absent(),
              }) => PendingMutationsCompanion(
                seq: seq,
                mutationId: mutationId,
                scope: scope,
                entity: entity,
                entityId: entityId,
                type: type,
                fields: fields,
                wire: wire,
                createdAt: createdAt,
                attempts: attempts,
                retryAt: retryAt,
                lastError: lastError,
                rejectedCode: rejectedCode,
              ),
          createCompanionCallback:
              ({
                Value<int> seq = const Value.absent(),
                required String mutationId,
                Value<String> scope = const Value.absent(),
                required String entity,
                required String entityId,
                required String type,
                Value<String?> fields = const Value.absent(),
                Value<String?> wire = const Value.absent(),
                required int createdAt,
                Value<int> attempts = const Value.absent(),
                Value<int?> retryAt = const Value.absent(),
                Value<String?> lastError = const Value.absent(),
                Value<String?> rejectedCode = const Value.absent(),
              }) => PendingMutationsCompanion.insert(
                seq: seq,
                mutationId: mutationId,
                scope: scope,
                entity: entity,
                entityId: entityId,
                type: type,
                fields: fields,
                wire: wire,
                createdAt: createdAt,
                attempts: attempts,
                retryAt: retryAt,
                lastError: lastError,
                rejectedCode: rejectedCode,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$PendingMutationsTable, PendingRow>(table),
                  BaseReferences<_$StoreDatabase, $PendingMutationsTable, PendingRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$PendingMutationsTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $PendingMutationsTable,
      PendingRow,
      $$PendingMutationsTableFilterComposer,
      $$PendingMutationsTableOrderingComposer,
      $$PendingMutationsTableAnnotationComposer,
      $$PendingMutationsTableCreateCompanionBuilder,
      $$PendingMutationsTableUpdateCompanionBuilder,
      (PendingRow, BaseReferences<_$StoreDatabase, $PendingMutationsTable, PendingRow>),
      PendingRow,
      PrefetchHooks Function()
    >;
typedef $$SyncStateTableCreateCompanionBuilder = SyncStateCompanion Function({
  Value<int> id,
  Value<int?> epoch,
  Value<int> cursor,
  Value<int?> resyncGen,
  Value<int?> pushPausedUntil,
  Value<String?> pushPauseReason,
  Value<bool?> attachmentsEnabled,
  Value<int?> attachmentMaxBytes,
  Value<bool?> allowVideoUpload,
  Value<bool?> sharesEnabled,
  Value<bool?> externalImageProxy,
  Value<bool?> vaultPasswordReset,
  Value<int?> pausedUntil,
  Value<int> pollIntervalSec,
  Value<int?> metaCheckedAt,
  Value<int?> lastSyncedAt,
  Value<int?> vaultEpoch,
  Value<int> vaultCursor,
  Value<int?> vaultResyncGen,
  Value<String?> vaultVkId,
  Value<String?> zoneMove,
  Value<String?> otpId,
  Value<bool?> otpCapable,
  Value<int?> otpEpoch,
  Value<int> otpCursor,
  Value<String?> otpAfter,
  Value<int?> otpResyncGen,
});
typedef $$SyncStateTableUpdateCompanionBuilder = SyncStateCompanion Function({
  Value<int> id,
  Value<int?> epoch,
  Value<int> cursor,
  Value<int?> resyncGen,
  Value<int?> pushPausedUntil,
  Value<String?> pushPauseReason,
  Value<bool?> attachmentsEnabled,
  Value<int?> attachmentMaxBytes,
  Value<bool?> allowVideoUpload,
  Value<bool?> sharesEnabled,
  Value<bool?> externalImageProxy,
  Value<bool?> vaultPasswordReset,
  Value<int?> pausedUntil,
  Value<int> pollIntervalSec,
  Value<int?> metaCheckedAt,
  Value<int?> lastSyncedAt,
  Value<int?> vaultEpoch,
  Value<int> vaultCursor,
  Value<int?> vaultResyncGen,
  Value<String?> vaultVkId,
  Value<String?> zoneMove,
  Value<String?> otpId,
  Value<bool?> otpCapable,
  Value<int?> otpEpoch,
  Value<int> otpCursor,
  Value<String?> otpAfter,
  Value<int?> otpResyncGen,
});

class $$SyncStateTableFilterComposer extends Composer<_$StoreDatabase, $SyncStateTable> {
  $$SyncStateTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<int> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get epoch => $composableBuilder(column: $table.epoch, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get cursor =>
      $composableBuilder(column: $table.cursor, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get resyncGen =>
      $composableBuilder(column: $table.resyncGen, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get pushPausedUntil =>
      $composableBuilder(column: $table.pushPausedUntil, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get pushPauseReason =>
      $composableBuilder(column: $table.pushPauseReason, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get attachmentsEnabled =>
      $composableBuilder(column: $table.attachmentsEnabled, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get attachmentMaxBytes =>
      $composableBuilder(column: $table.attachmentMaxBytes, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get allowVideoUpload =>
      $composableBuilder(column: $table.allowVideoUpload, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get sharesEnabled =>
      $composableBuilder(column: $table.sharesEnabled, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get externalImageProxy =>
      $composableBuilder(column: $table.externalImageProxy, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get vaultPasswordReset =>
      $composableBuilder(column: $table.vaultPasswordReset, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get pausedUntil =>
      $composableBuilder(column: $table.pausedUntil, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get pollIntervalSec =>
      $composableBuilder(column: $table.pollIntervalSec, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get metaCheckedAt =>
      $composableBuilder(column: $table.metaCheckedAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get lastSyncedAt =>
      $composableBuilder(column: $table.lastSyncedAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get vaultEpoch =>
      $composableBuilder(column: $table.vaultEpoch, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get vaultCursor =>
      $composableBuilder(column: $table.vaultCursor, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get vaultResyncGen =>
      $composableBuilder(column: $table.vaultResyncGen, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get vaultVkId =>
      $composableBuilder(column: $table.vaultVkId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get zoneMove =>
      $composableBuilder(column: $table.zoneMove, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get otpId =>
      $composableBuilder(column: $table.otpId, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get otpCapable =>
      $composableBuilder(column: $table.otpCapable, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get otpEpoch =>
      $composableBuilder(column: $table.otpEpoch, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get otpCursor =>
      $composableBuilder(column: $table.otpCursor, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get otpAfter =>
      $composableBuilder(column: $table.otpAfter, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get otpResyncGen =>
      $composableBuilder(column: $table.otpResyncGen, builder: (column) => ColumnFilters(column));
}

class $$SyncStateTableOrderingComposer extends Composer<_$StoreDatabase, $SyncStateTable> {
  $$SyncStateTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<int> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get epoch =>
      $composableBuilder(column: $table.epoch, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get cursor =>
      $composableBuilder(column: $table.cursor, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get resyncGen =>
      $composableBuilder(column: $table.resyncGen, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get pushPausedUntil =>
      $composableBuilder(column: $table.pushPausedUntil, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get pushPauseReason =>
      $composableBuilder(column: $table.pushPauseReason, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get attachmentsEnabled =>
      $composableBuilder(column: $table.attachmentsEnabled, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get attachmentMaxBytes =>
      $composableBuilder(column: $table.attachmentMaxBytes, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get allowVideoUpload =>
      $composableBuilder(column: $table.allowVideoUpload, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get sharesEnabled =>
      $composableBuilder(column: $table.sharesEnabled, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get externalImageProxy =>
      $composableBuilder(column: $table.externalImageProxy, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get vaultPasswordReset =>
      $composableBuilder(column: $table.vaultPasswordReset, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get pausedUntil =>
      $composableBuilder(column: $table.pausedUntil, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get pollIntervalSec =>
      $composableBuilder(column: $table.pollIntervalSec, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get metaCheckedAt =>
      $composableBuilder(column: $table.metaCheckedAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get lastSyncedAt =>
      $composableBuilder(column: $table.lastSyncedAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get vaultEpoch =>
      $composableBuilder(column: $table.vaultEpoch, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get vaultCursor =>
      $composableBuilder(column: $table.vaultCursor, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get vaultResyncGen =>
      $composableBuilder(column: $table.vaultResyncGen, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get vaultVkId =>
      $composableBuilder(column: $table.vaultVkId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get zoneMove =>
      $composableBuilder(column: $table.zoneMove, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get otpId =>
      $composableBuilder(column: $table.otpId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get otpCapable =>
      $composableBuilder(column: $table.otpCapable, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get otpEpoch =>
      $composableBuilder(column: $table.otpEpoch, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get otpCursor =>
      $composableBuilder(column: $table.otpCursor, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get otpAfter =>
      $composableBuilder(column: $table.otpAfter, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get otpResyncGen =>
      $composableBuilder(column: $table.otpResyncGen, builder: (column) => ColumnOrderings(column));
}

class $$SyncStateTableAnnotationComposer extends Composer<_$StoreDatabase, $SyncStateTable> {
  $$SyncStateTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<int> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<int> get epoch => $composableBuilder(column: $table.epoch, builder: (column) => column);

  GeneratedColumn<int> get cursor => $composableBuilder(column: $table.cursor, builder: (column) => column);

  GeneratedColumn<int> get resyncGen => $composableBuilder(column: $table.resyncGen, builder: (column) => column);

  GeneratedColumn<int> get pushPausedUntil =>
      $composableBuilder(column: $table.pushPausedUntil, builder: (column) => column);

  GeneratedColumn<String> get pushPauseReason =>
      $composableBuilder(column: $table.pushPauseReason, builder: (column) => column);

  GeneratedColumn<bool> get attachmentsEnabled =>
      $composableBuilder(column: $table.attachmentsEnabled, builder: (column) => column);

  GeneratedColumn<int> get attachmentMaxBytes =>
      $composableBuilder(column: $table.attachmentMaxBytes, builder: (column) => column);

  GeneratedColumn<bool> get allowVideoUpload =>
      $composableBuilder(column: $table.allowVideoUpload, builder: (column) => column);

  GeneratedColumn<bool> get sharesEnabled =>
      $composableBuilder(column: $table.sharesEnabled, builder: (column) => column);

  GeneratedColumn<bool> get externalImageProxy =>
      $composableBuilder(column: $table.externalImageProxy, builder: (column) => column);

  GeneratedColumn<bool> get vaultPasswordReset =>
      $composableBuilder(column: $table.vaultPasswordReset, builder: (column) => column);

  GeneratedColumn<int> get pausedUntil => $composableBuilder(column: $table.pausedUntil, builder: (column) => column);

  GeneratedColumn<int> get pollIntervalSec =>
      $composableBuilder(column: $table.pollIntervalSec, builder: (column) => column);

  GeneratedColumn<int> get metaCheckedAt =>
      $composableBuilder(column: $table.metaCheckedAt, builder: (column) => column);

  GeneratedColumn<int> get lastSyncedAt => $composableBuilder(column: $table.lastSyncedAt, builder: (column) => column);

  GeneratedColumn<int> get vaultEpoch => $composableBuilder(column: $table.vaultEpoch, builder: (column) => column);

  GeneratedColumn<int> get vaultCursor => $composableBuilder(column: $table.vaultCursor, builder: (column) => column);

  GeneratedColumn<int> get vaultResyncGen =>
      $composableBuilder(column: $table.vaultResyncGen, builder: (column) => column);

  GeneratedColumn<String> get vaultVkId => $composableBuilder(column: $table.vaultVkId, builder: (column) => column);

  GeneratedColumn<String> get zoneMove => $composableBuilder(column: $table.zoneMove, builder: (column) => column);

  GeneratedColumn<String> get otpId => $composableBuilder(column: $table.otpId, builder: (column) => column);

  GeneratedColumn<bool> get otpCapable => $composableBuilder(column: $table.otpCapable, builder: (column) => column);

  GeneratedColumn<int> get otpEpoch => $composableBuilder(column: $table.otpEpoch, builder: (column) => column);

  GeneratedColumn<int> get otpCursor => $composableBuilder(column: $table.otpCursor, builder: (column) => column);

  GeneratedColumn<String> get otpAfter => $composableBuilder(column: $table.otpAfter, builder: (column) => column);

  GeneratedColumn<int> get otpResyncGen => $composableBuilder(column: $table.otpResyncGen, builder: (column) => column);
}

class $$SyncStateTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $SyncStateTable,
          SyncStateRow,
          $$SyncStateTableFilterComposer,
          $$SyncStateTableOrderingComposer,
          $$SyncStateTableAnnotationComposer,
          $$SyncStateTableCreateCompanionBuilder,
          $$SyncStateTableUpdateCompanionBuilder,
          (SyncStateRow, BaseReferences<_$StoreDatabase, $SyncStateTable, SyncStateRow>),
          SyncStateRow,
          PrefetchHooks Function()
        > {
  $$SyncStateTableTableManager(_$StoreDatabase db, $SyncStateTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$SyncStateTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$SyncStateTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$SyncStateTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                Value<int?> epoch = const Value.absent(),
                Value<int> cursor = const Value.absent(),
                Value<int?> resyncGen = const Value.absent(),
                Value<int?> pushPausedUntil = const Value.absent(),
                Value<String?> pushPauseReason = const Value.absent(),
                Value<bool?> attachmentsEnabled = const Value.absent(),
                Value<int?> attachmentMaxBytes = const Value.absent(),
                Value<bool?> allowVideoUpload = const Value.absent(),
                Value<bool?> sharesEnabled = const Value.absent(),
                Value<bool?> externalImageProxy = const Value.absent(),
                Value<bool?> vaultPasswordReset = const Value.absent(),
                Value<int?> pausedUntil = const Value.absent(),
                Value<int> pollIntervalSec = const Value.absent(),
                Value<int?> metaCheckedAt = const Value.absent(),
                Value<int?> lastSyncedAt = const Value.absent(),
                Value<int?> vaultEpoch = const Value.absent(),
                Value<int> vaultCursor = const Value.absent(),
                Value<int?> vaultResyncGen = const Value.absent(),
                Value<String?> vaultVkId = const Value.absent(),
                Value<String?> zoneMove = const Value.absent(),
                Value<String?> otpId = const Value.absent(),
                Value<bool?> otpCapable = const Value.absent(),
                Value<int?> otpEpoch = const Value.absent(),
                Value<int> otpCursor = const Value.absent(),
                Value<String?> otpAfter = const Value.absent(),
                Value<int?> otpResyncGen = const Value.absent(),
              }) => SyncStateCompanion(
                id: id,
                epoch: epoch,
                cursor: cursor,
                resyncGen: resyncGen,
                pushPausedUntil: pushPausedUntil,
                pushPauseReason: pushPauseReason,
                attachmentsEnabled: attachmentsEnabled,
                attachmentMaxBytes: attachmentMaxBytes,
                allowVideoUpload: allowVideoUpload,
                sharesEnabled: sharesEnabled,
                externalImageProxy: externalImageProxy,
                vaultPasswordReset: vaultPasswordReset,
                pausedUntil: pausedUntil,
                pollIntervalSec: pollIntervalSec,
                metaCheckedAt: metaCheckedAt,
                lastSyncedAt: lastSyncedAt,
                vaultEpoch: vaultEpoch,
                vaultCursor: vaultCursor,
                vaultResyncGen: vaultResyncGen,
                vaultVkId: vaultVkId,
                zoneMove: zoneMove,
                otpId: otpId,
                otpCapable: otpCapable,
                otpEpoch: otpEpoch,
                otpCursor: otpCursor,
                otpAfter: otpAfter,
                otpResyncGen: otpResyncGen,
              ),
          createCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                Value<int?> epoch = const Value.absent(),
                Value<int> cursor = const Value.absent(),
                Value<int?> resyncGen = const Value.absent(),
                Value<int?> pushPausedUntil = const Value.absent(),
                Value<String?> pushPauseReason = const Value.absent(),
                Value<bool?> attachmentsEnabled = const Value.absent(),
                Value<int?> attachmentMaxBytes = const Value.absent(),
                Value<bool?> allowVideoUpload = const Value.absent(),
                Value<bool?> sharesEnabled = const Value.absent(),
                Value<bool?> externalImageProxy = const Value.absent(),
                Value<bool?> vaultPasswordReset = const Value.absent(),
                Value<int?> pausedUntil = const Value.absent(),
                Value<int> pollIntervalSec = const Value.absent(),
                Value<int?> metaCheckedAt = const Value.absent(),
                Value<int?> lastSyncedAt = const Value.absent(),
                Value<int?> vaultEpoch = const Value.absent(),
                Value<int> vaultCursor = const Value.absent(),
                Value<int?> vaultResyncGen = const Value.absent(),
                Value<String?> vaultVkId = const Value.absent(),
                Value<String?> zoneMove = const Value.absent(),
                Value<String?> otpId = const Value.absent(),
                Value<bool?> otpCapable = const Value.absent(),
                Value<int?> otpEpoch = const Value.absent(),
                Value<int> otpCursor = const Value.absent(),
                Value<String?> otpAfter = const Value.absent(),
                Value<int?> otpResyncGen = const Value.absent(),
              }) => SyncStateCompanion.insert(
                id: id,
                epoch: epoch,
                cursor: cursor,
                resyncGen: resyncGen,
                pushPausedUntil: pushPausedUntil,
                pushPauseReason: pushPauseReason,
                attachmentsEnabled: attachmentsEnabled,
                attachmentMaxBytes: attachmentMaxBytes,
                allowVideoUpload: allowVideoUpload,
                sharesEnabled: sharesEnabled,
                externalImageProxy: externalImageProxy,
                vaultPasswordReset: vaultPasswordReset,
                pausedUntil: pausedUntil,
                pollIntervalSec: pollIntervalSec,
                metaCheckedAt: metaCheckedAt,
                lastSyncedAt: lastSyncedAt,
                vaultEpoch: vaultEpoch,
                vaultCursor: vaultCursor,
                vaultResyncGen: vaultResyncGen,
                vaultVkId: vaultVkId,
                zoneMove: zoneMove,
                otpId: otpId,
                otpCapable: otpCapable,
                otpEpoch: otpEpoch,
                otpCursor: otpCursor,
                otpAfter: otpAfter,
                otpResyncGen: otpResyncGen,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$SyncStateTable, SyncStateRow>(table),
                  BaseReferences<_$StoreDatabase, $SyncStateTable, SyncStateRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$SyncStateTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $SyncStateTable,
      SyncStateRow,
      $$SyncStateTableFilterComposer,
      $$SyncStateTableOrderingComposer,
      $$SyncStateTableAnnotationComposer,
      $$SyncStateTableCreateCompanionBuilder,
      $$SyncStateTableUpdateCompanionBuilder,
      (SyncStateRow, BaseReferences<_$StoreDatabase, $SyncStateTable, SyncStateRow>),
      SyncStateRow,
      PrefetchHooks Function()
    >;
typedef $$SyncLeaseTableCreateCompanionBuilder = SyncLeaseCompanion Function({
  Value<int> id,
  Value<String?> owner,
  Value<int> expiresAt,
});
typedef $$SyncLeaseTableUpdateCompanionBuilder = SyncLeaseCompanion Function({
  Value<int> id,
  Value<String?> owner,
  Value<int> expiresAt,
});

class $$SyncLeaseTableFilterComposer extends Composer<_$StoreDatabase, $SyncLeaseTable> {
  $$SyncLeaseTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<int> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get owner =>
      $composableBuilder(column: $table.owner, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get expiresAt =>
      $composableBuilder(column: $table.expiresAt, builder: (column) => ColumnFilters(column));
}

class $$SyncLeaseTableOrderingComposer extends Composer<_$StoreDatabase, $SyncLeaseTable> {
  $$SyncLeaseTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<int> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get owner =>
      $composableBuilder(column: $table.owner, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get expiresAt =>
      $composableBuilder(column: $table.expiresAt, builder: (column) => ColumnOrderings(column));
}

class $$SyncLeaseTableAnnotationComposer extends Composer<_$StoreDatabase, $SyncLeaseTable> {
  $$SyncLeaseTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<int> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get owner => $composableBuilder(column: $table.owner, builder: (column) => column);

  GeneratedColumn<int> get expiresAt => $composableBuilder(column: $table.expiresAt, builder: (column) => column);
}

class $$SyncLeaseTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $SyncLeaseTable,
          SyncLeaseRow,
          $$SyncLeaseTableFilterComposer,
          $$SyncLeaseTableOrderingComposer,
          $$SyncLeaseTableAnnotationComposer,
          $$SyncLeaseTableCreateCompanionBuilder,
          $$SyncLeaseTableUpdateCompanionBuilder,
          (SyncLeaseRow, BaseReferences<_$StoreDatabase, $SyncLeaseTable, SyncLeaseRow>),
          SyncLeaseRow,
          PrefetchHooks Function()
        > {
  $$SyncLeaseTableTableManager(_$StoreDatabase db, $SyncLeaseTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$SyncLeaseTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$SyncLeaseTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$SyncLeaseTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback: ({
            Value<int> id = const Value.absent(),
            Value<String?> owner = const Value.absent(),
            Value<int> expiresAt = const Value.absent(),
          }) => SyncLeaseCompanion(id: id, owner: owner, expiresAt: expiresAt),
          createCompanionCallback: ({
            Value<int> id = const Value.absent(),
            Value<String?> owner = const Value.absent(),
            Value<int> expiresAt = const Value.absent(),
          }) => SyncLeaseCompanion.insert(id: id, owner: owner, expiresAt: expiresAt),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$SyncLeaseTable, SyncLeaseRow>(table),
                  BaseReferences<_$StoreDatabase, $SyncLeaseTable, SyncLeaseRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$SyncLeaseTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $SyncLeaseTable,
      SyncLeaseRow,
      $$SyncLeaseTableFilterComposer,
      $$SyncLeaseTableOrderingComposer,
      $$SyncLeaseTableAnnotationComposer,
      $$SyncLeaseTableCreateCompanionBuilder,
      $$SyncLeaseTableUpdateCompanionBuilder,
      (SyncLeaseRow, BaseReferences<_$StoreDatabase, $SyncLeaseTable, SyncLeaseRow>),
      SyncLeaseRow,
      PrefetchHooks Function()
    >;
typedef $$SyncNoticesTableCreateCompanionBuilder = SyncNoticesCompanion Function({
  Value<int> id,
  required String kind,
  Value<String> entity,
  Value<String> scope,
  Value<String?> entityId,
  required String title,
  Value<String?> code,
  required int createdAt,
  Value<bool> seen,
});
typedef $$SyncNoticesTableUpdateCompanionBuilder = SyncNoticesCompanion Function({
  Value<int> id,
  Value<String> kind,
  Value<String> entity,
  Value<String> scope,
  Value<String?> entityId,
  Value<String> title,
  Value<String?> code,
  Value<int> createdAt,
  Value<bool> seen,
});

class $$SyncNoticesTableFilterComposer extends Composer<_$StoreDatabase, $SyncNoticesTable> {
  $$SyncNoticesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<int> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get kind => $composableBuilder(column: $table.kind, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get entity =>
      $composableBuilder(column: $table.entity, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get scope =>
      $composableBuilder(column: $table.scope, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get entityId =>
      $composableBuilder(column: $table.entityId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get title =>
      $composableBuilder(column: $table.title, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get code => $composableBuilder(column: $table.code, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get seen => $composableBuilder(column: $table.seen, builder: (column) => ColumnFilters(column));
}

class $$SyncNoticesTableOrderingComposer extends Composer<_$StoreDatabase, $SyncNoticesTable> {
  $$SyncNoticesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<int> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get kind =>
      $composableBuilder(column: $table.kind, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get entity =>
      $composableBuilder(column: $table.entity, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get scope =>
      $composableBuilder(column: $table.scope, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get entityId =>
      $composableBuilder(column: $table.entityId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get title =>
      $composableBuilder(column: $table.title, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get code =>
      $composableBuilder(column: $table.code, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get seen =>
      $composableBuilder(column: $table.seen, builder: (column) => ColumnOrderings(column));
}

class $$SyncNoticesTableAnnotationComposer extends Composer<_$StoreDatabase, $SyncNoticesTable> {
  $$SyncNoticesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<int> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get kind => $composableBuilder(column: $table.kind, builder: (column) => column);

  GeneratedColumn<String> get entity => $composableBuilder(column: $table.entity, builder: (column) => column);

  GeneratedColumn<String> get scope => $composableBuilder(column: $table.scope, builder: (column) => column);

  GeneratedColumn<String> get entityId => $composableBuilder(column: $table.entityId, builder: (column) => column);

  GeneratedColumn<String> get title => $composableBuilder(column: $table.title, builder: (column) => column);

  GeneratedColumn<String> get code => $composableBuilder(column: $table.code, builder: (column) => column);

  GeneratedColumn<int> get createdAt => $composableBuilder(column: $table.createdAt, builder: (column) => column);

  GeneratedColumn<bool> get seen => $composableBuilder(column: $table.seen, builder: (column) => column);
}

class $$SyncNoticesTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $SyncNoticesTable,
          SyncNoticeRow,
          $$SyncNoticesTableFilterComposer,
          $$SyncNoticesTableOrderingComposer,
          $$SyncNoticesTableAnnotationComposer,
          $$SyncNoticesTableCreateCompanionBuilder,
          $$SyncNoticesTableUpdateCompanionBuilder,
          (SyncNoticeRow, BaseReferences<_$StoreDatabase, $SyncNoticesTable, SyncNoticeRow>),
          SyncNoticeRow,
          PrefetchHooks Function()
        > {
  $$SyncNoticesTableTableManager(_$StoreDatabase db, $SyncNoticesTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$SyncNoticesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$SyncNoticesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$SyncNoticesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                Value<String> kind = const Value.absent(),
                Value<String> entity = const Value.absent(),
                Value<String> scope = const Value.absent(),
                Value<String?> entityId = const Value.absent(),
                Value<String> title = const Value.absent(),
                Value<String?> code = const Value.absent(),
                Value<int> createdAt = const Value.absent(),
                Value<bool> seen = const Value.absent(),
              }) => SyncNoticesCompanion(
                id: id,
                kind: kind,
                entity: entity,
                scope: scope,
                entityId: entityId,
                title: title,
                code: code,
                createdAt: createdAt,
                seen: seen,
              ),
          createCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                required String kind,
                Value<String> entity = const Value.absent(),
                Value<String> scope = const Value.absent(),
                Value<String?> entityId = const Value.absent(),
                required String title,
                Value<String?> code = const Value.absent(),
                required int createdAt,
                Value<bool> seen = const Value.absent(),
              }) => SyncNoticesCompanion.insert(
                id: id,
                kind: kind,
                entity: entity,
                scope: scope,
                entityId: entityId,
                title: title,
                code: code,
                createdAt: createdAt,
                seen: seen,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$SyncNoticesTable, SyncNoticeRow>(table),
                  BaseReferences<_$StoreDatabase, $SyncNoticesTable, SyncNoticeRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$SyncNoticesTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $SyncNoticesTable,
      SyncNoticeRow,
      $$SyncNoticesTableFilterComposer,
      $$SyncNoticesTableOrderingComposer,
      $$SyncNoticesTableAnnotationComposer,
      $$SyncNoticesTableCreateCompanionBuilder,
      $$SyncNoticesTableUpdateCompanionBuilder,
      (SyncNoticeRow, BaseReferences<_$StoreDatabase, $SyncNoticesTable, SyncNoticeRow>),
      SyncNoticeRow,
      PrefetchHooks Function()
    >;
typedef $$UploadsTableCreateCompanionBuilder = UploadsCompanion Function({
  required String id,
  Value<String> scope,
  Value<String?> noteId,
  required String name,
  required String mime,
  required String kind,
  required int size,
  Value<String?> sha256,
  Value<int?> width,
  Value<int?> height,
  Value<int?> durationMs,
  Value<int> thumbSize,
  Value<String?> metaEnc,
  Value<String?> wrappedDek,
  Value<String?> noncePrefix,
  Value<int> attempts,
  Value<String?> lastError,
  required int createdAt,
  Value<int> rowid,
});
typedef $$UploadsTableUpdateCompanionBuilder = UploadsCompanion Function({
  Value<String> id,
  Value<String> scope,
  Value<String?> noteId,
  Value<String> name,
  Value<String> mime,
  Value<String> kind,
  Value<int> size,
  Value<String?> sha256,
  Value<int?> width,
  Value<int?> height,
  Value<int?> durationMs,
  Value<int> thumbSize,
  Value<String?> metaEnc,
  Value<String?> wrappedDek,
  Value<String?> noncePrefix,
  Value<int> attempts,
  Value<String?> lastError,
  Value<int> createdAt,
  Value<int> rowid,
});

class $$UploadsTableFilterComposer extends Composer<_$StoreDatabase, $UploadsTable> {
  $$UploadsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get scope =>
      $composableBuilder(column: $table.scope, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get noteId =>
      $composableBuilder(column: $table.noteId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get name => $composableBuilder(column: $table.name, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get mime => $composableBuilder(column: $table.mime, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get kind => $composableBuilder(column: $table.kind, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get size => $composableBuilder(column: $table.size, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get sha256 =>
      $composableBuilder(column: $table.sha256, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get width => $composableBuilder(column: $table.width, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get height =>
      $composableBuilder(column: $table.height, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get durationMs =>
      $composableBuilder(column: $table.durationMs, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get thumbSize =>
      $composableBuilder(column: $table.thumbSize, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get metaEnc =>
      $composableBuilder(column: $table.metaEnc, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get wrappedDek =>
      $composableBuilder(column: $table.wrappedDek, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get noncePrefix =>
      $composableBuilder(column: $table.noncePrefix, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get attempts =>
      $composableBuilder(column: $table.attempts, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get lastError =>
      $composableBuilder(column: $table.lastError, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnFilters(column));
}

class $$UploadsTableOrderingComposer extends Composer<_$StoreDatabase, $UploadsTable> {
  $$UploadsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get scope =>
      $composableBuilder(column: $table.scope, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get noteId =>
      $composableBuilder(column: $table.noteId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get mime =>
      $composableBuilder(column: $table.mime, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get kind =>
      $composableBuilder(column: $table.kind, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get size =>
      $composableBuilder(column: $table.size, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get sha256 =>
      $composableBuilder(column: $table.sha256, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get width =>
      $composableBuilder(column: $table.width, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get height =>
      $composableBuilder(column: $table.height, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get durationMs =>
      $composableBuilder(column: $table.durationMs, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get thumbSize =>
      $composableBuilder(column: $table.thumbSize, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get metaEnc =>
      $composableBuilder(column: $table.metaEnc, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get wrappedDek =>
      $composableBuilder(column: $table.wrappedDek, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get noncePrefix =>
      $composableBuilder(column: $table.noncePrefix, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get attempts =>
      $composableBuilder(column: $table.attempts, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get lastError =>
      $composableBuilder(column: $table.lastError, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnOrderings(column));
}

class $$UploadsTableAnnotationComposer extends Composer<_$StoreDatabase, $UploadsTable> {
  $$UploadsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get scope => $composableBuilder(column: $table.scope, builder: (column) => column);

  GeneratedColumn<String> get noteId => $composableBuilder(column: $table.noteId, builder: (column) => column);

  GeneratedColumn<String> get name => $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<String> get mime => $composableBuilder(column: $table.mime, builder: (column) => column);

  GeneratedColumn<String> get kind => $composableBuilder(column: $table.kind, builder: (column) => column);

  GeneratedColumn<int> get size => $composableBuilder(column: $table.size, builder: (column) => column);

  GeneratedColumn<String> get sha256 => $composableBuilder(column: $table.sha256, builder: (column) => column);

  GeneratedColumn<int> get width => $composableBuilder(column: $table.width, builder: (column) => column);

  GeneratedColumn<int> get height => $composableBuilder(column: $table.height, builder: (column) => column);

  GeneratedColumn<int> get durationMs => $composableBuilder(column: $table.durationMs, builder: (column) => column);

  GeneratedColumn<int> get thumbSize => $composableBuilder(column: $table.thumbSize, builder: (column) => column);

  GeneratedColumn<String> get metaEnc => $composableBuilder(column: $table.metaEnc, builder: (column) => column);

  GeneratedColumn<String> get wrappedDek => $composableBuilder(column: $table.wrappedDek, builder: (column) => column);

  GeneratedColumn<String> get noncePrefix =>
      $composableBuilder(column: $table.noncePrefix, builder: (column) => column);

  GeneratedColumn<int> get attempts => $composableBuilder(column: $table.attempts, builder: (column) => column);

  GeneratedColumn<String> get lastError => $composableBuilder(column: $table.lastError, builder: (column) => column);

  GeneratedColumn<int> get createdAt => $composableBuilder(column: $table.createdAt, builder: (column) => column);
}

class $$UploadsTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $UploadsTable,
          UploadRow,
          $$UploadsTableFilterComposer,
          $$UploadsTableOrderingComposer,
          $$UploadsTableAnnotationComposer,
          $$UploadsTableCreateCompanionBuilder,
          $$UploadsTableUpdateCompanionBuilder,
          (UploadRow, BaseReferences<_$StoreDatabase, $UploadsTable, UploadRow>),
          UploadRow,
          PrefetchHooks Function()
        > {
  $$UploadsTableTableManager(_$StoreDatabase db, $UploadsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$UploadsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$UploadsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$UploadsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> scope = const Value.absent(),
                Value<String?> noteId = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<String> mime = const Value.absent(),
                Value<String> kind = const Value.absent(),
                Value<int> size = const Value.absent(),
                Value<String?> sha256 = const Value.absent(),
                Value<int?> width = const Value.absent(),
                Value<int?> height = const Value.absent(),
                Value<int?> durationMs = const Value.absent(),
                Value<int> thumbSize = const Value.absent(),
                Value<String?> metaEnc = const Value.absent(),
                Value<String?> wrappedDek = const Value.absent(),
                Value<String?> noncePrefix = const Value.absent(),
                Value<int> attempts = const Value.absent(),
                Value<String?> lastError = const Value.absent(),
                Value<int> createdAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => UploadsCompanion(
                id: id,
                scope: scope,
                noteId: noteId,
                name: name,
                mime: mime,
                kind: kind,
                size: size,
                sha256: sha256,
                width: width,
                height: height,
                durationMs: durationMs,
                thumbSize: thumbSize,
                metaEnc: metaEnc,
                wrappedDek: wrappedDek,
                noncePrefix: noncePrefix,
                attempts: attempts,
                lastError: lastError,
                createdAt: createdAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                Value<String> scope = const Value.absent(),
                Value<String?> noteId = const Value.absent(),
                required String name,
                required String mime,
                required String kind,
                required int size,
                Value<String?> sha256 = const Value.absent(),
                Value<int?> width = const Value.absent(),
                Value<int?> height = const Value.absent(),
                Value<int?> durationMs = const Value.absent(),
                Value<int> thumbSize = const Value.absent(),
                Value<String?> metaEnc = const Value.absent(),
                Value<String?> wrappedDek = const Value.absent(),
                Value<String?> noncePrefix = const Value.absent(),
                Value<int> attempts = const Value.absent(),
                Value<String?> lastError = const Value.absent(),
                required int createdAt,
                Value<int> rowid = const Value.absent(),
              }) => UploadsCompanion.insert(
                id: id,
                scope: scope,
                noteId: noteId,
                name: name,
                mime: mime,
                kind: kind,
                size: size,
                sha256: sha256,
                width: width,
                height: height,
                durationMs: durationMs,
                thumbSize: thumbSize,
                metaEnc: metaEnc,
                wrappedDek: wrappedDek,
                noncePrefix: noncePrefix,
                attempts: attempts,
                lastError: lastError,
                createdAt: createdAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$UploadsTable, UploadRow>(table),
                  BaseReferences<_$StoreDatabase, $UploadsTable, UploadRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$UploadsTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $UploadsTable,
      UploadRow,
      $$UploadsTableFilterComposer,
      $$UploadsTableOrderingComposer,
      $$UploadsTableAnnotationComposer,
      $$UploadsTableCreateCompanionBuilder,
      $$UploadsTableUpdateCompanionBuilder,
      (UploadRow, BaseReferences<_$StoreDatabase, $UploadsTable, UploadRow>),
      UploadRow,
      PrefetchHooks Function()
    >;
typedef $$AttachmentCacheTableCreateCompanionBuilder = AttachmentCacheCompanion Function({
  required String id,
  required String variant,
  required int size,
  required int lastUsedAt,
  Value<bool> pinned,
  Value<String> scope,
  Value<Uint8List?> fileKey,
  Value<Uint8List?> noncePrefix,
  Value<int> rowid,
});
typedef $$AttachmentCacheTableUpdateCompanionBuilder = AttachmentCacheCompanion Function({
  Value<String> id,
  Value<String> variant,
  Value<int> size,
  Value<int> lastUsedAt,
  Value<bool> pinned,
  Value<String> scope,
  Value<Uint8List?> fileKey,
  Value<Uint8List?> noncePrefix,
  Value<int> rowid,
});

class $$AttachmentCacheTableFilterComposer extends Composer<_$StoreDatabase, $AttachmentCacheTable> {
  $$AttachmentCacheTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get variant =>
      $composableBuilder(column: $table.variant, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get size => $composableBuilder(column: $table.size, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get lastUsedAt =>
      $composableBuilder(column: $table.lastUsedAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get pinned =>
      $composableBuilder(column: $table.pinned, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get scope =>
      $composableBuilder(column: $table.scope, builder: (column) => ColumnFilters(column));

  ColumnFilters<Uint8List> get fileKey =>
      $composableBuilder(column: $table.fileKey, builder: (column) => ColumnFilters(column));

  ColumnFilters<Uint8List> get noncePrefix =>
      $composableBuilder(column: $table.noncePrefix, builder: (column) => ColumnFilters(column));
}

class $$AttachmentCacheTableOrderingComposer extends Composer<_$StoreDatabase, $AttachmentCacheTable> {
  $$AttachmentCacheTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get variant =>
      $composableBuilder(column: $table.variant, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get size =>
      $composableBuilder(column: $table.size, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get lastUsedAt =>
      $composableBuilder(column: $table.lastUsedAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get pinned =>
      $composableBuilder(column: $table.pinned, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get scope =>
      $composableBuilder(column: $table.scope, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<Uint8List> get fileKey =>
      $composableBuilder(column: $table.fileKey, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<Uint8List> get noncePrefix =>
      $composableBuilder(column: $table.noncePrefix, builder: (column) => ColumnOrderings(column));
}

class $$AttachmentCacheTableAnnotationComposer extends Composer<_$StoreDatabase, $AttachmentCacheTable> {
  $$AttachmentCacheTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get variant => $composableBuilder(column: $table.variant, builder: (column) => column);

  GeneratedColumn<int> get size => $composableBuilder(column: $table.size, builder: (column) => column);

  GeneratedColumn<int> get lastUsedAt => $composableBuilder(column: $table.lastUsedAt, builder: (column) => column);

  GeneratedColumn<bool> get pinned => $composableBuilder(column: $table.pinned, builder: (column) => column);

  GeneratedColumn<String> get scope => $composableBuilder(column: $table.scope, builder: (column) => column);

  GeneratedColumn<Uint8List> get fileKey => $composableBuilder(column: $table.fileKey, builder: (column) => column);

  GeneratedColumn<Uint8List> get noncePrefix =>
      $composableBuilder(column: $table.noncePrefix, builder: (column) => column);
}

class $$AttachmentCacheTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $AttachmentCacheTable,
          CachedFileRow,
          $$AttachmentCacheTableFilterComposer,
          $$AttachmentCacheTableOrderingComposer,
          $$AttachmentCacheTableAnnotationComposer,
          $$AttachmentCacheTableCreateCompanionBuilder,
          $$AttachmentCacheTableUpdateCompanionBuilder,
          (CachedFileRow, BaseReferences<_$StoreDatabase, $AttachmentCacheTable, CachedFileRow>),
          CachedFileRow,
          PrefetchHooks Function()
        > {
  $$AttachmentCacheTableTableManager(_$StoreDatabase db, $AttachmentCacheTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$AttachmentCacheTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$AttachmentCacheTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$AttachmentCacheTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> variant = const Value.absent(),
                Value<int> size = const Value.absent(),
                Value<int> lastUsedAt = const Value.absent(),
                Value<bool> pinned = const Value.absent(),
                Value<String> scope = const Value.absent(),
                Value<Uint8List?> fileKey = const Value.absent(),
                Value<Uint8List?> noncePrefix = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => AttachmentCacheCompanion(
                id: id,
                variant: variant,
                size: size,
                lastUsedAt: lastUsedAt,
                pinned: pinned,
                scope: scope,
                fileKey: fileKey,
                noncePrefix: noncePrefix,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String variant,
                required int size,
                required int lastUsedAt,
                Value<bool> pinned = const Value.absent(),
                Value<String> scope = const Value.absent(),
                Value<Uint8List?> fileKey = const Value.absent(),
                Value<Uint8List?> noncePrefix = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => AttachmentCacheCompanion.insert(
                id: id,
                variant: variant,
                size: size,
                lastUsedAt: lastUsedAt,
                pinned: pinned,
                scope: scope,
                fileKey: fileKey,
                noncePrefix: noncePrefix,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$AttachmentCacheTable, CachedFileRow>(table),
                  BaseReferences<_$StoreDatabase, $AttachmentCacheTable, CachedFileRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$AttachmentCacheTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $AttachmentCacheTable,
      CachedFileRow,
      $$AttachmentCacheTableFilterComposer,
      $$AttachmentCacheTableOrderingComposer,
      $$AttachmentCacheTableAnnotationComposer,
      $$AttachmentCacheTableCreateCompanionBuilder,
      $$AttachmentCacheTableUpdateCompanionBuilder,
      (CachedFileRow, BaseReferences<_$StoreDatabase, $AttachmentCacheTable, CachedFileRow>),
      CachedFileRow,
      PrefetchHooks Function()
    >;
typedef $$ShareLinksTableCreateCompanionBuilder = ShareLinksCompanion Function({
  required String id,
  required String noteId,
  required String url,
  required int expiresAt,
  required int createdAt,
  Value<int> rowid,
});
typedef $$ShareLinksTableUpdateCompanionBuilder = ShareLinksCompanion Function({
  Value<String> id,
  Value<String> noteId,
  Value<String> url,
  Value<int> expiresAt,
  Value<int> createdAt,
  Value<int> rowid,
});

class $$ShareLinksTableFilterComposer extends Composer<_$StoreDatabase, $ShareLinksTable> {
  $$ShareLinksTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get noteId =>
      $composableBuilder(column: $table.noteId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get url => $composableBuilder(column: $table.url, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get expiresAt =>
      $composableBuilder(column: $table.expiresAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnFilters(column));
}

class $$ShareLinksTableOrderingComposer extends Composer<_$StoreDatabase, $ShareLinksTable> {
  $$ShareLinksTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get noteId =>
      $composableBuilder(column: $table.noteId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get url =>
      $composableBuilder(column: $table.url, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get expiresAt =>
      $composableBuilder(column: $table.expiresAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnOrderings(column));
}

class $$ShareLinksTableAnnotationComposer extends Composer<_$StoreDatabase, $ShareLinksTable> {
  $$ShareLinksTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get noteId => $composableBuilder(column: $table.noteId, builder: (column) => column);

  GeneratedColumn<String> get url => $composableBuilder(column: $table.url, builder: (column) => column);

  GeneratedColumn<int> get expiresAt => $composableBuilder(column: $table.expiresAt, builder: (column) => column);

  GeneratedColumn<int> get createdAt => $composableBuilder(column: $table.createdAt, builder: (column) => column);
}

class $$ShareLinksTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $ShareLinksTable,
          ShareLinkRow,
          $$ShareLinksTableFilterComposer,
          $$ShareLinksTableOrderingComposer,
          $$ShareLinksTableAnnotationComposer,
          $$ShareLinksTableCreateCompanionBuilder,
          $$ShareLinksTableUpdateCompanionBuilder,
          (ShareLinkRow, BaseReferences<_$StoreDatabase, $ShareLinksTable, ShareLinkRow>),
          ShareLinkRow,
          PrefetchHooks Function()
        > {
  $$ShareLinksTableTableManager(_$StoreDatabase db, $ShareLinksTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$ShareLinksTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$ShareLinksTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$ShareLinksTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> noteId = const Value.absent(),
                Value<String> url = const Value.absent(),
                Value<int> expiresAt = const Value.absent(),
                Value<int> createdAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ShareLinksCompanion(
                id: id,
                noteId: noteId,
                url: url,
                expiresAt: expiresAt,
                createdAt: createdAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String noteId,
                required String url,
                required int expiresAt,
                required int createdAt,
                Value<int> rowid = const Value.absent(),
              }) => ShareLinksCompanion.insert(
                id: id,
                noteId: noteId,
                url: url,
                expiresAt: expiresAt,
                createdAt: createdAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$ShareLinksTable, ShareLinkRow>(table),
                  BaseReferences<_$StoreDatabase, $ShareLinksTable, ShareLinkRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ShareLinksTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $ShareLinksTable,
      ShareLinkRow,
      $$ShareLinksTableFilterComposer,
      $$ShareLinksTableOrderingComposer,
      $$ShareLinksTableAnnotationComposer,
      $$ShareLinksTableCreateCompanionBuilder,
      $$ShareLinksTableUpdateCompanionBuilder,
      (ShareLinkRow, BaseReferences<_$StoreDatabase, $ShareLinksTable, ShareLinkRow>),
      ShareLinkRow,
      PrefetchHooks Function()
    >;
typedef $$VaultFoldersTableCreateCompanionBuilder = VaultFoldersCompanion Function({
  required String id,
  Value<String?> parentId,
  required String metaEnc,
  required String wrappedDek,
  required String sortKey,
  required int createdAt,
  required int updatedAt,
  Value<int?> deletedAt,
  Value<int> changeSeq,
  Value<String?> server,
  Value<int> seenGen,
  Value<int> rowid,
});
typedef $$VaultFoldersTableUpdateCompanionBuilder = VaultFoldersCompanion Function({
  Value<String> id,
  Value<String?> parentId,
  Value<String> metaEnc,
  Value<String> wrappedDek,
  Value<String> sortKey,
  Value<int> createdAt,
  Value<int> updatedAt,
  Value<int?> deletedAt,
  Value<int> changeSeq,
  Value<String?> server,
  Value<int> seenGen,
  Value<int> rowid,
});

class $$VaultFoldersTableFilterComposer extends Composer<_$StoreDatabase, $VaultFoldersTable> {
  $$VaultFoldersTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get parentId =>
      $composableBuilder(column: $table.parentId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get metaEnc =>
      $composableBuilder(column: $table.metaEnc, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get wrappedDek =>
      $composableBuilder(column: $table.wrappedDek, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get sortKey =>
      $composableBuilder(column: $table.sortKey, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get deletedAt =>
      $composableBuilder(column: $table.deletedAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get server =>
      $composableBuilder(column: $table.server, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnFilters(column));
}

class $$VaultFoldersTableOrderingComposer extends Composer<_$StoreDatabase, $VaultFoldersTable> {
  $$VaultFoldersTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get parentId =>
      $composableBuilder(column: $table.parentId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get metaEnc =>
      $composableBuilder(column: $table.metaEnc, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get wrappedDek =>
      $composableBuilder(column: $table.wrappedDek, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get sortKey =>
      $composableBuilder(column: $table.sortKey, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get deletedAt =>
      $composableBuilder(column: $table.deletedAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get server =>
      $composableBuilder(column: $table.server, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnOrderings(column));
}

class $$VaultFoldersTableAnnotationComposer extends Composer<_$StoreDatabase, $VaultFoldersTable> {
  $$VaultFoldersTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get parentId => $composableBuilder(column: $table.parentId, builder: (column) => column);

  GeneratedColumn<String> get metaEnc => $composableBuilder(column: $table.metaEnc, builder: (column) => column);

  GeneratedColumn<String> get wrappedDek => $composableBuilder(column: $table.wrappedDek, builder: (column) => column);

  GeneratedColumn<String> get sortKey => $composableBuilder(column: $table.sortKey, builder: (column) => column);

  GeneratedColumn<int> get createdAt => $composableBuilder(column: $table.createdAt, builder: (column) => column);

  GeneratedColumn<int> get updatedAt => $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get deletedAt => $composableBuilder(column: $table.deletedAt, builder: (column) => column);

  GeneratedColumn<int> get changeSeq => $composableBuilder(column: $table.changeSeq, builder: (column) => column);

  GeneratedColumn<String> get server => $composableBuilder(column: $table.server, builder: (column) => column);

  GeneratedColumn<int> get seenGen => $composableBuilder(column: $table.seenGen, builder: (column) => column);
}

class $$VaultFoldersTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $VaultFoldersTable,
          VaultFolderRow,
          $$VaultFoldersTableFilterComposer,
          $$VaultFoldersTableOrderingComposer,
          $$VaultFoldersTableAnnotationComposer,
          $$VaultFoldersTableCreateCompanionBuilder,
          $$VaultFoldersTableUpdateCompanionBuilder,
          (VaultFolderRow, BaseReferences<_$StoreDatabase, $VaultFoldersTable, VaultFolderRow>),
          VaultFolderRow,
          PrefetchHooks Function()
        > {
  $$VaultFoldersTableTableManager(_$StoreDatabase db, $VaultFoldersTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$VaultFoldersTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$VaultFoldersTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$VaultFoldersTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String?> parentId = const Value.absent(),
                Value<String> metaEnc = const Value.absent(),
                Value<String> wrappedDek = const Value.absent(),
                Value<String> sortKey = const Value.absent(),
                Value<int> createdAt = const Value.absent(),
                Value<int> updatedAt = const Value.absent(),
                Value<int?> deletedAt = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<String?> server = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VaultFoldersCompanion(
                id: id,
                parentId: parentId,
                metaEnc: metaEnc,
                wrappedDek: wrappedDek,
                sortKey: sortKey,
                createdAt: createdAt,
                updatedAt: updatedAt,
                deletedAt: deletedAt,
                changeSeq: changeSeq,
                server: server,
                seenGen: seenGen,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                Value<String?> parentId = const Value.absent(),
                required String metaEnc,
                required String wrappedDek,
                required String sortKey,
                required int createdAt,
                required int updatedAt,
                Value<int?> deletedAt = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<String?> server = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VaultFoldersCompanion.insert(
                id: id,
                parentId: parentId,
                metaEnc: metaEnc,
                wrappedDek: wrappedDek,
                sortKey: sortKey,
                createdAt: createdAt,
                updatedAt: updatedAt,
                deletedAt: deletedAt,
                changeSeq: changeSeq,
                server: server,
                seenGen: seenGen,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$VaultFoldersTable, VaultFolderRow>(table),
                  BaseReferences<_$StoreDatabase, $VaultFoldersTable, VaultFolderRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$VaultFoldersTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $VaultFoldersTable,
      VaultFolderRow,
      $$VaultFoldersTableFilterComposer,
      $$VaultFoldersTableOrderingComposer,
      $$VaultFoldersTableAnnotationComposer,
      $$VaultFoldersTableCreateCompanionBuilder,
      $$VaultFoldersTableUpdateCompanionBuilder,
      (VaultFolderRow, BaseReferences<_$StoreDatabase, $VaultFoldersTable, VaultFolderRow>),
      VaultFolderRow,
      PrefetchHooks Function()
    >;
typedef $$VaultNotesTableCreateCompanionBuilder = VaultNotesCompanion Function({
  required String id,
  Value<String?> folderId,
  required String metaEnc,
  required String wrappedDek,
  required String format,
  required bool pinned,
  required int schemaVersion,
  Value<int> contentVersion,
  Value<int> contentSize,
  required int createdAt,
  required int updatedAt,
  Value<int?> deletedAt,
  Value<int> changeSeq,
  Value<String?> server,
  Value<int> seenGen,
  Value<int> rowid,
});
typedef $$VaultNotesTableUpdateCompanionBuilder = VaultNotesCompanion Function({
  Value<String> id,
  Value<String?> folderId,
  Value<String> metaEnc,
  Value<String> wrappedDek,
  Value<String> format,
  Value<bool> pinned,
  Value<int> schemaVersion,
  Value<int> contentVersion,
  Value<int> contentSize,
  Value<int> createdAt,
  Value<int> updatedAt,
  Value<int?> deletedAt,
  Value<int> changeSeq,
  Value<String?> server,
  Value<int> seenGen,
  Value<int> rowid,
});

class $$VaultNotesTableFilterComposer extends Composer<_$StoreDatabase, $VaultNotesTable> {
  $$VaultNotesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get folderId =>
      $composableBuilder(column: $table.folderId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get metaEnc =>
      $composableBuilder(column: $table.metaEnc, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get wrappedDek =>
      $composableBuilder(column: $table.wrappedDek, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get format =>
      $composableBuilder(column: $table.format, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get pinned =>
      $composableBuilder(column: $table.pinned, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get contentVersion =>
      $composableBuilder(column: $table.contentVersion, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get contentSize =>
      $composableBuilder(column: $table.contentSize, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get deletedAt =>
      $composableBuilder(column: $table.deletedAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get server =>
      $composableBuilder(column: $table.server, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnFilters(column));
}

class $$VaultNotesTableOrderingComposer extends Composer<_$StoreDatabase, $VaultNotesTable> {
  $$VaultNotesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get folderId =>
      $composableBuilder(column: $table.folderId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get metaEnc =>
      $composableBuilder(column: $table.metaEnc, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get wrappedDek =>
      $composableBuilder(column: $table.wrappedDek, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get format =>
      $composableBuilder(column: $table.format, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get pinned =>
      $composableBuilder(column: $table.pinned, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get contentVersion =>
      $composableBuilder(column: $table.contentVersion, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get contentSize =>
      $composableBuilder(column: $table.contentSize, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get deletedAt =>
      $composableBuilder(column: $table.deletedAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get server =>
      $composableBuilder(column: $table.server, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnOrderings(column));
}

class $$VaultNotesTableAnnotationComposer extends Composer<_$StoreDatabase, $VaultNotesTable> {
  $$VaultNotesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get folderId => $composableBuilder(column: $table.folderId, builder: (column) => column);

  GeneratedColumn<String> get metaEnc => $composableBuilder(column: $table.metaEnc, builder: (column) => column);

  GeneratedColumn<String> get wrappedDek => $composableBuilder(column: $table.wrappedDek, builder: (column) => column);

  GeneratedColumn<String> get format => $composableBuilder(column: $table.format, builder: (column) => column);

  GeneratedColumn<bool> get pinned => $composableBuilder(column: $table.pinned, builder: (column) => column);

  GeneratedColumn<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => column);

  GeneratedColumn<int> get contentVersion =>
      $composableBuilder(column: $table.contentVersion, builder: (column) => column);

  GeneratedColumn<int> get contentSize => $composableBuilder(column: $table.contentSize, builder: (column) => column);

  GeneratedColumn<int> get createdAt => $composableBuilder(column: $table.createdAt, builder: (column) => column);

  GeneratedColumn<int> get updatedAt => $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get deletedAt => $composableBuilder(column: $table.deletedAt, builder: (column) => column);

  GeneratedColumn<int> get changeSeq => $composableBuilder(column: $table.changeSeq, builder: (column) => column);

  GeneratedColumn<String> get server => $composableBuilder(column: $table.server, builder: (column) => column);

  GeneratedColumn<int> get seenGen => $composableBuilder(column: $table.seenGen, builder: (column) => column);
}

class $$VaultNotesTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $VaultNotesTable,
          VaultNoteRow,
          $$VaultNotesTableFilterComposer,
          $$VaultNotesTableOrderingComposer,
          $$VaultNotesTableAnnotationComposer,
          $$VaultNotesTableCreateCompanionBuilder,
          $$VaultNotesTableUpdateCompanionBuilder,
          (VaultNoteRow, BaseReferences<_$StoreDatabase, $VaultNotesTable, VaultNoteRow>),
          VaultNoteRow,
          PrefetchHooks Function()
        > {
  $$VaultNotesTableTableManager(_$StoreDatabase db, $VaultNotesTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$VaultNotesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$VaultNotesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$VaultNotesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String?> folderId = const Value.absent(),
                Value<String> metaEnc = const Value.absent(),
                Value<String> wrappedDek = const Value.absent(),
                Value<String> format = const Value.absent(),
                Value<bool> pinned = const Value.absent(),
                Value<int> schemaVersion = const Value.absent(),
                Value<int> contentVersion = const Value.absent(),
                Value<int> contentSize = const Value.absent(),
                Value<int> createdAt = const Value.absent(),
                Value<int> updatedAt = const Value.absent(),
                Value<int?> deletedAt = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<String?> server = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VaultNotesCompanion(
                id: id,
                folderId: folderId,
                metaEnc: metaEnc,
                wrappedDek: wrappedDek,
                format: format,
                pinned: pinned,
                schemaVersion: schemaVersion,
                contentVersion: contentVersion,
                contentSize: contentSize,
                createdAt: createdAt,
                updatedAt: updatedAt,
                deletedAt: deletedAt,
                changeSeq: changeSeq,
                server: server,
                seenGen: seenGen,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                Value<String?> folderId = const Value.absent(),
                required String metaEnc,
                required String wrappedDek,
                required String format,
                required bool pinned,
                required int schemaVersion,
                Value<int> contentVersion = const Value.absent(),
                Value<int> contentSize = const Value.absent(),
                required int createdAt,
                required int updatedAt,
                Value<int?> deletedAt = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<String?> server = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VaultNotesCompanion.insert(
                id: id,
                folderId: folderId,
                metaEnc: metaEnc,
                wrappedDek: wrappedDek,
                format: format,
                pinned: pinned,
                schemaVersion: schemaVersion,
                contentVersion: contentVersion,
                contentSize: contentSize,
                createdAt: createdAt,
                updatedAt: updatedAt,
                deletedAt: deletedAt,
                changeSeq: changeSeq,
                server: server,
                seenGen: seenGen,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$VaultNotesTable, VaultNoteRow>(table),
                  BaseReferences<_$StoreDatabase, $VaultNotesTable, VaultNoteRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$VaultNotesTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $VaultNotesTable,
      VaultNoteRow,
      $$VaultNotesTableFilterComposer,
      $$VaultNotesTableOrderingComposer,
      $$VaultNotesTableAnnotationComposer,
      $$VaultNotesTableCreateCompanionBuilder,
      $$VaultNotesTableUpdateCompanionBuilder,
      (VaultNoteRow, BaseReferences<_$StoreDatabase, $VaultNotesTable, VaultNoteRow>),
      VaultNoteRow,
      PrefetchHooks Function()
    >;
typedef $$VaultContentsTableCreateCompanionBuilder = VaultContentsCompanion Function({
  required String noteId,
  required String format,
  required String contentEnc,
  required int revision,
  required int schemaVersion,
  required int baseVersion,
  Value<String?> attachmentIds,
  Value<int> rowid,
});
typedef $$VaultContentsTableUpdateCompanionBuilder = VaultContentsCompanion Function({
  Value<String> noteId,
  Value<String> format,
  Value<String> contentEnc,
  Value<int> revision,
  Value<int> schemaVersion,
  Value<int> baseVersion,
  Value<String?> attachmentIds,
  Value<int> rowid,
});

class $$VaultContentsTableFilterComposer extends Composer<_$StoreDatabase, $VaultContentsTable> {
  $$VaultContentsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get noteId =>
      $composableBuilder(column: $table.noteId, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get format =>
      $composableBuilder(column: $table.format, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get contentEnc =>
      $composableBuilder(column: $table.contentEnc, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get revision =>
      $composableBuilder(column: $table.revision, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get baseVersion =>
      $composableBuilder(column: $table.baseVersion, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get attachmentIds =>
      $composableBuilder(column: $table.attachmentIds, builder: (column) => ColumnFilters(column));
}

class $$VaultContentsTableOrderingComposer extends Composer<_$StoreDatabase, $VaultContentsTable> {
  $$VaultContentsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get noteId =>
      $composableBuilder(column: $table.noteId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get format =>
      $composableBuilder(column: $table.format, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get contentEnc =>
      $composableBuilder(column: $table.contentEnc, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get revision =>
      $composableBuilder(column: $table.revision, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get baseVersion =>
      $composableBuilder(column: $table.baseVersion, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get attachmentIds =>
      $composableBuilder(column: $table.attachmentIds, builder: (column) => ColumnOrderings(column));
}

class $$VaultContentsTableAnnotationComposer extends Composer<_$StoreDatabase, $VaultContentsTable> {
  $$VaultContentsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get noteId => $composableBuilder(column: $table.noteId, builder: (column) => column);

  GeneratedColumn<String> get format => $composableBuilder(column: $table.format, builder: (column) => column);

  GeneratedColumn<String> get contentEnc => $composableBuilder(column: $table.contentEnc, builder: (column) => column);

  GeneratedColumn<int> get revision => $composableBuilder(column: $table.revision, builder: (column) => column);

  GeneratedColumn<int> get schemaVersion =>
      $composableBuilder(column: $table.schemaVersion, builder: (column) => column);

  GeneratedColumn<int> get baseVersion => $composableBuilder(column: $table.baseVersion, builder: (column) => column);

  GeneratedColumn<String> get attachmentIds =>
      $composableBuilder(column: $table.attachmentIds, builder: (column) => column);
}

class $$VaultContentsTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $VaultContentsTable,
          VaultContentRow,
          $$VaultContentsTableFilterComposer,
          $$VaultContentsTableOrderingComposer,
          $$VaultContentsTableAnnotationComposer,
          $$VaultContentsTableCreateCompanionBuilder,
          $$VaultContentsTableUpdateCompanionBuilder,
          (VaultContentRow, BaseReferences<_$StoreDatabase, $VaultContentsTable, VaultContentRow>),
          VaultContentRow,
          PrefetchHooks Function()
        > {
  $$VaultContentsTableTableManager(_$StoreDatabase db, $VaultContentsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$VaultContentsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$VaultContentsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$VaultContentsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> noteId = const Value.absent(),
                Value<String> format = const Value.absent(),
                Value<String> contentEnc = const Value.absent(),
                Value<int> revision = const Value.absent(),
                Value<int> schemaVersion = const Value.absent(),
                Value<int> baseVersion = const Value.absent(),
                Value<String?> attachmentIds = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VaultContentsCompanion(
                noteId: noteId,
                format: format,
                contentEnc: contentEnc,
                revision: revision,
                schemaVersion: schemaVersion,
                baseVersion: baseVersion,
                attachmentIds: attachmentIds,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String noteId,
                required String format,
                required String contentEnc,
                required int revision,
                required int schemaVersion,
                required int baseVersion,
                Value<String?> attachmentIds = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VaultContentsCompanion.insert(
                noteId: noteId,
                format: format,
                contentEnc: contentEnc,
                revision: revision,
                schemaVersion: schemaVersion,
                baseVersion: baseVersion,
                attachmentIds: attachmentIds,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$VaultContentsTable, VaultContentRow>(table),
                  BaseReferences<_$StoreDatabase, $VaultContentsTable, VaultContentRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$VaultContentsTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $VaultContentsTable,
      VaultContentRow,
      $$VaultContentsTableFilterComposer,
      $$VaultContentsTableOrderingComposer,
      $$VaultContentsTableAnnotationComposer,
      $$VaultContentsTableCreateCompanionBuilder,
      $$VaultContentsTableUpdateCompanionBuilder,
      (VaultContentRow, BaseReferences<_$StoreDatabase, $VaultContentsTable, VaultContentRow>),
      VaultContentRow,
      PrefetchHooks Function()
    >;
typedef $$VaultAttachmentsTableCreateCompanionBuilder = VaultAttachmentsCompanion Function({
  required String id,
  required String status,
  required int size,
  required String metaEnc,
  required String wrappedDek,
  required String noncePrefix,
  Value<String?> sha256,
  required bool hasThumb,
  required int createdAt,
  required int changeSeq,
  Value<int> seenGen,
  Value<int> rowid,
});
typedef $$VaultAttachmentsTableUpdateCompanionBuilder = VaultAttachmentsCompanion Function({
  Value<String> id,
  Value<String> status,
  Value<int> size,
  Value<String> metaEnc,
  Value<String> wrappedDek,
  Value<String> noncePrefix,
  Value<String?> sha256,
  Value<bool> hasThumb,
  Value<int> createdAt,
  Value<int> changeSeq,
  Value<int> seenGen,
  Value<int> rowid,
});

class $$VaultAttachmentsTableFilterComposer extends Composer<_$StoreDatabase, $VaultAttachmentsTable> {
  $$VaultAttachmentsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get status =>
      $composableBuilder(column: $table.status, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get size => $composableBuilder(column: $table.size, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get metaEnc =>
      $composableBuilder(column: $table.metaEnc, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get wrappedDek =>
      $composableBuilder(column: $table.wrappedDek, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get noncePrefix =>
      $composableBuilder(column: $table.noncePrefix, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get sha256 =>
      $composableBuilder(column: $table.sha256, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get hasThumb =>
      $composableBuilder(column: $table.hasThumb, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnFilters(column));
}

class $$VaultAttachmentsTableOrderingComposer extends Composer<_$StoreDatabase, $VaultAttachmentsTable> {
  $$VaultAttachmentsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get status =>
      $composableBuilder(column: $table.status, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get size =>
      $composableBuilder(column: $table.size, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get metaEnc =>
      $composableBuilder(column: $table.metaEnc, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get wrappedDek =>
      $composableBuilder(column: $table.wrappedDek, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get noncePrefix =>
      $composableBuilder(column: $table.noncePrefix, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get sha256 =>
      $composableBuilder(column: $table.sha256, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get hasThumb =>
      $composableBuilder(column: $table.hasThumb, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnOrderings(column));
}

class $$VaultAttachmentsTableAnnotationComposer extends Composer<_$StoreDatabase, $VaultAttachmentsTable> {
  $$VaultAttachmentsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get status => $composableBuilder(column: $table.status, builder: (column) => column);

  GeneratedColumn<int> get size => $composableBuilder(column: $table.size, builder: (column) => column);

  GeneratedColumn<String> get metaEnc => $composableBuilder(column: $table.metaEnc, builder: (column) => column);

  GeneratedColumn<String> get wrappedDek => $composableBuilder(column: $table.wrappedDek, builder: (column) => column);

  GeneratedColumn<String> get noncePrefix =>
      $composableBuilder(column: $table.noncePrefix, builder: (column) => column);

  GeneratedColumn<String> get sha256 => $composableBuilder(column: $table.sha256, builder: (column) => column);

  GeneratedColumn<bool> get hasThumb => $composableBuilder(column: $table.hasThumb, builder: (column) => column);

  GeneratedColumn<int> get createdAt => $composableBuilder(column: $table.createdAt, builder: (column) => column);

  GeneratedColumn<int> get changeSeq => $composableBuilder(column: $table.changeSeq, builder: (column) => column);

  GeneratedColumn<int> get seenGen => $composableBuilder(column: $table.seenGen, builder: (column) => column);
}

class $$VaultAttachmentsTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $VaultAttachmentsTable,
          VaultAttachmentRow,
          $$VaultAttachmentsTableFilterComposer,
          $$VaultAttachmentsTableOrderingComposer,
          $$VaultAttachmentsTableAnnotationComposer,
          $$VaultAttachmentsTableCreateCompanionBuilder,
          $$VaultAttachmentsTableUpdateCompanionBuilder,
          (VaultAttachmentRow, BaseReferences<_$StoreDatabase, $VaultAttachmentsTable, VaultAttachmentRow>),
          VaultAttachmentRow,
          PrefetchHooks Function()
        > {
  $$VaultAttachmentsTableTableManager(_$StoreDatabase db, $VaultAttachmentsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$VaultAttachmentsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$VaultAttachmentsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$VaultAttachmentsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> status = const Value.absent(),
                Value<int> size = const Value.absent(),
                Value<String> metaEnc = const Value.absent(),
                Value<String> wrappedDek = const Value.absent(),
                Value<String> noncePrefix = const Value.absent(),
                Value<String?> sha256 = const Value.absent(),
                Value<bool> hasThumb = const Value.absent(),
                Value<int> createdAt = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VaultAttachmentsCompanion(
                id: id,
                status: status,
                size: size,
                metaEnc: metaEnc,
                wrappedDek: wrappedDek,
                noncePrefix: noncePrefix,
                sha256: sha256,
                hasThumb: hasThumb,
                createdAt: createdAt,
                changeSeq: changeSeq,
                seenGen: seenGen,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String status,
                required int size,
                required String metaEnc,
                required String wrappedDek,
                required String noncePrefix,
                Value<String?> sha256 = const Value.absent(),
                required bool hasThumb,
                required int createdAt,
                required int changeSeq,
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => VaultAttachmentsCompanion.insert(
                id: id,
                status: status,
                size: size,
                metaEnc: metaEnc,
                wrappedDek: wrappedDek,
                noncePrefix: noncePrefix,
                sha256: sha256,
                hasThumb: hasThumb,
                createdAt: createdAt,
                changeSeq: changeSeq,
                seenGen: seenGen,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$VaultAttachmentsTable, VaultAttachmentRow>(table),
                  BaseReferences<_$StoreDatabase, $VaultAttachmentsTable, VaultAttachmentRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$VaultAttachmentsTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $VaultAttachmentsTable,
      VaultAttachmentRow,
      $$VaultAttachmentsTableFilterComposer,
      $$VaultAttachmentsTableOrderingComposer,
      $$VaultAttachmentsTableAnnotationComposer,
      $$VaultAttachmentsTableCreateCompanionBuilder,
      $$VaultAttachmentsTableUpdateCompanionBuilder,
      (VaultAttachmentRow, BaseReferences<_$StoreDatabase, $VaultAttachmentsTable, VaultAttachmentRow>),
      VaultAttachmentRow,
      PrefetchHooks Function()
    >;
typedef $$OtpItemsTableCreateCompanionBuilder = OtpItemsCompanion Function({
  required String id,
  required int version,
  required Uint8List envelope,
  Value<int> base,
  Value<bool> dirty,
  Value<String?> pushId,
  Value<int?> retryAt,
  Value<bool> serverDeleted,
  Value<bool> purge,
  Value<int> changeSeq,
  Value<int> seenGen,
  Value<int> rowid,
});
typedef $$OtpItemsTableUpdateCompanionBuilder = OtpItemsCompanion Function({
  Value<String> id,
  Value<int> version,
  Value<Uint8List> envelope,
  Value<int> base,
  Value<bool> dirty,
  Value<String?> pushId,
  Value<int?> retryAt,
  Value<bool> serverDeleted,
  Value<bool> purge,
  Value<int> changeSeq,
  Value<int> seenGen,
  Value<int> rowid,
});

class $$OtpItemsTableFilterComposer extends Composer<_$StoreDatabase, $OtpItemsTable> {
  $$OtpItemsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get version =>
      $composableBuilder(column: $table.version, builder: (column) => ColumnFilters(column));

  ColumnFilters<Uint8List> get envelope =>
      $composableBuilder(column: $table.envelope, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get base => $composableBuilder(column: $table.base, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get dirty => $composableBuilder(column: $table.dirty, builder: (column) => ColumnFilters(column));

  ColumnFilters<String> get pushId =>
      $composableBuilder(column: $table.pushId, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get retryAt =>
      $composableBuilder(column: $table.retryAt, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get serverDeleted =>
      $composableBuilder(column: $table.serverDeleted, builder: (column) => ColumnFilters(column));

  ColumnFilters<bool> get purge => $composableBuilder(column: $table.purge, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnFilters(column));
}

class $$OtpItemsTableOrderingComposer extends Composer<_$StoreDatabase, $OtpItemsTable> {
  $$OtpItemsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get version =>
      $composableBuilder(column: $table.version, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<Uint8List> get envelope =>
      $composableBuilder(column: $table.envelope, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get base =>
      $composableBuilder(column: $table.base, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get dirty =>
      $composableBuilder(column: $table.dirty, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<String> get pushId =>
      $composableBuilder(column: $table.pushId, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get retryAt =>
      $composableBuilder(column: $table.retryAt, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get serverDeleted =>
      $composableBuilder(column: $table.serverDeleted, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<bool> get purge =>
      $composableBuilder(column: $table.purge, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get changeSeq =>
      $composableBuilder(column: $table.changeSeq, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get seenGen =>
      $composableBuilder(column: $table.seenGen, builder: (column) => ColumnOrderings(column));
}

class $$OtpItemsTableAnnotationComposer extends Composer<_$StoreDatabase, $OtpItemsTable> {
  $$OtpItemsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<int> get version => $composableBuilder(column: $table.version, builder: (column) => column);

  GeneratedColumn<Uint8List> get envelope => $composableBuilder(column: $table.envelope, builder: (column) => column);

  GeneratedColumn<int> get base => $composableBuilder(column: $table.base, builder: (column) => column);

  GeneratedColumn<bool> get dirty => $composableBuilder(column: $table.dirty, builder: (column) => column);

  GeneratedColumn<String> get pushId => $composableBuilder(column: $table.pushId, builder: (column) => column);

  GeneratedColumn<int> get retryAt => $composableBuilder(column: $table.retryAt, builder: (column) => column);

  GeneratedColumn<bool> get serverDeleted =>
      $composableBuilder(column: $table.serverDeleted, builder: (column) => column);

  GeneratedColumn<bool> get purge => $composableBuilder(column: $table.purge, builder: (column) => column);

  GeneratedColumn<int> get changeSeq => $composableBuilder(column: $table.changeSeq, builder: (column) => column);

  GeneratedColumn<int> get seenGen => $composableBuilder(column: $table.seenGen, builder: (column) => column);
}

class $$OtpItemsTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $OtpItemsTable,
          OtpItemRow,
          $$OtpItemsTableFilterComposer,
          $$OtpItemsTableOrderingComposer,
          $$OtpItemsTableAnnotationComposer,
          $$OtpItemsTableCreateCompanionBuilder,
          $$OtpItemsTableUpdateCompanionBuilder,
          (OtpItemRow, BaseReferences<_$StoreDatabase, $OtpItemsTable, OtpItemRow>),
          OtpItemRow,
          PrefetchHooks Function()
        > {
  $$OtpItemsTableTableManager(_$StoreDatabase db, $OtpItemsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$OtpItemsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$OtpItemsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$OtpItemsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<int> version = const Value.absent(),
                Value<Uint8List> envelope = const Value.absent(),
                Value<int> base = const Value.absent(),
                Value<bool> dirty = const Value.absent(),
                Value<String?> pushId = const Value.absent(),
                Value<int?> retryAt = const Value.absent(),
                Value<bool> serverDeleted = const Value.absent(),
                Value<bool> purge = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OtpItemsCompanion(
                id: id,
                version: version,
                envelope: envelope,
                base: base,
                dirty: dirty,
                pushId: pushId,
                retryAt: retryAt,
                serverDeleted: serverDeleted,
                purge: purge,
                changeSeq: changeSeq,
                seenGen: seenGen,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required int version,
                required Uint8List envelope,
                Value<int> base = const Value.absent(),
                Value<bool> dirty = const Value.absent(),
                Value<String?> pushId = const Value.absent(),
                Value<int?> retryAt = const Value.absent(),
                Value<bool> serverDeleted = const Value.absent(),
                Value<bool> purge = const Value.absent(),
                Value<int> changeSeq = const Value.absent(),
                Value<int> seenGen = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => OtpItemsCompanion.insert(
                id: id,
                version: version,
                envelope: envelope,
                base: base,
                dirty: dirty,
                pushId: pushId,
                retryAt: retryAt,
                serverDeleted: serverDeleted,
                purge: purge,
                changeSeq: changeSeq,
                seenGen: seenGen,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$OtpItemsTable, OtpItemRow>(table),
                  BaseReferences<_$StoreDatabase, $OtpItemsTable, OtpItemRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OtpItemsTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $OtpItemsTable,
      OtpItemRow,
      $$OtpItemsTableFilterComposer,
      $$OtpItemsTableOrderingComposer,
      $$OtpItemsTableAnnotationComposer,
      $$OtpItemsTableCreateCompanionBuilder,
      $$OtpItemsTableUpdateCompanionBuilder,
      (OtpItemRow, BaseReferences<_$StoreDatabase, $OtpItemsTable, OtpItemRow>),
      OtpItemRow,
      PrefetchHooks Function()
    >;
typedef $$OtpSeenTableCreateCompanionBuilder = OtpSeenCompanion Function({
  required String id,
  required int maxVersion,
  Value<Uint8List?> digest,
  Value<int> rowid,
});
typedef $$OtpSeenTableUpdateCompanionBuilder = OtpSeenCompanion Function({
  Value<String> id,
  Value<int> maxVersion,
  Value<Uint8List?> digest,
  Value<int> rowid,
});

class $$OtpSeenTableFilterComposer extends Composer<_$StoreDatabase, $OtpSeenTable> {
  $$OtpSeenTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnFilters(column));

  ColumnFilters<int> get maxVersion =>
      $composableBuilder(column: $table.maxVersion, builder: (column) => ColumnFilters(column));

  ColumnFilters<Uint8List> get digest =>
      $composableBuilder(column: $table.digest, builder: (column) => ColumnFilters(column));
}

class $$OtpSeenTableOrderingComposer extends Composer<_$StoreDatabase, $OtpSeenTable> {
  $$OtpSeenTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(column: $table.id, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<int> get maxVersion =>
      $composableBuilder(column: $table.maxVersion, builder: (column) => ColumnOrderings(column));

  ColumnOrderings<Uint8List> get digest =>
      $composableBuilder(column: $table.digest, builder: (column) => ColumnOrderings(column));
}

class $$OtpSeenTableAnnotationComposer extends Composer<_$StoreDatabase, $OtpSeenTable> {
  $$OtpSeenTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id => $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<int> get maxVersion => $composableBuilder(column: $table.maxVersion, builder: (column) => column);

  GeneratedColumn<Uint8List> get digest => $composableBuilder(column: $table.digest, builder: (column) => column);
}

class $$OtpSeenTableTableManager
    extends
        RootTableManager<
          _$StoreDatabase,
          $OtpSeenTable,
          OtpSeenRow,
          $$OtpSeenTableFilterComposer,
          $$OtpSeenTableOrderingComposer,
          $$OtpSeenTableAnnotationComposer,
          $$OtpSeenTableCreateCompanionBuilder,
          $$OtpSeenTableUpdateCompanionBuilder,
          (OtpSeenRow, BaseReferences<_$StoreDatabase, $OtpSeenTable, OtpSeenRow>),
          OtpSeenRow,
          PrefetchHooks Function()
        > {
  $$OtpSeenTableTableManager(_$StoreDatabase db, $OtpSeenTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () => $$OtpSeenTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () => $$OtpSeenTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () => $$OtpSeenTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback: ({
            Value<String> id = const Value.absent(),
            Value<int> maxVersion = const Value.absent(),
            Value<Uint8List?> digest = const Value.absent(),
            Value<int> rowid = const Value.absent(),
          }) => OtpSeenCompanion(id: id, maxVersion: maxVersion, digest: digest, rowid: rowid),
          createCompanionCallback: ({
            required String id,
            required int maxVersion,
            Value<Uint8List?> digest = const Value.absent(),
            Value<int> rowid = const Value.absent(),
          }) => OtpSeenCompanion.insert(id: id, maxVersion: maxVersion, digest: digest, rowid: rowid),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$OtpSeenTable, OtpSeenRow>(table),
                  BaseReferences<_$StoreDatabase, $OtpSeenTable, OtpSeenRow>(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OtpSeenTableProcessedTableManager =
    ProcessedTableManager<
      _$StoreDatabase,
      $OtpSeenTable,
      OtpSeenRow,
      $$OtpSeenTableFilterComposer,
      $$OtpSeenTableOrderingComposer,
      $$OtpSeenTableAnnotationComposer,
      $$OtpSeenTableCreateCompanionBuilder,
      $$OtpSeenTableUpdateCompanionBuilder,
      (OtpSeenRow, BaseReferences<_$StoreDatabase, $OtpSeenTable, OtpSeenRow>),
      OtpSeenRow,
      PrefetchHooks Function()
    >;

class $StoreDatabaseManager {
  final _$StoreDatabase _db;
  $StoreDatabaseManager(this._db);
  $$FoldersTableTableManager get folders => $$FoldersTableTableManager(_db, _db.folders);
  $$NotesTableTableManager get notes => $$NotesTableTableManager(_db, _db.notes);
  $$NoteContentsTableTableManager get noteContents => $$NoteContentsTableTableManager(_db, _db.noteContents);
  $$AttachmentsTableTableManager get attachments => $$AttachmentsTableTableManager(_db, _db.attachments);
  $$PendingMutationsTableTableManager get pendingMutations =>
      $$PendingMutationsTableTableManager(_db, _db.pendingMutations);
  $$SyncStateTableTableManager get syncState => $$SyncStateTableTableManager(_db, _db.syncState);
  $$SyncLeaseTableTableManager get syncLease => $$SyncLeaseTableTableManager(_db, _db.syncLease);
  $$SyncNoticesTableTableManager get syncNotices => $$SyncNoticesTableTableManager(_db, _db.syncNotices);
  $$UploadsTableTableManager get uploads => $$UploadsTableTableManager(_db, _db.uploads);
  $$AttachmentCacheTableTableManager get attachmentCache =>
      $$AttachmentCacheTableTableManager(_db, _db.attachmentCache);
  $$ShareLinksTableTableManager get shareLinks => $$ShareLinksTableTableManager(_db, _db.shareLinks);
  $$VaultFoldersTableTableManager get vaultFolders => $$VaultFoldersTableTableManager(_db, _db.vaultFolders);
  $$VaultNotesTableTableManager get vaultNotes => $$VaultNotesTableTableManager(_db, _db.vaultNotes);
  $$VaultContentsTableTableManager get vaultContents => $$VaultContentsTableTableManager(_db, _db.vaultContents);
  $$VaultAttachmentsTableTableManager get vaultAttachments =>
      $$VaultAttachmentsTableTableManager(_db, _db.vaultAttachments);
  $$OtpItemsTableTableManager get otpItems => $$OtpItemsTableTableManager(_db, _db.otpItems);
  $$OtpSeenTableTableManager get otpSeen => $$OtpSeenTableTableManager(_db, _db.otpSeen);
}
