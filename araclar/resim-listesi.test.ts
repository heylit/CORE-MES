import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { adimAdlari, adimDosyasiBul, adimYollari, listeSatirlari, resimListesi, yolAdi } from './resim-listesi.ts';

const BES = ['1280x1000', '1280x800', '768', '360', '360-130'];

test('adimYollari: akış yolları metinden okunur, şablon dizgesi ve yolsuz anahtar alınmaz', () => {
  const metin = "export default { akislar: [{ yol: '/stok/isler', adimlar: [] }, { yol: \"/kokpit?sekme=a\" }, { yol: `/x/${1}` }, { yol: '/stok/isler' }], sahte: [{ yol: 'api' }, { yol: '/api/stok' }, { yol: '**/api/x' }] };";
  assert.deepEqual(adimYollari(metin), ['/stok/isler', '/kokpit?sekme=a']);
  assert.equal(yolAdi('/stok/isler?sekme=a'), 'stok-isler-sekme-a');
  assert.deepEqual(adimAdlari("{ ad: 'liste' }, { ad: 'a-menu' }, { ad: 'b-pencere' }, { ad: 'ac' }, tikla: { rol: 'button', ad: 'Düzelt:' }"), ['liste', 'menu', 'pencere']);
});

test('resimListesi: sayfa resmi rota adıyla ya da son parçayla; yetkisiz hal 1280 ve 360 grubunda', () => {
  const resimler = [...BES.map((o) => `${o}-stok-isler.png`), '1280x800-kokpit.png', '360-130-yetkisiz-satir.png'];
  const l = resimListesi(resimler, ['/stok/isler', '/kokpit', '/satin-alma/talepler'], true);
  assert.deepEqual(l.olcuEksik, []);
  assert.deepEqual(l.sayfalar.map((s) => s.eksik), [[], ['1280x1000', '768', '360', '360-130'], BES]);
  assert.deepEqual(l.yetkisiz, { eksik: ['1280'] });
  assert.equal(resimListesi(resimler, [], false).yetkisiz, null);
  assert.deepEqual(resimListesi(['1280x1000-yetkisiz-isler.png', '360-yetkisiz-isler.png'], [], true).yetkisiz, { eksik: [] });
  assert.deepEqual(resimListesi(['360/isler.png', '1280x1000-isler.png'], ['/stok/isler'], false).sayfalar[0]?.eksik, ['1280x800', '768', '360-130']);
  assert.deepEqual(resimListesi(['768-menu.png'], ['/uretim-emirleri?gorunum=akis'], false, ['menu']).sayfalar[0]?.eksik, ['1280x1000', '1280x800', '360', '360-130']);
  assert.deepEqual(listeSatirlari(l).map((s) => s.split(':')[0]), ['RESIM LISTESI beş ölçü (1280x1000, 1280x800, 768, 360, 360-130)', 'RESIM LISTESI sayfa /stok/isler', 'RESIM LISTESI sayfa /kokpit', 'RESIM LISTESI sayfa /satin-alma/talepler', 'RESIM LISTESI yetkisiz hal (adında "yetkisiz", 1280 ve 360)']);
});

test('adimDosyasiBul: kart klasöründe (<kart>/D1) ya da yanında (<kart>-D1); yoksa null', () => {
  const kok = mkdtempSync(join(tmpdir(), 'core-resim-listesi-'));
  try {
    mkdirSync(join(kok, '4600', 'onizleme'), { recursive: true });
    mkdirSync(join(kok, '4600', 'D1'));
    mkdirSync(join(kok, '4600-D2'));
    mkdirSync(join(kok, '4700-D1'));
    writeFileSync(join(kok, '4600', 'onizleme', 'adimlar.mjs'), '');
    assert.equal(adimDosyasiBul(join(kok, '4600', 'D1')), join(kok, '4600', 'D1', '..', 'onizleme', 'adimlar.mjs'));
    assert.equal(adimDosyasiBul(join(kok, '4600-D2')), join(kok, '4600-D2', '..', '4600', 'onizleme', 'adimlar.mjs'));
    assert.equal(adimDosyasiBul(join(kok, '4700-D1')), null);
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});
