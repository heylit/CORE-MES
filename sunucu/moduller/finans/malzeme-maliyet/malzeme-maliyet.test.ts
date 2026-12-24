import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { MaliyetSatiri, MalzemeMaliyetSatiri } from '#paylasilan/sozlesme/finans.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { malzemeMaliyetListesi } from './kurallar.ts';

// 4106 (a): Finans'ın malzeme birim maliyeti listesi. Kart kodları ve tutarlar uydurmadır.
const PAROLA = 'dogru-parola-1';
const maliyet = (anahtar: number, birimMaliyet = '42.5000'): MaliyetSatiri =>
  ({ anahtar, birimMaliyet, paraBirimi: 'TRY', guncelleme: '2026-11-28T07:12:00.000Z', guncelleyenId: 1, surum: 1 });
const kart = (anahtar: number, kod: string) => ({ anahtar, kod, ad: `ORNEK ${kod}`, tur: 'hammadde', birim: 'kg' });

test('4106: aktif kart maliyetsiz de listede (null); rotalı kart yok; aktif listede olmayan maliyet pasif ya da "Kayıt bulunamadı" ile kalır', () => {
  const l = malzemeMaliyetListesi(
    [kart(1, 'HM-ORN-2'), kart(2, 'HM-ORN-1'), kart(3, 'MM-ORN-3')],
    new Set([3]),
    [maliyet(1), maliyet(3), maliyet(8), maliyet(9)],
    new Map([[8, kart(8, 'HM-ORN-8')]]),
    new Map(),
  );
  assert.deepEqual(l.map((s) => [s.anahtar, s.kod, s.aktif, s.maliyet?.birimMaliyet ?? null]),
    [[2, 'HM-ORN-1', true, null], [1, 'HM-ORN-2', true, '42.5000'], [9, null, false, '42.5000'], [8, 'HM-ORN-8', false, '42.5000']]);
  assert.equal(l.find((s) => s.anahtar === 9)?.ad, 'Kayıt bulunamadı');
  // Sınırı aşan aktif kart (aktif listede yok ama kartı aktif) pasif görünmez.
  const s = malzemeMaliyetListesi([], new Set(), [maliyet(8)], new Map([[8, { ...kart(8, 'HM-ORN-8'), aktif: true }]]), new Map());
  assert.equal(s[0]?.aktif, true);
});

test('4897: maliyeti girilmemiş kartta kullanılan fiyat ve kaynağı döner; girilmişse ya da fiyat yoksa null', () => {
  const alis = { birimFiyat: '40', kaynak: 'son-alis' as const, alisGunu: '2026-10-05' };
  const kg = { birimFiyat: '150', kaynak: 'satin-alma' as const, alisGunu: null };
  const l = malzemeMaliyetListesi([kart(1, 'HM-ORN-1'), kart(2, 'HM-ORN-2'), kart(3, 'HM-ORN-3'), kart(4, 'HM-ORN-4')], new Set(), [maliyet(1)], new Map(),
    new Map<number, NonNullable<MalzemeMaliyetSatiri['kullanilanFiyat']>>([[1, kg], [2, alis], [3, kg]]));
  assert.deepEqual(l.map((s) => s.kullanilanFiyat), [null, alis, kg, null]);
});

describe('finans malzeme maliyet listesi (4106, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sira = 0;
  const cerez = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };
  const liste = async (kim: string) => {
    const c = await app.inject({ method: 'GET', url: '/api/finans/malzeme-maliyetleri', headers: { cookie: cerez.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: (c.statusCode === 200 ? (c.json() as { satirlar: MalzemeMaliyetSatiri[]; kesildi: boolean }) : null) };
  };
  const kartAc = async (tur: 'hammadde' | 'mamul', onay = 'aktif'): Promise<number> => {
    sira += 1;
    return (await vt().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'FMM-', $3, $4, $5, $6, $6) RETURNING no`,
      [`fmm-${String(sira)}`, tur, sira, onay, JSON.stringify({ id: `fmm-${String(sira)}`, com: { ad: `ORNEK kart ${String(sira)}`, birim: 'kg' } }), yoneticiId]))!.no;
  };
  const yururlukteRota = async (kartNo: number): Promise<void> => {
    const id = (await vt().tek<{ id: number }>("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [kartNo, yoneticiId]))!.id;
    await vt().sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [id, yoneticiId]);
    await vt().sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [id, yoneticiId]);
    await vt().sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = now() WHERE id = $1", [id, yoneticiId]);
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
    ortam = await testVeritabaniKur('finansmalzememaliyet');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await vt().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('FMM-', 0) ON CONFLICT (onek) DO NOTHING");
    await girisliKisi('okuyan', ['finans.maliyet-oku']);
    await girisliKisi('finansci', ['finans.oku', 'finans.yaz', 'finans.maliyet-yaz']);
  });
  after(async () => { await ortam?.kaldir(); });

  test('4106 yetki: liste finans.maliyet-oku ister; oturumsuz 401, finans.oku/yaz/maliyet-yaz tek başına 403', async () => {
    assert.equal((await liste('')).durum, 401);
    assert.equal((await liste('finansci')).durum, 403);
    assert.equal((await liste('okuyan')).durum, 200);
  });

  test('4106: aktif kart maliyetsiz (null) gelir; yürürlükte rotası olan gelmez; maliyeti olan pasif kart pasif olarak kalır', async () => {
    const ham = await kartAc('hammadde');
    const rotali = await kartAc('mamul');
    const pasif = await kartAc('hammadde', 'pasif');
    await yururlukteRota(rotali);
    const bul = async () => ((await liste('okuyan')).govde?.satirlar ?? []).filter((s) => [ham, rotali, pasif].includes(s.anahtar));
    assert.deepEqual((await bul()).map((s) => [s.anahtar, s.tur, s.birim, s.aktif, s.maliyet]), [[ham, 'hammadde', 'kg', true, null]]);
    await vt().sorgu("INSERT INTO finans_malzeme_maliyet (malzeme_no, birim_maliyet, guncelleyen_id) VALUES ($1, '42.5', $2), ($3, '38.9', $2)", [ham, yoneticiId, pasif]);
    assert.deepEqual((await bul()).map((s) => [s.anahtar, s.aktif, s.maliyet?.birimMaliyet, s.ad]),
      [[ham, true, '42.5000', 'ORNEK kart 1'], [pasif, false, '38.9000', 'ORNEK kart 3']]);
    assert.equal((await liste('okuyan')).govde?.kesildi, false);
  });

  test('4897: girilmemiş maliyetin yerine Satın Alma kg fiyatı kaynağıyla gelir; maliyet girilince boşalır, fiyatı olmayan kartta boştur', async () => {
    const fiyatli = await kartAc('hammadde');
    const fiyatsiz = await kartAc('hammadde');
    await vt().sorgu("UPDATE malzeme_katalog_karti SET kayit = kayit || jsonb_build_object('grade', 'ORN-KALITE-1', 'form', 'cubuk', 'fam', 'metal') WHERE no = $1", [fiyatli]);
    await vt().sorgu("INSERT INTO satin_alma_kg_fiyati (kalite_kodu, form, kg_fiyati, para_birimi, gecerlilik, kisi_id) VALUES ('ORN-KALITE-1', NULL, 150, 'TRY', current_date, $1)", [yoneticiId]);
    const fiyatlar = async () => new Map(((await liste('okuyan')).govde?.satirlar ?? []).map((s) => [s.anahtar, s.kullanilanFiyat]));
    const ilk = await fiyatlar();
    assert.deepEqual([Number(ilk.get(fiyatli)?.birimFiyat), ilk.get(fiyatli)?.kaynak, ilk.get(fiyatli)?.alisGunu], [150, 'satin-alma', null]);
    assert.equal(ilk.get(fiyatsiz), null);
    await vt().sorgu("INSERT INTO finans_malzeme_maliyet (malzeme_no, birim_maliyet, guncelleyen_id) VALUES ($1, '42.5', $2)", [fiyatli, yoneticiId]);
    assert.equal((await fiyatlar()).get(fiyatli), null);
  });
});
