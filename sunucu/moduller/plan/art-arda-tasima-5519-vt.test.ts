import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { IsTasiOnizlemesiCevabi } from '#paylasilan/sozlesme/planlama-atolye.ts';
import type { CalismaTaslagiCevabi, DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi, TaslakCevabi, TaslakUygulaCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { tesisGunBasi } from '#paylasilan/zaman.ts';
import { PLANLAMA_ANAHTARI } from './disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 5519: Kokpit'in bütün yolu uçlardan: taşı, diz, bir daha taşı, diz, Uygula, Canlıya al. Hesap ve saklama kuralları
// art-arda-tasima-5519.test.ts'te sınanır; burada satırın veritabanından dönüşü, önizlemenin taslağı okuması ve dışarı ne verildiği.
// Veriler uydurmadır (08:00-17:00, mola 12:00-13:00, her gün).
describe('plan (gerçek PostgreSQL): art arda taslak taşıması (5519)', () => {
  const { c, istek, tamam, yeniAdim, isEmirleriAc, durum } = planTestOrtami();
  type Yer = { m: string; S: number; C: number };
  type Calisma = Record<string, unknown> & { dataVer: number; plan: (Record<string, unknown> & { dataVer: number; ops: Record<string, Yer> }) | null };
  const TASLAK = '/plan/taslagim';
  const calismaOku = async () => { const r = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi'); return { calisma: r.calisma as unknown as Calisma, surum: r.surum! }; };
  const bekle = async (is: string) => {
    for (let i = 0; i < 600; i++) {
      const d = await tamam<DegerlendirmeDurumuCevabi>(c.planlama, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      if (d.durum === 'bitti') return d.cevap;
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      await new Promise((t) => { setTimeout(t, 100); });
    }
    return assert.fail('hesap bitmedi');
  };
  const ops = (t: TaslakCevabi): Record<string, Yer> => (t.calisma as unknown as Calisma).plan!.ops;
  const yakin = (a: number, b: number, ne: string): void => { assert.ok(Math.abs(a - b) < 0.01, `${ne}: ${String(a)} ile ${String(b)}`); };
  // Taslağın oynatma alanları kişiye verilmez.
  const temiz = (govde: string, ne: string): void => { for (const alan of ['gorulen', 'dizilmemis', 'onceki"', 'bitis0', 'yedek']) assert.equal(govde.includes(alan), false, `${ne}: ${alan} dışarı verilmedi`); };

  async function hazirla(kod: string, adet: number) {
    const sahip = durum().ortam!.sahip;
    const merkez = (await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: `RT-${kod}`, ad: `Deneme ${kod}`, aciklama: null })).id;
    const ist = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: `RT-${kod}`, ad: `Deneme ${kod}`, isMerkeziId: merkez })).id;
    const mk = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: `RT-${kod}1`, ad: `Deneme ${kod}1`, istasyonId: ist })).id;
    const vardiya = (await sahip.sorgu<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ($1, '08:00', '17:00') RETURNING id", [`ORN ${kod}`]))[0]!.id;
    await sahip.sorgu("INSERT INTO vardiya_molasi (vardiya_id, baslangic, bitis) VALUES ($1, '12:00', '13:00')", [vardiya]);
    await sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 7) g', [merkez, vardiya]);
    // Her iş ayrı emirdir: taşınan iki iş birbirinin öncülü değildir.
    const idler: number[] = [];
    for (let i = 0; i < adet; i++) idler.push((await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: mk } })], 10))[0]!);
    const { calisma, surum } = await calismaOku();
    const kur = await bekle((await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum, istek: { tur: 'plan-kur' } })).is);
    assert.ok(kur.sonuc.tur === 'plan-kur');
    const dataVer = calisma.dataVer + 1;
    await tamam(c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger: { ...calisma, dataVer, plan: { ...kur.sonuc.plan, dataVer, kaynak: 'sifir' } }, beklenenSurum: surum });
    const ortak = await calismaOku();
    const isler = Object.entries(ortak.calisma.plan!.ops).filter(([, r]) => r.m === String(mk)).sort((x, y) => x[1].S - y[1].S).map(([k]) => k);
    assert.equal(isler.length, adet, 'işler tezgâhta');
    return { mk: String(mk), isler, idler, gun0: tesisGunBasi((ortak.calisma['D'] as { meta: { baslangic: string } }).meta.baslangic) };
  }
  const onizle = async (cerez: string, isId: string, tezgah: string, S: number) =>
    tamam<IsTasiOnizlemesiCevabi>(cerez, 'GET', `/plan/planlama-calismasi/is-tasi-onizlemesi?isId=${encodeURIComponent(isId)}&tezgah=${tezgah}&baslangic=${String(S)}`);
  const surumu = async (): Promise<number | null> => (await tamam<TaslakCevabi>(c.planlama, 'GET', TASLAK)).taslak?.surum ?? null;
  // Kokpit'in Uygula'sı: komutu yazar, taslağı dizer.
  const tasiVeDiz = async (isId: string, tezgah: string, baslangic: number): Promise<TaslakCevabi> => {
    const y = await istek(c.planlama, 'POST', `${TASLAK}/komut`, { taslakSurumu: await surumu(), komut: { tur: 'tasi', isId, tezgah, baslangic } });
    assert.equal(y.statusCode, 200, y.body); temiz(y.body, 'komut cevabı');
    const taslakSurumu = y.json<TaslakCevabi>().taslak!.surum;
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', `${TASLAK}/degerlendirme`, { taslakSurumu, istek: { tur: 'plan-uygula', isler: ['*'] } });
    await bekle(is);
    const d = await istek(c.planlama, 'POST', `${TASLAK}/diz`, { taslakSurumu, is });
    assert.equal(d.statusCode, 200, d.body); temiz(d.body, 'dizme cevabı');
    return d.json<TaslakCevabi>();
  };

  test('K1, K9, K11, K13: iki taşıma da önizlemedeki yerinde kalır; önizleme kişinin taslağını okur; Uygula ve Canlıya al ikisini de yeni yerinde yazar', async () => {
    const { mk, isler, idler, gun0 } = await hazirla('TA', 4);
    const [x, y] = [isler[0]!, isler[1]!];
    const once = (await calismaOku()).calisma.plan!.ops;
    const yer1 = 48 + 9, yer2 = 72 + 10;

    const oz1 = await onizle(c.planlama, x, mk, yer1);
    assert.equal(oz1.gecerli, true, oz1.ileti ?? '');
    const d1 = await tasiVeDiz(x, mk, yer1);
    yakin(ops(d1)[x]!.S, oz1.isler.find((i) => i.isId === x)!.S, 'birinci taşıma önizlemedeki saatte');

    // K11: taslağı olan kişi kendi yerini, öteki kişi ortak plandakini eski yer olarak görür; önizleme yazmaz.
    const s0 = await surumu(), oz2 = await onizle(c.planlama, y, mk, yer2);
    yakin((await onizle(c.planlama, x, mk, yer2)).isler.find((i) => i.isId === x)!.eskiS, ops(d1)[x]!.S, 'taslaktaki yer');
    yakin((await onizle(c.planlama2, x, mk, yer2)).isler.find((i) => i.isId === x)!.eskiS, once[x]!.S, 'başkasının taslağı görünmez');
    assert.equal(await surumu(), s0, 'önizleme yazmaz');
    assert.deepEqual((await calismaOku()).calisma.plan!.ops, once, 'ortak plan değişmedi');

    const d2 = await tasiVeDiz(y, mk, yer2);
    assert.deepEqual(d2.taslak!.satirlar.map((s) => [s.komut.tur, s.hata]), [['tasi', null], ['diz', null], ['tasi', null], ['diz', null]]);
    yakin(ops(d2)[x]!.S, ops(d1)[x]!.S, 'birinci taşıma ikinciden sonra yerinde');
    yakin(ops(d2)[y]!.S, oz2.isler.find((i) => i.isId === y)!.S, 'ikinci taşıma önizlemedeki saatte');
    const okunan = await istek(c.planlama, 'GET', TASLAK);
    temiz(okunan.body, 'okuma'); assert.deepEqual(ops(okunan.json<TaslakCevabi>()), ops(d2), 'okunan görünüm aynı');

    const u = await tamam<TaslakUygulaCevabi>(c.planlama, 'POST', `${TASLAK}/uygula`, { taslakSurumu: d2.taslak!.surum });
    assert.equal(u.durum, 'uygulandi');
    const ortak = await calismaOku();
    yakin(ortak.calisma.plan!.ops[x]!.S, ops(d2)[x]!.S, 'ortak plan, birinci'); yakin(ortak.calisma.plan!.ops[y]!.S, ops(d2)[y]!.S, 'ortak plan, ikinci');
    assert.equal(ortak.calisma.plan!.dataVer, ortak.calisma.dataVer, 'plan güncel');
    temiz(JSON.stringify(ortak.calisma), 'ortak çalışma');

    const t = await tamam<CalismaTaslagiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Deneme art arda', calismaSurumu: ortak.surum });
    const g = async () => (await tamam<PlanCevabi>(c.planlama, 'GET', `/plan?taslak=${String(t.taslak.id)}`)).taslak!.surum;
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(t.taslak.id)}/onaya-gonder`, { surum: await g(), not: null });
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(t.taslak.id)}/canliya-al`, { surum: await g(), cakismalariKabul: true });
    const canli = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.filter((q) => idler.includes(q.isEmriId)).map((q) => Date.parse(q.baslangic)).sort((p, q) => p - q);
    const beklenen = isler.map((k) => gun0 + ops(d2)[k]!.S * 3_600_000).sort((p, q) => p - q);
    assert.equal(canli.length, 4);
    for (const [i, s] of canli.entries()) assert.ok(Math.abs(s - beklenen[i]!) < 60_000, `canlı ${String(i)}: ${new Date(s).toISOString()} ile ${new Date(beklenen[i]!).toISOString()}`);
  });

  test('K9, K14: taslak 1 MB\'ı aşınca da yazılır, 4 MB\'ı aşınca bugünkü iletiyle reddedilir; ileti satırın içini göstermez', async () => {
    const { mk, isler } = await hazirla('TB', 3);
    const d1 = await tasiVeDiz(isler[0]!, mk, 48 + 9);
    const d2 = await tasiVeDiz(isler[1]!, mk, 72 + 10);
    yakin(ops(d2)[isler[0]!]!.S, ops(d1)[isler[0]!]!.S, 'ikinci hazırlık');
    // İlk dizmenin farkına oynatmayı değiştirmeyen dolgu işler eklenir (planda olmayan işin farkı).
    const doldur = async (adet: number): Promise<void> => {
      const dolgu = Object.fromEntries(Array.from({ length: adet }, (_, i) => [`ORN-DOLGU-${String(i)}`, { m: mk, S: 900 + i, C: 901 + i, not: 'x'.repeat(900) }]));
      await durum().ortam!.sahip.sorgu("UPDATE plan_taslagi SET komutlar = jsonb_set(komutlar, '{1,komut,gorulen,ops}', (komutlar #> '{1,komut,gorulen,ops}') || $1::jsonb)", [JSON.stringify(dolgu)]);
    };
    const komut = { tur: 'tasi', isId: isler[2]!, tezgah: mk, baslangic: 96 + 9 };
    await doldur(2000);
    const y = await istek(c.planlama, 'POST', `${TASLAK}/komut`, { taslakSurumu: await surumu(), komut });
    assert.equal(y.statusCode, 200, y.body.slice(0, 300)); temiz(y.body, '2 MB cevap');
    await doldur(5000);
    const b = await istek(c.planlama, 'POST', `${TASLAK}/komut`, { taslakSurumu: await surumu(), komut: { ...komut, baslangic: 96 + 14 } });
    assert.equal(b.statusCode, 413, b.body.slice(0, 300));
    assert.match(b.body, /Taslak çok büyüdü; canlıya alın ya da bir kısmını geri alın\./); temiz(b.body, 'hata'); assert.ok(b.body.length < 500);
    await tamam(c.planlama, 'POST', `${TASLAK}/vazgec`, { taslakSurumu: await surumu() });
  });

  test('K6a: son dizme geri alındıktan sonra yazılan taşımanın ve dizmenin işareti saklanır, sonraki yazmada silinmez', async () => {
    const { mk, isler } = await hazirla('TC', 4);
    const isaretler = async (): Promise<boolean[]> => (await durum().ortam!.sahip.sorgu<{ d: boolean }>("SELECT x ? 'dizilmemis' AS d FROM plan_taslagi t, jsonb_array_elements(t.komutlar) WITH ORDINALITY AS e(x, sira) ORDER BY sira")).map((s) => s.d);
    const yaz = async (isId: string, baslangic: number): Promise<TaslakCevabi> => tamam<TaslakCevabi>(c.planlama, 'POST', `${TASLAK}/komut`, { taslakSurumu: await surumu(), komut: { tur: 'tasi', isId, tezgah: mk, baslangic } });
    await tasiVeDiz(isler[0]!, mk, 48 + 9);
    await tasiVeDiz(isler[1]!, mk, 72 + 10);
    await tamam(c.planlama, 'POST', `${TASLAK}/geri-al`, { taslakSurumu: await surumu() });
    assert.deepEqual(await isaretler(), [false, false, false]);
    const oz = await onizle(c.planlama, isler[2]!, mk, 96 + 9);
    const y = await yaz(isler[2]!, 96 + 9);
    assert.deepEqual(await isaretler(), [false, false, false, true]);
    const kilit = (t: TaslakCevabi, k: string) => (t.calisma as unknown as { locks: Record<string, { S: number }> }).locks[k]!.S;
    yakin(kilit(y, isler[2]!), oz.isler.find((i) => i.isId === isler[2])!.S, 'önizleme = kilit');
    const d = await tasiVeDiz(isler[3]!, mk, 120 + 9);
    assert.deepEqual(await isaretler(), [false, false, false, true, true, true]);
    assert.ok(d.taslak!.satirlar.every((s) => s.hata === null));
    for (const [i, S] of [48 + 9, 72 + 10, 96 + 9, 120 + 9].entries()) yakin(ops(d)[isler[i]!]!.S, S, `iş ${String(i)}`);
    await tamam(c.planlama, 'POST', `${TASLAK}/vazgec`, { taslakSurumu: await surumu() });
  });

  test('5518 D1b: Geri al değişiklikten önceki planı aynen getirir ve dizme istemez; yedek dışarı verilmez, sınırda önce o düşer, bozuksa yok sayılır', async () => {
    const { mk, isler } = await hazirla('TD', 4);
    const yedekler = async (): Promise<boolean[]> => (await durum().ortam!.sahip.sorgu<{ y: boolean }>("SELECT x->'komut' ? 'yedek' AS y FROM plan_taslagi t, jsonb_array_elements(t.komutlar) WITH ORDINALITY AS e(x, sira) ORDER BY sira")).map((q) => q.y);
    const geri = async (): Promise<TaslakCevabi> => { const r = await istek(c.planlama, 'POST', `${TASLAK}/geri-al`, { taslakSurumu: await surumu() }); assert.equal(r.statusCode, 200, r.body); temiz(r.body, 'geri al cevabı'); return r.json<TaslakCevabi>(); };
    const bekleyen = (t: TaslakCevabi): number => ((t.calisma as unknown as { bekleyen?: unknown[] }).bekleyen ?? []).length;
    // Oynatma anı her okumada yenidir; öteki bütün alanlar karşılaştırılır.
    const ayni = (t: TaslakCevabi): unknown => JSON.parse(JSON.stringify(t.calisma, (k, v: unknown) => (k === 't' || k === 'zaman' ? undefined : v)));
    const d1 = await tasiVeDiz(isler[0]!, mk, 48 + 9), d2 = await tasiVeDiz(isler[1]!, mk, 72 + 10);
    assert.deepEqual(await yedekler(), [false, true, false, false]);
    assert.notDeepEqual(ops(d2), ops(d1));
    // İlk istek yalnız dizmeyi alır: plan güncel sayılmaz. İkincisi değişikliği alır: önceki görünüm bire bir döner.
    assert.ok(bekleyen(await geri()) > 0, 'yarıda kalan Geri al');
    const g = await geri();
    assert.deepEqual(ayni(g), ayni(d1)); assert.deepEqual(g.taslak!.satirlar, d1.taslak!.satirlar); assert.equal(bekleyen(g), 0);
    assert.deepEqual(ayni(await tamam<TaslakCevabi>(c.planlama, 'GET', TASLAK)), ayni(d1), 'yenileyince aynı');
    // Sınır: yedek sonraki komutta 4 MB'ı aştırırsa komut reddedilmez, yedek düşer.
    await tasiVeDiz(isler[1]!, mk, 72 + 10);
    const sahip = durum().ortam!.sahip;
    await sahip.sorgu("UPDATE plan_taslagi SET komutlar = jsonb_set(komutlar, '{1,komut,yedek,plan,dolgu}', to_jsonb(repeat('x', 4200000)))", []);
    const y = await istek(c.planlama, 'POST', `${TASLAK}/komut`, { taslakSurumu: await surumu(), komut: { tur: 'tasi', isId: isler[2]!, tezgah: mk, baslangic: 96 + 9 } });
    assert.equal(y.statusCode, 200, y.body.slice(0, 300)); assert.deepEqual(await yedekler(), [false, false, false, false, false]);
    await geri(); await geri();
    assert.ok(bekleyen(await geri()) > 0, 'yedek yoksa yeniden dizilir');
    await tamam(c.planlama, 'POST', `${TASLAK}/vazgec`, { taslakSurumu: await surumu() });
    // Bozuk yedek satırı düşürmez.
    const e1 = await tasiVeDiz(isler[0]!, mk, 48 + 9); await tasiVeDiz(isler[1]!, mk, 72 + 10);
    await sahip.sorgu("UPDATE plan_taslagi SET komutlar = jsonb_set(komutlar, '{1,komut,yedek,onceki}', '3'::jsonb)", []);
    await geri(); const b = await geri();
    assert.deepEqual(b.taslak!.satirlar, e1.taslak!.satirlar); assert.ok(bekleyen(b) > 0);
    await tamam(c.planlama, 'POST', `${TASLAK}/vazgec`, { taslakSurumu: await surumu() });
  });

  test('5518 D1b: beklemeden yazılan on karışık değişiklik ve arada Geri al düşmez; tek hesap hepsini dizer, elle sıra ve son taşıma tutar', async () => {
    const { mk, isler } = await hazirla('TE', 5);
    const [a, b, d, e, f] = isler as [string, string, string, string, string];
    const bekleyen = (t: TaslakCevabi): number => ((t.calisma as unknown as { bekleyen?: unknown[] }).bekleyen ?? []).length;
    const tasi = (isId: string, baslangic: number) => ({ tur: 'tasi', isId, tezgah: mk, baslangic });
    const sirala = (isId: string, sira: string[]) => ({ tur: 'istasyon-sira', tezgah: mk, isId, sira });
    const adimlar: (Record<string, unknown> | 'geri')[] = [
      tasi(a, 48 + 9), sirala(d, [d, b]), tasi(e, 72 + 9), 'geri', sirala(f, [d, f, b]), tasi(e, 96 + 9),
      { tur: 'istasyon-sira-kaldir', tezgahlar: [mk] }, sirala(f, [f, b, d]), tasi(a, 48 + 10), 'geri', tasi(a, 48 + 11), sirala(b, [f, d, b]),
    ];
    let son: TaslakCevabi | null = null, n = 0;
    for (const [i, x] of adimlar.entries()) {
      const r = x === 'geri' ? await istek(c.planlama, 'POST', `${TASLAK}/geri-al`, { taslakSurumu: await surumu() }) : await istek(c.planlama, 'POST', `${TASLAK}/komut`, { taslakSurumu: await surumu(), komut: x });
      assert.equal(r.statusCode, 200, `${String(i)}: ${r.body}`); temiz(r.body, String(i));
      son = r.json<TaslakCevabi>(); n += x === 'geri' ? -1 : 1;
      assert.equal(son.taslak!.satirlar.length, n, `${String(i)}: satır sayısı`);
      assert.ok(son.taslak!.satirlar.every((q) => q.hata === null), JSON.stringify(son.taslak!.satirlar));
      assert.ok(bekleyen(son) > 0, `${String(i)}: dizilmeyi bekler`);
    }
    const taslakSurumu = son!.taslak!.surum;
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', `${TASLAK}/degerlendirme`, { taslakSurumu, istek: { tur: 'plan-uygula', isler: ['*'] } });
    await bekle(is);
    const g = await tamam<TaslakCevabi>(c.planlama, 'POST', `${TASLAK}/diz`, { taslakSurumu, is });
    assert.equal(bekleyen(g), 0); assert.ok(g.taslak!.satirlar.every((q) => q.hata === null));
    const o = ops(g);
    assert.equal(Object.keys(o).filter((k) => isler.includes(k)).length, 5, 'hiçbir iş düşmedi');
    yakin(o[a]!.S, 48 + 11, 'son taşıma'); yakin(o[e]!.S, 96 + 9, 'geri alınandan sonraki taşıma');
    assert.ok(o[f]!.S < o[d]!.S && o[d]!.S < o[b]!.S, `elle sıra: ${JSON.stringify([o[f], o[d], o[b]])}`);
    assert.deepEqual(ops(await tamam<TaslakCevabi>(c.planlama, 'GET', TASLAK)), o, 'yenileyince aynı');
    await tamam(c.planlama, 'POST', `${TASLAK}/vazgec`, { taslakSurumu: await surumu() });
  });
});
