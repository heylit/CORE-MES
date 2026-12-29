import { describe, expect, it } from 'vitest';
import type { TaslakCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { FailNedeni } from '../motor/kurallar.ts';
import { ayriSaatSayisi, emireGore, engeller, engelYazisi, GRUPLAR, grupla, KONTROL_SURUYOR, kokNedenler, kontroleDonus, oburKararlar, tasinanIsler, yazilacakSaatler, yeniGecikenler, type EngelGirdisi } from './canliya-al.ts';
import type { YayinSatiri } from './yayin.ts';

const yer = (saat: number, ad = 'ORN-T1') => ({ ad, baslangic: new Date(Date.UTC(2026, 9, 21, saat)).toISOString() });
const is = (n: number, ek: Partial<YayinSatiri> = {}): YayinSatiri => ({ anahtar: `ORN-E-${String(n)}|10`, emirNo: `ORN-E-${String(n)}`, opNo: 10, k: `${String(n)}.10`, tur: 'degisti', eski: yer(5), yeni: yer(8), ...ek });
const taslak = (l: { komut: unknown; ne?: string; hata?: string | null }[]) => ({ surum: 1, tabanSurum: 1, satirlar: l.map((x) => ({ ne: 'x', t: 1, hata: null, ...x })) }) as unknown as TaslakCevabi['taslak'];

describe('taşınan ve taşınmayan işler', () => {
  it('taşıma ve istasyon sırası sayılır; pay eki atılır, geçersiz ve başka komut sayılmaz', () => {
    const t = taslak([{ komut: { tur: 'tasi', isId: '3.10~2' } }, { komut: { tur: 'tasi', isId: '3.10' } }, { komut: { tur: 'istasyon-sira', isId: '4.20' } }, { komut: { tur: 'tasi', isId: '5.10' }, hata: 'İş bitti' }, { komut: { tur: 'yeniden-planla', isler: ['6'] }, ne: 'ORN yeniden planlandı' }, { komut: { tur: 'diz', isler: ['*'] } }]);
    expect([...tasinanIsler(t)]).toEqual(['3.10', '4.20']);
    expect(oburKararlar(t)).toEqual(['ORN yeniden planlandı']);
    expect(tasinanIsler(undefined).size).toBe(0);
  });
  it('gruplar birbirini dışlar: rastgele listede toplam başlığa eşittir ve her iş bir kez durur', () => {
    let s = 7; const r = (n: number) => { s = (s * 1103515245 + 12345) % 2147483648; return s % n; };
    for (let d = 0; d < 200; d += 1) {
      const l = Array.from({ length: r(40) }, (_, i) => { const t = (['yeni', 'degisti', 'saat', 'cikti'] as const)[r(4)]!; return is(i, { tur: t, eski: t === 'yeni' ? null : yer(r(6)), yeni: t === 'cikti' ? null : yer(r(6)) }); });
      const g = grupla(l, new Set(l.filter(() => r(3) === 0).map((x) => x.k!)));
      const hepsi = [...g.tasidi, ...GRUPLAR.flatMap((x) => g.oteki[x])];
      expect(hepsi).toHaveLength(l.length);
      expect(new Set(hepsi.map((x) => x.anahtar)).size).toBe(l.length);
      expect(g.tasidi.length + g.otekiSayisi).toBe(l.length);
    }
  });
  it('daha geç, daha erken, yalnız yeri değişen, yeni ve çıkan ayrı durur; çıkan iş taşınmış olsa da "taşıdıklarınız"da değildir', () => {
    const g = grupla([is(1), is(2, { yeni: yer(3) }), is(3, { yeni: yer(5, 'ORN-T2') }), is(4, { tur: 'yeni', eski: null }), is(5, { tur: 'cikti', yeni: null }), is(6)], new Set(['5.10', '6.10']));
    expect(GRUPLAR.map((x) => g.oteki[x].map((y) => y.emirNo))).toEqual([['ORN-E-1'], ['ORN-E-2'], ['ORN-E-3'], ['ORN-E-4'], ['ORN-E-5']]);
    expect(g.tasidi.map((x) => x.emirNo)).toEqual(['ORN-E-6']);
  });
});

describe('canlıya yazılacak saat', () => {
  const pay = (parca: number, saat: number) => ({ emirNo: 'ORN-E-1', opNo: 10, parca, k: null, onizleme: yer(8).baslangic, yeni: yer(saat).baslangic });
  const aralik = (saat: number) => ({ baslangic: yer(saat).baslangic, bitis: yer(saat + 1).baslangic });
  it('itilen işte en erken pay, ayrılan işte canlı saat yazılır; başka iş ve çıkan iş değişmez', () => {
    const l = [is(1), is(2), is(3, { tur: 'cikti', yeni: null })];
    const ayrilan = [{ emirNo: 'ORN-E-2', opNo: 10, k: null, kokpit: aralik(8), canli: aralik(12) }, { emirNo: 'ORN-E-3', opNo: 10, k: null, kokpit: aralik(8), canli: aralik(12) }];
    expect(yazilacakSaatler(l, ayrilan, [pay(1, 11), pay(2, 10)]).map((x) => x.yeni?.baslangic ?? null)).toEqual([yer(10).baslangic, yer(12).baslangic, null]);
    expect(yazilacakSaatler(l, [], [])).toEqual(l);
    expect(ayriSaatSayisi(ayrilan, [pay(1, 11), pay(2, 10)])).toBe(3);
  });
});

it('yazılamayan işler emir başına toplanır; "/" ve boşluklu emir no bozulmaz', () => {
  expect(emireGore(['ORN EM/7|70', 'ORN-1|10', 'ORN EM/7|20', 'ORN-1|10'])).toEqual([{ emirNo: 'ORN EM/7', oplar: ['70', '20'] }, { emirNo: 'ORN-1', oplar: ['10'] }]);
});

describe('yerleşmeyen işin kökü', () => {
  const once = (x: string): FailNedeni => ({ kod: 'oncul', oncul: x });
  it('önceki adımı bekleyen işler kökün altında sayılır; öncül yerleştiyse kendi satırıdır; döngüde takılmaz', () => {
    expect(kokNedenler(['1.10', '1.20', '1.30', '2.10'], { '1.10': { kod: 'aday' }, '1.20': once('1.10'), '1.30': once('1.20'), '2.10': once('2.5') })).toEqual([{ id: '1.10', bekleyen: ['1.20', '1.30'] }, { id: '2.10', bekleyen: [] }]);
    expect(kokNedenler(['1.10', '1.20'], undefined)).toHaveLength(2);
    expect(kokNedenler(['1.10', '1.20'], { '1.10': once('1.20'), '1.20': once('1.10') }).length).toBeGreaterThan(0);
  });
});

it('yeni geciken: canlıda zamanında olan ve bu planda geciken emir; zaten geciken, canlıda olmayan ve canlı planı okunmayan yazılmaz', () => {
  const canli = { emirler: ['1', '2', '3'].map((n) => ({ emirNo: n, bitis: n === '2' ? 'gec' : 'zamaninda', teslim: null })) } as never;
  const gec = (b: string | null) => (b === 'gec' ? 4 : 0);
  const l = [{ emirNo: '1', bitis: 9, gec: 2 }, { emirNo: '2', bitis: 9, gec: 5 }, { emirNo: '3', bitis: 9, gec: 6 }, { emirNo: '4', bitis: 9, gec: 6 }];
  expect(yeniGecikenler(l, canli, gec).map((x) => x.emirNo)).toEqual(['3', '1']);
  expect(yeniGecikenler([{ emirNo: '1', bitis: 9, gec: 0 }, { emirNo: '3', bitis: null, gec: 3 }], canli, gec)).toEqual([]);
  expect(yeniGecikenler(l, null, gec)).toEqual([]);
});

describe('düğmeyi kapatan engeller', () => {
  const ACIK: EngelGirdisi = { planVar: true, kilit: null, diziliyor: false, bozuk: false, bekleyen: false, bayat: false, farkHata: false, farkGuncel: true, secim: false, eskidi: false, ekMesaiAsildi: false, denetim: null, denetimSuruyor: false, gerekceEksik: false, acilis: false };
  const kodlar = (x: Partial<EngelGirdisi>) => engeller({ ...ACIK, ...x }).map((e) => e.kod);
  it('hiçbiri yoksa açıktır; her durum tek başına kapatır', () => {
    expect(engeller(ACIK)).toEqual([]);
    expect(engelYazisi([])).toBeNull();
    const tek: [Partial<EngelGirdisi>, string][] = [[{ planVar: false }, 'plan-yok'], [{ kilit: 'Tur bitince açılır.' }, 'baska-islem'], [{ diziliyor: true }, 'diziliyor'], [{ bozuk: true }, 'bozuk'], [{ bekleyen: true }, 'bekleyen'], [{ bayat: true }, 'bayat'],
      [{ farkHata: true }, 'fark-okunamadi'], [{ farkGuncel: false }, 'liste'], [{ secim: true }, 'secim'], [{ eskidi: true }, 'eskidi'], [{ ekMesaiAsildi: true }, 'ek-mesai'], [{ denetim: 'x' }, 'denetim'], [{ gerekceEksik: true }, 'gerekce'], [{ acilis: true }, 'acilis']];
    for (const [g, kod] of tek) expect(kodlar(g)).toEqual([kod]);
  });
  it('plan yok, başka işlem ve dizilme ötekilerin yerine geçer', () => {
    expect(kodlar({ planVar: false, bozuk: true, kilit: 'x' })).toEqual(['plan-yok']);
    expect(kodlar({ kilit: 'x', diziliyor: true, secim: true })).toEqual(['baska-islem']);
    expect(kodlar({ diziliyor: true, farkGuncel: false })).toEqual(['diziliyor']);
  });
  it('yazıda kişinin çözeceği iş kontrolün önündedir ve kalanı sayılır; yalnız kontrol sürüyorsa o yazar', () => {
    expect(engelYazisi(engeller({ ...ACIK, farkGuncel: false, eskidi: true, gerekceEksik: true }))).toBe('Plan güncellenince açılır. +1 engel');
    expect(engelYazisi(engeller({ ...ACIK, farkGuncel: false, denetim: 'x', denetimSuruyor: true }))).toBe(KONTROL_SURUYOR);
  });
});

describe('alındıktan sonra kontrole dönüş', () => {
  const o = { calismaSurumu: 5, taslakSurumu: null, planSurumu: 4, yayinda: true };
  it('ilk okuma tabandır; aynı okuma ve eski sürüm döndürmez; sonraki değişiklik ve başkasının alması döndürür', () => {
    const ilk = kontroleDonus(null, o, 4);
    expect(ilk.don).toBe(false);
    expect(kontroleDonus(ilk.taban, o, 4).don).toBe(false);
    expect(kontroleDonus(ilk.taban, { ...o, planSurumu: 3, yayinda: false }, 4)).toEqual({ taban: ilk.taban, don: false });
    expect(kontroleDonus(ilk.taban, { ...o, calismaSurumu: 6, taslakSurumu: 1, yayinda: false }, 4).don).toBe(true);
    expect(kontroleDonus(ilk.taban, { ...o, planSurumu: 5 }, 4).don).toBe(true);
  });
  it('çıkmayan iş yüzünden plan yayında sayılmasa da sonuç kalır; sürüm bilinmiyorsa ilk okuma esastır', () => {
    const yarim = { ...o, yayinda: false };
    expect(kontroleDonus(null, yarim, 4).don).toBe(false);
    const t = kontroleDonus(null, yarim, null);
    expect(t.don).toBe(false);
    expect(kontroleDonus(t.taban, yarim, null).don).toBe(false);
    expect(kontroleDonus(t.taban, { ...yarim, planSurumu: 5 }, null).don).toBe(true);
  });
});
