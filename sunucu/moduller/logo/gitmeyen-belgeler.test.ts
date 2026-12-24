import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { GitmeyenBelgelerCevabi, LogoGidenIzlemeCevabi } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { duzeltilebilenTurler, GIDEN_KAYNAGI } from './giden-kaydi.ts';
import { gitmeyenNedeni, SONUCU_BILINMIYOR } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
const KART = ['malzeme', 'hizmet', 'malzeme-guncelleme'];
const SATIN_ALMA = ['siparis', 'siparis-guncelleme', 'siparis-kapatma', 'siparis-bekletme', 'siparis-iptal', 'karsilama', 'siparis-grubu', 'siparis-grubu-iptal', 'talep'];
const SATIS = ['siparisler-teklifi', 'siparisler-siparisi'];
const FISLER = ['sarf-fisi', 'uretim-girisi', 'fire-fisi', 'ambar-fisi', 'sayim-fazlasi', 'sayim-eksigi'];

test('GB-1 düzeltilebilen türler: kart, satın alma, satış ve proje kendi yazma işlemiyle; fişler ve kaynağı olmayan tür kimsenin değildir', () => {
  const t = (...i: Parameters<typeof duzeltilebilenTurler>[0]) => duzeltilebilenTurler(i).sort();
  assert.deepEqual(t('malzemeler.yaz'), [...KART].sort());
  assert.deepEqual(t('satin-alma.yaz'), [...SATIN_ALMA].sort());
  assert.deepEqual(t('satin-alma.fatura-bagla'), [...SATIN_ALMA].sort());
  assert.deepEqual(t('siparisler.yaz'), [...SATIS].sort());
  assert.deepEqual(t('projeler.yaz'), ['proje']);
  assert.deepEqual(t('satin-alma.oku', 'siparisler.oku', 'sayfa.stok', 'logo.giden-oku'), [], 'okuyan düzelten değildir');
  const hepsi = t('malzemeler.yaz', 'satin-alma.yaz', 'siparisler.yaz', 'projeler.yaz', 'ayarlar.yaz');
  assert.deepEqual(Object.keys(GIDEN_KAYNAGI).filter((k) => !(hepsi as string[]).includes(k)).sort(),
    [...FISLER, 'devreye-sarf', 'devreye-giris', 'satis-teklifi', 'satis-siparisi', 'satin-alma-irsaliyesi', 'satis-irsaliyesi', 'konsinye-irsaliyesi'].sort());
});

test('GB-2 duran belgenin nedeni sınıftır; Logo\'ya yazılıp yazılmadığı bilinmeyen belge "düzeltin" demez', () => {
  for (const [hata, neden] of [
    ['Logo reddetti: cari hesap bulunamadı', 'cari'], ['Birim seti yok', 'birim'], ['Malzeme kartı bulunamadı', 'kart'], ['Hizmet kartının yönü boş', 'hizmet-yonu'],
    ['Logo yardımcısı güncellenmeli: malzeme', 'diger'], ['Belge satırları tutmuyor (cari 1)', 'diger'], ['Beklenmeyen hata', 'diger'], [null, 'diger'], [`${SONUCU_BILINMIYOR} Malzeme.`, 'belirsiz'],
  ] as const) assert.equal(gitmeyenNedeni(hata), neden, String(hata));
});

describe('Logo\'ya gitmeyen kendi belgeleri (4947 madde 23 a, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerez = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const oku = async (rol: string) => app.inject({ method: 'GET', url: '/api/logo/gitmeyen-belgeler', headers: { cookie: cerez.get(rol)! } });
  const cevap = async (rol: string) => { const c = await oku(rol); assert.equal(c.statusCode, 200, c.body); return c.json<GitmeyenBelgelerCevabi>(); };
  const turler = async (rol: string) => [...new Set((await cevap(rol)).belgeler.map((b) => b.belge))].sort();
  const ekle = (tur: string, no: number, hata = 'Logo reddetti: cari 120.ORN bulunamadı', sonuc = 'reddedildi') => vt().sorgu(
    `INSERT INTO ${[...FISLER, 'devreye-sarf', 'devreye-giris'].includes(tur) ? 'logo_malzeme_fisi_giden' : 'logo_giden'} (belge_turu, belge_no, deneme_sayisi, ardisik_hata, son_deneme, son_sonuc, son_hata, sonraki_deneme)
     VALUES ($1, $2, 3, 3, now(), $3, $4, NULL)`, [tur, no, sonuc, hata]);

  before(async () => {
    ortam = await testVeritabaniKur('gitmeyen');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await vt().sorgu("INSERT INTO rol (kod, ad) VALUES ('gb_logo_sayfasi', 'gb_logo_sayfasi')");
    await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, unnest(ARRAY['sayfa.logo', 'satin-alma.yaz', 'satin-alma.oku']) FROM rol WHERE kod = 'gb_logo_sayfasi'");
    // Kurulumdaki gerçek roller: yetki göçü ve matris burada birlikte sınanır.
    for (const rol of ['yonetici', 'satin_alma', 'satin_alma_muduru', 'muhasebe_finans', 'planlama_proje', 'depo', 'gb_logo_sayfasi']) {
      const kullaniciAdi = `gb-${rol.replaceAll('_', '-')}`;
      const id = await vt().tx((db) => yoneticiOlustur(db, { ad: `Deneme ${rol}`, kullaniciAdi, parola: PAROLA }));
      if (rol !== 'yonetici') await vt().sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = $2) WHERE kisi_id = $1', [id, rol]);
      const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(c.statusCode, 200, c.body);
      cerez.set(rol, String(c.headers['set-cookie']).split(';')[0] ?? '');
    }
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    await vt().sorgu('DELETE FROM logo_giden');
    await vt().sorgu('DELETE FROM logo_malzeme_fisi_giden');
  });

  test('GB-3 her rol yalnız düzeltebildiği türleri görür: satın alma satışı, muhasebe malzeme kartını, ikisi de projeyi ve stok fişini görmez; yönetici izlemesi hepsini görür', async () => {
    for (const [i, tur] of [...KART, ...SATIN_ALMA, ...SATIS, 'proje', ...FISLER].entries()) await ekle(tur, 100 + i);
    assert.deepEqual(await turler('satin_alma'), [...KART, ...SATIN_ALMA].sort());
    assert.deepEqual(await turler('satin_alma_muduru'), [...KART, ...SATIN_ALMA].sort());
    assert.deepEqual(await turler('muhasebe_finans'), [...SATIN_ALMA, ...SATIS].sort());
    const yonetici = await app.inject({ method: 'GET', url: '/api/logo/giden', headers: { cookie: cerez.get('yonetici')! } });
    assert.equal(yonetici.json<LogoGidenIzlemeCevabi>().belgeler.length, KART.length + SATIN_ALMA.length + SATIS.length + 1 + FISLER.length);
  });

  test('GB-4 cevap yalnız sözleşmedeki alanları taşır: Logo\'nun ham hatası, deneme bilgisi ve gönderme hakkı yoktur; bilinmeyen sonuç ayrı söylenir', async () => {
    await ekle('siparis', 1);
    await ekle('talep', 2, 'Zaman aşımı', 'belirsiz');
    await ekle('siparis-kapatma', 3, SONUCU_BILINMIYOR);
    const c = await oku('satin_alma');
    const { belgeler } = c.json<GitmeyenBelgelerCevabi>();
    assert.deepEqual(belgeler.map((b) => [b.belge, b.neden]).sort(), [['siparis', 'cari'], ['siparis-kapatma', 'belirsiz'], ['talep', 'belirsiz']]);
    for (const b of belgeler) assert.deepEqual(Object.keys(b).sort(), ['belge', 'belgeAdi', 'durum', 'eksikKartlar', 'islem', 'kayit', 'neden', 'no']);
    assert.doesNotMatch(c.body, /120\.ORN|Logo reddetti|Zaman aşımı|deneme|gonderilebilir|tutar/i);
  });

  test('GB-5 izin: üç rol dışında 403, Logo sayfası izni yetmez; gören rol yeniden gönderemez ve kontrol edemez, satır değişmez', async () => {
    for (const rol of ['planlama_proje', 'depo', 'gb_logo_sayfasi']) assert.equal((await oku(rol)).statusCode, 403, rol);
    await ekle('siparis', 1);
    await ekle('talep', 2, 'Zaman aşımı', 'belirsiz');
    const once = await vt().sorgu('SELECT * FROM logo_giden ORDER BY belge_no');
    for (const rol of ['satin_alma', 'satin_alma_muduru', 'muhasebe_finans']) {
      for (const [yol, govde] of [['giden/yeniden-gonder', { belgeler: [{ belge: 'siparis', no: 1 }] }], ['giden/kontrollu-gonder', { belge: 'talep', no: 2 }]] as const) {
        const c = await app.inject({ method: 'POST', url: `/api/logo/${yol}`, headers: { cookie: cerez.get(rol)!, 'istek-kimligi': randomUUID() }, payload: govde });
        assert.equal(c.statusCode, 403, `${rol} ${yol}: ${c.body}`);
      }
      assert.equal((await app.inject({ method: 'GET', url: '/api/logo/giden', headers: { cookie: cerez.get(rol)! } })).statusCode, 403, `${rol}: yönetici izlemesi`);
    }
    assert.deepEqual(await vt().sorgu('SELECT * FROM logo_giden ORDER BY belge_no'), once);
  });

  test('GB-6 süzme sınırdan öncedir: başka türde 501 eski belge kişinin belgesini listeden itmez', async () => {
    await vt().sorgu(`INSERT INTO logo_giden (belge_turu, belge_no, deneme_sayisi, ardisik_hata, son_deneme, son_sonuc, son_hata, sonraki_deneme)
      SELECT 'siparisler-siparisi', n, 1, 1, now() - interval '1 day', 'reddedildi', 'Deneme', NULL FROM generate_series(1, 501) n`);
    await ekle('talep', 7);
    const s = await cevap('satin_alma');
    assert.deepEqual([s.belgeler.map((b) => [b.belge, b.no]), s.kesildi], [[['talep', 7]], false]);
    const m = await cevap('muhasebe_finans');
    assert.deepEqual([m.belgeler.length, m.kesildi], [500, true]);
  });
});
