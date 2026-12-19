-- 4620 D2: üretim lotu hazırlıkta doğar (madde 11a). Var olan satırlar değişmez, silinmez: yalnız sütun, kısıt ve işlev.
-- 1) Malzeme isteğine "hazirlandi" durumu (madde 12-4): lot hazırlandı, depoda teslimi bekler; yalnız CHECK listesine ekleme.
-- 2) Aynı konumda parti değişimi (lot devri; Risk D2 plan bakışı, A yolu): HM, kaynak lottan (LT) üretim lotunun kendi partisine tek transfer
--    hareketiyle geçer. Hareketin parti_id'si kaynak, hedef_parti_id hedef partidir; boşsa hedef de parti_id'dir (eski hareketler).
--    Bakiye-defter tetiği, defter farkı seçimi ve veri temizliği hedef tarafta aynı kuralla okur.
-- 3) Lotsuz adımda doğan üretim lotu (kaynak lot boş) eski lot bekleyen kart dizinine çarpmasın (Risk D2 koşul 7).
DO $$
DECLARE istek bigint; hareket bigint;
BEGIN
  SELECT count(*) INTO istek FROM stok_malzeme_istegi;
  SELECT count(*) INTO hareket FROM stok_hareketi;
  RAISE NOTICE 'stok_uretim_lotu_hazirlik: % istek ve % hareket satiri degismez.', istek, hareket;
END $$;

ALTER TABLE stok_malzeme_istegi
  DROP CONSTRAINT stok_malzeme_istegi_durum_degeri,
  ADD CONSTRAINT stok_malzeme_istegi_durum_degeri CHECK (durum IN ('acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi', 'teslim', 'iptal')),
  -- Hazırlanan istek karşılanan miktarı taşır (lot o miktarla doğar); kapanmamıştır, kapatan kişi boş kalır.
  DROP CONSTRAINT stok_malzeme_istegi_teslim_karsilanmis,
  ADD CONSTRAINT stok_malzeme_istegi_teslim_karsilanmis CHECK ((durum IN ('teslim', 'hazirlandi')) = (karsilanan IS NOT NULL));

ALTER TABLE stok_hareketi
  ADD COLUMN hedef_parti_id bigint,
  ADD CONSTRAINT stok_hareketi_hedef_parti_malzemesi FOREIGN KEY (hedef_parti_id, malzeme_id) REFERENCES stok_parti (id, malzeme_id),
  -- Parti değişimi yalnız iki ucu olan harekette (transfer ya da onun geri alması) ve kaynak lotlu iken; kaynakla aynı parti olamaz.
  -- Lotsuz kaynak devredilmez: geri alması hedefi "lotsuz" diye yazamaz (boş hedef parti_id'ye düşer).
  ADD CONSTRAINT stok_hareketi_hedef_parti_kurali CHECK (
    hedef_parti_id IS NULL OR (tur IN ('transfer', 'geri_alma') AND kaynak_konum_id IS NOT NULL AND hedef_konum_id IS NOT NULL
      AND parti_id IS NOT NULL AND hedef_parti_id <> parti_id)
  ),
  DROP CONSTRAINT stok_hareketi_yon,
  ADD CONSTRAINT stok_hareketi_yon CHECK (
    CASE tur
      WHEN 'giris' THEN kaynak_konum_id IS NULL AND hedef_konum_id IS NOT NULL
      WHEN 'sayim_fazla' THEN kaynak_konum_id IS NULL AND hedef_konum_id IS NOT NULL
      WHEN 'cikis' THEN kaynak_konum_id IS NOT NULL AND hedef_konum_id IS NULL
      WHEN 'sayim_eksik' THEN kaynak_konum_id IS NOT NULL AND hedef_konum_id IS NULL
      WHEN 'transfer' THEN kaynak_konum_id IS NOT NULL AND hedef_konum_id IS NOT NULL
        AND (kaynak_konum_id <> hedef_konum_id OR kaynak_statu_id IS DISTINCT FROM hedef_statu_id
          OR COALESCE(kaynak_kalite_durumu, 'serbest') <> COALESCE(hedef_kalite_durumu, 'serbest') OR hedef_parti_id IS NOT NULL)
      ELSE geri_alinan_id IS NOT NULL AND (kaynak_konum_id IS NOT NULL OR hedef_konum_id IS NOT NULL)
    END
  );
CREATE INDEX stok_hareketi_hedef_parti_idx ON stok_hareketi (hedef_parti_id) WHERE hedef_parti_id IS NOT NULL;

DROP INDEX stok_refakat_partisi_istisna_tek;
CREATE UNIQUE INDEX stok_refakat_partisi_istisna_tek ON stok_refakat_partisi (uretim_emri_id, malzeme_id)
  WHERE parti_id IS NULL AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL AND lot_no IS NULL;

-- Bakiye-defter tetiği: hedef anahtarın partisi hedef_parti_id, boşsa parti_id (gövdenin geri kalanı 20261101200400 ile aynı).
CREATE OR REPLACE FUNCTION stok_bakiye_defter() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  y jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
  e jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  anahtarlar jsonb := '[]';
  a jsonb;
  fark numeric;
BEGIN
  IF (SELECT c.relowner FROM pg_class c WHERE c.oid = TG_RELID) = (SELECT r.oid FROM pg_roles r WHERE r.rolname = session_user) THEN
    RETURN NULL;
  END IF;
  IF TG_TABLE_NAME = 'stok_hareketi' THEN
    IF y->>'hedef_konum_id' IS NOT NULL THEN
      anahtarlar := anahtarlar || jsonb_build_array(jsonb_build_object('m', y->'malzeme_id', 'k', y->'hedef_konum_id', 'p', CASE WHEN y->>'hedef_parti_id' IS NOT NULL THEN y->'hedef_parti_id' ELSE y->'parti_id' END,
        's', y->'hedef_statu_id', 'q', COALESCE(y->>'hedef_kalite_durumu', 'serbest'), 'f', (y->>'miktar')::numeric));
    END IF;
    IF y->>'kaynak_konum_id' IS NOT NULL THEN
      anahtarlar := anahtarlar || jsonb_build_array(jsonb_build_object('m', y->'malzeme_id', 'k', y->'kaynak_konum_id', 'p', y->'parti_id',
        's', y->'kaynak_statu_id', 'q', COALESCE(y->>'kaynak_kalite_durumu', 'serbest'), 'f', -(y->>'miktar')::numeric));
    END IF;
  ELSE
    IF y IS NOT NULL THEN
      anahtarlar := anahtarlar || jsonb_build_array(jsonb_build_object('m', y->'malzeme_id', 'k', y->'konum_id', 'p', y->'parti_id',
        's', y->'statu_id', 'q', y->>'kalite_durumu', 'f', -(y->>'miktar')::numeric));
    END IF;
    IF e IS NOT NULL THEN
      anahtarlar := anahtarlar || jsonb_build_array(jsonb_build_object('m', e->'malzeme_id', 'k', e->'konum_id', 'p', e->'parti_id',
        's', e->'statu_id', 'q', e->>'kalite_durumu', 'f', (e->>'miktar')::numeric));
    END IF;
  END IF;
  FOR a IN SELECT * FROM jsonb_array_elements(anahtarlar) LOOP
    IF TG_NAME LIKE '%\_topla' THEN
      CONTINUE WHEN (a->>'f')::numeric = 0;
      EXECUTE format('INSERT INTO %I.stok_bakiye_defter_bekleyen AS b (islem, malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, fark)
                      VALUES (txid_current(), $1, $2, $3, $4, $5, $6)
                      ON CONFLICT ON CONSTRAINT stok_bakiye_defter_bekleyen_tek DO UPDATE SET fark = b.fark + EXCLUDED.fark', TG_TABLE_SCHEMA)
        USING (a->>'m')::integer, (a->>'k')::int, (a->>'p')::bigint, (a->>'s')::int, a->>'q', (a->>'f')::numeric;
    ELSE
      fark := NULL;
      EXECUTE format('DELETE FROM %I.stok_bakiye_defter_bekleyen WHERE islem = txid_current() AND malzeme_id = $1 AND konum_id = $2
                        AND parti_id IS NOT DISTINCT FROM $3 AND statu_id IS NOT DISTINCT FROM $4 AND kalite_durumu = $5 RETURNING fark', TG_TABLE_SCHEMA)
        INTO fark USING (a->>'m')::integer, (a->>'k')::int, (a->>'p')::bigint, (a->>'s')::int, a->>'q';
      IF fark <> 0 THEN
        RAISE EXCEPTION 'Stok bakiyesi hareket defteriyle eşleşmiyor (malzeme %, konum %, parti %): bakiye, defterden % farklı değişti.',
          a->>'m', a->>'k', COALESCE(a->>'p', '-'), -fark
          USING ERRCODE = 'check_violation', CONSTRAINT = 'stok_bakiye_defter_esit';
      END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END $$;

-- Veri temizliğinin stok etkisi: hedef tarafta aynı kural (gövdenin geri kalanı 20261117122000 ile aynı).
CREATE OR REPLACE FUNCTION ayarlar_temizlik_stok_etkisi(p_hareketler tid[], p_bakiyeler tid[])
RETURNS TABLE (malzeme_id int, konum_id int, parti_id bigint, statu_id int, kalite_durumu text, ayar numeric, kalan numeric, karsilanir boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path FROM CURRENT AS $$
  WITH etki AS (
    SELECT h.malzeme_id, h.hedef_konum_id AS konum_id, COALESCE(h.hedef_parti_id, h.parti_id) AS parti_id, h.hedef_statu_id AS statu_id, coalesce(h.hedef_kalite_durumu, 'serbest') AS kalite_durumu, h.miktar AS fark
    FROM stok_hareketi h WHERE h.ctid = ANY(p_hareketler) AND h.hedef_konum_id IS NOT NULL
    UNION ALL
    SELECT h.malzeme_id, h.kaynak_konum_id, h.parti_id, h.kaynak_statu_id, coalesce(h.kaynak_kalite_durumu, 'serbest'), -h.miktar
    FROM stok_hareketi h WHERE h.ctid = ANY(p_hareketler) AND h.kaynak_konum_id IS NOT NULL
  ), net AS (
    SELECT e.malzeme_id, e.konum_id, e.parti_id, e.statu_id, e.kalite_durumu, sum(e.fark) AS fark FROM etki e GROUP BY 1, 2, 3, 4, 5
  ), hesap AS (
    SELECT n.*, coalesce(b.r, 0) AS r, coalesce(b.c, 0) AS c FROM net n LEFT JOIN LATERAL (
      SELECT sum(b.miktar) FILTER (WHERE NOT (b.ctid = ANY(p_bakiyeler))) AS r, sum(b.miktar) FILTER (WHERE b.ctid = ANY(p_bakiyeler)) AS c
      FROM stok_bakiye b
      WHERE b.malzeme_id = n.malzeme_id AND b.konum_id = n.konum_id AND b.parti_id IS NOT DISTINCT FROM n.parti_id
        AND b.statu_id IS NOT DISTINCT FROM n.statu_id AND b.kalite_durumu = n.kalite_durumu
    ) b ON true
  )
  SELECT h.malzeme_id, h.konum_id, h.parti_id, h.statu_id, h.kalite_durumu, h.c - h.fark, h.r, h.c - h.fark <= 0 AND h.r + (h.c - h.fark) >= 0
  FROM hesap h WHERE h.c - h.fark <> 0
$$;
