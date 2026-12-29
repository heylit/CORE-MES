import type { Adim, Beklenti, GosterimTanimi, Hedef } from '../../ortak/gosterim/tipler.ts';

// Malzeme açmanın beş yolu: mamul, hammadde, toplu, Logo'dan alıp doldurma, onaylama. Alan adları ekrandakiyle aynıdır.
const kapali: Beklenti = { pencere: 0 };
const KATALOG: Beklenti = { secici: '.tc-mk-ust', icerir: 'Yeni malzeme' };
const SAYFA = '.tc-my-ust-baslik', BOLUM = '.tc-my-tek-bolum[data-acik]', KAYIT = '.tc-my-tamam:has(.tc-my-tamam-metin)', ONAYDA = 'onaya gönderildi', SECILI = '.tc-my-cip[aria-pressed="true"]';
const YENI: Hedef = { dugme: 'Yeni malzeme', tam: true };
const yaz = (metin: string, alan: string, deger: string): Adim => ({
  metin, hedef: { alan, tam: true }, eylem: 'yaz', deger, sonuc: [{ alan, tam: true, deger }],
});
const bolumAc = (metin: string, dugme: string): Adim => ({ metin, hedef: { dugme }, eylem: 'dokun', sonuc: [{ secici: BOLUM, icerir: dugme }] });
const kaydet = (metin: string, dugme: string): Adim => ({ metin, hedef: { dugme, tam: true }, eylem: 'dokun', sonuc: [{ secici: KAYIT, icerir: ONAYDA }] });
const cizimGrubu = (ad: string): string => `.tc-my-cz-grup[aria-label="${ad}"]`;
const dosya = (metin: string, grup: string, deger: 'ORN-R-100.step' | 'ORN-R-100.pdf'): Adim => ({
  metin, hedef: { secici: `${cizimGrubu(grup)} .tc-my-cz-ekle` }, eylem: 'dosya', deger, sonuc: [{ secici: cizimGrubu(grup), icerir: deger }],
});

// Excel'den kopyalanan satırlar: başlık satırı sütunları kendisi eşler.
const EXCEL: readonly (readonly string[])[] = [
  ['Malzeme türü', 'Malzeme / ad', 'Teknik resim no', 'Revizyon', 'Müşteri parça kodu', 'Yerlilik %'],
  ['Mamul', 'ORN flanş', 'ORN-R-201', 'A', 'ORN-M-21', '100'],
  ['Mamul', 'ORN burç', 'ORN-R-202', 'B', 'ORN-M-22', '100'],
  ['Hammadde', '6082 T6 Ø50x3000', '', '', '', ''],
];
const TABLO = '[role="grid"][aria-label="Toplu malzeme ekleme"]', SONUC = '.tc-mt-sonuc';
// Telefonda Kontrol sütunu yoktur; Malzeme türü ilk hücre olur.
const ILK_SATIR = `${TABLO} tr[data-r="0"]`, TUR_HUCRESI = `${ILK_SATIR} > th + td:not([data-kapali]), ${ILK_SATIR} > th + td[data-kapali] + td`;

const LOGO_SATIRI = '.tc-mk-logo-serit', LISTE = '.tc-mk-tablo-kutu';
const TASLAK = `${LISTE} tr[data-satir="logo-910001"]`, BEKLEYEN = `${LISTE} tr[data-satir="orn-bekleyen"]`;
const ONAY = '.tc-mk-onay', KIMLIK = '.tc-sbaslik-alt';

export const gosterimler: readonly GosterimTanimi[] = [
  {
    ad: 'mamul-karti-acma',
    yol: '/malzemeler',
    islemler: ['malzemeler.yaz'],
    baslik: 'Malzeme açma: mamul',
    bitis: 'Kartı resim no, revizyon, müşteri kodu, yerlilik ve dosyalarıyla açtınız; kart onayda.',
    gercekUyari: [],
    hazir: [KATALOG],
    bolumler: [
      {
        baslik: 'Bilgileri yaz, dosyaları ekle',
        adimlar: [
          { metin: 'Yeni malzeme’ye dokunun.', hedef: YENI, eylem: 'dokun', sonuc: [{ secici: SAYFA, metin: 'Yeni malzeme' }] },
          { metin: 'Müşteriye sattığınız parça için Mamul’ü seçin.', hedef: { secici: '.tc-my-kart[data-tur="mamul"]' }, eylem: 'dokun', sonuc: [{ secici: BOLUM, icerir: 'Ürün adı' }] },
          yaz('Ürün adını yazın: ORN mil.', 'Ürün adı', 'ORN mil'),
          yaz('Teknik resim no’yu yazın: ORN-R-100.', 'Teknik resim no', 'ORN-R-100'),
          yaz('Resmin revizyonunu yazın: B.', 'Revizyon', 'B'),
          yaz('Müşterinin parça numarasını Müşteri ürün kodu’na yazın: ORN-M-7.', 'Müşteri ürün kodu', 'ORN-M-7'),
          bolumAc('Yerlilik oranı için Ticari bilgiler bölümünü açın.', 'Ticari bilgiler'),
          yaz('Yerlilik oranını yazın. Parça tamamen yerliyse 100.', 'Yerlilik oranı', '100'),
          dosya('Çizimler’de 3B modeli ekleyin: STEP dosyası.', '3B model', 'ORN-R-100.step'),
          dosya('Teknik resmi ekleyin: PDF dosyası.', 'Teknik resim', 'ORN-R-100.pdf'),
          kaydet('Kataloğa kaydet’e dokunun.', 'Kataloğa kaydet'),
          { metin: 'Kart kodunu aldı ve onaya gitti. Onaylanınca siparişte ve üretimde seçilir.', hedef: { secici: KAYIT } },
        ],
        son: [{ secici: KAYIT, icerir: ONAYDA }],
      },
    ],
  },
  {
    ad: 'hammadde-karti-acma',
    yol: '/malzemeler',
    islemler: ['malzemeler.yaz'],
    baslik: 'Malzeme açma: hammadde',
    bitis: 'Hammaddeyi adım adım seçerek ve tek satır yazarak açtınız; kartlar onayda.',
    gercekUyari: [],
    hazir: [KATALOG],
    bolumler: [
      {
        baslik: 'Adım adım seç',
        adimlar: [
          { metin: 'Yeni malzeme’ye dokunun.', hedef: YENI, eylem: 'dokun', sonuc: [{ secici: SAYFA, metin: 'Yeni malzeme' }] },
          { metin: 'Hammadde’yi seçin.', hedef: { secici: '.tc-my-kart[data-tur="hammadde"]' }, eylem: 'dokun', sonuc: [{ secici: BOLUM, icerir: 'Metal' }] },
          { metin: 'Aileyi seçin: Metal. Kalite bölümü kendiliğinden açılır.', hedef: { secici: '[data-aile="metal"]' }, eylem: 'dokun', sonuc: [{ secici: BOLUM, icerir: 'Kalite ve standart' }] },
          { metin: 'Kaliteyi arayın: 6082.', hedef: { alan: 'Kalite ara' }, eylem: 'yaz', deger: '6082', sonuc: [{ secici: '.tc-my-kalite:first-child', icerir: '6082' }] },
          { metin: 'Kaliteye dokunun. Form bölümü kendiliğinden açılır.', hedef: { secici: '.tc-my-kalite:first-child' }, eylem: 'dokun', sonuc: [{ secici: BOLUM, icerir: 'Form, ölçü, tolerans' }] },
          { metin: 'Formu seçin: Yuvarlak çubuk.', hedef: { dugme: 'Yuvarlak çubuk' }, eylem: 'dokun', sonuc: [{ secici: '.tc-my-form[aria-pressed="true"]', icerir: 'Yuvarlak çubuk' }] },
          { metin: 'Çapı seçin: 70. Listede yoksa alttaki kutuya yazın.', hedef: { dugme: '70', tam: true }, eylem: 'dokun', sonuc: [{ secici: SECILI, metin: '70' }] },
          { metin: 'Boy 3000 hazır gelir. Başkaysa değiştirin.', hedef: { dugme: '3000', tam: true } },
          { metin: 'Sonraki bölüm’e dokunun.', hedef: { dugme: 'Sonraki bölüm', tam: true }, eylem: 'dokun', sonuc: [{ secici: BOLUM, icerir: 'Kondisyon, üretim, yüzey' }] },
          { metin: 'Durumu seçin: T6.', hedef: { dugme: 'T6', tam: true }, eylem: 'dokun', sonuc: [{ secici: '.tc-my-cip[aria-checked="true"]', icerir: 'T6' }] },
          kaydet('Zorunlular tamam. Kataloğa kaydet’e dokunun; kart onaya gider.', 'Kataloğa kaydet'),
          { metin: 'Kataloğu aç’a dokunun.', hedef: { dugme: 'Kataloğu aç' }, eylem: 'dokun', sonuc: [KATALOG] },
        ],
        son: [KATALOG],
      },
      {
        baslik: 'Kısa yol: tek satırda yaz',
        adimlar: [
          { metin: 'Yeni malzeme’ye dokunun.', hedef: YENI, eylem: 'dokun', sonuc: [{ secici: SAYFA, metin: 'Yeni malzeme' }] },
          {
            metin: 'Malzemeyi tek satırda yazın: 6082 T6 Ø90x3000.', hedef: { alan: 'Katalogda ve Logo\'da ara' }, eylem: 'yaz', deger: '6082 T6 Ø90x3000',
            sonuc: [{ secici: '.tc-my-hz-anl', icerir: 'Yuvarlak çubuk' }],
          },
          { metin: 'CORE kaliteyi, formu, ölçüyü ve durumu ayırdı. Doğru mu, bakın.', hedef: { secici: '.tc-my-hz-anl' } },
          { metin: 'Doğruysa Bu bilgilerle yeni kart aç’a dokunun.', hedef: { dugme: 'Bu bilgilerle yeni kart aç' }, eylem: 'dokun', sonuc: [{ secici: BOLUM, icerir: 'Özet ve kayıt' }] },
          bolumAc('Birim ve sertifika için Ticari ve sertifika bölümünü açın.', 'Ticari ve sertifika'),
          { metin: 'Çubuk stokta adetle tutulur. Kiloyla tutuyorsanız birimi buradan değiştirin.', hedef: { alan: 'Stok birimi' } },
          { metin: 'İstediğiniz sertifikaya dokunun: EN 10204 3.1.', hedef: { dugme: 'EN 10204 3.1', tam: true }, eylem: 'dokun', sonuc: [{ secici: SECILI, metin: 'EN 10204 3.1' }] },
          kaydet('Kataloğa kaydet’e dokunun.', 'Kataloğa kaydet'),
        ],
        son: [{ secici: KAYIT, icerir: ONAYDA }],
      },
    ],
  },
  {
    ad: 'toplu-malzeme-acma',
    yol: '/malzemeler',
    islemler: ['malzemeler.yaz'],
    baslik: 'Toplu malzeme açma, Excel’den',
    bitis: 'Üç malzemeyi Excel’den yapıştırıp açtınız ve hepsini onaya gönderdiniz.',
    gercekUyari: [],
    hazir: [KATALOG],
    bolumler: [
      {
        baslik: 'Yapıştır, onaya gönder',
        adimlar: [
          {
            metin: 'Toplu ekle’ye dokunun. Telefonda Diğer’in içindedir.', hedef: { dugme: 'Toplu ekle', tam: true }, yoksa: { dugme: 'Diğer', tam: true },
            eylem: 'dokun', sonuc: [{ secici: '.tc-mt-bas', icerir: 'Toplu ekle' }],
          },
          { metin: 'Her satır bir malzemedir. Mamul ve hammadde aynı tabloda durur.', hedef: { secici: `${ILK_SATIR} > th` } },
          {
            metin: 'Excel’de satırları başlıklarıyla kopyalayın, tabloda bir hücreye yapıştırın.', hedef: { secici: TUR_HUCRESI }, eylem: 'yapistir', satirlar: EXCEL,
            sonuc: [{ secici: ILK_SATIR, icerir: 'ORN flanş' }, { secici: '.tc-mt-bas', icerir: 'Taslağa kaydet (3)' }],
          },
          { metin: 'Altta kaç satırın hazır olduğu yazar. Eksik satır varsa oradan gidersiniz.', hedef: { secici: '.tc-ht-durum' } },
          { metin: 'Resim no, revizyon, müşteri parça kodu ve yerlilik sağdaki sütunlardadır.', hedef: { secici: `${ILK_SATIR} > td[title="ORN-R-201"]` } },
          { metin: 'Taslağa kaydet’e dokunun.', hedef: { dugme: 'Taslağa kaydet' }, eylem: 'dokun', sonuc: [{ secici: SONUC, icerir: '3 malzeme taslağa düştü.' }] },
          { metin: 'Kartlar kodlarını aldı ama henüz onaya gitmedi.', hedef: { secici: `${SONUC} .tc-mt-sonuc-soz` } },
          { metin: 'Onaya gönder’e dokunun.', hedef: { dugme: 'Onaya gönder' }, eylem: 'dokun', sonuc: [{ secici: SONUC, icerir: ONAYDA }] },
          { metin: 'Katalogda göster’e dokunun.', hedef: { dugme: 'Katalogda göster' }, eylem: 'dokun', sonuc: [{ secici: LISTE, icerir: 'ORN flanş' }] },
          { metin: 'Kartlar onay bekliyor. STEP ve PDF’i kartın Dosyalar sekmesinden eklersiniz.', hedef: { secici: `${LISTE} tbody tr:first-child [data-sutun="ad"]` } },
        ],
        son: [{ secici: LISTE, icerir: 'ORN flanş' }],
      },
    ],
  },
  {
    ad: 'logodan-alip-doldurma',
    yol: '/malzemeler',
    islemler: ['malzemeler.yaz'],
    baslik: 'Logo’dan malzeme alma, sonra doldurma',
    bitis: 'Logo’daki kartı CORE’a aldınız, eksiklerini doldurdunuz; kart onayda.',
    gercekUyari: [],
    hazir: [KATALOG],
    bolumler: [
      {
        baslik: 'Logo’dan al',
        adimlar: [
          {
            metin: 'Logo’daki kodu ya da adı yazın: ORN-LG-100.', hedef: { alan: 'Katalogda ara' }, eylem: 'yaz', deger: 'ORN-LG-100',
            sonuc: [{ secici: LOGO_SATIRI, icerir: 'ORN-LG-100' }],
          },
          { metin: 'Katalogda yok, Logo’da bulundu.', hedef: { secici: LOGO_SATIRI } },
          { metin: 'Satırındaki CORE’a al’a dokunun.', hedef: { secici: `${LOGO_SATIRI} .tc-mk-logo-eylemler button` }, eylem: 'dokun', sonuc: [{ pencere: 1 }] },
          { metin: 'CORE türünü seçin: Mamul.', hedef: { alan: 'CORE türü', pencere: true }, eylem: 'sec', deger: 'Mamul', sonuc: [{ alan: 'CORE türü', deger: 'Mamul' }] },
          { metin: 'Stok birimini seçin: adet. Sonradan değişmez.', hedef: { alan: 'Birim', pencere: true }, eylem: 'sec', deger: 'adet', sonuc: [{ pencere: 1 }] },
          { metin: 'Kodu CORE verir ve kod sonradan değişmez. Grubu biliyorsanız önekini yazın.', hedef: { alan: 'Yeni kodun öneki', pencere: true } },
          { metin: 'Taslak aç’a dokunun.', hedef: { dugme: 'Taslak aç', pencere: true }, eylem: 'dokun', sonuc: [kapali, { secici: TASLAK, icerir: 'ORN mil Logo' }] },
        ],
        son: [kapali, { secici: TASLAK, icerir: 'ORN mil Logo' }],
      },
      {
        baslik: 'Eksikleri doldur',
        adimlar: [
          {
            metin: 'Taslağın satırına, sonra Kartı aç’a dokunun. Telefonda kart hemen açılır.', hedef: { secici: `${TASLAK} [data-sutun="ad"]` }, ardindan: { dugme: 'Kartı aç', tam: true },
            eylem: 'dokun', sonuc: [{ secici: '.tc-ms-eksik', icerir: 'Eksik bilgi' }],
          },
          { metin: 'Logo’dan yalnız ad, kod ve birim gelir. Kalanı için Tamamla’ya dokunun.', hedef: { dugme: 'Tamamla', tam: true }, eylem: 'dokun', sonuc: [{ secici: BOLUM, icerir: 'Ürün adı' }] },
          yaz('Ürün adını yazın: ORN mil.', 'Ürün adı', 'ORN mil'),
          yaz('Teknik resim no’yu yazın: ORN-R-300.', 'Teknik resim no', 'ORN-R-300'),
          yaz('Revizyonu yazın: B.', 'Revizyon', 'B'),
          yaz('Müşterinin parça numarasını yazın: ORN-M-30.', 'Müşteri ürün kodu', 'ORN-M-30'),
          bolumAc('Ticari bilgiler bölümünü açın.', 'Ticari bilgiler'),
          yaz('Yerlilik oranını yazın: 100.', 'Yerlilik oranı', '100'),
          kaydet('Değişiklikleri kaydet’e dokunun. Taslak kendiliğinden onaya gider.', 'Değişiklikleri kaydet'),
          { metin: 'STEP ve PDF’i şimdi buradan ekleyin.', hedef: { dugme: 'Dosya ekle' } },
        ],
        son: [{ secici: KAYIT, icerir: ONAYDA }],
      },
    ],
  },
  {
    ad: 'malzeme-karti-onaylama',
    yol: '/malzemeler',
    islemler: ['malzemeler.onayla'],
    baslik: 'Malzeme kartını onaylama',
    bitis: 'Kartı kontrol edip onayladınız; artık siparişte ve üretimde seçilir.',
    gercekUyari: [],
    hazir: [KATALOG],
    bolumler: [
      {
        baslik: 'Kontrol et, onayla',
        adimlar: [
          { metin: 'Onay bekleyen’e dokunun. Telefonda Diğer’in içindedir.', hedef: { dugme: 'Onay bekleyen' }, yoksa: { dugme: 'Diğer', tam: true }, eylem: 'dokun', sonuc: [{ secici: BEKLEYEN, icerir: 'ORN mil' }] },
          {
            metin: 'Kartın satırına, sonra Kartı aç’a dokunun. Telefonda kart hemen açılır.', hedef: { secici: `${BEKLEYEN} [data-sutun="ad"]` }, ardindan: { dugme: 'Kartı aç', tam: true },
            eylem: 'dokun', sonuc: [{ secici: ONAY, icerir: 'Onay bekliyor' }],
          },
          { metin: 'Kimin gönderdiği burada yazar. Dört göz açıksa kendi kartınızı onaylayamazsınız.', hedef: { secici: `${ONAY} .tc-mk-onay-bilgi` } },
          { metin: 'Bilgi yanlışsa Reddet; nedenini yazarsınız, kart taslağa döner.', hedef: { dugme: 'Reddet' } },
          { metin: 'Doğruysa Onayla’ya dokunun.', hedef: { dugme: 'Onayla', tam: true }, eylem: 'dokun', sonuc: [{ secici: KIMLIK, icerir: 'Aktif' }] },
          { metin: 'Kart aktif oldu.', hedef: { secici: KIMLIK } },
        ],
        son: [{ secici: KIMLIK, icerir: 'Aktif' }],
      },
    ],
  },
];
