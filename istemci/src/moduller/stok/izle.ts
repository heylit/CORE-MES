import type { Adim, Beklenti, GosterimTanimi } from '../../ortak/gosterim/tipler.ts';

// Stok sayfasının gösterimleri: mal kabul, istenen malzemeyi verme ve sayım.
const kapali: Beklenti = { pencere: 0 };
const acik: Beklenti = { pencere: 1 };
const KALEM = '.tc-stok-mk-sade', SIPARISLER = '.tc-stok-mk-arama';
const kalemde = (icerir: string): Beklenti => ({ secici: KALEM, icerir });
const MIKTAR = 'Sayılan miktar', ARAMA = 'Sipariş ya da malzeme ara';
const SONUC = '.tc-stok-tp-sonuc', SAYIM = 'Sayım düzeltme ve onaylar', SAYILAN = 'Sayılan ORN çubuk Ø50';
const EKLE: Adim = { metin: 'Gelen malın satırında Ekle’ye dokunun.', bak: [{ secici: '.tc-stok-mk-arama table', pencere: true }], hedef: { dugme: 'Ekle', tam: true, pencere: true }, eylem: 'dokun', sonuc: [acik, kalemde('Kalan 30 adet')] };
const KAPAT: Adim = { metin: 'İşiniz bitti. Sağ üstteki çarpıya (Kapat) dokunun.', hedef: { dugme: 'Kapat', tam: true, pencere: true }, eylem: 'dokun', sonuc: [kapali] };

export const gosterimler: readonly GosterimTanimi[] = [
  {
    ad: 'mal-kabul',
    yol: '/stok',
    islemler: ['stok.giris'],
    baslik: 'Gelen malı kabul etme',
    bitis: 'Malı siparişinden buldunuz, saydınız ve kabul ettiniz.',
    gercekUyari: [],
    hazir: [{ secici: 'h1, h2', icerir: 'Depo işleri' }],
    bolumler: [
      {
        baslik: 'Siparişle gelen malı kabul et',
        adimlar: [
          { metin: 'Kamyon geldi. Mal kabul’e dokunun, form açılır.', hedef: { dugme: 'Mal kabul', tam: true }, eylem: 'dokun', sonuc: [acik] },
          { metin: 'İrsaliyenin numarasını yazın: ORN-IRS-7.', hedef: { alan: 'İrsaliye no', pencere: true }, eylem: 'yaz', deger: 'ORN-IRS-7', sonuc: [acik, { alan: 'İrsaliye no', deger: 'ORN-IRS-7' }] },
          { metin: 'Siparişi bulmak için numarasını yazın: ORN-SIP-101.', hedef: { alan: ARAMA, pencere: true }, eylem: 'yaz', deger: 'ORN-SIP-101', sonuc: [acik, { secici: SIPARISLER, icerir: 'ORN çubuk Ø50' }] },
          EKLE,
          { metin: 'Miktar siparişin kalanıyla dolar. Malı sayın ve saydığınızı yazın: 28.', hedef: { alan: MIKTAR, pencere: true }, eylem: 'yaz', deger: '28', sonuc: [acik, { alan: MIKTAR, deger: '28' }] },
          { metin: 'Program boş rafı önerir. Uygula’ya dokunursanız mal oraya yazılır.', bak: [{ alan: 'Konum', pencere: true }], hedef: { dugme: 'Uygula', tam: true, pencere: true }, eylem: 'dokun', sonuc: [acik, kalemde('Seçili')] },
          { metin: 'Hepsi doğruysa Kabul et’e dokunun.', hedef: { dugme: 'Kabul et', tam: true, pencere: true }, eylem: 'dokun', sonuc: [acik, { secici: '.tc-stok-mk-form', icerir: 'kaydedildi.' }] },
          { metin: 'Mal stoğa girdi. Etiketini buradan basarsınız.', hedef: { secici: '.tc-stok-mk-form .tc-stok-bilgi:has(a, button)', pencere: true } },
          KAPAT,
        ],
        son: [kapali],
      },
      {
        baslik: 'Siparişten fazla geldiyse',
        adimlar: [
          { metin: 'Yeni gelen mal için yine Mal kabul’e dokunun.', hedef: { dugme: 'Mal kabul', tam: true }, eylem: 'dokun', sonuc: [acik] },
          { metin: 'İrsaliye numarasını yazın: ORN-IRS-8.', hedef: { alan: 'İrsaliye no', pencere: true }, eylem: 'yaz', deger: 'ORN-IRS-8', sonuc: [acik, { alan: 'İrsaliye no', deger: 'ORN-IRS-8' }] },
          { metin: 'Bu kez malzemenin adıyla arayalım: levha.', hedef: { alan: ARAMA, pencere: true }, eylem: 'yaz', deger: 'levha', sonuc: [acik, { secici: SIPARISLER, icerir: 'ORN levha' }] },
          EKLE,
          { metin: 'Sipariş 30 adet, siz 32 saydınız. Saydığınızı yazın: 32.', hedef: { alan: MIKTAR, pencere: true }, eylem: 'yaz', deger: '32', sonuc: [acik, { alan: MIKTAR, deger: '32' }] },
          { metin: 'Kabul et’e dokunun.', hedef: { dugme: 'Kabul et', tam: true, pencere: true }, eylem: 'dokun', sonuc: [{ pencere: 2 }] },
          { metin: 'Sayı doğruysa Yine de kaydet’e, yanlışsa Düzelt’e dokunun. Burada düzeltiyoruz.', bak: [{ secici: 'dl', pencere: true }], hedef: { dugme: 'Düzelt', tam: true, pencere: true }, eylem: 'dokun', sonuc: [acik] },
          { metin: 'Yeniden saydınız, 30 çıktı. Yazın: 30.', hedef: { alan: MIKTAR, pencere: true }, eylem: 'yaz', deger: '30', sonuc: [acik, { alan: MIKTAR, deger: '30' }] },
          { metin: 'Kabul et’e yeniden dokunun, bu kez sormaz.', hedef: { dugme: 'Kabul et', tam: true, pencere: true }, eylem: 'dokun', sonuc: [acik, { secici: '.tc-stok-mk-form', icerir: 'kaydedildi.' }] },
          KAPAT,
        ],
        son: [kapali],
      },
    ],
  },
  {
    ad: 'malzeme-verme',
    yol: '/stok',
    islemler: ['stok.istek', 'stok.sayim'],
    baslik: 'İşe malzeme verme ve sayım',
    bitis: 'İstenen malzemeyi makineye gönderdiniz, rafı saydınız. Çıkan fark onay bekliyor.',
    gercekUyari: [],
    hazir: [{ secici: 'h1, h2', icerir: 'Depo işleri' }],
    bolumler: [
      {
        baslik: 'İstenen malzemeyi teslim et',
        adimlar: [
          { metin: 'Torna malzeme istedi. İsteğin satırında Teslim et’e dokunun.', hedef: { dugme: 'Teslim et', tam: true }, eylem: 'dokun', sonuc: [acik, { secici: '.tc-stok-tp', icerir: '0 / 1 lot onaylı' }] },
          { metin: 'Kartta raf yazar. Malı oradan alın, etiketini okutun ya da karta dokunun.', hedef: { secici: '.tc-stok-tp-al-ana', pencere: true }, eylem: 'dokun', sonuc: [acik, { secici: '.tc-stok-tp', icerir: '1 / 1 lot onaylı' }] },
          { metin: 'Teslim et’e dokunun.', hedef: { dugme: 'Teslim et', pencere: true }, eylem: 'dokun', sonuc: [acik, { secici: SONUC, icerir: 'yola çıktı' }] },
          { metin: 'Malzeme yola çıktı. Operatör Teslim al’a dokununca stok raftan makineye geçer.', hedef: { secici: SONUC, pencere: true } },
          { metin: 'Kapat’a dokunun.', hedef: { secici: '.tc-pencere-alt button', pencere: true }, eylem: 'dokun', sonuc: [kapali] },
        ],
        son: [kapali],
      },
      {
        baslik: 'Rafı say',
        adimlar: [
          { metin: 'Şimdi aynı rafı sayalım. Üç noktaya dokunun, öteki işler açılır.', hedef: { secici: '[aria-label="Depo işleri: diğer işlemler"]' }, eylem: 'dokun', sonuc: [{ secici: '[role="menu"]', icerir: SAYIM }] },
          { metin: 'Sayım düzeltme ve onaylar’a dokunun.', hedef: { dugme: SAYIM, tam: true }, eylem: 'dokun', sonuc: [acik, { secici: '.tc-pencere-baslik', icerir: 'Sayım ve düzeltme' }] },
          { metin: 'Listeden sayacağınız rafı seçin: ORN-DEP · ORN-A-01.', hedef: { alan: 'Göz', pencere: true }, eylem: 'sec', deger: 'ORN-DEP · ORN-A-01', sonuc: [acik, { alan: 'Göz', deger: 'ORN-DEP · ORN-A-01' }, { secici: '.tc-stok-sayim-bolum', icerir: 'ORN çubuk Ø50' }] },
          { metin: 'Rafta kaç tane varsa onu yazın: 35. Yola çıkan 4 taneyi saymayın.', bak: [{ secici: '.tc-stok-sayim-bolum .tc-stok-yigin', pencere: true }], hedef: { alan: SAYILAN, pencere: true }, eylem: 'yaz', deger: '35', sonuc: [acik, { alan: SAYILAN, deger: '35' }] },
          { metin: 'Sayımı kaydet’e dokunun.', hedef: { dugme: 'Sayımı kaydet', tam: true, pencere: true }, eylem: 'dokun', sonuc: [acik, { secici: '.tc-bildirim', icerir: 'onaya gitti' }] },
          { metin: 'Sayınız programdakini tutmadı, fark onaya gitti. Görmek için Onay bekleyen’e dokunun.', hedef: { dugme: 'Onay bekleyen', tam: true, pencere: true }, eylem: 'dokun', sonuc: [acik, { secici: '.tc-pencere', icerir: 'Onay bekliyor' }] },
          { metin: 'Programda 36 vardı, siz 35 saydınız. Yetkili kişi onaylayana kadar stok değişmez.', hedef: { secici: 'td[data-sutun="sayilan"]', pencere: true } },
          KAPAT,
        ],
        son: [kapali],
      },
    ],
  },
];
