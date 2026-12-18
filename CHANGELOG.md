# Changelog

All notable changes to this project are documented here, following the Keep a
Changelog format. Versions follow Semantic Versioning.

## [1.0.0] - 2026-12-18

### Added

- A Composer patch audit for Node.js 20 or newer, with no runtime dependencies or build step.
- Patch definitions from `composer.json`, a configured patches file and `patches.json`, with optional locked package information.
- Drupal.org issue lookup, including issues migrated to Drupal's GitLab, and fixed, closed, open, unknown and local classifications.
- Notes to help review fixed and closed patches, including a release-time comparison for fixed issues.
- Text, JSON and Markdown reports, configurable concurrency and timeouts, and exit codes for automation.
- Tests using the built-in Node.js test runner.

[1.0.0]: https://github.com/roled-uk/drupal-patch-audit/releases/tag/v1.0.0
