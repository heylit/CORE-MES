import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { kabulAsimiAyrintisi, olagandisiMiktarAyrintisi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4820: siparişi aşan ya da belgede kopya görünen mal kabul onaysız hiçbir şey yazmaz; onaylanınca olduğu gibi yazılır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
interface Satir { malzemeId: number; miktar: string; siparisSatirId: number; siparisMiktari?: string; parti?: { tedarikciPartiNo: string }; partiId?: number }
interface Onay { siparisSatirId: number; fazla: string | null; tekrar: boolean }

describe('4820 mal kabulde sipariş aşımı onayı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  let kisi = 0, sira = 0, talepSira = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const post = async (url: string, payload: object, { kimlik = randomUUID() as string, ad = 'depo' } = {}) => {
    const c = await app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: cerezler.get(ad)!, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload });
    const govde = c.json() as { belge?: { id: number; no: string }; kod?: string; alan?: string; mesaj?: string; ayrinti?: unknown };
    const asim = kabulAsimiAyrintisi.safeParse(govde.ayrinti);
    return { durum: c.statusCode, govde, asim: asim.success ? asim.data.kabulAsimi : [] };
  };
  type Cevap = Awaited<ReturnType<typeof post>>;
  const sorulan = (c: Cevap) => { assert.deepEqual([c.durum, c.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(c.govde)); return c.asim.map((x) => [x.siparisSatirId, Number(x.onceki), Number(x.simdiki), x.fazla === null ? null : Number(x.fazla), x.tekrar]); };
  const onayi = (c: Cevap): Onay[] => c.asim.map((x) => ({ siparisSatirId: x.siparisSatirId, fazla: x.fazla, tekrar: x.tekrar }));
  const yazildi = (c: Cevap): number => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde.belge!.id; };
  async function kart(ek: { tur?: string; birimKg?: number } = {}): Promise<number> {
    sira += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KAS-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, birim_agirlik_kg, hizmet_yonu)
       VALUES ($1, $2, 'KAS-DNM-', $3, 'aktif', $4, $5, $5, $6, $7) RETURNING no`,
      [`kas-dnm-${sira}`, ek.tur ?? 'hammadde', sira, JSON.stringify({ id: `kas-dnm-${sira}`, com: { ad: `Deneme ORN-sac ${sira}`, birim: 'adet' } }), kisi, ek.birimKg ?? null, ek.tur === 'hizmet' ? 'alinan' : null]))!.no;
  }
  async function siparis(malzemeNo: number, miktar: string, birim = 'adet'): Promise<number> {
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const s = o().sahip;
    await s.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [t, 96000 + (talepSira += 1), kisi]);
    await s.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, malzemeNo]);
    await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme ORN-sac', $3)", [t, kl, katalog]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, tedarikci_adi) VALUES ($1, $2, 'TRY', current_date, 'ORN Celik')", [t, tk]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    return (await s.tek<{ id: number }>('INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, $4, $5) RETURNING id', [t, tk, kl, miktar, birim]))!.id;
  }
  async function kalem(miktar: string): Promise<{ m: number; ss: number; satir: (n: string, ek?: Partial<Satir>) => Satir }> {
    const m = await kart();
    const ss = await siparis(m, miktar);
    return { m, ss, satir: (n, ek = {}) => ({ malzemeId: m, miktar: n, siparisSatirId: ss, ...ek }) };
  }
  const kabul = (satirlar: Satir[], asimOnayi?: Onay[], secenek?: { kimlik?: string; ad?: string }) => post('/stok/mal-kabul', { tur: 'satin_alma', satirlar, ...(asimOnayi ? { asimOnayi } : {}) }, secenek);
  const duzelt = (id: number, satirlar: Satir[], asimOnayi?: Onay[]) => post(`/stok/mal-kabuller/${String(id)}/duzelt`, { satirlar, ...(asimOnayi ? { asimOnayi } : {}) });
  const stok = async (m: number) => Number((await o().sahip.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [m]))!.m ?? '0');
  const net = async (ss: number) => Number((await o().sahip.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM satin_alma_teslim WHERE siparis_satiri_id = $1', [ss]))!.m ?? '0');
  const belgeSayisi = async (m: number) => (await o().sahip.tek<{ n: number }>('SELECT count(DISTINCT mal_kabul_id)::int AS n FROM stok_mal_kabul_satiri WHERE malzeme_id = $1', [m]))!.n;
  // Bütün tabloların satır sayısı: onaysız istek stok, lot, teslim, görev, bildirim, numara, karne ya da rezerve yazarsa fark görünür.
  const sayimlar = async (): Promise<Record<string, number>> => {
    const t = await o().sahip.sorgu<{ ad: string }>("SELECT quote_ident(tablename) AS ad FROM pg_tables WHERE schemaname = 'public' ORDER BY 1");
    const r = await o().sahip.sorgu<{ ad: string; n: number }>(t.map((x) => `SELECT '${x.ad}' AS ad, count(*)::int AS n FROM ${x.ad}`).join(' UNION ALL '));
    return Object.fromEntries(r.map((x) => [x.ad, x.n]));
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_kabul_asimi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const rol = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const [depo, operator, yon] = [await rol('depo'), await rol('operator'), await rol('yonetici')];
    for (const i of ['stok.giris', 'stok.geri-al']) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [depo, i]);
    for (const [ad, r] of [['depo', depo], ['depo2', depo], ['operator', operator]] as const) {
      await ortam.vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, kisi, k, r);
        await rolAl(db, kisi, k, yon);
      });
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'KAS-KRN', 'karantina' FROM stok_konum WHERE kod = 'KABUL'");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('7 lik siparişe 7+7: onaysız hiçbir tabloya yazmaz; onaylanınca iki lot, 14 stok, tek belge', async () => {
    const { m, ss, satir } = await kalem('7');
    const once = await sayimlar();
    const c = await kabul([satir('7'), satir('7')]);
    assert.deepEqual(sorulan(c), [[ss, 0, 14, 7, true]]);
    assert.deepEqual([c.asim[0]!.kalemAdi, c.asim[0]!.birim, Number(c.asim[0]!.siparis)], ['Deneme ORN-sac', 'adet', 7]);
    assert.deepEqual(await sayimlar(), once);
    yazildi(await kabul([satir('7'), satir('7')], onayi(c)));
    assert.deepEqual([await stok(m), await net(ss), await belgeSayisi(m)], [14, 14, 1]);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(DISTINCT parti_id)::int AS n FROM stok_mal_kabul_satiri WHERE malzeme_id = $1', [m]))!.n, 2);
  });

  test('kalan kadar kabul sormaz; kalanı 1 aşan ve tamamlanmış siparişe gelen sorar', async () => {
    const { m, ss, satir } = await kalem('7');
    yazildi(await kabul([satir('4')]));
    assert.deepEqual(sorulan(await kabul([satir('4')])), [[ss, 4, 4, 1, false]]);
    yazildi(await kabul([satir('3')]));
    assert.deepEqual(sorulan(await kabul([satir('1')])), [[ss, 7, 1, 1, false]]);
    assert.equal(await stok(m), 7);
  });

  test('sipariş aşılmadan kopya satır sorulur, iki lot sorulmaz; kayıtlı lot numarasıyla yazılan lot aynı sayılır', async () => {
    const { m, ss, satir } = await kalem('100');
    const kopya = await kabul([satir('7'), satir('7')]);
    assert.deepEqual(sorulan(kopya), [[ss, 0, 14, null, true]]);
    yazildi(await kabul([satir('4', { parti: { tedarikciPartiNo: 'ORN-L1' } }), satir('3', { parti: { tedarikciPartiNo: 'ORN-L2' } })]));
    const partiId = Number((await o().sahip.tek<{ id: string }>("SELECT id FROM stok_parti WHERE malzeme_id = $1 AND tedarikci_parti_no = 'ORN-L1'", [m]))!.id);
    assert.deepEqual(sorulan(await kabul([satir('5', { partiId }), satir('5', { parti: { tedarikciPartiNo: ' orn-l1' } })])), [[ss, 7, 10, null, true]]);
    yazildi(await kabul([satir('7'), satir('7')], onayi(kopya)));
    assert.equal(await stok(m), 21);
  });

  test('onaydan sonra araya giren kabul fazlayı büyütürse güncel sayıyla yeniden sorulur; küçülürse sorulmaz', async () => {
    const { ss, satir } = await kalem('7');
    const c = await kabul([satir('8')]);
    assert.deepEqual(sorulan(c), [[ss, 0, 8, 1, false]]);
    const ara = yazildi(await kabul([satir('2')], undefined, { ad: 'depo2' }));
    const yine = await kabul([satir('8')], onayi(c));
    assert.deepEqual(sorulan(yine), [[ss, 2, 8, 3, false]]);
    yazildi(await duzelt(ara, []));
    yazildi(await kabul([satir('8')], onayi(yine)));
    assert.equal(await net(ss), 8);
  });

  test('iki kişi aynı anda 7 şer: biri yazılır, öteki yazılanı görerek sorulur', async () => {
    const { m, ss, satir } = await kalem('7');
    const l = await Promise.all([kabul([satir('7')]), kabul([satir('7')], undefined, { ad: 'depo2' })]);
    assert.deepEqual(l.map((x) => x.durum).sort(), [200, 409]);
    assert.deepEqual(sorulan(l.find((x) => x.durum === 409)!), [[ss, 7, 7, 7, false]]);
    assert.deepEqual([await stok(m), await belgeSayisi(m)], [7, 1]);
  });

  test('iki siparişi ters sırada yazan eşzamanlı kabuller bitince toplam ve soru doğru', async () => {
    const [a, b] = [await kalem('7'), await kalem('7')];
    const l = await Promise.all([kabul([a.satir('4'), b.satir('4')]), kabul([b.satir('4'), a.satir('4')], undefined, { ad: 'depo2' })]);
    assert.deepEqual(l.map((x) => x.durum).sort(), [200, 409], JSON.stringify(l.map((x) => x.govde)));
    assert.deepEqual(sorulan(l.find((x) => x.durum === 409)!).sort((x, y) => Number(x[0]) - Number(y[0])), [[a.ss, 4, 4, 1, false], [b.ss, 4, 4, 1, false]]);
    assert.deepEqual([await stok(a.m), await stok(b.m)], [4, 4]);
  });

  test('sipariş kg, stok adet: aşım sipariş biriminde; tartılan kg karşılaştırılır, karttan çevrimin yuvarlaması sorulmaz', async () => {
    const m = await kart({ birimKg: 24 });
    const ss = await siparis(m, '240', 'kg');
    const satir = (miktar: string, siparisMiktari?: string): Satir => ({ malzemeId: m, miktar, siparisSatirId: ss, ...(siparisMiktari ? { siparisMiktari } : {}) });
    const c = await kabul([satir('11')]);
    assert.deepEqual([sorulan(c), c.asim[0]!.birim], [[[ss, 0, 264, 24, false]], 'kg']);
    assert.deepEqual(sorulan(await kabul([satir('10', '240.4')])), [[ss, 0, 240.4, 0.4, false]]);
    yazildi(await kabul([satir('10')]));
    const m2 = await kart({ birimKg: 3.3333 });
    const ss2 = await siparis(m2, '33.33', 'kg');
    yazildi(await kabul([{ malzemeId: m2, miktar: '10', siparisSatirId: ss2 }]));
    assert.ok(await net(ss2) > 33.33);
  });

  test('düzeltme: aynı miktar, 7+7 den 7+0 ve iptal sormaz; 7 den 9 a sorar, onaysız eski belge durur', async () => {
    const { m, ss, satir } = await kalem('7');
    let id = yazildi(await kabul([satir('7')]));
    id = yazildi(await duzelt(id, [satir('7')]));
    const c = await duzelt(id, [satir('9')]);
    assert.deepEqual(sorulan(c), [[ss, 0, 9, 2, false]]);
    assert.deepEqual([await stok(m), await net(ss)], [7, 7]);
    id = yazildi(await duzelt(id, [satir('9')], onayi(c)));
    yazildi(await duzelt(id, []));
    assert.deepEqual([await stok(m), await net(ss)], [0, 0]);
    const cift = await kabul([satir('7'), satir('7')]);
    const ikili = yazildi(await kabul([satir('7'), satir('7')], onayi(cift)));
    yazildi(await duzelt(ikili, [satir('7'), satir('0')]));
    assert.deepEqual([await stok(m), await net(ss)], [7, 7]);
  });

  test('düzeltme: sipariş başka belgeyle zaten aşılmışsa yalnız büyüyen fazla sorulur', async () => {
    const { ss, satir } = await kalem('7');
    yazildi(await kabul([satir('7')]));
    let id = yazildi(await kabul([satir('7')], [{ siparisSatirId: ss, fazla: '7', tekrar: false }]));
    id = yazildi(await duzelt(id, [satir('7', { parti: { tedarikciPartiNo: 'ORN-L9' } })]));
    id = yazildi(await duzelt(id, [satir('5')]));
    assert.deepEqual(sorulan(await duzelt(id, [satir('8')])), [[ss, 7, 8, 8, false]]);
  });

  test('kapanmış siparişin belgesi düzeltilip artarsa sorulur, onaylanınca yazılır', async () => {
    const { ss, satir } = await kalem('7');
    const id = yazildi(await kabul([satir('7')]));
    await o().sahip.sorgu(`UPDATE satin_alma_siparis p SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-4820', logo_kapatma_durumu = 'bekliyor'
      FROM satin_alma_siparis_satiri s WHERE s.id = $1 AND p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id`, [ss]);
    const c = await duzelt(id, [satir('8')]);
    assert.deepEqual(sorulan(c), [[ss, 0, 8, 1, false]]);
    yazildi(await duzelt(id, [satir('8')], onayi(c)));
    assert.equal(await net(ss), 8);
  });

  test('hizmet siparişi (stoğa girmeyen) aşımda sorar; siparişsiz tür sormaz', async () => {
    const h = await kart({ tur: 'hizmet' });
    const ss = await siparis(h, '2');
    assert.deepEqual(sorulan(await kabul([{ malzemeId: h, miktar: '3', siparisSatirId: ss }])), [[ss, 0, 3, 1, false]]);
    const m = await kart();
    yazildi(await post('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: m, miktar: '7', aciklama: 'ORN-deneme' }, { malzemeId: m, miktar: '7', aciklama: 'ORN-deneme' }] }));
  });

  test('onaylı istek aynı kimlikle yinelenince tek belge; ret kimliği tüketmez', async () => {
    const { m, satir } = await kalem('7');
    const kimlik = randomUUID();
    const c = await kabul([satir('9')], undefined, { kimlik });
    sorulan(c);
    const ilk = yazildi(await kabul([satir('9')], onayi(c), { kimlik }));
    assert.equal(yazildi(await kabul([satir('9')], onayi(c), { kimlik })), ilk);
    assert.deepEqual([await stok(m), await belgeSayisi(m)], [9, 1]);
  });

  test('yetkisiz 403, başka doğrulama hatası sorudan önce; bozuk onay şemada reddedilir, ilgisiz onay yok sayılır', async () => {
    const { m, ss, satir } = await kalem('7');
    assert.equal((await kabul([satir('9')], undefined, { ad: 'operator' })).durum, 403);
    const hatali = await kabul([satir('9'), { ...satir('1'), malzemeId: 2147483000 }]);
    assert.deepEqual([hatali.durum, hatali.govde.alan], [400, 'satirlar.1.malzemeId']);
    const bozuk = async (asimOnayi: unknown) => (await post('/stok/mal-kabul', { tur: 'satin_alma', satirlar: [satir('9')], asimOnayi })).durum;
    assert.equal(await bozuk([{ siparisSatirId: ss, fazla: 'çok', tekrar: false }]), 400);
    assert.equal(await bozuk(Array.from({ length: 201 }, () => ({ siparisSatirId: ss, fazla: '9', tekrar: false }))), 400);
    assert.equal(await bozuk([{ siparisSatirId: 2147483000, fazla: '9', tekrar: true }, { siparisSatirId: ss, fazla: '-9', tekrar: false }]), 409);
    assert.equal(await stok(m), 0);
    yazildi(await kabul([satir('9')], [{ siparisSatirId: ss, fazla: '1', tekrar: false }, { siparisSatirId: ss, fazla: '2', tekrar: false }]));
  });

  // 4927: siparişsiz satır malzemenin eski kabulleriyle karşılaştırılır.
  const bagsiz = (m: number, miktar: string) => ({ malzemeId: m, miktar, aciklama: 'ORN-deneme' });
  const serbest = (satirlar: object[], ek: object = {}, secenek?: { kimlik?: string; ad?: string }) => post('/stok/mal-kabul', { tur: 'diger', satirlar, ...ek }, secenek);
  const olagandisi = (c: Cevap) => {
    assert.deepEqual([c.durum, c.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(c.govde));
    return olagandisiMiktarAyrintisi.parse(c.govde.ayrinti).olagandisiMiktar;
  };
  const sayilari = (c: Cevap) => olagandisi(c).map((x) => [x.malzemeId, Number(x.miktar), Number(x.enBuyuk)]);
  const miktarOnayi = (c: Cevap) => olagandisi(c).map((x) => ({ malzemeId: x.malzemeId, miktar: x.miktar }));

  test('4927 siparişsiz satır: ilk kabul ve 10 kat sorulmaz; aşan onaysız hiçbir tabloya yazmaz, onaylanınca aynı kimlikle tek belge', async () => {
    const m = await kart();
    yazildi(await serbest([bagsiz(m, '50')]));
    yazildi(await serbest([bagsiz(m, '20')]));
    yazildi(await serbest(Array.from({ length: 6 }, () => bagsiz(m, '50'))));
    const once = await sayimlar();
    const kimlik = randomUUID();
    const c = await serbest([bagsiz(m, '40'), bagsiz(m, '1000000')], {}, { kimlik });
    assert.deepEqual(sayilari(c), [[m, 1000000, 50]]);
    assert.match(c.govde.mesaj ?? '', /yazılan 1000000, bugüne dek en büyük kabul 50\./);
    assert.equal(olagandisi(c)[0]!.birim, 'adet');
    assert.deepEqual(await sayimlar(), once);
    assert.deepEqual(sayilari(await serbest([bagsiz(m, '1000001')], { miktarOnayi: miktarOnayi(c) })), [[m, 1000001, 50]], 'onay görülen miktara kadardır');
    const govde = [bagsiz(m, '40'), bagsiz(m, '1000000')];
    const ilk = yazildi(await serbest(govde, { miktarOnayi: miktarOnayi(c) }, { kimlik }));
    assert.equal(yazildi(await serbest(govde, { miktarOnayi: miktarOnayi(c) }, { kimlik })), ilk);
    assert.equal(await stok(m), 50 + 20 + 300 + 40 + 1000000);
    // Yanlış yazılmış giriş düzeltilince ölçü olmaktan çıkar.
    yazildi(await duzelt(ilk, [bagsiz(m, '40') as unknown as Satir]));
    assert.deepEqual(sayilari(await serbest([bagsiz(m, '501')])), [[m, 501, 50]]);
  });

  test('4927 ölçü: siparişli kabul sayılır; başlangıç stoğu, iade ve fason dönüşü sayılmaz', async () => {
    const { m, satir } = await kalem('50');
    yazildi(await kabul([satir('50')]));
    assert.deepEqual(sayilari(await serbest([bagsiz(m, '501')])), [[m, 501, 50]]);
    for (const [ad, sql] of [
      ['başlangıç', "UPDATE stok_mal_kabul SET tur = 'baslangic' WHERE id = $1"],
      ['iade', "UPDATE stok_mal_kabul SET tur = 'iade' WHERE id = $1"],
      ['fason dönüşü', 'UPDATE stok_mal_kabul_satiri SET fason_cikis_hareket_id = hareket_id WHERE mal_kabul_id = $1'],
    ] as const) {
      // Fason dönüşü yalnız sipariş satırıyla yazılır.
      const siparisli = ad === 'fason dönüşü' ? await kalem('1') : null;
      const x = siparisli?.m ?? await kart();
      const belge = yazildi(siparisli ? await kabul([siparisli.satir('1')]) : await serbest([bagsiz(x, '1')]));
      await o().sahip.tx(async (db) => {
        const tablolar = ['stok_mal_kabul', 'stok_mal_kabul_satiri'];
        for (const t of tablolar) await db.sorgu(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
        await db.sorgu(sql, [belge]);
        for (const t of tablolar) await db.sorgu(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
      });
      yazildi(await serbest([bagsiz(x, '5000')]));
      assert.equal(await stok(x), 5001, ad);
    }
  });

  test('4927 düzeltme: yazılı miktar yeniden sorulmaz, büyüyen sorulur ve eski belge durur; siparişe bağlı satır sorulmaz', async () => {
    const m = await kart();
    yazildi(await serbest([bagsiz(m, '50')]));
    const b = yazildi(await serbest([bagsiz(m, '60')]));
    const c = await duzelt(b, [bagsiz(m, '6000') as unknown as Satir]);
    assert.deepEqual(sayilari(c), [[m, 6000, 50]]);
    assert.equal(await stok(m), 110);
    const yeni = yazildi(await post(`/stok/mal-kabuller/${String(b)}/duzelt`, { satirlar: [bagsiz(m, '6000')], miktarOnayi: miktarOnayi(c) }));
    yazildi(await duzelt(yeni, [bagsiz(m, '6000') as unknown as Satir]));
    assert.equal(await stok(m), 6050);
    const sip = await kalem('9000');
    yazildi(await kabul([sip.satir('1')]));
    yazildi(await kabul([sip.satir('8000')]));
  });
});
