import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { adimliEmirCevabi, emirAyrintiCevabi, izlemeListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirBitir, emirIsaretleri, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hataliOrtami } from './hatali-ortak.test.ts';
import { hataliKarariVer } from './hatali-parca.ts';
import { emirKapat } from './kapanis.ts';
import { reworkAdimiYaz, rotaBekleyenEmirAc, rotasizEmirAc } from './is-emri-servis.ts';
import { ustEmirBul } from './sorgular.ts';

// Sıradaki adıma sağlam parça kalmayan emrin liste, emir sayfası ve planlama kaynağındaki işareti (5312 C). Liste hesabı topludur; emir
// ayrıntısındaki tek emirlik `hataliDurdu` ile aynı cevabı vermelidir.
describe('uretim-emirleri parça kalmadı işareti (5312; gerçek PostgreSQL)', () => {
  const { adim, hatali, ikinciAdimda, istasyon, istek, kim, o, op, projeId, rev, tx, urunNo, yonetici } = hataliOrtami('uretim_parca_kalmadi');
  const karar = (kayitId: number, k: 'kabul' | 'rework' | 'hurda' | 'red') => tx((db) => hataliKarariVer(db, yonetici(), kayitId, { karar: k, not: null, ncrKimlik: null }));
  const bekle = (opNo: number) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null });
  const surum = (id: number) => tx(async (db) => (await ustEmirBul(db, id))!.surum);

  // Üç okuma yolunun cevabı; `durdu` terminalin durdurma kuralıdır, işaret onunla birlikte doğar ve kalkar.
  async function hal(id: number): Promise<'hepsi' | 'dal' | null> {
    const l = await istek('planlama_proje', 'GET', '/uretim-emirleri?istasyonsuz=1');
    assert.equal(l.durum, 200, JSON.stringify(l.govde));
    const satir = izlemeListeCevabi.parse(l.govde).emirler.find((e) => e.id === id);
    const sayfa = emirAyrintiCevabi.parse((await istek('planlama_proje', 'GET', `/uretim-emirleri/${id}`)).govde).emir;
    const durdu = adimliEmirCevabi.parse((await istek('planlama_proje', 'GET', `/adimli-emirler/${id}`)).govde).emir.hataliDurdu;
    const isaret = (await tx((db) => emirIsaretleri(db, [id]))).get(id)?.parcaKalmadi ?? null;
    assert.ok(satir !== undefined, 'emir listede');
    assert.deepEqual([satir.parcaKalmadi, sayfa.parcaKalmadi, durdu], [isaret, isaret, isaret !== null]);
    return isaret;
  }

  for (const k of ['hurda', 'red'] as const) {
    test(`bütün parçası ${k} olan emir 'hepsi'; karar bekleyen ve kısmen hatalı emir işaretsiz`, async () => {
      const { id } = await ikinciAdimda(5, 0);
      const h = await hatali(id, 5);
      assert.equal(await hal(id), null, 'karar bekleyen parça bulunabilir');
      await karar(h.kayitId, k);
      assert.equal(await hal(id), 'hepsi');

      const kismi = await ikinciAdimda(5, 3);
      await karar((await hatali(kismi.id, 2)).kayitId, k);
      assert.equal(await hal(kismi.id), null, 'kalan 3 parça sürüyor');
    });
  }

  test('kendi rework adımında da hepsi hurda olan emir (5166)', async () => {
    const { id } = await ikinciAdimda(5, 0);
    await karar((await hatali(id, 5)).kayitId, 'rework');
    assert.equal(await hal(id), null, 'rework parçayı kurtarabilir');
    const rw = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur = 'rework' ORDER BY sira LIMIT 1", [id]))!.id;
    const tipId = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'HI-T'"))!.id;
    const neden = (await o().sahip.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HI-TK'"))!.id;
    const { makine } = await istasyon();
    await tx(async (db) => reworkAdimiYaz(db, kim('planlama_proje'), id, rw, {
      surum: await surum(id), ad: 'ORN rework', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '5', birimSureDk: '1', terminGun: null,
    }));
    await tx((db) => emirBaslat(db, op(), id, [makine], undefined, rw));
    await tx((db) => emirSayim(db, op(), id, { tur: 'hurda', adet: 5, hurdaNedeniId: neden }, { isEmriId: rw }));
    await tx((db) => emirBitir(db, op(), id, undefined, undefined, rw));
    assert.equal(await hal(id), 'hepsi');
  });

  test("dallı rota: bir dalı duran, öteki süren emir 'dal'; öteki dal da bitince yalnız birleşme bekler ve 'hepsi' olur", async () => {
    const m = [await istasyon(), await istasyon(), await istasyon(), await istasyon()];
    const adimlar: IsEmriGirdisi[] = [
      adim(1, m[0]!.makine, { dal: 'A', onculler: [] }), adim(2, m[1]!.makine, { dal: 'A', onculler: [bekle(10)] }),
      adim(3, m[2]!.makine, { dal: 'B', onculler: [] }), adim(4, m[3]!.makine, { onculler: [bekle(20), bekle(30)] }),
    ];
    const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), { malzemeNo: urunNo(), adet: 4, teslim: null, kaynakRotaRevizyonId: rev(), isEmirleri: adimlar, projeId: projeId() }));
    const [ie1, , ie3] = r.isEmriIdleri as [number, number, number, number];
    const id = r.uretimEmriId;
    await tx((db) => emirBaslat(db, op(), id, [m[0]!.makine], undefined, ie1));
    await karar((await hatali(id, 4, { isEmriId: ie1 })).kayitId, 'hurda');
    assert.equal(await hal(id), 'dal', 'B dalı hiç başlamadı');
    await tx((db) => emirBaslat(db, op(), id, [m[2]!.makine], undefined, ie3));
    assert.equal(await hal(id), 'dal', 'B dalı çalışıyor');
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }, { isEmriId: ie3 }));
    await tx((db) => kararliSayimiSonuclandir(db, yonetici().id, id, 'onay'));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 3 }, { isEmriId: ie3 }));
    await tx((db) => emirBitir(db, op(), id, undefined, undefined, ie3));
    assert.equal(await hal(id), 'hepsi', 'B dalının parçası var, ama birleşmeye A dalından parça gelmez');
  });

  test('iptal edilen ve kapatılan emirde işaret yok; hatalı kaydı durur', async () => {
    const [a, b] = [await ikinciAdimda(3, 0), await ikinciAdimda(3, 0)];
    for (const e of [a, b]) await karar((await hatali(e.id, 3)).kayitId, 'hurda');
    assert.deepEqual([await hal(a.id), await hal(b.id)], ['hepsi', 'hepsi']);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), istasyon_id = NULL WHERE id = $1", [a.id]);
    await tx(async (db) => emirKapat(db, yonetici(), b.id, (await ustEmirBul(db, b.id))!.surum));
    assert.deepEqual([...await tx((db) => emirIsaretleri(db, [a.id, b.id]))], []);
  });

  test('rota bekleyen emir işaretlenir; elle açılmış rotasız taslak işaretlenmez', async () => {
    const baslik = { malzemeNo: urunNo(), adet: 2, teslim: null, projeId: projeId() };
    const bekleyen = (await tx((db) => rotaBekleyenEmirAc(db, kim('planlama_proje'), baslik))).uretimEmriId;
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.rotasiz-emir', 'true', $1)", [yonetici().id]);
    const elle = (await tx((db) => rotasizEmirAc(db, kim('planlama_proje'), baslik))).uretimEmriId;
    assert.deepEqual([...await tx((db) => emirIsaretleri(db, [bekleyen, elle]))], [[bekleyen, { rotaBekliyor: true }]]);
  });

  test('okuma sayısı emir ve kol sayısıyla büyümez; hatalı kaydı olmayan emirde ek okuma yok', async () => {
    const say = (idler: readonly number[]): Promise<number> => tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, {
        get: (h, ad, al) => {
          const d = Reflect.get(h, ad, al) as unknown;
          return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        },
      });
      await emirIsaretleri(sayan as Db, idler);
      return n;
    });
    // Emrin kendisinde 3 hurda, kolunda 2 parça rework'te: kol parça getirebilir.
    const takim = async (): Promise<number> => {
      const { id } = await ikinciAdimda(5, 0);
      const [k, e] = [await hatali(id, 2), await hatali(id, 3)];
      assert.deepEqual([k.kolAcildi, e.kolAcildi], [true, false]);
      await karar(e.kayitId, 'hurda');
      await karar(k.kayitId, 'rework');
      return id;
    };
    const temiz = [(await ikinciAdimda(5, 1)).id, (await ikinciAdimda(5, 1)).id];
    const duran = await ikinciAdimda(2, 0);
    await karar((await hatali(duran.id, 2)).kayitId, 'hurda');
    const ilk = [await takim(), duran.id];
    const once = await say(ilk);
    const cok = [...ilk, ...temiz, await takim(), await takim(), await takim()];
    assert.equal(await say(cok), once);
    assert.equal(await say(temiz), 2, 'emirler ve hatalı kayıtları');
    assert.deepEqual([...await tx((db) => emirIsaretleri(db, cok))], [[duran.id, { parcaKalmadi: 'hepsi' }]]);
  });
});
