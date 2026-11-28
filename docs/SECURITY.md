# Security Model

> Catatan: perlindungan "anti-devtools/anti-debug/anti-tamper" di frontend adalah **deterrent** dan bisa dilewati user yang kontrol browser-nya. Keamanan nyata ditegakkan di backend.

## Backend (Rust) - enforcement

- **Input validation & sanitization**: batas panjang, filter karakter kontrol, deteksi pola payload mencurigakan, sanitasi HTML ke teks.
- **WAF ringan**: inspeksi path/query/body untuk pola SQLi/XSS/path traversal/command injection umum; blokir content-type tidak valid.
- **Anti SQLi**: semua query DB menggunakan parameterized queries (`sqlx` bind), bukan string concatenation.
- **SSRF protection**: hanya `http/https`, blokir localhost/private/internal/metadata IP, resolve DNS dan tolak IP privat; re-check redirect final URL.
- **Rate limiting / anti-DDoS-DoS dasar**: `tower_governor` per-IP + timeout request + body size limit.
- **Anti bot/scanner dasar**: blokir UA scanner umum pada write path, validasi header dasar. (Untuk produksi, tambahkan CAPTCHA/WAF edge seperti Cloudflare/Turnstile).
- **Anti spoof IP / anti proxy header spoofing**: jika peer bukan `TRUSTED_PROXIES`, request dengan header forwarding/proxy (`X-Forwarded-For`, `Forwarded`, `Via`, dll) ditolak. IP client privat/lokal juga bisa diblokir di edge publik.
- **Trusted proxy mode**: saat di belakang reverse proxy tepercaya, set `TRUSTED_PROXIES` agar backend hanya menerima forwarded headers dari proxy tersebut.
- **Auth opsional**: `APP_API_KEY` via header `X-API-Key` untuk endpoint tulis (constant-time compare hash).
- **Security headers**: CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy, COOP/CORP, HSTS.
- **Safe fetch**: timeout, redirect limit, content-type allowlist, max response size.

## Frontend (Astro) - deterrents

- Anti-devtools: deteksi ukuran window, disable context menu/shortcut umum.
- Anti-debug: debugger trap periodik (production only).
- Anti-tamper: deteksi iframe embedding, sinyal global hook; UI dibatasi saat devtools terdeteksi.
- Output escaping: render konten clip dengan escaping untuk mengurangi XSS di UI.

## Hardening produksi yang direkomendasikan

- Jalankan di balik reverse proxy/WAF (Cloudflare, Nginx ModSecurity, rate limit L7).
- Tambahkan CAPTCHA/Turnstile untuk endpoint tulis publik.
- Gunakan secret manager untuk API keys.
- Aktifkan HTTPS end-to-end dan HSTS di edge.
- Logging/audit terpusat + alerting.
- Backup DB dan rotasi key.
