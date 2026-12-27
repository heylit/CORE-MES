import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { rastgeleUret } from '../tohum.ts';
import { durumOku } from './durum.ts';
import type { Durum, Emir, Is } from './durum.ts';
import { islemBul } from './islemler.ts';
import type { Istek } from './islemler.ts';
import type { KopyaVt } from './kopya.ts';
import { gonder, ortamAc } from './kosucu.ts';
import type { Ihlal, Ortam, Sinanan } from './kosucu.ts';
import { durumOzeti, ozetFarki } from './ozet.ts';
import { ureticiAc } from './uretici.ts';

// Beklenen sayı bilinmeden sınama: aynı iş iki yoldan yapılınca aynı kayda varılır, yapılıp geri alınan iş başlangıca döner.
export const KARSILASTIRMALAR = ['say-geri-say', 'hatali-ayir-iptal', 'bitir-geri-al', 'gonder-geri-cek', 'tek-tek-say', 'iki-sirayla-teslim'] as const;
export type Karsilastirma = (typeof KARSILASTIRMALAR)[number];
export const KARSILIK = 'KARŞILIK';

type Bag = { d: Durum; kimlik: (ad: string) => string; bugun: string };
// Bir komut, o andaki kayda bakarak kurulur; null ise yapılacak kayıt yoktur.
type Komut = (b: Bag) => Istek | null;
interface Yollar { ilk: Komut[]; ikinci: Komut[] }

const kur = (ad: string, b: Bag, secim: number[] = [0, 0, 0, 0]): Istek | null => islemBul(ad).istek(b, secim);
const adimda = (d: Durum, isId: number): Durum => ({ ...d, emirler: d.emirler.flatMap((e): Emir[] => (e.isler.some((i) => i.id === isId) ? [{ ...e, isler: e.isler.filter((i) => i.sira <= (e.isler.find((x) => x.id === isId)?.sira ?? 0)).map((i): Is => (i.id === isId ? i : { ...i, durum: 'tamam' })) }] : [{ ...e, durum: 'iptal' }])) });
const say = (isId: number, delta: number): Komut => (b) => {
  const i = kur('hurda-say', { ...b, d: adimda(b.d, isId) }) ?? kur('bitir', { ...b, d: adimda(b.d, isId) });
  const satir = (i?.govde as { satirlar?: Record<string, unknown>[] } | undefined)?.satirlar?.[0];
  return i === null || satir === undefined ? null : { ...i, yol: '/api/arkon/kayitlar/counts/ekle', govde: { satirlar: [{ cid: b.kimlik('sayim'), pkgId: satir['pkgId'], machine: satir['machine'], kind: 'good', delta }], kaynak: 'y1' } };
};

// Deneyin kaydı önceki rastgele diziden gelir; uygun kayıt yoksa deney denenmedi yazılır.
function yollar(tur: Karsilastirma, d: Durum, sec: (n: number) => number): Yollar | null {
  const calisan = d.emirler.filter((e) => e.durum !== 'iptal').flatMap((e) => e.isler.filter((i) => i.durum === 'calisiyor' && i.fasonFirmaId === null).map((i) => ({ e, i })));
  const bos = calisan.filter(({ e, i }) => {
    const gelen = i.opNo === 10 ? e.adet : e.isler.filter((x) => x.sira < i.sira).at(-1)?.saglam ?? 0;
    return Math.min(e.adet, gelen) - i.islenen >= 2;
  });
  const isId = bos[sec(bos.length)]?.i.id;
  const yolda = new Set(d.yoldakiler.map((t) => t.id));
  const hatali = new Set(d.hatalilar.map((h) => h.id));
  switch (tur) {
    case 'say-geri-say': return isId === undefined ? null : { ilk: [say(isId, 2), say(isId, -2)], ikinci: [] };
    case 'tek-tek-say': return isId === undefined ? null : { ilk: [say(isId, 1), say(isId, 1)], ikinci: [say(isId, 2)] };
    case 'hatali-ayir-iptal': return isId === undefined ? null : { ilk: [(b) => kur('hatali-ayir', { ...b, d: adimda(b.d, isId) }), (b) => kur('hatali-iptal', { ...b, d: { ...b.d, hatalilar: b.d.hatalilar.filter((h) => !hatali.has(h.id)) } })], ikinci: [] };
    case 'bitir-geri-al': {
      const x = calisan[sec(calisan.length)]?.i.id;
      return x === undefined ? null : { ilk: [(b) => kur('bitir', { ...b, d: adimda(b.d, x) }), (b) => kur('bitisi-geri-al', { ...b, d: { ...b.d, emirler: b.d.emirler.map((e) => ({ ...e, isler: e.isler.filter((i) => i.id === x) })) } })], ikinci: [] };
    }
    case 'gonder-geri-cek': {
      const s = [sec(1000), sec(1000), sec(1000), sec(1000)];
      return kur('teslim-gonder', { d, kimlik: (x) => x, bugun: '' }, s) === null ? null
        : { ilk: [(b) => kur('teslim-gonder', b, s), (b) => kur('teslim-geri-cek', { ...b, d: { ...b.d, yoldakiler: b.d.yoldakiler.filter((t) => !yolda.has(t.id)) } })], ikinci: [] };
    }
    case 'iki-sirayla-teslim': {
      const [x, y] = d.yoldakiler.map((t) => t.id);
      if (x === undefined || y === undefined) return null;
      const al = (id: number): Komut => (b) => kur('teslim-al', { ...b, d: { ...b.d, yoldakiler: b.d.yoldakiler.filter((t) => t.id === id) } });
      return { ilk: [al(x), al(y)], ikinci: [al(y), al(x)] };
    }
  }
}

// Geri alınan sayımın hammaddesi emre ayrılı döner; önce ayrılmamış olsa da bu bir kayıp değil, ürünün seçimidir.
// Hatalı kaydı geri alınınca açılan kol silinmez, iptal görünür ve adımları bekler kalır (4637 D6); yalnız iptal olmuş, hiç sayılmamış yeni kol beklenir.
export function beklenenFark(tur: Karsilastirma, f: { yer: string; beklenen: string; gelen: string }, sonra: Readonly<Record<string, string>>): boolean {
  if (/^rezerve .*, hammadde$/.test(f.yer)) return true;
  const kol = /^emir \d+ kolu \d+/.exec(f.yer)?.[0];
  if (tur !== 'hatali-ayir-iptal' || kol === undefined || f.beklenen !== 'yok' || sonra[kol]?.endsWith(' adet, iptal') !== true) return false;
  return f.yer === kol || f.gelen === 'bekliyor, sağlam 0, firmada 0';
}

export interface KarsilikSonucu { tur: Karsilastirma; tohum: number; ihlaller: Ihlal[]; iz: string[]; denenmedi: string | null; sureMs: number }

// Kayıt bulunana kadar dizi uzar; iki yol aynı tohumla, ayrı temiz kopyalarda aynı noktaya gelir.
async function yoluKos(o: Ortam, a: { tur: Karsilastirma; tohum: number }, yol: keyof Yollar, iz: string[]): Promise<Record<string, string> | string> {
  const r = rastgeleUret(a.tohum ^ 0x2c1b3c6d);
  const uretici = ureticiAc(a.tohum);
  const bugun = tesisGunu(Date.now());
  let sira = 0;
  const kimlik = (ad: string): string => `bnz-${ad}-${String(sira += 1)}`;
  const enAz = r.aralik(8, 20);
  for (let i = 0; i < 50; i += 1) {
    const d = await durumOku(o.vt);
    const y = i < enAz ? null : yollar(a.tur, d, (n) => (n <= 0 ? 0 : r.aralik(0, n - 1)));
    if (y !== null) {
      for (const k of y[yol]) {
        const istek = k({ d: await durumOku(o.vt), kimlik, bugun });
        if (istek === null) return 'karşı işlemin kaydı bulunamadı';
        const c = await gonder(o.istemci, istek);
        iz.push(`${yol} ${istek.yol} ${c.sonuc} ${c.ileti}`.trim());
        if (c.sonuc !== 'kabul') return `işlem kabul edilmedi: ${c.ileti}`;
      }
      return durumOzeti(await durumOku(o.vt));
    }
    const x = uretici.sonraki({ d, kimlik, bugun });
    if (x === null) break;
    await gonder(o.istemci, x.istek);
  }
  return 'uygun kayıt oluşmadı';
}

export async function karsilikKos(a: { sinanan: Sinanan; kopya: KopyaVt; ad: string; tur: Karsilastirma; tohum: number }): Promise<KarsilikSonucu> {
  const bas = Date.now();
  const s: KarsilikSonucu = { tur: a.tur, tohum: a.tohum, ihlaller: [], iz: [], denenmedi: null, sureMs: 0 };
  const sonuc: Record<string, string>[] = [];
  for (const yol of ['ilk', 'ikinci'] as const) {
    const o = await ortamAc(a.sinanan, a.kopya, a.ad);
    try {
      const x = await yoluKos(o, a, yol, s.iz);
      if (typeof x === 'string') { s.denenmedi = x; break; }
      sonuc.push(x);
    } finally { await o.kapat(); }
  }
  const [ilk, ikinci] = sonuc;
  if (ilk !== undefined && ikinci !== undefined) s.ihlaller = ozetFarki(ikinci, ilk).filter((f) => !beklenenFark(a.tur, f, ilk)).map((f) => ({ kural: KARSILIK, yer: `${a.tur}, ${f.yer}`, beklenen: f.beklenen, gelen: f.gelen }));
  s.sureMs = Date.now() - bas;
  return s;
}
