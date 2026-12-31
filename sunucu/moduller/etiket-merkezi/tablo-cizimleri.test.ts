import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Sablon } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { KUNYE_CIZIMLERI } from './kunye-cizimi.ts';
import { metinGenisligi, SATIR_BASI, sablonHatalari, yerlesim, type AlanDegerleri } from './kurallar.ts';
import { HAZIR_SABLONLAR, ORNEK_DEGERLER } from './sablonlar.ts';
import { yerKisalt } from './kunye-kurallar.ts';
import { ORTAK_CIZIMLER } from './tablo-cizimleri.ts';
import { boyu, COK_UZUN_IS, IS, KAYNAKLAR, koliOrnegi, metinler, REFAKAT, refakatOrnegi, TABLO_ORNEKLERI, yaziKusurlari } from './test-ortak.ts';
import { KOMUT_URETICILERI } from './yazici-dili.ts';

const sablon = (anahtar: string): Sablon => HAZIR_SABLONLAR.find((s) => s.anahtar === anahtar)!;
const yeniler = [...ORTAK_CIZIMLER.keys()].filter((a) => !KUNYE_CIZIMLERI.has(a)).map(sablon);
const cizilenler = TABLO_ORNEKLERI.map(([anahtar, ad, d]) => { const s = sablon(anahtar); return { ad, s, d, ogeler: yerlesim(s, d, false) }; });
const yazilar = (d: { ogeler: ReturnType<typeof yerlesim> }): string[] => metinler(d.ogeler).map((o) => o.satirlar.join(' '));
const goz = (d: AlanDegerleri, ...alanlar: string[]) => alanlar.map((a) => d[a]);
// İşlem satırları ızgaranın altındadır.
const tabloda = (s: Sablon, y: number): boolean => y < boyu(s).y.at(-1)! - 0.01;

describe('5702 yer, raf, malzeme kodu, koli ve refakat: ızgara', () => {
  test('on üç etiketin çizgileri ve göz yazıları yalnız ızgaranın üstündedir; her etiketin örneği vardır', () => {
    assert.equal(yeniler.length, 13);
    assert.deepEqual(new Set(TABLO_ORNEKLERI.map(([a]) => a)), new Set(yeniler.map((s) => s.anahtar)));
    for (const s of yeniler) {
      const { x, y, olcu } = boyu(s);
      const ustunde = (l: readonly number[], v: number) => l.some((g) => Math.abs(g - v) < 0.011);
      for (const o of s.ogeler) {
        if (o.tur === 'kutu' && o.y > olcu.kenar + 0.01 && tabloda(s, o.y)) assert.ok(ustunde(x, o.x) && ustunde(y, o.y), `${s.anahtar} çizgi ${o.x} ${o.y}`);
        if (o.tur === 'metin' && o.y >= y[0] && tabloda(s, o.y) && o.alan !== 'basimYazi') assert.ok(ustunde(x.map((g) => g + olcu.yan), o.x), `${s.anahtar} ${o.alan} ${o.x}`);
      }
      assert.deepEqual(sablonHatalari(s), [], s.anahtar);
    }
  });
});

describe('5702 yer, raf, malzeme kodu, koli ve refakat: basılan etiket', () => {
  // En uzun adlar kesilebilir; kod, numara ve adet kesilmez (K13).
  const AD = /^Örnek (uzun adlı|5 eksen)|^ORN-HM-42CRMO4-050-3000 · /;
  test('K13: hiçbir örnekte kod ve numara kesilmez, yazı 1,4 mm altına inmez, gözünden taşmaz, başka yazıya binmez', () => {
    for (const { ad, s, ogeler } of cizilenler) assert.deepEqual(yaziKusurlari(s, ogeler, (m) => AD.test(m)), [], ad);
  });

  test('K13: tek satıra okunur sığmayan uzun kod kesilmez, ayıracından bölünür', () => {
    for (const anahtar of ['malzeme-50x25', 'malzeme-100x100', 'raf-50x25', 'raf-100x50', 'konum-50x25']) for (const kod of ['ORNW-012345-MWWM-6789-ABCDEFGH', 'ORNW-012345-MWWM-6789-ABCDEFGH-ORNEK-0123456789']) {
      const m = metinler(yerlesim(sablon(anahtar), { ...ORNEK_DEGERLER[sablon(anahtar).tur], kod }, false)).find((o) => o.satirlar.join('') === kod);
      assert.ok(m !== undefined && Math.max(...m.satirlar.map((x) => metinGenisligi(x, m.yaziMm, m.kalin))) <= m.genislik + 0.01, anahtar);
      assert.ok(m.yaziMm >= 1.4 && m.satirlar.slice(0, -1).every((x) => /[-]$/.test(x)), `${anahtar} ${kod}: ${m.satirlar.join(' / ')}`);
    }
  });

  test('T7: hiçbir göz boş kalmaz; gözün adı varsa değeri de vardır', () => {
    for (const { ad, s, d } of cizilenler) {
      const adlari = s.ogeler.filter((o) => o.tur === 'metin' && o.y >= boyu(s).y[0] && tabloda(s, o.y) && (o.alan.startsWith('=') || o.alan === 'kKoliAdetAdi'));
      for (const a of adlari) {
        const ayni = s.ogeler.filter((o) => o.tur === 'metin' && !o.alan.startsWith('=') && o.alan !== 'kKoliAdetAdi' && o.x === a.x && o.y > a.y - 0.01 && o.y < a.y + 5.5);
        assert.ok(ayni.some((o) => o.tur === 'metin' && (d[o.alan] ?? '') !== ''), `${ad}: ${a.tur === 'metin' ? a.alan : ''}`);
      }
    }
  });

  test('T9: kod kareleri 203 dpi yazıcıda tam noktaya oturur ve okunur kalır; kimlik yazısı kodu küçültmez', () => {
    // En dolu kodda karenin nokta sayısı (203 dpi, 1 nokta 0,125 mm). Eski çizimde: yer 100x100 12, raf 11, koli 100x75 4, 100x50 4, 50x25 3 nokta.
    const enAz: Record<string, number> = { '100x100': 4, '100x50': 7, '100x75': 4, '50x25': 3, '100x150': 4 };
    for (const { ad, s, ogeler } of cizilenler) {
      const kod = ogeler.find((o) => o.tur === 'kod');
      if (kod?.tur !== 'kod') { assert.match(ad, /işi yok/); continue; }
      const cizilen = s.ogeler.find((o) => o.tur === 'kod');
      // Yalnız en dar etikette iki satır tutan kimlik kodu küçültür; karenin nokta sayısı değişmez.
      if (ad !== 'yer, en uzun kod 50x25') assert.equal(kod.boyut, cizilen?.tur === 'kod' ? cizilen.boyut : null, ad);
      const nokta = Math.floor(kod.boyut / 0.125 / (kod.kareler.length + 4) + 1e-9);
      assert.ok(nokta >= (enAz[`${s.genislik}x${s.yukseklik}`] ?? NaN), `${ad} ${nokta} nokta`);
    }
  });

  test('K15: raf QR kalır, ötekiler DataMatrix; kodun metni alan değerlerininkidir', () => {
    for (const { ad, s, d, ogeler } of cizilenler) {
      const kod = ogeler.find((o) => o.tur === 'kod');
      if (kod?.tur !== 'kod') continue;
      assert.equal(kod.simge, s.tur === 'raf' ? 'qr' : 'dm', ad);
      // Dar etikette sığmayan özet kod kimliği bırakıp sondaki alanları atar (bugünkü kural).
      if (ad === 'raf, uzun 50x25') assert.match(kod.veri, /^CM1\/RAF:ORN-RAF-000012\/.*\/\+2$/);
      else assert.equal(kod.veri, d['qr'], ad);
    }
  });

  test('K16: yazıcı komutu iki dilde, iki çözünürlükte ve Türkçe harfsiz üretilir', () => {
    for (const { ad, s, d } of cizilenler) for (const sade of [false, true]) for (const dil of Object.values(KOMUT_URETICILERI)) for (const dpi of [203, 300] as const) {
      assert.ok(dil({ genislik: s.genislik, yukseklik: s.yukseklik, ogeler: yerlesim(s, d, sade), dpi, adet: 1 }).length > 100, ad);
    }
  });

  test('ekrandaki örnek (Şablonlar) da dolu ve kesiksizdir', () => {
    for (const s of yeniler) assert.deepEqual(yaziKusurlari(s, yerlesim(s, ORNEK_DEGERLER[s.tur], false)), [], s.anahtar);
  });
});

describe('5702 yer, raf, malzeme kodu, koli ve refakat: değerler', () => {
  const bul = (ad: string) => cizilenler.find((c) => c.ad === ad)!;
  test('bilinmeyen yer bilgisinin nedeni yazar', () => {
    assert.deepEqual(goz(bul('raf, gözü ve deposu yok 100x100').d, 'ySalon', 'yDepo', 'yAd', 'yBolmeKat'), ['Kayıtta yok', 'Kayıtta yok', 'Koduyla aynı', 'Gözü tanımlı değil']);
    assert.ok(yazilar(bul('teslim yeri, adı yok 100x50')).includes('Adı yazılmamış'));
  });

  test('koli: emir, proje, revizyon, müşteri, sıra, adet, sevk; koli içi girilmediyse adet kalemin toplamıdır', () => {
    assert.deepEqual(goz(koliOrnegi(), 'kEmir', 'kProje', 'kParcaAlt', 'kMusteri', 'koliSira', 'kKoliAdetAdi', 'kKoliAdet', 'kSevkTarihi', 'kBelge', 'kLot'),
      ['UE-004512', 'ORN-PRJ-07 · Örnek pompa', 'Rev B', 'Örnek Müşteri', '1/4', 'KOLİ İÇİ', '50 adet', '30.12.2026', 'Belge ORN-1', 'UL-2600001']);
    assert.deepEqual(goz(koliOrnegi({}, IS, undefined, null), 'kKoliAdetAdi', 'kKoliAdet'), ['KALEM TOPLAMI', '200 adet']);
  });

  test('küçülen ya da bölünen büyük kod ve başlık numarası satırının düşey ortasında kalır', () => {
    for (const [ad, alan] of [['yer, en uzun kod 100x100', 'kod'], ['yer, en uzun kod 50x25', 'kod'], ['refakat, uzun 100x150', 'emirNo'], ['koli, uzun 100x100', 'kBelge']] as const) {
      const c = bul(ad), o = c.s.ogeler.find((x) => x.tur === 'metin' && x.alan === alan)!;
      const m = metinler(c.ogeler).find((x) => x.satirlar.join('') === c.d[alan])!;
      assert.ok(o.tur === 'metin' && m.yaziMm < o.yaziMm, ad);
      assert.ok(Math.abs((m.y + m.satirlar.length * m.yaziMm * 0.6) - (o.y + o.yaziMm * 0.6)) < 0.02, ad);
    }
    assert.equal(koliOrnegi({ belgeNo: null })['kBelge'], 'Belge yok');
  });

  test('koli: birden çok lotta biri seçilmez; işi olmayan kalemde kodun yerinde nedeni yazar', () => {
    assert.equal(koliOrnegi({ lotlar: ['UL-1', 'UL-2'] })['kLot'], 'Birden çok lot');
    const issiz = yazilar(bul('koli, işi yok 100x100'));
    for (const m of ['Karekod yok: kalemin işi yok', 'İşe bağlı değil', 'Projesiz', 'Belli değil', 'Lot bilinmiyor', 'Yazılmamış']) assert.ok(issiz.includes(m), m);
    assert.ok(!yazilar(bul('koli 100x100')).some((m) => m.startsWith('Karekod yok')));
  });

  test('K22: kolide ham maddenin GKK\'sı ve malzeme ayırması yazmaz', () => {
    for (const s of yeniler.filter((x) => x.tur === 'sevk-koli')) for (const o of s.ogeler) if (o.tur === 'metin') assert.doesNotMatch(o.alan, /GKK|Gkk|AYRILAN|HAM MADDE|kSon|kKaynak/, s.anahtar);
  });

  test('refakat: kart kendi lotunu yazar; lotu olmayan kartta nedeni; elle yazılacak kod uzun rotada da basılır', () => {
    assert.deepEqual(goz(refakatOrnegi(), 'emirNo', 'kEmir', 'kProje', 'kAdet', 'kAdetAlt', 'kKaynak', 'kTermin', 'kRota', 'kGkk', 'kKartKodu'),
      ['UL-2600001', 'UE-004512', 'ORN-PRJ-07 · Örnek pompa', '25 adet', 'Emir adedi 40', 'LT-000123', '15.01.2027', 'Rev B', 'GKK-000031', 'RP 1 234 567']);
    assert.equal(refakatOrnegi()['kKaynakAlt'], `Örnek çelik mil Ø50${SATIR_BASI}Döküm ORN-D-01 · Sert. ORN-S-01 · Parti ORN-P-01`);
    const lotsuz = refakatOrnegi(REFAKAT, { lotNo: null, tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null }, { kaynak: KAYNAKLAR['lotu yazılmamış']!, ul: null, adet: null });
    assert.deepEqual(goz(lotsuz, 'emirNo', 'kKaynak', 'kKaynakAlt', 'kGkk', 'kAdet', 'kRota'), ['UE-004512-P2', 'Lot bilinmiyor', 'Malzemenin lotu yazılmamış', 'Bulunamadı', 'Yazılmamış', 'Kayıtta yok']);
    const uzun = yazilar(bul('refakat, uzun 100x150'));
    // Aynı adlı iki tezgâhı ayıran numara kısalan adda kalır.
    assert.equal(uzun.filter((m) => m === 'Örnek 5 eksen... 12').length, 14);
    assert.deepEqual(['Örnek tezgâh', 'Örnek fason · fason', 'Örnek 5 eksen işleme merkezi 12 · fason', 'Örnek 5 eksen işleme merkezi', 'TekSozcukluUzunTezgahAdi0123456789'].map(yerKisalt), ['Örnek tezgâh', 'Örnek fason · fason', 'Örnek 5 eksen... 12', 'Örnek 5... merkezi', 'TekSozcukluUzunTezgahAdi0123456789']);
    assert.ok(uzun.includes('RP 1 234 567') && uzun.includes('+3 işlem daha') && uzun.some((m) => m.replaceAll(' ', '') === COK_UZUN_IS.emirNo));
  });
});
