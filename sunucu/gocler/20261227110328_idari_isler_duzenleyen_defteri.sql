-- 5047: demirbaş, araç ve periyodik kontrol listelerinde son düzenleyen değişiklik defterinden okunur; açan satırdadır ama düzelteni tutan sütun yoktu.
CREATE TRIGGER idari_isler_demirbas_degisiklik AFTER INSERT OR UPDATE OR DELETE ON idari_isler_demirbas
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');

CREATE TRIGGER idari_isler_arac_degisiklik AFTER INSERT OR UPDATE OR DELETE ON idari_isler_arac
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');

CREATE TRIGGER idari_isler_kontrol_degisiklik AFTER INSERT OR UPDATE OR DELETE ON idari_isler_kontrol
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');
