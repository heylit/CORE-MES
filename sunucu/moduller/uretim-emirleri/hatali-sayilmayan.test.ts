import assert from 'node:assert/strict';
import { describe, test as kos } from 'node:test';
import { hataliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { HataliKarari, HataliKaydi, HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, smartesHataliKaydi, uretimEmriAc } from './disari.ts';
import { hataliOrtami } from './hatali-ortak.test.ts';
import { hataliKarariVer, hataliKayitlari } from './hatali-parca.ts';
import { hataliSayilmayanDagit, hataliSayilmayanPayi } from './kurallar.ts';

// 4988: önceki operasyonda sayılmamış parça hatalı ayrılırken neden yazılır; kalite ve bitiş uyarısı görür. Rota: OP 10, OP 20, OP 30 (paralel).
const NEDEN = 'ORN sayım vardiya sonunda girilecek';

// Grup, yavaş makinede süre sınırına dayanmasın diye iki veritabanına bölünür; denemeler sırayla paylaşılır.
for (const bolum of [0, 1]) describe(`uretim-emirleri: önceki operasyonda sayılmamış hatalı, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  let sira = 0;
  const test = (ad: string, is: () => Promise<void>): void => { if (sira++ % 2 === bolum) void kos(ad, is); };
  const { adim, hatali, istasyon, istek, kim, o, op, projeId, rev, tx, urunNo, yonetici } = hataliOrtami(`uretim_hatali_sayilmayan_${bolum}`);
  interface Is { id: number; ie: number[] }
  const say = (e: Is, sira: number, adet: number) => tx((db) => emirSayim(db, op(), e.id, { tur: 'saglam', adet }, { isEmriId: e.ie[sira - 1]! }));
  const bitir = (e: Is, sira: number) => tx((db) => emirBitir(db, op(), e.id, undefined, undefined, e.ie[sira - 1]!));
  const bekle = (opNo: number) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null });
  const op30Baslat = (e: Is) => tx((db) => emirBaslat(db, op(), e.id, undefined, undefined, e.ie[2]!));
  // OP 10 biter, OP 20 ve OP 30 aynı anda çalışır; OP 20'nin sağlamı op20 olur.
  async function kur(adet: number, op20: number, g: { bagimsiz?: true; ikiOncul?: true; op30Bekler?: true } = {}): Promise<Is> {
    const m = [(await istasyon()).makine, (await istasyon()).makine, (await istasyon()).makine];
    const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo(), adet, teslim: null, kaynakRotaRevizyonId: rev(), projeId: projeId(),
      isEmirleri: m.map((x, i) => adim(i + 1, x, {
        ...(i !== 2 ? {} : g.bagimsiz ? { bagimlilik: 'bagimsiz' } : { bagimlilik: 'akisli', devirAdedi: 1 }),
        ...(g.ikiOncul ? { onculler: [[], [bekle(10)], [bekle(10), { opNo: 20, tur: 'akisli' as const, devirAdedi: 1 }]][i]! } : {}),
      })),
    }));
    const e = { id: r.uretimEmriId, ie: r.isEmriIdleri };
    await tx((db) => emirBaslat(db, op(), e.id));
    await say(e, 1, 1);
    await tx((db) => kararliSayimiSonuclandir(db, yonetici().id, e.id, 'onay'));
    await say(e, 1, adet - 1);
    await bitir(e, 1);
    await tx((db) => emirBaslat(db, op(), e.id, undefined, undefined, e.ie[1]!));
    await say(e, 2, 1);
    if (g.op30Bekler !== true) await op30Baslat(e);
    if (op20 !== 1) await say(e, 2, op20 - 1);
    return e;
  }
  const ayir = (e: Is, adet: number, ek: Partial<HataliKaydi> = {}, sira = 3) => istek<{ kayitId: number; mesaj?: string; ayrinti?: Record<string, unknown> }>(
    'operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'HI-TK', adet, isEmriId: e.ie[sira - 1], ...ek });
  const nedenli = async (e: Is, adet: number): Promise<number> => (await hatali(e.id, adet, { isEmriId: e.ie[2], sayilmayanNedeni: NEDEN })).kayitId;
  const satir = async (id: number) => o().sahip.tek<{ a: number | null; n: string | null }>('SELECT sayilmayan_adet AS a, sayilmayan_nedeni AS n FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [id]);
  const izler = (e: Is) => o().sahip.sorgu<{ kural: string; gerekce: string; ayrinti: string }>('SELECT kural, gerekce, ayrinti FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 ORDER BY id', [e.id]);
  const sayilar = async (e: Is) => (await o().sahip.tek<{ kol: number; kayit: number; sayim: number; iz: number }>(
    `SELECT (SELECT count(*)::int FROM uretim_emri WHERE ust_emir_id = $1) AS kol, (SELECT count(*)::int FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1) AS kayit,
            (SELECT count(*)::int FROM uretim_sayimi WHERE emir_id = $1) AS sayim, (SELECT count(*)::int FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1) AS iz`, [e.id]))!;
  const liste = async (e: Is): Promise<[number, HataliKaydiOzeti['sayilmayan']][]> => {
    const c = await istek('planlama_proje', 'GET', `/hatali-parcalar?emirId=${String(e.id)}`);
    return hataliListeCevabi.parse(c.govde).kayitlar.map((k) => [k.id, k.sayilmayan] as [number, HataliKaydiOzeti['sayilmayan']]).sort((a, b) => a[0] - b[0]);
  };
  const uyari = (adet: number, neden: string | null = NEDEN, nedenYok: 'smartes' | 'eski' | null = null) => ({ adet, opNo: 20, gelmedi: false, neden, nedenYok });

  test('K1, K2, K3, K4, K20: nedensiz ayırma operasyonu ve adedi söyleyerek reddedilir, hiçbir şey yazmaz; nedenle kayda ve deftere yazılır', async () => {
    const e = await kur(4, 0);
    const once = await sayilar(e);
    const c = await ayir(e, 2);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /^OP 20 sayımında yok: 2 adet\. Ayırmak için nedenini yazın/);
    assert.deepEqual(c.govde.ayrinti, { neden: 'onceki-operasyonda-sayilmadi', adet: 2, opNo: 20, gelmedi: false });
    assert.deepEqual(await sayilar(e), once);
    const id = await nedenli(e, 2);
    assert.deepEqual(await satir(id), { a: 2, n: NEDEN });
    assert.deepEqual(await izler(e), [{ kural: 'hedef-asimi', gerekce: NEDEN, ayrinti: 'OP 30 hatalı ayırma. OP 20 sayımında yok: 2 adet.' }]);
    assert.deepEqual(await liste(e), [[id, uyari(2)]]);

    const b = await kur(4, 1);
    assert.equal((await ayir(b, 2)).govde.ayrinti?.adet, 1, 'OP 20 sayılan kadarı sorulmaz');
    const d = await kur(4, 2);
    const s = await ayir(d, 2);
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    assert.deepEqual([await satir(s.govde.kayitId), await izler(d), await liste(d)], [{ a: 0, n: null }, [], [[s.govde.kayitId, null]]]);
  });

  test('K5, K11, K12: bugünkü retler nedenden önce gelir', async () => {
    const e = await kur(4, 4);
    await say(e, 3, 3);
    const c = await ayir(e, 2);
    assert.deepEqual([c.durum, c.govde.ayrinti?.neden], [400, undefined], JSON.stringify(c.govde));
    const b = await kur(4, 0);
    const h = await ayir(b, 4);
    assert.equal(h.durum, 409);
    assert.doesNotMatch(h.govde.mesaj ?? '', /nedenini yazın/);
    const d = await kur(4, 0);
    await bitir(d, 2);
    const k12 = await ayir(d, 2);
    assert.deepEqual([k12.durum >= 400, k12.govde.ayrinti?.neden], [true, undefined], JSON.stringify(k12.govde));
  });

  test('K6, K7: her kayıt yalnız kendi payını sorar; önce sayılıp sonra hatalı çıkan parça sormaz', async () => {
    const e = await kur(6, 0);
    await nedenli(e, 2);
    assert.equal((await ayir(e, 1)).govde.ayrinti?.adet, 1);
    const b = await kur(6, 0);
    await say(b, 3, 2);
    const s = await ayir(b, 1, { saglamdan: true });
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    assert.deepEqual(await satir(s.govde.kayitId), { a: 0, n: null });
    assert.equal((await ayir(b, 1)).govde.ayrinti?.adet, 1, 'yalnız bu kaydın payı');
  });

  test('K8, K9: önceki operasyona bağlı olmayan ve ilk operasyonda sorulmaz', async () => {
    const e = await kur(4, 1, { bagimsiz: true });
    const c = await ayir(e, 2);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const m = [(await istasyon()).makine, (await istasyon()).makine];
    const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo(), adet: 4, teslim: null, kaynakRotaRevizyonId: rev(), projeId: projeId(), isEmirleri: m.map((x, i) => adim(i + 1, x)),
    }));
    const ilk = { id: r.uretimEmriId, ie: r.isEmriIdleri };
    await tx((db) => emirBaslat(db, op(), ilk.id));
    assert.equal((await ayir(ilk, 2, {}, 1)).durum, 200);
  });

  test('K14, K15: OP 20 sonradan sayılınca uyarı kalkar, neden kayıtta kalır; açık kalan son kayıtta görünür', async () => {
    const e = await kur(5, 0);
    const [k1, k2] = [await nedenli(e, 2), await nedenli(e, 2)];
    assert.deepEqual(await liste(e), [[k1, uyari(2)], [k2, uyari(2)]]);
    await say(e, 2, 2);
    assert.deepEqual(await liste(e), [[k1, null], [k2, uyari(2)]]);
    await say(e, 2, 1);
    assert.deepEqual(await liste(e), [[k1, null], [k2, uyari(1)]]);
    await say(e, 2, 1);
    assert.deepEqual([await liste(e), await satir(k1)], [[[k1, null], [k2, null]], { a: 2, n: NEDEN }]);
  });

  test('K15b, K28: aşım sağlam sayımdan ya da sonradan düşürülen sayımdan geliyorsa hatalı kaydında uyarı yok', async () => {
    const e = await kur(6, 2);
    const s = await ayir(e, 2);
    assert.equal(s.durum, 200);
    await say(e, 3, 2);
    assert.deepEqual(await liste(e), [[s.govde.kayitId, null]]);
    const b = await kur(6, 2);
    const t = await ayir(b, 2);
    await say(b, 2, -2);
    assert.deepEqual(await liste(b), [[t.govde.kayitId, null]]);
  });

  test('K13, K17: beş karar da verilir, uyarı karardan sonra da görünür; iptal edilen kayıtta uyarı ve bitiş uyarısı yok', async () => {
    for (const karar of ['rework', 'hurda', 'red', 'kabul', 'sartli_kabul'] as const satisfies readonly HataliKarari[]) {
      const e = await kur(4, 0);
      const id = await nedenli(e, 2);
      const { kayit } = await tx((db) => hataliKarariVer(db, yonetici(), id, { karar, not: 'ORN not', ncrKimlik: null }));
      assert.deepEqual(kayit.sayilmayan, uyari(2), karar);
    }
    const e = await kur(4, 0);
    const id = await nedenli(e, 2);
    assert.equal((await istek('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali-kayitlari/${String(id)}/iptal`)).durum, 200);
    assert.deepEqual([await liste(e), (await bitir(e, 2)).uyari], [[], null]);
    // İptal edilenin payı ötekinden düşmez: açık kalan iki adet ilk kaydındır.
    const b = await kur(5, 0);
    const [k1, k2] = [await nedenli(b, 2), await nedenli(b, 2)];
    assert.equal((await istek('operator', 'POST', `/uretim-emirleri/${String(b.id)}/hatali-kayitlari/${String(k2)}/iptal`)).durum, 200);
    assert.deepEqual(await liste(b), [[k1, uyari(2)]]);
  });

  test('K16, K25: OP 20 biterken ve emir biterken OP 30 hatalısının sayılmadığı yazılır; sağlam için bugünkü uyarı ikilenmez', async () => {
    const e = await kur(4, 0);
    await nedenli(e, 2);
    await say(e, 3, 1);
    assert.equal((await bitir(e, 2)).uyari, "OP 30'de bu adımdan 1 fazla parça sayıldı; eksi 1 kaldı. OP 30 hatalı ayırdı, OP 20 sayımında yok: 2 adet.");
    assert.equal((await bitir(e, 3)).uyari, '1 parça bitti. 2 parça kalite kararı bekliyor; gelirse bu adım devam eder. Emir eksi bakiyeyle bitti: OP 30 için OP 20 sayımında yok: 3 adet.');
    const b = await kur(4, 2);
    assert.equal((await ayir(b, 2)).durum, 200);
    assert.equal((await bitir(b, 2)).uyari, null);
  });

  test('K23: bu bilgiden önceki kayıtta açık aşım hesaplanır, neden yazılmamış görünür', async () => {
    const e = await kur(4, 0);
    const id = await nedenli(e, 2);
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi DISABLE TRIGGER USER');
    try {
      await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET sayilmayan_adet = NULL, sayilmayan_nedeni = NULL WHERE id = $1', [id]);
    } finally { await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi ENABLE TRIGGER USER'); }
    assert.deepEqual(await liste(e), [[id, uyari(2, null, 'eski')]]);
  });

  test("K24b: SmartES'ten gelen hatalıda neden sorulmaz; sayılmayan adet yazılır ve kalite SmartES'ten geldiğini görür", async () => {
    const e = await kur(4, 0);
    const c = await tx((db) => smartesHataliKaydi(db, yonetici().id, e.id, { isEmriId: e.ie[2]!, hurdaNedeniKodu: 'HI-TK', adet: 2, aciklama: null }, 1));
    assert.deepEqual([await satir(c.kayitId), await izler(e), await liste(e)], [{ a: 2, n: null }, [], [[c.kayitId, uyari(2, null, 'smartes')]]]);
  });

  test('K26: kısa ve boş neden reddedilir; gerekmeyen neden yazılmaz', async () => {
    const e = await kur(4, 2);
    for (const n of ['ORN kısa', '            ']) assert.equal((await ayir(e, 3, { sayilmayanNedeni: n })).durum, 400);
    const c = await ayir(e, 2, { sayilmayanNedeni: NEDEN });
    assert.equal(c.durum, 200);
    assert.deepEqual([await satir(c.govde.kayitId), await izler(e)], [{ a: 0, n: null }, []]);
  });

  test('K21: OP 20 sayımı ile hatalı aynı anda: aşım varken nedensiz kayıt oluşmaz', async () => {
    for (let n = 0; n < 4; n += 1) {
      const e = await kur(4, 0);
      const [, h] = await Promise.all([say(e, 2, 2), ayir(e, 2)]);
      if (h.durum === 200) assert.deepEqual([await satir(h.govde.kayitId), await liste(e)], [{ a: 0, n: null }, [[h.govde.kayitId, null]]]);
      else assert.deepEqual([h.durum, h.govde.ayrinti?.adet, (await sayilar(e)).kayit], [409, 2, 0]);
    }
  });

  test('K29: önceki operasyon ilk parça kararı bekliyorsa "gelmedi" denir', async () => {
    const e = await kur(4, 0);
    await o().sahip.sorgu(
      "INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id) SELECT $1, $2, istasyon_id, 'karar_bekliyor', 1, false, now(), id FROM uretim_emirleri_is_emri WHERE id = $3", [e.id, op().id, e.ie[1]]);
    const c = await ayir(e, 2);
    assert.match(c.govde.mesaj ?? '', /^OP 20 adımından gelmedi: 2 adet/);
  });

  test('K29: önceki operasyon fasonsa "gelmedi" denir; iki önceki operasyonda en az vereni yazar', async () => {
    const e = await kur(4, 0);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, fason_firmasiz = true WHERE id = $1', [e.ie[1]]);
    assert.match((await ayir(e, 2)).govde.mesaj ?? '', /^OP 20 adımından gelmedi: 2 adet/);
    const b = await kur(4, 1, { ikiOncul: true });
    assert.deepEqual((await ayir(b, 2)).govde.ayrinti, { neden: 'onceki-operasyonda-sayilmadi', adet: 1, opNo: 20, gelmedi: false });
  });

  test('K29: önceki operasyon ek adımsa ya da giriş kalite kontrolüyse "gelmedi" denir', async () => {
    const ek = await kur(4, 0);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET tur = 'ek', ek_aciklama = 'ORN ek adım' WHERE id = $1", [ek.ie[1]]);
    assert.match((await ayir(ek, 2)).govde.mesaj ?? '', /^OP 20 adımından gelmedi: 2 adet/);
    const gkk = await kur(4, 0);
    const tip = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK' AND grup = 'KAL'"))
      ?? (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('GKK', 'Giriş kalite kontrol', 'KAL') RETURNING id"))!;
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET kontrol_disi = true, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, operasyon_tipi_id = $2 WHERE id = $1', [gkk.ie[1], tip.id]);
    assert.match((await ayir(gkk, 2)).govde.mesaj ?? '', /^OP 20 adımından gelmedi: 2 adet/);
  });

  test('K19: OP 20 kolundan katılan sağlam sayılmış kabul edilir; yalnız fazlası sorulur', async () => {
    const e = await kur(6, 1, { op30Bekler: true });
    const h = await ayir(e, 2, {}, 2);
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await op30Baslat(e);
    assert.equal((await ayir(e, 3)).govde.ayrinti?.adet, 2, 'kol karar beklerken parça gelmemiştir');
    await tx((db) => hataliKarariVer(db, yonetici(), h.govde.kayitId, { karar: 'kabul', not: null, ncrKimlik: null }));
    const c = await ayir(e, 3);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await satir(c.govde.kayitId), { a: 0, n: null });
    assert.equal((await ayir(e, 1)).govde.ayrinti?.adet, 1);
  });

  test('K30: listenin sorgu sayısı kayıt sayısıyla artmaz', async () => {
    const olc = async (): Promise<[number, number]> => tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, { get: (h, ad) => (ad === 'sorgu' || ad === 'tek'
        ? (...a: Parameters<typeof db.sorgu>) => { n += 1; return Reflect.apply(Reflect.get(h, ad) as typeof db.sorgu, h, a); } : Reflect.get(h, ad)) });
      return [(await hataliKayitlari(sayan, { acik: true, emirId: null })).filter((k) => k.sayilmayan != null).length, n];
    });
    const [uyarili, once] = await olc();
    for (let n = 0; n < 5; n += 1) await nedenli(await kur(4, 0), 1);
    const [sonraUyarili, sonra] = await olc();
    assert.deepEqual([sonraUyarili - uyarili, sonra], [5, once]);
  });

  // 4877 ile: bölünen kaydın payı da bölünür; payların ve açık adedin toplamı değişmez.
  const bol = async (id: number, adet: number, beklenenAdet: number): Promise<number> =>
    (await tx((db) => hataliKarariVer(db, yonetici(), id, { karar: 'hurda', not: 'ORN not', ncrKimlik: null, adet, beklenenAdet }))).kayit.id;
  const acik = async (e: Is): Promise<number> => (await liste(e)).reduce((t, [, u]) => t + (u?.adet ?? 0), 0);

  test('4877: bölünen kayıtta pay kalana sığdığı kadar kalır, artanı nedeniyle ayrılana geçer', async () => {
    for (const [op20, ayrilan, kalanPay, ayrilanPay] of [[0, 2, 3, 2], [2, 3, 2, 1], [2, 1, 3, 0]] as const) {
      const e = await kur(6, op20);
      const id = await nedenli(e, 5);
      const once = await acik(e);
      const yeni = await bol(id, ayrilan, 5);
      const ad = `OP 20 ${String(op20)}, ayrılan ${String(ayrilan)}`;
      assert.deepEqual(await satir(id), { a: kalanPay, n: NEDEN }, ad);
      assert.deepEqual(await satir(yeni), { a: ayrilanPay, n: ayrilanPay > 0 ? NEDEN : null }, ad);
      assert.deepEqual([once, await acik(e)], [5 - op20, 5 - op20], ad);
    }
  });

  test('4877: art arda iki bölmede payların ve açık adedin toplamı korunur; OP 20 sonradan sayılınca uyarı kalkar', async () => {
    const e = await kur(6, 1);
    const id = await nedenli(e, 5);
    const ilk = await bol(id, 2, 5);
    const ikinci = await bol(id, 2, 3);
    assert.deepEqual([await satir(id), await satir(ilk), await satir(ikinci)], [{ a: 1, n: NEDEN }, { a: 1, n: NEDEN }, { a: 2, n: NEDEN }]);
    assert.equal(await acik(e), 4);
    await say(e, 2, 4);
    assert.equal(await acik(e), 0);
  });

  test('4877: önceki kaydın bölünmesi uyarıyı sonraki kayıttan almaz', async () => {
    const e = await kur(7, 0);
    const [k1, k2] = [await nedenli(e, 3), await nedenli(e, 2)];
    await say(e, 2, 3);
    assert.deepEqual(await liste(e), [[k1, null], [k2, uyari(2)]]);
    const yeni = await bol(k1, 2, 3);
    assert.deepEqual(await liste(e), [[k1, null], [k2, uyari(2)], [yeni, null]]);
  });

  test('4877: payı bilinmeyen eski kayıt bölününce iki yarısı da bilinmez kalır, açık adet eksilmez', async () => {
    const e = await kur(6, 0);
    const id = await nedenli(e, 5);
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi DISABLE TRIGGER USER');
    try {
      await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET sayilmayan_adet = NULL, sayilmayan_nedeni = NULL WHERE id = $1', [id]);
    } finally { await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi ENABLE TRIGGER USER'); }
    const yeni = await bol(id, 2, 5);
    assert.deepEqual([await satir(id), await satir(yeni)], [{ a: null, n: null }, { a: null, n: null }]);
    assert.deepEqual(await liste(e), [[id, uyari(3, null, 'eski')], [yeni, uyari(2, null, 'eski')]]);
  });

  test('4877: veritabanı bölmede payı yalnız kalan adede sığdığı kadar indirir, nedeni ve öteki dallarda payı değiştirmez', async () => {
    const e = await kur(6, 2);
    const id = await nedenli(e, 5);
    const yaz = (set: string, ek: unknown[] = []) => o().sahip.sorgu(`UPDATE uretim_emirleri_hatali_kaydi SET ${set} WHERE id = $1`, [id, ...ek]);
    const BOL = 'ilk_adet = 5, adet = 2';
    for (const set of [`${BOL}, sayilmayan_adet = 1`, `${BOL}, sayilmayan_adet = NULL, sayilmayan_nedeni = NULL`, `${BOL}, sayilmayan_adet = 2, sayilmayan_nedeni = 'ORN başka neden'`, 'ilk_adet = 5, adet = 4, sayilmayan_adet = 2']) {
      await assert.rejects(yaz(set), /bölünerek azalır/, set);
    }
    for (const set of ['sayilmayan_adet = 2', "sayilmayan_nedeni = 'ORN başka neden'"]) {
      await assert.rejects(yaz(`iptal_kisi_id = $2, iptal_zamani = now(), ${set}`, [op().id]), /bir kez iptal edilir/, set);
      await assert.rejects(yaz(`karar = 'red', karar_kisi_id = $2, karar_zamani = now(), rework_is_emri_id = NULL, tekrar_is_emri_id = NULL, ${set}`, [op().id]), /bir kez karar yazılır/, set);
    }
    assert.deepEqual(await satir(id), { a: 3, n: NEDEN });
  });

  test('göç: sayılmayan adet hatalı adedi aşamaz, nedeni adetsiz yazılamaz, yazılan pay sonradan değişmez', async () => {
    const e = await kur(4, 0);
    const id = await nedenli(e, 2);
    const kopya = (adet: string, neden: string) => o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id, zaman, sayilmayan_adet, sayilmayan_nedeni)
       SELECT uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id, zaman, ${adet}, ${neden} FROM uretim_emirleri_hatali_kaydi WHERE id = $1`, [id]);
    await assert.rejects(kopya('3', 'NULL'), /hatali_kaydi_sayilmayan/);
    await assert.rejects(kopya('0', "'ORN neden'"), /hatali_kaydi_sayilmayan_nedeni/);
    await assert.rejects(kopya('NULL', "'ORN neden'"), /hatali_kaydi_sayilmayan_nedeni/);
    await assert.rejects(o().sahip.sorgu(
      "UPDATE uretim_emirleri_hatali_kaydi SET karar = 'red', karar_kisi_id = $2, karar_zamani = now(), rework_is_emri_id = NULL, tekrar_is_emri_id = NULL, sayilmayan_adet = 1 WHERE id = $1", [id, op().id]), /yalnız kararsız/);
  });
});

describe('uretim-emirleri: sayılmayan hatalı payı (saf)', () => {
  kos('A2: kaydın payı kayıttan sonraki aşımla önceki aşımın farkıdır', () => {
    const pay = (giren: number | null, tuketim: number, adet: number, sayimdan = false): number => hataliSayilmayanPayi({ giren, tuketim, adet, sayimdan });
    assert.deepEqual([pay(0, 0, 2), pay(2, 0, 2), pay(1, 0, 2), pay(0, 2, 1), pay(0, 2, 1, true), pay(null, 0, 2), pay(5, 3, 3)], [2, 0, 1, 1, 0, 0, 1]);
  });
  kos('açık aşım son kayıttan geriye dağıtılır, kayıt payını aşmaz', () => {
    const k = (id: number, adet: number, sayilmayan: number | null, kok = id) => ({ id, kok, adet, sayilmayan });
    assert.deepEqual([...hataliSayilmayanDagit(3, [k(1, 2, 2), k(2, 2, 2)])], [[2, 2], [1, 1]]);
    assert.deepEqual([...hataliSayilmayanDagit(5, [k(1, 2, null), k(2, 3, 0), k(3, 2, 1)])], [[3, 1], [1, 2]]);
    assert.deepEqual([...hataliSayilmayanDagit(0, [k(1, 2, 2)])], []);
    assert.deepEqual([...hataliSayilmayanDagit(3, [k(1, 1, 1), k(2, 2, 2), k(3, 2, 2, 1)])], [[2, 2], [3, 1]], 'bölünerek ayrılan, geldiği kaydın sırasındadır');
  });
});
