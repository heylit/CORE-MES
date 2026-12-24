import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { BelgeDenetimiAktarCevabi, BelgeDenetimiSatiri, BelgeDenetimleriCevabi } from '#paylasilan/sozlesme/belge-denetimleri.ts';
import type { EksiklerCevabi } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { ORTAK_KAYIT_YOLU } from '../kurallar.ts';
import { takvimKayitlari } from '../servis.ts';
import { gunEkle } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
const YOL = '/denetim-hazirlik/belge-denetimleri';
const BUGUN = tesisGunu(new Date()); // saat-serbest: servis günü gerçek saatten alır; farklar gün dönümünden uzaktır

describe('belge denetimleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerezler = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function kisiAc(ad: string, islemler: string[]): Promise<void> {
    const rol = (await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${ad}`]))!.id;
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      for (const r of (await rolAta(db, yoneticiId, yeni, rol)).roller) if (r.id !== rol) await rolAl(db, yoneticiId, yeni, r.id);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    cerezler.set(ad, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  const istek = (method: 'GET' | 'POST', yol: string, govde?: object, kim = 'yazar', kimlik: string = crypto.randomUUID()) =>
    app.inject({ method, url: `/api${yol}`, headers: { cookie: cerezler.get(kim) ?? '', 'istek-kimligi': kimlik }, ...(govde ? { payload: govde } : {}) });
  type Cevap = Awaited<ReturnType<typeof istek>>;
  const tamam = (c: Cevap): BelgeDenetimleriCevabi => { assert.equal(c.statusCode, 200, c.body); return c.json(); };
  const oku = async (): Promise<BelgeDenetimleriCevabi> => tamam(await istek('GET', YOL, undefined, 'okur'));
  const adli = (l: BelgeDenetimleriCevabi, tur: string): BelgeDenetimiSatiri => { const d = l.denetimler.find((x) => x.tur === tur); if (!d) throw new Error(tur); return d; };
  let sayac = 0;
  const yeniAd = (): string => `ORN-Denetim ${String(++sayac)}`;
  const govde = (ek: object = {}) => ({ belge: 'as9100', tur: yeniAd(), sonGun: false, ustId: null, baslangic: '2030-05-10', bitis: '2030-05-11', kurulus: null, aciklama: null, sonGunler: [], ...ek });
  const ekle = async (ek: object = {}): Promise<BelgeDenetimiSatiri> => { const g = govde(ek); return adli(tamam(await istek('POST', YOL, g)), g.tur); };
  const durum = (d: BelgeDenetimiSatiri, g: object) => istek('POST', `${YOL}/${String(d.id)}/durum`, { surum: d.surum, ...g });
  const eskiYaz = (deger: string) => vt().sorgu(
    `INSERT INTO denetim_hazirlik_belge (yol, ust, kimlik, veri, surum, olusturan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, 'yerel', 'kalite-denetim-v4', jsonb_build_object('deger', $2::text), nextval('denetim_hazirlik_surum'), $3, $3)
     ON CONFLICT (yol) DO UPDATE SET veri = EXCLUDED.veri`, [ORTAK_KAYIT_YOLU, deger, yoneticiId]);

  before(async () => {
    ortam = await testVeritabaniKur('belge_denetimleri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await kisiAc('yazar', ['denetim-hazirlik.yaz']);
    await kisiAc('okur', ['denetim-hazirlik.oku']);
  });
  after(async () => { await ortam?.kaldir(); });

  test('denetim bağlı son günüyle eklenir; tarihi kayınca yapılmamış son gün aynı kadar kayar', async () => {
    const [tur, a, b] = [yeniAd(), yeniAd(), yeniAd()];
    const l = tamam(await istek('POST', YOL, govde({ tur, belge: 'eydep', sonGunler: [{ tur: a, tarih: '2030-04-25' }, { tur: b, tarih: '2030-04-20' }] })));
    const d = adli(l, tur);
    assert.deepEqual([adli(l, a).ustId, adli(l, a).sonGun, adli(l, a).belge, adli(l, a).bitis], [d.id, true, 'eydep', '2030-04-25']);
    tamam(await durum(adli(l, b), { durum: 'yapildi', sonuc: null }));
    const y = tamam(await istek('POST', `${YOL}/${String(d.id)}/duzenle`, { tur, baslangic: '2030-06-10', bitis: '2030-06-10', kurulus: 'Örnek Kuruluş', aciklama: '', surum: d.surum }));
    assert.deepEqual([adli(y, tur).bitis, adli(y, tur).kurulus, adli(y, tur).aciklama, adli(y, a).baslangic, adli(y, a).bitis, adli(y, b).baslangic], ['2030-06-10', 'Örnek Kuruluş', null, '2030-05-26', '2030-05-26', '2030-04-20']);
  });

  test('yapılmış denetimin tarihi düzeltilince bağlı son gün yerinde kalır; iptal edilmiş denetime son gün bağlanmaz', async () => {
    const [tur, a] = [yeniAd(), yeniAd()];
    let l = tamam(await istek('POST', YOL, govde({ tur, baslangic: gunEkle(BUGUN, -10), bitis: gunEkle(BUGUN, -10), sonGunler: [{ tur: a, tarih: gunEkle(BUGUN, -20) }] })));
    l = tamam(await durum(adli(l, tur), { durum: 'yapildi', sonuc: null }));
    const d = adli(l, tur);
    l = tamam(await istek('POST', `${YOL}/${String(d.id)}/duzenle`, { tur, baslangic: gunEkle(BUGUN, -9), bitis: gunEkle(BUGUN, -9), kurulus: null, aciklama: null, surum: d.surum }));
    assert.deepEqual([adli(l, tur).baslangic, adli(l, a).baslangic], [gunEkle(BUGUN, -9), gunEkle(BUGUN, -20)]);
    const ileri = gunEkle(BUGUN, 1);
    const duzen = (x: BelgeDenetimiSatiri) => istek('POST', `${YOL}/${String(x.id)}/duzenle`, { tur: x.tur, baslangic: ileri, bitis: ileri, kurulus: null, aciklama: null, surum: x.surum });
    assert.equal((await duzen(adli(l, tur))).statusCode, 400, 'yapılmış denetim ileri tarihe alınamaz');
    l = tamam(await durum(adli(l, a), { durum: 'yapildi', sonuc: null }));
    tamam(await duzen(adli(l, a)));

    const i = await ekle();
    tamam(await durum(i, { durum: 'iptal', neden: 'Örnek neden' }));
    assert.equal((await istek('POST', YOL, govde({ sonGun: true, bitis: '2030-05-10', ustId: i.id }))).statusCode, 400);
  });

  test('aynı istek iki kez giderse tek kayıt olur; eski sürümle düzenleme ve durum 409', async () => {
    const g = govde();
    const kimlik = crypto.randomUUID();
    tamam(await istek('POST', YOL, g, 'yazar', kimlik));
    tamam(await istek('POST', YOL, g, 'yazar', kimlik));
    const l = (await oku()).denetimler.filter((x) => x.tur === g.tur);
    assert.equal(l.length, 1);
    const d = l[0]!;
    const duzen = { tur: g.tur, baslangic: g.baslangic, bitis: g.bitis, kurulus: null, aciklama: 'bir', surum: d.surum };
    tamam(await istek('POST', `${YOL}/${String(d.id)}/duzenle`, duzen));
    assert.equal((await istek('POST', `${YOL}/${String(d.id)}/duzenle`, duzen)).statusCode, 409);
    assert.equal((await durum(d, { durum: 'iptal', neden: 'x' })).statusCode, 409);
  });

  test('günü gelmemiş denetim yapıldı olmaz, teslim erken yapılabilir; yapıldı geri alınır; iptal neden ister, bağlı son günü kapatır ve son hâldir', async () => {
    assert.equal((await durum(await ekle({ baslangic: gunEkle(BUGUN, 1), bitis: gunEkle(BUGUN, 1) }), { durum: 'yapildi', sonuc: null })).statusCode, 422);
    const teslim = await ekle({ sonGun: true, baslangic: gunEkle(BUGUN, 9), bitis: gunEkle(BUGUN, 9) });
    assert.equal(adli(tamam(await durum(teslim, { durum: 'yapildi', sonuc: null })), teslim.tur).durum, 'yapildi');

    let d = await ekle({ baslangic: BUGUN, bitis: BUGUN });
    d = adli(tamam(await durum(d, { durum: 'yapildi', sonuc: '1 minör' })), d.tur);
    assert.equal(d.sonuc, '1 minör');
    assert.equal((await durum(d, { durum: 'iptal', neden: 'x' })).statusCode, 422);
    d = adli(tamam(await durum(d, { durum: 'planli' })), d.tur);
    assert.deepEqual([d.durum, d.sonuc], ['planli', null]);
    const bagli = await ekle({ sonGun: true, ustId: d.id, bitis: '2030-05-10' });
    assert.equal((await durum(d, { durum: 'iptal', neden: ' ' })).statusCode, 400);
    const l = tamam(await durum(d, { durum: 'iptal', neden: 'Örnek neden' }));
    assert.deepEqual([adli(l, d.tur).iptalNedeni, adli(l, bagli.tur).durum, adli(l, bagli.tur).iptalNedeni], ['Örnek neden', 'iptal', 'Örnek neden']);
    assert.equal((await durum(adli(l, d.tur), { durum: 'planli' })).statusCode, 422);
    await assert.rejects(vt().sorgu('DELETE FROM denetim_hazirlik_belge_denetimi WHERE id = $1', [d.id]), /silinemez/);
    await assert.rejects(vt().sorgu("UPDATE denetim_hazirlik_belge_denetimi SET durum = 'planli', iptal_nedeni = NULL WHERE id = $1", [d.id]), /değiştirilemez/);
  });

  test('hatalı istek yazılmaz: ters tarih, iki günlük son gün, başka belgeye ya da son güne bağlama; okuyan yazamaz', async () => {
    const [d, s] = [await ekle(), await ekle({ sonGun: true, bitis: '2030-05-10' })];
    const once = (await oku()).denetimler.length;
    const bag = { sonGun: true, bitis: '2030-05-10' };
    for (const ek of [{ bitis: '2030-05-09' }, { sonGun: true }, { tur: ' ' }, { ustId: d.id }, { ...bag, belge: 'iso9001', ustId: d.id }, { ...bag, ustId: s.id }, { ...bag, ustId: 999999 }]) {
      assert.equal((await istek('POST', YOL, govde(ek))).statusCode, 400, JSON.stringify(ek));
    }
    assert.equal((await istek('POST', `${YOL}/${String(s.id)}/duzenle`, { tur: s.tur, baslangic: '2030-05-10', bitis: '2030-05-11', kurulus: null, aciklama: null, surum: s.surum })).statusCode, 400);
    for (const [yol, g] of [[YOL, govde()], [`${YOL}/aktar`, undefined], [`${YOL}/${String(d.id)}/durum`, { durum: 'planli', surum: 1 }]] as const) assert.equal((await istek('POST', yol, g, 'okur')).statusCode, 403, yol);
    assert.equal((await oku()).denetimler.length, once);
  });

  test('eski kayıttaki tarihler kopyalanır, ikinci kez yazılmaz, eski kayıt değişmez; takvimde ve Eksikler\'de bir kez görünür', async () => {
    const gelecek = gunEkle(BUGUN, 40);
    const a = (id: string, ek: object) => ({ id, prog: 'iso27001', kind: 'audit', type: `ORN-Eski ${id}`, date: gelecek, end: '', status: 'plan', ...ek });
    const deger = JSON.stringify({ data: { p: { audits: [
      a('son', { kind: 'deadline', parent: 'ana', date: gunEkle(BUGUN, 25) }), a('ana', { end: gunEkle(gelecek, 1) }), a('iptal', { status: 'cancel' }), a('bozuk', { date: gunEkle(BUGUN, -5), end: '2030-13-01' }),
      a('biten', { date: gunEkle(BUGUN, -40), status: 'done', cb: 'ORN Kuruluş', note: 'ORN not', res: { minor: 2, items: [{ lvl: 'minor', c: '7.1.5', t: 'ORN bulgu' }] } }),
    ] } } });
    await eskiYaz(deger);
    const takvim = async () => (await takvimKayitlari(vt(), gunEkle(BUGUN, -10), gunEkle(BUGUN, 60))).filter((t) => t.baslik.includes('ORN-Eski'));
    const eksikler = async () => ((await istek('GET', '/denetim-hazirlik/eksikler')).json() as EksiklerCevabi);
    const once = { takvim: await takvim(), eksikler: await eksikler() };
    const bekleyen = (await oku()).eski;
    assert.deepEqual(bekleyen?.bekleyen.map((x) => x.replace(/ \d\d\.\d\d\.\d{4}$/, '')).sort(), ['ISO 27001 ORN-Eski ana', 'ISO 27001 ORN-Eski biten', 'ISO 27001 ORN-Eski iptal', 'ISO 27001 ORN-Eski son']);
    assert.deepEqual(bekleyen.sorunlar, [{ ad: 'ISO 27001 ORN-Eski bozuk', neden: 'bitiş tarihi hatalı' }].map((x) => ({ ...x, ad: `${x.ad} ${gunEkle(BUGUN, -5).split('-').reverse().join('.')}` })));

    const c: BelgeDenetimiAktarCevabi[] = (await Promise.all([1, 2].map(() => istek('POST', `${YOL}/aktar`)))).map((x) => { assert.equal(x.statusCode, 200, x.body); return x.json(); });
    assert.equal(c.reduce((t, x) => t + x.aktarilan, 0), 4, 'iki kişi aynı anda aktarırsa tarihler tek kalır');
    const l = await oku();
    assert.deepEqual([l.eski?.bekleyen.length, l.eski?.sorunlar.length], [0, 1]);
    const ana = adli(l, 'ORN-Eski ana');
    assert.deepEqual([ana.bitis, adli(l, 'ORN-Eski son').ustId, adli(l, 'ORN-Eski iptal').iptalNedeni], [gunEkle(gelecek, 1), ana.id, 'Eski kayıtta iptal edilmişti.']);
    const biten = adli(l, 'ORN-Eski biten');
    assert.deepEqual([biten.durum, biten.kurulus, biten.aciklama, biten.sonuc], ['yapildi', 'ORN Kuruluş', 'ORN not', '2 minör\nMinör 7.1.5: ORN bulgu']);
    assert.equal(((await istek('POST', `${YOL}/aktar`)).json() as BelgeDenetimiAktarCevabi).aktarilan, 0);
    assert.equal((await vt().tek<{ deger: string }>("SELECT veri->>'deger' AS deger FROM denetim_hazirlik_belge WHERE yol = $1", [ORTAK_KAYIT_YOLU]))?.deger, deger);

    const sonra = { takvim: await takvim(), eksikler: await eksikler() };
    // Kopyalanamayan tarih eksik sayılmaz; yalnız sayısı söylenir.
    for (const e of [once.eksikler, sonra.eksikler]) {
      assert.equal(e.satirlar.some((s) => s.kayitlar.some((k) => k.ad.includes('ORN-Eski bozuk'))), false);
      assert.equal(e.satirlar.find((s) => s.anahtar === 'eski-kopyalanamayan')?.metin, 'Eski kayıtta 1 tarih kopyalanamadı');
    }
    const oz = (t: typeof once.takvim) => t.map((x) => [x.tarih, x.baslik, x.durum]);
    assert.deepEqual(oz(once.takvim), [[gunEkle(BUGUN, 25), 'ORN-Eski son', 'Son gün'], [gelecek, 'ORN-Eski ana', 'Planlı']]);
    assert.deepEqual(oz(sonra.takvim), [[gunEkle(BUGUN, 25), 'ISO 27001 · ORN-Eski son', 'Son gün'], [gelecek, 'ISO 27001 · ORN-Eski ana', 'Planlı']]);
    const iso = (e: EksiklerCevabi) => [e.belgeler.find((b) => b.belge === 'iso27001')?.denetim, e.satirlar.find((s) => s.anahtar === 'son-gun-yaklasan')?.kayitlar.filter((k) => k.ad.includes('ORN-Eski'))];
    assert.deepEqual(iso(sonra.eksikler), iso(once.eksikler));
    assert.equal(iso(sonra.eksikler)[0] !== null, true);
  });

  test('eski kayıt okunamıyorsa aktarma 422, liste yine açılır', async () => {
    await eskiYaz('{bozuk');
    assert.equal((await oku()).eski, null);
    assert.equal((await istek('POST', `${YOL}/aktar`)).statusCode, 422);
  });
});
