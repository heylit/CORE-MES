import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { KADEME_KAYNAKLARI } from '#paylasilan/sozlesme/kademe-sabitleri.ts';
import type { FasonTasimaCevabi, FasonTasiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { kademeleriIlerlet, kademeTatilCozucusuKaydet } from '../bildirim/disari.ts';
import { type Cevap, type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

const KAYNAK = 'stok.fason-teslim';
const SAAT = 3_600_000;
const haftaSonu = (t: number): boolean => [0, 6].includes(new Date(`${tesisGunu(new Date(t))}T12:00:00Z`).getUTCDay());

// 5415 D8.8: bırakılan parça alınmadıkça uyarı depoya, sonra yöneticiye gider; süre ayardan değişir. Veriler uydurmadır (ORN-).
describe('teslim alınmayan fason parçasının kademeli uyarısı (gerçek PostgreSQL)', () => {
  const { o, ekle, istek, kisiler, uretilen, firma } = sartliFasonOrtami('stok_fason_devri_uyari');
  const tamam = <T>(c: Cevap<T>): Cevap<T>['govde'] => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  let alan = 0;
  const alanAc = async (): Promise<void> => {
    const salon = await ekle("INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ('ORN-FU', 'ORN Salon', 20, 20, 2, $1) RETURNING id", [kisiler.get('yonetici')!]);
    const alanId = await ekle("INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'sevkiyat', 'Sevkiyat alanı', 3, 3, 0, 4, 2) RETURNING id", [salon]);
    alan = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, atolye_alan_id) SELECT id, 'ORN-FU', 'sevkiyat', $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [alanId]);
  };
  const oku = async (e: Emir): Promise<FasonTasimaCevabi> => tamam(await istek<FasonTasimaCevabi>('yonetici', 'GET', `/stok/fason-adimlari/${String(e.op20)}/tasima`));
  const birak = async (e: Emir, adet: number, gorulenKalan: number): Promise<{ id: number; an: number }> => {
    const c = tamam(await istek<FasonTasiCevabi>('operator', 'POST', `/stok/fason-adimlari/${String(e.op20)}/birak`, { kaynakKonumId: e.ist.konum, malzemeId: e.malzeme, statuId: e.statu, adet, gorulenKalan, kaynakKimligi: randomUUID() }));
    return { id: c.birakmaId!, an: Date.parse((await oku(e)).birakmalar.find((b) => b.id === c.birakmaId)!.zaman) };
  };
  // Sınırın hemen öncesi ve sonrası. Hafta sonu sayılmaz; sonrası sınırla aynı günde kalır, çünkü gece yarısını geçen ilk bakış
  // gecikmenin ikinci günüdür ve doğrudan yöneticiye çıkar. Test hangi saatte koşarsa koşsun aynı sonucu verir.
  const sinir = (an: number, saat: number): { once: Date; sonra: Date } => {
    let t = an;
    while (haftaSonu(t)) t = tesisGunBasi(tesisGunu(t)) + 24 * SAAT;
    t += saat * SAAT;
    while (haftaSonu(t)) t += 24 * SAAT;
    return { once: new Date(t - 5 * 60_000), sonra: new Date(Math.min(t + 5 * 60_000, tesisGunBasi(tesisGunu(t)) + 24 * SAAT - 1)) };
  };
  const ertesiIsGunu = (d: Date): Date => { let t = d.getTime() + 24 * SAAT; while (haftaSonu(t)) t += 24 * SAAT; return new Date(t); };
  const ilerlet = async (simdi: Date): Promise<void> => { const s = await o().vt.tx((db) => kademeleriIlerlet(db, simdi)); assert.deepEqual(s.hatali, []); };
  const giden = async (e: Emir, ek: 'gecikti' | 'yoneticide'): Promise<string[]> => (await o().vt.sorgu<{ ad: string; tekrar: number }>(
    'SELECT k.kullanici_adi AS ad, b.tekrar_sayisi AS tekrar FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id WHERE b.tur = $1 AND b.yol = $2 ORDER BY k.kullanici_adi, b.id',
    [`stok.kademe-fason-teslim-${ek}`, `/stok?tur=fason&emir=${String(e.id)}`])).map((x) => (x.tekrar > 1 ? `${x.ad} x${String(x.tekrar)}` : x.ad));
  const takip = async (e: Emir): Promise<number[]> => (await o().vt.sorgu<{ kademe: number }>('SELECT kademe FROM bildirim_kademe_takip WHERE kaynak = $1 AND yol = $2', [KAYNAK, `/stok?tur=fason&emir=${String(e.id)}`])).map((x) => x.kademe);
  const ayarla = (g: object) => o().sahip.sorgu(
    `INSERT INTO bildirim_kademe_ayari (kaynak, acik, k2_gun, k3_gun, k4_gun, k5_gun, eposta_kademe, serit, kapatilamaz, k3_birim) VALUES ($1, $2, NULL, $3, 2, NULL, 3, true, true, 'saat')
       ON CONFLICT (kaynak) DO UPDATE SET acik = EXCLUDED.acik, k3_gun = EXCLUDED.k3_gun`, [KAYNAK, (g as { acik: boolean }).acik, (g as { saat: number }).saat]);

  test('çizili alan ve firma yokken depoya uyarı gitmez, ertesi iş günü yönetici alır', async () => {
    kademeTatilCozucusuKaydet(null);
    // Açılıştan sonraki ilk koşu yalnız başlangıç yazar, verdiği an sonucu etkilemez.
    await ilerlet(new Date('2026-12-01T09:00:00Z'));
    const e = await uretilen({ firma: await firma() }, 3, 0);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, fason_firmasiz = true WHERE id = $1', [e.op20]);
    const b = await birak(e, 3, 3);
    const gecikti = sinir(b.an, 4).sonra;
    await ilerlet(gecikti);
    assert.deepEqual([await giden(e, 'gecikti'), await giden(e, 'yoneticide')], [[], []]);
    await ilerlet(ertesiIsGunu(gecikti));
    assert.deepEqual([await giden(e, 'gecikti'), await giden(e, 'yoneticide')], [[], ['alan', 'yonetici']]);
    tamam(await istek('operator', 'POST', `/stok/fason-devirleri/${String(b.id)}/geri-cek`, { gorulenKalan: 3, kaynakKimligi: randomUUID() }));
    await ilerlet(ertesiIsGunu(gecikti));
    assert.deepEqual(await takip(e), [], 'geri çekilince takip kapanır');
  });

  test('kabul 18, 19, 21: 4 iş saati sonra bir kez depoya, ertesi iş günü yöneticiye; eksik alınanın kalanı aynı kayıtta sürer, bitince kapanır; operatöre gitmez', async () => {
    await alanAc();
    const e = await uretilen({ firma: await firma(), ikiLot: true }, 7, 0);
    const b = await birak(e, 7, 7);
    await ilerlet(sinir(b.an, 4).once);
    assert.deepEqual([await giden(e, 'gecikti'), await takip(e)], [[], []]);
    const gecikti = sinir(b.an, 4).sonra;
    await ilerlet(gecikti);
    await ilerlet(gecikti);
    assert.deepEqual([await giden(e, 'gecikti'), await takip(e)], [['alan', 'yonetici'], [3]], 'iki lotlu bırakma tek uyarıdır');
    tamam(await istek('alan', 'POST', `/stok/fason-devirleri/${String(b.id)}/teslim-al`, { alinan: 6, gorulenKalan: 7, neden: 'ORN yerinde eksik', okutuldu: true, hedefKonumId: alan, kaynakKimligi: randomUUID() }));
    await ilerlet(gecikti);
    assert.deepEqual([await giden(e, 'gecikti'), await takip(e)], [['alan', 'yonetici'], [3]], 'kalan 1 için yeni uyarı doğmaz, takip sürer');
    await ilerlet(ertesiIsGunu(gecikti));
    assert.deepEqual([await giden(e, 'yoneticide'), await takip(e)], [['alan', 'yonetici'], [4]]);
    tamam(await istek('alan', 'POST', `/stok/fason-devirleri/${String(b.id)}/teslim-al`, { alinan: 1, gorulenKalan: 1, neden: null, okutuldu: true, hedefKonumId: alan, kaynakKimligi: randomUUID() }));
    await ilerlet(ertesiIsGunu(gecikti));
    assert.deepEqual(await takip(e), []);
  });

  test('kabul 20: ayardan 2 saate çekilince 2 saatte gelir, kapatılınca gelmez', async () => {
    assert.equal(KADEME_KAYNAKLARI[KAYNAK].ad, 'Fasona gidecek parça teslim alınmadı');
    await ayarla({ acik: true, saat: 2 });
    const e = await uretilen({ firma: await firma() }, 2, 0);
    const b = await birak(e, 2, 2);
    await ilerlet(sinir(b.an, 2).once);
    assert.deepEqual(await giden(e, 'gecikti'), []);
    await ilerlet(sinir(b.an, 2).sonra);
    assert.deepEqual(await giden(e, 'gecikti'), ['alan', 'yonetici']);
    await ayarla({ acik: false, saat: 2 });
    const k = await uretilen({ firma: await firma() }, 2, 0);
    const c = await birak(k, 2, 2);
    await ilerlet(ertesiIsGunu(sinir(c.an, 2).sonra));
    assert.deepEqual([await giden(k, 'gecikti'), await takip(k), await takip(e)], [[], [], []]);
  });
});
