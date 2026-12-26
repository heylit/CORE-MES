// 5104: sevkiyatın tek iş tablosu. Her iş bir satır; araç, durak, yük ve görünen durum gerçek plandan okunur. Gerçek PostgreSQL.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { RotaOgesi, SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { aracaVer } from './araca-ver.ts';
import { sevkiyatIsleri } from './isler-tablosu.ts';
import { sevkiyatIsiDurumu, type GorunenGirdi } from './kurallar.ts';
import { planaAl } from './plana-al.ts';
import type { HaritaKaynagi } from './servis.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';
import { izgaraKaynagi } from './test-agi.ts';
import { soforluOnayla, yoldaSonuc } from './sofor-ortak.test.ts';

const BUGUN = '2026-12-09';
const TUM = { baslangic: '2000-01-01', bitis: '2099-12-31' };
const kaynak = izgaraKaynagi();
const haritasiz: HaritaKaynagi = () => Promise.resolve(null);
let ortam: TestVeritabani;
let kisiId = 0, aracId = 0;
let firmaA = 0, firmaB = 0, noktasiz = 0, noktaB = 0;
const tx = <T>(is: (db: Db) => Promise<T>) => ortam.vt.tx(is);
const ekle = async (sql: string, d: unknown[]) => (await ortam.sahip.tek<{ id: number }>(`${sql} RETURNING id`, d))!.id;

const aracAc = async (ad: string) => (await tx((db) => servis.aracEkle(db, { ad, tur: 'kamyonet', plaka: null, kapasiteKilogram: 1000, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null }))).id;

before(async () => {
  ortam = await testVeritabaniKur('sevkiyat_isler_tablosu');
  kisiId = await tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
  const firma = (ad: string) => ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2)", [ad, kisiId]);
  firmaA = await firma('ORN Firma A'); firmaB = await firma('ORN Firma B'); noktasiz = await firma('ORN Noktasız');
  const nokta = async (ad: string, tur: 'fabrika' | 'musteri', satir: number, sutun: number, firmaId: number | null) =>
    (await tx((db) => sorgu.noktaEkle(db, { ad, tur, enlem: 39.90 + satir * 0.01, boylam: 32.70 + sutun * 0.01, adres: `${ad} adresi`, durakSuresiDakika: 10, firmaId }))).id;
  await nokta('ORN Fabrika', 'fabrika', 0, 0, null);
  await nokta('ORN Nokta A', 'musteri', 2, 9, firmaA);
  noktaB = await nokta('ORN Nokta B', 'musteri', 9, 3, firmaB);
  aracId = await aracAc('ORN Araç');
});
after(() => ortam.kaldir());

const kalem = (aciklama: string, firmaId = firmaA, yon = 'gidis') => ekle(
  "INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, adet, istenen_tarih, elle_turu, aciklama) VALUES ('elle', $1, $2, 3, '2026-12-10', 'diger', $3)", [yon, firmaId, aciklama]);
const planaKoy = async (kalemId: number, tarih: string) => (await tx((db) => planaAl(db, { kisiId, yetkili: () => true }, { anahtarlar: [`kalem:${String(kalemId)}`], tarih, erkenGerekce: null }, BUGUN))).isIdleri[0]!;
const planla = async (tarih: string, ogeler: RotaOgesi[]) => {
  const surum = (await tx((db) => sorgu.planGetir(db, tarih)))?.surum ?? null;
  return tx((db) => servis.kaydet(db, tarih, { amac: 'sure', surum, rotalar: [{ aracId, kilitli: false, ogeler }] }, haritasiz));
};
const onayla = async (tarih: string) => tx(async (db) => soforluOnayla(db, tarih, (await sorgu.planGetir(db, tarih))!.surum, kaynak, kisiId));
const oku = (aralik = TUM) => tx((db) => sevkiyatIsleri(db, aralik));
const bul = async (aciklama: string, aralik = TUM): Promise<SevkiyatIsi> => {
  const s = (await oku(aralik)).filter((x) => x.aciklama === aciklama);
  assert.equal(s.length, 1, `${aciklama} tam bir satır olmalı`);
  return s[0]!;
};
const kalemsizIs = (aciklama: string, tarih: string, ek: object = {}) => tx((db) => servis.isEkle(db, {
  tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: noktaB, tarih, agirlikKilogram: null, paletSayisi: null, durakSuresiDakika: null,
  alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama, sabitAracId: null, ...ek,
}));

test('K1: kalemli iş ile kalemsiz iş birer satırdır; işe çevrilen kalem iki kez görünmez, anahtarlar tektir', async () => {
  const k = await kalem('ORN kalemli');
  const once = await bul('ORN kalemli');
  assert.equal(once.is, null);
  await planaKoy(k, '2026-12-10');
  const is = await kalemsizIs('ORN kalemsiz', '2026-12-10', { belgeNo: 'ORN-B1', agirlikKilogram: 120, paletSayisi: 2, birakisEnErken: '09:00', birakisEnGec: '11:30' });
  assert.equal((await bul('ORN kalemli')).kalemId, k);
  const y = await bul('ORN kalemsiz');
  assert.deepEqual([y.anahtar, y.kaynak, y.kalemId, y.firmaAd, y.belgeNo, Number(y.kilogram), y.palet, y.saat, y.yer?.ad, y.durum],
    [`is:${String(is.id)}`, 'elle', null, 'ORN Firma B', 'ORN-B1', 120, 2, { enErken: '09:00', enGec: '11:30' }, 'ORN Firma B', 'arac-bekliyor']);
  const anahtarlar = (await oku()).map((x) => x.anahtar);
  assert.equal(new Set(anahtarlar).size, anahtarlar.length);
});

test('K3: bilinmeyen yük, saat, yer, araç ve ölçü null gelir; sıfır yazılmaz', async () => {
  await kalem('ORN bilinmeyen', noktasiz);
  const x = await bul('ORN bilinmeyen');
  assert.deepEqual([x.kilogram, x.palet, x.paletOrtak, x.saat, x.yer, x.arac, x.olcu, x.belgeNo, x.yapilamadi], [null, null, false, null, null, null, null, null, null]);
  await kalemsizIs('ORN yüksüz iş', '2026-12-10', { agirlikKilogram: 0 });
  assert.equal((await bul('ORN yüksüz iş')).kilogram, null);
});

test('K2: araca verilen iş araç ve durak numarasıyla gelir; aynı noktanın işleri tek durak, ara dönüş durak değildir', async () => {
  const T = '2026-12-14';
  const a = await planaKoy(await kalem('ORN durak 1'), T), a2 = await planaKoy(await kalem('ORN durak 1 ek'), T), b = await planaKoy(await kalem('ORN durak 2', firmaB), T);
  await planla(T, [{ isId: a, alis: false }, { isId: a2, alis: false }, { araDonus: true }, { isId: b, alis: false }]);
  const ozet = async (ad: string) => { const x = await bul(ad); return [x.durum, x.arac?.ad, x.arac?.sira, x.arac?.onayli]; };
  assert.deepEqual(await ozet('ORN durak 1'), ['aracta', 'ORN Araç', 1, false]);
  assert.deepEqual(await ozet('ORN durak 1 ek'), ['aracta', 'ORN Araç', 1, false]);
  assert.deepEqual(await ozet('ORN durak 2'), ['aracta', 'ORN Araç', 2, false]);
  await onayla(T);
  assert.deepEqual(await ozet('ORN durak 2'), ['onayli', 'ORN Araç', 2, true]);
});

test('K2: aynı noktada alınan ve bırakılan iş iki duraktır; numara aracın durak listesiyle aynıdır', async () => {
  const T = '2026-12-19';
  const a = await planaKoy(await kalem('ORN bırakılan', firmaB), T), b = await planaKoy(await kalem('ORN sonraki'), T);
  const alim = (await kalemsizIs('ORN alınan', T, { tur: 'alim', alisNoktasiId: noktaB, birakisNoktasiId: null })).id;
  await planla(T, [{ isId: alim, alis: true }, { isId: a, alis: false }, { isId: b, alis: false }]);
  assert.deepEqual(await Promise.all(['ORN alınan', 'ORN bırakılan', 'ORN sonraki'].map(async (ad) => (await bul(ad)).arac?.sira)), [1, 2, 3]);
});

test('K2: depodan çıkan iş yüklüdür; götürülemezse yük araçta kalır, aralık dışında da listede durur, teslimle biter', async () => {
  const T = '2026-12-15';
  const k = await kalem('ORN götürülemeyen');
  const isId = await planaKoy(k, T);
  await planla(T, [{ isId, alis: false }]);
  await onayla(T);
  await ortam.sahip.sorgu("UPDATE sevkiyat_bekleyen SET depo_zamani = '2026-12-15T06:00:00Z', depo_kisi_id = $2 WHERE id = $1", [k, kisiId]);
  const yuklu = await bul('ORN götürülemeyen');
  assert.deepEqual([yuklu.durum, yuklu.aractaKaldi, yuklu.depo?.kisiAd], ['yuklendi', false, 'Deneme Yönetici']);

  await tx((db) => yoldaSonuc(db, isId, { durum: 'yapilamadi', tarih: T, not: 'ORN kapalıydı' }, kisiId));
  const donen = await bul('ORN götürülemeyen', { baslangic: '2027-03-01', bitis: '2027-03-31' });
  assert.deepEqual([donen.durum, donen.aractaKaldi, donen.arac, donen.yapilamadi], ['yuklendi', true, null, { sayi: 1, not: 'ORN kapalıydı', aracAd: 'ORN Araç' }]);

  await tx((db) => yoldaSonuc(db, isId, { durum: 'tamamlandi', tarih: '2026-12-16', not: null }, kisiId));
  const biten = await bul('ORN götürülemeyen');
  assert.deepEqual([biten.durum, biten.aractaKaldi], ['tamamlandi', false]);
});

test('K2: yapılamayan iş ertesi gün başka araca verilince yeni aracı ve günü görünür; alım işinin saati alış saatidir', async () => {
  const T = '2026-12-22', ERTESI = '2026-12-23';
  const ikinci = await aracAc('ORN İkinci Araç');
  const is = await kalemsizIs('ORN yeniden verilen', T);
  await planla(T, [{ isId: is.id, alis: false }]);
  await onayla(T);
  await tx((db) => yoldaSonuc(db, is.id, { durum: 'yapilamadi', tarih: T, not: 'ORN kapalıydı' }, kisiId));
  await tx((db) => aracaVer(db, { kisiId, yetkili: () => true }, ERTESI, { anahtarlar: [], isIdleri: [is.id], aracId: ikinci, amac: 'sure', surum: null }, haritasiz, BUGUN));
  const x = await bul('ORN yeniden verilen');
  assert.deepEqual([x.arac?.ad, x.is?.tarih, x.yapilamadi?.aracAd], ['ORN İkinci Araç', ERTESI, 'ORN Araç']);
  await kalemsizIs('ORN saatli alım', T, { tur: 'alim', alisNoktasiId: noktaB, birakisNoktasiId: null, alisEnErken: '13:00', alisEnGec: '14:30' });
  assert.deepEqual((await bul('ORN saatli alım')).saat, { enErken: '13:00', enGec: '14:30' });
});

test('K2: teslimi geri alınıp havuza dönen iş eski aracında görünmez', async () => {
  const T = '2026-12-08';
  const is = await kalemsizIs('ORN yeniden açılan', T);
  await planla(T, [{ isId: is.id, alis: false }]);
  await onayla(T);
  await tx((db) => yoldaSonuc(db, is.id, { durum: 'tamamlandi', tarih: T, not: null }, kisiId));
  assert.equal((await bul('ORN yeniden açılan')).arac?.ad, 'ORN Araç');
  await tx((db) => servis.isDurumuDegistir(db, is.id, { durum: 'havuzda', tarih: T, not: null }, kisiId));
  const acilan = await bul('ORN yeniden açılan');
  assert.deepEqual([acilan.durum, acilan.arac], ['arac-bekliyor', null]);
});

test('K2, K4: onaylanıp sonucu yazılmayan eski iş (yüklü kalemli, kalemsiz) teslimi yazılana kadar her aralıkta gelir', async () => {
  const T = '2026-12-21', SONRA = { baslangic: '2027-02-01', bitis: '2027-02-28' };
  const k = await kalem('ORN sonucu yazılmayan', firmaB), isId = await planaKoy(k, T), kalemsiz = (await kalemsizIs('ORN sonucu yazılmayan kalemsiz', T)).id;
  await planla(T, [{ isId, alis: false }, { isId: kalemsiz, alis: false }]);
  await onayla(T);
  await ortam.sahip.sorgu("UPDATE sevkiyat_bekleyen SET depo_zamani = '2026-12-21T06:00:00Z', depo_kisi_id = $2 WHERE id = $1", [k, kisiId]);
  assert.deepEqual([(await bul('ORN sonucu yazılmayan', SONRA)).durum, (await bul('ORN sonucu yazılmayan kalemsiz', SONRA)).durum], ['yuklendi', 'onayli']);
  for (const id of [isId, kalemsiz]) await tx((db) => yoldaSonuc(db, id, { durum: 'tamamlandi', tarih: T, not: null }, kisiId));
  assert.equal((await oku(SONRA)).filter((x) => x.aciklama?.startsWith('ORN sonucu yazılmayan')).length, 0);
});

test('K4: "Geciken" kartının saydığı iş tabloda da gelir: istenen günü geçmiş, araca aralıktan sonraki bir gün için verilmiş', async () => {
  const DAR = { baslangic: '2026-12-01', bitis: '2026-12-31' };
  const say = async () => (await tx((db) => sorgu.ozetSay(db))).gecikmis;
  const once = await say(), { id } = await kalemsizIs('ORN ileri güne kalan', '2099-05-04');
  assert.equal(await say(), once);
  assert.equal((await oku(DAR)).some((x) => x.is?.id === id), false);
  await ortam.sahip.sorgu("UPDATE sevkiyat_isi SET istenen_tarih = current_date - 1 WHERE id = $1", [id]);
  assert.equal(await say(), once + 1);
  assert.deepEqual((({ is, istenenTarih }) => [is?.tarih, is?.durum, istenenTarih !== null])(await bul('ORN ileri güne kalan', DAR)), ['2099-05-04', 'havuzda', true]);
});

test('K2: görünen durum kuralı', () => {
  const g = (ek: Partial<GorunenGirdi>): GorunenGirdi => ({ asama: 'havuzda', yon: 'gidis', tasima: 'biz', kalemli: true, aracYolda: false, is: { durum: 'havuzda', yapilamadiSayisi: 0 }, ...ek });
  const is = (durum: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi', yapilamadiSayisi = 0) => ({ durum, yapilamadiSayisi });
  const durum = (ek: Partial<GorunenGirdi>) => sevkiyatIsiDurumu(g(ek)).durum;
  assert.equal(durum({ asama: 'hazir', is: null }), 'hazir');
  assert.equal(durum({ asama: 'hazir-degil', is: null }), 'hazir-degil');
  assert.equal(durum({}), 'arac-bekliyor');
  assert.equal(durum({ asama: 'planlandi', is: is('planlandi') }), 'aracta');
  assert.equal(durum({ asama: 'depoda', is: is('yolda') }), 'onayli', 'depoya düşmüş kalem yüklenene kadar onaylıdır');
  assert.equal(durum({ asama: 'depoda', tasima: 'firma', is: null }), 'depoda');
  assert.equal(durum({ asama: 'tamamlandi', tasima: 'firma', is: null }), 'tamamlandi', 'firmanın aldığı iş depo çıkışıyla biter');
  assert.equal(durum({ asama: 'tamamlandi', yon: 'gelis', is: is('yolda') }), 'tamamlandi', 'gelen işi depo kabulü bitirir');
  assert.equal(durum({ asama: 'depoda', yon: 'gelis', is: is('tamamlandi') }), 'depoda', 'araç getirdi, depo kabul etmedi');
  assert.deepEqual(sevkiyatIsiDurumu(g({ asama: 'tamamlandi', is: is('yolda') })), { durum: 'yuklendi', aractaKaldi: false });
  assert.deepEqual(sevkiyatIsiDurumu(g({ asama: 'tamamlandi', is: is('planlandi', 1) })), { durum: 'yuklendi', aractaKaldi: true });
  assert.deepEqual(sevkiyatIsiDurumu(g({ asama: 'tamamlandi', is: is('yolda', 1) })), { durum: 'yuklendi', aractaKaldi: false }, 'ikinci kez yola çıkan yük yoldadır');
  assert.equal(durum({ asama: 'tamamlandi', aracYolda: true, is: is('yolda') }), 'yolda');
  assert.equal(durum({ asama: 'yolda', kalemli: false, aracYolda: true, is: is('yolda') }), 'yolda', 'kalemsiz iş de aracıyla yola çıkar');
  assert.equal(durum({ asama: 'tamamlandi', aracYolda: true, is: is('havuzda', 1) }), 'yuklendi', 'götürülemeyip havuza dönen iş yolda sayılmaz');
  assert.equal(durum({ asama: 'tamamlandi', yon: 'gelis', aracYolda: true, is: is('tamamlandi') }), 'tamamlandi');
  assert.equal(durum({ asama: 'depoda', tasima: 'firma', aracYolda: true, is: null }), 'depoda');
  assert.equal(durum({ asama: 'tamamlandi', kalemli: false, is: is('tamamlandi') }), 'tamamlandi');
});
