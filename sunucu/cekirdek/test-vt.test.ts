import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { ayarOku } from './ayar.ts';
import type { Db } from './db.ts';
import { ARTIK_SEMA_YASI_SN, SABLON_SEMASI, TEMIZLIK_KILIDI, kurucuOku, sablonAdi, semayiSil, sifirlamaHazirla, testSemaAdi, testSemasiAc, testVeritabaniKur } from './test-vt.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestVeritabani } from './test-vt.ts';

describe('test veritabanı adı', () => {
  test('PostgreSQL sınırına sığan en uzun ön ek geçer, bir harf fazlası adıyla ve sınırıyla durur', () => {
    const ad = testSemaAdi('a'.repeat(37));
    assert.equal(Buffer.byteLength(ad), 63);
    assert.throws(() => testSemaAdi(`b${'a'.repeat(37)}`), /1 harf uzun: "ba{37}" \(en çok 37\)/);
  });
  // PostgreSQL sınırı harfle değil baytla sayar.
  test('Türkçe harf iki sayılır', () => {
    assert.throws(() => testSemaAdi('ş'.repeat(19)), /1 harf uzun/);
  });
});

describe('test şeması temizliği (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;

  const acik = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const varMi = async (sema: string): Promise<boolean | undefined> =>
    (await acik().vt.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = $1) AS var', [sema]))?.var;
  // İçi dolu şema: boş şemayı silen ama dolu şemada takılan temizlik yakalansın.
  // Tek transaction: başka bir koşunun açılış temizliği yarım kurulmuş şemayı göremez, araya giremez.
  const kur = async (sema: string): Promise<void> => {
    await acik().sahip.tx(async (db) => {
      await db.sorgu(`CREATE SCHEMA ${sema}`);
      await db.sorgu(`CREATE TABLE ${sema}.kalem (id int PRIMARY KEY)`);
      await db.sorgu(`INSERT INTO ${sema}.kalem (id) VALUES (1)`);
    });
  };
  const yasli = (onek: string, yasSn: number): string => testSemaAdi(onek, Date.now() - yasSn * 1000);
  const birAcilis = async (): Promise<void> => {
    const yeni = await testSemasiAc('acilis');
    await yeni.kaldir();
  };

  before(async () => {
    ortam = await testSemasiAc('temizlik');
  });

  after(async () => {
    await ortam?.kaldir();
  });

  test('açılan şema test veritabanındadır ve adı t_ ile başlar', async () => {
    const satir = await acik().vt.tek<{ veritabani: string; sema: string }>('SELECT current_database() AS veritabani, current_schema() AS sema');
    assert.equal(satir?.veritabani, acik().ayar.pgTestVeritabani);
    assert.notEqual(satir?.veritabani, ayarOku().pg.veritabani);
    assert.equal(satir?.sema, acik().sema);
    assert.equal(acik().sema.startsWith('t_temizlik_'), true);
  });

  // Paralel açılan başka bir test dosyası ya da koşu artığı bizden önce silebilir; bu yüzden silinmeden önce
  // "duruyor" diye bakılmaz. Şemanın kurulduğunu kurulum transaction'ının hatasız bitmesi gösterir.
  test('açılış, eşikten eski ve adında zaman olmayan t_ şemalarını içindekilerle siler', async () => {
    const eski = yasli('eski', ARTIK_SEMA_YASI_SN + 60);
    const zamansiz = `t_zamansiz_${randomBytes(6).toString('hex')}`;
    await kur(eski);
    await kur(zamansiz);
    await birAcilis();
    assert.deepEqual({ eski: await varMi(eski), zamansiz: await varMi(zamansiz) }, { eski: false, zamansiz: false });
  });

  // Hepsi tek transaction'da silinseydi ilk artığın silinmesi, sıradaki kilitli artık beklenirken görünmezdi.
  // Ad sırası belirleyicidir: temizlik ada göre ilerler, kilitli olan sonra gelir.
  test('açılış her artığı kendi transaction\'ında siler: sıradaki artık kilitliyken önceki silinmiş olur', { timeout: 60_000 }, async () => {
    const onceki = yasli('0a_artik', ARTIK_SEMA_YASI_SN + 60);
    const kilitli = yasli('0b_artik', ARTIK_SEMA_YASI_SN + 60);
    await kur(onceki);
    await kur(kilitli);
    let birak: () => void = () => undefined;
    const serbest = new Promise<void>((coz) => { birak = coz; });
    let tutuldu: () => void = () => undefined;
    const kilitlendi = new Promise<void>((coz) => { tutuldu = coz; });
    const tutan = acik().sahip.tx(async (db) => {
      await db.sorgu(`LOCK TABLE ${kilitli}.kalem IN ACCESS EXCLUSIVE MODE`);
      tutuldu();
      await serbest;
    });
    let acilisBitti = false;
    let acilis: Promise<void> | undefined;
    try {
      await Promise.race([kilitlendi, tutan]);
      acilis = birAcilis().finally(() => { acilisBitti = true; });
      acilis.catch(() => undefined);
      const son = performance.now() + 30_000;
      while ((await varMi(onceki)) === true && !acilisBitti && performance.now() < son) await new Promise((coz) => setTimeout(coz, 20));
      assert.deepEqual({ onceki: await varMi(onceki), kilitli: await varMi(kilitli) }, { onceki: false, kilitli: true });
    } finally {
      birak();
      await Promise.allSettled([tutan, acilis]);
    }
    await acilis;
    assert.equal(await varMi(kilitli), false);
  });

  test('açılış, eşikten yeni şemaya (başka koşunun canlı şeması) ve t_ ile başlamayan şemaya dokunmaz', async () => {
    const canli = yasli('canli', ARTIK_SEMA_YASI_SN - 60);
    const baska = `tkoruma_${randomBytes(6).toString('hex')}`;
    await kur(canli);
    await kur(baska);
    try {
      await birAcilis();
      for (const sema of [canli, baska]) {
        assert.equal(await varMi(sema), true, sema);
        assert.deepEqual(await acik().vt.sorgu(`SELECT id FROM ${sema}.kalem`), [{ id: 1 }], sema);
      }
    } finally {
      await acik().sahip.sorgu(`DROP SCHEMA IF EXISTS ${canli} CASCADE`);
      await acik().sahip.sorgu(`DROP SCHEMA IF EXISTS ${baska} CASCADE`);
    }
  });

  // 30 dakika, CI'daki en uzun işin süre sınırıdır; hiçbir test dosyası daha uzun süremez.
  test('30 dakikadır süren test dosyasının şeması artık sayılmaz', async () => {
    const canli = yasli('uzun', 30 * 60);
    await kur(canli);
    try {
      await birAcilis();
      assert.equal(await varMi(canli), true);
    } finally {
      await acik().sahip.sorgu(`DROP SCHEMA IF EXISTS ${canli} CASCADE`);
    }
  });

  // Eşzamanlı kapanışlar sıraya girmezse her biri tam şemanın kilitlerini aynı anda tutar ve kilit tablosu dolar.
  test('kapanış silmesi temizlik sırasını bekler: sıra başkasındayken şema durur, sıra boşalınca silinir', { timeout: 60_000 }, async () => {
    const yeni = await testSemasiAc('kapanis');
    let birak: () => void = () => undefined;
    const serbest = new Promise<void>((coz) => { birak = coz; });
    let tutuldu: () => void = () => undefined;
    const kilitlendi = new Promise<void>((coz) => { tutuldu = coz; });
    const tutan = acik().sahip.tx(async (db) => {
      await db.sorgu('SELECT pg_advisory_xact_lock($1)', [TEMIZLIK_KILIDI]);
      tutuldu();
      await serbest;
    });
    let kapanisBitti = false;
    let kapanis: Promise<void> | undefined;
    try {
      await Promise.race([kilitlendi, tutan]);
      kapanis = yeni.kaldir().finally(() => { kapanisBitti = true; });
      kapanis.catch(() => undefined);
      await new Promise((coz) => setTimeout(coz, 500));
      assert.deepEqual({ bitti: kapanisBitti, var: await varMi(yeni.sema) }, { bitti: false, var: true });
    } finally {
      birak();
      await Promise.allSettled([tutan, kapanis]);
    }
    await kapanis;
    assert.equal(await varMi(yeni.sema), false);
  });

  // Sıra beklemesi bağlantının sorgu süre sınırına sayılmaz: sıradakilerin sayısı eşzamanlı dosya sayısıyla büyür,
  // tek silme kısadır ama sırayı bekleyen kapanış süre sınırını aşıp 57014 ile düşüyordu (CI sunucu-test, logo-goc.test.ts).
  test('açılış ve kapanış temizlik sırasını sorgu süre sınırından uzun bekleyebilir', { timeout: 60_000 }, async () => {
    const KISA_MS = '700';
    const once = { sorgu: process.env['TMIV2_PG_SORGU_SURE_MS'], okuma: process.env['TMIV2_PG_OKUMA_SURE_MS'] };
    const kisaAc = async (onek: string): Promise<TestVeritabani> => {
      process.env['TMIV2_PG_SORGU_SURE_MS'] = KISA_MS;
      process.env['TMIV2_PG_OKUMA_SURE_MS'] = KISA_MS;
      try {
        return await testSemasiAc(onek);
      } finally {
        for (const [ad, deger] of [['TMIV2_PG_SORGU_SURE_MS', once.sorgu], ['TMIV2_PG_OKUMA_SURE_MS', once.okuma]] as const) {
          if (deger === undefined) delete process.env[ad];
          else process.env[ad] = deger;
        }
      }
    };
    const siraTut = (): { tutan: Promise<void>; kilitlendi: Promise<void>; birak: () => void } => {
      let birak: () => void = () => undefined;
      const serbest = new Promise<void>((coz) => { birak = coz; });
      let tutuldu: () => void = () => undefined;
      const kilitlendi = new Promise<void>((coz) => { tutuldu = coz; });
      const tutan = acik().sahip.tx(async (db) => {
        await db.sorgu('SELECT pg_advisory_xact_lock($1)', [TEMIZLIK_KILIDI]);
        tutuldu();
        await serbest;
      });
      return { tutan, kilitlendi, birak };
    };
    const bekle = (ms: number): Promise<void> => new Promise((coz) => setTimeout(coz, ms));

    const yeni = await kisaAc('kisasure');
    const kapanisSirasi = siraTut();
    await Promise.race([kapanisSirasi.kilitlendi, kapanisSirasi.tutan]);
    const kapanis = yeni.kaldir();
    kapanis.catch(() => undefined);
    await bekle(Number(KISA_MS) * 2);
    kapanisSirasi.birak();
    await kapanisSirasi.tutan;
    await kapanis;
    assert.equal(await varMi(yeni.sema), false);

    const artik = yasli('0c_artik', ARTIK_SEMA_YASI_SN + 60);
    await kur(artik);
    const acilisSirasi = siraTut();
    await Promise.race([acilisSirasi.kilitlendi, acilisSirasi.tutan]);
    const acilis = kisaAc('kisasure2');
    acilis.catch(() => undefined);
    await bekle(Number(KISA_MS) * 2);
    acilisSirasi.birak();
    await acilisSirasi.tutan;
    await (await acilis).kaldir();
    assert.equal(await varMi(artik), false);
  });
});

// Kilit tablosu bütün bağlantılarca paylaşılır (varsayılanda ~6400). Sınır onun altıda biri: sıradaki tek silme, iki dosyanın
// sıfırlaması ve öteki dosyaların olağan işleri aynı anda sığar. Tek transaction'lık silme ~10 bin, sıfırlama ~1900 tutuyordu.
const ISLEM_KILIT_SINIRI = 1000;

function kilitOlcer(): { olc: (db: Db) => Promise<void>; sonuc: { enCok: number; islem: number } } {
  const sonuc = { enCok: 0, islem: 0 };
  return {
    sonuc,
    async olc(db) {
      const satir = await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_locks WHERE pid = pg_backend_pid()');
      sonuc.enCok = Math.max(sonuc.enCok, satir?.n ?? 0);
      sonuc.islem += 1;
    },
  };
}

describe('test şemasını göç sonrası duruma döndürme (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  before(async () => { ortam = await testVeritabaniKur('sifirla'); });
  after(async () => { await ortam?.kaldir(); });
  const acik = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  // Bütün tabloların içeriği ve dizi değerleri tek metinde: karşılaştırma satır sırasından bağımsızdır.
  const durum = async (): Promise<string> => {
    const { sahip } = acik();
    const tablolar = await sahip.sorgu<{ ad: string }>(
      "SELECT relname::text AS ad FROM pg_class WHERE relnamespace = current_schema()::regnamespace AND relkind = 'r' ORDER BY 1");
    const parcalar: string[] = [];
    for (const { ad } of tablolar) {
      const satir = await sahip.tek<{ m: string | null }>(`SELECT string_agg(t::text, '|' ORDER BY t::text) AS m FROM "${ad}" t`);
      parcalar.push(`${ad}=${satir?.m ?? ''}`);
    }
    const diziler = await sahip.sorgu<{ ad: string; deger: string | null }>(
      'SELECT sequencename::text AS ad, last_value::text AS deger FROM pg_sequences WHERE schemaname = current_schema() ORDER BY 1');
    return JSON.stringify({ parcalar, diziler });
  };

  // Kurucu yoksa kopya da yoktur: eski yol sunucunun kendi ayarıyla koşar.
  test('kopyada sorgu planı bir kez kurulur; TMIV2_TEST_DOGAL_PLAN=1 iken PostgreSQL kendi seçer (gerçek PostgreSQL)', { timeout: 120_000 }, async () => {
    if (kurucuOku() === null) return;
    const once = process.env['TMIV2_TEST_DOGAL_PLAN'];
    try {
      for (const [deger, beklenen] of [['0', 'force_generic_plan'], ['1', 'auto']] as const) {
        process.env['TMIV2_TEST_DOGAL_PLAN'] = deger;
        const o = await testVeritabaniKur('sablon_plan');
        try { assert.equal((await o.vt.tek<{ plan: string }>("SELECT current_setting('plan_cache_mode') AS plan"))?.plan, beklenen); } finally { await o.kaldir(); }
      }
    } finally {
      if (once === undefined) delete process.env['TMIV2_TEST_DOGAL_PLAN']; else process.env['TMIV2_TEST_DOGAL_PLAN'] = once;
    }
  });

  // Atlanan test Windows işinde kırmızıdır: kurucu yoksa aynı test eski yolu denetler. Eski yolda bu bölümün kurduğu ortama bakılır:
  // bütün göçleri bir kez daha uygulayıp silmek Windows CI'da 44-109 sn sürüyor, yavaş makinede 120 sn sınırını aşıyordu.
  test('kurucu varsa her dosya kendi kopyasını alır (göçler uygulanmış, uygulama kullanıcısı şemayı değiştiremez, kaldırınca kopya silinir); yoksa eski yolla kendi şemasını alır (gerçek PostgreSQL)',
    { timeout: 120_000 }, async () => {
      if (kurucuOku() === null) {
        const o = acik();
        const satir = await o.vt.tek<{ veritabani: string; sema: string }>('SELECT current_database() AS veritabani, current_schema() AS sema');
        assert.equal(satir?.veritabani, ayarOku().pgTestVeritabani);
        assert.match(satir?.sema ?? '', /^t_sifirla_/);
        assert.equal(o.sema, satir?.sema);
        return;
      }
      const [a, b] = await Promise.all([testVeritabaniKur('sablon_a'), testVeritabaniKur('sablon_b')]);
      try {
        assert.notEqual(a.ayar.pg.veritabani, b.ayar.pg.veritabani);
        assert.equal(a.sema, SABLON_SEMASI);
        const gocSayisi = async (o: TestVeritabani): Promise<number> => Number((await o.vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM goc_kaydi'))?.n);
        assert.ok(await gocSayisi(a) > 0);
        assert.equal(await gocSayisi(a), await gocSayisi(b));
        await a.sahip.sorgu('CREATE TABLE yalniz_a (x int)');
        assert.equal((await b.vt.tek<{ var: boolean }>("SELECT to_regclass('yalniz_a') IS NOT NULL AS var"))?.var, false);
        await assert.rejects(a.vt.sorgu('CREATE TABLE olmamali (x int)'), (h: unknown) => (h as { code?: string }).code === '42501');
        // Şema adı değiştiren testler (yedek geri yükleme) göç kullanıcısının veritabanında CREATE hakkını ister.
        await a.sahip.sorgu(`ALTER SCHEMA ${SABLON_SEMASI} RENAME TO t_gecici`);
        await a.sahip.sorgu(`ALTER SCHEMA t_gecici RENAME TO ${SABLON_SEMASI}`);
      } finally {
        await a.kaldir();
        await b.kaldir();
      }
      const yoklayici = await testSemasiAc('sablon_yokla');
      try {
        const kalan = await yoklayici.sahip.tek<{ n: string }>('SELECT count(*)::text AS n FROM pg_database WHERE datname = ANY($1)', [[a.ayar.pg.veritabani, b.ayar.pg.veritabani]]);
        assert.equal(kalan?.n, '0');
      } finally {
        await yoklayici.kaldir();
      }
    });

  test('testin yazdığı, sildiği ve ilerlettiği her şey geri alınır; tohum satırları ve dizi değerleri göç sonrasıyla aynıdır', async () => {
    const { vt, sahip } = acik();
    const ilk = await durum();
    const sifirla = await sifirlamaHazirla(acik());
    const kisi = await vt.tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('Deneme Kişi') RETURNING id");
    const alet = await vt.tek<{ id: number }>("INSERT INTO olcu_aleti (no, tur_id) SELECT 'S-1', min(id) FROM olcu_aleti_turu RETURNING id");
    await vt.sorgu("INSERT INTO kalibrasyon_kaydi (alet_id, tarih, kisi_id, sonuc) VALUES ($1, '2026-10-01', $2, 'uygun')", [alet?.id, kisi?.id]);
    await sahip.sorgu('DELETE FROM rol_islemi WHERE ctid IN (SELECT ctid FROM rol_islemi LIMIT 2)');
    assert.notEqual(await durum(), ilk);

    await sifirla();
    assert.equal(await durum(), ilk);
    // Dizi de geri döndü: ilk kişi yine aynı kimliği alır.
    assert.equal((await vt.tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('Yeniden') RETURNING id"))?.id, kisi?.id);
    await sifirla();
    assert.equal(await durum(), ilk);
  });

  test('sıfırlamadan sonra tetikler yeniden açıktır: yalnız ekleme kuralı kalibrasyon kaydının silinmesini yine reddeder', async () => {
    const { vt, sahip } = acik();
    const sifirla = await sifirlamaHazirla(acik());
    const kisi = await vt.tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('Deneme Kişi') RETURNING id");
    const alet = await vt.tek<{ id: number }>("INSERT INTO olcu_aleti (no, tur_id) SELECT 'S-2', min(id) FROM olcu_aleti_turu RETURNING id");
    await vt.sorgu("INSERT INTO kalibrasyon_kaydi (alet_id, tarih, kisi_id, sonuc) VALUES ($1, '2026-10-01', $2, 'uygun')", [alet?.id, kisi?.id]);
    await sifirla();
    const kisi2 = await vt.tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('Deneme Kişi') RETURNING id");
    const alet2 = await vt.tek<{ id: number }>("INSERT INTO olcu_aleti (no, tur_id) SELECT 'S-3', min(id) FROM olcu_aleti_turu RETURNING id");
    await vt.sorgu("INSERT INTO kalibrasyon_kaydi (alet_id, tarih, kisi_id, sonuc) VALUES ($1, '2026-10-01', $2, 'uygun')", [alet2?.id, kisi2?.id]);
    await assert.rejects(sahip.sorgu('DELETE FROM kalibrasyon_kaydi'), /kalibrasyon/i);
    await assert.rejects(sahip.sorgu('TRUNCATE kalibrasyon_kaydi CASCADE'), /kalibrasyon/i);
    await sifirla();
  });

  test('sıfırlamanın hiçbir transaction\'ı tam şemanın kilitlerini birden tutmaz', async () => {
    const olcer = kilitOlcer();
    const sifirla = await sifirlamaHazirla(acik(), olcer.olc);
    await sifirla();
    assert.equal(olcer.sonuc.islem > 1, true, JSON.stringify(olcer.sonuc));
    assert.equal(olcer.sonuc.enCok < ISLEM_KILIT_SINIRI, true, JSON.stringify(olcer.sonuc));
  });

  // Süre yalnız takılmayı yakalar: tam şemanın kurulumu ve kümeler hâlinde silinmesi Windows CI'da eşzamanlı dosyaların temizlik
  // sırasını da bekler; olağan koşu ~55 sn, yükte 120 sn'yi aştı. Kilit ölçüsü süreden bağımsızdır.
  test('göç uygulanmış tam şemanın silinmesinde hiçbir transaction sınırdan çok kilit tutmaz; şema bütünüyle gider', { timeout: 600_000 }, async () => {
    const silinecek = await testVeritabaniKur('silme');
    const olcer = kilitOlcer();
    // Yarıda kalırsa şema artık olarak kalır; sonraki açılış siler.
    try {
      await silinecek.vt.kapat();
      await semayiSil(silinecek.sahip, silinecek.sema, olcer.olc);
      const kalan = await silinecek.sahip.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = $1) AS var', [silinecek.sema]);
      assert.equal(kalan?.var, false);
    } finally {
      await silinecek.sahip.kapat();
    }
    assert.equal(olcer.sonuc.islem > 1, true, JSON.stringify(olcer.sonuc));
    assert.equal(olcer.sonuc.enCok < ISLEM_KILIT_SINIRI, true, JSON.stringify(olcer.sonuc));
  });
});

describe('şablondan test veritabanı (4671)', () => {
  test('kurucu kimliği yalnız kullanıcı adı verilince okunur; boşsa eski yol', () => {
    assert.equal(kurucuOku({}), null);
    assert.equal(kurucuOku({ TMIV2_TEST_SABLON_KULLANICI: '  ' }), null);
    assert.deepEqual(kurucuOku({ TMIV2_TEST_SABLON_KULLANICI: 'k', TMIV2_TEST_SABLON_PAROLA: 'p' }), { kullanici: 'k', parola: 'p' });
  });

  test('şablon adı göç dosyalarının adından ve içeriğinden türer: göç değişince ad değişir', () => {
    const klasor = mkdtempSync(join(tmpdir(), 'sablon-adi-'));
    try {
      writeFileSync(join(klasor, '20260101000000_a.sql'), 'SELECT 1;');
      writeFileSync(join(klasor, 'BENIOKU.md'), 'göç değil');
      const ilk = sablonAdi(klasor);
      assert.match(ilk, /^tmiv2_sablon_[0-9a-f]{12}$/);
      writeFileSync(join(klasor, 'BENIOKU.md'), 'değişti');
      assert.equal(sablonAdi(klasor), ilk);
      writeFileSync(join(klasor, '20260101000000_a.sql'), 'SELECT 2;');
      const ikinci = sablonAdi(klasor);
      assert.notEqual(ikinci, ilk);
      writeFileSync(join(klasor, '20260102000000_b.sql'), 'SELECT 2;');
      assert.notEqual(sablonAdi(klasor), ikinci);
    } finally {
      rmSync(klasor, { recursive: true, force: true });
    }
  });

  test('kopyaya ilk bağlantı sınırdan uzun beklerse kurulum bekler, testin bağlantısı sınırına takılmaz', { skip: kurucuOku() === null, timeout: 120_000 }, async () => {
    const eski = { port: process.env['TMIV2_PG_PORT'], sure: process.env['TMIV2_PG_BAGLANTI_SURE_MS'], host: process.env['TMIV2_PG_HOST'] };
    // Araya giren kapı yalnız kopyaya gelen ilk bağlantıyı tutar; açılış iletisi veritabanının adını taşır.
    const soketler = new Set<Socket>();
    let tutulan = 0;
    const kapi = createServer((gelen) => {
      gelen.once('data', (acilis) => {
        const bagla = (): void => {
          const giden = connect(Number(eski.port), eski.host);
          for (const [bu, oteki] of [[gelen, giden], [giden, gelen]] as const) {
            soketler.add(bu);
            bu.on('error', () => oteki.destroy()).on('close', () => { soketler.delete(bu); oteki.destroy(); });
          }
          giden.write(acilis);
          gelen.pipe(giden).pipe(gelen);
        };
        if (tutulan > 0 || !acilis.includes('database\0t_ilkbag')) { bagla(); return; }
        tutulan += 1;
        setTimeout(bagla, 3_000);
      });
      gelen.on('error', () => undefined);
    });
    kapi.listen(0, '127.0.0.1');
    await once(kapi, 'listening');
    let ortam: TestVeritabani | null = null;
    try {
      process.env['TMIV2_PG_HOST'] = '127.0.0.1';
      process.env['TMIV2_PG_PORT'] = String((kapi.address() as AddressInfo).port);
      process.env['TMIV2_PG_BAGLANTI_SURE_MS'] = '1500';
      ortam = await testVeritabaniKur('ilkbag');
      assert.equal((await ortam.sahip.tek<{ bir: number }>('SELECT 1 AS bir'))?.bir, 1);
      assert.equal((await ortam.vt.tek<{ bir: number }>('SELECT 1 AS bir'))?.bir, 1);
      assert.equal(tutulan, 1, 'kapı ilk bağlantıyı tutmalı');
      assert.equal(ortam.ayar.pg.baglantiSureMs, 1500, 'testin kendi sınırı değişmez');
    } finally {
      await ortam?.kaldir();
      process.env['TMIV2_PG_HOST'] = eski.host;
      process.env['TMIV2_PG_PORT'] = eski.port;
      process.env['TMIV2_PG_BAGLANTI_SURE_MS'] = eski.sure;
      for (const s of soketler) s.destroy();
      kapi.close();
    }
  });
});
