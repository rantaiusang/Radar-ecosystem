begin;

-- Transaksi tidak boleh diubah/dihapus langsung oleh client.
-- Perubahan workflow dilakukan melalui SECURITY DEFINER RPC.
revoke update, delete
on table eco.expense_transactions
from anon, authenticated;

commit;
