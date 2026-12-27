import assert from 'node:assert/strict';
import { describe } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { geriCevirmePaylari } from './servis/geri-cevirme-payi.ts';
import { kaliteDegistir, partiKaliteDurumuYap } from './servis/hareket.ts';

// 4989: aynı lotta birden çok işin parçası durur, kalite durumları ayrıdır. Sayı düşünce işin kendi parçası geri döner, başka işinki değil.
// Rota: OP 10 torna, OP 20 freze, OP 30. Veriler uydurmadır (ORN-).
type Satirlar = Partial<Record<KaliteDurumu, number>>;
for (const bolum of [0, 1]) describe(`stok: sayı düşünce işin kendi parçası döner, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { yer, alindi, basla, bitir, denge, dus, ekle, emirAc, gonder, kisi, kisiler, kolAyir, makineEkle, o, op10, redde, say, sayimi, statu, tx, urunGonder, yeniFreze } = ayrilanParcaOrtami(`stok_azalispayi_${bolum}`);

  const satirlar = async (op: 10 | 20, partiId?: number | null): Promise<Satirlar> => Object.fromEntries((await o().vt.sorgu<{ k: KaliteDurumu; m: number }>(
    `SELECT kalite_durumu AS k, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND ($4 OR parti_id IS NOT DISTINCT FROM $5::int)
      GROUP BY 1 HAVING sum(miktar) <> 0 ORDER BY 1`, [yer.hm, yer.freze.konum, statu.get(op), partiId === undefined, partiId ?? null])).map((x) => [x.k, x.m]));
  const cevir = (emir: number | null, partiId: number, kaynak: KaliteDurumu, hedef: KaliteDurumu, miktar: number) => tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
    malzemeId: yer.hm, konumId: yer.freze.konum, partiId, statuId: statu.get(20)!, kaynak, hedef, miktar: BigInt(Math.round(miktar * 1000)), uretimEmriId: emir, aciklama: 'ORN' }));
  const makineAyir = async (id: number): Promise<void> => {
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 20', [id, await makineEkle(yer.freze.id)]);
  };
  // Hepsi aynı lotta (ayriLot: her iş kendi lotunda), OP 20'de sayılmış, parçalar frezede serbest.
  const isler = async (adetler: readonly number[], g: { birim?: string; ayriLot?: true } = {}): Promise<Emir[]> => {
    await yeniFreze();
    const l: Emir[] = [];
    for (const adet of adetler) {
      const e = await emirAc(adet, { oncekiIstasyondan: true, ...(g.birim ? { birim: g.birim } : {}), ...(l[0] && !g.ayriLot ? { ist: l[0].ist, parti: l[0].parti } : {}) });
      if (l.length > 0) await makineAyir(e.id);
      l.push(e);
    }
    for (const [i, e] of l.entries()) { await op10(e, adetler[i]!); await basla(e.id); await say(e.id, adetler[i]!); }
    return l;
  };

  test('K1, K2: birinin parçası şartlıyken sayısı düşünce kendi şartlısı döner; ötekinin serbesti durur, o da sonra döner', async () => {
    const [a, b] = await isler([5, 5]) as [Emir, Emir];
    await cevir(a.id, a.parti, 'serbest', 'sartli', 5);
    await dus(a.id, 5);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 5 }, { sartli: 5 }]);
    await dus(b.id, 5);
    assert.deepEqual([await satirlar(20), await satirlar(10), await sayimi(a.id, 20), await sayimi(b.id, 20)], [{}, { serbest: 5, sartli: 5 }, 0, 0]);
    await denge();
  });
  for (const birim of ['1', '2.5']) {
    test(`K3, E8: işin iki satırda parçası varsa önce serbesti, sonra şartlısı döner (parça başına ${birim})`, async () => {
      const x = Number(birim);
      const [a, b] = await isler([5, 5], { birim }) as [Emir, Emir];
      await cevir(a.id, a.parti, 'serbest', 'sartli', 2 * x);
      await dus(a.id, 4);
      assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 5 * x, sartli: x }, { serbest: 3 * x, sartli: x }]);
      await dus(b.id, 5);
      await dus(a.id, 1);
      assert.deepEqual([await satirlar(20), await satirlar(10)], [{}, { serbest: 8 * x, sartli: 2 * x }]);
      await denge();
    });
  }
  test('K4: şartlı olan öteki işinkiyse kendi serbesti döner', async () => {
    const [a, b] = await isler([5, 5]) as [Emir, Emir];
    await cevir(b.id, a.parti, 'serbest', 'sartli', 5);
    await dus(a.id, 5);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ sartli: 5 }, { serbest: 5 }]);
  });
  test('K5: işler ayrı lottaysa şartlı olsa da kendi lotundan döner', async () => {
    const [a, b] = await isler([5, 5], { ayriLot: true }) as [Emir, Emir];
    await cevir(a.id, a.parti, 'serbest', 'sartli', 5);
    await dus(a.id, 5);
    assert.deepEqual([await satirlar(20, a.parti), await satirlar(20, b.parti), await satirlar(10, a.parti)], [{}, { serbest: 5 }, { sartli: 5 }]);
  });
  test('K6: lotun tamamı emir yazılmadan şartlıya çevrildiyse sayı yine düşer', async () => {
    const [a, b] = await isler([5, 5]) as [Emir, Emir];
    await cevir(null, a.parti, 'serbest', 'sartli', 10);
    await dus(a.id, 5);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ sartli: 5 }, { sartli: 5 }]);
    await dus(b.id, 5);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{}, { sartli: 10 }]);
    await denge();
  });
  for (const ters of [false, true]) {
    test(`E3, E4: kimin parçasının çevrildiği bilinmiyorsa ikisi de sıfıra iner (${ters ? 'ikinci' : 'birinci'} iş önce)`, async () => {
      for (const [emirli, kalite, adet] of [[false, 'sartli', 5], [true, 'red', 7]] as const) {
        const l = await isler([5, 5]);
        await cevir(emirli ? l[0]!.id : null, l[0]!.parti, 'serbest', kalite, adet);
        for (const e of ters ? [...l].reverse() : l) await dus(e.id, 5);
        assert.deepEqual([await satirlar(20), await satirlar(10)], [{}, { serbest: 10 - adet, [kalite]: adet }]);
        await denge();
      }
    });
  }
  test('E1: işin red parçası emirsiz serbest bırakıldıysa serbest döner; ötekinin reddi durur', async () => {
    const [a, b] = await isler([5, 5]) as [Emir, Emir];
    await cevir(a.id, a.parti, 'serbest', 'red', 5);
    await cevir(null, a.parti, 'red', 'serbest', 5);
    await cevir(b.id, a.parti, 'serbest', 'red', 5);
    await dus(a.id, 5);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ red: 5 }, { serbest: 5 }]);
    await dus(b.id, 5);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{}, { serbest: 5, red: 5 }]);
    await denge();
  });
  for (const emirle of [true, false]) {
    test(`E2: uygunsuzluk ${emirle ? 'işin emriyle' : 'yalnız lotla'} açılıp serbest bırakılarak kapanınca işin serbesti döner, ötekinin reddi durur`, async () => {
      const [a, b] = await isler([5, 5]) as [Emir, Emir];
      const red = (uretimEmriId: number | null) => tx((db) => partiKaliteDurumuYap(db, kisiler.get('yonetici')!, { partiId: a.parti, hedef: 'red', aciklama: 'ORN', uretimEmriId,
        satirlar: [{ konumId: yer.freze.konum, statuId: statu.get(20)!, kaliteDurumu: 'serbest', miktar: '5' }] }));
      await red(emirle ? a.id : null);
      await tx((db) => partiKaliteDurumuYap(db, kisiler.get('yonetici')!, { partiId: a.parti, hedef: 'serbest', aciklama: 'ORN' }));
      assert.deepEqual(await satirlar(20), { serbest: 10 });
      await red(b.id);
      await dus(a.id, 5);
      assert.deepEqual([await satirlar(20), await satirlar(10)], [{ red: 5 }, { serbest: 5 }]);
      await denge();
    });
  }
  test('K7: karar bekleyen parça da kendi payı kadar döner', async () => {
    const [a, b] = await isler([5, 5]) as [Emir, Emir];
    await cevir(a.id, a.parti, 'serbest', 'karar_bekliyor', 2);
    await cevir(b.id, a.parti, 'serbest', 'karar_bekliyor', 5);
    await dus(a.id, 4);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ karar_bekliyor: 6 }, { serbest: 3, karar_bekliyor: 1 }]);
  });
  test('K8: katılmış kolun şartlısı da işindir; ötekinin serbestine dokunulmaz', async () => {
    await yeniFreze();
    const a = await emirAc(5, { oncekiIstasyondan: true });
    const b = await emirAc(5, { oncekiIstasyondan: true, ist: a.ist, parti: a.parti });
    await makineAyir(b.id);
    for (const e of [a, b]) await op10(e, 5);
    const kol = await kolAyir(a.id, 2);
    await alindi(await gonder(a, 2, { uretimEmriId: kol }), 2);
    for (const [id, n] of [[a.id, 3], [b.id, 5], [kol, 2]] as const) { await basla(id); await say(id, n); }
    await cevir(kol, a.parti, 'serbest', 'sartli', 2);
    await bitir(kol);
    await urunGonder(a, 2);
    await dus(a.id, 3);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 7 }, { serbest: 1, sartli: 2 }]);
    await denge();
  });
  test('E6: süren kolun parçası geldiği işin adıyla şartlıya çevrildiyse o satırdan döner; ötekininki durur', async () => {
    await yeniFreze();
    const a = await emirAc(4, { oncekiIstasyondan: true });
    const b = await emirAc(5, { oncekiIstasyondan: true, ist: a.ist, parti: a.parti });
    await makineAyir(b.id);
    await op10(a, 4);
    await op10(b, 5);
    const kol = await kolAyir(a.id, 2);
    await alindi(await gonder(a, 2, { uretimEmriId: kol }), 2);
    for (const [id, n] of [[kol, 2], [b.id, 5]] as const) { await basla(id); await say(id, n); }
    await cevir(a.id, a.parti, 'serbest', 'sartli', 2);
    await dus(kol, 2);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 5 }, { sartli: 2 }]);
    await denge();
  });
  test('K9: işin yola çıkan şartlısı ayrılmıştır; kalan şartlısı döner', async () => {
    const [a] = await isler([5, 5]) as [Emir, Emir];
    await cevir(a.id, a.parti, 'serbest', 'sartli', 5);
    await gonder({ ...a, ist: yer.freze }, 2, { statuId: statu.get(20)!, kaliteDurumu: 'sartli', hedef: { istasyonId: yer.depo.id } });
    await redde(a.id, 4, /^OP 20: 2 adet bu istasyondan ayrıldı/u);
    await dus(a.id, 3);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 5, sartli: 2 }, { sartli: 3 }]);
  });
  test('E5: iş adına öteki işin serbesti yola çıktıysa iş kendi şartlısından, öteki iş kalanlardan döner', async () => {
    const [a, b] = await isler([5, 5]) as [Emir, Emir];
    await cevir(a.id, a.parti, 'serbest', 'sartli', 5);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
    await urunGonder(a, 2);
    await redde(a.id, 4, /^OP 20: 2 adet bu istasyondan ayrıldı/u);
    await dus(a.id, 3);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 5, sartli: 2 }, { sartli: 3 }]);
    await dus(b.id, 5);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 2 }, { serbest: 3, sartli: 5 }]);
  });
  test('K10: alınmadan sayılan kısım önce eksiyi kapatır, kalan kendi şartlısından döner', async () => {
    await yeniFreze();
    const a = await emirAc(10, { oncekiIstasyondan: true });
    const b = await emirAc(5, { oncekiIstasyondan: true, ist: a.ist, parti: a.parti });
    await makineAyir(b.id);
    await op10(a, 10);
    await op10(b, 5);
    await gonder(a, 7);
    for (const [e, n] of [[b, 5], [a, 10]] as const) { await basla(e.id); await say(e.id, n); }
    assert.deepEqual([await satirlar(20, null), await satirlar(20, a.parti), await satirlar(10)], [{ serbest: 7 }, { serbest: 8 }, { serbest: -7 }]);
    await cevir(a.id, a.parti, 'serbest', 'sartli', 3);
    await dus(a.id, 10);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 5 }, { sartli: 3 }]);
    await denge();
  });
  test('K11: iki işin sayısı aynı anda düşer; her biri kendi parçasını geri alır', async () => {
    for (let tur = 0; tur < 4; tur += 1) {
      const [a, b] = await isler([5, 5]) as [Emir, Emir];
      await cevir(a.id, a.parti, 'serbest', 'sartli', 5);
      await Promise.all((tur % 2 === 0 ? [a, b] : [b, a]).map((e) => dus(e.id, 3)));
      assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 2, sartli: 2 }, { serbest: 3, sartli: 3 }]);
      await denge();
    }
  });
  test('K12: okutulan kartın lotu dışına çıkılmaz; lotun içinde işin kendi parçası döner', async () => {
    await yeniFreze();
    const a = await emirAc(6, { oncekiIstasyondan: true });
    const b = await emirAc(5, { oncekiIstasyondan: true, ist: a.ist });
    await makineAyir(b.id);
    // Hammadde lotlarından A'nınkinde 4 parça kalmıştır: A'nın 2 parçası B'nin lotundan işlenir.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 4 WHERE malzeme_id = $1 AND parti_id = $2', [yer.hm, a.parti]);
    for (const [e, n] of [[a, 6], [b, 5]] as const) { await op10(e, n); await basla(e.id); await say(e.id, n); }
    assert.deepEqual([await satirlar(20, a.parti), await satirlar(20, b.parti)], [{ serbest: 4 }, { serbest: 7 }]);
    await cevir(a.id, b.parti, 'serbest', 'sartli', 2);
    const kart = await ekle('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id) VALUES ($1, 71, $2, $3, $4) RETURNING id', [a.id, yer.hm, b.parti, kisiler.get('yonetici')]);
    const op = await kisi('operator');
    const kartla = (adet: number) => tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, a.id, sayimGovdesi.parse({ tur: 'saglam', adet: -adet, refakatPartisiId: kart }), { ilkParca: 'gerekmez' })));
    await kartla(2);
    assert.deepEqual([await satirlar(20, a.parti), await satirlar(20, b.parti), await satirlar(10)], [{ serbest: 4 }, { serbest: 5 }, { sartli: 2 }]);
  });
  test('K13: üç iş, üç kalite durumu; hepsi sırayla sıfıra inince satırda artık kalmaz', async () => {
    const [a, b, c] = await isler([3, 4, 5]) as [Emir, Emir, Emir];
    await cevir(a.id, a.parti, 'serbest', 'sartli', 3);
    await cevir(c.id, a.parti, 'serbest', 'red', 5);
    for (const [e, n, kalan] of [[c, 5, { serbest: 4, sartli: 3 }], [a, 3, { serbest: 4 }], [b, 4, {}]] as const) {
      await dus(e.id, n);
      assert.deepEqual(await satirlar(20), kalan);
    }
    assert.deepEqual(await satirlar(10), { serbest: 4, sartli: 3, red: 5 });
    await denge();
  });
  test('K14: yeniden sayılıp yeniden düşürülünce yine aynı satır döner', async () => {
    const [a] = await isler([5, 5]) as [Emir, Emir];
    await cevir(a.id, a.parti, 'serbest', 'sartli', 5);
    for (let tur = 0; tur < 2; tur += 1) {
      await dus(a.id, 5);
      assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 5 }, { sartli: 5 }]);
      await say(a.id, 5);
      assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 5, sartli: 5 }, {}]);
    }
    await denge();
  });
  test('işin henüz işlenmemiş, serbest duran parçası sayılmış parçasının yerine geçmez', async () => {
    await yeniFreze();
    const a = await emirAc(8);
    const b = await emirAc(5, { ist: a.ist, parti: a.parti });
    await makineAyir(b.id);
    for (const [e, adet, sayilan] of [[a, 8, 5], [b, 5, 5]] as const) {
      await op10(e, adet);
      await alindi(await gonder(e, adet), adet);
      await basla(e.id);
      await say(e.id, sayilan);
    }
    await cevir(a.id, a.parti, 'serbest', 'sartli', 5);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 5, sartli: 5 }, { serbest: 3 }]);
    await dus(a.id, 5);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 5 }, { serbest: 3, sartli: 5 }]);
    await denge();
  });
  test('emirsiz serbest bırakılan parça önce iptal edilmiş işinkidir; açık işin reddi kendisinde kalır', async () => {
    const [a, c] = await isler([5, 5]) as [Emir, Emir];
    for (const e of [a, c]) await cevir(e.id, a.parti, 'serbest', 'red', 5);
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await db.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [c.id]);
      await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    });
    await cevir(null, a.parti, 'red', 'serbest', 5);
    await dus(a.id, 5);
    assert.deepEqual([await satirlar(20), await satirlar(10)], [{ serbest: 5 }, { red: 5 }]);
    await denge();
  });
  test('K16: tek satırda ek okuma yok; okuma sayısı işlerin sayısıyla artmaz', async () => {
    const olc = async (adetler: readonly number[], g: { satir: 1 | 2 }): Promise<number> => {
      const l = await isler(adetler);
      let s = 0;
      const sayan = new Proxy(o().vt as Db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      const satir = (kaliteDurumu: KaliteDurumu) => ({ partiId: l[0]!.parti, kaliteDurumu, serbest: '5' });
      await geriCevirmePaylari(sayan, { malzemeId: yer.hm, konumId: yer.freze.konum, statuId: statu.get(20)! }, l[0]!.id, g.satir === 1 ? [satir('serbest')] : [satir('serbest'), satir('sartli')]);
      return s;
    };
    assert.equal(await olc([1, 1], { satir: 1 }), 0);
    assert.equal(await olc([1, 1, 1, 1], { satir: 2 }), await olc([1, 1], { satir: 2 }));
  });
  test('son adımda ürün işin kendi lotundadır: aynı hammaddeden işlenen öteki işin ürünü durur', async () => {
    await yeniFreze();
    const a = await emirAc(5, { oncekiIstasyondan: true, adimlar: 2 });
    const b = await emirAc(5, { oncekiIstasyondan: true, adimlar: 2, ist: a.ist, parti: a.parti });
    await makineAyir(b.id);
    for (const e of [a, b]) { await op10(e, 5); await basla(e.id); await say(e.id, 5); }
    const urunleri = async (id: number) => (await o().vt.tek<{ m: number }>('SELECT COALESCE(sum(b.miktar), 0)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1', [id]))!.m;
    assert.deepEqual([await urunleri(a.id), await urunleri(b.id)], [5, 5]);
    await dus(a.id, 5);
    assert.deepEqual([await urunleri(a.id), await urunleri(b.id)], [0, 5]);
    await denge();
  });
});
