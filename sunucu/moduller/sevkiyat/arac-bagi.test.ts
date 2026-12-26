// 5104 D6: sevkiyat aracı İdari İşler'deki araca bağlıyken serviste, görevde ya da pasifse iş almaz. Günler uzak gelecektedir: gerçek saat sonucu değiştirmez.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { GunPlaniCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { idariDurum } from './arac-bagi.ts';
import { aracaVer } from './araca-ver.ts';
import { seferYaz, yeniSefer, yolaCikti } from './sefer.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';
import { soforAc } from './sofor-ortak.test.ts';
import { izgaraKaynagi } from './test-agi.ts';
import type { Yazan } from './tum-isler.ts';

const kaynak = izgaraKaynagi();
let ortam: TestVeritabani;
let ofis = 0, ali = 0, veli = 0, nokta = 0, k1 = 0, k2 = 0, i1 = 0, i2 = 0;
const tx = <T>(is: (db: Db) => Promise<T>) => ortam.vt.tx(is);
const hepsi: Yazan = { kisiId: 0, yetkili: () => true };
const ARAC = { tur: 'kamyonet' as const, plaka: null, kapasiteKilogram: 1000, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null };
const idariAc = async (plaka: string) => (await ortam.sahip.tek<{ id: number }>("INSERT INTO idari_isler_arac (plaka, tur, sahiplik, olusturan_kisi_id) VALUES ($1, 'kamyonet', 'sirket', $2) RETURNING id", [plaka, ofis]))!.id;
const idariYaz = (id: number, durum: string) => ortam.sahip.sorgu('UPDATE idari_isler_arac SET durum = $2 WHERE id = $1', [id, durum]);
const gorevAc = (aracId: number, tarih: string, donus: string) => ortam.sahip.sorgu(
  `INSERT INTO idari_isler_arac_gorevi (talep_eden_kisi_id, amac, varis, tarih, donus_tarihi, durum, arac_id, onaylayan_kisi_id, onay)
   VALUES ($1, 'ORN gizli amaç', 'ORN yer', $3, $4, 'onaylandi', $2, $1, '2026-01-01T06:00:00Z')`, [ofis, aracId, tarih, donus]);

before(async () => {
  ortam = await testVeritabaniKur('sevkiyat_arac_bagi');
  [ofis, ali, veli] = await tx(async (db) => [await soforAc(db, 'ORN Ofis'), await soforAc(db, 'ORN Şoför A'), await soforAc(db, 'ORN Şoför B')] as [number, number, number]);
  const noktaAc = async (ad: string, tur: 'fabrika' | 'diger', satir: number, sutun: number) =>
    (await tx((db) => sorgu.noktaEkle(db, { ad, tur, enlem: 39.90 + satir * 0.01, boylam: 32.70 + sutun * 0.01, adres: null, durakSuresiDakika: 10, firmaId: null }))).id;
  await noktaAc('ORN Fabrika', 'fabrika', 0, 0); nokta = await noktaAc('ORN A', 'diger', 2, 9);
  i1 = await idariAc('00 ORN 01'); i2 = await idariAc('00 ORN 02');
  k1 = (await tx((db) => servis.aracEkle(db, { ...ARAC, ad: 'ORN Araç 1', idariAracId: i1 }))).id;
  k2 = (await tx((db) => servis.aracEkle(db, { ...ARAC, ad: 'ORN Araç 2' }))).id;
});
after(() => ortam.kaldir());

const isAc = async (tarih: string) => (await tx((db) => servis.isEkle(db, {
  tarih, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: nokta, agirlikKilogram: 10, paletSayisi: null, durakSuresiDakika: null,
  alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: 'ORN iş', sabitAracId: null,
}))).id;
const plan = (tarih: string) => tx((db) => servis.gunPlani(db, tarih, kaynak));
const surum = async (tarih: string) => (await tx((db) => sorgu.planGetir(db, tarih)))?.surum ?? null;
const rota = (p: GunPlaniCevabi, aracId: number) => p.rotalar.find((r) => r.aracId === aracId)!;
const isleri = (p: GunPlaniCevabi, aracId: number) => rota(p, aracId).ogeler.flatMap((o) => ('isId' in o ? [o.isId] : []));
const sofor = async (tarih: string, aracId: number, soforKisiId: number) => { const s = await surum(tarih); return tx((db) => seferYaz(db, hepsi, tarih, aracId, { surum: s, soforKisiId, cikisSaati: null }, kaynak)); };
const ver = async (tarih: string, isIdleri: number[], aracId: number | null) => { const s = await surum(tarih); return tx((db) => aracaVer(db, hepsi, tarih, { anahtarlar: [], isIdleri, aracId, amac: 'sure', surum: s }, kaynak, tarih)); };
const kaydet = async (tarih: string, aracId: number, isIdleri: number[]) => { const s = await surum(tarih); return tx((db) => servis.kaydet(db, tarih, { amac: 'sure', surum: s, rotalar: [{ aracId, kilitli: false, ogeler: isIdleri.map((isId) => ({ isId, alis: false })) }] }, kaynak)); };
const dagit = async (tarih: string) => { const s = await surum(tarih); return tx((db) => servis.dagit(db, tarih, { amac: 'sure', kilitliAraclar: [], surum: s }, 'dagit', kaynak)); };
const onayla = async (tarih: string, aracId: number) => { const s = await surum(tarih); return tx((db) => servis.onayla(db, tarih, s!, kaynak, ofis, aracId)); };
const kapali = (engel: string) => ({ kod: 'GECERSIZ', message: `ORN Araç 1 seçilemez: ${engel}.` });

test('K21: serviste ya da pasif araca iş verilmez, nedeni yazar; bağsız araç eskisi gibi seçilir', async () => {
  const gun = '2099-03-02', a = await isAc(gun);
  assert.deepEqual([rota(await plan(gun), k1).idari, rota(await plan(gun), k2).idari], [{ engel: null, uyarilar: [] }, null]);
  for (const [durum, engel] of [['serviste', "İdari İşler'de serviste"], ['pasif', "İdari İşler'de pasif"]] as const) {
    await idariYaz(i1, durum);
    assert.equal(rota(await plan(gun), k1).idari?.engel, engel);
    await assert.rejects(ver(gun, [a], k1), kapali(engel));
    await assert.rejects(kaydet(gun, k1, [a]), kapali(engel));
  }
  assert.deepEqual(isleri(await ver(gun, [a], k2), k2), [a]);
  await idariYaz(i1, 'musait');
  assert.deepEqual(isleri(await ver(gun, [a], k1), k1), [a]);
});

test('K21: görev yalnız kendi günlerinde aracı kapatır; görevin amacı ve kişisi sevkiyata çıkmaz', async () => {
  await gorevAc(i1, '2099-03-10', '2099-03-11');
  const engeller = [];
  for (const gun of ['2099-03-09', '2099-03-10', '2099-03-11', '2099-03-12']) engeller.push(rota(await plan(gun), k1).idari?.engel);
  assert.deepEqual(engeller, [null, "İdari İşler'de o gün görevde", "İdari İşler'de o gün görevde", null]);
  assert.doesNotMatch(JSON.stringify(await plan('2099-03-10')), /gizli/);
  const a = await isAc('2099-03-10');
  await assert.rejects(ver('2099-03-10', [a], k1), kapali("İdari İşler'de o gün görevde"));
  await tx((db) => servis.isIptalEt(db, a));
});

test('K21: dağıtma kapalı aracı atlar ve adıyla söyler; başka araç yoksa nedeniyle reddeder', async () => {
  const gun = '2099-03-16', a = await isAc(gun);
  await sofor(gun, k1, ali);
  await idariYaz(i1, 'serviste');
  await assert.rejects(ver(gun, [a], null), { kod: 'GECERSIZ', message: "İş verilebilecek araç yok; işler kendiliğinden dağıtılamıyor. ORN Araç 1: İdari İşler'de serviste." });
  await sofor(gun, k2, veli);
  assert.deepEqual([isleri(await ver(gun, [a], null), k1), isleri(await plan(gun), k2)], [[], [a]]);
  const b = await isAc(gun), agir = await tx((db) => servis.isEkle(db, { tarih: gun, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: nokta, agirlikKilogram: 5000, paletSayisi: null, durakSuresiDakika: null,
    alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: 'ORN ağır', sabitAracId: null }));
  const c = await dagit(gun);
  assert.deepEqual([isleri(c, k1), isleri(c, k2).sort((x, y) => x - y)], [[], [a, b]]);
  assert.match(c.yerlesemeyen.find((y) => y.isId === agir.id)!.neden, /[^.]\. Seçilemediği için atlanan: ORN Araç 1 \(İdari İşler'de serviste\)\.$/);
  await idariYaz(i1, 'musait');
});

test('K21: öteki araç onaylıyken serviste olan yine atlanır; neden dolu araç değil, kapalı araç diye yazar', async () => {
  const gun = '2099-03-18', a = await isAc(gun);
  await ver(gun, [a], k2); await sofor(gun, k2, veli); await onayla(gun, k2);
  await sofor(gun, k1, ali);
  await idariYaz(i1, 'serviste');
  const b = await isAc(gun);
  const neden = { kod: 'GECERSIZ', message: "İş verilebilecek araç yok; işler kendiliğinden dağıtılamıyor. ORN Araç 1: İdari İşler'de serviste; ORN Araç 2: onaylı." };
  await assert.rejects(ver(gun, [b], null), neden);
  await assert.rejects(dagit(gun), neden);
  await idariYaz(i1, 'musait');
  assert.deepEqual(isleri(await ver(gun, [b], null), k1), [b]);
});

test('K21: onaylanmış araç servise girince de atlananlar arasında sayılmaz', async () => {
  const gun = '2099-03-19', a = await isAc(gun);
  await ver(gun, [a], k1); await sofor(gun, k1, ali); await onayla(gun, k1);
  await idariYaz(i1, 'serviste'); await sofor(gun, k2, veli);
  const agir = await tx((db) => servis.isEkle(db, { tarih: gun, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: nokta, agirlikKilogram: 5000, paletSayisi: null, durakSuresiDakika: null,
    alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: 'ORN ağır', sabitAracId: null }));
  const neden = (await dagit(gun)).yerlesemeyen.find((y) => y.isId === agir.id)!.neden;
  assert.doesNotMatch(neden, /atlanan/);
  await idariYaz(i1, 'musait');
});

test('K22: taslaktayken servise giren aracın işi durur, alınabilir ama onaylanmaz; onaylı araçta onay kalır ve uyarı görünür', async () => {
  const gun = '2099-03-23', a = await isAc(gun), b = await isAc(gun);
  await ver(gun, [a, b], k1); await sofor(gun, k1, ali);
  await idariYaz(i1, 'serviste');
  const p = await plan(gun);
  assert.deepEqual([isleri(p, k1).sort((x, y) => x - y), rota(p, k1).onayEngelleri], [[a, b], ["ORN Araç 1: İdari İşler'de serviste."]]);
  await assert.rejects(onayla(gun, k1), { kod: 'GECERSIZ', message: "ORN Araç 1: İdari İşler'de serviste." });
  assert.deepEqual(isleri(await kaydet(gun, k1, [b]), k1), [b]);
  await assert.rejects(kaydet(gun, k1, [b, a]), kapali("İdari İşler'de serviste"));
  await idariYaz(i1, 'musait');
  await onayla(gun, k1);
  await idariYaz(i1, 'serviste');
  const sonra = rota(await plan(gun), k1);
  assert.deepEqual([sonra.onaylandi !== null, sonra.onayEngelleri, sonra.idari?.engel], [true, [], "İdari İşler'de serviste"]);
  const cikti = await surum(gun);
  await tx((db) => yolaCikti(db, ofis, gun, k1, cikti!, kaynak, gun));
  // Sonuç yalnız gününde girilir; uzak günde dönmüş araç durağın satırından kurulur.
  await ortam.sahip.sorgu("UPDATE sevkiyat_plan_duragi SET sonuc = 'tamamlandi', sonuc_zamani = now() WHERE is_id = $1", [b]);
  const s = await surum(gun);
  await assert.rejects(tx((db) => yeniSefer(db, gun, k1, s!, kaynak, { bugun: gun, simdi: 600 })), kapali("İdari İşler'de serviste"));
  await idariYaz(i1, 'musait');
  assert.equal(rota(await tx((db) => yeniSefer(db, gun, k1, s!, kaynak, { bugun: gun, simdi: 600 })), k1).seferNo, 2);
});

test('K22: aynı idari araç iki aktif araca bağlanmaz; pasifleşen bırakır; gönderilmeyen bağ kalır, boş gönderilen kalkar', async () => {
  const ekle = (ad: string, idariAracId: number | null) => tx((db) => servis.aracEkle(db, { ...ARAC, ad, idariAracId }));
  await assert.rejects(ekle('ORN Araç 3', i1), { kod: 'CAKISMA', message: "İdari İşler'deki 00 ORN 01 zaten “ORN Araç 1” aracına bağlı." });
  await assert.rejects(tx((db) => sorgu.aracEkle(db, { ...ARAC, ad: 'ORN Araç 3', idariAracId: i1 })), (h: unknown) => (h as { constraint?: string }).constraint === 'sevkiyat_araci_idari_arac_tek');
  await assert.rejects(ekle('ORN Araç 3', 999_999), { message: "İdari İşler'de böyle bir araç yok." });
  const ilk = await ekle('ORN Araç 3', i2);
  assert.equal(ilk.idariAracId, i2);
  const yaz = (surum: number, ek: { idariAracId?: number | null }) => tx((db) => servis.aracGuncelle(db, ilk.id, { ...ARAC, ad: 'ORN Araç 3', surum, ...ek }));
  const kalan = await yaz(ilk.surum, {});
  assert.equal(kalan.idariAracId, i2);
  await assert.rejects(yaz(kalan.surum, { idariAracId: i1 }), { kod: 'CAKISMA' });
  const bos = await yaz(kalan.surum, { idariAracId: null });
  assert.equal(bos.idariAracId, null);
  await yaz(bos.surum, { idariAracId: i2 });
  await tx((db) => servis.aracPasiflestir(db, ilk.id));
  assert.equal((await ekle('ORN Araç 4', i2)).idariAracId, i2);
});

test('K22: uyarı metinleri: geçen, o gün biten, yaklaşan belge ve bakım', () => {
  const u = (tur: 'muayene' | 'sigorta' | 'bakim', gecti: boolean, kalanGun: number | null, kalanKm: number | null) => ({ tur, gecti, kalanGun, kalanKm });
  assert.deepEqual(idariDurum({ engel: null, uyarilar: [u('muayene', true, -3, null), u('sigorta', false, 0, null), u('sigorta', false, 5, null), u('bakim', true, null, -40), u('bakim', false, null, 300)] }), {
    engel: null, uyarilar: ['Muayenesi geçmiş', 'Sigortası o gün bitiyor', 'Sigortası 5 gün sonra bitiyor', 'Bakım kilometresi geçmiş', 'Bakımına 300 km kaldı'],
  });
});
