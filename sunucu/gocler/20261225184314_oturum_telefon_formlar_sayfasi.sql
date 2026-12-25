-- Telefon profilinde Formlar ve Belgeler sayfası (4886, kullanıcı 25.12.2026): prosedür ve talimat listesi ile belge bilgileri okunur.
-- Neyin açıldığını çekirdekteki uç katmanı belirler; bu satır yalnız sayfayı menüye ve adrese açar. Yöneticinin düzenlediği liste
-- korunur. Sürüm artar: açık kalmış profil ekranı bu sayfayı fark etmeden silmesin.
UPDATE oturum_cihaz_profili SET sayfalar = sayfalar || ARRAY['sayfa.formlar'], surum = surum + 1
 WHERE kod = 'telefon' AND NOT ('sayfa.formlar' = ANY (sayfalar));
