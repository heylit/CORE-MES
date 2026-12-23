import { describe, expect, it } from 'vitest';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { PlanlamaCalismasi } from '../../tipler.ts';
import { derle, girdiKur, malzemeHazir, planOku, plandanBitenler, type PlanIslemi } from '../kurallar.ts';
import { ornekCalisma } from '../ornek.ts';
import { paRozet,
  akis, asilBekleme, bitisFarklari, calismaEkMesai, canliFarkOzeti, DONUK_SECENEKLERI, donukEtiketi, ekMesaiFarki, ekMesaiKontrol, sunucuEkMesai, tarihGunYaz, gunYeni, malzemeDetay, pgGostergeleri, pgKaynakKur, pgNedenOzeti, pgSatirlar, pgSerit, cubukYazisi, darbogaz, emirNoOkuyucu, ga, gs, gunKaydi, ilerleme, isaretliSure, kapaliAraliklar, parcaAyir, saatPiksel, satirlar,
  siparisler, sure, suzKoy, suzUyar, terminMetni, tz, ufuk, zamanBasliklari, zs, farkKur, paAdim, paEmirFarki, paKontrol, paPlanKontrol, paRedVar, paSecim, planFarki, planGecikme, agirlikliGecikme, ayarSaat, tlEksikUyarisi, tlKarsilastirilir, type Gostergeler, type SunucuSenaryosu,
  kilitGunleri, kilitOzeti, siraKomsu, siraTasi, kenarHizi,
} from './kurallar.ts';

import { saatiSabitle } from '../../test-saati.ts';

saatiSabitle(() => ornekCalisma());

const kur = (c: PlanlamaCalismasi = ornekCalisma()) => {
  const p = planOku(c); if (!p) throw new Error('plan yok');
  const cx = derle(girdiKur(c, plandanBitenler(c, p)));
  return { c, p, cx, h: malzemeHazir(cx) };
};

describe('atölye kuralları', () => {
  it('zaman yazımı eski panonunki: gün adı ve tarihi, saat, 48 saatten uzunu gün', () => {
    const { c } = kur();
    expect([gs(c.D, 0), zs(c.D, 7.5), ga(c.D, 30), tz(c.D, 31)]).toEqual(['Pzt 19', '07:30', '20.10', 'Sal 20 07:00']);
    expect([sure(5.4), sure(72.9), sure(null), isaretliSure(0.1), isaretliSure(-3)]).toEqual(['5 sa', '3,0 g', '—', '±0', '−3 sa']);
  });

  it('siparişler en riskli üstte; 8 saatten az pay riskli, gecikme geç', () => {
    const { c, p, cx, h } = kur();
    const L = siparisler(c, p, cx, h);
    expect(L.map((s) => [s.id, s.durum])).toEqual([['2', 'gec'], ['3', 'risk']]);
    expect(L[1]?.pay).toBeCloseTo(5.36, 1);
    expect(parcaAyir('2/3')).toEqual(['2', '/3']);
  });

  it('başlamış siparişin başlangıcı ilk işlemin gerçek başlangıcıdır; başlamamışınki şimdi, serbest ya da malzeme (1786 PLN-9)', () => {
    const { c, p, cx, h } = kur();
    const ilk = (id: string) => Math.min(...Object.values(p.ops).filter((r) => r.job === id).map((r) => r.S));
    const bas = (L: ReturnType<typeof siparisler>, id: string) => L.find((s) => s.id === id)?.bas;
    const once = siparisler(c, p, cx, h);
    const kaydir = { ...cx, now: ilk('2') + 1 };
    expect(bas(siparisler(c, p, kaydir, h), '2')).toBe(ilk('2'));
    expect(bas(once, '2')).toBeGreaterThanOrEqual(cx.now);
  });

  it('akış: rota sırası, bekleme ve nedeni, bitişi belirleyen zincir', () => {
    const { p, cx, h } = kur();
    const A = akis(p, cx, h, '2');
    expect(A?.L.map((x) => [x.k, x.kritik, x.neden])).toEqual([['20', true, null], ['30', true, 'fasoncu çıkış günü (5)'], ['40', true, null]]);
    expect(A?.L[1]?.bek).toBeCloseTo(2.75, 2);
    expect(asilBekleme(A)).toBe('fasoncu çıkış günü');
  });

  it('pano satırları tezgâhlar ve planda kullanılan fasoncular; ufuk son bitişten bir gün sonrası', () => {
    const { c, p } = kur();
    expect(satirlar(c.D, p).map((r) => [r.m, r.fason])).toEqual([['5', false], ['3', false], ['4', false], ['1', false], ['2', false], ['@5', true]]);
    expect(ufuk(p, 72)).toBe(264);
    expect(ufuk(p, 8760)).toBe(8760);
    expect(saatPiksel(720, 72)).toBe(10);
    expect(saatPiksel(100, 72)).toBe(4);
  });

  it('başlıklar: hafta ve altında gün ve saat, ayda gün numarası', () => {
    const { c, cx } = kur();
    const h = zamanBasliklari(c.D, cx, 48, 1, 72);
    expect(h.gunler.map((g) => g.ad)).toEqual(['Pzt 19', 'Sal 20']);
    expect(h.saatler.map((s) => s.ad).slice(0, 3)).toEqual(['06', '12', '18']);
    expect(zamanBasliklari(c.D, cx, 48, 1, 720).gunler.map((g) => g.ad)).toEqual(['19', '20']);
    expect(kapaliAraliklar(cx, '3', 48)[0]?.[0]).toBe(0);
  });

  it('darboğaz %85 ve üstündeki en dolu tezgâh', () => {
    expect(darbogaz({ a: 0.5, b: 0.9, c: 0.86 })).toBe('b');
    expect(darbogaz({ a: 0.84 })).toBeNull();
  });

  it('süzgeç: aynısı kaldırır, istasyon değişince uymayan tezgâh düşer, boşsa kalkar', () => {
    const { c, p } = kur();
    const f = suzKoy(c.D, null, 'm', '3');
    expect(f).toEqual({ g: null, m: '3', j: null });
    expect(suzKoy(c.D, f, 'g', '1')).toEqual({ g: '1', m: null, j: null });
    expect(suzKoy(c.D, f, 'm', '3')).toBeNull();
    const r = Object.values(p.ops).find((x) => x.m === '3') as PlanIslemi;
    expect(suzUyar(c.D, f, r)).toBe(true);
    expect(suzUyar(c.D, { g: null, m: null, j: '9' }, r)).toBe(false);
  });

  it('çubuk yazısı genişliğe göre; ilerleme geçen sürenin oranı', () => {
    const r = { id: '2.20', job: 'IE-0012', S: 0, C: 10, fas: false } as PlanIslemi;
    expect(cubukYazisi(r, '20', 'Freze', 120)).toEqual({ b: 'IE-0012', ek: ' · 20', alt: 'Freze' });
    expect(cubukYazisi(r, '20', 'Freze', 30)).toEqual({ b: '012', ek: '', alt: '' });
    expect(cubukYazisi(r, '20', 'Freze', 10)).toBeNull();
    const no = emirNoOkuyucu({ orders: [{ id: 'IE-0012', no: 'MM-ORN-00012-26-11-012' }] });
    expect(cubukYazisi(r, '20', 'Freze', 200, no)).toEqual({ b: 'MM-ORN-00012-26-11-012', ek: ' · 20', alt: 'Freze' });
    // Sığmayan emir no sondan değil baştan kısalır: ayırt eden kuyruk kalır.
    expect(cubukYazisi(r, '20', 'Freze', 120, no)).toEqual({ b: '…11-012', ek: ' · 20', alt: 'Freze' });
    expect(ilerleme(r, null, 10, 5)).toBe(0.5);
    expect(ilerleme(r, { S: 0, plan: 0, n: 4 }, 10, 5)).toBe(0.4);
    expect(ilerleme({ ...r, S: 6 }, null, 10, 5)).toBeNull();
  });

  it('termin metni şimdiki plandan, gecikmeyi söyler', () => {
    const { c, p, cx, h } = kur();
    const s = siparisler(c, p, cx, h)[0];
    if (!s) throw new Error('sipariş yok');
    const m = terminMetni(c, s);
    expect(m).toContain('2 numaralı siparişiniz (ORNEK Flanş, 50 adet)');
    expect(m).toContain('gecikme demek');
  });

  it('gün kaydı ve bitiş farkı', () => {
    const c = { ...ornekCalisma(), tpGun: { basi: { gun: '2026-10-25', e: { late: 1, wT: 3, J: { 2: { C: 100, T: 0 } } }, surum: 2 }, gecmis: { '2026-10-24': { sabah: { late: 1, wT: 2 }, son: { late: 0, wT: 0 }, kararlar: [], onaylar: [] } } } } as PlanlamaCalismasi;
    const g = gunKaydi(c);
    expect(g.basi?.surum).toBe(2);
    expect(g.gecmis.map((x) => x.gun)).toEqual(['2026-10-24']);
    expect(bitisFarklari({ 2: { C: 100, T: 0 } }, { 2: { C: 110, T: 5 }, 3: { C: 1, T: 0 } })).toEqual([{ j: '2', d: 10, gec: 'gecikmeye düşer' }]);
    expect(gunKaydi(ornekCalisma())).toEqual({ basi: null, gecmis: [] });
  });

  it('elle sıra listeyi sıralar; canlı farkı sunucunun kıyasından özetlenir (tezgâh, sıra, yeni, eksik)', () => {
    const { c, p, cx, h } = kur();
    expect(siparisler({ ...c, tpSira: ['3', '2', 'yok'] } as PlanlamaCalismasi, p, cx, h).map((s) => s.id)).toEqual(['3', '2']);
    const r = { planSurumu: 4, ayni: false, yayinda: false, guncel: true, tasinan: 3, tezgah: 1, sira: 2, yeni: 1, eksik: 1, isler: [], yazilamaz: ['x'] };
    expect(canliFarkOzeti(r)).toEqual({ var: true, say: 5, farkli: true, tasinan: 3, yeni: 1, yayinda: false, planSurumu: 4 });
    expect(canliFarkOzeti({ ...r, ayni: true, yayinda: true, tasinan: 0, tezgah: 0, sira: 0, yeni: 0, eksik: 0 })).toEqual({ var: true, say: 0, farkli: false, tasinan: 0, yeni: 0, yayinda: true, planSurumu: 4 });
    expect(canliFarkOzeti({ ...r, planSurumu: 0 })).toEqual({ var: false, say: 0, farkli: true });
    expect(canliFarkOzeti(null)).toEqual({ var: false, say: 0, farkli: true });
  });

  it('malzeme ayrıntısı malzemeHazir ile aynı dağıtımı yapar', () => {
    const { cx, h } = kur();
    const md = malzemeDetay(cx);
    for (const [j, L] of Object.entries(md)) {
      const t = L.some((x) => x.t === null) ? Infinity : Math.max(cx.now, ...L.map((x) => x.t ?? 0));
      expect(t).toBe(h[j]);
      for (const x of L) expect(x.kaynak.reduce((a, u) => a + u.miktar, 0) + x.eksik).toBeCloseTo(x.ihtiyac, 6);
    }
  });

  it('gün başı bir kez yazılır; anahtar sırası değişse de yeniden yazılmaz', () => {
    const { c, p } = kur();
    const g = gunYeni(c, p, '2026-10-25');
    expect(g).not.toBeNull();
    const ters = (v: unknown): unknown => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, ters(x)])) : v);
    expect(gunYeni({ ...c, tpGun: ters(g) } as PlanlamaCalismasi, p, '2026-10-25')).toBeNull();
    const ertesi = gunYeni({ ...c, tpGun: g } as PlanlamaCalismasi, p, '2026-10-26') as { gecmis: Record<string, unknown>; basi: { gun: string } };
    expect(Object.keys(ertesi.gecmis).sort()).toEqual(['2026-10-25', '2026-10-26']);
    expect(ertesi.basi.gun).toBe('2026-10-26');
  });
});

describe('Onay ve canlı (sunucu senaryoları)', () => {
  const g = { emirSayisi: 5, isEmriSayisi: 9, yerlesen: 8, geciken: 2, zamanindaYuzde: 80, ortAtolyeGun: 2, darbogaz: null, enDoluKaynak: null, personelGun: null, maliyetTl: null };
  const s = (id: number, durum: SunucuSenaryosu['durum'], ek: Partial<SunucuSenaryosu> = {}): SunucuSenaryosu => ({
    id, ad: `S${id}`, aciklama: null, durum, acan: null, benim: true, acilma: '2026-10-20T08:00:00Z', surum: 1, tabanPlanSurumu: 2, canliDegisti: false,
    gostergeler: g, degisiklikler: [], etki: null, bekleyenler: [], ...ek,
  });
  it('açık planın rozeti: onaydan geri gönderilen ayrı söylenir; yeniden gönderilip çekilen ve hiç gönderilmeyen kayıtlı plandır', () => {
    const onay = (gonderme: string | null, geriGonderme: string | null) => ({ gonderme, geriGonderme }) as SunucuSenaryosu['onay'];
    expect(paRozet(s(1, 'acik'))).toEqual(['Kayıtlı plan', 'bilgi']);
    expect(paRozet(s(1, 'acik', { onay: onay('2026-10-20T08:00:00Z', '2026-10-20T09:00:00Z') }))).toEqual(['Geri gönderildi', 'uyari']);
    expect(paRozet(s(1, 'acik', { onay: onay('2026-10-20T10:00:00Z', '2026-10-20T09:00:00Z') }))).toEqual(['Kayıtlı plan', 'bilgi']);
    expect(paRozet(s(1, 'onayda', { onay: onay('2026-10-20T10:00:00Z', '2026-10-20T09:00:00Z') }))).toEqual(['Onay bekliyor', 'uyari']);
  });

  it('akış adımı ve seçim: onay bekleyen önce, yoksa çalışma', () => {
    expect(paAdim(false, 0, false, false)).toBe('hazirla');
    expect(paAdim(true, 1, false, false)).toBe('canli');
    expect(paAdim(true, 0, true, true)).toBe('incele');
    expect(paAdim(true, 0, true, false)).toBe('onaya');
    expect(paAdim(true, 0, false, false)).toBe('bitti');
    const l = [s(1, 'acik'), s(2, 'onayda'), s(3, 'canliya_alindi')];
    expect(paSecim(l, null, true)).toBe(2);
    expect(paSecim(l, 3, true)).toBe(2);
    expect(paSecim([s(1, 'acik')], null, true)).toBe('calisma');
    expect(paSecim([s(1, 'acik')], 1, false)).toBe(1);
  });
  it('kontrol sunucu senaryosunun bildikleriyle', () => {
    const K = paKontrol(s(1, 'acik', { canliDegisti: true, bekleyenler: ['Müşteri önceliği'] }), { ...g, geciken: 1 }, 4);
    expect(K.map((k) => k[1])).toEqual([
      'Canlı plan bu plan hazırlandıktan sonra değişti (sürüm 2 → 4); aradaki canlı değişiklikleri bu planda yok',
      '1 iş yerleşmedi', 'Geciken sipariş canlıya göre 1 artıyor', 'Canlıya alınamaz, bekliyor: Müşteri önceliği', 'Canlı plandan farkı yok',
    ]);
    expect(paRedVar(K)).toBe(false);
    // Canlı plan yokken "farkı yok" denmez: kıyaslanacak plan yoktur.
    expect(paKontrol(s(1, 'acik'), null, null).map((k) => k[1])).toContain('Karşılaştırılacak canlı plan yok');
    expect(paKontrol(s(1, 'acik'), null, null).map((k) => k[1])).not.toContain('Canlı plandan farkı yok');
  });
  it('plan hazırlandıktan sonra açılan plansız iş uyarıdır, engel değil', () => {
    const uyarilar = (plansizYeniIsler?: { adet: number; isler: string[] }) =>
      paKontrol(s(1, 'onayda', { degisiklikler: [{ id: 1, tur: 'tasi', ozet: 'x', yazma: null }], ...(plansizYeniIsler ? { plansizYeniIsler } : {}) } as never), g, 2).filter((k) => k[1].includes('planda yok'));
    expect(uyarilar()).toEqual([]);
    expect(uyarilar({ adet: 2, isler: ['ORN-1 OP 10', 'ORN-1 OP 20'] })).toEqual([
      ['uyari', "Bu plan hazırlandıktan sonra açılan 2 iş planda yok (ORN-1 OP 10, ORN-1 OP 20); canlıya alınınca plansız kalır, Kokpit'te Plansız görünür"],
    ]);
    expect(uyarilar({ adet: 7, isler: ['ORN-1 OP 10'] })[0]![1]).toContain('7 iş planda yok (ORN-1 OP 10 ve 6 iş daha)');
  });
  it('fark ve planlar arası emir farkı', () => {
    expect(farkKur(3, 1)).toEqual({ metin: '+2,0', iyi: false });
    expect(farkKur(1, 1.01)).toBeNull();
    const e = (emirNo: string, canli: string, senaryo: string | null) => ({ emirNo, canli, senaryo });
    const etki = (l: ReturnType<typeof e>[]) => ({ tarihiDegisenEmirler: l, yukuDegisenIstasyonlar: [], yeniUyarilar: [] });
    const r = paEmirFarki([s(1, 'acik', { etki: etki([e('A', '2026-10-21T08:00:00Z', '2026-10-21T10:00:00Z')]) }), s(2, 'acik', { etki: etki([e('B', '2026-10-21T08:00:00Z', null)]) })]);
    expect(r.map((x) => x.emirNo)).toEqual(['B', 'A']);
    expect(r[1]?.senaryo).toEqual(['2026-10-21T10:00:00Z', '2026-10-21T08:00:00Z']);
  });
  it('plan farkı: tezgâh, saat, yeni; başlamış ve sabit iş oynadıysa kırmızı; gecikme termin günü sonuna göre', () => {
    const y = (isEmriId: number, kaynak: number, baslangic: string, ek: Record<string, unknown> = {}) => ({ isEmriId, kaynak: { tur: 'makine', id: kaynak }, baslangic, bitis: baslangic, kilitli: false, dondurulmus: false, durum: 'planli', ...ek });
    const plan = (yerlesimler: unknown[], emirler: unknown[]) => ({ kaynaklar: [{ tur: 'makine', id: 1, kod: 'M1', ad: 'M1' }, { tur: 'makine', id: 2, kod: 'M2', ad: 'M2' }], yerlesimler, emirler }) as unknown as PlanCevabi;
    const canli = plan([y(1, 1, '2026-10-21T08:00:00Z', { durum: 'basladi' }), y(2, 1, '2026-10-21T10:00:00Z', { kilitli: true }), y(3, 2, '2026-10-21T12:00:00Z')],
      [{ emirNo: 'E-1', teslim: '2026-10-21', bitis: '2026-10-21T12:00:00Z' }]);
    const sen = plan([y(1, 2, '2026-10-21T08:00:00Z'), y(2, 1, '2026-10-21T11:00:00Z'), y(3, 2, '2026-10-21T12:05:00Z'), y(4, 2, '2026-10-22T08:00:00Z')],
      [{ emirNo: 'E-1', teslim: '2026-10-21', bitis: '2026-10-23T12:00:00Z' }]);
    const f = planFarki(sen, canli);
    expect([f.tasinan, f.tezgah, f.saat, f.yeni, f.baslamis, f.sabit]).toEqual([2, 1, 1, 1, 1, 1]);
    expect(f.tez).toEqual({ M2: 2, M1: 1 });
    expect(f.sip[0]?.emirNo).toBe('E-1');
    expect(f.sip[0]?.T0).toBe(0);
    expect((f.sip[0]?.T1 ?? 0) > 30).toBe(true);
    expect(planGecikme(canli)).toBe(0);
    expect(paPlanKontrol(f, true).map((k) => k[0])).toEqual(['red', 'red']);
    expect(paPlanKontrol(null, true)).toEqual([]);
  });
  it('ağırlıklı gecikme ve ayar sunucudan (507/1); alan yoksa ağırlıksız toplam ve null', () => {
    const p = (g: Record<string, unknown>) => ({ gostergeler: g, emirler: [{ emirNo: 'E', teslim: '2026-10-21', bitis: '2026-10-22T23:59:59' }] }) as unknown as PlanCevabi;
    expect(agirlikliGecikme(p({ agirlikliGecikmeSaat: 12.5 }))).toEqual({ saat: 12.5, agirlikli: true });
    expect(agirlikliGecikme(p({})).agirlikli).toBe(false);
    expect(agirlikliGecikme(p({})).saat).toBeCloseTo(24, 0);
    expect(ayarSaat(p({ ayarSaat: 1.3 }))).toBe(1.3);
    expect(ayarSaat(p({}))).toBeNull();
    expect(ayarSaat(null)).toBeNull();
  });

  it('plan ve gerçekleşen: taban ve canlı sunucudan, sayfanın adımına k ile bağlanır; geç biten adım farkı ve nedeni verir', () => {
    const { c, p, cx, h } = kur();
    // Planın saat 0'ı başlangıç günü 00:00, tesis saatiyle (UTC+3).
    const iso = (t: number) => new Date(Date.UTC(2026, 9, 19) - 3 * 3_600_000 + t * 3_600_000).toISOString();
    const ops = Object.values(p.ops).filter((r) => !r.fas && Number.isFinite(r.S) && Number.isFinite(r.C));
    const yer = (S: number, C: number) => ({ kaynak: { tur: 'makine' as const, id: 7 }, baslangic: iso(S), bitis: iso(C) });
    const r = { planSurumu: 4, isler: [
      ...ops.map((o, i) => ({ k: o.id, anahtar: `E|${i}`, isEmriId: i + 1, uretimEmriId: 1, taban: { ...yer(o.S, o.C), planSurumu: 2 }, canli: { ...yer(o.S, o.C + 1), parcalar: [] } })),
      { k: null, anahtar: 'X|1', isEmriId: 99, uretimEmriId: 9, taban: { ...yer(0, 1), planSurumu: 1 }, canli: null },
    ] };
    const K = pgKaynakKur(r, c, p);
    expect(Object.keys(K.taban).sort()).toEqual([...new Set(ops.map((o) => o.job))].sort());
    const ilk = ops.find((o) => o.job === '3');
    if (!ilk) throw new Error('adım yok');
    const t0 = K.taban['3']?.ops[ilk.id];
    expect(t0?.m).toBe('7');
    expect(t0?.S).toBeCloseTo(ilk.S, 1);
    expect(K.canli[ilk.id]?.C).toBeCloseTo(ilk.C + 1, 1);
    expect(K.tabanSurum).toBe(2);
    const gc = { ...c, gercek: { [ilk.id]: { m: ilk.m, S: ilk.S + 2, C: ilk.C + 5 } } } as PlanlamaCalismasi;
    const L = pgSatirlar(gc, p, K, cx, h);
    const s3 = L.find((x) => x.j === '3');
    expect(s3?.gb.basladi).toBe(true);
    expect(s3?.plan).toBeCloseTo(1, 1);
    expect(pgGostergeleri(gc, p, K, L)).toMatchObject({ degisiklik: 2, kimler: [] });
    const gecmis = { tabanZamani: '2026-10-20T08:00:00Z', toplam: 3, kisiler: [{ kisi: 'Ayşe', sayi: 2 }, { kisi: null, sayi: 1 }], son: [] };
    expect(pgGostergeleri(gc, p, K, L, gecmis)).toMatchObject({ degisiklik: 3, kimler: [['Ayşe', 2], ['—', 1]] });
    expect(pgSerit(gc, p, K, 128).satirlar.length).toBeGreaterThan(0);
    expect(Array.isArray(pgNedenOzeti(gc, L))).toBe(true);
    expect(pgKaynakKur({ planSurumu: 0, isler: [] }, c, p)).toEqual({ taban: {}, canli: {}, planSurumu: 0, tabanSurum: null });
  });

  it('ek mesai: çalışmanınki eskisi gibi (vardiya süresi, 7 günlük hafta, bütçe 0 sınırsız); senaryonunki sunucudan; fark satırları', () => {
    const { c } = kur();
    const D = { ...c.D, vardiyalar: [{ id: 'V3', bas: '22:00', bit: '06:00' }, { id: 'V1', bas: '08:00', bit: '16:00' }] };
    const cc = { ...c, D, param: { ...c.param, mesaiHafta: 8 }, ekMesai: [{ m: '1', gun: 1, vardiya: 'V3' }, { m: '2', gun: 2, vardiya: 'V1' }, { m: '1', gun: 8, vardiya: 'V1' }] } as PlanlamaCalismasi;
    expect(calismaEkMesai(cc)).toEqual({ saat: 24, butce: 8, asildi: true });
    expect(ekMesaiKontrol(calismaEkMesai(cc))).toEqual([['red', 'Haftalık ek mesai bütçesi (8 sa) aşılıyor']]);
    expect(calismaEkMesai({ ...cc, param: { ...cc.param, mesaiHafta: 0 } } as PlanlamaCalismasi).asildi).toBe(false);
    expect(calismaEkMesai({ ...cc, param: { ...cc.param, mesaiHafta: 16 } } as PlanlamaCalismasi).asildi).toBe(false);
    const em = (satirlar: { makineId: number; gun: string; vardiyaId: number; saat: number }[], sinir = 8, asildi = false) => ({
      satirlar, toplamSaat: satirlar.reduce((a, x) => a + x.saat, 0), haftaSiniriSaat: sinir, haftalar: [], asanHaftalar: [], asildi,
    });
    const plan = (e: ReturnType<typeof em>) => ({ kaynaklar: [{ tur: 'makine', id: 1, kod: 'M1', ad: 'M1' }], yerlesimler: [], emirler: [], gostergeler: {}, ekMesai: e }) as never;
    const a = plan(em([{ makineId: 1, gun: '2026-10-26', vardiyaId: 3, saat: 8 }], 8, true));
    const b = plan(em([{ makineId: 1, gun: '2026-10-27', vardiyaId: 3, saat: 8 }]));
    expect(sunucuEkMesai(a)).toEqual({ saat: 8, butce: 8, asildi: true });
    expect(sunucuEkMesai(plan(em([], 0, true)))?.asildi).toBe(false);
    expect(sunucuEkMesai(null)).toBeNull();
    expect(ekMesaiFarki(a, b)).toEqual([['clock', 'Ek mesai: M1, 26.10 Pzt, vardiya 3'], ['minus', 'Kaldırılan ek mesai: M1, 27.10 Sal, vardiya 3']]);
    expect(tarihGunYaz('2026-11-01')).toBe('01.11 Paz');
  });
});

describe('donuk bölge seçenekleri (248 a, 2529)', () => {
  it('donuk bölge kapatılabilir (0 sa); açıkken en az 4 saat', () => {
    expect(DONUK_SECENEKLERI).toEqual([0, 4, 8, 16, 24]);
    expect(Math.min(...DONUK_SECENEKLERI.filter((x) => x > 0))).toBe(4);
    expect([donukEtiketi(0), donukEtiketi(8)]).toEqual(['0 sa (kapalı)', '8 sa']);
  });
});

describe('2311 S9: kuru bilinmeyen emir varken Plan TL uyarısı', () => {
  const g = (maliyetTl: number | null, bedeliBilinmeyenEmir?: number) =>
    ({ maliyetTl, ...(bedeliBilinmeyenEmir === undefined ? {} : { bedeliBilinmeyenEmir }) }) as unknown as Gostergeler;
  it('bilinmeyen sıfırsa ya da fiyatı görmeyende (TL null) uyarı yok', () => {
    expect(tlEksikUyarisi(g(1000, 0))).toBeNull();
    expect(tlEksikUyarisi(g(null))).toBeNull();
    expect(tlEksikUyarisi(null)).toBeNull();
  });
  it('bilinmeyen varken toplamın eksik olduğu yazılır', () => {
    expect(tlEksikUyarisi(g(1000, 2))).toBe('2 emrin kuru bilinmiyor; Plan TL bu emirler olmadan hesaplandı.');
  });
  it('iki taraf da tam ise karşılaştırılır; biri eksikse ya da TL yoksa karşılaştırılmaz', () => {
    expect(tlKarsilastirilir(g(1000, 0), g(900, 0))).toBe(true);
    expect(tlKarsilastirilir(g(1000, 1), g(900, 0))).toBe(false);
    expect(tlKarsilastirilir(g(1000, 0), g(900, 3))).toBe(false);
    expect(tlKarsilastirilir(g(1000, 0), g(null))).toBe(false);
    expect(tlKarsilastirilir(g(1000, 0), null)).toBe(false);
  });
});

describe('elle sıra (2531 a)', () => {
  it('siraTasi aşağı taşıyınca hedefin ardına, yukarı taşıyınca önüne koyar; hedefsiz sona; yer değişmezse null', () => {
    expect(siraTasi(['a', 'b', 'c', 'd'], 'a', 'c')).toEqual(['b', 'c', 'a', 'd']);
    expect(siraTasi(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['a', 'd', 'b', 'c']);
    expect(siraTasi(['a', 'b', 'c'], 'a', null)).toEqual(['b', 'c', 'a']);
    expect(siraTasi(['a', 'b', 'c'], 'b', 'b')).toBeNull();
    expect(siraTasi(['a', 'b', 'c'], 'c', null)).toBeNull();
    expect(siraTasi(['a', 'b'], 'x', 'a')).toBeNull();
  });
  it('siraKomsu bir yukarı ya da aşağı; uçta null', () => {
    expect(siraKomsu(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(siraKomsu(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b']);
    expect(siraKomsu(['a', 'b', 'c'], 'a', -1)).toBeNull();
    expect(siraKomsu(['a', 'b', 'c'], 'c', 1)).toBeNull();
  });
});

describe('kilit ve dondurma paneli (2539 a)', () => {
  it('günler bugünden yedi gün ve pencere dışındaki dondurulmuş gün; özet donuk, sabit ve gün sayar', () => {
    const c = ornekCalisma(); const p = planOku(c)!;
    const now = 30; const bugun = Math.floor(now / 24);
    c.locks = { a: { m: '1', S: 1 }, b: { m: '1', S: 2, gun: bugun + 20 }, d: { m: '1', S: 3, gun: bugun + 1 } };
    const l = kilitGunleri(c, p, now);
    expect(l.map((g) => g.gNo)).toEqual([...Array.from({ length: 7 }, (_, i) => bugun + i), bugun + 20]);
    expect(l.filter((g) => g.donuk).map((g) => g.gNo)).toEqual([bugun + 1, bugun + 20]);
    expect(l[0]?.t).toBe(bugun * 24);
    expect(kilitOzeti(c, 8)).toBe('donuk 8 sa · 1 sabit · 2 gün');
  });
});

describe('iş emri no (2690)', () => {
  it('sipariş kimliği Reçete ve Rota kaydındaki emir numarasıyla yazılır; parça soneki korunur, bilinmeyen kimlik olduğu gibi kalır', () => {
    const no = emirNoOkuyucu({ orders: [{ id: '2', no: 'MM-ORN-00002-26-11-002' }, { id: 3, no: 'MM-ORN-00003-26-11-003' }, { id: '4', no: '' }, null] });
    expect(no('2')).toBe('MM-ORN-00002-26-11-002');
    expect(no('3')).toBe('MM-ORN-00003-26-11-003');
    expect(no('2/1')).toBe('MM-ORN-00002-26-11-002/1');
    expect(no('4')).toBe('4');
    expect(no('9')).toBe('9');
    expect(emirNoOkuyucu(null)('2')).toBe('2');
  });
});

describe('kenarHizi (2734)', () => {
  it('kenara yaklaştıkça artan hız, ortada sıfır; dar alanda kayma yok', () => {
    expect(kenarHizi(500, 0, 1000, 48, 14)).toBe(0);
    expect(kenarHizi(990, 0, 1000, 48, 14)).toBeCloseTo((38 / 48) * 14);
    expect(kenarHizi(2000, 0, 1000, 48, 14)).toBe(14);
    expect(kenarHizi(24, 0, 1000, 48, 14)).toBeCloseTo(-7);
    expect(kenarHizi(-5, 0, 1000, 48, 14)).toBe(-14);
    expect(kenarHizi(10, 0, 80, 48, 14)).toBe(0);
  });
});
