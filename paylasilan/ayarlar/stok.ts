import type { AyarTanimi } from '../ayar-tanimi.ts';

const ACIKLAMA = 'Yeni kaydın numarası; var olan numaralar değişmez. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır.';

export const STOK_AYARLARI = {
  'stok.mal-kabul-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'MK-{SAYAC:6}', alanlar: [], baslik: 'Mal kabul numarası', aciklama: ACIKLAMA,
  },
  'stok.fis-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'TF-{SAYAC:6}', alanlar: [], baslik: 'Transfer fişi numarası', aciklama: ACIKLAMA,
  },
  'stok.toplama-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'TL-{SAYAC:6}', alanlar: [], baslik: 'Toplama numarası', aciklama: ACIKLAMA,
  },
  'stok.malzeme-istegi-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'MI-{SAYAC:6}', alanlar: [], baslik: 'Malzeme isteği numarası', aciklama: ACIKLAMA,
  },
  'stok.teslim-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'TS-{SAYAC:6}', alanlar: [], baslik: 'Teslim numarası', aciklama: ACIKLAMA,
  },
  'stok.uretim-etiketi-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'ET-{SAYAC:6}', alanlar: [], baslik: 'Üretim etiketi numarası', aciklama: `${ACIKLAMA} Teslimsiz basılan üretim etiketine verilir (4570).`,
  },
  // 4638: mal kabulde emre ayrılan malzemenin Rezerve fişi; bir mal kabulün bütün ayırmaları tek numaradır. Stok miktarı değişmez, Logo'ya gitmez.
  'stok.rezerve-fisi-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'RZ-{SAYAC:6}', alanlar: [], baslik: 'Rezerve fişi numarası', aciklama: `${ACIKLAMA} Mal kabulde emre ayrılan malzemeye verilir.`,
  },
  'stok.lot-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'LT-{SAYAC:6}', alanlar: [], baslik: 'Lot numarası', aciklama: `${ACIKLAMA} Mal kabulde ve üretim girişinde her yeni partiye verilir.`,
  },
  // 4620: üretim lotunun kök numarası; sayaç yıla göre (V3). Bölme, birleşme ve H/W eki kökten alınır (-A, -H).
  'stok.uretim-lotu-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'UL-{YY}{SAYAC:5}', alanlar: [], baslik: 'Üretim lotu numarası',
    aciklama: `${ACIKLAMA} Hazırlıkta ya da verişte doğan üretim lotunun kök numarasıdır; bölünen ve birleşen lot köke harf, kalite ayrımı K/H/W eki alır.`,
  },
  // 4620 madde 5 a: yeni (lotlu) akış ayarla açılır, varsayılan kapalı. Akış emir başına ilk verişte döner; yarım emirler eski akışla biter.
  'stok.uretim-lotu-akisi': {
    modul: 'stok', tur: 'boolean', varsayilan: false, baslik: 'Üretim lotu akışı',
    aciklama: 'Açık: emre malzeme verilince üretim lotu doğar, malzeme kartı basılır; iş son adıma kadar o lotla ilerler. Kapalı: bugünkü akış. Yalnız henüz malzeme verilmemiş emirleri etkiler. Denemek için açın, tek emre malzeme verin, kapatın: o emir sona kadar lotla sürer.',
  },
  // 4348 A1: emre verilen lotun malzemesi emrin reçetesinde (onaylı ikame dahil) yoksa. Varsayılan Uyarır (engel varsayılanı 08.12).
  'stok.recete-disi-lot': {
    modul: 'stok', tur: 'secim', varsayilan: 'gec', secenekler: [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'gec', etiket: 'Uyarır' }],
    baslik: 'Malzeme kartı: reçetede olmayan malzemenin lotu',
    aciklama: 'Uyarır: kart açılırken uyarı çıkar, Okut\'ta "Yine de aç" ister; teslimde kart açılır, uyarı söylenir; her geçiş denetim kaydına yazılır. Durdurur: kart açılmaz, teslim reddedilir. Sayımda açılan kart hiç durmaz, yalnız iz yazılır. Reçetesiz emirde denetim yoktur.',
  },
  // 4596 M10: açılış sayımında etiket ne zaman basılır. Varsayılan her paletin kaydında; "göz bitince" gözün paletleri tek seferde.
  'stok.acilis-sayimi-baski': {
    modul: 'stok', tur: 'secim', varsayilan: 'hemen', secenekler: [{ deger: 'hemen', etiket: 'Her palette hemen bas' }, { deger: 'goz', etiket: 'Göz bitince toplu bas' }],
    baslik: 'Açılış sayımı: etiket basımı',
    aciklama: 'Her palette hemen bas: palet kaydedilince etiketi basılır. Göz bitince toplu bas: kayıt yalnız kaydeder; sayan "Gözü bitir" ile o gözün basılmamış etiketlerini tek seferde basar. Basılmamış etiket sayısı Bitir penceresinde görünür.',
  },
  // 4745 (kullanıcı 23.12): 1279 a ve 3417 a'nın "ikinci yetkili" kuralı ayara bağlıdır; onay adımı ve yetkisi değişmez.
  'stok.sayim-dort-goz': {
    modul: 'stok', tur: 'boolean', varsayilan: false, baslik: 'Sayım ve sıfırlama onayında dört göz kuralı',
    aciklama: 'Açıkken sayımı yapan ya da sıfırlamayı gönderen kişi kendi farkını onaylayamaz ve reddedemez; sayım onay yetkisi olan kişinin kendi sayımındaki her fark, eşik içinde olsa da ikinci yetkiliyi bekler. Kapalıyken (varsayılan) sayım onay yetkisi olan kişi kendi gönderdiğini de karara bağlar; kayıtta dört gözsüz olarak işaretlenir.',
  },
  // 5698: kullanıcı kararı 30.12, varsayılan kapalı.
  'stok.sayim-hatirlatma-gun': {
    modul: 'stok', tur: 'sayi', varsayilan: null, enAz: 1, enCok: 365, ondalik: 0, baslik: 'Sayım hatırlatması (gün)',
    aciklama: 'İçinde stok olan yer hiç sayılmadıysa ya da son sayımının üzerinden bu kadar gün geçtiyse Depo işleri\'nde "Sayım zamanı geldi" işi çıkar. Boş bırakılırsa hatırlatma kapalıdır; sayım yine yapılabilir.',
  },
  // 5202: kullanıcı kararı 26.12, bekleyen stok düzeltmeleri kurulduktan sonra açılır.
  'stok.gece-is-karsilastirmasi': {
    modul: 'stok', tur: 'boolean', varsayilan: false, baslik: 'Gece iş ve stok karşılaştırması',
    aciklama: 'Açıkken her gece 02:00\'den sonra her işin sayımlarından olması gereken stok yeniden hesaplanır; yazılan stokla farkı Malzemeler, Defter farkları görünümünde listelenir. Karar bekleyen ya da reddedilen parçayı hangi kararın tuttuğu da aynı gece stokla karşılaştırılır. Hiçbir kaydı değiştirmez. Kapalıyken (varsayılan) hesap yapılmaz, liste görünmez.',
  },
  // 5247: kullanıcı kararı 26.12, iki hafta yazılıp bugünkü hesapla karşılaştırılır; hiçbir ekran okumaz.
  'stok.parca-sahibi': {
    modul: 'stok', tur: 'secim', varsayilan: 'yaz', baslik: 'Stoktaki parçanın hangi işin olduğu kaydı',
    secenekler: [{ deger: 'yaz', etiket: 'Yazılsın ve her gece karşılaştırılsın' }, { deger: 'kapali', etiket: 'Kapalı' }],
    aciklama: 'Açıkken, yarı mamul stokta her hareketle parçanın hangi işin olduğu da yazılır. Her gece 02:00\'den sonra ekranın hesabıyla karşılaştırılır; sonuç Malzemeler, Defter farkları görünümündedir. Hiçbir ekranı ve stok miktarını değiştirmez. Kapatılınca kayıt o anda durur; yeniden açılınca ilk gece baştan yazılır.',
  },
  'stok.yolda-suresi-dk': {
    modul: 'stok', tur: 'sayi', varsayilan: null, enAz: 1, enCok: 10080, ondalik: 0, baslik: 'Yolda süresi (dakika)',
    aciklama: 'Gönderilip bu süre içinde alınmayan teslim "süre doldu" notuyla iptal olur, stok kaynakta kalır, istek yeniden açılır. Boşsa teslim kendiliğinden düşmez.',
  },
} as const satisfies Record<string, AyarTanimi>;
