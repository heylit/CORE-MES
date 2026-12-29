// Yalnız testler için: test, şemasını kurduktan sonra bunu koşar (`ortam.sahip.sorgu(FIRMALAR_ONAYLI_BASLAR)`); bundan sonra açılan her
// firma Kalite Merkezi'nde Onaylı başlar. Onaylı olmayan tedarikçiye sipariş gerekçe ister (4872 madde 17 a); konusu o olmayan test
// siparişini gerekçesiz verir, konusu o olan test kendi durumunu yazar.
export const FIRMALAR_ONAYLI_BASLAR = `
  CREATE FUNCTION deneme_firma_onayli() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, gerekce, kisi_id)
      SELECT NEW.id, 'onayli', 'elle', 'Deneme', min(id) FROM kisi HAVING min(id) IS NOT NULL;
    RETURN NULL;
  END $$;
  CREATE TRIGGER deneme_firma_onayli AFTER INSERT ON musteri_tedarikci_firma FOR EACH ROW EXECUTE FUNCTION deneme_firma_onayli();`;

// Kategori zorunludur ve kimin açacağı role bağlıdır (5450); konusu o olmayan test talebini 'Kalite' ile açar. Kalite her talep türünü kabul
// eder; bunu koşan testte var olan ve sonradan açılan her role açıktır.
export const KALITE_KATEGORISI_HERKESE = `
  INSERT INTO satin_alma_kategori_rolu (on_kod, rol_id) SELECT 'KLT', id FROM rol ON CONFLICT DO NOTHING;
  CREATE FUNCTION deneme_kalite_kategorisi() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    INSERT INTO satin_alma_kategori_rolu (on_kod, rol_id) VALUES ('KLT', NEW.id);
    RETURN NULL;
  END $$;
  CREATE TRIGGER deneme_kalite_kategorisi AFTER INSERT ON rol FOR EACH ROW EXECUTE FUNCTION deneme_kalite_kategorisi();`;

// Yalnız 2. onayı (müdürün onayı) sınayan testler için: hiçbir kategori 1. onayı (planlama) istemez. İki onaylı akış planlama-onayi.test.ts'tedir.
export const PLANLAMA_ONAYI_ISTENMEZ = 'UPDATE satin_alma_kategori_kurali SET planlama_onayi = false';
