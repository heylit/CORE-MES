# takimhane notları

Koddan okunamayanlar: neden, vazgeçilen yol, tuzak. En çok 30 satır; eskiyen satır silinir.

- Tek defter Stok'tadır (KURGU V1): bakiye, konum, teslim orada. Bu modül yalnız takıma özgü alanı (`takimhane_ozellik`) ve emrin
  takım listesini (`takimhane_emir_takimi`) tutar; çıkış ve iade `stok/disari.ts` işlevleriyle yapılır.
- Takım kartı = katalog kartı, stok kodu `TKM` ile başlayan sarf ya da demirbaş (VARSAYIM; kod deseni ve kategori onay bekler).
- Konum grupları: raf = raf gözü, tezgâh = istasyon, kişi = kişi konumu (zimmet), bekler ve bileme = `bileme_bekler` ve `bilemede`
  (eski kayıtta fason), ara = ara alan. Hurda toplama girmez.
- Konum toplamı null: o grupta hiç bakiye satırı yok (sıfır uydurulmaz). Sipariş noktası null kalem kritik sayılmaz, "tanımsız" ayrı sayılır.
- Bekleyen iade = kişilerin elindeki takım adedi (VARSAYIM).
- Emir takım listesi bu modülde tutulur (KURGU CNC kurulumda demişti; kurulum jsonb'una dokunulmadı). "ayrıldı" (rezerve) henüz
  üretilmez. Tezgâhtaki takım o istasyonun açık emirlerinde paylaşılır (VARSAYIM: takım makinede kalır); yoldaki yalnız kendi emrinindir.
- Teslimde bakiye alınana kadar kaynakta durur: istasyondan yola çıkan adet o istasyondan düşülür, yoksa takım iki yerde sayılır (4968).
- Aynı raf takımını bekleyen iki emir de "toplanacak" görünür; önceliği kişi verir, ikinci gönderim reddedilir.
- Kritik eşik toplamla değil raftan alınabilecek adetle karşılaştırılır (4872 madde 14). Stok'un sipariş noktası ayrı hesaptır; bileme
  bekleyen takım orada serbest sayılır, iki ekran ayrı konuşabilir.
- Aşınmış takım ortak ara alana ya da fasona değil iki ayrı konum türüne gider (4968): ara alandan herkes alabilir, fason değer ve
  üretim hesabına girer. Bu yerlere yalnız Takımhane komutu ve sayım yazar; yanlış sonuç seçimi ters yöne taşımayla düzelir.
- Hurdadan yalnız Takımhane'nin gönderip almadığı adet döner; Stok'un kendi hurdası bu yoldan çıkmaz (yetki genişlemesin).
- Başlangıç stoğu: yalnız ön izleme (saf kural); yazım ve katalog kartı açma sonraki iş. Aynı kod iki satırsa toplanmaz.
- "malzeme-cinsi-birlesti" bulgusu sözleşmede var, kural yok (BİLMİYORUM: örüntü verilmedi).
