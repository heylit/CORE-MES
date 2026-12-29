import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { malzemeIstegiCevabi, type IstasyonSepetiCevabi, type OkutarakAlCevabi } from '#paylasilan/sozlesme/stok.ts';
import { hataliLotOrtami, kaliteOrtami, type Hata } from './hatali-lot-ortak.test.ts';
import { sayimOrtami } from './hatali-lot-sayim-ortak.test.ts';
import { hataliArtanOrtami, type HataliArtan } from './hatali-artan-ortak.test.ts';

// 5427: okutarak alma, istek karşılama, yer düzeltme ve sayımdan sonrası. Veriler uydurmadır.
describe('5427 hatalı parça, öteki yollar (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const ortam = hataliLotOrtami('stok_hatali_artan_ote');
  const { defterTutar, istek, o, stok, tamam } = ortam;
  const kalite = kaliteOrtami(ortam);
  const { artanKur, depo, gonder, oncedenVer } = hataliArtanOrtami(ortam, kalite);
  const { cikar, eksiYok, geriAl, sayVeOnayla } = sayimOrtami(ortam, kalite);
  const geriVer = async (k: HataliArtan, m: string) => gonder('operator', k, m, { hedef: { konumId: await depo() } });

  test('okutarak alma: önerilen 3, 5 alınmaz', async () => {
    for (const statulu of [true, false]) {
      const k = await artanKur({ statulu, eski: true });
      const kod = `MLZ:${k.x.hm}`;
      const yerKodu = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [k.x.ist[1]!.konum]))!.kod;
      const on = await tamam(istek<OkutarakAlCevabi>('operator', 'GET', `/stok/teslim-kutusu/okutarak-al?kod=${encodeURIComponent(kod)}&yerKodu=${encodeURIComponent(yerKodu)}`));
      assert.deepEqual(on.satirlar.map((x) => Number(x.miktar)), [3]);
      const al = (m: string) => istek<Hata>('operator', 'POST', '/stok/teslim-kutusu/okutarak-al', { kod, yerKodu, istasyonId: k.x.ist[2]!.id, partiId: k.parti, statuId: k.statu, miktar: m, uretimEmriId: k.x.e, kaynakKimligi: randomUUID() });
      const r = await al('5');
      assert.equal(r.durum, 400);
      assert.match(r.govde.mesaj, new RegExp(`2 hatalı parça var \\(${k.hLot.lotNo}\\).* En çok 3 `, 'u'));
      const r3 = await al('3');
      assert.equal(r3.durum, 200, JSON.stringify(r3.govde));
    }
  });
  test('depocu isteği hatalıyla karşılayamaz', async () => {
    for (const statulu of [true, false]) {
      const k = await artanKur({ statulu, eski: true });
      await oncedenVer(k, '5', await depo());
      const i = malzemeIstegiCevabi.parse(await tamam(istek('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: k.x.hm, miktar: '5', istasyonId: null, uretimEmriId: k.x.e, not: null, kaynakKimligi: randomUUID() }))).istek;
      const ver = async (m: string) => istek<Hata>('depo', 'POST', `/stok/malzeme-istekleri/${i.id}/teslim-et`, { surum: i.surum, karsilanan: m, kaynakKonumId: await depo(), partiId: k.parti, statuId: k.statu, istasyonId: k.x.ist[2]!.id, kartOnayi: true });
      const r = await ver('5');
      assert.equal(r.durum, 400);
      assert.match(r.govde.mesaj, new RegExp(`2 hatalı parça var \\(${k.hLot.lotNo}\\).* En çok 3 verilir;`, 'u'));
      assert.equal((await ver('3')).durum, 200);
      assert.equal(await stok(k.x), `C/hm1/${statulu ? 10 : '-'}/serbest=3 depo_zemini/hm1/${statulu ? 10 : '-'}/serbest=2`);
      await defterTutar(k.x);
    }
  });
  test('yazılmış taşımanın miktarı ya da kaynağı düzeltilirken de hatalı sayılmaz', async () => {
    const k = await artanKur({ statulu: false, eski: true });
    const t = await tamam(istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/tasima', { malzemeId: k.x.hm, kaynakKonumId: k.x.ist[1]!.konum, partiId: k.parti, hedefKonumId: await depo(), miktar: '3', aciklama: null }));
    const once = await stok(k.x);
    const r = await istek<Hata>('yonetici', 'POST', `/stok/hareketler/${t.hareketIdler[0]}/akis-duzelt`, { eylem: 'miktar', miktar: '5', neden: 'ORN deneme' });
    assert.match(r.govde.mesaj, /^Burada 2 hatalı parça var .* En çok 3 taşınır;/u);
    assert.equal(await stok(k.x), once);
    const r2 = await istek<Hata>('yonetici', 'POST', `/stok/hareketler/${t.hareketIdler[0]}/akis-duzelt`, { eylem: 'miktar', miktar: '2', neden: 'ORN deneme' });
    assert.equal(r2.durum, 200, JSON.stringify(r2.govde));
    assert.equal(await stok(k.x), 'B/hm1/-/serbest=3 depo_zemini/hm1/-/serbest=2');
  });
  test('hatalı sayımda sayılmadıysa ileti sayımı söyler; birlikte sayılınca yol açılır', async () => {
    const k = await artanKur({ statulu: true, eski: true });
    await sayVeOnayla(k.x, k.x.ist[1]!.konum, [[k.lot, '3']]);
    assert.equal(await stok(k.x), 'B/hm1/10/serbest=3');
    const r = await geriVer(k, '3');
    assert.match(r.govde.mesaj, /En çok 1 gönderilir; .* Hatalılar sayımda sayılmadıysa sayımı onlarla birlikte düzeltin\.$/u);
    await sayVeOnayla(k.x, k.x.ist[1]!.konum, [[k.lot, '5']]);
    await kalite.kaliteye(k.kayit);
    assert.equal((await geriVer(k, '3')).durum, 200);
    await eksiYok(k.x);
    await defterTutar(k.x);
  });
  test('kuraldan önce elle çıkarılmış hatalı: ileti o çıkışı söyler; çıkış geri alınınca yol açılır', async () => {
    const k = await artanKur({ statulu: false, eski: false });
    // Çıkış hatalı ayrıldıktan sonra ana lottan yazılmış, pay sonradan ana lota dönmüş sayılır: eski kaydın hâli.
    const h = await cikar(k.x, k.lot, '2');
    await ortam.eskiKayitYap(k.x, { kayit: k.kayit, kol: 0, hLot: k.hLot, lot: k.lot, uyari: null });
    const r = await geriVer(k, '3');
    assert.match(r.govde.mesaj, /En çok 1 gönderilir; .* Hatalı stoktan elle çıkarıldıysa önce o çıkışı geri alın\.$/u);
    assert.equal((await geriAl(h)).durum, 200);
    assert.equal((await geriVer(k, '3')).durum, 200);
    await defterTutar(k.x);
  });
  test('üretim sayımının düşümü elle çıkış sayılmaz', async () => {
    const k = await artanKur({ statulu: false, eski: true });
    await ortam.say(k.x.e, 1, k.lot.id);
    const r = await geriVer(k, '5');
    assert.equal(r.durum, 400);
    assert.doesNotMatch(r.govde.mesaj, /elle çıkarıldıysa|sayılmadıysa/u);
  });
  test('istasyonun sepetini okuyan sorgu sayısı hatalı lotla büyümez', async () => {
    const say = async (is: () => Promise<unknown>): Promise<number> => {
      const vt = o().vt, asillar = { tx: vt.tx, okumaTx: vt.okumaTx };
      let n = 0;
      const sayan = (db: Db): Db => {
        for (const ad of ['sorgu', 'tek'] as const) {
          const asil = db[ad].bind(db) as (...x: unknown[]) => Promise<unknown>;
          Object.defineProperty(db, ad, { configurable: true, value: (...x: unknown[]) => { n += 1; return asil(...x); } });
        }
        return db;
      };
      for (const ad of ['tx', 'okumaTx'] as const) Object.defineProperty(vt, ad, { configurable: true, writable: true, value: (f: (db: Db) => Promise<unknown>) => asillar[ad]((db: Db) => f(sayan(db))) });
      try { await is(); } finally { Object.assign(vt, asillar); }
      return n;
    };
    const k = await artanKur({ statulu: true, eski: true });
    const oku = async (): Promise<number> => (await tamam(istek<IstasyonSepetiCevabi>('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${k.x.ist[1]!.id}`))).satirlar.length;
    await oku();
    let satir = 0;
    const bir = await say(async () => { satir = await oku(); });
    for (let i = 0; i < 3; i += 1) {
      const y = await artanKur({ statulu: true, eski: true });
      await oncedenVer(y, '5', k.x.ist[1]!.konum);
    }
    let cok = 0;
    const dort = await say(async () => { cok = await oku(); });
    assert.deepEqual([satir, cok], [1, 4]);
    assert.ok(bir > 0);
    assert.equal(dort, bir);
  });
});
