import { type Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI, type BolmeLotGrubu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { adimdakiAdet, bolunmeAileleri, type BolmeLotSecimi, emirMalzemeIhtiyaci, emirNolari, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, gerekenPaylari, ihtiyacToplami, rezervePaylari } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { elleHamPaylastir, tamBolunenler } from './elle-payi.ts';
import { lotSecimi, partiPaylariniAyir } from './bolunen-lot.ts';
import { isPayiniDevret } from './pay.ts';
import { kullanilabilirRezervler } from './rezerv-emri.ts';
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
// Partilerin ilk adımlarında, kendi adetlerinin girdisi.
async function partilerinGirdisi(db: Db, partiler: DagitildiOlayi['partiler']): Promise<(r: { malzemeId: number; statuId: number | null }) => bigint[]> {
  const girdiler: { malzemeId: number; statuId: number | null; miktar: bigint }[][] = [];
  for (const p of partiler) {
    const ilk = (await uretimEmriOzeti(db, p.emirId))?.siradakiIsEmriId ?? null;
    girdiler.push(ilk === null ? [] : await adimGirdiPayi(db, p.emirId, ilk, await adimdakiAdet(db, ilk, p.adet)) ?? []);
  }
  return (r) => girdiler.map((l) => l.reduce((t, x) => (x.malzemeId === r.malzemeId && x.statuId === r.statuId ? t + x.miktar : t), 0n));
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
  const girdisi = ayrilanlar.some((r) => r.statuId !== null) ? await partilerinGirdisi(db, olay.partiler) : null;
  for (const r of ayrilanlar) {
    const toplam = binde(r.miktar) - fasonda(r);
    if (toplam <= 0n) continue;
    const anahtar = { malzemeId: r.malzemeId, statuId: r.statuId };
    if (binde(await sorgular.rezerveAzalt(db, { ...anahtar, uretimEmriId: olay.uretimEmriId, miktar: bindenMetin(toplam) })) !== toplam) throw cakisma(DAGITIM_REZERVE_DEGISTI);
    await sorgular.rezerveKaydiYaz(db, { ...anahtar, uretimEmriId: olay.uretimEmriId, tur: 'kaldir', miktar: bindenMetin(toplam), neden, kisiId: olay.kisiId });
    // 5010: elle verileni olan hammaddede parti, elle payından kalanı stoktan bekler; ayrılan da ona göre bölünür (toplam ihtiyacı aşmaz).
    const beklenen = r.statuId === null ? stokPaylari.get(r.malzemeId)?.map(Number) : undefined;
    const gereken = r.statuId === null || girdisi === null ? null : gerekenPaylari(toplam, girdisi(r));
    for (const [i, pay] of (gereken ?? rezervePaylari(toplam, beklenen?.some((x) => x > 0) === true ? beklenen : agirliklar, tamMi(r.malzemeId))).entries()) {
      if (pay > 0n) await partiyeAyir(db, olay, { ...anahtar, emirId: olay.partiler[i]!.emirId, miktar: pay, neden });
    }
  }
}
async function partiyeAyir(
  db: Db, g: { uretimEmriId: number; kisiId: number }, { emirId, miktar, neden, ...anahtar }: { malzemeId: number; statuId: number | null; emirId: number; miktar: bigint; neden: string },
): Promise<void> {
  await sorgular.rezerveArtir(db, { ...anahtar, uretimEmriId: emirId, miktar: bindenMetin(miktar) });
  await sorgular.rezerveKaydiYaz(db, { ...anahtar, uretimEmriId: emirId, tur: 'ayir', miktar: bindenMetin(miktar), neden, kisiId: g.kisiId });
  await isPayiniDevret(db, { ...anahtar, kaynakId: g.uretimEmriId, hedefId: emirId, miktar, neden: 'dagit', kisiId: g.kisiId });
}
// 5720: dağıtımda kararını beklediği için kimseye ayrılmamış parça onaylanınca süren partilere adet oranında ayrılır; yoksa aynı parçayı işleyen başka iş
// onu uyarısız alırdı. parca: onaylanan.
export async function onaylananiPartilereAyir(db: Db, g: { uretimEmriId: number; kisiId: number }, parca: { malzemeId: number; statuId: number | null; miktar: bigint }): Promise<void> {
  const { malzemeId, statuId } = parca, aile = statuId === null ? [] : await bolunmeAileleri(db, [g.uretimEmriId], true);
  const kollar: { emirId: number; adet: number }[] = [];
  // Yeniden dağıtılmış partinin parçasını kendi partileri sayar. Aile kimlik sırasıyladır: üst emir kolundan önce gelir.
  const altinda = new Set([g.uretimEmriId]);
  for (const x of aile) {
    if (x.ustId === null || !altinda.has(x.ustId) || x.iptal || x.ayrildigiEmirId !== null) continue;
    altinda.add(x.id);
    const e = await uretimEmriOzeti(db, x.id);
    if (e !== null && ACIK_EMIR_DURUMLARI.some((d) => d === e.durum)) kollar.push({ emirId: x.id, adet: e.adet });
  }
  if (statuId === null || kollar.length === 0) return;
  const girdisi = await partilerinGirdisi(db, kollar), partiler = kollar.filter((_, i) => girdisi({ malzemeId, statuId })[i]! > 0n);
  if (partiler.length === 0) return;
  await sorgular.rezerveKilidi(db, malzemeId);
  const uyeler = aile.map((x) => x.id), topla = (l: readonly bigint[]): bigint => l.reduce((t, x) => t + x, 0n);
  const duran = topla((await sorgular.emirlerinSatirNetleri(db, [malzemeId], uyeler)).flatMap((n) => (n.statuId === statuId ? [binde(n.net)] : [])));
  const ayrilan = topla((await kullanilabilirRezervler(db, (await sorgular.rezerveler(db, [malzemeId])).filter((r) => r.statuId === statuId && uyeler.includes(r.uretimEmriId)))).map((r) => binde(r.miktar)));
  const bosta = duran - ayrilan, miktar = bosta < parca.miktar ? bosta : parca.miktar;
  if (miktar <= 0n) return;
  const tamMi = await tamBolunenler(db, [g.uretimEmriId, ...partiler.map((p) => p.emirId)], [malzemeId]);
  const neden = `Kalite onayı, partilere: ${(await emirNolari(db, [g.uretimEmriId])).get(g.uretimEmriId) ?? String(g.uretimEmriId)}`;
  for (const [i, pay] of rezervePaylari(miktar, partiler.map((p) => p.adet), tamMi(malzemeId)).entries()) {
    if (pay > 0n) await partiyeAyir(db, g, { malzemeId, statuId, emirId: partiler[i]!.emirId, miktar: pay, neden });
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

