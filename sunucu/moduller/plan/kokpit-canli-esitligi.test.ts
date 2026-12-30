import assert from 'node:assert/strict';
import { beforeEach, describe, mock, test } from 'node:test';
import type { PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { GondermeOnizlemesiSonucu } from '#paylasilan/sozlesme/planlama.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { type Adim, DONUS_FARK_DK, DONUS_GEC, GUN_MS, kokpitCanliOrtami, type Satir } from './kokpit-canli-ortak.test.ts';
import { canliGecikenSayisi } from './servis.ts';

// 5190: Kokpit'in gösterdiği plan canlıya alınınca aynı tezgâhta, aynı saatte durur. Canlıya alma planı sunucu motoruyla yeniden dizer; iki
// hesap ayrı kural kullanırsa fark burada görünür. Rastgele planların sayısı TMIV2_PLAN_ESITLIK_TOHUM ile artar (gece koşusu). Veriler uydurmadır.
const TOHUM_SAYISI = Number(process.env['TMIV2_PLAN_ESITLIK_TOHUM'] ?? 2);

describe('plan (gerçek PostgreSQL): Kokpit ile canlı aynı planı gösterir', () => {
  const {
    c, tamam, istek, yeniAdim, isEmirleriAc, temizle, planla, calismaOku, calismaKaydet, CANLIYA, govde, ortamAl, tip,
    makineler, makine, fasoncu, vardiyaNo, gun, ist, operatorler, kisitlariAc, kokpit, menuGeciken, emirBitisleri, canliAyni, firmaAyari, VARSAYILAN, VARDIYA_ARASI,
  } = kokpitCanliOrtami();
  // Koşu saati planı değiştirmesin: gündüz vardiyası 18.00'de biter, sonrasında ilk iş ertesi güne düşer.
  // saat-serbest: saat 10.00'a sabittir, yalnız gün gerçektir; motor planın ilk gününü kendi gerçek saatinden alır
  beforeEach(() => { mock.timers.setTime(Date.parse(`${tesisGunu(Date.now())}T10:00:00+03:00`)); });

  for (const [ad, uzak, yakin] of [['yakın terminli iş arkadaki tezgâhta', 'D', 'E'], ['yakın terminli iş öndeki tezgâhta', 'E', 'D']] as const) {
    test(`5183: tek operatör iki tezgâhta; ${ad}, canlı da Kokpit'in sırasını verir ve iş gecikmez`, async () => {
      await temizle();
      await operatorler([{ vardiya: vardiyaNo.gunduz, istasyonlar: ['D', 'E'] }]);
      await kisitlariAc();
      await isEmirleriAc([yeniAdim({ kaynak: ist(uzak), ayarSuresiDk: 0, birimSureDk: 9 })], 60, gun(20), { oncelik: 3 });
      const [acil] = await isEmirleriAc([yeniAdim({ kaynak: ist(yakin), ayarSuresiDk: 0, birimSureDk: 9 })], 60, gun(9), { oncelik: 1 }) as [number];
      const surum = await planla();
      const sira = (await kokpit()).sort((a, b) => a.baslangic - b.baslangic);
      assert.ok(sira.length === 2 && sira[0]!.bitis <= sira[1]!.baslangic, 'iki iş aynı operatörü bekler');
      const canli = [...(await canliAyni(surum, ad)).values()].sort((a, b) => Date.parse(a.baslangic) - Date.parse(b.baslangic));
      assert.equal(canli[0]!.isEmriId, acil);
      // Değişmeden yeniden canlıya alınan plan yerinden oynamaz.
      for (let n = 0; n < 4; n += 1) {
        const yeniden = await canliAyni(surum, `${ad}, yeniden`);
        for (const y of canli) assert.deepEqual([yeniden.get(`${y.emirNo}|${String(y.opNo)}`)!.baslangic, yeniden.get(`${y.emirNo}|${String(y.opNo)}`)!.bitis], [y.baslangic, y.bitis]);
      }
    });
  }

  test('5184: önizleme canlıda ayrı saatte olacak işi ve termini aşacak emri söyler; saatler canlıya yazılanla aynıdır, ayrılan yoksa susar', async () => {
    await temizle();
    const s = ortamAl().sahip;
    const gecesi = await s.sorgu<{ is_merkezi_id: number; gun: number }>('DELETE FROM vardiya_matrisi WHERE vardiya_id = $1 RETURNING is_merkezi_id, gun', [vardiyaNo.gece]);
    try {
      // İş Kokpit'te en geç sonraki iş günü biter, günde üç saatlik vardiyayla üçüncü iş gününden önce bitmez.
      const isGunu = [1, 2, 3].map((n) => new Date(Date.now() + 3 * 3_600_000 + n * 86_400_000)).find((x) => x.getUTCDay() % 6 !== 0)!.toISOString().slice(0, 10);
      const [emir] = await isEmirleriAc([yeniAdim({ kaynak: ist('D'), ayarSuresiDk: 0, birimSureDk: 9 })], 60, isGunu) as [number];
      const surum = await planla();
      const onizle = async () => {
        const r = await tamam<GondermeOnizlemesiSonucu>(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', govde({ calismaSurumu: surum }));
        assert.ok('ihlaller' in r, 'çatışma yok');
        return r.saatFarki;
      };
      assert.equal(await onizle(), undefined);
      const [once] = await kokpit() as [Satir];
      // Kokpit planı kurulduktan sonra vardiya günde üç saate iner: canlıya alma planı yeni takvimle dizer.
      await s.sorgu('DELETE FROM vardiya_molasi WHERE vardiya_id = $1', [vardiyaNo.gunduz]);
      await s.sorgu("UPDATE vardiya SET bitis = '11:00' WHERE id = $1", [vardiyaNo.gunduz]);
      const fark = await onizle();
      assert.ok(fark);
      assert.equal(fark.isler.length, 1);
      assert.equal(Date.parse(fark.isler[0]!.kokpit.bitis), Math.round(once.bitis / 60_000) * 60_000);
      const { planSurumu } = await tamam<{ planSurumu: number }>(c.planlama, 'GET', '/plan/surum');
      await tamam(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: surum }));
      assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: surum, planSurumu }))).statusCode, 409, 'canlı değiştikten sonra eski listeyle alınmaz');
      const y = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.find((x) => x.isEmriId === emir)!;
      assert.deepEqual(fark.isler[0]!.canli, { baslangic: y.baslangic, bitis: y.bitis });
      assert.deepEqual(fark.emirler.map((x) => [x.emirNo, x.gecikir, x.termin, x.canli]), [[y.emirNo, true, isGunu, y.bitis]]);
    } finally {
      await s.sorgu("UPDATE vardiya SET bitis = '18:00' WHERE id = $1", [vardiyaNo.gunduz]);
      await s.sorgu("INSERT INTO vardiya_molasi (vardiya_id, baslangic, bitis) VALUES ($1, '12:00', '13:00') ON CONFLICT DO NOTHING", [vardiyaNo.gunduz]);
      for (const x of gecesi) await s.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) VALUES ($1, $2, $3)', [x.is_merkezi_id, x.gun, vardiyaNo.gece]);
    }
  });

  test('5183: kişi kuyruğu olan planda da makine işleri Kokpit sırasıyla dağıtılır', async () => {
    await temizle();
    await operatorler([{ vardiya: vardiyaNo.gunduz, istasyonlar: ['D', 'E'] }, { vardiya: vardiyaNo.gunduz, istasyonlar: ['EL'] }]);
    await kisitlariAc();
    await isEmirleriAc([yeniAdim({ kaynak: ist('D'), ayarSuresiDk: 0, birimSureDk: 9 })], 60, gun(20), { oncelik: 3 });
    const [acil] = await isEmirleriAc([yeniAdim({ kaynak: ist('E'), ayarSuresiDk: 0, birimSureDk: 9 })], 60, gun(9), { oncelik: 1 }) as [number];
    // El işi de makine işleri gibi tam gün sürer: kısa olsaydı hafta içi vardiya saatinde onlardan önceki güne yerleşir, kişi kuyruğu makine işleriyle
    // aynı güne denk gelmezdi.
    await isEmirleriAc([yeniAdim({ kaynak: ist('EL'), ayarSuresiDk: 0, birimSureDk: 9 })], 60, gun(9));
    const canli = [...(await canliAyni(await planla(), 'kişi kuyruklu')).values()];
    assert.ok(canli.some((y) => y.kaynak.tur === 'kisi'));
    const makineli = canli.filter((y) => y.kaynak.tur === 'makine').sort((a, b) => Date.parse(a.baslangic) - Date.parse(b.baslangic));
    assert.equal(makineli[0]!.isEmriId, acil);
  });

  test('5185: rotada makinesi seçili işler Kokpit\'te de o makinede art arda durur; aday makine kendi süresiyle kullanılır', async () => {
    await temizle();
    await kisitlariAc(['personel']);
    const e1 = makine('ES-E1'), e2 = makine('ES-E2'), c2 = makine('ES-C2');
    const bagli = () => yeniAdim({ kaynak: e1, ayarSuresiDk: 0, birimSureDk: 6 });
    for (let n = 0; n < 2; n += 1) await isEmirleriAc([bagli()], 30, gun(9));
    const canli = [...(await canliAyni(await planla(), 'tek makine')).values()].sort((a, b) => Date.parse(a.baslangic) - Date.parse(b.baslangic));
    assert.deepEqual(canli.map((y) => y.kaynak), [e1, e1].map((k) => ({ tur: 'makine', id: k.id })));
    assert.ok(Date.parse(canli[0]!.bitis) <= Date.parse(canli[1]!.baslangic));

    await temizle();
    const [bir, iki] = [await isEmirleriAc([bagli()], 200, gun(9)), await isEmirleriAc([yeniAdim({ kaynak: e1, ayarSuresiDk: 0, birimSureDk: 6, adaylar: [{ kaynak: c2, ayarSuresiDk: 0, birimSureDk: 3 }] })], 200, gun(1))];
    const adayli = [...(await canliAyni(await planla(), 'aday makine')).values()];
    assert.deepEqual(adayli.find((y) => y.isEmriId === bir[0])!.kaynak.id, e1.id);
    assert.deepEqual(adayli.find((y) => y.isEmriId === iki[0])!.kaynak.id, c2.id, 'hızlı aday makineye kendi süresiyle gider');
    assert.ok(!adayli.some((y) => y.kaynak.id === e2.id));
  });

  test('5185: elle bölünen işin payı, rotada seçili olmayan makinede de planlamacının verdiği yerde kalır', async () => {
    await temizle();
    await kisitlariAc(['personel']);
    const e1 = makine('ES-E1'), e2 = makine('ES-E2');
    await isEmirleriAc([yeniAdim({ kaynak: e1, ayarSuresiDk: 0, birimSureDk: 6 })], 30, gun(9));
    await planla();
    const { calisma, surum } = await calismaOku();
    const id = Object.keys(calisma.plan!.ops)[0]!;
    await calismaKaydet({ ...calisma, elleBol: { [id]: [{ adet: 12, m: String(e1.id) }, { adet: 18, m: String(e2.id) }] } }, surum);
    const r = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: await planla() }));
    assert.equal(r.statusCode, 200, r.body.slice(0, 400));
    const son = await calismaOku();
    assert.deepEqual(Object.values(son.calisma.plan!.ops).map((y) => String(y.m)).sort(), [String(e1.id), String(e2.id)].sort());
    const y = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler[0]!;
    assert.deepEqual(y.parcalar!.map((p) => [p.kaynak.id, p.adet]).sort(), [[e1.id, 12], [e2.id, 18]].sort());
    await calismaKaydet({ ...son.calisma, elleBol: {} }, son.surum);
  });

  test('5185: planlamacının istasyonun başka makinesine elle koyduğu iş orada kalır, canlı da orada gösterir', async () => {
    const e1 = makine('ES-E1'), e2 = makine('ES-E2');
    for (const elle of ['kilit', 'sıra'] as const) {
      await temizle();
      await isEmirleriAc([yeniAdim({ kaynak: e1, ayarSuresiDk: 0, birimSureDk: 6 })], 30, gun(9));
      await planla();
      const { calisma, surum } = await calismaOku();
      const [id, r] = Object.entries(calisma.plan!.ops)[0]!;
      assert.equal(String(r.m), String(e1.id));
      await calismaKaydet(elle === 'kilit' ? { ...calisma, locks: { [id]: { m: String(e2.id), S: r.S } } } : { ...calisma, w: { ...(calisma['w'] as object), istSira: { [String(e2.id)]: [id] } } }, surum);
      const yeri = async (durum: string) => [...(await canliAyni(await planla(), `${elle}, ${durum}`)).values()].map((y) => y.kaynak.id);
      assert.deepEqual(await yeri('elle taşındı'), [e2.id]);
      assert.deepEqual(await yeri('canlıya alındıktan sonra yeniden'), [e2.id]);
      // Elle iz kalkınca iş, canlıda öteki makinede dursa da rotada seçili makineye döner; iki ekran birlikte döner.
      const son = await calismaOku(), { istSira: _, ...w } = son.calisma['w'] as Record<string, unknown>;
      await calismaKaydet({ ...son.calisma, locks: {}, w }, son.surum);
      assert.deepEqual(await yeri('iz kalktı'), [e1.id]);
    }
  });

  test('5182: yarım dakikalı sürede canlıya alma, basılan saniyeye bakmaz', async () => {
    await temizle();
    // Önceki testlerin açtığı kısıtlar iki işin arasına boşluk koyar; o zaman yarım dakikalar üst üste gelmez ve test bir şey ölçmez.
    await kisitlariAc(['personel']);
    await operatorler([{ vardiya: vardiyaNo.gunduz, istasyonlar: ['D'] }, { vardiya: vardiyaNo.gunduz, istasyonlar: ['E'] }]);
    await isEmirleriAc([yeniAdim({ kaynak: ist('D'), ayarSuresiDk: 0, birimSureDk: 3.5 })], 1, gun(9), { oncelik: 1 });
    await isEmirleriAc([
      yeniAdim({ kaynak: ist('D'), ayarSuresiDk: 0, birimSureDk: 3.5 }),
      yeniAdim({ ad: 'ORN işlem 2', kaynak: ist('E'), ayarSuresiDk: 0, birimSureDk: 3.5, bagimlilik: 'akisli', devirAdedi: 1, bilesenler: [] }),
    ], 10, gun(15), { oncelik: 3 });
    const surum = await planla();
    const bas = (await kokpit()).map((x) => x.baslangic).sort((a, b) => a - b);
    assert.deepEqual([bas[1]! - bas[0]!, bas[2]! - bas[1]!].map((x) => Math.round(x / 1000)), [210, 210], 'işler arasında boşluk yok');
    const dakika = Math.floor(Date.now() / 60_000) * 60_000 + 60_000;
    for (const saniye of [2, 12, 22, 32, 42, 52]) {
      mock.timers.setTime(dakika + saniye * 1000);
      const r = await tamam<GondermeOnizlemesiSonucu>(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Önizleme', calismaSurumu: surum });
      assert.ok('ihlaller' in r, 'çatışma yok');
      assert.deepEqual(r.ihlaller, [], `${String(saniye)}. saniye`);
    }
    await canliAyni(surum, '52. saniye');
  });

  // Fason adımın canlıda yeri yoktur; emrin bitişi dönüşüdür (5217).
  describe('5217: son adımı fason olan emir', () => {
    const fason = (terminGun: number, firma = 'Kaplama') => yeniAdim({ ad: `ORN ${firma}`, kaynak: { tur: 'fason', id: fasoncu[firma]! }, ayarSuresiDk: null, birimSureDk: null, terminGun, bilesenler: [] });
    const ic = (birim = 6, k: Adim['kaynak'] = ist('D')) => yeniAdim({ kaynak: k, ayarSuresiDk: 0, birimSureDk: birim });
    const kur = async () => { await temizle(); await kisitlariAc(['personel']); };
    const s = () => ortamAl().sahip;
    const an = (g: number) => new Date(Date.now() - g * GUN_MS);
    const bitir = (id: number) => s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = $2, bitis = $3, saglam_adet = 10 WHERE id = $1", [id, an(9), an(8)]);
    const gonder = (id: number, g: number) => s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2 WHERE id = $1", [id, an(g)]);
    const kayitlar = () => s().sorgu<{ is_emri_id: number }>('SELECT is_emri_id FROM plan_fason_donusu ORDER BY is_emri_id');
    const donusUyarilari = (canli: ReadonlyMap<string, PlanCevabi['yerlesimler'][number]>) => [...canli.values()].flatMap((y) => (y.uyarilar.includes(DONUS_GEC) ? [y.isEmriId] : [])).sort((a, b) => a - b);

    test('dönüşü terminden sonra olan emir her yerde gecikir, uyarı son iç işindedir; dönüşü yetişen, art arda iki fason ve ortadaki fason doğru sayılır', async (t) => {
      await kur();
      const [gec] = await isEmirleriAc([ic(), fason(6)], 10, gun(5)) as [number];
      await isEmirleriAc([ic(), fason(2)], 10, gun(20));
      // İki fasonun toplamı 5 gündür: 4 günlük termin haftanın her günü kaçar, yalnız biri sayılsa tutar.
      const [ikili] = await isEmirleriAc([ic(), fason(2), fason(3, 'Isıl işlem')], 10, gun(4)) as [number];
      await isEmirleriAc([ic(), fason(2), ic(6, ist('E'))], 10, gun(20));
      t.after(() => firmaAyari('Kaplama', VARSAYILAN));
      await firmaAyari('Kaplama', VARDIYA_ARASI);
      const canli = await canliAyni(await planla(), 'sonu fason');
      assert.deepEqual(donusUyarilari(canli), [gec, ikili].sort((a, b) => a - b));
      const plan = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
      assert.deepEqual([plan.gostergeler.geciken, plan.gostergeler.emirSayisi], [2, 4]);
      assert.equal((await kayitlar()).length, 3, 'firmanın çıkış saati gün sayısından bilinmez, dönüş plandan yazılır');
    });

    test('firmanın çıkış günü ve saati dönüşe girer: gün sayısıyla yetişen emir plan kaydıyla gecikir', async () => {
      await kur();
      const [isi] = await isEmirleriAc([ic(), fason(1)], 10, gun(20)) as [number];
      await isEmirleriAc([ic(6, ist('E'))], 10, gun(20));
      await planla();
      const { calisma, surum } = await calismaOku();
      const D = calisma['D'] as { fasoncular: { id: string; cikisGunleri: string[] }[] };
      const onceki = D.fasoncular.find((f) => f.id === String(fasoncu['Kaplama']))!;
      const ayarla = (x: object, k: typeof calisma, sr: number) => calismaKaydet({ ...k, D: { ...(k['D'] as object), fasoncular: (k['D'] as typeof D).fasoncular.map((f) => (f.id === onceki.id ? { ...f, ...x } : f)) } } as typeof calisma, sr);
      // Yalnız dünün gününde çıkan firma: parça altı gün sonra gider.
      const dun = ['paz', 'pzt', 'sal', 'car', 'per', 'cum', 'cmt'][new Date(Date.now() + 3 * 3_600_000 - GUN_MS).getUTCDay()]!;
      await ayarla({ cikisGunleri: [dun] }, calisma, surum);
      try {
        await s().sorgu("UPDATE uretim_emri SET teslim = $1 WHERE durum IN ('planli', 'basladi') AND teslim = $2", [gun(5), gun(20)]);
        const canli = await canliAyni(await planla(), 'haftada bir çıkış');
        assert.equal(donusUyarilari(canli).length, 1);
        // Son iç iş bitince parça rafta firmanın çıkışını bekler; gecikme görünür kalır, yeniden canlıya almak sonucu değiştirmez.
        assert.equal(await menuGeciken(), 1);
        await s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = $2, bitis = $3, saglam_adet = 10 WHERE id = $1", [isi, an(1), new Date()]);
        assert.equal(await menuGeciken(), 1, 'son iç iş bitti');
        await canliAyni(await planla(), 'rafta bekleyen');
        assert.equal(await menuGeciken(), 1);
        await s().sorgu('DELETE FROM plan_fason_donusu');
        assert.equal(await menuGeciken(), 0, 'kayıt yokken gün sayısı kullanılır');
      } finally { const k = await calismaOku(); await ayarla({ cikisGunleri: onceki.cikisGunleri }, k.calisma, k.surum); }
    });

    // Geçmiş termin iki gün öncedir: dünün termini gece yarısı dolar ve Kokpit'in dönüşü çeyrek saate yuvarlandığından ilk dakikalarda iki yer ayrı söyler.
    for (const [ad, gidis, termin, geciken] of [
      ['firmada, dönüşü terminden sonra', 1, 2, 1], ['firmada, dönüşü terminden önce', 1, 5, 0], ['firmada, süresi geçmiş, termini geçmiş', 9, -2, 1], ['firmada, süresi geçmiş, termini yarın', 9, 1, 0],
      ['rafta, dönüşü terminden sonra', null, 3, 1], ['rafta, dönüşü terminden önce', null, 15, 0],
    ] as [string, number | null, number, number][]) {
      test(`iç işleri bitmiş emir (${ad}) da sayılır`, async () => {
        await kur();
        const [a, b] = await isEmirleriAc([ic(), fason(4)], 10, gun(termin)) as [number, number];
        // Kokpit'in planı en az bir iç işle canlıya alınır.
        await isEmirleriAc([ic(6, ist('E'))], 10, gun(20));
        await bitir(a);
        if (gidis !== null) await gonder(b, gidis);
        await canliAyni(await planla(), ad);
        const { gostergeler } = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
        assert.deepEqual([gostergeler.geciken, gostergeler.emirSayisi, gostergeler.isEmriSayisi], [geciken, 2, 1]);
      });
    }

    test('süren öncülün eski plandaki bitişi dönüş kaydını yazdırmaktan alıkoymaz', async () => {
      await kur();
      const [a, b] = await isEmirleriAc([ic(60), fason(4)], 20, gun(20)) as [number, number];
      await canliAyni(await planla(), 'başlamadan');
      await s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2, makine_id = $3 WHERE id = $1", [a, an(8), makineler['ES-D1']]);
      await gonder(b, 1);
      const surum = await planla(), { calisma } = await calismaOku(), D = calisma['D'] as { meta: { baslangic: string } };
      const [j] = Object.values(calisma.plan!['J'] as Record<string, { C: number }>) as [{ C: number }], kokpitte = Date.parse(`${D.meta.baslangic}T00:00:00+03:00`) + j.C * 3_600_000;
      // Eski bitişten sayılan dönüş Kokpit'inkiyle aynı saate düşer; canlıya alınca işin bitişi, onunla da hesap değişir.
      const eski = kokpitte - 4 * GUN_MS;
      await s().sorgu('UPDATE plan_yerlesimi SET baslangic = $2, bitis = $3 WHERE is_emri_id = $1', [a, new Date(eski - 60_000), new Date(eski)]);
      await tamam(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: surum }));
      assert.deepEqual((await kayitlar()).map((x) => x.is_emri_id), [b]);
      const { bitis } = [...(await emirBitisleri()).values()][0]!;
      assert.ok(bitis !== null && Math.abs(bitis - kokpitte) <= DONUS_FARK_DK * 60_000, `Kokpit ${new Date(kokpitte).toISOString()}, canlı ${bitis === null ? 'yok' : new Date(bitis).toISOString()}`);
    });

    test('sonda fason ardında dış kontrol ve muayene beklemesi olan emir Kokpit ile aynı bitişi verir', async () => {
      await kur();
      const dis = (terminGun: number) => yeniAdim({ ad: 'ORN dış kontrol', operasyonTipiId: tip('KYM'), kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun, kontrolDisi: true, muayene: { yer: 'firmada', yapan: 'musteri', haberGun: null, belgeler: [] }, bilesenler: [] });
      await isEmirleriAc([ic(), fason(2), dis(3)], 10, gun(6));
      const [, muayeneli] = await isEmirleriAc([ic(), fason(2)], 10, gun(20)) as [number, number];
      await s().sorgu('UPDATE uretim_emirleri_is_emri SET kontrol_bekleme_gun = 4 WHERE id = $1', [muayeneli]);
      await canliAyni(await planla(), 'dış kontrol');
      assert.equal((await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).gostergeler.emirSayisi, 2);
    });

    for (const gunOnce of [1, 6]) {
      test(`öncülü sürerken ${String(gunOnce)} gün önce kısmi giden son fason: kalan parça sonraki çıkışta gider`, async () => {
        await kur();
        const [a, b] = await isEmirleriAc([ic(60), fason(4)], 20, gun(20)) as [number, number];
        await canliAyni(await planla(), 'başlamadan');
        await s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2, makine_id = $3 WHERE id = $1", [a, an(8), makineler['ES-D1']]);
        await gonder(b, gunOnce);
        const cevap = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: await planla() }));
        assert.equal(cevap.statusCode, 200, cevap.body.slice(0, 400));
        const { calisma } = await calismaOku(), D = calisma['D'] as { meta: { baslangic: string } }, [j] = Object.values(calisma.plan!['J'] as Record<string, { C: number }>) as [{ C: number }];
        const kokpitte = Date.parse(`${D.meta.baslangic}T00:00:00+03:00`) + j.C * 3_600_000, x = [...(await emirBitisleri()).values()][0]!;
        assert.ok(x.bitis !== null);
        assert.ok(Math.abs(x.bitis - kokpitte) <= DONUS_FARK_DK * 60_000, `Kokpit ${new Date(kokpitte).toISOString()}, canlı ${new Date(x.bitis).toISOString()}`);
        assert.ok(x.bitis > Date.now() + 4 * GUN_MS, 'dönüş gidişten değil sonraki çıkıştan sayılır');
      });
    }

    test('dönüş terminin son dakikasındaysa zamanında, ertesi gün başlayınca geciken (Türkiye saati); terminsiz ve iptal emir sayılmaz', async (t) => {
      await kur();
      const [, b] = await isEmirleriAc([ic(), fason(4)], 10, gun(9)) as [number, number];
      t.after(() => firmaAyari('Kaplama', VARSAYILAN));
      await firmaAyari('Kaplama', VARDIYA_ARASI);
      await canliAyni(await planla(), 'gün sınırı');
      const { emir } = (await s().tek<{ emir: number }>('SELECT uretim_emri_id AS emir FROM uretim_emirleri_is_emri WHERE id = $1', [b]))!;
      const donus = (an: string) => s().sorgu('UPDATE plan_fason_donusu SET donus = $1', [an]);
      assert.equal((await kayitlar()).length, 1);
      await donus(`${gun(9)}T23:59:00+03:00`);
      assert.equal(await menuGeciken(), 0);
      await donus(`${gun(10)}T00:01:00+03:00`);
      assert.equal(await menuGeciken(), 1);
      const { durum } = (await s().tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [emir]))!;
      for (const [degisik, geri] of [['teslim = NULL', `teslim = '${gun(9)}'`], ["durum = 'iptal', iptal = now()", `durum = '${durum}', iptal = NULL`]] as const) {
        await s().sorgu(`UPDATE uretim_emri SET ${degisik} WHERE id = $1`, [emir]);
        assert.equal(await menuGeciken(), 0, degisik);
        await s().sorgu(`UPDATE uretim_emri SET ${geri} WHERE id = $1`, [emir]);
      }
      assert.equal(await menuGeciken(), 1);
    });

    test('partilere dağıtılmış emirde her partinin hükmü kendi yerindendir; üst kayıt sayılmaz', async () => {
      await kur();
      const [a] = await isEmirleriAc([ic(), fason(4)], 10, gun(7)) as [number, number];
      const { id, surum } = (await s().tek<{ id: number; surum: number }>('SELECT u.id, u.surum FROM uretim_emri u JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = u.id WHERE i.id = $1', [a]))!;
      await tamam(c.yonetici, 'POST', `/adimli-emirler/${String(id)}/partilere-dagit`, { surum, partiler: [{ adet: 6 }, { adet: 4 }] });
      const [ilk, son] = await s().sorgu<{ id: number }>("SELECT i.id FROM uretim_emri u JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = u.id WHERE u.ust_emir_id = $1 ORDER BY i.sira, i.id", [id]).then((l) => [l[0]!.id, l[2]!.id]) as [number, number];
      // İlk partinin parçası dün firmaya gitti, öteki atölyede: ilki üç gün sonra döner, ikincisinin dönüşü sonraki çıkıştan sayılır.
      await s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = $2, bitis = $3, saglam_adet = 6 WHERE id = $1", [ilk, an(9), an(8)]);
      await gonder(son, 1);
      await s().sorgu('UPDATE uretim_emri SET teslim = $2 WHERE ust_emir_id = $1', [id, gun(3)]);
      await canliAyni(await planla(), 'partiler');
      const { gostergeler } = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
      assert.deepEqual([gostergeler.emirSayisi, gostergeler.geciken], [2, 1]);
    });

    test('bütün parçası hurda olan emrin fasonu beklenmez, emir sayılmaz', async () => {
      await kur();
      const [a] = await isEmirleriAc([ic(), fason(4)], 10, gun(2)) as [number];
      await bitir(a);
      assert.equal(await menuGeciken(), 1);
      await s().sorgu('UPDATE uretim_emirleri_is_emri SET saglam_adet = 0 WHERE id = $1', [a]);
      assert.equal(await menuGeciken(), 0);
    });

    test('hiç iç işi olmayan emir: gönderilmemişken ve ilk fasondan dönmüşken Kokpit ile canlı aynı hükmü verir', async () => {
      await kur();
      await isEmirleriAc([yeniAdim({ ad: 'ORN Kaplama', kaynak: { tur: 'fason', id: fasoncu['Kaplama']! }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 })], 10, gun(3));
      const [ilk] = await isEmirleriAc([yeniAdim({ ad: 'ORN Kaplama', kaynak: { tur: 'fason', id: fasoncu['Kaplama']! }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 }), fason(1, 'Isıl işlem')], 10, gun(15)) as [number];
      await isEmirleriAc([ic(6, ist('E'))], 10, gun(20));
      await bitir(ilk);
      await canliAyni(await planla(), 'yalnız fason');
      assert.equal(await menuGeciken(), 1);
    });

    test('dönüş kaydı taslakla taşınır, işe bağlıdır: firması ya da günü değişince, fasonu bitince ve kuyruk elle yazılınca kullanılmaz', async (t) => {
      await kur();
      const [a, b] = await isEmirleriAc([ic(), fason(6)], 10, gun(20)) as [number, number];
      t.after(() => firmaAyari('Kaplama', VARSAYILAN));
      await firmaAyari('Kaplama', VARDIYA_ARASI);
      const surum = await planla();
      await canliAyni(surum, 'kayıtlı');
      assert.deepEqual((await kayitlar()).map((x) => x.is_emri_id), [b]);
      const bitis = async () => {
        const e = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).emirler.find((x) => x.isSayisi === 1)!;
        return Date.parse(e.bitis!);
      };
      const kayitli = await bitis(), is = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.find((y) => y.isEmriId === a)!;
      const { donus } = (await s().tek<{ donus: Date }>('SELECT donus FROM plan_fason_donusu'))!;
      assert.equal(kayitli, donus.getTime());
      // Açılan taslak canlının dönüşünü de taşır.
      const l = await tamam<SenaryolarCevabi>(c.planlama, 'POST', '/plan/senaryolar', { ad: 'ORN taslak' });
      const taslak = l.senaryolar.find((x) => x.ad === 'ORN taslak')!;
      assert.equal(Date.parse((await tamam<PlanCevabi>(c.planlama, 'GET', `/plan?taslak=${String(taslak.id)}`)).emirler.find((x) => x.isSayisi === 1)!.bitis!), kayitli);
      // Çoğaltılan taslak dönüşü taşır; değişiklikleri atılan taslak canlının dönüşüne iner.
      const donusu = async (id: number) => (await s().sorgu<{ donus: Date }>('SELECT donus FROM plan_senaryo_fason_donusu WHERE senaryo_id = $1', [id])).map((x) => x.donus.getTime());
      await s().sorgu("UPDATE plan_senaryo_fason_donusu SET donus = donus + interval '1 day' WHERE senaryo_id = $1", [taslak.id]);
      const kopya = (await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${String(taslak.id)}/cogalt`, {})).senaryolar.find((x) => x.ad.startsWith('ORN taslak (kopya)'))!;
      assert.deepEqual(await donusu(kopya.id), [kayitli + GUN_MS]);
      await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(taslak.id)}/degisiklikleri-at`, { surum: taslak.surum });
      assert.deepEqual(await donusu(taslak.id), [kayitli]);
      // İş, firmaya çıkışı kaçırmadan kayarsa dönüş değişmez; kaçırırsa kaçırdığı kadar kayar.
      const { cikis } = (await s().tek<{ cikis: Date }>('SELECT cikis FROM plan_fason_donusu'))!;
      const kaydir = (bit: number) => s().sorgu('UPDATE plan_yerlesimi SET baslangic = $2, bitis = $3 WHERE is_emri_id = $1', [a, new Date(bit - 60_000), new Date(bit)]);
      await kaydir(cikis.getTime() - 60_000);
      assert.equal(await bitis(), kayitli);
      await kaydir(cikis.getTime() + 2 * 3_600_000);
      assert.equal(await bitis(), kayitli + 2 * 3_600_000);
      await s().sorgu('UPDATE plan_yerlesimi SET baslangic = $2, bitis = $3 WHERE is_emri_id = $1', [a, is.baslangic, is.bitis]);
      // Gün sayısı değişti: öncülün bitişi ve yeni gün.
      await s().sorgu('UPDATE uretim_emirleri_is_emri SET termin_gun = 3 WHERE id = $1', [b]);
      assert.equal(await bitis(), Date.parse(is.bitis) + 3 * GUN_MS);
      await s().sorgu('UPDATE uretim_emirleri_is_emri SET termin_gun = 6, fason_firma_id = $2 WHERE id = $1', [b, fasoncu['Isıl işlem']]);
      assert.equal(await bitis(), Date.parse(is.bitis) + 6 * GUN_MS);
      await s().sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2 WHERE id = $1', [b, fasoncu['Kaplama']]);
      assert.equal(await bitis(), kayitli);
      // Kuyruğu elle yazılan işin dönüşü artık o planın değildir.
      const { planSurumu } = await tamam<{ planSurumu: number }>(c.planlama, 'GET', '/plan/surum');
      const yazilan = await tamam<{ taslak: number }>(c.planlama, 'POST', '/plan/kuyruklari-yaz', { planSurumu, kuyruklar: [{ kaynak: is.kaynak, baslangic: is.baslangic, isler: [{ emirNo: is.emirNo, opNo: is.opNo, dondurulmus: false }] }] });
      assert.equal((await s().tek<{ n: number }>('SELECT count(*)::int AS n FROM plan_senaryo_fason_donusu WHERE senaryo_id = $1', [yazilan.taslak]))!.n, 0);
      assert.equal((await kayitlar()).length, 1, 'canlının kaydı durur');
    });

    test('5184: önizleme, vardiya kısalınca dönüşü terminden sonraya kalan emri söyler; canlı da o saatte gösterir', async () => {
      await kur();
      const gecesi = await s().sorgu<{ is_merkezi_id: number; gun: number }>('DELETE FROM vardiya_matrisi WHERE vardiya_id = $1 RETURNING is_merkezi_id, gun', [vardiyaNo.gece]);
      try {
        await isEmirleriAc([ic(9), fason(1)], 60, gun(20));
        const surum = await planla();
        const { calisma } = await calismaOku();
        const D = calisma['D'] as { meta: { baslangic: string } }, [j] = Object.values(calisma.plan!['J'] as Record<string, { C: number }>) as [{ C: number }];
        const donus = Date.parse(`${D.meta.baslangic}T00:00:00+03:00`) + j.C * 3_600_000;
        // Termin Kokpit'in dönüş günüdür; Kokpit planı kurulduktan sonra vardiya günde üç saate iner, iş firmanın çıkışını kaçırır.
        const termin = new Date(donus + 3 * 3_600_000).toISOString().slice(0, 10);
        await s().sorgu('DELETE FROM vardiya_molasi WHERE vardiya_id = $1', [vardiyaNo.gunduz]);
        await s().sorgu("UPDATE vardiya SET bitis = '11:00' WHERE id = $1", [vardiyaNo.gunduz]);
        await s().sorgu("UPDATE uretim_emri SET teslim = $1 WHERE durum IN ('planli', 'basladi') AND teslim = $2", [termin, gun(20)]);
        const r = await tamam<GondermeOnizlemesiSonucu>(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', govde({ calismaSurumu: surum }));
        assert.ok('ihlaller' in r);
        assert.deepEqual(r.saatFarki?.emirler.map((x) => [x.gecikir, x.termin]), [[true, termin]]);
        assert.ok(Math.abs(Date.parse(r.saatFarki.emirler[0]!.kokpit) - donus) < 60_000);
        await tamam(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: surum }));
        const plan = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
        assert.equal(plan.emirler[0]!.bitis, r.saatFarki.emirler[0]!.canli);
        assert.equal(plan.gostergeler.geciken, 1);
      } finally {
        await s().sorgu("UPDATE vardiya SET bitis = '18:00' WHERE id = $1", [vardiyaNo.gunduz]);
        await s().sorgu("INSERT INTO vardiya_molasi (vardiya_id, baslangic, bitis) VALUES ($1, '12:00', '13:00')", [vardiyaNo.gunduz]);
        for (const x of gecesi) await s().sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) VALUES ($1, $2, $3)', [x.is_merkezi_id, x.gun, vardiyaNo.gece]);
      }
    });

    test('menü sayısının sorgu sayısı emir sayısıyla artmaz', async () => {
      await kur();
      const say = async () => ortamAl().vt.tx(async (db) => {
        let n = 0;
        const sayan = new Proxy(db, { get: (h, ad) => { const v = Reflect.get(h, ad) as unknown; return typeof v === 'function' ? (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (v as (...y: unknown[]) => unknown).apply(h, x); } : v; } });
        await canliGecikenSayisi(sayan);
        return n;
      });
      await isEmirleriAc([ic()], 10, gun(5));
      const fasonsuz = await say();
      await isEmirleriAc([ic(), fason(6)], 10, gun(5));
      const bir = await say();
      for (let n = 0; n < 12; n += 1) await isEmirleriAc([ic(), fason(6)], 10, gun(5));
      const cok = await say();
      assert.equal(cok, bir);
      // Fason yolunun kendi okumaları; karar bekleyen gizli adımlar emir sonunda bir kez daha okunur (5453).
      assert.ok(bir - fasonsuz <= 9, `fasonsuz ${String(fasonsuz)}, bir ${String(bir)}`);
    });
  });

  const rastgele = (tohum: number) => () => {
    tohum = (tohum + 0x6d2b79f5) | 0;
    let t = Math.imul(tohum ^ (tohum >>> 15), 1 | tohum);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  for (let tohum = 1; tohum <= TOHUM_SAYISI; tohum += 1) {
    test(`rastgele emirler, bütün kısıtlar açık (tohum ${String(tohum)})`, async () => {
      const r = rastgele(tohum);
      const sec = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
      await temizle();
      await operatorler([vardiyaNo.gunduz, vardiyaNo.gece].flatMap((vardiya) => [0, 1, 2].map((n) => ({ vardiya, istasyonlar: ['C', 'D', 'E'].filter((_, k) => k === n || r() < 0.5) }))));
      await kisitlariAc();
      for (let e = 0; e < 6; e += 1) {
        const adet = 2 + Math.floor(r() * 3), fasonYeri = r() < 0.7 ? 1 : -1;
        const adimlar = Array.from({ length: adet }, (_, k) => (k === fasonYeri ? yeniAdim({
          ad: 'ORN fason', kaynak: { tur: 'fason', id: fasoncu[sec(['Kaplama', 'Isıl işlem'])]! }, ayarSuresiDk: null, birimSureDk: null, terminGun: sec([1, 2, 4]), bilesenler: [],
        }) : yeniAdim({
          ad: `ORN işlem ${String(k + 1)}`, kaynak: r() < 0.3 ? makine(sec(['ES-C1', 'ES-C2', 'ES-E1', 'ES-E2'])) : ist(sec(['C', 'D', 'E'])), ayarSuresiDk: sec([0, 15, 30, 45]), birimSureDk: sec([2, 3.5, 7, 12]),
          ...(k > 0 && r() < 0.4 ? { bagimlilik: 'akisli' as const, devirAdedi: sec([3, 5]) } : {}), ...(k > 0 ? { bilesenler: [] } : {}),
        })));
        await isEmirleriAc(adimlar, sec([5, 12, 30, 47]), gun(sec([2, 5, 9, 15])), { oncelik: sec([1, 2, 3]) });
      }
      await canliAyni(await planla(), `tohum ${String(tohum)}`);
    });
  }
});
