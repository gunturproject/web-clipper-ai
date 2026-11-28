# Security Notes

## Implemented

- **Rust backend security controls**: input validation/sanitization, parameterized SQLx queries, WAF patterns, body limits, timeout, CORS allowlist, rate limiting, security headers, SSRF protections, anti-spoof/proxy-header hardening.
- **Admin control**: `/api/admin/login` issues short-lived bearer session (hashed in DB). Admin endpoints require bearer token. Admin can only list/delete secret metadata.
- **Encrypted API key storage**: `/api/secrets` stores user-submitted API keys encrypted at rest.
  - Master key from `MASTER_KEY` (32 bytes, hex/base64).
  - Per-record HKDF-SHA256 derived key (random salt, AAD includes record/provider).
  - AES-256-GCM authenticated encryption (random nonce).
  - DB stores ciphertext, fingerprint, last4, metadata only.
- **No plaintext secret exposure**: admin list endpoint never returns ciphertext or plaintext; UI shows metadata only.
- **Password hashing**: admin password uses Argon2 hash.

## Important production caveats

- **Vercel cannot run the Rust Axum server** as a long-running backend. Deploy backend to a secure server/VPS/container platform.
- **SQLite is local-file storage**. For production, use managed encrypted disk/backups and strict host access; consider Postgres + KMS for stronger key management.
- **MASTER_KEY protection is critical**. Store it only in backend env/secret manager; never in frontend/Vercel public env, never in git.
- **Admin/Vercel access**: Vercel/project admins and server admins can still access deployed environment/config if granted. Encryption at rest protects DB contents from casual DB reads, but a fully compromised backend runtime with MASTER_KEY can decrypt. For stronger guarantees use external KMS/HSM, envelope encryption, and split trust.
- **Client-side anti-devtools/anti-console** are deterrents only, not real security.
- Rotate exposed tokens/keys immediately.
