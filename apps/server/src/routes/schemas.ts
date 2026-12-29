// 各路由共用的 schema。每个命名的 schema 都会出现在导出的 OpenAPI 文档里。
import { z } from '@hono/zod-openapi';
import { ERROR_CODES } from '../errors';

export const ErrorCodeSchema = z.enum(ERROR_CODES).openapi('ErrorCode');

export const ErrorSchema = z
    .object({
        error: z.object({
            code: ErrorCodeSchema,
            message: z.string().openapi({ description: '只用于调试，不直接显示给用户' }),
            details: z.record(z.string(), z.unknown()).optional(),
        }),
    })
    // 不叫 Error：和 Dart 自带的类重名，生成的客户端会改叫 Error2
    .openapi('ApiError');

/** 声明一个返回统一错误格式的响应。 */
export const errorResponse = (description: string) => ({
    description,
    content: { 'application/json': { schema: ErrorSchema } },
});

/** UTC 的 Unix 毫秒。 */
export const TimestampSchema = z.int().openapi({ description: 'UTC 的 Unix 毫秒' });

export const Base64UrlSchema = z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/)
    .openapi({ description: 'Base64URL，无填充' });

export const KdfParamsSchema = z
    .object({
        alg: z.literal('argon2id'),
        memory_kib: z.int().min(1).openapi({ description: '内存，单位 KiB' }),
        iterations: z.int().min(1),
        parallelism: z.int().min(1),
    })
    .openapi('KdfParams');
