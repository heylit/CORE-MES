import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { ISLEMLER, type Islem } from '#paylasilan/islemler.ts';
import { kayitYoluMu } from '#paylasilan/sayfa-tanimi.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { eksikKartYollari, GIDEN_KAYNAGI, gidenKayitlari } from './giden-kaydi.ts';
import { gidenIzleme } from './servis.ts';
import type { BelgeTuru } from './sorgular.ts';

// 4947: gitmeyen belgenin numarası, firması ve yeri. Kimlikler bilerek çakıştırılır: Logo sırası ve sipariş satırı kimliği başka bir siparişin kimliğine
// eşittir; kimlik yanlış tabloda aranırsa başka belge açılır ve test düşer. Veri uydurmadır.
const AN = new Date('2026-12-24T09:00:00Z');
const TURLER = Object.keys(GIDEN_KAYNAGI) as BelgeTuru[];

describe('gitmeyen belgenin kaydı (4947, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  // Tür -> giden kutusundaki kimlik ve beklenen kayıt.
  const beklenen = new Map<BelgeTuru, { no: number; kayit: { no: string; tarih: string | null; firma: string | null; yol: string | null } }>();
  const siparisler: { id: number; no: string }[] = [];
  let ikinciSira = 0;

  before(async () => {
    ortam = await testVeritabaniKur('gidenkaydi');
    const s = ortam.sahip;
    const kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'gk-yonetici', parola: 'dogru-parola-1' }));
    const tek = async <T>(sql: string, d: unknown[]): Promise<T> => (await s.tek<T & object>(sql, d))!;
    const firma = async (ad: string): Promise<number> => (await tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'ikisi', $2) RETURNING id", [ad, kisi])).id;
    const [musteri, tedarikci] = [await firma('ORN Musteri'), await firma('ORN Tedarik')];

    await s.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT DO NOTHING");
    const kart = await tek<{ no: number; kod: string }>(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
      VALUES ('orn-kart-1', 'hammadde', 'ORN-', 1, 'aktif', $1, $2, $2) RETURNING no, stok_kodu AS kod`, [JSON.stringify({ id: 'orn-kart-1', com: { ad: 'ORN' } }), kisi]);
    for (const t of ['malzeme', 'hizmet', 'malzeme-guncelleme'] as const) {
      beklenen.set(t, { no: kart.no, kayit: { no: kart.kod, tarih: null, firma: null, yol: '/malzemeler?kart=orn-kart-1' } });
    }

    const proje = (await tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ('ORN.GK1', 'ORN proje', $1, $2) RETURNING id", [musteri, kisi])).id;
    beklenen.set('proje', { no: proje, kayit: { no: 'ORN.GK1', tarih: null, firma: 'ORN Musteri', yol: `/projeler/${String(proje)}` } });

    // Satış: üç sipariş; birinci siparişin sıra kimliği ikinci siparişin kimliğidir.
    for (const n of [1, 2, 3]) {
      siparisler.push(await tek(`INSERT INTO siparisler_siparis (no, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
        VALUES ($1, $2, '2026-12-0${String(n)}', '2027-01-15', 20, $3) RETURNING id, no`, [`ORN-SS-${String(n)}`, musteri, kisi]));
    }
    const teklif = (await tek<{ id: number }>("INSERT INTO siparisler_teklif (no, firma_id, baslik, olusturan_id) VALUES ('ORN-TK-1', $1, 'ORN', $2) RETURNING id", [musteri, kisi])).id;
    await s.sorgu(`INSERT INTO siparisler_teklif_surumu (teklif_id, surum_no, olusturan_id, olusturma)
      VALUES ($1, 1, $2, '2026-12-01T09:00:00Z'), ($1, 2, $2, '2026-12-04T22:30:00Z')`, [teklif, kisi]);
    const sira = (id: number, tur: string, surum: number, siparis: number | null) => s.sorgu(
      'INSERT INTO siparisler_logo_gonderim (id, tur, teklif_id, surum_no, siparis_id) OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5)', [id, tur, teklif, surum, siparis]);
    await sira(siparisler[1]!.id, 'siparis', 1, siparisler[0]!.id);
    ikinciSira = siparisler[2]!.id;
    await sira(ikinciSira, 'siparis', 2, siparisler[0]!.id);
    await sira(900, 'teklif', 2, null);
    beklenen.set('siparisler-siparisi', { no: siparisler[1]!.id, kayit: { no: 'ORN-SS-1', tarih: '2026-12-01', firma: 'ORN Musteri', yol: `/siparisler/${String(siparisler[0]!.id)}` } });
    // İkinci sürüm İstanbul'da 5 Aralık 01.30'da verildi.
    beklenen.set('siparisler-teklifi', { no: 900, kayit: { no: 'ORN-TK-1-R2', tarih: '2026-12-05', firma: 'ORN Musteri', yol: `/siparisler/teklifler/${String(teklif)}` } });

    // Satın alma: iki sipariş; birincinin satır kimliği ikinci siparişin kimliğidir.
    await s.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1)', [tedarikci]);
    const alim = async (n: number) => {
      const [talep, tk, kalem] = [randomUUID(), randomUUID(), randomUUID()];
      const t = await tek<{ sayi: number; no: string }>(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, olusturma)
        VALUES ($1, 2026, $3, 'ORN', $2, $2, 'siparis_verildi', '2026-12-02T09:00:00Z') RETURNING sayi_id AS sayi, no`, [talep, kisi, 700 + n]);
      await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, teklif_tarihi, para_birimi) VALUES ($1, $2, $3, '2026-12-01', 'TRY')", [talep, tk, tedarikci]);
      await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2026-12-01')", [talep, tk]);
      const id = (await tek<{ id: number }>("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_tarihi) VALUES ($1, $2, $3, '2026-12-03') RETURNING id", [talep, tk, `ORN-SP-${String(n)}`])).id;
      await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar) VALUES ($1, $2, 1, 'ORN', 3)", [talep, kalem]);
      return { id, talep, tk, kalem, sayi: t.sayi, talepNo: t.no, kayit: { no: `ORN-SP-${String(n)}`, tarih: '2026-12-03', firma: 'ORN Tedarik', yol: `/satin-alma/siparisler?talep=${talep}&siparis=${tk}` } };
    };
    const [a, b] = [await alim(1), await alim(2)];
    await s.sorgu("INSERT INTO satin_alma_siparis_satiri (id, talep_id, teklif_id, kalem_id, miktar, birim) OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, 3, 'adet')", [b.id, a.talep, a.tk, a.kalem]);
    for (const t of ['siparis', 'siparis-guncelleme', 'siparis-kapatma', 'siparis-bekletme', 'siparis-iptal'] as const) beklenen.set(t, { no: b.id, kayit: b.kayit });
    beklenen.set('karsilama', { no: b.id, kayit: a.kayit });
    beklenen.set('talep', { no: a.sayi, kayit: { no: a.talepNo, tarih: '2026-12-02', firma: null, yol: `/satin-alma/talepler?talep=${a.talep}` } });
    const grup = randomUUID();
    const g = (await tek<{ sayi: number }>(`INSERT INTO satin_alma_siparis_grubu (id, no, firma_id, para_birimi, olusturan_kisi_id, olusturma)
      VALUES ($1, 'ORN-SPG-1', $2, 'TRY', $3, '2026-12-06T09:00:00Z') RETURNING sayi_id AS sayi`, [grup, tedarikci, kisi])).sayi;
    await s.sorgu('UPDATE satin_alma_siparis SET grup_id = $1 WHERE id = $2', [grup, b.id]);
    for (const t of ['siparis-grubu', 'siparis-grubu-iptal'] as const) beklenen.set(t, { no: g, kayit: { ...b.kayit, no: 'ORN-SPG-1', tarih: '2026-12-06' } });

    for (const [t, tur, onek] of [['ambar-fisi', 'ambar', 'AF'], ['sayim-fazlasi', 'sayim_fazlasi', 'SF'], ['sayim-eksigi', 'sayim_eksigi', 'SE']] as const) {
      const id = (await tek<{ id: number }>("INSERT INTO stok_malzeme_fisi (tur, islem_kimligi, acilis) VALUES ($1, pg_current_xact_id(), '2026-12-07T09:00:00Z') RETURNING id", [tur])).id;
      beklenen.set(t, { no: id, kayit: { no: `${onek}-${String(id).padStart(6, '0')}`, tarih: '2026-12-07', firma: null, yol: `/stok/malzeme-fisleri/${String(id)}` } });
    }
  });
  after(async () => { await ortam?.kaldir(); });

  const oku = (islemler: readonly Islem[]) => o().vt.tx(async (db) => {
    const b = [...beklenen].map(([belge, x]) => ({ belge, no: x.no }));
    const f = await gidenKayitlari(db, b, islemler);
    return new Map(b.map((x) => [x.belge as BelgeTuru, f(x)]));
  });

  test('GK-1 her türün kimliği kendi kaydına çözülür; adres uygulama içidir; eşit kimlikli başka belge açılmaz', async () => {
    const c = await oku(ISLEMLER);
    for (const [tur, x] of beklenen) {
      assert.deepEqual(c.get(tur), x.kayit, tur);
      assert.ok(kayitYoluMu(x.kayit.yol), `${tur}: ${String(x.kayit.yol)}`);
    }
    // Emre bağlı fişler ambar fişiyle aynı kaynaktadır; devreye alma fişi devreye-fisi.test.ts'te. Kaynağı olmayan türler GK-3'te.
    const beklenmeyen = TURLER.filter((t) => GIDEN_KAYNAGI[t] !== null && !beklenen.has(t));
    assert.deepEqual(beklenmeyen, ['sarf-fisi', 'uretim-girisi', 'fire-fisi', 'devreye-sarf', 'devreye-giris']);
    assert.equal(beklenen.get('siparisler-siparisi')!.no, siparisler[1]!.id, 'sıra kimliği ikinci siparişin kimliğine eşit');
    assert.equal(beklenen.get('karsilama')!.no, beklenen.get('siparis')!.no, 'satır kimliği ikinci siparişin kimliğine eşit');
  });

  test('GK-2 bütün türler: belgeyi okuyamayana firma ve yer gelmez, numara gelir; sayfayı açamayana yalnız yer gelmez', async () => {
    const yalnizSaglik = await oku(['saglik.ayrinti-oku']);
    for (const [tur, x] of beklenen) {
      assert.deepEqual(yalnizSaglik.get(tur), { ...x.kayit, firma: null, yol: null }, tur);
    }
    const satisci = await oku(['siparisler.oku', 'sayfa.siparisler']);
    for (const [tur, x] of beklenen) {
      const satis = tur === 'siparisler-siparisi' || tur === 'siparisler-teklifi';
      assert.deepEqual(satisci.get(tur), satis ? x.kayit : { ...x.kayit, firma: null, yol: null }, tur);
    }
    const sayfasiz = await oku(['siparisler.oku', 'satin-alma.oku', 'projeler.oku']);
    for (const tur of ['siparisler-siparisi', 'karsilama', 'proje'] as const) {
      assert.deepEqual(sayfasiz.get(tur), { ...beklenen.get(tur)!.kayit, yol: null }, tur);
    }
    // Sayfa izni belgeyi okuma izni değildir.
    const yalnizSayfa = await oku(['sayfa.siparisler', 'sayfa.satin-alma']);
    for (const tur of ['siparisler-siparisi', 'siparis'] as const) {
      assert.deepEqual(yalnizSayfa.get(tur), { ...beklenen.get(tur)!.kayit, firma: null, yol: null }, tur);
    }
  });

  test('GK-3 bulunamayan kayıt, eski satış kuyruğu, bağlı olmayan irsaliye ve bilinmeyen tür boş döner', async () => {
    const f = await o().vt.tx((db) => gidenKayitlari(db, [...TURLER.map((belge) => ({ belge, no: 2147483000 })), { belge: 'yok', no: 1 }, { belge: 'satis-siparisi', no: siparisler[0]!.id }], ISLEMLER));
    for (const belge of TURLER) assert.equal(f({ belge, no: 2147483000 }), null, belge);
    assert.equal(f({ belge: 'yok', no: 1 }), null);
    assert.equal(f({ belge: 'satis-siparisi', no: siparisler[0]!.id }), null, 'eski kuyruğun kimliği bugünkü siparişe bağlanmaz');
  });

  test('GK-4 izleme: numara ve yer satırda; aynı siparişin iki sırası iki satır; kişi verilmezse firma ve yer yok; tutar alanı yok', async () => {
    const ekle = (tur: string, no: number) => o().vt.sorgu("INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, son_hata) VALUES ($1, $2, now(), 'reddedildi', 'Deneme ret')", [tur, no]);
    await ekle('siparisler-siparisi', beklenen.get('siparisler-siparisi')!.no);
    await ekle('siparisler-siparisi', ikinciSira);
    await ekle('karsilama', beklenen.get('karsilama')!.no);
    const c = await o().vt.tx((db) => gidenIzleme(db, AN, ISLEMLER));
    const sira = c.belgeler.filter((b) => b.belge === 'siparisler-siparisi');
    assert.deepEqual(sira.map((b) => [b.no, b.kayit?.no, b.eksikKartlar]).sort(), [[siparisler[1]!.id, 'ORN-SS-1', []], [ikinciSira, 'ORN-SS-1', []]].sort());
    assert.deepEqual(c.belgeler.find((b) => b.belge === 'karsilama')?.kayit, beklenen.get('karsilama')!.kayit);
    assert.deepEqual(Object.keys(sira[0]!).sort(), ['belge', 'belgeAdi', 'denemeSayisi', 'durum', 'eksikKartlar', 'islem', 'kayit', 'kontrolEdilebilir', 'neYapmali', 'neden', 'no',
      'sonDeneme', 'sonrakiDeneme', 'yenidenGonderilebilir']);
    const kisisiz = await o().vt.tx((db) => gidenIzleme(db, AN));
    assert.ok(kisisiz.belgeler.every((b) => b.kayit !== null && b.kayit.firma === null && b.kayit.yol === null));
  });

  test('GK-5 eksik kartın yeri malzeme sayfasını açabilene; kartı olmayan kodun yeri yoktur', async () => {
    const kod = beklenen.get('malzeme')!.kayit.no;
    const yollar = (islemler: readonly Islem[]) => o().vt.tx((db) => eksikKartYollari(db, [kod, 'ORN-YOK'], islemler));
    assert.deepEqual([...await yollar(['sayfa.malzemeler'])], [[kod, '/malzemeler?kart=orn-kart-1']]);
    assert.equal((await yollar(['saglik.ayrinti-oku'])).size, 0);
  });

  test('GK-6 sorgu sayısı satır sayısıyla değil kaynak sayısıyla artar', async () => {
    const say = (kopya: number) => o().vt.tx(async (db) => {
      let n = 0;
      const sayan: Db = { ...db, sorgu: (sql, d) => { n += 1; return db.sorgu(sql, d); }, tek: (sql, d) => { n += 1; return db.tek(sql, d); } };
      const satirlar = [...beklenen].flatMap(([belge, x]) => Array.from({ length: kopya }, (_, i) => ({ belge, no: x.no + i })));
      await gidenKayitlari(sayan, satirlar, ISLEMLER);
      return n;
    });
    const [tek, cok] = [await say(1), await say(30)];
    assert.ok(tek > 0);
    assert.equal(cok, tek);
  });
});
