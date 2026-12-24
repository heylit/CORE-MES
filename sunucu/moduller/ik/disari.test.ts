import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import { gununFazlaMesaisi, izinliKisiler, kisilerinCikisTarihleri, kisilerinIzinleri, kisininFazlaMesaisi, kisininIzinleri, kisininKalanIzni, resmiTatilGunleri, takvimKayitlari } from './disari.ts';
import { ayarKaydet, iptalEt, kaydet } from './servis.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';

type Govde = Record<string, unknown>;

// Üç onaya gitmeden onaylı yazılan tek tür rapordur (4879-4): onaylı izin raporla açılır, türü ardından yazılır.
async function izinYaz(db: Db, yon: Kullanici, govde: Govde): Promise<number> {
  const id = String(govde['id']);
  const rapor = 'Hastalık / rapor';
  const cevrilir = govde['durum'] === 'Onaylandı' && govde['tur'] !== rapor;
  const { kayit } = await kaydet(db, yon, 'izinler', id, cevrilir ? { ...govde, tur: rapor } : govde, null);
  if (!cevrilir) return kayit.surum;
  return (await db.sorgu<{ surum: number }>('UPDATE ik_izin SET tur = $2, surum = surum + 1 WHERE kimlik = $1 RETURNING surum', [id, govde['tur']]))[0]!.surum;
}

describe('İK disari: izinli kişiler (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const kisi: Record<'a' | 'b' | 'c' | 'd' | 'e', number> = { a: 0, b: 0, c: 0, d: 0, e: 0 };
  // Takvimdeki bitti, bitişi tesis gününden önce olan onaylı izindir (current_date). Sabit Kasım tarihleri o gün geçince bitti:true döndürürdü;
  // örnekler bugünden en az 30 gün sonraki pazartesiden (ileri(0)) sayılır, hafta günleri eskisiyle aynıdır.
  const pazartesi = ((): number => {
    const t = Date.parse(`${tesisGunu(new Date())}T00:00:00Z`) + 30 * 86_400_000;
    return t + ((8 - new Date(t).getUTCDay()) % 7) * 86_400_000;
  })();
  const ileri = (n: number): string => new Date(pazartesi + n * 86_400_000).toISOString().slice(0, 10);

  before(async () => {
    ortam = await testVeritabaniKur('ik_disari');
    await ortam.vt.tx(async (db) => {
      const [im] = await db.sorgu<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('IKD1', 'Merkez') RETURNING id");
      const yonId = await yoneticiOlustur(db, { ad: 'Deneme yönetici', kullaniciAdi: 'ik-disari-yon', parola: 'dogru-parola-1' });
      for (const k of Object.keys(kisi) as (keyof typeof kisi)[]) {
        kisi[k] = await yoneticiOlustur(db, { ad: `Deneme ${k}`, kullaniciAdi: `ik-disari-${k}`, parola: 'dogru-parola-1' });
      }
      const yon = (await kullaniciYukle(db, yonId)) as Kullanici;
      const personel = (id: string, ek: Govde): Govde => ({ id, kind: 'emp', ad: id, soyad: 'Deneme', isMerkeziId: im!.id, ...ek });
      for (const k of Object.keys(kisi) as (keyof typeof kisi)[]) await kaydet(db, yon, 'personel', `emp_${k}`, personel(`emp_${k}`, { kisiId: kisi[k] }), null);
      // Yeni kart kişisini kendisi açar (1878 a); bağsız kart, bağı sonradan kaldırılmış eski karttır.
      const bagsiz = await kaydet(db, yon, 'personel', 'emp_bagsiz', personel('emp_bagsiz', {}), null);
      await kaydet(db, yon, 'personel', 'emp_bagsiz', personel('emp_bagsiz', {}), bagsiz.kayit.surum);
      const izin = (id: string, emp: string, ek: Govde = {}): Govde =>
        ({ id, kind: 'leave', empId: emp, tur: 'Yıllık izin', baslangic: ileri(0), bitis: ileri(2), gun: 3, durum: 'Onaylandı', ...ek });
      await izinYaz(db, yon, izin('leave_a', 'emp_a'));
      await izinYaz(db, yon, izin('leave_b', 'emp_b', { tur: 'Hastalık / rapor' }));
      await izinYaz(db, yon, izin('leave_c', 'emp_c', { durum: 'Beklemede' }));
      await izinYaz(db, yon, izin('leave_d', 'emp_d', { baslangic: ileri(3), bitis: ileri(4), gun: 2 }));
      const e = await izinYaz(db, yon, izin('leave_e', 'emp_e'));
      await iptalEt(db, yon, 'izinler', 'leave_e', e);
      await izinYaz(db, yon, izin('leave_bagsiz', 'emp_bagsiz'));
      const devam = (id: string, emp: string, ek: Govde = {}): Govde =>
        ({ id, kind: 'att', empId: emp, tarih: ileri(5), tur: 'Fazla mesai', saat: 3, onay: 'Onaylandı', ...ek });
      await kaydet(db, yon, 'devam', 'att_a', devam('att_a', 'emp_a'), null);
      await kaydet(db, yon, 'devam', 'att_a2', devam('att_a2', 'emp_a', { tur: 'Hafta tatili çalışması' }), null);
      await kaydet(db, yon, 'devam', 'att_b', devam('att_b', 'emp_b', { tur: 'Resmi tatil çalışması', onay: 'Beklemede' }), null);
      await kaydet(db, yon, 'devam', 'att_c', devam('att_c', 'emp_c', { tur: 'Geç kalma', saat: 1 }), null);
      await kaydet(db, yon, 'devam', 'att_d', devam('att_d', 'emp_d', { tarih: ileri(6) }), null);
      const ae = await kaydet(db, yon, 'devam', 'att_e', devam('att_e', 'emp_e'), null);
      await iptalEt(db, yon, 'devam', 'att_e', ae.kayit.surum);
      await kaydet(db, yon, 'devam', 'att_bagsiz', devam('att_bagsiz', 'emp_bagsiz'), null);
    });
  });
  after(async () => { await ortam?.kaldir(); });

  test('IK-54: o gün onaylı izinde ve raporda olan kişiler döner; bekleyen, iptal, başka gün ve kullanıcıya bağsız personel dönmez', async () => {
    const vt = ortam!.vt;
    assert.deepEqual(await vt.tx((db) => izinliKisiler(db, ileri(1))), [kisi.a, kisi.b].sort((x, y) => x - y));
    assert.deepEqual(await vt.tx((db) => izinliKisiler(db, ileri(2))), [kisi.a, kisi.b].sort((x, y) => x - y), 'bitiş günü dahil');
    assert.deepEqual(await vt.tx((db) => izinliKisiler(db, ileri(3))), [kisi.d]);
    assert.deepEqual(await vt.tx((db) => izinliKisiler(db, ileri(-1))), []);
  });

  test('IK-76 (İdari İşler yemek sayısı): o gün fazla mesai, hafta tatili ya da resmi tatil çalışması kaydı olan kişiler bir kez döner; onay beklemede de sayılır; başka tür, başka gün, iptal ve kullanıcıya bağsız personel dönmez', async () => {
    const vt = ortam!.vt;
    assert.deepEqual(await vt.tx((db) => gununFazlaMesaisi(db, ileri(5))), [kisi.a, kisi.b].sort((x, y) => x - y));
    assert.deepEqual(await vt.tx((db) => gununFazlaMesaisi(db, ileri(6))), [kisi.d]);
    assert.deepEqual(await vt.tx((db) => gununFazlaMesaisi(db, ileri(7))), []);
  });

  test('takvim (891, 1816): aralıkla kesişen izin ilk ve son günüyle, personel adıyla gelir; iptal gelmez, bekleyen de gelir, bağsız personel de gelir', async () => {
    const vt = ortam!.vt;
    const kayit = (kimlik: string, ad: string, tarih: string, bitis: string, baslik: string, durum: string) =>
      ({ kaynak: 'izin', kimlik, tarih, no: null, baslik, ilgili: `${ad} Deneme`, durum, bitti: false, bitis });
    const kasim = [
      kayit('leave_a', 'emp_a', ileri(0), ileri(2), 'Yıllık izin (3 gün)', 'Onaylandı'),
      kayit('leave_b', 'emp_b', ileri(0), ileri(2), 'Hastalık / rapor (3 gün)', 'Onaylandı'),
      kayit('leave_c', 'emp_c', ileri(0), ileri(2), 'Yıllık izin (3 gün)', 'Beklemede'),
      kayit('leave_bagsiz', 'emp_bagsiz', ileri(0), ileri(2), 'Yıllık izin (3 gün)', 'Onaylandı'),
      kayit('leave_d', 'emp_d', ileri(3), ileri(4), 'Yıllık izin (2 gün)', 'Onaylandı'),
    ];
    assert.deepEqual(await vt.tx((db) => takvimKayitlari(db, ileri(-1), ileri(28))), kasim);
    assert.deepEqual(await vt.tx((db) => takvimKayitlari(db, ileri(2), ileri(2))), kasim.slice(0, 4), 'TKV-3: aralıktan önce başlayıp süren izin gelir');
    assert.deepEqual(await vt.tx((db) => takvimKayitlari(db, ileri(4), ileri(28))), kasim.slice(4), 'son günü aralıktan önce biten izin gelmez');
    assert.deepEqual((await vt.tx((db) => takvimKayitlari(db, ileri(-1), ileri(28), kisi.a))).map((k) => k.kimlik), ['leave_a'], '1191 a: kişi yalnız kendi iznini görür');
  });
});

describe('İK disari: kişisel özet okumaları, kart #1322 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const kisi: Record<'a' | 'b' | 'c', number> = { a: 0, b: 0, c: 0 };

  before(async () => {
    ortam = await testVeritabaniKur('ik_disari_ozet');
    await ortam.vt.tx(async (db) => {
      const [im] = await db.sorgu<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('IKD2', 'Merkez') RETURNING id");
      const yonId = await yoneticiOlustur(db, { ad: 'Deneme yönetici', kullaniciAdi: 'ik-ozet-yon', parola: 'dogru-parola-1' });
      for (const k of Object.keys(kisi) as (keyof typeof kisi)[]) {
        kisi[k] = await yoneticiOlustur(db, { ad: `Deneme ${k}`, kullaniciAdi: `ik-ozet-${k}`, parola: 'dogru-parola-1' });
      }
      const yon = (await kullaniciYukle(db, yonId)) as Kullanici;
      const personel = (id: string, ek: Govde): Govde => ({ id, kind: 'emp', ad: id, soyad: 'Deneme', isMerkeziId: im!.id, ...ek });
      // a: altı yıllık (5 x 14 + 20 gün hak); b: bağlı ama işe giriş yok; c: personel kaydı yok.
      await kaydet(db, yon, 'personel', 'emp_a', personel('emp_a', { kisiId: kisi.a, iseGiris: '2020-01-15', dogumTarihi: '1990-05-01' }), null);
      await kaydet(db, yon, 'personel', 'emp_b', personel('emp_b', { kisiId: kisi.b }), null);
      const izin = (id: string, emp: string, ek: Govde = {}): Govde =>
        ({ id, kind: 'leave', empId: emp, tur: 'Yıllık izin', baslangic: '2026-10-12', bitis: '2026-10-16', gun: 5, durum: 'Onaylandı', ...ek });
      await izinYaz(db, yon, izin('leave_a1', 'emp_a'));
      await izinYaz(db, yon, izin('leave_a2', 'emp_a', { baslangic: '2026-11-02', bitis: '2026-11-04', gun: 3, durum: 'Beklemede' }));
      await izinYaz(db, yon, izin('leave_a3', 'emp_a', { tur: 'Mazeret izni', baslangic: '2026-09-30', bitis: '2026-10-01', gun: 2 }));
      const iptal = await izinYaz(db, yon, izin('leave_a4', 'emp_a', { baslangic: '2026-10-20', bitis: '2026-10-21', gun: 2 }));
      await iptalEt(db, yon, 'izinler', 'leave_a4', iptal);
      const devam = (id: string, ek: Govde): Govde => ({ id, kind: 'att', empId: 'emp_a', tarih: '2026-10-02', tur: 'Fazla mesai', saat: 3, onay: 'Onaylandı', ...ek });
      await kaydet(db, yon, 'devam', 'att_1', devam('att_1', {}), null);
      await kaydet(db, yon, 'devam', 'att_2', devam('att_2', { tarih: '2026-10-05', tur: 'Hafta tatili çalışması', saat: 5, onay: 'Beklemede' }), null);
      await kaydet(db, yon, 'devam', 'att_3', devam('att_3', { tarih: '2026-10-06', tur: 'Geç kalma', saat: 1 }), null);
      await kaydet(db, yon, 'devam', 'att_4', devam('att_4', { tarih: '2026-09-30', saat: 2 }), null);
      const d5 = await kaydet(db, yon, 'devam', 'att_5', devam('att_5', { tarih: '2026-10-07', saat: 4 }), null);
      await iptalEt(db, yon, 'devam', 'att_5', d5.kayit.surum);
    });
  });
  after(async () => { await ortam?.kaldir(); });

  test('IK-55: fazla mesai yalnız fazla mesai, hafta tatili ve resmi tatil çalışmasıdır; aralık dışı, iptal ve geç kalma girmez; yıllık sınır dönem ayarından', async () => {
    const vt = ortam!.vt;
    const ozet = await vt.tx((db) => kisininFazlaMesaisi(db, kisi.a, '2026-10-01', '2026-10-31'));
    assert.deepEqual(ozet, {
      satirlar: [
        { tarih: '2026-10-02', tur: 'Fazla mesai', saat: 3, onay: 'Onaylandı' },
        { tarih: '2026-10-05', tur: 'Hafta tatili çalışması', saat: 5, onay: 'Beklemede' },
      ],
      yillikSinirSaat: 270,
    });
    assert.deepEqual((await vt.tx((db) => kisininFazlaMesaisi(db, kisi.a, '2026-09-30', '2026-09-30')))?.satirlar.map((s) => s.saat), [2], 'iki uç dahil');
    assert.deepEqual(await vt.tx((db) => kisininFazlaMesaisi(db, kisi.b, '2026-10-01', '2026-10-31')), { satirlar: [], yillikSinirSaat: 270 });
    assert.equal(await vt.tx((db) => kisininFazlaMesaisi(db, kisi.c, '2026-10-01', '2026-10-31')), null, 'personel kaydı yoksa null');
  });

  test('kişinin izinleri: aralıkla kesişen her durumdaki izin döner, iptal edilen dönmez; personel kaydı yoksa null', async () => {
    const vt = ortam!.vt;
    assert.deepEqual(await vt.tx((db) => kisininIzinleri(db, kisi.a, '2026-10-01', '2026-11-30')), [
      { tur: 'Mazeret izni', baslangic: '2026-09-30', bitis: '2026-10-01', gun: 2, durum: 'Onaylandı' },
      { tur: 'Yıllık izin', baslangic: '2026-10-12', bitis: '2026-10-16', gun: 5, durum: 'Onaylandı' },
      { tur: 'Yıllık izin', baslangic: '2026-11-02', bitis: '2026-11-04', gun: 3, durum: 'Beklemede' },
    ]);
    assert.deepEqual(await vt.tx((db) => kisininIzinleri(db, kisi.a, '2026-10-17', '2026-10-31')), []);
    assert.deepEqual(await vt.tx((db) => kisininIzinleri(db, kisi.b, '2026-10-01', '2026-11-30')), []);
    assert.equal(await vt.tx((db) => kisininIzinleri(db, kisi.c, '2026-10-01', '2026-11-30')), null);
  });

  // Vardiya takvimi kişi başına iki sorguyla okuyordu (yük testi 2026-10-18).
  test('kişilerin izinleri toplu: kişi başına okumayla aynı; personeli olmayan haritada yok; tek sorgu, boşta sorgu yok', async () => {
    const vt = ortam!.vt;
    const idler = [kisi.a, kisi.b, kisi.c, kisi.a];
    for (const [bas, bit] of [['2026-10-01', '2026-11-30'], ['2026-10-17', '2026-10-31'], ['2026-10-01', '2026-10-01']] as const) {
      let sorgu = 0;
      const toplu = await vt.tx((db) => kisilerinIzinleri({
        sorgu: (sql, p) => { sorgu += 1; return db.sorgu(sql, p); },
        tek: (sql, p) => { sorgu += 1; return db.tek(sql, p); },
      } satisfies Db, idler, bas, bit));
      assert.equal(sorgu, 1);
      const tekil = new Map<number, unknown>();
      for (const id of new Set(idler)) {
        const izinler = await vt.tx((db) => kisininIzinleri(db, id, bas, bit));
        if (izinler !== null) tekil.set(id, izinler);
      }
      assert.deepEqual(toplu, tekil, `${bas} - ${bit}`);
      assert.ok(!toplu.has(kisi.c) && toplu.get(kisi.b)?.length === 0, 'bağ yok ile izin yok ayrı');
    }
    assert.equal((await vt.tx((db) => kisilerinIzinleri(db, [kisi.a], '2026-10-01', '2026-11-30'))).get(kisi.a)?.length, 3);
    let bosSorgu = 0;
    const bos = await vt.tx((db) => kisilerinIzinleri({ sorgu: (sql, p) => { bosSorgu += 1; return db.sorgu(sql, p); }, tek: db.tek.bind(db) }, [], '2026-10-01', '2026-10-31'));
    assert.deepEqual([bos.size, bosSorgu], [0, 0]);
  });

  test('kalan yıllık izin: hak İK motorundan, yalnız onaylı yıllık izin düşer; işe giriş yoksa hak ve kalan null; personel yoksa null', async () => {
    const vt = ortam!.vt;
    assert.deepEqual(await vt.tx((db) => kisininKalanIzni(db, kisi.a, '2026-10-14')), {
      hakGun: 90, kalanGun: 85, kullanilanGun: 5, bekleyenGun: 3, sonrakiHakTarihi: '2027-01-15', sonrakiHakGun: 20,
    });
    assert.deepEqual(await vt.tx((db) => kisininKalanIzni(db, kisi.b, '2026-10-14')), {
      hakGun: null, kalanGun: null, kullanilanGun: 0, bekleyenGun: 0, sonrakiHakTarihi: null, sonrakiHakGun: null,
    });
    assert.equal(await vt.tx((db) => kisininKalanIzni(db, kisi.c, '2026-10-14')), null);
    await assert.rejects(vt.tx((db) => kisininKalanIzni(db, kisi.a, '14.10.2026')), /YYYY-AA-GG/);
  });
});

describe('İK disari: resmî tatil günleri (IK-80, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  before(async () => { ortam = await testVeritabaniKur('ik_disari_tatil'); });
  after(async () => { await ortam?.kaldir(); });

  test('IK-80: ayar kaydedilmemişse tatil yok, kaydedilmişse İK listesi okunur; her yıl tekrarlayan satır her yıla açılır', async () => {
    const vt = ortam!.vt;
    assert.deepEqual(await vt.tx((db) => resmiTatilGunleri(db, '2026-01-01', '2026-12-31')), [], 'varsayılan liste takvime girmez');
    await vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'Deneme tatil', kullaniciAdi: 'ik-disari-tatil', parola: 'dogru-parola-1' });
      const yon = (await kullaniciYukle(db, id)) as Kullanici;
      await ayarKaydet(db, yon, { tatiller: '01-01 Yılbaşı\n2027-03-10 Deneme Bayramı\n02-29 Artık gün' }, null);
    });
    assert.deepEqual(await vt.tx((db) => resmiTatilGunleri(db, '2026-12-31', '2028-03-01')), [
      { tarih: '2027-01-01', ad: 'Yılbaşı' }, { tarih: '2027-03-10', ad: 'Deneme Bayramı' }, { tarih: '2028-01-01', ad: 'Yılbaşı' }, { tarih: '2028-02-29', ad: 'Artık gün' },
    ]);
    await vt.tx(async (db) => { await db.sorgu('DELETE FROM ik_resmi_tatil'); });
    assert.deepEqual(await vt.tx((db) => resmiTatilGunleri(db, '2026-01-01', '2026-12-31')), [], 'boş kaydedilmiş liste tatilsizdir');
  });
});

describe('İK disari: kişilerin çıkış tarihleri (W8, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const kisi: Record<'cikan' | 'kalan' | 'iptalli' | 'bagsiz', number> = { cikan: 0, kalan: 0, iptalli: 0, bagsiz: 0 };

  before(async () => {
    ortam = await testVeritabaniKur('ik_disari_cikis');
    await ortam.vt.tx(async (db) => {
      const [im] = await db.sorgu<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('IKD4', 'Merkez') RETURNING id");
      const yonId = await yoneticiOlustur(db, { ad: 'Deneme yönetici', kullaniciAdi: 'ik-cikis-yon', parola: 'dogru-parola-1' });
      for (const k of Object.keys(kisi) as (keyof typeof kisi)[]) {
        kisi[k] = await yoneticiOlustur(db, { ad: `Deneme ${k}`, kullaniciAdi: `ik-cikis-${k}`, parola: 'dogru-parola-1' });
      }
      const yon = (await kullaniciYukle(db, yonId)) as Kullanici;
      const personel = (id: string, ek: Govde): Govde => ({ id, kind: 'emp', ad: id, soyad: 'Deneme', isMerkeziId: im!.id, ...ek });
      await kaydet(db, yon, 'personel', 'emp_cikan', personel('emp_cikan', { kisiId: kisi.cikan, cikisTarihi: '2026-11-10' }), null);
      await kaydet(db, yon, 'personel', 'emp_kalan', personel('emp_kalan', { kisiId: kisi.kalan }), null);
      const eski = await kaydet(db, yon, 'personel', 'emp_eski', personel('emp_eski', { kisiId: kisi.iptalli, cikisTarihi: '2026-01-31' }), null);
      await iptalEt(db, yon, 'personel', 'emp_eski', eski.kayit.surum);
      await kaydet(db, yon, 'personel', 'emp_yeni', personel('emp_yeni', { kisiId: kisi.iptalli }), null);
    });
  });
  after(async () => { await ortam?.kaldir(); });

  test('çıkış tarihi kişiye bağlı, iptal edilmemiş personelden döner; çıkışsız personel null, personeli olmayan kişi haritada yok; tek sorgu', async () => {
    const vt = ortam!.vt;
    let sorgu = 0;
    const harita = await vt.tx((db) => kisilerinCikisTarihleri({
      sorgu: (sql, p) => { sorgu += 1; return db.sorgu(sql, p); },
      tek: (sql, p) => { sorgu += 1; return db.tek(sql, p); },
    } satisfies Db, [kisi.cikan, kisi.kalan, kisi.iptalli, kisi.bagsiz, kisi.cikan]));
    assert.equal(sorgu, 1);
    assert.deepEqual(harita, new Map<number, string | null>([[kisi.cikan, '2026-11-10'], [kisi.kalan, null], [kisi.iptalli, null]]));
    let bosSorgu = 0;
    const bos = await vt.tx((db) => kisilerinCikisTarihleri({ sorgu: (sql, p) => { bosSorgu += 1; return db.sorgu(sql, p); }, tek: db.tek.bind(db) }, []));
    assert.deepEqual([bos.size, bosSorgu], [0, 0]);
  });
});
