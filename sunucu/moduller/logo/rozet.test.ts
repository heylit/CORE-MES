import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogodakiSatirlarCevabi, LogoRozetCevabi } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { BEKLEYEN_ESKIME_MS, belgeRozetDurumu, bekleyenTaze, rozetNedeni, teklifBeklerkenSiparisRozeti } from './kurallar.ts';

// 3344: Logo'ya gidiş rozeti. Giden kutusu satırları testte doğrudan yazılır; Logo'ya istek yoktur. Veri uydurmadır.
const PAROLA = 'dogru-parola-1';

describe('teklifi gitmeyen siparişin rozeti (3628)', () => {
  const t = (ek: Partial<{ no: string; surumNo: number; sirahata: string | null }> = {}) => ({ no: 'TK-1', surumNo: 1, sirahata: null, ...ek });
  test('RZ-7 neden önceliği: rozet nedeni, sıra hatası, durum adı; sürümlü numara; teklif Logo\'daysa rozet yok; uzun neden kısalır', () => {
    assert.deepEqual(teklifBeklerkenSiparisRozeti(t(), { durum: 'durdu', neden: 'Ret' }), { durum: 'sirada', kayitNo: null, neden: "Teklif TK-1 Logo'ya gitmedi: Ret" });
    assert.equal(teklifBeklerkenSiparisRozeti(t({ sirahata: 'Kur yok' }), { durum: 'durdu', neden: 'Ret' })?.neden, "Teklif TK-1 Logo'ya gitmedi: Ret");
    assert.equal(teklifBeklerkenSiparisRozeti(t({ sirahata: 'Kur yok' }), { durum: 'sirada', neden: null })?.neden, "Teklif TK-1 Logo'ya gitmedi: Kur yok");
    assert.equal(teklifBeklerkenSiparisRozeti(t({ sirahata: 'Kur yok' }), null)?.neden, "Teklif TK-1 Logo'ya gitmedi: Kur yok");
    assert.equal(teklifBeklerkenSiparisRozeti(t(), null)?.neden, "Teklif TK-1 Logo'ya gitmedi: sırada");
    assert.equal(teklifBeklerkenSiparisRozeti(t(), { durum: 'kart-bekliyor', neden: null })?.neden, "Teklif TK-1 Logo'ya gitmedi: kart bekliyor");
    assert.equal(teklifBeklerkenSiparisRozeti(t({ surumNo: 3 }), null)?.neden, "Teklif TK-1-R3 Logo'ya gitmedi: sırada");
    assert.equal(teklifBeklerkenSiparisRozeti(t(), { durum: 'logoda', neden: null }), null);
    assert.equal(teklifBeklerkenSiparisRozeti(t({ sirahata: 'x'.repeat(400) }), null)?.neden?.length, 160);
  });
});

describe('belge rozeti kuralı (3344)', () => {
  const g = (ek: Partial<Parameters<typeof belgeRozetDurumu>[0] & object> = {}) =>
    ({ sonSonuc: null, sonrakiDeneme: null, sonHata: null, logoKayitNo: null, ...ek });
  test('RZ-1 sıra: Logo kaydı, bağlı kart, bekleme, giden kutusu; iz yoksa rozet yok', () => {
    assert.deepEqual(belgeRozetDurumu(g({ sonSonuc: 'gonderildi', logoKayitNo: '41' }), { durum: 'kart-bekliyor', ileti: 'x' }, null),
      { durum: 'logoda', kayitNo: '41', neden: null });
    assert.deepEqual(belgeRozetDurumu(null, null, '77'), { durum: 'logoda', kayitNo: '77', neden: null });
    assert.deepEqual(belgeRozetDurumu(g(), { durum: 'proje-bekliyor', ileti: 'ORN.PRJ bekliyor' }, null),
      { durum: 'proje-bekliyor', kayitNo: null, neden: 'ORN.PRJ bekliyor' });
    assert.deepEqual(belgeRozetDurumu(g(), null, null), { durum: 'sirada', kayitNo: null, neden: null });
    assert.deepEqual(belgeRozetDurumu(g({ sonSonuc: 'reddedildi', sonHata: 'Logo reddetti.' }), null, null),
      { durum: 'durdu', kayitNo: null, neden: 'Logo reddetti.' });
    assert.deepEqual(belgeRozetDurumu(g({ sonSonuc: 'ulasilamadi', sonHata: 'Ulaşılamadı.', sonrakiDeneme: new Date() }), null, null),
      { durum: 'yeniden-denenecek', kayitNo: null, neden: 'Ulaşılamadı.' });
    assert.equal(belgeRozetDurumu(null, null, null), null);
    // Ham hata iletisi kısaltılır: ilk dolu satır, en çok 160 karakter.
    const uzun = belgeRozetDurumu(g({ sonSonuc: 'reddedildi', sonHata: `\n  Satır hatası ${'x'.repeat(300)}\nyığın izi` }), null, null);
    assert.equal(uzun?.neden?.length, 160);
    assert.ok(uzun?.neden?.startsWith('Satır hatası') && uzun.neden.endsWith('…') && !uzun.neden.includes('yığın'));
  });

  test('RZ-4 neden: sırada boş; kısa ikinci satır ve uzun bekleme iletisi kesilir; eskimiş bekleme taze değildir', () => {
    assert.equal(belgeRozetDurumu(g({ sonHata: 'eski deneme hatası' }), null, null)?.neden, null);
    assert.equal(rozetNedeni('a\nyığın'), 'a');
    assert.equal(rozetNedeni('   \n  '), null);
    const bekleme = belgeRozetDurumu(null, { durum: 'kart-bekliyor', ileti: `Kart ${'y'.repeat(400)}` }, null);
    assert.equal(bekleme?.neden?.length, 160);
    const simdi = new Date('2026-11-16T12:00:00Z');
    assert.equal(bekleyenTaze(new Date(simdi.getTime() - BEKLEYEN_ESKIME_MS), simdi), true);
    assert.equal(bekleyenTaze(new Date(simdi.getTime() - BEKLEYEN_ESKIME_MS - 1), simdi), false);
  });
});

describe('Logo rozet ucu (3344, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerez = new Map<string, string>();
  let yoneticiId = 0;
  let malzemeNo = 0;
  let mamulNo = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const kod = `gecici_rz_${kullaniciAdi.replace(/-/g, '_')}`;
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [kod]);
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    await vt().tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, kisi, rol.id);
      await rolAl(db, yoneticiId, kisi, yoneticiRolu.id);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  const oku = async (kim: string, sorgu: string) => {
    const c = await app.inject({ method: 'GET', url: `/api/logo/belge-durumlari?${sorgu}`, headers: { cookie: cerez.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: c.json<LogoRozetCevabi>() };
  };

  before(async () => {
    ortam = await testVeritabaniKur('logorozet');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'rz-yonetici', parola: PAROLA }));
    await girisliKisi('rz-satis', ['siparisler.oku']);
    await girisliKisi('rz-satinalma', ['satin-alma.oku']);
    await girisliKisi('rz-malzeme', ['sayfa.malzemeler']);
    const ekle = (tur: string, no: number, kolon: string, deger: string) =>
      vt().sorgu(`INSERT INTO logo_giden (belge_turu, belge_no${kolon}) VALUES ($1, $2${deger})`, [tur, no]);
    // Malzeme: aynı karta malzeme (reddedildi) ve hizmet (gönderildi) satırı; yalnız hizmet satırı olan kart; giden satırı olmayan bağlı kart.
    await ekle('malzeme', 10, ", son_deneme, son_sonuc, son_hata", ", now(), 'reddedildi', 'Deneme birim'");
    await ekle('hizmet', 10, ", son_deneme, son_sonuc, logo_kayit_no", ", now(), 'gonderildi', '7010'");
    await ekle('hizmet', 11, ', niyet_zamani', ', now()');
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('RZ-', 0) ON CONFLICT DO NOTHING");
    malzemeNo = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, logo_kayit_no, logo_gonderim_durumu, logo_gonderim_zamani)
       VALUES ('rz-1', 'hammadde', 'RZ-', 1, 'aktif', $1, $2, $2, 8123, 'gonderildi', now()) RETURNING no`, [JSON.stringify({ id: 'rz-1', com: { ad: 'ORN deneme' } }), yoneticiId]))!.no;
    mamulNo = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('rz-2', 'mamul', 'RZ-', 2, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'rz-2', com: { ad: 'ORN mamul', birim: 'adet' } }), yoneticiId]))!.no;
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'rz-yonetici', parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerez.set('rz-yonetici', String(c.headers['set-cookie']).split(';')[0] ?? '');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  // 3374: satış teklifi ve siparişinin giden satırı Siparişler'in Logo sırası kimliğiyle tutulur. Sıra kimlikleri belge kimliklerinden
  // uzaklaştırılır (500'den başlar); belge kimliğiyle yazılmış eski biçim satır okunmamalıdır.
  test('RZ-2 teklif ve satış siparişi rozeti Logo sırasından okunur; en yeni sürümün izi geçerlidir; izi olmayan belge listede yok', async () => {
    const yonetici = cerez.get('rz-yonetici') ?? '';
    const yaz = async <T>(yol: string, govde: unknown): Promise<T> => {
      const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: yonetici, 'istek-kimligi': randomUUID() }, payload: govde as object });
      assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
      return c.json() as T;
    };
    const { sahip } = ortam!;
    await sahip.sorgu("SELECT setval(pg_get_serial_sequence('siparisler_logo_gonderim', 'id'), 500)");
    const firmaId = (await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: 'ORN rozet firma', tur: 'musteri', logoCariKodu: 'ORN-C-1' })).firma.id;
    const teklif = async (): Promise<number> => {
      const t = await yaz<{ id: number; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
        firmaId, baslik: 'ORN rozet', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: mamulNo, tanim: 'ORN parça', miktar: '3' }],
      });
      await yaz(`/siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '50' }], iskontoOrani: '0' });
      return t.id;
    };
    const sira = async (tur: string, teklifId: number, surum = 1): Promise<number> =>
      (await sahip.tek<{ id: number }>('SELECT id FROM siparisler_logo_gonderim WHERE tur = $1 AND teklif_id = $2 AND surum_no = $3', [tur, teklifId, surum]))!.id;
    const a = await teklif();
    const b = await teklif();
    const bos = await teklif();
    // C'nin ikinci sürümünün sırasında henüz iz yok (giden satırı ve kart beklemesi yok): rozet ilk sürümün "Logo'da" izini gösterir.
    const c = await teklif();
    // A'nın ikinci sürümü: ilk sürüm Logo'da, ikinci sırada; rozet "Sırada" der.
    await sahip.sorgu(`INSERT INTO siparisler_teklif_surumu (teklif_id, surum_no, olusturan_id) SELECT teklif_id, 2, olusturan_id FROM siparisler_teklif_surumu
      WHERE teklif_id = $1 AND surum_no = 1`, [a]);
    await sahip.sorgu("INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no) VALUES ('teklif', $1, 2)", [a]);
    await sahip.sorgu(`INSERT INTO siparisler_teklif_surumu (teklif_id, surum_no, olusturan_id) SELECT teklif_id, 2, olusturan_id FROM siparisler_teklif_surumu
      WHERE teklif_id = $1 AND surum_no = 1`, [c]);
    await sahip.sorgu("INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no) VALUES ('teklif', $1, 2)", [c]);
    const sip = (await yaz<{ id: number }>('/siparisler/ekle', {
      firmaId, musteriSiparisNo: null, siparisTarihi: '2026-11-17', termin: '2026-12-17', kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: mamulNo, miktar: '3', birimFiyat: '50', termin: null, aciklama: null }],
    })).id;
    await sahip.sorgu("INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no, siparis_id) VALUES ('siparis', $1, 1, $2)", [b, sip]);
    const ekle = (tur: string, no: number, kolon: string, deger: string) =>
      vt().sorgu(`INSERT INTO logo_giden (belge_turu, belge_no${kolon}) VALUES ($1, $2${deger})`, [tur, no]);
    await ekle('siparisler-teklifi', await sira('teklif', a), ", son_deneme, son_sonuc, logo_kayit_no", ", now(), 'gonderildi', '9001'");
    await ekle('siparisler-teklifi', await sira('teklif', a, 2), ', niyet_zamani', ', now()');
    await ekle('siparisler-teklifi', await sira('teklif', c), ", son_deneme, son_sonuc, logo_kayit_no", ", now(), 'gonderildi', '9003'");
    await ekle('siparisler-teklifi', await sira('teklif', b), ', son_deneme, son_sonuc, son_hata', ", now(), 'reddedildi', 'Deneme ret'");
    await ekle('siparisler-siparisi', await sira('siparis', b), ", son_deneme, son_sonuc, logo_kayit_no", ", now(), 'gonderildi', '9004'");
    // Belge kimliğiyle yazılmış satır (eski okuma bunu bulurdu): rozet bunu görmez.
    await ekle('siparisler-teklifi', bos, ", son_deneme, son_sonuc, logo_kayit_no", ", now(), 'gonderildi', '7777'");
    await ekle('siparisler-siparisi', sip, ', son_deneme, son_sonuc, son_hata', ", now(), 'reddedildi', 'Eski biçim'");

    const t = await oku('rz-satis', `tur=teklif&id=${String(a)},${String(b)},${String(bos)},${String(c)}`);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.deepEqual(t.govde.durumlar, [
      { id: a, durum: 'sirada', kayitNo: null, neden: null, elle: false },
      { id: b, durum: 'durdu', kayitNo: null, neden: 'Deneme ret', elle: false },
      { id: c, durum: 'logoda', kayitNo: '9003', neden: null, elle: false, logodaki: null },
    ]);
    const s = await oku('rz-satis', `tur=satis-siparisi&id=${String(sip)},${String(b)}`);
    assert.deepEqual(s.govde.durumlar, [{ id: sip, durum: 'logoda', kayitNo: '9004', neden: null, elle: false, logodaki: null }]);
  });

  test('RZ-6 teklifi Logo\'ya gitmediği için sırada bekleyen satış siparişinin rozeti teklifin nedenini taşır; Logo sırası olmayan sipariş boş kalır', async () => {
    const yonetici = cerez.get('rz-yonetici') ?? '';
    const yaz = async <T>(yol: string, govde: unknown): Promise<T> => {
      const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: yonetici, 'istek-kimligi': randomUUID() }, payload: govde as object });
      assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
      return c.json() as T;
    };
    const { sahip } = ortam!;
    const firmaId = (await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: 'ORN rozet firma 6', tur: 'musteri', logoCariKodu: 'ORN-C-6' })).firma.id;
    const teklif = async (): Promise<{ id: number; no: string }> => {
      const t = await yaz<{ id: number; no: string; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
        firmaId, baslik: 'ORN rozet', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: mamulNo, tanim: 'ORN parça', miktar: '3' }],
      });
      await yaz(`/siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '50' }], iskontoOrani: '0' });
      return t;
    };
    const siparis = async (): Promise<number> => (await yaz<{ id: number }>('/siparisler/ekle', {
      firmaId, musteriSiparisNo: null, siparisTarihi: '2026-11-17', termin: '2026-12-17', kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: mamulNo, miktar: '3', birimFiyat: '50', termin: null, aciklama: null }],
    })).id;
    const sira = async (tur: string, teklifId: number): Promise<number> =>
      (await sahip.tek<{ id: number }>('SELECT id FROM siparisler_logo_gonderim WHERE tur = $1 AND teklif_id = $2 AND surum_no = 1', [tur, teklifId]))!.id;
    const bagla = (teklifId: number, siparisId: number, surum = 1) =>
      sahip.sorgu("INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no, siparis_id) VALUES ('siparis', $1, $3, $2)", [teklifId, siparisId, surum]);
    const surum2 = async (teklifId: number): Promise<number> => {
      await sahip.sorgu(`INSERT INTO siparisler_teklif_surumu (teklif_id, surum_no, olusturan_id) SELECT teklif_id, 2, olusturan_id FROM siparisler_teklif_surumu
        WHERE teklif_id = $1 AND surum_no = 1`, [teklifId]);
      return (await sahip.tek<{ id: number }>("INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no) VALUES ('teklif', $1, 2) RETURNING id", [teklifId]))!.id;
    };
    const giden = (tur: string, no: number, kolon: string, deger: string) =>
      vt().sorgu(`INSERT INTO logo_giden (belge_turu, belge_no${kolon}) VALUES ($1, $2${deger})`, [tur, no]);

    const durdu = await teklif(); const sirada = await teklif(); const gitti = await teklif(); const gidenSiz = await teklif();
    const kurYok = await teklif(); const surumlu = await teklif(); const cokSira = await teklif();
    const [sDurdu, sSirada, sGitti, sGidenSiz, sElle, sKurYok, sSurum2, sSurum1, sCok] =
      [await siparis(), await siparis(), await siparis(), await siparis(), await siparis(), await siparis(), await siparis(), await siparis(), await siparis()];
    await bagla(durdu.id, sDurdu); await bagla(sirada.id, sSirada); await bagla(gitti.id, sGitti); await bagla(gidenSiz.id, sGidenSiz);
    await giden('siparisler-teklifi', await sira('teklif', durdu.id), ', son_deneme, son_sonuc, son_hata', ", now(), 'reddedildi', 'Deneme ret'");
    // Teklif Logo'ya gitti, sipariş henüz denenmedi: sipariş bugünkü gibi rozetsiz (kendiliğinden gider).
    await giden('siparisler-teklifi', await sira('teklif', gitti.id), ', son_deneme, son_sonuc, logo_kayit_no', ", now(), 'gonderildi', '9101'");
    // Teklif Logo'ya gitti, sipariş de gitti: "Logo'da".
    await giden('siparisler-teklifi', await sira('teklif', gidenSiz.id), ', son_deneme, son_sonuc, logo_kayit_no', ", now(), 'gonderildi', '9102'");
    await giden('siparisler-siparisi', await sira('siparis', gidenSiz.id), ', son_deneme, son_sonuc, logo_kayit_no', ", now(), 'gonderildi', '9103'");

    // 3625 ile gelen neden: teklif sırasındaki hata metni (giden kutusunda iz yok).
    await bagla(kurYok.id, sKurYok);
    await sahip.sorgu("UPDATE siparisler_logo_gonderim SET durum = 'hata', hata = $2 WHERE tur = 'teklif' AND teklif_id = $1", [kurYok.id, "USD için 2026-11-17 kuru Finans'ta yok.\nayrıntı"]);
    // Sürüm eşleşmesi: teklifin 1. sürümü Logo'da, 2. sürümü sırada; sipariş hangi sürümden açıldıysa onun durumuna bakılır, numara sürümlüdür.
    const sira2 = await surum2(surumlu.id);
    await giden('siparisler-teklifi', await sira('teklif', surumlu.id), ', son_deneme, son_sonuc, logo_kayit_no', ", now(), 'gonderildi', '9104'");
    await giden('siparisler-teklifi', sira2, ', son_deneme, son_sonuc, son_hata', ", now(), 'reddedildi', 'Ret 2'");
    await bagla(surumlu.id, sSurum2, 2); await bagla(surumlu.id, sSurum1, 1);
    // Birden çok sıra: en yeni sipariş sırası geçerlidir.
    await bagla(cokSira.id, sCok);
    const sira2Cok = await surum2(cokSira.id);
    await giden('siparisler-teklifi', sira2Cok, ', son_deneme, son_sonuc, son_hata', ", now(), 'reddedildi', 'Ret çok'");
    await bagla(cokSira.id, sCok, 2);
    const r = await oku('rz-satis', `tur=satis-siparisi&id=${[sDurdu, sSirada, sGitti, sGidenSiz, sElle, sKurYok, sSurum2, sSurum1, sCok].map(String).join(',')}`);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual([...r.govde.durumlar].sort((x, y) => x.id - y.id), [
      { id: sDurdu, durum: 'sirada', kayitNo: null, neden: `Teklif ${durdu.no} Logo'ya gitmedi: Deneme ret`, elle: false },
      { id: sSirada, durum: 'sirada', kayitNo: null, neden: `Teklif ${sirada.no} Logo'ya gitmedi: sırada`, elle: false },
      { id: sGidenSiz, durum: 'logoda', kayitNo: '9103', neden: null, elle: false, logodaki: null },
      { id: sKurYok, durum: 'sirada', kayitNo: null, neden: `Teklif ${kurYok.no} Logo'ya gitmedi: USD için 2026-11-17 kuru Finans'ta yok.`, elle: false },
      { id: sSurum2, durum: 'sirada', kayitNo: null, neden: `Teklif ${surumlu.no}-R2 Logo'ya gitmedi: Ret 2`, elle: false },
      { id: sCok, durum: 'sirada', kayitNo: null, neden: `Teklif ${cokSira.no}-R2 Logo'ya gitmedi: Ret çok`, elle: false },
    ]);
    // sGitti, sSurum1 (1. sürüm Logo'da, sipariş denenmedi) ve sElle (Logo sırası yok) listede yok: rozet bugünkü gibi boş çizgi.
  });

  test('RZ-5 malzeme: hizmet satırı da sayılır, kayıt no\'lu satır seçilir; giden satırı olmayan bağlı kart Logo\'da', async () => {
    const m = await oku('rz-malzeme', `tur=malzeme&id=10,11,${String(malzemeNo)}`);
    assert.equal(m.durum, 200, JSON.stringify(m.govde));
    assert.deepEqual(m.govde.durumlar, [
      { id: 10, durum: 'logoda', kayitNo: '7010', neden: null, elle: false },
      { id: 11, durum: 'sirada', kayitNo: null, neden: null, elle: false },
      { id: malzemeNo, durum: 'logoda', kayitNo: '8123', neden: null, elle: false },
    ]);
  });

  // 4540 (6): talep rozeti giden kutusundan; giden satırı olmayan (Logo'dan alınmış ya da elle bağlanmış) talep kendi Logo kaydıyla Logo'da,
  // otomatik alınan talepte nereden geldiği yazar.
  test('RZ-8 talep: giden kutusu, talebin kendi Logo kaydı ve otomatik alınan talep', async () => {
    const { sahip } = ortam!;
    const talep = async (no: string, kayitNo: string | null) => (await sahip.tek<{ sayi: number }>(
      `INSERT INTO satin_alma_talep (id, no, baslik, talep_eden_kisi_id, acan_kisi_id, logo_kayit_no, logo_gonderim_durumu)
       VALUES ($1, $2, 'ORN talep', $3, $3, $4::text, CASE WHEN $4::text IS NULL THEN NULL ELSE 'gonderildi' END) RETURNING sayi_id AS sayi`,
      [randomUUID(), no, yoneticiId, kayitNo]))!.sayi;
    const sirada = await talep('ORN-RZ-T1', null);
    const bagli = await talep('ORN-RZ-T2', '9101');
    const otomatik = await talep('ORN-RZ-T3', '9102');
    const izsiz = await talep('ORN-RZ-T4', null);
    await vt().sorgu("INSERT INTO logo_giden (belge_turu, belge_no, niyet_zamani) VALUES ('talep', $1, now())", [sirada]);
    await sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, durum, core_id, core_no, ilk_gorulme, son_deneme, alinma)
       VALUES ('satin-alma-talebi', 1, 1, 9102, 'ORN-LT-9102', '2026-12-01', 'alindi', $1, 'ORN-RZ-T3', now(), now(), now())`, [otomatik]);
    const r = await oku('rz-satinalma', `tur=talep&id=${String(sirada)},${String(bagli)},${String(otomatik)},${String(izsiz)}`);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(r.govde.durumlar, [
      { id: sirada, durum: 'sirada', kayitNo: null, neden: null, elle: false },
      { id: bagli, durum: 'logoda', kayitNo: '9101', neden: null, elle: false },
      { id: otomatik, durum: 'logoda', kayitNo: '9102', neden: "Logo'dan alındı (otomatik)", elle: false },
    ]);
    assert.equal((await oku('rz-satis', `tur=talep&id=${String(sirada)}`)).durum, 403);
  });

  // 4635 D3-D4: Logo'daki hal aynadan okunur; rozetin gösterdiği Logo kaydının hali gelir ve CORE'daki durum değişmez.
  test('RZ-9 siparişin ve teklifin Logo\'daki hali, siparişin satırları, CORE ile fark', async () => {
    const yonetici = cerez.get('rz-yonetici') ?? '';
    const yaz = async <T>(yol: string, govde: unknown): Promise<T> => {
      const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: yonetici, 'istek-kimligi': randomUUID() }, payload: govde as object });
      assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
      return c.json() as T;
    };
    const { sahip } = ortam!;
    const firmaId = (await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: 'ORN rozet firma 9', tur: 'musteri', logoCariKodu: 'ORN-C-9' })).firma.id;
    const kalem = { malzemeNo: mamulNo, miktar: '10', birimFiyat: '50', termin: null, aciklama: null };
    const sip = await yaz<{ id: number; satirlar: { id: number }[] }>('/siparisler/ekle', {
      firmaId, musteriSiparisNo: null, siparisTarihi: '2026-11-17', termin: '2026-12-17', kdvOrani: '20', odemeKosulu: null, aciklama: null, satirlar: [kalem, kalem],
    });
    const t = await yaz<{ id: number; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
      firmaId, baslik: 'ORN rozet 9', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: mamulNo, tanim: 'ORN parça', miktar: '3' }],
    });
    await yaz(`/siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '50' }], iskontoOrani: '0' });
    const [k1, k2] = sip.satirlar.map((x) => x.id);
    const baska = await yaz<{ satirlar: { id: number }[] }>('/siparisler/ekle', {
      firmaId, musteriSiparisNo: null, siparisTarihi: '2026-11-17', termin: '2026-12-17', kdvOrani: '20', odemeKosulu: null, aciklama: null, satirlar: [kalem],
    });
    // 77777: taslak düzenlenince silinmiş kalemin eski bağı; 804: başka siparişin kalemi, bu siparişe bağlanmaz.
    const sSira = (await sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_logo_gonderim (tur, siparis_id, durum, logo_kayit_no, satir_refleri, gonderildi, logodan_alindi, logo_firma, logo_donem)
       VALUES ('siparis', $1, 'gonderildi', '9201', $2::jsonb, now(), true, 1, 1) RETURNING id`, [sip.id, JSON.stringify({ [String(k1)]: '801', [String(k2)]: '802', 77777: '803', [String(baska.satirlar[0]!.id)]: '804' })]))!.id;
    const tSira = (await sahip.tek<{ id: number }>(
      "UPDATE siparisler_logo_gonderim SET durum = 'gonderildi', logo_kayit_no = '9202', gonderildi = now() WHERE tur = 'teklif' AND teklif_id = $1 RETURNING id", [t.id]))!.id;
    for (const [tur, no, kayit] of [['siparisler-siparisi', sSira, 9201], ['siparisler-teklifi', tSira, 9202]] as const) {
      await vt().sorgu("INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, logo_kayit_no) VALUES ($1, $2, now(), 'gonderildi', $3)", [tur, no, kayit]);
    }
    const aynaYaz = (tur: string, kayitNo: number, coreId: number, logoDurumu: number, satirlar: unknown) => sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, durum, core_id, core_no, ilk_gorulme, son_deneme, logo_durumu, logo_satir_durumlari, logo_durum_okuma)
       VALUES ($1, 1, 1, $2::bigint, 'ORN-L-' || $2::bigint, '2026-12-01', 'bagli', $3, 'ORN-9', now(), now(), $4, $5::jsonb, '2026-12-20T08:00:00Z')`,
      [tur, kayitNo, coreId, logoDurumu, satirlar === null ? null : JSON.stringify(satirlar)]);
    const satir = (ref: number, sevkEdilen: string, ek: object = {}) => ({ ref, kod: `ORN-${String(ref)}`, miktar: '10', sevkEdilen, kapali: false, iptal: false, onayDurumu: 4, ...ek });
    // Aynı siparişe bağlı başka fiş rozetin gösterdiği kayıt değildir, okunmaz.
    await aynaYaz('satis-siparisi', 9299, sip.id, 4, [satir(1, '10', { kapali: true })]);
    await aynaYaz('satis-siparisi', 9201, sip.id, 4, [satir(801, '4'), satir(802, '0', { onayDurumu: 2 }), satir(803, '0', { onayDurumu: 0 }), satir(804, '0')]);
    await aynaYaz('satis-teklifi', 9202, t.id, 4, null);
    const hal = async (tur: string, id: number) => (await oku('rz-satis', `tur=${tur}&id=${String(id)}`)).govde.durumlar[0]?.logodaki;
    const ilk = await hal('satis-siparisi', sip.id);
    assert.deepEqual({ ...ilk, okuma: new Date(ilk?.okuma ?? 0).toISOString() }, { hal: 'kismi', oneri: 0, sevkEdilemez: 1, farkli: false, okuma: '2026-12-20T08:00:00.000Z' });
    assert.deepEqual([(await hal('teklif', t.id))?.hal, (await hal('teklif', t.id))?.farkli], ['onaylandi', true]);
    // Teklifin öteki sürümünün fişi daha yeni görülse de rozetin gösterdiği kaydın hali okunur.
    await aynaYaz('satis-teklifi', 9298, t.id, 2, null);
    assert.equal((await hal('teklif', t.id))?.hal, 'onaylandi');
    // Siparişe dönmüş teklif kabul edilmiş sayılır: Logo'da onaylıysa fark yok, öneride kaldıysa fark var.
    await sahip.sorgu("UPDATE siparisler_teklif SET durum = 'siparis', kabul_surumu = 1, siparis_id = $2 WHERE id = $1", [t.id, sip.id]);
    assert.equal((await hal('teklif', t.id))?.farkli, false);
    await sahip.sorgu("UPDATE logo_ayna SET logo_durumu = 0 WHERE tur = 'satis-teklifi' AND logo_kayit_no = 9202");
    assert.deepEqual([(await hal('teklif', t.id))?.hal, (await hal('teklif', t.id))?.farkli], ['teklif-oneri', true]);

    const satirlar = (kim: string) => app.inject({ method: 'GET', url: `/api/logo/satis-siparisleri/${String(sip.id)}/logodaki-satirlar`, headers: { cookie: cerez.get(kim) ?? '' } });
    const c = await satirlar('rz-satis');
    assert.equal(c.statusCode, 200, c.body);
    const g = c.json<LogodakiSatirlarCevabi>();
    assert.deepEqual(g.satirlar.map((x) => [x.satirId, x.kod, x.sevkEdilen, x.onay]),
      [[k1, 'ORN-801', '4', 'sevk-edilebilir'], [k2, 'ORN-802', '0', 'sevk-edilemez'], [null, 'ORN-803', '0', null], [null, 'ORN-804', '0', 'sevk-edilebilir']]);
    assert.equal(g.logodaki?.hal, 'kismi');
    assert.deepEqual([(await satirlar('rz-satinalma')).statusCode, (await satirlar('yok')).statusCode], [403, 401]);

    await sahip.sorgu("UPDATE logo_ayna SET logo_satir_durumlari = jsonb_build_array($1::jsonb) WHERE logo_kayit_no = 9201 AND tur = 'satis-siparisi'", [JSON.stringify(satir(801, '10', { kapali: true }))]);
    const kapali = await hal('satis-siparisi', sip.id);
    assert.deepEqual([kapali?.hal, kapali?.farkli], ['kapandi', true]);
    assert.equal((await sahip.tek<{ durum: string }>('SELECT durum FROM siparisler_siparis WHERE id = $1', [sip.id]))?.durum, 'taslak', 'CORE durumu değişmez');
  });

  test('RZ-3 yetki türe göre; oturumsuz 401; sınırı aşan ve bozuk kimlik 400', async () => {
    assert.equal((await oku('rz-satinalma', 'tur=teklif&id=1')).durum, 403);
    assert.equal((await oku('rz-satis', 'tur=satin-alma-siparisi&id=1')).durum, 403);
    assert.equal((await oku('rz-satinalma', 'tur=satin-alma-siparisi&id=1')).durum, 200);
    assert.equal((await oku('yok', 'tur=teklif&id=1')).durum, 401);
    assert.equal((await oku('rz-satis', `tur=teklif&id=${Array.from({ length: 201 }, (_, i) => i + 1).join(',')}`)).durum, 400);
    assert.equal((await oku('rz-satis', 'tur=teklif&id=1,x')).durum, 400);
  });
});
