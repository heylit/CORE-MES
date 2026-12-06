-- Aynı tedarikçiye giden siparişler tek üst belgede (sipariş grubu) toplanır; üye siparişin teslim, mal kabul, ödeme ve finans bağı değişmez.
-- Yalnız ekler: var olan satıra dokunulmaz (grup_id hepsinde boş kalır). Gruptaki sipariş tek başına Logo'ya gitmez (CHECK); grubun kendi
-- Logo alanları siparişteki kısıtlarla aynıdır, grubu tek fiş olarak göndermek ayrı dilimdir.
CREATE TABLE satin_alma_siparis_grubu (
  id uuid PRIMARY KEY,
  sayi_id int GENERATED ALWAYS AS IDENTITY CONSTRAINT satin_alma_siparis_grubu_sayi_id_tek UNIQUE,
  no text NOT NULL CONSTRAINT satin_alma_siparis_grubu_no_tek UNIQUE CONSTRAINT satin_alma_siparis_grubu_no_bicim CHECK (btrim(no) <> '' AND length(no) <= 16),
  firma_id int NOT NULL CONSTRAINT satin_alma_siparis_grubu_firma REFERENCES satin_alma_tedarikci,
  para_birimi char(3) NOT NULL CONSTRAINT satin_alma_siparis_grubu_para REFERENCES satin_alma_kur,
  proje_id int CONSTRAINT satin_alma_siparis_grubu_proje REFERENCES projeler_proje (id),
  durum text NOT NULL DEFAULT 'acik' CONSTRAINT satin_alma_siparis_grubu_durum CHECK (durum IN ('acik', 'iptal')),
  olusturan_kisi_id int NOT NULL CONSTRAINT satin_alma_siparis_grubu_kisi REFERENCES kisi,
  olusturma timestamptz NOT NULL DEFAULT now(),
  logo_kayit_no text CONSTRAINT satin_alma_siparis_grubu_logo_kayit_no CHECK (logo_kayit_no IS NULL OR (btrim(logo_kayit_no) <> '' AND length(logo_kayit_no) <= 64)),
  logo_gonderim_durumu text CONSTRAINT satin_alma_siparis_grubu_logo_durumu CHECK (logo_gonderim_durumu IN ('bekliyor', 'gonderildi', 'hata')),
  logo_gonderim_zamani timestamptz,
  logo_hata text CONSTRAINT satin_alma_siparis_grubu_logo_hata CHECK (logo_hata IS NULL OR (btrim(logo_hata) <> '' AND length(logo_hata) <= 2000)),
  logo_iptal_durumu text CONSTRAINT satin_alma_siparis_grubu_logo_iptal_durumu CHECK (logo_iptal_durumu IN ('bekliyor', 'gonderildi', 'hata')),
  logo_iptal_hata text CONSTRAINT satin_alma_siparis_grubu_logo_iptal_hata CHECK (logo_iptal_hata IS NULL OR (btrim(logo_iptal_hata) <> '' AND length(logo_iptal_hata) <= 2000)),
  logo_guncelleme_durumu text CONSTRAINT satin_alma_siparis_grubu_logo_guncelleme_durumu CHECK (logo_guncelleme_durumu IN ('bekliyor', 'gonderildi', 'hata')),
  logo_guncelleme_hata text CONSTRAINT satin_alma_siparis_grubu_logo_guncelleme_hata CHECK (logo_guncelleme_hata IS NULL OR (btrim(logo_guncelleme_hata) <> '' AND length(logo_guncelleme_hata) <= 2000)),
  CONSTRAINT satin_alma_siparis_grubu_logo_butun CHECK (
    (logo_kayit_no IS NOT NULL) = (logo_gonderim_durumu IS NOT DISTINCT FROM 'gonderildi')
    AND (logo_gonderim_zamani IS NOT NULL) = (logo_gonderim_durumu IS NOT DISTINCT FROM 'gonderildi' OR logo_gonderim_durumu IS NOT DISTINCT FROM 'hata')
    AND (logo_hata IS NOT NULL) = (logo_gonderim_durumu IS NOT DISTINCT FROM 'hata')
    AND (logo_iptal_durumu IS NULL OR logo_kayit_no IS NOT NULL)
    AND (logo_iptal_hata IS NOT NULL) = (logo_iptal_durumu IS NOT DISTINCT FROM 'hata')
    AND (logo_guncelleme_durumu IS NULL OR logo_kayit_no IS NOT NULL)
    AND (logo_guncelleme_hata IS NOT NULL) = (logo_guncelleme_durumu IS NOT DISTINCT FROM 'hata')
  )
);
CREATE UNIQUE INDEX satin_alma_siparis_grubu_logo_kayit_no_tek ON satin_alma_siparis_grubu (logo_kayit_no) WHERE logo_kayit_no IS NOT NULL;
CREATE INDEX satin_alma_siparis_grubu_logo_kuyrugu ON satin_alma_siparis_grubu (sayi_id) WHERE logo_gonderim_durumu IN ('bekliyor', 'hata');

ALTER TABLE satin_alma_siparis
  ADD COLUMN grup_id uuid CONSTRAINT satin_alma_siparis_grup REFERENCES satin_alma_siparis_grubu (id) ON DELETE RESTRICT,
  ADD CONSTRAINT satin_alma_siparis_grupta_logo CHECK (grup_id IS NULL OR logo_kayit_no IS NULL);
CREATE INDEX satin_alma_siparis_grup ON satin_alma_siparis (grup_id) WHERE grup_id IS NOT NULL;

-- Birleştirme ve ayırma geçmişi: yalnız eklenir.
CREATE TABLE satin_alma_siparis_grubu_hareketi (
  id uuid PRIMARY KEY,
  grup_id uuid NOT NULL CONSTRAINT satin_alma_siparis_grubu_hareketi_grup REFERENCES satin_alma_siparis_grubu (id),
  zaman timestamptz NOT NULL DEFAULT clock_timestamp(),
  kisi_id int NOT NULL CONSTRAINT satin_alma_siparis_grubu_hareketi_kisi REFERENCES kisi,
  metin text NOT NULL CONSTRAINT satin_alma_siparis_grubu_hareketi_metin CHECK (btrim(metin) <> '' AND length(metin) <= 1000)
);
CREATE INDEX satin_alma_siparis_grubu_hareketi_sirasi ON satin_alma_siparis_grubu_hareketi (grup_id, zaman);
CREATE TRIGGER satin_alma_siparis_grubu_hareketi_yalniz_ekleme BEFORE UPDATE OR DELETE ON satin_alma_siparis_grubu_hareketi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
