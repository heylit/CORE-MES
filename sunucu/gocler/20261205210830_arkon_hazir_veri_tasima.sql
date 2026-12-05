-- 4232-4 (Soru Merkezi kararı a, 05.12): var olan paketlerin hazır verisi ayrı tabloya taşınır; istemciye giden belge değişmez, sürüm
-- artmaz. Önce yedek alınır (14 gün; silinmesi ayrı kart). Geri dönüş: sunucu/moduller/arkon/sorgular.ts HAZIR_VERI_GERI_DONUS_SQL.
CREATE TABLE arkon_hazir_veri_yedek_4232 AS
  SELECT kimlik, govde->'derived' AS derived, now() AS alindi
    FROM arkon_belge
   WHERE depo = 'pkgs' AND jsonb_typeof(govde->'derived') = 'object' AND NOT (govde->'derived' ? '$hazir');
ALTER TABLE arkon_hazir_veri_yedek_4232 ADD PRIMARY KEY (kimlik);

INSERT INTO arkon_hazir_veri (kimlik, anahtar, govde)
SELECT y.kimlik, e.key, e.value FROM arkon_hazir_veri_yedek_4232 y CROSS JOIN LATERAL jsonb_each(y.derived) e;

UPDATE arkon_belge b
   SET govde = jsonb_set(b.govde, '{derived}', jsonb_build_object('$hazir', b.kimlik, 's', b.surum))
  FROM arkon_hazir_veri_yedek_4232 y
 WHERE b.depo = 'pkgs' AND b.kimlik = y.kimlik;

-- Her taşınan paketin satırları yedekteki hazır veriye eşit olmalı; değilse göç durur ve hiçbir şey değişmez.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM arkon_hazir_veri_yedek_4232 y
     WHERE y.derived IS DISTINCT FROM COALESCE(
       (SELECT jsonb_object_agg(h.anahtar, h.govde) FROM arkon_hazir_veri h WHERE h.depo = 'pkgs' AND h.kimlik = y.kimlik), '{}'::jsonb)
  ) THEN
    RAISE EXCEPTION '4232-4: hazır veri taşıması doğrulanamadı';
  END IF;
END $$;
