import { type Db } from '#cekirdek/db.ts';
import type { BolmeLotGrubu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { type BolmeLotSecimi, emirMalzemeIhtiyaci, emirNolari, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, ihtiyacToplami, rezervePaylari } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { elleHamPaylastir, tamBolunenler } from './elle-payi.ts';
import { lotSecimi, partiPaylariniAyir } from './bolunen-lot.ts';
import { isPayiniDevret } from './pay.ts';
import { adimGirdiPayi, degismeyenParca } from './uretim.ts';

export const DAGITIM_REZERVE_DEGISTI = 'Emrin ayrılan malzemesi bu sırada değişti; dağıtımı yeniden deneyin.';

// Çalışan adımda dağıtılan emir saydığı parçaları kendisi bitirir: o adımdan geçmiş (işlenmiş hâldeki) parçanın ayrılanı onda kalır, yoksa sonraki
// adımı partiler bitene kadar "başka emre ayrılı" diye duruyordu. Partilere, ilk adımlarının girdisi olan hâl geçer. Döner: ayrılanı kalan mı?
async function anadaKalanlar(db: Db, ustKayit: boolean, parti: { emirId: number; adet: number } | undefined): Promise<(r: { malzemeId: number; statuId: number | null }) => boolean> {
  const ilk = ustKayit || parti === undefined ? null : (await uretimEmriOzeti(db, parti.emirId))?.siradakiIsEmriId ?? null;
  if (ilk === null || parti === undefined) return () => false;
  const girdiler = await adimGirdiPayi(db, parti.emirId, ilk, parti.adet) ?? [];
  const gecen = await degismeyenParca(db, { isEmriId: ilk, uretimEmriId: parti.emirId }, BigInt(parti.adet) * 1000n);
  if (gecen !== null) girdiler.push(gecen);
  return girdiler.length === 0 ? () => false : (r) => r.statuId !== null && !girdiler.some((g) => g.malzemeId === r.malzemeId && g.statuId === r.statuId);
}
// 5701: fasondaki parçanın ayrılanı, dönüşünü bekleyen ana işte kalır; partilere geçseydi istasyondakini aralarında yanlış bölerlerdi.
async function fasondakiler(db: Db, olay: DagitildiOlayi): Promise<(r: { malzemeId: number; statuId: number | null }) => bigint> {
  if (olay.fasonda === undefined) return () => 0n;
  const { isEmriId, adet } = olay.fasonda;
  const girdiler = await adimGirdiPayi(db, olay.uretimEmriId, isEmriId, adet) ?? [];
  const gecen = await degismeyenParca(db, { isEmriId, uretimEmriId: olay.uretimEmriId }, BigInt(adet) * 1000n);
  if (gecen !== null) girdiler.push(gecen);
  return (r) => girdiler.reduce((t, g) => (g.malzemeId === r.malzemeId && g.statuId === r.statuId ? t + g.miktar : t), 0n);
}
// 4282: emir partilere dağıtılınca ayrılanı partilere adet oranında geçer (ana emir, başlamış olsa da, hammadde ayrılanı tutmaz: sayılan
// adedinin malzemesi büyük ölçüde tüketilmiştir; Risk N1). Bekleme isteği (gelen malzemeyi bekleyen emir) her partiye kopyalanır, üst
// kayıtta kalmaz. Dağıtımla aynı işlemdedir; kayıt "Partilere dağıtıldı" nedeniyle yazılır.
interface DagitildiOlayi { uretimEmriId: number; ustKayit: boolean; fasonda?: { isEmriId: number; adet: number }; partiler: readonly { emirId: number; adet: number }[]; kisiId: number; lotlar?: readonly BolmeLotSecimi[]; oneriAl?: (g: BolmeLotGrubu[]) => void }
export async function emirDagitildiYansit(db: Db, olay: DagitildiOlayi): Promise<void> {
  await ayrilaniDagit(db, olay);
  await partiPaylariniAyir(db, { uretimEmriId: olay.uretimEmriId, kisiId: olay.kisiId, bolme: true, yeniler: olay.partiler.map((p) => p.emirId), ...lotSecimi(olay) });
}
async function ayrilaniDagit(db: Db, olay: DagitildiOlayi): Promise<void> {
  const bekliyordu = (await sorgular.rezerveIsteyenEmirler(db)).includes(olay.uretimEmriId);
  if (bekliyordu) {
    for (const p of olay.partiler) await sorgular.emirRezerveIstegiYaz(db, p.emirId, olay.kisiId);
    if (olay.ustKayit) await sorgular.emirRezerveIstegiSil(db, olay.uretimEmriId);
  }
  const stokPaylari = await elleHamPaylastir(db, { uretimEmriId: olay.uretimEmriId, bolunenler: olay.partiler, kisiId: olay.kisiId });
  // Risk d1: malzeme kilitleri (artan sırayla, ayırma ve kaldırmayla aynı kilit) alındıktan sonra satırlar yeniden okunur; kilit
  // beklenirken araya giren sarf ya da elle kaldırma paylaştırılan miktara girer.
  const malzemeler = [...new Set((await sorgular.emrinRezerveSatirlari(db, olay.uretimEmriId)).map((r) => r.malzemeId))].sort((a, b) => a - b);
  if (malzemeler.length === 0) return;
  const anada = await anadaKalanlar(db, olay.ustKayit, olay.partiler[0]), fasonda = await fasondakiler(db, olay);
  for (const m of malzemeler) await sorgular.rezerveKilidi(db, m);
  const ayrilanlar = (await sorgular.emrinRezerveSatirlari(db, olay.uretimEmriId)).filter((r) => !anada(r));
  const tamMi = await tamBolunenler(db, [olay.uretimEmriId, ...olay.partiler.map((p) => p.emirId)], malzemeler);
  const nolar = await emirNolari(db, [olay.uretimEmriId]);
  const neden = `Partilere dağıtıldı: ${nolar.get(olay.uretimEmriId) ?? String(olay.uretimEmriId)}`;
  const agirliklar = olay.partiler.map((p) => p.adet);
  for (const r of ayrilanlar) {
    const toplam = binde(r.miktar) - fasonda(r);
    if (toplam <= 0n) continue;
    const anahtar = { malzemeId: r.malzemeId, statuId: r.statuId };
    if (binde(await sorgular.rezerveAzalt(db, { ...anahtar, uretimEmriId: olay.uretimEmriId, miktar: bindenMetin(toplam) })) !== toplam) throw cakisma(DAGITIM_REZERVE_DEGISTI);
    await sorgular.rezerveKaydiYaz(db, { ...anahtar, uretimEmriId: olay.uretimEmriId, tur: 'kaldir', miktar: bindenMetin(toplam), neden, kisiId: olay.kisiId });
    // 5010: elle verileni olan hammaddede parti, elle payından kalanı stoktan bekler; ayrılan da ona göre bölünür (toplam ihtiyacı aşmaz).
    const beklenen = r.statuId === null ? stokPaylari.get(r.malzemeId)?.map(Number) : undefined;
    for (const [i, pay] of rezervePaylari(toplam, beklenen?.some((x) => x > 0) === true ? beklenen : agirliklar, tamMi(r.malzemeId)).entries()) {
      if (pay <= 0n) continue;
      const emirId = olay.partiler[i]!.emirId;
      await sorgular.rezerveArtir(db, { ...anahtar, uretimEmriId: emirId, miktar: bindenMetin(pay) });
      await sorgular.rezerveKaydiYaz(db, { ...anahtar, uretimEmriId: emirId, tur: 'ayir', miktar: bindenMetin(pay), neden, kisiId: olay.kisiId });
      await isPayiniDevret(db, { ...anahtar, kaynakId: olay.uretimEmriId, hedefId: emirId, miktar: pay, neden: 'dagit', kisiId: olay.kisiId });
    }
  }
}

// 4474: başlamamış emrin adedi azaldı. Malzeme başına ayrılan + net sarf yeni ihtiyacı aşıyorsa fark bırakılır: önce serbest (statüsüz)
// ayırmadan, sonra statülü ayırmalardan (statü sırasıyla); satır miktarı azalır, ayrılan tam ihtiyaç kadar kalır (Risk U2). Adet artınca
// hiçbir şey ayrılmaz (eksik görünür; bekleme isteği varsa mal kabul bugünkü kuralla ayırır). Değişimle aynı işlemdedir; stok bakiyesi değişmez.
export async function emirAdediDegistiYansit(db: Db, olay: { uretimEmriId: number; eskiAdet: number; yeniAdet: number; kisiId: number }): Promise<void> {
  if (olay.yeniAdet >= olay.eskiAdet) return;
  const malzemeler = [...new Set((await sorgular.emrinRezerveSatirlari(db, olay.uretimEmriId)).map((r) => r.malzemeId))].sort((a, b) => a - b);
  if (malzemeler.length === 0) return;
  for (const m of malzemeler) await sorgular.rezerveKilidi(db, m);
  const ihtiyac = ihtiyacToplami(((await emirMalzemeIhtiyaci(db, olay.uretimEmriId)) ?? []).map((x) => ({ malzemeId: x.malzemeNo, brut: x.brut })));
  const satirlar = await sorgular.emrinRezerveSatirlari(db, olay.uretimEmriId);
  const no = (await emirNolari(db, [olay.uretimEmriId])).get(olay.uretimEmriId) ?? String(olay.uretimEmriId);
  const neden = `Emir adedi azaldı: ${no} ${String(olay.eskiAdet)} -> ${String(olay.yeniAdet)}`;
  for (const m of malzemeler) {
    const kendi = satirlar.filter((r) => r.malzemeId === m).sort((a, b) => (a.statuId ?? 0) - (b.statuId ?? 0));
    const ayrilan = kendi.reduce((t, r) => t + binde(r.miktar), 0n);
    let fazla = ayrilan + binde(await sorgular.emrinNetSarfi(db, olay.uretimEmriId, m)) - (ihtiyac.get(m) ?? 0n);
    if (fazla > ayrilan) fazla = ayrilan;
    for (const r of kendi) {
      if (fazla <= 0n) break;
      const miktar = binde(r.miktar) < fazla ? binde(r.miktar) : fazla;
      const anahtar = { malzemeId: m, statuId: r.statuId, uretimEmriId: olay.uretimEmriId };
      await sorgular.rezerveAzalt(db, { ...anahtar, miktar: bindenMetin(miktar) });
      await sorgular.rezerveKaydiYaz(db, { ...anahtar, tur: 'kaldir', miktar: bindenMetin(miktar), neden, kisiId: olay.kisiId });
      await isPayiniDevret(db, { malzemeId: m, statuId: r.statuId, kaynakId: olay.uretimEmriId, hedefId: null, miktar, neden: 'adet', kisiId: olay.kisiId });
      fazla -= miktar;
    }
  }
}

