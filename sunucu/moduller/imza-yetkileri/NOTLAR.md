# Notlar: imza-yetkileri

- Rol ve vekil kodları belgedeki görevlerdir; uygulama rollerine bağlanmaz (karşılığı olmayan görevler var).
- Belgenin tutarları, karar ve belge no'su depoya girmez; testler ORN- verisi kullanır.
- Ekran Onaylar ve Vekaletler'in maddesidir; `/onaylar` kökü `bildirim` modülündedir ve onay sayfası olmayan rolü buraya yönlendirir.
- Test sırası önemlidir: yayımlanan revizyon silinemediği için `imza-yetkileri.test.ts` sonraki testlere yayında satır bırakır.
