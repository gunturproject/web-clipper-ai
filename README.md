# ClipperAI

Web clipper modern berbasis AI dengan frontend **Astro + TypeScript** dan backend **Rust (Axum)** untuk keamanan dan performa.

## Fitur

- **AI Multi-provider**: Ringkas, ekstrak poin, tag, dan action items lewat OpenAI atau Gemini.
- **Clipper cerdas**: Simpan clip dari URL, teks, atau seleksi manual.
- **Auto Clipper**: Aturan otomatis berbasis keyword/domain/jadwal untuk menangkap konten secara berkala.
- **Backend aman (Rust, hardening)**:
  - Validasi input ketat
  - Proteksi SSRF saat fetch URL (blokir localhost/private network)
  - Rate limiting per IP + timeout/body limit
  - Anti spoof IP & anti proxy-header spoofing (trusted proxy aware)
  - WAF dasar anti payload (SQLi/XSS/path traversal/command injection)
  - API key opsional untuk endpoint tulis
  - Security headers (CSP, HSTS, X-Frame-Options, dll)
- **UI modern & smooth**: Tema gelap/terang, animasi halus, desain responsif.
- **Pencarian & filter**: Cari clip, filter tag/provider/sumber.

## Struktur

```text
.
├── backend/   # Rust Axum API + security + auto clip worker
├── frontend/  # Astro + TypeScript UI
└── .env.example
```

## Konfigurasi

Salin `.env.example` menjadi `.env` di root dan isi key yang diperlukan.

```bash
cp .env.example .env
```

Variabel penting:

- `OPENAI_API_KEY` - API key OpenAI
- `GEMINI_API_KEY` - API key Gemini
- `APP_API_KEY` - opsional, proteksi endpoint tulis
- `ALLOWED_ORIGINS` - origin frontend untuk CORS
- `AUTO_CLIP_INTERVAL_SECS` - interval worker auto clip

## Menjalankan (development)

### 1. Backend Rust

```bash
cd backend
cargo run
```

Backend default di `http://localhost:8080`.

### 2. Frontend Astro

```bash
cd frontend
npm install
npm run dev
```

Frontend default di `http://localhost:4321`.

## Build production

```bash
cd frontend && npm install && npm run build
cd ../backend && cargo build --release
```

Backend dapat melayani API; frontend build (`frontend/dist`) bisa di-deploy statis atau dilayani reverse proxy.

## API ringkas

- `GET /api/health`
- `GET /api/clips?q=&tag=&provider=`
- `POST /api/clips` - buat clip (URL/teks) + opsi AI
- `POST /api/clips/:id/summarize` - ringkas ulang dengan provider
- `DELETE /api/clips/:id`
- `GET /api/rules`
- `POST /api/rules`
- `PATCH /api/rules/:id`
- `DELETE /api/rules/:id`
- `POST /api/clipper/capture` - endpoint cepat untuk bookmarklet/extension

## Catatan keamanan

- Jangan commit `.env` atau API key.
- Gunakan `APP_API_KEY` jika endpoint diekspos publik.
- Backend memblokir fetch ke alamat private/loopback untuk mengurangi risiko SSRF, dan memblokir proxy/forwarded-header spoofing dari peer tidak tepercaya.
- Rate limit bawaan aktif; sesuaikan untuk deployment produksi.

## Lisensi

MIT
