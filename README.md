# PatungIn

PatungIn adalah aplikasi web untuk menghitung split bill/paturan makan bersama, dengan pemindai struk (OCR) yang mengekstrak item pembelian, metadata, dan ringkasan tagihan secara terstruktur.

## Arsitektur

| Bagian | Teknologi | Lokasi |
| --- | --- | --- |
| Frontend | Vite 8 + JavaScript (vanilla, multi-page: `index.html` & `workspace.html`) | `frontend/` |
| Backend API | Cloudflare Worker (ES module) + Wrangler | `backend/` |
| Parser struk | Modul JavaScript murni yang dipakai frontend & Worker | `shared/receipt-parser.js` |
| OCR | Tesseract.js v7 berjalan di browser | `frontend/src/modules/receipt-scanner.js` |
| Database / Auth | Tidak digunakan; aplikasi sepenuhnya client-side + API stateless | - |

Tidak ada database, file storage, atau kredensial pihak ketiga. OCR berjalan di browser pengguna dan hanya membutuhkan koneksi internet saat pertama kali memuat model bahasa Tesseract.

### Endpoint backend

- `GET /` - informasi aplikasi.
- `GET /api/health` - health check.
- `POST /api/receipt/parse` - parsing teks OCR menjadi `{ receipt }` terstruktur (metadata, item, ringkasan, validasi). Body JSON: `{ "text": string, "ocr"?: object }`, maksimal 20.000 karakter teks.
- `OPTIONS *` - preflight CORS untuk origin yang diizinkan.

CORS memakai allowlist. Di production nilai default diatur lewat `backend/wrangler.toml` (`ALLOWED_ORIGINS`), sedangkan untuk development lokal gunakan `backend/.dev.vars` (contoh di `.dev.vars.example`).

## Menjalankan lokal

```bash
# Terminal 1 - backend
cd backend
npm ci
cp .dev.vars.example .dev.vars   # Windows: copy .dev.vars.example .dev.vars
npm run dev                      # http://127.0.0.1:8787

# Terminal 2 - frontend
cd frontend
npm ci
npm run dev                      # http://localhost:5173/workspace.html
```

Build production frontend:

```bash
cd frontend
npm run build                    # hasil di frontend/dist
```

## Environment variables

| Variabel | Lokasi | Wajib | Keterangan |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | frontend (build-time) | produksi | URL publik backend Worker tanpa trailing slash, misalnya `https://patungin-api.<subdomain>.workers.dev`. Saat dev kosongkan untuk memakai `http://127.0.0.1:8787`. |
| `ALLOWED_ORIGINS` | backend (Worker var/secret) | produksi | Daftar origin frontend yang dipisahkan koma. Di `wrangler.toml` diisi `https://patungin.pages.dev`; sesuaikan bila nama project Pages berbeda. |

Jangan pernah commit `.env`, `.env.*` selain `.env.example`, `.dev.vars`, atau token Cloudflare/GitHub.

## Deployment Cloudflare

Rencana arsitektur:

1. **Frontend - Cloudflare Pages**
   - Repository GitHub: `usmnshddq/PatungIn`
   - Production branch: `main`
   - Root directory: `frontend`
   - Build command: `npm ci && npm run build`
   - Output directory: `dist`
   - Environment variable: `VITE_API_BASE_URL=https://patungin-api.<subdomain>.workers.dev`

2. **Backend - Cloudflare Worker**
   - Directory: `backend`
   - Deploy: `npx wrangler deploy`
   - Worker name: `patungin-api`
   - Var: `ALLOWED_ORIGINS` harus berisi origin Pages production.

3. Hubungkan repository GitHub yang sama ke project Pages dan Worker (Workers Builds), atau deploy Worker via CI/CLI dengan `CLOUDFLARE_API_TOKEN` dan `CLOUDFLARE_ACCOUNT_ID` yang disimpan sebagai secret.

## Pengujian

```bash
node --test tests/receipt-parser.test.mjs tests/backend-parse.test.mjs
cd frontend && npm run build
cd ../backend && npx wrangler deploy --dry-run --outdir dist
```

## Keamanan

- Validasi tipe & ukuran file upload (JPG/PNG/WEBP, maksimal 10 MB) dilakukan di frontend.
- Endpoint parse memvalidasi `Content-Type`, ukuran body (maks. 64 KB), ukuran teks (maks. 20.000 karakter), dan origin CORS.
- Respons API memakai `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, dan `Cache-Control: no-store`.
- Header keamanan statis frontend diatur di `frontend/public/_headers`.
- Tidak ada secret yang ditanam di source code.
