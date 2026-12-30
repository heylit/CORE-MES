import type { Sablon, SablonOgesi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { IZGARALAR, kimlikGozleri, KUNYE_CIZIMLERI, kutu, metin, tablo, type Boy, type Goz } from './kunye-cizimi.ts';

// 5702: yer, teslim yeri, raf, malzeme kodu, sevk kolisi ve refakat etiketlerinin çizimi; ızgarası ve gözleri künyeyle ortaktır.

// ---- Yer etiketleri ------------------------------------------------------------------------------------------------------------------
// Uzaktan okunan kod üstte tam enledir, karekod iki sütun kaplar. Bilgi satırı kalmayan yerde türün piktogramı durur.
interface Yer { sol: string; sag: string | null; resim: string; qr?: boolean; bilgi: readonly { ad: string; alan: string; kap?: number }[] }
const YER: Yer = { sol: '=YER', sag: null, resim: '=beyaz:konum', bilgi: [] };
const TESLIM_YERI: Yer = { sol: '=TESLİM YERİ', sag: null, resim: '=beyaz:tezgah', bilgi: [{ ad: 'AD', alan: 'yAd', kap: 2 }] };
// Basılı ve okutulan raf etiketleri QR'dır (kullanıcı kararı); öteki etiketler DataMatrix.
const RAF: Yer = {
  sol: '=RAF', sag: null, resim: '=beyaz:raf', qr: true,
  bilgi: [{ ad: 'SALON', alan: 'ySalon' }, { ad: 'DEPO', alan: 'yDepo' }, { ad: 'AD', alan: 'yAd' }, { ad: 'BÖLME × KAT', alan: 'yBolmeKat' }],
};
const MALZEME_KODU: Yer = { sol: '=MALZEME KODU', sag: 'kart', resim: '=beyaz:malzeme', bilgi: [{ ad: 'MALZEME', alan: 'yAd', kap: 2 }] };

const buyukYer = (t: Yer): SablonOgesi[] => {
  let satir = 2;
  const gozler: Goz[] = t.bilgi.map(({ ad, alan, kap = 1 }) => {
    const g: Goz = { yer: [0, satir], kap: [1, kap], deger: { ad, alan, boy: 2.8 } };
    satir += kap;
    return g;
  });
  return tablo('100x100', t.sol, t.sag, null, [
    { yer: [0, 0], kap: [3, 2], deger: { ad: '', alan: 'kod', boy: 17, orta: true, ortala: true } }, { yer: [1, 2], kap: [2, 4], kod: { boyut: 50, qr: t.qr === true } }, ...gozler,
    ...(satir < 6 ? [{ yer: [0, satir], kap: [1, 6 - satir], resim: t.resim } satisfies Goz] : []),
  ]);
};
const ortaYer = (t: Yer): SablonOgesi[] => {
  const n = t.bilgi.length, ikili = n > 2;
  return tablo('100x50', t.sol, t.sag, null, [
    { yer: [0, 0], kap: [2, n === 0 ? 4 : ikili ? 2 : 3], deger: { ad: '', alan: 'kod', boy: n === 0 ? 9 : 11, orta: true } }, { yer: [2, 0], kap: [2, 4], kod: { boyut: 33.4, qr: t.qr === true } },
    ...t.bilgi.map(({ ad, alan }, i): Goz => ({ yer: ikili ? [i % 2, 2 + Math.floor(i / 2)] : [0, 3], kap: ikili ? [1, 1] : [2, 1], deger: { ad, alan, boy: ikili ? 2.4 : 3 } })),
  ]);
};
// 50x25'e tek bilgi sığar: rafta depo, ötekilerde ad.
const kucukYer = (t: Yer): SablonOgesi[] => {
  const bilgi = t.bilgi.find((b) => b.alan === 'yDepo') ?? t.bilgi[0];
  return tablo('50x25', t.sol, t.sag, null, [
    { yer: [0, 0], kap: [3, bilgi === undefined ? 2 : 1], deger: { ad: '', alan: 'kod', boy: 5.6, orta: true } }, { yer: [3, 0], kap: [2, 2], kod: { qr: t.qr === true } },
    ...(bilgi === undefined ? [] : [{ yer: [0, 1], kap: [3, 1], deger: { ad: bilgi.ad, alan: bilgi.alan, boy: 2.4 } } satisfies Goz]),
  ]);
};

// ---- Sevk kolisi ---------------------------------------------------------------------------------------------------------------------
// Siyah alanda koli sırası vardır.
const koli = (boy: Boy, oran: number): SablonOgesi[] => {
  const goz = (sutun: number, satir: number, kap: number, ad: string, alan: string, yazi: number): Goz => ({ yer: [sutun, satir], kap: [kap, 1], deger: { ad, alan, boy: Math.round(yazi * oran * 100) / 100 } });
  return tablo(boy, '=SEVK KOLİSİ', 'kBelge', null, [
    ...kimlikGozleri('PARÇA', oran), { yer: [2, 0], kap: [1, 3], deger: { ad: '', alan: 'kKodYok', boy: 2.7, orta: true, ortala: true } }, goz(0, 3, 1, 'MÜŞTERİ', 'kMusteri', 4.4),
    { yer: [1, 3], kap: [2, 1], deger: { ad: 'KOLİ', alan: 'koliSira', boy: boy === '100x100' ? 11 : 7.6, siyah: true, simge: boy === '100x100' ? 14 : 10 } },
    goz(0, 4, 1, '@kKoliAdetAdi', 'kKoliAdet', 5), goz(1, 4, 2, 'MÜŞTERİ SİPARİŞ NO', 'kMusteriSiparisNo', 4), goz(0, 5, 1, 'SEVK TARİHİ', 'kSevkTarihi', 3.6), goz(1, 5, 2, 'LOT NO', 'kLot', 3.6),
  ]);
};

// ---- Refakat kartı -------------------------------------------------------------------------------------------------------------------
// Kartta bu kadar işlem satırı vardır; daha çok işlem varsa son satır kalan işlem sayısını yazar (kurallar.ts refakatAdimlari).
export const REFAKAT_ADIM_SAYISI = 15;
// Siyah alanda ham madde lotu; altında işlem başına tek satır, en altta elle yazılacak kod.
const ISLEM_BASI = 77.8;
const ISLEM_SONU = 136.5;
function refakat(): SablonOgesi[] {
  const { x, y, olcu: o } = IZGARALAR['100x150'];
  const sol = x[0] + o.yan, sag = x[2] + o.yan, en = x[3] - x[0], aralik = (ISLEM_SONU - ISLEM_BASI) / REFAKAT_ADIM_SAYISI;
  return [
    ...tablo('100x150', '=REFAKAT KARTI', 'emirNo', null, [
      ...kimlikGozleri('PARÇA'),
      { yer: [0, 3], deger: { ad: 'ADET', alan: 'kAdet', boy: 5, alt: 'kAdetAlt', altBoy: 2 } },
      { yer: [1, 3], kap: [2, 1], deger: { ad: 'HAM MADDE LOTU', alan: 'kKaynak', boy: 3.7, alt: 'kKaynakAlt', altBoy: 1.8, siyah: true } },
      { yer: [0, 4], deger: { ad: 'TERMİN', alan: 'kTermin', boy: 3 } }, { yer: [1, 4], deger: { ad: 'ROTA', alan: 'kRota', boy: 3 } },
      { yer: [2, 4], deger: { ad: 'HAM MADDE GKK NO', alan: 'kGkk', boy: 2.7 } },
    ]),
    kutu(x[0], y[5], en, o.ince, o.ince), metin(sol, y[5] + 0.5, 60, 2.8, o.baslik, '=İŞLEM SIRASI'),
    ...Array.from({ length: REFAKAT_ADIM_SAYISI }, (_, i): SablonOgesi[] => {
      const yi = ISLEM_BASI + i * aralik, ad = `adim${i + 1}`;
      return [
        kutu(x[0], yi - 0.7, en, 0.2, 0.2, `${ad}Ad`), metin(sol, yi, 8, 3.2, 2.6, `${ad}No`, true), metin(14, yi, 50, 3.2, 2.6, `${ad}Ad`, true), metin(sag, yi + 0.2, 23, 2.9, 2.3, `${ad}Yer`),
        { tur: 'simge', x: 91.9, y: Math.round((yi - 0.05) * 100) / 100, boyut: 3.1, alan: `${ad}Isaret` },
      ];
    }).flat(),
    kutu(x[0], ISLEM_SONU + 0.1, en, o.ince, o.ince), metin(sol, 138.1, 58, 2.8, o.baslik, '=REFAKAT KODU (ELLE YAZMAK İÇİN)'),
    metin(sol, 140.9, 60, 5.8, 4.8, 'kKartKodu', true, { mono: true }), metin(sag, 141.6, 27, 4, 3, 'kopya', true),
  ];
}

// Ortak ızgarayla çizilen bütün etiketler. Anahtarlar eski çizimlerinkidir: cihazdaki seçim, kayıtlı ölçü ve baskı geçmişi sürer.
export const ORTAK_CIZIMLER: ReadonlyMap<string, Sablon['ogeler']> = new Map([
  ...KUNYE_CIZIMLERI,
  ['konum-100x100', buyukYer(YER)], ['konum-100x50', ortaYer(YER)], ['konum-50x25', kucukYer(YER)],
  ['istasyon-100x100', buyukYer(TESLIM_YERI)], ['istasyon-100x50', ortaYer(TESLIM_YERI)],
  ['raf-100x100', buyukYer(RAF)], ['raf-100x50', ortaYer(RAF)], ['raf-50x25', kucukYer(RAF)],
  ['malzeme-100x100', buyukYer(MALZEME_KODU)], ['malzeme-50x25', kucukYer(MALZEME_KODU)],
  ['sevk-koli-100x100', koli('100x100', 1)], ['sevk-koli-100x75', koli('100x75', 0.86)],
  ['refakat-100x150', refakat()],
]);
