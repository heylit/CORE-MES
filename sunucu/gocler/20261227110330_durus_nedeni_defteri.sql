-- 5047: duruş nedeninin açanı ve son düzenleyeni değişiklik defterinden okunur; ikisi de hiçbir yere yazılmıyordu.
-- Sıra girmez: bir nedeni taşımak komşu nedenlerin de sırasını değiştirir, onların düzenlemesi değildir.
CREATE TRIGGER durus_nedeni_degisiklik AFTER INSERT OR UPDATE OR DELETE ON durus_nedeni
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'sira', 'surum');
