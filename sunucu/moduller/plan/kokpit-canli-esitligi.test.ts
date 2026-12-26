import assert from 'node:assert/strict';
import { before, describe, mock, test } from 'node:test';
import type { PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaGonderCevabi, GondermeOnizlemesiSonucu } from '#paylasilan/sozlesme/planlama.ts';
import { taslaktanCanliyaOrtami } from './taslaktan-canliya-ortak.test.ts';

// 5190: Kokpit'in gösterdiği plan canlıya alınınca aynı tezgâhta, aynı saatte durur. Canlıya alma planı sunucu motoruyla yeniden dizer; iki
// hesap ayrı kural kullanırsa fark burada görünür. Fason sonrası adım bu denemede yoktur. Rastgele planların sayısı TMIV2_PLAN_ESITLIK_TOHUM ile artar (gece koşusu). Veriler uydurmadır.
const TOHUM_SAYISI = Number(process.env['TMIV2_PLAN_ESITLIK_TOHUM'] ?? 2);
const FARK_DK = 1;
type Adim = Parameters<ReturnType<typeof taslaktanCanliyaOrtami>['isEmirleriAc']>[0][number];

describe('plan (gerçek PostgreSQL): Kokpit ile canlı aynı planı gösterir', () => {
  const o = taslaktanCanliyaOrtami();
  const { c, tamam, istek, yeniAdim, isEmirleriAc, temizle, planla, calismaOku, calismaKaydet, CANLIYA, govde, ortamAl } = o;
  const istasyon: Record<string, number> = {};
  const makineler: Record<string, number> = {};
  const makine = (kod: string) => ({ tur: 'makine' as const, id: makineler[kod]! });
  let gunduz = 0, gece = 0;
  const gun = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const ist = (ad: string): Adim['kaynak'] => ({ tur: 'istasyon', id: istasyon[ad]! });
  const vardiyaAc = async (ad: string, bas: string, bit: string, molaBas: string, molaBit: string) => {
    const { id } = (await ortamAl().sahip.tek<{ id: number }>('INSERT INTO vardiya (ad, baslangic, bitis) VALUES ($1, $2, $3) RETURNING id', [ad, bas, bit]))!;
    await ortamAl().sahip.sorgu('INSERT INTO vardiya_molasi (vardiya_id, baslangic, bitis) VALUES ($1, $2, $3)', [id, molaBas, molaBit]);
    return id;
  };
  before(async () => {
    const s = ortamAl().sahip;
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'ES-IM', ad: 'ORN merkez', aciklama: null });
    gunduz = await vardiyaAc('ORN gündüz', '08:00', '18:00', '12:00', '13:00');
    gece = await vardiyaAc('ORN gece', '20:00', '06:00', '01:00', '01:30');
    for (const [id, son] of [[gunduz, 5], [gece, 4]]) await s.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, $3::int) g', [merkez.id, id, son]);
    for (const [ad, sayi] of [['C', 3], ['D', 1], ['E', 2]] as const) {
      istasyon[ad] = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: `ES-${ad}`, ad: `ORN ${ad}`, isMerkeziId: merkez.id })).id;
      for (let i = 1; i <= sayi; i += 1) makineler[`ES-${ad}${String(i)}`] = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: `ES-${ad}${String(i)}`, ad: `ORN ${ad}${String(i)}`, istasyonId: istasyon[ad] })).id;
    }
    istasyon['EL'] = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'ES-EL', ad: 'ORN el istasyonu', isMerkeziId: merkez.id })).id;
    await s.sorgu("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [istasyon['EL']]);
  });
  const operatorler = async (liste: readonly { vardiya: number; istasyonlar: readonly string[] }[]) => {
    const s = ortamAl().sahip;
    await s.sorgu('DELETE FROM istasyonlar_yetkinlik');
    await s.sorgu('DELETE FROM vardiya_kisi');
    for (const [n, k] of liste.entries()) {
      const { id } = (await s.tek<{ id: number }>('INSERT INTO kisi (ad) VALUES ($1) RETURNING id', [`ORN operatör ${String(n)}`]))!;
      for (const x of k.istasyonlar) await s.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [id, istasyon[x]]);
      await s.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [id, k.vardiya]);
    }
  };
  const kisitlariAc = async (kapali: string[] = []) => {
    const { calisma, surum } = await calismaOku();
    await calismaKaydet({ ...calisma, kapali, kisitSurum: 2 }, surum);
  };
  type Satir = { is: string; tezgah: string; baslangic: number; bitis: number };
  const kokpit = async (): Promise<Satir[]> => {
    const { calisma } = await calismaOku();
    const D = calisma['D'] as { meta: { baslangic: string }; siparisler: { id: string; ad: string }[] };
    const sifir = Date.parse(`${D.meta.baslangic}T00:00:00+03:00`);
    const emirNo = new Map(D.siparisler.map((x) => [String(x.id), x.ad]));
    return Object.entries(calisma.plan!.ops).filter(([, r]) => r.C > r.S)
      .map(([id, r]) => ({ is: `${emirNo.get(String(r.job))!}|${id.split('.')[1]!}`, tezgah: String(r.m), baslangic: sifir + r.S * 3_600_000, bitis: sifir + r.C * 3_600_000 }));
  };
  const canliAyni = async (surum: number, mesaj: string): Promise<Map<string, PlanCevabi['yerlesimler'][number]>> => {
    const beklenen = await kokpit();
    const cevap = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: surum }));
    assert.equal(cevap.statusCode, 200, `${mesaj}: ${cevap.body.slice(0, 400)}`);
    const canli = new Map((await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.map((y) => [`${y.emirNo}|${String(y.opNo)}`, y]));
    assert.ok(beklenen.length > 0);
    const ayri = beklenen.flatMap((k) => {
      const y = canli.get(k.is);
      if (y === undefined) return [`${k.is} canlıda yok`];
      const fark = Math.max(Math.abs(Date.parse(y.baslangic) - k.baslangic), Math.abs(Date.parse(y.bitis) - k.bitis)) / 60_000;
      return (y.kaynak.tur === 'kisi' ? k.tezgah.startsWith(`kisi-${String(y.kaynak.id)}`) : String(y.kaynak.id) === k.tezgah) && fark <= FARK_DK + 1e-6 ? [] : [`${k.is} tezgâh ${k.tezgah}/${String(y.kaynak.id)}, fark ${fark.toFixed(1)} dk`];
    });
    assert.deepEqual(ayri, [], mesaj);
    // Geciken emirler de iki yerde aynıdır; iki hesap da emrin son işinin bitişine bakar.
    const plan = (await calismaOku()).calisma.plan!, D = (await calismaOku()).calisma['D'] as { siparisler: { id: string; ad: string }[] };
    const gecikenler = Object.entries(plan['J'] as Record<string, { T: number }>).filter(([, x]) => x.T > FARK_DK / 60).map(([id]) => D.siparisler.find((x) => String(x.id) === id)!.ad);
    const canliGeciken = new Set([...canli.values()].filter((y) => y.uyarilar.includes('Teslim tarihinden sonra bitiyor.')).map((y) => y.emirNo));
    assert.deepEqual([...canliGeciken].sort(), gecikenler.sort(), `${mesaj}: geciken emirler`);
    return canli;
  };

  for (const [ad, uzak, yakin] of [['yakın terminli iş arkadaki tezgâhta', 'D', 'E'], ['yakın terminli iş öndeki tezgâhta', 'E', 'D']] as const) {
    test(`5183: tek operatör iki tezgâhta; ${ad}, canlı da Kokpit'in sırasını verir ve iş gecikmez`, async () => {
      await temizle();
      await operatorler([{ vardiya: gunduz, istasyonlar: ['D', 'E'] }]);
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
    const gecesi = await s.sorgu<{ is_merkezi_id: number; gun: number }>('DELETE FROM vardiya_matrisi WHERE vardiya_id = $1 RETURNING is_merkezi_id, gun', [gece]);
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
      await s.sorgu('DELETE FROM vardiya_molasi WHERE vardiya_id = $1', [gunduz]);
      await s.sorgu("UPDATE vardiya SET bitis = '11:00' WHERE id = $1", [gunduz]);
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
      await s.sorgu("UPDATE vardiya SET bitis = '18:00' WHERE id = $1", [gunduz]);
      await s.sorgu("INSERT INTO vardiya_molasi (vardiya_id, baslangic, bitis) VALUES ($1, '12:00', '13:00') ON CONFLICT DO NOTHING", [gunduz]);
      for (const x of gecesi) await s.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) VALUES ($1, $2, $3)', [x.is_merkezi_id, x.gun, gece]);
    }
  });

  test('5183: kişi kuyruğu olan planda da makine işleri Kokpit sırasıyla dağıtılır', async () => {
    await temizle();
    await operatorler([{ vardiya: gunduz, istasyonlar: ['D', 'E'] }, { vardiya: gunduz, istasyonlar: ['EL'] }]);
    await kisitlariAc();
    await isEmirleriAc([yeniAdim({ kaynak: ist('D'), ayarSuresiDk: 0, birimSureDk: 9 })], 60, gun(20), { oncelik: 3 });
    const [acil] = await isEmirleriAc([yeniAdim({ kaynak: ist('E'), ayarSuresiDk: 0, birimSureDk: 9 })], 60, gun(9), { oncelik: 1 }) as [number];
    await isEmirleriAc([yeniAdim({ kaynak: ist('EL'), ayarSuresiDk: 0, birimSureDk: 5 })], 10, gun(9));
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

  describe('5201: canlıya alınmış kilit çalışmayla değişir', () => {
    const kilitle = async (locks: (id: string, S: number) => Record<string, unknown>) => {
      const { calisma, surum } = await calismaOku();
      const [id, r] = Object.entries(calisma.plan!.ops)[0]!;
      await calismaKaydet({ ...calisma, locks: locks(id, r.S) }, surum);
    };
    const onizle = (calismaSurumu: number) => istek(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Önizleme', calismaSurumu });
    const canliya = async (durum: string) => {
      const surum = await planla();
      const o = await onizle(surum);
      assert.equal(o.statusCode, 200, `${durum}: ${o.body.slice(0, 400)}`);
      assert.deepEqual(o.json<{ ihlaller: unknown[] }>().ihlaller, [], durum);
      return [...(await canliAyni(surum, durum)).values()][0]!;
    };
    const canliYer = async () => (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler;
    const reddedilir = async (kod: number, ileti: RegExp) => {
      const once = await canliYer(), surum = await planla();
      for (const r of [await onizle(surum), await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: surum }))]) {
        assert.equal(r.statusCode, kod, r.body.slice(0, 400));
        assert.match(r.body, ileti);
      }
      assert.deepEqual(await canliYer(), once);
    };
    const BASKASINDA = /kilitli ya da dondurulmuş ve başka kaynakta/;
    const kilitliKur = async (): Promise<[string, string]> => {
      await temizle();
      // Kapanan emrin kilidi canlı planda durur; önceki denemeninki yeni kilitle aynı saate düşmesin.
      await ortamAl().sahip.sorgu('UPDATE plan_yerlesimi SET kilitli = false, dondurulmus = false');
      await isEmirleriAc([yeniAdim({ kaynak: ist('E'), ayarSuresiDk: 0, birimSureDk: 6 })], 30, gun(9));
      const [e1, e2] = [String(makine('ES-E1').id), String(makine('ES-E2').id)] as const;
      await planla();
      await kilitle((id, S) => ({ [id]: { m: e2, S } }));
      const y = await canliya('kilitlendi');
      assert.deepEqual([String(y.kaynak.id), y.kilitli], [e2, true]);
      return [e1, e2];
    };

    test('kilitli iş başka makineye, aynı makinede başka saate taşınır; kilidi kalkan iş canlıda da kilitsizdir', async () => {
      const [e1, e2] = await kilitliKur();
      await kilitle((id, S) => ({ [id]: { m: e1, S } }));
      const tasinan = await canliya('başka makine');
      assert.deepEqual([String(tasinan.kaynak.id), tasinan.kilitli], [e1, true]);
      await kilitle((id, S) => ({ [id]: { m: e1, S: S + 4 } }));
      const kayan = await canliya('aynı makine, başka saat');
      assert.equal(kayan.kilitli, true);
      assert.ok(Date.parse(kayan.baslangic) > Date.parse(tasinan.baslangic));
      await kilitle((id, S) => ({ [id]: { m: e2, S } }));
      await canliya('geri');
      await kilitle(() => ({}));
      assert.equal((await canliya('kilit kalktı')).kilitli, false);
    });

    test('yeri değişmeyen kilit kilitleme yetkisi istemez ve kalır; yeri değişen ister', async () => {
      const [e1, e2] = await kilitliKur();
      const s = ortamAl().sahip;
      const roller = await s.sorgu<{ rol_id: number }>("DELETE FROM rol_islemi WHERE islem = 'plan.kilitle' RETURNING rol_id");
      try {
        const once = await canliYer();
        for (const n of [1, 2]) {
          const y = await canliya(`aynı kilit, yetkisiz, ${String(n)}. kez`);
          assert.deepEqual([String(y.kaynak.id), y.kilitli, y.baslangic, y.bitis], [e2, true, once[0]!.baslangic, once[0]!.bitis]);
        }
        await kilitle((id, S) => ({ [id]: { m: e1, S } }));
        await reddedilir(403, /kilitleme yetkisi/);
      } finally {
        for (const r of roller) await s.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.kilitle')", [r.rol_id]);
      }
    });

    test('kilitli iş sonradan iki makineye bölünür: paylar canlıya yazılır', async () => {
      const [e1, e2] = await kilitliKur();
      const { calisma, surum } = await calismaOku();
      const id = Object.keys(calisma.plan!.ops)[0]!;
      await calismaKaydet({ ...calisma, locks: {}, elleBol: { [id]: [{ adet: 12, m: e1 }, { adet: 18, m: e2 }] } }, surum);
      const r = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: await planla() }));
      assert.equal(r.statusCode, 200, r.body.slice(0, 400));
      const y = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler[0]!;
      assert.equal(y.kilitli, false);
      assert.deepEqual(y.parcalar!.map((p) => [String(p.kaynak.id), p.adet]).sort(), [[e1, 12], [e2, 18]].sort());

      const son = await calismaOku();
      await calismaKaydet({ ...son.calisma, elleBol: {}, locks: { [id]: { m: e1, S: Math.min(...Object.values(son.calisma.plan!.ops).map((o) => o.S)) } } }, son.surum);
      const butun = await canliya('yeniden bütün ve kilitli');
      assert.deepEqual([String(butun.kaynak.id), butun.kilitli, butun.parcalar ?? null], [e1, true, null]);
    });

    test('dondurulmuş iş yerinde kalır: başka makineye taşıyan plan reddedilir', async () => {
      const [e1] = await kilitliKur();
      await ortamAl().sahip.sorgu('UPDATE plan_yerlesimi SET dondurulmus = true');
      await kilitle((id, S) => ({ [id]: { m: e1, S } }));
      await reddedilir(409, BASKASINDA);
    });

    test('taslakta ayrıca kilitlenen işin kilidi çalışmayla kalkmaz: canlıya alma reddedilir', async () => {
      const [e1] = await kilitliKur();
      const id = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler[0]!.isEmriId;
      let p = await tamam<PlanCevabi>(c.planlama, 'POST', `/plan/is-emirleri/${String(id)}/kilidi-ac`, { taslak: null });
      p = await tamam<PlanCevabi>(c.planlama, 'POST', `/plan/is-emirleri/${String(id)}/kilitle`, { taslak: { id: p.taslak!.id, surum: p.taslak!.surum } });
      const t = `/plan/senaryolar/${String(p.taslak!.id)}`;
      const { senaryolar } = await tamam<SenaryolarCevabi>(c.planlama, 'POST', `${t}/onaya-gonder`, { surum: p.taslak!.surum });
      await tamam(c.planlama, 'POST', `${t}/canliya-al`, { surum: senaryolar.find((x) => x.id === p.taslak!.id)!.surum, dortSaatGerekcesi: 'Deneme gerekçesi' });
      await kilitle((x, S) => ({ [x]: { m: e1, S } }));
      await reddedilir(409, BASKASINDA);
    });

    test('kilidi kimin koyduğu kayıtta yoksa kilit korunur', async () => {
      const [e1] = await kilitliKur();
      for (const k of ['ALTER TABLE plan_senaryo_degisikligi DISABLE TRIGGER USER', 'TRUNCATE plan_senaryo_degisikligi', 'ALTER TABLE plan_senaryo_degisikligi ENABLE TRIGGER USER']) await ortamAl().sahip.sorgu(k);
      await kilitle((id, S) => ({ [id]: { m: e1, S } }));
      await reddedilir(409, BASKASINDA);
    });

    test('onaya gönderilip başka kişi canlıya alınca da kilit taşınır, sonra kalkar', async () => {
      const [e1] = await kilitliKur();
      const onayla = async () => {
        const y = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Onay', calismaSurumu: await planla() });
        await tamam(c.mudur, 'POST', `/plan/senaryolar/${String(y.taslak.id)}/canliya-al`, { surum: y.taslak.surum, dortSaatGerekcesi: 'Deneme gerekçesi' });
        return (await canliYer())[0]!;
      };
      await kilitle((id, S) => ({ [id]: { m: e1, S } }));
      const y = await onayla();
      assert.deepEqual([String(y.kaynak.id), y.kilitli], [e1, true]);
      await kilitle(() => ({}));
      assert.equal((await onayla()).kilitli, false);
    });

    test('taşınan kilidin boşalttığı yere başka iş gelir; ardılı yeni bitişini bekler', async () => {
      await temizle();
      await ortamAl().sahip.sorgu('UPDATE plan_yerlesimi SET kilitli = false, dondurulmus = false');
      const [bir, ardil] = await isEmirleriAc([
        yeniAdim({ kaynak: ist('E'), ayarSuresiDk: 0, birimSureDk: 6 }), yeniAdim({ ad: 'ORN işlem 2', kaynak: ist('D'), ayarSuresiDk: 0, birimSureDk: 6, bilesenler: [] }),
      ], 30, gun(9)) as [number, number];
      const [iki] = await isEmirleriAc([yeniAdim({ kaynak: ist('E'), ayarSuresiDk: 0, birimSureDk: 6 })], 30, gun(9)) as [number];
      const [e1, e2] = [String(makine('ES-E1').id), String(makine('ES-E2').id)] as const;
      await canliya('kilitsiz');
      const { calisma } = await calismaOku();
      const D = calisma['D'] as { siparisler: { id: string; ad: string }[] };
      const kimlik = new Map((await canliYer()).map((x) => [x.isEmriId, `${D.siparisler.find((o) => o.ad === x.emirNo)!.id}.${String(x.opNo)}`]));
      const S = Math.min(...Object.values(calisma.plan!.ops).map((o) => o.S));
      const kilitler = async (l: Record<string, { m: string; S: number }>) => { const k = await calismaOku(); await calismaKaydet({ ...k.calisma, locks: l }, k.surum); };
      await kilitler({ [kimlik.get(bir)!]: { m: e2, S }, [kimlik.get(iki)!]: { m: e1, S } });
      await canliya('ilk');
      await kilitler({ [kimlik.get(bir)!]: { m: e1, S: S + 1 }, [kimlik.get(iki)!]: { m: e2, S } });
      await canliya('yer değişti');
      const y = new Map((await canliYer()).map((x) => [x.isEmriId, x]));
      assert.deepEqual([bir, iki].map((x) => [String(y.get(x)!.kaynak.id), y.get(x)!.kilitli]), [[e1, true], [e2, true]]);
      assert.ok(Date.parse(y.get(ardil)!.baslangic) >= Date.parse(y.get(bir)!.bitis));
    });

    test('kilitli saati geçmişte kalmış, başlamamış iş yerinden oynamaz', async () => {
      await kilitliKur();
      const once = (await canliYer())[0]!;
      const simdi = Date.now();
      try {
        mock.timers.setTime(Date.parse(once.baslangic) + 86_400_000);
        const r = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: await planla() }));
        assert.equal(r.statusCode, 200, r.body.slice(0, 400));
        const y = (await canliYer())[0]!;
        assert.deepEqual([y.kaynak, y.baslangic, y.kilitli], [once.kaynak, once.baslangic, true]);
      } finally {
        mock.timers.setTime(simdi);
      }
    });
  });

  test('5182: yarım dakikalı sürede canlıya alma, basılan saniyeye bakmaz', async () => {
    await temizle();
    // Önceki testlerin açtığı kısıtlar iki işin arasına boşluk koyar; o zaman yarım dakikalar üst üste gelmez ve test bir şey ölçmez.
    await kisitlariAc(['personel']);
    await operatorler([{ vardiya: gunduz, istasyonlar: ['D'] }, { vardiya: gunduz, istasyonlar: ['E'] }]);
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
      await operatorler([gunduz, gece].flatMap((vardiya) => [0, 1, 2].map((n) => ({ vardiya, istasyonlar: ['C', 'D', 'E'].filter((_, k) => k === n || r() < 0.5) }))));
      await kisitlariAc();
      for (let e = 0; e < 6; e += 1) {
        const adimlar = Array.from({ length: 2 + Math.floor(r() * 3) }, (_, k) => yeniAdim({
          ad: `ORN işlem ${String(k + 1)}`, kaynak: r() < 0.3 ? makine(sec(['ES-C1', 'ES-C2', 'ES-E1', 'ES-E2'])) : ist(sec(['C', 'D', 'E'])), ayarSuresiDk: sec([0, 15, 30, 45]), birimSureDk: sec([2, 3.5, 7, 12]),
          ...(k > 0 && r() < 0.4 ? { bagimlilik: 'akisli' as const, devirAdedi: sec([3, 5]) } : {}), ...(k > 0 ? { bilesenler: [] } : {}),
        }));
        await isEmirleriAc(adimlar, sec([5, 12, 30, 47]), gun(sec([2, 5, 9, 15])), { oncelik: sec([1, 2, 3]) });
      }
      await canliAyni(await planla(), `tohum ${String(tohum)}`);
    });
  }
});
