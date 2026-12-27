import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { kategoriKalemi } from '#paylasilan/finans-motor/donustur.ts';
import { BUTCE_DISI_KATEGORILER, GIDER_KATEGORILERI, type Belge } from '#paylasilan/sozlesme/finans.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { birimCozucusuKaydet } from './yil-butcesi/servis.ts';

// Firmalar, departmanlar, hesaplar ve tutarlar uydurmadır.
const PAROLA = 'dogru-parola-1';
const TARIH = '2026-11-10';
interface Cevap<T = unknown> { durum: number; govde: T }

test('4947 madde 22: bütçe dışı ve satış iadesi kategorisinden başka her giderin bütçe kalemi vardır', () => {
  assert.deepEqual(GIDER_KATEGORILERI.filter((k) => kategoriKalemi(k) === null).sort(), [...BUTCE_DISI_KATEGORILER, 'satis_iadesi'].sort());
});

describe('4947 madde 22: gider belgesinde birim ve bütçe kalemi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let birim = 0;
  let oteki = 0;
  const cerez = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerez.get(kim) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const yaz = <T = unknown>(yol: string, govde: unknown, kim = 'muhasebe') => istek<T>(kim, 'POST', yol, govde);
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, `${c.durum} ${JSON.stringify(c.govde)}`); return c.govde; };

  let sayac = 0;
  async function firma(): Promise<number> {
    return tamam(await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: `Deneme Firma ${(sayac += 1)}`, tur: 'ikisi' })).firma.id;
  }
  async function hesap(paraBirimi = 'TRY'): Promise<number> {
    return tamam(await yaz<{ hesap: { id: number } }>('/finans/hesaplar/ekle', { ad: `Deneme Hesap ${(sayac += 1)}`, tur: 'banka', paraBirimi, acilisBakiyesi: 1000000, acilisTarihi: '2026-01-01' })).hesap.id;
  }
  const fatura = (firmaId: number, ek: Record<string, unknown> = {}) => ({ yon: 'gider', kategori: 'mal_alimi', firmaId, belgeTarihi: TARIH, vade: '2026-12-10', tutar: 100, kdvOrani: 0, ...ek });

  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${kullaniciAdi}`]);
    const yr = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yr) throw new Error('rol');
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, i]);
    await vt().tx(async (db) => { const k = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }); await rolAta(db, yoneticiId, k, rol.id); await rolAl(db, yoneticiId, k, yr.id); });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    ortam = await testVeritabaniKur('butce_alani');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez.set('yonetici', String(c.headers['set-cookie']).split(';')[0] ?? '');
    const firmaIslemleri = ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz'];
    await girisliKisi('muhasebe', ['sayfa.finans', 'finans.oku', 'finans.yaz', 'finans.iptal', 'finans.cek-yonet', 'finans.hesap-yonet', 'finans.duzenli-odeme', 'finans.ayar', 'finans.butce-yaz', ...firmaIslemleri]);
    await girisliKisi('yazan', ['sayfa.finans', 'finans.oku', 'finans.yaz', 'finans.duzenli-odeme']);
    await girisliKisi('okuyan', ['sayfa.finans', 'finans.oku']);
    await girisliKisi('iptalci', ['sayfa.finans', 'finans.oku', 'finans.iptal']);
    birim = await departman('ORN Bakım');
    oteki = await departman('ORN Kalite');
    birimCozucusuKaydet((db) => db.sorgu<{ no: number; ad: string }>('SELECT no, ad FROM ik_departman WHERE NOT iptal ORDER BY no'));
  });
  after(async () => { birimCozucusuKaydet(null); await ortam?.kaldir(); });

  const departman = async (ad: string) =>
    (await vt().tek<{ no: number }>('INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ($1, $2, $3, $3) RETURNING no', [`orn-${(sayac += 1)}`, ad, yoneticiId]))!.no;
  const ekle = async (ek: Record<string, unknown>) => yaz<{ belge: Belge }>('/finans/belgeler/ekle', fatura(await firma(), ek));
  const alan = (b: { butceBirimNo: number | null; butceKalemi: string | null }) => [b.butceBirimNo, b.butceKalemi];
  const duzelt = (b: Belge, ek: Record<string, unknown>) => yaz<{ belge: Belge }>(`/finans/belgeler/${b.id}/duzelt`, {
    kategori: b.kategori, firmaId: b.firmaId, belgeNo: b.belgeNo, aciklama: b.aciklama, belgeTarihi: b.belgeTarihi, vade: b.vade, paraBirimi: b.paraBirimi, kur: Number(b.kur),
    tutar: Number(b.tutar), kdvOrani: Number(b.kdvOrani), surum: b.surum, ...ek,
  });
  const ret = (c: Cevap, desen: RegExp) => { assert.equal(c.durum, 400, JSON.stringify(c.govde)); assert.match(JSON.stringify(c.govde), desen); };

  test('birim ve kalem isteğe bağlıdır; düzeltmede gelmeyen alan korunur, null boşaltır, ödenmiş faturada da değişir', async () => {
    assert.deepEqual(alan(tamam(await ekle({})).belge), [null, null]);
    const h = await hesap();
    const b = tamam(await ekle({ butceBirimNo: birim, butceKalemi: 'egitim', pesin: { yontem: 'banka', hesapId: h, tarih: TARIH } })).belge;
    assert.deepEqual([b.durum, ...alan(b)], ['kapandi', birim, 'egitim']);
    const y = tamam(await duzelt(b, { aciklama: 'ORN' })).belge;
    assert.deepEqual(alan(y), [birim, 'egitim']);
    const z = tamam(await duzelt(y, { butceBirimNo: oteki, butceKalemi: null })).belge;
    assert.deepEqual(alan(z), [oteki, null]);
    const ek = await vt().tek<{ ek: unknown }>("SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol LIKE '%/duzelt' ORDER BY id DESC LIMIT 1");
    assert.match(JSON.stringify(ek?.ek), /butceKalemi/, 'değişiklik işlem kaydında okunur');
  });

  test('gelir, iade, KDV ödemesi ve kredi anaparasında yazılmaz; kategori bütçe dışına dönünce yazılı olan silinir', async () => {
    ret(await ekle({ yon: 'gelir', kategori: 'urun_satisi', butceBirimNo: birim }), /yalnız gider belgesine/);
    for (const kategori of ['kdv_vergi', 'kredi_anapara']) ret(await ekle({ tur: 'faturasiz', kategori, butceKalemi: 'genel_yonetim' }), /bütçeye girmez/);
    const b = tamam(await ekle({ butceBirimNo: birim, butceKalemi: 'uretim_maliyeti' })).belge;
    ret(await yaz('/finans/belgeler/ekle', fatura(b.firmaId!, { yon: 'gelir', tur: 'iade', kategori: 'alis_iadesi', iadeBelgeId: b.id, tutar: 10, butceBirimNo: birim })), /asıl faturanın birimini/);
    const iade = tamam(await yaz<{ belge: Belge }>('/finans/belgeler/ekle', fatura(b.firmaId!, { yon: 'gelir', tur: 'iade', kategori: 'alis_iadesi', iadeBelgeId: b.id, tutar: 10 }))).belge;
    assert.deepEqual(alan(iade), [null, null]);
    const f = tamam(await ekle({ tur: 'faturasiz', kategori: 'personel', butceBirimNo: birim, butceKalemi: 'personel' })).belge;
    assert.deepEqual(alan(tamam(await duzelt(f, { kategori: 'kdv_vergi' })).belge), [null, null]);
    await assert.rejects(vt().sorgu("UPDATE finans_belge SET butce_kalemi = 'egitim' WHERE id = $1", [iade.id]), /finans_belge_butce_yalniz_gider/);
  });

  test('personel kaleminin birimi bütçeyi görmeyene boş gider: belge ve düzenli ödeme, liste ve yazma cevabı; onun kaydı birimi silmez', async () => {
    const kayitli = async (id: number) => tamam(await istek<{ satirlar: Belge[] }>('muhasebe', 'GET', '/finans/belgeler?sayfaBoyu=200')).satirlar.find((x) => x.id === id)!;
    const gorulen = async (yol: string, id: number) => tamam(await istek<{ satirlar: Belge[] }>('okuyan', 'GET', `${yol}?sayfaBoyu=200`)).satirlar.find((x) => x.id === id)!.butceBirimNo;
    const sgk = tamam(await ekle({ tur: 'faturasiz', kategori: 'sgk_stopaj', butceBirimNo: birim })).belge;
    const secili = tamam(await ekle({ kategori: 'diger_gider', butceBirimNo: birim, butceKalemi: 'personel' })).belge;
    const egitim = tamam(await ekle({ tur: 'faturasiz', kategori: 'personel', butceBirimNo: birim, butceKalemi: 'egitim' })).belge;
    const d = tamam(await yaz<{ duzenli: { id: number; surum: number } }>('/finans/duzenli-odemeler/ekle', { ad: 'ORN Maaş', kategori: 'personel', firmaId: null, tutar: 50, ayinGunu: 10, butceBirimNo: birim })).duzenli;
    assert.deepEqual([await gorulen('/finans/belgeler', sgk.id), await gorulen('/finans/belgeler', secili.id), await gorulen('/finans/belgeler', egitim.id), await gorulen('/finans/duzenli-odemeler', d.id)], [null, null, birim, null]);

    const govde = { firmaId: sgk.firmaId, kategori: sgk.kategori, belgeNo: null, belgeTarihi: TARIH, vade: sgk.vade, paraBirimi: 'TRY', tutar: 100, kdvOrani: 0, surum: sgk.surum, aciklama: 'ORN', butceBirimNo: null };
    const y = tamam(await yaz<{ belge: Belge }>(`/finans/belgeler/${sgk.id}/duzelt`, govde, 'yazan')).belge;
    assert.deepEqual([y.aciklama, y.butceBirimNo, (await kayitli(sgk.id)).butceBirimNo], ['ORN', null, birim]);
    tamam(await yaz(`/finans/belgeler/${sgk.id}/duzelt`, { ...govde, surum: y.surum }));
    assert.equal((await kayitli(sgk.id)).butceBirimNo, null, 'bütçeyi gören boşaltabilir');
    const dy = tamam(await yaz<{ duzenli: { butceBirimNo: number | null } }>(`/finans/duzenli-odemeler/${d.id}/guncelle`, { ad: 'ORN Maaş', kategori: 'personel', firmaId: null, tutar: 60, ayinGunu: 10, butceBirimNo: null, surum: d.surum }, 'yazan')).duzenli;
    const odenen = tamam(await yaz<{ belge: Belge }>(`/finans/duzenli-odemeler/${d.id}/odendi`, { tarih: TARIH, hesapId: await hesap(), yontem: 'banka' }, 'yazan')).belge;
    assert.deepEqual([dy.butceBirimNo, odenen.butceBirimNo, (await kayitli(odenen.id)).butceBirimNo], [null, null, birim]);
    const dagitim = (await vt().tek<{ id: number }>('SELECT id FROM finans_odeme_dagilimi WHERE belge_id = $1', [odenen.id]))!.id;
    const acilan = tamam(await yaz<{ belge: Belge }>(`/finans/dagitimlar/${dagitim}/iptal`, {}, 'iptalci')).belge;
    assert.deepEqual([acilan.id, acilan.butceBirimNo, (await kayitli(odenen.id)).butceBirimNo], [odenen.id, null, birim], 'dağıtım iptalinin cevabı');
  });

  test('yeni yazılan birim açık departmandır; belgede duran birim departman kapatılsa da düzeltmeyi durdurmaz', async () => {
    ret(await ekle({ butceBirimNo: 999999 }), /bulunamadı ya da kapatılmış/);
    const kapanan = await departman('ORN Kapanan');
    const b = tamam(await ekle({ butceBirimNo: kapanan })).belge;
    const d = tamam(await yaz<{ duzenli: { id: number } }>('/finans/duzenli-odemeler/ekle', { ad: 'ORN Sigorta', kategori: 'personel', firmaId: null, tutar: 50, ayinGunu: 10, butceBirimNo: kapanan })).duzenli;
    await vt().sorgu('UPDATE ik_departman SET iptal = true, surum = surum + 1 WHERE no = $1', [kapanan]);
    assert.deepEqual(alan(tamam(await duzelt(b, { aciklama: 'ORN', butceBirimNo: kapanan })).belge), [kapanan, null]);
    ret(await ekle({ butceBirimNo: kapanan }), /kapatılmış/);
    ret(await duzelt(tamam(await ekle({ butceBirimNo: birim })).belge, { butceBirimNo: kapanan }), /kapatılmış/);
    const odenen = tamam(await yaz<{ belge: Belge }>(`/finans/duzenli-odemeler/${d.id}/odendi`, { tarih: TARIH, hesapId: await hesap(), yontem: 'banka' })).belge;
    assert.deepEqual([odenen.durum, ...alan(odenen)], ['kapandi', kapanan, null], 'kapanan departman ödemeyi durdurmaz');
    const l = tamam(await istek<{ birimler: { no: number; ad: string }[] }>('okuyan', 'GET', '/finans/butce-birimleri')).birimler;
    assert.deepEqual([l.some((x) => x.no === kapanan), l.find((x) => x.no === birim)], [false, { no: birim, ad: 'ORN Bakım' }]);
  });

  test('düzenli ödeme birimini ve kalemini gidere taşır; bağlanan faturada kişinin yazdığı kalır, yalnız boşu dolar', async () => {
    const h = await hesap(), f = await firma();
    const ac = async (ek: Record<string, unknown>) => tamam(await yaz<{ duzenli: { id: number; surum: number; butceBirimNo: number | null; butceKalemi: string | null } }>('/finans/duzenli-odemeler/ekle',
      { ad: 'ORN Bakım', kategori: 'diger_gider', firmaId: f, tutar: 100, ayinGunu: 10, butceBirimNo: birim, butceKalemi: 'bakim_kalibrasyon', ...ek })).duzenli;
    const ode = (id: number, ek: Record<string, unknown> = {}) => yaz<{ belge: Belge }>(`/finans/duzenli-odemeler/${id}/odendi`, { tarih: TARIH, hesapId: h, yontem: 'banka', ...ek });
    const d = await ac({});
    assert.deepEqual(alan(d), [birim, 'bakim_kalibrasyon']);
    assert.deepEqual(alan(tamam(await ode(d.id)).belge), [birim, 'bakim_kalibrasyon']);
    const y = tamam(await yaz<{ duzenli: { surum: number; butceBirimNo: number | null; butceKalemi: string | null } }>(`/finans/duzenli-odemeler/${d.id}/guncelle`, { ad: 'ORN Bakım 2', kategori: 'diger_gider', firmaId: f, tutar: 100, ayinGunu: 10, surum: d.surum })).duzenli;
    assert.deepEqual(alan(y), [birim, 'bakim_kalibrasyon'], 'alanı bilmeyen kayıt birimi silmez');

    for (const [yazan, beklenen] of [[{ butceKalemi: 'yatirim' }, [birim, 'yatirim']], [{ butceBirimNo: oteki }, [oteki, 'bakim_kalibrasyon']]] as const) {
      const f2 = await firma();
      const b = tamam(await yaz<{ belge: Belge }>('/finans/belgeler/ekle', fatura(f2, { ...yazan, tutar: 130 }))).belge;
      const bagli = tamam(await ode((await ac({ ad: 'ORN Bağlı', firmaId: f2 })).id, { fatura: { id: b.id, kalan: 130 } })).belge;
      assert.deepEqual([bagli.id, ...alan(bagli)], [b.id, ...beklenen]);
    }
    const kayit = await vt().tek<{ ek: unknown }>("SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol LIKE '%/odendi' ORDER BY id DESC LIMIT 1");
    assert.match(JSON.stringify(kayit?.ek), /butceKalemi.*bakim_kalibrasyon/, 'dolan kalem işlem kaydında okunur');
    const f3 = await firma();
    const vergi = tamam(await yaz<{ belge: Belge }>('/finans/belgeler/ekle', fatura(f3, { kategori: 'kdv_vergi', tutar: 130 }))).belge;
    const odenen = tamam(await ode((await ac({ ad: 'ORN Vergi', firmaId: f3 })).id, { fatura: { id: vergi.id, kalan: 130 } })).belge;
    assert.deepEqual([odenen.id, odenen.durum, ...alan(odenen)], [vergi.id, 'kapandi', null, null], 'bütçe dışı faturaya yazılmaz, ödeme durmaz');
    ret(await yaz('/finans/duzenli-odemeler/ekle', { ad: 'ORN Kredi', kategori: 'kredi_anapara', tutar: 10, ayinGunu: 1, butceBirimNo: birim }), /bütçeye girmez/);
  });

  test('fatura bağlanırken aynı anda faturaya yazılan birim ve kalem ezilmez', async () => {
    const h = await hesap(), f = await firma();
    const d = tamam(await yaz<{ duzenli: { id: number } }>('/finans/duzenli-odemeler/ekle', { ad: 'ORN Yarış', kategori: 'diger_gider', firmaId: f, tutar: 100, ayinGunu: 10, butceBirimNo: birim, butceKalemi: 'bakim_kalibrasyon' })).duzenli;
    const b = tamam(await yaz<{ belge: Belge }>('/finans/belgeler/ekle', fatura(f, { tutar: 130 }))).belge;
    let bagla: ReturnType<typeof yaz<{ belge: Belge }>> | undefined;
    await vt().tx(async (db) => {
      await db.sorgu("UPDATE finans_belge SET butce_birim_no = $2, butce_kalemi = 'yatirim', surum = surum + 1 WHERE id = $1", [b.id, oteki]);
      bagla = yaz(`/finans/duzenli-odemeler/${d.id}/odendi`, { tarih: TARIH, hesapId: h, yontem: 'banka', fatura: { id: b.id, kalan: 130 } });
      for (let i = 0; ; i += 1) {
        const bekleyen = await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
        if (bekleyen!.n > 0) break;
        assert.ok(i < 200, 'bağlama faturanın kilidini beklemedi');
        await new Promise((r) => { setTimeout(r, 25); });
      }
    });
    const bagli = tamam(await bagla!).belge;
    assert.deepEqual([bagli.id, ...alan(bagli)], [b.id, oteki, 'yatirim']);
  });

  test('toplu aktarımda birim adla eşlenir; tanınmayan birim ve gelir satırındaki kalem bütün aktarımı durdurur', async () => {
    const ad = `Deneme Toplu ${(sayac += 1)}`;
    const f = tamam(await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad, tur: 'ikisi' })).firma.id;
    const satir = (ek: Record<string, unknown>) => ({ belgeTarihi: '2026-10-01', yon: 'gider', kategori: 'mal_alimi', firma: ad, belgeNo: `ORN-${(sayac += 1)}`, tutar: 10 + sayac, kdvOrani: 0, vade: '2026-10-01', ...ek });
    const aktar = (satirlar: unknown[]) => yaz('/finans/toplu-ice-aktar', { satirlar });
    ret(await aktar([satir({}), satir({ butceBirimi: 'ORN Yok' })]), /satır 2: .*ORN Yok.* adında açık departman yok/);
    await departman('ORN Çift'); await departman('orn çift');
    ret(await aktar([satir({ butceBirimi: 'ORN Çift' })]), /birden çok açık departman/);
    ret(await aktar([satir({ yon: 'gelir', kategori: 'urun_satisi', butceKalemi: 'personel' })]), /yalnız gider belgesine/);
    tamam(await aktar([satir({ butceBirimi: ' orn bakım ', butceKalemi: 'yatirim' }), satir({})]));
    const yazilan = await vt().sorgu<{ b: number | null; k: string | null }>('SELECT butce_birim_no AS b, butce_kalemi AS k FROM finans_belge WHERE firma_id = $1 ORDER BY id', [f]);
    assert.deepEqual(yazilan, [{ b: birim, k: 'yatirim' }, { b: null, k: null }]);
  });

  // Sonda: kilit öteki testlerin tarihine dokunmasın diye eylüle konur.
  test('kilitli dönemin belgesinde birim ve kalem de değişmez', async () => {
    const b = tamam(await ekle({ belgeTarihi: '2026-09-10', butceBirimNo: birim })).belge;
    tamam(await yaz('/finans/donem-kilitle', { donem: '2026-09', neden: 'deneme' }));
    const c = await duzelt(b, { butceBirimNo: oteki });
    assert.notEqual(c.durum, 200);
    assert.match(JSON.stringify(c.govde), /kilitli|Kilitli/);
    assert.equal((await vt().tek<{ b: number }>('SELECT butce_birim_no AS b FROM finans_belge WHERE id = $1', [b.id]))!.b, birim);
  });
});
