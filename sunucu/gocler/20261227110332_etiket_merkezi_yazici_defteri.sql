-- 5047: yazıcı satırı yalnız son yazanı tutuyordu; düzenlenince açan siliniyordu. Açan artık değişiklik defterinden okunur.
-- Adres deftere girmez: yazıcının ağ adresi Etiket Merkezi dışına çıkmaz. Adresi değişen yazıcıda sürüm yazılır.
CREATE TRIGGER etiket_merkezi_yazici_degisiklik AFTER INSERT OR UPDATE OR DELETE ON etiket_merkezi_yazici
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'adres', 'degistiren_kisi_id', 'degisme_zamani');
