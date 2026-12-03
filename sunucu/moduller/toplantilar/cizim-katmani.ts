import type { Db } from '#cekirdek/db.ts';
import { isaretSemasi } from '#paylasilan/sozlesme/toplantilar.ts';
import type { KaynakKatman } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import { cizimdekiToplantiIsaretleri } from './sorgular.ts';

// Toplantıda çizime konan işaretler Çizim Merkezi'nde salt okunur katman olarak görünür. Çizimi gören herkes görür, toplantıya
// katılmamış olsa da (4184-3 karar b): çizimdeki işaret kökün parçasıdır. Toplantı başına bir katman.
export async function cizimdekiToplantiKatmanlari(db: Db, kok: { revizyonId: number }): Promise<KaynakKatman[]> {
  const satirlar = await cizimdekiToplantiIsaretleri(db, kok.revizyonId);
  const toplantilar = new Map<number, { baslik: string; ogeler: KaynakKatman['ogeler'] }>();
  for (const s of satirlar) {
    const okunan = isaretSemasi.safeParse(s.isaret);
    if (!okunan.success) continue;
    const t = toplantilar.get(s.toplantiId) ?? { baslik: s.baslik, ogeler: [] };
    t.ogeler.push({ sayfa: s.sayfa, oge: okunan.data });
    toplantilar.set(s.toplantiId, t);
  }
  return [...toplantilar].map(([id, t]) => ({
    anahtar: `toplanti-${String(id)}`, kaynak: 'toplanti', ad: t.baslik,
    alt: `${String(t.ogeler.length)} işaret`, ogeler: t.ogeler, balonlar: [],
  }));
}
