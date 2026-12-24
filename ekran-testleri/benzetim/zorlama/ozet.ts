import type { Durum } from './durum.ts';

// Fabrikanın işe bakan özeti: kimlik, sürüm, lot ve kayıt sırası girmez. Aynı iş iki yoldan yapılınca ya da yapılıp geri alınınca bu özet aynı kalmalıdır.
export function durumOzeti(d: Durum): Record<string, string> {
  const s: Record<string, string> = {};
  const topla = new Map<string, number>();
  const ekle = (ad: string, n: number): void => { topla.set(ad, (topla.get(ad) ?? 0) + n); };
  const op = (statuId: number | null): string => (statuId === null ? 'hammadde' : `OP ${String(d.statuler.find((x) => x.id === statuId)?.opNo ?? statuId)}`);
  const emirAdi = (id: number | null): string => {
    const e = d.emirler.find((x) => x.id === id);
    if (e === undefined) return 'emirsiz';
    const kokler = d.emirler.filter((x) => x.ustId === null);
    const n = kokler.findIndex((x) => x.id === (e.ustId ?? e.id)) + 1;
    return e.ustId === null ? `emir ${String(n)}` : `emir ${String(n)} kolu ${String(d.emirler.filter((x) => x.ustId === e.ustId).indexOf(e) + 1)}`;
  };
  for (const e of d.emirler) {
    s[`${emirAdi(e.id)}`] = `${String(e.adet)} adet, ${e.durum}`;
    for (const i of e.isler) s[`${emirAdi(e.id)}, OP ${String(i.opNo)}${i.fasonFirmaId === null ? '' : ' fason'}`] = `${i.durum}, sağlam ${String(i.saglam)}, firmada ${String(i.giden)}`;
  }
  for (const b of d.bakiyeler) {
    ekle(`stok ${String(b.malzemeId)}, konum ${String(b.konumId)}, ${op(b.statuId)}, ${b.kalite}`, b.miktar);
    ekle(`yolda ${String(b.malzemeId)}, konum ${String(b.konumId)}, ${op(b.statuId)}`, b.yolda);
  }
  for (const r of d.rezerveler) ekle(`rezerve ${emirAdi(r.emirId)}, ${op(r.statuId)}`, r.miktar);
  ekle('karar bekleyen hatalı', d.hatalilar.reduce((t, h) => t + h.adet, 0));
  ekle('bekleyen sayım farkı', d.sayimFarklari.length);
  ekle('sevk bekleyen', d.bekleyenler.reduce((t, b) => t + b.adet, 0));
  for (const [ad, n] of topla) { const y = Math.round(n * 1000) / 1000; if (y !== 0) s[ad] = String(y); }
  return s;
}

export function ozetFarki(once: Record<string, string>, sonra: Record<string, string>): { yer: string; beklenen: string; gelen: string }[] {
  return [...new Set([...Object.keys(once), ...Object.keys(sonra)])].sort().filter((k) => once[k] !== sonra[k])
    .map((k) => ({ yer: k, beklenen: once[k] ?? 'yok', gelen: sonra[k] ?? 'yok' }));
}
