-- 5047: sevkiyat noktasının ve aracının açanı ve son düzenleyeni değişiklik defterinden okunur; ikisi de hiçbir yere yazılmıyordu.
-- Aracın maliyet oranları deftere girmez: rakam yalnız maliyet yetkilisine açıktır (200 a). Yalnız oranı değişen araçta sürüm yazılır.
CREATE TRIGGER sevkiyat_noktasi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON sevkiyat_noktasi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');

CREATE TRIGGER sevkiyat_araci_degisiklik AFTER INSERT OR UPDATE OR DELETE ON sevkiyat_araci
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'kilometre_maliyeti', 'saat_maliyeti', 'gunluk_maliyet');
