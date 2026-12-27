# Photobooth

Aplikasi statis untuk dua strip foto. Semua foto dan klip diproses di memori browser. Muat ulang halaman untuk menghapus sesi. Foto dari galeri dipakai di editor dan strip, tetapi berkas aslinya tidak dimasukkan ke ZIP.

Gunakan Node.js 24 dan jalankan `npm ci`, lalu `npm run dev`. Kamera membutuhkan localhost atau HTTPS. Jalankan `npm test` untuk logika urutan, crop, mask, perekaman dan ZIP, lalu `npm run build` untuk pemeriksaan tipe dan build statis ke dist.

## Album

Aplikasi menyediakan beberapa frame di `src/albums/` (saat ini **Alkateri**, **Daniel Caesar**, **Dongker**, dan **FSTVLST**). Salin struktur salah satu folder album ke folder baru untuk menambah frame berikutnya. Ekspor konfigurasi default dari `index.ts` dengan nama, aksen, ukuran kanvas, dan daftar kotak pembatas slot pada strip kiri dalam piksel. Rasio setiap slot mengikuti lebar dan tingginya. Setiap slot mewakili satu pose, minimal dua. Secara default, salinan kanan bergeser setengah lebar kanvas. Gunakan `rightSlots` untuk menentukan posisi kanan secara terpisah. FSTVLST memakai `sequentialLeft` agar kiri selalu 1–2–3 dan kanan diacak tanpa duplikasi dengan urutan berbeda dari kiri. Urutan disimpan di memori sampai sesi berakhir.

Sediakan `mask.png` serta overlay dan preview dalam format ringan (saat ini `overlay.webp` lossless dan `preview.webp`) seukuran kanvas, serta opsional `thumb.webp` kecil untuk pratinjau kartu pemilih agar muatan awal tetap ringan (aset `mask.png` dan `overlay.webp` dimuat malas saat frame dipilih/dimulai). Mask putih di atas hitam menentukan bentuk slot untuk interaksi dan panduan kamera. Overlay harus transparan di area mask dan menutup bagian lain. Preview menampilkan hasil dengan slot hitam. Pemilih frame di beranda muncul otomatis mulai dua album.

## Pemeriksaan browser

Untuk uji integrasi dengan Chrome dan Playwright yang sudah terpasang global, jalankan server lokal lalu gunakan `NODE_PATH=$(npm root -g) node tests/browser.cjs`. Skrip memakai kamera simulasi dengan teks dan warna asimetris untuk memeriksa orientasi foto dan klip. Pemeriksaan perangkat fisik tetap diperlukan untuk perilaku Safari dan kamera asli.

Foto galeri dengan sisi lebih dari 3200 piksel diperkecil lebih awal lewat decoder (header JPEG/PNG/WebP dan `ispe` HEIC/AVIF diperiksa sebelum decode penuh), memakai salinan kerja JPEG di editor dan strip, dan berkas asli galeri tidak dimasukkan ke ZIP. Strip tetap di-encode sebagai PNG dan otomatis mencoba JPEG bila encoder PNG gagal. Kamera depan mencerminkan preview, foto dan klip secara horizontal. Kamera belakang dan gambar galeri mempertahankan orientasi. Bila browser tidak melaporkan arah kamera, aplikasi mengikuti arah yang dipilih. Jika browser tidak mendukung `canvas.captureStream`, klip kamera depan tetap direkam tanpa cermin dan pengguna diberi tahu.

Setelah semua pose terisi, editor strip langsung terbuka. Frame yang dipilih di awal sesi terkunci selama edit, take ulang, navigasi, dan ekspor; untuk memilih frame lain, mulai sesi baru dari beranda. **Selesai** bisa langsung ditekan tanpa mengubah crop. Setiap slot punya posisi dan zoom sendiri. Ketuk slot atau thumbnail **Pose 1–3** lalu pilih **Take ulang Pose N** untuk mengambil ulang 1 pose saja (mengganti kedua slot kiri & kanan pose tersebut dan menjaga pose serta crop lainnya tetap utuh, dengan tombol **Batal** untuk kembali tanpa mengubah pose lama). **Selesai** menyiapkan ZIP di perangkat (dengan batas waktu tegas dan fallback ke ZIP foto + klip kamera bila perekaman video strip tidak didukung di perangkat) lalu memutar strip live. Saat siap, **Unduh** langsung memicu unduhan ZIP secara sinkron tanpa memutus _user gesture_ atau mencabut Object URL sebelum sesi ditutup.

- Tolak kamera dan isi dari galeri. Pastikan foto langsung terbuka setelah semua pose terisi.
- Izinkan kamera, isi satu foto dari galeri dan ambil sisanya. Periksa countdown 5 detik, jeda Ganti pose 3 detik dan tombol ulang di jeda serta editor. Pastikan kamera berhenti saat hasil terbuka.
- Pada perangkat dengan MediaRecorder, periksa loop tanpa audio. Uji ulang tanpa MediaRecorder untuk fallback foto. Dengan `prefers-reduced-motion`, layar akhir menampilkan strip statis.
- Geser dan cubit foto, atau gunakan roda mouse. Saat slot terfokus gunakan tombol panah dan + atau -. Periksa bahwa hanya slot yang diedit berubah dan urutan tetap sama sampai ekspor.
- Periksa dimensi strip, video jika tersedia, berkas kamera di ZIP (tanpa berkas galeri), dan permintaan jaringan. Konfirmasi sesi baru dan periksa bahwa semua pose kosong.

## Impor dan flash

Browser mencoba membaca gambar terlebih dahulu. Jika perlu, worker lokal memuat [heic-to 1.6.7](https://www.npmjs.com/package/heic-to/v/1.6.7) (LGPL-3.0, [sumber](https://github.com/hoppergee/heic-to)) untuk HEIC/HEIF atau AVIF dan [UTIF 3.1.0](https://www.npmjs.com/package/utif/v/3.1.0) (MIT) untuk halaman pertama TIFF. Konversi hanya untuk salinan kerja di editor dan strip; berkas sumber galeri tidak dimasukkan ke ZIP. File dibatasi 64 MiB, 64 megapiksel dan 20.000 piksel per sisi. Codec, memori dan dukungan browser tetap memengaruhi keberhasilan impor.

Ikon kilat mengaktifkan pencahayaan selama pengambilan dan perekaman. Kamera depan menggunakan layar putih; kamera belakang menggunakan LED lewat kemampuan torch jika tersedia. Pindah kamera mengembalikan pilihan ke mati. Verifikasi LED fisik dan terang layar di HP karena pengujian otomatis hanya mensimulasikan kemampuan kamera.
