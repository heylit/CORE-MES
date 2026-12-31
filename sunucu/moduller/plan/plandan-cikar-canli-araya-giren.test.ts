import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { CalismaGonderCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { plandanCikarOrtami } from './plandan-cikar-canli-ortak.test.ts';

// 5388: çıkarma ile canlıya alma arasına giren değişiklik; fason, bölünmüş ve terminale gönderilmiş iş. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): plandan çıkarılan emir ve araya giren değişiklik', () => {
  const o = plandanCikarOrtami();
  const { c, tamam, istek, yeniAdim, isEmirleriAc, temizle, planla, calismaOku, calismaKaydet, CANLIYA, govde, yayinla, taslagim, tasi, diz, fark, gorulen, vt, GEREKCE, gun, fasoncu, ist, makine, s, emir, canli, satir, cikar, onizle, canliyaAl, ucEmir, baslat } = o;

  test('K14: önizlemeden sonra ya da onay beklerken başlayan işin yeri silinmez, uyarıda adı yazar', async () => {
    const [a, b, d] = await ucEmir();
    await cikar([a.k, b.k]);
    const g = await gorulen();
    await onizle();
    // Plandaki çeyrek saatinde başlayan işin yeri değişmez, taslak bayatlamaz; yeri kesin değişsin diye başlama bir saat öncedir.
    await baslat(a.is[0]!, '1 hour');
    // 5527: başlama kişinin taslağını bayatlatmaz; çıkarma yayınlanır, başlayan iş yerinde kalır.
    const y0 = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', CANLIYA, govde(g));
    assert.ok(y0.uyarilar!.some((x) => x.includes('bu arada başlayan') && x.includes(`${a.no} OP 10`)), JSON.stringify(y0.uyarilar));
    assert.deepEqual(await canli(), [a.is[0]!, ...d.is]);

    // Aynısı taslak ortak plana uygulandıktan sonra, başlayan işin yeri ortak planda da yokken.
    const [a2, b2, d2] = await ucEmir();
    await cikar([a2.k, b2.k]);
    await baslat(a2.is[0]!, '1 hour');
    await tamam(c.planlama, 'POST', '/plan/taslagim/uygula', { taslakSurumu: (await taslagim()).taslak!.surum });
    const k = await calismaOku(), { [`${a2.k}.10`]: _, ...ops } = k.calisma.plan!.ops;
    const y = await yayinla({ calismaSurumu: await calismaKaydet({ ...k.calisma, plan: { ...k.calisma.plan!, ops } } as typeof k.calisma, k.surum) });
    assert.ok(y.uyarilar!.some((x) => x.includes('bu arada başlayan') && x.includes(`${a2.no} OP 10`)), JSON.stringify(y.uyarilar));
    assert.deepEqual(await canli(), [a2.is[0]!, ...d2.is]);

    const [e, f, h] = await ucEmir();
    await cikar([e.k, f.k]);
    const t = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Deneme', ...await gorulen() });
    // Sonraki adımı başlamış, öncekisi başlamamış emir.
    await baslat(e.is[1]!);
    const r = await tamam<{ uyarilar?: string[] }>(c.yonetici, 'POST', `/plan/senaryolar/${String(t.taslak.id)}/canliya-al`, { surum: t.taslak.surum, dortSaatGerekcesi: GEREKCE });
    assert.ok(r.uyarilar!.some((x) => x.includes(`${e.no} OP 20`)), JSON.stringify(r.uyarilar));
    assert.deepEqual(await canli(), [e.is[1]!, ...h.is]);
  });

  test('K14: terminalde hazırlığı başlamış iş de çıkar, adı önizlemede ve canlıya alırken uyarıda yazar', async () => {
    const [a, b, d] = await ucEmir();
    await s().sorgu("INSERT INTO uretim_olayi (emir_id, is_emri_id, istasyon_id, kisi_id, olay, zaman) SELECT uretim_emri_id, id, $2, (SELECT min(id) FROM kisi), 'ayar', now() FROM uretim_emirleri_is_emri WHERE id = $1", [a.is[0]!, ist('C')!.id]);
    await cikar([a.k, b.k]);
    const uyari = `Plandan çıkarılan işin terminalde hazırlığı başlamış; iş canlıdan yine kalkar: ${a.no} OP 10.`;
    const say = (l: readonly string[] | undefined) => (l ?? []).filter((x) => x === uyari).length;
    assert.equal(say((await onizle()).uyarilar), 1);
    assert.equal(say((await canliyaAl()).uyarilar), 1);
    assert.deepEqual(await canli(), d.is);
  });

  test('K14: başlatma ile canlıya alma aynı anda: canlıya alma başlatmanın bitmesini bekler ve başlayan işin yerini silmez', async () => {
    const [a, b, d] = await ucEmir();
    await cikar([a.k]);
    const t = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Deneme', ...await gorulen() });
    let bekleyen: Promise<{ uyarilar?: string[] }> | null = null;
    await vt().tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1) FOR UPDATE', [a.is[0]!]);
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [a.is[0]!]);
      bekleyen = tamam(c.yonetici, 'POST', `/plan/senaryolar/${String(t.taslak.id)}/canliya-al`, { surum: t.taslak.surum, dortSaatGerekcesi: GEREKCE });
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      for (let i = 0; ; i += 1) {
        assert.ok(i < 400, 'canlıya alma emrin kilidini beklemeli');
        const n = (await s().tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))', [pid]))!.n;
        if (n > 0) break;
        await new Promise((r) => { setTimeout(r, 25); });
      }
    });
    const y = await bekleyen!;
    assert.ok(y.uyarilar!.some((x) => x.includes(`${a.no} OP 10`)));
    assert.deepEqual(await canli(), [a.is[0]!, ...b.is, ...d.is]);
  });

  test('K21: onay beklerken başka canlıya alma girer; "canlı değişti" kabul edilince çıkarılan yine silinir, aradaki değişiklik korunur', async () => {
    const [a, b, d] = await ucEmir();
    await cikar([a.k]);
    const t = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Deneme', ...await gorulen() });
    await s().sorgu("UPDATE plan_yerlesimi SET baslangic = baslangic + interval '30 days', bitis = bitis + interval '30 days' WHERE is_emri_id = $1", [a.is[1]!]);
    await s().sorgu('UPDATE plan_durumu SET surum = surum + 1');
    const yol = `/plan/senaryolar/${String(t.taslak.id)}/canliya-al`, g = { surum: t.taslak.surum, dortSaatGerekcesi: GEREKCE };
    assert.equal((await istek(c.yonetici, 'POST', yol, g)).statusCode, 409);
    await tamam(c.yonetici, 'POST', yol, { ...g, cakismalariKabul: true });
    assert.deepEqual(await canli(), [...b.is, ...d.is]);
  });

  test('K24, K4: gönderilmemiş son fason çıkınca dönüş kaydı kalkar; gönderilmişse fason ve dönüşü değişmez, sonraki adım çıkar', async () => {
    const donusler = async () => (await vt().tx((db) => db.sorgu<{ id: number; donus: Date }>('SELECT is_emri_id AS id, donus FROM plan_fason_donusu ORDER BY 1')));
    const fason = yeniAdim({ ad: 'ORN Kaplama', kaynak: { tur: 'fason', id: fasoncu['Kaplama']! }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3, bilesenler: [] } as never);
    try {
      await o.firmaAyari('Kaplama', o.VARDIYA_ARASI);
      await temizle();
      const [i1, i2] = await isEmirleriAc([yeniAdim({ kaynak: ist('D') }), fason], 10, gun(20)) as [number, number];
      await isEmirleriAc([yeniAdim({ kaynak: ist('C') })], 10, gun(20));
      await yayinla({ calismaSurumu: await planla() });
      const a = await emir([i1, i2]);
      assert.deepEqual((await donusler()).map((x) => x.id), [i2]);
      await cikar([a.k]);
      await canliyaAl();
      assert.deepEqual([(await donusler()).filter((x) => x.id === i2), (await canli()).includes(i1)], [[], false]);
      assert.equal((await o.emirBitisleri()).get(a.no)?.bitis ?? null, null, 'emir bitişi eski tarihi göstermez');

      await temizle();
      const [j1, j2, j3] = await isEmirleriAc([yeniAdim({ kaynak: ist('D') }), fason, yeniAdim({ ad: 'ORN son', kaynak: ist('E'), bilesenler: [] })], 10, gun(20)) as [number, number, number];
      await s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '3 days', bitis = now() - interval '2 days', saglam_adet = 10 WHERE id = $1", [j1]);
      await s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() - interval '1 day' WHERE id = $1", [j2]);
      await yayinla({ calismaSurumu: await planla() });
      const e = await emir([j1, j2, j3]);
      const fasonYeri = async () => { const r = (await calismaOku()).calisma.plan!.ops[`${e.k}.20`]!; return [r.S, r.C]; };
      const once = await fasonYeri();
      assert.ok((await canli()).includes(j3));
      await cikar([e.k]);
      await canliyaAl();
      assert.deepEqual([(await canli()).includes(j3), await fasonYeri()], [false, once]);
    } finally { await o.firmaAyari('Kaplama', o.VARSAYILAN); }
  });

  test('K6: elle bölünmüş iş canlıdan parçalarıyla kalkar, geri konunca aynı parçalarla döner; aradaki yersiz bölme fark saydırmaz', async () => {
    await temizle();
    const is = await isEmirleriAc([yeniAdim({ kaynak: ist('C') })], 30, gun(20));
    await isEmirleriAc([yeniAdim({ kaynak: ist('D') })], 10, gun(20));
    await planla();
    const a = await emir(is), { calisma, surum } = await calismaOku();
    const paylar = [{ adet: 12, m: String(makine('ES-C1').id) }, { adet: 18, m: String(makine('ES-C2').id) }];
    await calismaKaydet({ ...calisma, elleBol: { [`${a.k}.10`]: paylar } }, surum);
    await yayinla({ calismaSurumu: await planla() });
    const parca = async () => (await vt().tx((db) => db.sorgu<{ adet: number; m: number }>('SELECT adet, makine_id AS m FROM plan_yerlesim_parcasi WHERE is_emri_id = $1 AND baslangic IS NOT NULL ORDER BY adet', [is[0]!])));
    const beklenen = paylar.map((p) => ({ adet: p.adet, m: Number(p.m) }));
    assert.deepEqual(await parca(), beklenen);
    await cikar([a.k]);
    await canliyaAl();
    assert.deepEqual([await satir(is[0]!), await parca(), (await fark()).ayni], [null, [], true]);
    await tamam(c.planlama, 'POST', '/plan/taslagim/komut', { taslakSurumu: (await taslagim()).taslak?.surum ?? null, komut: { tur: 'yeniden-planla', isler: [a.k] } });
    await diz();
    await canliyaAl();
    assert.deepEqual(await parca(), beklenen);
    const son = await calismaOku();
    await calismaKaydet({ ...son.calisma, elleBol: {} }, son.surum);
  });

  test('K15: başkasının başka emirdeki çıkarması seçim sordurmaz ve düşmez; aynı emri biri çıkarır öteki taşırsa seçim sorulur', async () => {
    const [a, b, d] = await ucEmir();
    const ops = (await calismaOku()).calisma.plan!.ops;
    const uygula = async (kim: string) => tamam<{ durum: string }>(kim, 'POST', '/plan/taslagim/uygula', { taslakSurumu: (await taslagim(kim)).taslak!.surum });
    const isaret = async () => ((await calismaOku()).calisma['w'] as Record<string, unknown>)['cikarilan'];
    // Vardiyalar haftanın gününe göre değişir; tam bir hafta sonrası her gün ve saatte aynı vardiyaya düşer, yer kaymaz.
    const HAFTA = 7 * 24;
    await tasi(`${b.k}.20`, ops[`${b.k}.20`]!.m, ops[`${b.k}.20`]!.S + HAFTA);
    await cikar([a.k], c.planlama2);
    assert.equal((await uygula(c.planlama2)).durum, 'uygulandi');
    assert.equal((await fark()).gonderme!.secim, false);
    await cikar([d.k]);
    assert.equal((await uygula(c.planlama)).durum, 'uygulandi');
    const sonra = (await calismaOku()).calisma.plan!.ops;
    assert.deepEqual([await isaret(), sonra[`${b.k}.20`]!.S, Object.keys(sonra).filter((k) => k.startsWith(`${a.k}.`) || k.startsWith(`${d.k}.`))],
      [{ [a.k]: 'disarida', [d.k]: 'disarida' }, ops[`${b.k}.20`]!.S + HAFTA, []]);

    await tasi(`${b.k}.10`, ops[`${b.k}.10`]!.m, ops[`${b.k}.10`]!.S + 24);
    await cikar([b.k], c.planlama2);
    assert.equal((await uygula(c.planlama2)).durum, 'uygulandi');
    assert.equal((await fark()).gonderme!.secim, true);
  });

  test('K15: iki kişi aynı emri çıkarır, ötekisi bütün planı baştan kurar; emir dışarıda kalır', async () => {
    const [a, b] = await ucEmir();
    const uygula = async (kim: string) => tamam<{ durum: string }>(kim, 'POST', '/plan/taslagim/uygula', { taslakSurumu: (await taslagim(kim)).taslak!.surum });
    await cikar([a.k]);
    await cikar([a.k], c.planlama2);
    await uygula(c.planlama2);
    assert.equal((await uygula(c.planlama)).durum, 'secim');
    await tamam(c.planlama, 'POST', '/plan/taslagim/secim', { taslakSurumu: (await taslagim()).taslak!.surum, calismaSurumu: (await calismaOku()).surum, secimler: { [`emir:${a.k}`]: 'benim' } });
    await diz();
    const y = await uygula(c.planlama);
    assert.equal(y.durum, 'uygulandi', JSON.stringify(y).slice(0, 600));
    await cikar([b.k]);
    await tamam(c.planlama2, 'POST', '/plan/taslagim/komut', { taslakSurumu: (await taslagim(c.planlama2)).taslak?.surum ?? null, komut: { tur: 'yeniden-planla', isler: ['*'] } });
    await diz(c.planlama2);
    await uygula(c.planlama2);
    const { calisma } = await calismaOku();
    assert.deepEqual([(calisma['w'] as Record<string, unknown>)['cikarilan'], Object.keys(calisma.plan!.ops).some((k) => k.startsWith(`${a.k}.`))], [{ [a.k]: 'disarida' }, false]);
    // Yerleri değiştirmeyen baştan kurma öteki kişinin çıkarmasını düşürmez.
    await diz();
    assert.equal((await uygula(c.planlama)).durum, 'uygulandi');
    assert.deepEqual(((await calismaOku()).calisma['w'] as Record<string, unknown>)['cikarilan'], { [a.k]: 'disarida', [b.k]: 'disarida' });
  });

  test('K18: terminale gönderilmiş iş canlı plandan çıkınca sırasını yitirir; "yalnız canlı plandaki iş" ayarı açıkken başlatılamaz, kapalıyken başlar', async (t) => {
    const ayar = async (acik: boolean) => {
      await s().sorgu("DELETE FROM ayar WHERE anahtar = 'arkon.yalniz-canli-plan'");
      if (acik) await s().sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'arkon.yalniz-canli-plan', 'true', id FROM kisi ORDER BY id LIMIT 1");
    };
    t.after(() => ayar(false));
    const [a] = await ucEmir(), ie = a.is[0]!, kimlik = `tmi-ie-${String(ie)}`;
    const rol = (await vt().tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('test_cikar_operator', 'test_cikar_operator') RETURNING id"))!.id;
    await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT $1, i FROM unnest(ARRAY['arkon.operator', 'sayfa.arkon', 'terminal.uret']) i", [rol]);
    await o.kisiEkle('cikarop', rol);
    const operator = await o.girisCerezi('cikarop');
    await vt().sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT k.id, i.id FROM kisi k, istasyon i WHERE k.kullanici_adi = 'cikarop' AND i.kod = 'ES-C'");
    const paket = async () => (await tamam<{ belgeler: { kimlik: string; govde: Record<string, unknown> }[] }>(c.yonetici, 'GET', '/arkon/belgeler/pkgs')).belgeler.find((x) => x.kimlik === kimlik)!.govde;
    const plani = async () => ((await paket())['tmi'] as { plan: Record<string, unknown> }).plan;
    const gonder = await istek(c.yonetici, 'POST', `/arkon/belgeler/pkgs/${kimlik}/yaz`, { taban: null, govde: { ...(await paket()), status: 'published', steps: [{ id: 's1' }] }, kaynak: 'orn' });
    assert.equal(gonder.statusCode, 200, gonder.body);
    const ana = await vt().tek<{ emir: number; malzeme: number }>('SELECT i.uretim_emri_id AS emir, b.malzeme_no AS malzeme FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = i.id WHERE i.id = $1', [ie]);
    await tamam(c.yonetici, 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ana!.malzeme, miktar: '10' }] });
    const lot = (await vt().tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [ana!.malzeme]))!.id;
    const refakatPartisiId = (await tamam<{ refakat: { id: number } }>(c.yonetici, 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: ana!.emir, partiId: lot })).refakat.id;
    const baslatTerminalde = (cid: string) => istek(operator, 'POST', '/arkon/kayitlar/events/ekle', { satirlar: [{ cid, pkgId: kimlik, state: 'running', machine: 'ES-C', refakatPartisiId }], kaynak: 'orn' });

    assert.equal((await plani())['canli'], true);
    await cikar([a.k]);
    await canliyaAl();
    const p = await plani();
    assert.deepEqual([p['canli'], p['sira'], (await paket())['status']], [false, null, 'published'], 'gönderilmiş iş terminalde kalır, plandaki sırası kalkar');
    await ayar(true);
    const red = await baslatTerminalde('orn-k18-1');
    assert.equal(red.statusCode, 400, red.body);
    assert.match(red.body, /Plan canlıya alınmadı/);
    await ayar(false);
    const olur = await baslatTerminalde('orn-k18-2');
    assert.equal(olur.statusCode, 200, olur.body);
  });
});
