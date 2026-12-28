import assert from 'node:assert/strict';
import { before } from 'node:test';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5334 testlerinin (rework-fazla-hurda*.test.ts) ortak kurulumu. 9 parçanın hepsi ilk adımda hatalıdır: 3'ü kolda rework'e gider, 5'i kabul edilir,
// 1'i işin kendisinde rework'tedir. Bakışlar "yarı mamul/hammadde" kg'dır; işin adımlarında S sağlam, H hurda, K kol, B adımı bitirir.
export type Olay = ['S' | 'H' | 'KS' | 'KH', number] | ['B' | 'KB'];
export const ROTALAR = {
  duz: [{ op: 100, ham: '5' }, { op: 200 }, { op: 300 }],
  onculu: [{ op: 100, oncul: [], ham: '5' }, { op: 200, oncul: [100] }, { op: 300, oncul: [200] }],
  dalli: [{ op: 100, oncul: [], ham: '5' }, { op: 200, oncul: [], ham: '2' }, { op: 300, oncul: [100, 200] }],
};
export function fazlaHurdaOrtami(ad: string) {
  const t = hataliElleOrtami(ad);
  before(() => t.kanalSec('ret'));
  const karar = async (kayit: number, k: string, beklenenAdet: number, adet?: number): Promise<number | null> => {
    const r = await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kayit, {
      karar: k, not: 'ORN not', ncrKimlik: null, beklenenAdet, ...(adet === undefined ? {} : { adet }),
    } as Parameters<typeof hataliKarariVer>[3])) as unknown as { kalan?: { kayitId: number } | null };
    return r.kalan?.kayitId ?? null;
  };
  // elle: işe önceden verilen malzeme; ilkAdimSaglam: parçalar ilk adımdan sağlam geçer, ikinci adımda hatalı çıkar.
  async function kur(o: Parameters<typeof t.kur>[0], ek: { elle?: string; ilkAdimSaglam?: boolean } = {}) {
    const k = await t.kur(o);
    if (ek.elle !== undefined) await t.verildi(k, ek.elle);
    if (ek.ilkAdimSaglam === true) await t.say(k.id, 9);
    const h = await t.hataliylaKolsuz(k.id, 9);
    const kabul = await karar(h.kayit, 'rework', 9, 3);
    await karar((await karar(kabul!, 'kabul', 6, 5))!, 'rework', 1);
    const kol = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id LIMIT 1', [k.id]))!.id;
    return { ...k, kol };
  }
  const bak = async (malzemeId: number): Promise<string> => {
    const s = Object.entries(await t.stok(malzemeId)), kg = (l: typeof s): string => String(Math.round(l.reduce((a, [, m]) => a + Number(m), 0) * 1000) / 1000);
    return `${kg(s.filter(([st]) => st !== 'null'))}/${kg(s.filter(([st]) => st === 'null'))}`;
  };
  async function kos(k: { id: number; kol: number; ham: number }, olaylar: readonly Olay[]): Promise<string[]> {
    const acik = new Set<number>(), iz: string[] = [];
    for (const [tur, adet] of olaylar) {
      const e = tur.startsWith('K') ? k.kol : k.id;
      if (adet === undefined) { await t.bitir(e); acik.delete(e); continue; }
      if (!acik.has(e)) { await t.makineVer(e); await t.yolla((db) => emirBaslat(db, t.kim('operator'), e)); acik.add(e); }
      await t.sayimYaz(e, adet, tur.endsWith('S') ? 'saglam' : 'hurda');
      iz.push(await bak(k.ham));
    }
    return iz;
  }
  const temiz = (): void => assert.deepEqual(t.uyarilar.splice(0), []);
  return { ...t, karar2: karar, kurFazla: kur, bak, kos, temiz };
}
