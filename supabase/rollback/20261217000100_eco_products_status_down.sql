-- Mengembalikan katalog produk ke nilai seed 20261214000200.
begin;
update eco.products set status = 'planned' where key in ('accounting', 'expense', 'pos', 'inventory', 'tax');
update eco.products set tagline = 'Kasir, struk, shift, multi-outlet' where key = 'pos';
commit;
