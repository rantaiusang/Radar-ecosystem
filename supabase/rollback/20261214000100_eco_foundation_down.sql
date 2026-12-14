-- Rollback untuk 20261214000100_eco_foundation.sql dan 20261214000200_eco_seed.sql.
-- Hanya menghapus schema "eco" beserta isinya. Tidak ada objek di "public" atau "auth" yang disentuh.
-- PERINGATAN: semua organisasi, anggota, dan langganan ekosistem yang sudah dibuat di eco.* akan hilang.
-- Data Radar Nota (transaksi, langganan Premium, nomor dokumen) tidak berada di schema ini dan tidak terpengaruh.
begin;
drop schema if exists eco cascade;
commit;
