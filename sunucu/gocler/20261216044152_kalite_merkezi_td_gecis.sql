-- 4513 D6 (karar a, KURGU madde 6a): eski Kalite tedarikçi kaydının "Onay durumu" bugünkü eşlemeyle (kalite-merkezi kurallar.ts
-- tedarikciOnayDurumlari) firma değerlendirme durumuna kopyalanır. Yalnız ekler: durum satırı olan firmaya ve eski kayda dokunmaz; ikinci
-- koşu bir şey değiştirmez. Eşleme: geçerli firmaId varsa yalnız o firma; yoksa iki tarafta kod varsa kod, yoksa ad (baştaki ve sondaki
-- boşluk ile büyük-küçük harf sayılmaz, Türkçe kuralıyla: ICU tr-TR harmanlaması yoksa göç hata verir, sessizce yanlış eşlemez).
-- Firmaya birden çok kayıt bağlanırsa en kısıtlayıcı durum (Onaylı < Şartlı onaylı < Aday < Askıda); kişi ve zaman o kaydın son değişikliğidir
-- (kategori askısının tarihi eskisi gibi kaydın değiştiği an kalır). Boşluk kırpmaya bölünmez boşluk da girer (eski JS trim gibi).
WITH kayit AS (
  SELECT
    CASE WHEN jsonb_typeof(govde->'firmaId') = 'number' AND (govde->>'firmaId') ~ '^[1-9][0-9]{0,9}$' AND (govde->>'firmaId')::bigint <= 2147483647
         THEN (govde->>'firmaId')::int END AS firma_id,
    lower(btrim(coalesce(govde->>'kod', ''), E' \t\r\n\u00A0') COLLATE "tr-TR-x-icu") AS kod,
    lower(btrim(coalesce(govde->>'ad', ''), E' \t\r\n\u00A0') COLLATE "tr-TR-x-icu") AS ad,
    CASE govde->>'onay' WHEN 'Onaylı' THEN 1 WHEN 'Şartlı onaylı' THEN 2 WHEN 'Aday' THEN 3 WHEN 'Askıda' THEN 4 END AS sira,
    degistiren_id, degisti, kimlik
  FROM kalite_merkezi_belge WHERE koleksiyon = 'sup' AND govde IS NOT NULL
), firma AS (
  SELECT id, lower(btrim(coalesce(kod, ''), E' \t\r\n\u00A0') COLLATE "tr-TR-x-icu") AS kod, lower(btrim(ad, E' \t\r\n\u00A0') COLLATE "tr-TR-x-icu") AS ad
  FROM musteri_tedarikci_firma
), bag AS (
  SELECT f.id AS firma_id, k.sira, k.degistiren_id, k.degisti, k.kimlik
  FROM kayit k JOIN firma f
    ON (k.firma_id IS NOT NULL AND f.id = k.firma_id)
    OR (k.firma_id IS NULL AND CASE WHEN f.kod <> '' AND k.kod <> '' THEN f.kod = k.kod ELSE k.ad <> '' AND f.ad = k.ad END)
  WHERE k.sira IS NOT NULL
), secilen AS (
  SELECT DISTINCT ON (firma_id) firma_id, sira, degistiren_id, degisti FROM bag ORDER BY firma_id, sira DESC, degisti DESC, kimlik
), eklenen AS (
  INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, kisi_id, zaman)
  SELECT firma_id, (ARRAY['onayli', 'sartli_onayli', 'aday', 'askida'])[sira], 'gecis', degistiren_id, degisti FROM secilen
  ON CONFLICT (firma_id) DO NOTHING
  RETURNING firma_id, durum, kisi_id, zaman
)
INSERT INTO kalite_merkezi_td_durum_gecmisi (firma_id, onceki_durum, durum, kaynak, gerekce, kisi_id, zaman)
SELECT firma_id, NULL, durum, 'gecis', 'Eski Kalite kaydından geçiş', kisi_id, zaman FROM eklenen;
