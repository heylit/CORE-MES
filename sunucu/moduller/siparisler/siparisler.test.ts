import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { REWORK_TURU_KAPALI } from '#paylasilan/sozlesme/emir-turleri.ts';
import type { SiparisAyrintisi, SiparisListesiCevabi, SiparisOzetiCevabi, SiparisRevizyonlariCevabi, TeklifAyrintisi, TerminDagilimiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { siparisRevizyonGovdesi } from '#paylasilan/sozlesme/siparisler.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { siparisRevizeEt } from './servis.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { onayBekleyenSiparisler, siparisDegistiDinle, siparisinSatirOzetleri, siparisSatiriOzetleri } from './disari.ts';
import type { BeklenenTahsilatlarCevabi, SatisSiparisleriCevabi } from '#paylasilan/sozlesme/finans.ts';
import { kablola } from '../../kablolama.ts';
import { satisSevkleriCozucusu } from '../finans/disari.ts';
import { siparisinSevkleri } from '../sevkiyat/disari.ts';
import { butunOlaylariVeEskiKademeleriAc, kademeleriIlerlet } from '../bildirim/disari.ts';
import { kaydir } from './test-tarihi.ts';
import { onayKarari } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';

describe('siparisler (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let operator = '';
  let sayac = 0;
  let musteriId = 0;
  let tedarikciId = 0;
  let mamulNo = 0;
  let sarfNo = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `siparis-${(sayac += 1)}`;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }

  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });

  const govde = (degisen: Record<string, unknown> = {}): Record<string, unknown> => ({
    firmaId: musteriId, musteriSiparisNo: null, siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-15'), kdvOrani: '20',
    odemeKosulu: '60 gün vadeli', aciklama: null,
    satirlar: [{ malzemeNo: mamulNo, miktar: '100', birimFiyat: '12.5', termin: null, aciklama: null }],
    ...degisen,
  });
  async function siparisAc(degisen: Record<string, unknown> = {}): Promise<SiparisAyrintisi> {
    const c = await gonder(yonetici, '/siparisler/ekle', govde(degisen));
    assert.equal(c.statusCode, 200, c.body);
    return c.json<SiparisAyrintisi>();
  }
  const guncelle = (s: SiparisAyrintisi, degisen: Record<string, unknown>): Promise<LightMyRequestResponse> =>
    gonder(yonetici, `/siparisler/${s.id}/guncelle`, { ...govde(), surum: s.surum, ...degisen });

  async function kartAc(tur: string): Promise<number> {
    sayac += 1;
    const kimlik = `sip-dnm-${sayac}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'SIP-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [kimlik, tur, sayac, JSON.stringify({ id: kimlik, com: { ad: `Deneme ${tur}` } }), yoneticiId],
    ))!.no;
  }
  async function firmaAc(tur: string): Promise<number> {
    const c = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: `Deneme Firma ${(sayac += 1)}`, tur });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<{ firma: { id: number } }>().firma.id;
  }

  before(async () => {
    ortam = await testVeritabaniKur('siparisler');
    // 3478: olaylar varsayılan kapalıdır; bu dosya 3478'den önceki gibi açık olaylarla çalışır.
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    operator = (await girisYap('operator')).cerez;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SIP-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    mamulNo = await kartAc('mamul');
    sarfNo = await kartAc('sarf');
    musteriId = await firmaAc('musteri');
    tedarikciId = await firmaAc('tedarikci');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki: yönetici açar ve okur; işlemi olmayan rol okuyamaz ve yazamaz (403), kayıt açılmaz; girişsiz 401', async () => {
    const s = await siparisAc();
    assert.match(s.no, /^SS-\d{4}-\d{3,}$/);
    assert.equal(s.durum, 'taslak');
    assert.equal((await oku(yonetici, `/siparisler/${s.id}`)).statusCode, 200);
    const once = (await oku(yonetici, '/siparisler')).json<SiparisListesiCevabi>().toplam;
    assert.equal((await oku(operator, '/siparisler')).statusCode, 403);
    assert.equal((await gonder(operator, '/siparisler/ekle', govde())).statusCode, 403);
    assert.equal((await gonder(operator, `/siparisler/${s.id}/onayla`, { surum: s.surum })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: '/api/siparisler' })).statusCode, 401);
    assert.equal((await oku(yonetici, '/siparisler')).json<SiparisListesiCevabi>().toplam, once);
  });

  test('tutarlar sunucuda: satır tutarı, ara toplam, KDV ve genel toplam; birim ve ad malzemeden', async () => {
    const s = await siparisAc({
      kdvOrani: '20',
      satirlar: [
        { malzemeNo: mamulNo, miktar: '3', birimFiyat: '10.005', termin: null, aciklama: null },
        { malzemeNo: mamulNo, miktar: '2.5', birimFiyat: '4', termin: kaydir('2026-11-01'), aciklama: 'ikinci' },
      ],
    });
    assert.deepEqual(s.satirlar.map((r) => [r.sira, r.tutar, r.termin]), [[1, '30.02', null], [2, '10.00', kaydir('2026-11-01')]]);
    assert.equal(s.araToplam, '40.02');
    assert.equal(s.kdvTutari, '8.00');
    assert.equal(s.genelToplam, '48.02');
    assert.equal(s.satirlar[0]?.malzemeAdi, 'Deneme mamul');
    assert.equal(s.firmaAd !== null, true);
  });

  test('SIP-10 (180): fiyatı yalnız siparisler.fiyat-oku olan görür; planlama siparişi fiyatsız okur, müdür ve yönetici fiyatlı', async () => {
    const s = await siparisAc();
    const planlama = (await girisYap('planlama_proje')).cerez;
    const mudur = (await girisYap('mudur')).cerez;
    const gizli = (await oku(planlama, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.equal(gizli.no, s.no);
    assert.deepEqual([gizli.araToplam, gizli.kdvTutari, gizli.genelToplam], [null, null, null]);
    assert.deepEqual(gizli.satirlar.map((m) => [m.miktar, m.birimFiyat, m.tutar]), [['100.000', null, null]]);
    const liste = (await oku(planlama, `/siparisler?ara=${encodeURIComponent(s.no)}`)).json<SiparisListesiCevabi>();
    assert.deepEqual(liste.satirlar.map((m) => [m.no, m.genelToplam]), [[s.no, null]]);
    // 4457 (Risk): liste kalem kalem; kalem fiyatı da görmeyene null.
    assert.deepEqual(liste.satirlar.map((m) => m.kalemler?.map((k) => [k.sira, k.malzemeAdi, k.miktar, k.birimFiyat, k.tutar])), [[[1, 'Deneme mamul', '100.000', null, null]]]);
    const fiyatli = (await oku(mudur, `/siparisler?ara=${encodeURIComponent(s.no)}`)).json<SiparisListesiCevabi>();
    assert.deepEqual(fiyatli.satirlar.map((m) => m.kalemler?.map((k) => [k.birimFiyat, k.tutar])), [[['12.5000', '1250.00']]]);
    for (const gorur of [yonetici, mudur]) {
      const acik = (await oku(gorur, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
      assert.deepEqual([acik.genelToplam, acik.satirlar[0]?.birimFiyat], [s.genelToplam, s.satirlar[0]?.birimFiyat]);
    }
    assert.equal(s.genelToplam, '1500.00');
  });

  test('4457 D4: listede her sipariş yalnız kendi kalemlerini sırasıyla taşır; kalemin malzeme kodu karttan gelir', async () => {
    const kalem = (miktar: string) => ({ malzemeNo: mamulNo, miktar, birimFiyat: '1', termin: null, aciklama: null });
    const a = await siparisAc({ musteriSiparisNo: 'ORN-4457-IKILI-A', satirlar: [kalem('3'), kalem('4')] });
    const b = await siparisAc({ musteriSiparisNo: 'ORN-4457-IKILI-B', satirlar: [kalem('7')] });
    const liste = (await oku(yonetici, '/siparisler?ara=ORN-4457-IKILI')).json<SiparisListesiCevabi>();
    const kalemleri = (id: number) => liste.satirlar.find((x) => x.id === id)?.kalemler;
    assert.deepEqual(kalemleri(a.id)?.map((k) => [k.sira, k.miktar]), [[1, '3.000'], [2, '4.000']]);
    assert.deepEqual(kalemleri(b.id)?.map((k) => [k.sira, k.miktar]), [[1, '7.000']]);
    const ayrinti = (await oku(yonetici, `/siparisler/${a.id}`)).json<SiparisAyrintisi>();
    assert.match(kalemleri(a.id)?.[0]?.malzemeKodu ?? '', /^SIP-DNM-/);
    assert.deepEqual(kalemleri(a.id)?.map((k) => k.malzemeKodu), ayrinti.satirlar.map((k) => k.malzemeKodu));
  });

  // Onaylı matristen bağımsız: yalnız verilen işlemleri taşıyan deneme rolü (rol bazında rol_islemi).
  async function rolluGiris(islemler: string[]): Promise<string> {
    const kod = `sip_dnm_rol_${(sayac += 1)}`;
    await o().sahip.sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [kod]);
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT (SELECT id FROM rol WHERE kod = $1), unnest($2::text[])', [kod, islemler]);
    return (await girisYap(kod)).cerez;
  }

  test('3401-2 a: gecikme cezası, tavanı ve ödeme vadesi yalnız fiyat-oku olana; liste ve ayrıntıda null, özet fiyat ve ceza taşımaz; fiyatsız yazar göndermez, kayıttaki korunur', async () => {
    const s = await siparisAc({ cezaOraniGun: '0.5', cezaTavaniOrani: '10', odemeVadesiGun: 45 });
    assert.deepEqual([s.cezaOraniGun, s.cezaTavaniOrani, s.odemeVadesiGun], ['0.500', '10.00', 45]);
    const fiyatsizlar = [(await girisYap('planlama_proje')).cerez, (await girisYap('planlama_muduru')).cerez, await rolluGiris(['siparisler.oku', 'siparisler.yaz'])];
    const fiyatlilar = [yonetici, (await girisYap('mudur')).cerez, (await girisYap('satis')).cerez, await rolluGiris(['siparisler.oku', 'siparisler.fiyat-oku'])];
    for (const cerez of fiyatsizlar) {
      const a = (await oku(cerez, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
      assert.deepEqual([a.cezaOraniGun, a.cezaTavaniOrani, a.odemeVadesiGun], [null, null, null]);
      const l = (await oku(cerez, `/siparisler?ara=${encodeURIComponent(s.no)}`)).json<SiparisListesiCevabi>().satirlar.find((x) => x.id === s.id);
      assert.deepEqual([l?.no, l?.cezaOraniGun, l?.cezaTavaniOrani, l?.odemeVadesiGun], [s.no, null, null, null]);
      const ozet = (await oku(cerez, '/siparisler/ozet')).body;
      assert.doesNotMatch(ozet, /ceza|vade|fiyat|toplam/i, 'özet yalnız sayı taşır');
    }
    for (const cerez of fiyatlilar) {
      const a = (await oku(cerez, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
      assert.deepEqual([a.cezaOraniGun, a.cezaTavaniOrani, a.odemeVadesiGun, a.genelToplam], ['0.500', '10.00', 45, '1500.00']);
      const l = (await oku(cerez, `/siparisler?ara=${encodeURIComponent(s.no)}`)).json<SiparisListesiCevabi>().satirlar.find((x) => x.id === s.id);
      assert.deepEqual([l?.cezaOraniGun, l?.cezaTavaniOrani, l?.odemeVadesiGun], ['0.500', '10.00', 45]);
    }
    // Fiyatsız yazar ceza ve vade gönderirse 403; göndermezse (null) düzenleme kayıttakini silmez.
    const fiyatsizYazar = fiyatsizlar[2]!;
    const fiyatsizKalem = { malzemeNo: mamulNo, miktar: '100', birimFiyat: null, termin: null, aciklama: null };
    const red = await gonder(fiyatsizYazar, `/siparisler/${s.id}/guncelle`, { ...govde({ satirlar: [fiyatsizKalem], cezaOraniGun: '2' }), surum: s.surum });
    assert.equal(red.statusCode, 403, red.body);
    assert.equal((await gonder(fiyatsizYazar, '/siparisler/ekle', govde({ satirlar: [fiyatsizKalem], odemeVadesiGun: 30 }))).statusCode, 403);
    const tamam = await gonder(fiyatsizYazar, `/siparisler/${s.id}/guncelle`, { ...govde({ satirlar: [fiyatsizKalem], aciklama: 'Fiyatsız düzenleme' }), surum: s.surum });
    assert.equal(tamam.statusCode, 200, tamam.body);
    assert.deepEqual([tamam.json<SiparisAyrintisi>().cezaOraniGun, tamam.json<SiparisAyrintisi>().odemeVadesiGun], [null, null], 'cevap fiyatsızdır');
    const kayit = (await oku(yonetici, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual([kayit.aciklama, kayit.cezaOraniGun, kayit.cezaTavaniOrani, kayit.odemeVadesiGun, kayit.satirlar[0]?.birimFiyat], ['Fiyatsız düzenleme', '0.500', '10.00', 45, '12.5000']);
  });

  // Yetkisiz cevabı dolaşır, maliyet|kâr|bedel|ceza|vade adlı dolu alan kalmadığını ölçer. İzinli istisnalar adıyla listelenir:
  // anahtar adı bu kalıba uyan ama para ya da ticari şart taşımayan alanlar (kart bağlantısı, termin kayması gibi).
  const YASAK_AD = /maliyet|kar|bedel|ceza|vade/i;
  const IZINLI_AD = new Set(['malzemeKarti', 'malzemeKartlari', 'kartsizSatir', 'kartBagli', 'kartNo', 'kartKodu', 'karsilama']);
  function doluYasakAlanlar(deger: unknown, yol = ''): string[] {
    if (Array.isArray(deger)) return deger.flatMap((x, i) => doluYasakAlanlar(x, `${yol}[${String(i)}]`));
    if (deger === null || typeof deger !== 'object') return [];
    return Object.entries(deger).flatMap(([ad, v]) => {
      const tam = `${yol}.${ad}`;
      if (v !== null && typeof v === 'object') return doluYasakAlanlar(v, tam);
      return v !== null && YASAK_AD.test(ad) && !IZINLI_AD.has(ad) ? [tam] : [];
    });
  }

  test('3401-1 a tarama: fiyat ve maliyet görmeyenin sipariş cevaplarında maliyet, kâr, bedel, ceza ya da vade adlı dolu alan kalmaz; yetkilide dolu', async () => {
    const s = await siparisAc({ cezaOraniGun: '0.5', cezaTavaniOrani: '10', odemeVadesiGun: 45 });
    const fiyatsiz = await rolluGiris(['siparisler.oku', 'siparisler.yaz', 'siparisler.termin-dene']);
    const yollar = [`/siparisler/${s.id}`, '/siparisler', '/siparisler/ozet', '/siparisler/termin-dagilimi', '/siparisler/satis-taslaklari'];
    for (const yol of yollar) {
      const c = await oku(fiyatsiz, yol);
      assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
      assert.deepEqual(doluYasakAlanlar(c.json()), [], yol);
    }
    const dolu = doluYasakAlanlar((await oku(yonetici, `/siparisler/${s.id}`)).json());
    assert.deepEqual(dolu.sort(), ['.cezaOraniGun', '.cezaTavaniOrani', '.odemeVadesiGun'], 'yetkilide aynı tarama ticari şartı yakalar');
  });

  test('SIP-14 sipariş açılınca onaylayanlara "onay bekliyor" bildirimi gider; açan kendi siparişi için almaz (bildirim merkezi)', async () => {
    const acan = await girisYap('mudur');
    const onaylayan = await girisYap('mudur');
    const c = await gonder(acan.cerez, '/siparisler/ekle', govde());
    assert.equal(c.statusCode, 200, c.body);
    const s = c.json<SiparisAyrintisi>();
    const bildirimler = (kisiId: number) => o().sahip.sorgu<{ baslik: string; yol: string }>(
      "SELECT baslik, yol FROM bildirim_kaydi WHERE NOT kendi_gonderdi AND kisi_id = $1 AND tur = 'siparisler.onay-bekliyor' AND yol = $2", [kisiId, `/siparisler/${s.id}`]);
    assert.deepEqual(await bildirimler(onaylayan.id), [{ baslik: `Onay bekleyen sipariş: ${s.no}`, yol: `/siparisler/${s.id}` }]);
    assert.deepEqual(await bildirimler(acan.id), []);
    // 3478: onaylanınca onay işi kapanır.
    const acik = async () => (await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'siparisler.onay-bekliyor' AND yol = $1 AND okundu IS NULL", [`/siparisler/${s.id}`]))?.n;
    assert.ok((await acik() ?? 0) > 0);
    assert.ok((await o().vt.tx((db) => onayBekleyenSiparisler(db))).some((x) => x.id === s.id), 'taslak sipariş kademeli onay takibindedir');
    assert.equal((await gonder(onaylayan.cerez, `/siparisler/${s.id}/onayla`, { surum: s.surum })).statusCode, 200);
    assert.equal(await acik(), 0, 'onaylanan siparişin onay bildirimi kapandı');
    assert.deepEqual(await onayKarari(o().sahip, 'siparisler.onay-bekliyor', s.id), ['onaylandi', onaylayan.id, null]);
    assert.ok(!(await o().vt.tx((db) => onayBekleyenSiparisler(db))).some((x) => x.id === s.id), 'onaylanan sipariş kademeli onay takibinden düşer');
    const sonuc = (tur: string, kisiId: number, id: number) => o().sahip.sorgu<{ baslik: string; metin: string | null }>(
      'SELECT baslik, metin FROM bildirim_kaydi WHERE tur = $1 AND kisi_id = $2 AND yol = $3', [tur, kisiId, `/siparisler/${id}`]);
    assert.deepEqual(await sonuc('siparisler.siparis-onaylandi', acan.id, s.id), [{ baslik: `Onaylanan sipariş: ${s.no}`, metin: null }], 'açan onayı öğrenir');
    assert.deepEqual(await sonuc('siparisler.siparis-onaylandi', onaylayan.id, s.id), [], 'onaylayan kendi kararını almaz');
    // Risk N1: onayı geri alınan sipariş yeniden onay bekler.
    const onayli = (await oku(acan.cerez, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    const geri = await gonder(onaylayan.cerez, `/siparisler/${s.id}/onay-geri-al`, { surum: onayli.surum, neden: 'Deneme geri alma' });
    assert.equal(geri.statusCode, 200, geri.body);
    assert.ok((await acik() ?? 0) >= 1, 'onaylayanlara yeniden düştü');
    assert.deepEqual((await o().sahip.sorgu<{ n: number }>(
      "SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'siparisler.onay-bekliyor' AND yol = $1 AND kisi_id = $2 AND okundu IS NULL", [`/siparisler/${s.id}`, onaylayan.id]))[0]?.n, 0, 'geri alan almaz');
    assert.deepEqual(await sonuc('siparisler.siparis-onayi-geri-alindi', acan.id, s.id), [{ baslik: `Onayı geri alınan sipariş: ${s.no}`, metin: 'Neden: Deneme geri alma' }]);
    assert.deepEqual(await sonuc('siparisler.siparis-onayi-geri-alindi', onaylayan.id, s.id), []);
    const iptalEdilen = (await gonder(acan.cerez, '/siparisler/ekle', govde())).json<SiparisAyrintisi>();
    const acikIptal = async () => (await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'siparisler.onay-bekliyor' AND yol = $1 AND okundu IS NULL", [`/siparisler/${iptalEdilen.id}`]))?.n;
    assert.ok((await acikIptal() ?? 0) > 0);
    const ip = await gonder(onaylayan.cerez, `/siparisler/${iptalEdilen.id}/iptal`, { surum: iptalEdilen.surum, neden: 'Deneme iptali' });
    assert.equal(ip.statusCode, 200, ip.body);
    assert.equal(await acikIptal(), 0, 'iptal edilen siparişin onay bildirimi kapandı');
    assert.deepEqual(await onayKarari(o().sahip, 'siparisler.onay-bekliyor', iptalEdilen.id), ['geri-cekildi', onaylayan.id, null]);
    assert.deepEqual(await sonuc('siparisler.siparis-iptal-edildi', acan.id, iptalEdilen.id), [{ baslik: `İptal edilen sipariş: ${iptalEdilen.no}`, metin: 'Neden: Deneme iptali' }]);
  });

  test('SIP-11 (201 a): planlama kalemi fiyatsız açar, fiyat gönderirse 403; fiyatsız sipariş onaylanmaz (409); müdür fiyatı girer, planlamanın düzenlemesi fiyatı silmez', async () => {
    const planlama = (await girisYap('planlama_proje')).cerez;
    const mudur = (await girisYap('mudur')).cerez;
    const fiyatsiz = { malzemeNo: mamulNo, miktar: '10', birimFiyat: null, termin: null, aciklama: null };
    assert.equal((await gonder(planlama, '/siparisler/ekle', govde())).statusCode, 403);
    const c = await gonder(planlama, '/siparisler/ekle', govde({ satirlar: [fiyatsiz] }));
    assert.equal(c.statusCode, 200, c.body);
    let s = (await oku(mudur, `/siparisler/${c.json<SiparisAyrintisi>().id}`)).json<SiparisAyrintisi>();
    assert.deepEqual([s.satirlar[0]?.birimFiyat, s.satirlar[0]?.tutar, s.araToplam, s.genelToplam], [null, null, null, null]);
    const red = await gonder(mudur, `/siparisler/${s.id}/onayla`, { surum: s.surum });
    assert.equal(red.statusCode, 409, red.body);
    assert.match(red.json<{ mesaj: string }>().mesaj, /fiyat/i);
    const fiyatli = await gonder(mudur, `/siparisler/${s.id}/guncelle`, { ...govde({ satirlar: [{ ...fiyatsiz, birimFiyat: '7.5' }] }), surum: s.surum });
    assert.equal(fiyatli.statusCode, 200, fiyatli.body);
    s = fiyatli.json<SiparisAyrintisi>();
    const p = await gonder(planlama, `/siparisler/${s.id}/guncelle`, { ...govde({ satirlar: [{ ...fiyatsiz, miktar: '12' }] }), surum: s.surum });
    assert.equal(p.statusCode, 200, p.body);
    s = (await oku(mudur, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual([s.satirlar[0]?.miktar, s.satirlar[0]?.birimFiyat, s.araToplam], ['12.000', '7.5000', '90.00']);
    assert.equal((await gonder(mudur, `/siparisler/${s.id}/onayla`, { surum: s.surum })).statusCode, 200);
  });

  test('SIP-4 a: para birimi listeden, adet kartında kesirli miktar ve yanlış yıllı tarih alanıyla 400; taşan toplam alanıyla 400', async () => {
    const adetNo = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sip-adet', 'mamul', 'SIP-DNM-', $3, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sip-adet', com: { ad: 'Deneme adet', birim: 'adet' } }), yoneticiId, (sayac += 1)],
    ))!.no;
    const alan = async (g: Record<string, unknown>) => {
      const c = await gonder(yonetici, '/siparisler/ekle', govde(g));
      assert.equal(c.statusCode, 400, c.body);
      return c.json<{ alan: string; mesaj: string }>();
    };
    assert.equal((await alan({ paraBirimi: 'XYZ' })).alan, 'paraBirimi');
    assert.equal((await gonder(yonetici, '/siparisler/ekle', govde({ paraBirimi: 'usd' }))).statusCode, 200);
    const adet = await alan({ satirlar: [{ malzemeNo: adetNo, miktar: '3.5', birimFiyat: '1' }] });
    assert.deepEqual([adet.alan, adet.mesaj], ['satirlar.0.miktar', 'Bu kartın birimi adet; miktar tam sayı olmalı.']);
    assert.equal((await gonder(yonetici, '/siparisler/ekle', govde({ satirlar: [{ malzemeNo: adetNo, miktar: '3', birimFiyat: '1' }] }))).statusCode, 200);
    assert.equal((await alan({ siparisTarihi: kaydir('2020-01-01'), termin: kaydir('2020-02-01') })).alan, 'siparisTarihi');
    assert.equal((await alan({ satirlar: [{ malzemeNo: mamulNo, miktar: '99999999999.999', birimFiyat: '9999999999999.9999' }] })).alan, 'satirlar.0.birimFiyat');
    const t = await gonder(yonetici, '/siparisler/teklifler/ekle', {
      firmaId: musteriId, baslik: 'Adet', satirlar: [{ malzemeNo: adetNo, tanim: 'Adet', miktar: '2.5' }],
    });
    assert.equal(t.statusCode, 400, t.body);
    assert.equal(t.json<{ alan: string }>().alan, 'satirlar.0.miktar');
  });

  test('SIP-11: planlama üstteki satırı silince alttaki satırın fiyatı korunur', async () => {
    const planlama = (await girisYap('planlama_proje')).cerez;
    const satir = (miktar: string, birimFiyat: string | null) => ({ malzemeNo: mamulNo, miktar, birimFiyat, termin: null, aciklama: null });
    const c = await gonder(yonetici, '/siparisler/ekle', govde({ satirlar: [satir('10', '250'), satir('4', '75')] }));
    assert.equal(c.statusCode, 200, c.body);
    const s = c.json<SiparisAyrintisi>();
    const p = await gonder(planlama, `/siparisler/${s.id}/guncelle`, { ...govde({ satirlar: [satir('4.000', null)] }), surum: s.surum });
    assert.equal(p.statusCode, 200, p.body);
    const sonra = (await oku(yonetici, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual(sonra.satirlar.map((x) => [x.miktar, x.birimFiyat]), [['4.000', '75.0000']]);
  });

  test('SIP-01 tedarikçi firmaya ve olmayan firmaya sipariş açılmaz; müşteriye açılır', async () => {
    const t = await gonder(yonetici, '/siparisler/ekle', govde({ firmaId: tedarikciId }));
    assert.equal(t.statusCode, 400, t.body);
    assert.match(t.body, /müşteri değil/);
    assert.equal((await gonder(yonetici, '/siparisler/ekle', govde({ firmaId: 999999 }))).statusCode, 400);
    assert.equal((await gonder(yonetici, '/siparisler/ekle', govde())).statusCode, 200);
  });

  test('SIP-02 sarf kartı ve olmayan kart satıra girmez; mamul girer', async () => {
    const h = await gonder(yonetici, '/siparisler/ekle', govde({ satirlar: [{ malzemeNo: sarfNo, miktar: '1', birimFiyat: '1' }] }));
    assert.equal(h.statusCode, 400, h.body);
    assert.match(h.body, /satılmaz/);
    assert.equal((await gonder(yonetici, '/siparisler/ekle', govde({ satirlar: [{ malzemeNo: 999999, miktar: '1', birimFiyat: '1' }] }))).statusCode, 400);
  });

  test('SIP-03 ve sürüm: taslak güncellenir ve sürüm artar; eski sürüm 409; onaylı sipariş değiştirilemez', async () => {
    const s = await siparisAc();
    const g = await guncelle(s, { satirlar: [{ malzemeNo: mamulNo, miktar: '5', birimFiyat: '2', termin: null, aciklama: null }] });
    assert.equal(g.statusCode, 200, g.body);
    const yeni = g.json<SiparisAyrintisi>();
    assert.equal(yeni.surum, s.surum + 1);
    assert.equal(yeni.araToplam, '10.00');
    assert.equal((await guncelle(s, {})).statusCode, 409);
    const onay = await gonder(yonetici, `/siparisler/${s.id}/onayla`, { surum: yeni.surum });
    assert.equal(onay.statusCode, 200, onay.body);
    const onayli = onay.json<SiparisAyrintisi>();
    assert.equal(onayli.durum, 'onayli');
    assert.notEqual(onayli.onayZamani, null);
    const red = await guncelle(onayli, {});
    assert.equal(red.statusCode, 422, red.body);
    assert.match(red.body, /Yalnız taslak/);
    assert.equal((await oku(yonetici, `/siparisler/${s.id}`)).json<SiparisAyrintisi>().araToplam, '10.00');
  });

  test('SIP-04 geçişler: onaylı kapanır, kapanmış iptal edilemez; iptal nedenle olur, nedensiz reddedilir', async () => {
    const a = await siparisAc();
    assert.equal((await gonder(yonetici, `/siparisler/${a.id}/kapat`, { surum: a.surum })).statusCode, 422);
    const onayli = (await gonder(yonetici, `/siparisler/${a.id}/onayla`, { surum: a.surum })).json<SiparisAyrintisi>();
    const kapandi = await gonder(yonetici, `/siparisler/${a.id}/kapat`, { surum: onayli.surum, neden: 'Deneme kapanış (SIP-41)' });
    assert.equal(kapandi.statusCode, 200, kapandi.body);
    const k = kapandi.json<SiparisAyrintisi>();
    assert.equal(k.durum, 'kapandi');
    assert.equal((await gonder(yonetici, `/siparisler/${a.id}/iptal`, { surum: k.surum, neden: 'vazgeçildi' })).statusCode, 422);

    const b = await siparisAc();
    assert.equal((await gonder(yonetici, `/siparisler/${b.id}/iptal`, { surum: b.surum })).statusCode, 400);
    const iptal = await gonder(yonetici, `/siparisler/${b.id}/iptal`, { surum: b.surum, neden: 'müşteri vazgeçti' });
    assert.equal(iptal.statusCode, 200, iptal.body);
    assert.deepEqual([iptal.json<SiparisAyrintisi>().durum, iptal.json<SiparisAyrintisi>().iptalNedeni], ['iptal', 'müşteri vazgeçti']);
  });

  test('3425 a: yalnız iptal edilmiş sipariş arşive kalkar; liste arsiv süzgeci, arşivden çıkarma, eski sürüm', async () => {
    const acik = await siparisAc();
    assert.equal((await gonder(yonetici, `/siparisler/${acik.id}/arsivle`, { surum: acik.surum })).statusCode, 422);
    const onayli = (await gonder(yonetici, `/siparisler/${acik.id}/onayla`, { surum: acik.surum })).json<SiparisAyrintisi>();
    const kapali = (await gonder(yonetici, `/siparisler/${acik.id}/kapat`, { surum: onayli.surum, neden: 'Deneme kapanış (SIP-41)' })).json<SiparisAyrintisi>();
    assert.equal((await gonder(yonetici, `/siparisler/${acik.id}/arsivle`, { surum: kapali.surum })).statusCode, 422);

    const s = await siparisAc();
    const iptal = (await gonder(yonetici, `/siparisler/${s.id}/iptal`, { surum: s.surum, neden: 'müşteri vazgeçti' })).json<SiparisAyrintisi>();
    assert.equal(iptal.arsiv, null);
    assert.equal((await gonder(yonetici, `/siparisler/${s.id}/arsivden-cikar`, { surum: iptal.surum })).statusCode, 422);
    assert.equal((await gonder(yonetici, `/siparisler/${s.id}/arsivle`, { surum: iptal.surum - 1 })).statusCode, 409);
    // Ortak Dosyalar sipariş klasörünü bu olayla eşitler (arşiv durumu dahil).
    const olaylar: number[] = [];
    const birak = siparisDegistiDinle(async (_db, olay) => { if (olay.siparisId === s.id) olaylar.push(olay.siparisId); });
    const sil = await gonder(yonetici, `/siparisler/${s.id}/arsivle`, { surum: iptal.surum });
    assert.equal(sil.statusCode, 200, sil.body);
    const arsivde = sil.json<SiparisAyrintisi>();
    assert.equal(arsivde.surum, iptal.surum + 1);
    assert.deepEqual(olaylar, [s.id]);
    assert.equal(arsivde.durum, 'iptal');
    assert.equal(arsivde.iptalNedeni, 'müşteri vazgeçti');
    assert.ok(arsivde.arsiv !== null && arsivde.arsiv.kisi !== null);
    assert.equal((await gonder(yonetici, `/siparisler/${s.id}/arsivle`, { surum: arsivde.surum })).statusCode, 422);

    const liste = async (sorgu: string): Promise<number[]> =>
      (await oku(yonetici, `/siparisler?sayfaBoyu=200&ara=${encodeURIComponent(s.no)}${sorgu}`)).json<SiparisListesiCevabi>().satirlar.map((x) => x.id);
    assert.deepEqual(await liste('&arsiv=hayir'), []);
    assert.deepEqual(await liste('&durum=iptal&arsiv=hayir'), []);
    assert.deepEqual(await liste('&arsiv=evet'), [s.id]);
    // Süzgeç verilmezse arşiv süzülmez: başka modüllerin okuması değişmez.
    assert.deepEqual(await liste(''), [s.id]);

    const geri = await gonder(yonetici, `/siparisler/${s.id}/arsivden-cikar`, { surum: arsivde.surum });
    assert.equal(geri.statusCode, 200, geri.body);
    assert.equal(geri.json<SiparisAyrintisi>().arsiv, null);
    assert.equal(geri.json<SiparisAyrintisi>().durum, 'iptal');
    assert.equal(geri.json<SiparisAyrintisi>().surum, arsivde.surum + 1);
    assert.deepEqual(olaylar, [s.id, s.id]);
    birak();
    assert.equal((await gonder(yonetici, `/siparisler/${s.id}/arsivle`, { surum: arsivde.surum })).statusCode, 409);
    assert.deepEqual(await liste('&durum=iptal&arsiv=hayir'), [s.id]);

    await assert.rejects(
      o().sahip.sorgu("UPDATE siparisler_siparis SET arsiv_an = now(), arsivleyen_id = $2 WHERE id = $1", [acik.id, yoneticiId]),
      /siparisler_siparis_arsiv_durum/,
    );
  });

    test('SIP-07 termin sipariş tarihinden önce olamaz (başlık ve satır); eşit olabilir', async () => {
    assert.equal((await gonder(yonetici, '/siparisler/ekle', govde({ termin: kaydir('2026-10-18') }))).statusCode, 400);
    const satir = [{ malzemeNo: mamulNo, miktar: '1', birimFiyat: '1', termin: kaydir('2026-10-01') }];
    assert.equal((await gonder(yonetici, '/siparisler/ekle', govde({ satirlar: satir }))).statusCode, 400);
    assert.equal((await gonder(yonetici, '/siparisler/ekle', govde({ termin: kaydir('2026-10-19') }))).statusCode, 200);
  });

  test('SIP-18 (3244 b): kalem partileri kaydedilir ve okunur; toplam tutmazsa 400; aynı tür iki kez ve partiye rota olur (3296-3 a); partisiz kalem boş liste; düzenleme partileri yeniden yazar', async () => {
    const partili = (partiler: unknown) => govde({ satirlar: [{ malzemeNo: mamulNo, miktar: '100', birimFiyat: '1', termin: null, aciklama: null, partiler }] });
    const s = await siparisAc({ satirlar: [{ malzemeNo: mamulNo, miktar: '100', birimFiyat: '1', partiler: [{ emirTuru: 'fai', adet: '10' }, { emirTuru: 'seri', adet: '90' }] }] });
    assert.deepEqual(s.satirlar[0]?.partiler.map((p) => [p.emirTuru, Number(p.adet)]), [['fai', 10], ['seri', 90]]);
    const toplam = await gonder(yonetici, '/siparisler/ekle', partili([{ emirTuru: 'fai', adet: '10' }, { emirTuru: 'seri', adet: '80' }]));
    assert.equal(toplam.statusCode, 400, toplam.body);
    assert.match(toplam.body, /toplamı kalem miktarına/);
    const rota = (await o().sahip.tek<{ id: number }>("INSERT INTO rota_tanimi (malzeme_id, ad, acan_kisi_id) VALUES ($1, 'ORN ikinci', $2) RETURNING id", [mamulNo, yoneticiId]))!.id;
    const ikiSeri = await gonder(yonetici, '/siparisler/ekle', partili([{ emirTuru: 'seri', adet: '50' }, { emirTuru: 'seri', adet: '50', rotaId: rota }]));
    assert.equal(ikiSeri.statusCode, 200, ikiSeri.body);
    assert.deepEqual(ikiSeri.json<SiparisAyrintisi>().satirlar[0]?.partiler.map((p) => [p.emirTuru, p.rotaId]), [['seri', null], ['seri', rota]]);
    assert.equal((await gonder(yonetici, '/siparisler/ekle', partili([{ emirTuru: 'yok', adet: '100' }]))).statusCode, 400);
    const rework = await gonder(yonetici, '/siparisler/ekle', partili([{ emirTuru: 'rework', adet: '100' }]));
    assert.deepEqual([rework.statusCode, rework.json<{ mesaj: string }>().mesaj], [400, REWORK_TURU_KAPALI]);
    const partisiz = await siparisAc();
    assert.deepEqual(partisiz.satirlar[0]?.partiler, []);
    const yeni = await guncelle(s, { satirlar: [{ malzemeNo: mamulNo, miktar: '100', birimFiyat: '1', partiler: [{ emirTuru: 'numune', adet: '5' }, { emirTuru: 'seri', adet: '95' }] }] });
    assert.equal(yeni.statusCode, 200, yeni.body);
    assert.deepEqual(yeni.json<SiparisAyrintisi>().satirlar[0]?.partiler.map((p) => p.emirTuru), ['numune', 'seri']);
    assert.equal(Number((await o().sahip.tek<{ n: string }>(
      'SELECT count(*) AS n FROM siparisler_siparis_satiri_parti p JOIN siparisler_siparis_satiri k ON k.id = p.satir_id WHERE k.siparis_id = $1', [s.id],
    ))?.n), 2);
    let satirId = yeni.json<SiparisAyrintisi>().satirlar[0]!.id;
    await o().sahip.sorgu("UPDATE siparisler_siparis_satiri_parti SET emir_turu = 'rework' WHERE satir_id = $1 AND emir_turu = 'numune'", [satirId]);
    const eskiPartili = (id: number | undefined) => guncelle(yeni.json<SiparisAyrintisi>(), { satirlar: [{
      ...(id === undefined ? {} : { id }), malzemeNo: mamulNo, miktar: '100', birimFiyat: '2', partiler: [{ emirTuru: 'rework', adet: '5' }, { emirTuru: 'seri', adet: '95' }] }] });
    assert.equal((await eskiPartili(undefined)).statusCode, 400);
    const kalan = await eskiPartili(satirId);
    assert.equal(kalan.statusCode, 200, kalan.body);
    satirId = kalan.json<SiparisAyrintisi>().satirlar[0]!.id;
    await o().sahip.sorgu("UPDATE siparisler_siparis_satiri_parti SET emir_turu = 'numune' WHERE satir_id = $1 AND emir_turu = 'rework'", [satirId]);
    const ozet = (await o().vt.tx((db) => siparisSatiriOzetleri(db, [satirId]))).get(satirId);
    assert.deepEqual(ozet?.partiler.map((p) => p.emirTuru), ['numune', 'seri']);
    assert.equal(ozet?.terminElle, false);
  });

  test('SIP-42 (3429-3 F): kalemin karşılama yolu kaydedilir ve okunur (verilmezse "uret"); stoktan kalemde parti 400; düzenleme yolu değiştirir', async () => {
    const s = await siparisAc({ satirlar: [{ malzemeNo: mamulNo, miktar: '5', birimFiyat: '1' }, { malzemeNo: mamulNo, miktar: '3', birimFiyat: '1', karsilama: 'stok' }] });
    assert.deepEqual(s.satirlar.map((k) => k.karsilama), ['uret', 'stok']);
    const partili = await gonder(yonetici, '/siparisler/ekle', govde({ satirlar: [{ malzemeNo: mamulNo, miktar: '5', birimFiyat: '1', karsilama: 'satin-al', partiler: [{ emirTuru: 'seri', adet: '5' }] }] }));
    assert.equal(partili.statusCode, 400, partili.body);
    assert.match(partili.body, /Partiler yalnız/);
    assert.equal((await gonder(yonetici, '/siparisler/ekle', govde({ satirlar: [{ malzemeNo: mamulNo, miktar: '5', birimFiyat: '1', karsilama: 'yok' }] }))).statusCode, 400);
    const yeni = await guncelle(s, { satirlar: [{ malzemeNo: mamulNo, miktar: '5', birimFiyat: '1', karsilama: 'satin-al' }] });
    assert.equal(yeni.statusCode, 200, yeni.body);
    assert.deepEqual(yeni.json<SiparisAyrintisi>().satirlar.map((k) => k.karsilama), ['satin-al']);
  });

  test('SIP-43 (3429-3 F2): ticari mal kaleminde yol verilmezse ya da "uret" gelirse "stok" kaydedilir; "satin-al" korunur', async () => {
    const ticari = await kartAc('ticari_mal');
    const s = await siparisAc({ satirlar: [
      { malzemeNo: ticari, miktar: '2', birimFiyat: '1' }, { malzemeNo: ticari, miktar: '1', birimFiyat: '1', karsilama: 'uret' },
      { malzemeNo: ticari, miktar: '1', birimFiyat: '1', karsilama: 'satin-al' }, { malzemeNo: mamulNo, miktar: '1', birimFiyat: '1' },
    ] });
    assert.deepEqual(s.satirlar.map((k) => k.karsilama), ['stok', 'stok', 'satin-al', 'uret']);
  });

  test('SIP-19 (3254 a): onay gerekçeyle geri alınır; emre bağlı kalemde yalnız termin değişir; yeniden onayda bağlı proje bitişi ve emir teslimi kayar', async () => {
    const taslak = await siparisAc();
    const onayli = (await gonder(yonetici, `/siparisler/${taslak.id}/onayla`, { surum: taslak.surum })).json<SiparisAyrintisi>();
    const satirId = onayli.satirlar[0]!.id;
    const proje = await gonder(yonetici, `/projeler/siparisten/${onayli.id}/ac`, { kod: `GA.${String(onayli.id)}`, ad: 'Geri alma' });
    assert.equal(proje.statusCode, 200, proje.body);
    const emir = async (teslim: string, bagli: boolean): Promise<number> => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, siparis_satiri_id, teslim, teslim_bagli)
       VALUES ($1, 'P', 'Deneme', 10, $2, $3, $4, $5::date, $6) RETURNING id`, [`ORN-GA-${randomUUID().slice(0, 8)}`, yoneticiId, mamulNo, satirId, teslim, bagli]))!.id;
    const bagliEmir = await emir(kaydir('2026-11-15'), true);
    const elleEmir = await emir(kaydir('2026-11-10'), false);
    const kapaliEmir = await emir(kaydir('2026-11-15'), true);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kapaliEmir]);

    assert.equal((await gonder(yonetici, `/siparisler/${onayli.id}/onay-geri-al`, { surum: onayli.surum })).statusCode, 400, 'gerekçesiz geri alınmaz');
    const geri = await gonder(yonetici, `/siparisler/${onayli.id}/onay-geri-al`, { surum: onayli.surum, neden: 'Müşteri termini kaydırdı' });
    assert.equal(geri.statusCode, 200, geri.body);
    const t = geri.json<SiparisAyrintisi>();
    assert.deepEqual([t.durum, t.onayZamani, t.satirlar[0]?.emreBagli], ['taslak', null, true]);
    assert.equal((await gonder(yonetici, `/siparisler/${t.id}/onay-geri-al`, { surum: t.surum, neden: 'x' })).statusCode, 422, 'taslağın onayı geri alınmaz');
    assert.equal((await gonder(yonetici, `/projeler/siparisten/${t.id}/ac`, { kod: `GB.${String(t.id)}`, ad: 'Yeni' })).statusCode, 400, 'onayı geri alınmış siparişten proje açılmaz');

    const kalem = { id: satirId, malzemeNo: mamulNo, miktar: '100', birimFiyat: '12.5', termin: null, aciklama: null };
    const miktar = await guncelle(t, { satirlar: [{ ...kalem, miktar: '90' }] });
    assert.deepEqual([miktar.statusCode, miktar.json().mesaj], [409, 'Kalem 1 emre, satın alma talebine ya da sevk işine bağlı. Adedi değiştirmek için siparişi onaylayın, sonra Düzenle (yeni sürüm).']);
    const silme = await guncelle(t, { satirlar: [{ ...kalem, id: undefined }] });
    assert.deepEqual([silme.statusCode, silme.json().mesaj], [409, 'Emre, satın alma talebine ya da sevk işine bağlı kalem silinemez (kalem 1).']);
    const sira = await guncelle(t, { satirlar: [{ ...kalem, id: undefined }, kalem] });
    assert.deepEqual([sira.statusCode, sira.json().mesaj], [409, 'Emre, satın alma talebine ya da sevk işine bağlı kalemin sırası değişmez (kalem 1).']);
    const yabanci = await guncelle(t, { satirlar: [kalem, { ...kalem, id: 2_000_000_000 }] });
    assert.equal(yabanci.statusCode, 409, yabanci.body);

    const tamam = await guncelle(t, { termin: kaydir('2026-11-25'), satirlar: [kalem, { malzemeNo: mamulNo, miktar: '5', birimFiyat: '1', termin: null, aciklama: null }] });
    assert.equal(tamam.statusCode, 200, tamam.body);
    const d = tamam.json<SiparisAyrintisi>();
    assert.deepEqual([d.satirlar[0]?.id, d.satirlar[0]?.emreBagli, d.satirlar[1]?.emreBagli, d.satirlar.length], [satirId, true, false, 2]);

    const yeniden = await gonder(yonetici, `/siparisler/${d.id}/onayla`, { surum: d.surum });
    assert.equal(yeniden.statusCode, 200, yeniden.body);
    const projeSonra = await o().sahip.tek<{ bitis: string; bagli: boolean }>(
      "SELECT to_char(bitis, 'YYYY-MM-DD') AS bitis, bitis_bagli AS bagli FROM projeler_proje WHERE id = $1", [proje.json<{ id: number }>().id]);
    assert.deepEqual(projeSonra, { bitis: kaydir('2026-11-25'), bagli: true }, 'bağlı proje bitişi yeni termine kayar');
    const teslim = async (id: number) => (await o().sahip.tek<{ t: string }>("SELECT to_char(teslim, 'YYYY-MM-DD') AS t FROM uretim_emri WHERE id = $1", [id]))?.t;
    assert.equal(await teslim(bagliEmir), kaydir('2026-11-25'), 'bağlı, başlamamış emrin teslimi kayar');
    assert.equal(await teslim(elleEmir), kaydir('2026-11-10'), 'elle değişmiş teslim olduğu gibi kalır');
    assert.equal(await teslim(kapaliEmir), kaydir('2026-11-15'), 'taslak ya da planlı olmayan emir değişmez');
  });

  test('SIP-40 (3427-4 a): onaylı sipariş gerekçeyle yeni sürüm alır; kalem yerinde kalır, termin emre ve projeye kayar, tahsilat yenilenir, sürüm geçmişi okunur', async () => {
    const taslak = await siparisAc();
    const yeniSurum = (s: SiparisAyrintisi, degisen: Record<string, unknown>, cerez = yonetici): Promise<LightMyRequestResponse> =>
      gonder(cerez, `/siparisler/${s.id}/yeni-surum`, { ...govde(), surum: s.surum, gerekce: 'Müşteri fiyatı ve termini değiştirdi', ...degisen });
    const t1 = await yeniSurum(taslak, { satirlar: [{ id: taslak.satirlar[0]!.id, malzemeNo: mamulNo, miktar: '100', birimFiyat: '13', termin: null, aciklama: null }] });
    assert.deepEqual([t1.statusCode, t1.json().mesaj], [422, 'Yalnız onaylı sipariş yeni sürümle düzenlenir.']);

    const onayli = (await gonder(yonetici, `/siparisler/${taslak.id}/onayla`, { surum: taslak.surum })).json<SiparisAyrintisi>();
    const satirId = onayli.satirlar[0]!.id;
    const kalem = { id: satirId, malzemeNo: mamulNo, miktar: '100', birimFiyat: '12.5', termin: null, aciklama: null };
    const proje = await gonder(yonetici, `/projeler/siparisten/${onayli.id}/ac`, { kod: `RV.${String(onayli.id)}`, ad: 'Yeni sürüm' });
    assert.equal(proje.statusCode, 200, proje.body);
    const bagliEmir = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, siparis_satiri_id, teslim, teslim_bagli)
       VALUES ($1, 'P', 'Deneme', 10, $2, $3, $4, $5, true) RETURNING id`, [`ORN-RV-${randomUUID().slice(0, 8)}`, yoneticiId, mamulNo, satirId, kaydir('2026-11-15')]))!.id;

    assert.equal((await yeniSurum(onayli, { satirlar: [kalem], gerekce: '' })).statusCode, 400, 'gerekçesiz yeni sürüm açılmaz');
    const yok = await yeniSurum(onayli, { satirlar: [kalem] });
    assert.deepEqual([yok.statusCode, yok.json().mesaj], [422, 'Değişiklik yok; yeni sürüm açılmadı.']);
    const miktar = await yeniSurum(onayli, { satirlar: [{ ...kalem, miktar: '90' }] });
    assert.deepEqual([miktar.statusCode, miktar.json().kod], [409, 'ONAY_GEREKLI'], '4895: adet etkisi görülmeden yazılmaz');
    const ekle = await yeniSurum(onayli, { satirlar: [kalem, { ...kalem, id: undefined }] });
    assert.equal(ekle.statusCode, 400, ekle.body);
    const firma = await yeniSurum(onayli, { firmaId: tedarikciId, satirlar: [kalem] });
    assert.equal(firma.statusCode, 400, firma.body);
    assert.equal((await gonder(operator, `/siparisler/${onayli.id}/yeni-surum`, { ...govde(), surum: onayli.surum, gerekce: 'Deneme' })).statusCode, 403);

    const r1 = await yeniSurum(onayli, { termin: kaydir('2026-11-25'), satirlar: [{ ...kalem, birimFiyat: '13' }] });
    assert.equal(r1.statusCode, 200, r1.body);
    const s1 = r1.json<SiparisAyrintisi>();
    assert.deepEqual([s1.durum, s1.termin, s1.satirlar[0]?.id, s1.satirlar[0]?.birimFiyat, s1.genelToplam], ['onayli', kaydir('2026-11-25'), satirId, '13.0000', '1560.00']);
    assert.equal(s1.surum, onayli.surum + 1);
    const tahsilat = await o().sahip.tek<{ tutar: string; sevk: string }>(
      "SELECT tutar::text AS tutar, to_char(sevk_tarihi, 'YYYY-MM-DD') AS sevk FROM finans_beklenen_tahsilat WHERE siparis_id = $1", [onayli.id]);
    assert.deepEqual(tahsilat, { tutar: '1560.00', sevk: kaydir('2026-11-25') }, 'beklenen tahsilat yeni tutar ve terminle');
    const projeSonra = await o().sahip.tek<{ bitis: string }>("SELECT to_char(bitis, 'YYYY-MM-DD') AS bitis FROM projeler_proje WHERE id = $1", [proje.json<{ id: number }>().id]);
    assert.equal(projeSonra?.bitis, kaydir('2026-11-25'), 'bağlı proje bitişi kayar');
    const teslim = await o().sahip.tek<{ t: string }>("SELECT to_char(teslim, 'YYYY-MM-DD') AS t FROM uretim_emri WHERE id = $1", [bagliEmir]);
    assert.equal(teslim?.t, kaydir('2026-11-25'), 'bağlı, başlamamış emrin teslimi kayar');
    assert.equal((await yeniSurum(onayli, { termin: kaydir('2026-11-26'), satirlar: [kalem] })).statusCode, 409, 'eski sürümle yazılmaz');

    const r2 = await yeniSurum(s1, { termin: kaydir('2026-11-25'), satirlar: [{ ...kalem, birimFiyat: '13', aciklama: 'Kaplamalı' }], gerekce: 'Açıklama eklendi' });
    assert.equal(r2.statusCode, 200, r2.body);

    const gecmis = (await oku(yonetici, `/siparisler/${onayli.id}/surumler`)).json<SiparisRevizyonlariCevabi>();
    assert.deepEqual(gecmis.revizyonlar.map((r) => [r.revNo, r.gerekce, r.logoGitmisti]), [[2, 'Açıklama eklendi', false], [1, 'Müşteri fiyatı ve termini değiştirdi', false]]);
    assert.deepEqual(gecmis.revizyonlar[1]?.degisiklikler, [
      { alan: 'termin', kalemSira: null, eski: kaydir('2026-11-15'), yeni: kaydir('2026-11-25'), fiyat: false },
      { alan: 'birimFiyat', kalemSira: 1, eski: '12.5000', yeni: '13', fiyat: true },
    ]);
    assert.deepEqual(gecmis.revizyonlar[0]?.degisiklikler, [{ alan: 'aciklama', kalemSira: 1, eski: null, yeni: 'Kaplamalı', fiyat: false }]);
    assert.equal(gecmis.revizyonlar[0]?.kisi !== null, true);

    const planlama = (await girisYap('planlama_proje')).cerez;
    const gizli = (await oku(planlama, `/siparisler/${onayli.id}/surumler`)).json<SiparisRevizyonlariCevabi>();
    assert.deepEqual(gizli.revizyonlar[1]?.degisiklikler[1], { alan: 'birimFiyat', kalemSira: 1, eski: null, yeni: null, fiyat: true }, 'fiyatı görmeyene değer gizli');
    assert.equal((await oku(operator, `/siparisler/${onayli.id}/surumler`)).statusCode, 403);
    assert.equal((await oku(yonetici, '/siparisler/999999/surumler')).statusCode, 404);

    // 3401-2 a: ceza ve vade fiyat yetkisine bağlıdır; yeni kayıtta fiyat: true, eski kayıtta fiyat: false olsa da alan adıyla maskelenir.
    const r3 = await yeniSurum(r2.json<SiparisAyrintisi>(), {
      termin: kaydir('2026-11-25'), cezaOraniGun: '0.5', cezaTavaniOrani: '10', odemeVadesiGun: 60,
      satirlar: [{ ...kalem, birimFiyat: '13', aciklama: 'Kaplamalı' }], gerekce: 'Ceza ve vade eklendi',
    });
    assert.equal(r3.statusCode, 200, r3.body);
    await o().sahip.sorgu(
      `INSERT INTO siparisler_siparis_revizyonu (siparis_id, rev_no, gerekce, kisi_id, onceki, degisiklikler, logo_gitmisti)
       VALUES ($1, 99, 'Eski kayıt', $2, '{}'::jsonb, $3::jsonb, false)`,
      [onayli.id, yoneticiId, JSON.stringify([{ alan: 'odemeVadesiGun', kalemSira: null, eski: '30', yeni: '60', fiyat: false }])]);
    await o().sahip.sorgu(
      `INSERT INTO siparisler_siparis_revizyonu (siparis_id, rev_no, gerekce, kisi_id, onceki, degisiklikler, logo_gitmisti)
       VALUES ($1, 100, 'KDV kaydı', $2, '{}'::jsonb, $3::jsonb, false)`,
      [onayli.id, yoneticiId, JSON.stringify([{ alan: 'kdvOrani', kalemSira: null, eski: '20', yeni: '10', fiyat: false }])]);
    const ticari = (r: SiparisRevizyonlariCevabi): unknown[] => r.revizyonlar.flatMap((x) => x.degisiklikler).filter((d) => d.alan === 'cezaOraniGun' || d.alan === 'cezaTavaniOrani' || d.alan === 'odemeVadesiGun');
    const tam = (await oku(yonetici, `/siparisler/${onayli.id}/surumler`)).json<SiparisRevizyonlariCevabi>();
    assert.deepEqual(ticari(tam), [
      { alan: 'odemeVadesiGun', kalemSira: null, eski: '30', yeni: '60', fiyat: false },
      { alan: 'cezaOraniGun', kalemSira: null, eski: null, yeni: '0.5', fiyat: true },
      { alan: 'cezaTavaniOrani', kalemSira: null, eski: null, yeni: '10', fiyat: true },
      { alan: 'odemeVadesiGun', kalemSira: null, eski: null, yeni: '60', fiyat: true },
    ], 'fiyat yetkisi olan değeri tam görür');
    const maskeli = (await oku(planlama, `/siparisler/${onayli.id}/surumler`)).json<SiparisRevizyonlariCevabi>();
    assert.deepEqual(ticari(maskeli).map((d) => d as { eski: unknown; yeni: unknown; fiyat: unknown }).map((d) => [d.eski, d.yeni, d.fiyat]),
      [[null, null, true], [null, null, true], [null, null, true], [null, null, true]], 'fiyat görmeyene ceza ve vade değeri gizli, eski kayıt dahil');
    assert.deepEqual(maskeli.revizyonlar.flatMap((x) => x.degisiklikler).find((d) => d.alan === 'kdvOrani'), { alan: 'kdvOrani', kalemSira: null, eski: '20', yeni: '10', fiyat: false }, 'KDV oranı fiyat sayılmaz, görünür kalır');
    assert.deepEqual(maskeli.revizyonlar.flatMap((x) => x.degisiklikler).find((d) => d.alan === 'termin' && d.kalemSira === null)?.yeni, kaydir('2026-11-25'), 'başlık termini maskelenmez');

    await assert.rejects(o().sahip.sorgu('UPDATE siparisler_siparis_revizyonu SET gerekce = $2 WHERE siparis_id = $1', [onayli.id, 'Değişti']), 'sürüm kaydı yalnız eklenir');
  });

  test('SIP-40 ek: fiyat görmeyenin fiyatı ve ticari şartı korunur, fiyatlı gövdesi 403; yalnız kalem termini yazılır; Logo işareti; değişti olayı; onaylayamayan 403', async () => {
    const taslak = await siparisAc({ odemeVadesiGun: 45 });
    const onayli = (await gonder(yonetici, `/siparisler/${taslak.id}/onayla`, { surum: taslak.surum })).json<SiparisAyrintisi>();
    const satirId = onayli.satirlar[0]!.id;
    const kalem = { id: satirId, malzemeNo: mamulNo, miktar: '100', birimFiyat: '12.5', termin: null, aciklama: null };
    const govdeR = (s: SiparisAyrintisi, degisen: Record<string, unknown>) => ({ ...govde(), surum: s.surum, gerekce: 'Deneme sürüm', ...degisen });

    // Onaylayamayan (siparisler.yaz ve fiyat görür, onayla yok) yeni sürüm açamaz.
    const muhasebe = (await girisYap('muhasebe_finans')).cerez;
    assert.equal((await gonder(muhasebe, `/siparisler/${onayli.id}/yeni-surum`, govdeR(onayli, { termin: kaydir('2026-11-20'), satirlar: [kalem] }))).statusCode, 403);

    // Fiyat görmeyen onaylayan: bugün böyle yerleşik rol yok; özel rol açılabilir. Uç fiyatGorur'u servise verir, burada servis doğrudan çağrılır.
    const kisi = { id: yoneticiId, ad: 'Deneme', islemler: ['siparisler.oku', 'siparisler.onayla'], roller: [] } as unknown as Kullanici;
    const fiyatli = siparisRevizyonGovdesi.parse(govdeR(onayli, { termin: kaydir('2026-11-20'), satirlar: [kalem] }));
    await assert.rejects(o().vt.tx((db) => siparisRevizeEt(db, kisi, onayli.id, fiyatli, false)), (h: { kod?: string }) => h.kod === 'YETKI_YOK');
    const fiyatsiz = siparisRevizyonGovdesi.parse(govdeR(onayli, { termin: kaydir('2026-11-20'), odemeVadesiGun: null, satirlar: [{ ...kalem, birimFiyat: null }] }));
    const r1 = await o().vt.tx((db) => siparisRevizeEt(db, kisi, onayli.id, fiyatsiz, false));
    assert.deepEqual([r1.termin, r1.satirlar[0]?.birimFiyat, r1.odemeVadesiGun], [kaydir('2026-11-20'), '12.5000', 45], 'kayıtlı fiyat ve vade korunur');

    // Yalnız kalem termini değişen sürüm kalemi yazar; değişti olayı verilir.
    const olaylar: number[] = [];
    const birak = siparisDegistiDinle(async (_db, olay) => { if (olay.siparisId === onayli.id) olaylar.push(olay.siparisId); });
    try {
      const r2 = await gonder(yonetici, `/siparisler/${onayli.id}/yeni-surum`, govdeR(r1, { termin: kaydir('2026-11-20'), odemeVadesiGun: 45, satirlar: [{ ...kalem, termin: kaydir('2026-11-18') }] }));
      assert.equal(r2.statusCode, 200, r2.body);
      assert.equal(r2.json<SiparisAyrintisi>().satirlar[0]?.termin, kaydir('2026-11-18'));
      assert.deepEqual(olaylar, [onayli.id]);
    } finally { birak(); }

    // Logo'ya gitmiş siparişte sürüm işaretlidir.
    const t = await gonder(yonetici, '/siparisler/teklifler/ekle', { firmaId: musteriId, baslik: 'Logo', satirlar: [{ malzemeNo: mamulNo, tanim: 'Deneme', miktar: '1' }] });
    assert.equal(t.statusCode, 200, t.body);
    const ta = t.json<TeklifAyrintisi>();
    const v = await gonder(yonetici, `/siparisler/teklifler/${ta.id}/surum-ver`, { surum: ta.surum, fiyatlar: [{ satirId: ta.satirlar[0]!.id, birimFiyat: '10' }], iskontoOrani: '0' });
    assert.equal(v.statusCode, 200, v.body);
    await o().sahip.sorgu(
      `INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no, siparis_id, durum, logo_kayit_no, gonderildi)
       VALUES ('siparis', $1, 1, $2, 'gonderildi', 'ORN-LOGO-1', now())`, [ta.id, onayli.id]);
    const sonHal = (await oku(yonetici, `/siparisler/${onayli.id}`)).json<SiparisAyrintisi>();
    const r3 = await gonder(yonetici, `/siparisler/${onayli.id}/yeni-surum`, govdeR(sonHal, { termin: kaydir('2026-11-22'), odemeVadesiGun: 45, satirlar: [{ ...kalem, termin: kaydir('2026-11-18') }] }));
    assert.equal(r3.statusCode, 200, r3.body);
    const gecmis = (await oku(yonetici, `/siparisler/${onayli.id}/surumler`)).json<SiparisRevizyonlariCevabi>();
    assert.deepEqual(gecmis.revizyonlar.map((r) => [r.revNo, r.logoGitmisti]), [[3, true], [2, false], [1, false]]);
  });

  test('SIP-19 (3254 a): emre bağlı partili kalemde parti çıkarılamaz ve değişmez (409, partiler yerinde); aynı partilerle kayıt geçer', async () => {
    const partiler = [{ emirTuru: 'fai', adet: '10' }, { emirTuru: 'seri', adet: '90' }];
    const taslak = await siparisAc({ satirlar: [{ malzemeNo: mamulNo, miktar: '100', birimFiyat: '1', partiler }] });
    const onayli = (await gonder(yonetici, `/siparisler/${taslak.id}/onayla`, { surum: taslak.surum })).json<SiparisAyrintisi>();
    const satir = onayli.satirlar[0]!;
    const fai = satir.partiler.find((x) => x.emirTuru === 'fai')!.id;
    await o().sahip.sorgu(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, siparis_satiri_id, siparis_parti_id)
       VALUES ($1, 'P', 'Deneme', 10, $2, $3, $4, $5)`, [`ORN-GP-${randomUUID().slice(0, 8)}`, yoneticiId, mamulNo, satir.id, fai]);
    const t = (await gonder(yonetici, `/siparisler/${onayli.id}/onay-geri-al`, { surum: onayli.surum, neden: 'Deneme parti' })).json<SiparisAyrintisi>();
    assert.equal(t.satirlar[0]?.emreBagli, true);

    const kalem = { id: satir.id, malzemeNo: mamulNo, miktar: '100', birimFiyat: '1', termin: null, aciklama: null };
    const DEGISMEZ = 'Emre, satın alma talebine ya da sevk işine bağlı kalemde yalnız termin değişir (kalem 1).';
    const cikar = await guncelle(t, { satirlar: [{ ...kalem, partiler: [] }] });
    assert.deepEqual([cikar.statusCode, cikar.json().mesaj], [409, DEGISMEZ], 'parti çıkarılamaz');
    const degistir = await guncelle(t, { satirlar: [{ ...kalem, partiler: [{ emirTuru: 'fai', adet: '20' }, { emirTuru: 'seri', adet: '80' }] }] });
    assert.deepEqual([degistir.statusCode, degistir.json().mesaj], [409, DEGISMEZ], 'parti adedi değişmez');
    const yerinde = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_siparis_satiri_parti WHERE satir_id = $1', [satir.id]);
    assert.equal(yerinde?.n, 2, 'ret partilere dokunmaz');

    const ayni = await guncelle(t, { termin: kaydir('2026-11-25'), satirlar: [{ ...kalem, partiler }] });
    assert.equal(ayni.statusCode, 200, ayni.body);
    assert.deepEqual(ayni.json<SiparisAyrintisi>().satirlar[0]?.partiler.map((x) => x.id).sort(), satir.partiler.map((x) => x.id).sort(), 'parti kimlikleri korunur');
  });

  test('SIP-08 müşteri sipariş no aynı firmada tekil; iptal edilen siparişin numarası yeniden kullanılabilir', async () => {
    const no = `MSN-${randomUUID().slice(0, 8)}`;
    const ilk = await siparisAc({ musteriSiparisNo: no });
    const ikinci = await gonder(yonetici, '/siparisler/ekle', govde({ musteriSiparisNo: no }));
    assert.equal(ikinci.statusCode, 409, ikinci.body);
    await gonder(yonetici, `/siparisler/${ilk.id}/iptal`, { surum: ilk.surum, neden: 'yeniden açılacak' });
    assert.equal((await gonder(yonetici, '/siparisler/ekle', govde({ musteriSiparisNo: no }))).statusCode, 200);
  });

  test('numara ortak sayaçtan artar ve tekildir; yılı kayıt anının yılıdır; dolu numara atlanır; liste durum ve aramayla süzülür', async () => {
    const a = await siparisAc();
    const b = await siparisAc();
    const sira = (no: string) => Number(no.split('-')[2]);
    assert.equal(sira(b.no), sira(a.no) + 1);
    // Sipariş tarihi geçen yılın son günlerindendir; sabit tarih iki yıllık sınırı aşınca açılamaz olurdu.
    const buYil = Number(tesisGunu(Date.now()).slice(0, 4));
    const eski = await siparisAc({ siparisTarihi: `${buYil - 1}-12-30`, termin: `${buYil}-01-10` });
    assert.match(eski.no, new RegExp(`^SS-${tesisGunu(Date.now()).slice(0, 4)}-`));
    // Sayaç baştan başlasa da var olan numara yeniden verilmez (eski sayaçtan gelen numaralar böyle korunur).
    await o().sahip.sorgu("DELETE FROM ayar_numara_sayaci WHERE anahtar = 'siparisler.siparis-no'");
    assert.equal(sira((await siparisAc()).no), sira(eski.no) + 1);
    const liste = (await oku(yonetici, `/siparisler?ara=${encodeURIComponent(b.no)}`)).json<SiparisListesiCevabi>();
    assert.deepEqual(liste.satirlar.map((s) => s.id), [b.id]);
    const iptaller = (await oku(yonetici, '/siparisler?durum=iptal&sayfaBoyu=200')).json<SiparisListesiCevabi>();
    assert.ok(iptaller.satirlar.length > 0);
    assert.ok(iptaller.satirlar.every((s) => s.durum === 'iptal'));
  });

  test('numara kalıbı Sistem Ayarları\'ndan değişir; 16 karakteri aşabilecek kalıp kaydedilmez, var olan numara değişmez', async () => {
    const once = await siparisAc();
    const kalip = async (deger: string, durum = 200) => assert.equal((await gonder(yonetici, '/ayarlar/siparisler.siparis-no/degistir', { deger })).statusCode, durum);
    await kalip('SAT{YY}{AA}{SAYAC:4}');
    const yeni = await siparisAc();
    assert.match(yeni.no, /^SAT\d{4}0001$/);
    // 3399 a: sınır kalıp kaydında denetlenir ({FIRMA} en uzun kodla sayılır).
    await kalip('SATISSIPARIS-{YYYY}-{SAYAC:3}', 400);
    await kalip('{FIRMA}-SS-{YYYY}-{SAYAC:3}', 400);
    assert.match((await siparisAc()).no, /^SAT\d{4}0002$/);
    await kalip('SS-{YYYY}-{SAYAC:3}');
    assert.equal((await oku(yonetici, `/siparisler/${once.id}`)).json<SiparisAyrintisi>().no, once.no);
  });

  test('2120: kalem ve kart seçeneği kartın Açıklama 1-3\'ünü dolu olanlar sırasıyla taşır; açıklamasız kartta boş dizi', async () => {
    const aciklamali = await kartAc('mamul');
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET aciklama_1 = 'Deneme ac 1', aciklama_2 = NULL, aciklama_3 = 'Deneme ac 3' WHERE no = $1", [aciklamali]);
    const s = await siparisAc({
      satirlar: [
        { malzemeNo: aciklamali, miktar: '1', birimFiyat: '1', termin: null, aciklama: null },
        { malzemeNo: mamulNo, miktar: '1', birimFiyat: '1', termin: null, aciklama: null },
      ],
    });
    assert.deepEqual(s.satirlar.map((r) => r.aciklamalar), [['Deneme ac 1', 'Deneme ac 3'], []]);
    const okunan = (await oku(yonetici, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual(okunan.satirlar[0]?.aciklamalar, ['Deneme ac 1', 'Deneme ac 3']);
    const c = await oku(yonetici, '/siparisler/malzeme-secenekleri?ara=SIP-DNM');
    const secenek = c.json<{ satirlar: { no: number; aciklamalar: string[] }[] }>().satirlar.find((m) => m.no === aciklamali);
    assert.deepEqual(secenek?.aciklamalar, ['Deneme ac 1', 'Deneme ac 3']);
  });

  test('SIP-02 seçim: kart seçenekleri yalnız aktif satılan türleri verir, aramayla süzülür; işlemi olmayan rol 403', async () => {
    const c = await oku(yonetici, '/siparisler/malzeme-secenekleri?ara=SIP-DNM');
    assert.equal(c.statusCode, 200, c.body);
    const nolar = c.json<{ satirlar: { no: number; tur: string }[] }>().satirlar.map((m) => m.no);
    assert.ok(nolar.includes(mamulNo));
    assert.ok(!nolar.includes(sarfNo));
    assert.equal((await oku(operator, '/siparisler/malzeme-secenekleri')).statusCode, 403);
  });

  test('disari: sipariş satırı özeti; olmayan kimlik haritada yok, boş dizi boş harita', async () => {
    const s = await siparisAc({ termin: kaydir('2026-12-01') });
    const satirId = s.satirlar[0]!.id;
    const harita = await o().vt.tx((db) => siparisSatiriOzetleri(db, [satirId, satirId, 999999]));
    assert.deepEqual([...harita.keys()], [satirId]);
    assert.deepEqual(harita.get(satirId), {
      id: satirId, siparisId: s.id, siparisNo: s.no, siparisDurumu: 'taslak', firmaId: musteriId, sira: 1, malzemeNo: mamulNo,
      miktar: '100.000', termin: kaydir('2026-12-01'), birimFiyat: '12.5000', tutar: '1250.00', paraBirimi: 'TRY', cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null,
      terminElle: false, partiler: [], teslimTakvimi: [], karsilama: 'uret', projeId: s.proje?.id ?? null, musteriSiparisNo: null,
    });
    await o().sahip.sorgu("UPDATE siparisler_siparis SET musteri_siparis_no = 'ORN-PO-118' WHERE id = $1", [s.id]);
    assert.equal((await o().vt.tx((db) => siparisSatiriOzetleri(db, [satirId]))).get(satirId)?.musteriSiparisNo, 'ORN-PO-118');
    assert.equal((await o().vt.tx((db) => siparisSatiriOzetleri(db, []))).size, 0);
  });

  test('SIP-13 disari: siparişin satırları sıra ile özetlenir; birim fiyat emir adedi oranı için verilir, fiyatsız satırda null (224, 225)', async () => {
    const s = await siparisAc({
      satirlar: [
        { malzemeNo: mamulNo, miktar: '40', birimFiyat: '10', termin: kaydir('2026-12-01'), aciklama: null },
        { malzemeNo: mamulNo, miktar: '60', birimFiyat: null, termin: null, aciklama: null },
      ],
    });
    const satirlar = await o().vt.tx((db) => siparisinSatirOzetleri(db, s.id));
    assert.deepEqual(satirlar.map((x) => [x.sira, x.miktar, x.birimFiyat, x.tutar, x.termin]), [
      [1, '40.000', '10.0000', '400.00', kaydir('2026-12-01')],
      [2, '60.000', null, null, s.termin],
    ]);
    assert.deepEqual(satirlar.map((x) => x.id), s.satirlar.map((x) => x.id));
    assert.deepEqual(await o().vt.tx((db) => siparisinSatirOzetleri(db, 999999)), []);
  });

  test('SIP-09 öncelik alanları: gecikme cezası (%/gün) ve tavanı boş olabilir; verilirse saklanır, plan disari ile satır tutarıyla okur; 0-100 dışı reddedilir', async () => {
    const bos = await siparisAc();
    assert.deepEqual([bos.cezaOraniGun, bos.cezaTavaniOrani], [null, null]);
    let s = await siparisAc({ cezaOraniGun: '0.5', cezaTavaniOrani: '10', paraBirimi: 'EUR' });
    assert.deepEqual([s.cezaOraniGun, s.cezaTavaniOrani], ['0.500', '10.00']);
    const g = await gonder(yonetici, `/siparisler/${s.id}/guncelle`, { ...govde({ cezaOraniGun: '1.25', cezaTavaniOrani: null, paraBirimi: 'EUR' }), surum: s.surum });
    assert.equal(g.statusCode, 200, g.body);
    s = g.json<SiparisAyrintisi>();
    assert.deepEqual([s.cezaOraniGun, s.cezaTavaniOrani], ['1.250', null]);
    const ozet = (await o().vt.tx((db) => siparisSatiriOzetleri(db, [s.satirlar[0]!.id]))).get(s.satirlar[0]!.id);
    assert.deepEqual([ozet?.tutar, ozet?.paraBirimi, ozet?.cezaOraniGun, ozet?.cezaTavaniOrani], ['1250.00', 'EUR', '1.250', null]);
    for (const hatali of [{ cezaOraniGun: '100.5' }, { cezaTavaniOrani: '101' }, { cezaOraniGun: '-1' }]) {
      assert.equal((await gonder(yonetici, '/siparisler/ekle', govde(hatali))).statusCode, 400, JSON.stringify(hatali));
    }
  });

  test('SIP-12 (205 a): ödeme vadesi (gün) boş olabilir; verilirse saklanır, plan disari ile okur; 0-365 dışı ve kesirli reddedilir', async () => {
    const bos = await siparisAc();
    assert.equal(bos.odemeVadesiGun, null);
    let s = await siparisAc({ odemeVadesiGun: 60 });
    assert.equal(s.odemeVadesiGun, 60);
    const g = await gonder(yonetici, `/siparisler/${s.id}/guncelle`, { ...govde({ odemeVadesiGun: null }), surum: s.surum });
    assert.equal(g.statusCode, 200, g.body);
    s = g.json<SiparisAyrintisi>();
    assert.equal(s.odemeVadesiGun, null);
    const vadeli = await siparisAc({ odemeVadesiGun: 90 });
    const ozet = (await o().vt.tx((db) => siparisSatiriOzetleri(db, [vadeli.satirlar[0]!.id]))).get(vadeli.satirlar[0]!.id);
    assert.equal(ozet?.odemeVadesiGun, 90);
    for (const hatali of [{ odemeVadesiGun: -1 }, { odemeVadesiGun: 366 }, { odemeVadesiGun: 30.5 }]) {
      assert.equal((await gonder(yonetici, '/siparisler/ekle', govde(hatali))).statusCode, 400, JSON.stringify(hatali));
    }
  });

  test('2132c (2132-1): onaylanan sipariş finansa beklenen tahsilat düşer; vade termin + sipariş vadesi, yoksa firma vadesi, yoksa 0; fatura kalanı düşürür; iptal siler; okuma finans.oku ister', async () => {
    kablola();
    const liste = async () => (await oku(yonetici, '/finans/beklenen-tahsilatlar')).json<BeklenenTahsilatlarCevabi>().tahsilatlar;
    const satiri = async (id: number) => (await liste()).find((x) => x.siparisId === id);
    const onayla = async (x: SiparisAyrintisi) => {
      const c = await gonder(yonetici, `/siparisler/${x.id}/onayla`, { surum: x.surum });
      assert.equal(c.statusCode, 200, c.body);
      return c.json<SiparisAyrintisi>();
    };
    // Taslak sipariş tahsilat açmaz.
    const a = await siparisAc({ odemeVadesiGun: 60 });
    assert.equal(await satiri(a.id), undefined);
    const ao = await onayla(a);
    const t = await satiri(a.id);
    assert.deepEqual([t?.tutar, t?.kalan, t?.sevkTarihi, t?.sevkKaynagi, t?.vadeGun, t?.vade, t?.siparisNo], ['1500.00', '1500.00', kaydir('2026-11-15'), 'termin', 60, kaydir('2027-01-14'), a.no]);
    // 2132-1 teyit: sevk günü okumada sevkiyattan gelir; planlanan gün vadeyi oynatır, yola çıkan iş (erken sevk) öne çeker, iptal iş sayılmaz.
    const sevkler: { isId: number | null; kalemId: number; tarih: string; belgeNo: string | null; durum: string; adet: string | null; iptal: boolean }[] = [];
    satisSevkleriCozucusu(async (_db, id) => (id === a.id ? sevkler : []));
    try {
      const sevk = async () => { const x = await satiri(a.id); return [x?.sevkTarihi, x?.sevkKaynagi, x?.vade]; };
      sevkler.push({ isId: 1, kalemId: 1, adet: '1.0000', tarih: kaydir('2026-11-20'), belgeNo: null, durum: 'planlandi', iptal: false }, { isId: 2, kalemId: 2, adet: '1.0000', tarih: kaydir('2026-11-10'), belgeNo: null, durum: 'yolda', iptal: true });
      assert.deepEqual(await sevk(), [kaydir('2026-11-20'), 'plan', kaydir('2027-01-19')]);
      sevkler.push({ isId: 3, kalemId: 3, adet: '1.0000', tarih: kaydir('2026-11-12'), belgeNo: 'IRS-1', durum: 'yolda', iptal: false });
      assert.deepEqual(await sevk(), [kaydir('2026-11-12'), 'gercek', kaydir('2027-01-11')]);
      sevkler.push({ isId: null, kalemId: 4, adet: '1.0000', tarih: kaydir('2026-11-11'), belgeNo: null, durum: 'tamamlandi', iptal: false });
      assert.deepEqual(await sevk(), [kaydir('2026-11-11'), 'gercek', kaydir('2027-01-10')], 'firmanın depodan aldığı ürün gerçekleşen sevktir (4720)');
    } finally {
      satisSevkleriCozucusu(siparisinSevkleri);
    }
    // Sipariş vadesi boşsa firmanın varsayılan vadesi, o da boşsa 0.
    const vadeliFirma = (await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: `Deneme Firma ${(sayac += 1)}`, tur: 'musteri', vadeGunu: 45 })).json<{ firma: { id: number } }>().firma.id;
    const b = await onayla(await siparisAc({ firmaId: vadeliFirma }));
    assert.deepEqual([(await satiri(b.id))?.vadeGun, (await satiri(b.id))?.vade], [45, kaydir('2026-12-30')]);
    const c = await onayla(await siparisAc());
    assert.deepEqual([(await satiri(c.id))?.vadeGun, (await satiri(c.id))?.vade], [0, kaydir('2026-11-15')]);
    // Kısmi satış faturası kalanı düşürür; tamamı faturalanınca satır listeden çıkar.
    const fatura = (tutar: number, ek: Record<string, unknown> = {}) => gonder(yonetici, '/finans/belgeler/ekle', {
      yon: 'gelir', kategori: 'urun_satisi', firmaId: musteriId, belgeNo: `DS-${(sayac += 1)}`, belgeTarihi: kaydir('2026-10-20'), vade: kaydir('2026-12-20'), tutar, kdvOrani: 20, siparisId: a.id, ...ek,
    });
    const f1 = await fatura(500);
    assert.equal(f1.statusCode, 200, f1.body);
    assert.deepEqual([(await satiri(a.id))?.faturalanan, (await satiri(a.id))?.kalan], ['600.00', '900.00']);
    // 4832: fatura formunun kalanı listeden farklı olarak tamamı faturalanan ve aşılan siparişte de gelir; toplamı bilinmeyende null.
    const formKalani = async (id: number, firmaId = musteriId) =>
      (await oku(yonetici, `/finans/satis-siparisleri?firmaId=${firmaId}`)).json<SatisSiparisleriCevabi>().siparisler.find((x) => x.id === id)?.faturaKalani;
    assert.deepEqual(await formKalani(a.id), { paraBirimi: 'TRY', kalan: '900.00' });
    const doviz = await fatura(500, { paraBirimi: 'EUR', kur: 35.5 });
    assert.equal(doviz.statusCode, 200, doviz.body);
    assert.deepEqual(await formKalani(a.id), { paraBirimi: 'TRY', kalan: '900.00' }, 'başka para birimindeki fatura düşülmez');
    const f2 = await fatura(750);
    assert.equal(f2.statusCode, 200, f2.body);
    assert.equal(await satiri(a.id), undefined);
    assert.deepEqual(await formKalani(a.id), { paraBirimi: 'TRY', kalan: '0.00' });
    const f3 = await fatura(100);
    assert.equal(f3.statusCode, 200, 'uyarı kaydı durdurmaz');
    assert.deepEqual(await formKalani(a.id), { paraBirimi: 'TRY', kalan: '-120.00' });
    const f3Belge = f3.json<{ belge: { id: number; surum: number } }>().belge;
    assert.equal((await gonder(yonetici, `/finans/belgeler/${f3Belge.id}/iptal`, { surum: f3Belge.surum, neden: 'Deneme' })).statusCode, 200);
    assert.deepEqual(await formKalani(a.id), { paraBirimi: 'TRY', kalan: '0.00' }, 'iptal edilen fatura düşülmez');
    const iade = await fatura(100, { yon: 'gider', tur: 'iade', kategori: 'satis_iadesi', iadeBelgeId: f1.json<{ belge: { id: number } }>().belge.id, siparisId: undefined });
    assert.equal(iade.statusCode, 200, iade.body);
    assert.deepEqual(await formKalani(a.id), { paraBirimi: 'TRY', kalan: '120.00' }, 'satış iadesi kalanı geri açar');
    // Kapanan sipariş kalır; iptal edilen siparişin satırı silinir.
    const k = await gonder(yonetici, `/siparisler/${b.id}/kapat`, { surum: b.surum, neden: 'Deneme kapanış (SIP-41)' });
    assert.equal(k.statusCode, 200, k.body);
    assert.notEqual(await satiri(b.id), undefined);
    const ip = await gonder(yonetici, `/siparisler/${c.id}/iptal`, { surum: c.surum, neden: 'müşteri vazgeçti' });
    assert.equal(ip.statusCode, 200, ip.body);
    assert.equal(await satiri(c.id), undefined);
    // Okuma finans.oku ister; yetkisiz onay da tahsilat yazmaz.
    assert.equal((await oku(operator, '/finans/beklenen-tahsilatlar')).statusCode, 403);
    const d = await siparisAc();
    assert.equal((await gonder(operator, `/siparisler/${d.id}/onayla`, { surum: d.surum })).statusCode, 403);
    assert.equal(await satiri(d.id), undefined);
    assert.equal(ao.durum, 'onayli');
  });

  test('SIP-15 (E-24) ret: işlemi olmayana her uç 403, salt okuyana yazma 403, planlamaya onay geçişleri 403; olmayan siparişe 404; kayıt değişmez', async () => {
    const s = await siparisAc();
    const kalite = (await girisYap('kalite')).cerez;
    const planlama = (await girisYap('planlama_proje')).cerez;
    const yazma = (id: number, surum: number): [string, Record<string, unknown>][] => [
      ['/siparisler/ekle', govde()],
      [`/siparisler/${id}/guncelle`, { ...govde(), surum }],
      [`/siparisler/${id}/onayla`, { surum }],
      [`/siparisler/${id}/kapat`, { surum, neden: 'Deneme' }],
      [`/siparisler/${id}/iptal`, { surum, neden: 'Deneme' }],
      [`/siparisler/${id}/onay-geri-al`, { surum, neden: 'Deneme' }],
      [`/siparisler/${id}/yeni-surum`, { ...govde(), surum, gerekce: 'Deneme' }],
      [`/siparisler/${id}/arsivle`, { surum }],
      [`/siparisler/${id}/arsivden-cikar`, { surum }],
    ];
    const once = (await oku(yonetici, '/siparisler')).json<SiparisListesiCevabi>().toplam;
    for (const yol of ['/siparisler', '/siparisler/malzeme-secenekleri', `/siparisler/${s.id}`]) {
      const c = await oku(operator, yol);
      assert.deepEqual([c.statusCode, c.body.includes(s.no)], [403, false], yol);
    }
    for (const [yol, g] of yazma(s.id, s.surum)) assert.equal((await gonder(operator, yol, g)).statusCode, 403, yol);
    assert.equal((await oku(kalite, '/siparisler')).statusCode, 200);
    assert.equal((await oku(kalite, `/siparisler/${s.id}`)).statusCode, 200);
    assert.equal((await oku(kalite, '/siparisler/malzeme-secenekleri')).statusCode, 403);
    for (const [yol, g] of yazma(s.id, s.surum)) assert.equal((await gonder(kalite, yol, g)).statusCode, 403, yol);
    for (const [yol, g] of yazma(s.id, s.surum).slice(2)) assert.equal((await gonder(planlama, yol, g)).statusCode, 403, yol);

    assert.equal((await oku(yonetici, '/siparisler/999999')).statusCode, 404);
    for (const [yol, g] of yazma(999999, 1).slice(1)) {
      const c = await gonder(yonetici, yol, g);
      assert.equal(c.statusCode, 404, `${yol} ${c.body}`);
      assert.match(c.body, /Sipariş bulunamadı/);
    }
    const sonra = (await oku(yonetici, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual([sonra.durum, sonra.surum], ['taslak', s.surum]);
    assert.equal((await oku(yonetici, '/siparisler')).json<SiparisListesiCevabi>().toplam, once);
  });

  // Testler aynı veritabanını paylaşır: özet sayıları önce ve sonra okunur, fark ölçülür.
  test('SIP-16 (76 a) ana sayfa özeti: açık teklif, 7 gün içinde termin, geciken onaylı sipariş ve aylık seri sunucuda sayılır; fiyat taşımaz', async () => {
    const ozet = async (): Promise<SiparisOzetiCevabi> => {
      const c = await oku(yonetici, '/siparisler/ozet');
      assert.equal(c.statusCode, 200, c.body);
      return c.json<SiparisOzetiCevabi>();
    };
    const once = await ozet();
    const oncekiDagilim = (await oku(yonetici, '/siparisler/termin-dagilimi')).json<TerminDagilimiCevabi>();
    const gun = (fark: number): string => tesisGunu(Date.now() + fark * 86_400_000);
    const onayla = async (fark: number): Promise<number> => {
      // Aylık seri son altı ayı sipariş tarihiyle sayar; varsayılan sabit tarih takvim ilerleyince pencereden çıkardı.
      const s = await siparisAc({ siparisTarihi: gun(-7), termin: gun(7) });
      const c = await gonder(yonetici, `/siparisler/${s.id}/onayla`, { surum: s.surum });
      assert.equal(c.statusCode, 200, c.body);
      // Termin geçmişe ancak doğrudan yazılır (SIP-07: termin sipariş tarihinden önce olamaz); sayım yalnız terminle ilgilidir.
      await o().sahip.sorgu('UPDATE siparisler_siparis SET siparis_tarihi = LEAST(siparis_tarihi, $2::date), termin = $2::date WHERE id = $1', [s.id, gun(fark)]);
      return s.id;
    };
    await onayla(-1);
    await onayla(0);
    await onayla(6);
    await onayla(7);
    // Taslak sipariş termine bakılmadan sayılmaz.
    const taslak = await siparisAc();
    await o().sahip.sorgu('UPDATE siparisler_siparis SET siparis_tarihi = $2::date, termin = $2::date WHERE id = $1', [taslak.id, gun(-3)]);
    const t = await gonder(yonetici, '/siparisler/teklifler/ekle', {
      firmaId: musteriId, baslik: 'Deneme talebi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: mamulNo, tanim: 'Deneme parça', miktar: '5' }],
    });
    assert.equal(t.statusCode, 200, t.body);
    const red = await gonder(yonetici, '/siparisler/teklifler/ekle', {
      firmaId: musteriId, baslik: 'Deneme talebi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: mamulNo, tanim: 'Deneme parça', miktar: '5' }],
    });
    await o().sahip.sorgu("UPDATE siparisler_teklif SET durum = 'red', not_metni = 'Deneme reddi' WHERE id = $1", [red.json<TeklifAyrintisi>().id]);

    const sonra = await ozet();
    // Yönetim panosu (kart 1773): aynı siparişler termin aralığına düşer; -1 gecikmiş, 0 ve 6 ile 7 ilk iki aralıkta.
    const dagilimFarki = (await oku(yonetici, '/siparisler/termin-dagilimi')).json<TerminDagilimiCevabi>().araliklar.map((a) => [a.aralik, a.sayi] as const);
    const dagilimOnce = new Map(oncekiDagilim.araliklar.map((a) => [a.aralik, a.sayi]));
    assert.deepEqual(dagilimFarki.map(([a, n]) => [a, n - (dagilimOnce.get(a) ?? 0)]), [['gecikmis', 1], ['0-3', 1], ['4-7', 2], ['8-14', 0], ['15+', 0]]);
    assert.deepEqual(
      [sonra.acikTeklif - once.acikTeklif, sonra.yaklasanTermin - once.yaklasanTermin, sonra.gecikenSiparis - once.gecikenSiparis],
      [1, 2, 1],
    );
    assert.equal(sonra.aylik.length, 6);
    assert.equal(sonra.aylik.at(-1)?.ay, gun(0).slice(0, 7));
    assert.equal(sonra.aylik.reduce((t2, a) => t2 + a.sayi, 0) >= once.aylik.reduce((t2, a) => t2 + a.sayi, 0) + 3, true);
    assert.equal(JSON.stringify(sonra).includes('Fiyat'), false);
  });

  test('SIP-16 ret: özet listeyi okuyana açıktır; satış okur, işlemi olmayan rol 403, girişsiz 401', async () => {
    const satis = (await girisYap('satis')).cerez;
    assert.equal((await oku(satis, '/siparisler/ozet')).statusCode, 200);
    assert.equal((await oku(operator, '/siparisler/ozet')).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: '/api/siparisler/ozet' })).statusCode, 401);
    assert.equal((await oku(satis, '/siparisler/termin-dagilimi')).statusCode, 200);
    assert.equal((await oku(operator, '/siparisler/termin-dagilimi')).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: '/api/siparisler/termin-dagilimi' })).statusCode, 401);
  });

  // Alıcıyı kademe motoru seçer: siparişi okuyamayan biri alıcı olursa bildirimi ona ret açar.
  test('5377 E1: termin ve onay uyarısını alan herkes bildirimdeki siparişi açabilir (bütün roller)', async () => {
    kablola();
    const roller = await o().vt.sorgu<{ kod: string }>("SELECT kod FROM rol WHERE kod <> 'yonetici' ORDER BY kod");
    const cerezler = new Map([[yoneticiId, yonetici]]);
    for (const r of roller) { const k = await girisYap(r.kod); cerezler.set(k.id, k.cerez); }
    const termini = await siparisAc();
    const onay = await siparisAc();
    await o().sahip.sorgu("UPDATE siparisler_siparis SET durum = 'onayli', onaylayan_id = $2, onay_zamani = now() WHERE id = $1", [termini.id, yoneticiId]);
    // Kademeler gün gün ilerler: sahip, yapan, yönetici ve devralan ayrı günlerde alır.
    for (let gun = 0; gun <= 60; gun += 1) await o().vt.tx((db) => kademeleriIlerlet(db, new Date(Date.parse(`${kaydir('2026-11-10')}T09:00:00Z`) + gun * 86_400_000)));
    for (const s of [termini, onay]) {
      const alanlar = await o().vt.sorgu<{ kisi: number; tur: string }>("SELECT kisi_id AS kisi, tur FROM bildirim_kaydi WHERE tur LIKE 'siparisler.kademe-%' AND yol = $1", [`/siparisler/${s.id}`]);
      assert.ok(new Set(alanlar.map((x) => x.kisi)).size > 1, `${s.no}: ${JSON.stringify(alanlar)}`);
      for (const a of alanlar) {
        const cerez = cerezler.get(a.kisi);
        // Dosyanın önceki denemelerinin kişileri de alıcıdır; onların rolü yukarıda ayrıca kuruldu.
        if (cerez !== undefined) assert.equal((await oku(cerez, `/siparisler/${s.id}`)).statusCode, 200, a.tur);
      }
    }
  });
});
