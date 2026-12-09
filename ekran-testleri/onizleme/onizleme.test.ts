import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { OLCULER, adimDosyasiniDogrula, adimOlcudeMi, bosHarita, gecisEkle, kaynakIsareti, telefonMu, tikAdi } from './adim.ts';
import { denetle } from './denetle.ts';
import { gorunumSayfasi } from './gorunum.ts';
import { ciktiSilinemezNedeni, kaynakBul, sha256 } from './kaynak.ts';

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

  // Her kural tek bozuk alanla: geçerli dosyadan tek değişiklik, beklenen hata metninin parçası.
  const gecerli = () => ({
    baslik: 'ORN', hesap: 'ornek.yonetici', sahte: [{ yol: '**/api/x', json: {} }],
    akislar: [{ yol: '/a', adimlar: [{ ad: 'ilk' } as Record<string, unknown>, { ad: 'iki', tikla: { rol: 'button', ad: 'X' } } as Record<string, unknown>] }],
  });
  const vakalar: readonly [string, (d: ReturnType<typeof gecerli>) => void, string][] = [
    ['hesap metin değil', (d) => { (d as Record<string, unknown>)['hesap'] = 3; }, 'hesap'],
    ['sahte liste değil', (d) => { (d as Record<string, unknown>)['sahte'] = { yol: 'x' }; }, 'sahte bir liste'],
    ['sahte json yok', (d) => { (d as Record<string, unknown>)['sahte'] = [{ yol: 'x' }]; }, 'sahte 1'],
    ['yol "/" ile başlamıyor', (d) => { (d.akislar[0] as Record<string, unknown>)['yol'] = 'a'; }, 'yol "/"'],
    ['boş adımlar', (d) => { (d.akislar[0] as Record<string, unknown>)['adimlar'] = []; }, 'adimlar boş'],
    ['ad deseni', (d) => { d.akislar[0]!.adimlar[1]!['ad'] = 'İki Adım'; }, 'ad küçük harf'],
    ['tikla rol/ad yok', (d) => { d.akislar[0]!.adimlar[1]!['tikla'] = { rol: 'button' }; }, 'tikla { rol, ad }'],
    ['tiklaTelefon tikla olmadan', (d) => { delete d.akislar[0]!.adimlar[1]!['tikla']; d.akislar[0]!.adimlar[1]!['tiklaTelefon'] = { rol: 'row', ad: 'X' }; }, 'tiklaTelefon yalnız'],
    ['eylem işlev değil', (d) => { delete d.akislar[0]!.adimlar[1]!['tikla']; d.akislar[0]!.adimlar[1]!['eylem'] = 'tikla'; }, 'eylem bir işlev'],
    ['ilk adımda eylem', (d) => { d.akislar[0]!.adimlar[0]!['eylem'] = async () => {}; }, 'ilk adımı'],
    ['olculer liste değil', (d) => { d.akislar[0]!.adimlar[1]!['olculer'] = '360'; }, 'olculer yalnız'],
  ];
  for (const [ad, boz, beklenen] of vakalar) {
    it(`tek kural: ${ad}`, () => {
      assert.deepEqual(adimDosyasiniDogrula(gecerli()), []);
      const d = gecerli();
      boz(d);
      const h = adimDosyasiniDogrula(d);
      assert.equal(h.length, 1, h.join(' | '));
      assert.ok(h[0]!.includes(beklenen), h[0]);
    });
  }

  it('default vermeyen modül ve boş akış reddedilir', () => {
    assert.equal(adimDosyasiniDogrula(undefined).length, 1);
    assert.ok(adimDosyasiniDogrula({ baslik: 'x', akislar: [] }).includes('akislar boş'));
  });

  it('ölçü süzgeci: verilmezse beş ölçü', () => {
    assert.equal(OLCULER.filter((o) => adimOlcudeMi({}, o.ad)).length, 5);
    assert.deepEqual(OLCULER.filter((o) => adimOlcudeMi({ olculer: ['360'] }, o.ad)).map((o) => o.ad), ['360']);
  });

  it('telefon ölçüleri 360 ve 360 %130', () => {
    assert.deepEqual(OLCULER.filter((o) => telefonMu(o.ad)).map((o) => o.ad), ['360', '360-130']);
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

  const ISARET = kaynakIsareti(MAIN, sha256('diff --git a/x b/x\n'));
  const tekKural: readonly [string, (k: string) => void, string][] = [
    ['işaret biçimi bozuk', (k) => { writeFileSync(join(k, 'kaynak.json'), JSON.stringify({ baslik: 'ORN', main: 'kisa', diffSha: sha256('diff --git a/x b/x\n'), adimlar: [] })); }, 'biçimi bozuk'],
    ['prototip.diff yok', (k) => { rmSync(join(k, 'prototip.diff')); }, 'prototip.diff yok'],
    ['masaüstü görüntüsü yok', (k) => { rmSync(join(k, 'goruntu', 'ilk.html')); }, 'görüntü yok: ilk.html'],
    ['telefon görüntüsü yok', (k) => { rmSync(join(k, 'goruntu', 'ilk-360.html')); }, 'görüntü yok: ilk-360.html'],
    ['index.html yok', (k) => { rmSync(join(k, 'goruntu', 'index.html')); }, 'index.html yok'],
    ['index.html işaretsiz', (k) => { writeFileSync(join(k, 'goruntu', 'index.html'), '<title>elle</title>'); }, 'index.html: kaynak'],
    ['kaydırma betiğine eklenmiş çağrı', (k) => { writeFileSync(join(k, 'goruntu', 'ilk.html'), `<meta name="onizleme-kaynak" content="${ISARET}"><script>window.__kay=[];tikla();[]</script><div class="tc-x"></div>`); }, 'elle eklenmiş betik'],
    ['kaydırma dizisinin içine gizlenmiş çağrı', (k) => { writeFileSync(join(k, 'goruntu', 'ilk.html'), `<meta name="onizleme-kaynak" content="${ISARET}"><script>window.__kay=[tikla()]</script><div class="tc-x"></div>`); }, 'elle eklenmiş betik'],
  ];
  for (const [ad, boz, beklenen] of tekKural) {
    it(`tek kural: ${ad}`, () => {
      const k = kur(boz);
      try {
        const s = denetle(k, null);
        assert.ok(s.hatalar.length >= 1 && s.hatalar.some((h) => h.includes(beklenen)), s.hatalar.join(' | '));
      } finally { rmSync(k, { recursive: true }); }
    });
  }

  it('goruntu/ klasörü yoksa görüntü hataları ve klasör hatası', () => {
    const k = kur((x) => { rmSync(join(x, 'goruntu'), { recursive: true }); });
    try { assert.ok(denetle(k, null).hatalar.includes('goruntu/ klasörü yok')); } finally { rmSync(k, { recursive: true }); }
  });

  it('gerçek kaydırma betiği (seçici, kesirli kaydırma) geçer; tc- sınıfı yoksa yalnız uyarı', () => {
    const kay = JSON.stringify([['[data-onizleme-kay="1"]', 120.5, 0], ['[data-onizleme-kay="2"]', 0, 40]]);
    const k = kur((x) => { writeFileSync(join(x, 'goruntu', 'ilk.html'), `<meta name="onizleme-kaynak" content="${ISARET}"><script>window.__kay=${kay}</script><script src="baglanti.js"></script><div>sade</div>`); });
    try {
      const s = denetle(k, null);
      assert.deepEqual(s.hatalar, []);
      assert.equal(s.uyarilar.length, 1);
      assert.ok(s.uyarilar[0]!.includes('tc-'));
    } finally { rmSync(k, { recursive: true }); }
  });

  it('komut satırı: temiz klasörde çıkış 0, bozukta 1 (Arayüz ön bakışı bu kodu okur)', () => {
    const betik = fileURLToPath(new URL('./denetle.ts', import.meta.url));
    const temiz = kur();
    const bozuk = kur((x) => { rmSync(join(x, 'prototip.diff')); });
    try {
      const a = spawnSync(process.execPath, [betik, temiz], { encoding: 'utf8' });
      assert.equal(a.status, 0, a.stdout + a.stderr);
      const b = spawnSync(process.execPath, [betik, bozuk], { encoding: 'utf8' });
      assert.equal(b.status, 1, b.stdout + b.stderr);
      assert.ok(b.stdout.includes('KIRMIZI prototip.diff yok'));
    } finally { rmSync(temiz, { recursive: true }); rmSync(bozuk, { recursive: true }); }
  });

  it('kaynak.json yoksa tek hata', () => {
    const k = kur((x) => { rmSync(join(x, 'kaynak.json')); });
    try { assert.equal(denetle(k, null).hatalar.length, 1); } finally { rmSync(k, { recursive: true }); }
  });
});

describe('ön izleme kaynağı', () => {
  it('izlenen değişiklik ve yeni dosya diff\'e girer, .gitignore\'daki girmez; sha diff\'in sha256\'sı', () => {
    const d = mkdtempSync(join(tmpdir(), 'onizleme-git-'));
    const git = (...a: string[]) => { const r = spawnSync('git', ['-c', 'user.email=ornek@ornek.invalid', '-c', 'user.name=ORN', '-c', 'commit.gpgsign=false', ...a], { cwd: d, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
    try {
      git('init', '-q');
      writeFileSync(join(d, 'a.ts'), 'eski\n');
      writeFileSync(join(d, '.gitignore'), 'gizli.env\n');
      git('add', '.');
      git('commit', '-qm', 'ilk');
      writeFileSync(join(d, 'a.ts'), 'yeni\n');
      writeFileSync(join(d, 'b.ts'), 'prototip\n');
      writeFileSync(join(d, 'gizli.env'), 'TMIV2_ORN=1\n');
      const k = kaynakBul(d);
      assert.equal(k.main, git('rev-parse', 'HEAD').trim());
      assert.ok(k.diff.includes('+yeni'));
      assert.ok(k.diff.includes('b/b.ts') && k.diff.includes('+prototip'));
      assert.ok(!k.diff.includes('gizli.env'));
      assert.equal(k.diffSha, sha256(k.diff));
    } finally { rmSync(d, { recursive: true }); }
  });
});

describe('ön izleme çıktı klasörü', () => {
  it('yok, boş ya da yalnız önceki çıktı ise silinebilir; başka dosya varsa ya da dosyaysa silinmez', () => {
    const k = mkdtempSync(join(tmpdir(), 'onizleme-cikti-'));
    try {
      assert.equal(ciktiSilinemezNedeni(join(k, 'yok')), null);
      assert.equal(ciktiSilinemezNedeni(k), null);
      mkdirSync(join(k, 'resim'));
      mkdirSync(join(k, 'goruntu'));
      writeFileSync(join(k, 'kaynak.json'), '{}');
      writeFileSync(join(k, 'prototip.diff'), '');
      assert.equal(ciktiSilinemezNedeni(k), null);
      writeFileSync(join(k, 'KURGU.md'), '# ORN');
      assert.ok(ciktiSilinemezNedeni(k)?.includes('KURGU.md'));
      assert.ok(ciktiSilinemezNedeni(join(k, 'kaynak.json'))?.includes('klasör değil'));
    } finally { rmSync(k, { recursive: true }); }
  });
});
