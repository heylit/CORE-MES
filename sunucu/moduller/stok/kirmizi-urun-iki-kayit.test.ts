import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { lotaDevret } from './servis/uretim-lotu.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// 5471: aynı lotta iki uygunsuzluk. İkincisi (b) kapanınca lot birincisini (a) bekler; o arada b'nin parçasından yapılan ürün a kapanırken görünür.
// W numaraları kabul satırlarıdır. Gösterim [serbest, bekleyen, kırmızı].
describe('5471: iki uygunsuzluklu lottan yapılmış parça (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = uygunsuzlukKarariOrtami('kirmizi_iki');
  const { ac, alindi, basla, emirAc, gonder, istek, kapat, kapatmayiDene, lotNo, malKabul, o, olur, op10, op30, say, sorulan, tx, yeniFreze, yer } = t;
  const TAMIR = 'Tamir (müşteri onaylı)', YENIDEN = 'Yeniden işle';
  let sira = 0;
  const kimlik = (): string => `orn-ik-${String(++sira)}`;
  const kalite = async (parti: number): Promise<number[]> => {
    const l = await o().vt.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1', [parti]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => l.find((x) => x.q === q)?.m ?? 0);
  };
  // 40 malzemenin 20'si son adımın istasyonunda; orada sayılan ürün kendi lotuna girer.
  const is = async (): Promise<Emir> => { await yeniFreze(); const e = await emirAc(20, { adimlar: 2 }); await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id); return e; };
  const urunu = async (e: Emir): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE uretim_emri_id = $1 AND id <> $2', [e.id, e.parti]))!.id;
  const adetle = async (k: string, mrb: string, adetler: Record<number, number> = {}): Promise<string> =>
    kapat(k, mrb, (await sorulan(k)).map((p) => ({ partiId: p.partiId, miktar: String(adetler[p.partiId] ?? 0) })));
  const soru = async (k: string) => (await sorulan(k)).map((p) => [p.partiId, p.redMiktar, p.onerilen]);
  // a lotun 8'ini, b kalan 32'sini alır.
  const ikili = async (): Promise<{ e: Emir; a: string; b: string }> => { const e = await is(), a = kimlik(), b = kimlik(); await ac(a, e.parti, 8); await ac(b, e.parti); return { e, a, b }; };
  const devret = (e: Emir, hedefParti: number, miktar: string, kaynakParti = e.parti): Promise<unknown> => tx((db) => lotaDevret(db, t.kisiler.get('yonetici')!, {
    malzemeId: yer.hm, konumId: e.ist.konum, kaynakParti, hedefParti, miktar, uretimEmriId: e.id, kalite: 'red', aciklama: 'ORN bölme',
  }));

  test('W1: ikincisi Tamir ile kapandıktan sonra yapılan ürün birincisi kapanırken sorulur, yazılan kadar serbest kalır', async () => {
    for (const [once, n, beklenen] of [[0, 4, [4, 0, 0]], [0, 2, [2, 0, 2]], [0, 0, [0, 0, 4]], [1, 4, [5, 0, 0]]] as const) {
      const e = await is(), a = kimlik(), b = kimlik();
      if (once > 0) await say(e.id, once);
      await ac(a, e.parti, 8); await ac(b, e.parti);
      assert.equal(await adetle(b, TAMIR), 'Parti karantinada kaldı: başka açık NCR tutuyor, adedi o kapanırken sorulur.');
      await say(e.id, 4);
      const urun = await urunu(e), lot = 36 - once;
      assert.deepEqual(await soru(a), [[e.parti, String(lot), undefined], [urun, '4', '']]);
      assert.deepEqual((await sorulan(a))[1]!.notlar, [`4 adet ${b} (${TAMIR}) ile ayrılan malzemeden yapıldı.`]);
      const uyari = await adetle(a, TAMIR, { [e.parti]: lot, [urun]: n });
      assert.equal(uyari, n === 4 ? '' : `Lot ${await lotNo(urun)}: ${String(4 - n)} adet bırakılmadı, kırmızı kaldı. Sonradan bırakmak için bu lota yeni uygunsuzluk açın.`);
      assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[lot, 0, 0], beklenen]);
    }
  });

  test('W2: ikincisinin kapanışında bırakılmayan ürün, sonra yapılanla birlikte yeniden sorulur', async () => {
    const { e, a, b } = await ikili();
    await say(e.id, 2);
    const urun = await urunu(e);
    assert.deepEqual(await soru(b), [[urun, '2', '']]);
    await adetle(b, TAMIR);
    await say(e.id, 4);
    assert.deepEqual(await soru(a), [[e.parti, '34', undefined], [urun, '6', '']]);
  });

  test('W3: ikincisi bırakmayan kararla kapandıysa ürün sorulmaz, nedeni söylenir', async () => {
    for (const [mrb, neden] of [
      [YENIDEN, (b: string) => `${b} (${YENIDEN}) ile ayrılan malzemeden yapıldı, kırmızı kaldı. Kararı için bu lota uygunsuzluk açın.`],
      ['Hurda', (b: string) => `${b} (Hurda) kararından sonra bu malzemeden yapıldı, kırmızı kaldı.`],
    ] as const) {
      const { e, a, b } = await ikili();
      await kapat(b, mrb);
      await say(e.id, 4);
      const urun = await urunu(e), l = await sorulan(a);
      assert.ok(l.every((p) => p.partiId !== urun), mrb);
      const uyari = await kapat(a, TAMIR, l.map((p) => ({ partiId: p.partiId, miktar: '0' })));
      assert.ok(uyari.includes(`Lot ${await lotNo(urun)}: 4 adet ${neden(b)}`), uyari);
      assert.deepEqual(await kalite(urun), [0, 0, 4]);
    }
  });

  test('W3: ikincisi açıkken birincisi kapanırsa ürünün onu beklediği söylenir, o kapanırken sorulur', async () => {
    const { e, a, b } = await ikili();
    await say(e.id, 4);
    const urun = await urunu(e);
    // Ürün b'nin parçasındandır; a yalnız lotu tutar.
    assert.deepEqual(await soru(a), []);
    assert.match(await adetle(a, TAMIR), new RegExp(`Lot ${await lotNo(urun)}: 4 adet ${b} açık olduğu için kırmızı kaldı; o kapanırken sorulur\\.`));
    assert.deepEqual(await soru(b), [[e.parti, '36', undefined], [urun, '4', '']]);
  });

  test('W4: birincisi Hurda ile kapanınca ürünün kırmızı kaldığı söylenir, kendi uygunsuzluğu sorar', async () => {
    for (const [mrb, neden, sorar] of [
      [TAMIR, () => 'bu malzemeden yapılmış, kırmızı kaldı. Kararı için bu lota uygunsuzluk açın.', '4'],
      ['Hurda', (b: string) => `${b} (Hurda) kararından sonra bu malzemeden yapıldı, kırmızı kaldı.`, undefined],
    ] as const) {
      const { e, a, b } = await ikili(), c = kimlik();
      await adetle(b, mrb);
      await say(e.id, 4);
      const urun = await urunu(e), uyari = await kapat(a, 'Hurda');
      assert.ok(uyari.includes(`Lot ${await lotNo(urun)}: 4 adet ${neden(b)}`), uyari);
      await ac(c, urun);
      assert.equal((await sorulan(c))[0]?.redMiktar, sorar, mrb);
    }
  });

  test('W5: birincisi "Yeniden işle" ile kapanınca ürün de sorulur, kontrol notu istenir', async () => {
    const { e, a, b } = await ikili();
    await adetle(b, TAMIR);
    await say(e.id, 4);
    const urun = await urunu(e), adetler = [{ partiId: e.parti, miktar: '36' }, { partiId: urun, miktar: '3' }];
    assert.deepEqual((await kapatmayiDene(a, YENIDEN)).govde.ayrinti?.karantinaPartileri?.map((p) => [p.partiId, p.redMiktar, p.onerilen]), [[e.parti, '36', ''], [urun, '4', '']]);
    assert.equal((await kapatmayiDene(a, YENIDEN, adetler, '')).durum, 400);
    await kapat(a, YENIDEN, adetler);
    assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[36, 0, 0], [3, 0, 1]]);
  });

  test('W6: iki basamak sonraki ürün de sorulur', async () => {
    await yeniFreze();
    const e = await emirAc(20, { op20Ham: true }), a = kimlik(), b = kimlik();
    await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id);
    const yan = await malKabul({ ...e, ist: yer.freze }, '40');
    await ac(b, yan, 30); await ac(a, yan);
    await adetle(b, TAMIR);
    await say(e.id, 5);
    await op30(e.id, 3);
    const urun = await urunu(e);
    assert.deepEqual(await soru(a), [[yan, '35', undefined], [e.parti, '2', ''], [urun, '3', '']]);
    await adetle(a, TAMIR, { [yan]: 35, [e.parti]: 2, [urun]: 3 });
    assert.deepEqual([(await kalite(yan))[2], (await kalite(e.parti))[2], await kalite(urun)], [0, 0, [3, 0, 0]]);
  });

  test('W7: ikincisi kapandıktan sonra başka lota taşınan parça sorulur, adedi boş gelir; "Hurda" ile kapanışta kaldığı söylenir', async () => {
    for (const mrb of [TAMIR, 'Hurda']) {
      const { e, a, b } = await ikili(), [anin, bnin] = [await malKabul(e, '10'), await malKabul(e, '10')];
      await adetle(b, TAMIR);
      // Lottan önce a'nın 8'i çıkar.
      await devret(e, anin, '8'); await devret(e, bnin, '5');
      if (mrb === 'Hurda') {
        const uyari = await kapat(a, mrb);
        assert.ok(uyari.includes(`Lot ${await lotNo(bnin)}: 5 adet ${b} (${TAMIR}) ile serbest bırakılabilir, kırmızı kaldı.`), uyari);
        continue;
      }
      const l = await sorulan(a);
      assert.deepEqual(l.map((p) => [p.partiId, p.redMiktar, p.onerilen, p.notlar]), [
        [e.parti, '27', undefined, undefined], [anin, '8', undefined, undefined], [bnin, '5', '', [`5 adet ${b} (${TAMIR}) ile ayrılmıştı.`]],
      ]);
      await adetle(a, TAMIR, { [e.parti]: 27, [anin]: 8, [bnin]: 5 });
      assert.deepEqual([await kalite(anin), await kalite(bnin), await kalite(e.parti)], [[18, 0, 0], [15, 0, 0], [27, 0, 0]]);
    }
  });

  test('W7: taşınan parçanın kaydı "Yeniden işle" ile kapanmışsa sorulmaz, nedeni ve kontrol yolu söylenir', async () => {
    for (const mrb of [TAMIR, 'Hurda']) {
      const { e, a, b } = await ikili(), [anin, bnin] = [await malKabul(e, '10'), await malKabul(e, '10')];
      await kapat(b, YENIDEN);
      await devret(e, anin, '8'); await devret(e, bnin, '5');
      if (mrb === TAMIR) assert.ok((await soru(a)).every(([p]) => p !== bnin));
      const uyari = mrb === TAMIR ? await adetle(a, mrb) : await kapat(a, mrb);
      assert.ok(uyari.includes(`Lot ${await lotNo(bnin)}: 5 adet ${b} (${YENIDEN}) ile ayrılmış, kırmızı kaldı. Kontrolü geçince bu lota yeni uygunsuzluk açıp "${YENIDEN}" ile kapatın.`), uyari);
      assert.deepEqual(await kalite(bnin), [10, 0, 5]);
    }
  });

  test('W8: parçanın uğradığı ama kırmızısı yalnız başka kaydın olan lot sorulmaz ve söylenmez', async () => {
    for (const [mrb, cAcik] of [[TAMIR, false], [TAMIR, true], ['Hurda', false], ['Hurda', true]] as const) {
      const e = await is(), a = kimlik(), b = kimlik(), c = kimlik(), ugranan = await malKabul(e, '10');
      await ac(b, e.parti, 12); await ac(a, e.parti);
      await adetle(b, TAMIR);
      await devret(e, ugranan, '5');
      await devret(e, e.parti, '5', ugranan);
      await ac(c, ugranan);
      if (!cAcik) await adetle(c, TAMIR);
      assert.deepEqual(await kalite(ugranan), [0, 0, 10]);
      if (mrb === TAMIR) assert.deepEqual(await soru(a), [[e.parti, '40', undefined]]);
      const uyari = mrb === TAMIR ? await adetle(a, mrb, { [e.parti]: 40 }) : await kapat(a, mrb);
      assert.equal(uyari, '', `${mrb}, c ${cAcik ? 'açık' : 'kapalı'}`);
      assert.deepEqual(await kalite(ugranan), [0, 0, 10]);
    }
  });

  test('W10: ters sıra ve üç kayıt aynı sonucu verir', async () => {
    for (const duzen of ['ters', 'üç'] as const) {
      const e = await is(), a = kimlik(), b = kimlik(), c = kimlik();
      if (duzen === 'ters') { await ac(b, e.parti, 30); await ac(a, e.parti); } else { await ac(b, e.parti, 24); await ac(c, e.parti, 4); await ac(a, e.parti); }
      await adetle(b, TAMIR);
      if (duzen === 'üç') await adetle(c, TAMIR);
      await say(e.id, 4);
      await say(e.id, 4);
      const urun = await urunu(e);
      assert.deepEqual(await soru(a), [[e.parti, '32', undefined], [urun, '8', '']], duzen);
      assert.equal((await sorulan(a))[1]!.notlar!.length, duzen === 'ters' ? 1 : 2, 'ürün yalnız kapanmış kayıtların parçasındandır');
      await adetle(a, TAMIR, { [e.parti]: 32, [urun]: 8 });
      assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[32, 0, 0], [8, 0, 0]], duzen);
    }
  });

  test('W11: pencere açıkken yapılan ürün yeniden sorulur, hiçbir şey yazılmaz', async () => {
    const { e, a, b } = await ikili();
    await adetle(b, TAMIR);
    const once = (await sorulan(a)).map((p) => ({ partiId: p.partiId, miktar: '36' }));
    await say(e.id, 4);
    const c = await kapatmayiDene(a, TAMIR, once);
    assert.equal(c.durum, 409);
    assert.equal(c.govde.ayrinti?.karantinaPartileri?.length, 2);
    assert.deepEqual([await kalite(e.parti), await kalite(await urunu(e))], [[0, 0, 36], [0, 0, 4]]);
  });

  test('W13: b\'nin parçasını sayan kayıt (5385) da ürünü tutar: açıksa o kapanırken sorulur, "Hurda" ise nedeni söylenir, "Yeniden işle" ise sorulur', async () => {
    for (const [mrb, neden] of [[null, 'açık olduğu için kırmızı kaldı; o kapanırken sorulur.'], ['Hurda', '(Hurda) kaydının saydığı lottan yapıldı, kırmızı kaldı. Kararı için bu lota uygunsuzluk açın.'], [YENIDEN, null]] as const) {
      const { e, a, b } = await ikili(), c = kimlik();
      // c, miktarı boş olduğu için lotun kırmızısını sayar.
      await ac(c, e.parti);
      await adetle(b, TAMIR);
      if (mrb !== null) await kapat(c, mrb);
      await say(e.id, 4);
      const urun = await urunu(e), l = await sorulan(a);
      assert.equal(l.find((p) => p.partiId === urun)?.onerilen, neden === null ? '' : undefined, JSON.stringify(l));
      const uyari = await kapat(a, TAMIR, l.map((p) => ({ partiId: p.partiId, miktar: p.partiId === urun ? '4' : '0' })));
      if (neden !== null) assert.ok(uyari.includes(`Lot ${await lotNo(urun)}: 4 adet ${c} ${neden}`), uyari);
      assert.deepEqual(await kalite(urun), neden === null ? [4, 0, 0] : [0, 0, 4]);
      if (mrb === null) assert.equal((await soru(c)).find(([p]) => p === urun)?.[1], '4');
    }
  });

  test('W14: ürün lotunun kendi açık uygunsuzluğu varken a kapanınca söylenir, o kayıt kapanırken sorulur', async () => {
    for (const mrb of [TAMIR, 'Hurda']) {
      const { e, a, b } = await ikili(), c = kimlik();
      await adetle(b, TAMIR);
      await say(e.id, 4);
      const urun = await urunu(e);
      await ac(c, urun);
      if (mrb === TAMIR) assert.deepEqual(await soru(a), [[e.parti, '36', undefined]]);
      assert.match(mrb === TAMIR ? await adetle(a, mrb, { [e.parti]: 36 }) : await kapat(a, mrb), /başka açık NCR tutuyor, adedi o kapanırken sorulur/);
      assert.equal((await soru(c))[0]?.[1], '4');
      await adetle(c, TAMIR, { [urun]: 4 });
      assert.deepEqual(await kalite(urun), [4, 0, 0], mrb);
    }
  });

  test('W15: üründen çıkan parça sorulan adetten düşer', async () => {
    const { e, a, b } = await ikili();
    await adetle(b, TAMIR);
    await say(e.id, 4);
    const urun = await urunu(e), s = (await o().vt.tek<{ m: number; k: number }>('SELECT malzeme_id::int AS m, konum_id::int AS k FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0', [urun]))!;
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: s.m, konumId: s.k, partiId: urun, miktar: '1', cikisNedeni: 'fire', kaliteDurumu: 'red', aciklama: 'ORN' }));
    assert.deepEqual(await soru(a), [[e.parti, '36', undefined], [urun, '3', '']]);
    await adetle(a, TAMIR, { [e.parti]: 36, [urun]: 3 });
    assert.deepEqual(await kalite(urun), [3, 0, 0]);
  });

  test('W16: yan malzemesi de uygunsuz ürün, onun uygunsuzluğu kapanana kadar bekler', async () => {
    await yeniFreze();
    const e = await emirAc(20, { op20Ham: true }), a = kimlik(), b = kimlik(), x = kimlik();
    await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id);
    const yan = await malKabul({ ...e, ist: yer.freze }, '40');
    await ac(a, e.parti, 8); await ac(b, e.parti); await ac(x, yan);
    await adetle(b, TAMIR);
    await say(e.id, 5);
    await op30(e.id, 3);
    const urun = await urunu(e);
    assert.ok((await soru(a)).every(([p]) => p !== urun));
    assert.match(await adetle(a, TAMIR), new RegExp(`Lot ${await lotNo(urun)}: 3 adet ${x} açık olduğu için kırmızı kaldı; o kapanırken sorulur`));
    assert.deepEqual((await soru(x)).find(([p]) => p === urun), [urun, '3', '']);
  });

  test('W17: lotu iki iş kullanıyorsa, birinin emriyle açılmış a kapanırken ötekinin ürünü de sorulur', async () => {
    await yeniFreze();
    const hazir = async (g: Parameters<typeof emirAc>[1] = {}): Promise<Emir> => { const e = await emirAc(20, { adimlar: 2, ...g }); await op10(e, 20); await alindi(await gonder(e, 20), 20); return e; };
    const e = await hazir(), e2 = await hazir({ ist: e.ist, parti: e.parti }), a = kimlik(), b = kimlik();
    await ac(a, e.parti, 8, e); await ac(b, e.parti);
    await adetle(b, TAMIR);
    await basla(e2.id);
    await say(e2.id, 2);
    const urun = await urunu(e2);
    assert.deepEqual((await soru(a)).find(([p]) => p === urun), [urun, '2', '']);
  });
});
