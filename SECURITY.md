# Security Policy

## Supported Versions

Because `postal-unsubscriber` is a Google Apps Script add-on/project tracked on `main` (with `Code.gs`, `appsscript.json`, and supporting docs), security fixes are applied to the current `main` branch rather than backported across multiple release lines.

| Version | Supported |
| ------- | --------- |
| `main` (current) | :white_check_mark: |
| Older snapshots / forks | :x: |

*(If you tag releases later, replace `main` with your active release branches and drop unsupported lines.)*

## Reporting a Vulnerability

Please **do not** disclose suspected security vulnerabilities in public GitHub Issues or pull requests—especially where they could expose Gmail message contents, USPS Informed Delivery digest data, OAuth scopes, or API keys.

- **Where to report:** Use [GitHub Private Vulnerability Reporting](https://github.com/jeremythomaspeters/postal-unsubscriber/security/advisories/new) if enabled on the repository, or open a minimal non-sensitive issue asking for a direct contact channel without including exploit details or sample payloads.
- **What to include:** Affected files (e.g., `Code.gs`, `appsscript.json`), reproduction steps or proof of concept, impact assessment (such as data exposure or privilege escalation), and any suggested mitigation.
- **Response & update cadence:** Expect an acknowledgment within **5 business days**, and status updates at least every **14 days** (or sooner for critical issues) until resolved.
- **Resolution process:**
  - **Accepted:** The issue is triaged by severity, a fix is developed and verified, coordinated disclosure timing is agreed upon, and a patch is merged to `main` (with credit if desired).
  - **Declined:** You will receive a brief explanation of why the report is out of scope or not reproducible (for example, expected Apps Script platform behavior or accepted risk).

## Scope & Data Handling Notes

- **In scope:** OAuth/scope over-permissioning, injection or parsing flaws in email/digest extraction, unintended external requests, secret/token leakage, and authorization bypasses.
- **Out of scope:** Denial-of-service from normal Google Workspace/Apps Script quotas, social engineering against end users, or vulnerabilities in third-party mailers/opt-out endpoints outside this codebase.
- **Related docs:** Review `PRIVACY.md` and `TERMS.md` in this repository for data-handling and usage boundaries.
