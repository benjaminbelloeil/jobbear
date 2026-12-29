# Security policy

JobBear handles sensitive data: your inbox (read-only Gmail access), AI provider API keys,
and your job search history. Please report security problems privately.

## Reporting a vulnerability

Use **GitHub's private vulnerability reporting**: the repository's *Security* tab →
*Report a vulnerability*. Please don't open a public issue.

Include what you found, how to reproduce it, and the impact you expect. You'll get an
acknowledgement within 7 days.

## Scope

In scope: authentication and JWT handling, access to emails or API keys, injection, secrets
committed to the repo, and dependency vulnerabilities with a real exploit path.

## Supported versions

JobBear is pre-1.0. Only the latest `main` (the released version) receives fixes.
