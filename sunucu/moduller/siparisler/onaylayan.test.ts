import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { KayitIzi, KayitOnayi } from '#paylasilan/kayit-izi.ts';
import { birlesikSiparisSorgusu, birlesikTeklifSorgusu } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import type { SiparisAyrintisi, TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { birlesikSiparisListesi } from './servis.ts';
import { birlesikTeklifListesi } from './teklif-servis.ts';
import { kaydir } from './test-tarihi.ts';

const PAROLA = 'dogru-parola-1';
interface Satir { id: number; no: string; durum: string; iz: KayitIzi; onaylar: KayitOnayi[] }
interface Giris { cerez: string; kisi: Kullanici }

// 5047: ad, Durum sütunuyla çelişmez; onay bekleyen, taslak ve reddedilen kayıtta onaylayan yoktur.
describe('siparisler: listelerde açan, düzenleyen ve onaylayan (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let acan: Giris;
  let birinci: Giris;
  let ikinci: Giris;
  let firmaId = 0;
  let malzemeNo = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function girisYap(ad: string, kullaniciAdi: string): Promise<Giris> {
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad, kullaniciAdi, parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', kisi: { id, ad, islemler: ['siparisler.oku', 'siparisler.fiyat-oku'] } };
  }
  const gonder = (kim: Giris, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: kim.cerez, 'istek-kimligi': randomUUID() } });
  async function tamam<T>(c: Promise<LightMyRequestResponse>): Promise<T> {
    const x = await c;
    assert.equal(x.statusCode, 200, x.body);
    return x.json<T>();
  }
  const satirlar = async (yol: string): Promise<Satir[]> =>
    (await tamam<{ satirlar: Satir[] }>(app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: acan.cerez } }))).satirlar;
  const satir = async (yol: string, id: number): Promise<Satir> => (await satirlar(`${yol}${yol.includes('?') ? '&' : '?'}sayfaBoyu=200`)).find((s) => s.id === id)!;
  const adlari = (s: Satir) => s.onaylar.map((x) => x.ad);

  const siparisAc = () => tamam<SiparisAyrintisi>(gonder(acan, '/siparisler/ekle', {
    firmaId, musteriSiparisNo: null, siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-15'), kdvOrani: '20', odemeKosulu: null, aciklama: null,
    satirlar: [{ malzemeNo, miktar: '10', birimFiyat: '12.5', termin: null, aciklama: null }],
  }));
  const siparisKomutu = (kim: Giris, s: SiparisAyrintisi, komut: string, ek: Record<string, unknown> = {}) =>
    tamam<SiparisAyrintisi>(gonder(kim, `/siparisler/${String(s.id)}/${komut}`, { surum: s.surum, ...ek }));
  const teklifAc = () => tamam<TeklifAyrintisi>(gonder(acan, '/siparisler/teklifler/ekle', {
    firmaId, baslik: 'Deneme onaylayan', paraBirimi: 'TRY', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: null, tanim: 'ORN parça', miktar: '1' }],
  }));
  const teklifKomutu = (kim: Giris, t: TeklifAyrintisi, komut: string, ek: Record<string, unknown> = {}) =>
    tamam<TeklifAyrintisi>(gonder(kim, `/siparisler/teklifler/${String(t.id)}/${komut}`, { surum: t.surum, ...ek }));
  const surumVer = (t: TeklifAyrintisi, birimFiyat: string) => teklifKomutu(acan, t, 'surum-ver', { fiyatlar: [{ satirId: t.satirlar[0]?.id, birimFiyat }], iskontoOrani: '0' });
  const terminTaslagi = (teklifId: number, surumNo: number) => o().sahip.sorgu(
    `INSERT INTO siparisler_teklif_plan_taslagi (teklif_id, surum_id, tur, durum, gecerlilik, kar_orani, kalemler, kayanlar, kilitler, onay_gerekli, olusturan_id)
     SELECT $1, v.id, 'satis', 'onay-bekliyor', current_date + 30, 0, '[]', '[]', '[]', true, $3 FROM siparisler_teklif_surumu v WHERE v.teklif_id = $1 AND v.surum_no = $2`, [teklifId, surumNo, acan.kisi.id]);

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_onaylayan');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    acan = await girisYap('ORN Mine Açan', 'onaylayan-acan');
    // Ada göre: ORN Berk İkinci, ORN Zeki Birinci.
    birinci = await girisYap('ORN Zeki Birinci', 'onaylayan-birinci');
    ikinci = await girisYap('ORN Berk İkinci', 'onaylayan-ikinci');
    firmaId = (await tamam<{ firma: { id: number } }>(gonder(acan, '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Müşteri', tur: 'musteri' }))).firma.id;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-ONAY-', 0) ON CONFLICT (onek) DO NOTHING");
    malzemeNo = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-onay-1', 'mamul', 'ORN-ONAY-', 1, 'aktif', '{"id":"orn-onay-1","com":{"ad":"ORN Mamul"}}', $1, $1) RETURNING no`, [acan.kisi.id]))!.no;
    await tamam(gonder(acan, '/ayarlar/siparisler.teklif-onay-siniri/degistir', { deger: 500 }));
    await tamam(gonder(acan, '/ayarlar/siparisler.teklif-onay-siniri-para-birimi/degistir', { deger: 'TRY' }));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('sipariş: taslakta onaylayan yok; onayda var, geri alınca kalkar, başkası onaylayınca o görünür; kapanan ve iptal edilen siparişte durur', async () => {
    let s = await siparisAc();
    const listede = async (id: number) => { const x = await satir('/siparisler/birlesik', id); return [x.durum, ...adlari(x)]; };
    assert.deepEqual(await listede(s.id), ['taslak']);
    assert.equal(s.onaylayan, null);
    s = await siparisKomutu(birinci, s, 'onayla');
    assert.equal(s.onaylayan, 'ORN Zeki Birinci');
    assert.deepEqual(await listede(s.id), ['onayli', 'ORN Zeki Birinci']);
    s = await siparisKomutu(birinci, s, 'onay-geri-al', { neden: 'Deneme' });
    assert.equal(s.onaylayan, null);
    assert.deepEqual(await listede(s.id), ['taslak']);
    s = await siparisKomutu(ikinci, s, 'onayla');
    const x = await satir('/siparisler/birlesik', s.id);
    assert.deepEqual(x.onaylar, [{ ad: 'ORN Berk İkinci', zaman: s.onayZamani, vekaleten: null, ne: null }]);
    assert.deepEqual([x.iz.acan.ad, x.iz.duzenleyen?.ad], ['ORN Mine Açan', 'ORN Berk İkinci']);
    await siparisKomutu(acan, s, 'iptal', { neden: 'Deneme' });
    assert.deepEqual(await listede(s.id), ['iptal', 'ORN Berk İkinci']);
    const kapanan = await siparisKomutu(birinci, await siparisAc(), 'onayla');
    await o().sahip.sorgu("UPDATE siparisler_siparis SET durum = 'kapandi' WHERE id = $1", [kapanan.id]);
    assert.deepEqual(await listede(kapanan.id), ['kapandi', 'ORN Zeki Birinci']);
  });

  test('teklif: onay bekleyende yok; onaylananda var; yeni sürüm onay bekleyince önceki sürümün onayı görünmez; reddedilende yok', async () => {
    const listede = async (id: number) => { const x = await satir('/siparisler/teklifler/birlesik', id); return [x.durum, ...adlari(x)]; };
    let t = await teklifAc();
    assert.deepEqual(await listede(t.id), ['yeni']);
    t = await surumVer(t, '900');
    assert.deepEqual(await listede(t.id), ['onay-bekliyor']);
    t = await teklifKomutu(birinci, t, 'iskonto-onayla');
    assert.deepEqual(await listede(t.id), ['verildi', 'ORN Zeki Birinci']);
    t = await surumVer(t, '950');
    assert.deepEqual(await listede(t.id), ['onay-bekliyor']);
    t = await teklifKomutu(ikinci, t, 'iskonto-onayla');
    assert.deepEqual(await listede(t.id), ['verildi', 'ORN Berk İkinci']);
    await teklifKomutu(acan, t, 'reddet', { not: 'Deneme' });
    assert.deepEqual(await listede(t.id), ['red']);
  });

  test('teklif: onay istemeyen teklifte ad yok; tutar ve termin onayı birlikteyse ikisi yeniden eskiye gelir', async () => {
    const onaysiz = await surumVer(await teklifAc(), '400');
    assert.deepEqual([onaysiz.durum, (await satir('/siparisler/teklifler/birlesik', onaysiz.id)).onaylar], ['verildi', []]);
    let t = await surumVer(await teklifAc(), '900');
    await terminTaslagi(t.id, 1);
    t = await teklifKomutu(birinci, t, 'iskonto-onayla');
    assert.deepEqual([t.durum, (await satir('/siparisler/teklifler/birlesik', t.id)).onaylar], ['onay-bekliyor', []]);
    t = await teklifKomutu(ikinci, t, 'termin-onayla');
    const x = await satir('/siparisler/teklifler/birlesik', t.id);
    assert.deepEqual(x.onaylar.map((y) => [y.ad, y.ne]), [['ORN Berk İkinci', 'Termin onayı'], ['ORN Zeki Birinci', 'İskonto onayı']]);
    assert.deepEqual(Object.keys(x.onaylar[0]!).sort(), ['ad', 'ne', 'vekaleten', 'zaman'], 'gerekçe, tutar ve not gitmez');
    // Yeni sürümde yalnız iskonto onayı verilir; önceki sürümün termin onayı sayılmaz.
    t = await teklifKomutu(birinci, await surumVer(t, '900'), 'iskonto-onayla');
    assert.deepEqual([t.durum, (await satir('/siparisler/teklifler/birlesik', t.id)).onaylar.map((y) => [y.ad, y.ne])], ['verildi', [['ORN Zeki Birinci', 'İskonto onayı']]]);
  });

  const onayliSiparis = async (kim: Giris) => { await siparisKomutu(kim, await siparisAc(), 'onayla'); };
  const onayliTeklif = async (kim: Giris) => { await teklifKomutu(kim, await surumVer(await teklifAc(), '900'), 'iskonto-onayla'); };
  const ikiOnayliTeklif = async (once: Giris, sonra: Giris) => {
    const t = await surumVer(await teklifAc(), '900');
    await terminTaslagi(t.id, 1);
    await teklifKomutu(sonra, await teklifKomutu(once, t, 'iskonto-onayla'), 'termin-onayla');
  };
  for (const [ad, yol, ac, onaylat] of [
    ['sipariş', '/siparisler/birlesik', siparisAc, onayliSiparis], ['teklif', '/siparisler/teklifler/birlesik', teklifAc, onayliTeklif],
  ] as const) {
    test(`${ad}: onaylayana göre sıralama hücredeki adla, bütün listede; onaylayanı olmayan iki yönde de sonda`, async () => {
      const sirali = async (yon: string): Promise<(string | null)[]> => {
        const adlar: (string | null)[] = [];
        const sayfaSayisi = Math.ceil((await satirlar(`${yol}?sayfaBoyu=200`)).length / 2);
        for (let sayfa = 1; sayfa <= sayfaSayisi; sayfa += 1) {
          adlar.push(...(await satirlar(`${yol}?sirala=onaylayan&yon=${yon}&sayfaBoyu=2&sayfa=${String(sayfa)}`)).map((x) => x.onaylar[0]?.ad ?? null));
        }
        return adlar;
      };
      await ac();
      for (const kim of [birinci, ikinci]) await onaylat(kim);
      // İki onaylı teklif son onaylayanın adıyla sıralanır; iki sırada da açılır ki kayıt sırası sonucu örtmesin.
      if (ad === 'teklif') { await ikiOnayliTeklif(birinci, ikinci); await ikiOnayliTeklif(ikinci, birinci); await onaylat(birinci); await onaylat(ikinci); }
      const artan = await sirali('artan');
      const dolu = artan.filter((x) => x !== null);
      assert.ok(new Set(dolu).size === 2 && dolu.length < artan.length, 'iki kişi ve en az bir boş kayıt var');
      assert.deepEqual(artan, [...dolu.toSorted((a, b) => a.localeCompare(b, 'tr')), ...artan.filter((x) => x === null)]);
      const azalan = await sirali('azalan');
      assert.deepEqual(azalan.filter((x) => x !== null), dolu.toReversed());
      assert.equal(azalan.at(-1), null);
    });
  }

  test('sorgu sayısı satır sayısıyla artmaz', async () => {
    const sayarak = async (is: (db: Db) => Promise<unknown>): Promise<number> => {
      let n = 0;
      await is({ sorgu: (sql, p) => { n += 1; return o().vt.sorgu(sql, p); }, tek: (sql, p) => { n += 1; return o().vt.tek(sql, p); } });
      return n;
    };
    for (let i = 0; i < 4; i += 1) {
      await onayliSiparis(birinci);
      await onayliTeklif(ikinci);
    }
    const siparis = (boyut: number) => sayarak((db) => birlesikSiparisListesi(db, birlesikSiparisSorgusu.parse({ sirala: 'onaylayan', sayfaBoyu: String(boyut) }), true, acan.kisi));
    const teklif = (boyut: number) => sayarak((db) => birlesikTeklifListesi(db, birlesikTeklifSorgusu.parse({ sirala: 'onaylayan', sayfaBoyu: String(boyut) }), true, acan.kisi));
    assert.equal(await siparis(6), await siparis(1));
    assert.equal(await teklif(6), await teklif(1));
  });
});
