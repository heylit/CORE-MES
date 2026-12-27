import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { DEGISIKLIK_YONETIMI_ISLEMLERI } from '#paylasilan/islemler/degisiklik-yonetimi.ts';
import { GEREKCEYLE_KAPANIS_IMZASI, IMZA_ANLAMLARI, KAPANIS_ENGELI, KURUL_BIRIMLERI, KURUL_BIRIM_ISLEMLERI } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type {
  DegisiklikListeCevabi, EmirCevabi, EmirListeCevabi, EtkiOnizlemeCevabi, OgeAdaylariCevabi, GorevlerimCevabi, IzlenebilirlikCevabi, KonfigurasyonCevabi, OlayListeCevabi, ParcaAdaylariCevabi, ParcaRevizyonlariCevabi, RaporCevabi,
  KararHedefi, KurulBirimi, SeriListeCevabi, SonUrunlerCevabi, TalepCevabi, TalepListeCevabi,
} from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type { BelgeKapisiGirdisi } from '#paylasilan/yururluk-kapisi.ts';
import type { RollerCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kontrolPlaniCozucusuKaydet, markalamaCozucusuKaydet, ncProgramCozucusuKaydet, olaylar, pfmeaYayinCozucusuKaydet, yayinla } from './servis.ts';
import type { KontrolPlaniYayinlari, MarkalamaSurumu } from './servis.ts';
import { malzemeninDegisiklikleri, sonKonfigurasyon } from './sorgular.ts';
import type { EtkiCozucusu } from './servis.ts';
import { belgeKapisi } from './yururluk/servis.ts';

// Ayarı Durdurur ya da Geçer'ken kapı bu sürümü geçirir mi (4952). Durduran kapı fırlatır.
const kapi = (durdurur: boolean) => async (db: Db, g: Omit<BelgeKapisiGirdisi, 'inenIdler' | 'eskiEtiket' | 'emirsizOnay' | 'degisenler'>): Promise<boolean> => {
  await db.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2::jsonb, $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`,
    [`degisiklik-yonetimi.yururluk-${g.tur.replace('-tanimi', '')}`, JSON.stringify(durdurur ? 'durdur' : 'gec'), g.kisiId]);
  try {
    await belgeKapisi(db, { ...g, inenIdler: [], eskiEtiket: null, emirsizOnay: true, degisenler: () => Promise.resolve([]) });
    return true;
  } catch (h) {
    if (h instanceof UygulamaHatasi && h.kod === 'CAKISMA') return false;
    throw h;
  }
};

const PAROLA = 'dogru-parola-1';
const K = '/degisiklik-yonetimi';
const ETKISIZ = { maliyetEtkisi: 'yok', teslimatEtkisi: 'yok' };

// Aşama 1'de işlemler yalnız yöneticidedir; görevler ayrılığı (DY-3) iki yöneticiyle sınanır. Tek işlemli roller uç başına yetkiyi sınar.
// Defterdeki her operasyona yürürlükteki revizyonda bir adım yazar; fikstür revizyonu doğrudan yürürlükte açtığı için içerik kilidi bu işlemde kapalıdır.
async function rotaAdimlari(sahip: TestVeritabani['sahip'], malzemeNo: number): Promise<void> {
  await sahip.sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
  await sahip.sorgu(
    `INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad, operasyon_id)
     SELECT o.ilk_revizyon_id, o.malzeme_id, o.op_no, o.op_no / 10, (SELECT min(id) FROM istasyonlar_operasyon_tipi), 'ORN adım', o.id
       FROM rota_op_numarasi o WHERE o.malzeme_id = $1`, [malzemeNo]);
  await sahip.sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
}

describe('degisiklik-yonetimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let acan = '';
  let onaylayan = '';
  let acanId = 0;
  let onaylayanId = 0;
  let yoneticiRolu = 0;
  let operator = '';
  const tekIslemli = new Map<Islem, string>();
  let mil = 0;
  let flans = 0;
  let cubuk = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function girisYap(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200, cevap.body);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }
  const yoneticiAc = (kullaniciAdi: string): Promise<number> =>
    vt().tx((db) => yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }));
  async function kisiEkle(kullaniciAdi: string, rolId: number): Promise<string> {
    const id = await yoneticiAc(kullaniciAdi);
    await vt().tx(async (db) => {
      await rolAta(db, acanId, id, rolId);
      await rolAl(db, acanId, id, yoneticiRolu);
    });
    return girisYap(kullaniciAdi);
  }

  const cagir = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown, istekKimligi: string = randomUUID()) =>
    app.inject({
      method: yontem,
      url: `/api${url}`,
      headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: istekKimligi } : {}) },
      ...(payload === undefined ? {} : { payload: payload as object }),
    });
  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const c = await cagir(cerez, yontem, url, payload);
    assert.equal(c.statusCode, 200, `${yontem} ${url}: ${c.body}`);
    return c.json<T>();
  }
  async function kod(cerez: string, url: string, payload: unknown, beklenen: number, ileti?: RegExp): Promise<void> {
    const c = await cagir(cerez, 'POST', url, payload);
    assert.equal(c.statusCode, beklenen, `${url}: ${c.body}`);
    if (ileti) assert.match(c.json<{ mesaj: string }>().mesaj, ileti);
  }

  const haberler = async (tur: string, id: number): Promise<unknown[][]> =>
    (await vt().sorgu<{ kisi_id: number; metin: string; yol: string }>(
      "SELECT kisi_id, metin, yol FROM bildirim_kaydi WHERE tur = $1 AND tekil_anahtar LIKE '%' || $2 ORDER BY id", [`degisiklik-yonetimi.${tur}`, `:${id}`],
    )).map((h) => [h.kisi_id, h.metin, h.yol]);
  const talepAc = (ek: Record<string, unknown> = {}, cerez = acan) =>
    tamam<TalepCevabi>(cerez, 'POST', `${K}/talepler/ac`, { baslik: 'Delik çapı değişikliği', aciliyet: 'normal', malzemeIdleri: [mil], ...ek });
  const cevaplar = { cizim: 'evet', fff: 'evet', proses: null, sure: null };

  // Kurulun birimi, o birimin işlemini taşıyan tek işlemli kişiyle imzalar.
  const kurulImzasi = (id: number, birim: KurulBirimi, ek: Record<string, unknown> = {}) =>
    tamam<TalepCevabi>(tekIslemli.get(KURUL_BIRIM_ISLEMLERI[birim]) ?? '', 'POST', `${K}/talepler/${id}/ccb`, { birim, karar: 'onay', ...ek });
  async function kurulOnayi(id: number): Promise<TalepCevabi> {
    let t: TalepCevabi | null = null;
    for (const birim of KURUL_BIRIMLERI) t = await kurulImzasi(id, birim);
    if (t === null) throw new Error('Kurulun birimi yok');
    return t;
  }

  // Talebi kuruldan geçirip emir açar; D1'de müşteri onayı da kaydedilir.
  async function emreKadar(sinif: 'D1' | 'D2' | 'P1' | 'P2', malzemeIdleri = [mil]): Promise<EmirCevabi> {
    let t = await talepAc({ malzemeIdleri });
    const c = sinif[0] === 'D'
      ? { cizim: 'evet', fff: sinif === 'D1' ? 'evet' : 'hayir', proses: null, sure: null }
      : { cizim: 'hayir', fff: null, proses: sinif === 'P1' ? 'evet' : 'hayir', sure: sinif === 'P2' ? 'hayir' : null };
    t = await tamam(acan, 'POST', `${K}/talepler/${t.id}/siniflandir`, { sinif, aciliyet: 'yuksek', cevaplar: c, surum: t.surum });
    t = await tamam(acan, 'POST', `${K}/talepler/${t.id}/etki-analizi`, { ...ETKISIZ, surum: t.surum });
    t = await kurulOnayi(t.id);
    if (t.durum === 'musteri_onayi_bekliyor') t = await tamam(onaylayan, 'POST', `${K}/talepler/${t.id}/musteri-onayi`, { referans: 'ONAY-1', surum: t.surum });
    return tamam<EmirCevabi>(acan, 'POST', `${K}/talepler/${t.id}/emir-ac`, { surum: t.surum });
  }

  // Emri taslaktan yayına hazır hale getirir.
  async function yayinaHazir(e: EmirCevabi, kalem: Record<string, unknown> = {}): Promise<EmirCevabi> {
    let x = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${e.id}/taslak-ac`, { surum: e.surum });
    const proses = x.sinif === 'P1' || x.sinif === 'P2';
    for (const k of x.kalemler) {
      x = await tamam(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, {
        kalemId: k.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: 41, eskiYeniyeUyar: proses ? null : 'evet',
        yeniEskiyeUyar: proses ? null : 'evet', ozet: 'Ø12 delik Ø12,5 oldu', surum: x.surum, ...kalem,
      });
    }
    return tamam(acan, 'POST', `${K}/emirler/${e.id}/yayina-gonder`, { surum: x.surum });
  }

  before(async () => {
    ortam = await testVeritabaniKur('degisiklik_yonetimi');
    const hepsi = await modulOrnekVerileriniKesfet();
    const gerekli = new Set<string>();
    const ekle = (ad: string): void => {
      const t = hepsi.find((x) => x.modul === ad);
      if (!t || gerekli.has(ad)) return;
      gerekli.add(ad);
      for (const g of t.gerekir) ekle(g);
    };
    ekle('malzemeler');
    await ornekVeriYukle(ortam.vt, hepsi.filter((t) => gerekli.has(t.modul)), { ortam: 'test', bildir: () => undefined });
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    acanId = await yoneticiAc('dy-acan');
    acan = await girisYap('dy-acan');
    onaylayanId = await yoneticiAc('dy-onaylayan');
    onaylayan = await girisYap('dy-onaylayan');
    const roller = (await cagir(acan, 'GET', '/roller')).json<RollerCevabi>().roller;
    yoneticiRolu = roller.find((r) => r.yonetici === true)?.id ?? 0;
    operator = await kisiEkle('dy-operator', roller.find((r) => r.ad === 'Operatör')?.id ?? 0);
    for (const islem of DEGISIKLIK_YONETIMI_ISLEMLERI) {
      const kisa = islem.slice('degisiklik-yonetimi.'.length);
      const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`test_dy_${kisa.replaceAll('-', '_')}`, `Test ${kisa}`]);
      await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol?.id, islem]);
      tekIslemli.set(islem, await kisiEkle(`dy-${kisa}`, rol?.id ?? 0));
    }
    await vt().tx(async (db) => {
      mil = (await ornekMalzemeNo(db, 'mil')) ?? 0;
      flans = (await ornekMalzemeNo(db, 'flans')) ?? 0;
      cubuk = (await ornekMalzemeNo(db, 'cubuk')) ?? 0;
    });
    assert.ok(mil > 0 && flans > 0 && cubuk > 0);
    // DY-25: kalem rota revizyonunu rota modülünde arar. Testin kullandığı sabit kimlikler gerçek (iptal) revizyon olarak yazılır;
    // şema bu teste özeldir, kimlikler çakışmaz.
    const rotaRevizyonlari: [number, number, string][] = [[mil, 5, 'A'], [mil, 21, 'B'], [mil, 41, 'C'], [flans, 900001, 'A'], [flans, 900002, 'B'], [flans, 900003, 'C']];
    for (const [malzemeId, id, harf] of rotaRevizyonlari) {
      await vt().sorgu(
        `INSERT INTO rota_revizyonu (id, malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
         OVERRIDING SYSTEM VALUE VALUES ($1, $2, 'mamul', $3, 'iptal', $4, $4, now())`,
        [id, malzemeId, harf, acanId],
      );
    }
  });

  after(async () => {
    await ortam?.kaldir();
  });

  test('yetki: oturumsuz 401, işlemsiz 403; her komut yalnız kendi işlemiyle geçer; okuma işlemlerden biriyle açılır', async () => {
    const komutlar: [string, Islem][] = [
      ['/talepler/ac', 'degisiklik-yonetimi.talep-ac'], ['/talepler/999999/siniflandir', 'degisiklik-yonetimi.siniflandir'],
      ['/talepler/999999/etki-analizi', 'degisiklik-yonetimi.siniflandir'], 
      ['/talepler/999999/geri-cek', 'degisiklik-yonetimi.talep-ac'], ['/talepler/999999/musteri-onayi', 'degisiklik-yonetimi.musteri-onayi'], ['/talepler/999999/emir-ac', 'degisiklik-yonetimi.emir-ac'],
      ['/emirler/999999/taslak-ac', 'degisiklik-yonetimi.revizyon-hazirla'], ['/emirler/999999/kalem-kaydet', 'degisiklik-yonetimi.revizyon-hazirla'],
      ['/emirler/999999/yayina-gonder', 'degisiklik-yonetimi.revizyon-hazirla'], ['/emirler/999999/geri-gonder', 'degisiklik-yonetimi.yayinla'],
      ['/emirler/999999/yayinla', 'degisiklik-yonetimi.yayinla'], ['/emirler/999999/karar', 'degisiklik-yonetimi.karar-ver'],
      ['/emirler/999999/toplu-karar', 'degisiklik-yonetimi.karar-ver'], ['/emirler/999999/mrb-karar', 'degisiklik-yonetimi.mrb-karar'],
      ['/emirler/999999/fai-onayla', 'degisiklik-yonetimi.fai-onayla'], ['/emirler/999999/kapat', 'degisiklik-yonetimi.kapat'],
    ];
    for (const [yol, islem] of komutlar) {
      const url = `${K}${yol}`;
      assert.equal((await app.inject({ method: 'POST', url: `/api${url}`, payload: {} })).statusCode, 401, url);
      assert.equal((await cagir(operator, 'POST', url, {})).statusCode, 403, `operatör ${url}`);
      for (const [sahip, cerez] of tekIslemli) {
        const durum = (await cagir(cerez, 'POST', url, {})).statusCode;
        if (sahip === islem) assert.notEqual(durum, 403, `${sahip} ${url}`);
        else assert.equal(durum, 403, `${sahip} ${url}`);
      }
    }
    const okumalar = ['/gorevlerim', '/talepler', '/emirler', '/son-urunler', '/seriler', `/konfigurasyon/${mil}`, `/izlenebilirlik?sonUrunMalzemeId=${mil}&seriNo=1`, '/raporlar', '/olaylar'];
    for (const yol of okumalar) {
      assert.equal((await app.inject({ method: 'GET', url: `/api${K}${yol}` })).statusCode, 401, yol);
      assert.equal((await cagir(operator, 'GET', `${K}${yol}`)).statusCode, 403, `operatör ${yol}`);
      for (const [islem, cerez] of tekIslemli) assert.equal((await cagir(cerez, 'GET', `${K}${yol}`)).statusCode, 200, `${islem} ${yol}`);
    }
    // Parça adayları yalnız talep açana.
    assert.equal((await cagir(tekIslemli.get('degisiklik-yonetimi.talep-ac') ?? '', 'GET', `${K}/parca-adaylari`)).statusCode, 200);
    assert.equal((await cagir(tekIslemli.get('degisiklik-yonetimi.kapat') ?? '', 'GET', `${K}/parca-adaylari`)).statusCode, 403);
  });

  test('DY-20: talep yalnız aktif mamul ya da yarı mamul kartına açılır; kişi ve zaman sunucudan; aynı istek kimliği ikinci talep açmaz', async () => {
    await kod(acan, `${K}/talepler/ac`, { baslik: 'x', aciliyet: 'normal', malzemeIdleri: [cubuk] }, 400, /mamul/);
    await kod(acan, `${K}/talepler/ac`, { baslik: 'x', aciliyet: 'normal', malzemeIdleri: [2147480000] }, 400, /bulunamadı/);
    await kod(acan, `${K}/talepler/ac`, { baslik: 'x', aciliyet: 'normal', malzemeIdleri: [] }, 400);
    const t = await talepAc({ malzemeIdleri: [mil, flans], onSinif: 'D2', aciklama: '  ' });
    assert.equal(t.durum, 'gonderildi');
    assert.equal(t.acan.kisiId, acanId);
    assert.equal(t.aciklama, null);
    assert.deepEqual(t.malzemeler.map((m) => m.malzemeId), [mil, flans]);
    assert.ok(t.malzemeler.every((m) => m.kod !== null && m.cizimRevizyonu === null));
    assert.equal(t.gecmis[0]?.olay, 'talep_gonderildi');
    const kimlik = randomUUID();
    const govde = { baslik: 'Tekrar', aciliyet: 'acil', malzemeIdleri: [mil] };
    const ilk = await cagir(acan, 'POST', `${K}/talepler/ac`, govde, kimlik);
    const ikinci = await cagir(acan, 'POST', `${K}/talepler/ac`, govde, kimlik);
    assert.equal(ilk.statusCode, 200);
    assert.equal(ikinci.json<TalepCevabi>().id, ilk.json<TalepCevabi>().id);
    assert.equal((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM degisiklik_yonetimi_talep WHERE baslik = 'Tekrar'"))?.n, 1);
  });

  test('DY-1, DY-2: sınıflandırma; süre değişikliği talep sayılmaz; adım sırası ve eski sürüm', async () => {
    const t = await talepAc();
    await kod(acan, `${K}/talepler/${t.id}/etki-analizi`, { ...ETKISIZ, surum: t.surum }, 409, /aşamada/);
    await kod(acan, `${K}/talepler/${t.id}/siniflandir`, {
      sinif: 'P2', aciliyet: 'normal', cevaplar: { cizim: 'hayir', fff: null, proses: 'hayir', sure: 'evet' }, surum: t.surum,
    }, 400, /planlama parametresi/);
    // Cevaplar D1 önerirken başka sınıf gerekçesiz seçilemez; gerekçeyle seçilir ve geçmişe öneriyle yazılır.
    await kod(acan, `${K}/talepler/${t.id}/siniflandir`, { sinif: 'P1', aciliyet: 'acil', cevaplar, surum: t.surum }, 400, /farklı sınıf/);
    await kod(acan, `${K}/talepler/${t.id}/siniflandir`, { sinif: 'P1', aciliyet: 'acil', cevaplar, not: '  ', surum: t.surum }, 400, /farklı sınıf/);
    const s = await tamam<TalepCevabi>(acan, 'POST', `${K}/talepler/${t.id}/siniflandir`, { sinif: 'D1', aciliyet: 'acil', cevaplar, not: 'Müşteri isteği', surum: t.surum });
    assert.deepEqual([s.durum, s.sinif, s.aciliyet, s.surum], ['analizde', 'D1', 'acil', t.surum + 1]);
    assert.equal(s.gecmis.at(-1)?.aciklama, 'Müşteri isteği');
    assert.doesNotMatch(s.gecmis.at(-1)?.ozet ?? '', /yerine/);
    const f = await talepAc();
    const fs = await tamam<TalepCevabi>(acan, 'POST', `${K}/talepler/${f.id}/siniflandir`, { sinif: 'D2', aciliyet: 'normal', cevaplar, not: 'Uyum bozulmuyor', surum: f.surum });
    assert.equal(fs.sinif, 'D2');
    assert.match(fs.gecmis.at(-1)?.ozet ?? '', /önerilen D1 Tasarım, Sınıf I yerine/);
    await kod(acan, `${K}/talepler/${t.id}/siniflandir`, { sinif: 'D1', aciliyet: 'acil', cevaplar, surum: t.surum }, 409);
    // DY-34: maliyet ve teslimat etkisi seçilmeden, etkisi olan da açıklamasız gönderilemez.
    const etkiUcu = `${K}/talepler/${t.id}/etki-analizi`;
    await kod(acan, etkiUcu, { surum: s.surum }, 400);
    await kod(acan, etkiUcu, { maliyetEtkisi: 'var', teslimatEtkisi: 'yok', aciklama: ' ', surum: s.surum }, 400, /açıkla/i);
    const e = await tamam<TalepCevabi>(acan, 'POST', etkiUcu, { maliyetEtkisi: 'var', teslimatEtkisi: 'bilinmiyor', aciklama: 'Yeni takım gerekir', surum: s.surum });
    assert.equal(e.durum, 'ccb_bekliyor');
    assert.equal(e.etki?.fai, 'tam_ve_kismi');
    assert.deepEqual([e.etki?.emirler, e.etki?.musteriOnayiGerekir, e.etki?.maliyetEtkisi, e.etki?.teslimatEtkisi, e.etki?.etkiNotu], [[], null, 'var', 'bilinmiyor', 'Yeni takım gerekir']);
    assert.match(e.gecmis.at(-1)?.ozet ?? '', /^Etki analizi: 0 açık üretim emri.*Maliyet etkisi var, teslimat etkisi bilinmiyor\.$/);
    await kod(acan, `${K}/talepler/${t.id}/emir-ac`, { surum: e.surum }, 409);
  });

  test('DY-3, DY-5: açan kendi talebine CCB veremez; D1 onayı müşteri onayına gider; ret talebi kapatır', async () => {
    let t = await talepAc();
    t = await tamam(acan, 'POST', `${K}/talepler/${t.id}/siniflandir`, { sinif: 'D1', aciliyet: 'normal', cevaplar, surum: t.surum });
    t = await tamam(acan, 'POST', `${K}/talepler/${t.id}/etki-analizi`, { ...ETKISIZ, surum: t.surum });
    await kod(acan, `${K}/talepler/${t.id}/ccb`, { birim: 'kalite', karar: 'onay' }, 403, /Görevler ayrılığı/);
    const onay = await kurulOnayi(t.id);
    assert.equal(onay.durum, 'musteri_onayi_bekliyor');
    assert.deepEqual(await haberler('talep-onaylandi', t.id), [], '5046: müşteri onayı beklerken ara haber yok');
    const imzali = onay.gecmis.at(-1);
    assert.deepEqual([imzali?.olay, imzali?.imzaAnlami], ['ccb_onay', null]);
    assert.equal(onay.gecmis.filter((x) => x.olay === 'ccb_birim_onayi' && x.imzaAnlami === IMZA_ANLAMLARI.ccb_birim_onayi).length, 4);
    await kod(onaylayan, `${K}/talepler/${t.id}/musteri-onayi`, { referans: ' ', surum: onay.surum }, 400);
    const m = await tamam<TalepCevabi>(onaylayan, 'POST', `${K}/talepler/${t.id}/musteri-onayi`, { referans: 'MUS-77', surum: onay.surum });
    assert.deepEqual([m.durum, m.musteriReferansi], ['onaylandi', 'MUS-77']);
    assert.deepEqual(await haberler('talep-onaylandi', t.id), [[acanId, 'Delik çapı değişikliği', `/degisiklik-yonetimi/degisiklikler/talepler/${t.id}`]]);

    let p = await talepAc();
    p = await tamam(acan, 'POST', `${K}/talepler/${p.id}/siniflandir`, { sinif: 'P2', aciliyet: 'normal', cevaplar: { cizim: 'hayir', fff: null, proses: 'hayir', sure: 'hayir' }, surum: p.surum });
    p = await tamam(acan, 'POST', `${K}/talepler/${p.id}/etki-analizi`, { ...ETKISIZ, surum: p.surum });
    const kaliteci = tekIslemli.get(KURUL_BIRIM_ISLEMLERI.kalite) ?? '';
    await kod(kaliteci, `${K}/talepler/${p.id}/ccb`, { birim: 'kalite', karar: 'ret' }, 400, /Ret gerekçesini/);
    await kod(kaliteci, `${K}/talepler/${p.id}/ccb`, { birim: 'kalite', karar: 'ret', aciklama: '  ' }, 400, /Ret gerekçesini/);
    const ret = await kurulImzasi(p.id, 'kalite', { karar: 'ret', aciklama: 'Gerek yok' });
    assert.equal(ret.durum, 'reddedildi');
    assert.deepEqual(await haberler('talep-reddedildi', p.id), [[acanId, 'Delik çapı değişikliği · Neden: Gerek yok', `/degisiklik-yonetimi/degisiklikler/talepler/${p.id}`]]);
    assert.equal(ret.gecmis.at(-1)?.imzaAnlami, IMZA_ANLAMLARI.ccb_ret);
    const retOlayi = await tamam<OlayListeCevabi>(acan, 'GET', `${K}/olaylar?tur=talep_reddedildi&ara=${ret.no}`);
    assert.deepEqual(retOlayi.satirlar.map((o) => [o.kayitNo, o.alanlar.gerekce]), [[ret.no, 'Gerek yok']]);
    await kod(acan, `${K}/talepler/${p.id}/emir-ac`, { surum: ret.surum }, 409);
    // DY-26: yalnız açan, CCB kararından önce ve gerekçeyle geri çeker; geri çekilen talep kapanır, olay günlüğüne düşer.
    await kod(acan, `${K}/talepler/${p.id}/geri-cek`, { aciklama: 'Vazgeçildi', surum: ret.surum }, 409, /geri çekilemez/);
    let g = await talepAc();
    await kod(acan, `${K}/talepler/${g.id}/geri-cek`, { surum: g.surum }, 400);
    await kod(acan, `${K}/talepler/${g.id}/geri-cek`, { aciklama: '  ', surum: g.surum }, 400, /gerekçesini/);
    await kod(onaylayan, `${K}/talepler/${g.id}/geri-cek`, { aciklama: 'Başkası', surum: g.surum }, 403, /yalnız açan/);
    await kod(acan, `${K}/talepler/${g.id}/geri-cek`, { aciklama: 'Eski sürüm', surum: g.surum + 1 }, 409);
    g = await tamam(acan, 'POST', `${K}/talepler/${g.id}/siniflandir`, { sinif: 'D1', aciliyet: 'normal', cevaplar, surum: g.surum });
    const geri = await tamam<TalepCevabi>(acan, 'POST', `${K}/talepler/${g.id}/geri-cek`, { aciklama: 'Yanlış parça seçildi', surum: g.surum });
    assert.equal(geri.durum, 'geri_cekildi');
    assert.deepEqual([geri.gecmis.at(-1)?.olay, geri.gecmis.at(-1)?.aciklama, geri.gecmis.at(-1)?.imzaAnlami], ['geri_cekildi', 'Yanlış parça seçildi', null]);
    const geriOlayi = await tamam<OlayListeCevabi>(acan, 'GET', `${K}/olaylar?tur=talep_geri_cekildi&ara=${geri.no}`);
    assert.deepEqual(geriOlayi.satirlar.map((o) => [o.kayitNo, o.alanlar.gerekce]), [[geri.no, 'Yanlış parça seçildi']]);
    await kod(acan, `${K}/talepler/${g.id}/etki-analizi`, { ...ETKISIZ, surum: geri.surum }, 409);
    assert.ok(!(await tamam<TalepListeCevabi>(acan, 'GET', `${K}/talepler`)).satirlar.some((s) => s.id === g.id));
    assert.ok((await tamam<TalepListeCevabi>(acan, 'GET', `${K}/talepler?kapsam=kapali`)).satirlar.some((s) => s.id === g.id));
    // D2 onayı doğrudan onaylanır.
    let d2 = await talepAc();
    d2 = await tamam(acan, 'POST', `${K}/talepler/${d2.id}/siniflandir`, { sinif: 'D2', aciliyet: 'normal', cevaplar: { ...cevaplar, fff: 'hayir' }, surum: d2.surum });
    d2 = await tamam(acan, 'POST', `${K}/talepler/${d2.id}/etki-analizi`, { ...ETKISIZ, surum: d2.surum });
    assert.equal((await kurulOnayi(d2.id)).durum, 'onaylandi');
    assert.equal((await haberler('talep-onaylandi', d2.id)).length, 1);
  });

  test('D1 akışı: emir, taslak, DY-6/DY-7 yayın denetimi, geri gönderme, yayın, DY-8 ilk parça, DY-14 ilerleme, DY-15 kapanış', async () => {
    const e = await emreKadar('D1', [mil, flans]);
    assert.deepEqual([e.durum, e.kalemler.length, e.musteriReferansi, e.koordinator.kisiId], ['acik', 2, 'ONAY-1', acanId]);
    const t = await tamam<TalepCevabi>(acan, 'GET', `${K}/talepler/${e.talep?.id ?? 0}`);
    assert.deepEqual([t.durum, t.emirId], ['emir_acildi', e.id]);
    await kod(acan, `${K}/emirler/${e.id}/yayina-gonder`, { surum: e.surum }, 409);
    let x = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${e.id}/taslak-ac`, { surum: e.surum });
    const [k1, k2] = x.kalemler;
    assert.ok(k1 && k2);
    x = await tamam(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, {
      kalemId: k1.id, yeniCizimRevizyonuId: 11, yeniRotaRevizyonuId: 21, eskiYeniyeUyar: 'hayir', yeniEskiyeUyar: 'evet', ozet: 'Yeni flanş deseni', surum: x.surum,
    });
    assert.equal(x.kalemler[0]?.yeniParcaNoGerekir, true);
    assert.deepEqual(x.kalemler[0]?.yeniRotaRevizyonu, { id: 21, etiket: 'B' });
    x = await tamam(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, {
      kalemId: k2.id, yeniCizimRevizyonuId: 12, yeniRotaRevizyonuId: null, eskiYeniyeUyar: 'evet', yeniEskiyeUyar: 'evet', ozet: 'Pah eklendi', surum: x.surum,
    });
    // DY-25: olmayan rota revizyonu ve başka parçanın revizyonu reddedilir.
    await kod(acan, `${K}/emirler/${e.id}/kalem-kaydet`, {
      kalemId: k1.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: 2147480000, eskiYeniyeUyar: 'evet', yeniEskiyeUyar: 'evet', surum: x.surum,
    }, 400, /Rota revizyonu bulunamadı/);
    await kod(acan, `${K}/emirler/${e.id}/kalem-kaydet`, {
      kalemId: k1.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: 900001, eskiYeniyeUyar: 'evet', yeniEskiyeUyar: 'evet', surum: x.surum,
    }, 400, /parçasına ait değil/);
    await kod(acan, `${K}/emirler/${e.id}/kalem-kaydet`, { kalemId: 2147480000, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: null, eskiYeniyeUyar: null, yeniEskiyeUyar: null, surum: x.surum }, 404);
    await kod(acan, `${K}/emirler/${e.id}/yayina-gonder`, { surum: x.surum }, 400, /yeni parça numarası/);
    x = await tamam(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, {
      kalemId: k1.id, yeniCizimRevizyonuId: 11, yeniRotaRevizyonuId: 21, eskiYeniyeUyar: 'hayir', yeniEskiyeUyar: 'evet', yeniParcaNo: 'YENI-PARCA-1',
      yeniParcaAdi: 'Yeni flanş', ozet: 'Yeni flanş deseni', surum: x.surum,
    });
    x = await tamam(acan, 'POST', `${K}/emirler/${e.id}/yayina-gonder`, { surum: x.surum });
    assert.equal(x.durum, 'yayina_hazir');
    await kod(onaylayan, `${K}/emirler/${e.id}/geri-gonder`, { aciklama: ' ', surum: x.surum }, 400);
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/geri-gonder`, { aciklama: 'Özet eksik', surum: x.surum });
    const [geriHaberi] = await haberler('emir-geri-gonderildi', e.id);
    assert.deepEqual([geriHaberi?.[0], geriHaberi?.[2]], [acanId, `/degisiklik-yonetimi/degisiklikler/emirler/${e.id}`]);
    assert.match(String(geriHaberi?.[1]), /Neden: Özet eksik$/);
    assert.equal(x.durum, 'revizyon_hazirlaniyor');
    // 5046: yayının sonucu ilk değil, son gönderene gider.
    x = await tamam(tekIslemli.get('degisiklik-yonetimi.revizyon-hazirla') ?? '', 'POST', `${K}/emirler/${e.id}/yayina-gonder`, { surum: x.surum });
    await kod(onaylayan, `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'seri', sonUrunMalzemeId: 2147480000, ilkSeri: 120 }, surum: x.surum }, 400, /Son ürün/);
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'seri', sonUrunMalzemeId: mil, ilkSeri: 120 }, surum: x.surum });
    // Etki kaynağı bağlı (1644); bu parçanın açık emri ve stoğu yok: karar yok, kararlar koşulu tamam, ilk parça şartları bekler.
    assert.equal(x.durum, 'uygulamada');
    assert.deepEqual((await haberler('emir-yayinlandi', e.id)).map((h) => h[0]), [x.gecmis.findLast((g) => g.olay === 'yayina_gonderildi')?.kisiId]);
    assert.notEqual(x.gecmis.findLast((g) => g.olay === 'yayina_gonderildi')?.kisiId, acanId);
    assert.deepEqual(x.gecerlilik?.tur === 'seri' ? [x.gecerlilik.sonUrun.malzemeId, x.gecerlilik.ilkSeri] : null, [mil, 120]);
    assert.deepEqual(x.fai.map((f) => [f.kalemId, f.tur, f.durum, f.kanitVar]), [[k1.id, 'tam', 'bekliyor', false], [k2.id, 'kismi', 'bekliyor', false]]);
    assert.equal(x.kararlar.length, 0);
    assert.equal(x.kapanisKosullari.find((k) => k.kosul === 'kararlar')?.durum, 'tamam');
    assert.equal(x.kapanisKosullari.find((k) => k.kosul === 'fai')?.durum, 'eksik');
    assert.equal(x.gecmis.find((g) => g.olay === 'yayinlandi')?.imzaAnlami, IMZA_ANLAMLARI.yayinlandi);
    await kod(onaylayan, `${K}/emirler/${e.id}/kapat`, { surum: x.surum }, 409);
    const [f1, f2] = x.fai;
    assert.ok(f1 && f2);
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/fai-onayla`, { faiId: f1.id, surum: x.surum });
    await kod(onaylayan, `${K}/emirler/${e.id}/fai-onayla`, { faiId: f1.id, surum: x.surum }, 409, /zaten onaylı/);
    assert.equal(x.durum, 'uygulamada');
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/fai-onayla`, { faiId: f2.id, surum: x.surum });
    assert.equal(x.durum, 'dogrulama');
    assert.equal(x.fai[1]?.onaylayan?.kisiId, onaylayanId);
    // K16 a: kanıtı olmayan koşul kapanışı engeller; emir doğrulamada kalır, imza atılmaz.
    assert.deepEqual(x.kapanisKosullari.find((k) => k.kosul === 'uyumsuz_seri'), { kosul: 'uyumsuz_seri', durum: 'tamam', ayrinti: null });
    assert.deepEqual(x.kapanisKosullari.find((k) => k.kosul === 'yeni_revizyonla_uretim'),
      { kosul: 'yeni_revizyonla_uretim', durum: 'eksik', ayrinti: '120 ve sonrası seri yeni revizyonla henüz markalanmadı.' });
    await kod(onaylayan, `${K}/emirler/${e.id}/kapat`, { aciklama: 'Doğrulandı', surum: x.surum }, 409, new RegExp(KAPANIS_ENGELI.slice(0, 30)));
    x = await tamam(onaylayan, 'GET', `${K}/emirler/${e.id}`);
    assert.equal(x.durum, 'dogrulama');
    assert.equal(x.kapanis, null);
    assert.match(x.gecmis.find((g) => g.olay === 'yayinlandi')?.ozet ?? '', /^Değişiklik yayınlandı\. Geçerlilik: .*\. Bildirim ECN-/);
    assert.deepEqual(x.gecmis.map((g) => g.olay), [
      'emir_acildi', 'taslak_acildi', 'kalem_kaydedildi', 'kalem_kaydedildi', 'kalem_kaydedildi', 'yayina_gonderildi', 'geri_gonderildi',
      'yayina_gonderildi', 'yayinlandi', 'fai_onaylandi', 'fai_onaylandi', 'fai_tamam',
    ]);
    // Kapanış akışı 4944 testinde; burada listeler ve raporlar için kapanmış hâl doğrudan yazılır.
    await vt().sorgu(`UPDATE degisiklik_yonetimi_emir SET durum = 'kapandi', kapanis = current_date, surum = surum + 1 WHERE id = $1`, [e.id]);
    const olaylar = await tamam<OlayListeCevabi>(acan, 'GET', `${K}/olaylar?ilgili=rota`);
    assert.ok(olaylar.satirlar.some((o) => o.kayitNo === x.no && o.tur === 'revizyon_yayinlandi' && o.alanlar.yeniParcaNo === 'YENI-PARCA-1'));
    // 1175 a: arama kayıt numarasında ve veri alanlarının değerlerinde; joker karakter düz metindir.
    const noIle = await tamam<OlayListeCevabi>(acan, 'GET', `${K}/olaylar?ara=${x.no}`);
    // 4814: yalnız zaman, iki yönde.
    const zamanla = async (yon: string) => (await tamam<OlayListeCevabi>(acan, 'GET', `${K}/olaylar?ara=${x.no}&sirala=zaman&yon=${yon}`)).satirlar.map((o) => o.id);
    assert.deepEqual(await zamanla('azalan'), noIle.satirlar.map((o) => o.id));
    assert.deepEqual(await zamanla('artan'), noIle.satirlar.map((o) => o.id).reverse());
    assert.ok(noIle.satirlar.length > 1);
    assert.ok(noIle.satirlar.length > 0 && noIle.satirlar.every((o) => o.kayitNo === x.no));
    const alanIle = await tamam<OlayListeCevabi>(acan, 'GET', `${K}/olaylar?ara=yeni-parca-1`);
    assert.ok(alanIle.satirlar.some((o) => o.kayitNo === x.no && o.tur === 'revizyon_yayinlandi'));
    assert.equal((await tamam<OlayListeCevabi>(acan, 'GET', `${K}/olaylar?ara=%25`)).toplam, 0);
  });

  test('P2 akışı: ilk parça şartı yok, yayında doğrulamaya geçer; proseste yeni parça numarası verilmez', async () => {
    const e = await emreKadar('P2');
    const x0 = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${e.id}/taslak-ac`, { surum: e.surum });
    await kod(acan, `${K}/emirler/${e.id}/kalem-kaydet`, {
      kalemId: x0.kalemler[0]?.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: 5, eskiYeniyeUyar: null, yeniEskiyeUyar: null, yeniParcaNo: 'X', surum: x0.surum,
    }, 400, /Proses/);
    let x = x0;
    x = await tamam(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, {
      kalemId: x.kalemler[0]?.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: 5, eskiYeniyeUyar: null, yeniEskiyeUyar: null, ozet: 'Kesme parametresi', surum: x.surum,
    });
    x = await tamam(acan, 'POST', `${K}/emirler/${e.id}/yayina-gonder`, { surum: x.surum });
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tarih', tarih: '2026-12-01' }, surum: x.surum });
    assert.deepEqual([x.durum, x.fai.length], ['dogrulama', 0]);
    assert.deepEqual(x.gecerlilik, { tur: 'tarih', tarih: '2026-12-01' });
  });

  test('3832: yayın ECN açar; bölüm kendi işlemiyle önce okudum sonra uyguladım der; teyit geri alınmaz; eksik teyit kapanışı tutar', async () => {
    const kalite = tekIslemli.get('degisiklik-yonetimi.ecn-teyit-kalite') ?? '';
    const takimhane = tekIslemli.get('degisiklik-yonetimi.ecn-teyit-takimhane') ?? '';
    const uretim = tekIslemli.get('degisiklik-yonetimi.ecn-teyit-uretim') ?? '';
    let x = await yayinaHazir(await emreKadar('P2'));
    assert.deepEqual([x.ecn, x.ecnOnerisi], [null, ['uretim']]);
    assert.equal(x.kapanisKosullari.find((k) => k.kosul === 'ecn')?.durum, 'bilinmiyor');
    await kod(kalite, `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'kalite', adim: 'okudum' }, 409, /yayından sonra/);
    await kod(onaylayan, `${K}/emirler/${x.id}/yayinla`, { gecerlilik: { tur: 'tum' }, ecnBolumleri: [], surum: x.surum }, 400);
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${x.id}/yayinla`, { gecerlilik: { tur: 'tum' }, ecnBolumleri: ['takimhane', 'kalite'], surum: x.surum });
    assert.equal(x.ecn?.no, x.no.replace('ECO-', 'ECN-'));
    assert.deepEqual(x.ecn?.teyitler.map((t) => [t.bolum, t.hal, t.okuyan, t.uygulayan]), [['kalite', 'bekliyor', null, null], ['takimhane', 'bekliyor', null, null]]);
    assert.deepEqual(x.kapanisKosullari.find((k) => k.kosul === 'ecn'), { kosul: 'ecn', durum: 'eksik', ayrinti: '2 bölüm uygulamayı teyit etmedi.' });
    assert.match(x.gecmis.find((g) => g.olay === 'yayinlandi')?.ozet ?? '', /ECN-\d+: Kalite, Takımhane$/);
    // DY-29: yeni revizyonla üretim henüz olabilir; ECN ile birlikte de aşılmaz. Gerekçesiz aşma isteği 400.
    assert.deepEqual([x.durum, (await tamam<EmirCevabi>(acan, 'GET', `${K}/emirler/${x.id}`)).gerekceyleKapanir], ['dogrulama', false]);
    await kod(acan, `${K}/emirler/${x.id}/kapat`, { gerekceyle: true, surum: x.surum }, 400, /gerekçe/);
    await kod(acan, `${K}/emirler/${x.id}/kapat`, { gerekceyle: true, aciklama: 'Bölümler toplantıda bilgilendirildi', surum: x.surum }, 409, new RegExp(KAPANIS_ENGELI.slice(0, 30)));
    const ilkSurum = x.surum;
    // Yetki bölümün işlemidir: başka bölümün işlemi, işlemsiz kişi ve listede olmayan bölüm geçmez.
    await kod(operator, `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'kalite', adim: 'okudum' }, 403);
    await kod(uretim, `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'kalite', adim: 'okudum' }, 403);
    await kod(tekIslemli.get('degisiklik-yonetimi.kapat') ?? '', `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'kalite', adim: 'okudum' }, 403);
    await kod(uretim, `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'uretim', adim: 'okudum' }, 404, /Üretim/);
    await kod(kalite, `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'kalite', adim: 'uyguladim' }, 409, /Önce okudum/);
    // Görevlerim: bölümün işi kendi işlemini taşıyana düşer.
    const gorev = await tamam<GorevlerimCevabi>(takimhane, 'GET', `${K}/gorevlerim`);
    assert.deepEqual(gorev.gorevler.filter((g) => g.id === x.id).map((g) => [g.adim, g.islem]), [['Bildirim, Takımhane: okudum de', 'degisiklik-yonetimi.ecn-teyit-takimhane']]);
    x = await tamam(kalite, 'POST', `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'kalite', adim: 'okudum', aciklama: 'Plan s6 dağıtıldı' });
    assert.ok(x.surum > ilkSurum, 'teyit emrin sürümünü artırır');
    const kt = x.ecn?.teyitler[0];
    assert.deepEqual([kt?.hal, kt?.uygulayan, kt?.aciklama], ['okundu', null, 'Plan s6 dağıtıldı']);
    assert.ok(kt?.okuyan !== null && kt?.okuyan !== undefined && kt.okuyan.kisiId > 0);
    await kod(kalite, `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'kalite', adim: 'okudum' }, 409, /zaten/);
    assert.deepEqual((await tamam<GorevlerimCevabi>(kalite, 'GET', `${K}/gorevlerim`)).gorevler.filter((g) => g.id === x.id).map((g) => g.adim), ['Bildirim, Kalite: uyguladım de']);
    x = await tamam(kalite, 'POST', `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'kalite', adim: 'uyguladim', aciklama: 'Ölçümde kullanılıyor' });
    assert.equal(x.ecn?.teyitler[0]?.aciklama, 'Plan s6 dağıtıldı / Ölçümde kullanılıyor', 'okuma notu ezilmez');
    await kod(kalite, `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'kalite', adim: 'uyguladim' }, 409, /zaten/);
    x = await tamam(takimhane, 'POST', `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'takimhane', adim: 'okudum' });
    assert.equal(x.kapanisKosullari.find((k) => k.kosul === 'ecn')?.ayrinti, '1 bölüm uygulamayı teyit etmedi.');
    x = await tamam(takimhane, 'POST', `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'takimhane', adim: 'uyguladim' });
    assert.deepEqual(x.ecn?.teyitler.map((t) => t.hal), ['uygulandi', 'uygulandi']);
    assert.deepEqual(x.kapanisKosullari.find((k) => k.kosul === 'ecn'), { kosul: 'ecn', durum: 'tamam', ayrinti: null });
    assert.deepEqual(x.gecmis.filter((g) => g.olay.startsWith('ecn_')).map((g) => [g.olay, g.ozet]), [
      ['ecn_okundu', `${x.ecn?.no ?? ''}: Kalite okudu`], ['ecn_uygulandi', `${x.ecn?.no ?? ''}: Kalite uyguladı`],
      ['ecn_okundu', `${x.ecn?.no ?? ''}: Takımhane okudu`], ['ecn_uygulandi', `${x.ecn?.no ?? ''}: Takımhane uyguladı`],
    ]);
    assert.equal((await tamam<GorevlerimCevabi>(takimhane, 'GET', `${K}/gorevlerim`)).gorevler.some((g) => g.id === x.id), false);
    const konfig = await tamam<KonfigurasyonCevabi>(acan, 'GET', `${K}/konfigurasyon/${mil}`);
    assert.deepEqual(konfig.revizyonGecmisi.find((g) => g.emirId === x.id)?.ecn, { uygulandi: 2, toplam: 2 });
    // Seçilmeyen yayında bölümler öğelerden önerilir (rota: üretim).
    let y = await yayinaHazir(await emreKadar('P2'));
    y = await tamam(onaylayan, 'POST', `${K}/emirler/${y.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: y.surum });
    assert.deepEqual(y.ecn?.teyitler.map((t) => t.bolum), ['uretim']);
    // Teyit geri alınmaz ve sırası atlanamaz: kısıt servisten bağımsız tutar.
    await assert.rejects(vt().sorgu(`UPDATE degisiklik_yonetimi_ecn_teyidi SET uygulayan_kisi_id = $2, uygulandi = now() WHERE emir_id = $1`, [y.id, acanId]), /once_okuma/);
    await assert.rejects(vt().sorgu(`UPDATE degisiklik_yonetimi_ecn_teyidi SET okundu = now() WHERE emir_id = $1`, [y.id]), /okuma_butun/);
    await assert.rejects(vt().sorgu(`INSERT INTO degisiklik_yonetimi_ecn_teyidi (emir_id, bolum) VALUES ($1, 'uretim')`, [y.id]), /ecn_teyidi_tek/);
    await assert.rejects(vt().sorgu(`INSERT INTO degisiklik_yonetimi_ecn_teyidi (emir_id, bolum) VALUES ($1, 'muhasebe')`, [y.id]), /bolum_degeri/);
  });

  test('3856: yayın her ECN bölümüne görev bildirimi açar; bölüm uyguladım deyince ve ECO kapanınca kapanır', async () => {
    await vt().tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    const kisiId = async (kullaniciAdi: string): Promise<number> =>
      (await vt().tek<{ id: number }>('SELECT id FROM kisi WHERE kullanici_adi = $1', [kullaniciAdi]))?.id ?? 0;
    const acik = async (emirId: number): Promise<{ tur: string; kisiId: number; baslik: string; yol: string | null }[]> =>
      vt().sorgu<{ tur: string; kisiId: number; baslik: string; yol: string | null }>(
        `SELECT tur, kisi_id AS "kisiId", baslik, yol FROM bildirim_kaydi
          WHERE tur LIKE 'degisiklik-yonetimi.ecn-%' AND tekil_anahtar = tur || ':' || $1 AND yapildi IS NULL ORDER BY tur, kisi_id`, [String(emirId)]);
    const kalite = tekIslemli.get('degisiklik-yonetimi.ecn-teyit-kalite') ?? '';
    const takimhane = tekIslemli.get('degisiklik-yonetimi.ecn-teyit-takimhane') ?? '';
    const [kaliteId, takimhaneId, uretimId] = [await kisiId('dy-ecn-teyit-kalite'), await kisiId('dy-ecn-teyit-takimhane'), await kisiId('dy-ecn-teyit-uretim')];
    let x = await yayinaHazir(await emreKadar('P2'));
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${x.id}/yayinla`, { gecerlilik: { tur: 'tum' }, ecnBolumleri: ['takimhane', 'kalite'], surum: x.surum });
    const ilk = await acik(x.id);
    // Alıcı yalnız bölümün işlemini taşıyandır (yönetici de taşır); yayınlayan almaz; seçilmeyen bölüm (üretim) almaz.
    assert.ok(ilk.some((b) => b.tur === 'degisiklik-yonetimi.ecn-kalite' && b.kisiId === kaliteId));
    assert.ok(ilk.some((b) => b.tur === 'degisiklik-yonetimi.ecn-takimhane' && b.kisiId === takimhaneId));
    assert.equal(ilk.some((b) => b.kisiId === uretimId), false, 'seçilmeyen bölüm almaz');
    assert.equal(ilk.some((b) => b.tur === 'degisiklik-yonetimi.ecn-kalite' && b.kisiId === takimhaneId), false, 'başka bölümün işi düşmez');
    assert.equal(ilk.some((b) => b.kisiId === onaylayanId), false, 'yayınlayan almaz');
    const kb = ilk.find((b) => b.kisiId === kaliteId);
    assert.deepEqual([kb?.baslik, kb?.yol], [`${x.ecn?.no ?? ''}: ${x.baslik}`, `/degisiklik-yonetimi/degisiklikler/emirler/${String(x.id)}?sekme=ecn`]);
    // Okudum görevi kapatmaz; uyguladım yalnız o bölümünkini bütün alıcılarda kapatır.
    x = await tamam(kalite, 'POST', `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'kalite', adim: 'okudum' });
    assert.ok((await acik(x.id)).some((b) => b.kisiId === kaliteId));
    x = await tamam(kalite, 'POST', `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'kalite', adim: 'uyguladim' });
    const sonra = await acik(x.id);
    assert.equal(sonra.some((b) => b.tur === 'degisiklik-yonetimi.ecn-kalite'), false);
    assert.ok(sonra.some((b) => b.tur === 'degisiklik-yonetimi.ecn-takimhane' && b.kisiId === takimhaneId));
    x = await tamam(takimhane, 'POST', `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'takimhane', adim: 'okudum' });
    x = await tamam(takimhane, 'POST', `${K}/emirler/${x.id}/ecn-teyit`, { bolum: 'takimhane', adim: 'uyguladim' });
    assert.deepEqual(await acik(x.id), []);
    // Seçilmeyen yayında önerilen bölüm (rota: üretim) alır.
    let y = await yayinaHazir(await emreKadar('P2'));
    y = await tamam(onaylayan, 'POST', `${K}/emirler/${y.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: y.surum });
    assert.deepEqual([...new Set((await acik(y.id)).map((b) => b.tur))], ['degisiklik-yonetimi.ecn-uretim']);
    assert.ok((await acik(y.id)).some((b) => b.kisiId === uretimId));
  });

  test('DY-27: karar hedefinin bölümü seçime her durumda eklenir; stok kararı Depo, sipariş satırı Satın alma getirir (3832)', async () => {
    const e = await yayinaHazir(await emreKadar('P2'));
    const cozucu: EtkiCozucusu = async (_db, g) => ({
      emirler: [], stok: [{ partiId: 611, malzemeId: g.malzemeIdleri[0] ?? 0 }], siparisSatirlari: [],
    });
    const kisi = { id: onaylayanId, ad: 'Deneme dy-onaylayan', islemler: [...DEGISIKLIK_YONETIMI_ISLEMLERI] };
    const x = await vt().tx((db) => yayinla(db, kisi, e.id, { gecerlilik: { tur: 'tum' }, ecnBolumleri: ['kalite'], surum: e.surum }, cozucu));
    assert.ok(x.kararlar.some((k) => k.hedef === 'stok'));
    assert.deepEqual(x.ecn?.teyitler.map((t) => t.bolum), ['kalite', 'depo'], 'seçimde olmayan Depo karar hedefinden eklenir');
  });

  test('DY-9 - DY-13: kararlar önerilir, otomatik uygulanır; doğru uç, izinli kod, sapma, bekletme ve toplu onay', async () => {
    const e = await yayinaHazir(await emreKadar('P1'));
    const cozucu: EtkiCozucusu = async (_db, g) => ({
      emirler: [
        { uretimEmriId: 501, malzemeId: g.malzemeIdleri[0] ?? 0, emir: { durum: 'planli', basladi: false, donmus: false, seriAraligi: null, sonUrunu: false, baslangic: '2026-12-10', terminKayar: false } },
        { uretimEmriId: 502, malzemeId: g.malzemeIdleri[0] ?? 0, emir: { durum: 'serbest', basladi: false, donmus: false, seriAraligi: null, sonUrunu: false, baslangic: '2026-12-10', terminKayar: false } },
        { uretimEmriId: 503, malzemeId: g.malzemeIdleri[0] ?? 0, emir: { durum: 'uretimde', basladi: true, donmus: false, seriAraligi: null, sonUrunu: false, baslangic: '2026-10-01', terminKayar: null } },
        { uretimEmriId: 504, malzemeId: g.malzemeIdleri[0] ?? 0, emir: { durum: 'tamamlandi', basladi: true, donmus: false, seriAraligi: null, sonUrunu: false, baslangic: '2026-09-01', terminKayar: null } },
      ],
      stok: [{ partiId: 601, malzemeId: g.malzemeIdleri[0] ?? 0 }], siparisSatirlari: [],
    });
    const kisi = { id: onaylayanId, ad: 'Deneme dy-onaylayan', islemler: [...DEGISIKLIK_YONETIMI_ISLEMLERI] };
    let x = await vt().tx((db) => yayinla(db, kisi, e.id, { gecerlilik: { tur: 'tum' }, surum: e.surum }, cozucu));
    const hedef = (id: number) => {
      const k = x.kararlar.find((y) => y.hedefId === id);
      if (!k) throw new Error(`karar yok: ${id}`);
      return k;
    };
    assert.equal(x.durum, 'karar');
    assert.deepEqual([hedef(501).mod, hedef(501).verilenKod, hedef(501).veren?.kisiId], ['otomatik', 'yeniden_olustur', onaylayanId]);
    assert.deepEqual([hedef(502).onerilenKod, hedef(502).mod, hedef(502).verilenKod], ['yeniden_olustur', 'onayli', null]);
    assert.deepEqual([hedef(503).onerilenKod, hedef(503).mod], ['kalanlari_gecir', 'mrb']);
    assert.deepEqual([hedef(504).onerilenKod, hedef(504).mod], ['islem_yok', 'onayli']);
    assert.deepEqual([hedef(601).hedef, hedef(601).verilenKod], ['stok', 'islem_yok']);
    assert.equal(x.fai.length, 1);
    const karar = (url: string, k: { id: number }, kod2: string, ek: Record<string, unknown> = {}) =>
      cagir(onaylayan, 'POST', `${K}/emirler/${e.id}/${url}`, { kararId: k.id, kod: kod2, surum: x.surum, ...ek });
    // MRB modundaki karar karar ucundan, MRB olmayan karar MRB ucundan verilmez; izinsiz kod 400.
    assert.equal((await karar('karar', hedef(503), 'kalanlari_gecir')).statusCode, 403);
    assert.equal((await karar('mrb-karar', hedef(502), 'yeniden_olustur')).statusCode, 403);
    assert.equal((await karar('karar', hedef(502), 'hurda')).statusCode, 403);
    assert.equal((await karar('karar', hedef(504), 'yeniden_olustur')).statusCode, 400);
    assert.equal((await karar('mrb-karar', hedef(504), 'eskiyle_tamamla_sapma')).statusCode, 400);
    assert.equal((await karar('karar', hedef(501), 'yeniden_olustur')).statusCode, 409);
    // Bekletme karar değildir: not yazılır, karar bekler.
    const b = await karar('mrb-karar', hedef(503), 'beklet', { aciklama: 'Toplantıda' });
    assert.equal(b.statusCode, 200, b.body);
    x = b.json<EmirCevabi>();
    assert.deepEqual([hedef(503).verilenKod, hedef(503).not], [null, 'Uygunsuzluk kararı için ertelendi: Toplantıda']);
    // Toplu onay 502 ve 504'ü verir, MRB kararı 503 bekler.
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/toplu-karar`, { surum: x.surum });
    assert.deepEqual([hedef(502).verilenKod, hedef(504).verilenKod, hedef(503).verilenKod, x.durum], ['yeniden_olustur', 'islem_yok', null, 'karar']);
    await kod(onaylayan, `${K}/emirler/${e.id}/toplu-karar`, { surum: x.surum }, 409, /bekleyen öneri yok/);
    const gorev = await tamam<GorevlerimCevabi>(onaylayan, 'GET', `${K}/gorevlerim`);
    assert.ok(gorev.gorevler.some((g) => g.tur === 'emir' && g.id === e.id && /Uygunsuzluk kararı ver \(1\)/.test(g.adim)));
    assert.equal((await tamam<GorevlerimCevabi>(tekIslemli.get('degisiklik-yonetimi.karar-ver') ?? '', 'GET', `${K}/gorevlerim`)).gorevler.some((g) => g.id === e.id && g.tur === 'emir' && /Uygunsuzluk/.test(g.adim)), false);
    const sapma = await karar('mrb-karar', hedef(503), 'eskiyle_tamamla_sapma', { sapmaReferansi: 'SAP-3' });
    assert.equal(sapma.statusCode, 200, sapma.body);
    x = sapma.json<EmirCevabi>();
    assert.deepEqual([hedef(503).verilenKod, hedef(503).sapmaReferansi, x.durum], ['eskiyle_tamamla_sapma', 'SAP-3', 'uygulamada']);
    assert.ok(x.gecmis.some((g) => g.olay === 'mrb_karar' && g.imzaAnlami === IMZA_ANLAMLARI.mrb_karar));
    assert.ok(x.gecmis.some((g) => g.olay === 'kararlar_tamam'));
    // Geçmişte iç kimlik yazılmaz.
    assert.deepEqual(x.gecmis.filter((g) => g.olay === 'mrb_karar' || g.olay === 'karar_ertelendi').map((g) => g.ozet),
      ['Karar ertelendi: Emir (adı bulunamadı)', 'Karar: Emir (adı bulunamadı), Eski revizyon + sapma']);
    assert.equal(x.kapanisKosullari.find((k) => k.kosul === 'kararlar')?.durum, 'tamam');
    const olaylar = await tamam<OlayListeCevabi>(acan, 'GET', `${K}/olaylar?tur=sapma_acildi`);
    assert.ok(olaylar.satirlar.some((o) => o.kayitNo === x.no && o.ilgili === 'kalite-merkezi'));
    const rapor = await tamam<RaporCevabi>(acan, 'GET', `${K}/raporlar`);
    assert.deepEqual(rapor.kararDagilimi.find((r) => r.emirNo === x.no), { emirNo: x.no, otomatik: 2, onayli: 2, mrb: 1 });
  });

  test('kısıtlar: geçmiş ve olay yalnız eklenir; karar izinli kodla bir kez; geçerlilik bütün', async () => {
    const kisit = async (sql: string, p: unknown[] = []): Promise<string> => {
      try {
        await vt().sorgu(sql, p);
      } catch (hata) {
        return (hata as { constraint?: string; message: string }).constraint ?? (hata as Error).message;
      }
      return 'kabul edildi';
    };
    assert.notEqual(await kisit("UPDATE degisiklik_yonetimi_gecmis SET ozet = 'x'"), 'kabul edildi');
    assert.notEqual(await kisit('DELETE FROM degisiklik_yonetimi_olay'), 'kabul edildi');
    const e = await emreKadar('P2');
    const ekle = (kod2: string | null, izinli: string[]) => kisit(
      `INSERT INTO degisiklik_yonetimi_karar (emir_id, hedef, hedef_id, onerilen_kod, mod, gerekce, izinli_kodlar, verilen_kod, veren_kisi_id, verilme)
       VALUES ($1, 'emir', $2, 'islem_yok', 'onayli', 'g', $3::text[], $4, CASE WHEN $4::text IS NULL THEN NULL ELSE $5::int END, CASE WHEN $4::text IS NULL THEN NULL ELSE now() END)`,
      [e.id, Math.floor(Math.random() * 1e6) + 1, izinli, kod2, acanId],
    );
    assert.equal(await ekle('hurda', ['islem_yok']), 'degisiklik_yonetimi_karar_verilen_izinli');
    assert.equal(await ekle('beklet', ['beklet']), 'degisiklik_yonetimi_karar_verilen_izinli');
    assert.equal(await ekle('islem_yok', ['islem_yok']), 'kabul edildi');
    assert.equal(await ekle(null, ['uydurma']), 'degisiklik_yonetimi_karar_kod_degeri');
    assert.equal(await kisit("UPDATE degisiklik_yonetimi_emir SET gecerlilik_turu = 'seri' WHERE id = $1", [e.id]), 'degisiklik_yonetimi_emir_gecerlilik_butun');
    assert.equal(await kisit("UPDATE degisiklik_yonetimi_emir SET durum = 'karar' WHERE id = $1", [e.id]), 'degisiklik_yonetimi_emir_yayinli');
  });

  test('5047: tek listede açan ve son düzenleyen kaydın geçmişinden; aynı numaralı talep ve emir karışmaz, okundu teyidi düzenleme sayılmaz', async () => {
    const izi = async (tur: 'talep' | 'emir', id: number, no: string) => {
      const iz = (await tamam<DegisiklikListeCevabi>(acan, 'GET', `${K}/degisiklikler?kapsam=tumu&ara=${no}`)).satirlar.find((x) => x.tur === tur && x.id === id)?.iz;
      return [iz?.acan.ad ?? null, iz?.duzenleyen?.ad ?? null];
    };
    const [ACAN, ONAYLAYAN] = ['Deneme dy-acan', 'Deneme dy-onaylayan'];
    let t = await talepAc();
    assert.deepEqual(await izi('talep', t.id, t.no), [ACAN, null]);
    t = await tamam(onaylayan, 'POST', `${K}/talepler/${t.id}/siniflandir`, { sinif: 'D2', aciliyet: 'acil', cevaplar: { ...cevaplar, fff: 'hayir' }, surum: t.surum });
    assert.deepEqual(await izi('talep', t.id, t.no), [ACAN, ONAYLAYAN]);
    const e = await emreKadar('P2');
    assert.deepEqual(await izi('emir', e.id, e.no), [ACAN, null]);
    await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/taslak-ac`, { surum: e.surum });
    assert.deepEqual(await izi('emir', e.id, e.no), [ACAN, ONAYLAYAN]);
    await vt().sorgu(`INSERT INTO degisiklik_yonetimi_gecmis (emir_id, olay, kisi_id, ozet) VALUES ($1, 'ecn_okundu', $2, 'ORN')`, [e.id, acanId]);
    assert.deepEqual(await izi('emir', e.id, e.no), [ACAN, ONAYLAYAN]);
    assert.deepEqual(await izi('talep', t.id, t.no), [ACAN, ONAYLAYAN]);
  });

  test('listeler, görevlerim, son ürünler, konfigürasyon, izlenebilirlik ve raporlar', async () => {
    const t = await talepAc({ baslik: 'Liste denemesi benzersiz' });
    const acik = await tamam<TalepListeCevabi>(acan, 'GET', `${K}/talepler?ara=benzersiz`);
    assert.deepEqual(acik.satirlar.map((s) => s.id), [t.id]);
    assert.equal(acik.satirlar[0]?.malzemeler[0]?.malzemeId, mil);
    assert.equal((await tamam<TalepListeCevabi>(acan, 'GET', `${K}/talepler?ara=benzersiz&kapsam=kapali`)).satirlar.length, 0);
    assert.equal((await tamam<TalepListeCevabi>(acan, 'GET', `${K}/talepler?ara=%25`)).satirlar.length, 0);
    const emirler = await tamam<EmirListeCevabi>(acan, 'GET', `${K}/emirler?kapsam=tumu`);
    assert.ok(emirler.toplam !== null && emirler.toplam > 0);
    assert.ok(emirler.satirlar.some((s) => s.durum === 'kapandi' && s.gecerlilik?.tur === 'seri'));
    assert.ok((await tamam<EmirListeCevabi>(acan, 'GET', `${K}/emirler`)).satirlar.every((s) => s.durum !== 'kapandi'));

    const gorev = await tamam<GorevlerimCevabi>(acan, 'GET', `${K}/gorevlerim`);
    assert.ok(gorev.gorevler.some((g) => g.tur === 'talep' && g.id === t.id && g.adim === 'Talebi sınıflandır' && g.hedefIsGunu === 5));
    assert.ok(gorev.hat.find((h) => h.asama === 'talep')?.adet ?? 0 > 0);
    assert.ok(gorev.sonKayitlar.length > 0 && gorev.sonKayitlar.every((s) => s.id > 0 && s.kayitNo !== ''));
    const [{ kapanan } = { kapanan: -1 }] = await vt().sorgu<{ kapanan: number }>(
      `SELECT count(*)::int AS kapanan FROM degisiklik_yonetimi_emir WHERE kapanis > current_date - 90`,
    );
    assert.ok(kapanan > 0);
    assert.equal(gorev.kapanan90Gun, kapanan);
    // Kendi talebinin kurul görevi açana düşmez, birimin yetkilisine düşer.
    let c = await talepAc();
    c = await tamam(acan, 'POST', `${K}/talepler/${c.id}/siniflandir`, { sinif: 'D2', aciliyet: 'acil', cevaplar: { ...cevaplar, fff: 'hayir' }, surum: c.surum });
    c = await tamam(acan, 'POST', `${K}/talepler/${c.id}/etki-analizi`, { ...ETKISIZ, surum: c.surum });
    const benim = await tamam<GorevlerimCevabi>(acan, 'GET', `${K}/gorevlerim`);
    assert.equal(benim.gorevler.some((g) => g.id === c.id && g.tur === 'talep'), false);
    const kaliteci = tekIslemli.get('degisiklik-yonetimi.ccb-kalite') ?? '';
    assert.ok((await tamam<GorevlerimCevabi>(kaliteci, 'GET', `${K}/gorevlerim`)).gorevler.some((g) => g.id === c.id && g.adim === 'Kurul imzası: Kalite ve Süreç'));
    // 1146 b: ekip bütün bekleyen adımlar, adımı yapacak işlemle; iki sayı her iki kapsamda aynı.
    const ekip = await tamam<GorevlerimCevabi>(acan, 'GET', `${K}/gorevlerim?kapsam=ekip`);
    assert.equal(ekip.gorevler.filter((g) => g.id === c.id && g.tur === 'talep').length, 4);
    assert.deepEqual([benim.benimSayisi, benim.ekipSayisi, benim.gorevler.length], [ekip.benimSayisi, ekip.ekipSayisi, benim.benimSayisi]);
    assert.equal(ekip.gorevler.length, ekip.ekipSayisi);
    assert.ok(ekip.ekipSayisi > ekip.benimSayisi);
    // İşlemi tek olan kişi ekipte hepsini, benimde yalnız kendi işleminin adımlarını görür.
    const kapatan = tekIslemli.get('degisiklik-yonetimi.kapat') ?? '';
    const kapatBenim = await tamam<GorevlerimCevabi>(kapatan, 'GET', `${K}/gorevlerim`);
    assert.ok(kapatBenim.gorevler.every((g) => g.islem === 'degisiklik-yonetimi.kapat'));
    assert.equal((await tamam<GorevlerimCevabi>(kapatan, 'GET', `${K}/gorevlerim?kapsam=ekip`)).ekipSayisi, ekip.ekipSayisi);
    assert.equal((await cagir(acan, 'GET', `${K}/gorevlerim?kapsam=herkes`)).statusCode, 400);

    const adaylar = await tamam<ParcaAdaylariCevabi>(acan, 'GET', `${K}/parca-adaylari`);
    assert.ok(adaylar.parcalar.some((p) => p.malzemeId === mil));
    assert.ok(!adaylar.parcalar.some((p) => p.malzemeId === cubuk));
    const sonlar = await tamam<SonUrunlerCevabi>(acan, 'GET', `${K}/son-urunler`);
    assert.ok(sonlar.sonUrunler.some((s) => s.malzemeId === mil && s.seriIzlenir === null));
    const konf = await tamam<KonfigurasyonCevabi>(acan, 'GET', `${K}/konfigurasyon/${mil}`);
    // 1642: konfigürasyon bu modülün kaydıdır; önceki testlerin yayınları onu yazdı. Etiketler sahibi modülden (bağlı değil).
    assert.equal(konf.baseline?.length, 1);
    assert.match(konf.baseline?.[0]?.degisiklikNo ?? '', /^ECO-/);
    assert.equal(konf.baseline?.[0]?.rotaRevizyonu, null);
    assert.deepEqual([konf.seriler, konf.revizyonStogu, konf.aileIpligi], [null, null, null]);
    assert.ok(konf.gecerlilikler.some((g) => g.ilkSeri === 120));
    assert.ok(konf.acikDegisiklikler.some((a) => a.tur === 'talep' && a.id === t.id));
    assert.equal((await cagir(acan, 'GET', `${K}/konfigurasyon/2147480000`)).statusCode, 404);
    const iz = await tamam<IzlenebilirlikCevabi>(acan, 'GET', `${K}/izlenebilirlik?sonUrunMalzemeId=${mil}&seriNo=125`);
    assert.deepEqual([iz.uyum, iz.iplik, iz.seriNo, iz.modSeviyesi, iz.emirRevizyonu, iz.not], ['bilinmiyor', null, '125', null, null, null]);
    assert.deepEqual(iz.soyAgaci, { bilesenler: null, operasyonlar: null });
    // Seri kaydı bağlı değil: satır yok, toplam bilinmiyor.
    const seri = await tamam<SeriListeCevabi>(acan, 'GET', `${K}/seriler?ara=125&sayfa=2`);
    assert.deepEqual([seri.satirlar, seri.toplam, seri.sayfa], [[], null, 2]);
    const rapor = await tamam<RaporCevabi>(acan, 'GET', `${K}/raporlar`);
    assert.ok(rapor.cevrim.length > 0 && rapor.cevrim.every((r) => r.isGunu >= 0 && r.acilis <= r.kapanis));
    assert.deepEqual([rapor.rotaOlgunlugu, rapor.hurdaMaliyeti, rapor.reworkMaliyeti, rapor.engellenenNcDenemesi], [null, null, null, null]);
    assert.equal((await cagir(acan, 'GET', `${K}/raporlar?baslangic=2026-12-01&bitis=2026-11-01`)).statusCode, 400);
  });

  test('DY-22 - DY-24: öğe listesi, eski revizyon konfigürasyondan; yayın konfigürasyon yazar; parça revizyonu tasarımda, proses sürümü proseste', async () => {
    const konfigurasyon = async () => (await tamam<KonfigurasyonCevabi>(acan, 'GET', `${K}/konfigurasyon/${flans}`)).baseline?.[0] ?? null;
    const once = await konfigurasyon();
    const eskiRota = once?.ogeler.find((o) => o.tur === 'rota')?.revizyonId ?? null;
    const taslak = async (sinif: 'D2' | 'P2'): Promise<EmirCevabi> => {
      const e = await emreKadar(sinif, [flans]);
      return tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${e.id}/taslak-ac`, { surum: e.surum });
    };
    const kalemGovdesi = (x: EmirCevabi, ek: Record<string, unknown>) => ({
      kalemId: x.kalemler[0]?.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: null, eskiYeniyeUyar: x.sinif === 'D2' ? 'evet' : null,
      yeniEskiyeUyar: x.sinif === 'D2' ? 'evet' : null, ozet: 'Konfigürasyon denemesi', surum: x.surum, ...ek,
    });
    const yayinla = async (x: EmirCevabi): Promise<EmirCevabi> => {
      const y = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${x.id}/yayina-gonder`, { surum: x.surum });
      return tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${x.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: y.surum });
    };

    // NC öğesi parçanın onaylı programı olmalı (3998): bu parçanın programı sahte çözücüden gelir.
    const oncekiCozucu = ncProgramCozucusuKaydet(() => Promise.resolve([{ id: 910001, opNo: 10, ad: 'ORN_OP10.H', surum: 1, durum: 'onayli' as const }]));
    try {
      // ECO 1 (P2): öğe listesiyle rota ve NC programı. Reddedilenler: liste ile eski alanlar birlikte, aynı revizyon iki kez, proseste parça revizyonu.
      let a = await taslak('P2');
      const url = (x: EmirCevabi) => `${K}/emirler/${x.id}/kalem-kaydet`;
      const ogeler = [{ tur: 'rota', eskiRevizyonId: eskiRota, yeniRevizyonId: 900001 }, { tur: 'nc-programi', eskiRevizyonId: null, yeniRevizyonId: 910001 }];
      await kod(acan, url(a), kalemGovdesi(a, { ogeler, yeniRotaRevizyonuId: 900001 }), 400, /Öğe listesi/);
      await kod(acan, url(a), kalemGovdesi(a, { ogeler: [...ogeler, { tur: 'nc-programi', eskiRevizyonId: null, yeniRevizyonId: 910001 }] }), 400, /iki kez/);
      await kod(acan, url(a), kalemGovdesi(a, { ogeler, yeniParcaRevizyonu: 'C' }), 400, /parça revizyonu/);
      a = await tamam(acan, 'POST', url(a), kalemGovdesi(a, { ogeler }));
      assert.deepEqual(a.kalemler[0]?.ogeler.map((o) => [o.tur, o.eski?.id ?? null, o.yeni?.id ?? null]).sort(), [['nc-programi', null, 910001], ['rota', eskiRota, 900001]]);
      assert.equal(a.kalemler[0]?.yeniRotaRevizyonu?.id, 900001);
      a = await yayinla(a);
      const k1 = await konfigurasyon();
      assert.equal(k1?.degisiklikNo, a.no);
      assert.equal(k1?.prosesSurumu, (once?.prosesSurumu ?? 0) + 1);
      assert.equal(k1?.parcaRevizyonu, once?.parcaRevizyonu ?? null);
      assert.deepEqual(k1?.ogeler.filter((o) => o.tur === 'rota' || o.tur === 'nc-programi').map((o) => [o.tur, o.revizyonId]).sort(), [['nc-programi', 910001], ['rota', 900001]]);

      // ECO 2 (D2): eski alanla rota; eskisi konfigürasyondan (DY-23). Konfigürasyonda olmayan eski reddedilir.
      let b = await taslak('D2');
      await kod(acan, url(b), kalemGovdesi(b, { ogeler: [{ tur: 'cizim', eskiRevizyonId: 123456, yeniRevizyonId: 920001 }] }), 400, /yürürlükteki konfigürasyonunda yok/);
      b = await tamam(acan, 'POST', url(b), kalemGovdesi(b, { yeniRotaRevizyonuId: 900002, yeniParcaRevizyonu: 'C' }));
      assert.deepEqual(b.kalemler[0]?.ogeler.map((o) => [o.tur, o.eski?.id ?? null, o.yeni?.id ?? null]), [['rota', 900001, 900002]]);
      assert.equal(b.kalemler[0]?.yeniParcaRevizyonu, 'C');

      // ECO 3 (P2) araya girer ve rotayı değiştirir: ECO 2'nin eskisi artık yürürlükte değil, yayın 409 ve hiçbir şey yazılmaz.
      let c = await taslak('P2');
      c = await tamam(acan, 'POST', url(c), kalemGovdesi(c, { yeniRotaRevizyonuId: 900003 }));
      c = await yayinla(c);
      assert.equal((await konfigurasyon())?.ogeler.find((o) => o.tur === 'rota')?.revizyonId, 900003);
      const b1 = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${b.id}/yayina-gonder`, { surum: b.surum });
      const sayi = async () => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM degisiklik_yonetimi_konfigurasyon WHERE malzeme_id = $1', [flans]))?.n;
      const oncekiSayi = await sayi();
      await kod(onaylayan, `${K}/emirler/${b.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: b1.surum }, 409, /yürürlükteki konfigürasyonunda yok/);
      assert.equal(await sayi(), oncekiSayi);
      assert.equal((await tamam<EmirCevabi>(acan, 'GET', `${K}/emirler/${b.id}`)).durum, 'yayina_hazir');

      // Geri gönderilip yeniden kaydedilince eski yürürlükteki rotadan alınır; tasarımda parça revizyonu değişir, proses sürümü 1'e döner.
      b = await tamam(onaylayan, 'POST', `${K}/emirler/${b.id}/geri-gonder`, { aciklama: 'Rota değişti', surum: b1.surum });
      b = await tamam(acan, 'POST', url(b), kalemGovdesi(b, { yeniRotaRevizyonuId: 900002, yeniParcaRevizyonu: 'C' }));
      assert.equal(b.kalemler[0]?.eskiRotaRevizyonu?.id, 900003);
      b = await yayinla(b);
      const k3 = await konfigurasyon();
      assert.deepEqual([k3?.degisiklikNo, k3?.parcaRevizyonu, k3?.prosesSurumu], [b.no, 'C', 1]);
      assert.ok(k3?.ogeler.some((o) => o.tur === 'rota' && o.revizyonId === 900002) && k3.ogeler.some((o) => o.tur === 'nc-programi' && o.revizyonId === 910001));
      const olaylar = await tamam<OlayListeCevabi>(acan, 'GET', `${K}/olaylar?ara=${b.no}`);
      assert.ok(olaylar.satirlar.some((o) => o.tur === 'revizyon_yayinlandi' && o.alanlar.ogeler === 'rota:900003>900002' && o.alanlar.parcaRevizyonu === 'C'));

      // 3827: revizyon geçmişi bütün yayınları son yayından başlayarak verir; NC künyeleri prosesin çözücüsünden, öğe etiketi kimlikle eşleşir.
      const tam = await tamam<KonfigurasyonCevabi>(acan, 'GET', `${K}/konfigurasyon/${flans}`);
      assert.equal(tam.revizyonGecmisi[0]?.degisiklikNo, b.no);
      assert.equal(tam.revizyonGecmisi[0]?.parcaRevizyonu, 'C');
      assert.equal(tam.revizyonGecmisi[0]?.emirId, b.id, 'geçmiş satırı ECO bağlantısı için emir kimliğini taşır');
      assert.ok(tam.revizyonGecmisi.length >= 3 && tam.revizyonGecmisi.every((g, i, l) => i === 0 || (l[i - 1]?.sira ?? 0) > g.sira));
      assert.ok(Array.isArray(tam.emirler));
      const gercekCozucu = ncProgramCozucusuKaydet(() => Promise.resolve([{ id: 910001, opNo: 10, ad: 'ORN_OP10.H', surum: 3, durum: 'onayli' as const }]));
      try {
        const nc = (await tamam<KonfigurasyonCevabi>(acan, 'GET', `${K}/konfigurasyon/${flans}`)).baseline?.[0];
        assert.deepEqual(nc?.ncProgramlari, ['OP10 ORN_OP10.H s3']);
        assert.equal(nc?.ogeler.find((o) => o.tur === 'nc-programi')?.etiket, 'ORN_OP10.H (güncel s3)');
      } finally {
        ncProgramCozucusuKaydet(gercekCozucu);
      }

      // Konfigürasyon yalnız eklenir.
      await assert.rejects(vt().sorgu('UPDATE degisiklik_yonetimi_konfigurasyon SET proses_surumu = 9 WHERE malzeme_id = $1', [flans]), /yalnız|eklenir|izin/i);
      await assert.rejects(vt().sorgu('DELETE FROM degisiklik_yonetimi_konfigurasyon_ogesi WHERE revizyon_id = 900002'), /yalnız|eklenir|izin/i);
    } finally {
      ncProgramCozucusuKaydet(oncekiCozucu);
    }
  });

  test('3827: konfigürasyon sahibi modüllerden; değişikliksiz parçada numarasız satır; son kök emirler ve eski rota; eski NC programı yok', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DYK-', 0) ON CONFLICT (onek) DO NOTHING");
    const parca = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dyk-1', 'mamul', 'DYK-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'dyk-1', com: { ad: 'Deneme konfigürasyon' } }), acanId]))!.no;
    const oku = () => tamam<KonfigurasyonCevabi>(acan, 'GET', `${K}/konfigurasyon/${parca}`);

    // Hiçbir sahibi modülde kayıt yok: baseline boş, emir yok.
    const bos = await oku();
    assert.deepEqual([bos.baseline, bos.emirler, bos.revizyonGecmisi], [[], [], []]);

    // Belge Merkezi: yayında çizim (antet R02). Rota: A iptal, B yürürlükte. Proses: biri eski iki NC programı.
    const belge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN-RES-3827', 'teknik-resim', $1) RETURNING id", [acanId]))!.id;
    await sahip.sorgu("INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, 'malzemeler', $2, $3)", [belge, parca, acanId]);
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    await sahip.sorgu('INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, $2, $3)', [ozet, 'pdf', acanId]);
    const cizim = (await sahip.tek<{ id: number }>(
      `INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, "not", antet_rev, yukleyen_id) VALUES ($1, 1, $2, 'pdf', NULL, 'R02', $3) RETURNING id`,
      [belge, ozet, acanId]))!.id;
    await sahip.sorgu('INSERT INTO belge_merkezi_onizleme (revizyon_id, kare, ozet, kisi_id) VALUES ($1, 0, $2, $3)', [cizim, ozet, acanId]);
    await sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'yayinda', yayinlayan_id = $2, yayinlandi = now() WHERE id = $1", [cizim, acanId]);
    const rotaA = (await sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'A', 'iptal', $2, $2, now()) RETURNING id",
      [parca, acanId]))!.id;
    const rotaB = (await sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, dort_gozsuz_onay, onaylayan_kisi_id, onaylama, yururluge_alan_kisi_id, yururluge_alma)
       VALUES ($1, 'mamul', 'B', 'yururlukte', $2, true, $2, now(), $2, now()) RETURNING id`, [parca, acanId]))!.id;
    for (const op of [10, 20]) await sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3)', [parca, op, rotaB]);
    await rotaAdimlari(sahip, parca);
    const nc = async (opNo: number, ad: string, durum: string): Promise<number> => (await sahip.tek<{ id: number }>(
      `INSERT INTO proses_nc_programi (malzeme_id, op_no, operasyon_id, ad, durum, surum, olusturan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, (SELECT id FROM rota_op_numarasi WHERE malzeme_id = $1 AND op_no = $2), $3, $4, 2, $5, $5) RETURNING id`,
      [parca, opNo, ad, durum, acanId]))!.id;
    const ncGuncel = await nc(10, 'ORN_DYK10.H', 'onayli');
    await nc(20, 'ORN_DYK20_ESKI.H', 'eski');

    // Emirler: A rotalı eski kök, B rotalı yeni kök ve onun alt emri; yalnız kökler, en yeni üstte.
    const emir = async (rota: number, rev: string, ust: number | null): Promise<number> => (await sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no, kaynak_rota_revizyonu_id, parca_revizyon_kodu, parca_cizim_revizyon_id, parca_cizim_belge_id, ust_emir_id, bolunme_sira)
       VALUES ('P-DYK', 'Deneme', 3, $1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, [acanId, parca, rota, rev, cizim, belge, ust, ust === null ? null : 1]))!.id;
    const eskiEmir = await emir(rotaA, '01', null);
    const yeniEmir = await emir(rotaB, '02', null);
    const altEmir = await emir(rotaB, '02', yeniEmir);

    const k = await oku();
    const satir = k.baseline?.[0];
    assert.equal(k.baseline?.length, 1);
    assert.deepEqual([satir?.degisiklikNo, satir?.yururluk, satir?.parcaRevizyonu, satir?.rotaRevizyonu], [null, null, null, 'B']);
    assert.ok(satir?.cizimRevizyonu?.includes('02'), String(satir?.cizimRevizyonu));
    assert.deepEqual(satir?.ncProgramlari, ['OP10 ORN_DYK10.H s2'], 'eski program gerçek çözücüde süzülür');
    assert.deepEqual(k.emirler.map((e) => [e.id, e.rotaRevizyonu, e.rotaYururlukte, e.cizimRevizyonu]), [[yeniEmir, 'B', true, '02'], [eskiEmir, 'A', false, '01']]);
    assert.ok(!k.emirler.some((e) => e.id === altEmir), 'alt emir listelenmez');

    // Değişiklik kaydı yayınlanınca öğe etiketleri kimlikle sahibi modülden: rota harfi, çizim kodu, NC adı ve güncel sürüm.
    const acik = await emreKadar('D2', [parca]);
    let e = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${acik.id}/taslak-ac`, { surum: acik.surum });
    e = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, {
      kalemId: e.kalemler[0]?.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: null, eskiYeniyeUyar: 'evet', yeniEskiyeUyar: 'evet', ozet: 'Konfigürasyon etiketi',
      surum: e.surum, ogeler: [{ tur: 'cizim', eskiRevizyonId: null, yeniRevizyonId: cizim }, { tur: 'rota', eskiRevizyonId: null, yeniRevizyonId: rotaB }, { tur: 'nc-programi', eskiRevizyonId: null, yeniRevizyonId: ncGuncel }],
    });
    const y = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${e.id}/yayina-gonder`, { surum: e.surum });
    await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: y.surum });
    const s2 = (await oku()).baseline?.[0];
    assert.equal(s2?.degisiklikNo, e.no);
    const etiketler = new Map(s2?.ogeler.map((o) => [o.tur, o.etiket]));
    assert.equal(etiketler.get('rota'), 'B');
    assert.equal(etiketler.get('cizim'), satir?.cizimRevizyonu);
    assert.equal(etiketler.get('nc-programi'), 'ORN_DYK10.H (güncel s2)');
  });

  test('1644, 1647: etki kaynağı bağlı; açık emirler ve stok karar satırı olur, bitmiş ve iptal emir olmaz; boş başlangıç onaylıya düşer', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DYE-', 0) ON CONFLICT (onek) DO NOTHING");
    const parca = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dye-1', 'mamul', 'DYE-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'dye-1', com: { ad: 'Deneme etki' } }), acanId]))!.no;
    const emir = async (durum: 'taslak' | 'planli' | 'bitti' | 'iptal', baslangic: string | null): Promise<number> => {
      const id = (await sahip.tek<{ id: number }>(
        "INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no, baslangic) VALUES ('P-DYE', 'Deneme', 4, $1, $2, $3) RETURNING id",
        [acanId, parca, baslangic]))!.id;
      const ek = { taslak: '', planli: null, bitti: ', baslama = now(), bitis = now(), saglam_adet = 4', iptal: ', iptal = now()' }[durum];
      if (ek !== null) await sahip.sorgu(`UPDATE uretim_emri SET durum = $2${ek} WHERE id = $1`, [id, durum]);
      return id;
    };
    const serbest = await emir('planli', '2026-12-10');
    const taslak = await emir('taslak', null);
    const bitmis = await emir('bitti', null);
    const iptal = await emir('iptal', null);
    await sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) SELECT $1, id, '5', now() FROM stok_konum WHERE kod = 'KABUL'", [parca]);
    const emirNo = async (id: number) => (await sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;

    // DY-25: kalemin rota revizyonu bu parçanındır.
    await vt().sorgu(
      `INSERT INTO rota_revizyonu (id, malzeme_id, malzeme_turu, harf, durum, acan_kisi_id)
       OVERRIDING SYSTEM VALUE VALUES (900101, $1, 'mamul', 'A', 'taslak', $2)`,
      [parca, acanId],
    );
    const oncekiSayi = await tamam<GorevlerimCevabi>(acan, 'GET', `${K}/gorevlerim`);
    const acilan = await emreKadar('P1', [parca]);
    // DY-34: kurul kararından önce açık emirler ve partisiz stok görünür; bitmiş ve iptal emir görünmez.
    const etki = (await tamam<TalepCevabi>(acan, 'GET', `${K}/talepler/${acilan.talep?.id ?? 0}`)).etki;
    assert.deepEqual(etki?.emirler?.map((y) => [y.uretimEmriId, y.adet, y.revizyon, y.durum]).sort((a, b) => Number(a[0]) - Number(b[0])), [[serbest, 4, null, 'Planlı'], [taslak, 4, null, 'Taslak']]);
    assert.deepEqual([etki?.stok?.map((y) => [y.malzeme.malzemeId, y.miktar, y.lotNo]), etki?.siparisler, etki?.sahada], [[[parca, '5.000', null]], [], null]);
    const e = await yayinaHazir(acilan, { yeniRotaRevizyonuId: 900101 });
    const x = await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tarih', tarih: '2026-12-01' }, surum: e.surum });
    const hedef = (h: KararHedefi, id: number) => x.kararlar.find((k) => k.hedef === h && k.hedefId === id);
    assert.equal(x.kararlar.length, 3);
    assert.ok(hedef('emir', bitmis) === undefined && hedef('emir', iptal) === undefined);
    assert.deepEqual([hedef('emir', serbest)?.onerilenKod, hedef('emir', serbest)?.mod, hedef('emir', serbest)?.hedefEtiketi], ['yeniden_olustur', 'onayli', await emirNo(serbest)]);
    assert.deepEqual([hedef('emir', taslak)?.onerilenKod, hedef('emir', taslak)?.mod, hedef('emir', taslak)?.verilenKod], ['yeniden_olustur', 'onayli', null]);
    assert.match(hedef('emir', taslak)?.gerekce ?? '', /başlangıç yok/);
    assert.deepEqual([hedef('emir', serbest)?.hedefDurumu, hedef('emir', taslak)?.hedefDurumu, hedef('partisiz_stok', parca)?.hedefDurumu], ['planli', 'taslak', null]);
    // Görevlerim sayıları: başlatılamayan iki emir ve bu emrin ilk parçası eklenir.
    const sayi = await tamam<GorevlerimCevabi>(acan, 'GET', `${K}/gorevlerim`);
    assert.deepEqual([sayi.bekletilenEmir - oncekiSayi.bekletilenEmir, sayi.bekleyenIlkParca - oncekiSayi.bekleyenIlkParca], [2, 1]);
    // DY-35: yürürlüğe hiç alınmamış yeni rota ayrıca yayınlanmayı bekler; hazırlıkta söylenmez.
    assert.deepEqual([e.yayinBekleyen, x.yayinBekleyen.map((y) => [y.tur, y.malzeme.malzemeId, y.etiket, y.belgeId])], [[], [['rota', parca, 'A', null]]]);
    await sahip.sorgu('UPDATE rota_revizyonu SET yururluge_alan_kisi_id = $1, yururluge_alma = now() WHERE id = 900101', [acanId]);
    assert.deepEqual((await tamam<EmirCevabi>(acan, 'GET', `${K}/emirler/${e.id}`)).yayinBekleyen, []);
    // P1'de stok değiştirilebilir: otomatik "işlem yok". Partisiz bakiye malzeme başına tek hedef, etiketi malzeme kodu (1647).
    assert.deepEqual([hedef('partisiz_stok', parca)?.verilenKod, hedef('partisiz_stok', parca)?.mod], ['islem_yok', 'otomatik']);
    assert.match(hedef('partisiz_stok', parca)?.hedefEtiketi ?? '', /^DYE-/);
    assert.equal(x.durum, 'karar');
    assert.deepEqual(x.kapanisKosullari.find((k) => k.kosul === 'kararlar'), { kosul: 'kararlar', durum: 'eksik', ayrinti: '2 karar bekliyor.' });
    await kod(onaylayan, `${K}/emirler/${e.id}/kapat`, { surum: x.surum }, 409);
  });

  test('1647: DY-25 sipariş satırı ve parti hedefi; D1 sipariş satırı MRB bekletme, parti eski yedek; etiketler sahibinden', async () => {
    const e = await yayinaHazir(await emreKadar('D1'));
    const cozucu: EtkiCozucusu = async (_db, g) => ({
      emirler: [], stok: [{ partiId: 701, malzemeId: g.malzemeIdleri[0] ?? 0 }],
      siparisSatirlari: [{ siparisSatiriId: 801, malzemeId: g.malzemeIdleri[0] ?? 0 }],
    });
    const kisi = { id: onaylayanId, ad: 'Deneme dy-onaylayan', islemler: [...DEGISIKLIK_YONETIMI_ISLEMLERI] };
    const x = await vt().tx((db) => yayinla(db, kisi, e.id, { gecerlilik: { tur: 'tum' }, surum: e.surum }, cozucu));
    const siparis = x.kararlar.find((k) => k.hedef === 'siparis_satiri');
    const parti = x.kararlar.find((k) => k.hedef === 'stok');
    assert.deepEqual([siparis?.hedefId, siparis?.onerilenKod, siparis?.mod, siparis?.izinliKodlar, siparis?.verilenKod], [801, 'beklet', 'mrb', ['beklet', 'islem_yok', 'eski_yedek'], null]);
    assert.deepEqual([parti?.hedefId, parti?.onerilenKod, parti?.mod], [701, 'eski_yedek', 'mrb']);
    // Kimliği sahibinde olmayan hedefin etiketi yok (uydurulmaz).
    assert.deepEqual([siparis?.hedefEtiketi, parti?.hedefEtiketi], [null, null]);
    await assert.rejects(vt().sorgu("UPDATE degisiklik_yonetimi_karar SET hedef = 'baska' WHERE id = $1", [siparis?.id]), /hedef_degeri/);
  });

  test('3908: değişiklikler tek liste; emri açılmış talep ayrıca yok; benim süzgeci kişinin işlemiyle; etki önizlemesi ve öğe adayları', async () => {
    const t = await talepAc({ baslik: 'Tek liste talebi 3908' });
    const e = await emreKadar('D2');
    const liste = await tamam<DegisiklikListeCevabi>(acan, 'GET', `${K}/degisiklikler?ara=3908`);
    assert.deepEqual(liste.satirlar.map((x) => [x.tur, x.id, x.asama, x.siradaki?.adim, x.siradaki?.benim]), [[ 'talep', t.id, 1, 'Talebi sınıflandır', true ]]);
    const hepsi = await tamam<DegisiklikListeCevabi>(acan, 'GET', `${K}/degisiklikler?kapsam=tumu&sayfaBoyu=500`);
    const emirSatiri = hepsi.satirlar.find((x) => x.tur === 'emir' && x.id === e.id);
    assert.equal(emirSatiri?.durum, 'acik');
    assert.equal(emirSatiri?.asama, 3);
    assert.equal(emirSatiri?.ecnNo, null);
    assert.deepEqual(emirSatiri?.malzemeler.map((m) => m.malzemeId), [mil]);
    // Emri açılmış talep listede emrin içindedir.
    assert.ok(e.talep !== null && !hepsi.satirlar.some((x) => x.tur === 'talep' && x.id === e.talep?.id));
    assert.equal(hepsi.sayilar.hepsi, hepsi.toplam);
    // Operatörün değişiklik işlemi yok: okuma da yok (403); yalnız sınıflandırma işlemi olan kişide "benim" sınıflandırma adımlarıdır.
    assert.equal((await cagir(operator, 'GET', `${K}/degisiklikler`)).statusCode, 403);
    const siniflandiran = tekIslemli.get('degisiklik-yonetimi.siniflandir') ?? '';
    const benim = await tamam<DegisiklikListeCevabi>(siniflandiran, 'GET', `${K}/degisiklikler?suzgec=benim&sayfaBoyu=500`);
    assert.ok(benim.satirlar.length > 0 && benim.satirlar.every((x) => x.siradaki?.islem === 'degisiklik-yonetimi.siniflandir' && x.siradaki.benim));
    assert.equal(benim.sayilar.benim, benim.satirlar.length);
    assert.equal((await cagir(acan, 'GET', `${K}/degisiklikler?suzgec=baska`)).statusCode, 400);

    const etki = await tamam<EtkiOnizlemeCevabi>(acan, 'GET', `${K}/etki-onizleme?malzeme=${mil}`);
    for (const n of [etki.uretimEmri, etki.stokPartisi, etki.siparisSatiri]) assert.ok(n === null || n >= 0);
    assert.equal((await cagir(acan, 'GET', `${K}/etki-onizleme`)).statusCode, 400);

    const adaylar = await tamam<OgeAdaylariCevabi>(acan, 'GET', `${K}/oge-adaylari/${mil}`);
    assert.deepEqual(adaylar.turler.map((x) => x.tur), ['cizim', 'rota', 'pfmea', 'kontrol-plani'], 'PFMEA ve kontrol planı sahibi bağlıyken aday türüdür (3998-3, 3998-4)');
    // Okuma işlemi olan ama revizyon hazırlamayan kişi adayları göremez.
    assert.equal((await cagir(siniflandiran, 'GET', `${K}/oge-adaylari/${mil}`)).statusCode, 403);
  });

  test('3998: parça revizyonları tek tabloda; ilk kilit ayrı işlemle bir kez; NC sürümü kilitlenir, değişince sapma; bağlı olmayan tür null', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DYL-', 0) ON CONFLICT (onek) DO NOTHING");
    const parca = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dyl-1', 'mamul', 'DYL-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'dyl-1', com: { ad: 'Deneme kilit' } }), acanId]))!.no;
    const yol = `${K}/parca-revizyonlari/${parca}`;
    const kilitleyen = tekIslemli.get('degisiklik-yonetimi.konfigurasyon-kilitle') ?? '';
    const siniflandiran = tekIslemli.get('degisiklik-yonetimi.siniflandir') ?? '';
    const satir = (c: ParcaRevizyonlariCevabi, anahtar: string) => c.satirlar.find((x) => x.anahtar === anahtar);

    // Hiçbir sahibi modülde kayıt yok: kilit yok, kilitlenemez; bağlı olmayan türler null değerli.
    const bos = await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol);
    assert.deepEqual([bos.kilit, bos.ilkKilitYapilabilir, bos.gecmis], [null, false, []]);
    assert.deepEqual([satir(bos, 'cizim')?.durum, satir(bos, 'islem-sartnamesi')?.durum, satir(bos, 'islem-sartnamesi')?.yururlukte, satir(bos, 'pfmea')?.bagli, satir(bos, 'model-3b')?.bagli], ['kilitsiz', 'bagli_degil', null, true, true]);
    assert.equal((await cagir(kilitleyen, 'POST', `${yol}/ilk-kilit`)).statusCode, 409);

    // Yayında çizim, taslak çizim, yürürlükte rota, onaylı NC s2.
    const belge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN-RES-3998', 'teknik-resim', $1) RETURNING id", [acanId]))!.id;
    await sahip.sorgu("INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, 'malzemeler', $2, $3)", [belge, parca, acanId]);
    const revizyon = async (sira: number): Promise<number> => {
      const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
      await sahip.sorgu('INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, $2, $3)', [ozet, 'pdf', acanId]);
      return (await sahip.tek<{ id: number }>(
        `INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, yukleyen_id) VALUES ($1, $2, $3, 'pdf', $4) RETURNING id`, [belge, sira, ozet, acanId]))!.id;
    };
    const cizim = await revizyon(1);
    await sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'yayinda', yayinlayan_id = $2, yayinlandi = now() WHERE id = $1", [cizim, acanId]);
    await revizyon(2);
    const rota = (await sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, dort_gozsuz_onay, onaylayan_kisi_id, onaylama, yururluge_alan_kisi_id, yururluge_alma)
       VALUES ($1, 'mamul', 'A', 'yururlukte', $2, true, $2, now(), $2, now()) RETURNING id`, [parca, acanId]))!.id;
    await sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, 10, $2)', [parca, rota]);
    await rotaAdimlari(sahip, parca);
    const nc = (await sahip.tek<{ id: number }>(
      `INSERT INTO proses_nc_programi (malzeme_id, op_no, operasyon_id, ad, durum, surum, olusturan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 10, (SELECT id FROM rota_op_numarasi WHERE malzeme_id = $1 AND op_no = 10), 'ORN_DYL10.H', 'taslak', 2, $2, $2) RETURNING id`,
      [parca, acanId]))!.id;
    await sahip.sorgu("UPDATE proses_nc_programi SET durum = 'onayli', onaylayan_kisi_id = $2, onay = now() WHERE id = $1", [nc, acanId]);

    const once = await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol);
    assert.equal(once.ilkKilitYapilabilir, true);
    assert.deepEqual([satir(once, 'cizim')?.bekleyenler.length, satir(once, 'rota')?.yururlukte, satir(once, `nc-programi:${nc}`)?.yururlukte], [1, 'Rev A', 's2']);

    // Kilit yalnız kendi işlemiyle; okuma işlemi yetmez.
    assert.equal((await cagir(siniflandiran, 'POST', `${yol}/ilk-kilit`)).statusCode, 403);
    const kilitli = await tamam<ParcaRevizyonlariCevabi>(kilitleyen, 'POST', `${yol}/ilk-kilit`);
    assert.deepEqual([kilitli.kilit?.sira, kilitli.kilit?.kaynak, kilitli.kilit?.emirId, kilitli.ilkKilitYapilabilir], [1, 'ilk_kilit', null, false]);
    assert.deepEqual(['cizim', 'rota', `nc-programi:${nc}`].map((a) => satir(kilitli, a)?.durum), ['uyumlu', 'uyumlu', 'uyumlu']);
    assert.equal(satir(kilitli, `nc-programi:${nc}`)?.kilitli, 's2');
    assert.ok(kilitli.gecmis[0]?.ogeler.some((o) => o.anahtar === `nc-programi:${nc}` && o.etiket === 's2'));
    assert.equal((await cagir(kilitleyen, 'POST', `${yol}/ilk-kilit`)).statusCode, 409, 'ikinci ilk kilit yok');
    const gecmis = (await tamam<KonfigurasyonCevabi>(acan, 'GET', `${K}/konfigurasyon/${parca}`)).revizyonGecmisi;
    assert.deepEqual(gecmis.map((g) => [g.kaynak, g.emirId, g.degisiklikNo]), [['ilk_kilit', null, null]]);

    // NC aynı satırda sürüm atlarsa kilitten sapar; kilit kaydı değişmez.
    await sahip.sorgu('UPDATE proses_nc_programi SET surum = 3 WHERE id = $1', [nc]);
    const sonra = await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol);
    assert.deepEqual([satir(sonra, `nc-programi:${nc}`)?.durum, satir(sonra, `nc-programi:${nc}`)?.kilitli], ['sapma', 's2']);
    await assert.rejects(vt().sorgu("UPDATE degisiklik_yonetimi_konfigurasyon SET kaynak = 'ecn' WHERE malzeme_id = $1", [parca]), /yalnız|eklenir|izin/i);

    // ECO sapmayı kapatır: NC öğesi aynı programın sürüm geçişini taşır (eski sürüm kilitten, yeni sürüm onaylı sürüm).
    const taslak = async (): Promise<EmirCevabi> => {
      const a = await emreKadar('P2', [parca]);
      return tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${a.id}/taslak-ac`, { surum: a.surum });
    };
    const kalem = (x: EmirCevabi, ogeler: unknown[]) => ({
      kalemId: x.kalemler[0]?.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: null, eskiYeniyeUyar: null, yeniEskiyeUyar: null, ozet: 'NC sürümü 3998',
      surum: x.surum, ogeler,
    });
    const yayinla = async (x: EmirCevabi): Promise<EmirCevabi> => {
      const y = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${x.id}/yayina-gonder`, { surum: x.surum });
      return tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${x.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: y.surum });
    };
    const kaydet = `${K}/emirler/`;
    let e = await taslak();
    await kod(acan, `${kaydet}${e.id}/kalem-kaydet`, kalem(e, [{ tur: 'nc-programi', eskiRevizyonId: nc, yeniRevizyonId: nc }]), 400, /aynı olamaz/);
    await kod(acan, `${kaydet}${e.id}/kalem-kaydet`, kalem(e, [{ tur: 'rota', eskiRevizyonId: rota, yeniRevizyonId: rota, yeniSurum: 2 }]), 400, /yalnız NC/);
    await kod(acan, `${kaydet}${e.id}/kalem-kaydet`, kalem(e, [{ tur: 'nc-programi', eskiRevizyonId: nc, yeniRevizyonId: nc, yeniSurum: 2 }]), 400, /onaylı sürümü s3/);
    await kod(acan, `${kaydet}${e.id}/kalem-kaydet`, kalem(e, [{ tur: 'nc-programi', eskiRevizyonId: null, yeniRevizyonId: 919191 }]), 400, /parçasına ait değil/);
    const adaylar = await tamam<OgeAdaylariCevabi>(acan, 'GET', `${K}/oge-adaylari/${parca}`);
    assert.deepEqual(adaylar.nc, [{ programId: nc, ad: 'ORN_DYL10.H', kilitteMi: true, kilitli: 2, onayli: 3, dogrulanan: null }]);
    e = await tamam(acan, 'POST', `${kaydet}${e.id}/kalem-kaydet`, kalem(e, [{ tur: 'nc-programi', eskiRevizyonId: nc, yeniRevizyonId: nc, yeniSurum: 3 }]));
    assert.deepEqual(e.kalemler[0]?.ogeler.map((o) => [o.tur, o.eskiSurum, o.yeniSurum]), [['nc-programi', 2, 3]]);
    // Kaydedilen (gözden geçirilen) sürüm kilide girer; yayından önce program yeniden onaylansa da.
    await sahip.sorgu('UPDATE proses_nc_programi SET surum = 4 WHERE id = $1', [nc]);
    await yayinla(e);
    const k2 = await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol);
    assert.deepEqual([k2.kilit?.sira, satir(k2, `nc-programi:${nc}`)?.kilitli, satir(k2, `nc-programi:${nc}`)?.durum], [2, 's3', 'sapma']);
    // İkinci program eklenir: yeni öğe onaylı sürümüyle girer, dokunulmayan program kilitli sürümünü korur (sapma kalır).
    const nc2 = (await sahip.tek<{ id: number }>(
      `INSERT INTO proses_nc_programi (malzeme_id, op_no, operasyon_id, ad, durum, surum, olusturan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 10, (SELECT id FROM rota_op_numarasi WHERE malzeme_id = $1 AND op_no = 10), 'ORN_DYL11.H', 'taslak', 1, $2, $2) RETURNING id`,
      [parca, acanId]))!.id;
    e = await taslak();
    await kod(acan, `${kaydet}${e.id}/kalem-kaydet`, kalem(e, [{ tur: 'nc-programi', eskiRevizyonId: null, yeniRevizyonId: nc2 }]), 400, /onaylı ya da doğrulanmış değil/);
    await sahip.sorgu("UPDATE proses_nc_programi SET durum = 'onayli', onaylayan_kisi_id = $2, onay = now() WHERE id = $1", [nc2, acanId]);
    e = await tamam(acan, 'POST', `${kaydet}${e.id}/kalem-kaydet`, kalem(e, [{ tur: 'nc-programi', eskiRevizyonId: null, yeniRevizyonId: nc2 }]));
    await yayinla(e);
    const k3 = await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol);
    assert.deepEqual([nc, nc2].map((id) => [satir(k3, `nc-programi:${id}`)?.kilitli, satir(k3, `nc-programi:${id}`)?.durum]), [['s3', 'sapma'], ['s1', 'uyumlu']]);
    // Son ECO onaylı s4'ü alır: sapma kapanır.
    e = await taslak();
    e = await tamam(acan, 'POST', `${kaydet}${e.id}/kalem-kaydet`, kalem(e, [{ tur: 'nc-programi', eskiRevizyonId: nc, yeniRevizyonId: nc, yeniSurum: 4 }]));
    await yayinla(e);
    const k4 = await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol);
    assert.deepEqual([satir(k4, `nc-programi:${nc}`)?.kilitli, satir(k4, `nc-programi:${nc}`)?.durum, k4.kilit?.sira], ['s4', 'uyumlu', 4]);
    e = await taslak();
    await kod(acan, `${kaydet}${e.id}/kalem-kaydet`, kalem(e, [{ tur: 'nc-programi', eskiRevizyonId: nc, yeniRevizyonId: nc, yeniSurum: 4 }]), 400, /zaten konfigürasyonda/);
    // Emirsiz konfigürasyon yalnız ilk kilittir ve sıra 1'dir (göç kısıtı).
    await assert.rejects(sahip.sorgu(
      "INSERT INTO degisiklik_yonetimi_konfigurasyon (malzeme_id, sira, proses_surumu, kaynak, kisi_id) VALUES ($1, 9, 1, 'ilk_kilit', $2)", [parca, acanId]), /ilk_kilit_sirasi/);
    await assert.rejects(sahip.sorgu(
      "INSERT INTO degisiklik_yonetimi_konfigurasyon (malzeme_id, sira, proses_surumu, kisi_id) VALUES ($1, 9, 1, $2)", [parca, acanId]), /kaynak_emri/);
  });

  test('3998-3/5: Proses kapısı kilide bakar; doğrulanmış NC onayda alacağı sürümle ECO ile girer; PFMEA ve 3B model kilitte ve ECO öğesi', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DYP-', 0) ON CONFLICT (onek) DO NOTHING");
    const parca = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dyp-1', 'mamul', 'DYP-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'dyp-1', com: { ad: 'Deneme kapı' } }), acanId]))!.no;
    const yol = `${K}/parca-revizyonlari/${parca}`;
    const satir = (c: ParcaRevizyonlariCevabi, anahtar: string) => c.satirlar.find((x) => x.anahtar === anahtar);
    const kilitleyen = tekIslemli.get('degisiklik-yonetimi.konfigurasyon-kilitle') ?? '';
    // Proses'in onay ve yayın yolu bu dosyanın dışındadır: program durumu ve PFMEA yayınları sahte çözücülerden.
    let program = { id: 930001, opNo: 10, ad: 'ORN_DYP10.H', surum: 2, durum: 'onayli' as 'onayli' | 'dogrulandi' };
    let yayinlar = [{ revizyon: 1, yayin: '2026-11-01T08:00:00.000Z' }];
    const oncekiNc = ncProgramCozucusuKaydet(() => Promise.resolve([program]));
    const oncekiPfmea = pfmeaYayinCozucusuKaydet(() => Promise.resolve(yayinlar));
    const nc = (surum: number) => ({ tur: 'nc-programi' as const, malzemeId: parca, revizyonId: program.id, surum, etiket: 'ORN_DYP10.H', kisiId: acanId });
    const pfmea = (revizyon: number) => ({ tur: 'pfmea' as const, malzemeId: parca, revizyonId: revizyon, surum: null, etiket: `Rev ${revizyon}`, kisiId: acanId });
    // 3B model (3998-5): parçaya bağlı model belgesi, yayında Rev 1 ve taslak Rev 2.
    const modelBelge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN-DYP.step', '3b-model', $1) RETURNING id", [acanId]))!.id;
    await sahip.sorgu("INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, 'malzemeler', $2, $3)", [modelBelge, parca, acanId]);
    const modelRev = async (sira: number): Promise<number> => {
      const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
      await sahip.sorgu('INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, $2, $3)', [ozet, 'step', acanId]);
      return (await sahip.tek<{ id: number }>(
        `INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, yukleyen_id) VALUES ($1, $2, $3, 'step', $4) RETURNING id`, [modelBelge, sira, ozet, acanId]))!.id;
    };
    const model1 = await modelRev(1);
    await sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'yayinda', yayinlayan_id = $2, yayinlandi = now() WHERE id = $1", [model1, acanId]);
    const model2 = await modelRev(2);
    const modelSatiri = (c: ParcaRevizyonlariCevabi) => satir(c, `model-3b:${modelBelge}`);
    try {
      // Kilitsiz parçada ayar Durdurur olsa da kapı serbest: karar kilide dayanır.
      assert.equal(await vt().tx((db) => kapi(true)(db, nc(3))), true);
      const k1 = await tamam<ParcaRevizyonlariCevabi>(kilitleyen, 'POST', `${yol}/ilk-kilit`);
      assert.deepEqual([satir(k1, 'pfmea')?.kilitli, satir(k1, 'pfmea')?.durum, satir(k1, `nc-programi:${program.id}`)?.kilitli], ['Rev 1', 'uyumlu', 's2']);
      assert.deepEqual([modelSatiri(k1)?.ad, modelSatiri(k1)?.durum, modelSatiri(k1)?.bekleyenler.length, modelSatiri(k1)?.kilitli === modelSatiri(k1)?.yururlukte],
        ['3B model ORN-DYP.step', 'uyumlu', 1, true]);
      // Kilitteki öğe ECO ister: ayar Durdurur'da durur, Geçer'de geçer ve günlüğe yazar.
      assert.equal(await vt().tx((db) => kapi(true)(db, nc(3))), false);
      assert.equal(await vt().tx((db) => kapi(true)(db, pfmea(2))), false);
      assert.equal(await vt().tx((db) => kapi(true)(db, { ...nc(1), revizyonId: 930002 })), true, 'kilitte olmayan ikinci program serbest');
      assert.equal(await vt().tx((db) => kapi(false)(db, nc(3))), true);
      const o = await vt().tx((db) => olaylar(db, { tur: 'kayitsiz_yururluk', ara: 'ORN_DYP10', sayfa: 1, sayfaBoyu: 50 } as Parameters<typeof olaylar>[1]));
      assert.deepEqual(o.satirlar.map((x) => [x.ilgili, x.alanlar['surum']]), [['proses', '3']]);
      // Doğrulanmış program onayda s3 alır: ECO o sürümü önceden taşır; PFMEA'nın sıradaki yayını Rev 2 aday.
      program = { ...program, durum: 'dogrulandi' };
      const adaylar = await tamam<OgeAdaylariCevabi>(acan, 'GET', `${K}/oge-adaylari/${parca}`);
      assert.deepEqual(adaylar.nc.map((c) => [c.kilitli, c.onayli, c.dogrulanan]), [[2, null, 3]]);
      assert.deepEqual(adaylar.turler.find((t) => t.tur === 'pfmea')?.adaylar.map((a) => [a.id, a.durum]), [[1, 'yayinda'], [2, 'yayın bekliyor']]);
      assert.deepEqual(adaylar.modeller.map((m) => [m.belgeId, m.kilitli?.id, m.adaylar.map((a) => a.id)]), [[modelBelge, model1, [model2, model1]]]);
      const a = await emreKadar('P2', [parca]);
      let e = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${a.id}/taslak-ac`, { surum: a.surum });
      const kalem = (x: EmirCevabi, ogeler: unknown[]) => ({
        kalemId: x.kalemler[0]?.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: null, eskiYeniyeUyar: null, yeniEskiyeUyar: null, ozet: 'Proses kapısı 3998-3',
        surum: x.surum, ogeler,
      });
      await kod(acan, `${K}/emirler/${e.id}/kalem-kaydet`, kalem(e, [{ tur: 'nc-programi', eskiRevizyonId: program.id, yeniRevizyonId: program.id, yeniSurum: 2 }]), 400, /onayda alacağı sürümü s3/);
      e = await tamam(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, kalem(e, [
        { tur: 'nc-programi', eskiRevizyonId: program.id, yeniRevizyonId: program.id, yeniSurum: 3 }, { tur: 'pfmea', eskiRevizyonId: 1, yeniRevizyonId: 2 },
        { tur: 'model-3b', eskiRevizyonId: model1, yeniRevizyonId: model2 },
      ]));
      assert.equal(await vt().tx((db) => kapi(true)(db, nc(3))), false, 'ECO yayına alınmadan kapı açılmaz');
      const y = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${e.id}/yayina-gonder`, { surum: e.surum });
      await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: y.surum });
      assert.equal(await vt().tx((db) => kapi(true)(db, nc(3))), true, 'yayındaki ECO bu sürümü getirir');
      assert.equal(await vt().tx((db) => kapi(true)(db, nc(4))), false, 'başka sürüm ECO\'da yok');
      assert.equal(await vt().tx((db) => kapi(true)(db, pfmea(2))), true);
      // Onay ve yayından sonra kilit ile bugün uyumlu.
      program = { ...program, durum: 'onayli', surum: 3 };
      yayinlar = [{ revizyon: 2, yayin: '2026-12-01T08:00:00.000Z' }, ...yayinlar];
      await sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'eski' WHERE id = $1", [model1]);
      await sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'yayinda', yayinlayan_id = $2, yayinlandi = now() WHERE id = $1", [model2, acanId]);
      const k2 = await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol);
      assert.deepEqual([satir(k2, `nc-programi:${program.id}`)?.kilitli, satir(k2, `nc-programi:${program.id}`)?.durum, satir(k2, 'pfmea')?.kilitli, satir(k2, 'pfmea')?.durum], ['s3', 'uyumlu', 'Rev 2', 'uyumlu']);
      assert.deepEqual([modelSatiri(k2)?.durum, modelSatiri(k2)?.bekleyenler], ['uyumlu', []]);
      assert.deepEqual(k2.gecmis.map((g) => g.ogeler.filter((o) => o.anahtar === `model-3b:${modelBelge}`).length), [1, 1], 'iki konfigürasyonda da model belgesi tek satır');
    } finally {
      ncProgramCozucusuKaydet(oncekiNc);
      pfmeaYayinCozucusuKaydet(oncekiPfmea);
    }
  });

  test('3998-4: kontrol planı yayını kilitte ve ECO öğesi; kapı kilide bakar; yayınlanmamış değişiklik bekleyen; bağsız null', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DYC-', 0) ON CONFLICT (onek) DO NOTHING");
    const parca = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dyc-1', 'mamul', 'DYC-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'dyc-1', com: { ad: 'Deneme kontrol planı' } }), acanId]))!.no;
    const yol = `${K}/parca-revizyonlari/${parca}`;
    const satir = (c: ParcaRevizyonlariCevabi) => c.satirlar.find((x) => x.anahtar === 'kontrol-plani');
    const kilitleyen = tekIslemli.get('degisiklik-yonetimi.konfigurasyon-kilitle') ?? '';
    // Kalite Merkezi'nin yayın yolu bu dosyanın dışındadır: yayınlar sahte çözücüden.
    let kp: KontrolPlaniYayinlari = {
      surumler: [{ revizyon: 1, resimAdi: 'ORN-DYK resim', cizimRevizyonu: 'A', yayin: '2026-11-01T08:00:00.000Z' }], yayinlanmamisDegisiklik: false,
    };
    const onceki = kontrolPlaniCozucusuKaydet(() => Promise.resolve(kp));
    const girdi = (revizyon: number) => ({ tur: 'kontrol-plani' as const, malzemeId: parca, revizyonId: revizyon, surum: null, etiket: `ORN-DYK Rev ${revizyon}`, kisiId: acanId });
    try {
      // Kilitsiz parçada kapı serbest; ilk kilit son yayını alır.
      assert.equal(await vt().tx((db) => kapi(true)(db, girdi(2))), true);
      // Kilitli ama kilidinde kontrol planı olmayan parça (3998-3/5 testinin parçası) da serbest, ayar Durdurur olsa da.
      const kpsizKilitli = (await sahip.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'dyp-1'"))!.no;
      assert.ok((await vt().tx((db) => sonKonfigurasyon(db, kpsizKilitli)))?.ogeler.every((x) => x.tur !== 'kontrol-plani'));
      assert.equal(await vt().tx((db) => kapi(true)(db, { ...girdi(2), malzemeId: kpsizKilitli })), true, 'kilitte kontrol planı yoksa serbest');
      const k1 = await tamam<ParcaRevizyonlariCevabi>(kilitleyen, 'POST', `${yol}/ilk-kilit`);
      assert.deepEqual([satir(k1)?.bagli, satir(k1)?.kaynakModul, satir(k1)?.kilitli, satir(k1)?.yururlukte, satir(k1)?.durum], [true, 'Kalite Merkezi', 'Rev 1', 'Rev 1', 'uyumlu']);
      // Kilitteyse ECO ister: Durdurur'da durur, Geçer'de geçer ve günlüğe Kalite Merkezi adına yazar.
      assert.equal(await vt().tx((db) => kapi(true)(db, girdi(2))), false);
      assert.equal(await vt().tx((db) => kapi(false)(db, girdi(2))), true);
      const o = await vt().tx((db) => olaylar(db, { tur: 'kayitsiz_yururluk', ara: 'ORN-DYK', sayfa: 1, sayfaBoyu: 50 } as Parameters<typeof olaylar>[1]));
      assert.deepEqual(o.satirlar.map((x) => [x.ilgili, x.alanlar['revizyonId']]), [['kalite-merkezi', '2']]);
      // Yayınlanmamış plan değişikliği bekleyen; sıradaki yayın Rev 2 aday.
      kp = { ...kp, yayinlanmamisDegisiklik: true };
      assert.deepEqual(satir(await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol))?.bekleyenler, ['yayınlanmamış değişiklik']);
      const adaylar = await tamam<OgeAdaylariCevabi>(acan, 'GET', `${K}/oge-adaylari/${parca}`);
      assert.deepEqual(adaylar.turler.find((t) => t.tur === 'kontrol-plani')?.adaylar.map((a) => [a.id, a.durum]), [[1, 'yayinda'], [2, 'yayın bekliyor']]);
      const a = await emreKadar('P2', [parca]);
      let e = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${a.id}/taslak-ac`, { surum: a.surum });
      e = await tamam(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, {
        kalemId: e.kalemler[0]?.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: null, eskiYeniyeUyar: null, yeniEskiyeUyar: null, ozet: 'Kontrol planı 3998-4',
        surum: e.surum, ogeler: [{ tur: 'kontrol-plani', eskiRevizyonId: 1, yeniRevizyonId: 2 }],
      });
      assert.equal(await vt().tx((db) => kapi(true)(db, girdi(2))), false, 'ECO yayına alınmadan kapı açılmaz');
      const y = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${e.id}/yayina-gonder`, { surum: e.surum });
      await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: y.surum });
      assert.equal(await vt().tx((db) => kapi(true)(db, girdi(2))), true, 'yayındaki ECO bu yayın numarasını getirir');
      assert.equal(await vt().tx((db) => kapi(true)(db, girdi(3))), false, 'başka yayın numarası ECO\'da yok');
      // Yayından sonra kilit ile bugün uyumlu; kilitteki Rev 1 iken yeni yayın gelirse sapma olurdu (ECO bunu kapattı).
      kp = { surumler: [{ revizyon: 2, resimAdi: 'ORN-DYK resim', cizimRevizyonu: 'A', yayin: '2026-12-01T08:00:00.000Z' }, ...kp.surumler], yayinlanmamisDegisiklik: false };
      const k2 = await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol);
      assert.deepEqual([satir(k2)?.kilitli, satir(k2)?.durum, satir(k2)?.bekleyenler], ['Rev 2', 'uyumlu', []]);
      kp = { ...kp, surumler: [{ ...kp.surumler[0]!, revizyon: 3 }, ...kp.surumler] };
      assert.equal(satir(await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol))?.durum, 'sapma', 'değişiklik emri olmadan yeni yayın sapma');
      // Bağ yoksa satır bağlı değil (null; uydurma revizyon yok).
      kontrolPlaniCozucusuKaydet(null);
      assert.deepEqual([satir(await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol))?.bagli, satir(await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol))?.yururlukte], [false, null]);
    } finally {
      kontrolPlaniCozucusuKaydet(onceki);
    }
  });
  test('3998-6-2: markalama tanımı sürümüyle kilitte ve ECO öğesi; kapı kilide bakar; okuma DY yetkisiyle; bağsız null', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DYM-', 0) ON CONFLICT (onek) DO NOTHING");
    const parca = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dym-1', 'mamul', 'DYM-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'dym-1', com: { ad: 'Deneme markalama' } }), acanId]))!.no;
    const yol = `${K}/parca-revizyonlari/${parca}`;
    const satir = (c: ParcaRevizyonlariCevabi, id = 950001) => c.satirlar.find((x) => x.anahtar === `markalama-tanimi:${id}`);
    const kilitleyen = tekIslemli.get('degisiklik-yonetimi.konfigurasyon-kilitle') ?? '';
    // Markalama'nın yazım yolu bu dosyanın dışındadır (markalama.test.ts MRK-U20): sürümler sahte çözücüden.
    const kayit = (surum: number, guncel: boolean, ek: Partial<MarkalamaSurumu> = {}): MarkalamaSurumu => ({
      tanimId: 950001, surum, opNo: 40, uretimEmriId: null, cizimRevizyonKodu: null, aktif: true, guncel, ...ek,
    });
    let surumler: MarkalamaSurumu[] = [kayit(3, true), kayit(2, false), kayit(1, true, { tanimId: 950002, opNo: 50, cizimRevizyonKodu: 'B', aktif: false })];
    const onceki = markalamaCozucusuKaydet(() => Promise.resolve(surumler));
    const girdi = (surum: number, tanimId = 950001) => ({ tur: 'markalama-tanimi' as const, malzemeId: parca, revizyonId: tanimId, surum, etiket: `ORN-DYM OP 40 sürüm ${surum}`, kisiId: acanId });
    try {
      // Kilitsiz parçada kapı serbest; ilk kilit etkin tanımları bugünkü sürümüyle alır, pasif tanım girmez.
      assert.equal(await vt().tx((db) => kapi(true)(db, girdi(4))), true);
      const k1 = await tamam<ParcaRevizyonlariCevabi>(kilitleyen, 'POST', `${yol}/ilk-kilit`);
      assert.deepEqual([satir(k1)?.bagli, satir(k1)?.kaynakModul, satir(k1)?.ad, satir(k1)?.kilitli, satir(k1)?.yururlukte, satir(k1)?.durum],
        [true, 'Markalama', 'Markalama OP40', 's3', 's3', 'uyumlu']);
      assert.equal(satir(k1, 950002), undefined, 'pasif ve kilitte olmayan tanım satır değil');
      const kilit = await vt().tx((db) => sonKonfigurasyon(db, parca));
      assert.deepEqual(kilit?.ogeler.filter((o) => o.tur === 'markalama-tanimi').map((o) => [o.revizyonId, o.surum]), [[950001, 3]]);
      // Kilitte olmayan tanım serbest; kilitteki tanımın yeni sürümü ECO ister: Durdurur'da durur, Geçer'de geçer ve günlüğe yazar.
      assert.equal(await vt().tx((db) => kapi(true)(db, girdi(2, 950002))), true);
      assert.equal(await vt().tx((db) => kapi(true)(db, girdi(4))), false);
      assert.equal(await vt().tx((db) => kapi(false)(db, girdi(4))), true);
      const o = await vt().tx((db) => olaylar(db, { tur: 'kayitsiz_yururluk', ara: 'ORN-DYM', sayfa: 1, sayfaBoyu: 50 } as Parameters<typeof olaylar>[1]));
      assert.deepEqual(o.satirlar.map((x) => [x.ilgili, x.alanlar['revizyonId'], x.alanlar['surum']]), [['markalama', '950001', '4']]);
      // Adaylar: tanım başına kilitteki, bugünkü ve kaydedilince alacağı sürüm; pasif tanım kilitte değilse yok. Okuma DY yetkisiyle (Risk N1).
      const adaylar = await tamam<OgeAdaylariCevabi>(acan, 'GET', `${K}/oge-adaylari/${parca}`);
      assert.deepEqual(adaylar.markalama, [{ tanimId: 950001, ad: 'Markalama OP40', kilitteMi: true, kilitli: 3, guncel: 3, sonraki: 4 }]);
      assert.equal((await cagir(tekIslemli.get('degisiklik-yonetimi.siniflandir') ?? '', 'GET', `${K}/oge-adaylari/${parca}`)).statusCode, 403);
      // ECO kalemi: başka parçanın tanımı ve geçersiz sürüm reddedilir; kaydedilince alacağı s4 taşınır.
      const a = await emreKadar('P2', [parca]);
      let e = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${a.id}/taslak-ac`, { surum: a.surum });
      const kalemGovdesi = (ogeler: unknown[]) => ({
        kalemId: e.kalemler[0]?.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: null, eskiYeniyeUyar: null, yeniEskiyeUyar: null, ozet: 'Markalama 3998-6-2',
        surum: e.surum, ogeler,
      });
      assert.equal((await cagir(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, kalemGovdesi([{ tur: 'markalama-tanimi', eskiRevizyonId: null, yeniRevizyonId: 959999, yeniSurum: 1 }]))).statusCode, 400);
      assert.equal((await cagir(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, kalemGovdesi([{ tur: 'markalama-tanimi', eskiRevizyonId: 950001, yeniRevizyonId: 950001, yeniSurum: 7 }]))).statusCode, 400);
      assert.equal((await cagir(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, kalemGovdesi([{ tur: 'markalama-tanimi', eskiRevizyonId: 950001, yeniRevizyonId: 950001, yeniSurum: 3 }]))).statusCode, 400, 'kilitteki sürüm değişiklik değil');
      e = await tamam(acan, 'POST', `${K}/emirler/${e.id}/kalem-kaydet`, kalemGovdesi([{ tur: 'markalama-tanimi', eskiRevizyonId: 950001, yeniRevizyonId: 950001, yeniSurum: 4 }]));
      assert.deepEqual(e.kalemler[0]?.ogeler.map((x) => [x.tur, x.eski?.id, x.yeni?.id, x.eskiSurum, x.yeniSurum]), [['markalama-tanimi', 950001, 950001, 3, 4]]);
      assert.equal(await vt().tx((db) => kapi(true)(db, girdi(4))), false, 'ECO yayına alınmadan kapı açılmaz');
      const y = await tamam<EmirCevabi>(acan, 'POST', `${K}/emirler/${e.id}/yayina-gonder`, { surum: e.surum });
      await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: y.surum });
      assert.equal(await vt().tx((db) => kapi(true)(db, girdi(4))), true, 'yayındaki ECO bu sürümü getirir');
      assert.equal(await vt().tx((db) => kapi(true)(db, girdi(5))), false, 'başka sürüm ECO\'da yok');
      // Yayın kilide s4 yazar; tanım henüz kaydedilmediyse bekleyen fark sapmadır, kaydedilince uyumlu.
      assert.deepEqual([satir(await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol))?.kilitli, satir(await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol))?.durum], ['s4', 'sapma']);
      surumler = [kayit(4, true), kayit(3, false), kayit(2, false)];
      assert.equal(satir(await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol))?.durum, 'uyumlu');
      // Bağ yoksa tek satır bağlı değil (null; uydurma sürüm yok).
      markalamaCozucusuKaydet(null);
      const bagsiz = (await tamam<ParcaRevizyonlariCevabi>(acan, 'GET', yol)).satirlar.find((x) => x.anahtar === 'markalama-tanimi');
      assert.deepEqual([bagsiz?.bagli, bagsiz?.yururlukte, bagsiz?.durum], [false, null, 'bagli_degil']);
    } finally {
      markalamaCozucusuKaydet(onceki);
    }
  });
  // 4944: kapanışın iki koşulu gerçek üretim emri ve seri kaydından; markalama kablolamayla bağlıdır (araclar/kablolama-yukle).
  async function kapanisParcasi(no: number): Promise<{ parca: number; rota: (harf: string, yururlukte?: boolean) => Promise<number>; emir: (g: EmirGirdisi) => Promise<{ id: number; no: string }>; seri: (emirId: number, sira: number) => Promise<number> }> {
    const { sahip } = ortam!;
    const kimlik = `dyx-${no}`;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DYX-', 0) ON CONFLICT (onek) DO NOTHING");
    const parca = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($3, 'mamul', 'DYX-', $4, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: kimlik, com: { ad: 'Deneme kapanış' } }), acanId, kimlik, no]))!.no;
    const tanim = (await sahip.tek<{ id: number }>(
      "INSERT INTO markalama_tanimi (malzeme_id, op_no, seri_sablonu, degistiren_kisi_id) VALUES ($1, 10, 'ORN-{SEQ:4}', $2) RETURNING id", [parca, acanId]))!.id;
    const tip = (await sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    return {
      parca,
      rota: async (harf, yururlukte = false) => (await sahip.tek<{ id: number }>(
        `INSERT INTO rota_revizyonu (id, malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme, yururluge_alan_kisi_id, yururluge_alma)
         OVERRIDING SYSTEM VALUE SELECT max(id) + 1, $1, 'mamul', $2, 'iptal', $3, $3, now(), CASE WHEN $4 THEN $3::int END, CASE WHEN $4 THEN now() END
           FROM rota_revizyonu RETURNING id`, [parca, harf, acanId, yururlukte]))!.id,
      emir: async (g) => {
        const e = (await sahip.tek<{ id: number; no: string }>(
          `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ('P-DYX', 'Deneme', 4, $1, $2, $3)
           RETURNING id, emir_no AS no`, [acanId, parca, g.rota]))!;
        await sahip.sorgu(
          `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, durum, baslama, bitis, saglam_adet)
           VALUES ($1, 1, 10, $2, 'Deneme', 'tamam', now(), now(), $3)`, [e.id, tip, g.saglam ?? 4]);
        if (g.bitti !== false) await sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 4 WHERE id = $1", [e.id]);
        return e;
      },
      seri: async (emirId, sira) => (await sahip.tek<{ id: number }>(
        `INSERT INTO markalama_birimi (seri_no, tanim_id, malzeme_id, uretim_emri_id, sira, durum, kisi_id) VALUES ($1, $2, $3, $4, $5, 'saglam', $6) RETURNING id`,
        [`ORN-${no}-${sira}`, tanim, parca, emirId, sira, acanId]))!.id,
    };
  }
  interface EmirGirdisi { rota: number | null; saglam?: number; bitti?: boolean }
  const kosul = (x: EmirCevabi, ad: string) => { const k = x.kapanisKosullari.find((y) => y.kosul === ad); return [k?.durum, k?.ayrinti]; };
  const ecnUygula = async (x: EmirCevabi): Promise<EmirCevabi> => {
    let y = x;
    for (const t of x.ecn?.teyitler ?? []) {
      for (const adim of ['okudum', 'uyguladim']) y = await tamam(tekIslemli.get(`degisiklik-yonetimi.ecn-teyit-${t.bolum}` as Islem) ?? '', 'POST', `${K}/emirler/${x.id}/ecn-teyit`, { bolum: t.bolum, adim });
    }
    return y;
  };

  test('4944: bütün kararlar ve teyitler tamamken yeni revizyonla biten iş olunca ECO kapanır; eski revizyonlu seri kapanışı tutar', async () => {
    const p = await kapanisParcasi(1);
    const [a, b] = [await p.rota('A'), await p.rota('B')];
    const once = await p.emir({ rota: a });
    await p.seri(once.id, 1);
    const e = await yayinaHazir(await emreKadar('P1', [p.parca]), { yeniRotaRevizyonuId: b });
    assert.deepEqual([kosul(e, 'uyumsuz_seri'), kosul(e, 'yeni_revizyonla_uretim')], [['bilinmiyor', 'Yayından sonra hesaplanır.'], ['bilinmiyor', 'Yayından sonra hesaplanır.']]);
    let x = await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: e.surum });
    x = await ecnUygula(x);
    // Yayından önce eski revizyonla bitmiş emir ve serisi uyumsuz değildir, ama yeni revizyonla üretim kanıtı da değildir.
    assert.deepEqual([kosul(x, 'uyumsuz_seri'), kosul(x, 'yeni_revizyonla_uretim'), x.fai[0]?.kanitVar], [['tamam', null], ['eksik', 'Yeni revizyonla biten operasyon yok.'], false]);
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/fai-onayla`, { faiId: x.fai[0]?.id, surum: x.surum });
    assert.equal(x.durum, 'dogrulama');
    await kod(onaylayan, `${K}/emirler/${e.id}/kapat`, { surum: x.surum }, 409, /Kapanış koşullarının hepsi/);

    // Yayından sonra eski revizyonla açılıp serisi markalanan emir.
    const eski = await p.emir({ rota: a });
    const eskiSeri = await p.seri(eski.id, 2);
    const oku = () => tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${e.id}`);
    assert.deepEqual(kosul(await oku(), 'uyumsuz_seri'), ['eksik', `Geçerliliğe uymayan seri var: ${eski.no}.`]);
    // Sağlamsız biten adım kanıt değildir.
    await p.emir({ rota: b, saglam: 0 });
    assert.equal(kosul(await oku(), 'yeni_revizyonla_uretim')[0], 'eksik');
    const yeni = await p.emir({ rota: b, bitti: false });
    await p.seri(yeni.id, 3);
    x = await oku();
    assert.deepEqual([kosul(x, 'yeni_revizyonla_uretim'), x.fai[0]?.kanitVar], [['tamam', null], true]);
    await kod(onaylayan, `${K}/emirler/${e.id}/kapat`, { surum: x.surum }, 409);
    // Uyumsuz seri hurdaya ayrılınca engel kalkar ve ECO imzayla kapanır.
    await ortam!.sahip.sorgu("UPDATE markalama_birimi SET durum = 'hurda' WHERE id = $1", [eskiSeri]);
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/kapat`, { aciklama: 'Doğrulandı', surum: x.surum });
    assert.deepEqual([x.durum, x.kapanis !== null, x.gecmis.at(-1)?.olay, x.gecmis.at(-1)?.imzaAnlami], ['kapandi', true, 'kapandi', IMZA_ANLAMLARI.kapandi]);
    await kod(onaylayan, `${K}/emirler/${e.id}/kapat`, { surum: x.surum }, 409);
  });

  test('4944: seri eşiği emrin kararıdır; "geçir" kararlı emirde karardan sonraki eski seri uymaz, "eskiyle tamamla"da uyar; geçirilen emrin eski işi kanıt olmaz', async () => {
    const { sahip } = ortam!;
    const p = await kapanisParcasi(10);
    const a = await p.rota('A');
    const istasyon = (await sahip.tek<{ id: number }>(
      `WITH m AS (INSERT INTO is_merkezi (kod, ad) VALUES ('DYXM', 'Deneme Merkezi') RETURNING id)
       INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) SELECT 'DYXI', 'Deneme İstasyonu', id, 'talasli' FROM m RETURNING id`))!.id;
    const acikEmir = async () => {
      const x = await p.emir({ rota: a, bitti: false });
      await sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now(), istasyon_id = $2 WHERE id = $1", [x.id, istasyon]);
      return x;
    };
    const [gecen, kalan] = [await acikEmir(), await acikEmir()];
    // Yeni rota, emirler açılıp ilk işleri yapıldıktan sonra yürürlüğe girer.
    const b = await p.rota('B', true);
    const e = await yayinaHazir(await emreKadar('P2', [p.parca]), { yeniRotaRevizyonuId: b });
    let x = await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: e.surum });
    // Yayınla karar arasında markalanan seriler.
    await p.seri(gecen.id, 1);
    await p.seri(kalan.id, 2);
    for (const [emir, kod2] of [[gecen, 'kalanlari_gecir'], [kalan, 'eskiyle_tamamla']] as const) {
      const k = x.kararlar.find((y) => y.hedef === 'emir' && y.hedefId === emir.id);
      x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/karar`, { kararId: k?.id, kod: kod2, surum: x.surum });
    }
    const oku = async (ad: string) => kosul(await tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${e.id}`), ad);
    assert.deepEqual(await oku('uyumsuz_seri'), ['tamam', null], 'karardan önceki seriler');
    const sonraki = await p.seri(gecen.id, 3);
    await p.seri(kalan.id, 4);
    const uymayan = `Geçerliliğe uymayan seri var: ${gecen.no}. Kararı "yeni revizyona geçir" olan emrin`;
    assert.deepEqual(await oku('uyumsuz_seri'), ['eksik', `${uymayan} rotası hâlâ eski (${gecen.no}); emre yenisini geçirin.`]);
    const kol = await p.emir({ rota: a, saglam: 0, bitti: false });
    await sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [kol.id, gecen.id]);
    assert.match(String((await oku('uyumsuz_seri'))[1]), /revizyonu artık değiştirilemez/, 'bölünmüş emre rota geçirilemez');
    await sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = NULL, bolunme_sira = NULL WHERE id = $1', [kol.id]);
    await sahip.sorgu("UPDATE markalama_birimi SET durum = 'hurda' WHERE id = $1", [sonraki]);
    assert.deepEqual(await oku('uyumsuz_seri'), ['tamam', null]);

    // Emir yeni rotaya geçirilir; yayından önce biten adımı yeni revizyonla üretim değildir, sonra başlayıp biten adımı öyledir.
    await sahip.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = $2 WHERE id = $1', [gecen.id, b]);
    assert.equal((await oku('yeni_revizyonla_uretim'))[0], 'eksik');
    await sahip.sorgu(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, durum, baslama, bitis, saglam_adet)
       SELECT uretim_emri_id, 2, 20, operasyon_tipi_id, ad, 'tamam', now(), now(), 4 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1`, [gecen.id]);
    assert.equal((await oku('yeni_revizyonla_uretim'))[0], 'tamam');
  });

  test('4944: revizyonu yazılmamış emirin serisi bilinmiyor der; kalan tek engel ECN ise yönetici gerekçeyle kapatır, bekleyen teyit kapanır', async () => {
    await vt().tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    const p = await kapanisParcasi(2);
    const [a, b] = [await p.rota('A'), await p.rota('B')];
    assert.ok(a < b);
    const e = await yayinaHazir(await emreKadar('P2', [p.parca]), { yeniRotaRevizyonuId: b });
    let x = await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tarih', tarih: '2020-01-01' }, surum: e.surum });
    const oku = () => tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${e.id}`);
    const rotasiz = await p.emir({ rota: null });
    const seri = await p.seri(rotasiz.id, 1);
    x = await oku();
    assert.deepEqual([kosul(x, 'uyumsuz_seri'), kosul(x, 'yeni_revizyonla_uretim')], [
      ['bilinmiyor', `Hangi revizyonla yapıldığı bilinmeyen seri var: ${rotasiz.no}.`], ['bilinmiyor', 'Biten işlerin hangi revizyonla yapıldığı kayıtlı değil.']]);
    // Teyit bekleyen bölüm ve oluşamayacak kanıt birlikte aşılabilir; ama yalnız yöneticinin isteğiyle.
    assert.equal(x.gerekceyleKapanir, true);
    assert.equal((await tamam<EmirCevabi>(tekIslemli.get('degisiklik-yonetimi.kapat') ?? '', 'GET', `${K}/emirler/${e.id}`)).gerekceyleKapanir, false);
    await ortam!.sahip.sorgu("UPDATE markalama_birimi SET durum = 'hurda' WHERE id = $1", [seri]);
    await p.emir({ rota: b });
    x = await oku();
    assert.equal(x.gerekceyleKapanir, true);
    await kod(onaylayan, `${K}/emirler/${e.id}/kapat`, { surum: x.surum }, 409);
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/kapat`, { gerekceyle: true, aciklama: 'Bölümler toplantıda bilgilendirildi', surum: x.surum });
    assert.equal(x.durum, 'kapandi');
    assert.match(x.gecmis.at(-1)?.ozet ?? '', /yönetici kararıyla aşıldı/);
    const teyitGorevi = (await ortam!.sahip.tek<{ acik: number; toplam: number }>(
      "SELECT count(*) FILTER (WHERE yapildi IS NULL)::int AS acik, count(*)::int AS toplam FROM bildirim_kaydi WHERE tekil_anahtar = 'degisiklik-yonetimi.ecn-uretim:' || $1", [String(e.id)]))!;
    assert.deepEqual([teyitGorevi.acik, teyitGorevi.toplam > 0], [0, true], 'aşılan ECN teyidinin görevi de kapanır');
  });

  test('4944 a: revizyonu yazılmamış işle ve eski rotayla bitmiş emrin serisiyle takılı ECO yönetici gerekçesiyle kapanır; doğrulanmayan kayıtta kalır', async () => {
    const p = await kapanisParcasi(12);
    const [a, b] = [await p.rota('A'), await p.rota('B')];
    const e = await yayinaHazir(await emreKadar('P2', [p.parca]), { yeniRotaRevizyonuId: b });
    let x = await ecnUygula(await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: e.surum }));
    const oku = () => tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${e.id}`);
    // Eski rotayla açılmış emir hâlâ açıkken rotası geçirilebilir: aşılmaz.
    const eski = await p.emir({ rota: a, bitti: false });
    await p.seri(eski.id, 1);
    const rotasiz = await p.emir({ rota: null });
    await p.seri(rotasiz.id, 2);
    x = await oku();
    assert.deepEqual([kosul(x, 'uyumsuz_seri')[0], kosul(x, 'yeni_revizyonla_uretim')[0], x.gerekceyleKapanir], ['eksik', 'bilinmiyor', false]);
    await kod(onaylayan, `${K}/emirler/${e.id}/kapat`, { gerekceyle: true, aciklama: 'ORN- gerekçe', surum: x.surum }, 409, /Kapanış koşullarının hepsi/);
    await ortam!.sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 4 WHERE id = $1", [eski.id]);
    x = await oku();
    assert.equal(x.gerekceyleKapanir, true);
    await kod(onaylayan, `${K}/emirler/${e.id}/kapat`, { surum: x.surum }, 409);
    await kod(onaylayan, `${K}/emirler/${e.id}/kapat`, { gerekceyle: true, surum: x.surum }, 400, /gerekçe/);
    await kod(tekIslemli.get('degisiklik-yonetimi.kapat') ?? '', `${K}/emirler/${e.id}/kapat`, { gerekceyle: true, aciklama: 'ORN- gerekçe', surum: x.surum }, 403);
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/kapat`, { gerekceyle: true, aciklama: 'ORN- eski işin kaydı yok', surum: x.surum });
    const son = x.gecmis.at(-1);
    assert.deepEqual([x.durum, son?.olay, son?.imzaAnlami, son?.aciklama], ['kapandi', 'kapandi', GEREKCEYLE_KAPANIS_IMZASI, 'ORN- eski işin kaydı yok']);
    assert.equal(son?.ozet, 'Değişiklik emri kapandı; yönetici kararıyla aşıldı: '
      + `seri uygunluğu (Geçerliliğe uymayan seri var: ${eski.no}), yeni revizyonla üretim (Biten işlerin hangi revizyonla yapıldığı kayıtlı değil)`);
    const olay = await tamam<OlayListeCevabi>(onaylayan, 'GET', `${K}/olaylar?tur=emir_kapandi&ara=${x.no}`);
    assert.deepEqual(olay.satirlar.map((o) => o.alanlar), [{
      dogrulanmayan: `Geçerliliğe uymayan seri: ${eski.no}; Hangi revizyonla yapıldığı bilinmeyen seri: ${rotasiz.no}; Biten işlerin hangi revizyonla yapıldığı kayıtlı değil`,
    }]);
  });

  test('DY-29: kanıtı hâlâ oluşabilecek seri aşılmaz: geçirilebilir ya da üretilmemiş bileşen, rotası yazılmamış açık emir; engel kalmadıysa kapanış olağandır', async () => {
    const { sahip } = ortam!;
    const oku = async (id: number) => { const x = await tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${id}`); return [kosul(x, 'uyumsuz_seri')[0], kosul(x, 'yeni_revizyonla_uretim')[0], x.gerekceyleKapanir]; };
    const besle = (alt: number, ust: number) => sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.1' WHERE id = $1", [alt, ust]);
    const uretilmedi = (id: number) => sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL, bitis = NULL, saglam_adet = NULL WHERE uretim_emri_id = $1", [id]);
    const [urun, bilesen] = [await kapanisParcasi(21), await kapanisParcasi(22)];
    const urunRotasi = await urun.rota('A');
    const [a, b] = [await bilesen.rota('A'), await bilesen.rota('B')];
    const e = await yayinaHazir(await emreKadar('P2', [bilesen.parca]), { yeniRotaRevizyonuId: b });
    await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'seri', sonUrunMalzemeId: urun.parca, ilkSeri: 1 }, surum: e.surum });
    const uygun = await urun.emir({ rota: urunRotasi });
    await urun.seri(uygun.id, 1);
    await besle((await bilesen.emir({ rota: b })).id, uygun.id);
    const son = await urun.emir({ rota: urunRotasi, bitti: false });
    const seri = await urun.seri(son.id, 2);
    await besle((await bilesen.emir({ rota: a, bitti: false })).id, son.id);
    assert.deepEqual(await oku(e.id), ['eksik', 'tamam', false], 'açık bileşen emrinin rotası geçirilebilir');
    const iptal = await bilesen.emir({ rota: a, bitti: false });
    await uretilmedi(iptal.id);
    await besle(iptal.id, son.id);
    await sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [iptal.id]);
    assert.deepEqual(await oku(e.id), ['eksik', 'tamam', false], 'üretimsiz iptal edilen bileşen emri aşmayı açmaz');
    await sahip.sorgu("UPDATE markalama_birimi SET durum = 'hurda' WHERE id = $1", [seri]);
    const bekleyen = await urun.emir({ rota: urunRotasi, bitti: false });
    await urun.seri(bekleyen.id, 3);
    const acilan = await bilesen.emir({ rota: b, bitti: false });
    await uretilmedi(acilan.id);
    await besle(acilan.id, bekleyen.id);
    assert.deepEqual(await oku(e.id), ['bilinmiyor', 'tamam', false], 'açık bileşen emri daha üretilmedi');

    const p = await kapanisParcasi(23);
    const yeniRota = await p.rota('B');
    const f = await yayinaHazir(await emreKadar('P2', [p.parca]), { yeniRotaRevizyonuId: yeniRota });
    let x = await ecnUygula(await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${f.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: f.surum }));
    await p.emir({ rota: yeniRota });
    const rotasiz = await p.emir({ rota: null, bitti: false });
    await p.seri(rotasiz.id, 1);
    assert.deepEqual(await oku(f.id), ['bilinmiyor', 'tamam', false], 'açık emre rota hâlâ yazılabilir');
    await sahip.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = $2 WHERE id = $1', [rotasiz.id, yeniRota]);
    // Pencere açıkken son engel kalkarsa gerekçeli istek olağan kapanıştır: "aşıldı" yazılmaz, imza doğrulandı der.
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${f.id}/kapat`, { gerekceyle: true, aciklama: 'ORN- gerekçe', surum: x.surum });
    assert.deepEqual([x.gecmis.at(-1)?.ozet, x.gecmis.at(-1)?.imzaAnlami], ['Değişiklik emri kapandı', IMZA_ANLAMLARI.kapandi]);
  });

  test('4944: seri geçerliliğinde sınırdan başlayan seri yeni revizyonla ve emri bitmiş olmalı; sınırın altındaki eski seri uyumludur', async () => {
    const p = await kapanisParcasi(3);
    const [a, b] = [await p.rota('A'), await p.rota('B')];
    const eski = await p.emir({ rota: a });
    for (const sira of [1, 9]) await p.seri(eski.id, sira);
    const e = await yayinaHazir(await emreKadar('P2', [p.parca]), { yeniRotaRevizyonuId: b });
    let x = await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'seri', sonUrunMalzemeId: p.parca, ilkSeri: 10 }, surum: e.surum });
    x = await ecnUygula(x);
    assert.deepEqual([kosul(x, 'uyumsuz_seri')[0], kosul(x, 'yeni_revizyonla_uretim')[0]], ['tamam', 'eksik']);
    const oku = () => tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${e.id}`);
    const yeni = await p.emir({ rota: b, bitti: false });
    await p.seri(yeni.id, 10);
    assert.deepEqual(kosul(await oku(), 'yeni_revizyonla_uretim'), ['eksik', 'Yeni revizyonlu serinin üretim emri bitmedi.']);
    const tasan = await p.seri(eski.id, 11);
    assert.deepEqual(kosul(await oku(), 'uyumsuz_seri'), ['eksik', `Geçerliliğe uymayan seri var: ${eski.no}.`]);
    await ortam!.sahip.sorgu("UPDATE markalama_birimi SET durum = 'hurda' WHERE id = $1", [tasan]);
    await ortam!.sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 4 WHERE id = $1", [yeni.id]);
    x = await oku();
    x = await tamam(onaylayan, 'POST', `${K}/emirler/${e.id}/kapat`, { surum: x.surum });
    assert.equal(x.durum, 'kapandi');
  });

  test('4944: bileşen değişikliğinde son ürünün serisi bileşen emrinden okunur; bileşeni stoktan gelen emirde bilinmiyor', async () => {
    const { sahip } = ortam!;
    const urun = await kapanisParcasi(4);
    const bilesen = await kapanisParcasi(5);
    const urunRotasi = await urun.rota('A');
    const [a, b] = [await bilesen.rota('A'), await bilesen.rota('B')];
    const e = await yayinaHazir(await emreKadar('P2', [bilesen.parca]), { yeniRotaRevizyonuId: b });
    await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'seri', sonUrunMalzemeId: urun.parca, ilkSeri: 1 }, surum: e.surum });
    const oku = () => tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${e.id}`);
    const besle = (alt: number, ust: number) => sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.1' WHERE id = $1", [alt, ust]);
    const stoktan = await urun.emir({ rota: urunRotasi, bitti: false });
    const seri = await urun.seri(stoktan.id, 1);
    assert.deepEqual([kosul(await oku(), 'uyumsuz_seri')[0], (await oku()).gerekceyleKapanir], ['bilinmiyor', false], 'son ürün emri açık: bileşen emri hâlâ bağlanabilir');
    await sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 4 WHERE id = $1", [stoktan.id]);
    assert.equal((await oku()).gerekceyleKapanir, true, 'stoktan gelen bileşenin revizyonu artık belli olamaz');
    assert.deepEqual([kosul(await oku(), 'uyumsuz_seri')[0], kosul(await oku(), 'yeni_revizyonla_uretim')[0]], ['bilinmiyor', 'bilinmiyor']);
    await besle((await bilesen.emir({ rota: a })).id, stoktan.id);
    assert.deepEqual(kosul(await oku(), 'uyumsuz_seri'), ['eksik', `Geçerliliğe uymayan seri var: ${stoktan.no}.`]);
    await sahip.sorgu("UPDATE markalama_birimi SET durum = 'hurda' WHERE id = $1", [seri]);
    const yeni = await urun.emir({ rota: urunRotasi });
    await urun.seri(yeni.id, 2);
    await besle((await bilesen.emir({ rota: b })).id, yeni.id);
    assert.deepEqual([kosul(await oku(), 'uyumsuz_seri'), kosul(await oku(), 'yeni_revizyonla_uretim')], [['tamam', null], ['tamam', null]]);
    // DY-29: eski rotayla bitmiş bileşen son ürünün içindedir; serisi artık yeni olamaz, yönetici gerekçeyle kapatabilir.
    await sahip.sorgu("UPDATE markalama_birimi SET durum = 'saglam' WHERE id = $1", [seri]);
    assert.deepEqual([kosul(await oku(), 'uyumsuz_seri')[0], (await oku()).gerekceyleKapanir], ['eksik', true]);
    await sahip.sorgu("UPDATE markalama_birimi SET durum = 'hurda' WHERE id = $1", [seri]);
    // "İptal et, yenisini aç": üretimsiz iptal edilen eski revizyonlu bileşen emri seriyi uyumsuz yapmaz.
    const iptal = await bilesen.emir({ rota: a, bitti: false });
    await besle(iptal.id, yeni.id);
    assert.equal(kosul(await oku(), 'uyumsuz_seri')[0], 'eksik');
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL, bitis = NULL, saglam_adet = NULL WHERE uretim_emri_id = $1", [iptal.id]);
    await sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [iptal.id]);
    assert.equal(kosul(await oku(), 'uyumsuz_seri')[0], 'tamam');
    // İlk adımı bitip son adımı yapılmadan iptal edilen emirden de bitmiş parça çıkmamıştır.
    const yarim = await bilesen.emir({ rota: a, bitti: false });
    await sahip.sorgu(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad)
       SELECT uretim_emri_id, 2, 20, operasyon_tipi_id, ad FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1`, [yarim.id]);
    await besle(yarim.id, yeni.id);
    assert.equal(kosul(await oku(), 'uyumsuz_seri')[0], 'eksik', 'açıkken');
    await sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [yarim.id]);
    assert.equal(kosul(await oku(), 'uyumsuz_seri')[0], 'tamam', 'iptal edilince');
    // Yeni revizyonlu bileşen emri açık ama hiç üretilmemiş: seri o emirden gelmemiştir.
    const beklenen = await urun.emir({ rota: urunRotasi });
    await urun.seri(beklenen.id, 3);
    const acilan = await bilesen.emir({ rota: b, bitti: false });
    await besle(acilan.id, beklenen.id);
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL, bitis = NULL, saglam_adet = NULL WHERE uretim_emri_id = $1", [acilan.id]);
    assert.deepEqual(kosul(await oku(), 'uyumsuz_seri'), ['bilinmiyor', `Hangi revizyonla yapıldığı bilinmeyen seri var: ${beklenen.no}.`]);
    assert.equal((await oku()).gerekceyleKapanir, false, 'bileşen emri sürüyor');
    await sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [acilan.id]);
    assert.equal((await oku()).gerekceyleKapanir, true, 'bileşen artık üretilmeyecek');
  });

  test('4944: NC değişikliğinde yayından önce yapılıp sonra markalanan seri eskidir; dağıtılan ana emrin serisi de denetlenir', async (t) => {
    const { sahip } = ortam!;
    const p = await kapanisParcasi(9);
    const rota = await p.rota('A');
    const oncekiIs = await p.emir({ rota });
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET baslama = now() - interval '5 days', bitis = now() - interval '5 days' WHERE uretim_emri_id = $1", [oncekiIs.id]);
    // NC öğesi parçanın onaylı programı olmalı: sahte çözücüden gelir.
    const onceki = ncProgramCozucusuKaydet(() => Promise.resolve([{ id: 910001, opNo: 10, ad: 'ORN_OP10.H', surum: 1, durum: 'onayli' as const }]));
    t.after(() => { ncProgramCozucusuKaydet(onceki); });
    const e = await yayinaHazir(await emreKadar('P2', [p.parca]), { yeniRotaRevizyonuId: null, ogeler: [{ tur: 'nc-programi', eskiRevizyonId: null, yeniRevizyonId: 910001 }] });
    await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'seri', sonUrunMalzemeId: p.parca, ilkSeri: 1 }, surum: e.surum });
    const oku = async () => { const x = await tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${e.id}`); return [kosul(x, 'uyumsuz_seri'), kosul(x, 'yeni_revizyonla_uretim')[0]]; };
    await p.seri(oncekiIs.id, 1);
    const uymayan = [['eksik', `Geçerliliğe uymayan seri var: ${oncekiIs.no}.`], 'eksik'];
    assert.deepEqual(await oku(), uymayan);
    await sahip.sorgu('UPDATE uretim_emri SET ust_kayit = true WHERE id = $1', [oncekiIs.id]);
    assert.deepEqual(await oku(), uymayan, 'partilere dağıtılınca da');
    await sahip.sorgu("UPDATE markalama_birimi SET durum = 'hurda' WHERE uretim_emri_id = $1", [oncekiIs.id]);
    await p.seri((await p.emir({ rota })).id, 2);
    assert.deepEqual(await oku(), [['tamam', null], 'tamam']);
  });

  test('4944 a: üretimi süren emrin serisi iş bitince belli olur; yönetici o arada gerekçeyle kapatamaz', async (t) => {
    const { sahip } = ortam!;
    const p = await kapanisParcasi(13);
    const rota = await p.rota('A');
    const onceki = ncProgramCozucusuKaydet(() => Promise.resolve([{ id: 910002, opNo: 10, ad: 'ORN_OP10.H', surum: 1, durum: 'onayli' as const }]));
    t.after(() => { ncProgramCozucusuKaydet(onceki); });
    const e = await yayinaHazir(await emreKadar('P2', [p.parca]), { yeniRotaRevizyonuId: null, ogeler: [{ tur: 'nc-programi', eskiRevizyonId: null, yeniRevizyonId: 910002 }] });
    await ecnUygula(await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: e.surum }));
    const oku = async () => { const x = await tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${e.id}`); return [kosul(x, 'uyumsuz_seri')[0], kosul(x, 'yeni_revizyonla_uretim')[0], x.gerekceyleKapanir]; };
    await p.emir({ rota });
    const suren = await p.emir({ rota, bitti: false });
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', bitis = NULL, saglam_adet = NULL WHERE uretim_emri_id = $1", [suren.id]);
    await p.seri(suren.id, 1);
    assert.deepEqual(await oku(), ['bilinmiyor', 'tamam', false]);
    const x = await tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${e.id}`);
    await kod(onaylayan, `${K}/emirler/${e.id}/kapat`, { gerekceyle: true, aciklama: 'ORN- gerekçe', surum: x.surum }, 409, /Kapanış koşullarının hepsi/);
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = now(), saglam_adet = 4 WHERE uretim_emri_id = $1", [suren.id]);
    assert.equal((await oku())[0], 'tamam');
  });

  test('4944: çizim değişikliğinde emre sabitlenen çizim revizyonu; taslak çizimle üretim kanıtı olmaz; yeni parça numarasında yeni kartın üretimi', async () => {
    const { sahip } = ortam!;
    const p = await kapanisParcasi(6);
    const belge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN-RES-4944', 'teknik-resim', $1) RETURNING id", [acanId]))!.id;
    await sahip.sorgu("INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, 'malzemeler', $2, $3)", [belge, p.parca, acanId]);
    const cizim = async (sira: number): Promise<number> => {
      const ozet = String(sira).repeat(4).padEnd(64, '4');
      await sahip.sorgu('INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, $2, $3)', [ozet, 'pdf', acanId]);
      const id = (await sahip.tek<{ id: number }>(
        `INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, yukleyen_id) VALUES ($1, $2, $3, 'pdf', $4) RETURNING id`, [belge, sira, ozet, acanId]))!.id;
      await sahip.sorgu('INSERT INTO belge_merkezi_onizleme (revizyon_id, kare, ozet, kisi_id) VALUES ($1, 0, $2, $3)', [id, ozet, acanId]);
      return id;
    };
    const yayinda = (id: number) => sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'yayinda', yayinlayan_id = $2, yayinlandi = now() WHERE id = $1", [id, acanId]);
    const c1 = await cizim(1);
    await yayinda(c1);
    const c2 = await cizim(2);
    const cizimleAc = async (cizimId: number): Promise<void> => {
      const { id } = await p.emir({ rota: null });
      await sahip.sorgu("UPDATE uretim_emri SET parca_cizim_belge_id = $2, parca_cizim_revizyon_id = $3, parca_revizyon_kodu = 'A' WHERE id = $1", [id, belge, cizimId]);
    };
    const e = await yayinaHazir(await emreKadar('D2', [p.parca]), { yeniCizimRevizyonuId: c2, yeniRotaRevizyonuId: null });
    await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: e.surum });
    const uretim = async () => kosul(await tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${e.id}`), 'yeni_revizyonla_uretim')[0];
    await cizimleAc(c1);
    assert.equal(await uretim(), 'eksik', 'yeni çizim taslak');
    // DY-35: taslak çizim kendi sayfasında yayınlanana kadar listelenir.
    const bekleyen = async () => (await tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${e.id}`)).yayinBekleyen.map((y) => [y.tur, y.belgeId, y.etiket !== null]);
    assert.deepEqual(await bekleyen(), [['cizim', belge, true]]);
    await sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'eski' WHERE id = $1", [c1]);
    await yayinda(c2);
    assert.deepEqual(await bekleyen(), []);
    assert.equal(await uretim(), 'eksik', 'biten iş eski çizimle');
    await cizimleAc(c2);
    assert.equal(await uretim(), 'tamam');

    const eskiParca = await kapanisParcasi(7);
    const yAcik = await emreKadar('D2', [eskiParca.parca]);
    // Yeni kart henüz yok; kodu eskisinin bir sonrası olacak (aynı önek, sıra 7 ve 8).
    const yeniKod = (yAcik.kalemler[0]?.malzeme.kod ?? '').replace(/7$/, '8');
    assert.match(yeniKod, /^DYX-.*8$/);
    const y = await yayinaHazir(yAcik, { yeniRotaRevizyonuId: null, eskiYeniyeUyar: 'hayir', yeniParcaNo: yeniKod });
    await tamam<EmirCevabi>(onaylayan, 'POST', `${K}/emirler/${y.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: y.surum });
    const yOku = async () => kosul(await tamam<EmirCevabi>(onaylayan, 'GET', `${K}/emirler/${y.id}`), 'yeni_revizyonla_uretim')[0];
    await eskiParca.emir({ rota: null });
    assert.equal(await yOku(), 'eksik', 'eski numaranın üretimi kanıt değil');
    const yeniParca = await kapanisParcasi(8);
    await yeniParca.emir({ rota: null });
    assert.equal(await yOku(), 'tamam');
  });

  test('4206 D2b-2b malzemenin değişiklikleri: emir her durumda (kapanan ve son ürün geçerliliği dahil), talep yalnız açıkken; başka malzeme yok; toplam ve liste aynı küme, sınırlı', async () => {
    const burc = (await vt().tx((db) => ornekMalzemeNo(db, 'burc'))) ?? 0;
    const sahip = ortam!.sahip;
    const e1 = await emreKadar('P2', [burc]);
    const e2 = await emreKadar('P2', [burc]);
    // Kapanış akışı başka testlerde; burada yalnız kapanmış emrin listelendiği ölçülür (yayın alanları kısıt gereği dolu).
    await sahip.sorgu(`UPDATE degisiklik_yonetimi_emir SET durum = 'kapandi', kapanis = current_date, gecerlilik_turu = 'tum', yayin_zamani = now(),
      karar_kaynagi_bagli = false WHERE id = $1`, [e2.id]);
    const e3 = await emreKadar('P2', [mil]);
    await sahip.sorgu("UPDATE degisiklik_yonetimi_emir SET gecerlilik_turu = 'seri', gecerlilik_son_urun_id = $2, gecerlilik_ilk_seri = 1 WHERE id = $1", [e3.id, burc]);
    const acik = await talepAc({ malzemeIdleri: [burc], baslik: 'ORN- açık talep' });
    let ret = await talepAc({ malzemeIdleri: [burc] });
    ret = await tamam(acan, 'POST', `${K}/talepler/${ret.id}/siniflandir`, { sinif: 'P2', aciliyet: 'normal', cevaplar: { cizim: 'hayir', fff: null, proses: 'hayir', sure: 'hayir' }, surum: ret.surum });
    ret = await tamam(acan, 'POST', `${K}/talepler/${ret.id}/etki-analizi`, { ...ETKISIZ, surum: ret.surum });
    await kurulImzasi(ret.id, 'uretim', { karar: 'ret', aciklama: 'ORN- gerek yok' });
    const geri = await talepAc({ malzemeIdleri: [burc] });
    await tamam(acan, 'POST', `${K}/talepler/${geri.id}/geri-cek`, { aciklama: 'ORN- vazgeçildi', surum: geri.surum });
    await emreKadar('P2', [mil]);
    const tum = await vt().tx((db) => malzemeninDegisiklikleri(db, burc, 50));
    // Emir sonra talep, en yeni önce; emre dönen talepler (emir_acildi) emir satırıyla görünür, ayrıca yok.
    assert.deepEqual(tum.kayitlar.map((x) => [x.tur, x.no, x.durum, x.kapanis !== null]), [
      ['emir', e3.no, e3.durum, false], ['emir', e2.no, 'kapandi', true], ['emir', e1.no, e1.durum, false], ['talep', acik.no, 'gonderildi', false],
    ]);
    assert.equal(tum.toplam, 4);
    assert.ok(tum.kayitlar.every((x) => /^\d{4}-\d{2}-\d{2}T/.test(x.acilis)));
    assert.equal(tum.kayitlar.find((x) => x.tur === 'talep')?.baslik, 'ORN- açık talep');
    const iki = await vt().tx((db) => malzemeninDegisiklikleri(db, burc, 2));
    assert.deepEqual([iki.toplam, iki.kayitlar.map((x) => x.no)], [4, [e3.no, e2.no]]);
    assert.deepEqual(await vt().tx((db) => malzemeninDegisiklikleri(db, cubuk, 50)), { toplam: 0, kayitlar: [] });
  });
});
