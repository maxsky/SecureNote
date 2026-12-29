import type { OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../env';
import { registerAppUpdateRoutes } from './app-update';
import { registerAttachmentRoutes } from './attachments';
import { registerAuthRoutes } from './auth';
import { registerBackupRoutes } from './backups';
import { registerExternalImageRoutes } from './external-images';
import { registerInstanceRoutes } from './instance';
import { registerLibraryRoutes } from './library';
import { registerMetaRoutes } from './meta';
import { registerOtpRoutes } from './otp';
import { registerOtpIconRoutes } from './otp-icons';
import { registerPasskeyRoutes } from './passkeys';
import { registerPreferenceRoutes } from './preferences';
import { registerShareBreakerRoutes, registerShareRoutes } from './shares';
import { registerStorageRoutes } from './storage';
import { registerSyncRoutes } from './sync';
import { registerVaultRoutes } from './vault';

/**
 * 按固定的顺序注册全部路由。
 * 顺序不能随意调整：导出的 OpenAPI 文档里路径的先后取决于它，
 * 顺序一变，契约文件就会出现无意义的差异。新路由一律追加在后面。
 */
export function registerRoutes(app: OpenAPIHono<AppEnv>): void {
    registerMetaRoutes(app);
    registerAuthRoutes(app);
    registerInstanceRoutes(app);
    registerSyncRoutes(app);
    registerLibraryRoutes(app);
    registerPreferenceRoutes(app);
    registerAttachmentRoutes(app);
    registerBackupRoutes(app);
    registerShareRoutes(app);
    registerShareBreakerRoutes(app);
    registerVaultRoutes(app);
    registerPasskeyRoutes(app);
    registerStorageRoutes(app);
    registerOtpRoutes(app);
    registerOtpIconRoutes(app);
    registerAppUpdateRoutes(app);
    registerExternalImageRoutes(app);
}
