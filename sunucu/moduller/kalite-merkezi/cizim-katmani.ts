import type { Db } from '#cekirdek/db.ts';
import type { KaynakKatman } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import { cizimdekiBalonlar } from './sorgular.ts';

// 4184-3 (karar b): kontrol planı balonları Çizim Merkezi'nde salt okunur katman olarak görünür; çizimi gören herkes görür
// (balonun ölçüsü resimde zaten yazılıdır). Resim başına bir katman; düzenleme Kalite Merkezi stüdyosundadır.
export async function cizimdekiBalonKatmanlari(db: Db, kok: { belgeId: number; ozet: string }): Promise<KaynakKatman[]> {
  const satirlar = await cizimdekiBalonlar(db, kok.belgeId, kok.ozet);
  const resimler = new Map<number, { ad: string; balonlar: KaynakKatman['balonlar'] }>();
  for (const b of satirlar) {
    const r = resimler.get(b.resimId) ?? { ad: b.resimAdi, balonlar: [] };
    r.balonlar.push({ sayfa: b.sayfa, no: b.no, x: b.x, y: b.y, kritik: b.kritik });
    resimler.set(b.resimId, r);
  }
  return [...resimler].map(([id, r]) => ({
    anahtar: `kalite-${String(id)}`, kaynak: 'kalite-merkezi', ad: 'Kontrol planı balonları',
    alt: `${String(r.balonlar.length)} balon`, ogeler: [], balonlar: r.balonlar,
  }));
}
