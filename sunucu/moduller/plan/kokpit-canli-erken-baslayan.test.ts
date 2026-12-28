import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { makineninPlani } from './disari.ts';
import { GUN_MS, kokpitCanliOrtami } from './kokpit-canli-ortak.test.ts';

const DK = 60_000;

// Planlanan saatinden önce başlatılan iş Kokpit'te de canlıda da gerçekte olduğu yerdedir. Elle arkaya sıralanan süren iş yerinde kalır (A4).
// Saatler vardiyanın içi (10.00), vardiya arası (18.05, 07.00) ve gecedir. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): planlanandan önce başlayan iş', () => {
  const { c, tamam, istek, yeniAdim, isEmirleriAc, temizle, planla, calismaOku, calismaKaydet, CANLIYA, govde, ortamAl, makineler, fasoncu, gun, ist, kisitlariAc, canliAyni } = kokpitCanliOrtami();
  const s = () => ortamAl().sahip;
  let hafta = 0;
  // Defterin yazma anı veritabanının gerçek saatidir; denemenin saati ileride olduğu için yeni satırlar deneme saatiyle damgalanır.
  let sonDefter = 0;
  const damga = async (an = Date.now()) => {
    // Kapanmış taslağın defteri değişmez; damga boyunca korumanın tetikleyicisi durur.
    await s().sorgu('ALTER TABLE plan_senaryo_degisikligi DISABLE TRIGGER USER');
    await s().sorgu('UPDATE plan_senaryo_degisikligi SET yazma = $1 WHERE id > $2', [new Date(an), sonDefter]);
    await s().sorgu('ALTER TABLE plan_senaryo_degisikligi ENABLE TRIGGER USER');
    sonDefter = (await s().tek<{ id: number | null }>('SELECT max(id)::int AS id FROM plan_senaryo_degisikligi'))?.id ?? 0;
  };

  const saatiKur = async (saat: string, gunSonra = 0) => {
    let pazartesi = Date.parse(`${tesisGunu(Date.now())}T00:00:00+03:00`) + GUN_MS;
    while (new Date(pazartesi + 12 * 3_600_000).getUTCDay() !== 1) pazartesi += GUN_MS;
    pazartesi += 7 * GUN_MS * hafta++;
    mock.timers.setTime(Date.parse(`${tesisGunu(pazartesi + gunSonra * GUN_MS)}T${saat}:00+03:00`));
    await temizle();
    await kisitlariAc(['personel']);
  };
  const ic = () => yeniAdim({ kaynak: ist('D'), ayarSuresiDk: 0, birimSureDk: 60 });
  const baslat = (id: number, an: number) =>
    s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2, makine_id = $3 WHERE id = $1", [id, new Date(an), makineler['ES-D1']]);
  const canliYeri = async (id: number) => {
    const y = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.find((x) => x.isEmriId === id)!;
    return { baslangic: Date.parse(y.baslangic), bitis: Date.parse(y.bitis) };
  };
  // Aynı tezgâhta iki iş; ikincisi birincinin arkasında planlanmıştır.
  const kuyruk = async (): Promise<[number, number]> => {
    const [on] = await isEmirleriAc([ic()], 20, gun(10)) as [number], [arka] = await isEmirleriAc([ic()], 10, gun(20)) as [number];
    await canliAyni(await planla(), 'başlamadan');
    assert.ok((await canliYeri(arka)).baslangic >= (await canliYeri(on)).bitis - DK, 'ikinci iş arkada');
    return [on, arka];
  };

  for (const saat of ['10:00', '18:05', '21:00']) {
    test(`${saat}: kuyruğun arkasındaki iş önce başlatılınca canlıda da öndedir, öndeki onu bekler`, async () => {
      await saatiKur(saat);
      const [on, arka] = await kuyruk(), baslama = Date.now() - DK;
      await baslat(arka, baslama);
      assert.equal((await canliYeri(arka)).baslangic, baslama, 'canlıya yeniden almadan da başladığı saattedir');
      await canliAyni(await planla(), 'başladıktan sonra');
      assert.ok((await canliYeri(on)).baslangic >= (await canliYeri(arka)).bitis - DK, 'başlamamış iş süren işin arkasında');
    });
  }

  for (const saat of ['18:05', '07:00']) {
    test(`${saat}: vardiya arasında, planı ilk vardiyaya yazılmış iş sürüyorsa Kokpit ile canlı aynı bitişi verir (son adım fasonda)`, async () => {
      await saatiKur(saat);
      const fason = yeniAdim({ ad: 'ORN Kaplama', kaynak: { tur: 'fason', id: fasoncu['Kaplama']! }, ayarSuresiDk: null, birimSureDk: null, terminGun: 4, bilesenler: [] });
      const [a] = await isEmirleriAc([ic(), fason], 20, gun(20)) as [number];
      await canliAyni(await planla(), 'başlamadan');
      assert.ok((await canliYeri(a)).baslangic > Date.now() + 30 * DK, 'plan ilk vardiyada başlar');
      await baslat(a, Date.now() - DK);
      await canliAyni(await planla(), 'başladıktan sonra');
    });
  }

  // Kokpit'te elle sıralanmış iki iş canlıda; sıra kararı iş başlamadan on dakika önce verilmiştir.
  const elleKuyruk = async (): Promise<[number, number]> => {
    const [on] = await isEmirleriAc([ic()], 20, gun(10)) as [number], [arka] = await isEmirleriAc([ic()], 10, gun(20)) as [number];
    await planla();
    const { calisma, surum } = await calismaOku();
    await calismaKaydet({ ...calisma, w: { ...(calisma['w'] as object), sira: Object.keys(calisma.plan!['J'] as object) } }, surum);
    await canliAyni(await planla(), 'başlamadan');
    const elle = await s().sorgu<{ is_emri_id: number }>('SELECT is_emri_id FROM plan_yerlesimi WHERE elle_sira IS NOT NULL AND is_emri_id = ANY($1::int[]) ORDER BY is_emri_id', [[on, arka]]);
    assert.deepEqual(elle.map((x) => x.is_emri_id), [on, arka]);
    await damga(Date.now() - 10 * DK);
    return [on, arka];
  };
  const sirala = async (idler: number[]): Promise<PlanCevabi> => {
    const q = await tamam<PlanCevabi>(c.planlama, 'POST', '/plan/kuyruk/sirala', { taslak: null, kaynak: { tur: 'makine', id: makineler['ES-D1'] }, isEmriIdleri: idler });
    await damga();
    return tamam<PlanCevabi>(c.planlama, 'GET', `/plan?taslak=${String(q.taslak!.id)}`);
  };
  const siralananiCanliyaAl = async (q: PlanCevabi) => {
    const t = q.taslak!;
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(t.id)}/onaya-gonder`, { surum: t.surum });
    const { surum } = (await s().tek<{ surum: number }>('SELECT surum FROM plan_senaryosu WHERE id = $1', [t.id]))!;
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(t.id)}/canliya-al`, { surum, cakismalariKabul: true, dortSaatGerekcesi: 'ORN deneme gerekçesi' });
    await damga();
  };
  const olay = (id: number, tur: 'durdur' | 'devam', an: number) => s().sorgu(
    'INSERT INTO uretim_olayi (emir_id, is_emri_id, istasyon_id, olay, zaman, kisi_id, durus_nedeni_id) SELECT uretim_emri_id, id, istasyon_id, $2, $3, (SELECT min(id) FROM kisi), CASE WHEN $2 = \'durdur\' THEN (SELECT min(id) FROM durus_nedeni) END FROM uretim_emirleri_is_emri WHERE id = $1', [id, tur, new Date(an)]);

  for (const saat of ['10:00', '18:05']) {
    test(`${saat}: Kokpit'te elle sıralanmış kuyrukta da arkadaki iş önce başlatılınca canlıda öndedir`, async () => {
      await saatiKur(saat);
      const [on, arka] = await elleKuyruk();
      await baslat(arka, Date.now() - DK);
      for (const ad of ['başladıktan sonra', 'yeniden canlıya alınca']) {
        await canliAyni(await planla(), ad);
        await damga();
        assert.ok((await canliYeri(on)).baslangic >= (await canliYeri(arka)).bitis - DK, `${ad}: başlamamış iş süren işin arkasında`);
      }
    });
  }

  for (const [ad, kur] of [['elle sıralı kuyruk', elleKuyruk], ['motorun kuyruğu', kuyruk]] as const) {
    test(`${ad}: arkadaki iş başladıktan sonra kuyruk aynı sıraya dizilirse süren iş arkada kalır (A4)`, async () => {
      await saatiKur('10:00');
      const [on, arka] = await kur();
      await baslat(arka, Date.now() - DK);
      const q = await sirala([on, arka]), taslakta = Date.parse(q.yerlesimler.find((x) => x.isEmriId === arka)!.baslangic);
      assert.ok(taslakta > Date.now() + 3_600_000, 'taslakta arkada');
      await siralananiCanliyaAl(q);
      assert.ok((await canliYeri(arka)).baslangic > Date.now() + 3_600_000, 'canlıda arkada');
    });
  }

  test('durdurulup arkaya alınan iş, sırası gelmeden sürdürülünce gerçekleşen yerindedir', async () => {
    await saatiKur('10:00');
    const [on, arka] = await kuyruk(), an = Date.now();
    await baslat(arka, an - 60 * DK);
    await siralananiCanliyaAl(await sirala([on, arka]));
    assert.ok((await canliYeri(arka)).baslangic > an + 3_600_000);
    await olay(arka, 'durdur', an + 5 * DK);
    await olay(arka, 'devam', an + 30 * DK);
    mock.timers.setTime(an + 31 * DK);
    assert.equal((await canliYeri(arka)).baslangic, an - 60 * DK);
    await canliAyni(await planla(), 'sürdürüldükten sonra');
  });

  test('canlıya alınca satırı doğrudan okuyan ekranlar da süren işi gerçek yerinde görür; başlatma geri alınırsa iş kuyrukta kalır', async () => {
    await saatiKur('10:00');
    const [on, arka] = await kuyruk(), planda = await canliYeri(arka);
    await baslat(arka, Date.now() - DK);
    await s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL WHERE id = $1", [arka]);
    assert.deepEqual(await canliYeri(arka), planda, 'geri alınan başlatma plandaki yeri bozmaz');
    await baslat(arka, Date.now() - DK);
    await canliAyni(await planla(), 'başladıktan sonra');
    const ham = await makineninPlani(ortamAl().vt, makineler['ES-D1']!);
    for (const id of [on, arka]) {
      const h = ham.find((x) => x.isEmriId === id)!, y = await canliYeri(id);
      assert.deepEqual([Date.parse(h.baslangic), Date.parse(h.bitis)], [y.baslangic, y.bitis]);
    }
  });

  test('yalnız kilitli süren iş gerçekleşen yerindedir, kilit saati süren işi tutmaz', async () => {
    await saatiKur('10:00');
    const [, arka] = await kuyruk(), baslama = Date.now() - DK;
    await s().sorgu('UPDATE plan_yerlesimi SET kilitli = true WHERE is_emri_id = $1', [arka]);
    await baslat(arka, baslama);
    assert.equal((await canliYeri(arka)).baslangic, baslama);
  });

  test('elle sırası kuyruğun başı olan süren iş vardiya arasında ve hafta sonuna girerken gerçekleşen yerindedir', async () => {
    for (const gunSonra of [0, 4]) {
      await saatiKur('18:05', gunSonra);
      const [on, arka] = await kuyruk(), baslama = Date.now() - DK;
      await baslat(on, baslama);
      await sirala([on, arka]).then(siralananiCanliyaAl);
      assert.equal((await canliYeri(on)).baslangic, baslama);
    }
  });

  const hamSatir = async (id: number) => (await s().tek<{ baslangic: Date }>('SELECT baslangic FROM plan_yerlesimi WHERE is_emri_id = $1', [id]))!.baslangic.getTime();

  test('sıra taslakta iş başlamadan verildiyse canlıya alınca satır da ekran da başladığı saattedir', async () => {
    await saatiKur('10:00');
    const [on, arka] = await kuyruk();
    const q = await sirala([on, arka]);
    mock.timers.setTime(Date.now() + 10 * DK);
    const baslama = Date.now() - DK;
    await baslat(arka, baslama);
    await siralananiCanliyaAl(q);
    assert.equal((await canliYeri(arka)).baslangic, baslama);
    assert.equal(await hamSatir(arka), baslama);
  });

  test('iş planlanandan başka tezgâhta sürüyorsa planlandığı tezgâhın satırları üst üste binmez', async () => {
    await saatiKur('10:00');
    const [on, arka] = await kuyruk();
    await baslat(arka, Date.now() - DK);
    await s().sorgu(`INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama)
      SELECT uretim_emri_id, id, (SELECT istasyon_id FROM makine WHERE id = $2), $2, (SELECT min(id) FROM kisi), $3 FROM uretim_emirleri_is_emri WHERE id = $1`, [arka, makineler['ES-E1'], new Date(Date.now() - DK)]);
    await canliAyni(await planla(), 'başka tezgâhta');
    const satirlar = (await makineninPlani(ortamAl().vt, makineler['ES-D1']!)).filter((x) => x.isEmriId === on || x.isEmriId === arka);
    for (const [i, x] of satirlar.entries()) if (i > 0) assert.ok(Date.parse(x.baslangic) >= Date.parse(satirlar[i - 1]!.bitis) - DK, JSON.stringify(satirlar));
  });

  test('sayımı başlama anında tamamlanan ama açık kalan süren iş canlıya almayı durdurmaz', async () => {
    await saatiKur('10:00');
    const [, arka] = await kuyruk(), an = Date.now() - 40 * DK;
    await baslat(arka, an);
    await s().sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, makine_id, tur, adet, zaman)
      SELECT uretim_emri_id, id, (SELECT min(id) FROM kisi), istasyon_id, makine_id, 'saglam', 10, $2 FROM uretim_emirleri_is_emri WHERE id = $1`, [arka, new Date(an)]);
    const cevap = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: await planla() }));
    assert.equal(cevap.statusCode, 200, cevap.body.slice(0, 300));
  });
});
