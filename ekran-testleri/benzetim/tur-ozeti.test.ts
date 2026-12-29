import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { HaritaUcu, Yontem } from './harita-uclari.ts';
import { KosuKaydi } from './kayit.ts';
import type { AdimSatiri, Sonuc } from './sozlesme.ts';
import { HATA_TURU, YERLESIM_TURU } from './tiklama-hata/senaryolar/liste.ts';
import { KISA_TUR } from './tiklama/senaryolar/liste.ts';
import { kapsamSatiri, ozetSatiri, ozetleriBirlestir, turAdi, turKapsami, turOzeti } from './tur-ozeti.ts';

const gecici = mkdtempSync(join(tmpdir(), 'tmiv2-tur-ozeti-'));
after(() => { rmSync(gecici, { recursive: true, force: true }); });

type Adim = [senaryo: string, adim: string, sonuc: Sonuc, ileti?: string];
const satir = ([senaryo, adim, sonuc, ileti]: Adim): AdimSatiri => ({
  zaman: '',
  gun: 1, rol: 'r', senaryo, adim, tur: 'api', sonuc, sureMs: 1, yontem: null, yol: null, beklenen: null, gelen: null, ileti: ileti ?? null, ek: [],
});
const kosu = (kosuId: string, senaryolar: string[] = ['s']): KosuKaydi => new KosuKaydi({
  kok: gecici, kosuId, taban: 'abc1234', tohum: 7, gunSayisi: 1, roller: ['r'], senaryolar, model: { kip: 'kapali', ustSinir: 0 },
});
function ozet(kosuId: string, adimlar: Adim[], senaryolar?: string[]): ReturnType<typeof turOzeti> {
  const k = kosu(kosuId, senaryolar);
  for (const a of adimlar) k.adim(satir(a));
  return turOzeti(k.ozet, adimlar.map((a) => satir(a)), 'kaldi');
}
const oku = (s: string): unknown => JSON.parse(s.replace(/^::notice title=[a-z-]+::/, '').replace(/%0A/g, '\n').replace(/%0D/g, '\r').replace(/%25/g, '%'));

describe('tur özeti', () => {
  it('tıklayan üç tur aynı koşu adını taşısa da senaryolarından ayrılır', () => {
    const ad = (kosuId: string, senaryolar: string[] = []): string => turAdi({ kosuId, senaryolar });
    const adlar = (l: readonly { ad: string }[]): string[] => l.map((s) => s.ad);
    for (const s of adlar(KISA_TUR)) assert.equal(ad('tiklama-x-t1', [s]), 'tiklama', s);
    for (const s of adlar(HATA_TURU)) assert.equal(ad('tiklama-x-t1', [s]), 'hata-yapan-insan', s);
    assert.equal(ad('tiklama-x-t1', adlar(YERLESIM_TURU)), 'yerlesim');
    assert.deepEqual(['2026-12-24T20-15-07-586Z-t6', 'telefon-uzun-x', '20261226-zorlama-gece', '20261226-zorlama-sinav', '20261226-plan-esitligi', 'gosterim-x-t1'].map((x) => ad(x)),
      ['robot', 'telefon', 'zorlama', 'zorlama-sinavi', 'plan-esitligi', 'tiklama']);
  });

  it('lotlu tur kendi adıyla ve kendi senaryo sonuçlarıyla yazılır; ayarın kapalı olduğu turun yerine geçmez', () => {
    const ad = (kosuId: string, senaryolar: string[] = []): string => turAdi({ kosuId, senaryolar });
    assert.equal(ad('lot-tiklama-x-t1', ['L1', 'L2', 'Z6']), 'tiklama-lot');
    assert.equal(ad('lot-tiklama-x-t1', ['Z20', 'Y8']), 'hata-yapan-insan-lot');
    assert.deepEqual(['lot-2026-12-24T20-15-07-586Z-t6', '20261226-zorlama-lot'].map((x) => ad(x)), ['robot-lot', 'zorlama-lot']);
    const adimlar: Adim[] = [['L1', 'Say', 'gecti'], ['Z6', 'Fason', 'dustu', 'x']];
    const o = ozet('lot-tiklama-y-t1', adimlar, ['L1', 'Z6']);
    assert.deepEqual([o.senaryolar, o.lot], [{ L1: 'gecti', 'Z6-lot': 'dustu' }, undefined]);
    const lotlu = turOzeti(kosu('lot-tiklama-z-t1', ['L1']).ozet, [...adimlar.map((a) => satir(a)), { ...satir(['lot-akisi', 'üretim lotuyla yürüyen iş', 'gecti']), gelen: '8 / 11 iş' }], 'kaldi');
    assert.deepEqual(lotlu.lot, { is: [8, 11], dizi: null });
    assert.equal('kopma' in lotlu, false);
    const kopmali = turOzeti(kosu('lot-tiklama-v-t1', ['L1']).ozet, [{ ...satir(['lot-akisi', 'lotun kaybolduğu yerler', 'gecti']), gelen: 'lotsuz hareket 4, tutan kaydı olmayan satır 2' }], 'gecti');
    assert.deepEqual(kopmali.kopma, { lotsuz: 4, tutansiz: 2 });
  });

  it('satırın türü iletiden çıkar; senaryonun sonucu en kötü adımıdır', () => {
    const o = ozet('tiklama-x-t1', [
      ['Ö1', 'Teslim', 'gecti'], ['Z1', 'Say', 'gecti'], ['Z1', 'Kalem 1 kartı', 'denenmedi', 'senaryo eskimiş: düğme yok'], ['Z1', 'Kalem 1 kartı', 'denenmedi', 'senaryo eskimiş: düğme yok'],
      ['Z5', 'Böl', 'dustu', 'x'], ['Z5', 'Sonra', 'denenmedi', 'önceki adım düştü'], ['Z6', 'Fason', 'denenmedi', 'bilinen hata, kart 5208: y'],
    ], ['Ö1', 'Z1', 'Z5', 'Z6']);
    assert.deepEqual(o.satirlar, [
      { anahtar: 'Z5 / Böl', tip: 'dustu', kart: null, adet: 1 }, { anahtar: 'Z1 / Kalem 1 kartı', tip: 'eskimis', kart: null, adet: 2 },
      { anahtar: 'Z6 / Fason', tip: 'bilinen', kart: 5208, adet: 1 }, { anahtar: 'Z5 / Sonra', tip: 'denenmedi', kart: null, adet: 1 },
    ]);
    assert.deepEqual(o.senaryolar, { Ö1: 'gecti', Z1: 'eskimis', Z5: 'dustu', Z6: 'bilinen' });
    assert.deepEqual([o.sayac['araSira'], o.sayac['ara-sira'], o.sinav], [0, undefined, null]);
  });

  it('rastgele turda aynı sorun her gece aynı adı alır; kural ve ekili hata numarası kalır', () => {
    const o = ozet('20261226-zorlama-gece', [
      ['yeni-diziler', 'sevk tohum 36001: K5 emir 12, HM-BNZ-3, lot LT-00042', 'dustu'], ['yeni-diziler', 'tohum 9: K5 emir 7, HM-BNZ-11, lot LT-00001', 'dustu'], ['iki-yol', 'tohum 4', 'denenmedi'],
    ]);
    assert.deepEqual(o.satirlar.map((s) => [s.anahtar, s.adet]), [['yeni-diziler / K5 emir #, HM-BNZ-#, lot LT-#', 2], ['iki-yol', 1]]);
    const s = ozet('20261226-zorlama-sinav', [['sinav', 'B1 K2: a', 'gecti'], ['sinav', 'B21 K8: b (SIP-4)', 'dustu'], ['sinav', 'B3 K1: c', 'denenmedi'], ['sinav', 'bozulmamış kod', 'gecti']]);
    assert.deepEqual(s.sinav, [1, 2]);
    assert.equal(s.satirlar[0]?.anahtar, 'sinav / B21 K8: b (SIP-#)');
  });

  it('serbest boş kural satıra girmez', () => {
    const bos = satir(['denetci', 'K16', 'denenmedi', '0 kayıt']);
    const k = kosu('bos');
    assert.equal(turOzeti(k.ozet, [bos], 'gecti', () => true).satirlar.length, 0);
    assert.equal(turOzeti(k.ozet, [bos], 'denenmedi').satirlar.length, 1);
  });

  it('uzun liste tek satıra sığar, sığmayan sayılır; satır sonu ve yüzde JSON\'ı bozmaz', () => {
    const cok = ozet('uzun', Array.from({ length: 40 }, (_, n): Adim => ['s', `${String.fromCharCode(65 + n)} %5 "a"\n${'ş'.repeat(200)}`, 'dustu']));
    assert.deepEqual([cok.satirlar.length, cok.fazla], [25, 15]);
    const s = ozetSatiri(cok);
    assert.equal(s.split('\n').length, 1);
    const geri = oku(s) as typeof cok;
    assert.ok(JSON.stringify(geri).length <= 4000);
    assert.equal(geri.satirlar.length + geri.fazla, 40);
    assert.ok(geri.satirlar.every((x) => x.anahtar.length <= 120 && x.anahtar.includes('%5 "a"')));
  });

  it('kapsam satırı modülün denenen yazma işlemlerini sıra numarasıyla verir', () => {
    const u = (modul: string, yontem: Yontem, yol: string): HaritaUcu => ({ modul, yontem, yol, yetki: { tur: 'oturum' } });
    const uclar = [u('stok', 'POST', '/stok/say'), u('stok', 'GET', '/stok'), u('stok', 'POST', '/stok/ekle'), u('stok', 'PATCH', '/stok/:id'), u('plan', 'GET', '/plan')];
    const k = turKapsami(kosu('kapsam').ozet, uclar, ['POST /api/stok/say', 'GET /api/plan']);
    assert.deepEqual([k.yazma, k.okuma, k.moduller], [[1, 3], [1, 2], { stok: [3, [2]] }]);
    assert.deepEqual(oku(kapsamSatiri(k)), k);
  });

  it('kısa tur geçse de düşen gösterim turun tek özetinde nedeniyle görünür; başka turun özeti karışmaz', () => {
    const tur = { ...ozet('tiklama-x-t1', [['Ö1', 'Teslim', 'gecti']], ['Ö1']), karar: 'gecti' };
    const gosterim = ozet('gosterim-x-t1', [['Gösterim: planlama', 'Plan menüsünü açın.', 'dustu', 'x'], ['Gösterim: terminal', 'bütün adımlar', 'gecti']]);
    const robot = { ...ozet('2026-12-24T20-15-07-586Z-t6', [['depo', 'Say', 'gecti']]), karar: 'gecti' };
    for (const sira of [[gosterim, robot, tur], [tur, gosterim, robot]]) {
      const l = ozetleriBirlestir(sira);
      const o = l.find((x) => x.tur === 'tiklama');
      assert.deepEqual([l.length, o?.karar, o?.sayac['gecti'], o?.sayac['dustu'], o?.senaryolar], [2, 'kaldi', 2, 1, { Ö1: 'gecti' }]);
      assert.deepEqual(o?.satirlar, [{ anahtar: 'Gösterim: planlama / Plan menüsünü açın.', tip: 'dustu', kart: null, adet: 1 }]);
      assert.equal(l.find((x) => x.tur === 'robot')?.karar, 'gecti');
    }
    assert.equal(ozetleriBirlestir([gosterim, { ...tur, karar: 'tamamlanmadi' }])[0]?.karar, 'tamamlanmadi');
  });

  it('komut satırları hata çıktısına basar, rapora karıştırmaz; istek kaydı yoksa kapsam satırı yoktur', () => {
    const k = kosu('komut');
    k.ilerlemeKur({ s: 1 });
    k.adim(satir(['s', 'a', 'gecti']));
    k.senaryoBitti('s');
    k.bitir('bitti');
    const kos = (): [number | null, boolean, string[]] => {
      const c = spawnSync(process.execPath, [fileURLToPath(new URL('./rapor.ts', import.meta.url)), k.klasor], { encoding: 'utf8' });
      return [c.status, c.stdout.includes('::notice'), [...c.stderr.matchAll(/^::notice title=([a-z-]+)::/gm)].map((m) => m[1] ?? '')];
    };
    assert.deepEqual(kos(), [0, false, ['tur-ozeti']]);
    k.istek('GET', '/api/stok', 200);
    assert.deepEqual(kos(), [0, false, ['tur-ozeti', 'tur-kapsami']]);
  });
});
