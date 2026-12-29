import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import type { FazlaAyrintisiCevabi } from '#paylasilan/sozlesme/fazla.ts';
import type { SiparisFasonu } from '#paylasilan/sozlesme/satin-alma.ts';
import type { AcikSiparisSatirlariCevabi, FasonIsleriCevabi, IslerCevabi, IsSatiri, KaliteDurumu, MalKabulCevabi, SiparisBagiBekleyenlerCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { fasonGonderimleri } from '../uretim-emirleri/disari.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet } from './servis.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import {
  FASON_ISI_SIPARISTEN_FARKLI, FASON_DONUS_HEPSI_DONDU, FASON_DONUS_YETKI_DISI, SIPARIS_BAGI_BEKLEMIYOR, SIPARIS_BAGI_FIRMA_FARKLI, SIPARIS_BAGI_HIZMET_DEGIL,
} from './kurallar.ts';
import { alimYansit, fasonGidisDurumlari } from '../sevkiyat/disari.ts';
import { emirlerinMalzemeFisleri, malzemeFisiDegisiklikleri } from './disari.ts';
import { kilitteBekleyenler, oturumlariTazele } from '../../test-ortak.ts';
import { fasonIkiAdimOrtami } from './fason-iki-adim-ortak.test.ts';

// Fason dönüşünün kabulü ve gidiş ile dönüşün depo, sevkiyat ve sipariş listelerindeki görünüşü.
describe('stok fason dönüşü ve iş listeleri (gerçek PostgreSQL)', () => {
  const {
    o, istek, kisiEkle, fasonFirmaKur, terminal, fason, fasonluEmir, bakiye, hizmetSiparisi, fasonKabulu, karantina, surenEmir, emirOp, ozet, birakFirma, cikisYap,
    siparisFasonu, acilisFasonlari, adimaSiparis, toplamlar, donenliEmir, degerler,
  } = fasonIkiAdimOrtami();
  let yoneticiId = 0;
  let urunNo = 0;
  before(async () => {
    ({ yoneticiId, urunNo } = degerler());
    // 5415: "Sevkiyat alanına al" yalnız haritada çizili sevkiyat alanı varken sunulur.
    const tek = async (sql: string, d: unknown[]) => (await o().sahip.tek<{ id: number }>(sql, d))!.id;
    const salon = await tek("INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ('ORN-FIA', 'ORN Salon', 20, 20, 2, $1) RETURNING id", [yoneticiId]);
    const alan = await tek("INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'sevkiyat', 'Sevkiyat alanı', 3, 3, 0, 4, 2) RETURNING id", [salon]);
    await tek("INSERT INTO stok_konum (depo_id, kod, tur, atolye_alan_id) SELECT id, 'ORN-FIA', 'sevkiyat', $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [alan]);
  });

  // 4394 yetki kartı a, madde 12: fason dönüşü Üretim akışından da yazılır. Dar yetki (`stok.fason-donus`: planlama, üretim müdürü) yalnız
  // fason işine bağlı, hizmet sipariş satırlı dönüşü yazar; aynı işe eşzamanlı iki dönüş firmada kalanı bir kez sayar (danışma kilidi).
  test('4394 D4: fason dönüşü yetkisi yalnız fason dönüşünü yazar; eşzamanlı iki dönüş tek sayılır', async () => {
    await kisiEkle('uretimmuduru', 'uretim_muduru');
    const f = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const gidis = await istek<{ tasinamayan?: number | null }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 9 });
    assert.deepEqual([gidis.durum, gidis.govde.tasinamayan ?? 0], [200, 0], JSON.stringify(gidis.govde));
    const sip = await hizmetSiparisi(f.firmaId);
    const krn = await karantina();
    const satir = (adet: number, fasonlu = true) => ({
      malzemeId: urunNo, miktar: String(adet), siparisSatirId: sip.siparisSatirId, konumId: krn, ...(fasonlu ? { fasonIsi: { isEmriId: e.fasonIsEmriId } } : {}),
    });
    const kabul = (ad: string, govde: unknown) => istek<{ kod?: string; mesaj?: string }>(ad, 'POST', '/stok/mal-kabul', govde);
    // Yetkisiz ve kapsam dışı: operatör 403; dar yetkiyle fasonsuz satır, satırlardan biri fasonsuz ve taslak silme 403; hiçbiri yazmaz.
    assert.equal((await kabul('operator', { tur: 'satin_alma', satirlar: [satir(1)] })).durum, 403);
    for (const govde of [
      { tur: 'satin_alma', satirlar: [satir(1, false)] },
      { tur: 'satin_alma', satirlar: [satir(1), satir(1, false)] },
      { tur: 'satin_alma', satirlar: [satir(1)], taslakSil: true },
    ]) {
      const r = await kabul('planlama_proje', govde);
      assert.deepEqual([r.durum, r.govde.mesaj], [403, FASON_DONUS_YETKI_DISI], JSON.stringify(govde));
    }
    const donen = async () => (await o().sahip.tek<{ n: number }>(
      "SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [e.fasonIsEmriId]))!.n;
    assert.equal(await donen(), 0, 'reddedilen istek dönüş yazmaz');
    // Dar yetki dönüş satırını görür (fason işleri) ve yazar.
    assert.equal((await istek('uretimmuduru', 'GET', `/stok/fason-isleri?isEmriId=${String(e.fasonIsEmriId)}`)).durum, 200);
    assert.equal((await istek('operator', 'GET', `/stok/fason-isleri?isEmriId=${String(e.fasonIsEmriId)}`)).durum, 403);
    const ilk = await kabul('planlama_proje', { tur: 'satin_alma', satirlar: [satir(2)] });
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.equal(await donen(), 2);
    // Kalan 7: iki kişi aynı anda 7 yazar; biri yazar, öteki firmada kalanı onun ardından okur ve "hepsi döndü" alır.
    const iki = await Promise.all([kabul('planlama_proje', { tur: 'satin_alma', satirlar: [satir(7)] }), kabul('uretimmuduru', { tur: 'satin_alma', satirlar: [satir(7)] })]);
    assert.deepEqual(iki.map((r) => r.durum).sort(), [200, 400], JSON.stringify(iki.map((r) => r.govde)));
    assert.equal(iki.find((r) => r.durum === 400)?.govde.mesaj, FASON_DONUS_HEPSI_DONDU);
    assert.equal(await donen(), 9, 'dönen sayaç gidenden fazla olmaz');
    assert.equal(await bakiye('k.id', krn, e.id), 9, 'karantinaya dokuz adet girer, iki kez değil');
  });

  // 4820: fason dönüşü siparişi aşarsa önce sorulur; onaysız istek emir adımını, karantinayı ve teslimi yazmaz. Karşılaştırılan, firmada
  // kalana indirilen adettir. Siparişsiz dönüş sorulmaz.
  test('4820: siparişi aşan fason dönüşü onay ister, onaylanınca bir kez yazılır; firmada olandan fazla yazılan adet aşım sayılmaz', async () => {
    const f = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const gidis = await istek('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 9 });
    assert.equal(gidis.durum, 200, JSON.stringify(gidis.govde));
    const [sip, tam] = [await hizmetSiparisi(f.firmaId), await hizmetSiparisi(f.firmaId)];
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 3 WHERE id = $1', [sip.siparisSatirId]);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 2 WHERE id = $1', [tam.siparisSatirId]);
    const krn = await karantina();
    const donus = (siparisSatirId: number | null, adet: number, ek: object = {}, fazlaBildirimi?: number) => istek<{ kod?: string; ayrinti?: { kabulAsimi?: { onceki: string; simdiki: string; fazla: string }[] } }>('planlama_proje', 'POST', '/stok/mal-kabul',
      { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: String(adet), konumId: krn, fasonIsi: { isEmriId: e.fasonIsEmriId, ...(fazlaBildirimi === undefined ? {} : { fazlaBildirimi }) }, ...(siparisSatirId === null ? {} : { siparisSatirId }) }], ...ek });
    const donen = async () => (await o().sahip.tek<{ n: number }>(
      "SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [e.fasonIsEmriId]))!.n;
    const teslim = async (id: number) => Number((await o().sahip.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM satin_alma_teslim WHERE siparis_satiri_id = $1', [id]))!.m ?? '0');
    const c = await donus(sip.siparisSatirId, 4);
    assert.deepEqual([c.durum, c.govde.kod, c.govde.ayrinti?.kabulAsimi?.map((x) => [Number(x.onceki), Number(x.simdiki), Number(x.fazla)])], [409, 'ONAY_GEREKLI', [[0, 4, 1]]], JSON.stringify(c.govde));
    assert.deepEqual([await donen(), await bakiye('k.id', krn, e.id), await teslim(sip.siparisSatirId)], [0, 0, 0]);
    const r = await donus(sip.siparisSatirId, 4, { asimOnayi: [{ siparisSatirId: sip.siparisSatirId, fazla: '1', tekrar: false }] });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual([await donen(), await bakiye('k.id', krn, e.id), await teslim(sip.siparisSatirId)], [4, 4, 4]);
    assert.equal((await donus(null, 3)).durum, 200, 'siparişsiz dönüş sorulmaz');
    const fazla = await donus(tam.siparisSatirId, 10, {}, 8);
    assert.equal(fazla.durum, 200, JSON.stringify(fazla.govde));
    assert.deepEqual([await donen(), await teslim(tam.siparisSatirId)], [9, 2], 'firmada 2 kalmıştı');
  });
  // 4827 ile birlikte (T16, T17): önce fason fazlası, sonra sipariş aşımı sorulur; aşım girilenle değil işlenen adetle sayılır.
  test('4827 ve 4820: siparişte kalan 7, firmada 9, 11 girilir: iki soru sırayla gelir, iki onayla bir kez yazılır; görülen fazla büyüdüyse yalnız fason yeniden sorulur', async () => {
    const f = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const gonder = async (adet: number) => { const c = await istek('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet }); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
    await gonder(9);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    const yaz = (sql: string, ...p: unknown[]) => o().sahip.sorgu(sql, [siparisSatirId, ...p]);
    await yaz('UPDATE satin_alma_siparis_satiri SET miktar = 7 WHERE id = $1');
    const krn = await karantina();
    const donus = async (fazlaBildirimi?: number, asim?: string, ek: object = {}) => {
      const c = await istek<{ ayrinti?: { kabulAsimi?: { simdiki: string; fazla: string }[]; fasonFazlasi?: { firmada: number; fazla: number }[] } }>('planlama_proje', 'POST', '/stok/mal-kabul', {
        tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '11', konumId: krn, siparisSatirId, fasonIsi: { isEmriId: e.fasonIsEmriId, ...(fazlaBildirimi === undefined ? {} : { fazlaBildirimi }) }, ...ek }],
        ...(asim === undefined ? {} : { asimOnayi: [{ siparisSatirId, fazla: asim, tekrar: false }] }),
      });
      return [c.durum, c.govde.ayrinti?.fasonFazlasi?.map((x) => [x.firmada, x.fazla]), c.govde.ayrinti?.kabulAsimi?.map((x) => [Number(x.simdiki), Number(x.fazla)])];
    };
    const yazilan = async () => (await o().sahip.tek<{ donen: number; teslim: string | null; fazla: string | null }>(
      `SELECT (SELECT COALESCE(sum(adet), 0)::int FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus') AS donen,
        (SELECT sum(miktar)::float::text FROM satin_alma_teslim WHERE siparis_satiri_id = $2) AS teslim, (SELECT string_agg(fazla_adet::text, ',' ORDER BY id) FROM uretim_emirleri_fason_fazla_bildirimi WHERE is_emri_id = $1) AS fazla`, [e.fasonIsEmriId, siparisSatirId]))!;
    assert.deepEqual(await donus(), [409, [[9, 2]], undefined]);
    assert.deepEqual(await donus(2), [409, undefined, [[9, 2]]], '9 eksi 7; 11 eksi 7 değil');
    assert.deepEqual(await donus(1, '2'), [409, [[9, 2]], undefined], 'görülen fazla büyüdüyse yalnız fason sorulur');
    assert.deepEqual(await yazilan(), { donen: 0, teslim: null, fazla: null });
    assert.deepEqual(await donus(2, '2'), [200, undefined, undefined]);
    assert.deepEqual(await yazilan(), { donen: 9, teslim: '9', fazla: '2' });
  });
  // Bildirilen parça teslimde yoktur; siparişte ayrı sayılır. Dönüş siparişsizse aynı bildirim fason işinde görünür, bağ kurulunca siparişe geçer.
  test('4827 D2: bildirilen fazla sipariş satırında, siparişsiz dönüşte fason işinde görünür; "Fazla doğru" ikisini de kapatır', async () => {
    await kisiEkle('mudur4827', 'mudur');
    const f = await fasonFirmaKur(false);
    const krn = await karantina();
    const donus = async (isEmriId: number, siparisSatirId?: number) => {
      const c = await istek<{ belge: { id: number } }>('planlama_proje', 'POST', '/stok/mal-kabul', {
        tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '11', konumId: krn, ...(siparisSatirId === undefined ? {} : { siparisSatirId }), fasonIsi: { isEmriId, fazlaBildirimi: 2 } }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.belge.id;
    };
    const gonder = async (e: { id: number; fasonIsEmriId: number }) => assert.equal((await istek('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 9 })).durum, 200);
    const oku = async (sorgu: string) => (await istek<FazlaAyrintisiCevabi>('planlama_proje', 'GET', `/stok/fazla?${sorgu}`)).govde;
    const isler = async () => (await istek<IslerCevabi>('planlama_proje', 'GET', '/stok/isler')).govde.satirlar.filter((x) => x.tur === 'fazla').map((x) => [x.anahtar, x.miktar, x.birim]);

    const a = await fasonluEmir(f.firmaId);
    await gonder(a);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 9 WHERE id = $1', [siparisSatirId]);
    const belge = await donus(a.fasonIsEmriId, siparisSatirId);
    const s = await oku(`siparisSatirId=${String(siparisSatirId)}`);
    assert.deepEqual([s.ozet?.istenen, s.ozet?.gerceklesen, s.ozet?.fazla, s.ozet?.bildirilen, s.ozet?.durum], ['9', '9', null, 2, 'acik']);
    assert.deepEqual(s.hareketler.map((h) => [h.tur, Number(h.miktar), h.malKabulId]).sort(), [['bildirim', 2, belge], ['teslim', 9, belge]]);
    assert.match(s.hareketler[0]!.engel ?? '', /fason işinden dönen parça var/);
    assert.equal((await oku(`isEmriId=${String(a.fasonIsEmriId)}`)).ozet, null, 'siparişe bağlı bildirim işte ikinci kez sayılmaz');

    const b = await fasonluEmir(f.firmaId);
    await gonder(b);
    await donus(b.fasonIsEmriId);
    const y = await oku(`isEmriId=${String(b.fasonIsEmriId)}`);
    assert.deepEqual([y.ozet?.istenen, y.ozet?.bildirilen, y.ozet?.durum, y.hareketler.length], [null, 2, 'acik', 1]);
    const satirlar = await isler();
    for (const x of [[`fazla:siparis:${String(siparisSatirId)}`, '2', 'adet'], [`fazla:is:${String(b.fasonIsEmriId)}`, '2', 'adet']]) assert.ok(satirlar.some((z) => JSON.stringify(z) === JSON.stringify(x)), JSON.stringify(satirlar));

    const dogru = (hedef: object, g: FazlaAyrintisiCevabi) => istek<FazlaAyrintisiCevabi>('mudur4827', 'POST', '/stok/fazla/dogru', { ...hedef, fazla: g.ozet?.fazla ?? null, bildirimIdler: g.bildirimIdler });
    for (const [hedef, g] of [[{ siparisSatirId }, s], [{ isEmriId: b.fasonIsEmriId }, y]] as const) assert.equal((await dogru(hedef, { ...g, bildirimIdler: [] })).durum, 409, 'görülmeyen bildirim kabul edilmez');
    for (const [hedef, g] of [[{ siparisSatirId }, s], [{ isEmriId: b.fasonIsEmriId }, y]] as const) {
      const c = await dogru(hedef, g);
      assert.deepEqual([c.durum, c.govde.ozet?.durum], [200, 'kabul'], JSON.stringify(c.govde));
      assert.equal((await dogru(hedef, g)).durum, 409);
    }
    const kalan = (await isler()).map((x) => x[0]);
    assert.ok(!kalan.includes(`fazla:siparis:${String(siparisSatirId)}`) && !kalan.includes(`fazla:is:${String(b.fasonIsEmriId)}`));
  });
  const firmadaRedYap = async (emirId: number, firmaId: number, adet: number): Promise<void> => {
    const b = await o().sahip.tek<{ konumId: number; partiId: number; statuId: number | null; kaynak: KaliteDurumu }>(
      `SELECT b.konum_id::int AS "konumId", b.parti_id::int AS "partiId", b.statu_id::int AS "statuId", b.kalite_durumu AS kaynak FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
        WHERE k.firma_id = $1 AND p.uretim_emri_id = $2 AND b.miktar > 0`, [firmaId, emirId]);
    assert.ok(b, 'firmada emrin parçası var');
    await o().vt.tx((db) => kaliteDegistir(db, yoneticiId, { malzemeId: urunNo, ...b, hedef: 'red', miktar: BigInt(adet) * 1000n, uretimEmriId: emirId, aciklama: 'ORN kalite' }));
  };
  // Depocunun sipariş biriminde yazdığı miktar girilen adedindir: 12 parçanın 24 metresinden 9 parça işlenince siparişe 18 metre yazılır.
  test('4827: sipariş biriminde yazılan miktar işlenen adede oranlanır; red dönen parça da teslimdir', async () => {
    for (const red of [0, 2]) {
      const f = await fasonFirmaKur(false);
      const e = await fasonluEmir(f.firmaId);
      assert.equal((await istek('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 9 })).durum, 200);
      if (red > 0) await firmadaRedYap(e.id, f.firmaId, red);
      const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
      await o().sahip.sorgu("UPDATE satin_alma_siparis_satiri SET miktar = 18, birim = 'm' WHERE id = $1", [siparisSatirId]);
      const c = await istek('planlama_proje', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '12', konumId: await karantina(), siparisSatirId, siparisMiktari: '24', fasonIsi: { isEmriId: e.fasonIsEmriId, fazlaBildirimi: 3 } }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(Number((await o().sahip.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM satin_alma_teslim WHERE siparis_satiri_id = $1', [siparisSatirId]))!.m), 18, `red ${String(red)}`);
    }
  });
  // Dönen kart kg tutulur (adet başına 2,5 kg); karşılaştırılan sayı siparişin birimindedir, stok miktarı değil.
  test('4820: fason dönüşünün aşımı sipariş biriminde sayılır; siparişe bağlanamayan dönüş sorulmaz', async () => {
    const f = await fasonFirmaKur(false);
    try {
      const e = await donenliEmir(f.firmaId, 10, false);
      assert.equal((await fason(e.id, e.op20, 'fason-gidis', { adet: 10 })).durum, 200);
      const siparis = async (miktar: number, birim: string) => {
        const { siparisSatirId: id } = await hizmetSiparisi(f.firmaId);
        await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = $2, birim = $3 WHERE id = $1', [id, miktar, birim]);
        return id;
      };
      const don = async (siparisSatirId: number, adet: number) => {
        const c = await istek<{ ayrinti?: { kabulAsimi?: { birim: string; simdiki: string; fazla: string }[] }; uyarilar?: string[] }>('depo', 'POST', '/stok/mal-kabul', {
          tur: 'satin_alma', satirlar: [{ malzemeId: e.hm, miktar: String(adet), fasonIsi: { isEmriId: e.op20 }, siparisSatirId }],
        });
        return [c.durum, c.govde.ayrinti?.kabulAsimi?.map((x) => [x.birim, Number(x.simdiki), Number(x.fazla)]), c.govde.uyarilar?.length];
      };
      const [adetli, kilolu, metreli] = [await siparis(2, 'adet'), await siparis(5, 'kg'), await siparis(1, 'm')];
      assert.deepEqual(await don(adetli, 3), [409, [['adet', 3, 1]], undefined]);
      assert.deepEqual(await don(adetli, 2), [200, undefined, undefined], '2 adet 5 kg gelir, 2 adetlik siparişi aşmaz');
      assert.deepEqual(await don(kilolu, 3), [409, [['kg', 7.5, 2.5]], undefined]);
      assert.deepEqual(await don(kilolu, 2), [200, undefined, undefined]);
      const yuvarlanan = await siparis(4.99, 'kg');
      assert.deepEqual(await don(yuvarlanan, 2), [200, undefined, undefined], 'karttan çevrimin yuvarlama farkı aşım değildir');
      assert.deepEqual(await don(metreli, 2), [200, undefined, 1], 'karşılığı bilinmeyen dönüş bağsız yazılır');
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  // 4560 D3 (karar tur 2 a): hizmet sipariş satırı yokken fason dönüşü yine yazılır ve "Sipariş bağı bekliyor" kalır; bağ Mal kabul'de sonradan
  // kurulur. Bağlama atomiktir (eşzamanlı ikinci 409), iş/firma/hizmet denetlenir, düzeltilmiş belgenin satırı beklemez; tetikleyici yalnız
  // bu geçişe izin verir.
  test('4560 D3: siparişsiz fason dönüşü bağ bekler, sonradan bir kez bağlanır ve teslim malın geldiği günle yazılır', async () => {
    await kisiEkle('uretimmuduru3', 'uretim_muduru');
    const f = await fasonFirmaKur(false);
    const baska = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const e2 = await fasonluEmir(f.firmaId);
    const gidis = await istek<{ tasinamayan?: number | null }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 9 });
    assert.equal(gidis.durum, 200, JSON.stringify(gidis.govde));
    const krn = await karantina();
    const siparissiz = (adet: number) => ({ tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: String(adet), konumId: krn, fasonIsi: { isEmriId: e.fasonIsEmriId } }] });
    // Fasonsuz satın alma satırı yine sipariş ister.
    const fasonsuz = await istek<{ mesaj?: string }>('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '1', konumId: krn }] });
    assert.equal(fasonsuz.durum, 400, JSON.stringify(fasonsuz.govde));
    // Fason dönüşü yalnız satın alma kabulünde: "diğer" türde reddedilir (bekleyen listeye düşüp bağlanamayan satır olmaz).
    assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { ...siparissiz(1), tur: 'diger' })).durum, 400);
    const d1 = await istek('depo', 'POST', '/stok/mal-kabul', siparissiz(4));
    assert.equal(d1.durum, 200, JSON.stringify(d1.govde));
    // Dar yetki (stok.fason-donus) de siparişsiz dönüş yazar.
    const d2 = await istek('uretimmuduru3', 'POST', '/stok/mal-kabul', siparissiz(2));
    assert.equal(d2.durum, 200, JSON.stringify(d2.govde));
    const satirlar = await o().sahip.sorgu<{ id: number; mk: number; siparis: number | null; is: number | null }>(
      'SELECT id, mal_kabul_id AS mk, siparis_satir_id AS siparis, fason_is_emri_id AS "is" FROM stok_mal_kabul_satiri WHERE fason_is_emri_id = $1 ORDER BY id', [e.fasonIsEmriId]);
    assert.deepEqual(satirlar.map((x) => [x.siparis, x.is]), [[null, e.fasonIsEmriId], [null, e.fasonIsEmriId]]);
    const [s1, s2] = satirlar as [typeof satirlar[number], typeof satirlar[number]];
    assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [e.fasonIsEmriId]))!.n, 2);
    assert.equal(await bakiye('k.id', krn, e.id), 6, 'stok kabulde yazılır');
    const teslim = async (satirId: number) => (await o().sahip.tek<{ n: number; m: string | null }>(
      'SELECT count(*)::int AS n, sum(miktar)::text AS m FROM satin_alma_teslim WHERE mal_kabul_satiri_id = $1', [satirId]))!;
    assert.equal((await teslim(s1.id)).n, 0, 'bağ yokken teslim yok');

    const liste = await istek<SiparisBagiBekleyenlerCevabi>('uretimmuduru3', 'GET', '/stok/fason-siparis-bekleyenler');
    assert.equal(liste.durum, 200, JSON.stringify(liste.govde));
    const bekleyen = liste.govde.satirlar.filter((x) => x.isEmriId === e.fasonIsEmriId);
    assert.deepEqual(bekleyen.map((x) => [x.satirId, x.miktar, x.firmaId, x.opNo > 0, x.emirNo.length > 0]), [[s1.id, '4', f.firmaId, true, true], [s2.id, '2', f.firmaId, true, true]]);

    const bagla = (ad: string, satirId: number, govde: unknown) => istek<{ mesaj?: string; satirId?: number }>(ad, 'POST', `/stok/mal-kabul-satirlari/${String(satirId)}/siparis-bagla`, govde);
    // Fikstür siparişin teklifine firma yazmaz; bağlama firma denetler.
    const firmali = async (firmaId: number) => {
      const x = await hizmetSiparisi(firmaId);
      await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [firmaId]);
      await o().sahip.sorgu('UPDATE satin_alma_teklif t SET firma_id = $1 FROM satin_alma_siparis_satiri s WHERE s.id = $2 AND t.talep_id = s.talep_id AND t.id = s.teklif_id', [firmaId, x.siparisSatirId]);
      return x;
    };
    const sip = await firmali(f.firmaId);
    const baskaSip = await firmali(baska.firmaId);
    assert.equal((await bagla('uretimmuduru3', s1.id, { siparisSatirId: sip.siparisSatirId })).durum, 403, 'bağı yalnız mal kabul yetkisi kurar');
    const firma = await bagla('depo', s1.id, { siparisSatirId: baskaSip.siparisSatirId });
    assert.deepEqual([firma.durum, firma.govde.mesaj], [400, SIPARIS_BAGI_FIRMA_FARKLI]);
    const isSip = await firmali(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $1 WHERE id = $2', [e2.fasonIsEmriId, isSip.siparisSatirId]);
    const baskaIs = await bagla('depo', s1.id, { siparisSatirId: isSip.siparisSatirId });
    assert.deepEqual([baskaIs.durum, baskaIs.govde.mesaj], [400, FASON_ISI_SIPARISTEN_FARKLI]);
    assert.equal((await o().sahip.tek<{ s: number | null }>('SELECT siparis_satir_id AS s FROM stok_mal_kabul_satiri WHERE id = $1', [s1.id]))!.s, null, 'ret bağ yazmaz');

    // Siparişin kalemi stoklanan kartsa (hizmet değil) bağlanmaz; bağ ve teslim yok.
    const stokSip = await firmali(f.firmaId);
    await o().sahip.sorgu(`UPDATE satin_alma_katalog c SET malzeme_no = $1 FROM satin_alma_talep_kalemi k JOIN satin_alma_siparis_satiri s ON s.talep_id = k.talep_id AND s.kalem_id = k.id
      WHERE s.id = $2 AND c.id = k.katalog_id`, [urunNo, stokSip.siparisSatirId]);
    const stoklu = await bagla('depo', s1.id, { siparisSatirId: stokSip.siparisSatirId });
    assert.deepEqual([stoklu.durum, stoklu.govde.mesaj], [400, SIPARIS_BAGI_HIZMET_DEGIL]);
    assert.equal((await teslim(s1.id)).n, 0);
    // İkinci firmanın bekleyen dönüşü: her satırın adayları yalnız kendi firmasından; başka işe bağlı ve stoklu satır gelmez.
    const e3 = await fasonluEmir(baska.firmaId);
    assert.equal((await istek('depo', 'POST', `/adimli-emirler/${String(e3.id)}/is-emirleri/${String(e3.fasonIsEmriId)}/fason-gidis`, { adet: 9 })).durum, 200);
    const d3 = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '1', konumId: krn, fasonIsi: { isEmriId: e3.fasonIsEmriId } }] });
    assert.equal(d3.durum, 200, JSON.stringify(d3.govde));
    const sb = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_mal_kabul_satiri WHERE fason_is_emri_id = $1', [e3.fasonIsEmriId]))!.id;
    const tum = (await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler')).govde.satirlar;
    const adayi = (satirId: number) => (tum.find((x) => x.satirId === satirId)?.adaylar ?? []).map((x) => [x.siparisSatirId, x.isineBagli, x.farkliKart]);
    assert.deepEqual(adayi(s1.id), [[sip.siparisSatirId, false, false]]);
    assert.deepEqual(adayi(sb), [[baskaSip.siparisSatirId, false, false]]);
    // 3712: siparişin işlediği parça dönen karttan farklıysa aday işaretli; onaysız 400, onayla 200.
    const farkliSip = await firmali(baska.firmaId);
    const baskaKart = (await o().sahip.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE no <> $1 ORDER BY no LIMIT 1", [urunNo]))!.no;
    await o().sahip.sorgu(`UPDATE satin_alma_talep_kalemi k SET uygulanan_malzeme_no = $1 FROM satin_alma_siparis_satiri s
      WHERE s.id = $2 AND s.talep_id = k.talep_id AND s.kalem_id = k.id`, [baskaKart, farkliSip.siparisSatirId]);
    const farkliAday = (await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler')).govde.satirlar.find((x) => x.satirId === sb)?.adaylar.find((x) => x.siparisSatirId === farkliSip.siparisSatirId);
    assert.equal(farkliAday?.farkliKart, true);
    const onaysiz = await bagla('depo', sb, { siparisSatirId: farkliSip.siparisSatirId });
    assert.deepEqual([onaysiz.durum, (onaysiz.govde as { alan?: string }).alan], [400, 'farkliKartOnayi']);
    assert.equal((await teslim(sb)).n, 0);
    assert.equal((await bagla('depo', sb, { siparisSatirId: farkliSip.siparisSatirId, farkliKartOnayi: true })).durum, 200);
    assert.equal((await teslim(sb)).n, 1);
    // 4859: istek, başka bağlamanın henüz bitmemiş işine denk gelirse onu bekler ve "beklemiyor" der. Sipariş tablosu da kilitlidir:
    // satırı kilitlemeden okuyan istek orada durur, bağ yazılınca dönüş kaydını bulamaz.
    const d4 = await istek<MalKabulCevabi>('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '1', konumId: krn, fasonIsi: { isEmriId: e3.fasonIsEmriId } }] });
    assert.equal(d4.durum, 200, JSON.stringify(d4.govde));
    const sc = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', [d4.govde.belge.id]))!.id;
    let geciken: ReturnType<typeof bagla> | undefined;
    await o().sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('UPDATE stok_mal_kabul_satiri SET siparis_satir_id = $1 WHERE id = $2 RETURNING pg_backend_pid() AS pid', [baskaSip.siparisSatirId, sc]))!;
      await db.sorgu('LOCK TABLE satin_alma_siparis_satiri IN ACCESS EXCLUSIVE MODE');
      geciken = bagla('depo', sc, { siparisSatirId: baskaSip.siparisSatirId });
      await kilitteBekleyenler(o().sahip, pid, 1);
    });
    const gec = await geciken!;
    assert.deepEqual([gec.durum, gec.govde.mesaj], [409, SIPARIS_BAGI_BEKLEMIYOR]);
    // 4859 a: mal 20 gün önce geldi, bugün bağlanıyor. Belge değişmez tablodur, eski gün tetikleyicisiz kurulur.
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_mal_kabul DISABLE TRIGGER USER');
      await db.sorgu("UPDATE stok_mal_kabul SET zaman = zaman - interval '20 days' WHERE id = $1", [s1.mk]);
      await db.sorgu('ALTER TABLE stok_mal_kabul ENABLE TRIGGER USER');
    });
    // Eşzamanlı iki bağlama: biri bağlar, öteki 409; teslim bir kez.
    const iki = await Promise.all([bagla('depo', s1.id, { siparisSatirId: sip.siparisSatirId }), bagla('depo', s1.id, { siparisSatirId: sip.siparisSatirId })]);
    assert.deepEqual(iki.map((r) => r.durum).sort(), [200, 409], JSON.stringify(iki.map((r) => r.govde)));
    assert.equal(iki.find((r) => r.durum === 409)?.govde.mesaj, SIPARIS_BAGI_BEKLEMIYOR);
    assert.deepEqual(await teslim(s1.id), { n: 1, m: '4.0000' });
    assert.equal((await o().sahip.tek<{ ayni: boolean }>('SELECT t.zaman = b.zaman AS ayni FROM satin_alma_teslim t, stok_mal_kabul b WHERE t.mal_kabul_satiri_id = $1 AND b.id = $2', [s1.id, s1.mk]))!.ayni,
      true, 'teslim, malın geldiği andadır');
    assert.equal((await bagla('depo', s1.id, { siparisSatirId: sip.siparisSatirId })).durum, 409, 'bağlı satır ikinci kez bağlanmaz');
    const sonra = await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler');
    assert.deepEqual(sonra.govde.satirlar.filter((x) => x.isEmriId === e.fasonIsEmriId).map((x) => x.satirId), [s2.id]);

    // Tetikleyici: bağlı satırın siparişi değişmez; bekleyen satırda başka sütun değişmez.
    const p0001 = (h: unknown) => (h as { code?: string }).code === 'P0001';
    await assert.rejects(o().sahip.sorgu('UPDATE stok_mal_kabul_satiri SET siparis_satir_id = $1 WHERE id = $2', [isSip.siparisSatirId, s1.id]), p0001);
    await assert.rejects(o().sahip.sorgu('UPDATE stok_mal_kabul_satiri SET fason_is_emri_id = $1 WHERE id = $2', [e2.fasonIsEmriId, s2.id]), p0001);
    await assert.rejects(o().sahip.sorgu('UPDATE stok_mal_kabul_satiri SET siparis_satir_id = $1, sayilan_miktar = 3 WHERE id = $2', [sip.siparisSatirId, s2.id]), p0001);

    // Düzeltilmiş belgenin bekleyen satırı listede yok ve bağlanmaz (düzeltme belgesi doğrudan yazılır: API fason dönüşlü belgeyi düzeltmez).
    await o().sahip.sorgu("INSERT INTO stok_mal_kabul (no, tur, duzeltilen_id, kisi_id) VALUES ($1, 'satin_alma', $2, $3)", [`MK-SF4560-${String(s2.mk)}`, s2.mk, yoneticiId]);
    const duz = await bagla('depo', s2.id, { siparisSatirId: sip.siparisSatirId });
    assert.deepEqual([duz.durum, duz.govde.mesaj], [409, SIPARIS_BAGI_BEKLEMIYOR]);
    const son = await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler');
    assert.equal(son.govde.satirlar.some((x) => x.satirId === s2.id), false);
    assert.equal((await teslim(s2.id)).n, 0);
  });

  // 960, 962 a: Tüm işlerden bırakılan fason adımında gidişi depo çıkışı yazar; parça istasyondan firmanın fason konumuna geçer (Yolda'da
  // kalmaz). Dönüş kalemi gidiş çıkınca hazırdır; mal kabul satırı onu dönen adetle kapatır.
  test('960: depo çıkışı fason gidişini yazar, parça firmaya geçer; dönüş mal kabul satırıyla kapanır', async () => {
    const f = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const b = await istek<{ kalemIdleri: number[] }>('planlama_proje', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`fason:${String(e.fasonIsEmriId)}`], tasima: 'firma' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const gidis = b.govde.kalemIdleri[0]!;
    const donus = (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE gidis_bekleyen_id = $1', [gidis]))!.id;
    const cikis = await istek('depo', 'POST', `/stok/depo-sevk/${gidis}/cikis`);
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    assert.deepEqual([await bakiye('k.tur', 'istasyon', e.id), await bakiye('k.kod', `YLD-${String(f.firmaId)}`, e.id), await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id)], [0, 0, 9]);
    const kayit = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [e.fasonIsEmriId]);
    assert.equal(kayit?.n, 1, 'gidiş emre bir kez yazılır');

    const sip = await hizmetSiparisi(f.firmaId);
    await karantina();
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId, gidis)).durum, 409, 'gidiş kalemi kabul edilmez');
    const d1 = await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId, donus);
    assert.equal(d1.durum, 200, JSON.stringify(d1.govde));
    const kalem = async () => o().sahip.tek<{ kabul: string | null; bitti: boolean }>('SELECT kabul_adet::text AS kabul, depo_zamani IS NOT NULL AS bitti FROM sevkiyat_bekleyen WHERE id = $1', [donus]);
    assert.deepEqual(await kalem(), { kabul: '4.0000', bitti: false }, 'kısmi kabulde kalem açık');
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 5, e.fasonIsEmriId, donus)).durum, 200);
    assert.deepEqual(await kalem(), { kabul: '9.0000', bitti: true });
    assert.equal(await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), 0);
  });
  const depoSatirlari = async (emirId: number) => (await istek<IslerCevabi>('depo', 'GET', '/stok/isler')).govde.satirlar.filter((s) => s.emir?.id === emirId && s.tur === 'fason');
  const gidenler = async (isEmriId: number) => (await o().sahip.sorgu<{ adet: number }>("SELECT adet FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' ORDER BY id", [isEmriId])).map((h) => h.adet);
  const beklenenDonus = async (isEmriId: number) => Number((await o().sahip.tek<{ n: string }>(
    "SELECT COALESCE(sum(adet), 0)::text AS n FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason-donus' AND kaldirildi IS NULL", [isEmriId]))!.n);

  test('4699: üretildiği kadar "Fasona gönder" iki listede aynı; 5 git + 5 git, dönüş beklenen ve kabul 10, sonraki adım girişi 10', async () => {
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    const firma = (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [f.firmaId]))!.ad;
    assert.deepEqual(await depoSatirlari(e.id), [], 'üretilmemiş, siparişsiz adım iş değildir');
    await e.uret(5);
    const [siparissiz] = await depoSatirlari(e.id);
    assert.deepEqual([siparissiz?.nereye, siparissiz?.aciklama, siparissiz?.miktar, siparissiz?.birak], [firma, 'Sipariş yok', '5', `fason:${String(e.fasonIsEmriId)}`]);
    assert.deepEqual((await emirOp(e.id)).siparisler, []);

    const sip = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [sip.siparisSatirId, e.fasonIsEmriId]);
    await o().sahip.sorgu("UPDATE satin_alma_siparis p SET no = $2 FROM satin_alma_siparis_satiri s WHERE s.id = $1 AND p.talep_id = s.talep_id", [sip.siparisSatirId, `ORN-4699-${String(e.id)}`]);
    await o().sahip.sorgu("UPDATE satin_alma_teklif t SET tedarikci_adi = 'ORN Fasoncu' FROM satin_alma_siparis_satiri s WHERE s.id = $1 AND t.id = s.teklif_id", [sip.siparisSatirId]);
    const l = await depoSatirlari(e.id);
    assert.deepEqual(ozet(l), [['Gidecek', '5', ['fasona-gonder', 'alana-al']]], 'gidiş ve dönüş tek satır; parça gitmeden Kabul et yok');
    assert.equal(l[0]!.no, `ORN-4699-${String(e.id)}`);
    const op = await emirOp(e.id);
    assert.deepEqual([op.durumMetni, op.siparisler], ['Gidecek 5', [{ no: `ORN-4699-${String(e.id)}`, firma: 'ORN Fasoncu', miktar: '10', birim: 'adet' }]]);
    assert.deepEqual(op.isler.map((s) => [s.anahtar, s.miktar, s.birak]), l.map((s) => [s.anahtar, s.miktar, s.birak]), 'iki liste aynı satır');

    const b1 = await birakFirma(l[0]!.birak!);
    assert.equal(b1.durum, 200, JSON.stringify(b1.govde));
    assert.deepEqual(ozet(await depoSatirlari(e.id)), [['Gidecek', '5', ['sevk-et', 'alana-al']]], 'bırakılınca tek satır, son çıkış');
    assert.equal((await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).durum, 409, 'aynı parça ikinci kez bırakılmaz');
    // Ekranda 5 görünürken 2 parça daha üretilir: çıkış görülen 5'i yazar, kalan 2 sonraki gidiştir.
    await e.uret(2);
    assert.deepEqual(ozet(await depoSatirlari(e.id)), [['Gidecek', '7', ['sevk-et', 'alana-al']]]);
    const fazla = await cikisYap(b1.govde.kalemIdleri[0]!, 8);
    assert.deepEqual([fazla.durum, fazla.govde.mesaj], [409, 'Gidecek adet değişti: ekranda 8, şimdi 7. Listeyi yenileyin.']);
    assert.deepEqual(await gidenler(e.fasonIsEmriId), [], 'reddedilen çıkış hiçbir şey yazmaz');
    const c1 = await cikisYap(b1.govde.kalemIdleri[0]!, 5);
    assert.equal(c1.durum, 200, JSON.stringify(c1.govde));
    assert.deepEqual([await gidenler(e.fasonIsEmriId), await beklenenDonus(e.fasonIsEmriId)], [[5], 5]);
    assert.equal(await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), 5);
    assert.deepEqual(ozet(await depoSatirlari(e.id)), [['Gidecek', '2', ['fasona-gonder', 'alana-al', 'kabul-et']]], 'kalan gider, firmadaki aynı satırdan kabul edilir');
    assert.equal((await emirOp(e.id)).durumMetni, 'Fasonda 5 · Gidecek 2');

    // K1: kalan 3 de üretilir; ikinci gidiş 5. Adet verilmezse o an gidecek adet yazılır.
    await e.uret(3);
    const bitir = await terminal(e.id, 'bitir', {});
    assert.equal(bitir.durum, 200, JSON.stringify(bitir.govde));
    const b2 = await birakFirma((await depoSatirlari(e.id))[0]!.birak!);
    assert.equal(b2.durum, 200, JSON.stringify(b2.govde));
    assert.equal((await cikisYap(b2.govde.kalemIdleri[0]!)).durum, 200);
    assert.deepEqual([await gidenler(e.fasonIsEmriId), await beklenenDonus(e.fasonIsEmriId)], [[5, 5], 10], 'beklenen dönüş giden toplamı');
    assert.deepEqual(ozet(await depoSatirlari(e.id)).map((x) => x[2]), [['kabul-et']], 'gidecek kalmadı, dönüş satırı');
    await karantina();
    const donusler = await o().sahip.sorgu<{ id: number }>("SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason-donus' ORDER BY id", [e.fasonIsEmriId]);
    for (const d of donusler) {
      const k = await fasonKabulu(sip.siparisSatirId, urunNo, 5, e.fasonIsEmriId, d.id);
      assert.equal(k.durum, 200, JSON.stringify(k.govde));
    }
    const karar = await istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.fasonIsEmriId)}/karar`, { serbest: 10 });
    assert.equal(karar.durum, 200, JSON.stringify(karar.govde));
    const tamamla = await fason(e.id, e.fasonIsEmriId, 'fason-tamamla', {});
    assert.equal(tamamla.durum, 200, JSON.stringify(tamamla.govde));
    const giren = await o().vt.okumaTx((db) => fasonGonderimleri(db, [{ isEmriId: e.sonraki, uretimEmriId: e.id, adet: 10 }]));
    assert.equal(giren.get(e.sonraki)?.gonderilebilir, 10, 'sonraki adıma giren');
  });

  test('4746: firmadaki parça, siparişi ve sevkiyat kalemi olmasa da iki listede "Fasondan dönecek" satırıdır; kısmi dönüşte kalanla durur, siparişi açılınca ikinci satır olmaz', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    const firma = (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [f.firmaId]))!.ad;
    const e = await fasonluEmir(f.firmaId);
    assert.equal((await depoSatirlari(e.id)).some((s) => s.anahtar.startsWith('fasonda:')), false, 'gitmemiş parça dönmez');
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 9 })).durum, 200);
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET depo_zamani = now(), depo_kisi_id = $2 WHERE uretim_emri_id = $1 AND kaynak = 'fason'", [e.id, yoneticiId]);
    const satirlar = async () => {
      const l = await depoSatirlari(e.id);
      const al = (x: readonly IsSatiri[]) => x.map((s) => [s.anahtar, s.ozet, s.nereden, s.miktar, s.eylemler.map((y) => y.anahtar)]);
      assert.deepEqual(al((await emirOp(e.id)).isler), al(l), 'iki liste aynı satır');
      return al(l);
    };
    const donecek = (adet: string) => [[`fasonda:${String(e.fasonIsEmriId)}`, 'Fasondan dönecek', firma, adet, ['kabul-et']]];
    assert.deepEqual(await satirlar(), donecek('9'));
    const kabul = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '6', fasonIsi: { isEmriId: e.fasonIsEmriId } }] });
    assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
    assert.deepEqual(await satirlar(), donecek('3'), 'kısmi dönüş işi kapatmaz');
    const operator = (await istek<IslerCevabi>('operator', 'GET', '/stok/isler')).govde.satirlar?.find((s) => s.anahtar === `fasonda:${String(e.fasonIsEmriId)}`);
    assert.deepEqual(operator?.eylemler ?? [], [], 'kabul yetkisi olmayana düğme gitmez');

    const sip = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [sip.siparisSatirId, e.fasonIsEmriId]);
    assert.deepEqual((await satirlar()).map((s) => s[0]), [`siparis:${String(sip.siparisSatirId)}`]);
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 3, e.fasonIsEmriId)).durum, 200);
    assert.equal((await satirlar()).some((s) => String(s[0]).startsWith('fasonda:')), false);
  });

  test('4708: depo listesindeki fason dönüşü siparişsiz de siparişli de kabul edilir; ekranın okuduğu iş, sipariş ve kalem birbirini tutar', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    const gidenEmir = async () => {
      const e = await surenEmir(f.firmaId);
      await e.uret(5);
      const b = await birakFirma(`fason:${String(e.fasonIsEmriId)}`);
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      assert.equal((await cikisYap(b.govde.kalemIdleri[0]!)).durum, 200);
      return e;
    };
    interface Kalem { kalemId: number; is: string; kaynak: string; isEmriId: number | null; adet: string; kabulAdet: string | null; siparisSatirId: number | null }
    const donusKalemleri = async (isEmriId: number) => (await istek<{ satirlar: Kalem[] }>('depo', 'GET', '/stok/depo-sevk')).govde.satirlar
      .filter((k) => k.isEmriId === isEmriId && k.is === 'kabul');
    const acikSiparisler = async (isEmriId: number) => (await istek<AcikSiparisSatirlariCevabi>('depo', 'GET', '/stok/acik-siparis-satirlari')).govde.satirlar.filter((x) => x.isEmriId === isEmriId);
    const kabulEt = (tur: string, satir: object) => istek<{ mesaj?: string }>('depo', 'POST', '/stok/mal-kabul', { tur, irsaliyeNo: '', irsaliyeTarihi: null, satirlar: [satir] });

    const e = await gidenEmir();
    const [kalem, ...baska] = await donusKalemleri(e.fasonIsEmriId);
    assert.deepEqual([baska.length, kalem!.kaynak, Number(kalem!.adet), kalem!.siparisSatirId], [0, 'fason-donus', 5, null]);
    assert.deepEqual(await acikSiparisler(e.fasonIsEmriId), []);
    const is = (await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?isEmriId=${String(e.fasonIsEmriId)}`)).govde.isler.find((x) => x.isEmriId === e.fasonIsEmriId)!;
    assert.equal(is.gonderilen - is.donen, 5);
    const satir = { malzemeId: is.donenKart.malzemeId, miktar: '2', parti: null, ambalaj: null, sevkKalemiId: kalem!.kalemId };
    const issiz = await kabulEt('diger', satir);
    assert.deepEqual([issiz.durum, issiz.govde.mesaj], [400, 'Bu kalem bir fason dönüşüdür; satır aynı fason işine bağlanır.']);
    const ilk = await kabulEt('satin_alma', { ...satir, fasonIsi: { isEmriId: e.fasonIsEmriId } });
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.deepEqual((await donusKalemleri(e.fasonIsEmriId)).map((k) => [Number(k.adet), Number(k.kabulAdet)]), [[5, 2]], 'kısmi kabulde kalem açık kalır');
    const kalan = await kabulEt('satin_alma', { ...satir, miktar: '3', fasonIsi: { isEmriId: e.fasonIsEmriId } });
    assert.equal(kalan.durum, 200, JSON.stringify(kalan.govde));
    assert.deepEqual(await donusKalemleri(e.fasonIsEmriId), []);
    const bekleyen = (await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler')).govde.satirlar.filter((x) => x.isEmriId === e.fasonIsEmriId);
    assert.deepEqual(bekleyen.map((x) => Number(x.miktar)).sort(), [2, 3], 'siparişsiz dönüş sipariş bağı bekler');

    const s = await gidenEmir();
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [siparisSatirId, s.fasonIsEmriId]);
    assert.deepEqual((await acikSiparisler(s.fasonIsEmriId)).map((x) => [x.id, x.malzemeTur]), [[siparisSatirId, 'hizmet']]);
    const [sipKalemi] = await donusKalemleri(s.fasonIsEmriId);
    const siparisli = await kabulEt('satin_alma', { ...satir, miktar: '5', sevkKalemiId: sipKalemi!.kalemId, siparisSatirId, fasonIsi: { isEmriId: s.fasonIsEmriId } });
    assert.equal(siparisli.durum, 200, JSON.stringify(siparisli.govde));
    assert.deepEqual(await donusKalemleri(s.fasonIsEmriId), []);
    assert.equal((await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler')).govde.satirlar.some((x) => x.isEmriId === s.fasonIsEmriId), false);
  });

  test('4708: dönüş siparişin satırından kabul edilince Depo işlerindeki kalemi de düşer; aynı dönüş ikinci kez girmez', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    const gidenEmir = async () => {
      const e = await surenEmir(f.firmaId);
      await e.uret(5);
      const b = await birakFirma(`fason:${String(e.fasonIsEmriId)}`);
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      assert.equal((await cikisYap(b.govde.kalemIdleri[0]!)).durum, 200);
      return e;
    };
    interface Kalem { kalemId: number; is: string; isEmriId: number | null; adet: string; kabulAdet: string | null }
    const kalemler = async (isEmriId: number) => (await istek<{ satirlar: Kalem[] }>('depo', 'GET', '/stok/depo-sevk')).govde.satirlar.filter((k) => k.isEmriId === isEmriId && k.is === 'kabul');
    const donen = async (isEmriId: number) => (await o().sahip.tek<{ n: number }>("SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [isEmriId]))!.n;
    await gidenEmir(); // aynı firmada başka emrin parçası: ikinci kabul onu düşmemeli
    const e = await gidenEmir();
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [siparisSatirId, e.fasonIsEmriId]);
    const [kalem] = await kalemler(e.fasonIsEmriId);
    assert.equal((await fasonKabulu(siparisSatirId, urunNo, 3, e.fasonIsEmriId)).durum, 200);
    assert.deepEqual((await kalemler(e.fasonIsEmriId)).map((k) => [Number(k.adet), Number(k.kabulAdet)]), [[5, 3]]);
    // Firmada 2 kaldı: 5 yazılıp 3'ü bildirilince 2 girer, kalem listeden düşer. 4827: kalemin kabul adedi girilen değil işlenendir (2).
    const son = await istek<{ belge: { id: number } }>('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{
      malzemeId: urunNo, miktar: '5', siparisSatirId, sevkKalemiId: kalem!.kalemId, fasonIsi: { isEmriId: e.fasonIsEmriId, fazlaBildirimi: 3 },
    }] });
    assert.equal(son.durum, 200, JSON.stringify(son.govde));
    assert.deepEqual([await kalemler(e.fasonIsEmriId), await donen(e.fasonIsEmriId)], [[], 5]);
    assert.equal(Number((await o().sahip.tek<{ n: string }>('SELECT kabul_adet AS n FROM sevkiyat_bekleyen WHERE id = $1', [kalem!.kalemId]))!.n), 2);
    const k = await gidenEmir();
    await firmadaRedYap(k.id, f.firmaId, 2);
    const [redli] = await kalemler(k.fasonIsEmriId);
    const redliKabul = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '7', sevkKalemiId: redli!.kalemId, fasonIsi: { isEmriId: k.fasonIsEmriId, fazlaBildirimi: 2 } }] });
    assert.equal(redliKabul.durum, 200, JSON.stringify(redliKabul.govde));
    assert.equal(Number((await o().sahip.tek<{ n: string }>('SELECT kabul_adet AS n FROM sevkiyat_bekleyen WHERE id = $1', [redli!.kalemId]))!.n), 5, 'red dönen 2 parça da geldi: kalem 3 sağlamla açık kalmaz');
    const yine = await Promise.all([fasonKabulu(siparisSatirId, urunNo, 5, e.fasonIsEmriId, kalem!.kalemId), fasonKabulu(siparisSatirId, urunNo, 5, e.fasonIsEmriId)]);
    assert.deepEqual([yine.map((x) => x.durum), await donen(e.fasonIsEmriId)], [[400, 400], 5]);
  });

  // Kalemin üç listedeki hâli: Tüm işlerde aşama ve kabul adedi, Bekleyenlerde var mı, Depo işlerinde kabul adedi (null: yok).
  interface TumSatir { kalemId: number | null; asama: string; depo: { kabulAdet: string | null } | null }
  const ucYer = async (kalemId: number) => {
    const t = (await istek<{ satirlar: TumSatir[] }>('planlama_proje', 'GET', '/sevkiyat/tum-isler?baslangic=2026-01-01&bitis=2099-12-31')).govde.satirlar.find((x) => x.kalemId === kalemId)!;
    const b = (await istek<{ bekleyenler: { id: number }[] }>('planlama_proje', 'GET', '/sevkiyat/bekleyenler')).govde.bekleyenler.some((x) => x.id === kalemId);
    const d = (await istek<{ satirlar: { kalemId: number; kabulAdet: string | null }[] }>('depo', 'GET', '/stok/depo-sevk')).govde.satirlar.find((x) => x.kalemId === kalemId);
    return [t.asama, t.depo?.kabulAdet ?? null, b, d === undefined ? null : Number(d.kabulAdet ?? 0)];
  };

  test('4767: siparişten kabul edilen fason dönüşü Tüm işler, Bekleyenler ve Depo işlerinde beklemez; kısmi kabulde kalan bekler', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    // Dönüş kalemini üç yol açar: gidişin bırakılması, satın almanın teslim yöntemi (firma getirir) ve aynısı bizim aracımızla.
    for (const yol of ['bırakma', 'alım', 'alım, bizim araç'] as const) {
      const e = await surenEmir(f.firmaId);
      await e.uret(5);
      const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
      const { talepId } = (await o().sahip.tek<{ talepId: string }>('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2, miktar = 5 WHERE id = $1 RETURNING talep_id AS "talepId"', [siparisSatirId, e.fasonIsEmriId]))!;
      if (yol === 'bırakma') assert.equal((await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).durum, 200);
      else {
        await o().vt.tx((db) => alimYansit(db, { talepId, talepNo: 'ORN-T-4767', kisiId: yoneticiId, alimlar: [
          { firmaId: f.firmaId, istenenTarih: null, tasima: 'firma', siparisSatiriId: siparisSatirId, uretimEmriId: e.id, isEmriId: e.fasonIsEmriId, malzemeNo: urunNo, adet: '5' }] }));
      }
      const kalemler = await o().sahip.sorgu<{ id: number; yon: string }>('SELECT id, yon FROM sevkiyat_bekleyen WHERE is_emri_id = $1 ORDER BY id', [e.fasonIsEmriId]);
      const [gidis, donus] = ['gidis', 'gelis'].map((y) => kalemler.filter((k) => k.yon === y).map((k) => k.id));
      assert.deepEqual([gidis!.length, donus!.length], [1, 1], yol);
      if (yol !== 'bırakma') assert.equal((await birakFirma(`kalem:${String(gidis![0]!)}`)).durum, 200, 'siparişteki teslim yöntemi gidişi bırakmaz (5416)');
      assert.equal((await cikisYap(gidis![0]!)).durum, 200);
      const biz = yol === 'alım, bizim araç';
      if (biz) await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET tasima = 'biz' WHERE id = $1", [donus![0]!]);
      const bekler = biz ? 'havuzda' : 'depoda';
      const kabulEt = async (adet: number, kalemId?: number) => {
        const c = await fasonKabulu(siparisSatirId, urunNo, adet, e.fasonIsEmriId, kalemId);
        assert.equal(c.durum, 200, `${yol}: ${JSON.stringify(c.govde)}`);
      };
      assert.deepEqual(await ucYer(donus![0]!), [bekler, null, biz, biz ? null : 0], yol);
      await kabulEt(2);
      assert.deepEqual(await ucYer(donus![0]!), [bekler, '2', biz, biz ? null : 2], `${yol}: 3 adet beklenir`);
      // Kalanı kalemden kabul edilse de siparişten gelen 2 ile birlikte tamamdır.
      await kabulEt(3, yol === 'alım' ? donus![0]! : undefined);
      assert.deepEqual(await ucYer(donus![0]!), ['tamamlandi', '5', false, null], yol);
      // Fason adımı tamamlanınca fason dönüşü kalkar, satın almanın alımı kalır: gelmiş mal yeniden beklenmez.
      assert.equal((await terminal(e.id, 'bitir', {})).durum, 200);
      const tamam = await fason(e.id, e.fasonIsEmriId, 'fason-tamamla', {});
      assert.equal(tamam.durum, 200, `${yol}: ${JSON.stringify(tamam.govde)}`);
      const kalkti = (await o().sahip.tek<{ x: boolean }>('SELECT kaldirildi IS NOT NULL AS x FROM sevkiyat_bekleyen WHERE id = $1', [donus![0]!]))!.x;
      assert.equal(kalkti, yol === 'bırakma', yol);
      if (!kalkti) assert.deepEqual(await ucYer(donus![0]!), ['tamamlandi', '5', false, null], `${yol}: adım tamamlandı`);
    }

    // Kalemsiz gidip dönen 5, sonra bırakılan ve gidişi depodan çıkmamış kalemi kapatmaz.
    const e = await surenEmir(f.firmaId);
    await e.uret(5);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [siparisSatirId, e.fasonIsEmriId]);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 5 })).durum, 200);
    assert.equal((await fasonKabulu(siparisSatirId, urunNo, 5, e.fasonIsEmriId)).durum, 200);
    await e.uret(5);
    const gidis = (await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).govde.kalemIdleri[0]!;
    const donus = (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE gidis_bekleyen_id = $1', [gidis]))!.id;
    assert.deepEqual(await ucYer(donus), ['bekliyor', null, false, null], 'gidişi çıkmadı');
    assert.equal((await cikisYap(gidis)).durum, 200);
    assert.deepEqual(await ucYer(donus), ['depoda', null, false, 0], 'gidişi çıktı, dönüşü beklenir');
  });

  test('4767: firmada hurda yazılan parça dönmüş sayılır, kalem onu beklemez', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    await e.uret(5);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2, miktar = 5 WHERE id = $1', [siparisSatirId, e.fasonIsEmriId]);
    assert.equal((await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).durum, 200);
    const kalem = async (yon: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND yon = $2', [e.fasonIsEmriId, yon]))!.id;
    assert.equal((await cikisYap(await kalem('gidis'))).durum, 200);
    assert.equal((await fasonKabulu(siparisSatirId, urunNo, 4, e.fasonIsEmriId)).durum, 200);
    assert.deepEqual(await ucYer(await kalem('gelis')), ['depoda', '4', false, 4]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman) VALUES ($1, 'donus', 0, 1, $2, now())", [e.fasonIsEmriId, yoneticiId]);
    assert.deepEqual(await ucYer(await kalem('gelis')), ['tamamlandi', '5', false, null]);
  });

  test('4767: seferi iptal edilen dönüşün kabulü yeniden bekleyen kalemde görünür; kısmi kabulde iş planda kalır, hepsi gelince kapanır', async () => {
    await karantina();
    const f = await fasonFirmaKur(true);
    const e = await surenEmir(f.firmaId);
    await e.uret(5);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2, miktar = 5 WHERE id = $1', [siparisSatirId, e.fasonIsEmriId]);
    assert.equal((await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).durum, 200);
    const kalemler = async (yon: string) => (await o().sahip.sorgu<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND yon = $2 ORDER BY id DESC', [e.fasonIsEmriId, yon])).map((k) => k.id);
    assert.equal((await cikisYap((await kalemler('gidis'))[0]!)).durum, 200);
    const [ilk] = await kalemler('gelis');
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET tasima = 'biz' WHERE id = $1", [ilk]);
    const tarih = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date + 7, 'YYYY-MM-DD') AS g"))!.g;
    const iseCevir = async (kalem: number) => {
      const c = await istek<{ is: { id: number } }>('depo', 'POST', `/sevkiyat/bekleyenler/${String(kalem)}/ise-cevir`, {
        tarih, tur: 'alim', alisNoktasiId: f.noktaId, birakisNoktasiId: null, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
        alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.is.id;
    };
    const is = await iseCevir(ilk!);
    assert.equal((await fasonKabulu(siparisSatirId, urunNo, 2, e.fasonIsEmriId)).durum, 200);
    assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${String(is)}/iptal-et`)).durum, 200);
    const [yeni] = await kalemler('gelis');
    assert.deepEqual(await ucYer(yeni!), ['havuzda', '2', true, null]);
    const ikinci = await iseCevir(yeni!);
    const isIptal = async () => (await o().sahip.tek<{ iptal: boolean }>('SELECT iptal_edildi IS NOT NULL AS iptal FROM sevkiyat_isi WHERE id = $1', [ikinci]))!.iptal;
    assert.equal((await fasonKabulu(siparisSatirId, urunNo, 1, e.fasonIsEmriId)).durum, 200);
    assert.deepEqual([(await ucYer(yeni!)).slice(0, 2), await isIptal()], [['havuzda', '3'], false]);
    assert.equal((await fasonKabulu(siparisSatirId, urunNo, 2, e.fasonIsEmriId)).durum, 200);
    assert.deepEqual([(await ucYer(yeni!)).slice(0, 2), await isIptal()], [['tamamlandi', '5'], true]);
  });

  test('4769: malzeme siparişinin alımı bütün satırları teslim alınınca kapanır; kısmi teslim ne satırdan ne kalemden kapatır, düzeltme yeniden açar', async () => {
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    const f = await fasonFirmaKur(false);
    await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [f.firmaId]);
    // İki satırlı malzeme siparişi: 5 ve 4 adet.
    const malzemeSiparisi = async () => {
      const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
      const s = (await o().sahip.tek<{ talepId: string; katalogId: string }>(`UPDATE satin_alma_siparis_satiri s SET miktar = 5 FROM satin_alma_talep_kalemi k
        WHERE s.id = $1 AND k.talep_id = s.talep_id AND k.id = s.kalem_id RETURNING s.talep_id AS "talepId", k.katalog_id AS "katalogId"`, [siparisSatirId]))!;
      await o().sahip.sorgu('UPDATE satin_alma_katalog SET malzeme_no = $1 WHERE id = $2', [urunNo, s.katalogId]);
      await o().sahip.sorgu('UPDATE satin_alma_teklif SET firma_id = $1 WHERE talep_id = $2', [f.firmaId, s.talepId]);
      const kalemId = randomUUID();
      await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 2, 'Deneme kalem 2', $3)", [s.talepId, kalemId, s.katalogId]);
      const ikinci = (await o().sahip.tek<{ id: number }>(`INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim)
        SELECT talep_id, teklif_id, $2, 4, 'adet' FROM satin_alma_siparis_satiri WHERE id = $1 RETURNING id`, [siparisSatirId, kalemId]))!.id;
      return { talepId: s.talepId, satirlar: [siparisSatirId, ikinci] as const };
    };
    const kabulEt = async (satirlar: { satir: number; adet: number; kalem?: number }[]) => {
      const c = await istek<{ belge: { id: number } }>('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: satirlar.map((x) => ({
        malzemeId: urunNo, miktar: String(x.adet), siparisSatirId: x.satir, ...(x.kalem === undefined ? {} : { sevkKalemiId: x.kalem }) })) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.belge.id;
    };
    const iptal = async (belge: number) => assert.equal((await istek('depo', 'POST', `/stok/mal-kabuller/${String(belge)}/duzelt`, { satirlar: [] })).durum, 200);
    const alimAc = async (tasima: 'biz' | 'firma') => {
      const { talepId, satirlar } = await malzemeSiparisi();
      await o().vt.tx((db) => alimYansit(db, { talepId, talepNo: 'ORN-T-4769', kisiId: yoneticiId, alimlar: [{ firmaId: f.firmaId, istenenTarih: null, tasima }] }));
      return { kalem: (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE talep_id = $1', [talepId]))!.id, bir: satirlar[0], iki: satirlar[1] };
    };

    for (const tasima of ['biz', 'firma'] as const) {
      const biz = tasima === 'biz';
      const bekler = [biz ? 'havuzda' : 'depoda', null, biz, biz ? null : 0];
      const { kalem, bir, iki } = await alimAc(tasima);
      await kabulEt([{ satir: bir, adet: 5 }]);
      await kabulEt([{ satir: iki, adet: 3 }]);
      assert.deepEqual(await ucYer(kalem), bekler, `${tasima}: ikinci satırın biri gelmedi`);
      const son = await kabulEt([{ satir: iki, adet: 1 }]);
      assert.deepEqual(await ucYer(kalem), ['tamamlandi', null, false, null], tasima);
      await iptal(son);
      assert.deepEqual(await ucYer(kalem), bekler, `${tasima}: düzeltilen teslim yeniden beklenir`);
    }

    // Aynı sipariş Depo işlerindeki kalemden: ilk kısmi kabul kapatmaz, iki satır tek belgede kabul edilir.
    const { kalem, bir, iki } = await alimAc('firma');
    await kabulEt([{ satir: bir, adet: 2, kalem }]);
    assert.deepEqual(await ucYer(kalem), ['depoda', '2.0000', false, 2]);
    const son = await kabulEt([{ satir: bir, adet: 3, kalem }, { satir: iki, adet: 4, kalem }]);
    const kapali = async () => (await o().sahip.tek<{ x: boolean }>('SELECT depo_zamani IS NOT NULL AS x FROM sevkiyat_bekleyen WHERE id = $1', [kalem]))!.x;
    assert.deepEqual([await kapali(), await ucYer(kalem)], [true, ['tamamlandi', '9.0000', false, null]]);
    await iptal(son);
    assert.deepEqual([await kapali(), await ucYer(kalem)], [false, ['depoda', '2.0000', false, 2]]);

    // Logo'da eksik kapatılan siparişin kalanı gelmez, depo onu beklemez.
    await o().sahip.sorgu("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-LOGO-4769', logo_kapatma_durumu = 'gonderildi' WHERE talep_id = (SELECT talep_id FROM satin_alma_siparis_satiri WHERE id = $1)", [bir]);
    assert.deepEqual(await ucYer(kalem), ['tamamlandi', '2.0000', false, null]);

    // Tüm işlerden bırakılan tek satırlık alım: satırdan gelen iki adet düşer, kalan üçü beklenir.
    const tekSatir = (await malzemeSiparisi()).satirlar[0];
    const satirKalemi = (await birakFirma(`alim:${String(tekSatir)}`)).govde.kalemIdleri[0]!;
    await kabulEt([{ satir: tekSatir, adet: 2 }]);
    assert.deepEqual(await ucYer(satirKalemi), ['depoda', '2', false, 2]);
    // Yalnız alım okununca da (taşıması değişen kalemin cevabı) satırdan gelen adet yazar.
    for (const tasima of ['biz', 'firma']) {
      const c = await istek<{ satir: TumSatir }>('planlama_proje', 'POST', `/sevkiyat/kalemler/${String(satirKalemi)}/tasima`, { tasima });
      assert.deepEqual([c.durum, c.govde.satir?.depo?.kabulAdet], [200, '2'], JSON.stringify(c.govde));
    }
    await kabulEt([{ satir: tekSatir, adet: 3 }]);
    assert.deepEqual(await ucYer(satirKalemi), ['tamamlandi', '5', false, null]);

    // Siparişinin satırı okunamayan (teklifi firmasız) alım, kalanı bilinmediği için ilk kabulde kapanır; açık kalıp takılmaz.
    const firmasiz = await alimAc('firma');
    await o().sahip.sorgu('UPDATE satin_alma_teklif SET firma_id = NULL WHERE talep_id = (SELECT talep_id FROM satin_alma_siparis_satiri WHERE id = $1)', [firmasiz.bir]);
    await kabulEt([{ satir: firmasiz.bir, adet: 2, kalem: firmasiz.kalem }]);
    assert.deepEqual(await ucYer(firmasiz.kalem), ['tamamlandi', '2.0000', false, null]);
  });

  test('4769: fason dönüşünü sipariş değil firmadaki parça kapatır; siparişi Logo\'da kapatılsa da firmadaki parça beklenir', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    await e.uret(5);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    const { talepId } = (await o().sahip.tek<{ talepId: string }>('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2, miktar = 5 WHERE id = $1 RETURNING talep_id AS "talepId"', [siparisSatirId, e.fasonIsEmriId]))!;
    await o().vt.tx((db) => alimYansit(db, { talepId, talepNo: 'ORN-T-4769F', kisiId: yoneticiId, alimlar: [
      { firmaId: f.firmaId, istenenTarih: null, tasima: 'firma', siparisSatiriId: siparisSatirId, uretimEmriId: e.id, isEmriId: e.fasonIsEmriId, malzemeNo: urunNo, adet: '5' }] }));
    const kalem = async (yon: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND yon = $2', [e.fasonIsEmriId, yon]))!.id;
    assert.equal((await birakFirma(`kalem:${String(await kalem('gidis'))}`)).durum, 200);
    assert.equal((await cikisYap(await kalem('gidis'))).durum, 200);
    await o().sahip.sorgu("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-LOGO-4769F', logo_kapatma_durumu = 'gonderildi' WHERE talep_id = $1", [talepId]);
    assert.deepEqual(await ucYer(await kalem('gelis')), ['depoda', null, false, 0]);
  });

  test('4699: iki kişi aynı anda gönderir ya da bırakırsa biri 409 alır, parça bir kez gider; geri alınan çıkışın dönüşü kabul edilemez', async () => {
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    await e.uret(5);
    // Adımın kilidi dışarıdan tutulur: iki bırakma da kilitte bekler (kilitsiz bırakma burada beklemeden biterdi), sonra yalnız biri açar.
    const birakis = await Promise.all(await o().vt.tx(async (db) => {
      await islemKilidiAl(db, 'sevkiyat-fason-adimi', e.fasonIsEmriId);
      const ikisi = [birakFirma(`fason:${String(e.fasonIsEmriId)}`), birakFirma(`fason:${String(e.fasonIsEmriId)}`)];
      const bekleyen = async () => (await o().vt.tek<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype = 'advisory' AND pg_backend_pid() <> pid AND $1 = ANY(pg_blocking_pids(pid))",
        [(await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid]))!.n;
      const son = Date.now() + 15_000;
      while (Date.now() < son && await bekleyen() < 2) await new Promise((r) => { setTimeout(r, 10); });
      assert.equal(await bekleyen(), 2, 'iki bırakma da adımın kilidinde');
      return ikisi;
    }));
    assert.deepEqual(birakis.map((c) => c.durum).sort(), [200, 409], JSON.stringify(birakis.map((c) => c.govde)));
    const kalem = birakis.find((c) => c.durum === 200)!.govde.kalemIdleri[0]!;
    // Bırakıldıktan sonra bir parça daha üretilir: giden ve beklenen dönüş 6 olur.
    await e.uret(1);
    const cikislar = await Promise.all([cikisYap(kalem, 6), cikisYap(kalem, 6)]);
    assert.deepEqual(cikislar.map((c) => c.durum).sort(), [200, 409], JSON.stringify(cikislar.map((c) => c.govde)));
    assert.deepEqual([await gidenler(e.fasonIsEmriId), await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), await beklenenDonus(e.fasonIsEmriId)], [[6], 6, 6]);

    // K4: çıkış geri alınınca parça yeniden depoda çıkış bekler, dönüşü hazır değildir; dönüşü kabul edilmiş çıkış geri alınmaz.
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    const donus = (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE gidis_bekleyen_id = $1', [kalem]))!.id;
    const geri = await istek('depo', 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`);
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.equal((await emirOp(e.id)).durumMetni, 'Gidecek 6');
    assert.deepEqual((await depoSatirlari(e.id)).map((s) => [s.aciklama, s.eylemler.map((x) => x.anahtar), s.adetSabit]), [['Sipariş yok', ['sevk-et'], true]], 'son çıkış bekleyen satır siparişi yazar; gidişi yazılmıştır');
    // Gidiş 4'e düzeltilince beklenen dönüş de 4 olur; düzeltilen iki parça yeniden gidecektir.
    const hareket = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [e.fasonIsEmriId]))!.id;
    const duzelt = await fason(e.id, e.fasonIsEmriId, `fason-gidis/${String(hareket)}/duzelt`, { dogruAdet: 4, gerekce: 'Fazla yazıldı' });
    assert.equal(duzelt.durum, 200, JSON.stringify(duzelt.govde));
    assert.equal(await beklenenDonus(e.fasonIsEmriId), 4);
    const sip = await hizmetSiparisi(f.firmaId);
    await karantina();
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId, donus)).durum, 400, 'gitmemiş parçanın dönüşü kabul edilmez');
    // 4708: yazılmış gidişte başka adet sessizce yok sayılmaz, reddedilir; hiçbir şey yazılmaz.
    const sabit = (await depoSatirlari(e.id)).filter((s) => s.adetSabit === true).map((s) => s.miktar);
    const baska = await cikisYap(kalem, 3);
    assert.deepEqual([sabit, baska.durum, baska.govde.mesaj], [['4'], 409, 'Bu gidiş 4 adet olarak yazılmış; 3 adet çıkamaz. Listeyi yenileyin.']);
    assert.equal(await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), 0);
    assert.equal((await cikisYap(kalem, 4)).durum, 200);
    assert.equal((await gidenler(e.fasonIsEmriId)).filter((x) => x > 0).length, 1, 'yeniden çıkış ikinci gidiş yazmaz');
    assert.equal(await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), 4);
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId, donus)).durum, 200);
    assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`)).durum, 409, 'dönüşü kabul edilmiş çıkış geri alınmaz');
  });

  test('5421: çıkışı geri alınan fason partisi, aynı adımdan sonraki parti dönünce de depoda gönderilmeyi bekler', async () => {
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    await karantina();
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    const sip = await hizmetSiparisi(f.firmaId);
    const birak = async () => (await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).govde.kalemIdleri[0]!;
    const depodaki = async () => (await depoSatirlari(e.id)).map((s) => [s.durum, s.miktar, s.eylemler.map((x) => x.anahtar)]);
    const firmada = () => bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id);
    await e.uret(5);
    const ilk = await birak();
    assert.equal((await cikisYap(ilk, 5)).durum, 200);
    assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${String(ilk)}/geri-al`)).durum, 200);
    await e.uret(4);
    assert.equal((await cikisYap(await birak(), 4)).durum, 200);
    const donus = await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId);
    assert.equal(donus.durum, 200, JSON.stringify(donus.govde));
    const bekleyen = [['Gidecek', '5', ['sevk-et']]];
    assert.deepEqual([await depodaki(), await listedeFasonda(e.fasonIsEmriId), await firmada()], [bekleyen, 0, 0], 'ilk parti depodadır');
    assert.equal((await cikisYap(ilk, 5)).durum, 200);
    assert.deepEqual([await depodaki(), await listedeFasonda(e.fasonIsEmriId), await firmada()], [[], 5, 5], 'ilk parti yeniden gider');
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 5, e.fasonIsEmriId)).durum, 200);
    assert.deepEqual([await listedeFasonda(e.fasonIsEmriId), await firmada()], [0, 0]);
  });

  test('5421, 5416: çıkışı geri alınan parti firmadan dönmüş gibi kabul edilmez; yeniden gönderilince kabul edilir, ikinci kez gönderilemez', async () => {
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    await karantina();
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    const sip = await hizmetSiparisi(f.firmaId);
    await e.uret(5);
    const kalem = (await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).govde.kalemIdleri[0]!;
    assert.equal((await cikisYap(kalem, 5)).durum, 200);
    assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`)).durum, 200);
    const donus = () => fasonKabulu(sip.siparisSatirId, urunNo, 5, e.fasonIsEmriId);
    const ret = await donus();
    assert.deepEqual([ret.durum, (await depoSatirlari(e.id)).map((s) => s.miktar)], [400, ['5']], JSON.stringify(ret.govde));
    assert.equal((await cikisYap(kalem, 5)).durum, 200);
    const kabul = await donus();
    assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
    assert.deepEqual(await depoSatirlari(e.id), []);
    assert.equal((await cikisYap(kalem, 5)).durum, 409);
  });

  test('5421: Üretim akışından yazılan gidişin işsiz kalemi, taşıması değişse de dönüşle kapanır', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    const sip = await hizmetSiparisi(f.firmaId);
    await e.uret(5);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 5 })).durum, 200);
    const kalem = () => o().sahip.tek<{ id: number; isId: number | null; acik: boolean }>(
      'SELECT id, is_id AS "isId", kaldirildi IS NULL AS acik FROM sevkiyat_bekleyen WHERE is_emri_id = $1', [e.fasonIsEmriId]);
    const once = (await kalem())!;
    assert.deepEqual([once.isId, once.acik], [null, true]);
    for (const tasima of ['firma', 'biz']) {
      assert.equal((await istek('planlama_proje', 'POST', `/sevkiyat/kalemler/${String(once.id)}/tasima`, { tasima })).durum, 200);
    }
    const donus = await fasonKabulu(sip.siparisSatirId, urunNo, 5, e.fasonIsEmriId);
    assert.equal(donus.durum, 200, JSON.stringify(donus.govde));
    assert.equal((await kalem())!.acik, false);
  });

  // 4708: Gönder penceresinde az adet yazılır, kalan listede bekler. Çıkış Logo'ya giden malzeme fişi açmaz: satın alma irsaliyesi dönüşün
  // mal kabulündendir, gidiş de fiş olsaydı aynı parça iki kez yazılırdı.
  test('4708: 9 üretildi, 4 gönderildi: 5 listede kalır, Logo fişi açılmaz; arşive alınan emirde satır düşer ve çıkış 409', async () => {
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    await e.uret(9);
    const fisler = () => o().vt.okumaTx(async (db) => ({ emrin: await emirlerinMalzemeFisleri(db, [e.id]), hepsi: await malzemeFisiDegisiklikleri(db, { zaman: null, id: 0, sinir: 100_000 }) }));
    const once = await fisler();
    const b1 = await birakFirma((await depoSatirlari(e.id))[0]!.birak!);
    assert.equal((await cikisYap(b1.govde.kalemIdleri[0]!, 4)).durum, 200);
    assert.deepEqual([await gidenler(e.fasonIsEmriId), await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id)], [[4], 4]);
    assert.deepEqual(ozet(await depoSatirlari(e.id)), [['Gidecek', '5', ['fasona-gonder', 'alana-al']]], 'kalan yeniden gönderilebilir');
    assert.deepEqual(await fisler(), once, 'fason çıkışı Logo fişi açmaz, var olanı değiştirmez');

    const b2 = await birakFirma((await depoSatirlari(e.id))[0]!.birak!);
    assert.deepEqual(ozet(await depoSatirlari(e.id)), [['Gidecek', '5', ['sevk-et', 'alana-al']]]);
    const { surum } = (await istek<{ surum: number }>('planlama_proje', 'GET', `/adimli-emirler/${String(e.id)}/arsiv-onizleme`)).govde;
    const arsiv = await istek('planlama_proje', 'POST', `/adimli-emirler/${String(e.id)}/arsive-al`, { surum, onay: true });
    assert.equal(arsiv.durum, 200, JSON.stringify(arsiv.govde));
    assert.deepEqual((await depoSatirlari(e.id)).flatMap((s) => s.eylemler.map((x) => x.anahtar)).filter((a) => a !== 'kabul-et'), [], 'arşive alınan emrin gidişi gönderilmez');
    const ret = await cikisYap(b2.govde.kalemIdleri[0]!, 5);
    assert.equal(ret.durum, 409, JSON.stringify(ret.govde));
    assert.deepEqual(await gidenler(e.fasonIsEmriId), [4]);
  });

  // 4699: siparişle açılan gidiş kalemi üretimden önce emir adediyle durur; satır o kalemi gösterir ve onun anahtarıyla bırakılır.
  test('4699, 5416: siparişin teslim yöntemi gidişi yazmaz: iki yöntemde de kalemin anahtarıyla gönderilir; bırakılınca aynı satır, araç bekliyorsa nedeni yazar; iki liste aynı', async () => {
    const siparisli = async (tasima: 'biz' | 'firma') => {
      const f = await fasonFirmaKur(false);
      const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
      const no = `ORN-SG-${String(siparisSatirId)}`;
      const { talepId } = (await o().sahip.tek<{ talepId: string }>(
        'UPDATE satin_alma_siparis p SET no = $2 FROM satin_alma_siparis_satiri s WHERE s.id = $1 AND p.talep_id = s.talep_id RETURNING p.talep_id AS "talepId"', [siparisSatirId, no]))!;
      const e = await surenEmir(f.firmaId, async ({ id, fasonIsEmriId }) => {
        await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [siparisSatirId, fasonIsEmriId]);
        await o().vt.tx((db) => alimYansit(db, { talepId, talepNo: 'ORN-T', kisiId: yoneticiId,
          alimlar: [{ firmaId: f.firmaId, istenenTarih: '2099-01-01', tasima, siparisSatiriId: siparisSatirId, isEmriId: fasonIsEmriId, uretimEmriId: id, malzemeNo: null, adet: '10' }] }));
      });
      const kalem = (await o().sahip.tek<{ id: number; adet: string }>("SELECT id, adet::text AS adet FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason'", [e.fasonIsEmriId]))!;
      assert.equal(Number(kalem.adet), 10, 'kalem emir adediyle açılır');
      await e.uret(5);
      return { ...e, no, talepId, kalemId: kalem.id };
    };
    const satirlar = async (emirId: number) => {
      const l = (await depoSatirlari(emirId)).map((s) => [s.no, s.durum, s.miktar, s.birak ?? null, s.eylemler.map((x) => x.anahtar)]);
      assert.deepEqual((await emirOp(emirId)).isler.map((s) => [s.no, s.durum, s.miktar, s.birak ?? null, s.eylemler.map((x) => x.anahtar)]), l, 'iki liste aynı satır');
      return l;
    };
    const firma = await siparisli('firma');
    const birakilmamis = (x: { no: string; kalemId: number }) => [[x.no, 'Gidecek', '5', `kalem:${String(x.kalemId)}`, ['fasona-gonder', 'alana-al']]];
    assert.deepEqual(await satirlar(firma.id), birakilmamis(firma));
    assert.deepEqual((await birakFirma(`kalem:${String(firma.kalemId)}`)).govde.kalemIdleri, [firma.kalemId], 'var olan kalem bırakılır, ikincisi açılmaz');
    assert.equal((await cikisYap(firma.kalemId, 5)).durum, 200);
    assert.deepEqual(await gidenler(firma.fasonIsEmriId), [5]);

    const biz = await siparisli('biz');
    assert.deepEqual(await satirlar(biz.id), birakilmamis(biz));
    assert.equal((await istek('planlama_proje', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`kalem:${String(biz.kalemId)}`], tasima: 'biz' })).durum, 200);
    assert.deepEqual(await satirlar(biz.id), [[biz.no, 'Gidecek', '5', null, ['sevk-et', 'alana-al']]]);
    assert.equal((await depoSatirlari(biz.id))[0]!.neden, 'Araca verilemiyor: firmanın haritada yeri yok. Beklenen: sevkiyat.');

    // İptal edilen, başka talebe birleşen ya da Logo'da kapanan sipariş satırda sipariş gibi yazılmaz.
    const siparisNolari = async () => (await emirOp(biz.id)).siparisler!.map((x) => x.no);
    assert.deepEqual(await siparisNolari(), [biz.no]);
    for (const [boz, duzelt] of [
      ["UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE id = $1", "UPDATE satin_alma_talep SET durum = 'siparis_verildi', iptal_nedeni = '' WHERE id = $1"],
      ['UPDATE satin_alma_talep SET birlesen_talep_id = (SELECT id FROM satin_alma_talep WHERE id <> $1 ORDER BY id LIMIT 1) WHERE id = $1', 'UPDATE satin_alma_talep SET birlesen_talep_id = NULL WHERE id = $1'],
      ["UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-1', logo_kapatma_durumu = 'gonderildi' WHERE talep_id = $1", 'UPDATE satin_alma_siparis SET logo_kapatma_durumu = NULL WHERE talep_id = $1'],
    ] as const) {
      await o().sahip.sorgu(boz, [biz.talepId]);
      assert.deepEqual(await siparisNolari(), [], boz);
      await o().sahip.sorgu(duzelt, [biz.talepId]);
    }
    assert.deepEqual(await siparisNolari(), [biz.no]);
  });
  const listedeFasonda = async (isEmriId: number) => (await o().vt.okumaTx(fasonGidisDurumlari)).find((d) => d.isEmriId === isEmriId)?.fasonda;
  const seferler = (f: SiparisFasonu) => f.hareketler.map((h) => [h.yon, h.giden, h.donen, h.depoda, h.firmadaKalan]);

  test('4708: siparişin gidiş ve dönüşleri sefer sefer; firmada kalan iş listesindekiyle aynı, dönüş mal kabul numarasıyla', async () => {
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    const sip = await adimaSiparis(f.firmaId, e.fasonIsEmriId);
    await e.uret(9);
    const bos = await siparisFasonu(sip.talepId);
    assert.deepEqual([toplamlar(bos), bos.hareketler, bos.siparisAdedi], [{ giden: 0, donen: 0, hurda: 0, depoda: 0, firmada: 0, donmeyen: 0 }, [], 10], 'gidiş yokken sıfır kayıtlıdır, satır yok');
    assert.deepEqual(bos.adimlar.map((a) => [a.isEmriId, a.opNo, a.acik, a.siparisSayisi, a.teslimYeri]), [[e.fasonIsEmriId, 20, true, 1, null]]);

    const listedeki = async () => listedeFasonda(e.fasonIsEmriId);
    const git = async (adet: number): Promise<void> => {
      const b = await birakFirma(`fason:${String(e.fasonIsEmriId)}`);
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      const c = await cikisYap(b.govde.kalemIdleri[0]!, adet);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await git(9);
    await karantina();
    const donusKalemi = (await o().sahip.tek<{ id: number }>("SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason-donus'", [e.fasonIsEmriId]))!.id;
    for (const adet of [3, 2]) assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, adet, e.fasonIsEmriId, donusKalemi)).durum, 200);
    const ara = await siparisFasonu(sip.talepId);
    assert.deepEqual(seferler(ara), [['gidis', 9, null, 0, 9], ['donus', null, 3, 0, 6], ['donus', null, 2, 0, 4]]);
    assert.deepEqual([toplamlar(ara), await listedeki()], [{ giden: 9, donen: 5, hurda: 0, depoda: 0, firmada: 4, donmeyen: 0 }, 4]);
    const belgeler = (await o().sahip.sorgu<{ no: string }>(
      'SELECT m.no FROM stok_mal_kabul m JOIN stok_mal_kabul_satiri s ON s.mal_kabul_id = m.id WHERE s.fason_is_emri_id = $1 ORDER BY m.id', [e.fasonIsEmriId])).map((x) => x.no);
    assert.equal(belgeler.length, 2);
    assert.deepEqual(ara.hareketler.map((h) => h.belgeNo).slice(1), belgeler, 'her dönüş kendi mal kabul numarasıyla');

    // Aynı adıma ikinci sipariş: hareket siparişe değil adıma yazılır, iki sipariş de adımın toplamını gösterir ve ortak işaretlenir.
    const ikinci = await adimaSiparis(f.firmaId, e.fasonIsEmriId);
    const [s1, s2] = [await siparisFasonu(sip.talepId), await siparisFasonu(ikinci.talepId)];
    assert.deepEqual([s1.adimlar[0]!.siparisSayisi, s2.adimlar[0]!.siparisSayisi, toplamlar(s2)], [2, 2, toplamlar(s1)]);
    // İptal edilen talebin siparişi ortak sayılmaz.
    await o().sahip.sorgu("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE id = $1", [ikinci.talepId]);
    assert.equal((await siparisFasonu(sip.talepId)).adimlar[0]!.siparisSayisi, 1);
    assert.equal((await acilisFasonlari()).some((x) => x.talepId === ikinci.talepId), false);
  });

  test('4708: Üretim akışından yazılan gidiş depodan çıkana kadar firmada sayılmaz; düzeltilen gidiş eksi satırdır; kapanan adımda firmada kalan yoktur', async () => {
    const f = await fasonFirmaKur(true);
    const e = await surenEmir(f.firmaId);
    const sip = await adimaSiparis(f.firmaId, e.fasonIsEmriId);
    await e.uret(9);
    const g = await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 6 });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const isId = (await o().sahip.tek<{ id: number }>("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason'", [e.fasonIsEmriId]))!.id;
    assert.equal((await istek('planlama_proje', 'POST', `/sevkiyat/isler/${String(isId)}/tetikle`)).durum, 200, 'araç bekleniyor');
    const bekleyen = await siparisFasonu(sip.talepId);
    assert.deepEqual([seferler(bekleyen), toplamlar(bekleyen), await listedeFasonda(e.fasonIsEmriId)],
      [[['gidis', 6, null, 6, 0]], { giden: 6, donen: 0, hurda: 0, depoda: 6, firmada: 0, donmeyen: 0 }, 0]);

    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    const duzelt = await fason(e.id, e.fasonIsEmriId, `fason-gidis/${String(g.govde.hareketId)}/duzelt`, { dogruAdet: 4, gerekce: 'Fazla yazıldı' });
    assert.equal(duzelt.durum, 200, JSON.stringify(duzelt.govde));
    const duzelmis = await siparisFasonu(sip.talepId);
    assert.deepEqual([toplamlar(duzelmis), await listedeFasonda(e.fasonIsEmriId)], [{ giden: 4, donen: 0, hurda: 0, depoda: 4, firmada: 0, donmeyen: 0 }, 0]);
    assert.deepEqual(duzelmis.hareketler.map((h) => [h.yon, h.giden, h.gerekce, h.firmadaKalan]), [['gidis', 6, null, 2], ['gidis-duzeltme', -2, 'Fazla yazıldı', 0]]);

    const kalem = (await o().sahip.tek<{ id: number }>("SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason' AND kaldirildi IS NULL", [e.fasonIsEmriId]))!.id;
    const c = await cikisYap(kalem);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([toplamlar(await siparisFasonu(sip.talepId)).firmada, await listedeFasonda(e.fasonIsEmriId)], [4, 4]);

    // Siparişler listesi açılışta okunur: fason siparişi arttıkça sorgu sayısı artmaz.
    const acilisSorgusu = async (): Promise<number> => {
      const toplam = () => istekBoyutlari().find((b) => b.yontem === 'GET' && b.yol === '/api/satin-alma-acilis')?.toplamSorgu ?? 0;
      await acilisFasonlari();
      await oturumlariTazele(o().vt);
      const once = toplam();
      await acilisFasonlari();
      return toplam() - once;
    };
    const az = await acilisSorgusu();
    const e2 = await surenEmir(f.firmaId);
    const sip2 = await adimaSiparis(f.firmaId, e2.fasonIsEmriId);
    await e2.uret(5);
    assert.equal((await fason(e2.id, e2.fasonIsEmriId, 'fason-gidis', { adet: 5 })).durum, 200);
    assert.equal((await siparisFasonu(sip2.talepId)).giden, 5);
    assert.deepEqual([await acilisSorgusu(), az > 0], [az, true]);

    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 0 WHERE id = $1", [e.fasonIsEmriId]);
    const kapali = await siparisFasonu(sip.talepId);
    assert.deepEqual([kapali.adimlar[0]!.acik, kapali.firmada, kapali.donmeyen, kapali.giden], [false, 0, 4, 4], 'kapanan adımın dönmeyeni firmada beklenmez, ayrı gösterilir');
  });

  // 4827 D4: gönderilebilenden fazla giden, satın alma siparişinde ve üretim emrinin adımında aynı sayıyla görünür; adımda bildirilen dönüş fazlası da.
  test('4827: gidiş aşımı siparişte ve adımda onaylayanıyla görünür, önceki adım sayılınca kalkar; onayı olmayan aşım açık kalır', async () => {
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    const sip = await adimaSiparis(f.firmaId, e.fasonIsEmriId);
    await e.uret(5);
    const adimdaki = async () => (await istek<AdimliEmirCevabi>('depo', 'GET', `/adimli-emirler/${String(e.id)}`)).govde.emir.isEmirleri.find((i) => i.id === e.fasonIsEmriId)!.fason!.gidisFazlasi;
    const ikisi = async () => {
      const [siparis, adim] = [(await siparisFasonu(sip.talepId)).adimlar[0]!.gidisFazlasi, await adimdaki()];
      assert.deepEqual(siparis, adim, 'sipariş ve üretim emri aynı fazlayı gösterir');
      return adim;
    };
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 5 })).durum, 200);
    assert.equal(await ikisi(), undefined, 'gönderilebilen kadar giden fazla değildir');
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 2, engelOnayi: true })).durum, 200);
    const g = await ikisi();
    assert.deepEqual([g?.gonderilebilir, g?.giden, g?.fazla, g?.onay?.kisiAd], [5, 7, 2, 'Deneme depo']);
    await e.uret(1);
    assert.equal((await ikisi())?.fazla, 1, 'önceki adım sayıldıkça azalır');
    await o().sahip.sorgu("ALTER TABLE emir_adimi_kural_gecisi DISABLE TRIGGER USER");
    await o().sahip.sorgu("UPDATE emir_adimi_kural_gecisi SET kural = 'fason-sira' WHERE is_emri_id = $1", [e.fasonIsEmriId]);
    await o().sahip.sorgu("ALTER TABLE emir_adimi_kural_gecisi ENABLE TRIGGER USER");
    assert.deepEqual(await ikisi(), { gonderilebilir: 6, giden: 7, fazla: 1, onay: null }, 'onayı olmayan aşım kabul edilmiş görünmez');
    await e.uret(1);
    assert.equal(await ikisi(), undefined, 'önceki adım tam sayılınca kendiliğinden kalkar');
    await o().sahip.sorgu('ALTER TABLE emir_adimi_kural_gecisi DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE emir_adimi_kural_gecisi SET kural = 'fason-gidis-asimi', kisi_id = $2 WHERE is_emri_id = $1", [e.fasonIsEmriId, yoneticiId]);
    await o().sahip.sorgu('ALTER TABLE emir_adimi_kural_gecisi ENABLE TRIGGER USER');
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 1, engelOnayi: true })).durum, 200);
    const son = await ikisi();
    assert.deepEqual([son?.fazla, son?.onay?.kisiAd], [1, 'Deneme depo'], 'iki onaydan sonuncusu yazar');
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await db.sorgu('UPDATE uretim_emri SET ust_kayit = true WHERE id = $1', [e.id]);
      await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    });
    assert.equal((await siparisFasonu(sip.talepId)).adimlar[0]!.gidisFazlasi, undefined, 'partilere dağıtılmış emrin adedi partilerindedir, ölçülmez');
  });

  test('4827: adımın dönüş fazlası siparişe bağlı ve bağsız bildirimleri birlikte gösterir; adımdan verilen kabul siparişte de geçerlidir', async () => {
    await karantina();
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    const sip = await adimaSiparis(f.firmaId, e.fasonIsEmriId);
    await e.uret(9);
    const ozeti = async () => (await istek<AdimliEmirCevabi>('depo', 'GET', `/adimli-emirler/${String(e.id)}`)).govde.emir.isEmirleri.find((i) => i.id === e.fasonIsEmriId)!.fason!.donusFazlasi;
    const don = async (adet: number, fazlaBildirimi: number, ek: object): Promise<void> => {
      const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: String(adet), fasonIsi: { isEmriId: e.fasonIsEmriId, fazlaBildirimi }, ...ek }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 4 })).durum, 200);
    assert.equal(await ozeti(), undefined);
    await don(5, 1, { siparisSatirId: sip.siparisSatirId });
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 4 })).durum, 200);
    await don(6, 2, {});
    const oku = async (sorgu: string) => (await istek<FazlaAyrintisiCevabi>('depo', 'GET', `/stok/fazla?${sorgu}`)).govde;
    const adim = await oku(`isEmriId=${String(e.fasonIsEmriId)}&adim=evet`);
    assert.deepEqual([(await ozeti())?.bildirilen, (await ozeti())?.durum, adim.ozet?.bildirilen, adim.bildirimIdler.length], [3, 'acik', 3, 2]);
    const sonrakiAdim = (await istek<AdimliEmirCevabi>('depo', 'GET', `/adimli-emirler/${String(e.id)}`)).govde.emir.isEmirleri.find((i) => i.id === e.sonraki)!;
    assert.deepEqual([sonrakiAdim.fason === null, sonrakiAdim.fason?.donusFazlasi], [false, undefined], 'fazla yalnız kendi adımında');
    assert.equal((await oku(`isEmriId=${String(e.fasonIsEmriId)}`)).ozet?.bildirilen, 2, 'depo işinde siparişin bildirimi ikinci kez sayılmaz');
    const c = await istek<FazlaAyrintisiCevabi>('depo', 'POST', '/stok/fazla/dogru', { isEmriId: e.fasonIsEmriId, adim: 'evet', fazla: null, bildirimIdler: adim.bildirimIdler });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.ozet?.bildirilen, c.govde.ozet?.durum], [3, 'kabul'], 'cevap iki bildirimi de taşır');
    assert.deepEqual([(await ozeti())?.bildirilen, (await ozeti())?.durum, (await oku(`siparisSatirId=${String(sip.siparisSatirId)}`)).ozet?.durum], [3, 'kabul', 'kabul']);
  });

  test('4699: firması seçilmemiş fason adımı üretilen adetle görünür, bırakma düğmesi yoktur', async () => {
    const e = await surenEmir(null);
    await e.uret(5);
    const l = await depoSatirlari(e.id);
    assert.deepEqual(l.map((s) => [s.durum, s.miktar, s.nereye, s.birak ?? null, s.eylemler.map((y) => y.anahtar)]), [['Firma seçilmedi', '5', null, null, ['alana-al']]]);
    assert.deepEqual((await emirOp(e.id)).isler.map((s) => [s.anahtar, s.durum, s.miktar]), l.map((s) => [s.anahtar, s.durum, s.miktar]));
  });

  // K4: dönüşü kısmen kabul edilmiş, depoda kapanmış ya da işe alınmış gidişin düzeltilmesi o dönüşün adedine dokunmaz.
  test('4699: gidiş düzeltilince kabulü başlamış, kapanmış ya da işe alınmış dönüş kalemi değişmez', async () => {
    const f = await fasonFirmaKur(true);
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    const isId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, alis_noktasi_id, agirlik_kilogram, palet_sayisi) VALUES (current_date, current_date, 'alim', $1, 0, 1) RETURNING id", [f.noktaId]))!.id;
    for (const [ad, sutunlar, deger, beklenen] of [
      ['dokunulmamış', 'kabul_adet = $2', null, 4],
      ['kabulü başlamış', 'kabul_adet = $2', 1, 6],
      ['kapanmış', 'depo_zamani = now(), depo_kisi_id = $2', yoneticiId, 6],
      ['işe alınmış', 'is_id = $2', isId, 6],
    ] as const) {
      const e = await surenEmir(f.firmaId);
      await e.uret(6);
      const kalem = (await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).govde.kalemIdleri[0]!;
      assert.equal((await cikisYap(kalem, 6)).durum, 200);
      assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`)).durum, 200);
      await o().sahip.sorgu(`UPDATE sevkiyat_bekleyen SET ${sutunlar} WHERE gidis_bekleyen_id = $1`, [kalem, deger]);
      const hareket = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [e.fasonIsEmriId]))!.id;
      const duzelt = await fason(e.id, e.fasonIsEmriId, `fason-gidis/${String(hareket)}/duzelt`, { dogruAdet: 4, gerekce: 'Fazla yazıldı' });
      assert.equal(duzelt.durum, 200, JSON.stringify(duzelt.govde));
      assert.equal(await beklenenDonus(e.fasonIsEmriId), beklenen, ad);
    }
  });
});
