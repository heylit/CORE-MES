# markalama notları

Koddan okunamayanlar: neden, vazgeçilen yol, tuzak. En çok 30 satır.

- Arkon'daki markalama paneli seriyi istemcide, paket kaydında üretiyordu; tekillik yoktu. Bu modül seriyi sunucuda sayaçtan verir
  (`INSERT ... ON CONFLICT DO UPDATE ... RETURNING`), `markalama_birimi.seri_no` tekil kısıtla korunur. Panelin bu modüle geçmesi ayrı dal.
- Önizleme sayacı tüketmez; ekrandaki "sıradaki seri" öngörüdür. Aynı anda iki istasyon markalarsa numarayı sunucu belirler.
- Markala tekrar korumalıdır: ağ koparsa aynı istek kimliği ilk cevabı döner, ikinci numara yanmaz.
- Hatalı markalama numarayı yakar ve birimi hurdaya düşürür (olay `hatali_markalama`); numara yeniden verilmez.
  Hurda emrin sayımına buradan yazılır (4959); terminal ayrıca sayım gönderirse aynı parça iki kez hurda olur.
- Emrin hurdasını düşüren yazma, seri kaydı ile emir ayrışmasın diye `hataliMarkaHurdalari` tabanına bakar (bağ `kablolama/uretim-emirleri.ts`). 4959 öncesi hatalı
  birimlerin sayımı yoktur, tabana girmez.
- Sonradan hurdaya ayırma (4961, `seri-hurdasi.ts`) yeni düşme hesabı yapmaz: Üretim girişinin yazmasını çağırır (bağ `kablolama/markalama.ts`), stok ve sonraki
  operasyonun kuralları oradan gelir. Bir parçanın sağlam sayılıp sayılmadığı kayıtta yoktur (Markalama sayfası sayım yazmaz), bu yüzden kişiye sorulur.
- 3B yer modelin sahne çerçevesindedir (model okuyucusunun Y yukarı, mm çerçevesi). Yer revizyona bağlıdır: revizyon değişince yer yeniden işaretlenir;
  ekran tanımdaki revizyon yoksa uyarır. Vazgeçilen: yeri yüzey kimliğiyle (B-rep face) tutmak; okuyucu yüz kimliği vermiyor.
- {PARCA} malzemenin stok kodudur (`malzemeler/disari.ts` `malzemeOzeti().kod`).
