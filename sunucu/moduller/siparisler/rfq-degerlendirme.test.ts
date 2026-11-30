import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { rolunIslemleri } from '../../../araclar/yetki-beklentisi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// Soru Merkezi kararı (3829, A 29.11; genel müdür ve yardımcısı müdür gibi, A 29.11 04:58Z). Test kararın kendisini yazar: beklenen
// matris ve göç bundan saparsa iki ölçüm birden kırmızıya döner.
const KARAR: Readonly<Record<string, readonly ('yaz' | 'degerlendir' | 'karar')[]>> = {
  satis: ['yaz'],
  planlama_proje: ['yaz', 'degerlendir'],
  cam: ['degerlendir'],
  kalite: ['degerlendir'],
  mudur: ['yaz', 'degerlendir', 'karar'],
  genel_mudur: ['yaz', 'degerlendir', 'karar'],
  genel_mudur_yardimcisi: ['yaz', 'degerlendir', 'karar'],
  operator: [],
  muhasebe_finans: [],
  planlama_muduru: [],
};

const TAM_BASLIKLAR = {
  geometri: { durum: 'uygun' }, tezgah: { durum: 'uygun' }, malzeme: { durum: 'risk', not: 'Deneme temin süresi uzun' },
  fason: { durum: 'uygun' }, kalite: { durum: 'uygun' }, takim: { durum: 'uygun' },
};

describe('siparisler satış RFQ ön teknik değerlendirme ve GO / NO-GO (3829 dilim 3; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let sayac = 0;
  let musteriId = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number; islemler: string[] }> {
    const kullaniciAdi = `rfqd-${(sayac += 1)}`;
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
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id, islemler: c.json().kullanici.islemler as string[] };
  }

  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  async function tamam(c: Promise<LightMyRequestResponse>): Promise<RfqAyrintisi> {
    const x = await c;
    assert.equal(x.statusCode, 200, x.body);
    return x.json<RfqAyrintisi>();
  }

  async function rfqAc(cerez = yonetici): Promise<RfqAyrintisi> {
    return tamam(gonder(cerez, '/siparisler/rfq/ekle', {
      musteriRfqNo: 'ORN-MRFQ-1', firmaId: musteriId, konu: 'Deneme değerlendirme',
      kalemler: [{ malzemeNo: null, tanim: 'Deneme parça A', miktar: '10' }, { malzemeNo: null, tanim: 'Deneme parça B', miktar: '5' }],
    }));
  }
  const gonderilmis = async (): Promise<RfqAyrintisi> => {
    const r = await rfqAc();
    return tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeye-gonder`, { surum: r.surum }));
  };
  const degerlendirme = (r: RfqAyrintisi, degisen: Record<string, unknown> = {}): Record<string, unknown> => ({
    basliklar: TAM_BASLIKLAR,
    kalemler: r.kalemler.map((k) => ({ id: k.id, yapilabilirlik: 'yapilabilir' })),
    cevrimDk: '12,5', hazirlikDk: '90', oneri: 'go', acikSorular: 'Deneme: yüzey işareti hangi yüze?',
    surum: r.surum,
    ...degisen,
  });
  const kararBekleyen = async (degisen: Record<string, unknown> = {}): Promise<RfqAyrintisi> => {
    const r = await gonderilmis();
    const d = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, degerlendirme(r, degisen)));
    return tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeyi-bitir`, { surum: d.surum }));
  };

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_rfq_degerlendirme');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    const c = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma RFQ', tur: 'musteri' });
    assert.equal(c.statusCode, 200, c.body);
    musteriId = c.json<{ firma: { id: number } }>().firma.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('akış: taslak → değerlendirmede → karar bekliyor → NO-GO → yeniden değerlendirme; değerlendirme ve karar ayrıntıda döner', async () => {
    const r = await rfqAc();
    const g = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeye-gonder`, { surum: r.surum }));
    assert.equal(g.durum, 'degerlendirmede');
    assert.equal(g.degerlendirme, null);
    // 4001-8 a: gönderilmiş RFQ düzenlenir, ama başka RFQ'nun kalem kimliğiyle değil (ret, hiçbir şey yazılmaz).
    const yanlis = await gonder(yonetici, `/siparisler/rfq/${r.id}/guncelle`, { musteriRfqNo: 'ORN-MRFQ-1', firmaId: musteriId, konu: 'x', kalemler: [{ id: 999_999, tanim: 'x', miktar: '1' }], surum: g.surum });
    assert.equal(yanlis.statusCode, 400, yanlis.body);
    assert.equal((await tamam(oku(yonetici, `/siparisler/rfq/${r.id}`))).surum, g.surum);
    // Var olan ama başka RFQ'ya ait kalem: ret; o kalem de bu RFQ da değişmez.
    const obur = await rfqAc();
    const oKalem = obur.kalemler[0]!;
    const capraz = await gonder(yonetici, `/siparisler/rfq/${r.id}/guncelle`, { musteriRfqNo: 'ORN-MRFQ-1', firmaId: musteriId, konu: 'x', kalemler: [{ id: oKalem.id, tanim: 'Deneme capraz', miktar: '1' }], surum: g.surum });
    assert.equal(capraz.statusCode, 400, capraz.body);
    const oSonra = await tamam(oku(yonetici, `/siparisler/rfq/${obur.id}`));
    assert.deepEqual(oSonra.kalemler.map((k) => [k.id, k.tanim]), obur.kalemler.map((k) => [k.id, k.tanim]));
    assert.equal(oSonra.surum, obur.surum);
    assert.deepEqual((await tamam(oku(yonetici, `/siparisler/rfq/${r.id}`))).kalemler, g.kalemler);

    const d = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, degerlendirme(g)));
    assert.equal(d.surum, g.surum + 1);
    assert.equal(d.degerlendirme?.basliklar.malzeme.durum, 'risk');
    assert.equal(d.degerlendirme?.basliklar.malzeme.not, 'Deneme temin süresi uzun');
    assert.equal(d.degerlendirme?.cevrimDk, '12.50');
    assert.equal(d.degerlendirme?.hazirlikDk, '90.00');
    assert.equal(d.degerlendirme?.oneri, 'go');
    assert.match(d.degerlendirme?.yazan ?? '', /^Deneme rfqd-/);
    assert.deepEqual(d.kalemler.map((k) => [k.id, k.yapilabilirlik]), g.kalemler.map((k) => [k.id, 'yapilabilir']));

    const b = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeyi-bitir`, { surum: d.surum }));
    assert.equal(b.durum, 'karar-bekliyor');

    const nedensiz = await gonder(yonetici, `/siparisler/rfq/${r.id}/karar`, { karar: 'no-go', surum: b.surum });
    assert.equal(nedensiz.statusCode, 400, nedensiz.body);
    assert.match(nedensiz.body, /neden/);
    const diger = await gonder(yonetici, `/siparisler/rfq/${r.id}/karar`, { karar: 'no-go', neden: 'diger', surum: b.surum });
    assert.equal(diger.statusCode, 400, diger.body);
    assert.match(diger.body, /aciklama/);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/karar`, { karar: 'go', neden: 'teknik', surum: b.surum })).statusCode, 400);

    const n = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/karar`, { karar: 'no-go', neden: 'kapasite', surum: b.surum }));
    assert.equal(n.durum, 'no-go');
    assert.deepEqual([n.karar?.karar, n.karar?.neden, n.karar?.aciklama], ['no-go', 'kapasite', null]);
    assert.match(n.karar?.veren ?? '', /^Deneme rfqd-/);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/iptal`, { neden: 'Deneme', surum: n.surum })).statusCode, 422);

    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/yeniden-degerlendir`, { gerekce: ' ', surum: n.surum })).statusCode, 400);
    const y = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/yeniden-degerlendir`, { gerekce: 'Müşteri termini uzattı', surum: n.surum }));
    assert.deepEqual([y.durum, y.karar, y.yenidenGerekcesi], ['degerlendirmede', null, 'Müşteri termini uzattı']);
    assert.equal(y.degerlendirme?.oneri, 'go', 'değerlendirme yeniden açılınca silinmez');

    // Eski NO-GO kararı değişiklik defterinde kalır (KURGU 2).
    const defter = await o().sahip.sorgu<{ alanlar: Record<string, { eski: unknown; yeni: unknown }> }>(
      "SELECT alanlar FROM denetim_degisiklik WHERE tablo = 'siparisler_rfq' AND anahtar = $1 ORDER BY id",
      [JSON.stringify({ id: r.id })],
    );
    const kararSatiri = defter.find((s) => s.alanlar['karar']?.eski === 'no-go');
    assert.ok(kararSatiri, 'NO-GO kararı defterde yok');
    assert.equal(kararSatiri.alanlar['karar_nedeni']?.eski, 'kapasite');
  });

  test('bitirmek eksiksiz değerlendirme ister: eksik başlık, notsuz risk, seçilmemiş kalem ya da öneri 400 ve alanı söyler', async () => {
    const r = await gonderilmis();
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeyi-bitir`, { surum: r.surum })).statusCode, 400, 'hiç yazılmamış');
    const durumlar: [Record<string, unknown>, RegExp][] = [
      [{ basliklar: { ...TAM_BASLIKLAR, takim: { durum: null } } }, /basliklar\.takim\.durum/],
      [{ basliklar: { ...TAM_BASLIKLAR, geometri: { durum: 'engel' } } }, /basliklar\.geometri\.not/],
      [{ kalemler: [] }, /kalemler\.0\.yapilabilirlik/],
      [{ kalemler: r.kalemler.map((k) => ({ id: k.id, yapilabilirlik: 'sartli' })) }, /kalemler\.0\.not/],
      [{ oneri: null }, /oneri/],
    ];
    let surum = r.surum;
    for (const [degisen, alan] of durumlar) {
      // Kalem alanları yerinde kalır: önce hepsi temizlenir ki önceki turun seçimi bu turu doldurmasın.
      const temiz = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, degerlendirme({ ...r, surum }, {
        kalemler: r.kalemler.map((k) => ({ id: k.id, yapilabilirlik: null })),
      })));
      const d = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, degerlendirme({ ...r, surum: temiz.surum }, degisen)));
      const c = await gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeyi-bitir`, { surum: d.surum });
      assert.equal(c.statusCode, 400, `${JSON.stringify(degisen)}: ${c.body}`);
      assert.match(c.body, alan);
      surum = d.surum;
    }
    const son = (await oku(yonetici, `/siparisler/rfq/${r.id}`)).json<RfqAyrintisi>();
    assert.equal(son.durum, 'degerlendirmede');
  });

  test('engel varken GO gerekçe ister; gerekçeyle GO verilir', async () => {
    const r = await kararBekleyen({ basliklar: { ...TAM_BASLIKLAR, fason: { durum: 'engel', not: 'Deneme kaplama yok' } }, oneri: 'no-go' });
    const c = await gonder(yonetici, `/siparisler/rfq/${r.id}/karar`, { karar: 'go', surum: r.surum });
    assert.equal(c.statusCode, 400, c.body);
    assert.match(c.body, /aciklama/);
    const g = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/karar`, { karar: 'go', aciklama: 'Deneme: kaplama müşteride', surum: r.surum }));
    assert.deepEqual([g.durum, g.karar?.karar, g.karar?.aciklama], ['go', 'go', 'Deneme: kaplama müşteride']);
    // Engelsiz GO gerekçesiz verilir.
    const e = await kararBekleyen();
    assert.equal((await tamam(gonder(yonetici, `/siparisler/rfq/${e.id}/karar`, { karar: 'go', surum: e.surum }))).durum, 'go');
  });

  test('bekletme notla aşamayı tutar, devam aynı aşamaya döner; taslak bekletilmez; bekleyen iptal edilince not boşalır, şerit bekletilen aşamada kalır', async () => {
    const r = await gonderilmis();
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/beklet`, { not: ' ', surum: r.surum })).statusCode, 400);
    const b = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/beklet`, { not: 'Müşteriden yeni çizim bekleniyor', surum: r.surum }));
    assert.deepEqual([b.durum, b.oncekiDurum, b.beklemeNotu], ['beklemede', 'degerlendirmede', 'Müşteriden yeni çizim bekleniyor']);
    const d = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/devam-et`, { surum: b.surum }));
    assert.deepEqual([d.durum, d.oncekiDurum, d.beklemeNotu], ['degerlendirmede', null, null]);

    const k = await kararBekleyen();
    const kb = await tamam(gonder(yonetici, `/siparisler/rfq/${k.id}/beklet`, { not: 'Fiyat onayı bekleniyor', surum: k.surum }));
    assert.equal(kb.oncekiDurum, 'karar-bekliyor');
    const i = await tamam(gonder(yonetici, `/siparisler/rfq/${k.id}/iptal`, { neden: 'Müşteri vazgeçti', surum: kb.surum }));
    assert.deepEqual([i.durum, i.oncekiDurum, i.beklemeNotu], ['iptal', 'karar-bekliyor', null]);

    const t = await rfqAc();
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${t.id}/beklet`, { not: 'Deneme', surum: t.surum })).statusCode, 422);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${t.id}/devam-et`, { surum: t.surum })).statusCode, 422);
    const ti = await tamam(gonder(yonetici, `/siparisler/rfq/${t.id}/iptal`, { neden: 'Deneme', surum: t.surum }));
    assert.equal(ti.oncekiDurum, 'taslak');
  });

  test('kalem değerlendirmesi yerinde yazılır: başka RFQ\'nun kalemi ve aynı kalem iki kez 400; eski sürüm 409; RFQ değişmez', async () => {
    const r = await gonderilmis();
    const baska = await gonderilmis();
    const yabanci = await gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, degerlendirme(r, { kalemler: [{ id: baska.kalemler[0]?.id, yapilabilirlik: 'yapilabilir' }] }));
    assert.equal(yabanci.statusCode, 400, yabanci.body);
    const ikiKez = await gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, degerlendirme(r, {
      kalemler: [{ id: r.kalemler[0]?.id, yapilabilirlik: 'yapilabilir' }, { id: r.kalemler[0]?.id, yapilabilirlik: 'yapilamaz' }],
    }));
    assert.equal(ikiKez.statusCode, 400, ikiKez.body);
    assert.match(ikiKez.body, /kalemler\.1\.id/);
    const a = (await oku(yonetici, `/siparisler/rfq/${r.id}`)).json<RfqAyrintisi>();
    assert.deepEqual([a.surum, a.degerlendirme, a.kalemler.map((k) => k.yapilabilirlik)], [r.surum, null, [null, null]]);

    const d = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, degerlendirme(r)));
    assert.deepEqual(d.kalemler.map((k) => k.id), r.kalemler.map((k) => k.id));
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, degerlendirme(r, { oneri: 'no-go' }))).statusCode, 409);
    assert.equal((await oku(yonetici, `/siparisler/rfq/${r.id}`)).json<RfqAyrintisi>().degerlendirme?.oneri, 'go');
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, degerlendirme(r, { cevrimDk: '0' }))).statusCode, 400);
  });

  test('yetki matrisi: her rol kararın verdiği işlemi yapar, vermediğini yapamaz (beklenen matris ve uç birlikte ölçülür)', async () => {
    for (const [rol, beklenen] of Object.entries(KARAR)) {
      const islemler = rolunIslemleri(rol as Parameters<typeof rolunIslemleri>[0]);
      for (const ad of ['yaz', 'degerlendir', 'karar'] as const) {
        assert.equal(islemler.includes(`siparisler.rfq-${ad}`), beklenen.includes(ad), `${rol}: beklenen matris siparisler.rfq-${ad}`);
      }
      const k = await girisYap(rol);
      for (const ad of ['yaz', 'degerlendir', 'karar'] as const) {
        assert.equal(k.islemler.includes(`siparisler.rfq-${ad}`), beklenen.includes(ad), `${rol}: göç siparisler.rfq-${ad}`);
      }
      const okur = k.islemler.includes('siparisler.oku') || beklenen.includes('degerlendir');
      assert.equal((await oku(k.cerez, '/siparisler/rfq')).statusCode, okur ? 200 : 403, `${rol}: liste`);

      const t = await rfqAc();
      const ac = await gonder(k.cerez, '/siparisler/rfq/ekle', { musteriRfqNo: 'ORN-MRFQ-1', firmaId: musteriId, konu: 'Deneme', kalemler: [{ tanim: 'Deneme', miktar: '1' }] });
      assert.equal(ac.statusCode, beklenen.includes('yaz') ? 200 : 403, `${rol}: ekle ${ac.body}`);
      assert.equal((await gonder(k.cerez, `/siparisler/rfq/${t.id}/degerlendirmeye-gonder`, { surum: t.surum })).statusCode, beklenen.includes('yaz') ? 200 : 403, `${rol}: gönder`);

      const d = await gonderilmis();
      assert.equal((await gonder(k.cerez, `/siparisler/rfq/${d.id}/degerlendirme-yaz`, degerlendirme(d))).statusCode, beklenen.includes('degerlendir') ? 200 : 403, `${rol}: değerlendir`);

      const kb = await kararBekleyen();
      assert.equal((await gonder(k.cerez, `/siparisler/rfq/${kb.id}/karar`, { karar: 'go', surum: kb.surum })).statusCode, beklenen.includes('karar') ? 200 : 403, `${rol}: karar`);
    }
  });

  test('göç: karar alanları birlikte; NO-GO nedenli; bekleme yalnız beklemede ve aşamasıyla; GO durumu GO kararı ister', async () => {
    const r = await gonderilmis();
    const s = o().sahip;
    await assert.rejects(s.sorgu("UPDATE siparisler_rfq SET karar = 'go' WHERE id = $1", [r.id]), /siparisler_rfq_karar_butun/);
    await assert.rejects(s.sorgu("UPDATE siparisler_rfq SET karar = 'no-go', karar_veren_id = $2, karar_zamani = now() WHERE id = $1", [r.id, yoneticiId]), /siparisler_rfq_karar_butun/);
    await assert.rejects(s.sorgu("UPDATE siparisler_rfq SET bekleme_notu = 'x' WHERE id = $1", [r.id]), /siparisler_rfq_beklemede_nereden/);
    await assert.rejects(s.sorgu("UPDATE siparisler_rfq SET durum = 'beklemede', bekleme_notu = 'x', onceki_durum = 'go' WHERE id = $1", [r.id]), /siparisler_rfq_beklemede_nereden/);
    await assert.rejects(s.sorgu("UPDATE siparisler_rfq SET durum = 'go' WHERE id = $1", [r.id]), /siparisler_rfq_karar_durumu/);
    await assert.rejects(s.sorgu("UPDATE siparisler_rfq SET karar_aciklamasi = 'x' WHERE id = $1", [r.id]), /siparisler_rfq_karar_butun/);
    await assert.rejects(s.sorgu("UPDATE siparisler_rfq SET karar_nedeni = 'teknik' WHERE id = $1", [r.id]), /siparisler_rfq_karar_butun/);
    await assert.rejects(s.sorgu("UPDATE siparisler_rfq SET durum = 'beklemede', bekleme_notu = 'x' WHERE id = $1", [r.id]), /siparisler_rfq_beklemede_nereden/);
  });

  test('4001-8 a: geçmiş aşama sonradan düzenlenir, aşama değişmez; kalem yerinde güncellenir, değişiklik defterine düşer; teklife dönmüşte düzenlenmez', async () => {
    const k = await kararBekleyen();
    const [a, b] = k.kalemler;
    assert.ok(a && b);
    const govde = (r: RfqAyrintisi, kalemler: unknown[]) => ({ musteriRfqNo: 'ORN-MRFQ-1', firmaId: musteriId, konu: 'Deneme sonradan', kalemler, surum: r.surum });
    // Karar beklerken RFQ bilgisi ve kalemleri: kimlikli kalem yerinde (değerlendirmesi kalır), yeni kalem eklenir, sıra yer değiştirir.
    const g = await tamam(gonder(yonetici, `/siparisler/rfq/${k.id}/guncelle`, govde(k, [
      { id: b.id, tanim: 'Deneme parça B2', miktar: '6' }, { id: a.id, tanim: a.tanim, miktar: a.miktar }, { tanim: 'Deneme parça C', miktar: '1' },
    ])));
    assert.equal(g.durum, 'karar-bekliyor');
    assert.equal(g.konu, 'Deneme sonradan');
    assert.deepEqual(g.kalemler.map((x) => [x.sira, x.tanim, x.yapilabilirlik]), [[1, 'Deneme parça B2', 'yapilabilir'], [2, a.tanim, 'yapilabilir'], [3, 'Deneme parça C', null]]);
    assert.deepEqual(g.kalemler.slice(0, 2).map((x) => x.id), [b.id, a.id]);
    // Gönderilmeyen kalem silinir.
    const s = await tamam(gonder(yonetici, `/siparisler/rfq/${k.id}/guncelle`, govde(g, [{ id: a.id, tanim: a.tanim, miktar: a.miktar }])));
    assert.deepEqual(s.kalemler.map((x) => [x.id, x.sira]), [[a.id, 1]]);
    const defter = await o().sahip.sorgu<{ islem: string; alanlar: Record<string, unknown> }>(
      "SELECT islem, alanlar FROM denetim_degisiklik WHERE tablo = 'siparisler_rfq_kalemi' AND anahtar = $1::jsonb ORDER BY id", [JSON.stringify({ id: b.id })],
    );
    // Önceki satır değerlendirmenin yapılabilirlik yazımıdır; son ikisi bu düzenlemeler.
    assert.deepEqual(defter.slice(-2).map((x) => x.islem), ['guncelle', 'sil']);
    assert.ok('tanim' in (defter.at(-2)?.alanlar ?? {}));
    // Ön teknik karar beklerken ve GO'dan sonra da yazılır; aşama yerinde kalır.
    const d = await tamam(gonder(yonetici, `/siparisler/rfq/${k.id}/degerlendirme-yaz`, degerlendirme(s, { cevrimDk: '15' })));
    assert.deepEqual([d.durum, d.degerlendirme?.cevrimDk], ['karar-bekliyor', '15.00']);
    const go = await tamam(gonder(yonetici, `/siparisler/rfq/${k.id}/karar`, { karar: 'go', surum: d.surum }));
    const d2 = await tamam(gonder(yonetici, `/siparisler/rfq/${k.id}/degerlendirme-yaz`, degerlendirme(go, { hazirlikDk: '60' })));
    assert.deepEqual([d2.durum, d2.karar?.karar, d2.degerlendirme?.hazirlikDk], ['go', 'go', '60.00']);
    // Teklife dönen RFQ'da hiçbir alan düzenlenmez.
    const t = await tamam(gonder(yonetici, `/siparisler/rfq/${k.id}/teklif-hazirla`, { surum: d2.surum }));
    assert.equal(t.durum, 'teklife-dondu');
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${k.id}/guncelle`, govde(t, [{ id: a.id, tanim: a.tanim, miktar: a.miktar }]))).statusCode, 422);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${k.id}/degerlendirme-yaz`, degerlendirme(t))).statusCode, 422);
    // Taslakta değerlendirme hâlâ yazılmaz.
    const taslak = await rfqAc();
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${taslak.id}/degerlendirme-yaz`, degerlendirme(taslak))).statusCode, 422);
  });
});
