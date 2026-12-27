// 5104 D4: siparişsiz malzeme alma, evrak, araç bakımı ve kayıtsız adres (K14-K16). Gerçek PostgreSQL, uydurma yol ağı.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { elleKalemGovdesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { aracaVer } from './araca-ver.ts';
import { elleKalemAc, yerIsaretle } from './elle-is.ts';
import { sevkiyatIsleri } from './isler-tablosu.ts';
import { seferYaz, yolaCikti } from './sefer.ts';
import * as servis from './servis.ts';
import { soforAc } from './sofor-ortak.test.ts';
import * as sorgu from './sorgular.ts';
import { kontrolIsleri } from './sorgular/kontrol-listesi/sorgular.ts';
import { izgaraKaynagi } from './test-agi.ts';
import { depoBekleyenleri, depoCikisiYaz, isTetikle, tasimaDegistir, type Yazan } from './tum-isler.ts';

const kaynak = izgaraKaynagi();
let ortam: TestVeritabani;
let firma = 0, noktasizFirma = 0, arac = 0, sofor = 0;
let hepsi: Yazan = { kisiId: 0, yetkili: () => true };
const tx = <T>(is: (db: Db) => Promise<T>) => ortam.vt.tx(is);

before(async () => {
  ortam = await testVeritabaniKur('sevkiyat_yeni_is');
  sofor = await tx((db) => soforAc(db, 'ORN Şoför'));
  hepsi = { kisiId: sofor, yetkili: () => true };
  const firmaAc = async (ad: string) => (await ortam.sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [ad, sofor]))!.id;
  firma = await firmaAc('ORN Firma'); noktasizFirma = await firmaAc('ORN Noktasız');
  const nokta = (ad: string, tur: 'fabrika' | 'musteri', enlem: number, boylam: number, firmaId: number | null) => tx((db) => sorgu.noktaEkle(db, { ad, tur, enlem, boylam, adres: null, durakSuresiDakika: 10, firmaId }));
  await nokta('ORN Fabrika', 'fabrika', 39.90, 32.70, null); await nokta('ORN Firma', 'musteri', 39.92, 32.79, firma);
  arac = (await tx((db) => servis.aracEkle(db, {
    ad: 'ORN Araç', tur: 'kamyonet', plaka: null, kapasiteKilogram: 1000, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null,
  }))).id;
});
after(() => ortam.kaldir());

const govde = (ek: object) => elleKalemGovdesi.parse({ tur: 'evrak', yon: 'gidis', firmaId: null, malzemeNo: null, adet: null, aciklama: 'ORN iş', istenenTarih: '2026-11-02', tasima: 'biz', donusTarihi: null, ...ek });
const ac = async (ek: object) => { const g = govde(ek); return (await tx((db) => elleKalemAc(db, hepsi, g)))[0]!; };
const tablo = async (kalemId: number) => (await tx((db) => sevkiyatIsleri(db, { baslangic: '2000-01-01', bitis: '2099-12-31' }))).find((x) => x.kalemId === kalemId)!;
const surum = async (tarih: string) => (await tx((db) => sorgu.planGetir(db, tarih)))?.surum ?? null;
const ver = async (tarih: string, kalemler: number[]) => { const s = await surum(tarih); return tx((db) => aracaVer(db, hepsi, tarih, { anahtarlar: kalemler.map((k) => `kalem:${String(k)}`), isIdleri: [], aracId: arac, amac: 'sure', surum: s }, kaynak, tarih)); };
const yolaCikar = async (tarih: string) => {
  let s = await surum(tarih); await tx((db) => seferYaz(db, hepsi, tarih, arac, { surum: s, soforKisiId: sofor, cikisSaati: null }, kaynak));
  s = await surum(tarih); await tx((db) => servis.onayla(db, tarih, s!, kaynak, sofor, arac));
  s = await surum(tarih); await tx((db) => yolaCikti(db, sofor, tarih, arac, s!, kaynak, tarih));
};
const isId = async (kalemId: number) => (await tablo(kalemId)).is!.id;
const sayi = async (sql: string) => (await ortam.sahip.tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`))!.n;
const ADRESLI = { enlem: 39.95, boylam: 32.75 };

test('K15: adresi yazılan iş yeri işaretlenmeden araca verilemez; işaretlenince aynı adresteki öteki işle birlikte verilir', async () => {
  const T = '2026-11-02', a = await ac({ yerMetni: 'ORN Sanayi 12', istenenTarih: T }), b = await ac({ yerMetni: 'orn sanayı 12', istenenTarih: T }), baska = await ac({ yerMetni: 'ORN Başka 3', istenenTarih: T });
  assert.deepEqual([(await tablo(a)).firmaAd, (await tablo(a)).noktaId], ['ORN Sanayi 12', null]);
  assert.equal((await tx((db) => servis.bekleyenleriListele(db))).find((x) => x.id === a)!.firmaAd, 'ORN Sanayi 12');
  await assert.rejects(ver(T, [a]), /haritada yeri yok; önce yerini işaretleyin/);
  const satir = await tx((db) => yerIsaretle(db, a, ADRESLI));
  assert.ok(satir.noktaId);
  assert.deepEqual([(await tablo(b)).noktaId, (await tablo(baska)).noktaId], [satir.noktaId, null], 'yalnız aynı adres');
  const n = (await tx((db) => sorgu.noktalariGetir(db))).find((x) => x.id === satir.noktaId)!;
  assert.deepEqual([n.ad, n.tur, Number(n.enlem), Number(n.boylam), n.durakSuresiDakika], ['ORN Sanayi 12', 'diger', 39.95, 32.75, 20]);
  await assert.rejects(tx((db) => yerIsaretle(db, a, ADRESLI)), /işaretlenmiş/);
  await ver(T, [a, b]);
  assert.equal((await tablo(a)).durum, (await tablo(b)).durum);
  assert.equal((await tablo(a)).yer?.noktaId, satir.noktaId);
  // Fabrikanın adı yazılırsa fabrika iş noktası olmaz.
  const fabrikada = await ac({ yerMetni: 'ORN Fabrika' });
  assert.equal((await tablo(fabrikada)).noktaId, null);
  await assert.rejects(tx((db) => yerIsaretle(db, fabrikada, ADRESLI)), /fabrikanın adıdır/);
  // Sonraki iş aynı adresle açılınca yer yeniden sorulmaz.
  assert.equal((await tablo(await ac({ yerMetni: 'ORN SANAYİ 12' }))).noktaId, satir.noktaId);
});

// Bir bağlantının beklettikleri, bekleyenlerin beklettikleriyle birlikte.
const bekleyenler = async (pid: number) => (await ortam.sahip.tek<{ n: number }>(
  `WITH RECURSIVE z(pid) AS (SELECT $1::int UNION SELECT a.pid FROM pg_stat_activity a JOIN z ON z.pid = ANY(pg_blocking_pids(a.pid))) SELECT count(*)::int - 1 AS n FROM z`, [pid]))!.n;
test('K15: aynı adresli iki iş aynı anda işaretlenir: biri yazar, öteki "işaretlenmiş" alır; kilitlenme olmaz, tek nokta açılır', async () => {
  const a = await ac({ yerMetni: 'ORN Aynı Anda 5' }), b = await ac({ yerMetni: 'ORN AYNI ANDA 5' });
  let birak = (): void => undefined;
  const kapi = new Promise<void>((r) => { birak = r; }), tutan = { pid: 0 };
  // İlk iş dışarıdan tutulurken iki işaretleme sıraya girer; kalemini tek başına kilitleyen işaretleme burada kesin kilitlenir.
  const tutma = tx(async (db) => { tutan.pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid; await sorgu.bekleyenKilitle(db, a); await kapi; });
  const bekle = async (n: number) => { for (let i = 0; i < 200 && (tutan.pid === 0 || await bekleyenler(tutan.pid) < n); i++) await new Promise((r) => { setTimeout(r, 25); }); assert.equal(await bekleyenler(tutan.pid), n); };
  await bekle(0);
  const ilk = tx((db) => yerIsaretle(db, a, ADRESLI)).then((x) => x.noktaId, (e: Error) => e.message);
  await bekle(1);
  const ikinci = tx((db) => yerIsaretle(db, b, { enlem: 39.96, boylam: 32.76 })).then((x) => x.noktaId, (e: Error) => e.message);
  await bekle(2);
  birak(); await tutma;
  const [x, y] = await Promise.all([ilk, ikinci]);
  assert.equal(typeof x, 'number', String(x));
  assert.match(String(y), /işaretlenmiş/);
  assert.deepEqual([(await tablo(a)).noktaId, (await tablo(b)).noktaId], [x, x]);
  assert.equal(await sayi("sevkiyat_noktasi WHERE ad ILIKE 'ORN Ayn_ Anda 5'"), 1);
});

test('K15: pasifleşen noktanın adresi yeniden işaretlenir; firması olan iş işaretlenmez', async () => {
  const a = await ac({ yerMetni: 'ORN Eski Yer' }), ilk = (await tx((db) => yerIsaretle(db, a, ADRESLI))).noktaId;
  await ortam.sahip.sorgu('UPDATE sevkiyat_noktasi SET aktif = false WHERE id = $1', [ilk]);
  assert.equal((await tablo(a)).noktaId, null);
  const yeni = (await tx((db) => yerIsaretle(db, a, ADRESLI))).noktaId;
  assert.ok(yeni !== null && yeni !== ilk);
  await assert.rejects(tx(async (db) => yerIsaretle(db, (await elleKalemAc(db, hepsi, govde({ firmaId: noktasizFirma })))[0]!, ADRESLI)), /kayıtlı firmadır/);
});

test('5276 E3: aramadan sonra pasif yapılan firmaya iş açılmaz; neden firma alanına yazılır, firma yeniden açılınca kabul edilir', async () => {
  const aktiflik = (x: boolean) => ortam.sahip.sorgu('UPDATE musteri_tedarikci_firma SET aktif = $2 WHERE id = $1', [firma, x]);
  const once = await sayi('sevkiyat_bekleyen');
  await aktiflik(false);
  await assert.rejects(ac({ firmaId: firma }), (h: { mesaj?: string; message: string; alan?: string }) => /artık pasif; başka firma seçin/.test(h.message) && h.alan === 'firmaId');
  await assert.rejects(ac({ firmaId: 987654 }), /Firma bulunamadı/);
  assert.equal(await sayi('sevkiyat_bekleyen'), once);
  await aktiflik(true);
  assert.ok(await ac({ firmaId: firma }));
});

test('K14: ağırlık yeri belli işte işin yüküne, belli değilse açıklamaya yazılır; eski türlerde iş açılmaz', async () => {
  const yerli = await tablo(await ac({ tur: 'malzeme', yon: 'gelis', firmaId: firma, kilogram: 40.5 })), yersiz = await tablo(await ac({ tur: 'malzeme', yon: 'gelis', yerMetni: 'ORN Kilolu', kilogram: 40.5 }));
  assert.deepEqual([Number(yerli.kilogram), yerli.aciklama, yerli.is === null], [40.5, 'ORN iş', false]);
  assert.deepEqual([yersiz.kilogram, yersiz.aciklama, yersiz.is], [null, 'ORN iş · 40,5 kg', null]);
  const noktasiz = await tablo(await ac({ tur: 'malzeme', yon: 'gelis', firmaId: noktasizFirma, kilogram: 12 }));
  assert.deepEqual([noktasiz.kilogram, noktasiz.aciklama, noktasiz.is], [null, 'ORN iş · 12 kg', null], 'kayıtlı ama haritada yeri olmayan firma');
  const firmaTasir = await tablo(await ac({ tur: 'numune', firmaId: firma, tasima: 'firma', kilogram: 7 }));
  assert.deepEqual([firmaTasir.is, firmaTasir.aciklama], [null, 'ORN iş · 7 kg']);
  for (const tur of ['numune', 'tamir', 'kalibrasyon', 'iade', 'diger']) {
    const s = await tablo(await ac({ tur, firmaId: firma }));
    assert.deepEqual([s.elleTuru, s.is, s.firmaAd], [tur, null, 'ORN Firma']);
  }
  await assert.rejects(ac({ firmaId: 999_999 }), /Firma bulunamadı/);
  await assert.rejects(ac({}), /Firmayı seçin ya da adresi yazın/);
});

test('K16: malzeme, evrak ve araç işi depoya düşmez, stok yazmaz, yola çıkışı bekletmez; sonucu girilince kapanır', async () => {
  const T = '2026-11-03', hareket = await sayi('stok_hareketi');
  await ortam.sahip.sorgu("INSERT INTO sevkiyat_kontrol_maddesi (metin, sira, ekleyen_kisi_id) VALUES ('ORN madde', 1, $1)", [sofor]);
  const malzeme = await ac({ tur: 'malzeme', yon: 'gelis', firmaId: firma, istenenTarih: T }), evrak = await ac({ firmaId: firma, istenenTarih: T }), bakim = await ac({ tur: 'arac', yerMetni: 'ORN Servis', istenenTarih: T }), uc = [malzeme, evrak, bakim];
  await tx((db) => yerIsaretle(db, bakim, ADRESLI));
  const depoda = async () => (await tx((db) => depoBekleyenleri(db))).filter((d) => uc.includes(d.kalemId)).length;
  await ver(T, uc);
  await assert.rejects(tx(async (db) => isTetikle(db, sofor, await isId(evrak))), /depo hareketi yok/);
  await assert.rejects(tx((db) => tasimaDegistir(db, sofor, evrak, 'firma')), /bizim araçla/);
  await yolaCikar(T);
  assert.equal(await depoda(), 0);
  assert.equal((await tx((db) => servis.gunPlani(db, T, kaynak))).rotalar.find((x) => x.aracId === arac)!.depoBekleyen, 0);
  await assert.rejects(tx((db) => depoCikisiYaz(db, sofor, evrak)));
  const kontrol = await tx(async (db) => kontrolIsleri(db, [await isId(evrak), await isId(bakim)]));
  assert.deepEqual(kontrol.map((k) => k.malsiz), [true, true]);
  for (const k of uc) { const is = await isId(k); await tx((db) => servis.isDurumuDegistir(db, is, { durum: 'tamamlandi', tarih: T, not: null }, sofor)); }
  for (const k of uc) assert.equal((await tablo(k)).durum, 'tamamlandi');
  assert.deepEqual([await depoda(), await sayi('stok_hareketi') - hareket, await sayi('sevkiyat_kontrol_listesiz')], [0, 0, 0]);
});

test('K16: depodan çıkan elle iş kayıtsız adrese de gider ve depo listesinde adresiyle durur; dönüşü aynı yeri alır', async () => {
  const T = '2026-11-04', g = govde({ tur: 'tamir', yerMetni: 'ORN Tamirci', istenenTarih: T, donusTarihi: '2026-11-09' });
  const [gidis, donus] = await tx((db) => elleKalemAc(db, hepsi, g)) as [number, number];
  const noktaId = (await tx((db) => yerIsaretle(db, gidis, ADRESLI))).noktaId;
  assert.equal((await tablo(donus)).noktaId, noktaId);
  await ver(T, [gidis]);
  let s = await surum(T); await tx((db) => seferYaz(db, hepsi, T, arac, { surum: s, soforKisiId: sofor, cikisSaati: null }, kaynak));
  s = await surum(T); await tx((db) => servis.onayla(db, T, s!, kaynak, sofor, arac));
  const d = (await tx((db) => depoBekleyenleri(db))).filter((x) => x.kalemId === gidis);
  assert.deepEqual(d.map((x) => [x.firmaId, x.yerMetni]), [[null, 'ORN Tamirci']]);
  assert.equal((await tx((db) => servis.gunPlani(db, T, kaynak))).rotalar.find((x) => x.aracId === arac)!.depoBekleyen, 1);
  s = await surum(T); await assert.rejects(tx((db) => yolaCikti(db, sofor, T, arac, s!, kaynak, T)), /depo/i);
});
