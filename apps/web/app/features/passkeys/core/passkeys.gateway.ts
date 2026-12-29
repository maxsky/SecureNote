// Passkey 的接口（docs/10-api.md 第 2.3 节）。
import type { Passkey, PasskeyOptions, Session } from '@securenote/api-contract';
import { api, unwrap } from '../../shell/core/api';
import type { CredentialResponse } from './webauthn';

export interface PasskeysGateway {
    list(): Promise<Passkey[]>;
    registrationOptions(): Promise<PasskeyOptions>;
    register(response: CredentialResponse, name: string): Promise<Passkey>;
    update(id: string, patch: { name?: string; prf_capable?: boolean }): Promise<Passkey>;
    remove(id: string): Promise<void>;
    loginOptions(): Promise<PasskeyOptions>;
    login(response: CredentialResponse, deviceName: string): Promise<Session>;
    reauth(response: CredentialResponse): Promise<void>;
}

export const passkeysGateway: PasskeysGateway = {
    list: async () => (await unwrap(api.GET('/api/v1/passkeys'))).items,
    registrationOptions: () => unwrap(api.POST('/api/v1/passkeys/options')),
    register: (response, name) => unwrap(api.POST('/api/v1/passkeys', { body: { response, name } })),
    update: (id, patch) => unwrap(api.PATCH('/api/v1/passkeys/{id}', { params: { path: { id } }, body: patch })),
    remove: async (id) => {
        await unwrap(api.DELETE('/api/v1/passkeys/{id}', { params: { path: { id } } }));
    },
    loginOptions: () => unwrap(api.POST('/api/v1/auth/passkey/options')),
    login: async (response, deviceName) =>
        (
            await unwrap(
                api.POST('/api/v1/auth/passkey/verify', {
                    body: { response, device_name: deviceName, client: 'web' },
                }),
            )
        ).session,
    reauth: async (response) => {
        await unwrap(api.POST('/api/v1/auth/passkey/reauth', { body: { response } }));
    },
};
