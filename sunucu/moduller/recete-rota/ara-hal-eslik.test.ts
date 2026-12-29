import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { uretimSayimiYansitUyarili } from '../stok/disari.ts';
import { isEmirleriniYenile, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimAraHalleri, adimCiktisi, adimStatusu, emirAdimininRotaNumarasi } from './disari.ts';
import { anaKayitYaz } from './test-ortak.ts';

// 2634 (Mimar N2, 2610-a): statünün taşıdığı kart iki yoldan çözülür. Önizleme (adimAraHalleri) belgeden ve stok koduyla, stok sayımı emrin
// adımlarından ve kimlikle. Bu dosya aynı revizyonla açılmış emirde iki yolun aynı kartı ve aynı statüyü verdiğini sabitler. Stok sayımı
// sunucudaki bağlarla koşar (test koşucusu kablolama'yı yükler; sahte çözücü yok). Revizyondan sonra açık kalan emir eski revizyonuyla sayılır;
// orada ayrışma beklenir ve ayrıca yazılmıştır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';

describe('2634: önizlemenin ara hâl kartı stok sayımıyla aynı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let operatorId = 0;
  let projeId = 0;
  let surum: number | null = null;
  let sira = 0;
  const harfler = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function kart(tur: 'hammadde' | 'yarimamul' | 'mamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['AHE-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'AHE-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ahe-${String(sira)}`, tur, sira, JSON.stringify({ id: `ahe-${String(sira)}`, com: { ad: `Eşlik deneme ${String(sira)}`, birim: 'adet' } }), yoneticiId],
    ))!.no;
  }
  async function makine(): Promise<{ istasyon: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`AHM${String(sira)}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`AHI${String(sira)}`, `Deneme istasyon ${String(sira)}`, im!.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`AHK-${String(ist!.id)}`, 'Tezgah', ist!.id]);
    return { istasyon: ist!.id, makine: m!.id };
  }
  // rota verilmezse revizyon ürünün Standart rotasına düşer (göç tetiği); yürürlükten kalkan yalnız aynı rotanın revizyonudur (3247 a).
  async function revizyon(urun: number, harf: string, adimlar: readonly Adim[], rota: number | null = null): Promise<number> {
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Torna', 'TAL') RETURNING id", [`AHT${String(++sira)}`]))!.id;
    const id = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id, rota_id) VALUES ($1, 'mamul', $2, $3, $4) RETURNING id", [urun, harf, yoneticiId, rota]))!.id;
    // Rota modülünün tabloları sayımın ve önizlemenin okuduğu kaynaktır: adım, bileşen (ilk girdi), dal ve birleşen dallar.
    for (const [i, a] of adimlar.entries()) {
      await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [urun, a.op, id]);
      const adim = (await o().sahip.tek<{ id: number }>(
        'INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad, operasyon_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
        [id, urun, a.op, i + 1, tip, `Adım ${String(a.op)}`, a.operasyon ?? null]))!.id;
      if (a.girdi !== undefined) await o().sahip.sorgu('INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar) VALUES ($1, $2, 1)', [adim, a.girdi]);
      const birlesen = (a.onculler ?? []).map((x) => adimlar.find((y) => y.op === x)?.dal).filter((d): d is string => d !== undefined);
      if (a.dal !== undefined || birlesen.length > 1) {
        await o().sahip.sorgu('INSERT INTO rota_adim_dali (adim_id, dal, birlesen) VALUES ($1, $2, $3)', [adim, a.dal ?? null, birlesen.length > 1 ? birlesen : []]);
      }
    }
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [id, yoneticiId]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [id, yoneticiId]);
    await o().sahip.sorgu(
      "UPDATE rota_revizyonu SET durum = 'onayli' WHERE malzeme_id = $1 AND durum = 'yururlukte' AND rota_id = (SELECT rota_id FROM rota_revizyonu WHERE id = $2)", [urun, id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = now() WHERE id = $1", [id, yoneticiId]);
    return id;
  }

  // Belgede ve emirde aynı rota: adım başına girdiler (ilk girdi taşınandır), çıktı kartı, dal ve öncüller.
  // operasyon verilmezse adım numara defterindeki operasyonu alır (göç tetiği); yeniden dizilmiş revizyon eski operasyonu kimlikle taşır.
  interface Adim { op: number; girdi?: number; cikti?: number; dal?: string; onculler?: number[]; operasyon?: number }
  async function kur(urun: number, adimlar: readonly Adim[], kartlar: readonly { id: number; tur: 'ham' | 'yari' | 'mamul' }[]) {
    const k = String(urun);
    const seq = new Map(adimlar.map((a, i) => [a.op, i + 1]));
    const belgeAdimi = (a: Adim) => ({
      id: `${k}-o${String(a.op)}`, opNo: a.op, seq: seq.get(a.op),
      ...(a.girdi === undefined ? {} : { ins: [{ itemId: String(a.girdi), qty: 1 }] }),
      ...(a.cikti === undefined ? {} : { outItem: String(a.cikti) }),
      ...(a.dal === undefined ? {} : { dal: a.dal }),
      ...(a.onculler === undefined ? {} : { onculler: a.onculler.map((x) => ({ seq: seq.get(x) })) }),
    });
    const harf = String.fromCharCode(65 + (harfler.get(urun) ?? 0));
    harfler.set(urun, (harfler.get(urun) ?? 0) + 1);
    const rev = await revizyon(urun, harf, adimlar);
    surum = await anaKayitYaz(o().vt, {
      items: [{ id: k, code: `AHE-U${k}`, type: 'mamul' }, ...kartlar.map((x) => ({ id: String(x.id), code: `AHE-K${String(x.id)}`, type: x.tur }))],
      opdefs: [{ id: 'op1', name: 'Torna' }],
      routes: { [k]: { steps: adimlar.map(belgeAdimi) } },
      routeRevs: [{ id: String(rev), itemId: k, status: 'yururlukte', data: { steps: adimlar.filter((a) => a.cikti !== undefined).map(belgeAdimi) } }],
    }, surum);
    return rev;
  }
  async function emirAc(urun: number, rev: number, adimlar: readonly Adim[]) {
    const m = await makine();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`AHE${String(++sira)}`]))!.id;
    const isEmirleri = girdiler(adimlar, tip, m.makine);
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, { projeId, malzemeNo: urun, adet: 1, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri }));
    return { e: uretimEmriId, ie: await isEmriKimlikleri(uretimEmriId), istasyon: m.istasyon, tip, makine: m.makine };
  }
  const isEmriKimlikleri = async (emir: number): Promise<Map<number, number>> =>
    new Map((await o().vt.sorgu<{ id: number; op_no: number }>('SELECT id, op_no FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [emir])).map((x) => [x.op_no, x.id]));
  function girdiler(adimlar: readonly Adim[], tip: number, makineId: number): IsEmriGirdisi[] {
    return adimlar.map((a, i) => ({
      sira: i + 1, opNo: a.op, ad: `Adım ${String(a.op)}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makineId }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      bilesenler: a.girdi === undefined ? [] : [{ malzemeNo: a.girdi, miktar: '1' }],
      ...(a.dal === undefined && a.onculler === undefined ? {} : {
        dal: a.dal ?? null, onculler: (a.onculler ?? []).map((x) => ({ opNo: x, tur: 'bekleyen' as const, devirAdedi: null })),
      }),
      ...(a.operasyon === undefined ? {} : { operasyonId: a.operasyon }),
    }));
  }
  // Stok sayımının yolu: adımın bir sağlam sayımı; statülü adımda artı bakiyesi o statüde açılan malzeme taşınandır.
  // Kart 3340: sayım girdiyi yalnız istasyondan düşer; adımın depodan gelen girdisi önce istasyona konur (hareketsiz bakiye yalnız tablo sahibiyle).
  async function girdiyiIstasyonaKoy(istasyon: number, malzeme: number): Promise<void> {
    await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-' || $1::int::text, 'istasyon', 'Deneme istasyon', $1::int FROM stok_depo WHERE kod = 'ANA'
      ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING`, [istasyon]);
    await o().sahip.sorgu(`INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) SELECT $1, id, '1', now() FROM stok_konum WHERE istasyon_id = $2`, [malzeme, istasyon]);
  }
  async function stoktakiKart(em: Awaited<ReturnType<typeof emirAc>>, urun: number, op: number, girdi?: number): Promise<{ kart: number | null; statu: number | null }> {
    if (girdi !== undefined) await girdiyiIstasyonaKoy(em.istasyon, girdi);
    await o().vt.tx((db) => uretimSayimiYansitUyarili(db, { uretimEmriId: em.e, isEmriId: em.ie.get(op)!, istasyonId: em.istasyon, kisiId: operatorId, fark: '1' }));
    const s = await o().vt.tx((db) => adimStatusu(db, { malzemeNo: urun, opNo: op, uretimEmriId: em.e }));
    assert.notEqual(s, 'acilmamis', 'yazma işleminde satır açılır');
    const statu = s === 'acilmamis' ? null : s;
    if (statu === null) return { kart: null, statu: null };
    const satir = await o().vt.tek<{ malzeme_id: number }>('SELECT malzeme_id FROM stok_bakiye WHERE statu_id = $1 AND miktar > 0', [statu]);
    return { kart: satir?.malzeme_id ?? null, statu };
  }
  async function onizlemedekiKart(urun: number, rev: number, op: number): Promise<{ kart: number | null; statu: number | null }> {
    const h = (await o().vt.tx((db) => adimAraHalleri(db, { malzemeNo: urun, revizyonId: rev, opNolari: [op] }))).get(op);
    return { kart: h?.kartId ?? null, statu: h?.statu?.id ?? null };
  }
  // Statülü ara adımlar sırayla sayılır (önceki adımın çıktısı ya da statüsü sonrakinin girdisidir); karşılaştırma her statülü adımda.
  async function karsilastir(urun: number, adimlar: readonly Adim[], beklenen: Record<number, number>) {
    const rev = await kur(urun, adimlar, kartlarOf(adimlar));
    const em = await emirAc(urun, rev, adimlar);
    for (const a of adimlar.slice(0, -1)) {
      const stok = await stoktakiKart(em, urun, a.op, a.girdi);
      if (a.cikti !== undefined) continue;
      const onizleme = await onizlemedekiKart(urun, rev, a.op);
      assert.deepEqual(onizleme, stok, `OP ${String(a.op)}: önizleme ve stok sayımı aynı kartı ve statüyü verir`);
      assert.equal(stok.kart, beklenen[a.op], `OP ${String(a.op)}: taşınan kart`);
    }
  }
  const turler = new Map<number, 'ham' | 'yari' | 'mamul'>();
  const kartlarOf = (adimlar: readonly Adim[]) =>
    [...new Set(adimlar.flatMap((a) => [a.girdi, a.cikti]).filter((x): x is number => x !== undefined))].map((id) => ({ id, tur: turler.get(id)! }));
  const yeniKart = async (tur: 'hammadde' | 'yarimamul'): Promise<number> => {
    const id = await kart(tur);
    turler.set(id, tur === 'hammadde' ? 'ham' : 'yari');
    return id;
  };

  before(async () => {
    ortam = await testVeritabaniKur('recete_rota_ara_hal_eslik');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    operatorId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Operatör', kullaniciAdi: 'operator', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('AHE.ESLIK', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('düz rota: ilk adım ilk girdiyi taşır; kartlı adımdan sonraki statülü adım o kartı taşır (Atölye d)', async () => {
    const [urun, hm, ym] = [await kart('mamul'), await yeniKart('hammadde'), await yeniKart('yarimamul')];
    await karsilastir(urun, [{ op: 10, girdi: hm }, { op: 20, cikti: ym }, { op: 30 }, { op: 40 }], { 10: hm, 30: ym });
  });

  test('yarı mamulle başlayan adım o yarı mamulü taşır (Atölye c)', async () => {
    const [urun, ym] = [await kart('mamul'), await yeniKart('yarimamul')];
    await karsilastir(urun, [{ op: 10, girdi: ym }, { op: 20 }, { op: 30 }], { 10: ym, 20: ym });
  });

  test('aynı hammaddeyle başlayan paralel dallar ikisi de o hammaddeyi taşır; birleştirme ürünü taşır (Atölye a, 2549)', async () => {
    const [urun, hm] = [await kart('mamul'), await yeniKart('hammadde')];
    await karsilastir(urun, [
      { op: 10, girdi: hm, dal: 'A', onculler: [] }, { op: 20, girdi: hm, dal: 'B', onculler: [] },
      { op: 30, onculler: [10, 20] }, { op: 40, onculler: [30] },
    ], { 10: hm, 20: hm, 30: urun });
  });

  test('birleşmeden önceki ara adım dalının hammaddesini taşır (Atölye b, 2554)', async () => {
    const [urun, hm1, hm2] = [await kart('mamul'), await yeniKart('hammadde'), await yeniKart('hammadde')];
    await karsilastir(urun, [
      { op: 10, girdi: hm1, dal: 'A', onculler: [] }, { op: 15, dal: 'A', onculler: [10] }, { op: 20, girdi: hm2, dal: 'B', onculler: [] },
      { op: 30, onculler: [15, 20] }, { op: 40, onculler: [30] },
    ], { 10: hm1, 15: hm1, 20: hm2, 30: urun });
  });

  test('3919: emre eklenen adım (fason, GKK) rotada yoktur; parça önceki rota adımının statüsünde kalır, ham malzemeye dönmez', async () => {
    const [urun, hm] = [await kart('mamul'), await yeniKart('hammadde')];
    const rota = [{ op: 10, girdi: hm }, { op: 20 }] as const;
    const rev = await kur(urun, rota, kartlarOf(rota));
    const em = await emirAc(urun, rev, [{ op: 10, girdi: hm }, { op: 15 }, { op: 18 }, { op: 20 }]);
    const op10 = await stoktakiKart(em, urun, 10, hm);
    assert.ok(op10.statu !== null, 'OP 10 statülü');
    for (const op of [15, 18]) {
      assert.equal(await o().vt.tx((db) => adimStatusu(db, { malzemeNo: urun, opNo: op, uretimEmriId: em.e })), op10.statu, `OP ${String(op)}: önceki rota adımının statüsü`);
    }
    assert.equal(await o().vt.tx((db) => adimStatusu(db, { malzemeNo: urun, opNo: 15 })), null, 'emirsiz okumada rotada olmayan adım statüsüzdür');
    await o().vt.tx((db) => uretimSayimiYansitUyarili(db, { uretimEmriId: em.e, isEmriId: em.ie.get(15)!, istasyonId: em.istasyon, kisiId: operatorId, fark: '1' }));
    const bakiye = (statu: number | null) => o().vt.tek<{ m: string }>(
      'SELECT coalesce(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT DISTINCT FROM $2::int', [hm, statu]).then((r) => Number(r!.m));
    assert.deepEqual([await bakiye(op10.statu), await bakiye(null)], [1, 0], 'OP 15 sayımı parçayı ham görünüme çevirmez');
    await o().vt.tx((db) => uretimSayimiYansitUyarili(db, { uretimEmriId: em.e, isEmriId: em.ie.get(20)!, istasyonId: em.istasyon, kisiId: operatorId, fark: '1' }));
    assert.deepEqual([await bakiye(op10.statu), await bakiye(null)], [0, 0], 'son adım önceki adımın parçasını tüketir');
  });

  test('revizyondan sonra açık kalan emir: stok emrin eski revizyonuyla sayar, önizleme yeniyi gösterir; ayrışma beklenir (Mimar T2)', async () => {
    const [urun, hm1, hm2] = [await kart('mamul'), await yeniKart('hammadde'), await yeniKart('hammadde')];
    const eski = [{ op: 10, girdi: hm1 }, { op: 20 }] as const;
    const revA = await kur(urun, eski, kartlarOf(eski));
    const em = await emirAc(urun, revA, eski);
    const yeni = [{ op: 10, girdi: hm2 }, { op: 20 }] as const;
    const revB = await kur(urun, yeni, kartlarOf(yeni));
    const stok = await stoktakiKart(em, urun, 10, hm1);
    const onizleme = await onizlemedekiKart(urun, revB, 10);
    assert.equal(stok.kart, hm1, 'açık emir donmuş revizyonunun girdisini taşır');
    assert.equal(onizleme.kart, hm2, 'önizleme yürürlükteki revizyonu gösterir');
  });

  test('3247 a: Standart dışı rotayla açılmış emir o rotanın revizyonuyla sayılır; Standart rota yürürlükte kalır', async () => {
    const [urun, hm1, hm2] = [await kart('mamul'), await yeniKart('hammadde'), await yeniKart('hammadde')];
    const standart = [{ op: 10, girdi: hm1 }, { op: 20 }] as const;
    await kur(urun, standart, kartlarOf(standart));
    const rota = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_tanimi (malzeme_id, ad, acan_kisi_id) VALUES ($1, 'FAI rotası', $2) RETURNING id", [urun, yoneticiId]))!.id;
    // FAI rotasında Standart'ta olmayan ara adım (OP 15) var: statüsü ancak emrin kendi rotası okunursa açılır.
    const fai = [{ op: 10, girdi: hm2 }, { op: 15 }, { op: 20 }] as const;
    const revFai = await revizyon(urun, 'A', fai, rota);
    const em = await emirAc(urun, revFai, fai);
    assert.equal((await stoktakiKart(em, urun, 10, hm2)).kart, hm2, 'emir kendi rotasının girdisini taşır');
    const stok = await stoktakiKart(em, urun, 15);
    assert.notEqual(stok.statu, null, 'yalnız FAI rotasındaki adımın statüsü emrin rotasından açılır');
    assert.equal(stok.kart, hm2);
    assert.deepEqual(await onizlemedekiKart(urun, revFai, 15), stok, 'önizleme FAI revizyonunda aynı kartı ve statüyü verir');
    const yururlukte = await o().sahip.sorgu<{ rota_id: number }>("SELECT rota_id FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'yururlukte' ORDER BY rota_id", [urun]);
    assert.equal(yururlukte.length, 2, 'iki rotanın yürürlükteki revizyonu birlikte durur');
  });
  test('4481: rota yeniden dizilip emre uygulanınca sayım emrin OP numarasıyla değil iş emrinin operasyonuyla doğru statüyü yazar', async () => {
    const [urun, hm] = [await kart('mamul'), await yeniKart('hammadde')];
    // Rev A: OP 10 hazırlık, OP 20 frezeleme (ilk girdi), OP 30 tesviye, OP 40 son. Emir A ile açılır.
    const eski = [{ op: 10 }, { op: 20, girdi: hm }, { op: 30 }, { op: 40 }] as const;
    const revA = await kur(urun, eski, kartlarOf(eski));
    const em = await emirAc(urun, revA, eski);
    const kimlik = new Map((await o().sahip.sorgu<{ op_no: number; operasyon_id: number }>('SELECT op_no, operasyon_id FROM rota_adimi WHERE revizyon_id = $1', [revA])).map((x) => [x.op_no, x.operasyon_id]));
    // Rev B hazırlığı kaldırır ve yeniden dizer: frezeleme OP 10, tesviye OP 20, son OP 30; operasyonlar aynıdır.
    const yeni = [{ op: 10, girdi: hm, operasyon: kimlik.get(20)! }, { op: 20, operasyon: kimlik.get(30)! }, { op: 30, operasyon: kimlik.get(40)! }];
    const revB = await kur(urun, yeni, kartlarOf(yeni));
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    await o().vt.tx((db) => isEmirleriniYenile(db, planlamaci, em.e, { kaynakRotaRevizyonId: revB, isEmirleri: girdiler(yeni, em.tip, em.makine) }));
    const ie = await isEmriKimlikleri(em.e);
    assert.deepEqual([...ie.keys()].sort((a, b) => a - b), [20, 30, 40], 'emir kendi numaralarını korur; rotadan kalkan bekleyen adım çıkar');
    const statuAdimi = async (op: number) => {
      const s = await o().vt.tx((db) => adimStatusu(db, { malzemeNo: urun, opNo: op, uretimEmriId: em.e }));
      if (s === null || s === 'acilmamis') return s;
      return (await o().sahip.tek<{ k: string; r: number }>('SELECT kaynak_adim AS k, rota_revizyonu_id AS r FROM recete_rota_statu WHERE id = $1', [s]))!;
    };
    assert.deepEqual(await statuAdimi(20), { k: `${String(urun)}-o10`, r: revB }, 'emrin OP 20 frezelemesi rotanın OP 10 statüsünü yazar');
    assert.deepEqual(await statuAdimi(30), { k: `${String(urun)}-o20`, r: revB }, 'emrin OP 30 tesviyesi rotanın OP 20 statüsünü yazar');
    assert.equal(await statuAdimi(40), null, 'son adım statü açmaz (rotanın OP 30 son adım)');
    assert.equal(await o().vt.tx((db) => adimCiktisi(db, { malzemeNo: urun, opNo: 20, uretimEmriId: em.e })), null);
    assert.deepEqual(await o().vt.tx((db) => emirAdimininRotaNumarasi(db, { malzemeNo: urun, opNo: 20, uretimEmriId: em.e })), { tur: 'rota', opNo: 10, revizyonId: revB });
    // Sayım: 1 sağlam emrin OP 20'sinde; parça frezeleme statüsüne geçer, tesviyenin statüsüne geçmez.
    const op20 = await stoktakiKart({ ...em, ie }, urun, 20, hm);
    assert.equal(op20.kart, hm, 'frezeleme ilk girdiyi taşır');
    const yanlis = (await o().vt.tx((db) => adimStatusu(db, { malzemeNo: urun, opNo: 20 })));
    const bakiye = (statu: number | null) => o().vt.tek<{ m: string }>(
      'SELECT coalesce(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT DISTINCT FROM $2::int', [hm, statu]).then((r) => Number(r!.m));
    assert.equal(await bakiye(op20.statu), 1, 'parça doğru statüde');
    assert.notEqual(yanlis, op20.statu, 'rotanın OP 20 (tesviye) statüsü farklıdır');
    assert.equal(typeof yanlis === 'number' ? await bakiye(yanlis) : 0, 0, 'tesviye statüsüne parça yazılmaz');
    await o().vt.tx((db) => uretimSayimiYansitUyarili(db, { uretimEmriId: em.e, isEmriId: ie.get(30)!, istasyonId: em.istasyon, kisiId: operatorId, fark: '1' }));
    assert.deepEqual([await bakiye(op20.statu), typeof yanlis === 'number' ? await bakiye(yanlis) : -1], [0, 1], 'OP 30 sayımı frezeleme statüsünden tüketir, tesviye statüsüne yazar');
  });
  test('4481: çıktı kartı da aynı çeviriden; emre eklenen adımın çıktısı yoktur; malzemesi emrin ürünü olmayan okumada çeviri yapılmaz', async () => {
    const [urun, hm, ym] = [await kart('mamul'), await yeniKart('hammadde'), await yeniKart('yarimamul')];
    const eski = [{ op: 10 }, { op: 20, girdi: hm }, { op: 30, cikti: ym }, { op: 40 }];
    const revA = await kur(urun, eski, kartlarOf(eski));
    const em = await emirAc(urun, revA, eski);
    const kimlik = new Map((await o().sahip.sorgu<{ op_no: number; operasyon_id: number }>('SELECT op_no, operasyon_id FROM rota_adimi WHERE revizyon_id = $1', [revA])).map((x) => [x.op_no, x.operasyon_id]));
    const yeni = [{ op: 10, girdi: hm, operasyon: kimlik.get(20)! }, { op: 20, cikti: ym, operasyon: kimlik.get(30)! }, { op: 30, operasyon: kimlik.get(40)! }];
    const revB = await kur(urun, yeni, kartlarOf(yeni));
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    await o().vt.tx((db) => isEmirleriniYenile(db, planlamaci, em.e, { kaynakRotaRevizyonId: revB, isEmirleri: girdiler(yeni, em.tip, em.makine) }));
    const cikti = (op: number, malzemeNo = urun) => o().vt.tx((db) => adimCiktisi(db, { malzemeNo, opNo: op, uretimEmriId: em.e }));
    assert.deepEqual([await cikti(20), await cikti(30), await cikti(40)], [null, ym, null], 'emrin OP 30\'u rotanın OP 20\'sinin çıktısını verir');

    // Emre eklenen (rotada olmayan) adım: önceki adımın çıktı kartı verilmez.
    const [urun2, hm2, ym2] = [await kart('mamul'), await yeniKart('hammadde'), await yeniKart('yarimamul')];
    const rota2 = [{ op: 10, girdi: hm2, cikti: ym2 }, { op: 20 }];
    const rev2 = await kur(urun2, rota2, kartlarOf(rota2));
    const em2 = await emirAc(urun2, rev2, [{ op: 10, girdi: hm2 }, { op: 15 }, { op: 20 }]);
    const cikti2 = (op: number) => o().vt.tx((db) => adimCiktisi(db, { malzemeNo: urun2, opNo: op, uretimEmriId: em2.e }));
    assert.deepEqual([await cikti2(10), await cikti2(15)], [ym2, null], 'eklenen adımın çıktısı yok');

    // Malzemesi emrin ürünü olmayan okuma (çok katmanlı emrin alt düğümü gibi): numara çevrilmez, o malzemenin kendi numarası okunur.
    const [alt, hm3] = [await kart('mamul'), await yeniKart('hammadde')];
    const rota3 = [{ op: 10, girdi: hm3 }, { op: 20 }, { op: 30 }];
    await kur(alt, rota3, kartlarOf(rota3));
    const s = await o().vt.tx((db) => adimStatusu(db, { malzemeNo: alt, opNo: 20, uretimEmriId: em.e }));
    assert.ok(typeof s === 'number');
    assert.equal((await o().sahip.tek<{ k: string }>('SELECT kaynak_adim AS k FROM recete_rota_statu WHERE id = $1', [s]))!.k, `${String(alt)}-o20`, 'alt düğüm numarasıyla');
  });
});
