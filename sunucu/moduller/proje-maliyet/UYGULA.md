# UYGULA: proje-maliyet

1. `npm run goc` (`20261019093000_proje_maliyet_defteri.sql`: boş tablo; veri taşımaz; 4116 `20261201144241_proje_maliyet_malzeme_defteri.sql`: boş tablo, yalnız ekleme; veri taşımaz).
2. Ekran: Projeler > proje ayrıntısı > Maliyet sekmesi (Projeler sekmeyi ekleyince). Görmek için `finans.maliyet-oku`; tutar, katkı ve kâr için ayrıca `siparisler.fiyat-oku`.
3. Doğru sonuç için: proje siparişe bağlı olmalı, sipariş para birimi TRY değilse kur girilmeli; Finans'ta istasyon, kişi ve malzeme birim maliyeti (TRY) girilmeli.
