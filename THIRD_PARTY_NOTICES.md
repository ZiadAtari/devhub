# Third-party notices

DevHub's own code is under the MIT License (see [LICENSE](LICENSE)). This file lists the third-party work that DevHub ships
or redistributes, and the license each one comes under.

## Code bundled into `DevHub.html`

| Package                                      | Used for                                                | License | Copyright                                |
| -------------------------------------------- | ------------------------------------------------------- | ------- | ---------------------------------------- |
| [js-yaml](https://github.com/nodeca/js-yaml) | YAML parsing in Convert data and the Lockfile inspector | MIT     | Copyright (C) 2011-2015 by Vitaly Puzrin |

Everything else in `package.json` is a development dependency (build, lint and test tooling) and is not
shipped in `DevHub.html`.

## Theme palettes

Some built-in themes in `src/themes/` reuse published colour palettes. The JSON files are DevHub's own,
but the colour values come from these projects:

| Theme                              | Palette                                                | License                                   |
| ---------------------------------- | ------------------------------------------------------ | ----------------------------------------- |
| Catppuccin Mocha, Catppuccin Latte | [Catppuccin](https://github.com/catppuccin/catppuccin) | MIT, Copyright (c) 2021 Catppuccin        |
| Nord, Polar Daylight               | [Nord](https://github.com/nordtheme/nord)              | MIT, Copyright (c) 2016-present Sven Greb |
| Solarized Dark, Solarized Light    | [Solarized](https://github.com/altercation/solarized)  | MIT, Copyright (c) 2011 Ethan Schoonover  |

## Fonts embedded in sample and test Style Packs

The Style Packs under `samples/packs/` and `test/fixtures/packs/` embed WOFF2 fonts as data URIs. All of
them come under the [SIL Open Font License 1.1](https://openfontlicense.org/open-font-license-official-text/),
which allows bundling them with software. Some test packs give a font a pack-specific family name
(for example "Dune Sans"). The font files themselves are unmodified.

| Font              | Used in                      | Copyright                                                                                  |
| ----------------- | ---------------------------- | ------------------------------------------------------------------------------------------ |
| Fraunces          | Botanica                     | Copyright 2020 The Fraunces Project Authors (github.com/undercasetype/Fraunces)            |
| Figtree           | Botanica                     | Copyright 2022 The Figtree Project Authors (github.com/erikdkennedy/figtree)               |
| DM Mono           | Botanica                     | Copyright 2020 The DM Mono Project Authors (github.com/googlefonts/dm-mono)                |
| Orbitron          | Neon Grid                    | Copyright 2018 The Orbitron Project Authors (github.com/theleagueof/orbitron)              |
| Exo 2             | Neon Grid                    | Copyright 2013 The Exo 2 Project Authors (github.com/googlefonts/Exo-2.0)                  |
| Share Tech Mono   | Neon Grid                    | Copyright (c) 2012, Carrois Type Design, Ralph du Carrois                                  |
| Unbounded         | Prism, Patchbay (test)       | Copyright 2022 The Unbounded Project Authors (github.com/googlefonts/unbounded)            |
| Manrope           | Prism                        | Copyright 2019 The Manrope Project Authors (github.com/googlefonts/manrope)                |
| Martian Mono      | Prism                        | Copyright 2020 The Martian Mono Project Authors (github.com/evilmartians/mono)             |
| Readex Pro        | Dune (test)                  | Copyright 2019 The Readex Pro Project Authors (github.com/ThomasJockin/readexpro)          |
| JetBrains Mono    | Dune, Patchbay, Press (test) | Copyright 2020 The JetBrains Mono Project Authors (github.com/JetBrains/JetBrainsMono)     |
| Geist, Geist Mono | Liquid Glass (test)          | Copyright 2024 The Geist Project Authors (github.com/vercel/geist-font)                    |
| Space Grotesk     | Patchbay, Press (test)       | Copyright 2020 The Space Grotesk Project Authors (github.com/floriankarsten/space-grotesk) |
| Archivo           | Press (test)                 | Copyright 2020 The Archivo Project Authors (github.com/Omnibus-Type/Archivo)               |

The sample pack build scripts download these fonts from [Fontsource](https://fontsource.org/) on npm.
If you make your own pack from a sample, keep the font's license with it.
