-- Örnek makine terminali Doğrudan kip (kart 4289 D3): makine başına "buraya kadar yazıldı" imleci ve bekleme nedeni; Doğrudan kipte
-- yazılan her tezgâh sayımının izi ve tekilliği. İkisi de yeni boş tablodur; başka tabloya dokunmaz, veri silmez, dönüştürmez.

-- Satır yalnız Doğrudan kipte vardır: kip değişince tablo boşaltılır (geçişte birikmiş fark yazılmasın). is_emri_id boşsa imleç geçiş anı
-- işaretidir. Bekleme yazılmayan farkın nedenidir; hata CORE'un reddi, sonraki deneme ardışık hatada uzar.
CREATE TABLE tezgah_sayim_imleci (
  makine_id integer PRIMARY KEY REFERENCES makine (id),
  is_emri_id integer REFERENCES uretim_emirleri_is_emri (id),
  imlec timestamptz NOT NULL,
  bekleme text CONSTRAINT tezgah_sayim_imleci_bekleme
    CHECK (bekleme IN ('buyuk-fark', 'asim', 'kisi-yok', 'smartes', 'okuma-yok', 'sayac-sifirlandi', 'baska-makine', 'hata')),
  hata text CONSTRAINT tezgah_sayim_imleci_hata CHECK (length(hata) <= 500),
  deneme integer NOT NULL DEFAULT 0 CONSTRAINT tezgah_sayim_imleci_deneme CHECK (deneme >= 0),
  sonraki_deneme timestamptz,
  degisti timestamptz NOT NULL
);
CREATE INDEX tezgah_sayim_imleci_is_emri ON tezgah_sayim_imleci (is_emri_id);

-- Yazım defteri (yalnız eklenir): bir sayaç penceresi [bas, bit] bir kez yazılır (Risk d3). Doğrudan yazım ve Doğrudan kipte operatörün
-- onayı; sayım uretim_sayimi'nda aynı işlemde, terminal kanalıyla ve kişiyle yazılır.
CREATE TABLE tezgah_sayim_yazimi (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  makine_id integer NOT NULL REFERENCES makine (id),
  cihaz_adi text NOT NULL CONSTRAINT tezgah_sayim_yazimi_cihaz_adi CHECK (btrim(cihaz_adi) <> '' AND length(cihaz_adi) <= 100),
  is_emri_id integer NOT NULL REFERENCES uretim_emirleri_is_emri (id),
  uretim_emri_id integer NOT NULL REFERENCES uretim_emri (id),
  kisi_id integer NOT NULL REFERENCES kisi (id),
  kaynak text NOT NULL CONSTRAINT tezgah_sayim_yazimi_kaynak CHECK (kaynak IN ('dogrudan', 'onay')),
  bas timestamptz NOT NULL,
  bit timestamptz NOT NULL,
  sayac bigint,
  tezgah_adedi integer NOT NULL,
  terminal_adedi integer NOT NULL,
  adet integer NOT NULL CONSTRAINT tezgah_sayim_yazimi_adet CHECK (adet > 0),
  olusma timestamptz NOT NULL,
  CONSTRAINT tezgah_sayim_yazimi_sira CHECK (bit >= bas),
  CONSTRAINT tezgah_sayim_yazimi_pencere_tek UNIQUE (makine_id, is_emri_id, bas)
);
CREATE INDEX tezgah_sayim_yazimi_is_emri ON tezgah_sayim_yazimi (is_emri_id);
CREATE INDEX tezgah_sayim_yazimi_uretim_emri ON tezgah_sayim_yazimi (uretim_emri_id);
CREATE INDEX tezgah_sayim_yazimi_kisi ON tezgah_sayim_yazimi (kisi_id);
CREATE TRIGGER tezgah_sayim_yazimi_degismez BEFORE UPDATE OR DELETE ON tezgah_sayim_yazimi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER tezgah_sayim_yazimi_bosaltilmaz BEFORE TRUNCATE ON tezgah_sayim_yazimi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
