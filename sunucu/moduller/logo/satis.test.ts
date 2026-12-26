import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { SiparisAyrintisi, SiparisDonusumCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { isiBirKezCalistir } from '#cekirdek/zamanlayici.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import {
  logoyaGidecekSatisSiparisleri, logoyaGidecekSatisTeklifleri, satisSiparisiLogoSonucu, satisTeklifiLogoSonucu, satisTeklifiLogoyaGonderilmeyecek,
} from '../siparisler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { satisIsi } from './isler.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import { BELIRSIZ_BEKLEME_MS, ESKI_YARDIMCI_ILETISI, TEKLIF_GONDERILMEYECEK_NEDENI, TEKLIFSIZ_SIPARIS_KAPALI } from './kurallar.ts';
import type { GonderilecekSatisSiparisi } from './kurallar.ts';
import { sahteDegisenlerKur } from './sahte-degisenler.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import { sahteSatisSiparisiKur } from './sahte-satis-siparisi.ts';
import { gidenSatirlariniBirak } from './sorgular.ts';
import type { SahteKopru } from './sahte-kopru.ts';
import { belgeRozetleri, gitmeyenBelgeler, satisTuru, yeniSurecBellegi } from './servis.ts';
import type { LogoyaGidecekSatisTeklifi, SatisKaynagi, SatisTurOrtami, SiparisLogoSonucu, TurSonucu } from './servis.ts';

const PAROLA = 'dogru-parola-1';
const TEST_ISTEK_SURESI_MS = 5000;

// Kaynak test içinde sahte tutulur; Siparişler'in sırası siparisler/logo-gonderim.test.ts'te denenir. Sonucu alan belge kuyruktan çıkar.
type Sonuclu = { kayitNo: string | null; satirRefleri: { satirId: number; logoSatirRef: string }[] | null; hata: string | null };
interface SahteKaynak extends SatisKaynagi {
  teklifler: Map<number, LogoyaGidecekSatisTeklifi & Sonuclu>;
  siparisler: Map<number, GonderilecekSatisSiparisi & Sonuclu>;
}

function sahteKaynak(): SahteKaynak {
  const yaz = (x: Sonuclu | undefined, sonuc: SiparisLogoSonucu): void => {
    if (!x) throw new Error('Belge yok.');
    if ('hata' in sonuc) { x.hata = sonuc.hata; return; }
    x.kayitNo = sonuc.kayitNo;
    x.satirRefleri = sonuc.satirlar;
    x.hata = null;
  };
  const k: SahteKaynak = {
    teklifler: new Map(),
    siparisler: new Map(),
    async teklifGidecekler(_db: Db, sinir: number) { return [...k.teklifler.values()].filter((t) => t.kayitNo === null).slice(0, sinir); },
    async teklifSonucu(_db: Db, id: number, sonuc: SiparisLogoSonucu) { yaz(k.teklifler.get(id), sonuc); },
    async teklifGonderilmeyecek(_db: Db, idler: readonly number[]) { for (const id of idler) k.teklifler.delete(id); },
    async siparisGidecekler(_db: Db, sinir: number) { return [...k.siparisler.values()].filter((t) => t.kayitNo === null).slice(0, sinir); },
    async siparisSonucu(_db: Db, id: number, sonuc: SiparisLogoSonucu) { yaz(k.siparisler.get(id), sonuc); },
  };
  return k;
}

describe('Logo satış gönderimi (teklif, tekliften sipariş), sahte köprü ve sahte kaynakla (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let kopru: SahteKopru;
  let kaynak: SahteKaynak;
  let firmaId = 0;
  let firmaSayac = 0;
  let sayac = 0;
  let simdi = Date.parse('2026-10-12T10:00:00Z');

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function tamam<T>(yol: string, govde: unknown): Promise<T> {
    const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: cerez, 'istek-kimligi': randomUUID() }, payload: govde as object });
    assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
    return c.json() as T;
  }
  const ayar = (anahtar: string, deger: boolean) => tamam(`/ayarlar/${anahtar}/degistir`, { deger });
  async function firma(logoCariKodu: string | null): Promise<number> {
    const r = await tamam<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: `Logo satış firma ${++firmaSayac}`, tur: 'musteri', logoCariKodu });
    return r.firma.id;
  }
  function teklifEkle(ek: Partial<LogoyaGidecekSatisTeklifi> = {}): LogoyaGidecekSatisTeklifi {
    const id = ++sayac;
    const t: LogoyaGidecekSatisTeklifi = {
      id, no: `TK-2026-${String(id).padStart(3, '0')}`, tarih: '2026-10-12', gecerlilikBitis: null, firmaId, paraBirimi: 'TRY', kur: null,
      satirlar: [
        { satirId: id * 10 + 1, stokKodu: 'MM-DEN-00001', hizmet: false, miktar: '10', birim: 'adet', birimFiyat: '125', iskontoYuzdesi: null, termin: null },
        { satirId: id * 10 + 2, stokKodu: 'MM-DEN-00002', hizmet: false, miktar: '4', birim: 'adet', birimFiyat: '80', iskontoYuzdesi: '10', termin: null },
      ],
      ...ek,
    };
    kaynak.teklifler.set(id, { ...t, kayitNo: null, satirRefleri: null, hata: null });
    return t;
  }
  const ortami = (bellek = yeniSurecBellegi()): SatisTurOrtami => ({
    kopru: kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: TEST_ISTEK_SURESI_MS }), bellek, saat: () => new Date(simdi), kaynak,
  });
  const tur = (o: SatisTurOrtami): Promise<TurSonucu> => satisTuru(vt(), o);
  const yazmalar = (): string[] => kopru.istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol);

  before(async () => {
    ortam = await testVeritabaniKur('logosat');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Logo', kullaniciAdi: 'lt-yonetici', parola: PAROLA }));
    // 3313: satır kartları Logo'da bilinir (okunmuş kopya); kart bekleyen belge ayrı testte.
    await vt().sorgu(`INSERT INTO logo_malzeme_karti (logical_ref, kod, aktif, son_okuma)
      SELECT 880000 + n, k, true, now() FROM unnest($1::text[]) WITH ORDINALITY AS t (k, n)`,
      [['HM-DEN-00001', 'HM-DEN-00002', 'HM-DEN-00003', 'HM-DEN-00009', 'HZ-FSN-00001', 'MM-DEN-00001', 'MM-DEN-00002', 'LG.DEN.2']]);
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'lt-yonetici', parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez = String(c.headers['set-cookie']).split(';')[0] ?? '';
    await ayar('logo.baglanti', true);
    await ayar('logo.satis-gonderimi', true);
    await ayar('logo.satis-teklifi-gonderimi', true);
    firmaId = await firma('M-DENEME-01');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    kopru = await sahteKopruAc();
    kopru.satisMusterileri.add('M-DENEME-01');
    kaynak = sahteKaynak();
    simdi += 24 * 3600_000;
  });
  afterEach(async () => { await kopru.kapat(); });

  test('LGT-6 kapalı: "satış gönderimi" ya da "Logo bağlantısı" kapalıyken istek ve yazma yok; iş "bekliyor" döner', async () => {
    teklifEkle();
    await ayar('logo.satis-gonderimi', false);
    try {
      assert.deepEqual(await tur(ortami()), { tur: 'satis-kapali' });
      assert.equal(await isiBirKezCalistir(vt(), satisIsi(kaynak)), 'bekliyor');
      await ayar('logo.baglanti', false);
      assert.deepEqual(await tur(ortami()), { tur: 'kapali' });
    } finally {
      await ayar('logo.baglanti', true);
      await ayar('logo.satis-gonderimi', true);
    }
    assert.equal(kopru.istekler.length, 0);
  });

  test('LGT-13 (4153) teklif anahtarı kapalıyken bekleyen teklif gönderilmeyecek olur, istek yok; anahtar açılınca da gitmez', async () => {
    const t = teklifEkle();
    await ayar('logo.satis-teklifi-gonderimi', false);
    try {
      assert.deepEqual(await tur(ortami()), { tur: 'bos' });
      assert.equal(kaynak.teklifler.has(t.id), false, 'teklif gönderilmeyecek işaretlendi');
    } finally {
      await ayar('logo.satis-teklifi-gonderimi', true);
    }
    assert.deepEqual(await tur(ortami()), { tur: 'bos' });
    assert.equal(kopru.istekler.length, 0);
  });

  test('LGT-7 kabul: teklif niyetle, satış müşterisi denetiminden sonra açılır; satırlar teklif kaydından okunup bağlanır; sonra sipariş tekliften açılır', async () => {
    const t = teklifEkle();
    const bellek = yeniSurecBellegi();
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-teklifi-niyet', no: t.id });
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-teklifi', no: t.id, sonuc: 'gonderildi' });
    const logo = kopru.satisTeklifleri.get(t.no)!;
    assert.deepEqual(kopru.istekler.map((i) => `${i.yontem} ${i.yol}`), [
      'GET /api/SalesOffer/customer/M-DENEME-01', 'POST /api/SalesOffer/AddRich', `GET /api/SalesOffer/${logo.ref}`,
      // 4428: açılan teklifin Logo firması liste zarfından okunur (bu sahte köprüde liste ucu yok: firma bilinmez, gönderim yine tamam).
      'GET /api/SalesOffer/list',
    ]);
    assert.deepEqual(await ortam!.sahip.tek('SELECT logo_firma, logo_donem FROM logo_giden WHERE belge_turu = $1 AND belge_no = $2', ['siparisler-teklifi', t.id]),
      { logo_firma: null, logo_donem: null }, 'firma okunamazsa damga boş, gönderim yine "gonderildi"');
    const x = kaynak.teklifler.get(t.id)!;
    assert.equal(x.kayitNo, String(logo.ref));
    assert.deepEqual(x.satirRefleri?.map((r) => r.logoSatirRef), logo.satirlar.map(String));

    const sid = ++sayac;
    kaynak.siparisler.set(sid, {
      id: sid, no: 'SS-2026-001', tarih: '2026-10-13', teklifKayitNo: x.kayitNo, kayitNo: null, satirRefleri: null, hata: null,
      satirlar: [{ satirId: 901, teklifSatirRef: x.satirRefleri![0]!.logoSatirRef, miktar: '6', termin: null }],
    });
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-siparisi-niyet', no: sid });
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-siparisi', no: sid, sonuc: 'gonderildi' });
    const sip = kopru.satisSiparisleri.get('SS-2026-001')!;
    assert.equal(sip.teklifRef, logo.ref);
    assert.deepEqual(sip.govde, { number: 'SS-2026-001', date: '13.10.2026', orderStatus: 4, lines: [{ offerLineRef: logo.satirlar[0], quantity: 6 }] });
    assert.equal(kaynak.siparisler.get(sid)?.kayitNo, String(sip.ref));
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'bos' });
  });

  test('LGT-17 (4428) gönderilen teklif, tekliften sipariş ve teklifsiz sipariş giden satırına yardımcının firma ve dönemiyle yazılır', async () => {
    const satis = sahteSatisSiparisiKur(kopru);
    satis.firma = 3;
    satis.donem = 5;
    sahteDegisenlerKur(kopru).firma = 3;
    const yer = (belge: string, no: number) => ortam!.sahip.tek('SELECT logo_firma, logo_donem FROM logo_giden WHERE belge_turu = $1 AND belge_no = $2', [belge, no]);
    const t = teklifEkle();
    const bellek = yeniSurecBellegi();
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-teklifi-niyet', no: t.id });
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-teklifi', no: t.id, sonuc: 'gonderildi' });
    assert.deepEqual(await yer('siparisler-teklifi', t.id), { logo_firma: 3, logo_donem: null }, 'teklif firma tablosunda: dönemsiz');
    const x = kaynak.teklifler.get(t.id)!;
    const sid = ++sayac;
    kaynak.siparisler.set(sid, {
      id: sid, no: `SS-2026-${String(sid).padStart(3, '0')}`, tarih: '2026-10-13', teklifKayitNo: x.kayitNo, kayitNo: null, satirRefleri: null, hata: null,
      satirlar: [{ satirId: 9001, teklifSatirRef: x.satirRefleri![0]!.logoSatirRef, miktar: '6', termin: null }],
    });
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-siparisi-niyet', no: sid });
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-siparisi', no: sid, sonuc: 'gonderildi' });
    assert.deepEqual(await yer('siparisler-siparisi', sid), { logo_firma: 3, logo_donem: 5 }, 'tekliften sipariş');
    await ayar('logo.teklifsiz-satis-siparisi-gonderimi', true);
    try {
      const tid = ++sayac;
      kaynak.siparisler.set(tid, {
        id: tid, no: `SS-2026-${String(tid).padStart(3, '0')}`, tarih: '2026-10-13', teklifKayitNo: null, kayitNo: null, satirRefleri: null, hata: null,
        teklifsiz: { firmaId, paraBirimi: 'TRY', kur: null, kdvOrani: '20' },
        satirlar: [{ satirId: 9101, teklifSatirRef: null, miktar: '2', termin: null, stokKodu: 'MM-DEN-00001', hizmet: false, birim: 'adet', birimFiyat: '50' }],
      });
      assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-siparisi-niyet', no: tid });
      assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-siparisi', no: tid, sonuc: 'gonderildi' });
      assert.deepEqual(yazmalar().slice(-1), ['/api/SalesOrder/AddRich']);
      assert.deepEqual(await yer('siparisler-siparisi', tid), { logo_firma: 3, logo_donem: 5 }, 'teklifsiz sipariş');
    } finally {
      await ayar('logo.teklifsiz-satis-siparisi-gonderimi', false);
    }
  });

  test('LGT-8 (ret): cari Logo\'da satış müşterisi değilse teklif açılmaz; firma cari kodu yoksa hiç istek yok', async () => {
    const yok = teklifEkle({ firmaId: await firma('M-CRM-YOK') });
    const bellek = yeniSurecBellegi();
    await tur(ortami(bellek));
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-teklifi', no: yok.id, sonuc: 'reddedildi' });
    assert.deepEqual(yazmalar(), []);
    assert.match(kaynak.teklifler.get(yok.id)?.hata ?? '', /M-CRM-YOK Logo'da satış müşterisi \(CRM\) olarak tanımlı değil/);
    kaynak.teklifler.delete(yok.id);
    const kodsuz = teklifEkle({ firmaId: null });
    const once = kopru.istekler.length;
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-teklifi', no: kodsuz.id, sonuc: 'reddedildi' });
    assert.equal(kopru.istekler.length, once);
    assert.equal(kaynak.teklifler.get(kodsuz.id)?.hata, 'Firmanın Logo cari kodu yok.');
  });

  test('LGT-12 (3391-2 a) firma kartında seçilmiş CRM kodu teklifle gider; Logo\'da bağ kalkmışsa ya da yardımcı desteklemiyorsa teklif açılmaz', async () => {
    const id = await firma('M-CRM-SEC');
    kopru.satisMusterileri.add('M-CRM-SEC');
    kopru.crmKodlari.set('M-CRM-SEC', ['ORN-CRM-1', 'ORN-CRM-2']);
    await vt().sorgu('UPDATE musteri_tedarikci_firma SET logo_crm_kodu = $2 WHERE id = $1', [id, 'ORN-CRM-2']);
    const t = teklifEkle({ firmaId: id });
    const bellek = yeniSurecBellegi();
    await tur(ortami(bellek));
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-teklifi', no: t.id, sonuc: 'gonderildi' });
    const govde = kopru.istekler.find((i) => i.yol === '/api/SalesOffer/AddRich')?.govde as Record<string, unknown>;
    assert.equal(govde['salesCustomerCode'], 'ORN-CRM-2');
    assert.equal(govde['arpCode'], 'M-CRM-SEC');
    kaynak.teklifler.delete(t.id);

    kopru.crmKodlari.set('M-CRM-SEC', ['ORN-CRM-1']);
    const kalkti = teklifEkle({ firmaId: id });
    const once = yazmalar().length;
    const b2 = yeniSurecBellegi();
    await tur(ortami(b2));
    assert.deepEqual(await tur(ortami(b2)), { tur: 'siparisler-teklifi', no: kalkti.id, sonuc: 'reddedildi' });
    assert.equal(yazmalar().length, once, 'bağ kalkınca AddRich yok');
    assert.match(kaynak.teklifler.get(kalkti.id)?.hata ?? '', /ORN-CRM-2 Logo'da artık cari M-CRM-SEC ile bağlı değil; firma kartında yeniden seçin/);
    kaynak.teklifler.delete(kalkti.id);

    kopru.crmKodlari.set('M-CRM-SEC', ['ORN-CRM-1', 'ORN-CRM-2']);
    kopru.crmSecimi = false;
    const eski = teklifEkle({ firmaId: id });
    const b3 = yeniSurecBellegi();
    await tur(ortami(b3));
    assert.deepEqual(await tur(ortami(b3)), { tur: 'siparisler-teklifi', no: eski.id, sonuc: 'reddedildi' });
    assert.equal(yazmalar().length, once, 'eski yardımcıya seçili kodla teklif gitmez');
    assert.match(kaynak.teklifler.get(eski.id)?.hata ?? '', /yardımcısı seçimi desteklemiyor/);
    kaynak.teklifler.delete(eski.id);

    await vt().sorgu('UPDATE musteri_tedarikci_firma SET logo_crm_kodu = NULL WHERE id = $1', [id]);
    const secimsiz = teklifEkle({ firmaId: id });
    const b4 = yeniSurecBellegi();
    await tur(ortami(b4));
    assert.deepEqual(await tur(ortami(b4)), { tur: 'siparisler-teklifi', no: secimsiz.id, sonuc: 'gonderildi' });
    const son = kopru.istekler.filter((i) => i.yol === '/api/SalesOffer/AddRich').at(-1)?.govde as Record<string, unknown>;
    assert.equal('salesCustomerCode' in son, false, 'seçim yoksa alan gitmez');
  });

  test('LGT-9 kalkan (ret): cevap kaybolursa teklif yeniden açılmaz; 5 dk sonra "Logo\'da kontrol edin", yeni süreçte de', async () => {
    const t = teklifEkle();
    kopru.senaryo = 'cevap-kayboldu';
    const bellek = yeniSurecBellegi();
    await tur(ortami(bellek));
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-teklifi', no: t.id, sonuc: 'belirsiz' });
    kopru.senaryo = 'basari';
    simdi += 60_000;
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'bos' });
    simdi += BELIRSIZ_BEKLEME_MS;
    assert.deepEqual(await tur(ortami(bellek)), { tur: 'siparisler-teklifi', no: t.id, sonuc: 'reddedildi' });
    simdi += 3600_000;
    assert.deepEqual(await tur(ortami(yeniSurecBellegi())), { tur: 'bos' }, 'durur; yeni süreçte de açılmaz (3313)');
    assert.equal(kopru.satisTeklifAcilan.get(t.no), 1, 'Logo\'da tek teklif');
    assert.match(kaynak.teklifler.get(t.id)?.hata ?? '', /Logo'da kontrol edin/);
  });

  test('LGT-10 (ret): teklifi Logo\'da olmayan sipariş istek atmadan "hata"; Logo reddi metniyle yazılır', async () => {
    const sid = ++sayac;
    kaynak.siparisler.set(sid, {
      id: sid, no: 'SS-2026-002', tarih: '2026-10-13', teklifKayitNo: null, kayitNo: null, satirRefleri: null, hata: null,
      satirlar: [{ satirId: 911, teklifSatirRef: null, miktar: '1', termin: null }],
    });
    assert.deepEqual(await tur(ortami()), { tur: 'siparisler-siparisi', no: sid, sonuc: 'reddedildi' });
    assert.equal(kopru.istekler.length, 0);
    assert.equal(kaynak.siparisler.get(sid)?.hata, 'Siparişin teklifi Logo\'da yok.');
  });

  test('LGT-14 (4153) kaynak Siparişler: teklif anahtarı kapalıyken bekleyen ve hatalı teklif sırası "gonderilmeyecek" olur; açılınca gitmez', async () => {
    const siparislerKaynagi: SatisKaynagi = {
      teklifGidecekler: logoyaGidecekSatisTeklifleri, teklifSonucu: satisTeklifiLogoSonucu, teklifGonderilmeyecek: satisTeklifiLogoyaGonderilmeyecek,
      siparisGidecekler: logoyaGidecekSatisSiparisleri, siparisSonucu: satisSiparisiLogoSonucu,
    };
    const sahip = ortam!.sahip;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('LGT-GMY-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT 'lgt-gmy-1', 'mamul', 'LGT-GMY-', 1, 'aktif', $1, id, id FROM kisi ORDER BY id LIMIT 1 RETURNING no`,
      [JSON.stringify({ id: 'lgt-gmy-1', com: { ad: 'Deneme mamul', birim: 'adet' } })],
    ))!.no;
    await sahip.sorgu("INSERT INTO logo_malzeme_karti (logical_ref, kod, aktif, son_okuma) VALUES (889101, 'LGT-GMY-00001', true, now())");
    let t = await tamam<{ id: number; no: string; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
      firmaId, baslik: 'Logo teklif kapalı denemesi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: kart, tanim: 'Deneme parça', miktar: '2' }],
    });
    t = await tamam(`/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '40' }], iskontoOrani: '0' });
    const sira = (await sahip.tek<{ id: number }>("SELECT id FROM siparisler_logo_gonderim WHERE tur = 'teklif' AND teklif_id = $1", [t.id]))!.id;
    await sahip.sorgu("UPDATE siparisler_logo_gonderim SET durum = 'hata', hata = 'ORN önceki hata' WHERE id = $1", [sira]);
    const o = { ...ortami(), kaynak: siparislerKaynagi };
    const istekOnce = kopru.istekler.length;
    await ayar('logo.satis-teklifi-gonderimi', false);
    try {
      assert.deepEqual(await satisTuru(vt(), o), { tur: 'bos' });
    } finally {
      await ayar('logo.satis-teklifi-gonderimi', true);
    }
    assert.deepEqual(await sahip.tek('SELECT durum, hata FROM siparisler_logo_gonderim WHERE id = $1', [sira]), { durum: 'gonderilmeyecek', hata: null });
    assert.deepEqual(await satisTuru(vt(), o), { tur: 'bos' }, 'anahtar açılınca işaretli sıra gitmez');
    assert.equal(kopru.istekler.length, istekOnce, 'köprüye istek yok');
  });

  test('LGT-11 kaynak Siparişler: verilen teklif sürümü Logo\'ya gider, sonucu Siparişler sırasına yazılır; Portal sırasındaki teklif gitmez', async () => {
    const siparislerKaynagi: SatisKaynagi = {
      teklifGidecekler: logoyaGidecekSatisTeklifleri, teklifSonucu: satisTeklifiLogoSonucu, teklifGonderilmeyecek: satisTeklifiLogoyaGonderilmeyecek,
      siparisGidecekler: logoyaGidecekSatisSiparisleri, siparisSonucu: satisSiparisiLogoSonucu,
    };
    const sahip = ortam!.sahip;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('LGT-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT 'lgt-dnm-1', 'mamul', 'LGT-DNM-', 1, 'aktif', $1, id, id FROM kisi ORDER BY id LIMIT 1 RETURNING no`,
      [JSON.stringify({ id: 'lgt-dnm-1', com: { ad: 'Deneme mamul', birim: 'adet' } })],
    ))!.no;
    const portal = (await sahip.tek<{ id: number }>(
      "INSERT INTO portal_logo_gonderim (tur, belge_yol, teklif_surumu) VALUES ('teklif', 'requests/lgt-deneme', 1) RETURNING id",
    ))!.id;
    let t = await tamam<{ id: number; no: string; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
      firmaId, baslik: 'Logo satış denemesi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: kart, tanim: 'Deneme parça', miktar: '3' }],
    });
    t = await tamam(`/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '50' }], iskontoOrani: '0' });
    const sira = (await sahip.tek<{ id: number }>("SELECT id FROM siparisler_logo_gonderim WHERE tur = 'teklif' AND teklif_id = $1", [t.id]))!.id;

    const o = { ...ortami(), kaynak: siparislerKaynagi };
    // 3313 T6: satırdaki kart Logo'da bilinmiyorken teklif gitmez, deneme sayılmaz; neden Siparişler sırasına bir kez yazılır.
    const istekOnce = kopru.istekler.length;
    assert.deepEqual(await satisTuru(vt(), o), { tur: 'bos' });
    assert.deepEqual(await satisTuru(vt(), o), { tur: 'bos' });
    assert.equal(kopru.istekler.length, istekOnce, 'köprüye istek yok');
    const bekleyen = await sahip.tek<{ durum: string; hata: string }>('SELECT durum, hata FROM siparisler_logo_gonderim WHERE id = $1', [sira]);
    assert.equal(bekleyen?.durum, 'hata');
    assert.match(bekleyen?.hata ?? '', /^Kart bekliyor: LGT-DNM-00001\./);
    assert.equal(await sahip.tek("SELECT 1 FROM logo_giden WHERE belge_turu = 'siparisler-teklifi' AND belge_no = $1", [sira]), null, 'deneme izi yok');
    // 3374 T2: giden satırı olmayan, yalnız kart bekleyen teklifin rozeti "Kart bekliyor" der (iz sırada kart beklemesinden de aranır).
    assert.deepEqual((await belgeRozetleri(vt(), 'teklif', [t.id], new Date(simdi))).durumlar.map((d) => d.durum), ['kart-bekliyor']);
    // 4947 madde 23 a: giden satırı olmayan bekleyen belge de yalnız düzeltebilene görünür.
    const gitmeyen = async (islem: Islem) => (await vt().tx((db) => gitmeyenBelgeler(db, new Date(simdi), [islem]))).belgeler.filter((b) => b.belge === 'siparisler-teklifi' && b.no === sira).map((b) => [b.belge, b.no, b.durum, b.neden, b.eksikKartlar.map((k) => k.kod)]);
    assert.deepEqual(await gitmeyen('siparisler.yaz'), [['siparisler-teklifi', sira, 'kart-bekliyor', null, ['LGT-DNM-00001']]]);
    assert.deepEqual(await gitmeyen('satin-alma.yaz'), []);
    // Kart Logo'ya gidince (burada okunmuş kopyada görünür) teklif kendiliğinden gider.
    await sahip.sorgu("INSERT INTO logo_malzeme_karti (logical_ref, kod, aktif, son_okuma) VALUES (889001, 'LGT-DNM-00001', true, now())");
    assert.deepEqual(await satisTuru(vt(), o), { tur: 'siparisler-teklifi-niyet', no: sira });
    const sonuc = await satisTuru(vt(), o);
    assert.deepEqual(sonuc, { tur: 'siparisler-teklifi', no: sira, sonuc: 'gonderildi' });
    const logo = kopru.satisTeklifleri.get(t.no)!;
    const yazilan = await sahip.tek<{ durum: string; logo_kayit_no: string; satir_refleri: Record<string, string> }>(
      'SELECT durum, logo_kayit_no, satir_refleri FROM siparisler_logo_gonderim WHERE id = $1', [sira]);
    assert.deepEqual(yazilan, { durum: 'gonderildi', logo_kayit_no: String(logo.ref), satir_refleri: { [String(t.satirlar[0]!.id)]: String(logo.satirlar[0]) } });
    assert.deepEqual(await satisTuru(vt(), o), { tur: 'bos' });
    assert.equal(yazmalar().length, 1);
    assert.deepEqual(await sahip.tek('SELECT durum FROM portal_logo_gonderim WHERE id = $1', [portal]), { durum: 'bekliyor' });
  });

  test('LGT-15 (4153) kaynak Siparişler: teklif anahtarı kapalıyken Logo\'da açılmış olabilecek teklif işaretlenmez, giden satırı kalır; işaretlenenin satırı silinir, geç gelen hata işareti bozmaz', async () => {
    const siparislerKaynagi: SatisKaynagi = {
      teklifGidecekler: logoyaGidecekSatisTeklifleri, teklifSonucu: satisTeklifiLogoSonucu, teklifGonderilmeyecek: satisTeklifiLogoyaGonderilmeyecek,
      siparisGidecekler: logoyaGidecekSatisSiparisleri, siparisSonucu: satisSiparisiLogoSonucu,
    };
    const sahip = ortam!.sahip;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('LGT-NYT-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT 'lgt-nyt-1', 'mamul', 'LGT-NYT-', 1, 'aktif', $1, id, id FROM kisi ORDER BY id LIMIT 1 RETURNING no`,
      [JSON.stringify({ id: 'lgt-nyt-1', com: { ad: 'Deneme mamul', birim: 'adet' } })],
    ))!.no;
    await sahip.sorgu("INSERT INTO logo_malzeme_karti (logical_ref, kod, aktif, son_okuma) VALUES (889102, 'LGT-NYT-00001', true, now())");
    const teklifSirasi = async (baslik: string): Promise<number> => {
      let t = await tamam<{ id: number; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
        firmaId, baslik, istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: kart, tanim: 'Deneme parça', miktar: '1' }],
      });
      t = await tamam(`/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '30' }], iskontoOrani: '0' });
      return (await sahip.tek<{ id: number }>("SELECT id FROM siparisler_logo_gonderim WHERE tur = 'teklif' AND teklif_id = $1", [t.id]))!.id;
    };
    const duz = await teklifSirasi('ORN düz');
    const niyetli = await teklifSirasi('ORN niyetli');
    const belirsiz = await teklifSirasi('ORN belirsiz');
    const kayitli = await teklifSirasi('ORN kayıtlı');
    const bellekNiyetli = await teklifSirasi('ORN bellekte niyet');
    const bellekIstekli = await teklifSirasi('ORN bellekte istek');
    // Önceki testlerin sahte kaynağı aynı numarayla giden satırı bırakmış olabilir.
    await sahip.sorgu("DELETE FROM logo_giden WHERE belge_turu = 'siparisler-teklifi' AND belge_no = ANY($1::int[])",
      [[duz, niyetli, belirsiz, kayitli, bellekNiyetli, bellekIstekli]]);
    const giden = (no: number, sutunlar: string, degerler: string) =>
      sahip.sorgu(`INSERT INTO logo_giden (belge_turu, belge_no, ${sutunlar}) VALUES ('siparisler-teklifi', $1, ${degerler})`, [no]);
    await giden(duz, 'son_deneme, son_sonuc, son_hata', "now(), 'ulasilamadi', 'ORN bağlantı yok'");
    await giden(niyetli, 'niyet_zamani', 'now()');
    await giden(belirsiz, 'son_deneme, son_sonuc, son_hata', "now(), 'belirsiz', 'ORN zaman aşımı'");
    await giden(kayitli, 'son_deneme, son_sonuc, logo_kayit_no', "now(), 'gonderildi', 'ORN-77'");
    const bellek = yeniSurecBellegi();
    bellek.niyetler.set(bellekNiyetli, simdi);
    bellek.acmaIstekleri.set(bellekIstekli, new Date(simdi));
    const o = { ...ortami(bellek), kaynak: siparislerKaynagi };
    const istekOnce = kopru.istekler.length;
    await ayar('logo.satis-teklifi-gonderimi', false);
    try {
      assert.deepEqual(await satisTuru(vt(), o), { tur: 'bos' });
    } finally {
      await ayar('logo.satis-teklifi-gonderimi', true);
    }
    assert.equal(kopru.istekler.length, istekOnce, 'köprüye istek yok');
    const durum = async (id: number) => (await sahip.tek<{ durum: string }>('SELECT durum FROM siparisler_logo_gonderim WHERE id = $1', [id]))?.durum;
    assert.equal(await durum(duz), 'gonderilmeyecek');
    for (const [ad, id] of Object.entries({ niyetli, belirsiz, kayitli, bellekNiyetli, bellekIstekli })) assert.equal(await durum(id), 'bekliyor', `${ad} işaretlenmez`);
    const satirlar = (await sahip.sorgu<{ belge_no: number }>(
      "SELECT belge_no FROM logo_giden WHERE belge_turu = 'siparisler-teklifi' AND belge_no = ANY($1::int[]) ORDER BY belge_no", [[duz, niyetli, belirsiz, kayitli]],
    )).map((r) => r.belge_no);
    assert.deepEqual(satirlar, [niyetli, belirsiz, kayitli], 'işaretlenenin giden satırı silinir, ötekiler kalır');
    // Silme sorgusu da kendi kalkanını taşır: Logo'da açılmış olabilecek satırı doğrudan istense de silmez.
    await gidenSatirlariniBirak(vt(), 'siparisler-teklifi', [niyetli, belirsiz, kayitli]);
    assert.equal((await sahip.sorgu("SELECT 1 FROM logo_giden WHERE belge_turu = 'siparisler-teklifi' AND belge_no = ANY($1::int[])", [[niyetli, belirsiz, kayitli]])).length, 3);
    // Geç gelen sonuç (başka turdan) işaretli sırayı "hata"ya çevirmez.
    await satisTeklifiLogoSonucu(vt(), duz, { hata: 'ORN geç hata' });
    assert.deepEqual(await sahip.tek('SELECT durum, hata FROM siparisler_logo_gonderim WHERE id = $1', [duz]), { durum: 'gonderilmeyecek', hata: null });
    // Sonraki testlerin kuyruğuna kalmasın.
    const kalanlar = [niyetli, belirsiz, kayitli, bellekNiyetli, bellekIstekli];
    await sahip.sorgu("DELETE FROM logo_giden WHERE belge_turu = 'siparisler-teklifi' AND belge_no = ANY($1::int[])", [kalanlar]);
    await sahip.sorgu("UPDATE siparisler_logo_gonderim SET durum = 'gonderilmeyecek' WHERE id = ANY($1::int[])", [kalanlar]);
  });
  test('LGT-16 (4153) kaynak Siparişler: teklifi gönderilmeyecek onaylı sipariş, teklifsiz anahtarı kapalıyken bekler ve nedeni rozetinde; açılınca SalesOrder/AddRich ile teklif bağı olmadan açılır', async () => {
    const siparislerKaynagi: SatisKaynagi = {
      teklifGidecekler: logoyaGidecekSatisTeklifleri, teklifSonucu: satisTeklifiLogoSonucu, teklifGonderilmeyecek: satisTeklifiLogoyaGonderilmeyecek,
      siparisGidecekler: logoyaGidecekSatisSiparisleri, siparisSonucu: satisSiparisiLogoSonucu,
    };
    const sahip = ortam!.sahip;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('LGT-TKS-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT 'lgt-tks-1', 'mamul', 'LGT-TKS-', 1, 'aktif', $1, id, id FROM kisi ORDER BY id LIMIT 1 RETURNING no`,
      [JSON.stringify({ id: 'lgt-tks-1', com: { ad: 'Deneme mamul', birim: 'adet' } })],
    ))!.no;
    await sahip.sorgu("INSERT INTO logo_malzeme_karti (logical_ref, kod, aktif, son_okuma) VALUES (889103, 'LGT-TKS-00001', true, now())");
    const getir = async (siparisId: number) => (await app.inject({ method: 'GET', url: `/api/siparisler/${siparisId}`, headers: { cookie: cerez } })).json<SiparisAyrintisi>();
    const onayliSiparis = async (msn: string): Promise<{ teklifId: number; siparisId: number; no: string }> => {
      let t = await tamam<{ id: number; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
        firmaId, baslik: 'ORN teklifsiz', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: kart, tanim: 'Deneme parça', miktar: '3' }],
      });
      t = await tamam(`/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '40' }], iskontoOrani: '0' });
      t = await tamam(`/siparisler/teklifler/${t.id}/kabul`, { surum: t.surum, surumNo: 1 });
      const d = await tamam<SiparisDonusumCevabi>(`/siparisler/teklifler/${t.id}/siparise-donustur`, {
        surum: t.surum, siparisTarihi: '2026-10-19', termin: '2026-11-20', kdvOrani: '10', musteriSiparisNo: msn,
      });
      const s = await tamam<SiparisAyrintisi>(`/siparisler/${d.siparisId}/onayla`, { surum: (await getir(d.siparisId)).surum });
      return { teklifId: t.id, siparisId: d.siparisId, no: s.no };
    };
    const a = await onayliSiparis('ORN-MSN-A');
    const siparisSirasi = async (siparisId: number) =>
      (await sahip.tek<{ id: number; durum: string; hata: string | null }>("SELECT id, durum, hata FROM siparisler_logo_gonderim WHERE tur = 'siparis' AND siparis_id = $1", [siparisId]))!;
    const o = { ...ortami(), kaynak: siparislerKaynagi };
    const istekOnce = kopru.istekler.length;
    await ayar('logo.satis-teklifi-gonderimi', false);
    try {
      assert.deepEqual(await satisTuru(vt(), o), { tur: 'bos' });
      assert.equal(kopru.istekler.length, istekOnce, 'anahtar kapalıyken istek yok');
      assert.deepEqual(await siparisSirasi(a.siparisId), { id: (await siparisSirasi(a.siparisId)).id, durum: 'hata', hata: TEKLIFSIZ_SIPARIS_KAPALI });
      assert.deepEqual((await belgeRozetleri(vt(), 'teklif', [a.teklifId], new Date(simdi))).durumlar.map((d) => [d.durum, d.neden]),
        [['gonderilmeyecek', TEKLIF_GONDERILMEYECEK_NEDENI]]);
      assert.deepEqual((await belgeRozetleri(vt(), 'satis-siparisi', [a.siparisId], new Date(simdi))).durumlar.map((d) => [d.durum, d.neden]),
        [['sirada', TEKLIFSIZ_SIPARIS_KAPALI]]);

      await ayar('logo.teklifsiz-satis-siparisi-gonderimi', true);
      const sira = (await siparisSirasi(a.siparisId)).id;
      assert.deepEqual(await satisTuru(vt(), o), { tur: 'siparisler-siparisi-niyet', no: sira });
      assert.deepEqual(await satisTuru(vt(), o), { tur: 'siparisler-siparisi', no: sira, sonuc: 'gonderildi' });
      assert.deepEqual(yazmalar().slice(-1), ['/api/SalesOrder/AddRich']);
      assert.ok(!yazmalar().some((y) => y.includes('/toOrder') || y === '/api/SalesOffer/AddRich'), 'teklif ve tekliften sipariş gitmez');
      const logo = kopru.satisSiparisleri.get(a.no)!;
      assert.equal(logo.teklifRef, null);
      const { note: not, ...govde } = logo.govde as Record<string, unknown>;
      assert.match(String(not), /teklifinden/u, 'sipariş açıklaması not olarak');
      assert.deepEqual(govde, {
        number: a.no, date: '19.10.2026', arpCode: 'M-DENEME-01', orderStatus: 4, customerOrderNo: 'ORN-MSN-A',
        lines: [{ type: 0, masterCode: 'LGT-TKS-00001', quantity: 3, price: 40, unitCode: 'ADET', vatRate: 10 }],
      });
      assert.deepEqual(await sahip.tek('SELECT durum, logo_kayit_no FROM siparisler_logo_gonderim WHERE id = $1', [sira]), { durum: 'gonderildi', logo_kayit_no: String(logo.ref) });
      assert.deepEqual((await belgeRozetleri(vt(), 'satis-siparisi', [a.siparisId], new Date(simdi))).durumlar.map((d) => d.durum), ['logoda']);

      // Eski yardımcı ucu tanımaz: sipariş açılmaz, "yardımcı eski" nedeni yazılır.
      const b = await onayliSiparis('ORN-MSN-B');
      kopru.teklifsizUcuYok = true;
      const siraB = (await siparisSirasi(b.siparisId)).id;
      assert.deepEqual(await satisTuru(vt(), o), { tur: 'siparisler-siparisi-niyet', no: siraB });
      assert.deepEqual(await satisTuru(vt(), o), { tur: 'siparisler-siparisi', no: siraB, sonuc: 'reddedildi' });
      assert.deepEqual(await siparisSirasi(b.siparisId), { id: siraB, durum: 'hata', hata: ESKI_YARDIMCI_ILETISI });
      assert.equal(kopru.satisSiparisleri.has(b.no), false);
    } finally {
      await ayar('logo.satis-teklifi-gonderimi', true);
      await ayar('logo.teklifsiz-satis-siparisi-gonderimi', false);
    }
  });

  test('LGT-18 (4612 D4 Test bulgu 1) kalemi başka projede olan sipariş Logo\'ya başlık projesinin koduyla gider', async () => {
    const siparislerKaynagi: SatisKaynagi = {
      teklifGidecekler: logoyaGidecekSatisTeklifleri, teklifSonucu: satisTeklifiLogoSonucu, teklifGonderilmeyecek: satisTeklifiLogoyaGonderilmeyecek,
      siparisGidecekler: logoyaGidecekSatisSiparisleri, siparisSonucu: satisSiparisiLogoSonucu,
    };
    const sahip = ortam!.sahip;
    const kart = (await sahip.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'lgt-tks-1'"))!.no;
    let t = await tamam<{ id: number; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
      firmaId, baslik: 'ORN baslik projesi', istenenTarih: null, aciklama: null,
      satirlar: [{ malzemeNo: kart, tanim: 'Deneme parça', miktar: '2' }, { malzemeNo: kart, tanim: 'Deneme parça', miktar: '3', ayriProje: true }],
    });
    t = await tamam(`/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, fiyatlar: t.satirlar.map((x) => ({ satirId: x.id, birimFiyat: '40' })), iskontoOrani: '0' });
    t = await tamam(`/siparisler/teklifler/${t.id}/kabul`, { surum: t.surum, surumNo: 1 });
    const d = await tamam<SiparisDonusumCevabi>(`/siparisler/teklifler/${t.id}/siparise-donustur`, {
      surum: t.surum, siparisTarihi: '2026-10-19', termin: '2026-11-20', kdvOrani: '10', musteriSiparisNo: 'ORN-MSN-PRJ',
    });
    let s = (await app.inject({ method: 'GET', url: `/api/siparisler/${d.siparisId}`, headers: { cookie: cerez } })).json<SiparisAyrintisi>();
    const baslik = s.proje!;
    const kalemProjesi = s.satirlar[1]!.proje!;
    assert.notEqual(kalemProjesi.id, baslik.id, 'senaryo: kalem ayrı projede');
    await vt().sorgu(`INSERT INTO logo_giden (belge_turu, belge_no, deneme_sayisi, son_deneme, son_sonuc, logo_kayit_no)
      SELECT 'proje', x, 1, now(), 'gonderildi', (7100 + x)::text FROM unnest($1::int[]) AS x`, [[baslik.id, kalemProjesi.id]]);
    await ayar('logo.satis-teklifi-gonderimi', false);
    await ayar('logo.teklifsiz-satis-siparisi-gonderimi', true);
    await ayar('logo.proje-gonderimi', true);
    try {
      s = await tamam<SiparisAyrintisi>(`/siparisler/${s.id}/onayla`, { surum: s.surum });
      const o = { ...ortami(), kaynak: siparislerKaynagi };
      const sira = (await sahip.tek<{ id: number }>("SELECT id FROM siparisler_logo_gonderim WHERE tur = 'siparis' AND siparis_id = $1", [s.id]))!.id;
      assert.deepEqual(await satisTuru(vt(), o), { tur: 'siparisler-siparisi-niyet', no: sira });
      assert.deepEqual(await satisTuru(vt(), o), { tur: 'siparisler-siparisi', no: sira, sonuc: 'gonderildi' });
      assert.equal((kopru.satisSiparisleri.get(s.no)!.govde as Record<string, unknown>)['projectCode'], baslik.kod);
    } finally {
      await ayar('logo.proje-gonderimi', false);
      await ayar('logo.satis-teklifi-gonderimi', true);
      await ayar('logo.teklifsiz-satis-siparisi-gonderimi', false);
      await vt().sorgu("DELETE FROM logo_giden WHERE belge_turu = 'proje'");
    }
  });
});
