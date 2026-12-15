// Konfigurasi portal RADAR Business Ecosystem.
// Hanya boleh berisi nilai publik.
// DILARANG memasukkan service_role key atau secret.

window.RADAR_CONFIG = Object.freeze({
  // Supabase bersama Radar Business Ecosystem dan Radar Nota.
  supabaseUrl: 'https://renfwkjadjokdsruwrgo.supabase.co',

  // Isi dengan anon public key dari Supabase Dashboard.
  // Jangan gunakan service_role key.
  // Kosong berarti portal tetap memakai mode demo.
  supabaseAnonKey: 'sb_publishable_2sCeF_pYZTIV_RO0lFOzOQ_3J89t7NM',

  // Pembacaan status Premium dari tabel subscriptions lama.
  // Belum diaktifkan sampai pemetaan dan pengujian kolom dikonfirmasi.
  legacy: Object.freeze({
    statusColumn: '',
    activeValues: Object.freeze([]),
    endColumn: ''
  })
});
