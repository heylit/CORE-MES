import { describe, expect, it } from 'vitest';
import {
  adimIstegi, gonderimUyarisi, istasyonsuzMu, istasyonPaketleri, kuyrukAdimHedefi, kuyrukIsiMi, kuyrukIstegi, kuyrukTasimaIstegi, siralamayiGonder, istasyonPlanOzeti, operatoreAcik, planEtiketi,
  planFarkOzeti, planOnce, planReferanslari, planaOneriIstekleri, siraOnayi, siralamaIstegi, tmiPlani,
} from '../../../../arkon/web/src/data/tmi-plan.ts';

// Kart #199 (A4): rotalı işin paketi operatöre yalnız yayında ve canlı planda iş emrinin kaynağına yerleşmişse düşer.
const ie = (status: string, plan?: { canli: boolean; sira: number | null; eslesiyor: boolean; zorunlu?: boolean; taslakta?: boolean; siraOnayi?: 'taslakta' | 'onayda' } | null) => ({ status, tmi: { isEmriId: 4, plan } });
const CANLI = { canli: true, sira: 2, eslesiyor: true };

describe('Arkon rotalı işin plan durumu', () => {
  it('ayar kapalıyken (kart #1257) plansız ya da başka kaynaktaki yayın düşer; etiket bilgi olarak kalır', () => {
    const plansiz = { canli: false, sira: null, eslesiyor: false, zorunlu: false };
    expect(operatoreAcik(ie('published', plansiz))).toBe(true);
    expect(operatoreAcik(ie('published', { ...CANLI, eslesiyor: false, zorunlu: false }))).toBe(true);
    expect(planEtiketi(ie('published', plansiz))).toBe('planlanmadi');
    expect(operatoreAcik(ie('draft', plansiz))).toBe(false);
    expect(istasyonPlanOzeti([{ machine: 'AI1', ...ie('published', plansiz) }], 'AI1')).toBe(null);
    expect(operatoreAcik(ie('published', { ...plansiz, zorunlu: true }))).toBe(false);
  });
  it('gönderim uyarısı: canlı planda değil ya da başka kaynakta; ayar açıksa operatörde görünmez', () => {
    expect(gonderimUyarisi(ie('draft', CANLI))).toBe(null);
    expect(gonderimUyarisi({ status: 'draft' })).toBe(null);
    expect(gonderimUyarisi(ie('draft', { canli: false, sira: null, eslesiyor: false, zorunlu: false }))).toEqual({ neden: 'Bu iş canlı planda değil.', gorunmez: false });
    expect(gonderimUyarisi(ie('draft', { ...CANLI, eslesiyor: false, zorunlu: true }))).toEqual({ neden: 'Bu iş canlı planda başka bir kaynağa yerleşmiş.', gorunmez: true });
    expect(gonderimUyarisi(ie('draft', { canli: false, sira: null, eslesiyor: false, zorunlu: true, taslakta: true })))
      .toEqual({ neden: 'Bu iş plan taslağında; plan canlıya alınmadı.', gorunmez: true, taslakta: true });
  });
  it('istasyonsuz paket', () => {
    expect(istasyonsuzMu({ machine: '' })).toBe(true);
    expect(istasyonsuzMu({ machine: ' ' })).toBe(true);
    expect(istasyonsuzMu({})).toBe(true);
    expect(istasyonsuzMu({ machine: 'AI1' })).toBe(false);
  });
  it('yayında, canlı ve eşleşen iş operatöre düşer', () => {
    expect(operatoreAcik(ie('published', CANLI))).toBe(true);
    expect(planEtiketi(ie('published', CANLI))).toBe(null);
  });
  it('taslak, plansız ya da başka kaynağa yerleşmiş iş düşmez', () => {
    expect(operatoreAcik(ie('draft', CANLI))).toBe(false);
    expect(planEtiketi(ie('draft', CANLI))).toBe('hazirlik-bekliyor');
    expect(operatoreAcik(ie('published', { canli: false, sira: null, eslesiyor: false }))).toBe(false);
    expect(planEtiketi(ie('published', { canli: false, sira: null, eslesiyor: false }))).toBe('planlanmadi');
    expect(operatoreAcik(ie('published', { ...CANLI, eslesiyor: false }))).toBe(false);
    expect(planEtiketi(ie('published', { ...CANLI, eslesiyor: false }))).toBe('kaynak-farkli');
  });
  it('bitmiş iş emrinin paketi (sunucu planı yazmaz) etiketlenmez, Pano özetine girmez', () => {
    for (const plan of [undefined, null]) {
      expect(tmiPlani(ie('published', plan))).toBe(null);
      expect(planEtiketi(ie('published', plan))).toBe(null);
      expect(operatoreAcik(ie('published', plan))).toBe(true);
      expect(istasyonPlanOzeti([{ machine: 'AI1', ...ie('published', plan) }], 'AI1')).toBe(null);
    }
  });
  it('rotasız CORE emri ve Arkon paketi bugünkü gibi: yayınlanınca düşer, etiket yok', () => {
    for (const p of [{ status: 'published' }, { status: 'published', tmi: null }]) {
      expect(operatoreAcik(p)).toBe(true);
      expect(tmiPlani(p)).toBe(null);
      expect(planEtiketi(p)).toBe(null);
    }
    expect(operatoreAcik({ status: 'draft' })).toBe(false);
    expect(operatoreAcik(null)).toBe(false);
  });
  it('istasyon süzgeci (operatör kuyruğu, Pano) ve Pano özeti', () => {
    const m = (machine: string, p: object) => ({ machine, ...p });
    const pk = [
      m('AI1', ie('published', CANLI)), m('AI1', ie('published', { canli: false, sira: null, eslesiyor: false })), m('AI1', ie('draft', CANLI)), m('AI1', ie('draft', CANLI)),
      m('AI1', { status: 'published' }), m('AI1', ie('published', { ...CANLI, eslesiyor: false })), m('AI2', ie('published', CANLI)),
    ];
    expect(istasyonPaketleri(pk, 'AI1')).toEqual([pk[0], pk[4]]);
    expect(istasyonPlanOzeti(pk, 'AI1')).toBe('2 iş hazırlık bekliyor · 1 iş planlanmadı · 1 iş plan başka kaynakta');
    expect(istasyonPlanOzeti(pk, 'AI2')).toBe(null);
  });
  // A4: canlı planda yerleşmiş TMI işi plan sırasıyla önce; Planlama'daki taşıma yalnız aynı kaynağın kuyruğunu plana gönderir.
  it('sıra: plandaki CORE işi önce, plan sırasıyla; öteki paketler ardından', () => {
    const tp = (id: number, sira: number | null, kaynakId = 5) => ({ id: `tmi-ie-${id}`, status: 'published', machine: 'AI1',
      tmi: { isEmriId: id, plan: { canli: sira !== null, sira, eslesiyor: true, kaynak: sira === null ? null : { tur: 'makine' as const, id: kaynakId } } } });
    const arkon = { id: 'x', status: 'published', machine: 'AI1' };
    const [a, b, c] = [tp(1, 2), tp(2, 1), tp(3, 1, 6)];
    expect([arkon, a, b, c].sort(planOnce)).toEqual([b, c, a, arkon]);
    expect(istasyonPaketleri([arkon, a, b], 'AI1')).toEqual([b, a, arkon]);
    const once = [b, c, a, arkon];
    expect(siralamaIstegi(once, [a, b, c, arkon], a)).toEqual({ kaynak: { tur: 'makine', id: 5 }, onceki: [2, 1], yeni: [1, 2] });
    expect(siralamaIstegi(once, [c, b, a, arkon], c)).toBe(null);
    expect(siralamaIstegi(once, [b, a, c, arkon], a)).toBe(null);
    expect(siralamaIstegi(once, once, tp(4, null))).toBe(null);
    expect(siralamaIstegi(once, [arkon, b, c, a], arkon)).toBe(null);
  });
  it('yukarı/aşağı: iç içe dizilmiş şeritte iş kendi kaynağındaki komşusuyla yer değiştirir; aynı kimlikli kişi makineyle karışmaz', () => {
    const tp = (id: number, sira: number, kaynak: { tur: 'makine' | 'kisi'; id: number }) => ({ id: `tmi-ie-${id}`, status: 'published', machine: 'AI1',
      tmi: { isEmriId: id, plan: { canli: true, sira, eslesiyor: true, kaynak } } });
    const m5 = { tur: 'makine' as const, id: 5 }, m6 = { tur: 'makine' as const, id: 6 }, k5 = { tur: 'kisi' as const, id: 5 };
    const [a, x, b, k] = [tp(1, 1, m5), tp(9, 1, m6), tp(2, 2, m5), tp(7, 1, k5)];
    const serit = [a, k, x, b].sort(planOnce);
    expect(serit).toEqual([k, a, x, b]);
    expect(adimIstegi(serit, b, -1)).toEqual({ kaynak: m5, onceki: [1, 2], yeni: [2, 1] });
    expect(adimIstegi(serit, a, 1)).toEqual({ kaynak: m5, onceki: [1, 2], yeni: [2, 1] });
    expect(adimIstegi(serit, a, -1)).toBe(null);
    expect(adimIstegi(serit, k, 1)).toBe(null);
  });
  it('sıralama gönderimi: ekranın plan sürümüyle gider; sürüm yoksa gönderilmez ve yenilenir; plan değiştiyse (409) yenilenir', async () => {
    const istek = { kaynak: { tur: 'makine' as const, id: 5 }, onceki: [1, 2], yeni: [2, 1] };
    const giden: unknown[] = [];
    const gonder = async (g: unknown) => { giden.push(g); };
    expect(await siralamayiGonder(istek, 7, gonder)).toEqual({ sonuc: 'yazildi' });
    expect(giden).toEqual([{ ...istek, planSurumu: 7 }]);
    expect(await siralamayiGonder(istek, null, gonder)).toEqual({ sonuc: 'hata', ileti: 'Plan okunamadı; ekran yeniden yükleniyor', yenile: true });
    expect(giden).toHaveLength(1);
    const red = (status: number, message: string) => async () => { throw Object.assign(new Error(message), { status }); };
    expect(await siralamayiGonder(istek, 7, red(409, 'Plan değişti: ekranı yenileyip yeniden sıralayın.')))
      .toEqual({ sonuc: 'hata', ileti: 'Plan değişti: ekranı yenileyip yeniden sıralayın.', yenile: true });
    expect(await siralamayiGonder(istek, 7, red(403, 'Yetki yok'))).toEqual({ sonuc: 'hata', ileti: 'Yetki yok', yenile: false });
  });
  it('taslaktaki sıra (147 a): yalnız canlı işte etiketlenir, sıralamayı ve operatöre düşmeyi değiştirmez', () => {
    expect(siraOnayi(ie('published', { ...CANLI, siraOnayi: 'taslakta' }))).toBe('taslakta');
    expect(siraOnayi(ie('published', { ...CANLI, siraOnayi: 'onayda' }))).toBe('onayda');
    expect(siraOnayi(ie('published', CANLI))).toBe(null);
    expect(siraOnayi(ie('published', { canli: false, sira: null, eslesiyor: false, siraOnayi: 'onayda' }))).toBe(null);
    expect(siraOnayi({ status: 'published' })).toBe(null);
    const bekleyen = ie('published', { ...CANLI, siraOnayi: 'onayda' });
    expect(operatoreAcik(bekleyen)).toBe(true);
    expect(planEtiketi(bekleyen)).toBe(null);
    expect(planOnce(bekleyen, ie('published', { ...CANLI, sira: 1 }))).toBeGreaterThan(0);
  });
});

// Kart 527 (519 1 c): kuyruk Üretim Hazırlık'ın sırasıdır, operatör onu izler; canlı plan kartta referans olarak görünür.
describe('Arkon Hazırlık kuyruk sırası ve plan referansı', () => {
  const m5 = { tur: 'makine' as const, id: 5 };
  const tp = (id: number, plan: number | null, kuyruk: number | null = null, ek: object = {}) => ({ id: `tmi-ie-${id}`, status: 'published', machine: 'AI1',
    tmi: { isEmriId: id, plan: { canli: plan !== null, sira: plan, eslesiyor: true, kaynak: plan === null ? null : m5 },
      kuyruk: kuyruk === null ? null : { sira: kuyruk, kisi: 'Deneme', zaman: '2026-10-25T08:00:00Z' },
      planSaati: plan === null ? null : { baslangic: '2026-10-25T07:30:00Z', bitis: '2026-10-25T09:40:00Z' }, ...ek } });

  it('Hazırlık sırası olan iş önce (kendi sırasıyla), sırasız plan işi ardından plan sırasıyla, Arkon paketi en son', () => {
    const arkon = { id: 'x', status: 'published', machine: 'AI1' };
    const [a, b, c] = [tp(1, 1, 2), tp(2, 2, 1), tp(3, 3)];
    expect([arkon, c, a, b].sort(planOnce)).toEqual([b, a, c, arkon]);
  });

  it('plan referansı: aynı yer, öne ya da geri alınmış, plana yeni girmiş ve plan dışı iş; fark özeti', () => {
    const [a, b, c, d] = [tp(1, 1, 2), tp(2, 2, 1), tp(3, 3), tp(4, null, 3)];
    const serit = [b, a, d, c];
    const r = planReferanslari(serit);
    expect(r.get(b)).toEqual({ tur: 'farkli', metin: 'Planda 2. · öne alındı', saat: { baslangic: '2026-10-25T07:30:00Z', bitis: '2026-10-25T09:40:00Z' } });
    expect(r.get(a)?.metin).toBe('Planda 1. · geri alındı');
    expect(r.get(c)).toMatchObject({ tur: 'yeni', metin: 'Yeni · planda 3.' });
    expect(r.get(d)).toEqual({ tur: 'disi', metin: 'Plan dışı', saat: null });
    expect(planFarkOzeti(r.values())).toEqual({ tur: 'farkli', metin: 'Planla 4 fark: 2 iş sırası farklı · 1 iş plan dışı · 1 iş plana yeni girdi' });
    const ayni = planReferanslari([a, b, c].map((p) => ({ ...p, tmi: { ...p.tmi, kuyruk: null } })));
    expect([...ayni.values()].map((x) => x.metin)).toEqual(['Planla aynı · 1.', 'Planla aynı · 2.', 'Planla aynı · 3.']);
    expect(planFarkOzeti(ayni.values())).toEqual({ tur: 'ayni', metin: 'Kuyruk planla aynı sırada' });
    expect(planFarkOzeti(planReferanslari([{ id: 'x', status: 'published' }]).values())).toBe(null);
  });

  it('kuyruk isteği yalnız açık CORE iş emri paketleriyle gider; bölünmüş bütün, biten iş ve Arkon paketi girmez; sıra değişmediyse null', () => {
    const arkon = { id: 'x', status: 'published', machine: 'AI1' };
    const [a, b] = [tp(1, 1), tp(2, 2)];
    const bolunmus = tp(3, 3, null, { bolunmus: true });
    const biten = tp(4, 4, null, { bitti: true });
    const parca = { ...tp(5, null), id: 'tmi-ie-5-p2' };
    expect([a, bolunmus, biten, parca, arkon].map(kuyrukIsiMi)).toEqual([true, false, false, true, false]);
    expect(kuyrukIstegi('AI1', [a, b, arkon, biten], [b, arkon, a, biten])).toEqual({ istasyon: 'AI1', onceki: ['tmi-ie-1', 'tmi-ie-2'], yeni: ['tmi-ie-2', 'tmi-ie-1'] });
    expect(kuyrukIstegi('AI1', [a, b, arkon], [a, arkon, b])).toBe(null);
    expect(kuyrukIstegi('AI1', [a, arkon], [arkon, a])).toBe(null);
  });

  it('taşıma ve yukarı/aşağı (eski ve yeni ekran, 544 a): iş komşunun önüne konur; Arkon paketi ve gizli biten iş komşu sayılmaz', () => {
    const arkon = { id: 'x', status: 'published', machine: 'AI1' };
    const [a, b, c] = [tp(1, 1), tp(2, 2), tp(3, 3)];
    const serit = [a, arkon, b, c];
    expect(kuyrukTasimaIstegi('AI1', serit, c, 'tmi-ie-1')).toEqual({ istasyon: 'AI1', onceki: ['tmi-ie-1', 'tmi-ie-2', 'tmi-ie-3'], yeni: ['tmi-ie-3', 'tmi-ie-1', 'tmi-ie-2'] });
    expect(kuyrukTasimaIstegi('AI1', serit, a, null)?.yeni).toEqual(['tmi-ie-2', 'tmi-ie-3', 'tmi-ie-1']);
    expect(kuyrukTasimaIstegi('AI1', serit, a, 'tmi-ie-2')).toBe(null);
    expect(kuyrukAdimHedefi(serit, b, -1)).toBe('tmi-ie-1');
    expect(kuyrukAdimHedefi(serit, a, 1)).toBe('tmi-ie-3');
    expect(kuyrukAdimHedefi(serit, b, 1)).toBe(undefined);
    expect(kuyrukAdimHedefi(serit, a, -1)).toBe(null);
    expect(kuyrukAdimHedefi(serit, c, 1)).toBe(null);
  });

  it('Plana öner: kuyruğun dizilişi kaynağın plan sıralama isteği olur; kuyruk planla aynıysa istek yok', () => {
    const [a, b, c] = [tp(1, 1, 2), tp(2, 2, 1), tp(3, 3)];
    expect(planaOneriIstekleri([b, a, c])).toEqual([{ kaynak: m5, onceki: [1, 2, 3], yeni: [2, 1, 3] }]);
    expect(planaOneriIstekleri([a, b, c])).toEqual([]);
    expect(planaOneriIstekleri([tp(4, null)])).toEqual([]);
  });
});

describe('3991: yayını elle onaylı taslak (2893-2 b)', () => {
  it('elle onaylı taslak operatöre açıktır, "hazırlık bekliyor" etiketi almaz; elle onay yoksa taslak gizli kalır', () => {
    const elle = { id: 'tmi-ie-91', status: 'draft', tmi: { isEmriId: 91, plan: CANLI, yayinElle: true } };
    expect(operatoreAcik(elle)).toBe(true);
    expect(planEtiketi(elle)).toBe(null);
    expect(operatoreAcik({ ...elle, tmi: { ...elle.tmi, yayinElle: false } })).toBe(false);
    // Risk 3991 B1: Hazırlık'ta geri çekilen paket elle yayın onayıyla yeniden açılmaz.
    expect(operatoreAcik({ ...elle, version: 2, publishedAt: 1764500000000 })).toBe(false);
    expect(operatoreAcik({ ...elle, version: 1 })).toBe(false);
    expect(operatoreAcik({ ...elle, version: 0, publishedAt: null })).toBe(true);
    expect(planEtiketi({ ...elle, tmi: { ...elle.tmi, yayinElle: false } })).toBe('hazirlik-bekliyor');
  });
  it('elle onay plan kuralını açmaz: zorunlu ayarda canlı planda olmayan iş yine gizli', () => {
    expect(operatoreAcik({ id: 'tmi-ie-92', status: 'draft', tmi: { isEmriId: 92, plan: { canli: false, sira: null, eslesiyor: false, zorunlu: true }, yayinElle: true } })).toBe(false);
  });
});
