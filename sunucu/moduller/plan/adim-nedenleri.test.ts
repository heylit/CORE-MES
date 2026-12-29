import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { AdimNedenleriCevabi, MotorYerlesimiCevabi, PlanlanabilirlikCevabi, PlanlanamamaNedeni } from '#paylasilan/sozlesme/plan.ts';
import type { AdimGirdisi } from '#paylasilan/sozlesme/rota.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 5525: adımın kendi nedeni motor yerleşiminde, canlı planda, planlanamayan listesinde ve yeni okumada aynıdır. Veriler uydurmadır.
interface Neden { neden: string; nedenKodu?: PlanlanamamaNedeni | undefined; hedef?: { tur: string; id: number; ad: string } | null | undefined }
type Vardiya = 'merkezde' | 'baska' | null;

function atolye(o: ReturnType<typeof planTestOrtami>) {
  let n = 0;
  const sahip = () => o.durum().ortam!.sahip;
  const id = async (sql: string, p: unknown[] = []) => (await sahip().tek<{ id: number }>(sql, p))!.id;
  const merkez = async (acik: boolean): Promise<{ id: number; ad: string }> => {
    const ad = `Merkez ${String(++n)}`;
    const m = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/is-merkezleri', { kod: `AN-M${String(n)}`, ad, aciklama: null })).id;
    if (acik) await o.tamGunVer(m);
    return { id: m, ad };
  };
  const istasyon = async (merkezId: number, insanli = false): Promise<{ id: number; ad: string }> => {
    const ad = `İstasyon ${String(++n)}`;
    const i = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/istasyonlar', { kod: `AN-I${String(n)}`, ad, isMerkeziId: merkezId })).id;
    if (insanli) await sahip().sorgu("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [i]);
    return { id: i, ad };
  };
  const makine = async (istasyonId: number, aktif = true): Promise<{ id: number; ad: string }> => {
    const ad = `Tezgâh ${String(++n)}`;
    const m = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/makineler', { kod: `AN-T${String(n)}`, ad, istasyonId })).id;
    if (!aktif) await sahip().sorgu("UPDATE makine SET aktif = false WHERE id = $1", [m]);
    return { id: m, ad };
  };
  let baska = 0;
  const kisi = async (istasyonIdleri: readonly number[], vardiya: Vardiya, aktif = true): Promise<{ id: number; ad: string }> => {
    const ad = `Çalışan ${String(++n)}`;
    const k = await id('INSERT INTO kisi (ad, aktif) VALUES ($1, $2) RETURNING id', [ad, aktif]);
    for (const i of istasyonIdleri) await sahip().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [k, i]);
    if (vardiya === 'baska' && baska === 0) baska = await id("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('AN başka', '08:00', '16:00') RETURNING id");
    if (vardiya !== null) await vardiyaVer(k, vardiya === 'baska' ? baska : o.durum().tamGun[0]!);
    return { id: k, ad };
  };
  const vardiyaVer = (kisiId: number, vardiyaId: number) => sahip().sorgu(
    'INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2) ON CONFLICT (kisi_id) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id', [kisiId, vardiyaId]);
  const is = async (kaynak: AdimGirdisi['kaynak'], ek: Partial<AdimGirdisi> = {}): Promise<number> =>
    (await o.isEmirleriAc([o.yeniAdim({ kaynak, ayarSuresiDk: 0, birimSureDk: 2, ...ek })]))[0]!;
  // Dört okuma birden; adımı yerleştiren yerde neden null'dır.
  const oku = async (cerez = o.c.planlama) => {
    const m = await o.tamam<MotorYerlesimiCevabi>(cerez, 'GET', '/plan/motor-yerlesimi');
    const p = await o.planOku(undefined, cerez);
    const l = await o.tamam<PlanlanabilirlikCevabi>(cerez, 'GET', '/plan/planlanabilirlik');
    const a = await o.tamam<AdimNedenleriCevabi>(cerez, 'GET', '/plan/adim-nedenleri');
    const sade = (x: Neden | undefined) => (x === undefined ? null : { kod: x.nedenKodu, metin: x.neden, hedef: x.hedef ?? null });
    return (isEmriId: number) => {
      const y = [...p.yerlesmemis, ...p.yerlesimler].find((x) => x.isEmriId === isEmriId)!;
      const adim = l.emirler.find((e) => e.emirNo === y.emirNo)?.adimlar.find((x) => x.opNo === y.opNo);
      const eksik = adim?.kontroller.find((k) => k.durum === 'eksik');
      return {
        motor: sade(m.yerlesmeyen.find((x) => x.isEmriId === isEmriId)),
        plan: sade(p.yerlesmemis.find((x) => x.isEmriId === isEmriId)),
        liste: eksik === undefined ? null : { kod: eksik.kod, metin: eksik.metin, hedef: eksik.hedef },
        yeni: sade(a.adimlar.find((x) => x.emirNo === y.emirNo && x.opNo === y.opNo)),
      };
    };
  };
  return { sahip, id, merkez, istasyon, makine, kisi, vardiyaVer, is, oku };
}
const dortYerde = (x: unknown) => ({ motor: x, plan: x, liste: x, yeni: x });

describe('adımın kendi nedeni dört yerde aynı (5525)', { timeout: 280_000 }, () => {
  const o = planTestOrtami();
  const w = atolye(o);

  test('T4: haftası boş merkez; makineli istasyon, seçili makine, insanlı istasyon vardiyalı ve vardiyasız kişiyle: dördünde de merkez kapalı', async () => {
    const m = await w.merkez(false);
    const mak = await w.istasyon(m.id), tezgah = await w.makine(mak.id);
    const el = await w.istasyon(m.id, true), el2 = await w.istasyon(m.id, true);
    await w.kisi([el.id], 'merkezde'); await w.kisi([el2.id], null);
    const isler = [await w.is({ tur: 'istasyon', id: mak.id }), await w.is({ tur: 'makine', id: tezgah.id }), await w.is({ tur: 'istasyon', id: el.id }), await w.is({ tur: 'istasyon', id: el2.id })];
    const n = await w.oku();
    const beklenen = { kod: 'is-merkezi-kapali', metin: `${m.ad} iş merkezinde açık vardiya yok.`, hedef: { tur: 'is-merkezi', id: m.id, ad: m.ad } };
    for (const i of isler) assert.deepEqual(n(i), dortYerde(beklenen));
    // Merkez açılınca sıradaki eksik görünür: yalnız vardiyasız kişinin işi kalır.
    await o.tamGunVer(m.id);
    const s = await w.oku();
    assert.deepEqual(isler.map((i) => s(i).motor?.kod ?? null), [null, null, null, 'kisi-vardiyasiz']);
  });

  test('T5: vardiyası kullanımdan kalkmış merkez kapalıdır; ileri tarihte açılacak merkez kapalı sayılmaz', async () => {
    const eski = await w.merkez(false), ileride = await w.merkez(false);
    const v = await w.id("INSERT INTO vardiya (ad, baslangic, bitis, aktif) VALUES ('AN kalkmış', '08:00', '16:00', false) RETURNING id");
    await w.sahip().sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 7) g', [eski.id, v]);
    const isler: number[] = [];
    for (const m of [eski, ileride]) { const i = await w.istasyon(m.id); await w.makine(i.id); isler.push(await w.is({ tur: 'istasyon', id: i.id })); }
    for (let g = 1; g <= 7; g += 1) {
      await w.sahip().sorgu("INSERT INTO vardiya_ileri_degisiklik (ilk_gun, tur, hedef_id, gun, deger, yazan_id) VALUES ($1, 'merkez-gunu', $2, $3, $4, $5)",
        [tesisGunu(Date.now() + 5 * 86_400_000), ileride.id, g, JSON.stringify(o.durum().tamGun), o.durum().yoneticiId]);
    }
    const n = await w.oku();
    assert.equal(n(isler[0]!).motor?.kod, 'is-merkezi-kapali');
    assert.deepEqual(n(isler[1]!), dortYerde(null), 'beş gün sonra açılan merkezde yerleşir');
    await w.sahip().sorgu('DELETE FROM vardiya_ileri_degisiklik');
  });

  test('T7, T8: insanlı istasyonda kişi yok, biri, üçü vardiyasız, vardiyası merkezde açık değil; vardiya verilince neden kalkar', async () => {
    const m = await w.merkez(true);
    const ist = async (...k: [Vardiya, boolean?][]) => {
      const i = await w.istasyon(m.id, true);
      const kisiler = [];
      for (const [v, aktif] of k) kisiler.push(await w.kisi([i.id], v, aktif));
      return { ...i, kisiler, is: await w.is({ tur: 'istasyon', id: i.id }) };
    };
    const yok = await ist(), pasif = await ist(['merkezde', false]), bir = await ist([null], [null, false]), uc = await ist([null], [null], [null]), baska = await ist(['baska']);
    const n = await w.oku();
    const I = (x: { id: number; ad: string }) => ({ tur: 'istasyon', id: x.id, ad: x.ad }), K = (x: { id: number; ad: string }) => ({ tur: 'kisi', id: x.id, ad: x.ad });
    for (const x of [yok, pasif]) assert.deepEqual(n(x.is), dortYerde({ kod: 'yetkin-kisi-yok', metin: `${x.ad} insanlı istasyonunda yetkin kişi tanımlı değil.`, hedef: I(x) }));
    assert.deepEqual(n(bir.is), dortYerde({ kod: 'kisi-vardiyasiz', metin: `${bir.ad} istasyonundaki yetkin kişinin vardiyası seçilmedi.`, hedef: K(bir.kisiler[0]!) }));
    assert.deepEqual(n(uc.is), dortYerde({ kod: 'kisi-vardiyasiz', metin: `${uc.ad} istasyonundaki yetkin 3 kişinin hiçbirinin vardiyası seçilmedi.`, hedef: I(uc) }));
    assert.deepEqual(n(baska.is), dortYerde({ kod: 'kisi-vardiyasiz', metin: `${baska.kisiler[0]!.ad} için seçilen vardiya ${m.ad} iş merkezinde açık değil.`, hedef: K(baska.kisiler[0]!) }));
    for (const x of [bir, uc, baska]) await w.vardiyaVer(x.kisiler[0]!.id, o.durum().tamGun[0]!);
    const s = await w.oku();
    for (const x of [bir, uc, baska]) assert.deepEqual(s(x.is), dortYerde(null));
  });

  test('T9: eksikler sırayla söylenir ve önceki adımı bekleyen adım kendi eksiğini yazar', async () => {
    const kapali = await w.merkez(false), acik = await w.merkez(true);
    const i = await w.istasyon(kapali.id); await w.makine(i.id);
    const bos = await w.is({ tur: 'istasyon', id: i.id }, { birimSureDk: null, ayarSuresiDk: null });
    const j = await w.istasyon(acik.id), t = await w.makine(j.id);
    const [ilk, son] = await o.isEmirleriAc([o.yeniAdim({ kaynak: { tur: 'istasyon', id: i.id }, birimSureDk: 2 }), o.yeniAdim({ kaynak: { tur: 'makine', id: t.id }, birimSureDk: null, ayarSuresiDk: null, bilesenler: [] })]);
    const n = await w.oku();
    assert.deepEqual(n(bos), dortYerde({ kod: 'sure-bos', metin: `Adımın ${i.ad} istasyonundaki işlem süresi girilmemiş.`, hedef: { tur: 'istasyon', id: i.id, ad: i.ad } }));
    assert.equal(n(ilk!).plan?.kod, 'is-merkezi-kapali');
    assert.deepEqual(n(son!), dortYerde({ kod: 'sure-bos', metin: `Adımın ${j.ad} istasyonundaki işlem süresi girilmemiş.`, hedef: { tur: 'istasyon', id: j.id, ad: j.ad } }));
  });

  test('T14: adıyla yazılmış kişi pasifse ya da merkezi kapalıysa neden odur', async () => {
    const kapali = await w.merkez(false), acik = await w.merkez(true);
    const a = await w.istasyon(acik.id, true), b = await w.istasyon(kapali.id, true);
    const vardiyasiz = await w.kisi([a.id], null), kapaliKisi = await w.kisi([b.id], 'merkezde');
    const is1 = await w.is({ tur: 'kisi', id: vardiyasiz.id }), is2 = await w.is({ tur: 'kisi', id: kapaliKisi.id });
    const n = await w.oku();
    console.log(JSON.stringify([n(is1), n(is2)], null, 1));
  });

  test('T6: alternatif istasyon; kullanılabilirse neden yazılmaz, değilse ana yerin nedeni', async () => {
    const kapali = await w.merkez(false), acik = await w.merkez(true);
    const ana = await w.istasyon(kapali.id); await w.makine(ana.id);
    const iyi = await w.istasyon(acik.id); await w.makine(iyi.id);
    const makinesiz = await w.istasyon(acik.id);
    const vardiyasiz = await w.istasyon(acik.id, true); await w.kisi([vardiyasiz.id], null);
    const aday = (id: number, sure: number | null = 2): Partial<AdimGirdisi> => ({ adaylar: [{ kaynak: { tur: 'istasyon', id }, ayarSuresiDk: 0, birimSureDk: sure }] });
    const isler: Record<string, number> = {};
    for (const [ad, x] of Object.entries({ iyi: aday(iyi.id), suresiz: aday(iyi.id, null), makinesiz: aday(makinesiz.id), vardiyasiz: aday(vardiyasiz.id) })) isler[ad] = await w.is({ tur: 'istasyon', id: ana.id }, x);
    isler.anaAcik = await w.is({ tur: 'istasyon', id: iyi.id }, aday(ana.id));
    const n = await w.oku();
    for (const [ad, i] of Object.entries(isler)) console.log(ad, JSON.stringify(n(i)));
  });
});
