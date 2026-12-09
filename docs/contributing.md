# Contributing

Contributions of all types are welcome:

- **Report bugs and suggest features**: Open an issue and describe what happened, what you expected and which OS you are on.
- **Add or improve translations**: No deep knowledge of the codebase needed ([See the translation guide](./translations.md) for more).
- **Create and share themes**: [See the theme guide for more](./themes/README.md).
- **Write code**: Fix bugs or build features.

## ⚠️ Before you open a pull request

- For larger changes, please open an issue first so we can agree on the approach before you put in the work.
- Read the [project architecture](./project_structure.md) to find your way around the code.
- Keep pull requests focused on one change and describe what it does and why.
- Make sure to keep your code well documented.
- Make sure the checks pass:

  ```bash
  npm run typecheck
  npm run lint
  npm test
  ```

- If you add a new keyboard shortcut, add it to the [shortcut list](./keyboard_shortcuts.md)

## Third Party Licences

Every library that ends up in the built app is listed with its license text in [THIRD-PARTY-LICENSES.txt](../THIRD-PARTY-LICENSES.txt). After adding, removing or updating a dependency, or copying code or icons from elsewhere into the source (add those to `MANUAL` in [scripts/third-party-licenses.mjs](../scripts/third-party-licenses.mjs)), generate it again:

```bash
npm run licenses
```