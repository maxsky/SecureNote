// 认领页上的「存储区域」：什么时候显示、显示成什么。
import type { Capability, Meta } from '@securenote/api-contract';
import { describe, expect, it } from 'vitest';
import { describeStorageRegions } from '../app/features/auth/core/storage-regions';
import shellEn from '../app/features/shell/core/texts/en';
import shellZh from '../app/features/shell/core/texts/zh-CN';

const metaWith = (storage_regions: Meta['storage_regions'], capabilities: Capability[] = ['attachments']): Meta => ({
    claimed: false,
    title: 'SecureNote',
    instance_id: null,
    canonical_origin: null,
    server_version: '1.1.0',
    min_client_version: '1.0.0',
    editor_schema_version: 3,
    capabilities,
    state: 'normal',
    turnstile_site_key: null,
    client_hints: { autosave_max_interval_sec: 30, sync_poll_interval_sec: 60 },
    storage_regions,
});

describe('describeStorageRegions', () => {
    it('区域写成名字，不认识的代码原样显示', () => {
        expect(describeStorageRegions(metaWith({ database: 'APAC', attachments: 'WEUR' }))).toMatchObject({
            database: '亚太',
            attachments: '西欧',
        });
        expect(describeStorageRegions(metaWith({ database: 'AFR', attachments: 'constructor' }))).toMatchObject({
            database: 'AFR',
            attachments: 'constructor',
        });
    });

    it('没有启用附件时写「未启用」，启用了却取不到时写「未知」', () => {
        const regions = { database: 'APAC', attachments: null };
        expect(describeStorageRegions(metaWith(regions, []))?.attachments).toBe('未启用');
        expect(describeStorageRegions(metaWith(regions))?.attachments).toBe('未知');
        expect(describeStorageRegions(metaWith({ database: null, attachments: 'OC' }))?.database).toBe('未知');
    });

    it('两个都取不到、旧的服务端没有这一项、还没读到实例信息时不显示', () => {
        expect(describeStorageRegions(metaWith({ database: null, attachments: null }))).toBeNull();
        expect(describeStorageRegions(metaWith(undefined))).toBeNull();
        expect(describeStorageRegions(null)).toBeNull();
    });

    it('链到帮助里换区域的那一节', () => {
        expect(describeStorageRegions(metaWith({ database: 'APAC', attachments: null }))?.helpUrl).toBe(
            'https://securenote.maxsky.cc/zh/help/deploy/#已经在用了想换区域',
        );
    });

    it('中英文认识的区域一样多', () => {
        expect(Object.keys(shellEn.regions)).toEqual(Object.keys(shellZh.regions));
    });
});
