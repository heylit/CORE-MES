import { type Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirMalzemeIhtiyaci, emirNolari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, ihtiyacToplami, rezervePaylari } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

export const DAGITIM_REZERVE_DEGISTI = 'Emrin ayrılan malzemesi bu sırada değişti; dağıtımı yeniden deneyin.';

// 4282: emir partilere dağıtılınca ayrılanı bütünüyle partilere adet oranında geçer (ana emir, başlamış olsa da, ayrılan tutmaz: sayılan
// adedinin malzemesi büyük ölçüde tüketilmiştir; Risk N1). Bekleme isteği (gelen malzemeyi bekleyen emir) her partiye kopyalanır, üst
// kayıtta kalmaz. Dağıtımla aynı işlemdedir; kayıt "Partilere dağıtıldı" nedeniyle yazılır.
export async function emirDagitildiYansit(
  db: Db, olay: { uretimEmriId: number; ustKayit: boolean; partiler: readonly { emirId: number; adet: number }[]; kisiId: number },
): Promise<void> {
  const bekliyordu = (await sorgular.rezerveIsteyenEmirler(db)).includes(olay.uretimEmriId);
  if (bekliyordu) {
    for (const p of olay.partiler) await sorgular.emirRezerveIstegiYaz(db, p.emirId, olay.kisiId);
    if (olay.ustKayit) await sorgular.emirRezerveIstegiSil(db, olay.uretimEmriId);
  }
  // Risk d1: malzeme kilitleri (artan sırayla, ayırma ve kaldırmayla aynı kilit) alındıktan sonra satırlar yeniden okunur; kilit
  // beklenirken araya giren sarf ya da elle kaldırma paylaştırılan miktara girer.
  const malzemeler = [...new Set((await sorgular.emrinRezerveSatirlari(db, olay.uretimEmriId)).map((r) => r.malzemeId))].sort((a, b) => a - b);
  if (malzemeler.length === 0) return;
  for (const m of malzemeler) await sorgular.rezerveKilidi(db, m);
  const ayrilanlar = await sorgular.emrinRezerveSatirlari(db, olay.uretimEmriId);
  const birimler = await malzemeOzetleri(db, malzemeler);
  const nolar = await emirNolari(db, [olay.uretimEmriId]);
  const neden = `Partilere dağıtıldı: ${nolar.get(olay.uretimEmriId) ?? String(olay.uretimEmriId)}`;
  const agirliklar = olay.partiler.map((p) => p.adet);
  for (const r of ayrilanlar) {
    const tamSayi = birimler.get(r.malzemeId)?.birim?.toLocaleLowerCase('tr') === 'adet';
    const toplam = binde(r.miktar);
    const anahtar = { malzemeId: r.malzemeId, statuId: r.statuId };
    if (binde(await sorgular.rezerveAzalt(db, { ...anahtar, uretimEmriId: olay.uretimEmriId, miktar: r.miktar })) !== toplam) throw cakisma(DAGITIM_REZERVE_DEGISTI);
    await sorgular.rezerveKaydiYaz(db, { ...anahtar, uretimEmriId: olay.uretimEmriId, tur: 'kaldir', miktar: r.miktar, neden, kisiId: olay.kisiId });
    for (const [i, pay] of rezervePaylari(toplam, agirliklar, tamSayi).entries()) {
      if (pay <= 0n) continue;
      const emirId = olay.partiler[i]!.emirId;
      await sorgular.rezerveArtir(db, { ...anahtar, uretimEmriId: emirId, miktar: bindenMetin(pay) });
      await sorgular.rezerveKaydiYaz(db, { ...anahtar, uretimEmriId: emirId, tur: 'ayir', miktar: bindenMetin(pay), neden, kisiId: olay.kisiId });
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
      fazla -= miktar;
    }
  }
}

