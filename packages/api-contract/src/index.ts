// @securenote/api-contract：接口契约的 TypeScript 形式。
//
// openapi.json 由服务端导出并提交进仓库；src/generated/openapi.ts 由它生成（yarn generate），同样提交。
// 前端只依赖这里的类型和客户端，不直接引用服务端的源码类型（docs/14-web-client.md 第 5.4 节）。
import createClient, { type Client, type ClientOptions } from 'openapi-fetch';
import type { components, paths } from './generated/openapi';

export type { components, operations, paths } from './generated/openapi';

type Schemas = components['schemas'];

export type ApiErrorBody = Schemas['ApiError'];
export type ApiErrorCode = Schemas['ErrorCode'];
export type Attachment = Schemas['Attachment'];
export type AttachmentInit = Schemas['AttachmentInit'];
export type AttachmentKind = Schemas['AttachmentKind'];
export type AttachmentRestore = Schemas['AttachmentRestore'];
export type AttachmentUsage = Schemas['AttachmentUsage'];
export type AuthParams = Schemas['AuthParams'];
export type Backup = Schemas['Backup'];
export type BackupList = Schemas['BackupList'];
export type OtpRestoreProgress = Schemas['OtpRestoreProgress'];
export type BackupSettings = Schemas['BackupSettings'];
export type Capability = Schemas['Capability'];
export type ClientKind = Schemas['ClientKind'];
export type ExternalMediaPolicy = Schemas['ExternalMediaPolicy'];
export type Folder = Schemas['Folder'];
export type FolderList = Schemas['FolderList'];
export type FolderPutRequest = Schemas['FolderPutRequest'];
export type FolderResult = Schemas['FolderResult'];
export type InstanceSettings = Schemas['InstanceSettings'];
export type InstanceSettingsPatch = Schemas['InstanceSettingsPatch'];
export type InstanceState = Schemas['InstanceState'];
export type KdfParams = Schemas['KdfParams'];
export type LoginRequest = Schemas['LoginRequest'];
export type Meta = Schemas['Meta'];
export type Mutation = Schemas['Mutation'];
export type MutationResult = Schemas['MutationResult'];
export type Note = Schemas['Note'];
export type NotificationPatch = Schemas['NotificationPatch'];
export type NotificationStatus = Schemas['NotificationStatus'];
export type NoteContent = Schemas['NoteContent'];
export type NoteContentPutRequest = Schemas['NoteContentPutRequest'];
export type NoteContentSaved = Schemas['NoteContentSaved'];
export type NoteCreateRequest = Schemas['NoteCreateRequest'];
export type NoteDetail = Schemas['NoteDetail'];
export type NoteList = Schemas['NoteList'];
export type NotePatchRequest = Schemas['NotePatchRequest'];
export type NoteResult = Schemas['NoteResult'];
export type Preferences = Schemas['Preferences'];
export type UploadSession = Schemas['UploadSession'];
export type UploadState = Schemas['UploadState'];
export type PreferencesPatch = Schemas['PreferencesPatch'];
export type Purged = Schemas['Purged'];
export type RecoverRequest = Schemas['RecoverRequest'];
export type Restored = Schemas['Restored'];
export type Session = Schemas['Session'];
export type Share = Schemas['Share'];
export type ShareBreaker = Schemas['ShareBreaker'];
export type ShareList = Schemas['ShareList'];
export type SharedNote = Schemas['SharedNote'];
export type StorageStatus = Schemas['StorageStatus'];
export type TimeDisplay = Schemas['TimeDisplay'];
export type CreatedShare = Schemas['CreatedShare'];
export type CreateShareRequest = Schemas['CreateShareRequest'];
export type SessionGrant = Schemas['SessionGrant'];
export type SetupRequest = Schemas['SetupRequest'];
export type SyncChanges = Schemas['SyncChanges'];
export type SyncHead = Schemas['SyncHead'];
export type Trash = Schemas['Trash'];
export type Usage = Schemas['Usage'];
export type Keyslot = Schemas['Keyslot'];
export type NewKeyslot = Schemas['NewKeyslot'];
export type Passkey = Schemas['Passkey'];
export type PasskeyOptions = Schemas['PasskeyOptions'];
export type PasskeyUnlockOptions = Schemas['PasskeyUnlockOptions'];
export type VaultAttachment = Schemas['VaultAttachment'];
export type VaultCreateRequest = Schemas['VaultCreateRequest'];
export type VaultFolder = Schemas['VaultFolder'];
export type VaultKeyExport = Schemas['VaultKeyExport'];
export type VaultNote = Schemas['VaultNote'];
export type VaultNoteContent = Schemas['VaultNoteContent'];
export type VaultParams = Schemas['VaultParams'];
export type VaultStatus = Schemas['VaultStatus'];
export type VaultUnlock = Schemas['VaultUnlock'];
export type SyncContents = Schemas['SyncContents'];
export type SyncPush = Schemas['SyncPush'];

/** 按契约定型的接口客户端。 */
export type ApiClient = Client<paths>;

/**
 * 创建接口客户端。
 * 契约里的路径已经带 /api/v1 前缀，所以浏览器里同源访问时 baseUrl 留空即可。
 */
export function createApiClient(options: ClientOptions = {}): ApiClient {
    return createClient<paths>({ baseUrl: '', ...options });
}

/** 判断一个值是不是契约里的统一错误格式：{ error: { code, message, details? } }。 */
export function isApiErrorBody(value: unknown): value is ApiErrorBody {
    if (typeof value !== 'object' || value === null) return false;
    const error = (value as { error?: unknown }).error;
    if (typeof error !== 'object' || error === null) return false;
    const { code, message } = error as { code?: unknown; message?: unknown };
    return typeof code === 'string' && typeof message === 'string';
}
