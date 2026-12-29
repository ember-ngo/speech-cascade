/**
 * Browser speech APIs work best with a region. A bare language takes the region the user's browser
 * prefers, so `en` becomes `en-GB` for a British user.
 */
export function withRegion(language: string): string {
  if (language.includes('-')) return language;
  const preferred = navigator.languages?.find((item) => item.startsWith(`${language}-`));
  return preferred ?? (language === 'en' ? 'en-US' : language);
}

export function sameLanguage(a: string, b: string): boolean {
  // Android writes voice languages as en_US.
  return a.split(/[-_]/)[0]?.toLowerCase() === b.split(/[-_]/)[0]?.toLowerCase();
}
