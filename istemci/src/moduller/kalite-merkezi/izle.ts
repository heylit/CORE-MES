import type { Beklenti, GosterimTanimi } from '../../ortak/gosterim/tipler.ts';

// Hatalı parçanın kararı: bir kısmı hurda, kalanı rework.
const kapali: Beklenti = { pencere: 0 };
const acik: Beklenti = { pencere: 1 };
const PANEL = '[role="dialog"]', ALT = '.tc-km1-panel-alt-metin';
const etkisi = (icerir: string): Beklenti => ({ secici: ALT, icerir });
const secili = (icerir: string): Beklenti => ({ secici: '.tc-gsecim-dugme-secili', icerir });
// Hatalı parçanın satırı; işe satırına dokunarak girilir. Satır 768'de ekrandan geniştir, konusu her genişlikte görünür.
const LISTE = '.tc-km1-bugun', IS = `${LISTE} tr[data-satir^="hatali:"]`, KONU = `${IS} [data-sutun="konu"], ${IS} .tc-kisa-baslik`, BOS_LISTE = `${LISTE} .tc-durum-bos`, ADET = 'Karar verilecek adet';

export const gosterimler: readonly GosterimTanimi[] = [
  {
    ad: 'kalite-karari',
    yol: '/kalite-merkezi',
    islemler: ['kalite-merkezi.onayla'],
    baslik: 'Hatalı parçaya karar verme',
    bitis: 'Beş hatalı parçanın ikisi hurdaya, üçünün reworkü planlamaya önerildi.',
    gercekUyari: [],
    hazir: [{ secici: IS, icerir: 'Ölçü dışı' }],
    bolumler: [
      {
        baslik: 'Bir kısmını hurdaya ayır',
        adimlar: [
          { metin: 'Operatör 5 parçayı hatalı ayırdı, iş buraya düştü. Listede ürüne dokunun.', hedef: { secici: KONU }, eylem: 'dokun', sonuc: [acik, { secici: PANEL, icerir: '5 adet, Ölçü dışı' }] },
          { metin: 'Hangi parça, neden hatalı ve kim ayırdı burada yazar.', hedef: { secici: '.tc-km1-panel dl', pencere: true } },
          { metin: 'İkisi kurtulmaz. Önce onlara karar verelim, adedi yazın: 2.', hedef: { alan: ADET, pencere: true }, eylem: 'yaz', deger: '2', sonuc: [acik, { alan: ADET, deger: '2' }, { secici: PANEL, icerir: '3 adet karar bekler' }] },
          { metin: 'Karar için Hurda’ya dokunun.', hedef: { dugme: 'Hurda', pencere: true }, eylem: 'dokun', sonuc: [acik, secili('Hurda')] },
          { metin: 'Ağırlığı siz seçersiniz, burada Minör. Majör ve Kritik kararı kurul da imzalar.', hedef: { dugme: 'Minör', pencere: true }, eylem: 'dokun', sonuc: [acik, secili('Minör'), etkisi('2 adet emirden eksilir')] },
          { metin: 'Karar geri alınamaz. Sonucu burada yazar, önce okuyun.', hedef: { secici: ALT, pencere: true } },
          { metin: 'Doğruysa Hurda: 2 adet düğmesine dokunun.', bak: [{ secici: ALT, pencere: true }], hedef: { dugme: 'Hurda: 2 adet', tam: true, pencere: true }, eylem: 'dokun', sonuc: [acik, { secici: PANEL, icerir: '3 adet karar bekliyor' }] },
          { metin: 'Uygunsuzluk kaydı kendiliğinden açıldı. Kalan 3 parça sizi bekler.', hedef: { secici: '.tc-km1-son', pencere: true } },
          { metin: 'Kalanı sonra da yapabilirsiniz. Sağ üstteki çarpıya (Kapat) dokunun.', hedef: { dugme: 'Kapat', tam: true, pencere: true }, eylem: 'dokun', sonuc: [kapali] },
        ],
        son: [kapali],
      },
      {
        baslik: 'Kalanın reworkünü planlamaya öner',
        adimlar: [
          { metin: 'Kalan 3 parça listede durur. Listede ürüne dokunun.', hedef: { secici: KONU }, eylem: 'dokun', sonuc: [acik, { secici: PANEL, icerir: '3 adet, Ölçü dışı' }] },
          { metin: 'Parça düzelebilir: Rework’e dokunun.', hedef: { dugme: 'Rework', pencere: true }, eylem: 'dokun', sonuc: [acik, secili('Rework')] },
          { metin: 'Ağırlığı seçin. Bu örnekte Minör.', hedef: { dugme: 'Minör', pencere: true }, eylem: 'dokun', sonuc: [acik, secili('Minör'), etkisi('3 adet planlamanın onayını bekler')] },
          { metin: 'Ne yapılacağını kısaca yazın: Çapı düşür.', hedef: { alan: 'Planlamaya not', pencere: true }, eylem: 'yaz', deger: 'Çapı düşür', sonuc: [acik, { alan: 'Planlamaya not', deger: 'Çapı düşür' }] },
          { metin: 'Planlamaya öner: 3 adet düğmesine dokunun.', bak: [{ secici: ALT, pencere: true }], hedef: { dugme: 'Planlamaya öner: 3 adet', tam: true, pencere: true }, eylem: 'dokun', sonuc: [kapali, { secici: '.tc-bildirim-mesaj', icerir: '3 adet için rework önerildi, planlama onayını bekliyor' }] },
          { metin: 'İş listeden düştü. Bekleyen başka iş varsa sıradaki kendiliğinden açılır.', hedef: { secici: BOS_LISTE } },
        ],
        son: [kapali],
      },
    ],
  },
];
