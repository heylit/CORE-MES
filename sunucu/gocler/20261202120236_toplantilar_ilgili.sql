-- 4142 (md1 a): toplantı birden çok kayıtla ilgili olabilir (RFQ, sipariş, üretim emri, proje, malzeme, firma); biri ana kayıttır.
-- Bugünkü tek konu bağları bu tabloya kopyalanır ve ana olur. Veri silinmez: toplantilar_toplanti'daki konu sütunları olduğu gibi
-- kalır ve ana kayıt eski türlerdense onunla aynı tutulur; sütunların kaldırılması ayrı göç ve ayrı onaydır.
CREATE TABLE toplantilar_ilgili (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  toplanti_id int NOT NULL CONSTRAINT toplantilar_ilgili_toplanti REFERENCES toplantilar_toplanti (id),
  sira int NOT NULL CONSTRAINT toplantilar_ilgili_sira_gecerli CHECK (sira BETWEEN 1 AND 10),
  ana boolean NOT NULL DEFAULT false,
  rfq_id int CONSTRAINT toplantilar_ilgili_rfq REFERENCES siparisler_rfq (id),
  siparis_id int CONSTRAINT toplantilar_ilgili_siparis REFERENCES siparisler_siparis (id),
  uretim_emri_id int CONSTRAINT toplantilar_ilgili_uretim_emri REFERENCES uretim_emri (id),
  proje_id int CONSTRAINT toplantilar_ilgili_proje REFERENCES projeler_proje (id),
  malzeme_no int CONSTRAINT toplantilar_ilgili_malzeme REFERENCES malzeme_katalog_karti (no),
  firma_id int CONSTRAINT toplantilar_ilgili_firma REFERENCES musteri_tedarikci_firma (id),
  CONSTRAINT toplantilar_ilgili_tek_kayit CHECK (num_nonnulls(rfq_id, siparis_id, uretim_emri_id, proje_id, malzeme_no, firma_id) = 1),
  -- Ana kayıt listenin başıdır.
  CONSTRAINT toplantilar_ilgili_ana_basta CHECK (NOT ana OR sira = 1),
  CONSTRAINT toplantilar_ilgili_sira_tekil UNIQUE (toplanti_id, sira)
);
CREATE UNIQUE INDEX toplantilar_ilgili_tek_ana ON toplantilar_ilgili (toplanti_id) WHERE ana;
-- Aynı kayıt bir toplantıda bir kez; dizinler kayıttan toplantılarına gitmeyi de taşır (kayıt sayfasındaki toplantılar).
CREATE UNIQUE INDEX toplantilar_ilgili_rfq_tekil ON toplantilar_ilgili (rfq_id, toplanti_id) WHERE rfq_id IS NOT NULL;
CREATE UNIQUE INDEX toplantilar_ilgili_siparis_tekil ON toplantilar_ilgili (siparis_id, toplanti_id) WHERE siparis_id IS NOT NULL;
CREATE UNIQUE INDEX toplantilar_ilgili_uretim_emri_tekil ON toplantilar_ilgili (uretim_emri_id, toplanti_id) WHERE uretim_emri_id IS NOT NULL;
CREATE UNIQUE INDEX toplantilar_ilgili_proje_tekil ON toplantilar_ilgili (proje_id, toplanti_id) WHERE proje_id IS NOT NULL;
CREATE UNIQUE INDEX toplantilar_ilgili_malzeme_tekil ON toplantilar_ilgili (malzeme_no, toplanti_id) WHERE malzeme_no IS NOT NULL;
CREATE UNIQUE INDEX toplantilar_ilgili_firma_tekil ON toplantilar_ilgili (firma_id, toplanti_id) WHERE firma_id IS NOT NULL;

INSERT INTO toplantilar_ilgili (toplanti_id, sira, ana, rfq_id, uretim_emri_id, proje_id, firma_id)
SELECT id, 1, true, rfq_id, uretim_emri_id, proje_id, firma_id
  FROM toplantilar_toplanti
 WHERE num_nonnulls(rfq_id, uretim_emri_id, proje_id, firma_id) = 1
 ORDER BY id;

-- Kopyalama doğrulanır: konusu olan her toplantının tam bir ana kaydı vardır ve o kayıt eski sütunla aynıdır.
DO $$
DECLARE eksik int;
BEGIN
  SELECT count(*) INTO eksik
    FROM toplantilar_toplanti t
    LEFT JOIN toplantilar_ilgili i ON i.toplanti_id = t.id AND i.ana
   WHERE num_nonnulls(t.rfq_id, t.uretim_emri_id, t.proje_id, t.firma_id) = 1
     AND (i.id IS NULL OR i.rfq_id IS DISTINCT FROM t.rfq_id OR i.uretim_emri_id IS DISTINCT FROM t.uretim_emri_id
          OR i.proje_id IS DISTINCT FROM t.proje_id OR i.firma_id IS DISTINCT FROM t.firma_id);
  IF eksik > 0 THEN
    RAISE EXCEPTION 'Toplantı konu bağları ilgili kayıtlara kopyalanamadı: % toplantı eksik ya da farklı', eksik;
  END IF;
END $$;
