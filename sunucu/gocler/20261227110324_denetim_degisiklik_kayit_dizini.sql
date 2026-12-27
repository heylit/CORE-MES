-- Listelerin "Açan / düzenleyen" sütunu (5047) sayfadaki her kaydın son değişikliğini defterden okur; kaydın anahtarında dizin
-- yokken bu okuma bütün defteri tarıyordu. Aynı işlemde yazılan satırların zamanı eşittir, sırayı id belirler.
-- Üst tabloda kurulur: var olan ve sonradan açılacak aylık bölümlere geçer. Göç kendi transaction'ında koşar (CONCURRENTLY olamaz);
-- güncellemede sunucu kapalıdır. Satır değişmez.
CREATE INDEX denetim_degisiklik_kayit ON denetim_degisiklik (tablo, anahtar, zaman DESC, id DESC);
