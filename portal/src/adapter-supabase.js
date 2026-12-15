/** Memilih adapter Supabase dan menolak fallback demo di produksi. */
  async function boot() {
    const C = root.RADAR_CONFIG || {};
    const prevData = root.RadarData || null;
    root.__bootError = null;

    if (!C.supabaseUrl || !C.supabaseAnonKey) {
      root.__bootError = 'Konfigurasi Supabase belum lengkap.';
      root.RadarData = prevData && prevData.mode !== 'supabase' ? prevData : null;
      return null;
    }

    try {
      if (!root.supabase || typeof root.supabase.createClient !== 'function') {
        const target = root.document && (root.document.head || root.document.documentElement);
        if (!target || typeof root.document.createElement !== 'function') {
          throw new Error('DOM tidak tersedia untuk memuat Supabase JS.');
        }

        await new Promise((resolve, reject) => {
          const script = root.document.createElement('script');
          script.src = C.supabaseJsUrl ||
            'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
          script.async = true;
          script.onload = resolve;
          script.onerror = () => reject(new Error('Gagal memuat Supabase JS.'));
          target.appendChild(script);
        });
      }

      if (!root.supabase || typeof root.supabase.createClient !== 'function') {
        throw new Error('Objek Supabase tidak tersedia setelah skrip dimuat.');
      }

      const adapterFn = typeof RadarSupabaseAdapter === 'function'
        ? RadarSupabaseAdapter
        : (typeof root.RadarSupabaseAdapter === 'function' ? root.RadarSupabaseAdapter : null);
      if (!adapterFn) {
        throw new Error('RadarSupabaseAdapter tidak tersedia.');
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
      root.RadarData = adapterFn(sb, C);
      return root.RadarData;

    } catch (e) {
      root.__bootError = (e && e.message) || 'Supabase gagal diinisialisasi.';
      root.RadarData = prevData && prevData.mode !== 'supabase' ? prevData : null;
      return null;
    }
  }
