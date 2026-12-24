import { describe, expect, it } from 'vitest';
import {
  IS_TURLERI, HAZIR_ISLEYICI_SURUMU, isleyiciDamgala, ortakKaydiKullanilir, KM_BAGSIZ_PLAN_KISA, asilacakEksikler, durduranlar, durdurulanMaddeler, eksikleGonderildi, gonderilemezMetni, type GondermeEtkileri, uyarilacakMaddeler, uyariylaGonderildi, sekmeHali, type Denetim, gerekceGecerli, PLAN_YOK_UYARISI, kmBagsizUyarisiGerekir, araNumuneSikligi, istasyonAyari, istasyonDenetimi, kalemBitti, kaliteAltGorunumu, paketDenetimi, planYokUyarisiGerekir, kodaUyanKalem, numuneOlaylari, olcuUygun, olcumYontemi, toplamaSirasi, torkUygun, yapistirilanKalemler, type DepoKalemi,
  IS_DURUMLARI_SIRASI, TAKIP_SUZGECLERI, isHali, suzgeceUyar,
} from './kurallar.ts';
import type { NumuneKurali, Pkg } from './tipler.ts';
import { GONDERME_MADDELERI } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import type { TerminalEtkisi } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { takimKullanimi } from './TakimKarti.tsx';

// İstasyon panellerinin eski ekranda satır içi olan hesapları (istasyonlar.ts DepoPanel, MontajPanel, KalitePanel; kurallar.ts ToolsCard).
// Beklenen değerler eski ifadelerden elle çıkarıldı. Kodlar uydurmadır.

const K = (id: string, code: string, qty: number, loc: string): DepoKalemi => ({ id, code, name: '', qty, unit: 'adet', loc });

describe('A2 istasyon paneli hesapları', () => {
  it('toplama: kalem bitti, okutulan kod, sıra', () => {
    const L = [K('a', 'AB 12', 3, 'B-02'), K('b', 'CD-7', 1, 'A-01'), K('c', 'CD-77', 2, 'A-03')];
    expect(kalemBitti(L[0]!, { a: 3 }, {})).toBe(true);
    expect(kalemBitti(L[0]!, { a: 2 }, {})).toBe(false);
    expect(kalemBitti(L[0]!, {}, { a: { at: 1, got: 0 } })).toBe(true);
    expect(kodaUyanKalem(L, ' ab12 ')?.id).toBe('a');
    expect(kodaUyanKalem(L, 'cd-77')?.id).toBe('c');
    // Tam eşleşme yoksa kodu içeren ilk kalem (eski ekranda da böyleydi).
    expect(kodaUyanKalem(L, 'LOT-CD-7-X')?.id).toBe('b');
    expect(kodaUyanKalem(L, 'XYZ')).toBeNull();
    const bitti = (it: DepoKalemi) => it.id === 'b';
    expect(toplamaSirasi(L, bitti).map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });

  it('tork ve ölçü toleransı sınırda kabul eder', () => {
    expect(torkUygun({ nm: 25, tol: 2 }, 27)).toBe(true);
    expect(torkUygun({ nm: 25, tol: 2 }, 27.01)).toBe(false);
    expect(torkUygun({ nm: 25, tol: 2 }, null)).toBe(false);
    expect(olcuUygun({ min: 9.9, max: 10.1 }, 10.1)).toBe(true);
    expect(olcuUygun({ min: 9.9, max: 10.1 }, 9.89)).toBe(false);
    expect([olcuUygun({ min: null, max: 1.6 }, 1.6), olcuUygun({ min: null, max: 1.6 }, 1.61), olcuUygun({ min: 7, max: null }, 1e6), olcuUygun({ min: 7, max: null }, 6.99)]).toEqual([true, false, true, false]);
    expect(olcumYontemi({ tool: 'CMM' })).toBe('cmm');
    expect(olcumYontemi({ tool: 'CMM', m: 'man' })).toBe('man');
    expect(olcumYontemi({ tool: 'Kumpas' })).toBe('man');
  });

  it('yapıştırılan satırlar: sekme ya da noktalı virgül, boş satır atlanır, miktar virgüllü olabilir', () => {
    let n = 0;
    const L = yapistirilanKalemler('K-1\tBir\t12\tadet\tB-02\n\nK-2;İki;2,5;kg\nK-3', () => 'k' + ++n);
    expect(L).toEqual([
      { id: 'k1', code: 'K-1', name: 'Bir', qty: 12, unit: 'adet', loc: 'B-02' },
      { id: 'k2', code: 'K-2', name: 'İki', qty: 2.5, unit: 'kg', loc: '' },
      { id: 'k3', code: 'K-3', name: '', qty: 1, unit: 'adet', loc: '' },
    ]);
  });

  it('takım ömrü: kullanılan, yüzde ve renk eşiği', () => {
    const t = { id: 't', life: 100, warnPct: 80 };
    expect(takimKullanimi(t, { good: 50, toolsAt: { t: 10 } })).toEqual({ kullanilan: 40, yuzde: 40, ton: 'run' });
    expect(takimKullanimi(t, { good: 90 })).toEqual({ kullanilan: 90, yuzde: 90, ton: 'hazard' });
    expect(takimKullanimi(t, { good: 150 })).toEqual({ kullanilan: 150, yuzde: 100, ton: 'stop' });
    expect(takimKullanimi(t, { good: 5, toolsAt: { t: 20 } }).kullanilan).toBe(0);
  });
});

describe('ara numune sıklığı işin adedini aşınca (700 a)', () => {
  it('sıklık adede eşit ya da büyükse işin ortasında bir kez; küçükse olduğu gibi; adet bilinmiyorsa olduğu gibi', () => {
    expect(araNumuneSikligi(50, 25)).toEqual({ n: 13, tek: true });
    expect(araNumuneSikligi(50, 49)).toEqual({ n: 25, tek: true });
    expect(araNumuneSikligi(50, 50)).toEqual({ n: 25, tek: true });
    expect(araNumuneSikligi(50, 51)).toEqual({ n: 50, tek: false });
    expect(araNumuneSikligi(25, 120)).toEqual({ n: 25, tek: false });
    expect(araNumuneSikligi(50, 1)).toEqual({ n: 1, tek: true });
    expect(araNumuneSikligi(50, 0)).toEqual({ n: 50, tek: false });
    expect(araNumuneSikligi(undefined, 30)).toEqual({ n: 15, tek: true });
  });
  it('önizleme terminalle aynı parçaları gösterir: adedi aşan sıklıkta ortada bir numune, tam katta son parça da', () => {
    const kurallar: NumuneKurali[] = [{ id: 'a', when: 'first', who: ['q'], items: 'all', gate: true }, { id: 'b', when: 'every', n: 50, who: ['op', 'q'], items: 'all' }];
    const ara = (hedef: number) => numuneOlaylari(kurallar, hedef, 30).filter((e) => e.ri === 1).map((e) => [e.at, e.who]);
    expect(ara(25)).toEqual([[13, 'op']]);
    expect(ara(50)).toEqual([[25, 'op']]);
    expect(ara(75)).toEqual([[50, 'op']]);
    expect(ara(100)).toEqual([[50, 'op'], [100, 'q']]);
  });
});

// 1307 b (kullanıcı teyidi 30.10): talaşlı işte kontrol planı eksik görevdir, gönderimi durdurmaz (uyarı onayı ister); kalite muayenesinde zorunlu.
describe('1307 b kontrol planı görevi', () => {
  const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] } as unknown as Parameters<typeof paketDenetimi>[1];
  const paket = (ek: Partial<Pkg>): Pkg => ({
    id: 'p1', no: 'IE-1', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme', rev: 'A', op: 'Op 10', machine: 'IST-1', target: 5, cycle: 1, due: '',
    priority: 'normal', material: '', note: '', files: [{ kind: 'pdf', name: 'a.pdf' }], primary: 'a.pdf', plan: [], steps: [{ id: 's', t: 'Bağla', d: '', r: true }],
    status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 1, by: 'Deneme', ...ek,
  }) as Pkg;
  const plan = (p: Pkg) => paketDenetimi(p, TESIS).find((x) => x.k === 'plan')!;

  it('talaşlıda plan yoksa madde eksik ama yumuşak; uyarı onayı gerekir', () => {
    expect(plan(paket({}))).toMatchObject({ ok: false, soft: true, d: PLAN_YOK_UYARISI });
    expect(planYokUyarisiGerekir(paket({}))).toBe(true);
    expect(planYokUyarisiGerekir(paket({ plan: [{ id: 1, nom: 'Ø20', tol: '', min: 19.9, max: 20.1, tool: '', freq: 'İlk parça' }] as Pkg['plan'] }))).toBe(false);
  });

  it('kalite muayenesinde plan zorunlu denetim maddesi kalır; planı boş paket hangi türde olursa olsun uyarı onayı ister (3701)', () => {
    // 4471: muayenede plan "Kontrol planı ya da numune planı yok" satırının etkisiyle; kurulum Uyarır, Durdurur seçilince durdurur.
    expect(plan(paket({ opType: 'kalite' }))).toMatchObject({ ok: false, soft: true, etki: 'gec', d: 'En az bir kontrol noktası' });
    expect(paketDenetimi(paket({ opType: 'kalite' }), TESIS, { 'gonderme-plan': 'durdur' }).find((x) => x.k === 'plan')).toMatchObject({ ok: false, soft: false });
    expect(plan(paket({ opType: 'boya' }))).toMatchObject({ ok: false, soft: true, d: PLAN_YOK_UYARISI });
    for (const opType of ['cnc', 'kalite', 'depo', 'boya', 'montaj', 'tesviye'] as const) {
      expect(planYokUyarisiGerekir(paket({ opType }))).toBe(true);
      expect(planYokUyarisiGerekir(paket({ opType, plan: [{ id: 1, nom: 'Ø20', tol: '', min: 19.9, max: 20.1, tool: '', freq: 'İlk parça' }] as Pkg['plan'] }))).toBe(false);
    }
  });
});

// 2012 a, 2026: tesviye iş türü; varsayılan kontrol listesi, boş liste yayını durdurmayan eksiktir.
describe('tesviye iş türü', () => {
  const paket = (st: Record<string, unknown>) => ({ id: 'p', opType: 'tesviye', st, target: 10, partNo: 'ORN', part: 'Örnek', no: 'UE-1', rev: 'A' }) as unknown as Pkg;
  it('varsayılan kontrol listesi ve denetim', () => {
    expect(IS_TURLERI.tesviye.tab).toBe('Kontrol listesi');
    expect(istasyonAyari(paket({})).checks).toEqual(['Çapak yok', 'Keskin kenar yok', 'Diş temiz']);
    expect(istasyonDenetimi(paket({}))).toEqual([{ k: 'st', ok: true, l: 'Kontrol listesi', d: '3 kontrol', soft: true }]);
    expect(istasyonDenetimi(paket({ checks: [] }))[0]!.ok).toBe(false);
  });
});

// 2011 a: kalite istasyonunda adımın operasyon tipi kodu alt görünümü seçer; başka istasyonda ve tanınmayan kodda seçilmez.
describe('kalite alt görünümü', () => {
  const paket = (opType: string, opTipi?: string) => ({ id: 'p', opType, ...(opTipi === undefined ? {} : { tmi: { emirId: 1, isEmriId: 2, opNo: 30, opTipi } }) }) as unknown as Pkg;
  it('GKK, GM ve KMM kalite istasyonunda alt görünüm seçer', () => {
    expect(kaliteAltGorunumu(paket('kalite', 'GKK'))).toBe('gkk');
    expect(kaliteAltGorunumu(paket('kalite', 'GM'))).toBe('gorsel');
    expect(kaliteAltGorunumu(paket('kalite', 'KMM'))).toBe('cmm');
  });
  it('kodsuz, tanınmayan kodlu ya da kalite dışı pakette alt görünüm yok', () => {
    expect(kaliteAltGorunumu(paket('kalite'))).toBeNull();
    expect(kaliteAltGorunumu(paket('kalite', 'SKK'))).toBeNull();
    expect(kaliteAltGorunumu(paket('kalite', 'constructor'))).toBeNull();
    expect(kaliteAltGorunumu(paket('cnc', 'KMM'))).toBeNull();
    expect(kaliteAltGorunumu(null)).toBeNull();
  });
});

// 3717: planın hiçbir ölçüsü Kalite Merkezi balonuna bağlı değilse numune Kalite Merkezi'ne açılmaz; paket denetiminde yumuşak satır ve yayın uyarısı.
describe('3717 Kalite Merkezi bağı', () => {
  const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] } as unknown as Parameters<typeof paketDenetimi>[1];
  const olcu = (ek: object = {}) => ({ id: 1, nom: 'Ø20', tol: '', min: 19.9, max: 20.1, tool: '', freq: 'İlk parça', ...ek });
  const paket = (plan: object[]): Pkg => ({
    id: 'p1', no: 'IE-1', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme', rev: 'A', op: 'Op 10', machine: 'IST-1', target: 5, cycle: 1, due: '',
    priority: 'normal', material: '', note: '', files: [{ kind: 'pdf', name: 'a.pdf' }], primary: 'a.pdf', plan, steps: [{ id: 's', t: 'Bağla', d: '', r: true }],
    status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 1, by: 'Deneme',
  }) as unknown as Pkg;
  const satir = (p: Pkg) => paketDenetimi(p, TESIS).find((x) => x.l === 'Kontrol planı Kalite Merkezi\'ne bağlı');

  it('bağ yalnız pozitif tam sayı balon kimliğidir: 0, negatif, kesirli ve metin bağ sayılmaz', () => {
    expect(kmBagsizUyarisiGerekir(paket([olcu()]))).toBe(true);
    for (const kimlik of [0, -3, 1.5, '71', null]) expect(kmBagsizUyarisiGerekir(paket([olcu({ kmBalon: kimlik })])), String(kimlik)).toBe(true);
    expect(kmBagsizUyarisiGerekir(paket([olcu({ kmBalon: 71 })]))).toBe(false);
    expect(kmBagsizUyarisiGerekir(paket([olcu(), olcu({ id: 2, kmBalon: 72 })]))).toBe(false);
    expect(kmBagsizUyarisiGerekir(paket([]))).toBe(false);
  });

  it('paket denetiminde yumuşak satır yalnız bağsız planda eklenir ve gönderimi durdurmaz', () => {
    expect(satir(paket([olcu()]))).toMatchObject({ ok: false, soft: true, d: KM_BAGSIZ_PLAN_KISA });
    expect(satir(paket([olcu({ kmBalon: 71 })]))).toBeUndefined();
    expect(satir(paket([]))).toBeUndefined();
  });
});

describe('4471 gönderirken eksik bilgi (Üretim kuralları satırı)', () => {
  const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] } as unknown as Parameters<typeof paketDenetimi>[1];
  const paket = (ek: Partial<Pkg>): Pkg => ({
    id: 'p1', no: 'IE-1', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme', rev: 'A', op: 'Op 10', machine: 'IST-1', target: 5, cycle: 1, due: '',
    priority: 'normal', material: '', note: '', files: [{ kind: 'pdf', name: 'a.pdf' }], primary: 'a.pdf', plan: [], steps: [{ id: 's', t: 'Bağla', d: '', r: true }],
    status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 1, by: 'Deneme', ...ek,
  }) as Pkg;
  const HEPSI = (e: TerminalEtkisi): GondermeEtkileri => Object.fromEntries(GONDERME_MADDELERI.map((m) => [m, e]));
  const v = (p: Pkg, e: GondermeEtkileri = {}) => paketDenetimi(p, TESIS, e);
  const asilacak = (p: Pkg, e: GondermeEtkileri = HEPSI('sor')) => asilacakEksikler(v(p, e));

  it('kurulum Uyarır: eksik madde durdurmaz, uyarı olarak gider; istasyon ve rota her etkide durur', () => {
    expect(durduranlar(v(paket({ primary: null, steps: [], target: 0 })))).toEqual([]);
    expect(uyarilacakMaddeler(v(paket({ primary: null, steps: [] })))).toEqual(['Teknik resim', 'Operasyon adımı']);
    expect(durduranlar(v(paket({ machine: '' }))).map((x) => x.l)).toEqual(['İstasyon seçildi']);
  });

  it('Gerekçeyle geç: madde adları sunucunun istediği adlarla döner; madde dışı engel varsa null', () => {
    expect(asilacak(paket({}))).toBeNull();
    expect(asilacak(paket({ primary: null }))).toEqual(['Teknik resim']);
    expect(asilacak(paket({ primary: null, target: 0 }))).toEqual(['İş emri bilgisi', 'Teknik resim']);
    expect(asilacak(paket({ opType: 'depo', st: { items: [] } }))).toEqual(['Toplama, montaj ya da boya listesi']);
    expect(asilacak(paket({ opType: 'montaj', st: { bom: [] } }))).toEqual(['Toplama, montaj ya da boya listesi']);
    expect(asilacak(paket({ steps: [] }))).toEqual(['Operasyon adımı']);
    expect(asilacak(paket({ opType: 'mark', st: { fmt: 'ORN-' } }))).toEqual(['Seri numarası şablonu']);
    expect(asilacak(paket({ opType: 'kalite' }))).toEqual(['Kontrol planı ya da numune planı']);
    expect(asilacak(paket({ primary: null, machine: '' }))).toBeNull();
    expect(asilacak(paket({ primary: null }), { 'gonderme-resim': 'sor', 'gonderme-adim': 'durdur' })).toEqual(['Teknik resim']);
    expect(asilacak(paket({ primary: null, steps: [] }), { 'gonderme-resim': 'sor', 'gonderme-adim': 'durdur' })).toBeNull();
  });

  it('Durdurur: Gönderilemez iletisi eksik madde adlarıyla; şablonda gerekmeyen madde durdurmaz', () => {
    const d = HEPSI('durdur');
    expect(durdurulanMaddeler(v(paket({ primary: null, steps: [] }), d))).toEqual(['Teknik resim', 'Operasyon adımı']);
    expect(gonderilemezMetni(['Operasyon adımı', 'Teknik resim'])).toBe('Gönderilemez, eksik: Operasyon adımı, Teknik resim');
    expect(durdurulanMaddeler(v(paket({ primary: null, machine: '' }), d))).toBeNull();
    const sablonlu = paket({ primary: null, tmi: { gonderme: { 'gonderme-resim': false } } } as unknown as Partial<Pkg>);
    expect(durduranlar(v(sablonlu, d))).toEqual([]);
    const plansiz = paket({ tmi: { gonderme: { 'gonderme-plan': true } } } as unknown as Partial<Pkg>);
    expect(durdurulanMaddeler(v(plansiz, d))).toEqual(['Kontrol planı ya da numune planı']);
  });

  it('4965: adım işareti: durduran eksik Eksik, durdurmayan eksik Boş, denetimsiz adım işaretsiz; 3B model önerisi işareti değiştirmez', () => {
    const d = (k: string, ok: boolean, ek: Partial<Denetim> = {}): Denetim => ({ k, ok, l: 'ORN', d: '', ...ek });
    const v = [d('info', true), d('steps', false, { soft: true }), d('docs', true), d('docs', false, { soft: true, oneri: true }), d('plan', true), d('st', false, { soft: true }), d('st', false)];
    expect(['info', 'steps', 'docs', 'st', 'samp'].map((k) => sekmeHali(v, k))).toEqual(['tamam', 'bos', 'tamam', 'eksik', 'yok']);
    expect(sekmeHali(v.map((x) => (x.k === 'plan' ? { ...x, ok: false, soft: true } : x)), 'docs')).toBe('bos');
  });

  it('Uyarıyla gönderildi: son yayın satırında uyarı varsa; yeni tam sürüm düşürür', () => {
    const u = { v: 1, rev: 'A', at: 1, by: 'D', uyari: { m: ['Teknik resim'] } };
    expect(uyariylaGonderildi(paket({ status: 'published', history: [u] }))).toBe(true);
    // Geri çekilen iş terminalde değildir (4965).
    expect(uyariylaGonderildi(paket({ status: 'draft', history: [u] }))).toBe(false);
    expect(uyariylaGonderildi(paket({ status: 'published', history: [u, { v: 2, rev: 'A', at: 2, by: 'D' }] }))).toBe(false);
    expect(uyariylaGonderildi(undefined)).toBe(false);
  });

  it('gerekçe boş ya da sınırı aşarsa geçersiz; rozet yalnız son yayın satırı eksikleyse', () => {
    expect(gerekceGecerli('  ')).toBe(false);
    expect(gerekceGecerli('x'.repeat(501))).toBe(false);
    expect(gerekceGecerli('ORN gerekçe')).toBe(true);
    const ek = { v: 1, rev: 'A', at: 1, by: 'D', eksikle: { m: ['x'], g: 'y' } };
    expect(eksikleGonderildi(paket({ history: [ek] }))).toBe(true);
    expect(eksikleGonderildi(paket({ history: [ek, { v: 2, rev: 'A', at: 2, by: 'D' }] }))).toBe(false);
    expect(eksikleGonderildi(paket({}))).toBe(false);
    expect(eksikleGonderildi(undefined)).toBe(false);
  });
});

describe('4214 ortak çizim kaydı', () => {
  const iv = HAZIR_ISLEYICI_SURUMU;
  it('kayıt nesne olmalı; resim gerekiyorsa D olmalı', () => {
    expect(ortakKaydiKullanilir({ V: {}, iv }, false)).toBe(true);
    expect(ortakKaydiKullanilir({ V: {}, iv }, true)).toBe(false);
    expect(ortakKaydiKullanilir({ V: {}, D: { svg: '' }, iv }, true)).toBe(true);
    expect(ortakKaydiKullanilir(undefined, false)).toBe(false);
    expect(ortakKaydiKullanilir([], false)).toBe(false);
  });
  it('Risk 1: başka işleyici sürümünün ya da sürümsüz (eski) kaydı kullanılmaz; damga sürümü yazar', () => {
    expect(ortakKaydiKullanilir({ V: {} }, false)).toBe(false);
    expect(ortakKaydiKullanilir({ V: {}, iv: iv + 1 }, false)).toBe(false);
    expect(ortakKaydiKullanilir(isleyiciDamgala({ V: {} }), false)).toBe(true);
    expect(isleyiciDamgala(null)).toBe(null);
  });
});

// 4487 T7, T8: işin durumu (çip) ve Açıklama. Satırlar ORN- uydurmadır.
describe('4487 iş durumu ve açıklama', () => {
  const ad = (m: string) => ({ nc: 'NC programı', talimat: 'Hazırlık talimatı', olcu: 'Ölçü aleti', takim: 'Takım', yayin: 'Terminale gönderildi' }[m] ?? m);
  const pk = (ek: Partial<{ status: string; dirty: boolean; apReq: { at: number; by: string }; approval: { ok: boolean; at: number; by: string } }> = {}) =>
    ({ status: 'draft', dirty: false, apReq: undefined, approval: undefined, ...ek }) as unknown as Parameters<typeof isHali>[0]['paket'];
  const satir = (p: Parameters<typeof isHali>[0]['paket'], durum: Parameters<typeof isHali>[0]['durum'] = 'draft', bitti = false, sonuc: Parameters<typeof isHali>[0]['sonuc'] = null) =>
    ({ paket: p, durum, bitti, sonuc });
  const m = (madde: string, hal: string, uyarir = false) => ({ madde, hal, uyarir });
  const YAYIN = m('yayin', 'eksik');

  it('her satır tek duruma düşer; sıra: biten, paketsiz, terminalde, eksik, uyarılı, hazır', () => {
    const durum = (s: ReturnType<typeof satir>, h: Parameters<typeof isHali>[1]) => isHali(s, h, ad).durum;
    const tamam = [m('nc', 'tamam'), YAYIN];
    expect(durum(satir(pk(), 'done', true), tamam)).toBe('biten');
    expect(durum(satir(null), null)).toBe('hazirlanacak');
    expect(durum(satir(pk(), 'draft'), null)).toBe('hazirlanacak');
    expect(durum(satir(pk({ status: 'published' }), 'published'), [m('talimat', 'eksik', true), YAYIN])).toBe('terminalde');
    expect(durum(satir(pk({ status: 'published' }), 'production'), [m('nc', 'eksik')])).toBe('terminalde');
    expect(durum(satir(pk({ status: 'published' }), 'production'), null)).toBe('terminalde');
    // Terminalde bekleyen iş durduran maddesi eksikse başlatılamaz: Eksik'tir.
    expect(durum(satir(pk({ status: 'published' }), 'published'), [m('nc', 'eksik')])).toBe('eksik');
    // 4713: eskiden onaya gönderilmiş ya da geri gönderilmiş paket durumunu yalnız hazırlığından alır.
    expect(durum(satir(pk({ apReq: { at: 5, by: 'ORN' } })), [m('nc', 'eksik')])).toBe('eksik');
    expect(durum(satir(pk({ apReq: { at: 5, by: 'ORN' } })), tamam)).toBe('hazir');
    expect(durum(satir(pk({ approval: { ok: false, at: 6, by: 'ORN' } })), tamam)).toBe('hazir');
    expect(durum(satir(pk()), [m('nc', 'eksik'), m('talimat', 'eksik', true), YAYIN])).toBe('eksik');
    expect(durum(satir(pk()), [m('nc', 'tamam'), m('talimat', 'eksik', true), YAYIN])).toBe('uyarili');
    // "Terminale gönderildi" gönderimin kendisidir: taslağı Eksik yapmaz.
    expect(durum(satir(pk()), tamam)).toBe('hazir');
  });

  it('çip sayıları: her durum çipindeki satırlar toplamı satır sayısıdır; Tümü bitmemiş satırlardır', () => {
    const satirlar: [ReturnType<typeof satir>, Parameters<typeof isHali>[1]][] = [
      [satir(null), null], [satir(pk()), [m('nc', 'eksik')]], [satir(pk()), [m('talimat', 'eksik', true)]], [satir(pk()), [m('nc', 'tamam')]],
      [satir(pk({ status: 'published' }), 'published'), null], [satir(pk(), 'done', true), null],
    ];
    const durumlar = satirlar.map(([s, h]) => isHali(s, h, ad).durum);
    const say = (k: (typeof TAKIP_SUZGECLERI)[number][0]) => durumlar.filter((d) => suzgeceUyar(k, d)).length;
    expect(IS_DURUMLARI_SIRASI.reduce((a, d) => a + say(d), 0)).toBe(satirlar.length);
    expect(say('tumu')).toBe(satirlar.length - 1);
    expect(IS_DURUMLARI_SIRASI.map(say)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(TAKIP_SUZGECLERI.map(([k]) => k)).toEqual(['tumu', 'hazirlanacak', 'eksik', 'uyarili', 'hazir', 'terminalde', 'biten', 'kmBagsiz', 'uyariyla']);
  });

  it('Test H10: Plan bağsız ve Uyarıyla gönderildi ek süzgeçleri biten işi göstermez; bitmemiş her durumu gösterir', () => {
    for (const k of ['kmBagsiz', 'uyariyla'] as const) {
      expect(suzgeceUyar(k, 'biten')).toBe(false);
      for (const d of IS_DURUMLARI_SIRASI.filter((x) => x !== 'biten')) expect(suzgeceUyar(k, d)).toBe(true);
    }
  });

  it('açıklama durum başına tek cümle; eksik maddeler adıyla, durduran önce, en çok iki ad; bilinmeyen neden yazılmaz', () => {
    const ac = (s: ReturnType<typeof satir>, h: Parameters<typeof isHali>[1]) => isHali(s, h, ad).aciklama;
    expect(ac(satir(pk()), [m('talimat', 'eksik', true), m('nc', 'eksik'), m('olcu', 'eksik'), m('takim', 'eksik'), YAYIN]))
      .toBe('Eksik: NC programı, Ölçü aleti ve 2 madde daha.');
    expect(ac(satir(pk()), [m('talimat', 'eksik', true), YAYIN])).toBe('Tamamlanmayan: Hazırlık talimatı; iş başlar.');
    expect(ac(satir(pk()), [m('nc', 'tamam'), YAYIN])).toBe('Hazırlık tamam; terminale gönderilebilir.');
    expect(ac(satir(null), null)).toBe('İş paketi açılmadı.');
    expect(ac(satir(pk({ status: 'published', dirty: true }), 'published'), null)).toBe('Değişiklik var; terminale gönderilmedi.');
    expect(ac(satir(pk({ status: 'published' }), 'published'), null)).toBe('Terminalde; operatör başlatmadı.');
    expect(ac(satir(pk({ status: 'published' }), 'published'), [m('nc', 'eksik')])).toBe('Terminalde ama eksik: NC programı; operatör başlatamaz.');
    // 4960: Uyarır ve Gerekçeyle geç'teki eksik başlatmayı durdurmaz; gönderilmiş iş Terminalde'dir ve ne olacağını terminalle aynı söyler.
    const gitti = satir(pk({ status: 'published' }), 'published');
    const gec = { ...m('nc', 'eksik', true), etki: 'gec' }, sor = { ...m('olcu', 'eksik', true), etki: 'sor' };
    expect(isHali(gitti, [gec, YAYIN], ad)).toMatchObject({ durum: 'terminalde', aciklama: 'Terminalde; eksik: NC programı; başlatma engellenmez.', hazir: 0, toplam: 1 });
    expect(isHali(gitti, [gec, sor], ad)).toMatchObject({ durum: 'terminalde', aciklama: 'Terminalde; eksik: Ölçü aleti, NC programı; başlatırken gerekçe sorulur.' });
    // Terminalin söylemediği (kodda uyaran) eksik açıklamayı doldurmaz; sayısı Hazırlık sütunundadır.
    const sessiz = { ...m('talimat', 'eksik', true), etki: 'gec', terminalde: false };
    expect(isHali(gitti, [gec, sessiz], ad)).toMatchObject({ aciklama: 'Terminalde; eksik: NC programı; başlatma engellenmez.', toplam: 2 });
    expect(isHali(gitti, [sessiz], ad)).toMatchObject({ durum: 'terminalde', aciklama: 'Terminalde; operatör başlatmadı.' });
    expect(isHali(gitti, [gec, sor, m('takim', 'eksik')], ad)).toMatchObject({ durum: 'eksik', aciklama: 'Terminalde ama eksik: Takım; operatör başlatamaz.' });
    expect(isHali(satir(pk()), [sor, YAYIN], ad)).toMatchObject({ durum: 'uyarili', aciklama: 'Tamamlanmayan: Ölçü aleti; başlatırken gerekçe sorulur.' });
    expect(ac(satir(pk({ status: 'published' }), 'production', false, { state: 'running' } as Parameters<typeof isHali>[0]['sonuc']), null)).toBe('Operatör çalışıyor.');
    // Hazırlığı okunmayan taslağın ve biten işin nedeni bilinmez: uydurulmaz.
    expect(ac(satir(pk()), null)).toBeNull();
    expect(ac(satir(pk(), 'done', true), null)).toBeNull();
  });

  it('hazırlık sayısı gereken maddelerdir: gerekmez, muaf, okunamayan ve Terminale gönderildi paydada yok', () => {
    const h = isHali(satir(pk()), [m('nc', 'tamam'), m('olcu', 'eksik'), m('takim', 'gerekmez'), m('talimat', 'muaf', true), m('x', 'bilinmiyor'), YAYIN], ad);
    expect([h.hazir, h.toplam]).toEqual([1, 2]);
    expect([isHali(satir(null), null, ad).toplam, isHali(satir(pk()), null, ad).toplam]).toEqual([null, null]);
  });
});
