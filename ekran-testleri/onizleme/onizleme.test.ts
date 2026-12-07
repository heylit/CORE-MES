import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { OLCULER, adimDosyasiniDogrula, adimOlcudeMi, bosHarita, gecisEkle, kaynakIsareti, tikAdi } from './adim.ts';
import { denetle } from './denetle.ts';
import { gorunumSayfasi } from './gorunum.ts';
import { sha256 } from './kaynak.ts';

const MAIN = 'a'.repeat(40);

describe('ön izleme adım dosyası', () => {
  it('geçerli dosyada hata yok', () => {
    assert.deepEqual(adimDosyasiniDogrula({
      baslik: 'ORN ekran',
      sahte: [{ yol: '**/api/x', json: { satirlar: [] } }],
      akislar: [{ yol: '/a', adimlar: [{ ad: 'ilk' }, { ad: 'emir', tikla: { rol: 'button', ad: 'Emre göre' } }, { ad: 'yaz', eylem: async () => {}, olculer: ['1280x800'] }] }],
    }), []);
  });

  it('bütün hatalar tek listede: ilk adımda tıklama, tekrar eden ad, tikla+eylem, bilinmeyen ölçü, eksik baslik', () => {
    const h = adimDosyasiniDogrula({
      akislar: [{ yol: '/a', adimlar: [{ ad: 'ilk', tikla: { rol: 'button', ad: 'X' } }, { ad: 'ilk' }, { ad: 'iki', tikla: { rol: 'button', ad: 'Y' }, eylem: async () => {} }, { ad: 'uc', olculer: ['1920'] }] }],
    });
    assert.equal(h.length, 5, h.join(' | '));
    assert.ok(h.some((x) => x.includes('baslik')));
    assert.ok(h.some((x) => x.includes('ilk adımı')));
    assert.ok(h.some((x) => x.includes('ikinci kez')));
    assert.ok(h.some((x) => x.includes('birlikte olmaz')));
    assert.ok(h.some((x) => x.includes('olculer')));
  });

  it('default vermeyen modül ve boş akış reddedilir', () => {
    assert.equal(adimDosyasiniDogrula(undefined).length, 1);
    assert.ok(adimDosyasiniDogrula({ baslik: 'x', akislar: [] }).includes('akislar boş'));
  });

  it('ölçü süzgeci: verilmezse beş ölçü', () => {
    assert.equal(OLCULER.filter((o) => adimOlcudeMi({}, o.ad)).length, 5);
    assert.deepEqual(OLCULER.filter((o) => adimOlcudeMi({ olculer: ['360'] }, o.ad)).map((o) => o.ad), ['360']);
  });
});

describe('ön izleme haritası', () => {
  it('tıklama adı aria-label önce, boşluk tekleşir, 80 harf', () => {
    assert.equal(tikAdi('Kaydet (2)', 'Kaydet'), 'Kaydet (2)');
    assert.equal(tikAdi(null, '  Emre\n  göre '), 'Emre göre');
    assert.equal(tikAdi(null, 'x'.repeat(100)).length, 80);
  });

  it('aynı görüntüden aynı adla ikinci geçiş eklenmez; boş ad eklenmez', () => {
    const h = bosHarita();
    gecisEkle(h, 'masaustu', 'saat', 'Emre göre', 'emir');
    gecisEkle(h, 'masaustu', 'saat', 'Emre göre', 'baska');
    gecisEkle(h, 'masaustu', 'saat', '', 'bos');
    assert.deepEqual(h.masaustu['saat'], [{ tik: 'Emre göre', hedef: 'emir' }]);
    assert.deepEqual(h.telefon, {});
  });

  it('görünüm sayfası başlığı kaçırır ve veriyi betiği kapatmadan gömer', () => {
    const s = gorunumSayfasi('<b>ORN</b>', kaynakIsareti(MAIN, 'b'.repeat(64)), [{ ad: 'a', ipucu: '</script><x>', masaustu: true, telefon: false }], bosHarita());
    assert.ok(s.includes('&lt;b&gt;ORN&lt;/b&gt;'));
    assert.equal(s.match(/<\/script>/g)?.length, 1);
  });
});

describe('ön izleme denetimi', () => {
  const kur = (degis: (k: string) => void = () => {}): string => {
    const k = mkdtempSync(join(tmpdir(), 'onizleme-'));
    const diff = 'diff --git a/x b/x\n';
    const diffSha = sha256(diff);
    const isaret = kaynakIsareti(MAIN, diffSha);
    writeFileSync(join(k, 'prototip.diff'), diff);
    writeFileSync(join(k, 'kaynak.json'), JSON.stringify({ baslik: 'ORN', main: MAIN, diffSha, adimlar: [{ ad: 'ilk', olculer: OLCULER.map((o) => o.ad) }] }));
    mkdirSync(join(k, 'resim'));
    for (const o of OLCULER) writeFileSync(join(k, 'resim', `${o.ad}-ilk.png`), '');
    mkdirSync(join(k, 'goruntu'));
    const bas = `<meta name="onizleme-kaynak" content="${isaret}"><link rel="stylesheet" href="app.css"><script>window.__kay=[]</script><script src="baglanti.js"></script>`;
    for (const d of ['ilk.html', 'ilk-360.html']) writeFileSync(join(k, 'goruntu', d), `<!DOCTYPE html><html><head>${bas}</head><body><div class="tc-kabuk"></div></body></html>`);
    writeFileSync(join(k, 'goruntu', 'index.html'), `<meta name="onizleme-kaynak" content="${isaret}">`);
    degis(k);
    return k;
  };

  it('betiğin ürettiği klasör geçer', () => {
    const k = kur();
    try { assert.deepEqual(denetle(k, null), { hatalar: [], uyarilar: [] }); } finally { rmSync(k, { recursive: true }); }
  });

  it('elle çizilmiş görüntü (işaretsiz), başka prototipin görüntüsü, sonradan değişen diff, eksik ölçü ve eklenmiş betik kırmızı', () => {
    const k = kur((x) => {
      writeFileSync(join(x, 'goruntu', 'ilk-360.html'), '<!DOCTYPE html><html><body>elle</body></html>');
      writeFileSync(join(x, 'prototip.diff'), 'baska');
      rmSync(join(x, 'resim', '768-ilk.png'));
      writeFileSync(join(x, 'goruntu', 'eski.html'), `<meta name="onizleme-kaynak" content="${kaynakIsareti(MAIN, 'c'.repeat(64))}"><div class="tc-x"></div>`);
      writeFileSync(join(x, 'goruntu', 'ilk.html'), `<meta name="onizleme-kaynak" content="${kaynakIsareti(MAIN, sha256('diff --git a/x b/x\n'))}"><script>tikla()</script><div class="tc-x"></div>`);
    });
    try {
      const s = denetle(k, null);
      assert.equal(s.hatalar.length, 5, s.hatalar.join(' | '));
      assert.ok(s.hatalar.some((h) => h.startsWith('ilk-360.html: kaynak')));
      assert.ok(s.hatalar.some((h) => h.startsWith('eski.html: kaynak')));
      assert.ok(s.hatalar.some((h) => h.includes('sha256')));
      assert.ok(s.hatalar.some((h) => h.includes('768-ilk.png')));
      assert.ok(s.hatalar.some((h) => h.includes('elle eklenmiş betik')));
    } finally { rmSync(k, { recursive: true }); }
  });

  it('kaynak.json yoksa tek hata', () => {
    const k = kur((x) => { rmSync(join(x, 'kaynak.json')); });
    try { assert.equal(denetle(k, null).hatalar.length, 1); } finally { rmSync(k, { recursive: true }); }
  });
});
