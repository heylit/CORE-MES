# Notlar: imza-yetkileri

- Rol ve vekil kodları belgedeki görevlerdir; uygulama rollerine bağlanmaz (karşılığı olmayan görevler var).
- Belgenin tutarları, karar ve belge no'su depoya girmez; testler ORN- verisi kullanır.
- Ekran Onaylar ve Vekaletler'in maddesidir; `/onaylar` kökü `bildirim` modülündedir ve onay sayfası olmayan rolü buraya yönlendirir.
- Test sırası önemlidir: yayımlanan revizyon silinemediği için `imza-yetkileri.test.ts` sonraki testlere yayında satır bırakır.
- İlk taslak `paylasilan/imza-yetkisi-sablonu.ts`'ten açılır: iş adı, bölümü ve rol dağılımı; tutar, eşik, belge ve karar no'su, kural metni şablona girmez.
- Taslakta "kim imzalar" cevabı ve PDF yoktur: limitleri eksik işten yanlış cevap çıkar.
- `onceki_is_id` işi son yayındaki karşılığına bağlar; ad değişse de fark listesi aynı işi karşılaştırır. Geri al, silinen işi bu bağla yeniden ekler.
