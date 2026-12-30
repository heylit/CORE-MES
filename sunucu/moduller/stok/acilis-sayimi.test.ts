import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { acilisIptalCevabi, acilisIptalOzetiCevabi, acilisSayimlariCevabi, acilisYerleriCevabi, araCevabi, acilisBirlestirCevabi, acilisTekrarCevabi, acilisTekrarlariCevabi, acilisBitirCevabi, acilisBitirOzetiCevabi, acilisSatirCevabi, acilisSayimiCevabi, acilisTaslakKartlariCevabi, type AcilisSatirGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { modulAyariDegistir } from '../ayarlar/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { acilisBekleyenleriYaz } from './servis.ts';
import { ACILIS_TEKRAR_ILK_SAYAN, acilisBirlestirmesi, acilisTekrarKarari, acilisTekrarSayimEngeli, acilisLogoFarki, acilisSifirlamasi, ACILIS_BELGESI_GERI_ALINMAZ, ACILIS_IPTAL_OTURUM_KAPALI, ACILIS_KART_ONAYI_BEKLIYOR, ACILIS_LOT_TURU_DEGISTI, ACILIS_OTURUM_KAPALI, acilisAciklamasi, acilisKesismeEngeli, acilisKonumEngeli, acilisYerAdi, acilisYuklemeEngeli } from './kurallar.ts';

// 4596 b: depo açılış sayımı. Oturum depo başına tektir ve açılırken deponun bakiye görüntüsünü alır; palet satırı kendi lot no'sunu alır
// ve aktif kartta stoğa girer; aynı kaynak kimliği ikinci satır açmaz; iptal ters hareketle geri alır, tüketilmiş lotta durur. Excel
// başlangıç yüklemesi açık oturumlu depoya yazmaz, açılış belgesi bütün olarak geri alınmaz (Risk R-2, R-4). Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  // malzemeler.yaz: depocu sayımda kendi taslak kartını açar (birleştirme yine kart onayı yetkisi ister, M7).
  depo: ['stok.sayim', 'stok.giris', 'stok.cikis', 'malzemeler.yaz'],
  mudur: ['stok.sayim', 'stok.giris', 'stok.geri-al'],
};
interface Cevap<T = unknown> { durum: number; govde: T }

describe('stok: açılış sayımı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  let yonetici = 0, sira = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kart(g: { tur?: string; birim?: string; skt?: boolean; durum?: string } = {}): Promise<{ no: number; kod: string }> {
    sira += 1;
    const onek = 'ORN-AS-';
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', [onek]);
    return (await o().sahip.tek<{ no: number; kod: string }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ($1, $2, $7, $3, $4, $5, $6, $6, CASE WHEN $2 = 'hizmet' THEN 'alinan' END) RETURNING no, stok_kodu AS kod`,
      [`orn-as-${sira}`, g.tur ?? 'hammadde', sira, g.durum ?? 'aktif',
        JSON.stringify({ id: `orn-as-${sira}`, com: { ad: `ORN açılış ${sira}`, birim: g.birim ?? 'kg', ...(g.skt ? { skt: true } : {}) } }), yonetici, onek]))!;
  }
  // Her test kendi deposunu açar: depo başına tek açık oturum testleri birbirine bağlamasın.
  async function depo(): Promise<{ id: number; kod: string; goz: (tur?: string) => Promise<{ id: number; kod: string }> }> {
    sira += 1;
    const kod = `ORNA${sira}`;
    const id = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_depo (kod, ad) VALUES ($1, $2) RETURNING id', [kod, `ORN açılış deposu ${sira}`]))!.id;
    const goz = async (tur = 'depo_zemini') => {
      sira += 1;
      const k = `ORN-AG-${sira}`;
      return { id: (await o().sahip.tek<{ id: number }>('INSERT INTO stok_konum (depo_id, kod, tur) VALUES ($1, $2, $3) RETURNING id', [id, k, tur]))!.id, kod: k };
    };
    return { id, kod, goz };
  }
  // 4614: depoda raf ve gözleri (raf_gozu); kod deponun içinde tekildir.
  async function raf(depoId: number, gozSayisi = 2): Promise<{ id: number; kod: string; gozler: { id: number; kod: string }[]; gozEkle: () => Promise<{ id: number; kod: string }> }> {
    sira += 1;
    const kod = `R${String(sira % 1000)}`.slice(0, 3);
    const id = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_raf (depo_id, kod, tur, numaralama, bolme_sayisi, kat_sayisi, bolme_genislik_m, derinlik_m, kat_araligi_m)
       VALUES ($1, $2, 'palet', 'sirali', 9, 1, 2.7, 1.1, 1.5) RETURNING id`, [depoId, kod]))!.id;
    let bolme = 0;
    const gozEkle = async () => {
      bolme += 1;
      const k = `${kod}-${String(bolme).padStart(2, '0')}-01-${sira}`;
      return { id: (await o().sahip.tek<{ id: number }>(
        "INSERT INTO stok_konum (depo_id, kod, tur, raf_id, bolme_no, kat_no) VALUES ($1, $2, 'raf_gozu', $3, $4, 1) RETURNING id", [depoId, k, id, bolme]))!.id, kod: k };
    };
    const gozler = [];
    for (let i = 0; i < gozSayisi; i += 1) gozler.push(await gozEkle());
    return { id, kod, gozler, gozEkle };
  }
  const eskiStok = async (malzemeKodu: string, konumKodu: string, miktar: string, lotNo?: string) => {
    const y = await istek('depo', 'POST', '/stok/baslangic-stogu', {
      dosyaOzeti: createHash('sha256').update(randomBytes(64)).digest('hex'), dosyaAdi: 'ORN-eski.xlsx', duzeltmeler: [],
      satirlar: [{ sira: 2, malzemeKodu, konumKodu, miktar, ...(lotNo === undefined ? {} : { lotNo }) }],
    });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
  };
  const ac = async (depoId: number, kim = 'depo') => {
    const c = await istek(kim, 'POST', '/stok/acilis-sayimlari', { depoId });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return acilisSayimiCevabi.parse(c.govde);
  };
  const yaz = (sayimId: number, g: Partial<AcilisSatirGovdesi> & { konumId: number; malzemeId: number }, kim = 'depo') =>
    istek(kim, 'POST', `/stok/acilis-sayimlari/${sayimId}/satirlar`, { kaynakKimligi: randomUUID(), miktar: '10', ...g });
  const yazOk = async (sayimId: number, g: Partial<AcilisSatirGovdesi> & { konumId: number; malzemeId: number }) => {
    const c = await yaz(sayimId, g);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return acilisSatirCevabi.parse(c.govde);
  };
  const gozBakiyesi = async (malzemeId: number, konumId: number): Promise<{ lot: string | null; miktar: number }[]> => (await o().sahip.sorgu<{ lot: string | null; miktar: string }>(
    `SELECT p.lot_no AS lot, b.miktar::text AS miktar FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.miktar <> 0 ORDER BY p.lot_no`, [malzemeId, konumId])).map((x) => ({ ...x, miktar: Number(x.miktar) }));

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('stok_acilis');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonetici = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const yon = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = (await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]))!.id;
      await ortam.vt.sorgu('DELETE FROM rol_islemi WHERE rol_id = $1', [r]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r, i]);
    }
    {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
      cerezler.set('yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    assert.equal((await istek('yonetici', 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } })).durum, 200);
    for (const rol of ['depo', 'mudur', 'operator']) {
      const r = (await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]))!.id;
      await ortam.vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${rol}`, kullaniciAdi: rol, parola: PAROLA });
        await rolAta(db, yonetici, k, r);
        await rolAl(db, yonetici, k, yon);
      });
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: rol, parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerezler.set(rol, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
  });
  after(async () => { await ortam?.kaldir(); });

  test('kurallar: konum engeli, açıklama, Excel engeli', () => {
    assert.equal(acilisKonumEngeli({ kapsamda: true, yer: 'ORN' }), null);
    assert.match(acilisKonumEngeli({ kapsamda: false, yer: 'Raf A · ORN' }) ?? '', /Raf A · ORN sayımının dışında/);
    assert.equal(acilisYerAdi({ kapsamTur: 'depo', depoKod: 'ORN', depoAd: 'ORN Ana', rafKod: null, konumKod: null }), 'ORN Ana');
    assert.equal(acilisYerAdi({ kapsamTur: 'raf', depoKod: 'ORN', depoAd: 'ORN Ana', rafKod: 'A', konumKod: null }), 'Raf A · ORN');
    assert.equal(acilisYerAdi({ kapsamTur: 'goz', depoKod: 'ORN', depoAd: 'ORN Ana', rafKod: null, konumKod: 'A-01-1' }), 'Göz A-01-1 · ORN');
    assert.equal(acilisKesismeEngeli([]), null);
    assert.match(acilisKesismeEngeli(['Raf A · ORN']) ?? '', /açık sayım var: Raf A · ORN/);
    assert.equal(acilisAciklamasi('MK-1', 2, 'ORN-T1'), 'Açılış sayımı MK-1 · Palet 2 · Tedarikçi lotu: ORN-T1');
    assert.equal(acilisAciklamasi('MK-1', 1, null), 'Açılış sayımı MK-1 · Palet 1');
    assert.equal(acilisYuklemeEngeli([]), null);
    assert.match(acilisYuklemeEngeli(['ORNA']) ?? '', /ORNA deposunda açılış sayımı sürüyor/);
  });

  test('yetki: oturumsuz 401, stok.sayim olmayan 403', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await kart();
    assert.equal((await istek('oturumsuz', 'POST', '/stok/acilis-sayimlari', { depoId: d.id })).durum, 401);
    assert.equal((await istek('operator', 'POST', '/stok/acilis-sayimlari', { depoId: d.id })).durum, 403);
    assert.equal((await istek('operator', 'GET', '/stok/acilis-sayimlari')).durum, 403);
    const s = await ac(d.id);
    assert.equal((await istek('operator', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).durum, 403);
    assert.equal((await yaz(s.oturum.id, { konumId: g.id, malzemeId: k.no }, 'operator')).durum, 403);
  });

  test('oturum açılırken depo bakiyesinin görüntüsü alınır; ikinci açış aynı oturumu döner', async () => {
    const d = await depo();
    const g1 = await d.goz();
    const g2 = await d.goz();
    const k = await kart();
    // Eski stok başka yoldan (Excel başlangıç) girmiş olsun: iki göz, iki bakiye satırı.
    for (const [g, sira] of [[g1, 2], [g2, 3]] as const) {
      const y = await istek('depo', 'POST', '/stok/baslangic-stogu', {
        dosyaOzeti: createHash('sha256').update(randomBytes(64)).digest('hex'), dosyaAdi: 'ORN-eski.xlsx', duzeltmeler: [],
        satirlar: [{ sira, malzemeKodu: k.kod, konumKodu: g.kod, miktar: '7' }],
      });
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
    }
    const s = await ac(d.id);
    assert.equal(s.oturum.durum, 'acik');
    assert.equal(s.oturum.goruntuSatiri, 2);
    assert.equal(s.oturum.belgeNo, null, 'satırsız oturum belge açmaz');
    assert.deepEqual(s.satirlar, []);
    const ikinci = await ac(d.id, 'mudur');
    assert.equal(ikinci.oturum.id, s.oturum.id);
    assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_acilis_sayimi WHERE depo_id = $1 AND durum = 'acik'", [d.id]))!.n, 1);
    // Görüntü yalnız eklenir.
    await assert.rejects(o().sahip.sorgu('DELETE FROM stok_acilis_goruntusu WHERE sayim_id = $1', [s.oturum.id]));
  });

  test('palet satırı lot no alır ve stoğa girer; aynı göze ikinci palet ayrı lot; palet sırası tedarikçi lotu başına', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await kart();
    const s = await ac(d.id);
    const p1 = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '12.5', tedarikciPartiNo: 'ORN-T1', dokumNo: 'ORN-D1' });
    const p2 = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '8', tedarikciPartiNo: 'ORN-T1', dokumNo: 'ORN-D1' });
    const p3 = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '3', tedarikciPartiNo: 'ORN-T2' });
    for (const p of [p1, p2, p3]) { assert.equal(p.satir.durum, 'yazildi'); assert.ok(p.satir.lotNo); assert.equal(p.satir.malzemeKod, k.kod); }
    assert.equal(new Set([p1.satir.lotNo, p2.satir.lotNo, p3.satir.lotNo]).size, 3);
    assert.deepEqual([p1.satir.paletNo, p2.satir.paletNo, p3.satir.paletNo], [1, 2, 1]);
    assert.deepEqual(await gozBakiyesi(k.no, g.id), [
      { lot: p1.satir.lotNo, miktar: 12.5 }, { lot: p2.satir.lotNo, miktar: 8 }, { lot: p3.satir.lotNo, miktar: 3 },
    ].sort((a, b) => (a.lot! < b.lot! ? -1 : 1)));
    // Tek başlangıç belgesi, üç satır; partide tedarikçi lotu ve döküm.
    assert.equal(p3.oturum.sayilar.yazildi, 3);
    assert.ok(p3.oturum.belgeNo);
    const belge = await o().sahip.tek<{ tur: string; n: number }>(
      'SELECT m.tur, (SELECT count(*)::int FROM stok_mal_kabul_satiri x WHERE x.mal_kabul_id = m.id) AS n FROM stok_mal_kabul m WHERE m.id = $1', [p3.oturum.belgeId]);
    assert.deepEqual(belge, { tur: 'baslangic', n: 3 });
    const parti = await o().sahip.tek<{ t: string; d: string }>('SELECT tedarikci_parti_no AS t, dokum_no AS d FROM stok_parti WHERE lot_no = $1', [p2.satir.lotNo]);
    assert.deepEqual(parti, { t: 'ORN-T1', d: 'ORN-D1' });
    // Göze süzülmüş okuma, yeni önce.
    const oku = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}?konumId=${g.id}`)).govde);
    assert.deepEqual(oku.satirlar.map((x) => x.id), [p3.satir.id, p2.satir.id, p1.satir.id]);
  });

  test('aynı kaynak kimliği ikinci satır ve lot açmaz (Kaydet ve bas yinelemesi)', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await kart();
    const s = await ac(d.id);
    const kimlik = randomUUID();
    const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, kaynakKimligi: kimlik });
    const b = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, kaynakKimligi: kimlik, miktar: '99' });
    assert.equal(b.satir.id, a.satir.id);
    assert.equal(b.satir.lotNo, a.satir.lotNo);
    assert.equal(b.satir.miktar, a.satir.miktar);
    assert.deepEqual(await gozBakiyesi(k.no, g.id), [{ lot: a.satir.lotNo, miktar: 10 }]);
  });

  test('satır denetimi: taslak ve hizmet kartı, başka depodaki göz, SKT eksik reddedilir; demirbaş lotsuz yazılır', async () => {
    const d = await depo();
    const g = await d.goz();
    const s = await ac(d.id);
    const taslak = await kart({ durum: 'taslak' });
    const hizmet = await kart({ tur: 'hizmet', birim: 'adet' });
    const skt = await kart({ skt: true });
    const demirbas = await kart({ tur: 'demirbas', birim: 'adet' });
    const aktif = await kart();
    const baska = await (await depo()).goz();
    const pasif = await kart({ durum: 'pasif' });
    const t = await yaz(s.oturum.id, { konumId: g.id, malzemeId: pasif.no });
    assert.equal(t.durum, 400);
    assert.match(JSON.stringify(t.govde), /taslak ya da pasif/);
    // Taslak kartın satırı bekler (D2); denetim yine kosar (SKT, birim).
    assert.equal((await yazOk(s.oturum.id, { konumId: g.id, malzemeId: taslak.no })).satir.durum, 'bekliyor');
    assert.equal((await yaz(s.oturum.id, { konumId: g.id, malzemeId: hizmet.no, miktar: '1' })).durum, 400);
    const b = await yaz(s.oturum.id, { konumId: baska.id, malzemeId: aktif.no });
    assert.equal(b.durum, 400);
    assert.match(JSON.stringify(b.govde), /sayımının dışında/);
    assert.equal((await yaz(s.oturum.id, { konumId: g.id, malzemeId: skt.no })).durum, 400);
    const sktli = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: skt.no, sonKullanma: '2027-03-31' });
    assert.equal(sktli.satir.sonKullanma, '2027-03-31');
    assert.equal((await yaz(s.oturum.id, { konumId: g.id, malzemeId: demirbas.no, miktar: '1.5' })).durum, 400, 'adet birimi tam sayı');
    const dem = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: demirbas.no, miktar: '2' });
    assert.equal(dem.satir.lotNo, null);
    assert.deepEqual(await gozBakiyesi(demirbas.no, g.id), [{ lot: null, miktar: 2 }]);
    // Reddedilen satırlar iz bırakmaz.
    assert.equal(dem.oturum.sayilar.satir, 3);
  });

  test('iptal: stoğa giren satır ters hareketle çıkar; tüketilmiş lotta iptal durur', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await kart();
    const s = await ac(d.id);
    const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '5' });
    const b = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '6' });
    const i1 = await istek('depo', 'POST', `/stok/acilis-sayimi-satirlari/${a.satir.id}/iptal`);
    assert.equal(i1.durum, 200, JSON.stringify(i1.govde));
    assert.equal(acilisSatirCevabi.parse(i1.govde).satir.durum, 'iptal');
    assert.deepEqual(await gozBakiyesi(k.no, g.id), [{ lot: b.satir.lotNo, miktar: 6 }]);
    const tekrar = await istek('depo', 'POST', `/stok/acilis-sayimi-satirlari/${a.satir.id}/iptal`);
    assert.equal(tekrar.durum, 200, 'iptal edilmiş satır yeniden iptal edilince aynı satır döner');
    // İptal edilen lot no yeniden verilmez; sonraki palet yeni numara alır.
    const c = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '1' });
    assert.notEqual(c.satir.lotNo, a.satir.lotNo);
    assert.equal(c.satir.paletNo, 3);
    // b'nin lotundan çıkış: kalan 2 < 6, iptal eksiye düşürmez.
    const p = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_parti WHERE lot_no = $1', [b.satir.lotNo]))!.id;
    const cik = await istek('depo', 'POST', '/stok/cikis', { malzemeId: k.no, konumId: g.id, partiId: p, miktar: '4', cikisNedeni: 'fire', aciklama: null });
    assert.equal(cik.durum, 200, JSON.stringify(cik.govde));
    const engel = await istek('depo', 'POST', `/stok/acilis-sayimi-satirlari/${b.satir.id}/iptal`);
    assert.equal(engel.durum, 409, JSON.stringify(engel.govde));
    const sonra = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde);
    assert.equal(sonra.satirlar.find((x) => x.id === b.satir.id)?.durum, 'yazildi');
    assert.deepEqual(sonra.oturum.sayilar, { satir: 3, yazildi: 2, bekliyor: 0, iptal: 1, malzeme: 1, konum: 1, tekrar: 0 });
  });

  test('Excel başlangıç yüklemesi açık oturumlu depoya yazmaz; açılış belgesi bütün olarak geri alınmaz; biten oturuma satır yazılmaz', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await kart();
    const s = await ac(d.id);
    const y = await istek('depo', 'POST', '/stok/baslangic-stogu', {
      dosyaOzeti: createHash('sha256').update(randomBytes(64)).digest('hex'), dosyaAdi: 'ORN-sayim.xlsx', duzeltmeler: [],
      satirlar: [{ sira: 2, malzemeKodu: k.kod, konumKodu: g.kod, miktar: '3' }],
    });
    assert.equal(y.durum, 409, JSON.stringify(y.govde));
    assert.match(JSON.stringify(y.govde), new RegExp(`${d.kod} deposunda açılış sayımı sürüyor`));
    const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no });
    const geri = await istek('mudur', 'POST', `/stok/baslangic-stogu/${a.oturum.belgeId}/geri-al`);
    assert.equal(geri.durum, 409);
    assert.match(JSON.stringify(geri.govde), new RegExp(ACILIS_BELGESI_GERI_ALINMAZ.slice(0, 40)));
    // Bitir D5'tedir; kapalı oturum kuralı burada durumla sınanır.
    await o().sahip.sorgu("UPDATE stok_acilis_sayimi SET durum = 'bitti', bitis = now(), bitiren_id = $2 WHERE id = $1", [s.oturum.id, yonetici]);
    const kapali = await yaz(s.oturum.id, { konumId: g.id, malzemeId: k.no });
    assert.equal(kapali.durum, 409);
    assert.match(JSON.stringify(kapali.govde), new RegExp(ACILIS_OTURUM_KAPALI.slice(0, 30)));
    const once = await gozBakiyesi(k.no, g.id);
    const kapaliIptal = await istek('depo', 'POST', `/stok/acilis-sayimi-satirlari/${a.satir.id}/iptal`);
    assert.equal(kapaliIptal.durum, 409);
    assert.match(JSON.stringify(kapaliIptal.govde), new RegExp(ACILIS_IPTAL_OTURUM_KAPALI.slice(0, 30)));
    assert.deepEqual(await gozBakiyesi(k.no, g.id), once);
    // Oturum bitince depo yeni açılış alabilir.
    assert.notEqual((await ac(d.id)).oturum.id, s.oturum.id);
  });

  // Kart Malzemeler'deki kaydetme yoluyla açılır ve onaylanır (kart onayı dinleyicisi kablolamadadır).
  async function apiKart(birim = 'kg', kim = 'yonetici'): Promise<{ no: number; kimlik: string; kaydet: (durum: string) => Promise<void>; iste: (durum: string, birim?: string) => Promise<{ durum: number; govde: unknown }> }> {
    sira += 1;
    const n = sira;
    const kimlik = `orn-as-api-${n}`;
    let surum: number | null = null;
    const iste = async (durum: string, b = birim) => {
      const govde = {
        kayit: { id: kimlik, tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 2000 + n }, com: { kod: `HM-ACS-${String(n).padStart(5, '0')}`, ad: `ORN açılış kart ${n}`, birim: b }, onay: { durum } },
        ozet: { benzersiz_anahtar: `hammadde|acilis|${kimlik}`, mukerrer_gerekcesi: null }, surum,
      };
      // Yük altında 503 MESGUL döner (işlem geri alınır); istemci gibi aynı gövdeyle yeniden denenir.
      let c = await istek<{ surum: number }>(kim, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde);
      for (let i = 0; c.durum === 503 && i < 4; i++) c = await istek<{ surum: number }>(kim, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde);
      if (c.durum === 200) surum = c.govde.surum;
      return c;
    };
    const kaydet = async (durum: string) => { const c = await iste(durum); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
    await kaydet('taslak');
    const no = (await o().sahip.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.no;
    return { no, kimlik, kaydet, iste };
  }

  test('D2: taslak kartın paleti lot no alır ama bekler; kart onaylanınca aynı lotla stoğa girer, iptal edilen girmez', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await apiKart();
    const s = await ac(d.id);
    const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '4', tedarikciPartiNo: 'ORN-T9' });
    const b = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '6', tedarikciPartiNo: 'ORN-T9' });
    const c = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '1' });
    assert.equal(a.satir.durum, 'bekliyor');
    assert.equal(a.satir.beklemeNedeni, ACILIS_KART_ONAYI_BEKLIYOR);
    assert.ok(a.satir.lotNo);
    assert.deepEqual([a.satir.paletNo, b.satir.paletNo], [1, 2]);
    assert.deepEqual(await gozBakiyesi(k.no, g.id), []);
    assert.equal(c.oturum.belgeNo, null, 'bekleyen satır belge açmaz');
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_parti WHERE lot_no = $1', [a.satir.lotNo]))!.n, 0);
    assert.equal((await istek('depo', 'POST', `/stok/acilis-sayimi-satirlari/${c.satir.id}/iptal`)).durum, 200);
    await k.kaydet('aktif');
    const sonra = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde);
    const satir = (id: number) => sonra.satirlar.find((x) => x.id === id)!;
    assert.equal(satir(a.satir.id).durum, 'yazildi');
    assert.equal(satir(a.satir.id).lotNo, a.satir.lotNo, 'lot no ve etiket değişmez');
    assert.equal(satir(a.satir.id).beklemeNedeni, null);
    assert.equal(satir(b.satir.id).durum, 'yazildi');
    assert.equal(satir(c.satir.id).durum, 'iptal');
    assert.deepEqual(await gozBakiyesi(k.no, g.id), [{ lot: a.satir.lotNo, miktar: 4 }, { lot: b.satir.lotNo, miktar: 6 }].sort((x, y) => (x.lot! < y.lot! ? -1 : 1)));
    assert.ok(sonra.oturum.belgeNo);
    assert.deepEqual(sonra.oturum.sayilar, { satir: 3, yazildi: 2, bekliyor: 0, iptal: 1, malzeme: 1, konum: 1, tekrar: 0 });
    // Onaydan sonra yazılan palet doğrudan stoğa girer.
    assert.equal((await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '2' })).satir.durum, 'yazildi');
  });

  test('D2: onayda tutmayan satır nedeniyle bekler, kart onayı düşmez (Risk R-3)', async () => {
    const d = await depo();
    const [g, kapanan] = [await d.goz(), await d.goz()];
    const k = await apiKart('kg');
    const s = await ac(d.id);
    const tutmayan = await yazOk(s.oturum.id, { konumId: kapanan.id, malzemeId: k.no, miktar: '1.5' });
    const tam = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '3' });
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [kapanan.id]);
    await k.kaydet('aktif');
    assert.equal((await o().sahip.tek<{ d: string }>('SELECT onay_durumu AS d FROM malzeme_katalog_karti WHERE no = $1', [k.no]))!.d, 'aktif');
    const sonra = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde);
    const ts = sonra.satirlar.find((x) => x.id === tutmayan.satir.id)!;
    assert.equal(ts.durum, 'bekliyor');
    assert.match(ts.beklemeNedeni ?? '', /konum/i);
    assert.notEqual(ts.beklemeNedeni, ACILIS_KART_ONAYI_BEKLIYOR);
    assert.equal(sonra.satirlar.find((x) => x.id === tam.satir.id)!.durum, 'yazildi');
    assert.deepEqual([await gozBakiyesi(k.no, g.id), await gozBakiyesi(k.no, kapanan.id)], [[{ lot: tam.satir.lotNo, miktar: 3 }], []]);
  });

  test('4946: kg ile sayılmış palet beklerken kart "adet" olarak onaylanamaz (3 kg, 3 adet olmaz); birimi değişmeden onaylanınca palet kg ile girer', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await apiKart('kg');
    const s = await ac(d.id);
    const p = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '3' });
    const kart = async () => o().sahip.tek<{ durum: string; birim: string }>("SELECT onay_durumu AS durum, kayit #>> '{com,birim}' AS birim FROM malzeme_katalog_karti WHERE no = $1", [k.no]);
    const satirDurumu = async () => acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde).satirlar.find((x) => x.id === p.satir.id)!.durum;
    const c = await k.iste('aktif', 'adet');
    assert.deepEqual([c.durum, (c.govde as { kod?: string }).kod], [409, 'BAGIMLI_KAYIT'], JSON.stringify(c.govde));
    assert.match(JSON.stringify(c.govde), /Açılış sayımı/);
    assert.deepEqual([await kart(), await satirDurumu(), await gozBakiyesi(k.no, g.id)], [{ durum: 'taslak', birim: 'kg' }, 'bekliyor', []]);
    await k.kaydet('aktif');
    assert.deepEqual([await kart(), await satirDurumu(), await gozBakiyesi(k.no, g.id)], [{ durum: 'aktif', birim: 'kg' }, 'yazildi', [{ lot: p.satir.lotNo, miktar: 3 }]]);
  });

  test('D2: aynı kartın paletleri yazılırken kart onaylanır; kilitlenme yok, hepsi stoğa girer (Risk D1-D2 madde 1)', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await apiKart();
    const s = await ac(d.id);
    const ilk = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '1' });
    // Yük altında havuz ya da kilit beklemesi 503 MESGUL döner; istemci aynı gövdeyle (aynı kaynak kimliği) yeniden dener.
    const yeniden = async (f: () => Promise<{ durum: number; govde: unknown }>) => {
      for (let i = 0; ; i++) { const c = await f(); if (c.durum !== 503 || i === 4) return c; }
    };
    const govde = { kaynakKimligi: randomUUID(), konumId: g.id, malzemeId: k.no, miktar: '2' };
    const yazimlar = [yeniden(() => yaz(s.oturum.id, govde))];
    const iptal = yeniden(() => istek('depo', 'POST', `/stok/acilis-sayimi-satirlari/${ilk.satir.id}/iptal`));
    const [onay, iptalC, ...cevaplar] = await Promise.all([k.kaydet('aktif').then(() => 200), iptal, ...yazimlar]);
    assert.equal(onay, 200);
    assert.equal(iptalC.durum, 200, JSON.stringify(iptalC.govde));
    for (const c of cevaplar) assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const sonra = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde);
    assert.deepEqual(sonra.oturum.sayilar, { satir: 2, yazildi: 1, bekliyor: 0, iptal: 1, malzeme: 1, konum: 1, tekrar: 0 });
    assert.equal((await gozBakiyesi(k.no, g.id)).reduce((t, x) => t + x.miktar, 0), 2);
  });

  test('D2: lotsuz bekleyen demirbaş paleti kart lotlu türe dönüp onaylanınca bekler, stoğa girmez', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await kart({ tur: 'demirbas', birim: 'adet', durum: 'taslak' });
    const s = await ac(d.id);
    const p = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '2' });
    assert.equal(p.satir.durum, 'bekliyor');
    assert.equal(p.satir.lotNo, null);
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET tur = 'hammadde', onay_durumu = 'aktif' WHERE no = $1", [k.no]);
    const kim: Kullanici = { id: yonetici, ad: 'Deneme yonetici', islemler: [] };
    await o().vt.tx((db) => acilisBekleyenleriYaz(db, kim, k.no));
    const sonra = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde);
    const x = sonra.satirlar.find((y) => y.id === p.satir.id)!;
    assert.equal(x.durum, 'bekliyor');
    assert.equal(x.beklemeNedeni, ACILIS_LOT_TURU_DEGISTI);
    assert.deepEqual(await gozBakiyesi(k.no, g.id), []);
  });

  test('D3: kart araması aktif ve onay bekleyen kartı getirir, pasif ve iptal kartı getirmez', async () => {
    const aktif = await kart();
    const taslak = await kart({ durum: 'taslak' });
    const onayda = await kart({ durum: 'onayda' });
    const pasif = await kart({ durum: 'pasif' });
    const bul = async (k: { no: number; kod: string }) => {
      const c = await istek<{ kartlar: { id: number; onayBekliyor: boolean }[] }>('depo', 'GET', `/stok/acilis-kartlari?q=${encodeURIComponent(k.kod)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.kartlar.find((x) => x.id === k.no);
    };
    assert.equal((await bul(aktif))?.onayBekliyor, false);
    assert.equal((await bul(taslak))?.onayBekliyor, true);
    assert.equal((await bul(onayda))?.onayBekliyor, true);
    assert.equal(await bul(pasif), undefined);
    assert.equal((await istek('depo', 'GET', '/stok/acilis-kartlari?q=x')).durum, 400);
  });

  test('D3: palet etiketi malzeme etiketiyle basılır; köşede SAYIM ve palet, bekleyen palette KART ONAYI, iptal basılmaz', async () => {
    const d = await depo();
    const g = await d.goz();
    const aktif = await kart();
    const taslak = await kart({ durum: 'taslak' });
    const s = await ac(d.id);
    const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: aktif.no, tedarikciPartiNo: 'ORN-T5' });
    const b = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: taslak.no });
    const c = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: aktif.no, tedarikciPartiNo: 'ORN-T5' });
    assert.equal((await istek('depo', 'POST', `/stok/acilis-sayimi-satirlari/${c.satir.id}/iptal`)).durum, 200);
    type Cikti = { kayitlar: { id: number; baslik: string }[]; eksikler: number[]; onizleme: unknown[]; komut: string };
    const cikti = (idler: number[]) => istek<Cikti>('yonetici', 'GET',
      `/etiket-merkezi/sablonlar/malzeme-etiketi-100x50/kayit-cikti?dil=zpl&dpi=203&tur=acilis-satiri&id=${idler.join(',')}`);
    const r = await cikti([a.satir.id, b.satir.id, c.satir.id]);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(r.govde.kayitlar.map((x) => x.baslik), [`${a.satir.lotNo} P1`, `${b.satir.lotNo} P1`]);
    assert.deepEqual(r.govde.eksikler, [c.satir.id]);
    const ilk = JSON.stringify(r.govde.onizleme);
    assert.match(ilk, /SAYIM/);
    assert.match(ilk, /"AÇILIŞ SAYIMI"\].*"PALET 1"/);
    assert.match(ilk, new RegExp(a.satir.lotNo!));
    assert.doesNotMatch(ilk, /KART ONAYI/);
    const bekleyen = await cikti([b.satir.id]);
    assert.equal(bekleyen.durum, 200, JSON.stringify(bekleyen.govde));
    assert.match(JSON.stringify(bekleyen.govde.onizleme), /KART ONAYI/);
  });

  test('D4 kural: Logo farkı eşlemeli kodla bağlanır; eşit, fark, sayılmadı, Logo\'da yok', () => {
    const r = acilisLogoFarki(
      [{ malzemeId: 1, kod: 'ORN-A', ad: 'A', birim: 'kg', miktar: '10.000' }, { malzemeId: 2, kod: 'ORN-B', ad: 'B', birim: 'adet', miktar: '5' },
        { malzemeId: 3, kod: 'ORN-C', ad: 'C', birim: 'adet', miktar: '1' }],
      [{ logoKodu: 'ORN-A', ad: null, stokKodu: null, miktar: '10' }, { logoKodu: 'LG-B', ad: 'B', stokKodu: 'ORN-B', miktar: '7' },
        { logoKodu: 'LG-X', ad: 'X', stokKodu: null, miktar: '3.5' }, { logoKodu: 'LG-Y', ad: null, stokKodu: null, miktar: '1.23456' }],
    );
    assert.deepEqual(r.map((x) => [x.kod, x.durum, x.logo, x.sayilan, x.fark]), [
      ['LG-X', 'sayilmadi', '3.5', null, null], ['LG-Y', 'sayilmadi', '1.23456', null, null], ['ORN-B', 'fark', '7', '5', '-2'],
      ['ORN-C', 'logoda-yok', null, '1', null], ['ORN-A', 'esit', '10', '10', '0'],
    ]);
  });

  test('D4: Logo farkı yalnız sayım onaylayana; eşli ambarla karşılaştırır, eşlemesiz depoda eslesme-yok', async () => {
    const d = await depo();
    const g = await d.goz();
    const a = await kart();
    const b = await kart({ birim: 'adet' });
    const s = await ac(d.id);
    await yazOk(s.oturum.id, { konumId: g.id, malzemeId: a.no, miktar: '10' });
    await yazOk(s.oturum.id, { konumId: g.id, malzemeId: b.no, miktar: '5' });
    const iptalEdilen = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: b.no, miktar: '9' });
    assert.equal((await istek('depo', 'POST', `/stok/acilis-sayimi-satirlari/${iptalEdilen.satir.id}/iptal`)).durum, 200);
    const yol = `/stok/acilis-sayimlari/${s.oturum.id}/logo-farki`;
    assert.equal((await istek('depo', 'GET', yol)).durum, 403, 'sayan Logo farkını görmez (M9)');
    const yok = await istek<{ durum: string; satirlar: unknown[] }>('yonetici', 'GET', yol);
    assert.equal(yok.durum, 200, JSON.stringify(yok.govde));
    assert.deepEqual([yok.govde.durum, yok.govde.satirlar.length], ['eslesme-yok', 0]);
    const ambar = 700 + sira;
    await o().sahip.sorgu('UPDATE stok_depo SET logo_ambar_no = $2 WHERE id = $1', [d.id, ambar]);
    const lgB = `LG-ACS-${sira}`, lgX = `LG-ACX-${sira}`;
    await o().sahip.sorgu(
      `INSERT INTO logo_stok_toplami (malzeme_kodu, ambar_no, miktar, son_okuma) VALUES ($1, $4, 10, now()), ($2, $4, 7, now()), ($3, $4, 3, now()), ($1, $4 + 1, 99, now())`,
      [a.kod, lgB, lgX, ambar]);
    await o().sahip.sorgu('INSERT INTO logo_malzeme_eslemesi (stok_kodu, logo_kodu, logo_kayit_no) VALUES ($1, $2, $3)', [b.kod, lgB, 800000 + sira]);
    await o().sahip.sorgu("INSERT INTO logo_malzeme_karti (logical_ref, kod, ad, aktif, son_okuma) VALUES ($1, $2, 'ORN Logo kartı', true, now())", [900000 + sira, lgX]);
    const f = await istek<{ durum: string; ambarNo: number; satirlar: { kod: string; ad: string | null; durum: string; logo: string | null; sayilan: string | null; fark: string | null }[] }>('yonetici', 'GET', yol);
    assert.equal(f.durum, 200, JSON.stringify(f.govde));
    assert.equal(f.govde.ambarNo, ambar);
    assert.deepEqual(f.govde.satirlar.map((x) => [x.kod, x.durum, x.logo, x.sayilan, x.fark]), [
      [lgX, 'sayilmadi', '3', null, null], [b.kod, 'fark', '7', '5', '-2'], [a.kod, 'esit', '10', '10', '0'],
    ]);
    assert.equal(f.govde.satirlar[0]!.ad, 'ORN Logo kartı');
    // 4614 D3: raf sayımında ambar yine bütün depodur; burada sayılmayan Logo malzemesi listelenmez, sayısı döner.
    assert.equal((await istek('yonetici', 'POST', `/stok/acilis-sayimlari/${s.oturum.id}/bitir`)).durum, 200);
    const r = await raf(d.id, 1);
    const sr = acilisSayimiCevabi.parse((await istek('depo', 'POST', '/stok/acilis-sayimlari', { rafId: r.id })).govde);
    await yazOk(sr.oturum.id, { konumId: r.gozler[0]!.id, malzemeId: a.no, miktar: '4' });
    const fr = await istek<{ kapsamTur: string; yer: string; gizlenenSayilmadi: number; satirlar: { kod: string; durum: string }[] }>('yonetici', 'GET', `/stok/acilis-sayimlari/${sr.oturum.id}/logo-farki`);
    assert.equal(fr.durum, 200, JSON.stringify(fr.govde));
    assert.deepEqual([fr.govde.kapsamTur, fr.govde.yer, fr.govde.gizlenenSayilmadi], ['raf', `Raf ${r.kod} · ${d.kod}`, 2]);
    assert.deepEqual(fr.govde.satirlar.map((x) => [x.kod, x.durum]), [[a.kod, 'fark']]);
    assert.equal(f.govde.satirlar.length, 3, 'depo sayımında sayılmayanlar listelenir');
    // Risk D3 not 1: kendi ambarı olmayan depo ANA'nın ambarını kullanır; depo sayımında da sayılmayanlar listelenmez.
    const ana = await o().sahip.tek<{ id: number; no: number | null }>("SELECT id, logo_ambar_no AS no FROM stok_depo WHERE kod = 'ANA'");
    if (ana) {
      // Ambar no tekildir: ambar ilk depodan ANA'ya geçer.
      await o().sahip.sorgu('UPDATE stok_depo SET logo_ambar_no = NULL WHERE id = $1', [d.id]);
      await o().sahip.sorgu('UPDATE stok_depo SET logo_ambar_no = $2 WHERE id = $1', [ana.id, ambar]);
      const d2 = await depo();
      const g2 = await d2.goz();
      const s2 = await ac(d2.id);
      await yazOk(s2.oturum.id, { konumId: g2.id, malzemeId: a.no, miktar: '1' });
      const fm = await istek<{ ambarNo: number; ambarMiras: boolean; gizlenenSayilmadi: number; satirlar: { kod: string }[] }>('yonetici', 'GET', `/stok/acilis-sayimlari/${s2.oturum.id}/logo-farki`);
      assert.deepEqual([fm.govde.ambarNo, fm.govde.ambarMiras, fm.govde.gizlenenSayilmadi, fm.govde.satirlar.map((x) => x.kod)], [ambar, true, 2, [a.kod]]);
      await o().sahip.sorgu('UPDATE stok_depo SET logo_ambar_no = $2 WHERE id = $1', [ana.id, ana.no]);
    } else assert.fail('ANA deposu test veritabanında yok');
  });

  test('D5 kural: min(şimdiki, açılıştaki) sıfırlanır; eksi ve sıfır dokunulmaz; akıştaki gözde, statülü, kalitede ve ayrılmış kartta engel', () => {
    const a = { malzemeId: 1, konumId: 1, konumTuru: 'depo_zemini' as const, partiId: null, statuId: null, kaliteDurumu: 'serbest' as const };
    assert.deepEqual(acilisSifirlamasi({ ...a, acilis: '7', simdiki: '12' }, false), { sifirlanacak: '7', engel: null });
    assert.deepEqual(acilisSifirlamasi({ ...a, acilis: '7', simdiki: '3.5' }, false), { sifirlanacak: '3.5', engel: null });
    assert.deepEqual(acilisSifirlamasi({ ...a, acilis: '7', simdiki: '0' }, false), { sifirlanacak: '0', engel: null });
    assert.deepEqual(acilisSifirlamasi({ ...a, acilis: '-2', simdiki: '5' }, false), { sifirlanacak: '0', engel: null });
    assert.equal(acilisSifirlamasi({ ...a, statuId: 4, acilis: '7', simdiki: '7' }, false).engel, 'statude');
    assert.equal(acilisSifirlamasi({ ...a, kaliteDurumu: 'red', acilis: '7', simdiki: '7' }, false).engel, 'kalite');
    assert.equal(acilisSifirlamasi({ ...a, acilis: '7', simdiki: '7' }, true).engel, 'ayrilmis');
    assert.equal(acilisSifirlamasi({ ...a, konumTuru: 'istasyon', acilis: '7', simdiki: '7' }, false).engel, 'akista');
    assert.equal(acilisSifirlamasi({ ...a, konumTuru: 'raf_gozu', acilis: '7', simdiki: '7' }, false).engel, null);
  });

  test('D5: bitir eski stoğu görüntü kadar sıfırlar, sonradan gireni ve sayılan paleti korur; kalitedeki satır atlanır; ikinci bitir sıfırlamaz', async () => {
    const d = await depo();
    const [g1, g2, g3, g4] = [await d.goz(), await d.goz(), await d.goz(), await d.goz()];
    const k = await kart();
    for (const [g, sira] of [[g1, 2], [g2, 3], [g3, 4], [g4, 5]] as const) {
      const y = await istek('depo', 'POST', '/stok/baslangic-stogu', {
        dosyaOzeti: createHash('sha256').update(randomBytes(64)).digest('hex'), dosyaAdi: 'ORN-eski.xlsx', duzeltmeler: [],
        satirlar: [{ sira, malzemeKodu: k.kod, konumKodu: g.kod, miktar: '7' }],
      });
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
    }
    // g4'teki eski stok kalite kararı bekliyor (sıfırlanmaz, özette nedeniyle durur).
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'karar_bekliyor' WHERE malzeme_id = $1 AND konum_id = $2", [k.no, g4.id]);
    const s = await ac(d.id);
    assert.equal(s.oturum.goruntuSatiri, 4);
    // Açılıştan sonra: g2'ye aynı anahtara 5 girdi (korunur), g3'ten 4 çıktı (kalan 3 sıfırlanır); g1'e sayılan palet yazıldı (yeni lot, korunur).
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 5 WHERE malzeme_id = $1 AND konum_id = $2', [k.no, g2.id]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 4 WHERE malzeme_id = $1 AND konum_id = $2', [k.no, g3.id]);
    const palet = await yazOk(s.oturum.id, { konumId: g1.id, malzemeId: k.no, miktar: '10' });
    assert.equal((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}/bitir-ozeti`)).durum, 403);
    assert.equal((await istek('depo', 'POST', `/stok/acilis-sayimlari/${s.oturum.id}/bitir`)).durum, 403);
    const oz = await istek('yonetici', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}/bitir-ozeti`);
    assert.equal(oz.durum, 200, JSON.stringify(oz.govde));
    const ozet = acilisBitirOzetiCevabi.parse(oz.govde);
    assert.equal(ozet.sifirlanacakSatir, 3);
    assert.equal(ozet.engelliSatir, 1);
    assert.deepEqual(ozet.satirlar.map((x) => [x.konumKod, x.sifirlanacak, x.engel]).sort(),
      [[g1.kod, '7', null], [g2.kod, '7', null], [g3.kod, '3', null], [g4.kod, '7', 'kalite']].sort());
    const b = await istek('yonetici', 'POST', `/stok/acilis-sayimlari/${s.oturum.id}/bitir`);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const bitti = acilisBitirCevabi.parse(b.govde);
    assert.equal(bitti.oturum.durum, 'bitti');
    assert.deepEqual([bitti.sifirlanan, bitti.atlanan], [3, 1]);
    const toplam = async (g: { id: number }) => Number((await o().sahip.tek<{ m: string }>(
      'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [k.no, g.id]))!.m);
    assert.deepEqual([await toplam(g1), await toplam(g2), await toplam(g3), await toplam(g4)], [10, 5, 0, 7]);
    assert.deepEqual((await gozBakiyesi(k.no, g1.id)).map((x) => x.lot), [palet.satir.lotNo]);
    const eksik = await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'sayim_eksik' AND aciklama LIKE 'Açılış sayımı %: sayılmayan eski stok'", [k.no]);
    assert.equal(eksik!.n, 3);
    const ikinci = await istek('yonetici', 'POST', `/stok/acilis-sayimlari/${s.oturum.id}/bitir`);
    assert.equal(ikinci.durum, 200);
    assert.deepEqual([acilisBitirCevabi.parse(ikinci.govde).sifirlanan, await toplam(g2)], [0, 5]);
    // Biten oturumda özet boş döner.
    const sonra = acilisBitirOzetiCevabi.parse((await istek('yonetici', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}/bitir-ozeti`)).govde);
    assert.deepEqual([sonra.satirlar.length, sonra.oturum.durum], [0, 'bitti']);
  });

  test('D5: emre ayrılmış ve açık ayırma isteği olan kartın eski stoğu sıfırlanmaz; kart onayı bekleyen palet bitirden sonra da stoğa girer', async () => {
    const d = await depo();
    const g = await d.goz();
    const g2 = await d.goz();
    const k = await kart();
    const k2 = await kart();
    for (const [kk, gg, sira] of [[k, g, 2], [k2, g2, 3]] as const) {
      const y = await istek('depo', 'POST', '/stok/baslangic-stogu', {
        dosyaOzeti: createHash('sha256').update(randomBytes(64)).digest('hex'), dosyaAdi: 'ORN-eski.xlsx', duzeltmeler: [],
        satirlar: [{ sira, malzemeKodu: kk.kod, konumKodu: gg.kod, miktar: '7' }],
      });
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
    }
    // k2'nin serbest stoğu açık üretim emrine ayrılmış (statüsüz rezerve).
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`ORNAM${sira}`, 'ORN merkez']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`ORNAI${sira}`, 'ORN istasyon', im!.id]);
    const emir = await o().sahip.tek<{ id: number }>('INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ($1, $2, 10, $3, $4) RETURNING id', [`ORN-AE-${sira}`, 'ORN', ist!.id, yonetici]);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 2)', [k2.no, emir!.id]);
    const s = await ac(d.id);
    // Açık "stoktan karşıla" isteği (satın alma talebi kalemi): ayrılan stok sıfırlanırsa kaybolurdu.
    await o().sahip.sorgu(
      `INSERT INTO stok_ayirma_istegi (talep_id, kalem_id, talep_no, kalem_ad, malzeme_id, miktar, birim, kaynaklar, isteyen_kisi_id)
       VALUES (gen_random_uuid(), gen_random_uuid(), 'ORN-TLP-1', 'ORN kalem', $1, 2, 'kg', '[{"malzemeNo": 1}]', $2)`, [k.no, yonetici]);
    const taslak = await apiKart();
    await taslak.kaydet('taslak');
    const bekleyen = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: taslak.no, miktar: '4' });
    assert.equal(bekleyen.satir.durum, 'bekliyor');
    const b = acilisBitirCevabi.parse((await istek('yonetici', 'POST', `/stok/acilis-sayimlari/${s.oturum.id}/bitir`)).govde);
    assert.deepEqual([b.sifirlanan, b.atlanan], [0, 2]);
    assert.equal((await gozBakiyesi(k.no, g.id)).reduce((t, x) => t + x.miktar, 0), 7);
    assert.equal((await gozBakiyesi(k2.no, g2.id)).reduce((t, x) => t + x.miktar, 0), 7);
    await taslak.kaydet('aktif');
    assert.deepEqual((await gozBakiyesi(taslak.no, g.id)).map((x) => [x.lot, x.miktar]), [[bekleyen.satir.lotNo, 4]]);
  });

  test('M7 kural: yalnız onay bekleyen, Logo\'da olmayan kart aktif başka kartla; birim farkında yalnız hedefin dönüşümüyle', () => {
    const k = (id: number, g: Partial<{ birim: string | null; onayDurumu: string; logoda: boolean }> = {}) =>
      ({ id, kod: `ORN-${id}`, birim: 'kg', onayDurumu: 'aktif', logoda: false, ...g });
    const t = k(1, { onayDurumu: 'taslak' });
    const b = (a: Partial<Parameters<typeof acilisBirlestirmesi>[0]>) => acilisBirlestirmesi({ taslak: t, hedef: k(2), yazilmisPalet: 0, donusum: null, ...a });
    assert.deepEqual(b({}), { carpan: '1' });
    assert.deepEqual(b({ taslak: k(1, { onayDurumu: 'onayda' }) }), { carpan: '1' });
    assert.match((b({ taslak: k(1) }) as { engel: string }).engel, /onay beklemiyor/);
    assert.match((b({ hedef: k(1, { onayDurumu: 'taslak' }) }) as { engel: string }).engel, /başka bir kart/);
    assert.match((b({ hedef: k(2, { onayDurumu: 'pasif' }) }) as { engel: string }).engel, /aktif değil/);
    assert.match((b({ taslak: k(1, { onayDurumu: 'taslak', logoda: true }) }) as { engel: string }).engel, /Logo'dan gelen/);
    assert.match((b({ yazilmisPalet: 1 }) as { engel: string }).engel, /stoğa yazılmış/);
    const adet = k(2, { birim: 'adet' });
    assert.match((b({ hedef: adet }) as { engel: string }).engel, /Birimler farklı \(kg, adet\)/);
    assert.deepEqual(b({ hedef: adet, donusum: { stokBirimi: 'adet', alisBirimi: 'kg', katsayi: '2.5' } }), { carpan: '2.5' });
    assert.match((b({ hedef: adet, donusum: { stokBirimi: 'adet', alisBirimi: 'm', katsayi: '2.5' } }) as { engel: string }).engel, /dönüşüm yok/);
  });

  test('M7: taslak kart var olan kartla birleşir; bekleyen paletler aynı lotla hedefin stoğuna girer, taslak kart iptal olur', async () => {
    const d = await depo();
    const g = await d.goz();
    const s = await ac(d.id);
    const taslak = await apiKart();
    const hedef = await kart();
    const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: taslak.no, miktar: '4' });
    const b = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: taslak.no, miktar: '6' });
    const c = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: taslak.no, miktar: '1' });
    assert.equal((await istek('depo', 'POST', `/stok/acilis-sayimi-satirlari/${c.satir.id}/iptal`)).durum, 200);
    assert.equal((await istek('depo', 'GET', '/stok/acilis-taslak-kartlari')).durum, 403, 'kart onayı yetkisi ister');
    const liste = acilisTaslakKartlariCevabi.parse((await istek('yonetici', 'GET', '/stok/acilis-taslak-kartlari')).govde);
    const satir = liste.kartlar.find((x) => x.malzemeId === taslak.no);
    assert.deepEqual([satir?.palet, satir?.miktar, satir?.logoda], [2, '10.000', false]);
    const birlestir = (id: number, hedefMalzemeId: number, kim = 'yonetici') => istek(kim, 'POST', `/stok/acilis-taslak-kartlari/${id}/birlestir`, { hedefMalzemeId });
    assert.equal((await birlestir(taslak.no, hedef.no, 'depo')).durum, 403);
    // Kartı kendisi açan depocu (malzemeler.yaz, onay yetkisi yok) da birleştiremez: katalogdaki "kendi kartını sil" izni uçtan geçirmez.
    const kendi = await apiKart('kg', 'depo');
    const kendiPalet = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: kendi.no, miktar: '2' });
    assert.equal((await birlestir(kendi.no, hedef.no, 'depo')).durum, 403);
    assert.equal((await o().sahip.tek<{ d: string }>('SELECT onay_durumu AS d FROM malzeme_katalog_karti WHERE no = $1', [kendi.no]))!.d, 'taslak');
    assert.equal((await o().sahip.tek<{ m: number }>('SELECT malzeme_id AS m FROM stok_acilis_satiri WHERE id = $1', [kendiPalet.satir.id]))!.m, kendi.no);
    assert.equal((await birlestir(taslak.no, taslak.no)).durum, 400);
    const r = await birlestir(taslak.no, hedef.no);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(acilisBirlestirCevabi.parse(r.govde), { tasinan: 2, yazilan: 2, bekleyen: 0, hedefKod: hedef.kod });
    assert.deepEqual(await gozBakiyesi(hedef.no, g.id), [{ lot: a.satir.lotNo, miktar: 4 }, { lot: b.satir.lotNo, miktar: 6 }].sort((x, y) => (x.lot! < y.lot! ? -1 : 1)));
    assert.equal((await o().sahip.tek<{ d: string }>('SELECT onay_durumu AS d FROM malzeme_katalog_karti WHERE no = $1', [taslak.no]))!.d, 'iptal');
    const sonra = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde);
    assert.deepEqual(sonra.satirlar.filter((x) => [a.satir.id, b.satir.id, c.satir.id].includes(x.id)).map((x) => [x.malzemeId, x.durum, x.lotNo]).sort(),
      [[hedef.no, 'yazildi', a.satir.lotNo], [hedef.no, 'yazildi', b.satir.lotNo], [hedef.no, 'iptal', c.satir.lotNo]].sort());
    assert.equal(acilisTaslakKartlariCevabi.parse((await istek('yonetici', 'GET', '/stok/acilis-taslak-kartlari')).govde).kartlar.some((x) => x.malzemeId === taslak.no), false);
    // İkinci istek kartı artık taslak bulmaz.
    assert.equal((await birlestir(taslak.no, hedef.no)).durum, 400);
  });

  test('M7: birim farkı hedefin dönüşümüyle çevrilir, yoksa durur; Logo\'daki taslak kart birleşmez', async () => {
    const d = await depo();
    const g = await d.goz();
    const s = await ac(d.id);
    const hedef = await kart({ birim: 'adet' });
    const taslak = await apiKart('kg');
    await yazOk(s.oturum.id, { konumId: g.id, malzemeId: taslak.no, miktar: '3' });
    const birlestir = () => istek<{ ileti?: string }>('yonetici', 'POST', `/stok/acilis-taslak-kartlari/${taslak.no}/birlestir`, { hedefMalzemeId: hedef.no });
    const r1 = await birlestir();
    assert.equal(r1.durum, 400);
    assert.match(JSON.stringify(r1.govde), /Birimler farklı/);
    assert.equal((await o().sahip.tek<{ d: string }>('SELECT onay_durumu AS d FROM malzeme_katalog_karti WHERE no = $1', [taslak.no]))!.d, 'taslak');
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET alis_birimi = 'kg', alis_katsayisi = 2 WHERE no = $1", [hedef.no]);
    const r2 = await birlestir();
    assert.equal(r2.durum, 200, JSON.stringify(r2.govde));
    assert.equal(acilisBirlestirCevabi.parse(r2.govde).yazilan, 1);
    assert.deepEqual((await gozBakiyesi(hedef.no, g.id)).map((x) => x.miktar), [6]);
    const logodaki = await apiKart('adet');
    await yazOk(s.oturum.id, { konumId: g.id, malzemeId: logodaki.no, miktar: '2' });
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET logo_kayit_no = '990001', logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now() WHERE no = $1", [logodaki.no]);
    const r3 = await istek('yonetici', 'POST', `/stok/acilis-taslak-kartlari/${logodaki.no}/birlestir`, { hedefMalzemeId: hedef.no });
    assert.equal(r3.durum, 400);
    assert.match(JSON.stringify(r3.govde), /Logo'dan gelen/);
  });

  test('M8 kural: ilk sayan tekrar sayamaz, karar seçileni satırın o ana kadarki miktarına göre farklar', () => {
    const e = (a: Partial<Parameters<typeof acilisTekrarSayimEngeli>[0]>) => acilisTekrarSayimEngeli({ oturumAcik: true, gorevDurumu: 'bekliyor', sayanId: 2, ilkSayanId: 1, miktar: '5', ...a });
    assert.equal(e({}), null);
    assert.equal(e({ sayanId: 1 }), ACILIS_TEKRAR_ILK_SAYAN);
    assert.match(e({ gorevDurumu: 'karar' })!, /görev kapandı/);
    assert.match(e({ oturumAcik: false })!, /bitti/);
    assert.match(e({ miktar: '0' })!, /sıfırdan büyük/);
    assert.deepEqual(acilisTekrarKarari({ secim: 'ikinci', taban: '12.000', ikinci: '11' }), { secilen: '11', fark: -1000n });
    assert.deepEqual(acilisTekrarKarari({ secim: 'ilk', taban: '12.000', ikinci: '11' }), { secilen: '12', fark: 0n });
  });

  test('M8: tekrar sayım kör; farkta onaylayan seçer, fark o lota yazılır; ikinci tekrar yeni tabandan; bekleyen palette yalnız miktar', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await kart();
    const s = await ac(d.id);
    const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '10' });
    const tekrarlar = async (kim: string) => acilisTekrarlariCevabi.parse((await istek(kim, 'GET', `/stok/acilis-sayimlari/${s.oturum.id}/tekrarlar`)).govde).tekrarlar;
    const iste = (satirId: number, kim = 'yonetici') => istek(kim, 'POST', `/stok/acilis-sayimi-satirlari/${satirId}/tekrar-say`);
    const say = (id: number, miktar: string, kim = 'mudur') => istek(kim, 'POST', `/stok/acilis-tekrarlari/${id}/say`, { miktar });
    const karar = (id: number, secim: 'ilk' | 'ikinci') => istek('yonetici', 'POST', `/stok/acilis-tekrarlari/${id}/karar`, { secim });
    assert.equal((await iste(a.satir.id, 'depo')).durum, 403, 'tekrar sayımı onaylayan ister');
    assert.equal((await iste(a.satir.id)).durum, 200);
    assert.equal((await iste(a.satir.id)).durum, 200, 'ikinci istek ikinci görev açmaz');
    const [t1] = await tekrarlar('yonetici');
    assert.deepEqual([t1?.durum, t1?.ilk, (await tekrarlar('yonetici')).length], ['bekliyor', '10.000', 1]);
    // Kör: ikinci sayan ilk miktarı ne görevde ne palet listesinde görür; onaylayan görür.
    assert.deepEqual((await tekrarlar('mudur')).map((x) => [x.id, x.ilk, x.ilkSayanAd]), [[t1!.id, null, null]]);
    const liste = async (kim: string) => acilisSayimiCevabi.parse((await istek(kim, 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde).satirlar.find((x) => x.id === a.satir.id)!;
    assert.deepEqual([(await liste('mudur')).miktar, (await liste('mudur')).tekrar], [null, 'bekliyor']);
    assert.equal((await liste('yonetici')).miktar, '10.000');
    assert.equal((await say(t1!.id, '12', 'depo')).durum, 403, 'ilk sayan tekrar sayamaz');
    const c1 = acilisTekrarCevabi.parse((await say(t1!.id, '12')).govde);
    assert.equal(c1.esit, false);
    assert.deepEqual(c1.tekrarlar, [], 'sayan karar bekleyeni görmez');
    assert.equal((await say(t1!.id, '13')).durum, 409, 'sayılmış görev ikinci kez sayılmaz');
    assert.deepEqual((await tekrarlar('yonetici')).map((x) => [x.durum, x.ilk, x.ikinci]), [['karar', '10.000', '12.000']]);
    const k1 = acilisTekrarCevabi.parse((await karar(t1!.id, 'ikinci')).govde);
    assert.equal(k1.farkHareketi, true);
    assert.deepEqual(await gozBakiyesi(k.no, g.id), [{ lot: a.satir.lotNo, miktar: 12 }]);
    assert.equal((await liste('mudur')).miktar, '12.000');
    // Aynı palete ikinci tekrar: taban artık 12 (Risk tur 4); eşit sayı görevi kendiliğinden kapatır.
    await iste(a.satir.id);
    const [t2] = await tekrarlar('yonetici');
    assert.equal(t2!.ilk, '12.000');
    assert.equal(acilisTekrarCevabi.parse((await say(t2!.id, '12')).govde).esit, true);
    assert.deepEqual(await tekrarlar('yonetici'), []);
    await iste(a.satir.id);
    const [t3] = await tekrarlar('yonetici');
    await say(t3!.id, '11');
    // Karar ve kapatma onaylayanındır: sayan (stok.sayim) 403 alır; bakiye ve görev değişmez.
    assert.equal((await istek('depo', 'POST', `/stok/acilis-tekrarlari/${t3!.id}/karar`, { secim: 'ikinci' })).durum, 403, 'sayan karar veremez');
    assert.equal((await istek('depo', 'POST', `/stok/acilis-tekrarlari/${t3!.id}/kapat`)).durum, 403, 'sayan görevi kapatamaz');
    assert.deepEqual(await gozBakiyesi(k.no, g.id), [{ lot: a.satir.lotNo, miktar: 12 }]);
    assert.equal((await tekrarlar('yonetici'))[0]?.durum, 'karar');
    assert.equal(acilisTekrarCevabi.parse((await karar(t3!.id, 'ikinci')).govde).farkHareketi, true);
    assert.deepEqual(await gozBakiyesi(k.no, g.id), [{ lot: a.satir.lotNo, miktar: 11 }]);
    const hareketler = await o().sahip.sorgu<{ tur: string; miktar: string }>(
      `SELECT h.tur, h.miktar::text AS miktar FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id WHERE p.lot_no = $1 ORDER BY h.id`, [a.satir.lotNo]);
    assert.deepEqual(hareketler.map((x) => [x.tur, Number(x.miktar)]), [['giris', 10], ['sayim_fazla', 2], ['sayim_eksik', 1]]);
    // "İlk" seçimi hareket yazmaz; lot gözden gittiyse göz eksiye inmez, karar durur.
    await iste(a.satir.id);
    const [t4] = await tekrarlar('yonetici');
    await say(t4!.id, '15');
    assert.equal(acilisTekrarCevabi.parse((await karar(t4!.id, 'ilk')).govde).farkHareketi, false);
    assert.equal((await liste('yonetici')).miktar, '11.000');
    await iste(a.satir.id);
    const [t5] = await tekrarlar('yonetici');
    await say(t5!.id, '2');
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 1 WHERE malzeme_id = $1 AND konum_id = $2', [k.no, g.id]);
    const r5 = await karar(t5!.id, 'ikinci');
    assert.equal(r5.durum, 400);
    assert.match(JSON.stringify(r5.govde), /Lot taşınmış ya da kullanılmış/);
    // Artı yönde de durur: gözdeki lot kayıtlı paletin altındayken fazla eski göze yazılmaz (Risk D6b not 1).
    const r5b = await karar(t5!.id, 'ilk');
    assert.equal(r5b.durum, 200, 'ilk seçimi hareket yazmaz, stok koşulundan bağımsız');
    await iste(a.satir.id);
    const [t6] = await tekrarlar('yonetici');
    await say(t6!.id, '20');
    const r6 = await karar(t6!.id, 'ikinci');
    assert.equal(r6.durum, 400);
    assert.match(JSON.stringify(r6.govde), /Lot taşınmış ya da kullanılmış/);
    assert.deepEqual(await gozBakiyesi(k.no, g.id), [{ lot: a.satir.lotNo, miktar: 1 }]);
    assert.equal((await istek('yonetici', 'POST', `/stok/acilis-tekrarlari/${t6!.id}/kapat`)).durum, 200);
    assert.deepEqual(await tekrarlar('yonetici'), []);
    // Kart onayı bekleyen palet: karar yalnız satırın miktarını değiştirir; kart onaylanınca seçilen miktar stoğa girer.
    const taslak = await apiKart();
    const b = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: taslak.no, miktar: '4' });
    await iste(b.satir.id);
    const [tb] = await tekrarlar('yonetici');
    await say(tb!.id, '5');
    assert.equal(acilisTekrarCevabi.parse((await karar(tb!.id, 'ikinci')).govde).farkHareketi, false);
    await taslak.kaydet('aktif');
    assert.deepEqual((await gozBakiyesi(taslak.no, g.id)).map((x) => x.miktar), [5]);
    // Palet iptali açık görevi kapatır.
    const c = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '3' });
    await iste(c.satir.id);
    assert.equal((await tekrarlar('yonetici')).length, 1);
    assert.equal((await istek('depo', 'POST', `/stok/acilis-sayimi-satirlari/${c.satir.id}/iptal`)).durum, 200);
    assert.deepEqual(await tekrarlar('yonetici'), []);
    assert.equal((await iste(c.satir.id)).durum, 409, 'iptal paleti tekrar sayılmaz');
  });

  test('M10: baskı kipi ayardan; basılan palet işaretlenir, Bitir özeti basılmamış etiketi sayar (iptal sayılmaz)', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await kart();
    const s = await ac(d.id);
    const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '2' });
    const b = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '3' });
    const c = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '4' });
    assert.equal((await istek('depo', 'POST', `/stok/acilis-sayimi-satirlari/${c.satir.id}/iptal`)).durum, 200);
    const oku = async () => acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde);
    const ozet = async () => acilisBitirOzetiCevabi.parse((await istek('yonetici', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}/bitir-ozeti`)).govde);
    assert.equal((await oku()).baskiKipi, 'hemen', 'varsayılan her palette hemen bas');
    assert.deepEqual((await oku()).satirlar.map((x) => x.basildi), [false, false, false]);
    assert.equal((await ozet()).basilmamisEtiket, 2);
    const y = await istek('yonetici', 'POST', '/etiket-merkezi/sablonlar/malzeme-etiketi-100x50/yazdir', { adet: 1, kayit: { tur: 'acilis-satiri', idler: [a.satir.id] } });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    const sonra = await oku();
    assert.deepEqual(sonra.satirlar.map((x) => [x.id, x.basildi]), [[c.satir.id, false], [b.satir.id, false], [a.satir.id, true]]);
    assert.equal((await ozet()).basilmamisEtiket, 1);
    await o().vt.tx((db) => modulAyariDegistir(db, yonetici, 'stok.acilis-sayimi-baski', 'goz', 'hemen', { modul: 'stok', yetki: 'ayarlar.yaz', yol: '/test' }));
    try {
      assert.equal((await oku()).baskiKipi, 'goz');
    } finally {
      await o().vt.tx((db) => modulAyariDegistir(db, yonetici, 'stok.acilis-sayimi-baski', 'hemen', 'goz', { modul: 'stok', yetki: 'ayarlar.yaz', yol: '/test' }));
    }
  });

  test('4614: raf sayımı yalnız rafın gözlerini görür ve sıfırlar; göz kutusu kapsamla süzülür; kapsam dışı göz reddedilir', async () => {
    const d = await depo();
    const zemin = await d.goz();
    const r = await raf(d.id);
    const k = await kart();
    await eskiStok(k.kod, r.gozler[0]!.kod, '5');
    await eskiStok(k.kod, zemin.kod, '9');
    const c = await istek('depo', 'POST', '/stok/acilis-sayimlari', { rafId: r.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const s = acilisSayimiCevabi.parse(c.govde);
    assert.deepEqual([s.oturum.kapsamTur, s.oturum.rafId, s.oturum.rafKod, s.oturum.depoId, s.oturum.yer], ['raf', r.id, r.kod, d.id, `Raf ${r.kod} · ${d.kod}`]);
    assert.equal(s.oturum.goruntuSatiri, 1, 'zemindeki eski stok raf sayımının görüntüsüne girmez');
    // Göz kutusu: rafın gözleri gelir, zemin gelmez.
    const kutu = araCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}/konumlar?q=${encodeURIComponent(r.kod)}`)).govde);
    assert.deepEqual(kutu.sonuclar.map((x) => (x.tur === 'konum' ? x.konumId : 0)).sort(), r.gozler.map((g) => g.id).sort());
    const zeminAra = araCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}/konumlar?q=${encodeURIComponent(zemin.kod)}`)).govde);
    assert.deepEqual(zeminAra.sonuclar, []);
    const dis = await yaz(s.oturum.id, { konumId: zemin.id, malzemeId: k.no });
    assert.equal(dis.durum, 400);
    assert.match(JSON.stringify(dis.govde), /sayımının dışında/);
    const p = await yazOk(s.oturum.id, { konumId: r.gozler[1]!.id, malzemeId: k.no, miktar: '4' });
    // Bitir yalnız rafın görüntüsünü sıfırlar: zemindeki eski stok kalır, sayılan palet kalır.
    const b = await istek('yonetici', 'POST', `/stok/acilis-sayimlari/${s.oturum.id}/bitir`);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.equal(acilisBitirCevabi.parse(b.govde).sifirlanan, 1);
    assert.deepEqual((await gozBakiyesi(k.no, r.gozler[0]!.id)), []);
    assert.equal((await gozBakiyesi(k.no, zemin.id)).reduce((t, x) => t + x.miktar, 0), 9);
    assert.deepEqual(await gozBakiyesi(k.no, r.gozler[1]!.id), [{ lot: p.satir.lotNo, miktar: 4 }]);
  });

  test('4614: kesişen yer yeni sayım açmaz (depo-raf, raf-göz dondurulmuş kümeyle); kesişmeyen raflar ve rafsız göz aynı anda sayılır', async () => {
    const d = await depo();
    const zemin = await d.goz();
    const a = await raf(d.id);
    const b = await raf(d.id);
    const sa = acilisSayimiCevabi.parse((await istek('depo', 'POST', '/stok/acilis-sayimlari', { rafId: a.id })).govde);
    // Aynı raf: var olan sayım döner.
    assert.equal(acilisSayimiCevabi.parse((await istek('mudur', 'POST', '/stok/acilis-sayimlari', { rafId: a.id })).govde).oturum.id, sa.oturum.id);
    const sb = await istek('depo', 'POST', '/stok/acilis-sayimlari', { rafId: b.id });
    assert.equal(sb.durum, 200, 'başka raf aynı anda sayılır');
    const sz = await istek('depo', 'POST', '/stok/acilis-sayimlari', { konumId: zemin.id });
    assert.equal(sz.durum, 200, 'rafsız göz kendi başına sayılır');
    assert.equal(acilisSayimiCevabi.parse(sz.govde).oturum.yer, `Göz ${zemin.kod} · ${d.kod}`);
    // A rafı açıkken A'nın gözü için göz sayımı ve bütün depo sayımı açılmaz (Risk tur 2).
    const g = await istek('depo', 'POST', '/stok/acilis-sayimlari', { konumId: a.gozler[0]!.id });
    assert.equal(g.durum, 409);
    assert.match(JSON.stringify(g.govde), new RegExp(`Raf ${a.kod}`));
    assert.equal((await istek('depo', 'POST', '/stok/acilis-sayimlari', { depoId: d.id })).durum, 409);
    // Dondurulmuş küme: açılıştan sonra rafa eklenen göz A sayımının dışındadır ve kendi sayımını açabilir.
    const yeni = await a.gozEkle();
    const k = await kart();
    assert.equal((await yaz(sa.oturum.id, { konumId: yeni.id, malzemeId: k.no })).durum, 400);
    assert.equal((await istek('depo', 'POST', '/stok/acilis-sayimlari', { konumId: yeni.id })).durum, 200);
    // Bütün depo sayımı açıkken raf sayımı açılmaz.
    const d2 = await depo();
    const r2 = await raf(d2.id);
    await ac(d2.id);
    assert.equal((await istek('depo', 'POST', '/stok/acilis-sayimlari', { rafId: r2.id })).durum, 409);
  });

  test('4614: yer araması raf önce; açık sayımı gösterir; tek yer seçilir, gözsüz raf açılmaz', async () => {
    const d = await depo();
    const r = await raf(d.id);
    const bos = await raf(d.id, 0);
    const s = acilisSayimiCevabi.parse((await istek('depo', 'POST', '/stok/acilis-sayimlari', { rafId: r.id })).govde);
    const y = acilisYerleriCevabi.parse((await istek('depo', 'GET', `/stok/acilis-yerleri?q=${encodeURIComponent(r.kod)}`)).govde);
    const ilk = y.yerler.find((x) => x.tur === 'raf' && x.id === r.id);
    assert.ok(ilk, JSON.stringify(y));
    assert.equal(y.yerler[0]!.tur, 'raf');
    assert.deepEqual([ilk.gozSayisi, ilk.acikSayimId, ilk.depoKod], [2, s.oturum.id, d.kod]);
    assert.equal((await istek('operator', 'GET', '/stok/acilis-yerleri?q=R')).durum, 403);
    assert.equal((await istek('depo', 'POST', '/stok/acilis-sayimlari', { depoId: d.id, rafId: r.id })).durum, 400);
    assert.equal((await istek('depo', 'POST', '/stok/acilis-sayimlari', {})).durum, 400);
    const ist = await d.goz('karantina');
    assert.equal((await istek('depo', 'POST', '/stok/acilis-sayimlari', { konumId: ist.id })).durum, 400, 'akış konumu sayım yeri olmaz');
    const istAra = acilisYerleriCevabi.parse((await istek('depo', 'GET', `/stok/acilis-yerleri?q=${encodeURIComponent(ist.kod)}`)).govde);
    assert.deepEqual(istAra.yerler.filter((x) => x.tur === 'goz'), []);
    const g = await istek('depo', 'POST', '/stok/acilis-sayimlari', { rafId: bos.id });
    assert.equal(g.durum, 400);
    assert.match(JSON.stringify(g.govde), /rafta stok gözü yok/);
  });

  test('4614 (Risk kod notu): Fabrika Haritası rafı sayım yeridir; gözleri haritadan, kodu atölyeden; eski stok rafı haritadaysa önerilmez', async () => {
    sira += 1;
    const kod = `H${String(sira % 100)}`.slice(0, 3);
    const salonId = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ($1, $1, 20, 20, 4, $2) RETURNING id', [`ORN-S${sira}`, yonetici]))!.id;
    const hrafId = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO atolye_raf (salon_id, kod, ad, tur, bolme_sayisi, kat_sayisi, goz_sayisi, bolme_genisligi, derinlik, yukseklik, x, z, donus)
       VALUES ($1, $2, 'ORN harita rafı', 'palet', 3, 1, 1, 2, 1, 2, 5, 5, 0) RETURNING id`, [salonId, kod]))!.id;
    const depoId = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_depo (kod, ad, atolye_salon_id) VALUES ($1, $2, $3) RETURNING id', [`ORNH${sira}`, `ORN bölüm ${sira}`, salonId]))!.id;
    const gozler: { id: number; kod: string }[] = [];
    // Üç harita gözünden ikisinin stok konumu var (üçüncüsü haritada kaydedilmemiş sayılır).
    for (const b of [1, 2, 3]) {
      const gid = (await o().sahip.tek<{ id: number }>('INSERT INTO atolye_goz (raf_id, bolme, kat, goz) VALUES ($1, $2, 1, 1) RETURNING id', [hrafId, b]))!.id;
      if (b === 3) continue;
      const k = `${kod}-0${b}-1-${sira}`;
      gozler.push({ id: (await o().sahip.tek<{ id: number }>(
        "INSERT INTO stok_konum (depo_id, kod, tur, bolme_no, kat_no, atolye_goz_id) VALUES ($1, $2, 'raf_gozu', $3, 1, $4) RETURNING id", [depoId, k, b, gid]))!.id, kod: k });
    }
    const zemin = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) VALUES ($1, $2, 'depo_zemini') RETURNING id", [depoId, `ORN-HZ-${sira}`]))!.id;
    const y = acilisYerleriCevabi.parse((await istek('depo', 'GET', `/stok/acilis-yerleri?q=${encodeURIComponent(kod)}`)).govde);
    const yer = y.yerler.find((x) => x.tur === 'raf' && x.haritaRafi && x.id === hrafId);
    assert.ok(yer, JSON.stringify(y));
    assert.deepEqual([yer.gozSayisi, yer.depoId, yer.acikSayimId], [2, depoId, null]);
    const c = await istek('depo', 'POST', '/stok/acilis-sayimlari', { haritaRafId: hrafId });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const s = acilisSayimiCevabi.parse(c.govde);
    assert.deepEqual([s.oturum.kapsamTur, s.oturum.haritaRafId, s.oturum.rafId, s.oturum.rafKod, s.oturum.yer], ['raf', hrafId, null, kod, `Raf ${kod} · ORNH${sira}`]);
    const kutu = araCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}/konumlar?q=${encodeURIComponent(kod)}`)).govde);
    assert.deepEqual(kutu.sonuclar.map((x) => (x.tur === 'konum' ? x.konumId : 0)).sort(), gozler.map((g) => g.id).sort());
    const k = await kart();
    assert.equal((await yaz(s.oturum.id, { konumId: zemin, malzemeId: k.no })).durum, 400);
    assert.equal((await yazOk(s.oturum.id, { konumId: gozler[0]!.id, malzemeId: k.no })).satir.durum, 'yazildi');
    // Aynı harita rafı ikinci kez açılmaz (var olan döner); gözü ayrı sayılamaz; yer araması açık sayımı gösterir.
    assert.equal(acilisSayimiCevabi.parse((await istek('mudur', 'POST', '/stok/acilis-sayimlari', { haritaRafId: hrafId })).govde).oturum.id, s.oturum.id);
    assert.equal((await istek('depo', 'POST', '/stok/acilis-sayimlari', { konumId: gozler[1]!.id })).durum, 409);
    const y2 = acilisYerleriCevabi.parse((await istek('depo', 'GET', `/stok/acilis-yerleri?q=${encodeURIComponent(kod)}`)).govde);
    assert.equal(y2.yerler.find((x) => x.haritaRafi && x.id === hrafId)?.acikSayimId, s.oturum.id);
    // Gözleri haritaya bağlı eski stok rafı önerilmez (raf haritadan sayılır).
    const eski = await raf(depoId, 1);
    await o().sahip.sorgu('UPDATE stok_konum SET atolye_goz_id = (SELECT id FROM atolye_goz WHERE raf_id = $2 AND bolme = 3) WHERE id = $1', [eski.gozler[0]!.id, hrafId]);
    const y3 = acilisYerleriCevabi.parse((await istek('depo', 'GET', `/stok/acilis-yerleri?q=${encodeURIComponent(eski.kod)}`)).govde);
    assert.equal(y3.yerler.some((x) => x.tur === 'raf' && !x.haritaRafi && x.id === eski.id), false);
  });

  test('4614 (Test D1 tur 2): aynı bölümde iki harita rafı ayrı sayılır; kapsam yalnız kendi rafının gözleridir', async () => {
    sira += 1;
    const salonId = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ($1, $1, 20, 20, 4, $2) RETURNING id', [`ORN-S${sira}`, yonetici]))!.id;
    const depoId = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_depo (kod, ad, atolye_salon_id) VALUES ($1, $2, $3) RETURNING id', [`ORNI${sira}`, `ORN bölüm ${sira}`, salonId]))!.id;
    const haritaRafi = async (kod: string, x: number) => {
      const id = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO atolye_raf (salon_id, kod, ad, tur, bolme_sayisi, kat_sayisi, goz_sayisi, bolme_genisligi, derinlik, yukseklik, x, z, donus)
         VALUES ($1, $2, 'ORN harita rafı', 'palet', 1, 1, 1, 2, 1, 2, $3, 5, 0) RETURNING id`, [salonId, kod, x]))!.id;
      const gid = (await o().sahip.tek<{ id: number }>('INSERT INTO atolye_goz (raf_id, bolme, kat, goz) VALUES ($1, 1, 1, 1) RETURNING id', [id]))!.id;
      const konumId = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO stok_konum (depo_id, kod, tur, bolme_no, kat_no, atolye_goz_id) VALUES ($1, $2, 'raf_gozu', 1, 1, $3) RETURNING id", [depoId, `${kod}-01-1-${sira}`, gid]))!.id;
      return { id, konumId };
    };
    const a = await haritaRafi(`IA${sira % 10}`, 2);
    const b = await haritaRafi(`IB${sira % 10}`, 10);
    const sa = acilisSayimiCevabi.parse((await istek('depo', 'POST', '/stok/acilis-sayimlari', { haritaRafId: a.id })).govde);
    const cb = await istek('depo', 'POST', '/stok/acilis-sayimlari', { haritaRafId: b.id });
    assert.equal(cb.durum, 200, JSON.stringify(cb.govde));
    const sb = acilisSayimiCevabi.parse(cb.govde);
    assert.notEqual(sb.oturum.id, sa.oturum.id);
    assert.equal(sb.oturum.haritaRafId, b.id);
    const kapsam = async (id: number) => (await o().sahip.sorgu<{ k: number }>('SELECT konum_id AS k FROM stok_acilis_kapsami WHERE sayim_id = $1 ORDER BY 1', [id])).map((x) => x.k);
    assert.deepEqual(await kapsam(sa.oturum.id), [a.konumId]);
    assert.deepEqual(await kapsam(sb.oturum.id), [b.konumId]);
    // İki rafın gözü de "I" ile başlar; kutu yalnız sayımın rafını gösterir.
    const kutu = araCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${sa.oturum.id}/konumlar?q=I`)).govde);
    assert.deepEqual(kutu.sonuclar.map((x) => (x.tur === 'konum' ? x.konumId : 0)), [a.konumId]);
    const k = await kart();
    assert.equal((await yaz(sa.oturum.id, { konumId: b.konumId, malzemeId: k.no })).durum, 400);
  });

  test('4614 (Risk not 5): sayım başladıktan sonra yere taşınan eski lot Bitir özetinde uyarıdır, sıfırlanmaz', async () => {
    const d = await depo();
    const zemin = await d.goz();
    const r = await raf(d.id);
    const k = await kart();
    await eskiStok(k.kod, zemin.kod, '6', `ORN-ESKI-${sira}`);
    const s = acilisSayimiCevabi.parse((await istek('depo', 'POST', '/stok/acilis-sayimlari', { rafId: r.id })).govde);
    const parti = (await o().sahip.tek<{ p: string | null; lot: string | null }>(
      'SELECT b.parti_id::text AS p, x.lot_no AS lot FROM stok_bakiye b LEFT JOIN stok_parti x ON x.id = b.parti_id WHERE b.malzeme_id = $1 AND b.konum_id = $2', [k.no, zemin.id]))!;
    const t = await istek('yonetici', 'POST', '/stok/tasima', { malzemeId: k.no, kaynakKonumId: zemin.id, partiId: parti.p === null ? null : Number(parti.p), hedefKonumId: r.gozler[0]!.id, miktar: '6' });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    // Başka rafın sayımında açılış sonrası sayılan palet de taşınır: yeni lottur, uyarıya girmez (Test 4614 D1 notu).
    const rb = await raf(d.id);
    const sb = acilisSayimiCevabi.parse((await istek('depo', 'POST', '/stok/acilis-sayimlari', { rafId: rb.id })).govde);
    const yeni = await yazOk(sb.oturum.id, { konumId: rb.gozler[0]!.id, malzemeId: k.no, miktar: '2' });
    const yp = (await o().sahip.tek<{ id: string }>('SELECT id::text FROM stok_parti WHERE lot_no = $1', [yeni.satir.lotNo]))!.id;
    const t2 = await istek('yonetici', 'POST', '/stok/tasima', { malzemeId: k.no, kaynakKonumId: rb.gozler[0]!.id, partiId: Number(yp), hedefKonumId: r.gozler[0]!.id, miktar: '2' });
    assert.equal(t2.durum, 200, JSON.stringify(t2.govde));
    const oz = acilisBitirOzetiCevabi.parse((await istek('yonetici', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}/bitir-ozeti`)).govde);
    assert.ok(parti.p, 'eski stok lotludur');
    assert.deepEqual(oz.goruntuDisi.map((x) => [x.konumKod, x.lotNo, Number(x.miktar)]), [[r.gozler[0]!.kod, parti.lot, 6]]);
    assert.equal(acilisBitirCevabi.parse((await istek('yonetici', 'POST', `/stok/acilis-sayimlari/${s.oturum.id}/bitir`)).govde).sifirlanan, 0);
    assert.equal((await gozBakiyesi(k.no, r.gozler[0]!.id)).reduce((x, y) => x + y.miktar, 0), 8);
  });

  // ---- 4614 madde 6: sayımı iptal et --------------------------------------------------------------------------------------------
  const iptalEt = (sayimId: number, kim = 'yonetici') => istek(kim, 'POST', `/stok/acilis-sayimlari/${sayimId}/iptal`);
  const iptalOzeti = async (sayimId: number) => acilisIptalOzetiCevabi.parse((await istek('yonetici', 'GET', `/stok/acilis-sayimlari/${sayimId}/iptal-ozeti`)).govde);

  test('4614 iptal: yazılmış palet tekrar farkıyla geri alınır, bekleyen palet ve görev kapanır; iptal sayım yazım almaz, yeniden iptal aynı', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await kart();
    await eskiStok(k.kod, g.kod, '4');
    const once = await gozBakiyesi(k.no, g.id);
    const s = await ac(d.id);
    const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '10' });
    const taslak = await kart({ durum: 'taslak' });
    const b = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: taslak.no, miktar: '3' });
    assert.equal(b.satir.durum, 'bekliyor');
    // Tekrar sayım farkı (10 -> 12) stoğa yazılır; ikinci görev açık kalır.
    const tekrarlar = async () => acilisTekrarlariCevabi.parse((await istek('yonetici', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}/tekrarlar`)).govde).tekrarlar;
    assert.equal((await istek('yonetici', 'POST', `/stok/acilis-sayimi-satirlari/${a.satir.id}/tekrar-say`)).durum, 200);
    const [t1] = await tekrarlar();
    assert.equal((await istek('mudur', 'POST', `/stok/acilis-tekrarlari/${t1!.id}/say`, { miktar: '12' })).durum, 200);
    assert.equal((await istek('yonetici', 'POST', `/stok/acilis-tekrarlari/${t1!.id}/karar`, { secim: 'ikinci' })).durum, 200);
    assert.equal((await istek('yonetici', 'POST', `/stok/acilis-sayimi-satirlari/${a.satir.id}/tekrar-say`)).durum, 200);
    assert.equal((await iptalEt(s.oturum.id, 'depo')).durum, 403, 'iptal sayım onaylayanın');
    const oz = await iptalOzeti(s.oturum.id);
    assert.deepEqual([oz.geriAlinacak, oz.kapanacak, oz.tekrar, oz.engeller, oz.lotsuzPalet], [1, 1, 1, [], 0]);
    const r = await iptalEt(s.oturum.id);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    const c = acilisIptalCevabi.parse(r.govde);
    assert.deepEqual([c.geriAlinan, c.kapanan, c.tekrar, c.oturum.durum], [1, 1, 1, 'iptal']);
    assert.ok(c.oturum.iptalZamani !== null && c.oturum.iptalEdenAd !== null);
    // Eski stok yerinde; paletin lotu giriş ve farkıyla birlikte geri alındı.
    assert.deepEqual(await gozBakiyesi(k.no, g.id), once);
    const hareketler = await o().sahip.sorgu<{ tur: string; miktar: string }>(
      'SELECT h.tur, h.miktar::text AS miktar FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id WHERE p.lot_no = $1 ORDER BY h.id', [a.satir.lotNo]);
    assert.deepEqual(hareketler.map((x) => [x.tur, Number(x.miktar)]), [['giris', 10], ['sayim_fazla', 2], ['geri_alma', 2], ['geri_alma', 10]]);
    const sonra = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde);
    assert.deepEqual(sonra.satirlar.map((x) => x.durum), ['iptal', 'iptal']);
    assert.deepEqual(await tekrarlar(), []);
    // İkinci iptal (yineleme) aynı sayımı döner, yeniden çevirmez.
    const r2 = acilisIptalCevabi.parse((await iptalEt(s.oturum.id)).govde);
    assert.deepEqual([r2.geriAlinan, r2.oturum.durum], [0, 'iptal']);
    // İptal sayım: palet yazımı, palet iptali, tekrar isteği, bitir ve özetler.
    const y = await yaz(s.oturum.id, { konumId: g.id, malzemeId: k.no });
    assert.equal(y.durum, 409);
    assert.match(JSON.stringify(y.govde), /iptal edildi/);
    assert.equal((await istek('yonetici', 'POST', `/stok/acilis-sayimi-satirlari/${a.satir.id}/tekrar-say`)).durum, 409);
    assert.equal((await istek('yonetici', 'POST', `/stok/acilis-sayimlari/${s.oturum.id}/bitir`)).durum, 409);
    assert.deepEqual((await iptalOzeti(s.oturum.id)).geriAlinacak, 0);
    // Kart onayı iptal paleti stoğa almaz.
    await o().vt.tx((db) => acilisBekleyenleriYaz(db, { id: yonetici } as Kullanici, taslak.no));
    assert.deepEqual(await gozBakiyesi(taslak.no, g.id), []);
    // Yer yeniden sayılabilir (iptal sayım açık değildir); süren sayımlar listesinde iptal görünür.
    const yeni = await ac(d.id);
    assert.notEqual(yeni.oturum.id, s.oturum.id);
    const liste = acilisSayimlariCevabi.parse((await istek('depo', 'GET', '/stok/acilis-sayimlari')).govde);
    assert.equal(liste.oturumlar.find((x) => x.id === s.oturum.id)?.durum, 'iptal');
    // Bitmiş sayım iptal edilmez.
    assert.equal((await istek('yonetici', 'POST', `/stok/acilis-sayimlari/${yeni.oturum.id}/bitir`)).durum, 200);
    const bitmis = await iptalEt(yeni.oturum.id);
    assert.equal(bitmis.durum, 409);
    assert.match(JSON.stringify(bitmis.govde), /Bitmiş açılış sayımı iptal edilmez/);
  });

  test('4614 iptal Durdur: lotu taşınmış palet ve ayrılmış kart iptali durdurur, hiçbir şey yazılmaz; lot yerine gelince iptal olur', async () => {
    const d = await depo();
    const g = await d.goz();
    const g2 = await d.goz();
    const k = await kart();
    const k2 = await kart();
    const s = await ac(d.id);
    const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '5' });
    const b = await yazOk(s.oturum.id, { konumId: g2.id, malzemeId: k2.no, miktar: '4' });
    const pa = Number((await o().sahip.tek<{ id: string }>('SELECT id::text FROM stok_parti WHERE lot_no = $1', [a.satir.lotNo]))!.id);
    const tasi = (kaynak: number, hedef: number) => istek('yonetici', 'POST', '/stok/tasima', { malzemeId: k.no, kaynakKonumId: kaynak, partiId: pa, hedefKonumId: hedef, miktar: '2' });
    assert.equal((await tasi(g.id, g2.id)).durum, 200);
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`ORNIM${sira}`, 'ORN merkez']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`ORNII${sira}`, 'ORN istasyon', im!.id]);
    const emir = await o().sahip.tek<{ id: number }>('INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ($1, $2, 10, $3, $4) RETURNING id', [`ORN-IE-${sira}`, 'ORN', ist!.id, yonetici]);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 1)', [k2.no, emir!.id]);
    const oz = await iptalOzeti(s.oturum.id);
    assert.deepEqual(oz.engeller.map((x) => [x.satirId, x.lotNo, x.miktar, x.simdiki]).sort(),
      [[a.satir.id, a.satir.lotNo, '5.000', '3.000'], [b.satir.id, b.satir.lotNo, '4.000', null]].sort());
    assert.match(oz.engeller.find((x) => x.satirId === b.satir.id)!.neden, /ayırma/);
    const r = await iptalEt(s.oturum.id);
    assert.equal(r.durum, 409);
    assert.match(JSON.stringify(r.govde), new RegExp(a.satir.lotNo!));
    const hal = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde);
    assert.deepEqual([hal.oturum.durum, ...hal.satirlar.map((x) => x.durum)], ['acik', 'yazildi', 'yazildi']);
    assert.deepEqual((await gozBakiyesi(k.no, g.id)).map((x) => x.miktar), [3]);
    // Lot yerine gelir, ayırma kalkar: iptal olur ve iki palet de geri alınır.
    assert.equal((await tasi(g2.id, g.id)).durum, 200);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [k2.no]);
    const r2 = await iptalEt(s.oturum.id);
    assert.equal(r2.durum, 200, JSON.stringify(r2.govde));
    assert.equal(acilisIptalCevabi.parse(r2.govde).geriAlinan, 2);
    assert.deepEqual([...await gozBakiyesi(k.no, g.id), ...await gozBakiyesi(k.no, g2.id), ...await gozBakiyesi(k2.no, g2.id)], []);
  });

  test('4614 iptal Durdur (Test D2 t1): aynı gözde kaliteye geçen lot iptali durdurur, hiçbir şey yazılmaz', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await kart();
    const s = await ac(d.id);
    const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '5' });
    // Miktar aynı, yalnız kalite durumu şartlı: serbest bakiye yok.
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'sartli' WHERE malzeme_id = $1 AND konum_id = $2", [k.no, g.id]);
    const oz = await iptalOzeti(s.oturum.id);
    assert.deepEqual(oz.engeller.map((x) => [x.satirId, x.simdiki]), [[a.satir.id, '0']]);
    const hareket = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [k.no]))!.n;
    const once = await hareket();
    assert.equal((await iptalEt(s.oturum.id)).durum, 409);
    assert.equal(await hareket(), once);
    assert.equal(acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde).oturum.durum, 'acik');
  });

  test('4614 iptal yarışı (Risk D2 not 2): iptal ile aynı lottan çıkış aynı anda; iptal ya geçer ya 409, 500 olmaz, yarım kalmaz', async () => {
    for (let i = 0; i < 3; i += 1) {
      const d = await depo();
      const g = await d.goz();
      const k = await kart();
      const s = await ac(d.id);
      const a = await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '5' });
      const p = Number((await o().sahip.tek<{ id: string }>('SELECT id::text FROM stok_parti WHERE lot_no = $1', [a.satir.lotNo]))!.id);
      const [r, c] = await Promise.all([
        iptalEt(s.oturum.id),
        istek('depo', 'POST', '/stok/cikis', { malzemeId: k.no, konumId: g.id, partiId: p, miktar: '2', cikisNedeni: 'fire', aciklama: null }),
      ]);
      assert.ok([200, 409].includes(r.durum), JSON.stringify(r));
      assert.ok(c.durum < 500, JSON.stringify(c));
      const hal = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde);
      const bakiye = (await gozBakiyesi(k.no, g.id)).reduce((x, y) => x + y.miktar, 0);
      if (r.durum === 200) assert.deepEqual([hal.oturum.durum, hal.satirlar[0]?.durum, bakiye], ['iptal', 'iptal', 0]);
      else assert.deepEqual([hal.oturum.durum, hal.satirlar[0]?.durum, bakiye], ['acik', 'yazildi', c.durum === 200 ? 3 : 5]);
    }
  });

  test('4614 iptal eşzamanlı: palet yazımı ve birleştirmeyle kilitlenmez; sonuç ya iptal ya yazım, ikisi yarım kalmaz', async () => {
    const d = await depo();
    const g = await d.goz();
    const k = await kart();
    const s = await ac(d.id);
    await yazOk(s.oturum.id, { konumId: g.id, malzemeId: k.no, miktar: '2' });
    const yeniKart = await kart();
    const [r, y] = await Promise.all([iptalEt(s.oturum.id), yaz(s.oturum.id, { konumId: g.id, malzemeId: yeniKart.no })]);
    assert.ok([200, 409].includes(r.durum) && [200, 409].includes(y.durum), JSON.stringify([r, y]));
    const hal = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s.oturum.id}`)).govde);
    if (hal.oturum.durum === 'iptal') assert.ok(hal.satirlar.every((x) => x.durum === 'iptal'));
    else assert.equal(r.durum, 409);
    // Birleştirme: taslak kartın bekleyen paleti bu sayımda; iptal ve birleştirme aynı anda.
    const d2 = await depo();
    const g2 = await d2.goz();
    const s2 = await ac(d2.id);
    const taslak = await apiKart();
    const hedef = await kart();
    await yazOk(s2.oturum.id, { konumId: g2.id, malzemeId: taslak.no, miktar: '4' });
    await yazOk(s2.oturum.id, { konumId: g2.id, malzemeId: hedef.no, miktar: '1' });
    const [ri, rb] = await Promise.all([iptalEt(s2.oturum.id), istek('yonetici', 'POST', `/stok/acilis-taslak-kartlari/${taslak.no}/birlestir`, { hedefMalzemeId: hedef.no })]);
    assert.ok([200, 409].includes(ri.durum) && [200, 400].includes(rb.durum), JSON.stringify([ri, rb]));
    const hal2 = acilisSayimiCevabi.parse((await istek('depo', 'GET', `/stok/acilis-sayimlari/${s2.oturum.id}`)).govde);
    if (hal2.oturum.durum === 'iptal') {
      assert.ok(hal2.satirlar.every((x) => x.durum === 'iptal'));
      assert.deepEqual(await gozBakiyesi(hedef.no, g2.id), []);
    }
  });

  test('göç kısıtları: depo başına tek açık oturum, bitiş bütün yazılır', async () => {
    const d = await depo();
    await ac(d.id);
    await assert.rejects(o().sahip.sorgu('INSERT INTO stok_acilis_sayimi (depo_id, acan_id) VALUES ($1, $2)', [d.id, yonetici]), /stok_acilis_sayimi_acik_depo_tek/);
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_acilis_sayimi (depo_id, acan_id, durum) VALUES ($1, $2, 'bitti')", [d.id, yonetici]), /stok_acilis_sayimi_bitis_butun/);
    // 4614 madde 6: iptal izi bütün yazılır; açık ya da bitmiş sayımda iptal izi olmaz.
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_acilis_sayimi (depo_id, acan_id, durum) VALUES ($1, $2, 'iptal')", [d.id, yonetici]), /stok_acilis_sayimi_iptal_butun/);
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_acilis_sayimi (depo_id, acan_id, durum, iptal_zamani) VALUES ($1, $2, 'iptal', now())", [d.id, yonetici]), /stok_acilis_sayimi_iptal_butun/);
    await assert.rejects(o().sahip.sorgu('UPDATE stok_acilis_sayimi SET iptal_zamani = now(), iptal_eden_id = $2 WHERE depo_id = $1', [d.id, yonetici]), /stok_acilis_sayimi_iptal_butun/);
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_acilis_sayimi (depo_id, acan_id, durum) VALUES ($1, $2, 'kapali')", [d.id, yonetici]), /stok_acilis_sayimi_durum_degeri/);
    // 4614: yer bütün yazılır; aynı raf ve aynı göz iki açık sayımda olmaz; kapsam kümesi yalnız eklenir.
    const r = await raf(d.id);
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_acilis_sayimi (depo_id, acan_id, kapsam_tur) VALUES ($1, $2, 'raf')", [d.id, yonetici]), /stok_acilis_sayimi_kapsam_butun/);
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_acilis_sayimi (depo_id, acan_id, raf_id) VALUES ($1, $2, $3)", [d.id, yonetici, r.id]), /stok_acilis_sayimi_kapsam_butun/);
    await o().sahip.sorgu("INSERT INTO stok_acilis_sayimi (depo_id, acan_id, kapsam_tur, raf_id) VALUES ($1, $2, 'raf', $3)", [d.id, yonetici, r.id]);
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_acilis_sayimi (depo_id, acan_id, kapsam_tur, raf_id) VALUES ($1, $2, 'raf', $3)", [d.id, yonetici, r.id]), /stok_acilis_sayimi_acik_raf_tek/);
    await o().sahip.sorgu("INSERT INTO stok_acilis_sayimi (depo_id, acan_id, kapsam_tur, konum_id) VALUES ($1, $2, 'goz', $3)", [d.id, yonetici, r.gozler[0]!.id]);
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_acilis_sayimi (depo_id, acan_id, kapsam_tur, konum_id) VALUES ($1, $2, 'goz', $3)", [d.id, yonetici, r.gozler[0]!.id]), /stok_acilis_sayimi_acik_goz_tek/);
    const kap = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_acilis_sayimi WHERE raf_id = $1", [r.id]))!.id;
    await o().sahip.sorgu('INSERT INTO stok_acilis_kapsami (sayim_id, konum_id) VALUES ($1, $2)', [kap, r.gozler[0]!.id]);
    await assert.rejects(o().sahip.sorgu('DELETE FROM stok_acilis_kapsami WHERE sayim_id = $1', [kap]));
    const satirId = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_acilis_satiri ORDER BY id LIMIT 1'))!.id;
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_acilis_tekrar (satir_id, isteyen_id, durum) VALUES ($1, $2, 'karar')", [satirId, yonetici]), /stok_acilis_tekrar_sayilmis_durum/);
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_acilis_tekrar (satir_id, isteyen_id, durum, sayan_id, ikinci_miktar, sayim_zamani, karar_veren_id, karar_zamani) VALUES ($1, $2, 'secildi', $2, 3, now(), $2, now())", [satirId, yonetici]), /stok_acilis_tekrar_secim_butun/);
    await o().sahip.sorgu('INSERT INTO stok_acilis_tekrar (satir_id, isteyen_id) VALUES ($1, $2)', [satirId, yonetici]);
    await assert.rejects(o().sahip.sorgu('INSERT INTO stok_acilis_tekrar (satir_id, isteyen_id) VALUES ($1, $2)', [satirId, yonetici]), /stok_acilis_tekrar_acik_tek/);
  });
});
