-- Markalama tanımı aynı satırda sürümlenir (surum her yazımda artar); konfigürasyon kilidi (3998-6, karar 3998 b) eski sürümü
-- gösterebilsin diye her yazım tanımın o anki hâlini değişmez bir kayıt olarak bırakır. Yalnız ekler: bugünkü tanımlar bugünkü
-- sürümleriyle doldurulur; var olan hiçbir satır değişmez.
CREATE TABLE markalama_tanimi_surumu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tanim_id int NOT NULL REFERENCES markalama_tanimi,
  surum int NOT NULL CONSTRAINT markalama_tanimi_surumu_surum CHECK (surum > 0),
  malzeme_id int NOT NULL,
  op_no int NOT NULL,
  yazan_kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL,
  -- Yazım anındaki tanım alanları ve markalar (yayın gibi donar).
  icerik jsonb NOT NULL,
  CONSTRAINT markalama_tanimi_surumu_tekil UNIQUE (tanim_id, surum)
);
CREATE INDEX markalama_tanimi_surumu_malzeme_idx ON markalama_tanimi_surumu (malzeme_id, tanim_id, surum DESC);
CREATE INDEX markalama_tanimi_surumu_yazan_idx ON markalama_tanimi_surumu (yazan_kisi_id);

CREATE TRIGGER markalama_tanimi_surumu_degismez BEFORE UPDATE OR DELETE ON markalama_tanimi_surumu
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER markalama_tanimi_surumu_bosaltilmaz BEFORE TRUNCATE ON markalama_tanimi_surumu
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- İçerik biçimi sunucu/moduller/markalama/sorgular.ts tanimSurumuYaz ile aynıdır; ölçüler metin olarak donar (kayan nokta yuvarlaması yok).
INSERT INTO markalama_tanimi_surumu (tanim_id, surum, malzeme_id, op_no, yazan_kisi_id, zaman, icerik)
SELECT t.id, t.surum, t.malzeme_id, t.op_no, t.degistiren_kisi_id, t.degisme_zamani, jsonb_build_object(
    'bicim', 1,
    'tanim', jsonb_build_object('opNo', t.op_no, 'operasyonId', t.operasyon_id, 'uretimEmriId', t.uretim_emri_id,
      'cizimRevizyonKodu', t.cizim_revizyon_kodu, 'seriSablonu', t.seri_sablonu, 'sayacKapsami', t.sayac_kapsami,
      'baslangicSirasi', t.baslangic_sirasi, 'dogrulama', t.dogrulama, 'aktif', t.aktif,
      'modelBelgeId', t.model_belge_id, 'modelRevizyon', t.model_revizyon),
    'alanlar', coalesce((SELECT jsonb_agg(jsonb_build_object('sira', a.sira, 'ad', a.ad, 'icerik', a.icerik, 'sabitMetin', a.sabit_metin,
        'kodTuru', a.kod_turu, 'yontem', a.yontem, 'yaziYuksekligiMm', a.yazi_yuksekligi_mm::text, 'yaziDerinligiMm', a.yazi_derinligi_mm::text,
        'yaziTipi', a.yazi_tipi, 'program', a.program, 'yuzey', a.yuzey,
        'yer', CASE WHEN a.merkez_x IS NULL THEN NULL ELSE jsonb_build_object(
          'merkez', jsonb_build_array(a.merkez_x::text, a.merkez_y::text, a.merkez_z::text),
          'normal', jsonb_build_array(a.normal_x::text, a.normal_y::text, a.normal_z::text),
          'enMm', a.en_mm::text, 'boyMm', a.boy_mm::text, 'aciDerece', a.aci_derece::text) END) ORDER BY a.sira)
      FROM markalama_alani a WHERE a.tanim_id = t.id), '[]'::jsonb))
  FROM markalama_tanimi t;
