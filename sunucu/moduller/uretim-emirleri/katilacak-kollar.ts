import type { Db } from '#cekirdek/db.ts';
import { kurulBekleyenler } from './hatali-kurul.ts';
import { dogrudanAltPartiler } from './is-emri-servis.ts';
import * as s from './sorgular.ts';
import type { KatilacakKol } from './toplam-kurallar.ts';

type AltPartiler = (emirId: number) => Promise<ReturnType<typeof dogrudanAltPartiler>>;

// 5381: emirlerin operasyonlarında katılacak açık kollar, neyi bekledikleriyle: emir → operasyon no → kollar. Tablo ile yazma aynı işlevi
// okur. Sorgu sayısı emir ve kol sayısıyla büyümez; altPartiler verilirse kol ağacı oradan gelir.
export async function katilacakKollar(db: Db, emirIdleri: readonly number[], altPartiler?: AltPartiler): Promise<Map<number, Map<number, KatilacakKol[]>>> {
  const agac = altPartiler === undefined ? await s.altPartilerGetir(db, emirIdleri) : null;
  const kollar: { emirId: number; opNo: number; id: number; adet: number }[] = [];
  for (const emirId of new Set(emirIdleri)) {
    const dogrudan = agac === null ? await altPartiler!(emirId) : dogrudanAltPartiler(agac, emirId);
    for (const p of dogrudan) if (p.birlesmeOpNo !== null) kollar.push({ emirId, opNo: p.birlesmeOpNo, id: p.id, adet: p.adet });
  }
  const sonuc = new Map<number, Map<number, KatilacakKol[]>>();
  if (kollar.length === 0) return sonuc;
  const kararlar = await s.hataliKolKararlari(db, kollar.map((k) => k.id));
  const kurulda = await kurulBekleyenler(db, kararlar.filter((k) => k.karar === null).map((k) => k.kayitId));
  // Kolun son kaydı geçerlidir: ikinci kez hatalı bulunan parçanın eski kararı bittiği yeri söylemez.
  const cinsi = new Map(kararlar.map((k): [number, KatilacakKol['cins']] => [k.kolId, k.karar === null ? (kurulda.has(k.kayitId) ? 'kurul' : 'karar') : k.karar === 'rework' ? 'rework' : 'kolda']));
  const emirNo = new Map((await s.emirNolariGetir(db, kollar.map((k) => k.id))).map((e) => [e.id, e.emirNo]));
  for (const k of kollar) {
    const oplar = sonuc.get(k.emirId) ?? new Map<number, KatilacakKol[]>();
    sonuc.set(k.emirId, oplar.set(k.opNo, [...oplar.get(k.opNo) ?? [], { emirNo: emirNo.get(k.id) ?? `#${String(k.id)}`, adet: k.adet, cins: cinsi.get(k.id) ?? 'planlama' }]));
  }
  return sonuc;
}
