import { describe, expect, test } from 'vitest';
import { FAMS, FORM_KELIME } from './durum.ts';
import { metinAyristir } from './hizli-arama.ts';

const FORM_SOZCUKLERI = FORM_KELIME.flatMap(([, re]) => re.split('|')).filter((w) => /^[a-zçğıöşü-]+$/.test(w));

describe('4715: form adı kalite sayılmaz', () => {
  test.each([
    ['6082 T6 çubuk Ø52x3000', '6082', 'cubuk', { d: 52, l: 3000 }],
    ['6082 çubuk 50', '6082', 'cubuk', { d: 50 }],
    ['304 çubuk Ø30', '304', 'cubuk', { d: 30 }],
    ['1.4301 çubuk ø30', '304', 'cubuk', { d: 30 }],
    ['2024 T351 lama 50x20', '2024', 'lama', { a: 50, b: 20 }],
    ['304 sac 2', '304', 'levha', { t: 2 }],
    ['304 boru 48,3x2', '304', 'boru', { D: 48.3, t: 2 }],
    ['6082 profil 40x40x2', '6082', 'kutu', { a: 40, b: 40, t: 2 }],
    ['316 mil 20', '316', 'cubuk', { d: 20 }],
  ])('%s', (metin, kalite, form, olcu) => {
    const p = metinAyristir(metin);
    expect(p).toMatchObject({ fam: 'metal', grade: kalite, form });
    expect(p.dims).toMatchObject(olcu);
  });

  test('hiçbir form adı, yanına yazıldığı kaliteyi değiştirmez (her sınıftan bir kalite)', () => {
    const bozulan: string[] = [];
    for (const [fam, F] of Object.entries(FAMS)) {
      for (const C of Object.values(F.classes)) {
        for (const g of C.grades.slice(0, 1)) {
          const yalin = metinAyristir(g.ad).grade;
          for (const w of FORM_SOZCUKLERI) {
            const p = metinAyristir(`${g.ad} ${w}`);
            if (p.grade !== yalin) bozulan.push(`${fam} ${g.kod} + ${w}: ${String(yalin)} yerine ${String(p.grade)}`);
          }
        }
      }
    }
    expect(bozulan).toEqual([]);
  });

  test('yalnız form ve ölçü yazılınca kalite uydurulmaz', () => {
    expect(metinAyristir('çubuk Ø50')).toMatchObject({ grade: null, form: 'cubuk' });
    expect(metinAyristir('çubuk')).toMatchObject({ grade: null, form: 'cubuk' });
    expect(metinAyristir('lama 40x5')).toMatchObject({ grade: null, form: 'lama' });
    expect(metinAyristir('kord 5')).toMatchObject({ grade: null, form: 'kord' });
  });

  test('karbon elyaf çubuk kendi adıyla bulunur; NBR kord kordiyerit olmaz', () => {
    expect(metinAyristir('CFRP pultrüzyon çubuk Ø10')).toMatchObject({ fam: 'kompozit', grade: 'CPUL', form: 'cubuk' });
    expect(metinAyristir('CPUL çubuk Ø10')).toMatchObject({ fam: 'kompozit', grade: 'CPUL' });
    expect(metinAyristir('NBR kord 5')).toMatchObject({ fam: 'elastomer', grade: 'NBR', form: 'kord' });
    expect(metinAyristir('304 kord 5')).toMatchObject({ fam: 'metal', grade: '304' });
    expect(metinAyristir('KORD')).toMatchObject({ fam: 'seramik', grade: 'KORD' });
  });
});

describe('4715: sayısal kalite, işlem ve durum sözcüğüne yenilmez', () => {
  test('önce yazılan kalite ve W.Nr kazanır', () => {
    expect(metinAyristir('6082 gerilimi giderilmiş ø50')).toMatchObject({ grade: '6082', dims: { d: 50 } });
    expect(metinAyristir('nitrasyon 1.7225 ø40')).toMatchObject({ grade: '42CRMO4', dims: { d: 40 } });
  });

  test('sayı ölçüyse kalite adı kazanır', () => {
    expect(metinAyristir('PEEK çubuk 304')).toMatchObject({ grade: 'PEEK', dims: { d: 304 } });
    expect(metinAyristir('304 PEEK')).toMatchObject({ grade: 'PEEK' });
    expect(metinAyristir('bronz çubuk 304')).toMatchObject({ dims: { d: 304 } });
  });

  test('kaliteye bitişik yazılan durum ayrılır', () => {
    expect(metinAyristir('6082-T6 çubuk Ø50')).toMatchObject({ grade: '6082', opts: { durum: 'T6' } });
    expect(metinAyristir('C45+N Ø50')).toMatchObject({ grade: 'C45', opts: { durum: 'Normalize (+N)' } });
    expect(metinAyristir('POM-C çubuk 60')).toMatchObject({ grade: 'POMC' });
    expect(metinAyristir('17-4PH çubuk 40')).toMatchObject({ grade: '174PH' });
  });
});

describe('4715: kare ve yuvarlak sıfat olarak da yazılır', () => {
  test.each([
    ['6082 kare 50', 'lama', { a: 50, b: 50 }],
    ['6082 kare çubuk 50x3000', 'lama', { a: 50, b: 50, l: 3000 }],
    ['304 kare profil 40x40x2', 'kutu', { a: 40, b: 40, t: 2 }],
    ['304 kare boru 40x2', 'kutu', { a: 40, b: 40, t: 2 }],
    ['304 yuvarlak boru 50x5', 'boru', { D: 50, t: 5 }],
    ['6082 yuvarlak çubuk 50', 'cubuk', { d: 50 }],
    ['6082 lama 50x20', 'lama', { a: 50, b: 20 }],
  ])('%s', (metin, form, olcu) => {
    const p = metinAyristir(metin);
    expect(p.form).toBe(form);
    expect(p.dims).toMatchObject(olcu);
  });
});
