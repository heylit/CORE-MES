-- 4280 (dilim 1, yalnız ekleyen göç): koşullu alternatif. Alternatif kartı (veride set) kartın standart alanlarını ayrı ayrı eşler, koşul
-- ve müşteri onayı taşır. Var olan satırlar değişmez: eski 'standart' satırı bugünkü anlamını korur, koşulsuz kart her yerde geçerlidir.

-- Standart ve belge alanları liste niteliğidir: kimyasal (kimstd), mekanik (mekstd), ölçü (olcustd), kaplama (kaplamastd) standardı,
-- ultrasonik muayene (ut), sertifika.
ALTER TABLE malzeme_alternatif_seti_niteligi
  DROP CONSTRAINT malzeme_alternatif_seti_niteligi_nitelik,
  ADD CONSTRAINT malzeme_alternatif_seti_niteligi_nitelik
    CHECK (nitelik IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans', 'kimstd', 'mekstd', 'olcustd', 'kaplamastd', 'ut', 'sertifika', 'd', 's', 'a', 'b', 't', 'D', 'h', 'l')),
  DROP CONSTRAINT malzeme_alternatif_seti_niteligi_bicim,
  ADD CONSTRAINT malzeme_alternatif_seti_niteligi_bicim CHECK (
    (nitelik IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans', 'kimstd', 'mekstd', 'olcustd', 'kaplamastd', 'ut', 'sertifika') AND alt IS NULL AND ust IS NULL AND pay_alt IS NULL AND pay_ust IS NULL
      AND ((kip IS NULL AND degerler IS NOT NULL AND cardinality(degerler) BETWEEN 1 AND 40) OR (kip = 'birebir' AND degerler IS NULL)))
    OR (nitelik NOT IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans', 'kimstd', 'mekstd', 'olcustd', 'kaplamastd', 'ut', 'sertifika') AND degerler IS NULL AND (
      ((kip IS NULL OR kip = 'aralik') AND (alt IS NOT NULL OR ust IS NOT NULL) AND pay_alt IS NULL AND pay_ust IS NULL)
      OR (kip = 'birebir' AND alt IS NULL AND ust IS NULL AND pay_alt IS NULL AND pay_ust IS NULL)
      OR (kip = 'pay' AND alt IS NULL AND ust IS NULL AND pay_alt IS NOT NULL AND pay_ust IS NOT NULL))));

ALTER TABLE malzeme_ortak_alternatif_karti_niteligi
  DROP CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_nitelik,
  ADD CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_nitelik
    CHECK (nitelik IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans', 'kimstd', 'mekstd', 'olcustd', 'kaplamastd', 'ut', 'sertifika', 'd', 's', 'a', 'b', 't', 'D', 'h', 'l')),
  DROP CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_bicim,
  ADD CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_bicim CHECK (
    (nitelik IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans', 'kimstd', 'mekstd', 'olcustd', 'kaplamastd', 'ut', 'sertifika') AND alt IS NULL AND ust IS NULL AND pay_alt IS NULL AND pay_ust IS NULL
      AND ((kip IS NULL AND degerler IS NOT NULL AND cardinality(degerler) BETWEEN 1 AND 40) OR (kip = 'birebir' AND degerler IS NULL)))
    OR (nitelik NOT IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans', 'kimstd', 'mekstd', 'olcustd', 'kaplamastd', 'ut', 'sertifika') AND degerler IS NULL AND (
      ((kip IS NULL OR kip = 'aralik') AND (alt IS NOT NULL OR ust IS NOT NULL) AND pay_alt IS NULL AND pay_ust IS NULL)
      OR (kip = 'birebir' AND alt IS NULL AND ust IS NULL AND pay_alt IS NULL AND pay_ust IS NULL)
      OR (kip = 'pay' AND alt IS NULL AND ust IS NULL AND pay_alt IS NOT NULL AND pay_ust IS NOT NULL))));

-- Koşul alanları: ek işlem notu emirde uyarı olur; onay gerekirse geçerli müşteri onayı olmadan seçilemez; bitiş o gün dahildir;
-- miktar sınırı ana kartın stok birimindedir.
ALTER TABLE malzeme_alternatif_seti
  ADD COLUMN ek_islem text CONSTRAINT malzeme_alternatif_seti_ek_islem CHECK (ek_islem IS NULL OR (btrim(ek_islem) = ek_islem AND ek_islem <> '' AND length(ek_islem) <= 120)),
  ADD COLUMN onay_gerekir boolean NOT NULL DEFAULT false,
  ADD COLUMN bitis date,
  ADD COLUMN miktar_siniri numeric(14, 3) CONSTRAINT malzeme_alternatif_seti_miktar_siniri CHECK (miktar_siniri > 0);

-- Müşteri onayı yalnız sete bağlanır; ortak kartta onay şartı karşılanamayacağı için sütunu yoktur.
ALTER TABLE malzeme_ortak_alternatif_karti
  ADD COLUMN ek_islem text CONSTRAINT malzeme_ortak_alternatif_karti_ek_islem CHECK (ek_islem IS NULL OR (btrim(ek_islem) = ek_islem AND ek_islem <> '' AND length(ek_islem) <= 120)),
  ADD COLUMN bitis date,
  ADD COLUMN miktar_siniri numeric(14, 3) CONSTRAINT malzeme_ortak_alternatif_karti_miktar_siniri CHECK (miktar_siniri > 0);

-- Koşul satırı ya sete ya ortak karta aittir; tür başına yalnız kendi değeri dolu, boş değer yazılamaz. Satırlar VE ile birleşir;
-- aynı türde birden çok satır o türde "bunlardan biri"dir. Kart pasiflense de koşul durur (yabancı anahtar kısıtlar, siliniyorsa reddeder).
CREATE TABLE malzeme_alternatif_kosulu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  set_id int CONSTRAINT malzeme_alternatif_kosulu_set REFERENCES malzeme_alternatif_seti (id) ON DELETE CASCADE,
  ortak_kart_id int CONSTRAINT malzeme_alternatif_kosulu_ortak_kart REFERENCES malzeme_ortak_alternatif_karti (id) ON DELETE CASCADE,
  tur text NOT NULL CONSTRAINT malzeme_alternatif_kosulu_tur CHECK (tur IN ('mamul', 'musteri', 'operasyon')),
  mamul_no int CONSTRAINT malzeme_alternatif_kosulu_mamul REFERENCES malzeme_katalog_karti (no),
  firma_id int CONSTRAINT malzeme_alternatif_kosulu_firma REFERENCES musteri_tedarikci_firma (id),
  operasyon text CONSTRAINT malzeme_alternatif_kosulu_operasyon
    CHECK (operasyon IS NULL OR (btrim(operasyon) = operasyon AND operasyon <> '' AND length(operasyon) <= 80)),
  CONSTRAINT malzeme_alternatif_kosulu_sahip CHECK ((set_id IS NULL) <> (ortak_kart_id IS NULL)),
  CONSTRAINT malzeme_alternatif_kosulu_deger CHECK (
    (tur = 'mamul' AND mamul_no IS NOT NULL AND firma_id IS NULL AND operasyon IS NULL)
    OR (tur = 'musteri' AND firma_id IS NOT NULL AND mamul_no IS NULL AND operasyon IS NULL)
    OR (tur = 'operasyon' AND operasyon IS NOT NULL AND mamul_no IS NULL AND firma_id IS NULL))
);
CREATE UNIQUE INDEX malzeme_alternatif_kosulu_tek ON malzeme_alternatif_kosulu
  (coalesce(set_id, 0), coalesce(ortak_kart_id, 0), tur, coalesce(mamul_no, 0), coalesce(firma_id, 0), coalesce(operasyon, ''));
CREATE INDEX malzeme_alternatif_kosulu_set_dizini ON malzeme_alternatif_kosulu (set_id) WHERE set_id IS NOT NULL;
CREATE INDEX malzeme_alternatif_kosulu_ortak_dizini ON malzeme_alternatif_kosulu (ortak_kart_id) WHERE ortak_kart_id IS NOT NULL;
CREATE TRIGGER malzeme_alternatif_kosulu_degisiklik AFTER INSERT OR UPDATE OR DELETE ON malzeme_alternatif_kosulu
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id');

-- Müşteri onayı (sapma izni) bir alternatif kartına verilir. Silinmez, iptalle kapanır ve iptal geri alınmaz: emir ikamesi onay_id'yi
-- yabancı anahtarsız iz olarak tutar. Onayı olan set silinemez (RESTRICT). Kullanılan miktar saklanmaz, ikamelerden toplanır.
-- Özet, onay anında alternatifin neyi kabul ettiğidir (alan, ana değer, alternatif); ana kart sonra değişse de onayın kapsamı okunur.
CREATE TABLE malzeme_alternatif_onayi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  set_id int NOT NULL CONSTRAINT malzeme_alternatif_onayi_set REFERENCES malzeme_alternatif_seti (id),
  firma_id int NOT NULL CONSTRAINT malzeme_alternatif_onayi_firma REFERENCES musteri_tedarikci_firma (id),
  mamul_no int CONSTRAINT malzeme_alternatif_onayi_mamul REFERENCES malzeme_katalog_karti (no),
  onay_no text NOT NULL CONSTRAINT malzeme_alternatif_onayi_no CHECK (btrim(onay_no) = onay_no AND onay_no <> '' AND length(onay_no) <= 40),
  baslangic date NOT NULL,
  bitis date,
  miktar_siniri numeric(14, 3) CONSTRAINT malzeme_alternatif_onayi_miktar CHECK (miktar_siniri > 0),
  ozet text NOT NULL CONSTRAINT malzeme_alternatif_onayi_ozet CHECK (btrim(ozet) <> '' AND length(ozet) <= 2000),
  iptal_zamani timestamptz,
  iptal_kisi_id int CONSTRAINT malzeme_alternatif_onayi_iptal_kisi REFERENCES kisi,
  surum int NOT NULL DEFAULT 1,
  guncelleyen_kisi_id int NOT NULL REFERENCES kisi,
  guncelleme timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT malzeme_alternatif_onayi_tarih CHECK (bitis IS NULL OR bitis >= baslangic),
  CONSTRAINT malzeme_alternatif_onayi_iptal CHECK ((iptal_zamani IS NULL) = (iptal_kisi_id IS NULL))
);
-- Müşteri aynı onay numarasıyla yenileyebilir: tekillik yalnız iptal edilmemiş onaylarda.
CREATE UNIQUE INDEX malzeme_alternatif_onayi_no_tek ON malzeme_alternatif_onayi (set_id, onay_no) WHERE iptal_zamani IS NULL;
CREATE FUNCTION malzeme_alternatif_onayi_korunur() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Müşteri onayı silinmez; iptal edilir.' USING ERRCODE = 'check_violation', CONSTRAINT = 'malzeme_alternatif_onayi_silinmez';
  END IF;
  IF OLD.iptal_zamani IS NOT NULL THEN
    RAISE EXCEPTION 'İptal edilen müşteri onayı değişmez.' USING ERRCODE = 'check_violation', CONSTRAINT = 'malzeme_alternatif_onayi_iptal_kalici';
  END IF;
  -- Onayın kapsamı ikamelerin dayandığı izdir: değişen kapsam yeni onaydır; yalnız iptal ve kayıt alanları değişir.
  IF (NEW.set_id, NEW.firma_id, NEW.mamul_no, NEW.onay_no, NEW.baslangic, NEW.bitis, NEW.miktar_siniri, NEW.ozet)
     IS DISTINCT FROM (OLD.set_id, OLD.firma_id, OLD.mamul_no, OLD.onay_no, OLD.baslangic, OLD.bitis, OLD.miktar_siniri, OLD.ozet) THEN
    RAISE EXCEPTION 'Müşteri onayının kapsamı değişmez; iptal edip yenisi girilir.' USING ERRCODE = 'check_violation', CONSTRAINT = 'malzeme_alternatif_onayi_kapsam_sabit';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER malzeme_alternatif_onayi_korunur BEFORE UPDATE OR DELETE ON malzeme_alternatif_onayi
  FOR EACH ROW EXECUTE FUNCTION malzeme_alternatif_onayi_korunur();
CREATE INDEX malzeme_alternatif_onayi_set_dizini ON malzeme_alternatif_onayi (set_id);
CREATE TRIGGER malzeme_alternatif_onayi_degisiklik AFTER INSERT OR UPDATE ON malzeme_alternatif_onayi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'guncelleme', 'guncelleyen_kisi_id');
