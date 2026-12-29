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
