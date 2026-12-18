# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-18

### Changed
- Upgraded notification email templates (`NEW_EXPENSE`, `SETTLEMENT_PENDING`, `SETTLEMENT_CONFIRMED`, and fallback `default`) to notification-first subjects and preheaders surfacing key amounts, titles, and counterparties immediately in inbox previews.
- Added a hidden padded preheader `<div>` at the top of the email `<body>` (`&#847;&zwnj;&nbsp;` padding) so mobile and webmail clients display notification context instead of the brand slogan.
- Sanitized CR/LF (`\r\n`) sequences into single spaces for plain-text `subject`, `preheader`, and `text` outputs while keeping HTML entity escaping scoped strictly to `html` rendering.
- Guarded `notifier/worker.js` database pool initialization and polling loop behind an entrypoint check and exported `renderEmailTemplate` for side-effect-free unit testing.
- Bumped root `package.json` and `notifier/package.json` versions to `1.1.0`.

### Added
- Plain-text (`text`) email payloads returned from `renderEmailTemplate(job)` and passed to `resend.emails.send(...)` alongside `html`.

## [1.0.0] - 2026-12-17

### Added
- Real-time bilateral P2P expense tracker and roommate cost-sharing web application (React 19, TypeScript, Vite, Tailwind CSS, Supabase).
- Four expense split modes, pairwise debt netting, min-cash-flow debt cycle elimination, two-step bilateral settlement confirmation, receipt attachments, and UTF-8 BOM CSV export.
- Asynchronous PostgreSQL outbox email notifier microservice (`notifier/worker.js`) with Resend integration and RTL dark-mode HTML email templates.
- PWA offline support, MIT `LICENSE`, and GitHub Actions CI workflow.
