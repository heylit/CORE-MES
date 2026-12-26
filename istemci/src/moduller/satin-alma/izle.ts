import type { Adim, Beklenti, GosterimTanimi, Hedef } from '../../ortak/gosterim/tipler.ts';

// Talep açmanın gösterimi: kartı olan malzeme ve kartı olmayan malzeme.
const kapali: Beklenti = { pencere: 0 };
const acik: Beklenti = { pencere: 1 };
const YENI: Hedef = { dugme: 'Yeni talep', tam: true };
const MALZEME: Extract<Hedef, { alan: string }> = { alan: 'Malzeme', pencere: true }, MIKTAR: Extract<Hedef, { alan: string }> = { alan: 'Miktar', pencere: true };
const BULUNAN = '.sa-talep-sonuc', KALEM = '.sa-talep-malzeme', LISTE = '.sa-taleplerim tbody';
const SON = `${LISTE} tr[data-satir]:first-child`;
// Telefonda satır kısa kayıttır: durum rozette, ad başlıktadır.
const DURUMU: Pick<Adim, 'hedef' | 'bak'> = { hedef: { secici: `${SON} [data-sutun="durum"], ${SON} .tc-kisa-rozet` }, bak: [{ secici: `${SON} [data-sutun="talep"], ${SON} .tc-kisa-baslik` }] };
const gonder = (metin: string, ad: string): Adim => ({ metin, hedef: { dugme: 'Talebi gönder', tam: true, pencere: true }, eylem: 'dokun', sonuc: [kapali, { secici: SON, icerir: ad }] });

export const gosterimler: readonly GosterimTanimi[] = [
  {
    ad: 'talep-acma',
    yol: '/satin-alma',
    islemler: ['satin-alma.talep-ac'],
    baslik: 'Malzeme isteme, talep açma',
    bitis: 'Kartı olan malzemeyi de olmayanı da istediniz, talebi listede buldunuz.',
    gercekUyari: [],
    hazir: [{ secici: 'h1, h2', icerir: 'Talepler' }],
    bolumler: [
      {
        baslik: 'Malzeme iste',
        adimlar: [
          { metin: 'Malzemeniz bitiyor. Yeni talep’e dokunun (artı simgeli düğme).', hedef: YENI, eylem: 'dokun', sonuc: [acik] },
          { metin: 'Malzemenin adını ya da kodunu yazın: kesici.', hedef: MALZEME, eylem: 'yaz', deger: 'kesici', sonuc: [acik, { secici: BULUNAN, icerir: 'ORN kesici uç' }] },
          { metin: 'Listeden doğru kartı seçin: ORN kesici uç.', hedef: { secici: '.sa-talep-secenek' }, eylem: 'dokun', sonuc: [acik, { secici: KALEM, icerir: 'ORN kesici uç' }] },
          { metin: 'Kaç tane gerektiğini yazın: 10.', hedef: MIKTAR, eylem: 'yaz', deger: '10', sonuc: [acik, { alan: 'Miktar', deger: '10' }] },
          { metin: 'Bir güne yetişmesi gerekiyorsa tarihini buradan seçin.', hedef: { alan: 'İhtiyaç tarihi', pencere: true } },
          { metin: 'Nerede kullanacağınızı yazın: Torna için.', hedef: { alan: 'Açıklama', pencere: true }, eylem: 'yaz', deger: 'Torna için', sonuc: [acik, { alan: 'Açıklama', deger: 'Torna için' }] },
          gonder('Hepsi doğruysa Talebi gönder’e dokunun.', 'ORN kesici uç'),
          { metin: 'Talebiniz listenin başında. Şimdi nerede olduğunu Durum yazar.', ...DURUMU },
        ],
        son: [kapali, { secici: LISTE, icerir: 'ORN kesici uç' }],
      },
      {
        baslik: 'Kartı olmayan malzemeyi iste',
        adimlar: [
          { metin: 'Yine Yeni talep’e dokunun.', hedef: YENI, eylem: 'dokun', sonuc: [acik] },
          { metin: 'Malzemenin adını yazın: ORN aparat.', hedef: MALZEME, eylem: 'yaz', deger: 'ORN aparat', sonuc: [acik, { secici: BULUNAN, icerir: 'Bu aramayla kart yok.' }] },
          { metin: 'Kartı yokmuş. Adıyla yazın’a dokunun, kartı sonra bağlanır.', hedef: { dugme: 'Adıyla yazın', tam: true }, eylem: 'dokun', sonuc: [acik, { secici: KALEM, icerir: 'Kartsız kalem' }] },
          { metin: 'Miktarı yazın: 2.', hedef: MIKTAR, eylem: 'yaz', deger: '2', sonuc: [acik, { alan: 'Miktar', deger: '2' }] },
          { metin: 'Kart olmayınca birimi de siz yazarsınız: adet.', hedef: { alan: 'Birim', pencere: true }, eylem: 'yaz', deger: 'adet', sonuc: [acik, { alan: 'Birim', deger: 'adet' }] },
          gonder('Talebi gönder’e dokunun.', 'ORN aparat'),
          { metin: 'Talep açıldı. Kartı bağlanmadan siparişi verilmez.', ...DURUMU },
        ],
        son: [kapali, { secici: LISTE, icerir: 'ORN aparat' }],
      },
    ],
  },
];
