import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { describe, test } from 'node:test';
import {
  GOSTERGE_DOSYASI, baslatmaKomutu, gostergeExeGecerliMi, paketSonrasiYardimci, yardimciAdimlari, yardimciGuncellemeAyariOku, yardimciKlasorAdi, yardimciyiGuncelle, type YardimciGuncellemeAdimlari, type YardimciSurumOkumasi,
} from './logo-yardimcisi-guncelle.ts';

const P = 'a'.repeat(64);
const ESKI = 'b'.repeat(64);
const SURE = { kapanma: 3000, acilma: 3000 };

// Sahte yardımcı: kapı, çalışan özet ve gösterge bellekte; olaylar sırayla kaydedilir. Başlatma betiği göstergedeki exe'yi açar.
const YENI_EXE = 'ORN\\yeni\\cikti\\logo-yardimcisi.exe';
const ESKI_EXE = 'ORN\\eski\\cikti\\logo-yardimcisi.exe';
function sahte(o: {
  ozet?: string | null; ulasilamaz?: boolean; kapanmaz?: boolean; derlenmez?: boolean; yeniOzet?: string; gosterge?: string | null;
  kapiHepDolu?: boolean;
} = {}) {
  const olaylar: string[] = [];
  const eskiOzet = o.ozet === undefined ? ESKI : o.ozet;
  let calisan: string | null | undefined = o.ulasilamaz ? undefined : eskiOzet;
  let gosterge: string | null = o.gosterge === undefined ? ESKI_EXE : o.gosterge;
  const a: YardimciGuncellemeAdimlari = {
    surumOku: async (): Promise<YardimciSurumOkumasi> => (calisan === undefined ? { tur: 'ulasilamadi' } : { tur: 'ozet', ozet: calisan }),
    hazirla: async () => {
      olaylar.push('hazirla');
      if (o.derlenmez) throw new Error('testler.exe çıkış kodu 1');
      return YENI_EXE;
    },
    gostergeOku: async () => gosterge,
    gostergeYaz: async (exe) => { olaylar.push(`gosterge ${exe}`); gosterge = exe; },
    kapat: async () => { olaylar.push('kapat'); if (!o.kapanmaz) calisan = undefined; },
    kapiBosMu: async () => !o.kapiHepDolu && calisan === undefined,
    baslat: () => {
      olaylar.push('baslat');
      if (calisan !== undefined || o.kapiHepDolu) olaylar.push('IKI-YARDIMCI');
      calisan = gosterge === YENI_EXE ? (o.yeniOzet ?? P) : eskiOzet;
    },
    bekle: async () => {},
  };
  return { a, olaylar, calisan: () => calisan, gosterge: () => gosterge };
}

describe('3314 Dilim 2: güncelleyici Logo yardımcısını yeniler', () => {
  test('eski çalışıyorsa: derle, gösterge, kapat, kapı boşalınca aç, özeti doğrula', async () => {
    const { a, olaylar } = sahte();
    const r = await yardimciyiGuncelle(P, a, SURE);
    assert.equal(r.sonuc, 'guncellendi');
    assert.deepEqual(olaylar, ['hazirla', `gosterge ${YENI_EXE}`, 'kapat', 'baslat']);
  });

  test('zaten aynı özetse hiçbir şey yapılmaz', async () => {
    const { a, olaylar } = sahte({ ozet: P });
    assert.equal((await yardimciyiGuncelle(P, a, SURE)).sonuc, 'guncel');
    assert.deepEqual(olaylar, []);
  });

  test('(ret) derleme ya da test geçmezse eskisi kapatılmaz, gösterge yazılmaz', async () => {
    const { a, olaylar } = sahte({ derlenmez: true });
    const r = await yardimciyiGuncelle(P, a, SURE);
    assert.equal(r.sonuc, 'hata');
    assert.match(r.ileti, /eski yardımcı çalışıyor/);
    assert.deepEqual(olaylar, ['hazirla']);
  });

  test('(ret) eskisi kapanmazsa yenisi açılmaz: aynı anda iki yardımcı olmaz', async () => {
    const { a, olaylar } = sahte({ kapanmaz: true });
    const r = await yardimciyiGuncelle(P, a, SURE);
    assert.equal(r.sonuc, 'hata');
    assert.match(r.ileti, /iki yardımcı olmaz/);
    assert.ok(!olaylar.includes('baslat'));
  });

  test('eski exe sürüm bildirmiyorsa (404) da güncellenir; yardımcı çalışmıyorsa kapatmadan açılır', async () => {
    const eski = sahte({ ozet: null });
    assert.equal((await yardimciyiGuncelle(P, eski.a, SURE)).sonuc, 'guncellendi');
    const yok = sahte({ ulasilamaz: true });
    assert.equal((await yardimciyiGuncelle(P, yok.a, SURE)).sonuc, 'guncellendi');
    assert.ok(!yok.olaylar.includes('kapat'));
    assert.ok(!yok.olaylar.includes('IKI-YARDIMCI'));
  });

  test('(ret) yeni yardımcı paketin özetini bildirmezse eskisine dönülür: gösterge geri yazılır, eskisi açılır ve doğrulanır', async () => {
    const s = sahte({ yeniOzet: 'c'.repeat(64) });
    const r = await yardimciyiGuncelle(P, s.a, SURE);
    assert.equal(r.sonuc, 'hata');
    assert.match(r.ileti, /eskisine dönüldü/);
    assert.deepEqual(s.olaylar, ['hazirla', `gosterge ${YENI_EXE}`, 'kapat', 'baslat', `gosterge ${ESKI_EXE}`, 'kapat', 'baslat']);
    assert.equal(s.gosterge(), ESKI_EXE, 'yeniden açılışta da eskisi gelir');
    assert.equal(s.calisan(), ESKI, 'eski özet çalışıyor');
    assert.equal((await yardimciyiGuncelle(null, sahte().a, SURE)).sonuc, 'atlandi');
  });

  test('(ret) ilk geçişte gösterge yoksa dönülecek exe yoktur; bu ayrı iletiyle söylenir', async () => {
    const s = sahte({ yeniOzet: 'c'.repeat(64), gosterge: null });
    const r = await yardimciyiGuncelle(P, s.a, SURE);
    assert.equal(r.sonuc, 'hata');
    assert.match(r.ileti, /gösterge dosyası önceden yoktu/);
    assert.ok(!r.ileti.includes('eskisine dönüldü'));
    assert.equal(s.olaylar.filter((x) => x === 'baslat').length, 1, 'ikinci kez başlatılmaz');
  });

  test('(ret) T3: kapı dolu ama sürüm okunamıyorsa yenisi başlatılmaz (iki yardımcı olmaz)', async () => {
    const s = sahte({ ulasilamaz: true, kapiHepDolu: true });
    const r = await yardimciyiGuncelle(P, s.a, SURE);
    assert.equal(r.sonuc, 'hata');
    assert.match(r.ileti, /Yardımcı kapısı dolu ama sürüm okunamadı/);
    assert.ok(!s.olaylar.includes('baslat'));
    assert.ok(!s.olaylar.includes('kapat'), 'sürümü bilinmeyen sürece kapat gönderilmez');
  });

  test('ayar: kurulum yoksa kapalı; eksik değişken adıyla söylenir, değeri söylenmez', async () => {
    assert.equal(yardimciGuncellemeAyariOku({}), null);
    const tam = { TMIV2_LOGO_YARDIMCI_KURULUM: '/orn/kurulum', TMIV2_LOGO_YARDIMCI_BASLAT: '/orn/kurulum/baslat.cmd', TMIV2_LOGO_KOPRU_ADRESI: 'http://127.0.0.1:4195/', TMIV2_LOGO_KOPRU_ANAHTARI: 'gizli-anahtar-0123456' };
    assert.deepEqual(yardimciGuncellemeAyariOku(tam), { kurulum: '/orn/kurulum', baslat: '/orn/kurulum/baslat.cmd', adres: 'http://127.0.0.1:4195', anahtar: 'gizli-anahtar-0123456' });
    const eksik = yardimciGuncellemeAyariOku({ ...tam, TMIV2_LOGO_YARDIMCI_BASLAT: '' });
    assert.ok(eksik !== null && 'hata' in eksik && /TMIV2_LOGO_YARDIMCI_BASLAT/.test(eksik.hata));
    const anahtarsiz = yardimciGuncellemeAyariOku({ ...tam, TMIV2_LOGO_KOPRU_ANAHTARI: '' });
    assert.ok(anahtarsiz !== null && 'hata' in anahtarsiz && !anahtarsiz.hata.includes('gizli'));
    const disAdres = yardimciGuncellemeAyariOku({ ...tam, TMIV2_LOGO_KOPRU_ADRESI: 'http://10.0.0.5:4195' });
    assert.ok(disAdres !== null && 'hata' in disAdres && /127\.0\.0\.1/.test(disAdres.hata), 'anahtar başka adrese gönderilmez');
    assert.equal((await paketSonrasiYardimci({}, '/orn', '2099.01.01-1')).sonuc, 'atlandi');
  });

  test('4111: .ps1 betiği PowerShell -File ile, .cmd ve .bat cmd ile açılır; başka uzantı ayar hatasıdır', () => {
    const ps = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
    assert.deepEqual(baslatmaKomutu('D:\\ORN\\logo-yardimcisi-baslat.PS1', ps), {
      komut: ps, argumanlar: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 'D:\\ORN\\logo-yardimcisi-baslat.PS1'], ayrik: false,
    });
    assert.deepEqual(baslatmaKomutu('D:\\ORN\\baslat.cmd', ps), { komut: 'cmd.exe', argumanlar: ['/d', '/c', 'D:\\ORN\\baslat.cmd'], ayrik: true });
    assert.deepEqual(baslatmaKomutu('D:\\ORN\\baslat.bat', ps), { komut: 'cmd.exe', argumanlar: ['/d', '/c', 'D:\\ORN\\baslat.bat'], ayrik: true });
    const tam = { TMIV2_LOGO_YARDIMCI_KURULUM: '/orn/kurulum', TMIV2_LOGO_KOPRU_ADRESI: 'http://127.0.0.1:4195', TMIV2_LOGO_KOPRU_ANAHTARI: 'orn-anahtar' };
    for (const betik of ['/orn/kurulum/baslat.ps1', '/orn/kurulum/BASLAT.PS1', '/orn/kurulum/baslat.bat', '/orn/kurulum/Baslat.Cmd']) {
      const r = yardimciGuncellemeAyariOku({ ...tam, TMIV2_LOGO_YARDIMCI_BASLAT: betik });
      assert.ok(r !== null && !('hata' in r), `${betik} kabul edilir`);
    }
    const exe = yardimciGuncellemeAyariOku({ ...tam, TMIV2_LOGO_YARDIMCI_BASLAT: '/orn/kurulum/logo-yardimcisi.exe' });
    assert.ok(exe !== null && 'hata' in exe && /\.cmd, \.bat ya da \.ps1/.test(exe.hata));
  });

  test('4111/4148: güncelleyicinin başlatma adımı .ps1 ayarında PowerShell -File ile ayrık olmadan (konsolsuz PowerShell betiği koşmaz), .cmd ayarında cmd ile ayrık açar', () => {
    const acilan: { komut: string; argumanlar: readonly string[]; ayrik: boolean }[] = [];
    const ac = (komut: string, argumanlar: readonly string[], ayrik: boolean): void => { acilan.push({ komut, argumanlar, ayrik }); };
    const ayar = { kurulum: '/orn/kurulum', baslat: '/orn/kurulum/logo-yardimcisi-baslat.ps1', adres: 'http://127.0.0.1:4195', anahtar: 'orn-anahtar' };
    yardimciAdimlari(ayar, '/orn/kaynak', 'orn', ac).baslat();
    yardimciAdimlari({ ...ayar, baslat: '/orn/kurulum/baslat.cmd' }, '/orn/kaynak', 'orn', ac).baslat();
    assert.equal(acilan.length, 2);
    assert.match(acilan[0]?.komut ?? '', /WindowsPowerShell[\\/]v1\.0[\\/]powershell\.exe$/);
    assert.deepEqual(acilan[0]?.argumanlar, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', '/orn/kurulum/logo-yardimcisi-baslat.ps1']);
    assert.equal(acilan[0]?.ayrik, false);
    assert.deepEqual(acilan[1], { komut: 'cmd.exe', argumanlar: ['/d', '/c', '/orn/kurulum/baslat.cmd'], ayrik: true });
  });

  test('(ret) Risk N2: hedef klasör göstergedeki çalışan klasörse hazırlık silmeden hata verir', async () => {
    const kurulum = mkdtempSync(join(tmpdir(), 'orn-yardimci-'));
    try {
      const ad = yardimciKlasorAdi('2099.01.01-1', P);
      const calisanKlasor = join(kurulum, ad);
      mkdirSync(join(calisanKlasor, 'cikti'), { recursive: true });
      writeFileSync(join(calisanKlasor, 'cikti', 'logo-yardimcisi.exe'), 'x');
      writeFileSync(join(kurulum, GOSTERGE_DOSYASI), `${join(calisanKlasor, 'cikti', 'logo-yardimcisi.exe')}\r\n`);
      const ayar = { kurulum, baslat: join(kurulum, 'baslat.cmd'), adres: 'http://127.0.0.1:4195', anahtar: 'orn-anahtar' };
      const adimlar = yardimciAdimlari(ayar, join(kurulum, 'yok-kaynak'), ad);
      await assert.rejects(adimlar.hazirla(), /çalışan yardımcının klasörü/);
      assert.ok(existsSync(join(calisanKlasor, 'cikti', 'logo-yardimcisi.exe')), 'çalışan exe silinmedi');
      assert.equal(await adimlar.gostergeOku(), join(calisanKlasor, 'cikti', 'logo-yardimcisi.exe'));
    } finally {
      rmSync(kurulum, { recursive: true, force: true });
    }
  });

  test('4126: gösterge yalnız <kurulum>\\logo-yardimcisi-<ad>\\cikti\\logo-yardimcisi.exe kabul eder (Windows yolları)', () => {
    const k = 'D:\\ORN';
    const g = (exe: string) => gostergeExeGecerliMi(k, exe, win32);
    assert.equal(g('D:\\ORN\\logo-yardimcisi-2099.01.01-1-aaaaaaaa\\cikti\\logo-yardimcisi.exe'), true);
    assert.equal(g('d:\\orn\\LOGO-YARDIMCISI-x\\CIKTI\\Logo-Yardimcisi.EXE'), true, 'Windows büyük-küçük harf ayırmaz');
    assert.equal(g('D:\\ORN\\.\\logo-yardimcisi-x\\cikti\\logo-yardimcisi.exe'), false, 'normalleşmemiş yol');
    assert.equal(g('D:\\ORN\\logo-yardimcisi-x\\baska\\logo-yardimcisi.exe'), false, 'ara klasör cikti olmalı');
    assert.equal(g('D:\\ORN\\logo-yardimcisi-x\\cikti\\logo-yardimcisi.exe\\ek.exe'), false, 'exe altında yol yok');
    assert.equal(g('C:\\Windows\\System32\\cmd.exe'), false, 'kurulum dışı');
    assert.equal(g('D:\\ORN\\logo-yardimcisi-x\\..\\..\\baska\\cikti\\logo-yardimcisi.exe'), false, '.. ile kaçış');
    assert.equal(g('D:\\ORN\\baska\\cikti\\logo-yardimcisi.exe'), false, 'klasör adı logo-yardimcisi- ile başlamalı');
    assert.equal(g('D:\\ORN\\logo-yardimcisi-x\\cikti\\baska.exe'), false, 'exe adı sabit');
    assert.equal(g('D:\\ORN\\logo-yardimcisi-x\\ara\\cikti\\logo-yardimcisi.exe'), false, 'fazla klasör');
    assert.equal(g('D:\\ORN\\logo-yardimcisi-x\\logo-yardimcisi.exe'), false, 'cikti klasörü zorunlu');
    assert.equal(g('logo-yardimcisi-x\\cikti\\logo-yardimcisi.exe'), false, 'göreli yol');
    assert.equal(g('\\\\ORN-PAYLASIM\\ORN\\logo-yardimcisi-x\\cikti\\logo-yardimcisi.exe'), false, 'ağ yolu');
    assert.equal(g('D:\\ORN\\logo-yardimcisi-x y\\cikti\\logo-yardimcisi.exe'), false, 'klasör adında boşluk yok');
    assert.equal(gostergeExeGecerliMi('/orn', '/orn/logo-yardimcisi-x/cikti/logo-yardimcisi.exe', posix), true);
  });

  test('(ret) 4126: güncelleyici desen dışı göstergeyi okumaz ve yazmaz', async () => {
    const kurulum = mkdtempSync(join(tmpdir(), 'orn-yardimci-'));
    try {
      const ayar = { kurulum, baslat: join(kurulum, 'baslat.cmd'), adres: 'http://127.0.0.1:4195', anahtar: 'orn-anahtar' };
      const adimlar = yardimciAdimlari(ayar, join(kurulum, 'yok-kaynak'), 'logo-yardimcisi-orn');
      const disari = join(tmpdir(), 'orn-baska', 'program.exe');
      writeFileSync(join(kurulum, GOSTERGE_DOSYASI), `${disari}\r\n`);
      assert.equal(await adimlar.gostergeOku(), null, 'eskisine dönüşte geri yazılmaz');
      await assert.rejects(adimlar.gostergeYaz(disari), /yalnız .* altındaki yardımcı exe/);
      const icerde = join(kurulum, 'logo-yardimcisi-orn', 'cikti', 'logo-yardimcisi.exe');
      await adimlar.gostergeYaz(icerde);
      assert.equal(await adimlar.gostergeOku(), icerde);
    } finally {
      rmSync(kurulum, { recursive: true, force: true });
    }
  });

  test('klasör adı sürüm ve özetten; yol karakteri taşımaz', () => {
    assert.equal(yardimciKlasorAdi('2099.01.01-1', P), 'logo-yardimcisi-2099.01.01-1-aaaaaaaa');
    assert.equal(yardimciKlasorAdi('a/b\\c', P), 'logo-yardimcisi-a-b-c-aaaaaaaa');
  });
});
