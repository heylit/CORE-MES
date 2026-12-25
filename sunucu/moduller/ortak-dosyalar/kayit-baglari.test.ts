import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { MevcutCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { kablola } from '../../kablolama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { ROL_KODLARI, rolunIslemleri } from '../../../araclar/yetki-beklentisi.ts';
import { kayitKlasoruAc } from './kayit-klasorleri.ts';
import { FIYATLI_FORMLAR_DUZEYLERI } from './kurallar.ts';

// Kart 3288-2: kaynak modülün olayı klasörü kayıtla aynı işlemde açar (kablolama.ts). Gerçek uçlar, gerçek PostgreSQL; ORN- veri.
const PAROLA = 'dogru-parola-1';

describe('kayıt olayları klasör açar (kart 3288-2; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let kisiId = 0;
  let sayac = 0;
  let mamulNo = 0;
  let kokYokSiparis = 0;
  let kokYokProje = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const gonder = async (yol: string, govde: unknown = {}): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
  const tamam = async (yol: string, govde: unknown = {}) => {
    const c = await gonder(yol, govde);
    assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
    return c;
  };
  const klasor = (tur: string, id: number) => o().vt.tek<{ id: number; ad: string; ust_id: number | null; arsiv: boolean }>(
    'SELECT id, ad, ust_id, arsiv FROM ortak_dosyalar_klasor WHERE kaynak_tur = $1 AND kaynak_id = $2', [tur, id],
  );
  const altAdlar = async (ustId: number) => (await o().vt.sorgu<{ ad: string }>(
    'SELECT ad FROM ortak_dosyalar_klasor WHERE ust_id = $1 AND kaynak_tur IS NULL ORDER BY ad', [ustId],
  )).map((r) => r.ad);
  const acilamayan = (tur: string, id: number) => o().vt.tek<{ neden: string }>(
    'SELECT neden FROM ortak_dosyalar_acilamayan WHERE kaynak_tur = $1 AND kaynak_id = $2', [tur, id],
  );
  const firmaAc = async (tur: string, kod: string | null = null) =>
    (await tamam('/musteri-tedarikci/firmalar/ekle', { ad: `ORN Firma ${(sayac += 1)}`, kod, tur })).json<{ firma: { id: number; surum: number } }>().firma;
  const siparisAc = async (firmaId: number) => (await tamam('/siparisler/ekle', {
    firmaId, musteriSiparisNo: `ORN-PO-${(sayac += 1)}`, siparisTarihi: '2026-11-15', termin: '2026-12-15', kdvOrani: '20', odemeKosulu: null, aciklama: null,
    satirlar: [{ malzemeNo: mamulNo, miktar: '10', birimFiyat: '5', termin: null, aciklama: null }],
  })).json<SiparisAyrintisi>();
  const projeAc = async (siparisId: number) => (await tamam('/projeler', {
    kod: `ORN.P${(sayac += 1)}`, ad: 'ORN Valf gövdesi', baslangic: '2026-11-15', bitis: null, aciklama: null, siparisId,
  })).json<{ id: number; kod: string; surum: number; durum: string }>();

  before(async () => {
    ortam = await testVeritabaniKur('ortak_dosyalar_kayit_baglari');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kablola();
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'kayit-bag-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'kayit-bag-yonetici', parola: PAROLA } });
    cerez = String(c.headers['set-cookie']).split(';')[0] ?? '';
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-KB-', 0) ON CONFLICT (onek) DO NOTHING");
    mamulNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-kb-1', 'mamul', 'ORN-KB-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orn-kb-1', com: { ad: 'ORN mamul' } }), kisiId],
    ))!.no;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('KB-1 kök yokken müşteri, sipariş ve proje yazılır, klasörü "Açılamayan"a düşer; kök açılınca yeniden denenir', async () => {
    const f = await firmaAc('musteri', 'ORN-M900');
    const ad = `ORN-M900 ORN Firma ${sayac}`;
    assert.equal(await klasor('firma', f.id), null);
    assert.ok((await acilamayan('firma', f.id)) !== null);
    const s = await siparisAc(f.id);
    await tamam(`/siparisler/${s.id}/onayla`, { surum: s.surum });
    const p = await projeAc(s.id);
    assert.equal(await klasor('siparis', s.id), null);
    assert.equal(await klasor('proje', p.id), null);
    kokYokSiparis = s.id;
    kokYokProje = p.id;
    // Kök yokken düşen kayıt denenmemiştir: yönetici, kökü açmadan önce de kaç klasör bekleyeceğini görür (4972).
    const m = (await app.inject({ method: 'GET', url: '/api/ortak-dosyalar/ayarlar/mevcut', headers: { cookie: cerez } })).json<MevcutCevabi>();
    assert.deepEqual([m.kokVar, m.klasorsuz], [false, { firma: 1, siparis: 1, proje: 2 }]);
    await tamam('/ortak-dosyalar/ayarlar/kok-ac');
    await tamam(`/ortak-dosyalar/ayarlar/acilamayan/firma/${f.id}/yeniden-dene`);
    assert.equal((await klasor('firma', f.id))?.ad, ad);
  });

  test('KB-2 müşteri ve iki yönlü firmaya klasör açılır, adı değişince izler; yalnız tedarikçi olan firmaya açılmaz', async () => {
    const f = await firmaAc('musteri', 'ORN-M901');
    const k = await klasor('firma', f.id);
    assert.equal(k?.ad, `ORN-M901 ORN Firma ${sayac}`);
    await tamam(`/musteri-tedarikci/firmalar/${f.id}/guncelle`, { ad: 'ORN Yeni Ad', kod: 'ORN-M901', tur: 'musteri', surum: f.surum });
    assert.equal((await klasor('firma', f.id))?.ad, 'ORN-M901 ORN Yeni Ad');
    const i = await firmaAc('ikisi', 'ORN-M903');
    assert.equal((await klasor('firma', i.id))?.ad, `ORN-M903 ORN Firma ${sayac}`);
    const t = await firmaAc('tedarikci');
    assert.equal(await klasor('firma', t.id), null);
    assert.equal(await acilamayan('firma', t.id), null);
  });

  test('KB-3 sipariş müşteri klasörünün altında şablonuyla, proje siparişin altında açılır; adları izler; iptalde sipariş klasörü arşive kalkar', async () => {
    const f = await firmaAc('musteri', 'ORN-M902');
    const s0 = await siparisAc(f.id);
    const k = await klasor('siparis', s0.id);
    assert.equal(k?.ust_id, (await klasor('firma', f.id))?.id);
    assert.equal(k?.ad, `${s0.no} (ORN-PO-${sayac})`);
    assert.deepEqual((await altAdlar(k!.id)).sort((a, b) => a.localeCompare(b, 'tr')), ['Çizim ve model', 'Kalite', 'Sevkiyat', 'Teklif']);
    const s = (await tamam(`/siparisler/${s0.id}/guncelle`, {
      firmaId: f.id, musteriSiparisNo: 'ORN-PO-YENI', siparisTarihi: '2026-11-15', termin: '2026-12-15', kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: mamulNo, miktar: '10', birimFiyat: '5', termin: null, aciklama: null }], surum: s0.surum,
    })).json<SiparisAyrintisi>();
    assert.equal((await klasor('siparis', s.id))?.ad, `${s.no} (ORN-PO-YENI)`);
    const onayli = (await tamam(`/siparisler/${s.id}/onayla`, { surum: s.surum })).json<SiparisAyrintisi>();
    const p = await projeAc(s.id);
    const pk = await klasor('proje', p.id);
    assert.equal(pk?.ust_id, k?.id);
    assert.equal(pk?.ad, `${p.kod} ORN Valf gövdesi`);
    await tamam(`/projeler/${p.id}/guncelle`, { ad: 'ORN Yeni proje', firmaId: f.id, baslangic: '2026-11-15', bitis: null, aciklama: null, durum: p.durum, surum: p.surum });
    assert.equal((await klasor('proje', p.id))?.ad, `${p.kod} ORN Yeni proje`);
    const iptal = (await tamam(`/siparisler/${s.id}/iptal`, { surum: onayli.surum, neden: 'ORN deneme' })).json<SiparisAyrintisi>();
    assert.equal(iptal.durum, 'iptal');
    assert.equal((await klasor('siparis', s.id))?.arsiv, true);
  });

  test('KB-4 toplu komutun kaynağı bağlıdır; klasörü olmayan sipariş ve projeyi sayar ve açar', async () => {
    const mevcut = async () => (await app.inject({ method: 'GET', url: '/api/ortak-dosyalar/ayarlar/mevcut', headers: { cookie: cerez } })).json<MevcutCevabi>();
    const m = await mevcut();
    assert.equal(m.bagli, true);
    assert.equal(m.kokVar, true);
    // KB-1'de kök yokken: bir sipariş, onayda kendiliğinden açılan proje (3272) ve elle açılan proje.
    assert.deepEqual(m.klasorsuz, { firma: 0, siparis: 1, proje: 2 });
    // Üçü de "Açılamayan"dadır ama kök yokken düşmüştür: denenmemiş sayılır, gösterilen sayıyla açılır ve satırları kalkar.
    assert.ok(await acilamayan('siparis', kokYokSiparis));
    const topluIs = randomUUID();
    for (let i = 0; i < 10; i += 1) {
      const c = (await tamam('/ortak-dosyalar/ayarlar/mevcut/ac', { topluIs, beklenen: i === 0 ? m.klasorsuz : null })).json<{ kalan: number }>();
      if (c.kalan === 0) break;
    }
    assert.deepEqual((await mevcut()).klasorsuz, { firma: 0, siparis: 0, proje: 0 });
    assert.equal((await klasor('proje', kokYokProje))?.ust_id, (await klasor('siparis', kokYokSiparis))?.id);
    assert.equal(await acilamayan('siparis', kokYokSiparis), null);
    assert.equal(await acilamayan('proje', kokYokProje), null);
  });

  test('KB-5 (3829) RFQ klasörü müşterinin tek "Satış RFQ" klasörü altında; adı numara ve konudan, konuyla izler; iptalde arşive kalkar', async () => {
    const f = await firmaAc('musteri', `ORN-M95${sayac}`);
    const rfqAc = async (konu: string) => (await tamam('/siparisler/rfq/ekle', {
      musteriRfqNo: 'ORN-MRFQ-1', firmaId: f.id, konu, kalemler: [{ malzemeNo: null, tanim: 'ORN kalem', miktar: '5' }],
    })).json<{ id: number; no: string; surum: number }>();
    const a = await rfqAc('ORN braket ailesi');
    const b = await rfqAc('ORN mil');
    const ka = await klasor('rfq', a.id);
    const kb = await klasor('rfq', b.id);
    const satis = await klasor('satis-rfq', f.id);
    assert.equal(ka?.ad, `${a.no} · ORN-MRFQ-1 · ORN braket ailesi`);
    assert.equal(satis?.ad, 'Satış RFQ');
    assert.equal(satis?.ust_id, (await klasor('firma', f.id))?.id);
    assert.deepEqual([ka?.ust_id, kb?.ust_id], [satis?.id, satis?.id]);
    const bag = (await app.inject({ method: 'GET', url: `/api/ortak-dosyalar/kayit/rfq/${a.id}`, headers: { cookie: cerez } })).json<{ klasorId: number | null }>();
    assert.equal(bag.klasorId, ka?.id);
    const g = (await tamam(`/siparisler/rfq/${a.id}/guncelle`, {
      musteriRfqNo: 'ORN-MRFQ-1', firmaId: f.id, konu: 'ORN braket ailesi rev', kalemler: [{ malzemeNo: null, tanim: 'ORN kalem', miktar: '5' }], surum: a.surum,
    })).json<{ surum: number }>();
    assert.equal((await klasor('rfq', a.id))?.ad, `${a.no} · ORN-MRFQ-1 · ORN braket ailesi rev`);
    await tamam(`/siparisler/rfq/${a.id}/iptal`, { neden: 'ORN vazgeçti', surum: g.surum });
    const iptal = await klasor('rfq', a.id);
    assert.deepEqual([iptal?.id, iptal?.arsiv], [ka?.id, true]);
    assert.equal((await klasor('rfq', b.id))?.arsiv, false);
    // Klasörü hiç açılmamış iptal RFQ (kök sonradan açıldı, yeniden dene): klasör ilk açılışta arşivde açılır.
    const z = { tur: 'rfq' as const, firma: { id: f.id, kod: null, ad: 'ORN' }, rfq: { id: 999001, no: 'RFQ-ORN-9', musteriRfqNo: null, konu: 'ORN iptal', iptal: true } };
    await o().vt.tx((db) => kayitKlasoruAc(db, kisiId, z));
    assert.deepEqual([(await klasor('rfq', 999001))?.arsiv, (await klasor('rfq', 999001))?.ust_id], [true, satis?.id]);
  });
  test('KB-6 (3829) RFQ klasöründe "Anlaşmalar" özel düzeyle açılır: satış, müdür, genel müdür ve yardımcısı görür, CAM görmez', async () => {
    const f = await firmaAc('musteri', `ORN-M96${sayac}`);
    const r = (await tamam('/siparisler/rfq/ekle', {
      musteriRfqNo: 'ORN-MRFQ-1', firmaId: f.id, konu: 'ORN anlaşma', kalemler: [{ malzemeNo: null, tanim: 'ORN kalem', miktar: '5' }],
    })).json<{ id: number; surum: number }>();
    const rk = await klasor('rfq', r.id);
    const an = await o().vt.tek<{ id: number; ad: string; ust_id: number; ozel_yetki: boolean }>(
      "SELECT id, ad, ust_id, ozel_yetki FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'rfq-anlasma' AND kaynak_id = $1", [r.id],
    );
    assert.deepEqual([an?.ad, an?.ust_id, an?.ozel_yetki], ['Anlaşmalar', rk?.id, true]);
    const satirlar = await o().vt.sorgu<{ kod: string; duzey: string }>(
      'SELECT r.kod, y.duzey FROM ortak_dosyalar_yetki y JOIN rol r ON r.id = y.rol_id WHERE y.klasor_id = $1 ORDER BY r.kod', [an?.id ?? 0],
    );
    assert.deepEqual(satirlar.map((x) => `${x.kod}:${x.duzey}`), ['genel_mudur:yonetir', 'genel_mudur_yardimcisi:yonetir', 'mudur:yonetir', 'satis:yonetir']);

    const gorulen = async (rolKodu: string): Promise<number[]> => {
      const kullaniciAdi = `kb6-${rolKodu.replaceAll('_', '-')}-${(sayac += 1)}`;
      await o().vt.tx(async (db) => {
        const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, kisiId, yeni, rol?.id ?? 0);
        await rolAl(db, kisiId, yeni, yon?.id ?? 0);
      });
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      const c = String(g.headers['set-cookie']).split(';')[0] ?? '';
      const l = await app.inject({ method: 'GET', url: '/api/ortak-dosyalar/klasorler', headers: { cookie: c } });
      assert.equal(l.statusCode, 200, l.body);
      return l.json<{ klasorler: { id: number }[] }>().klasorler.map((k) => k.id);
    };
    for (const rol of ['satis', 'mudur', 'genel_mudur']) assert.ok((await gorulen(rol)).includes(an?.id ?? 0), `${rol} Anlaşmalar'ı görmeli`);
    const cam = await gorulen('cam');
    assert.ok(cam.includes(rk?.id ?? 0), 'CAM RFQ klasörünü görür');
    assert.equal(cam.includes(an?.id ?? 0), false, 'CAM Anlaşmalar\'ı görmez');

    // Dilim 2b'den kalan (Anlaşmalar'ı olmayan) klasör ilk olayda alır; kişinin açtığı aynı adlı klasör varsa RFQ yine yazılır,
    // satır "Açılamayan klasörler"e düşer.
    await o().sahip.sorgu("DELETE FROM ortak_dosyalar_yetki WHERE klasor_id = $1", [an?.id ?? 0]);
    await o().sahip.sorgu("DELETE FROM ortak_dosyalar_klasor WHERE id = $1", [an?.id ?? 0]);
    await o().vt.tx((db) => db.sorgu(
      "INSERT INTO ortak_dosyalar_klasor (ust_id, ad, ad_anahtari, ozel_yetki, olusturan_kisi_id) VALUES ($1, 'Anlaşmalar', $2, false, $3)",
      [rk?.id ?? 0, 'anlaşmalar', kisiId],
    ));
    const g = (await tamam(`/siparisler/rfq/${r.id}/guncelle`, {
      musteriRfqNo: 'ORN-MRFQ-1', firmaId: f.id, konu: 'ORN anlaşma 2', kalemler: [{ malzemeNo: null, tanim: 'ORN kalem', miktar: '5' }], surum: r.surum,
    })).json<{ surum: number; konu: string }>();
    assert.equal(g.konu, 'ORN anlaşma 2');
    assert.equal(await klasor('rfq-anlasma', r.id), null);
    assert.ok(await acilamayan('rfq', r.id), 'açılamayan satırı yok');
    await o().sahip.sorgu("DELETE FROM ortak_dosyalar_klasor WHERE ust_id = $1 AND kaynak_tur IS NULL AND ad = 'Anlaşmalar'", [rk?.id ?? 0]);
    await tamam(`/siparisler/rfq/${r.id}/guncelle`, {
      musteriRfqNo: 'ORN-MRFQ-1', firmaId: f.id, konu: 'ORN anlaşma 3', kalemler: [{ malzemeNo: null, tanim: 'ORN kalem', miktar: '5' }], surum: g.surum,
    });
    assert.equal((await klasor('rfq-anlasma', r.id))?.ust_id, rk?.id);
  });

  test('KB-7 (3829) Anlaşmalar\'ı olmayan taslak RFQ düzenlenmeden değerlendirmeye gönderilince klasörü alır', async () => {
    const f = await firmaAc('musteri', `ORN-M97${sayac}`);
    const r = (await tamam('/siparisler/rfq/ekle', {
      musteriRfqNo: 'ORN-MRFQ-1', firmaId: f.id, konu: 'ORN gönder', kalemler: [{ malzemeNo: null, tanim: 'ORN kalem', miktar: '2' }],
    })).json<{ id: number; surum: number }>();
    const an = await klasor('rfq-anlasma', r.id);
    await o().sahip.sorgu('DELETE FROM ortak_dosyalar_yetki WHERE klasor_id = $1', [an?.id ?? 0]);
    await o().sahip.sorgu('DELETE FROM ortak_dosyalar_klasor WHERE id = $1', [an?.id ?? 0]);
    assert.equal(await klasor('rfq-anlasma', r.id), null);
    await tamam(`/siparisler/rfq/${r.id}/degerlendirmeye-gonder`, { surum: r.surum });
    const yeni = await o().vt.tek<{ ozel_yetki: boolean; ust_id: number }>(
      "SELECT ozel_yetki, ust_id FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'rfq-anlasma' AND kaynak_id = $1", [r.id],
    );
    assert.deepEqual([yeni?.ozel_yetki, yeni?.ust_id], [true, (await klasor('rfq', r.id))?.id]);
  });

  test('KB-8 (4026 a) "Fiyatlı formlar" ilk istekte kayıt klasörünün altında özel düzeyle açılır; yalnız satış fiyatını gören ekler', async () => {
    const f = await firmaAc('musteri', `ORN-M97${sayac}`);
    const sp = await siparisAc(f.id);
    const sk = await klasor('siparis', sp.id);
    assert.equal(await klasor('fiyatli-formlar', sk?.id ?? 0), null, 'kayıtla açılmaz, ilk fiyatlı PDF ile açılır');
    const ac = async (c: string, tur: string, id: number) => app.inject({
      method: 'POST', url: `/api/ortak-dosyalar/kayit/${tur}/${id}/fiyatli-formlar-ac`, headers: { cookie: c, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
    });
    const ilk = await ac(cerez, 'siparis', sp.id);
    assert.equal(ilk.statusCode, 200, ilk.body);
    const ff = await o().vt.tek<{ id: number; ad: string; ust_id: number; ozel_yetki: boolean }>(
      "SELECT id, ad, ust_id, ozel_yetki FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'fiyatli-formlar' AND kaynak_id = $1", [sk?.id ?? 0],
    );
    assert.deepEqual([ff?.ad, ff?.ust_id, ff?.ozel_yetki, ilk.json<{ klasorId: number }>().klasorId], ['Fiyatlı formlar', sk?.id, true, ff?.id]);
    assert.equal((await ac(cerez, 'siparis', sp.id)).json<{ klasorId: number }>().klasorId, ff?.id, 'ikinci istek aynı klasörü verir');
    const satirlar = await o().vt.sorgu<{ kod: string; duzey: string }>(
      'SELECT r.kod, y.duzey FROM ortak_dosyalar_yetki y JOIN rol r ON r.id = y.rol_id WHERE y.klasor_id = $1 ORDER BY r.kod', [ff?.id ?? 0],
    );
    assert.deepEqual(satirlar.map((x) => `${x.kod}:${x.duzey}`), [
      'genel_mudur:yonetir', 'genel_mudur_yardimcisi:yonetir', 'mudur:yonetir', 'muhasebe_finans:gorur', 'satis:yonetir',
    ]);

    const girisYap = async (rolKodu: string): Promise<string> => {
      const kullaniciAdi = `kb8-${rolKodu.replaceAll('_', '-')}-${(sayac += 1)}`;
      await o().vt.tx(async (db) => {
        const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, kisiId, yeni, rol?.id ?? 0);
        await rolAl(db, kisiId, yeni, yon?.id ?? 0);
      });
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      return String(g.headers['set-cookie']).split(';')[0] ?? '';
    };
    const gorulen = async (c: string): Promise<number[]> =>
      (await app.inject({ method: 'GET', url: '/api/ortak-dosyalar/klasorler', headers: { cookie: c } })).json<{ klasorler: { id: number }[] }>().klasorler.map((k) => k.id);
    const satis = await girisYap('satis');
    assert.equal((await ac(satis, 'siparis', sp.id)).json<{ klasorId: number | null }>().klasorId, ff?.id, 'satış ekler');
    const muhasebe = await girisYap('muhasebe_finans');
    assert.equal((await ac(muhasebe, 'siparis', sp.id)).json<{ klasorId: number | null }>().klasorId, null, 'muhasebe görür ama eklemez: yükleme başlamaz');
    assert.ok((await gorulen(muhasebe)).includes(ff?.id ?? 0));
    // Sipariş klasörünü görüp (Müşteriler kökü) satış fiyatını görmeyen roller alt klasörü ne görür ne açtırabilir (Risk 2 R1).
    for (const rol of ['planlama_muduru', 'cam', 'depo']) {
      const c = await girisYap(rol);
      const l = await gorulen(c);
      assert.ok(l.includes(sk?.id ?? 0), `${rol} sipariş klasörünü görür`);
      assert.equal(l.includes(ff?.id ?? 0), false, `${rol} Fiyatlı formlar'ı görmez`);
      assert.equal((await ac(c, 'siparis', sp.id)).statusCode, 403, `${rol} klasörü açtıramaz`);
    }
    // Teklifin hedefi: RFQ'suz teklifte müşteri klasörünün, RFQ'lu teklifte RFQ klasörünün Fiyatlı formlar'ı (ayrı klasörler).
    const fk = await ac(cerez, 'firma', f.id);
    assert.equal(fk.json<{ klasorId: number }>().klasorId, (await klasor('fiyatli-formlar', (await klasor('firma', f.id))?.id ?? 0))?.id);
    // Klasörü olmayan kayıt: null, klasör açılmaz.
    assert.equal((await ac(cerez, 'siparis', 2147483000)).json<{ klasorId: number | null }>().klasorId, null);
  });

  test('KB-10 (4038) Fiyatlı formlar kitlesi kişinin o anki fiyat hakkıdır; kayıt klasörünü görmeyene alt klasör açılmaz', async () => {
    const f = await firmaAc('musteri', `ORN-M96${sayac}`);
    const sp = await siparisAc(f.id);
    const sk = await klasor('siparis', sp.id);
    const ac = async (c: string, id: number) => app.inject({
      method: 'POST', url: `/api/ortak-dosyalar/kayit/siparis/${id}/fiyatli-formlar-ac`, headers: { cookie: c, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
    });
    const ff = (await ac(cerez, sp.id)).json<{ klasorId: number }>().klasorId;
    // Hak değişikliği girişten önce yapılır: kişinin işlemleri girişte okunur.
    const kisiAc = async (rolKodu: string, yol: 'ek-islem-degistir' | 'islem-kisiti-degistir', govde: object): Promise<string> => {
      const kullaniciAdi = `kb10-${rolKodu.replaceAll('_', '-')}-${(sayac += 1)}`;
      const yeni = await o().vt.tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, kisiId, id, rol?.id ?? 0);
        await rolAl(db, kisiId, id, yon?.id ?? 0);
        return id;
      });
      await tamam(`/kisiler/${yeni}/${yol}`, govde);
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(g.statusCode, 200, g.body);
      return String(g.headers['set-cookie']).split(';')[0] ?? '';
    };
    const gorulen = async (c: string): Promise<number[]> =>
      (await app.inject({ method: 'GET', url: '/api/ortak-dosyalar/klasorler', headers: { cookie: c } })).json<{ klasorler: { id: number }[] }>().klasorler.map((k) => k.id);

    // Satış rolünün satırı (yonetir) durur ama fiyat hakkı kişiden alındı: kayıt klasörünü görür, Fiyatlı formlar'ı görmez.
    const kisitli = await kisiAc('satis', 'islem-kisiti-degistir', { islem: 'siparisler.fiyat-oku', alindi: true });
    const lk = await gorulen(kisitli);
    assert.ok(lk.includes(sk?.id ?? 0), 'kayıt klasörünü görür');
    assert.equal(lk.includes(ff), false, 'fiyat hakkı alınan Fiyatlı formlar\'ı görmez');
    assert.equal((await ac(kisitli, sp.id)).statusCode, 403);
    // Fiyat hakkı sonradan verilen, klasörde satırı olmayan rol: görür, ekleyemez (yükleme başlamaz).
    const ekli = await kisiAc('planlama_muduru', 'ek-islem-degistir', { islem: 'siparisler.fiyat-oku', verildi: true });
    assert.ok((await gorulen(ekli)).includes(ff), 'fiyat hakkı sonradan verilen görür');
    assert.equal((await ac(ekli, sp.id)).json<{ klasorId: number | null }>().klasorId, null, 'görür ama eklemez');
    // Fiyat hakkı olup kayıt klasörünü görmeyen kişi (Müşteriler kökünde satırı olmayan rol): null döner, alt klasör açılmaz.
    const sp2 = await siparisAc(f.id);
    const sk2 = await klasor('siparis', sp2.id);
    const operator = await kisiAc('operator', 'ek-islem-degistir', { islem: 'siparisler.fiyat-oku', verildi: true });
    const r = await ac(operator, sp2.id);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json<{ klasorId: number | null }>().klasorId, null);
    assert.equal(await klasor('fiyatli-formlar', sk2?.id ?? 0), null, 'kayıt klasörünü görmeyen alt klasör açtıramaz');
  });

  test('KB-9 (4026 a) Fiyatlı formlar düzey listesi satış fiyatını gören rollerle aynıdır (yetki matrisi değişirse liste de değişir)', () => {
    const fiyatGorenler = ROL_KODLARI.filter((k) => k !== 'yonetici' && rolunIslemleri(k).includes('siparisler.fiyat-oku')).sort();
    assert.deepEqual(Object.keys(FIYATLI_FORMLAR_DUZEYLERI).sort(), fiyatGorenler);
  });
});
