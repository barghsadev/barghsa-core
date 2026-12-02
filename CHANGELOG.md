# Changelog

## Unreleased

### Fixed

- Solar request drafts keep the building completion date when the same day is selected again.
- Staff solar postal forms use distinct dispatch and receipt notes, with examples and a 1,000-character counter in English and Persian.
- Dashboard links open the unpaid-invoice and active-contract views directly.
- The contract list waits for the selected filters to load before showing empty-state actions. Clearing search filters keeps the active-contract view.
- Electricity order payment summaries group the total, paid, refunded, and remaining amounts for screen readers.

### End-to-end tests

- Updated electricity receipt and refund fixtures, saving-plan hardware selection, and solar draft and postal tests to use the current workflows.
- Updated English and Persian browser coverage for profile switching, notifications, contract filters, and staff queue recovery.
- Updated live admin tests for searchable controls, contract template versioning, private favicon uploads, gift-code reactivation, and failed-job resolution. Queue tests wait for matching results before opening a record or reviewing a change.
