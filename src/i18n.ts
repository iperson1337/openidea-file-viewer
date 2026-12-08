/** Язык IDE странице не передаётся, поэтому берём язык системы. Без русского и казахского — английский. */
export const russian = /^(ru|kk)\b/i.test(navigator.language);
export const tr = (ru: string, en: string): string => (russian ? ru : en);
document.documentElement.lang = tr("ru", "en");
