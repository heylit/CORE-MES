import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { ReworkOnerisi } from '#paylasilan/sozlesme/rework-onerisi.ts';
import type { AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirMalzemeIhtiyaci, emirlerinMalzemeIhtiyaci } from './disari.ts';
import { hataliOrtami } from './hatali-ortak.test.ts';
import { adimliAyrinti, adimliGorunum, planlanacakIsEmirleri } from './is-emri-servis.ts';
import { gizliAdimlar, isEmirleriGetir } from './sorgular.ts';

// 5453 M3: kalite kararı bekleyen parçanın rework ve tekrar adımı hiçbir ekranda ve planda görünmez; adet ve malzeme hesabı değişmez.
// İş emri kimlikleri yedi haneden başlatılır: cevabın içinde geçen kimlik adet ya da başka kimlikle karışmaz.
describe('kalite kararı bekleyen rework adımı görünmez (gerçek PostgreSQL)', () => {
  const { hatali, ikinciAdimda, istek, kisiEkle, o, projeId, tx } = hataliOrtami('uretim_gizli_adim');
  let tipId = 0;
  before(async () => {
    await kisiEkle('kalite', 'kalite');
    await kisiEkle('bakan', 'operator');
    await o().sahip.sorgu("INSERT INTO kisi_rolu (kisi_id, rol_id) SELECT k.id, r.id FROM kisi k, rol r WHERE k.kullanici_adi = 'bakan' AND r.kod = 'yonetici'");
    await o().sahip.sorgu("SELECT setval(pg_get_serial_sequence('uretim_emirleri_is_emri', 'id'), 7000000)");
    tipId = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'HI-T'"))!.id;
  });

  // Kök: hepsi hatalı, iş bölünmez. Kol: bir kısmı hatalı, X/1 açılır ve hatalı adım kolda yeniden yapılır.
  const kur = async (yol: 'kok' | 'kol') => {
    const e = await ikinciAdimda(10, yol === 'kok' ? 0 : 3);
    const malzeme = await tx((db) => emirMalzemeIhtiyaci(db, e.id));
    const h = await hatali(e.id, yol === 'kok' ? 10 : 2);
    const hedef = h.hedefEmir.id;
    assert.equal(hedef === e.id, yol === 'kok');
    const hepsi = (await tx((db) => isEmirleriGetir(db, [hedef]))).sort((a, b) => a.sira - b.sira);
    // Kalite kararı adımı görünür; ardındaki rework ile hatalı operasyonun tekrarı görünmez.
    const kalite = hepsi.findIndex((a) => a.ad === 'Kalite kararı');
    const [rework, tekrar] = hepsi.slice(kalite + 1, kalite + 3);
    return { ...e, ...h, hedef, malzeme, gizli: [rework!.id, tekrar!.id].sort((a, b) => a - b), hepsi };
  };
  const gorunum = async (emir: number): Promise<AdimliEmirAyrintisi['isEmirleri']> => {
    const c = await istek<{ emir: AdimliEmirAyrintisi }>('bakan', 'GET', `/adimli-emirler/${emir}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.emir.isEmirleri;
  };
  const gizliler = async (emir: number) => [...await tx((db) => gizliAdimlar(db, [emir]))].sort((a, b) => a - b);

  for (const yol of ['kok', 'kol'] as const) {
    test(`K1, K14, T5 (${yol}): görünmeyen adım hiçbir okumada geçmez, kalite adımı ve öteki adımlar durur`, async () => {
      const x = await kur(yol);
      assert.deepEqual(await gizliler(x.hedef), x.gizli);
      const [id, ist] = [x.hedef, (await o().sahip.sorgu<{ id: number; kod: string }>('SELECT id, kod FROM istasyon ORDER BY id'))];
      const yollar = [
        `/adimli-emirler/${id}`, `/markalama/emirler/${id}/operasyonlar`, '/adimli-emirler', `/adimli-emirler/${id}/refakat-karti`, `/adimli-emirler/hazirlik-ozeti?emirler=${id}`, `/adimli-emirler/${id}/adet-onizleme?adet=12`,
        '/adimli-emirler/elle-hareket/secenekler', `/hazirlik-matrisi?projeId=${projeId()}`, `/istasyonlar/acik-isler?idler=${ist.map((i) => i.id).join()}`,
        '/plan', '/plan/planlama-kaynagi', '/plan/planlanabilirlik', '/plan/planlama-calismasi', '/arkon/belgeler/pkgs', `/akis/emirler/${id}`, `/smartes/sayilar/${id}`, `/smartes/emir-durumlari?emir=${id}`,
        ...ist.map((i) => `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${i.id}`),
      ];
      for (const y of yollar) {
        const c = await istek('bakan', 'GET', y);
        assert.equal(c.durum, 200, `${y} ${JSON.stringify(c.govde)}`);
        for (const g of x.gizli) assert.doesNotMatch(JSON.stringify(c.govde), new RegExp(`\\b${g}\\b`), y);
      }
      const mark = await istek<{ operasyonlar: { opNo: number }[] }>('bakan', 'GET', `/markalama/emirler/${id}/operasyonlar`);
      assert.equal(mark.govde.operasyonlar.length, x.hepsi.length - x.gizli.length, 'markalama işlem listesi');
      // İş açma penceresi kararı bekleyen kaydı adımının kimliğiyle taşır; adım listesinde o adım yoktur.
      const acma = await istek<{ rework: { adimlar: { isEmriId: number }[] } }>('bakan', 'GET', `/adimli-emirler/${id}/is-acma`);
      assert.deepEqual(acma.govde.rework.adimlar.map((a) => a.isEmriId).filter((a) => x.gizli.includes(a)), []);
      const plan = (await tx((db) => planlanacakIsEmirleri(db))).filter((i) => i.uretimEmriId === id).map((i) => i.id);
      assert.deepEqual(plan.filter((a) => x.gizli.includes(a)), []);
      assert.deepEqual((await gorunum(id)).map((i) => i.id), x.hepsi.map((a) => a.id).filter((a) => !x.gizli.includes(a)));
    });

    test(`K36, G3 (${yol}): görünen adımların adedi ve malzeme ihtiyacı değişmez`, async () => {
      const x = await kur(yol);
      const [tam, gorunen] = [await tx((db) => adimliAyrinti(db, x.hedef)), await tx((db) => adimliGorunum(db, x.hedef))];
      const ayni = (l: AdimliEmirAyrintisi['isEmirleri']) => l.map((i) => [i.opNo, i.eksik, i.saglamAdet, i.durum]);
      assert.deepEqual(ayni(gorunen.isEmirleri), ayni(tam.isEmirleri.filter((i) => !x.gizli.includes(i.id))));
      // Bir parça daha işlenmeyecek: hatalı ayırma, karardan önce de sonra da aileye yeni malzeme istetmez.
      const aile = yol === 'kok' ? [x.id] : [x.id, x.hedef];
      const toplam = async () => {
        const t = new Map<number, number>();
        for (const l of (await tx((db) => emirlerinMalzemeIhtiyaci(db, aile))).values()) for (const m of l ?? []) t.set(m.malzemeNo, (t.get(m.malzemeNo) ?? 0) + Number(m.brut));
        return t;
      };
      const ilk = new Map((x.malzeme ?? []).map((m) => [m.malzemeNo, Number(m.brut)]));
      assert.deepEqual(await toplam(), ilk);
    });

    test(`5656 (${yol}): görünmeyen adıma not yazılmaz ve notu okunmaz; görünen adıma yazılır`, async () => {
      const x = await kur(yol);
      const yol2 = (a: number) => `/adimli-emirler/${String(x.hedef)}/is-emirleri/${String(a)}/son-durum`;
      for (const g of x.gizli) {
        assert.equal((await istek('bakan', 'POST', yol2(g), { metin: 'ORN not', oncekiId: null })).durum, 404);
        assert.equal((await istek('bakan', 'GET', yol2(g))).durum, 404);
      }
      assert.equal((await istek('bakan', 'POST', yol2((await gorunum(x.hedef))[0]!.id), { metin: 'ORN not', oncekiId: null })).durum, 200);
      assert.deepEqual((await o().sahip.sorgu<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_adim_son_durum WHERE is_emri_id = ANY($1::int[])', [x.gizli]))[0]?.n, 0);
    });

    test(`K14 (${yol}): karar verilince adım görünür; hurda kararında iptal olan adım eskisi gibi kalır`, async () => {
      const x = await kur(yol);
      const c = await istek<{ oneri?: ReworkOnerisi }>('kalite', 'POST', `/kalite-merkezi/hatali/${x.kayitId}/karar`, { karar: 'rework', ncrKimlik: randomUUID(), ciddiyet: 'Minör', not: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await gizliler(x.hedef), x.gizli, 'öneri planlamayı beklerken adım görünmez');
      const s = await istek('planlama_proje', 'POST', `/rework-onerileri/${c.govde.oneri!.id}/onayla`, {
        surum: 1, adim: { ad: 'ORN rework', operasyonTipiId: tipId, kaynak: null, ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, aciklama: 'ORN' },
      });
      assert.equal(s.durum, 200, JSON.stringify(s.govde));
      assert.deepEqual(await gizliler(x.hedef), []);
      assert.deepEqual(x.gizli.filter((g) => !x.hepsi.some((a) => a.id === g)), []);
      const sonra = new Set((await gorunum(x.hedef)).map((i) => i.id));
      assert.ok(x.gizli.every((g) => sonra.has(g)));

      const y = await kur(yol);
      const h = await istek('kalite', 'POST', `/kalite-merkezi/hatali/${y.kayitId}/karar`, { karar: 'hurda', ncrKimlik: randomUUID(), ciddiyet: 'Minör', not: null });
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      assert.deepEqual(await gizliler(y.hedef), []);
    });
  }

  test('istasyon kapatma onayı kararı bekleyen adımı da sayar', async () => {
    const x = await kur('kol');
    const yerler = await o().sahip.sorgu<{ id: number; emir: string }>(
      'SELECT i.istasyon_id AS id, e.emir_no AS emir FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = ANY($1::int[]) AND i.istasyon_id IS NOT NULL', [x.gizli]);
    assert.ok(yerler.length > 0);
    for (const y of yerler) assert.ok(JSON.stringify((await istek('bakan', 'GET', `/istasyonlar/acik-isler?idler=${y.id}`)).govde).includes(y.emir));
  });

  test('5458 öncesinden başlamış, sayılmış ya da fasona gitmiş adım görünür kalır; yalnız başlamamış olan gizlenir', async () => {
    const x = await kur('kok');
    const [rework, tekrar] = x.gizli as [number, number];
    const kisi = (await o().sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'operator'"))!.id;
    await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, is_emri_id, tur, adet, kisi_id, istasyon_id) SELECT $1, $2, 'saglam', 1, $3, min(id) FROM istasyon", [x.hedef, tekrar, kisi]);
    assert.deepEqual(await gizliler(x.hedef), [rework]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [rework]);
    assert.deepEqual(await gizliler(x.hedef), []);
    assert.ok((await gorunum(x.hedef)).some((i) => i.id === tekrar));
  });
});
