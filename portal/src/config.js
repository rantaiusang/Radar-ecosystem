// Konfigurasi portal. Hanya nilai PUBLIK di sini — jangan pernah menaruh service-role key atau secret.
window.RADAR_CONFIG = {
  // Aplikasi Radar Nota yang sudah berjalan di Blogger (URL persis seperti yang diberikan pemilik).
  notaUrl: 'https://www.radarinvestor.com/p/radar-nota.html?m=1',
  // Persiapan serah-terima organisasi: jika true, portal menambahkan ?radar_org=<id organisasi> ke tautan.
  // DEFAULT MATI: Radar Nota belum membaca parameter ini. Isinya hanya petunjuk (hint), BUKAN bukti identitas;
  // Radar Nota wajib tetap memverifikasi lewat sesi Supabase Auth dan RLS, tidak boleh memercayai parameter URL.
  orgHint: false,

  // Supabase yang SAMA dengan Radar Nota. URL bersifat publik.
  supabaseUrl: 'https://renfwkjadjokdsruwrgo.supabase.co',
  // Isi dengan ANON (publik) key proyek tersebut — Supabase Dashboard > Settings > API > "anon public".
  // JANGAN isi service_role. Selama kosong, portal tetap berjalan dengan DATA CONTOH (mode demo), tidak menyentuh Supabase.
  supabaseAnonKey: '',

  // Pemetaan kolom tabel subscriptions lama untuk MEMBACA status Premium (hanya baca). Kosong = status "tidak diketahui".
  // Contoh setelah kolom dikonfirmasi: { statusColumn: 'status', activeValues: ['active'], endColumn: 'current_period_end' }
  legacy: { statusColumn: '', activeValues: [], endColumn: '' }
};
