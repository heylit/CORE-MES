import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdimMatrisiCevabi, HazirlikMaddesi, HazirlikTopluGovdesi, StatuTopluCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { HazirlikSayfasi } from './HazirlikSayfasi.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 4711: Hazırlık listesi ekranı. Adlar uydurmadır (ORN).
type Emir = AdimMatrisiCevabi['emirler'][number];
type Adim = Emir['adimlar'][number];
type Madde = Adim['maddeler'][number];
const UC = 'POST /adimli-emirler/hazirlik-toplu';
const ADRES = '/uretim-emirleri/hazirlik-listesi';
const madde = (ad: HazirlikMaddesi, hal: Madde['hal'], ek: Partial<Madde> = {}): Madde => ({ madde: ad, hal, ham: hal, elle: null, ...ek });
const adim = (isEmriId: number, opNo: number, ad: string, maddeler: Madde[], ek: Partial<Adim> = {}): Adim => ({
  isEmriId, opNo, ad, durum: 'bekliyor', hedef: 36, yapilan: 0, yuzde: 0, sistemStatusu: 'diger', elle: null, sablondanFark: 0,
  istasyon: 'ORN Torna', makine: 'ORN-TRN-01', fason: false, planBaslangic: null, beklenen: [], tedarik: [], maddeler, ...ek,
});
const emir = (emirId: number, adimlar: Adim[]): Emir =>
  ({ emirId, emirNo: `ORN-UE-${String(emirId)}`, urun: { kod: `ORN-P-${String(emirId)}`, ad: `ORN ürün ${String(emirId)}` }, durum: 'planli', teslim: null, adimlar });
const veri = (): Emir[] => [
  emir(1, [
    adim(11, 10, 'CNC torna', [madde('malzeme', 'tamam'), madde('cnc', 'tamam'), madde('ayna', 'eksik'), madde('sifir-noktasi', 'eksik'), madde('talimat', 'eksik'), madde('yayin', 'eksik')], { planBaslangic: '2026-12-22T11:00:00.000Z' }),
    adim(12, 20, 'CNC freze', [madde('cnc', 'eksik')], { beklenen: [11] }),
  ]),
  emir(2, [adim(21, 10, 'CNC freze', [madde('malzeme', 'eksik'), madde('cnc', 'eksik'), madde('yayin', 'eksik')], { makine: 'ORN-CNC-02', planBaslangic: '2026-12-21T05:00:00.000Z' })]),
  emir(3, [adim(31, 10, 'Çapak alma', [madde('malzeme', 'tamam'), madde('yayin', 'eksik')], { makine: null, istasyon: null })]),
];
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-22T09:00:00Z') }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const YAZAR: Islem[] = ['sayfa.adim-durumu', 'uretim-emirleri.adim-durumu-yaz', 'sayfa.stok', 'stok.transfer', 'stok.istek', 'sayfa.cnc-kurulum', 'arkon.hazirlik'];
interface Kurulum { islemler?: Islem[]; yazabilir?: boolean; emirler?: () => Emir[]; yaz?: (g: HazirlikTopluGovdesi) => Response }
const yazildi = (g: HazirlikTopluGovdesi) => json(200, { kalemler: g.kalemler.map((k) => ({ emirId: k.emirId, isEmriId: k.isEmriId, sonuc: k.islem === 'kaldir' ? 'kaldirildi' : 'yazildi', neden: null })) } satisfies StatuTopluCevabi);
function kur({ islemler = YAZAR, yazabilir = true, emirler = veri, yaz = yazildi }: Kurulum = {}) {
  const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, ...islemler] }, {
    'GET /adimli-emirler/adim-matrisi': () => json(200, { yazabilir, emirler: emirler() } satisfies AdimMatrisiCevabi),
    [UC]: (g) => yaz(g as HazirlikTopluGovdesi),
  });
  ac([{ yol: ADRES, ekran: HazirlikSayfasi }], ADRES);
  return { yazmalar: () => istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde as HazirlikTopluGovdesi), okumalar: () => istekler.filter((i) => i.yol.endsWith('/adim-matrisi')).length, istekler };
}
const tablo = () => screen.findByRole('table', { name: 'Hazırlık listesi' });
const satir = async (no: number) => within(await tablo()).getByRole('button', { name: `ORN-UE-${String(no)}` }).closest('tr')!;
const kutu = (ad: RegExp) => within(screen.getByRole('group', { name: 'Duruma göre süz' })).getByRole('button', { name: ad });

describe('4711 hazırlık listesi', () => {
  it('satır emrin sıradaki işidir, güne göre gruplu; gecikme, saat ve olmayan makine yazılır', async () => {
    kur();
    const t = await tablo();
    expect([...t.querySelectorAll('.tc-ih-grup th')].map((h) => h.textContent)).toEqual(['Bugün2 iş, 0 hazır', 'Planlanmamış1 iş, 0 hazır']);
    expect([...t.querySelectorAll('.tc-ih-no')].map((h) => h.textContent)).toEqual(['ORN-UE-2', 'ORN-UE-1', 'ORN-UE-3']);
    expect((await satir(2)).textContent).toContain('21.12 08:00Gecikti');
    expect((await satir(1)).querySelector('.tc-ih-zaman')?.textContent).toBe('14:00ORN-TRN-01');
    expect((await satir(3)).querySelector('.tc-ih-zaman')?.textContent).toBe('PlanlanmamışMakine seçilmedi');
    // Terminal, başka eksik varken kırmızı değildir.
    expect([...(await satir(1)).querySelectorAll('.tc-ih-hal')].map((h) => h.textContent)).toEqual(['Hazır', 'Hazır', '2 eksik', 'Gerekmez', 'Sırada']);
  });

  it('işarete ya da satıra dokunmak kayıt yazmaz, işi açar; pencerede eksikler, operatörün işi ve öteki adımlar', async () => {
    const { yazmalar } = kur();
    fireEvent.click((await satir(1)).querySelector('.tc-ih-hal[data-hal="eksik"]')!);
    const p = await screen.findByRole('dialog', { name: 'ORN-UE-1 OP 10 CNC torna' });
    expect(within(p).getByRole('region', { name: 'Takım ve bağlama' }).textContent).toContain('Sıfır noktası alındı');
    expect(within(p).getByRole('region', { name: 'Öteki konular' }).textContent).toContain('Malzeme');
    expect(within(p).getByText('Operatör terminalde yapar: Talimat')).toBeTruthy();
    expect(within(p).getByRole('region', { name: 'Emrin öteki adımları' }).textContent).toContain('OP 20CNC freze1 konuda eksik');
    expect(within(p).getByRole('link', { name: 'ORN-UE-1 OP 10: Eksikle gönder' }).getAttribute('href')).toBe('/arkon/hazirlik?gonder=11');
    expect(yazmalar()).toEqual([]);
  });

  const kartli = (...basilacaklar: NonNullable<Emir['malzemeKartlari']>[number]['basilacak'][]) => () =>
    veri().map((e) => (e.emirId === 1 ? { ...e, malzemeKartlari: basilacaklar.map((basilacak, n) => ({ lotNo: `ORN-UL-${String(n + 1)}`, basilacak })) } : e));

  it('basılmamış malzeme kartı: hücredeki ve penceredeki "Kartı bas" o kartla açılır; satırın düğmesi değişmez', async () => {
    kur({ islemler: [...YAZAR, 'sayfa.etiket-merkezi', 'etiket-merkezi.bas'], emirler: kartli(null, { tur: 'malzeme-karti', id: 80 }) });
    const yol = '/etiket-merkezi?tur=malzeme-karti&id=80';
    const s = await satir(1);
    expect(within(s).getByRole('link', { name: 'ORN-UE-1 OP 10: Kartı bas' }).getAttribute('href')).toBe(yol);
    expect(within(s).getByRole('button', { name: /Bağlamayı onayla/ })).toBeTruthy();
    fireEvent.click(within(s).getByRole('button', { name: 'ORN-UE-1' }));
    const p = await screen.findByRole('dialog', { name: 'ORN-UE-1 OP 10 CNC torna' });
    expect(within(p).getByRole('region', { name: 'Malzeme kartı' }).textContent).toContain('ORN-UL-2');
    // Başlığın sözü satırda yinelenmez.
    expect(within(p).getByRole('region', { name: 'Öteki konular' }).querySelector('li')?.textContent).toBe('Malzeme');
    expect(within(p).queryByText(/ORN-UL-1/)).toBeNull();
    expect(within(p).getByRole('link', { name: 'ORN-UE-1 OP 10: Kartı bas' }).getAttribute('href')).toBe(yol);
  });

  it('kart basıldıysa "Kart basıldı" yazar; basamayan görür, düğmesi yoktur', async () => {
    kur({ emirler: kartli(null) });
    expect((await satir(1)).querySelector('.tc-ih-hal')?.textContent).toBe('Kart basıldı');
    fireEvent.click(within(await satir(1)).getByRole('button', { name: 'ORN-UE-1' }));
    const basili = await screen.findByRole('dialog', { name: 'ORN-UE-1 OP 10 CNC torna' });
    expect(within(basili).getByRole('region', { name: 'Öteki konular' }).textContent).toContain('Kart basıldı (ORN-UL-1)');
    expect(within(basili).queryByRole('region', { name: 'Malzeme kartı' })).toBeNull();
    cleanup();
    kur({ emirler: kartli({ tur: 'malzeme-karti', id: 80 }) });
    const s = await satir(1);
    expect(s.querySelector('.tc-ih-hal')?.textContent).toBe('Kart basılmadı');
    expect(within(s).queryByRole('link', { name: /Kartı bas/ })).toBeNull();
    fireEvent.click(within(s).getByRole('button', { name: 'ORN-UE-1' }));
    const p = await screen.findByRole('dialog', { name: 'ORN-UE-1 OP 10 CNC torna' });
    expect(within(p).getByRole('region', { name: 'Malzeme kartı' }).textContent).toContain('Depo basar');
  });

  it('Bağlamayı onayla: konunun iki maddesi o adıma yazılır, liste yeniden okunur; Geri al elle değerleri kaldırır', async () => {
    let onayli = false;
    const elle = { tur: 'hazir' as const, gerekce: null, kisiAdi: 'ORN-Kişi', zaman: '2026-12-22T09:00:00.000Z' };
    const { yazmalar, okumalar } = kur({
      emirler: () => veri().map((e) => (e.emirId !== 1 || !onayli ? e : { ...e, adimlar: e.adimlar.map((a) => ({ ...a, maddeler: a.maddeler.map((m) => (m.madde === 'ayna' || m.madde === 'sifir-noktasi' ? { ...m, hal: 'muaf' as const, elle } : m)) })) })),
      yaz: (g) => { onayli = g.kalemler[0]?.islem === 'onayla'; return yazildi(g); },
    });
    const dugme = within(await satir(1)).getByRole('button', { name: /Bağlamayı onayla/ });
    dugme.focus();
    fireEvent.click(dugme);
    await screen.findByText(/ORN-UE-1 OP 10: Bağlama, Sıfır onaylandı/);
    expect(yazmalar()).toEqual((['ayna', 'sifir-noktasi'] as const).map((m) => ({ madde: m, kalemler: [{ emirId: 1, isEmriId: 11, islem: 'onayla', gerekce: null, sistemHali: 'eksik' }] })));
    expect(await screen.findByRole('link', { name: 'ORN-UE-1 OP 10: Terminale gönder' })).toBeTruthy();
    expect(okumalar()).toBe(2);
    // Düğme listeden kalkınca odak işin emir numarasındadır.
    expect(document.activeElement?.getAttribute('data-ih-emir')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    await screen.findByText(/son yazım geri alındı/);
    expect(yazmalar().slice(2).map((g) => [g.madde, g.kalemler[0]?.isEmriId, g.kalemler[0]?.islem])).toEqual([['ayna', 11, 'kaldir'], ['sifir-noktasi', 11, 'kaldir']]);
    expect(within(await satir(1)).getByRole('button', { name: /Bağlamayı onayla/ })).toBeTruthy();
  });

  it('başka biri araya yazdıysa neden yazılır ve liste yeniden okunur; ağ hatasında da', async () => {
    const eski = (g: HazirlikTopluGovdesi) => json(200, { kalemler: g.kalemler.map((k) => ({ emirId: k.emirId, isEmriId: k.isEmriId, sonuc: 'eski', neden: 'Bu sırada durum değişti.' })) });
    const { okumalar } = kur({ yaz: eski });
    fireEvent.click(within(await satir(1)).getByRole('button', { name: /Bağlamayı onayla/ }));
    expect((await screen.findByText(/ORN-UE-1 OP 10: yazılmadı/)).textContent).toContain('Bağlama: Bu sırada durum değişti.');
    await waitFor(() => { expect(okumalar()).toBe(2); });
    expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull();
    cleanup();
    const ikinci = kur({ yaz: () => json(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' }) });
    fireEvent.click(within(await satir(1)).getByRole('button', { name: /Bağlamayı onayla/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('yetkiniz yok');
    await waitFor(() => { expect(ikinci.okumalar()).toBe(2); });
  });

  it('5363: bütün maddeleri kapalı işte satır ve pencere gönderilmediğini söyler, düğmesi işi açar; kapalı madde elle değişmez; gönderince hazırdır', async () => {
    const kapali = (terminal: 'gonderildi' | 'gonderilmedi') => () => [emir(1, [adim(11, 10, 'CNC torna', [madde('malzeme', 'gerekmez'), madde('yayin', 'gerekmez')], { terminal })])];
    kur({ emirler: kapali('gonderilmedi') });
    expect(within(await satir(1)).getByRole('link', { name: /Terminale gönder/ }).getAttribute('href')).toBe('/arkon/hazirlik?gonder=11');
    fireEvent.click(within(await satir(1)).getByRole('button', { name: 'ORN-UE-1' }));
    const p = await screen.findByRole('dialog', { name: 'ORN-UE-1 OP 10 CNC torna' });
    expect(within(p).getByRole('region', { name: 'Terminal' }).querySelector('li')?.textContent).toContain('Terminale gönderilmedi');
    expect(within(p).getAllByRole('link', { name: /Terminale gönder/ }).length).toBeGreaterThan(0);
    const elle = within(p).queryByRole('button', { name: 'Elle değiştir' });
    if (elle !== null) fireEvent.click(elle);
    expect(within(p).queryByRole('button', { name: /Hazır say|Hazır değil yap/ })).toBeNull();
    cleanup();
    kur({ islemler: ['sayfa.adim-durumu', 'arkon.amir'], yazabilir: false, emirler: kapali('gonderilmedi') });
    expect((await satir(1)).querySelector('.tc-ih-eylem')?.textContent).toBe('Hazırlık sorumlusu gönderir');
    cleanup();
    kur({ emirler: kapali('gonderildi') });
    expect((await satir(1)).querySelector('.tc-ih-eylem')?.textContent).toBe('Başlamaya hazır');
    cleanup();
    const kapaliAdim = (no: number, terminal: 'gonderildi' | 'gonderilmedi') => adim(10 + no, no * 10, 'CNC torna', [madde('yayin', 'gerekmez')], { terminal });
    kur({ emirler: () => [emir(1, [kapaliAdim(1, 'gonderildi'), kapaliAdim(2, 'gonderilmedi'), kapaliAdim(3, 'gonderildi')])] });
    fireEvent.click(within(await satir(1)).getByRole('button', { name: 'ORN-UE-1' }));
    const oteki = within(await screen.findByRole('dialog', { name: 'ORN-UE-1 OP 10 CNC torna' })).getByRole('region', { name: 'Emrin öteki adımları' });
    expect([...oteki.querySelectorAll('small')].map((x) => x.textContent)).toEqual(['Gönderilmedi', 'Eksiği yok']);
    cleanup();
    kur({ emirler: kapali('gonderildi') });
    fireEvent.click(within(await satir(1)).getByRole('button', { name: 'ORN-UE-1' }));
    expect(await screen.findByRole('dialog', { name: 'ORN-UE-1 OP 10 CNC torna' })).toBeTruthy();
  });

  it('yetkisiz okuyucuda düğme yoktur, kimin yapacağı yazar; stok sayfası olmayan rolde stok isteği gitmez', async () => {
    const { istekler } = kur({ islemler: ['sayfa.adim-durumu'], yazabilir: false });
    expect((await satir(1)).querySelector('.tc-ih-eylem')?.textContent).toBe('Onay bekliyor');
    expect((await satir(2)).querySelector('.tc-ih-eylem')?.textContent).toBe('Depo hazırlar');
    expect((await satir(3)).querySelector('.tc-ih-eylem')?.textContent).toBe('Planlamada kaynak bekliyor');
    fireEvent.click(await satir(1));
    const pencere = within(await screen.findByRole('dialog'));
    expect(pencere.queryByRole('button', { name: 'Elle değiştir' })).toBeNull();
    // Pencerenin madde satırları: elle onaylanan iki maddede (ayna, sıfır noktası) düğme yerine durum yazar.
    expect(pencere.queryByRole('button', { name: /[Oo]nayla/ })).toBeNull();
    expect([...pencere.getByRole('region', { name: 'Takım ve bağlama' }).querySelectorAll('li')].map((l) => l.querySelector('.tc-ih-bekle')?.textContent)).toEqual(['Onay bekliyor', 'Onay bekliyor']);
    expect(istekler.some((i) => i.yol.startsWith('/stok'))).toBe(false);
  });

  it('kutular satırlardan sayar; basınca süzer, ikinci basışta kaldırır, sayılar süzmeyle değişmez', async () => {
    kur();
    await tablo();
    const sayilar = () => within(screen.getByRole('group', { name: 'Duruma göre süz' })).getAllByRole('button').map((b) => b.textContent);
    const ILK = ['1Malzeme eksik', '1Program eksik', '1Bağlama eksik', '0Kalite eksik', '1Gönderilmeye hazır', '0Başlamaya hazır'];
    expect(sayilar()).toEqual(ILK);
    fireEvent.click(kutu(/Gönderilmeye hazır/));
    expect([...(await tablo()).querySelectorAll('.tc-ih-no')].map((h) => h.textContent)).toEqual(['ORN-UE-3']);
    expect(sayilar()).toEqual(ILK);
    fireEvent.click(kutu(/Gönderilmeye hazır/));
    expect((await tablo()).querySelectorAll('.tc-ih-no')).toHaveLength(3);
    fireEvent.click(kutu(/Kalite eksik/));
    expect(await screen.findByText('Süzgece uyan iş yok.')).toBeTruthy();
  });

  it('arama ve makine süzer, kutular süzülene göre sayar', async () => {
    kur();
    await tablo();
    fireEvent.change(screen.getByRole('combobox', { name: 'Makine' }), { target: { value: 'ORN-CNC-02' } });
    expect([...(await tablo()).querySelectorAll('.tc-ih-no')].map((h) => h.textContent)).toEqual(['ORN-UE-2']);
    expect(kutu(/Bağlama eksik/).textContent).toBe('0Bağlama eksik');
    fireEvent.change(screen.getByRole('combobox', { name: 'Makine' }), { target: { value: '' } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: 'çapak' } });
    expect([...(await tablo()).querySelectorAll('.tc-ih-no')].map((h) => h.textContent)).toEqual(['ORN-UE-3']);
  });

  it('elle değiştir: uyaran madde hemen, durduran madde gerekçeyle yazılır; hazır madde "hazır değil" yapılabilir', async () => {
    const { yazmalar } = kur();
    fireEvent.click(await satir(2));
    const p = await screen.findByRole('dialog');
    fireEvent.click(within(p).getByRole('button', { name: 'Elle değiştir' }));
    fireEvent.click(within(p).getByRole('button', { name: 'NC program: Hazır say' }));
    const kaydet = within(p).getByRole('button', { name: 'Hazır say' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    expect(yazmalar()).toEqual([]);
    fireEvent.change(within(p).getByRole('textbox', { name: /Gerekçe/ }), { target: { value: 'Program elde denendi' } });
    fireEvent.click(kaydet);
    await waitFor(() => { expect(yazmalar()).toEqual([{ madde: 'cnc', kalemler: [{ emirId: 2, isEmriId: 21, islem: 'onayla', gerekce: 'Program elde denendi', sistemHali: 'eksik' }] }]); });
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    cleanup();
    const hazir = kur();
    fireEvent.click(await satir(1));
    const q = await screen.findByRole('dialog');
    fireEvent.click(within(q).getByRole('button', { name: 'Elle değiştir' }));
    fireEvent.click(within(q).getByRole('button', { name: 'Malzeme (girdi stoğu): Hazır değil yap' }));
    await waitFor(() => { expect(hazir.yazmalar().map((g) => [g.madde, g.kalemler[0]?.islem, g.kalemler[0]?.isEmriId])).toEqual([['malzeme', 'eksik', 11]]); });
  });

  it('iş yoksa söylenir; okunamazsa hata ve Yeniden dene', async () => {
    kur({ emirler: () => [] });
    expect(await screen.findByText('Hazırlanacak iş yok.')).toBeTruthy();
    cleanup();
    let hatali = true;
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, ...YAZAR] }, {
      'GET /adimli-emirler/adim-matrisi': () => (hatali ? json(500, { kod: 'HATA', mesaj: 'Sunucu hatası.' }) : json(200, { yazabilir: true, emirler: veri() })),
    });
    ac([{ yol: ADRES, ekran: HazirlikSayfasi }], ADRES);
    const dene = await screen.findByRole('button', { name: 'Yeniden dene' });
    hatali = false;
    fireEvent.click(dene);
    expect(await tablo()).toBeTruthy();
  });

  it('telefonda iş başına kart: açık konular, yapılacak düğmesi; karta dokununca iş açılır', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 767px'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    kur();
    const kart = await screen.findByRole('article', { name: 'ORN-UE-2 OP 10' });
    expect(screen.queryByRole('table')).toBeNull();
    expect([...kart.querySelectorAll('.tc-ih-eksikler li')].map((l) => l.textContent)).toEqual(['Malzeme: Eksik', 'Program: NC yok']);
    expect(within(kart).getByRole('link', { name: "ORN-UE-2 OP 10: Malzeme hazırla" })).toBeTruthy();
    fireEvent.click(within(kart).getAllByRole('button')[0]!);
    expect(await screen.findByRole('dialog', { name: 'ORN-UE-2 OP 10 CNC freze' })).toBeTruthy();
  });
});
