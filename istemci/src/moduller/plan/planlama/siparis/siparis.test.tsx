import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import type { CalismaKomutu } from '../kayit.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import type { DegerlendirmeCevabi, Degerlendirici } from './degerlendirme.ts';
import { PartiBolme, PartiBolmeKarti, PlanSecenekleriKarti, TerminUzatma, TerminUzatmaKarti } from './Degerlendirme.tsx';
import { KatsayiKarti } from './FasonSuresi.tsx';
import { kayitliPlan } from './kurallar.ts';
import { calismaKur } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const dugme = (ad: string | RegExp) => screen.getByRole('button', { name: ad }) as HTMLButtonElement;

describe('Fason süreleri', () => {
  it('3355: firması belirlenmemiş fason hattı ve Bekleme fasoncu katsayı tablosunda yer almaz', () => {
    const { D } = calismaKur();
    render(<BildirimSaglayici><KatsayiKarti D={{ ...D, fasoncular: [{ id: 'F1', ad: 'ORNEK Fason', sureGun: 2 }, { id: '~belirsiz', ad: 'Firma belirlenmedi', sureGun: 7 }, { id: '~bekleme', ad: 'Bekleme' }] }} komut={null} uyar={vi.fn()} /></BildirimSaglayici>);
    const tablo = screen.getByRole('table', { name: 'Fasoncu katsayıları' });
    expect(within(tablo).getAllByRole('row').slice(1).map((x) => x.querySelector('b')?.textContent)).toEqual(['ORNEK Fason']);
    // 4381 a: dönüş günü adımındır; firmanın süresi ve ondan türeyen varsayılan dönüş gösterilmez.
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Fasoncu', 'Katsayı ×', 'Ek gün / 100 adet']);
  });
});

describe('Değerlendirme kartı (uç açılınca)', () => {
  const cevap = (maliyetGorunur: boolean): DegerlendirmeCevabi<'plan-secenekleri'> => ({
    calismaSurumu: 9, dataVer: 3, baslangic: '2026-10-19', simdi: 7, maliyetGorunur,
    sonuc: { tur: 'plan-secenekleri', bedeliBilinmeyenEkMesai: false, secenekler: [{ denge: 25, carpan: 4, ekMesai: [], ekMesaiTl: null, geciken: 1, isSayisi: 2, gecikmeSaat: 15, netKar: maliyetGorunur ? 500 : null, eksik: 0, plan: { dataVer: 3, ops: {}, J: {} } }] },
  });
  const ciz = (d: Degerlendirici | null, komut: CalismaKomutu | null, alabilir: boolean, yenile = vi.fn()) => render(
    <BildirimSaglayici>
      <PlanSecenekleriKarti degerlendir={d} yenile={yenile} komut={komut} alabilir={alabilir} kim="Deneme Kisi" simdikiDenge={50} />
    </BildirimSaglayici>,
  );
  const HESAPLA = 'Seçenekleri hesapla';

  it('kapalıyken kart eski gövdesiyle yerinde, hesap düğmesi pasif, not yazılır', () => {
    ciz(null, null, true);
    expect(document.querySelector('[data-kapali="motor"]')).toBeTruthy();
    expect(dugme(HESAPLA).disabled).toBe(true);
    expect(screen.getByText(/termin önce, dengeli ve kâr önce/)).toBeTruthy();
  });

  it('hesap düğmeyle istenir; plan yazan seçeneği alır, komut yalnız bir değişiklik yapar', async () => {
    const d = vi.fn(async () => cevap(true)) as unknown as Degerlendirici;
    const komut = { degistir: vi.fn(() => true), geriAl: vi.fn(), geriAlinabilir: vi.fn() } as unknown as CalismaKomutu;
    ciz(d, komut, true);
    expect(d).not.toHaveBeenCalled();
    fireEvent.click(dugme(HESAPLA));
    fireEvent.click(await screen.findByRole('button', { name: 'Bu planı al' }));
    expect(d).toHaveBeenCalledWith({ tur: 'plan-secenekleri' });
    expect(komut.degistir).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Net kâr')).toBeTruthy();
    expect(dugme('Yeniden hesapla')).toBeTruthy();
  });

  it('maliyet görünmeyen cevapta kâr sütunu yoktur; plan yazmayan seçeneği alamaz (reddedilen)', async () => {
    const d = vi.fn(async () => cevap(false)) as unknown as Degerlendirici;
    ciz(d, null, false);
    fireEvent.click(dugme(HESAPLA));
    expect(await screen.findByText('Termine yakın')).toBeTruthy();
    expect(screen.queryByText('Net kâr')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bu planı al' })).toBeNull();
  });

  // 2761 (2745 a, 2759): bedeli bilinmeyen ek mesai adayı ele alınmadıysa seçenek kartı bunu söyler; yoksa söylemez.
  it('bedeli bilinmeyen ek mesai varsa seçenek kartında not çıkar, yoksa çıkmaz', async () => {
    const NOT = /^ ?Mesai bedeli bilinmiyor, ek mesai önerilmedi/;
    const c = cevap(false);
    const d = vi.fn(async () => ({ ...c, sonuc: { ...c.sonuc, bedeliBilinmeyenEkMesai: true } })) as unknown as Degerlendirici;
    ciz(d, null, false);
    fireEvent.click(dugme(HESAPLA));
    expect((await screen.findByRole('note')).textContent).toMatch(NOT);
    cleanup();
    ciz(vi.fn(async () => cevap(false)) as unknown as Degerlendirici, null, false);
    fireEvent.click(dugme(HESAPLA));
    expect(await screen.findByText('Termine yakın')).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('409 cevabında yenile düğmesi çıkar', async () => {
    const yenile = vi.fn();
    const d = vi.fn(async () => { throw new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'eski' }); }) as unknown as Degerlendirici;
    ciz(d, null, false, yenile);
    fireEvent.click(dugme(HESAPLA));
    fireEvent.click(await screen.findByRole('button', { name: 'Yenile' }));
    expect(yenile).toHaveBeenCalled();
  });

  it('termin uzatma önerisi iş emrini kimliğiyle değil numarasıyla yazar', () => {
    const c = { calismaSurumu: 9, dataVer: 3, baslangic: '2026-10-19', simdi: 7, maliyetGorunur: false,
      sonuc: { tur: 'termin-uzatma', gun: 2, satirlar: [{ siparisId: 'S1', gecikmeSimdi: 15, gecikmeUzatinca: 0, gecikmeSaatFarki: -15, gecikenFarki: -1, netKarFarki: null }] } } as unknown as DegerlendirmeCevabi<'termin-uzatma'>;
    render(<BildirimSaglayici><TerminUzatma cevap={c} emirNo={(j) => `ORN-${j}`} /></BildirimSaglayici>);
    expect(within(screen.getByRole('table', { name: 'Termin uzatma önerisi' })).getByText('ORN-S1', { selector: 'b' })).toBeTruthy();
  });

  it('termin uzatmada gün düğme grubuyla seçilir; plan yoksa hesap istenmez', () => {
    const d = vi.fn() as unknown as Degerlendirici;
    render(<BildirimSaglayici><TerminUzatmaKarti planVar={false} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
    const grup = screen.getByRole('group', { name: 'Uzatma süresi' });
    expect(within(grup).getAllByRole('button').map((b) => b.textContent)).toEqual(['1 gün', '2 gün', '3 gün', '5 gün']);
    fireEvent.click(within(grup).getByRole('button', { name: '5 gün' }));
    expect(within(grup).getByRole('button', { name: '5 gün' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Önce planı çözün.')).toBeTruthy();
    expect(dugme('Önerileri hesapla').disabled).toBe(true);
  });
});

describe('Partiyi böl (uç açılınca)', () => {
  it('adetler eşit gelir, tek tek değişir; toplam tutmazsa hesap istenmez, tutunca elle adetler gider', async () => {
    const d = vi.fn(async () => ({ calismaSurumu: 9, dataVer: 3, baslangic: '2026-10-19', simdi: 7, maliyetGorunur: true, sonuc: { siparisId: 'S1', darbogaz: null, sonuc: null } })) as unknown as Degerlendirici;
    const c = calismaKur();
    render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
    expect((screen.getByRole('combobox', { name: 'İş emri' }) as HTMLSelectElement).value).toBe('S1');
    const grup = screen.getByRole('group', { name: 'Parti adetleri' });
    const kutular = within(grup).getAllByRole('spinbutton') as HTMLInputElement[];
    expect(kutular.map((k) => k.value)).toEqual(['5', '5']);
    fireEvent.change(kutular[0]!, { target: { value: '4' } });
    expect(screen.getByRole('alert').textContent).toContain('toplamı 9');
    expect(dugme('Böl').disabled).toBe(true);
    fireEvent.change(kutular[1]!, { target: { value: '6' } });
    fireEvent.click(dugme('Böl'));
    await waitFor(() => { expect(d).toHaveBeenCalledWith({ tur: 'parti-bolme', siparisId: 'S1', dagitim: 'ayni', adetler: [4, 6] }); });
    fireEvent.click(dugme('Eşit dağıt'));
    expect((within(grup).getAllByRole('spinbutton') as HTMLInputElement[]).map((k) => k.value)).toEqual(['5', '5']);
  });

  it('3520: ölçüm planının parti bilgisi adım adıyla sonuçta yazılır; bilgi yoksa satır yoktur', () => {
    const cevap = (partiBilgi?: unknown[]) => ({ calismaSurumu: 9, dataVer: 3, baslangic: '2026-10-19', simdi: 7, maliyetGorunur: false, sonuc: { tur: 'parti-bolme', siparisId: 'S1', darbogaz: null, sonuc: {
      partiler: [{ siparisId: 'S1/1', adet: 4, makineId: 'M1' }, { siparisId: 'S1/2', adet: 6, makineId: null }], gecikmeOnce: 5, gecikmeSonra: 2, bitisSonra: 40, tl: null,
      siparisler: [], plan: { dataVer: 3, ops: {}, J: {}, ...(partiBilgi ? { partiBilgi } : {}) },
    } } }) as unknown as DegerlendirmeCevabi<'parti-bolme'>;
    const { container, rerender } = render(<PartiBolme cevap={cevap([{ id: 'S1/1.a1', k: 'a1', tur: 'yenilendi', adet: 4 }, { id: 'S1/1.a2', k: 'a2', tur: 'erken', adet: 4 }])} adim={(k) => (k === 'a1' ? 'Torna' : k)} />);
    expect([...container.querySelectorAll('[data-parti-bilgi]')].map((x) => [x.getAttribute('data-parti-bilgi'), x.textContent.trim()])).toEqual([
      ['yenilendi', 'Torna adımı: 1. parti tezgâhtaki adımı sürdürür; süre yeni adede (4 adet) göre yenilendi.'],
      ['erken', 'a2 adımı: kaydı girilmediği için şimdiden sonra başlıyor sayıldı; bu yüzden gecikme gerçekte olandan fazla görünüyor olabilir. Başlangıç kaydı girilirse bölme daha erken biter.'],
    ]);
    rerender(<PartiBolme cevap={cevap()} />);
    expect(container.querySelectorAll('[data-parti-bilgi]').length).toBe(0);
  });

  it('1. partide kalanlar adım başına tek satırda yazılır: elle bölme, ek süre, adet fazlalığı; hiçbiri yoksa satır yoktur', () => {
    const d = vi.fn() as unknown as Degerlendirici;
    const satirlar = (c: PlanlamaCalismasi) => {
      const { container, unmount } = render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
      const l = [...container.querySelectorAll('[data-ilk-parti]')].map((x) => x.textContent);
      unmount();
      return l;
    };
    expect(satirlar(calismaKur())).toEqual([]);
    // S2'nin kayıtları S1'in kartına girmez; tek paylı bölme bölme değildir.
    const elle = { 'S1.a1': [{ adet: 6, m: 'M1' }, { adet: 4, m: 'M2' }], 'S1.a2': [{ adet: 10, m: 'M1' }], 'S2.a1': [{ adet: 1, m: 'M1' }, { adet: 1, m: 'M2' }] };
    expect(satirlar(calismaKur((x) => { Object.assign(x, { elleBol: elle }); }))).toEqual(['a1 adımı: elle bölme (M1, M2) 1. partide kalır; öteki partilerin tezgâhını plan seçer.']);
    const hepsi = calismaKur((x) => {
      Object.assign(x, { elleBol: elle, w: { adimEk: { 'S1.a1': { ekSaat: 9 }, 'S1.a3': { ekSaat: 1.5 }, 'S2.a1': { ekSaat: 4 }, 'S1.a2': { ekSaat: 0 } } } });
      Object.assign(x.D, { opAdet: { 'S1.a1': 13, 'S1.a2': 10, 'S1.a3': 8, 'S2.a1': 9 } });
    });
    // Rotadaki sırayla; adedi emrinkine eşit olan adım (a2) satır üretmez, az olan (a3) eksik diye aynı satıra girer.
    expect(satirlar(hepsi)).toEqual([
      'a1 adımı: elle bölme (M1, M2), ek süre (9 sa) ve 3 adet fazlalık 1. partide kalır; öteki partilerin tezgâhını plan seçer.',
      'a3 adımı: ek süre (1,5 sa) 1. partide kalır; 2 adet eksik (önceki adımın hurdası) 1. partiden düşülür.',
    ]);
    expect(satirlar(calismaKur((x) => { Object.assign(x.D, { opAdet: { 'S1.a2': 12 } }); }))).toEqual(['a2 adımı: 2 adet fazlalık 1. partide kalır.']);
  });

  it('adım adıyla yazılır; aynı adlı adımda adın kaçıncısı olduğu başa gelir, adı olmayan adım anahtarıyla kalır', () => {
    const d = vi.fn() as unknown as Degerlendirici;
    const c = calismaKur((x) => {
      (x.D.urunler[0] as Record<string, unknown>).rota = [{ k: 'a1', ad: 'Torna' }, { k: 'a2', ad: 'Freze' }, { k: 'a3', ad: 'Torna' }, { k: 'a4', ad: '' }];
      Object.assign(x, { w: { adimEk: { 'S1.a1': { ekSaat: 1 }, 'S1.a2': { ekSaat: 2 }, 'S1.a3': { ekSaat: 3 }, 'S1.a4': { ekSaat: 4 } } } });
    });
    const { container } = render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
    expect([...container.querySelectorAll('[data-ilk-parti]')].map((x) => x.textContent)).toEqual([
      '1. Torna adımı: ek süre (1 sa) 1. partide kalır.', 'Freze adımı: ek süre (2 sa) 1. partide kalır.',
      '2. Torna adımı: ek süre (3 sa) 1. partide kalır.', 'a4 adımı: ek süre (4 sa) 1. partide kalır.',
    ]);
  });

  it('adımın adedi emrinkinden azsa eksik 1. partiden düşülür; ilk partiye adet bırakmıyorsa yazılmaz, ilk partinin adedi değişince yeniden bakılır', () => {
    const d = vi.fn() as unknown as Degerlendirici;
    // Emir 10 adet, eşit iki parti 5 + 5. a1'de 4 eksik ilk partiye 1 adet bırakır; a3'te 5 eksik bırakmaz.
    const c = calismaKur((x) => { Object.assign(x.D, { opAdet: { 'S1.a1': 6, 'S1.a3': 5 } }); });
    const { container } = render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
    const satirlar = () => [...container.querySelectorAll('[data-ilk-parti]')].map((x) => x.textContent);
    expect(satirlar()).toEqual(['a1 adımı: 4 adet eksik (önceki adımın hurdası) 1. partiden düşülür.']);
    const kutular = within(screen.getByRole('group', { name: 'Parti adetleri' })).getAllByRole('spinbutton');
    fireEvent.change(kutular[0]!, { target: { value: '6' } });
    expect(satirlar()).toEqual(['a1 adımı: 4 adet eksik (önceki adımın hurdası) 1. partiden düşülür.', 'a3 adımı: 5 adet eksik (önceki adımın hurdası) 1. partiden düşülür.']);
    fireEvent.change(kutular[0]!, { target: { value: '' } });
    expect(satirlar()).toEqual([]);
  });

  it('darboğaz plandan yazılır, tezgâh dağılımı seçilir; en küçük partinin altında Böl kilitli', () => {
    const d = vi.fn() as unknown as Degerlendirici;
    const c = calismaKur((x) => {
      (x.D.urunler[0] as Record<string, unknown>).rota = [{ k: 'a1', minParti: 4, tezgahlar: [{ id: 'M1', cevrim: 6 }, { id: 'M2', cevrim: 3 }] }];
      (x.D.tezgahlar as Record<string, unknown>[]).push({ id: 'M2', ad: 'Deneme 2' });
      x.plan.ops = { 'S1.a1': { job: 'S1', m: 'M1', S: 8, C: 20 } } as typeof x.plan.ops;
    });
    render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
    expect(screen.getByText(/Darboğaz adımı a1 \(M1\)/)).toBeTruthy();
    expect(screen.getByText(/a1 adımında en küçük parti 4 adet/)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'Tezgâh' }), { target: { value: 'dag' } });
    expect(screen.getByText('M2')).toBeTruthy();
    const kutular = within(screen.getByRole('group', { name: 'Parti adetleri' })).getAllByRole('spinbutton');
    fireEvent.change(kutular[0]!, { target: { value: '3' } });
    fireEvent.change(kutular[1]!, { target: { value: '7' } });
    expect(screen.getByRole('alert').textContent).toContain('1. parti 3 adet; bu adımda en küçük parti 4.');
    expect(dugme('Böl').disabled).toBe(true);
  });

  // 3525: kart adımı her satırda adıyla söyler; aynı adlı adım varsa kaçıncısı olduğuyla ("2. Torna"), adı yoksa anahtarıyla.
  it('darboğaz, en küçük parti ve tezgâh seçimi satırları adımı adıyla yazar; aynı adlı adımda kaçıncısı olduğu başa gelir', () => {
    const kur = (rota: Record<string, unknown>[]) => calismaKur((x) => {
      (x.D.urunler[0] as Record<string, unknown>).rota = rota;
      (x.D.tezgahlar as Record<string, unknown>[]).push({ id: 'M2', ad: 'Deneme 2' });
      x.plan.ops = { 'S1.a2': { job: 'S1', m: 'M1', S: 8, C: 20 } } as typeof x.plan.ops;
    });
    const dar = { k: 'a2', minParti: 4, tezgahlar: [{ id: 'M1', cevrim: 6 }, { id: 'M2', cevrim: 3 }] };
    const yazilar = (c: PlanlamaCalismasi) => {
      const { container, unmount } = render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={vi.fn() as unknown as Degerlendirici} yenile={vi.fn()} /></BildirimSaglayici>);
      const y = [/Darboğaz adımı .+? \(M1\)\./.exec(container.textContent)?.[0], [...container.querySelectorAll('p')].map((x) => x.textContent.trim()).find((x) => x.includes('en küçük parti'))?.replace(/\.$/, ''),
        within(screen.getByRole('combobox', { name: 'Tezgâh' })).getAllByRole('option')[1]?.textContent];
      unmount();
      return y;
    };
    expect(yazilar(kur([{ k: 'a1', ad: 'Testere' }, { ...dar, ad: 'Torna' }])))
      .toEqual(['Darboğaz adımı Torna (M1).', 'Torna adımında en küçük parti 4 adet', 'Torna adımında partiler M1, M2 arasında dağılır']);
    expect(yazilar(kur([{ k: 'a1', ad: 'Torna' }, { ...dar, ad: 'Torna' }])))
      .toEqual(['Darboğaz adımı 2. Torna (M1).', '2. Torna adımında en küçük parti 4 adet', '2. Torna adımında partiler M1, M2 arasında dağılır']);
    expect(yazilar(kur([{ k: 'a1', ad: 'Torna' }, dar])))
      .toEqual(['Darboğaz adımı a2 (M1).', 'a2 adımında en küçük parti 4 adet', 'a2 adımında partiler M1, M2 arasında dağılır']);
  });
});
