-- 4428: Logo kayıt numarası dönem (sipariş) ya da firma (teklif) tablosunda tekildir; dönem değişince numaralar baştan başlar. CORE'a bağ ve
-- Logo'dan alınan kaydın tekilliği firma ve dönemle ayrılır. Yalnız ekler: yeni sütunlar boş başlar (eski satırın dönemi bilinmiyor),
-- hiçbir satır değişmez, silinmez.

-- Giden kutusu: Logo kaydının firma ve dönemi, bilindiği yerde yazılır. Teklif dönemsizdir (yalnız firma).
ALTER TABLE logo_giden
  ADD COLUMN logo_firma int CONSTRAINT logo_giden_logo_firma CHECK (logo_firma IS NULL OR logo_firma > 0),
  ADD COLUMN logo_donem int CONSTRAINT logo_giden_logo_donem CHECK (logo_donem IS NULL OR (logo_donem > 0 AND logo_firma IS NOT NULL));

-- Otomatik almanın bu firma ve dönemi ilk gördüğü an: dönemi bilinmeyen eski bağ bu andan önceyse başka dönemindir.
ALTER TABLE logo_ayna_imlec ADD COLUMN donem_baslangic timestamptz;

-- CORE'a bağlı fiş (CORE'un gönderdiği ya da elle bağlanan) aynada "bagli" satırı olarak görünür; CORE kaydı dolu, alınma anı yok.
ALTER TABLE logo_ayna DROP CONSTRAINT logo_ayna_durum;
ALTER TABLE logo_ayna ADD CONSTRAINT logo_ayna_durum CHECK (durum IN ('salt', 'bekliyor', 'alindi', 'hata', 'bagli'));
ALTER TABLE logo_ayna DROP CONSTRAINT logo_ayna_alinan;
ALTER TABLE logo_ayna ADD CONSTRAINT logo_ayna_alinan CHECK (
  (durum = 'alindi') = (alinma IS NOT NULL)
  AND (durum IN ('alindi', 'bagli')) = (core_id IS NOT NULL AND core_no IS NOT NULL)
);

-- Logo'dan alınan sıra: aynı Logo kaydı aynı firma ve dönemde ikinci kez alınmaz. Eski satırlar (boş) 0 sayılır, aralarında eskisi gibi tekil.
ALTER TABLE siparisler_logo_gonderim
  ADD COLUMN logo_firma int CONSTRAINT siparisler_logo_gonderim_logo_firma CHECK (logo_firma IS NULL OR logo_firma > 0),
  ADD COLUMN logo_donem int CONSTRAINT siparisler_logo_gonderim_logo_donem CHECK (logo_donem IS NULL OR (logo_donem > 0 AND logo_firma IS NOT NULL));
DROP INDEX siparisler_logo_gonderim_alinan_kayit;
CREATE UNIQUE INDEX siparisler_logo_gonderim_alinan_kayit
  ON siparisler_logo_gonderim (tur, COALESCE(logo_firma, 0), COALESCE(logo_donem, 0), logo_kayit_no) WHERE logodan_alindi;
