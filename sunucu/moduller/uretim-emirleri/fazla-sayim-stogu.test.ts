import assert from 'node:assert/strict';
import { OPERATOR_UYARILARI } from '#paylasilan/sozlesme/operator-uyarilari.ts';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { isiBirKezCalistir, modulIsleriniKesfet } from '#cekirdek/zamanlayici.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { PLANLAMA_ANAHTARI } from '../plan/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4514 b: "Stoğa girişi sınırlar" ayarı. Gerçek uygulama: rota (OP10 hammaddeli, OP20 son adım), terminal kaydı (Arkon), stok.
// Sayım adımda tam kalır; stoğa yalnız adıma gelen kadarı yansır. Uyarır (varsayılan) bugünkü davranıştır.
const PAROLA = 'dogru-parola-1';
const AYAR = 'uretim-emirleri.fazla-sayim-stogu';
const TESLIM = '2099-01-15';
interface Cevap { durum: number; govde: G }
type G = Record<string, unknown>;
const al = (g: unknown, ...yol: string[]): unknown => yol.reduce<unknown>((x, k) => (x as G | undefined)?.[k], g);
const sayi = (g: unknown, ...yol: string[]): number => Number(al(g, ...yol));
const dizi = (g: unknown, ...yol: string[]): G[] => (al(g, ...yol) ?? []) as G[];
interface Emir { id: number; ie: number[] }

describe('4514 fazla sayımın stoğa girişi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => ortam!.vt;
  const S = { hm: 0, mm: 0, rev: 0, ist: [] as string[], istNo: 0, hmKonum: 0, hmParti: 0, hurda: '' };
  const acilan: Emir[] = [];

  async function istek(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap> {
    const b: Record<string, string> = { cookie: cerez.get(kim) ?? '' };
    if (yontem === 'POST') b[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: b, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as G };
  }
  const oku = (kim: string, yol: string) => istek(kim, 'GET', yol);
  const yaz = (kim: string, yol: string, govde: unknown) => istek(kim, 'POST', yol, govde);
  const tamam = (c: Cevap, ne = ''): G => { assert.equal(c.durum, 200, `${ne} ${JSON.stringify(c.govde).slice(0, 600)}`); return c.govde; };
  const ayarYaz = (deger: 'gec' | 'sinirla' | null) => deger === null
    ? ortam!.sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [AYAR])
    : ortam!.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2::jsonb, $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`,
      [AYAR, JSON.stringify(deger), yoneticiId]);

  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yr = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await vt().tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: `ORN ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, k, rol!.id);
      await rolAl(db, yoneticiId, k, yr!.id);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    ortam = await testVeritabaniKur('fazla_sayim_stogu');
    // 4672: bilgi uyarıları kurulumda kapalı; bu dosya uyarı metinlerini sınar, hepsi açık.
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme uyarı ayarı') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.uyari-' || u, 'true', id FROM k, unnest($1::text[]) u`, [OPERATOR_UYARILARI]);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await malKabulAlaniCiz(ortam.vt);
    for (const [ad, rol] of [['planlama', 'planlama_proje'], ['mudur', 'mudur'], ['kalite', 'kalite'], ['depo', 'depo'], ['operator', 'operator']] as const) await rolluKisi(ad, rol);
    const kartAc = async (kimlik: string, tur: 'hammadde' | 'mamul', kod: string, ops?: unknown[]): Promise<number> => {
      const govde = (durum: string, surum: number | null) => ({
        kayit: { id: kimlik, tur, fam: 'metal', com: { kod, ad: `ORN ${kod}`, birim: 'adet' }, ...(ops ? { ops } : {}), onay: { durum },
          ...(tur === 'hammadde' ? { grade: 'S235', form: 'cubuk', dims: { d: 50, l: 6000 } } : { g: { ad: `ORN ${kod}` } }) },
        ozet: { stok_kodu: kod, tur, onay_durumu: durum, benzersiz_anahtar: `${tur}|orn|${kimlik}`, mukerrer_gerekcesi: null }, surum,
      });
      const yol = `/malzeme-katalogu-kartlari/${kimlik}/kaydet`;
      const a = tamam(await yaz('planlama', yol, govde('taslak', null)), 'kart');
      const b = tamam(await yaz('planlama', yol, govde('onayda', sayi(a, 'surum'))), 'kart onayda');
      tamam(await yaz('kalite', yol, govde('aktif', sayi(b, 'surum'))), 'kart aktif');
      return sayi(dizi(tamam(await oku('planlama', '/malzeme-katalogu-kartlari?sayfaBoyu=500')), 'satirlar').find((x) => x['kimlik'] === kimlik), 'no');
    };
    S.hm = await kartAc('orn-hm', 'hammadde', 'HM-ORN-00001');
    S.mm = await kartAc('orn-mm', 'mamul', 'MM-ORN-00001', [{ no: 10, kod: 'TRN', ad: 'Torna (CNC)' }, { no: 20, kod: 'FRZ', ad: 'Freze (CNC)' }]);
    const im = tamam(await yaz('mudur', '/is-merkezleri', { kod: 'ORN-IM', ad: 'ORN merkez', aciklama: null }), 'is merkezi');
    const makineler: number[] = [];
    const istasyonIdleri: number[] = [];
    for (const [i, kod] of ['ORN-TRN', 'ORN-FRZ'].entries()) {
      const ist = tamam(await yaz('mudur', '/istasyonlar', { kod, ad: `ORN istasyon ${i + 1}`, isMerkeziId: im['id'], tip: 'talasli', uretimAlani: true }), 'istasyon');
      S.ist.push(String(ist['kod']));
      istasyonIdleri.push(sayi(ist, 'id'));
      makineler.push(sayi(tamam(await yaz('mudur', '/makineler', { kod: `${kod}-M1`, ad: `ORN tezgah ${i + 1}`, istasyonId: ist['id'] }), 'makine'), 'id'));
    }
    const v = dizi(tamam(await yaz('mudur', '/vardiyalar', { ad: 'ORN gunduz', baslangic: '08:00', bitis: '18:00', molalar: [], aktif: true })), 'vardiyalar').find((x) => x['ad'] === 'ORN gunduz')!;
    for (let gun = 1; gun <= 7; gun++) tamam(await yaz('mudur', '/vardiya-matrisi/degistir', { isMerkeziId: im['id'], gun, vardiyaId: v['id'], acik: true }));
    tamam(await yaz('planlama', '/plan/planlama-kayitlari/yaz', {
      anahtar: PLANLAMA_ANAHTARI, bicim: 'json', beklenenSurum: null,
      deger: { surum: 2, rrSavedAt: null, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [], olaylar: [], plan: null,
        w: { famK: 0.3, mat: 'uyari', dondurma: 0 }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
        D: { meta: { ad: 'ORN', baslangic: '2099-01-01' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} } },
    }), 'planlama kaydi');
    const sec = tamam(await oku('planlama', '/rota/secenekler'));
    const tip = (kod: string) => dizi(sec, 'operasyonTipleri').find((t) => t['kod'] === kod)?.['id'];
    const adim = (opNo: number, kod: string, makine: number, giren: boolean) => ({
      opNo, operasyonTipiId: tip(kod), ad: kod, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 3,
      bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true, ilkParca: 'her_kurulum',
      adaylar: [], bilesenler: giren ? [{ malzemeId: S.hm, miktar: 1, fireYuzde: 0 }] : [], yanUrunler: [],
    });
    const rota = async (mm: number): Promise<number> => {
      const rev = sayi(tamam(await yaz('planlama', `/rota/urunler/${mm}/taslak-ac`, { kaynak: { tur: 'kart' } }), 'rota taslak'), 'id');
      const a = tamam(await oku('planlama', `/rota/revizyonlar/${rev}`));
      const k = tamam(await yaz('planlama', `/rota/revizyonlar/${rev}/kaydet`, { surum: sayi(a, 'revizyon', 'surum'), aciklama: 'ORN rota',
        adimlar: [adim(10, 'TRN', makineler[0]!, true), adim(20, 'FRZ', makineler[1]!, false)] }), 'rota kaydet');
      const gn = tamam(await yaz('planlama', `/rota/revizyonlar/${rev}/onaya-gonder`, { surum: k['surum'] }));
      tamam(await yaz('mudur', `/rota/revizyonlar/${rev}/onayla`, { surum: gn['surum'], yururlugeAl: true }), 'rota onay');
      return rev;
    };
    S.istNo = istasyonIdleri[0]!;
    S.rev = await rota(S.mm);
    await vt().sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-ORN', 'karantina' FROM stok_depo WHERE kod = 'ANA'");
    const mk = tamam(await yaz('depo', '/stok/mal-kabul', { tur: 'diger', irsaliyeNo: 'IRS-ORN-1', satirlar: [{ malzemeId: S.hm, miktar: '2000', parti: { tedarikciPartiNo: 'TP-ORN-1', dokumNo: 'DK-ORN', sertifikaNo: null } }] }), 'mal kabul');
    for (const x of dizi(tamam(await oku('kalite', '/kalite-merkezi/giris/bekleyenler')), 'kayitlar').filter((y) => y['malKabulNo'] === al(mk, 'belge', 'no'))) {
      tamam(await yaz('kalite', `/kalite-merkezi/giris/${sayi(x, 'malKabulSatirId')}/gkk`, { kabul: '2000', hatali: '0' }), 'gkk');
    }
    S.hurda = (await vt().tek<{ kod: string }>('SELECT kod FROM hurda_nedeni WHERE aktif ORDER BY id LIMIT 1'))!.kod;
    S.hmKonum = sayi(dizi(tamam(await oku('depo', `/stok/malzemeler/${S.hm}`)), 'bakiyeler').find((b) => sayi(b, 'miktar') > 0), 'konumId');
    S.hmParti = sayi(dizi(tamam(await oku('depo', `/stok/partiler?malzemeId=${S.hm}`)), 'satirlar')[0], 'id');
    tamam(await yaz('mudur', `/kisi-yetkinlikleri/${(await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'operator'"))!.id}/belirle`, { istasyonIdleri }));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  let sayac = 0;
  const cid = (on: string) => `${on}-${(sayac += 1)}-${randomUUID().slice(0, 6)}`;
  async function ekle(tur: 'events' | 'counts', satir: G): Promise<G> {
    const c = tamam(await yaz('operator', `/arkon/kayitlar/${tur}/ekle`, { satirlar: [satir], kaynak: 'y1' }), tur);
    assert.deepEqual(c['reddedilen'] ?? [], [], JSON.stringify(c));
    return c;
  }
  const basla = (e: Emir, i: number, kart: number) => ekle('events', { cid: cid('bas'), pkgId: `tmi-ie-${e.ie[i]}`, state: 'running', machine: S.ist[i], refakatPartisiId: kart });
  const say = (e: Emir, i: number, delta: number, kind: 'good' | 'scrap' = 'good') =>
    ekle('counts', { cid: cid('say'), pkgId: `tmi-ie-${e.ie[i]}`, kind, delta, machine: S.ist[i], ...(kind === 'scrap' ? { reason: S.hurda } : {}) });
  const ilkParca = async (e: Emir, i: number) => tamam(await yaz('kalite', `/kalite-merkezi/ilk-parca/${e.id}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: e.ie[i] }), 'ilk parca');
  async function yapilan(e: Emir): Promise<number[]> {
    const ad = dizi(tamam(await oku('mudur', `/adimli-emirler/${e.id}/adim-durumu`)), 'adimlar');
    return e.ie.map((id) => sayi(ad.find((x) => x['isEmriId'] === id), 'yapilan') || 0);
  }
  const hareketler = async (e: Emir): Promise<G[]> => dizi(tamam(await oku('depo', `/stok/hareketler?uretimEmriId=${e.id}`)), 'satirlar');
  async function mamulGirisi(e: Emir, mm = S.mm): Promise<number> {
    const h = await hareketler(e);
    const top = (tur: string) => h.filter((x) => x['malzemeId'] === mm && x['tur'] === tur).reduce((t, x) => t + sayi(x, 'miktar'), 0);
    return top('giris') - top('cikis');
  }
  const yansiyan = async (e: Emir, i: number): Promise<number | null> =>
    (await vt().tek<{ y: number | null }>('SELECT stoga_yansiyan AS y FROM uretim_emirleri_is_emri WHERE id = $1', [e.ie[i]]))!.y;
  // OP10 op10 adet sayılır (ilk parça 1 + kalanı), OP10 bitmeden OP20 başlar (bölme sınamasında başlamaz).
  async function hazirla(adet: number, op10: number, op20Basla = true): Promise<Emir> {
    const r = tamam(await yaz('planlama', `/rota/revizyonlar/${S.rev}/emre-kopyala`, { adet, teslim: TESLIM, emirTuru: 'stok', stoktanRezerve: false }), 'emir ac');
    const id = sayi(r, 'uretimEmriId');
    const e: Emir = { id, ie: dizi(tamam(await oku('planlama', `/adimli-emirler/${id}`)), 'emir', 'isEmirleri').sort((x, y) => sayi(x, 'sira') - sayi(y, 'sira')).map((x) => sayi(x, 'id')) };
    acilan.push(e);
    tamam(await yaz('depo', '/stok/cikis', { malzemeId: S.hm, konumId: S.hmKonum, partiId: S.hmParti, miktar: String(adet), cikisNedeni: 'uretime_sarf', uretimEmriId: e.id, aciklama: null }), 'sarf');
    for (const ie of e.ie) {
      const b = al(tamam(await oku('planlama', `/arkon/belgeler/pkgs/tmi-ie-${ie}`)), 'belge');
      tamam(await yaz('planlama', `/arkon/belgeler/pkgs/tmi-ie-${ie}/yaz`, { taban: al(b, 'surum'), govde: { ...(al(b, 'govde') as G), status: 'published', steps: [{ id: 's1' }] }, kaynak: 'y1' }), 'yayin');
    }
    const kart = sayi(tamam(await yaz('depo', '/stok/refakat-partileri/ac', { uretimEmriId: e.id, partiId: S.hmParti }), 'refakat'), 'refakat', 'id');
    await basla(e, 0, kart);
    await say(e, 0, 1);
    await ilkParca(e, 0);
    if (op10 > 1) await say(e, 0, op10 - 1);
    if (op20Basla) await basla(e, 1, kart);
    return e;
  }
  // Test sonunda işler duraklar, emir iptal olur: tezgah sonraki teste boş kalır.
  async function temizle(): Promise<void> {
    for (const e of acilan.splice(0)) {
      for (const [i, ie] of e.ie.entries()) await yaz('operator', '/arkon/kayitlar/events/ekle', { satirlar: [{ cid: cid('tmz'), pkgId: `tmi-ie-${ie}`, state: 'paused', machine: S.ist[i] }], kaynak: 'y1' });
      const em = al(tamam(await oku('mudur', `/adimli-emirler/${e.id}`)), 'emir') as G;
      if (em['durum'] !== 'bitti' && em['durum'] !== 'iptal') await yaz('mudur', `/adimli-emirler/${e.id}/arsive-al`, { surum: em['surum'], onay: true });
    }
  }

  test('Uyarır (varsayılan): OP10 13, OP20 18; fazlası da stoğa girer, sütun boş kalır (bugünkü davranış)', async () => {
    await ayarYaz(null);
    const e = await hazirla(10, 13);
    await say(e, 1, 1);
    await ilkParca(e, 1);
    await say(e, 1, 17);
    assert.deepEqual(await yapilan(e), [13, 18]);
    assert.equal(await mamulGirisi(e), 18);
    assert.equal(await yansiyan(e, 1), null);
    await temizle();
  });

  test('Sınırlar: OP20 18 sayar, stoğa 13 girer, uyarı döner; OP10 +5 olunca zincir kalan 5\'i hemen sokar', async () => {
    await ayarYaz('sinirla');
    const e = await hazirla(10, 13);
    await say(e, 1, 1);
    await ilkParca(e, 1);
    const c = await say(e, 1, 17);
    assert.deepEqual(await yapilan(e), [13, 18], 'sayım adımda tam kalır');
    assert.equal(await mamulGirisi(e), 13, 'stoğa önceki adımdan gelen kadarı');
    assert.equal(await yansiyan(e, 1), 13);
    assert.match(JSON.stringify(c), /5 adet stoğa girmedi/);
    await say(e, 0, 5);
    assert.equal(await mamulGirisi(e), 18, 'öncül düzeltmesi sonraki adımın kalanını sokar');
    assert.equal(await yansiyan(e, 1), 18);
    await temizle();
  });

  test('Sınırlar -> Uyarır: kalan fark sonraki sayımda girer; Uyarır -> Sınırlar: girmiş stok düşmez', async () => {
    await ayarYaz('sinirla');
    const e = await hazirla(10, 13);
    await say(e, 1, 1);
    await ilkParca(e, 1);
    await say(e, 1, 17);
    assert.equal(await mamulGirisi(e), 13);
    await ayarYaz('gec');
    await say(e, 1, 1);
    assert.equal(await mamulGirisi(e), 19, 'Uyarır\'a dönünce sayılanın tamamı');
    assert.equal(await yansiyan(e, 1), null, 'sütun boşalır');
    await ayarYaz('sinirla');
    await say(e, 1, 1);
    assert.equal(await mamulGirisi(e), 19, 'girmiş stok düşmez, yeni fazla girmez');
    assert.equal(await yansiyan(e, 1), 19);
    await temizle();
  });

  test('Sınırlar, hurda önce: OP10 13, OP20 2 hurda + 13 sağlam; sağlam 11 ile sınırlanır', async () => {
    await ayarYaz('sinirla');
    const e = await hazirla(10, 13);
    await say(e, 1, 1);
    await ilkParca(e, 1);
    await say(e, 1, 2, 'scrap');
    await say(e, 1, 12);
    assert.equal(await mamulGirisi(e), 11);
    assert.equal(await yansiyan(e, 1), 11);
    await temizle();
  });

  test('Sınırlar, hurda sonra: 13 sağlam stoğa girdikten sonra 2 hurda; sağlam yansıyanı düşmez, hurda bugünkü yoldan', async () => {
    await ayarYaz('sinirla');
    const e = await hazirla(10, 13);
    await say(e, 1, 1);
    await ilkParca(e, 1);
    await say(e, 1, 12);
    assert.equal(await mamulGirisi(e), 13);
    await say(e, 1, 2, 'scrap');
    assert.equal(await mamulGirisi(e), 13);
    assert.equal(await yansiyan(e, 1), 13);
    await temizle();
  });

  test('Sınırlar, zincir olayının kartı: önceki adım düzelince giriş sonraki adımın son sayımının kartına (kartsız yol stok testinde)', async () => {
    await ayarYaz('sinirla');
    const e = await hazirla(10, 10);
    await say(e, 1, 1);
    await ilkParca(e, 1);
    await say(e, 1, 13);
    const girisler = async () => (await hareketler(e)).filter((x) => x['malzemeId'] === S.mm && x['tur'] === 'giris');
    const ilk = await girisler();
    assert.equal(ilk.reduce((t, x) => t + sayi(x, 'miktar'), 0), 10);
    await say(e, 0, 2);
    const kartli = (await girisler()).filter((x) => !ilk.some((y) => y['id'] === x['id']));
    assert.equal(kartli.reduce((t, x) => t + sayi(x, 'miktar'), 0), 2);
    assert.ok(kartli.every((x) => ilk.some((y) => y['partiId'] === x['partiId'])), 'kartlı adımda aynı kartın partisi');
    await temizle();
  });

  test('Sınırlar -> Uyarır, sayımsız bitiş: OP20 bitince kalan 5 stoğa girer', async () => {
    await ayarYaz('sinirla');
    const e = await hazirla(10, 13);
    await say(e, 1, 1);
    await ilkParca(e, 1);
    await say(e, 1, 17);
    assert.equal(await mamulGirisi(e), 13);
    await ayarYaz('gec');
    await ekle('events', { cid: cid('bit'), pkgId: `tmi-ie-${e.ie[0]}`, state: 'done', machine: S.ist[0] });
    await ekle('events', { cid: cid('bit'), pkgId: `tmi-ie-${e.ie[1]}`, state: 'done', machine: S.ist[1] });
    assert.equal(await mamulGirisi(e), 18);
    assert.equal(await yansiyan(e, 1), null);
    await temizle();
  });

  for (const ayar of ['gec', 'sinirla'] as const) {
    test(`B3 bölünmüş emir (${ayar}): ana emir adedi 4, OP10 7; sunucu uyarır${ayar === 'sinirla' ? ', stoğa 4 yansır' : ''}`, async () => {
      await ayarYaz(ayar);
      const e = await hazirla(10, 4, false);
      await ekle('events', { cid: cid('dur'), pkgId: `tmi-ie-${e.ie[0]}`, state: 'paused', machine: S.ist[0] });
      const em = al(tamam(await oku('planlama', `/adimli-emirler/${e.id}`)), 'emir') as G;
      tamam(await yaz('planlama', `/adimli-emirler/${e.id}/bol`, { adimSira: 1, adet: 6, birlesmeOpNo: 20, surum: em['surum'] }), 'bol');
      assert.equal(sayi(tamam(await oku('planlama', `/adimli-emirler/${e.id}`)), 'emir', 'adet'), 4);
      await ekle('events', { cid: cid('bas'), pkgId: `tmi-ie-${e.ie[0]}`, state: 'running', machine: S.ist[0] });
      const c = await say(e, 0, 3);
      assert.equal((await yapilan(e))[0], 7, 'sayım tam kalır');
      assert.match(JSON.stringify(c), /bölünmüş emrin adedi 4; 3 fazla/);
      assert.equal(await yansiyan(e, 0), ayar === 'sinirla' ? 4 : null);
      await temizle();
    });
  }

  // 4694: hatalı parçanın kolu katılınca adedi emre döner; OP10'un stok sınırı yine kalan 8'dir (önceden 10'a çıkıyordu), toplam korunur.
  // Hurdanın hammaddesi istasyondan düşer; iki parçalık pay teslim edilir.
  const hataliKararla = async (e: Emir, karar: 'hurda' | 'kabul'): Promise<void> => {
    const kart = sayi(await vt().tek('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id LIMIT 1', [e.id]), 'id');
    const t = tamam(await yaz('depo', '/stok/teslimler/gonder', {
      statuId: null, not: null, kaynakKimligi: randomUUID(), malzemeId: S.hm, miktar: '2', kaynak: { konumId: S.hmKonum }, hedef: { istasyonId: S.istNo }, refakatPartisiId: kart,
    }), 'gonder')['teslim'] as G;
    tamam(await yaz('operator', `/stok/teslimler/${String(t['id'])}/teslim-al`, { surum: t['surum'], alinan: '2' }), 'teslim al');
    const h = tamam(await yaz('operator', `/uretim-emirleri/${e.id}/hatali`, { hurdaNedeniKodu: S.hurda, adet: 2, aciklama: null, isEmriId: e.ie[0] }), 'hatali');
    tamam(await yaz('kalite', `/kalite-merkezi/hatali/${sayi(h, 'kayitId')}/karar`, { karar, not: 'ORN karar', ncrKimlik: `ncr-orn-${e.id}`, ncrNo: `NCR-ORN-${e.id}`, ciddiyet: 'Minör' }), 'karar');
  };
  for (const [karar, op20] of [['hurda', 8], ['kabul', 10]] as const) {
    test(`4694 Sınırlar, hatalı 2 ${karar}: OP10 fazladan sayılınca stoğa 8 yansır, OP20 en çok ${op20} sokar`, async () => {
      await ayarYaz('sinirla');
      const e = await hazirla(10, 6, false);
      await hataliKararla(e, karar);
      await say(e, 0, 4);
      assert.equal(await yansiyan(e, 0), 8, 'emir 10, kolun yaptığı 2 bu adımda işlenmez');
      await basla(e, 1, sayi(await vt().tek('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id LIMIT 1', [e.id]), 'id'));
      await say(e, 1, 1);
      await ilkParca(e, 1);
      await say(e, 1, 11);
      assert.equal(await yansiyan(e, 1), op20, 'sağlam 8 ve kolun getirdiği');
      assert.equal(await mamulGirisi(e), op20);
      await temizle();
    });
  }

  test('4694 eski kuralla fazla yansımış emir: yeni kural girmişi düşürmez, eksi ya da çift yazmaz, ret vermez', async () => {
    await ayarYaz('gec');
    const e = await hazirla(10, 6, false);
    await hataliKararla(e, 'hurda');
    await say(e, 0, 4);
    await ayarYaz('sinirla');
    await say(e, 0, 1);
    assert.deepEqual([(await yapilan(e))[0], await yansiyan(e, 0)], [11, 10], 'yansımış 10 kalır, yeni fazla girmez');
    await say(e, 0, -1);
    assert.deepEqual([(await yapilan(e))[0], await yansiyan(e, 0)], [10, 10]);
    await temizle();
  });

  test('Sınırlar, eş zamanlı: OP20\'ye 10 paralel +1 (öncül 5); stoğa giren 5\'i aşmaz', async () => {
    await ayarYaz('sinirla');
    const e = await hazirla(20, 5);
    await say(e, 1, 1);
    await ilkParca(e, 1);
    await Promise.all(Array.from({ length: 10 }, () => yaz('operator', '/arkon/kayitlar/counts/ekle', {
      satirlar: [{ cid: cid('par'), pkgId: `tmi-ie-${e.ie[1]}`, kind: 'good', delta: 1, machine: S.ist[1] }], kaynak: 'y1' })));
    const is = (await modulIsleriniKesfet()).find((i) => i.ad === 'arkon-yansima-yineleyici')!;
    for (let tur = 0; tur < 3; tur++) await isiBirKezCalistir(vt(), is);
    assert.deepEqual(await yapilan(e), [5, 11]);
    assert.equal(await mamulGirisi(e), 5);
    await temizle();
  });
});
