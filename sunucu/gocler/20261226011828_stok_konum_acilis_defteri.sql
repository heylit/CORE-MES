-- 5047: Konumlar listesinde konumu açan değişiklik defterinden okunur; ekleme deftere düşmüyordu.
DROP TRIGGER stok_konum_degisiklik ON stok_konum;
CREATE TRIGGER stok_konum_degisiklik AFTER INSERT OR UPDATE OR DELETE ON stok_konum
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');
