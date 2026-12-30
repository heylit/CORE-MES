-- Widget kişinin ayarıdır ve varsayılan kapalıdır (kart 5645). Eski satırların seçimi, tuşları ve sürümü değişmez; ayarı açan kişi
-- bıraktığı dizilimi bulur.
ALTER TABLE profil_widget_tercihi ADD COLUMN acik boolean NOT NULL DEFAULT false;
