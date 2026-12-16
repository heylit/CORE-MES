-- 4524 D3 (karar 1 a, 16.12): tedarikçinin kalite bilgisi (kritiklik, yetkili distribütör, sertifikalar, son denetim, kalite irtibatı,
-- flow-down notu) firma kimliğiyle tek satırdır; eski Kalite tedarikçi kaydından kopyalanır, eski kayıt silinmez (kopyalanan alanları
-- salt okunur olur). Eşleme 4513 D6 ile aynı: geçerli firmaId varsa yalnız o firma; yoksa iki tarafta kod varsa kod, yoksa ad (tr-TR).
-- Birden çok kayıt aynı firmaya düşerse onaylı listenin bugünkü birleşimi (kategori-onayi listeFirmalari): kritiklik en yükseği, sertifikalar
-- birleşimi, sertifika bitişi en yakını, son denetim en sonu; tek değerli metinler (yetkili, irtibat, not) en son değişen dolu kayıttan.
-- Firmaya bağlanamayan kayıt kopyalanmaz, sayısı NOTICE ile yazılır. İkinci koşu var olan satırı (elle yazılmış dahil) ezmez.
CREATE TABLE IF NOT EXISTS kalite_merkezi_td_kalite_bilgisi (
  firma_id int PRIMARY KEY CONSTRAINT kalite_merkezi_td_kalite_bilgisi_firma REFERENCES musteri_tedarikci_firma (id),
  kritiklik text CONSTRAINT kalite_merkezi_td_kalite_bilgisi_kritiklik CHECK (kritiklik IS NULL OR kritiklik IN ('Kritik', 'Önemli', 'Standart')),
  yetkili_distributor text CONSTRAINT kalite_merkezi_td_kalite_bilgisi_yetkili
    CHECK (yetkili_distributor IS NULL OR yetkili_distributor IN ('Uygulanamaz', 'Evet', 'Hayır')),
  sertifikalar text[] NOT NULL DEFAULT ARRAY[]::text[],
  sertifika_bitisi date,
  son_denetim date,
  kalite_irtibati text CONSTRAINT kalite_merkezi_td_kalite_bilgisi_irtibat
    CHECK (kalite_irtibati IS NULL OR (btrim(kalite_irtibati) <> '' AND length(kalite_irtibati) <= 500)),
  flow_down_notu text CONSTRAINT kalite_merkezi_td_kalite_bilgisi_not
    CHECK (flow_down_notu IS NULL OR (btrim(flow_down_notu) <> '' AND length(flow_down_notu) <= 10000)),
  -- 'gecis': eski kayıttan kopya; 'elle': firma kartında yazıldı.
  kaynak text NOT NULL CONSTRAINT kalite_merkezi_td_kalite_bilgisi_kaynak CHECK (kaynak IN ('gecis', 'elle')),
  kisi_id int CONSTRAINT kalite_merkezi_td_kalite_bilgisi_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT clock_timestamp(),
  surum integer NOT NULL DEFAULT 1
);

-- Kopyalanan eski kayıtlar: bu kayıtların kopyalanan alanlarına genel yazma 409 alır (çift kaynak yok). Bir kayıt adla birden çok firmaya
-- düşebilir (4513 D6 eşlemesi), anahtar ikilidir. Defterdir: satır değişmez, silinmez.
CREATE TABLE IF NOT EXISTS kalite_merkezi_td_kalite_bilgisi_kaynagi (
  kayit_kimligi text NOT NULL,
  firma_id int NOT NULL CONSTRAINT kalite_merkezi_td_kalite_bilgisi_kaynagi_firma REFERENCES kalite_merkezi_td_kalite_bilgisi (firma_id),
  zaman timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (kayit_kimligi, firma_id)
);
CREATE OR REPLACE TRIGGER kalite_merkezi_td_kalite_bilgisi_kaynagi_yalniz_ekleme BEFORE UPDATE OR DELETE ON kalite_merkezi_td_kalite_bilgisi_kaynagi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();

WITH kayit AS (
  SELECT
    kimlik, degistiren_id, degisti,
    CASE WHEN jsonb_typeof(govde->'firmaId') = 'number' AND (govde->>'firmaId') ~ '^[1-9][0-9]{0,9}$' AND (govde->>'firmaId')::bigint <= 2147483647
         THEN (govde->>'firmaId')::int END AS firma_id,
    lower(btrim(coalesce(govde->>'kod', ''), E' \t\r\n ') COLLATE "tr-TR-x-icu") AS kod,
    lower(btrim(coalesce(govde->>'ad', ''), E' \t\r\n ') COLLATE "tr-TR-x-icu") AS ad,
    CASE govde->>'kritik' WHEN 'Kritik' THEN 1 WHEN 'Önemli' THEN 2 WHEN 'Standart' THEN 3 END AS kritik_sira,
    CASE WHEN govde->>'yetkili' IN ('Uygulanamaz', 'Evet', 'Hayır') THEN govde->>'yetkili' END AS yetkili,
    CASE WHEN jsonb_typeof(govde->'serts') = 'array'
         THEN ARRAY(SELECT btrim(e.v #>> '{}') FROM jsonb_array_elements(govde->'serts') AS e(v)
                    WHERE jsonb_typeof(e.v) = 'string' AND btrim(e.v #>> '{}') <> '') ELSE ARRAY[]::text[] END AS serts,
    CASE WHEN jsonb_typeof(govde->'sertBitis') = 'string' AND (govde->>'sertBitis') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN (govde->>'sertBitis')::date END AS sert_bitis,
    CASE WHEN jsonb_typeof(govde->'sonDenetim') = 'string' AND (govde->>'sonDenetim') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN (govde->>'sonDenetim')::date END AS son_denetim,
    nullif(btrim(CASE WHEN jsonb_typeof(govde->'iletisim') = 'string' THEN govde->>'iletisim' END), '') AS iletisim,
    nullif(btrim(CASE WHEN jsonb_typeof(govde->'not') = 'string' THEN govde->>'not' END), '') AS notu
  FROM kalite_merkezi_belge WHERE koleksiyon = 'sup' AND govde IS NOT NULL
), firma AS (
  SELECT id, lower(btrim(coalesce(kod, ''), E' \t\r\n ') COLLATE "tr-TR-x-icu") AS kod, lower(btrim(ad, E' \t\r\n ') COLLATE "tr-TR-x-icu") AS ad
  FROM musteri_tedarikci_firma WHERE tur IN ('tedarikci', 'ikisi')
), bag AS (
  SELECT f.id AS fid, k.*
  FROM kayit k JOIN firma f
    ON (k.firma_id IS NOT NULL AND f.id = k.firma_id)
    OR (k.firma_id IS NULL AND CASE WHEN f.kod <> '' AND k.kod <> '' THEN f.kod = k.kod ELSE k.ad <> '' AND f.ad = k.ad END)
), birlesik AS (
  SELECT fid,
    (ARRAY['Kritik', 'Önemli', 'Standart'])[min(kritik_sira)] AS kritiklik,
    (array_agg(yetkili ORDER BY degisti DESC, kimlik) FILTER (WHERE yetkili IS NOT NULL))[1] AS yetkili,
    ARRAY(SELECT DISTINCT s FROM bag b2, unnest(b2.serts) AS s WHERE b2.fid = bag.fid ORDER BY s) AS serts,
    min(sert_bitis) AS sert_bitis,
    max(son_denetim) AS son_denetim,
    (array_agg(iletisim ORDER BY degisti DESC, kimlik) FILTER (WHERE iletisim IS NOT NULL))[1] AS iletisim,
    (array_agg(notu ORDER BY degisti DESC, kimlik) FILTER (WHERE notu IS NOT NULL))[1] AS notu,
    (array_agg(degistiren_id ORDER BY degisti DESC, kimlik))[1] AS kisi,
    max(degisti) AS zaman
  FROM bag GROUP BY fid
), eklenen AS (
  INSERT INTO kalite_merkezi_td_kalite_bilgisi
    (firma_id, kritiklik, yetkili_distributor, sertifikalar, sertifika_bitisi, son_denetim, kalite_irtibati, flow_down_notu, kaynak, kisi_id, zaman)
  SELECT fid, kritiklik, yetkili, serts, sert_bitis, son_denetim, iletisim, notu, 'gecis', kisi, coalesce(zaman, clock_timestamp())
  FROM birlesik
  ON CONFLICT (firma_id) DO NOTHING
  RETURNING firma_id
)
INSERT INTO kalite_merkezi_td_kalite_bilgisi_kaynagi (kayit_kimligi, firma_id)
SELECT DISTINCT b.kimlik, b.fid FROM bag b
WHERE EXISTS (SELECT 1 FROM eklenen e WHERE e.firma_id = b.fid)
   OR EXISTS (SELECT 1 FROM kalite_merkezi_td_kalite_bilgisi k WHERE k.firma_id = b.fid AND k.kaynak = 'gecis')
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  bagsiz bigint;
  coklu bigint;
BEGIN
  SELECT count(*) INTO coklu FROM (
    SELECT kayit_kimligi FROM kalite_merkezi_td_kalite_bilgisi_kaynagi GROUP BY kayit_kimligi HAVING count(*) > 1) c;
  IF coklu > 0 THEN
    RAISE NOTICE 'kalite_merkezi_td_kalite_bilgisi: % eski tedarikçi kaydı aynı ad ya da kodlu birden çok firmaya kopyalandı; firma kartlarında denetlenir.', coklu;
  END IF;
  SELECT count(*) INTO bagsiz FROM kalite_merkezi_belge b
  WHERE b.koleksiyon = 'sup' AND b.govde IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM kalite_merkezi_td_kalite_bilgisi_kaynagi k WHERE k.kayit_kimligi = b.kimlik);
  IF bagsiz > 0 THEN
    RAISE NOTICE 'kalite_merkezi_td_kalite_bilgisi: % eski tedarikçi kaydı firmaya bağlanamadı, kopyalanmadı; Kalite Merkezi > Tedarikçiler listesinde firmaya bağlanır.', bagsiz;
  END IF;
END $$;
