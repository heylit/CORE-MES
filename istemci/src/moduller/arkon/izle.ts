import type { Beklenti, GosterimTanimi } from '../../ortak/gosterim/tipler.ts';

// Üretim Terminali'nde bir işin baştan sona gösterimi. Metinde geçen düğme adı ile dokunulan düğmenin adı aynıdır (tanim.test.ts).
const SAYAC = '.tc-ie-sayac', SAYI = '.tc-ie-sayi b', BANT = '.tc-ie-bant', HAL = '.tc-ie-hal b';
const kapali: Beklenti = { pencere: 0 };
const acik: Beklenti = { pencere: 1 };
const sayi = (n: number): Beklenti => ({ secici: SAYI, metin: String(n) });
const durum = (metin: string): Beklenti => ({ secici: HAL, metin });
const adim = (id: 'al' | 'et', icerir: string): Beklenti => ({ secici: `.tc-akis [data-adim="${id}"]`, icerir });
const PENCERE = [{ secici: '[role="dialog"]' }] as const;
const GONDERIM = [{ dugme: 'Teslim yeri', pencere: true }, { secici: 'input', pencere: true }, { dugme: 'Etiket bas', pencere: true }] as const;

export const gosterimler: readonly GosterimTanimi[] = [
  {
    ad: 'uretim-terminali',
    yol: '/uretim-terminali',
    islemler: ['terminal.uret'],
    baslik: 'Üretim Terminali’nde bir iş',
    bitis: 'İşi aldınız, saydınız, bitirdiniz ve gönderdiniz.',
    // Bilgi veren yüzen kart ("1 adet kaliteye ayrıldı") gösterimi durdurmaz.
    gercekUyari: [{ secici: '.tc-ay1-yuzen-kart:is([data-durum="ayar"], [data-durum="durakli"])' }, { secici: '.tc-ie-bant[data-durum="durdu"]', yazi: '.tc-ie-hal' }],
    hazir: [{ secici: HAL, icerir: '' }, { secici: '.tc-akis [data-adim="uretim"]', icerir: '' }],
    bolumler: [
      {
        baslik: 'Malzemeyi al, işi başlat',
        adimlar: [
          { metin: 'Burası Üretim Terminali. Üstte sıradaki işiniz ve durumu yazar.', hedef: { secici: BANT } },
          { metin: 'Alttaki şerit işin dört adımını gösterir. Renkli olan, şimdi yapacağınız adımdır.', hedef: { secici: '.tc-akis' } },
          { metin: 'Malzemeniz gelmiş. Teslim al’a dokunun.', hedef: { dugme: 'Teslim al' }, eylem: 'dokun', sonuc: [acik] },
          { metin: 'Gelen adedi kontrol edin. Doğruysa Teslim al’a dokunun.', bak: PENCERE, hedef: { dugme: 'Teslim al', tam: true, pencere: true }, eylem: 'dokun', sonuc: [kapali] },
          { metin: 'Şimdi büyük tuşa dokunun: İşi Başlat.', hedef: { dugme: 'İşi Başlat' }, eylem: 'dokun', sonuc: [kapali, durum('Çalışıyor')] },
          { metin: 'İş başladı. Bant yeşil oldu ve süre tutuluyor.', hedef: { secici: BANT } },
        ],
        son: [kapali, durum('Çalışıyor'), sayi(0), adim('al', 'Elde 30')],
      },
      {
        baslik: 'Parçaları say',
        adimlar: [
          { metin: 'Her sağlam parçadan sonra İyi +1’e bir kez dokunun.', hedef: { dugme: 'İyi +1' }, eylem: 'dokun', kez: 3, sonuc: [kapali, sayi(3)] },
          { metin: 'Yaptığınız ve kalan adet burada görünür.', hedef: { secici: SAYAC } },
          { metin: 'Parça hatalı çıkarsa Hatalı’ya dokunun.', hedef: { dugme: 'Hatalı' }, eylem: 'dokun', sonuc: [acik] },
          { metin: 'Nedenini seçip kaliteye ayırın. Şimdi Vazgeç.', bak: PENCERE, hedef: { dugme: 'Vazgeç', tam: true, pencere: true }, eylem: 'dokun', sonuc: [kapali, sayi(3)] },
          { metin: 'Çok parçayı tek seferde yazmak için Toplu giriş’e dokunun.', hedef: { dugme: 'Toplu giriş' }, eylem: 'dokun', sonuc: [acik] },
          { metin: 'Adedi yazın: 10. Sonra Kaydet’e dokunun.', bak: PENCERE, hedef: { dugme: '1', tam: true, pencere: true }, eylem: 'dokun', sonraki: ['0', 'Kaydet'], sonuc: [kapali, sayi(13)] },
        ],
        son: [kapali, durum('Çalışıyor'), sayi(13), adim('al', 'Elde 17')],
      },
      {
        baslik: 'Durdur ve devam et',
        adimlar: [
          { metin: 'Tezgâh durursa Durdur’a dokunun.', hedef: { dugme: 'Durdur' }, eylem: 'dokun', sonuc: [acik] },
          { metin: 'Neden durduğunu seçin: Makine Arızası. Pencere kendiliğinden kapanır.', bak: PENCERE, hedef: { dugme: 'Makine Arızası', pencere: true }, eylem: 'dokun', sonuc: [kapali, durum('Duruş')] },
          { metin: 'Bantta duruşun nedeni ve süresi yazar.', hedef: { secici: BANT } },
          { metin: 'Tezgâh çalışınca Devam et’e dokunun.', hedef: { dugme: 'Devam et' }, eylem: 'dokun', sonuc: [kapali, durum('Çalışıyor')] },
        ],
        son: [kapali, durum('Çalışıyor'), sayi(13), adim('al', 'Elde 17')],
      },
      {
        baslik: 'İşi bitir, parçayı gönder',
        adimlar: [
          { metin: 'Son parçaları da Toplu giriş ile yazalım.', hedef: { dugme: 'Toplu giriş' }, eylem: 'dokun', sonuc: [acik] },
          { metin: 'Kalan 17 adet. Yazın ve Kaydet’e dokunun.', bak: PENCERE, hedef: { dugme: '1', tam: true, pencere: true }, eylem: 'dokun', sonraki: ['7', 'Kaydet'], sonuc: [kapali, sayi(30)] },
          { metin: 'Büyük tuş değişti: Hedef doldu, işi bitir. Basılı tutun.', hedef: { dugme: 'Hedef doldu, işi bitir' }, eylem: 'tut', sonuc: [acik, { secici: '[role="dialog"]', icerir: 'İş emri tamamlandı' }] },
          { metin: 'İş tamamlandı. Parçaların gideceği istasyon burada yazar.', bak: GONDERIM, hedef: { dugme: 'Teslim yeri', pencere: true } },
          { metin: 'Yer ve adet doğruysa Etiket bas ve teslim et’e dokunun.', bak: GONDERIM, hedef: { dugme: 'Etiket bas ve teslim et', pencere: true }, eylem: 'dokun', sonuc: [{ pencere: 2 }] },
          { metin: 'Son kez sorar. Etiket bas ve teslim et deyince parçalar gider.', bak: PENCERE, hedef: { dugme: 'Etiket bas ve teslim et', pencere: true }, eylem: 'dokun', sonuc: [acik] },
          { metin: 'Bitti. Kapat’a dokunun ya da sıradaki işe geçin.', hedef: { dugme: 'Kapat', tam: true, pencere: true }, eylem: 'dokun', sonuc: [kapali] },
          { metin: 'Büyük tuş artık sıradaki işi açar.', hedef: { dugme: 'Sıradaki işi aç' } },
        ],
        son: [kapali, durum('Tamamlandı'), sayi(30)],
      },
    ],
  },
];
