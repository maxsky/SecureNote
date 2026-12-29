// AuthGateway 的正式实现：通过接口客户端访问服务端。
import { api, unwrap } from '../../shell/core/api';
import type { AuthGateway } from './auth.service';

export const authGateway: AuthGateway = {
    setup: (body) => unwrap(api.POST('/api/v1/setup', { body })),
    getParams: () => unwrap(api.GET('/api/v1/auth/params')),
    login: (body) => unwrap(api.POST('/api/v1/auth/login', { body })),
    getSession: () => unwrap(api.GET('/api/v1/auth/session')),
    reauth: async (loginAuth) => {
        await unwrap(api.POST('/api/v1/auth/reauth', { body: { login_auth: loginAuth } }));
    },
    logout: async () => {
        await unwrap(api.POST('/api/v1/auth/logout'));
    },
    recover: async (body) => {
        await unwrap(api.POST('/api/v1/recover', { body }));
    },
};
