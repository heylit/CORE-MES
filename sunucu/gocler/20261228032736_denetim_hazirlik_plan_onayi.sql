-- 4881 D4 (27.12.2026: plan onayı a, kademe b): yıllık denetim planının onayı ve denetçinin kademe kaydı. Yalnız yeni tablo ekler.

-- Onay, planın o günkü kopyasını taşır: sonradan yapılan değişiklik ona göre ölçülür, onaylanan plan her zaman okunur.
CREATE TABLE denetim_hazirlik_plan_onayi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan_yili int NOT NULL CONSTRAINT denetim_hazirlik_plan_onayi_yil CHECK (plan_yili BETWEEN 2020 AND 2199),
  sira int NOT NULL CONSTRAINT denetim_hazirlik_plan_onayi_sira CHECK (sira >= 1),
  onaylayan_id int NOT NULL CONSTRAINT denetim_hazirlik_plan_onayi_onaylayan REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT denetim_hazirlik_plan_onayi_tek UNIQUE (plan_yili, sira)
);
CREATE TRIGGER denetim_hazirlik_plan_onayi_yalniz_ekleme BEFORE UPDATE OR DELETE ON denetim_hazirlik_plan_onayi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER denetim_hazirlik_plan_onayi_bosaltilmaz BEFORE TRUNCATE ON denetim_hazirlik_plan_onayi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Bölümün ve listenin adı da saklanır: ad sonradan değişse de onaylanan plan onay günündeki adı gösterir.
CREATE TABLE denetim_hazirlik_plan_onayi_satiri (
  onay_id int NOT NULL CONSTRAINT denetim_hazirlik_plan_onayi_satiri_onay REFERENCES denetim_hazirlik_plan_onayi (id),
  denetim_id int NOT NULL CONSTRAINT denetim_hazirlik_plan_onayi_satiri_denetim REFERENCES denetim_hazirlik_denetim (id),
  departman_no int NOT NULL CONSTRAINT denetim_hazirlik_plan_onayi_satiri_departman REFERENCES ik_departman (no),
  departman_ad text NOT NULL,
  liste_id int NOT NULL CONSTRAINT denetim_hazirlik_plan_onayi_satiri_liste REFERENCES denetim_hazirlik_soru_listesi (id),
  liste_ad text NOT NULL,
  denetci_id int NOT NULL CONSTRAINT denetim_hazirlik_plan_onayi_satiri_denetci REFERENCES kisi (id),
  plan_tarihi date NOT NULL,
  PRIMARY KEY (onay_id, denetim_id)
);
CREATE TRIGGER denetim_hazirlik_plan_onayi_satiri_yalniz_ekleme BEFORE UPDATE OR DELETE ON denetim_hazirlik_plan_onayi_satiri
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER denetim_hazirlik_plan_onayi_satiri_bosaltilmaz BEFORE TRUNCATE ON denetim_hazirlik_plan_onayi_satiri
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Kişinin geçerli kademesi son satırıdır; değişiklik ve kaldırma da yeni satırdır. Kademe hiçbir seçimi engellemez.
CREATE TABLE denetim_hazirlik_denetci_kademesi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kisi_id int NOT NULL CONSTRAINT denetim_hazirlik_denetci_kademesi_kisi REFERENCES kisi (id),
  kademe text NOT NULL CONSTRAINT denetim_hazirlik_denetci_kademesi_kademe CHECK (kademe IN ('aday', 'ic_denetci', 'bas_denetci', 'yok')),
  dayanak text NOT NULL CONSTRAINT denetim_hazirlik_denetci_kademesi_dayanak CHECK (btrim(dayanak) <> '' AND length(dayanak) <= 500),
  gecerlilik date NOT NULL,
  yazan_id int NOT NULL CONSTRAINT denetim_hazirlik_denetci_kademesi_yazan REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX denetim_hazirlik_denetci_kademesi_kisi_dizini ON denetim_hazirlik_denetci_kademesi (kisi_id, id);
CREATE TRIGGER denetim_hazirlik_denetci_kademesi_yalniz_ekleme BEFORE UPDATE OR DELETE ON denetim_hazirlik_denetci_kademesi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER denetim_hazirlik_denetci_kademesi_bosaltilmaz BEFORE TRUNCATE ON denetim_hazirlik_denetci_kademesi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
