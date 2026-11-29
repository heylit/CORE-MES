-- 3842 a (dilim 1): toplantı türü şablonu, madde başına tutanak notu, katılım durumu, kapanışta girdi anlık görüntüsü ve aksiyon
-- hatırlatması. Yalnız boş olabilen sütunlar ve yeni tablolar eklenir; var olan satır değişmez (eski toplantı şablonsuz kalır).

-- Şablon kodu kodda tanımlıdır (paylasilan/sozlesme/toplanti-sabitleri.ts); şablonsuz toplantıda boş.
ALTER TABLE toplantilar_toplanti
  ADD COLUMN sablon text CONSTRAINT toplantilar_toplanti_sablon_gecerli CHECK (sablon IN ('uretim-gg', 'devir-teslim', 'hazirlik-gg'));

-- Katılım toplantı sırasında yazılır; boş: işaretlenmedi.
ALTER TABLE toplantilar_katilimci
  ADD COLUMN katilim text CONSTRAINT toplantilar_katilimci_katilim_gecerli CHECK (katilim IN ('geldi', 'gelmedi', 'mazeretli'));

-- Karar ve aksiyonun gündem maddesi (toplantilar_gundem.sira); boş: genel. Gündem yeniden yazılabildiği için yabancı anahtar değildir:
-- sırası artık olmayan kayıt ekranda "Genel" altında görünür.
ALTER TABLE toplantilar_karar
  ADD COLUMN gundem_sira int CONSTRAINT toplantilar_karar_gundem_sira_pozitif CHECK (gundem_sira >= 1);
ALTER TABLE toplantilar_aksiyon
  ADD COLUMN gundem_sira int CONSTRAINT toplantilar_aksiyon_gundem_sira_pozitif CHECK (gundem_sira >= 1),
  -- Hatırlatma işinin izi: son tarihten bir gün önceki ve gecikme bildiriminin gittiği an; her biri bir kez gider.
  ADD COLUMN hatirlatma_oncesi timestamptz,
  ADD COLUMN hatirlatma_gecikti timestamptz;
CREATE INDEX toplantilar_aksiyon_acik_son_tarih_idx ON toplantilar_aksiyon (son_tarih, id) WHERE durum = 'acik';

-- Tutanak notu: yazanı toplantı kapanana kadar değiştirir ya da siler; kapanınca değişmez (servis kuralı TOP-13).
CREATE TABLE toplantilar_not (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  toplanti_id int NOT NULL CONSTRAINT toplantilar_not_toplanti REFERENCES toplantilar_toplanti (id),
  gundem_sira int CONSTRAINT toplantilar_not_gundem_sira_pozitif CHECK (gundem_sira >= 1),
  metin text NOT NULL CONSTRAINT toplantilar_not_metin_bicim CHECK (btrim(metin) = metin AND length(metin) BETWEEN 1 AND 1000),
  yazan_kisi_id int NOT NULL CONSTRAINT toplantilar_not_yazan REFERENCES kisi (id),
  yazildi timestamptz NOT NULL DEFAULT now(),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT toplantilar_not_surum_pozitif CHECK (surum >= 1)
);
CREATE INDEX toplantilar_not_toplanti_idx ON toplantilar_not (toplanti_id, id);

-- Kapanışta sistemden girdilerin o anki hali; tutanak sonra açılınca o günün sayısı görünür. Her blok kendi okuma işlemini taşır,
-- okuyan o işleme sahip değilse blok gösterilmez (servis). Yalnız eklenir.
CREATE TABLE toplantilar_girdi_goruntusu (
  toplanti_id int PRIMARY KEY CONSTRAINT toplantilar_girdi_goruntusu_toplanti REFERENCES toplantilar_toplanti (id),
  alindi timestamptz NOT NULL DEFAULT now(),
  veri jsonb NOT NULL CONSTRAINT toplantilar_girdi_goruntusu_veri_dizi CHECK (jsonb_typeof(veri) = 'array')
);
CREATE TRIGGER toplantilar_girdi_goruntusu_yalniz_ekleme BEFORE UPDATE OR DELETE ON toplantilar_girdi_goruntusu
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
