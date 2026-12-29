import assert from 'node:assert/strict';
import { createServer, type Server, type Socket } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import {
  epostaDefterCevabi, epostaDurumuCevabi, epostaOlayKopyalaCevabi, epostaOlayOnizlemeCevabi, epostaSablonlariCevabi, epostaTetikleyicileriCevabi, type EpostaTetikleyiciDegistirGovdesi,
} from '#paylasilan/sozlesme/bildirim-eposta.ts';
import { EPOSTA_OLAY_SABLONLARI } from '#paylasilan/sozlesme/eposta-olay-sablonlari.ts';
import { BILDIRIM_TURLERI, type BildirimTuru } from '#paylasilan/sozlesme/bildirim.ts';
import { KADEME_KAYNAK_ANAHTARLARI, kademeTuru } from '#paylasilan/sozlesme/kademe-sabitleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { bildirimGonder, bildirimKapat } from './disari.ts';
import { epostaTuru, eskiAyrintilariSil, type EpostaTuruSonucu } from './eposta.ts';
import type { EpostaAyrintiGirdisi } from './eposta-ayrinti.ts';
import { soketAc } from './posta.ts';
import { butunOlaylariVeEskiKademeleriAc } from './olay-anahtari.ts';

const PAROLA = 'dogru-parola-1';
const ONAY: BildirimTuru = 'satin-alma.talep-onay-bekliyor';
// Kayda bağlı tür (alan işlemi yok): yalnız adıyla verilen kişi alır; e-posta varsayılanı kapalı, testte açılır.
const TUR: BildirimTuru = 'satin-alma.talep-onaylandi';
// Satın alma ve kaliteyi okumayan rol: e-postada firma adını görmez.
const FIRMASIZ_ROL = 'orn_firmasiz';
const ACIL: BildirimTuru = 'istasyonlar.makine-durdu';
interface Cevap<T = unknown> { durum: number; govde: T }

// Sahte kurum içi posta sunucusu (127.0.0.1, şifresiz): gelen her iletiyi alıcısıyla kaydeder; RCPT yanıtı testte değişir.
const posta = { rcpt: '250 tamam', iletiler: [] as { alici: string; veri: string }[] };
function sahteSunucu(): Promise<{ sunucu: Server; kapi: number }> {
  const sunucu = createServer((s: Socket) => {
    let tampon = '';
    let veriKipi = false;
    let alici = '';
    s.write('220 deneme\r\n');
    s.on('data', (d) => {
      tampon += d.toString('utf8');
      for (;;) {
        if (veriKipi) {
          const son = tampon.indexOf('\r\n.\r\n');
          if (son < 0) return;
          posta.iletiler.push({ alici, veri: tampon.slice(0, son) });
          tampon = tampon.slice(son + 5);
          veriKipi = false;
          s.write('250 alindi\r\n');
          continue;
        }
        const i = tampon.indexOf('\r\n');
        if (i < 0) return;
        const satir = tampon.slice(0, i);
        tampon = tampon.slice(i + 2);
        const k = satir.slice(0, 4).toUpperCase();
        if (k === 'EHLO') s.write('250-deneme\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n');
        else if (k === 'AUTH') s.write('235 tamam\r\n');
        else if (k === 'MAIL') s.write('250 tamam\r\n');
        else if (k === 'RCPT') { alici = /<(.*)>/.exec(satir)?.[1] ?? ''; s.write(`${posta.rcpt}\r\n`); }
        else if (k === 'DATA') { veriKipi = true; s.write('354 basla\r\n'); }
        else if (k === 'QUIT') { s.write('221 hoscakal\r\n'); s.end(); }
        else s.write('502 yok\r\n');
      }
    });
  });
  return new Promise((coz) => {
    sunucu.listen(0, '127.0.0.1', () => {
      const a = sunucu.address();
      coz({ sunucu, kapi: typeof a === 'object' && a !== null ? a.port : 0 });
    });
  });
}

// Gövde base64'tür: düz metin parçası çözülerek okunur.
const metinParcasi = (veri: string): string => {
  const e = /Content-Type: text\/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/i.exec(veri);
  return Buffer.from((e?.[1] ?? '').replace(/\r\n/g, ''), 'base64').toString('utf8');
};
const konuBasligi = (veri: string): string => {
  const ham = /^Subject: (.*)$/m.exec(veri.replace(/\r\n[ \t]/g, ' '))?.[1] ?? '';
  return ham.replace(/=\?UTF-8\?B\?([^?]*)\?=\s?/g, (_, b: string) => Buffer.from(b, 'base64').toString('utf8')).trim();
};

describe('bildirim e-postası (ADR 0015, 3397; gerçek PostgreSQL, sahte posta sunucusu)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sunucu: Server | undefined;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sayac = 0;
  let yerelHat = { sunucu: '127.0.0.1', kapi: 0, guvenlik: 'yok' as const };
  const uyarilar: string[] = [];
  const gunluk: Gunluk = { uyar: (m) => { uyarilar.push(m); }, hata: () => undefined };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): number => {
    const id = kisiler.get(ad);
    if (id === undefined) throw new Error(`kişi yok: ${ad}`);
    return id;
  };
  const rolNo = async (kod: string): Promise<number> => {
    const r = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]);
    if (!r) throw new Error(`rol yok: ${kod}`);
    return r.id;
  };

  async function istek<T = unknown>(ad: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = ad === null ? {} : { cookie: cerezler.get(ad) ?? '' };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function tamam<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, ad = 'yonetici'): Promise<T> {
    const c = await istek<T>(ad, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde;
  }
  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function personel(kisiId: number, eposta: string | null): Promise<void> {
    const im = await o().sahip.tek<{ id: number }>('SELECT id FROM is_merkezi ORDER BY id LIMIT 1');
    await o().sahip.sorgu(
      `INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, is_merkezi_id, eposta, olusturan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'Ad', 'Deneme', $2, $3, $4, $5, $5)`, [`dnm_eposta_${String(++sayac)}`, kisiId, im?.id, eposta, kim('yonetici')]);
  }
  async function kisiEkle(kullaniciAdi: string, rolKodu: string, eposta: string | null): Promise<void> {
    const rol = await rolNo(rolKodu);
    const yoneticiRolu = await rolNo('yonetici');
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, kim('yonetici'), yeni, rol);
      await rolAl(db, kim('yonetici'), yeni, yoneticiRolu);
      return yeni;
    });
    kisiler.set(kullaniciAdi, id);
    if (eposta !== undefined) await personel(id, eposta);
    await giris(kullaniciAdi);
  }

  const ayar = (anahtar: string, deger: unknown): Promise<unknown> => tamam('POST', `/ayarlar/${anahtar}/degistir`, { deger });
  async function tetikle(tur: BildirimTuru, g: Partial<EpostaTetikleyiciDegistirGovdesi>): Promise<Cevap> {
    const t = epostaTetikleyicileriCevabi.parse(await tamam('GET', '/bildirimler/eposta/tetikleyiciler')).satirlar.find((r) => r.tur === tur);
    assert.ok(t);
    return istek('yonetici', 'POST', `/bildirimler/eposta/tetikleyiciler/${tur}/degistir`, {
      eposta: t.eposta, zaman: t.zaman, tekrarGun: t.tekrarGun, tekrarEnCok: t.tekrarEnCok, yukseltGun: t.yukseltGun,
      yukseltRolIdleri: t.yukseltRolIdleri, yukseltKisiIdleri: t.yukseltKisiIdleri, surum: t.surum, ...g,
    });
  }
  const gonder = (tur: BildirimTuru, alicilar: string[], ek: { kayitNo?: string; ayrinti?: EpostaAyrintiGirdisi; kaynak?: string; adiyla?: true } = {}): Promise<number> => o().vt.tx((db) => bildirimGonder(db, {
    tur, kayitNo: ek.kayitNo ?? `ORN-TLP-${String(++sayac).padStart(4, '0')}`, baslik: 'Olay: Gizli serbest başlık', ...(ek.ayrinti === undefined ? {} : { eposta: { ayrinti: ek.ayrinti } }), metin: 'Gizli serbest metin', kaynakKimlik: ek.kaynak ?? `k${String(++sayac)}`,
    yol: tur === ACIL ? '/istasyonlar' : tur === ONAY ? '/satin-alma/onaylar' : '/taleplerim', kisiler: alicilar.map(kim), yalnizKisiler: tur !== TUR && ek.adiyla !== true,
  }));
  const tur = async (): Promise<EpostaTuruSonucu> => {
    const r = await epostaTuru(o().vt, gunluk);
    assert.ok(!('durum' in r), JSON.stringify(r));
    return r;
  };
  const kuyruk = (): Promise<{ id: number; kisiId: number | null; kademe: number; tekrarNo: number; ozet: boolean; deneme: number; gelecek: boolean }[]> =>
    o().sahip.sorgu(`SELECT id, kisi_id AS "kisiId", kademe, tekrar_no AS "tekrarNo", ozet, deneme, zamani > now() AS gelecek
                       FROM bildirim_eposta_kuyrugu ORDER BY id`);
  const zamaniGelsin = (): Promise<unknown> => o().sahip.sorgu("UPDATE bildirim_eposta_kuyrugu SET zamani = now() - interval '1 second'");
  let sonDefter = 0;
  const yeniDefter = async (): Promise<{ kisiId: number | null; tur: string; sonuc: string; neden: string | null; kayitNo: string | null }[]> => {
    const r = await o().sahip.sorgu<{ id: number; kisiId: number | null; tur: string; sonuc: string; neden: string | null; kayitNo: string | null }>(
      'SELECT id, kisi_id AS "kisiId", tur, sonuc, neden, kayit_no AS "kayitNo" FROM bildirim_eposta_defteri WHERE id > $1 ORDER BY id', [sonDefter]);
    sonDefter = r.at(-1)?.id ?? sonDefter;
    return r.map(({ id: _, ...x }) => x);
  };

  before(async () => {
    const f = await sahteSunucu();
    sunucu = f.sunucu;
    yerelHat = { ...yerelHat, kapi: f.kapi };
    Object.assign(process.env, {
      TMIV2_POSTA_SUNUCUSU: `127.0.0.1:${String(f.kapi)}`, TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok',
    });
    ortam = await testVeritabaniKur('eposta');
    // 3478: olaylar varsayılan kapalıdır; bu dosya 3478'den önceki gibi açık olaylarla çalışır.
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    await ortam.sahip.sorgu("INSERT INTO is_merkezi (kod, ad) VALUES ('TEMEP', 'Deneme Merkezi')");
    await personel(kim('yonetici'), 'yonetici@ornek.local');
    await kisiEkle('mudur', 'mudur', 'Mudur@Ornek.Local');
    await kisiEkle('adressiz', 'mudur', null);
    await kisiEkle('disari', 'mudur', 'disari@baska.com');
    await kisiEkle('kalite', 'kalite', 'kalite@ornek.local');
    await kisiEkle('operator', 'operator', 'operator@ornek.local');
    await ortam.sahip.sorgu("WITH r AS (INSERT INTO rol (kod, ad) VALUES ($1, 'ORN Firmasız') RETURNING id) INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.oku' FROM r", [FIRMASIZ_ROL]);
    await kisiEkle('firmasiz', FIRMASIZ_ROL, 'firmasiz@ornek.local');
    // Varsayılan kip dış servis (3397-4 a); test kurum içi sahte sunucuyla koşar.
    await ayar('bildirim.eposta-kipi', 'kurum-ici');
    // Sessiz saat yok (başlangıç = bitiş); sessiz saat testi kendisi açar.
    await ayar('bildirim.eposta-sessiz-baslangic', 0);
    await ayar('bildirim.eposta-sessiz-bitis', 0);
    assert.equal((await tetikle(TUR, { eposta: true })).durum, 200);
  });
  beforeEach(async () => {
    posta.rcpt = '250 tamam';
    posta.iletiler.length = 0;
    await o().sahip.sorgu('DELETE FROM bildirim_eposta_kuyrugu');
    await yeniDefter();
  });
  after(async () => {
    await app?.close();
    await ortam?.kaldir();
    sunucu?.close();
  });

  test('yönetim uçları bildirim.eposta-yonet ister: oturumsuz 401, yetkisiz 403, yönetici 200', async () => {
    for (const [y, yol] of [['GET', '/bildirimler/eposta/durum'], ['GET', '/bildirimler/eposta/sablonlar'], ['GET', '/bildirimler/eposta/tetikleyiciler'],
      ['GET', '/bildirimler/eposta/defter'], ['POST', '/bildirimler/eposta/sina']] as const) {
      assert.equal((await istek(null, y, yol, y === 'POST' ? {} : undefined)).durum, 401, yol);
      assert.equal((await istek('mudur', y, yol, y === 'POST' ? {} : undefined)).durum, 403, yol);
    }
    assert.equal((await istek('mudur', 'POST', '/bildirimler/eposta/deneme', {})).durum, 403);
    assert.equal((await istek('mudur', 'POST', `/bildirimler/eposta/tetikleyiciler/${TUR}/degistir`, {
      eposta: false, zaman: 'hemen', tekrarGun: null, tekrarEnCok: null, yukseltGun: null, yukseltRolIdleri: [], yukseltKisiIdleri: [], surum: null,
    })).durum, 403);
    const d = epostaDurumuCevabi.parse(await tamam('GET', '/bildirimler/eposta/durum'));
    assert.equal(d.ortam, 'hazir');
    assert.equal(d.kip, 'kurum-ici');
    assert.equal(d.guvenlik, 'yok');
    assert.deepEqual(d.alanAdlari, ['ornek.local']);
    assert.equal(d.gonderen, 'mes@ornek.local');
    // Adressiz ve izinsiz alan adlı kişi.
    assert.equal(d.epostasizKisi, 2);
  });

  test('dış servis kipinde dış adres yoksa kanal tanımsızdır: kurum içi adres kullanılmaz, deneme ve sınama gitmez (3397-4 a)', async () => {
    await ayar('bildirim.eposta-kipi', 'dis-servis');
    try {
      const d = epostaDurumuCevabi.parse(await tamam('GET', '/bildirimler/eposta/durum'));
      assert.deepEqual({ ortam: d.ortam, kip: d.kip, adres: d.adres }, { ortam: 'tanimsiz', kip: 'dis-servis', adres: null });
      const deneme = await tamam('POST', '/bildirimler/eposta/deneme', {}) as { sonuc: string };
      assert.equal(deneme.sonuc, 'atlandi');
      const sina = await tamam('POST', '/bildirimler/eposta/sina', {}) as { tamam: boolean };
      assert.equal(sina.tamam, false);
      assert.equal(posta.iletiler.length, 0);
    } finally {
      await ayar('bildirim.eposta-kipi', 'kurum-ici');
    }
    assert.equal(epostaDurumuCevabi.parse(await tamam('GET', '/bildirimler/eposta/durum')).ortam, 'hazir');
  });

  test('ayar kapalıyken kuyruk birikir, gönderilmez; açılınca gider; metin ve izinsiz alıcı gitmez, operatör kuyruğa girmez', async () => {
    await ayar('bildirim.eposta', false);
    await gonder(TUR, ['mudur', 'adressiz', 'disari', 'operator'], { kayitNo: 'ORN-TLP-0042' });
    assert.equal((await kuyruk()).length, 3);
    assert.deepEqual(await epostaTuru(o().vt, gunluk), { durum: 'bekliyor', neden: 'E-posta gönderimi Sistem Ayarları\'nda kapalı' });
    assert.equal(posta.iletiler.length, 0);
    assert.equal(epostaDurumuCevabi.parse(await tamam('GET', '/bildirimler/eposta/durum')).kuyrukta, 3);

    await ayar('bildirim.eposta', true);
    assert.deepEqual(await tur(), { gonderilen: 1, hata: 0, atlanan: 2, ertelenen: 0 });
    assert.deepEqual(posta.iletiler.map((i) => i.alici), ['mudur@ornek.local']);
    const ileti = posta.iletiler[0]?.veri ?? '';
    assert.equal(konuBasligi(ileti), '[CORE MES] Satın alma talebin onaylandı · ORN-TLP-0042');
    const metin = metinParcasi(ileti);
    assert.match(metin, /Merhaba Deneme mudur/);
    assert.match(metin, /Kayıt no: ORN-TLP-0042/);
    assert.doesNotMatch(ileti + metin, /Gizli serbest metin/);
    assert.match(ileti, /Content-ID: <simge>/);
    assert.deepEqual(await yeniDefter(), [
      { kisiId: kim('mudur'), tur: TUR, sonuc: 'gonderildi', neden: null, kayitNo: 'ORN-TLP-0042' },
      { kisiId: kim('adressiz'), tur: TUR, sonuc: 'atlandi', neden: 'İK\'da iş e-postası yok', kayitNo: 'ORN-TLP-0042' },
      { kisiId: kim('disari'), tur: TUR, sonuc: 'atlandi', neden: 'Adres izinli alan adında değil', kayitNo: 'ORN-TLP-0042' },
    ].sort((a, b) => (a.kisiId ?? 0) - (b.kisiId ?? 0)));
    assert.deepEqual(await kuyruk(), []);
  });

  test('3478 (Risk K3): kapalı olay e-posta kuyruğuna girmez; kuyruktayken kapanan olayın e-postası gitmez, kuyruktan düşer', async () => {
    await gonder(TUR, ['mudur']);
    assert.equal((await kuyruk()).length, 1);
    await o().sahip.sorgu('UPDATE bildirim_olay_acik SET acik = false WHERE tur = $1', [TUR]);
    try {
      assert.deepEqual(await tur(), { gonderilen: 0, hata: 0, atlanan: 0, ertelenen: 0 });
      assert.equal(posta.iletiler.length, 0);
      assert.deepEqual(await kuyruk(), []);
      // 5046: onay sonucu kapalıyken de Gelenler'e yazılır, e-posta kuyruğuna girmez.
      assert.equal(await gonder(TUR, ['mudur']), 1);
      assert.deepEqual(await kuyruk(), []);
      // Görev sınıfı (onay bekliyor) kapalıyken yalnız Gelenler'e yazılır: e-posta kuyruğuna girmez.
      await o().sahip.sorgu('UPDATE bildirim_olay_acik SET acik = false WHERE tur = $1', [ONAY]);
      assert.equal(await gonder(ONAY, ['mudur']), 1);
      assert.deepEqual(await kuyruk(), []);
    } finally {
      await o().sahip.sorgu('UPDATE bildirim_olay_acik SET acik = true WHERE tur = ANY($1)', [[TUR, ONAY]]);
    }
  });

  test('defter yalnız eklenir ve sonuca göre süzülür', async () => {
    await ayar('bildirim.eposta', true);
    await gonder(TUR, ['adressiz']);
    await tur();
    const l = epostaDefterCevabi.parse(await tamam('GET', '/bildirimler/eposta/defter?sayfa=1&sonuc=atlandi'));
    assert.ok(l.satirlar.length > 0 && l.satirlar.every((s) => s.sonuc === 'atlandi'));
    assert.equal(l.satirlar[0]?.kisiAdi, 'Deneme adressiz');
    await assert.rejects(o().vt.tx((db) => db.sorgu('DELETE FROM bildirim_eposta_defteri')));
  });

  test('tetikleyici kapalıysa e-posta kuyruğa girmez; eski kişi tercihi satırı okunmaz (3435-1)', async () => {
    await ayar('bildirim.eposta', true);
    assert.equal((await tetikle(ONAY, { eposta: false })).durum, 200);
    await gonder(ONAY, ['mudur']);
    assert.equal((await kuyruk()).length, 0);
    assert.equal((await tetikle(ONAY, { eposta: true })).durum, 200);

    await o().sahip.sorgu(
      `INSERT INTO bildirim_tercihi (kisi_id, tur, mesaj, eposta) VALUES ($1, $2, false, false)
       ON CONFLICT (kisi_id, tur) DO UPDATE SET eposta = false`, [kim('yonetici'), ONAY]);
    await gonder(ONAY, ['yonetici', 'mudur']);
    assert.deepEqual((await kuyruk()).map((q) => q.kisiId).sort(), [kim('yonetici'), kim('mudur')].sort());
    await o().sahip.sorgu('DELETE FROM bildirim_tercihi WHERE kisi_id = $1 AND tur = $2', [kim('yonetici'), ONAY]);
  });

  test('tetikleyici doğrulaması: eksik tekrar, günsüz kademe, olmayan rol, eski sürüm', async () => {
    assert.equal((await tetikle(TUR, { tekrarGun: 2, tekrarEnCok: null })).durum, 400);
    assert.equal((await tetikle(TUR, { yukseltGun: null, yukseltRolIdleri: [await rolNo('kalite')] })).durum, 400);
    assert.equal((await tetikle(TUR, { yukseltGun: 1, yukseltRolIdleri: [999999] })).durum, 400);
    assert.equal((await tetikle(TUR, { yukseltGun: 1, yukseltKisiIdleri: [kim('mudur'), kim('mudur')] })).durum, 400);
    assert.equal((await tetikle(TUR, { yukseltGun: 1, yukseltKisiIdleri: [999999] })).durum, 400);
    assert.equal((await tetikle(TUR, {})).durum, 200);
    assert.equal((await tetikle(TUR, { surum: 1 })).durum, 409);
  });

  test('tekrar: iş açık kaldıkça en çok N kez; iş yapılınca tekrar düşer', async () => {
    await ayar('bildirim.eposta', true);
    assert.equal((await tetikle(TUR, { tekrarGun: 1, tekrarEnCok: 2 })).durum, 200);
    await gonder(TUR, ['mudur']);
    await tur();
    assert.deepEqual((await kuyruk()).map((q) => [q.tekrarNo, q.gelecek]), [[1, true]]);
    await zamaniGelsin();
    await tur();
    assert.deepEqual((await kuyruk()).map((q) => q.tekrarNo), [2]);
    await zamaniGelsin();
    await tur();
    assert.deepEqual(await kuyruk(), []);
    assert.equal(posta.iletiler.length, 3);

    posta.iletiler.length = 0;
    await gonder(TUR, ['mudur']);
    await tur();
    await o().sahip.sorgu("UPDATE bildirim_kaydi SET okundu = now() WHERE tur = $1 AND okundu IS NULL", [TUR]);
    await zamaniGelsin();
    await tur();
    assert.equal(posta.iletiler.length, 1);
    assert.deepEqual(await kuyruk(), []);
    assert.equal((await tetikle(TUR, { tekrarGun: null, tekrarEnCok: null })).durum, 200);
  });

  test('kademe: gün dolunca iş hâlâ açıksa seçilen role gider; iş kapandıysa gitmez', async () => {
    await ayar('bildirim.eposta', true);
    assert.equal((await tetikle(TUR, { yukseltGun: 2, yukseltRolIdleri: [await rolNo('kalite')] })).durum, 200);
    await gonder(TUR, ['mudur']);
    await tur();
    assert.deepEqual((await kuyruk()).map((q) => [q.kisiId, q.kademe, q.gelecek]), [[null, 1, true]]);
    await zamaniGelsin();
    await tur();
    assert.deepEqual(posta.iletiler.map((i) => i.alici), ['mudur@ornek.local', 'kalite@ornek.local']);
    assert.deepEqual(await kuyruk(), []);

    posta.iletiler.length = 0;
    await gonder(TUR, ['mudur']);
    await tur();
    await o().sahip.sorgu("UPDATE bildirim_kaydi SET okundu = now() WHERE tur = $1 AND okundu IS NULL", [TUR]);
    await zamaniGelsin();
    await tur();
    assert.deepEqual(posta.iletiler.map((i) => i.alici), ['mudur@ornek.local']);
    assert.deepEqual(await kuyruk(), []);
    assert.equal((await tetikle(TUR, { yukseltGun: null, yukseltRolIdleri: [] })).durum, 200);
  });

  test('3431 a: kuyruktan giden onay e-postası Onayla/Reddet bağlantısı, yükseltme cümlesi; kademe türü "Kademe n / 5" taşır', async () => {
    await ayar('bildirim.eposta', true);
    await ayar('bildirim.eposta-uygulama-adresi', 'http://10.0.0.5:4100');
    assert.equal((await tetikle(ONAY, { eposta: true, yukseltGun: 2, yukseltRolIdleri: [await rolNo('kalite')] })).durum, 200);
    await gonder(ONAY, ['mudur'], { kayitNo: 'ORN-TLP-0077' });
    await tur();
    const ilk = metinParcasi(posta.iletiler[0]?.veri ?? '');
    assert.match(ilk, /Onayla: http:\/\/10\.0\.0\.5:4100\/satin-alma\/onaylar\?eylem=onayla/);
    assert.match(ilk, /Reddet: http:\/\/10\.0\.0\.5:4100\/satin-alma\/onaylar\?eylem=reddet/);
    assert.match(ilk, /Kaydı aç: http:\/\/10\.0\.0\.5:4100\/satin-alma\/onaylar\n/);
    assert.match(ilk, /2 gün içinde kapanmazsa .+ rolü de alır\./);
    assert.match(ilk, /iletmek kimseye onay yetkisi vermez/);
    assert.match(konuBasligi(posta.iletiler[0]?.veri ?? ''), /^\[Onay\] /);
    await zamaniGelsin();
    await tur();
    assert.deepEqual(posta.iletiler.map((i) => i.alici), ['mudur@ornek.local', 'kalite@ornek.local']);
    assert.match(metinParcasi(posta.iletiler[1]?.veri ?? ''), /Bu kayıt 2 gündür kapanmadığı için sana da gönderildi\./);
    assert.equal((await tetikle(ONAY, { yukseltGun: null, yukseltRolIdleri: [] })).durum, 200);

    posta.iletiler.length = 0;
    const kademeli = kademeTuru(KADEME_KAYNAK_ANAHTARLARI[0], 3);
    assert.equal((await tetikle(kademeli, { eposta: true })).durum, 200);
    await o().vt.tx((db) => bildirimGonder(db, { tur: kademeli, kayitNo: 'ORN-KAD-0001', baslik: 'Olay: ORN-KAD-0001', metin: 'Gizli', kaynakKimlik: 'kad1', yol: BILDIRIM_TURLERI[kademeli].yol, kisiler: [kim('mudur')], yalnizKisiler: true }));
    await tur();
    const kademeMetni = metinParcasi(posta.iletiler[0]?.veri ?? '');
    assert.match(kademeMetni, /Kademe 3 \/ 5: Gecikti/);
    assert.doesNotMatch(kademeMetni, /Onayla:/);
    assert.match(kademeMetni, /Kayda git: /);
    assert.match(konuBasligi(posta.iletiler[0]?.veri ?? ''), /Kademe 3\/5\]/);
    await ayar('bildirim.eposta-uygulama-adresi', '');
  });

  // 4686
  const TEDARIKCI = 'ORN-Tedarik A';
  const ayrinti: EpostaAyrintiGirdisi = {
    varyant: 'teklif', firma: TEDARIKCI, sonTarih: '2026-12-30', oncelik: 'Acil', islemYapan: 'Deneme Yönetici',
    kalemler: { basliklar: ['Malzeme', 'Miktar'], satirlar: [{ kod: 'ORN-M-1', ad: 'ORN Mil', hucreler: ['12 adet'] }] },
  };
  const iletiler = () => new Map(posta.iletiler.map((i) => [i.alici, { konu: konuBasligi(i.veri), metin: metinParcasi(i.veri) }]));

  test('BIL-61, BIL-65: olay şablonu varyantla seçilir; firma yalnız onu görebilen alıcıda; yetki gönderim anında okunur; satır gidince ayrıntı kalmaz', async () => {
    await ayar('bildirim.eposta', true);
    await gonder(ONAY, ['mudur', 'firmasiz'], { kayitNo: 'ORN-TLP-0100', ayrinti, adiyla: true });
    await tur();
    const l = iletiler();
    for (const alici of ['mudur@ornek.local', 'firmasiz@ornek.local']) {
      assert.match(l.get(alici)?.konu ?? '', /Tedarikçi teklifi alındı, onay bekliyor · ORN-TLP-0100$/);
      assert.match(l.get(alici)?.metin ?? '', /ORN-M-1 \| ORN Mil \| 12 adet/);
      assert.match(l.get(alici)?.metin ?? '', /İhtiyaç tarihi: 30\.12\.2026/);
    }
    assert.match(l.get('mudur@ornek.local')?.metin ?? '', new RegExp(`Tedarikçi: ${TEDARIKCI}`));
    assert.doesNotMatch(l.get('firmasiz@ornek.local')?.metin ?? '', new RegExp(TEDARIKCI));
    assert.deepEqual(await kuyruk(), []);

    // Kuyruktayken yetkisini yitiren kişi.
    posta.iletiler.length = 0;
    await gonder(ONAY, ['mudur'], { ayrinti });
    const [mudur, firmasiz] = [await rolNo('mudur'), await rolNo(FIRMASIZ_ROL)];
    await o().vt.tx(async (db) => { await rolAta(db, kim('yonetici'), kim('mudur'), firmasiz); await rolAl(db, kim('yonetici'), kim('mudur'), mudur); });
    try {
      await tur();
      assert.match(iletiler().get('mudur@ornek.local')?.metin ?? '', /ORN Mil/);
      assert.doesNotMatch(iletiler().get('mudur@ornek.local')?.metin ?? '', new RegExp(TEDARIKCI));
    } finally {
      await o().vt.tx(async (db) => { await rolAta(db, kim('yonetici'), kim('mudur'), mudur); await rolAl(db, kim('yonetici'), kim('mudur'), firmasiz); });
    }
  });

  test('5370: çok kaydı duyuran e-postada Onayla ve Reddet yoktur, düğme listeyi açar, kayıt numarası yazılmaz; tek kayıtta düğmeler durur', async () => {
    const KART = 'malzemeler.kart-onay-bekliyor';
    await ayar('bildirim.eposta', true);
    await ayar('bildirim.eposta-uygulama-adresi', 'http://10.0.0.5:4100');
    assert.equal((await tetikle(KART, { eposta: true })).durum, 200);
    const satirlar = ['ORN-K-1', 'ORN-K-2'].map((kod) => ({ kod, ad: 'ORN Mil', hucreler: [] }));
    const yolla = (kayitNo: string, toplu: boolean) => o().vt.tx((db) => bildirimGonder(db, {
      tur: KART, kayitNo, baslik: `Onay bekleyen malzeme kartı: ${kayitNo}`, kaynakKimlik: kayitNo, yol: `/malzemeler?kart=${kayitNo}`, kisiler: [kim('yonetici')], yalnizKisiler: true,
      eposta: { ayrinti: { islemYapan: 'Deneme Depo' }, ...(toplu ? { toplu: { yol: '/malzemeler?onay=bekleyen', ayrinti: { varyant: 'toplu', islemYapan: 'Deneme Depo', kalemler: { basliklar: ['Malzeme'], satirlar } } } } : {}) },
    }));
    const ileti = async () => { posta.iletiler.length = 0; await tur(); assert.equal(posta.iletiler.length, 1); return [...iletiler().values()][0]!; };
    await yolla('ORN-K-1', true);
    const cok = await ileti();
    assert.match(cok.konu, /Malzeme kartları onay bekliyor$/);
    assert.match(cok.metin, /ORN-K-1 \| ORN Mil[\s\S]*ORN-K-2 \| ORN Mil/);
    assert.match(cok.metin, /Onay bekleyenleri aç: http:\/\/10\.0\.0\.5:4100\/malzemeler\?onay=bekleyen/);
    assert.doesNotMatch(cok.metin, /Onayla:|Reddet:|kart=/);
    await yolla('ORN-K-3', false);
    const tek = await ileti();
    assert.match(tek.konu, /Malzeme kartı açıldı, onay bekliyor · ORN-K-3$/);
    assert.match(tek.metin, /Onayla: .*kart=ORN-K-3[\s\S]*Reddet: /);
    await ayar('bildirim.eposta-uygulama-adresi', '');
  });

  test('BIL-65: üst kademe satırı ayrıntıyı taşır ve o alıcının yetkisiyle süzülür', async () => {
    await ayar('bildirim.eposta', true);
    assert.equal((await tetikle(ONAY, { eposta: true, yukseltGun: 2, yukseltRolIdleri: [await rolNo(FIRMASIZ_ROL)] })).durum, 200);
    await ayar('bildirim.eposta-uygulama-adresi', 'http://10.0.0.5:4100');
    await gonder(ONAY, ['mudur'], { kayitNo: 'ORN-TLP-0101', ayrinti });
    await tur();
    await zamaniGelsin();
    await tur();
    const ust = iletiler().get('firmasiz@ornek.local');
    assert.match(ust?.konu ?? '', /Tedarikçi teklifi alındı, onay bekliyor · ORN-TLP-0101$/);
    assert.match(ust?.metin ?? '', /ORN Mil/);
    assert.doesNotMatch(ust?.metin ?? '', new RegExp(TEDARIKCI));
    // BIL-67: olayın ekranını açamayan üst kademe alıcısının düğmesi ana sayfaya gider.
    assert.match(ust?.metin ?? '', /http:\/\/10\.0\.0\.5:4100\/\s/);
    assert.doesNotMatch(ust?.metin ?? '', /4100\/satin-alma/);
    await ayar('bildirim.eposta-uygulama-adresi', '');
    assert.equal((await tetikle(ONAY, { yukseltGun: null, yukseltRolIdleri: [] })).durum, 200);
  });

  test('BIL-65: günlük özetin satırları da alıcının yetkisiyle süzülür', async () => {
    await ayar('bildirim.eposta', true);
    await gonder(ONAY, ['mudur', 'firmasiz'], { kayitNo: 'ORN-TLP-0103', ayrinti, adiyla: true });
    await o().sahip.sorgu('UPDATE bildirim_eposta_kuyrugu SET ozet = true');
    await zamaniGelsin();
    await tur();
    const l = iletiler();
    assert.match(l.get('mudur@ornek.local')?.metin ?? '', new RegExp(`onay bekliyor · ORN-TLP-0103 · ${TEDARIKCI} · ORN Mil 12 adet`));
    assert.match(l.get('firmasiz@ornek.local')?.metin ?? '', /onay bekliyor · ORN-TLP-0103 · ORN Mil 12 adet/);
    assert.deepEqual(await kuyruk(), []);
  });

  test('BIL-65: dış posta servisinde firma ve kalem adı gitmez, kalem sayısı gider; yönetici açınca gider (varsayılan kapalı)', async () => {
    await ayar('bildirim.eposta', true);
    const ortamOnce = { ...process.env };
    Object.assign(process.env, { TMIV2_POSTA_DIS_SUNUCUSU: 'smtp.ornek-servis.com:465', TMIV2_POSTA_KULLANICI: 'mes@ornek.local', TMIV2_POSTA_PAROLA: 'deneme-parola' });
    delete process.env['TMIV2_POSTA_GUVENLIK'];
    await ayar('bildirim.eposta-kipi', 'dis-servis');
    // Bağlantı sahte sunucuya açılır: dış adrese hiç çıkılmaz.
    const disTur = async () => {
      posta.iletiler.length = 0;
      await gonder(ONAY, ['mudur'], { ayrinti });
      assert.deepEqual(await epostaTuru(o().vt, gunluk, (a) => { assert.equal(a.dis, true); return soketAc({ ...a, ...yerelHat }); }), { gonderilen: 1, hata: 0, atlanan: 0, ertelenen: 0 });
      return iletiler().get('mudur@ornek.local')?.metin ?? '';
    };
    try {
      const kapali = await disTur();
      assert.doesNotMatch(kapali, /ORN-Tedarik|ORN Mil|ORN-M-1/);
      assert.match(kapali, /Miktar: 1 kalem/);
      assert.match(kapali, /İhtiyaç tarihi: 30\.12\.2026/);
      await ayar('bildirim.eposta-dis-ayrinti', true);
      const acik = await disTur();
      assert.match(acik, /Tedarikçi: ORN-Tedarik A/);
      assert.match(acik, /ORN-M-1 \| ORN Mil \| 12 adet/);
      assert.doesNotMatch(acik, /Miktar: 1 kalem/);
    } finally {
      for (const d of ['TMIV2_POSTA_DIS_SUNUCUSU', 'TMIV2_POSTA_KULLANICI', 'TMIV2_POSTA_PAROLA', 'TMIV2_POSTA_GUVENLIK']) {
        if (ortamOnce[d] === undefined) delete process.env[d]; else process.env[d] = ortamOnce[d];
      }
      await ayar('bildirim.eposta-dis-ayrinti', false);
      await ayar('bildirim.eposta-kipi', 'kurum-ici');
    }
  });

  test('BIL-63: karar verilmiş görevin henüz gitmemiş ilk e-postası düşer; okunmuş haberin ilk e-postası gider', async () => {
    await ayar('bildirim.eposta', true);
    await gonder(ONAY, ['mudur'], { kaynak: 'kapanan-is' });
    await o().vt.tx((db) => bildirimKapat(db, { tur: ONAY, kaynakKimlik: 'kapanan-is' }));
    await gonder(TUR, ['mudur'], { kayitNo: 'ORN-TLP-0102' });
    await o().sahip.sorgu("UPDATE bildirim_kaydi SET okundu = now() WHERE tur = $1 AND okundu IS NULL", [TUR]);
    await tur();
    assert.deepEqual(posta.iletiler.map((i) => konuBasligi(i.veri)), ['[CORE MES] Satın alma talebin onaylandı · ORN-TLP-0102']);
    assert.deepEqual(await kuyruk(), []);
  });

  test('BIL-64: gönderilmeden bekleyen satırın firması ve kalemleri 7 gün sonra silinir, satır ve varyantı kalır; yeni satıra dokunulmaz', async () => {
    await ayar('bildirim.eposta', false);
    await gonder(ONAY, ['mudur'], { ayrinti });
    await gonder(ONAY, ['firmasiz'], { ayrinti, adiyla: true });
    await o().sahip.sorgu("UPDATE bildirim_eposta_kuyrugu SET olay_zamani = now() - interval '8 days' WHERE kisi_id = $1", [kim('mudur')]);
    await eskiAyrintilariSil(o().vt);
    const r = await o().sahip.sorgu<{ kisiId: number; a: Record<string, unknown> }>('SELECT kisi_id AS "kisiId", ayrinti AS a FROM bildirim_eposta_kuyrugu');
    const alanlar = new Map(r.map((x) => [x.kisiId, Object.keys(x.a).sort()]));
    assert.deepEqual(alanlar.get(kim('mudur')), ['islemYapan', 'oncelik', 'sonTarih', 'varyant']);
    assert.deepEqual(alanlar.get(kim('firmasiz')), ['firma', 'islemYapan', 'kalemler', 'oncelik', 'sonTarih', 'varyant']);
    await ayar('bildirim.eposta', true);
  });

  test('BIL-64: kuyruk nesne olmayan ve 16 KB üstü ayrıntıyı kabul etmez', async () => {
    await gonder(TUR, ['mudur']);
    for (const kotu of ['[]', JSON.stringify({ x: 'y'.repeat(17_000) })]) {
      await assert.rejects(o().sahip.sorgu('UPDATE bildirim_eposta_kuyrugu SET ayrinti = $1::jsonb', [kotu]), /bildirim_eposta_kuyrugu_ayrinti/);
    }
  });

  test('sessiz saatte acil olmayan bekler, acil gider', async () => {
    await ayar('bildirim.eposta', true);
    assert.equal((await tetikle(ACIL, { eposta: true })).durum, 200);
    const saat = Number(tesisSaati(Date.now()).slice(11, 13));
    await ayar('bildirim.eposta-sessiz-baslangic', saat);
    await ayar('bildirim.eposta-sessiz-bitis', (saat + 1) % 24);
    try {
      await gonder(TUR, ['mudur']);
      await gonder(ACIL, ['mudur']);
      const r = await tur();
      assert.equal(r.gonderilen, 1);
      assert.equal(r.ertelenen, 1);
      assert.match(konuBasligi(posta.iletiler[0]?.veri ?? ''), /Makine durdu/);
      assert.deepEqual((await kuyruk()).map((q) => q.gelecek), [true]);
    } finally {
      await ayar('bildirim.eposta-sessiz-baslangic', 0);
      await ayar('bildirim.eposta-sessiz-bitis', 0);
      assert.equal((await tetikle(ACIL, { eposta: false })).durum, 200);
    }
  });

  test('günlük üst sınırı aşan özet saatine kalır; özet kişi başına tek e-posta', async () => {
    await ayar('bildirim.eposta', true);
    // Sınır kişinin bugün aldıklarıyla birlikte sayılır: bugüne dek alınanlara bir ekle.
    const once = (await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM bildirim_eposta_defteri WHERE kisi_id = $1 AND sonuc = 'gonderildi' AND zaman >= now() - interval '1 day'", [kim('kalite')]))?.n ?? 0;
    await ayar('bildirim.eposta-gunluk-en-cok', once + 1);
    try {
      await gonder(TUR, ['kalite']);
      await gonder(TUR, ['kalite']);
      const r = await tur();
      assert.equal(r.gonderilen, 1);
      assert.equal(r.ertelenen, 1);
      assert.deepEqual((await kuyruk()).map((q) => [q.ozet, q.gelecek]), [[true, true]]);
      await gonder(TUR, ['kalite']);
      await o().sahip.sorgu('UPDATE bildirim_eposta_kuyrugu SET ozet = true');
      await zamaniGelsin();
      posta.iletiler.length = 0;
      await tur();
      assert.equal(posta.iletiler.length, 1);
      assert.match(konuBasligi(posta.iletiler[0]?.veri ?? ''), /Günlük özet · 2 bildirim/);
      assert.deepEqual(await kuyruk(), []);
    } finally {
      await ayar('bildirim.eposta-gunluk-en-cok', 40);
    }
  });

  test('özet zamanlı tür özet saatini bekler', async () => {
    await ayar('bildirim.eposta', true);
    assert.equal((await tetikle(TUR, { zaman: 'ozet' })).durum, 200);
    await gonder(TUR, ['mudur']);
    assert.deepEqual((await kuyruk()).map((q) => [q.ozet, q.gelecek]), [[true, true]]);
    await tur();
    assert.equal(posta.iletiler.length, 0);
    assert.equal((await tetikle(TUR, { zaman: 'hemen' })).durum, 200);
  });

  test('geçici hata yeniden denenir; kalıcı hata deftere gönderilemedi yazılır', async () => {
    await ayar('bildirim.eposta', true);
    posta.rcpt = '451 sonra';
    await gonder(TUR, ['mudur']);
    const r = await tur();
    assert.equal(r.gonderilen + r.hata, 0);
    assert.deepEqual((await kuyruk()).map((q) => [q.deneme, q.gelecek]), [[1, true]]);
    assert.deepEqual(await yeniDefter(), []);
    posta.rcpt = '550 yok';
    await zamaniGelsin();
    assert.equal((await tur()).hata, 1);
    assert.deepEqual((await yeniDefter()).map((d) => [d.sonuc, d.neden]), [['gonderilemedi', 'Sunucu alıcı adresini reddetti (550)']]);
    assert.deepEqual(await kuyruk(), []);
    assert.ok(uyarilar.some((u) => u.includes('gönderilemedi')));
  });

  test('şablon: bilinmeyen yer tutucu reddedilir; değişiklik sonraki e-postada; varsayılana dönülür', async () => {
    await ayar('bildirim.eposta', true);
    const s0 = epostaSablonlariCevabi.parse(await tamam('GET', '/bildirimler/eposta/sablonlar')).satirlar.find((x) => x.konu === 'satin-alma');
    assert.ok(s0);
    assert.equal(s0.surum, null);
    const yol = '/bildirimler/eposta/sablonlar/satin-alma/degistir';
    const govde = {
      simge: 'cart', konuKalibi: 'Onay: {kayit_no}', baslikKalibi: '', govde: 'Merhaba {alici_adi}', tabloAlanlari: ['kayit_no'], dugmeYazisi: '', onayDugmesi: true,
      altBilgi: '', serit: 'onem', logo: false, surum: null,
    };
    const red = await istek<{ hata?: { ileti?: string } }>('yonetici', 'POST', yol, { ...govde, govde: 'Müşteri {musteri_adi}' });
    assert.equal(red.durum, 400);
    assert.match(JSON.stringify(red.govde), /musteri_adi/);
    const s1 = epostaSablonlariCevabi.parse(await tamam('POST', yol, govde)).satirlar.find((x) => x.konu === 'satin-alma');
    assert.equal(s1?.surum, 1);
    await gonder(TUR, ['mudur'], { kayitNo: 'ORN-TLP-0077' });
    await tur();
    assert.equal(konuBasligi(posta.iletiler[0]?.veri ?? ''), 'Onay: ORN-TLP-0077');
    assert.equal((await istek('yonetici', 'POST', yol, govde)).durum, 409);
    const s2 = epostaSablonlariCevabi.parse(await tamam('POST', yol, { ...govde, varsayilan: true, surum: 1 })).satirlar.find((x) => x.konu === 'satin-alma');
    assert.deepEqual(s2, s0);
  });

  test('3639: şablonun düzeni (üst bant, rozet, alt satır, satır adı, düğme rengi) kaydedilir; yer tutucu sınanır; eksik düzen varsayılandır', async () => {
    const icerik = {
      simge: 'cart', konuKalibi: '{olay}', baslikKalibi: null, govde: 'Merhaba {alici_adi}', tabloAlanlari: ['kayit_no', 'tarih'],
      dugmeYazisi: null, onayDugmesi: true, altBilgi: null, serit: 'mavi', logo: false,
    };
    const duzen = { ustBant: 'CORE MES Satış', onemRozeti: false, altSatir: '{kayit_no}', tabloAdlari: { kayit_no: 'Sipariş no' }, dugmeRengi: 'yesil' };
    const red = await istek('yonetici', 'POST', '/bildirimler/eposta/ozel-sablonlar/yeni', { ad: 'ORN Düzen', ...icerik, duzen: { ...duzen, ustBant: '{musteri}' } });
    assert.equal(red.durum, 400);
    assert.match(JSON.stringify(red.govde), /duzen\.ustBant/);
    assert.equal((await istek('yonetici', 'POST', '/bildirimler/eposta/ozel-sablonlar/yeni', { ad: 'ORN Düzen', ...icerik, duzen: { ...duzen, dugmeRengi: 'kirmizi' } })).durum, 400);
    assert.equal((await istek('yonetici', 'POST', '/bildirimler/eposta/ozel-sablonlar/yeni', { ad: 'ORN Düzen', ...icerik, duzen: { ...duzen, baglanti: 'http://x' } })).durum, 400, 'bilinmeyen düzen alanı (dış bağlantı) kabul edilmez');
    const c = epostaSablonlariCevabi.parse(await tamam('POST', '/bildirimler/eposta/ozel-sablonlar/yeni', { ad: 'ORN Düzen', ...icerik, duzen }));
    assert.deepEqual(c.ozel.find((x) => x.ad === 'ORN Düzen')?.duzen, duzen);
    const eksik = epostaSablonlariCevabi.parse(await tamam('POST', '/bildirimler/eposta/ozel-sablonlar/yeni', { ad: 'ORN Düzensiz', ...icerik }));
    assert.deepEqual(eksik.ozel.find((x) => x.ad === 'ORN Düzensiz')?.duzen, { ustBant: null, onemRozeti: true, altSatir: null, tabloAdlari: {}, dugmeRengi: 'koyu' });
    const konu = epostaSablonlariCevabi.parse(await tamam('GET', '/bildirimler/eposta/sablonlar')).satirlar.find((x) => x.konu === 'genel');
    assert.deepEqual(konu?.duzen, { ustBant: null, onemRozeti: true, altSatir: null, tabloAdlari: {}, dugmeRengi: 'koyu' }, 'konu şablonu ayarsızken düzen varsayılandır');
  });

  test('3435-2: yönetici şablonu açar, olaya atar; e-posta o şablonla gider; ad tekil; silinince konunun şablonuna döner', async () => {
    await ayar('bildirim.eposta', true);
    const icerik = {
      simge: 'alert', konuKalibi: 'Özel: {kayit_no}', baslikKalibi: '{onem} · {olay}', govde: 'Merhaba {alici_adi}', tabloAlanlari: ['kayit_no', 'onem'],
      dugmeYazisi: 'Talebi aç', onayDugmesi: false, altBilgi: 'Satın alma birimi', serit: 'kirmizi', logo: true,
    };
    // Kurum logosu Sistem Ayarları'ndan (1x1 temiz PNG); şablonda açık olduğu için iletiye gömülür (BIL-57).
    await tamam('POST', '/kurum-logosu/degistir', { logo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=' });
    const red = await istek('yonetici', 'POST', '/bildirimler/eposta/ozel-sablonlar/yeni', { ad: 'ORN Acil', ...icerik, altBilgi: '{fiyat}' });
    assert.equal(red.durum, 400);
    assert.match(JSON.stringify(red.govde), /altBilgi/);
    assert.equal((await istek('operator', 'POST', '/bildirimler/eposta/ozel-sablonlar/yeni', { ad: 'ORN Acil', ...icerik })).durum, 403);
    const c1 = epostaSablonlariCevabi.parse(await tamam('POST', '/bildirimler/eposta/ozel-sablonlar/yeni', { ad: 'ORN Acil', ...icerik }));
    const ozel = c1.ozel.find((x) => x.ad === 'ORN Acil');
    assert.ok(ozel);
    assert.equal(ozel.olaySayisi, 0);
    assert.equal((await istek('yonetici', 'POST', '/bildirimler/eposta/ozel-sablonlar/yeni', { ad: ' orn acil ', ...icerik })).durum, 400);
    const tYol = `/bildirimler/eposta/tetikleyiciler/${TUR}/degistir`;
    const tGovde = { eposta: true, zaman: 'hemen', tekrarGun: null, tekrarEnCok: null, yukseltGun: null, yukseltRolIdleri: [], yukseltKisiIdleri: [] };
    const t0 = epostaTetikleyicileriCevabi.parse(await tamam('GET', '/bildirimler/eposta/tetikleyiciler')).satirlar.find((x) => x.tur === TUR);
    const surum0 = t0?.surum ?? null;
    assert.equal((await istek('yonetici', 'POST', tYol, { ...tGovde, sablonId: 999_999, surum: surum0 })).durum, 400);
    const t1 = epostaTetikleyicileriCevabi.parse(await tamam('POST', tYol, { ...tGovde, sablonId: ozel.id, surum: surum0 })).satirlar.find((x) => x.tur === TUR);
    assert.equal(t1?.sablonId, ozel.id);
    // Şablon verilmeyen yazım atamayı korur.
    const t2 = epostaTetikleyicileriCevabi.parse(await tamam('POST', tYol, { ...tGovde, surum: t1?.surum ?? null })).satirlar.find((x) => x.tur === TUR);
    assert.equal(t2?.sablonId, ozel.id);
    const c2 = epostaSablonlariCevabi.parse(await tamam('GET', '/bildirimler/eposta/sablonlar'));
    assert.equal(c2.ozel.find((x) => x.id === ozel.id)?.olaySayisi, 1);
    await gonder(TUR, ['mudur'], { kayitNo: 'ORN-TLP-0078' });
    await tur();
    const veri = posta.iletiler.at(-1)?.veri ?? '';
    assert.equal(konuBasligi(veri), 'Özel: ORN-TLP-0078');
    // Uygulama adresi ayarsız: bağlantı ve düğme yok; düğme yazısı kural testinde (eposta-kurallar).
    assert.match(metinParcasi(veri), /Satın alma birimi/);
    assert.match(metinParcasi(veri), /Önem: Bilgi/);
    assert.doesNotMatch(metinParcasi(veri), /Onayla:/);
    assert.match(veri, /Content-ID: <logo>/);
    // Logo yüklü kalsa da şablonda kapalıysa e-postaya gömülmez. Aynı turdaki onay e-postasının sistem şablonu logoyu açık tutar:
    // logo okunur, onay e-postasına girer, özel şablonlu e-postaya girmez.
    const pYol = '/bildirimler/eposta/sablonlar/satin-alma/degistir';
    const pGovde = {
      simge: 'cart', konuKalibi: 'Onay {kayit_no}', baslikKalibi: '', govde: '{olay}', tabloAlanlari: [], dugmeYazisi: '', onayDugmesi: true,
      altBilgi: '', serit: 'onem', logo: true, surum: null,
    };
    const p1 = epostaSablonlariCevabi.parse(await tamam('POST', pYol, pGovde)).satirlar.find((x) => x.konu === 'satin-alma');
    const oYol = `/bildirimler/eposta/ozel-sablonlar/${String(ozel.id)}/degistir`;
    const c3 = epostaSablonlariCevabi.parse(await tamam('POST', oYol, { ad: 'ORN Acil', ...icerik, logo: false, surum: ozel.surum }));
    const ozel2 = c3.ozel.find((x) => x.id === ozel.id);
    assert.ok(ozel2);
    const once = posta.iletiler.length;
    await gonder(TUR, ['mudur'], { kayitNo: 'ORN-TLP-0079' });
    await gonder(ONAY, ['mudur'], { kayitNo: 'ORN-TLP-0080' });
    await tur();
    const yeni = posta.iletiler.slice(once).map((x) => x.veri);
    assert.match(yeni.find((v) => konuBasligi(v).endsWith('Onay ORN-TLP-0080')) ?? '', /Content-ID: <logo>/);
    const veri2 = yeni.find((v) => konuBasligi(v) === 'Özel: ORN-TLP-0079') ?? '';
    assert.notEqual(veri2, '');
    assert.doesNotMatch(veri2, /Content-ID: <logo>/);
    assert.doesNotMatch(veri2, /cid:logo/);
    await tamam('POST', pYol, { ...pGovde, varsayilan: true, surum: p1?.surum ?? null });
    await tamam('POST', '/kurum-logosu/degistir', { logo: null });
    // Düzenlemede de ad tekildir: başka şablonun adına yeniden adlandırma reddedilir.
    const c4 = epostaSablonlariCevabi.parse(await tamam('POST', '/bildirimler/eposta/ozel-sablonlar/yeni', { ad: 'ORN Ikinci', ...icerik }));
    const ikinci = c4.ozel.find((x) => x.ad === 'ORN Ikinci');
    assert.ok(ikinci);
    assert.equal((await istek('yonetici', 'POST', `/bildirimler/eposta/ozel-sablonlar/${String(ikinci.id)}/degistir`, { ad: ' orn acil ', ...icerik, surum: ikinci.surum })).durum, 400);
    assert.equal((await istek('yonetici', 'POST', `/bildirimler/eposta/ozel-sablonlar/${String(ikinci.id)}/sil`, { surum: ikinci.surum })).durum, 200);
    const tOnce = epostaTetikleyicileriCevabi.parse(await tamam('GET', '/bildirimler/eposta/tetikleyiciler')).satirlar.find((x) => x.tur === TUR);
    const sil = await istek('yonetici', 'POST', `/bildirimler/eposta/ozel-sablonlar/${String(ozel.id)}/sil`, { surum: ozel2.surum });
    assert.equal(sil.durum, 200);
    const t3 = epostaTetikleyicileriCevabi.parse(await tamam('GET', '/bildirimler/eposta/tetikleyiciler')).satirlar.find((x) => x.tur === TUR);
    assert.equal(t3?.sablonId, null);
    // Tetikleyici satırı silinmez (ON DELETE SET NULL): kayıtlı satır sürümüyle kalır, yalnız şablon boşalır.
    assert.ok(tOnce?.surum !== null && tOnce?.surum !== undefined);
    assert.equal(t3?.surum, tOnce.surum);
    assert.equal(t3?.zaman, tOnce.zaman);
    assert.equal((await istek('yonetici', 'POST', `/bildirimler/eposta/ozel-sablonlar/${String(ozel.id)}/sil`, { surum: 1 })).durum, 404);
    assert.ok(t0 && t3);
    await tamam('POST', tYol, {
      eposta: t0.eposta, zaman: t0.zaman, tekrarGun: t0.tekrarGun, tekrarEnCok: t0.tekrarEnCok, yukseltGun: t0.yukseltGun, yukseltRolIdleri: t0.yukseltRolIdleri,
      yukseltKisiIdleri: t0.yukseltKisiIdleri, sablonId: null, surum: t3.surum,
    });
  });

  test('ortam değişkeni yokken kuyruğa yazılmaz; aynı olay okunmadan yinelenince ikinci e-posta doğmaz', async () => {
    await ayar('bildirim.eposta', false);
    const adres = process.env['TMIV2_POSTA_SUNUCUSU'];
    delete process.env['TMIV2_POSTA_SUNUCUSU'];
    try {
      await gonder(TUR, ['mudur']);
      assert.deepEqual(await kuyruk(), []);
    } finally {
      process.env['TMIV2_POSTA_SUNUCUSU'] = adres;
    }
    const ayni = () => o().vt.tx((db) => bildirimGonder(db, {
      tur: TUR, kayitNo: 'ORN-TLP-0900', baslik: 'Olay: ORN-TLP-0900', metin: 'Gizli serbest metin', kaynakKimlik: 'yinelenen-olay', yol: '/taleplerim', kisiler: [kim('mudur')], yalnizKisiler: false,
    }));
    await ayni();
    await ayni();
    assert.equal((await kuyruk()).length, 1);
    await o().sahip.sorgu('DELETE FROM bildirim_eposta_kuyrugu');
  });

  test('günlük sınır tam sınırda: N e-posta gider, N+1\'inci özete kalır', async () => {
    await ayar('bildirim.eposta', true);
    const once = (await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM bildirim_eposta_defteri WHERE kisi_id = $1 AND sonuc = 'gonderildi' AND zaman >= now() - interval '1 day'", [kim('kalite')]))?.n ?? 0;
    await ayar('bildirim.eposta-gunluk-en-cok', once + 2);
    try {
      await gonder(TUR, ['kalite']);
      await gonder(TUR, ['kalite']);
      await gonder(TUR, ['kalite']);
      const r = await tur();
      assert.deepEqual([r.gonderilen, r.ertelenen], [2, 1]);
      assert.deepEqual((await kuyruk()).map((q) => q.ozet), [true]);
    } finally {
      await ayar('bildirim.eposta-gunluk-en-cok', 40);
      await o().sahip.sorgu('DELETE FROM bildirim_eposta_kuyrugu');
    }
  });

  test('kademe: girişi etkin olmayan kişi kademe e-postası almaz', async () => {
    await ayar('bildirim.eposta', true);
    await kisiEkle('pasif', 'kalite', 'pasif@ornek.local');
    assert.equal((await tetikle(TUR, { yukseltGun: 1, yukseltRolIdleri: [], yukseltKisiIdleri: [kim('pasif'), kim('kalite')] })).durum, 200);
    try {
      await o().sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [kim('pasif')]);
      await gonder(TUR, ['mudur']);
      await tur();
      await zamaniGelsin();
      await tur();
      assert.deepEqual(posta.iletiler.map((i) => i.alici), ['mudur@ornek.local', 'kalite@ornek.local']);
    } finally {
      assert.equal((await tetikle(TUR, { yukseltGun: null, yukseltRolIdleri: [], yukseltKisiIdleri: [] })).durum, 200);
    }
  });

  test('deneme: iş e-postası izinli alan adında değilse atlanır, ileti gitmez', async () => {
    await o().sahip.sorgu("UPDATE ik_personel SET eposta = 'yonetici@baska.com', surum = surum + 1 WHERE kisi_id = $1", [kim('yonetici')]);
    try {
      const r = await tamam<{ sonuc: string; neden: string | null }>('POST', '/bildirimler/eposta/deneme', {});
      assert.deepEqual(r, { sonuc: 'atlandi', neden: 'İş e-postanız izinli alan adında değil' });
      assert.equal(posta.iletiler.length, 0);
    } finally {
      await o().sahip.sorgu("UPDATE ik_personel SET eposta = 'yonetici@ornek.local', surum = surum + 1 WHERE kisi_id = $1", [kim('yonetici')]);
    }
  });

  test('ayarlar.yaz yetkisi e-posta yönetimine yetmez: şablon, defter ve deneme 403; ayar yazmak 200', async () => {
    await kisiEkle('ayarci', 'mudur', 'ayarci@ornek.local');
    await o().sahip.sorgu("INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, 'ayarlar.yaz', $2)", [kim('ayarci'), kim('yonetici')]);
    await giris('ayarci');
    assert.equal((await istek('ayarci', 'POST', '/ayarlar/bildirim.eposta-sessiz-bitis/degistir', { deger: 0 })).durum, 200);
    assert.equal((await istek('ayarci', 'POST', '/bildirimler/eposta/sablonlar/genel/degistir', { simge: 'bell', konuKalibi: '{olay}', govde: '{olay}', tabloAlanlari: [], surum: null })).durum, 403);
    assert.equal((await istek('ayarci', 'GET', '/bildirimler/eposta/defter')).durum, 403);
    assert.equal((await istek('ayarci', 'POST', '/bildirimler/eposta/deneme', {})).durum, 403);
  });

  test('deneme e-postası yalnız isteyenin kendi adresine gider ve deftere yazılır; sınama ileti göndermez', async () => {
    await ayar('bildirim.eposta', false);
    const r = await tamam<{ sonuc: string }>('POST', '/bildirimler/eposta/deneme', { konu: 'uretim' });
    assert.equal(r.sonuc, 'gonderildi');
    assert.deepEqual(posta.iletiler.map((i) => i.alici), ['yonetici@ornek.local']);
    assert.deepEqual((await yeniDefter()).map((d) => [d.kisiId, d.tur, d.sonuc]), [[kim('yonetici'), 'bildirim.deneme', 'gonderildi']]);
    posta.iletiler.length = 0;
    assert.deepEqual(await tamam('POST', '/bildirimler/eposta/sina', {}), { tamam: true, neden: null });
    assert.equal(posta.iletiler.length, 0);
  });

  test('BIL-68 4686: olay şablonu ön izlemesi gerçek gövdedir (simge gömülü, bağlantı ölü, firma ve kalemli); yetkisiz ve oturumsuz reddedilir', async () => {
    const yol = '/bildirimler/eposta/olay-sablonlari/onizle';
    const kopya = '/bildirimler/eposta/olay-sablonlari/kopyala';
    assert.equal((await istek(null, 'GET', `${yol}?tur=${ONAY}&varyant=talep`)).durum, 401);
    assert.equal((await istek('mudur', 'GET', `${yol}?tur=${ONAY}&varyant=talep`)).durum, 403);
    assert.equal((await istek(null, 'POST', kopya, { tur: ONAY, varyant: 'talep', surum: null })).durum, 401);
    assert.equal((await istek('mudur', 'POST', kopya, { tur: ONAY, varyant: 'talep', surum: null })).durum, 403);
    // Varyantı verilmeyen ya da olmayan, kendi şablonu bulunmayan olay: 404; bilinmeyen tür: 400.
    for (const q of [`tur=${ONAY}`, `tur=${ONAY}&varyant=yok`, `tur=${TUR}`]) assert.equal((await istek('yonetici', 'GET', `${yol}?${q}`)).durum, 404, q);
    assert.equal((await istek('yonetici', 'GET', `${yol}?tur=yok.boyle`)).durum, 400);
    for (const o of EPOSTA_OLAY_SABLONLARI) {
      const g = epostaOlayOnizlemeCevabi.parse(await tamam('GET', `${yol}?tur=${o.tur}${o.varyant === undefined ? '' : `&varyant=${o.varyant}`}`));
      const ad = `${o.tur}#${o.varyant ?? ''}`;
      if (o.cokKayit === true) assert.doesNotMatch(g.konu + g.html, /ORN-0042|Reddet/, ad);
      else assert.match(g.konu, /ORN-0042/, ad);
      assert.doesNotMatch(g.konu + g.html, /\{[a-z_]+\}/, ad);
      assert.doesNotMatch(g.html, /cid:/, ad);
      assert.match(g.html, /src="data:image\/png;base64,/, ad);
      assert.equal(/href="(?!#)/.test(g.html), false, ad);
      assert.match(g.html, /ORN-STK-001/, ad);
      if (o.tabloAlanlari.includes('firma')) assert.match(g.html, /ORN-Firma/, ad);
    }
  });

  test('BIL-68 4686: kopya özel şablon açar ve yalnız o olaya atar; öteki ayarlar durur; eski sürümde hiçbir şey yazılmaz', async () => {
    const T = 'satin-alma.siparis-bekliyor';
    const yol = '/bildirimler/eposta/olay-sablonlari/kopyala';
    const oku = async () => epostaTetikleyicileriCevabi.parse(await tamam('GET', '/bildirimler/eposta/tetikleyiciler')).satirlar;
    assert.equal((await tetikle(T, { eposta: true, zaman: 'ozet', tekrarGun: 2, tekrarEnCok: 3 })).durum, 200);
    const once = await oku();
    const satir = once.find((x) => x.tur === T);
    assert.ok(satir?.surum != null);
    const eski = epostaSablonlariCevabi.parse(await tamam('GET', '/bildirimler/eposta/sablonlar')).ozel.length;
    assert.equal((await istek('yonetici', 'POST', yol, { tur: T, varyant: null, surum: satir.surum + 1 })).durum, 409);
    assert.equal((await istek('yonetici', 'POST', yol, { tur: T, varyant: null, surum: null })).durum, 409);
    assert.equal(epostaSablonlariCevabi.parse(await tamam('GET', '/bildirimler/eposta/sablonlar')).ozel.length, eski);
    assert.deepEqual(await oku(), once);

    const k = epostaOlayKopyalaCevabi.parse(await tamam('POST', yol, { tur: T, varyant: null, surum: satir.surum }));
    const yeni = k.sablonlar.ozel.find((x) => x.id === k.sablonId);
    const olay = EPOSTA_OLAY_SABLONLARI.find((x) => x.tur === T);
    assert.equal(yeni?.ad, 'Teklif onaylandı, sipariş bekliyor (kopya)');
    assert.equal(yeni.govde, olay?.govde);
    assert.equal(yeni.dugmeYazisi, olay?.dugmeYazisi);
    assert.deepEqual(yeni.tabloAlanlari, olay?.tabloAlanlari);
    assert.equal(yeni.olaySayisi, 1);
    // Konunun sayısı yalnız metnini kullanan olaylardır: hazır şablonu olan tür sayılmaz.
    const { satirlar } = epostaSablonlariCevabi.parse(await tamam('GET', '/bildirimler/eposta/sablonlar'));
    const turler = (await oku()).filter((x) => x.konu === 'satis' && x.sablonId === null);
    assert.ok(turler.some((x) => EPOSTA_OLAY_SABLONLARI.some((o) => o.tur === x.tur)));
    assert.equal(satirlar.find((x) => x.konu === 'satis')?.olaySayisi, turler.filter((x) => !EPOSTA_OLAY_SABLONLARI.some((o) => o.tur === x.tur)).length);
    const sonra = await oku();
    assert.deepEqual(sonra.find((x) => x.tur === T), { ...satir, sablonId: k.sablonId, surum: satir.surum + 1 });
    assert.deepEqual(sonra.filter((x) => x.tur !== T), once.filter((x) => x.tur !== T));
    // Hiç ayarlanmamış olay kendi varsayılanını (kapalı, özet) korur; aynı ad ikinci kopyada sayı alır.
    const E = 'uretim-emirleri.emir-acildi';
    assert.equal(sonra.find((x) => x.tur === E)?.surum, null);
    await tamam('POST', yol, { tur: E, varyant: null, surum: null });
    const e = (await oku()).find((x) => x.tur === E);
    assert.equal(e?.eposta, false);
    assert.equal(e.zaman, 'ozet');
    const k2 = epostaOlayKopyalaCevabi.parse(await tamam('POST', yol, { tur: T, varyant: null, surum: satir.surum + 1 }));
    assert.equal(k2.sablonlar.ozel.find((x) => x.id === k2.sablonId)?.ad, 'Teklif onaylandı, sipariş bekliyor (kopya 2)');
    // Birden çok e-postası olan olayda istenen varyantın metni kopyalanır.
    const onaySurumu = async (): Promise<number | null> => (await oku()).find((x) => x.tur === ONAY)?.surum ?? null;
    for (const varyant of ['talep', 'siparis'] as const) {
      const hazir: (typeof EPOSTA_OLAY_SABLONLARI)[number] = EPOSTA_OLAY_SABLONLARI.find((x) => x.tur === ONAY && x.varyant === varyant)!;
      const kv = epostaOlayKopyalaCevabi.parse(await tamam('POST', yol, { tur: ONAY, varyant, surum: await onaySurumu() }));
      const s = kv.sablonlar.ozel.find((x) => x.id === kv.sablonId);
      assert.deepEqual([s?.ad, s?.govde, s?.dugmeYazisi], [`${hazir.ad} (kopya)`, hazir.govde, hazir.dugmeYazisi]);
    }
  });
});
