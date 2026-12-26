import type { Adim, Beklenti, GosterimTanimi } from '../../ortak/gosterim/tipler.ts';

// Mal kabulün gösterimi: siparişle gelen mal ve siparişten fazla gelen mal.
const kapali: Beklenti = { pencere: 0 };
const acik: Beklenti = { pencere: 1 };
const KALEM = '.tc-stok-mk-sade', SIPARISLER = '.tc-stok-mk-arama';
const kalemde = (icerir: string): Beklenti => ({ secici: KALEM, icerir });
const MIKTAR = 'Sayılan miktar', ARAMA = 'Sipariş ya da malzeme ara';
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
];
