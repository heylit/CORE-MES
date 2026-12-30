// 5657: üretim emrinin planlanan bitişi tek yerde hesaplanır; emir listesi, emir sayfası, haftalık rapor, sipariş akışı ve Arkon buradan okur.
// Açık işi olan emirde sayı Kokpit'inkidir (emrinBitisi). Yetki denetlemez; çağıran korur.
import type { Db } from '#cekirdek/db.ts';
import { girdisiEksikRevizyonlar } from '../rota/disari.ts';
import { emirDurumlari, emirlerinIsEmriIdleri, ustKaydinPartileri } from '../uretim-emirleri/disari.ts';
import { birlesikBitis, emrinPlanBitisi, type EmirBitisi } from './emir-bitisi-kurallar.ts';
import { hedefMotorAyari } from './motor-ayari.ts';
import { canliIsBitisleri, donusKayitlari, emirDonusleri, emirSonlariOku, istekBellegi, okumaBellegiyle, planlanacakIsler } from './servis.ts';
import { ayarOku, canliYerlesimleri } from './sorgular.ts';

export interface EmirPlanBitisi {
  bitis: string | null;
  // Bitiş bilinmese de planda yeri olan işlerin en geçi: "termin sonrası" işareti bundan okunur.
  enAz: string | null;
  // Planda yeri olmayan adım sayısı.
  eksikAdim: number;
  donusBilinmiyor: boolean;
  // Emrin sonundaki açık dış işlerin dönüşü; bilinmiyorsa null.
  donusler?: { isEmriId: number; donus: string | null }[];
}
interface AcikEmirler { bitisler: ReadonlyMap<number, EmirBitisi>; donusler: ReadonlyMap<number, { isEmriId: number; donus: string | null }[]> }

const iso = (t: number | null): string | null => (t === null ? null : new Date(t).toISOString());

// Plana giren bütün emirler birlikte hesaplanır: okuma sayısı istenen emir sayısından bağımsızdır, istek içinde bir kez yapılır.
const acikEmirler = (db: Db): Promise<AcikEmirler> => istekBellegi(db, 'emir-plan-bitisleri', async () => {
  const taslakDahil = (await ayarOku(db, null)).taslakEmirler;
  const acik = await planlanacakIsler(db, { taslakDahil }), tumSonlar = await emirSonlariOku(db, taslakDahil);
  const eksikRevizyon = await girdisiEksikRevizyonlar(db, [...acik, ...tumSonlar].map((i) => i.kaynakRotaRevizyonId));
  const girer = (x: { kaynakRotaRevizyonId: number }): boolean => !eksikRevizyon.get(x.kaynakRotaRevizyonId);
  const sonlar = tumSonlar.filter(girer), bitisler = await canliIsBitisleri(db, acik);
  const girmeyen = new Set([...acik, ...tumSonlar].filter((x) => !girer(x)).map((x) => x.uretimEmriId));
  const g = sonlar.length === 0 ? null : { kayitlar: await donusKayitlari(db, null), fasonGun: (await hedefMotorAyari(db, null)).degerler.fasonGun };
  const simdi = Date.now(), donusu = (l: typeof sonlar) => (g === null ? new Map<number, number | null>() : emirDonusleri({ sonlar: l, ...g }, (id) => bitisler.get(id) ?? null, simdi));
  const donusler = donusu(sonlar), isDonusleri = new Map<number, { isEmriId: number; donus: string | null }[]>();
  for (const x of sonlar) isDonusleri.set(x.uretimEmriId, [...(isDonusleri.get(x.uretimEmriId) ?? []), { isEmriId: x.isEmriId, donus: iso(donusu([x]).get(x.uretimEmriId) ?? null) }]);
  const isleri = new Map<number, number[]>();
  for (const i of acik) isleri.set(i.uretimEmriId, [...(isleri.get(i.uretimEmriId) ?? []), i.id]);
  // Rota girdisi eksik emri plan yeniden kurmaz, Kokpit de satırını yazmaz: bitişi bilinmez. Canlıda duran yeri ise termin uyarısı için okunur.
  const bitisi = (id: number): EmirBitisi => {
    const x = emrinPlanBitisi(isleri.get(id) ?? [], bitisler, donusler.get(id));
    return girmeyen.has(id) ? { ...x, bitis: null } : x;
  };
  return {
    bitisler: new Map([...new Set([...isleri.keys(), ...donusler.keys(), ...girmeyen])].map((id) => [id, bitisi(id)])),
    donusler: isDonusleri,
  };
});

const BILINMIYOR: EmirBitisi = { bitis: null, enAz: null, eksikAdim: 0, donusBilinmiyor: false };

// Olmayan kimlik haritada yoktur. Taslak (plana alınmayan) ve iptal emirde her şey boştur.
export async function emirPlanBitisleri(db: Db, emirIdleri: readonly number[]): Promise<Map<number, EmirPlanBitisi>> {
  const sonuc = new Map<number, EmirBitisi>();
  const durumlar = await emirDurumlari(db, emirIdleri);
  if (durumlar.size === 0) return new Map();
  // Partilere dağıtılmış ana emrin işi partilerindedir; parti de dağıtılmış olabilir.
  const partileri = new Map<number, { id: number; durum: string }[]>();
  for (let sira = [...durumlar.keys()]; sira.length > 0;) {
    const yeni = [...await ustKaydinPartileri(db, sira)].filter(([id]) => !partileri.has(id));
    for (const [id, l] of yeni) { partileri.set(id, l); for (const p of l) durumlar.set(p.id, p.durum as never); }
    sira = yeni.flatMap(([, l]) => l.map((p) => p.id));
  }
  const kendi = [...durumlar].filter(([id, d]) => !partileri.has(id) && d !== 'iptal');
  const acik = kendi.some(([, d]) => d !== 'bitti') ? await acikEmirler(db) : { bitisler: new Map<number, EmirBitisi>(), donusler: new Map<number, never[]>() };
  // Planlanacak işi kalmamış emir: biten adımların plandaki en geç bitişi.
  const kalmayan = kendi.flatMap(([id, d]) => (d === 'taslak' || acik.bitisler.has(id) ? [] : [id]));
  const isleri = await emirlerinIsEmriIdleri(db, kalmayan);
  const yerleri = new Map((isleri.size === 0 ? [] : await canliYerlesimleri(db, [...isleri.values()].flat())).map((y) => [y.isEmriId, y.bitis.getTime()]));
  for (const [id] of kendi) sonuc.set(id, acik.bitisler.get(id) ?? BILINMIYOR);
  for (const id of kalmayan) {
    const l = (isleri.get(id) ?? []).flatMap((i) => (yerleri.has(i) ? [yerleri.get(i)!] : []));
    const son = l.length === 0 ? null : Math.max(...l);
    sonuc.set(id, { ...BILINMIYOR, bitis: son, enAz: son });
  }
  const ustun = (id: number): EmirBitisi => sonuc.get(id)
    ?? birlesikBitis((partileri.get(id) ?? []).filter((p) => p.durum !== 'iptal').map((p) => ({ bitti: p.durum === 'bitti', ...ustun(p.id) })));
  return new Map([...new Set(emirIdleri)].flatMap((id) => {
    if (!durumlar.has(id)) return [];
    const x = durumlar.get(id) === 'iptal' ? BILINMIYOR : ustun(id);
    const donusler = acik.donusler.get(id);
    return [[id, { ...x, bitis: iso(x.bitis), enAz: iso(x.enAz), ...(donusler === undefined ? {} : { donusler }) }] as const];
  }));
}

// Emirleri tek tek okuyan döngü (sipariş listesi) planı bir kez okur; döngüde yazma yoktur.
export const planOkumaBellegiyle = <T>(db: Db, is: () => Promise<T>): Promise<T> => okumaBellegiyle(db, is, true);
