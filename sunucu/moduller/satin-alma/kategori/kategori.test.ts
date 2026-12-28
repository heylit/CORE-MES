import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, Talebim, Talep, TaleplerimCevabi, TalepKategorileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { KategoriAyarlariCevabi, KategoriYazimi } from '#paylasilan/sozlesme/satin-alma-kategori.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { kablola } from '../../../kablolama.ts';
import { hatirlatmalariYenile } from '../servis.ts';

const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
const URT = 'Üretim', KLT = 'Kalite', SUB = 'Dış üretim', DOP = 'Hizmet', SRF = 'Sarf', TKM = 'Takımhane', IDR = 'İdari işler';
const HEPSI = [URT, KLT, SUB, DOP, SRF, TKM, IDR];
// Kullanıcının istediği dağılım elle yazılıdır; göçten okunmaz.
const ROL_TABLOSU: Record<string, readonly string[]> = {
  planlama_muduru: [URT, SUB, DOP], planlama_proje: [URT, SUB, DOP], uretim_muduru: [URT, SRF], takimhane_operatoru: [URT, SRF, TKM],
  kalite: [KLT], depo: [SRF], cam: [TKM], proses_muhendisi: [TKM], bakim: [IDR], idari_isler: [IDR], insan_kaynaklari: [IDR],
  satin_alma: HEPSI, satin_alma_muduru: HEPSI, mudur: HEPSI, genel_mudur: HEPSI, genel_mudur_yardimcisi: HEPSI,
};

describe('satin-alma talep kategorisi kuralları (5450, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  // Proje kategorisi olmayan talepte zorunludur; kuralın kendisi genel-proje.test.ts'tedir.
  let projeId = 0;
  let yoneticiId = 0;
  const c: Record<string, string> = {};
  const kisi: Record<string, number> = {};

  const giris = async (k: string): Promise<string> => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (kim: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> => app.inject({
    method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: { cookie: c[kim]!, ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) },
  });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  async function rolluKisi(kullaniciAdi: string, ...rolKodlari: string[]): Promise<void> {
    await ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const roller = await db.sorgu<{ id: number }>('SELECT id FROM rol WHERE kod = ANY($1::text[])', [rolKodlari]);
      assert.equal(roller.length, rolKodlari.length);
      for (const r of roller) await rolAta(db, yoneticiId, id, r.id);
      await rolAl(db, yoneticiId, id, (await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id);
      kisi[kullaniciAdi] = id;
    });
    c[kullaniciAdi] = await giris(kullaniciAdi);
  }
  const ac = (kim: string, kategori?: string | null, ek: Record<string, unknown> = {}) => istek(kim, 'POST', '/satin-alma-talepleri/hizli-ac', {
    id: randomUUID(), projeId, ...(kategori === undefined ? {} : { kategori }), kalemler: [{ ad: 'ORN eldiven', birim: 'çift', miktar: '2' }], ...ek,
  });
  const acilan = async (kim: string, kategori: string, ek?: Record<string, unknown>): Promise<Talebim> => tamam<Talebim>(await ac(kim, kategori, ek));
  const secenekler = async (kim: string) => tamam<TalepKategorileriCevabi>(await istek(kim, 'GET', '/satin-alma-talepleri/kategori-secenekleri'));
  const ayarlar = async () => tamam<KategoriAyarlariCevabi>(await istek('alim1', 'GET', '/satin-alma-kategorileri'));
  const kaydet = async (onKod: string, ek: Partial<KategoriYazimi> & { surum?: number }, kim = 'alim1'): Promise<Cevap> => {
    const { onKod: _o, ...k } = (await ayarlar()).kategoriler.find((x) => x.onKod === onKod)!;
    return istek(kim, 'POST', `/satin-alma-kategorileri/${onKod}/kaydet`, { ...k, ...ek });
  };
  const talepSayisi = async () => (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_talep'))!.n;
  // Açık "Yeni satın alma talebi" görevinin alıcıları.
  const gorevliler = async (talepId: string): Promise<string[]> => {
    const l = await ortam.sahip.sorgu<{ kisiId: number }>(
      `SELECT kisi_id AS "kisiId" FROM bildirim_kaydi WHERE tur = 'satin-alma.talep-acildi' AND tekil_anahtar LIKE '%' || $1 || '%' AND yapildi IS NULL AND arsivlendi IS NULL AND okundu IS NULL`, [talepId]);
    return l.map((x) => Object.entries(kisi).find(([, id]) => id === x.kisiId)?.[0] ?? String(x.kisiId)).sort();
  };
  const onayAyari = (acik: boolean) => ortam.sahip.sorgu(
    "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', $1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [String(acik), yoneticiId]);

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_kategori');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c['yonetici'] = await giris('yonetici');
    for (const kod of Object.keys(ROL_TABLOSU)) await rolluKisi(kod.replaceAll('_', '.'), kod);
    await rolluKisi('alim1', 'satin_alma');
    await rolluKisi('alim2', 'satin_alma');
    await rolluKisi('alim3', 'satin_alma');
    await rolluKisi('ikirol', 'depo', 'kalite');
    await rolluKisi('operator', 'operator');
    await onayAyari(false);
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, kategori, olusturan_id) VALUES ('ORN-PROJE', 'ORN proje', 'YAT', $1) RETURNING id", [yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('rol x kategori: her rol tablodaki kategorileri görür ve açar, ötekiler 403 ve kayıt açılmaz', async () => {
    for (const [kod, beklenen] of Object.entries(ROL_TABLOSU)) {
      const kim = kod.replaceAll('_', '.');
      const s = await secenekler(kim);
      assert.deepEqual([s.kategoriler.map((x) => x.ad), s.acilamaNedeni], [beklenen, null], kod);
      for (const ad of HEPSI) {
        const once = await talepSayisi();
        const tur = ad === SUB || ad === DOP ? 'hizmet' : 'malzeme';
        const r = await ac(kim, ad, { tur });
        assert.equal(r.statusCode, beklenen.includes(ad) ? 200 : 403, `${kod} ${ad}: ${r.body}`);
        if (r.statusCode === 403) assert.match(r.body, new RegExp(`Bu kategoride talep açamazsınız: ${ad}`));
        assert.equal(await talepSayisi(), once + (r.statusCode === 200 ? 1 : 0));
      }
    }
    assert.deepEqual((await secenekler('ikirol')).kategoriler.map((x) => x.ad), [KLT, SRF], 'iki rolün birleşimi');
    assert.deepEqual((await secenekler('yonetici')).kategoriler.map((x) => x.ad), HEPSI);
    assert.equal((await istek('operator', 'GET', '/satin-alma-talepleri/kategori-secenekleri')).statusCode, 403);
  });

  test('kategori zorunlu; kapalı ve bilinmeyen ad seçilemez, tür uymazsa açılmaz', async () => {
    for (const k of [undefined, null, '', '  ']) assert.match((await ac('depo', k)).body, /Kategori seçin/);
    for (const ad of ['Malzeme', 'ORN Kalıphane']) assert.equal((await ac('alim1', ad)).statusCode, 400);
    assert.match((await ac('alim1', URT, { tur: 'hizmet' })).body, /Üretim kategorisi yalnız malzeme/);
    assert.match((await ac('alim1', DOP)).body, /Hizmet kategorisi yalnız hizmet/);
    for (const tur of ['malzeme', 'hizmet']) assert.equal((await ac('kalite', KLT, { tur })).statusCode, 200);
  });

  test('numara: her ön kodun kendi sırası; reddedilen istek sırayı ilerletmez, öngörü sırayı harcamaz', async () => {
    const no = async (ad: string) => (await secenekler('alim1')).kategoriler.find((x) => x.ad === ad)!.siradakiNo!;
    const sira = (x: string) => Number(x.split('-')[2]);
    const ilk = await no(TKM), srf = await no(SRF);
    assert.match(ilk, /^TKM-\d{4}-\d{3}$/);
    assert.equal(await no(TKM), ilk);
    assert.equal((await ac('depo', TKM)).statusCode, 403);
    assert.equal((await acilan('cam', TKM)).no, ilk);
    const sonraki = (await acilan('cam', TKM)).no;
    assert.equal(sira(sonraki), sira(ilk) + 1);
    assert.equal((await acilan('depo', SRF)).no, srf);
  });

  test('sahibi kategoriyi yalnız açabildiğine çevirir, boşaltamaz; numara değişmez; satın alma her kategoriye çevirir', async () => {
    const t = await acilan('uretim.muduru', SRF);
    const duzenle = async (kim: string, kategori?: string | null) => {
      const s = tamam<TaleplerimCevabi>(await istek('alim1', 'GET', '/satin-alma-taleplerim?kapsam=hepsi&sinir=500')).talepler.find((x) => x.id === t.id)!;
      return istek(kim, 'POST', `/satin-alma-talepleri/${t.id}/talebimi-duzenle`, {
        surum: s.surum, aciklama: '', kalemler: s.kalemler.map((x) => ({ id: x.id, miktar: x.miktar })), ...(kategori === undefined ? {} : { kategori }),
      });
    };
    assert.equal((await duzenle('uretim.muduru', TKM)).statusCode, 403);
    assert.equal((await duzenle('uretim.muduru', '')).statusCode, 400);
    const y = tamam<Talebim>(await duzenle('uretim.muduru', URT));
    assert.deepEqual([y.kategori, y.no], [URT, t.no]);
    assert.equal(tamam<Talebim>(await duzenle('alim1', TKM)).kategori, TKM);
    assert.equal(tamam<Talebim>(await duzenle('uretim.muduru')).kategori, TKM, 'kategori değişmeyen kayıt denetlenmez');
  });

  test('hiç kategorisi olmayan kişi nedenini görür', async () => {
    const eski = (await ayarlar()).kategoriler.find((x) => x.onKod === 'KLT')!;
    tamam(await kaydet('KLT', { rolIdleri: [] }));
    const s = await secenekler('kalite');
    assert.deepEqual(s.kategoriler, []);
    assert.match(s.acilamaNedeni!, /Satın alma ayarlarından/);
    assert.equal((await ac('kalite', KLT)).statusCode, 403);
    assert.equal((await ac('alim1', KLT)).statusCode, 200);
    tamam(await kaydet('KLT', { rolIdleri: eski.rolIdleri }));
    assert.equal((await secenekler('kalite')).kategoriler.length, 1);
  });

  test('ayar: yalnız satın alma ayarı yetkisiyle; eski sürüm 409; ST ve kullanılan ön kod verilemez; yetkisiz sorumlu olamaz', async () => {
    assert.equal((await istek('depo', 'GET', '/satin-alma-kategorileri')).statusCode, 403);
    assert.equal((await kaydet('SRF', { ad: 'ORN' }, 'depo')).statusCode, 403);
    assert.equal((await kaydet('SRF', { surum: 999 })).statusCode, 409);
    const yeni = { ad: 'ORN Numune', aciklama: '', tur: 'ikisi', kapali: false, planlamaOnayi: true, sorumluKisiId: null, yedekKisiId: null, rolIdleri: [], butceKalemi: 'egitim' };
    const ekle = (g: object) => istek('alim1', 'POST', '/satin-alma-kategorileri/ekle', { ...yeni, ...g });
    assert.equal((await ekle({ onKod: 'ST' })).statusCode, 400);
    assert.equal((await ekle({ onKod: 'ÜRT' })).statusCode, 400);
    assert.equal((await ekle({ onKod: 'SRF' })).statusCode, 409);
    assert.equal((await ekle({ onKod: 'NUM', ad: SRF })).statusCode, 400);
    assert.match((await kaydet('SRF', { sorumluKisiId: kisi['depo']! })).body, /satın alma işleyemiyor/);
    assert.equal((await kaydet('SRF', { rolIdleri: [999999] })).statusCode, 409);
    const a = tamam<KategoriAyarlariCevabi>(await ekle({ onKod: 'NUM' }));
    assert.equal(a.kategoriler.at(-1)?.butceKalemi, 'egitim');
    assert.match((await acilan('alim1', 'ORN Numune')).no, /^NUM-\d{4}-001$/);
    tamam(await kaydet('NUM', { kapali: true }));
    assert.equal((await ac('alim1', 'ORN Numune')).statusCode, 400);
  });

  test('roller: satın alma ve onaylayanlar hep açar diye ayrı yazılır, seçilecekler yalnız öteki talep açan rollerdir', async () => {
    const a = await ayarlar();
    const kodlar = await ortam.sahip.sorgu<{ kod: string; ad: string }>('SELECT kod, ad FROM rol');
    const kod = (ad: string) => kodlar.find((x) => x.ad === ad)!.kod;
    assert.deepEqual(a.hepsiniAcanRoller.map(kod).sort(), ['genel_mudur', 'genel_mudur_yardimcisi', 'mudur', 'satin_alma', 'satin_alma_muduru']);
    assert.deepEqual(a.roller.map((r) => kod(r.ad)).sort(), Object.keys(ROL_TABLOSU).filter((k) => ROL_TABLOSU[k] !== HEPSI).sort());
    assert.equal(a.onKodNumarada, true);
    assert.deepEqual(a.eskiAdlar.map((x) => x.ad), ['Malzeme'], 'kuralı olmayan eski ad ayrı durur');
  });

  test('ad değişince numara sırası, sorumlu ve bütçe kalemi sürer; eski talebin kalemi yeni adla bulunur; eski ada dönülür', async () => {
    const t = await acilan('cam', TKM);
    tamam(await kaydet('TKM', { ad: 'ORN Takım', butceKalemi: 'egitim', sorumluKisiId: kisi['alim2']! }));
    const y = await acilan('cam', 'ORN Takım');
    assert.equal(Number(y.no.split('-')[2]), Number(t.no.split('-')[2]) + 1);
    assert.equal((await ac('cam', TKM)).statusCode, 400);
    assert.equal((await ayarlar()).kategoriler.find((x) => x.onKod === 'TKM')?.butceKalemi, 'egitim');
    const { kategoriKalemleriOku } = await import('../sorgular.ts');
    const kalemler = new Map((await ortam.vt.tx((db) => kategoriKalemleriOku(db))).map((x) => [x.ad, x.kalem]));
    assert.deepEqual([kalemler.get(TKM), kalemler.get('ORN Takım')], ['egitim', 'egitim']);
    assert.equal((await kaydet('SRF', { ad: TKM })).statusCode, 400, 'eski ad başka kategoriye verilmez');
    tamam(await kaydet('TKM', { ad: TKM, sorumluKisiId: null }));
    assert.equal((await ayarlar()).kategoriler.find((x) => x.onKod === 'TKM')?.butceKalemi, 'egitim');
  });

  test('eski ayar ekranı listeyi baştan yazsa da kurallar, roller ve sorumlular durur', async () => {
    const once = (await ayarlar()).kategoriler.map(({ butceKalemi: _b, ...x }) => x);
    const a = tamam<AcilisCevabi>(await istek('alim1', 'GET', '/satin-alma-acilis')).ayarlar;
    tamam(await istek('alim1', 'POST', '/satin-alma-ayarlari/kaydet', {
      agirliklar: a.agirliklar, gecerlilikGun: a.gecerlilikGun, enAzTeklif: a.enAzTeklif, fiyatUyariYuzdesi: a.fiyatUyariYuzdesi,
      kurlar: a.kurlar.map((k) => ({ paraBirimi: k.paraBirimi })), kategoriler: a.kategoriler, birimler: [], onayLimitleri: [], talepKategorileri: ['ORN Tek'], surum: a.surum,
    }));
    const s = await ayarlar();
    assert.deepEqual(s.kategoriler.map(({ butceKalemi: _b, ...x }) => x), once);
    assert.deepEqual(s.eskiAdlar.map((x) => x.ad), ['ORN Tek']);
  });

  test('görev: sorumluya düşer, bakan başkası kapatmaz, sorumlu açınca kapanır; sorumlusuz kategoride herkese', async () => {
    tamam(await kaydet('SRF', { sorumluKisiId: kisi['alim2']!, yedekKisiId: kisi['alim3']! }));
    const t = await acilan('depo', SRF);
    assert.deepEqual(await gorevliler(t.id), ['alim2']);
    const sorumlusu = async (kim: string) => tamam<TaleplerimCevabi>(await istek(kim, 'GET', '/satin-alma-taleplerim?sinir=500&kapsam=hepsi')).talepler.find((x) => x.id === t.id)?.satinAlmaSorumlusu;
    assert.deepEqual(await sorumlusu('alim2'), { ad: 'Deneme alim2', benim: true });
    assert.deepEqual(await sorumlusu('cam'), { ad: 'Deneme alim2', benim: false }, 'talebi açmayan da kimin baktığını görür');
    tamam(await istek('alim1', 'POST', `/satin-alma-talepleri/${t.id}/incele`));
    assert.deepEqual(await gorevliler(t.id), ['alim2'], 'başka satın almacının bakması sorumlunun görevini kapatmaz');
    tamam(await istek('alim2', 'POST', `/satin-alma-talepleri/${t.id}/incele`));
    assert.deepEqual(await gorevliler(t.id), []);
    const herkes = await gorevliler((await acilan('cam', TKM)).id);
    for (const k of ['alim1', 'alim2', 'alim3']) assert.ok(herkes.includes(k), `${k} ${herkes.join()}`);
    assert.deepEqual(await gorevliler((await acilan('alim1', TKM)).id), [], 'satın almanın kendi talebi görev olmaz');
    assert.deepEqual(await gorevliler((await acilan('alim1', SRF)).id), ['alim2'], 'sorumlusu başkasıysa ona düşer');
    assert.deepEqual(await gorevliler((await acilan('alim2', SRF)).id), []);
  });

  test('talep onayı açıkken görev onaydan sonra düşer; onaylayan sorumlunun kendisi olsa da', async () => {
    await onayAyari(true);
    try {
      await rolluKisi('onaysorumlu', 'satin_alma_muduru');
      tamam(await kaydet('SRF', { sorumluKisiId: kisi['onaysorumlu']!, yedekKisiId: null }));
      const t = await acilan('depo', SRF);
      assert.equal(t.durum, 'talep_onayda');
      assert.deepEqual(await gorevliler(t.id), []);
      await rolluKisi('planlayan', 'planlama_muduru');
      const planli = tamam<Talep>(await istek('planlayan', 'POST', `/satin-alma-talepleri/${t.id}/talep-onayi`, { surum: t.surum, sonuc: 'onay', notlar: '', asama: 'planlama' }));
      assert.deepEqual([planli.durum, await gorevliler(t.id)], ['talep_onayda', []], '1. onay talebi satın almaya geçirmez');
      tamam(await istek('onaysorumlu', 'POST', `/satin-alma-talepleri/${t.id}/talep-onayi`, { surum: planli.surum, sonuc: 'onay', notlar: '', asama: 'onay' }));
      assert.deepEqual(await gorevliler(t.id), ['onaysorumlu']);
    } finally { await onayAyari(false); }
  });

  test('görev beklerken sorumlunun hesabı kapanırsa yedeğe, o da kapanırsa herkese bir kez geçer', async () => {
    tamam(await kaydet('SRF', { sorumluKisiId: kisi['alim2']!, yedekKisiId: kisi['alim3']! }));
    const t = await acilan('depo', SRF);
    const devret = () => ortam.vt.tx((db) => hatirlatmalariYenile(db));
    await devret();
    assert.deepEqual(await gorevliler(t.id), ['alim2']);
    await ortam.sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [kisi['alim2']]);
    await devret();
    assert.ok((await gorevliler(t.id)).includes('alim3'));
    assert.ok(!(await gorevliler(t.id)).includes('alim1'));
    await ortam.sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [kisi['alim3']]);
    await devret();
    assert.ok((await gorevliler(t.id)).includes('alim1'));
    const sayi = async () => (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_talep_gorevi WHERE talep_id = $1', [t.id]))!.n;
    const once = await sayi();
    await devret();
    assert.equal(await sayi(), once);
    // Yetkisi kapanmış sorumlu duran kategorinin başka alanı yine kaydedilir.
    tamam(await kaydet('SRF', { aciklama: 'ORN açıklama' }));
    await ortam.sahip.sorgu('UPDATE kisi SET aktif = true WHERE id = ANY($1::int[])', [[kisi['alim2'], kisi['alim3']]]);
  });
});
