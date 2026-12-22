# coolms/theme-admin

[![CI](https://github.com/coolms/theme-admin/actions/workflows/ci.yml/badge.svg)](https://github.com/coolms/theme-admin/actions/workflows/ci.yml)
[![PHP](https://img.shields.io/badge/php-%E2%89%A5%208.5-777bb4)](https://www.php.net/releases/8.5/en.php)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**The CoolMS administration SPA, built with Angular**

A theme is not a module. It owns no domain and no storage: it implements a small
provider port, ships templates and assets, and wires them into the container.
That is why this package extends Symfony's `Bundle` rather than
`AbstractCoolmsBundle`, and why it requires `coolms/core`, the contract, and
not `coolms/coolms`, which is a deployment.

## Installation

```bash
composer require coolms/theme-admin
```

```php
// config/bundles.php
CoolMS\ThemeAdmin\ThemeAdminBundle::class => ['all' => true],
```

```bash
bin/console coolms:theme:install coolms-admin
bin/console coolms:theme:activate coolms-admin
```

## What it is

| | |
|---|---|
| slug | `coolms-admin` |
| front-end stack | `spa` |
| manifest | `theme.yaml` |

## Contracts it implements

- `CoolMS\Core\Theme\ThemeProviderInterface`

Both live in `coolms/core`, so a theme depends on the contract alone.

## Building the libraries it compiles

The admin compiles a set of sibling libraries (`core-angular`, `ui-angular`, `editor-angular` and the others, beside
it as `../../<name>`). Each also builds as a library of its own, against its peers' built `dist/`, so they build in
dependency order:

- `npm run kits:build` (in `angular/`): every library once, in order; it stops at the first that fails and names it.
- `npm run kits:watch`: every library in watch mode, each started after the ones it imports, so an edit to a kit
  rebuilds its `dist/` in a few seconds.

The admin itself compiles the libraries from source, through the paths in `angular/tsconfig.json`.

## Branches

`develop` is the default and where work lands; `main` carries releases. Releases
are tagged as `v2.0.0-alphaN` pre-releases.
