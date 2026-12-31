// English copy for claiming the instance, signing in and resetting the master password.
import type { Translation } from '../../../../utils/helper/locale';
import type zh from './zh-CN';

const MIN = 8;

const en: Translation<typeof zh> = {
    setup: {
        title: 'Claim instance',
        intro: 'Enter the setup token you set when deploying, then choose a master password.',
        language: 'Language',
        languageHint: 'You can change it later in Settings.',
        setupToken: 'Setup token',
        setupTokenPlaceholder: 'Your SETUP_TOKEN',
        password: 'Master password',
        passwordPlaceholder: `At least ${MIN} characters`,
        passwordConfirm: 'Confirm password',
        passwordConfirmPlaceholder: 'Enter it again',
        passwordHint: "Your master password never leaves this device and can't be recovered. Don't forget it.",
        submit: 'Claim and continue',
        alreadyClaimed: 'This instance has already been claimed. Sign in instead.',
    },
    regions: {
        database: 'Database region',
        attachments: 'Attachment region',
        disabled: 'Not enabled',
        unknown: 'Unknown',
        hint: 'Changing it later means moving your data.',
        help: 'How to change it',
        helpAnchor: 'change-the-region-of-an-instance-in-use',
        names: {
            WEUR: 'Western Europe',
            EEUR: 'Eastern Europe',
            APAC: 'Asia Pacific',
            OC: 'Oceania',
            WNAM: 'Western North America',
            ENAM: 'Eastern North America',
        },
    },
    login: {
        title: 'Sign in',
        intro: 'Enter your master password to continue.',
        origin: 'Address',
        password: 'Master password',
        passwordPlaceholder: 'Master password',
        submit: 'Sign in',
        notClaimed: "This instance hasn't been claimed yet.",
        forgot: 'Forgot master password?',
    },
    turnstile: {
        required: 'Complete the human check first.',
        loadFailed: "The human check didn't load. Check your connection and reload the page.",
    },
    recover: {
        title: 'Reset master password',
        intro: 'First add a RESET_TOKEN secret (at least 24 random characters) to the Worker in the Cloudflare dashboard, then enter it and a new master password.',
        resetToken: 'Reset token',
        resetTokenPlaceholder: 'The RESET_TOKEN set in the dashboard',
        password: 'New password',
        passwordPlaceholder: `At least ${MIN} characters`,
        passwordConfirm: 'Confirm password',
        passwordConfirmPlaceholder: 'Enter it again',
        hint: 'After the reset, every device must sign in again. The vault is unaffected and still needs its password or recovery key.',
        submit: 'Reset master password',
        backToLogin: 'Back to sign in',
        done: 'Your master password has been reset. Remember to delete RESET_TOKEN in the Cloudflare dashboard.',
    },
    validation: {
        setupTokenRequired: 'Enter the setup token',
        resetTokenRequired: 'Enter the reset token',
        passwordRequired: 'Enter the master password',
        passwordTooShort: `The master password needs at least ${MIN} characters`,
        passwordConfirmRequired: 'Enter the master password again',
        passwordMismatch: "The passwords don't match",
    },
    stage: {
        deriving: 'Deriving keys…',
        requesting: 'Contacting the server…',
    },
    errors: {
        weakKdf:
            'The server sent key derivation parameters below the safe minimum, so this was stopped. Make sure this is your own instance.',
        unsupportedKdf: "The server's key derivation parameters can't be used in this browser.",
        kdfFailed: 'Key derivation failed, possibly because of low memory. Close other tabs and try again.',
        wrongSetupToken: 'Incorrect setup token.',
        setupNotConfigured:
            'INSTANCE_SECRET or SETUP_TOKEN is missing, too short, or still the placeholder from the example. Change it in the Cloudflare dashboard under this Worker → Settings → Variables and Secrets, then reload this page.',
        wrongResetToken: 'Incorrect reset token.',
        wrongPassword: 'Incorrect master password.',
        resetTokenUsed:
            'This RESET_TOKEN has already been used. Set a new value in the Cloudflare dashboard and try again.',
        resetTokenMissing:
            "RESET_TOKEN isn't set or is shorter than 24 characters. Set it in the Cloudflare dashboard and try again.",
        turnstileFailed: 'The human check failed. Try it again.',
        turnstileUnavailable: "The human check isn't available right now. Try again later.",
    },
};

export default en;
