# Translations

The app supports multiple languages. The app language is picked on first start based on the system language, with default to english.

## Language files

The app's texts are in `src/shared/i18n/locales/`, one JSON file per language.
- `en.json` is the reference: every key is added there first, and any key another language doesn't have yet shows in English.
- To add a language, add its file and an entry to `SUPPORTED_LOCALES` in `src/shared/i18n/index.ts`.

## Keys

Keys have three parts, for example `settings.images.optimize`:

1. Where the text is used: `app` for `src/app/`, the feature's folder name for a feature (`settings`, `editorNote`, `editorWhiteboard`, …), `shared` for `src/shared/`, or `common` for words several features share (`common.untitled`, `common.cancel`).
2. The component or section (`sidebar`, `images`). A view's own title can skip this part (`settings.title`).
3. What the text means, not what it says (`pathUnavailable`, not `notAvailable`), so the key still fits when the wording changes.

Values (a path, a count) go in as named placeholders (`"Saved at \"{path}\""`), never by joining pieces of text, because word order differs between languages.

In a component, use `const { t } = useI18n()`. Outside components, use `i18n.global.t` from `@/shared/i18n`, called when the text is shown, so it follows a language switch. Lists defined in `.ts` files (slash commands, whiteboard tools and styles, colors) hold keys, and the component showing them translates them. Tests run in English, so a tested function may return translated text.

## Other notes

Texts the app saves are written in the language of the moment: a new page is named "Untitled" in it, and the Markdown export uses it for its fallbacks.

## Tests

Two checks keep the translations complete:

- `npm run lint` reports text written straight into a template (also in `title`, `aria-label`, `placeholder`, `alt` and `label`), a `t('…')` key that doesn't exist, a key missing from one of the language files, and a message vue-i18n can't read. Names and units that stay as they are (the theme names, `px`) are listed in `NOT_TRANSLATED` in `eslint.config.js`. It doesn't see text in `.ts` files.
- `npm test` (`src/shared/i18n/locales.test.ts`) checks that every language file has the same keys as `en.json`, and that each message has the same placeholders and as many plural forms (`… | …`) as the English one.