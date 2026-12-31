import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { KAPANAN_KALITE_FORMLARI } from '#paylasilan/kapanan-kalite-formlari.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { ILETILER } from './kurallar.ts';
import * as servis from './servis.ts';

// K2 a (kart 1779e, KM-1..4): kalite kararı, kapanış koşulu, numara, parça, muayeneci ve değişiklik izi sunucuda yeniden denetlenir;
// istemcinin hesabına güvenilmez. Kurallar ekranın kurallarıyla aynıdır (eşitliği kurallar.test.ts korur).
describe('Kalite Merkezi kayıt içeriği denetimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yonetici: Kullanici;
  let kaliteci: Kullanici;
  let muayeneci: Kullanici;
  let parcaKodu = '';

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const yaz = (k: Kullanici, koleksiyon: string, kimlik: string, govde: Record<string, unknown>, surum: number | null = null) =>
    o().vt.tx((db) => servis.yaz(db, k, koleksiyon, kimlik, govde, surum));
  const onayla = (k: Kullanici, koleksiyon: string, kimlik: string, govde: Record<string, unknown>, surum: number | null = null) =>
    o().vt.tx((db) => servis.onayla(db, k, koleksiyon, kimlik, govde, surum));
  const govde = async (koleksiyon: string, kimlik: string) =>
    (await o().sahip.tek<{ govde: Record<string, unknown> }>('SELECT govde FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND kimlik = $2', [koleksiyon, kimlik]))?.govde ?? null;
  const reddedilir = async (is: Promise<unknown>, kod: string, alan?: string): Promise<void> => {
    await assert.rejects(is, (h: { kod?: string; alan?: string; message?: string }) => {
      assert.equal(h.kod, kod, h.message);
      if (alan !== undefined) assert.equal(h.alan, alan, h.message);
      return true;
    });
  };
  const bugun = (): string => tesisGunu(Date.now());
  // Lot kaydını istemci açamaz (5682): eski elle kaydı doğrudan yazılır.
  const eskiLot = async (kimlik: string, g: Record<string, unknown>): Promise<number> =>
    Number((await o().sahip.tek<{ surum: string }>("INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('lot', $1, $2, $3) RETURNING surum", [kimlik, JSON.stringify(g), yonetici.id]))!.surum);
  const yarin = (): string => new Date(Date.parse(`${bugun()}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const kar = (olcum: string, sonuc?: string) => ({ ad: 'Çap', nominal: '10', alt: '0.1', ust: '0.1', olcum, ...(sonuc === undefined ? {} : { sonuc }) });
  const plan = { N: 500, seviye: 'II', kr: '0.65', mj: '1.0', mn: '2.5', siddet: 'Normal', bKr: 0, bMn: 0 };

  before(async () => {
    ortam = await testVeritabaniKur('km_icerik_denetimi');
    const kisi = async (kullaniciAdi: string, rolKodu: string | null, ek: string[] = []): Promise<Kullanici> => {
      const id = await o().vt.tx(async (db) => {
        const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: 'dogru-parola-1' });
        if (rolKodu !== null) {
          const rol = async (kod: string) => (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
          await rolAta(db, yonetici.id, yeni, await rol(rolKodu));
          await rolAl(db, yonetici.id, yeni, await rol('yonetici'));
          for (const islem of ek) await db.sorgu('INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, $2, $3)', [yeni, islem, yonetici.id]);
        }
        return yeni;
      });
      return (await o().vt.tx((db) => kullaniciYukle(db, id)))!;
    };
    yonetici = await kisi('icd-yonetici', null);
    kaliteci = await kisi('icd-kalite', 'kalite');
    muayeneci = await kisi('icd-muayeneci', 'operator', ['kalite-merkezi.oku', 'kalite-merkezi.yaz']);
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ICD-DNM-', 1) ON CONFLICT (onek) DO NOTHING");
    parcaKodu = (await o().sahip.tek<{ kod: string }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('icd-dnm-1', 'yarimamul', 'ICD-DNM-', 1, 'aktif', $1, $2, $2) RETURNING stok_kodu AS kod`,
      [JSON.stringify({ id: 'icd-dnm-1', com: { ad: 'Deneme parça' } }), yonetici.id],
    ))!.kod;
  });
  after(async () => { await ortam?.kaldir(); });

  test('5682 lot kaydı elle açılmaz ve değiştirilmez; kararsız eski kayıt aynı parçayla bitirilir, arşiv bayrağı geçer', async () => {
    const yeni = { no: 'LOT-E1', ...plan, bMj: 0, karar: 'Kabul' };
    await reddedilir(yaz(kaliteci, 'lot', 'lot_e1', yeni), 'CAKISMA');
    // Lotun onay alanı yoktur: onay ucu daha baştan reddeder.
    await reddedilir(onayla(kaliteci, 'lot', 'lot_e1', yeni), 'DOGRULAMA');
    await reddedilir(yaz(yonetici, 'lot', 'lot_e1', { no: 'RESET-E', tip: 'reset', anahtar: 'A|IC' }), 'CAKISMA');
    assert.equal(await govde('lot', 'lot_e1'), null);
    const yarim = { no: 'LOT-E2', parcaNo: parcaKodu, anahtar: `${parcaKodu}|IC`, karar: '' }, s = await eskiLot('lot_e2', yarim);
    for (const ek of [{ parcaNo: 'BASKA' }, { anahtar: 'BASKA|IC' }, { tedarikci: 'td_1' }, { tip: 'reset' }, { yenidenSunum: true }]) await reddedilir(yaz(kaliteci, 'lot', 'lot_e2', { ...yarim, ...plan, bMj: 0, karar: 'Kabul', ...ek }, s), 'CAKISMA');
    const biten = await yaz(kaliteci, 'lot', 'lot_e2', { ...yarim, ...plan, bMj: 0, karar: 'Kabul' }, s);
    const arsivde = await yaz(yonetici, 'lot', 'lot_e2', { ...yarim, ...plan, bMj: 0, karar: 'Kabul', arsiv: true }, biten.surum);
    await reddedilir(yaz(yonetici, 'lot', 'lot_e2', { ...yarim, ...plan, bMj: 1, karar: 'Kabul', arsiv: true }, arsivde.surum), 'CAKISMA');
    const reset = { no: 'RESET-E', tip: 'reset', anahtar: 'ESKI|IC' }, r = await eskiLot('lot_e3', reset);
    for (const ek of [{ anahtar: 'B|IC' }, { tarih: '2026-12-01' }]) await reddedilir(yaz(kaliteci, 'lot', 'lot_e3', { ...reset, ...ek }, r), 'CAKISMA');
    await yaz(yonetici, 'lot', 'lot_e3', { ...reset, arsiv: true }, r);
  });

  test('KM-1 lot kararı: karar plandan ve bulunan sayılardan yeniden hesaplanır; uymayan karar, lot büyüklüğü, sayı ve plan 400', async () => {
    const c1 = await eskiLot('lot_c1', { no: 'LOT-C1', karar: '' });
    await reddedilir(yaz(kaliteci, 'lot', 'lot_c1', { no: 'LOT-C1', ...plan, bMj: 2, karar: 'Kabul' }), 'DOGRULAMA', 'karar');
    await reddedilir(yaz(kaliteci, 'lot', 'lot_c1', { no: 'LOT-C1', ...plan, N: 1, bMj: 0, karar: 'Kabul' }), 'DOGRULAMA', 'N');
    await reddedilir(yaz(kaliteci, 'lot', 'lot_c1', { no: 'LOT-C1', ...plan, N: 20, bMj: 21, karar: 'Ret' }), 'DOGRULAMA', 'bMj');
    await reddedilir(yaz(kaliteci, 'lot', 'lot_c1', { no: 'LOT-C1', ...plan, bMj: -1, karar: 'Kabul' }), 'DOGRULAMA', 'bMj');
    await reddedilir(yaz(kaliteci, 'lot', 'lot_c1', { no: 'LOT-C1', ...plan, siddet: 'Gevşek', bMj: 0, karar: 'Kabul' }), 'DOGRULAMA', 'siddet');
    await reddedilir(yaz(kaliteci, 'lot', 'lot_c1', { no: 'LOT-C1', ...plan, bMj: 0, karar: 'Kabul', plan: { Majör: { n: 2, ac: 5, re: 6 } } }), 'DOGRULAMA', 'plan');
    assert.equal((await govde('lot', 'lot_c1'))?.['karar'], '', 'reddedilen karar yazılmaz');
    await yaz(kaliteci, 'lot', 'lot_c1', { no: 'LOT-C1', ...plan, bMj: 2, karar: 'Ret' }, c1);
  });

  test('4877 D4a: üretim emrine yeni elle muayene bağlanmaz; emirsiz, sipariş numaralı ve eskiden bağlanmış muayene yazılır', async () => {
    const emir = async (no: string) => o().sahip.sorgu("INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no) SELECT $1, 'ORN-P', 'Deneme', 5, $2, no FROM malzeme_katalog_karti LIMIT 1", [no, yonetici.id]);
    await emir('ORN-ICD-UE-1');
    await emir('ORN-ICD-UE-2');
    const insp = (no: string, emirNo: string | undefined, ek: object = {}) => ({ no, ...(emirNo === undefined ? {} : { emir: emirNo }), ...ek });
    const surumu = async (kimlik: string) => Number((await o().sahip.tek<{ surum: string }>("SELECT surum FROM kalite_merkezi_belge WHERE koleksiyon = 'insp' AND kimlik = $1", [kimlik]))!.surum);
    const engellenir = (is: Promise<unknown>) => assert.rejects(is, (h: { kod?: string; message?: string }) => h.kod === 'CAKISMA' && h.message === ILETILER.emirliMuayene);
    for (const k of [kaliteci, muayeneci, yonetici]) await engellenir(yaz(k, 'insp', 'insp_ue1', insp('MUA-UE1', ' ORN-ICD-UE-1 ', { muayeneci: k.ad })));
    assert.equal(await govde('insp', 'insp_ue1'), null);
    await yaz(kaliteci, 'insp', 'insp_ue1', insp('MUA-UE1', undefined));
    await engellenir(yaz(kaliteci, 'insp', 'insp_ue1', insp('MUA-UE1', 'ORN-ICD-UE-1'), await surumu('insp_ue1')));
    await yaz(kaliteci, 'insp', 'insp_ue2', insp('MUA-UE2', 'ORN-SAS-1'));

    await o().sahip.sorgu("INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('insp', 'insp_ue3', $1, $2)", [JSON.stringify(insp('MUA-UE3', 'ORN-ICD-UE-1')), yonetici.id]);
    await engellenir(yaz(kaliteci, 'insp', 'insp_ue3', insp('MUA-UE3', 'ORN-ICD-UE-2'), await surumu('insp_ue3')));
    await yaz(kaliteci, 'insp', 'insp_ue3', insp('MUA-UE3', 'ORN-ICD-UE-1', { chars: [kar('10', 'OK')], sonuc: 'Kabul' }), await surumu('insp_ue3'));
    assert.equal((await govde('insp', 'insp_ue3'))?.sonuc, 'Kabul', 'yarım kalan eski muayene bitirilir');
    await yaz(kaliteci, 'ncr', 'ncr_ue1', { no: 'NCR-UE1', emir: 'ORN-ICD-UE-1' });
  });

  test('4877 D5: bilgisi kayıttan dolan formlardan yeni kayıt açılmaz; eskiden açılmış olan bitirilir, öteki formlar yazılır', async () => {
    const kapali = Object.keys(KAPANAN_KALITE_FORMLARI);
    assert.deepEqual(kapali, ['KF-10', 'KF-12', 'KF-13', 'KF-19', 'KF-20', 'KF-21']);
    for (const kod of kapali) {
      for (const k of [kaliteci, yonetici]) {
        await assert.rejects(yaz(k, 'frm', `frm_${kod}`, { kod, durum: 'Taslak' }), (h: { kod?: string; message?: string }) =>
          h.kod === 'CAKISMA' && h.message?.startsWith(`${kod} formundan yeni kayıt açılmaz`) === true);
      }
      assert.equal(await govde('frm', `frm_${kod}`), null);
    }
    const acik = await yaz(kaliteci, 'frm', 'frm_d5_acik', { kod: 'KF-08', durum: 'Taslak' });
    await reddedilir(yaz(kaliteci, 'frm', 'frm_d5_acik', { kod: 'KF-20', durum: 'Taslak' }, acik.surum), 'CAKISMA');

    const eski = (await o().sahip.tek<{ surum: string }>(
      "INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('frm', 'frm_d5_eski', $1, $2) RETURNING surum",
      [JSON.stringify({ kod: 'KF-20', durum: 'Taslak' }), yonetici.id],
    ))!;
    await yaz(kaliteci, 'frm', 'frm_d5_eski', { kod: 'KF-20', durum: 'Onay bekliyor', liste: { '0_0': 'Evet' } }, Number(eski.surum));
    assert.equal((await govde('frm', 'frm_d5_eski'))?.durum, 'Onay bekliyor', 'yarım kalan eski form bitirilir');
  });

  test('5412: eski ürün durum etiketinin içeriği hiçbir uçtan değişmez; onay, iade, geri alma ve arşiv içeriği aynen sürdürür', async () => {
    const eski = {
      kod: 'KF-19', ad: 'Ürün durum etiketi', rev: '00', etiket: true, durum: 'Taslak', dolduran: 'Deneme', tarih: '2026-10-01', parcaNo: 'ORN-1', sonuc: 'KABUL',
      dsl: '# Etiket\nDurum * | seçim: KABUL, RET\nParça no *\nLot / seri no', veri: { '0_0': 'KABUL', '0_1': 'ORN-1', '0_2': 'LT-000040' },
    };
    const kur = async (kimlik: string, g: Record<string, unknown>): Promise<number> => Number((await o().sahip.tek<{ surum: string }>(
      "INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('frm', $1, $2, $3) RETURNING surum", [kimlik, JSON.stringify(g), yonetici.id]))!.surum);
    const degisik: Record<string, Record<string, unknown>> = {
      durum_alani: { veri: { ...eski.veri, '0_0': 'RET' } }, lot: { veri: { ...eski.veri, '0_2': 'LT-000041' } }, yeni_alan: { veri: { ...eski.veri, '0_3': '5' } },
      tasarim: { dsl: '# Etiket\nParça no *\nDurum * | seçim: KABUL, RET\nLot / seri no' }, sonuc: { sonuc: 'RET' }, etiket_isareti: { etiket: false },
      kod: { kod: 'KF-08' }, kodsuz: { kod: undefined }, bosluklu_kod: { kod: ' KF-19 ', veri: {} }, parca: { parcaNo: 'ORN-2' }, dolduran: { dolduran: 'Başka' },
    };
    for (const [ad, fark] of Object.entries(degisik)) {
      const id = `frm_5412_${ad}`;
      const bekler = await kur(id, { ...eski, durum: 'Onay bekliyor' });
      for (const k of [kaliteci, yonetici]) {
        await reddedilir(yaz(k, 'frm', id, { ...eski, durum: 'Onay bekliyor', ...fark }, bekler), 'CAKISMA');
        await reddedilir(onayla(k, 'frm', id, { ...eski, durum: 'Onaylandı', ...fark }, bekler), 'CAKISMA');
        await reddedilir(onayla(k, 'frm', id, { ...eski, durum: 'Taslak', onayNot: 'iade', ...fark }, bekler), 'CAKISMA');
      }
      assert.deepEqual(await govde('frm', id), { ...eski, durum: 'Onay bekliyor' }, ad);
    }
    const icerik = (g: Record<string, unknown> | null) => Object.fromEntries(Object.keys(eski).filter((a) => a !== 'durum').map((a) => [a, g?.[a]]));
    const { durum: _d, ...beklenen } = eski;
    // İstemci gövdeyi okuduğu sırayla değil kendi sırasıyla gönderebilir; sıra içerik değildir.
    const id = 'frm_5412_akis';
    const ters = async (ek: Record<string, unknown>) => ({ ...Object.fromEntries(Object.entries((await govde('frm', id))!).reverse()), ...ek });
    let s = await kur(id, eski);
    const sonra = async (is: Promise<{ surum: number }>, durum: string): Promise<void> => {
      s = (await is).surum;
      const g = await govde('frm', id);
      assert.equal(g?.durum, durum);
      assert.deepEqual(icerik(g), beklenen, durum);
    };
    await sonra(yaz(kaliteci, 'frm', id, await ters({ durum: 'Onay bekliyor', guncelleme: '2026-12-28T00:00:00Z' }), s), 'Onay bekliyor');
    await sonra(onayla(yonetici, 'frm', id, await ters({ durum: 'Taslak', onayNot: 'iade' }), s), 'Taslak');
    await sonra(yaz(kaliteci, 'frm', id, await ters({ durum: 'Onay bekliyor' }), s), 'Onay bekliyor');
    await sonra(onayla(yonetici, 'frm', id, await ters({ durum: 'Onaylandı', onayNot: '' }), s), 'Onaylandı');
    await sonra(yaz(yonetici, 'frm', id, { ...(await govde('frm', id)), arsiv: true }, s), 'Onaylandı');
    await sonra(o().vt.tx((db) => servis.onayGeriAl(db, yonetici, id, s)), 'Taslak');
    await reddedilir(yaz(kaliteci, 'frm', id, { ...(await govde('frm', id)), veri: { ...eski.veri, '0_0': 'RET' } }, s), 'CAKISMA');
    await o().vt.tx((db) => servis.sil(db, yonetici, 'frm', id, s));
    for (const kod of ['KF-10', 'KF-13', 'KF-20', 'KF-21', 'KF-08']) {
      const n = await kur(`frm_5412_${kod}`, { ...eski, kod });
      await yaz(kaliteci, 'frm', `frm_5412_${kod}`, { ...eski, kod, veri: { '0_0': 'RET' } }, n);
      assert.deepEqual((await govde('frm', `frm_5412_${kod}`))?.veri, { '0_0': 'RET' }, `${kod} bitirilir`);
    }
  });

  test('KM-1 muayene: satır sonucu ölçüm ve toleransa, genel sonuç satırlara ve belge kontrolüne uyar; miktar ve numune tutarlı', async () => {
    await reddedilir(yaz(kaliteci, 'insp', 'insp_c1', { no: 'MUA-C1', chars: [kar('10.5', 'OK')], sonuc: 'Ret' }), 'DOGRULAMA', 'chars');
    await reddedilir(yaz(kaliteci, 'insp', 'insp_c1', { no: 'MUA-C1', chars: [kar('10.5', 'NOK')], sonuc: 'Kabul' }), 'DOGRULAMA', 'sonuc');
    await reddedilir(yaz(kaliteci, 'insp', 'insp_c1', { no: 'MUA-C1', tur: 'Giriş', chars: [kar('10', 'OK')], gchk: [0], sonuc: 'Kabul' }), 'DOGRULAMA', 'sonuc');
    await reddedilir(yaz(kaliteci, 'insp', 'insp_c1', { no: 'MUA-C1', chars: [], sonuc: 'Kabul' }), 'DOGRULAMA', 'sonuc');
    await reddedilir(yaz(kaliteci, 'insp', 'insp_c1', { no: 'MUA-C1', miktar: '-5' }), 'DOGRULAMA', 'miktar');
    await reddedilir(yaz(kaliteci, 'insp', 'insp_c1', { no: 'MUA-C1', miktar: '5', numune: '8' }), 'DOGRULAMA', 'numune');
    await reddedilir(yaz(kaliteci, 'insp', 'insp_c1', { no: 'MUA-C1', tarih: yarin() }), 'DOGRULAMA', 'tarih');
    assert.equal(await govde('insp', 'insp_c1'), null);
    await yaz(kaliteci, 'insp', 'insp_c1', { no: 'MUA-C1', tur: 'Giriş', tarih: bugun(), miktar: '5', numune: '5', chars: [kar('10', 'OK')], gchk: [0], sonuc: 'Beklemede' });
    await yaz(kaliteci, 'insp', 'insp_c2', { no: 'MUA-C2', chars: [kar('10.05', 'OK'), kar('')], sonuc: 'Devam ediyor' });
  });

  test('KM-1 eski kayıt: tarih değişmeden ileri tarihli eski kayıt düzenlenir; yalnız arşiv bayrağı içeriğe bakılmadan yazılır', async () => {
    const eski = (await o().sahip.tek<{ surum: string }>(
      `INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('ncr', 'ncr_eski', $1, $2) RETURNING surum`,
      [JSON.stringify({ no: 'NCR-ESKI', tarih: '2099-01-01', durum: 'Açık' }), yonetici.id],
    ))!;
    const r = await yaz(kaliteci, 'ncr', 'ncr_eski', { no: 'NCR-ESKI', tarih: '2099-01-01', durum: 'Açık', not: 'ek' }, Number(eski.surum));
    await yaz(yonetici, 'ncr', 'ncr_eski', { no: 'NCR-ESKI', tarih: '2099-01-01', durum: 'Açık', not: 'ek', arsiv: true }, r.surum);
  });

  test('KM-2 numara: aynı koleksiyonda başka kayıtta olan numara 400; kaydın kendi numarası tekrar yazılır', async () => {
    const n = await yaz(kaliteci, 'ncr', 'ncr_n1', { no: 'NCR-N1', durum: 'Açık' });
    await reddedilir(yaz(kaliteci, 'ncr', 'ncr_n2', { no: ' NCR-N1 ', durum: 'Açık' }), 'DOGRULAMA', 'no');
    await yaz(kaliteci, 'capa', 'capa_n1', { no: 'NCR-N1', durum: 'Açık' });
    await yaz(kaliteci, 'ncr', 'ncr_n1', { no: 'NCR-N1', durum: 'Açık', not: 'ek' }, n.surum);
  });

  test('KM-2 parça: muayenede parça no Malzemeler\'de olmalı (harf ve boşluk farkı yok sayılır)', async () => {
    await reddedilir(yaz(kaliteci, 'insp', 'insp_p1', { no: 'MUA-P1', parcaNo: 'YOK-00001' }), 'DOGRULAMA', 'parcaNo');
    await yaz(kaliteci, 'insp', 'insp_p1', { no: 'MUA-P1', parcaNo: ` ${parcaKodu.toLowerCase()} ` });
    await yaz(kaliteci, 'ncr', 'ncr_p1', { no: 'NCR-P1', parcaNo: 'SERBEST-METIN' });
  });

  test('KM-2 muayeneci: oturumdaki kişidir; başkası adına yalnız yönetici yazar', async () => {
    await reddedilir(yaz(kaliteci, 'insp', 'insp_m1', { no: 'MUA-M1', muayeneci: 'Başka Kişi' }), 'DOGRULAMA', 'muayeneci');
    const m1 = await eskiLot('lot_m1', { no: 'LOT-M1', karar: '' });
    await reddedilir(yaz(muayeneci, 'lot', 'lot_m1', { no: 'LOT-M1', karar: '', muayeneci: 'Başka Kişi' }, m1), 'DOGRULAMA', 'muayeneci');
    await yaz(kaliteci, 'insp', 'insp_m1', { no: 'MUA-M1', muayeneci: kaliteci.ad });
    await yaz(yonetici, 'insp', 'insp_m2', { no: 'MUA-M2', muayeneci: 'Başka Kişi' });
  });

  test('KM-3, 5364 tarayıcının izi: yalnız FAI paketi yazılır, kişi, rol ve zaman sunucudan; öteki iz cevap alır, satır açılmaz', async () => {
    const once = Date.now();
    await yaz(muayeneci, 'iz', 'iz_c1', { islem: 'FAI paketi oluşturma', col: 'insp', id: 'insp_c1', no: 'MUA-C1', kim: 'Sahte', rol: 'Kalite yöneticisi', t: '2020-01-01T00:00:00.000Z', degisen: [{ alan: 'Karar', eski: 'Ret', yeni: 'Kabul' }], gerekce: 'uydurma' });
    const { t, ...g } = (await govde('iz', 'iz_c1'))!;
    assert.deepEqual(g, { islem: 'FAI paketi oluşturma', col: 'insp', id: 'insp_c1', no: 'MUA-C1', kim: muayeneci.ad, rol: 'Muayeneci' });
    assert.ok(Date.parse(String(t)) >= once - 1000, String(t));
    await reddedilir(yaz(kaliteci, 'iz', 'iz_c4', { islem: 'FAI paketi oluşturma', col: 'iz', id: 'iz_c1' }), 'DOGRULAMA', 'col');
    await reddedilir(yaz(kaliteci, 'iz', 'iz_c4', { islem: 'FAI paketi oluşturma', col: 'insp' }), 'DOGRULAMA', 'id');
    for (const k of [muayeneci, kaliteci, yonetici]) for (const islem of ['değişiklik', 'oluşturma', 'silme', 'kilit açma', 'arşivleme', 'sahte']) {
      assert.ok((await yaz(k, 'iz', 'iz_c4', { islem, col: 'ncr', id: 'ncr_n1' })).surum > 0);
    }
    assert.equal(await govde('iz', 'iz_c4'), null);
  });

  test('KM-4 kapanış: DÖF etkinlik, kök neden ve son adım; NCR MRB kararı, müşteri onaylı kararda onay referansı ister; termin açılıştan önce olamaz', async () => {
    const d = await yaz(kaliteci, 'capa', 'capa_k1', { no: 'DOF-K1', durum: 'Açık', adim: 8, acilis: '2026-01-10' });
    await reddedilir(yaz(kaliteci, 'capa', 'capa_k1', { no: 'DOF-K1', durum: 'Açık', adim: 8, acilis: '2026-01-10', termin: '2026-01-09' }, d.surum), 'DOGRULAMA', 'termin');
    await reddedilir(onayla(kaliteci, 'capa', 'capa_k1', { no: 'DOF-K1', durum: 'Kapalı', adim: 7, etkinlik: 'Etkin', kokNeden: 'x' }, d.surum), 'DOGRULAMA', 'adim');
    await reddedilir(onayla(kaliteci, 'capa', 'capa_k1', { no: 'DOF-K1', durum: 'Kapalı', adim: 8, etkinlik: 'Etkin değil', kokNeden: 'x' }, d.surum), 'DOGRULAMA', 'etkinlik');
    await reddedilir(onayla(kaliteci, 'capa', 'capa_k1', { no: 'DOF-K1', durum: 'Kapalı', adim: 8, etkinlik: 'Etkin', kokNeden: ' ' }, d.surum), 'DOGRULAMA', 'kokNeden');
    await onayla(kaliteci, 'capa', 'capa_k1', { no: 'DOF-K1', durum: 'Kapalı', adim: 8, etkinlik: 'Etkin', kokNeden: 'Bağlama' }, d.surum);

    const n = await yaz(kaliteci, 'ncr', 'ncr_k1', { no: 'NCR-K1', durum: 'Açık', mrb: 'Karar bekliyor' });
    await reddedilir(onayla(kaliteci, 'ncr', 'ncr_k1', { no: 'NCR-K1', durum: 'Kapalı', mrb: 'Karar bekliyor' }, n.surum), 'DOGRULAMA', 'mrb');
    await reddedilir(onayla(kaliteci, 'ncr', 'ncr_k1', { no: 'NCR-K1', durum: 'Kapalı', mrb: 'Tamir (müşteri onaylı)' }, n.surum), 'DOGRULAMA', 'mrbGerekce');
    await reddedilir(onayla(kaliteci, 'ncr', 'ncr_k1', { no: 'NCR-K1', durum: 'Açık', mrb: 'Olduğu gibi kullan (müşteri onaylı)' }, n.surum), 'DOGRULAMA', 'mrbGerekce');
    await onayla(kaliteci, 'ncr', 'ncr_k1', { no: 'NCR-K1', durum: 'Kapalı', mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' }, n.surum);
  });

  test('KM-1 lot sıkılığı: son beş lotta iki ret sıkılaştırır; sıkılaştırılmış parçada normal sıkılıkla karar 400, sıkı karar yazılır', async () => {
    const lot = (i: number, bMj: number, karar: string, siddet = 'Normal') =>
      ({ no: `LOT-S${i}`, tarih: `2026-02-0${i}`, parcaNo: parcaKodu, anahtar: `${parcaKodu}|IC`, ...plan, siddet, bMj, karar });
    await eskiLot('lot_s1', lot(1, 2, 'Ret'));
    await eskiLot('lot_s2', lot(2, 2, 'Ret'));
    const s3 = await eskiLot('lot_s3', { ...lot(3, 0, ''), tarih: '2026-02-03' });
    await reddedilir(yaz(kaliteci, 'lot', 'lot_s3', lot(3, 0, 'Kabul'), s3), 'DOGRULAMA', 'siddet');
    await yaz(kaliteci, 'lot', 'lot_s3', lot(3, 0, 'Kabul', 'Sıkılaştırılmış'), s3);
  });
});
