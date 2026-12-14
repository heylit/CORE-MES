-- 4466: firmanın sattığı ya da yaptığı kategoriler (Malzemeler kategori ağacının (tür, kod) anahtarı; Kalite onayıyla aynı) ve sektörleri.
-- Beyandır, onay değildir (onay Kalite'de). Bütün tablolar yenidir; dolu tabloya dokunulmaz. Firma silinmez (pasife alınır).
CREATE TABLE musteri_tedarikci_firma_kategorisi (
  firma_id int NOT NULL CONSTRAINT musteri_tedarikci_firma_kategorisi_firma REFERENCES musteri_tedarikci_firma (id),
  kategori_turu text NOT NULL CONSTRAINT musteri_tedarikci_firma_kategorisi_tur CHECK (kategori_turu IN ('hammadde', 'sarf', 'demirbas', 'hizmet')),
  kategori_kodu text NOT NULL CONSTRAINT musteri_tedarikci_firma_kategorisi_kod
    CHECK (btrim(kategori_kodu) = kategori_kodu AND kategori_kodu <> '' AND length(kategori_kodu) <= 40),
  aciklama text CONSTRAINT musteri_tedarikci_firma_kategorisi_aciklama CHECK (aciklama IS NULL OR (btrim(aciklama) = aciklama AND aciklama <> '' AND length(aciklama) <= 200)),
  PRIMARY KEY (firma_id, kategori_turu, kategori_kodu)
);
-- Firma listesi kategoriyle süzülür.
CREATE INDEX musteri_tedarikci_firma_kategorisi_kategori ON musteri_tedarikci_firma_kategorisi (kategori_turu, kategori_kodu);

-- Sektör listesi sistemin kendi genel sabitleridir; firma adı değildir.
CREATE TABLE musteri_tedarikci_sektor (
  kod text PRIMARY KEY CONSTRAINT musteri_tedarikci_sektor_kod CHECK (kod ~ '^[a-z][a-z0-9-]{1,29}$'),
  ad text NOT NULL CONSTRAINT musteri_tedarikci_sektor_ad CHECK (btrim(ad) = ad AND ad <> '' AND length(ad) <= 60),
  sira smallint NOT NULL DEFAULT 0,
  aktif boolean NOT NULL DEFAULT true
);
INSERT INTO musteri_tedarikci_sektor (kod, ad, sira) VALUES
  ('savunma', 'Savunma', 1), ('havacilik', 'Havacılık ve uzay', 2), ('otomotiv', 'Otomotiv', 3), ('rayli', 'Raylı sistemler', 4),
  ('enerji', 'Enerji', 5), ('medikal', 'Medikal', 6), ('makine', 'Makine imalatı', 7), ('tarim', 'Tarım makineleri', 8),
  ('denizcilik', 'Gemi ve denizcilik', 9), ('diger', 'Diğer', 10);

CREATE TABLE musteri_tedarikci_firma_sektoru (
  firma_id int NOT NULL CONSTRAINT musteri_tedarikci_firma_sektoru_firma REFERENCES musteri_tedarikci_firma (id),
  sektor_kodu text NOT NULL CONSTRAINT musteri_tedarikci_firma_sektoru_sektor REFERENCES musteri_tedarikci_sektor (kod),
  PRIMARY KEY (firma_id, sektor_kodu)
);
-- Firma listesi sektörle süzülür.
CREATE INDEX musteri_tedarikci_firma_sektoru_sektor ON musteri_tedarikci_firma_sektoru (sektor_kodu, firma_id);

-- Değişiklik defteri (1372 a kalıbı): kayıt farkla yazıldığı için yalnız eklenen, kalkan ya da notu değişen satır deftere düşer.
CREATE TRIGGER musteri_tedarikci_firma_kategorisi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON musteri_tedarikci_firma_kategorisi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('firma_id,kategori_turu,kategori_kodu');
CREATE TRIGGER musteri_tedarikci_firma_sektoru_degisiklik AFTER INSERT OR UPDATE OR DELETE ON musteri_tedarikci_firma_sektoru
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('firma_id,sektor_kodu');
