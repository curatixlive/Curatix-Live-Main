/**
 * The languages offered in the event form's drop-down.
 *
 * `Event.language` is a free-text column, so this list is a convenience and
 * not an allow-list: an organizer can always choose "Other" and type their own,
 * and an event saved with a value that is not here reopens in that custom mode
 * instead of losing the text.
 */
export const EVENT_LANGUAGES = [
  'English',
  'Telugu',
  'Hindi',
  'Tamil',
  'Kannada',
  'Malayalam',
  'Marathi',
  'Bengali',
  'Gujarati',
  'Punjabi',
  'Urdu',
  'Odia',
] as const;

export const isListedLanguage = (value: string): boolean =>
  (EVENT_LANGUAGES as readonly string[]).includes(value);
