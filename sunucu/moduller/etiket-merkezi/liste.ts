import type { Db } from '#cekirdek/db.ts';
import { aramaSade, icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import { EN_COK_KAYIT, type SecilebilirTur, type SecimKaydi, type SecimListesiCevabi, type SecimSorgusu } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import type { KatalogTuru } from '#paylasilan/sozlesme/malzemeler.ts';
import { bolumAdlari, raflar } from '../atolye/disari.ts';
import { aktifIstasyonlar, isMerkezleri } from '../istasyonlar/disari.ts';
import { aktifMalzemeTurleri, malzemeAra, malzemeOzetleri } from '../malzemeler/disari.ts';
import { etiketIstasyonYerleri, etiketLotlari, etiketLotMalzemeleri, etiketYerleri } from '../stok/disari.ts';
import { defterTuru } from './kurallar.ts';
import { basilmisIdler, sonBasimlar } from './sorgular.ts';

type Satir = Omit<SecimKaydi, 'basim'>;
interface Suzgec { ara: string | null; grup: string | null; haric: readonly number[] }
interface Liste { satirlar: Satir[]; toplam: number; gruplar: string[] }

// 5353: Seçerek bas. Türün etiketi basılabilen kayıtları sahibinden okunur; hiçbir şey basılmaz. Kapatılmış yer, raf, makine ve malzeme ile
// stoğu bitmiş lot listeye girmez: görünen her kayıt basılabilir.
export async function secimListesi(db: Db, s: SecimSorgusu): Promise<SecimListesiCevabi> {
  const defterdeki = defterTuru(s.tur);
  const l = await OKUYUCULAR[s.tur](db, { ara: s.q || null, grup: s.grup ?? null, haric: s.basilmamis ? await basilmisIdler(db, defterdeki) : [] });
  const basimlar = await sonBasimlar(db, defterdeki, l.satirlar.map((x) => x.id));
  return { ...l, satirlar: l.satirlar.map((x) => ({ ...x, basim: basimlar.get(x.id) ?? null })) };
}

const OKUYUCULAR: Record<SecilebilirTur, (db: Db, s: Suzgec) => Promise<Liste>> = {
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
};

const MALZEME_TURU: Record<KatalogTuru, string> = { hammadde: 'Hammadde', yarimamul: 'Yarı mamul', mamul: 'Mamul', sarf: 'Sarf', demirbas: 'Demirbaş', ticari_mal: 'Ticari mal', hizmet: 'Hizmet' };
const sirali = (l: readonly string[]): string[] => [...new Set(l)].sort((a, b) => a.localeCompare(b, 'tr'));

// Raf ve makine az sayıdadır: hepsi okunur, süzgeç burada uygulanır.
function bellekte(hepsi: readonly Satir[], s: Suzgec): Liste {
  const haric = new Set(s.haric);
  const aranan = s.ara === null ? '' : aramaSade(s.ara);
  const uyan = hepsi.filter((x) => !haric.has(x.id) && (s.grup === null || x.grup === s.grup) && (aramaSade(x.baslik).includes(aranan) || aramaSade(x.ayrinti).includes(aranan)));
  return {
    satirlar: uyan.sort((a, b) => a.baslik.localeCompare(b.baslik, 'tr', { numeric: true })).slice(0, EN_COK_KAYIT),
    toplam: uyan.length, gruplar: sirali(hepsi.flatMap((x) => (x.grup === null ? [] : [x.grup]))),
  };
}

// Lot numarası stokta, malzemenin adı malzemelerdedir: stokta lotu duran kartlardan kodu ya da adı uyanlar.
async function adiUyanlar(db: Db, ara: string): Promise<number[]> {
  const aranan = aramaSade(ara);
  return [...await malzemeOzetleri(db, await etiketLotMalzemeleri(db))].filter(([, m]) => aramaSade(m.kod).includes(aranan) || aramaSade(m.ad ?? '').includes(aranan)).map(([id]) => id);
}
