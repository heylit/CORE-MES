import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import { emirdeKullanilan, emirlereVerilen, emirlerinNetSarfi } from './disari.ts';
import { ellePayiOrtami, type Cevap, type Dizi } from './elle-payi-ortak.test.ts';

// 5010: aynı anda iki kişi, rastgele sıra ve okuyanlar. Kurulum ve ölçü elle-payi-ortak.test.ts dosyasındadır; K numaraları kabul maddeleridir.
describe('5010 elle verilen malzemenin payı: aynı anda iki kişi, rastgele sıra ve okuyanlar (gerçek PostgreSQL)', () => {
  const { kanalSec, o, kim, istek, surum, kur, ver, verildi, makineVer, dagit, kolAyir, yolla, uyarilar, sayimYaz, basla, bitir, say, pay, denkMi, yonetici, istasyon } = ellePayiOrtami('stok_elle_payi_esanli');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K19: iş malzemeleri ekranı ve başlatma partide yalnız stoktan beklenene bakar; malzeme isteği doğmaz', async () => {
      for (const once of [true, false]) {
        const k = await kur();
        await verildi(k, '10');
        if (once) await say(k.id, 9);
        const partiler = await dagit(k.id, [5, 4]) as [number, number];
        const c = await istek<IsMalzemeleriCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${istasyon()}`);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        const l = c.govde.isler.filter((x) => partiler.includes(x.uretimEmriId) && x.siradaki === true).flatMap((x) => x.malzemeler.map((y) => [x.uretimEmriId, y.malzemeId, y.emreVerilen, y.eksik])).sort((x, y) => Number(x[0]) - Number(y[0]));
        assert.deepEqual(l, [[partiler[0], k.ham, '5.556', false], [partiler[1], k.ham, '4.444', false]], JSON.stringify(c.govde));
        for (let op = once ? 20 : 10; op <= 30; op += 10) { await say(partiler[1], 4); await say(partiler[0], 5); }
        await denkMi(k);
        assert.deepEqual(await o().sahip.sorgu('SELECT no FROM stok_malzeme_istegi WHERE malzeme_id = $1', [k.ham]), []);
      }
    });

    test('K20: iki kişi aynı anda; sayım, dağıtma, çıkış ve geri alma birbirini bekler', async () => {
      const bekle = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
      // İki parti birer birer aynı anda sayar.
      const k = await kur();
      await verildi(k, '10');
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await basla(a); await basla(b);
      for (let i = 0; i < 3; i += 1) await Promise.all([sayimYaz(a, 1), sayimYaz(b, 1)]);
      await sayimYaz(a, 1); await Promise.all([bitir(a), bitir(b)]);
      await say(a, 5); await say(b, 4);
      await denkMi(k);
      // Stokta 2 eksikken ana işte kalan elle verilen ikisine birden yetmez: ikinci sayım birinciyi bekler, onun aldığını bir daha almaz.
      const n = await kur({ stok: '45' });
      await verildi(n, '10');
      await say(n.id, 9);
      for (const tablo of ['stok_bakiye', 'stok_rezerve']) await o().sahip.sorgu(`UPDATE ${tablo} SET miktar = miktar - 2 WHERE malzeme_id = $1`, [n.ham]);
      const [n1, n2] = await dagit(n.id, [5, 4]) as [number, number];
      await basla(n1); await sayimYaz(n1, 3);
      await basla(n2); await sayimYaz(n2, 2);
      let ikinci: Promise<unknown> | undefined;
      await yolla(async (db) => {
        await emirSayim(db, kim('operator'), n1, { tur: 'saglam', adet: 1 });
        ikinci = sayimYaz(n2, 1).then(() => null, (h: unknown) => (h as Error).message);
        await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      });
      const cevap = await ikinci;
      assert.match(String(kanal === 'ret' ? cevap : uyarilar.splice(0)[0]), /2 eksik/);
      assert.equal(await pay(n1, n.ham) + await pay(n2, n.ham), kanal === 'ret' ? 7 : 10);
      for (const once of ['dagitma', 'oteki'] as const) {
        const birlikte = async <T, U>(dagitma: () => Promise<T>, oteki: () => Promise<U>): Promise<[T, U]> => Promise.all([
          bekle(once === 'dagitma' ? 0 : 15).then(dagitma), bekle(once === 'dagitma' ? 15 : 0).then(oteki)]);
        const dagitDene = (id: number, s: number, adetler: number[]) => istek<{ altEmirIdleri: number[] }>('planlama', 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: s, partiler: adetler.map((adet) => ({ adet })) });
        const partileri = async (c: Cevap<{ altEmirIdleri: number[] }>, id: number, adetler: number[]): Promise<number[]> => {
          if (c.durum !== 200) { assert.ok(c.durum === 409 || c.durum === 400, JSON.stringify(c.govde)); return dagit(id, adetler); }
          for (const e of c.govde.altEmirIdleri) await makineVer(e, true);
          return c.govde.altEmirIdleri;
        };
        // Çalışan adımda ana işin sayımının azaltılması ile dağıtma.
        const m = await kur();
        await verildi(m, '10');
        await say(m.id, 9);
        await basla(m.id); await sayimYaz(m.id, 1);
        const s1 = await surum(m.id);
        const [c1] = await birlikte(() => dagitDene(m.id, s1, [4, 3]), () => sayimYaz(m.id, -1));
        await sayimYaz(m.id, 1);
        const [p, r] = await partileri(c1, m.id, [4, 3]) as [number, number];
        await bitir(m.id); await say(m.id, 2);
        for (let i = 0; i < 2; i += 1) { await say(p, 4); await say(r, 3); }
        await denkMi(m);
        // Malzeme verme ile dağıtma: dağıtma ya verileni görür ya da verme dağıtılmış emri.
        const v = await kur();
        const s2 = await surum(v.id);
        const [c2, c3] = await birlikte(() => dagitDene(v.id, s2, [5, 4]), () => ver(v, '10'));
        assert.ok(c3.durum === 200 || c3.durum === 409, JSON.stringify(c3.govde));
        const [x, y] = await partileri(c2, v.id, [5, 4]) as [number, number];
        assert.deepEqual([await pay(x, v.ham), await pay(y, v.ham)], c3.durum === 200 ? [5.556, 4.444] : [0, 0]);
        for (let i = 0; i < 3; i += 1) { await say(x, 5); await say(y, 4); }
        await denkMi(v);
        // Geri alma ile dağıtma: geri alınanın payı partide kalmaz.
        const g = await kur();
        const h = await verildi(g, '10');
        const s3 = await surum(g.id);
        const [c4, c5] = await birlikte(() => dagitDene(g.id, s3, [5, 4]), () => istek('yonetici', 'POST', `/stok/hareketler/${h}/geri-al`, {}));
        assert.equal(c5.durum, 200, JSON.stringify(c5.govde));
        const [q, w] = await partileri(c4, g.id, [5, 4]) as [number, number];
        assert.deepEqual([await pay(q, g.ham), await pay(w, g.ham)], [0, 0]);
        for (let i = 0; i < 3; i += 1) { await say(q, 5); await say(w, 4); }
        await denkMi(g);
      }
    });

    test('K21: elle malzeme verilmemiş işte pay yazılmaz; dağıtma, kol ve birleşme eskisi gibi', async () => {
      const k = await kur();
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      const c = await kolAyir(a, 2, 2);
      await say(c, 2); await say(a, 3); await say(b, 4); await say(a, 5); await say(b, 4);
      await denkMi(k);
      assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_elle_payi WHERE malzeme_id = $1', [k.ham]))!.n, 0);
    });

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

  test('planlamanın verileni: bölmede toplam değişmez, pay partide görünür; hareket ana işte kalır, kart ikamesi iki işte de engellenir', async () => {
    const oku = async (ids: number[], malzemeId: number): Promise<number[]> => {
      const l = await emirlereVerilen(o().vt, ids);
      return ids.map((id) => Number(l.find((x) => x.emirId === id && x.malzemeId === malzemeId)?.miktar ?? '0'));
    };
    const k = await kur();
    await verildi(k, '10');
    assert.deepEqual(await oku([k.id], k.ham), [10]);
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    assert.deepEqual(await oku([k.id, a, b], k.ham), [0, 5.556, 4.444]);
    assert.deepEqual((await emirlerinNetSarfi(o().vt, [k.id, a, b])).map((x) => [x.emirId, Number(x.miktar)]), [[k.id, 10]]);
    assert.deepEqual([await emirdeKullanilan(o().vt, k.id, k.ham), await emirdeKullanilan(o().vt, a, k.ham)].map(Number), [10, 5.556]);
    for (const op of [10, 20, 30]) { await say(a, 5); await say(b, 4); assert.equal((await oku([k.id, a, b], k.ham))[0], 0, `op ${String(op)}`); }
    await denkMi(k);
    assert.deepEqual(await oku([k.id, a, b], k.ham), [0, 25, 20], 'bitince verilen, partinin ihtiyacıdır: elle payı artı stoktan düşen');
  });

  test('pay kaydı: sıfır miktar, aynı iş ve boş neden yazılmaz; satır değişmez, silinmez', async () => {
    const k = await kur(), m = await kur();
    const ekle = (hedef: number, miktar: string, neden: string) => o().sahip.sorgu(
      'INSERT INTO stok_elle_payi (malzeme_id, kaynak_emir_id, hedef_emir_id, miktar, geri, neden, kisi_id) VALUES ($1, $2, $3, $4, false, $5, $6)', [k.ham, k.id, hedef, miktar, neden, yonetici()]);
    await assert.rejects(ekle(m.id, '0', 'Deneme'), /stok_elle_payi_miktar_arti/);
    await assert.rejects(ekle(k.id, '1', 'Deneme'), /stok_elle_payi_iki_emir/);
    await assert.rejects(ekle(m.id, '1', ' '), /stok_elle_payi_neden_dolu/);
    await ekle(m.id, '1', 'Deneme');
    await assert.rejects(o().sahip.sorgu('UPDATE stok_elle_payi SET miktar = 2 WHERE malzeme_id = $1', [k.ham]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM stok_elle_payi WHERE malzeme_id = $1', [k.ham]));
  });
});
