-- 5047: talep ve teklif listelerinde açan ve son düzenleyen değişiklik defterinden okunur; ikisi de deftere yazılmıyordu.
-- Logo eşitlemesi ve işleme alma damgası kişinin düzenlemesi değildir, deftere girmez (sipariş tetiğiyle aynı kural). Talebin sürümü
-- girer: kalemi, teklifi ya da onayı değişen talepte başlık satırında yalnız sürüm artar.
CREATE TRIGGER satin_alma_talep_degisiklik AFTER INSERT OR UPDATE OR DELETE ON satin_alma_talep
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'guncelleme', 'durum_zamani', 'inceleme_zamani', 'inceleyen_kisi_id',
    'logo_kayit_no', 'logo_gonderim_durumu', 'logo_hata', 'logo_firma', 'logo_donem');

CREATE TRIGGER satin_alma_teklif_degisiklik AFTER INSERT OR UPDATE OR DELETE ON satin_alma_teklif
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('talep_id,id', 'sira', 'ilk_toplam');
