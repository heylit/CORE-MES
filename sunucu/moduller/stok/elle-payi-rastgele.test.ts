import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';

// 5010: rastgele işlem dizileri. Kurulum ve ölçü elle-payi-ortak.test.ts dosyasındadır.
describe('5010 elle verilen malzemenin payı: rastgele sıra (gerçek PostgreSQL)', () => {
  const { kanalSec, o, istek, surum, kur, verildi, dagit, kolAyir, uyarilar, sayimYaz, basla, bitir, say, denkMi } = ellePayiOrtami('stok_elle_payi_rastgele');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('rastgele sıra: dağıtma, kol, birleşme, iptal, sayım ve azaltma; her adımda eksi yok, sonunda stok sıfır', async () => {
      interface Acik { id: number; adet: number; opNo: number; durum: string; sayilan: number; kol: boolean }
      const aciklar = async (kok: number): Promise<Acik[]> => (await o().sahip.sorgu<Acik>(
        `WITH RECURSIVE aile(id) AS (SELECT $1::int UNION ALL SELECT e.id FROM aile JOIN uretim_emri e ON e.ust_emir_id = aile.id)
         SELECT DISTINCT ON (e.id) e.id, e.adet, i.op_no AS "opNo", i.durum, e.birlesme_op_no IS NOT NULL AS kol,
                COALESCE((SELECT sum(y.adet) FROM uretim_sayimi y WHERE y.is_emri_id = i.id), 0)::int AS sayilan
           FROM aile JOIN uretim_emri e ON e.id = aile.id JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id AND i.durum <> 'tamam'
          WHERE e.durum NOT IN ('bitti', 'iptal') ORDER BY e.id, i.sira`, [kok]));
      const dene = async (is: () => Promise<unknown>): Promise<boolean> => { try { await is(); return true; } catch (h) { if (h instanceof UygulamaHatasi || h instanceof assert.AssertionError) return false; throw h; } };
      const eksiYok = async (k: Dizi, ne: string): Promise<void> => {
        const l = await o().sahip.sorgu('SELECT statu_id, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [k.ham]);
        assert.deepEqual([l, uyarilar], [[], []], ne);
      };
      for (let tohum = 1; tohum <= 6; tohum += 1) {
        let x = tohum * 7919;
        const zar = (n: number): number => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
        const k = await kur();
        await verildi(k, ['10', '23', '45'][zar(3)]!);
        const yapilan: string[] = [];
        for (let adim = 0; adim < 14; adim += 1) {
          const l = await aciklar(k.id);
          if (l.length === 0) break;
          const e = l[zar(l.length)]!, kalan = e.adet - e.sayilan, is = ['say', 'say', 'say', 'azalt', 'dagit', 'kol', 'iptal', 'birlestir'][zar(8)]!;
          const ne = `${tohum}.${adim} ${is} ${JSON.stringify(e)} ${yapilan.join(' ')}`;
          const oldu = await dene(async () => {
            if (is === 'say') {
              if (e.durum === 'bekliyor') { await basla(e.id); return; }
              if (kalan > 0) await sayimYaz(e.id, 1 + zar(kalan)); else await bitir(e.id);
            } else if (is === 'azalt') { assert.ok(e.durum === 'calisiyor' && e.sayilan > 1); await sayimYaz(e.id, -1); }
            else if (is === 'dagit') { assert.ok(kalan > 1); const ilk = 1 + zar(kalan - 1); await dagit(e.id, [ilk, kalan - ilk]); }
            else if (is === 'kol') { assert.ok(kalan > 1 && e.opNo < 30); await kolAyir(e.id, e.opNo / 10, 1 + zar(kalan - 1)); }
            else if (is === 'iptal') { assert.ok(e.kol && e.sayilan === 0); assert.equal((await istek('yonetici', 'POST', `/adimli-emirler/${e.id}/iptal`, { surum: await surum(e.id) })).durum, 200); }
            else {
              const es = l.find((y) => y.id !== e.id); assert.ok(es);
              assert.equal((await istek('planlama', 'POST', `/adimli-emirler/${e.id}/birlestir`, { kaynakEmirId: es.id, surum: await surum(e.id), kaynakSurum: await surum(es.id) })).durum, 200);
            }
          });
          if (oldu) yapilan.push(`${is}#${e.id}`);
          await eksiYok(k, ne);
        }
        for (let tur = 0; tur < 40; tur += 1) {
          const l = await aciklar(k.id);
          if (l.length === 0) break;
          assert.ok(tur < 39, `bitmedi: ${JSON.stringify(l)} ${yapilan.join(' ')}`);
          for (const e of l) await dene(async () => {
            if (e.durum === 'bekliyor') await say(e.id, e.adet);
            else { if (e.adet > e.sayilan) await sayimYaz(e.id, e.adet - e.sayilan); await bitir(e.id); }
          });
          await eksiYok(k, `bitirme ${yapilan.join(' ')}`);
        }
        await denkMi(k);
      }
    });
  });
});
