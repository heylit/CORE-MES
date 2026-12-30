import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import type { Db } from '#cekirdek/db.ts';
import type { KayitCiktiCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import type { Dizi } from './moduller/stok/elle-payi-ortak.test.ts';
import { teslimEtiketleri } from './moduller/stok/disari.ts';
import { hataliElleOrtami } from './moduller/stok/hatali-parca-elle-ortak.test.ts';

// 5702: ortak künyenin iş, proje, ham madde lotu, GKK ve ayrılan gözleri gerçek kayıttan dolar. Etiket ekranın okuduğu uçtan alınır.
// Üretim lotu akışı kapalıdır: istasyondaki malzemenin durduğu lot alış lotunun kendisidir. Veriler uydurmadır.
describe('5702 etiket künyesi (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('etiket_kunyesi');
  const s = () => t.o().sahip;
  const tamam = async <T>(c: ReturnType<typeof t.istek<T>>): Promise<T> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  const isi = async (): Promise<Dizi> => { t.kanalSec('ret'); const k = await t.kur({ stok: '0' }); t.kanalSec('terminal'); return k; };
  const kabul = async (malzemeId: number, miktar: string, siparisSatirId?: number): Promise<number> => {
    await tamam(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: siparisSatirId === undefined ? 'diger' : 'satin_alma', satirlar: [{ malzemeId, miktar, konumId: await t.depoGozu(), siparisSatirId, ...(siparisSatirId === undefined ? {} : { siparisMiktari: '10' }) }] }));
    return (await s().tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!.id;
  };
  const istasyon = async (k: Dizi): Promise<number> => (await s().tek<{ id: number }>('SELECT istasyon_id AS id FROM stok_konum WHERE id = $1', [k.konum]))!.id;
  const teslim = async (k: Dizi, partiId: number, miktar: string): Promise<number> => {
    const { teslim: g } = await tamam(t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: k.ham, miktar, partiId, statuId: null, kaynak: { konumId: await t.depoGozu() }, hedef: { istasyonId: await istasyon(k) }, uretimEmriId: k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
    await tamam(t.istek('operator', 'POST', `/stok/teslimler/${g.id}/teslim-al`, { surum: g.surum, alinan: miktar }));
    return g.id;
  };
  const lotNo = async (partiId: number): Promise<string> => (await s().tek<{ l: string }>('SELECT lot_no AS l FROM stok_parti WHERE id = $1', [partiId]))!.l;
  const emirNo = async (id: number): Promise<string> => (await s().tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [id]))!.n;
  const bakiyeleri = async (partiId: number): Promise<Record<string, number>> => Object.fromEntries((await s().sorgu<{ id: number; tur: string }>(
    'SELECT b.id::int AS id, k.tur FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.parti_id = $1 AND b.miktar > 0', [partiId])).map((b) => [b.tur, b.id]));
  // Göz adından altındaki değere: 100x100 etikette adın hemen altındaki yazılar.
  const etiket = async (anahtar: string, tur: string, id: number, kisi = 'yonetici'): Promise<Record<string, string>> => {
    const c = await tamam(t.istek<KayitCiktiCevabi>(kisi, 'GET', `/etiket-merkezi/sablonlar/${anahtar}/kayit-cikti?dil=zpl&dpi=203&tur=${tur}&id=${id}`));
    const l = c.onizleme.flatMap((o) => (o.tur === 'metin' ? [o] : []));
    const adlar = l.filter((o) => !o.kalin && !o.satirlar[0]!.startsWith('Basım'));
    return Object.fromEntries(adlar.map((a) => [a.satirlar[0]!, l.filter((o) => o !== a && o.kalin && o.x === a.x && o.y > a.y && o.y < a.y + 13).filter((o) => !adlar.some((b) => b !== a && b.x === a.x && b.y > a.y && b.y < o.y)).map((o) => o.satirlar.join(' ')).join(' | ')]));
  };
  const PROJE = 'EP.PROJE · Deneme proje';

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
    const teslimOkumasi = (idler: number[]): Promise<number> => t.tx(async (db) => {
      let n = 0;
      await teslimEtiketleri(new Proxy(db, { get: (h, ad, al) => {
        const d = Reflect.get(h, ad, al) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } }) as Db, idler);
      return n;
    });
    const eki = async (idler: number[]): Promise<number> => await say('teslim-100x100', 'teslim', idler) - await teslimOkumasi(idler);
    assert.equal(await eki(teslimler), await eki(teslimler.slice(0, 1)));
  });
});
