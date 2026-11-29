-- APQP kaydı (3845 a "Projede APQP sekmesi", dilim 3; yetki 3845 dilim 3 a "İki ayrı işlem"): APQP proje başına isteğe bağlıdır,
-- kayıt yalnız biri "APQP aç" deyince doğar; kaydı olmayan proje bugünkü gibidir. Faz kapısı kararı ve PSW onayı yazmadan ayrı
-- işlemdir (projeler.apqp-kapi): proje yazan herkes kapı geçiremez. Yalnız ekler: yeni boş tablolar ve rol satırları.

CREATE TABLE projeler_apqp (
  proje_id int PRIMARY KEY CONSTRAINT projeler_apqp_proje REFERENCES projeler_proje (id),
  -- PPAP sunum seviyesi (1-5); kaynakta varsayılan seviye yok, açan seçer.
  seviye smallint NOT NULL CONSTRAINT projeler_apqp_seviye CHECK (seviye BETWEEN 1 AND 5),
  -- "Dur" kararı projeyi APQP'de durdurur; sonraki faz kapısı açılmaz, üretim emri engellenmez.
  durdu boolean NOT NULL DEFAULT false,
  -- PSW yok (NULL) ya da hazırlanıyor, gönderildi, onaylandı, şartlı, ret.
  psw_durumu text CONSTRAINT projeler_apqp_psw_durumu
    CHECK (psw_durumu IN ('hazirlaniyor', 'gonderildi', 'onaylandi', 'sartli', 'ret')),
  acan_id int NOT NULL CONSTRAINT projeler_apqp_acan REFERENCES kisi (id),
  acilis timestamptz NOT NULL DEFAULT now(),
  guncelleyen_id int CONSTRAINT projeler_apqp_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT projeler_apqp_surum_pozitif CHECK (surum >= 1)
);
CREATE INDEX projeler_apqp_acan_idx ON projeler_apqp (acan_id);
CREATE INDEX projeler_apqp_guncelleyen_idx ON projeler_apqp (guncelleyen_id);

-- Kapı kararı silinmez: yanlış karar "yeniden aç" ile gerekçeli kapanır, iz kalır. Fazda aynı anda tek geçerli karar olur.
CREATE TABLE projeler_apqp_kapi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proje_id int NOT NULL CONSTRAINT projeler_apqp_kapi_apqp REFERENCES projeler_apqp (proje_id),
  faz smallint NOT NULL CONSTRAINT projeler_apqp_kapi_faz CHECK (faz BETWEEN 1 AND 5),
  karar text NOT NULL CONSTRAINT projeler_apqp_kapi_karar CHECK (karar IN ('gec', 'sartli', 'dur')),
  aciklama text CONSTRAINT projeler_apqp_kapi_aciklama_bicim CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 1000),
  karar_veren_id int NOT NULL CONSTRAINT projeler_apqp_kapi_karar_veren REFERENCES kisi (id),
  karar_an timestamptz NOT NULL DEFAULT now(),
  yeniden_acan_id int CONSTRAINT projeler_apqp_kapi_yeniden_acan REFERENCES kisi (id),
  yeniden_acma_gerekcesi text CONSTRAINT projeler_apqp_kapi_gerekce_bicim
    CHECK (btrim(yeniden_acma_gerekcesi) = yeniden_acma_gerekcesi AND length(yeniden_acma_gerekcesi) BETWEEN 1 AND 500),
  yeniden_acma_an timestamptz,
  -- Şartlı geçiş ve dur gerekçesiz olmaz.
  CONSTRAINT projeler_apqp_kapi_aciklama_gerekli CHECK (karar = 'gec' OR aciklama IS NOT NULL),
  CONSTRAINT projeler_apqp_kapi_yeniden_acma_butun CHECK (
    (yeniden_acan_id IS NULL) = (yeniden_acma_gerekcesi IS NULL) AND (yeniden_acan_id IS NULL) = (yeniden_acma_an IS NULL)
  ),
  CONSTRAINT projeler_apqp_kapi_proje_cifti UNIQUE (id, proje_id)
);
CREATE UNIQUE INDEX projeler_apqp_kapi_gecerli_tek ON projeler_apqp_kapi (proje_id, faz) WHERE yeniden_acma_an IS NULL;
CREATE INDEX projeler_apqp_kapi_proje_idx ON projeler_apqp_kapi (proje_id, faz, id);
CREATE INDEX projeler_apqp_kapi_karar_veren_idx ON projeler_apqp_kapi (karar_veren_id);
CREATE INDEX projeler_apqp_kapi_yeniden_acan_idx ON projeler_apqp_kapi (yeniden_acan_id);

-- Şartlı geçişte açık kalan her madde kendi sorumlusu ve son günüyle sonraki faza taşınır. Kararla birlikte yazılır, değişmez.
CREATE TABLE projeler_apqp_kapi_sarti (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kapi_id int NOT NULL CONSTRAINT projeler_apqp_kapi_sarti_kapi REFERENCES projeler_apqp_kapi (id),
  sira smallint NOT NULL CONSTRAINT projeler_apqp_kapi_sarti_sira CHECK (sira BETWEEN 1 AND 50),
  metin text NOT NULL CONSTRAINT projeler_apqp_kapi_sarti_metin CHECK (btrim(metin) = metin AND length(metin) BETWEEN 1 AND 300),
  sorumlu_id int NOT NULL CONSTRAINT projeler_apqp_kapi_sarti_sorumlu REFERENCES kisi (id),
  son_gun date NOT NULL,
  CONSTRAINT projeler_apqp_kapi_sarti_sira_tekil UNIQUE (kapi_id, sira)
);
CREATE INDEX projeler_apqp_kapi_sarti_sorumlu_idx ON projeler_apqp_kapi_sarti (sorumlu_id);
CREATE TRIGGER projeler_apqp_kapi_sarti_degismez BEFORE UPDATE OR DELETE ON projeler_apqp_kapi_sarti
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER projeler_apqp_kapi_sarti_bosaltilmaz BEFORE TRUNCATE ON projeler_apqp_kapi_sarti
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- PPAP öğesinin elle durumu (18 öğe). Satır yoksa öğe elle işaretlenmemiştir: durum teslimattan türer (dilim 2) ya da bilinmez.
CREATE TABLE projeler_apqp_ppap_oge (
  proje_id int NOT NULL CONSTRAINT projeler_apqp_ppap_oge_apqp REFERENCES projeler_apqp (proje_id),
  oge smallint NOT NULL CONSTRAINT projeler_apqp_ppap_oge_no CHECK (oge BETWEEN 1 AND 18),
  durum text NOT NULL CONSTRAINT projeler_apqp_ppap_oge_durum CHECK (durum IN ('bekliyor', 'tamam', 'gerekmez')),
  aciklama text CONSTRAINT projeler_apqp_ppap_oge_aciklama_bicim CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 500),
  guncelleyen_id int NOT NULL CONSTRAINT projeler_apqp_ppap_oge_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proje_id, oge)
);
CREATE INDEX projeler_apqp_ppap_oge_guncelleyen_idx ON projeler_apqp_ppap_oge (guncelleyen_id);

-- Rol satırları (3845 dilim 3 a): apqp-yaz planlama, kalite, proses mühendisi ve müdürde; apqp-kapi müdür ve kalitede.
-- Okuma bugünkü projeler.oku ile. Yönetici bayrakla her işlemi taşır, satır yazılmaz. Bilinmeyen rol kodu NOT NULL'a takılır.
-- Yetki ekrandan önceden verilmiş olabilir: çakışan satır atlanır, göç durmaz.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem
  FROM (VALUES
    ('planlama_proje', 'projeler.apqp-yaz'),
    ('kalite', 'projeler.apqp-yaz'),
    ('proses_muhendisi', 'projeler.apqp-yaz'),
    ('mudur', 'projeler.apqp-yaz'),
    ('mudur', 'projeler.apqp-kapi'),
    ('kalite', 'projeler.apqp-kapi')
  ) AS m (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
