// 当前页面的语言和文案。语言由地址决定（utils/locale.ts）。
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import en from '../texts/en';
import zh from '../texts/zh-CN';
import { localeOfPath, type Locale, type Translation } from '../utils/locale';

export type SiteText = Translation<typeof zh>;

const TEXTS: Record<Locale, SiteText> = { en, 'zh-CN': zh };

export function useLocale() {
    const route = useRoute();
    return computed(() => localeOfPath(route.path));
}

export function useSiteText() {
    const locale = useLocale();
    return computed(() => TEXTS[locale.value]);
}
