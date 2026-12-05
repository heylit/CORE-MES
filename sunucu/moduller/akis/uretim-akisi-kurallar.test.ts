import assert from 'node:assert/strict';
import { test } from 'node:test';
import { akisiSuz, akisSatiri, kaynakTuru, retIslemi, sahiplikSahibi, sureDakika } from './uretim-akisi-kurallar.ts';
import type { AkisKaynagi } from './uretim-akisi-kurallar.ts';

const ILETILER = { smartes: 'ORN-smartes-uretir', terminal: 'ORN-kaynak-degisti' };
const kaynak = (ek: Partial<AkisKaynagi>): AkisKaynagi => ({
  id: 'k1', tur: 'saglam', zaman: '2026-12-01T10:00:00.000Z', emir: { id: 1, no: 'UE-000001' }, parca: { no: 'ORN-P1', ad: 'ORN parça' },
  adim: { id: 3, opNo: 10, ad: 'Torna' }, makine: { id: 5, ad: 'ORN-CNC' }, istasyon: { id: 4, ad: 'ORN-İst' }, ureten: { id: 9, ad: 'ORN-Kişi' },
  adet: 5, kaynak: 'terminal', baslangic: null, nedenAdi: null, ret: null, ...ek,
});

test('çalışma satırı: bitişte başlangıç, bitiş, süre ve sağlam; başlatmada yalnız başlangıç', () => {
  const s = akisSatiri(kaynak({ tur: 'bitir', baslangic: '2026-12-01T08:00:00.000Z' }), ILETILER);
  assert.deepEqual([s.islem, s.asama, s.baslangic, s.bitis, s.sureDk, s.saglam, s.hurda, s.sonuc], ['Çalışma', 'uretim', '2026-12-01T08:00:00.000Z', '2026-12-01T10:00:00.000Z', 120, 5, null, 'yazildi']);
  const b = akisSatiri(kaynak({ tur: 'baslat', adet: null }), ILETILER);
  assert.deepEqual([b.islem, b.baslangic, b.bitis, b.sureDk, b.saglam], ['Başlatıldı', '2026-12-01T10:00:00.000Z', null, null, null]);
});

test('hurda ve kalite reddi hurda sütununda, kalite kararları Kalite aşamasında; geçmiş giriş elle sayılır ve nedende yazılır', () => {
  assert.deepEqual([akisSatiri(kaynak({ tur: 'hurda', nedenAdi: 'Ölçü dışı' }), ILETILER)].map((s) => [s.hurda, s.saglam, s.neden]), [[5, null, 'Ölçü dışı']]);
  assert.equal(akisSatiri(kaynak({ tur: 'kalite_red' }), ILETILER).asama, 'kalite');
  const g = akisSatiri(kaynak({ kaynak: 'gecmis' }), ILETILER);
  assert.deepEqual([g.kaynak, g.neden], ['elle', 'Geçmiş giriş']);
  assert.equal(kaynakTuru(null), null);
  assert.equal(kaynakTuru('baska'), null);
});

test('ret satırı Reddedildi; komut adı ve aşaması yoldan, sahiplik reddi sahibiyle (4219 D4)', () => {
  const ret = (neden: string, yol = '/adimli-emirler/:id/adim-durumu/terminal', modul = 'uretim-emirleri') =>
    akisSatiri(kaynak({ tur: 'ret', adet: null, ret: { kod: 'CAKISMA', neden, modul, yol } }), ILETILER);
  const s = ret('ORN-smartes-uretir');
  assert.deepEqual([s.sonuc, s.sahip, s.islem, s.asama, s.neden, s.saglam], ['reddedildi', 'smartes', 'Adım işlemi', 'uretim', 'ORN-smartes-uretir', null]);
  assert.equal(ret('ORN-kaynak-degisti').sahip, 'terminal');
  assert.equal(ret('Başka neden').sahip, null);
  assert.equal(sahiplikSahibi('ORN-smartes-uretir ', ILETILER), null, 'yalnız tam metin');
  assert.deepEqual(retIslemi({ modul: 'uretim-emirleri', yol: '/adimli-emirler/:id/kapat' }), { islem: 'Emri kapatma', asama: 'kapanis' });
  assert.deepEqual(retIslemi({ modul: 'uretim-emirleri', yol: '/adimli-emirler/:id/gecmis-giris' }), { islem: 'Geçmiş giriş', asama: 'uretim' });
  assert.deepEqual(retIslemi({ modul: 'uretim-emirleri', yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/hazirlik-onayla' }), { islem: 'Hazırlık', asama: 'hazirlik' });
  assert.deepEqual(retIslemi({ modul: 'uretim-emirleri', yol: '/adimli-emirler/:id/iptal' }), { islem: 'Emir işlemi', asama: 'emir' });
  assert.deepEqual(retIslemi({ modul: 'stok', yol: '/stok/tasima' }), { islem: 'Stok işlemi', asama: 'stok' });
  assert.deepEqual(retIslemi({ modul: 'arkon', yol: '/arkon/kayitlar' }), { islem: 'Terminal kaydı', asama: 'uretim' });
});

test('süre: eksik ya da ters uçta null, dakika aşağı yuvarlanır', () => {
  assert.equal(sureDakika(null, '2026-12-01T10:00:00.000Z'), null);
  assert.equal(sureDakika('2026-12-01T10:00:00.000Z', '2026-12-01T09:00:00.000Z'), null);
  assert.equal(sureDakika('2026-12-01T10:00:00.000Z', '2026-12-01T10:01:59.000Z'), 1);
});

test('süzgeç: kaynak, yalnız sorunlu ve Türkçe arama; aşama çipleri aşama süzgecinden önce sayılır', () => {
  const satirlar = [
    akisSatiri(kaynak({ id: 'a' }), ILETILER),
    akisSatiri(kaynak({ id: 'b', kaynak: 'elle', tur: 'ret', ret: { kod: 'CAKISMA', neden: 'x', modul: 'uretim-emirleri', yol: '/adimli-emirler/:id/kapat' } }), ILETILER),
    akisSatiri(kaynak({ id: 'c', tur: 'kalite_onay', parca: { no: 'ORN-P2', ad: 'Şaft' } }), ILETILER),
  ];
  assert.deepEqual(akisiSuz(satirlar, { sorunlu: true }).satirlar.map((s) => s.id), ['b']);
  assert.deepEqual(akisiSuz(satirlar, { sorunlu: false, kaynak: 'terminal' }).satirlar.map((s) => s.id), ['a', 'c']);
  assert.deepEqual(akisiSuz(satirlar, { sorunlu: false, ara: 'SAFT' }).satirlar.map((s) => s.id), ['c']);
  const kapanis = akisiSuz(satirlar, { sorunlu: false, asama: 'kapanis' });
  assert.deepEqual(kapanis.satirlar.map((s) => s.id), ['b']);
  assert.deepEqual([kapanis.asamalar.uretim, kapanis.asamalar.kapanis, kapanis.asamalar.kalite], [{ toplam: 1, sorunlu: 0 }, { toplam: 1, sorunlu: 1 }, { toplam: 1, sorunlu: 0 }]);
});
