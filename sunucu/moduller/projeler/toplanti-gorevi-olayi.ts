import type { Db } from '#cekirdek/db.ts';
import * as sorgular from './sorgular.ts';

// Toplantı aksiyonundan açılan görev bitti ya da bitmişken yeniden açıldı: aksiyonun durumu görevi izler (4973). Olay görev yazmasıyla
// aynı işlemde verilir. Toplantılar bu modülü ithal eder; ters yöndeki bağ döngü olmasın diye `sunucu/kablolama/projeler.ts`'tedir.
export interface ToplantiGoreviOlayi {
  aksiyonId: number;
  bitti: boolean;
}
export type ToplantiGoreviDinleyicisi = (db: Db, olay: ToplantiGoreviOlayi) => Promise<void>;

const dinleyiciler: ToplantiGoreviDinleyicisi[] = [];
// Dönen işlev kaydı kaldırır (testler kendi dinleyicisini bırakır).
export function toplantiGoreviDinle(d: ToplantiGoreviDinleyicisi): () => void {
  dinleyiciler.push(d);
  return () => {
    const i = dinleyiciler.indexOf(d);
    if (i >= 0) dinleyiciler.splice(i, 1);
  };
}

// Yalnız bitti durumuna geçişte ve ondan çıkışta haber verilir; öteki geçişler aksiyonu etkilemez.
export async function toplantiGoreviBildir(db: Db, gorevId: number, eskiDurum: string, yeniDurum: string): Promise<void> {
  const bitti = yeniDurum === 'bitti';
  if ((eskiDurum === 'bitti') === bitti) return;
  const aksiyonId = await sorgular.gorevinToplantiAksiyonu(db, gorevId);
  if (aksiyonId === null) return;
  for (const d of [...dinleyiciler]) await d(db, { aksiyonId, bitti });
}
