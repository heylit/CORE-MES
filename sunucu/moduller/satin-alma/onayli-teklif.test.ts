import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { MalzemeSecenekleriCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { BELGE_ILETILERI } from './belge-pdf.ts';
import { gecisVarMi, ILETILER } from './kurallar.ts';
import { ONAYLI_TEKLIF_ILETILERI as ILETI } from './onayli-teklif-kurallar.ts';
import { FIRMALAR_ONAYLI_BASLAR, KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 5270: onaylı kararda, siparişte ve iptalde kalemler ve kararın teklifleri talep kaydında salt okunurdur.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
type Teklif = Talep['teklifler'][number];
type Kayitli = { t: Talep; k1: string; k2: string; k3: string; a: string; b: string };
type Degisen = Record<string, unknown>;

describe('satin-alma onaylı kararın teklifi 5270 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', plan: '' };
  let kararVeren = 0;
  let firmaA = 0, firmaB = 0, firmaC = 0;
  let KATALOG = '', KATALOG2 = '';

  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez },
    });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<{ id: number; cerez: string }> {
    const id = await ortam!.vt.tx(async (db) => {
      const rol = (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]))!;
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, yeni, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, yeni, r.id);
      return yeni;
    });
    return { id, cerez: await giris(kullaniciAdi) };
  }
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (t: Talep, ek: Degisen = {}, cerez = c.sa) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, { ...govde(t), ...ek });
  const oku = async (id: string) => tamam<{ talepler: Talep[] }>(await istek(c.sa, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === id)!;
  const ileti = (r: Cevap) => [r.statusCode, (r.json() as { mesaj?: string }).mesaj];

  const kalem = (ad: string, miktar: string, katalogId: string | null = KATALOG) => ({ id: randomUUID(), katalogId, ad, ozellik: 'Ø20', miktar, birim: 'adet', kategori: '' });
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][]) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: '2026-12-31', paraBirimi: 'EUR', kur: '40', iskontoYuzdesi: '2', nakliye: '15',
    digerMasraf: '3', teslimSekli: 'FCA', nakliyeDahil: false, terminGun: 7, vadeGun: 30, avansYuzdesi: '10', garantiAy: 12, teknikUygun: true, notlar: '',
    ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat, iskontoYuzdesi: '1', terminGun: 7, enAzMiktar: '2' })),
  });
  const ONAY = () => ({ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' });
  const onayla = async (t: Talep) => tamam<Talep>(await kaydet(t, { onaylar: [...t.onaylar, ONAY()] }, c.mudur));

  // K1 10, K2 4 adet; K3'e A fiyat vermedi. A, B ve C teklif verdi; karar A (bölünmüşte K1 A, K2 B), onaylı.
  async function onayli(s: { bolunmus?: boolean; kartsiz?: boolean } = {}): Promise<Kayitli> {
    const kalemler = [kalem('ORN-MIL', '10', s.kartsiz ? null : KATALOG), kalem('ORN-PUL', '4'), kalem('ORN-SOM', '1')];
    const [k1, k2, k3] = kalemler.map((x) => x.id) as [string, string, string];
    const [a, b, d] = [teklif(firmaA, 'ORN A', [[k1, '10'], [k2, '5']]), teklif(firmaB, 'ORN B', [[k1, '12'], [k2, '4']]), teklif(firmaC, 'ORN C', [[k1, '14'], [k2, '9']])];
    const t = tamam<Talep>(await istek(c.sa, 'POST', '/satin-alma-talepleri/ac', {
      id: randomUUID(), baslik: 'ORN talep', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'degerlendirme',
      iptalNedeni: '', agirliklar: null, kalemler, teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [],
    } as unknown as TalepGovdesi));
    const onayda = tamam<Talep>(await kaydet(t, {
      durum: 'onayda', teklifler: [a, b, d],
      karar: {
        mod: s.bolunmus ? 'bolunmus' : 'tek', teklifId: s.bolunmus ? null : a.id, bolunme: s.bolunmus ? [{ kalemId: k1, teklifId: a.id }, { kalemId: k2, teklifId: b.id }] : [],
        gerekce: 'ORN', kararVerenKisiId: kararVeren, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [],
      },
    }));
    return { t: await onayla(onayda), k1, k2, k3, a: a.id, b: b.id };
  }
  const siparisVer = (o: Kayitli, t: Talep, fiyat = '10', gerekce = '') => istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`, {
    siparisler: [{ teklifId: o.a, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '' }],
    paylar: [[o.k1, '10', fiyat], [o.k2, '4', '5']].map(([kalemId, miktar, birimFiyat]) => ({ kalemId, teklifId: o.a, miktar, birimFiyat, beklenenTeslim: null, notlar: '' })),
    gerekce, surum: t.surum,
  });
  const siparisli = async (): Promise<Kayitli> => { const o = await onayli(); return { ...o, t: tamam<Talep>(await siparisVer(o, o.t)) }; };
  const iptalli = async (): Promise<Kayitli> => { const o = await onayli(); return { ...o, t: tamam<Talep>(await kaydet(o.t, { durum: 'iptal', iptalNedeni: 'ORN' })) }; };
  const geriAl = async (t: Talep) => tamam<{ talep: Talep }>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/iptali-geri-al`, { gerekce: 'ORN', surum: t.surum })).talep;

  const teklifle = (t: Talep, id: string, d: Degisen | ((q: Teklif) => Degisen)): Degisen => ({ teklifler: t.teklifler.map((q) => (q.id === id ? { ...q, ...(typeof d === 'function' ? d(q) : d) } : q)) });
  const satirla = (t: Talep, id: string, kalemId: string, d: Degisen) => teklifle(t, id, (q) => ({ fiyatlar: q.fiyatlar.map((f) => (f.kalemId === kalemId ? { ...f, ...d } : f)) }));
  const kalemle = (t: Talep, id: string, d: Degisen): Degisen => ({ kalemler: t.kalemler.map((k) => (k.id === id ? { ...k, ...d } : k)) });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_onayli_teklif');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(FIRMALAR_ONAYLI_BASLAR);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // Talep onayı kapalı, dört göz açık: karar satın almanın, onay müdürün.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1), ('satin-alma.dort-goz', 'true', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    ({ cerez: c.sa, id: kararVeren } = await rolluKisi('satinalma', 'satin_alma'));
    c.mudur = (await rolluKisi('mudur', 'mudur')).cerez;
    c.plan = (await rolluKisi('planmuduru', 'planlama_muduru')).cerez;
    const firmaAc = async (ad: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    [firmaA, firmaB, firmaC] = [await firmaAc('ORN A'), await firmaAc('ORN B'), await firmaAc('ORN C')];
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    const katalog = async (sira: number, d: number): Promise<string> => {
      const kod = `HM-ORN-0000${sira}`;
      tamam(await istek(c.yonetici, 'POST', `/malzeme-katalogu-kartlari/orn-${sira}/kaydet`, {
        kayit: { id: `orn-${sira}`, tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d, l: 1000 }, com: { kod, ad: `ORN çubuk ${sira}`, birim: 'adet' }, onay: { durum: 'aktif' } },
        ozet: { benzersiz_anahtar: `hammadde|satin-alma|orn-${sira}`, mukerrer_gerekcesi: null }, surum: null,
      }));
      const { malzemeler } = tamam<MalzemeSecenekleriCevabi>(await istek(c.sa, 'GET', `/satin-alma-malzeme-secenekleri?ara=${kod}`));
      return tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', { id: randomUUID(), malzemeNo: malzemeler.find((m) => m.kod === kod)!.no, ozellik: '', notlar: '', takmaAdlari: [], surum: null })).id;
    };
    [KATALOG, KATALOG2] = [await katalog(1, 20), await katalog(2, 40)];
  });
  after(async () => { await ortam?.kaldir(); });

  // Siparişteki kalemin miktarı, birimi ve kendisi ile kademe daha önceki özgül kurallarındır; iletileri değişmez.
  const degisiklikler = (o: Kayitli): [string, Degisen, RegExp?][] => {
    const { t, k1, k2, k3, a } = o;
    const kademe = /[Kk]ademe/, sipariste = t.durum === 'siparis_verildi' ? /Siparişi verilmiş kalemin miktarı ve birimi/ : undefined;
    return [
      ...Object.entries({
        firma: { firmaId: firmaC, tedarikciAdi: 'ORN C' }, 'tedarikçi adı': { tedarikciAdi: 'ORN başka' }, 'para birimi': { paraBirimi: 'USD' }, kur: { kur: '41' }, iskonto: { iskontoYuzdesi: '1' },
        nakliye: { nakliye: '16' }, 'nakliye dahil': { nakliyeDahil: true }, 'diğer masraf': { digerMasraf: '4' }, vade: { vadeGun: 5 }, avans: { avansYuzdesi: '100' },
        'teklif tarihi': { teklifTarihi: '2026-11-06' }, geçerlilik: { gecerlilik: null }, garanti: { garantiAy: 6 }, 'teknik uygun': { teknikUygun: false },
      }).map(([ad, d]): [string, Degisen] => [ad, teklifle(t, a, d)]),
      ['birim fiyat', satirla(t, a, k1, { birimFiyat: '10.5' })], ['birim fiyat düşer', satirla(t, a, k1, { birimFiyat: '9' })],
      ['satır iskontosu', satirla(t, a, k1, { iskontoYuzdesi: '0' })], ['en az miktar', satirla(t, a, k1, { enAzMiktar: '100' })],
      ['kademe', satirla(t, a, k1, { basamaklar: [{ esik: '50', birimFiyat: '9' }] }), t.durum === 'iptal' ? undefined : kademe],
      ['fiyat satırı eklenir', teklifle(t, a, (q) => ({ fiyatlar: [...q.fiyatlar, { kalemId: k3, birimFiyat: '900' }] }))],
      ['fiyat satırı silinir', teklifle(t, a, (q) => ({ fiyatlar: q.fiyatlar.filter((f) => f.kalemId !== k2) }))],
      ['kalem adı', kalemle(t, k1, { ad: 'ORN başka' })], ['kalem özelliği', kalemle(t, k1, { ozellik: 'Ø25' })], ['kalem kartı', kalemle(t, k1, { katalogId: KATALOG2 })],
      ['kalem miktarı', kalemle(t, k1, { miktar: '100' }), sipariste], ['kalem birimi', kalemle(t, k3, { birim: 'kg' }), /birim/],
    ];
  };

  for (const [durum, kur, beklenen] of [['onayda', onayli, ILETI.onayli], ['siparis_verildi', siparisli, ILETI.sipariste], ['iptal', iptalli, ILETI.iptal]] as const) {
    test(`5270 ${durum}: kilitli alanların her biri ayrı ayrı reddedilir; talep, teklif, onay ve geçmiş değişmez`, async () => {
      const o = await kur();
      const once = await oku(o.t.id);
      assert.equal(once.durum, durum);
      for (const [ad, ek, ozgul] of degisiklikler({ ...o, t: once })) {
        const [kod, mesaj] = ileti(await kaydet(once, ek));
        assert.equal(kod === 422 || (kod === 400 && ozgul !== undefined), true, `${ad}: ${kod} ${mesaj}`);
        if (ozgul === undefined) assert.equal(mesaj, beklenen, ad); else assert.match(String(mesaj), ozgul, ad);
      }
      assert.deepEqual(await oku(o.t.id), once);
      // Değişmeyen kayıt, fiyatı görmeyen okuyucununki dahil, geçer ya da yetkiyle durur; içerik nedeniyle durmaz.
      assert.notEqual((await kaydet(once, {}, c.plan)).statusCode, 422);
      tamam(await kaydet(await oku(o.t.id)));
    });
  }

  const siparis = (teklifId: string) => ({ teklifId, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim' });
  const listeyle = (t: Pick<Talep, 'karar'>, ids: readonly string[]) => ({ karar: { ...t.karar!, siparisler: ids.map((id) => t.karar!.siparisler.find((x) => x.teklifId === id) ?? siparis(id)) } });
  const acilanlar = async (id: string) => (await ortam!.sahip.sorgu<{ q: string }>('SELECT teklif_id AS q FROM satin_alma_siparis WHERE talep_id = $1 ORDER BY id', [id])).map((x) => x.q);

  test('talep kaydında sipariş yalnız kararın teklifine yazılır; verilmiş sipariş yerinde kalır', async () => {
    const o = await onayli();
    for (const ids of [[o.a, o.b], [o.b]]) {
      assert.deepEqual(ileti(await kaydet(o.t, { ...listeyle(o.t, ids), durum: 'siparis_verildi' })), [422, ILETI.siparisKararin]);
      assert.deepEqual(ileti(await kaydet(o.t, listeyle(o.t, ids))), [422, ILETILER.onaysizSiparis]);
    }
    assert.deepEqual([await oku(o.t.id), await acilanlar(o.t.id)], [o.t, []]);
    const t = tamam<Talep>(await kaydet(o.t, { ...listeyle(o.t, [o.a]), durum: 'siparis_verildi' }));
    const once = t.karar!.siparisler;
    for (const ids of [[o.a, o.b], [o.b]]) assert.deepEqual(ileti(await kaydet(t, listeyle(t, ids))), [422, ILETI.siparisKararin]);
    assert.deepEqual([(await oku(o.t.id)).karar!.siparisler, await acilanlar(o.t.id)], [once, [o.a]]);
    // Bölünmüş kararda iki tedarikçiye de yazılır; değişmeyen liste geçer.
    const b = await onayli({ bolunmus: true });
    const iki = tamam<Talep>(await kaydet(b.t, { ...listeyle(b.t, [b.a, b.b]), durum: 'siparis_verildi' }));
    assert.equal(tamam<Talep>(await kaydet(iki, { baslik: 'ORN başlık' })).karar!.siparisler.length, 2);
    // İptal edilmiş talebe kararın teklifiyle de sipariş yazılmaz.
    const i = await onayli();
    const iptal = tamam<Talep>(await kaydet(i.t, { durum: 'iptal', iptalNedeni: 'ORN' }));
    assert.deepEqual([ileti(await kaydet(iptal, listeyle(iptal, [i.a]))), await acilanlar(i.t.id)], [[422, ILETI.iptal], []]);
  });

  test('sipariş yalnız siparişe geçerken yazılır; belgesi verilmiş siparişindir', async () => {
    // [Sipariş Emri PDF'i, e-posta penceresinde belge var mı]
    const belge = async (id: string) => {
      const r = await istek(c.sa, 'GET', `/satin-alma-talepleri/${id}/belgeler/siparis-emri/pdf?firmaId=${String(firmaA)}`);
      const h = tamam<{ belge: unknown }>(await istek(c.sa, 'GET', `/satin-alma-talepleri/${id}/belge-epostasi/siparis-emri?firmaId=${String(firmaA)}`));
      if (r.statusCode !== 200) assert.equal(ileti(r)[1], BELGE_ILETILERI.siparisYok);
      return [r.statusCode, h.belge !== null];
    };
    const iptalNedeni = 'ORN';
    for (const bolunmus of [false, true]) {
      const o = await onayli({ bolunmus });
      const ids = bolunmus ? [o.a, o.b] : [o.a];
      const { surum: _s, siparisOnerisi: _o, ...ilk } = govde(o.t);
      for (const durum of ['taslak', 'teklif_isteniyor', 'degerlendirme', 'iptal'] as const) {
        // Açılan talebin kalem ve teklifleri kendi kimlikleriyle yazılır.
        const yeni = new Map([...o.t.kalemler, ...o.t.teklifler].map((x) => [x.id, randomUUID()]));
        const acilan = JSON.parse(JSON.stringify({ ...ilk, id: randomUUID(), durum, iptalNedeni: durum === 'iptal' ? iptalNedeni : '', onaylar: [], hareketler: [], ...listeyle(o.t, ids) })
          .replace(/[0-9a-f-]{36}/g, (x) => yeni.get(x) ?? x)) as { id: string; karar: object };
        assert.deepEqual(ileti(await istek(c.sa, 'POST', '/satin-alma-talepleri/ac', acilan)), [422, ILETILER.onaysizSiparis], durum);
        assert.equal(await oku(acilan.id), undefined, durum);
        // Aynı talep sipariş listesi boşken açılır; sonraki kayıt da listeye sipariş yazamaz.
        const t = tamam<Talep>(await istek(c.sa, 'POST', '/satin-alma-talepleri/ac', { ...acilan, karar: { ...acilan.karar, siparisler: [] } }));
        if (durum === 'iptal') continue;
        for (const sonra of (['taslak', 'teklif_isteniyor', 'degerlendirme', 'onayda', 'iptal'] as const).filter((x) => x === durum || gecisVarMi(durum, x))) {
          const r = await kaydet(t, { ...listeyle(t, ids.map((x) => yeni.get(x)!)), durum: sonra, ...(sonra === 'iptal' ? { iptalNedeni } : {}) });
          assert.deepEqual(ileti(r), [422, ILETILER.onaysizSiparis], `${durum} > ${sonra}`);
        }
        assert.deepEqual([await oku(t.id), await acilanlar(t.id)], [t, []], durum);
      }
      // Onaylı karar da siparişe geçmeden liste almaz; "Düzenle" ile dönen talepte seçim aynı kayıtta değişse de.
      for (const ek of [{}, { durum: 'degerlendirme' }, { durum: 'iptal', iptalNedeni }]) assert.deepEqual(ileti(await kaydet(o.t, { ...listeyle(o.t, ids), ...ek })), [422, ILETILER.onaysizSiparis]);
      const acik = tamam<Talep>(await kaydet(o.t, { durum: 'degerlendirme' }));
      const baska = { ...acik.karar!, mod: 'tek' as const, teklifId: o.b, bolunme: [] };
      for (const ek of [listeyle(acik, ids), listeyle({ karar: baska }, [o.b])]) assert.deepEqual(ileti(await kaydet(acik, ek)), [422, ILETILER.onaysizSiparis]);
      assert.deepEqual([await oku(o.t.id), await acilanlar(o.t.id), await belge(o.t.id)], [acik, [], [409, false]]);
    }

    // Listede önceden kalmış sipariş: kayıt durmaz, belge verilmiş sayılmaz; iptal de belgeyi açmaz.
    const o = await onayli();
    await ortam!.sahip.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi, vade_baslangici) VALUES ($1, $2, 'ORN-ESKI', '', '2026-11-22', 'teslim')", [o.t.id, o.a]);
    const eski = tamam<Talep>(await kaydet(await oku(o.t.id), { baslik: 'ORN başlık' }));
    assert.deepEqual([eski.karar!.siparisler.length, await belge(eski.id)], [1, [409, false]]);
    tamam<Talep>(await kaydet(eski, { durum: 'iptal', iptalNedeni }));
    assert.deepEqual(await belge(eski.id), [409, false]);
    // Önceki durumu yazmayan eski iptal kaydında belge açık kalır.
    await ortam!.sahip.sorgu('UPDATE satin_alma_talep SET iptal_oncesi_durum = NULL WHERE id = $1', [eski.id]);
    assert.deepEqual(await belge(eski.id), [200, true]);

    const s = await siparisli();
    assert.deepEqual(await belge(s.t.id), [200, true]);
    tamam<Talep>(await kaydet(s.t, { durum: 'iptal', iptalNedeni }));
    assert.deepEqual(await belge(s.t.id), [200, true]);
  });

  test('5270: ilk toplam ve revizyon sunucunundur: onaylı kararda gelen değer yazılmaz', async () => {
    const { t, a } = await onayli();
    const once = t.teklifler.find((q) => q.id === a)!;
    assert.ok(once.ilkToplam !== null);
    const sonra = tamam<Talep>(await kaydet(t, teklifle(t, a, { ilkToplam: '99999', revizyon: 9 }))).teklifler.find((q) => q.id === a)!;
    assert.deepEqual([sonra.ilkToplam, sonra.revizyon], [once.ilkToplam, once.revizyon]);
  });

  test('5270: bölünmüş kararda seçilen iki teklif de değişmez, üçüncüsü değişir', async () => {
    const { t, k2, a, b } = await onayli({ bolunmus: true });
    const ucuncu = t.teklifler.find((q) => q.id !== a && q.id !== b)!.id;
    for (const id of [a, b]) assert.deepEqual(ileti(await kaydet(t, satirla(t, id, k2, { birimFiyat: '99' }))), [422, ILETI.onayli]);
    tamam(await kaydet(t, satirla(t, ucuncu, k2, { birimFiyat: '99' })));
  });

  test('5270: açık alanlar, talep notu, seçilmeyen teklif, boş kart bağı ve aynı değerin başka yazımı geçer; onay durur, sipariş onaysız verilir', async () => {
    const o = await onayli({ kartsiz: true });
    const { a, b, k1 } = o;
    let t = o.t;
    const yaz = async (ek: Degisen) => { t = tamam<Talep>(await kaydet(t, ek)); };
    await yaz({ notlar: 'ORN not' });
    await yaz(teklifle(t, a, { terminGun: 9, teslimSekli: 'EXW', odemeYontemi: null, notlar: 'ORN teklif notu' }));
    await yaz(satirla(t, a, k1, { terminGun: 12 }));
    await yaz(satirla(t, b, k1, { birimFiyat: '1' }));
    await yaz(kalemle(t, k1, { katalogId: KATALOG }));
    await yaz(teklifle(t, a, (q) => ({
      kur: null, iskontoYuzdesi: '2.00', nakliye: '15.00', digerMasraf: '3.0', avansYuzdesi: '10.0',
      fiyatlar: q.fiyatlar.map((f) => ({ kalemId: f.kalemId, birimFiyat: `${Number(f.birimFiyat)}.0000` })),
    })));
    const q = t.teklifler.find((x) => x.id === a)!;
    assert.deepEqual([q.terminGun, q.teslimSekli, q.notlar, q.kur, q.fiyatlar[0]!.terminGun, q.fiyatlar[0]!.enAzMiktar], [9, 'EXW', 'ORN teklif notu', '40', 12, '2']);
    assert.equal(t.karar!.kurKilidi, o.t.karar!.kurKilidi);
    const s = tamam<Talep>(await siparisVer(o, t));
    assert.deepEqual([s.durum, s.siparisOnerisi ?? null], ['siparis_verildi', null]);
    tamam(await kaydet(s, teklifle(s, a, { terminGun: 11, notlar: 'ORN siparişte' })));
  });

  test('5270: onaydan sonra değiştirmenin yolu değerlendirmedir; değişen teklif yeniden onay ister, sonra siparişi verilir', async () => {
    const o = await onayli();
    assert.deepEqual(ileti(await kaydet(o.t, { ...satirla(o.t, o.a, o.k1, { birimFiyat: '11' }), durum: 'iptal', iptalNedeni: 'ORN' })), [422, ILETI.onayli]);
    const acik = tamam<Talep>(await kaydet(o.t, { ...satirla(o.t, o.a, o.k1, { birimFiyat: '11' }), durum: 'degerlendirme' }));
    assert.equal(acik.teklifler.find((q) => q.id === o.a)!.fiyatlar.find((f) => f.kalemId === o.k1)!.birimFiyat, '11');
    const onayda = tamam<Talep>(await kaydet(acik, { durum: 'onayda' }));
    assert.equal((await siparisVer(o, onayda, '11')).statusCode, 422);
    // Yeni onay bekleyen karar kilitli değildir.
    const bekleyen = tamam<Talep>(await kaydet(onayda, teklifle(onayda, o.a, { nakliye: '20' })));
    const s = tamam<Talep>(await siparisVer(o, await onayla(bekleyen), '11'));
    assert.deepEqual([s.durum, s.siparisOnerisi ?? null], ['siparis_verildi', null]);
  });

  test('5270: "Yalnız böl" onay bekleyen kararda kalemi aynı kayıtta böler; onaylı kararda önce Düzenle gerekir (4658)', async () => {
    const bol = (t: Talep, k1: string): Degisen => {
      const [yeniId, ilk] = [randomUUID(), t.kalemler.find((k) => k.id === k1)!];
      return {
        durum: 'degerlendirme', karar: null, kalemler: t.kalemler.flatMap((k) => (k.id === k1 ? [{ ...ilk, miktar: '6' }, { ...ilk, id: yeniId, miktar: '4' }] : [k])),
        teklifler: t.teklifler.map((q) => ({ ...q, fiyatlar: [...q.fiyatlar, { ...q.fiyatlar.find((f) => f.kalemId === k1)!, kalemId: yeniId }] })),
      };
    };
    const o = await onayli();
    assert.deepEqual(ileti(await kaydet(o.t, bol(o.t, o.k1))), [422, ILETILER.onayliKararDegismez]);
    const acik = tamam<Talep>(await kaydet(o.t, { durum: 'degerlendirme' }));
    // Onay geçmişi durur ama yeniden onaya giden kararda sayılmaz.
    const bekleyen = tamam<Talep>(await kaydet(acik, { durum: 'onayda' }));
    const r = tamam<Talep>(await kaydet(bekleyen, bol(bekleyen, o.k1)));
    assert.deepEqual([r.durum, r.karar, r.kalemler.map((k) => k.miktar)], ['degerlendirme', null, ['6', '4', '4', '1']]);
  });

  test('5270: iptalden dönen talep onaylandığı teklifle döner ve siparişini verebilir; fazlası onaya düşer', async () => {
    const o = await iptalli();
    assert.deepEqual(ileti(await kaydet(o.t, satirla(o.t, o.a, o.k1, { birimFiyat: '100' }))), [422, ILETI.iptal]);
    assert.deepEqual(ileti(await kaydet(o.t, satirla(o.t, o.b, o.k1, { birimFiyat: '1' }))), [422, ILETI.iptal]);
    tamam(await kaydet(o.t, { karar: { ...o.t.karar!, ogrenilenler: 'ORN öğrenilen' } }));
    const donen = await geriAl(await oku(o.t.id));
    assert.equal(donen.durum, 'onayda');
    const oneri = tamam<Talep>(await siparisVer(o, donen, '100', 'ORN'));
    assert.deepEqual([oneri.durum, oneri.siparisOnerisi?.tur], ['onayda', 'siparis-ver']);
    const o2 = await iptalli();
    assert.equal(tamam<Talep>(await siparisVer(o2, await geriAl(o2.t))).durum, 'siparis_verildi');
  });
});
