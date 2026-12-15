
  /** Memilih adapter Supabase dan menolak fallback demo di produksi. */
  async function boot() {
    const C = root.RADAR_CONFIG || {};
    root.__bootError = null;

    if (!C.supabaseUrl || !C.supabaseAnonKey) {
      root.__bootError = 'Konfigurasi Supabase belum lengkap.';
      root.RadarData = null;
      return null;
    }

    try {
      if (!root.supabase || !root.supabase.createClient) {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = C.supabaseJsUrl ||
            'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
          script.onload = resolve;
          script.onerror = () => reject(new Error('Gagal memuat Supabase JS.'));
          document.head.appendChild(script);
        });
      }

      const sb = root.supabase.createClient(
        C.supabaseUrl,
        C.supabaseAnonKey,
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        }
      );

      root.RadarSupabaseClient = sb;
      root.RadarData = RadarSupabaseAdapter(sb, C);
      return root.RadarData;

    } catch (e) {
      root.__bootError = e.message || 'Supabase gagal diinisialisasi.';
      root.RadarData = null;
      throw e;
    }
  }

  root.RadarSupabaseAdapter = RadarSupabaseAdapter;
  root.RadarBoot = boot;
})(typeof self !== 'undefined' ? self :
   (typeof globalThis !== 'undefined' ? globalThis : this));
