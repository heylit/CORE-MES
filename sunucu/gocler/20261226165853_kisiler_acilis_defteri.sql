-- 5047: Personel listesinde kişi kaydını açan değişiklik defterinden okunur; ekleme deftere düşmüyordu. Parola ve PIN özeti yine yazılmaz.
DROP TRIGGER kisi_degisiklik ON kisi;
CREATE TRIGGER kisi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON kisi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'parola_ozeti', 'oturumlar_gecersiz_once', 'surum');
