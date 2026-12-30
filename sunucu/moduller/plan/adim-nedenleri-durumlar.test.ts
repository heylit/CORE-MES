import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { AdimNedenleriCevabi, MotorYerlesimiCevabi } from '#paylasilan/sozlesme/plan.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { planMotoruCozucusu, sunucuPlanCozucusu } from './disari.ts';
import { atolye, dortYerde, YERLESIR } from './adim-nedenleri-ortak.test.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';
import { adimNedenleri } from './servis.ts';

// 5525: nedenlerin sırası ve kendi nedeni ölçülmeyen adımlar (bölünmüş, fason, süren). Veriler uydurmadır.
describe('adımın kendi nedeni: sıra ve kapsam (5525)', { timeout: 280_000 }, () => {
  const o = planTestOrtami();
  const w = atolye(o);
  const sql = (s: string, p: unknown[] = []) => w.sahip().sorgu(s, p);
  const I = (x: { id: number; ad: string }) => ({ tur: 'istasyon', id: x.id, ad: x.ad });
  const kapaliNedeni = (m: { id: number; ad: string }) => ({ kod: 'is-merkezi-kapali', metin: `${m.ad} iş merkezinde açık vardiya yok.`, hedef: { tur: 'is-merkezi', id: m.id, ad: m.ad } });
  const satirlar = async (isler: readonly number[]) => {
    const emirler = (await sql('SELECT DISTINCT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE id = ANY ($1)', [isler]) as { e: number }[]).map((x) => x.e);
    return (await o.tamam<AdimNedenleriCevabi>(o.c.planlama, 'GET', '/plan/adim-nedenleri')).adimlar.filter((x) => emirler.includes(x.uretimEmriId)).map((x) => x.opNo);
  };

  test('T9: iki eksiği olan adım sıradaki ilk nedeni söyler; o düzelince ikincisi çıkar', async () => {
    const acik = await w.merkez(true), kapali = await w.merkez(false);
    const i1 = await w.istasyon(acik.id), m1 = await w.makine(i1.id), m2 = await w.makine(i1.id);
    const bekleyen = await w.is({ tur: 'makine', id: m1.id }), rotasiz = await w.is({ tur: 'makine', id: m2.id });
    const i2 = await w.istasyon(acik.id); await w.makine(i2.id);
    const pasifSuresiz = await w.is({ tur: 'istasyon', id: i2.id });
    const el = await w.istasyon(kapali.id, true), elIsi = await w.is({ tur: 'istasyon', id: el.id });
    const { e: bekleyenEmir } = (await w.sahip().tek<{ e: number }>('SELECT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE id = $1', [bekleyen]))!;
    await o.tamam(o.c.yonetici, 'POST', `/uretim-emirleri/${String(bekleyenEmir)}/beklet`, { neden: 'malzeme' });
    await sql('UPDATE makine SET aktif = false WHERE id = ANY ($1)', [[m1.id, m2.id]]);
    // "Rotayı güncelle"den kalan adım: emrin revizyonunda ne kimliği ne numarası vardır.
    await sql('UPDATE uretim_emirleri_is_emri SET op_no = 77 WHERE id = $1', [rotasiz]);
    await sql('UPDATE uretim_emirleri_is_emri SET operasyon_id = NULL WHERE id = $1', [rotasiz]);
    await sql('UPDATE istasyon SET aktif = false WHERE id = $1', [i2.id]);
    await w.suresiz(pasifSuresiz);
    const PASIF = (m: { id: number; ad: string }) => ({ kod: 'makine-pasif', metin: `${m.ad} makinesi kullanımda değil.`, hedef: { tur: 'makine', id: m.id, ad: m.ad } });
    let n = await w.oku();
    const beklemede = n(bekleyen).plan;
    assert.equal(beklemede?.kod, 'emir-beklemede');
    assert.deepEqual(n(bekleyen).yeni, beklemede);
    assert.deepEqual(n(bekleyen).motor, beklemede);
    assert.equal(n(rotasiz).plan?.kod, 'rotada-yok');
    assert.deepEqual(n(rotasiz), dortYerde(n(rotasiz).plan));
    assert.deepEqual(n(pasifSuresiz), dortYerde({ kod: 'sure-bos', metin: `Adımın ${i2.ad} istasyonundaki işlem süresi girilmemiş.`, hedef: I(i2) }));
    assert.deepEqual(n(elIsi), dortYerde({ kod: 'yetkin-kisi-yok', metin: `${el.ad} insanlı istasyonunda yetkin kişi tanımlı değil.`, hedef: I(el) }));
    await o.tamam(o.c.yonetici, 'POST', `/uretim-emirleri/${String(bekleyenEmir)}/bekletme-kaldir`, {});
    await sql('UPDATE uretim_emirleri_is_emri SET op_no = 10 WHERE id = $1', [rotasiz]);
    await sql('UPDATE uretim_emirleri_is_emri SET birim_sure_dk = 2 WHERE id = $1', [pasifSuresiz]);
    await w.kisi([el.id], null);
    n = await w.oku();
    assert.deepEqual(n(bekleyen), dortYerde(PASIF(m1)));
    assert.deepEqual(n(rotasiz), dortYerde(PASIF(m2)));
    assert.deepEqual(n(pasifSuresiz), dortYerde({ kod: 'istasyon-pasif', metin: `${i2.ad} istasyonu pasif.`, hedef: I(i2) }));
    assert.deepEqual(n(elIsi), dortYerde(kapaliNedeni(kapali)));
  });

  test('K14: rota yeniden numaralandıysa adım Kokpit planındaki numarasını da taşır; rotada olmayan adımda o numara boştur', async () => {
    const m = await w.merkez(false), i = await w.istasyon(m.id); await w.makine(i.id);
    const [ayni, ayrisan, rotasiz] = [await w.is({ tur: 'istasyon', id: i.id }), await w.is({ tur: 'istasyon', id: i.id }), await w.is({ tur: 'istasyon', id: i.id })];
    const kimlik = (await w.sahip().tek<{ k: number }>('SELECT operasyon_id AS k FROM uretim_emirleri_is_emri WHERE id = $1', [ayrisan]))!.k;
    await sql('UPDATE uretim_emirleri_is_emri SET op_no = 77 WHERE id = ANY ($1)', [[ayrisan, rotasiz]]);
    // Tetikleyici numarayla birlikte kimliği de değiştirir; gerçek hâlde kimlik kalır.
    await sql('UPDATE uretim_emirleri_is_emri SET operasyon_id = $2 WHERE id = $1', [ayrisan, kimlik]);
    await sql('UPDATE uretim_emirleri_is_emri SET operasyon_id = NULL WHERE id = $1', [rotasiz]);
    const { adimlar } = await o.tamam<AdimNedenleriCevabi>(o.c.planlama, 'GET', '/plan/adim-nedenleri');
    const numara = async (id: number) => { const { e } = (await w.sahip().tek<{ e: number }>('SELECT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE id = $1', [id]))!; const a = adimlar.find((x) => x.uretimEmriId === e)!; return [a.opNo, a.motorOpNo]; };
    assert.deepEqual([await numara(ayni), await numara(ayrisan), await numara(rotasiz)], [[10, 10], [77, 10], [77, null]]);
  });

  test('5595: elle yapılan adımın süresi boşsa motor ne ona ne ardılına yer önerir; elle yerleştirilmişse ardılı onun bitişini bekler', async () => {
    const m = await w.merkez(true), el = await w.istasyon(m.id, true), k = await w.kisi([el.id], 'merkezde');
    const S = { kod: 'sure-bos', metin: `Adımın ${el.ad} istasyonundaki işlem süresi girilmemiş.`, hedef: I(el) };
    for (const kaynak of [{ tur: 'istasyon', id: el.id }, { tur: 'kisi', id: k.id }] as const) {
      const i = await w.istasyon(m.id), t = await w.makine(i.id);
      const [ilk, son] = await o.isEmirleriAc([o.yeniAdim({ kaynak, birimSureDk: 20 }), o.yeniAdim({ kaynak: { tur: 'makine', id: t.id }, birimSureDk: 2, bilesenler: [] })]);
      const yer = async (id: number) => (await o.tamam<MotorYerlesimiCevabi>(o.c.planlama, 'GET', '/plan/motor-yerlesimi')).yerlesimler.find((y) => y.isEmriId === id);
      const sureli = await yer(son!);
      assert.ok(sureli !== undefined && (await yer(ilk!))!.bitis <= sureli.baslangic, kaynak.tur);
      await w.suresiz(ilk!);
      const n = await w.oku();
      assert.deepEqual([n(ilk!).motor, n(son!).motor?.kod], [S, 'oncul'], kaynak.tur);
      assert.deepEqual([await yer(ilk!), await yer(son!)], [undefined, undefined], kaynak.tur);
      const bitis = ileriAn(3, 12);
      await sql('INSERT INTO plan_yerlesimi (is_emri_id, kisi_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, $3, $4, $5)', [ilk, k.id, ileriAn(3, 9), bitis, o.durum().yoneticiId]);
      const sonra = await yer(son!);
      assert.ok(sonra !== undefined && Date.parse(sonra.baslangic) >= Date.parse(new Date(bitis).toISOString()), `${kaynak.tur}: ${JSON.stringify(sonra)}`);
    }
  });

  test('T15: insanlı istasyonda makinesi seçili adım, makineyi adıyla ve istasyondaki kişi eksiğini söyler', async () => {
    const m = await w.merkez(true);
    const kur = async (kisili: boolean) => {
      const i = await w.istasyon(m.id), t = await w.makine(i.id), is = await w.is({ tur: 'makine', id: t.id });
      await sql("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [i.id]);
      const k = kisili ? await w.kisi([i.id], null) : null;
      return { i, t, is, k };
    };
    const yok = await kur(false), vardiyasiz = await kur(true);
    const n = await w.oku();
    assert.deepEqual(n(yok.is), dortYerde({ kod: 'yetkin-kisi-yok', metin: `${yok.t.ad} makinesi insanlı ${yok.i.ad} istasyonunda; istasyonda yetkin kişi tanımlı değil.`, hedef: I(yok.i) }));
    assert.deepEqual(n(vardiyasiz.is), dortYerde({ kod: 'kisi-vardiyasiz', metin: `${vardiyasiz.t.ad} makinesi insanlı ${vardiyasiz.i.ad} istasyonunda; istasyondaki yetkin kişilerin hiçbirinin vardiyası seçilmemiş.`, hedef: I(vardiyasiz.i) }));
    await w.vardiyaVer(vardiyasiz.k!.id, o.durum().tamGun[0]!);
    assert.deepEqual((await w.oku())(vardiyasiz.is), YERLESIR);
  });

  test('T10, T12, T13: bölünmüş, fason ve süren adımın kendi nedeni yazılmaz; bugünkü cümleleri kalır', async () => {
    const kapali = await w.merkez(false), acik = await w.merkez(true);
    const i = await w.istasyon(kapali.id), t = await w.makine(i.id), j = await w.istasyon(acik.id), u = await w.makine(j.id);
    const kaynak = { tur: 'makine' as const, id: t.id };
    const bolunmus = await w.is(kaynak);
    await sql('INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet) VALUES ($1, 1, 4), ($1, 2, 6)', [bolunmus]);
    const fason = (await o.isEmirleriAc([
      o.yeniAdim({ kaynak: { tur: 'makine', id: u.id }, birimSureDk: 2 }),
      o.yeniAdim({ kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3, bilesenler: [] }),
    ]))[1]!;
    const [suren, ardil] = await o.isEmirleriAc([o.yeniAdim({ kaynak, birimSureDk: 2 }), o.yeniAdim({ kaynak: { tur: 'makine', id: u.id }, birimSureDk: 2, bilesenler: [] })]) as [number, number];
    await o.isEmriDurumu(suren, 'calisiyor');
    const p = await o.planOku(), neden = (id: number) => p.yerlesmemis.find((x) => x.isEmriId === id);
    assert.equal(neden(bolunmus)?.nedenKodu, 'bolunmus');
    assert.equal(neden(bolunmus)?.neden, 'Bölünmüş; parçalar yerleşmedi, bölme duruyor.');
    assert.ok(!['istasyon-yok', 'sure-bos'].includes(neden(fason)?.nedenKodu ?? ''), JSON.stringify(neden(fason)));
    assert.notEqual(neden(suren)?.nedenKodu, 'is-merkezi-kapali');
    assert.equal(neden(ardil)?.neden, 'Önceki adım (OP 10) vardiyası tanımsız tezgâhta sürüyor; bitişi bilinmediği için bekliyor.');
    assert.deepEqual(await satirlar([bolunmus, fason, suren]), []);
    // Aynı kaynakta bölünmemiş adım kendi nedenini söyler.
    const tam = await w.is(kaynak);
    assert.deepEqual((await w.oku())(tam), dortYerde(kapaliNedeni(kapali)));
  });

  test('5613: vardiyası seçilmemiş kişide süren adımın nedeni kişinin vardiyasıdır; vardiyası olan kişide, makinede ve süresi dolmuş işte yazılmaz', async () => {
    const m = await w.merkez(true), el = await w.istasyon(m.id, true), t = await w.makine((await w.istasyon((await w.merkez(false)).id)).id);
    const yok = await w.kisi([el.id], null), hep = await w.kisi([el.id], 'merkezde');
    const [a, b, d, biten] = [await w.is({ tur: 'kisi', id: yok.id }), await w.is({ tur: 'kisi', id: hep.id }), await w.is({ tur: 'makine', id: t.id }), await w.is({ tur: 'kisi', id: yok.id })];
    for (const x of [a, b, d, biten]) await o.isEmriDurumu(x, 'calisiyor');
    await sql("INSERT INTO uretim_sayimi (is_emri_id, emir_id, kisi_id, istasyon_id, tur, adet, zaman) SELECT id, uretim_emri_id, $2, $3, 'saglam', 10, now() FROM uretim_emirleri_is_emri WHERE id = $1", [biten, yok.id, el.id]);
    const { adimlar } = await o.tamam<AdimNedenleriCevabi>(o.c.planlama, 'GET', '/plan/adim-nedenleri');
    const emri = new Map((await sql('SELECT id, uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE id = ANY ($1)', [[a, b, d, biten]]) as { id: number; e: number }[]).map((x) => [x.id, x.e]));
    const nedeni = (id: number) => adimlar.filter((x) => x.uretimEmriId === emri.get(id)).map((x) => ({ neden: x.neden, nedenKodu: x.nedenKodu, hedef: x.hedef, kaynakTuru: x.kaynakTuru }));
    assert.deepEqual(nedeni(a), [{ neden: `${yok.ad} kişisinin vardiyası seçilmedi.`, nedenKodu: 'kisi-vardiyasiz', hedef: { tur: 'kisi', id: yok.id, ad: yok.ad }, kaynakTuru: 'kisi' }]);
    assert.deepEqual([nedeni(b), nedeni(d), nedeni(biten)], [[], [], []]);
  });

  test('T17: tatil ve kapalı günler kendi nedeni sayılmaz; iş tatilden sonra yerleşir', async () => {
    const m = await w.merkez(true), i = await w.istasyon(m.id); await w.makine(i.id);
    const el = await w.istasyon(m.id, true); await w.kisi([el.id], 'merkezde');
    const isler = [await w.is({ tur: 'istasyon', id: i.id }), await w.is({ tur: 'istasyon', id: el.id })];
    const gunler = [1, 2, 3].map((g) => tesisGunu(ileriAn(g, 12)));
    for (const tarih of gunler) await o.tamam(o.c.yonetici, 'POST', '/takvim-gunleri', { tarih, tur: 'kapali', ad: 'Deneme tatil' });
    try {
      const n = await w.oku();
      for (const x of isler) assert.deepEqual(n(x), YERLESIR);
    } finally { for (const tarih of gunler) await o.tamam(o.c.yonetici, 'POST', `/takvim-gunleri/${tarih}/kaldir`); }
  });

  test('T20: okumanın sorgu sayısı adımla artmaz; motor kayıtlı değilken boş liste verir', async () => {
    const m = await w.merkez(false), i = await w.istasyon(m.id); await w.makine(i.id);
    const kullanici = { id: o.durum().yoneticiId, ad: 'Deneme Yönetici', islemler: [...ISLEMLER] };
    const say = () => o.vt().okumaTx(async (db) => {
      let n = 0;
      const d: Db = { sorgu: (s, p) => { n += 1; return db.sorgu(s, p); }, tek: (s, p) => { n += 1; return db.tek(s, p); } };
      const { adimlar } = await adimNedenleri(d, kullanici);
      return { n, satir: adimlar.length };
    });
    const adim = (ilk: boolean) => o.yeniAdim({ kaynak: { tur: 'istasyon', id: i.id }, birimSureDk: 2, ...(ilk ? {} : { bilesenler: [] }) });
    await o.isEmirleriAc([adim(true)]);
    const once = await say();
    for (let k = 0; k < 4; k += 1) await o.isEmirleriAc([adim(true), adim(false), adim(false), adim(false), adim(false)]);
    const sonra = await say();
    assert.equal(sonra.satir - once.satir, 20);
    assert.equal(sonra.n, once.n);
    planMotoruCozucusu(null);
    try { assert.equal((await say()).satir, 0); } finally { planMotoruCozucusu(sunucuPlanCozucusu); }
  });
});
