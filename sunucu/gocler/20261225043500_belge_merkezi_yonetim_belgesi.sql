-- 4886 D4a: prosedür, talimat ve öteki yönetim belgeleri. Yalnız yeni tablo ekler; Çizim Merkezi'nin tablolarına dokunmaz: ayrı durduğu
-- için çizim listesi, sayaçları, seçicileri ve uçları yönetim belgesini hiç görmez.
CREATE TABLE belge_merkezi_yonetim_belgesi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  numara text NOT NULL CONSTRAINT belge_merkezi_yonetim_belgesi_numara_dolu CHECK (btrim(numara) <> ''),
  ad text NOT NULL CONSTRAINT belge_merkezi_yonetim_belgesi_ad_dolu CHECK (btrim(ad) <> ''),
  tur text NOT NULL CONSTRAINT belge_merkezi_yonetim_belgesi_tur CHECK (tur IN (
    'el-kitabi', 'yonetim-dokumani', 'ana-surec', 'organizasyon-semasi', 'kilavuz', 'prosedur', 'talimat', 'liste', 'plan', 'rapor', 'sablon', 'proses', 'is-akisi')),
  bolum_id int NOT NULL CONSTRAINT belge_merkezi_yonetim_belgesi_bolum REFERENCES formlar_kategori (id),
  -- Kâğıttaki gizlilik yazısı; okuyanı "kisitli" ve rol listesi belirler. Kısıtlı ve listesi boş belgeyi yalnız hazırlayan ve yayımlayan görür.
  gizlilik text CONSTRAINT belge_merkezi_yonetim_belgesi_gizlilik CHECK (btrim(gizlilik) <> ''),
  kisitli boolean NOT NULL DEFAULT false,
  goren_roller int[] NOT NULL DEFAULT '{}',
  gozden_gecirme date,
  -- Yürürlükten kaldırılan belge silinmez, numarası yeniden kullanılmaz.
  kaldirildi timestamptz,
  kaldiran_id int CONSTRAINT belge_merkezi_yonetim_belgesi_kaldiran REFERENCES kisi (id),
  kaldirma_nedeni text,
  olusturan_id int NOT NULL CONSTRAINT belge_merkezi_yonetim_belgesi_olusturan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  guncelleyen_id int CONSTRAINT belge_merkezi_yonetim_belgesi_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT belge_merkezi_yonetim_belgesi_surum CHECK (surum >= 1),
  CONSTRAINT belge_merkezi_yonetim_belgesi_kaldirma_butun CHECK (
    (kaldirildi IS NULL AND kaldiran_id IS NULL AND kaldirma_nedeni IS NULL) OR (kaldirildi IS NOT NULL AND kaldiran_id IS NOT NULL AND btrim(kaldirma_nedeni) <> ''))
);
-- Numara boşluktan ve büyük, küçük harften etkilenmeden tekildir; formların numarasıyla çakışmayı ortak kilit altında kod denetler.
CREATE UNIQUE INDEX belge_merkezi_yonetim_belgesi_numara_tek ON belge_merkezi_yonetim_belgesi (replace(public.arama_sade(numara), ' ', ''));
CREATE TRIGGER belge_merkezi_yonetim_belgesi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON belge_merkezi_yonetim_belgesi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'olusturan_id', 'olusturma', 'guncelleyen_id', 'guncelleme');

CREATE TABLE belge_merkezi_yonetim_surumu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  belge_id int NOT NULL CONSTRAINT belge_merkezi_yonetim_surumu_belge REFERENCES belge_merkezi_yonetim_belgesi (id),
  durum text NOT NULL DEFAULT 'taslak' CONSTRAINT belge_merkezi_yonetim_surumu_durum CHECK (durum IN ('taslak', 'onay-bekliyor', 'yayinda', 'eski')),
  -- Kâğıttaki revizyon numarası ve tarihi; toplu alınan taslakta boş olabilir, onaya giderken doludur.
  rev_no text CONSTRAINT belge_merkezi_yonetim_surumu_rev_dolu CHECK (btrim(rev_no) <> ''),
  rev_tarihi date,
  ne_degisti text CONSTRAINT belge_merkezi_yonetim_surumu_ne_degisti CHECK (btrim(ne_degisti) <> ''),
  ozet text NOT NULL,
  hazirlayan_id int NOT NULL CONSTRAINT belge_merkezi_yonetim_surumu_hazirlayan REFERENCES kisi (id),
  hazirlandi timestamptz NOT NULL DEFAULT now(),
  gonderen_id int CONSTRAINT belge_merkezi_yonetim_surumu_gonderen REFERENCES kisi (id),
  gonderildi timestamptz,
  geri_ceviren_id int CONSTRAINT belge_merkezi_yonetim_surumu_geri_ceviren REFERENCES kisi (id),
  geri_neden text,
  -- Yayım anındaki numara ve ad da kopyalanır: belgenin adı sonra değişse de eski sürüm kendi adıyla okunur.
  numara text,
  ad text,
  yayimlayan_id int CONSTRAINT belge_merkezi_yonetim_surumu_yayimlayan REFERENCES kisi (id),
  -- Vekil yayımladıysa adına yayımladığı kişi.
  adina_id int CONSTRAINT belge_merkezi_yonetim_surumu_adina REFERENCES kisi (id),
  yayimlandi timestamptz,
  CONSTRAINT belge_merkezi_yonetim_surumu_dosya_tek UNIQUE (belge_id, ozet),
  CONSTRAINT belge_merkezi_yonetim_surumu_rev_butun CHECK (durum = 'taslak' OR (rev_no IS NOT NULL AND rev_tarihi IS NOT NULL)),
  CONSTRAINT belge_merkezi_yonetim_surumu_gonderme_butun CHECK (durum <> 'onay-bekliyor' OR (gonderen_id IS NOT NULL AND gonderildi IS NOT NULL)),
  CONSTRAINT belge_merkezi_yonetim_surumu_geri_butun CHECK ((geri_ceviren_id IS NULL) = (geri_neden IS NULL)),
  CONSTRAINT belge_merkezi_yonetim_surumu_yayim_butun CHECK (
    (durum IN ('yayinda', 'eski')) = (yayimlayan_id IS NOT NULL AND yayimlandi IS NOT NULL AND numara IS NOT NULL AND ad IS NOT NULL)
    AND (adina_id IS NULL OR yayimlayan_id IS NOT NULL))
);
-- "0" ile "00" aynı revizyondur; harfli numarada büyük ve küçük harf aynıdır.
CREATE UNIQUE INDEX belge_merkezi_yonetim_surumu_rev_tek ON belge_merkezi_yonetim_surumu
  (belge_id, (CASE WHEN rev_no ~ '^[0-9]+$' THEN ltrim(rev_no, '0') ELSE replace(public.arama_sade(rev_no), ' ', '') END));
CREATE UNIQUE INDEX belge_merkezi_yonetim_surumu_tek_yayinda ON belge_merkezi_yonetim_surumu (belge_id) WHERE durum = 'yayinda';
CREATE UNIQUE INDEX belge_merkezi_yonetim_surumu_tek_taslak ON belge_merkezi_yonetim_surumu (belge_id) WHERE durum IN ('taslak', 'onay-bekliyor');
CREATE INDEX belge_merkezi_yonetim_surumu_ozet ON belge_merkezi_yonetim_surumu (ozet);

-- Yayımlanan sürüm değişmez ve silinmez: yalnız yenisi yayımlanınca "eski" olur, eski sürüm yeniden yayına alınmaz.
CREATE FUNCTION belge_merkezi_yonetim_surumu_degismez() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE beklenen belge_merkezi_yonetim_surumu;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'Yönetim belgesi sürümleri toptan silinmez' USING ERRCODE = 'check_violation', CONSTRAINT = 'belge_merkezi_yonetim_surumu_silinmez';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.durum IN ('yayinda', 'eski') THEN
      RAISE EXCEPTION 'Yayımlanmış sürüm silinmez' USING ERRCODE = 'check_violation', CONSTRAINT = 'belge_merkezi_yonetim_surumu_silinmez';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.durum IN ('yayinda', 'eski') THEN
    beklenen := OLD;
    IF OLD.durum = 'yayinda' THEN beklenen.durum := NEW.durum; END IF;
    IF NEW IS DISTINCT FROM beklenen OR NEW.durum NOT IN ('yayinda', 'eski') THEN
      RAISE EXCEPTION 'Yayımlanmış sürüm değişmez' USING ERRCODE = 'check_violation', CONSTRAINT = 'belge_merkezi_yonetim_surumu_degismez';
    END IF;
  ELSIF NEW.belge_id <> OLD.belge_id OR NEW.durum = 'eski' OR (NEW.durum = 'yayinda' AND OLD.durum <> 'onay-bekliyor') THEN
    RAISE EXCEPTION 'Sürüm bu yöne geçmez (% -> %)', OLD.durum, NEW.durum USING ERRCODE = 'check_violation', CONSTRAINT = 'belge_merkezi_yonetim_surumu_durum_sirasi';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER belge_merkezi_yonetim_surumu_degismez BEFORE UPDATE OR DELETE ON belge_merkezi_yonetim_surumu
  FOR EACH ROW EXECUTE FUNCTION belge_merkezi_yonetim_surumu_degismez();
CREATE TRIGGER belge_merkezi_yonetim_surumu_bosaltilmaz BEFORE TRUNCATE ON belge_merkezi_yonetim_surumu
  FOR EACH STATEMENT EXECUTE FUNCTION belge_merkezi_yonetim_surumu_degismez();
CREATE TRIGGER belge_merkezi_yonetim_surumu_degisiklik AFTER INSERT OR UPDATE OR DELETE ON belge_merkezi_yonetim_surumu
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'ozet', 'hazirlandi', 'gonderildi', 'yayimlandi');
