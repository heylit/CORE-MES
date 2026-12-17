import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, TaleplerimCevabi, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BILDIRIM_TURLERI } from '#paylasilan/sozlesme/bildirim.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4507 (madde 6): taslak talebin işleme alınması (Talepte, İşlemde, İşleme alınmadı) ve incele komutu.
describe('satin-alma talep işleme alınma (4507 madde 6, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', talep: '', sa: '', sa2: '', okur: '' };

  const giris = async (k: string): Promise<string> => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const kisiKur = async (kullaniciAdi: string, islemler: readonly string[]): Promise<string> => {
    const sahip = ortam!.sahip;
    const yoneticiRolu = (await sahip.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!;
    const gecici = (await sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${kullaniciAdi}`, kullaniciAdi]))!;
    for (const islem of islemler) await sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [gecici.id, islem]);
    await ortam!.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, gecici.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
    });
    return giris(kullaniciAdi);
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', yol: string, govde?: object) => app.inject({
    method: yontem, url: `/api${yol}`, headers: { cookie: cerez, ...(yontem === 'POST' ? { 'istek-kimligi': crypto.randomUUID() } : {}) },
    ...(govde === undefined ? {} : { payload: govde }),
  });
  const talepAc = async (cerez: string): Promise<Talebim> => {
    const r = await istek(cerez, 'POST', '/satin-alma-talepleri/hizli-ac', {
      id: crypto.randomUUID(), tur: 'malzeme', ihtiyacTarihi: null, aciklama: '', uretimEmriId: null, kalemler: [{ ad: 'Deneme serbest', birim: 'adet', miktar: '1', aciklama: '' }],
    });
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };
  const inceleme = async (id: string) => {
    const r = await istek(c.sa, 'GET', '/satin-alma-taleplerim?kapsam=hepsi&sinir=500');
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as TaleplerimCevabi).talepler.find((x) => x.id === id)?.inceleme;
  };
  const incele = async (cerez: string, id: string) => istek(cerez, 'POST', `/satin-alma-talepleri/${id}/incele`);

  before(async () => {
    ortam = await testVeritabaniKur('satin_alma_talep_statusu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.talep = await kisiKur('talep', ['satin-alma.talep-ac']);
    c.sa = await kisiKur('satinalma', ['satin-alma.talep-ac', 'satin-alma.oku', 'satin-alma.yaz']);
    c.sa2 = await kisiKur('satinalma2', ['satin-alma.oku', 'satin-alma.yaz']);
    c.okur = await kisiKur('okur', ['satin-alma.oku']);
  });
  after(async () => { await ortam?.kaldir(); });

  test('yeni talep Talepte; satın almacı açınca İşlemde ve Geçmiş satırı; ikinci kişi ve ikinci açılış ilkini bozmaz', async () => {
    const t = await talepAc(c.talep);
    assert.deepEqual(await inceleme(t.id), { durum: 'talepte', gecikmeGun: null, inceleyenAdi: null, zaman: null });
    const ilk = await incele(c.sa, t.id);
    assert.deepEqual([ilk.statusCode, ilk.json()], [200, { islendi: true }]);
    const i = await inceleme(t.id);
    assert.deepEqual([i?.durum, i?.inceleyenAdi, typeof i?.zaman], ['islemde', 'Deneme satinalma', 'string']);
    for (const cerez of [c.sa2, c.sa]) assert.deepEqual((await incele(cerez, t.id)).json(), { islendi: false });
    assert.deepEqual(await inceleme(t.id), i);
    const gecmis = await ortam!.sahip.sorgu<{ metin: string }>('SELECT metin FROM satin_alma_hareket WHERE talep_id = $1 AND metin LIKE $2', [t.id, 'İşleme alındı%']);
    assert.deepEqual(gecmis.map((x) => x.metin), ['İşleme alındı: Deneme satinalma']);
    // Sürüm değişmez: satın almacının açık formu 409 almaz.
    assert.equal((await ortam!.sahip.tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [t.id]))!.surum, t.surum);
    // 4540 (6): listede talebin sayı kimliği gelir (Logo rozeti bununla sorulur).
    const r = await istek(c.sa, 'GET', '/satin-alma-taleplerim?kapsam=hepsi&sinir=500');
    const sayi = (await ortam!.sahip.tek<{ sayi: number }>('SELECT sayi_id AS sayi FROM satin_alma_talep WHERE id = $1', [t.id]))!.sayi;
    assert.equal((r.json() as TaleplerimCevabi).talepler.find((x) => x.id === t.id)?.sayi, sayi);
  });

  test('yalnız okuyan ve talep eden incele ucunda 403; yönetici (bayraklı rol) 200 ama işleme almaz; olmayan talep 404', async () => {
    const t = await talepAc(c.talep);
    for (const cerez of [c.okur, c.talep]) assert.equal((await incele(cerez, t.id)).statusCode, 403);
    assert.deepEqual((await incele(c.yonetici, t.id)).json(), { islendi: false });
    assert.equal((await inceleme(t.id))?.durum, 'talepte');
    assert.equal((await incele(c.sa, crypto.randomUUID())).statusCode, 404);
  });

  test('süre (ayar, iş günü) dolunca İşleme alınmadı ve gecikme günü; süre uzayınca Talepte; satın almacının açtığı talep İşlemde başlar', async () => {
    const t = await talepAc(c.talep);
    await ortam!.sahip.sorgu("UPDATE satin_alma_talep SET durum_zamani = durum_zamani - interval '20 days' WHERE id = $1", [t.id]);
    const gec = await inceleme(t.id);
    assert.equal(gec?.durum, 'isleme_alinmadi');
    assert.ok((gec?.gecikmeGun ?? 0) >= 1, JSON.stringify(gec));
    await ortam!.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.hatirlatma-taslak-bekliyor', '60'::jsonb, $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [yoneticiId]);
    assert.deepEqual(await inceleme(t.id), { durum: 'talepte', gecikmeGun: null, inceleyenAdi: null, zaman: null });
    await ortam!.sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'satin-alma.hatirlatma-taslak-bekliyor'");
    const kendi = await talepAc(c.sa);
    assert.deepEqual([(await inceleme(kendi.id))?.durum, (await inceleme(kendi.id))?.inceleyenAdi], ['islemde', 'Deneme satinalma']);
  });

  test('6.1: başkasının açtığı talep satın almaya "yeni satın alma talebi" görevi düşürür (açan almaz, e-posta varsayılan kapalı, başlıkta yalnız talep no); işleme alınınca kapanır; satın almacının açtığında görev yok', async () => {
    const t = await talepAc(c.talep);
    const gorev = () => ortam!.sahip.sorgu<{ kisi: string; baslik: string; yapildi: boolean }>(
      `SELECT k.kullanici_adi AS kisi, b.baslik, b.yapildi IS NOT NULL AS yapildi FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id
        WHERE b.tur = 'satin-alma.talep-acildi' AND b.tekil_anahtar = $1 ORDER BY 1`, [`satin-alma.talep-acildi:${t.id}`]);
    const ilk = await gorev();
    assert.ok(ilk.some((x) => x.kisi === 'satinalma'), JSON.stringify(ilk));
    assert.ok(!ilk.some((x) => x.kisi === 'talep' || x.kisi === 'okur'), 'açan ve yalnız okuyan almaz');
    assert.ok(ilk.every((x) => x.baslik === `${t.no}: yeni satın alma talebi` && !x.yapildi));
    assert.equal((await ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_eposta_kuyrugu WHERE tur = 'satin-alma.talep-acildi'"))!.n, 0);
    assert.deepEqual((await incele(c.sa, t.id)).json(), { islendi: true });
    assert.ok((await gorev()).every((x) => x.yapildi), 'işleme alınınca görev kapanır');
    const kendi = await talepAc(c.sa);
    assert.equal((await ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'satin-alma.talep-acildi' AND tekil_anahtar = $1", [`satin-alma.talep-acildi:${kendi.id}`]))!.n, 0);
  });

  const gorevler = (id: string) => ortam!.sahip.sorgu<{ kisi: string; baslik: string; metin: string | null; yapildi: boolean }>(
    `SELECT k.kullanici_adi AS kisi, b.baslik, b.metin, b.yapildi IS NOT NULL AS yapildi FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id
      WHERE b.tur = 'satin-alma.talep-acildi' AND b.tekil_anahtar = $1 ORDER BY 1`, [`satin-alma.talep-acildi:${id}`]);

  test('6.1 (Test D6): tür varsayılanı ekran ve e-posta kapalı; görev başlığı yalnız talep no, metin yok', async () => {
    assert.deepEqual(BILDIRIM_TURLERI['satin-alma.talep-acildi'].varsayilan, { mesaj: false, eposta: false });
    const t = await talepAc(c.talep);
    const g = await gorevler(t.id);
    assert.ok(g.length > 0);
    assert.deepEqual(g.map((x) => [x.baslik, x.metin]), g.map(() => [`${t.no}: yeni satın alma talebi`, null]));
  });

  test('6.1 (Test D6): taslak talep iptal edilince ve birleştirilince talep-acildi görevi kapanır', async () => {
    const iptalEdilen = await talepAc(c.talep);
    assert.ok((await gorevler(iptalEdilen.id)).every((x) => !x.yapildi));
    const acilis = (await istek(c.sa, 'GET', '/satin-alma-acilis')).json() as AcilisCevabi;
    const tam = acilis.talepler.find((x) => x.id === iptalEdilen.id)!;
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...govde } = tam;
    const iptal = await istek(c.sa, 'POST', `/satin-alma-talepleri/${tam.id}/kaydet`, { ...govde, durum: 'iptal', iptalNedeni: 'Deneme iptal' });
    assert.equal(iptal.statusCode, 200, iptal.body);
    const ig = await gorevler(iptalEdilen.id);
    assert.ok(ig.length > 0 && ig.every((x) => x.yapildi), 'iptal edilen talebin görevi kapanır');

    const [a, b] = [await talepAc(c.talep), await talepAc(c.talep)];
    const birlesik = await istek(c.sa, 'POST', '/satin-alma-talepleri/birlestir', { id: crypto.randomUUID(), talepIdleri: [a.id, b.id] });
    assert.equal(birlesik.statusCode, 200, birlesik.body);
    for (const x of [a, b]) {
      const g = await gorevler(x.id);
      assert.ok(g.length > 0 && g.every((y) => y.yapildi), 'birleşen kaynak talebin görevi kapanır');
    }
  });
});
