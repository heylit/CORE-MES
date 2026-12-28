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
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { ILETILER } from './kurallar.ts';
import { teklifIstegiGonderildi } from './sorgular.ts';
import { talepOku } from './servis.ts';
import { KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 4508 D1: kalem bazlı teklif isteği (gerçek PostgreSQL): göç, okuma/yazma, retler, eski isteğin seçimliye dönüşü, kalem silme ve ekleme, ayırma.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('satin-alma teklif isteği kalemleri 4508 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
  let firmaC = 0;
  let KATALOG = '';

  const vt = () => ortam!.vt;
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
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    return giris(kullaniciAdi);
  }
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const kalem = (ad: string, miktar: string) => ({ id: randomUUID(), katalogId: KATALOG, ad, ozellik: '', miktar, birim: 'adet', kategori: '' });
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][]) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-20', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
    notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })),
  });
  // Teklif istenen talep: K1 10, K2 4, K3 6 adet; teklif yok.
  async function istenen(): Promise<{ t: Talep; k: [string, string, string] }> {
    const g = {
      id: randomUUID(), baslik: 'ORN kalem bazlı istek', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4'), kalem('ORN-VIDA-6', '6')], teklifIstekleri: [], teklifler: [],
      karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const ist = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'teklif_isteniyor' }));
    return { t: ist, k: t.kalemler.map((x) => x.id) as [string, string, string] };
  }
  const istekler = (t: Talep) => Object.fromEntries(t.teklifIstekleri.map((r) => [r.firmaId, r.kalemIdleri ?? null]));
  const satirlar = (talepId: string) => ortam!.sahip.sorgu<{ firma: number; kalem: string; gonderim: string | null }>(
    'SELECT firma_id AS firma, kalem_id::text AS kalem, gonderim::text FROM satin_alma_teklif_istegi_kalemi WHERE talep_id = $1 ORDER BY firma_id, kalem_id', [talepId]);

  test('göç: eski istek kalem_secimli false ile kalır (bütün kalemler); satırlar istek ve kalemle CASCADE gider; bayrak kalkınca satırlar okunmaz', async () => {
    const { t, k } = await istenen();
    const eski = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [{ firmaId: firmaA, gonderim: null, sonTarih: null }] }));
    assert.deepEqual(istekler(eski), { [firmaA]: null });
    const bayrak = await ortam!.sahip.tek<{ b: boolean }>('SELECT kalem_secimli AS b FROM satin_alma_teklif_istegi WHERE talep_id = $1', [t.id]);
    assert.equal(bayrak!.b, false);
    assert.deepEqual(await satirlar(t.id), []);
    const secimli = tamam<Talep>(await kaydet(c.sa, { ...govde(eski), teklifIstekleri: [
      { firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [k[0], k[1]] }, { firmaId: firmaB, gonderim: null, sonTarih: null, kalemIdleri: [k[2]] }] }));
    await ortam!.sahip.sorgu('DELETE FROM satin_alma_teklif_istegi WHERE talep_id = $1 AND firma_id = $2', [t.id, firmaB]);
    assert.deepEqual((await satirlar(t.id)).map((r) => [r.firma, r.kalem]), [[firmaA, k[0]], [firmaA, k[1]]].sort((p, q) => String(p[1]).localeCompare(String(q[1]))));
    await ortam!.sahip.sorgu('DELETE FROM satin_alma_talep_kalemi WHERE talep_id = $1 AND id = $2', [t.id, k[1]]);
    assert.deepEqual((await satirlar(t.id)).map((r) => r.kalem), [k[0]]);
    // Geri dönüş sırası: önce bayrak, sonra satırlar; istek "hepsi" okunur, satırsız seçimli kalmaz.
    await ortam!.sahip.sorgu('UPDATE satin_alma_teklif_istegi SET kalem_secimli = false WHERE talep_id = $1', [t.id]);
    await ortam!.sahip.sorgu('DELETE FROM satin_alma_teklif_istegi_kalemi WHERE talep_id = $1', [t.id]);
    const geri = (await vt().tx((db) => talepOku(db, secimli.id)))!;
    assert.deepEqual(istekler(geri), { [firmaA]: null });
  });

  test('okuma/yazma: dizi seçimlidir (kalem sırasıyla); gelmeyen ya da null seçim var olan isteği korur, yeni istek bütün kalemler', async () => {
    const { t, k } = await istenen();
    const r1 = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [
      { firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [k[2], k[0]] }, { firmaId: firmaB, gonderim: null, sonTarih: null }] }));
    assert.deepEqual(istekler(r1), { [firmaA]: [k[0], k[2]], [firmaB]: null });
    // Alanı bilmeyen eski istemci: seçim kaybolmaz, "hepsi"ne dönmez.
    const yalin = r1.teklifIstekleri.map(({ kalemIdleri: _k, ...r }) => r);
    const r2 = tamam<Talep>(await kaydet(c.sa, { ...govde(r1), teklifIstekleri: yalin }));
    assert.deepEqual(istekler(r2), { [firmaA]: [k[0], k[2]], [firmaB]: null });
    const r3 = tamam<Talep>(await kaydet(c.sa, { ...govde(r2), teklifIstekleri: r2.teklifIstekleri.map((r) => ({ ...r, kalemIdleri: null })) }));
    assert.deepEqual(istekler(r3), { [firmaA]: [k[0], k[2]], [firmaB]: null });
    // Aynı firma yeniden seçimle gelir: yeni istek açılmaz, seçim değişir.
    const r4 = tamam<Talep>(await kaydet(c.sa, { ...govde(r3), teklifIstekleri: [{ firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [k[1]] }, r3.teklifIstekleri[1]!] }));
    assert.deepEqual(istekler(r4), { [firmaA]: [k[1]], [firmaB]: null });
    const n = await ortam!.sahip.tek<{ n: string }>('SELECT count(*)::text AS n FROM satin_alma_teklif_istegi WHERE talep_id = $1', [t.id]);
    assert.equal(n!.n, '2');
  });

  test('retler: boş seçim 422 "en az bir kalem", talepte olmayan kalem 400; kayıt değişmez', async () => {
    const { t, k } = await istenen();
    const bos = await kaydet(c.sa, { ...govde(t), teklifIstekleri: [{ firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [] }] });
    assert.equal(bos.statusCode, 422, bos.body);
    assert.match(bos.body, new RegExp(ILETILER.istekKalemsiz));
    const yabanci = await kaydet(c.sa, { ...govde(t), teklifIstekleri: [{ firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [k[0], randomUUID()] }] });
    assert.equal(yabanci.statusCode, 400, yabanci.body);
    assert.match(yabanci.body, new RegExp(ILETILER.istekKalemiYok.slice(0, 30)));
    const g = (await vt().tx((db) => talepOku(db, t.id)))!;
    assert.deepEqual(g.teklifIstekleri, []);
    assert.deepEqual(await satirlar(t.id), []);
  });

  test('4508 D4: tedarikçi kaydı olmayan firmaya (firma kartı, Logo\'dan alınan) istek eklenince firma Tedarikçiler\'e puansız girer; müşteri firması 422', async () => {
    const { t, k } = await istenen();
    const kart = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Kart Firma', tur: 'tedarikci' })).firma.id;
    const musteri = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Musteri Firma', tur: 'musteri' })).firma.id;
    const red = await kaydet(c.sa, { ...govde(t), teklifIstekleri: [{ firmaId: musteri, gonderim: null, sonTarih: null, kalemIdleri: [k[0]] }] });
    assert.equal(red.statusCode, 422, red.body);
    assert.match(red.body, new RegExp(ILETILER.firmaPasif.slice(0, 20)));
    const r = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [{ firmaId: kart, gonderim: null, sonTarih: null, kalemIdleri: [k[1]] }] }));
    assert.deepEqual(istekler(r), { [kart]: [k[1]] });
    const ted = await ortam!.sahip.tek<{ puan: number | null }>('SELECT puan FROM satin_alma_tedarikci WHERE firma_id = $1', [kart]);
    assert.deepEqual(ted, { puan: null });
    // Var olan tedarikçinin kaydı değişmez.
    const once = await ortam!.sahip.tek<{ puan: number | null; surum: number }>('SELECT puan, surum FROM satin_alma_tedarikci WHERE firma_id = $1', [firmaA]);
    tamam<Talep>(await kaydet(c.sa, { ...govde(r), teklifIstekleri: [...r.teklifIstekleri, { firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [k[0]] }] }));
    assert.deepEqual(await ortam!.sahip.tek('SELECT puan, surum FROM satin_alma_tedarikci WHERE firma_id = $1', [firmaA]), once);
  });

  test('4508 D5: istenmeyen kaleme fiyat ve karar payı 400; teklifi gelmiş kalem istekten çıkarılamaz (422), teklifsiz kalem çıkar; kayıt değişmez', async () => {
    const { t, k } = await istenen();
    const r = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [{ firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [k[0], k[1]] }] }));
    const fazla = await kaydet(c.sa, { ...govde(r), durum: 'degerlendirme', teklifler: [teklif(firmaA, 'ORN Tedarik A', [[k[0], '10'], [k[2], '5']])] });
    assert.equal(fazla.statusCode, 400, fazla.body);
    assert.match(fazla.body, new RegExp(ILETILER.istenmeyenFiyat.slice(0, 30)));
    const q = teklif(firmaA, 'ORN Tedarik A', [[k[0], '10']]);
    const r2 = tamam<Talep>(await kaydet(c.sa, { ...govde(r), durum: 'degerlendirme', teklifler: [q] }));
    const pay = await kaydet(c.sa, { ...govde(r2), karar: { mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: k[0], teklifId: q.id }, { kalemId: k[2], teklifId: q.id }],
      gerekce: '', kararVerenKisiId: null, kararTarihi: '2026-12-01', ogrenilenler: '', sabitKurlar: [], siparisler: [] } });
    assert.equal(pay.statusCode, 400, pay.body);
    assert.match(pay.body, new RegExp(ILETILER.istenmeyenKarar.slice(0, 30)));
    const cik = await kaydet(c.sa, { ...govde(r2), teklifIstekleri: [{ ...r2.teklifIstekleri[0]!, kalemIdleri: [k[1]] }] });
    assert.equal(cik.statusCode, 422, cik.body);
    assert.match(cik.body, new RegExp(ILETILER.teklifliKalemCikmaz));
    const r3 = tamam<Talep>(await kaydet(c.sa, { ...govde(r2), teklifIstekleri: [{ ...r2.teklifIstekleri[0]!, kalemIdleri: [k[0]] }] }));
    assert.deepEqual(istekler(r3), { [firmaA]: [k[0]] });
  });

  test('4508 D5: gönderilmiş seçimli isteğe kalem eklenince "yeniden gönderilecek"; form yeniden verilince yalnız yeni kalem bugünün gönderimini alır', async () => {
    const { t, k } = await istenen();
    const r = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [{ firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [k[0]] }] }));
    await vt().tx((db) => teklifIstegiGonderildi(db, t.id, firmaA, '2026-12-01'));
    const gonderilmis = (await vt().tx((db) => talepOku(db, t.id)))!;
    assert.equal(gonderilmis.teklifIstekleri[0]!.yenidenGonderilecek, false);
    const eklendi = tamam<Talep>(await kaydet(c.sa, { ...govde(gonderilmis), surum: gonderilmis.surum, teklifIstekleri: [{ ...gonderilmis.teklifIstekleri[0]!, kalemIdleri: [k[0], k[1]] }] }));
    assert.equal(eklendi.teklifIstekleri[0]!.yenidenGonderilecek, true);
    assert.deepEqual((await satirlar(t.id)).map((x) => [x.kalem, x.gonderim]), [[k[0], '2026-12-01'], [k[1], null]].sort((p, q) => String(p[0]).localeCompare(String(q[0]))));
    const yeniden = tamam<Talep>(await kaydet(c.sa, { ...govde(eklendi), teklifIstekleri: [{ ...eklendi.teklifIstekleri[0]!, kalemleriGonderildi: true }] }));
    assert.equal(yeniden.teklifIstekleri[0]!.yenidenGonderilecek, false);
    assert.equal(yeniden.teklifIstekleri[0]!.gonderim, '2026-12-01');
    const satir = await satirlar(t.id);
    assert.equal(satir.find((x) => x.kalem === k[0])!.gonderim, '2026-12-01');
    assert.notEqual(satir.find((x) => x.kalem === k[1])!.gonderim, null);
    void r;
  });

  test('4508 D4 (Test): isteği olan firma sonradan pasife alınsa da talebin başka kaydı geçer; var olan isteğin firması yeniden denetlenmez', async () => {
    const { t, k } = await istenen();
    const pasif = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Sonra Pasif', tur: 'tedarikci' })).firma.id;
    const r = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [{ firmaId: pasif, gonderim: null, sonTarih: null, kalemIdleri: [k[0]] }] }));
    await ortam!.sahip.sorgu("UPDATE musteri_tedarikci_firma SET aktif = false WHERE id = $1", [pasif]);
    const sonra = tamam<Talep>(await kaydet(c.sa, { ...govde(r), notlar: 'ORN sonraki kayıt' }));
    assert.deepEqual(istekler(sonra), { [pasif]: [k[0]] });
  });

  test('T2-1: gönderilmiş eski istek seçimliye dönerken önceki kalemler gönderim günüyle satır olur; aynı kayıtta eklenen kalem boş gönderimle', async () => {
    const { t, k } = await istenen();
    const eski = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [{ firmaId: firmaA, gonderim: '2026-11-20', sonTarih: null }] }));
    const yeni = kalem('ORN-SOMUN-8', '8');
    const r = tamam<Talep>(await kaydet(c.sa, { ...govde(eski), kalemler: [...eski.kalemler, yeni],
      teklifIstekleri: [{ firmaId: firmaA, gonderim: '2026-11-20', sonTarih: null, kalemIdleri: [k[0], k[2], yeni.id] }] }));
    assert.deepEqual(istekler(r), { [firmaA]: [k[0], k[2], yeni.id] });
    const gun = Object.fromEntries((await satirlar(t.id)).map((x) => [x.kalem, x.gonderim]));
    assert.deepEqual([gun[k[0]], gun[k[2]], gun[yeni.id]], ['2026-11-20', '2026-11-20', null]);
    // E-posta gidince boş gönderim yazılır, ilk gün kalır.
    await vt().tx((db) => teklifIstegiGonderildi(db, t.id, firmaA, '2026-12-01'));
    const sonra = Object.fromEntries((await satirlar(t.id)).map((x) => [x.kalem, x.gonderim]));
    assert.deepEqual([sonra[k[0]], sonra[yeni.id]], ['2026-11-20', '2026-12-01']);
  });

  test('kalem silinir: seçimli teklifsiz isteğin son kalemi gidince istek kalkar (hepsi olmaz); teklifli istek kalır; eski istek etkilenmez; sonradan eklenen kalemi seçimli istek almaz', async () => {
    const { t, k } = await istenen();
    const ilk = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [
      { firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [k[1]] },
      { firmaId: firmaB, gonderim: null, sonTarih: null },
      { firmaId: firmaC, gonderim: null, sonTarih: null, kalemIdleri: [k[1]] }] }));
    // C'nin teklifi var (yalnız istenen K2'ye fiyat; D5'ten beri istenmeyen kaleme fiyat yazılmaz). K2 fiyatıyla silinince C'nin isteği teklifi olduğu için kalır.
    const qc = teklif(firmaC, 'ORN Tedarik C', [[k[1], '7']]);
    const teklifli = tamam<Talep>(await kaydet(c.sa, { ...govde(ilk), teklifler: [qc] }));
    const yeni = kalem('ORN-SOMUN-8', '8');
    const r = tamam<Talep>(await kaydet(c.sa, { ...govde(teklifli), kalemler: [teklifli.kalemler[0]!, teklifli.kalemler[2]!, yeni],
      teklifler: teklifli.teklifler.map((q) => ({ ...q, fiyatlar: q.fiyatlar.filter((f) => f.kalemId !== k[1]) })) }));
    assert.deepEqual(istekler(r), { [firmaB]: null, [firmaC]: [] });
    // Okunan boş seçim geri gelirse kayıt reddedilmez.
    const tekrar = tamam<Talep>(await kaydet(c.sa, { ...govde(r) }));
    assert.deepEqual(istekler(tekrar), { [firmaB]: null, [firmaC]: [] });
    const s = tamam<Talep>(await kaydet(c.sa, { ...govde(tekrar), teklifIstekleri: [...tekrar.teklifIstekleri, { firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [k[0]] }] }));
    const son = tamam<Talep>(await kaydet(c.sa, { ...govde(s), kalemler: [...s.kalemler, kalem('ORN-BURC-4', '4')] }));
    assert.deepEqual(istekler(son)[firmaA], [k[0]], 'seçimli istek yeni kalemi almaz');
    assert.equal(istekler(son)[firmaB], null, 'eski istek bütün kalemler');
  });

  test('birleşik talepten ayırma (Risk D1-1): seçimli istek satırı olan kalem kaynağına FK hatasız döner; satırı kalmayan teklifsiz istek kalkar, kaynak istek almaz', async () => {
    const yeniT = (ad: string) => ({
      id: randomUUID(), baslik: `ORN ${ad}`, birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem(`ORN-${ad}`, '5')], teklifIstekleri: [], teklifler: [],
      karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    }) as unknown as TalepGovdesi;
    const a = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', yeniT('MIL')));
    const b = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', yeniT('PUL')));
    const m = tamam<Talep>(await istek(c.sa, 'POST', '/satin-alma-talepleri/birlestir', { id: randomUUID(), talepIdleri: [a.id, b.id] }));
    const [ka, kb] = [a.kalemler[0]!.id, b.kalemler[0]!.id];
    const ist = tamam<Talep>(await kaydet(c.sa, { ...govde(m), durum: 'teklif_isteniyor', teklifIstekleri: [
      { firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [ka] }, { firmaId: firmaB, gonderim: null, sonTarih: null, kalemIdleri: [ka, kb] }] }));
    const ayrilan = tamam<Talep>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${ist.id}/ayir`, { surum: ist.surum, talepIdleri: [a.id] }));
    assert.deepEqual(istekler(ayrilan), { [firmaB]: [kb] });
    assert.deepEqual((await vt().tx((db) => talepOku(db, a.id)))!.teklifIstekleri, []);
    assert.deepEqual((await satirlar(a.id)), []);
  });

  test('ayırma: seçimli istekli talep FK hatasız ayrılır; taşınan kalemin satırı yeni talebe aynı firmayla (gönderimiyle); kalemi taşınmayan firma yeni talepte istek almaz', async () => {
    const { t, k } = await istenen();
    const ist = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [
      { firmaId: firmaA, gonderim: '2026-11-18', sonTarih: null, kalemIdleri: [k[0], k[2]] },
      { firmaId: firmaB, gonderim: null, sonTarih: null, kalemIdleri: [k[1]] },
      { firmaId: firmaC, gonderim: null, sonTarih: null }] }));
    await vt().tx((db) => teklifIstegiGonderildi(db, t.id, firmaA, '2026-11-18'));
    const qa = teklif(firmaA, 'ORN Tedarik A', [[k[0], '10'], [k[2], '3']]);
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(ist), durum: 'degerlendirme', teklifler: [qa] }));
    const karar = { mod: 'tek', teklifId: qa.id, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-24', ogrenilenler: '', sabitKurlar: [], siparisler: [] };
    const r = tamam<{ kaynak: Talep; ayrilan: Talep }>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${deg.id}/parcali-onaya-gonder`,
      { ayrilanTalepId: randomUUID(), kalanKalemIdleri: [k[2]], karar: { ...karar }, surum: deg.surum }));
    assert.deepEqual(istekler(r.ayrilan), { [firmaA]: [k[2]], [firmaC]: null });
    assert.deepEqual(istekler(r.kaynak), { [firmaA]: [k[0]], [firmaB]: [k[1]], [firmaC]: null });
    assert.deepEqual((await satirlar(r.ayrilan.id)).map((x) => [x.firma, x.kalem, x.gonderim]), [[firmaA, k[2], '2026-11-18']]);
    // 4508 D6 (Risk): seçim izi ayrılan talebe aynen geçer (değerlendirmesi olmayan firma, ilk ekleyen).
    const iz = (id: string) => ortam!.sahip.sorgu<{ firma: number; durum: string | null; kisi: number | null }>(
      'SELECT firma_id AS firma, secim_durumu AS durum, secen_kisi_id AS kisi FROM satin_alma_teklif_istegi WHERE talep_id = $1 AND firma_id = ANY($2::int[]) ORDER BY firma_id', [id, [firmaA, firmaC]]);
    const kaynakIzi = await iz(r.kaynak.id);
    assert.ok(kaynakIzi.every((x) => x.durum === 'kayit_yok' && x.kisi === kisi.satinalma!), JSON.stringify(kaynakIzi));
    assert.deepEqual(await iz(r.ayrilan.id), kaynakIzi);
  });

  test('4508 D6 (6a, 6b): onaylı olmayan, siparişe kapalı ve değerlendirmesi olmayan firmaya istek yazılır; iz kişi, zaman ve durumla sunucuda kalır', async () => {
    const tdYaz = (firmaId: number, durum: string) => ortam!.sahip.sorgu(
      `INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, gerekce, kisi_id) VALUES ($1, $2, 'elle', 'Deneme', $3)
       ON CONFLICT (firma_id) DO UPDATE SET durum = EXCLUDED.durum`, [firmaId, durum, kisi.satinalma!]);
    await tdYaz(firmaA, 'onayli');
    await tdYaz(firmaB, 'askida');
    await ortam!.sahip.sorgu('DELETE FROM kalite_merkezi_td_durum WHERE firma_id = $1', [firmaC]);
    try {
      const { t, k } = await istenen();
      const r = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [
        { firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: [k[0]] }, { firmaId: firmaB, gonderim: null, sonTarih: null, kalemIdleri: [k[1]] },
        { firmaId: firmaC, gonderim: null, sonTarih: null, kalemIdleri: [k[2]] }] }));
      assert.deepEqual(istekler(r), { [firmaA]: [k[0]], [firmaB]: [k[1]], [firmaC]: [k[2]] });
      const iz = () => ortam!.sahip.sorgu<{ firma: number; durum: string | null; kisi: number | null; zamanli: boolean }>(
        `SELECT firma_id AS firma, secim_durumu AS durum, secen_kisi_id AS kisi, secim_zamani IS NOT NULL AS zamanli
           FROM satin_alma_teklif_istegi WHERE talep_id = $1 ORDER BY firma_id`, [t.id]);
      const ilk = await iz();
      assert.deepEqual(ilk.map((x) => [x.firma, x.durum, x.kisi, x.zamanli]), [
        [firmaA, null, null, false], [firmaB, 'askida', kisi.satinalma!, true], [firmaC, 'kayit_yok', kisi.satinalma!, true]].sort((p, q) => Number(p[0]) - Number(q[0])));
      // Sonra durum değişse ve talep yeniden kaydedilse de ilk iz kalır; kayıt izi değiştirmez.
      await tdYaz(firmaB, 'onayli');
      tamam<Talep>(await kaydet(c.sa, { ...govde(r), baslik: 'ORN kalem bazlı istek 2' }));
      assert.deepEqual(await iz(), ilk);
      // İz yarım yazılamaz (kısıt).
      await assert.rejects(ortam!.sahip.sorgu('UPDATE satin_alma_teklif_istegi SET secen_kisi_id = NULL WHERE talep_id = $1 AND firma_id = $2', [t.id, firmaB]),
        /satin_alma_teklif_istegi_secim_izi/);
    } finally {
      await ortam!.sahip.sorgu('DELETE FROM kalite_merkezi_td_durum WHERE firma_id = ANY($1::int[])', [[firmaA, firmaB, firmaC]]);
    }
  });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_teklif_istegi_kalemi');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.talep = await rolluKisi('talep', 'kalite');
    const firmaAc = async (ad: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firmaAc('ORN Tedarik A');
    firmaB = await firmaAc('ORN Tedarik B');
    firmaC = await firmaAc('ORN Tedarik C');
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/sa-tik-1/kaydet', {
      kayit: { id: 'sa-tik-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-TIK-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|satin-alma|sa-tik-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    const secenek = tamam<MalzemeSecenekleriCevabi>(await istek(c.sa, 'GET', '/satin-alma-malzeme-secenekleri?ara=HM-TIK-00001')).malzemeler.find((m) => m.kod === 'HM-TIK-00001')!;
    // 4540 (5): seçenek malzeme cinsini (CORE kart türü) taşır.
    assert.equal(secenek.tur, 'hammadde');
    const MALZEME = secenek.no;
    KATALOG = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: MALZEME, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
  });
  after(async () => { await ortam?.kaldir(); });
});
