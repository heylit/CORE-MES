-- 5047: finans ayar listelerinde son düzenleyen değişiklik defterinden okunur; açan satırdadır ama düzelteni tutan sütun yoktu.
CREATE TRIGGER finans_hesap_degisiklik AFTER INSERT OR UPDATE OR DELETE ON finans_hesap
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');

CREATE TRIGGER finans_kdv_orani_degisiklik AFTER INSERT OR UPDATE OR DELETE ON finans_kdv_orani
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('oran,gecerlilik_baslangic', 'surum');

CREATE TRIGGER finans_sabit_kiymet_degisiklik AFTER INSERT OR UPDATE OR DELETE ON finans_sabit_kiymet
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');
