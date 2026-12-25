-- 4886 D4b: kanun, yönetmelik, tebliğ, standart ve müşteri şartnamesi. Yalnız iki yeni tablo ekler. Dosya ve tam metin tutulmaz:
-- kopya eskiyince yanlış metin okunur; standardın metni ayrıca telifle korunur. Sunucu bağlantıya gitmez, kişi bakar ve yazar.
CREATE TABLE belge_merkezi_dis_kaynak (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tur text NOT NULL CONSTRAINT belge_merkezi_dis_kaynak_tur CHECK (tur IN ('kanun', 'yonetmelik', 'teblig', 'standart', 'musteri-sartnamesi')),
  numara text CONSTRAINT belge_merkezi_dis_kaynak_numara_dolu CHECK (btrim(numara) <> ''),
  ad text NOT NULL CONSTRAINT belge_merkezi_dis_kaynak_ad_dolu CHECK (btrim(ad) <> ''),
  yayimlayan text CONSTRAINT belge_merkezi_dis_kaynak_yayimlayan_dolu CHECK (btrim(yayimlayan) <> ''),
  -- Yalnız http ve https: başka şema tıklanınca tarayıcıda komut çalıştırabilir.
  baglanti text CONSTRAINT belge_merkezi_dis_kaynak_baglanti CHECK (baglanti ~* '^https?://'),
  -- Resmî Gazete tarihi ve sayısı ya da standardın baskısı.
  yayin text CONSTRAINT belge_merkezi_dis_kaynak_yayin_dolu CHECK (btrim(yayin) <> ''),
  -- formlar_kategori kimlikleri; boşsa bütün şirketi ilgilendirir.
  bolumler int[] NOT NULL DEFAULT '{}',
  aralik_ay int CONSTRAINT belge_merkezi_dis_kaynak_aralik CHECK (aralik_ay BETWEEN 1 AND 120),
  -- Kaldırılan kayıt silinmez, kontrolleriyle okunur.
  kaldirildi timestamptz,
  kaldiran_id int CONSTRAINT belge_merkezi_dis_kaynak_kaldiran REFERENCES kisi (id),
  kaldirma_nedeni text,
  olusturan_id int NOT NULL CONSTRAINT belge_merkezi_dis_kaynak_olusturan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  guncelleyen_id int CONSTRAINT belge_merkezi_dis_kaynak_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT belge_merkezi_dis_kaynak_surum CHECK (surum >= 1),
  CONSTRAINT belge_merkezi_dis_kaynak_kaldirma_butun CHECK (
    (kaldirildi IS NULL AND kaldiran_id IS NULL AND kaldirma_nedeni IS NULL) OR (kaldirildi IS NOT NULL AND kaldiran_id IS NOT NULL AND btrim(kaldirma_nedeni) <> ''))
);
-- Aynı kanun iki kez açılmaz; kaldırılanın numarası yeniden açılabilir (yürürlüğe yeniden giren metin).
CREATE UNIQUE INDEX belge_merkezi_dis_kaynak_numara_tek ON belge_merkezi_dis_kaynak (tur, (replace(public.arama_sade(numara), ' ', ''))) WHERE kaldirildi IS NULL;
CREATE TRIGGER belge_merkezi_dis_kaynak_degisiklik AFTER INSERT OR UPDATE OR DELETE ON belge_merkezi_dis_kaynak
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'olusturan_id', 'olusturma', 'guncelleyen_id', 'guncelleme');

-- Kim, ne zaman baktı ve ne gördü. "etki": değişen metnin şirkete etkisi değerlendirildi; değişmiş kaydın açık işaretini kapatır.
CREATE TABLE belge_merkezi_dis_kaynak_kontrolu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kaynak_id int NOT NULL CONSTRAINT belge_merkezi_dis_kaynak_kontrolu_kaynak REFERENCES belge_merkezi_dis_kaynak (id),
  sonuc text NOT NULL CONSTRAINT belge_merkezi_dis_kaynak_kontrolu_sonuc CHECK (sonuc IN ('ayni', 'degismis', 'etki')),
  tarih date NOT NULL,
  aciklama text CONSTRAINT belge_merkezi_dis_kaynak_kontrolu_aciklama_dolu CHECK (btrim(aciklama) <> ''),
  kisi_id int NOT NULL CONSTRAINT belge_merkezi_dis_kaynak_kontrolu_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT belge_merkezi_dis_kaynak_kontrolu_aciklama_zorunlu CHECK (sonuc = 'ayni' OR aciklama IS NOT NULL)
);
CREATE INDEX belge_merkezi_dis_kaynak_kontrolu_kaynak_no ON belge_merkezi_dis_kaynak_kontrolu (kaynak_id, id);

CREATE FUNCTION belge_merkezi_dis_kaynak_kontrolu_degismez() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Mevzuat kontrolü değişmez ve silinmez' USING ERRCODE = 'check_violation', CONSTRAINT = 'belge_merkezi_dis_kaynak_kontrolu_degismez';
END $$;
CREATE TRIGGER belge_merkezi_dis_kaynak_kontrolu_degismez BEFORE UPDATE OR DELETE ON belge_merkezi_dis_kaynak_kontrolu
  FOR EACH ROW EXECUTE FUNCTION belge_merkezi_dis_kaynak_kontrolu_degismez();
CREATE TRIGGER belge_merkezi_dis_kaynak_kontrolu_bosaltilmaz BEFORE TRUNCATE ON belge_merkezi_dis_kaynak_kontrolu
  FOR EACH STATEMENT EXECUTE FUNCTION belge_merkezi_dis_kaynak_kontrolu_degismez();
CREATE TRIGGER belge_merkezi_dis_kaynak_kontrolu_degisiklik AFTER INSERT OR UPDATE OR DELETE ON belge_merkezi_dis_kaynak_kontrolu
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'zaman');
