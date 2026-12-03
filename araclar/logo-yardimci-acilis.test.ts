import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { acilisYenilemesi, type AcilisDisi } from './logo-yardimci-acilis.ts';
import {
  GOSTERGE_DOSYASI, YENILEME_GUNLUGU, YENILEME_KILIDI, baslatmaKomutu, paketSonrasiYardimci, tekKosu, yardimciAdimlari, yardimciYenile, yardimciyiGuncelle, yenilemeDefteri,
  type AyrikAcici, type YardimciGuncellemeAdimlari, type YardimciGuncellemeSonucu, type YenilemeDefteri,
} from './logo-yardimcisi-guncelle.ts';
import type { YenilemeKaydi } from '../sunucu/moduller/logo/disari.ts';

const YENI = 'a'.repeat(64);
const ESKI = 'b'.repeat(64);
const ANAHTAR = 'ORN-anahtar-gizli-4148';
const hicBekleme = async () => {};
// 4155: test saati sabit bir andır; gerçek saatten iş anı türetilmez.
const SABIT_AN = '2026-12-02T09:00:00Z';
const sabitSaat = () => new Date(SABIT_AN);

// Bellekteki defter: kayıt, günlük satırları ve kilit.
function bellekDefteri(ilk: YenilemeKaydi | null = null): YenilemeDefteri & { kayit: () => YenilemeKaydi | null; gunluk: string[] } {
  let kayit = ilk;
  let kilit = false;
  const gunluk: string[] = [];
  return {
    kayitOku: async () => kayit, kayitYaz: async (k) => { kayit = k; }, gunlugeYaz: async (s) => { gunluk.push(s); },
    kilitAl: async () => (kilit ? false : (kilit = true)), kilitBirak: async () => { kilit = false; },
    kayit: () => kayit, gunluk,
  };
}

// Sahte yardımcı süreci yerine bellekteki durum: çalışan özet ve olaylar (kapat, baslat).
function sahteAdimlar(o: { calisan: string; yeniOzet?: string; yeniAcilmaz?: boolean }) {
  const olaylar: string[] = [];
  let calisan: string | undefined = o.calisan;
  let gosterge: string | null = 'ORN-eski.exe';
  const a: YardimciGuncellemeAdimlari = {
    surumOku: async () => (calisan === undefined ? { tur: 'ulasilamadi' } : { tur: 'ozet', ozet: calisan }),
    hazirla: async () => { olaylar.push('hazirla'); return 'ORN-yeni.exe'; },
    gostergeOku: async () => gosterge,
    gostergeYaz: async (e) => { gosterge = e; },
    kapat: async () => { olaylar.push('kapat'); calisan = undefined; },
    kapiBosMu: async () => calisan === undefined,
    baslat: () => {
      olaylar.push('baslat');
      calisan = gosterge === 'ORN-yeni.exe' ? (o.yeniAcilmaz ? undefined : (o.yeniOzet ?? YENI)) : o.calisan;
    },
    bekle: hicBekleme,
  };
  return { a, olaylar, calisan: () => calisan };
}

const ENV = {
  TMIV2_ORTAM: 'gelistirme', TMIV2_LOGO_YARDIMCI_KURULUM: '/ORN/k', TMIV2_LOGO_YARDIMCI_BASLAT: '/ORN/k/baslat.ps1',
  TMIV2_LOGO_KOPRU_ADRESI: 'http://127.0.0.1:4195', TMIV2_LOGO_KOPRU_ANAHTARI: ANAHTAR,
};

function disi(defter: YenilemeDefteri, yenile: AcilisDisi['yenile'], ek: Partial<AcilisDisi> = {}): AcilisDisi {
  return {
    env: ENV, platform: 'win32', surumKlasoru: '/ORN/g/surumler/abc1234', surum: 'abc1234', defter,
    ozet: async () => YENI, yenile, simdi: () => new Date('2026-12-02T08:00:00Z'), bekle: hicBekleme, ...ek,
  };
}

describe('4148: yeni sürümün ilk açılışında Logo yardımcısı yenilenir', () => {
  test('özet aynıyken hiçbir şey yapılmaz, yardımcı kapatılmaz', async () => {
    const d = bellekDefteri();
    const s = sahteAdimlar({ calisan: YENI });
    const r = await acilisYenilemesi(disi(d, (ozet) => yardimciyiGuncelle(ozet, s.a)));
    assert.equal(r.sonuc, 'guncel');
    assert.deepEqual(s.olaylar, []);
    assert.equal(d.kayit()?.sonuc, 'atlandi');
  });

  test('iki değişkenden biri yoksa "atlandı: değişken yok" yazılır, yenileme çağrılmaz', async () => {
    for (const eksik of ['TMIV2_LOGO_YARDIMCI_KURULUM', 'TMIV2_LOGO_YARDIMCI_BASLAT'] as const) {
      const d = bellekDefteri();
      let cagrildi = false;
      const r = await acilisYenilemesi(disi(d, async () => { cagrildi = true; return { sonuc: 'guncellendi', ileti: '' }; }, { env: { ...ENV, [eksik]: '' } }));
      assert.equal(r.sonuc, 'atlandi');
      assert.match(r.ileti, new RegExp(`Değişken yok: ${eksik}`));
      assert.equal(cagrildi, false);
      assert.equal(d.kayit()?.sonuc, 'atlandi');
      assert.match(d.gunluk[0] ?? '', /Değişken yok/);
    }
  });

  test('Windows değilse hiçbir şey yazılmaz', async () => {
    const d = bellekDefteri();
    const r = await acilisYenilemesi(disi(d, async () => { throw new Error('çağrılmamalı'); }, { platform: 'linux' }));
    assert.equal(r.sonuc, 'atlandi');
    assert.equal(d.kayit(), null);
    assert.deepEqual(d.gunluk, []);
  });

  test('yeni yardımcı doğrulanmazsa eskisine dönülür, eski özet doğrulanır ve kayıt "eskisine-donuldu" olur', async () => {
    const d = bellekDefteri();
    const s = sahteAdimlar({ calisan: ESKI, yeniAcilmaz: true });
    const r = await acilisYenilemesi(disi(d, (ozet) => yardimciyiGuncelle(ozet, s.a, { kapanma: 3000, acilma: 3000 })));
    assert.equal(r.sonuc, 'hata');
    assert.equal(r.eskisineDonuldu, true);
    assert.equal(s.calisan(), ESKI);
    assert.equal(d.kayit()?.sonuc, 'eskisine-donuldu');
    assert.match(d.kayit()?.ileti ?? '', /eskisine dönüldü/);
  });

  for (const basarisiz of ['hata', 'eskisine-donuldu'] as const) test(`başarısız (${basarisiz}) denemeden sonra aynı gün yeniden denenmez, ertesi gün denenir`, async () => {
    const d = bellekDefteri({ zaman: '2026-12-02T06:00:00.000Z', sonuc: basarisiz, ileti: 'ORN', surum: 'abc1234', ozet: YENI });
    let deneme = 0;
    const yenile = async (): Promise<YardimciGuncellemeSonucu> => { deneme += 1; return { sonuc: 'hata', ileti: 'ORN olmadı' }; };
    const ayniGun = await acilisYenilemesi(disi(d, yenile, { simdi: () => new Date('2026-12-02T20:00:00Z') }));
    assert.equal(ayniGun.sonuc, 'atlandi');
    assert.match(ayniGun.ileti, /yarın/);
    assert.equal(deneme, 0);
    await acilisYenilemesi(disi(d, yenile, { simdi: () => new Date('2026-12-03T06:00:00Z') }));
    assert.equal(deneme, 1);
    // Başka paketin (başka özet) denemesi gün sınırına takılmaz.
    await acilisYenilemesi(disi(d, yenile, { simdi: () => new Date('2026-12-03T07:00:00Z'), ozet: async () => 'c'.repeat(64) }));
    assert.equal(deneme, 2);
  });

  test('açılış ve 4110 paket sonrası aynı anda koşunca yardımcı bir kez yenilenir', async () => {
    const dizin = mkdtempSync(join(tmpdir(), 'tmiv2-4148-kilit-'));
    try {
      const s = sahteAdimlar({ calisan: ESKI });
      const yavas = { ...s.a, hazirla: async () => { await new Promise((c) => setTimeout(c, 50)); return s.a.hazirla(); } };
      const girdi = { ozet: YENI, surum: 'abc1234', simdi: sabitSaat, bekle: (ms: number) => new Promise<void>((c) => setTimeout(c, ms / 100)) };
      const [a, b] = await Promise.all([
        acilisYenilemesi({ ...disi(yenilemeDefteri(dizin), (ozet) => yardimciyiGuncelle(ozet, yavas)), simdi: sabitSaat, bekle: girdi.bekle }),
        tekKosu({ ...girdi, defter: yenilemeDefteri(dizin) }, () => yardimciyiGuncelle(YENI, yavas)),
      ]);
      assert.deepEqual([a.sonuc, b.sonuc].sort(), ['guncel', 'guncellendi']);
      assert.equal(s.olaylar.filter((o) => o === 'hazirla').length, 1);
      assert.equal(s.olaylar.filter((o) => o === 'baslat').length, 1);
      assert.equal(existsSync(join(dizin, YENILEME_KILIDI)), false);
      const kayit = JSON.parse(readFileSync(join(dizin, 'logo-yardimci-yenileme.json'), 'utf8')) as YenilemeKaydi;
      assert.equal(kayit.sonuc, 'yenilendi');
    } finally {
      rmSync(dizin, { recursive: true, force: true });
    }
  });

  test('4110 paket sonrası adımı güncelleme klasörü verilince ortak kaydı yazar ve kilidi bırakır', async () => {
    const dizin = mkdtempSync(join(tmpdir(), 'tmiv2-4148-paket-'));
    try {
      const r = await paketSonrasiYardimci({ TMIV2_GUNCELLEME_DIZINI: dizin }, join(dizin, 'surumler', 'abc1234'), 'abc1234');
      assert.equal(r.sonuc, 'atlandi');
      const kayit = JSON.parse(readFileSync(join(dizin, 'logo-yardimci-yenileme.json'), 'utf8')) as YenilemeKaydi;
      assert.equal(kayit.sonuc, 'atlandi');
      assert.equal(kayit.surum, 'abc1234');
      assert.match(readFileSync(join(dizin, YENILEME_GUNLUGU), 'utf8'), /Logo yardımcısı \(abc1234\): atlandi/);
      assert.equal(existsSync(join(dizin, YENILEME_KILIDI)), false);
    } finally {
      rmSync(dizin, { recursive: true, force: true });
    }
  });

  test('4110 paket sonrası adımı tutulan kilitte bekler, kilit kalkınca koşar', async () => {
    const dizin = mkdtempSync(join(tmpdir(), 'tmiv2-4148-paket-kilit-'));
    try {
      const defter = yenilemeDefteri(dizin);
      assert.equal(await defter.kilitAl(), true);
      let bitti = false;
      const kosu = paketSonrasiYardimci({ TMIV2_GUNCELLEME_DIZINI: dizin }, join(dizin, 'surumler', 'abc1234'), 'abc1234').then((r) => { bitti = true; return r; });
      await new Promise((c) => setTimeout(c, 300));
      assert.equal(bitti, false, 'kilit tutulurken bekler');
      assert.equal(existsSync(join(dizin, 'logo-yardimci-yenileme.json')), false);
      await defter.kilitBirak();
      assert.equal((await kosu).sonuc, 'atlandi');
      assert.equal(existsSync(join(dizin, 'logo-yardimci-yenileme.json')), true);
    } finally {
      rmSync(dizin, { recursive: true, force: true });
    }
  });

  test('yarıda kalmış eski kilit bayat sayılır, yeni koşu engellenmez', async () => {
    const dizin = mkdtempSync(join(tmpdir(), 'tmiv2-4148-bayat-'));
    try {
      writeFileSync(join(dizin, YENILEME_KILIDI), 'eski\n');
      const kuruldu = new Date(SABIT_AN);
      utimesSync(join(dizin, YENILEME_KILIDI), kuruldu, kuruldu);
      const sonra = (dk: number) => () => new Date(kuruldu.getTime() + dk * 60_000);
      assert.equal(await yenilemeDefteri(dizin, sonra(19)).kilitAl(), false);
      assert.equal(await yenilemeDefteri(dizin, sonra(25)).kilitAl(), true);
    } finally {
      rmSync(dizin, { recursive: true, force: true });
    }
  });
});

// Kabul ölçütü: TMIV2_ORTAM=gelistirme, .ps1 betik ve eski özetli sahte yardımcı. Yardımcı gerçek HTTP sürecidir; güncelleyicinin gerçek
// adımları (sürüm, gösterge, /api/kapat, kapı, betik) kullanılır, yalnız derleme sahte exe yazar. Windows'ta betik gerçekten PowerShell'le
// koşar; öteki sistemlerde aynı işi gören node başlatıcısı koşar (betik komutunun PowerShell olduğu yine ölçülür).
const SAHTE_YARDIMCI = `
import { createServer } from 'node:http';
import { appendFileSync } from 'node:fs';
const [port, ozet, istekler, anahtar] = process.argv.slice(2);
const s = createServer((q, c) => {
  appendFileSync(istekler, q.method + ' ' + q.url + '\\n');
  if (q.headers['x-api-key'] !== anahtar) { c.writeHead(401).end(); return; }
  if (q.method === 'GET' && q.url === '/api/version') { c.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ kaynakOzeti: ozet, derlemeZamani: 'ORN' })); return; }
  if (q.method === 'POST' && q.url === '/api/kapat') { c.writeHead(200).end('{}', () => { s.close(); process.exit(0); }); return; }
  c.writeHead(404).end();
});
s.listen(Number(port), '127.0.0.1');
`;

async function bosKapi(): Promise<number> {
  return new Promise((coz) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const a = s.address(); const p = typeof a === 'object' && a !== null ? a.port : 0; s.close(() => coz(p)); });
  });
}

// Risk N5: canlıda betiği açan, tetiğin ayrık (konsolsuz) başlattığı node sürecidir; PowerShell onun çocuğu olur. Aynı zincir Windows'ta
// kurulur: ayrık node, ürünün başlatma komutu ve bayrağıyla betiği açar; betik dosya yazarsa zincir çalışıyor demektir.
describe('4148 kabul: tetik zinciri (ayrık node -> PowerShell betiği)', { skip: process.platform !== 'win32' }, () => {
  test('konsolsuz node süreci .ps1 betiğini ürünün açış biçimiyle açınca betik koşar', { timeout: 60_000 }, async () => {
    const kok = mkdtempSync(join(tmpdir(), 'tmiv2-4148-zincir-'));
    try {
      // Ara süreç her biçimi sırayla dener, çocuğun çıkışını bekler (canlıda açılış adımı da doğrulamayı bekler) ve tanıya yazar.
      const tani = join(kok, 'zincir-tani.txt');
      const betik = join(kok, 'zincir.ps1');
      writeFileSync(betik, `param($ad)\r\nAdd-Content -LiteralPath (Join-Path '${kok}' ($ad + '.txt')) -Value 'kostu'\r\nWrite-Output ('kostu ' + $ad)\r\n`);
      const { komut, argumanlar, ayrik } = baslatmaKomutu(betik);
      const bicimler = [
        { ad: 'urun', secenek: { detached: ayrik, stdio: 'ignore', windowsHide: true } },
        { ad: 'miras', secenek: { detached: ayrik, stdio: 'inherit', windowsHide: true } },
        { ad: 'pencereli', secenek: { detached: ayrik, stdio: 'ignore', windowsHide: false } },
      ];
      const ara = [
        "const { spawn } = require('node:child_process'); const { appendFileSync } = require('node:fs');",
        'const [k, a, bicimler, tani] = JSON.parse(process.argv[1]);',
        '(async () => { for (const b of bicimler) { await new Promise((coz) => {',
        '  const c = spawn(k, [...a, b.ad], b.secenek);',
        "  c.once('error', (h) => { appendFileSync(tani, b.ad + ' acilamadi ' + h.message + '\\n'); coz(); });",
        "  c.once('exit', (kod) => { appendFileSync(tani, b.ad + ' cikis ' + String(kod) + '\\n'); coz(); });",
        '}); } })();',
      ].join('\n');
      spawn(process.execPath, ['-e', ara, JSON.stringify([komut, argumanlar, bicimler, tani])], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      const urun = join(kok, 'urun.txt');
      for (let i = 0; i < 300 && !existsSync(join(kok, 'pencereli.txt')) && !(existsSync(tani) && readFileSync(tani, 'utf8').includes('pencereli')); i += 1) {
        await new Promise((c) => setTimeout(c, 100));
      }
      const sonuc = ['urun', 'miras', 'pencereli'].map((ad) => `${ad}: ${existsSync(join(kok, `${ad}.txt`)) ? 'kostu' : 'kosmadi'}`).join(', ');
      assert.equal(existsSync(urun), true, `ayrık node altından ürünün biçimiyle açılan PowerShell betiği koşmadı (${sonuc}; ${existsSync(tani) ? readFileSync(tani, 'utf8') : 'tani yok'})`);
    } finally {
      rmSync(kok, { recursive: true, force: true });
    }
  });
});

describe('4148 kabul: .ps1 betik ve eski özetli yardımcı, TMIV2_ORTAM=gelistirme', () => {
  test('yeni sürüm açılınca yardımcı yenilenir, yeni özet doğrulanır; yalnız sürüm ve kapat ucu çağrılır, anahtar günlüğe girmez', { timeout: 240_000 }, async () => {
    const kok = mkdtempSync(join(tmpdir(), 'tmiv2-4148-'));
    const kurulum = join(kok, 'kurulum');
    const guncelleme = join(kok, 'guncelleme');
    mkdirSync(kurulum);
    mkdirSync(guncelleme);
    const port = await bosKapi();
    const adres = `http://127.0.0.1:${String(port)}`;
    const yardimci = join(kok, 'sahte-yardimci.mjs');
    const istekler = join(kok, 'istekler.txt');
    writeFileSync(yardimci, SAHTE_YARDIMCI);
    writeFileSync(istekler, '');
    // Sahte exe dosyası çalışacak yardımcının özetini taşır; betik göstergedeki exe'yi okuyup o özetle sahte yardımcıyı açar.
    const exe = (ad: string, ozet: string) => {
      const k = join(kurulum, `logo-yardimcisi-${ad}`, 'cikti');
      mkdirSync(k, { recursive: true });
      writeFileSync(join(k, 'logo-yardimcisi.exe'), ozet);
      return join(k, 'logo-yardimcisi.exe');
    };
    writeFileSync(join(kurulum, GOSTERGE_DOSYASI), `${exe('eski', ESKI)}\r\n`);
    const betik = join(kurulum, 'logo-yardimcisi-baslat.ps1');
    // Windows CI'da betiğin ne yaptığı görünsün: her koşu ve hata tani dosyasına yazılır, test düşerse iletiye eklenir.
    const tani = join(kok, 'betik-tani.txt');
    writeFileSync(betik, [
      `Add-Content -LiteralPath '${tani}' -Value 'betik basladi'`,
      '$ErrorActionPreference = \'Stop\'',
      'try {',
      `  $k = '${kurulum}'`,
      `  $e = (Get-Content -LiteralPath (Join-Path $k '${GOSTERGE_DOSYASI}') -TotalCount 1).Trim()`,
      '  $o = (Get-Content -LiteralPath $e -TotalCount 1).Trim()',
      `  Add-Content -LiteralPath '${tani}' -Value ("betik: exe=" + $e + " ozet=" + $o.Substring(0, 8))`,
      `  $p = Start-Process -FilePath '${process.execPath}' -ArgumentList @('${yardimci}', '${String(port)}', $o, '${istekler}', '${ANAHTAR}') -WindowStyle Hidden -PassThru`,
      `  Add-Content -LiteralPath '${tani}' -Value ("betik: yardimci pid=" + $p.Id)`,
      '} catch {',
      `  Add-Content -LiteralPath '${tani}' -Value ("betik hatasi: " + $_)`,
      '  exit 1',
      '}',
      '',
    ].join('\r\n'));
    const komutlar: string[] = [];
    const nodeIleAc = () => {
      const g = readFileSync(join(kurulum, GOSTERGE_DOSYASI), 'utf8').split(/\r?\n/)[0]?.trim() ?? '';
      spawn(process.execPath, [yardimci, String(port), readFileSync(g, 'utf8').trim(), istekler, ANAHTAR], { detached: true, stdio: 'ignore' }).unref();
    };
    // Windows'ta ürünün açış biçimi (ayrık ya da değil) aynen kullanılır; çıktı tanı dosyasına gider.
    const ac: AyrikAcici = (komut, argumanlar, ayrik) => {
      komutlar.push(`${komut} ${argumanlar.join(' ')}`);
      if (process.platform === 'win32') {
        appendFileSync(tani, `komut: ${komut} ${argumanlar.join(' ')} ayrik=${String(ayrik)}\n`);
        const c = spawn(komut, argumanlar, { detached: ayrik, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        const yaz = (b: Buffer) => { appendFileSync(tani, `powershell: ${b.toString()}`); };
        c.stdout.on('data', yaz);
        c.stderr.on('data', yaz);
        c.once('error', (h) => { appendFileSync(tani, `powershell acilamadi: ${h.message}\n`); });
        c.once('close', (kod) => { appendFileSync(tani, `powershell cikis: ${String(kod)}\n`); });
        c.unref();
      }
      else nodeIleAc();
    };
    nodeIleAc();
    const env = { TMIV2_ORTAM: 'gelistirme', TMIV2_LOGO_YARDIMCI_KURULUM: kurulum, TMIV2_LOGO_YARDIMCI_BASLAT: betik, TMIV2_LOGO_KOPRU_ADRESI: adres, TMIV2_LOGO_KOPRU_ANAHTARI: ANAHTAR };
    const adimlar = (ayar: Parameters<typeof yardimciAdimlari>[0], kaynak: string, klasorAdi: string): YardimciGuncellemeAdimlari => ({
      ...yardimciAdimlari(ayar, kaynak, klasorAdi, ac),
      hazirla: async () => exe('yeni', YENI),
    });
    try {
      const temel = yardimciAdimlari({ kurulum, baslat: betik, adres, anahtar: ANAHTAR }, kok, 'x', ac);
      for (let i = 0; i < 50 && (await temel.surumOku()).tur !== 'ozet'; i += 1) await new Promise((c) => setTimeout(c, 100));
      const r = await acilisYenilemesi({
        env, platform: 'win32', surumKlasoru: join(guncelleme, 'surumler', 'abc1234'), surum: 'abc1234', defter: yenilemeDefteri(guncelleme),
        ozet: async () => YENI, yenile: (ozet) => yardimciYenile(env, join(guncelleme, 'surumler', 'abc1234'), 'abc1234', { ozet, platform: 'win32', adimlar }),
        simdi: sabitSaat, bekle: (ms) => new Promise((c) => setTimeout(c, ms)),
      });
      const taniMetni = existsSync(tani) ? readFileSync(tani, 'utf8') : '(tani dosyasi yok: betik hic kosmadi)';
      assert.equal(r.sonuc, 'guncellendi', `${r.ileti}\n${taniMetni}`);
      assert.deepEqual(await temel.surumOku(), { tur: 'ozet', ozet: YENI });
      assert.match(komutlar[0] ?? '', /powershell\.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File .*\.ps1$/);
      const kayit = JSON.parse(readFileSync(join(guncelleme, 'logo-yardimci-yenileme.json'), 'utf8')) as YenilemeKaydi;
      assert.equal(kayit.sonuc, 'yenilendi');
      const yollar = new Set(readFileSync(istekler, 'utf8').split('\n').filter(Boolean));
      assert.deepEqual([...yollar].sort(), ['GET /api/version', 'POST /api/kapat']);
      const gunluk = readFileSync(join(guncelleme, YENILEME_GUNLUGU), 'utf8') + readFileSync(join(guncelleme, 'logo-yardimci-yenileme.json'), 'utf8');
      assert.equal(gunluk.includes(ANAHTAR), false);
    } finally {
      await fetch(`${adres}/api/kapat`, { method: 'POST', headers: { 'X-Api-Key': ANAHTAR } }).catch(() => undefined);
      rmSync(kok, { recursive: true, force: true });
    }
  });
});
