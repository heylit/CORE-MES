import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import type { PlanlamaCalismasiCevabi, TaslakCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { eskiRotaAraci, type Degisim } from './eski-rota-ortak.test.ts';
import { taslaktanCanliyaOrtami } from './taslaktan-canliya-ortak.test.ts';

// 5557: "Rotayı güncelle" kişinin taslağı ve açık sayfa varken. Beklenen yer operasyon kimliğiyle okunur; iş anahtarıyla okunsaydı test
// hatayla birlikte kayardı. Veriler uydurmadır.
type N = Record<string, ReturnType<typeof JSON.parse>>;
type Calisma = Parameters<ReturnType<typeof taslaktanCanliyaOrtami>['calismaKaydet']>[0];

describe('Kokpit (gerçek PostgreSQL): rota güncellenince kişinin taslağı ve açık sayfa (5557)', () => {
  const o = taslaktanCanliyaOrtami(), r = eskiRotaAraci(o.planOrtami);
  const { c, tamam, istek, calismaKaydet, planla, yayinla, tasi, diz, taslagim } = o;
  before(() => r.sahip().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT r.id, i FROM rol r, unnest(ARRAY['uretim-emirleri.duzenle','uretim-emirleri.adim-yaz','plan.kilitle']) i WHERE r.kod = 'planlama_proje' ON CONFLICT DO NOTHING"));
  afterEach(() => o.temizle());

  const rotasi = (C: N, emir: number): N[] => {
    const s = (C.D.siparisler as N[]).find((x) => String(x.id) === String(emir));
    return (C.D.urunler as N[]).find((u) => u.id === s?.urun)?.rota ?? [];
  };
  const oku = async (): Promise<{ C: N; surum: number }> => {
    const x = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi');
    return { C: x.calisma as unknown as N, surum: x.surum! };
  };
  // Sayfanın gördüğü rota, istemcinin gönderdiği biçimde.
  const gorulen = (C: N, emir: number) => ({ [String(emir)]: Object.fromEntries(rotasi(C, emir).map((x) => [String(x.k), String(x.opKimlik)])) });
  // Emrin kilitleri operasyon kimliğiyle; bugünkü rotada olmayan anahtar "?" ile görünür.
  const kilitler = (C: N, emir: number): Record<string, number> => Object.fromEntries(Object.entries(C.locks as N).filter(([id]) => id.startsWith(`${String(emir)}.`))
    .map(([id, x]) => [String(rotasi(C, emir).find((q) => `${String(emir)}.${String(q.k)}` === id)?.opKimlik ?? `?${id}`), (x as N).S as number]));
  const gorunumu = async () => { const t = await taslagim(); return { C: t.calisma as unknown as N, satirlar: t.taslak?.satirlar ?? [], surum: t.taslak?.surum ?? null }; };
  const komut = (k: N, ek: N = {}, taslakSurumu: number | null = null) => istek(c.planlama, 'POST', '/plan/taslagim/komut', { taslakSurumu, komut: k, ...ek });
  const uygula = async () => { const { surum } = await gorunumu(); return istek(c.planlama, 'POST', '/plan/taslagim/uygula', { taslakSurumu: surum }); };
  const kur = async () => {
    const { urun, rev } = await r.urunAc(), { emir } = await r.emirAc(rev);
    await yayinla({ calismaSurumu: await planla() });
    const { C, surum } = await oku(), rota = rotasi(C, emir), idler = rota.map((x) => `${String(emir)}.${String(x.k)}`), opler = rota.map((x) => String(x.opKimlik));
    const S = Math.ceil(C.plan.ops[idler[1]!].S) + 30;
    return { urun, rev, emir, C, surum, idler, opler, S, guncelle: async (d: Degisim) => { await r.degistir(urun, rev, d); await r.guncelle(emir); } };
  };

  // Yer değiştiren iki operasyondan sona geçen taşınır: başa geçenin ileri saate taşınması ardındaki başlamış saati iter, sunucu bunu ayrıca reddeder.
  for (const d of ['ortaya', 'basa', 'sira', 'ilk-cikti'] as const) test(`T8, T8b ${d}: taslaktaki taşıma kendi operasyonunda kalır; kimse dokunmadıysa sorulmadan uygulanır`, async () => {
    const e = await kur(), i = d === 'sira' ? 0 : 1, op = e.opler[i]!;
    await tasi(e.idler[i]!, o.makineA(), e.S);
    const once = kilitler((await gorunumu()).C, e.emir);
    assert.equal(once[op], e.S);
    await e.guncelle(d);
    const g = await gorunumu(), beklenen = Object.fromEntries(Object.entries(once).filter(([op]) => d !== 'ilk-cikti' || op !== e.opler[0]));
    assert.equal(kilitler(g.C, e.emir)[op], e.S);
    assert.deepEqual(Object.keys(kilitler(g.C, e.emir)).filter((x) => !(x in beklenen)), [], 'başka operasyona kilit yazılmaz');
    assert.deepEqual(g.satirlar.map((s) => [s.komut.tur, s.hata === null]), [['tasi', true], ['diz', false]], 'dizme yeniden istenir');
    await diz();
    const y = await uygula();
    assert.equal(y.statusCode, 200, y.body);
    assert.equal(y.json<{ durum: string }>().durum, 'uygulandi', y.body);
    assert.equal(kilitler((await oku()).C, e.emir)[op], e.S);
  });

  test('T8: taşınan operasyon rotadan çıkınca satır nedenini söyler, Uygula yazmaz; geri alınınca taslak boşalır', async () => {
    const e = await kur();
    assert.equal((await komut({ tur: 'tasi', isId: e.idler[1]!, tezgah: o.makineA(), baslangic: e.S })).statusCode, 200);
    await e.guncelle('orta-cikti');
    const g = await gorunumu(), k = e.idler[1]!.split('.')[1]!, neden = `Rota güncellendi, OP ${k} artık yok; bu değişikliği geri alın.`;
    assert.equal(g.satirlar[0]!.hata, neden);
    assert.deepEqual(kilitler(g.C, e.emir), {});
    const y = await uygula();
    assert.equal(y.statusCode, 409, y.body);
    assert.ok(y.body.includes(neden), y.body);
    assert.deepEqual(kilitler((await oku()).C, e.emir), {});
    // Kalkan satır eski rotasıyla durur; ardından yazılan dizme ve taşıma bugünkü rotayladır.
    await diz();
    assert.deepEqual((await gorunumu()).satirlar.map((x) => x.hata), [neden, null]);
    const { taslak } = await tamam<TaslakCevabi>(c.planlama, 'POST', '/plan/taslagim/geri-al', { taslakSurumu: (await gorunumu()).surum });
    const son = `${String(e.emir)}.${String(rotasi(g.C, e.emir).find((x) => String(x.opKimlik) === e.opler[2])!.k)}`;
    const yeni = await komut({ tur: 'tasi', isId: son, tezgah: o.makineA(), baslangic: e.S + 40 }, {}, taslak!.surum);
    assert.equal(yeni.statusCode, 200, yeni.body);
    const x = await gorunumu();
    assert.deepEqual(x.satirlar.map((q) => [q.hata, q.kalkti]), [[neden, true], [null, undefined]]);
    assert.equal(kilitler(x.C, e.emir)[e.opler[2]!], e.S + 40);
    let t: TaslakCevabi = await taslagim();
    while (t.taslak !== null) {
      assert.equal(t.taslak.satirlar[0]!.hata, neden, 'yeniden yazılınca da neden kalır');
      t = await tamam<TaslakCevabi>(c.planlama, 'POST', '/plan/taslagim/geri-al', { taslakSurumu: t.taslak.surum });
    }
  });

  test('T8: güncellemeden sonra yazılan satır eskisiyle birlikte doğru operasyonda; rota bir daha değişince ikisi de', async () => {
    const e = await kur();
    await tasi(e.idler[1]!, o.makineA(), e.S);
    const ikinci = await r.degistir(e.urun, e.rev, 'basa');
    await r.guncelle(e.emir);
    const C1 = (await gorunumu()).C, son = rotasi(C1, e.emir).at(-1)!;
    await tasi(`${String(e.emir)}.${String(son.k)}`, o.makineA(), e.S + 40);
    assert.equal(String(son.opKimlik), e.opler[2]);
    await r.revizyonAc(e.urun, ikinci, (l) => [l[2]!, l[0]!, l[1]!, l[3]!].map((x, n) => ({ ...x, bilesenler: n === 0 ? l[0]!.bilesenler : [] })));
    await r.guncelle(e.emir);
    const x = kilitler((await gorunumu()).C, e.emir);
    assert.deepEqual([x[e.opler[1]!], x[e.opler[2]!]], [e.S, e.S + 40]);
  });

  for (const sirasi of ['güncellemeden önce', 'güncellemeden sonra'] as const) test(`T8b: ortak çalışmada aynı emre ${sirasi} dokunulduysa sorulur, seçilince taşıma kendi operasyonuna yazılır`, async () => {
    const e = await kur();
    await tasi(e.idler[1]!, o.makineA(), e.S);
    const dokun = async () => {
      const { C, surum } = await oku(), k = rotasi(C, e.emir).find((x) => String(x.opKimlik) === e.opler[2])!.k;
      await calismaKaydet({ ...C, locks: { ...C.locks, [`${String(e.emir)}.${String(k)}`]: { m: o.makineA(), S: e.S + 90 } } } as unknown as Calisma, surum, c.yonetici);
    };
    if (sirasi === 'güncellemeden önce') await dokun();
    await e.guncelle('basa');
    if (sirasi === 'güncellemeden sonra') await dokun();
    const y = await uygula(), s = y.json<{ durum: string; catismalar: { anahtar: string }[] }>();
    assert.equal(s.durum, 'secim', y.body);
    assert.ok(s.catismalar.some((x) => x.anahtar === `emir:${String(e.emir)}`), y.body);
    const { surum } = await gorunumu(), { surum: calismaSurumu } = await oku();
    await tamam(c.planlama, 'POST', '/plan/taslagim/secim', { taslakSurumu: surum, calismaSurumu, secimler: Object.fromEntries(s.catismalar.map((x) => [x.anahtar, 'benim'])) });
    assert.equal(kilitler((await gorunumu()).C, e.emir)[e.opler[1]!], e.S);
    const { rota } = (await r.sahip().tek<{ rota: N }>("SELECT taban_imzasi->'rota' AS rota FROM plan_taslagi"))!;
    assert.deepEqual(rota[String(e.emir)], gorulen((await oku()).C, e.emir)[String(e.emir)], 'yeni taban bugünkü rotayla saklanır');
  });

  // Çok yazmada (13) kaynak geçmişten okunmaz, fark taslağın tabanıyla bugünkünden kurulur; azda her yazma kendi günündeki rotayla okunur.
  for (const yazma of [1, 13]) test(`T8b: başkasının başka emirdeki ${String(yazma)} değişikliği, rota güncellendi diye bu emrin çatışması sayılmaz`, async () => {
    const e = await kur(), b = await r.urunAc([r.adim('B', 5)]), { emir: baska } = await r.emirAc(b.rev);
    await yayinla({ calismaSurumu: await planla() });
    await tasi(e.idler[1]!, o.makineA(), e.S);
    await e.guncelle('basa');
    for (let n = 0; n < yazma; n++) {
      const { C, surum } = await oku(), id = `${String(baska)}.${String(rotasi(C, baska)[0]!.k)}`;
      await calismaKaydet({ ...C, locks: { ...C.locks, [id]: { m: o.makineB(), S: e.S + n } } } as unknown as Calisma, surum, c.yonetici);
    }
    await diz();
    const y = await uygula();
    assert.equal(y.json<{ durum: string }>().durum, 'uygulandi', y.body);
  });

  test('T8b: çatışmanın kaynağı yalnız emre dokunandır; güncellemeden sonra başka ayar yazan sayılmaz', async () => {
    const e = await kur();
    await tasi(e.idler[1]!, o.makineA(), e.S);
    const x = await oku();
    await calismaKaydet({ ...x.C, locks: { ...x.C.locks, [e.idler[2]!]: { m: o.makineA(), S: e.S + 90 } } } as unknown as Calisma, x.surum, c.yonetici);
    await e.guncelle('basa');
    const z = await oku();
    await calismaKaydet({ ...z.C, param: { ...z.C.param, chgTL: 55 } } as unknown as Calisma, z.surum);
    const y = (await uygula()).json<{ durum: string; catismalar: { anahtar: string; kaynaklar: { kim: string }[] }[] }>();
    assert.equal(y.durum, 'secim');
    assert.equal(y.catismalar.find((q) => q.anahtar === `emir:${String(e.emir)}`)?.kaynaklar.length, 1, JSON.stringify(y));
  });

  test('T8c: güncellemeden önce açılmış sayfanın komutları yanlış operasyona yazılmaz; güncel sayfanınki yazılır', async () => {
    const e = await kur(), eski = { gorulenRota: gorulen(e.C, e.emir) };
    await e.guncelle('basa');
    const { C, surum } = await oku(), isId = e.idler[1]!, tezgah = o.makineA();
    const dogrudan = { is: { isId, tezgah, baslangic: e.S }, kaydir: { adimlar: [{ isId, tezgah, baslangic: e.S }] }, planaAl: { emirId: String(e.emir), tezgah, baslangic: e.S } };
    const retler = [
      await komut({ tur: 'tasi', ...dogrudan.is }, eski), await komut({ tur: 'adim-uzadi', isId, ekSaat: 1 }, eski),
      await istek(c.planlama, 'POST', '/plan/planlama-calismasi/is-tasi', { calismaSurumu: surum, ...dogrudan.is, ...eski }),
      await istek(c.planlama, 'POST', '/plan/planlama-calismasi/isleri-kaydir', { calismaSurumu: surum, ...dogrudan.kaydir, ...eski }),
      await istek(c.planlama, 'POST', '/plan/planlama-calismasi/plana-al', { calismaSurumu: surum, ...dogrudan.planaAl, ...eski }),
    ];
    for (const x of retler) { assert.equal(x.statusCode, 409, x.body); assert.match(x.body, /Rota bu sırada güncellendi; sayfayı yenileyin/); }
    assert.equal((await gorunumu()).surum, null);
    assert.deepEqual((await oku()).surum, surum);
    const yeni = `${String(e.emir)}.${String(rotasi(C, e.emir).find((x) => String(x.opKimlik) === e.opler[1])!.k)}`;
    const y = await komut({ tur: 'tasi', ...dogrudan.is, isId: yeni }, { gorulenRota: gorulen(C, e.emir) });
    assert.equal(y.statusCode, 200, y.body);
    assert.equal(kilitler((await gorunumu()).C, e.emir)[e.opler[1]!], e.S);
    const d = await istek(c.planlama, 'POST', '/plan/planlama-calismasi/is-tasi', { calismaSurumu: surum, ...dogrudan.is, isId: yeni, gorulenRota: gorulen(C, e.emir) });
    assert.equal(d.statusCode, 200, d.body);
  });
});
