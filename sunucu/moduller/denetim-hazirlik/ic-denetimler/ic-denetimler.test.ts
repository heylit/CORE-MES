import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { EksiklerCevabi } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import type { SoruListesiCevabi } from '#paylasilan/sozlesme/denetim-sorulari.ts';
import type { CevapGovdesi, IcDenetimCevabi, IcDenetimlerCevabi } from '#paylasilan/sozlesme/ic-denetimler.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { takvimKayitlari } from '../servis.ts';
import { departmanKaynagiKaydet } from '../sorular/kaynaklar.ts';
import { dofBagiKaydet, kisiDepartmaniKaynagiKaydet, type BulguDofu } from './kaynaklar.ts';
import { icDenetimBitir, icDenetimOzetleri } from './servis.ts';

const PAROLA = 'dogru-parola-1';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const OZET = createHash('sha256').update(PNG).digest('hex');
const YOK = { gorulen: null, bakilmamaNedeni: null, sorumluId: null, takipTarihi: null, seviye: null };

describe('iç denetimin yürütülmesi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denetlenen = 0;
  let kalite = 0;
  let listeId = 0;
  const kisiler = new Map<string, { id: number; cerez: string }>();
  const bolum = new Map<number, number>();
  // Kalite'nin yerine geçen DÖF defteri; gerçek bağ sunucu/denetim-bulgu-dofu.test.ts'tedir.
  const dofler = new Map<string, BulguDofu & { kimlik: string; no: string; kapali: boolean }>();
  let bozukBaslik: string | null = null;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const k = (ad: string) => { const x = kisiler.get(ad); if (!x) throw new Error(ad); return x; };
  async function kisiAc(ad: string, islemler: string[]): Promise<void> {
    const rol = (await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${ad}`]))!.id;
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      for (const r of (await rolAta(db, yoneticiId, yeni, rol)).roller) if (r.id !== rol) await rolAl(db, yoneticiId, yeni, r.id);
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    kisiler.set(ad, { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' });
  }
  const istek = (method: 'GET' | 'POST', yol: string, kim = 'denetci', govde?: object, kimlik: string = crypto.randomUUID()) =>
    app.inject({ method, url: `/api${yol}`, headers: { cookie: k(kim).cerez, 'istek-kimligi': kimlik }, ...(govde ? { payload: govde } : {}) });
  type Cevap = Awaited<ReturnType<typeof istek>>;
  const YOL = '/denetim-hazirlik/ic-denetimler';
  const tamam = (c: Cevap): IcDenetimCevabi => { assert.equal(c.statusCode, 200, c.body); return c.json(); };
  const komut = (id: number, ad: string, govde: object | undefined, kim = 'denetci', kimlik?: string) => istek('POST', `${YOL}/${String(id)}/${ad}`, kim, govde, kimlik);
  const plan = (ek: object = {}) => ({ departmanNo: denetlenen, listeId, denetciId: k('denetci').id, planTarihi: '2030-03-10', ...ek });
  const planla = async (ek: object = {}) => tamam(await istek('POST', YOL, 'denetci', plan(ek)));
  const baslat = async () => { const d = await planla(); return tamam(await komut(d.id, 'baslat', { surum: d.surum })); };
  const cevap = (d: IcDenetimCevabi, i: number, ek: Partial<CevapGovdesi> = {}): CevapGovdesi => ({ soruId: d.sorular[i]!.id, sonuc: 'uygun', ...YOK, surum: 0, ...ek });
  const hepsiniCevapla = async (d: IcDenetimCevabi) => { for (const i of d.sorular.keys()) tamam(await komut(d.id, 'cevapla', cevap(d, i))); };
  async function listeYayimla(id: number | null, sorular: string[]): Promise<SoruListesiCevabi> {
    const L = '/denetim-hazirlik/soru-listeleri';
    const l: SoruListesiCevabi = id === null ? (await istek('POST', L, 'denetci', { ad: `Örnek ${crypto.randomUUID()}`, departmanNo: null })).json() : (await istek('GET', `${L}/${String(id)}`)).json();
    if (sorular.length === 0) return l;
    const t: SoruListesiCevabi = (await istek('POST', `${L}/${String(l.id)}/taslak`, 'denetci', { surum: l.surum, sorular: sorular.map((metin) => ({ metin, maddeler: [{ belge: 'iso9001', madde: '8.4' }] })) })).json();
    const y = await istek('POST', `${L}/${String(l.id)}/yayimla`, 'denetci', { surum: t.surum });
    assert.equal(y.statusCode, 200, y.body);
    return y.json();
  }

  before(async () => {
    ortam = await testVeritabaniKur('ic_denetimler');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const YAZ = ['denetim-hazirlik.oku', 'denetim-hazirlik.yaz', 'belge-merkezi.oku', 'belge-merkezi.yukle'];
    await kisiAc('denetci', YAZ);
    await kisiAc('ikinci', YAZ);
    await kisiAc('icerden', YAZ);
    await kisiAc('okur', ['denetim-hazirlik.oku']);
    const bolumAc = async (kimlik: string, ad: string) =>
      (await vt().tek<{ no: number }>('INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ($1, $2, $3, $3) RETURNING no', [kimlik, ad, yoneticiId]))!.no;
    denetlenen = await bolumAc('orn-1', 'Örnek Satın Alma');
    kalite = await bolumAc('orn-2', 'Örnek Kalite');
    bolum.set(k('denetci').id, kalite);
    bolum.set(k('icerden').id, denetlenen);
    departmanKaynagiKaydet((db) => db.sorgu<{ no: number; ad: string }>('SELECT no, ad FROM ik_departman ORDER BY no'));
    kisiDepartmaniKaynagiKaydet((_, idler) => Promise.resolve(new Map(idler.flatMap((id) => { const b = bolum.get(id); return b === undefined ? [] : [[id, b] as const]; }))));
    dofBagiKaydet.ac((_db, _kim, b) => {
      if (b.baslik === bozukBaslik) return Promise.reject(new Error('Örnek açılamadı'));
      const x = dofler.get(b.anahtar) ?? { ...b, kimlik: `dof-${b.anahtar}`, no: `ORN-DOF-${String(dofler.size + 1)}`, kapali: false };
      dofler.set(b.anahtar, x);
      return Promise.resolve(x);
    });
    dofBagiKaydet.durumlar((_db, l) => Promise.resolve(new Map(l.flatMap((a) => { const x = dofler.get(a); return x === undefined ? [] : [[a, x] as const]; }))));
    listeId = (await listeYayimla(null, ['Birinci örnek soru', 'İkinci örnek soru'])).id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('baştan sona: planla, başlat, cevapla, bitir; numara sırayla verilir, uygun değil sayılır', async () => {
    const p = await planla();
    assert.match(p.no, new RegExp(`^DNT-${tesisGunu(new Date()).slice(0, 4)}-\\d{3}$`)); // saat-serbest: numaradaki yıl sunucunun gerçek saatindendir
    assert.deepEqual([p.durum, p.soruSayisi, p.sorular, p.yazmaEngeli], ['planli', null, [], null]);
    const s = tamam(await komut(p.id, 'baslat', { surum: p.surum }));
    assert.deepEqual([s.durum, s.soruSayisi, s.sorular.map((x) => [x.metin, x.maddeler[0]?.madde, x.cevap])], ['suruyor', 2, [['Birinci örnek soru', '8.4', null], ['İkinci örnek soru', '8.4', null]]]);
    assert.equal(tamam(await komut(p.id, 'baslat', { surum: p.surum })).baslama, s.baslama, 'ikinci Başlat aynı sonucu görür');
    tamam(await komut(p.id, 'cevapla', cevap(s, 0)));
    const eksik = await komut(p.id, 'bitir', undefined);
    assert.equal(eksik.statusCode, 422, eksik.body);
    assert.match(eksik.body, /1 soru cevapsız/);
    const bulgu = { sonuc: 'uygun_degil' as const, gorulen: 'Örnek kayıt eksikti', sorumluId: k('okur').id, takipTarihi: '2030-04-10', seviye: 'minor' as const };
    const c = tamam(await komut(p.id, 'cevapla', cevap(s, 1, bulgu)));
    assert.deepEqual([c.cevapSayisi, c.uygunDegil, c.sorular[1]?.cevap?.sorumlu?.ad, c.sorular[1]?.cevap?.takipTarihi], [2, 1, 'Deneme okur', '2030-04-10']);
    const b = tamam(await komut(p.id, 'bitir', undefined));
    assert.deepEqual([b.durum, b.bitiren?.ad], ['bitti', 'Deneme denetci']);
    const ikinci = await planla();
    assert.equal(Number(ikinci.no.slice(-3)), Number(p.no.slice(-3)) + 1);
  });

  const bulgu = (ek: Partial<CevapGovdesi> = {}): Partial<CevapGovdesi> =>
    ({ sonuc: 'uygun_degil', gorulen: 'Örnek kayıt eksikti', sorumluId: k('okur').id, takipTarihi: '2030-04-10', seviye: 'minor', ...ek });
  const suren = async (sorular: string[]) => {
    const d = await planla({ listeId: (await listeYayimla(null, sorular)).id });
    return tamam(await komut(d.id, 'baslat', { surum: d.surum }));
  };
  const oku = async (id: number, kim = 'denetci') => tamam(await istek('GET', `${YOL}/${String(id)}`, kim));

  test('4881 K1, K2, T-j: bitince her "uygun değil" tek DÖF açar; yarışan ve yinelenen bitirme aynı DÖF; başlık ve madde denetimin soru sürümünden', async () => {
    const d = await suren(['Örnek bir', 'Örnek iki', 'Örnek üç', 'Örnek dört']);
    tamam(await komut(d.id, 'cevapla', cevap(d, 0, bulgu({ seviye: 'major', gorulen: 'G'.repeat(2000) }))));
    tamam(await komut(d.id, 'cevapla', cevap(d, 1, { sonuc: 'gozlem', gorulen: 'Örnek gözlem' })));
    tamam(await komut(d.id, 'cevapla', cevap(d, 2, { sonuc: 'bakilmadi', bakilmamaNedeni: 'Örnek neden' })));
    tamam(await komut(d.id, 'cevapla', cevap(d, 3, bulgu())));
    const once = dofler.size;
    assert.equal((await oku(d.id)).sorular[0]?.cevap?.dof, null, 'bitmeden DÖF yoktur');
    await listeYayimla(d.liste.id, ['Örnek değişmiş soru']);
    const [x, y] = await Promise.all([komut(d.id, 'bitir', undefined), komut(d.id, 'bitir', undefined, 'ikinci')]);
    for (const c of [x, y, await komut(d.id, 'bitir', undefined)]) assert.equal(tamam(c).durum, 'bitti');
    assert.equal(dofler.size, once + 2);
    const ilk = dofler.get(`${d.no}|${String(d.sorular[0]!.id)}`)!;
    assert.deepEqual([ilk.baslik, ilk.madde, ilk.seviye, ilk.gorulen?.length, ilk.sorumlu, ilk.termin],
      ['Örnek bir', '8.4', 'major', 2000, { id: k('okur').id, ad: 'Deneme okur' }, '2030-04-10']);
    const b = await oku(d.id);
    assert.deepEqual(b.sorular.map((s) => s.cevap?.dof?.durum ?? null), ['acik', null, null, 'acik']);
    // K4: Kalite kaydını göremeyene bağlantı kimliği gelmez. K7, K18: durum her okumada Kalite'den; silinen DÖF ayrı söylenir.
    ilk.kapali = true;
    dofler.delete(`${d.no}|${String(d.sorular[3]!.id)}`);
    assert.deepEqual((await oku(d.id)).sorular.map((s) => s.cevap?.dof ?? null), [{ durum: 'kapali', no: ilk.no, kimlik: null }, null, null, { durum: 'silinmis', no: null, kimlik: null }]);
  });

  test('4881 K4: DÖF\'lerden biri açılamazsa denetim sürüyor kalır, cevaplara DÖF yazılmaz; sonra yeniden biter', async () => {
    const d = await suren(['Örnek açılan', 'Örnek açılamayan']);
    for (const i of [0, 1]) tamam(await komut(d.id, 'cevapla', cevap(d, i, bulgu())));
    bozukBaslik = 'Örnek açılamayan';
    assert.equal((await komut(d.id, 'bitir', undefined)).statusCode, 500);
    bozukBaslik = null;
    const b = await oku(d.id);
    assert.deepEqual([b.durum, b.sorular.map((s) => s.cevap?.dof)], ['suruyor', [null, null]]);
    assert.equal(tamam(await komut(d.id, 'bitir', undefined)).durum, 'bitti');
  });

  test('4881 K5, T-c, T-d: takip tarihi geçmiş soruların hepsi tek iletide söylenir, denetim bitmez; bugün geçerlidir', async () => {
    const d = await suren(['Örnek geçmiş bir', 'Örnek bugün', 'Örnek geçmiş iki']);
    for (const [i, takipTarihi] of ['2030-04-09', '2030-04-10', '2030-04-01'].entries()) tamam(await komut(d.id, 'cevapla', cevap(d, i, bulgu({ takipTarihi }))));
    const bitir = (gun: string) => vt().tx(async (db) => icDenetimBitir(db, (await kullaniciYukle(db, k('denetci').id))!, d.id, gun));
    const once = dofler.size;
    await assert.rejects(bitir('2030-04-10'), (h: { kod?: string; message: string }) => {
      assert.equal(h.kod, 'CAKISMA');
      assert.match(h.message, /2 soru.*"Örnek geçmiş bir", "Örnek geçmiş iki"/);
      return true;
    });
    assert.deepEqual([dofler.size, (await oku(d.id)).durum], [once, 'suruyor']);
    assert.equal((await bitir('2030-04-01')).durum, 'bitti');
    assert.equal(dofler.size, once + 3);
  });

  test('4881 K3, K9, T-g: uygun değil yoksa DÖF açılmaz; Uygun\'a çevrilen ya da bitirmeyle yarışan cevabın DÖF\'ü olmaz', async () => {
    const once = dofler.size;
    const d = await suren(['Örnek çevrilen']);
    tamam(await komut(d.id, 'cevapla', cevap(d, 0, bulgu())));
    tamam(await komut(d.id, 'cevapla', cevap(d, 0, { surum: 1 })));
    tamam(await komut(d.id, 'bitir', undefined));
    assert.equal(dofler.size, once);
    const y = await suren(['Örnek yarışan']);
    tamam(await komut(y.id, 'cevapla', cevap(y, 0, bulgu())));
    const [c, b] = await Promise.all([komut(y.id, 'cevapla', cevap(y, 0, { surum: 1 })), komut(y.id, 'bitir', undefined)]);
    assert.equal(b.statusCode, 200, b.body);
    const son = (await oku(y.id)).sorular[0]!.cevap!;
    assert.equal(son.sonuc, c.statusCode === 200 ? 'uygun' : 'uygun_degil');
    assert.equal(son.dof !== null, son.sonuc === 'uygun_degil');
    assert.equal(dofler.size, once + (son.sonuc === 'uygun_degil' ? 1 : 0));
  });

  test('aynı anda planlanan iki denetim ayrı numara alır; aynı istek yinelenince tek denetim olur', async () => {
    const [a, b] = (await Promise.all([planla(), planla()])).map((d) => d.no);
    assert.notEqual(a, b);
    const kimlik = crypto.randomUUID();
    const [x, y] = [tamam(await istek('POST', YOL, 'denetci', plan(), kimlik)), tamam(await istek('POST', YOL, 'denetci', plan(), kimlik))];
    assert.equal(x.id, y.id);
  });

  test('A1, A2: farklı sorular çakışmaz; aynı soruya ikinci yazan 409 alır, ilk cevap kalır', async () => {
    const d = await baslat();
    const [a, b] = await Promise.all([komut(d.id, 'cevapla', cevap(d, 0)), komut(d.id, 'cevapla', cevap(d, 1, { sonuc: 'gozlem', gorulen: 'Not' }), 'ikinci')]);
    assert.deepEqual([a.statusCode, b.statusCode], [200, 200]);
    assert.equal(tamam(await istek('GET', `${YOL}/${String(d.id)}`)).cevapSayisi, 2);
    const e = await baslat();
    const ikisi = await Promise.all([komut(e.id, 'cevapla', cevap(e, 0)), komut(e.id, 'cevapla', cevap(e, 0, { sonuc: 'gozlem', gorulen: 'Benim notum' }), 'ikinci')]);
    assert.deepEqual(ikisi.map((c) => c.statusCode).sort(), [200, 409]);
    const ilk = tamam(await istek('GET', `${YOL}/${String(e.id)}`)).sorular[0]!.cevap!;
    const guncel = tamam(await komut(e.id, 'cevapla', cevap(e, 0, { sonuc: 'bakilmadi', bakilmamaNedeni: 'Kişi yoktu', surum: ilk.surum })));
    assert.deepEqual([guncel.sorular[0]?.cevap?.sonuc, guncel.sorular[0]?.cevap?.surum], ['bakilmadi', ilk.surum + 1]);
    assert.equal((await komut(e.id, 'cevapla', cevap(e, 0, { surum: ilk.surum }))).statusCode, 409, 'eski sürümle üstüne yazılmaz');
  });

  test('A3, A4, A5: bitirme ile yarışan işler; biten denetim cevap, fotoğraf, iptal ve düzenlemeyi reddeder, bitireni söyler', async () => {
    const d = await baslat();
    await hepsiniCevapla(d);
    const bitir = await Promise.all([komut(d.id, 'bitir', undefined), komut(d.id, 'bitir', undefined, 'ikinci')]);
    const [a, b] = bitir.map(tamam);
    assert.deepEqual([a?.bitis, a?.bitiren], [b?.bitis, b?.bitiren], 'iki bitirme tek sonuç');
    const son = tamam(await istek('GET', `${YOL}/${String(d.id)}`));
    for (const [ad, govde] of [
      ['cevapla', cevap(d, 0, { surum: 1 })], ['fotograf', { soruId: d.sorular[0]!.id, ozet: OZET, ad: 'a.png' }], ['fotograf/kaldir', { soruId: d.sorular[0]!.id, ozet: OZET }],
      ['iptal', { neden: 'Olmaz', surum: son.surum }], ['duzenle', { ...plan(), surum: son.surum }],
    ] as const) {
      const c = await komut(d.id, ad, govde);
      assert.equal(c.statusCode, 409, `${ad}: ${c.body}`);
      assert.match(c.body, /Deneme \w+ bu denetimi bitirdi/);
    }
    for (const sql of [
      "UPDATE denetim_hazirlik_cevap SET gorulen = 'x' WHERE denetim_id = $1", 'DELETE FROM denetim_hazirlik_cevap WHERE denetim_id = $1',
      'UPDATE denetim_hazirlik_denetim SET denetci_id = denetci_id WHERE id = $1', 'DELETE FROM denetim_hazirlik_denetim WHERE id = $1',
    ]) await assert.rejects(vt().sorgu(sql, [d.id]), /değiştirilemez|silinemez|yalnız süren/, sql);
  });

  test('bitirme cevapsız soruyu kilitten sonra sayar: açık işlemdeki bitirme bitmeden doğrudan cevap giremez', async () => {
    const d = await baslat();
    await hepsiniCevapla(d);
    let bitti = false;
    let cevapSonucu: Promise<unknown> = Promise.resolve();
    await vt().tx(async (db) => {
      await db.sorgu("UPDATE denetim_hazirlik_denetim SET durum = 'bitti', bitis = now(), bitiren_id = $2 WHERE id = $1", [d.id, k('denetci').id]);
      cevapSonucu = vt().sorgu("UPDATE denetim_hazirlik_cevap SET sonuc = 'gozlem', gorulen = 'geç' WHERE denetim_id = $1", [d.id]).then(() => 'yazdi', () => (bitti ? 'reddedildi' : 'erken'));
      await new Promise((r) => { setTimeout(r, 150); });
      bitti = true;
    });
    assert.equal(await cevapSonucu, 'reddedildi');
  });

  test('A7: süren denetim başladığı sorularla biter, yeni sürüm yalnız yeni denetime gelir; A12: yayımsız ya da boş listeyle denetim olmaz', async () => {
    const d = await baslat();
    await listeYayimla(listeId, ['Yeni örnek soru']);
    assert.deepEqual(tamam(await istek('GET', `${YOL}/${String(d.id)}`)).sorular.map((s) => s.metin), ['Birinci örnek soru', 'İkinci örnek soru']);
    const y = await baslat();
    assert.deepEqual(y.sorular.map((s) => s.metin), ['Yeni örnek soru']);
    assert.equal((await komut(d.id, 'cevapla', { ...cevap(d, 0), soruId: y.sorular[0]!.id })).statusCode, 404, 'başka sürümün sorusu');
    const bos = await listeYayimla(null, []);
    const red = await istek('POST', YOL, 'denetci', plan({ listeId: bos.id }));
    assert.equal(red.statusCode, 400, red.body);
    assert.match(red.body, /yayımlanmış sorusu yok/);
    await listeYayimla(listeId, ['Birinci örnek soru', 'İkinci örnek soru']);
    const gecici = await listeYayimla(null, ['Örnek soru']);
    const p = await planla({ listeId: gecici.id });
    await vt().sorgu('UPDATE denetim_hazirlik_soru_listesi SET aktif = false WHERE id = $1', [gecici.id]);
    assert.equal((await komut(p.id, 'baslat', { surum: p.surum })).statusCode, 422, 'planlandıktan sonra kapanan liste');
  });

  test('A8: kişi kendi bölümünü denetleyemez; planlarken, denetçi değişirken, başlarken, cevaplarken ve bitirirken bakılır', async () => {
    const red = await istek('POST', YOL, 'denetci', plan({ denetciId: k('icerden').id }));
    assert.equal(red.statusCode, 400);
    assert.match(red.body, /kendi bölümünü/);
    assert.match((await istek('POST', YOL, 'denetci', plan({ denetciId: k('okur').id }))).body, /yazabilen etkin bir kişi/);
    const d = await baslat();
    assert.equal((await komut(d.id, 'duzenle', { ...plan({ denetciId: k('icerden').id }), surum: d.surum })).statusCode, 400);
    assert.equal((await komut(d.id, 'cevapla', cevap(d, 0), 'icerden')).statusCode, 403);
    assert.equal((await komut(d.id, 'duzenle', { ...plan({ denetciId: k('ikinci').id }), surum: d.surum }, 'icerden')).statusCode, 403, 'süren denetimin denetçisi');
    assert.equal((await komut(d.id, 'iptal', { neden: 'x', surum: d.surum }, 'icerden')).statusCode, 403, 'süren denetimin iptali');
    await hepsiniCevapla(d);
    assert.equal((await komut(d.id, 'fotograf', { soruId: d.sorular[0]!.id, ozet: OZET, ad: 'a' }, 'icerden')).statusCode, 403);
    assert.equal((await komut(d.id, 'bitir', undefined, 'icerden')).statusCode, 403);
    assert.match(tamam(await istek('GET', `${YOL}/${String(d.id)}`, 'icerden')).yazmaEngeli ?? '', /sizin bölümünüz/);
    const p = await planla();
    assert.equal((await komut(p.id, 'baslat', { surum: p.surum }, 'icerden')).statusCode, 403, 'başlatanın kendi bölümü');
    bolum.set(k('denetci').id, denetlenen);
    try {
      assert.equal((await komut(p.id, 'baslat', { surum: p.surum }, 'ikinci')).statusCode, 400, 'denetçi arada bölüm değiştirdi');
    } finally { bolum.set(k('denetci').id, kalite); }
    const l: IcDenetimlerCevabi = (await istek('GET', YOL)).json();
    assert.equal(l.denetciler.find((x) => x.id === k('ikinci').id)?.departmanNo, null, 'departmanı bilinmeyen denetçi seçilebilir');
    assert.ok(!l.denetciler.some((x) => x.id === k('okur').id));
  });

  test('süren denetimde yalnız denetçi değişir; planlı denetim baştan düzenlenir; eski sürüm reddedilir', async () => {
    const p = await planla();
    const y = tamam(await komut(p.id, 'duzenle', { ...plan({ planTarihi: '2030-05-05' }), surum: p.surum }));
    assert.equal(y.planTarihi, '2030-05-05');
    assert.equal((await komut(p.id, 'duzenle', { ...plan(), surum: p.surum })).statusCode, 409);
    const s = tamam(await komut(p.id, 'baslat', { surum: y.surum }));
    assert.equal((await komut(p.id, 'duzenle', { ...plan({ planTarihi: '2030-06-06' }), surum: s.surum })).statusCode, 422);
    assert.equal(tamam(await komut(p.id, 'duzenle', { ...plan({ planTarihi: '2030-05-05', denetciId: k('ikinci').id }), surum: s.surum })).denetci.ad, 'Deneme ikinci');
  });

  test('A9: sonuç hangi alanı istiyorsa o alan zorunlu; uygun değil kalkınca bulgu bilgisi de kalkar', async () => {
    const d = await baslat();
    for (const ek of [
      { sonuc: 'uygun_degil' as const, sorumluId: k('okur').id, takipTarihi: '2030-04-10', seviye: 'major' as const }, { sonuc: 'gozlem' as const, gorulen: '  ' },
      { sonuc: 'bakilmadi' as const }, { sonuc: 'uygun_degil' as const, gorulen: 'x', takipTarihi: '2030-04-10', seviye: 'major' as const }, { sonuc: 'uygun' as const, seviye: 'minor' as const },
    ]) assert.equal((await komut(d.id, 'cevapla', cevap(d, 0, ek))).statusCode, 400, JSON.stringify(ek));
    assert.equal((await komut(d.id, 'cevapla', cevap(d, 0, { sonuc: 'uygun_degil', gorulen: 'x', sorumluId: 999_999, takipTarihi: '2030-04-10', seviye: 'major' }))).statusCode, 400, 'olmayan sorumlu');
    const c = tamam(await komut(d.id, 'cevapla', cevap(d, 0, { sonuc: 'uygun_degil', gorulen: 'x', sorumluId: k('okur').id, takipTarihi: '2030-04-10', seviye: 'major' })));
    const u = tamam(await komut(d.id, 'cevapla', cevap(d, 0, { gorulen: 'Düzeldi', surum: c.sorular[0]!.cevap!.surum }))).sorular[0]!.cevap!;
    assert.deepEqual([u.sorumlu, u.takipTarihi, u.seviye, u.gorulen], [null, null, null, 'Düzeldi']);
    await assert.rejects(vt().sorgu("UPDATE denetim_hazirlik_cevap SET seviye = 'minor' WHERE denetim_id = $1", [d.id]), /bulgu_butun/);
  });

  test('A10: bağlantı kopunca aynı istekle yeniden gönderilen cevap iki kez yazılmaz', async () => {
    const d = await baslat();
    const kimlik = crypto.randomUUID();
    tamam(await komut(d.id, 'cevapla', cevap(d, 0), 'denetci', kimlik));
    assert.equal(tamam(await komut(d.id, 'cevapla', cevap(d, 0), 'denetci', kimlik)).sorular[0]?.cevap?.surum, 1);
  });

  test('fotoğraf cevaba bağlanır, okuyan görür, sürerken kaldırılır, bitince kalır; başka sorudan istenemez', async () => {
    const d = await baslat();
    const f = { soruId: d.sorular[0]!.id, ozet: OZET, ad: 'ornek.png' };
    assert.equal((await istek('POST', `/dosyalar/${OZET}/parca`, 'denetci', { sira: 0, toplam: 1, veri: PNG.toString('base64') })).statusCode, 200);
    assert.equal((await komut(d.id, 'fotograf', f)).statusCode, 422, 'önce sonuç');
    await hepsiniCevapla(d);
    tamam(await komut(d.id, 'fotograf', f));
    assert.deepEqual(tamam(await komut(d.id, 'fotograf', f)).sorular[0]?.cevap?.fotograflar, [{ ozet: OZET, ad: 'ornek.png' }], 'yinelenen ekleme tektir');
    const oku = (i: number) => istek('GET', `${YOL}/${String(d.id)}/fotograf/${String(d.sorular[i]!.id)}/${OZET}`, 'okur');
    const g = await oku(0);
    assert.deepEqual([g.statusCode, g.rawPayload.equals(PNG), (await oku(1)).statusCode], [200, true, 404]);
    assert.deepEqual(tamam(await komut(d.id, 'fotograf/kaldir', { soruId: f.soruId, ozet: OZET })).sorular[0]?.cevap?.fotograflar, []);
    assert.equal((await oku(0)).statusCode, 404);
    const cevapId = (await vt().tek<{ id: number }>('SELECT id FROM denetim_hazirlik_cevap WHERE denetim_id = $1 AND soru_id = $2', [d.id, f.soruId]))!.id;
    await vt().sorgu("INSERT INTO denetim_hazirlik_cevap_fotografi (cevap_id, ozet, ad, ekleyen_id) SELECT $1, lpad(n::text, 64, '0'), 'dolgu', $2 FROM generate_series(1, 9) n", [cevapId, yoneticiId]);
    tamam(await komut(d.id, 'fotograf', f));
    assert.equal((await komut(d.id, 'fotograf', { ...f, ozet: 'f'.repeat(64) })).statusCode, 422, 'on birinci fotoğraf');
    tamam(await komut(d.id, 'bitir', undefined));
    assert.equal((await oku(0)).statusCode, 200);
    await assert.rejects(vt().sorgu('DELETE FROM denetim_hazirlik_cevap_fotografi WHERE ozet = $1', [OZET]), /yalnız süren/);
  });

  test('A13: iptal neden ister, cevaplar okunur kalır; iptal edilen takvimde ve eksiklerde görünmez', async () => {
    const d = await baslat();
    tamam(await komut(d.id, 'cevapla', cevap(d, 0)));
    assert.equal((await komut(d.id, 'iptal', { neden: ' ', surum: d.surum })).statusCode, 400);
    assert.equal((await komut(d.id, 'iptal', { neden: 'x', surum: d.surum + 1 })).statusCode, 409, 'eski sürüm');
    const kimlikler = async () => (await takvimKayitlari(vt(), '2030-03-01', '2030-03-31')).map((t) => t.kimlik);
    assert.ok((await kimlikler()).includes(`ic-denetim/${String(d.id)}`));
    assert.deepEqual((await takvimKayitlari(vt(), '2030-03-11', '2030-03-31')).filter((t) => t.kimlik === `ic-denetim/${String(d.id)}`), []);
    // Eksikler en çok beş kayıt gösterir; süren denetimlerin sayısına bakılır.
    const surenler = async () => {
      const e: EksiklerCevabi = (await istek('GET', '/denetim-hazirlik/eksikler')).json();
      return Number(/^\d+/.exec(e.satirlar.find((x) => x.anahtar === 'ic-denetim-suren')?.metin ?? '')?.[0] ?? 0);
    };
    const suren = await surenler();
    assert.ok(suren > 0);
    const i = tamam(await komut(d.id, 'iptal', { neden: 'Örnek neden', surum: d.surum }));
    assert.deepEqual([i.durum, i.iptal?.neden, i.iptal?.kisi.ad, i.sorular[0]?.cevap?.sonuc], ['iptal', 'Örnek neden', 'Deneme denetci', 'uygun']);
    assert.equal(await surenler(), suren - 1);
    assert.ok(!(await kimlikler()).includes(`ic-denetim/${String(d.id)}`));
    assert.ok(!(await icDenetimOzetleri(vt())).some((o) => o.id === d.id));
    assert.equal((await komut(d.id, 'cevapla', cevap(d, 1))).statusCode, 409);
  });

  test('A11: okuyan kişi denetimi görür, hiçbir yazma ucu açık değildir', async () => {
    const d = await baslat();
    assert.equal((await istek('GET', YOL, 'okur')).statusCode, 200);
    tamam(await istek('GET', `${YOL}/${String(d.id)}`, 'okur'));
    assert.equal((await istek('POST', YOL, 'okur', plan())).statusCode, 403);
    const f = { soruId: d.sorular[0]!.id, ozet: OZET };
    for (const [ad, g] of [['duzenle', { ...plan(), surum: d.surum }], ['baslat', { surum: d.surum }], ['cevapla', cevap(d, 0)], ['bitir', undefined], ['iptal', { neden: 'x', surum: d.surum }], ['fotograf', { ...f, ad: 'a' }], ['fotograf/kaldir', f]] as const) {
      assert.equal((await komut(d.id, ad, g, 'okur')).statusCode, 403, ad);
    }
  });
});
