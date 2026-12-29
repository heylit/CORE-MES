import { describe, expect, test } from 'vitest';
import { dosyaninHedefi, dosyayiEsle, esleyerekEkle, siraliDosyalar, type DosyaKarti } from './dosya-esleme.ts';

const kart = (kimlik: string, resimNo: string | null, rev: string | null = null, kod = `MM-${kimlik}`): DosyaKarti => ({ kimlik, no: 1, kod, ad: 'ORN', resimNo, rev, yeni: true });
const dosya = (ad: string) => ({ anahtar: ad, dosya: new File(['x'], ad), tur: ad.endsWith('.pdf') ? 'teknik-resim' as const : '3b-model' as const });
const sonuc = (ad: string, l: DosyaKarti[]) => { const e = dosyayiEsle(ad, l); return [e.kart, e.neden, e.oneri]; };

describe('dosya adından kart', () => {
  test('harf büyüklüğü, Türkçe harf ve ayraç türü önemsizdir', () => {
    const l = [kart('a', 'ORN-MİL 10', 'B')];
    for (const ad of ['orn_mil_10.pdf', 'ORN-MIL-10 Rev B.step', 'orn mil 10_b.PDF', 'ORN.MİL.10-REVB kapak.stp', 'montaj ORN-mıl-10.pdf']) expect(dosyayiEsle(ad, l).kart, ad).toBe('a');
  });

  test('ORN-10 ile ORN-100 karışmaz; ORN-100 tabloda yokken de ORN-10\'a bağlanmaz', () => {
    const [on, yuz] = [kart('on', 'ORN-10'), kart('yuz', 'ORN-100')];
    expect([dosyayiEsle('ORN-100.pdf', [on, yuz]).kart, dosyayiEsle('ORN-10.pdf', [on, yuz]).kart]).toEqual(['yuz', 'on']);
    expect(sonuc('ORN-100.pdf', [on])).toEqual([null, 'Adından kart bulunamadı', null]);
    expect(sonuc('ORN-10A.pdf', [on])).toEqual([null, 'Adından kart bulunamadı', null]);
  });

  test('uzun numara kısa olanı yener; tabloda olmayan alt numara kendiliğinden bağlanmaz', () => {
    const l = [kart('ust', 'ORN-10'), kart('alt', 'ORN-10-200')];
    expect(dosyayiEsle('ORN-10-200.pdf', l).kart).toBe('alt');
    expect(sonuc('ORN-10-300.pdf', l)).toEqual([null, 'Adında başka bir numara daha var', 'ust']);
  });

  test('revizyonu farklı ya da kartta olmayan dosya kişiye kalır; baştaki sıfır fark sayılmaz', () => {
    const l = [kart('b', 'ORN-1000', 'B'), kart('iki', 'ORN-2000', '02'), kart('yok', 'ORN-3000')];
    expect(sonuc('ORN-1000_RevC.pdf', l)).toEqual([null, 'Dosyada Rev C, kartta Rev B', 'b']);
    expect(dosyayiEsle('ORN-2000 R2.pdf', l).kart).toBe('iki');
    expect(sonuc('ORN-3000 rev a.pdf', l)).toEqual([null, 'Dosyada Rev A, kartta revizyon yok', 'yok']);
  });

  test('revizyon adın neresinde yazarsa yazsın okunur; iki ayrı revizyon kişiye kalır', () => {
    const l = [kart('b', 'ORN-1000', 'B'), kart('yok', 'ORN-3000')];
    for (const ad of ['ORN-1000 kapak RevC', 'ORN-1000 kapak Rev C', 'RevC ORN-1000', 'Rev C ORN-1000', 'ORN-1000 ver C', 'ORN-1000 kapak REV.C']) expect(sonuc(`${ad}.pdf`, l), ad).toEqual([null, 'Dosyada Rev C, kartta Rev B', 'b']);
    expect(sonuc('ORN-3000 montaj REV.C.pdf', l)).toEqual([null, 'Dosyada Rev C, kartta revizyon yok', 'yok']);
    expect(sonuc('ORN-1000 B kapak V2.pdf', l)).toEqual([null, 'Adında iki ayrı revizyon var: B, 2', 'b']);
    expect(dosyayiEsle('Rev B ORN-1000 kapak.pdf', l).kart).toBe('b');
  });

  test('öndeki numara ve kısa ek (sol, sağ parça) kişiye kalır; uzun söz geçer', () => {
    const l = [kart('a', '1000')];
    for (const ad of ['20-1000', 'ORN-55-1000']) expect(sonuc(`${ad}.pdf`, l), ad).toEqual([null, 'Adında başka bir numara daha var', 'a']);
    for (const ek of ['LH', 'SOL', 'SAĞ', 'AB']) expect(sonuc(`1000-${ek}.pdf`, l), ek).toEqual([null, `Adında "${ek.replace('Ğ', 'G')}" eki var`, 'a']);
    expect(dosyayiEsle('1000 kapak kopya.pdf', l).kart).toBe('a');
    // Firmanın her dosyaya koyduğu kısa önek yüz dosyayı tek tek sordurmaz; yön sözü önde de sorulur.
    expect(dosyayiEsle('ORN-1000.pdf', l).kart).toBe('a');
    for (const yon of ['SOL', 'LH', 'L', 'R']) expect(sonuc(`${yon} 1000.pdf`, l), yon).toEqual([null, `Adında "${yon}" eki var`, 'a']);
  });

  test('aynı resim no iki karttaysa bağlanmaz; resim no yoksa malzeme kodu denenir', () => {
    const l = [kart('a', 'ORN-1000'), kart('b', 'ORN-1000'), kart('c', null, null, 'MM-ORN-00007')];
    expect(sonuc('ORN-1000.pdf', l)).toEqual([null, '2 karta uyuyor', null]);
    expect(dosyayiEsle('MM-ORN-00007.step', l).kart).toBe('c');
    expect(dosyayiEsle('.pdf', [kart('d', '-')]).kart).toBeNull();
  });

  test('yalnız ayracı farklı ad önerilir, bağlanmaz', () => {
    expect(sonuc('ORN100.pdf', [kart('a', 'ORN-1-00')])).toEqual([null, 'Adı benziyor, ayraçları farklı', 'a']);
  });

  test('yüz kart, yüz PDF, yüz STEP: her dosya kendi kartına', () => {
    const l = Array.from({ length: 100 }, (_, i) => kart(`k${String(i)}`, `ORN-${String(i)}`, 'A'));
    const d = esleyerekEkle([], l.flatMap((_k, i) => [dosya(`ORN-${String(i)}_A.pdf`), dosya(`orn ${String(i)}.step`)]), l);
    expect(d.map((x) => x.kart)).toEqual(l.flatMap((k) => [k.kimlik, k.kimlik]));
  });
});

describe('dosya listesi', () => {
  test('aynı karta aynı türden ikinci dosya bağlanmaz, öteki tür bağlanır; aynı dosya iki kez eklenmez', () => {
    const k = [kart('a', 'ORN-1000')];
    const l = esleyerekEkle(esleyerekEkle([], [dosya('ORN-1000.pdf')], k), [dosya('ORN-1000.pdf'), dosya('ORN-1000 kapak.pdf'), dosya('ORN-1000.step')], k);
    expect(l.map((x) => [x.dosya.name, x.kart, x.neden])).toEqual([
      ['ORN-1000.pdf', 'a', null], ['ORN-1000 kapak.pdf', null, 'Bu karta zaten bir teknik resim seçili'], ['ORN-1000.step', 'a', null],
    ]);
    expect(siraliDosyalar(l).map((x) => x.dosya.name)[0]).toBe('ORN-1000 kapak.pdf');
  });

  test('hedef: elle yazılan, yoksa dosyadaki farklı revizyon, yoksa kartınki', () => {
    const k = kart('a', 'ORN-1000', '02');
    expect([dosyaninHedefi(k, null, null).rev, dosyaninHedefi(k, '2', null).rev, dosyaninHedefi(k, 'C', null).rev]).toEqual(['02', '02', 'C']);
    expect(dosyaninHedefi(k, 'C', { resimNo: ' ORN-9 ', rev: '' })).toEqual({ resimNo: 'ORN-9', rev: null });
  });
});
