import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { AtolyeKomutuCevabi, IsTasiOnizlemesiCevabi } from '#paylasilan/sozlesme/planlama-atolye.ts';
import type { CalismaTaslagiCevabi, CanliFarkiCevabi, DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { PLANLAMA_ANAHTARI } from './disari.ts';
import { planSaati } from './planlama-kurallar.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 2176 (yol haritası adım 3): planlamanın uçtan uca zinciri, ekranın sırasıyla ve yalnız uçlardan. Rota emre kopyalanır (iş emirleri),
// Planlama çalışması okunur ve kaydedilir, sunucu motoru planı kurar (plan-kur), plan çalışmaya alınır, taslağa yazılır, onaya gider ve
// canlıya alınır; canlıda işler tezgâhında ve sırasında durur, çalışmayla farkı yoktur; atölye bir işi kaydırır. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): planlama zinciri, emirden canlıya ve atölyeye', () => {
  const { c, vt, tamam, istek, yeniAdim, isEmirleriAc, durum } = planTestOrtami();
  let makineA = 0;
  before(() => { ({ makineA } = durum()); });

  type Calisma = Record<string, unknown> & { dataVer: number; plan: (Record<string, unknown> & { ops: Record<string, { m: string; S: number; C: number }> }) | null; locks: Record<string, unknown> };
  const calismaOku = async () => {
    const r = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi');
    assert.ok(r.calisma, 'çalışma okunur');
    return { calisma: r.calisma as unknown as Calisma, surum: r.surum };
  };
  const calismaKaydet = async (calisma: Calisma, beklenenSurum: number | null) =>
    (await tamam<{ kayit: { surum: number } }>(c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger: calisma, beklenenSurum })).kayit.surum;
  // Ekranın iki adımı (463 a): başlatma iş kimliği verir, sonuç kimlikle beklenir.
  const planKur = async (surum: number) => {
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum, istek: { tur: 'plan-kur' } });
    for (let i = 0; i < 600; i++) {
      const d = await tamam<DegerlendirmeDurumuCevabi>(c.planlama, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      if (d.durum === 'bitti') return d.cevap;
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      await new Promise((t) => { setTimeout(t, 100); });
    }
    return assert.fail('plan kurma sonucu gelmedi');
  };

  test('ZT-01: emir, plan kur, taslak, onay, canlı ve atölyede kaydırma', async () => {
    // 1. Emir: iki adımlı rota emre kopyalanır, iki iş emri aynı tezgâhta.
    const [i1, i2] = await isEmirleriAc([yeniAdim(), yeniAdim()], 10) as [number, number];

    // 2. Çalışma: sunucu emirleri çalışmaya birleştirir; ekran kaydeder.
    const ilk = await calismaOku();
    let surum = await calismaKaydet(ilk.calisma, ilk.surum);

    // 3. Planı kur: motor sunucuda koşar, iki adım da yerleşir.
    const cevap = await planKur(surum);
    assert.equal(cevap.sonuc.tur, 'plan-kur');
    if (cevap.sonuc.tur !== 'plan-kur') return;
    const ops = cevap.sonuc.plan['ops'] as Record<string, { m: string; S: number; C: number; job: string }>;
    const tezgahtakiler = Object.entries(ops).filter(([, r]) => r.m === String(makineA));
    assert.ok(tezgahtakiler.length >= 2, `iki adım tezgâhta: ${JSON.stringify(ops)}`);

    // 4. Plan çalışmaya alınır (ekran: kurulanPlaniAl ve kayıt), plan güncel.
    const { calisma: c1, surum: s1 } = await calismaOku();
    assert.equal(cevap.dataVer, c1.dataVer, 'plan, okunan çalışmanın verisiyle kuruldu');
    const dataVer = c1.dataVer + 1;
    surum = await calismaKaydet({ ...c1, dataVer, plan: { ...cevap.sonuc.plan, dataVer, kaynak: 'sifir' } as unknown as Calisma['plan'] }, s1);

    // 5. Taslağa yazılır, onaya gider, canlıya alınır (ekran: calismayiGonder, hedef canlı).
    const y = await tamam<CalismaTaslagiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Deneme zincir', calismaSurumu: surum });
    assert.ok(y.yazilan >= 2, JSON.stringify(y));
    assert.deepEqual(y.yazilamaz, []);
    const taslakSurumu = async () => (await tamam<PlanCevabi>(c.planlama, 'GET', `/plan?taslak=${String(y.taslak.id)}`)).taslak!.surum;
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(y.taslak.id)}/onaya-gonder`, { surum: await taslakSurumu(), not: null });
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(y.taslak.id)}/canliya-al`, { surum: await taslakSurumu(), cakismalariKabul: true });

    // 6. Canlı: iki iş emri tezgâhında, rotadaki sırayla; iş emri makinesi yazıldı; çalışmayla farkı yok.
    const canli = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
    const yer = (id: number) => canli.yerlesimler.find((x) => x.isEmriId === id);
    const [y1, y2] = [yer(i1), yer(i2)];
    assert.ok(y1 && y2, 'iki iş canlıda yerleşti');
    assert.deepEqual([y1.kaynak, y2.kaynak], [{ tur: 'makine', id: makineA }, { tur: 'makine', id: makineA }]);
    assert.ok(Date.parse(y1.bitis) <= Date.parse(y2.baslangic), 'ikinci adım birinciden sonra');
    const makine = await vt().tx((db) => db.sorgu<{ id: number; makine_id: number | null }>('SELECT id, makine_id FROM uretim_emirleri_is_emri WHERE id = ANY($1::int[]) ORDER BY id', [[i1, i2]]));
    assert.deepEqual(makine.map((x) => x.makine_id), [makineA, makineA]);
    const fark = await tamam<CanliFarkiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi/canli-farki');
    assert.ok(fark, 'çalışmada plan var');
    const bizim = new Set(tezgahtakiler.map(([k]) => k));
    assert.deepEqual(fark.isler.filter((x) => x.k !== null && bizim.has(x.k)), [], 'canlıya alınan çalışma canlıda yerinde');
    assert.deepEqual([fark.ayni, fark.yayinda], [true, true], '4837: canlı plan bu çalışmanın kendisidir, gönderilecek bir şey yok');

    // 4837 K4: çalışma son yayından beri yazılmamış olsa da canlıdaki yer başkaysa plan canlıda sayılmaz.
    const kaydir = (yon: string) => vt().tx((db) => db.sorgu(`UPDATE plan_yerlesimi SET baslangic = baslangic ${yon} interval '30 days', bitis = bitis ${yon} interval '30 days' WHERE is_emri_id = $1`, [i1]));
    await kaydir('+');
    const farkli = (await tamam<CanliFarkiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi/canli-farki'))!;
    assert.deepEqual([farkli.ayni, farkli.yayinda], [false, false], '4837 K4');
    await kaydir('-');

    // 7. Atölye: ilk iş aynı tezgâhta bir saat ileri kaydırılır; kilit çalışmaya yazılır, sürüm artar.
    const { calisma: c2, surum: s2 } = await calismaOku();
    assert.ok(s2 !== null);
    const ilkIs = Object.entries(c2.plan!.ops).filter(([, r]) => r.m === String(makineA)).sort((a, b) => a[1].S - b[1].S)[0]!;
    // 2506 a: atölye komutunun şimdisi gerçek saattir (planın ekseninde); hedef saat işin bir saat ilerisi ve şimdiden sonra.
    const simdi = planSaati((c2 as unknown as { D: { meta: { baslangic: string } } }).D.meta.baslangic, Date.now());
    const baslangic = Math.max(Math.round((ilkIs[1].S + 1) * 4) / 4, Math.ceil(simdi * 4) / 4 + 0.25);
    // 2790: önizleme bırakılınca yazılacak yeri gösterir ve yazmaz.
    const on = await tamam<IsTasiOnizlemesiCevabi>(c.planlama, 'GET', `/plan/planlama-calismasi/is-tasi-onizlemesi?isId=${encodeURIComponent(ilkIs[0])}&tezgah=${String(makineA)}&baslangic=${String(baslangic)}`);
    assert.equal(on.gecerli, true, on.ileti ?? '');
    assert.equal(on.calismaSurumu, s2);
    assert.deepEqual(on.isler.filter((x) => x.tur === 'tasinan').map((x) => [x.isId, x.tezgah, x.S]), [[ilkIs[0], String(makineA), baslangic]]);
    assert.equal((await calismaOku()).surum, s2);
    const t = await tamam<AtolyeKomutuCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/is-tasi', { isId: ilkIs[0], tezgah: String(makineA), baslangic, calismaSurumu: s2 });
    assert.equal((await tamam<CanliFarkiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi/canli-farki'))!.yayinda, false, '4837: kilitle taşınan iş yeniden gönderilebilir');
    assert.equal(t.oncekiSurum, s2);
    assert.equal(t.ileti, on.ileti);
    assert.ok(t.calismaSurumu > s2);
    const { calisma: c3 } = await calismaOku();
    assert.deepEqual(c3.locks[ilkIs[0]], { m: String(makineA), S: baslangic });

    // Kaydırma canlıyı değiştirmez: çalışma taslak değil, canlıya alınana kadar canlı aynı kalır.
    const sonra = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
    assert.deepEqual(sonra.yerlesimler.find((x) => x.isEmriId === i1)?.baslangic, y1.baslangic);
    const tekrar = await istek(c.planlama, 'POST', '/plan/planlama-calismasi/is-tasi', { isId: ilkIs[0], tezgah: String(makineA), baslangic, calismaSurumu: s2 });
    assert.equal(tekrar.statusCode, 409, 'eski sürümle ikinci yazma reddedilir');

    // 8. 4836: iki iş tek komutla kayar (sürüm bir kez artar), tek geri alma ikisini de döndürür; biri reddedilirse ikisi de yazılmaz ve ret
    // adımı adıyla söyler. İlk iş kilitlidir, ikincisinin kilidi kaldırılır: geri alma kilitsiz adımı kilitsiz bırakmalıdır.
    const ikisi = Object.entries(c3.plan!.ops).filter(([, r]) => r.m === String(makineA)).sort((a, b) => a[1].S - b[1].S).slice(0, 2);
    assert.equal(ikisi.length, 2);
    const ikinci = ikisi.find(([id]) => id !== ilkIs[0])![0];
    const s0 = await calismaKaydet({ ...c3, locks: { [ilkIs[0]]: c3.locks[ilkIs[0]] } }, t.calismaSurumu);
    const { calisma: once } = await calismaOku();
    assert.deepEqual(Object.keys(once.locks), [ilkIs[0]]);
    const ileri = ikisi.map(([isId, r]) => ({ isId, tezgah: String(makineA), baslangic: Math.ceil(Math.max(r.S, baslangic) * 4) / 4 + 24 }));
    const kay = (adimlar: unknown[], calismaSurumu: number, kimlik?: string) => istek(c.planlama, 'POST', '/plan/planlama-calismasi/isleri-kaydir', { adimlar, calismaSurumu }, kimlik);
    const yazilmadi = async (surumu: number) => { const x = await calismaOku(); assert.deepEqual([x.surum, x.calisma.locks], [surumu, once.locks]); };
    const planda = await kay([...ileri, { isId: `${ikinci}x`, tezgah: String(makineA), baslangic: baslangic + 1 }], s0);
    assert.equal(planda.statusCode, 409, planda.body);
    assert.match(planda.body, /İş planda bulunamadı/);
    await yazilmadi(s0);
    // Plan ekseni bugünün başından sayılır: geçmiş saat gece yarısından sonraki ilk saatte de eksenin içinde kalmalıdır.
    const gecmis = await kay(ileri.map((a) => (a.isId === ilkIs[0] ? { ...a, baslangic: simdi / 2 } : a)), s0);
    assert.equal(gecmis.statusCode, 400, gecmis.body);
    assert.ok(gecmis.json<{ mesaj: string }>().mesaj.includes(`${y1.emirNo} OP ${String(y1.opNo)}: İş geçmiş bir saate taşınamaz.`), gecmis.body);
    await yazilmadi(s0);
    const kimlik = randomUUID();
    const k = await kay(ileri, s0, kimlik);
    assert.equal(k.statusCode, 200, k.body);
    const kc = k.json() as AtolyeKomutuCevabi;
    const { calisma: c4, surum: s4 } = await calismaOku();
    assert.deepEqual([kc.oncekiSurum, kc.calismaSurumu], [s0, s4]);
    for (const a of ileri) assert.ok((c4.locks[a.isId] as { S: number }).S >= a.baslangic, a.isId);
    const uzunluk = (x: Calisma, alan: string) => (x[alan] as unknown[]).length;
    assert.deepEqual([uzunluk(c4, 'iz'), uzunluk(c4, 'bekleyen')], [uzunluk(once, 'iz') + 1, uzunluk(once, 'bekleyen') + 1]);
    // Aynı istek kimliği ikinci kez yazmaz, ilk cevabı döner.
    const yine = await kay(ileri, s0, kimlik);
    assert.deepEqual([yine.statusCode, yine.json()], [200, kc]);
    assert.equal((await calismaOku()).surum, s4);
    const g = await tamam<{ calismaSurumu: number }>(c.yonetici, 'POST', '/plan/planlama-calismasi/geri-al', { calismaSurumu: kc.calismaSurumu });
    const { calisma: c5 } = await calismaOku();
    assert.deepEqual([c5.locks, c5['elleBol'], c5['w']], [once.locks, once['elleBol'], once['w']]);

    // Biten adım da adıyla reddedilir.
    const s6 = await calismaKaydet({ ...c5, plan: { ...c5.plan!, ops: { ...c5.plan!.ops, [ilkIs[0]]: { ...c5.plan!.ops[ilkIs[0]]!, act: 1, done: 1 } as unknown as { m: string; S: number; C: number } } } }, g.calismaSurumu);
    const biten = await kay(ileri, s6);
    assert.equal(biten.statusCode, 409, biten.body);
    assert.ok(biten.json<{ mesaj: string }>().mesaj.includes(`${y1.emirNo} OP ${String(y1.opNo)}: Biten iş taşınamaz.`), biten.body);
    await yazilmadi(s6);
  });
});
