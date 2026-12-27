# Photobooth

Aplikasi statis untuk dua strip foto. Semua foto dan klip diproses di memori browser. Muat ulang halaman untuk menghapus sesi. Berkas asli dari galeri bisa memuat metadata lokasi, termasuk di ZIP.

Gunakan Node.js 24 dan jalankan `npm ci`, lalu `npm run dev`. Kamera membutuhkan localhost atau HTTPS. Jalankan `npm test` untuk logika urutan dan batas crop, lalu `npm run build` untuk pemeriksaan tipe dan build statis ke dist.

## Album

Salin struktur `src/albums/alkateri` ke folder baru. Ekspor konfigurasi default dari index.ts dengan nama, aksen, ukuran kanvas dan daftar kotak pembatas slot pada strip kiri dalam piksel. Rasio setiap slot mengikuti lebar dan tingginya. Setiap slot mewakili satu pose, minimal dua. Salinan kanan bergeser setengah lebar kanvas.

Sediakan tiga PNG seukuran kanvas. Mask putih di atas hitam menentukan bentuk slot untuk interaksi dan panduan kamera. Overlay harus transparan di area mask dan menutup bagian lain. Preview menampilkan hasil dengan slot hitam. Katalog muncul otomatis mulai dua album.

## Pemeriksaan browser

- Tolak kamera dan isi dari galeri. Pastikan foto langsung terbuka setelah semua pose terisi.
- Izinkan kamera, isi satu foto dari galeri dan ambil sisanya. Coba ulang saat jeda dan dari hasil. Pastikan kamera berhenti saat hasil terbuka.
- Pada perangkat dengan MediaRecorder, periksa loop tanpa audio. Uji ulang tanpa MediaRecorder untuk fallback foto.
- Geser dan cubit foto, atau gunakan roda mouse. Saat slot terfokus gunakan tombol panah dan + atau -. Periksa kedua salinan setelah mengacak.
- Periksa dimensi PNG, video jika tersedia, berkas asli, ZIP, dan permintaan jaringan. Konfirmasi sesi baru dan periksa bahwa semua pose kosong.
