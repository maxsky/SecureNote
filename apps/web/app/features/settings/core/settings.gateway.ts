// 设置页用到的接口（docs/10-api.md 第 2.1、2.2 节）。
import type {
    InstanceSettings,
    InstanceSettingsPatch,
    KdfParams,
    NotificationPatch,
    NotificationStatus,
    Session,
    Usage,
} from '@securenote/api-contract';
import { api, unwrap } from '../../shell/core/api';

export interface SettingsGateway {
    listSessions(): Promise<Session[]>;
    revokeSession(id: string): Promise<void>;
    changePassword(body: {
        current_login_auth: string;
        salt: string;
        kdf: KdfParams;
        login_auth: string;
    }): Promise<void>;
    getUsage(): Promise<Usage>;
    getSettings(): Promise<InstanceSettings>;
    patchSettings(patch: InstanceSettingsPatch): Promise<InstanceSettings>;
    getNotifications(): Promise<NotificationStatus>;
    patchNotifications(patch: NotificationPatch): Promise<NotificationStatus>;
    sendTestEmail(): Promise<void>;
}

export const settingsGateway: SettingsGateway = {
    listSessions: async () => (await unwrap(api.GET('/api/v1/sessions'))).items,
    revokeSession: async (id) => {
        await unwrap(api.DELETE('/api/v1/sessions/{id}', { params: { path: { id } } }));
    },
    changePassword: async (body) => {
        await unwrap(api.PUT('/api/v1/auth/password', { body }));
    },
    getUsage: () => unwrap(api.GET('/api/v1/usage')),
    getSettings: () => unwrap(api.GET('/api/v1/instance/settings')),
    patchSettings: (patch) => unwrap(api.PATCH('/api/v1/instance/settings', { body: patch })),
    getNotifications: () => unwrap(api.GET('/api/v1/instance/notifications')),
    patchNotifications: (patch) => unwrap(api.PATCH('/api/v1/instance/notifications', { body: patch })),
    sendTestEmail: async () => {
        await unwrap(api.POST('/api/v1/instance/notifications/test'));
    },
};
