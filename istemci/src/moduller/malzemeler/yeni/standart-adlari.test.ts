import { describe, expect, test } from 'vitest';
import { ORNEK_AYAR, ORNEK_KARTLAR } from './ornek-veri.ts';
import { FAMS } from './sabitler/index.ts';
import { metinListesi } from './katalog/liste.ts';
import { sahaSatirlari } from './katalog/Saha.tsx';
import { autoKod, finalAd, finalStd, foyVerisi, kartAnahtari, kartOzeti, kuralBaglami, metinAyristir, newDraft } from './kurallar/index.ts';
import {
  STANDART_AD_SINIRI, TABAN_STANDART_ADLARI, aramaMetinleri, ayardakiStandartAdlari, esliAdlariCoz, standartAdiYaz, standartAdlari, anaNorm, kaliteAdi, ortakAstmKarsiliklari, secenekEtiketleri, standartTercihi, standartEtiketi, esdegerSirala, standartTarafi, tarafSirala, standartlaEslesir,
} from './standart-adlari.ts';
import type { KartKaydi, KatalogKarti } from './tipler.ts';
import { ortamKur } from './veri.ts';
import { malzemeYetkisi } from './yetki.ts';

// Adlar sentetiktir: gerçek EN-ASTM listesi kullanıcıdan gelir (2117-2).
const ADLAR = { 'Islah (+QT)': { astm: 'QT-A', en: 'QT-E' }, 'Yalnız ASTM': { astm: 'X1' }, 'Aynı ad': { astm: 'T6', en: 'T6' } };

describe('2117 standart adları', () => {
  test('taban tablo: 17-4PH koşulları EN 10088-3 karşılığıyla, karşılığı olmayan taraf boş; adlar sınırı aşmaz', () => {
    expect(TABAN_STANDART_ADLARI['Çökelme sertleştirilmiş (H900)']).toEqual({ astm: 'H900' });
    expect(TABAN_STANDART_ADLARI['Çökelme sertleştirilmiş (H1025)']).toEqual({ astm: 'H1025', en: '+P1070' });
    expect(TABAN_STANDART_ADLARI['Çökelme sertleştirilmiş (H1150)']).toEqual({ astm: 'H1150', en: '+P930' });
    expect(TABAN_STANDART_ADLARI['T651']).toEqual({ astm: 'T651', en: 'T651' });
    for (const [d, a] of Object.entries(TABAN_STANDART_ADLARI)) {
      expect(a.astm ?? a.en, d).toBeTruthy();
      for (const x of [a.astm, a.en]) if (x !== undefined) expect(x.length, d).toBeLessThanOrEqual(STANDART_AD_SINIRI);
    }
  });

  test('yalnız seçili standardın adı; o taraf boşsa öteki ad, hiç yoksa değerin kendisi', () => {
    expect(standartEtiketi('Islah (+QT)', ADLAR, 'astm')).toBe('QT-A');
    expect(standartEtiketi('Islah (+QT)', ADLAR, 'en')).toBe('QT-E');
    expect(standartEtiketi('Yalnız ASTM', ADLAR, 'en')).toBe('X1');
    expect(standartEtiketi('Aynı ad', ADLAR, 'en')).toBe('T6');
    expect(standartEtiketi('Normalize (+N)', ADLAR, 'astm')).toBe('Normalize (+N)');
  });

  test('arama değerde, ASTM ve EN adında bakar; büyük küçük harf ayrımı yok', () => {
    expect(standartlaEslesir('Islah (+QT)', ADLAR, 'qt-e')).toBe(true);
    expect(standartlaEslesir('Islah (+QT)', ADLAR, 'ıslah')).toBe(true);
    expect(standartlaEslesir('Islah (+QT)', ADLAR, '  ')).toBe(true);
    expect(standartlaEslesir('Normalize (+N)', ADLAR, 'qt-e')).toBe(false);
    expect(aramaMetinleri(['Islah (+QT)', 5, ''], ADLAR)).toEqual(['Islah (+QT)', 'QT-A', 'QT-E']);
  });

  test('ayar: bozuk satır ve boş ad atlanır, 40 karakterden uzun ad kabul edilmez; ayar tabanın üstüne yazar', () => {
    const ayar = { standartAdlari: { a: { astm: ' A1 ', en: '' }, b: 'bozuk', c: { astm: 'x'.repeat(41) }, d: null } };
    expect(ayardakiStandartAdlari(ayar)).toEqual({ a: { astm: 'A1' } });
    expect(ayardakiStandartAdlari({ standartAdlari: [] })).toEqual({});
    expect(standartAdlari(null)).toEqual(TABAN_STANDART_ADLARI);
    expect(standartAdlari({ standartAdlari: { 'Islah (+QT)': { en: 'X' } } })['Islah (+QT)']).toEqual({ en: 'X' });
  });

  test('yazma: yeni nesne döner, iki ad boşsa satır silinir, öteki alanlar korunur', () => {
    const ayar = { surum: 1, listeler: { x: {} } };
    const y = standartAdiYaz(ayar, 'Islah (+QT)', { astm: 'QT-A', en: ' ' });
    expect(y).toEqual({ surum: 1, listeler: { x: {} }, standartAdlari: { 'Islah (+QT)': { astm: 'QT-A' } } });
    expect(ayar).toEqual({ surum: 1, listeler: { x: {} } });
    expect(standartAdiYaz(y, 'Islah (+QT)', {})).toEqual({ surum: 1, listeler: { x: {} }, standartAdlari: {} });
  });

  test('hızlı arama dönüşümü: eşli ad parantezdeki koda çevrilir; belirsiz ve boşluklu ad çevrilmez', () => {
    expect(esliAdlariCoz('C45 cubuk 50 qt-e', ADLAR)).toBe('C45 cubuk 50 +QT');
    expect(esliAdlariCoz('C45 QT-A', ADLAR)).toBe('C45 +QT');
    expect(esliAdlariCoz('C45 x1', ADLAR)).toBe('C45 Yalnız ASTM');
    expect(esliAdlariCoz('C45 T6', ADLAR)).toBe('C45 Aynı ad');
    const belirsiz = { 'Durum A (KA)': { en: 'ORTAK' }, 'Durum B (KB)': { en: 'ORTAK' }, 'Durum C (KC)': { astm: 'iki kelime' } };
    expect(esliAdlariCoz('C45 ortak iki kelime', belirsiz)).toBe('C45 ortak iki kelime');
    expect(esliAdlariCoz('C45 QT-E', {})).toBe('C45 QT-E');
  });
});

describe('2117 taban tablo ve listeler', () => {
  test('bir sınıfın durum listesinde ve bir ailenin işlem listesinde iki değer aynı etiketi almaz (iki standartta da)', () => {
    const cakisan: string[] = [];
    const bak = (yer: string, l: readonly unknown[]) => {
      for (const st of ['astm', 'en'] as const) {
        const gor = new Map<string, string>();
        for (const v of l.map(String)) {
          const e = secenekEtiketleri(l.map(String), TABAN_STANDART_ADLARI, st).get(v)!;
          if (gor.has(e)) cakisan.push(`${yer} ${st}: ${gor.get(e)!} / ${v}`);
          gor.set(e, v);
        }
      }
    };
    for (const [fk, f] of Object.entries(FAMS)) {
      for (const o of f.opts) {
        if (o.k !== 'durum' && o.k !== 'islem') continue;
        if (o.from) for (const [ck, c] of Object.entries(f.classes)) bak(`${fk}.${ck}.${o.k}`, (c[o.from] as unknown[] | undefined) ?? []);
        else bak(`${fk}.${o.k}`, o.opts ?? []);
      }
    }
    expect(cakisan).toEqual([]);
  });
});

describe('2117-1 b kartın standardı', () => {
  test('kart adı ve kodu durum/işlem standardından bağımsızdır (karşılığı olmayan kalitede Logo ad güncellemesi tetiklenmez)', () => {
    const ortam = ortamKur(ORNEK_AYAR);
    const b = kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
    const d = { ...newDraft(b), fam: 'metal', cls: 'islah', grade: 'C45', form: 'cubuk', dims: { d: 50, l: 1000 }, opts: { durum: 'Islah (+QT)', islem: ['Pasivasyon'] } } as KartKaydi;
    const en = { ...d, standart: 'en' } as KartKaydi;
    expect(finalAd(en, b)).toBe(finalAd(d, b));
    expect(autoKod(en, b)).toBe(autoKod(d, b));
    expect(finalAd(d, b)).toContain('Islah (+QT)');
  });

  test('3633 kalite adı: ASTM karşılığı varsa seçili ASTM ile o yazılır; EN, karşılığı olmayan kalite ve standardı seçilmemiş eski kart kendi adıyla kalır; kod ve mükerrer anahtarı değişmez', () => {
    const ortam = ortamKur(ORNEK_AYAR);
    const b = kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
    const taban = { ...newDraft(b), fam: 'metal', cls: 'karbon', grade: 'S235', form: 'levha', dims: { t: 10, w: 1000, l: 2000 } } as KartKaydi;
    const astm = { ...taban, standart: 'astm' } as KartKaydi;
    const en = { ...taban, standart: 'en' } as KartKaydi;
    const eski = { ...taban } as Record<string, unknown>;
    delete eski['standart'];
    const e = eski as unknown as KartKaydi;
    // S235JR'nin ASTM karşılığı yakın eşdeğerdir (≈ A36): ASTM seçiliyken de kendi adı kalır.
    expect(finalAd(astm, b)).toContain('S235JR');
    expect(finalAd(astm, b)).not.toContain('A36');
    expect(finalAd(en, b)).toContain('S235JR');
    // Kesin karşılıkta (A536 60-40-18) ASTM seçiliyken ASTM adı yazılır.
    const gjs = { ...taban, cls: 'dokme', grade: 'GJS400', form: 'cubuk', dims: { d: 50, l: 1000 } } as KartKaydi;
    expect(finalAd({ ...gjs, standart: 'astm' } as KartKaydi, b)).toContain('ASTM A536 60-40-18');
    expect(finalAd({ ...gjs, standart: 'en' } as KartKaydi, b)).not.toContain('ASTM A536');
    // Eski kartın adı bugünkü hâliyle kalır: Logo ad güncellemesi kendiliğinden tetiklenmez.
    expect(finalAd(e, b)).toBe(finalAd(en, b));
    expect(finalAd(e, b)).not.toContain('ASTM');
    expect(autoKod(astm, b)).toBe(autoKod(en, b));
    expect(autoKod(e, b)).toBe(autoKod(en, b));
    expect(kartAnahtari(astm, b)).toBe(kartAnahtari(en, b));
    expect(kartAnahtari(e, b)).toBe(kartAnahtari(en, b));
  });

  test('kaliteAdi ve standartTercihi', () => {
    const g = { ad: 'S235JR', eq: { ASTM: '≈ A36', 'W.Nr': '1.0038' } };
    expect(kaliteAdi(g, 'astm')).toBe('S235JR');
    expect(kaliteAdi(g, 'en')).toBe('S235JR');
    expect(kaliteAdi(g, null)).toBe('S235JR');
    expect(kaliteAdi({ ad: 'C45', eq: { 'AISI/SAE': '1045' } }, 'astm')).toBe('C45');
    expect(kaliteAdi({ ad: 'X' }, 'astm')).toBe('X');
    const ortak = new Set(['a572 gr.50']);
    expect(kaliteAdi({ ad: 'S355J2', eq: { ASTM: '≈ A572 Gr.50' } }, 'astm', ortak)).toBe('S355J2');
    expect(kaliteAdi({ ad: 'S235JR', eq: { ASTM: '≈ A36' } }, 'astm', ortak)).toBe('S235JR');
    expect(kaliteAdi({ ad: 'X1', eq: { ASTM: 'A36' } }, 'astm', ortak)).toBe('ASTM A36');
    expect(kaliteAdi({ ad: 'X1', eq: { ASTM: 'A36' } }, 'en', ortak)).toBe('X1');
    expect(kaliteAdi({ ad: 'X1', eq: { ASTM: 'A36' } }, 'astm', new Set(['a36']))).toBe('X1');
    expect(standartTercihi({})).toBeNull();
    expect(standartTercihi({ standart: 'xx' })).toBeNull();
    expect(standartTercihi({ standart: 'astm' })).toBe('astm');
    expect(standartTercihi({ standart: 'en' })).toBe('en');
    expect(standartEtiketi('Islah (+QT)', ADLAR, null)).toBe('QT-A (QT-E)');
    expect(standartEtiketi('Yalnız ASTM', ADLAR, null)).toBe('X1');
  });

  test('standardı seçilmemiş eski kartta açıklama ham değeri, Standart satırı özgün sırayı yazar; seçilmiş kartta seçili ad ve taraf sırası', () => {
    const ortam = ortamKur(ORNEK_AYAR);
    const b = kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
    const taban = { ...newDraft(b), fam: 'metal', cls: 'islah', grade: 'C45', form: 'cubuk', dims: { d: 50, l: 1000 }, opts: { durum: 'Islah (+QT)' }, stds: ['ASTM A29/A29M', 'EN 10083-2'] } as KartKaydi;
    const eski = { ...taban } as Record<string, unknown>;
    delete eski['standart'];
    const ac = (x: unknown) => kartOzeti(x as KartKaydi, b);
    expect(ac(eski).aciklama_2).toContain('Islah (+QT)');
    const sirali = (x: unknown) => finalStd(x as KartKaydi, b);
    expect(sirali(eski)).toBe('EN 10083-2 / ASTM A29/A29M');
    expect(sirali({ ...taban, standart: 'astm' }).startsWith('ASTM')).toBe(true);
    expect(sirali({ ...taban, standart: 'en' }).startsWith('EN')).toBe(true);
    expect(ac({ ...taban, standart: 'astm' }).aciklama_2).toContain('Quenched and tempered');
    expect(ac({ ...taban, standart: 'en' }).aciklama_2).toContain('+QT');
  });
});

describe('2117 arama yerleri', () => {
  const KARTLAR: KatalogKarti[] = ORNEK_KARTLAR.satirlar.flatMap((s) => (s.kayit ? [{ kimlik: s.kimlik, no: s.no, surum: s.surum, kayit: s.kayit as unknown as KartKaydi }] : []));
  const kart = (opts: Record<string, unknown>): KatalogKarti => ({ ...KARTLAR[0]!, kimlik: 'k-durum', kayit: { ...KARTLAR[0]!.kayit, opts } });

  test('katalog araması kartın durum ve işlem değerini ve eşli adlarını bulur (izinli); eşleşmeyen ad bulmaz (reddedilen)', () => {
    const k = kart({ durum: 'Islah (+QT)', islem: ['Yalnız ASTM'] });
    expect(metinListesi([k], 'qt-e', ADLAR).map((x) => x.kimlik)).toEqual(['k-durum']);
    expect(metinListesi([k], 'x1', ADLAR).map((x) => x.kimlik)).toEqual(['k-durum']);
    expect(metinListesi([k], 'Islah', ADLAR).map((x) => x.kimlik)).toEqual(['k-durum']);
    expect(metinListesi([k], 'qt-e')).toEqual([]);
    expect(metinListesi([k], 'zz-yok', ADLAR)).toEqual([]);
  });

  test('hızlı arama ayrıştırması ayardaki eşli adla durumu seçer; ayarsız aynı metin seçmez', () => {
    const b = (malzeme: Record<string, unknown>) => {
      const ortam = ortamKur({ ...ORNEK_AYAR, malzeme: { surum: 1, ...malzeme } });
      return kuralBaglami({ ortam, kartlar: KARTLAR, kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
    };
    const esli = metinAyristir('C45 cubuk 50 QT-E', b({ standartAdlari: { 'Islah (+QT)': { en: 'QT-E' } } }));
    expect(esli.opts).toMatchObject({ durum: 'Islah (+QT)' });
    const ayarsiz = metinAyristir('C45 cubuk 50 QT-E', b({}));
    expect(ayarsiz.opts.durum).toBeUndefined();
  });
});

describe('3633 kalite ve norm karşılıkları seçili standarda göre sıralanır', () => {
  test('taraf tanıma: ASTM ailesi, EN ailesi, öteki tarafsız', () => {
    for (const x of ['ASTM A29', 'AISI/SAE', 'UNS', 'AMS 6370', 'AA', 'ASTM D1418']) expect(standartTarafi(x), x).toBe('astm');
    for (const x of ['EN 10083-3', 'EN kısa ad', 'EN numara', 'W.Nr']) expect(standartTarafi(x), x).toBe('en');
    for (const x of ['DIN (eski)', 'JIS', 'GB', 'ISO', 'Ticari adlar']) expect(standartTarafi(x), x).toBeNull();
  });
  test('seçili taraf önce, tarafsız sonra, öteki taraf en sonda; hiçbir karşılık düşmez', () => {
    const eq = { 'W.Nr': '1.0503', UNS: 'G10450', JIS: 'S45C', 'AISI/SAE': '1045', 'EN kısa ad': 'C45' };
    expect(Object.keys(esdegerSirala(eq, 'astm'))).toEqual(['UNS', 'AISI/SAE', 'JIS', 'W.Nr', 'EN kısa ad']);
    expect(Object.keys(esdegerSirala(eq, 'en'))).toEqual(['W.Nr', 'EN kısa ad', 'JIS', 'UNS', 'AISI/SAE']);
    expect(tarafSirala(['EN 10083-3', 'ASTM A29', 'ISO 683'], 'astm', (x) => x)).toEqual(['ASTM A29', 'ISO 683', 'EN 10083-3']);
  });
  test('ana norm: seçili tarafın normu, yoksa kalitenin ana normu', () => {
    const g = { std: 'EN 10083-2', stds: ['EN 10083-2', 'ASTM A29/A29M', 'SAE J403'] };
    expect(anaNorm(g, 'astm')).toBe('ASTM A29/A29M');
    expect(anaNorm(g, 'en')).toBe('EN 10083-2');
    expect(anaNorm({ std: 'MIL-DTL-12560', stds: ['MIL-DTL-12560'] }, 'en')).toBe('MIL-DTL-12560');
    expect(anaNorm({ std: 'X 1' }, 'astm')).toBe('X 1');
    expect(anaNorm({}, 'astm')).toBe('');
  });
  test('sınıflandırma gerçek norm listesiyle: her norm bilinen bir tarafa ya da tarafsıza düşer, ASTM ve EN ile başlayanlar yanlış tarafa düşmez', async () => {
    const tum = new Set<string>();
    for (const f of Object.values(FAMS as Record<string, { classes: Record<string, { std?: string; grades: { std?: string; stds?: string[] }[] }> }>)) {
      for (const c of Object.values(f.classes)) {
        if (c.std) tum.add(c.std);
        for (const g of c.grades) { if (g.std) tum.add(g.std); for (const x of g.stds ?? []) tum.add(x); }
      }
    }
    expect(tum.size).toBeGreaterThan(50);
    for (const n of tum) {
      const t = standartTarafi(n);
      if (/^ASTM\b/.test(n)) expect(t, n).toBe('astm');
      if (/^EN\b/.test(n)) expect(t, n).toBe('en');
      if (t === 'en') expect(/^(EN\b|W\.Nr)/.test(n), n).toBe(true);
      if (t === null) expect(/\b(ASTM|EN|AMS|SAE|AISI|UNS)\b/.test(n), `tarafsız norm iki tarafı da anıyor: ${n}`).toBe(false);
    }
  });
  test('gerçek kalite listesinde ASTM seçiliyken yalnız kesin karşılıklar değişir ve hiçbir iki kalite aynı adı almaz', () => {
    const ortak = ortakAstmKarsiliklari(FAMS as never);
    const adlar = new Map<string, string>();
    let kesin = 0, yakin = 0;
    for (const f of Object.values(FAMS as unknown as Record<string, { classes: Record<string, { grades: { kod: string; ad: string; eq?: Record<string, string> }[] }> }>)) {
      for (const c of Object.values(f.classes)) for (const g of c.grades) {
        const ad = kaliteAdi(g, 'astm', ortak);
        const e = g.eq?.['ASTM'];
        if (e?.trim().startsWith('≈')) { yakin++; expect(ad, g.kod).toBe(g.ad); }
        else if (e) { if (ad !== g.ad) { kesin++; expect(ad).toBe(`ASTM ${e.trim()}`); } }
        expect(adlar.has(ad), `${ad} (${g.kod}) ile ${adlar.get(ad) ?? ''}`).toBe(false);
        adlar.set(ad, g.kod);
      }
    }
    expect(kesin + yakin).toBeGreaterThan(0);
  });
  test('ortak karşılık kümesi sonradan eklenen kaliteyle yenilenir', () => {
    const a = { f: { classes: { c: { grades: [{ ad: 'A1', eq: { ASTM: 'A36' } }] as { ad: string; eq?: Record<string, string> }[] } } } };
    expect(ortakAstmKarsiliklari(a).has('a36')).toBe(false);
    a.f.classes.c.grades.push({ ad: 'A2', eq: { ASTM: 'A36' } });
    const k = ortakAstmKarsiliklari(a);
    expect(k.has('a36')).toBe(true);
    expect(kaliteAdi(a.f.classes.c.grades[0]!, 'astm', k)).toBe('A1');
  });
});

describe('4355: kaliteye göre standart adı (17-4PH Condition A)', () => {
  const AT = 'Çözeltiye alınmış (+AT)';
  test('çökelme sertleşen paslanmazda ASTM adı Condition A, östenitikte solution annealed; EN iki durumda +AT', () => {
    for (const k of ['174PH', '155PH', '138MO', '177PH']) {
      expect(standartEtiketi(AT, standartAdlari(null, k), 'astm'), k).toBe('Condition A');
      expect(standartEtiketi(AT, standartAdlari(null, k), 'en'), k).toBe('+AT');
    }
    expect(standartEtiketi(AT, standartAdlari(null, '316L'), 'astm')).toBe('Solution annealed');
    expect(standartEtiketi(AT, standartAdlari(null), 'astm')).toBe('Solution annealed');
    // Standardı seçilmemiş eski kart: ASTM adı önce, EN parantezde.
    expect(standartEtiketi(AT, standartAdlari(null, '174PH'), null)).toBe('Condition A (+AT)');
  });

  test('yöneticinin Ayarlar düzeltmesi kalite adının da üstündedir', () => {
    const ayar = { standartAdlari: { [AT]: { astm: 'ORN-AD', en: '+AT' } } };
    expect(standartEtiketi(AT, standartAdlari(ayar, '174PH'), 'astm')).toBe('ORN-AD');
  });

  test('katalog araması Condition A ile çözeltiye alınmış kartı bulur', () => {
    expect(aramaMetinleri([AT], standartAdlari(null))).toContain('Condition A');
  });

  test('EN 10088-3 +P sınıfları ASTM A564 en az değerleriyle aynı: H1025 +P1070, H1100 +P960, H1150 +P930, H1150M +P800', () => {
    const a = standartAdlari(null, '174PH');
    expect(a['Çökelme sertleştirilmiş (H1025)']?.en).toBe('+P1070');
    expect(a['Çökelme sertleştirilmiş (H1100)']?.en).toBe('+P960');
    expect(a['Çökelme sertleştirilmiş (H1150)']?.en).toBe('+P930');
    expect(a['Çökelme sertleştirilmiş (H1150M)']?.en).toBe('+P800');
  });
});

describe('4355-2 a: kalan ad düzeni (yalnız gösterim, kart değeri değişmez)', () => {
  test('normalize hadde EN adı yalnız simge; STA uzun adıyla', () => {
    expect(standartEtiketi('Normalize hadde (+N)', standartAdlari(null), 'en')).toBe('+N');
    expect(standartEtiketi('Çözeltiye alınmış + yaşlandırılmış (STA)', standartAdlari(null), 'astm')).toBe('Solution treated and aged (STA)');
  });

  test('bakır EN 1173 sertlik kodu ASTM H04 ile karışmaz', () => {
    const a = standartAdlari(null, 'CUETP', 'bakir');
    expect(standartEtiketi('H040', a, 'en')).toBe('H040 (en az 40 HV)');
    expect(standartEtiketi('H04 (sert)', a, 'astm')).toBe('H04');
  });

  test('15-5PH ve 13-8Mo H durumlarında EN 10088-3 +P adı yok; 17-4PH\'de var', () => {
    for (const k of ['155PH', '138MO']) {
      const a = standartAdlari(null, k, 'paslanmaz');
      for (const h of ['H1025', 'H1100', 'H1150', 'H1150M']) {
        expect(a[`Çökelme sertleştirilmiş (${h})`], `${k} ${h}`).toEqual({ astm: h });
        expect(standartEtiketi(`Çökelme sertleştirilmiş (${h})`, a, 'en'), `${k} ${h}`).toBe(h);
      }
    }
    expect(standartEtiketi('Çökelme sertleştirilmiş (H1025)', standartAdlari(null, '174PH', 'paslanmaz'), 'en')).toBe('+P1070');
  });

  test('+SR yalnız çelikte; titanyum, nikel, refrakter, dökme demir ve kobaltta EN adı yok', () => {
    for (const s of ['titanyum', 'nikel', 'refrakter', 'dokme', 'kobalt']) {
      expect(standartEtiketi('Gerilim giderilmiş', standartAdlari(null, null, s), 'en'), s).toBe('Stress relieved');
    }
    expect(standartEtiketi('Gerilim giderilmiş', standartAdlari(null, null, 'islah'), 'en')).toBe('+SR');
  });

  test('kartın ad, açıklama, föy ve saha satırlarında da sınıf katmanı geçer: dökme demir EN kartta +SR yazılmaz', () => {
    const ortam = ortamKur(ORNEK_AYAR);
    const b = kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
    const kart = (cls: string, grade: string) => ({ ...newDraft(b), fam: 'metal', cls, grade, form: 'cubuk', dims: { d: 50, l: 1000 }, opts: { durum: 'Gerilim giderilmiş' }, standart: 'en' }) as KartKaydi;
    const metin = (k: KartKaydi) => {
      const o = kartOzeti(k, b);
      return [o.aciklama_1, o.aciklama_2, o.aciklama_3, finalAd(k, b), JSON.stringify(foyVerisi(k, b)), JSON.stringify(sahaSatirlari(k, b))].join(' | ');
    };
    const saha = (k: KartKaydi) => sahaSatirlari(k, b).find(([a]) => a === 'Durum')?.[1];
    expect(saha(kart('dokme', 'GJS500'))).toBe('Stress relieved');
    const foyDurum = (k: KartKaydi) => JSON.stringify(foyVerisi(k, b).bolumler.find((x) => x.baslik === 'Durum ve işlem'));
    expect(foyDurum(kart('dokme', 'GJS500'))).toContain('Stress relieved');
    expect(foyDurum(kart('dokme', 'GJS500'))).not.toContain('+SR');
    expect(metin(kart('dokme', 'GJS500'))).toContain('Stress relieved');
    expect(metin(kart('dokme', 'GJS500'))).not.toContain('+SR');
    expect(metin(kart('karbon', 'S690QL'))).toContain('+SR');
  });

  test('17-4PH kalitesinin ana normu ASTM A564; standardı seçilmemiş kartta norm satırı boş kalmaz', () => {
    const ortam = ortamKur(ORNEK_AYAR);
    const b = kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
    const k = { ...newDraft(b), fam: 'metal', cls: 'paslanmaz', grade: '174PH', form: 'cubuk', dims: { d: 50, l: 1000 }, opts: {}, stds: [] } as unknown as KartKaydi;
    expect(finalStd(k, b)).toBe('ASTM A564/A564M');
  });

  test('her metal sınıfının durum değeri ASTM ya da EN seçili kartta bir standart adı alır (alüminyum ve magnezyum temper kodu kendisidir)', () => {
    const adsiz: string[] = [];
    for (const [ck, c] of Object.entries(FAMS.metal!.classes)) {
      if (ck === 'aluminyum' || ck === 'aldokum' || ck === 'magnezyum' || ck === 'cinko' || ck === 'wha') continue;
      const a = standartAdlari(null, null, ck);
      for (const d of c.durum ?? []) if (!a[d] && !/^R\d+$/.test(d)) adsiz.push(`${ck}: ${d}`);
    }
    expect(adsiz).toEqual([]);
  });
});
