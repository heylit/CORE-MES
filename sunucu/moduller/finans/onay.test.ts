import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yineDeKaydet } from '../../test-ortak.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Belge, OnayTalebi, Odeme } from '#paylasilan/sozlesme/finans.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { onayKarari } from '../../test-ortak.ts';

// Firmalar, hesaplar ve tutarlar uydurmadır.
const PAROLA = 'dogru-parola-1';
const TARIH = '2026-11-10';
interface Cevap<T = unknown> { durum: number; govde: T }
interface AyarCevabi { ayar: { esikOdeme: string | null; esikIptal: string | null; esikEsitleme: string | null; surum: number } }

describe('finans ikinci kişi onayı (3673, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerez.get(kim) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const yaz = <T = unknown>(yol: string, govde: unknown, kim = 'muhasebe') => istek<T>(kim, 'POST', yol, govde);
  const oku = <T = unknown>(yol: string, kim = 'muhasebe') => istek<T>(kim, 'GET', yol);
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, `${c.durum} ${JSON.stringify(c.govde)}`); return c.govde; };
  const ileti = (c: Cevap): string => String((c.govde as { ileti?: string }).ileti ?? JSON.stringify(c.govde));

  let sayac = 0;
  async function firma(): Promise<number> {
    return tamam(await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: `Deneme Firma ${(sayac += 1)}`, tur: 'ikisi' })).firma.id;
  }
  async function hesap(): Promise<number> {
    return tamam(await yaz<{ hesap: { id: number } }>('/finans/hesaplar/ekle', { ad: `Deneme Hesap ${(sayac += 1)}`, tur: 'banka', paraBirimi: 'TRY', acilisBakiyesi: 1000000, acilisTarihi: '2026-01-01' })).hesap.id;
  }
  const odemeGovdesi = (firmaId: number, hesapId: number, tutar: number) => ({ yon: 'gider', firmaId, tarih: TARIH, yontem: 'banka', hesapId, tutar, dagitimlar: [] });
  const esikleriYaz = async (esikOdeme: string | null, esikIptal: string | null, esikEsitleme: string | null, kim = 'yonetici') => {
    const { ayar } = tamam(await oku<AyarCevabi>('/finans/onay-ayari', 'yonetici'));
    return yaz<AyarCevabi>('/finans/onay-ayari', { surum: ayar.surum, esikOdeme, esikIptal, esikEsitleme }, kim);
  };
  const talepAc = (tur: string, hedef: string, govde: unknown, kim = 'muhasebe') => yaz<{ talep: OnayTalebi }>('/finans/onay-talepleri/ac', { tur, hedef, govde, gerekce: 'Tedarikçi ödemesi' }, kim);
  const onayla = (t: OnayTalebi, kim = 'onayci') => yaz<{ talep: OnayTalebi }>(`/finans/onay-talepleri/${t.id}/onayla`, { surum: t.surum }, kim);
  const durumuOku = async (id: number): Promise<string | undefined> => (await vt().tek<{ durum: string }>('SELECT durum FROM finans_onay WHERE id = $1', [id]))?.durum;
  const kisitAdi = async (sql: string, p: unknown[]): Promise<string | null> => {
    try { await vt().sorgu(sql, p); return null; } catch (h) { return (h as { constraint?: string }).constraint ?? String((h as Error).message); }
  };

  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${kullaniciAdi}`]);
    const yr = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yr) throw new Error('rol');
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, i]);
    await vt().tx(async (db) => { const k = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }); await rolAta(db, yoneticiId, k, rol.id); await rolAl(db, yoneticiId, k, yr.id); });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    ortam = await testVeritabaniKur('finans_onay');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez.set('yonetici', String(c.headers['set-cookie']).split(';')[0] ?? '');
    const firmaIslemleri = ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz'];
    await girisliKisi('muhasebe', ['sayfa.finans', 'finans.oku', 'finans.yaz', 'finans.iptal', 'finans.hesap-yonet', ...firmaIslemleri]);
    await girisliKisi('cekci', ['sayfa.finans', 'finans.oku', 'finans.yaz', 'finans.cek-yonet', ...firmaIslemleri]);
    await girisliKisi('onayci', ['sayfa.finans', 'finans.oku', 'finans.onay']);
    await girisliKisi('okuyan', ['sayfa.finans', 'finans.oku']);
    await girisliKisi('ayarci', ['sayfa.finans', 'finans.oku', 'finans.ayar']);
  });
  after(async () => { await ortam?.kaldir(); });

  test('ON-01: ayar boşken hiçbir işlem onay istemez; eşiği yalnız yönetici (finans.onay-ayar) yazar, sürümle', async () => {
    const f = await firma(); const h = await hesap();
    assert.deepEqual(tamam(await oku<AyarCevabi>('/finans/onay-ayari', 'okuyan')).ayar.esikOdeme, null);
    tamam(await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, 999999)));
    assert.equal((await yaz('/finans/onay-ayari', { surum: 1, esikOdeme: '1000', esikIptal: null, esikEsitleme: null }, 'muhasebe')).durum, 403);
    assert.equal((await yaz('/finans/onay-ayari', { surum: 1, esikOdeme: '1000', esikIptal: null, esikEsitleme: null }, 'ayarci')).durum, 403, 'finans.ayar tek başına eşik yazdırmaz');
    assert.equal((await yaz('/finans/onay-ayari', { surum: 1, esikOdeme: '0', esikIptal: null, esikEsitleme: null }, 'yonetici')).durum, 400, 'sıfır eşik olmaz');
    const a = tamam(await esikleriYaz('1000', '5000', '400')).ayar;
    assert.deepEqual([a.esikOdeme, a.esikIptal, a.esikEsitleme, a.surum], ['1000.00', '5000.00', '400.00', 2]);
    assert.equal((await yaz('/finans/onay-ayari', { surum: 1, esikOdeme: '1', esikIptal: null, esikEsitleme: null }, 'yonetici')).durum, 409, 'eski sürüm reddedilir');
  });

  test('ON-02: ödeme eşiğin altında onaysız geçer, eşikte (>=) onay ister; onay başka tutarda, başkasında ve ikinci kez kullanılamaz', async () => {
    const f = await firma(); const h = await hesap();
    tamam(await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, 999.99)));
    const c = await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, 1000));
    assert.equal(c.durum, 400);
    assert.match(ileti(c), /ikinci kişinin onayını/);
    // 3971: ekran talebi bu ayrıntıyla açar.
    assert.deepEqual((c.govde as { ayrinti?: unknown }).ayrinti, { onay: { tur: 'odeme', hedef: 'odeme:ekle', ayniGun: { onceTl: '999.99', toplamTl: '1999.99' } } });
    assert.equal((await talepAc('odeme', 'odeme:ekle', odemeGovdesi(await firma(), h, 999.99))).durum, 400, 'eşik altı tutar için talep açılmaz');
    const t = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 1000))).talep;
    assert.deepEqual([t.durum, t.tutarTl, t.talepEdenAdi], ['bekliyor', '1000.00', 'Deneme muhasebe']);
    // N1: ikinci kişi kime, hangi hesaptan, hangi tarihte ve belge para biriminde ne kadar ödendiğini görür.
    assert.match(t.ayrinti.firma ?? '', /^Deneme Firma \d+$/);
    assert.match(t.ayrinti.hesap ?? '', /^Deneme Hesap \d+$/);
    assert.deepEqual([t.ayrinti.tarih, t.ayrinti.tutar], [TARIH, '1000.00 TRY']);
    assert.equal((await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(f, h, 1000), onayId: t.id })).durum, 400, 'bekleyen onayla yazılmaz');
    const onayli = tamam(await onayla(t)).talep;
    assert.equal(onayli.durum, 'onaylandi');
    assert.equal(onayli.kararVerenAdi, 'Deneme onayci');
    assert.match(ileti(await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(f, h, 1001), onayId: t.id })), /bu komut için verilmemiş/);
    assert.equal((await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(f, h, 1000), onayId: t.id }, 'yonetici')).durum, 400, 'başkasının onayı kullanılamaz');
    const o = tamam(await yaz<{ odeme: Odeme }>('/finans/odemeler/ekle', { ...odemeGovdesi(f, h, 1000), onayId: t.id })).odeme;
    assert.equal(o.tutar, '1000.00');
    assert.equal(await durumuOku(t.id), 'kullanildi');
    assert.match(ileti(await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(f, h, 1000), onayId: t.id })), /bir kez kullanıldı/);
  });

  test('ON-03: talep eden kendi talebini onaylayamaz (sunucu ve veritabanı), karar finans.onay ister, red gerekçelidir ve reddedilen kullanılamaz', async () => {
    const f = await firma(); const h = await hesap();
    const t = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 2000))).talep;
    assert.equal((await onayla(t, 'muhasebe')).durum, 403, 'finans.onay olmayan karar veremez');
    const kendi = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 2500), 'yonetici')).talep;
    const c = await onayla(kendi, 'yonetici');
    assert.equal(c.durum, 400);
    assert.match(ileti(c), /ikinci bir kişi/);
    assert.equal(await kisitAdi('UPDATE finans_onay SET durum = $2, karar_veren_id = talep_eden_id, karar_zamani = now() WHERE id = $1', [kendi.id, 'onaylandi']), 'finans_onay_ikinci_kisi');
    const r = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 3000))).talep;
    assert.equal((await yaz(`/finans/onay-talepleri/${r.id}/reddet`, { surum: r.surum }, 'onayci')).durum, 400, 'red gerekçesiz olmaz');
    const red = tamam(await yaz<{ talep: OnayTalebi }>(`/finans/onay-talepleri/${r.id}/reddet`, { surum: r.surum, not: 'Tutar yanlış' }, 'onayci')).talep;
    assert.deepEqual([red.durum, red.kararNotu], ['reddedildi', 'Tutar yanlış']);
    assert.match(ileti(await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(f, h, 3000), onayId: r.id })), /reddedildi/);
    assert.equal((await onayla(red)).durum, 422, 'karara bağlanmış talep yeniden karara bağlanmaz');
  });

  test('ON-04: talep eden vazgeçebilir; başkası vazgeçemez; vazgeçilen kullanılamaz; aynı komut için ikinci açık talep olmaz', async () => {
    const f = await firma(); const h = await hesap();
    const govde = odemeGovdesi(f, h, 4000);
    const t = tamam(await talepAc('odeme', 'odeme:ekle', govde)).talep;
    assert.equal((await talepAc('odeme', 'odeme:ekle', govde)).durum, 409, 'aynı komut için açık talep zaten var');
    assert.equal((await yaz(`/finans/onay-talepleri/${t.id}/vazgec`, { surum: t.surum }, 'yonetici')).durum, 400);
    const v = tamam(await yaz<{ talep: OnayTalebi }>(`/finans/onay-talepleri/${t.id}/vazgec`, { surum: t.surum })).talep;
    assert.equal(v.durum, 'vazgecildi');
    assert.match(ileti(await yaz('/finans/odemeler/ekle', { ...govde, onayId: t.id })), /vazgeçilmiş/);
    assert.equal((await talepAc('odeme', 'odeme:ekle', govde)).durum, 200, 'vazgeçilince yeni talep açılabilir');
  });

  test('ON-05: iptal eşiği belge, ödeme ve virman iptalinde ayrıdır; onaylı iptal bir kez geçer', async () => {
    const f = await firma(); const h = await hesap();
    const b = tamam(await yaz<{ belge: Belge }>('/finans/belgeler/ekle', { yon: 'gider', kategori: 'mal_alimi', firmaId: f, belgeTarihi: TARIH, vade: '2026-12-31', tutar: 6000, kdvOrani: 0 })).belge;
    const kucuk = tamam(await yaz<{ belge: Belge }>('/finans/belgeler/ekle', { yon: 'gider', kategori: 'mal_alimi', firmaId: f, belgeTarihi: TARIH, vade: '2026-12-31', tutar: 4000, kdvOrani: 0 })).belge;
    tamam(await yaz(`/finans/belgeler/${kucuk.id}/iptal`, { surum: kucuk.surum, neden: 'Yanlış giriş' }));
    const c = await yaz(`/finans/belgeler/${b.id}/iptal`, { surum: b.surum, neden: 'Yanlış giriş' });
    assert.equal(c.durum, 400);
    assert.match(ileti(c), /iptal için 5\.000,00 TL/);
    const t = tamam(await talepAc('iptal', `belge:${b.id}:iptal`, { surum: b.surum, neden: 'Yanlış giriş' })).talep;
    assert.deepEqual([t.ayrinti.tarih, t.ayrinti.tutar, t.ayrinti.hesap], [TARIH, '6000.00 TRY', null]);
    assert.match(t.ayrinti.firma ?? '', /^Deneme Firma \d+$/);
    tamam(await onayla(t));
    assert.equal((await yaz(`/finans/belgeler/${b.id}/iptal`, { surum: b.surum, neden: 'Başka neden', onayId: t.id })).durum, 400, 'gövde değişince onay geçmez');
    assert.equal(tamam(await yaz<{ belge: Belge }>(`/finans/belgeler/${b.id}/iptal`, { surum: b.surum, neden: 'Yanlış giriş', onayId: t.id })).belge.durum, 'iptal');
    const h2 = await hesap();
    const v = tamam(await yaz<{ virman: { id: number; surum: number } }>('/finans/virmanlar/ekle', { kaynakHesapId: h, hedefHesapId: h2, tarih: TARIH, tutar: 7000 })).virman;
    assert.equal((await yaz(`/finans/virmanlar/${v.id}/iptal`, { surum: v.surum })).durum, 400);
    const vt1 = tamam(await talepAc('iptal', `virman:${v.id}:iptal`, { surum: v.surum })).talep;
    assert.match(vt1.ayrinti.hesap ?? '', /^Deneme Hesap \d+ → Deneme Hesap \d+$/);
    assert.equal(vt1.ayrinti.tutar, '7000.00 TRY');
    tamam(await onayla(vt1));
    tamam(await yaz(`/finans/virmanlar/${v.id}/iptal`, { surum: v.surum, onayId: vt1.id }));
    assert.equal(await durumuOku(vt1.id), 'kullanildi');
  });

  test('ON-06: bakiye eşitleme gerekçe ister; eşikte onay ister; onay komuttaki farka bağlıdır', async () => {
    const h = await hesap();
    assert.equal((await yaz(`/finans/hesaplar/${h}/esitle`, { tarih: TARIH, gercekBakiye: 1000100 })).durum, 400, 'gerekçesiz eşitleme olmaz');
    tamam(await yaz(`/finans/hesaplar/${h}/esitle`, { tarih: TARIH, gercekBakiye: 1000300, neden: 'Banka ekstresi farkı' }));
    assert.equal((await vt().tek<{ neden: string }>('SELECT neden FROM finans_bakiye_esitleme WHERE hesap_id = $1', [h]))?.neden, 'Banka ekstresi farkı');
    const govde = { tarih: TARIH, gercekBakiye: 1000800, neden: 'Sayım farkı' };
    const c = await yaz(`/finans/hesaplar/${h}/esitle`, govde);
    assert.equal(c.durum, 400);
    assert.match(ileti(c), /bakiye eşitleme için 400,00 TL/);
    const t = tamam(await talepAc('esitleme', `hesap:${h}:esitle`, govde)).talep;
    assert.equal(t.tutarTl, '500.00');
    assert.match(t.ayrinti.hesap ?? '', /^Deneme Hesap \d+$/);
    assert.equal(t.ayrinti.tutar, '500.00 TRY');
    assert.equal(t.ayrinti.iptalNedeni, null, 'eşitlemenin nedeni iptal nedeni diye gösterilmez');
    tamam(await onayla(t));
    // Onaydan sonra bakiye oynarsa fark değişir; onay eski farka verilmişti.
    const f = await firma();
    tamam(await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, 100)));
    assert.match(ileti(await yaz(`/finans/hesaplar/${h}/esitle`, { ...govde, onayId: t.id })), /bu komut için verilmemiş/);
    const t2 = tamam(await talepAc('esitleme', `hesap:${h}:esitle`, govde)).talep;
    tamam(await onayla(t2));
    tamam(await yaz(`/finans/hesaplar/${h}/esitle`, { ...govde, onayId: t2.id }));
    assert.equal(await durumuOku(t2.id), 'kullanildi');
  });

  test('ON-07: peşin gider belgesi ve talep yetkisi: yetkisi olmayan talep açamaz, eşiği aşan peşin belge onaysız yazılmaz ve geri alınır', async () => {
    const f = await firma(); const h = await hesap();
    const belge = { yon: 'gider', kategori: 'mal_alimi', firmaId: f, belgeTarihi: TARIH, vade: TARIH, tutar: 1500, kdvOrani: 0, pesin: { yontem: 'banka', hesapId: h, tarih: TARIH } };
    const once = (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM finans_belge'))?.n;
    assert.equal((await yaz('/finans/belgeler/ekle', belge)).durum, 400);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM finans_belge'))?.n, once, 'reddedilen komut belge bırakmaz');
    assert.equal((await talepAc('odeme', 'belge:ekle', belge, 'okuyan')).durum, 403, 'finans.yaz olmayan talep açamaz');
    // Peşin belgede ayrıntı tutarı kapının baktığı KDV dahil tabandadır.
    assert.equal(tamam(await talepAc('odeme', 'belge:ekle', { ...belge, kdvOrani: 20 })).talep.ayrinti.tutar, '1800.00 TRY');
    const t = tamam(await talepAc('odeme', 'belge:ekle', belge)).talep;
    tamam(await onayla(t));
    tamam(await yaz('/finans/belgeler/ekle', { ...belge, onayId: t.id }));
    assert.equal(await durumuOku(t.id), 'kullanildi');
    assert.equal((await talepAc('iptal', 'odeme:ekle', odemeGovdesi(f, h, 2000))).durum, 400, 'tür hedefe uymalı');
    assert.equal((await talepAc('odeme', 'bilinmeyen:ekle', {})).durum, 400);
  });

  test('ON-08: talep komutu değişmez ve silinmez; geçişler tek yönlüdür; liste durumla süzülür', async () => {
    const f = await firma(); const h = await hesap();
    const t = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 8000))).talep;
    assert.equal(await kisitAdi('UPDATE finans_onay SET tutar_tl = 1 WHERE id = $1', [t.id]), 'finans_onay_degismez');
    assert.equal(await kisitAdi('UPDATE finans_onay SET durum = $2 WHERE id = $1', [t.id, 'kullanildi']), 'finans_onay_gecis', 'onaylanmadan kullanılamaz');
    assert.match(String(await kisitAdi('DELETE FROM finans_onay WHERE id = $1', [t.id])), /yalnız ekleme/);
    const bekleyen = tamam(await oku<{ talepler: OnayTalebi[] }>('/finans/onay-talepleri?durum=bekliyor')).talepler;
    assert.ok(bekleyen.some((x) => x.id === t.id));
    assert.ok(bekleyen.every((x) => x.durum === 'bekliyor'));
    assert.equal((await oku('/finans/onay-talepleri', 'okuyan')).durum, 200);
  });

  test('ON-09: verilen çek düzenlenirken, alınan çek cirolanırken, çekle kapanan gider belgesinde, düzenli ödeme ve ödeme iptalinde kapı vardır; çekin ödendisi kapısızdır', async () => {
    const f = await firma(); const h = await hesap();
    // Karar (kullanıcı): verilen çek düzenleme anında onay ister; çek o andan tedarikçiye verilmiş sayılır.
    const cekGovdesi = { yon: 'verilen', tur: 'cek', firmaId: f, duzenlemeTarihi: TARIH, vade: '2026-12-01', tutar: 3000 };
    const reddedilen = await yaz('/finans/cekler/ekle', cekGovdesi);
    assert.equal(reddedilen.durum, 400);
    assert.match(ileti(reddedilen), /ikinci kişinin onayını/);
    const tc = tamam(await talepAc('odeme', 'cek:ekle', cekGovdesi)).talep;
    assert.deepEqual([tc.tutarTl, tc.ayrinti.tarih, tc.ayrinti.tutar], ['3000.00', TARIH, '3000.00 TRY']);
    tamam(await onayla(tc));
    assert.equal((await yaz('/finans/cekler/ekle', { ...cekGovdesi, tutar: 3001, onayId: tc.id })).durum, 400, 'onay başka tutarda kullanılamaz');
    const c = tamam(await yaz<{ cek: { id: number; surum: number } }>('/finans/cekler/ekle', { ...cekGovdesi, onayId: tc.id })).cek;
    assert.equal((await yaz('/finans/cekler/ekle', { ...cekGovdesi, onayId: tc.id })).durum, 400, 'onay bir kez kullanılır');
    tamam(await yaz(`/finans/cekler/${c.id}/odendi`, { surum: c.surum, hesapId: h, tarih: TARIH }));
    // Eşik altı çek onaysız düzenlenir; alınan çek düzenlemesi kapıya girmez.
    tamam(await yaz('/finans/cekler/ekle', { ...cekGovdesi, firmaId: await firma(), tutar: 999 }));
    const alinan = tamam(await yaz<{ cek: { id: number; surum: number } }>('/finans/cekler/ekle', { yon: 'alinan', tur: 'cek', firmaId: f, duzenlemeTarihi: TARIH, vade: '2026-12-01', tutar: 4000 })).cek;
    const ciro = { surum: alinan.surum, firmaId: f, tarih: TARIH, dagitimlar: [] };
    assert.equal((await yaz(`/finans/cekler/${alinan.id}/ciro`, ciro)).durum, 400, 'ciro eşik üstünde onay ister');
    const tg = tamam(await talepAc('odeme', `cek:${alinan.id}:ciro`, ciro)).talep;
    tamam(await onayla(tg));
    tamam(await yaz(`/finans/cekler/${alinan.id}/ciro`, { ...ciro, onayId: tg.id }));
    // Çekle kapanan gider belgesi de düzenleme anında kapıdan geçer.
    const belge = { yon: 'gider', kategori: 'mal_alimi', firmaId: f, belgeTarihi: TARIH, vade: TARIH, tutar: 2500, kdvOrani: 0, cek: { tur: 'cek', banka: 'Deneme Banka', seriNo: 'ORN-CK-1', vade: '2026-12-01' } };
    assert.equal((await yaz('/finans/belgeler/ekle', belge)).durum, 400);
    const tb = tamam(await talepAc('odeme', 'belge:ekle', belge)).talep;
    tamam(await onayla(tb));
    tamam(await yaz('/finans/belgeler/ekle', { ...belge, onayId: tb.id }));
    const d = tamam(await yaz<{ duzenli: { id: number } }>('/finans/duzenli-odemeler/ekle', { ad: 'Maaşlar', kategori: 'personel', tutar: 2000, ayinGunu: 5 }, 'yonetici')).duzenli;
    const dGovde = { tarih: TARIH, hesapId: h, yontem: 'banka' };
    assert.equal((await yaz(`/finans/duzenli-odemeler/${d.id}/odendi`, dGovde)).durum, 400, 'peşin belge kapıyı atlayamaz');
    const td = tamam(await talepAc('odeme', `duzenli:${d.id}:odendi`, dGovde)).talep;
    tamam(await onayla(td));
    tamam(await yaz(`/finans/duzenli-odemeler/${d.id}/odendi`, { ...dGovde, onayId: td.id }));
    const o = tamam(await yaz<{ odeme: Odeme }>('/finans/odemeler/ekle', odemeGovdesi(await firma(), h, 900))).odeme;
    const kucukIptal = await yaz(`/finans/odemeler/${o.id}/iptal`, { surum: o.surum, neden: 'Yanlış' });
    assert.equal(kucukIptal.durum, 200, 'iptal eşiğinin altı onaysız geçer');
    const o2 = tamam(await yaz<{ odeme: Odeme }>('/finans/odemeler/ekle', odemeGovdesi(await firma(), h, 950))).odeme;
    assert.equal(o2.tutar, '950.00');
    tamam(await esikleriYaz('1000', '900', '400'));
    assert.equal((await yaz(`/finans/odemeler/${o2.id}/iptal`, { surum: o2.surum, neden: 'Yanlış' })).durum, 400, 'iptal eşiği 900: 950 onay ister');
  });
  test('ON-11 (3945): dövizli işlemde elle yazılan küçük kur onay eşiğini düşürmez; eşik kayıtlı alış kurundan büyük olanla hesaplanır', async () => {
    const f = await firma();
    const h = tamam(await yaz<{ hesap: { id: number } }>('/finans/hesaplar/ekle', { ad: `Deneme USD ${(sayac += 1)}`, tur: 'banka', paraBirimi: 'USD', acilisBakiyesi: 100000, acilisTarihi: '2026-01-01' })).hesap.id;
    tamam(await yaz('/finans/kur-ciftleri/ekle', { paraBirimi: 'USD', tarih: TARIH, alis: 34.25, satis: 34.4 }, 'yonetici'));
    // Ödeme eşiği 1000 TL: 100 USD kur 0,01 ile 1 TL görünür, kayıtlı alış kuruyla 3425 TL'dir.
    const govde = { ...odemeGovdesi(f, h, 100), paraBirimi: 'USD', kur: 0.01 };
    assert.match(ileti(await yaz('/finans/odemeler/ekle', govde)), /kayıtlı alış kuru 34,25; fark yüzde 100/, 'sapan kur önce sorulur');
    const c = await yineDeKaydet((g) => yaz('/finans/odemeler/ekle', g), govde);
    assert.equal(c.durum, 400, 'küçük kurla tek kişi geçemez');
    assert.match(ileti(c), /ikinci kişinin onayını/);
    const t = tamam(await yineDeKaydet((g) => talepAc('odeme', 'odeme:ekle', g), govde)).talep;
    assert.equal(t.tutarTl, '3425.00', 'talep tutarı kapının kullandığı tutardır');
    tamam(await onayla(t));
    const o = tamam(await yineDeKaydet((g) => yaz<{ odeme: Odeme }>('/finans/odemeler/ekle', g), { ...govde, onayId: t.id })).odeme;
    assert.equal(o.kur, '0.010000', 'kaydın kuru değişmez; yalnız eşik kayıtlı kurla hesaplanır');
    // R1: ilk kayıtlı kurdan önceye tarih atılırsa eşik günden sonraki ilk alış kuruyla hesaplanır.
    const onceki = { ...govde, tarih: '2026-11-01' };
    assert.equal((await yaz('/finans/odemeler/ekle', onceki)).durum, 400, 'ilk kurdan önceki tarihli küçük kurlu ödeme onay ister');
    assert.equal(tamam(await talepAc('odeme', 'odeme:ekle', onceki)).talep.tutarTl, '3425.00');
    // Hiç kayıtlı kuru olmayan dövizde tutar bilinemez: eşik aşılmış sayılır; talep elle kurla gösterilir.
    const eur = tamam(await yaz<{ hesap: { id: number } }>('/finans/hesaplar/ekle', { ad: `Deneme EUR ${(sayac += 1)}`, tur: 'banka', paraBirimi: 'EUR', acilisBakiyesi: 100000, acilisTarihi: '2026-01-01' })).hesap.id;
    const kursuz = { ...odemeGovdesi(f, eur, 100), paraBirimi: 'EUR', kur: 0.01 };
    assert.equal((await yaz('/finans/odemeler/ekle', kursuz)).durum, 400, 'kayıtsız dövizde küçük kur tek kişiyle geçmez');
    assert.equal(tamam(await talepAc('odeme', 'odeme:ekle', kursuz)).talep.tutarTl, '1.00');
    // Kayıtlı kurdan büyük elle kur eşiği yükseltir: 20 USD kur 60 ile 1200 TL.
    assert.equal((await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(f, h, 20), paraBirimi: 'USD', kur: 60 })).durum, 400);
    assert.match(ileti(await yineDeKaydet((g) => yaz('/finans/odemeler/ekle', g), { ...odemeGovdesi(await firma(), h, 20), paraBirimi: 'USD', kur: 60 })), /ikinci kişinin onayını/);
    tamam(await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(await firma(), h, 20), paraBirimi: 'USD', kur: 34.25 }));
    // Verilen çek de aynı kapıdan geçer.
    const cek = { yon: 'verilen', tur: 'cek', firmaId: f, duzenlemeTarihi: TARIH, vade: '2026-12-01', paraBirimi: 'USD', kur: 0.01, tutar: 100 };
    assert.match(ileti(await yineDeKaydet((g) => yaz('/finans/cekler/ekle', g), cek)), /ikinci kişinin onayını/, 'küçük kurlu verilen çek onay ister');
    // Kapısız gelir ödemesi küçük kurla yazılır; iptali (eşik 900 TL) kayıtlı kurla onay ister.
    const gelir = tamam(await yineDeKaydet((g) => yaz<{ odeme: Odeme }>('/finans/odemeler/ekle', g), { ...odemeGovdesi(f, h, 100), yon: 'gelir', paraBirimi: 'USD', kur: 0.01 })).odeme;
    assert.equal((await yaz(`/finans/odemeler/${gelir.id}/iptal`, { surum: gelir.surum, neden: 'Yanlış' })).durum, 400, 'iptal kapısı da kayıtlı kurla');
    // Küçük kurla alınan çek ciroda kayıtlı kurla kapıya girer.
    const alinan = tamam(await yineDeKaydet((g) => yaz<{ cek: { id: number; surum: number } }>('/finans/cekler/ekle', g), { ...cek, yon: 'alinan' })).cek;
    assert.equal((await yaz(`/finans/cekler/${alinan.id}/ciro`, { surum: alinan.surum, firmaId: f, tarih: TARIH, dagitimlar: [] })).durum, 400, 'ciro kayıtlı kurla onay ister');
  });
  test('ON-12 (3955): dövizli hesapta virman iptali ve bakiye eşitlemesi eşikle TL karşılığıyla karşılaştırılır', async () => {
    const usd = async (): Promise<number> => tamam(await yaz<{ hesap: { id: number } }>('/finans/hesaplar/ekle', { ad: `Deneme USD ${(sayac += 1)}`, tur: 'banka', paraBirimi: 'USD', acilisBakiyesi: 100000, acilisTarihi: '2026-01-01' })).hesap.id;
    const [a, b] = [await usd(), await usd()];
    // USD alış kuru ON-11'de 34,25 kaydedildi; eşikler ödeme 1000, iptal 900, eşitleme 400 TL.
    // Eşitleme farkı 20 USD = 685 TL: ham tutar 400'ün altında kalsa da onay ister; talep TL karşılığını yazar.
    const esitle = { tarih: TARIH, gercekBakiye: 100020, neden: 'Banka ekstresi farkı' };
    assert.equal((await yaz(`/finans/hesaplar/${a}/esitle`, esitle)).durum, 400, '20 USD fark onay ister');
    assert.equal(tamam(await talepAc('esitleme', `hesap:${a}:esitle`, esitle)).talep.tutarTl, '685.00');
    // 30 USD virman = 1027,50 TL: iptali (eşik 900) onay ister.
    const v = tamam(await yaz<{ virman: { id: number; surum: number } }>('/finans/virmanlar/ekle', { kaynakHesapId: a, hedefHesapId: b, tarih: TARIH, tutar: 30 })).virman;
    assert.equal((await yaz(`/finans/virmanlar/${v.id}/iptal`, { surum: v.surum })).durum, 400, '30 USD virman iptali onay ister');
    assert.equal(tamam(await talepAc('iptal', `virman:${v.id}:iptal`, { surum: v.surum })).talep.tutarTl, '1027.50');
    // b virmanla 100030 USD; 10 USD fark = 342,50 TL: eşitleme eşiğinin altı onaysız geçer.
    tamam(await yaz(`/finans/hesaplar/${b}/esitle`, { ...esitle, gercekBakiye: 100040 }));
    // Kayıtlı kuru olmayan dövizde eşik denetlenemez: eşitleme kur ister, sıfır TL sayılmaz.
    const gbp = tamam(await yaz<{ hesap: { id: number } }>('/finans/hesaplar/ekle', { ad: `Deneme GBP ${(sayac += 1)}`, tur: 'banka', paraBirimi: 'GBP', acilisBakiyesi: 100, acilisTarihi: '2026-01-01' })).hesap.id;
    const kursuz = await yaz(`/finans/hesaplar/${gbp}/esitle`, { ...esitle, gercekBakiye: 101 });
    assert.equal(kursuz.durum, 400);
    assert.match(ileti(kursuz), /kayıtlı alış kuru yok/);
    assert.equal((kursuz.govde as { alan?: string }).alan, 'gercekBakiye', 'ileti formdaki gerçek bakiye alanına düşer');
  });
  test('ON-13 (3963): çek iptali, ciro geri alması ve karşılıksız bağlı ödemeleri iptal ettiği için iptal eşiğinden geçer', async () => {
    // Eşikler ON-09'dan: ödeme 1000, iptal 900 TL.
    const f = await firma();
    const alinan = async (tutar: number) => tamam(await yaz<{ cek: { id: number; surum: number } }>('/finans/cekler/ekle', { yon: 'alinan', tur: 'cek', firmaId: f, duzenlemeTarihi: TARIH, vade: '2026-12-01', tutar }, 'cekci')).cek;
    // Portföydeki alınan çekin tahsilat ödemesi (2000 TL) iptalle düşer: onay ister.
    const c = await alinan(2000);
    const r = await yaz(`/finans/cekler/${c.id}/iptal`, { surum: c.surum }, 'cekci');
    assert.equal(r.durum, 400, 'eşik üstü çek iptali onaysız geçmez');
    assert.match(ileti(r), /ikinci kişinin onayını/);
    const t = tamam(await talepAc('iptal', `cek:${c.id}:iptal`, { surum: c.surum }, 'cekci')).talep;
    assert.deepEqual([t.tutarTl, t.ayrinti.tutar, t.ayrinti.tarih], ['2000.00', '2000.00 TRY', TARIH]);
    assert.equal((await talepAc('iptal', `cek:${c.id}:iptal`, { surum: c.surum }, 'muhasebe')).durum, 400, 'çek yönetme yetkisi olmayan talep açamaz');
    tamam(await onayla(t));
    tamam(await yaz(`/finans/cekler/${c.id}/iptal`, { surum: c.surum, onayId: t.id }, 'cekci'));
    // Eşik altı çek iptali onaysız geçer.
    const kucuk = await alinan(800);
    tamam(await yaz(`/finans/cekler/${kucuk.id}/iptal`, { surum: kucuk.surum }, 'cekci'));
    // Ciro geri alması ciro ödemesini iptal eder: onay ister. Ciro 1000 TL ödeme eşiğinden onayla geçer.
    const g = await alinan(1500);
    const ciro = { surum: g.surum, firmaId: f, tarih: TARIH, dagitimlar: [] };
    const tc = tamam(await talepAc('odeme', `cek:${g.id}:ciro`, ciro, 'cekci')).talep;
    tamam(await onayla(tc));
    const cirolu = tamam(await yaz<{ cek: { id: number; surum: number } }>(`/finans/cekler/${g.id}/ciro`, { ...ciro, onayId: tc.id }, 'cekci')).cek;
    assert.equal((await yaz(`/finans/cekler/${g.id}/geri-al`, { surum: cirolu.surum }, 'cekci')).durum, 400, 'ciro geri alması onay ister');
    const tg = tamam(await talepAc('iptal', `cek:${g.id}:geri-al`, { surum: cirolu.surum }, 'cekci')).talep;
    assert.equal(tg.tutarTl, '1500.00', 'yalnız ciro ödemesi sayılır');
    tamam(await onayla(tg));
    tamam(await yaz(`/finans/cekler/${g.id}/geri-al`, { surum: cirolu.surum, onayId: tg.id }, 'cekci'));
    // R1: karşılıksız aynı tahsilatı iptal eder; portföydeki çekte /iptal yerine kullanılıp kapıyı atlatamaz.
    const k = await alinan(3000);
    const karsiliksiz = { surum: k.surum, tarih: TARIH };
    assert.equal((await yaz(`/finans/cekler/${k.id}/karsiliksiz`, karsiliksiz, 'cekci')).durum, 400, 'portföyden karşılıksız onay ister');
    const tk = tamam(await talepAc('iptal', `cek:${k.id}:karsiliksiz`, karsiliksiz, 'cekci')).talep;
    assert.equal(tk.tutarTl, '3000.00');
    tamam(await onayla(tk));
    assert.equal((await yaz(`/finans/cekler/${k.id}/karsiliksiz`, { ...karsiliksiz, tarih: '2026-11-09', onayId: tk.id }, 'cekci')).durum, 400, 'onay başka tarihte kullanılamaz');
    tamam(await yaz(`/finans/cekler/${k.id}/karsiliksiz`, { ...karsiliksiz, onayId: tk.id }, 'cekci'));
    // Tahsildeki çek de aynı kapıdan geçer.
    const t2 = await alinan(3000);
    const tahsilde = tamam(await yaz<{ cek: { surum: number } }>(`/finans/cekler/${t2.id}/tahsile-ver`, { surum: t2.surum }, 'cekci')).cek;
    assert.equal((await yaz(`/finans/cekler/${t2.id}/karsiliksiz`, { surum: tahsilde.surum, tarih: TARIH }, 'cekci')).durum, 400, 'tahsildeki çekin karşılıksızı onay ister');
  });
  test('ON-14 (3971): onaylanan komutu talep eden "Uygula" ile kayıtlı gövdeden çalıştırır; bir kez, yalnız kendisi, onaydan sonra', async () => {
    const f = await firma(); const h = await hesap();
    const uygula = (t: { id: number; surum: number }, kim = 'muhasebe') => yaz<{ talep: OnayTalebi }>(`/finans/onay-talepleri/${t.id}/uygula`, { surum: t.surum }, kim);
    const t = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 1500))).talep;
    assert.match(ileti(await uygula(t)), /henüz karara bağlanmadı/, 'bekleyen talep uygulanmaz');
    const o = tamam(await onayla(t)).talep;
    assert.equal((await uygula(o, 'yonetici')).durum, 400, 'başkası uygulayamaz');
    const u = tamam(await uygula(o)).talep;
    assert.equal(u.durum, 'kullanildi');
    const odeme = await vt().tek<{ tutar: string; onay: number }>('SELECT tutar::text AS tutar, count(*) OVER ()::int AS onay FROM finans_odeme WHERE firma_id = $1', [f]);
    assert.deepEqual([odeme?.tutar, odeme?.onay], ['1500.00', 1], 'komut kayıtlı gövdeyle bir kez yazıldı');
    assert.match(ileti(await uygula(u)), /bir kez kullanıldı/, 'kullanılan onay ikinci kez uygulanmaz');
    // Komutun kendi yetkisi aranır: çek iptali finans.cek-yonet ister; çekçi kendi talebini uygular.
    const c = tamam(await yaz<{ cek: { id: number; surum: number } }>('/finans/cekler/ekle', { yon: 'alinan', tur: 'cek', firmaId: f, duzenlemeTarihi: TARIH, vade: '2026-12-01', tutar: 2500 }, 'cekci')).cek;
    const tc = tamam(await onayla(tamam(await talepAc('iptal', `cek:${c.id}:iptal`, { surum: c.surum }, 'cekci')).talep)).talep;
    assert.equal(tamam(await uygula(tc, 'cekci')).talep.durum, 'kullanildi');
    assert.equal((await vt().tek<{ durum: string }>('SELECT durum FROM finans_cek WHERE id = $1', [c.id]))?.durum, 'iptal');
    // Kayıt arada değişirse (sürüm) komut kendi denetimiyle reddedilir; talep kullanılmamış kalır.
    const b = tamam(await yaz<{ hesap: { id: number } }>('/finans/hesaplar/ekle', { ad: `Deneme Hesap ${(sayac += 1)}`, tur: 'banka', paraBirimi: 'TRY', acilisBakiyesi: 1000, acilisTarihi: '2026-01-01' })).hesap.id;
    const esitle = { tarih: TARIH, gercekBakiye: 2000, neden: 'Banka ekstresi farkı' };
    const te = tamam(await onayla(tamam(await talepAc('esitleme', `hesap:${b}:esitle`, esitle)).talep)).talep;
    tamam(await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(f, b, 10), yon: 'gelir' }));
    assert.match(ileti(await uygula(te)), /bu komut için verilmemiş/, 'bakiye değişince fark değişir, onay geçmez');
    assert.equal(await durumuOku(te.id), 'onaylandi');
  });
  test('ON-10: ikinci onayı Müdür ve Genel Müdür verebilir (göçle gelen yetki); finans.onay-ayar hiçbir role verilmez', async () => {
    const roller = await vt().sorgu<{ kod: string; islem: string }>("SELECT r.kod, ri.islem FROM rol_islemi ri JOIN rol r ON r.id = ri.rol_id WHERE ri.islem IN ('finans.onay', 'finans.onay-ayar') AND r.kod NOT LIKE 'gecici_%' ORDER BY 1, 2");
    assert.deepEqual(roller.map((x) => `${x.kod}:${x.islem}`), ['genel_mudur:finans.onay', 'mudur:finans.onay']);
  });
  // 4445 D5 (KURGU T18, R1): açılan talep finans.onay taşıyanlara görevdir (açan hariç); karar ve vazgeçme kapatır; sonuç açana gider.
  // Tutar, gerekçe ve karar notu bildirime ve e-postaya girmez. Bildirim yazılamazsa talep yine açılır (Risk 1).
  describe('onay bildirimi (4445)', () => {
    const BEKLIYOR = 'finans.onay-bekliyor';
    const NOT = 'ORN gizli not 4445';
    type Satir = { kisiId: number; baslik: string; metin: string | null; yapildi: boolean };
    const sahip = () => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.sahip; };
    const kim = async (ad: string): Promise<number> => (await vt().tek<{ id: number }>('SELECT id FROM kisi WHERE kullanici_adi = $1', [ad]))!.id;
    const bildirimler = (tur: string, id: number) => sahip().sorgu<Satir>(
      `SELECT kisi_id AS "kisiId", baslik, metin, yapildi IS NOT NULL AS yapildi FROM bildirim_kaydi
        WHERE NOT kendi_gonderdi AND tur = $1 AND (tekil_anahtar = $1 || ':' || $2 OR tekil_anahtar LIKE $1 || ':' || $2 || ':%') ORDER BY kisi_id, id`, [tur, String(id)]);
    const kuyruk = (tur: string) => sahip().sorgu<{ kayitNo: string | null; baslik: string }>(
      'SELECT kayit_no AS "kayitNo", baslik FROM bildirim_eposta_kuyrugu WHERE tur = $1 ORDER BY id', [tur]);
    const temizMi = (b: Satir): boolean => !/4\.?000|Tedarikçi ödemesi|gizli/.test(`${b.baslik} ${b.metin ?? ''}`);

    before(async () => {
      Object.assign(process.env, {
        TMIV2_POSTA_SUNUCUSU: '127.0.0.1:2525', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok',
      });
      await sahip().sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', to_jsonb('kurum-ici'::text), $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [yoneticiId]);
      await sahip().sorgu(`INSERT INTO bildirim_olay_acik (tur, acik) SELECT unnest($1::text[]), true ON CONFLICT (tur) DO UPDATE SET acik = true`,
        [[BEKLIYOR, 'finans.onaylandi', 'finans.reddedildi']]);
      tamam(await esikleriYaz('1000', '5000', '400'));
    });

    test('T18: aç, onayla, reddet, vazgeç', async () => {
      const [muhasebe, onayci, okuyan] = [await kim('muhasebe'), await kim('onayci'), await kim('okuyan')];
      const f = await firma(); const h = await hesap();
      const t = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 4000))).talep;
      const bekleyen = await bildirimler(BEKLIYOR, t.id);
      const alanlar = new Set(bekleyen.map((b) => b.kisiId));
      assert.ok(alanlar.has(onayci) && alanlar.has(yoneticiId), 'finans.onay taşıyanlar alır');
      assert.equal(alanlar.has(muhasebe) || alanlar.has(okuyan), false, 'açan ve onaylayamayan almaz');
      assert.ok(bekleyen.every((b) => b.metin === 'Ödeme' && temizMi(b)));
      assert.ok((await kuyruk(BEKLIYOR)).every((x) => x.kayitNo === null), 'talebin belge numarası yok; e-postaya tutar girmez');
      tamam(await onayla(t));
      assert.ok((await bildirimler(BEKLIYOR, t.id)).every((b) => b.yapildi), 'karar verilince bekliyor herkeste kapanır');
      assert.deepEqual(await onayKarari(sahip(), BEKLIYOR, t.id), ['onaylandi', onayci, null], 'geçmiş kararı ve karar vereni taşır (4455)');
      assert.deepEqual((await bildirimler('finans.onaylandi', t.id)).map((b) => b.kisiId), [muhasebe], 'sonuç yalnız açana; onaylayan almaz');

      const r = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 4001))).talep;
      tamam(await yaz(`/finans/onay-talepleri/${r.id}/reddet`, { surum: r.surum, not: NOT }, 'onayci'));
      const red = await bildirimler('finans.reddedildi', r.id);
      assert.deepEqual(red.map((b) => b.kisiId), [muhasebe]);
      assert.ok(red.every(temizMi), 'karar notu girmez');
      assert.deepEqual(await onayKarari(sahip(), BEKLIYOR, r.id), ['reddedildi', onayci, null]);
      assert.ok((await kuyruk('finans.reddedildi')).every((x) => !x.baslik.includes('gizli')));

      // finans.onay taşıyan yönetici talep açınca kendine görev yazılmaz; öteki onaylayan alır.
      const y = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 4003), 'yonetici')).talep;
      const yAlan = (await bildirimler(BEKLIYOR, y.id)).map((b) => b.kisiId);
      assert.ok(yAlan.includes(onayci) && !yAlan.includes(yoneticiId), 'onaylayabilen açan kendi talebi için görev almaz');

      const v = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 4002))).talep;
      tamam(await yaz(`/finans/onay-talepleri/${v.id}/vazgec`, { surum: v.surum }));
      assert.ok((await bildirimler(BEKLIYOR, v.id)).every((b) => b.yapildi), 'vazgeçince görev kapanır');
      assert.deepEqual(await onayKarari(sahip(), BEKLIYOR, v.id), ['geri-cekildi', muhasebe, null]);
      assert.equal((await bildirimler('finans.onaylandi', v.id)).length + (await bildirimler('finans.reddedildi', v.id)).length, 0);
    });

    test('R1: bildirim yazılamazsa talep yine açılır ve karar yine verilir', async () => {
      await sahip().sorgu(`CREATE OR REPLACE FUNCTION test_bildirim_bozuk() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ORN bozuk bildirim'; END $$`);
      await sahip().sorgu(`CREATE TRIGGER test_bildirim_bozuk BEFORE INSERT ON bildirim_kaydi FOR EACH ROW WHEN (NEW.tur LIKE 'finans.%') EXECUTE FUNCTION test_bildirim_bozuk()`);
      try {
        const f = await firma(); const h = await hesap();
        const t = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 4100))).talep;
        assert.equal(await durumuOku(t.id), 'bekliyor');
        assert.equal((await bildirimler(BEKLIYOR, t.id)).length, 0);
        assert.equal(tamam(await onayla(t)).talep.durum, 'onaylandi');
        assert.equal(await durumuOku(t.id), 'onaylandi');
      } finally {
        await sahip().sorgu('DROP TRIGGER test_bildirim_bozuk ON bildirim_kaydi');
        await sahip().sorgu('DROP FUNCTION test_bildirim_bozuk()');
      }
    });
  });
});
