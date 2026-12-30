// 5594 dilim 2b: süren işin depodaki lotu başka işe verilirken işin eksileni ve düşecek ayrılanı.
import type { Db } from '#cekirdek/db.ts';
import { bindenMetin, lotuVerileninKalani } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { firmadakiHamlar } from './firmadaki-ham.ts';
import { korunanHam, lotHesabi, verilenIsLotu, type IsinDepoLotu, type Verilecek } from './kendi-lotu.ts';
import { emirNoDe, emirNoHaritasi } from './ortak.ts';
import { acikRezerveler, aileninStatusuzu } from './rezerve.ts';

type Verilen = Verilecek & { miktar: bigint };
type Kalan = { lot: IsinDepoLotu; aile: ReadonlySet<number>; ayrilanlar: ReadonlyMap<number, bigint> } & ReturnType<typeof lotuVerileninKalani>;

// Ayrılan hangi malzemenin karşılığı olduğunu söylemez: mal kabul, işin depodaki kendi lotunu da ayrılana sayar. Lotundan başka karşılığı,
// serbest toplamdan işin lotları, öteki işlerin ayrılanı ve korunan lotları çıkınca kalandır;
// alan işin bu lotla fazla kalan ayrılanı da ona açılır. Şartlı lot teslimle verilmez ama sarfa çıkar.
async function verilendenKalan(db: Db, v: Verilen): Promise<Kalan | null> {
  const lot = await verilenIsLotu(db, { ...v, sorulur: true, kalite: v.kalite === 'sartli' ? 'serbest' : v.kalite });
  if (lot === null || !lot.suren) return null;
  const h = await lotHesabi(db, v.malzemeId, [lot.uretimEmriId, v.uretimEmriId!]);
  if (h === null) return null;
  const is = h.isi(lot.uretimEmriId), aile = new Set(lot.aile), hesap = h.hesabi(is), alan = h.hesabi(h.isi(v.uretimEmriId!));
  const [ayrilanlar, firmada, korunan] = [await acikRezerveler(db, v.malzemeId, null), await firmadakiHamlar(db, [v.malzemeId]), await korunanHam(db, v.malzemeId, lot.uretimEmriId)];
  const firmadaOlmayan = new Map([...ayrilanlar].map(([e, m]) => { const f = firmada.isin(v.malzemeId, e); return [e, m > f ? m - f : 0n]; }));
  const baskaKarsilik = await aileninStatusuzu(db, v.malzemeId, lot.aile, firmadaOlmayan) - firmada.toplam(v.malzemeId) - korunan.toplam - hesap.lotta;
  return { lot, aile, ayrilanlar, ...lotuVerileninKalani({ ...hesap, gereken: h.ihtiyacta(is) ? hesap.gereken : null, baskaKarsilik, giden: v.miktar, alan }) };
}
// Süren işin bu veriş yüzünden eksik kalacağı miktar; ihtiyacından fazlası verilen iş eksik kalmaz.
export async function verilenLottanEksilen(db: Db, v: Verilen): Promise<Map<number, bigint>> {
  const k = await verilendenKalan(db, v);
  return k === null ? new Map() : new Map([[k.lot.uretimEmriId, k.eksilen]]);
}
// İşin ayrılanından karşılığı verilen lotla giden kısım düşer; düşmeseydi alan işe "başka emre ayrılmış" denirdi. Ayırma kilidi okumadan önce
// alınır: iki veriş aynı ayrılanı iki kez düşürmesin.
export async function lotuVerileninAyrilaniDus(db: Db, kisiId: number, v: Verilen): Promise<void> {
  await sorgular.rezerveKilidi(db, v.malzemeId);
  const k = await verilendenKalan(db, v);
  if (k === null || k.dusecek <= 0n) return;
  const alan = emirNoDe(await emirNoHaritasi(db, [v.uretimEmriId]), v.uretimEmriId) ?? String(v.uretimEmriId);
  let kalan = k.dusecek;
  // Önce lotun yazılı olduğu işin ayrılanı, sonra birlikte bölündüğü işlerinki.
  for (const uretimEmriId of [k.lot.uretimEmriId, ...[...k.aile].filter((e) => e !== k.lot.uretimEmriId).sort((a, b) => a - b)]) {
    const ayrilan = k.ayrilanlar.get(uretimEmriId) ?? 0n, dusen = ayrilan < kalan ? ayrilan : kalan;
    if (dusen <= 0n) continue;
    const kayit = { malzemeId: v.malzemeId, statuId: null, uretimEmriId, miktar: bindenMetin(dusen) };
    await sorgular.rezerveAzalt(db, kayit);
    await sorgular.rezerveKaydiYaz(db, { ...kayit, tur: 'kaldir', neden: `Malzemesi ${alan} işine verildi`, kisiId });
    kalan -= dusen;
  }
}
