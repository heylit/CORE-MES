import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { hammaddeOnceIhlali, type HammaddeGirisi } from './elle-hareket-kurallar.ts';
import { elleEngel, elleEylemi } from './kural-gecisi.ts';

// 4924 D3 (kullanıcı 24.12): elle yazılan üretim emrin hammaddesinden önceyse giriş onayla geçer. Mal kabul stoktadır; okumayı kablolama.ts
// kaydeder. İzleyici girişten önce açılır: girişin tükettiği parti ancak stok yansıması yazılınca bellidir.
export type HammaddeOkumasi = (uretimEmriId: number, urunId: number) => Promise<readonly HammaddeGirisi[]>;
let cozucu: ((db: Db) => Promise<HammaddeOkumasi>) | null = null;
export function hammaddeGirisiCozucusuKaydet(c: ((db: Db) => Promise<HammaddeOkumasi>) | null): void { cozucu = c; }

// Dönen soru, girişin yazmaları bittikten sonra elle engel bağlamında çağrılır: Durdur'da hata atar, Uyarıyla geç'te engeli listeye ekler.
export async function hammaddeOnceSorusu(
  db: Db, emir: { id: number; urunId: number }, zaman: { baslangic: string | null; bitis: string | null },
): Promise<() => Promise<void>> {
  const oku = cozucu === null || (zaman.baslangic ?? zaman.bitis) === null ? null : await cozucu(db);
  return async () => {
    const metin = oku === null ? null : hammaddeOnceIhlali(zaman, await oku(emir.id, emir.urunId));
    if (metin === null) return;
    elleEylemi(db, 'sayim');
    await elleEngel(db, 'hammadde-once', 'hammadde-once', metin, cakisma(metin));
  };
}
