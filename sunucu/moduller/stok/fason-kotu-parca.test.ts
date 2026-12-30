import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimGirisiCevabi } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { emirBaslat, emirBitir, emirSayim } from '../uretim-emirleri/disari.ts';
import { sorguSayisi, yaristir } from './fason-adet-ortak.test.ts';
import { fasonGidisleri } from './servis/fason-gidis.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { fasonaGidecekYerleri } from './servis/parca-yeri.ts';
import { statuTasi } from './servis/uretim.ts';
import { hareketYaz } from './sorgular.ts';
import { type Cevap, type Emir, type EmirGirdisi, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

// 5432 (karar 28.12): sağlam parça yetmezken işin kırmızısı ya da kararını bekleyeni varsa fasona gidiş yazılmaz; ileti gönderilebilecek adedi
// ve kalanların nedenini söyler. Kötü parça yoksa eksik bugünkü gibi uyarıyla geçer (4000). Veriler uydurmadır (ORN-).
type Kotu = 'karar_bekliyor' | 'red';
type Adet = Partial<Record<KaliteDurumu, number>>;
const hazir = (c: Cevap): number | undefined => (c.govde as { ayrinti?: { hazirAdet?: number } }).ayrinti?.hazirAdet;
const yediGider = (nedenler: string): string => `Gönderilemedi: 7 adet gönderilebilir. ${nedenler}.`;

describe('sağlam yetmezken fasona gidiş (gerçek PostgreSQL)', { timeout: 400_000 }, () => {
  const { o, ekle, istek, kisi, emir, uretilen, urunGir, cevir, firma, firmaKonumu, gidis, gonder, olur, donus, yerde, istasyonda, denge, oda, rafaKoy } = sartliFasonOrtami('stok_fason_kotu_parca');
  const adet = (e: Emir, a: Adet): Adet => Object.fromEntries(Object.entries(a).map(([k, n]) => [k, n / e.birim]));
  const firmada = async (e: Emir, f: number): Promise<Adet> => adet(e, await yerde(e, { firma: f }, e.parti));
  // Gidişin dokunabileceği her şey: stok, hareket, fason kaydı, adımlar ve emrin sürümü.
  const iz = (e: Emir): Promise<unknown[]> => o().vt.sorgu(
    `SELECT (SELECT json_agg(x ORDER BY x::text) FROM (SELECT konum_id, parti_id, statu_id, kalite_durumu, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0) x) AS stok,
       (SELECT count(*) FROM stok_hareketi WHERE malzeme_id = $1) AS hareket,
       (SELECT count(*) FROM uretim_emirleri_fason_hareketi f JOIN uretim_emirleri_is_emri i ON i.id = f.is_emri_id WHERE i.uretim_emri_id = $2) AS fason,
       (SELECT json_agg(json_build_array(id, op_no, durum) ORDER BY id) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $2) AS adimlar,
       (SELECT surum FROM uretim_emri WHERE id = $2) AS surum`, [e.malzeme, e.id]);
  // Gidiş reddedilir ve iz bırakmaz; hemen ardından gönderilebilecek adet gider.
  async function reddedilir(e: Emir, f: number, istenen: number, beklenen: { hazir: number; ileti?: string; giden?: Adet }, ek: object = {}): Promise<void> {
    const once = await iz(e);
    const c = await gidis(e, istenen, ek);
    assert.deepEqual([c.durum, hazir(c)], [409, beklenen.hazir], JSON.stringify(c.govde));
    if (beklenen.ileti !== undefined) assert.equal(c.govde.mesaj, beklenen.ileti);
    assert.deepEqual(await iz(e), once);
    if (beklenen.hazir === 0) return;
    const [onceki, [tasinamayan]] = [await firmada(e, f), await gonder(e, beklenen.hazir)];
    const giden = Object.fromEntries(Object.entries(await firmada(e, f)).map(([k, n]) => [k, n - (onceki[k as KaliteDurumu] ?? 0)]));
    assert.deepEqual([tasinamayan, giden], [0, beklenen.giden ?? { serbest: beklenen.hazir }]);
  }
  const konumAc = (tur: string): Promise<number> => ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KP-' || upper($1::text), $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [randomUUID().slice(0, 8), tur]);
  const karantina = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'karantina' AND aktif ORDER BY id LIMIT 1"))!.id;
  async function yolla(e: Emir, n: number, kaliteDurumu: KaliteDurumu, hedef: number, al: boolean): Promise<void> {
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: String(n * e.birim), statuId: e.statu, partiId: e.parti, kaliteDurumu, kaynak: { konumId: e.ist.konum }, hedef: { konumId: hedef }, uretimEmriId: e.id,
      kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    if (al) await olur(istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(n * e.birim) }));
  }
  // İşin istasyondaki parçası stoktan düşer ya da hurda konumuna ayrılır.
  const dus = (e: Emir, n: number, kalite: KaliteDurumu = 'serbest', hurda: number | null = null): Promise<void> => o().vt.tx(async (db) => {
    const [anahtar, miktar] = [{ malzemeId: e.malzeme, partiId: e.parti, statuId: e.statu, kaliteDurumu: kalite }, BigInt(n * e.birim * 1000)];
    await hareketYaz(db, hareket({
      tur: hurda === null ? 'cikis' : 'transfer', malzemeId: e.malzeme, miktar: String(n * e.birim), kisiId: (await kisi('yonetici')).id, partiId: e.parti, partiSecimi: 'kisi', kaynakKonumId: e.ist.konum,
      hedefKonumId: hurda, kaynakStatuId: e.statu, hedefStatuId: hurda === null ? null : e.statu, kaynakKaliteDurumu: kalite, hedefKaliteDurumu: hurda === null ? null : kalite,
      cikisNedeni: hurda === null ? 'fire' : null, uretimEmriId: e.id, aciklama: 'ORN fire',
    }));
    await bakiyeDegistir(db, { ...anahtar, konumId: e.ist.konum, fark: -miktar });
    if (hurda !== null) await bakiyeDegistir(db, { ...anahtar, konumId: hurda, fark: miktar, ilkGiris: '2026-12-01T08:00:00Z' });
  });
  async function bol(e: Emir, partiler: number[]): Promise<Emir[]> {
    const { surum } = (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    const c = await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: partiler.map((n) => ({ adet: n })) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return Promise.all(c.govde.altEmirIdleri.map(async (id) => ({ ...e, id, op20: await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [id]) })));
  }

  for (const rota of ['girdisiz', 'girdili'] as const) {
    const kur = async (serbest: number, sartli = 0, diger: Partial<Record<Kotu, number>> = {}, ek: Partial<EmirGirdisi> = {}): Promise<{ e: Emir; f: number }> => {
      const f = await firma();
      return { e: await uretilen({ firma: f, rota, ...ek }, serbest, sartli, diger), f };
    };
    const kotuler: [Partial<Record<Kotu, number>>, string][] = [[{ red: 3 }, '3 parça kırmızı'], [{ karar_bekliyor: 3 }, '3 parça kararını bekliyor'], [{ red: 2, karar_bekliyor: 1 }, '2 parça kırmızı, 1 parça kararını bekliyor']];
    for (const [kotu, neden] of kotuler) test(`7 sağlam, ${neden}, 10 gönder: yazılmaz: ${rota}`, async () => {
      const { e, f } = await kur(7, 0, kotu);
      await reddedilir(e, f, 10, { hazir: 7, ileti: yediGider(neden) });
      assert.deepEqual(adet(e, await istasyonda(e)), kotu);
      await denge();
    });
    test(`kalan parça kararla serbest kalınca gider: ${rota}`, async () => {
      const { e, f } = await kur(7, 0, { red: 3 });
      await reddedilir(e, f, 10, { hazir: 7 });
      await cevir(e, e.ist.konum, 'red', 'serbest', 3);
      assert.deepEqual([(await gonder(e, 3))[0], await firmada(e, f)], [0, { serbest: 10 }]);
      await denge();
    });
    // Gerçek uygunsuzluk kaydı işin 3 parçasını ayırır; dönen işlev kaydı parçayı serbest bırakarak kapatır.
    const uygunsuzluk = async (e: Emir): Promise<() => Promise<void>> => {
      const no = `ORN-${randomUUID().slice(0, 8)}`;
      const { lot } = (await o().vt.tek<{ lot: string }>('SELECT lot_no AS lot FROM stok_parti WHERE id = $1', [e.parti]))!;
      const govde = { no, durum: 'Açık', emir: '', lot, miktar: String(3 * e.birim) };
      // Kayıt lotun hangi hâlini ayıracağını seçmez; lotta yalnız işlenen parça kalsın.
      if (rota === 'girdili') await dus({ ...e, statu: null }, 14);
      const c = await istek<{ surum: number }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${no}/yaz`, { govde, surum: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return () => olur(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${no}/onayla`, {
        govde: { ...govde, durum: 'Kapalı', mrb: 'Olduğu gibi kullan' }, surum: c.govde.surum, serbestMiktarlar: [{ partiId: e.parti, miktar: String(3 * e.birim) }] }));
    };
    test(`uygunsuzluk kaydıyla ayrılan parça durdurur, kayıt kapanınca gider: ${rota}`, async () => {
      const { e, f } = await kur(10);
      const kapat = await uygunsuzluk(e);
      await reddedilir(e, f, 10, { hazir: 7, ileti: yediGider('3 parça kırmızı') });
      await kapat();
      assert.deepEqual([(await gonder(e, 3))[0], await firmada(e, f)], [0, { serbest: 10 }]);
      await denge();
    });
    test(`şartlı parça sağlam sayılır: ${rota}`, async () => {
      const { e, f } = await kur(5, 3, { red: 2 });
      await reddedilir(e, f, 9, { hazir: 8, giden: { serbest: 5, sartli: 3 } });
      await denge();
    });
    test(`sağlam hiç yoksa ileti bunu söyler: ${rota}`, async () => {
      const { e, f } = await kur(0, 0, { red: 2, karar_bekliyor: 1 });
      await reddedilir(e, f, 2, { hazir: 0, ileti: 'Gönderilemedi: gönderilebilecek sağlam parça yok. 2 parça kırmızı, 1 parça kararını bekliyor.' });
    });
    test(`kötü parça yoksa stokta bulunamayan bugünkü gibi uyarıyla geçer: ${rota}`, async () => {
      const { e, f } = await kur(10);
      await dus(e, 3);
      assert.deepEqual([(await gonder(e, 10))[0], await firmada(e, f)], [3, { serbest: 7 }]);
      await denge();
    });
    test(`kırmızının yanında stokta bulunamayan da varsa yazılmaz; kırmızı hurdaya ayrılınca uyarıyla geçer: ${rota}`, async () => {
      const { e, f } = await kur(9, 0, { red: 1 });
      await dus(e, 2);
      const c = await gidis(e, 10);
      assert.deepEqual([c.durum, hazir(c), c.govde.mesaj], [409, 7, yediGider('1 parça kırmızı, 2 parça stokta bulunamadı')]);
      await dus(e, 1, 'red', await konumAc('hurda'));
      assert.deepEqual([(await gonder(e, 9))[0], await firmada(e, f)], [2, { serbest: 7 }]);
      await denge();
    });
    test(`hatalı sayılıp kendi lotuna ayrılan parça kalan gidişi durdurmaz: ${rota}`, async () => {
      const f = await firma();
      const e = await emir({ firma: f, rota });
      const operator = await kisi('operator');
      await o().vt.tx((db) => emirBaslat(db, operator, e.id));
      await o().vt.tx((db) => emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 8 }), { ilkParca: 'gerekmez' }));
      if (rota === 'girdisiz') { await urunGir(e, 8); e.parti = await ekle('SELECT id FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2', [e.id, e.malzeme]); }
      const h = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 2 });
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      await o().vt.tx((db) => emirBitir(db, operator, e.id, undefined));
      const lot = `ORN-${randomUUID().slice(0, 8)}-H`;
      const hataliLot = await ekle('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet, hatali_kaydi_id) VALUES ($1, 9, $2, $3, $4, 2, $5) RETURNING id', [e.id, e.malzeme, operator.id, lot, h.govde.kayitId]);
      const parti = await ekle('INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, refakat_partisi_id, acan_kisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id', [e.malzeme, lot, e.id, hataliLot, operator.id]);
      await o().vt.tx(async (db) => {
        await hareketYaz(db, hareket({ tur: 'sayim_fazla', malzemeId: e.malzeme, miktar: String(2 * e.birim), kisiId: operator.id, partiId: parti, partiSecimi: 'kisi', hedefKonumId: e.ist.konum, hedefStatuId: e.statu, hedefKaliteDurumu: 'karar_bekliyor' }));
        await bakiyeDegistir(db, { malzemeId: e.malzeme, konumId: e.ist.konum, partiId: parti, statuId: e.statu, kaliteDurumu: 'karar_bekliyor', fark: BigInt(2 * e.birim * 1000) });
      });
      await dus(e, 1);
      assert.deepEqual([(await gonder(e, 8))[0], await firmada(e, f)], [1, { serbest: 7 }]);
    });
    for (const [ad, al] of [['karantinada', true], ['karantinaya yolda', false]] as const) test(`kırmızı ${ad}: ${rota}`, async () => {
      const { e, f } = await kur(7, 0, { red: 3 });
      await yolla(e, 3, 'red', await karantina(), al);
      await reddedilir(e, f, 10, { hazir: 7, ileti: yediGider('3 parça kırmızı') });
      await denge();
    });
    for (const yer of ['depoda', 'sevkiyat alanında'] as const) test(`kırmızı ${yer}: ${rota}`, async () => {
      const { e, f } = await kur(10);
      const konum = yer === 'depoda' ? await oda() : await konumAc('sevkiyat');
      if (yer === 'depoda') await rafaKoy(e, konum, 3, 'serbest'); else await yolla(e, 3, 'serbest', konum, true);
      await cevir(e, konum, 'serbest', 'red', 3);
      await reddedilir(e, f, 10, { hazir: 7, ileti: yediGider('3 parça kırmızı') });
      await denge();
    });
    test(`kalitesini emirsiz hareket değiştiren parça da sayılır: ${rota}`, async () => {
      const { e, f } = await kur(10);
      await cevir(e, e.ist.konum, 'serbest', 'red', 3, true);
      await reddedilir(e, f, 10, { hazir: 7, ileti: yediGider('3 parça kırmızı') });
      await denge();
    });
    test(`başka işin aynı istasyondaki kırmızısı durdurmaz: ${rota}`, async () => {
      const { e, f } = await kur(10, 0, {}, { lotAdedi: 30 });
      await dus(e, 3);
      await uretilen({ firma: f, rota, ist: e.ist, ...(rota === 'girdili' ? { parti: e.parti } : {}) }, 7, 0, { red: 3 });
      const c = await gidis(e, 10);
      assert.deepEqual([c.durum, c.govde.tasinamayan], [200, 3], JSON.stringify(c.govde));
      await denge();
    });
    test(`bölünmüş iş: üst işin ortak kırmızısı durdurur: ${rota}`, async () => {
      const { e, f } = await kur(7, 0, { red: 3 });
      const [a, b] = await bol(e, [4, 6]);
      assert.equal((await gonder(a!, 4))[0], 0);
      await reddedilir(b!, f, 6, { hazir: 3, ileti: 'Gönderilemedi: 3 adet gönderilebilir. 3 parça kırmızı.' });
      await denge();
    });
    test(`bölünmüş iş: kardeş partinin kendi kırmızısı durdurmaz: ${rota}`, async () => {
      const f = await firma();
      const e = await emir({ firma: f, rota });
      const partiler = await bol(e, [4, 6]);
      const operator = await kisi('operator');
      for (const [i, n] of [4, 6].entries()) {
        const p = partiler[i]!;
        await o().vt.tx((db) => emirBaslat(db, operator, p.id));
        await o().vt.tx((db) => emirSayim(db, operator, p.id, sayimGovdesi.parse({ tur: 'saglam', adet: n }), { ilkParca: 'gerekmez' }));
        await o().vt.tx((db) => emirBitir(db, operator, p.id, undefined));
        if (rota === 'girdisiz') { await urunGir(p, n); p.parti = await ekle('SELECT id FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2', [p.id, p.malzeme]); }
      }
      const [a, b] = partiler;
      await cevir(b!, b!.ist.konum, 'serbest', 'red', 2);
      await dus(a!, 1);
      assert.equal((await gonder(a!, 4))[0], 1);
      await reddedilir(b!, f, 6, { hazir: 4 });
      await denge();
    });
    test(`bu adımdan dönmüş kötü parça kalan gidişi durdurmaz: ${rota}`, async () => {
      const { e, f } = await kur(10, 0, {}, { model: 'karantina' });
      await gonder(e, 5);
      await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'red', 2);
      await olur(donus(e, 5));
      // Dönenin kararı yerinde verilir: üç bekleyenden biri kırmızı, biri serbest olur.
      if (rota === 'girdisiz') for (const kalite of ['red', 'serbest'] as const) await cevir(e, await karantina(), 'karar_bekliyor', kalite, 1);
      await dus(e, 1);
      assert.equal((await gonder(e, 5))[0], 1);
      await denge();
    });
    // Hiç gitmemiş kırmızı, dönenle aynı karantinada durur; dönenin sağlamı oradan çıkınca kırmızı dönen sanılmaz.
    for (const [ilk, son, hazirAdet] of [[7, 3, 0], [4, 6, 3]] as const) test(`karantinadaki gitmemiş kırmızı, ${String(ilk)} parça dönüp çıktıktan sonra da durdurur: ${rota}`, async () => {
      const { e, f } = await kur(7, 0, { red: 3 }, { model: 'karantina' });
      const k = await karantina();
      await yolla(e, 3, 'red', k, true);
      assert.equal((await gonder(e, ilk))[0], 0);
      await olur(donus(e, ilk));
      if (rota === 'girdisiz') {
        await cevir(e, k, 'karar_bekliyor', 'serbest', ilk);
        const sonraki = await ekle('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id JOIN uretim_emirleri_is_emri i ON i.makine_id = m.id WHERE i.id = $1', [e.op30]);
        await yolla({ ...e, ist: { ...e.ist, konum: k } }, ilk, 'serbest', sonraki, true);
      }
      await reddedilir(e, f, son, { hazir: hazirAdet });
      await denge();
    });
    test(`kırmızı istasyonda, dönenler karantinadayken de durdurur: ${rota}`, async () => {
      const { e, f } = await kur(7, 0, { red: 3 }, { model: 'karantina' });
      assert.equal((await gonder(e, 7))[0], 0);
      await olur(donus(e, 7));
      await reddedilir(e, f, 3, { hazir: 0 });
      await denge();
    });
    test(`aynı anda iki gidiş sağlamı aşmaz, sığmayan reddedilir: ${rota}`, async () => {
      const { e, f } = await kur(7, 0, { red: 3 });
      const c = await yaristir(() => [gidis(e, 5), gidis(e, 5)]);
      assert.deepEqual(c.map((x) => [x.durum, hazir(x)]).toSorted((x, y) => Number(x[0]) - Number(y[0])), [[200, undefined], [409, 2]]);
      assert.deepEqual(await firmada(e, f), { serbest: 5 });
      await denge();
    });
    test(`gidişle aynı anda verilen karar: ya önce ya sonra yazılmış gibi: ${rota}`, async () => {
      const { e, f } = await kur(10);
      const kapat = await uygunsuzluk(e);
      const [c] = await yaristir(() => [gidis(e, 10), kapat()]);
      assert.deepEqual([c.durum, hazir(c), await firmada(e, f)], c.durum === 200 ? [200, undefined, { serbest: 10 }] : [409, 7, {}]);
      await denge();
    });
    test(`üretim girişi tablosu: gidiş reddedilince kayıttaki öteki operasyon da yazılmaz: ${rota}`, async () => {
      const { e } = await kur(6, 0, { red: 3 });
      const tablo = await istek<UretimGirisiCevabi>('yonetici', 'GET', '/stok/uretim-girisi-tablosu?suzgec=hepsi&sayfaBoyu=200');
      const op = (no: number) => tablo.govde.satirlar.find((s) => s.emirId === e.id)!.operasyonlar.find((x) => x.opNo === no)!;
      const once = await iz(e);
      const c = await istek('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', {
        operasyonlar: [{ isEmriId: op(10).isEmriId, saglam: { eski: op(10).saglam, yeni: 10 } }, { isEmriId: e.op20, giden: { eski: op(20).giden, yeni: 10 } }],
        operatorId: (await kisi('operator')).id, tarih: null, neden: 'ORN deneme', hurdaNedeniId: null, onaylanan: [],
      });
      assert.equal(c.durum, 409, JSON.stringify(c.govde));
      assert.match(c.govde.mesaj ?? '', /^OP 20: Gönderilemedi: \d+ adet gönderilebilir\. 3 parça kırmızı/);
      assert.deepEqual(await iz(e), once);
    });
    test(`depo çıkışı: gidiş reddedilince kalem havuzda kalır, gönderilebilecek adet çıkar: ${rota}`, async () => {
      const { e, f } = await kur(7, 0, { red: 3 });
      const b = await istek<{ kalemIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`fason:${String(e.op20)}`], tasima: 'firma' });
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      const kalemler = (): Promise<unknown[]> => o().vt.sorgu('SELECT to_jsonb(b) AS b FROM sevkiyat_bekleyen b WHERE is_emri_id = $1 ORDER BY id', [e.op20]);
      const cikis = (n: number) => istek('yonetici', 'POST', `/stok/depo-sevk/${String(b.govde.kalemIdleri[0])}/cikis`, { adet: n });
      const once = [await iz(e), await kalemler()];
      const c = await cikis(10);
      const { no } = (await o().vt.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e.id]))!;
      assert.deepEqual([c.durum, hazir(c), c.govde.mesaj], [409, 7, `${no} OP 20: ${yediGider('3 parça kırmızı')}`]);
      assert.deepEqual([await iz(e), await kalemler()], once);
      await olur(cikis(7));
      assert.deepEqual(await firmada(e, f), { serbest: 7 });
      await denge();
    });
  }

  const elle = (e: Emir, n: number): Promise<void> => olur(istek('yonetici', 'POST', '/stok/cikis', {
    malzemeId: e.malzeme, konumId: e.ist.konum, partiId: e.parti, miktar: String(n * e.birim), cikisNedeni: 'uretime_sarf', uretimEmriId: e.id, aciklama: 'ORN elle' }));
  for (const [once, sonra] of [[0, 3], [3, 0], [10, 0]] as const) test(`elle verilen malzeme (sayımdan önce ${String(once)}, sonra ${String(sonra)} adetlik): ondan üretilen sağlam sayılır, kırmızının yerini tutmaz`, async () => {
    const f = await firma();
    const e = await emir({ firma: f });
    const operator = await kisi('operator');
    if (once > 0) await elle(e, once);
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    await o().vt.tx((db) => emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 10 }), { ilkParca: 'gerekmez' }));
    await o().vt.tx((db) => emirBitir(db, operator, e.id, undefined));
    if (once < 10) await cevir(e, e.ist.konum, 'serbest', 'red', 3);
    if (sonra > 0) await elle(e, sonra);
    if (once === 10) { assert.equal((await gonder(e, 10))[0], 0); return; }
    const c = await gidis(e, 10);
    assert.deepEqual([c.durum, hazir(c)], [409, 7], JSON.stringify(c.govde));
    assert.equal((await gonder(e, 7))[0], 0);
    assert.equal(Object.values(await yerde(e, { firma: f })).reduce((t, n) => t + n, 0), 7 * e.birim);
  });
  for (const rota of ['girdisiz', 'girdili'] as const) test(`5695: başka işin kırmızısı listenin okumasını iş başına uzatmaz, yalnız o işin hazırını kısar: ${rota}`, async () => {
    const f = await firma();
    const kotulu = await uretilen({ firma: f, rota }, 4, 0, { red: 1 });
    const temiz: Emir[] = [];
    for (let i = 0; i < 4; i += 1) temiz.push(await uretilen({ firma: f, rota }, 5, 0));
    const oku = (l: readonly Emir[]) => sorguSayisi(o().vt, async (db) => {
      const y = await fasonaGidecekYerleri(db, (await fasonGidisleri(db)).filter((g) => l.some((e) => e.op20 === g.isEmriId)));
      return l.map((e) => y.get(e.op20)?.hazir);
    });
    const [bir, dort] = [await oku(temiz.slice(0, 1)), await oku(temiz)];
    assert.deepEqual([bir.sonuc, dort.sonuc, (await oku([kotulu])).sonuc], [[5], [5, 5, 5, 5], [4]]);
    assert.equal(dort.n, bir.n);
  });
  test('5695: dönmüş ürün istasyona geri konsa da gidecek ürünün yerine sayılmaz; hazır adet gitmemiş ürünle sınırlıdır', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, rota: 'girdisiz', stoksuz: 2 }, 7, 0, { red: 1 });
    await gonder(e, 5);
    await olur(donus(e, 5));
    const [k, yonetici] = [await karantina(), (await kisi('yonetici')).id];
    await cevir(e, k, 'karar_bekliyor', 'serbest', 5);
    await o().vt.tx((db) => statuTasi(db, yonetici, {
      malzemeId: e.malzeme, partiId: e.parti, kaynakKonumId: k, hedefKonumId: e.ist.konum, kaynakStatuId: null, hedefStatuId: null, miktar: 5000n, uretimEmriId: e.id, aciklama: 'ORN' }));
    assert.deepEqual(await istasyonda(e), { serbest: 7, red: 1 });
    await reddedilir(e, f, 5, { hazir: 3 });
  });
  // En sonda: onaylı eksi satır bırakır, `denge` bundan sonra çağrılmaz.
  test('onaylı fazla: fazlası eksiye yazılır, sayılmamış kırmızı istasyonda kalır', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 5, 0);
    await urunGir(e, 3);
    await cevir(e, e.ist.konum, 'serbest', 'red', 3);
    assert.equal((await gonder(e, 8, { engelOnayi: true }))[0], 0);
    assert.deepEqual([await firmada(e, f), (await istasyonda(e)).red], [{ serbest: 8 }, 3]);
  });
  for (const rota of ['girdisiz', 'girdili'] as const) test(`onaylı fazla, sayılanın kırmızısı var: yazılmaz; gönderilebilecek adet onaysız gider: ${rota}`, async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, rota }, 5, 0, { red: 3 });
    await reddedilir(e, f, 10, { hazir: 5 }, { engelOnayi: true });
  });
});
