-- Terminal sayaçları (4564 Çıkan tüpü) ve Etiketler penceresi (4569) emrin bir istasyondan teslimlerini her yenilemede okur;
-- stok_teslim'de üretim emri dizini yokken bu okuma tabloyu tarıyordu. Kısmi: yalnız sayılan durumlar; id sondaki "yeni önce" sırası için.
-- Göç kendi transaction'ında koşar (CONCURRENTLY olamaz); güncellemede sunucu kapalıdır. Satır değişmez.
CREATE INDEX stok_teslim_emir_kaynak_idx ON stok_teslim (uretim_emri_id, kaynak_konum_id, id) WHERE durum IN ('yolda', 'teslim');
