import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { rezerveKaldir } from './servis.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { kararEksisiOrtami, type Emir } from './karar-eksisi-ortak.test.ts';

// 4865: teslim alınmadan sayılan işte hurdanın parçası adıma gelen hâldedir. Sayılmış, şartlı ya da başka emrin parçası yerinde kalır.
// Paketler ayrı veritabanında koşar; süre sınırı paket başınadır.
for (const paket of ['gelen', 'baskasi', 'sinir'] as const) for (const bolum of [0, 1]) describe(`stok: hurda yalnız hurda edilen parçayı düşürür, ${paket} (gerçek PostgreSQL), ${bolum + 1}. bölüm`, { timeout: 180_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { yer, alindi, ayir, basla, bitir, denge, durum, ekle, emirAc, gonder, hareketleri, istasyon, karar, kisi, kisiler, kolAyir, makineEkle, o, op10, op30, say, statu, tx, yeniFreze } = kararEksisiOrtami(`stok_hurda_parcasi_${paket}_${bolum}`);

  // Freze istasyonunda duran: hâl/kalite=miktar. eksi: gelen hâlin lotsuz eksisi. Sıra veritabanının harf sıralamasına bağlı değildir.
  const duran = async (konum = yer.freze.konum): Promise<string> => (await o().vt.sorgu<{ s: string }>(
    `SELECT COALESCE((SELECT 'OP' || replace(kaynak_adim, 'orn-ke-', '') FROM recete_rota_statu WHERE id = statu_id), 'ham') || CASE WHEN miktar < 0 THEN '/eksi=' ELSE '/' || kalite_durumu || '=' END || sum(miktar)::float AS s
       FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0 GROUP BY statu_id, kalite_durumu, miktar < 0`, [yer.hm, konum])).map((x) => x.s).sort().join(' ');
  const hurdaCikisi = async () => (await durum()).cikis.filter((c) => c[0] === 'fire').map((c) => c.slice(3));
  // Aynı lotu ve istasyonları paylaşan iki emir; OP 10'ları bitmiştir.
  const ikiEmir = async (adet = 3): Promise<[Emir, Emir]> => {
    await yeniFreze();
    const ist = await istasyon('talasli');
    const x = await emirAc(adet, { ist });
    const y = await emirAc(adet, { ist, parti: x.parti });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no >= 20', [y.id, await makineEkle(yer.freze.id)]);
    await op10(x, adet);
    await op10(y, adet);
    return [x, y];
  };
  const kaliteYap = (e: Emir, miktar: number, hedef: 'sartli' | 'red', emirli = true, konumId = yer.freze.konum) => tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
    malzemeId: yer.hm, konumId, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef, miktar: BigInt(miktar) * 1000n, uretimEmriId: emirli ? e.id : null, aciklama: 'ORN' }));
  const hurdaEt = async (yol: 'karar' | 'terminal', id: number, adet: number): Promise<void> => { if (yol === 'karar') await karar(await ayir(id, adet), 'hurda'); else await say(id, adet, 'hurda'); };
  // Makineden gelen sayım: operatör terminali değildir, eksik malzemede eksiye düşmez.
  const makineSay = async (id: number, adet: number, tur: 'saglam' | 'hurda'): Promise<void> => {
    const op = await kisi('operator');
    const neden = tur === 'hurda' ? { hurdaNedeniId: await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'") } : {};
    await tx((db) => emirSayim(db, op, id, sayimGovdesi.parse({ tur, adet, ...neden }), { ilkParca: 'gerekmez' }));
  };

  if (paket === 'gelen') {
  for (const yol of ['karar', 'terminal'] as const) for (const ne of ['sartli_kabul', 'kabul'] as const) {
    test(`${yol}: teslim alınmadan hurda, ${ne} edilmiş parça ve sağlam parça duruyor; yalnız hurdanın parçası düşer`, async () => {
      for (const baska of [false, true]) {
        const [x, y] = await ikiEmir();
        const [t, ty] = [await gonder(x, 3), await gonder(y, 3)];
        await basla(x.id);
        await karar(await ayir(x.id, 1), ne);
        await say(x.id, 1);
        const h = baska ? y : x;
        if (baska) { await basla(y.id); await say(y.id, 1); }
        const [once, onceX] = [await duran(), await hareketleri([x.id])];
        await hurdaEt(yol, h.id, 1);
        const n = baska ? 3 : 2;
        assert.equal(await duran(), once.replace(`eksi=-${String(n)}`, `eksi=-${String(n + 1)}`));
        if (baska) assert.deepEqual(await hareketleri([x.id]), onceX);
        await alindi(t, 3);
        if (baska) await alindi(ty, 3);
        const urun = ne === 'kabul' ? `OP20/serbest=${String(n)}` : `OP20/sartli=1 OP20/serbest=${String(n - 1)}`;
        assert.equal(await duran(), baska ? `OP10/serbest=2 ${urun}` : urun);
        assert.deepEqual([await hurdaCikisi(), (await durum()).girdi[1]], [[['serbest', 'lotlu', 1]], 0]);
      }
    });
  }
  test('doğrudan hurda gelen payı aşarsa yalnız aşan kadarı sayılmış parçadan gider; sıra sonucu değiştirmez', async () => {
    // 3 parça yolda, 2 sayıldı, 2 hurda: gelen payı 1.
    const [x] = await ikiEmir();
    const t = await gonder(x, 3);
    await basla(x.id);
    await say(x.id, 2);
    await say(x.id, 2, 'hurda');
    assert.equal(await duran(), 'OP10/eksi=-3 OP20/serbest=1');
    await alindi(t, 3);
    assert.equal(await duran(), 'OP20/serbest=1');
    for (const once of [true, false]) {
      const [e] = await ikiEmir();
      const u = await gonder(e, 3);
      await basla(e.id);
      if (once) await say(e.id, 1, 'hurda');
      await say(e.id, 2);
      if (!once) await say(e.id, 1, 'hurda');
      assert.equal(await duran(), 'OP10/eksi=-3 OP20/serbest=2', `önce hurda ${String(once)}`);
      await alindi(u, 3);
      assert.equal(await duran(), 'OP20/serbest=2');
    }
  });
  test('gelen payı önceki istasyonda red duran emrin doğrudan hurdası sayılmış parçadan düşer; kapanmayacak eksi doğmaz', async () => {
    const [x] = await ikiEmir();
    await kaliteYap(x, 1, 'red', true, x.ist.konum);
    await alindi(await gonder(x, 2), 2);
    await basla(x.id);
    await say(x.id, 2);
    await say(x.id, 1, 'hurda');
    assert.equal(await duran(), 'OP20/serbest=1');
    await denge();
  });
  test('gelen parçaların hepsi sayılmışsa doğrudan hurda sayılmış parçadan düşer, eksi doğmaz; karar ise sayılmışa dokunmaz', async () => {
    const [x] = await ikiEmir();
    await alindi(await gonder(x, 3), 3);
    await basla(x.id);
    await say(x.id, 3);
    await say(x.id, 1, 'hurda');
    assert.equal(await duran(), 'OP20/serbest=2');
    const [y] = await ikiEmir();
    await alindi(await gonder(y, 3), 3);
    await basla(y.id);
    await say(y.id, 2);
    await say(y.id, 2, 'hurda');
    assert.equal(await duran(), 'OP20/serbest=1', 'gelen 1 ve sayılmıştan 1');
    const [z] = await ikiEmir();
    await alindi(await gonder(z, 3), 3);
    await basla(z.id);
    await say(z.id, 2);
    await hurdaEt('karar', z.id, 1);
    assert.equal(await duran(), 'OP20/serbest=2');
  });
  }
  if (paket === 'baskasi') {
  test('Test 4: adedin hepsi ayrılıp biri kabul edilince kalanın hurda kararı, işin ayrılmış kabul parçasını harcamaz', async () => {
    const [x] = await ikiEmir();
    await gonder(x, 3);
    await basla(x.id);
    const k = await ayir(x.id, 3);
    assert.equal(k.kol, x.id, 'bütün parça ayrılınca kol açılmaz');
    const yonetici = await kisi('yonetici');
    const kararVer = (ne: 'kabul' | 'hurda', adet: number, beklenenAdet: number) => tx((db) => hataliKarariVer(db, yonetici, k.kayit, { karar: ne, not: 'ORN not', ncrKimlik: null, adet, beklenenAdet }));
    await kararVer('kabul', 1, 3);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND statu_id = $3', [yer.hm, x.id, statu.get(10)]);
    await kararVer('hurda', 2, 2);
    assert.equal(await duran(), 'OP10/eksi=-3 OP20/serbest=1');
  });
  for (const yol of ['karar', 'terminal', 'saglam', 'makine'] as const) {
    test(`${yol}: gelen hâlde duran başka emrin şartlı ve serbest parçasına dokunulmaz; emir eksiye düşer, kendi teslimiyle kapanır`, async () => {
      const [x, y] = await ikiEmir();
      await alindi(await gonder(x, 3), 3);
      await kaliteYap(x, 2, 'sartli');
      const t = await gonder(y, 3);
      await basla(y.id);
      if (yol === 'saglam') await say(y.id, 1); else if (yol === 'makine') await makineSay(y.id, 1, 'saglam'); else await hurdaEt(yol, y.id, 1);
      const urun = yol === 'saglam' || yol === 'makine' ? ' OP20/serbest=1' : '';
      assert.equal(await duran(), `OP10/eksi=-1 OP10/sartli=2 OP10/serbest=1${urun}`);
      await alindi(t, 3);
      assert.equal(await duran(), `OP10/sartli=2 OP10/serbest=3${urun}`);
      await basla(x.id);
      await say(x.id, 3);
      assert.equal(await duran(), `OP10/serbest=2 OP20/sartli=2 OP20/serbest=${urun === '' ? '1' : '2'}`, 'X kendi üçünü harcar');
    });
  }
  test('emir kendi şartlısını ve sahipsiz şartlıyı harcar, kapanmış emrinkini onaysız harcamaz (4985); yoldaki şartlı kimseye düşmez', async () => {
    const [x, y] = await ikiEmir();
    await alindi(await gonder(x, 3), 3);
    await kaliteYap(x, 3, 'sartli');
    await basla(x.id);
    await say(x.id, 1);
    await hurdaEt('karar', x.id, 1);
    assert.equal(await duran(), 'OP10/sartli=1 OP20/sartli=1');
    assert.deepEqual(await hurdaCikisi(), [['sartli', 'lotlu', 1]]);
    // X'in kalan şartlısı yola çıkar: Y ona ulaşamaz.
    await gonder(x, 1, { kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: yer.depo.id }, kaliteDurumu: 'sartli' });
    await basla(y.id);
    await say(y.id, 1);
    assert.equal(await duran(), 'OP10/eksi=-1 OP10/sartli=1 OP20/sartli=1 OP20/serbest=1');
    for (const kapali of [false, true]) {
      const [a, b] = await ikiEmir();
      await alindi(await gonder(a, 3), 3);
      await kaliteYap(a, 3, 'sartli', kapali);
      if (kapali) await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL WHERE id = $1", [a.id]);
      else await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [a.id]);
      await basla(b.id);
      await say(b.id, 1);
      assert.equal(await duran(), kapali ? 'OP10/eksi=-1 OP10/sartli=3 OP20/serbest=1' : 'OP10/sartli=2 OP20/sartli=1', `kapalı ${String(kapali)}`);
    }
  });
  }

  if (paket === 'sinir') {
  test('aynı lotun serbest ve şartlı satırı ayrı emirlerinse herkes kendi satırından harcar', async () => {
    for (const once of ['x', 'y'] as const) {
      const [x, y] = await ikiEmir();
      await alindi(await gonder(x, 2), 2);
      await alindi(await gonder(y, 1), 1);
      await kaliteYap(y, 1, 'sartli');
      const isler = { x: async () => { await basla(x.id); await say(x.id, 1); await hurdaEt('karar', x.id, 1); }, y: async () => { await basla(y.id); await say(y.id, 1); } };
      await isler[once]();
      await isler[once === 'x' ? 'y' : 'x']();
      assert.equal(await duran(), 'OP20/sartli=1 OP20/serbest=1');
      assert.deepEqual(await hurdaCikisi(), [['serbest', 'lotlu', 1]]);
    }
  });
  test('hâl açmayan adımda ve ilk adımda hurda kararı gelen parçayı bulur', async () => {
    const op30Statu = statu.get(30)!;
    try {
      for (const yol of ['karar', 'terminal'] as const) {
        const [x] = await ikiEmir();
        await alindi(await gonder(x, 3), 3);
        await basla(x.id);
        await say(x.id, 3);
        await bitir(x.id);
        statu.set(30, statu.get(20)!);
        await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE uretim_emri_id = $1 AND op_no = 30', [x.id, yer.freze.id]);
        await basla(x.id);
        await hurdaEt(yol, x.id, 1);
        assert.equal(await duran(), 'OP20/serbest=2', yol);
        statu.set(30, op30Statu);
      }
    } finally { statu.set(30, op30Statu); }
    await yeniFreze();
    const e = await emirAc(3);
    await basla(e.id);
    await karar(await ayir(e.id, 1), 'sartli_kabul');
    await hurdaEt('karar', e.id, 1);
    assert.equal(await duran(e.ist.konum), 'OP10/sartli=1 ham/serbest=38');
  });
  test('karar, gelen hâlde ayrılanı kalmamış emrin sayılmış ve şartlı parçasını da almaz; eksi teslimle kapanır', async () => {
    const kaldir = (id: number, op: number) => tx((db) => rezerveKaldir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, statuId: statu.get(op)!, uretimEmriId: id, neden: 'ORN neden' }));
    for (const ne of ['sayilan', 'sartli'] as const) {
      const [x] = await ikiEmir();
      const t = await gonder(x, 3);
      await basla(x.id);
      if (ne === 'sartli') await karar(await ayir(x.id, 1), 'sartli_kabul'); else await say(x.id, 1);
      const k = await ayir(x.id, 1);
      for (const e of [x.id, k.kol]) await kaldir(e, 10);
      if (ne === 'sartli') await kaldir(x.id, 20);
      await karar(k, 'hurda');
      const urun = `OP20/${ne === 'sartli' ? 'sartli' : 'serbest'}=1`;
      assert.equal(await duran(), `OP10/eksi=-2 ${urun}`, ne);
      await alindi(t, 3);
      assert.equal(await duran(), `OP10/serbest=1 ${urun}`, ne);
    }
  });
  test('vardiya kolu, ana emrin adıyla gelmiş şartlı parçayı harcar', async () => {
    const [x] = await ikiEmir();
    await alindi(await gonder(x, 3), 3);
    await kaliteYap(x, 3, 'sartli');
    const kol = await kolAyir(x.id, 2);
    await basla(kol);
    await say(kol, 1);
    await hurdaEt('karar', kol, 1);
    assert.equal(await duran(), 'OP10/sartli=1 OP20/sartli=1');
  });
  test('kolda doğrudan hurda: kolun sayılmamış parçası varken sağlam sayılan parçası kalır, üstünkine dokunulmaz', async () => {
    const [x] = await ikiEmir(4);
    const t = await gonder(x, 4);
    const kol = await kolAyir(x.id, 2);
    await basla(kol);
    await say(kol, 1);
    await say(kol, 1, 'hurda');
    assert.equal(await duran(), 'OP10/eksi=-2 OP20/serbest=1');
    await alindi(t, 4);
    assert.equal(await duran(), 'OP10/serbest=2 OP20/serbest=1');
    await denge();
  });
  test('sonraki adımda kullanılmış ürünün çıkışına dokunulmaz; geri alınan hurda kendi çıkışını geri alır', async () => {
    const [x] = await ikiEmir();
    const t = await gonder(x, 3);
    await basla(x.id);
    await say(x.id, 2);
    const k = await ayir(x.id, 1);
    await op30(x.id, 2);
    const once = await hareketleri([x.id]);
    await karar(k, 'hurda');
    assert.deepEqual([await hareketleri([x.id]), await duran()], [once, 'OP10/eksi=-3']);
    await alindi(t, 3);
    assert.equal(await duran(), '');
    for (const teslimden of ['önce', 'sonra']) {
      const [y] = await ikiEmir();
      const u = await gonder(y, 3);
      await basla(y.id);
      await say(y.id, 1);
      await say(y.id, 1, 'hurda');
      if (teslimden === 'önce') await say(y.id, -1, 'hurda');
      await alindi(u, 3);
      if (teslimden === 'sonra') await say(y.id, -1, 'hurda');
      assert.equal(await duran(), 'OP10/serbest=2 OP20/serbest=1', teslimden);
      await denge();
    }
  });
  test('"Malzeme istasyonda yok" Durdur iken ve makineden gelen sayımda parça yoldaysa hurda yazılmaz, hiçbir parça düşmez', async () => {
    const [x] = await ikiEmir();
    const t = await gonder(x, 1);
    await alindi(t, 1);
    await gonder(x, 2);
    await basla(x.id);
    await say(x.id, 1);
    const once = await duran();
    await assert.rejects(makineSay(x.id, 1, 'hurda'), /istasyon/u);
    await o().sahip.sorgu(`UPDATE ayar SET deger = '"durdur"' WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'`);
    try {
      await assert.rejects(say(x.id, 1, 'hurda'), /istasyon/u);
      const k = await ayir(x.id, 1);
      await assert.rejects(karar(k, 'hurda'), /istasyon/u);
    } finally { await o().sahip.sorgu(`UPDATE ayar SET deger = '"gec"' WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'`); }
    assert.equal(await duran(), once);
    await denge();
  });
  test('iki emir aynı anda son sahipsiz şartlıyı isterse biri alır, öteki yeniden sayar', async () => {
    const [x, y] = await ikiEmir();
    await alindi(await gonder(x, 1), 1);
    await kaliteYap(x, 1, 'sartli', false);
    await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 2 WHERE uretim_emri_id = $1', [x.id]);
    await basla(x.id);
    await basla(y.id);
    let isler: Promise<PromiseSettledResult<void>[]>;
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [yer.hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      isler = Promise.allSettled([say(x.id, 1), say(y.id, 1)]);
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    const sonuc = (await isler!).map((r) => (r.status === 'rejected' ? String(r.reason) : 'tamam')).sort();
    assert.equal(sonuc.filter((s) => s === 'tamam').length, 1, JSON.stringify(sonuc));
    assert.match(sonuc.find((s) => s !== 'tamam')!, /yeniden sayın/u);
    assert.equal(await duran(), 'OP20/sartli=1');
  });
  test('kesirli hammaddede küsurat kaybı yoktur', async () => {
    await yeniFreze();
    const e = await emirAc(3, { birim: '2.5' });
    await op10(e, 3);
    const t = await gonder(e, 7.5);
    await basla(e.id);
    await karar(await ayir(e.id, 1), 'sartli_kabul');
    await say(e.id, 1);
    await hurdaEt('karar', e.id, 1);
    assert.equal(await duran(), 'OP10/eksi=-7.5 OP20/sartli=2.5 OP20/serbest=2.5');
    await alindi(t, '7.5');
    assert.equal(await duran(), 'OP20/sartli=2.5 OP20/serbest=2.5');
    assert.deepEqual(await hurdaCikisi(), [['serbest', 'lotlu', 2.5]]);
  });
  test('sorgu sayısı istasyondaki öteki emir ve şartlı satır sayısıyla artmaz', async () => {
    const olc = async (oteki: number): Promise<number> => {
      const [x] = await ikiEmir();
      await alindi(await gonder(x, 3), 3);
      for (let i = 0; i < oteki; i += 1) {
        const y = await emirAc(3, { ist: x.ist, parti: x.parti });
        await op10(y, 3);
        await alindi(await gonder(y, 3), 3);
        await kaliteYap(y, 1, 'sartli');
      }
      await basla(x.id);
      await say(x.id, 1);
      const [op, neden] = [await kisi('operator'), await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'")];
      let s = 0;
      await tx(async (db) => {
        const sayan = new Proxy(db, { get: (h, ad, alici) => {
          const d = Reflect.get(h, ad, alici) as unknown;
          return typeof d !== 'function' ? d : (...p: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...q: unknown[]) => unknown).apply(h, p); };
        } });
        await emirSayim(sayan, op, x.id, sayimGovdesi.parse({ tur: 'hurda', adet: 1, hurdaNedeniId: neden }), { ilkParca: 'gerekmez' });
      });
      return s;
    };
    const [bir, dort] = [await olc(1), await olc(4)];
    assert.ok(bir > 0);
    assert.equal(dort, bir);
  });
  }
});
