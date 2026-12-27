import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { UretimGirisiOperasyonu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { birlesmeOrtami, type Op } from './uretim-girisi-birlesme-ortak.test.ts';

// 5381 E19: rastgele sıra. Ölçü: işlenen gelenini aşmaz; fason açıkken sonraki operasyonun geleni azalmaz; sonunda bütün operasyonlar kapanır
// ve çıkan sağlam, hurda olan ile ayrı ilerleyen parça dışında işin adedidir; stoğa giren mamul de o kadardır, ara parça artmaz, eksilmez.
// Fasonlar yarım da döner. Pakette 12 tohum koşar; düzen değişince SON_TOHUM elle 40 yapılıp bir kez koşulur.
describe('5381 birleşme operasyonuna tablodan giriş: rastgele sıra (gerçek PostgreSQL)', () => {
  const { o, terminal, oplar, govde, kontrol, kaydet, t, uretenle, bitirme, ayir, karar, birlesmePlani, emir, ac, koluIlerlet } = birlesmeOrtami('stok_uretim_girisi_birlesme_rast');
  const ADET = 10;
  const SON_TOHUM = 12, YARI = 6;
  // Mamul kartının ve operasyonlar arasındaki parçanın bütün konumlardaki toplamı.
  const stok = async (): Promise<Map<string, number>> => new Map((await o().sahip.sorgu<{ ne: string; m: number }>(
    `SELECT CASE WHEN k.tur = 'yarimamul' THEN 'mamul' ELSE s.ad END AS ne, sum(b.miktar)::float AS m
     FROM stok_bakiye b JOIN malzeme_katalog_karti k ON k.no = b.malzeme_id LEFT JOIN recete_rota_statu s ON s.id = b.statu_id
     WHERE k.tur = 'yarimamul' OR s.ad IS NOT NULL GROUP BY 1`)).map((y): [string, number] => [y.ne, y.m]));
  const stokFarki = (once: Map<string, number>, sonra: Map<string, number>): Record<string, number> => Object.fromEntries(
    [...new Set([...once.keys(), ...sonra.keys()])].map((k): [string, number] => [k, Math.round(((sonra.get(k) ?? 0) - (once.get(k) ?? 0)) * 1000) / 1000]).filter(([, m]) => m !== 0));

  for (let ilk = 1; ilk <= SON_TOHUM; ilk += YARI) test(`tohum ${ilk}-${ilk + YARI - 1}`, async () => {
    for (let tohum = ilk; tohum < ilk + YARI; tohum += 1) {
      const stokOnce = await stok();
      let x = tohum * 7919;
      const zar = (n: number): number => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
      const e = await ac(['m', zar(2) === 0 ? 'm' : 'h', zar(3) === 0 ? 'h' : 'm', ...(zar(2) === 0 ? ['m' as const] : [])], ADET);
      const kollar: { kol: number; kayit: number; adet: number; hal: 'karar' | 'kabul' | 'hurda' | 'ayri' }[] = [];
      const hatali = [1 + zar(2), ...(zar(2) === 0 ? [1] : [])];
      await terminal.say(e.id, e.ie[0]!, ADET - hatali.reduce((n, a) => n + a, 0));
      for (const adet of hatali) kollar.push({ ...(await ayir(e.id, e.ie[0]!, adet)), adet, hal: 'karar' });
      await terminal.bitir(e.id, e.ie[0]!);
      const yapilan: string[] = [];

      let sonRet = '';
      const yazi = async (a: UretimGirisiOperasyonu, adet: number, bitir?: boolean, tamDonus = false): Promise<boolean> => {
        const dondu = a.saglam ?? 0;
        const donen = !tamDonus && a.fason && bitir !== true && zar(2) === 0 ? Math.max(dondu + (zar(4) === 0 ? 0 : 1), adet - 1 - zar(3)) : adet;
        const op: Op = { isEmriId: a.isEmriId, ...(a.fason ? { giden: t(a.giden, adet), ...(donen > dondu ? { saglam: t(a.saglam, donen) } : {}) } : { saglam: t(a.saglam, adet) }), ...(bitir === true ? { hurda: t(a.hurda, a.hurda ?? 0), bitir } : {}) };
        const g = govde([op], a.fason ? {} : uretenle());
        const k = await kontrol(g);
        assert.ok(k.durum === 200 || k.durum === 409, k.ham);
        if (k.durum !== 200) { sonRet = k.ham; return false; }
        const r = await kaydet({ ...g, onaylanan: k.govde.engeller });
        sonRet = r.ham;
        return r.durum === 200;
      };
      let once: UretimGirisiOperasyonu[] = await oplar(e.id);
      const denetle = async (): Promise<void> => {
        const l = await oplar(e.id);
        for (const [i, a] of l.entries()) {
          const ne = `tohum ${tohum}, OP ${a.opNo}: ${yapilan.join(' ')}`;
          assert.ok((a.kalan ?? 0) >= 0, `${ne}: işlenen geleni aşıyor`);
          const onceki = l[i - 1];
          if (onceki?.fason === true && onceki.durum !== 'tamam') assert.ok(a.gelen! >= (once[i]?.gelen ?? 0), `${ne}: gelen ${String(once[i]?.gelen)} idi, ${String(a.gelen)} oldu`);
        }
        once = l;
      };

      for (let adim = 0; adim < 9; adim += 1) {
        const l = (await oplar(e.id)).slice(1).filter((a) => a.durum !== 'tamam' && a.gelen! > 0);
        if (l.length === 0) break;
        const a = l[zar(l.length)]!, is = ['yaz', 'yaz', 'yaz', 'kutu', 'bitir', 'kabul', 'hurda', 'ayri'][zar(8)]!;
        const kol = kollar.find((k) => k.hal === 'karar');
        const simdi = Math.max(a.saglam ?? 0, a.giden ?? 0) - (a.fason && (a.saglam ?? 0) < (a.giden ?? 0) ? 1 : 0);
        let oldu = true;
        if (is === 'yaz' && simdi < a.gelen!) oldu = await yazi(a, simdi + 1 + zar(a.gelen! - simdi));
        else if (is === 'kutu' && simdi < a.gelen!) oldu = await yazi(a, a.gelen!, true);
        else if (is === 'bitir' && a.bitirilmedi) { const r = await kaydet(govde([await bitirme(e.id, a.isEmriId)])); assert.ok(r.durum === 200 || r.durum === 409, r.ham); oldu = r.durum === 200; }
        else if ((is === 'kabul' || is === 'hurda') && kol !== undefined) { await karar(kol.kayit, is); kol.hal = is; }
        else if (is === 'ayri' && kol !== undefined && (await emir(kol.kol)).birlesme !== null) { await birlesmePlani(kol.kol, null); kol.hal = 'ayri'; }
        else continue;
        yapilan.push(`${is}${oldu ? '' : '-ret'}@${a.opNo}`);
        await denetle();
      }

      for (const k of kollar) {
        if (k.hal === 'karar') { k.hal = zar(2) === 0 ? 'kabul' : 'hurda'; await karar(k.kayit, k.hal); yapilan.push(k.hal); }
        if (k.hal === 'kabul' && !(await emir(k.kol)).katildi) { await koluIlerlet(k.kol, k.adet); yapilan.push('kol'); }
        await denetle();
      }
      const beklenen = ADET - kollar.reduce((n, k) => n + (k.hal === 'kabul' ? 0 : k.adet), 0);
      for (const isEmriId of e.ie.slice(1)) {
        const al = async () => (await oplar(e.id)).find((a) => a.isEmriId === isEmriId)!;
        const a = await al();
        const ne = `tohum ${tohum}, sonunda OP ${a.opNo}: ${yapilan.join(' ')}`;
        if (a.durum === 'tamam') continue;
        if (a.kalan! > 0 || (a.saglam ?? 0) < a.gelen!) assert.equal(await yazi(a, a.gelen!, undefined, true), true, `${ne} yazılamadı ${sonRet} ${JSON.stringify(a)}`);
        if ((await al()).durum !== 'tamam') { const r = await kaydet(govde([await bitirme(e.id, isEmriId)])); assert.equal(r.durum, 200, `${ne} ${r.ham}`); }
        await denetle();
      }
      const son = (await o().sahip.tek<{ durum: string; saglam: number }>('SELECT durum, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [e.id]))!;
      assert.deepEqual([son.durum, son.saglam], ['bitti', beklenen], `tohum ${tohum}: ${yapilan.join(' ')}`);
      assert.deepEqual(stokFarki(stokOnce, await stok()), { mamul: beklenen }, `tohum ${tohum}, stok: ${yapilan.join(' ')}`);
    }
  });
});
