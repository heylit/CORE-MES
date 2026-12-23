import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { logodanAlmaOkuyucusu } from '../isler.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { logodanSiparisAl } from '../logodan-alma.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { sahteSatisSiparisiKur } from '../sahte-satis-siparisi.ts';
import type { SahteSatisVerisi } from '../sahte-satis-siparisi.ts';
import { CORE_A_AL_ILETILERI, SATIS_SIPARISI_ILETILERI, logoDegismesi } from './kurallar.ts';
import { SATIS_SIPARISI_TURU } from './satis-siparisi.ts';
import { LOGODAN_OTOMATIK_ALINDI, belgeRozetleri } from '../servis.ts';
import { turuCalistir } from './servis.ts';

// 4422 D2 (SENKRON S2): Logo satış siparişinin otomatik alınması. Köprü 127.0.0.1'deki sahte yardımcıdır; Logo'ya yazma isteği çıkmaz.
// Saat sabittir (turlar SIMDI'den ileri verilir). Veri uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-12-12T09:00:00.000Z');
const ACILMA = new Date('2026-11-01T06:00:00.000Z');
const sonra = (dk: number): Date => new Date(SIMDI.getTime() + dk * 60_000);

const satir = (ref: number, code: string, ek: object = {}) => ({
  logicalRef: ref, lineNo: 1, type: 0, code, unitCode: 'ADET', quantity: 10, shippedQuantity: 0, closed: false, cancelled: false,
  price: 100, total: 1000, vatRate: 20, dueDate: '2026-12-20', dispatches: [], ...ek,
});
const siparis = (ref: number, number: string, lines: object[], ek: object = {}) => ({
  logicalRef: ref, number, date: '2026-11-28', docode: null, customerOrderNo: `ORN-PO-${String(ref)}`, arpCode: 'ORN-C-OS', status: 4, cancelled: false,
  currencyType: 0, rate: 0, grossTotal: 1000, totalDiscounts: 0, totalVat: 200, netTotal: 1000, currencyNet: 0, sourceIndex: 0,
  paymentPlan: null, project: null, modifiedAt: '2026-11-28T10:00:00.000+03:00', lines, ...ek,
});

test('OS-K1 Logo değişme zamanı bölgesiz yerel saate iner; tanınmayan biçim boş kalır', () => {
  assert.equal(logoDegismesi('2026-11-28T10:00:00.000+03:00'), '2026-11-28T10:00:00.000');
  assert.equal(logoDegismesi('2026-11-28T10:00:00.5'), '2026-11-28T10:00:00.500');
  assert.equal(logoDegismesi('2026-11-28T10:00:00'), '2026-11-28T10:00:00.000');
  assert.equal(logoDegismesi('2026-11-28T10:00:00.1234567Z'), '2026-11-28T10:00:00.123');
  assert.equal(logoDegismesi('28.11.2026 10:00'), null);
  assert.equal(logoDegismesi(null), null);
});

interface Ayna { logo_kayit_no: string; durum: string; nedenler: string[]; core_id: number | null; core_no: string | null; satirlar: { eksik: string | null }[] }

describe('4422 D2: Logo satış siparişi otomatik alma, sahte köprüyle (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let veri: SahteSatisVerisi;
  let yoneticiId = 0;
  let acanId = 0;
  let fiyatsizId = 0;
  let kartKodu = '';
  let yoneticiCerezi = '';
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 });
  const tur = (kisiId: number, simdi: Date) => turuCalistir(ortam.vt, istemci(), SATIS_SIPARISI_TURU, kisiId, ACILMA, simdi);
  const yazmalar = (): string[] => kopru.istekler.filter((i) => i.yontem !== 'GET').map((i) => i.yol);
  const ayna = async (ref: number): Promise<Ayna | null> => ortam.sahip.tek<Ayna>(
    "SELECT logo_kayit_no::text, durum, nedenler, core_id, core_no, satirlar FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = $1", [ref]);
  const aynaSayisi = async (): Promise<number> => (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM logo_ayna'))!.n;
  const coreSiparisi = (id: number) => ortam.sahip.tek<{ no: string; durum: string; olusturan: number }>(
    'SELECT no, durum, olusturan_id AS olusturan FROM siparisler_siparis WHERE id = $1', [id]);

  async function kisi(kullaniciAdi: string, islemler: string[]): Promise<number> {
    const rol = await ortam.vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_os_${kullaniciAdi.replace(/-/g, '_')}`]);
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    return ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `ORN Kisi ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol.id);
      await rolAl(db, yoneticiId, id, yoneticiRolu.id);
      return id;
    });
  }

  before(async () => {
    ortam = await testVeritabaniKur('logootomatiksiparis');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'os-yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'os-yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    yoneticiCerezi = String(g.headers['set-cookie']).split(';')[0] ?? '';
    acanId = await kisi('os-acan', ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku']);
    fiyatsizId = await kisi('os-fiyatsiz', ['siparisler.oku', 'siparisler.yaz']);
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('OS-', 0) ON CONFLICT DO NOTHING");
    await sahip.sorgu(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('os-1', 'mamul', 'OS-', 1, 'aktif', $1, $2, $2)`, [JSON.stringify({ id: 'os-1', com: { ad: 'ORN mil', birim: 'adet' } }), yoneticiId]);
    kartKodu = (await sahip.tek<{ stok_kodu: string }>("SELECT stok_kodu FROM malzeme_katalog_karti WHERE kimlik = 'os-1'"))!.stok_kodu;
    const firma = await app.inject({
      method: 'POST', url: '/api/musteri-tedarikci/firmalar/ekle', headers: { cookie: yoneticiCerezi, 'istek-kimligi': randomUUID() },
      payload: { ad: 'ORN alici', tur: 'musteri', logoCariKodu: 'ORN-C-OS' },
    });
    assert.equal(firma.statusCode, 200, firma.body);

    kopru = await sahteKopruAc();
    veri = sahteSatisSiparisiKur(kopru);
    veri.siparisler.push(
      siparis(301, 'ORN-OS-1', [satir(3011, kartKodu, { shippedQuantity: 4 })]),
      siparis(302, 'ORN-OS-2', [satir(3021, kartKodu)], { status: 1 }),
      siparis(303, 'ORN-OS-3', [satir(3031, kartKodu)], { arpCode: 'ORN-C-YOK' }),
      siparis(304, 'ORN-OS-4', [satir(3041, kartKodu), satir(3042, 'ORN-YOK-9')]),
      siparis(305, 'ORN-OS-5', [satir(3051, kartKodu)]),
      siparis(299, 'ORN-OS-0', [satir(2991, kartKodu)], { date: '2026-10-30' }),
    );
    // Elle alma (4174) kendi okuma ayarlarını ister; otomatik alma yalnız ana bağlantıya ve kendi anahtarına bakar (sürücü testi OA-5).
    for (const anahtar of ['logo.baglanti', 'logo.belge-aramasi', 'logo.satis-siparisi-okumasi']) {
      const c = await app.inject({
        method: 'POST', url: `/api/ayarlar/${anahtar}/degistir`, headers: { cookie: yoneticiCerezi, 'istek-kimligi': randomUUID() }, payload: { deger: true },
      });
      assert.equal(c.statusCode, 200, c.body);
    }
    // Elle alınmış sipariş (4174 akışı): CORE'a bağlıdır, otomatik alma onu almaz (aynada "bagli", 4428).
    const yonetici: Kullanici = { id: yoneticiId, ad: 'ORN Yonetici', islemler: [...ISLEMLER] };
    await ortam.vt.tx((db) => logodanSiparisAl(db, yonetici, 'ORN-OS-5', false, SIMDI, () => undefined, logodanAlmaOkuyucusu(istemci())));
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('OS-1 ilk tur: eşleşen sipariş anahtarı açan adına taslak açılır ve elle bağı yazılır; eksikli olanlar CORE numarasıyla bekler (4763)', async () => {
    await tur(acanId, SIMDI);
    const a1 = await ayna(301);
    assert.equal(a1?.durum, 'alindi', JSON.stringify(a1));
    assert.ok(a1.core_id !== null && a1.core_no !== null);
    const c = await coreSiparisi(a1.core_id);
    assert.equal(c?.durum, 'taslak', 'hep taslak (Madde 1 b)');
    assert.equal(c?.olusturan, acanId, 'anahtarı açan kişi adına');
    const miktarlar = await ortam.sahip.sorgu<{ miktar: string }>('SELECT miktar FROM siparisler_siparis_satiri WHERE siparis_id = $1', [a1.core_id]);
    assert.deepEqual(miktarlar.map((x) => Number(x.miktar)), [6], 'otomatik almada da Logo\'da sevk edilen düşülür (4464 a)');
    const bag = await ortam.sahip.tek<{ logo_kayit_no: string; logodan_alindi: boolean }>(
      'SELECT logo_kayit_no, logodan_alindi FROM siparisler_logo_gonderim WHERE siparis_id = $1', [a1.core_id]);
    assert.deepEqual(bag, { logo_kayit_no: '301', logodan_alindi: true }, 'Logo kaydına bağlı; CORE geri göndermez');
    const iz = await ortam.sahip.tek<{ kisi_id: number; govde: { kaynak: string; siparisId: number; durum: string } }>(
      "SELECT kisi_id, govde FROM denetim_kaydi WHERE yol = '/is/logo-senkron' AND govde->>'siparisId' = $1", [String(a1.core_id)]);
    assert.deepEqual([iz?.kisi_id, iz?.govde.kaynak, iz?.govde.durum], [acanId, 'Logo otomatik alma', 'taslak'], 'denetimde kaynak ve kimin adına');
    const elleAlinan = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM siparisler_siparis WHERE musteri_siparis_no = 'ORN-PO-305'"))!.id;
    const rozet = await ortam.vt.tx((db) => belgeRozetleri(db, 'satis-siparisi', [a1.core_id!, elleAlinan], SIMDI));
    assert.deepEqual(rozet.durumlar.map((d) => [d.id, d.durum, d.neden]).sort(),
      [[a1.core_id, 'logoda', LOGODAN_OTOMATIK_ALINDI], [elleAlinan, 'logoda', null]].sort(), 'liste rozeti otomatik alınanı elle alınandan ayırır');

    const a2 = await ayna(302);
    assert.equal(a2?.durum, 'salt');
    assert.deepEqual(a2.nedenler, [SATIS_SIPARISI_ILETILERI.oneri]);
    const a3 = await ayna(303);
    assert.equal(a3?.durum, 'salt');
    assert.ok(a3.nedenler.length > 0 && a3.core_id === null, 'firması CORE\'da olmayan sipariş açılmaz');
    const a4 = await ayna(304);
    assert.equal(a4?.durum, 'alindi', 'tam satırıyla açılır, eksik satır aynada bekler (4763)');
    assert.deepEqual(a4.satirlar.map((k) => k.eksik === null), [true, false], 'kartı olmayan kalemin eksiği ayna kaleminde');
  });

  test('OS-2 elle alınmış (CORE\'a bağlı) sipariş aynada "bagli" (içeriği okunmaz); anahtardan önceki tarihli sipariş başlıkla "CORE\'a al" bekler (4515)', async () => {
    const a = await ayna(305);
    assert.equal(a?.durum, 'bagli', JSON.stringify(a));
    assert.ok(a.core_id !== null && a.core_no !== null && a.satirlar.length === 0);
    const g = await ayna(299);
    assert.deepEqual([g?.durum, g?.nedenler, g?.satirlar, g?.core_id], ['salt', [CORE_A_AL_ILETILERI.gecmis], [], null], 'kendiliğinden açılmaz, içeriği okunmaz');
    assert.equal(await aynaSayisi(), 6);
  });

  test('OS-3 öneri sipariş Logo\'da sevk edilebilir yapılınca 30 dk sonraki turda içeriği yeniden okunur ve alınır', async () => {
    veri.siparisler.find((o) => o['logicalRef'] === 302)!['status'] = 4;
    await tur(acanId, sonra(10));
    assert.equal((await ayna(302))?.durum, 'salt', '30 dk dolmadan denenmez');
    await tur(acanId, sonra(31));
    const a = await ayna(302);
    assert.equal(a?.durum, 'alindi', JSON.stringify(a));
    assert.equal((await coreSiparisi(a.core_id!))?.durum, 'taslak');
  });

  test('OS-4 çift sayım şüphesi "bekliyor": Logo belge no (boşluklu, küçük harf) CORE\'daki bir siparişin numarası; firmaya sonucu bilinmeyen gönderim', async () => {
    const coreNo = (await ayna(301))!.core_no!;
    veri.siparisler.push(siparis(306, 'ORN-OS-6', [satir(3061, kartKodu)], { docode: ` ${coreNo.toLowerCase()} ` }));
    await tur(acanId, sonra(40));
    const a6 = await ayna(306);
    assert.equal(a6?.durum, 'bekliyor');
    assert.deepEqual(a6.nedenler, [SATIS_SIPARISI_ILETILERI.numaraCoreda]);

    // Aynı firmaya CORE'dan giden ve sonucu bilinmeyen sipariş: Logo'da açılmış olabilir, otomatik alma beklemeye geçer.
    // Durum, alınmış siparişin giden satırı "belirsiz"e çevrilerek kurulur (CORE'dan gönderimi bu testin konusu değil).
    const sira = await ortam.sahip.tek<{ id: number }>(
      'SELECT g.id FROM siparisler_logo_gonderim g WHERE g.siparis_id = $1', [(await ayna(301))!.core_id]);
    await ortam.sahip.sorgu(
      `INSERT INTO logo_giden (belge_turu, belge_no, islem, son_deneme, son_sonuc, son_hata, logo_kayit_no)
       VALUES ('siparisler-siparisi', $1, 'gonder', $2, 'belirsiz', 'ORN zaman aşımı', NULL)
       ON CONFLICT (belge_turu, belge_no, islem) DO UPDATE SET son_deneme = EXCLUDED.son_deneme, son_sonuc = 'belirsiz', son_hata = EXCLUDED.son_hata,
         logo_kayit_no = NULL, niyet_zamani = NULL, elle_baglandi = NULL, elle_baglayan = NULL`, [sira!.id, SIMDI]);
    veri.siparisler.push(siparis(307, 'ORN-OS-7', [satir(3071, kartKodu)]));
    await tur(acanId, sonra(45));
    const a7 = await ayna(307);
    assert.equal(a7?.durum, 'bekliyor');
    assert.deepEqual(a7.nedenler, [SATIS_SIPARISI_ILETILERI.bilinmeyenGonderim]);
    await ortam.sahip.sorgu("DELETE FROM logo_giden WHERE belge_turu = 'siparisler-siparisi' AND belge_no = $1 AND son_sonuc = 'belirsiz'", [sira!.id]);
  });

  test('OS-5 anahtarı açan kişinin fiyat görme yetkisi yoksa sipariş açılmaz; satır "hata" ve nedeni yazar', async () => {
    veri.siparisler.push(siparis(308, 'ORN-OS-8', [satir(3081, kartKodu)]));
    await tur(fiyatsizId, sonra(50));
    const a = await ayna(308);
    assert.equal(a?.durum, 'hata');
    assert.ok(a.nedenler.some((n) => n.includes(SATIS_SIPARISI_ILETILERI.yetkisiz)), JSON.stringify(a.nedenler));
    assert.equal(a.core_id, null);
    assert.equal((await ortam.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM siparisler_siparis WHERE musteri_siparis_no = 'ORN-PO-308'"))!.n, 0);
  });

  test('OS-6 Logo\'ya hiçbir yazma isteği gitmez; imleç en büyük kayıt numarasında, hatasız', async () => {
    assert.deepEqual(yazmalar(), []);
    const imlec = await ortam.sahip.tek<{ son_ref: string; son_hata: string | null }>("SELECT son_ref::text, son_hata FROM logo_ayna_imlec WHERE tur = 'satis-siparisi'");
    assert.deepEqual(imlec, { son_ref: '308', son_hata: null });
  });
});
