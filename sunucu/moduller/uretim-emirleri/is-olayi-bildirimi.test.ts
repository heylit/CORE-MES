import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, uretimEmriAc } from './disari.ts';
import { acilanEmirEpostasi, tamamlananEmirEpostasi } from './emir-epostasi-kurallar.ts';
import { hataliKarariVer, hataliKaydet } from './hatali-parca.ts';
import { birlesmePlani, partiyiBol, rotaBekleyenEmirAc, rotasizEmirAc } from './is-emri-servis.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
import type { IsEmriGirdisi } from './disari.ts';

// 3596: adım bitince sıradaki adımın istasyonuna atanmış kişilere, emir bitince planlamaya bildirim; ikisi de varsayılan kapalı,
// bitiren kendisi almaz. Adlar uydurmadır (ORN-).
interface Satir { tur: string; kisiId: number; baslik: string; metin: string | null }

describe('uretim-emirleri gerçekleşen iş olayları bildirimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0, projeId = 0, tipId = 0, urunNo = 0, rev = 0, sayac = 0, taban = 0;
  let planlama: Kullanici;
  let operator: Kullanici;
  let sonrakiOperator: Kullanici;
  let baskaOperator: Kullanici;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  const tabanAl = async (): Promise<void> => { taban = (await o().vt.tek<{ n: number }>('SELECT coalesce(max(id), 0)::int AS n FROM bildirim_kaydi'))!.n; };
  const satirlar = (tur: string): Promise<Satir[]> => o().vt.sorgu<Satir>(
    'SELECT tur, kisi_id AS "kisiId", baslik, metin FROM bildirim_kaydi WHERE tur = $1 AND id > $2 ORDER BY id', [tur, taban]);

  async function kisi(kullaniciAdi: string, rolKodu: string): Promise<Kullanici> {
    const rol = (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]))!.id;
    const yon = (await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    const k = await tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `ORN ${kullaniciAdi}`, kullaniciAdi, parola: 'dogru-parola-1' });
      await rolAta(db, yoneticiId, yeni, rol);
      await rolAl(db, yoneticiId, yeni, yon);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    return k;
  }
  // İstasyon, makinesi ve bugün atanmış kişileri.
  async function makine(atananlar: readonly number[], tip = 'talasli'): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`IOB${sayac}`, 'ORN Merkez']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`IOBI${sayac}`, `ORN-Istasyon ${sayac}`, im?.id, tip]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    for (const k of atananlar) await o().sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2020-01-01', 100)", [ist, k]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`IOBM${sayac}`, 'ORN Tezgah', ist]))!.id;
  }
  const adim = (sira: number, makineId: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `ORN Adim ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    onculler: sira === 1 ? [] : [{ opNo: (sira - 1) * 10, tur: 'bekleyen', devirAdedi: null }],
  });
  async function emir(): Promise<{ id: number; ie1: number; ie2: number }> {
    const r = await tx(async (db) => uretimEmriAc(db, planlama, {
      malzemeNo: urunNo, adet: 5, teslim: null, kaynakRotaRevizyonId: rev, projeId,
      isEmirleri: [adim(1, await makine([operator.id])), adim(2, await makine([sonrakiOperator.id]))],
    }));
    const [ie1, ie2] = r.isEmriIdleri as [number, number];
    return { id: r.uretimEmriId, ie1, ie2 };
  }

  before(async () => {
    ortam = await testVeritabaniKur('ue_is_olayi_bildirimi');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.IOB', 'ORN proje', $1) RETURNING id", [yoneticiId]))!.id;
    planlama = await kisi('planlama_proje', 'planlama_proje');
    operator = await kisi('operator', 'operator');
    sonrakiOperator = await kisi('operator2', 'operator');
    baskaOperator = await kisi('operator3', 'operator');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('IOB-T', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('IOB-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('iob-dnm-1', 'mamul', 'IOB-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'iob-dnm-1', com: { ad: 'ORN mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('olay kapalıyken adım ve emir bitişi bildirim yazmaz (3478-2 a)', async () => {
    await tabanAl();
    const e = await emir();
    await tx((db) => emirBaslat(db, operator, e.id, undefined, undefined, e.ie1));
    await tx((db) => emirBitir(db, operator, e.id, undefined, undefined, e.ie1));
    assert.deepEqual(await satirlar('uretim-emirleri.adim-tamamlandi'), []);
  });

  test('açıkken: adım bitince yalnız sıradaki istasyona atanan alır; son adımda emir tamamlandı planlamaya gider', async () => {
    await tx((db) => butunOlaylariVeEskiKademeleriAc(db, yoneticiId));
    await tabanAl();
    const e = await emir();
    await tx((db) => emirBaslat(db, operator, e.id, undefined, undefined, e.ie1));
    await tx((db) => emirBitir(db, operator, e.id, 5, undefined, e.ie1));
    const adimlar = await satirlar('uretim-emirleri.adim-tamamlandi');
    assert.deepEqual(adimlar.map((x) => x.kisiId), [sonrakiOperator.id], 'bitiren, başka istasyonun operatörü ve planlama almaz');
    assert.match(adimlar[0]!.baslik, /: op 10 bitti, sıra op 20$/);
    assert.match(adimlar[0]!.metin ?? '', /5 sağlam\. Sıradaki adım: ORN Adim 2, ORN-Istasyon \d+\.$/);
    assert.deepEqual(await satirlar('uretim-emirleri.emir-tamamlandi'), []);

    await tx((db) => emirBaslat(db, sonrakiOperator, e.id, undefined, undefined, e.ie2));
    await tx((db) => emirBitir(db, sonrakiOperator, e.id, 5, undefined, e.ie2));
    assert.equal((await satirlar('uretim-emirleri.adim-tamamlandi')).length, 1, 'son adım adım bildirimi vermez');
    const emirler = await satirlar('uretim-emirleri.emir-tamamlandi');
    assert.ok(emirler.some((x) => x.kisiId === planlama.id), JSON.stringify(emirler));
    assert.ok(!emirler.some((x) => [operator.id, sonrakiOperator.id, baskaOperator.id].includes(x.kisiId)));
    assert.match(emirler[0]!.metin ?? '', /^5 \/ 5 sağlam, proje ORN\.IOB\.$/);
  });

  // 5439: karar bekleyen parçası olan emir adımları bitse de tamamlanmış değildir; son iki karar aynı anda verilse de haber bir kez gider.
  test('5439: emir tamamlandı haberi son hatalı parça sonuçlanınca, bir kez ve toplam adetle gider', async () => {
    await tx((db) => butunOlaylariVeEskiKademeleriAc(db, yoneticiId));
    await o().sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('IOB-HN', 'ORN neden', 900)");
    await makine([], 'kalite');
    const yonetici = (await tx((db) => kullaniciYukle(db, yoneticiId)))!;
    for (let tekrar = 0; tekrar < 3; tekrar += 1) {
      const e = await emir();
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE id = $1", [e.ie2]);
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri_onculu SET tur = 'akisli', devir_adedi = 1 WHERE is_emri_id = $1", [e.ie2]);
      await tx((db) => emirBaslat(db, operator, e.id, undefined, undefined, e.ie1));
      const kayitlar: number[] = [];
      for (let n = 0; n < 2; n += 1) kayitlar.push((await tx((db) => hataliKaydet(db, operator.id, e.id, { isEmriId: e.ie1, hurdaNedeniKodu: 'IOB-HN', adet: 1, aciklama: null }))).kayitId);
      await tx((db) => emirBitir(db, operator, e.id, 3, undefined, e.ie1));
      await tabanAl();
      await tx((db) => emirBaslat(db, sonrakiOperator, e.id, undefined, undefined, e.ie2));
      await tx((db) => emirBitir(db, sonrakiOperator, e.id, 3, undefined, e.ie2));
      assert.deepEqual(await satirlar('uretim-emirleri.emir-tamamlandi'), [], 'iki parça karar bekliyor');
      await Promise.all(kayitlar.map((k) => tx((db) => hataliKarariVer(db, yonetici, k, { karar: 'hurda', not: null, ncrKimlik: null }))));
      const gelen = (await satirlar('uretim-emirleri.emir-tamamlandi')).filter((x) => x.kisiId === planlama.id);
      assert.deepEqual(gelen.map((x) => x.metin), ['3 / 5 sağlam, proje ORN.IOB.']);
    }
  });

  test('5439: son adımda kalanı da hatalı çıkıp kabul edilen emrin haberi, önceden ayrılan parça hurda olunca bir kez gider', async () => {
    await tx((db) => butunOlaylariVeEskiKademeleriAc(db, yoneticiId));
    await o().sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('IOB-HN3', 'ORN neden', 902)");
    await makine([], 'kalite');
    const yonetici = (await tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const kabul = (kayit: number, karar: 'kabul' | 'hurda') => tx((db) => hataliKarariVer(db, yonetici, kayit, { karar, not: null, ncrKimlik: null }));
    const ayir = async (id: number, isEmriId: number, adet: number) => (await tx((db) => hataliKaydet(db, operator.id, id, { isEmriId, hurdaNedeniKodu: 'IOB-HN3', adet, aciklama: null }))).kayitId;
    const e = await emir();
    await tx((db) => emirBaslat(db, operator, e.id, undefined, undefined, e.ie1));
    const onceki = await ayir(e.id, e.ie1, 2);
    await tx((db) => emirBitir(db, operator, e.id, 3, undefined, e.ie1));
    await tabanAl();
    await tx((db) => emirBaslat(db, sonrakiOperator, e.id, undefined, undefined, e.ie2));
    await kabul(await ayir(e.id, e.ie2, 3), 'kabul');
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [e.id]))!.durum, 'bitti');
    assert.deepEqual(await satirlar('uretim-emirleri.emir-tamamlandi'), [], 'iki parça karar bekliyor');
    await kabul(onceki, 'hurda');
    const gelen = (await satirlar('uretim-emirleri.emir-tamamlandi')).filter((x) => x.kisiId === planlama.id);
    assert.deepEqual(gelen.map((x) => x.metin), ['3 / 5 sağlam, proje ORN.IOB.']);
  });

  test('5439: planlamanın ayırdığı kolun içinde hatalı parça beklerken biten ana emrin haberi parça sonuçlanınca gider', async () => {
    await tx((db) => butunOlaylariVeEskiKademeleriAc(db, yoneticiId));
    await o().sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('IOB-HN2', 'ORN neden', 901) ON CONFLICT DO NOTHING");
    await makine([], 'kalite');
    const yonetici = (await tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const e = await emir();
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!.surum;
    await tx((db) => partiyiBol(db, planlama, e.id, { adimSira: 1, adet: 2, birlesmeOpNo: 20, surum }));
    const kolu = (await o().sahip.tek<{ id: number; surum: number }>('SELECT id, surum FROM uretim_emri WHERE ust_emir_id = $1', [e.id]))!;
    const kol = kolu.id;
    await tx((db) => birlesmePlani(db, planlama, kol, { birlesmeOpNo: null, surum: kolu.surum }));
    const isler = async (id: number) => o().sahip.sorgu<{ id: number; op: number }>("SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur = 'rota' ORDER BY sira", [id]);
    const [k1, k2] = await isler(kol);
    await o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri k SET istasyon_id = a.istasyon_id, makine_id = a.makine_id FROM uretim_emirleri_is_emri a WHERE a.uretim_emri_id = $1 AND k.uretim_emri_id = $2 AND k.op_no = a.op_no`, [e.id, kol]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1) WHERE id = $1', [kol]);
    await tabanAl();
    await tx((db) => emirBaslat(db, operator, kol, undefined, undefined, k1!.id));
    await tx((db) => emirBitir(db, operator, kol, 2, undefined, k1!.id));
    await tx((db) => emirBaslat(db, sonrakiOperator, kol, undefined, undefined, k2!.id));
    const h = await tx((db) => hataliKaydet(db, operator.id, kol, { isEmriId: k2!.id, hurdaNedeniKodu: 'IOB-HN2', adet: 1, aciklama: null }));
    await tx((db) => emirBitir(db, sonrakiOperator, kol, 1, undefined, k2!.id));
    await tx((db) => emirBaslat(db, operator, e.id, undefined, undefined, e.ie1));
    await tx((db) => emirBitir(db, operator, e.id, 3, undefined, e.ie1));
    await tx((db) => emirBaslat(db, sonrakiOperator, e.id, undefined, undefined, e.ie2));
    await tx((db) => emirBitir(db, sonrakiOperator, e.id, 3, undefined, e.ie2));
    await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'hurda', not: null, ncrKimlik: null }));
    const gelen = JSON.stringify((await satirlar('uretim-emirleri.emir-tamamlandi')).filter((x) => x.kisiId === planlama.id));
    const { emir_no: no } = (await o().sahip.tek<{ emir_no: string }>('SELECT emir_no FROM uretim_emri WHERE id = $1', [e.id]))!;
    assert.match(gelen, new RegExp(`${no}(?!/)`), gelen);
  });

  test('UE-EP-1 (4686): açılan emir üç yolda da planlamaya bir kez haberdir; açan almaz; kol ve SmartES emri haber vermez; tamamlanan emrin e-postası istenen ve sağlam adedi taşır', async () => {
    interface Mail { kisiId: number; baslik: string; kayitNo: string | null; ayrinti: Record<string, unknown> | null }
    const POSTA = { TMIV2_POSTA_SUNUCUSU: '127.0.0.1:1', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok' };
    const onceki = { ...process.env };
    const digerPlanlama = await kisi('planlama2', 'planlama_proje');
    const mailler = (tur: string, id: number) => o().sahip.sorgu<Mail>(
      `SELECT b.kisi_id AS "kisiId", q.baslik, q.kayit_no AS "kayitNo", q.ayrinti FROM bildirim_kaydi b JOIN bildirim_eposta_kuyrugu q ON q.bildirim_id = b.id
        WHERE b.tur = $1 AND b.tekil_anahtar LIKE '%emir:' || $2 AND b.kisi_id = ANY ($3)`, [tur, id, [planlama.id, digerPlanlama.id]]);
    const no = async (id: number) => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const ayrinti = (basliklar: string[], ...hucreler: string[]) => ({ kalemler: { basliklar, toplam: 1, satirlar: [{ kod: 'IOB-DNM-00001', ad: 'ORN mamul', hucreler }] } });
    Object.assign(process.env, POSTA);
    await tx((db) => butunOlaylariVeEskiKademeleriAc(db, yoneticiId));
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', '\"kurum-ici\"', $1), ('uretim-emirleri.rotasiz-emir', 'true', $1)", [yoneticiId]);
    await o().sahip.sorgu("INSERT INTO bildirim_eposta_tetikleyici (tur, eposta, zaman, degistiren_kisi_id) VALUES ('uretim-emirleri.emir-acildi', true, 'hemen', $1), ('uretim-emirleri.emir-tamamlandi', true, 'hemen', $1)", [yoneticiId]);
    try {
      const baslik = { malzemeNo: urunNo, adet: 1200, teslim: '2027-01-20', projeId };
      const rotali = await emir();
      const rotasiz = (await tx((db) => rotasizEmirAc(db, planlama, baslik))).uretimEmriId;
      const bekleyen = (await tx((db) => rotaBekleyenEmirAc(db, planlama, baslik))).uretimEmriId;
      const beklenen = (kayitNo: string, ...x: string[]) => [{ kisiId: digerPlanlama.id, baslik: 'Üretim emri açıldı', kayitNo, ayrinti: { islemYapan: 'ORN planlama_proje', ...ayrinti(['Parça', 'Miktar', 'Teslim'], ...x) } }];
      assert.deepEqual(await mailler('uretim-emirleri.emir-acildi', rotali.id), beklenen(await no(rotali.id), '5 adet', '-'));
      for (const id of [rotasiz, bekleyen]) {
        const [b] = beklenen(await no(id), '1.200 adet', '20.01.2027');
        assert.deepEqual(await mailler('uretim-emirleri.emir-acildi', id), [{ ...b, ayrinti: { ...b!.ayrinti, sonTarih: '2027-01-20' } }]);
      }
      const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [rotali.id]))!.surum;
      const kol = await tx((db) => partiyiBol(db, planlama, rotali.id, { adimSira: 1, adet: 2, surum, birlesmeOpNo: 20 }));
      assert.deepEqual(await mailler('uretim-emirleri.emir-acildi', kol.altEmirId), []);
      const smartes = await tx(async (db) => {
        const isEmirleri = [adim(1, await makine([]))];
        return smartesYazariyla(db, () => uretimEmriAc(db, planlama, { ...baslik, smartesNo: 'ORN-SM1', kaynakRotaRevizyonId: rev, isEmirleri }));
      });
      assert.deepEqual(await mailler('uretim-emirleri.emir-acildi', smartes.uretimEmriId), []);

      // Satış siparişine bağlı emir sipariş numarasını, kendi teslimi yoksa kalemin terminini taşır.
      const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const siparisId = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
         VALUES ('SS-2027-901', 'onayli', $1, '2027-01-02', '2027-03-04', 20, $2, $2, '2027-01-02T09:00:00Z') RETURNING id`, [firma, yoneticiId]))!.id;
      const siparisSatiriId = (await o().sahip.tek<{ id: number }>(
        'INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 5, 5) RETURNING id', [siparisId, urunNo]))!.id;
      const siparisProjesi = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO projeler_proje (kod, ad, siparis_id, olusturan_id) VALUES ('ORN.IOB.S', 'ORN sipariş projesi', $1, $2) RETURNING id", [siparisId, yoneticiId]))!.id;
      const siparisli = (await tx((db) => rotasizEmirAc(db, planlama, { malzemeNo: urunNo, adet: 5, teslim: null, projeId: siparisProjesi, siparisSatiriId }))).uretimEmriId;
      assert.deepEqual((await mailler('uretim-emirleri.emir-acildi', siparisli)).map((x) => [x.ayrinti?.bagliKayit, x.ayrinti?.sonTarih]), [['SS-2027-901', '2027-03-04']]);

      const biten = await emir();
      for (const [k, ie] of [[operator, biten.ie1], [sonrakiOperator, biten.ie2]] as const) {
        await tx((db) => emirBaslat(db, k, biten.id, undefined, undefined, ie));
        await tx((db) => emirBitir(db, k, biten.id, 5, undefined, ie));
      }
      const son = await mailler('uretim-emirleri.emir-tamamlandi', biten.id);
      assert.deepEqual(son.map((x) => x.kisiId).sort((a, b) => a - b), [planlama.id, digerPlanlama.id].sort((a, b) => a - b));
      assert.deepEqual({ ...son[0], kisiId: 0 }, {
        kisiId: 0, baslik: 'Üretim emri tamamlandı', kayitNo: await no(biten.id), ayrinti: { islemYapan: 'ORN operator2', ...ayrinti(['Parça', 'İstenen', 'Sağlam'], '5 adet', '5 adet') },
      });
    } finally {
      for (const d of Object.keys(POSTA)) { if (onceki[d] === undefined) delete process.env[d]; else process.env[d] = onceki[d]; }
    }
  });

  test('5377: emir açıldı ve tamamlandı bildirimi emrin kendisini açar; alan herkes açabilir (bütün roller), emri okuyamayan bugünkü reddi alır', async () => {
    await tx((db) => butunOlaylariVeEskiKademeleriAc(db, yoneticiId));
    const app = await uygulamaKur({ vt: o().vt, ayar: o().ayar, kimlik: kimlikCozucu(o().vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    try {
      const adlar = new Map([[yoneticiId, 'yonetici'], [planlama.id, 'planlama_proje'], [operator.id, 'operator'], [sonrakiOperator.id, 'operator2']]);
      for (const r of await o().vt.sorgu<{ kod: string }>("SELECT kod FROM rol WHERE kod <> 'yonetici' ORDER BY kod")) adlar.set((await kisi(`rol_${r.kod}`, r.kod)).id, `rol_${r.kod}`);
      const ac = async (kisiId: number, yol: string) => {
        const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: adlar.get(kisiId), parola: 'dogru-parola-1' } });
        assert.equal(g.statusCode, 200, g.body);
        return app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: String(g.headers['set-cookie']).split(';')[0] ?? '' } });
      };
      const e = await emir();
      for (const [k, ie] of [[operator, e.ie1], [sonrakiOperator, e.ie2]] as const) {
        await tx((db) => emirBaslat(db, k, e.id, undefined, undefined, ie));
        await tx((db) => emirBitir(db, k, e.id, 5, undefined, ie));
      }
      for (const tur of ['uretim-emirleri.emir-acildi', 'uretim-emirleri.emir-tamamlandi']) {
        const alanlar = await o().vt.sorgu<{ kisi: number; yol: string }>("SELECT kisi_id AS kisi, yol FROM bildirim_kaydi WHERE tur = $1 AND tekil_anahtar LIKE '%emir:' || $2::text", [tur, String(e.id)]);
        assert.ok(alanlar.length > 1, tur);
        for (const a of alanlar) {
          assert.equal(a.yol, `/uretim-emirleri/${String(e.id)}`, tur);
          if (adlar.has(a.kisi)) assert.equal((await ac(a.kisi, a.yol)).statusCode, 200, `${tur} ${adlar.get(a.kisi) ?? ''}`);
        }
      }
      await o().sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('orn_yetkisiz', 'ORN yetkisiz')");
      const yetkisiz = await kisi('yetkisiz', 'orn_yetkisiz');
      adlar.set(yetkisiz.id, 'yetkisiz');
      const ret = await ac(yetkisiz.id, `/uretim-emirleri/${String(e.id)}`);
      assert.deepEqual([ret.statusCode, ret.body.includes('IOB-DNM')], [403, false], ret.body);
    } finally { await app.close(); }
  });
});

test('UE-EP-1 (4686): emrin kendi teslimi yoksa bağlı kalemin termini yazılır; sağlam adet istenenle birlikte görünür', () => {
  const e = { parcaNo: 'ORN-1', parcaAd: 'ORN parça', adet: 10, teslim: null, siparisNo: 'ORN-SS1', siparisTermini: '2027-03-04', yapan: null };
  const a = acilanEmirEpostasi(e);
  assert.deepEqual([a.bagliKayit, a.sonTarih, a.kalemler?.satirlar[0]?.hucreler], ['ORN-SS1', '2027-03-04', ['10 adet', '04.03.2027']]);
  assert.equal(acilanEmirEpostasi({ ...e, teslim: '2027-03-01' }).sonTarih, '2027-03-01');
  assert.deepEqual(tamamlananEmirEpostasi(e, 8).kalemler?.satirlar[0]?.hucreler, ['10 adet', '8 adet']);
});
