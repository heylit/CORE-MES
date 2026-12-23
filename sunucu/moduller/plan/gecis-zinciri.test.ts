import assert from 'node:assert/strict';
import { after, before, describe, mock, test } from 'node:test';
import { planMotoruCozucusu, sunucuPlanCozucusu } from './disari.ts';
import { DK, SABIT_AN, motoruSay, ms, ortam, saatiSabitle, saatler, satirlari, siraDogru, ustUsteYok, type Plan } from './gecis-zinciri-ortak.test.ts';

// 4821: tezgâh ve kişi adımları art arda değişen emirde, ilk tezgâh adımı sunucuda Kokpit'tekinden geç kalınca kayma zincirin sonuna kadar
// taşınır. Motorsuz yazılan (kişi) adımlar ile motorun dizdiği (tezgâh) adımlar ayrı kodla yerleşir. Saatler sabittir: motor yerleri çeyrek
// saatlik dilime göre verir. Veriler uydurmadır.


for (const [gecis, ters] of [[2, false], [6, false], [10, false], [16, true]] as const) {
  describe(`plan (gerçek PostgreSQL): ${String(gecis)} tezgâh-kişi geçişli emir canlıya sırası doğru yazılır (4821)`, () => {
    const { calismaOku, planKur, planiKaydet, kur, baslat, geriAl, onizle, taslakYaz, canliyaAl, planOku } = ortam();
    saatiSabitle();
    test('ilk tezgâh adımı sunucuda geç biter; kayma son adıma kadar taşınır; önizleme, taslak ve canlı aynı saattedir', async () => {
      const k = await kur(`GZ${String(gecis)}`, gecis, { ters });
      await baslat(k);
      const surum = await planiKaydet(geriAl(await planKur(), k, 20));
      const once = await calismaOku();
      const kosu = motoruSay();
      const oz = await onizle(surum);
      // Kayma tek yazımda zincirin sonuna taşınır: motor geçiş başına bir kez daha koşmaz (850 adımlık planda bir koşu saniyeler sürer).
      assert.ok(kosu() <= 3, `motor ${String(kosu())} kez koştu`);
      const yerler = satirlari(await taslakYaz(surum), k.b);
      siraDogru(yerler);
      assert.deepEqual(oz.ihlaller, []);
      assert.equal(oz.uyarilar, undefined);
      // Kayan her adım (tezgâh ve kişi) bir kez, son saatiyle.
      assert.deepEqual(oz.itilen!.map((x) => [x.opNo, x.yeni]).sort((x, y) => Number(x[0]) - Number(y[0])), yerler.slice(1).map((y) => [y.opNo, y.baslangic]));
      const r = await canliyaAl(surum);
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual(saatler(satirlari(await planOku(), k.b)), saatler(yerler));
      assert.deepEqual(await calismaOku(), once, 'Kokpit planı değişmez');
    });
  });
}

describe('plan (gerçek PostgreSQL): kayma kaynak paylaşan ve bölünmüş adımda (4821)', () => {
  const { planKur, bol, planiKaydet, kur, baslat, geriAl, adimlari, onizle, taslakYaz } = ortam();
  saatiSabitle();
  test('iki emir aynı tezgâhları ve kişiyi paylaşır: sıra tutar, üst üste binme yok', async () => {
    const k = await kur('GZO', 4, { emir: 2 });
    await baslat(k);
    const surum = await planiKaydet(geriAl(await planKur(), k, 20));
    const oz = await onizle(surum);
    assert.deepEqual([oz.ihlaller, oz.uyarilar], [[], undefined]);
    const t = await taslakYaz(surum);
    for (const e of k.emirler) siraDogru(satirlari(t, e));
    ustUsteYok(t);
  });
  test('bölünmüş tezgâh adımının her payı öncülünün, ardılı son payın bitişini bekler', async () => {
    const k = await kur('GZB', 4);
    await baslat(k);
    const [m, y] = k.m.get(2)!;
    const ilk = await planKur();
    await planiKaydet(ilk);
    const [op] = adimlari(ilk, String(m));
    const elleBol = { [op!]: [{ adet: 10, m: String(m) }, { adet: 20, m: String(y) }] };
    const surum = await planiKaydet(geriAl(await bol(elleBol), k, 20), { elleBol, bekleyen: [] });
    const oz = await onizle(surum);
    assert.deepEqual([oz.ihlaller, oz.uyarilar], [[], undefined]);
    const t = await taslakYaz(surum);
    const l = satirlari(t, k.b);
    assert.equal(l[2]!.parcalar?.length, 2, JSON.stringify(l[2]));
    siraDogru(l);
    ustUsteYok(t);
  });
});

describe('plan (gerçek PostgreSQL): kayma akışlı adımda (4821)', () => {
  const { planKur, planiKaydet, kur, baslat, geriAl, onizle, taslakYaz } = ortam();
  saatiSabitle();
  test('akışlı adım devir partisinden sonra başlar ve öncülünden önce bitmez', async () => {
    // Kişi adımı öncülünden kısa: kendi süresiyle dizilse öncülünden önce biterdi.
    const k = await kur('GZA', 4, { bag: (n) => ({ bagimlilik: 'akisli', devirAdedi: 5, birimSureDk: n % 2 === 1 ? 1 : 4 }) });
    await baslat(k);
    const surum = await planiKaydet(geriAl(await planKur(), k, 20));
    const oz = await onizle(surum);
    assert.deepEqual([oz.ihlaller, oz.uyarilar], [[], undefined]);
    const l = satirlari(await taslakYaz(surum), k.b);
    for (let n = 1; n < l.length; n += 1) {
      const [o, a] = [l[n - 1]!, l[n]!];
      assert.ok(ms(a.baslangic) >= ms(o.baslangic) + 35 * DK - DK, `OP ${String(a.opNo)} devirden önce: ${a.baslangic}, öncülü ${o.baslangic}`);
      assert.ok(ms(a.bitis) >= ms(o.bitis) - DK, `OP ${String(a.opNo)} öncülünden önce bitiyor: ${a.bitis} < ${o.bitis}`);
    }
    assert.ok(l.some((a, n) => n > 0 && ms(a.baslangic) < ms(l[n - 1]!.bitis)), 'akış korunur: en az bir adım öncülü bitmeden başlar');
  });
});

describe('plan (gerçek PostgreSQL): çalışan bölünmüş işin itilen payı ardılını da kaydırır (4821)', () => {
  const { vt, planKur, bol, planiKaydet, kur, baslat, adimlari, onizle, taslakYaz, canliyaAl } = ortam();
  saatiSabitle();
  test('motor öncülü bir dilim geç koyunca başlamamış pay itilir; bölünmüş ardıl payın yeni bitişini bekler', async () => {
    const k = await kur('GZP', 3, { kisili: () => false });
    const [m, y] = k.m.get(2)!;
    const [m3, y3] = k.m.get(3)!;
    const oncul = String(k.m.get(1)![0]);
    const ilk = await planKur();
    await planiKaydet(ilk);
    const [[op], [ardil]] = [adimlari(ilk, String(m)), adimlari(ilk, String(m3))];
    const elleBol = { [op!]: [{ adet: 5, m: String(m) }, { adet: 25, m: String(y) }], [ardil!]: [{ adet: 15, m: String(m3) }, { adet: 15, m: String(y3) }] };
    const r = await canliyaAl(await planiKaydet(await bol(elleBol), { elleBol, bekleyen: [] }));
    assert.equal(r.statusCode, 200, r.body);
    await baslat(k, k.b[2]!, m);
    const plan = await bol(elleBol);
    // Kokpit'te pay öncülün bir dilim erken bitişine, ardılın payları da onun bitişine yaslı; canlıdaki öncül de bir dilim erken.
    const pay = Object.keys(plan.ops).find((x) => plan.ops[x]!.m === String(y))!;
    const kaydir = (id: string, S: number) => { const o = plan.ops[id]!; plan.ops[id] = { ...o, S, C: S + o.C - o.S }; };
    kaydir(pay, plan.ops[adimlari(plan, oncul)[0]!]!.C - 0.25);
    for (const x of [ardil!, `${ardil!}~2`]) kaydir(x, plan.ops[pay]!.C);
    const surum = await planiKaydet(plan, { elleBol, bekleyen: [] });
    await vt().tx((db) => db.sorgu("UPDATE plan_yerlesimi SET baslangic = baslangic - interval '15 minutes', bitis = bitis - interval '15 minutes' WHERE is_emri_id = $1", [k.b[1]]));
    const oz = await onizle(surum);
    assert.deepEqual([oz.ihlaller, oz.uyarilar], [[], undefined]);
    const l = satirlari(await taslakYaz(surum), k.b);
    const p2 = l[2]!.parcalar!.find((p) => p.kaynak.id === y)!;
    assert.ok(oz.itilen?.some((x) => x.opNo === l[2]!.opNo && x.yeni === p2.baslangic), JSON.stringify(oz.itilen));
    assert.ok(ms(p2.baslangic) >= ms(l[1]!.bitis) - DK, `pay ${p2.baslangic}, öncülü ${l[1]!.bitis}`);
    assert.equal(l[3]!.parcalar?.length, 2);
    for (const p of l[3]!.parcalar!) assert.ok(ms(p.baslangic) >= ms(p2.bitis) - DK, `ardıl payı ${p.baslangic}, öncül payın bitişi ${p2.bitis}`);
  });
});

describe('plan (gerçek PostgreSQL): kaymanın durduğu yerler (4821)', () => {
  const { planKur, planiKaydet, kur, baslat, geriAl, adimlari, onizle, taslakYaz, canliyaAl, planOku } = ortam();
  saatiSabitle();
  after(() => { planMotoruCozucusu(sunucuPlanCozucusu); });
  let k: Awaited<ReturnType<typeof kur>>;
  let plan: Plan;
  before(async () => {
    k = await kur('GZD', 6);
    await baslat(k);
    plan = await planKur();
  });
  test('aradaki boşluk kaymayı yutar: boşluktan sonraki adımlar Kokpit saatinde kalır, listeye girmez', async () => {
    const eski = geriAl(plan, k, 20);
    const sinir = plan.ops[adimlari(plan, String(k.m.get(4)![0]))[0]!]!;
    const ops = Object.fromEntries(Object.entries(eski.ops).map(([id, o]) => [id, o.job === sinir.job && plan.ops[id]!.S >= sinir.S ? { ...o, S: o.S + 20 + 72, C: o.C + 20 + 72 } : o]));
    const surum = await planiKaydet({ ...plan, ops });
    const oz = await onizle(surum);
    assert.deepEqual([oz.ihlaller, oz.uyarilar], [[], undefined]);
    const l = satirlari(await taslakYaz(surum), k.b);
    siraDogru(l);
    assert.deepEqual(oz.itilen!.map((x) => x.opNo).sort((x, y) => x - y), l.slice(1, 4).map((y) => y.opNo));
  });
  test('kilitli adım yerinden oynamaz; canlıya alma adımı, engeli ve yapılacak işi söyleyerek durur', async () => {
    const eski = geriAl(plan, k, 20);
    const [op] = adimlari(eski, String(k.m.get(4)![0]));
    const locks = { [op!]: { m: eski.ops[op!]!.m, S: eski.ops[op!]!.S } };
    const surum = await planiKaydet(eski, { locks });
    const oz = await onizle(surum);
    const l = satirlari(await taslakYaz(surum), k.b);
    assert.deepEqual(oz.ihlaller.map((x) => [x.opNo, x.kilitli]), [[l[4]!.opNo, true]]);
    siraDogru(l.slice(0, 4));
    siraDogru(l.slice(4));
    const r = await canliyaAl(surum);
    assert.equal(r.statusCode, 409, r.body);
    const ileti = r.json<{ mesaj: string }>().mesaj;
    assert.match(ileti, new RegExp(`${l[4]!.emirNo} OP ${String(l[4]!.opNo)} elle kilitli .*Öncül ${l[3]!.emirNo} OP ${String(l[3]!.opNo)} .*kilidi öncülün bitişinden sonraya alın ya da kaldırın`));
    await planiKaydet(plan, { locks: {} });
  });
  test('yerleşim üst sınırda da oturmazsa takılan adım adıyla söylenir, plan canlıya yazılmaz', async () => {
    const surum = await planiKaydet(plan);
    const once = await planOku();
    let kosu = 0;
    // Her koşuda tezgâh işlerini bir gün daha geç koyan motor: motorsuz ardıl hiç yetişemez.
    planMotoruCozucusu(async (db, i) => {
      const y = await sunucuPlanCozucusu(db, i);
      kosu += 1;
      const ileri = (x: string) => new Date(ms(x) + kosu * 1440 * DK).toISOString();
      return { ...y, yerlesimler: y.yerlesimler.map((x) => ({ ...x, baslangic: ileri(x.baslangic), bitis: ileri(x.bitis) })) };
    });
    const oz = await onizle(surum);
    assert.ok(kosu > 3 && kosu < 12, `koşu ${String(kosu)}`);
    assert.match(oz.uyarilar?.join(' ') ?? '', /OP \d+ öncülünün arkasına yerleştirilemedi/);
    const r = await canliyaAl(surum);
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.json<{ mesaj: string }>().mesaj, /OP \d+ öncülünün arkasına yerleştirilemedi/);
    assert.deepEqual(await planOku(), once);
  });
});

describe('plan (gerçek PostgreSQL): iki istasyonda çalışan kişinin adımları iki ekranda aynı saattedir (4840)', () => {
  const { planKur, planiKaydet, kur, onizle, taslakYaz, canliyaAl, planOku, calismaOku } = ortam();
  saatiSabitle(SABIT_AN + DK);
  test('personel kısıtı kapalı: Kokpit kişiye aynı anda tek iş verir; 13 dakika sonra yazılan canlı planda her adım Kokpit saatindedir', async () => {
    const k = await kur('GZI', 6, { emir: 4, ikinciIstasyon: true, bag: (n) => ({ birimSureDk: n % 2 === 1 ? 6 : 2 }) });
    // Çalışmanın ekseni sabit saatin günüdür: plan ortamın kurulduğu günden değil, şimdiden başlar ve yazım anı gerçekten ölçülür.
    const D = (await calismaOku()).calisma['D'] as { meta: Record<string, unknown> };
    const plan = await planKur({ kapali: ['personel'], kisitSurum: 2, D: { ...D, meta: { ...D.meta, baslangic: '2026-03-04' } } });
    assert.equal(Math.min(...Object.values(plan.ops).map((o) => o.S)), 10);
    const el = Object.entries(plan.ops).filter(([, o]) => o.m.startsWith('kisi-')).sort(([, x], [, y]) => x.S - y.S);
    assert.equal(new Set(el.map(([, o]) => o.m)).size, 2, 'kişinin iki el tezgâhı da kullanılır');
    assert.equal(el.length, 12);
    for (let n = 1; n < el.length; n += 1) assert.ok(el[n]![1].S >= el[n - 1]![1].C - 1e-6, `${el[n]![0]} ile ${el[n - 1]![0]} üst üste`);
    const surum = await planiKaydet(plan);
    mock.timers.setTime(SABIT_AN + 14 * DK);
    const oz = await onizle(surum);
    assert.deepEqual([oz.ihlaller, oz.uyarilar, oz.itilen ?? []], [[], undefined, []]);
    const t = await taslakYaz(surum);
    ustUsteYok(t);
    const eksen = Date.parse('2026-03-04T00:00:00+03:00');
    for (const e of k.emirler) for (const y of satirlari(t, e)) {
      const o = Object.entries(plan.ops).find(([id, x]) => x.job === String(y.uretimEmriId) && id.endsWith(`.${String(y.opNo)}`))![1];
      assert.ok(Math.abs(ms(y.baslangic) - (eksen + o.S * 60 * DK)) <= DK && Math.abs(ms(y.bitis) - (eksen + o.C * 60 * DK)) <= DK,
        `${y.emirNo} OP ${String(y.opNo)}: canlı ${y.baslangic} - ${y.bitis}, Kokpit ${new Date(eksen + o.S * 60 * DK).toISOString()} - ${new Date(eksen + o.C * 60 * DK).toISOString()}`);
    }
    const r = await canliyaAl(surum);
    assert.equal(r.statusCode, 200, r.body);
    for (const e of k.emirler) assert.deepEqual(saatler(satirlari(await planOku(), e)), saatler(satirlari(t, e)));
  });
});

for (const kisili of [true, false]) {
  describe(`plan (gerçek PostgreSQL): on beş dakikaya kadar kayma söylenmez, ${kisili ? 'kişi adımı' : 'yalnız makineli kuyruk'} (4840)`, () => {
    const { planKur, planiKaydet, kur, adimlari, onizle, taslakYaz } = ortam();
    saatiSabitle();
    let k: Awaited<ReturnType<typeof kur>>;
    let plan: Plan;
    before(async () => { k = await kur(kisili ? 'GZE' : 'GZF', 1, { kisili: () => kisili }); plan = await planKur(); });
    for (const [dk, listede] of [[4, false], [15, false], [16, true], [40, true]] as const) {
      test(`Kokpit adımı öncülünün bitişinden ${String(dk)} dakika önce gösteriyor: ${listede ? 'listede' : 'listede yok'}, saati yine düzelir`, async () => {
        const son = adimlari(plan, kisili ? Object.values(plan.ops).find((o) => o.m.startsWith('kisi-'))!.m : String(k.m.get(1)![0]))[0]!;
        const o = plan.ops[son]!, kay = dk / 60;
        const surum = await planiKaydet({ ...plan, ops: { ...plan.ops, [son]: { ...o, S: o.S - kay, C: o.C - kay } } });
        const oz = await onizle(surum);
        const l = satirlari(await taslakYaz(surum), k.b);
        siraDogru(l);
        assert.deepEqual((oz.itilen ?? []).map((x) => [x.opNo, x.yeni]), listede ? [[l[1]!.opNo, l[1]!.baslangic]] : []);
      });
    }
  });
}

describe('plan (gerçek PostgreSQL): fasondan sonraki kişi adımı bekleme gününü sayar (4840)', () => {
  const { fasoncuAc, planKur, planiKaydet, kur, onizle, taslakYaz } = ortam();
  saatiSabitle();
  test('iki gün süren fasonun ardılı, Kokpit daha erken gösterse de öncülün bitişinden iki gün sonra başlar', async () => {
    const fasoncu = await fasoncuAc();
    const k = await kur('GZS', 2, { kisili: (n) => n === 2, bag: (n) => (n === 1 ? { kaynak: { tur: 'fason', id: fasoncu }, ayarSuresiDk: null, birimSureDk: null, terminGun: 2 } : {}) });
    const plan = await planKur();
    const el = Object.keys(plan.ops).find((x) => plan.ops[x]!.m.startsWith('kisi-'))!;
    const o = plan.ops[el]!;
    const surum = await planiKaydet({ ...plan, ops: { ...plan.ops, [el]: { ...o, S: o.S - 48, C: o.C - 48 } } });
    const oz = await onizle(surum);
    assert.deepEqual([oz.ihlaller, oz.uyarilar], [[], undefined]);
    const t = await taslakYaz(surum);
    const ilk = t.yerlesimler.find((y) => y.isEmriId === k.b[0])!, son = t.yerlesimler.find((y) => y.isEmriId === k.b.at(-1))!;
    assert.equal(son.kaynak.tur, 'kisi');
    assert.ok(ms(son.baslangic) >= ms(ilk.bitis) + 2 * 1440 * DK, `${son.baslangic}, öncülü ${ilk.bitis}`);
  });
});

describe('plan (gerçek PostgreSQL): üst sınırda öncülünden önce biten akışlı adım da takılan sayılır (4840)', () => {
  const { planKur, planiKaydet, kur, onizle, canliyaAl } = ortam();
  saatiSabitle();
  after(() => { planMotoruCozucusu(sunucuPlanCozucusu); });
  test('başlangıcı doğru, bitişi öncülünden önce: adım adıyla söylenir, plan canlıya yazılmaz', async () => {
    await kur('GZT', 3, { bag: () => ({ bagimlilik: 'akisli', devirAdedi: 5 }) });
    const surum = await planiKaydet(await planKur());
    let kosu = 0;
    // Her koşuda tezgâh işlerinin yalnız bitişini bir gün uzatan motor: ardılın başlangıcı doğru kalır, bitişi yetişemez.
    planMotoruCozucusu(async (db, i) => {
      const y = await sunucuPlanCozucusu(db, i);
      kosu += 1;
      return { ...y, yerlesimler: y.yerlesimler.map((x) => ({ ...x, bitis: new Date(ms(x.bitis) + kosu * 1440 * DK).toISOString() })) };
    });
    const oz = await onizle(surum);
    assert.match(oz.uyarilar?.join(' ') ?? '', /OP \d+ öncülünün arkasına yerleştirilemedi/);
    const r = await canliyaAl(surum);
    assert.equal(r.statusCode, 409, r.body);
  });
});

describe('plan (gerçek PostgreSQL): sahada süren iş canlıya kalan süresiyle yazılır, plandaki eski bitişiyle değil (4840)', () => {
  const { vt, calismaOku, planKur, planiKaydet, kur, baslat, taslakYaz, canliyaAl } = ortam();
  saatiSabitle(SABIT_AN + DK);
  test('plandaki başlangıcı çeyreğin başı ile şimdi arasında olan süren iş ardılını geciktirmez; ileriye sıralanmış olan yerinde kalır', async () => {
    const k = await kur('GZU', 2);
    const D = (await calismaOku()).calisma['D'] as { meta: Record<string, unknown> };
    const r = await canliyaAl(await planiKaydet(await planKur({ D: { ...D, meta: { ...D.meta, baslangic: '2026-03-04' } } })));
    assert.equal(r.statusCode, 200, r.body);
    await baslat(k);
    await vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET baslama = '2026-03-04T08:00:00+03:00' WHERE id = $1", [k.a10]));
    mock.timers.setTime(SABIT_AN + 14 * DK);
    const yaz = async (dk: number) => {
      const an = SABIT_AN + dk * DK;
      await vt().tx((db) => db.sorgu("UPDATE plan_yerlesimi SET baslangic = $2::timestamptz, bitis = $2::timestamptz + interval '30 hours' WHERE is_emri_id = $1", [k.a10, new Date(an).toISOString()]));
      const t = await taslakYaz(await planiKaydet(await planKur()));
      return { suren: ms(satirlari(t, [k.a10])[0]!.bitis), ardil: ms(satirlari(t, [k.b[0]!])[0]!.baslangic) };
    };
    const once = await yaz(-20);
    assert.ok(once.ardil >= once.suren - DK, 'ardıl süren işin arkasındadır');
    for (const dk of [5, 12]) assert.deepEqual(await yaz(dk), once, `plandaki başlangıç 10:${String(dk).padStart(2, '0')}`);
    // Şimdiden bir saat ileriye alınmış süren iş plandaki bitişini korur.
    assert.equal((await yaz(74)).suren, SABIT_AN + (74 + 30 * 60) * DK);
  });
});
