import assert from 'node:assert/strict';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami, type OrtamSecenegi } from './elle-payi-ortak.test.ts';

// 5058 testlerinin (hatali-parca-elle*.test.ts) ortak kurulumu; her dosya kendi veritabanıyla koşar. describe içinde bir kez çağrılır.
type Karar = 'red' | 'kabul' | 'sartli_kabul' | 'rework' | 'hurda';
export interface Ayrilan { kayit: number; kol: number; kolAcildi: boolean }
export function hataliElleOrtami(ad: string, secenek: OrtamSecenegi = {}) {
  const t = ellePayiOrtami(ad, secenek);
  const { o, kim, tx, istek, sayimYaz, basla, bitir, say, makineVer } = t;
  const hatali = async (e: number, adet: number): Promise<Ayrilan> => {
    const h = await istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean }>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    return { kayit: h.govde.kayitId, kol: h.govde.hedefEmir.id, kolAcildi: h.govde.kolAcildi };
  };
  const karar = (h: Ayrilan, k: Karar) => tx((db) => hataliKarariVer(db, kim('yonetici'), h.kayit, { karar: k, not: 'ORN not', ncrKimlik: null }));
  const bekleyen = async (e: number): Promise<number> => (await o().sahip.tek<{ n: number }>(
    "SELECT count(*)::int AS n FROM uretim_emirleri_is_emri i JOIN uretim_emri u ON u.id = i.uretim_emri_id WHERE i.uretim_emri_id = $1 AND i.durum = 'bekliyor' AND u.durum <> 'iptal'", [e]))!.n;
  const kalaniSay = async (e: number, adet: number): Promise<void> => { while (await bekleyen(e) > 0) await say(e, adet); };
  // Adım açılır, saglam sayılır, hatalılar ayrılır, adım biter.
  const hataliylaBitir = async (e: number, saglam: number, ...hatalilar: number[]): Promise<Ayrilan[]> => {
    await basla(e);
    if (saglam > 1) await sayimYaz(e, saglam - 1);
    const sonuc: Ayrilan[] = [];
    for (const n of hatalilar) sonuc.push(await hatali(e, n));
    await bitir(e);
    return sonuc;
  };
  async function hataliylaKolsuz(e: number, adet = 9): Promise<Ayrilan> {
    await makineVer(e);
    await tx((db) => emirBaslat(db, kim('operator'), e));
    return hatali(e, adet);
  }
  return { ...t, hatali, karar, kalaniSay, hataliylaBitir, hataliylaKolsuz };
}
