import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { siralamaSayfalariniDene } from '#cekirdek/test-siralama.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { alarmListeSorgusu, engelListeSorgusu, girisListeSorgusu, oturumListeSorgusu, retListeSorgusu } from '#paylasilan/sozlesme/guvenlik.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { alarmListesi, engelListesi, girisler, oturumlar, reddedilenIstekler } from './servis.ts';

describe('güvenlik listelerinin sıralaması (4814, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };
  const ekle = async (sql: string, p: unknown[]) => Number((await o().sahip.tek<{ id: string }>(`${sql} RETURNING id`, p))!.id);
  const GUNLER = ['2026-01-02T00:00:00Z', '2026-01-03T00:00:00Z', '2026-01-01T00:00:00Z'];
  const kisiler: number[] = [];

  before(async () => {
    ortam = await testVeritabaniKur('guvenlik_siralama');
    for (const [ad, kullaniciAdi] of [['Deneme Zeynep', 'grs-z'], ['Deneme Çınar', 'grs-c'], ['Deneme Ufuk', 'grs-u']] as const) {
      kisiler.push(await o().vt.tx((db) => yoneticiOlustur(db, { ad, kullaniciAdi, parola: 'dogru-parola-1' })));
    }
  });
  after(async () => { await ortam?.kaldir(); });

  test('alarmlar: sıra istenmezse önce önem; "Son görülme" iki yönde yalnız zamana bakar', async () => {
    const id: number[] = [];
    for (const [i, onem] of (['orta', 'yuksek', 'kritik'] as const).entries()) {
      id.push(await ekle("INSERT INTO guvenlik_alarmi (sinyal, onem, kullanici_adi, gozlenen_sayi, ilk_goruldu, son_goruldu) VALUES ('hedefli-hesap', $1, $2, 1, $3, $3)", [onem, `orn-${String(i)}`, GUNLER[i]]));
    }
    const oku = (s: Record<string, unknown>) => o().vt.tx(async (db) => (await alarmListesi(db, alarmListeSorgusu.parse(s))).satirlar.map((a) => a.id));
    assert.deepEqual(await oku({}), [id[2], id[1], id[0]]);
    assert.deepEqual(await oku({ sirala: 'son' }), [id[2], id[0], id[1]]);
    assert.deepEqual(await oku({ sirala: 'son', yon: 'azalan' }), [id[1], id[0], id[2]]);
    await siralamaSayfalariniDene(['son'] as const, id, (s) => o().vt.tx((db) => alarmListesi(db, alarmListeSorgusu.parse(s))));
  });

  test('reddedilen istekler ve giriş denemeleri zamana göre iki yönde dizilir; varsayılan en yeni üstte', async () => {
    const ret: number[] = [];
    const giris: number[] = [];
    for (const [i, zaman] of GUNLER.entries()) {
      ret.push(await ekle("INSERT INTO guvenlik_red_olayi (zaman, neden, yontem, yol) VALUES ($1, 'adres-yok', 'GET', $2)", [zaman, `/orn-${String(i)}`]));
      giris.push(await ekle("INSERT INTO giris_denemesi (kullanici_adi, sonuc, zaman) VALUES ($2, 'hatali', $1)", [zaman, `orn-siralama-${String(i)}`]));
    }
    const retOku = (s: Record<string, unknown>) => o().vt.tx((db) => reddedilenIstekler(db, retListeSorgusu.parse({ ara: '/orn-', ...s })));
    const girisOku = (s: Record<string, unknown>) => o().vt.tx((db) => girisler(db, girisListeSorgusu.parse({ ara: 'orn-siralama', ...s })));
    for (const [idler, oku] of [[ret, retOku], [giris, girisOku]] as const) {
      const sira = async (s: Record<string, unknown>) => (await oku(s)).satirlar.map((x) => x.id);
      assert.deepEqual(await sira({}), [idler[1], idler[0], idler[2]]);
      assert.deepEqual(await sira({ sirala: 'zaman' }), [idler[2], idler[0], idler[1]]);
      assert.deepEqual(await sira({ sirala: 'zaman', yon: 'azalan' }), [idler[1], idler[0], idler[2]]);
      await siralamaSayfalariniDene(['zaman'] as const, idler, oku);
    }
  });

  test('otomatik engeller başlangıç ve bitişe göre dizilir', async () => {
    const id: number[] = [];
    for (const [i, bitis] of ['2026-03-01T00:00:00Z', '2026-02-01T00:00:00Z', '2026-04-01T00:00:00Z'].entries()) {
      id.push(await ekle("INSERT INTO guvenlik_engeli (kural, kip, kapsam, ip, sayi, basladi, bitis) VALUES ('cok-ad', 'engelle', 'giris', $1, 5, $2, $3)", [`10.0.0.${String(i + 1)}`, GUNLER[i], bitis]));
    }
    const oku = (s: Record<string, unknown>) => o().vt.tx((db) => engelListesi(db, engelListeSorgusu.parse({ gorunum: 'hepsi', ...s })));
    const sira = async (s: Record<string, unknown>) => (await oku(s)).satirlar.map((x) => x.id);
    assert.deepEqual(await sira({}), [id[1], id[0], id[2]]);
    assert.deepEqual(await sira({ sirala: 'basladi' }), [id[2], id[0], id[1]]);
    assert.deepEqual(await sira({ sirala: 'bitis' }), [id[1], id[0], id[2]]);
    await siralamaSayfalariniDene(['basladi', 'bitis'] as const, id, oku);
  });

  test('açık oturumlar kişi adına Türkçe, cihaza sayı değeriyle dizilir; cihazı bilinmeyen sonda', async () => {
    const id: number[] = [];
    for (const [i, ip] of ['10.0.0.10', '10.0.0.9', null].entries()) {
      id.push(await ekle(
        "INSERT INTO oturum (anahtar_ozeti, kisi_id, ip, acildi, son_gorulme) VALUES ($1, $2, $3, now() - make_interval(mins => $4), now() - make_interval(mins => $4))",
        [String(i).repeat(64), kisiler[i], ip, [2, 1, 3][i]]));
    }
    const oku = (s: Record<string, unknown>) => o().vt.tx((db) => oturumlar(db, { cerez: () => null }, oturumListeSorgusu.parse(s)));
    const sira = async (s: Record<string, unknown>) => (await oku(s)).satirlar.map((x) => x.id);
    assert.deepEqual(await sira({}), [id[1], id[0], id[2]]);
    assert.deepEqual(await sira({ sirala: 'kisi' }), [id[1], id[2], id[0]]);
    assert.deepEqual(await sira({ sirala: 'ip' }), [id[1], id[0], id[2]]);
    assert.deepEqual(await sira({ sirala: 'ip', yon: 'azalan' }), [id[0], id[1], id[2]]);
    assert.deepEqual(await sira({ sirala: 'acildi' }), [id[2], id[0], id[1]]);
    await siralamaSayfalariniDene(['kisi', 'acildi', 'son', 'ip'] as const, id, oku);
  });
});
