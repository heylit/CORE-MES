import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import type { CanliyaAlOnizlemesiCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { DegerlendirmeDurumuCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { DK, ms, ortam, saatiSabitle, SABIT_AN, satirlari } from './gecis-zinciri-ortak.test.ts';
import { baslamamisUyarisi, planEskiligi, yazimAni } from './planlama-kurallar.ts';

// 4857: plan kurulduktan sonra beklemişse canlıya yazılan saatler Kokpit'tekinden ayrılır. Önizleme bunu söyler, plan gönderilmez; "Planı
// güncelle" (bütün işler yeniden planlanır) sonrası iki ekran aynı saattedir. Veriler uydurmadır.
const UYGULA = { tur: 'plan-uygula', isler: ['*'] };

describe('plan (gerçek PostgreSQL): eskimiş plan önce güncellenir (4857)', () => {
  const { c, tamam, istek, vt, calismaOku, degerlendir, planKur, planiKaydet, kur, baslat, onizle, taslakYaz, canliyaAl, onayaGonder } = ortam();
  saatiSabitle(SABIT_AN + DK);
  const saat = (dk: number) => { mock.timers.setTime(SABIT_AN + dk * DK); };
  const bitti = async (is: string) => {
    for (let i = 0; i < 600; i += 1) {
      const d = await tamam<DegerlendirmeDurumuCevabi>(c.planlama, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      if (d.durum === 'bitti') return;
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      await new Promise((t) => { setTimeout(t, 100); });
    }
    assert.fail('sonuç gelmedi');
  };
  const taslakSayisi = async () => (await vt().tx((db) => db.tek<{ n: number }>('SELECT count(*)::int AS n FROM plan_taslagi')))!.n;
  test('60 dakika beklemiş plan gönderilmez ve hiçbir şey yazılmaz; güncellenince her adım iki ekranda en çok 15 dakika farklıdır ve plan canlıya alınır', async () => {
    const k = await kur('ESK', 6, { emir: 3 });
    // Eksen günü sahte saatin günüdür: yoksa motorun şimdisi ile planın başlangıcı ayrı güne düşerdi.
    const D = (await calismaOku()).calisma['D'] as { meta: Record<string, unknown> };
    const plan = await planKur({ D: { ...D, meta: { ...D.meta, baslangic: '2026-03-04' } } });
    let surum = await planiKaydet(plan);
    saat(29);
    assert.equal((await onizle(surum)).planEskidi, null, 'bir önceki çeyrekte başlayan iş plandaki saatiyle yazılır');
    saat(60);
    const eski = (await onizle(surum)).planEskidi;
    assert.deepEqual([eski?.baslangic, eski?.dakika], [new Date(SABIT_AN).toISOString(), 60]);
    assert.ok(eski!.adet >= 1);
    const once = await taslakSayisi();
    for (const gonder of [canliyaAl, onayaGonder]) {
      const r = await gonder(surum);
      assert.equal(r.statusCode, 409, r.body);
      assert.match(r.body, /Plan eskidi: başlama saati geçmiş \d+ iş başlamadı/);
    }
    assert.equal(await taslakSayisi(), once);
    const yeni = await degerlendir({}, UYGULA);
    // Sıra değişmez: her tezgâhta işler eski sırasındadır.
    const sira = (p: typeof plan, m: string) => Object.keys(p.ops).filter((x) => p.ops[x]!.m === m).sort((a, b) => p.ops[a]!.S - p.ops[b]!.S);
    for (const m of new Set(Object.values(plan.ops).map((o) => o.m))) assert.deepEqual(sira(yeni, m), sira(plan, m), m);
    surum = await planiKaydet(yeni);
    assert.equal((await onizle(surum)).planEskidi, null);
    const t = await taslakYaz(surum);
    const eksen = Date.parse('2026-03-04T00:00:00+03:00');
    let bakilan = 0;
    for (const idler of k.emirler) {
      for (const y of satirlari(t, idler)) {
        const o = Object.entries(yeni.ops).find(([id, x]) => x.job === String(y.uretimEmriId) && id.endsWith(`.${String(y.opNo)}`))![1];
        assert.ok(Math.abs(ms(y.bitis) - (eksen + o.C * 60 * DK)) <= 15 * DK, `OP ${String(y.opNo)} ${y.bitis}, Kokpit ${String(o.C)}`);
        bakilan += 1;
      }
    }
    assert.equal(bakilan, 21);
    const r = await canliyaAl(surum);
    assert.equal(r.statusCode, 200, r.body);
  });
  test('şeritteki "Planı güncelle" yolu: kişinin taslağında bütün işler yeniden dizilir, plan taslakla birlikte canlıya alınır', async () => {
    await kur('ESM', 2);
    saat(180);
    const surum = await planiKaydet(await planKur());
    saat(240);
    assert.ok(((await onizle(surum)).planEskidi?.adet ?? 0) >= 1);
    type Taslak = { taslak: { surum: number } | null };
    const komut = await tamam<Taslak>(c.planlama, 'POST', '/plan/taslagim/komut', { taslakSurumu: null, komut: { tur: 'yeniden-planla', isler: ['*'] } });
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/taslagim/degerlendirme', { taslakSurumu: komut.taslak!.surum, istek: UYGULA });
    await bitti(is);
    const dizildi = await tamam<Taslak>(c.planlama, 'POST', '/plan/taslagim/diz', { taslakSurumu: komut.taslak!.surum, is });
    const { planSurumu } = await tamam<{ planSurumu: number }>(c.planlama, 'GET', '/plan/surum');
    const govde = { ad: 'Eski plan', calismaSurumu: surum, planSurumu, taslak: { surum: dizildi.taslak!.surum } };
    const oz = await tamam<CanliyaAlOnizlemesiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', govde);
    assert.equal(oz.planEskidi, null);
    const r = await istek(c.planlama, 'POST', '/plan/planlama-calismasi/canliya-al', { ...govde, dortSaatGerekcesi: 'Deneme gerekçesi' });
    assert.equal(r.statusCode, 200, r.body);
  });
  test('sahada süren ve elle kilitli iş planı eskitmez', async () => {
    const k = await kur('ESL', 2);
    saat(60);
    const plan = await planKur();
    const surum = await planiKaydet(plan);
    saat(120);
    const eski = (await onizle(surum)).planEskidi;
    assert.ok((eski?.adet ?? 0) >= 1);
    const an = SABIT_AN + 105 * DK;
    const eksen = Date.parse('2026-03-04T00:00:00+03:00');
    const gecmis = Object.fromEntries(Object.entries(plan.ops).filter(([, o]) => eksen + o.S * 60 * DK < an).map(([id, o]) => [id, { m: o.m, S: o.S }]));
    assert.equal((await onizle(await planiKaydet(plan, { locks: gecmis }))).planEskidi, null, 'elle kilitli');
    const acik = await planiKaydet(plan, { locks: Object.fromEntries(Object.entries(gecmis).filter(([, o]) => o.m !== String(k.t1))) });
    assert.equal((await onizle(acik)).planEskidi?.adet, 1);
    // Tezgâhın ilk işi hangi emrinse sahada o başlar.
    const ilk = Object.values(plan.ops).filter((o) => o.m === String(k.t1)).sort((a, b) => a.S - b.S)[0]!.job;
    const isler = await vt().tx((db) => db.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND id = ANY($2)', [Number(ilk), [k.a10, k.b[0]!]]));
    await baslat(k, isler[0]!.id);
    assert.equal((await onizle(acik)).planEskidi, null, 'sahada süren');
  });
  test("Kokpit'te başlamış duran ama sahada sürmeyen iş: güncelleme onu yerinde tutar, uyarı yine kalkar", async () => {
    const k = await kur('ESD', 2);
    saat(1);
    const D = (await calismaOku()).calisma['D'] as { meta: Record<string, unknown> };
    const plan = await planKur({ D: { ...D, meta: { ...D.meta, baslangic: '2026-03-04' } } });
    const [id, is] = Object.entries(plan.ops).filter(([, o]) => o.m === String(k.t1)).sort((a, b) => a[1].S - b[1].S)[0]!;
    saat(60);
    // Sahada durmuş iş (plan kaydında başlamış izi kalır) ve planlamacının elle girdiği başlangıç.
    for (const [ops, ek] of [[{ ...plan.ops, [id]: { ...is, act: 1, pin: 1 } as typeof is }, {}], [plan.ops, { gercek: { [id]: { m: is.m, S: is.S } } }]] as const) {
      await planiKaydet({ ...plan, ops }, ek);
      const yeni = await degerlendir({}, UYGULA);
      assert.equal(yeni.ops[id]!.S, is.S, 'iş yerinde kaldı');
      const oz = await onizle(await planiKaydet(yeni, ek));
      assert.equal(oz.planEskidi, null);
      assert.equal((oz.uyarilar ?? []).filter((u) => /^Kokpit'te başlamış görünüyor, sahada sürmüyor: \S.* OP \d+\. Canlıda şimdiden başlar/.test(u)).length, 1, JSON.stringify(oz.uyarilar));
    }
  });
});

describe('plan eskiliği (4857)', () => {
  const BAS = '2026-03-04';
  const is = (k: string, S: number) => ({ k, anahtar: `ORN-${k}|10`, S });
  const bak = (dk: number, isler: ReturnType<typeof is>[], kilitli: string[] = [], calisan: string[] = []) => {
    const simdi = SABIT_AN + dk * DK;
    return planEskiligi(simdi, yazimAni(simdi, BAS, isler as never), BAS, isler, new Set(kilitli), new Set(calisan));
  };
  test('yazım anından önce kalan iş sayılır; en eskisi ve kaç dakika geçtiği yazılır', () => {
    const l = [is('1', 10), is('2', 10.25), is('3', 11)];
    assert.equal(bak(29, l), null);
    assert.deepEqual(bak(30, l), { adet: 1, baslangic: new Date(SABIT_AN).toISOString(), dakika: 30 });
    assert.equal(bak(60, l)?.adet, 2);
    assert.equal(bak(60, l, ['1'], ['ORN-2|10']), null);
  });
  test('başlamış duran iş adıyla söylenir; süren, kilitli ve saati gelmemiş iş söylenmez, üçten çoğu sayıyla yazılır', () => {
    const l = ['1', '2', '3', '4', '5'].map((k) => ({ ...is(k, 10), basladi: true }));
    const bak2 = (dk: number, kilitli: string[] = [], calisan: string[] = [], x = l) => baslamamisUyarisi(SABIT_AN + dk * DK, BAS, x, new Set(kilitli), new Set(calisan));
    assert.match(bak2(60)[0]!, /ORN-1 OP 10, ORN-2 OP 10, ORN-3 OP 10 ve 2 iş daha\./);
    assert.match(bak2(60, ['1', '2'], ['ORN-3|10', 'ORN-4|10'])[0]!, /sürmüyor: ORN-5 OP 10\. /);
    assert.deepEqual(bak2(0), []);
    assert.deepEqual(bak2(60, [], [], [is('1', 10) as never]), []);
  });
  test('bölünmüş adımda kilit payındır: kilitli pay sayılmaz, kilitsiz pay sayılır', () => {
    const pay = (no: number) => ({ ...is('1', 10), parca: { no, adet: 15 } });
    const l = [pay(1), pay(2)];
    assert.equal(bak(60, l, ['1', '1~2']), null);
    assert.equal(bak(60, l, ['1~2'])?.adet, 1);
    assert.equal(bak(60, l, ['1'])?.adet, 1);
  });
});
