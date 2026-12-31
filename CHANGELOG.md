# Changelog

## 0.1.0

- Initial public release as `dsh-meegle`.
- Adds a **Requirements** sidebar panel for Feishu Project (Meegle) work items.
- Reads the configured personal view or, when no view is configured, requirements the current user participates in via MQL.
- Search, requirement type / business line / stage filters, and priority / update-time sorting.
- **Start** opens or reuses a blank DSH session and prefills the requirement details into the composer draft (not sent automatically).
- Supports the Chinese and English UI, host-side 60-second caching and manual refresh.
- Offline test suite with a fake meegle CLI and GitHub Actions CI.
