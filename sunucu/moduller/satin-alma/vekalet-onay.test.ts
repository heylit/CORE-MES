import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, MalzemeSecenekleriCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { ILETILER, SIPARIS_RET_ONEKI } from './kurallar.ts';
import { onayKarari } from '../../test-ortak.ts';
import { FIRMALAR_ONAYLI_BASLAR, KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 4421 D4 (4415 a): onay yollarında vekalet. Vekalet aralığı gerçek güne bağlı olmasın diye geniş yazılır (2020-2099).
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('satin-alma onay vekaleti 4421 D4 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c: Record<string, string> = {};
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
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
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    c[kullaniciAdi] = await giris(kullaniciAdi);
  }
  const vekaletVer = (veren: string, vekil: string): Promise<number> =>
    vt().tek<{ id: number }>(
      `INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id)
       VALUES ($1, $2, 'satin-alma.onayla', '2020-01-01', '2099-12-31', $1) RETURNING id`, [kisi[veren], kisi[vekil]]).then((r) => r!.id);
  const vekaletIptal = (id: number) =>
    vt().sorgu('UPDATE kisi_vekaleti SET iptal_zamani = now(), iptal_eden_kisi_id = veren_kisi_id, surum = surum + 1 WHERE id = $1', [id]);
  const ayar = async (ad: string, deger: boolean) => tamam(await istek(c.yonetici!, 'POST', `/ayarlar/${ad}/degistir`, { deger }));

  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const kalem = (ad: string, miktar: string) => ({ id: randomUUID(), katalogId: KATALOG, ad, ozellik: '', miktar, birim: 'adet', kategori: '' });
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][]) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
    notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })),
  });
  const onay = (sonuc: 'onay' | 'ret' = 'onay', notlar = '') => ({ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc, dortGozsuz: false, notlar });

  // Onaydaki talep: açan `acan` (varsayılan talep), karar satın almanın. K1 10 x 10, K2 4 x 5 (120 TL).
  async function onayda(acan = 'talep'): Promise<{ t: Talep; k1: string; k2: string; a: string }> {
    const g = {
      id: randomUUID(), baslik: 'ORN vekalet talebi', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c[acan]!, 'POST', '/satin-alma-talepleri/ac', g));
    const [k1, k2] = t.kalemler.map((k) => k.id) as [string, string];
    const a = teklif(firmaA, 'ORN Tedarik A', [[k1, '10'], [k2, '5']]);
    const b = teklif(firmaB, 'ORN Tedarik B', [[k1, '12'], [k2, '5']]);
    const deg = tamam<Talep>(await kaydet(c.satinalma!, { ...govde(t), durum: 'degerlendirme', teklifler: [a, b] }));
    const son = tamam<Talep>(await kaydet(c.satinalma!, {
      ...govde(deg), durum: 'onayda', teklifler: [a, b],
      karar: { mod: 'tek', teklifId: a.id, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    }));
    return { t: son, k1, k2, a: a.id };
  }
  const baslik = (teklifId: string) => ({
    teklifId, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '',
  });
  const pay = (kalemId: string, teklifId: string, miktar: string, birimFiyat: string) => ({ kalemId, teklifId, miktar, birimFiyat, beklenenTeslim: null, notlar: '' });
  const oneriKarari = (kim: string, t: Talep, sonuc: 'onay' | 'ret', notlar = '') =>
    istek(kim, 'POST', `/satin-alma-talepleri/${t.id}/siparis-onerisi-karari`, { sonuc, notlar, surum: t.surum });
  const sonOnayVekaleti = async (talepId: string) =>
    (await vt().tek<{ vekalet_id: number | null; kisi_id: number }>('SELECT vekalet_id, kisi_id FROM satin_alma_onay WHERE talep_id = $1 ORDER BY zaman DESC, id DESC LIMIT 1', [talepId]))!;

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_vekalet');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(FIRMALAR_ONAYLI_BASLAR);
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    await rolluKisi('satinalma', 'satin_alma');
    await rolluKisi('mudur', 'mudur');
    await rolluKisi('mudur2', 'mudur');
    await rolluKisi('talep', 'kalite');
    await rolluKisi('vekil', 'planlama_proje');
    await rolluKisi('kendi', 'mudur');
    await rolluKisi('gecmis', 'planlama_proje');
    const firmaAc = async (ad: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici!, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma;
      tamam<Tedarikci>(await istek(c.satinalma!, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firmaAc('ORN Tedarik A');
    firmaB = await firmaAc('ORN Tedarik B');
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/sa-vk-1/kaydet', {
      kayit: { id: 'sa-vk-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-SVK-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|satin-alma|sa-vk-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    const malzeme = tamam<MalzemeSecenekleriCevabi>(await istek(c.satinalma!, 'GET', '/satin-alma-malzeme-secenekleri?ara=HM-SVK-00001')).malzemeler.find((m) => m.kod === 'HM-SVK-00001')!.no;
    KATALOG = tamam<{ id: string }>(await istek(c.satinalma!, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: malzeme, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
    await vekaletVer('mudur', 'vekil');
    await vekaletVer('mudur', 'kendi');
  });
  after(async () => { await ortam?.kaldir(); });

  test('karar onayı: vekil verenin adına onaylar; kayıtta vekalet, çıktıda "vekaleten" adı; kendi onayı olan vekalet yazmaz (SAT-V1)', async () => {
    const { t } = await onayda();
    const r = tamam<Talep>(await kaydet(c.vekil!, { ...govde(t), onaylar: [onay()] }));
    const son = r.onaylar.at(-1)!;
    assert.deepEqual([son.kisiId, son.sonuc, son.vekaletenAdi], [kisi.vekil, 'onay', 'Deneme mudur']);
    assert.notEqual((await sonOnayVekaleti(t.id)).vekalet_id, null);
    assert.deepEqual(await onayKarari(vt(), 'satin-alma.talep-onay-bekliyor', t.id), ['onaylandi', kisi.vekil, kisi.mudur], 'onay geçmişi: vekil, veren adına (4455)');
    const { t: t2 } = await onayda();
    const r2 = tamam<Talep>(await kaydet(c.kendi!, { ...govde(t2), onaylar: [onay()] }));
    assert.equal(r2.onaylar.at(-1)!.vekaletenAdi, null);
    assert.equal((await sonOnayVekaleti(t2.id)).vekalet_id, null);
    assert.deepEqual(await onayKarari(vt(), 'satin-alma.talep-onay-bekliyor', t2.id), ['onaylandi', kisi.kendi, null]);
  });

  test('SAT-V3: vekil kendi açtığı talebi onaylayamaz (dört göz kapalı da), reddedebilir', async () => {
    await ayar('satin-alma.dort-goz', false);
    try {
      const { t } = await onayda('vekil');
      const red = await kaydet(c.vekil!, { ...govde(t), onaylar: [onay()] });
      assert.equal(red.statusCode, 403, red.body);
      assert.match(red.body, new RegExp(ILETILER.vekilKendiBelgesi));
      const ret = tamam<Talep>(await kaydet(c.vekil!, { ...govde(t), durum: 'degerlendirme', onaylar: [onay('ret', 'ORN ret')] }));
      assert.equal(ret.onaylar.at(-1)!.vekaletenAdi, 'Deneme mudur');
      assert.deepEqual(await onayKarari(vt(), 'satin-alma.talep-onay-bekliyor', t.id), ['reddedildi', kisi.vekil, kisi.mudur]);
    } finally {
      await ayar('satin-alma.dort-goz', true);
    }
  });

  test('SAT-V2: veren talebi açtıysa vekil de onaylayamaz (dört göz açık); kapalıyken onay dört gözsüz yazılır', async () => {
    const { t } = await onayda('mudur');
    const red = await kaydet(c.vekil!, { ...govde(t), onaylar: [onay()] });
    assert.equal(red.statusCode, 403, red.body);
    assert.match(red.body, new RegExp(ILETILER.dortGozTalepEden));
    await ayar('satin-alma.dort-goz', false);
    try {
      const r = tamam<Talep>(await kaydet(c.vekil!, { ...govde(t), onaylar: [onay()] }));
      assert.equal(r.onaylar.at(-1)!.dortGozsuz, true);
    } finally {
      await ayar('satin-alma.dort-goz', true);
    }
  });

  test('SAT-V4, SAT-V5: kademe verenin rolüyle denetlenir; iki verenden geçen yazılır, hiçbiri geçmezse ilk ret', async () => {
    const samRol = (await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'satin_alma_muduru'"))!.id;
    const a = tamam<AcilisCevabi>(await istek(c.satinalma!, 'GET', '/satin-alma-acilis')).ayarlar;
    // Tek basamak: yalnız mudur2 kişi olarak yazılı; mudur (ilk veren) geçemez.
    tamam(await istek(c.yonetici!, 'POST', '/satin-alma-ayarlari/kaydet', {
      agirliklar: a.agirliklar, gecerlilikGun: a.gecerlilikGun, enAzTeklif: a.enAzTeklif, fiyatUyariYuzdesi: a.fiyatUyariYuzdesi,
      kurlar: a.kurlar.map((k) => ({ paraBirimi: k.paraBirimi })), kategoriler: a.kategoriler, birimler: a.birimler,
      onayLimitleri: [{ azamiTutar: null, seviye: 'Deneme basamak', rolId: samRol, kisiIdleri: [kisi.mudur2!] }], surum: a.surum,
    }));
    await ayar('satin-alma.onay-kademesi', true);
    try {
      let { t } = await onayda();
      const red = await kaydet(c.vekil!, { ...govde(t), onaylar: [onay()] });
      assert.equal(red.statusCode, 403, red.body);
      assert.match(red.body, /basamağınız/);
      const ikinci = await vekaletVer('mudur2', 'vekil');
      try {
        ({ t } = await onayda());
        const r = tamam<Talep>(await kaydet(c.vekil!, { ...govde(t), onaylar: [onay()] }));
        assert.equal(r.onaylar.at(-1)!.vekaletenAdi, 'Deneme mudur2');
        assert.equal((await sonOnayVekaleti(t.id)).vekalet_id, ikinci);
      } finally {
        await vekaletIptal(ikinci);
      }
    } finally {
      await ayar('satin-alma.onay-kademesi', false);
    }
  });

  test('sipariş onayı ve reti vekaletle; ret harekete önek ve vekaleten adıyla düşer', async () => {
    const { t, k1, k2, a } = await onayda();
    const onayli = tamam<Talep>(await kaydet(c.mudur!, { ...govde(t), onaylar: [onay()] }));
    const oneri = tamam<Talep>(await istek(c.satinalma!, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`,
      { siparisler: [baslik(a)], paylar: [pay(k1, a, '10', '11'), pay(k2, a, '4', '5')], gerekce: 'ORN fiyat arttı', surum: onayli.surum }));
    assert.equal(oneri.siparisOnerisi?.tur, 'siparis-ver');
    const ret = tamam<Talep>(await oneriKarari(c.vekil!, oneri, 'ret', 'ORN pahalı'));
    assert.ok(ret.hareketler.some((h) => h.metin.startsWith(SIPARIS_RET_ONEKI) && h.metin.includes('(vekaleten Deneme mudur adına)')), JSON.stringify(ret.hareketler.at(-1)));
    assert.deepEqual(await onayKarari(vt(), 'satin-alma.talep-onay-bekliyor', `${t.id}:siparis`), ['reddedildi', kisi.vekil, kisi.mudur]);
    const oneri2 = tamam<Talep>(await istek(c.satinalma!, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`,
      { siparisler: [baslik(a)], paylar: [pay(k1, a, '10', '11'), pay(k2, a, '4', '5')], gerekce: 'ORN fiyat arttı', surum: ret.surum }));
    const son = tamam<Talep>(await oneriKarari(c.vekil!, oneri2, 'onay'));
    assert.equal(son.durum, 'siparis_verildi');
    assert.equal(son.onaylar.at(-1)!.vekaletenAdi, 'Deneme mudur');
    assert.deepEqual(await onayKarari(vt(), 'satin-alma.talep-onay-bekliyor', `${t.id}:siparis`), ['onaylandi', kisi.vekil, kisi.mudur]);
  });

  test('sipariş değişikliği: vekil öneriyi onaylar (vekaletli kayıt); yalnız vekaletle değiştir uçlarına girilmez; satın almacı vekilin değişikliği öneriye düşer', async () => {
    const { t, k1, k2, a } = await onayda();
    const onayli = tamam<Talep>(await kaydet(c.mudur!, { ...govde(t), onaylar: [onay()] }));
    const sip = tamam<Talep>(await istek(c.satinalma!, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`,
      { siparisler: [baslik(a)], paylar: [pay(k1, a, '10', '10'), pay(k2, a, '4', '5')], gerekce: '', surum: onayli.surum }));
    assert.equal(sip.durum, 'siparis_verildi');
    const degistir = (kim: string, x: Talep, miktar: string) => {
      const s = x.karar!.siparisler.find((y) => y.teklifId === a)!;
      const q = x.teklifler.find((y) => y.id === a)!;
      return istek(kim, 'POST', `/satin-alma-talepleri/${x.id}/siparis-degistir`, {
        teklifId: a, gerekce: 'ORN gerekçe', teyitKisi: 'ORN telefon', teyitTarihi: '2026-11-24', surum: x.surum,
        baslik: { vadeGun: q.vadeGun, kdvOrani: s.kdvOrani ?? null, teslimYeri: s.teslimYeri ?? '', tedarikciNotu: s.tedarikciNotu ?? '', icNot: s.icNot ?? '' },
        satirlar: s.satirlar.map((r) => ({
          kalemId: r.kalemId, miktar: r.kalemId === k1 ? miktar : r.miktar, birim: r.birim, birimFiyat: q.fiyatlar.find((f) => f.kalemId === r.kalemId)!.birimFiyat,
          beklenenTeslim: r.beklenenTeslim ?? null, notlar: r.notlar ?? '', iptal: false,
        })),
      });
    };
    // Risk k1: yalnız vekaletle onayı olan, kendi yazma yetkisi yokken değiştir uçlarına giremez.
    const girmez = await degistir(c.vekil!, sip, '12');
    assert.equal(girmez.statusCode, 403, girmez.body);
    assert.match(girmez.body, new RegExp(ILETILER.vekaletleYazilmaz));
    assert.equal((await istek(c.vekil!, 'POST', `/satin-alma-talepleri/${t.id}/siparis-kalemi-degistir`,
      { kalemId: k1, miktar: '15', birim: 'adet', gerekce: 'ORN', surum: sip.surum })).statusCode, 403);
    // SAT-V3: satın almacıya vekalet verilse de artış dört göz kapalıyken bile öneriye düşer.
    const saVekalet = await vekaletVer('mudur', 'satinalma');
    await ayar('satin-alma.dort-goz', false);
    let oneri: Talep;
    try {
      oneri = tamam<Talep>(await degistir(c.satinalma!, sip, '12'));
      assert.equal(oneri.siparisOnerisi?.tur, 'siparis-degistir');
    } finally {
      await ayar('satin-alma.dort-goz', true);
      await vekaletIptal(saVekalet);
    }
    const son = tamam<Talep>(await oneriKarari(c.vekil!, oneri, 'onay'));
    const g = son.karar!.siparisler.find((y) => y.teklifId === a)!.degisiklikler!.at(0)!;
    assert.deepEqual([g.sonuc, g.onaylayanKisiId, g.vekaletenAdi], ['onaylandi', kisi.vekil, 'Deneme mudur']);
    assert.deepEqual(await onayKarari(vt(), 'satin-alma.talep-onay-bekliyor', `${t.id}:siparis-degisikligi`), ['onaylandi', kisi.vekil, kisi.mudur]);
  });

  test('geri alma: vekalet iptali geçmiş onay kaydını ve vekaleten adını değiştirmez; kullanılmış vekalet silinemez', async () => {
    const ucuncu = await vekaletVer('mudur2', 'vekil');
    await vekaletIptal((await vt().tek<{ id: number }>("SELECT id FROM kisi_vekaleti WHERE veren_kisi_id = $1 AND vekil_kisi_id = $2 AND iptal_zamani IS NULL AND id <> $3 ORDER BY id LIMIT 1", [kisi.mudur, kisi.vekil, ucuncu]))!.id);
    try {
      const { t } = await onayda();
      tamam<Talep>(await kaydet(c.vekil!, { ...govde(t), onaylar: [onay()] }));
      await vekaletIptal(ucuncu);
      assert.equal((await sonOnayVekaleti(t.id)).vekalet_id, ucuncu);
      const sonra = tamam<AcilisCevabi>(await istek(c.mudur!, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === t.id)!;
      assert.equal(sonra.onaylar.at(-1)!.vekaletenAdi, 'Deneme mudur2');
      await assert.rejects(vt().sorgu('DELETE FROM kisi_vekaleti WHERE id = $1', [ucuncu]));
      assert.equal((await kaydet(c.vekil!, { ...govde((await onayda()).t), onaylar: [onay()] })).statusCode, 403, 'etkin vekalet kalmadı');
    } finally {
      await vekaletVer('mudur', 'vekil');
    }
  });

  test('bildirim: onay bekleyen talep etkin vekile de gider; iptal edilmiş vekalette gitmez (Risk k2)', async () => {
    const say = async (kim: string) =>
      (await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = 'satin-alma.talep-onay-bekliyor'", [kisi[kim]]))!.n;
    const once = await say('vekil');
    await onayda();
    assert.equal(await say('vekil'), once + 1);
    await vekaletVer('mudur2', 'talep').then(vekaletIptal);
    const talepOnce = await say('talep');
    await onayda('vekil');
    assert.equal(await say('talep'), talepOnce, 'iptal edilen vekaletin vekili almaz');
  });
  test('Onaylar sayacı: aralıktaki vekile gelir; aralığı geçmiş ya da iptal edilmiş vekalette gelmez (null)', async () => {
    const sayac = async (k: string) => tamam<Record<string, number | null>>(await istek(c[k]!, 'GET', '/satin-alma-menu-sayaclari')).onaylar;
    await vt().sorgu(
      `INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id)
       VALUES ($1, $2, 'satin-alma.onayla', '2020-01-01', '2020-12-31', $1)`, [kisi.mudur, kisi.gecmis]);
    assert.equal(await sayac('gecmis'), null);
    const id = await vekaletVer('mudur2', 'gecmis');
    assert.equal(typeof await sayac('gecmis'), 'number');
    await vekaletIptal(id);
    assert.equal(await sayac('gecmis'), null);
  });
});
