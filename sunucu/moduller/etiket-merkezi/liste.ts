import type { Db } from '#cekirdek/db.ts';
import { yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { aramaSade, icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import { EN_COK_KAYIT, type SecilebilirTur, type SecimKaydi, type SecimListesiCevabi, type SecimSorgusu } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import type { KatalogTuru } from '#paylasilan/sozlesme/malzemeler.ts';
import { bolumAdlari, raflar } from '../atolye/disari.ts';
import { aktifIstasyonlar, isMerkezleri, istasyonAdlari } from '../istasyonlar/disari.ts';
import { aktifMalzemeTurleri, malzemeAra, malzemeOzetleri } from '../malzemeler/disari.ts';
import { etiketKolileri } from '../sevkiyat/disari.ts';
import { etiketIstasyonYerleri, etiketLotlari, etiketLotMalzemeleri, etiketUretimLotlari, etiketUretimLotuKaynaklari, etiketUretimLotuYerleri, etiketYerleri, malzemeKartiEngelleri } from '../stok/disari.ts';
import { emirNolari, etiketHatalilari, gorunenEmirler } from '../uretim-emirleri/disari.ts';
import { defterTuru, hataliAdayi, hataliKararAdi } from './kurallar.ts';
import { basilmisIdler, sonBasimlar } from './sorgular.ts';

type Satir = Omit<SecimKaydi, 'basim' | 'engel'> & { engel?: string };
interface Suzgec { ara: string | null; grup: string | null; haric: readonly number[] }
interface Liste { satirlar: Satir[]; toplam: number; gruplar: string[] }

// 5353: Seçerek bas. Türün etiketi basılabilen kayıtları sahibinden okunur; hiçbir şey basılmaz. Kapatılmış yer, raf, makine ve malzeme ile
// stoğu bitmiş lot listeye girmez; açık üretim lotu kartı basılamıyorsa nedeniyle gelir. Koli listesi müşterileri gösterir: sevkiyatı görme yetkisi
// ister. Hatalı parça ve üretim lotu yalnız kişinin aramada bulabildiği emirlerdendir; toplam ve gruplar da onlardan çıkar.
export async function secimListesi(db: Db, kullanici: Kullanici, s: SecimSorgusu): Promise<SecimListesiCevabi> {
  if (s.tur === 'sevk-koli' && !islemVarMi(kullanici, 'sevkiyat.oku')) throw yetkiYok();
  const defterdeki = defterTuru(s.tur);
  const l = await OKUYUCULAR[s.tur](db, { ara: s.q || null, grup: s.grup ?? null, haric: s.basilmamis ? await basilmisIdler(db, defterdeki) : [] }, kullanici);
  const basimlar = await sonBasimlar(db, defterdeki, l.satirlar.map((x) => x.id));
  return { ...l, satirlar: l.satirlar.map((x) => ({ ...x, basim: basimlar.get(x.id) ?? null, engel: x.engel ?? null })) };
}

const OKUYUCULAR: Record<SecilebilirTur, (db: Db, s: Suzgec, kullanici: Kullanici) => Promise<Liste>> = {
  raf: async (db, s) => {
    const bolumler = await bolumAdlari(db);
    return bellekte((await raflar(db)).filter((r) => r.aktif).map((r) => ({ id: r.id, baslik: r.kod, ayrinti: r.ad === r.kod ? '' : r.ad, grup: bolumler.get(r.salonId) ?? null })), s);
  },
  istasyon: async (db, s) => {
    const istasyonlar = new Map((await aktifIstasyonlar(db)).map((i) => [i.id, i]));
    const merkezler = new Map((await isMerkezleri(db, { pasiflerDahil: true })).map((m) => [m.id, m.ad]));
    return bellekte((await etiketIstasyonYerleri(db)).flatMap(({ istasyonId, kod }) => {
      const i = istasyonlar.get(istasyonId);
      return i === undefined ? [] : [{ id: i.id, baslik: kod, ayrinti: i.ad, grup: merkezler.get(i.isMerkeziId) ?? null }];
    }), s);
  },
  konum: async (db, s) => {
    const l = await etiketYerleri(db, { desen: s.ara === null ? null : icindeDeseni(s.ara), depo: s.grup, haric: s.haric, sinir: EN_COK_KAYIT });
    return { satirlar: l.satirlar.map((k) => ({ id: k.id, baslik: k.kod, ayrinti: k.ad ?? (k.rafGozu ? 'Raf gözü' : ''), grup: k.depo })), toplam: l.toplam, gruplar: l.depolar };
  },
  malzeme: async (db, s) => {
    // Hizmet kartı rafta durmaz, etiketi yoktur.
    const turler = (await aktifMalzemeTurleri(db)).filter((t) => t !== 'hizmet');
    const secilen = turler.filter((t) => s.grup === null || MALZEME_TURU[t] === s.grup);
    const l = secilen.length === 0 ? null : await malzemeAra(db, { metin: s.ara, turler: secilen, yalnizAktif: true, haric: s.haric, sayfa: 1, sayfaBoyu: EN_COK_KAYIT });
    return {
      satirlar: (l?.satirlar ?? []).map((m) => ({ id: m.id, baslik: m.kod, ayrinti: m.ad ?? '', grup: MALZEME_TURU[m.tur as KatalogTuru] })),
      toplam: l?.toplam ?? 0, gruplar: sirali(turler.map((t) => MALZEME_TURU[t])),
    };
  },
  lot: async (db, s) => {
    const l = await etiketLotlari(db, {
      desen: s.ara === null ? null : icindeDeseni(s.ara), depo: s.grup, haric: s.haric, sinir: EN_COK_KAYIT, malzemeIdler: s.ara === null ? [] : await adiUyanlar(db, s.ara),
    });
    const malzemeler = await malzemeOzetleri(db, [...new Set(l.satirlar.map((x) => x.malzemeId))]);
    return {
      satirlar: l.satirlar.map((x) => {
        const m = malzemeler.get(x.malzemeId);
        // Birden çok kâğıt çıkacaksa satır bunu basmadan önce söyler.
        const yer = x.etiketSayisi === 1 ? x.konumKod : `${x.yerSayisi === 1 ? x.konumKod : `${String(x.yerSayisi)} yerde`}, ${String(x.etiketSayisi)} etiket`;
        return { id: x.id, baslik: x.lotNo, ayrinti: [m?.kod, m?.ad, yer].filter(Boolean).join(' · '), grup: x.depolar.join(', ') };
      }),
      toplam: l.toplam, gruplar: l.depolar,
    };
  },
  'malzeme-karti': async (db, s, kullanici) => {
    const kaynak = await etiketUretimLotuKaynaklari(db);
    const gorunen = await gorunenEmirler(db, kullanici, [...new Set(kaynak.map((k) => k.uretimEmriId))]);
    if (gorunen.size === 0) return { satirlar: [], toplam: 0, gruplar: [] };
    const emirler = [...gorunen.keys()];
    const yerler = await etiketUretimLotuYerleri(db, emirler);
    const istasyonlar = await istasyonAdlari(db, yerler.istasyonlar);
    const aranan = s.ara === null ? null : aramaSade(s.ara);
    const l = await etiketUretimLotlari(db, {
      emirler, haric: s.haric, sinir: EN_COK_KAYIT,
      ara: aranan === null ? null : {
        desen: icindeDeseni(s.ara!), emirIdler: [...gorunen].filter(([, no]) => aramaSade(no).includes(aranan)).map(([id]) => id),
        malzemeIdler: await uyanMalzemeler(db, kaynak.map((k) => k.malzemeId), aranan),
      },
      yer: s.grup === null ? null : { depo: s.grup, istasyonIdler: [...istasyonlar].filter(([, ad]) => ad === s.grup).map(([id]) => id) },
    });
    const malzemeler = await malzemeOzetleri(db, [...new Set(l.satirlar.map((x) => x.malzemeId))]);
    const engeller = await malzemeKartiEngelleri(db, l.satirlar.map((x) => x.id));
    return {
      satirlar: l.satirlar.map((x) => {
        const m = malzemeler.get(x.malzemeId);
        const engel = engeller.get(x.id);
        return {
          id: x.id, baslik: x.lotNo, ayrinti: [m?.kod, m?.ad, gorunen.get(x.uretimEmriId)].filter(Boolean).join(' · '),
          grup: sirali([...x.istasyonlar.map((i) => istasyonlar.get(i) ?? `#${String(i)}`), ...x.depolar]).join(', ') || null,
          ...(engel === undefined ? {} : { engel: `${engel.no} ${engel.neden}.` }),
        };
      }),
      toplam: l.toplam, gruplar: sirali([...istasyonlar.values(), ...yerler.depolar]),
    };
  },
  'hatali-parca': async (db, s, kullanici) => {
    const secilen = s.grup === null ? null : HATALI_KARARLARI.find((k) => hataliKararAdi(k) === s.grup);
    const l = await etiketHatalilari(db, kullanici, {
      // Bilinmeyen karar adı hiçbir kayda uymaz.
      desen: s.ara === null ? null : icindeDeseni(s.ara), karar: s.grup === null ? null : secilen === undefined ? '' : secilen ?? 'bekliyor', haric: s.haric, sinir: EN_COK_KAYIT,
    });
    return {
      satirlar: l.satirlar.map((h) => {
        const { id, baslik } = hataliAdayi(h);
        return { id, baslik, ayrinti: [h.uretimEmri.parca, `${String(h.adet)} adet`, h.hurdaNedeni.ad].filter(Boolean).join(' · '), grup: hataliKararAdi(h.karar) };
      }),
      toplam: l.toplam, gruplar: HATALI_KARARLARI.filter((k) => l.kararlar.includes(k)).map(hataliKararAdi),
    };
  },
  'sevk-koli': async (db, s) => {
    const kalemler = await etiketKolileri(db);
    const nolar = await emirNolari(db, [...new Set(kalemler.flatMap((k) => (k.uretimEmriId === null ? [] : [k.uretimEmriId])))]);
    const malzemeler = await malzemeOzetleri(db, [...new Set(kalemler.flatMap((k) => (k.malzemeNo === null ? [] : [k.malzemeNo])))]);
    return bellekte(kalemler.map((k) => {
      const m = k.malzemeNo === null ? undefined : malzemeler.get(k.malzemeNo);
      const emirNo = k.uretimEmriId === null ? undefined : nolar.get(k.uretimEmriId);
      return {
        id: k.kalemId, baslik: [k.firmaAdi, emirNo ?? k.belgeNo].filter(Boolean).join(' ') || `Kalem ${String(k.kalemId)}`,
        ayrinti: [m?.kod, m?.ad ?? k.aciklama, emirNo === undefined ? null : k.belgeNo, k.tarih?.split('-').reverse().join('.')].filter(Boolean).join(' · '), grup: k.firmaAdi,
      };
    }), s, null);
  },
};
const HATALI_KARARLARI = [null, 'rework', 'hurda', 'red'] as const;

const MALZEME_TURU: Record<KatalogTuru, string> = { hammadde: 'Hammadde', yarimamul: 'Yarı mamul', mamul: 'Mamul', sarf: 'Sarf', demirbas: 'Demirbaş', ticari_mal: 'Ticari mal', hizmet: 'Hizmet' };
const sirali = (l: readonly string[]): string[] => [...new Set(l)].sort((a, b) => a.localeCompare(b, 'tr'));

const numaraSirasi = (a: Satir, b: Satir): number => a.baslik.localeCompare(b.baslik, 'tr', { numeric: true });
// Hepsi okunur, süzgeç burada uygulanır; sirala null ise kaynağın sırası durur.
function bellekte(hepsi: readonly Satir[], s: Suzgec, sirala: ((a: Satir, b: Satir) => number) | null = numaraSirasi): Liste {
  const haric = new Set(s.haric);
  const aranan = s.ara === null ? '' : aramaSade(s.ara);
  const uyan = hepsi.filter((x) => !haric.has(x.id) && (s.grup === null || x.grup === s.grup) && (aramaSade(x.baslik).includes(aranan) || aramaSade(x.ayrinti).includes(aranan)));
  return {
    satirlar: (sirala === null ? uyan : uyan.sort(sirala)).slice(0, EN_COK_KAYIT),
    toplam: uyan.length, gruplar: sirali(hepsi.flatMap((x) => (x.grup === null ? [] : [x.grup]))),
  };
}

// Lot numarası stokta, malzemenin adı malzemelerdedir: stokta lotu duran kartlardan kodu ya da adı uyanlar.
const adiUyanlar = async (db: Db, ara: string): Promise<number[]> => uyanMalzemeler(db, await etiketLotMalzemeleri(db), aramaSade(ara));
async function uyanMalzemeler(db: Db, idler: readonly number[], aranan: string): Promise<number[]> {
  return [...await malzemeOzetleri(db, [...new Set(idler)])].filter(([, m]) => aramaSade(m.kod).includes(aranan) || aramaSade(m.ad ?? '').includes(aranan)).map(([id]) => id);
}
