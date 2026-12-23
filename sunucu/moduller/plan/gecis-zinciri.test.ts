import assert from 'node:assert/strict';
import { after, before, describe, mock, test } from 'node:test';
import type { CanliyaAlOnizlemesiCevabi, PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaTaslagiCevabi, DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { kablola } from '../../kablolama.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import { PLANLAMA_ANAHTARI, planMotoruCozucusu, sunucuPlanCozucusu } from './disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 4821: tezgâh ve kişi adımları art arda değişen emirde, ilk tezgâh adımı sunucuda Kokpit'tekinden geç kalınca kayma zincirin sonuna kadar
// taşınır. Motorsuz yazılan (kişi) adımlar ile motorun dizdiği (tezgâh) adımlar ayrı kodla yerleşir. Saatler sabittir: motor yerleri çeyrek
// saatlik dilime göre verir. Veriler uydurmadır.
const DK = 60_000;
type Op = { m: string; S: number; C: number; job?: string };
type Plan = Record<string, unknown> & { ops: Record<string, Op> };
function ortam() {
  before(() => { kablola(); });
  const { c, vt, istek, tamam, yeniAdim, isEmirleriAc, planOku, tamGunMerkezi, durum } = planTestOrtami();
  type Calisma = Record<string, unknown> & { dataVer: number; plan: Plan | null };
  const calismaOku = async () => { const r = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi'); return { calisma: r.calisma as unknown as Calisma, surum: r.surum }; };
  const kaydet = async (deger: Calisma, beklenenSurum: number | null) =>
    (await tamam<{ kayit: { surum: number } }>(c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger, beklenenSurum })).kayit.surum;
  const degerlendir = async (ek: Record<string, unknown>, istekGovdesi: unknown): Promise<Plan> => {
    const ilk = await calismaOku();
    const surum = await kaydet({ ...ilk.calisma, ...ek }, ilk.surum);
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum, istek: istekGovdesi });
    for (let i = 0; i < 600; i++) {
      const d = await tamam<DegerlendirmeDurumuCevabi>(c.planlama, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      if (d.durum === 'bitti') return (d.cevap.sonuc as unknown as { plan: Plan }).plan;
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      await new Promise((t) => { setTimeout(t, 100); });
    }
    return assert.fail('sonuç gelmedi');
  };
  const planKur = () => degerlendir({}, { tur: 'plan-kur' });
  // Kokpit'te elle bölme: kayıt, "yeniden planla" ve çözülen plan.
  const bol = (elleBol: Record<string, { adet: number; m: string }[]>) => degerlendir({
    elleBol, bekleyen: [{ id: 'ORN-b', ne: 'Yeniden planlama istendi', ayrinti: '', kim: '', t: 1, isler: ['*'], geri: [], kilitsiz: true }],
  }, { tur: 'plan-uygula', isler: ['*'] });
  const planiKaydet = async (plan: Plan, ek: Record<string, unknown> = {}) => {
    const { calisma, surum } = await calismaOku();
    const dataVer = calisma.dataVer + 1;
    return kaydet({ ...calisma, ...ek, dataVer, plan: { ...plan, dataVer, kaynak: 'sifir' } }, surum);
  };
  // Emir: tezgâh, kişi, tezgâh, kişi... (gecis + 1 adım; kisili verilirse kişi adımları onlardır). İlk tezgâhta başka emrin uzun işi sahada sürer. Emirler aynı kaynakları paylaşır.
  const kur = async (kod: string, gecis: number, { emir = 1, ters = false, kisili = (n) => n % 2 === 1, bag = () => ({}) }: { emir?: number; ters?: boolean; kisili?: (n: number) => boolean; bag?: (n: number) => Parameters<typeof yeniAdim>[0] } = {}) => {
    const { operatorId, ortam: vtOrtami } = durum();
    const sahip = vtOrtami!.sahip;
    const merkez = await tamGunMerkezi(`RT-${kod}`, `Deneme ${kod} merkezi`);
    const ist = async (k: string) => (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: `RT-${kod}${k}`, ad: `Deneme ${kod}${k}`, isMerkeziId: merkez })).id;
    const makine = async (k: string, istasyonId: number) => (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: `RT-${kod}-${k}`, ad: `Deneme ${kod} ${k}`, istasyonId })).id;
    const istK = await ist('K');
    await sahip.sorgu("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [istK]);
    await sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [operatorId, istK]);
    await sahip.sorgu(`INSERT INTO vardiya_kisi (kisi_id, vardiya_id) SELECT $1, (SELECT min(vardiya_id) FROM vardiya_matrisi WHERE is_merkezi_id = $2)
      ON CONFLICT (kisi_id) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id`, [operatorId, merkez]);
    const istT = await ist('T');
    const t1 = await makine('T1', istT);
    const tezgahli = Array.from({ length: gecis }, (_, n) => n + 1).filter((n) => !kisili(n));
    const m = new Map<number, [number, number]>();
    for (const n of ters ? tezgahli.toReversed() : tezgahli) {
      const i = await ist(`M${String(n)}`);
      m.set(n, [await makine(`M${String(n)}`, i), await makine(`Y${String(n)}`, i)]);
    }
    const adimlar = [yeniAdim({ kaynak: { tur: 'makine', id: t1 } })];
    for (let n = 1; n <= gecis; n += 1) adimlar.push(yeniAdim({ kaynak: kisili(n) ? { tur: 'istasyon', id: istK } : { tur: 'makine', id: m.get(n)![0] }, ...bag(n) }));
    const [a10] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: t1 }, birimSureDk: 60 })], 30);
    const emirler: number[][] = [];
    for (let n = 0; n < emir; n += 1) emirler.push(await isEmirleriAc(adimlar, 30));
    return { t1, m, a10: a10!, emirler, b: emirler[0]! };
  };
  const baslat = async (k: { a10: number; t1: number }, isEmri = k.a10, makineId = k.t1) => {
    const { operatorId } = durum();
    const istasyon = (await vt().tx((db) => db.tek<{ i: number }>('SELECT istasyon_id AS i FROM makine WHERE id = $1', [makineId])))!.i;
    await vt().tx((db) => db.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [operatorId, istasyon]));
    const op = (await vt().tx((db) => kullaniciYukle(db, operatorId)))!;
    const emir = (await vt().tx((db) => db.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [isEmri])))!.u;
    await vt().tx((db) => emirBaslat(db, op, emir, [makineId], undefined, isEmri));
  };
  // Kokpit'in kaydı eski: sahada süren iş dışındaki emirler, o iş hiç yokmuş gibi `saat` saat önce.
  const geriAl = (plan: Plan, k: { t1: number }, saat: number): Plan => {
    const a = Object.values(plan.ops).find((o) => o.m === String(k.t1) && o.C - o.S > 20)!.job;
    return { ...plan, ops: Object.fromEntries(Object.entries(plan.ops).map(([id, o]) => [id, o.job === a ? o : { ...o, S: o.S - saat, C: o.C - saat }])) };
  };
  // Bir tezgâhtaki adımların anahtarları, başlangıç sırasıyla.
  const adimlari = (plan: Plan, m: string) => Object.keys(plan.ops).filter((x) => plan.ops[x]!.m === m).sort((x, y) => plan.ops[x]!.S - plan.ops[y]!.S);
  const onizle = (surum: number) => tamam<CanliyaAlOnizlemesiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Zincir önizleme', calismaSurumu: surum });
  const taslakYaz = async (surum: number): Promise<PlanCevabi> => {
    const y = await tamam<CalismaTaslagiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Zincir taslak', calismaSurumu: surum });
    return planOku(y.taslak.id);
  };
  const canliyaAl = (surum: number) => istek(c.planlama, 'POST', '/plan/planlama-calismasi/canliya-al', { ad: 'Zincir canlı', calismaSurumu: surum, dortSaatGerekcesi: 'Deneme gerekçesi' });
  return { vt, calismaOku, planKur, bol, planiKaydet, kur, baslat, geriAl, adimlari, onizle, taslakYaz, canliyaAl, planOku };
}
type Yerlesim = PlanCevabi['yerlesimler'][number];
const satirlari = (t: PlanCevabi, idler: readonly number[]): Yerlesim[] => idler.map((id) => t.yerlesimler.find((y) => y.isEmriId === id)!);
const ms = (x: string) => Date.parse(x);
// Zarfa değil paylara bakılır: bölünmüş adımda her pay ayrı işgaldir.
const paylar = (y: Yerlesim) => (y.parcalar?.length ? y.parcalar : [y]);
function siraDogru(l: readonly Yerlesim[]) {
  for (let n = 1; n < l.length; n += 1) {
    const bitis = Math.max(...paylar(l[n - 1]!).map((p) => ms(p.bitis)));
    for (const p of paylar(l[n]!)) assert.ok(ms(p.baslangic) >= bitis - DK, `OP ${String(l[n]!.opNo)} ${p.baslangic}, öncülü ${new Date(bitis).toISOString()}`);
  }
}
function ustUsteYok(t: PlanCevabi) {
  const l = t.yerlesimler.flatMap((y) => paylar(y).map((p) => ({ k: `${p.kaynak.tur}:${String(p.kaynak.id)}`, a: ms(p.baslangic), z: ms(p.bitis), ad: `${y.emirNo} OP ${String(y.opNo)}` })));
  for (const x of l) for (const y of l) if (x !== y && x.k === y.k) assert.ok(x.z <= y.a + DK || y.z <= x.a + DK, `${x.ad} ile ${y.ad} üst üste`);
}
const saatler = (l: readonly Yerlesim[]) => l.map((y) => [y.opNo, y.baslangic, y.bitis]);
const motoruSay = () => {
  let kosu = 0;
  planMotoruCozucusu((db, i) => { kosu += 1; return sunucuPlanCozucusu(db, i); });
  return () => kosu;
};
const saatiSabitle = () => {
  before(() => { mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-03-04T10:00:00+03:00') }); });
  after(() => { mock.timers.reset(); });
};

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
