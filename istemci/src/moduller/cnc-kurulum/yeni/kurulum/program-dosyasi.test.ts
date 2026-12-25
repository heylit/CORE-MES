import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { durumKur, state } from '../depo.ts';
import { programMi, PS } from '../hesap/hazirlik.ts';
import { SAMPLE_HEID, SAMPLE_ISO } from '../hesap/test-programlari.ts';
import { prLoadFile, PU } from './hazirlik-eylem.ts';

vi.mock('../sahne/Sahne.tsx', () => ({ Sahne: () => null, cizimModu: () => '2b', useCizimModu: () => '2b' }));

const yukle = async (metin: string, ad = 'ORN-1.H'): Promise<string> => {
  const n = PU.flash?.n ?? 0;
  prLoadFile(new File([metin], ad));
  await vi.waitFor(() => { expect(PU.flash?.n ?? 0).toBeGreaterThan(n); });
  return PU.flash!.metin;
};
beforeEach(() => { durumKur(null, null); PU.flash = null; });
afterEach(() => { PU.flash = null; });

it('Heidenhain ve ISO programı tanınır; düz metin, tablo ve ikili içerik program değildir (4957)', () => {
  expect([SAMPLE_HEID, SAMPLE_ISO, 'O1000\nN10 T2 M6\nM98 P100\nM30', '0 BEGIN PGM ANA MM\n1 TOOL CALL 2 Z S900\n2 CALL PGM ALT.H\n3 END PGM ANA MM'].map(programMi)).toEqual([true, true, true, true]);
  expect(['Toplantı notu: salı günü saat 10', 'ad;adet\nvida;12\nsomun;40', '%PDF-1.7\n\u0000\u0001 obj', 'BEGIN PGM BOS MM\nEND PGM BOS MM'].map(programMi)).toEqual([false, false, false, false]);
});

it('ana program, küçük harf, Siemens ve yalnız alt program çağıran dosya tanınır (4957)', () => {
  const programlar = {
    satirIciT: 'O1\nG0 G40 T5 M6\nM98 P10\nM30', kucuk: 'o1\nt1 m6\nm98 p100\nm30', siemens: 'T="EM10"\nM6\nCALL "ALT"\nM30', siemensN: 'N10 T="EM10" D1\nN20 M6\nN30 G0 X10 Y10\nM30',
    makro: 'O1\nG65 P9010 A1.\nM30', aciklamali: '(ORN PARCA)\r\nG54 G90 ; sifir\r\nG0X-10.5Y.5\r\n', torna: 'O0001\nT0101\nG50 S2000\nG1 Z-20 F0.2', palet: '0 BEGIN PGM A MM\n1 CALL PGM B.H\n2 END PGM A MM',
  };
  expect(Object.entries(programlar).filter(([, m]) => !programMi(m)).map(([ad]) => ad)).toEqual([]);
});

it('ölçü metni, takım ve cıvata listesi program değildir (4957)', () => {
  const metinler = {
    olcu: 'Ham malzeme 120 X 80 X 30 mm, 5 adet', olculer: 'Parça ölçüleri: X120 Y80', takim: 'T12 nolu takım bitti\nT13 azaldı', liste: 'takim;cap\nT1;10\nT2;12',
    civata: 'M12;40\nM8;CIVATA;10', vida: 'M8x20\nM12x1.75\n', html: '<html><body>G1 X5</body></html>', step: "ISO-10303-21;\nHEADER;\n#10=CARTESIAN_POINT('',(1.,2.,3.));\nENDSEC;",
  };
  expect(Object.entries(metinler).filter(([, m]) => programMi(m)).map(([ad]) => ad)).toEqual([]);
});

it('program olmayan dosya reddedilir ve önceki program kalır (4957)', async () => {
  expect(await yukle(SAMPLE_HEID)).toMatch(/ORN-1\.H · \d+ takım okundu/);
  const once = structuredClone(state['gsimText']);
  PS().src = 'none';
  expect(await yukle('Toplantı notu: salı günü saat 10', 'ORN-not.txt')).toMatch(/program bulunamadı/);
  expect(state['gsimText']).toEqual(once);
  expect(PS().src).toBe('none');
});

it('600 bin karakterden uzun programın yalnız başının okunduğu söylenir (4957)', async () => {
  const uzun = `${SAMPLE_HEID}\n${'; ORN aciklama satiri\n'.repeat(30_000)}`;
  expect(uzun.length).toBeGreaterThan(600_000);
  expect(await yukle(uzun)).toMatch(/yalnız ilk 600\.000 karakteri okundu/);
  expect((state['gsimText'] as { text: string }).text).toHaveLength(600_000);
});
