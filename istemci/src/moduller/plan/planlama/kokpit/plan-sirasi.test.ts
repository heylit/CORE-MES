import { describe, expect, it } from 'vitest';
import type { PlanlamaCalismasi } from '../tipler.ts';
import type { KokpitEmri, KokpitIsi } from './kurallar.ts';
import {
  basaAl, elleSira, elleSirayiKaldir, emirBilgileri, emirTasi, kartTasi, ortadanKisalt, satirYonu, secimEmirleri, secimOzeti, siraDegeri, siraIpucu, birakYazisi, siraSatirlari, siraliKartlar, takvimMetni, yonKomutlari,
  type SiraSatiri,
} from './plan-sirasi.ts';
import { siraKartlari, type SiraKarti } from './yerlestirme.ts';

// 4211 plan sırası kuralları. Uydurma örnek (ORN-): ORN-SP-1 (A1, A2), ORN-SP-2 (B1), siparişsiz C1, plansız D1.
const emir = (id: string, ek: Partial<KokpitEmri> = {}): KokpitEmri => ({ id, no: `ORN-UE-${id}`, urun: `ORN-Mil ${id}`, adet: 10, termin: 100, bitis: 50, durum: 'iyi', gecikme: null, adimlar: [{ id: `${id}.10`, ad: 'Torna', adaylar: ['T1'] }], ...ek });
const isi = (id: string, S: number): KokpitIsi => ({ id, job: id.split('.')[0] ?? '', ad: 'Torna', m: 'T1', S, C: S + 4, basladi: false, fason: false, kilitli: false, sira: 0 });
const A1 = emir('A1'), A2 = emir('A2', { termin: null }), B1 = emir('B1'), C1 = emir('C1'), D1 = emir('D1', { durum: 'plansiz', bitis: null });
const kart = (kok: string, emirler: KokpitEmri[], siparis: string | null): SiraKarti => ({ kok, siparis: siparis ? { no: siparis, musteri: 'ORN-Musteri' } : null, emirler, termin: 100, adim: emirler.length, yerlesen: emirler.length, durum: 'iyi' } as SiraKarti);
const KARTLAR = [kart('sp:1', [A1, A2], 'ORN-SP-1'), kart('sp:2', [B1], 'ORN-SP-2'), kart('C1', [C1], null), kart('D1', [D1], null)];
// Planda: C1 en erken, sonra A2, B1, A1. D1 plansız.
const ISLER = { 'C1.10': isi('C1.10', 8), 'A2.10': isi('A2.10', 12), 'B1.10': isi('B1.10', 16), 'A1.10': isi('A1.10', 20) };
const c = (w: Record<string, unknown> = {}) => ({ w: { yon: 'ileri', ...w }, plan: {} }) as unknown as PlanlamaCalismasi;
const sk = (elle: string[] = []) => siraliKartlar(KARTLAR, ISLER, elle);
const kokler = (l: ReturnType<typeof sk>) => l.map((s) => s.k.kok);

describe('plan sırası: dizilim', () => {
  it('elle sıra yokken kartlar plandaki ilk başlangıca göre, plansız sonda; kartın emirleri de başlangıca göre', () => {
    const l = sk();
    expect(kokler(l)).toEqual(['C1', 'sp:1', 'sp:2', 'D1']);
    expect(l[1]!.emirler.map((e) => e.id)).toEqual(['A2', 'A1']);
    expect(l.map((s) => s.planli)).toEqual([true, true, true, false]);
  });

  it('elle sıradaki kart başa gelir ve elle işaretlenir; emirleri elle sırasıyla', () => {
    const l = sk(['B1', 'A1', 'A2']);
    expect(kokler(l)).toEqual(['sp:2', 'sp:1', 'C1', 'D1']);
    expect(l[1]!.emirler.map((e) => e.id)).toEqual(['A1', 'A2']);
    expect(l.map((s) => s.elle)).toEqual([true, true, false, false]);
  });

  it('satırlar (4361 b): sipariş satırı yok; siparişin emirleri "n.m" sırasıyla art arda, sipariş sütunda; siparişsiz tek emir kendi satırı; plansızın sırası yok', () => {
    const r = siraSatirlari(sk(), ISLER);
    expect(r.map((s) => [s.anahtar, s.sira])).toEqual([['k:C1', '1'], ['e:A2', '2.1'], ['e:A1', '2.2'], ['e:B1', '3.1'], ['k:D1', null]]);
    expect(r.find((s) => s.anahtar === 'e:A1')?.siparis).toEqual({ no: 'ORN-SP-1', musteri: 'ORN-Musteri' });
    expect(r.find((s) => s.anahtar === 'k:C1')?.siparis).toBeNull();
  });

  it('elle sıradaki tek emrin siparişi öğrenilince kart siparişe toplanır ve emrin yerinde durur; hiçbir şey taşınmadan sıra komutu çıkmaz (5121)', () => {
    const m = { emirler: [B1, A2, A1], isler: ISLER }; const elle = ['A1', 'B1'];
    const bag = (l: string[]) => Object.fromEntries(l.map((id) => [id, { siparis: '1', no: 'ORN-SP-1', musteri: 'ORN-Musteri', kalem: 1 }]));
    const once = siraliKartlar(siraKartlari(m, bag(['A2'])), ISLER, elle), sonra = siraliKartlar(siraKartlari(m, bag(['A1', 'A2'])), ISLER, elle);
    expect(once.map((s) => s.emirler.map((e) => e.id))).toEqual([['A1'], ['B1'], ['A2']]);
    expect(sonra.map((s) => s.emirler.map((e) => e.id))).toEqual([['A1', 'A2'], ['B1']]);
    expect(sonra.map((s) => s.elle)).toEqual([true, true]);
    expect(kartTasi(sonra, ISLER, sonra[0]!.k.kok, 0)).toBeNull();
  });

  it('çalışmadaki sıra okunur; geçersiz satır ve tekrar düşer', () => {
    expect(elleSira(c({ sira: ['A1', 3, 'A1', '', 'B1'] }))).toEqual(['A1', 'B1']);
    expect(elleSira(c())).toEqual([]);
  });
});

describe('plan sırası: taşıma komutu', () => {
  // Test1 4211-1: plansız emir sıraya girerse motor onu her şeyin önüne alırdı; sunucu yalnız çalışmada olmayanı düşürür.
  it('kartın plansız emri ne elle sıraya ne dizilecekler listesine girer (kart taşıma, başa alma)', () => {
    const F1 = emir('F1'), E1 = emir('E1', { durum: 'plansiz', bitis: null });
    const K = [kart('C1', [C1], null), kart('sp:3', [F1, E1], 'ORN-SP-3')];
    const I = { 'C1.10': isi('C1.10', 8), 'F1.10': isi('F1.10', 12) };
    const l = siraliKartlar(K, I, []);
    expect(kartTasi(l, I, 'sp:3', 0)).toEqual({ sira: ['F1', 'C1'], isler: ['C1', 'F1'] });
    const b = basaAl(l, I, new Set(['sp:3']));
    expect(b?.sira).toEqual(['F1', 'C1']);
    expect(b?.isler).not.toContain('E1');
  });

  it('kart taşınınca üstünden geçtikleri de elle sıraya girer: ötekilerin kendi aralarındaki sırası değişmez; aradakiler yeniden dizilir', () => {
    // [C1, sp:1, sp:2] -> sp:2 başa: arkasında C1 ve sp:1 bugünkü sırasıyla; dizilecekler üçünün emirleri.
    expect(kartTasi(sk(), ISLER, 'sp:2', 0)).toEqual({ sira: ['B1', 'C1', 'A2', 'A1'], isler: ['C1', 'A2', 'A1', 'B1'] });
    // C1 ikinci sıraya: C1 ve önündeki sp:1 elle sıraya girer.
    expect(kartTasi(sk(), ISLER, 'C1', 1)).toEqual({ sira: ['A2', 'A1', 'C1'], isler: ['C1', 'A2', 'A1'] });
  });

  it('önceden elle olanlar sırada kalır; yer değişmiyorsa ve kart zaten elle ise komut yok', () => {
    expect(kartTasi(sk(['B1']), ISLER, 'C1', 1)).toEqual({ sira: ['B1', 'C1'], isler: ['C1'] });
    expect(kartTasi(sk(['B1']), ISLER, 'sp:2', 0)).toBeNull();
    // Elle olmayan kartı yerinde kesinleştirmek de komuttur.
    expect(kartTasi(sk(), ISLER, 'C1', 0)).toEqual({ sira: ['C1'], isler: ['C1'] });
  });

  it('her taşımada taşınmayanların kendi aralarındaki sırası aynı kalır (baştan sona, sondan başa, ortadan)', () => {
    const planli = sk().filter((x) => x.planli).map((x) => x.k.kok);
    for (const kok of planli) for (let hedef = 0; hedef < planli.length; hedef += 1) {
      const y = kartTasi(sk(), ISLER, kok, hedef);
      const sonra = y === null ? sk() : sk(y.sira);
      expect(sonra.filter((x) => x.planli && x.k.kok !== kok).map((x) => x.k.kok), `${kok} -> ${String(hedef)}`).toEqual(planli.filter((x) => x !== kok));
      expect(sonra.findIndex((x) => x.k.kok === kok), `${kok} -> ${String(hedef)}`).toBe(hedef);
      // Üstünden geçilenler kurala bırakılmaz: yeniden dizilince başka başlasalar da yerleri aynı.
      const aradaki = planli.slice(Math.min(planli.indexOf(kok), hedef), Math.max(planli.indexOf(kok), hedef) + 1);
      expect(sonra.filter((x) => aradaki.includes(x.k.kok)).every((x) => x.elle), `${kok} -> ${String(hedef)}`).toBe(true);
    }
  });

  it('plansız kart taşınmaz', () => {
    expect(kartTasi(sk(), ISLER, 'D1', 0)).toBeNull();
  });

  it('emir kendi kartında taşınır; kart bulunduğu yere kadar olanlarla elle sıraya girer', () => {
    expect(emirTasi(sk(), ISLER, 'A1', 0)).toEqual({ sira: ['C1', 'A1', 'A2'], isler: ['A2', 'A1'] });
    expect(emirTasi(sk(), ISLER, 'A2', 0)).toBeNull();
  });

  it('seçilenleri başa al; elle sırayı kaldır', () => {
    expect(basaAl(sk(), ISLER, new Set(['sp:2', 'sp:1']))).toEqual({ sira: ['A2', 'A1', 'B1', 'C1'], isler: ['C1', 'A2', 'A1', 'B1'] });
    expect(basaAl(sk(['B1']), ISLER, new Set(['sp:2']))).toBeNull();
    // Test 4361: elle sırada önde duran seçilmemiş sipariş, seçilenin arkasına geçer.
    expect(basaAl(sk(['C1']), ISLER, new Set(['sp:1']))?.sira).toEqual(['A2', 'A1', 'C1']);
    expect(elleSirayiKaldir(sk(['B1', 'C1']), ISLER)).toEqual({ sira: [], isler: ['B1', 'C1'] });
    expect(elleSirayiKaldir(sk(), ISLER)).toBeNull();
  });

  it('ipucu yeni sırayı ve yeniden dizilecekleri söyler', () => {
    expect(siraIpucu(sk(), 'sp:2', 0)).toBe('ORN-SP-2 1. sıraya geçer; aradaki 2 sipariş yeniden dizilir. Başlamış ve kilitli iş yerinde kalır.');
    expect(siraIpucu(sk(), 'C1', 0)).toBe('ORN-UE-C1 yeri aynı, 1. sırada sabit kalır.');
  });
  it('imleç yazısı kısadır: yeni sıra ve siparişle birlikte giden emir sayısı', () => {
    expect([birakYazisi(sk(), 'sp:1', 2), birakYazisi(sk(), 'sp:2', 0), birakYazisi(sk(), 'C1', 0), birakYazisi(sk(['C1']), 'C1', 0), birakYazisi(sk(), 'YOK', 0)])
      .toEqual(['3. sıraya geçer, siparişin 2 emri birlikte', '1. sıraya geçer', 'Yeri aynı, 1. sırada sabit kalır', 'Yeri değişmez', '']);
  });
});

describe('plan sırası: yön ve seçim', () => {
  it('satırın yönü emirlerinden: aynıysa o, değilse karışık', () => {
    expect(satirYonu(c(), [A1, A2])).toBe('plan');
    expect(satirYonu(c({ yonEmir: { A1: 'geri' } }), [A1, A2])).toBe('karisik');
    expect(satirYonu(c({ yonEmir: { A1: 'geri', A2: 'geri' } }), [A1, A2])).toBe('geri');
  });

  it('siparişe verilen yön emirlerine geçer; yönü zaten o olan yazılmaz; terminsize Geri verilmez', () => {
    expect(yonKomutlari(c({ yonEmir: { A1: 'geri' } }), [A1, A2], 'geri')).toEqual({ komutlar: [], terminsiz: 1 });
    expect(yonKomutlari(c(), [A1, A2], 'ileri')).toEqual({ komutlar: [{ tur: 'yon', emirId: 'A1', yon: 'ileri' }, { tur: 'yon', emirId: 'A2', yon: 'ileri' }], terminsiz: 0 });
    expect(yonKomutlari(c({ yonEmir: { A1: 'geri' } }), [A1], 'plan').komutlar).toEqual([{ tur: 'yon', emirId: 'A1', yon: 'plan' }]);
  });

  it('seçim: her satır kendi emrini seçer; özet emir sayar', () => {
    const r = siraSatirlari(sk(), ISLER);
    expect(secimEmirleri(r, new Set(['e:A1', 'k:C1'])).map((e) => e.id)).toEqual(['C1', 'A1']);
    expect(secimOzeti(r, new Set(['e:B1', 'e:A1']))).toBe('2 emir seçili');
  });
});

describe('plan sırası 4361', () => {
  it('aynı ana emrin partileri yan yana; öbeğin yeri ilk partisinin yeri; ters sırada da yan yana', () => {
    const P1 = emir('P1', { no: 'ORN-UE-P/1' }), X = emir('X'), P2 = emir('P2', { no: 'ORN-UE-P/2' });
    const K = [kart('sp:9', [P1, X, P2], 'ORN-SP-9')];
    const I = { 'P1.10': isi('P1.10', 8), 'X.10': isi('X.10', 10), 'P2.10': isi('P2.10', 12) };
    expect(siraliKartlar(K, I, [])[0]!.emirler.map((e) => e.id)).toEqual(['P1', 'P2', 'X']);
    expect(siraliKartlar(K, I, ['P2', 'X', 'P1'])[0]!.emirler.map((e) => e.id)).toEqual(['P2', 'P1', 'X']);
    const r = siraSatirlari(siraliKartlar(K, I, []), I);
    expect(r.map((x) => [x.anahtar, x.sira, x.bilgi.anaEmir])).toEqual([['e:P1', '1.1', 'ORN-UE-P'], ['e:P2', '1.2', 'ORN-UE-P'], ['e:X', '1.3', null]]);
  });

  it('emir bilgileri: tür, ana emir, malzeme kodu ve adı, sipariş adedi, proje; çok katmanlı düğüm kökün sipariş ve projesini taşır, kodu boş', () => {
    const d = {
      emirler: { orders: [{ id: '7', no: 'ORN-UE-7', tur: 'seri', itemId: 'm1', parentId: null }, { id: '8', no: 'ORN-UE-7/1', tur: 'seri', itemId: 'm1', parentId: '7' }] },
      items: [{ id: 'm1', code: 'ORN-MM-1', name: 'ORN Mil' }],
      siparisBaglari: { 7: { miktar: '20.000' }, 8: { miktar: '20.000' } },
      emirProjeleri: { 7: { kod: 'ORN-PR', ad: 'ORN proje' } },
    };
    const b = emirBilgileri(d, [{ id: '8', no: 'ORN-UE-7/1', urun: 'ORN Mil' }, { id: '7-Y1', no: 'ORN-UE-7-Y1', urun: 'ORN Yarı mamul' }]);
    expect(b.get('8')).toEqual({ tur: 'seri', anaEmir: 'ORN-UE-7', kod: 'ORN-MM-1', ad: 'ORN Mil', siparisAdedi: '20.000', proje: null, takvim: null });
    expect(b.get('7-Y1')).toEqual({ tur: 'seri', anaEmir: null, kod: null, ad: 'ORN Yarı mamul', siparisAdedi: '20.000', proje: { kod: 'ORN-PR', ad: 'ORN proje' }, takvim: null });
    expect(emirBilgileri(null, [{ id: '9', no: 'ORN-UE-9', urun: '' }]).get('9')).toEqual({ tur: null, anaEmir: null, kod: null, ad: null, siparisAdedi: null, proje: null, takvim: null });
  });

  it('4371: dağıtılmamış takvim işareti emrin kendi satırında; çok katmanlı düğümde yok; metin kullanıcının yazdığı gibi', () => {
    const takvim = { ilkTermin: '2026-12-18', ilkAdet: 1250, satirSayisi: 2 };
    const b = emirBilgileri({ siparisBaglari: { 7: { miktar: '2000', takvim } } }, [{ id: '7', no: 'ORN-UE-7', urun: '' }, { id: '7-Y1', no: 'ORN-UE-7-Y1', urun: '' }]);
    expect([b.get('7')?.takvim, b.get('7-Y1')?.takvim]).toEqual([takvim, null]);
    expect(takvimMetni(takvim)).toBe('Teslim takvimi dağıtılmadı; ilk teslim 18.12.2026, 1.250 adet');
  });

  it('sıra değeri sayısal: 1.10, 1.9\'dan sonra; plansız null', () => {
    const s = (sira: string | null) => ({ sira }) as SiraSatiri;
    expect(siraDegeri(s('1.10'))! > siraDegeri(s('1.9'))!).toBe(true);
    expect(siraDegeri(s('2'))! > siraDegeri(s('1.10'))!).toBe(true);
    expect(siraDegeri(s(null))).toBeNull();
  });

  it('ortadan kısaltma: kısa no olduğu gibi; uzunda baş ve ayırt eden son kısım kalır', () => {
    expect(ortadanKisalt('ORN-UE-7/1')).toBe('ORN-UE-7/1');
    const k = ortadanKisalt('ORN_2030_001-ORN-MM-00001-30-01-004/2');
    expect(k.length).toBe(22);
    expect(k.startsWith('ORN_2030_')).toBe(true);
    expect(k.endsWith('30-01-004/2')).toBe(true);
  });
});
