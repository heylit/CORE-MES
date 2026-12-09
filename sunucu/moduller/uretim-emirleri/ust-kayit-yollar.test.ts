import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { emirBaslat, emirBittiDinle, fasonGkkKarariniIsle, hataliKarariVer, uretimEmriAc } from './disari.ts';
import { hataliKaydet } from './hatali-parca.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { adimliIptal, fasonDonusuKaydet, fasonGidis, fasonTamamla, partilereDagit } from './is-emri-servis.ts';
import { emirKapat } from './kapanis.ts';
import { testAcilisKontrolModeli } from './disari.ts';

// 4298: bu dosya geçiş öncesi (eski kontrol modelli) emrin davranışını sınar; yeni emir 'rota' açılır.
testAcilisKontrolModeli('eski');

// 4282 D3 (Risk p3/p4, Test bakışı 1-2): partinin durumunu bitti yapan her yol sonunda üst kaydı kapatır. Her testte üst kaydın bir
// partisi iptal edilir, son parti incelenen yolla biter: üst kayıt sağlamsız biter ve bitiş olayı yalnız partide verilir (üst kayıt için
// bitiş dinleyicisi çağrılmaz; stok, sevkiyat ve kapanış partinin bitişinden yazar). Kol katılması üst kaydın partisini kapatmaz (partiler
// kol değildir, üst kayıttan kol ayrılmaz), sipariş iptali yalnız kök emre dokunur (siparis-acilisi.test.ts). Veriler uydurmadır.
describe('4282 üst kayıt: son partiyi kapatan yollar (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yonetici: Kullanici;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let firma = 0;
  let projeId = 0;
  let sayac = 0;
  const biten: number[] = [];
  let birak: (() => void) | undefined;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  async function istasyon(tip: string): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`UKYM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`UKYI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id, tip]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`UKYMK${sayac}`, 'Tezgah', ist]))!.id;
  }
  const ic = (sira: number, makine: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine },
    ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const fason = (sira: number): IsEmriGirdisi => ({ ...ic(sira, 0), ad: `Fason ${sira}`, kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3 });
  const satir = async (id: number) => (await o().sahip.tek<{ durum: string; saglam: number | null; ustKayit: boolean; baslama: boolean; bitis: boolean }>(
    `SELECT durum, saglam_adet AS saglam, ust_kayit AS "ustKayit", baslama IS NOT NULL AS baslama, bitis IS NOT NULL AS bitis FROM uretim_emri WHERE id = $1`, [id]))!;
  const adimlari = async (id: number) => o().sahip.sorgu<{ id: number; tur: string; durum: string }>(
    'SELECT id, tur, durum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id]);
  // Emir açılır, iki partiye dağıtılır (üst kayıt), birinci parti iptal edilir; ikinci parti incelenen yolla kapanacaktır.
  const ustKayit = async (isEmirleri: IsEmriGirdisi[], adet = 2): Promise<{ ust: number; parti: number }> => {
    const { uretimEmriId: ust } = await tx((db) => uretimEmriAc(db, yonetici, { malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri, projeId }));
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [ust]))!.surum;
    const d = await tx((db) => partilereDagit(db, yonetici, ust, { surum, partiler: [{ adet: adet / 2 }, { adet: adet / 2 }] }));
    assert.equal((await satir(ust)).ustKayit, true);
    const [x1, x2] = d.altEmirIdleri as [number, number];
    await tx((db) => adimliIptal(db, yonetici, x1));
    assert.equal((await satir(ust)).durum, 'planli', 'bir parti açıkken üst kayıt açık');
    biten.length = 0;
    return { ust, parti: x2 };
  };
  const kapandi = async (ust: number, parti: number): Promise<void> => {
    assert.equal((await satir(parti)).durum, 'bitti', 'parti bu yolla bitti');
    assert.deepEqual(await satir(ust), { durum: 'bitti', saglam: 0, ustKayit: true, baslama: true, bitis: true }, 'üst kayıt sağlamsız biter');
    assert.deepEqual(biten, [parti], 'bitiş olayı yalnız partide; üst kayıt için bitiş dinleyicisi çağrılmaz');
  };

  before(async () => {
    ortam = await testVeritabaniKur('uretim_ust_kayit_yollar');
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.UKY', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('UKY-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    firma = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('UKY-HN', 'Deneme hatası', 900)");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('UKY-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('uky-dnm-1', 'mamul', 'UKY-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'uky-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    birak = emirBittiDinle((_db, olay) => { biten.push(olay.uretimEmriId); return Promise.resolve(); });
  });
  after(async () => { birak?.(); await ortam?.kaldir(); });

  // Kontrolsüz fason adımının arkasına kontrol adımı girmez (3708): son adım fasondur, dönüş ve tamamlama emri bitirir.
  test('fasonTamamla: son partinin fason adımı tamamlanınca üst kayıt biter', async () => {
    const { ust, parti } = await ustKayit([{ ...fason(1), kontrolTuru: 'kontrolsuz' }]);
    const [f] = await adimlari(parti);
    assert.deepEqual((await adimlari(parti)).map((a) => a.tur), ['rota'], 'kontrol adımı yok');
    await tx((db) => fasonGidis(db, yonetici, parti, f!.id, 1));
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, parti, f!.id, 1, 0));
    await tx((db) => fasonTamamla(db, yonetici, parti, f!.id));
    await kapandi(ust, parti);
  });

  test('hatalı parça kararı (ayrılanı kapat): son partinin tek adımındaki bütün parça reddedilince parti biter, üst kayıt biter', async () => {
    const m = await istasyon('talasli');
    const { ust, parti } = await ustKayit([ic(1, m)]);
    const [a] = await adimlari(parti);
    await tx((db) => emirBaslat(db, yonetici, parti));
    const h = await tx((db) => hataliKaydet(db, yonetici.id, parti, { isEmriId: a!.id, hurdaNedeniKodu: 'UKY-HN', adet: 1, aciklama: null }));
    assert.equal(h.hedefEmir.id, parti, 'bütün parça hatalı: kol açılmaz');
    await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'red', not: null, ncrKimlik: null }));
    await kapandi(ust, parti);
  });

  test('emirKapat: hatalı parçayla duran son parti planlamada kapatılınca sağlamsız biter, üst kayıt biter', async () => {
    const [m1, m2] = [await istasyon('talasli'), await istasyon('talasli')];
    const { ust, parti } = await ustKayit([ic(1, m1), ic(2, m2)]);
    const [a] = await adimlari(parti);
    await tx((db) => emirBaslat(db, yonetici, parti));
    const h = await tx((db) => hataliKaydet(db, yonetici.id, parti, { isEmriId: a!.id, hurdaNedeniKodu: 'UKY-HN', adet: 1, aciklama: null }));
    await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'red', not: null, ncrKimlik: null }));
    assert.equal((await satir(parti)).durum, 'planli', 'ikinci adım bekliyor: parti durdu');
    assert.equal((await satir(ust)).durum, 'planli');
    biten.length = 0;
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [parti]))!.surum;
    await tx((db) => emirKapat(db, yonetici, parti, surum));
    await kapandi(ust, parti);
  });

  // Fason adımının arkasına otomatik GKK adımı girer (3809); partiler bu adımı da taşır.
  test('kontrol adımı (fason GKK kararı): son partinin GKK adımı kapanınca parti biter, üst kayıt biter', async () => {
    const { ust, parti } = await ustKayit([fason(1)]);
    const adimlar = await adimlari(parti);
    assert.deepEqual(adimlar.map((a) => a.tur), ['rota', 'ek'], 'fason arkasında GKK adımı');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 1 WHERE id = $1", [adimlar[0]!.id]);
    const k = await tx((db) => fasonGkkKarariniIsle(db, yonetici.id, adimlar[0]!.id, { saglamToplam: 1, bekleyen: 0 }));
    assert.equal(k.kapandi, true);
    await kapandi(ust, parti);
  });
});
