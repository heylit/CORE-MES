-- 4024 a (M1): müşteriye taviz ve tamir onay talebi (VIR) kendi kayıt türünde tutulur; kısıt yalnız genişler, satır değişmez.
ALTER TABLE kalite_merkezi_belge DROP CONSTRAINT kalite_merkezi_belge_koleksiyon_degeri;
ALTER TABLE kalite_merkezi_belge ADD CONSTRAINT kalite_merkezi_belge_koleksiyon_degeri CHECK (koleksiyon IN (
  'ncr', 'capa', 'insp', 'dev', 'sup', 'frm', 'lot', 'tpl', 'spc', 'cizim', 'parca', 'kullanici', 'iz', 'belge', 'emir', 'bayrak',
  'settings', 'vir'));
