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
  // Rota onayı süreyi ister; süresi boş adım eski emirlerde ve emre özel düzeltmede vardır.
  const suresiz = async (isEmriId: number): Promise<void> => {
    await sahip().sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
    await sahip().sorgu(`WITH i AS (UPDATE uretim_emirleri_is_emri SET birim_sure_dk = NULL WHERE id = $1 RETURNING uretim_emri_id, op_no)
    UPDATE rota_adimi a SET birim_sure_dk = NULL FROM i, uretim_emri e WHERE e.id = i.uretim_emri_id AND a.revizyon_id = e.kaynak_rota_revizyonu_id AND a.op_no = i.op_no`, [isEmriId]);
    await sahip().sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
  };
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
  return { sahip, id, merkez, istasyon, makine, kisi, vardiyaVer, is, suresiz, oku };
}
const dortYerde = (x: unknown) => ({ motor: x, plan: x, liste: x, yeni: x });
// Kendi eksiği kalmayan adımı motor yerleştirir; canlıya alınana kadar canlı plan onu yalnız "henüz yazılmadı" diye söyler.
const YERLESIR = { motor: null, plan: { kod: 'bilinmiyor', metin: 'Bu plana henüz yazılmadı; planı güncelleyip canlıya alın.', hedef: null }, liste: null, yeni: null };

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
      await w.sahip().sorgu("INSERT INTO vardiya_ileri_degisiklik (ilk_gun, tur, hedef_id, gun, deger, yazan_id) VALUES ($1, 'matris', $2, $3, $4, $5)",
        [tesisGunu(Date.now() + 5 * 86_400_000), ileride.id, g, JSON.stringify(o.durum().tamGun), o.durum().yoneticiId]);
    }
    const n = await w.oku();
    assert.equal(n(isler[0]!).motor?.kod, 'is-merkezi-kapali');
    assert.deepEqual(n(isler[1]!), YERLESIR, 'beş gün sonra açılan merkezde yerleşir');
    await w.sahip().sorgu("UPDATE vardiya_ileri_degisiklik SET durum = 'iptal', kapandi = now() WHERE durum = 'bekliyor'");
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
    for (const x of [bir, uc, baska]) assert.deepEqual(s(x.is), YERLESIR);
  });

  test('T9: eksikler sırayla söylenir ve önceki adımı bekleyen adım kendi eksiğini yazar', async () => {
    const kapali = await w.merkez(false), acik = await w.merkez(true);
    const i = await w.istasyon(kapali.id); await w.makine(i.id);
    const bos = await w.is({ tur: 'istasyon', id: i.id });
    const j = await w.istasyon(acik.id), t = await w.makine(j.id);
    const [ilk, son] = await o.isEmirleriAc([o.yeniAdim({ kaynak: { tur: 'istasyon', id: i.id }, birimSureDk: 2 }), o.yeniAdim({ kaynak: { tur: 'makine', id: t.id }, birimSureDk: 2, bilesenler: [] })]);
    await w.suresiz(bos); await w.suresiz(son!);
    const n = await w.oku();
    assert.deepEqual(n(bos), dortYerde({ kod: 'sure-bos', metin: `Adımın ${i.ad} istasyonundaki işlem süresi girilmemiş.`, hedef: { tur: 'istasyon', id: i.id, ad: i.ad } }));
    assert.equal(n(ilk!).plan?.kod, 'is-merkezi-kapali');
    assert.deepEqual(n(son!), dortYerde({ kod: 'sure-bos', metin: `Adımın ${j.ad} istasyonundaki işlem süresi girilmemiş.`, hedef: { tur: 'istasyon', id: j.id, ad: j.ad } }));
  });

  test('T14, T8: adıyla yazılmış kişi; merkezi kapalı, vardiyası merkezde açık değil, vardiyasız, pasif; istasyona atanmış ya da yalnız yetkin', async () => {
    for (const atanmis of [true, false]) {
      const kapali = await w.merkez(false), acik = await w.merkez(true);
      const el = await w.istasyon(acik.id, true), kapaliEl = await w.istasyon(kapali.id, true);
      const kisi = async (ist: number, v: Vardiya) => {
        const k = await w.kisi([ist], v);
        if (atanmis) await w.sahip().sorgu('INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE, 100)', [ist, k.id]);
        return { ...k, is: await w.is({ tur: 'kisi', id: k.id }) };
      };
      const iyi = await kisi(el.id, 'merkezde'), merkezKapali = await kisi(kapaliEl.id, 'merkezde'), baska = await kisi(el.id, 'baska'), vardiyasiz = await kisi(el.id, null), pasif = await kisi(el.id, 'merkezde');
      await w.sahip().sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [pasif.id]);
      const n = await w.oku(), K = (x: { id: number; ad: string }) => ({ tur: 'kisi', id: x.id, ad: x.ad }), ad = atanmis ? 'atanmış' : 'yalnız yetkin';
      assert.deepEqual(n(iyi.is), YERLESIR, ad);
      assert.deepEqual(n(merkezKapali.is), dortYerde({ kod: 'is-merkezi-kapali', metin: `${kapali.ad} iş merkezinde açık vardiya yok.`, hedef: { tur: 'is-merkezi', id: kapali.id, ad: kapali.ad } }), ad);
      assert.deepEqual(n(baska.is), dortYerde({ kod: 'kisi-vardiyasiz', metin: `${baska.ad} için seçilen vardiya ${acik.ad} iş merkezinde açık değil.`, hedef: K(baska) }), ad);
      // Motor vardiyasız kişiye de yer önerir; canlı plan onu kabul etmez (K10).
      const beklenen = { kod: 'kisi-vardiyasiz', metin: `${vardiyasiz.ad} kişisinin vardiyası seçilmedi.`, hedef: K(vardiyasiz) };
      assert.deepEqual(n(vardiyasiz.is), { motor: null, plan: beklenen, liste: null, yeni: beklenen }, ad);
      assert.deepEqual(n(pasif.is), dortYerde({ kod: 'kisi-pasif', metin: `${pasif.ad} kullanımda değil.`, hedef: K(pasif) }), ad);
    }
  });

  test('T6: alternatif istasyon; kullanılabilirse neden yazılmaz, değilse ana yerin nedeni', async () => {
    const kapali = await w.merkez(false), acik = await w.merkez(true);
    const ana = await w.istasyon(kapali.id); await w.makine(ana.id);
    const iyi = await w.istasyon(acik.id); await w.makine(iyi.id);
    const makinesiz = await w.istasyon(acik.id);
    const vardiyasiz = await w.istasyon(acik.id, true); await w.kisi([vardiyasiz.id], null);
    const aday = (id: number, sure: number | null = 2): Partial<AdimGirdisi> => ({ adaylar: [{ kaynak: { tur: 'istasyon', id }, ayarSuresiDk: 0, birimSureDk: sure }] });
    const isler: Record<string, number> = {};
    for (const [ad, x] of Object.entries({ iyi: aday(iyi.id), makinesiz: aday(makinesiz.id), vardiyasiz: aday(vardiyasiz.id) })) isler[ad] = await w.is({ tur: 'istasyon', id: ana.id }, x);
    isler.anaAcik = await w.is({ tur: 'istasyon', id: iyi.id }, aday(ana.id));
    const n = await w.oku();
    const kapaliNedeni = { kod: 'is-merkezi-kapali', metin: `${kapali.ad} iş merkezinde açık vardiya yok.`, hedef: { tur: 'is-merkezi', id: kapali.id, ad: kapali.ad } };
    for (const ad of ['makinesiz', 'vardiyasiz']) assert.deepEqual(n(isler[ad]!), dortYerde(kapaliNedeni), ad);
    assert.deepEqual(n(isler.anaAcik!), YERLESIR);
    // Motor önerisi işi ana istasyonunun tezgâhında bekletir ve bunu söyler; adımın kendisinde eksik yoktur, alternatifiyle dizilebilir.
    assert.deepEqual(n(isler.iyi!), { ...YERLESIR, motor: kapaliNedeni, liste: kapaliNedeni });
  });

  test('T16: iş merkezi kısıtlı kullanıcı göremediği kaynağın, kişinin, merkezin adını ve sayısını hiçbir okumada görmez; yetkisize 403', async () => {
    const acik = await w.merkez(true), gizli = await w.merkez(false), gizliAcik = await w.merkez(true);
    const gorunen = await w.istasyon(acik.id, true), k = await w.kisi([gorunen.id], null);
    await w.sahip().sorgu('INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE, 100)', [gorunen.id, k.id]);
    const gi = await w.istasyon(gizli.id), gt = await w.makine(gi.id);
    const ge = await w.istasyon(gizliAcik.id, true), gk = await w.kisi([ge.id], null), gb = await w.kisi([ge.id], 'baska'), gp = await w.makine((await w.istasyon(gizliAcik.id)).id);
    const isler = [await w.is({ tur: 'istasyon', id: gi.id }), await w.is({ tur: 'makine', id: gt.id }), await w.is({ tur: 'istasyon', id: ge.id }), await w.is({ tur: 'makine', id: gp.id })];
    await w.sahip().sorgu('UPDATE makine SET aktif = false WHERE id = $1', [gp.id]);
    const benim = await w.is({ tur: 'istasyon', id: gorunen.id });
    const planlama2 = await w.id("SELECT id FROM kisi WHERE ad = 'Deneme planlama2'");
    await w.sahip().sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [planlama2, acik.id]);
    try {
      const n = await w.oku(o.c.planlama2);
      const YETKI = { kod: 'yetki-disi', metin: 'Adımın kaynakları görebildiğiniz kaynaklar dışında.', hedef: null };
      for (const i of isler) assert.deepEqual(n(i), dortYerde(YETKI));
      assert.deepEqual(n(benim).yeni, { kod: 'kisi-vardiyasiz', metin: `${gorunen.ad} istasyonundaki yetkin kişinin vardiyası seçilmedi.`, hedef: { tur: 'kisi', id: k.id, ad: k.ad } });
      const govde = JSON.stringify([
        await o.tamam(o.c.planlama2, 'GET', '/plan/adim-nedenleri'), (await o.tamam<MotorYerlesimiCevabi>(o.c.planlama2, 'GET', '/plan/motor-yerlesimi')).yerlesmeyen,
        (await o.planOku(undefined, o.c.planlama2)).yerlesmemis.map((x) => [x.neden, x.hedef]), (await o.tamam<PlanlanabilirlikCevabi>(o.c.planlama2, 'GET', '/plan/planlanabilirlik')).emirler.flatMap((e) => e.adimlar.map((a) => a.kontroller)),
      ]);
      for (const ad of [gizli, gizliAcik, gt, gk, gb, gp].map((g) => g.ad)) assert.ok(!govde.includes(`${ad} `) && !govde.includes(`"${ad}"`), ad);
    } finally { await w.sahip().sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = $1', [planlama2]); }
    assert.equal((await o.istek(o.c.operator, 'GET', '/plan/adim-nedenleri')).statusCode, 403);
  });

  // K16: rastgele atölyelerde kendi nedeni olan adımı motor yerleştirmez, yerleştirdiği adımın kendi nedeni yoktur. Tek istisna adıyla
  // yazılmış, çalışacak yeri ya da vardiyası olmayan kişidir: motor ona yer önerir, canlı plan kabul etmez (K10).
  test('T19: 40 rastgele atölye: neden ile motorun yerleştirmesi çelişmez, dört okuma aynı nedeni verir', async () => {
    let x = 20_261_229;
    const rast = (n: number) => { x = (x * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((x / 2_147_483_648) * n); };
    const sec = <T>(...l: T[]): T => l[rast(l.length)]!;
    const isler: { is: number; tanim: string; calisamayanKisi: boolean }[] = [];
    for (let i = 0; i < 40; i += 1) {
      const merkezler = [await w.merkez(rast(3) > 0), await w.merkez(true)];
      const yerler: { id: number; tanim: string; kaynaklar: { tur: 'makine' | 'kisi'; id: number; v: Vardiya | undefined }[] }[] = [];
      for (const m of [merkezler[0]!, sec(...merkezler)]) {
        const insanli = rast(2) === 0, ist = await w.istasyon(m.id, insanli);
        const y: (typeof yerler)[number] = { id: ist.id, tanim: `${insanli ? 'el' : 'makine'}@${m.ad}`, kaynaklar: [] };
        for (let k = rast(3); k > 0; k -= 1) {
          const aktif = rast(4) > 0, v = sec<Vardiya>('merkezde', 'merkezde', 'baska', null);
          y.kaynaklar.push(insanli ? { tur: 'kisi', id: (await w.kisi([ist.id], v, aktif)).id, v } : { tur: 'makine', id: (await w.makine(ist.id, aktif)).id, v: undefined });
          y.tanim += ` ${insanli ? String(v) : ''}${aktif ? '+' : '-'}`;
        }
        if (rast(8) === 0) { await w.sahip().sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [ist.id]); y.tanim += ' pasif'; }
        yerler.push(y);
      }
      const [ana, oteki] = yerler as [(typeof yerler)[number], (typeof yerler)[number]];
      const tek = ana.kaynaklar.length > 0 && rast(3) === 0 ? sec(...ana.kaynaklar) : null;
      const alternatif = tek === null && rast(3) === 0;
      let id: number;
      try {
        id = await w.is(tek === null ? { tur: 'istasyon', id: ana.id } : { tur: tek.tur, id: tek.id }, alternatif ? { adaylar: [{ kaynak: { tur: 'istasyon', id: oteki.id }, ayarSuresiDk: 0, birimSureDk: 2 }] } : {});
      } catch { continue; } // Rota onayı pasif kaynağı kabul etmez.
      const suresiz = rast(8) === 0;
      if (suresiz) await w.suresiz(id);
      isler.push({ is: id, calisamayanKisi: tek?.tur === 'kisi' && (tek.v === null || ana.tanim.endsWith('pasif')), tanim: `${ana.tanim}${tek === null ? '' : ` seçili ${tek.tur}`}${alternatif ? ` | ${oteki.tanim}` : ''}${suresiz ? ' süresiz' : ''}` });
    }
    const n = await w.oku();
    const hatalar: string[] = [];
    let nedenli = 0;
    for (const { is, tanim, calisamayanKisi } of isler) {
      const c = n(is), yaz = (h: string) => hatalar.push(`${h}: ${tanim}\n  ${JSON.stringify(c)}`);
      if (c.yeni !== null) {
        nedenli += 1;
        if (c.motor === null && !calisamayanKisi) yaz('nedeni var ama motor yerleştirdi');
        if (JSON.stringify(c.plan) !== JSON.stringify(c.yeni)) yaz('canlı plan ayrı neden yazıyor');
        if (c.motor !== null && JSON.stringify(c.motor) !== JSON.stringify(c.yeni)) yaz('motor yerleşimi ayrı neden yazıyor');
      } else if (c.motor !== null && !tanim.includes('|')) yaz('motor yerleştirmedi ama kendi nedeni yok');
      if (JSON.stringify(c.motor) !== JSON.stringify(c.liste)) yaz('liste motordan ayrı');
      if (c.motor?.kod === 'malzeme' || c.motor?.kod === 'bilinmiyor') yaz('yanlış neden');
    }
    assert.deepEqual(hatalar, []);
    assert.ok(isler.length >= 30 && nedenli >= 10 && nedenli < isler.length, `${String(isler.length)} iş, ${String(nedenli)} nedenli`);
  });
});
