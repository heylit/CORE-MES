import { type Db } from '#cekirdek/db.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirNolari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, rezervePaylari } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

// 4282: emir partilere dağıtılınca ayrılanı partilere (ve başlamış emirde ana emrin kalan payına) adet oranında geçer; bekleme isteği
// (gelen malzemeyi bekleyen emir) her partiye kopyalanır, üst kayıtta kalmaz. Dağıtımla aynı işlemdedir; kayıt "Partilere dağıtıldı" nedeniyle yazılır.
export async function emirDagitildiYansit(
  db: Db, olay: { uretimEmriId: number; anaPay: number; partiler: readonly { emirId: number; adet: number }[]; kisiId: number },
): Promise<void> {
  const bekliyordu = (await sorgular.rezerveIsteyenEmirler(db)).includes(olay.uretimEmriId);
  if (bekliyordu) {
    for (const p of olay.partiler) await sorgular.emirRezerveIstegiYaz(db, p.emirId, olay.kisiId);
    // Üst kayıt üretmez: gelen malzeme ona ayrılmasın.
    if (olay.anaPay === 0) await sorgular.emirRezerveIstegiSil(db, olay.uretimEmriId);
  }
  const ayrilanlar = await sorgular.emrinRezerveSatirlari(db, olay.uretimEmriId);
  if (ayrilanlar.length === 0) return;
  const birimler = await malzemeOzetleri(db, [...new Set(ayrilanlar.map((r) => r.malzemeId))]);
  const nolar = await emirNolari(db, [olay.uretimEmriId]);
  const neden = `Partilere dağıtıldı: ${nolar.get(olay.uretimEmriId) ?? String(olay.uretimEmriId)}`;
  const agirliklar = [olay.anaPay, ...olay.partiler.map((p) => p.adet)];
  for (const r of ayrilanlar) {
    await sorgular.rezerveKilidi(db, r.malzemeId);
    const tamSayi = birimler.get(r.malzemeId)?.birim?.toLocaleLowerCase('tr') === 'adet';
    const [anaPayi, ...partiPaylari] = rezervePaylari(binde(r.miktar), agirliklar, tamSayi);
    const giden = binde(r.miktar) - anaPayi!;
    if (giden <= 0n) continue;
    const anahtar = { malzemeId: r.malzemeId, statuId: r.statuId };
    await sorgular.rezerveAzalt(db, { ...anahtar, uretimEmriId: olay.uretimEmriId, miktar: bindenMetin(giden) });
    await sorgular.rezerveKaydiYaz(db, { ...anahtar, uretimEmriId: olay.uretimEmriId, tur: 'kaldir', miktar: bindenMetin(giden), neden, kisiId: olay.kisiId });
    for (const [i, p] of olay.partiler.entries()) {
      const pay = partiPaylari[i]!;
      if (pay <= 0n) continue;
      await sorgular.rezerveArtir(db, { ...anahtar, uretimEmriId: p.emirId, miktar: bindenMetin(pay) });
      await sorgular.rezerveKaydiYaz(db, { ...anahtar, uretimEmriId: p.emirId, tur: 'ayir', miktar: bindenMetin(pay), neden, kisiId: olay.kisiId });
    }
  }
}
