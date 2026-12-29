import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { DEGISIKLIK_YONETIMI_ISLEMLERI } from '#paylasilan/islemler/degisiklik-yonetimi.ts';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { kisitIhlali } from '#cekirdek/db.ts';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { OrnekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { isiBirKezCalistir, modulIsleriniKesfet } from '#cekirdek/zamanlayici.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { PpapAdayCevabi, PpapDosyaCevabi, PpapIcerikCevabi, PpapListeCevabi, PpapMusteriCevabi, PpapPaketCevabi, PpapPaketListesiCevabi } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { ornekMalzemeNo } from '../../malzemeler/disari.ts';
import { emirNolari } from '../../uretim-emirleri/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { pfmeaKaynagiCozucusuKaydet, resimMerkezdenEkle } from '../studyo.ts';
import {
  PPAP_ILETILER, aitOlmayanVar, aletKalibrasyonu, halkadan, sarfAyir, hazirlik, msadan, ogeDurumu, ogeGeregi, ogeKaynagi, ogeYazmaReddi, pfmeadan, ppapEkKaydi, ppapPaketEkKaydi, pswden, resimden,
  secimReddi, yazmaReddi, paketEksikSayisi, pswGeriGecisiMi, kararNotuGerekir,
} from './kurallar.ts';
import { parcaninSonPpapDosyasi, ppapDegisiklikCozucusuKaydet, ppapPfmeaCozucusuKaydet, ppapProsesCozucusuKaydet } from './servis.ts';
import { malKabulAlaniCiz } from '../../../test-ortak.ts';

// PPAP dosyası (3975-1): seviye öğenin gereğini belirler, durum kaynağından okunur, elle işaret yalnız kaynağı olmayan öğeyi kapatır.
const PAROLA = 'dogru-parola-1';

describe('PPAP kuralları (saf)', () => {
  test('PPAP-1 seviye gereği: seviye 1 yalnız PSW ve görünüş raporu, seviye 3 tam veri, seviye 5 hepsi saklanır, seviye 4 müşteri', () => {
    const gonderilen = (seviye: number) => Array.from({ length: 18 }, (_, i) => i + 1).filter((o) => ogeGeregi(o, seviye, null) === 'gonder');
    assert.deepEqual(gonderilen(1), [13, 18]);
    assert.deepEqual(gonderilen(2), [1, 2, 9, 10, 12, 13, 14, 18]);
    assert.deepEqual(gonderilen(3), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 17, 18]);
    assert.deepEqual(gonderilen(5), []);
    assert.deepEqual([ogeGeregi(7, 4, null), ogeGeregi(7, 4, 'gonder'), ogeGeregi(7, 4, 'sakla'), ogeGeregi(18, 4, null)], ['musteri', 'gonder', 'sakla', 'gonder']);
    assert.deepEqual([ogeGeregi(15, 3, null), ogeGeregi(16, 3, null), ogeGeregi(7, 3, 'sakla')], ['sakla', 'sakla', 'gonder'], 'müşteri gereği yalnız seviye 4te');
  });
  test('PPAP-2 kaynaklı öğe kaynaktan okunur, elle tamam kaynağı ezmez; elle gerekmez her öğede; kaynağı yoksa elle işaret', () => {
    const eksik = { durum: 'eksik' as const, ozet: 'ORN', yol: '/x' };
    assert.equal(ogeDurumu('msa', eksik, 'tamam').sonuc.durum, 'eksik');
    assert.deepEqual(ogeDurumu('msa', eksik, 'gerekmez').sonuc, { durum: 'gerekmez', ozet: 'ORN', yol: '/x' });
    assert.deepEqual(ogeDurumu('elle', null, null), { kaynak: 'elle', sonuc: { durum: null, ozet: null, yol: null } });
    assert.equal(ogeDurumu('elle', null, 'tamam').sonuc.durum, 'tamam');
    const yok = halkadan({ durum: 'kaynak-yok', ozet: null, yol: null });
    assert.deepEqual(ogeDurumu('proses', yok, 'tamam'), { kaynak: 'elle', sonuc: { durum: 'tamam', ozet: null, yol: null } });
    assert.deepEqual(['tamam', 'eksik', 'yok', 'gerekmez'].map((d) => halkadan({ durum: d, ozet: null, yol: null }).durum), ['tamam', 'eksik', 'bekliyor', 'gerekmez']);
    assert.equal(halkadan(null).durum, null, 'okuma kapalıysa bilinmez');
  });
  test('PPAP-3 MSA, resim ve PSW kaynakları', () => {
    assert.deepEqual(msadan([]), { durum: 'bekliyor', ozet: 'MSA çalışması yok', yol: null });
    assert.equal(msadan(['yeterli', 'sartli']).durum, 'tamam');
    assert.equal(msadan(['yeterli', null]).durum, 'bekliyor');
    assert.deepEqual(msadan(['yeterli', 'yetersiz', null]), { durum: 'eksik', ozet: '3 çalışma, 1 yetersiz, 1 ölçümü eksik', yol: null });
    assert.deepEqual([resimden('B', 42).durum, resimden('B', 42).ozet, resimden(null, 0).durum], ['tamam', 'Rev B, 42 balon', 'eksik']);
    assert.deepEqual(['hazirlaniyor', 'gonderildi', 'onaylandi', 'sartli', 'ret'].map((p) => pswden(p as 'ret').durum), ['bekliyor', 'bekliyor', 'tamam', 'eksik', 'eksik']);
  });
  test('PPAP-4 hazırlık yalnız gönderilecek öğeleri sayar; gerekmez sayılmaz', () => {
    assert.deepEqual(hazirlik([
      { gerek: 'gonder', durum: 'tamam' }, { gerek: 'gonder', durum: 'eksik' }, { gerek: 'gonder', durum: 'gerekmez' }, { gerek: 'gonder', durum: null },
      { gerek: 'sakla', durum: 'tamam' }, { gerek: 'musteri', durum: 'tamam' },
    ]), { gonderilecek: 3, hazir: 1 });
  });
  test('PPAP-21 kural (4206 D2b-2a): partisiz sarf listeye girmez, sayılır', () => {
    const r = sarfAyir([{ partiId: 5, m: 'a' }, { partiId: null, m: 'b' }, { partiId: 7, m: 'c' }, { partiId: null, m: 'd' }]);
    assert.deepEqual([r.partili.map((x) => x.m), r.partisiz], [['a', 'c'], 2]);
    assert.deepEqual(sarfAyir([]), { partili: [], partisiz: 0 });
  });

  test('PPAP-19 kural (4206 D2b): balon aleti önce alet no, sonra tek alet adı/türü; birden çoksa sayım; kullanım dışı grupta sayılmaz; eşleşmezse yok', () => {
    const a = (no: string, tur: string, durum: 'gecerli' | 'yaklasan' | 'gecmis' | 'kayit-yok' | 'kullanim-disi', ad: string | null = null) => ({ no, tur, ad, durum, vade: durum === 'kayit-yok' ? null : '2027-01-10' });
    const liste = [a('K-1', 'Kumpas', 'gecerli'), a('K-2', 'Kumpas', 'yaklasan'), a('K-3', 'Kumpas', 'gecmis'), a('K-4', 'Kumpas', 'kullanim-disi'),
      a('M-1', 'Mikrometre', 'gecmis', 'ORN- iç mikrometre'), a('İ-1', 'Komparatör', 'kayit-yok')];
    assert.deepEqual(aletKalibrasyonu(' k-4 ', liste), { eslesme: 'alet', no: 'K-4', durum: 'kullanim-disi', vade: '2027-01-10' }, 'no ile kullanım dışı da kendisi');
    assert.deepEqual(aletKalibrasyonu('kumpas', liste), { eslesme: 'tur', toplam: 3, gecerli: 2 });
    assert.deepEqual(aletKalibrasyonu('ORN- İÇ MİKROMETRE', liste), { eslesme: 'alet', no: 'M-1', durum: 'gecmis', vade: '2027-01-10' }, 'ad ile tek alet');
    assert.deepEqual(aletKalibrasyonu('mikrometre', liste), { eslesme: 'alet', no: 'M-1', durum: 'gecmis', vade: '2027-01-10' }, 'türde tek alet');
    assert.deepEqual(aletKalibrasyonu('i-1', liste), { eslesme: 'alet', no: 'İ-1', durum: 'kayit-yok', vade: null }, 'Türkçe büyük harf: i -> İ');
    assert.deepEqual(aletKalibrasyonu('Tampon mastar', liste), { eslesme: 'yok' });
    assert.deepEqual(aletKalibrasyonu('Kumpas', [a('K-4', 'Kumpas', 'kullanim-disi')]), { eslesme: 'yok' }, 'yalnız kullanım dışı türde alet yok sayılır');
  });

  test('PPAP-5 elle işaret: kaynaklı öğeye tamam yazılmaz; müşteri gereği yalnız seviye 4', () => {
    assert.equal(ogeYazmaReddi(8, 3, { durum: 'tamam', musteriGeregi: null }), 'kaynakliTamam');
    assert.equal(ogeYazmaReddi(8, 3, { durum: 'gerekmez', musteriGeregi: null }), null);
    assert.equal(ogeYazmaReddi(3, 3, { durum: 'tamam', musteriGeregi: null }), null);
    assert.equal(ogeYazmaReddi(3, 3, { durum: null, musteriGeregi: 'gonder' }), 'musteriGeregiSeviye4');
    assert.equal(ogeYazmaReddi(3, 4, { durum: null, musteriGeregi: 'gonder' }), null);
    assert.equal(ogeYazmaReddi(6, 3, { durum: 'tamam', musteriGeregi: null }), 'kaynakliTamam', 'PFMEA kaynaklıdır');
    // 4206 D2c: ek öğesi (3, 4, 12, 13, 15, 17) gerekçesiz "gerekmez" olmaz; kaynaklı öğe ve ek dışı elle öğe (2) eskisi gibi.
    for (const n of [3, 4, 12, 13, 15, 17]) assert.equal(ogeYazmaReddi(n, 3, { durum: 'gerekmez', musteriGeregi: null, aciklama: ' ' }), 'gerekceZorunlu', `öğe ${String(n)}`);
    assert.equal(ogeYazmaReddi(3, 3, { durum: 'gerekmez', musteriGeregi: null, aciklama: 'ORN- gerekçe' }), null);
    assert.equal(ogeYazmaReddi(3, 3, { durum: 'tamam', musteriGeregi: null, aciklama: null }), null, 'tamam gerekçe istemez');
    assert.equal(ogeYazmaReddi(2, 3, { durum: 'gerekmez', musteriGeregi: null }), null);
    assert.equal(ogeYazmaReddi(8, 3, { durum: 'gerekmez', musteriGeregi: null }), null);
  });
  test('PPAP-12 PFMEA son yayından okunur; yayın yoksa bekliyor; okuma bağlı değilse bilinmez', () => {
    assert.equal(ogeKaynagi(6).tur, 'pfmea');
    assert.deepEqual(pfmeadan(null, 7), { durum: null, ozet: null, yol: null });
    assert.deepEqual(pfmeadan([], 7), { durum: 'bekliyor', ozet: 'Yayınlanmış PFMEA yok', yol: '/proses/pfmea?malzemeNo=7' });
    assert.deepEqual(pfmeadan([{ revizyon: 1 }, { revizyon: 3 }, { revizyon: 2 }], 7), { durum: 'tamam', ozet: 'Yayın 3', yol: '/proses/pfmea?malzemeNo=7' });
    assert.deepEqual([2, 11, 14].map((n) => ogeKaynagi(n).tur), ['elle', 'elle', 'elle']);
  });
  test('PPAP-15a seçim kuralı (4206 D1b): yalnız 7 ve 9; 7de tam bir yayın; aynı kayıt iki kez yok; ait olmayan kayıt yakalanır', () => {
    assert.deepEqual([secimReddi(8, [1]), secimReddi(7, [1, 2]), secimReddi(9, [3, 3]), secimReddi(7, [1]), secimReddi(9, [1, 2])],
      ['secimOgesiDegil', 'yayinTek', 'yinelenenSecim', null, null]);
    assert.deepEqual([aitOlmayanVar([1, 2], [1, 2]), aitOlmayanVar([1, 2], [1]), aitOlmayanVar([5], [])], [false, true, true]);
  });
  test('PPAP-13 gönderilen dosyanın içeriği yazılmaz; kapalı dosyada hiçbir şey yazılmaz', () => {
    assert.deepEqual(['hazirlaniyor', 'gonderildi', 'sartli', 'onaylandi', 'ret'].map((p) => yazmaReddi(p as 'ret')),
      [null, 'gonderildi', null, 'kapali', 'kapali']);
  });
  test('PPAP-28a kural (4206 D5): gönderim eksiği paketin donmuş öğelerinden; PSW (18), saklanan ve gerekmez sayılmaz; okunamayan içerik null; PSW ucunda yalnız geri geçiş; not şartlı ve retde', () => {
    const paket = (ogeler: unknown) => ({ bicim: 1, dosya: { ogeler } });
    assert.equal(paketEksikSayisi(paket([
      { oge: 1, gerek: 'gonder', durum: 'tamam' }, { oge: 2, gerek: 'gonder', durum: 'gerekmez' }, { oge: 3, gerek: 'sakla', durum: null },
      { oge: 18, gerek: 'gonder', durum: 'bekliyor' }, { oge: 9, gerek: 'gonder', durum: 'bekliyor' }, { oge: 10, gerek: 'gonder', durum: null },
      { oge: 11, gerek: 'gonder', durum: 'eksik' }, { oge: 4, gerek: 'musteri', durum: null },
    ])), 3);
    assert.equal(paketEksikSayisi(paket([])), 0);
    for (const bozuk of [null, {}, { dosya: null }, paket({}), paket([null]), paket([{ gerek: 'gonder' }]), { bicim: 0, eski: { x: 1 } }]) {
      assert.equal(paketEksikSayisi(bozuk), null, JSON.stringify(bozuk));
    }
    const durumlar = ['hazirlaniyor', 'gonderildi', 'onaylandi', 'sartli', 'ret'] as const;
    const izinli = durumlar.flatMap((e) => durumlar.filter((y) => pswGeriGecisiMi(e, y)).map((y) => `${e}>${y}`));
    assert.deepEqual(izinli, ['gonderildi>hazirlaniyor', 'sartli>hazirlaniyor']);
    assert.deepEqual((['onaylandi', 'sartli', 'ret'] as const).map(kararNotuGerekir), [false, true, true]);
  });
});

async function zincir(modul: string): Promise<OrnekVeriTanimi[]> {
  const hepsi = new Map((await modulOrnekVerileriniKesfet()).map((t) => [t.modul, t]));
  const secilen = new Map<string, OrnekVeriTanimi>();
  const ekle = (ad: string): void => {
    const t = hepsi.get(ad);
    if (!t || secilen.has(ad)) return;
    secilen.set(ad, t);
    t.gerekir.forEach(ekle);
  };
  ekle(modul);
  return [...secilen.values()];
}

const bosHalka = () => Promise.resolve({ halkalar: [] });

describe('PPAP dosyası (akış)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  let yonetici = '', kalite = '', yazar = '', okur = '';
  let flans = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const oku = (cerez: string | null, url: string): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'GET', url: `/api${url}`, headers: cerez === null ? {} : { cookie: cerez } });
  const yaz = (cerez: string | null, url: string, govde: unknown, kimlik: string | null = randomUUID()): Promise<LightMyRequestResponse> => app.inject({
    method: 'POST', url: `/api${url}`, payload: govde as object,
    headers: { ...(cerez === null ? {} : { cookie: cerez }), ...(kimlik === null ? {} : { [ISTEK_KIMLIGI_BASLIGI]: kimlik }) },
  });
  const ileti = (r: LightMyRequestResponse): unknown => (r.json() as { mesaj?: unknown }).mesaj;

  async function girisYap(kullaniciAdi: string, rolKodu: string | null): Promise<string> {
    const rol = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    if (rolKodu !== null) {
      await o().vt.tx(async (db) => {
        const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
        await rolAta(db, yonId, yeni, await rol(rolKodu));
        await rolAl(db, yonId, yeni, await rol('yonetici'));
      });
    }
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function ozelRol(kod: string, islemler: readonly string[]): Promise<void> {
    const id = (await o().vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [kod, `Deneme ${kod}`]))!.id;
    for (const islem of islemler) await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [id, islem]);
  }
  async function merkez<T>(yol: string, govde: unknown): Promise<T> {
    const c = await yaz(yonetici, yol, govde);
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  }
  async function resimAc(ad: string, balon: number): Promise<number> {
    const icerik = Buffer.from(`%PDF-1.4\n% ${ad}\n%%EOF\n`), ozet = createHash('sha256').update(icerik).digest('hex');
    await merkez(`/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const b = await merkez<{ id: number; surum: number; revizyonlar: { id: number }[] }>('/cizimler', { ad, tur: 'teknik-resim', ozet, dosyaAdi: `${ad}.pdf` });
    await merkez(`/cizimler/${String(b.id)}/revizyonlar/${String(b.revizyonlar[0]?.id)}/yayinla`, { surum: b.surum });
    const id = (await o().vt.tx(async (db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: b.id }))).id;
    for (let no = 1; no <= balon; no++) {
      await o().sahip.sorgu('INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [id, no, `Ø${String(no)}0`, '9.9', '10.1', yonId]);
    }
    return id;
  }
  const dosyaOku = async (cerez: string, id: number): Promise<PpapDosyaCevabi> => {
    const r = await oku(cerez, `/kalite-merkezi/ppap/${String(id)}`);
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as PpapDosyaCevabi;
  };
  const oge = (d: PpapDosyaCevabi, n: number) => d.ogeler.find((x) => x.oge === n)!;

  before(async () => {
    ortam = await testVeritabaniKur('km_ppap');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'ppap-yon', parola: PAROLA }));
    const yukle = await ornekVeriYukle(ortam.vt, await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined });
    assert.equal(yukle.durum, 'yuklendi');
    yonetici = await girisYap('ppap-yon', null);
    kalite = await girisYap('ppap-kalite', 'kalite');
    await ozelRol('ppap_yazar', ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'kalite-merkezi.yaz']);
    await ozelRol('ppap_okur', ['sayfa.kalite-merkezi', 'kalite-merkezi.oku']);
    yazar = await girisYap('ppap-yazar', 'ppap_yazar');
    okur = await girisYap('ppap-okur', 'ppap_okur');
    flans = (await o().vt.tx((db) => ornekMalzemeNo(db, 'flans')))!;
    // Kablolamanın bağladığı gerçek proses okuması yerine boş halka: proses öğeleri bilinmez (null) kalır, sayılar kararlı.
    ppapProsesCozucusuKaydet(bosHalka);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { ppapProsesCozucusuKaydet(null); ppapPfmeaCozucusuKaydet(null); ppapDegisiklikCozucusuKaydet(null); await app?.close(); await ortam?.kaldir(); });

  test('PPAP-6 dosya açılır (varsayılan seviye 3), resim ve MSA kaynaktan okunur; aynı resme ikinci açık dosya 409; okur yazamaz, oturumsuz 401', async () => {
    const resimId = await resimAc('PPAP resmi', 3);
    const adaylar = await oku(yazar, '/kalite-merkezi/ppap/adaylar');
    assert.equal(adaylar.statusCode, 200, adaylar.body);
    assert.equal((adaylar.json() as PpapAdayCevabi).resimler.find((r) => r.resimId === resimId)?.acikDosyaId, null);
    const govde = { resimId, neden: 'yeni-parca' };
    assert.equal((await yaz(okur, '/kalite-merkezi/ppap', govde)).statusCode, 403);
    assert.equal((await yaz(null, '/kalite-merkezi/ppap', govde)).statusCode, 401);
    const r = await yaz(yazar, '/kalite-merkezi/ppap', govde);
    assert.equal(r.statusCode, 200, r.body);
    const d = r.json() as PpapDosyaCevabi;
    assert.deepEqual([d.dosya.seviye, d.dosya.pswDurumu, d.dosya.kapali, d.dosya.surum, d.ogeler.length], [3, 'hazirlaniyor', false, 1, 18]);
    assert.deepEqual([oge(d, 1).kaynak, oge(d, 1).durum], ['resim', 'tamam']);
    assert.match(oge(d, 1).ozet ?? '', /3 balon$/);
    assert.deepEqual([oge(d, 8).kaynak, oge(d, 8).durum, oge(d, 8).ozet], ['msa', 'bekliyor', 'MSA çalışması yok']);
    assert.deepEqual([oge(d, 18).durum, oge(d, 3).kaynak, oge(d, 3).durum, oge(d, 15).gerek], ['bekliyor', 'elle', null, 'sakla']);
    assert.deepEqual([d.dosya.gonderilecek, d.dosya.hazir], [16, 1]);
    const ikinci = await yaz(yazar, '/kalite-merkezi/ppap', govde);
    assert.equal(ikinci.statusCode, 409, ikinci.body);
    assert.equal(ileti(ikinci), PPAP_ILETILER.acikDosyaVar);
    const liste = await oku(okur, `/kalite-merkezi/ppap?malzemeNo=${String(flans)}`);
    assert.equal(liste.statusCode, 200, liste.body);
    assert.deepEqual((liste.json() as PpapListeCevabi).dosyalar.map((x) => x.id), [d.dosya.id]);
    assert.equal((await oku(null, `/kalite-merkezi/ppap/${String(d.dosya.id)}`)).statusCode, 401);
  });

  test('PPAP-7 seviye ve öğe işareti sürümle yazılır; eski sürüm 409; kaynaklı öğeye elle tamam 400; seviye 4te müşteri gereği', async () => {
    const resimId = await resimAc('PPAP seviye', 1);
    const d0 = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'muhendislik-degisikligi', seviye: 2 })).json() as PpapDosyaCevabi;
    const id = d0.dosya.id;
    assert.equal(oge(d0, 7).gerek, 'sakla');
    // 5047: liste dosyayı açanı ve son düzenleyeni verir; dokunulmamış dosyada düzenleyen boştur.
    const iz = async () => ((await oku(okur, '/kalite-merkezi/ppap')).json() as PpapListeCevabi).dosyalar.find((x) => x.id === id)?.iz;
    const ilkIz = await iz();
    assert.ok(ilkIz?.acan.ad);
    assert.equal(ilkIz.duzenleyen, null);
    const s = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/seviye`, { seviye: 4, surum: 1 });
    assert.equal(s.statusCode, 200, s.body);
    const sonIz = await iz();
    assert.deepEqual(sonIz?.acan, ilkIz.acan);
    assert.ok(sonIz.duzenleyen?.ad);
    const d1 = s.json() as PpapDosyaCevabi;
    assert.deepEqual([d1.dosya.seviye, d1.dosya.surum, oge(d1, 7).gerek, oge(d1, 18).gerek], [4, 2, 'musteri', 'gonder']);
    assert.equal((await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/seviye`, { seviye: 3, surum: 1 })).statusCode, 409);
    const m = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/7`, { durum: null, musteriGeregi: 'gonder', aciklama: 'ORN- müşteri istedi', surum: 2 });
    assert.equal(m.statusCode, 200, m.body);
    const d2 = m.json() as PpapDosyaCevabi;
    assert.deepEqual([oge(d2, 7).gerek, oge(d2, 7).musteriGeregi, oge(d2, 7).aciklama, oge(d2, 7).guncelleyenAd, d2.dosya.surum],
      ['gonder', 'gonder', 'ORN- müşteri istedi', 'Deneme ppap-yazar', 3]);
    const k = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/8`, { durum: 'tamam', musteriGeregi: null, surum: 3 });
    assert.equal(k.statusCode, 400, k.body);
    assert.equal(ileti(k), PPAP_ILETILER.kaynakliTamam);
    const e = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/3`, { durum: 'tamam', musteriGeregi: null, surum: 3 });
    assert.equal(e.statusCode, 200, e.body);
    assert.deepEqual([oge(e.json() as PpapDosyaCevabi, 3).durum, oge(e.json() as PpapDosyaCevabi, 3).elleDurum], ['tamam', 'tamam']);
    const g = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/8`, { durum: 'gerekmez', musteriGeregi: null, surum: 4 });
    assert.equal(oge(g.json() as PpapDosyaCevabi, 8).durum, 'gerekmez');
    // İşaret kaldırılınca satır kalkar, öğe işaretsiz döner.
    const kal = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/3`, { durum: null, musteriGeregi: null, aciklama: '', surum: 5 });
    assert.equal(kal.statusCode, 200, kal.body);
    assert.deepEqual([oge(kal.json() as PpapDosyaCevabi, 3).durum, oge(kal.json() as PpapDosyaCevabi, 3).guncelleyenAd], [null, null]);
    assert.equal((await yaz(okur, `/kalite-merkezi/ppap/${String(id)}/ogeler/3`, { durum: 'tamam', musteriGeregi: null, surum: 6 })).statusCode, 403);
  });

  // 4206 D5: ileri PSW geçişleri artık komutla (gönder, müşteri kararı; PPAP-28, PPAP-29). Durumun SONUCUNU sınayan testler durumu
  // SQL ile kurar (sürüm de komutlar gibi artar); geçiş yolunun kendisi PPAP-28/29/30'da.
  const pswZorla = async (id: number, durum: string): Promise<PpapDosyaCevabi> => {
    await o().sahip.sorgu('UPDATE kalite_merkezi_ppap_dosyasi SET psw_durumu = $2, surum = surum + 1 WHERE id = $1', [id, durum]);
    return dosyaOku(okur, id);
  };

  test('PPAP-8 PSW onay yetkisinde; onaylanan dosya kapanır, değişmez; aynı resme yeni dosya açılır', async () => {
    const resimId = await resimAc('PPAP PSW', 1);
    const d0 = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const id = d0.dosya.id;
    assert.equal((await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/psw`, { durum: 'gonderildi', surum: 1 })).statusCode, 403);
    const d1 = await pswZorla(id, 'onaylandi');
    assert.deepEqual([d1.dosya.pswDurumu, d1.dosya.kapali, oge(d1, 18).durum], ['onaylandi', true, 'tamam']);
    const s = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/seviye`, { seviye: 2, surum: 2 });
    assert.equal(s.statusCode, 400, s.body);
    assert.equal(ileti(s), PPAP_ILETILER.kapali);
    const yeni = await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'proses-degisikligi' });
    assert.equal(yeni.statusCode, 200, yeni.body);
    // 3975-2: APQP sekmesine parçanın en yeni dosyası (kapalı olan değil, sonra açılan) gider.
    const son = await o().vt.tx((db) => parcaninSonPpapDosyasi(db, flans));
    assert.deepEqual(son, { id: (yeni.json() as PpapDosyaCevabi).dosya.id, revizyon: (yeni.json() as PpapDosyaCevabi).dosya.revizyon, pswDurumu: 'hazirlaniyor', sonPaket: null });
    assert.equal(await o().vt.tx((db) => parcaninSonPpapDosyasi(db, 2147483647)), null);
  });

  test('PPAP-9 proses halkaları çözücüden okunur; kaynak-yok öğe elle işarete düşer; aynı dosyaya eşzamanlı iki yazmadan biri geçer', async () => {
    ppapProsesCozucusuKaydet(async () => ({ halkalar: [
      { anahtar: 'rota', durum: 'tamam', ozet: 'ORN- Rev A, 6 operasyon', yol: '/proses/ORN' },
      { anahtar: 'kontrol', durum: 'eksik', ozet: 'ORN- 2 operasyon plansız', yol: null },
      { anahtar: 'ilk-parca', durum: 'yok', ozet: null, yol: null },
      { anahtar: 'baglama', durum: 'kaynak-yok', ozet: null, yol: null },
    ] }));
    try {
      const resimId = await resimAc('PPAP proses', 1);
      const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
      assert.deepEqual([5, 7, 9, 16].map((n) => [oge(d, n).kaynak, oge(d, n).durum]),
        [['proses', 'tamam'], ['proses', 'eksik'], ['proses', 'bekliyor'], ['elle', null]]);
      assert.equal(oge(d, 5).yol, '/proses/ORN');
      const id = d.dosya.id;
      const sonuclar = await Promise.all([3, 4].map((n) => yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/${String(n)}`, { durum: 'gerekmez', musteriGeregi: null, aciklama: 'ORN- müşteri istemiyor', surum: 1 })));
      assert.deepEqual(sonuclar.map((x) => x.statusCode).sort(), [200, 409]);
      assert.equal((await dosyaOku(okur, id)).dosya.surum, 2);
    } finally {
      ppapProsesCozucusuKaydet(bosHalka);
    }
  });

  test('PPAP-10 gönderilen dosyada seviye ve öğe 400; PSW hazırlanıyor\'a dönünce yazılır; şartlı onayda içerik yeniden yazılır', async () => {
    const resimId = await resimAc('PPAP gonderim', 1);
    const id = ((await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi).dosya.id;
    const g = await pswZorla(id, 'gonderildi');
    assert.deepEqual([g.dosya.kapali, g.dosya.surum], [false, 2]);
    const s = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/seviye`, { seviye: 2, surum: 2 });
    assert.equal(s.statusCode, 400, s.body);
    assert.equal(ileti(s), PPAP_ILETILER.gonderildi);
    const e = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/3`, { durum: 'tamam', musteriGeregi: null, surum: 2 });
    assert.equal(e.statusCode, 400, e.body);
    assert.equal(ileti(e), PPAP_ILETILER.gonderildi);
    assert.equal((await dosyaOku(okur, id)).dosya.surum, 2, 'reddedilen yazma sürümü artırmaz');
    const geri = await yaz(kalite, `/kalite-merkezi/ppap/${String(id)}/psw`, { durum: 'hazirlaniyor', surum: 2 });
    assert.equal(geri.statusCode, 200, geri.body);
    const e2 = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/3`, { durum: 'tamam', musteriGeregi: null, surum: 3 });
    assert.equal(e2.statusCode, 200, e2.body);
    assert.equal((await pswZorla(id, 'sartli')).dosya.surum, 5);
    const e3 = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/3`, { durum: 'gerekmez', musteriGeregi: null, aciklama: 'ORN- müşteri istemiyor', surum: 5 });
    assert.equal(e3.statusCode, 200, e3.body);
  });

  test('PPAP-11 PFMEA öğesi parçanın PFMEA yayınından okunur; yayın yoksa bekliyor; elle tamam 400', async () => {
    const istenen: number[] = [];
    let yayinlar: { revizyon: number }[] = [];
    ppapPfmeaCozucusuKaydet(async (_db, malzemeNo) => { istenen.push(malzemeNo); return yayinlar; });
    try {
      const resimId = await resimAc('PPAP PFMEA', 1);
      const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
      assert.deepEqual([oge(d, 6).kaynak, oge(d, 6).durum, oge(d, 6).ozet], ['pfmea', 'bekliyor', 'Yayınlanmış PFMEA yok']);
      assert.ok(istenen.every((n) => n === flans) && istenen.length > 0, 'çözücü dosyanın parçasıyla çağrılır');
      yayinlar = [{ revizyon: 1 }, { revizyon: 2 }];
      const d2 = await dosyaOku(okur, d.dosya.id);
      assert.deepEqual([oge(d2, 6).durum, oge(d2, 6).ozet, oge(d2, 6).yol], ['tamam', 'Yayın 2', `/proses/pfmea?malzemeNo=${String(flans)}`]);
      assert.equal(d2.dosya.hazir, d.dosya.hazir + 1, 'gönderilecek PFMEA hazır sayılır');
      const k = await yaz(yazar, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/6`, { durum: 'tamam', musteriGeregi: null, surum: 1 });
      assert.equal(k.statusCode, 400, k.body);
      assert.equal(ileti(k), PPAP_ILETILER.kaynakliTamam);
      // Bağ yokken PFMEA bilinmez: "bekliyor" uydurulmaz, durum boş kalır.
      ppapPfmeaCozucusuKaydet(null);
      const d3 = await dosyaOku(okur, d.dosya.id);
      assert.deepEqual([oge(d3, 6).kaynak, oge(d3, 6).durum, oge(d3, 6).ozet, oge(d3, 6).yol], ['pfmea', null, null, null], 'bağ yokken bilinmez');
    } finally {
      ppapPfmeaCozucusuKaydet(null);
    }
  });

  // 4206 D1a: öğe ayrıntısında o adımın gerçek verisi; yalnız dosyanın resmine ait kayıtlar gelir.
  test('PPAP-14 öğe içeriği: 1 balon listesi (sınıfıyla), 8 MSA çalışmaları, 14 numuneler (emir no); başka resmin kaydı gelmez; öteki öğe yok; okur okur, oku izni olmayan 403, oturumsuz 401, yok dosya 404', async () => {
    const resimId = await resimAc('PPAP icerik resmi', 2);
    const baska = await resimAc('PPAP baska resim', 1);
    const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const icerik = async (oge: number, cerez: string | null = okur) => {
      const r = await oku(cerez, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/${String(oge)}/icerik`);
      assert.equal(r.statusCode, 200, r.body);
      return (r.json() as PpapIcerikCevabi).icerik;
    };
    const balonlar = await o().sahip.sorgu<{ id: number; no: number }>('SELECT id, no FROM kalite_merkezi_balon WHERE resim_id = $1 ORDER BY no', [resimId]);
    const baskaBalon = (await o().sahip.tek<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1', [baska]))!.id;
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_karakteristik (balon_id, sinif, guncelleyen_id) VALUES ($1, 'CC', $2)", [balonlar[1]!.id, yonId]);
    const bir = await icerik(1);
    assert.equal(bir.tur, 'resim');
    if (bir.tur === 'resim') {
      assert.equal(bir.resimId, resimId);
      assert.deepEqual(bir.balonlar.map((b) => [b.no, b.nominal, b.alt, b.ust, b.sinif]), [[1, 'Ø10', '9.9', '10.1', null], [2, 'Ø20', '9.9', '10.1', 'CC']]);
    }
    assert.deepEqual(await icerik(8), { tur: 'msa', calismalar: [] });
    const olcum = [[[10.0, 10.1], [10.0, 10.1]], [[10.2, 10.2], [10.1, 10.2]]];
    for (const r of [resimId, baska]) {
      const c = await yaz(kalite, '/kalite-merkezi/msa/calismalar', { resimId: r, balonNo: 1, alet: 'ORN- kumpas', parcaSayisi: 2, tekrarSayisi: 2, operatorler: ['A', 'B'], olcumler: olcum, surum: null });
      assert.equal(c.statusCode, 200, c.body);
    }
    const sekiz = await icerik(8);
    assert.equal(sekiz.tur, 'msa');
    if (sekiz.tur === 'msa') {
      assert.deepEqual(sekiz.calismalar.map((c) => [c.balonNo, c.olcu, c.alet]), [[1, 'Ø10', 'ORN- kumpas']], 'yalnız dosyanın resmi');
      assert.equal(typeof sekiz.calismalar[0]?.yuzdeGrr, 'number');
    }
    const emir = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emri ORDER BY id LIMIT 1'))!.id;
    const numune = (balon: number[], neden: string) => o().sahip.tek<{ id: number }>(
      'INSERT INTO kalite_merkezi_numune (uretim_emri_id, op_no, balonlar, kritik, neden, parca_sayisi, isteyen_id) VALUES ($1, 10, $2, false, $3, 5, $4) RETURNING id::int AS id',
      [emir, balon, neden, yonId]);
    const n1 = (await numune([balonlar[0]!.id, balonlar[1]!.id, baskaBalon], 'ORN ilk parça'))!.id;
    await numune([baskaBalon], 'ORN başka');
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_numune_karari (numune_id, karar, kisi_id) VALUES ($1, 'onay', $2)", [n1, yonId]);
    const no = (await o().vt.tx((db) => emirNolari(db, [emir]))).get(emir) ?? null;
    const ondort = await icerik(14);
    assert.equal(ondort.tur, 'numune');
    if (ondort.tur === 'numune') {
      assert.deepEqual(ondort.numuneler.map((n) => [n.id, n.emirNo, n.opNo, n.neden, n.balonSayisi, n.parcaSayisi, n.karar]), [[n1, no, 10, 'ORN ilk parça', 2, 5, 'onay']]);
    }
    // En yeni istenen numune önce: daha eski tarihli ikinci numune listenin sonuna düşer (sıra id'den değil istenme zamanından).
    const n2 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_numune (uretim_emri_id, op_no, balonlar, kritik, neden, parca_sayisi, isteyen_id, istendi) VALUES ($1, 10, $2, false, 'ORN eski periyodik', 5, $3, now() - interval '2 days') RETURNING id::int AS id",
      [emir, [balonlar[0]!.id], yonId]))!.id;
    const sirali = await icerik(14);
    assert.deepEqual(sirali.tur === 'numune' ? sirali.numuneler.map((n) => n.id) : [], [n1, n2], 'yeni istenen önce');
    assert.deepEqual(await icerik(18), { tur: 'yok' });
    assert.equal((await oku(null, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/1/icerik`)).statusCode, 401);
    // kalite-merkezi.oku taşımayan rol (yalnız sayfa izni) içeriği okuyamaz.
    await ozelRol('ppap_okumasiz', ['sayfa.kalite-merkezi']);
    const okumasiz = await girisYap('ppap-okumasiz', 'ppap_okumasiz');
    for (const n of [1, 8, 14]) assert.equal((await oku(okumasiz, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/${String(n)}/icerik`)).statusCode, 403, `öğe ${String(n)}`);
    assert.equal((await oku(okur, '/kalite-merkezi/ppap/999999/ogeler/1/icerik')).statusCode, 404);
    assert.equal((await oku(okur, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/19/icerik`)).statusCode, 400);
  });

  test('PPAP-15 seçim (4206 D1b): 7de yayın, 9da numuneler; dosya sürümü artar; başka parçanın yayını ve başka resmin numunesi 400; iki oturum aynı sürümle: biri 200 öteki 409; okur 403, oturumsuz 401; gönderilen dosyada 400', async () => {
    const resimId = await resimAc('PPAP secim resmi', 2);
    const baska = await resimAc('PPAP secim baska', 1);
    const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const yol = (oge: number) => `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/${String(oge)}/secim`;
    const yayin = (malzeme: number, rev: number, resim: number, asama: string) => o().sahip.sorgu(
      'INSERT INTO kalite_merkezi_kontrol_plani_yayin (malzeme_no, revizyon, resim_id, kontrol_tablosu_surum, yayinlayan_kisi_id, icerik) VALUES ($1, $2, $3, 1, $4, $5)',
      [malzeme, rev, resim, yonId, JSON.stringify({ asama, balonlar: [] })]);
    const ustRev = (await o().sahip.tek<{ n: number }>('SELECT coalesce(max(revizyon), 0)::int AS n FROM kalite_merkezi_kontrol_plani_yayin WHERE malzeme_no = $1', [flans]))!.n;
    await yayin(flans, ustRev + 1, resimId, 'prototip');
    await yayin(flans, ustRev + 2, resimId, 'seri');
    const yabanci = 2_000_000_001;
    await yayin(yabanci, ustRev + 3, baska, 'seri');
    const surum = async () => (await dosyaOku(okur, d.dosya.id)).dosya.surum;

    assert.equal((await yaz(okur, yol(7), { kayitlar: [ustRev + 1], surum: 1 })).statusCode, 403);
    assert.equal((await yaz(null, yol(7), { kayitlar: [ustRev + 1], surum: 1 })).statusCode, 401);
    const iki = await yaz(yazar, yol(7), { kayitlar: [ustRev + 1, ustRev + 2], surum: 1 });
    assert.deepEqual([iki.statusCode, ileti(iki)], [400, PPAP_ILETILER.yayinTek]);
    assert.equal((await yaz(yazar, yol(9), { kayitlar: [], surum: 1 })).statusCode, 400, 'boş seçim');
    assert.equal((await yaz(yazar, yol(9), { kayitlar: Array.from({ length: 51 }, (_, i) => i + 1), surum: 1 })).statusCode, 400, 'en çok 50');
    const sekiz = await yaz(yazar, yol(8), { kayitlar: [1], surum: 1 });
    assert.deepEqual([sekiz.statusCode, ileti(sekiz)], [400, PPAP_ILETILER.secimOgesiDegil]);
    // Yabancı parçanın yayını (aynı revizyon numarası başka parçada) reddedilir; sürüm değişmez.
    const yabanciRev = await yaz(yazar, yol(7), { kayitlar: [ustRev + 3], surum: 1 });
    assert.deepEqual([yabanciRev.statusCode, ileti(yabanciRev)], [400, PPAP_ILETILER.yayinParcayaAitDegil]);
    assert.equal(await surum(), 1, 'reddedilen seçim sürümü artırmaz');

    const secildi = await yaz(yazar, yol(7), { kayitlar: [ustRev + 1], surum: 1 });
    assert.equal(secildi.statusCode, 200, secildi.body);
    const yedi = (secildi.json() as PpapIcerikCevabi).icerik;
    assert.equal(yedi.tur, 'kontrol-plani');
    if (yedi.tur === 'kontrol-plani') assert.deepEqual([yedi.seciliRevizyon, yedi.secim?.secenAd, yedi.yayinlar[0]?.revizyon], [ustRev + 1, 'Deneme ppap-yazar', ustRev + 2]);
    assert.equal(await surum(), 2);

    // İki oturum aynı sürümle: biri yazar, öteki 409 alır (sürüm kilidi önce).
    const [a, b] = await Promise.all([yaz(yazar, yol(7), { kayitlar: [ustRev + 2], surum: 2 }), yaz(kalite, yol(7), { kayitlar: [ustRev + 1], surum: 2 })]);
    assert.deepEqual([a.statusCode, b.statusCode].sort(), [200, 409], `${a.body} ${b.body}`);
    assert.equal(await surum(), 3);
    const eski = await yaz(yazar, yol(7), { kayitlar: [ustRev + 1], surum: 2 });
    assert.deepEqual([eski.statusCode, ileti(eski)], [409, PPAP_ILETILER.surumDegisti]);

    const emir = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emri ORDER BY id LIMIT 1'))!.id;
    const balon = (await o().sahip.tek<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1 AND no = 1', [resimId]))!.id;
    const baskaBalon = (await o().sahip.tek<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1', [baska]))!.id;
    const numune = async (b: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_numune (uretim_emri_id, op_no, balonlar, kritik, neden, isteyen_id) VALUES ($1, 10, $2, false, 'ORN secim', $3) RETURNING id::int AS id",
      [emir, [b], yonId]))!.id;
    const n1 = await numune(balon), n2 = await numune(balon), yad = await numune(baskaBalon);
    const yabanciNumune = await yaz(yazar, yol(9), { kayitlar: [n1, yad], surum: 3 });
    assert.deepEqual([yabanciNumune.statusCode, ileti(yabanciNumune)], [400, PPAP_ILETILER.numuneResmeAitDegil]);
    const ayni = await yaz(yazar, yol(9), { kayitlar: [n1, n1], surum: 3 });
    assert.deepEqual([ayni.statusCode, ileti(ayni)], [400, PPAP_ILETILER.yinelenenSecim]);
    const dokuz = await yaz(yazar, yol(9), { kayitlar: [n1, n2], surum: 3 });
    assert.equal(dokuz.statusCode, 200, dokuz.body);
    const geri = await yaz(yazar, yol(9), { kayitlar: [n2], surum: 4 });
    assert.equal(geri.statusCode, 200, geri.body);
    const g9 = (geri.json() as PpapIcerikCevabi).icerik;
    assert.deepEqual(g9.tur === 'boyutsal' ? g9.secili : null, [n2], 'seçim bütün yazılır: eski satır kalkar');
    assert.equal(await surum(), 5);

    assert.equal((await pswZorla(d.dosya.id, 'gonderildi')).dosya.surum, 6);
    const gonderildi = await yaz(yazar, yol(9), { kayitlar: [n1], surum: 6 });
    assert.deepEqual([gonderildi.statusCode, ileti(gonderildi)], [400, PPAP_ILETILER.gonderildi]);
    const kapali = (await (await oku(okur, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/9/icerik`)).json() as PpapIcerikCevabi).icerik;
    assert.equal(kapali.tur === 'boyutsal' ? kapali.kapali : null, true);
  });

  test('PPAP-16 içerik (4206 D1b): 7 yayınlar ve seçimsiz son yayın; yeni revizyon seçimi değiştirmez; 9 seçili numunelerin balon başına son ölçümü (uygunsuz işaretli); 11 balonlar, ölçümler ve eşikler; boş veri', async () => {
    const resimId = await resimAc('PPAP icerik2 resmi', 2);
    const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const icerik = async (oge: number) => {
      const r = await oku(okur, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/${String(oge)}/icerik`);
      assert.equal(r.statusCode, 200, r.body);
      return (r.json() as PpapIcerikCevabi).icerik;
    };
    const bos9 = await icerik(9);
    assert.deepEqual(bos9.tur === 'boyutsal' ? [bos9.numuneler, bos9.secili, bos9.olcumler, bos9.secim, bos9.kapali] : null, [[], [], [], null, false]);
    const on1 = await icerik(11);
    assert.equal(on1.tur, 'yeterlilik');
    if (on1.tur === 'yeterlilik') {
      assert.deepEqual(on1.balonlar.map((b) => b.no), [1, 2]);
      assert.deepEqual(on1.olcumler.map((x) => [x.no, x.degerler]), [[1, []], [2, []]], 'ölçüm yok: balon boş diziyle');
      assert.ok('ppkEnAz' in on1.esikler && 'enAzOlcum' in on1.esikler);
    }

    const ustRev = (await o().sahip.tek<{ n: number }>('SELECT coalesce(max(revizyon), 0)::int AS n FROM kalite_merkezi_kontrol_plani_yayin WHERE malzeme_no = $1', [flans]))!.n;
    const yedi0 = await icerik(7);
    assert.equal(yedi0.tur === 'kontrol-plani' ? yedi0.seciliRevizyon : 'x', null, 'seçim yoksa saklanmaz');
    await o().sahip.sorgu(
      'INSERT INTO kalite_merkezi_kontrol_plani_yayin (malzeme_no, revizyon, resim_id, kontrol_tablosu_surum, yayinlayan_kisi_id, icerik) VALUES ($1, $2, $3, 1, $4, $5)',
      [flans, ustRev + 1, resimId, yonId, JSON.stringify({ asama: 'seri', balonlar: [] })]);
    const sec = await yaz(yazar, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/7/secim`, { kayitlar: [ustRev + 1], surum: 1 });
    assert.equal(sec.statusCode, 200, sec.body);
    await o().sahip.sorgu(
      'INSERT INTO kalite_merkezi_kontrol_plani_yayin (malzeme_no, revizyon, resim_id, kontrol_tablosu_surum, yayinlayan_kisi_id, icerik) VALUES ($1, $2, $3, 2, $4, $5)',
      [flans, ustRev + 2, resimId, yonId, JSON.stringify({ asama: null, balonlar: [] })]);
    const yedi = await icerik(7);
    assert.equal(yedi.tur, 'kontrol-plani');
    if (yedi.tur === 'kontrol-plani') {
      assert.equal(yedi.seciliRevizyon, ustRev + 1, 'yeni yayın seçimi değiştirmez');
      assert.deepEqual(yedi.yayinlar.slice(0, 2).map((y) => [y.revizyon, y.asama, y.resimId]), [[ustRev + 2, null, resimId], [ustRev + 1, 'seri', resimId]]);
    }

    const emir = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emri ORDER BY id LIMIT 1'))!.id;
    const balonlar = await o().sahip.sorgu<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1 ORDER BY no', [resimId]);
    const n1 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_numune (uretim_emri_id, op_no, balonlar, kritik, neden, isteyen_id) VALUES ($1, 10, $2, false, 'ORN boyutsal', $3) RETURNING id::int AS id",
      [emir, balonlar.map((b) => b.id), yonId]))!.id;
    const olc = (balon: number, deger: string, uygun: boolean, once: string) => o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, numune_id, deger, uygun, kaynak, kisi_id, zaman) VALUES ($1, $2, $3, $4, $5, 'kalite', $6, now() - $7::interval)`,
      [balon, emir, n1, deger, uygun, yonId, once]);
    await olc(balonlar[0]!.id, '10.3', false, '2 hours');
    await olc(balonlar[0]!.id, '10.05', true, '1 hour');
    await olc(balonlar[1]!.id, '10.2', false, '1 hour');
    // Aynı numunenin başka resmin balonundaki ölçümü bu dosyanın boyutsal sonucuna girmez.
    const baskaResim = await resimAc('PPAP icerik2 baska', 1);
    const baskaBalon = (await o().sahip.tek<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1 ORDER BY no LIMIT 1', [baskaResim]))!.id;
    await olc(baskaBalon, '10.0', true, '30 minutes');
    const s9 = await yaz(yazar, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/9/secim`, { kayitlar: [n1], surum: 2 });
    assert.equal(s9.statusCode, 200, s9.body);
    const dokuz = await icerik(9);
    assert.equal(dokuz.tur, 'boyutsal');
    if (dokuz.tur === 'boyutsal') {
      assert.deepEqual(dokuz.secili, [n1]);
      assert.deepEqual(dokuz.olcumler.map((x) => [x.numuneId, x.balonNo, x.nominal, x.alt, x.ust, x.deger, x.uygun]),
        [[n1, 1, 'Ø10', '9.9', '10.1', '10.05', true], [n1, 2, 'Ø20', '9.9', '10.1', '10.2', false]], 'balon başına son ölçüm; uygunsuz işaretli');
    }
    const on1b = await icerik(11);
    assert.deepEqual(on1b.tur === 'yeterlilik' ? on1b.olcumler.map((x) => [x.no, x.degerler]) : null, [[1, [10.3, 10.05]], [2, [10.2]]]);
  });
  test('PPAP-17 içerik (4206 D2a): 5 rota adımları, 6 PFMEA zincirleri (yayın ya da taslak), 16 ölçü aletleri ve bağlama; bağlı değil / kayıt yok ayrı söylenir; okur okur, oku izni olmayan 403', async () => {
    const resimId = await resimAc('PPAP D2a resmi', 3);
    await o().sahip.sorgu("UPDATE kalite_merkezi_balon SET alet = CASE no WHEN 1 THEN 'ORN- mikrometre' WHEN 2 THEN 'ORN- kumpas' ELSE '  ' END WHERE resim_id = $1", [resimId]);
    const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const icerik = async (n: number, cerez = okur) => {
      const r = await oku(cerez, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/${String(n)}/icerik`);
      assert.equal(r.statusCode, 200, r.body);
      return (r.json() as PpapIcerikCevabi).icerik;
    };
    try {
      ppapProsesCozucusuKaydet(null);
      pfmeaKaynagiCozucusuKaydet(null);
      assert.deepEqual(await icerik(5), { tur: 'akis', bagli: false, rotaRevizyonu: null, adimlar: [] });
      assert.deepEqual(await icerik(6), { tur: 'pfmea', bagli: false, pfmea: null });
      assert.deepEqual(await icerik(16), {
        tur: 'aparat', aletler: [
          { alet: 'ORN- kumpas', balonlar: [2], kalibrasyon: { eslesme: 'yok' } }, { alet: 'ORN- mikrometre', balonlar: [1], kalibrasyon: { eslesme: 'yok' } },
        ], aletsiz: [3], balonSayisi: 3, baglama: null,
      });
      // 4206 D2b: Kalibrasyonda alet no 'ORN- MİKROMETRE' (Türkçe büyük harf; kaydı yok) ve 'ORN- kumpas' türünde üç alet: geçerli, geçmiş,
      // kullanım dışı (sayılmaz). Tarihler veritabanının gününe göredir (durum Kalibrasyonun hesabı).
      const turAc = async (ad: string) => (await o().sahip.tek<{ id: number }>('INSERT INTO olcu_aleti_turu (ad) VALUES ($1) RETURNING id', [ad]))!.id;
      const kumpas = await turAc('ORN- kumpas');
      const baska = await turAc('ORN- PPAP başka tür');
      const kisi = (await o().sahip.tek<{ id: number }>('SELECT min(id) AS id FROM kisi'))!.id;
      const alet = async (no: string, gunOnce: number | null, disi = false, tur = kumpas) => {
        const a = (await o().sahip.tek<{ id: number }>(
          'INSERT INTO olcu_aleti (no, tur_id, periyot_gun, kullanim_disi, kullanim_disi_nedeni) VALUES ($1, $2, 365, $3, $4) RETURNING id',
          [no, tur, disi, disi ? 'ORN- kırık' : null]))!.id;
        if (gunOnce !== null) {
          await o().sahip.sorgu("INSERT INTO kalibrasyon_kaydi (alet_id, tarih, kisi_id, sonuc) VALUES ($1, current_date - $2::int, $3, 'uygun')", [a, gunOnce, kisi]);
        }
      };
      await alet('ORN- MİKROMETRE', null, false, baska);
      await alet('ORN-PK-1', 0);
      await alet('ORN-PK-2', 800);
      await alet('ORN-PK-3', 0, true);
      const on6 = await icerik(16);
      assert.deepEqual(on6.tur === 'aparat' ? on6.aletler.map((a) => [a.alet, a.kalibrasyon]) : null, [
        ['ORN- kumpas', { eslesme: 'tur', toplam: 2, gecerli: 1 }],
        ['ORN- mikrometre', { eslesme: 'alet', no: 'ORN- MİKROMETRE', durum: 'kayit-yok', vade: null }],
      ]);

      const istenen: number[] = [];
      ppapProsesCozucusuKaydet(async (_db, malzemeNo) => {
        istenen.push(malzemeNo);
        return {
          halkalar: [{ anahtar: 'baglama', durum: 'tamam', ozet: 'ORN- 2 aparat', yol: null }], rota: { revizyon: 'B' },
          operasyonlar: [
            { opNo: 10, ad: 'ORN- torna', fason: false, tezgah: 'ORN-T1', olusan: 2, kontrolEdilen: null },
            { opNo: 20, ad: 'ORN- kaplama', fason: true, tezgah: null, olusan: null, kontrolEdilen: 1 },
          ],
        };
      });
      const akis = await icerik(5);
      assert.deepEqual(akis, { tur: 'akis', bagli: true, rotaRevizyonu: 'B', adimlar: [
        { opNo: 10, ad: 'ORN- torna', fason: false, tezgah: 'ORN-T1', olusan: 2, kontrolEdilen: null },
        { opNo: 20, ad: 'ORN- kaplama', fason: true, tezgah: null, olusan: null, kontrolEdilen: 1 },
      ] });
      assert.deepEqual(istenen, [flans], 'dosyanın parçası sorulur');
      const aparat = await icerik(16);
      assert.deepEqual(aparat.tur === 'aparat' ? aparat.baglama : undefined, { durum: 'tamam', ozet: 'ORN- 2 aparat' });
      ppapProsesCozucusuKaydet(async () => ({ halkalar: [], rota: null, operasyonlar: [] }));
      assert.deepEqual(await icerik(5), { tur: 'akis', bagli: true, rotaRevizyonu: null, adimlar: [] });

      pfmeaKaynagiCozucusuKaydet(async () => null);
      assert.deepEqual(await icerik(6), { tur: 'pfmea', bagli: true, pfmea: null });
      const zincir = { zincirNo: 1, opNo: 10, balonNo: 1, hataTuru: 'ORN- çap büyük', etki: null, siddet: 8, neden: 'ORN- aşınma', onleme: null, tespit: 'ORN- ilk parça', oncelik: 'yuksek' as const };
      pfmeaKaynagiCozucusuKaydet(async () => ({ surum: 3, yayinliRevizyon: null, zincirler: [zincir] }));
      assert.deepEqual(await icerik(6), { tur: 'pfmea', bagli: true, pfmea: { yayinliRevizyon: null, zincirler: [zincir] } });
      pfmeaKaynagiCozucusuKaydet(async () => ({ surum: 4, yayinliRevizyon: 2, zincirler: [zincir] }));
      const yayinli = await icerik(6);
      assert.equal(yayinli.tur === 'pfmea' ? yayinli.pfmea?.yayinliRevizyon : undefined, 2);

      await ozelRol('ppap_okumasiz_d2a', ['sayfa.kalite-merkezi']);
      const okumasiz = await girisYap('ppap-okumasiz-d2a', 'ppap_okumasiz_d2a');
      for (const n of [5, 6, 16]) assert.equal((await oku(okumasiz, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/${String(n)}/icerik`)).statusCode, 403, `öğe ${String(n)}`);
    } finally {
      ppapProsesCozucusuKaydet(bosHalka);
      pfmeaKaynagiCozucusuKaydet(null);
    }
  });
  test('PPAP-20 malzeme (4206 D2b-2a): öğe 10 öğe 9 numunelerinin emirlerine sarf edilen partiler; emir tekil; geri alınan ve seçilmeyen emir yok; oturumsuz 401', async () => {
    const resimId = await resimAc('PPAP D2b-2a resmi', 2);
    const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const icerik = async () => {
      const r = await oku(okur, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/10/icerik`);
      assert.equal(r.statusCode, 200, r.body);
      return (r.json() as PpapIcerikCevabi).icerik;
    };
    assert.deepEqual(await icerik(), { tur: 'malzeme', numuneSayisi: 0, emirSayisi: 0, satirlar: [], partisizSarf: 0 }, 'öğe 9 seçimi yoksa boş');
    // Uydurma kartlar ve emirler (ORN-).
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-PPM-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = async (sira: number, tur: string, ad: string, birim?: string) => (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-PPM-', $3, 'aktif', $4, $5, $5) RETURNING no`, [`orn-ppm-${String(sira)}`, tur, sira, JSON.stringify({ id: `orn-ppm-${String(sira)}`, com: { ad, ...(birim === undefined ? {} : { birim }) } }), yonId]))!.no;
    const ham = await kart(1, 'hammadde', 'ORN- çubuk', 'kg');
    const sarf = await kart(2, 'sarf', 'ORN- yağ');
    const emirAc = async (n: number) => {
      const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`ORNPM${String(n)}`, 'ORN merkez']);
      const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`ORNPMI${String(n)}`, `ORN ${String(n)}`, im!.id]);
      return (await o().sahip.tek<{ id: number }>('INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ($1, $2, 10, $3, $4) RETURNING id',
        [`ORN-P-${String(n)}`, 'ORN parça', ist!.id, yonId]))!.id;
    };
    const [e1, e2, e3] = [await emirAc(1), await emirAc(2), await emirAc(3)];
    const stok = async <T>(yol: string, govde: unknown): Promise<T> => {
      const c = await yaz(yonetici, yol, govde);
      assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
      return c.json() as T;
    };
    await stok('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '10', parti: { dokumNo: 'ORN-D-A', sertifikaNo: 'ORN-S-A' } }] });
    await stok('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '10', parti: { tedarikciPartiNo: 'ORN-T-B' } }] });
    await stok('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: sarf, miktar: '5' }] });
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const parti = async (kosul: string) => (await o().vt.tek<{ id: number }>(`SELECT id::int AS id FROM stok_parti WHERE malzeme_id = $1 AND ${kosul}`, [ham]))!.id;
    const [pA, pB] = [await parti("dokum_no = 'ORN-D-A'"), await parti("tedarikci_parti_no = 'ORN-T-B'")];
    const cik = (malzemeId: number, partiId: number | null, miktar: string, uretimEmriId: number) => stok<{ hareketIdler: number[] }>('/stok/cikis',
      { malzemeId, konumId: kabul, ...(partiId === null ? {} : { partiId }), miktar, cikisNedeni: 'uretime_sarf', uretimEmriId });
    await cik(ham, pA, '3', e1);
    await cik(sarf, null, '1', e1);
    await cik(ham, pB, '2', e2);
    const geri = await cik(ham, pA, '1', e2);
    await stok(`/stok/hareketler/${String(geri.hareketIdler[0])}/geri-al`, { aciklama: 'ORN yanlış emir' });
    await cik(ham, pA, '4', e3);
    // n1 ve n2 aynı emirde (e1), n3 e2'de; e3'ün numunesi seçilmez.
    const balonlar = await o().sahip.sorgu<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1 ORDER BY no', [resimId]);
    const numune = async (emir: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_numune (uretim_emri_id, op_no, balonlar, kritik, neden, isteyen_id) VALUES ($1, 10, $2, false, 'ORN malzeme', $3) RETURNING id::int AS id",
      [emir, balonlar.map((b) => b.id), yonId]))!.id;
    const [n1, n2, n3] = [await numune(e1), await numune(e1), await numune(e2)];
    await numune(e3);
    const s9 = await yaz(yazar, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/9/secim`, { kayitlar: [n1, n2, n3], surum: d.dosya.surum });
    assert.equal(s9.statusCode, 200, s9.body);
    const on = await icerik();
    assert.equal(on.tur, 'malzeme');
    if (on.tur === 'malzeme') {
      // Bugün her girişte parti açılır: partisiz sarf yalnız eski veride olur (sayımı PPAP-21 kural testinde).
      assert.deepEqual([on.numuneSayisi, on.emirSayisi, on.partisizSarf], [3, 2, 0]);
      const nolar = await emirNolari(o().vt, [e1, e2]);
      const emirNo = new Map([[nolar.get(e1), 'a'], [nolar.get(e2), 'b']]);
      assert.deepEqual(on.satirlar.map((x) => [emirNo.get(x.emirNo ?? ''), x.malzemeAdi, x.lotNo !== null, x.tedarikciPartiNo, x.dokumNo, x.sertifikaNo, Number(x.miktar), x.birim]), [
        ['a', 'ORN- çubuk', true, null, 'ORN-D-A', 'ORN-S-A', 3, 'kg'], ['a', 'ORN- yağ', true, null, null, null, 1, null], ['b', 'ORN- çubuk', true, 'ORN-T-B', null, null, 2, 'kg'],
      ], 'e1 iki numuneyle bir kez; e2 B 2 (geri alınan A 1 yok); seçilmeyen e3 yok');
    }
    const yetkisiz = await oku(null, `/kalite-merkezi/ppap/${String(d.dosya.id)}/ogeler/10/icerik`);
    assert.equal(yetkisiz.statusCode, 401);
  });

  test('PPAP-23 sertifika dosyası (4206 D2b-2c): öğe 10 satırı partinin belgelerini taşır (iki emirde aynı parti aynı belgeler, belgesiz parti 0); stok okuyamayan yalnız sayıyı görür (canlı ve pakette); paket belgeleri tam dondurur; eski biçim paket okunur', async () => {
    await ozelRol('ppap_stok_okur', ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'sayfa.stok']);
    const stokOkur = await girisYap('ppap-stok-okur', 'ppap_stok_okur');
    // Stok sayfası olmadan yalnız bir stok işlemi olan (depo girişi yapan) da Stok'un belge ucundan indirebilir: adları görür.
    await ozelRol('ppap_stok_islemci', ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'stok.giris']);
    const stokIslemci = await girisYap('ppap-stok-islemci', 'ppap_stok_islemci');
    const resimId = await resimAc('PPAP D2b-2c resmi', 1);
    const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const yol = `/kalite-merkezi/ppap/${String(d.dosya.id)}`;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-PPM-', 0) ON CONFLICT (onek) DO NOTHING");
    const ham = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-ppm-11', 'hammadde', 'ORN-PPM-', 11, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-ppm-11', com: { ad: 'ORN- levha', birim: 'kg' } }), yonId]))!.no;
    const emirAc = async (n: number) => {
      const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`ORNPS${String(n)}`, 'ORN merkez']);
      const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`ORNPSI${String(n)}`, `ORN ${String(n)}`, im!.id]);
      return (await o().sahip.tek<{ id: number }>('INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ($1, $2, 10, $3, $4) RETURNING id',
        [`ORN-PS-${String(n)}`, 'ORN parça', ist!.id, yonId]))!.id;
    };
    const [e1, e2] = [await emirAc(1), await emirAc(2)];
    const sertifika = async (ad: string) => {
      const icerik = Buffer.from(`%PDF-1.4\n% ${ad}\n%%EOF\n`), ozet = createHash('sha256').update(icerik).digest('hex');
      await merkez(`/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
      return { ozet, dosyaAdi: `${ad}.pdf` };
    };
    await merkez('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '10', parti: { dokumNo: 'ORN-D-PS-A', sertifikaNo: 'ORN-S-PS-A' }, sertifika: await sertifika('ORN-PS-A') }] });
    await merkez('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '10', parti: { dokumNo: 'ORN-D-PS-B', sertifikaNo: 'ORN-S-PS-B' }, sertifika: await sertifika('ORN-PS-B') }] });
    await merkez('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '10', parti: { dokumNo: 'ORN-D-PS-C' } }] });
    const parti = async (dokum: string) => (await o().vt.tek<{ id: number }>('SELECT id::int AS id FROM stok_parti WHERE dokum_no = $1', [dokum]))!.id;
    const [pA, pB, pC] = [await parti('ORN-D-PS-A'), await parti('ORN-D-PS-B'), await parti('ORN-D-PS-C')];
    const belgeId = async (partiId: number) => (await o().vt.tek<{ id: number }>("SELECT belge_id::int AS id FROM belge_merkezi_bag WHERE hedef_modul = 'stok' AND hedef_id = $1", [partiId]))!.id;
    const [bA, bB] = [await belgeId(pA), await belgeId(pB)];
    // A'nın sertifikasına antet kodlu revizyon yayınlanır: satır belgenin rev kodunu Stok'tan taşır (B'ninki boş kalır).
    const yeniRev = async () => {
      const icerik = Buffer.from('%PDF-1.4\n% ORN-PS-A rev 03\n%%EOF\n'), ozet = createHash('sha256').update(icerik).digest('hex');
      await merkez(`/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
      const m = (await oku(yonetici, `/cizimler/${String(bA)}`)).json() as { surum: number };
      const e = await merkez<{ surum: number; revizyonlar: { id: number; antetRev: string | null }[] }>(`/cizimler/${String(bA)}/revizyon-ekle`, { ozet, dosyaAdi: 'ORN-PS-A-03.pdf', antetRev: '03', surum: m.surum });
      await merkez(`/cizimler/${String(bA)}/revizyonlar/${String(e.revizyonlar.find((x) => x.antetRev === '03')?.id)}/yayinla`, { surum: e.surum });
    };
    await yeniRev();
    // A partisine ikinci belge: B'nin sertifikası da bağlanır (bir belge birden çok kayda bağlanabilir).
    await o().sahip.sorgu("INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, 'stok', $2, $3)", [bB, pA, yonId]);
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const cik = (partiId: number, miktar: string, uretimEmriId: number) => merkez('/stok/cikis',
      { malzemeId: ham, konumId: kabul, partiId, miktar, cikisNedeni: 'uretime_sarf', uretimEmriId });
    await cik(pA, '2', e1);
    await cik(pC, '1', e1);
    await cik(pA, '3', e2);
    await cik(pB, '1', e2);
    const balonlar = await o().sahip.sorgu<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1', [resimId]);
    const numune = async (emir: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_numune (uretim_emri_id, op_no, balonlar, kritik, neden, isteyen_id) VALUES ($1, 10, $2, false, 'ORN sertifika', $3) RETURNING id::int AS id",
      [emir, balonlar.map((b) => b.id), yonId]))!.id;
    const s9 = await yaz(yazar, `${yol}/ogeler/9/secim`, { kayitlar: [await numune(e1), await numune(e2)], surum: d.dosya.surum });
    assert.equal(s9.statusCode, 200, s9.body);
    const nolar = await emirNolari(o().vt, [e1, e2]);
    const emirAdi = new Map([[nolar.get(e1), 'e1'], [nolar.get(e2), 'e2']]);
    const parcaAdi = new Map([[pA, 'A'], [pB, 'B'], [pC, 'C']]);
    type Satir = { emirNo: string | null; partiId: number; belgeSayisi: number; belgeler?: { belgeId: number; ad: string; revKodu: string | null }[] };
    const ozetle = (satirlar: readonly Satir[]) => satirlar.map((x) => [emirAdi.get(x.emirNo ?? ''), parcaAdi.get(x.partiId), x.belgeSayisi,
      x.belgeler === undefined ? 'yok' : x.belgeler.map((b) => [b.belgeId === bA ? 'bA' : b.belgeId === bB ? 'bB' : b.belgeId, /ORN-S-PS-[AB]/.exec(b.ad)?.[0] ?? b.ad])]);
    const canli = async (cerez: string) => {
      const r = await oku(cerez, `${yol}/ogeler/10/icerik`);
      assert.equal(r.statusCode, 200, r.body);
      const i = (r.json() as PpapIcerikCevabi).icerik;
      assert.equal(i.tur, 'malzeme');
      return i.tur === 'malzeme' ? ozetle(i.satirlar) : [];
    };
    const tam = [
      ['e1', 'A', 2, [['bA', 'ORN-S-PS-A'], ['bB', 'ORN-S-PS-B']]], ['e1', 'C', 0, []],
      ['e2', 'A', 2, [['bA', 'ORN-S-PS-A'], ['bB', 'ORN-S-PS-B']]], ['e2', 'B', 1, [['bB', 'ORN-S-PS-B']]],
    ];
    const sirala = (l: unknown[][]) => [...l].sort((a, b) => String(a.slice(0, 2)).localeCompare(String(b.slice(0, 2))));
    assert.deepEqual(sirala(await canli(stokOkur)), sirala(tam), 'stok okuyan belge adlarını görür; aynı parti iki emirde aynı belgeler');
    assert.deepEqual(sirala(await canli(stokIslemci)), sirala(tam), 'stok sayfası olmadan stok işlemi olan da adları görür');
    const revler = async (cerez: string) => {
      const i = ((await oku(cerez, `${yol}/ogeler/10/icerik`)).json() as PpapIcerikCevabi).icerik;
      return i.tur === 'malzeme' ? [...new Set(i.satirlar.flatMap((x) => (x.belgeler ?? []).map((b) => `${b.belgeId === bA ? 'bA' : 'bB'}:${String(b.revKodu)}`)))].sort() : [];
    };
    assert.deepEqual(await revler(stokOkur), ['bA:03', 'bB:null'], 'rev kodu Stok\'tan gelir');
    const yalnizSayi = tam.map(([e, p, n]) => [e, p, n, 'yok']);
    assert.deepEqual(sirala(await canli(yazar)), sirala(yalnizSayi), 'stok okuyamayan yalnız sayıyı görür, ad gelmez');
    assert.doesNotMatch((await oku(okur, `${yol}/ogeler/10/icerik`)).body, /Sertifika ORN-S-PS/);
    // Bağlantı Stok'un ucundan iner: stok okuyan indirir, okuyamayan 403.
    assert.equal((await oku(stokOkur, `/stok/partiler/${String(pA)}/belgeler/${String(bB)}`)).statusCode, 200);
    assert.equal((await oku(yazar, `/stok/partiler/${String(pA)}/belgeler/${String(bB)}`)).statusCode, 403);
    // Paket: tam dondurur, okurken okuyana göre süzülür.
    const h = await yaz(yazar, `${yol}/paketler`, { surum: (await dosyaOku(yazar, d.dosya.id)).dosya.surum });
    assert.equal(h.statusCode, 200, h.body);
    const sakli = (await o().sahip.tek<{ icerik: { ogeler: Record<string, { satirlar: Satir[] }> } }>('SELECT icerik FROM kalite_merkezi_ppap_paketi WHERE dosya_id = $1 AND paket_no = 1', [d.dosya.id]))!;
    assert.deepEqual(sirala(ozetle(sakli.icerik.ogeler['10']!.satirlar)), sirala(tam), 'paket belgeleri tam saklar');
    const paket = async (cerez: string, no: number) => {
      const r = await oku(cerez, `${yol}/paketler/${String(no)}`);
      assert.equal(r.statusCode, 200, r.body);
      return r.json() as { icerik: { ogeler?: Record<string, { satirlar: Satir[] }> } };
    };
    assert.deepEqual(sirala(ozetle((await paket(stokOkur, 1)).icerik.ogeler!['10']!.satirlar)), sirala(tam));
    assert.deepEqual(sirala(ozetle((await paket(yazar, 1)).icerik.ogeler!['10']!.satirlar)), sirala(yalnizSayi));
    // Eski biçim (belgesiz satır, satırsız öğe 10, öğesiz) paketler stok okuyamayana da 500 vermez, olduğu gibi döner.
    const kisi = (await o().sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'ppap-yazar'"))!.id;
    const eskiler = [
      { bicim: 1, ogeler: { 10: { tur: 'malzeme', satirlar: [{ emirNo: null, lotNo: 'ORN-L' }, null] } } },
      { bicim: 1, ogeler: { 10: { tur: 'yok' } } },
      { bicim: 0, eski: { x: 1 } },
    ];
    for (const [i, icerik] of eskiler.entries()) {
      await o().sahip.sorgu('INSERT INTO kalite_merkezi_ppap_paketi (dosya_id, paket_no, icerik, hazirlayan_id) VALUES ($1, $2, $3, $4)', [d.dosya.id, 60 + i, JSON.stringify(icerik), kisi]);
      assert.deepEqual((await paket(yazar, 60 + i)).icerik, icerik);
    }
  });

  test('PPAP-18 ekler (4206 D2c): ek öğesine dosya eklenir, okunur, kaldırılır; sürüm artar; genel KM dosya uçları PPAP ekine ulaşamaz; aynı özet iki öğede; gerekmez gerekçe ister; gönderilen dosyada 400; okur ekleyemez, oku izni olmayan indiremez', async () => {
    const resimId = await resimAc('PPAP ek resmi', 1);
    const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const id = d.dosya.id;
    const ekYolu = (n: number) => `/kalite-merkezi/ppap/${String(id)}/ogeler/${String(n)}/ekler`;
    const surum = async () => (await dosyaOku(okur, id)).dosya.surum;
    const yukle = async (cerez: string, icerik: Buffer): Promise<string> => {
      const ozet = createHash('sha256').update(icerik).digest('hex');
      const r = await yaz(cerez, `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
      assert.equal(r.statusCode, 200, r.body);
      return ozet;
    };
    const pdf = Buffer.from('%PDF-1.4\n% ORN- musteri onayi\n%%EOF\n');
    const ozet = await yukle(yazar, pdf);

    // Yetki ve öğe: okur eklemez, oturumsuz 401, kaynaklı öğe (7) ve ek dışı elle öğe (2) 400; reddedilen sürümü artırmaz.
    assert.equal((await yaz(okur, ekYolu(3), { ozet, ad: 'onay.pdf', surum: 1 })).statusCode, 403);
    assert.equal((await yaz(null, ekYolu(3), { ozet, ad: 'onay.pdf', surum: 1 })).statusCode, 401);
    for (const n of [7, 2]) {
      const r = await yaz(yazar, ekYolu(n), { ozet, ad: 'onay.pdf', surum: 1 });
      assert.deepEqual([r.statusCode, ileti(r)], [400, PPAP_ILETILER.ekOgesiDegil], `öğe ${String(n)}`);
    }
    assert.equal(await surum(), 1);

    const eklendi = await yaz(yazar, ekYolu(3), { ozet, ad: 'onay.pdf', surum: 1 });
    assert.equal(eklendi.statusCode, 200, eklendi.body);
    const uc = (eklendi.json() as PpapIcerikCevabi).icerik;
    assert.equal(uc.tur, 'ek');
    if (uc.tur === 'ek') assert.deepEqual(uc.ekler.map((e) => [e.ozet, e.ad, e.boyut, e.tur, e.ekleyenAd]), [[ozet, 'onay.pdf', pdf.length, 'pdf', 'Deneme ppap-yazar']]);
    assert.equal(await surum(), 2, 'ek eklemek dosya sürümünü artırır');
    // İki oturum aynı sürümle: biri 200 öteki 409.
    const ikinci = await yukle(yazar, Buffer.from('%PDF-1.4\n% ORN- ikinci\n%%EOF\n'));
    const ikisi = await Promise.all([3, 4].map((n) => yaz(yazar, ekYolu(n), { ozet: ikinci, ad: 'ikinci.pdf', surum: 2 })));
    assert.deepEqual(ikisi.map((x) => x.statusCode).sort(), [200, 409]);
    const s3 = await surum();
    // Aynı özet öğe 4'e de bağlanır; 3'ten kaldırılınca 4'te yerinde kalır, içerik silinmez.
    assert.equal((await yaz(yazar, ekYolu(4), { ozet, ad: 'onay-kopya.pdf', surum: s3 })).statusCode, 200);
    const kaldir = await yaz(yazar, `${ekYolu(3)}/${ozet}/kaldir`, { surum: s3 + 1 });
    assert.equal(kaldir.statusCode, 200, kaldir.body);
    const ucSonra = (kaldir.json() as PpapIcerikCevabi).icerik;
    const ucKazandi = ikisi[0]!.statusCode === 200;
    assert.deepEqual(ucSonra.tur === 'ek' ? ucSonra.ekler.map((e) => e.ozet) : null, ucKazandi ? [ikinci] : []);
    assert.equal((await oku(okur, `${ekYolu(3)}/${ozet}`)).statusCode, 404, 'kaldırılan bağ okunmaz');
    const dort = await oku(okur, `${ekYolu(4)}/${ozet}`);
    assert.equal(dort.statusCode, 200, dort.body);
    assert.deepEqual(dort.rawPayload, pdf);
    const yokKaldir = await yaz(yazar, `${ekYolu(3)}/${ozet}/kaldir`, { surum: s3 + 2 });
    assert.deepEqual([yokKaldir.statusCode, ileti(yokKaldir)], [404, PPAP_ILETILER.ekYok]);
    assert.equal(await surum(), s3 + 2, 'bulunamayan ek kaldırması sürümü artırmaz');
    // Bağlama ve kaldırma denetim kaydına dosya bilgisiyle düşer (genel KM dosya uçlarıyla aynı _ek satırı).
    const denetim = await o().sahip.sorgu<{ yol: string; ek: unknown }>(
      "SELECT yol, govde->'_ek' AS ek FROM denetim_kaydi WHERE yol LIKE '/kalite-merkezi/ppap/:id/ogeler/:oge/ekler%' AND parametre->>'id' = $1 AND parametre->>'oge' = '3' AND govde ? '_ek' ORDER BY id",
      [String(id)]);
    assert.deepEqual(denetim.map((d) => [d.yol.split('/').pop(), d.ek]), [
      ['ekler', [{ islem: 'bagla', ozet, ad: 'onay.pdf', boyut: pdf.length, tur: 'pdf' }]],
      ...(ucKazandi ? [['ekler', [{ islem: 'bagla', ozet: ikinci, ad: 'ikinci.pdf', boyut: 29, tur: 'pdf' }]]] : []),
      ['kaldir', [{ islem: 'kaldir', ozet, ad: 'onay.pdf', boyut: pdf.length, tur: 'pdf' }]],
    ]);

    // Genel KM dosya uçları PPAP ek anahtarına ('/' içerir) ulaşamaz: bağla, sil ve oku 400; ek yerinde kalır.
    // Anahtar kuraldan alınır: biçimi değişirse (ör. '/' yerine '-') genel uçlar ulaşır ve bu blok kırmızı olur.
    const anahtar = encodeURIComponent(ppapEkKaydi(id, 4));
    assert.equal((await yaz(yazar, `/kalite-merkezi/dosyalar/${anahtar}/bagla`, { ozet: ikinci, ad: 'x.pdf' })).statusCode, 400);
    assert.equal((await yaz(yazar, `/kalite-merkezi/dosyalar/${anahtar}/sil`, {})).statusCode, 400);
    assert.equal((await oku(okur, `/kalite-merkezi/dosyalar/${anahtar}`)).statusCode, 400);
    assert.equal((await oku(okur, `${ekYolu(4)}/${ozet}`)).statusCode, 200, 'genel uç denemelerinden sonra ek yerinde');

    // Başka dosyanın öğesiyle indirme 404; oku izni olmayan 403; oturumsuz 401; yok dosya 404.
    const baskaResim = await resimAc('PPAP ek baska', 1);
    const baska = ((await yaz(yazar, '/kalite-merkezi/ppap', { resimId: baskaResim, neden: 'yeni-parca' })).json() as PpapDosyaCevabi).dosya.id;
    assert.equal((await oku(okur, `/kalite-merkezi/ppap/${String(baska)}/ogeler/4/ekler/${ozet}`)).statusCode, 404);
    assert.equal((await oku(okur, `/kalite-merkezi/ppap/999999/ogeler/4/ekler/${ozet}`)).statusCode, 404);
    assert.equal((await oku(null, `${ekYolu(4)}/${ozet}`)).statusCode, 401);
    await ozelRol('ppap_okumasiz_d2c', ['sayfa.kalite-merkezi']);
    const okumasiz = await girisYap('ppap-okumasiz-d2c', 'ppap_okumasiz_d2c');
    assert.equal((await oku(okumasiz, `${ekYolu(4)}/${ozet}`)).statusCode, 403);

    // İçeriği kendisi göndermemiş kişi özetle bağlayamaz (dosya modülünün yükleyen denetimi).
    const kaliteninki = await yukle(kalite, Buffer.from('%PDF-1.4\n% ORN- kalitenin\n%%EOF\n'));
    const yabanci = await yaz(yazar, ekYolu(12), { ozet: kaliteninki, ad: 'lab.pdf', surum: await surum() });
    assert.ok([400, 403, 404].includes(yabanci.statusCode), yabanci.body);

    // Gerekmez: gerekçesiz 400, gerekçeli 200.
    const g0 = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/13`, { durum: 'gerekmez', musteriGeregi: null, surum: await surum() });
    assert.deepEqual([g0.statusCode, ileti(g0)], [400, PPAP_ILETILER.gerekceZorunlu]);
    const g1 = await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/13`, { durum: 'gerekmez', musteriGeregi: null, aciklama: 'ORN- müşteri istemiyor', surum: await surum() });
    assert.equal(g1.statusCode, 200, g1.body);
    assert.equal(oge(g1.json() as PpapDosyaCevabi, 13).aciklama, 'ORN- müşteri istemiyor');

    // Gönderilen dosyada ek eklenmez, kaldırılmaz; içerik kapali der.
    const s = await surum();
    assert.equal((await pswZorla(id, 'gonderildi')).dosya.surum, s + 1);
    const gEk = await yaz(yazar, ekYolu(15), { ozet, ad: 'usta.pdf', surum: s + 1 });
    assert.deepEqual([gEk.statusCode, ileti(gEk)], [400, PPAP_ILETILER.gonderildi]);
    const gKal = await yaz(yazar, `${ekYolu(4)}/${ozet}/kaldir`, { surum: s + 1 });
    assert.deepEqual([gKal.statusCode, ileti(gKal)], [400, PPAP_ILETILER.gonderildi]);
    const kapali = (await oku(okur, `/kalite-merkezi/ppap/${String(id)}/ogeler/4/icerik`)).json() as PpapIcerikCevabi;
    assert.deepEqual(kapali.icerik.tur === 'ek' ? [kapali.icerik.kapali, kapali.icerik.ekler.length] : null, [true, ucKazandi ? 1 : 2]);
  });

  // 4206 D3a (KURGU 18): paket = donmuş sürüm. Bütün yollar: yetki, sürüm, eşzamanlılık, dondurma (öğe işareti, ek kaldırma), ek içeriğinin
  // sahipsiz temizlikten korunması, gevşek okuma, yalnız-ekleme tetikleyicisi, PDF alanlarının bir kez yazılması, dosya silinmezliği.
  test('PPAP-22 paket (4206 D3a): P1, P2 donar; sonraki değişiklik eski paketi değiştirmez; ek paket anahtarında kalır; tetikleyici ve FK korur', async () => {
    const resimId = await resimAc('PPAP paket resmi', 1);
    const id = ((await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi).dosya.id;
    const yol = `/kalite-merkezi/ppap/${String(id)}/paketler`;
    const surum = async () => (await dosyaOku(okur, id)).dosya.surum;
    const yukle = async (icerik: Buffer): Promise<string> => {
      const ozet = createHash('sha256').update(icerik).digest('hex');
      assert.equal((await yaz(yazar, `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') })).statusCode, 200);
      return ozet;
    };
    const pdf = Buffer.from('%PDF-1.4\n% ORN- paket eki\n%%EOF\n');
    const ozet = await yukle(pdf);
    assert.equal((await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/3/ekler`, { ozet, ad: 'onay.pdf', surum: await surum() })).statusCode, 200);

    // Yetki: okur hazırlayamaz, oturumsuz 401; liste boş; yok dosya 404.
    assert.equal((await yaz(okur, yol, { surum: await surum() })).statusCode, 403);
    assert.equal((await yaz(null, yol, { surum: await surum() })).statusCode, 401);
    assert.deepEqual((await oku(okur, yol)).json(), { paketler: [] });
    assert.equal((await oku(okur, '/kalite-merkezi/ppap/999999/paketler')).statusCode, 404);

    const s1 = await surum();
    const p1 = await yaz(yazar, yol, { surum: s1 });
    assert.equal(p1.statusCode, 200, p1.body);
    assert.deepEqual((p1.json() as PpapPaketListesiCevabi).paketler.map((p) => [p.no, p.hazirlayanAd, p.pdfOzeti]), [[1, 'Deneme ppap-yazar', null]]);
    assert.equal(await surum(), s1 + 1, 'paket dosya sürümünü artırır');
    const eski = await yaz(yazar, yol, { surum: s1 });
    assert.deepEqual([eski.statusCode, ileti(eski)], [409, PPAP_ILETILER.surumDegisti]);

    const ilk = (await oku(okur, `${yol}/1`)).json() as PpapPaketCevabi;
    const ogeler = ilk.icerik['ogeler'] as Record<string, PpapIcerikCevabi['icerik']>;
    assert.equal(ilk.icerik['bicim'], 1);
    assert.deepEqual(Object.keys(ogeler).map(Number).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    assert.equal((ilk.icerik['dosya'] as PpapDosyaCevabi).dosya.id, id);
    const ek3 = ogeler['3'];
    assert.deepEqual(ek3?.tur === 'ek' ? ek3.ekler.map((e) => e.ozet) : null, [ozet]);
    // Her öğenin donmuş içeriği o anki okuma ucunun cevabıdır (7, 9, 10, 11, 16 kaynakları dahil); sonrası jsonb ve yalnız-ekleme.
    for (const [n, icerik] of Object.entries(ogeler)) {
      const canli = (await oku(okur, `/kalite-merkezi/ppap/${String(id)}/ogeler/${n}/icerik`)).json() as PpapIcerikCevabi;
      assert.deepEqual(icerik, canli.icerik, `öğe ${n} donmuş içerik okuma ucuyla aynı`);
    }

    // Dondurma: P1'den sonra öğe 13 "gerekmez" ve öğe 3'ün eki kaldırılır; P1 aynı kalır, P2 yeni durumu taşır.
    assert.equal((await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/13`, { durum: 'gerekmez', musteriGeregi: null, aciklama: 'ORN- istenmiyor', surum: await surum() })).statusCode, 200);
    assert.equal((await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/3/ekler/${ozet}/kaldir`, { surum: await surum() })).statusCode, 200);
    assert.deepEqual((await oku(okur, `${yol}/1`)).json(), ilk, 'P1 sonraki değişiklikten etkilenmez');
    assert.equal((await yaz(yazar, yol, { surum: await surum() })).statusCode, 200);
    const ikinci = (await oku(okur, `${yol}/2`)).json() as PpapPaketCevabi;
    const o2 = ikinci.icerik['ogeler'] as Record<string, PpapIcerikCevabi['icerik']>;
    assert.deepEqual(o2['3']?.tur === 'ek' ? o2['3'].ekler : null, []);
    const d2 = ikinci.icerik['dosya'] as PpapDosyaCevabi;
    assert.equal(d2.ogeler.find((x) => x.oge === 13)?.durum, 'gerekmez');
    assert.deepEqual(((await oku(okur, yol)).json() as PpapPaketListesiCevabi).paketler.map((p) => p.no), [2, 1]);

    // Öğeden kaldırılan ekin içeriği paket anahtarına bağlı: sahipsiz temizlik (7 gün) koşsa da P1'in eki iner; P2'de yok.
    await o().sahip.sorgu("UPDATE dosya SET bagsiz_zaman = now() - interval '8 days' WHERE ozet = $1", [ozet]);
    // Dosya modülünün zamanlanmış temizlik işi çekirdeğin iş keşfiyle koşar (başka modülün servisi ithal edilmez).
    const temizlik = (await modulIsleriniKesfet()).find((i) => i.ad === 'dosya-temizlik');
    assert.ok(temizlik, 'dosya-temizlik işi bulunamadı');
    assert.equal(await isiBirKezCalistir(o().vt, temizlik), 'tamam');
    const ind = await oku(okur, `${yol}/1/ekler/3/${ozet}`);
    assert.equal(ind.statusCode, 200, ind.body);
    assert.deepEqual(ind.rawPayload, pdf);
    assert.equal((await oku(okur, `${yol}/2/ekler/3/${ozet}`)).statusCode, 404);
    assert.equal((await oku(okur, `${yol}/9/ekler/3/${ozet}`)).statusCode, 404);
    assert.equal((await oku(okur, `${yol}/1/ekler/7/${ozet}`)).statusCode, 400);
    // Genel KM dosya uçları paket anahtarına ulaşamaz.
    const anahtar = encodeURIComponent(ppapPaketEkKaydi(id, 1, 3));
    assert.equal((await oku(okur, `/kalite-merkezi/dosyalar/${anahtar}`)).statusCode, 400);
    assert.equal((await yaz(yazar, `/kalite-merkezi/dosyalar/${anahtar}/sil`, {})).statusCode, 400);
    assert.equal((await oku(okur, `${yol}/1/ekler/3/${ozet}`)).statusCode, 200, 'genel uç denemesinden sonra paket eki yerinde');
    await ozelRol('ppap_okumasiz_d3a', ['sayfa.kalite-merkezi']);
    const okumasiz = await girisYap('ppap-okumasiz-d3a', 'ppap_okumasiz_d3a');
    assert.equal((await oku(okumasiz, `${yol}/1`)).statusCode, 403);
    assert.equal((await oku(okumasiz, `${yol}/1/ekler/3/${ozet}`)).statusCode, 403);
    assert.equal((await oku(null, yol)).statusCode, 401);

    // Eşzamanlı: aynı sürümle iki paket ya da paket ile ek kaldırma; biri 200 öteki 409, numara tekrar etmez.
    const ikiPaket = await Promise.all([yaz(yazar, yol, { surum: await surum() }), yaz(yazar, yol, { surum: await surum() })]);
    assert.deepEqual(ikiPaket.map((x) => x.statusCode).sort(), [200, 409]);
    const ek2 = await yukle(Buffer.from('%PDF-1.4\n% ORN- yaris\n%%EOF\n'));
    assert.equal((await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/4/ekler`, { ozet: ek2, ad: 'yaris.pdf', surum: await surum() })).statusCode, 200);
    const sy = await surum();
    const [pk, kl] = await Promise.all([yaz(yazar, yol, { surum: sy }), yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/ogeler/4/ekler/${ek2}/kaldir`, { surum: sy })]);
    assert.deepEqual([pk.statusCode, kl.statusCode].sort(), [200, 409]);
    if (pk.statusCode === 200) {
      const no = (pk.json() as PpapPaketListesiCevabi).paketler[0]!.no;
      assert.equal((await oku(okur, `${yol}/${String(no)}/ekler/4/${ek2}`)).statusCode, 200, 'paket kazandıysa eki pakette');
    }
    const nolar = ((await oku(okur, yol)).json() as PpapPaketListesiCevabi).paketler.map((p) => p.no);
    assert.equal(new Set(nolar).size, nolar.length);

    // Bağlar denetim kaydına düşer.
    const denetim = await o().sahip.sorgu<{ ek: { islem: string; ozet: string }[] }>(
      "SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = '/kalite-merkezi/ppap/:id/paketler' AND parametre->>'id' = $1 AND govde ? '_ek' ORDER BY id LIMIT 1", [String(id)]);
    assert.deepEqual(denetim[0]?.ek.map((e) => [e.islem, e.ozet]), [['bagla', ozet]]);

    // Gevşek okuma: bugünkü şemaya uymayan eski biçimli paket satırı 200 döner.
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_ppap_paketi (dosya_id, paket_no, icerik, hazirlayan_id) VALUES ($1, 50, '{\"bicim\": 0, \"eski\": {\"x\": 1}}', $2)", [id, (await o().sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'ppap-yazar'"))!.id]);
    const eskiPaket = await oku(okur, `${yol}/50`);
    assert.equal(eskiPaket.statusCode, 200, eskiPaket.body);
    assert.deepEqual((eskiPaket.json() as PpapPaketCevabi).icerik, { bicim: 0, eski: { x: 1 } });

    // Tetikleyici: içerik değişmez, silinmez, boşaltılmaz; PDF alanları bir kez yazılır. Dosya paketi varken silinmez (RESTRICT).
    const hata = async (sql: string, desen: RegExp) => { await assert.rejects(o().sahip.sorgu(sql, [id]), desen, sql); };
    await hata("UPDATE kalite_merkezi_ppap_paketi SET icerik = '{}' WHERE dosya_id = $1 AND paket_no = 1", /yalnız ekleme/);
    await hata('DELETE FROM kalite_merkezi_ppap_paketi WHERE dosya_id = $1 AND paket_no = 1', /yalnız ekleme/);
    await assert.rejects(o().sahip.sorgu('TRUNCATE kalite_merkezi_ppap_paketi'), /yalnız ekleme/);
    // 4206 D4: PDF yalnız onaylı pakete; onay bir kez, PDF'siz pakete, kimlik ve içerik değişmeden (Risk 22.1 a).
    const onayIle = "onaylayan_id = hazirlayan_id, onaylayan_unvan = 'ORN- unvan', onaylandi = now()";
    await hata("UPDATE kalite_merkezi_ppap_paketi SET pdf_ozeti = repeat('c', 64), pdf_ureten_id = hazirlayan_id, pdf_uretildi = now() WHERE dosya_id = $1 AND paket_no = 2", /yalnız ekleme/);
    await hata('UPDATE kalite_merkezi_ppap_paketi SET onaylayan_id = hazirlayan_id WHERE dosya_id = $1 AND paket_no = 2', /kalite_merkezi_ppap_paketi_onay_butun/);
    // Onaylayansız unvan ya da zaman eklemede de kabul edilmez (tetikleyici yalnız güncellemeyi korur, bunu CHECK tutar).
    for (const ek of ["onaylayan_unvan) VALUES ($1, 98, '{}', (SELECT min(id) FROM kisi), 'ORN- unvan')", "onaylandi) VALUES ($1, 98, '{}', (SELECT min(id) FROM kisi), now())"]) {
      await hata(`INSERT INTO kalite_merkezi_ppap_paketi (dosya_id, paket_no, icerik, hazirlayan_id, ${ek}`, /kalite_merkezi_ppap_paketi_onay_butun/);
    }
    for (const ek of ["icerik = '{}'", 'paket_no = 99', "hazirlama = hazirlama - interval '1 day'", "hazirlayan_unvan = 'ORN- baska'",
      'hazirlayan_id = (SELECT min(id) FROM kisi WHERE id <> hazirlayan_id)', 'dosya_id = (SELECT min(id) FROM kalite_merkezi_ppap_dosyasi WHERE id <> dosya_id)',
      "pdf_ozeti = repeat('c', 64), pdf_ureten_id = hazirlayan_id, pdf_uretildi = now()"]) {
      await hata(`UPDATE kalite_merkezi_ppap_paketi SET ${ek}, ${onayIle} WHERE dosya_id = $1 AND paket_no = 2`, /yalnız ekleme/);
    }
    for (const no of [1, 2]) await o().sahip.sorgu(`UPDATE kalite_merkezi_ppap_paketi SET ${onayIle} WHERE dosya_id = $1 AND paket_no = $2`, [id, no]);
    await hata("UPDATE kalite_merkezi_ppap_paketi SET onaylayan_unvan = 'ORN- yeni' WHERE dosya_id = $1 AND paket_no = 1", /yalnız ekleme/);
    await hata("UPDATE kalite_merkezi_ppap_paketi SET onaylandi = now() - interval '1 day' WHERE dosya_id = $1 AND paket_no = 1", /yalnız ekleme/);
    const pdfYaz = (ozetDeger: string) => o().sahip.sorgu(
      'UPDATE kalite_merkezi_ppap_paketi SET pdf_ozeti = $2, pdf_ureten_id = hazirlayan_id, pdf_uretildi = now() WHERE dosya_id = $1 AND paket_no = 1', [id, ozetDeger]);
    // PDF yazılırken içerik birlikte değiştirilemez.
    await hata("UPDATE kalite_merkezi_ppap_paketi SET icerik = '{}', pdf_ozeti = repeat('c', 64), pdf_ureten_id = hazirlayan_id, pdf_uretildi = now() WHERE dosya_id = $1 AND paket_no = 2", /yalnız ekleme/);
    // PDF yazılırken kimlik ve hazırlama alanları da değişmez (her biri ayrı ret).
    const pdfIle = "pdf_ozeti = repeat('c', 64), pdf_ureten_id = hazirlayan_id, pdf_uretildi = now()";
    for (const ek of ['paket_no = 99', "hazirlama = hazirlama - interval '1 day'", 'hazirlayan_id = (SELECT min(id) FROM kisi WHERE id <> hazirlayan_id)',
      'dosya_id = (SELECT min(id) FROM kalite_merkezi_ppap_dosyasi WHERE id <> dosya_id)']) {
      await hata(`UPDATE kalite_merkezi_ppap_paketi SET ${ek}, ${pdfIle} WHERE dosya_id = $1 AND paket_no = 2`, /yalnız ekleme/);
    }
    // PDF üç alanı birlikte yazılır: yalnız özet yazılamaz.
    await hata("UPDATE kalite_merkezi_ppap_paketi SET pdf_ozeti = repeat('c', 64) WHERE dosya_id = $1 AND paket_no = 2", /kalite_merkezi_ppap_paketi_pdf_butun/);
    await pdfYaz('a'.repeat(64));
    await assert.rejects(pdfYaz('b'.repeat(64)), /yalnız ekleme/);
    // PDF yazılırken ya da sonra onay değişmez.
    for (const ek of ["onaylayan_unvan = 'ORN- yeni'", "onaylandi = onaylandi - interval '1 day'", 'onaylayan_id = (SELECT min(id) FROM kisi WHERE id <> onaylayan_id)']) {
      await hata(`UPDATE kalite_merkezi_ppap_paketi SET ${pdfIle}, ${ek} WHERE dosya_id = $1 AND paket_no = 2`, /yalnız ekleme/);
    }
    await hata("UPDATE kalite_merkezi_ppap_paketi SET onaylandi = now() WHERE dosya_id = $1 AND paket_no = 1", /yalnız ekleme/);
    assert.equal(((await oku(okur, yol)).json() as PpapPaketListesiCevabi).paketler.find((p) => p.no === 1)?.pdfOzeti, 'a'.repeat(64));
    // 4206 D5: gönderim yalnız onaylı ve PDF'li pakete bir kez; müşteri kararı gönderilmiş pakete bir kez; hazırlanan sürüm hiç değişmez.
    const gonderIle = 'gonderen_id = hazirlayan_id, gonderme = now()';
    await hata(`UPDATE kalite_merkezi_ppap_paketi SET ${gonderIle} WHERE dosya_id = $1 AND paket_no = 2`, /yalnız ekleme/);
    await hata('UPDATE kalite_merkezi_ppap_paketi SET gonderen_id = hazirlayan_id WHERE dosya_id = $1 AND paket_no = 1', /kalite_merkezi_ppap_paketi_gonderim_butun/);
    await hata("UPDATE kalite_merkezi_ppap_paketi SET musteri_karari = 'onaylandi', karar_veren_id = hazirlayan_id, karar_zamani = now() WHERE dosya_id = $1 AND paket_no = 1", /yalnız ekleme/);
    // PDF ve gönderim tek UPDATE'te yazılmaz (PDF bloğu gönderimsiz, gönderim bloğu PDF'li eski satır ister).
    await hata(`UPDATE kalite_merkezi_ppap_paketi SET ${pdfIle}, ${gonderIle} WHERE dosya_id = $1 AND paket_no = 2`, /yalnız ekleme/);
    const baskaOnaylayan = 'onaylayan_id = (SELECT min(id) FROM kisi WHERE id <> onaylayan_id)';
    for (const ek of ["icerik = '{}'", "pdf_ozeti = repeat('d', 64)", 'hazirlanan_surum = 7', "onaylayan_unvan = 'ORN- yeni'", baskaOnaylayan,
      "onaylandi = onaylandi - interval '1 day'", 'pdf_ureten_id = (SELECT min(id) FROM kisi WHERE id <> pdf_ureten_id)',
      "musteri_karari = 'onaylandi', karar_veren_id = hazirlayan_id, karar_zamani = now()"]) {
      await hata(`UPDATE kalite_merkezi_ppap_paketi SET ${ek}, ${gonderIle} WHERE dosya_id = $1 AND paket_no = 1`, /yalnız ekleme/);
    }
    await hata('UPDATE kalite_merkezi_ppap_paketi SET hazirlanan_surum = 7 WHERE dosya_id = $1 AND paket_no = 1', /yalnız ekleme/);
    await o().sahip.sorgu(`UPDATE kalite_merkezi_ppap_paketi SET ${gonderIle} WHERE dosya_id = $1 AND paket_no = 1`, [id]);
    await hata("UPDATE kalite_merkezi_ppap_paketi SET gonderme = gonderme - interval '1 day' WHERE dosya_id = $1 AND paket_no = 1", /yalnız ekleme/);
    const kararIle = 'karar_veren_id = hazirlayan_id, karar_zamani = now()';
    await hata(`UPDATE kalite_merkezi_ppap_paketi SET musteri_karari = 'sartli', ${kararIle} WHERE dosya_id = $1 AND paket_no = 1`, /kalite_merkezi_ppap_paketi_karar_butun/);
    await hata(`UPDATE kalite_merkezi_ppap_paketi SET musteri_karari = 'onaylandi', karar_veren_id = hazirlayan_id WHERE dosya_id = $1 AND paket_no = 1`, /kalite_merkezi_ppap_paketi_karar_butun/);
    for (const ek of ["gonderme = gonderme - interval '1 day'", 'gonderen_id = (SELECT min(id) FROM kisi WHERE id <> gonderen_id)', "pdf_ozeti = repeat('d', 64)",
      "icerik = '{}'", 'hazirlanan_surum = 7', baskaOnaylayan, "onaylandi = onaylandi - interval '1 day'", "onaylayan_unvan = 'ORN- yeni'"]) {
      await hata(`UPDATE kalite_merkezi_ppap_paketi SET ${ek}, musteri_karari = 'onaylandi', ${kararIle} WHERE dosya_id = $1 AND paket_no = 1`, /yalnız ekleme/);
    }
    await hata(`UPDATE kalite_merkezi_ppap_paketi SET musteri_karari = 'ret', ${kararIle} WHERE dosya_id = $1 AND paket_no = 1`, /kalite_merkezi_ppap_paketi_karar_butun/);
    const ekle = (sutun: string, deger: string) => `INSERT INTO kalite_merkezi_ppap_paketi (dosya_id, paket_no, icerik, hazirlayan_id, ${sutun}) VALUES ($1, 97, '{}', (SELECT min(id) FROM kisi), ${deger})`;
    await hata(ekle('musteri_karar_notu', "'ORN- not'"), /kalite_merkezi_ppap_paketi_karar_butun/);
    await hata(ekle('musteri_psw_ozeti', "repeat('f', 64)"), /kalite_merkezi_ppap_paketi_karar_butun/);
    await hata(ekle('musteri_karari, karar_veren_id, karar_zamani', "'onaylandi', (SELECT min(id) FROM kisi), now()"), /kalite_merkezi_ppap_paketi_karar_butun/);
    await hata(ekle('gonderme', 'now()'), /kalite_merkezi_ppap_paketi_gonderim_butun/);
    await o().sahip.sorgu(`UPDATE kalite_merkezi_ppap_paketi SET musteri_karari = 'sartli', musteri_karar_notu = 'ORN- not', ${kararIle} WHERE dosya_id = $1 AND paket_no = 1`, [id]);
    for (const ek of ["musteri_karari = 'onaylandi'", "musteri_karar_notu = 'ORN- yeni not'", "musteri_psw_ozeti = repeat('f', 64)", "karar_zamani = karar_zamani - interval '1 day'"]) {
      await hata(`UPDATE kalite_merkezi_ppap_paketi SET ${ek} WHERE dosya_id = $1 AND paket_no = 1`, /yalnız ekleme/);
    }
    // Öteki alt tabloların bağı önce kaldırılır: hatayı paket FK'sı versin.
    await o().sahip.sorgu('DELETE FROM kalite_merkezi_ppap_ogesi WHERE dosya_id = $1', [id]);
    await hata('DELETE FROM kalite_merkezi_ppap_dosyasi WHERE id = $1', /kalite_merkezi_ppap_paketi_dosya/);
    // RESTRICT anahtarı (cekirdek/kisit-restrict.test.ts listesi): sınır katmanında 500 değil 409 BAGIMLI_KAYIT olur.
    const ihlal = kisitIhlali(await o().sahip.sorgu('DELETE FROM kalite_merkezi_ppap_dosyasi WHERE id = $1', [id]).catch((h: unknown) => h));
    assert.equal(ihlal?.hata.kod, 'BAGIMLI_KAYIT');
    assert.equal(ihlal?.hata.durum, 409);
    assert.equal(ihlal?.iz.kisit, 'kalite_merkezi_ppap_paketi_dosya');
    assert.ok(['23503', '23001'].includes(String(ihlal?.iz.pgKodu)));

    // Gönderilen dosyada paket hazırlanmaz.
    const sg = await surum();
    assert.equal((await pswZorla(id, 'gonderildi')).dosya.surum, sg + 1);
    const g = await yaz(yazar, yol, { surum: sg + 1 });
    assert.deepEqual([g.statusCode, ileti(g)], [400, PPAP_ILETILER.gonderildi]);
  });
  test('PPAP-24 değişiklik kayıtları (4206 D2b-2b): öğe 2 parçanın emir ve açık taleplerini taşır; değişiklik okuyamayan yalnız toplamı görür (canlı ve pakette); paket tam dondurur; eski biçim paket okunur; çözücü yoksa bağlı değil', async () => {
    await ozelRol('ppap_dy_okur', ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'degisiklik-yonetimi.talep-ac']);
    const dyOkur = await girisYap('ppap-dy-okur', 'ppap_dy_okur');
    // Listenin ilki dışındaki bir değişiklik işlemi de okumaya yeter (son işlem: ECN teyidi gibi yalnız bir bölümün işlemi).
    await ozelRol('ppap_dy_son', ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', DEGISIKLIK_YONETIMI_ISLEMLERI[DEGISIKLIK_YONETIMI_ISLEMLERI.length - 1]!]);
    const dySon = await girisYap('ppap-dy-son', 'ppap_dy_son');
    const resimId = await resimAc('PPAP D2b-2b resmi', 1);
    const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const yol = `/kalite-merkezi/ppap/${String(d.dosya.id)}`;
    const icerik = async (cerez: string) => {
      const r = await oku(cerez, `${yol}/ogeler/2/icerik`);
      assert.equal(r.statusCode, 200, r.body);
      return (r.json() as PpapIcerikCevabi).icerik as Record<string, unknown>;
    };
    assert.deepEqual(await icerik(dyOkur), { tur: 'degisiklik', bagli: true, toplam: 0, kayitlar: [] }, 'kayıt yoksa boş');
    // Uydurma değişiklik kayıtları (ORN-): parçaya bir emir ve bir açık talep, başka parçaya bir emir.
    const mil = (await o().vt.tx((db) => ornekMalzemeNo(db, 'mil')))!;
    const emir = async (baslik: string, malzeme: number) => {
      const e = (await o().sahip.tek<{ id: number; no: string }>(
        "INSERT INTO degisiklik_yonetimi_emir (baslik, sinif, aciliyet, koordinator_kisi_id) VALUES ($1, 'P2', 'normal', $2) RETURNING id, no", [baslik, yonId]))!;
      await o().sahip.sorgu('INSERT INTO degisiklik_yonetimi_emir_kalemi (emir_id, malzeme_id, sira) VALUES ($1, $2, 1)', [e.id, malzeme]);
      return e.no;
    };
    const e1 = await emir('ORN- delik çapı', flans);
    await emir('ORN- başka parça', mil);
    const t = (await o().sahip.tek<{ id: number; no: string }>(
      "INSERT INTO degisiklik_yonetimi_talep (baslik, aciliyet, acan_kisi_id) VALUES ('ORN- yüzey işlemi', 'normal', $1) RETURNING id, no", [yonId]))!;
    await o().sahip.sorgu('INSERT INTO degisiklik_yonetimi_talep_kalemi (talep_id, malzeme_id, sira) VALUES ($1, $2, 1)', [t.id, flans]);
    type Kayit = { tur: string; no: string; baslik: string; durum: string; kapanis: string | null };
    const ozet = (l: unknown) => (l as Kayit[]).map((x) => [x.tur, x.no, x.baslik, x.durum, x.kapanis]);
    const tam = [['emir', e1, 'ORN- delik çapı', 'acik', null], ['talep', t.no, 'ORN- yüzey işlemi', 'gonderildi', null]];
    const canliTam = await icerik(dyOkur);
    assert.deepEqual([canliTam['bagli'], canliTam['toplam'], ozet(canliTam['kayitlar'])], [true, 2, tam], 'değişiklik okuyan kayıtları görür; başka parçanınki yok');
    assert.deepEqual(ozet((await icerik(yonetici))['kayitlar']), tam);
    assert.deepEqual(ozet((await icerik(dySon))['kayitlar']), tam, 'ilk olmayan değişiklik işlemi de kayıtları gösterir');
    assert.deepEqual(await icerik(okur), { tur: 'degisiklik', bagli: true, toplam: 2 }, 'değişiklik okuyamayan yalnız toplamı görür');
    assert.doesNotMatch((await oku(yazar, `${yol}/ogeler/2/icerik`)).body, /ORN- delik|ORN- yüzey/);
    // Paket tam saklar; okurken okuyana göre süzülür.
    const h = await yaz(yazar, `${yol}/paketler`, { surum: (await dosyaOku(yazar, d.dosya.id)).dosya.surum });
    assert.equal(h.statusCode, 200, h.body);
    const sakli = (await o().sahip.tek<{ icerik: { ogeler: Record<string, Record<string, unknown>> } }>('SELECT icerik FROM kalite_merkezi_ppap_paketi WHERE dosya_id = $1 AND paket_no = 1', [d.dosya.id]))!;
    assert.deepEqual(ozet(sakli.icerik.ogeler['2']!['kayitlar']), tam, 'paket kayıtları tam saklar');
    const paket = async (cerez: string, no: number) => {
      const r = await oku(cerez, `${yol}/paketler/${String(no)}`);
      assert.equal(r.statusCode, 200, r.body);
      return (r.json() as { icerik: { ogeler?: Record<string, Record<string, unknown>> } }).icerik;
    };
    assert.deepEqual(ozet((await paket(dyOkur, 1)).ogeler!['2']!['kayitlar']), tam);
    assert.deepEqual((await paket(okur, 1)).ogeler!['2'], { tur: 'degisiklik', bagli: true, toplam: 2 });
    // Öğe 10 süzmesi aynı noktadan: stok okuyamayan pakette de belge adı görmez (öğe 10 boş olsa da biçim korunur).
    assert.equal((await paket(okur, 1)).ogeler!['10']!['tur'], 'malzeme');
    // Eski biçim (öğe 2'siz, bozuk öğe 2, dizi öğeler) paketler 200 ve olduğu gibi.
    const kisi = (await o().sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'ppap-yazar'"))!.id;
    const eskiler = [
      { bicim: 1, ogeler: { 10: { tur: 'yok' } } },
      { bicim: 1, ogeler: { 2: { tur: 'degisiklik' } } },
      { bicim: 1, ogeler: { 2: null, 3: 'x' } },
      { bicim: 1, ogeler: [1, 2] },
    ];
    for (const [i, eski] of eskiler.entries()) {
      await o().sahip.sorgu('INSERT INTO kalite_merkezi_ppap_paketi (dosya_id, paket_no, icerik, hazirlayan_id) VALUES ($1, $2, $3, $4)', [d.dosya.id, 70 + i, JSON.stringify(eski), kisi]);
      const g = await paket(okur, 70 + i);
      assert.deepEqual(g, i === 1 ? { bicim: 1, ogeler: { 2: { tur: 'degisiklik' } } } : eski);
    }
    // Çözücü bağlı değilse öğe bağlı değil der (kayıt uydurulmaz).
    ppapDegisiklikCozucusuKaydet(null);
    assert.deepEqual(await icerik(dyOkur), { tur: 'degisiklik', bagli: false, toplam: 0, kayitlar: [] });
  });

  test('PPAP-25 paket PDF (4206 D3c-1): yalnız son pakete, yazılabilir dosyada bir kez; eşzamanlı ikinciden biri 409; yalnız PDF türü ve kendi yüklediği; üretme ve indirme stok ve değişiklik okuma ister; ek kaldırma ve sahipsiz temizlik PDF bağına dokunmaz', async () => {
    await ozelRol('ppap_pdf_yazar', ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'kalite-merkezi.yaz', 'sayfa.stok', 'degisiklik-yonetimi.talep-ac']);
    await ozelRol('ppap_pdf_okur', ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'sayfa.stok', 'degisiklik-yonetimi.talep-ac']);
    await ozelRol('ppap_stok_yazar', ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'kalite-merkezi.yaz', 'sayfa.stok']);
    const pdfYazar = await girisYap('ppap-pdf-yazar', 'ppap_pdf_yazar');
    const pdfOkur = await girisYap('ppap-pdf-okur', 'ppap_pdf_okur');
    const stokYazar = await girisYap('ppap-stok-yazar', 'ppap_stok_yazar');
    // Değişiklik okuyan ama stok belgesi okuyamayan yazar da PDF'e erişemez (öğe 10 belge adları süzülmemiş).
    await ozelRol('ppap_dy_yazar', ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'kalite-merkezi.yaz', 'degisiklik-yonetimi.talep-ac']);
    const dyYazar = await girisYap('ppap-dy-yazar', 'ppap_dy_yazar');
    const resimId = await resimAc('PPAP D3c resmi', 1);
    const d = (await yaz(pdfYazar, '/kalite-merkezi/ppap', { resimId, neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const id = d.dosya.id;
    const yol = `/kalite-merkezi/ppap/${String(id)}/paketler`;
    const surum = async () => (await dosyaOku(okur, id)).dosya.surum;
    // 4206 D4: PDF onaylı pakete yazılır; hazırlanan paket kalite (onayla) tarafından onaylanır.
    const onayla = async (no: number) => { const r = await yaz(kalite, `${yol}/${String(no)}/onayla`, {}); assert.equal(r.statusCode, 200, r.body); };
    const hazirla = async (onayli = true) => {
      const r = await yaz(pdfYazar, yol, { surum: await surum() });
      assert.equal(r.statusCode, 200, r.body);
      if (onayli) await onayla((r.json() as PpapPaketListesiCevabi).paketler[0]!.no);
    };
    const yukle = async (cerez: string, icerik: Buffer): Promise<string> => {
      const ozet = createHash('sha256').update(icerik).digest('hex');
      const r = await yaz(cerez, `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
      assert.equal(r.statusCode, 200, r.body);
      return ozet;
    };
    const pdfYaz = (cerez: string | null, no: number, ozet: string) => yaz(cerez, `${yol}/${String(no)}/pdf`, { ozet });
    const pdfAl = (cerez: string | null, no: number) => oku(cerez, `${yol}/${String(no)}/pdf`);
    await hazirla(false);
    const pdf1 = Buffer.from('%PDF-1.4\n% ORN- PPAP P1\n%%EOF\n');
    const o1 = await yukle(pdfYazar, pdf1);

    // Yetki: oturumsuz 401, yalnız oku 403 (uç), KM yazan ama değişiklik okuyamayan 403 (süzülmemiş içerik).
    assert.equal((await pdfYaz(null, 1, o1)).statusCode, 401);
    assert.equal((await pdfYaz(okur, 1, o1)).statusCode, 403);
    const stoksuz = await pdfYaz(stokYazar, 1, o1);
    assert.deepEqual([stoksuz.statusCode, ileti(stoksuz)], [403, PPAP_ILETILER.pdfOkumaIzni]);
    const dyYalniz = await pdfYaz(dyYazar, 1, o1);
    assert.deepEqual([dyYalniz.statusCode, ileti(dyYalniz)], [403, PPAP_ILETILER.pdfOkumaIzni], 'stok okuyamayan PDF yazamaz');
    assert.equal((await pdfYaz(yazar, 1, o1)).statusCode, 403);
    // Tür ve yükleyen: PNG 400, yüklenmemiş özet 400, başkasının yüklediği özet 400; paket ya da dosya yok 404.
    const png = await yukle(pdfYazar, Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8ffbf1e0005fe02fe0def46b80000000049454e44ae426082', 'hex'));
    const onaysiz = await pdfYaz(pdfYazar, 1, o1);
    assert.deepEqual([onaysiz.statusCode, ileti(onaysiz)], [400, PPAP_ILETILER.onaysizPdf], 'onaysız pakete PDF yok');
    await onayla(1);
    assert.equal((await pdfYaz(pdfYazar, 1, png)).statusCode, 400);
    assert.equal((await pdfYaz(pdfYazar, 1, 'a'.repeat(64))).statusCode, 400);
    const baskasi = await yukle(stokYazar, Buffer.from('%PDF-1.4\n% ORN- baskasi\n%%EOF\n'));
    assert.equal((await pdfYaz(pdfYazar, 1, baskasi)).statusCode, 400);
    assert.equal((await pdfYaz(pdfYazar, 9, o1)).statusCode, 404);
    assert.equal((await yaz(pdfYazar, '/kalite-merkezi/ppap/999999/paketler/1/pdf', { ozet: o1 })).statusCode, 404);
    // PDF yokken indirme 404; reddedilenler bağ ve özet bırakmaz.
    assert.deepEqual([(await pdfAl(pdfOkur, 1)).statusCode, ileti(await pdfAl(pdfOkur, 1))], [404, PPAP_ILETILER.pdfYok]);
    const bagSayisi = async (no: number) => (await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM dosya_bagi WHERE modul = 'kalite-merkezi' AND kayit = $1", [`ppap-paket-pdf/${String(id)}/${String(no)}`]))!.n;
    assert.equal(await bagSayisi(1), 0);

    // Son paket değilse 400; son pakete eşzamanlı iki yazmadan biri 200 öteki 409; üçüncü 409; kazananın özeti kalır, tek bağ.
    await hazirla();
    const eski = await pdfYaz(pdfYazar, 1, o1);
    assert.deepEqual([eski.statusCode, ileti(eski)], [400, PPAP_ILETILER.sonPaketDegil]);
    const pdf2 = Buffer.from('%PDF-1.4\n% ORN- PPAP P2 b\n%%EOF\n');
    const o2 = await yukle(pdfYazar, pdf2);
    const ikisi = await Promise.all([pdfYaz(pdfYazar, 2, o1), pdfYaz(pdfYazar, 2, o2)]);
    assert.deepEqual(ikisi.map((r) => r.statusCode).sort(), [200, 409], ikisi.map((r) => r.body).join(' | '));
    const kazanan = ikisi[0]!.statusCode === 200 ? o1 : o2;
    const ucuncu = await pdfYaz(pdfYazar, 2, kazanan === o1 ? o2 : o1);
    assert.deepEqual([ucuncu.statusCode, ileti(ucuncu)], [409, PPAP_ILETILER.pdfVar]);
    assert.equal(await bagSayisi(2), 1);
    const liste = ((await oku(okur, yol)).json() as PpapPaketListesiCevabi).paketler;
    assert.deepEqual(liste.map((p) => [p.no, p.pdfOzeti]), [[2, kazanan], [1, null]]);
    const satir = await o().sahip.tek<{ k: number | null; z: boolean }>(
      'SELECT pdf_ureten_id AS k, pdf_uretildi IS NOT NULL AS z FROM kalite_merkezi_ppap_paketi WHERE dosya_id = $1 AND paket_no = 2', [id]);
    assert.equal(satir?.z, true);
    assert.ok(satir?.k !== null);

    // İndirme: stok ve değişiklik okuyan 200 aynı bayt; yalnız KM okuru ve değişiklik okuyamayan 403.
    const ind = await pdfAl(pdfOkur, 2);
    assert.equal(ind.statusCode, 200, ind.body);
    assert.deepEqual(ind.rawPayload, kazanan === o1 ? pdf1 : pdf2);
    assert.equal((await pdfAl(okur, 2)).statusCode, 403);
    assert.equal((await pdfAl(stokYazar, 2)).statusCode, 403);
    assert.equal((await pdfAl(dyYazar, 2)).statusCode, 403, 'stok okuyamayan PDF indiremez');
    assert.equal((await pdfAl(null, 2)).statusCode, 401);

    // Aynı özet öğe 3'e ek olarak bağlanıp kaldırılır, sahipsiz temizlik koşar: PDF bağı yerinde, iner.
    const ekYolu = `/kalite-merkezi/ppap/${String(id)}/ogeler/3/ekler`;
    assert.equal((await yaz(pdfYazar, ekYolu, { ozet: kazanan, ad: 'ORN- ek.pdf', surum: await surum() })).statusCode, 200);
    assert.equal((await yaz(pdfYazar, `${ekYolu}/${kazanan}/kaldir`, { surum: await surum() })).statusCode, 200);
    await o().sahip.sorgu("UPDATE dosya SET bagsiz_zaman = now() - interval '8 days' WHERE ozet = $1", [kazanan]);
    const temizlik = (await modulIsleriniKesfet()).find((i) => i.ad === 'dosya-temizlik');
    assert.ok(temizlik, 'dosya-temizlik işi bulunamadı');
    assert.equal(await isiBirKezCalistir(o().vt, temizlik), 'tamam');
    assert.equal((await pdfAl(pdfOkur, 2)).statusCode, 200, 'PDF bağı ek kaldırma ve temizlikten sonra da iner');

    // Gönderilen dosyada son pakete de PDF yazılmaz (yanlış PDF düzeltilemezdi).
    await hazirla();
    const o3 = await yukle(pdfYazar, Buffer.from('%PDF-1.4\n% ORN- PPAP P3\n%%EOF\n'));
    await pswZorla(id, 'gonderildi');
    const gonderildi = await pdfYaz(pdfYazar, 3, o3);
    assert.deepEqual([gonderildi.statusCode, ileti(gonderildi)], [400, PPAP_ILETILER.gonderildi]);
    assert.equal(await bagSayisi(3), 0);
  });

  test('PPAP-26 PSW alanları (4206 D4a): müşteri, sipariş no, ağırlık sürümle yazılır ve pakette donar; yalnız aktif müşteri; gönderilen dosyada yazılmaz; müşteri araması yalnız yazana', async () => {
    const firma = async (ad: string, tur: string, aktif = true) => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO musteri_tedarikci_firma (ad, tur, aktif, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id', [ad, tur, aktif, yonId]))!.id;
    const [musteri, ikisi, tedarikci, pasif] = [await firma('ORN- PSW Müşteri', 'musteri'), await firma('ORN- PSW İkisi', 'ikisi'),
      await firma('ORN- PSW Tedarikçi', 'tedarikci'), await firma('ORN- PSW Pasif', 'musteri', false)];
    const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId: await resimAc('PPAP D4 PSW resmi', 1), neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const id = d.dosya.id;
    assert.deepEqual([d.dosya.musteriFirmaId, d.dosya.musteriAd, d.dosya.siparisNo, d.dosya.parcaAgirligiKg], [null, null, null, null], 'yeni dosyada boş');
    const yol = `/kalite-merkezi/ppap/${String(id)}/psw-alanlari`;
    const surum = async () => (await dosyaOku(yazar, id)).dosya.surum;
    const govde = async (ek: Record<string, unknown> = {}) => ({ musteriFirmaId: musteri, siparisNo: 'ORN-SP-001', parcaAgirligiKg: '1.2500', surum: await surum(), ...ek });
    assert.equal((await yaz(null, yol, await govde())).statusCode, 401);
    assert.equal((await yaz(okur, yol, await govde())).statusCode, 403);
    for (const [ek, alan] of [[{ musteriFirmaId: tedarikci }, PPAP_ILETILER.musteriDegil], [{ musteriFirmaId: pasif }, PPAP_ILETILER.musteriPasif],
      [{ musteriFirmaId: 2147480000 }, PPAP_ILETILER.musteriYok]] as const) {
      const r = await yaz(yazar, yol, await govde(ek));
      assert.deepEqual([r.statusCode, ileti(r)], [400, alan], JSON.stringify(ek));
    }
    for (const ek of [{ siparisNo: 'x'.repeat(61) }, { siparisNo: '   ' }, { siparisNo: '' }, { parcaAgirligiKg: '0' }, { parcaAgirligiKg: '-1' },
      { parcaAgirligiKg: '1.23456' }, { parcaAgirligiKg: '1,5' }]) {
      const r = await yaz(yazar, yol, await govde(ek));
      assert.equal(r.statusCode, 400, `${JSON.stringify(ek)} ${r.body}`);
    }
    const r = await yaz(yazar, yol, await govde());
    assert.equal(r.statusCode, 200, r.body);
    const yazilan = (r.json() as PpapDosyaCevabi).dosya;
    assert.equal((await yaz(yazar, yol, { ...(await govde()), surum: 1 })).statusCode, 409, 'eski sürüm');
    assert.deepEqual([yazilan.musteriFirmaId, yazilan.musteriAd, yazilan.siparisNo, yazilan.parcaAgirligiKg], [musteri, 'ORN- PSW Müşteri', 'ORN-SP-001', '1.25']);
    // Kim değiştirdi: gövde denetim kaydına tam girer (Risk 22.1 b).
    const iz = await o().sahip.tek<{ govde: Record<string, unknown> }>(
      "SELECT govde FROM denetim_kaydi WHERE yol = '/kalite-merkezi/ppap/:id/psw-alanlari' AND parametre->>'id' = $1 ORDER BY id DESC LIMIT 1", [String(id)]);
    assert.deepEqual([iz?.govde['musteriFirmaId'], iz?.govde['siparisNo']], [musteri, 'ORN-SP-001']);
    // Paket hazırlanınca alanlar içerikle donar; sonraki değişiklik paketi değiştirmez. Hazırlayanın görevi pakete yazılır.
    await o().sahip.sorgu("UPDATE kisi SET gorev = 'ORN- Kalite Mühendisi' WHERE kullanici_adi = 'ppap-yazar'");
    assert.equal((await yaz(yazar, `/kalite-merkezi/ppap/${String(id)}/paketler`, { surum: await surum() })).statusCode, 200);
    const ikinci = await yaz(yazar, yol, await govde({ musteriFirmaId: ikisi, siparisNo: ' ORN-SP-002 ', parcaAgirligiKg: '3' }));
    assert.equal(ikinci.statusCode, 200, ikinci.body);
    assert.deepEqual([(ikinci.json() as PpapDosyaCevabi).dosya.musteriAd, (ikinci.json() as PpapDosyaCevabi).dosya.parcaAgirligiKg], ['ORN- PSW İkisi', '3'], 'ikisi türü müşteri sayılır; tam sayı noktasız');
    assert.equal((ikinci.json() as PpapDosyaCevabi).dosya.siparisNo, 'ORN-SP-002', 'sipariş no kırpılır');
    const p1 = (await oku(yazar, `/kalite-merkezi/ppap/${String(id)}/paketler/1`)).json() as PpapPaketCevabi;
    const donmus = (p1.icerik as { dosya: PpapDosyaCevabi }).dosya.dosya;
    assert.deepEqual([donmus.musteriAd, donmus.siparisNo, donmus.parcaAgirligiKg], ['ORN- PSW Müşteri', 'ORN-SP-001', '1.25']);
    assert.equal(p1.paket.hazirlayanUnvan, 'ORN- Kalite Mühendisi');
    // Müşteri araması: yalnız aktif müşteri (ve ikisi), tedarikçi ve pasif yok; yalnız yazan.
    const ara = await oku(yazar, '/kalite-merkezi/ppap/musteriler?ara=ORN- PSW');
    assert.equal(ara.statusCode, 200, ara.body);
    assert.deepEqual((ara.json() as PpapMusteriCevabi).musteriler.map((m) => m.ad).sort(), ['ORN- PSW İkisi', 'ORN- PSW Müşteri'].sort());
    assert.equal((await oku(okur, '/kalite-merkezi/ppap/musteriler?ara=ORN')).statusCode, 403);
    assert.equal((await oku(null, '/kalite-merkezi/ppap/musteriler')).statusCode, 401);
    // Temizleme: boş değerler alanı temizler. Gönderilen dosyada PSW alanı yazılmaz.
    const bos = await yaz(yazar, yol, await govde({ musteriFirmaId: null, siparisNo: null, parcaAgirligiKg: null }));
    assert.deepEqual([bos.statusCode, (bos.json() as PpapDosyaCevabi).dosya.musteriAd], [200, null]);
    await pswZorla(id, 'gonderildi');
    const gonderilen = await yaz(yazar, yol, await govde());
    assert.deepEqual([gonderilen.statusCode, ileti(gonderilen)], [400, PPAP_ILETILER.gonderildi]);
  });

  test('PPAP-27 paket onayı (4206 D4a): yalnız onayla yetkisi, son paket, PDF yokken bir kez; ad, görev ve zaman; eşzamanlı ikinciden biri 409; gönderilen dosyada yok; onaysız PDF\'li paket onaylanmaz', async () => {
    const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId: await resimAc('PPAP D4 onay resmi', 1), neden: 'yeni-parca' })).json() as PpapDosyaCevabi;
    const id = d.dosya.id;
    const yol = `/kalite-merkezi/ppap/${String(id)}/paketler`;
    const surum = async () => (await dosyaOku(yazar, id)).dosya.surum;
    const hazirla = async () => { const r = await yaz(yazar, yol, { surum: await surum() }); assert.equal(r.statusCode, 200, r.body); };
    const onayla = (cerez: string | null, no: number) => yaz(cerez, `${yol}/${String(no)}/onayla`, {});
    const liste = async () => ((await oku(okur, yol)).json() as PpapPaketListesiCevabi).paketler;
    const listedeki = async () => ((await oku(okur, '/kalite-merkezi/ppap')).json() as PpapListeCevabi).dosyalar.find((x) => x.id === id)?.onaylar;
    assert.equal((await onayla(kalite, 1)).statusCode, 404, 'paket yok');
    assert.deepEqual(await listedeki(), []);
    await hazirla();
    assert.equal((await onayla(null, 1)).statusCode, 401);
    assert.equal((await onayla(yazar, 1)).statusCode, 403, 'yaz yetkisi onaylayamaz');
    assert.equal((await onayla(okur, 1)).statusCode, 403);
    await hazirla();
    const eski = await onayla(kalite, 1);
    assert.deepEqual([eski.statusCode, ileti(eski)], [400, PPAP_ILETILER.sonPaketOnay]);
    await o().sahip.sorgu("UPDATE kisi SET gorev = 'ORN- Kalite Müdürü' WHERE kullanici_adi = 'ppap-kalite'");
    const ikisi = await Promise.all([onayla(kalite, 2), onayla(kalite, 2)]);
    assert.deepEqual(ikisi.map((r) => r.statusCode).sort(), [200, 409], ikisi.map((r) => r.body).join(' | '));
    const p2 = (await liste()).find((p) => p.no === 2)!;
    assert.deepEqual([p2.onaylayanAd, p2.onaylayanUnvan, typeof p2.onaylandi], ['Deneme ppap-kalite', 'ORN- Kalite Müdürü', 'string']);
    assert.deepEqual([(await liste()).find((p) => p.no === 1)?.onaylayanAd], [null]);
    const tekrar = await onayla(kalite, 2);
    assert.deepEqual([tekrar.statusCode, ileti(tekrar)], [409, PPAP_ILETILER.onayliPaket]);
    assert.deepEqual(await listedeki(), [{ ad: 'Deneme ppap-kalite', zaman: p2.onaylandi, vekaleten: null, ne: null }]);
    // Görevsiz onaylayan: unvan boş kalır, ad yazılır (yönetici).
    await hazirla();
    assert.deepEqual(await listedeki(), [], 'yeni paket onaysızken önceki paketin onaylayanı görünmez');
    const yon = await onayla(yonetici, 3);
    assert.equal(yon.statusCode, 200, yon.body);
    const p3 = (await liste()).find((p) => p.no === 3)!;
    assert.deepEqual([p3.onaylayanAd, p3.onaylayanUnvan], ['Deneme Yönetici', null]);
    // D3c ile D4 arasında onaysız PDF'lenmiş paket onaylanmaz; yol yeni paket (Risk 22.1 a).
    await hazirla();
    await o().sahip.sorgu("ALTER TABLE kalite_merkezi_ppap_paketi DISABLE TRIGGER kalite_merkezi_ppap_paketi_degismez");
    await o().sahip.sorgu("UPDATE kalite_merkezi_ppap_paketi SET pdf_ozeti = repeat('e', 64), pdf_ureten_id = hazirlayan_id, pdf_uretildi = now() WHERE dosya_id = $1 AND paket_no = 4", [id]);
    await o().sahip.sorgu("ALTER TABLE kalite_merkezi_ppap_paketi ENABLE TRIGGER kalite_merkezi_ppap_paketi_degismez");
    const pdfli = await onayla(kalite, 4);
    assert.deepEqual([pdfli.statusCode, ileti(pdfli)], [400, PPAP_ILETILER.onayPdfSonrasi]);
    // Gönderilen dosyada onay yok.
    await hazirla();
    await pswZorla(id, 'gonderildi');
    const gonderilen = await onayla(kalite, 5);
    assert.deepEqual([gonderilen.statusCode, ileti(gonderilen)], [400, PPAP_ILETILER.gonderildi]);
    assert.equal((await liste()).find((p) => p.no === 5)?.onaylayanAd, null);
  });

  // 4206 D5: gönderilebilir dosya: seviye 2, gönderilecek elle öğeler gerekçeyle "gerekmez", 9 proses halkasından (ilk parça), 1 balonlu
  // resimden tamam. Paket yönetici hazırlar, onaylar, PDF'ini yazar (stok ve değişiklik okuması onda).
  const ilkParca = { durum: 'tamam' };
  const d5Cozucu = async () => ({ halkalar: [
    { anahtar: 'rota', durum: 'tamam', ozet: null, yol: null }, { anahtar: 'kontrol', durum: 'tamam', ozet: null, yol: null },
    { anahtar: 'ilk-parca', durum: ilkParca.durum, ozet: null, yol: null }, { anahtar: 'baglama', durum: 'tamam', ozet: null, yol: null },
  ] });
  let d5Pdf = 0;
  async function d5Dosya(ad: string) {
    const d = (await yaz(yazar, '/kalite-merkezi/ppap', { resimId: await resimAc(ad, 1), neden: 'yeni-parca', seviye: 2 })).json() as PpapDosyaCevabi;
    const id = d.dosya.id;
    const yol = `/kalite-merkezi/ppap/${String(id)}`;
    const surum = async () => (await dosyaOku(okur, id)).dosya.surum;
    for (const n of [2, 10, 12, 13, 14]) {
      const r = await yaz(yazar, `${yol}/ogeler/${String(n)}`, { durum: 'gerekmez', musteriGeregi: null, aciklama: 'ORN- müşteri istemiyor', surum: await surum() });
      assert.equal(r.statusCode, 200, r.body);
    }
    const yukle = async (icerik: Buffer): Promise<string> => {
      const ozet = createHash('sha256').update(icerik).digest('hex');
      const r = await yaz(yonetici, `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
      assert.equal(r.statusCode, 200, r.body);
      return ozet;
    };
    const hazirla = async (): Promise<number> => {
      const r = await yaz(yonetici, `${yol}/paketler`, { surum: await surum() });
      assert.equal(r.statusCode, 200, r.body);
      return (r.json() as PpapPaketListesiCevabi).paketler[0]!.no;
    };
    const onayla = async (no: number) => { const r = await yaz(yonetici, `${yol}/paketler/${String(no)}/onayla`, {}); assert.equal(r.statusCode, 200, r.body); };
    const pdf = async (no: number) => {
      d5Pdf += 1;
      const r = await yaz(yonetici, `${yol}/paketler/${String(no)}/pdf`, { ozet: await yukle(Buffer.from(`%PDF-1.4\n% ORN- D5 ${String(d5Pdf)}\n%%EOF\n`)) });
      assert.equal(r.statusCode, 200, r.body);
    };
    const hazir = async () => { const no = await hazirla(); await onayla(no); await pdf(no); return no; };
    const gonder = async (cerez: string | null, s?: number) => yaz(cerez, `${yol}/gonder`, { surum: s ?? await surum() });
    const karar = async (cerez: string | null, g: Record<string, unknown>, s?: number) =>
      yaz(cerez, `${yol}/musteri-karari`, { not: null, ek: null, ...g, surum: s ?? await surum() });
    const liste = async () => ((await oku(okur, `${yol}/paketler`)).json() as PpapPaketListesiCevabi).paketler;
    return { id, yol, surum, yukle, hazirla, onayla, pdf, hazir, gonder, karar, liste };
  }

  test('PPAP-28 gönderim (4206 D5): yalnız onayla yetkisi; son paket onaylı, PDF\'li, eksiksiz (pakette donan hâliyle) ve dosyanın bugünkü sürümünden olmalı; D5 öncesi paket eski sayılır; eşzamanlı ikinciden biri 409; gönderen ve zaman pakette', async () => {
    ppapProsesCozucusuKaydet(d5Cozucu);
    ilkParca.durum = 'yok';
    try {
      const f = await d5Dosya('PPAP D5 gönderim resmi');
      assert.equal(oge(await dosyaOku(okur, f.id), 9).durum, 'bekliyor');
      assert.equal((await f.gonder(null)).statusCode, 401);
      assert.equal((await f.gonder(yazar)).statusCode, 403, 'yaz yetkisi göndermez');
      assert.equal((await f.gonder(okur)).statusCode, 403);
      const red = async (anahtar: keyof typeof PPAP_ILETILER, neden: string) => {
        const s = await f.surum();
        const r = await f.gonder(yonetici, s);
        assert.deepEqual([r.statusCode, ileti(r)], [400, PPAP_ILETILER[anahtar]], `${neden}: ${r.body}`);
        assert.equal(await f.surum(), s, 'reddedilen gönderim sürümü artırmaz');
      };
      await red('gonderPaketYok', 'paket yok');
      const p1 = await f.hazirla();
      await red('gonderOnaysiz', 'onaysız');
      await f.onayla(p1);
      await red('gonderPdfsiz', 'PDF\'siz');
      await f.pdf(p1);
      await red('gonderEksik', 'öğe 9 bekliyor');
      // Risk 23.1 a: canlı dosya sonradan tamamlansa da kapı paketin donmuş içeriğini okur (müşteriye giden PDF eksik sayfalı).
      ilkParca.durum = 'tamam';
      assert.equal(oge(await dosyaOku(okur, f.id), 9).durum, 'tamam');
      await red('gonderEksik', 'canlı tamam, paket eksik');
      // Paketten sonra dosya değişirse (PSW alanları) paket eskidir.
      const p2 = await f.hazir();
      const alan = await yaz(yazar, `${f.yol}/psw-alanlari`, { musteriFirmaId: null, siparisNo: 'ORN-SP-D5', parcaAgirligiKg: null, surum: await f.surum() });
      assert.equal(alan.statusCode, 200, alan.body);
      await red('paketEski', 'paketten sonra değişen dosya');
      // D5 öncesi hazırlanmış paket (sürümü bilinmez) eski sayılır (Risk 23.1 b).
      const p3 = await f.hazir();
      const surumYaz = (deger: string) => o().sahip.sorgu(`UPDATE kalite_merkezi_ppap_paketi SET hazirlanan_surum = ${deger} WHERE dosya_id = $1 AND paket_no = $2`, [f.id, p3]);
      const once = (await o().sahip.tek<{ s: number }>('SELECT hazirlanan_surum AS s FROM kalite_merkezi_ppap_paketi WHERE dosya_id = $1 AND paket_no = $2', [f.id, p3]))!.s;
      assert.equal(once, await f.surum(), 'paket hazırlandığı sürümü taşır');
      await o().sahip.sorgu('ALTER TABLE kalite_merkezi_ppap_paketi DISABLE TRIGGER kalite_merkezi_ppap_paketi_degismez');
      await surumYaz('NULL');
      await o().sahip.sorgu('ALTER TABLE kalite_merkezi_ppap_paketi ENABLE TRIGGER kalite_merkezi_ppap_paketi_degismez');
      await red('paketEski', 'D5 öncesi paket');
      await o().sahip.sorgu('ALTER TABLE kalite_merkezi_ppap_paketi DISABLE TRIGGER kalite_merkezi_ppap_paketi_degismez');
      await surumYaz(String(once));
      await o().sahip.sorgu('ALTER TABLE kalite_merkezi_ppap_paketi ENABLE TRIGGER kalite_merkezi_ppap_paketi_degismez');
      // İçeriği okunamayan (eski ya da bozuk biçim) paket gönderilmez: eksik sayılamaz.
      const icerikYaz = async (icerik: unknown) => {
        await o().sahip.sorgu('ALTER TABLE kalite_merkezi_ppap_paketi DISABLE TRIGGER kalite_merkezi_ppap_paketi_degismez');
        await o().sahip.sorgu('UPDATE kalite_merkezi_ppap_paketi SET icerik = $3 WHERE dosya_id = $1 AND paket_no = $2', [f.id, p3, JSON.stringify(icerik)]);
        await o().sahip.sorgu('ALTER TABLE kalite_merkezi_ppap_paketi ENABLE TRIGGER kalite_merkezi_ppap_paketi_degismez');
      };
      const asil = (await o().sahip.tek<{ icerik: unknown }>('SELECT icerik FROM kalite_merkezi_ppap_paketi WHERE dosya_id = $1 AND paket_no = $2', [f.id, p3]))!.icerik;
      await icerikYaz({ bicim: 0, eski: { x: 1 } });
      await red('gonderEksik', 'okunamayan içerik');
      await icerikYaz(asil);
      assert.equal((await f.gonder(yonetici, (await f.surum()) - 1)).statusCode, 409, 'eski sürüm');
      // Eşzamanlı iki gönderimden biri geçer; dosya Gönderildi, pakette gönderen ve zaman; önceki paketler gönderilmemiş kalır.
      const s = await f.surum();
      const ikisi = await Promise.all([f.gonder(yonetici, s), f.gonder(kalite, s)]);
      assert.deepEqual(ikisi.map((r) => r.statusCode).sort(), [200, 409], ikisi.map((r) => r.body).join(' | '));
      const sonra = await dosyaOku(okur, f.id);
      assert.deepEqual([sonra.dosya.pswDurumu, sonra.dosya.surum, oge(sonra, 18).durum], ['gonderildi', s + 1, 'bekliyor']);
      const liste = await f.liste();
      const gonderen = ikisi[0]!.statusCode === 200 ? 'Deneme Yönetici' : 'Deneme ppap-kalite';
      assert.deepEqual(liste.map((p) => [p.no, p.gonderenAd, typeof p.gonderme, p.musteriKarari, p.musteriPswVar]),
        [[p3, gonderen, 'string', null, false], [p2, null, 'object', null, false], [p1, null, 'object', null, false]]);
      // Gönderilen dosya yeniden gönderilmez; içerik yazılmaz.
      await red('gonderildi', 'ikinci gönderim');
      const e = await yaz(yazar, `${f.yol}/ogeler/3`, { durum: 'tamam', musteriGeregi: null, surum: await f.surum() });
      assert.deepEqual([e.statusCode, ileti(e)], [400, PPAP_ILETILER.gonderildi]);
      // Geri alınan dosyada aynı paket ikinci kez gönderilmez.
      assert.equal((await yaz(kalite, `${f.yol}/psw`, { durum: 'hazirlaniyor', surum: await f.surum() })).statusCode, 200);
      await red('paketGonderildi', 'aynı paket');
      assert.equal((await yaz(okur, `${f.yol}/gonder`, { surum: 1 })).statusCode, 403);
      assert.equal((await yaz(yonetici, '/kalite-merkezi/ppap/999999/gonder', { surum: 1 })).statusCode, 404);
    } finally {
      ilkParca.durum = 'tamam';
      ppapProsesCozucusuKaydet(bosHalka);
    }
  });

  test('PPAP-29 müşteri kararı (4206 D5): yalnız gönderilmiş dosyaya, onayla yetkisiyle; şartlı ve ret not ister; imzalı PSW gönderilen pakete bağlanır ve okur indirir; şartlıdan yeniden sunum; karar bir kez; D5 öncesi gönderilmiş dosyada paketsiz karar, ek 400', async () => {
    ppapProsesCozucusuKaydet(d5Cozucu);
    try {
      const f = await d5Dosya('PPAP D5 karar resmi');
      const p1 = await f.hazir();
      const red = async (r: LightMyRequestResponse, durum: number, anahtar: keyof typeof PPAP_ILETILER | null, neden: string) => {
        assert.equal(r.statusCode, durum, `${neden}: ${r.body}`);
        if (anahtar !== null) assert.equal(ileti(r), PPAP_ILETILER[anahtar], neden);
      };
      await red(await f.karar(yonetici, { karar: 'onaylandi' }), 400, 'kararGonderilmedi', 'gönderilmemiş dosya');
      assert.equal((await f.gonder(yonetici)).statusCode, 200);
      await red(await f.karar(null, { karar: 'onaylandi' }), 401, null, 'oturumsuz');
      await red(await f.karar(yazar, { karar: 'onaylandi' }), 403, null, 'yaz yetkisi');
      await red(await f.karar(okur, { karar: 'onaylandi' }), 403, null, 'okur');
      for (const karar of ['sartli', 'ret']) await red(await f.karar(yonetici, { karar }), 400, 'kararNotu', `${karar} notsuz`);
      for (const g of [{ karar: 'sartli', not: '   ' }, { karar: 'sartli', not: 'x'.repeat(501) }, { karar: 'bekliyor' }, { karar: 'gonderildi' },
        { karar: 'onaylandi', ek: { ozet: 'xyz', ad: 'ORN.pdf' } }, { karar: 'onaylandi', ek: { ozet: 'a'.repeat(64), ad: '' } }]) {
        await red(await f.karar(yonetici, g), 400, null, JSON.stringify(g).slice(0, 80));
      }
      // İmzalı PSW: yüklenmemiş özet ve izinsiz tür reddedilir, işlem geri alınır (dosya Gönderildi, paket kararsız).
      await red(await f.karar(yonetici, { karar: 'onaylandi', ek: { ozet: 'b'.repeat(64), ad: 'ORN- imzali.pdf' } }), 400, null, 'yüklenmemiş ek');
      const metin = await f.yukle(Buffer.from('ORN- düz metin, PDF değil\n'));
      await red(await f.karar(yonetici, { karar: 'onaylandi', ek: { ozet: metin, ad: 'ORN- imzali.txt' } }), 400, null, 'izinsiz tür');
      assert.equal((await dosyaOku(okur, f.id)).dosya.pswDurumu, 'gonderildi');
      assert.equal((await f.liste())[0]?.musteriKarari, null);
      assert.equal((await f.karar(yonetici, { karar: 'sartli', not: 'ORN- not' }, (await f.surum()) - 1)).statusCode, 409, 'eski sürüm');
      // Şartlı onay: not kırpılır, imzalı PSW paketin kaydına bağlanır; okur indirir (aynı bayt).
      const imzali = Buffer.from('%PDF-1.4\n% ORN- müşteri imzalı PSW\n%%EOF\n');
      const ozet = await f.yukle(imzali);
      const s = await f.karar(yonetici, { karar: 'sartli', not: '  ORN- boyut 3 için sapma onayı  ', ek: { ozet, ad: 'ORN- imzali PSW.pdf' } });
      assert.equal(s.statusCode, 200, s.body);
      assert.deepEqual([(s.json() as PpapDosyaCevabi).dosya.pswDurumu, (s.json() as PpapDosyaCevabi).dosya.kapali], ['sartli', false]);
      const k1 = (await f.liste()).find((p) => p.no === p1)!;
      assert.deepEqual([k1.musteriKarari, k1.musteriKararNotu, k1.kararVerenAd, typeof k1.kararZamani, k1.musteriPswVar],
        ['sartli', 'ORN- boyut 3 için sapma onayı', 'Deneme Yönetici', 'string', true]);
      const psw = await oku(okur, `${f.yol}/paketler/${String(p1)}/musteri-psw`);
      assert.equal(psw.statusCode, 200, psw.body);
      assert.deepEqual(psw.rawPayload, imzali);
      assert.equal((await oku(null, `${f.yol}/paketler/${String(p1)}/musteri-psw`)).statusCode, 401);
      assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM dosya_bagi WHERE modul = 'kalite-merkezi' AND kayit = $1",
        [`ppap-musteri-psw/${String(f.id)}/${String(p1)}`]))!.n, 1);
      // Bağ denetim kaydının ekine düşer (kim, hangi dosyayı bağladı).
      const denetim = await o().sahip.sorgu<{ ek: { islem: string; ozet: string }[] }>(
        "SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = '/kalite-merkezi/ppap/:id/musteri-karari' AND parametre->>'id' = $1 AND govde ? '_ek' ORDER BY id", [String(f.id)]);
      assert.deepEqual(denetim.map((d) => d.ek.map((e) => [e.islem, e.ozet])), [[['bagla', ozet]]]);
      // Şartlıda ikinci karar ve doğrudan gönderim yok; yol: Hazırlanıyor'a al, düzelt, yeni paket, gönder.
      await red(await f.karar(yonetici, { karar: 'onaylandi' }), 400, 'kararGonderilmedi', 'şartlıda ikinci karar');
      await red(await f.gonder(yonetici), 400, 'gonderHazirlaniyor', 'şartlıdan doğrudan gönderim');
      assert.equal((await yaz(kalite, `${f.yol}/psw`, { durum: 'hazirlaniyor', surum: await f.surum() })).statusCode, 200);
      const p2 = await f.hazir();
      await red(await oku(okur, `${f.yol}/paketler/${String(p2)}/musteri-psw`), 404, 'musteriPswYok', 'imzasız paket');
      assert.equal((await f.gonder(yonetici)).statusCode, 200);
      // Onay notsuz yazılır, ikinci paketin kendi imzalı PSW'si kendi kaydına bağlanır; dosya kapanır; ilk paketin kararı ve PSW'si yerinde.
      const imzali2 = Buffer.from('%PDF-1.4\n% ORN- ikinci imzalı PSW\n%%EOF\n');
      const ozet2 = createHash('sha256').update(imzali2).digest('hex');
      assert.equal((await yaz(kalite, `/dosyalar/${ozet2}/parca`, { sira: 0, toplam: 1, veri: imzali2.toString('base64') })).statusCode, 200, 'bağlayan kendisi yükler');
      const ok = await f.karar(kalite, { karar: 'onaylandi', ek: { ozet: ozet2, ad: 'ORN- imzali P2.pdf' } });
      assert.equal(ok.statusCode, 200, ok.body);
      assert.deepEqual([(ok.json() as PpapDosyaCevabi).dosya.pswDurumu, (ok.json() as PpapDosyaCevabi).dosya.kapali], ['onaylandi', true]);
      assert.deepEqual((await f.liste()).map((p) => [p.no, p.musteriKarari, p.kararVerenAd, p.musteriPswVar]),
        [[p2, 'onaylandi', 'Deneme ppap-kalite', true], [p1, 'sartli', 'Deneme Yönetici', true]]);
      assert.deepEqual((await oku(okur, `${f.yol}/paketler/${String(p2)}/musteri-psw`)).rawPayload, imzali2);
      assert.deepEqual((await oku(okur, `${f.yol}/paketler/${String(p1)}/musteri-psw`)).rawPayload, imzali);
      await red(await f.karar(yonetici, { karar: 'ret', not: 'ORN- geç' }), 400, 'kapali', 'kapalı dosya');
      await red(await f.gonder(yonetici), 400, 'kapali', 'kapalı dosyada gönderim');
      // Paket kararı bir kez (dosya durumu el ile geri kurulsa da).
      await pswZorla(f.id, 'gonderildi');
      await red(await f.karar(yonetici, { karar: 'ret', not: 'ORN- ikinci' }), 409, 'kararVar', 'ikinci paket kararı');
      assert.equal((await dosyaOku(okur, f.id)).dosya.pswDurumu, 'gonderildi', 'reddedilen karar dosyayı değiştirmez');

      // D5 öncesi gönderilmiş dosya (gönderilmiş paketi yok): karar yalnız dosyaya, imzalı PSW 400 (Risk 23.1 c); eşzamanlı ikiden biri.
      const e = await d5Dosya('PPAP D5 eski gönderim resmi');
      await e.hazir();
      await pswZorla(e.id, 'gonderildi');
      const ekOzet = await e.yukle(Buffer.from('%PDF-1.4\n% ORN- eski imzali\n%%EOF\n'));
      await red(await e.karar(yonetici, { karar: 'ret', not: 'ORN- ret', ek: { ozet: ekOzet, ad: 'ORN.pdf' } }), 400, 'kararPaketsizEk', 'paketsiz ek');
      const es = await e.surum();
      const iki = await Promise.all([e.karar(yonetici, { karar: 'ret', not: 'ORN- ret' }, es), e.karar(kalite, { karar: 'ret', not: 'ORN- ret' }, es)]);
      assert.deepEqual(iki.map((r) => r.statusCode).sort(), [200, 409], iki.map((r) => r.body).join(' | '));
      const ed = await dosyaOku(okur, e.id);
      assert.deepEqual([ed.dosya.pswDurumu, ed.dosya.kapali], ['ret', true]);
      assert.equal((await e.liste())[0]?.musteriKarari, null, 'gönderilmemiş pakete karar yazılmaz');
    } finally {
      ppapProsesCozucusuKaydet(bosHalka);
    }
  });

  test('PPAP-30 PSW ucu (4206 D5): ileri geçişler kapalı (gönderim ve karar kendi komutlarıyla); yalnız Gönderildi ve Şartlıdan Hazırlanıyor\'a geri', async () => {
    const id = ((await yaz(yazar, '/kalite-merkezi/ppap', { resimId: await resimAc('PPAP D5 PSW ucu resmi', 1), neden: 'yeni-parca' })).json() as PpapDosyaCevabi).dosya.id;
    const yol = `/kalite-merkezi/ppap/${String(id)}/psw`;
    const surum = async () => (await dosyaOku(okur, id)).dosya.surum;
    const gec = async (durum: string) => yaz(kalite, yol, { durum, surum: await surum() });
    for (const [bas, hedefler] of [['hazirlaniyor', ['gonderildi', 'onaylandi', 'sartli', 'ret', 'hazirlaniyor']],
      ['gonderildi', ['onaylandi', 'sartli', 'ret', 'gonderildi']], ['sartli', ['gonderildi', 'onaylandi', 'ret', 'sartli']]] as const) {
      if ((await dosyaOku(okur, id)).dosya.pswDurumu !== bas) await pswZorla(id, bas);
      for (const hedef of hedefler) {
        const s = await surum();
        const r = await gec(hedef);
        assert.deepEqual([r.statusCode, ileti(r)], [400, PPAP_ILETILER.pswGecisi], `${bas} -> ${hedef}: ${r.body}`);
        assert.equal(await surum(), s);
      }
      if (bas !== 'hazirlaniyor') {
        const r = await gec('hazirlaniyor');
        assert.equal(r.statusCode, 200, `${bas} -> hazirlaniyor: ${r.body}`);
        assert.equal((r.json() as PpapDosyaCevabi).dosya.pswDurumu, 'hazirlaniyor');
      }
    }
    for (const kapali of ['onaylandi', 'ret']) {
      await pswZorla(id, kapali);
      const r = await gec('hazirlaniyor');
      assert.deepEqual([r.statusCode, ileti(r)], [400, PPAP_ILETILER.kapali], kapali);
    }
    assert.equal((await yaz(yazar, yol, { durum: 'hazirlaniyor', surum: await surum() })).statusCode, 403);
  });

  test('PPAP-31 APQP son paketi (4206 D6): parçanın en yeni dosyasının son paketi; numara, onay, PDF, gönderim ve müşteri kararı adım adım; not ve imzalı PSW gitmez', async () => {
    ppapProsesCozucusuKaydet(d5Cozucu);
    try {
      const f = await d5Dosya('PPAP D6 APQP resmi');
      const son = async () => (await o().vt.tx((db) => parcaninSonPpapDosyasi(db, flans)))!;
      const durum = async () => { const x = await son(); return x.sonPaket === null ? null : { ...x.sonPaket, gonderme: x.sonPaket.gonderme !== null }; };
      assert.equal((await son()).id, f.id, 'en yeni dosya');
      assert.equal(await durum(), null, 'paket yok');
      const p1 = await f.hazirla();
      assert.deepEqual(await durum(), { no: p1, onayli: false, pdfVar: false, gonderme: false, musteriKarari: null }, 'onaysız');
      await f.onayla(p1);
      assert.deepEqual(await durum(), { no: p1, onayli: true, pdfVar: false, gonderme: false, musteriKarari: null }, 'onaylı PDF\'siz');
      await f.pdf(p1);
      assert.deepEqual(await durum(), { no: p1, onayli: true, pdfVar: true, gonderme: false, musteriKarari: null }, 'PDF\'li');
      assert.equal((await f.gonder(yonetici)).statusCode, 200);
      const gonderilen = await son();
      assert.equal(gonderilen.sonPaket?.gonderme, (await f.liste())[0]?.gonderme, 'gönderim zamanı paketinkidir');
      assert.equal(gonderilen.pswDurumu, 'gonderildi');
      const k = await f.karar(yonetici, { karar: 'sartli', not: 'ORN- D6 gizli not' });
      assert.equal(k.statusCode, 200, k.body);
      assert.deepEqual(await durum(), { no: p1, onayli: true, pdfVar: true, gonderme: true, musteriKarari: 'sartli' }, 'karar');
      assert.deepEqual(Object.keys((await son()).sonPaket!).sort(), ['gonderme', 'musteriKarari', 'no', 'onayli', 'pdfVar'], 'not ve imzalı PSW taşınmaz');
      // Şartlıdan yeniden sunum: yeni paket son pakettir, kararsız ve gönderilmemiş.
      const g = await yaz(kalite, `${f.yol}/psw`, { durum: 'hazirlaniyor', surum: await f.surum() });
      assert.equal(g.statusCode, 200, g.body);
      const p2 = await f.hazirla();
      assert.deepEqual(await durum(), { no: p2, onayli: false, pdfVar: false, gonderme: false, musteriKarari: null }, 'yeni paket');
      assert.ok(p2 > p1);
    } finally {
      ppapProsesCozucusuKaydet(bosHalka);
    }
  });
});
