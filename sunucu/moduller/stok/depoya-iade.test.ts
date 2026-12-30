import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { KonumTuru, MalzemeIstegiCevabi, Teslim, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { depoyaDonerMi, SERBEST_YERLER } from './kurallar.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5593: ham madde üretim yerinden depoya, başka iş onu ayırmış olsa da döner. K numaraları kabul maddeleridir. Veriler uydurmadır.
// Dizi iki kez koşar (`ikiz`): başka işin ayırması varken ve yokken. Stok, hareket ve cevap aynı olmalı; tek fark o ayırmadır.
type Ortam = ReturnType<typeof hataliElleOrtami>;
type Cevap = { durum: number; govde: TeslimCevabi & { mesaj?: string } };
interface Is { a: Dizi; bekleyen: Dizi | null; depo: number; ayir: () => Promise<void> }

const URETIMDE: readonly KonumTuru[] = ['istasyon', 'ara_alan', 'uretim_cikisi', 'kisi'];
describe('stok: depoya dönme kuralı', () => {
  test('üretim yerinden depo yerine döner; serbest sayılmayan yer ne kaynak ne hedeftir (K8, K9, K15, K20)', () => {
    const turler = Object.keys(SERBEST_YERLER) as KonumTuru[];
    const depoda = turler.filter((t) => SERBEST_YERLER[t] && !URETIMDE.includes(t));
    assert.deepEqual([...depoda].sort(), ['bolge', 'cam_oda', 'depo_zemini', 'kabul', 'oda', 'palet', 'raf_gozu']);
    const uc = (tur: KonumTuru, depoIstasyonu = false) => ({ tur, depoIstasyonu });
    for (const k of turler) for (const h of turler) assert.equal(depoyaDonerMi(uc(k), uc(h)), URETIMDE.includes(k) && depoda.includes(h), `${k} -> ${h}`);
    assert.deepEqual([depoyaDonerMi(uc('istasyon'), uc('istasyon', true)), depoyaDonerMi(uc('istasyon', true), uc('istasyon')), depoyaDonerMi(uc('istasyon', true), uc('raf_gozu'))], [true, false, false]);
  });
});

function yollar(t: Ortam) {
  const s = () => t.o().sahip;
  const yerAc = async (tur: string, istasyonId: number | null = null): Promise<number> => (await s().tek<{ id: number }>(
    'INSERT INTO stok_konum (depo_id, kod, ad, tur, istasyon_id) SELECT min(id), $1, $1, $2, $3 FROM stok_depo RETURNING id', [`DI-${randomUUID().slice(0, 8).toUpperCase()}`, tur, istasyonId]))!.id;
  const istasyonu = async (konum: number): Promise<number> => (await s().tek<{ id: number }>('SELECT istasyon_id AS id FROM stok_konum WHERE id = $1', [konum]))!.id;
  const partisi = async (m: number, konum: number): Promise<number | null> => (await s().tek<{ p: number | null }>(
    'SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar > 0 ORDER BY miktar DESC, id LIMIT 1', [m, konum]))?.p ?? null;
  const ayrilan = async (i: Is): Promise<number> => (await s().tek<{ m: number }>(
    'SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [i.a.ham, i.bekleyen?.id ?? 0]))!.m;
  const durum = async (i: Is) => ({
    stok: await s().sorgu(`SELECT CASE WHEN b.konum_id = $2 THEN 'istasyon' WHEN b.konum_id = $3 THEN 'depo' ELSE k.tur END AS yer, b.statu_id IS NULL AS ham, b.kalite_durumu AS kalite, sum(b.miktar)::float8 AS m
      FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [i.a.ham, i.a.konum, i.depo]),
    eksi: (await s().tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [i.a.ham]))!.n,
    hareket: (await s().tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [i.a.ham]))!.n,
  });
  const gonder = async (i: Is, g: { kaynak?: number; hedef?: number; miktar?: string; birak?: boolean; kim?: string; is?: number | null; lot?: 'yazma'; kimlik?: string; istek?: string } = {}): Promise<Cevap> => {
    const kaynak = g.kaynak ?? i.a.konum;
    const ist = (await s().tek<{ id: number | null }>('SELECT istasyon_id AS id FROM stok_konum WHERE id = $1', [kaynak]))!.id;
    const hedefIst = (await s().tek<{ id: number | null }>('SELECT istasyon_id AS id FROM stok_konum WHERE id = $1', [g.hedef ?? i.depo]))!.id;
    return t.istek<Cevap['govde']>(g.kim ?? 'yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: i.a.ham, miktar: g.miktar ?? '45', statuId: null, ...(g.lot === 'yazma' ? {} : { partiId: await partisi(i.a.ham, kaynak) }),
      kaynak: ist === null ? { konumId: kaynak } : { istasyonId: ist }, hedef: hedefIst === null ? { konumId: g.hedef ?? i.depo } : { istasyonId: hedefIst },
      ...(g.is === null ? {} : { uretimEmriId: g.is ?? i.a.id }), kartOnayi: true, birak: g.birak ?? true, not: null, kaynakKimligi: g.kimlik ?? randomUUID() }, g.istek);
  };
  const oldu = (c: Cevap): Teslim => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde.teslim; };
  const ayrilmisDer = (c: Cevap): void => { assert.deepEqual([c.durum, /ayrılmamış 0 var/u.test(c.govde.mesaj ?? '')], [400, true], JSON.stringify(c.govde)); };
  const teslime = async (kim: string, x: Teslim, eylem: string, g: object): Promise<Teslim> => oldu(await t.istek<Cevap['govde']>(kim, 'POST', `/stok/teslimler/${x.id}/${eylem}`, { surum: x.surum, ...g }));
  // sonra: ayırmayı dizi kendisi yazar; lotsuz malzemede başka işin ayırması sayımı da durdurur, o bu dosyanın konusu değildir.
  const kur = async (ayrili: boolean, stok = '45', sonra = false): Promise<Is> => {
    const bekleyen = ayrili ? await t.kur({ stok: '0' }) : null;
    const a = await t.kur({ stok });
    const i: Is = { a, bekleyen, depo: await yerAc('depo_zemini'), ayir: async () => {
      if (bekleyen !== null) await s().sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 1000)', [a.ham, bekleyen.id]);
    } };
    if (!sonra) await i.ayir();
    return i;
  };
  // Dizi ayırma varken ve yokken aynı sonucu verir; başka işin ayrılanı hiç değişmez. Dönen, ayırma varkenki son durumdur.
  const ikiz = async (dizi: (i: Is) => Promise<void>, g: { stok?: string; sonra?: boolean } = {}) => {
    const sonuc = [];
    for (const ayrili of [false, true]) {
      const i = await kur(ayrili, g.stok, g.sonra);
      await dizi(i);
      if (ayrili) assert.equal(await ayrilan(i), 1000, 'başka işin ayrılanı');
      sonuc.push(await durum(i));
    }
    assert.deepEqual(sonuc[1], sonuc[0]);
    assert.equal(sonuc[1]!.eksi, 0);
    return sonuc[1]!.stok;
  };
  const musteriMaliYap = async (i: Is): Promise<void> => {
    const firma = (await s().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${randomUUID().slice(0, 6)}`, t.kim('yonetici').id]))!.id;
    await s().sorgu(`UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || '{"tedarik": ["Müşteri malzemesi"]}'::jsonb) WHERE no = $1`, [i.a.ham, firma]);
  };
  const duran = (yer: string, m: number, kalite = 'serbest') => ({ yer, ham: true, kalite, m });
  return { s, yerAc, istasyonu, partisi, durum, gonder, oldu, ayrilmisDer, teslime, kur, ikiz, duran, musteriMaliYap };
}

for (const lotlu of [true, false]) describe(`stok: ham madde depoya döner, lot akışı ${lotlu ? 'açık' : 'kapalı (K14)'} (gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
  const t = hataliElleOrtami(`stok_depoya_iade_${lotlu ? 'lotlu' : 'lotsuz'}`, { lotlu });
  const { yerAc, durum, gonder, oldu, ayrilmisDer, teslime, kur, ikiz, duran, musteriMaliYap, s, istasyonu, partisi } = yollar(t);
  before(() => t.kisiEkle('depocu', 'depo'));

  test('K1, K4, K5, K6: bırakılan, bir kısmı, işten artan ve işi yazılmadan', async () => {
    assert.deepEqual(await ikiz(async (i) => { oldu(await gonder(i)); }), [duran('depo', 45)]);
    assert.deepEqual(await ikiz(async (i) => { oldu(await gonder(i, { miktar: '20' })); }), [duran('depo', 20), duran('istasyon', 25)]);
    assert.deepEqual(await ikiz(async (i) => { for (let n = 0; n < 3; n += 1) await t.say(i.a.id, 9); await i.ayir(); oldu(await gonder(i, { miktar: '5' })); }, { stok: '50', sonra: true }), [duran('depo', 5)]);
    assert.deepEqual(await ikiz(async (i) => { oldu(await gonder(i, { is: null })); }), [duran('depo', 45)]);
  });
  test('K2, K3: karşı taraf alana kadar istasyonda durur; reddederse orada kalır', async () => {
    let yolda: unknown;
    assert.deepEqual(await ikiz(async (i) => {
      const x = oldu(await gonder(i, { birak: false }));
      yolda = (await durum(i)).stok;
      await teslime('depocu', x, 'teslim-al', { alinan: '45' });
    }), [duran('depo', 45)]);
    assert.deepEqual(yolda, [duran('istasyon', 45)]);
    assert.deepEqual(await ikiz(async (i) => { await teslime('depocu', oldu(await gonder(i, { birak: false })), 'reddet', { neden: 'ORN neden' }); }), [duran('istasyon', 45)]);
  });
  test('K7, K18: aynı anda iki iade; olandan fazlası; aynı istek iki kez', async () => {
    for (let tur = 0; tur < 20; tur += 1) {
      const i = await kur(true);
      const l = await Promise.all([gonder(i), gonder(i)]);
      assert.deepEqual(l.map((c) => c.durum).sort(), [200, 400], JSON.stringify(l.map((c) => c.govde)));
      assert.deepEqual((await durum(i)).stok, [duran('depo', 45)]);
    }
    const i = await kur(true);
    const fazla = await gonder(i, { miktar: '60' });
    assert.deepEqual([fazla.durum, /Burada 45 var/.test(fazla.govde.mesaj ?? '')], [400, true], fazla.govde.mesaj);
    const kimlik = randomUUID();
    assert.equal(oldu(await gonder(i, { kimlik, miktar: '20' })).id, oldu(await gonder(i, { kimlik, miktar: '20' })).id);
    assert.deepEqual((await durum(i)).stok, [duran('depo', 20), duran('istasyon', 25)]);
  });
  test('K8, K9, K15: serbest sayılmayan yer reddedilir, işe verme ve başka istasyon yalnız işin kendi lotuyla geçer; tipi depo olan istasyon depodur', async () => {
    const i = await kur(true);
    const baska = await t.kur({ stok: '0' });
    // 5594: iş kendi lotunu her istasyona alır; lotsuz malzemede başka işin ayırması durdurur.
    const iseVerme = async (x: Is, g: Parameters<typeof gonder>[1]): Promise<void> => { const c = await gonder(x, g); if (lotlu) oldu(c); else ayrilmisDer(c); };
    await iseVerme(await kur(true), { hedef: baska.konum });
    const yerler = [await yerAc('hurda'), await yerAc('karantina'), await yerAc('sevkiyat')];
    for (const hedef of yerler) {
      const once = await durum(i);
      ayrilmisDer(await gonder(i, { hedef }));
      assert.deepEqual(await durum(i), once);
    }
    oldu(await gonder(i));
    await iseVerme(i, { kaynak: i.depo, hedef: i.a.konum });
    const j = await kur(true);
    const depoIst = (await t.kur({ stok: '0' })).konum;
    await s().sorgu("UPDATE istasyon SET tip = 'depo' WHERE id = $1", [await istasyonu(depoIst)]);
    oldu(await gonder(j, { hedef: depoIst }));
    await iseVerme(j, { kaynak: depoIst, hedef: j.a.konum });
  });
  test('K23: tipi depo olan istasyonda adımı olan işe verme iade değildir: ayrılmış ya da başka müşterinin malı o işe geçmez', async () => {
    for (const musterinin of [false, true]) for (const yol of ['gonder', 'istek', 'okut']) {
      const i = await kur(!musterinin);
      const c = await t.kur({ stok: '0' });
      const istasyonId = await istasyonu(c.konum), kaynakIstasyonId = await istasyonu(i.a.konum), partiId = await partisi(i.a.ham, i.a.konum);
      await s().sorgu("UPDATE istasyon SET tip = 'depo' WHERE id = $1", [istasyonId]);
      if (musterinin) await musteriMaliYap(i);
      const once = await durum(i);
      let cevap: Cevap;
      if (yol === 'gonder') cevap = await gonder(i, { hedef: c.konum, is: c.id });
      else if (yol === 'okut') {
        const kod = partiId === null ? `MLZ:${i.a.ham}` : `LOT:${(await s().tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [partiId]))!.n}`;
        const yerKodu = (await s().tek<{ k: string }>('SELECT kod AS k FROM stok_konum WHERE id = $1', [i.a.konum]))!.k;
        cevap = await t.istek<Cevap['govde']>('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', { kod, yerKodu, istasyonId, partiId, statuId: null, miktar: '45', uretimEmriId: c.id, kaynakKimligi: randomUUID() });
      } else {
        const ac = await t.istek<MalzemeIstegiCevabi & { mesaj?: string }>('yonetici', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: i.a.ham, miktar: '45', istasyonId, kaynakIstasyonId, uretimEmriId: c.id, not: null, kaynakKimligi: randomUUID() });
        cevap = ac.durum !== 200 ? { durum: ac.durum, govde: { mesaj: ac.govde.mesaj } as Cevap['govde'] }
          : await t.istek<Cevap['govde']>('depocu', 'POST', `/stok/malzeme-istekleri/${ac.govde.istek.id}/kabul-et`, { surum: ac.govde.istek.surum, miktar: '45', partiId, statuId: null, kaynakKimligi: randomUUID() });
      }
      const ne = `${yol} ${musterinin ? 'müşteri malı' : 'ayrılmış'}: ${JSON.stringify(cevap.govde)}`;
      // Lot akışında kart başka işin olduğu için daha önce durur.
      if (lotlu) assert.ok([400, 409].includes(cevap.durum), ne);
      else if (musterinin) assert.deepEqual([cevap.durum, /müşteri/iu.test(cevap.govde.mesaj ?? '')], [409, true], ne);
      else assert.deepEqual([cevap.durum, /ayrılmamış 0 var/u.test(cevap.govde.mesaj ?? '')], [400, true], ne);
      assert.deepEqual(await durum(i), once, ne);
      // Aynı yere, orada adımı olmayan kendi işinin adıyla dönen ise iadedir.
      if (yol === 'gonder') oldu(await gonder(i, { hedef: c.konum }));
    }
  });
  test('K10: işlenmiş parça depoya bugünkü kuralla gider', async () => {
    const i = await kur(true, '45', true);
    await t.say(i.a.id, 9);
    const statuId = (await s().tek<{ id: number }>('SELECT statu_id AS id FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [i.a.ham]))!.id;
    await s().sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 1000)', [i.a.ham, statuId, i.bekleyen!.id]);
    await s().sorgu('UPDATE stok_rezerve SET uretim_emri_id = $3 WHERE malzeme_id = $1 AND statu_id = $2 AND uretim_emri_id = $4', [i.a.ham, statuId, (await t.kur({ stok: '0' })).id, i.a.id]);
    const p = (await s().tek<{ p: number | null }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar > 0', [i.a.ham, statuId]))!.p;
    const once = await durum(i);
    const c = await t.istek<Cevap['govde']>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: i.a.ham, miktar: '45', statuId, partiId: p, kaynak: { istasyonId: await istasyonu(i.a.konum) }, hedef: { konumId: i.depo }, uretimEmriId: i.a.id, kartOnayi: true, birak: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.deepEqual(await durum(i), once);
  });
  test('K11: depo yetkisi olmayan operatörün rafa bıraktığı mal kabule düşer', async () => {
    assert.deepEqual(await ikiz(async (i) => { oldu(await gonder(i, { kim: 'operator' })); }), [duran('kabul', 45)]);
  });
  test('K12: şartlı malzeme de ayrılan yüzünden durmaz', async () => {
    const sartli = async (i: Is): Promise<Cevap> => {
      const partiId = await partisi(i.a.ham, i.a.konum);
      await t.tx((db) => kaliteDegistir(db, t.kim('yonetici').id, { malzemeId: i.a.ham, konumId: i.a.konum, partiId, statuId: null, kaynak: 'serbest', hedef: 'sartli', miktar: 45_000n, uretimEmriId: i.a.id, aciklama: 'ORN karar' }));
      return t.istek<Cevap['govde']>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: i.a.ham, miktar: '45', statuId: null, partiId, kaliteDurumu: 'sartli', kaynak: { istasyonId: await istasyonu(i.a.konum) }, hedef: { konumId: i.depo }, uretimEmriId: i.a.id, kartOnayi: true, birak: true, not: null, kaynakKimligi: randomUUID() });
    };
    const cevaplar: Cevap[] = [];
    await ikiz(async (i) => { cevaplar.push(await sartli(i)); });
    assert.deepEqual(cevaplar.map((c) => c.durum), [200, 200], JSON.stringify(cevaplar.map((c) => c.govde)));
  });
  test('K13: başka müşterinin malı yanlış istasyondan döner, o işe yeniden verilmez', async () => {
    const i = await kur(false);
    await musteriMaliYap(i);
    const baska = await gonder(i, { hedef: (await t.kur({ stok: '0' })).konum });
    assert.equal(baska.durum, 409, JSON.stringify(baska.govde));
    oldu(await gonder(i));
    const yeniden = await gonder(i, { kaynak: i.depo, hedef: i.a.konum });
    assert.equal(yeniden.durum, 409, JSON.stringify(yeniden.govde));
    assert.deepEqual((await durum(i)).stok, [duran('depo', 45)]);
  });
  test('K16: istasyonda iki lot varken lot seçilmeden döner', async () => {
    assert.deepEqual(await ikiz(async (i) => {
      if (lotlu) await t.lotluVer(i.a.id, i.a.ham, '15');
      else {
        const parti = (await s().tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, dokum_no, acan_kisi_id) VALUES ($1, $2, $2, $3) RETURNING id::int", [i.a.ham, `ORN-${randomUUID().slice(0, 6)}`, t.kim('yonetici').id]))!.id;
        await s().sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', 15, now())", [i.a.ham, i.a.konum, parti]);
      }
      await i.ayir();
      oldu(await gonder(i, { miktar: '60', lot: 'yazma' }));
    }, { sonra: true }), [duran('depo', 60)]);
  });
  // Lotsuz malzemede sayımı başka işin ayırması bugün de durdurur.
  if (lotlu) test('K17: gönderilmiş, alınmamışken iş sayar', async () => {
    await ikiz(async (i) => {
      const x = oldu(await gonder(i, { miktar: '5', birak: false }));
      await t.say(i.a.id, 9);
      await teslime('depocu', x, 'teslim-al', { alinan: '5' });
    }, { stok: '50' });
  });
  test('K19: bırakılan iadeye itiraz edilince malzeme istasyona döner', async () => {
    assert.deepEqual(await ikiz(async (i) => { 
      await teslime('depocu', oldu(await gonder(i)), 'itiraz', { neden: 'ORN neden' });
      const donus = (await s().tek<{ id: number; surum: number }>('SELECT id::int, surum FROM stok_teslim WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [i.a.ham]))!;
      await teslime('operator', donus as Teslim, 'teslim-al', { alinan: '45' });
    }), [duran('istasyon', 45)]);
  });
  test('K20: ara alandan ve üretim çıkışından da döner', async () => {
    for (const tur of ['ara_alan', 'uretim_cikisi']) {
      assert.deepEqual(await ikiz(async (i) => {
        const yer = await yerAc(tur);
        await s().sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1', [i.a.ham, yer]);
        oldu(await gonder(i, { kaynak: yer }));
      }), [duran('depo', 45)], tur);
    }
  });
  test('K21: depo ile istasyonun Logo ambarı farklıysa tek ambar fişi açılır', async () => {
    const say = async (m: number): Promise<unknown> => {
      const c = await t.istek<{ satirlar: unknown[] }>('yonetici', 'GET', `/stok/malzeme-fisleri?tur=ambar&malzemeId=${m}`);
      return [c.durum, c.govde.satirlar?.length];
    };
    const fisler: unknown[] = [];
    await s().sorgu("UPDATE stok_depo SET logo_ambar_no = 0 WHERE kod = 'ANA'");
    const depo = (await s().tek<{ id: number }>("INSERT INTO stok_depo (kod, ad, logo_ambar_no) VALUES ('DIB', 'ORN depo', 3) RETURNING id"))!.id;
    await ikiz(async (i) => {
      await s().sorgu('UPDATE stok_konum SET depo_id = $2 WHERE id = $1', [i.depo, depo]);
      oldu(await gonder(i));
      fisler.push(await say(i.a.ham));
    });
    assert.deepEqual(fisler, [[200, 1], [200, 1]]);
  });
  test('K22: bölünen işin malzemesi ana işin kartıyla döner; kolun kendi adına cevap bugünkü gibidir', async () => {
    const kolun: unknown[] = [];
    await ikiz(async (i) => {
      const kol = await t.kolAyir(i.a.id, 1, 4);
      const c = await gonder(i, { miktar: '20', is: kol });
      kolun.push([c.durum, c.govde.mesaj]);
      oldu(await gonder(i, { miktar: '20', is: null }));
    });
    assert.deepEqual(kolun[1], kolun[0]);
  });
});
