import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmEmirKalitesi, KmEmirPlani, KmEmirPlaniGovdesi, KmParcaOlcumu } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KmBalon, KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kmAc, MUAYENECI, MUHENDIS, OKUYAN, type TestKullanicisi } from '../test-ortak.tsx';
import { ornekAdim, ornekEmir, ornekListe, ornekParti, ornekSatir } from './emir-ornek.ts';
import { taslaklariBirak } from './OlcumGirisi.tsx';

afterEach(() => { cleanup(); taslaklariBirak(); vi.unstubAllGlobals(); localStorage.clear(); });

const balon = (id: number, no: number, ek: Partial<KmBalon> = {}): KmBalon => ({
  id, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: 'Mikrometre', siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false, tur: null,
  sayfa: 1, x: 10, y: 10, yaziKutusu: null, surum: 1, ...ek,
});
const RESIM: KmResim = {
  id: 1, malzemeNo: 12, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'ORN resim', revizyon: 'B', aktif: true, surum: 1, eklendi: '2026-10-20T08:00:00.000Z',
  balonlar: [balon(101, 1), balon(102, 2, { alt: null, ust: null, nominal: 'M6' })],
};
const KURAL = { kimlik: 'k1', ne: 'ilk' as const, kim: ['operator' as const], balonlar: 'hepsi' as const };
const PARCA: KmStudyoParcaCevabi = { resimler: [RESIM], alinmamis: 0, numunePlanlari: [{ opNo: 10, surum: 2, kurallar: [KURAL] }], operasyonlar: [{ operasyonId: 501, opNo: 10, ad: 'Tornalama' }] };
const EMIR = ornekEmir({ malzemeNo: 12, olcu: 2, resimler: [{ id: 1, ad: 'ORN resim', revizyon: 'B' }], malzemeLotlari: ['ORN-ML-1'], is: { kod: 'olculecek', opNo: 10, adet: 2 } });
const olcum = (id: number, balonId: number, ek: Partial<KmParcaOlcumu> = {}): KmParcaOlcumu =>
  ({ id, balonId, deger: '10', nitel: null, uygun: true, kaynak: 'kalite', kisi: 'Deneme Ölçen', zaman: '2026-12-04T06:40:00.000Z', ...ek });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function kur(emir: KmEmirKalitesi, k: TestKullanicisi = MUAYENECI, ek: { olcumler?: Record<string, KmParcaOlcumu[]>; yaz?: () => Response | null; plan?: KmEmirPlani[]; planYaz?: () => Response | null } = {}) {
  const giden: unknown[] = [], okunan: string[] = [], planlar: KmEmirPlaniGovdesi[] = [];
  let sayfa = emir;
  kmAc('is-emirleri', k, {}, {
    parcalar: [{ malzemeNo: 12, kod: 'P-1', ad: 'Deneme Mil', aktif: true }], studyo: { parcalar: { 12: PARCA } },
    uc: (yontem, yol, govde) => {
      if (yontem === 'POST' && yol === '/kalite-merkezi/studyo/olcumler/yaz') { giden.push(govde); return ek.yaz?.() ?? json(200, { olcumler: [] }); }
      // Yazınca sıradaki plan okunur: başkasının kaydettiği plan böyle gelir.
      if (yol.endsWith('/numune-plani') && ek.plan) {
        if (yontem === 'GET') return json(200, ek.plan[Math.min(planlar.length, ek.plan.length - 1)]);
        planlar.push(govde as KmEmirPlaniGovdesi);
        return ek.planYaz?.() ?? json(200, ek.plan[0]);
      }
      if (yontem !== 'GET' || !yol.startsWith('/kalite-merkezi/uretim-emirleri')) return null;
      okunan.push(yol);
      const parca = /olcumler\?(.*)$/.exec(yol);
      if (parca) return json(200, { olcumler: ek.olcumler?.[parca[1]!] ?? [] });
      return json(200, yol === '/kalite-merkezi/uretim-emirleri/1' ? sayfa : ornekListe([ornekSatir({ is: emir.is, olcu: 2, planli: 1, olculen: 2 })]));
    },
  });
  return { giden, okunan, planlar, degis: (e: KmEmirKalitesi) => { sayfa = e; } };
}
async function pencereAc(op = 10): Promise<HTMLElement> {
  fireEvent.click(await screen.findByText('UE-1'));
  fireEvent.click(await screen.findByRole('button', { name: `OP ${String(op)} aç` }));
  return screen.findByRole('dialog', { name: new RegExp(`^OP ${String(op)} `) });
}
const ALAN1 = 'Ölçü 1, Ø10: ölçülen', ALAN2 = 'Ölçü 2, M6: sonuç';
const olcumAc = async (): Promise<HTMLElement> => { const p = await pencereAc(); await within(p).findByLabelText(ALAN1); return p; };
const yaz = (p: HTMLElement, alan: string, deger: string) => { fireEvent.change(within(p).getByLabelText(alan), { target: { value: deger } }); };

describe('5682 üretim emirleri listesi', () => {
  it('eksik planı ve sıradaki işi gösterir; süzgeç ve arama sunucuya gider, emre girip dönünce süzgeç durur', async () => {
    const { okunan } = kur(EMIR);
    const tablo = await screen.findByRole('table', { name: 'Üretim emirleri' });
    await within(tablo).findByText('OP 10: 2 ölçülecek');
    expect(within(tablo).getByText('1 / 2 adım')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Bütün açık emirler/ }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Emir ara' }), { target: { value: 'UE' } });
    await waitFor(() => { expect(okunan.at(-1)).toMatch(/goster=acik.*ara=UE|ara=UE.*goster=acik/); });
    fireEvent.click(await screen.findByText('UE-1'));
    fireEvent.click(await screen.findByRole('button', { name: 'Üretim emirleri' }));
    await screen.findByRole('table', { name: 'Üretim emirleri' });
    expect(okunan.at(-1)).toMatch(/goster=acik/);
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Emir ara' }).value).toBe('UE');
  });
});

describe('5682 operasyon tablosu', () => {
  it('her operasyonun planı tek tablodadır; fason adım açılmaz, plansız ve ölçüsüz adım söylenir', async () => {
    kur({ ...EMIR, adimlar: [
      ornekAdim(), ornekAdim({ isEmriId: 12, opNo: 20, ad: 'Frezeleme', balonlar: [], plan: null, hal: 'olcu-yok', halAdedi: null, partiler: [] }),
      ornekAdim({ isEmriId: 13, opNo: 30, ad: 'Kaplama', tur: 'fason', hal: 'gkk', halAdedi: null, plan: null, balonlar: [], partiler: [] }),
    ] });
    fireEvent.click(await screen.findByText('UE-1'));
    const tablo = await screen.findByRole('table', { name: 'Operasyonların kalite planı' });
    expect(within(tablo).getByText('İlk parça, her 5 parçada bir')).toBeTruthy();
    expect(within(tablo).getByText('Ölçü yok')).toBeTruthy();
    expect(within(tablo).getAllByRole('button', { name: /^OP \d+ aç$/ }).map((d) => d.getAttribute('aria-label'))).toEqual(['OP 10 aç', 'OP 20 aç']);
    expect(screen.getByText('ORN-ML-1')).toBeTruthy();
  });
});

describe('5682 ölçüm penceresi', () => {
  it('ölçüm parça sırasıyla yazılır; bitince sonraki sayılmış parçaya geçilir', async () => {
    const { giden } = kur({ ...EMIR, adimlar: [ornekAdim()] });
    const p = await olcumAc();
    expect((await within(p).findByRole('button', { name: /^1\. parça/ })).getAttribute('aria-pressed')).toBe('true');
    yaz(p, ALAN1, '10,05'); yaz(p, ALAN2, 'gecer');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet, sonraki parça' }));
    await waitFor(() => { expect(giden).toEqual([{ uretimEmriId: 1, isEmriId: 11, parcaSirasi: 1, olcumler: [{ balonId: 101, deger: '10.05' }, { balonId: 102, nitel: 'gecer' }] }]); });
    await waitFor(() => { expect(within(p).getByRole('button', { name: /^5\. parça/ }).getAttribute('aria-pressed')).toBe('true'); });
    expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).value).toBe('');
    expect(within(p).getByRole('button', { name: /^10\. parça, ölçülecek, henüz sayılmadı/ })).toBeTruthy();
  });

  it('Enter boş alana, son alanda kayda gider; okunamayan değer gönderilmez', async () => {
    const { giden } = kur({ ...EMIR, adimlar: [ornekAdim()] });
    const p = await olcumAc();
    yaz(p, ALAN1, 'on');
    fireEvent.keyDown(within(p).getByLabelText(ALAN1), { key: 'Enter' });
    expect(document.activeElement).toBe(within(p).getByLabelText(ALAN2));
    yaz(p, ALAN2, 'gecmez');
    fireEvent.keyDown(within(p).getByLabelText(ALAN2), { key: 'Enter' });
    expect(await within(p).findByText(/Okunamayan değer var/)).toBeTruthy();
    expect(giden).toEqual([]);
    yaz(p, ALAN1, '10');
    fireEvent.keyDown(within(p).getByLabelText(ALAN2), { key: 'Enter' });
    await waitFor(() => { expect(giden).toHaveLength(1); });
  });

  it('kaydedilmeyen değer parça değişince, pencere kapanınca ve kayıt reddedilince durur', async () => {
    const { giden } = kur({ ...EMIR, adimlar: [ornekAdim()] }, MUAYENECI, { yaz: () => json(409, { kod: 'CAKISMA', mesaj: 'Bu lotun kararı verildi.' }) });
    const p = await olcumAc();
    yaz(p, ALAN1, '10,02');
    fireEvent.click(within(p).getByRole('button', { name: /^5\. parça/ }));
    expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).value).toBe('');
    fireEvent.click(within(p).getByRole('button', { name: /^1\. parça.*kaydedilmemiş değer var/ }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet, sonraki parça' }));
    expect(await within(p).findByText(/Bu lotun kararı verildi\. Yazdıklarınız duruyor/)).toBeTruthy();
    expect(giden).toHaveLength(1);
    fireEvent.click(within(p).getAllByRole('button', { name: 'Kapat' })[0]!);
    expect(await screen.findByText('Kaydedilmemiş ölçü var')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'OP 10 aç' }));
    const yine = await screen.findByRole('dialog', { name: /^OP 10 / });
    expect((await within(yine).findByLabelText<HTMLInputElement>(ALAN1)).value).toBe('10,02');
  });

  it('pencere açıkken iş yeniden bölünürse yazılan değer ekranda durur; bırakılınca yeni partiler ölçülür', async () => {
    const sayfa = { ...EMIR, adimlar: [ornekAdim()] };
    const k = kur(sayfa, MUAYENECI, { yaz: () => {
      k.degis({ ...sayfa, adimlar: [ornekAdim({ partisiz: 3, partiler: [ornekParti({ no: 1, adet: 5 }), ornekParti({ no: 2, adet: 5 })] })] });
      return json(409, { kod: 'CAKISMA', mesaj: 'Bu parça işin şimdiki partilerinde yok.' });
    } });
    const p = await olcumAc();
    yaz(p, ALAN1, '10,02');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet, sonraki parça' }));
    expect(await within(p).findByText('Yazdığınız ölçünün parçası artık listede yok')).toBeTruthy();
    expect(within(p).getByLabelText<HTMLInputElement>(ALAN1)).toMatchObject({ value: '10,02', disabled: true });
    expect(within(p).getByText(/3 parçanın hangi partide sayıldığı bilinmiyor/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Yazılanı bırak' }));
    await waitFor(() => { expect(within(p).getByRole('tab', { name: /^Parti 1/ }).getAttribute('aria-selected')).toBe('true'); });
    expect(within(p).getByLabelText<HTMLInputElement>(ALAN1)).toMatchObject({ value: '', disabled: false });
    expect(within(p).queryByText('Yazdığınız ölçünün parçası artık listede yok')).toBeNull();
  });

  it('ölçülmüş parçada geçerli değer ve öncekiler görünür; yalnız değişen gönderilir', async () => {
    const parti = ornekParti({ numuneler: [{ sira: 1, kume: 0, hal: 'tamam', eksik: 0 }], yapilan: 1, olculecek: 0 });
    const { giden } = kur({ ...EMIR, adimlar: [ornekAdim({ partiler: [parti], hal: 'olculdu', halAdedi: null })] }, MUAYENECI, {
      olcumler: { 'sira=1': [olcum(3, 101, { deger: '10.03' }), olcum(1, 101, { deger: '10.3', uygun: false }), olcum(2, 102, { deger: null, nitel: 'gecer' })] },
    });
    const p = await olcumAc();
    await waitFor(() => { expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).value).toBe('10,03'); });
    expect(within(p).getByText('Önce 10,3')).toBeTruthy();
    expect(within(p).getByRole<HTMLButtonElement>('button', { name: 'Kaydet, sonraki parça' }).disabled).toBe(true);
    yaz(p, ALAN1, '10,3');
    expect(within(p).getByText('Sınır dışı')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet, sonraki parça' }));
    await waitFor(() => { expect(giden).toEqual([{ uretimEmriId: 1, isEmriId: 11, parcaSirasi: 1, olcumler: [{ balonId: 101, deger: '10.3' }] }]); });
  });

  it('bölünmüş işte her parti kendi ölçümünü ister ve ölçüm partisiyle yazılır', async () => {
    const { giden } = kur({ ...EMIR, adimlar: [ornekAdim({ partiler: [ornekParti({ no: 1, adet: 4 }), ornekParti({ no: 2, adet: 6 })] })] });
    const p = await olcumAc();
    yaz(p, ALAN1, '10');
    fireEvent.click(within(p).getByRole('tab', { name: /^Parti 2/ }));
    expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).value).toBe('');
    yaz(p, ALAN1, '9,95');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet, sonraki parça' }));
    await waitFor(() => { expect(giden).toEqual([{ uretimEmriId: 1, isEmriId: 11, parcaSirasi: 1, parti: 2, olcumler: [{ balonId: 101, deger: '9.95' }] }]); });
  });

  it('başlamamış adımda, kararı verilmiş lotta ve okuyanda alanlar kapalı, neden yazılıdır', async () => {
    const lot = { no: 'LOT-7', sonuc: 'Ret' as const, kisi: 'Deneme Kaliteci', tarih: '2026-12-04' };
    for (const [adim, k, neden] of [
      [ornekAdim({ durum: 'bekliyor' }), MUAYENECI, /Bu operasyon başlamadı/],
      [ornekAdim({ tur: 'kalite', partiler: [ornekParti({ karar: lot })] }), MUAYENECI, /Lot kararı verildi/],
      [ornekAdim(), OKUYAN, /yetkiniz yok/],
    ] as const) {
      kur({ ...EMIR, adimlar: [adim] }, k);
      const p = await olcumAc();
      expect(await within(p).findByText(neden)).toBeTruthy();
      expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).disabled).toBe(true);
      expect(within(p).queryByRole('button', { name: 'Kaydet, sonraki parça' })).toBeNull();
      cleanup();
    }
  });

  it('lot kararının neyi değiştirdiği karardan önce yazar; verilmiş karar numarasıyla görünür', async () => {
    const kalite = (ek: Parameters<typeof ornekParti>[0]) => ornekAdim({ tur: 'kalite', partiler: [ornekParti({ siniflar: [{ sinif: 'Kritik', n: 10, ac: 0, bulunan: 1 }, { sinif: 'Majör', n: 10, ac: 2, bulunan: 2 }], ...ek })] });
    kur({ ...EMIR, adimlar: [kalite({})] });
    let bolge = within(await pencereAc()).getByRole('region', { name: 'Lot kararı' });
    expect(within(bolge).getByText(/stokta kırmızı olur/)).toBeTruthy();
    expect(within(bolge).getByText(/stoğa ve sevke açılır/)).toBeTruthy();
    expect(within(bolge).getByText(/kalite istasyonu verir/)).toBeTruthy();
    const kirmizi = (sinif: string) => within(bolge).getByText(sinif).closest('tr')!.querySelector('.tc-rozet-hata') !== null;
    expect([kirmizi('Kritik'), kirmizi('Majör')]).toEqual([true, false]);
    cleanup();
    kur({ ...EMIR, adimlar: [kalite({ karar: { no: 'LOT-7', sonuc: 'Ret', kisi: 'Deneme Kaliteci', tarih: '2026-12-04' } })] });
    bolge = within(await pencereAc()).getByRole('region', { name: 'Lot kararı' });
    const bant = within(bolge).getByText('Lot reddedildi · LOT-7').closest('.tc-bant')!;
    expect(bant.textContent).toMatch(/stokta kırmızı olur/);
    expect(bant.textContent).not.toMatch(/sağlam sayılır/);
    expect(within(bolge).queryByText('Kabul edilirse')).toBeNull();
  });
});

describe('5682 plan ve yeniden başlatma', () => {
  const PLAN: KmEmirPlani = { emir: null, parca: { kurallar: [KURAL], surum: 2 }, parcaYeri: { opNo: 10, operasyonId: 501 }, etkilenen: 3 };
  async function planAc(planlar: KmEmirPlani | KmEmirPlani[] = PLAN, yaz?: () => Response | null) {
    const k = kur({ ...EMIR, adimlar: [ornekAdim()] }, MUHENDIS, { plan: Array.isArray(planlar) ? planlar : [planlar], ...(yaz ? { planYaz: yaz } : {}) });
    const degistir = within(await pencereAc()).getByRole<HTMLButtonElement>('button', { name: 'Değiştir' });
    await waitFor(() => { expect(degistir.disabled).toBe(false); });
    fireEvent.click(degistir);
    const p = await screen.findByRole('dialog', { name: /numune planı/ });
    await within(p).findByRole('group', { name: 'Plan nerede geçsin' });
    return { ...k, p, kaydet: within(p).getByRole<HTMLButtonElement>('button', { name: 'Kaydet' }) };
  }

  it('emrin planı parçanın planından açılır, ölçüler tek tek seçilir; varsayılan yalnız bu emirdir ve ilk parça onayı kalkınca sorulur', async () => {
    const { planlar, okunan, p, kaydet } = await planAc();
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText('1. kural ölçüler'), { target: { value: 'secili' } });
    const olculer = within(p).getByRole('group', { name: '1. kuralın ölçüleri' });
    fireEvent.click(within(olculer).getByLabelText(/^1 · Ø10/));
    const once = okunan.filter((y) => y.endsWith('/1')).length;
    fireEvent.click(kaydet);
    const soru = await screen.findByRole('dialog', { name: 'İlk parça onayı istenmeyecek' });
    expect(planlar).toEqual([]);
    fireEvent.click(within(soru).getByRole('button', { name: 'Yine de kaydet' }));
    await waitFor(() => { expect(planlar).toEqual([{ hedef: 'emir', kurallar: [{ ...KURAL, balonlar: [2] }], emirSurumu: null, parcaSurumu: 2 }]); });
    await waitFor(() => { expect(okunan.filter((y) => y.endsWith('/1')).length).toBeGreaterThan(once); });
    expect(screen.queryByRole('dialog', { name: /numune planı/ })).toBeNull();
  });

  it('"Parçanın planı olsun" etkilenecek emir sayısını kaydetmeden yazar; başkasının kaydı üstüne yazılmaz', async () => {
    const { planlar, p, kaydet } = await planAc([PLAN, { ...PLAN, parca: { kurallar: [], surum: 3 } }], () => json(409, { kod: 'CAKISMA', mesaj: 'ORN başkası değiştirdi.' }));
    fireEvent.click(within(p).getByLabelText('Parçanın planı olsun'));
    expect(within(p).getByText(/3 açık emri daha yeni plana geçer/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kural ekle' }));
    fireEvent.click(kaydet);
    expect(await within(p).findByText('Plan siz düzenlerken değişti')).toBeTruthy();
    expect(planlar.map((g) => g.hedef)).toEqual(['parca']);
    expect(kaydet.disabled).toBe(true);
    fireEvent.click(within(p).getByRole('button', { name: 'Güncelini yükle' }));
    expect(await screen.findByText('Kural yok: bu operasyonda ölçüm istenmez.')).toBeTruthy();
  });

  it('kendi planı olan emir parçanın planına döner; emre yazılan plan, kilit nedeni ve boşta kalan plan görünür', async () => {
    const ozel = { ...PLAN, emir: { kurallar: [KURAL], surum: 4, kisi: 'Deneme Mühendis', zaman: '2026-12-04T06:40:00.000Z' } };
    const { planlar, p } = await planAc(ozel);
    expect(within(p).getByText(/Bu emrin kendi planı var: Deneme Mühendis/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Parçanın planına dön' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Parçanın planına dön' })).getByRole('button', { name: 'Parçanın planına dön' }));
    await waitFor(() => { expect(planlar).toEqual([{ hedef: 'emir', kurallar: null, emirSurumu: 4, parcaSurumu: 2 }]); });
    cleanup();
    const plan = { ...ornekAdim().plan!, kaynak: 'emir' as const, tabanGecti: true, kurallar: [{ ...KURAL, balonlar: [9] }] };
    kur({ ...EMIR, bostaPlanlar: [{ opNo: 30 }], adimlar: [ornekAdim({ plan, planKilidi: 'kararli', terminalEski: true })] }, MUHENDIS);
    const adim = await pencereAc();
    expect(screen.getByText(/^OP 30 için bu emre yazılmış numune planı kullanılmıyor/)).toBeTruthy();
    expect(within(adim).getByText('Lot kararı verildi, plan değişmez')).toBeTruthy();
    expect(within(adim).queryByRole('button', { name: 'Değiştir' })).toBeNull();
    expect(within(adim).getByText(/^Bu emrin planı/)).toBeTruthy();
    expect(within(adim).getByText('Emrin lot kuralı uygulanmıyor')).toBeTruthy();
    expect(within(adim).getByText(/eski numune planıyla duruyor/)).toBeTruthy();
    expect(await within(adim).findByText('Planda adı geçen ölçü 9 resimde yok')).toBeTruthy();
  });

  it('kalite adımında yalnız lot kuralı düzenlenir ve bu lotta kaç parça ölçüleceği yazar', async () => {
    const aql = { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' } as const;
    kur({ ...EMIR, adimlar: [ornekAdim({ tur: 'kalite', plan: { kaynak: 'genel', kurallar: [], aql, siddet: 'Normal', tabanGecti: false }, partiler: [ornekParti({ adet: 500 })] })] }, MUHENDIS, { plan: [PLAN] });
    const degistir = within(await pencereAc()).getByRole<HTMLButtonElement>('button', { name: 'Değiştir' });
    await waitFor(() => { expect(degistir.disabled).toBe(false); });
    fireEvent.click(degistir);
    const p = await screen.findByRole('dialog', { name: /numune planı/ });
    expect(await within(p).findByText('500 parçalık lotta 50 parça ölçülür; sıkılaştırılmış muayenede 80 parça.')).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Kural ekle' })).toBeNull();
    fireEvent.change(within(p).getByLabelText('1. kural Majör AQL'), { target: { value: '0.65' } });
    expect(within(p).getByText(/^500 parçalık lotta 80 parça ölçülür/)).toBeTruthy();
    expect(within(p).getByText(/1 kural kalite adımında geçmez/)).toBeTruthy();
  });

  it('muayeneci planı değiştiremez; durdurulan parçayı yalnız kalite mühendisi yeniden başlatır', async () => {
    const durdu = { ...EMIR, adimlar: [ornekAdim({ tur: 'kalite', hal: 'durduruldu', halAdedi: null, partiler: [ornekParti({ numuneler: [], kumeler: [], olculecek: 0 })] })] };
    kur(durdu);
    let p = await pencereAc();
    expect(within(p).queryByRole('button', { name: 'Değiştir' })).toBeNull();
    expect(within(p).queryByRole('button', { name: 'Yeniden başlat' })).toBeNull();
    cleanup();
    kur(durdu, MUHENDIS);
    p = await pencereAc();
    fireEvent.click(within(p).getByRole('button', { name: 'Yeniden başlat' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kabul muayenesini yeniden başlat' })).getByRole('button', { name: 'Yeniden başlat' }));
    expect(await screen.findByText('Sıkılaştırılmış muayeneyle yeniden başlatıldı')).toBeTruthy();
  });
});
