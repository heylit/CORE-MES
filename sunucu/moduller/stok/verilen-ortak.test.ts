import assert from 'node:assert/strict';
import type { MalzemeIhtiyaciCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { GidecekCevabi } from '#paylasilan/sozlesme/malzeme-izi.ts';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { MalzemeKalaniCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { ellePayiOrtami, Dizi } from './elle-payi-ortak.test.ts';

// 5023 dosyalarının ortağı. describe içinde bir kez çağrılır.
export type Satir = [brut: number, verilen: number, stoktan: number, alinacak: number];
export function verilenOrtami<T extends Pick<ReturnType<typeof ellePayiOrtami>, 'istek'>>(t: T) {
  const oku = async <T>(yol: string, kisi = 'yonetici'): Promise<T> => {
    const c = await t.istek<T>(kisi, 'GET', yol);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  // Reçete ve Rota'nın o malzemedeki satırları, emir başına. Tek emir ile toplu okuma, MRP'nin neti, Malzeme 360'ın eksiği
  // (5314) ve Planlama ekranının kalanı (5195) aynı sayıyı verir.
  const satirlar = async (malzemeId: number, emirler: readonly number[]): Promise<Record<number, Satir>> => {
    const sayilar = (c: MalzemeIhtiyaciCevabi): Record<number, Satir> => Object.fromEntries(c.emirler.filter((e) => emirler.includes(e.emirId)).flatMap((e) =>
      e.hammadde.filter((h) => h.malzemeNo === malzemeId).map((h) => [e.emirId, [Number(h.brut), Number(h.verilen), Number(h.stoktan), Number(h.alinacak)] satisfies Satir])));
    const hepsi = sayilar(await oku('/recete-rota/malzeme-ihtiyaci'));
    for (const id of Object.keys(hepsi)) assert.deepEqual(sayilar(await oku(`/recete-rota/malzeme-ihtiyaci?emir=${id}`))[Number(id)]!.slice(0, 2), hepsi[Number(id)]!.slice(0, 2));
    const mrp = (await oku<MrpIhtiyaciCevabi>('/plan/mrp-ihtiyaci')).satirlar.find((x) => x.malzeme.id === malzemeId);
    const alinacak = Object.values(hepsi).reduce((n, s) => n + s[3], 0);
    assert.ok(Math.abs((mrp?.net ?? 0) - alinacak) < 1e-6, `MRP neti ${String(mrp?.net ?? 0)}, Reçete ve Rota ${String(alinacak)}`);
    const g = await oku<GidecekCevabi>(`/malzeme-izi/malzemeler/${String(malzemeId)}/gidecek`);
    assert.deepEqual([Number(g.ihtiyac?.eksik ?? 0), Number(g.ihtiyac?.verilecek ?? 0)], [mrp?.net ?? 0, mrp?.brut ?? 0], 'Malzeme 360, MRP satırı');
    assert.ok(Math.abs(g.satirlar.reduce((n, s) => n + Number(s.verilecek ?? 0), 0) - (mrp?.brut ?? 0)) < 1e-3, 'Malzeme 360: işlerin toplamı');
    const kalan = (await oku<MalzemeKalaniCevabi>('/plan/malzeme-kalani')).emirler!;
    for (const [id, [, , stoktan, alinacakKg]] of Object.entries(hepsi)) {
      if (kalan[id] === undefined) continue;
      const k = kalan[id].filter((x) => x.kod === String(malzemeId)).reduce((n, x) => n + x.kalan, 0);
      assert.ok(Math.abs(k - stoktan - alinacakKg) < 1e-3, `Emir ${id}: Planlama kalanı ${String(k)}, stoktan ${String(stoktan)}, alınacak ${String(alinacakKg)}`);
    }
    return hepsi;
  };
  const olcu = async (k: Dizi, beklenen: Satir, ne = ''): Promise<void> => { assert.deepEqual(await satirlar(k.ham, [k.id]), { [k.id]: beklenen }, ne); };
  return { ...t, oku, satirlar, olcu };
}
