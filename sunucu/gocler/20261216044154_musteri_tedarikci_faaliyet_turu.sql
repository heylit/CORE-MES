-- 4513 D7 (TL.002 kart maddesi): firmanın faaliyet türü (Üretim, Tasarım, Hizmet, Ham madde; çoklu). Liste sistemin sabitidir.
-- Tablo yenidir ve boş başlar; dolu tabloya dokunulmaz. Tedarikçide en az bir tür kuralı uygulamadadır (eski firmalar boş kalabilir).
CREATE TABLE musteri_tedarikci_firma_faaliyet_turu (
  firma_id int NOT NULL CONSTRAINT musteri_tedarikci_firma_faaliyet_turu_firma REFERENCES musteri_tedarikci_firma (id),
  tur text NOT NULL CONSTRAINT musteri_tedarikci_firma_faaliyet_turu_tur CHECK (tur IN ('uretim', 'tasarim', 'hizmet', 'hammadde')),
  PRIMARY KEY (firma_id, tur)
);
-- Değişiklik defteri (4466 sınıflandırma kalıbı): farkla yazıldığı için yalnız eklenen ya da kalkan satır deftere düşer.
CREATE TRIGGER musteri_tedarikci_firma_faaliyet_turu_degisiklik AFTER INSERT OR UPDATE OR DELETE ON musteri_tedarikci_firma_faaliyet_turu
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('firma_id,tur');
