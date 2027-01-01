// 5845: üst iş, kararını bekleyen alt parçadan yaptığını hatalı ayırıp geri alınca alt parçanın kararı dönen parçaya da işler. 9 parçalık işler.
// t40:+9 alt işin son operasyonu (+ ilk parça, b bekler), t40:O t40:R kararı; G alt parçayı üst işin istasyonuna taşır; A3 üst işin OP 10'unda 3 parça hatalı
// ayrılır, Kk2h1 2'si kabul 1'i hurda (s şartlı, r red, w yeniden işleme); B4 4 parçalık kol ayrılır, kA31 kolda 3'ü hatalı 1'i sağlam, k ve m kolun ve işin
// sıradaki operasyonu; 20:9 üst işin sayımı. Üç katta u: en üst iş, G2: üst işin ürününü ona taşır. Ürün: serbest/şartlı/bekler/kırmızı. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { montajOrtami } from './donen-parca-montaj-ortak.test.ts';
import { DUZ } from './gec-karar-ortak.test.ts';
import type { Is } from './malzemesiz-ilk-adim-ortak.test.ts';

const SON = '20:9 30:9', KARAR = { k: 'kabul', s: 'sartli_kabul', r: 'red', w: 'rework', h: 'hurda' } as const;
// Taşınmadan sayım yalnız açık akışta denenir: kapalı akışta bu ortam terminal dışından sayar, istasyonda olmayan malzemeyi reddeder.
const TASINMADAN = /t40:\S+ A\d/;
const IKI_KAT: readonly (readonly [string, string])[] = [
  [`t40:+9 G A3 Kk3 ${SON}`, '0/0/9/0'], [`t40:+9 G A3 Kk3 ${SON} t40:R`, '0/0/0/9'], [`t40:+9 G A3 Kk3 ${SON} t40:O`, '9/0/0/0'], [`t40:+9 A3 Kk3 ${SON} t40:R`, '0/0/0/9'],
  [`t40:+9 G A3 Kk3 t40:R ${SON}`, '0/0/0/9'], [`t40:+9 G A3 Kk3 t40:O ${SON}`, '9/0/0/0'], [`t40:+9 G A3 Kw3 w ${SON} t40:R`, '0/0/0/9'],
  ['t40:+9 G A3 Kk2h1 20:8 30:8 t40:R', '0/0/0/8'], ['t40:+9 G A3 Kk2r1 20:8 30:8 t40:R', '0/0/0/8'],
  // Ayrılan parça karar ile üst işin sayımları arasında döner.
  ['t40:+9 G A3 20:6 30:6 Kk3 20:3 30:3 t40:R', '0/0/0/9'], ['t40:+9 G A3 20:6 30:6 Kk3 t40:R 20:3 30:3', '0/0/0/9'], ['t40:+9 G A3 20:6 30:6 t40:R Kk3 20:3 30:3', '0/0/0/9'],
  ['t40:+9 G A3 20:6 30:6 t40:O Ks3 20:3 30:3', '6/3/0/0'], ['t40:+9 G A3 20:6 30:6 Kk3 t40:R', '0/0/0/9'], ['t40:+9 G A3 20:6 30:6 Kk3 t40:O', '9/0/0/0'],
];
const BIR_BOLUMU: typeof IKI_KAT = [
  // Yalnız bir bölümü bekler ve onu ayrılan kol almıştır.
  [`t40:6 t40:b3 G A3 Kk3 ${SON}`, '6/0/3/0'], [`t40:6 t40:b3 G A3 Kk3 ${SON} t40:R`, '6/0/0/3'], [`t40:6 t40:b3 A3 Kk3 ${SON} t40:R`, '6/0/0/3'], [`t40:6 t40:b3 G A3 Kk3 ${SON} t40:O`, '9/0/0/0'],
  ['t40:6 t40:b3 G A3 Kk2h1 20:8 30:8 t40:R', '6/0/0/2'], ['t40:6 t40:b3 G A3 Kk1r2 20:7 30:7 t40:R', '6/0/0/1'], [`t40:+4 G t40:5 A3 Kk3 ${SON} t40:R`, '5/0/0/4'],
  // Üst işin kendi ilk parça kararıyla birlikte.
  ['t40:+9 G A3 Kk3 20:+9 t40:O 20:O 30:9', '9/0/0/0'], ['t40:+9 G A3 Kk3 20:+9 20:O t40:O 30:9', '9/0/0/0'], ['t40:+9 G A3 Kk3 20:+9 20:O t40:R 30:9', '0/0/0/9'], ['t40:+9 G A3 Kk3 20:+9 20:R t40:O 30:9', '0/0/0/9'],
  [`t40:+9 G A3 Kk3 ${SON} 30:-2 20:-2 t40:R 20:2 30:2`, '0/0/0/9'], [`t40:+9 G A3 Kk3 ${SON} t40:R 30:-2 20:-2 20:2 30:2`, '0/0/0/9'],
  [`t40:6 t40:b3 G A3 Kk3 ${SON} t40:R 30:-2 20:-2 20:2 30:2`, '6/0/0/3'],
  ['t40:+9 G B4 kA31 m5 Kk3 k4 m5 30:9 t40:R', '0/0/0/9'],
  ['t40:7 t40:b2 A5 Ks5 20:9 30:9 t40:R', '4/3/0/2'], ['t40:7 t40:b2 A5 Ks5 20:9 30:9 t40:O', '6/3/0/0'],
  // Bölünmüş işin iki partisi alt parçayı ayrı ayrı, kararın iki yanında alır.
  ['t40:+5 G B4 m5 t40:R t40:+4 G k4 20:9 t40:O', '4/0/0/5'], ['t40:+9 G B4 k4 m5 20:9 t40:R', '0/0/0/9'],
  // Bilinen sınır: dönen parçaya ayırmada verilen şart, alt parçası beklerken yazılmaz.
  [`t40:+9 G A3 Ks3 ${SON} t40:O`, '9/0/0/0'],
];
const UC_KAT: typeof IKI_KAT = [
  [`t40:+9 G A3 Kk3 ${SON} G2 u10:9 t40:R`, '0/0/0/9'], [`t40:+9 G A3 Kk3 ${SON} G2 u10:9 t40:O`, '9/0/0/0'], [`t40:+9 G A3 Kk3 ${SON} G2 u10:9 u20:9 u30:9 t40:R`, '0/0/0/9'],
  [`t40:6 t40:b3 G A3 Kk3 ${SON} G2 u10:9 t40:R`, '6/0/0/3'], [`t40:6 t40:b3 G A3 Kk3 ${SON} G2 u10:9 t40:O`, '9/0/0/0'], [`t40:+4 G t40:5 G A3 Kk3 ${SON} G2 u10:9 t40:R`, '5/0/0/4'],
  ['t40:6 t40:b3 G A3 Kk3 20:9 30:+9 G2 u10:9 30:O t40:R', '6/0/0/3'], ['t40:6 t40:b3 G A3 Kk3 20:9 30:+9 G2 u10:9 t40:R 30:O', '6/0/0/3'],
];
// 5843: alt iş 4 yapmışken üst iş 9'unu saymış, alt iş 5'ini sonradan kararını bekler diye saymıştır.
const SONRADAN: typeof IKI_KAT = [
  [`t40:4 A3 Kk3 ${SON} t40:b5`, '4/0/5/0'], [`t40:4 A3 Kk3 ${SON} t40:b5 t40:R`, '4/0/0/5'], [`t40:4 A3 Kk3 ${SON} t40:b5 t40:O`, '9/0/0/0'], [`t40:4 A3 t40:b5 Kk3 ${SON} t40:R`, '4/0/0/5'],
  [`t40:4 A3 t40:b5 t40:R Kk3 ${SON}`, '4/0/0/5'], ['t40:4 A3 Kr3 20:6 30:6 t40:b5 t40:R', '4/0/0/2'], [`t40:4 A3 Kw3 w ${SON} t40:b5 t40:R`, '4/0/0/5'],
  // Ayırmada verilen şart: bekletilir, onayda geri gelir.
  [`t40:4 A3 Ks3 ${SON} t40:b5 t40:R`, '1/3/0/5'], [`t40:4 A3 Ks3 ${SON} t40:b5 t40:O`, '6/3/0/0'],
  // Üst işin kendi ilk parça kararı da bekler.
  ['t40:4 A3 Kk3 20:9 30:+9 t40:b5 t40:O', '0/0/9/0'], ['t40:4 A3 Kk3 20:9 30:+9 t40:b5 30:O', '4/0/5/0'], ['t40:4 A3 Kk3 20:9 30:+9 t40:b5 t40:O 30:O', '9/0/0/0'],
];

export const ayrilanKolDenemeleri = (lotlu: boolean, hangi: 'bütünü' | 'bir bölümü' | 'sonradan sayılanı'): void => { describe(`üst işin ayrılıp dönen parçası ve alt parçanın ${hangi} bekler, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = montajOrtami(`ayrilan_kol_${hangi === 'bütünü' ? 'a' : hangi === 'bir bölümü' ? 'b' : 's'}${lotlu ? 'l' : 'k'}`, lotlu);
  for (const [dizi, beklenen] of hangi === 'bütünü' ? IKI_KAT : hangi === 'sonradan sayılanı' ? SONRADAN : [...BIR_BOLUMU, ...UC_KAT]) if (lotlu || !TASINMADAN.test(dizi)) test(dizi, async () => {
    const alt = await t.ac(DUZ, 0), altUrun = await t.urunu(alt.id), acilan = new Map<Is, Set<string>>(), iz: string[] = [], iletiler: string[] = [], kollar: number[] = [];
    for (const op of [10, 20, 30]) await t.say(alt.id, op, 9);
    const ust = await t.ustAc(alt, altUrun), ustUrun = await t.urunu(ust.id), tepe = dizi.includes('G2') ? await t.ustAc(ust, ustUrun) : null;
    const hal = async (): Promise<string> => (tepe === null ? t.montajSonucu([altUrun, ustUrun], altUrun) : t.montajSonucu([ustUrun, await t.urunu(tepe.id)], ustUrun));
    const olay = async (x: Is, o: string): Promise<void> => { const s = acilan.get(x) ?? new Set<string>(); acilan.set(x, s); iletiler.push(await t.olay(x, o, s)); };
    let hatali: Awaited<ReturnType<typeof t.hataliylaBitir>> = [];
    for (const o of dizi.split(' ')) {
      const ayirma = /^(k?)A(\d)(\d?)$/.exec(o), sira = /^([km])(\d)$/.exec(o);
      if (o === 'G') await t.tasi(altUrun, ust);
      else if (o === 'G2') await t.tasi(ustUrun, tepe!);
      else if (ayirma) hatali = await t.hataliylaBitir(ayirma[1] === 'k' ? kollar[0]! : ust.id, ayirma[1] === 'k' ? Number(ayirma[3]) : 9 - Number(ayirma[2]), Number(ayirma[2]));
      else if (o.startsWith('K')) {
        const kararlar = [...o.matchAll(/([ksrwh])(\d)/g)];
        let kalan = kararlar.reduce((n, k) => n + Number(k[2]), 0);
        for (const [, ne, adet] of kararlar) {
          await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), hatali[0]!.kayit, { karar: KARAR[ne as keyof typeof KARAR], not: 'ORN not', ncrKimlik: null, adet: Number(adet), beklenenAdet: kalan }));
          kalan -= Number(adet);
        }
      } else if (o.startsWith('B')) kollar.push(await t.kolAyir(ust.id, 1, Number(o[1]), 30));
      else if (sira) await t.say(sira[1] === 'k' ? kollar[0]! : ust.id, undefined, Number(sira[2]));
      else if (o === 'w') await t.kalaniSay(hatali[0]!.kol, 3);
      else if (o.startsWith('t')) await olay(alt, o.slice(1));
      else if (o.startsWith('u')) await olay(tepe!, o.slice(1));
      else await olay(ust, o);
      iz.push(`${o} ${await hal()}`);
    }
    assert.equal(await hal(), beklenen, iz.join(' | '));
    // Hurda edilen parça ve kararından önce kırmızı olmuş üst ürün stokta gerçekten aranır; ötekilerde eksik parça söylenmez.
    if (!/h\d|30:O/.test(dizi)) assert.doesNotMatch(iletiler.join(' '), /bulunamadı/, iz.join(' | '));
  });
}); };
