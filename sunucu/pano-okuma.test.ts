import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ISLEMLER, type Islem } from '../paylasilan/islemler.ts';
import { KOMUT_YAZMALARI, PANO_OKUMALARI } from '../paylasilan/pano-okumalari.ts';
import type { UcYetkisi } from './cekirdek/uc.ts';
import { modulBasinaUclar } from './cekirdek/uygulama.ts';

const gecer = (yetki: UcYetkisi, islemler: readonly string[]): boolean =>
  yetki === 'acik' || yetki === 'oturum' || (typeof yetki === 'object' ? yetki.biri.some((i) => islemler.includes(i)) : islemler.includes(yetki));

// K3 (kart 5371): widget'ı ya da tuşu görünür kılan en küçük yetki kümesi, onun okuduğu ya da yazdığı her ucu geçer.
test('widget ve pratik tuş: yalnız görünme işlemi olan kişi hiçbir uçta ret almaz', async () => {
  const uclar = new Map<string, UcYetkisi>((await modulBasinaUclar()).flatMap((m) => m.uclar.map((u) => [`${u.yontem} ${u.yol}`, u.yetki] as const)));
  const ihlaller: string[] = [];
  for (const [anahtar, { goren, gerek = [], uclar: okunan }] of Object.entries({ ...PANO_OKUMALARI, ...KOMUT_YAZMALARI })) {
    assert.ok(okunan.length > 0, anahtar);
    for (const uc of okunan) {
      const yetki = uclar.get(uc);
      if (yetki === undefined) { ihlaller.push(`${anahtar}: uç kayıtlı değil: ${uc}`); continue; }
      for (const islem of goren) if (!gecer(yetki, [islem, ...gerek])) ihlaller.push(`${anahtar}: ${[islem, ...gerek].join(' ve ')} ile görünür, ${uc} reddeder`);
    }
  }
  assert.deepEqual(ihlaller, []);
});

test('widget okuma tablosundaki her işlem kayıtlıdır', () => {
  const islemler = Object.values({ ...PANO_OKUMALARI, ...KOMUT_YAZMALARI }).flatMap((o): readonly Islem[] => [...o.goren, ...(o.gerek ?? [])]);
  assert.deepEqual(islemler.filter((i) => !(ISLEMLER as readonly string[]).includes(i)), []);
});
