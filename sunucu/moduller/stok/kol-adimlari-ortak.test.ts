import assert from 'node:assert/strict';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';

// 5022 testlerinin (kol-adimlari*.test.ts) ortak kurulumu; her dosya kendi veritabanıyla koşar. describe içinde bir kez çağrılır.
export function kolAdimlariOrtami(ad: string) {
  const t = fasonOrtami(ad);
  const { o, istek, surum, say, verildi, denkMi } = t;
  const plan = async (kol: number, birlesmeOpNo: number | null) => istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${kol}/birlesme-plani`, { birlesmeOpNo, surum: await surum(kol) });
  const planla = async (kol: number, birlesmeOpNo: number | null): Promise<void> => {
    const c = await plan(kol, birlesmeOpNo);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.makineVer(kol);
  };
  const ayir = async (emir: number, malzemeId: number, miktar: string): Promise<void> => { await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, $3)', [malzemeId, emir, miktar]); };
  // Ayrılan ve elle verilenin net payı, iş başına.
  const ayrili = async (malzemeId: number, ...emirler: number[]): Promise<number[]> => {
    const l = new Map((await o().sahip.sorgu<{ e: number; m: number }>('SELECT uretim_emri_id AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL', [malzemeId])).map((x) => [x.e, x.m]));
    return emirler.map((e) => l.get(e) ?? 0);
  };
  const kayitSayisi = async (malzemeId: number): Promise<number[]> => {
    const x = await o().sahip.tek<{ r: number; p: number }>('SELECT (SELECT count(*)::int FROM stok_rezerve_kaydi WHERE malzeme_id = $1) AS r, (SELECT count(*)::int FROM stok_elle_payi WHERE malzeme_id = $1) AS p', [malzemeId]);
    return [x!.r, x!.p];
  };
  const kalanlariSay = async (e: number, adet: number, kac = 3): Promise<void> => { for (let i = 0; i < kac; i += 1) await say(e, adet); };
  const hazirla = async (k: Dizi, nasil: 'ayrili' | 'elle' | 'karisik'): Promise<void> => {
    if (nasil !== 'ayrili') await verildi(k, nasil === 'elle' ? '18' : '8', k.id, k.ikinci);
    if (nasil !== 'elle') await ayir(k.id, k.ikinci, nasil === 'ayrili' ? '18' : '10');
  };
  const ikisiDenk = async (k: Dizi): Promise<void> => { await denkMi(k, 0, k.ikinci); await denkMi(k); };
  return { ...t, plan, planla, ayir, ayrili, kayitSayisi, kalanlariSay, hazirla, ikisiDenk };
}
