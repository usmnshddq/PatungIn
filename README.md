# PatungIn

PatungIn adalah aplikasi web untuk menghitung split bill/paturan makan bersama, dengan pemindai struk (OCR) yang mengekstrak item pembelian, metadata, dan ringkasan tagihan secara terstruktur.

## Arsitektur

| Bagian | Teknologi | Lokasi |
| --- | --- | --- |
| Frontend | Vite 8 + JavaScript (vanilla, multi-page: `index.html` & `workspace.html`) | `frontend/` |
| Backend API | Cloudflare Worker (ES module) + Wrangler | `backend/` |
| Parser struk | Modul JavaScript murni yang dipakai frontend & Worker | `shared/receipt-parser.js` |
| OCR | Tesseract.js v7 berjalan di browser (model diambil dari CDN saat pertama dipakai) | `frontend/src/modules/receipt-scanner.js` |
| Database / Auth | Tidak digunakan; aplikasi sepenuhnya client-side + API stateless | - |

Alur OCR di production:

1. Browser membaca foto struk memakai Tesseract.js.
2. Saat pengguna menekan "Gunakan Hasil OCR", frontend memanggil `POST /api/receipt/parse` di backend.
3. Backend memvalidasi request lalu memparsing teks dengan parser yang sama (`shared/receipt-parser.js`).
4. Jika backend tidak dapat dijangkau, frontend otomatis memakai parser lokal sebagai fallback agar fitur tetap berjalan.

Tidak ada database, file storage, atau kredensial pihak ketiga.

### Endpoint backend

- `GET /` - informasi aplikasi (hanya saat Worker API dijalankan terpisah; pada deployment gabungan `/` dilayani frontend).
- `GET /api/health` - health check.
- `POST /api/receipt/parse` - parsing teks OCR menjadi `{ receipt }` terstruktur (metadata, item, ringkasan, validasi). Body JSON: `{ "text": string, "ocr"?: object }`, maksimal 20.000 karakter teks dan 64 KB body.
- `OPTIONS *` - preflight CORS untuk origin yang diizinkan.

CORS memakai allowlist. Request same-origin selalu diizinkan; origin lain hanya diizinkan jika terdaftar di `ALLOWED_ORIGINS`. Untuk development lokal contohnya ada di `backend/.dev.vars.example`.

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

Menjalankan build production frontend + backend dalam satu origin lokal:

```bash
cd frontend
npm run build

# dari root repo, memakai Wrangler yang terpasang di backend
cd ../backend
npx wrangler dev --config ../wrangler.toml --port 8787 --ip 127.0.0.1
# buka http://127.0.0.1:8787/
```

## Environment variables

| Variabel | Lokasi | Wajib | Keterangan |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | frontend (build-time) | tidak | URL publik backend Worker tanpa trailing slash, misalnya `https://patungin-api.<subdomain>.workers.dev`. Kosongkan untuk deployment satu Worker (same-origin) atau saat dev lokal (otomatis memakai `http://127.0.0.1:8787`). |
| `ALLOWED_ORIGINS` | backend (Worker var/secret) | tidak untuk same-origin | Daftar origin frontend yang dipisahkan koma untuk akses lintas origin (misalnya `https://patungin.pages.dev`). Request same-origin tidak memerlukan ini. |

Jangan pernah commit `.env`, `.env.*` selain `.env.example`, `.dev.vars`, atau token Cloudflare/GitHub.

## Deployment Cloudflare

### Opsi utama: satu Worker (frontend static assets + API)

Konfigurasi ada di `wrangler.toml` root. Worker `patungin` melayani file statis hasil build frontend dan route `/api/*` dari backend pada origin yang sama, sehingga tidak ada masalah CORS dan cukup satu deployment.

```bash
# 1. Build frontend (biarkan VITE_API_BASE_URL kosong agar API memakai origin yang sama)
cd frontend
npm ci
npm run build

# 2. Deploy dari root repo
cd ..
cd backend
npx wrangler deploy --config ../wrangler.toml
```

Login terlebih dahulu dengan `npx wrangler login` (atau set `CLOUDFLARE_API_TOKEN` dan `CLOUDFLARE_ACCOUNT_ID` untuk CI). Untuk deployment preview tanpa akun yang sudah login, Wrangler mendukung `npx wrangler deploy --config ../wrangler.toml --temporary`; akun sementara dan URL klaim harus segera diklaim ke akun Cloudflare permanen dalam 60 menit.

### Opsi alternatif: Pages (frontend) + Worker terpisah (backend)

1. **Frontend - Cloudflare Pages**
   - Root directory: `frontend`
   - Build command: `npm ci && npm run build`
   - Output directory: `dist`
   - Environment variable: `VITE_API_BASE_URL=https://<nama-worker>.<subdomain>.workers.dev`
2. **Backend - Cloudflare Worker terpisah**
   - Directory: `backend`
   - Deploy: `npx wrangler deploy`
   - Worker name: `patungin-api` (`backend/wrangler.toml`)
   - Var `ALLOWED_ORIGINS` harus berisi origin Pages production.

## Pengujian

```bash
node --test tests/receipt-parser.test.mjs tests/backend-parse.test.mjs
cd frontend && npm run build
cd ../backend && npx wrangler deploy --dry-run --outdir dist
cd ../backend && npx wrangler deploy --config ../wrangler.toml --dry-run --outdir dist-combined
```

## Keamanan

- Validasi tipe & ukuran file upload (JPG/PNG/WEBP, maksimal 10 MB) dilakukan di frontend.
- Endpoint parse memvalidasi `Content-Type`, ukuran body (maks. 64 KB), ukuran teks (maks. 20.000 karakter), dan origin CORS.
- Respons API memakai `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, dan `Cache-Control: no-store`.
- Header keamanan statis frontend diatur di `frontend/public/_headers` (nosniff, frame deny, referrer policy, permissions policy, cache immutable untuk aset).
- Tidak ada secret yang ditanam di source code.
