# Security policy

## Supported version

Security fixes are applied to the latest tagged release. DeepSeek Harness is a developer preview, so compatibility fixes may require upgrading both DSH and this bundle.

## Reporting a vulnerability

Use a private GitHub security advisory at:

https://github.com/WSL043/dsh-codex-subscription/security/advisories/new

Do not open a public issue containing access tokens, refresh tokens, account identifiers, callback URLs with authorization codes, raw DSH credential data, or private prompts. Include the affected version, operating system, DSH version, a minimal reproduction, and impact. Replace all credentials with unmistakably fake placeholders.

## Trust boundary

- The plugin runs with the privileges of the DSH host process.
- Managed OAuth credentials remain in DSH's host credential service; the optional local Codex source also reads the host machine's existing file-based login.
- The browser settings client uses redacted exact-route RPC handlers inside DSH's native `/api` bridge. On the current DSH host, the carrier authenticates browser/API Peers and checks Host/Origin before dispatch; exact routes require an owner Peer. Native audio endpoints additionally require a matching local Origin/Host. Loopback classification alone is not authentication.
- Login links are restricted to the HTTPS `auth.openai.com` origin before they are returned or opened.
- Usage requests are host-side, use a bounded timeout, refuse redirects, and return parsed quota projections rather than provider payloads.
- Cache telemetry stores no prompts, responses, session IDs, tokens, account IDs, or returned fingerprint hashes. Its per-session state is bounded and process-local.
- The bundle defines no API-key or cross-provider fallback.

Installing any DSH plugin grants its host code access to the services named in its composition. Review the tag or commit you install. Prefer a tagged version or a full commit hash over a moving branch.

## Local Codex login in this fork

The local source resolves `CODEX_HOME/auth.json`, or `~/.codex/auth.json`, on each read. It accepts a selected ChatGPT workspace with access and refresh tokens, ignores API-key logins and malformed data, and does not read the OS keychain. Workspace and plan identity are used for local deduplication; tokens and provider identifiers are not returned to the browser account view.

Refreshing an imported local account can write rotated tokens back to that file. The source retains unrelated fields, writes a temporary file with the existing POSIX permission bits, checks the current file again, and replaces it. It avoids overwriting a detected workspace switch or newer token rotation. The check and rename do not constitute a cross-process transaction.

Removing an imported account suppresses its automatic reimport. Signing out all accounts disables automatic import until the user explicitly chooses **Read local Codex**. A missing or unreadable local file does not block the original browser/device-code login methods.

Do not attach local login files or DSH credential backups to public reports. Automated tests must use an isolated `CODEX_HOME` rather than a developer's real credentials.

## Out of scope

- availability or policy changes in ChatGPT, Codex, OpenAI OAuth, or DeepSeek Harness
- compromised host machines or compromised DSH installations
- secrets deliberately pasted into prompts, logs, issues, or screenshots
- provider billing or quota disputes
