// English copy for the app shell. Same structure as zh-CN.ts.
import type { Translation } from '../../../../utils/helper/locale';
import type zh from './zh-CN';

const en: Translation<typeof zh> = {
    bootFailedTitle: 'Could not start',
    retry: 'Retry',
    regions: {
        WEUR: 'Western Europe',
        EEUR: 'Eastern Europe',
        APAC: 'Asia Pacific',
        OC: 'Oceania',
        WNAM: 'Western North America',
        ENAM: 'Eastern North America',
    },
    loadFailed: { title: 'Page didn’t finish loading', message: 'Check your network and try again.' },
    session: {
        title: 'Current session',
        device: 'Device',
        expiresAt: 'Session expires',
        logout: 'Sign out',
        loggingOut: 'Signing out…',
        loggedOut: 'Signed out',
        logoutConfirmTitle: 'You have unsaved changes',
        logoutAnyway: 'Sign out anyway',
    },
    setupTokenReminder: {
        title: 'Instance claimed',
        message: 'Delete the SETUP_TOKEN secret in the Cloudflare dashboard. It is no longer needed.',
        confirm: 'Got it',
    },
    access: {
        title: 'Verify again',
        message:
            'Your Cloudflare Access session has expired. Reload the page. Unsaved changes stay in a draft on this device.',
        reload: 'Reload',
        later: 'Later',
    },
    update: {
        title: 'Update available',
        message: 'The server has been updated. Save your work, then reload the page to use the new version.',
        reload: 'Reload',
        later: 'Later',
    },
    writeProtection: {
        label: (wait) => `Write-protected, resumes in ${wait}`,
        detail: "Today's write budget is used up. Nothing can be saved until it resets; reading still works. You can raise the daily write budget in Settings.",
    },
    quotaExhausted: {
        label: (wait) => `Daily quota used up, resumes in ${wait}`,
        detail: "The database's daily quota on Cloudflare's free plan is used up. Changes are kept on this device and saved once it resets.",
    },
    vault: {
        entry: 'Vault',
    },
    sider: {
        folders: 'Folders (expand the sidebar)',
    },
    home: {
        lockHint: (keys) => `Lock (${keys})`,
        helpHint: (keys) => `Keyboard shortcuts (${keys})`,
    },
    devtools: {
        title: 'Close the developer tools',
        message: 'Developer tools are open. Close them to continue; unsaved content is kept.',
    },
    mobile: {
        tabs: { notes: 'Notes', settings: 'Settings' },
        lock: 'Lock',
        back: 'Back',
        cancel: 'Cancel',
    },
    when: {
        later: 'later',
        after: (duration) => `in ${duration}`,
    },
    errors: {
        unexpected: 'Something went wrong. Reload the page and try again.',
        network: "Couldn't connect to the server. Check your connection.",
        unexpectedResponse: 'The server sent an unexpected response. Try again later.',
        rateLimited: 'Too many requests. Wait a minute and try again.',
        lockedOut: (when) => `Too many failed attempts. Try again ${when}.`,
        loginDisabled: (when) =>
            `Password sign-in is paused for today. Use a device that is already signed in, or try again ${when}.`,
        notConfigured:
            'The INSTANCE_SECRET or SETUP_TOKEN secret is missing or too short. Set it in the Cloudflare dashboard.',
        wrongOrigin: 'Open the instance at its canonical address.',
        accessRequired: 'Your Cloudflare Access session has expired. Reload the page.',
        writeProtected: (when) => `Today's write budget is used up. Saving resumes ${when}.`,
        databaseFull: 'The database is full. Delete some notes and empty the trash.',
        budgetExhausted: (when) => `Today's budget is used up. Try again ${when}.`,
        quotaExhausted: (when) => `Cloudflare's daily database quota is used up. It resets ${when}.`,
        unauthenticated: 'Your session has expired. Sign in again.',
        vaultLocked: 'The vault is locked. Unlock it again.',
        undecryptable: "This can't be decrypted. The ciphertext may be damaged or belong to another vault.",
        tooLarge: 'The content exceeds the size limit and cannot be saved.',
        invalidRequest: 'The server rejected the request. Reload the page and try again.',
        internal: 'Internal server error. Try again later.',
        unknown: (code) => `Something failed (${code}). Try again later.`,
    },
};

export default en;
