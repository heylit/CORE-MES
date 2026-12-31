import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { malzemeYerleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { GoturulecekCevabi, MalzemeIstegiCevabi, MalzemeIstekleriCevabi, SepetCevabi, SepetTeslimEtCevabi, TeslimCevabi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeTakibiCevabi, type MalzemeTakibi, type MalzemeTakibiCevabi, type TakipParcasi } from '#paylasilan/sozlesme/stok-malzeme-takibi.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc, type IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { istegiAcanOplar, istegiGorurMu, kaynaktakiOp, opMetni, teslimHali, zincirinBekleyeni, type IstekKaynagi } from './malzeme-takibi-kurallar.ts';
import { malzemeTakibi, suresiDolanTeslimleriIptal } from './servis.ts';
import { istekZincirleri } from './sorgular/malzeme-takibi/sorgular.ts';

// 5768: malzemenin isteğinden teslimine kadar izi. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }

describe('5768 malzeme takibi kuralları', () => {
  const kaynak = (k: Partial<IstekKaynagi>): IstekKaynagi => ({ kaynakKimligi: 'kisi:1', aciklama: null, istasyonId: 7, malzemeId: 1, ...k });
  const adim = (opNo: number, istasyonId: number | null, ...malzemeler: number[]) => ({ opNo, istasyonId, malzemeler });
  test('kesin kaynak: üretim kimliği ve deponun hazırladığı; kişinin yazdığı açıklamadan okunmaz', () => {
    assert.equal(kaynaktakiOp(kaynak({ kaynakKimligi: 'uretim:5:30:1:abc' })), 30);
    assert.equal(kaynaktakiOp(kaynak({ kaynakKimligi: 'emir:5:x:1', aciklama: 'Depo hazırladı (emir ORN-1, OP 20).' })), 20);
    assert.equal(kaynaktakiOp(kaynak({ aciklama: 'Depo hazırladı (emir ORN-1, OP 20).' })), null);
    assert.equal(kaynaktakiOp(kaynak({ kaynakKimligi: 'emir:5:x:1~k9', aciklama: 'Depo hazırladı (emir ORN-1, OP 20).' })), null);
  });
  test('belirsiz istek: istasyonu tutan tek adım yazılır; hiç tutan yoksa ya da ikisi tutuyorsa adayların hepsi', () => {
    const oplar = (l: ReturnType<typeof adim>[]) => opMetni(istegiAcanOplar(kaynak({}), kaynak({}), l));
    assert.equal(oplar([adim(20, 3, 1), adim(40, 7, 1), adim(50, 7, 2)]), 'OP 40');
    assert.equal(oplar([adim(20, 3, 1), adim(40, 4, 1), adim(50, 7, 2)]), 'OP 20 ya da 40');
    assert.equal(oplar([adim(10, 3, 1), adim(40, 7, 1), adim(20, 7, 1)]), 'OP 20 ya da 40');
    assert.equal(oplar([adim(10, null, 1), adim(20, null, 1), adim(30, null, 1)]), 'OP 10, 20 ya da 30');
    assert.equal(oplar([adim(50, 7, 2)]), null);
  });
  test('teslimin hâli: iptal dört ayrı olaydır', () => {
    const h = (durum: 'yolda' | 'teslim' | 'red' | 'iptal', hareketId: number | null = null, aciklama: string | null = null, duzeltildi = false) => teslimHali({ durum, hareketId, aciklama, duzeltildi });
    assert.deepEqual([h('yolda'), h('teslim', 1), h('red')], ['yolda', 'alindi', 'red']);
    assert.deepEqual([h('iptal'), h('iptal', null, 'Süre doldu.'), h('iptal', 4), h('iptal', 4, null, true), h('iptal', null, null, true)], ['geri', 'sure', 'geri_alindi', 'duzeltildi', 'duzeltildi']);
  });
  test('bekleyen: kapanan üye sayılmaz, sepetteki zincirden düşer, eksiye inmez', () => {
    assert.equal(zincirinBekleyeni([{ durum: 'acik', miktar: '10', gonderilen: 5_000n }], 2_000n), 3_000n);
    assert.equal(zincirinBekleyeni([{ durum: 'teslim', miktar: '10', gonderilen: 7_000n }, { durum: 'acik', miktar: '3', gonderilen: 0n }], 2_000n), 1_000n);
    assert.equal(zincirinBekleyeni([{ durum: 'acik', miktar: '3', gonderilen: 4_000n }], 0n), 0n);
    assert.equal(zincirinBekleyeni([{ durum: 'iptal', miktar: '3', gonderilen: 0n }], 0n), 0n);
  });
  test('kim görür: depo hepsini, öteki kendi açtığını ve bir ucu kapsamında olanı; istasyonsuz istek başkasına görünmez', () => {
    const dar = { kisiId: 1, hepsi: false, istasyonlar: new Set([7]) }, i = { kisiId: 2, istasyonId: 8, kaynakIstasyonId: null };
    assert.equal(istegiGorurMu(dar, i), false);
    assert.equal(istegiGorurMu(dar, { ...i, kaynakIstasyonId: 7 }), true);
    assert.equal(istegiGorurMu(dar, { ...i, kisiId: 1 }), true);
    assert.equal(istegiGorurMu({ ...dar, hepsi: true }, { ...i, istasyonId: null }), true);
    assert.equal(istegiGorurMu({ ...dar, istasyonlar: null }, i), true);
    assert.equal(istegiGorurMu({ ...dar, istasyonlar: null }, { ...i, istasyonId: null }), false);
  });
});

describe('stok: malzeme takibi (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0, kabul = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const id = (ad: string): number => kisiler.get(ad)!;
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  async function giris(ad: string, rol: string | null): Promise<void> {
    if (rol !== null) {
      const [r, yon] = [await ekle('SELECT id FROM rol WHERE kod = $1', [rol]), await ekle("SELECT id FROM rol WHERE kod = 'yonetici'")];
      kisiler.set(ad, await o().vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, id('yonetici'), k, r);
        await rolAl(db, id('yonetici'), k, yon);
        return k;
      }));
    }
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'yarimamul' = 'hammadde'): Promise<number> {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-MT-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-mt-${sira}`, tur, sira, JSON.stringify({ id: `orn-mt-${sira}`, com: { ad: `ORN malzeme ${sira}`, birim: 'adet' } }), id('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; ad: string; merkez: number }> {
    sira += 1;
    const merkez = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`MTM${sira}`, 'ORN merkez']);
    const ad = `ORN istasyon ${sira}`;
    return { id: await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`MTI${sira}`, ad, merkez]), ad, merkez };
  }
  async function malKabul(h: number, miktar: string): Promise<number> {
    tamam(await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: h, miktar }] }));
    return ekle('SELECT id::int AS id FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [h]);
  }
  const ac = async (kim: string, h: number, istasyonId: number | null, miktar: string, ek: object = {}) => tamam(await istek<MalzemeIstegiCevabi>(kim, 'POST', '/stok/malzeme-istekleri/ac',
    { malzemeId: h, miktar, istasyonId, not: null, kaynakKimligi: randomUUID(), ...ek })).istek;
  type Teslim = TeslimCevabi['teslim'];
  const gonder = async (k: { h: number; a: { id: number } }, istekId: number | null, miktar: string, kim = 'depo'): Promise<Teslim> => tamam(await istek<TeslimCevabi>(kim, 'POST', '/stok/teslimler/gonder',
    { malzemeId: k.h, miktar, statuId: null, kaynak: { konumId: kabul }, hedef: { istasyonId: k.a.id }, ...(istekId === null ? {} : { istekId }), kartOnayi: true, not: null, kaynakKimligi: randomUUID() })).teslim;
  const teslimAl = async (t: Teslim, alinan: string, kim = 'operator'): Promise<Teslim> => tamam(await istek<TeslimCevabi>(kim, 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan })).teslim;
  const sepete = async (kim: string, k: { h: number; lot: number }, istekId: number | null, miktar: string, hedef?: number) => tamam(await istek<SepetCevabi>(kim, 'POST', '/stok/sepet/satir-ekle',
    { malzemeId: k.h, kaynakKonumId: kabul, partiId: k.lot, miktar, ...(istekId === null ? {} : { istekId }), ...(hedef === undefined ? {} : { hedef: { istasyonId: hedef } }) }));
  const takip = async (kim: string) => malzemeTakibiCevabi.parse(tamam(await istek(kim, 'GET', '/stok/teslim-kutusu/takip')));
  const izi = async (kim: string, anahtar: string): Promise<MalzemeTakibi & { istasyonuma: boolean }> => {
    const t = (await takip(kim)).satirlar.filter((x) => x.anahtar === anahtar);
    assert.equal(t.length, 1, `${kim} listesinde ${anahtar}`);
    return t[0]!;
  };
  const ozet = (p: TakipParcasi) => [p.hal, Number(p.miktar), p.goturen?.ad ?? null, p.alan?.ad ?? null];
  const govdedeYok = async (kim: string, ...sozler: string[]): Promise<void> => {
    for (const yol of ['/stok/teslim-kutusu/takip', '/stok/teslim-kutusu', '/stok/sepet']) {
      const metin = JSON.stringify(tamam(await istek(kim, 'GET', yol)));
      for (const s of sozler) assert.equal(metin.includes(s), false, `${kim} ${yol} içinde ${s}`);
    }
  };
  async function kurulum(istenen: string, kim = 'operator') {
    const h = await kart(), lot = await malKabul(h, '100'), a = await istasyon();
    const i = await ac(kim, h, a.id, istenen);
    return { h, lot, a, i, iz: `i${i.id}` };
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_malzeme_takibi');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yonetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    for (const [rol, islemler] of [['depo', ['stok.giris', 'stok.transfer', 'stok.istek']], ['operator', ['stok.istek']]] as const) {
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, $2 FROM rol WHERE kod = $1 ON CONFLICT DO NOTHING', [rol, i]);
    }
    for (const [ad, rol] of [['yonetici', null], ['depo', 'depo'], ['depo2', 'depo'], ['operator', 'operator'], ['operator2', 'operator'], ['dar', 'operator'], ['istasyonlu', 'operator']] as const) await giris(ad, rol);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-MT-', 0) ON CONFLICT (onek) DO NOTHING");
    await malKabulAlaniCiz(ortam.vt);
    kabul = await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('tek istek, iki depocu: sepetteki, yoldaki ve bekleyen ayrı durur; kim, ne zaman, nereden, hangi lot yazar', async () => {
    const k = await kurulum('10');
    const lotNo = (await o().vt.tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [k.lot]))!.n;
    await sepete('depo', k, k.i.id, '2');
    await sepete('depo2', k, k.i.id, '3');
    const satir = tamam(await istek<SepetCevabi>('depo2', 'GET', '/stok/sepet')).satirlar.find((x) => x.istekId === k.i.id)!;
    tamam(await istek<SepetTeslimEtCevabi>('depo2', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId: satir.id }], kaynakKimligi: randomUUID() }));
    const t = await izi('operator', k.iz);
    assert.deepEqual([t.no, Number(t.istenen), Number(t.bekleyen), t.isteyen, t.nereden, t.nereye, t.depodan, t.depoya, t.tur, t.birim],
      [k.i.no, 10, 5, { ad: 'ORN operator', ben: true }, 'Depo', k.a.ad, true, false, 'hammadde', 'adet']);
    assert.deepEqual(t.parcalar.map(ozet).sort(), [['sepette', 2, 'ORN depo', null], ['yolda', 3, 'ORN depo2', null]]);
    for (const p of t.parcalar) {
      assert.deepEqual([p.lot?.includes(lotNo), p.partiId], [true, k.lot]);
      assert.ok(p.hal === 'sepette' ? p.sepet !== null && p.gonderim === null : p.gonderim !== null && p.no !== null);
    }
    assert.equal((await izi('depo2', k.iz)).parcalar.find((p) => p.hal === 'yolda')!.goturen!.ben, true);
  });

  test('kalanı yeni istekle süren istek tek izdir: ilk istenen değişmez, sepette kalan eski isteğe bağlı olsa da düşer', async () => {
    const k = await kurulum('10');
    await sepete('depo', k, k.i.id, '2');
    await teslimAl(await gonder(k, k.i.id, '6', 'depo2'), '5');
    const t = await izi('operator', k.iz);
    // 5 alındı, kalan 5; ikisi depocunun sepetinde.
    assert.deepEqual([Number(t.istenen), Number(t.bekleyen)], [10, 3]);
    assert.notEqual(t.no, k.i.no);
    const alinan = t.parcalar.find((p) => p.hal === 'alindi')!;
    assert.deepEqual([Number(alinan.miktar), Number(alinan.gonderilen), alinan.goturen!.ad, alinan.alan], [5, 6, 'ORN depo2', { ad: 'ORN operator', ben: true }]);
    const kalan = await ekle('SELECT id FROM stok_malzeme_istegi WHERE malzeme_id = $1 AND id <> $2', [k.h, k.i.id]);
    assert.equal((await takip('operator')).satirlar.some((x) => x.anahtar === `i${kalan}`), false);
    const g = tamam(await istek<GoturulecekCevabi>('depo2', 'GET', '/stok/goturulecekler')).istekler.find((x) => x.id === kalan)!;
    assert.deepEqual([g.takip!.t.anahtar, Number(g.takip!.t.bekleyen)], [k.iz, 3]);
  });

  test('eksik alınan ama ötekisi hâlâ yolda olan istek açıktır: bekleyen gidenden değil alınandan hesaplanır', async () => {
    const k = await kurulum('10'), ilk = await gonder(k, k.i.id, '6');
    await gonder(k, k.i.id, '3', 'depo2');
    await teslimAl(ilk, '5');
    const t = await izi('operator', k.iz);
    assert.deepEqual([t.no, Number(t.bekleyen), t.parcalar.map((p) => [p.hal, Number(p.miktar)])], [k.i.no, 2, [['alindi', 5], ['yolda', 3]]]);
  });

  test('kapanan istek: kişinin yazdığı kimlik zinciri taklit edemez', async () => {
    const k = await kurulum('4');
    const sahte = await ac('operator2', k.h, k.a.id, '9', { kaynakKimligi: `orn~k${k.i.id}` });
    assert.equal(Number((await izi('operator', k.iz)).istenen), 4);
    assert.equal(Number((await izi('operator2', `i${sahte.id}`)).istenen), 9);
  });

  test('dört ayrı iptal ve red: çeken, süresi dolan, sonradan geri alınan, akıştan düzeltilen, reddedilen; istek yeniden bekler', async () => {
    const parca = async (k: Awaited<ReturnType<typeof kurulum>>, t: Teslim) => (await izi('operator', k.iz)).parcalar.find((p) => p.id === t.id)!;
    const geri = await kurulum('4'), tg = await gonder(geri, geri.i.id, '4');
    tamam(await istek('depo', 'POST', `/stok/teslimler/${tg.id}/iptal-et`, { surum: tg.surum }));
    const pg = await parca(geri, tg);
    assert.deepEqual([pg.hal, pg.kapatan?.ad, pg.alan], ['geri', 'ORN depo', null]);
    assert.equal(Number((await izi('operator', geri.iz)).bekleyen), 4);

    const sure = await kurulum('4'), ts = await gonder(sure, sure.i.id, '4');
    await o().sahip.sorgu("UPDATE stok_teslim SET gonderim = now() - interval '400 days' WHERE id = $1", [ts.id]);
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.yolda-suresi-dk', '120', $1)", [id('yonetici')]);
    try { assert.ok(await o().vt.tx((db) => suresiDolanTeslimleriIptal(db)) >= 1); } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'stok.yolda-suresi-dk'"); }
    const ps = await parca(sure, ts);
    assert.deepEqual([ps.hal, ps.kapatan, ps.alan], ['sure', null, null]);

    const al = await kurulum('4'), ta = await teslimAl(await gonder(al, al.i.id, '4'), '4');
    const hareket = (await o().vt.tek<{ h: number }>('SELECT hareket_id::int AS h FROM stok_teslim WHERE id = $1', [ta.id]))!.h;
    tamam(await istek('yonetici', 'POST', `/stok/hareketler/${hareket}/geri-al`, {}));
    const pa = await parca(al, ta);
    // Kapatan geri alanla ezilir; alan hareketin kişisidir.
    assert.deepEqual([pa.hal, pa.alan?.ad, pa.kapatan?.ad], ['geri_alindi', 'ORN operator', 'ORN yonetici']);

    // Akıştan düzeltilen teslim iptal, yerine yazılan alınmış görünür; yerine yazılan geri alınırsa o düzeltilmiş sayılmaz.
    const duz = await kurulum('4'), td = await teslimAl(await gonder(duz, duz.i.id, '4'), '4');
    const hareketi = async (teslimId: number) => (await o().vt.tek<{ h: number }>('SELECT hareket_id::int AS h FROM stok_teslim WHERE id = $1', [teslimId]))!.h;
    tamam(await istek('yonetici', 'POST', `/stok/hareketler/${await hareketi(td.id)}/akis-duzelt`, { eylem: 'miktar', miktar: '3', neden: 'ORN sayım' }));
    const duzParcalari = async () => (await izi('operator', duz.iz)).parcalar.map((p) => [p.hal, Number(p.miktar), p.alan?.ad ?? null, p.kapatan?.ad ?? null]);
    assert.deepEqual(await duzParcalari(), [['duzeltildi', 4, 'ORN operator', 'ORN yonetici'], ['alindi', 3, null, null]]);
    const yerine = await ekle("SELECT id FROM stok_teslim WHERE malzeme_id = $1 AND durum = 'teslim'", [duz.h]);
    tamam(await istek('yonetici', 'POST', `/stok/hareketler/${await hareketi(yerine)}/geri-al`, {}));
    assert.deepEqual((await duzParcalari()).map((x) => x[0]), ['duzeltildi', 'geri_alindi']);

    const red = await kurulum('4'), tr = await gonder(red, red.i.id, '4');
    tamam(await istek('operator', 'POST', `/stok/teslimler/${tr.id}/reddet`, { surum: tr.surum, neden: 'ORN yanlış malzeme' }));
    const pr = await parca(red, tr);
    assert.deepEqual([pr.hal, pr.alan?.ad, pr.neden], ['red', 'ORN operator', 'ORN yanlış malzeme']);
  });

  test('teslim kaydı açılmadan verilen istek: depo verdi yazar, alan ve lot uydurulmaz; reddedilen isteğin nedeni görünür', async () => {
    const h = await kart();
    await malKabul(h, '10');
    const a = await istasyon(), i = await ac('operator', h, null, '3');
    tamam(await istek('depo', 'POST', `/stok/malzeme-istekleri/${i.id}/teslim-et`, { surum: i.surum, karsilanan: '3', kaynakKonumId: kabul, istasyonId: a.id }));
    const p = (await izi('operator', `i${i.id}`)).parcalar;
    assert.deepEqual(p.map(ozet), [['alindi', 3, 'ORN depo', null]]);
    assert.deepEqual([p[0]!.id, p[0]!.no, p[0]!.lot, p[0]!.gonderim], [null, null, null, null]);

    const b = await ac('operator', h, a.id, '2', { kaynakIstasyonId: (await istasyon()).id });
    tamam(await istek('yonetici', 'POST', `/stok/malzeme-istekleri/${b.id}/reddet`, { surum: b.surum, neden: 'ORN elimizde yok' }));
    const t = await izi('operator', `i${b.id}`);
    assert.deepEqual([t.iptal, t.iptalNedeni, t.depodan, t.parcalar.length], [true, 'ORN elimizde yok', false, 0]);
  });

  test('bir kısmı alındıktan sonra kalanı iptal edilen istek: alınan durur, iptal edilen kalan yazar; tamamı iptalse yazmaz', async () => {
    const k = await kurulum('10');
    await teslimAl(await gonder(k, k.i.id, '6'), '6');
    const kalan = async () => (await izi('operator', `i${k.i.id}`));
    assert.deepEqual([Number((await kalan()).bekleyen), (await kalan()).iptalKalan], [4, undefined]);
    const acik = await o().sahip.tek<{ id: number; surum: number }>(`SELECT id::int AS id, surum FROM stok_malzeme_istegi WHERE malzeme_id = $1 AND durum NOT IN ('teslim', 'iptal')`, [k.h]);
    tamam(await istek('depo', 'POST', `/stok/malzeme-istekleri/${acik!.id}/iptal-et`, { surum: acik!.surum }));
    const t = await kalan();
    assert.deepEqual([t.iptal, Number(t.bekleyen), Number(t.iptalKalan), t.parcalar.map(ozet)], [false, 0, 4, [['alindi', 6, 'ORN depo', 'ORN operator']]]);
    const b = await kurulum('3');
    tamam(await istek('depo', 'POST', `/stok/malzeme-istekleri/${b.i.id}/iptal-et`, { surum: b.i.surum }));
    const u = await izi('operator', `i${b.i.id}`);
    assert.deepEqual([u.iptal, u.iptalKalan], [true, undefined]);
  });

  test('eksik alınan teslimin alması geri alınınca istek bütün miktarıyla yeniden bekler; kimse iptal etmediyse kalan iptal yazmaz', async () => {
    const k = await kurulum('10'), t = await teslimAl(await gonder(k, k.i.id, '3'), '1');
    const hareket = (await o().vt.tek<{ h: number }>('SELECT hareket_id::int AS h FROM stok_teslim WHERE id = $1', [t.id]))!.h;
    tamam(await istek('yonetici', 'POST', `/stok/hareketler/${hareket}/geri-al`, {}));
    const x = await izi('operator', k.iz);
    assert.deepEqual([x.iptal, Number(x.bekleyen), x.iptalKalan, x.parcalar.map((p) => p.hal)], [false, 10, undefined, ['geri_alindi']]);
  });

  test('okutarak almada götüren yoktur; itiraz edilince alındı kalır, iadesi yazar', async () => {
    const h = await kart();
    await malKabul(h, '10');
    const [a, b] = [await istasyon(), await istasyon()];
    const once = await teslimAl(await gonder({ h, a }, null, '6'), '6');
    const lot = (await o().vt.tek<{ n: string; k: string; p: number }>('SELECT p.lot_no AS n, k.kod AS k, p.id::int AS p FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id JOIN stok_konum k ON k.id = t.hedef_konum_id WHERE t.id = $1', [once.id]))!;
    const t = tamam(await istek<TeslimCevabi>('operator2', 'POST', '/stok/teslim-kutusu/okutarak-al',
      { kod: `LOT:${lot.n}`, yerKodu: lot.k, istasyonId: b.id, partiId: lot.p, statuId: null, miktar: '2', uretimEmriId: null, kaynakKimligi: randomUUID() })).teslim;
    const iz = await izi('operator2', `t${t.id}`), p = iz.parcalar[0]!;
    assert.deepEqual([iz.istenen, iz.isteyen, iz.nereden, iz.nereye, iz.depodan], [null, null, a.ad, b.ad, false]);
    assert.deepEqual([p.hal, p.onaysiz, p.goturen, p.gonderim, p.alan?.ad], ['alindi', 'okutarak', null, null, 'ORN operator2']);
    const itiraz = tamam(await istek<TeslimCevabi>('operator', 'POST', `/stok/teslimler/${t.id}/itiraz`, { surum: t.surum, neden: 'ORN bizim işimizindi' })).teslim;
    assert.ok(itiraz.id > 0);
    const sonra = (await izi('operator2', `t${t.id}`)).parcalar[0]!;
    assert.equal(sonra.hal, 'alindi');
    assert.match(sonra.itiraz?.iadeNo ?? '', /^TS-/);
  });

  test('kapsam: başka istasyonun isteği cevapta hiç yoktur; depo görür, kapsamdaki istek ve istasyondan istenen görünür', async () => {
    const k = await kurulum('5'), benim = await istasyon();
    await o().sahip.sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = $1', [id('dar')]);
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [id('dar'), benim.merkez]);
    const kisisiz = await ac('operator', k.h, null, '3');
    const m = await ac('dar', k.h, benim.id, '7');
    const dar = await izi('dar', `i${m.id}`);
    assert.deepEqual([dar.baskaSayisi, dar.baskalari], [0, []]);
    await govdedeYok('dar', k.i.no, kisisiz.no, 'ORN operator');
    const depo = await izi('depo', `i${m.id}`);
    assert.deepEqual(depo.baskalari.map((b) => [b.no, b.kisi.ad, b.nereye, b.ayniYer, Number(b.miktar)]), [[k.i.no, 'ORN operator', k.a.ad, false, 5], [kisisiz.no, 'ORN operator', null, false, 3]]);

    const benden = await ac('operator', k.h, k.a.id, '1', { kaynakIstasyonId: benim.id });
    assert.deepEqual((await izi('dar', `i${m.id}`)).baskalari.map((b) => b.no), [benden.no]);
    // Yeni istek yazılırken de aynı kapsam: kapsam dışındaki isteğin sayısı bile gelmez, kişinin kendi isteği kendisinindir.
    const yerler = async (kim: string) => malzemeYerleriCevabi.parse(tamam(await istek(kim, 'GET', `/stok/teslim-kutusu/malzeme-yerleri?malzemeId=${k.h}`)));
    const darda = await yerler('dar'), depoda = await yerler('depo');
    assert.deepEqual([darda.baskaSayisi, darda.baskalari?.map((b) => [b.no, b.kisi.ben, b.nereye, Number(b.miktar)])], [2, [[m.no, true, benim.ad, 7], [benden.no, false, k.a.ad, 1]]]);
    assert.deepEqual([depoda.baskaSayisi, depoda.baskalari?.map((b) => b.no)], [4, [k.i.no, kisisiz.no, m.no, benden.no]]);
    assert.equal((await izi('dar', `i${benden.id}`)).nereden, benim.ad);
  });

  test('kapsam dışı isteğe giden teslimi alan ya da götüren kişi teslimi görür, isteği görmez', async () => {
    const k = await kurulum('5'), t = await gonder(k, k.i.id, '5');
    await o().sahip.sorgu('UPDATE stok_teslim SET gonderen_kisi_id = $2 WHERE id = $1', [t.id, id('dar')]);
    const iz = await izi('dar', `t${t.id}`);
    assert.deepEqual([iz.no, iz.isteyen, iz.istenen, iz.parcalar.length], [null, null, null, 1]);
    await govdedeYok('dar', k.i.no);
  });

  test('istasyonu olan sınırsız kişinin listesine öteki istasyonların isteği girmez; kendi istasyonuna gelen işaretlidir', async () => {
    const k = await kurulum('5'), benim = await kurulum('6');
    await o().sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2020-01-01', 100)", [benim.a.id, id('istasyonlu')]);
    const l = (await takip('istasyonlu')).satirlar;
    assert.equal(l.some((x) => x.anahtar === k.iz), false);
    assert.equal(l.find((x) => x.anahtar === benim.iz)?.istasyonuma, true);
    assert.equal((await izi('operator', benim.iz)).istasyonuma, false);
  });

  test('listeler: kutu, sepet, götürülecekler ve depo penceresi aynı izi taşır; isteksiz sepet satırı kendi izidir', async () => {
    const k = await kurulum('8'), t = await gonder(k, k.i.id, '3');
    await sepete('depo', k, k.i.id, '2');
    await sepete('depo', k, null, '1', k.a.id);
    const kutu = tamam(await istek<TeslimKutusuCevabi>('operator', 'GET', '/stok/teslim-kutusu'));
    const depoda = tamam(await istek<MalzemeIstekleriCevabi>('depo', 'GET', '/stok/malzeme-istekleri')).satirlar.find((x) => x.id === k.i.id)!;
    const gidecek = tamam(await istek<GoturulecekCevabi>('depo', 'GET', '/stok/goturulecekler')).istekler.find((x) => x.id === k.i.id)!;
    const sepet = tamam(await istek<SepetCevabi>('depo', 'GET', '/stok/sepet')).satirlar.filter((x) => x.malzemeId === k.h);
    const istegim = kutu.isteklerim.find((x) => x.id === k.i.id)!, gelen = kutu.gelenler.find((x) => x.id === t.id)!, istekli = sepet.find((x) => x.istekId === k.i.id)!, elle = sepet.find((x) => x.istekId === null)!;
    assert.deepEqual([istegim, gelen, depoda, gidecek, istekli].map((x) => x.takip?.t.anahtar), [k.iz, k.iz, k.iz, k.iz, k.iz]);
    assert.deepEqual([gelen.takip!.parcaId, istekli.takip!.parcaId], [t.id, istekli.id]);
    assert.deepEqual([elle.takip!.t.anahtar, elle.takip!.t.isteyen, elle.takip!.t.nereye, elle.takip!.t.parcalar.length], [`s${elle.id}`, null, k.a.ad, 1]);
    assert.equal(Number(istegim.takip!.t.bekleyen), 3);
  });

  test('hangi iş: emir, ürün ve operasyon; iki adım isterse ikisi de yazar; teslimin adımı kendi adıyla', async () => {
    const [h, ym, a, b] = [await kart(), await kart('yarimamul'), await istasyon(), await istasyon()];
    await malKabul(h, '100');
    const tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORN-MT', 'ORN tip', 'TAL') RETURNING id");
    const proje = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.MT', 'ORN proje', $1) RETURNING id", [id('yonetici')]);
    const rev = await ekle(`INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'yarimamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [ym, id('yonetici')]);
    const adim = async (s: number, yer: { id: number }): Promise<IsEmriGirdisi> => ({
      sira: s, opNo: s * 10, ad: `ORN adım ${s}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`MTK${yer.id}-${s}`, 'ORN tezgah', yer.id]) },
      ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: h, miktar: '1' }] });
    const isEmirleri = [await adim(1, a), await adim(2, b), await adim(3, b)];
    const { uretimEmriId } = await o().vt.tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, id('yonetici')))!, { projeId: proje, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri }));
    const emirNo = (await o().vt.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [uretimEmriId]))!.n;
    const i1 = await ac('operator', h, a.id, '4', { uretimEmriId }), i2 = await ac('operator', h, b.id, '4', { uretimEmriId });
    const t1 = await izi('operator', `i${i1.id}`), t2 = await izi('operator', `i${i2.id}`);
    assert.deepEqual([t1.emirNo, t1.op, t2.op], [emirNo, 'OP 10', 'OP 20 ya da 30']);
    assert.match(t1.urun ?? '', /^ORN malzeme/);
    assert.deepEqual(t1.baskalari.map((x) => [x.no, x.emirNo]), [[i2.no, emirNo]]);
    // Teslim başka adıma gittiyse parça o adımı, istek kendininkini yazar.
    const ucuncu = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [uretimEmriId]);
    const t = await gonder({ h, a: b }, i2.id, '4');
    await o().sahip.sorgu('UPDATE stok_teslim SET is_emri_id = $2 WHERE id = $1', [t.id, ucuncu]);
    const son = await izi('operator', `i${i2.id}`);
    assert.deepEqual([son.op, son.parcalar[0]!.op], ['OP 20 ya da 30', 'OP 30 ORN adım 3']);
  });

  test('istek listesi: görüşü dışındaki istek listeyi düşürmez, satır izsiz gelir; depoda iz vardır', async () => {
    const h = await kart(), i = await ac('operator', h, null, '3');
    await ortam!.vt.sorgu("INSERT INTO rol (kod, ad) VALUES ('ornokur', 'ORN okur')");
    for (const x of ['sayfa.stok', 'stok.istek']) await ortam!.vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, $1 FROM rol WHERE kod = 'ornokur'", [x]);
    await giris('okur', 'ornokur');
    const satiri = async (kim: string) => tamam(await istek<MalzemeIstekleriCevabi>(kim, 'GET', '/stok/malzeme-istekleri?sayfaBoyu=100')).satirlar.find((x) => x.id === i.id)!;
    const okur = await satiri('okur'), depo = await satiri('depo');
    assert.equal('takip' in okur, false);
    assert.equal(depo.takip!.t.anahtar, `i${i.id}`);
    const { takip: _iz, ...izsiz } = depo;
    assert.deepEqual(okur, izsiz);
  });

  test('kendini ya da sonrakini gösteren kimlik zincir kurmaz, sorgu biter', async () => {
    const h = await kart(), a = await istasyon(), i = await ac('operator', h, a.id, '1');
    const kimlik = (n: number) => `${'x'.repeat(100)}~k${n}`;
    // Sorgu bitmezse test sınırda asılı kalmasın: yalnız bu bağlantıya kısa süre sınırı.
    const zincir = (idler: number[]) => o().vt.tx(async (db) => { await db.sorgu("SET LOCAL statement_timeout = '5s'"); return istekZincirleri(db, idler); });
    const yaz = (id: number, k: string) => o().sahip.sorgu('UPDATE stok_malzeme_istegi SET kaynak_kimligi = $2 WHERE id = $1', [id, k]);
    await yaz(i.id, kimlik(i.id));
    assert.deepEqual((await zincir([i.id])).map((x) => [x.kok, x.id]), [[i.id, i.id]]);
    const j = await ac('operator', h, a.id, '1');
    await yaz(i.id, kimlik(j.id));
    await yaz(j.id, `${'x'.repeat(100)}~k${i.id}.2`);
    assert.deepEqual((await zincir([i.id])).map((x) => [x.kok, x.id]), [[i.id, i.id], [i.id, j.id]]);
    tamam(await istek('operator', 'GET', '/stok/teslim-kutusu/takip'));
  });

  test('okuma sayısı satırla büyümez', async () => {
    const say = async (): Promise<[number, number]> => o().vt.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, { get: (h, ad, al) => {
        const d = Reflect.get(h, ad, al) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } }) as Db;
      const k = (await kullaniciYukle(db, id('operator')))!;
      return [(await malzemeTakibi(sayan, k)).satirlar.length, n];
    });
    const [once, ilk] = await say();
    for (let x = 0; x < 6; x += 1) { const k = await kurulum('5'); await gonder(k, k.i.id, '2'); await sepete('depo', k, k.i.id, '1'); }
    const [sonra, son] = await say();
    assert.equal(sonra, once + 6);
    assert.equal(son, ilk);
  });

  test('200 kaydı aşan listede sınıra takıldığı söylenir; yarım kalan iş sınıra önce girer', async () => {
    const h = await kart(), acik = await ac('operator', h, (await istasyon()).id, '1');
    const oku = async (): Promise<MalzemeTakibiCevabi> => tamam(await istek<MalzemeTakibiCevabi>('operator', 'GET', '/stok/teslim-kutusu/takip'));
    assert.equal((await oku()).sinirda, false);
    await o().sahip.sorgu(`INSERT INTO stok_malzeme_istegi (no, kaynak_kimligi, malzeme_id, miktar, kisi_id, durum, kapatan_kisi_id, acilis)
      SELECT 'ORN-SNR-' || g, 'orn-snr-' || g, $1, 1, $2, 'iptal', $2, now() + interval '1 hour' FROM generate_series(1, 201) g`, [h, id('operator')]);
    const dolu = await oku();
    assert.equal(dolu.sinirda, true);
    assert.ok(dolu.satirlar.some((t) => t.anahtar === `i${acik.id}`));
  });
});
