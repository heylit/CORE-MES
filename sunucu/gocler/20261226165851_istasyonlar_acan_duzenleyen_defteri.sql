-- 5047: listelerde kaydı açan ve son düzenleyen değişiklik defterinden okunur. İş merkezi ve makinede ekleme deftere düşmüyordu, ekip ve operasyon tipi hiç yazılmıyordu.
DROP TRIGGER is_merkezi_degisiklik ON is_merkezi;
CREATE TRIGGER is_merkezi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON is_merkezi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');

DROP TRIGGER makine_degisiklik ON makine;
CREATE TRIGGER makine_degisiklik AFTER INSERT OR UPDATE OR DELETE ON makine
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');

CREATE TRIGGER ekip_degisiklik AFTER INSERT OR UPDATE OR DELETE ON ekip
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');

CREATE TRIGGER istasyonlar_operasyon_tipi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON istasyonlar_operasyon_tipi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');
