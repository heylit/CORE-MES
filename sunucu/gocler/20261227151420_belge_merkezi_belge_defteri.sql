-- 5047: belge listesinde son düzenleyen değişiklik defterinden okunur; belge kaydı deftere yazılmıyordu.
-- Sürüm girer: revizyonu ya da bağı değişen belgede başlık satırında yalnız sürüm artar. Güncelleme zamanı yazılmaz, defterin zamanıdır.
CREATE TRIGGER belge_merkezi_belge_degisiklik AFTER INSERT OR UPDATE OR DELETE ON belge_merkezi_belge
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'guncellendi');
