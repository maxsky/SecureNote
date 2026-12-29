// English copy for sharing (owner side).
import type { Translation } from '../../../../utils/helper/locale';
import type zh from './zh-CN';

const en: Translation<typeof zh> = {
    action: 'Share',
    dialog: {
        title: (note) => `Share "${note}"`,
        untitled: 'Untitled',
        intro: "Anyone with the link can view it without signing in, but can't edit; they see your later changes after reloading.",
        ttl: 'Expires after',
        presets: { '1h': '1 hour', '24h': '24 hours', '7d': '7 days', '30d': '30 days', custom: 'Custom' },
        units: { hours: 'hours', days: 'days' },
        ttlMax: (text) => `Up to ${text} (adjustable in Settings → Sharing)`,
        password: 'Password (optional)',
        passwordPlaceholder: 'No password',
        passwordHint: 'At least 4 characters. Send the link and the password through different channels.',
        maxViews: 'View limit (optional)',
        maxViewsPlaceholder: 'Unlimited',
        maxViewsHint:
            "The link stops working after the content has been opened about this many times. The count is approximate and can't be limited to exactly one.",
        create: 'Create share link',
        createdTitle: 'Share link created',
        createdHint:
            "The full link is shown only this once. The server doesn't keep it, so after closing this window you can only revoke it and create a new one.",
        createdPasswordHint: "The password isn't part of the link; send it separately.",
        copy: 'Copy link',
        copied: 'Link copied',
        copyFailed: "Couldn't copy. Select the link and copy it manually.",
        existing: 'Shares of this note',
        empty: 'This note has no shares',
        close: 'Close',
    },
    errors: {
        ttlRequired: 'Enter an expiry.',
        ttlTooLong: (text) => `The expiry can be at most ${text}.`,
        passwordTooShort: 'The password needs at least 4 characters.',
        tooMany: (max) =>
            `You've reached the limit of ${max} active shares. Revoke ones you no longer need, or raise the limit in Settings → Sharing.`,
        disabled: 'Sharing is disabled: the daily share page budget in Settings is 0.',
        inTrash: "Notes in the trash can't be shared.",
    },
    item: {
        expires: (time) => `Expires ${time}`,
        created: (time) => `Created ${time}`,
        password: 'Password protected',
        noPassword: 'No password',
        views: (count, max) => (max === null ? `About ${count} views` : `About ${count} / ${max} views`),
        exhausted: 'View limit reached',
        requestsToday: (count) => `About ${count} requests today`,
        revoke: 'Revoke',
        revokeTitle: 'Revoke share',
        revokeMessage:
            "The link stops working immediately and can't be restored. Anyone who already has the page open won't see it after reloading.",
        revoked: 'Revoked',
    },
    section: {
        disabled: 'Sharing is off: the daily share page budget is 0. Raise it, and existing links work again.',
        all: 'All shares',
        count: (active, max) => `${active} active, limit ${max}`,
        empty: 'No notes shared yet',
        note: 'Note',
        untitled: 'Untitled',
        created: 'Created',
        expires: 'Expires',
        password: 'Password',
        hasPassword: 'Yes',
        noPassword: 'No',
        views: 'Views',
        viewsOf: (count, max) => (max === null ? `${count}` : `${count} / ${max}`),
        requestsToday: 'Requests today',
        actions: 'Actions',
        approx: 'View and request counts are approximate and may read low.',
        revokeSelected: (count) => `Revoke ${count} selected`,
        revokeSelectedTitle: 'Revoke selected',
        revokeSelectedMessage: (count) =>
            `The ${count} selected share link(s) will stop working immediately and can't be restored.`,
        revokedCount: (count) => `Revoked ${count}`,
        refresh: 'Refresh',
        limits: 'Sharing limits',
        limitsIntro: 'These limits keep heavy outside traffic from eating into your own budget.',
        labels: {
            daily_share_requests: 'Daily share page budget',
            daily_requests_per_share: 'Daily requests per share',
            max_active_shares: 'Active shares',
            share_max_ttl_hours: 'Maximum share lifetime (days)',
            share_breaker_threshold: 'Circuit breaker threshold',
            share_allow_media: 'Serve video and file attachments on share pages',
        },
        hints: {
            daily_share_requests:
                "Once used up, every share page pauses for the rest of the day; your own use isn't affected. 0 disables sharing.",
            daily_requests_per_share:
                'Once used up, that share pauses for the day, so one link can’t take the whole budget.',
            max_active_shares: 'No new shares can be created once reached.',
            share_max_ttl_hours: "Shares can't last longer than this.",
            share_breaker_threshold:
                '0 means the same as the daily share page budget. Only used when the circuit breaker is configured.',
            share_allow_media:
                'When off, share pages show only text and images; videos and files show "Downloads are not available on this share".',
        },
        range: (min, max) => `Allowed range ${min} – ${max}`,
        breaker: {
            title: 'Share circuit breaker',
            intro: "When share requests reach the threshold, the share API is blocked at Cloudflare's edge, so the rest of the day's requests never reach the Worker. It lifts automatically the next day.",
            notConfigured:
                'Not configured. It needs a custom domain and an API token; see "Limits and rate limiting" in Help.',
            notReady:
                "An API token is configured, but the blocking rule hasn't been set up (or the instance domain changed).",
            init: 'Set up the breaker rule',
            initialized: 'Breaker rule is ready',
            ready: (host) => `Ready: protecting ${host}`,
            threshold: (used, threshold) => `Share requests today: ${used}; trips at ${threshold}`,
            active: (time) => `Blocking since ${time}. Share pages can't be opened now; it lifts after 00:00 UTC.`,
            held: "Lifted manually today, so it won't trip again today.",
            lift: 'Lift now',
            liftTitle: 'Lift circuit breaker',
            liftMessage: "Share requests will reach the Worker again, and it won't trip again today.",
            lifted: 'Lifted',
            lastError: (time, message) => `The last Cloudflare API call failed (${time}): ${message}`,
            workersDev:
                'The breaker only covers custom domains. Set workers_dev to false in your deploy config, or it can be bypassed.',
            apiFailed: (message) => `Cloudflare API call failed: ${message}`,
        },
    },
};

export default en;
