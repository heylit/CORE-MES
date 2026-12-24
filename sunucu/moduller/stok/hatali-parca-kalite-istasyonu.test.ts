import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { adimUretimBilgileri, adimUretimBilgisi, hataliKarariVer, isEmriKaynagiYaz, planlanacakIsEmirleri } from '../uretim-emirleri/disari.ts';
import { stokMiktarlari } from './disari.ts';
import { adimStatusuCozucusuKaydet, rezerveKaldir, statuDegistir } from './servis.ts';
import { hataliParcaOrtami } from './hatali-parca-ortak.test.ts';
import type { Hata, HataliParcaOrtami } from './hatali-parca-ortak.test.ts';

type Kurulum = Awaited<ReturnType<HataliParcaOrtami['hazirla']>>;

describe('stok: hatalı parça dallı emirde ve kalite istasyonunda (gerçek PostgreSQL)', () => {
  const {
    kisiler, o, istek, istasyon, malKabul, terminal, yonetici, bitir, baslat, karar, hatali, bekleyenlereMakine, istasyonaVer, hazirla, sonuc, ayrilan, bol, dalliKur,
  } = hataliParcaOrtami();

  test('dallı emir: A dalının ilk adımında hatalı kol, rework, birleşme adımına katılır; iki hammadde de bir kez düşer', async () => {
    const { x, hm1, hm2, e, ie, adimBaslat, adimBitir } = await dalliKur();
    await adimBaslat(e, await ie(10));
    const c = await istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean } & Hata>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'HPS-HN', adet: 1, isEmriId: await ie(10) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.kolAcildi, true);
    const kol = c.govde.hedefEmir.id;
    await karar(c.govde.kayitId, 'rework');
    await adimBitir(e, await ie(10), 9);
    await adimBaslat(e, await ie(20)); await adimBitir(e, await ie(20), 10);
    await bekleyenlereMakine(kol, x.a.makine);
    // Kolun kopya adımının dal öncülü rework adımıdır (o da kalite adımına bağlı): dallı zincir ikisini atlar, kopya dalın ilk adımı olur.
    const kopya = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [kol]))!.id;
    const oncul = await o().vt.sorgu<{ op: number }>(
      'SELECT p.op_no AS op FROM uretim_emirleri_is_emri_onculu o JOIN uretim_emirleri_is_emri p ON p.id = o.oncul_is_emri_id WHERE o.is_emri_id = $1', [kopya]);
    assert.deepEqual(oncul, [{ op: 6 }], 'ölçüm ön koşulu: kopyanın kayıtlı öncülü rework adımı');
    assert.deepEqual((await o().vt.tx((db) => adimUretimBilgisi(db, kopya)))?.onculOpNolari, [], 'tekli: dal öncülü boş');
    assert.deepEqual((await o().vt.tx((db) => adimUretimBilgileri(db, [kopya]))).get(kopya)?.onculOpNolari, [], 'toplu: dal öncülü boş');
    await baslat(kol); await bitir(kol, 1);
    await baslat(kol); await bitir(kol, 1);
    await adimBaslat(e, await ie(30)); await adimBitir(e, await ie(30), 10);
    const sarf = await o().vt.sorgu<{ m: number; e: number; q: string }>(
      "SELECT malzeme_id AS m, uretim_emri_id AS e, sum(miktar)::text AS q FROM stok_hareketi WHERE tur = 'cikis' AND malzeme_id = ANY($1::int[]) GROUP BY 1, 2 ORDER BY 1, 2", [[hm1, hm2]]);
    assert.deepEqual(sarf, [{ m: hm1, e, q: '10.000' }, { m: hm2, e, q: '10.000' }].sort((a, b) => a.m - b.m), 'kol hammadde düşmez');
  });

  // 4732: açık duran terminal kendi kaydı olmadıkça listeyi okumaz; sonraki adımın hedefini değiştiren her olay onun istasyonuna ileti yollar.
  for (const kararlar of [['hurda'], ['hurda', 'kabul', 'rework']] as const) test(`4732: OP10'da ${kararlar.join(', ')} kararı ve bitiş OP20'nin terminaline haber verir; hedef 9 kalır`, async () => {
    const x = await hazirla({ adim: 3 });
    const b = await istasyon();
    const adim = new Map((await o().vt.sorgu<{ id: number; op: number }>('SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [x.e])).map((r) => [r.op, r.id]));
    const y = await yonetici();
    await o().vt.tx((db) => isEmriKaynagiYaz(db, y, adim.get(20)!, { tur: 'makine', id: b.makine }));
    const kod = (await o().vt.tek<{ kod: string }>('SELECT kod FROM istasyon WHERE id = $1', [b.id]))!.kod;
    const son = async () => (await o().vt.tek<{ n: number }>('SELECT coalesce(max(id), 0)::float8 AS n FROM arkon_ileti'))!.n;
    const haber = async <T>(ad: string, is: () => Promise<T>): Promise<T> => {
      const once = await son();
      const sonuc = await is();
      const gelen = await o().vt.sorgu<{ govde: unknown }>('SELECT govde FROM arkon_ileti WHERE id > $1', [once]);
      assert.ok(gelen.some((g) => isDeepStrictEqual(g.govde, { type: '$db', store: 'pkgs', id: `tmi-ie-${String(adim.get(20))}`, st: [kod] })), ad);
      return sonuc;
    };
    // Paketin hedefi adimAdedi'dir (arkon kurallar.test.ts).
    const hedefler = async () => {
      const liste = await o().vt.tx((db) => planlanacakIsEmirleri(db));
      return [20, 30].map((op) => liste.find((i) => i.id === adim.get(op))?.adimAdedi);
    };
    assert.deepEqual(await hedefler(), [10, 10]);
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 10 - kararlar.length })).durum, 200);
    const h = [];
    for (const k of kararlar) h.push({ k, ...await haber(`${k}: hatalı parça ayrıldı`, () => hatali(x.e, 1)) });
    await haber('OP10 bitti', () => bitir(x.e, 10 - kararlar.length));
    for (const { k, kayit, kol } of h) {
      if (k !== 'rework') { await haber(`${k} kararı: kol katıldı`, () => karar(kayit, k)); continue; }
      await karar(kayit, k);
      await bekleyenlereMakine(kol, x.a.makine);
      await baslat(kol); await bitir(kol, 1); await baslat(kol);
      await haber('rework kolu katıldı', () => bitir(kol, 1));
    }
    assert.equal((await o().vt.tek<{ a: number }>('SELECT adet AS a FROM uretim_emri WHERE id = $1', [x.e]))!.a, 10, 'hurdası da emrin adedindedir');
    assert.deepEqual(await hedefler(), [9, 9]);
  });

  // 4740: terminal hatalı adedi hedef eksi sağlamla sınırlar ve ayrılmış hatalıyı bir daha düşmez; sunucunun sınırı da odur.
  for (const op of [10, 20]) test(`4740: OP${op}'da ayrılan hatalı hedefi düşürür; hedef eksi sağlam kadar hatalı daha girer, fazlası reddedilir`, async () => {
    const x = await hazirla({ adim: 3 });
    if (op === 20) { await baslat(x.e); await bitir(x.e, 9); await bekleyenlereMakine(x.e, x.a.makine); }
    const id = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.e, op]))!.id;
    const hedef = async () => (await o().vt.tx((db) => planlanacakIsEmirleri(db))).find((i) => i.id === id)?.adimAdedi;
    const bas = op === 20 ? 9 : 10;
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: bas - 3 })).durum, 200);
    assert.equal(await hedef(), bas);
    const ilk = await hatali(x.e, 1);
    assert.equal(await hedef(), bas - 1);
    await karar(ilk.kayit, 'hurda');
    assert.equal(await hedef(), bas - 1, 'karar hedefi değiştirmez');
    const fazla = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${x.e}/hatali`, { hurdaNedeniKodu: 'HPS-HN', adet: 3 });
    assert.deepEqual([fazla.durum, fazla.govde.mesaj], [400, 'Hatalı adet bu adımda henüz sayılmamış adedi aşamaz.']);
    await hatali(x.e, 2);
    assert.equal(await hedef(), bas - 3);
  });

  // 4694: kalite adımı kalite istasyonunda açılır, hatalı parça ise işlendiği yerdedir. Karar parçayı orada arar; kalite istasyonunun tanımlı
  // olması ve parçanın sonraki istasyona henüz taşınmamış olması kararı durdurmaz.
  describe('kalite istasyonu tanımlıyken', () => {
    let kaliteIst = 0;
    before(async () => {
      kaliteIst = (await istasyon()).id;
      await o().sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [kaliteIst]);
    });
    after(async () => { await o().sahip.sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [kaliteIst]); });

    // OP<op>'ta 5 sağlam 1 hatalı (kol) ya da 10 hatalı (kök). ayri: OP20 başka istasyonda, OP10'un çıkardığı parça oraya taşınmadı.
    async function hataliAc(g: { op: 10 | 20 | 30; yol: 'kol' | 'kök'; statulu: boolean; ayri: boolean; teslim?: string }) {
      const x = await hazirla({ adim: 3, statulu: g.statulu ? [10, 20] : [], teslim: g.teslim });
      if (g.ayri) {
        const op20 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.e]))!.id;
        const { makine } = await istasyon();
        const y = await yonetici();
        await o().vt.tx((db) => isEmriKaynagiYaz(db, y, op20, { tur: 'makine', id: makine }));
      }
      for (let op = 10; op < g.op; op += 10) { await baslat(x.e); await bitir(x.e, 10); }
      await baslat(x.e);
      if (g.yol === 'kol') assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
      const h = await hatali(x.e, g.yol === 'kol' ? 1 : 10);
      assert.equal(h.kolAcildi, g.yol === 'kol');
      const kalite = (await o().vt.tek<{ id: number; ist: number }>('SELECT i.id, i.istasyon_id AS ist FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_hatali_kaydi h ON h.kalite_is_emri_id = i.id WHERE h.id = $1', [h.kayit]))!;
      assert.equal(kalite.ist, kaliteIst);
      return { x, h, kalite };
    }

    for (const g of [
      { op: 10, ayri: false }, { op: 20, ayri: false }, { op: 20, ayri: true },
    ] as const) for (const yol of ['kol', 'kök'] as const) for (const statulu of [false, true]) {
      test(`OP${g.op} ${yol}${statulu ? ', statülü' : ''}${g.ayri ? ', parça önceki istasyonda' : ''}: hurda kararı hammaddeyi parçanın yerinden bir kez düşer`, async () => {
        const { x, h, kalite } = await hataliAc({ ...g, yol, statulu });
        await karar(h.kayit, 'hurda');
        const fire = await o().vt.sorgu<{ emir: number; adim: number; ist: number; m: string }>(
          `SELECT h.uretim_emri_id AS emir, h.is_emri_id AS adim, k.istasyon_id AS ist, sum(h.miktar)::text AS m FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id
            WHERE h.malzeme_id = $1 AND h.cikis_nedeni = 'fire' GROUP BY 1, 2, 3`, [x.hm]);
        const adet = yol === 'kol' ? '1.000' : '10.000';
        assert.deepEqual(fire, [{ emir: h.kol, adim: kalite.id, ist: x.a.id, m: adet }]);
        const sayim = await o().vt.sorgu<{ ist: number; adet: number }>("SELECT istasyon_id AS ist, adet::int FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'hurda'", [kalite.id]);
        assert.deepEqual(sayim, [{ ist: kaliteIst, adet: Number(adet) }]);
        if (yol === 'kök') {
          assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '0' });
          return;
        }
        for (let op: number = g.op; op <= 30; op += 10) { if (op > g.op) await baslat(x.e); await bitir(x.e, 9); }
        assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['9.000', '1.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '9.000' });
      });
    }

    test('rework ve red kararları da yazılır; ikisi de stok yazmaz', async () => {
      for (const yol of ['kol', 'kök'] as const) for (const k of ['rework', 'red'] as const) {
        const { x, h, kalite } = await hataliAc({ op: 20, yol, statulu: true, ayri: true });
        const emirler = yol === 'kol' ? [x.e, h.kol] : [x.e];
        const once = await sonuc(x, emirler);
        await karar(h.kayit, k);
        assert.deepEqual(await sonuc(x, emirler), once, `${yol} ${k}`);
        assert.equal((await o().vt.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [kalite.id]))!.durum, 'tamam');
      }
    });

    // Hurdanın girdisi, dal bilgisi ve statüsü hatalı adımdan okunur; kalite adımının OP'si ve kolun emri bunların hiçbirini bilmez.
    const fireler = (malzemeler: number[]) => o().vt.sorgu<{ malzeme: number; statu: number | null; m: string }>(
      `SELECT malzeme_id AS malzeme, kaynak_statu_id AS statu, sum(miktar)::text AS m FROM stok_hareketi
        WHERE malzeme_id = ANY($1::int[]) AND cikis_nedeni = 'fire' GROUP BY 1, 2 ORDER BY 1, 2`, [malzemeler]);

    // Gerçek çözücü gibi: emirde olmayan adımın statüsü bu emirden bulunmaz.
    const emreBagliStatu = (x: Kurulum) => {
      adimStatusuCozucusuKaydet(async (db, g) => (g.malzemeNo === x.mm && await db.tek('SELECT 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [g.uretimEmriId, g.opNo]) !== null
        ? x.statu.get(g.opNo) ?? null : null));
    };

    test('hurda önceki adımın statüsünü hatalı adımın emrinden okur: kolda o adım yoktur, istasyonda ham malzeme de varken OP10 parçası düşer', async () => {
      const { x, h } = await hataliAc({ op: 20, yol: 'kol', statulu: true, ayri: false });
      emreBagliStatu(x);
      await karar(h.kayit, 'hurda');
      assert.deepEqual(await fireler([x.hm]), [{ malzeme: x.hm, statu: x.statu.get(10), m: '1.000' }]);
    });

    // 4719: kolun kararında üst emrin payı da emrinkidir. Üstün payı eski lotta, kolunki yeni lotta kalır; karar eski lottan düşer.
    for (const k of ['hurda', 'kabul'] as const) test(`${k}: OP10 parçası iki lottayken kolun kararı üst emrin payının durduğu eski lottan düşer`, async () => {
      const x = await hazirla({ adim: 3, statulu: [10, 20], stok: '6', teslim: '6' });
      await malKabul(x.hm, '4');
      await istasyonaVer(x, '4');
      await baslat(x.e); await bitir(x.e, 10);
      await baslat(x.e);
      assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
      const h = await hatali(x.e, 1);
      const op10 = async () => (await o().vt.sorgu<{ m: string }>(
        'SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 ORDER BY parti_id', [x.hm, x.statu.get(10)])).map((r) => Number(r.m)).filter((m) => m !== 0);
      assert.deepEqual(await op10(), [1, 4], 'ön koşul: eski lotta 1, yeni lotta 4');
      assert.deepEqual((await ayrilan(x, [x.e, h.kol])).filter((r) => r.s === x.statu.get(10)).map((r) => [r.e, r.m]), [[x.e, '4.000'], [h.kol, '1.000']]);
      await karar(h.kayit, k);
      assert.deepEqual(await op10(), [4]);
    });

    test('hurda: parça elle hatalı adımın statüsüne çevrilmişse o statüden düşer', async () => {
      const { x, h } = await hataliAc({ op: 20, yol: 'kol', statulu: true, ayri: false, teslim: '10' });
      await bitir(x.e, 9);
      const kalan = await o().vt.sorgu<{ konum: number; parti: number | null; m: string }>(
        'SELECT konum_id AS konum, parti_id AS parti, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar > 0', [x.hm, x.statu.get(10)]);
      assert.deepEqual(kalan.map((r) => r.m), ['1.000'], 'ölçüm ön koşulu: OP10 statüsünde yalnız hatalı parça durur');
      await o().sahip.sorgu('UPDATE recete_rota_statu SET malzeme_no = (SELECT stok_kodu FROM malzeme_katalog_karti WHERE no = $1) WHERE id = $2', [x.hm, x.statu.get(20)]);
      const ayiran = (await ayrilan(x, [x.e, h.kol])).filter((r) => r.s === x.statu.get(10));
      for (const r of ayiran) await o().vt.tx((db) => rezerveKaldir(db, kisiler.get('yonetici')!, { malzemeId: x.hm, statuId: x.statu.get(10)!, uretimEmriId: r.e, neden: 'ORN neden' }));
      await o().vt.tx(async (db) => statuDegistir(db, kisiler.get('yonetici')!, {
        malzemeId: x.hm, konumId: kalan[0]!.konum, partiId: kalan[0]!.parti === null ? null : Number(kalan[0]!.parti), kaynakStatuId: x.statu.get(10)!, hedefStatuId: x.statu.get(20)!, miktar: '1.000', aciklama: null,
      }));
      await karar(h.kayit, 'hurda');
      assert.deepEqual(await fireler([x.hm]), [{ malzeme: x.hm, statu: x.statu.get(20), m: '1.000' }]);
    });

    test('dallı emirde birleşme adımının hurdası iki dalın parçasını da düşer', async () => {
      const { hm1, hm2, e, ie, adimBaslat, adimBitir } = await dalliKur();
      for (const op of [10, 20]) { await adimBaslat(e, await ie(op)); await adimBitir(e, await ie(op), 10); }
      await adimBaslat(e, await ie(30));
      const h = await hatali(e, 1);
      assert.equal(h.kolAcildi, true);
      await karar(h.kayit, 'hurda');
      assert.deepEqual(await fireler([hm1, hm2]), [hm1, hm2].sort((a, b) => a - b).map((malzeme) => ({ malzeme, statu: null, m: '1.000' })));
    });

    test('kabul planı hatalı adımın emrinden kurulur: kolda OP10 yoktur, istasyonda ham malzeme de varken OP10 parçası OP20 statüsüne geçer', async () => {
      const { x, h } = await hataliAc({ op: 20, yol: 'kol', statulu: true, ayri: false });
      emreBagliStatu(x);
      await karar(h.kayit, 'kabul');
      assert.deepEqual((await sonuc(x, [x.e, h.kol])).istasyonda, [
        { statu: null, m: '2.000' }, { statu: x.statu.get(10), m: '4.000' }, { statu: x.statu.get(20), m: '6.000' },
      ]);
    });

    test('kolda kabul edilen parçanın hammaddesi ana işle birlikte yuvarlanır: altı parça bölünmemiş işteki kadar çeker (5038)', async () => {
      const x = await hazirla({ adim: 1, miktar: '0.0015' });
      await baslat(x.e);
      assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
      const h = await hatali(x.e, 1);
      await karar(h.kayit, 'kabul');
      assert.deepEqual((await sonuc(x, [x.e, h.kol])).sarf, ['0.008', '0.001'], '5 adet 0,0075, 6 adet 0,009; ayrı yuvarlansaydı kol 0,002 çekerdi');
    });

    test('birleşecek kolun son adımında bütün parça kabul edilirse ürün kolda girmez; üstte birleşip son adımda bir kez girer', async () => {
      const x = await hazirla({ adim: 3 });
      await baslat(x.e); await bitir(x.e, 10);
      const kol = await bol(x.e, 2, 4, 30);
      await bekleyenlereMakine(kol, x.a.makine);
      await baslat(kol);
      const h = await hatali(kol, 4);
      assert.equal(h.kolAcildi, false, 'ölçüm ön koşulu: kolun bütün parçası hatalı');
      await karar(h.kayit, 'kabul');
      assert.equal((await sonuc(x, [x.e, kol])).mamul, '0');
      await baslat(x.e); await bitir(x.e, 6);
      await baslat(x.e); await bitir(x.e, 10);
      const c = await sonuc(x, [x.e, kol]);
      assert.deepEqual([c.sarf.reduce((t, m) => t + Number(m), 0), c.istasyonda, c.mamul], [10, [{ statu: null, m: '2.000' }], '10.000']);
    });

    // Kabul edilen parça hatalı adımı bu kararla geçer; tekrar adımı yoktur. Ölçüt: stok, parça hiç hatalı sayılmamış gibi kapanır. Adımlar
    // terminal dışında (eksiye düşmeden) biter: ara statü eksik kalsaydı sonraki adım reddedilirdi.
    for (const g of [
      { op: 10, ayri: false }, { op: 20, ayri: false }, { op: 20, ayri: true }, { op: 30, ayri: false },
    ] as const) for (const yol of ['kol', 'kök'] as const) for (const statulu of [false, true]) {
      test(`OP${g.op} ${yol}${statulu ? ', statülü' : ''}${g.ayri ? ', parça önceki istasyonda' : ''}: kabul edilen parça hatalı adımı stokta da geçer`, async () => {
        const { x, h } = await hataliAc({ ...g, yol, statulu });
        await karar(h.kayit, 'kabul');
        if (yol === 'kol') await bitir(x.e, 9);
        for (let op: number = g.op + 10; op <= 30; op += 10) { await baslat(x.e); await bitir(x.e, 10); }
        const c = await sonuc(x, yol === 'kol' ? [x.e, h.kol] : [x.e]);
        assert.deepEqual([c.sarf.reduce((t, m) => t + Number(m), 0), c.istasyonda, c.mamul], [10, [{ statu: null, m: '2.000' }], '10.000']);
      });
    }

    test('kabulün hareketi hedef emirde ve işlendiği istasyonda; açıklama hatalı adımı taşır; aynı karar ikinci kez (sırayla ve aynı anda) stok yazmaz', async () => {
      const { x, h, kalite } = await hataliAc({ op: 30, yol: 'kol', statulu: true, ayri: false });
      const c = await Promise.allSettled([karar(h.kayit, 'kabul'), karar(h.kayit, 'kabul')]);
      assert.deepEqual(c.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
      await assert.rejects(karar(h.kayit, 'kabul'));
      const hareketler = await o().vt.sorgu<{ emir: number; adim: number | null; tur: string; ist: number; m: string; aciklama: string }>(
        `SELECT h.uretim_emri_id AS emir, h.is_emri_id AS adim, h.tur, k.istasyon_id AS ist, h.miktar::text AS m, h.aciklama FROM stok_hareketi h
          JOIN stok_konum k ON k.id = COALESCE(h.kaynak_konum_id, h.hedef_konum_id) WHERE h.uretim_emri_id = $1 ORDER BY h.id`, [h.kol]);
      assert.deepEqual(hareketler.map(({ aciklama, ...r }) => r), [
        { emir: h.kol, adim: kalite.id, tur: 'cikis', ist: x.a.id, m: '1.000' }, { emir: h.kol, adim: null, tur: 'giris', ist: x.a.id, m: '1.000' },
      ]);
      for (const r of hareketler) assert.match(r.aciklama, / · hatalı adım OP 30$/);
    });

    test('aynı anda ana adımın sayımı ve kabul: ikisi de yazılır, girdi eksiye düşmez', async () => {
      const { x, h } = await hataliAc({ op: 20, yol: 'kol', statulu: true, ayri: false });
      const [s1] = await Promise.all([terminal(x.e, { tur: 'saglam', adet: 4 }), karar(h.kayit, 'kabul')]);
      assert.equal(s1.durum, 200);
      assert.deepEqual((await sonuc(x, [x.e, h.kol])).istasyonda, [{ statu: null, m: '2.000' }, { statu: x.statu.get(20), m: '10.000' }]);
      assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.hm]))!.n, 0);
    });

    test('şartlı kabul: parça ve ürünü şartlı girer; sonraki adım kullanır, depoda kullanılabilir stoktur (Risk D11 K4)', async () => {
      const { x, h } = await hataliAc({ op: 20, yol: 'kök', statulu: true, ayri: false });
      const y = await yonetici();
      await o().vt.tx((db) => hataliKarariVer(db, y, h.kayit, { karar: 'sartli_kabul', not: 'ORN not', ncrKimlik: null }));
      const kaliteler = (no: number) => o().vt.sorgu<{ k: string; m: string }>(
        'SELECT kalite_durumu AS k, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 AND (statu_id IS NOT NULL OR $2) GROUP BY 1', [no, no === x.mm]);
      assert.deepEqual(await kaliteler(x.hm), [{ k: 'sartli', m: '10.000' }]);
      await baslat(x.e); await bitir(x.e, 10);
      assert.deepEqual(await kaliteler(x.mm), [{ k: 'sartli', m: '10.000' }]);
      const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
      const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('operator', 'POST', '/stok/teslimler/gonder', {
        malzemeId: x.mm, miktar: '10', statuId: null, kaliteDurumu: 'sartli', kaynak: { istasyonId: x.a.id }, hedef: { konumId: kabul }, uretimEmriId: x.e, kaynakKimligi: randomUUID(),
      });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      assert.equal((await istek('depo', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '10' })).durum, 200);
      assert.equal((await stokMiktarlari(o().vt, [x.mm])).get(x.mm)?.kullanilabilir, '10.000');
    });

    test('girdi istasyona hiç gelmemişse kabul ve hurda "Malzeme istasyonda yok" satırına uyar: Uyarır eksiye düşürüp uyarır ve iz bırakır, Durdurur yazmaz', async () => {
      const AYAR = 'uretim-emirleri.terminal-malzeme-yok';
      const ayarla = (deger: 'gec' | 'durdur') => o().sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $1, to_jsonb($2::text), min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [AYAR, deger]);
      try {
        for (const [k, yol] of [['kabul', 'kök'], ['hurda', 'kök'], ['kabul', 'kol'], ['hurda', 'kol']] as const) {
          const { x, h } = await hataliAc({ op: 10, yol, statulu: k === 'kabul', ayri: false });
          await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL', [x.hm]);
          const adet = yol === 'kol' ? '1' : '10';
          const emirler = yol === 'kol' ? [x.e, h.kol] : [x.e];
          const once = await sonuc(x, emirler);
          await ayarla('durdur');
          await assert.rejects(karar(h.kayit, k), new RegExp(`bu istasyonda yetmiyor; ${adet} eksik`));
          assert.deepEqual(await sonuc(x, emirler), once, `${k} ${yol}: ret iz bırakmaz`);
          await ayarla('gec');
          assert.match((await karar(h.kayit, k)).uyari ?? '', new RegExp(`istasyonda ${adet} eksik; eksiye düştü`));
          assert.equal((await sonuc(x, emirler)).istasyonda[0]?.m, `-${adet}.000`);
          const iz = await o().vt.sorgu<{ eylem: string; kip: string }>("SELECT eylem, kip FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 AND kural = 'malzeme-yok'", [h.kol]);
          assert.deepEqual(iz, [{ eylem: k === 'hurda' ? 'hurda' : 'sayim', kip: 'gec' }]);
        }
      } finally { await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [AYAR]); }
    });

    test('"Stoğa girişi sınırlar" ayarında da kabul edilen parça stoğa tam geçer', async () => {
      const AYAR = 'uretim-emirleri.fazla-sayim-stogu';
      await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $1, '"sinirla"'::jsonb, min(id) FROM kisi`, [AYAR]);
      try {
        for (const yol of ['kol', 'kök'] as const) for (const op of [10, 30] as const) {
          const { x, h } = await hataliAc({ op, yol, statulu: true, ayri: false });
          await karar(h.kayit, 'kabul');
          if (yol === 'kol') await bitir(x.e, 9);
          for (let q: number = op + 10; q <= 30; q += 10) { await baslat(x.e); await bitir(x.e, 10); }
          const c = await sonuc(x, yol === 'kol' ? [x.e, h.kol] : [x.e]);
          assert.deepEqual([c.istasyonda, c.mamul], [[{ statu: null, m: '2.000' }], '10.000'], `OP${String(op)} ${yol}`);
        }
      } finally { await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [AYAR]); }
    });
  });

  test('kararlar: kabulde kol kopya adımsız katılır, hurdada hatalı parçanın hammaddesi fire düşer; ikisinde toplam 10 HM', async () => {
    const k = await hazirla({ adim: 2 });
    await baslat(k.e);
    assert.equal((await terminal(k.e, { tur: 'saglam', adet: 5 })).durum, 200);
    await karar((await hatali(k.e, 1)).kayit, 'kabul');
    await bitir(k.e, 9);
    await baslat(k.e); await bitir(k.e, 10);
    const kabul = await sonuc(k, [k.e]);
    assert.deepEqual([kabul.sarf, kabul.mamul], [['10.000'], '10.000']);
    const u = await hazirla({ adim: 2 });
    await baslat(u.e);
    assert.equal((await terminal(u.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const hu = await hatali(u.e, 1);
    await karar(hu.kayit, 'hurda');
    await bitir(u.e, 9);
    await baslat(u.e); await bitir(u.e, 9);
    const hurda = await sonuc(u, [u.e, hu.kol]);
    assert.deepEqual([hurda.sarf.reduce((t, m) => t + Number(m), 0), hurda.mamul, hurda.istasyonda], [10, '9.000', [{ statu: null, m: '2.000' }]]);
  });

  test('aynı emirde iki hatalı kayıt (iki kol): her kol hammadde düşmez; toplam 10', async () => {
    const x = await hazirla({ adim: 2 });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 4 })).durum, 200);
    const h1 = await hatali(x.e, 1);
    const h2 = await hatali(x.e, 1);
    assert.notEqual(h1.kol, h2.kol);
    for (const h of [h1, h2]) await karar(h.kayit, 'rework');
    await bitir(x.e, 8);
    for (const h of [h1, h2]) {
      await bekleyenlereMakine(h.kol, x.a.makine);
      await baslat(h.kol); await bitir(h.kol, 1);
      await baslat(h.kol); await bitir(h.kol, 1);
    }
    await baslat(x.e); await bitir(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, h1.kol, h2.kol]), { sarf: ['10.000', '0', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  test('geri alma ve ters sıra: kolun kopya adımı sayımı geri alınınca stok değişmez (plan simetrik); kol katılmadan ana OP20 Durdur\'da başlamaz', async () => {
    const x = await hazirla({ adim: 2 });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, 1);
    await karar(h.kayit, 'rework');
    await bitir(x.e, 9);
    // 4697: bu ret yalnız Durdur'dadır; kurulum Uyarıyla geç.
    const HATALI_GECISI = 'uretim-emirleri.onceki-hatali-gecisi';
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $1, '\"durdur\"'::jsonb, min(id) FROM kisi", [HATALI_GECISI]);
    await assert.rejects(baslat(x.e), (r: unknown) => r instanceof UygulamaHatasi && /birleşecek parti/.test(r.message), 'kol katılmadan OP20 başlamaz');
    await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [HATALI_GECISI]);
    await bekleyenlereMakine(h.kol, x.a.makine);
    await baslat(h.kol); await bitir(h.kol, 1);
    await baslat(h.kol);
    const once = await sonuc(x, [x.e, h.kol]);
    assert.equal((await terminal(h.kol, { tur: 'saglam', adet: 1 }, false)).durum, 200);
    assert.equal((await terminal(h.kol, { tur: 'saglam', adet: -1 }, false)).durum, 200);
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), once);
    const hareket = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1 AND uretim_emri_id = $2', [x.hm, h.kol]);
    assert.equal(hareket!.n, 0, 'statüsüz rotada kolun kopya adımı hammadde hareketi yazmaz');
  });

  test('tekli ve toplu stok zinciri okuması aynı: kolun kopya adımı ilk adımdır, kalite ve rework adımları listede yok', async () => {
    const x = await hazirla({ adim: 2 });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, 1);
    await karar(h.kayit, 'rework');
    const adimlar = await o().vt.sorgu<{ id: number; op: number }>('SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [h.kol]);
    const kopya = adimlar.at(-1)!;
    assert.equal(kopya.op, 10);
    const tekli = await o().vt.tx((db) => adimUretimBilgisi(db, kopya.id));
    const toplu = (await o().vt.tx((db) => adimUretimBilgileri(db, [kopya.id]))).get(kopya.id);
    assert.deepEqual(tekli?.oncekiOpNolari, [], 'tekli: kopya adımın öncesi boş');
    assert.deepEqual(toplu?.oncekiOpNolari, [], 'toplu: kopya adımın öncesi boş');
    assert.equal(tekli?.sonAdim, false, 'kol ana emre katılacak: son adım değil');
  });
});
