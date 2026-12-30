// Rota komutları (kart #1184): prototipin rota eylemleri rota modülünün VAR OLAN uçlarına gider (`/rota/urunler/:urunId/taslak-ac`,
// `/rota/revizyonlar/:id/{kaydet,onaya-gonder,geri-gonder,onayla,yururluge-al,iptal}`). Kural, yetki ve sürüm denetimi sahibindedir; burası
// yalnız alanları süzer ve türünü denetler (zod'suz: `paylasilan` sözleşmesi zod taşıdığı için istemciye değer olarak giremez, sunucu testi
// `rota-dilimi.test.ts` aynı tabloyla sahibin ucunu dener). Taslak kaydet bütün içeriği değiştirir; sürüm okunan
// revizyonun sürümüdür, başkası arada yazdıysa sahibi 409 döner.
import { DONUS_KONTROLLERI, FASON_KONTROLLERI, FASON_TURLERI } from '#paylasilan/fason-kontrol.ts';
import { MUAYENE_BELGE_EN_COK, MUAYENE_YAPANLAR, MUAYENE_YERLERI } from '#paylasilan/kaynakta-muayene.ts';
type Nesne = Record<string, unknown>;
export interface RotaHazirKomut { yol: string; govde: Nesne; tekrarKorumali?: boolean }
// hafif: komut sonrası yalnız bağlı durum yeniden okunur (kaynak sürümleri ve takvim okunmaz); kaydet her düzenlemede koşabilir.
export interface RotaKomutu { hafif: true; hazirla: (girdi: Nesne) => RotaHazirKomut }

const gecersiz = (alan: string): Error => new Error(`Geçersiz ${alan}.`);
const nesne = (v: unknown): Nesne => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Nesne : {});
const tamSayi = (v: unknown, alan: string): number => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) throw gecersiz(alan);
  return v;
};
const tamSayiVeyaBos = (v: unknown, alan: string): number | null => (v === null || v === undefined ? null : tamSayi(v, alan));
const sayiVeyaBos = (v: unknown, alan: string): number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw gecersiz(alan);
  return v;
};
const sayi = (v: unknown, alan: string): number => {
  const s = sayiVeyaBos(v, alan);
  if (s === null) throw gecersiz(alan);
  return s;
};
const secenek = <T extends string>(v: unknown, izinli: readonly T[], alan: string): T => {
  const bulunan = izinli.find((x) => x === v);
  if (bulunan === undefined) throw gecersiz(alan);
  return bulunan;
};
const dizi = (v: unknown, alan: string, azami: number): Nesne[] => {
  if (!Array.isArray(v) || v.length > azami) throw gecersiz(alan);
  return v.map(nesne);
};

const KAYNAK_TURLERI = ['makine', 'kisi', 'istasyon'] as const;
const ADIM_KAYNAK_TURLERI = [...KAYNAK_TURLERI, 'fason'] as const;
const BAGIMLILIKLAR = ['bagimsiz', 'bekleyen', 'akisli'] as const;
// Dal tek büyük harftir (1248 a); gelmeyen alan gönderilmez, sahibi kayıtlı dalı korur.
const dal = (v: unknown, alan: string): string => {
  if (typeof v !== 'string' || !/^[A-Z]$/.test(v)) throw gecersiz(alan);
  return v;
};
const dallar = (v: unknown): string[] => {
  if (!Array.isArray(v) || v.length > 26) throw gecersiz('birleşen dallar');
  return v.map((x) => dal(x, 'birleşen dal'));
};
const KULLANIMLAR = ['tek', 'paralel'] as const;
const ILK_PARCA_SECIMLERI = ['yok', 'her_kurulum'] as const;
const TASLAK_KAYNAKLARI = ['revizyon', 'sablon', 'bos'] as const;
const SURE_TURLERI = ['hazirlik', 'islem', 'degisim'] as const;
// 2564 a: kabul edilen değer seçilen ölçüm ya da penceresinin ortancası; ortancayı sahibi hesaplar, ekran süre göndermez.
const KABUL_DEGERLERI = ['olcum', 'ortanca'] as const;

const kaynak = <T extends string>(v: unknown, izinli: readonly T[], alan: string): { tur: T; id: number } | null => {
  if (v === null || v === undefined) return null;
  const k = nesne(v);
  return { tur: secenek(k['tur'], izinli, alan), id: tamSayi(k['id'], alan) };
};

// 2682 a: firması seçilmemiş fason adım { tur: 'fason', id: null } gider; öteki türlerde kimlik zorunludur.
const adimKaynagi = (v: unknown): { tur: string; id: number | null } | null => {
  if (v !== null && v !== undefined && nesne(v)['tur'] === 'fason' && nesne(v)['id'] === null) return { tur: 'fason', id: null };
  return kaynak(v, ADIM_KAYNAK_TURLERI, 'kaynak');
};

const belgeAdlari = (v: unknown): string[] => {
  if (!Array.isArray(v) || v.length > MUAYENE_BELGE_EN_COK || v.some((x) => typeof x !== 'string')) throw gecersiz('istenen belgeler');
  return v as string[];
};
const muayene = (v: unknown): Nesne | null => {
  if (v === null) return null;
  const m = nesne(v);
  return {
    yer: m['yer'] === null ? null : secenek(m['yer'], MUAYENE_YERLERI, 'muayene yeri'), yapan: m['yapan'] === null ? null : secenek(m['yapan'], MUAYENE_YAPANLAR, 'muayeneyi yapan'),
    haberGun: sayiVeyaBos(m['haberGun'], 'haber günü'), belgeler: belgeAdlari(m['belgeler']),
  };
};

function adim(a: Nesne): Nesne {
  const ad = typeof a['ad'] === 'string' ? a['ad'].trim().slice(0, 80) : '';
  if (ad === '') throw gecersiz('adım adı');
  return {
    opNo: tamSayiVeyaBos(a['opNo'], 'OP numarası'),
    operasyonTipiId: tamSayi(a['operasyonTipiId'], 'operasyon'),
    ad,
    kaynak: adimKaynagi(a['kaynak']),
    ayarSuresiDk: sayiVeyaBos(a['ayarSuresiDk'], 'hazırlık süresi'),
    birimSureDk: sayiVeyaBos(a['birimSureDk'], 'birim süre'),
    islemSuresiDk: sayiVeyaBos(a['islemSuresiDk'], 'işlem süresi'),
    degisimSuresiDk: sayiVeyaBos(a['degisimSuresiDk'], 'değişim süresi'),
    terminGun: tamSayiVeyaBos(a['terminGun'], 'termin günü'),
    bagimlilik: secenek(a['bagimlilik'], BAGIMLILIKLAR, 'bağımlılık'),
    devirAdedi: tamSayiVeyaBos(a['devirAdedi'], 'devir adedi'),
    firePayiYuzde: sayi(a['firePayiYuzde'], 'fire payı'),
    makineKullanimi: secenek(a['makineKullanimi'], KULLANIMLAR, 'makine kullanımı'),
    enKucukParca: tamSayiVeyaBos(a['enKucukParca'], 'en küçük parça'),
    yenidenAyar: a['yenidenAyar'] === true,
    // Seçimi taşımayan (eski görünüm) adımda alan gönderilmez: sunucu kayıtlı seçimi korur.
    ...(a['ilkParca'] === undefined ? {} : { ilkParca: secenek(a['ilkParca'], ILK_PARCA_SECIMLERI, 'ilk parça onayı') }),
    // 3708: kontrol türünü taşımayan adımda alanlar gönderilmez: sunucu kayıtlı seçimi korur.
    ...(a['kontrolTuru'] === undefined ? {} : {
      kontrolTuru: secenek(a['kontrolTuru'], FASON_KONTROLLERI, 'fason kontrolü'), muayeneSuresiSaat: sayiVeyaBos(a['muayeneSuresiSaat'], 'muayene süresi'),
    }),
    // 4298: dış kontrol seçimini taşımayan adımda alan gönderilmez: sunucu kayıtlı seçimi korur.
    ...(a['kontrolDisi'] === undefined ? {} : { kontrolDisi: a['kontrolDisi'] === true }),
    // 5526: muayene tanımını taşımayan adımda alan gönderilmez: sunucu kayıtlı tanımı korur.
    ...(a['muayene'] === undefined ? {} : { muayene: muayene(a['muayene']) }),
    // 4360: fason türünü taşımayan adımda alan gönderilmez: sunucu kayıtlı seçimi korur.
    ...(a['fasonTuru'] === undefined ? {} : { fasonTuru: a['fasonTuru'] === null ? null : secenek(a['fasonTuru'], FASON_TURLERI, 'fason türü') }),
    // 4477: dönüş kontrolünü ve beklemesini taşımayan adımda alan gönderilmez: sunucu kayıtlı seçimi korur.
    ...(a['donusKontrolu'] === undefined ? {} : { donusKontrolu: a['donusKontrolu'] === null ? null : secenek(a['donusKontrolu'], DONUS_KONTROLLERI, 'dönüşte kontrol') }),
    ...(a['kontrolBeklemeGun'] === undefined ? {} : { kontrolBeklemeGun: tamSayiVeyaBos(a['kontrolBeklemeGun'], 'kontrol beklemesi') }),
    ...(a['dal'] === undefined ? {} : { dal: a['dal'] === null ? null : dal(a['dal'], 'dal') }),
    ...(a['birlesen'] === undefined ? {} : { birlesen: dallar(a['birlesen']) }),
    ...(a['adetCarpani'] === undefined ? {} : { adetCarpani: tamSayiVeyaBos(a['adetCarpani'], 'adet çarpanı') }),
    ...(a['cevrimdeParca'] === undefined ? {} : { cevrimdeParca: tamSayi(a['cevrimdeParca'], 'çevrimde parça') }),
    // 4366 a: beklemeyi taşımayan adımda alan gönderilmez (sunucu korur); boş ya da sıfır bekleme yok demektir.
    ...(a['beklemeDk'] === undefined ? {} : { beklemeDk: sayiVeyaBos(a['beklemeDk'], 'bekleme') || null }),
    ...(a['ciktiMalzemeId'] === undefined ? {} : { ciktiMalzemeId: tamSayiVeyaBos(a['ciktiMalzemeId'], 'adım çıktısı') }),
    // 4248 R: yeri taşımayan adımda alan gönderilmez: sunucu kayıtlı yeri korur.
    ...(a['girisKonumId'] === undefined ? {} : { girisKonumId: tamSayiVeyaBos(a['girisKonumId'], 'giriş yeri') }),
    ...(a['cikisKonumId'] === undefined ? {} : { cikisKonumId: tamSayiVeyaBos(a['cikisKonumId'], 'çıkış yeri') }),
    // Hazırlık bölümü (1310 a); bölümü taşımayan adımda alanlar gönderilmez, sunucu toplamdan kurar.
    ...(a['ayar'] === undefined ? {} : {
      hazirlikDk: sayiVeyaBos(a['hazirlikDk'], 'hazırlık süresi'), ayar: a['ayar'] === true, ayarDk: sayiVeyaBos(a['ayarDk'], 'ayar süresi'),
    }),
    adaylar: dizi(a['adaylar'], 'adaylar', 10).map((x) => {
      const k = kaynak(x['kaynak'], KAYNAK_TURLERI, 'aday kaynak');
      if (k === null) throw gecersiz('aday kaynak');
      return {
        kaynak: k, ayarSuresiDk: sayiVeyaBos(x['ayarSuresiDk'], 'aday hazırlık süresi'), birimSureDk: sayiVeyaBos(x['birimSureDk'], 'aday birim süre'),
        islemSuresiDk: sayiVeyaBos(x['islemSuresiDk'], 'aday işlem süresi'), degisimSuresiDk: sayiVeyaBos(x['degisimSuresiDk'], 'aday değişim süresi'),
      };
    }),
    bilesenler: dizi(a['bilesenler'], 'bileşenler', 30).map((x) => ({ malzemeId: tamSayi(x['malzemeId'], 'bileşen'), miktar: sayi(x['miktar'], 'bileşen miktarı'), fireYuzde: sayi(x['fireYuzde'], 'bileşen fire payı') })),
    yanUrunler: dizi(a['yanUrunler'], 'yan ürünler', 10).map((x) => ({ malzemeId: tamSayi(x['malzemeId'], 'yan ürün'), miktar: sayi(x['miktar'], 'yan ürün miktarı') })),
  };
}

// Yeni adımın alındığı rota adımı: şartnamesini sahibi oradan getirir. Kayıtlı adımda gönderilmez.
const sartnameKaynagi = (a: Nesne): Nesne => {
  if (a['sartnameKaynagi'] === undefined) return {};
  const k = nesne(a['sartnameKaynagi']);
  return { sartnameKaynagi: { revizyonId: tamSayi(k['revizyonId'], 'şartname kaynağı'), opNo: tamSayi(k['opNo'], 'şartname kaynağı'), ...(k['operasyonId'] === undefined ? {} : { operasyonId: tamSayi(k['operasyonId'], 'şartname kaynağı') }) } };
};

const revizyonYolu = (girdi: Nesne, komut: string): string => `/rota/revizyonlar/${String(tamSayi(girdi['revizyonId'], 'revizyon'))}/${komut}`;
const surumGovdesi = (girdi: Nesne): Nesne => ({ surum: tamSayi(girdi['surum'], 'sürüm') });
// 4952: kişi emirsiz yürürlük uyarısını gördü ve sürdürdü.
const emirsizOnay = (girdi: Nesne): Nesne => (girdi['emirsizOnay'] === true ? { emirsizOnay: true } : {});
const basit = (komut: string): RotaKomutu => ({ hafif: true, hazirla: (g) => ({ yol: revizyonYolu(g, komut), govde: surumGovdesi(g) }) });
const olcumYolu = (girdi: Nesne, ek: string): string => `/rota/adimlar/${String(tamSayi(girdi['adimId'], 'adım'))}/gerceklesen-sure${ek}`;
// Ölçümün tür, makine ve okunan son satırı (169 c): okunanId ekranın gördüğü son satırdır, arada yazan varsa sahibi 409 döner.
const olcumGovdesi = (g: Nesne): Nesne => ({
  tur: secenek(g['tur'], SURE_TURLERI, 'süre türü'), makineId: tamSayiVeyaBos(g['makineId'], 'makine'), okunanId: tamSayiVeyaBos(g['okunanId'], 'okunan satır'),
});

export const ROTA_KOMUTLARI: Readonly<Record<string, RotaKomutu>> = {
  // Taslak açma tekrar korumalıdır (sahibinde); kaynak yürürlükteki revizyon, rota şablonu (3273 a) ya da boş rotadır.
  'rota-taslak-ac': {
    hafif: true,
    hazirla: (g) => {
      const k = nesne(g['kaynak']);
      const tur = secenek(k['tur'], TASLAK_KAYNAKLARI, 'taslak kaynağı');
      return {
        yol: `/rota/urunler/${String(tamSayi(g['urunId'], 'ürün'))}/taslak-ac`,
        govde: {
          kaynak: tur === 'revizyon' ? { tur, revizyonId: tamSayi(k['revizyonId'], 'revizyon') }
            : tur === 'sablon' ? { tur, sablonId: tamSayi(k['sablonId'], 'şablon') } : { tur },
          // 3247 a: taslağın açılacağı rota; verilmezse Standart.
          ...(g['rotaId'] === undefined ? {} : { rotaId: tamSayi(g['rotaId'], 'rota') }),
        },
        tekrarKorumali: true,
      };
    },
  },
  'rota-kaydet': {
    hafif: true,
    hazirla: (g) => {
      const aciklama = typeof g['aciklama'] === 'string' && g['aciklama'].trim() !== '' ? g['aciklama'].trim().slice(0, 300) : null;
      return { yol: revizyonYolu(g, 'kaydet'), govde: { ...surumGovdesi(g), aciklama, adimlar: dizi(g['adimlar'], 'adımlar', 60).map((a) => ({ ...adim(a), ...sartnameKaynagi(a) })) } };
    },
  },
  'rota-onaya-gonder': basit('onaya-gonder'),
  // ROT-3: onaylayan geri gönderirken neden yazar; boş neden sahibinde 400 döner.
  'rota-geri-gonder': {
    hafif: true,
    hazirla: (g) => ({ yol: revizyonYolu(g, 'geri-gonder'), govde: { ...surumGovdesi(g), neden: typeof g['neden'] === 'string' ? g['neden'].trim() : '' } }),
  },
  'rota-yururluge-al': { hafif: true, hazirla: (g) => ({ yol: revizyonYolu(g, 'yururluge-al'), govde: { ...surumGovdesi(g), ...emirsizOnay(g) } }) },
  'rota-iptal': basit('iptal'),
  // Süreler (169 c, 171 a): elle girilen değer ölçümdür, boş değer bekleyen ölçümü boşaltır; kabul ölçümü ürünün taslağına teorik süre
  // olarak yazar (değeri sahibi ölçüm satırından alır, ekran süre göndermez). İkisi de defter satırı yazdığı için tekrar korumalıdır.
  'rota-olcum-yaz': {
    hafif: true,
    hazirla: (g) => ({ yol: olcumYolu(g, ''), govde: { ...olcumGovdesi(g), sureDk: sayiVeyaBos(g['sureDk'], 'süre') }, tekrarKorumali: true }),
  },
  'rota-olcum-kabul': {
    hafif: true,
    hazirla: (g) => ({ yol: olcumYolu(g, '/kabul'), govde: {
      ...olcumGovdesi(g), olcumId: tamSayi(g['olcumId'], 'ölçüm'),
      ...(g['deger'] === undefined ? {} : { deger: secenek(g['deger'], KABUL_DEGERLERI, 'kabul değeri') }),
    }, tekrarKorumali: true }),
  },
  'rota-onayla': {
    hafif: true,
    hazirla: (g) => ({ yol: revizyonYolu(g, 'onayla'), govde: { ...surumGovdesi(g), yururlugeAl: g['yururlugeAl'] === true, ...emirsizOnay(g) } }),
  },
};
