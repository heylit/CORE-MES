import type { Db } from '#cekirdek/db.ts';
import type { KademeKaynagi } from '#paylasilan/sozlesme/kademe-sabitleri.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { isGunuFarki } from '../bildirim/disari.ts';
import { resmiTatilGunleri } from '../ik/disari.ts';
import { kisilerinVerilenIslemleri } from '../kisiler/disari.ts';
import { type BeklemeKaydi, type SurenBekleme, beklemeKaydi, kararBeklemeKaydi, kaynagaGirerMi, surenBekleme } from './bekleme-kurallar.ts';
import { durduranKararlar } from './karar-bekleyen.ts';
import { durduranKararAdi } from './karar-bekleyen-kurallar.ts';
import * as sorgular from './sorgular.ts';

const gun = (an: string): string => tesisGunu(new Date(an));

// Beklemelerin başından bugüne iş günü (resmi tatil düşülür; motorla aynı sayım).
export async function isGunuSayaci(db: Db, anlar: readonly string[], simdi: Date = new Date()): Promise<{ fark: (bas: string, bit: string) => number; gecen: (an: string) => number }> {
  const bugun = tesisGunu(simdi);
  const tatiller = new Set((await resmiTatilGunleri(db, anlar.map(gun).sort()[0] ?? bugun, bugun)).map((t) => t.tarih));
  const fark = (bas: string, bit: string): number => isGunuFarki(bas, bit, tatiller);
  return { fark, gecen: (an) => Math.max(0, fark(gun(an), bugun)) };
}

// 3416-1 a: elle bekletilmiş açık emirlerin süren beklemesi.
export interface SurenBeklemeBilgisi { emirNo: string; bekleme: SurenBekleme; isGunu: number }
export async function surenBeklemeler(db: Db, emirIdleri: readonly number[] | null = null, simdi: Date = new Date()): Promise<Map<number, SurenBeklemeBilgisi>> {
  const sonuc = new Map<number, SurenBeklemeBilgisi>();
  if (emirIdleri !== null && emirIdleri.length === 0) return sonuc;
  const emirler = new Map<number, sorgular.AcikBekletmeOlayi[]>();
  for (const o of await sorgular.acikBekletmeOlaylari(db, emirIdleri)) emirler.set(o.uretimEmriId, [...(emirler.get(o.uretimEmriId) ?? []), o]);
  if (emirler.size === 0) return sonuc;
  const { fark, gecen } = await isGunuSayaci(db, [...emirler.values()].flatMap((l) => l.slice(0, 1).map((o) => o.zaman)), simdi);
  for (const [id, olaylar] of emirler) {
    const b = surenBekleme(olaylar, gun, fark);
    if (b !== null) sonuc.set(id, { emirNo: olaylar[0]?.emirNo ?? '', bekleme: b, isGunu: gecen(b.baslangicAni) });
  }
  return sonuc;
}

const kararVerenler = async (db: Db): Promise<number[]> =>
  [...await kisilerinVerilenIslemleri(db)].filter(([, islemler]) => islemler.includes('degisiklik-yonetimi.karar-ver')).map(([id]) => id);

// Kademeli uyarı okuyucusu: kablolama kaynak başına bağlar. Emir başına tek kayıt gelir: karar bekleyen emrin elle bekletmesi, karar
// verilene dek uyarmaz; sonra kendi başlangıcıyla sürer.
export const bekletmeKademeOkuyucusu = (kaynak: KademeKaynagi) => async (db: Db): Promise<BeklemeKaydi[]> => {
  const elle = await surenBeklemeler(db);
  const kararKaynagi = kaynagaGirerMi(kaynak, 'degisiklik');
  const emirler = kararKaynagi ? await sorgular.kararBekleyebilenEmirler(db) : [...elle].map(([id, b]) => ({ id, emirNo: b.emirNo }));
  const kararlar = await durduranKararlar(db, emirler.map((e) => e.id));
  const bekleyenler = emirler.flatMap((e) => { const d = kararlar.get(e.id); return d?.kararBekler === true ? [{ e, d }] : []; });
  const kararBekler = new Set(bekleyenler.map(({ e }) => e.id));
  const verenler = kararKaynagi && bekleyenler.length > 0 ? await kararVerenler(db) : [];
  return [
    ...[...elle].filter(([id, b]) => kaynagaGirerMi(kaynak, b.bekleme.neden) && !kararBekler.has(id)).map(([id, b]) => beklemeKaydi({ id, emirNo: b.emirNo }, b.bekleme, gun)),
    ...(kararKaynagi ? bekleyenler.map(({ e, d }) => kararBeklemeKaydi(e, { ...d, ad: durduranKararAdi(d) }, gun, verenler)) : []),
  ];
};
