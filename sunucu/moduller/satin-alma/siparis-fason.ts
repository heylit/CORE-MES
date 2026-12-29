import type { Db } from '#cekirdek/db.ts';
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import type { AcilisCevabi, SiparisFasonu } from '#paylasilan/sozlesme/satin-alma.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { acikFasonAdimlari, fasondaAdet, fasonGidisFazlalari, fasonHareketleriGetir, fasonOzeti, fasonParcaHalleri, fasonYoluOku, isEmriOzetleri, type FasonHareketiSatiri } from '../uretim-emirleri/disari.ts';
import { fasonSeferleri } from './kurallar.ts';
import { fasonSiparisAdimlariOku, type FasonSiparisAdimi } from './sorgular.ts';

// 4708: siparişin fason gidiş ve dönüşleri. Hareketler üretim emirlerinindir; depodan çıkışı bekleyen adet sevkiyatta, dönüşün mal kabul
// numarası stoktadır. İkisi de satın almayı ithal eder; çözücüleri sunucu/kablolama/satin-alma.ts bağlar.
export type FasonCikisCozucusu = (db: Db, emirIdleri: readonly number[]) => Promise<readonly { hareketId: number; isEmriId: number; depoda: number; belgeNo: string | null }[]>;
export type FasonKabulCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<ReadonlyMap<number, string>>;
let cikisCozucu: FasonCikisCozucusu | null = null;
let kabulCozucu: FasonKabulCozucusu | null = null;
export function fasonCikisCozucusuKaydet(cozucu: FasonCikisCozucusu | null): void { cikisCozucu = cozucu; }
export function fasonKabulCozucusuKaydet(cozucu: FasonKabulCozucusu | null): void { kabulCozucu = cozucu; }

type Cikis = Awaited<ReturnType<FasonCikisCozucusu>>[number];
interface AdimDurumu { hareketler: FasonHareketiSatiri[]; cikislar: Cikis[]; acik: boolean; giden: number; donen: number; hurda: number; depoda: number; firmada: number; donmeyen: number }
interface AdimOkumasi { durum: Map<number, AdimDurumu>; ozetler: Awaited<ReturnType<typeof isEmriOzetleri>> }

function grupla<T extends { isEmriId: number }>(l: readonly T[]): Map<number, T[]> {
  const m = new Map<number, T[]>();
  for (const x of l) m.set(x.isEmriId, [...(m.get(x.isEmriId) ?? []), x]);
  return m;
}

async function adimlariOku(db: Db, isEmriIdleri: readonly number[]): Promise<AdimOkumasi> {
  const ozetler = await isEmriOzetleri(db, isEmriIdleri);
  const hareketler = grupla(await fasonHareketleriGetir(db, isEmriIdleri));
  const acik = new Set((await acikFasonAdimlari(db, isEmriIdleri)).map((x) => x.id));
  const emirler = [...new Set([...hareketler.keys()].flatMap((id) => { const o = ozetler.get(id); return o === undefined ? [] : [o.uretimEmriId]; }))];
  const cikislar = grupla(cikisCozucu === null || emirler.length === 0 ? [] : await cikisCozucu(db, emirler));
  return {
    ozetler,
    durum: new Map(isEmriIdleri.map((id) => {
      const h = hareketler.get(id) ?? [];
      const c = cikislar.get(id) ?? [];
      const { gonderilen: giden, donenSaglam: donen, donenHurda: hurda } = fasonOzeti(h);
      const depoda = c.reduce((t, x) => t + x.depoda, 0);
      const kalan = fasondaAdet({ gonderilen: giden, donen, hurda }, depoda);
      const acikMi = acik.has(id);
      return [id, { hareketler: h, cikislar: c, acik: acikMi, giden, donen, hurda, depoda, firmada: acikMi ? kalan : 0, donmeyen: acikMi ? 0 : kalan }];
    })),
  };
}

// 5455: hizmete giden parçanın statüsü ve durumu; gidişi yazılıp depodan çıkmamış adet firmada sayılmaz.
export async function hizmetParcaHalleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, FasonParcaHali>> {
  const emirler = [...new Set([...(await isEmriOzetleri(db, isEmriIdleri)).values()].map((o) => o.uretimEmriId))];
  const depoda = new Map<number, number>();
  for (const c of cikisCozucu === null || emirler.length === 0 ? [] : await cikisCozucu(db, emirler)) depoda.set(c.isEmriId, (depoda.get(c.isEmriId) ?? 0) + c.depoda);
  return fasonParcaHalleri(db, isEmriIdleri, depoda);
}

const siparisAnahtari = (a: Pick<FasonSiparisAdimi, 'talepId' | 'teklifId'>): string => `${a.talepId}:${a.teklifId}`;
function siparisle(adimlar: readonly FasonSiparisAdimi[]): Map<string, FasonSiparisAdimi[]> {
  const m = new Map<string, FasonSiparisAdimi[]>();
  for (const a of adimlar) m.set(siparisAnahtari(a), [...(m.get(siparisAnahtari(a)) ?? []), a]);
  return m;
}
const topla = (l: readonly AdimDurumu[], alan: 'giden' | 'donen' | 'hurda' | 'depoda' | 'firmada' | 'donmeyen'): number => l.reduce((t, x) => t + x[alan], 0);

export async function siparisFasonToplamlari(db: Db): Promise<NonNullable<AcilisCevabi['siparisFasonlari']>> {
  const adimlar = await fasonSiparisAdimlariOku(db, null);
  if (adimlar.length === 0) return [];
  const { durum } = await adimlariOku(db, [...new Set(adimlar.map((a) => a.isEmriId))]);
  return [...siparisle(adimlar).values()].map((l) => {
    const d = l.map((a) => durum.get(a.isEmriId)!);
    return {
      talepId: l[0]!.talepId, teklifId: l[0]!.teklifId, giden: topla(d, 'giden'), donen: topla(d, 'donen'), firmada: topla(d, 'firmada'),
      ortak: l.some((a) => a.siparisSayisi > 1),
    };
  });
}

// Bir talebin siparişleri, teklif kimliğiyle; fason adıma bağlı olmayan sipariş haritada yoktur.
export async function siparisFasonlari(db: Db, talepId: string): Promise<Map<string, SiparisFasonu>> {
  const adimlar = await fasonSiparisAdimlariOku(db, talepId);
  if (adimlar.length === 0) return new Map();
  const idler = [...new Set(adimlar.map((a) => a.isEmriId))];
  const { ozetler, durum } = await adimlariOku(db, idler);
  const kisiler = await kisiAdlari(db, [...new Set([...durum.values()].flatMap((d) => d.hareketler.map((h) => h.kisiId)))]);
  const gidisFazlalari = await fasonGidisFazlalari(db, idler);
  const kabuller = kabulCozucu === null ? new Map<number, string>() : await kabulCozucu(db, idler);
  const yollar = new Map<number, Awaited<ReturnType<typeof fasonYoluOku>>>();
  for (const id of idler) {
    const o = ozetler.get(id);
    if (o !== undefined) yollar.set(id, await fasonYoluOku(db, o.uretimEmriId, id));
  }
  const firmalar = await firmaAdlari(db, [...yollar.values()].flatMap((y) => (y.dogrudanSonrakiFirmaya && y.sonrakiFirmaId !== null ? [y.sonrakiFirmaId] : [])));
  const sonuc = new Map<string, SiparisFasonu>();
  for (const l of siparisle(adimlar).values()) {
    const d = l.map((a) => durum.get(a.isEmriId)!);
    const cikislar = new Map(d.flatMap((x) => x.cikislar.map((c) => [c.hareketId, c] as const)));
    const kayitlar = new Map(d.flatMap((x) => x.hareketler.map((h) => [`${h.kaynak}:${String(h.id)}`, h] as const)));
    sonuc.set(l[0]!.teklifId, {
      adimlar: l.map((a) => {
        const o = ozetler.get(a.isEmriId);
        const yol = yollar.get(a.isEmriId);
        const fazla = gidisFazlalari.get(a.isEmriId);
        const sonraki = yol?.sonrakiFirmaId == null ? undefined : firmalar.get(yol.sonrakiFirmaId);
        return {
          isEmriId: a.isEmriId, emirNo: o?.emirNo || null, opNo: o?.opNo ?? null, ad: o?.ad ?? null, acik: durum.get(a.isEmriId)!.acik, siparisSayisi: a.siparisSayisi,
          teslimYeri: yol?.dogrudanSonrakiFirmaya ? sonraki ?? 'Sonraki firma' : null, kaynaktaMuayene: yol?.konanAdim === 'kaynakta',
          ...(fazla === undefined ? {} : { gidisFazlasi: fazla }),
        };
      }),
      siparisAdedi: l.some((a) => a.siparisAdedi === null) ? null : l.reduce((t, a) => t + a.siparisAdedi!, 0),
      giden: topla(d, 'giden'), donen: topla(d, 'donen'), hurda: topla(d, 'hurda'), depoda: topla(d, 'depoda'), firmada: topla(d, 'firmada'), donmeyen: topla(d, 'donmeyen'),
      hareketler: fasonSeferleri([...kayitlar.values()], new Map([...cikislar].map(([id, c]) => [id, c.depoda]))).map((x) => {
        const h = kayitlar.get(`${x.kaynak}:${String(x.id)}`)!;
        return {
          anahtar: `${x.kaynak}:${String(x.id)}`, isEmriId: x.isEmriId, tarih: tesisGunu(Date.parse(h.zaman)), yon: x.yon, giden: x.giden, donen: x.donen, hurda: x.hurda,
          depoda: x.depoda, firmadaKalan: x.firmadaKalan, kisiAdi: kisiler.get(h.kisiId) ?? null, gerekce: h.gerekce,
          belgeNo: x.kaynak === 'aktarim' ? null : x.yon === 'donus' ? kabuller.get(x.id) ?? null : cikislar.get(x.id)?.belgeNo ?? null,
        };
      }),
    });
  }
  return sonuc;
}
