import type { Db } from '#cekirdek/db.ts';
import { ALIM_KALEMLERI, type AlimKalemi } from '#paylasilan/sozlesme/finans.ts';
import { hucreler, onayliYillar } from '../yil-butcesi/sorgular.ts';
import { alimDagilimi } from './alim-dagilimi.ts';
import { baglananYili } from './kurallar.ts';
import { belgeGiderleri } from './servis.ts';
import { yilBelgeleri } from './sorgular.ts';

// Satın alma onayının okuduğu bütçe. Personel ve gelir hiç verilmez. Tutarlar TL kuruş; kuru bilinmeyen siparişte boş.
export interface AlimPayi { yil: number; birimNo: number | null; kalem: AlimKalemi | null; kurus: number | null }
export interface AlimButceleri { surumler: Map<number, number>; hucreler: AlimPayi[] }
const alimMi = (kalem: string | null): kalem is AlimKalemi | null => kalem === null || (ALIM_KALEMLERI as readonly string[]).includes(kalem);

// Alımın yılı beklenen teslimininkidir; o yılın onaylı bütçesi yoksa bu yıla bakılır, o da yoksa alım denetlenmez.
export function alimButceYili(x: Parameters<typeof baglananYili>[0], onayli: { has: (yil: number) => boolean }, bugun: string): number | null {
  const yil = baglananYili(x, bugun), buYil = Number(bugun.slice(0, 4));
  return onayli.has(yil) ? yil : onayli.has(buYil) ? buYil : null;
}

export async function alimButceleri(db: Db): Promise<AlimButceleri> {
  const yillar = await onayliYillar(db);
  const hepsi = [];
  for (const y of yillar) for (const h of await hucreler(db, y.id)) if (alimMi(h.kalem)) hepsi.push({ yil: y.yil, birimNo: h.birimNo, kalem: h.kalem, kurus: Math.round(Number(h.tutar) * 100) });
  return { surumler: new Map(yillar.map((y) => [y.yil, y.surumNo])), hucreler: hepsi };
}

// Yılların gerçekleşen gideri ve verilmiş siparişin faturalanmamış bölümü; gerçekleşme raporuyla aynı hesap. Faturası gecikmiş teslim de
// sayılır: parası harcanmıştır.
export async function alimKullanimi(db: Db, yillar: readonly number[], onayli: AlimButceleri['surumler'], bugun: string): Promise<AlimPayi[]> {
  const dagilim = await alimDagilimi(db, bugun);
  const giderler: AlimPayi[] = [];
  for (const yil of yillar) {
    for (const b of belgeGiderleri(await yilBelgeleri(db, yil), dagilim)) for (const p of b.paylar) if (alimMi(p.kalem)) giderler.push({ yil, birimNo: p.birimNo, kalem: p.kalem, kurus: p.kurus });
  }
  return [...giderler, ...dagilim.baglananlar.flatMap((x) => {
    const yil = alimButceYili(x, onayli, bugun);
    return yil === null || !yillar.includes(yil) || !alimMi(x.kalem) ? [] : [{ yil, birimNo: x.birimNo, kalem: x.kalem, kurus: x.tl }];
  })];
}
