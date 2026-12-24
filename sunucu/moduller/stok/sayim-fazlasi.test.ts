import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { sayimFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { SayimCevabi, SayimFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kaliteDegistir, statuTasi, teslimGonder } from './servis.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 5003: sayım yalnız statüsüz serbest stoğu sayar; gözde işlem görmüş ya da kalitesi serbest olmayan parça varken sayılan fazla serbest
// stoğa yazılmaz, yoksa aynı parça stokta iki kez durur. Veriler uydurmadır.
describe('stok: başka durumdaki parça serbest sayım fazlası olmaz (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const id = await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      const yonetici = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    });
    kisiler.set(ad, id);
    await girisYap(ad);
  }
  async function girisYap(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;
  let kartSira = 0;
  async function kart(): Promise<number> {
    kartSira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['SS-DNF-']);
    const r = await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'SS-DNF-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ss-dnf-${kartSira}`, kartSira, JSON.stringify({ id: `ss-dnf-${kartSira}`, com: { ad: `Deneme sarf ${kartSira}` } }), kisiler.get('yonetici')],
    );
    return r!.no;
  }
  const kabul = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  async function malKabul(malzemeId: number, miktar: string): Promise<number> {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!.id;
  }
  const bakiye = async (malzemeId: number): Promise<string | null> =>
    (await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [malzemeId]))?.m ?? null;
  const esikYaz = async (yuzde: string): Promise<void> => { await o().sahip.sorgu("UPDATE stok_depo SET sayim_esik_yuzde = $1 WHERE kod = 'ANA'", [yuzde]); };
  const sayim = (kim: string, konumId: number, malzemeId: number, partiId: number, sayilan: string) =>
    istek<SayimCevabi & { mesaj?: string }>(kim, 'POST', '/stok/sayim', { konumId, satirlar: [{ malzemeId, partiId, sayilanMiktar: sayilan }] });
  const farklar = async (kim = 'mudur'): Promise<SayimFarklariCevabi> => {
    const c = await istek<SayimFarklariCevabi>(kim, 'GET', '/stok/sayim-farklari');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return sayimFarklariCevabi.parse(c.govde);
  };
  const bekleyen = async (malzemeId: number) => (await farklar()).farklar.find((f) => f.malzemeId === malzemeId && f.durum === 'bekliyor');

  before(async () => {
    ortam = await testVeritabaniKur('stok_sayim_fazlasi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await girisYap('yonetici');
    for (const [ad, rol] of [['depo', 'depo'], ['mudur', 'mudur'], ['mudur2', 'mudur'], ['operator', 'operator']] as const) await kisiEkle(ad, rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  let statuSira = 0;
  const statuAc = (): Promise<number> => { statuSira += 1; return ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-1', 'OP 20', $1, '#2F6FDE', 'YM') RETURNING id", [`ss-${statuSira}`]); };
  // Serbest satırın `adet` kadarını aynı gözde başka duruma geçirir (hareketi yazan akışlar ayrıca denenir).
  const durumaGecir = async (malzemeId: number, adet: string, statuId: number | null, kalite = 'serbest'): Promise<void> => {
    await o().sahip.sorgu(
      `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris)
       SELECT malzeme_id, konum_id, parti_id, $3, $4, $2, ilk_giris FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND kalite_durumu = 'serbest'`, [malzemeId, adet, statuId, kalite]);
    await o().sahip.sorgu("DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND kalite_durumu = 'serbest' AND miktar = $2", [malzemeId, adet]);
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = miktar - $2 WHERE malzeme_id = $1 AND statu_id IS NULL AND kalite_durumu = 'serbest'", [malzemeId, adet]);
  };
  const eskiFark = (malzemeId: number, konumId: number, partiId: number | null, sistem: string, sayilan: string, once = '1 hour'): Promise<number> => ekle(
    `INSERT INTO stok_sayim_farki (konum_id, malzeme_id, parti_id, sistem_miktar, sayilan_miktar, sayan_kisi_id, sayim_zamani)
     VALUES ($1, $2, $3, $4, $5, $6, now() - $7::interval) RETURNING id`, [konumId, malzemeId, partiId, sistem, sayilan, kisiler.get('depo'), once]);
  const onayla = (id: number, surum = 1) => istek<{ mesaj?: string }>('mudur', 'POST', `/stok/sayim-farklari/${id}/onayla`, { surum });

  test('işlem görmüş parça serbest satıra sayılınca kayıt reddedilir, hiçbir satır yazılmaz; ileti miktar söylemez', async () => {
    const k = await kart(), p = await malKabul(k, '5'), k2 = await kart(), p2 = await malKabul(k2, '8'), z = await kabul();
    await durumaGecir(k, '5', await statuAc());
    await esikYaz('100');
    const c = await istek<{ hata?: unknown; mesaj?: string }>('depo', 'POST', '/stok/sayim', { konumId: z, satirlar: [{ malzemeId: k2, partiId: p2, sayilanMiktar: '7' }, { malzemeId: k, partiId: p, sayilanMiktar: '5' }] });
    await esikYaz('0');
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    const metin = JSON.stringify(c.govde);
    assert.match(metin, /işlem görmüş ya da kalite kararı bekleyen parçası var ya da az önce çıktı/);
    assert.doesNotMatch(metin, /5 adet|sistem/i);
    assert.equal(await bakiye(k), '5.000');
    assert.equal(await bakiye(k2), '8.000');
    assert.equal(await bekleyen(k), undefined);
  });

  test('karar bekleyen, şartlı ve red parça da fazla olarak yazılmaz; serbest eksik ve tam sayım yazılır', async () => {
    const z = await kabul();
    for (const q of ['karar_bekliyor', 'sartli', 'red']) {
      const k = await kart(), p = await malKabul(k, '10');
      await durumaGecir(k, '4', null, q);
      assert.equal((await sayim('depo', z, k, p, '10')).durum, 409, q);
      assert.equal((await sayim('depo', z, k, p, '6')).durum, 200, q);
      assert.equal(await bekleyen(k), undefined, q);
      assert.equal((await sayim('depo', z, k, p, '5')).govde.onayaGiden, 1, q);
      const f = (await bekleyen(k))!;
      assert.equal(f.baskaDurumda, true, q);
      assert.equal((await onayla(f.id)).durum, 200, q);
      assert.equal(await bakiye(k), '9.000', q);
    }
  });

  test('lotsuz eklenen satır da aynı kurala girer; başka lotun işlem görmüş parçası lotlu fazlayı durdurmaz; aynı satır iki kez gönderilemez', async () => {
    const z = await kabul(), k = await kart(), p = await malKabul(k, '5');
    await durumaGecir(k, '5', await statuAc());
    const lotsuz = await istek('depo', 'POST', '/stok/sayim', { konumId: z, satirlar: [{ malzemeId: k, partiId: null, sayilanMiktar: '5' }] });
    assert.equal(lotsuz.durum, 409);
    const p2 = await ekle("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, 'ORN-LOT-2', $2) RETURNING id", [k, kisiler.get('depo')]);
    assert.equal((await sayim('depo', z, k, p2, '2')).govde.onayaGiden, 1);
    const cift = await istek('depo', 'POST', '/stok/sayim', { konumId: z, satirlar: [{ malzemeId: k, partiId: p, sayilanMiktar: '0' }, { malzemeId: k, partiId: p, sayilanMiktar: '5' }] });
    assert.equal(cift.durum, 400);
  });

  test('önceden açılmış bekleyen fazla onaylanmaz (tek ve toplu), stok değişmez; reddedilip yeniden sayılabilir', async () => {
    const z = await kabul(), k = await kart(), p = await malKabul(k, '5'), k2 = await kart(), p2 = await malKabul(k2, '5');
    await durumaGecir(k, '5', await statuAc());
    const f = await eskiFark(k, z, p, '0', '5'), f2 = await eskiFark(k2, z, p2, '5', '6');
    assert.equal((await bekleyen(k))!.baskaDurumda, true);
    assert.equal((await bekleyen(k2))!.baskaDurumda, false);
    const c = await onayla(f);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(JSON.stringify(c.govde), /reddedip gözü yeniden saydırın/);
    const t = await istek<{ sonuclar: { id: number; tamam: boolean }[] }>('mudur', 'POST', '/stok/sayim-farklari/toplu-onayla', { farklar: [{ id: f, surum: 1 }, { id: f2, surum: 1 }] });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.deepEqual(t.govde.sonuclar.map((x) => [x.id, x.tamam]), [[f, false], [f2, true]]);
    assert.equal(await bakiye(k), '5.000');
    assert.equal(await bakiye(k2), '6.000');
    assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f}/reddet`, { surum: 1, neden: 'ORN yeniden say' })).durum, 200);
    assert.equal((await sayim('depo', z, k, p, '0')).durum, 200);
  });

  test('fazla beklerken işlem görmüş parça gözden çıkmış ya da serbeste dönmüşse onay yine durur; sayımdan önceki eski çıkış durdurmaz', async () => {
    const z = await kabul(), st = await statuAc();
    const hedef = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ODA-1', 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    const ayri = { kaynakKonumId: z, hedefKonumId: hedef, miktar: 5_000n, aciklama: 'ORN deneme' };
    const statuluCiksin = (k: number, p: number) => o().vt.tx((db) => statuTasi(db, kisiler.get('depo')!, { ...ayri, malzemeId: k, partiId: p, kaynakStatuId: st, hedefStatuId: st }));
    const kararVerilsin = (k: number, p: number) => o().vt.tx((db) => kaliteDegistir(db, kisiler.get('depo')!, {
      malzemeId: k, konumId: z, partiId: p, statuId: null, kaynak: 'karar_bekliyor', hedef: 'serbest', miktar: 5_000n, uretimEmriId: null, aciklama: 'ORN deneme' }));
    for (const [ad, hazirla, sayimOnce, beklenen] of [
      ['parça gözden çıktı', statuluCiksin, '1 hour', 409], ['parça serbest bırakıldı', kararVerilsin, '1 hour', 409], ['sayımdan önce çıkmıştı', statuluCiksin, '-1 hour', 200],
    ] as const) {
      const k = await kart(), p = await malKabul(k, '10');
      await durumaGecir(k, '5', hazirla === kararVerilsin ? null : st, hazirla === kararVerilsin ? 'karar_bekliyor' : 'serbest');
      const f = await eskiFark(k, z, p, '5', '10', sayimOnce);
      await hazirla(k, p);
      assert.equal((await bekleyen(k))!.baskaDurumda, beklenen === 409, ad);
      const c = await onayla(f);
      assert.equal(c.durum, beklenen, `${ad}: ${JSON.stringify(c.govde)}`);
    }
  });

  test('eksi işlem görmüş satır parça değildir: serbest fazla eskisi gibi onaya gider ve sayım eksi satırı değiştirmez', async () => {
    const z = await kabul(), k = await kart(), p = await malKabul(k, '5'), st = await statuAc();
    await durumaGecir(k, '-3', st);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 5 WHERE malzeme_id = $1 AND statu_id IS NULL', [k]);
    assert.equal((await sayim('depo', z, k, p, '5')).govde.onayaGiden, 0);
    assert.equal((await sayim('depo', z, k, p, '6')).govde.onayaGiden, 1);
    assert.equal((await onayla((await bekleyen(k))!.id)).durum, 200);
    const satirlar = await o().vt.sorgu<{ s: number | null; m: string }>('SELECT statu_id AS s, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 ORDER BY statu_id NULLS FIRST', [k]);
    assert.deepEqual(satirlar.map((x) => [x.s, x.m]), [[null, '6.000'], [st, '-3.000']]);
  });

  test('eksiye düşmüş serbest satır 0 sayılıp kapatılır: gözdeki işlem görmüş parça bunu durdurmaz ve değişmez; 0 dışında fazla yine yazılmaz', async () => {
    const z = await kabul(), k = await kart(), p = await malKabul(k, '7'), st = await statuAc();
    await durumaGecir(k, '7', st);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) SELECT malzeme_id, konum_id, parti_id, -2, ilk_giris FROM stok_bakiye WHERE malzeme_id = $1", [k]);
    assert.equal((await sayim('depo', z, k, p, '1')).durum, 409);
    assert.equal((await sayim('depo', z, k, p, '0')).govde.onayaGiden, 1);
    const f = (await bekleyen(k))!;
    assert.equal(f.baskaDurumda, false);
    assert.equal((await onayla(f.id)).durum, 200);
    const satirlar = await o().vt.sorgu<{ s: number | null; m: string }>('SELECT statu_id AS s, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0', [k]);
    assert.deepEqual(satirlar.map((x) => [x.s, x.m]), [[st, '7.000']]);
  });

  test('işlem görmüş parça kayıttan hemen önce gözden çıkmışsa fazla, onay eşiği açıkken de yazılmaz; gözde serbest bırakılan parça durdurmaz', async () => {
    const z = await kabul(), k = await kart(), p = await malKabul(k, '15'), st = await statuAc(), k2 = await kart(), p2 = await malKabul(k2, '15');
    const hedef = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ODA-3', 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    await durumaGecir(k, '5', st);
    await o().vt.tx((db) => statuTasi(db, kisiler.get('depo')!, { kaynakKonumId: z, hedefKonumId: hedef, miktar: 5_000n, aciklama: 'ORN deneme', malzemeId: k, partiId: p, kaynakStatuId: st, hedefStatuId: st }));
    await durumaGecir(k2, '5', null, 'karar_bekliyor');
    await o().vt.tx((db) => kaliteDegistir(db, kisiler.get('depo')!, {
      malzemeId: k2, konumId: z, partiId: p2, statuId: null, kaynak: 'karar_bekliyor', hedef: 'serbest', miktar: 5_000n, uretimEmriId: null, aciklama: 'ORN deneme' }));
    await esikYaz('100');
    const c = await sayim('depo', z, k, p, '15'), c2 = await sayim('depo', z, k2, p2, '16');
    await esikYaz('0');
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.equal(await bakiye(k), '15.000');
    assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
    assert.equal(await bakiye(k2), '16.000');
  });

  test('bekleyen eksikteki uyarı, işlem görmüş parça gözden çıkınca da durur', async () => {
    const z = await kabul(), k = await kart(), p = await malKabul(k, '15'), st = await statuAc();
    const hedef = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ODA-4', 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    await durumaGecir(k, '5', st);
    await eskiFark(k, z, p, '10', '5');
    assert.equal((await bekleyen(k))!.baskaDurumda, true);
    await o().vt.tx((db) => statuTasi(db, kisiler.get('depo')!, { kaynakKonumId: z, hedefKonumId: hedef, miktar: 5_000n, aciklama: 'ORN deneme', malzemeId: k, partiId: p, kaynakStatuId: st, hedefStatuId: st }));
    assert.equal((await bekleyen(k))!.baskaDurumda, true);
  });

  test('gönderilip alınmamış parça hâlâ gözdeyse hepsinin sayılması fark doğurmaz, stok artmaz', async () => {
    const z = await kabul(), k = await kart(), p = await malKabul(k, '10');
    const hedef = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ODA-2', 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    await o().vt.tx(async (db) => teslimGonder(db, (await kullaniciYukle(db, kisiler.get('yonetici')!))!, {
      malzemeId: k, partiId: p, statuId: null, kaynak: { konumId: z }, hedef: { konumId: hedef }, emirsiz: true, kaynakKimligi: randomUUID(), miktar: '4',
    }));
    const c = await sayim('depo', z, k, p, '10');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.onayaGiden, c.govde.hareketIdler], [0, []]);
    assert.equal(await bekleyen(k), undefined);
    assert.equal(await bakiye(k), '10.000');
  });

  test('gözde işlem görmüş ve kararı bekleyen parça varken bütün serbest satırlar sayılınca göz sayılmış olur', async () => {
    const z = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ODA-5', 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    const sonSayim = async () => (await o().vt.tek<{ s: string | null }>('SELECT son_sayim::text AS s FROM stok_konum WHERE id = $1', [z]))!.s;
    const k = await kart(), p = await malKabul(k, '5'), k2 = await kart(), p2 = await malKabul(k2, '5'), k3 = await kart(), k4 = await kart();
    await malKabul(k3, '5');
    await malKabul(k4, '5');
    await durumaGecir(k3, '5', await statuAc());
    await durumaGecir(k4, '5', null, 'karar_bekliyor');
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $1 WHERE malzeme_id IN ($2, $3, $4, $5)', [z, k, k2, k3, k4]);
    assert.equal((await sayim('depo', z, k, p, '5')).durum, 200);
    assert.equal(await sonSayim(), null, 'serbest satırlardan biri sayılmadı');
    const c = await istek('depo', 'POST', '/stok/sayim', { konumId: z, satirlar: [{ malzemeId: k, partiId: p, sayilanMiktar: '5' }, { malzemeId: k2, partiId: p2, sayilanMiktar: '5' }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.notEqual(await sonSayim(), null);
  });

  test('az önce gözden çıkan işlem görmüş parça başka lottansa lotlu fazlayı durdurmaz', async () => {
    const z = await kabul(), k = await kart(), p = await malKabul(k, '5'), st = await statuAc();
    const hedef = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ODA-6', 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    const p2 = await ekle("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, 'ORN-LOT-3', $2) RETURNING id", [k, kisiler.get('depo')]);
    await durumaGecir(k, '5', st);
    await o().vt.tx((db) => statuTasi(db, kisiler.get('depo')!, { kaynakKonumId: z, hedefKonumId: hedef, miktar: 5_000n, aciklama: 'ORN deneme', malzemeId: k, partiId: p, kaynakStatuId: st, hedefStatuId: st }));
    assert.equal((await sayim('depo', z, k, p, '2')).durum, 409);
    assert.equal((await sayim('depo', z, k, p2, '2')).govde.onayaGiden, 1);
  });
});
