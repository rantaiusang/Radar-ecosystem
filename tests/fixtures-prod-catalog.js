// Baris eco.plans dan eco.products seperti hasil audit produksi (Tahap 1A). Dipakai hanya oleh tes.
// ASUMSI yang belum dikonfirmasi dari database: features.modules berbentuk array nama modul, dan batas berada
// langsung di features (max_users, ...). Bentuk lain (objek {modul:true}, features.limits) diuji terpisah.
const ALL = ['nota', 'expense', 'accounting', 'pos', 'inventory', 'crm', 'tax'];
module.exports = {
  plans: [
    { key: 'free', name: 'Free', price_monthly: 0, trial_days: 0, is_active: true,
      features: { max_users: 1, max_branches: 1, max_departments: 1, max_organizations: 1, max_transactions_monthly: 50, storage_gb: 1, retention_days: 30, modules: ['nota'] } },
    { key: 'starter', name: 'Starter', price_monthly: '99000', trial_days: 7, is_active: true,
      features: { annual_price: 1009800, max_users: 3, max_branches: 1, max_departments: 3, max_organizations: 1, max_transactions_monthly: 500, storage_gb: 5, retention_days: 365, modules: ['nota', 'expense'] } },
    { key: 'professional', name: 'Professional', price_monthly: 299000, trial_days: 0, is_active: true,
      features: { annual_price: 3049800, max_users: 10, max_branches: 2, max_departments: 10, max_organizations: 3, max_transactions_monthly: 5000, storage_gb: 20, retention_days: 1095, modules: ALL } },
    { key: 'business', name: 'Business', price_monthly: 799000, trial_days: 0, is_active: true,
      features: { annual_price: 8149800, max_users: 50, max_branches: 10, max_departments: -1, max_organizations: 10, max_transactions_monthly: 50000, storage_gb: 100, retention_days: 1825, modules: ALL.concat(['hr', 'sign', 'api', 'approval']) } },
    { key: 'enterprise', name: 'Enterprise', price_monthly: 0, trial_days: 0, is_active: true,
      features: { custom_contract: true, annual_price: 0, max_users: -1, max_branches: -1, max_departments: -1, max_organizations: -1, max_transactions_monthly: -1, storage_gb: -1, retention_days: -1, modules: ALL.concat(['hr', 'sign', 'erp', 'api', 'approval']) } },
    { key: 'premium', name: 'Premium', price_monthly: 59000, trial_days: 7, is_active: false, features: { modules: ['nota'] } }
  ],
  products: [
    { key: 'nota', name: 'Radar Nota', status: 'live', sort_order: 0, tagline: 'Nota' },
    { key: 'accounting', name: 'Radar Accounting', status: 'beta', sort_order: 1, tagline: 'Pembukuan' },
    { key: 'expense', name: 'Radar Expense', status: 'beta', sort_order: 2, tagline: 'Pengeluaran' },
    { key: 'pos', name: 'Radar POS', status: 'beta', sort_order: 3, tagline: 'Kasir' },
    { key: 'inventory', name: 'Radar Inventory', status: 'beta', sort_order: 4, tagline: 'Stok' },
    { key: 'crm', name: 'Radar CRM', status: 'planned', sort_order: 5, tagline: 'Pelanggan' },
    { key: 'hr', name: 'Radar HR', status: 'planned', sort_order: 6, tagline: 'Karyawan' },
    { key: 'tax', name: 'Radar Tax', status: 'beta', sort_order: 7, tagline: 'Pajak' },
    { key: 'sign', name: 'Radar Sign', status: 'beta', sort_order: 8, tagline: 'Dokumen' },
    { key: 'erp', name: 'Radar ERP', status: 'planned', sort_order: 9, tagline: 'ERP' }
  ]
};
