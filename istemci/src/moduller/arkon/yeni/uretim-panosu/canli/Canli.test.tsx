import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { IsAdimlari, MakineCizelgesi } from '#paylasilan/sozlesme/uretim-panosu-ayrinti.ts';
import type { UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { arkonAc, sunucuKur, YONETICI } from '../../test-ortak.tsx';
import { AN, ornekCevap } from '../ornek.ts';

// 5338: Üretim > Canlı ekranı. Veri uydurmadır (ornek.ts); süreler cevabın saatinden sayılır, testin koştuğu saatten değil.
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const t = (saat: string) => `2026-12-21T${saat}:00.000Z`;
const CIZELGE: MakineCizelgesi = {
  an: AN, bas: t('05:00'), bit: t('14:00'),
  seritler: [{ hal: 'durdu', bas: t('05:00'), bit: t('05:30') }, { hal: 'calisti', bas: t('05:30'), bit: t('07:00') }],
  duruslar: [{ hal: 'durdu', bas: '2026-12-20T20:40:00.000Z', bit: t('05:30'), neden: 'ORN Takım', planliDk: 30 }],
  planlar: [{ isEmriId: 11, bas: t('05:00'), bit: t('14:00') }, { isEmriId: 99, bas: t('12:00'), bit: t('13:00') }],
};
const adim = (isEmriId: number, opNo: number, o: Partial<IsAdimlari['adimlar'][number]> = {}): IsAdimlari['adimlar'][number] => ({ isEmriId, opNo, ad: `ORN Adım ${String(opNo)}`, yer: 'ORN-S1', fason: false, durum: 'bekliyor', biten: 0, adet: 100, ...o });
const ADIMLAR: IsAdimlari = { an: AN, adimlar: [adim(9, 5, { durum: 'tamam', biten: 100 }), adim(11, 10, { durum: 'calisiyor', biten: 12 }), adim(15, 30, { fason: true, yer: null, adet: null, biten: 3 })] };
const UCLAR = { 'GET /arkon/uretim-panosu/makineler/1': CIZELGE, 'GET /arkon/uretim-panosu/makineler/3': { ...CIZELGE, seritler: [], duruslar: [], planlar: [] }, 'GET /arkon/uretim-panosu/isler/11': ADIMLAR };

const ac = async (c: UretimPanosuCevabi = ornekCevap(), uclar: Record<string, unknown> = UCLAR, belgeler: NonNullable<Parameters<typeof sunucuKur>[1]>['belgeler'] = {}) => {
  const istekler = sunucuKur(YONETICI, { belgeler, uclar: { 'GET /arkon/uretim-panosu': c, ...uclar } });
  arkonAc('/arkon/uretim');
  return { b: await screen.findByRole('region', { name: 'Canlı üretim' }, { timeout: 15000 }), istekler };
};
const kartlar = (b: HTMLElement, bolum: 'Makineler' | 'Kişiler') => { const r = within(b).queryByRole('region', { name: bolum }); return r === null ? [] : within(r).getAllByRole('button').map((x) => (x.getAttribute('aria-label') ?? '').split('.')[0]!); };
const suz = (b: HTMLElement, ad: RegExp) => within(within(b).getByRole('group', { name: 'Duruma göre süz' })).getByRole('button', { name: ad });
const ara = (b: HTMLElement, metin: string) => fireEvent.change(within(b).getByRole('searchbox', { name: 'Canlı ekranda ara' }), { target: { value: metin } });

describe('Canlı (5338)', () => {
  it('Üretim ilk sekmesiyle açılır; makineler ve kişiler kart, makine kartında iş, proje, ilerleme, hedef ve kişi yazar; yalnız okur', async () => {
    const { b, istekler } = await ac();
    expect(kartlar(b, 'Makineler')).toEqual(['ORN-M1', 'ORN-M2', 'ORN-M3', 'ORN-S3']);
    expect(kartlar(b, 'Kişiler')).toEqual(['ORN Kişi A', 'ORN Kişi B']);
    const m1 = within(b).getByRole('button', { name: /^ORN-M1/ }).textContent;
    for (const x of ['Çalışıyor', 'Plandan 5 geride', 'ORN Flanş', 'OP 10', 'ORN-UE-1', 'ORN-PR-1 ORN Proje', '%12', 'Biten12', 'Hedef100', 'ORN Kişi A']) expect(m1).toContain(x);
    const a = within(b).getByRole('button', { name: /^ORN Kişi A/ }).textContent;
    for (const x of ['Çalışıyor', 'ORN Operatör', 'ORN-M1', 'ORN Flanş', 'ORN-UE-1', 'ORN-PR-1 ORN Proje', '%12', 'Biten12', 'Hedef100']) expect(a).toContain(x);
    // Dar ekranda kesilen görev, ipucunda tam okunur.
    expect(within(b).getByTitle('ORN Operatör').textContent).toBe('ORN Operatör');
    // Kişinin kartında gecikme ya da süre yoktur.
    expect(a).not.toMatch(/geride|\d+ (dk|sa)\b/);
    expect(istekler.filter((i) => i.yontem !== 'GET' && i.yol.startsWith('/arkon/uretim-panosu'))).toEqual([]);
  }, 30000);

  it('terminine yetişmeyecek iş yalnız renkle söylenmez: kartta ve ayrıntıda simgesi, kartın sesli adında yazısı vardır', async () => {
    const c = ornekCevap();
    const { b } = await ac({ ...c, isler: c.isler.map((i) => (i.isEmriId === 11 ? { ...i, gecikecek: true } : i)) });
    const kart = within(b).getByRole('button', { name: /^ORN-M1.*Plan bitişi terminden sonra/ });
    expect(within(kart).getByTitle('Plan bitişi terminden sonra').closest('[data-ton="stop"]')).not.toBeNull();
    fireEvent.click(kart);
    expect(await within(await screen.findByRole('dialog')).findByRole('img', { name: 'Plan bitişi terminden sonra' })).toBeTruthy();
    cleanup();
    const { b: b2 } = await ac();
    expect(within(b2).getByRole('button', { name: /^ORN-M1/ }).getAttribute('aria-label')).not.toContain('terminden');
  }, 30000);

  it('sayıya basınca yalnız o grup kalır, sayılar değişmez; arama makineyi, kişiyi, emri, parçayı ve projeyi bulur', async () => {
    const { b } = await ac();
    const sayilar = () => within(within(b).getByRole('group', { name: 'Duruma göre süz' })).getAllByRole('button').map((x) => x.textContent);
    const ilk = sayilar();
    expect(ilk).toEqual(['1Duran', '1Dikkat', '0Çalışan', '2Boşta', '0Planlı duruş', '1Açık işi olmayan kişi']);
    fireEvent.click(suz(b, /Duran/));
    expect([kartlar(b, 'Makineler'), kartlar(b, 'Kişiler'), sayilar()]).toEqual([['ORN-M2'], [], ilk]);
    fireEvent.click(suz(b, /Açık işi olmayan/));
    expect([kartlar(b, 'Makineler'), kartlar(b, 'Kişiler')]).toEqual([[], ['ORN Kişi B']]);
    fireEvent.click(suz(b, /Açık işi olmayan/));
    for (const [metin, m, k] of [['orn-m2', ['ORN-M2'], []], ['KİŞİ A', ['ORN-M1'], ['ORN Kişi A']], ['orn-ue-1', ['ORN-M1', 'ORN-M2'], ['ORN Kişi A']], ['FLANŞ', ['ORN-M1', 'ORN-M2'], ['ORN Kişi A']], ['orn proje', ['ORN-M1'], ['ORN Kişi A']]] as const) {
      ara(b, metin);
      await waitFor(() => expect([metin, kartlar(b, 'Makineler'), kartlar(b, 'Kişiler')]).toEqual([metin, m, k]));
    }
    ara(b, 'olmayan');
    expect(await within(b).findByText('Bu seçime uyan makine ya da kişi yok.')).toBeTruthy();
  }, 30000);

  it('iş merkezi seçilince yalnız onun makineleri ve istasyonları kalır', async () => {
    const tesis = { wcs: [{ id: 'W1', name: 'Freze' }, { id: 'W2', name: 'Montaj' }], mcs: [], sts: [{ id: 'ORN-S1', name: 'ORN Freze', wc: 'W1', t: 'cnc' }, { id: 'ORN-S3', name: 'ORN Montaj', wc: 'W2', t: 'cnc' }] };
    const { b } = await ac(ornekCevap(), UCLAR, { kv: [{ kimlik: 'plant', surum: 1, govde: { v: tesis } }] });
    fireEvent.click(within(await screen.findByRole('group', { name: 'İş merkezi' }, { timeout: 10000 })).getByRole('button', { name: 'Montaj' }));
    await waitFor(() => expect(kartlar(b, 'Makineler')).toEqual(['ORN-S3']));
  }, 30000);

  it('makine ayrıntısı: iş, bugünkü hedef, çizelge, duruş, adımlar, sıradakiler; listede olmayan planlı iş yazılmaz', async () => {
    // Kalan sunucudan gelir: 12 sağlamın yanında 8 hatalı.
    const c = ornekCevap();
    const { b } = await ac({ ...c, isler: c.isler.map((i) => (i.isEmriId === 11 ? { ...i, hatali: 8, kalan: 80 } : i)) });
    fireEvent.click(within(b).getByRole('button', { name: /^ORN-M1/ }));
    const p = await screen.findByRole('dialog', { name: /ORN-M1/ });
    const gun = within(p).getByRole('region', { name: 'Bugünün çizelgesi' });
    expect(await within(gun).findByText('dün 23:40–08:30')).toBeTruthy();
    expect(gun.textContent).toContain('ORN Takım · 8 sa 50 dk · arasında planlı duruş 30 dk');
    expect(within(gun).getByRole('img').getAttribute('aria-label')).toBe('ORN-M1: 08:00 Durdu, 08:30 Çalıştı');
    expect([...gun.querySelectorAll('.tc-cn-plan')].map((x) => x.textContent)).toEqual(['OP 10 · ORN Flanş']);
    const adimlar = within(p).getByRole('region', { name: 'İş emrinin adımları' });
    expect(within(adimlar).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['ORN Adım 5ORN-S1100 / 100', '10ORN Adım 10ORN-S112 / 100', '30ORN Adım 30Fason3 adet']);
    expect(adimlar.querySelector('[aria-current]')?.textContent).toContain('ORN Adım 10');
    expect(p.textContent).toContain('Bugünkü hedef16 / 60Plandan 5 geride');
    expect(p.textContent).toContain('Son sayım 12 dk önce');
    expect(p.textContent).toContain('80 parça kaldı');
    expect(within(within(p).getByRole('region', { name: 'Sıradaki işler' })).getAllByRole('listitem')).toHaveLength(2);
  }, 30000);

  it('ayrıntıdan kişiye, kişiden makineye geçilir; önceki ve sonraki ekrandaki kartları gezer; Escape kapatır', async () => {
    const { b } = await ac();
    fireEvent.click(within(b).getByRole('button', { name: /^ORN-M1/ }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: /ORN-M1/ })).getByRole('button', { name: /ORN Kişi A/ }));
    const k = await screen.findByRole('dialog', { name: 'ORN Kişi A' });
    expect(await within(k).findByRole('region', { name: 'ORN-M1 bugün' })).toBeTruthy();
    // Kişinin penceresinde makinenin duruş listesi ve bugünkü hedefi yoktur.
    expect(k.textContent).not.toMatch(/ORN Takım|Bugünkü hedef/);
    fireEvent.click(within(k).getByRole('button', { name: /^ORN-M1/ }));
    let p = await screen.findByRole('dialog', { name: /ORN-M1/ });
    expect(within(p).getByText('1 / 4')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Önceki kart' }));
    p = await screen.findByRole('dialog', { name: /ORN-S3/ });
    expect(within(p).getByText('4 / 4')).toBeTruthy();
    fireEvent.keyDown(p, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(suz(b, /Boşta/));
    fireEvent.click(within(b).getByRole('button', { name: /^ORN-M3/ }));
    p = await screen.findByRole('dialog', { name: /ORN-M3/ });
    expect(within(p).getByText('1 / 2')).toBeTruthy();
    expect(await within(p).findByText('Bugün kayıt yok.')).toBeTruthy();
    // İşi olmayan kişinin ayrıntısı yoktur.
    expect(within(b).queryByRole('button', { name: /^ORN Kişi B/ })).toBeNull();
  }, 30000);

  it('kişinin girdiği mola nedeni kişi kartında ve penceresinde yazılmaz, makinenin kendi kartında yazılır', async () => {
    const c = ornekCevap();
    c.makine!.durumlar[0] = { ...c.makine!.durumlar[0]!, durum: 'planli-durus', neden: 'ORN Çay' };
    const { b } = await ac(c);
    expect(within(b).getByRole('button', { name: /^ORN-M1/ }).textContent).toContain('ORN Çay');
    const kart = within(b).getByRole('button', { name: /^ORN Kişi A/ });
    expect(kart.outerHTML).toContain('Planlı duruş');
    expect(kart.outerHTML).not.toContain('ORN Çay');
    fireEvent.click(kart);
    const p = await screen.findByRole('dialog', { name: 'ORN Kişi A' });
    await within(p).findByRole('region', { name: 'ORN-M1 bugün' });
    expect(p.outerHTML).not.toContain('ORN Çay');
  }, 30000);

  it('çizelge okunamazsa pencere durur, yerinde yazar ve yeniden denenir', async () => {
    const uclar: Record<string, unknown> = { 'GET /arkon/uretim-panosu/isler/11': ADIMLAR };
    const c = ornekCevap();
    sunucuKur(YONETICI, { uclar });
    uclar['GET /arkon/uretim-panosu'] = c;
    arkonAc('/arkon/uretim');
    const b = await screen.findByRole('region', { name: 'Canlı üretim' }, { timeout: 15000 });
    fireEvent.click(within(b).getByRole('button', { name: /^ORN-M1/ }));
    const p = await screen.findByRole('dialog', { name: /ORN-M1/ });
    const gun = within(p).getByRole('region', { name: 'Bugünün çizelgesi' });
    expect((await within(gun).findByRole('alert')).textContent).toContain('Çizelge okunamadı.');
    expect(p.textContent).toContain('ORN-PR-1 ORN Proje');
    uclar['GET /arkon/uretim-panosu/makineler/1'] = CIZELGE;
    fireEvent.click(within(gun).getByRole('button', { name: 'Yeniden dene' }));
    expect(await within(gun).findByText('dün 23:40–08:30')).toBeTruthy();
  }, 30000);

  it('tam ekranda proje, işi olmayan kişinin adı ve özel neden yoktur, kart basılmaz; süzgeç uygulanmaz ve çıkınca geri gelir', async () => {
    const c = ornekCevap();
    c.makine!.durumlar[0] = { ...c.makine!.durumlar[0]!, durum: 'planli-durus', neden: 'ORN Çay' };
    const { b } = await ac(c);
    fireEvent.click(suz(b, /Duran/));
    fireEvent.click(within(b).getByRole('button', { name: 'Tam ekran' }));
    expect([kartlar(b, 'Makineler').length, kartlar(b, 'Kişiler')]).toEqual([4, ['ORN Kişi A']]);
    expect(b.outerHTML).not.toMatch(/ORN Proje|ORN-PR-1|ORN Çay|ORN Kişi B/);
    expect(suz(b, /Açık işi olmayan kişi/).textContent).toContain('1');
    expect(within(b).getByRole('button', { name: /^ORN-M1/ })).toHaveProperty('disabled', true);
    fireEvent.click(within(b).getByRole('button', { name: 'Tam ekrandan çık' }));
    expect(kartlar(b, 'Makineler')).toEqual(['ORN-M2']);
  }, 30000);

  it('okuma kesilince son hâl saatiyle durur, süre ilerlemez; düzelince yazı kalkar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const c = ornekCevap();
    c.makine!.durumlar[1] = { ...c.makine!.durumlar[1]!, beri: t('06:40') };
    const uclar: Record<string, unknown> = { 'GET /arkon/uretim-panosu': c };
    sunucuKur(YONETICI, { uclar });
    arkonAc('/arkon/uretim');
    const b = await screen.findByRole('region', { name: 'Canlı üretim' }, { timeout: 15000 });
    const sure = () => within(b).getByRole('button', { name: /^ORN-M2/ }).querySelector('.tc-cn-bant-sure')?.textContent;
    expect(sure()).toBe('20 dk');
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    delete uclar['GET /arkon/uretim-panosu'];
    await act(() => vi.advanceTimersByTimeAsync(180_000));
    expect(within(b).getByText(/Son okuma başarısız; 10:00 hâli gösteriliyor/)).toBeTruthy();
    expect(sure()).toBe('20 dk');
    uclar['GET /arkon/uretim-panosu'] = { ...c, an: t('07:03') };
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(within(b).queryByText(/Son okuma başarısız/)).toBeNull();
    expect(sure()).toBe('23 dk');
  }, 30000);

  it('çok makineli istasyona açılan arıza istasyonunun adıyla yazılır, hiçbir makineye boyanmaz; kapalı bölümde ekran söyler', async () => {
    const c = ornekCevap();
    c.saha!.arizaliIstasyonlar = [1];
    const { b } = await ac(c);
    expect(within(b).getByText(/Makinesi yazılmamış arıza: ORN İstasyon 1\./)).toBeTruthy();
    expect(within(b).queryByText(/Terminalden haber yok/)).toBeNull();
    cleanup();
    c.saha!.sessizIstasyonlar = [1];
    const { b: s } = await ac(c);
    expect(within(s).getByText(/Terminalden haber yok: ORN İstasyon 1\. Oturum yok, tablet uykuda ya da bağlantı kesik\./)).toBeTruthy();
    cleanup();
    sunucuKur(YONETICI, { uclar: { 'GET /arkon/uretim-panosu': ornekCevap(['makine']) } });
    arkonAc('/arkon/uretim');
    expect(await screen.findByText('Makinelerin ve kişilerin durumu bu hesaba kapalı.', {}, { timeout: 15000 })).toBeTruthy();
  }, 30000);
});
