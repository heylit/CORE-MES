import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { z } from 'zod';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { donemKilitleriCevabi } from '#paylasilan/sozlesme/finans.ts';
import '../test-bolumler.ts';
import { ornekHamVeri } from '../ornek-ham-veri.ts';
import { finansAc, json, OKUYAN, sunucuKur, YAZAN, type Istek } from '../test-ortak.tsx';
import { KAPANIS_MADDELERI } from './hesap.ts';

// Ay kilidinin ekranı: kilitleme, açma, geçmiş ve eski aylar. Kişiler ve gerekçeler uydurmadır.
type Kilitler = z.infer<typeof donemKilitleriCevabi>;
const YONETICI: Kullanici = { ...YAZAN, id: 9, islemler: [...YAZAN.islemler, 'finans.donem-ac'] as Kullanici['islemler'] };
const NEDEN = 'Stok sayımı sonraki ay yapılacak';
const satir = (id: number, donem: string, islem: 'kilitle' | 'ac', neden: string | null = null): Kilitler['gecmis'][number] =>
  ({ id, donem, islem, neden, kisiId: 1, kisiAdi: `Deneme ${String(id)}`, zaman: '2026-10-05T07:00:00.000Z' });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-10-23T09:00:00'), toFake: ['Date'] });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/finans/donem-'));
// Kilit listesi durum tutar: başarılı kilitleme ve açma listeye satır ekler, ekran yenilenince onu okur.
function kur(kisi: Kullanici, { isaretli = [], kilitli = [], gecmis = [], bugun = '2026-10-23', ek = {}, talepler = [], eskiBelge, odenmemis }: {
  isaretli?: readonly string[]; kilitli?: string[]; gecmis?: Kilitler['gecmis']; bugun?: string; ek?: Record<string, (g: unknown) => Response>; talepler?: unknown[]; eskiBelge?: string; odenmemis?: string;
} = {}) {
  const ham = ornekHamVeri();
  ham.kapanis = isaretli.map((madde) => ({ donem: '2026-09', madde, isaretli: true }));
  if (eskiBelge !== undefined) ham.belgeler = [...ham.belgeler, { ...ham.belgeler[0]!, id: 99, belgeTarihi: eskiBelge }];
  if (odenmemis !== undefined) ham.duzenliOdemeler = [...ham.duzenliOdemeler, { ...ham.duzenliOdemeler[0]!, id: 9, ad: odenmemis, olusturma: '2026-09-01T07:00:00.000Z' }];
  const durum: Kilitler = { bugun, kilitliDonemler: kilitli, gecmis };
  const yaz = (islem: 'kilitle' | 'ac') => (g: unknown) => {
    const { donem, neden } = g as { donem: string; neden?: string };
    durum.gecmis = [satir(durum.gecmis.length + 1, donem, islem, neden ?? null), ...durum.gecmis];
    durum.kilitliDonemler = islem === 'kilitle' ? [...durum.kilitliDonemler, donem] : durum.kilitliDonemler.filter((x) => x !== donem);
    return json(200, { donem, kilitli: islem === 'kilitle' });
  };
  const istekler = sunucuKur(kisi, {
    'GET /finans/donem-kilitleri': () => json(200, durum), 'GET /finans/onay-talepleri': () => json(200, { talepler }),
    'POST /finans/donem-kilitle': yaz('kilitle'), 'POST /finans/donem-ac': yaz('ac'), ...ek,
  }, ham);
  finansAc('/finans/ay-sonu');
  return { istekler, ham, durum };
}
const HEPSI = KAPANIS_MADDELERI.map(([k]) => k);
const kutular = async () => (await screen.findAllByRole('checkbox')) as HTMLInputElement[];
const ayaGit = async (ad: RegExp) => { await kutular(); fireEvent.click(screen.getByRole('button', { name: ad })); };
const pencereAc = async (ad: string) => { fireEvent.click(await screen.findByRole('button', { name: ad })); return screen.findByRole('dialog'); };
const bas = (p: HTMLElement, ad: string) => fireEvent.click(within(p).getByRole('button', { name: ad }));
const gerekceYaz = (p: HTMLElement, v: string) => fireEvent.change(within(p).getByRole('textbox'), { target: { value: v } });

describe('Ay kilidi', () => {
  it('on madde tamamsa gerekçe kutusu yok; kilitlenince bant ve kapalı kutular gelir, odak banda gider', async () => {
    const { istekler } = kur(YAZAN, { isaretli: HEPSI });
    await ayaGit(/^Eyl 26$/);
    const p = await pencereAc('Ayı kilitle');
    expect(within(p).queryByRole('textbox')).toBeNull();
    bas(p, 'Ayı kilitle');
    const bant = await screen.findByText('Eylül 2026 kilitli');
    expect(yazmalar(istekler).map((i) => [i.yol, i.govde])).toEqual([['/finans/donem-kilitle', { donem: '2026-09' }]]);
    for (const k of await kutular()) expect(k.disabled).toBe(true);
    await waitFor(() => { expect(document.activeElement?.classList.contains('tc-fr-kilit-bant')).toBe(true); });
    expect(document.activeElement?.contains(bant)).toBe(true);
    expect(screen.queryByRole('button', { name: 'Ayı aç' })).toBeNull();
    expect(screen.getByText('Düzeltme gerekirse ayı yönetici açar.')).toBeTruthy();
  });

  it('eksik madde adıyla yazar; gerekçesiz gönderilmez, gerekçe kırpılıp gider ve bantta görünür; hızlı iki basış tek istektir', async () => {
    const { istekler } = kur(YAZAN, { isaretli: HEPSI.filter((m) => m !== 'stok' && m !== 'cari') });
    await ayaGit(/^Eyl 26$/);
    const p = await pencereAc('Ayı kilitle');
    expect(within(p).getByText('2 madde tamamlanmadı')).toBeTruthy();
    expect(within(p).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['Cari hesap mutabakatı', 'Stok sayımı veya kontrolü']);
    for (const kisa of ['', '  ab ']) { gerekceYaz(p, kisa); bas(p, 'Ayı kilitle'); expect(await within(p).findByText('Gerekçe en az 3 karakter.')).toBeTruthy(); }
    expect(yazmalar(istekler)).toHaveLength(0);
    gerekceYaz(p, `  ${NEDEN} `);
    bas(p, 'Ayı kilitle'); bas(p, 'Ayı kilitle');
    expect(await screen.findByText(new RegExp(`Gerekçe: ${NEDEN}`))).toBeTruthy();
    expect(yazmalar(istekler).map((i) => i.govde)).toEqual([{ donem: '2026-09', neden: NEDEN }]);
  });

  it('pencere açıkken bir işaret kalkarsa sunucunun reddi görünür, veri yenilenir ve gerekçe kutusu çıkar', async () => {
    const ileti = '1 kapanış maddesi tamamlanmadı: Kasa sayımı.';
    const { ham } = kur(YAZAN, { isaretli: HEPSI, ek: { 'POST /finans/donem-kilitle': () => json(422, { kod: 'IS_KURALI', mesaj: ileti }) } });
    await ayaGit(/^Eyl 26$/);
    const p = await pencereAc('Ayı kilitle');
    ham.kapanis.splice(1, 1);
    bas(p, 'Ayı kilitle');
    expect(await within(p).findByRole('textbox')).toBeTruthy();
    expect(within(p).getByText('1 madde tamamlanmadı')).toBeTruthy();
    expect(within(p).getByText(ileti)).toBeTruthy();
  });

  it('cevap gelmeden kapatılan pencerenin hatası bildirimde kalır', async () => {
    let birak: (() => void) | undefined;
    kur(YAZAN, { isaretli: HEPSI, ek: { 'POST /finans/donem-kilitle': () => new Promise<Response>((r) => { birak = () => { r(json(422, { kod: 'IS_KURALI', mesaj: 'Bu dönem zaten kilitli.' })); }; }) as unknown as Response } });
    await ayaGit(/^Eyl 26$/);
    bas(await pencereAc('Ayı kilitle'), 'Ayı kilitle');
    await waitFor(() => expect(birak).toBeDefined());
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    birak?.();
    expect(await screen.findByText(/zaten kilitli/)).toBeTruthy();
  });

  it('bitmemiş ayda düğme yoktur; ayın bittiğini cihaz değil sunucu söyler', async () => {
    kur(YAZAN, { bugun: '2026-09-30' });
    await ayaGit(/^Eyl 26$/);
    expect(await screen.findByText('Ay bitince buradan kilitlenir.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ayı kilitle' })).toBeNull();
  });

  it('yönetici gerekçeyle açar: maddeler yeniden açılır, geçmişte iki satır kalır, kart odaklanır; sonraki kilitli ay yazar', async () => {
    const { istekler } = kur(YONETICI, { isaretli: ['banka'], kilitli: ['2026-08', '2026-09'], gecmis: [satir(2, '2026-09', 'kilitle'), satir(1, '2026-08', 'kilitle', NEDEN)] });
    await ayaGit(/^Ağu 26$/);
    const p = await pencereAc('Ayı aç');
    expect(within(p).getByText(/^Eylül 2026 kilitli kaldıkça/)).toBeTruthy();
    bas(p, 'Ayı aç');
    expect(await within(p).findByText('Gerekçe en az 3 karakter.')).toBeTruthy();
    gerekceYaz(p, 'Fatura düzeltmesi');
    bas(p, 'Ayı aç');
    expect(await screen.findByRole('button', { name: 'Ayı kilitle' })).toBeTruthy();
    expect(yazmalar(istekler).map((i) => [i.yol, i.govde])).toEqual([['/finans/donem-ac', { donem: '2026-08', neden: 'Fatura düzeltmesi' }]]);
    for (const k of await kutular()) expect(k.disabled).toBe(false);
    fireEvent.click(screen.getByText('Kilit geçmişi'));
    expect(screen.getByText('Fatura düzeltmesi')).toBeTruthy();
    expect(screen.getByText(NEDEN)).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.classList.contains('tc-fr-kilit-odak')).toBe(true));
  });

  it('eski aylar: kilitli ay, kilidi açılmış ay ve hiç kilitlenmemiş kayıtlı ay listeden açılır', async () => {
    const { istekler } = kur(YAZAN, { eskiBelge: '2026-03-05', kilitli: ['2026-06'], gecmis: [satir(3, '2026-05', 'ac', 'Düzeltme'), satir(2, '2026-05', 'kilitle'), satir(1, '2026-06', 'kilitle', NEDEN)] });
    const liste = await screen.findByLabelText('Eski aylar') as HTMLSelectElement;
    await waitFor(() => expect([...liste.options].map((o) => o.text)).toEqual(['Seçin', 'Haziran 2026, kilitli', 'Mayıs 2026', 'Mart 2026']));
    fireEvent.change(liste, { target: { value: '2026-06' } });
    expect(await screen.findByText('Haziran 2026 kilitli')).toBeTruthy();
    fireEvent.change(liste, { target: { value: '2026-05' } });
    const p = await pencereAc('Ayı kilitle');
    gerekceYaz(p, NEDEN);
    bas(p, 'Ayı kilitle');
    expect(await screen.findByText('Mayıs 2026 kilitli')).toBeTruthy();
    expect(yazmalar(istekler)[0]?.govde).toEqual({ donem: '2026-05', neden: NEDEN });
  });

  it('yalnız okuyan durumu ve geçmişi görür, düğme görmez', async () => {
    kur(OKUYAN, { kilitli: ['2026-09'], gecmis: [satir(1, '2026-09', 'kilitle', NEDEN)] });
    await ayaGit(/^Eyl 26$/);
    expect(await screen.findByText('Eylül 2026 kilitli')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Ağu 26$/ }));
    expect(screen.queryByText(/ kilitli$/)).toBeNull();
    for (const ad of ['Ayı kilitle', 'Ayı aç']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
  });

  it('kilit listesi okunamazsa ay açık sanılmaz: uyarı yazar, Kilitle ve Aç çıkmaz', async () => {
    kur(YONETICI, { ek: { 'GET /finans/donem-kilitleri': () => json(500, { kod: 'SUNUCU', mesaj: 'Sunucu hatası.' }) } });
    await ayaGit(/^Eyl 26$/);
    expect(await screen.findByText(/^Kilit durumu alınamadı/)).toBeTruthy();
    for (const ad of ['Ayı kilitle', 'Ayı aç']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
  });

  it('bant ve geçmiş seçili ayın son kilitlemesini yazar; kilitli ayda kayıt düğmesi yoktur; açarken en yakın kilitli ay söylenir', async () => {
    kur(YONETICI, {
      kilitli: ['2026-07', '2026-08', '2026-09'],
      gecmis: [satir(5, '2026-09', 'kilitle', 'Eylül gerekçesi'), satir(4, '2026-08', 'kilitle', 'Yeniden kilitlendi'), satir(3, '2026-08', 'ac', 'Düzeltme'), satir(2, '2026-08', 'kilitle', NEDEN), satir(1, '2026-07', 'kilitle')],
    });
    await ayaGit(/^Ağu 26$/);
    expect((await screen.findByRole('note')).textContent).toMatch(/Deneme 4, .*Gerekçe: Yeniden kilitlendi/);
    for (const ad of ['Banka bakiyesini eşitle', 'Çek durumlarını güncelle']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
    fireEvent.click(screen.getByText('Kilit geçmişi'));
    expect(screen.queryByText('Eylül gerekçesi')).toBeNull();
    fireEvent.change(screen.getByLabelText('Eski aylar'), { target: { value: '2026-07' } });
    const p = await pencereAc('Ayı aç');
    expect(within(p).getByText(/^Ağustos 2026 kilitli kaldıkça/)).toBeTruthy();
  });

  it('madde eksik değilken gelen ret pencerede yazar', async () => {
    kur(YAZAN, { isaretli: HEPSI, ek: { 'POST /finans/donem-kilitle': () => json(422, { kod: 'IS_KURALI', mesaj: 'Bu dönem zaten kilitli.' }) } });
    await ayaGit(/^Eyl 26$/);
    const p = await pencereAc('Ayı kilitle');
    bas(p, 'Ayı kilitle');
    expect(await within(p).findByText('Bu dönem zaten kilitli.')).toBeTruthy();
  });

  it('ödenmemiş düzenli ödeme ve bekleyen talep yazar, kilidi engellemez', async () => {
    kur(YAZAN, { isaretli: HEPSI, odenmemis: 'Sigorta', talepler: [{ id: 1, durum: 'bekliyor', ayrinti: { tarih: '2026-09-12' } }] });
    await ayaGit(/^Eyl 26$/);
    const p = await pencereAc('Ayı kilitle');
    expect(await within(p).findByText(/1 onay talebi bekliyor/)).toBeTruthy();
    expect(within(p).getByText(/^Ödenmemiş 1 düzenli ödeme var \(Sigorta\)/)).toBeTruthy();
    bas(p, 'Ayı kilitle');
    expect(await screen.findByText('Eylül 2026 kilitli')).toBeTruthy();
  });

  it('onay talepleri okunamazsa bunu yazar, kilidi engellemez', async () => {
    kur(YAZAN, { isaretli: HEPSI, ek: { 'GET /finans/onay-talepleri': () => json(500, { kod: 'SUNUCU', mesaj: 'Sunucu hatası.' }) } });
    await ayaGit(/^Eyl 26$/);
    const p = await pencereAc('Ayı kilitle');
    expect(await within(p).findByText('Bekleyen onay talepleri okunamadı.')).toBeTruthy();
    bas(p, 'Ayı kilitle');
    expect(await screen.findByText('Eylül 2026 kilitli')).toBeTruthy();
  });
});
