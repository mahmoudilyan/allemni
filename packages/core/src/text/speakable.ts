/**
 * The part of a target a voice should say: the target-language words only.
 * Glosses in brackets, Arabic-script notes, `…` placeholders and bare suffixes like `-lar` are dropped;
 * arrows, slashes and dashes between forms become a sentence break so each form is said on its own.
 */
export function speakableText(text: string): string {
  const spoken = text
    .replace(/\([^()]*\)|\[[^[\]]*\]/gu, ' ')
    .replace(/\p{Script=Arabic}+/gu, ' ')
    // A suffix glued to a placeholder (`…'da`, `...-sAn`) belongs to the missing word.
    .replace(/(?:…|\.{3,}|_{3,})(?:['’-]\p{L}+)*/gu, ' ')
    .replace(/(?<=^|\s)-\p{L}+/gu, ' ')
    .replace(/\s*(?:[→=/—–]|(?<=^|\s)-(?=\s|$))\s*/gu, '. ')
    .replace(/[()[\]]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .replace(/\s+(?=[.,;:!?])/gu, '')
    .replace(/([.,;:!?])\.+/gu, '$1')
    .replace(/([,;:])\1+/gu, '$1')
    .replace(/^[\s.,;:!?]+/u, '')
    .trim()
  return /\p{L}/u.test(spoken) ? spoken : ''
}

export function canSpeak(text: string): boolean {
  return speakableText(text) !== ''
}
