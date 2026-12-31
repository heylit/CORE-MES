import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import type { KayitCiktiCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { kunyeOrtami, PROJE, sorguSayisi } from './etiket-kunyesi-ortak.test.ts';
import { hataliKarariVer } from './moduller/uretim-emirleri/disari.ts';
import { teslimEtiketleri } from './moduller/stok/disari.ts';

// 5702: ortak künyenin iş, proje, ham madde lotu, GKK ve ayrılan gözleri gerçek kayıttan dolar. Etiket ekranın okuduğu uçtan alınır.
// Üretim lotu akışı kapalıdır: istasyondaki malzemenin durduğu lot alış lotunun kendisidir. Veriler uydurmadır.
describe('5702 etiket künyesi (gerçek PostgreSQL)', () => {
  const { t, s, tamam, isi, kabul, teslim, lotNo, emirNo, bakiyeleri, etiket } = kunyeOrtami('etiket_kunyesi');

  test('K10: teslim etiketinde iş, projesi, ham maddenin lotu ve GKK hâli; ikinci lot verilince ikisi de', async () => {
    const k = await isi(), a = await kabul(k.ham, '25');
    const ts = await teslim(k, a, '25');
    const bir = await etiket('teslim-100x100', 'teslim', ts);
    assert.deepEqual([bir['EMİR NO'], bir['PROJE'], bir['HAM MADDE GKK NO'], bir['TESLİM NO']], [await emirNo(k.id), PROJE, 'Gerekmez', (await s().tek<{ no: string }>('SELECT no FROM stok_teslim WHERE id = $1', [ts]))!.no]);
    assert.ok(bir['HAM MADDE LOTU']!.startsWith(await lotNo(a)), bir['HAM MADDE LOTU']);
    await t.say(k.id, 5);
    const b = await kabul(k.ham, '20');
    await teslim(k, b, '20');
    await t.basla(k.id);
    const { kayit, kol } = await t.hatali(k.id, 1);
    const hata = await etiket('hatali-parca-100x100', 'hatali-parca', kayit);
    assert.deepEqual([hata['EMİR NO'], hata['PROJE'], hata['HAM MADDE LOTU']], [await emirNo(kol), PROJE, `2 lot | ${await lotNo(a)} ${await lotNo(b)}`]);
    assert.equal(hata['KARAR VEREN'], 'Karar bekliyor');
    t.uyarilar.splice(0);
  });

  test('T7: hatalının bir kısmına karar verilince iki etiket, her biri kendi adedi ve kararıyla', async () => {
    const k = await isi(), a = await kabul(k.ham, '45');
    await teslim(k, a, '45');
    const [h] = await t.hataliylaBitir(k.id, 6, 3);
    const c = await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h!.kayit, { karar: 'red', adet: 1, beklenenAdet: 3, not: 'ORN not', ncrKimlik: null }));
    const ret = await etiket('hatali-parca-100x100', 'hatali-parca', c.kayit.id), kalan = await etiket('hatali-parca-100x100', 'hatali-parca', c.kalan!.kayitId);
    assert.notEqual(c.kayit.id, c.kalan!.kayitId);
    assert.deepEqual([ret['ADET'], ret['STATÜ']!.split(' | ')[0], kalan['ADET'], kalan['STATÜ']!.split(' | ')[0], kalan['KARAR VEREN']], ['1 adet', 'RED', '2 adet', 'HATALI', 'Karar bekliyor']);
    t.uyarilar.splice(0);
  });

  test('K12: malzeme etiketinde iş bağı: işe verilen kısımda işi, depoda kalan kısımda yok; ayrılan kendi gözünde', async () => {
    const k = await isi(), a = await kabul(k.ham, '45');
    await teslim(k, a, '20');
    const { istasyon: verilen, depo_zemini: kalan } = await bakiyeleri(a);
    const iste = await etiket('malzeme-durum-100x100', 'kalite-durum', verilen!), depoda = await etiket('malzeme-durum-100x100', 'kalite-durum', kalan!);
    assert.deepEqual([iste['EMİR NO'], iste['PROJE']], [await emirNo(k.id), PROJE]);
    assert.deepEqual([depoda['EMİR NO'], depoda['PROJE']], ['İşe bağlı değil', 'Projesiz']);
    assert.ok(depoda['MALZEMEDEN AYRILAN'], JSON.stringify(depoda));
    assert.match(depoda['MALZEMEDEN AYRILAN']!, /^Ayrılan yok \| \d\d\.\d\d\.\d{4} \d\d:\d\d$/);
    await s().sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 12.5)', [k.ham, k.id]);
    // İşlenmiş malzemenin ayırması verilmiş sayılır, etikete yazılmaz.
    await s().sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, (SELECT min(id) FROM recete_rota_statu), $2, 7)', [k.ham, k.id]);
    const ayrilmis = await etiket('malzeme-durum-100x100', 'kalite-durum', kalan!);
    assert.equal(ayrilmis['EMİR NO'], 'İşe bağlı değil', 'ayırma iş bağı değildir');
    assert.ok(ayrilmis['MALZEMEDEN AYRILAN']!.replaceAll(' ', '').startsWith(`12,5kg|${await emirNo(k.id)}·`), ayrilmis['MALZEMEDEN AYRILAN']);
  });

  test('K13: iş için satın alınan lot depodayken o işi yazar; iş kapanınca yazmaz', async () => {
    const k = await isi(), satir = await t.hizmetSiparisi(0);
    await s().sorgu('UPDATE satin_alma_talep SET uretim_emri_id = $2 WHERE id = (SELECT talep_id FROM satin_alma_siparis_satiri WHERE id = $1)', [satir, k.id]);
    await s().sorgu('UPDATE satin_alma_talep_kalemi SET katalog_id = NULL WHERE id = (SELECT kalem_id FROM satin_alma_siparis_satiri WHERE id = $1)', [satir]);
    const a = await kabul(k.ham, '10', satir);
    const { depo_zemini: b } = await bakiyeleri(a);
    assert.equal((await etiket('malzeme-durum-100x100', 'kalite-durum', b!))['EMİR NO'], await emirNo(k.id));
    await s().sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [k.id]);
    assert.equal((await etiket('malzeme-durum-100x100', 'kalite-durum', b!))['EMİR NO'], 'İşe bağlı değil');
  });

  test('K17: kayıtlı ölçüsü yeni çizimde okunmayan etiket tasarım ölçüsüyle basılır ve listede söylenir; dönünce uyarı kalkar', async () => {
    const k = await isi(), a = await kabul(k.ham, '45');
    const oku = async () => (await tamam(t.istek<{ sablonlar: { anahtar: string; genislik: number; yukseklik: number; okunmayanOlcu?: object }[] }>('yonetici', 'GET', '/etiket-merkezi/sablonlar'))).sablonlar.find((x) => x.anahtar === 'malzeme-etiketi-100x100')!;
    await s().sorgu("INSERT INTO etiket_merkezi_sablon_olcusu (sablon_anahtar, genislik, yukseklik, kisi_id) SELECT 'malzeme-etiketi-100x100', 50, 50, min(id) FROM kisi");
    const liste = await oku();
    assert.deepEqual([liste.genislik, liste.yukseklik, liste.okunmayanOlcu], [100, 100, { genislik: 50, yukseklik: 50 }]);
    const c = await tamam(t.istek<KayitCiktiCevabi>('yonetici', 'GET', `/etiket-merkezi/sablonlar/malzeme-etiketi-100x100/kayit-cikti?dil=zpl&dpi=203&tur=lot&id=${a}`));
    assert.match(c.komut, /\^PW799\n\^LL799/);
    await tamam(t.istek('yonetici', 'POST', '/etiket-merkezi/sablonlar/malzeme-etiketi-100x100/olcu', { olcu: null }));
    assert.equal((await oku()).okunmayanOlcu, undefined);
  });

  test('K18: projeleri göremeyen kişinin bastığı etikette projenin yalnız kodu yazar', async () => {
    const k = await isi(), a = await kabul(k.ham, '20'), ts = await teslim(k, a, '20');
    await t.kisiEkle('vardiya', 'vardiya_sorumlusu');
    assert.equal((await etiket('teslim-100x100', 'teslim', ts, 'vardiya'))['PROJE'], 'EP.PROJE');
    assert.equal((await etiket('teslim-100x100', 'teslim', ts))['PROJE'], PROJE);
  });

  test('K18, K22: koli etiketinde iş ve projesi, projeleri göremeyende yalnız kodu; ham maddenin GKK\'sı yazmaz; işi olmayan kalemde nedeni', async () => {
    const k = await isi();
    const kalem = async (emir: number | null) => (await s().tek<{ id: number }>("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, malzeme_no, adet, aciklama, elle_turu, yer_metni) SELECT $3, 'gidis', $2, malzeme_no, 9, 'ORN', $4, CASE WHEN $4::text IS NULL THEN NULL ELSE 'ORN' END FROM uretim_emri WHERE id = $1 RETURNING id::int AS id",
      [k.id, emir, emir === null ? 'elle' : 'urun', emir === null ? 'diger' : null]))!.id;
    const isli = await kalem(k.id), e = await etiket('sevk-koli-100x100', 'sevk-koli', isli);
    assert.deepEqual([e['EMİR NO'], e['PROJE'], e['KALEM TOPLAMI'] ?? e['KOLİ İÇİ'], e['LOT NO']], [await emirNo(k.id), PROJE, '9 adet', 'Lot bilinmiyor']);
    assert.ok(!Object.keys(e).some((ad) => /GKK|AYRILAN/.test(ad)), Object.keys(e).join(', '));
    // Birlikte basılan kolilerin her biri kendi işini yazar.
    const k2 = await isi(), ikinci = (await s().tek<{ id: number }>("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, malzeme_no, adet) SELECT 'urun', 'gidis', id, malzeme_no, 9 FROM uretim_emri WHERE id = $1 RETURNING id::int AS id", [k2.id]))!.id;
    const birlikte = await tamam(t.istek<KayitCiktiCevabi>('yonetici', 'GET', `/etiket-merkezi/sablonlar/sevk-koli-100x100/kayit-cikti?dil=zpl&dpi=203&tur=sevk-koli&id=${isli},${ikinci}`));
    const etiketler = birlikte.komut.split('^XA').slice(1);
    assert.deepEqual(await Promise.all([k.id, k2.id].map(async (id) => { const no = await emirNo(id); return etiketler.map((z) => z.includes(no)); })), [[true, false], [false, true]]);
    await t.kisiEkle('sevkci', 'vardiya_sorumlusu');
    assert.equal((await etiket('sevk-koli-100x100', 'sevk-koli', isli, 'sevkci'))['PROJE'], 'EP.PROJE');
    const issiz = await etiket('sevk-koli-100x100', 'sevk-koli', await kalem(null));
    assert.deepEqual([issiz['EMİR NO'], issiz['PROJE'], issiz['SEVK TARİHİ']], ['İşe bağlı değil', 'Projesiz', 'Belli değil']);
  });

  test('K20: sorgu sayısı basılan etiket ve iş sayısıyla büyümez', async () => {
    const teslimler: number[] = [], bakiyeler: number[] = [];
    for (let i = 0; i < 4; i++) {
      const k = await isi(), a = await kabul(k.ham, '45');
      teslimler.push(await teslim(k, a, '20'));
      bakiyeler.push(...Object.values(await bakiyeleri(a)));
    }
    const YOL = '/kayit-cikti';
    const sorgu = () => istekBoyutlari().filter((b) => b.yol?.endsWith(YOL)).reduce((n, b) => n + b.toplamSorgu, 0);
    const say = async (anahtar: string, tur: string, idler: number[]): Promise<number> => {
      const once = sorgu();
      const c = await tamam(t.istek<KayitCiktiCevabi>('yonetici', 'GET', `/etiket-merkezi/sablonlar/${anahtar}${YOL}?dil=zpl&dpi=203&tur=${tur}&id=${idler.join(',')}`));
      assert.equal(c.kayitlar.length, idler.length);
      return sorgu() - once;
    };
    // Bir lotun depoda kalanı ve işe verileni: işi olmayan etiket işin adını okumaz, sayı o yüzden iki hâlle ölçülür.
    const bir = await say('malzeme-durum-100x100', 'kalite-durum', bakiyeler.slice(0, 2));
    assert.ok(bir > 5, String(bir));
    assert.equal(await say('malzeme-durum-100x100', 'kalite-durum', bakiyeler), bir);
    // Teslimin kendi okuması kayıt başınadır; künyenin eklediği sayı sabittir.
    const teslimOkumasi = (idler: number[]): Promise<number> => t.tx((db) => sorguSayisi(db, (o) => teslimEtiketleri(o, idler)));
    const eki = async (idler: number[]): Promise<number> => await say('teslim-100x100', 'teslim', idler) - await teslimOkumasi(idler);
    assert.equal(await eki(teslimler), await eki(teslimler.slice(0, 1)));
  });
});
