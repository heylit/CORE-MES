import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { CalismaGonderCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { canliPlanIhtiyaclari } from './plan-ihtiyaci.ts';
import { plandanCikarOrtami } from './plandan-cikar-canli-ortak.test.ts';

// 5388: Kokpit'te plandan çıkarılan emir canlıya alınınca canlı plandan da kalkar. Silinen küme yalnız işaretli emirlerdir. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): plandan çıkarılan emir canlıya alınır', () => {
  const { c, tamam, istek, yeniAdim, isEmirleriAc, calismaOku, calismaKaydet, CANLIYA, govde, yayinla, taslagim, diz, fark, gorulen, vt, GEREKCE, gun, ist, makine, s, canli, satir, cikar, onizle, canliyaAl, ucEmir, baslat, emir, temizle, planla } = plandanCikarOrtami();

  test('K11: çıkarılan emrin canlıda satırı kalmaz, ötekiler durur; fark 0 olur ve ikinci canlıya almada da 0 kalır; Yerleştir geri getirir', async () => {
    const [a, b, d] = await ucEmir();
    assert.deepEqual(await canli(), [...a.is, ...b.is, ...d.is]);
    await cikar([a.k]);
    const f = await fark();
    assert.deepEqual([f.eksik, f.isler.filter((x) => x.tur === 'eksik').map((x) => x.anahtar).sort(), f.cikarilan], [2, [`${a.no}|10`, `${a.no}|20`], { isler: [`${a.no}|10`, `${a.no}|20`], kilitli: [] }]);
    const oz = await onizle();
    assert.deepEqual([oz.uyarilar ?? [], oz.yazilmayanlar], [[], undefined], 'bilerek çıkarılan iş yazılmayan sayılmaz');
    assert.deepEqual(await canli(), [...a.is, ...b.is, ...d.is], 'önizleme canlıya yazmaz');
    await canliyaAl();
    assert.deepEqual(await canli(), [...b.is, ...d.is]);
    const g = await fark();
    assert.deepEqual([g.ayni, g.eksik, g.yayinda, g.cikarilan], [true, 0, true, undefined]);
    await yayinla({ calismaSurumu: g.gonderme!.calismaSurumu });
    assert.deepEqual([await canli(), (await fark()).ayni], [[...b.is, ...d.is], true]);
    const surum = (await taslagim()).taslak?.surum ?? null;
    await tamam(c.planlama, 'POST', '/plan/taslagim/komut', { taslakSurumu: surum, komut: { tur: 'yeniden-planla', isler: [a.k] } });
    await diz();
    await canliyaAl();
    assert.deepEqual(await canli(), [...a.is, ...b.is, ...d.is]);
  });

  test('K12, K16: bütün emirler çıkınca plan boşalır; önizleme, canlıya al, onaya gönder ve onaylayanın canlıya alması çalışır; işaretsiz boş plan reddedilir', async () => {
    const [a, b, d] = await ucEmir();
    await cikar([a.k, b.k, d.k]);
    const g = await gorulen();
    assert.equal((await fark()).eksik, 6);
    await onizle();
    const y = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Deneme', ...g });
    assert.equal((await canli()).length, 6, 'onay beklerken canlı değişmez');
    await tamam(c.yonetici, 'POST', `/plan/senaryolar/${String(y.taslak.id)}/canliya-al`, { surum: y.taslak.surum, dortSaatGerekcesi: GEREKCE });
    assert.deepEqual([await canli(), (await fark()).ayni], [[], true]);
    // Aynı boş plan doğrudan canlıya da alınır.
    await yayinla({ calismaSurumu: (await calismaOku()).surum });
    assert.deepEqual(await canli(), []);
    const { calisma, surum } = await calismaOku();
    const { cikarilan: _, ...w } = calisma['w'] as Record<string, unknown>;
    const r = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: await calismaKaydet({ ...calisma, w }, surum) }));
    assert.deepEqual([r.statusCode, r.json<{ mesaj: string }>().mesaj.startsWith('Plana yazılacak iş yok')], [409, true]);
  });

  test('K3: ilk adımı başlamış emirde o adım canlıda aynı yerde kalır, sonrakiler kalkar', async () => {
    const [a, b, d] = await ucEmir();
    await baslat(a.is[0]!);
    const once = (await satir(a.is[0]!))!;
    const { baslama } = (await vt().tek<{ baslama: Date }>('SELECT baslama FROM uretim_emirleri_is_emri WHERE id = $1', [a.is[0]!]))!;
    await cikar([a.k]);
    await canliyaAl();
    const sonra = (await satir(a.is[0]!))!;
    // Deneme molada ya da vardiya dışında koşarsa plan yeri ileridedir; planlanandan önce başlayan işin satırı başlama dakikasına çekilir (5468).
    const erken = once.bas.getTime() - baslama.getTime() > 60_000;
    const beklenen = erken ? baslama : once.bas;
    assert.ok(Math.abs(sonra.bas.getTime() - beklenen.getTime()) <= (erken ? 60_000 : 0), `${sonra.bas.toISOString()} / ${beklenen.toISOString()}`);
    // Vardiya bitmeden başlayan iş kalanını planlanandan önce bitirir: biriken süre kadar öne gelir, süresinden kısa olmaz.
    const sure = once.bit.getTime() - once.bas.getTime();
    if (erken) assert.ok(sonra.bit.getTime() <= once.bit.getTime() && sonra.bit.getTime() - sonra.bas.getTime() >= sure, sonra.bit.toISOString());
    else assert.deepEqual(sonra.bit, once.bit);
    assert.deepEqual([await canli(), { ...sonra, bas: once.bas, bit: once.bit }], [[a.is[0]!, ...b.is, ...d.is], once]);
  });

  test('K5: yetkili kişide canlıdaki kilit de kalkar; yetkisiz kişide canlıda kilitli ya da dondurulmuş aile bütün kalır, adı uyarıda yazar, ötekiler silinir ve kalan fark sayılmaz', async () => {
    for (const isaret of ['kilitli', 'dondurulmus']) {
      const [a, b, d] = await ucEmir();
      await s().sorgu(`UPDATE plan_yerlesimi SET ${isaret} = true WHERE is_emri_id = $1`, [a.is[1]!]);
      const once = await satir(a.is[1]!);
      await cikar([a.k, b.k], c.cam);
      const f = await fark(c.cam);
      assert.deepEqual([f.eksik, f.cikarilan], [2, { isler: [`${b.no}|10`, `${b.no}|20`], kilitli: [a.no] }], isaret);
      const uyari = (l: string[] | undefined) => (l ?? []).filter((x) => x.includes('plan kilitleme yetkisi ister'));
      assert.equal(uyari((await onizle(c.cam)).uyarilar).length, 1);
      const y = await canliyaAl(c.cam);
      assert.ok(uyari(y.uyarilar)[0]!.includes(a.no), JSON.stringify(y.uyarilar));
      assert.deepEqual([await canli(), await satir(a.is[1]!)], [[...a.is, ...d.is], once], isaret);
      assert.equal((await fark(c.cam)).ayni, true, 'kalan emir fark saydırmaz');
      assert.equal((await fark()).eksik, 2, 'yetkili kişi farkı görür');
      const g = await fark();
      await yayinla({ calismaSurumu: g.gonderme!.calismaSurumu });
      assert.deepEqual(await canli(), d.is, isaret);
    }
  });

  for (const kilitli of ['alt', 'ana'] as const) test(`K7: canlıda yalnız ${kilitli} emir kilitliyse yetkisiz kişide aile bütün kalır, yetkilide bütün çıkar`, async () => {
    await temizle();
    const l: number[][] = [];
    for (let i = 0; i < 3; i += 1) l.push(await isEmirleriAc([yeniAdim({ kaynak: ist('C') }), yeniAdim({ ad: 'ORN ikinci', kaynak: ist('E'), bilesenler: [] })], 10, gun(20)));
    // İkinci emir birincinin altıdır.
    await s().sorgu('UPDATE uretim_emri SET ust_emir_id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1), bolunme_sira = 1 WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $2)', [l[0]![0]!, l[1]![0]!]);
    await yayinla({ calismaSurumu: await planla() });
    const [a, b, d] = [await emir(l[0]!), await emir(l[1]!), await emir(l[2]!)];
    await s().sorgu('UPDATE plan_yerlesimi SET kilitli = true WHERE is_emri_id = $1', [(kilitli === 'alt' ? b : a).is[1]!]);
    const once = await Promise.all([...a.is, ...b.is].map(satir));
    await cikar([a.k, d.k], c.cam);
    assert.deepEqual((await fark(c.cam)).cikarilan, { isler: [`${d.no}|10`, `${d.no}|20`], kilitli: [a.no] });
    await canliyaAl(c.cam);
    assert.deepEqual([await canli(), await Promise.all([...a.is, ...b.is].map(satir))], [[...a.is, ...b.is], once]);
    assert.equal((await fark(c.cam)).ayni, true);
    await yayinla({ calismaSurumu: (await fark()).gonderme!.calismaSurumu });
    assert.deepEqual(await canli(), []);
  });

  test('K5: onaya gönderilen çıkarmada yetki canlıya alanındır: yetkisiz onaylayanda canlıdaki kilitli aile kalır', async () => {
    const [a, b, d] = await ucEmir();
    await s().sorgu('UPDATE plan_yerlesimi SET kilitli = true WHERE is_emri_id = $1', [a.is[0]!]);
    await cikar([a.k, b.k]);
    const y = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Deneme', ...await gorulen() });
    const oz = await tamam<{ uyarilar?: string[] }>(c.cam, 'GET', `/plan/senaryolar/${String(y.taslak.id)}/canliya-al-onizlemesi`);
    assert.equal(oz.uyarilar?.length, 1);
    const r = await tamam<SenaryolarCevabi & { uyarilar?: string[] }>(c.cam, 'POST', `/plan/senaryolar/${String(y.taslak.id)}/canliya-al`, { surum: y.taslak.surum, dortSaatGerekcesi: GEREKCE });
    assert.deepEqual([r.uyarilar, await canli()], [oz.uyarilar, [...a.is, ...d.is]]);
  });

  test('K13: 4 saatten yakında başlayacak iş gerekçesiz canlıdan kalkmaz; gerekçeyle kalkar ve onay kaydına yazılır', async () => {
    const [a, b, d] = await ucEmir();
    await s().sorgu("UPDATE plan_yerlesimi SET baslangic = now() + interval '1 hour', bitis = now() + interval '3 hours' WHERE is_emri_id = $1", [a.is[0]!]);
    await cikar([a.k, b.k, d.k]);
    const g = await gorulen();
    const r = await istek(c.planlama, 'POST', CANLIYA, { ad: 'Deneme', ...g });
    assert.equal(r.statusCode, 409, r.body.slice(0, 300));
    assert.ok(r.body.includes('4 saat'), r.body.slice(0, 300));
    assert.equal((await canli()).length, 6);
    await tamam(c.planlama, 'POST', CANLIYA, govde(g));
    assert.deepEqual(await canli(), []);
    const kayit = await vt().tek<{ n: string }>("SELECT metin AS n FROM plan_senaryo_onay_kaydi WHERE islem = 'canliya_al' ORDER BY id DESC LIMIT 1");
    assert.ok(kayit!.n.includes(`${a.no}`) && kayit!.n.includes(GEREKCE), kayit!.n);
  });

  test('K19: malzeme ihtiyacı çıkarılan emirle düşer, geri konunca döner; adımı başlamış emrinki kalır; emir ve hazırlık değişmez', async () => {
    const [a, b, d] = await ucEmir();
    const ihtiyac = async () => (await vt().tx((db) => canliPlanIhtiyaclari(db))).flatMap((x) => x.dagilim.map((y) => y.emirNo)).filter((x) => [a.no, b.no, d.no].includes(x)).sort();
    const emirler = () => vt().tx((db) => db.sorgu('SELECT id, durum, surum FROM uretim_emri ORDER BY id'));
    assert.deepEqual(await ihtiyac(), [a.no, b.no, d.no].sort());
    await baslat(b.is[0]!);
    const once = await emirler();
    await cikar([a.k, b.k]);
    await canliyaAl();
    assert.deepEqual([await ihtiyac(), await emirler()], [[b.no, d.no].sort(), once]);
    await tamam(c.planlama, 'POST', '/plan/taslagim/komut', { taslakSurumu: (await taslagim()).taslak?.surum ?? null, komut: { tur: 'yeniden-planla', isler: [a.k] } });
    await diz();
    await canliyaAl();
    assert.deepEqual(await ihtiyac(), [a.no, b.no, d.no].sort());
  });

  test('K23: işaretsiz olup çalışmada yer bulamayan, taslaktan sonra açılan ve vardiyası tanımsız tezgâhtaki işin canlı satırı aynı kalır', async () => {
    const [a, b, d] = await ucEmir();
    const { calisma, surum } = await calismaOku();
    // Yer bulamayan iş: planda satırı yok, işareti de yok.
    const ops = Object.fromEntries(Object.entries(calisma.plan!.ops).filter(([k]) => k !== `${b.k}.20`));
    const yeniSurum = await calismaKaydet({ ...calisma, w: { ...calisma['w'] as object, cikarilan: { [a.k]: 'disarida' } }, plan: { ...calisma.plan!, ops } } as typeof calisma, surum);
    const [bosta] = await isEmirleriAc([yeniAdim({ kaynak: ist('D') })], 10, gun(20)) as [number];
    await s().sorgu("INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) SELECT $1, $2, now() + interval '9 days', now() + interval '10 days', id FROM kisi ORDER BY id LIMIT 1", [bosta, makine('ES-D1').id]);
    const once = [await satir(b.is[1]!), await satir(bosta)];
    await yayinla({ calismaSurumu: yeniSurum });
    assert.deepEqual([await canli(), await satir(b.is[1]!), await satir(bosta)], [[...b.is, ...d.is, bosta].sort((x, y) => x - y), ...once]);
  });
});
