import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { ISTASYONSUZ_ADIM, KAPSAM_DISI, sartnameDegerMetni, terminalSartnamesi } from './kurallar.ts';
import type { SabitSartname } from './kurallar.ts';
import { sartnameOkuyucusuKaydet } from './sartname-okuma.ts';
import { terminalSartnameleri } from './servis.ts';

// 3983: emre sabitlenen işlem şartnamesi terminalde salt okunur görünür. Kayıt Reçete ve Rota'nındır; burada sahte okuyucu sabit kaydı verir.
const sabit = (sira: number, kod: string, degerler: Record<string, unknown>): SabitSartname => ({
  sira, sartname: { kod, ad: `${kod} deneme şartnamesi` },
  surum: {
    surumNo: 3, terminalNotu: 'Banyo sıcaklığını vardiya başında ölç.', istenenBelgeler: ['Sıcaklık kaydı'],
    parametreler: [
      { anahtar: 'sicaklik', ad: 'Banyo sıcaklığı', tur: 'aralik', birim: '°C' },
      { anahtar: 'sure', ad: 'Daldırma süresi', tur: 'sayi', birim: 'dk' },
      { anahtar: 'kurutma', ad: 'Kurutma', tur: 'evet', birim: null },
      { anahtar: 'yontem', ad: 'Yöntem', tur: 'coklu', birim: null },
      { anahtar: 'not', ad: 'Not', tur: 'metin', birim: null },
    ],
  },
  degerler, sabitleyen: { ad: 'Deneme Planlama' }, sabitlenme: '2026-11-28T11:02:00.000Z',
});

describe('3983 terminal şartname görünümü (saf kural)', () => {
  test('değer türleri okunur metne çevrilir; boş değer null kalır', () => {
    assert.equal(sartnameDegerMetni([55, 65.5]), '55–65,5');
    assert.equal(sartnameDegerMetni(8), '8');
    assert.equal(sartnameDegerMetni(true), 'Evet');
    assert.equal(sartnameDegerMetni(false), 'Hayır');
    assert.equal(sartnameDegerMetni(['Daldırma', 'Püskürtme']), 'Daldırma, Püskürtme');
    assert.equal(sartnameDegerMetni([]), null);
    assert.equal(sartnameDegerMetni('  '), null);
    assert.equal(sartnameDegerMetni(null), null);
    assert.equal(sartnameDegerMetni(undefined), null);
  });
  test('parametre sırası sürümdeki sıradır; değeri olmayan parametre null görünür', () => {
    const g = terminalSartnamesi(sabit(1, 'ORN-SP-12', { sicaklik: [55, 65], sure: 8, kurutma: true }));
    assert.deepEqual(g.degerler, [
      { ad: 'Banyo sıcaklığı', deger: '55–65', birim: '°C' }, { ad: 'Daldırma süresi', deger: '8', birim: 'dk' },
      { ad: 'Kurutma', deger: 'Evet', birim: null }, { ad: 'Yöntem', deger: null, birim: null }, { ad: 'Not', deger: null, birim: null },
    ]);
    assert.deepEqual({ kod: g.kod, surumNo: g.surumNo, sabitleyen: g.sabitleyen, belgeler: g.istenenBelgeler }, { kod: 'ORN-SP-12', surumNo: 3, sabitleyen: 'Deneme Planlama', belgeler: ['Sıcaklık kaydı'] });
  });
});

describe('3983 terminal şartnameleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let makineId = 0;
  let istasyonId = 0;
  let planlamaci: Kullanici;
  let operator: Kullanici;
  const kayit = new Map<number, SabitSartname[]>();
  const geriler: (() => void)[] = [];

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<Kullanici> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: 'dogru-parola-1' });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    return k;
  }
  const adim = (sira: number, talimatSurumu: number | null): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu, kontrolListesi: [],
  });
  const emirAc = (adimlar: IsEmriGirdisi[]) => o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
    malzemeNo: urunNo, adet: 5, teslim: null, kaynakRotaRevizyonId: rev, projeId, isEmirleri: adimlar,
  }));

  before(async () => {
    geriler.push(sartnameOkuyucusuKaydet(async (_db, idler) => new Map(idler.filter((i) => kayit.has(i)).map((i) => [i, kayit.get(i)!]))));
    ortam = await testVeritabaniKur('uretim_terminal_sartname');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.TSA', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    planlamaci = await kisiEkle('planlama_proje', 'planlama_proje');
    operator = await kisiEkle('operator_a', 'operator');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('TSA-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("UPDATE istasyonlar_operasyon_tipi SET aktif = false WHERE kod = 'GKK'");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TSA-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('tsa-dnm-1', 'mamul', 'TSA-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'tsa-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('TSAM', 'Deneme Merkezi') RETURNING id");
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('TSAI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    makineId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('TSA1', 'Tezgah', $1) RETURNING id", [istasyonId]))!.id;
  });
  after(async () => { for (const g of geriler.reverse()) g(); await ortam?.kaldir(); });

  test('sabitlenen şartnameler sırasıyla döner; şartnamesiz iş emri boş liste', async () => {
    const { uretimEmriId: id, isEmriIdleri: [ie, ie2] } = await emirAc([adim(1, null), adim(2, null)]);
    kayit.set(ie!, [sabit(2, 'ORN-SP-20', {}), sabit(1, 'ORN-SP-12', { sure: 8 })]);
    const c = await o().vt.okumaTx((db) => terminalSartnameleri(db, operator, id, ie!));
    assert.equal(c.isEmriId, ie);
    assert.deepEqual(c.sartnameler.map((s) => s.kod), ['ORN-SP-12', 'ORN-SP-20']);
    assert.deepEqual((await o().vt.okumaTx((db) => terminalSartnameleri(db, operator, id, ie2!))).sartnameler, []);
  });

  test('iş emri bu emrin değilse reddedilir', async () => {
    const a = await emirAc([adim(1, null)]);
    const b = await emirAc([adim(1, null)]);
    await assert.rejects(o().vt.okumaTx((db) => terminalSartnameleri(db, operator, a.uretimEmriId, b.isEmriIdleri[0]!)), /İş emri|bulunamadı/i);
  });

  test('istasyonsuz iş emrinde kapsam emrin istasyonundan denetlenir; ikisi de yoksa reddedilir', async () => {
    const { uretimEmriId: id, isEmriIdleri: [ie] } = await emirAc([adim(1, null)]);
    kayit.set(ie!, [sabit(1, 'ORN-SP-12', {})]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL WHERE id = $1', [ie]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = NULL WHERE id = $1', [id]);
    await assert.rejects(o().vt.okumaTx((db) => terminalSartnameleri(db, operator, id, ie!)), (e: Error) => e.message === ISTASYONSUZ_ADIM);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [id, istasyonId]);
    const kisitli = await kisiEkle('operator_kisitli', 'operator');
    const baska = await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('TSAB', 'Başka Merkez') RETURNING id");
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisitli.id, baska?.id]);
    await assert.rejects(o().vt.okumaTx((db) => terminalSartnameleri(db, kisitli, id, ie!)), (e: Error & { kod?: string }) => e.message === KAPSAM_DISI && e.kod === 'YETKI_YOK');
    assert.deepEqual((await o().vt.okumaTx((db) => terminalSartnameleri(db, operator, id, ie!))).sartnameler.map((x) => x.kod), ['ORN-SP-12']);
  });

  test('okuyucu bağlı değilse terminal şartname görmez (uydurulmaz)', async () => {
    const { uretimEmriId: id, isEmriIdleri: [ie] } = await emirAc([adim(1, null)]);
    kayit.set(ie!, [sabit(1, 'ORN-SP-12', {})]);
    const geri = sartnameOkuyucusuKaydet(null);
    try {
      assert.deepEqual((await o().vt.okumaTx((db) => terminalSartnameleri(db, operator, id, ie!))).sartnameler, []);
    } finally { geri(); }
  });
});
