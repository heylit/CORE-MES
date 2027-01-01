// 5829: karantinadaki karar bekleyen ve reddedilmiş malzeme "Teslim et" ile hiçbir yere gitmez, yalnız hurdaya taşınır. Kararı verilmiş parça gider.
// Malzeme gerçek yoldan karantinaya girer (giriş kontrolü isteyen malzemenin kabulü). Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KaliteDurumu, SepetCevabi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { KARANTINA_ENGELI, binde, bindenMetin } from './kurallar.ts';
import { teslimYaz } from './servis/ortak.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

interface Lot { parti: number; konum: number; satir: number }
interface Cevap { mesaj?: string }
const KAPALI = ['karar_bekliyor', 'red'] as const;

describe('5829 karantinadan Teslim et (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = urunHesabiOrtami('stok_karantina_teslim');
  const sayi = async (sql: string, p: unknown[] = []): Promise<number> => (await t.o().vt.tek<{ id: number }>(sql, p))!.id;
  const lotKur = async (kalite: KaliteDurumu, miktar = '7'): Promise<Lot> => {
    const { sahip } = t.o();
    await sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-ORN', 'karantina' FROM stok_depo WHERE kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'karantina' AND aktif)");
    await sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [t.yer.hm]);
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: t.yer.hm, miktar }] }));
    await sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = false WHERE no = $1', [t.yer.hm]);
    const parti = await sayi('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [t.yer.hm]);
    const konum = await sayi("SELECT b.konum_id::int AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id AND k.tur = 'karantina' WHERE b.parti_id = $1 AND b.miktar > 0", [parti]);
    const kisi = (await t.kisi('yonetici')).id;
    if (kalite !== 'karar_bekliyor') await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: parti, hedef: kalite, aciklama: 'ORN' }));
    return { parti, konum, satir: await sayi('SELECT max(id)::int AS id FROM stok_mal_kabul_satiri') };
  };
  const alan = async (tur: 'hurda' | 'ara_alan'): Promise<number> => {
    await t.o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, $2 FROM stok_depo WHERE kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = $2 AND aktif)`, [tur === 'hurda' ? 'ORN-HRD' : 'ORN-ARA', tur]);
    return sayi('SELECT min(id)::int AS id FROM stok_konum WHERE tur = $1 AND aktif', [tur]);
  };
  const gonder = (kim: string, l: Lot, kalite: KaliteDurumu, hedef: object, ek: object = {}) => t.istek<TeslimCevabi & Cevap>(kim, 'POST', '/stok/teslimler/gonder', {
    malzemeId: t.yer.hm, miktar: '7', statuId: null, partiId: l.parti, kaliteDurumu: kalite, kaynak: { konumId: l.konum }, hedef, uretimEmriId: null, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...ek });
  // Lotun duruşu ve malzemenin teslim, hareket sayısı.
  const iz = async (l: Lot): Promise<unknown> => (await t.o().vt.tek<{ iz: unknown }>(
    `SELECT jsonb_build_array((SELECT jsonb_agg(jsonb_build_array(konum_id, kalite_durumu, miktar) ORDER BY konum_id, kalite_durumu) FROM stok_bakiye WHERE parti_id = $1 AND miktar <> 0),
       (SELECT count(*) FROM stok_teslim), (SELECT count(*) FROM stok_hareketi), (SELECT count(*) FROM stok_refakat_partisi)) AS iz`, [l.parti]))!.iz;
  const yeri = async (l: Lot): Promise<Record<string, number>> => Object.fromEntries((await t.o().vt.sorgu<{ k: string; m: number }>(
    "SELECT CASE WHEN k.tur = 'karantina' THEN 'karantina ' ELSE '' END || b.kalite_durumu AS k, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.parti_id = $1 AND b.miktar <> 0 GROUP BY 1 ORDER BY 1", [l.parti])).map((x) => [x.k, x.m]));
  const isAc = (lotlu: boolean): Promise<Emir> => t.ac(lotlu ? { lotlu: true } : {});

  for (const lotlu of [true, false]) for (const kalite of KAPALI) test(`${kalite === 'red' ? 'reddedilmiş' : 'karar bekleyen'} malzeme hiçbir yere gitmez (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    await t.ayarla('stok.uretim-lotu-akisi', lotlu ? true : null);
    const e = await isAc(lotlu), l = await lotKur(kalite), istasyon = { istasyonId: t.yer.freze.id }, once = await iz(l);
    for (const [ad, hedef, ek] of [
      ['istasyon', istasyon, {}], ['istasyon, işe bağlı', istasyon, { uretimEmriId: e.id }], ['istasyon, bırakarak', istasyon, { birak: true }], ['depo', { konumId: t.yer.depo.konum }, {}],
      ['ara alan', { konumId: await alan('ara_alan') }, {}], ['bir kısmı', istasyon, { miktar: '3' }], ['lot seçilmeden', istasyon, { partiId: undefined }],
    ] as const) for (const kim of ['depo', 'yonetici']) {
      const c = await gonder(kim, l, kalite, hedef, ek);
      assert.equal(c.durum, 400, `${ad}, ${kim}: ${JSON.stringify(c.govde)}`);
      if (!lotlu || ad !== 'istasyon, işe bağlı') assert.equal(c.govde.mesaj, KARANTINA_ENGELI, ad);
    }
    assert.deepEqual(await iz(l), once);
  });
  test('malzeme iki lotta bekliyorsa lot seçmeden de gitmez, yarım teslim kalmaz', async () => {
    const l = await lotKur('karar_bekliyor'), oteki = await lotKur('karar_bekliyor'), once = [await iz(l), await iz(oteki)];
    const c = await gonder('depo', l, 'karar_bekliyor', { istasyonId: t.yer.freze.id }, { partiId: undefined, miktar: '10' });
    assert.deepEqual([c.durum, c.govde.mesaj], [400, KARANTINA_ENGELI]);
    assert.deepEqual([await iz(l), await iz(oteki)], once);
  });
  test('sepetle ve lotu okutarak da gitmez', async () => {
    for (const kalite of KAPALI) {
      const l = await lotKur(kalite), once = await yeri(l);
      const s = await t.istek<SepetCevabi & Cevap>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: t.yer.hm, kaynakKonumId: l.konum, partiId: l.parti, miktar: '7', hedef: { istasyonId: t.yer.freze.id } });
      if (s.durum === 200) {
        const satir = s.govde.satirlar.find((x) => x.partiId === l.parti)!;
        const c = await t.istek<{ teslimler?: unknown[] }>('depo', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId: satir.id }], kaynakKimligi: randomUUID() });
        assert.ok(c.durum >= 400 || (c.govde.teslimler ?? []).length === 0, JSON.stringify(c.govde));
      }
      const { no, yer } = (await t.o().vt.tek<{ no: string; yer: string }>('SELECT p.lot_no AS no, k.kod AS yer FROM stok_parti p, stok_konum k WHERE p.id = $1 AND k.id = $2', [l.parti, l.konum]))!;
      const o = await t.istek('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', { kod: `LOT:${no}`, yerKodu: yer, istasyonId: t.yer.freze.id, partiId: l.parti, statuId: null, miktar: '7', uretimEmriId: null, kaynakKimligi: randomUUID() });
      assert.ok(o.durum >= 400 && o.durum < 500, JSON.stringify(o.govde));
      assert.deepEqual(await yeri(l), once, kalite);
    }
  });
  test('hurdaya gider; kararı verilmiş malzeme karantinadan istasyona ve depoya gider', async () => {
    for (const kalite of KAPALI) assert.equal((await gonder('yonetici', await lotKur(kalite), kalite, { konumId: await alan('hurda') })).durum, 200, kalite);
    for (const kalite of ['serbest', 'sartli'] as const) for (const hedef of [{ istasyonId: t.yer.freze.id }, { konumId: t.yer.depo.konum }]) {
      const c = await gonder('depo', await lotKur(kalite), kalite, hedef);
      assert.equal(c.durum, 200, `${kalite}: ${JSON.stringify(c.govde)}`);
    }
  });
  test('kalitesi yazılmadan ya da serbest denerek gitmez', async () => {
    for (const kalite of KAPALI) {
      const l = await lotKur(kalite), once = await iz(l);
      for (const ek of [{ kaliteDurumu: undefined }, { kaliteDurumu: 'serbest' }, { kaliteDurumu: 'serbest', partiId: undefined }]) assert.equal((await gonder('depo', l, kalite, { istasyonId: t.yer.freze.id }, ek)).durum, 400, JSON.stringify(ek));
      assert.deepEqual(await iz(l), once);
    }
  });
  test('kabul edilmiş lot giderken yanında bekleyen lottan pay almaz', async () => {
    const serbest = await lotKur('serbest'), bekleyen = await lotKur('karar_bekliyor');
    assert.equal((await gonder('depo', serbest, 'serbest', { istasyonId: t.yer.freze.id }, { partiId: undefined })).durum, 200);
    assert.deepEqual(await yeri(bekleyen), { 'karantina karar_bekliyor': 7 });
  });
  // Kural gelmeden yazılmış, yoldaki teslim.
  const yoldaki = async (l: Lot, kalite: KaliteDurumu, kaynakKimligi: string = randomUUID()): Promise<number> => {
    const { id: gonderen } = await t.kisi('yonetici');
    return (await t.tx((db) => teslimYaz(db, {
      no: `ORN-${randomUUID().slice(0, 8)}`, kaynakKimligi, malzemeId: t.yer.hm, miktar: '7', partiId: l.parti, statuId: null, kaliteDurumu: kalite, kaynakKonumId: l.konum, hedefKonumId: t.yer.freze.konum,
      uretimEmriId: null, istekId: null, aciklama: null, gonderenKisiId: gonderen, aliciKisiId: null, itirazSonu: null })))!;
  };
  const surumu = (id: number): Promise<number> => sayi('SELECT surum::int AS id FROM stok_teslim WHERE id = $1', [id]);
  test('kural gelmeden yola çıkmış teslim alınır ya da karantinaya döner', async () => {
    for (const kalite of KAPALI) for (const geri of [false, true]) {
      const l = await lotKur(kalite), id = await yoldaki(l, kalite), surum = await surumu(id);
      await t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(id)}/${geri ? 'iptal-et' : 'teslim-al'}`, geri ? { surum } : { surum, alinan: '7' }));
      assert.deepEqual(await yeri(l), { [`${geri ? 'karantina ' : ''}${kalite}`]: 7 });
    }
  });
  test('kural gelmeden yazılmış teslimin yeri akıştan değiştirilmez, eski kayıt olduğu gibi kalır', async () => {
    for (const kalite of KAPALI) {
      const l = await lotKur(kalite), id = await yoldaki(l, kalite), yolda = await iz(l);
      const nereye = { eylem: 'nereye', konumId: t.yer.depo.konum, neden: 'ORN' };
      const c = await t.istek<Cevap>('yonetici', 'POST', `/stok/teslimler/${String(id)}/akis-duzelt`, nereye);
      assert.deepEqual([c.durum, c.govde.mesaj], [400, KARANTINA_ENGELI]);
      assert.deepEqual(await iz(l), yolda);
      await t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(id)}/teslim-al`, { surum: await surumu(id), alinan: '7' }));
      const alindi = await iz(l), hareket = await sayi('SELECT hareket_id::int AS id FROM stok_teslim WHERE id = $1', [id]);
      const d = await t.istek<Cevap>('yonetici', 'POST', `/stok/hareketler/${String(hareket)}/akis-duzelt`, nereye);
      assert.deepEqual([d.durum, d.govde.mesaj], [400, KARANTINA_ENGELI]);
      assert.deepEqual(await iz(l), alindi);
    }
  });
  test('kural gelmeden yazılmış gönderim aynı kimlikle yinelenince ilki döner', async () => {
    const l = await lotKur('karar_bekliyor'), kimlik = randomUUID();
    const id = await yoldaki(l, 'karar_bekliyor', `kisi:${String((await t.kisi('yonetici')).id)}:${kimlik}`);
    const c = await gonder('yonetici', l, 'karar_bekliyor', { istasyonId: t.yer.freze.id }, { kaynakKimligi: kimlik });
    assert.deepEqual([c.durum, c.govde.teslim?.id], [200, id], JSON.stringify(c.govde));
  });
  test('gönderim ile giriş kabulü aynı anda: malzeme iki yerde görünmez', async () => {
    for (let i = 0; i < 4; i += 1) {
      const l = await lotKur('karar_bekliyor');
      const [g, k] = await Promise.all([gonder('depo', l, 'karar_bekliyor', { istasyonId: t.yer.freze.id }),
        t.istek('yonetici', 'POST', `/kalite-merkezi/giris/${String(l.satir)}/gkk`, { kabul: '7', hatali: '0', kontrol: null, karar: null, not: null })]);
      assert.deepEqual([g.durum, k.durum], [400, 200], JSON.stringify([g.govde, k.govde]));
      assert.deepEqual(await yeri(l), { serbest: 7 });
    }
  });
  for (const kabul of ['7', '4']) test(`gönderim reddedildikten sonra giriş kontrolü yazılır, kabul edilen gider (7'nin ${kabul}'i)`, async () => {
    const l = await lotKur('karar_bekliyor'), istasyon = { istasyonId: t.yer.freze.id }, hatali = bindenMetin(binde('7') - binde(kabul));
    assert.equal((await gonder('depo', l, 'karar_bekliyor', istasyon)).durum, 400);
    await t.olur(t.istek('yonetici', 'POST', `/kalite-merkezi/giris/${String(l.satir)}/gkk`, { kabul, hatali, kontrol: null, karar: null, not: null }));
    assert.deepEqual(await yeri(l), { ...(kabul === '7' ? {} : { 'karantina red': 3 }), serbest: Number(kabul) });
    const konum = await sayi("SELECT konum_id::int AS id FROM stok_bakiye WHERE parti_id = $1 AND kalite_durumu = 'serbest' AND miktar > 0", [l.parti]);
    assert.equal((await gonder('depo', { ...l, konum }, 'serbest', istasyon, { miktar: kabul })).durum, 200);
    if (kabul !== '7') assert.equal((await gonder('depo', l, 'red', istasyon, { miktar: hatali })).govde.mesaj, KARANTINA_ENGELI);
  });
});
