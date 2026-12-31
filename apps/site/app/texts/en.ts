// English copy for the site. Same structure as zh-CN.ts. Keep it short: one sentence per point.
import type { Translation } from '../utils/locale';
import type zh from './zh-CN';

const en: Translation<typeof zh> = {
    meta: {
        title: "SecureNote: self-hosted notes on Cloudflare's free plan",
        description:
            "A single-user, self-hosted notes app that runs on Cloudflare's free plan. Rich-text and Markdown notes, share links that expire, a private notebook encrypted on your own device, and an end-to-end encrypted authenticator in the app. Your data stays in your own Cloudflare account.",
        imageAlt: 'The SecureNote desktop interface',
    },
    header: {
        home: 'SecureNote home',
        language: '简体中文',
        languageLabel: 'Switch to Simplified Chinese',
        help: 'Help',
        star: 'Star',
        starLabel: 'View the source on GitHub and star it',
        stars: (count: number) => `${count} ${count === 1 ? 'star' : 'stars'} on GitHub`,
    },
    prerelease: {
        rc: 'Release candidate',
        beta: 'Beta',
    },
    hero: {
        version: (version) => `Web app ${version}`,
        title: "Self-hosted notes that run on Cloudflare's free plan",
        subtitle:
            'Single user, no sign-up, no teams. Your notes stay in your own Cloudflare account, and the private notebook is encrypted on your own device: Cloudflare only ever stores its ciphertext.',
        deploy: 'Deploy your own',
        source: 'View source',
        caption: 'The desktop interface: a Markdown note with diagrams. All screenshots use sample data.',
    },
    sections: {
        features: 'Features',
        data: 'Your data',
        screenshots: 'Screenshots',
        deploy: 'Deploy',
        download: 'Download',
        status: 'Status',
        faq: 'FAQ',
    },
    features: {
        title: 'Write, organize, share, plus a private notebook and an authenticator',
        intro: 'The web app works in desktop and mobile browsers, in light or dark, in English or Chinese; the Android app connects to the same instance.',
        items: {
            notes: {
                title: 'Rich text and Markdown',
                body: 'WYSIWYG rich text, or Markdown with source, split and preview views. Tables, code blocks, task lists, LaTeX math and Mermaid diagrams.',
            },
            outline: {
                title: 'Outline and full-screen reading',
                body: 'Jump to any heading from the outline, or read full screen with nothing but the text. On the web and in the app; shared pages have an outline too.',
            },
            library: {
                title: 'Folders, search, trash',
                body: 'Nested folders, pinning and full-text search; the trash keeps notes for 30 days by default. Export to ZIP, import Markdown.',
            },
            sharing: {
                title: 'Share links that expire',
                body: 'Share a normal note as a read-only link with an expiry and an optional password. Revoke it any time.',
            },
            vault: {
                title: 'Private notebook',
                body: 'Opened with a second password or a passkey, or your fingerprint in the app. Contents, titles and folder names are encrypted on your device.',
            },
            otp: {
                title: 'Authenticator',
                body: 'Two-step verification codes, in the app only, end-to-end encrypted. Import from Google Authenticator, Aegis, 2FAS, Ente Auth and more.',
            },
            attachments: {
                title: 'Attachments and backups (optional)',
                body: 'With R2, add images, videos and files and back up on a schedule. Everything else works without it.',
            },
            limits: {
                title: 'Limits you set',
                body: "Your own caps on storage and daily usage, below the free plan's by default. At a cap it degrades as planned (write protection, for example) and notes stay readable.",
            },
        },
    },
    data: {
        title: 'Your data stays in your own Cloudflare account',
        intro: 'An instance is a Worker and a D1 database in your account, plus an R2 bucket for attachments. No third party in between.',
        normal: {
            title: 'Normal notes',
            tag: 'Readable on the server',
            points: [
                'Stored unencrypted in D1, so they can be searched and shared.',
                'A forgotten master password can be reset through your Cloudflare account.',
                'Anyone who can sign in to your Cloudflare account can read them.',
            ],
        },
        vault: {
            title: 'Private notebook',
            tag: 'End-to-end encrypted',
            points: [
                'Encrypted only on your device (XChaCha20-Poly1305, keys derived with Argon2id). Cloudflare only stores ciphertext.',
                'Opened with a second password, the recovery key or a passkey (fingerprint in the app). Until then even titles stay hidden.',
                "Can't be shared or searched on the server. Lose both the second password and the recovery key, and it's gone.",
            ],
        },
        otp: {
            title: 'Authenticator',
            tag: 'End-to-end encrypted',
            points: [
                "In the app only, with no password: unlock it with your fingerprint or your phone's screen lock.",
                'The server only stores ciphertext; it cannot even see your groups or their order.',
                "Move to a new phone with the recovery key or by scanning a code on the old one. Lose every phone and the recovery key, and it's gone.",
            ],
        },
        accountTip:
            'Turn on two-factor authentication for your Cloudflare account: whoever can sign in to it can read normal notes and reset the master password.',
    },
    screenshots: {
        title: 'A look inside',
        intro: 'Click to enlarge.',
        web: 'Web app',
        app: 'Android app',
        appNote: 'Emulator screenshots, sample data.',
        appItems: {
            home: 'Home: recent, folders and notes',
            note: 'Reading view, dark theme',
            edit: 'Editing, toolbar above the keyboard',
            video: 'A video in a note, dark theme',
            swipe: 'Swipe left to pin, move or delete',
            offline: 'Images inserted offline upload once online',
            otp: 'Authenticator: tap a row to show and copy',
            otpAdd: 'Adding an account, dark theme',
        },
        items: {
            diagrams: 'Markdown preview: flowchart, mind map, sequence diagram',
            outline: 'The outline: click a heading to jump to it',
            reader: 'Full-screen reading with the outline',
            dark: 'The rich-text editor, dark theme',
            share: 'A shared page: read-only, with an outline',
            vault: 'The private notebook, unlocked',
            settings: 'Settings: preferences',
            images: 'External images come through your instance, hiding your IP',
            mobile: 'The interface on a phone',
        },
    },
    lightbox: {
        dialog: 'Image viewer',
        carousel: 'carousel',
        slide: 'slide',
        close: 'Close',
        zoom: 'Zoom',
        previous: 'Previous',
        next: 'Next',
        counter: (index: number, total: number) => `Image ${index} of ${total}`,
        error: 'Failed to load the image',
    },
    deploy: {
        title: 'Deploy your own in four steps',
        intro: 'All you need is a Cloudflare account; the free plan is enough. The database and migrations are set up on deploy.',
        steps: {
            account: {
                title: 'Prepare the account',
                body: 'Turn on two-factor authentication. For attachments, enable R2 (needs a payment method; the first 10 GB are free).',
            },
            deploy: {
                title: 'Deploy',
                body: 'Follow "One-click deploy" in the help: choose a region near you and replace the example text in the two secrets. You can also connect a fork yourself, or use the command line:',
                cli: 'yarn install\nyarn wrangler login\nyarn deploy --r2-location apac\n# no attachments: yarn deploy --no-r2',
            },
            secrets: {
                title: 'Add the secrets',
                body: 'Already entered if you used one-click deploy. Otherwise, under Worker → Settings → Variables and Secrets, add `INSTANCE_SECRET` (at least 32 random characters) and `SETUP_TOKEN` (at least 24).',
            },
            claim: {
                title: 'Claim it',
                body: 'Open your instance, claim it with `SETUP_TOKEN` and set your master password, then delete that secret.',
            },
        },
        guide: 'Step-by-step guide',
        readme: 'Deploying, in the README',
    },
    download: {
        title: 'Android app',
        intro: 'Needs Android 10 or later. Update in the app, or download new versions here and install over the old one; your data stays.',
        pending: 'Not released yet.',
        version: (version: string, date: string) => `Version ${version}, released ${date}`,
        abi: {
            'arm64-v8a': '64-bit',
        },
        button: (label: string, size: string) => `Download ${label} (${size} MB)`,
        abiNote: '64-bit (arm64) only.',
        install: {
            title: 'Install',
            steps: [
                'Open this page on your phone and download the package.',
                'Open the file to install. The first time, allow the browser to install unknown apps when prompted.',
                'Open the app, enter your instance address and sign in with your master password.',
            ],
        },
        verify: {
            title: 'Verify the package',
            body: 'The SHA-256 must match the value below: `shasum -a 256 <file>` on macOS and Linux, `Get-FileHash <file>` on Windows. Check the signing certificate with `apksigner verify --print-certs <file>`; it is the same for every version.',
            sha256: (name: string) => `SHA-256 of ${name}`,
            cert: 'SHA-256 fingerprint of the signing certificate',
        },
    },
    status: {
        title: 'Where it stands',
        web: {
            name: 'Web app',
            release: 'Stable',
            body: 'Now at version 1.1.',
        },
        android: {
            name: 'Android app',
            state: 'Released',
            body: 'Now at version 1.1; all four roadmap steps are done:',
            done: 'Done',
            current: 'In progress',
            milestones: {
                m10: {
                    title: 'M10 · Basics',
                    body: 'Connecting, offline reading and writing, sync, the editor, attachments, sharing, app lock.',
                },
                m11: {
                    title: 'M11 · Private notebook',
                    body: 'Encrypted on the phone, fingerprint unlock, no screenshots, locks when the screen turns off.',
                },
                m12: {
                    title: 'M12 · Release 1.0',
                    body: 'Version compatibility, local data protection, receiving shares, a signed package.',
                },
                m13: {
                    title: 'M13 · Authenticator',
                    body: 'End-to-end encrypted, fingerprint unlock, import and export, moving to a new phone.',
                },
            },
        },
        next: {
            name: 'Coming next',
            body: 'No dates yet:',
            developing: 'In development',
            planned: 'Planned',
            onHold: 'On hold',
            items: {
                desktop: {
                    title: 'Desktop app',
                    body: 'macOS first. Read-only for now.',
                },
                ios: {
                    title: 'iOS app',
                    body: 'Depends on demand. Use the web app on iPhone for now.',
                },
            },
        },
        changelog: 'Changelog',
        roadmap: 'Roadmap (Chinese)',
    },
    faq: {
        title: 'Questions',
        more: 'More in Help',
        items: [
            {
                q: 'Does it cost anything?',
                a: "No. It only uses Cloudflare's free plan: Workers, D1 and optionally R2 (needs a payment method; the first 10 GB are free).",
            },
            {
                q: 'Can Cloudflare read my notes?',
                a: 'Normal notes are unencrypted, so anyone who can sign in to your Cloudflare account can read them. The private notebook and the authenticator are end-to-end encrypted; Cloudflare only stores ciphertext.',
            },
            {
                q: 'Can several people share one instance?',
                a: 'No, one instance serves one person.',
            },
            {
                q: 'What if I forget the master password?',
                a: 'Add a temporary `RESET_TOKEN` secret to the Worker, reset at `/recover`, then delete the secret.',
            },
            {
                q: 'Is there a phone app?',
                a: 'Yes, for Android 10 or later: download it above. A desktop app is in development. The iOS app is on hold; use the web app on iPhone.',
            },
        ],
    },
    footer: {
        license:
            'SecureNote is free software, released under the GNU Affero General Public License, version 3 or (at your option) any later version (AGPL-3.0-or-later).',
        privacy:
            "This site uses no cookies; visits are counted with Cloudflare's built-in Web Analytics (no cookies). Cloudflare stores one cookie to tell people from bots (cf_clearance). No third-party scripts, fonts or images; the star count comes from GitHub's API, fetched by your browser without cookies or a referrer.",
        source: 'Source code',
        licenseLink: 'License',
        thirdParty: 'Open-source licenses',
        changelog: 'Changelog',
        copyright: '© 2026 Max Sky',
    },
    licenses: {
        title: 'Open-source licenses',
        intro: 'The open-source software this site uses. Open one to read its license.',
        failed: "Couldn't connect to the server. Licenses not loaded.",
        retry: 'Retry',
        close: 'Close',
    },
    help: {
        metaTitle: 'Help · SecureNote',
        description:
            'How to use SecureNote: deploying and maintaining an instance, writing notes, sharing, private notebooks, the authenticator, the app and security settings.',
        pageTitle: (title: string) => `${title} · SecureNote Help`,
        title: 'Help',
        intro: 'Step-by-step guides to deploying, using and maintaining SecureNote.',
        contents: 'Contents',
        home: 'Help home',
        failed: 'Could not reach the server to load this article.',
        retry: 'Retry',
        groups: {
            start: 'Getting started',
            notes: 'Notes and sharing',
            vault: 'Vault',
            otp: 'Authenticator',
            app: 'App',
            security: 'Security and sign-in',
            maintain: 'Maintaining your instance',
        },
    },
    notFound: {
        metaTitle: 'Page not found · SecureNote',
        title: 'Page not found',
        body: 'The link may be wrong, or the page has moved.',
        home: 'Back to the home page',
    },
};

export default en;
