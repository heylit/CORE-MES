import type { Db } from '#cekirdek/db.ts';
import type { KaynakKatman } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';

// 4184-3: başka modülün kök üstündeki kayıtları (kalite balonu, toplantı işareti) salt okunur katman olarak verir. Merkez o modülleri
// ithal etmez (ADR 0006); kaynaklar sunucu/kablolama/belge-merkezi.ts'te kaydolur. Kişiye göre süzülmez: çizimi gören
// kaynaklı katmanların hepsini görür (4184-3 karar b).
export type KatmanKaynagiIslevi = (db: Db, kok: { belgeId: number; revizyonId: number; ozet: string }) => Promise<KaynakKatman[]>;

const kaynaklar: KatmanKaynagiIslevi[] = [];
export function katmanKaynagiKaydet(k: KatmanKaynagiIslevi): () => void {
  kaynaklar.push(k);
  return () => { const i = kaynaklar.indexOf(k); if (i >= 0) kaynaklar.splice(i, 1); };
}

export async function kaynakliKatmanlar(db: Db, kok: { belgeId: number; revizyonId: number; ozet: string }): Promise<KaynakKatman[]> {
  const sonuc: KaynakKatman[] = [];
  for (const k of kaynaklar) sonuc.push(...await k(db, kok));
  return sonuc;
}
