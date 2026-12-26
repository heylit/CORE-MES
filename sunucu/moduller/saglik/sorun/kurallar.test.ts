import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import pg from 'pg';
import { mesgul, veritabaniYok } from '#cekirdek/hata.ts';
import { takilmaSuphesi } from '#cekirdek/istek-izleme.ts';
import { SORUN_DURUMLARI, SORUN_EYLEMLERI } from '#paylasilan/sorun-degerleri.ts';
import type { SorunDurumu, SorunEylemi } from '#paylasilan/sorun-degerleri.ts';
import {
  SORUN_ISI, calisanSurumdenMi, commitListesiCoz, duzeltmeVarMi, ekranGorulmesi, eylemSonucu, gecerliEylemler, gorulunceDegisim, iletiKalibi, iletiTemizle, isGorulmesi, kapanmaGorulmesi,
  sunucuGorulmesi, takilmaGorulmesi, yiginIslevleri, yiginTemizle, yokEsigi,
} from './kurallar.ts';
import type { CalisanSurum, SorunDurumBilgisi } from './kurallar.ts';

const AN = new Date('2026-12-25T09:00:00Z');
const ESKI = 'a'.repeat(40);
const YENI = 'b'.repeat(40);

// İki gerçek Vite 6.4.6 derlemesinin (vite.config.ts'teki keepNames ile) Chromium'daki yığınları; B'de araya ilgisiz kod girdi.
// Derleyici sürümü değişince yenilenir.
const ILETI = "TypeError: Cannot read properties of null (reading 'toplam')";
const yigin = (parca: string, giris: string, satirlar: readonly [string, number][]): string =>
  [ILETI, ...satirlar.map(([ad, s]) => `    at ${ad} (http://localhost:4999/assets/${parca}.js:1:${String(s)})`), `    at http://localhost:4999/assets/${giris}.js:1:2286`].join('\n');
const DERLEME_A = {
  emir: yigin('b-CSVUnVmx', 'index-MObwrlXl', [['toplamOku', 95], ['emirSatiri', 142], ['satir', 198], ['emirToplami', 211]]),
  teklif: yigin('b-CSVUnVmx', 'index-MObwrlXl', [['teklifToplami', 240]]),
};
const DERLEME_B = {
  emir: yigin('b-DFZAefOe', 'index-DMmyYH_H', [['toplamOku', 308], ['emirSatiri', 355], ['satir', 411], ['emirToplami', 424]]),
  teklif: yigin('b-DFZAefOe', 'index-DMmyYH_H', [['teklifToplami', 453]]),
};

const ekran = (g: Partial<{ sayfa: string; hata: string; yigin: string | null; surum: string | null; commit: string | null }> = {}) =>
  ekranGorulmesi({ sayfa: '/uretim-emirleri', hata: ILETI, yigin: DERLEME_A.emir, surum: '1', commit: ESKI, ...g }, 7, AN);

describe('parmak izi', () => {
  test('K1: aynı hata iki gerçek derlemeden tek sorundur', () => {
    assert.equal(ekran().parmakIzi, ekran({ yigin: DERLEME_B.emir, commit: YENI }).parmakIzi);
  });

  test('K2: aynı ileti iki ayrı işlevden iki sorundur', () => {
    assert.notEqual(ekran().parmakIzi, ekran({ yigin: DERLEME_A.teklif }).parmakIzi);
    assert.notEqual(ekran({ yigin: DERLEME_B.emir }).parmakIzi, ekran({ yigin: DERLEME_B.teklif }).parmakIzi);
  });

  test('T6: iletideki numara ve tırnak içi sorunu bölmez; başka ekran böler', () => {
    const iz = (hata: string, sayfa = '/uretim-emirleri') => ekran({ hata, sayfa }).parmakIzi;
    assert.equal(iz('Error: Emir 4123 bulunamadı'), iz('Error: Emir 4124 bulunamadı'));
    assert.equal(iz('Error: "ORN-1" yok'), iz('Error: "ORN-2" yok'));
    assert.notEqual(iz('Error: Emir 4123 bulunamadı'), iz('Error: Lot 4123 bulunamadı'));
    assert.notEqual(iz('Error: x'), iz('Error: x', '/siparisler'));
    assert.equal(iletiKalibi("can't read 12,50 of 'a b'"), "can't read # of ?");
  });

  test('yığın Chrome, Firefox ve Safari biçiminde okunur; adsız işlev, paket kodu ve tarayıcı eklentisi atlanır', () => {
    const chrome = 'X\n    at async Nesne.islev [as onClick] (http://s/a.js:1:2)\n    at new Sinif (http://s/a.js:1:2)\n    at <anonymous> (http://s/a.js:1:1)\n    at paket (/k/node_modules/p/i.js:1:1)\n    at ek (chrome-extension://x/y.js:1:1)\n    at son (http://s/a.js:1:9)\n    at dorduncu (http://s/a.js:1:9)';
    assert.deepEqual(yiginIslevleri(chrome), ['islev', 'Sinif', 'son']);
    assert.deepEqual(yiginIslevleri('toplamOku@http://s/a.js:1:95\nemirSatiri@http://s/a.js:1:142\n@http://s/a.js:1:1'), ['toplamOku', 'emirSatiri']);
    assert.deepEqual(yiginIslevleri(null), []);
  });

  test('T5: güncellemeden sonra eski sekmenin parça hatası ekrandan ve dosyadan bağımsız tek sorundur', () => {
    const a = ekran({ hata: 'TypeError: Failed to fetch dynamically imported module: http://s/assets/Liste-AbCd.js', yigin: null });
    const b = ekran({ hata: 'TypeError: error loading dynamically imported module: http://s/assets/Kart-XyZ1.js', yigin: null, sayfa: '/siparisler' });
    assert.equal(a.parmakIzi, b.parmakIzi);
    assert.deepEqual([a.neden, a.sayfa], ['eski-sekme', null]);
  });
});

describe('görülmenin metni', () => {
  test('K22: adresteki kimlik kalıba döner, bilinmeyen yol ve içindeki ad yazılmaz', () => {
    assert.equal(ekran({ sayfa: '/malzemeler/kart/ORN-GIZLI?ara=x' }).sayfa, '/malzemeler/kart/:kimlik');
    const b = ekran({ sayfa: '/Ornek-Kisi/dosya' });
    assert.ok(!JSON.stringify(b).includes('Ornek-Kisi'), JSON.stringify(b));
    assert.match(b.baslik, /^Bilinmeyen ekranda hata/);
  });

  test('tanınan hata adıyla, tanınmayan "beklenmeyen hata" diye yazılır', () => {
    assert.deepEqual([ekran().neden, ekran().baslik.endsWith('hata: boş değer okundu')], ['bos-deger', true]);
    const t = ekran({ hata: 'Error: garip bir şey' });
    assert.deepEqual([t.neden, t.baslik.endsWith('hata: beklenmeyen hata')], ['beklenmeyen', true]);
  });

  test('yığında sunucu adresi ve klasör yolu kalmaz, dosyanın depo içindeki yeri kalır', () => {
    assert.equal(yiginTemizle('at a (http://10.0.0.5:4101/assets/a.js:1:2)'), 'at a (assets/a.js:1:2)');
    assert.equal(yiginTemizle('at b (file:///C:/ORNEK/kisi/sunucu/ana.ts:1:2)'), 'at b (sunucu/ana.ts:1:2)');
    assert.equal(yiginTemizle('at b (C:\\ORNEK Kisi\\sunucu\\ana.ts:1:2)'), 'at b (sunucu\\ana.ts:1:2)');
    assert.equal(yiginTemizle('at b (/home/kisi/depo/sunucu/moduller/x/uclar.ts:1:2)'), 'at b (sunucu/moduller/x/uclar.ts:1:2)');
  });

  test('K3: takılma 1 saniyeden başlar, tek uç bulunduysa ona bağlanır; planlı kapanış sorun değildir, plansızı nedeniyle tek sorundur', () => {
    const t = (takilmaMs: number, suphe: { yontem: string; kalip: string } | null) => takilmaGorulmesi({ an: AN.getTime(), takilmaMs, suphe });
    assert.equal(t(999, null), null);
    assert.equal(t(1000, null)?.baslik, 'Sunucu takıldı');
    const uc = t(38_040, { yontem: 'POST', kalip: '/plan/hesapla' });
    assert.deepEqual([uc?.tur, uc?.uc], ['takilma', 'POST /plan/hesapla']);
    assert.match(uc?.ileti ?? '', /38 saniye/);
    const k = (neden: Parameters<typeof kapanmaGorulmesi>[0]['neden'], iz: string | null = null) => kapanmaGorulmesi({ neden, an: AN, kapaliSn: 12, yigin: iz });
    assert.equal(k('guncelleme'), null);
    assert.equal(k('ekrandan-yeniden-baslatma'), null);
    assert.equal(k('bellek-tasmasi')?.parmakIzi, k('bellek-tasmasi')?.parmakIzi);
    assert.notEqual(k('yakalanmamis-hata', 'X\n at a (/k/sunucu/a.ts:1:1)')?.parmakIzi, k('yakalanmamis-hata', 'X\n at b (/k/sunucu/a.ts:1:1)')?.parmakIzi);
  });

  test('sunucu hatası: uç kalıbıyla ayrılır; meşgul, veritabanı yok ve disk dolu bütün uçlarda tek sorundur', () => {
    const s = (hata: unknown, uc = '/a/:id') => sunucuGorulmesi({ hata, yontem: 'GET', uc, kisiId: 7, istekKodu: 'k1' }, AN);
    assert.notEqual(s(new Error('x')).parmakIzi, s(new Error('x'), '/b').parmakIzi);
    assert.equal(s(mesgul()).parmakIzi, s(mesgul(), '/b').parmakIzi);
    assert.deepEqual([s(mesgul()).baslik, s(mesgul()).uc], ['Sunucu meşgul', null]);
    const yok = Object.assign(new pg.DatabaseError('terminating connection', 1, 'error'), { code: '57P01' });
    assert.deepEqual([s(yok).neden, s(veritabaniYok()).neden], ['vt-yok', 'vt-yok']);
    const baska = Object.assign(new Error('connect ECONNREFUSED 10.1.2.3:19000'), { code: 'ECONNREFUSED' });
    const is = isGorulmesi({ ad: 'smartes-okuma-kalite', hata: baska }, AN);
    assert.deepEqual([is?.tur, is?.neden, s(baska).neden], ['is', 'is-dustu', 'beklenmeyen'], 'başka hizmetin ağ hatası veritabanı kesintisi sayılmaz');
    assert.equal(isGorulmesi({ ad: 'logo-esitle', hata: yok }, AN)?.parmakIzi, s(yok).parmakIzi, 'veritabanı yokken düşen iş ayrı sorun açmaz');
    assert.equal(s('düz metin').ileti, 'Hata: Hata nesnesi olmayan bir değer fırlatıldı');
  });

  test('ileti ve yığın: adres, sorgu ve yoldaki kimlik girmez; kod yeri ve düz söz kalır', () => {
    const beklenen: Record<string, string> = {
      'connect ECONNREFUSED 10.1.2.3:19000': 'connect ECONNREFUSED [adres]',
      'connect ECONNREFUSED ::1:5432': 'connect ECONNREFUSED [adres]',
      'getaddrinfo ENOTFOUND smartes.ornek.local': 'getaddrinfo ENOTFOUND [adres]',
      'http://10.0.0.5/siparisler/123': '/siparisler/:id',
      'http://10.1.2.3:8080/a?b=ORN': '/a',
      'http://10.1.2.3?b=ORN': '[adres]',
      'GET /siparisler/123?ara=ORN 500': 'GET /siparisler/:id 500',
      '/a/3f2504e0-4f89-41d3-9a0c-0305e82c3301/b': '/a/:id/b',
      'sunucu 192.168.1.20 yok': 'sunucu [adres] yok',
      'fe80::1ff:fe23:4567:890a yok': '[adres] yok',
      'a@b.example yok': '[adres] yok',
      'Failed to connect to SRV01:1433': 'Failed to connect to [adres]',
      'ornek.firma.local:1433 yanıt vermedi': '[adres] yanıt vermedi',
      'ENOENT C:\\Users\\Ad\\x.json': 'ENOENT [klasör]',
      'EPERM \\\\SRV\\ortak\\x.pdf': 'EPERM [klasör]',
      "ENOENT: open '/home/ad/x.json'": "ENOENT: open '[klasör]'",
      'a::b::c kurallar.ts:120': 'a::b::c kurallar.ts:120',
      'TypeError: x is not a function (12:30:45)': 'TypeError: x is not a function (12:30:45)',
      'sürüm 2026.12.25-1, 3/4 oldu mu?': 'sürüm 2026.12.25-1, 3/4 oldu mu?',
    };
    for (const [ham, temiz] of Object.entries(beklenen)) {
      assert.equal(iletiTemizle(ham), temiz);
      assert.equal(yiginTemizle(ham), temiz);
      const kayitlar = [ekranGorulmesi({ sayfa: '/siparisler', hata: ham, yigin: ham, surum: null }, 7, AN), sunucuGorulmesi({ hata: new Error(ham), yontem: 'GET', uc: '/x', kisiId: 7, istekKodu: null }, AN), isGorulmesi({ ad: 'is', hata: new Error(ham) }, AN)];
      for (const g of kayitlar) assert.ok(g?.ileti?.includes(temiz) && (g.yigin ?? '').includes(temiz) && (ham === temiz || !JSON.stringify(g).includes(ham)), JSON.stringify(g));
    }
    assert.equal(yiginTemizle('at a (http://10.0.0.5:4101/assets/a.js?v=1:1:2)\n at b (file:///C:/k/sunucu/moduller/a.ts:12:3)'), 'at a (assets/a.js:1:2)\n at b (sunucu/moduller/a.ts:12:3)');
  });

  test('kimliği farklı aynı ileti tek kalıptır; çok uzun ileti önce kesilir, kesilen yerde yarım adres kalmaz', () => {
    const kalip = (k: string) => iletiKalibi(`Sipariş ${k} yok`);
    assert.equal(kalip('3fa85f64-5717-4562-b3fc-2c963f66afa6'), kalip('3f2504e0-4f89-41d3-9a0c-0305e82c3301'));
    assert.equal(iletiKalibi('a'.repeat(50_000)).length, 2000);
    const uzun = `http://10.0.0.5/a?${'x'.repeat(1175)} 10.111.112.113 son`;
    assert.ok(uzun.indexOf('10.111') < 1200 && uzun.indexOf('.113') >= 1200, 'deneme metni adresin ortasından kesilmeli');
    assert.equal(iletiTemizle(uzun), '/a ');
  });

  test('K19: veritabanı hatasının ayrıntı alanındaki değer alınmaz, kısıt adı alınır', () => {
    const h = Object.assign(new pg.DatabaseError('duplicate key value violates unique constraint', 100, 'error'), {
      code: '23505', constraint: 'kart_no_tekil', detail: 'Key (no)=(GIZLI-DEGER) already exists.', where: 'GIZLI-DEGER',
    });
    const g = JSON.stringify(sunucuGorulmesi({ hata: h, yontem: 'POST', uc: '/x', kisiId: null, istekKodu: null }, AN));
    assert.ok(!g.includes('GIZLI-DEGER'), g);
    assert.ok(g.includes('kart_no_tekil'), g);
  });

  test('düşen iş kendi türüyle; sorunu yazan işin kendi hatası sorun açmaz', () => {
    const i = isGorulmesi({ ad: 'saglik-metrik', hata: new Error('x 1') }, AN);
    assert.deepEqual([i?.tur, i?.uc], ['is', 'saglik-metrik']);
    assert.equal(i?.parmakIzi, isGorulmesi({ ad: 'saglik-metrik', hata: new Error('x 2') }, AN)?.parmakIzi);
    assert.equal(isGorulmesi({ ad: SORUN_ISI, hata: new Error('x') }, AN), null);
  });
});

describe('takılmanın ucu', () => {
  const a = (kalip: string | null, sureMs: number) => ({ yontem: 'GET', kalip, sureMs });
  test('takılma kadar süren tek biten istek suçludur; o sırada bekleyip hemen biten sayılmaz', () => {
    assert.deepEqual(takilmaSuphesi(2000, [a('/agir', 2100), a('/kisa', 5)], [a('/uzun', 9000)]), { yontem: 'GET', kalip: '/agir' });
  });
  test('biten yoksa tek süren; iki aday varsa ya da uç bilinmiyorsa söylenmez', () => {
    assert.deepEqual(takilmaSuphesi(2000, [], [a('/uzun', 9000)]), { yontem: 'GET', kalip: '/uzun' });
    assert.equal(takilmaSuphesi(2000, [a('/x', 2100), a('/y', 2100)], []), null);
    assert.equal(takilmaSuphesi(2000, [], [a('/x', 2100), a('/y', 2100)]), null);
    assert.equal(takilmaSuphesi(2000, [a(null, 2100)], []), null);
    assert.equal(takilmaSuphesi(2000, [], []), null);
  });
});

// ---- Durum akışı ----
const surum = (ek: Partial<CalisanSurum> = {}): CalisanSurum => ({ commit: YENI, yayin: '2026.12.25-1', commitler: new Set([ESKI, YENI]), ilkAcilis: new Date('2026-12-24T00:00:00Z'), ...ek });
const sorun = (ek: Partial<SorunDurumBilgisi> = {}): SorunDurumBilgisi => ({
  durum: 'izleniyor', surumSorusu: false, duzeltmeAn: new Date('2026-12-23T00:00:00Z'), duzeltmeCommit: null, izlenenGun: 0, yokEsik: null, yokGun: null, yokTaban: null, ...ek,
});
const gor = (calisanMi: boolean, bugunkuKez = 1) => ({ calisanMi, bugun: '2026-12-25', bugunkuKez });

describe('durum akışı', () => {
  test('T4: hatayı üreten derleme çalışan sürümle karşılaştırılır; sürümü bilinmeyen ve eski sekme sayılmaz', () => {
    const d = (derleme: Parameters<typeof calisanSurumdenMi>[0]['derleme'], c = surum(), an = AN) => calisanSurumdenMi({ derleme, an }, c);
    assert.equal(d('calisan'), true);
    assert.equal(d({ commit: YENI, ad: null }), true);
    assert.equal(d({ commit: ESKI, ad: null }), false);
    assert.equal(d({ commit: null, ad: '1' }), false);
    assert.equal(d('kapanan'), true);
    assert.equal(d('kapanan', surum(), new Date('2026-12-23T23:59:00Z')), false, 'yeni sürüm ilk kez açılmadan önceki kapanış eski sürümündür');
    assert.equal(d('calisan', surum({ commit: null })), false);
  });

  test('düzeltme bu sürümde mi: commit yazıldıysa pakete, yazılmadıysa ilk açılışa bakılır', () => {
    const s = (ek: Partial<SorunDurumBilgisi>, c = surum()) => duzeltmeVarMi(sorun(ek), c);
    assert.equal(s({ duzeltmeCommit: ESKI.slice(0, 7) }), 'var');
    assert.equal(s({ duzeltmeCommit: 'c'.repeat(7) }), 'yok');
    assert.equal(s({ duzeltmeCommit: ESKI.slice(0, 7) }, surum({ commitler: null })), 'bilinmiyor');
    assert.equal(s({ duzeltmeCommit: YENI.slice(0, 7) }, surum({ commitler: null })), 'var');
    assert.equal(s({}), 'olabilir');
    assert.equal(s({ duzeltmeAn: new Date('2026-12-24T12:00:00Z') }), 'yok');
    assert.equal(s({}, surum({ commit: null, ilkAcilis: null })), 'bilinmiyor');
  });

  test('K4, T1: düzeltmeyi içeren sürümde görülen geri gelir; içermeyen, eski ve bilinmeyen sürümde durum değişmez', () => {
    const cm = { duzeltmeCommit: YENI.slice(0, 9) };
    assert.equal(gorulunceDegisim(sorun(cm), gor(true), surum())?.durum, 'geri');
    assert.equal(gorulunceDegisim(sorun({ ...cm, durum: 'cozuldu' }), gor(true), surum())?.durum, 'geri', 'T3');
    assert.equal(gorulunceDegisim(sorun(cm), gor(false), surum()), null);
    assert.equal(gorulunceDegisim(sorun({ durum: 'kurulum', duzeltmeCommit: 'c'.repeat(7) }), gor(true), surum()), null);
    assert.equal(gorulunceDegisim(sorun(cm), gor(true), surum({ commit: ESKI, commitler: new Set([ESKI]) })), null, 'T2: eski sürüme dönülmüş');
    assert.equal(gorulunceDegisim(sorun(), gor(true), surum({ commit: null })), null);
  });

  test('commit yazılmadıysa "geri geldi" denmez, bir kez sorulur', () => {
    assert.deepEqual(gorulunceDegisim(sorun(), gor(true), surum()), { durum: 'izleniyor', surumSorusu: true, izlemeBaslar: true });
    assert.equal(gorulunceDegisim(sorun({ surumSorusu: true }), gor(true), surum()), null);
  });

  test('yok sayılan: o güne kadarki sayı düşülür, eşiğe ulaşınca yeniden açılır', () => {
    const y = sorun({ durum: 'yok', yokEsik: 20, yokGun: '2026-12-25', yokTaban: 5 });
    assert.equal(gorulunceDegisim(y, gor(false, 24), surum()), null);
    assert.equal(gorulunceDegisim(y, gor(false, 25), surum())?.durum, 'yeni');
    assert.equal(gorulunceDegisim({ ...y, yokGun: '2026-12-24' }, gor(false, 20), surum())?.durum, 'yeni');
    assert.deepEqual([yokEsigi(0), yokEsigi(14), yokEsigi(15), yokEsigi(700)], [20, 20, 22, 1000]);
  });

  test('T9: yedi durum, her düğme', () => {
    const izinli: Record<SorunDurumu, SorunEylemi[]> = {
      yeni: ['bak', 'duzeltildi', 'yok-say'],
      geri: ['bak', 'duzeltildi', 'yok-say'],
      bakiliyor: ['duzeltildi', 'yok-say'],
      kurulum: ['yeniden-ac'],
      izleniyor: ['yeniden-ac'],
      cozuldu: ['yeniden-ac'],
      yok: ['yeniden-ac'],
    };
    for (const durum of SORUN_DURUMLARI) {
      const s = sorun({ durum });
      assert.deepEqual(gecerliEylemler(s), izinli[durum], durum);
      for (const e of SORUN_EYLEMLERI) assert.equal(eylemSonucu(s, e, surum(), AN, null) !== null, izinli[durum].includes(e), `${durum} ${e}`);
    }
    assert.ok(!gecerliEylemler(sorun({ izlenenGun: 6 })).includes('coz'));
    assert.ok(gecerliEylemler(sorun({ izlenenGun: 7 })).includes('coz'));
    const soru = sorun({ surumSorusu: true, izlenenGun: 9 });
    assert.deepEqual(gecerliEylemler(soru), ['yeniden-ac', 'surum-evet', 'surum-hayir']);
    assert.equal(eylemSonucu(soru, 'surum-evet', surum(), AN, null)?.durum, 'geri');
    assert.deepEqual(eylemSonucu(soru, 'surum-hayir', surum(), AN, null), { durum: 'kurulum', surumSorusu: false, duzeltmeYenilenir: true });
  });

  test('"düzeltildi" denen commit zaten çalışıyorsa kurulum beklenmez', () => {
    const s = sorun({ durum: 'yeni' });
    assert.equal(eylemSonucu(s, 'duzeltildi', surum(), AN, ESKI.slice(0, 7))?.durum, 'izleniyor');
    assert.equal(eylemSonucu(s, 'duzeltildi', surum(), AN, 'c'.repeat(7))?.durum, 'kurulum');
    assert.equal(eylemSonucu(s, 'duzeltildi', surum(), AN, null)?.durum, 'kurulum');
  });

  test('commit listesi: bozuk satır listeyi bilinmiyor yapar', () => {
    assert.deepEqual(commitListesiCoz(`${ESKI}\r\n${YENI}\n`), new Set([ESKI, YENI]));
    assert.equal(commitListesiCoz(`${ESKI}\nbozuk\n`), null);
    assert.equal(commitListesiCoz(''), null);
  });
});
