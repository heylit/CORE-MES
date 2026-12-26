-- 5047: ölçü aletinin ve alet türünün açanı ve son düzenleyeni değişiklik defterinden okunur; ikisi de hiçbir yere yazılmıyordu.
-- Aletin sürümü girer: kalibrasyon kaydı eklenen ya da iptal edilen alette alet satırında yalnız sürüm artar.
CREATE TRIGGER olcu_aleti_degisiklik AFTER INSERT OR UPDATE OR DELETE ON olcu_aleti
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id');

CREATE TRIGGER olcu_aleti_turu_degisiklik AFTER INSERT OR UPDATE OR DELETE ON olcu_aleti_turu
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');
