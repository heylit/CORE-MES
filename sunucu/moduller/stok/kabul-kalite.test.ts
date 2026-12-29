import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { kaliteDegistir } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { yoldakiLotsuzOrtami } from './yoldaki-lotsuz-ortak.test.ts';

// Karar almış parçası olan lotun mal kabul belgesi düzeltilince parça yeni lota sağlam olarak geçmez. Veriler uydurmadır.
describe('stok: mal kabul düzeltmesi ve kalite kararı (gerçek PostgreSQL)', { timeout: 480_000 }, () => {
  const { emirAc, istek, o, olur, yer, yeniFreze } = yoldakiLotsuzOrtami('stok_kabul_kalite');
  interface C { mesaj?: string; kod?: string; alan?: string; uyarilar?: string[]; belge: { id: number }; hareketIdler?: number[] }
  interface Satir { miktar: string; malzemeId?: number; konumId?: number; partiId?: number; parti?: object; sonKullanma?: string }
  let sira = 0;
  beforeEach(yeniFreze);
  const yap = (yol: string, govde: object = {}) => istek<C>('yonetici', 'POST', `/stok${yol}`, govde);
  const yerAc = async (): Promise<number> => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KK-' || $1::int, 'ara_alan' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [sira += 1]))!.id;
  const satir = (s: Satir) => ({ malzemeId: yer.hm, ...s });
  const partiler = async (belge: number): Promise<number[]> => (await o().sahip.sorgu<{ p: number }>('SELECT parti_id::int AS p FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1 ORDER BY sira', [belge])).map((x) => x.p);
  const kabul = async (...satirlar: Satir[]) => {
    const belge = (await olur(yap('/mal-kabul', { tur: 'diger', satirlar: satirlar.map(satir) }))).belge.id;
    const p = await partiler(belge);
    return { belge, parti: p[0]!, partiler: p };
  };
  const cevir = async (konumId: number, partiId: number, kaynak: KaliteDurumu, hedef: KaliteDurumu, miktar: number, malzemeId = yer.hm): Promise<void> => {
    const kisi = await yonetici();
    await o().vt.tx((db) => kaliteDegistir(db, kisi, { malzemeId, konumId, partiId, statuId: null, kaynak, hedef, miktar: BigInt(Math.round(miktar * 1000)), uretimEmriId: null, aciklama: 'ORN kalite' }));
  };
  // Lotun bir yerdeki ya da bütün yerlerdeki stoğu: "serbest 5, red 3".
  const stok = async (partiId: number, konumId: number | null = null): Promise<string> => (await o().sahip.sorgu<{ q: string; m: number }>(
    'SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 AND ($2::int IS NULL OR konum_id = $2) GROUP BY 1 HAVING sum(miktar) <> 0 ORDER BY 1 DESC', [partiId, konumId]))
    .map((x) => `${x.q} ${String(x.m)}`).join(', ');
  const defter = async (): Promise<number> => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi'))!.n;
  const tutar = async (): Promise<void> => { assert.deepEqual(await o().vt.tx((db) => sorgular.bakiyeDefterFarki(db)), []); };
  const duzelt = (belge: number, satirlar: Satir[], ek: object = {}) => yap(`/mal-kabuller/${String(belge)}/duzelt`, { satirlar: satirlar.map(satir), ...ek });
  const reddedilir = async (belge: number, satirlar: Satir[], mesaj: RegExp, durum = 400): Promise<void> => {
    const once = await defter();
    for (const ek of [{}, { eksiOnay: true }]) {
      const r = await duzelt(belge, satirlar, ek);
      assert.equal(r.durum, durum, JSON.stringify(r.govde));
      assert.match(r.govde.mesaj!, mesaj);
    }
    assert.equal(await defter(), once);
  };
  const yonetici = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'yonetici'"))!.id;
  // Lotsuz tür.
  const demirbasKarti = async (): Promise<number> => {
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    const kimlik = `orn-kk-demirbas-${String(sira += 1)}`;
    return (await o().sahip.tek<{ no: number }>(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'demirbas', 'ORN-', 9900 + $2::int, 'aktif', $3, $4, $4) RETURNING no`, [kimlik, sira, JSON.stringify({ id: kimlik, com: { ad: 'ORN demirbaş', birim: 'adet' } }), await yonetici()]))!.no;
  };
  // A'ya 10 girer, 3'ü karar alır.
  const kararli = async (hedef: KaliteDurumu = 'red', ek: Partial<Satir> = {}) => {
    const a = await yerAc();
    const k = await kabul({ miktar: '10', konumId: a, ...ek });
    await cevir(a, k.parti, 'serbest', hedef, 3);
    return { a, ...k };
  };

  for (const [hedef, miktar, beklenen] of [['red', '8', 'serbest 5, red 3'], ['karar_bekliyor', '8', 'serbest 5, karar_bekliyor 3'], ['sartli', '8', 'serbest 5, sartli 3'], ['red', '12', 'serbest 9, red 3'], ['red', '10', 'serbest 7, red 3'], ['red', '3', 'red 3']] as const) {
    test(`10 kabulün 3'ü ${hedef}, belge ${miktar}: aynı lotta kalır, onay sorulmaz`, async () => {
      const { a, belge, parti } = await kararli(hedef);
      const r = await olur(duzelt(belge, [{ miktar, konumId: a }]));
      assert.deepEqual(await partiler(r.belge.id), [parti]);
      assert.equal(await stok(parti), beklenen);
      assert.match(r.uyarilar!.join(), /lotundan 3 adet reddedildi, karar bekliyor ya da şartlı kabul edildi\. Düzeltme aynı lota yazıldı/);
      await tutar();
    });
  }
  test('yeri yazılmayan satır da kabul edildiği yerde kalır', async () => {
    const { a, belge, parti } = await kararli();
    await olur(duzelt(belge, [{ miktar: '8' }]));
    assert.equal(await stok(parti, a), 'serbest 5, red 3');
  });
  test('kararı kalkan lot bugünkü gibi yeni lota yazılır; ondan sonraki yeni karar yine lotu korur', async () => {
    const { a, belge, parti } = await kararli();
    await cevir(a, parti, 'red', 'serbest', 3);
    const ilk = await olur(duzelt(belge, [{ miktar: '8', konumId: a }]));
    const [yeni] = await partiler(ilk.belge.id);
    assert.notEqual(yeni, parti);
    assert.deepEqual([await stok(parti), await stok(yeni!)], ['', 'serbest 8']);
    await cevir(a, yeni!, 'serbest', 'red', 2);
    const ikinci = await olur(duzelt(ilk.belge.id, [{ miktar: '7', konumId: a }]));
    assert.deepEqual(await partiler(ikinci.belge.id), [yeni]);
    assert.equal(await stok(yeni!), 'serbest 5, red 2');
  });
  test('lotta karar almış adetten azı kalamaz: 2 ye düzeltilmez', async () => {
    const { a, belge, parti } = await kararli();
    await reddedilir(belge, [{ miktar: '2', konumId: a }], /lotta 2 adet kalamaz.*iptal edip doğrusuyla yeniden girin/);
    assert.equal(await stok(parti), 'serbest 7, red 3');
  });
  for (const [ad, satirlar] of [['iptal', []], ['0', [{ miktar: '0' }]]] as const) {
    test(`kabulün tamamı kalkınca (${ad}) kararı alan parça kendi kalitesinden düşer, onay sorulmaz`, async () => {
      const { a, belge, parti } = await kararli('karar_bekliyor'), b = await yerAc();
      await cevir(a, parti, 'karar_bekliyor', 'red', 2);
      await cevir(a, parti, 'red', 'serbest', 1);
      await cevir(a, parti, 'serbest', 'sartli', 4);
      const r = await olur(duzelt(belge, [...satirlar]));
      assert.match(r.uyarilar!.join(), /Kabul kalkınca bu parça da stoktan çıktı; aynı kartla yeniden girerken irsaliye ya da parti no yazın, Kalite'ye kendiliğinden düşer\.$/);
      assert.deepEqual([await stok(parti), await stok(parti, b)], ['', '']);
      assert.deepEqual(await o().sahip.sorgu('SELECT 1 FROM stok_bakiye WHERE parti_id = $1 AND miktar <> 0', [parti]), []);
      await tutar();
    });
  }
  test('kabul kalkarken serbest bölümü taşınmışsa onayla; kararı alanın çıkışı duruyorsa kalkmaz, çıkış geri alınınca kalkar', async () => {
    const { a, belge, parti } = await kararli(), b = await yerAc();
    const fire = await olur(yap('/cikis', { malzemeId: yer.hm, konumId: a, partiId: parti, kaliteDurumu: 'red', cikisNedeni: 'fire', miktar: '1', aciklama: null }));
    await reddedilir(belge, [], /bir bölümü stoktan çıktı; kabulü kaldırılamaz\. Önce bu parçanın çıkışını/, 409);
    await olur(yap(`/hareketler/${String(fire.hareketIdler!.at(-1)!)}/geri-al`));
    await olur(yap('/tasima', { malzemeId: yer.hm, kaynakKonumId: a, hedefKonumId: b, partiId: parti, miktar: '2', aciklama: null }));
    assert.equal((await duzelt(belge, [])).govde.kod, 'ONAY_GEREKLI');
    assert.equal(await stok(parti), 'serbest 7, red 3');
    await olur(duzelt(belge, [], { eksiOnay: true }));
    assert.deepEqual([await stok(parti, a), await stok(parti, b)], ['serbest -2', 'serbest 2']);
    await tutar();
  });
  test('başka kartla düzeltilen kabulün eski lotu boşalır, uyarı yeniden karar ister', async () => {
    const { a, belge, parti } = await kararli();
    const demirbas = await demirbasKarti();
    const r = await olur(duzelt(belge, [{ miktar: '10', malzemeId: demirbas, konumId: a }]));
    assert.match(r.uyarilar!.join(), /Kalite'ye kendiliğinden düşer\. Başka kartla girildiyse Kalite Merkezi'nde yeniden karar verin\.$/);
    assert.equal(await stok(parti), '');
  });
  test('reddedilen parça fireye çıkmış ya da başka yere geçmişse de lot korunur', async () => {
    const { a, belge, parti } = await kararli();
    await olur(yap('/cikis', { malzemeId: yer.hm, konumId: a, partiId: parti, kaliteDurumu: 'red', cikisNedeni: 'fire', miktar: '3', aciklama: null }));
    await olur(duzelt(belge, [{ miktar: '8', konumId: a }]));
    assert.equal(await stok(parti), 'serbest 5');
    const b = await yerAc(), k = await kabul({ miktar: '10', konumId: a });
    await olur(yap('/tasima', { malzemeId: yer.hm, kaynakKonumId: a, hedefKonumId: b, partiId: k.parti, miktar: '10', aciklama: null }));
    await cevir(b, k.parti, 'serbest', 'red', 3);
    assert.equal((await duzelt(k.belge, [{ miktar: '8', konumId: a }])).govde.kod, 'ONAY_GEREKLI');
    await olur(duzelt(k.belge, [{ miktar: '8', konumId: a }], { eksiOnay: true }));
    assert.deepEqual([await stok(k.parti, a), await stok(k.parti, b), await stok(k.parti)], ['serbest -2', 'serbest 7, red 3', 'serbest 5, red 3']);
    await tutar();
  });
  test('kabul yeri, lot ve lot bilgisi karar almış satırda değişmez; aynı bilgi geçer', async () => {
    const { a, belge, parti } = await kararli('red', { parti: { tedarikciPartiNo: 'ORN-TP-1', dokumNo: 'ORN-D-1' } });
    const b = await yerAc(), oteki = await kabul({ miktar: '1', konumId: a });
    await reddedilir(belge, [{ miktar: '10', konumId: b }], /kabul yeri bu belgede değişmez/);
    await reddedilir(belge, [{ miktar: '10', konumId: a, partiId: oteki.parti }], /başka lota yazılamaz/);
    await reddedilir(belge, [{ miktar: '10', konumId: a, parti: { tedarikciPartiNo: 'ORN-TP-2' } }], /numarası değişmez. Yanlışsa belgeyi iptal/);
    await reddedilir(belge, [{ miktar: '10', konumId: a, parti: { dokumNo: 'ORN-D-2' } }], /numarası değişmez. Yanlışsa belgeyi iptal/);
    await olur(duzelt(belge, [{ miktar: '9', konumId: a, parti: { tedarikciPartiNo: 'ORN-TP-1' } }]));
    assert.equal(await stok(parti), 'serbest 6, red 3');
  });
  test('aynı karttan iki satır: kararı olan kendi lotunda, öteki yeni lotta; satır silinmez ve eklenmez, gelmeyene 0 yazılır', async () => {
    const a = await yerAc(), { belge, partiler: [p1, p2] } = await kabul({ miktar: '10', konumId: a }, { miktar: '5', konumId: a });
    await cevir(a, p2!, 'serbest', 'red', 3);
    const SATIR = /satırı eklenemez ya da silinemez.*miktarını 0 yazın/;
    await reddedilir(belge, [{ miktar: '5', konumId: a }], SATIR, 409);
    await reddedilir(belge, [{ miktar: '10', konumId: a }], SATIR, 409);
    await reddedilir(belge, [{ miktar: '10', konumId: a }, { miktar: '3', konumId: a }, { miktar: '2', konumId: a }], SATIR, 409);
    const r = await olur(duzelt(belge, [{ miktar: '0', konumId: a }, { miktar: '4', konumId: a }]));
    assert.deepEqual(await partiler(r.belge.id), [p2]);
    assert.deepEqual([await stok(p1!), await stok(p2!)], ['', 'serbest 1, red 3']);
  });
  test('lota ikinci kabul eklenmişse ölçü lota giren toplamdır', async () => {
    const { a, belge, parti } = await kararli();
    await kabul({ miktar: '4', konumId: a, partiId: parti });
    await olur(duzelt(belge, [{ miktar: '1', konumId: a }]));
    assert.equal(await stok(parti), 'serbest 2, red 3');
  });
  test('düzeltilmiş belgenin ikinci düzeltmesinde de karar korunur', async () => {
    const { a, belge, parti } = await kararli();
    const ilk = await olur(duzelt(belge, [{ miktar: '8', konumId: a }]));
    await reddedilir(ilk.belge.id, [{ miktar: '2', konumId: a }], /lotta 2 adet kalamaz/);
    const ikinci = await olur(duzelt(ilk.belge.id, [{ miktar: '9', konumId: a }]));
    assert.deepEqual(await partiler(ikinci.belge.id), [parti]);
    assert.equal(await stok(parti), 'serbest 6, red 3');
  });
  test('kararlı satır onay istese de öteki satır gibi tek işlemdir: karar ile düzeltme aynı anda gelince red yeni lota sağlam geçmez', async () => {
    for (let i = 0; i < 6; i += 1) {
      const a = await yerAc(), { belge, parti } = await kabul({ miktar: '10', konumId: a });
      const islemler = [() => duzelt(belge, [{ miktar: '8', konumId: a }]).then((r) => r.govde), () => cevir(a, parti, 'serbest', 'red', 3).then(() => null, () => null)];
      if (i % 2 === 1) islemler.reverse();
      await Promise.all(islemler.map((x) => x()));
      const son = (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_mal_kabul'))!.id, [p] = await partiler(son);
      // Karar önce yazıldıysa lot korunur; düzeltme önce yazıldıysa eski lotta parça kalmaz ve karar yazılamaz.
      assert.deepEqual(p === parti ? [await stok(parti)] : [await stok(parti), await stok(p!)], p === parti ? ['serbest 5, red 3'] : ['', 'serbest 8']);
    }
    await tutar();
  });
  test('aynı belgeyi iki kişi aynı anda düzeltir: biri olur', async () => {
    const { a, belge, parti } = await kararli();
    const r = await Promise.all(['8', '9'].map((miktar) => duzelt(belge, [{ miktar, konumId: a }])));
    assert.deepEqual(r.map((x) => x.durum).sort(), [200, 409]);
    assert.match(await stok(parti), /^serbest [56], red 3$/);
  });
  test('kilogramla tutulan kartta ileti birimi ve virgülü yazar, küsurat kaymaz', async () => {
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit::jsonb, '{com,birim}', '"kg"') WHERE no = $1`, [yer.hm]);
    try {
      const a = await yerAc(), { belge, parti } = await kabul({ miktar: '10.5', konumId: a });
      await cevir(a, parti, 'serbest', 'red', 2.5);
      await reddedilir(belge, [{ miktar: '2.25', konumId: a }], /lotundan 2,5 kg reddedildi.*lotta 2,25 kg kalamaz/);
      await olur(duzelt(belge, [{ miktar: '8.75', konumId: a }]));
      assert.equal(await stok(parti), 'serbest 6.25, red 2.5');
    } finally {
      await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = (kayit::jsonb #- '{com,birim}') WHERE no = $1`, [yer.hm]);
    }
  });
  test('yoldaki teslim: yetiyorsa düzeltilir ve teslim alınır, yetmiyorsa yerinden gitmez', async () => {
    const { a, belge, parti } = await kararli();
    const { teslim } = await olur(istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: yer.hm, miktar: '4', partiId: parti, statuId: null, not: null, kaynak: { konumId: a }, hedef: { konumId: yer.depo.konum }, kaynakKimligi: randomUUID() }));
    await reddedilir(belge, [{ miktar: '6', konumId: a }], /yoldaki teslime ayrılmış/, 409);
    await olur(duzelt(belge, [{ miktar: '8', konumId: a }]));
    await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: '4' }));
    assert.deepEqual([await stok(parti, a), await stok(parti, yer.depo.konum)], ['serbest 1, red 3', 'serbest 4']);
  });
  test('lotun parçası kullanılmışsa eksi yine onayla, aynı lotta', async () => {
    const { a, belge, parti } = await kararli();
    await olur(yap('/cikis', { malzemeId: yer.hm, konumId: a, partiId: parti, cikisNedeni: 'numune', miktar: '6', aciklama: null }));
    assert.equal((await duzelt(belge, [{ miktar: '8', konumId: a }])).govde.kod, 'ONAY_GEREKLI');
    await olur(duzelt(belge, [{ miktar: '8', konumId: a }], { eksiOnay: true }));
    assert.equal(await stok(parti), 'serbest -1, red 3');
  });
  // Tek belgenin düzeltmeleri, kararlar, bırakma, taşıma ve fire rastgele sırayla. Beklenen denemenin kendi sayaçlarındandır.
  test('rastgele sıra: karar almış miktar düzeltmeyle azalmaz, stok belgenin adedinden çıkanı eksik kadardır', async () => {
    let tohum = 5460;
    const rast = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return Math.floor((tohum / 2147483648) * n); };
    const KUSURLU: readonly KaliteDurumu[] = ['red', 'karar_bekliyor', 'sartli'];
    const gorulen = { duzeltildi: 0, ret: 0, yeniLot: 0 };
    for (let dizi = 0; dizi < 16; dizi += 1) {
      const [a, b] = [await yerAc(), await yerAc()];
      let { belge, parti } = await kabul({ miktar: '20', konumId: a });
      const say = { girdi: 20, fire: 0, red: 0, karar_bekliyor: 0, sartli: 0 };
      const satirlari = () => o().sahip.sorgu<{ k: number; q: KaliteDurumu; m: number }>('SELECT konum_id AS k, kalite_durumu AS q, miktar::float8 AS m FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0 ORDER BY id', [parti]);
      for (let adim = 0; adim < 14; adim += 1) {
        const l = await satirlari(), x = l[rast(Math.max(l.length, 1))], is = rast(6), iz = `${String(dizi)}.${String(adim)}`;
        if (is <= 1) {
          const miktar = rast(24), kusurlu = say.red + say.karar_bekliyor + say.sartli + say.fire;
          const r = await duzelt(belge, [{ miktar: String(miktar), konumId: a }], { eksiOnay: true });
          if (r.durum === 200 && miktar > 0) {
            const [yeni] = await partiler(r.govde.belge.id);
            assert.ok(yeni === parti || kusurlu === 0, `${iz}: karar almış lot bırakıldı`);
            gorulen[yeni === parti ? 'duzeltildi' : 'yeniLot'] += 1;
            [belge, parti, say.girdi] = [r.govde.belge.id, yeni!, miktar];
          } else if (r.durum === 200) { assert.equal(await stok(parti), ''); break; }
          else { assert.ok(kusurlu > miktar && (miktar > 0 || say.fire > 0), `${iz}: ${JSON.stringify(r.govde)}`); gorulen.ret += 1; }
        } else if (x !== undefined && is <= 3) {
          const n = 1 + rast(x.m), hedef = x.q === 'serbest' ? KUSURLU[rast(3)]! : 'serbest';
          await cevir(x.k, parti, x.q, hedef, n);
          if (x.q !== 'serbest') say[x.q] -= n;
          if (hedef !== 'serbest') say[hedef] += n;
        } else if (x?.q === 'serbest' && is === 4) {
          await olur(yap('/tasima', { malzemeId: yer.hm, kaynakKonumId: x.k, hedefKonumId: x.k === a ? b : a, partiId: parti, miktar: String(1 + rast(x.m)), aciklama: null }));
        } else if (x?.q === 'red') {
          await olur(yap('/cikis', { malzemeId: yer.hm, konumId: x.k, partiId: parti, kaliteDurumu: 'red', cikisNedeni: 'fire', miktar: '1', aciklama: null }));
          say.red -= 1; say.fire += 1;
        }
        const son = (await o().sahip.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1', [parti]));
        const m = (q: string): number => son.find((y) => y.q === q)?.m ?? 0;
        assert.deepEqual([m('red'), m('karar_bekliyor'), m('sartli'), son.reduce((t, y) => t + y.m, 0)], [say.red, say.karar_bekliyor, say.sartli, say.girdi - say.fire], iz);
      }
      // Kapanan lotların hiçbirinde parça kalmaz: toplam yalnız son lottadır.
      await tutar();
    }
    assert.ok(gorulen.duzeltildi > 5 && gorulen.ret > 3 && gorulen.yeniLot > 2, JSON.stringify(gorulen));
  });
  test('lotsuz kart bugünkü yoldadır: gözdeki kararı bu belgeye bağlanamaz', async () => {
    const a = await yerAc(), kisi = await yonetici(), malzemeId = await demirbasKarti();
    const { belge, partiler: [p] } = await kabul({ miktar: '10', konumId: a, malzemeId });
    assert.equal(p, null);
    await o().vt.tx((db) => kaliteDegistir(db, kisi, { malzemeId, konumId: a, partiId: null, statuId: null, kaynak: 'serbest', hedef: 'red', miktar: 3000n, uretimEmriId: null, aciklama: 'ORN kalite' }));
    await olur(duzelt(belge, [{ miktar: '8', konumId: a, malzemeId }], { eksiOnay: true }));
    assert.deepEqual(await o().sahip.sorgu('SELECT kalite_durumu AS q, miktar::float8 AS m FROM stok_bakiye WHERE konum_id = $1 AND miktar <> 0 ORDER BY 1', [a]), [{ q: 'red', m: 3 }, { q: 'serbest', m: 5 }]);
  });
  test('emre ayrılmış malzeme: net sonuç yetiyorsa düzeltme soru sormaz, ayrılan değişmez', async () => {
    const { a, belge, parti } = await kararli(), emir = (await emirAc(5)).id;
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [emir]);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 5)', [yer.hm, emir]);
    const ayrilan = async () => (await o().sahip.tek<{ m: number }>('SELECT miktar::float8 AS m FROM stok_rezerve WHERE uretim_emri_id = $1', [emir]))!.m;
    try {
      const r = await olur(duzelt(belge, [{ miktar: '8', konumId: a }]));
      assert.deepEqual([await stok(parti), await ayrilan()], ['serbest 5, red 3', 5]);
      await olur(duzelt(r.belge.id, [{ miktar: '7', konumId: a }]));
      assert.deepEqual([await stok(parti), await ayrilan()], ['serbest 4, red 3', 5]);
    } finally {
      await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [emir]);
    }
  });
  test('karar yazılırken gelen düzeltme kararı bekler ve görür; düzeltmeden sonra eski lota karar verilemez', async () => {
    const a = await yerAc(), { belge, parti } = await kabul({ miktar: '10', konumId: a }), b = await yerAc(), kisi = await yonetici();
    // Karar kabul yerinden taşınmış parçaya verilir: beklenen, lotun bütün satırlarının kilididir.
    await olur(yap('/tasima', { malzemeId: yer.hm, kaynakKonumId: a, hedefKonumId: b, partiId: parti, miktar: '5', aciklama: null }));
    const karar = { malzemeId: yer.hm, konumId: b, partiId: parti, statuId: null, kaynak: 'serbest', hedef: 'red', miktar: 3000n, uretimEmriId: null, aciklama: 'ORN kalite' } as const;
    let duzeltme: ReturnType<typeof duzelt> | undefined;
    await o().vt.tx(async (db) => {
      await kaliteDegistir(db, kisi, karar);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      duzeltme = duzelt(belge, [{ miktar: '8', konumId: a }]);
      for (let i = 0; ; i += 1) {
        if ((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1::int = ANY (pg_blocking_pids(pid))', [pid]))!.n > 0) break;
        assert.ok(i < 500, 'düzeltme kararı beklemedi');
        await new Promise((c) => { setTimeout(c, 10); });
      }
    });
    const r = await olur(duzeltme!);
    assert.deepEqual([await partiler(r.belge.id), await stok(parti)], [[parti], 'serbest 5, red 3']);
    const ikinci = await kabul({ miktar: '10', konumId: a });
    await olur(duzelt(ikinci.belge, [{ miktar: '8', konumId: a }]));
    await assert.rejects(cevir(a, ikinci.parti, 'serbest', 'red', 3));
    await tutar();
  });
});
