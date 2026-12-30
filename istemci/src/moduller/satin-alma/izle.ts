import type { Adim, Beklenti, GosterimTanimi, Hedef } from '../../ortak/gosterim/tipler.ts';

const kapali: Beklenti = { pencere: 0 };
const acik: Beklenti = { pencere: 1 };
// Talep açma: kartı olan malzeme ve kartı olmayan malzeme.
const YENI: Hedef = { dugme: 'Yeni talep', tam: true };
const MALZEME: Extract<Hedef, { alan: string }> = { alan: 'Malzeme', tam: true, pencere: true }, MIKTAR: Extract<Hedef, { alan: string }> = { alan: 'Miktar', pencere: true };
const BULUNAN = '.sa-talep-sonuc', KALEM = '.sa-talep-malzeme', LISTE = '.sa-taleplerim tbody';
const SON = `${LISTE} tr[data-satir]:first-child`;
// Telefonda satır kısa kayıttır: durum rozette, ad başlıktadır.
const DURUMU: Pick<Adim, 'hedef' | 'bak'> = { hedef: { secici: `${SON} [data-sutun="durum"], ${SON} .tc-kisa-rozet` }, bak: [{ secici: `${SON} [data-sutun="talep"], ${SON} .tc-kisa-baslik` }] };
const gonder = (metin: string, ad: string): Adim => ({ metin, hedef: { dugme: 'Talebi gönder', tam: true, pencere: true }, eylem: 'dokun', sonuc: [kapali, { secici: SON, icerir: ad }] });

// Talepten sipariş verme. Karşılaştırmanın kutusu ve dairesi kalem ile firmanın adını taşır.
const TOPLAMA = '.sa-teklif-toplama', SECILECEK = '.tc-ksecici-acilir [role="option"]', FIRMA_KUTUSU: Hedef = { secici: '.sa-yrfq-ara-satir button', pencere: true };
const kutu = (ad: string, is: string): Hedef => ({ secici: `[aria-label="ORN kesici uç: ${ad} ${is}"]` });
const TALEPLER: Hedef = { secici: '.tc-ikinci a[href="/satin-alma/talepler"]' };
const TALEP_LISTESI: Beklenti = { secici: 'h1, h2', icerir: 'Talepler' };
const teklifAl = (metin: string, icerir: string): Adim => ({ metin, hedef: { dugme: 'Teklif al', tam: true }, eylem: 'dokun', sonuc: [kapali, { secici: TOPLAMA, icerir }] });
const talepleredon = (metin: string): Adim => ({ metin, hedef: TALEPLER, eylem: 'dokun', sonuc: [TALEP_LISTESI, { secici: LISTE, icerir: 'ORN kesici uç' }] });
const firmaEkle = (ad: string, kutu: string, yaz: string, sec: string): readonly [Adim, Adim, Adim] => [
  { metin: kutu, hedef: FIRMA_KUTUSU, eylem: 'dokun', sonuc: [acik, { secici: SECILECEK, icerir: ad }] },
  { metin: yaz, hedef: { alan: 'Tedarikçi ara ara' }, eylem: 'yaz', deger: ad, sonuc: [acik, { secici: SECILECEK, icerir: ad }] },
  { metin: sec, hedef: { secici: SECILECEK }, eylem: 'dokun', sonuc: [acik, { secici: '.sa-yrfq-matris', icerir: ad }] },
];
const fiyatGir = (ad: string, fiyat: string, gun: string, metinler: readonly [string, string, string, string], girilen: string): readonly [Adim, Adim, Adim, Adim] => [
  { metin: metinler[0], hedef: kutu(ad, 'teklif gir'), eylem: 'dokun', sonuc: [acik, { secici: '[role="dialog"]', icerir: ad }] },
  { metin: metinler[1], hedef: { alan: 'Birim fiyat', pencere: true }, eylem: 'yaz', deger: fiyat, sonuc: [acik, { alan: 'Birim fiyat', deger: fiyat }] },
  { metin: metinler[2], hedef: { alan: 'Termin (gün)', pencere: true }, eylem: 'yaz', deger: gun, sonuc: [acik, { alan: 'Termin (gün)', deger: gun }] },
  { metin: metinler[3], hedef: { dugme: 'Kaydet', tam: true, pencere: true }, eylem: 'dokun', sonuc: [kapali, { secici: TOPLAMA, icerir: girilen }] },
];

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
          { metin: 'Talebiniz listenin başında. Şimdi nerede olduğu burada yazar.', ...DURUMU },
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
  {
    ad: 'siparis-verme',
    yol: '/satin-alma',
    islemler: ['satin-alma.yaz', 'satin-alma.fiyat-oku', 'satin-alma.talep-ac'],
    baslik: 'Talepten sipariş verme',
    bitis: 'Firmalardan fiyat istediniz, fiyatları karşılaştırıp onaya gönderdiniz, onaylanan teklifi siparişe çevirdiniz.',
    gercekUyari: [],
    hazir: [TALEP_LISTESI, { secici: LISTE, icerir: 'ORN kesici uç' }],
    bolumler: [
      {
        baslik: 'Firmalardan fiyat iste',
        adimlar: [
          teklifAl('Depo kesici uç istemiş. Talebin satırında Teklif al’a dokunun.', 'Henüz tedarikçi eklenmedi'),
          { metin: 'Fiyatı kimlerden isteyeceksiniz? Tedarikçi ekle’ye dokunun.', hedef: { dugme: 'Tedarikçi ekle', tam: true }, eylem: 'dokun', sonuc: [acik] },
          ...firmaEkle('ORN Takım', 'Firma seçmek için kutuya dokunun.', 'Firmanın adını yazın: ORN Takım.', 'Listeden ORN Takım’ı seçin.'),
          ...firmaEkle('ORN Kesici', 'İkinci firmayı da ekleyin, fiyatları karşılaştırırsınız.', 'Adını yazın: ORN Kesici.', 'ORN Kesici’yi seçin.'),
          { metin: 'Tedarikçileri ekle’ye dokunun.', hedef: { dugme: 'Tedarikçileri ekle', tam: true, pencere: true }, eylem: 'dokun', sonuc: [kapali, { secici: TOPLAMA, icerir: 'sorulmadı' }] },
          { metin: 'Fiyat isteme e-postası firmanın bu menüsündedir.', hedef: { secici: '[aria-label="ORN Takım işlemleri"]' } },
          talepleredon('Firmalar cevap verince fiyatları girersiniz. Talepler’e dönün.'),
        ],
        son: [kapali, TALEP_LISTESI, { secici: LISTE, icerir: 'ORN kesici uç' }],
      },
      {
        baslik: 'Fiyatları gir, onaya gönder',
        adimlar: [
          teklifAl('Fiyatlar geldi. Aynı talepte yine Teklif al’a dokunun.', 'ORN Takım'),
          ...fiyatGir('ORN Takım', '120', '7', ['ORN Takım’ın kutusunda Teklif gir’e dokunun.', 'Verdiği birim fiyatı yazın: 120.', 'Kaç günde getireceğini yazın: 7.', 'Kaydet’e dokunun.'], '120,00'),
          ...fiyatGir('ORN Kesici', '100', '10', ['Şimdi ORN Kesici’nin kutusuna dokunun.', 'Birim fiyatı yazın: 100.', 'Teslim süresini yazın: 10.', 'Yine Kaydet’e dokunun.'], '100,00'),
          { metin: 'CORE ucuz olanı önerir ama seçmez. ORN Kesici’nin dairesine dokunun.', hedef: kutu('ORN Kesici', 'seç'), eylem: 'dokun', sonuc: [kapali, { secici: '.tk-cubuk', icerir: '1/1 kalem' }] },
          { metin: 'Ötekini almak isterseniz onun dairesine dokunursunuz.', hedef: kutu('ORN Takım', 'seç') },
          { metin: 'Karar tamamsa Onaya gönder’e dokunun.', hedef: { dugme: 'Onaya gönder', tam: true }, eylem: 'dokun', sonuc: [acik, { secici: '[role="dialog"]', icerir: 'ORN Kesici' }] },
          { metin: 'Firmayı ve tutarı denetleyin, yine Onaya gönder’e dokunun.', hedef: { dugme: 'Onaya gönder', tam: true, pencere: true }, eylem: 'dokun', sonuc: [kapali, { secici: TOPLAMA, icerir: 'Teklif onayında' }] },
          talepleredon('Onaylayan kişiye gitti. Talepler’e dönün.'),
        ],
        son: [kapali, TALEP_LISTESI, { secici: LISTE, icerir: 'ORN kesici uç' }],
      },
      {
        baslik: 'Onaylanan teklifi siparişe çevir',
        adimlar: [
          { metin: 'Eldivenin teklifi onaylanmış. Satırında Siparişe çevir’e dokunun.', hedef: { dugme: 'Siparişe çevir', tam: true }, eylem: 'dokun', sonuc: [acik, { secici: '[role="dialog"]', icerir: 'ORN-ST-002' }] },
          { metin: 'Vade, iskonto ve nakliye onaylanan tekliften gelir.', hedef: { alan: 'Vade (gün)', pencere: true } },
          { metin: 'Teslim tarihini kontrol edin, gerekirse değiştirin.', hedef: { secici: '[aria-label="ORN iş eldiveni teslim tarihi"]', pencere: true } },
          { metin: 'Doğruysa Siparişi ver’e dokunun.', hedef: { dugme: 'Siparişi ver', tam: true, pencere: true }, eylem: 'dokun', sonuc: [acik, { secici: '[role="dialog"]', icerir: 'Sipariş verildi' }] },
          { metin: 'Firmaya göndereceğiniz belge burada: Sipariş emri formu.', hedef: { dugme: 'Sipariş emri formu', tam: true, pencere: true } },
          { metin: 'Pencereyi kapatın.', hedef: { secici: '.sa-sv-sonuc .sa-sv-dugmeler button', pencere: true }, eylem: 'dokun', sonuc: [kapali] },
        ],
        son: [kapali, { secici: 'h1, h2', icerir: 'Siparişler' }],
      },
    ],
  },
];
