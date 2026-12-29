import type { Adim, Beklenti, GosterimTanimi, Hedef } from '../../ortak/gosterim/tipler.ts';

// Rota oluşturma ve onaylama. Adımların sırası rota infografiğiyle aynıdır: önce kısa yol, ayrıntılar ayrı bölümde.
const URUN: Hedef = { secici: '.tc-rr1-kok .tc-ksecici-dugme' };
const SECILI_URUN = '.tc-rr1-kok .tc-ksecici-metin', BASLA = '.tc-rr1-sb';
const HAZIR: Beklenti = { secici: SECILI_URUN, icerir: '-' };
const kartI = (opNo: number): string => `[data-hk$="-o${String(opNo)}"]`;
const secildi = (opNo: number): Beklenti => ({ secici: `${kartI(opNo)}[aria-pressed="true"]`, icerir: `OP ${String(opNo)}` });
const urunAc: Adim = { metin: 'Üstteki ürün kutusuna dokunun.', hedef: URUN, eylem: 'dokun', sonuc: [{ secici: '.tc-rr1-urunsec', icerir: 'ORN kısa kamalı mil' }] };
const operasyon = (metin: string, deger: string, opNo: number, ad: string): Adim => ({
  metin, hedef: { alan: 'Operasyon ekle', tam: true }, eylem: 'yaz', deger, enter: true,
  // Kart önce hatta görünür, OP numarasını kaydedilince alır.
  sonuc: [{ secici: '[data-hk]', icerir: ad }, { secici: kartI(opNo), icerir: ad }],
});
const REV = 'select.tc-rr1-revsec';

// Kutuya yazılacak söz satır sonunda bölünmesin diye cümlelerde \u00a0 ile yazılır.
export const gosterimler: readonly GosterimTanimi[] = [
  {
    ad: 'rota-olusturma',
    yol: '/recete-rota',
    islemler: ['rota.revizyon-yaz', 'rota.taslak-ac', 'rota.onaya-gonder'],
    baslik: 'Rota oluşturma',
    bitis: 'Rotayı kurup onaya gönderdiniz; hazır rotadan başlamayı ve dalı gördünüz.',
    gercekUyari: [],
    hazir: [HAZIR],
    bolumler: [
      {
        baslik: 'Kısa yol: ürün ve operasyonlar',
        adimlar: [
          urunAc,
          { metin: 'Ürünün adını ya da kodunu yazın: 00011.', hedef: { alan: 'Gösterilen ürün ara' }, eylem: 'yaz', deger: '00011', sonuc: [{ secici: '.tc-rr1-urunsec-satir:first-child', icerir: 'ORN mil' }] },
          { metin: 'Listede ürüne dokunun. Rota ekranı açılır.', hedef: { secici: '.tc-rr1-urunsec-satir:first-child' }, eylem: 'dokun', sonuc: [{ secici: SECILI_URUN, icerir: 'ORN mil' }, { secici: BASLA, icerir: 'rotası yok' }] },
          operasyon('Operasyonu yazıp Enter’a basın: TRN\u00a030\u00a06. Hazırlık 30, bir parçanın işlemi 6 dakika.', 'TRN 30 6', 10, 'Torna'),
          operasyon('Sıradakini aynı kutuya yazıp Enter’a basın: FRZ\u00a020\u00a04.', 'FRZ 20 4', 20, 'Freze'),
          operasyon('Dışarıda yapılana fason ve gün yazın: ISI\u00a0fason\u00a05. Firma gerekmez.', 'ISI fason 5', 30, 'Isıl işlem'),
          operasyon('Son operasyonu yazın: BM\u00a010\u00a02.', 'BM 10 2', 40, 'Boyutsal muayene'),
        ],
        son: [{ secici: SECILI_URUN, icerir: 'ORN mil' }, { secici: kartI(40), icerir: 'Boyutsal muayene' }],
      },
      {
        baslik: 'Kısa yol: süreler, ham madde, onay',
        adimlar: [
          { metin: 'Operasyonlar bitti. Süreleri görmek için ilk karta dokunun.', hedef: { secici: kartI(10) }, eylem: 'dokun', sonuc: [secildi(10)] },
          { metin: 'Hazırlık süresi burada: iş başına bir kez, dakika.', hedef: { alan: 'Hazırlık / parti', tam: true } },
          { metin: 'İşlem süresi burada: bir parça için dakika. Yanlışsa düzeltin.', hedef: { alan: 'İşlem / adet', tam: true } },
          { metin: 'Şimdi ham madde. Giren düğmesine dokunun.', hedef: { secici: '.tc-rr1-hat-kalem[data-tur="giren"]' }, eylem: 'dokun', sonuc: [{ secici: 'body', icerir: 'OP 10 girenleri' }] },
          { metin: 'Malzemenin kodunu, adını ya da ölçüsünü yazın: çubuk.', hedef: { alan: 'Giren malzeme', tam: true }, eylem: 'yaz', deger: 'çubuk', sonuc: [{ secici: '.tc-rr1-qadd-liste', icerir: 'ORN çubuk' }] },
          { metin: 'Çıkan malzemeye dokunun.', hedef: { secici: '.tc-rr1-qadd-liste .tc-rr1-pick' }, eylem: 'dokun', sonuc: [{ alan: 'Giren malzeme', tam: true, deger: 'HM-ORN-00021 ORN çubuk Ø50×3000 mm' }] },
          { metin: 'Bir parçaya giden miktarı yazın: 3,3 kilogram.', hedef: { alan: 'Giren malzeme miktarı' }, eylem: 'yaz', deger: '3,3', sonuc: [{ alan: 'Giren malzeme miktarı', deger: '3,3' }] },
          { metin: 'Ekle’ye dokunun. Rota hazır.', hedef: { dugme: 'Ekle', tam: true }, eylem: 'dokun', sonuc: [{ secici: '.tc-rr1-hat-kalem[data-tur="giren"]', icerir: 'HM-ORN-00021' }] },
          { metin: 'Onaya gönder’e dokunun.', hedef: { dugme: 'Onaya gönder', tam: true }, eylem: 'dokun', sonuc: [{ alan: 'MM-ORN-00011 rotası: gösterilen revizyon', deger: 'Rev A · onay bekliyor' }] },
          { metin: 'Rota onay bekliyor. Başka bir yetkili onaylayınca üretim emri bu rotayla açılır.', hedef: { secici: REV } },
        ],
        son: [{ alan: 'MM-ORN-00011 rotası: gösterilen revizyon', deger: 'Rev A · onay bekliyor' }],
      },
      {
        baslik: 'Ayrıntı: hazır rotadan başla, eksikleri tamamla',
        adimlar: [
          urunAc,
          { metin: 'Rotası olmayan ürünü yazıp Enter’a basın: 00012.', hedef: { alan: 'Gösterilen ürün ara' }, eylem: 'yaz', deger: '00012', enter: true, sonuc: [{ secici: SECILI_URUN, icerir: 'ORN kısa kamalı mil' }, { secici: BASLA, icerir: 'rotası yok' }] },
          { metin: 'Benzer ürünü seçin: ORN kamalı mil.', hedef: { secici: '.tc-rr1-sb-satir:first-of-type' }, eylem: 'dokun', sonuc: [{ secici: '.tc-rr1-ua-adimlar', icerir: 'ORN kamalı mil' }] },
          { metin: 'İstemediğiniz adımın işaretini kaldırıp Başla’ya dokunun.', hedef: { dugme: 'Başla', tam: true }, eylem: 'dokun', sonuc: [{ secici: kartI(40), icerir: 'Boyutsal muayene' }] },
          { metin: 'Kırmızı yazı eksiktir. İstasyon seçilmedi yazan karta dokunun.', hedef: { secici: kartI(30) }, eylem: 'dokun', sonuc: [secildi(30)] },
          { metin: 'İstasyonu listeden seçin: ORN-K1.', hedef: { alan: 'İstasyon', tam: true }, eylem: 'sec', deger: 'ORN-K1', sonuc: [{ secici: kartI(30), icerir: 'ORN kontrol masası' }] },
          { metin: 'Şimdi fason karta dokunun.', hedef: { secici: kartI(20) }, eylem: 'dokun', sonuc: [secildi(20)] },
          { metin: 'Fason firması belliyse seçin, belli değilse boş bırakın. Rota yine onaylanır.', hedef: { alan: 'Fason firma' } },
          { metin: 'Eksikler kalanları sayar. Ham maddesi olmayan rota onaya gitmez.', hedef: { dugme: 'Eksikler' } },
        ],
        son: [{ secici: SECILI_URUN, icerir: 'ORN kısa kamalı mil' }, { secici: kartI(30), icerir: 'ORN kontrol masası' }],
      },
      {
        baslik: 'Ayrıntı: aynı anda yürüyen iş için dal',
        adimlar: [
          { metin: 'Dalın ayrılacağı karta dokunun.', hedef: { secici: kartI(10) }, eylem: 'dokun', sonuc: [secildi(10)] },
          { metin: 'Operasyon kutusunun yanındaki Nereye eklensin düğmesine dokunun.', hedef: { dugme: 'Nereye eklensin' }, eylem: 'dokun', sonuc: [{ secici: 'body', icerir: 'OP 10 ardından yeni dal ayır' }] },
          { metin: 'OP 10 ardından yeni dal ayır’ı seçin.', hedef: { dugme: 'OP 10 ardından yeni dal ayır' }, eylem: 'dokun', sonuc: [{ secici: '.tc-rr1-opk-yer', icerir: 'Dal A' }] },
          { metin: 'Dalın operasyonunu yazıp Enter’a basın: LMK\u00a05\u00a01.', hedef: { alan: 'Operasyon ekle', tam: true }, eylem: 'yaz', deger: 'LMK 5 1', enter: true, sonuc: [{ secici: '[data-hk]', icerir: 'Lazer markalama' }] },
          { metin: 'Dal birleşene kadar kaydedilmez. Birleşeceği karta dokunun.', hedef: { secici: kartI(40) }, eylem: 'dokun', sonuc: [secildi(40)] },
          { metin: 'Akış ve dal sekmesini açın.', hedef: { dugme: 'Akış ve dal' }, eylem: 'dokun', sonuc: [{ secici: 'body', icerir: 'Bu adımda birleşen dallar' }] },
          { metin: 'Birleşen dalı işaretleyin: Dal A.', hedef: { secici: '.tc-rr1-dalsec label' }, eylem: 'dokun', sonuc: [{ secici: '[data-hk]', icerir: 'OP 50' }] },
          { metin: 'Dal A birleşti ve kendiliğinden kaydedildi. Sıralı işte dala gerek yoktur.', hedef: { secici: kartI(50) } },
        ],
        son: [{ secici: '[data-hk]', icerir: 'OP 50' }],
      },
    ],
  },
  {
    ad: 'rota-onaylama',
    yol: '/recete-rota',
    islemler: ['rota.onayla'],
    baslik: 'Rota onaylama',
    bitis: 'Bekleyen rotayı kontrol edip yürürlüğe aldınız.',
    gercekUyari: [],
    hazir: [HAZIR],
    bolumler: [
      {
        baslik: 'Kontrol et, onayla',
        adimlar: [
          urunAc,
          { metin: 'Onay bekleyen ürünü yazıp Enter’a basın: 00011.', hedef: { alan: 'Gösterilen ürün ara' }, eylem: 'yaz', deger: '00011', enter: true, sonuc: [{ alan: 'MM-ORN-00011 rotası: gösterilen revizyon', deger: 'Rev A · onay bekliyor' }] },
          { metin: 'Operasyonlara, sürelere ve ham maddeye bakın.', hedef: { secici: '.tc-rr1-hat' } },
          { metin: 'Yanlışsa üç noktadan Düzeltmeye geri gönder’i seçip nedenini yazın.', hedef: { dugme: 'Rota işlemleri' } },
          { metin: 'Doğruysa Onayla’ya dokunun.', hedef: { dugme: 'Onayla', tam: true }, eylem: 'dokun', sonuc: [{ pencere: 1 }] },
          { metin: 'Onayla ve yürürlüğe al’a dokunun.', hedef: { dugme: 'Onayla ve yürürlüğe al', tam: true, pencere: true }, eylem: 'dokun', sonuc: [{ pencere: 0 }, { alan: 'MM-ORN-00011 rotası: gösterilen revizyon', deger: 'Rev A · yürürlükte' }] },
          { metin: 'Rota yürürlükte. Üretim emri artık bu rotayla açılır.', hedef: { secici: REV } },
        ],
        son: [{ alan: 'MM-ORN-00011 rotası: gösterilen revizyon', deger: 'Rev A · yürürlükte' }],
      },
    ],
  },
];
