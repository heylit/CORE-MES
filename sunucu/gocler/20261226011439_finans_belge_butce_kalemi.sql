-- 4947 madde 22, dilim 2: gider belgesi hangi birimin ve hangi bütçe kaleminin gideri olduğunu taşır. Yalnız ekleme.
-- Eski belgeye değer yazılmaz: boş kalem okurken kategoriden çıkar, boş birim "birimi yazılmamış" okunur.
-- KDV ödemesi ve kredi anaparası gider değildir, gelir belgesinin bütçe kalemi kategorisindedir, iade asıl faturanınkini kullanır.
ALTER TABLE finans_belge
  ADD COLUMN butce_birim_no int REFERENCES ik_departman (no),
  ADD COLUMN butce_kalemi text CONSTRAINT finans_belge_butce_kalemi CHECK (butce_kalemi IN ('uretim_maliyeti', 'personel', 'egitim', 'bakim_kalibrasyon', 'genel_yonetim', 'yatirim')),
  ADD CONSTRAINT finans_belge_butce_yalniz_gider CHECK (
    (butce_birim_no IS NULL AND butce_kalemi IS NULL) OR (yon = 'gider' AND tur <> 'iade' AND kategori NOT IN ('kdv_vergi', 'kredi_anapara')));

ALTER TABLE finans_duzenli_odeme
  ADD COLUMN butce_birim_no int REFERENCES ik_departman (no),
  ADD COLUMN butce_kalemi text CONSTRAINT finans_duzenli_odeme_butce_kalemi CHECK (butce_kalemi IN ('uretim_maliyeti', 'personel', 'egitim', 'bakim_kalibrasyon', 'genel_yonetim', 'yatirim')),
  ADD CONSTRAINT finans_duzenli_odeme_butce_disi CHECK ((butce_birim_no IS NULL AND butce_kalemi IS NULL) OR kategori NOT IN ('kdv_vergi', 'kredi_anapara'));
