import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { DurusNedeni } from '../cekirdek/ayarlar.ts';
import type { ScrapReason } from '../cekirdek/tipler.ts';
import { TopluGiris } from './Parcalar.tsx';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { DurusPenceresi, NEDEN_KILIDI_MS, HataliPenceresi, VardiyaPenceresi, hataliIstegi, hataliLotSecimi, type HataliGirdisi } from './Pencereler.tsx';
import { yerel } from '../cekirdek/yerel.ts';
import type { VardiyaOzeti } from './kurallar.ts';

// 4166: HataliPenceresi son nedeni (lastScrap) yerel depodan önseçer; bir testin seçimi ötekine taşınmasın.
afterEach(() => { cleanup(); window.localStorage.clear(); });

const ozet = (ek: Partial<VardiyaOzeti>): VardiyaOzeti => ({
  title: 'Vardiya özeti', machine: 'ORN-1', good: 0, scrap: 0, best: '—', std: 60, mOk: 0, mNok: 0,
  stopMin: 0, stops: 0, topReason: null, calls: 0, callAvg: '', goal: null, hedefsiz: ek.goal ? null : 'Bu vardiyada iyi parça yok', headline: '', ...ek,
});
const ac = (o: VardiyaOzeti) => render(<VardiyaPenceresi ozet={o} vardiyaEtiketi="Vardiya" kapat={() => {}} devret={() => {}} />);

// jsdom yer ölçmez: bütün nedenlerin sayfaya sığmadığı ekran.
const sigmaz = () => {
  const eski = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return this.dataset['duzen'] === 'hepsi' ? 1200 : 0; } });
  return () => { if (eski) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', eski); else Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight'); };
};

describe('Vardiya özeti', () => {
  it('veri yokken kalite, ölçüm ve ekip hedefi uydurulmaz', () => {
    const { baseElement } = ac(ozet({}));
    const metin = baseElement.textContent ?? '';
    expect(metin).not.toContain('%100');
    expect(metin).not.toContain('%0');
    expect(metin).not.toContain('— sn');
    expect(metin).toContain('ölçüm yok');
  });
  it('veri varken oranları gösterir', () => {
    const { baseElement } = ac(ozet({ good: 9, scrap: 1, best: 42, mOk: 2, goal: 18 }));
    const metin = baseElement.textContent ?? '';
    expect(metin).toContain('%90');
    expect(metin).toContain('42 sn');
    expect(metin).toContain('2/2');
    expect(metin).toContain('%50');
  });
  it('beklenen adet bilinmiyorsa ekip hedefi "—" ve nedenini yazar; çubuk ve %100 çıkmaz', () => {
    const { baseElement } = ac(ozet({ good: 10, scrap: 2, hedefsiz: 'İşin planlı çevrimi bilinmiyor' }));
    const kutu = baseElement.querySelector('.tc-ay1-ekip')!;
    expect(kutu.textContent).toBe('Ekip hedefi—İşin planlı çevrimi bilinmiyor');
    expect(kutu.querySelector('.tc-ay2-cubuk')).toBeNull();
    cleanup();
    const dolu = ac(ozet({ good: 1, goal: 1.125 })).baseElement.querySelector('.tc-ay1-ekip')!;
    expect(dolu.textContent).toBe('Ekip hedefi%89Bireysel sıralama yok · hücre birlikte değerlendirilir');
    expect(dolu.querySelector('.tc-ay2-cubuk')?.getAttribute('aria-label')).toBe('Ekip hedefi yüzde 89');
  });
  it('CORE işinde hurda yerine hatalı yazar; hatalı kalite oranına girer (1190)', () => {
    const metin = ac(ozet({ good: 9, hatali: 1, goal: 18 })).baseElement.textContent ?? '';
    expect(metin).toContain('1 hatalı');
    expect(metin).not.toContain('hurda');
    expect(metin).toContain('%90');
    cleanup();
    const ikisi = ac(ozet({ good: 8, scrap: 1, hatali: 1 })).baseElement.textContent ?? '';
    expect(ikisi).toContain('1 hatalı · 1 hurda');
    expect(ikisi).toContain('%80');
    cleanup();
    expect(ac(ozet({ good: 5, hatali: 0 })).baseElement.textContent).toContain('0 hatalı');
    cleanup();
    // 4876: sayı sunucudan okunamadıysa sıfır ve oran uydurulmaz.
    const okunmadi = ac(ozet({ good: 5, hatali: null })).baseElement.textContent ?? '';
    expect(okunmadi).toContain('Kalite—— hatalı');
  });
});

describe('Duruş nedeni penceresi (696)', () => {
  const nedenler = [
    { code: 'D-01', l: 'Malzeme bekleniyor', cat: 'u', durum: 'durdu' },
    { code: 'P-01', l: 'Mola', cat: 'p', durum: 'bitti' },
  ] as unknown as DurusNedeni[];
  // Durdur'a hızlı ikinci dokunuş pencerede neden seçmesin.
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const kilitBitsin = () => { act(() => { vi.advanceTimersByTime(NEDEN_KILIDI_MS); }); };
  it('pencere açılır açılmaz basılan neden yazılmaz; pencere açıkken iş ya da durumu değiştiyse kaydeden bunu bilir', () => {
    const kayit: [string, boolean][] = [];
    const pencere = (isHali: string) => <DurusPenceresi istasyon="ORN-1" nedenler={nedenler} oneriler={[]} otomatikCagri={false} isHali={isHali} kapat={() => {}} kaydet={(r, d) => kayit.push([r.code, d])} />;
    const r = render(pencere('A|running'));
    const mola = () => { fireEvent.click(screen.getByRole('button', { name: /Mola/ })); };
    mola(); act(() => { vi.advanceTimersByTime(NEDEN_KILIDI_MS - 1); }); mola();
    expect(kayit).toEqual([]);
    kilitBitsin(); mola();
    r.rerender(pencere('A|stopped')); mola();
    r.rerender(pencere('B|running')); mola();
    expect(kayit).toEqual([['P-01', false], ['P-01', true], ['P-01', true]]);
  });
  it('nedene tek dokunuş kaydeder; kaydet düğmesi yok', () => {
    const kayit: string[] = [];
    render(<DurusPenceresi istasyon="ORN-1" nedenler={nedenler} oneriler={[]} otomatikCagri={false} kapat={() => {}} kaydet={(r) => kayit.push(r.code)} />);
    kilitBitsin();
    expect(screen.queryByRole('button', { name: /Duruşu kaydet/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Mola/ }));
    expect(kayit).toEqual(['P-01']);
  });
  const COK = [
    ...nedenler, { code: 'D-02', l: 'Makine arızası', cat: 'u', durum: 'durdu' }, { code: 'D-03', l: 'Elektrik kesintisi', cat: 'u', durum: 'durdu' },
    { code: 'D-10', l: 'Pasif neden', cat: 'p', durum: 'bitti', active: false }, { code: 'ORN-99', l: 'Sonradan eklenen', cat: 'u', durum: 'durdu' },
  ] as unknown as DurusNedeni[];
  const adlar = (ad: string) => within(screen.getByRole('group', { name: ad })).getAllByRole('button').map((b) => b.querySelector('b')?.textContent);
  it('5342: sığan ekranda bütün nedenler gruplarıyla birden görünür; önerilen yinelenmez, pasif çıkmaz, sonradan eklenen kaybolmaz', () => {
    const kayit: string[] = [];
    render(<DurusPenceresi istasyon="ORN-1" nedenler={COK} sayim={[{ kod: 'D-02', kayit: 9 }]} oneriler={[{ code: 'D-01', why: 'malzeme yok' }]} otomatikCagri={false} kapat={() => {}} kaydet={(r) => kayit.push(r.code)} />);
    expect([adlar('Malzeme'), adlar('Makine ve enerji'), adlar('İş emri ve diğer')]).toEqual([['Malzeme bekleniyor'], ['Makine arızası', 'Elektrik kesintisi'], ['Mola', 'Sonradan eklenen']]);
    expect(screen.getAllByRole('button', { name: /Malzeme bekleniyor/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Malzeme bekleniyor/ }).dataset['onerilen']).toBe('true');
    expect(screen.queryByRole('button', { name: /Pasif neden|Diğer nedenler/ })).toBeNull();
    kilitBitsin();
    fireEvent.click(screen.getByRole('button', { name: /Sonradan eklenen/ }));
    expect(kayit).toEqual(['ORN-99']);
  });
  it('5342: sığmayan ekranda önce gruplar; grup açılınca yeni nedenler de kilitli başlar, Gruplar geri döner', () => {
    const geri = sigmaz();
    try {
      const kayit: string[] = [];
      render(<DurusPenceresi istasyon="ORN-1" nedenler={COK} sayim={[{ kod: 'D-02', kayit: 9 }]} oneriler={[{ code: 'D-01', why: 'malzeme yok' }]} otomatikCagri={false} kapat={() => {}} kaydet={(r) => kayit.push(r.code)} />);
      expect(adlar('Sık seçilen')).toEqual(['Malzeme bekleniyor', 'Makine arızası']);
      expect(screen.queryByRole('button', { name: /Elektrik kesintisi/ })).toBeNull();
      const grup = () => screen.getByRole('button', { name: 'Makine ve enerji, 2 neden' });
      fireEvent.click(grup());
      expect(screen.queryByRole('dialog', { name: 'Neden durdu? · Makine ve enerji' }), 'Durdur\'un ikinci dokunuşu grup açmaz').toBeNull();
      kilitBitsin(); fireEvent.click(grup());
      const neden = () => screen.getByRole('button', { name: /Elektrik kesintisi/ });
      fireEvent.click(neden());
      expect(kayit).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'Gruplar' }));
      expect(grup()).toBeTruthy();
      kilitBitsin(); fireEvent.click(grup());
      fireEvent(window, new Event('resize'));
      fireEvent.click(screen.getByRole('button', { name: 'Gruplar' }));
      expect(grup(), 'grup açıkken ekran dönerse de geri dönüş gruplaradır').toBeTruthy();
      kilitBitsin(); fireEvent.click(grup()); kilitBitsin(); fireEvent.click(neden());
      expect(kayit).toEqual(['D-03']);
    } finally { geri(); }
  });
  it('5342: ekip çağıran neden çağrıyı her ekranda yazar; yalnız önerinin gerekçesi dar ekranda gizlenir', () => {
    const cagiran = [{ code: 'D-02', l: 'Makine arızası', cat: 'u', durum: 'durdu', team: 'bakim', after: 0 }] as unknown as DurusNedeni[];
    render(<DurusPenceresi istasyon="ORN-1" nedenler={cagiran} oneriler={[{ code: 'D-02', why: 'ORN gerekçe' }]} otomatikCagri kapat={() => {}} kaydet={() => {}} />);
    expect(screen.getByText('ORN gerekçe').dataset['gerekce']).toBe('');
    expect(screen.getByText(/hemen çağrılır/).dataset['gerekce']).toBeUndefined();
  });
});

describe('Hatalı parça (1034)', () => {
  const nedenler = [{ code: 'TK', l: 'Takım kırılması' }, { code: 'OL', l: 'Ölçü dışı' }, { code: 'PS', l: 'Pasif neden', active: false }] as ScrapReason[];
  it('neden ve adet seçilmeden gönderilmez; pasif neden listede yok; not ile gider', () => {
    const giden: HataliGirdisi[] = [];
    render(<HataliPenceresi nedenler={nedenler} yukleniyor={false} kapat={() => {}} kaydet={(g) => giden.push(g)} />);
    expect(screen.queryByRole('radio', { name: /Pasif neden/ })).toBeNull();
    const ayir = screen.getByRole('button', { name: /Kaliteye ayır/ }) as HTMLButtonElement;
    expect(ayir.disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.change(screen.getByLabelText('Hatalı adet'), { target: { value: '0' } });
    expect(ayir.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Hatalı adet'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Not'), { target: { value: ' uç kırıldı ' } });
    fireEvent.click(ayir);
    expect(giden).toEqual([{ kod: 'TK', adet: 3, aciklama: 'uç kırıldı' }]);
  });

  it('adet adımda sayılmamış adedi aşamaz: sınırın üstü gönderilmez ve söylenir; sınır bilinmiyorsa konmaz', () => {
    const giden: HataliGirdisi[] = [];
    const { unmount } = render(<HataliPenceresi nedenler={nedenler} enCok={4} yukleniyor={false} kapat={() => {}} kaydet={(g) => giden.push(g)} />);
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.change(screen.getByLabelText('Hatalı adet'), { target: { value: '500' } });
    const ayir = screen.getByRole('button', { name: /Kaliteye ayır/ }) as HTMLButtonElement;
    expect(ayir.disabled).toBe(true);
    expect(screen.getByText(/sayılmamış 4 adet var/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Hatalı adet'), { target: { value: '4' } });
    fireEvent.click(ayir);
    expect(giden).toEqual([{ kod: 'TK', adet: 4, aciklama: null }]);
    unmount();
    render(<HataliPenceresi nedenler={nedenler} yukleniyor={false} kapat={() => {}} kaydet={() => {}} />);
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.change(screen.getByLabelText('Hatalı adet'), { target: { value: '500' } });
    expect((screen.getByRole('button', { name: /Kaliteye ayır/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('4870: sayılmış parça seçilince sınır iyi sayısıdır ve istek sayıdan düşmeyi ister; seçim yokken sayılmamış sayılır', () => {
    const giden: HataliGirdisi[] = [];
    render(<HataliPenceresi nedenler={nedenler} enCok={2} sayilmis={{ iyi: 4, engel: null }} yukleniyor={false} kapat={() => {}} kaydet={(g) => giden.push(g)} />);
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    const ayir = screen.getByRole('button', { name: /Kaliteye ayır/ }) as HTMLButtonElement;
    fireEvent.click(ayir);
    fireEvent.change(screen.getByLabelText('Hatalı adet'), { target: { value: '4' } });
    expect(ayir.disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /İyi sayılmıştı/ }));
    fireEvent.click(ayir);
    expect(giden).toEqual([{ kod: 'TK', adet: 1, aciklama: null }, { kod: 'TK', adet: 4, aciklama: null, saglamdan: true }]);
    fireEvent.change(screen.getByLabelText('Hatalı adet'), { target: { value: '5' } });
    expect(ayir.disabled).toBe(true);
    expect(screen.getByText(/İyi sayılmış 4 adet var/)).toBeTruthy();
    expect(hataliIstegi({ id: 'tmi-ie-70', tmi: { emirId: 7 } } as Parameters<typeof hataliIstegi>[0], giden[1]!)?.govde).toMatchObject({ saglamdan: true });
  });

  it('4870: lot sorusu pencere yeniden açılınca sorulsa da "İyi sayılmıştı" seçimi taşınır', () => {
    const giden: HataliGirdisi[] = [];
    render(<HataliPenceresi nedenler={nedenler} enCok={2} sayilmis={{ iyi: 4, engel: null }} lotlar={[{ id: 5, lotNo: 'UL-2600001', kalan: 3 }]} ilk={{ kod: 'TK', adet: 1, aciklama: null, saglamdan: true }}
      yukleniyor={false} kapat={() => {}} kaydet={(g) => giden.push(g)} />);
    fireEvent.click(screen.getByRole('radio', { name: /UL-2600001/ }));
    fireEvent.click(screen.getByRole('button', { name: /Kaliteye ayır/ }));
    expect(giden).toEqual([{ kod: 'TK', adet: 1, aciklama: null, lotId: 5, saglamdan: true }]);
  });

  it('4870: sayılmış seçeneği engelliyse kapalıdır ve nedeni yazar; hiç iyi sayılmamışsa soru yoktur', () => {
    const giden: HataliGirdisi[] = [];
    const pencere = (iyi: number) => <HataliPenceresi nedenler={nedenler} enCok={0} sayilmis={{ iyi, engel: 'Bekleyen sayım gidince açılır' }} yukleniyor={false} kapat={() => {}} kaydet={(g) => giden.push(g)} />;
    const { rerender } = render(pencere(4));
    expect((screen.getByRole('radio', { name: /İyi sayılmıştı.*Bekleyen sayım gidince açılır/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.click(screen.getByRole('button', { name: /Kaliteye ayır/ }));
    expect(giden).toEqual([]);
    rerender(pencere(0));
    expect(screen.queryByRole('radiogroup', { name: 'Parça sayıldı mı?' })).toBeNull();
  });

  it('4870 T2, 5354: bütün nedenler tek sayfada, sık seçilen işaretli ama hiçbiri önseçili değil; pencere açıkken gelen sayım işareti değiştirmez', () => {
    yerel.yaz('lastScrap', 'TK');
    const giden: HataliGirdisi[] = [];
    const pencere = (sayim: { kod: string; kayit: number }[] | null) =>
      <HataliPenceresi nedenler={nedenler} sayim={sayim} yukleniyor={false} kapat={() => {}} kaydet={(g) => giden.push(g)} />;
    const { rerender } = render(pencere([{ kod: 'OL', kayit: 5 }]));
    const adlar = () => screen.getAllByRole('radio').map((b) => b.querySelector('b')?.textContent);
    const sik = () => screen.getAllByRole('radio').filter((b) => b.hasAttribute('data-sik')).map((b) => b.querySelector('b')?.textContent);
    expect([adlar(), sik()]).toEqual([['Takım kırılması', 'Ölçü dışı'], ['Ölçü dışı']]);
    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
    rerender(pencere([{ kod: 'TK', kayit: 50 }]));
    expect(sik()).toEqual(['Ölçü dışı']);
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.click(screen.getByRole('button', { name: /Kaliteye ayır/ }));
    expect(giden.map((g) => g.kod)).toEqual(['TK']);
  });

  it('5354: gruplar açılan küçük ekranda en çok dört sık neden durur; beşincisi grubundan seçilir', () => {
    const geri = sigmaz();
    try {
      const L = ['BIR', 'IKI', 'UC', 'DORT', 'BES', 'ALTI'].map((k) => ({ code: k, l: `ORN neden ${k}` })) as ScrapReason[];
      render(<HataliPenceresi nedenler={L} sayim={L.slice(0, 5).map((x, i) => ({ kod: x.code, kayit: 9 - i }))} yukleniyor={false} kapat={() => {}} kaydet={() => {}} />);
      expect(within(screen.getByRole('group', { name: 'Sık seçilen' })).getAllByRole('radio').map((b) => b.querySelector('b')?.textContent)).toEqual(['BIR', 'IKI', 'UC', 'DORT'].map((k) => `ORN neden ${k}`));
    } finally { geri(); }
  });

  it('5354: seçilen neden işaretlenir, ötekiler işaretsiz kalır; geçen seferki neden "son seçilen" yazar, seçili gelmez', () => {
    window.localStorage.clear();
    const kur = () => render(<HataliPenceresi nedenler={nedenler} yukleniyor={false} kapat={() => {}} kaydet={() => {}} />);
    const secili = () => screen.getAllByRole('radio').filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.querySelector('b')?.textContent);
    const { unmount } = kur();
    expect(screen.queryByText('son seçilen')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    expect(secili()).toEqual(['Takım kırılması']);
    fireEvent.click(screen.getByRole('button', { name: /Kaliteye ayır/ }));
    unmount();
    kur();
    expect(screen.getByText('son seçilen').closest('button')?.querySelector('b')?.textContent).toBe('Takım kırılması');
    expect(secili()).toEqual([]);
  });

  it('5354: neden bir gruptan seçilince gruplara dönüşte yalnız o grup seçileni söyler', () => {
    const geri = sigmaz();
    try {
      const L = [{ code: 'H-13', l: 'ORN Boy Ayarlama' }, { code: 'ORN-X', l: 'ORN sonradan eklenen' }] as ScrapReason[];
      render(<HataliPenceresi nedenler={L} yukleniyor={false} kapat={() => {}} kaydet={() => {}} />);
      const gruplar = () => within(screen.getByRole('group', { name: 'Gruplar' })).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? '');
      expect(gruplar().filter((x) => x.includes('seçilen'))).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: /^Fason ve diğer, / }));
      fireEvent.click(screen.getByRole('radio', { name: 'ORN sonradan eklenen' }));
      fireEvent.click(screen.getByRole('button', { name: 'Gruplar' }));
      expect(gruplar().filter((x) => x.includes('seçilen'))).toEqual(['Fason ve diğer, 1 neden, seçilen: ORN sonradan eklenen']);
    } finally { geri(); }
  });

  it('5354: adet artı ve eksiyle değişir, sınırda durur; benzer iki neden ayraçtaki sahibiyle ayrılır, ad değişmez', () => {
    const giden: HataliGirdisi[] = [];
    const L = [{ code: 'H-13', l: 'ORN Boy Ayarlama (Takımhane)' }, { code: 'H-14', l: 'ORN Boy Ayarlama (Operatör)' }] as ScrapReason[];
    render(<HataliPenceresi nedenler={L} enCok={2} yukleniyor={false} kapat={() => {}} kaydet={(g) => giden.push(g)} />);
    expect(screen.getAllByRole('radio').map((b) => b.textContent)).toEqual(['ORN Boy Ayarlama (Takımhane)', 'ORN Boy Ayarlama (Operatör)']);
    expect((screen.getByRole('button', { name: 'Hatalı adedi azalt' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Hatalı adedi artır' }));
    expect((screen.getByRole('button', { name: 'Hatalı adedi artır' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'ORN Boy Ayarlama (Operatör)' }));
    fireEvent.click(screen.getByRole('button', { name: /Kaliteye ayır/ }));
    expect(giden).toEqual([{ kod: 'H-14', adet: 2, aciklama: null }]);
  });

  it('5354: lot sorulunca nedenlerin yerine açılır, seçilen neden yazar; "Neden" ile geri dönülüp değiştirilir', () => {
    const giden: HataliGirdisi[] = [];
    render(<HataliPenceresi nedenler={nedenler} lotlar={[{ id: 5, lotNo: 'UL-2600001', kalan: 3 }, { id: 6, lotNo: 'UL-2600002', kalan: 3 }]} ilk={{ kod: 'TK', adet: 1, aciklama: null }} yukleniyor={false} kapat={() => {}} kaydet={(g) => giden.push(g)} />);
    expect(screen.queryByRole('radiogroup', { name: 'Hata nedeni' })).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Takım kırılması');
    fireEvent.click(screen.getByRole('radio', { name: /UL-2600002/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Neden' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Ölçü dışı' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lot seç' }));
    fireEvent.click(screen.getByRole('button', { name: /Kaliteye ayır/ }));
    expect(giden).toEqual([{ kod: 'OL', adet: 1, aciklama: null, lotId: 6 }]);
  });

  it('4870: sınır dışı ölçüyle açılınca ölçü notta hazırdır, son seçilen neden önseçilmez', () => {
    yerel.yaz('lastScrap', 'TK');
    const giden: HataliGirdisi[] = [];
    render(<HataliPenceresi nedenler={nedenler} olcu="Ø20: 20,3 (19,95 – 20,05)" yukleniyor={false} kapat={() => {}} kaydet={(g) => giden.push(g)} />);
    const ayir = screen.getByRole('button', { name: /Kaliteye ayır/ }) as HTMLButtonElement;
    expect(ayir.disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Ölçü dışı/ }));
    fireEvent.click(ayir);
    expect(giden).toEqual([{ kod: 'OL', adet: 1, aciklama: 'Ø20: 20,3 (19,95 – 20,05)' }]);
  });

  it('4870 T2: ölçüm pencere açıkken geri alınınca ölçüden gelen satır ve not kalkar; kişinin değiştirdiği not kalır', () => {
    const pencere = (olcu: string | null) => <HataliPenceresi nedenler={nedenler} olcu={olcu} yukleniyor={false} kapat={() => {}} kaydet={() => {}} />;
    const not = () => (screen.getByRole('textbox', { name: 'Not' }) as HTMLTextAreaElement).value;
    const { rerender } = render(pencere('Ø20: 20,3'));
    expect(not()).toBe('Ø20: 20,3');
    rerender(pencere(null));
    expect([not(), screen.queryByText(/Ø20/)]).toEqual(['', null]);
    rerender(pencere('Ø8: 8,4'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Not' }), { target: { value: 'ORN not' } });
    rerender(pencere(null));
    expect(not()).toBe('ORN not');
  });

  it('4694: lot belli değilse sorulur; seçilmeden ya da adedi yetmeyen lotla gönderilmez, seçilen lot girdiyle gider', () => {
    const giden: HataliGirdisi[] = [];
    const lotlar = [{ id: 5, lotNo: 'UL-2600001', kalan: 1 }, { id: 6, lotNo: 'UL-2600002', kalan: 8 }, { id: 7, lotNo: 'UL-2600003', kalan: null }];
    render(<HataliPenceresi nedenler={nedenler} lotlar={lotlar} yukleniyor={false} kapat={() => {}} kaydet={(g) => giden.push(g)} />);
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    const ayir = screen.getByRole('button', { name: /Kaliteye ayır/ }) as HTMLButtonElement;
    expect(ayir.disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /UL-2600001/ }));
    expect(ayir.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Hatalı adet'), { target: { value: '2' } });
    expect(ayir.disabled).toBe(true);
    expect((screen.getByRole('radio', { name: /UL-2600001 yalnız 1 adet/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('radio', { name: /UL-2600003 adedi bilinmiyor/ }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('radio', { name: /UL-2600002 8 adet/ }));
    fireEvent.click(ayir);
    expect(giden).toEqual([{ kod: 'TK', adet: 2, aciklama: null, lotId: 6 }]);
  });

  it('4694: yalnız lot seçimi isteyen ret soruya döner, başka ret null', () => {
    const lotlar = [{ id: 5, lotNo: 'UL-2600001', kalan: 1 }];
    const ret = (ayrinti: unknown) => new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'ORN ret', ...(ayrinti === undefined ? {} : { ayrinti }) });
    expect(hataliLotSecimi(ret({ neden: 'lot-secilmeli', lotlar }))).toEqual(lotlar);
    expect([hataliLotSecimi(ret({ neden: 'eski-surum' })), hataliLotSecimi(ret(undefined)), hataliLotSecimi(new Error('ORN ağ'))]).toEqual([null, null, null]);
  });

  it('istek: iş emri paketinde adım paketten, emir paketinde CORE seçer; CORE dışı iş ve geçersiz adet isteksiz', () => {
    const g = { kod: 'TK', adet: 2, aciklama: null };
    expect(hataliIstegi({ id: 'tmi-ie-70', tmi: { emirId: 7 } }, g)).toEqual({ emirId: 7, govde: { isEmriId: 70, hurdaNedeniKodu: 'TK', adet: 2, aciklama: null } });
    expect(hataliIstegi({ id: 'tmi-ue-7' }, g)).toEqual({ emirId: 7, govde: { hurdaNedeniKodu: 'TK', adet: 2, aciklama: null } });
    expect(hataliIstegi({ id: 'yerel-1' }, g)).toBeNull();
    const pay = (id: string, isEmriId: unknown) => ({ id, tmi: { emirId: 7, isEmriId } });
    // 4018: bölünmüş adımın payı (tmi-ie-<n>-p<no>) adımı paketin tmi.isEmriId alanından taşır; iki pay aynı adıma yazar.
    expect(hataliIstegi(pay('tmi-ie-70-p1', 70), g)).toEqual({ emirId: 7, govde: { isEmriId: 70, hurdaNedeniKodu: 'TK', adet: 2, aciklama: null } });
    expect(hataliIstegi(pay('tmi-ie-70-p2', 70), g)?.govde.isEmriId).toBe(70);
    // Alan varsa bölünmemiş pakette gövde değişmez; alan geçersizse (eski paket) kimlikten okunur, payda adımsız gider.
    expect(hataliIstegi(pay('tmi-ie-70', 70), g)).toEqual(hataliIstegi({ id: 'tmi-ie-70', tmi: { emirId: 7 } }, g));
    expect(hataliIstegi(pay('tmi-ie-70', '70'), g)?.govde.isEmriId).toBe(70);
    expect(hataliIstegi(pay('tmi-ie-70-p1', 0), g)?.govde).toEqual({ hurdaNedeniKodu: 'TK', adet: 2, aciklama: null });
    expect(hataliIstegi({ id: 'tmi-ue-7' }, { ...g, adet: 0 })).toBeNull();
  });

  it('istek: bölünmüş adımın payı pay numarasını taşır (4019), bölünmemiş ve geçersiz pay numarasız', () => {
    const g = { kod: 'TK', adet: 1, aciklama: null };
    const pay = (id: string, no: unknown) => ({ id, tmi: { emirId: 7, isEmriId: 70, parca: { no, adet: 5, toplam: 2 } } });
    expect(hataliIstegi(pay('tmi-ie-70-p1', 1), g)?.govde).toEqual({ isEmriId: 70, payNo: 1, hurdaNedeniKodu: 'TK', adet: 1, aciklama: null });
    expect(hataliIstegi(pay('tmi-ie-70-p2', 2), g)?.govde.payNo).toBe(2);
    expect(hataliIstegi(pay('tmi-ie-70-p2', '2'), g)?.govde).not.toHaveProperty('payNo');
    expect(hataliIstegi(pay('tmi-ie-70-p2', 0), g)?.govde).not.toHaveProperty('payNo');
    const butun = { id: 'tmi-ie-70', tmi: { emirId: 7, isEmriId: 70 } };
    const emirPaketi = { id: 'tmi-ue-7', tmi: { emirId: 7, parca: { no: 1 } } };
    expect(hataliIstegi(butun, g)?.govde).not.toHaveProperty('payNo');
    expect(hataliIstegi(emirPaketi, g)?.govde).not.toHaveProperty('payNo');
  });

  it('4637 F2 a: toplu girişte tuş takımı son dokunulan alana yazar; Sil son rakamı siler; hatalıda neden seçilmeden kaydedilmez, son neden yalnız işaretli', () => {
    window.localStorage.clear();
    const kayitlar: { saglam: number; hurda: number; neden: string | null }[] = [];
    render(<TopluGiris kalan={100} kapali={false} nedenler={nedenler} hurdaEtiketi="Hatalı" kaydet={(g) => { kayitlar.push(g); return true; }} />);
    const tus = (t: string) => { fireEvent.click(screen.getByRole('button', { name: t })); };
    tus('1'); tus('2'); tus('3'); tus('Sil');
    expect((screen.getByLabelText('Toplu sağlam') as HTMLInputElement).value).toBe('12');
    fireEvent.focus(screen.getByLabelText('Toplu hatalı'));
    tus('2');
    expect((screen.getByLabelText('Toplu hatalı') as HTMLInputElement).value).toBe('2');
    // Nedensiz hatalı kaydedilmez: Kaydet'in yerinde neden düğmesi durur.
    expect(screen.queryByRole('button', { name: /Kaydet/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hatalı nedenini seç' }));
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    expect(screen.queryByRole('radio'), 'seçince neden sayfası kapanır').toBeNull();
    expect((screen.getByLabelText('Toplu sağlam') as HTMLInputElement).value, 'adetler yerinde kalır').toBe('12');
    expect((screen.getByLabelText('Toplu hatalı') as HTMLInputElement).value).toBe('2');
    expect(kayitlar, 'neden seçmek kaydetmez').toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    expect(kayitlar).toEqual([{ saglam: 12, hurda: 2, neden: 'TK' }]);
    cleanup();
    render(<TopluGiris kalan={100} kapali={false} nedenler={nedenler} hurdaEtiketi="Hatalı" kaydet={() => true} />);
    fireEvent.change(screen.getByLabelText('Toplu hatalı'), { target: { value: '1' } });
    expect(screen.queryByRole('button', { name: /Kaydet/ }), 'son neden seçilmiş sayılmaz').toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hatalı nedenini seç' }));
    const isaretli = screen.getByRole('radio', { name: /Takım kırılması/ });
    expect(isaretli.textContent).toContain('son seçilen');
    expect(isaretli.getAttribute('aria-checked')).toBe('false');
  });

  it('5341: seçilen neden toplu girişte yazar, Değiştir ile değişir; hatalı silinince neden istenmez', () => {
    window.localStorage.clear();
    const kayitlar: { saglam: number; hurda: number; neden: string | null }[] = [];
    render(<TopluGiris kalan={100} kapali={false} nedenler={nedenler} hurdaEtiketi="Hatalı" kaydet={(g) => { kayitlar.push(g); return true; }} />);
    fireEvent.change(screen.getByLabelText('Toplu sağlam'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Toplu hatalı'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hatalı nedenini seç' }));
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    const satir = screen.getByRole('button', { name: /Değiştir/ });
    expect(satir.textContent).toContain('Takım kırılması');
    fireEvent.click(satir);
    expect(screen.getByRole('radio', { name: /Takım kırılması/ }).getAttribute('aria-checked')).toBe('true');
    const baska = screen.getAllByRole('radio').find((r) => !(r.textContent ?? '').includes('Takım kırılması'))!;
    const ad = (baska.textContent ?? '').trim();
    fireEvent.click(baska);
    expect(ad).toContain(screen.getByRole('button', { name: /Değiştir/ }).querySelector('b')!.textContent!);
    fireEvent.change(screen.getByLabelText('Toplu hatalı'), { target: { value: '' } });
    expect(screen.queryByRole('button', { name: /Değiştir/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    expect(kayitlar).toEqual([{ saglam: 3, hurda: 0, neden: null }]);
  });

  it('5341: neden beklenirken de sağlamın sınırı yazar; çarpıyla kapanan neden sayfası gruplardan açılır', () => {
    render(<TopluGiris kalan={5} kapali={false} nedenler={nedenler} hurdaEtiketi="Hatalı" kaydet={() => true} />);
    fireEvent.change(screen.getByLabelText('Toplu hatalı'), { target: { value: '1' } });
    expect(screen.queryByText(/nedeni seçin|aşamaz/), 'eksik nedeni düğme söyler').toBeNull();
    fireEvent.change(screen.getByLabelText('Toplu sağlam'), { target: { value: '9' } });
    expect(screen.getByText('Sağlam adet kalan 5 adedi aşamaz.')).toBeTruthy();
    const geri = sigmaz();
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Hatalı nedenini seç' }));
      fireEvent.click(screen.getAllByRole('button', { name: /, \d+ neden$/ })[0]!);
      expect(screen.getByRole('button', { name: 'Gruplar' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
      fireEvent.click(screen.getByRole('button', { name: 'Hatalı nedenini seç' }));
      expect(screen.queryByRole('button', { name: 'Gruplar' })).toBeNull();
    } finally { geri(); }
  });

  // Test D5: tuş takımı en çok 6 hane yazar; 7. dokunuş alanı değiştirmez.
  it('toplu tuş takımı 7. haneyi yazmaz', () => {
    render(<TopluGiris kalan={null} kapali={false} nedenler={nedenler} hurdaEtiketi="Hatalı" kaydet={() => true} />);
    for (const t of ['1', '2', '3', '4', '5', '6', '7']) fireEvent.click(screen.getByRole('button', { name: t }));
    expect((screen.getByLabelText('Toplu sağlam') as HTMLInputElement).value).toBe('123456');
  });

  it('toplu girişte CORE işinde ikinci alan Hatalı adını taşır (1044 a); öteki işte Hurda kalır', () => {
    const { unmount } = render(<TopluGiris kalan={10} kapali={false} nedenler={nedenler} hurdaEtiketi="Hatalı" kaydet={() => true} />);
    expect(screen.getByLabelText('Toplu hatalı')).toBeTruthy();
    expect(screen.queryByLabelText('Toplu hurda')).toBeNull();
    fireEvent.change(screen.getByLabelText('Toplu hatalı'), { target: { value: '2' } });
    expect(screen.getByRole('button', { name: 'Hatalı nedenini seç' })).toBeTruthy();
    unmount();
    render(<TopluGiris kalan={10} kapali={false} nedenler={nedenler} kaydet={() => true} />);
    expect(screen.getByLabelText('Toplu hurda')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Toplu hurda'), { target: { value: '2' } });
    expect(screen.getByRole('button', { name: 'Hurda nedenini seç' })).toBeTruthy();
  });

  it('4675: uyarı dönen toplu giriş ilk Kaydet\'te yazılmaz, aynı sayıyla ikincide yazılır; sayı değişince yeniden sorulur', () => {
    const kayitlar: number[] = [];
    render(<TopluGiris kalan={null} kapali={false} nedenler={nedenler} uyari={(g) => (g.saglam > 100 ? `Büyük giriş: ${String(g.saglam)}` : null)} kaydet={(g) => { kayitlar.push(g.saglam); return true; }} />);
    const alan = screen.getByLabelText('Toplu sağlam');
    const yaz = (v: string) => { fireEvent.change(alan, { target: { value: v } }); };
    yaz('5000');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(kayitlar).toEqual([]);
    expect(screen.getByRole('alert').textContent).toBe('Büyük giriş: 5000');
    yaz('6000');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(kayitlar).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Doğru, kaydet' }));
    expect(kayitlar).toEqual([6000]);
    yaz('50');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(kayitlar).toEqual([6000, 50]);
    // Yazılan sayı bir sonraki girişte yeniden sorulur.
    yaz('6000');
    fireEvent.keyDown(alan, { key: 'Enter' });
    expect(kayitlar).toEqual([6000, 50]);
  });
});
