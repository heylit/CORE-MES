import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { ortakLotsuzOrtami } from './ortak-lotsuz-satir-ortak.test.ts';

// 5247 T13 (K16): parça sahibi kaydının sayıma, fason gidişine ve dağıtmaya eklediği sorgu sayısı, kayıt açık ve kapalıyken aynı işin farkıyla ölçülür. Hareketin payını
// veritabanının tetiği yazar; sorgu yalnız sahip değişince eklenir.
describe('5247 parçanın sahibi: eklenen sorgu (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { alindi, basla, emirAc, fasonFirma, gonder, isEmriNo, istek, kismiFason, o, op10, say, surumu, yeniFreze } = ortakLotsuzOrtami('stok_pay_sorgu');

  // İşin açtığı bütün işlemlerdeki sorgular; işlemin nesnesi değişmez, sorgusu yerinde sayılır.
  const sorguSay = async (is: () => Promise<unknown>): Promise<number> => {
    const vt = o().vt;
    const tx = vt.tx;
    let n = 0;
    Object.defineProperty(vt, 'tx', { configurable: true, writable: true, value: (f: (db: Db) => Promise<unknown>) => tx((db: Db) => {
      for (const ad of ['sorgu', 'tek'] as const) {
        const asil = db[ad].bind(db) as (...x: unknown[]) => Promise<unknown>;
        Object.defineProperty(db, ad, { configurable: true, value: (...x: unknown[]) => { n += 1; return asil(...x); } });
      }
      return f(db);
    }) });
    try { await is(); } finally { vt.tx = tx; }
    return n;
  };
  const uc = async (yol: string, g: object): Promise<void> => { const c = await istek<{ mesaj?: string }>('yonetici', 'POST', yol, g); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
  const isiKur = async () => { await yeniFreze(); const e = await emirAc(10); await op10(e, 10); await alindi(await gonder(e, 10), 10); return e; };
  const ISLER: Record<string, { sinir: number; olc: () => Promise<number> }> = {
    'sağlam sayım': { sinir: 0, olc: async () => { const e = await isiKur(); await basla(e.id); return sorguSay(() => say(e.id, 4)); } },
    'fason gidişi, kendi parçası': { sinir: 0, olc: async () => { const e = await isiKur(); const kol = await kismiFason(e.id, 4, await fasonFirma(), false); const ie = await isEmriNo(kol, 20); return sorguSay(() => uc(`/adimli-emirler/${String(kol)}/is-emirleri/${String(ie)}/fason-gidis`, { adet: 4, engelOnayi: true })); } },
    'fason gidişi, fazlasıyla': { sinir: 3, olc: async () => { const e = await isiKur(); const kol = await kismiFason(e.id, 4, await fasonFirma(), false); const ie = await isEmriNo(kol, 20); return sorguSay(() => uc(`/adimli-emirler/${String(kol)}/is-emirleri/${String(ie)}/fason-gidis`, { adet: 6, engelOnayi: true })); } },
    'üç partiye dağıtma': { sinir: 36, olc: async () => { const e = await isiKur(); const surum = await surumu(e.id); return sorguSay(() => uc(`/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 3 }, { adet: 3 }, { adet: 4 }] })); } },
  };
  for (const [ad, { sinir, olc }] of Object.entries(ISLER)) test(ad, async (c) => {
    // İlk koşu ayar ve yetki belleğini doldurur.
    await olc();
    const acik = await olc();
    await o().sahip.tx((db) => db.sorgu('SELECT stok_pay_durum(false)'));
    const kapali = await olc().finally(() => o().sahip.tx((db) => db.sorgu('SELECT stok_pay_durum(true)')));
    c.diagnostic(`${ad}: kayıtsız ${String(kapali)}, kayıtla ${String(acik)}`);
    assert.ok(acik >= kapali && acik - kapali <= sinir, `kayıtsız ${String(kapali)}, kayıtla ${String(acik)}, sınır ${String(sinir)}`);
  });
});
