-- 4513 (karar a, 15.12): tedarikçi ilk değerlendirmesi (TL.002), firma başına değerlendirme durumu, dört göz onay (4511 a) ve muafiyet.
-- Bütün tablolar yenidir ve boş açılır; eski "Onay durumu" alanına ve dolu tabloya dokunulmaz (geçiş ayrı göçtür, D6). Kayıt silinmez.
CREATE TABLE kalite_merkezi_td_durum (
  firma_id int PRIMARY KEY CONSTRAINT kalite_merkezi_td_durum_firma REFERENCES musteri_tedarikci_firma (id),
  durum text NOT NULL CONSTRAINT kalite_merkezi_td_durum_durum
    CHECK (durum IN ('aday', 'onay_bekliyor', 'onayli', 'sartli_onayli', 'uygun_degil', 'askida', 'listeden_cikarildi', 'kapsam_disi')),
  -- 'gecis': eski Kalite kaydından kopya (D6); 'degerlendirme': onaylanan değerlendirmeden; 'elle': gerekçeli durum değişikliği.
  kaynak text NOT NULL CONSTRAINT kalite_merkezi_td_durum_kaynak CHECK (kaynak IN ('gecis', 'degerlendirme', 'elle')),
  muafiyet_turu text CONSTRAINT kalite_merkezi_td_durum_muafiyet CHECK (muafiyet_turu IS NULL OR muafiyet_turu IN ('kurum', 'eydep', 'musteri')),
  sonraki_degerlendirme date,
  df_bitis date,
  gerekce text CONSTRAINT kalite_merkezi_td_durum_gerekce CHECK (gerekce IS NULL OR (btrim(gerekce) <> '' AND length(gerekce) <= 500)),
  kisi_id int NOT NULL CONSTRAINT kalite_merkezi_td_durum_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT clock_timestamp(),
  surum integer NOT NULL DEFAULT 1,
  CONSTRAINT kalite_merkezi_td_durum_elle_gerekceli CHECK (kaynak <> 'elle' OR gerekce IS NOT NULL),
  CONSTRAINT kalite_merkezi_td_durum_muaf_onayli CHECK (muafiyet_turu IS NULL OR durum = 'onayli')
);
CREATE INDEX kalite_merkezi_td_durum_listesi ON kalite_merkezi_td_durum (durum, firma_id);

CREATE TABLE kalite_merkezi_td_durum_gecmisi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  firma_id int NOT NULL CONSTRAINT kalite_merkezi_td_durum_gecmisi_firma REFERENCES musteri_tedarikci_firma (id),
  onceki_durum text,
  durum text NOT NULL,
  kaynak text NOT NULL,
  gerekce text,
  kisi_id int NOT NULL CONSTRAINT kalite_merkezi_td_durum_gecmisi_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX kalite_merkezi_td_durum_gecmisi_firma_sirasi ON kalite_merkezi_td_durum_gecmisi (firma_id, id);
CREATE TRIGGER kalite_merkezi_td_durum_gecmisi_degismez BEFORE UPDATE OR DELETE ON kalite_merkezi_td_durum_gecmisi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();

-- Her ilk ya da yeniden değerlendirme ayrı kayıttır. Puan yuvarlanmadan saklanır; boş cevap varken null. Onaylayan gönderenle aynı
-- kişi olamaz (cevap yazan öteki kişileri sunucu denetler).
CREATE TABLE kalite_merkezi_td_degerlendirme (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  firma_id int NOT NULL CONSTRAINT kalite_merkezi_td_degerlendirme_firma REFERENCES musteri_tedarikci_firma (id),
  tur text NOT NULL CONSTRAINT kalite_merkezi_td_degerlendirme_tur CHECK (tur IN ('ilk', 'yeniden')),
  asama text NOT NULL DEFAULT 'taslak' CONSTRAINT kalite_merkezi_td_degerlendirme_asama
    CHECK (asama IN ('taslak', 'onay_bekliyor', 'onaylandi', 'geri_gonderildi')),
  form_gonderildi date,
  form_alindi date,
  puan numeric(7, 4) CONSTRAINT kalite_merkezi_td_degerlendirme_puan CHECK (puan IS NULL OR (puan >= 0 AND puan <= 100)),
  kalite_riskli boolean,
  sonuc text CONSTRAINT kalite_merkezi_td_degerlendirme_sonuc CHECK (sonuc IS NULL OR sonuc IN ('onayli', 'sartli_onayli', 'uygun_degil')),
  olusturan_id int NOT NULL CONSTRAINT kalite_merkezi_td_degerlendirme_olusturan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT clock_timestamp(),
  gonderen_id int CONSTRAINT kalite_merkezi_td_degerlendirme_gonderen REFERENCES kisi (id),
  gonderim timestamptz,
  onaylayan_id int CONSTRAINT kalite_merkezi_td_degerlendirme_onaylayan REFERENCES kisi (id),
  onay timestamptz,
  aciklama text CONSTRAINT kalite_merkezi_td_degerlendirme_aciklama CHECK (aciklama IS NULL OR (btrim(aciklama) <> '' AND length(aciklama) <= 1000)),
  surum integer NOT NULL DEFAULT 1,
  CONSTRAINT kalite_merkezi_td_degerlendirme_dort_goz CHECK (onaylayan_id IS NULL OR gonderen_id IS NULL OR onaylayan_id <> gonderen_id),
  CONSTRAINT kalite_merkezi_td_degerlendirme_onay_butun CHECK ((asama = 'onaylandi') = (onaylayan_id IS NOT NULL AND sonuc IS NOT NULL AND puan IS NOT NULL))
);
CREATE INDEX kalite_merkezi_td_degerlendirme_firma_sirasi ON kalite_merkezi_td_degerlendirme (firma_id, id);
-- Firmanın aynı anda tek açık (onaylanmamış) değerlendirmesi olur.
CREATE UNIQUE INDEX kalite_merkezi_td_degerlendirme_tek_acik ON kalite_merkezi_td_degerlendirme (firma_id) WHERE asama <> 'onaylandi';

CREATE TABLE kalite_merkezi_td_cevap (
  degerlendirme_id int NOT NULL CONSTRAINT kalite_merkezi_td_cevap_degerlendirme REFERENCES kalite_merkezi_td_degerlendirme (id),
  soru_no text NOT NULL CONSTRAINT kalite_merkezi_td_cevap_soru CHECK (soru_no ~ '^(10|[1-9])\.(1[0-3]|[1-9])$'),
  cevap text NOT NULL CONSTRAINT kalite_merkezi_td_cevap_cevap CHECK (cevap IN ('evet', 'hayir', 'ud')),
  gerekce text CONSTRAINT kalite_merkezi_td_cevap_gerekce CHECK (gerekce IS NULL OR (btrim(gerekce) <> '' AND length(gerekce) <= 300)),
  belge_kimligi text CONSTRAINT kalite_merkezi_td_cevap_belge CHECK (belge_kimligi IS NULL OR belge_kimligi ~ '^[A-Za-z0-9_.:@+~|-]{1,200}$'),
  gecerlilik_bitis date,
  kisi_id int NOT NULL CONSTRAINT kalite_merkezi_td_cevap_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (degerlendirme_id, soru_no),
  CONSTRAINT kalite_merkezi_td_cevap_ud_gerekceli CHECK (cevap <> 'ud' OR gerekce IS NOT NULL)
);

-- Cevap yazan herkes "değerlendiren"dir (dört göz); defter yalnız eklenir.
CREATE TABLE kalite_merkezi_td_cevap_yazan (
  degerlendirme_id int NOT NULL CONSTRAINT kalite_merkezi_td_cevap_yazan_degerlendirme REFERENCES kalite_merkezi_td_degerlendirme (id),
  kisi_id int NOT NULL CONSTRAINT kalite_merkezi_td_cevap_yazan_kisi REFERENCES kisi (id),
  PRIMARY KEY (degerlendirme_id, kisi_id)
);

CREATE TABLE kalite_merkezi_td_muafiyet (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  firma_id int NOT NULL CONSTRAINT kalite_merkezi_td_muafiyet_firma REFERENCES musteri_tedarikci_firma (id),
  tur text NOT NULL CONSTRAINT kalite_merkezi_td_muafiyet_tur CHECK (tur IN ('kurum', 'eydep', 'musteri')),
  kanit_kimligi text NOT NULL CONSTRAINT kalite_merkezi_td_muafiyet_kanit CHECK (kanit_kimligi ~ '^[A-Za-z0-9_.:@+~|-]{1,200}$'),
  bitis date,
  asama text NOT NULL DEFAULT 'oneri' CONSTRAINT kalite_merkezi_td_muafiyet_asama CHECK (asama IN ('oneri', 'onaylandi', 'reddedildi')),
  oneren_id int NOT NULL CONSTRAINT kalite_merkezi_td_muafiyet_oneren REFERENCES kisi (id),
  oneri timestamptz NOT NULL DEFAULT clock_timestamp(),
  karar_veren_id int CONSTRAINT kalite_merkezi_td_muafiyet_karar_veren REFERENCES kisi (id),
  karar timestamptz,
  surum integer NOT NULL DEFAULT 1,
  CONSTRAINT kalite_merkezi_td_muafiyet_dort_goz CHECK (karar_veren_id IS NULL OR karar_veren_id <> oneren_id),
  CONSTRAINT kalite_merkezi_td_muafiyet_karar_butun CHECK ((asama = 'oneri') = (karar_veren_id IS NULL)),
  CONSTRAINT kalite_merkezi_td_muafiyet_eydep_bitisli CHECK (tur <> 'eydep' OR bitis IS NOT NULL)
);
CREATE INDEX kalite_merkezi_td_muafiyet_firma_sirasi ON kalite_merkezi_td_muafiyet (firma_id, id);
