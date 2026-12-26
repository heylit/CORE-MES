import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { OeeCevabi } from '#paylasilan/sozlesme/oee.ts';
import type { RaporCevabi, RaporOlcusu } from '#paylasilan/sozlesme/rapor.ts';
import type { TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { uygulamaSecenekleri } from '../../uygulama-secenekleri.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { rapor, terminalOeesi } from './rapor.ts';
import { oee } from './servis.ts';

const PAROLA = 'dogru-parola-1';
// 2020-01-06 pazartesidir.
const an = (gun: '06' | '07' | '08', saat: string): string => `2020-01-${gun}T${saat}:00+03:00`;
const ms = (gun: '06' | '07' | '08', saat: string): number => Date.parse(an(gun, saat));

// 4717: Raporlar terminal günlüğünü değil, OEE'nin okuduğu üretim kaydını okur; oranı OEE sayfasıyla aynı çıkar.
describe('rapor (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
  let cerez = '';
  const ids = { merkezA: 0, merkezB: 0, A: 0, EL: 0, B: 0, M1: 0, M2: 0 };
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);
  const oku = (sinirlar: number[], suzgec: { isMerkezi?: string; istasyon?: string; vardiya?: string } = {}, kisi = yonetici, simdi?: number) =>
    tx((db) => rapor(db, kisi, { sinirlar, ...suzgec }, simdi));
  const iste = (kimin: string, url: string) => app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: kimin } });

  async function giris(kullaniciAdi: string): Promise<string> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0]!;
  }
  async function yaz<T>(url: string, payload: object, baslik: Record<string, string> = {}): Promise<T> {
    const c = await app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: cerez, ...baslik }, payload });
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  }
  async function kisiKur(kullaniciAdi: string, islem: string): Promise<{ kisi: Kullanici; cerez: string }> {
    const yoneticiRolu = await ekle("SELECT id FROM rol WHERE kod = 'yonetici'");
    const rol = await ekle('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${kullaniciAdi}`]);
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, islem]);
    const kisi = await tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `ORN ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonetici.id, id, rol);
      await rolAl(db, yonetici.id, id, yoneticiRolu);
      return (await kullaniciYukle(db, id))!;
    });
    return { kisi, cerez: await giris(kullaniciAdi) };
  }
  async function emirAc(istasyonId: number, makineId: number | null, parcaAd: string): Promise<{ emir: number; is: number }> {
    const tip = await ekle("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'RPR-T'");
    const emir = await ekle("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('ORN-RPR', $1, 500, $2, $3, 'planli') RETURNING id", [parcaAd, istasyonId, yonetici.id]);
    const is = await ekle(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, makine_id, birim_sure_dk) VALUES ($1, 1, 10, $2, 'Tornalama', $3, $4, 1.5) RETURNING id",
      [emir, tip, istasyonId, makineId]);
    return { emir, is };
  }
  const kullanim = (e: { emir: number; is: number }, istasyonId: number, makineId: number, bas: string, bit: string) => o().sahip.sorgu(
    `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama, bitis, kapatan_id)
     VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $5)`, [e.emir, e.is, istasyonId, makineId, yonetici.id, bas, bit]);
  let nedenId = 0;
  let smartesKimligi = 0;
  const sayim = (e: { emir: number; is: number }, istasyonId: number, tur: 'saglam' | 'hurda' | 'red' | 'karar_bekliyor', adet: number, zaman: string, kaynak: 'terminal' | 'smartes' | 'elle' | 'gecmis' = 'terminal') => o().sahip.sorgu(
    `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, zaman, is_emri_id, kaynak, kaynak_kimligi)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10, $11)`,
    [e.emir, yonetici.id, istasyonId, tur, adet, tur === 'hurda' ? nedenId : null, tur === 'red', zaman, e.is, kaynak, kaynak === 'smartes' ? (smartesKimligi += 1) : null]);

  before(async () => {
    ortam = await testVeritabaniKur('oee_rapor');
    app = await uygulamaKur(uygulamaSecenekleri(ortam.vt, ortam.ayar));
    yonetici = await tx(async (db) => (await kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })))!);
    cerez = await giris('yonetici');
    const merkez = (kod: string) => ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $1) RETURNING id', [kod]);
    const istasyon = (kod: string, m: number) => ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif, tip) VALUES ($1, $1, $2, true, 'talasli') RETURNING id", [kod, m]);
    const makine = (kod: string, i: number) => ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [kod, i]);
    ids.merkezA = await merkez('RPR-A');
    ids.merkezB = await merkez('RPR-B');
    ids.A = await istasyon('RPR-IA', ids.merkezA);
    ids.EL = await istasyon('RPR-EL', ids.merkezA);
    ids.B = await istasyon('RPR-IB', ids.merkezB);
    ids.M1 = await makine('RPR-M1', ids.A);
    ids.M2 = await makine('RPR-M2', ids.A);
    await makine('RPR-MB', ids.B);
    nedenId = await ekle("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('RPR-H', 'ORN ölçü dışı', 981) RETURNING id");
    await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('RPR-T', 'ORN tip', 'TAL') RETURNING id");
    for (const [ad, baslangic, bitis] of [['ORN Gündüz', '08:00', '16:00'], ['ORN Gece', '22:00', '06:00']] as const) {
      const t = await yaz<TakvimCevabi>('/vardiyalar', { ad, baslangic, bitis, molalar: [] }, { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() });
      await yaz('/vardiya-matrisi/degistir', { isMerkeziId: ids.merkezA, gun: 1, vardiyaId: t.vardiyalar.find((v) => v.ad === ad)!.id, acik: true });
    }
    const e = await emirAc(ids.A, ids.M1, 'ORN Flanş');
    await kullanim(e, ids.A, ids.M1, an('06', '09:00'), an('06', '11:00'));
    await kullanim(e, ids.A, ids.M1, an('06', '23:00'), an('07', '01:00'));
    await sayim(e, ids.A, 'saglam', 40, an('06', '10:00'));
    await sayim(e, ids.A, 'saglam', 20, an('06', '10:30'), 'smartes');
    await sayim(e, ids.A, 'saglam', 12, an('06', '15:00'), 'elle');
    await sayim(e, ids.A, 'hurda', 2, an('06', '10:40'));
    await sayim(e, ids.A, 'red', 3, an('06', '10:50'));
    // Vardiya dışı, gece yarısından sonra (gece vardiyasında) ve devir girişi.
    await sayim(e, ids.A, 'saglam', 5, an('06', '18:00'));
    await sayim(e, ids.A, 'saglam', 30, an('07', '00:30'));
    await sayim(e, ids.A, 'saglam', 900, an('06', '10:00'), 'gecmis');
    // Makinesiz istasyon.
    const el = await emirAc(ids.EL, null, 'ORN Kapak');
    await sayim(el, ids.EL, 'saglam', 7, an('06', '09:00'));
    await sayim(el, ids.EL, 'hurda', 4, an('06', '09:10'));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const IKI_GUN = [ms('06', '00:00'), ms('08', '00:00')];
  const dort = (x: { oee: number | null; kullanilabilirlik: number | null; performans: number | null; kalite: number | null }) =>
    ({ oee: x.oee, kullanilabilirlik: x.kullanilabilirlik, performans: x.performans, kalite: x.kalite });

  test('oranlar ve süreler aynı aralıkta OEE sayfasıyla aynıdır', async () => {
    const r = await oku(IKI_GUN);
    const g: OeeCevabi = await tx((db) => oee(db, yonetici, { baslangic: '2020-01-06', bitis: '2020-01-07' }));
    assert.notEqual(g.tesis.oee, null);
    assert.deepEqual({ ...dort(r.tesis), planliDk: r.tesis.planliDk, calismaDk: r.tesis.calismaDk }, { ...dort(g.tesis), planliDk: g.tesis.planliDk, calismaDk: g.tesis.calismaDk });
    for (const i of g.istasyonlar) assert.deepEqual(dort(r.istasyonlar.find((x) => x.kod === i.kod)!), dort(i), i.kod);
    assert.equal(r.tesis.planliDk, 2 * 960);
    assert.equal(r.tesis.calismaDk, 240);
  });

  test('adetler terminal, SmartES ve elle girişi, vardiya dışını ve makinesiz istasyonu da sayar; devir girişini saymaz', async () => {
    const r = await oku(IKI_GUN);
    const adet = (kod: string) => { const i = r.istasyonlar.find((x) => x.kod === kod)!; return [i.saglam, i.hurda]; };
    assert.deepEqual(adet('RPR-IA'), [40 + 20 + 12 + 5 + 30, 5]);
    assert.deepEqual(adet('RPR-EL'), [7, 4]);
    assert.deepEqual([r.tesis.saglam, r.tesis.hurda], [114, 9]);
    assert.deepEqual(r.hurdaNedenleri, [{ ad: 'ORN ölçü dışı', adet: 6 }, { ad: 'Kalite reddi', adet: 3 }]);
    assert.deepEqual(r.hurdaParcalari, [{ ad: 'ORN Flanş', adet: 5 }, { ad: 'ORN Kapak', adet: 4 }]);
  });

  test('OE-22: vardiyası girilmemiş makine kodla söylenir, süzgece uyar; adedi sayılır, oranı üst toplama girmez', async () => {
    assert.deepEqual((await oku(IKI_GUN)).vardiyasizMakineler, ['RPR-MB']);
    assert.deepEqual((await oku(IKI_GUN, { vardiya: 'ORN Gündüz' })).vardiyasizMakineler, ['RPR-MB']);
    assert.deepEqual((await oku(IKI_GUN, { isMerkezi: 'RPR-A' })).vardiyasizMakineler, []);
    // Kendi haftası: sayım silinmez, öbür testlerin aralığına karışmasın.
    const gun = (saat: string) => `2020-02-10T${saat}:00+03:00`;
    const aralik = [Date.parse(gun('00:00')), Date.parse('2020-02-12T00:00:00+03:00')];
    const once = await oku(aralik);
    const mb = await ekle("SELECT id::int AS id FROM makine WHERE kod = 'RPR-MB'");
    const e = await emirAc(ids.B, mb, 'ORN Mil');
    await kullanim(e, ids.B, mb, gun('09:00'), gun('10:00'));
    await sayim(e, ids.B, 'saglam', 11, gun('09:30'));
    const r = await oku(aralik);
    assert.deepEqual({ ...r.tesis, saglam: 0 }, { ...once.tesis, saglam: 0 });
    assert.equal(r.tesis.saglam, once.tesis.saglam + 11);
    assert.deepEqual(r.istasyonlar.filter((i) => i.kod === 'RPR-IB').map((i) => [i.saglam, i.oee, i.planliDk]), [[11, null, null]]);
  });

  test('makinesiz istasyonun oranı null, kaydı olmayan istasyonun adedi sıfırdır', async () => {
    const r = await oku(IKI_GUN);
    const el = r.istasyonlar.find((x) => x.kod === 'RPR-EL')!;
    assert.deepEqual({ ...dort(el), planliDk: el.planliDk }, { oee: null, kullanilabilirlik: null, performans: null, kalite: null, planliDk: null });
    const b = r.istasyonlar.find((x) => x.kod === 'RPR-IB')!;
    assert.deepEqual([b.saglam, b.hurda, b.oee], [0, 0, null]);
  });

  test('gün satırı verilen sınırla kesilir: gece yarısından sonraki üretim vardiyanın başladığı gündedir, günlerin toplamı aralıktır', async () => {
    const r = await oku([ms('06', '00:00'), ms('07', '06:00'), ms('08', '00:00')]);
    assert.equal(r.gunler.length, 2);
    const [pzt, sali] = r.gunler as [RaporOlcusu, RaporOlcusu];
    assert.deepEqual([pzt.saglam, pzt.calismaDk, pzt.planliDk], [114, 240, 1920]);
    assert.deepEqual([sali.saglam, sali.calismaDk, sali.planliDk, sali.oee], [0, 0, 0, null]);
    const gece = await oku([ms('06', '00:00'), ms('07', '00:00'), ms('08', '00:00')]);
    assert.deepEqual(gece.gunler.map((g) => [g.saglam, g.calismaDk, g.planliDk]), [[84, 180, 2 * 600], [30, 60, 2 * 360]]);
    assert.deepEqual(gece.tesis, r.tesis);
  });

  test('süzgeçler: vardiya planı, çalışmayı ve sayımı daraltır; istasyon ve iş merkezi koduyla süzülür', async () => {
    const gunduz = await oku(IKI_GUN, { vardiya: 'ORN Gündüz' });
    assert.deepEqual([gunduz.tesis.planliDk, gunduz.tesis.calismaDk, gunduz.tesis.saglam, gunduz.tesis.hurda], [960, 120, 40 + 20 + 12 + 7, 9]);
    assert.equal(gunduz.tesis.kullanilabilirlik, 0.125);
    const gece = await oku(IKI_GUN, { vardiya: 'ORN Gece' });
    assert.deepEqual([gece.tesis.planliDk, gece.tesis.calismaDk, gece.tesis.saglam, gece.tesis.hurda, gece.hurdaNedenleri.length], [960, 120, 30, 0, 0]);
    // Aralıktan önce başlayan gece vardiyası aralığa taşar.
    const tasan = await oku([ms('07', '00:00'), ms('08', '00:00')], { vardiya: 'ORN Gece' });
    assert.deepEqual([tasan.tesis.planliDk, tasan.tesis.calismaDk, tasan.tesis.saglam], [720, 60, 30]);
    const el = await oku(IKI_GUN, { istasyon: 'RPR-EL' });
    assert.deepEqual([el.istasyonlar.map((i) => i.kod), el.tesis.saglam, el.hurdaParcalari], [['RPR-EL'], 7, [{ ad: 'ORN Kapak', adet: 4 }]]);
    const b = await oku(IKI_GUN, { isMerkezi: 'RPR-B' });
    assert.deepEqual([b.istasyonlar.map((i) => i.kod), b.tesis.saglam], [['RPR-IB'], 0]);
    await assert.rejects(oku(IKI_GUN, { vardiya: 'ORN Yok' }), (h: { durum?: number }) => h.durum === 400);
  });

  test('çalışma kaydı olmayan makinenin adedi sayılır, oranı OEE sayfasındaki gibi üst toplama girmez', async () => {
    const [m1, m2] = [await emirAc(ids.A, ids.M1, 'ORN Flanş'), await emirAc(ids.A, ids.M2, 'ORN Flanş')];
    await kullanim(m1, ids.A, ids.M1, '2020-01-13T09:00:00+03:00', '2020-01-13T10:00:00+03:00');
    await kullanim(m2, ids.A, ids.M2, '2020-01-12T09:00:00+03:00', '2020-01-12T10:00:00+03:00');
    await sayim(m1, ids.A, 'saglam', 20, '2020-01-13T09:30:00+03:00');
    await sayim(m2, ids.A, 'saglam', 8, '2020-01-13T11:00:00+03:00', 'elle');
    const r = await oku([Date.parse('2020-01-13T00:00:00+03:00'), Date.parse('2020-01-14T00:00:00+03:00')]);
    const g = await tx((db) => oee(db, yonetici, { baslangic: '2020-01-13', bitis: '2020-01-13' }));
    assert.deepEqual(dort(r.tesis), dort(g.tesis));
    assert.deepEqual([r.tesis.saglam, r.tesis.planliDk, r.tesis.calismaDk], [28, 600, 60]);
  });

  test('gelmemiş saat planlı süreye girmez', async () => {
    const r = await oku([ms('06', '00:00'), ms('07', '00:00')], { istasyon: 'RPR-IA' }, yonetici, ms('06', '12:00'));
    assert.equal(r.tesis.planliDk, 2 * 240);
    assert.equal(r.tesis.saglam, 60, 'okuma anından sonraki sayım gelmez');
  });

  test('uç Raporlar sekmesinin işlemiyle açılır, OEE işlemi istemez; kapsam dışı istasyon gelmez; bozuk aralık 400', async () => {
    const url = `/oee/rapor?sinirlar=${IKI_GUN.join(',')}`;
    const kalite = await kisiKur('rpr_kalite', 'arkon.kalite');
    const yabanci = await kisiKur('rpr_yabanci', 'oee.oku');
    assert.equal((await iste(yabanci.cerez, url)).statusCode, 403);
    const c = await iste(kalite.cerez, url);
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(c.json() as RaporCevabi, await oku(IKI_GUN));
    await yaz(`/kisi-is-merkezleri/${kalite.kisi.id}/belirle`, { isMerkeziIdleri: [ids.merkezB] });
    const kisitli = (await iste(kalite.cerez, url)).json() as RaporCevabi;
    assert.deepEqual([kisitli.istasyonlar.map((i) => i.kod), kisitli.tesis.saglam, kisitli.hurdaNedenleri], [['RPR-IB'], 0, []]);
    const [a, b] = IKI_GUN as [number, number];
    for (const bozuk of [`${a}`, `${b},${a}`, `${a},${a}`, 'x,y', `${a},${a + 93 * 86_400_000}`]) {
      assert.equal((await iste(cerez, `/oee/rapor?sinirlar=${bozuk}`)).statusCode, 400, bozuk);
    }
  });

  // 5251: terminalin Analiz paneli.
  const terminal = (gun: string, saatler: [string, string], istasyon = 'RPR-IA', simdi = `2020-${gun}T23:59:00+03:00`, kisi = yonetici) => tx((db) =>
    terminalOeesi(db, kisi, { istasyon, baslangic: `2020-${gun}T${saatler[0]}:00+03:00`, bitis: `2020-${gun}T${saatler[1]}:00+03:00` }, Date.parse(simdi)));

  test('terminal: oranlar OEE sayfasıyla aynıdır; mola boyunca açık kayıt molada çalışmaz, kalite reddi kaliteyi düşürür', async () => {
    const t = await yaz<TakvimCevabi>('/vardiyalar', { ad: 'ORN Molalı', baslangic: '08:00', bitis: '16:00', molalar: [{ baslangic: '12:00', bitis: '12:30' }] }, { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() });
    const vardiyaId = t.vardiyalar.find((v) => v.ad === 'ORN Molalı')!.id;
    const kod = 'RPR-IM';
    const merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('RPR-M', 'RPR-M') RETURNING id");
    await yaz('/vardiya-matrisi/degistir', { isMerkeziId: merkez, gun: 1, vardiyaId, acik: true });
    const ist = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif, tip) VALUES ($1, $1, $2, true, 'talasli') RETURNING id", [kod, merkez]);
    const mk = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('RPR-MM', 'RPR-MM', $1) RETURNING id", [ist]);
    const e = await emirAc(ist, mk, 'ORN Burç');
    // 2020-03-02 pazartesi: 09.00-15.30 tek açık kayıt, 12.00-12.30 mola. Planlı 450, çalışma 360 dk.
    const an2 = (saat: string) => `2020-03-02T${saat}:00+03:00`;
    await kullanim(e, ist, mk, an2('09:00'), an2('15:30'));
    await sayim(e, ist, 'saglam', 80, an2('11:00'));
    await sayim(e, ist, 'red', 10, an2('14:00'));
    await sayim(e, ist, 'karar_bekliyor', 2, an2('14:10'));
    const c = await terminal('03-02', ['08:00', '16:00'], kod);
    const sayfa = (await tx((db) => oee(db, yonetici, { baslangic: '2020-03-02', bitis: '2020-03-02' }))).istasyonlar.find((i) => i.kod === kod)!;
    assert.deepEqual(dort(c), dort(sayfa));
    assert.deepEqual([c.planliDk, c.calismaDk, c.saglam, c.hurda, c.kararBekleyen, c.vardiyasiz], [450, 360, 80, 10, 2, false]);
    assert.deepEqual([c.kullanilabilirlik, c.kalite], [0.8, 0.8889]);
    // Vardiya bitiminden sonra açılan özet: bitiş anındaki sayım girer, sonraki girmez.
    await sayim(e, ist, 'saglam', 1, an2('16:00'));
    await sayim(e, ist, 'saglam', 50, an2('16:10'));
    assert.equal((await terminal('03-02', ['08:00', '16:00'], kod)).saglam, 81);
    // Süren vardiya okuma anında kesilir.
    const suren = await terminal('03-02', ['08:00', '16:00'], kod, an2('12:30'));
    assert.deepEqual([suren.planliDk, suren.calismaDk, suren.saglam, suren.hurda], [240, 180, 80, 0]);
  });

  test('terminal: gece yarısını geçen vardiya tek penceredir', async () => {
    const c = await tx((db) => terminalOeesi(db, yonetici, { istasyon: 'RPR-IA', baslangic: an('06', '22:00'), bitis: an('07', '06:00') }, ms('07', '09:00')));
    const r = await oku([ms('06', '22:00'), ms('07', '06:00')], { istasyon: 'RPR-IA' });
    assert.deepEqual(dort(c), dort(r.istasyonlar[0]!));
    assert.deepEqual([c.saglam, c.calismaDk], [30, 120]);
    assert.notEqual(c.oee, null);
  });

  test('terminal: vardiyasız istasyon, çalışma kaydı olmayan sayım ve boş vardiya birbirinden ayrılır', async () => {
    const gun = (saat: string) => `2020-04-06T${saat}:00+03:00`;
    const bos = await terminal('04-06', ['08:00', '16:00']);
    assert.deepEqual([bos.vardiyasiz, bos.planliDk, bos.kullanilabilirlik, bos.oee, bos.performans, bos.kalite, bos.saglam], [false, 960, 0, 0, null, null, 0]);
    const el = await terminal('04-06', ['08:00', '16:00'], 'RPR-EL');
    assert.deepEqual([el.vardiyasiz, el.oee, el.kalite], [false, null, null]);
    const vardiyasiz = await terminal('04-06', ['08:00', '16:00'], 'RPR-IB');
    assert.deepEqual([vardiyasiz.vardiyasiz, vardiyasiz.oee], [true, null]);
    for (const m of [ids.M1, ids.M2]) {
      const e = await emirAc(ids.A, m, 'ORN Flanş');
      // Sayımın makinesi işin son çalıştığı makinedir; o gün çalışma kaydı yoktur.
      await kullanim(e, ids.A, m, '2020-04-05T09:00:00+03:00', '2020-04-05T10:00:00+03:00');
      await sayim(e, ids.A, 'saglam', 6, gun('09:00'), 'elle');
    }
    const kayitsiz = await terminal('04-06', ['08:00', '16:00']);
    assert.deepEqual([kayitsiz.vardiyasiz, kayitsiz.planliDk, kayitsiz.oee, kayitsiz.kalite, kayitsiz.saglam], [false, null, null, null, 12]);
  });

  test('terminal ucu: terminal işlemiyle açılır, kapsam dışı ya da olmayan istasyon 404, bozuk pencere 400', async () => {
    const saat = (fark: number) => new Date(Date.now() + fark * 3_600_000).toISOString(); // saat-serbest: pencere şimdiye göredir, değer ölçülmez
    const url = (istasyon: string, bas: string, bit: string) => `/oee/terminal?${new URLSearchParams({ istasyon, baslangic: bas, bitis: bit }).toString()}`;
    const operator = await kisiKur('rpr_operator', 'terminal.uret');
    const yabanci = await kisiKur('rpr_yabanci2', 'kisiler.oku');
    const suren = url('RPR-IB', saat(-1), saat(7));
    assert.equal((await iste(yabanci.cerez, suren)).statusCode, 403);
    const c = await iste(operator.cerez, suren);
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(Object.keys(c.json() as object).sort(), ['calismaDk', 'hurda', 'kalite', 'kararBekleyen', 'kullanilabilirlik', 'oee', 'performans', 'planliDk', 'saglam', 'vardiyasiz']);
    await yaz(`/kisi-is-merkezleri/${operator.kisi.id}/belirle`, { isMerkeziIdleri: [ids.merkezB] });
    assert.equal((await iste(operator.cerez, suren)).statusCode, 200);
    assert.equal((await iste(operator.cerez, url('RPR-IA', saat(-1), saat(7)))).statusCode, 404);
    assert.equal((await iste(cerez, url('RPR-YOK', saat(-1), saat(7)))).statusCode, 404);
    for (const [b, s] of [[1, 9], [-1, -2], [-1, 24], [-60, -52]] as const) assert.equal((await iste(cerez, url('RPR-IA', saat(b), saat(s)))).statusCode, 400, `${String(b)} ${String(s)}`);
    assert.equal((await iste(cerez, url('RPR-IA', 'dün', saat(1)))).statusCode, 400);
  });
});
