import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep, Teklif } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { YAZAN_OTURUM, acikPencere, bas, dugmesi, ekranliBagla, gonderDugmesi, karsilastirma, menuOgesi, onayaGonderBas, reactYaz, secDugmesi, secimGerekcesi, sekme, talebiAc, talepYuklendi, testOturumuYaz } from './test-ekrani.ts';

const K1 = '00000000-0000-4000-8000-0000000000c1';
const K2 = '00000000-0000-4000-8000-0000000000c2';
const QA = '00000000-0000-4000-8000-0000000000a1';
const QB = '00000000-0000-4000-8000-0000000000b1';
const teklif = (id: string, firmaId: number, ad: string, fiyat: string, ek: Partial<Teklif['fiyatlar'][number]> = {}): Teklif => ({
  id, firmaId, tedarikciAdi: ad, teklifTarihi: '2026-10-05', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0',
  nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 0, avansYuzdesi: '0', garantiAy: 12,
  teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0,
  fiyatlar: [{ kalemId: K1, birimFiyat: fiyat, ...ek }, { kalemId: K2, birimFiyat: fiyat }],
});
const talep = (ek: Partial<Talep> = {}): Talep => ({
  id: '00000000-0000-4000-8000-000000000101', no: 'ST-2026-001', baslik: 'Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'Deneme Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
  oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'degerlendirme', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: K1, katalogId: null, ad: 'Deneme kalem', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }, { id: K2, katalogId: null, ad: 'Bağlı kalem', ozellik: '', miktar: '5', birim: 'adet', kategori: '' }],
  teklifIstekleri: [], teklifler: [teklif(QA, 3, 'Deneme A', '100', { enAzMiktar: '5' }), teklif(QB, 4, 'Deneme B', '150')],
  karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
  kalemBaglari: [{ kalemId: K2, uygulanan: null, fason: null }],
  ...ek,
});
const acilis = (t: Talep, islemler?: string[]): AcilisCevabi => ({
  kullanici: { id: 7, ad: 'Deneme Alıcı', ...(islemler ? { islemler } : {}) }, talepler: [t], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
} as AcilisCevabi);

type Istek = { yol: string; govde: unknown };
function sunucu(t: Talep, zarf: unknown[] = []): Istek[] {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (yol: string, init?: RequestInit) => {
    const govde = init?.body ? JSON.parse(String(init.body)) : null;
    istekler.push({ yol: String(yol), govde });
    const cevap = String(yol).includes('/kalem-zarflari') ? { kalemler: zarf }
      : String(yol).includes('/kaydet') ? { ...(govde as Talep), id: t.id, no: t.no, surum: (govde as Talep).surum + 1 } : acilis(t);
    return new Response(JSON.stringify(cevap), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  return istekler;
}
async function ac(t: Talep): Promise<{ kok: HTMLElement; kapat: () => void }> {
  testOturumuYaz(YAZAN_OTURUM);
  const kok = document.createElement('div');
  document.body.append(kok);
  const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
  await vi.waitFor(() => expect(talepYuklendi(t.id)).toBe(true));
  talebiAc(t.id);
  await vi.waitFor(() => expect(sekme(kok, 'compare')).not.toBeNull());
  sekme(kok, 'compare')!.click();
  await vi.waitFor(() => expect(karsilastirma(kok)).not.toBeNull());
  return { kok, kapat };
}
/** Bölme penceresi tablonun menüsündedir: önce kalem seçilir. */
function bolmeyeGit(kok: HTMLElement): void { bas(dugmesi(kok, 'Karşılaştırma işlemleri')!); bas(menuOgesi('Miktarı böl')!); }
const seciliFirma = (kok: HTMLElement, sira: number) => [...karsilastirma(kok)!.querySelectorAll('tbody tr')].filter((x) => x.querySelector('.tk-kutu'))[sira]?.querySelector('.tk-kutu[data-secili] .tk-hucre')?.getAttribute('aria-label') ?? null;
const yaz = (el: HTMLInputElement, v: string) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };

afterEach(() => { vi.unstubAllGlobals(); testOturumuYaz(null); document.body.innerHTML = ''; });

describe('3442-5 kalem kalem karşılaştırma ve bölme', () => {
  it('menüdeki "Miktarı böl" kalemleri listeler; bağlı kalemde Böl kapalıdır ve nedeni yazılır', async () => {
    const t = talep();
    sunucu(t);
    const { kok, kapat } = await ac(t);
    bolmeyeGit(kok);
    const p = acikPencere()!;
    expect(dugmesi(p, 'Deneme kalem: miktarı böl')!.disabled).toBe(false);
    expect(dugmesi(p, 'Bağlı kalem: miktarı böl')!.disabled).toBe(true);
    expect(p.textContent).toContain('bağlı kalem bölünemez');
    kapat();
  });

  it('Böl: toplam eşit olmadan bölünmez; bölünen satırlar kendi tedarikçisinde, öteki kalemin seçimi yerinde; karar çubuktan gider', async () => {
    const t = talep({ durum: 'teklif_isteniyor' });
    const istekler = sunucu(t);
    const { kok, kapat } = await ac(t);
    bas(secDugmesi(kok, 'Deneme kalem', 'Deneme B')!);
    bas(secDugmesi(kok, 'Bağlı kalem', 'Deneme B')!);
    bolmeyeGit(kok);
    bas(dugmesi(acikPencere()!, 'Deneme kalem: miktarı böl')!);
    const dugme = document.querySelector<HTMLButtonElement>('[data-act="kk-bol-yes"]')!;
    await vi.waitFor(() => expect(document.querySelector<HTMLElement>('#kk-kabul')?.dataset.kkKabul).toBe('tamam'));
    const a = document.querySelector<HTMLInputElement>(`[data-kk-q="${QA}"]`)!, b = document.querySelector<HTMLInputElement>(`[data-kk-q="${QB}"]`)!;
    // Pencere kişinin seçtiği tedarikçiyle açılır.
    expect([a.value, b.value]).toEqual(['0', '10']);
    expect(dugme.disabled).toBe(true);
    yaz(a, '6'); yaz(b, '3');
    expect(dugme.disabled).toBe(true);
    expect(document.querySelector('#kk-ozet')!.textContent).toContain('eşit değil');
    yaz(a, '4'); yaz(b, '6');
    // Pay en az miktarın altında: sipariş en az miktarla verilir, uyarılır (1099 a).
    expect(document.querySelector('#kk-ozet')!.textContent).toContain('en az 5');
    yaz(a, '5'); yaz(b, '5');
    expect(dugme.disabled).toBe(false);
    // Pay en az miktarda kaldığı için birim tam kalemdekiyle aynı; kademe notu yalnız fiyat farklıysa yazılır.
    expect(document.querySelector('[data-kk-kademe]')).toBeNull();
    // Bölme onaya göndermez: seçilmemiş kalem öneriyle gitmesin.
    expect(document.querySelectorAll('[data-kk-pencere] ~ .mf [data-act^="kk-"], .mf [data-act^="kk-"]')).toHaveLength(1);
    dugme.click();
    await vi.waitFor(() => expect(istekler.some((i) => i.yol.endsWith('/kaydet'))).toBe(true));
    const g = istekler.find((i) => i.yol.endsWith('/kaydet'))!.govde as Talep;
    const bolunen = g.kalemler.filter((x) => x.ad === 'Deneme kalem');
    expect(bolunen.map((x) => Number(x.miktar))).toEqual([5, 5]);
    expect(bolunen.some((x) => x.id === K1)).toBe(false);
    expect(g.kalemler.find((x) => x.id === K2)?.miktar).toBe('5');
    expect([g.karar, g.durum]).toEqual([null, 'degerlendirme']);
    expect(g.hareketler.at(-1)?.metin).toContain('Deneme kalem 10 → 5 Deneme A + 5 Deneme B');
    await vi.waitFor(() => expect([0, 1, 2].map((i) => seciliFirma(kok, i)?.split(': ')[1]?.split(',')[0])).toEqual(['Deneme A', 'Deneme B', 'Deneme B']));
    reactYaz(secimGerekcesi(kok)!, 'Termin riski');
    const once = istekler.length;
    await vi.waitFor(() => expect(gonderDugmesi(kok)?.disabled).toBe(false));
    onayaGonderBas(kok);
    await vi.waitFor(() => expect(istekler.slice(once).some((i) => i.yol.endsWith('/kaydet'))).toBe(true));
    const g2 = istekler.slice(once).find((i) => i.yol.endsWith('/kaydet'))!.govde as Talep;
    expect(g2.karar?.mod).toBe('bolunmus');
    expect(g2.karar?.bolunme).toEqual(expect.arrayContaining([{ kalemId: bolunen[0]!.id, teklifId: QA }, { kalemId: bolunen[1]!.id, teklifId: QB }, { kalemId: K2, teklifId: QB }]));
    expect(g2.durum).toBe('onayda');
    kapat();
  });

  it('kabul sınırı daraltılmış kalem bölünmez', async () => {
    const t = talep({ id: '00000000-0000-4000-8000-000000000103', no: 'ST-2026-003' });
    sunucu(t, [{ kalemId: K1, malzemeNo: 9, kabul: { yalnizAyni: true, sartliKabul: false, kaliteler: null, durumlar: null, payMm: null }, zarf: { kaliteler: [], durumlar: [], payMm: null } }]);
    const { kok, kapat } = await ac(t);
    bolmeyeGit(kok);
    bas(dugmesi(acikPencere()!, 'Deneme kalem: miktarı böl')!);
    await vi.waitFor(() => expect(document.querySelector<HTMLElement>('#kk-kabul')?.dataset.kkKabul).toBe('red'));
    yaz(document.querySelector<HTMLInputElement>(`[data-kk-q="${QA}"]`)!, '5'); yaz(document.querySelector<HTMLInputElement>(`[data-kk-q="${QB}"]`)!, '5');
    expect(document.querySelector<HTMLButtonElement>('[data-act="kk-bol-yes"]')!.disabled).toBe(true);
    expect(document.querySelector('#kk-kabul')!.textContent).toContain('kabul sınırını daraltmış');
    kapat();
  });

  it('onaylanmış kararda bölme ve seçim yoktur, kutular yalnız okunur', async () => {
    // Önceki testlerin talebi (sürüm 2) bellekte kalır; ayrı kimlik.
    const t = talep({
      id: '00000000-0000-4000-8000-000000000102', no: 'ST-2026-002', durum: 'onayda',
      karar: { mod: 'tek', teklifId: QA, bolunme: [], gerekce: '', kararVerenKisiId: 7, kararVerenAdi: 'Deneme Alıcı', kararTarihi: '2026-10-12', ogrenilenler: '', sabitKurlar: [], siparisler: [], kurKilidi: null },
      onaylar: [{ id: '00000000-0000-4000-8000-0000000000e1', zaman: '2026-10-12T09:00:00.000Z', kisiId: 8, kisiAdi: 'Deneme Onaylayan', sonuc: 'onay', dortGozsuz: false, notlar: '' }],
    });
    sunucu(t);
    const { kok, kapat } = await ac(t);
    bas(dugmesi(kok, 'Karşılaştırma işlemleri')!);
    expect(menuOgesi('Miktarı böl')).toBeNull();
    expect(secDugmesi(kok, 'Deneme kalem', 'Deneme B')).toBeNull();
    expect(seciliFirma(kok, 0)).toContain('Deneme A');
    kapat();
  });
});
