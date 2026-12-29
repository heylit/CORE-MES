import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { DefterFarklariCevabi, DepoSevkCevabi, IslerCevabi, MalKabulCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { alimYansit } from '../sevkiyat/disari.ts';
import { almaIsiOrtami, type Satir } from './alma-isi-ortak.test.ts';
import type { Hata } from './depo-gonderim-ortak.test.ts';
import { IS_OKUYUCULARI, isler, menuSayaclari } from './servis/isler.ts';

// 5588: aynı teslim stoğa iki kez girmez. K: alım kaleminden siparişsiz kabul, S: sipariş satırından kabul.
describe('aynı teslimin iki kez kabulü (5588, gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { donus, o, istek, tamam, red, tek, say, alim, kabul, duzelt, fasonFirmaKur, nokta, stokluKart, yeniSayi, degerler } = almaIsiOrtami();
  type Alim = Awaited<ReturnType<typeof alim>> & { firmaId: number; malzeme: number; satirId: number; talepId: string; no: string };
  const BEKLER = /^Bu mal .+ siparişiyle bekleniyor\. Sipariş satırından kabul edin\.$/;
  const ALINDI = /^.+ siparişinin malı alındı\. Fazla geldiyse sipariş satırından kabul edin\.$/;

  const tasi = async (kalemId: number, tasima: 'biz' | 'firma') => tamam(await istek('yonetici', 'POST', `/sevkiyat/kalemler/${String(kalemId)}/tasima`, { tasima }));
  async function kur(miktar = 50, tasima: 'biz' | 'firma' = 'firma'): Promise<Alim> {
    const { firmaId } = await fasonFirmaKur(false);
    await nokta(firmaId);
    const a = await alim(miktar, firmaId);
    if (tasima === 'firma') await tasi(a.kalemId, 'firma');
    const s = a.satir(1), satirId = Number(s.siparisSatirId);
    const x = (await o().sahip.tek<{ talepId: string; no: string }>(`SELECT s.talep_id AS "talepId", coalesce(nullif(p.no, ''), nullif(p.siparis_no, ''), t.no) AS no FROM satin_alma_siparis_satiri s
      JOIN satin_alma_talep t ON t.id = s.talep_id JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id WHERE s.id = $1`, [satirId]))!;
    return { ...a, firmaId, malzeme: Number(s.malzemeId), satirId, ...x };
  }
  // Aynı siparişe başka kartla ikinci satır.
  async function ikinciSatir(a: Alim, miktar: number): Promise<{ satirId: number; satir: (adet: number) => Satir }> {
    const m = await stokluKart('ticari_mal', 1), katalog = randomUUID(), kalemId = randomUUID();
    await o().sahip.sorgu("INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)", [katalog, m.no]);
    await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 2, 'Deneme kalem 2', $3)", [a.talepId, kalemId, katalog]);
    const satirId = await tek(`INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim)
      SELECT talep_id, teklif_id, $2, $3, 'adet' FROM satin_alma_siparis_satiri WHERE id = $1 RETURNING id`, [a.satirId, kalemId, miktar]);
    return { satirId, satir: (adet) => ({ malzemeId: m.no, miktar: String(adet), siparisSatirId: satirId }) };
  }
  const K = (a: Alim, adet: number, ek: Partial<Satir> = {}) => istek<MalKabulCevabi & Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: a.malzeme, miktar: String(adet), sevkKalemiId: a.kalemId, ...ek }] });
  const S = (a: Alim, adet: number) => kabul([a.satir(adet)]);
  const belge = async (c: Promise<Awaited<ReturnType<typeof kabul>>>): Promise<number> => tamam(await c).belge.id;
  // Başlangıçta kartın bir adedi vardır.
  const stok = async (a: { malzeme: number }) => (await o().sahip.tek<{ m: number }>('SELECT coalesce(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1', [a.malzeme]))!.m - 1;
  const belgeler = () => say('SELECT count(*) AS n FROM stok_mal_kabul');
  const listede = async (a: Alim, baska: readonly number[] = []) => {
    const anahtarlar = [`sevk:${String(a.kalemId)}`, ...[a.satirId, ...baska].map((x) => `siparis:${String(x)}`)];
    return tamam(await istek<IslerCevabi>('depo', 'GET', '/stok/isler')).satirlar.filter((s) => anahtarlar.includes(s.anahtar)).map((s) => [s.anahtar.split(':')[0], s.miktar === null ? null : Number(s.miktar)]);
  };
  // 5588'den önce kalemden yazılmış siparişsiz belge: bugün komutla açılamaz, kaydı kurulur.
  async function eskiK(a: Alim, adet: number): Promise<number> {
    const id = await belge(istek<MalKabulCevabi & Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: a.malzeme, miktar: String(adet) }], miktarOnayi: [{ malzemeId: a.malzeme, miktar: String(adet) }] }));
    await o().sahip.sorgu('INSERT INTO sevkiyat_kabul (bekleyen_id, mal_kabul_satiri_id, adet, kisi_id) SELECT $1, id, $2, $3 FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $4', [a.kalemId, adet, degerler().yoneticiId, id]);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET kabul_adet = $2, depo_zamani = now(), depo_kisi_id = $3 WHERE id = $1', [a.kalemId, adet, degerler().yoneticiId]);
    return id;
  }
  const reddedilir = async (a: Alim, c: () => ReturnType<typeof K>, ileti: RegExp) => {
    const once = [await stok(a), await belgeler(), await listede(a)];
    red(await c(), 400, ileti);
    assert.deepEqual([await stok(a), await belgeler(), await listede(a)], once, 'reddedilen kabul hiçbir şey yazmaz');
  };

  test('T1, T2: firmanın getirdiği sipariş listede tek satırdır; kalemden siparişsiz kabul reddedilir, sipariş satırından kabul ikisini de kapatır', async () => {
    const a = await kur();
    assert.deepEqual(await listede(a), [['siparis', 50]]);
    const c = await K(a, 50);
    red(c, 400, BEKLER);
    assert.ok(c.govde.mesaj?.includes(a.no), 'iletide sipariş no');
    assert.deepEqual((c.govde as unknown as { ayrinti: unknown }).ayrinti, { alan: 'satirlar.0.sevkKalemiId', siparisSatirIdleri: [a.satirId] });
    await reddedilir(a, () => K(a, 50), BEKLER);
    tamam(await S(a, 50));
    assert.deepEqual([await stok(a), await listede(a)], [50, []]);
  });

  test('T3: bizim alacağımız mal, depoya düşmeden önce ve sonra listede tek satırdır', async () => {
    const a = await kur(50, 'biz');
    assert.deepEqual(await listede(a), [['siparis', 50]]);
    assert.notEqual((await K(a, 50)).durum, 200);
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET tasima = 'firma' WHERE id = $1", [a.kalemId]);
    assert.deepEqual(await listede(a), [['siparis', 50]]);
    await reddedilir(a, () => K(a, 50), BEKLER);
  });

  test('T4, T5, T6: kısmi kabulde, sipariş bütün alındıktan ve kabul iptal edildikten sonra da kalemden siparişsiz kabul geçmez', async () => {
    const a = await kur();
    tamam(await S(a, 20));
    assert.deepEqual(await listede(a), [['siparis', 30]]);
    await reddedilir(a, () => K(a, 30), BEKLER);
    const son = await belge(S(a, 30));
    await reddedilir(a, () => K(a, 50), ALINDI);
    assert.deepEqual([await stok(a), await listede(a)], [50, []]);
    tamam(await duzelt(son, []));
    assert.deepEqual([await stok(a), await listede(a)], [20, [['siparis', 30]]]);
    await reddedilir(a, () => K(a, 30), BEKLER);
    tamam(await S(a, 30));
    assert.equal(await stok(a), 50);
  });

  test('T7, T8: eski siparişsiz belge iptal edilir ve azaltılır, artırılamaz; iptalden sonra kalem listede yeniden belirmez', async () => {
    const a = await kur();
    const eski = await eskiK(a, 50);
    tamam(await S(a, 50));
    assert.equal(await stok(a), 100);
    tamam(await duzelt(eski, []));
    assert.deepEqual([await stok(a), await listede(a)], [50, []]);
    await reddedilir(a, () => K(a, 50), ALINDI);

    const b = await kur();
    const ilk = await eskiK(b, 50), satir = (adet: number): Satir[] => [{ malzemeId: b.malzeme, miktar: String(adet), sevkKalemiId: b.kalemId }];
    const azalan = await belge(duzelt(ilk, satir(40)));
    assert.equal(await stok(b), 40);
    const c = await duzelt(azalan, satir(60));
    red(c, 400, /Belgeyi iptal edip sipariş satırından yeniden alın\.$/);
    assert.equal(await stok(b), 40);
  });

  test('T9: iki satırlı siparişin biri alınınca listede öteki kalır; "Kalem" satırı hiç çıkmaz', async () => {
    const a = await kur(), iki = await ikinciSatir(a, 8);
    assert.deepEqual((await listede(a, [iki.satirId])).map((x) => x[0]), ['siparis', 'siparis']);
    tamam(await S(a, 50));
    assert.deepEqual(await listede(a, [iki.satirId]), [['siparis', 8]]);
    await reddedilir(a, () => K(a, 8), BEKLER);
    tamam(await kabul([{ ...iki.satir(8), sevkKalemiId: a.kalemId }]));
    assert.deepEqual(await listede(a, [iki.satirId]), []);
  });

  test('T10, T11: kalem yalnız kendi talebinin ve firmasının sipariş satırıyla kabul edilir', async () => {
    const a = await kur(), b = await kur();
    for (const yabanci of [b.satir(50)]) red(await kabul([{ ...yabanci, sevkKalemiId: a.kalemId }]), 400, /^Bu sipariş satırı kalemin siparişinden değil\.$/);
    // Aynı talebin ikinci firması: her firmanın kalemi kendi siparişiyle gizlenir ve denetlenir.
    const { firmaId: ikinci } = await fasonFirmaKur(false), teklif = randomUUID();
    await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [ikinci]);
    await o().sahip.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, firma_id, teklif_tarihi, para_birimi, kur) VALUES ($1, $2, 'Deneme ikinci', $3, '2026-10-01', 'TRY', 1)", [a.talepId, teklif, ikinci]);
    await o().sahip.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi) VALUES ($1, $2, $3, $3, '2026-10-01')", [a.talepId, teklif, `ORN-SP-${String(yeniSayi())}`]);
    const satirB = await tek(`INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) SELECT talep_id, $2, kalem_id, 7, 'adet' FROM satin_alma_siparis_satiri WHERE id = $1 RETURNING id`, [a.satirId, teklif]);
    await o().vt.tx((db) => alimYansit(db, { talepId: a.talepId, talepNo: 'ORN-T-5588', kisiId: degerler().yoneticiId, alimlar: [{ firmaId: a.firmaId, istenenTarih: null, tasima: 'firma' }, { firmaId: ikinci, istenenTarih: null, tasima: 'firma' }] }));
    const kalemB = await tek('SELECT id FROM sevkiyat_bekleyen WHERE talep_id = $1 AND id <> $2', [a.talepId, a.kalemId]);
    red(await kabul([{ ...a.satir(7), siparisSatirId: satirB, sevkKalemiId: a.kalemId }]), 400, /kalemin siparişinden değil/);
    tamam(await S(a, 50));
    assert.deepEqual(await listede({ ...a, kalemId: kalemB }, [satirB]), [['siparis', 7]]);
    await reddedilir(a, () => K(a, 1), ALINDI);
    red(await K({ ...a, kalemId: kalemB }, 7), 400, BEKLER);
    tamam(await kabul([{ ...a.satir(7), siparisSatirId: satirB, sevkKalemiId: kalemB }]));
    assert.equal(await stok(a), 57);
  });

  test('T12, T18: mal beklemeyen siparişin ve satırı okunamayan alımın kalemi listede kalır, siparişsiz kabul edilir', async () => {
    const kapali = await kur(), iptal = await kur(), firmasiz = await kur();
    await o().sahip.sorgu("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-LOGO-5588', logo_kapatma_durumu = 'gonderildi' WHERE talep_id = $1", [kapali.talepId]);
    await o().sahip.sorgu("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE id = $1", [iptal.talepId]);
    await o().sahip.sorgu('UPDATE satin_alma_teklif SET firma_id = NULL WHERE talep_id = $1', [firmasiz.talepId]);
    assert.deepEqual((await listede(iptal)).map((x) => x[0]), ['sevk']);
    assert.deepEqual((await listede(firmasiz)).map((x) => x[0]).sort(), ['sevk', 'siparis']);
    for (const a of [kapali, iptal, firmasiz]) {
      tamam(await K(a, 50));
      assert.equal(await stok(a), 50);
    }
  });

  test('Risk 2: bir kısmı alınıp kalanı kapatılan siparişte ileti satın almaya yönlendirir', async () => {
    const a = await kur();
    tamam(await S(a, 20));
    await o().sahip.sorgu("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-LOGO-5588K', logo_kapatma_durumu = 'gonderildi' WHERE talep_id = $1", [a.talepId]);
    await reddedilir(a, () => K(a, 30), /siparişinin kalanı kapatıldı\. Gelen mal için satın almaya haber verin\.$/);
  });

  test('T13, T19: sipariş satırları okunamazsa kalem listede kalır; gizlenen kalem sayaca girmez', async () => {
    const a = await kur();
    const k = { id: degerler().yoneticiId, islemler: ['sayfa.stok', 'stok.oku', 'stok.giris', 'stok.cikis'] } as unknown as Kullanici;
    const bozuk = await o().vt.tx((db) => isler(db, k, { ...IS_OKUYUCULARI, siparis: () => Promise.reject(new Error('deneme')) }));
    assert.ok(bozuk.satirlar.some((s) => s.anahtar === `sevk:${String(a.kalemId)}`));
    const c = await o().vt.tx((db) => isler(db, k));
    assert.ok(!c.satirlar.some((s) => s.anahtar === `sevk:${String(a.kalemId)}`));
    assert.equal((await o().vt.tx((db) => menuSayaclari(db, k)))['is-kutusu'], c.satirlar.length);
  });

  test('T14, T16: aynı anda iki yoldan kabulde stok bir kat artar; fazla gelen sorulur, onaylanınca kalem kapanır', async () => {
    for (let i = 0; i < 5; i += 1) {
      const a = await kur();
      const [s, k] = await Promise.all([S(a, 50), K(a, 50)]);
      assert.deepEqual([s.durum, k.durum, await stok(a)], [200, 400, 50]);
    }
    for (let i = 0; i < 5; i += 1) {
      const a = await kur();
      const iki = await Promise.all([S(a, 50), kabul([{ ...a.satir(50), sevkKalemiId: a.kalemId }])]);
      assert.deepEqual([iki.map((x) => x.durum).sort(), await stok(a)], [[200, 409], 50]);
    }
    const a = await kur(), belgeSayisi = await belgeler();
    const fazla = await S(a, 55);
    assert.equal(fazla.durum, 409, JSON.stringify(fazla.govde));
    assert.equal(await stok(a), 0);
    tamam(await kabul([a.satir(55)], { asimOnayi: [{ siparisSatirId: a.satirId, fazla: '5', tekrar: false }] }));
    assert.deepEqual([await stok(a), await listede(a), await belgeler()], [55, [], Number(belgeSayisi) + 1], 'onaylanan fazla kalemi de kapatır');
  });

  test('Risk E1: satın almanın kendi satırlı fason alımı da siparişsiz kabul edilmez, sipariş satırıyla bir kez alınır', async () => {
    const d = await donus(10), malzeme = degerler().urunNo, fasonIsi = { isEmriId: d.yuk.isEmriId! };
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET kaynak = 'alim', talep_id = $2, siparis_satiri_id = $3, tasima = 'firma' WHERE id = $1", [d.kalemId, d.talepId, d.siparisSatirId]);
    const satir = { malzemeId: malzeme, miktar: '10', sevkKalemiId: d.kalemId }, once = [await stok({ malzeme }), await belgeler()];
    for (const govde of [{ tur: 'diger', satirlar: [satir] }, { tur: 'satin_alma', satirlar: [{ ...satir, fasonIsi }] }]) {
      red(await istek<MalKabulCevabi & Hata>('depo', 'POST', '/stok/mal-kabul', { ...govde, miktarOnayi: [{ malzemeId: malzeme, miktar: '10' }] }), 400, /^Bu kalem başka bir sipariş satırının alımıdır\.$/);
      assert.deepEqual([await stok({ malzeme }), await belgeler()], once);
    }
    tamam(await kabul([{ ...satir, siparisSatirId: d.siparisSatirId, fasonIsi }]));
    assert.equal(await belgeler(), Number(once[1]) + 1);
  });

  test('M3: form iki sipariş satırını aynı kaleme bağlayıp tek belgede gönderir; biri eksik gelirse kalan yine siparişinden alınır', async () => {
    const a = await kur(), iki = await ikinciSatir(a, 8), kalem = { sevkKalemiId: a.kalemId };
    tamam(await kabul([{ ...a.satir(20), ...kalem }, { ...iki.satir(8), ...kalem }]));
    assert.deepEqual([await stok(a), await listede(a, [iki.satirId])], [20, [['siparis', 30]]]);
    tamam(await kabul([{ ...a.satir(30), ...kalem }]));
    assert.deepEqual([await stok(a), await listede(a, [iki.satirId])], [50, []]);
  });

  test('M3: kalemin satırı kabul bekleyen sipariş satırlarını taşır', async () => {
    const a = await kur(), iki = await ikinciSatir(a, 8);
    const idler = async () => tamam(await istek<DepoSevkCevabi>('depo', 'GET', '/stok/depo-sevk')).satirlar.find((x) => x.kalemId === a.kalemId)?.siparisSatirIdleri;
    assert.deepEqual(await idler(), [a.satirId, iki.satirId]);
    tamam(await S(a, 50));
    assert.deepEqual(await idler(), [iki.satirId]);
  });

  // Listenin satırı: durum, siparişsiz ve siparişten alınan miktar.
  const teslimler = async (a: Alim) => tamam(await istek<DefterFarklariCevabi>('yonetici', 'GET', '/stok/defter-farklari')).siparissizTeslimler!.filter((t) => t.malzemeId === a.malzeme);
  const ozet = async (a: Alim) => (await teslimler(a)).map((t) => [t.tur, Number(t.miktar), Number(t.siparistenGelen)]);

  test('T21: iki kez girmiş olabilecek teslim toplam siparişi aşmasa da listede; siparişsiz belge iptal edilince düşer', async () => {
    const a = await kur(100), eski = await eskiK(a, 50);
    assert.deepEqual(await ozet(a), [['bagsiz', 50, 0]]);
    const s = await belge(S(a, 50));
    const [t] = await teslimler(a);
    assert.deepEqual([t!.tur, Number(t!.miktar), Number(t!.siparistenGelen), t!.siparisNo, t!.malKabulId, t!.siparisKabulleri.map((k) => k.id)], ['cift', 50, 50, a.no, eski, [s]]);
    tamam(await duzelt(s, []));
    assert.deepEqual(await ozet(a), [['bagsiz', 50, 0]], 'siparişten alınan iptal edilince yalnız siparişsiz belge kalır');
    tamam(await S(a, 50));
    tamam(await duzelt(eski, []));
    assert.deepEqual(await ozet(a), []);

    const b = await kur(), azalan = await eskiK(b, 50);
    tamam(await S(b, 30));
    tamam(await duzelt(azalan, [{ malzemeId: b.malzeme, miktar: '20', sevkKalemiId: b.kalemId }]));
    assert.deepEqual(await ozet(b), [['cift', 20, 30]], 'azaltılan belge yeni miktarıyla kalır');
  });

  test('T22: doğru alınmış siparişler, siparişi iptal olan alım, başka kartın siparişi ve kaleme bağlanmamış mal listede yok', async () => {
    const dogru = await kur(), iptal = await kur(), baska = await kur();
    tamam(await S(dogru, 50));
    await o().sahip.sorgu("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE id = $1", [iptal.talepId]);
    tamam(await K(iptal, 50));
    const iki = await ikinciSatir(baska, 8);
    tamam(await kabul([baska.satir(50), { ...iki.satir(8), sevkKalemiId: baska.kalemId }]));
    tamam(await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: dogru.malzeme, miktar: '5' }], miktarOnayi: [{ malzemeId: dogru.malzeme, miktar: '5' }] }));
    for (const a of [dogru, iptal, baska]) assert.deepEqual(await ozet(a), []);
  });

  test('T21: siparişin başka kartı bekliyorsa siparişsiz teslim o kart için bağlanmamış sayılmaz', async () => {
    const a = await kur(), iki = await ikinciSatir(a, 8);
    tamam(await S(a, 50));
    const m = Number(iki.satir(1).malzemeId), id = await eskiK({ ...a, malzeme: m }, 8);
    assert.deepEqual(await ozet({ ...a, malzeme: m }), [['bagsiz', 8, 0]]);
    tamam(await duzelt(id, []));
    const c = await kur(), d = await ikinciSatir(c, 8);
    tamam(await kabul([{ ...d.satir(8), sevkKalemiId: c.kalemId }]));
    const yabanci = await stokluKart('ticari_mal', 1);
    await eskiK({ ...c, malzeme: yabanci.no }, 3);
    assert.deepEqual(await ozet({ ...c, malzeme: yabanci.no }), []);
  });
});
