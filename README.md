# Drupal Patch Audit

[![CI](https://github.com/roled-uk/drupal-patch-audit/actions/workflows/ci.yml/badge.svg)](https://github.com/roled-uk/drupal-patch-audit/actions/workflows/ci.yml) [![Licence: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Drupal Patch Audit helps Drupal developers and teams review Composer patches that may no longer be needed. It reads a project's patch definitions and checks referenced Drupal.org issues, including issues migrated to Drupal's GitLab.

- Reads patches from `composer.json`, a configured patches file and `patches.json`.
- Classifies patches as fixed, closed, open, unknown or local, and suggests when to review a fixed or closed patch.
- Uses an optional `composer.lock` to show the locked version and inform the note for fixed issues.
- Prints text, JSON or Markdown reports, with optional exit codes for automation.

## Usage

Node.js 20 or newer is required. Run from a project directory with a `composer.json`:

```sh
npx github:roled-uk/drupal-patch-audit#v1.0.0
```

Pass a project directory or a `composer.json` path to audit another project. From a clone of this repository:

```sh
node bin/drupal-patch-audit.js project/composer.json --markdown
node bin/drupal-patch-audit.js project --json --fail-on any
```

For a scheduled GitHub Actions check, add a workflow to the Drupal project's repository:

```yaml
name: Audit Drupal patches

on:
  schedule:
    - cron: '0 7 * * 1'
  workflow_dispatch:

permissions:
  contents: read

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: '24'
      - run: npx github:roled-uk/drupal-patch-audit#v1.0.0 --fail-on any
```

The checkout supplies the project files. The command needs network access for issue lookups and prints its report to the job log.

## Options

| Option | Description |
| --- | --- |
| `--json` | Print a JSON report with `patches` and `summary` instead of text. |
| `--markdown` | Print a Markdown table instead of text. Cannot be combined with `--json`. |
| `--fail-on CLASS` | Exit with code 1 for `fixed`, `closed`, or `any` (fixed or closed); default `none`. |
| `--concurrency N` | Maximum simultaneous distinct issue lookups; positive integer, default `4`. |
| `--timeout MS` | Timeout for each issue lookup, including migration; positive integer up to 2147483647, default `20000` milliseconds. |
| `--help` | Show help. |
| `--version` | Show the package version. |

Use `--` before a project path beginning with a hyphen. Exit codes are **0** for success, **1** when the selected `--fail-on` class is present, and **2** for a usage or input error. Unknown and local results do not trigger `--fail-on`.

Example text output for a local patch without an issue reference:

```text
Local:
  drupal/example - Fix example
    No issue | Local | local patch file; no issue reference found

1 patch: 0 fixed, 0 closed, 0 open, 0 unknown, 1 local.
```

## Limitations

Issue numbers are recognised from supported Drupal.org and Drupal GitLab URLs, Drupal.org patch filenames, or a `#` or `issue` reference in the description. A local patch with no recognised reference is classified as local; another source without one is unknown. Failed or unrecognised lookups are also unknown and do not fail the run.

The fixed-issue note compares the locked package's release time with the issue's change or closure time. This is a hint, not proof that the patch is included in that release. Review the patch and test its removal before making changes. The tool does not apply or remove patches, check patch contents or inspect a running site.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and tests.

## Security

See [SECURITY.md](SECURITY.md) for vulnerability reporting.

## Licence

[MIT](LICENSE).
