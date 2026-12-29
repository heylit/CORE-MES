import type { Db } from '#cekirdek/db.ts';
import { emirlerinKatildigi } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, yerindeCikanlariDus } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { AcikEtiketPayi } from '../sorgular.ts';

// Etiketin açık payı: teslime bağlanan sorguda, yerinde çıkan (5348) burada düşer. Eksinin kapanışı (eksi-kapat.ts) yerinde çıkanı düşmeden
// okur: hangi parçanın etiketli olduğu orada bilinmez, etiketli olabilecek parça lotsuz kalır.
async function yerindeCikanlarla(db: Db, etiketler: readonly AcikEtiketPayi[]): Promise<AcikEtiketPayi[]> {
  const aciklar = etiketler.filter((e) => binde(e.acik) > 0n);
  if (aciklar.length === 0) return [...etiketler];
  const hareketler: (sorgular.SatirHareketi & { konumId: number })[] = [];
  for (const konumId of new Set(aciklar.map((e) => e.konumId))) {
    const buradaki = aciklar.filter((e) => e.konumId === konumId);
    const l = await sorgular.serbestSatirHareketleri(db, konumId, [...new Set(buradaki.map((e) => e.malzemeId))], Math.min(...buradaki.map((e) => e.an)));
    hareketler.push(...l.map((c) => ({ ...c, konumId })));
  }
  if (hareketler.length === 0) return [...etiketler];
  // Katılmış kolun etiketi kolun emrinde kalır, parçayı katıldığı iş işler: ikisi de kök emre indirilir.
  const emirler = [...new Set([...aciklar.map((e) => e.uretimEmriId), ...hareketler.flatMap((c) => (c.emirId === null ? [] : [c.emirId]))])];
  const katildigi = await emirlerinKatildigi(db, emirler);
  const kok = (id: number): number => katildigi.get(id)?.emirId ?? id;
  const anahtar = (x: { konumId: number; malzemeId: number; partiId: number | null; statuId: number | null }) => [x.konumId, x.malzemeId, x.partiId, x.statuId].join(':');
  const kalan = new Map<number, Pick<AcikEtiketPayi, 'acik' | 'bekleyen'>>();
  for (const satir of new Set(aciklar.map(anahtar))) {
    const l = aciklar.filter((e) => anahtar(e) === satir).sort((a, b) => a.etiketId - b.etiketId)
      .map((e) => ({ etiketId: e.etiketId, emirId: kok(e.uretimEmriId), an: e.an, acik: binde(e.acik) }));
    const c = hareketler.filter((x) => anahtar(x) === satir).map((x) => ({ emirId: x.emirId === null ? null : kok(x.emirId), an: x.an, miktar: binde(x.miktar), karsi: x.karsi, donus: x.donus, kararaCikti: x.kararaCikti }));
    for (const e of yerindeCikanlariDus(l, c)) kalan.set(e.etiketId, { acik: bindenMetin(e.acik), ...(e.bekleyen > 0n ? { bekleyen: bindenMetin(e.bekleyen) } : {}) });
  }
  return etiketler.map((e) => ({ ...e, ...kalan.get(e.etiketId) }));
}

export const satirinAcikEtiketleri = async (db: Db, a: sorgular.UretimEtiketiAnahtari, kollar: readonly number[]): Promise<AcikEtiketPayi[]> =>
  yerindeCikanlarla(db, await sorgular.satirinAcikEtiketPaylari(db, a, kollar));
export const konumunAcikEtiketleri = async (db: Db, konumId: number): Promise<AcikEtiketPayi[]> => yerindeCikanlarla(db, await sorgular.konumunAcikEtiketPaylari(db, konumId));
