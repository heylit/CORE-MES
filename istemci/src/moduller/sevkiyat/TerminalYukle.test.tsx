import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { Is, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { fazlaSevkSorusu, GUN_PLANI } from './test-verisi.ts';
import { CikisOnayi, DurakBitir, DurakKalemleri, useYukDuraklari, useYukleSayisi, type YukDuragi } from './disari.ts';
import { kodaUyanKalemler } from './TerminalYukle.tsx';
import { durakIrsaliyeleri, type Durak } from './duraklar.ts';

// 3389 a: depo terminalinde yükleme. Değerler uydurmadır; uçlar Sevkiyat sayfasının Yükle adımıyla aynıdır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const DEPOCU: Kullanici = { id: 5, ad: 'ORN Depocu', islemler: ['stok.cikis', 'sevkiyat.is-yaz'] };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const kalem = (k: Partial<TumIsSatiri>): TumIsSatiri => ({
  anahtar: 'kalem:31', kalemId: 31, kaynak: 'urun', yon: 'gidis', asama: 'depoda', hazirTarihi: null, istenenTarih: null, uretimEmriId: 7, emirNo: 'ORN-UE-1',
  isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: null, malzemeNo: null, malzemeAd: 'ORN mamul', adet: '25.0000', firmaId: null, firmaAd: null,
  noktaId: null, tasima: 'biz', elleTuru: null, aciklama: null, is: { id: 1, tarih: GUN_PLANI.tarih, durum: 'planlandi', tetiklendi: '2026-10-08T08:00:00+03:00' },
  depo: null, erken: null, sonYazan: null, bagliAnahtar: null, ...k,
}) as TumIsSatiri;

function kur(k: { kullanici?: Kullanici; onayli?: boolean; cikis?: () => Promise<Response>; numara?: () => Response; satirlar?: TumIsSatiri[] } = {}) {
  const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    istekler.push({ yontem: ayar?.method ?? 'GET', yol, govde: ayar?.body ? JSON.parse(String(ayar.body)) : undefined });
    if (yol === '/oturum') return json(200, { kullanici: k.kullanici ?? DEPOCU });
    if (yol.startsWith('/sevkiyat/planlar/')) return json(200, { ...GUN_PLANI, onaylandi: k.onayli === false ? null : '2026-10-08T07:00:00+03:00' });
    if (yol.startsWith('/sevkiyat/tum-isler')) return json(200, { satirlar: k.satirlar ?? [kalem({})] });
    if (yol === '/stok/depo-sevk/31/cikis') return k.cikis ? k.cikis() : json(200, { uyarilar: [] });
    if (yol === '/sevkiyat/isler/belge-no') return k.numara ? k.numara() : json(200, { isler: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}
const sar = (oge: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{oge}</QueryClientProvider>);
function Sayi() { const n = useYukleSayisi(); return <output aria-label="sayı">{n === null ? 'yok' : String(n)}</output>; }

function Duraklar() {
  const v = useYukDuraklari();
  return <output aria-label="duraklar">{v.plansiz ?? (v.duraklar ?? []).map((d) => `${d.arac} ${String(d.sira)} ${d.baslik} ${String(d.cikan)}/${String(d.toplam)}${d.bitti ? ' bitti' : ''}${d.irsaliyeler.length > 0 ? ` irsaliye ${String(d.irsaliyeler.filter((i) => i.eksik).length)}/${String(d.irsaliyeler.length)}` : ''}`).join(' | ')}</output>;
}
// Bir durağın işleri ve kalemleri; irsaliye grupları ekrandakiyle aynı kuraldan çıkar.
function durakKur(isler: Partial<Is>[], kalemler: TumIsSatiri[], ek: Partial<YukDuragi> = {}): YukDuragi {
  const d: Durak = { anahtar: '3', alis: false, noktaId: 2, siralar: isler.map((_, i) => i), isler: isler.map((i) => ({ ...GUN_PLANI.isler[0], belgeNo: null, ...i }) as Is) };
  const isKalemleri = new Map(kalemler.map((k) => [k.is!.id, [k]]));
  const bekleyen = kalemler.filter((k) => k.asama === 'depoda');
  return {
    durak: d, arac: 'Kamyonet 1', sira: 1, durakSayisi: 3, baslik: 'Örnek Müşteri A', kalemler, isKalemleri, bekleyen, toplam: kalemler.length, cikan: kalemler.length - bekleyen.length,
    irsaliyeler: durakIrsaliyeleri(d, isKalemleri), kalan: [], bitti: false, liste: null, ...ek,
  };
}
const satis = (id: number, k: Partial<TumIsSatiri> = {}): TumIsSatiri =>
  kalem({ anahtar: `kalem:${String(30 + id)}`, kalemId: 30 + id, kaynak: 'siparis', emirNo: null, uretimEmriId: null, siparisNo: 'ORN-SIP-1', malzemeNo: 8, birim: 'adet', firmaId: 1, firmaAd: 'ORN Müşteri', asama: 'tamamlandi', is: { id, tarih: GUN_PLANI.tarih, durum: 'yolda', tetiklendi: '2026-10-08T08:00:00+03:00' }, ...k });
const DURAK = durakKur([{ id: 3 }], []);
const bitir = (durak: YukDuragi, bitti: (m: string) => void = () => undefined) => sar(<DurakBitir durak={durak} eksik={0} irsaliyeYazar vazgec={() => undefined} bitti={bitti} />);
const yazVeBitir = () => fireEvent.click(screen.getByRole('button', { name: /İrsaliyeyi yaz, bitir/ }));
const gonderilen = (istekler: { yol: string; govde: unknown }[]) => istekler.filter((i) => i.yol === '/sevkiyat/isler/belge-no').map((i) => (i.govde as { isler: { id: number; belgeNo: string }[] }).isler.map((x) => [x.id, x.belgeNo]));

describe('terminalde yükleme (3389 a)', () => {
  it('kod yalnız durağın çıkış bekleyen kalemiyle eşlenir', () => {
    expect(kodaUyanKalemler([kalem({})], ' orn-ue-1 ').map((k) => k.kalemId)).toEqual([31]);
    expect([kodaUyanKalemler([kalem({})], 'ORN-UE-2'), kodaUyanKalemler([kalem({})], '')]).toEqual([[], []]);
  });

  it('duraklar aracın sırasıyla; alış durakları biter, aktarmanın irsaliyesi bırakıştadır; aynı adrese art arda iki iş tek duraktır', async () => {
    kur();
    sar(<Duraklar />);
    await waitFor(() => expect(screen.getByLabelText('duraklar').textContent).not.toBe(''));
    expect(screen.getByLabelText('duraklar').textContent!.split(' | ')).toEqual([
      'Kamyonet 1 1 Örnek Fason B → Örnek Müşteri A 0/0 bitti', 'Kamyonet 1 2 Örnek Tedarikçi C 0/0 bitti', 'Kamyonet 1 3 Örnek Müşteri A 0/1 irsaliye 1/2',
    ]);
  });

  it('K16: yalnız evrak ya da araç işi olan durakta yüklenecek kalem 0 sayılır; aynı duraktaki mal yine sayılır', async () => {
    const evrak = kalem({ kaynak: 'elle', elleTuru: 'evrak', asama: 'planlandi', uretimEmriId: null, emirNo: null, aciklama: 'ORN sözleşme' });
    kur({ satirlar: [evrak, kalem({ anahtar: 'kalem:32', kalemId: 32, kaynak: 'elle', elleTuru: 'arac', asama: 'planlandi', uretimEmriId: null, emirNo: null })] });
    sar(<Duraklar />);
    await waitFor(() => expect(screen.getByLabelText('duraklar').textContent).toContain('Kamyonet 1 3 Örnek Müşteri A 0/0'));
    cleanup();
    kur({ satirlar: [evrak, kalem({})] });
    sar(<Duraklar />);
    await waitFor(() => expect(screen.getByLabelText('duraklar').textContent).toContain('Kamyonet 1 3 Örnek Müşteri A 0/1'));
  });

  it('onaylı araç yokken iş yoktur, neden söylenir', async () => {
    kur({ onayli: false });
    sar(<Duraklar />);
    expect(await screen.findByText(/Onaylı araç yok/)).toBeTruthy();
  });

  it('çıkış onayla yazılır; çift dokunuş tek çıkıştır', async () => {
    let yanit: (r: Response) => void = () => {};
    const istekler = kur({ cikis: () => new Promise((r) => { yanit = r; }) });
    const yazildi = vi.fn();
    sar(<CikisOnayi kalem={kalem({})} vazgec={() => undefined} yazildi={yazildi} />);
    expect(screen.getByRole('group', { name: 'Çıkış onayı' }).textContent).toContain('ORN mamul çıkışı yazılsın mı?Kalemde 25 adet');
    const yaz = screen.getByRole('button', { name: /Çıkışı yaz/ });
    fireEvent.click(yaz);
    fireEvent.click(yaz);
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/stok/depo-sevk/31/cikis']));
    yanit(json(200, { uyarilar: [] }));
    await waitFor(() => expect(yazildi).toHaveBeenCalledWith('ORN mamul çıkış yazıldı.'));
  });

  it('4935: sipariş kaleminde miktar dolu gelir, tuşla azaltılır; kalan söylenir, yalnız azaltılan miktar gönderilir', async () => {
    const istekler = kur();
    const yazildi = vi.fn();
    sar(<CikisOnayi kalem={kalem({ kaynak: 'siparis', adet: '10.0000', birim: 'adet', emirNo: null })} vazgec={() => undefined} yazildi={yazildi} />);
    const alan = screen.getByLabelText<HTMLInputElement>('Çıkacak miktar');
    expect(alan.value).toBe('10');
    expect(screen.queryByRole('status')).toBeNull();
    // Rakam tuşları ekranda; cihazın klavyesi açılmaz. Adette virgül tuşu yoktur.
    expect(alan.inputMode).toBe('none');
    fireEvent.focus(alan);
    expect(within(screen.getByRole('group', { name: 'Rakamlar' })).queryByRole('button', { name: ',' })).toBeNull();
    const tus = (ad: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Rakamlar' })).getByRole('button', { name: ad }));
    tus('1'); tus('4');
    expect([alan.value, screen.getByRole('alert').textContent, screen.getByRole('button', { name: /Çıkışı yaz/ }).hasAttribute('disabled')]).toEqual(['14', '1 ile 10 arasında tam sayı yazın.', true]);
    fireEvent.keyDown(alan, { key: 'Enter' });
    tus('Sil'); tus('Sil'); tus('4');
    expect(screen.getByRole('status').textContent).toBe('Kalan 6 adet bu araca yüklenmez; yeniden sevk talebi olur.');
    fireEvent.click(screen.getByRole('button', { name: /Çıkışı yaz/ }));
    await waitFor(() => expect(yazildi).toHaveBeenCalledWith('ORN mamul çıkış yazıldı. 4 adet çıktı, 6 adet kaldı.'));
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toEqual([{ adet: 4 }]);
  });
  it('4935: kg kaleminde virgüllü miktar yazılır; elle kalemde miktar alanı yoktur', async () => {
    const istekler = kur();
    const yazildi = vi.fn();
    const { unmount } = sar(<CikisOnayi kalem={kalem({ kaynak: 'siparis', adet: '100.0000', birim: 'kg' })} vazgec={() => undefined} yazildi={yazildi} />);
    fireEvent.focus(screen.getByLabelText('Çıkacak miktar (kg)'));
    expect(within(screen.getByRole('group', { name: 'Rakamlar' })).getByRole('button', { name: ',' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Çıkacak miktar (kg)'), { target: { value: '33,333' } });
    fireEvent.click(screen.getByRole('button', { name: /Çıkışı yaz/ }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toEqual([{ adet: 33.333 }]));
    unmount();
    sar(<CikisOnayi kalem={kalem({ kaynak: 'elle' })} vazgec={() => undefined} yazildi={yazildi} />);
    expect(screen.queryByLabelText(/Çıkacak miktar/)).toBeNull();
  });

  it('4819: çıkan adet siparişi aşarsa önce sorulur; vazgeçilince çıkış yazılmış sayılmaz ve yeniden denenebilir, onaylanınca yazılır', async () => {
    let n = 0;
    const istekler = kur({ cikis: () => Promise.resolve((n += 1) < 3 ? json(409, fazlaSevkSorusu({})) : json(200, { uyarilar: [] })) });
    const yazildi = vi.fn();
    sar(<CikisOnayi kalem={kalem({})} vazgec={() => undefined} yazildi={yazildi} />);
    const yaz = screen.getByRole('button', { name: /Çıkışı yaz/ });
    fireEvent.click(yaz);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(yaz.hasAttribute('disabled')).toBe(false));
    expect([yazildi.mock.calls.length, screen.queryByRole('alert')]).toEqual([0, null]);
    fireEvent.click(yaz);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Yine de sevk et' }));
    await waitFor(() => expect(yazildi).toHaveBeenCalledWith('ORN mamul çıkış yazıldı.'));
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toEqual([{ adet: 25 }, { adet: 25 }, { adet: 25, fazlaOnayi: [{ satirId: 31, takvimId: null, fazla: 3 }] }]);
  });

  it('Bitir: irsaliye no ekran klavyesiyle girilir, işin sürümüyle yazılır, sonra durak biter', async () => {
    const istekler = kur();
    const bitti = vi.fn();
    sar(<DurakBitir durak={DURAK} eksik={0} irsaliyeYazar vazgec={() => undefined} bitti={bitti} />);
    fireEvent.click(screen.getByRole('button', { name: /İrsaliyeyi yaz, bitir/ }));
    expect(screen.getByRole('alert').textContent).toContain('İrsaliye no girin.');
    for (const t of ['Q', '-', '1', '/', 'X']) fireEvent.click(within(screen.getByRole('group', { name: 'Klavye' })).getByRole('button', { name: t }));
    fireEvent.click(screen.getByRole('button', { name: 'Sil' }));
    fireEvent.click(screen.getByRole('button', { name: /İrsaliyeyi yaz, bitir/ }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/sevkiyat/isler/belge-no')?.govde).toEqual({ isler: [{ id: 3, belgeNo: 'Q-1/', surum: 1 }] }));
    await waitFor(() => expect(bitti).toHaveBeenCalledWith('İrsaliye no yazıldı; 1. durak yüklendi.'));
  });

  it('4935: aynı firmanın iki kalemi tek numarayla biter; istenirse her birine ayrı numara yazılır, boş kalan söylenir', async () => {
    const istekler = kur();
    const bitti = vi.fn();
    const durak = durakKur([{ id: 1 }, { id: 3 }], [satis(1, { adet: '4.0000' }), satis(3, { adet: '6.0000' })]);
    const { unmount } = bitir(durak, bitti);
    expect(screen.getByLabelText('İrsaliye no').closest('label')!.textContent).toContain('2 kaleme');
    for (const t of ['A', '1']) fireEvent.click(within(screen.getByRole('group', { name: 'Klavye' })).getByRole('button', { name: t }));
    yazVeBitir();
    await waitFor(() => expect(bitti).toHaveBeenCalledWith('İrsaliye no yazıldı; 1. durak yüklendi.'));
    expect(gonderilen(istekler)).toEqual([[[1, 'A1'], [3, 'A1']]]);
    unmount();
    bitir(durak, bitti);
    fireEvent.click(screen.getByRole('button', { name: 'Kalemlere ayrı numara yaz' }));
    const [ilk, ikinci] = screen.getAllByLabelText<HTMLInputElement>(/^İrsaliye no: ORN mamul/);
    fireEvent.change(ilk!, { target: { value: 'A2' } });
    yazVeBitir();
    expect(screen.getByRole('alert').textContent).toBe('İrsaliye no girin: ORN mamul · 6 adet · ORN-SIP-1.');
    // Ekran klavyesi dokunulan alana yazar.
    fireEvent.focus(ikinci!);
    for (const t of ['A', '3']) fireEvent.click(within(screen.getByRole('group', { name: 'Klavye' })).getByRole('button', { name: t }));
    expect([ilk!.value, ikinci!.value]).toEqual(['A2', 'A3']);
    yazVeBitir();
    await waitFor(() => expect(gonderilen(istekler).at(-1)).toEqual([[1, 'A2'], [3, 'A3']]));
  });

  it('4935: kargo noktasında iki firma, fason ve elle iş ayrı alandır; adlarıyla sorulur', () => {
    kur();
    bitir(durakKur([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4, aciklama: 'ORN numune' }], [satis(1), satis(2, { firmaId: 2, firmaAd: 'ORN Öteki' }), satis(3, { kaynak: 'fason' })]));
    expect(screen.getAllByRole('textbox').map((x) => x.getAttribute('aria-label'))).toEqual([
      'İrsaliye no: ORN Müşteri · satış', 'İrsaliye no: ORN Öteki', 'İrsaliye no: ORN Müşteri · fason', 'İrsaliye no: ORN numune',
    ]);
    expect(screen.queryByRole('button', { name: 'Kalemlere ayrı numara yaz' })).toBeNull();
  });

  it('4935: biri yazılmışsa öteki kaleme aynı numara önerilir ve yalnız ona yazılır; sunucunun reddi pencerede kalır', async () => {
    const istekler = kur({ numara: () => json(409, { kod: 'CAKISMA', mesaj: 'Bu sırada değişti; hiçbir numara yazılmadı.' }) });
    const bitti = vi.fn();
    bitir(durakKur([{ id: 1, belgeNo: 'A1' }, { id: 3 }], [satis(1), satis(3)]), bitti);
    expect(screen.getByLabelText<HTMLInputElement>('İrsaliye no').value).toBe('A1');
    yazVeBitir();
    expect((await screen.findByRole('alert')).textContent).toContain('hiçbir numara yazılmadı');
    expect([gonderilen(istekler), bitti.mock.calls.length]).toEqual([[[[3, 'A1']]], 0]);
  });

  it('4935: önceki seferden kalan numara önerilmez, günüyle söylenir; istenirse tek dokunuşla kullanılır', async () => {
    const istekler = kur();
    bitir(durakKur([{ id: 1, belgeNo: 'A1', yapilamadiSayisi: 1, sonYapilamadiTarihi: '2026-10-07' }, { id: 3 }], [satis(1), satis(3, { siparisNo: 'ORN-SIP-2' })]));
    expect(screen.getByLabelText<HTMLInputElement>('İrsaliye no').value).toBe('');
    expect(screen.getByText(/Önceki seferden \(.*2026\) kalan numara: A1 \(ORN mamul · 25 adet · ORN-SIP-1\)/)).toBeTruthy();
    expect(screen.getByText('ORN mamul · 25 adet · ORN-SIP-2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Aynı numarayı kullan' }));
    yazVeBitir();
    await waitFor(() => expect(gonderilen(istekler)).toEqual([[[3, 'A1']]]));
  });

  it('4935: eksik numara yalnız sonucu girilmiş işteyse yazılmaz, nedeni söylenir', () => {
    kur();
    bitir(durakKur([{ id: 1, durum: 'tamamlandi' }], [satis(1)]));
    expect(screen.getByRole('alert').textContent).toContain('sonucu geri alın');
    expect(screen.getByRole('button', { name: /bitir/ }).hasAttribute('disabled')).toBe(true);
  });

  it('4935: kısmi çıkışın bu araçta olmayan kalanı bitirirken yazılır; başka malzemenin bekleyeni yazılmaz', async () => {
    const isSiz = (malzemeNo: number, adet: string) => satis(9, { anahtar: `siparis:${String(malzemeNo)}`, kalemId: null, asama: 'yolda', malzemeNo, adet, is: null });
    kur({ satirlar: [satis(1, { adet: '4.0000' }), isSiz(8, '6.0000'), isSiz(9, '7.0000')] });
    function Bitir() {
      const d = (useYukDuraklari().duraklar ?? []).at(-1);
      return d ? <DurakBitir durak={d} eksik={0} irsaliyeYazar vazgec={() => undefined} bitti={() => undefined} /> : null;
    }
    sar(<Bitir />);
    expect((await screen.findByText('Bu araçta değil')).nextSibling!.textContent).toBe('6 adet ORN mamul · ORN-SIP-1 (kalan)');
    cleanup();
    // Çıkışı daha yazılmamış kalemin bekleyeni kısmi çıkıştan kalan değildir.
    kur({ satirlar: [satis(1, { adet: '4.0000', asama: 'depoda' }), isSiz(8, '6.0000')] });
    sar(<Bitir />);
    expect(await screen.findByRole('button', { name: /bitir/i })).toBeTruthy();
    expect(screen.queryByText('Bu araçta değil')).toBeNull();
  });

  it('4935: okutulan kod iki kaleme uyarsa hangisi olduğu miktarıyla sorulur; tek uyanda doğrudan açılır', () => {
    kur();
    const cikisAc = vi.fn(), bildir = vi.fn();
    const okut = (kod: string) => { const a = screen.getByLabelText('Okutulan kod'); fireEvent.change(a, { target: { value: kod } }); fireEvent.submit(a); };
    sar(<DurakKalemleri durak={durakKur([{ id: 1 }, { id: 3 }], [satis(1, { asama: 'depoda', adet: '4.0000' }), satis(3, { asama: 'depoda', adet: '6.0000', siparisNo: 'ORN-SIP-2' })])} cikisAc={cikisAc} bildir={bildir} />);
    okut('8');
    const secim = screen.getByRole('group', { name: 'Okutulan koda uyan kalemler' });
    expect([within(secim).getAllByRole('button').map((b) => b.textContent), cikisAc.mock.calls.length]).toEqual([['4 adet · ORN mamul · ORN-SIP-1', '6 adet · ORN mamul · ORN-SIP-2'], 0]);
    fireEvent.click(within(secim).getAllByRole('button')[1]!);
    expect(cikisAc.mock.calls.map(([k]) => (k as TumIsSatiri).kalemId)).toEqual([33]);
    expect(screen.queryByRole('group', { name: 'Okutulan koda uyan kalemler' })).toBeNull();
    okut('orn-sip-1');
    expect(cikisAc.mock.calls.map(([k]) => (k as TumIsSatiri).kalemId)).toEqual([33, 31]);
    okut('ORN-YOK');
    expect(bildir).toHaveBeenCalledWith('Bu durakta yok: ORN-YOK');
  });

  it('irsaliye yetkisi olmayan irsaliyeli durağı bitiremez', () => {
    kur();
    sar(<DurakBitir durak={DURAK} eksik={0} irsaliyeYazar={false} vazgec={() => undefined} bitti={() => undefined} />);
    expect(screen.getByRole('alert').textContent).toContain('yazma yetkisi');
    expect((screen.getByRole('button', { name: /İrsaliyeyi yaz, bitir/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('sekme sayısı yüklemesi bitmemiş duraktır, aynı aracın iki açık durağı iki sayılır; stok.cikis olmayana istek gitmez', async () => {
    kur();
    sar(<Sayi />);
    expect((await screen.findByText('1')).textContent).toBe('1');
    cleanup();
    kur({ satirlar: [kalem({}), kalem({ anahtar: 'kalem:32', kalemId: 32, is: { id: 2, tarih: GUN_PLANI.tarih, durum: 'planlandi', tetiklendi: '2026-10-08T08:00:00+03:00' } })] });
    sar(<><Sayi /><Duraklar /></>);
    expect((await screen.findByText('2')).textContent).toBe('2');
    expect(screen.getByLabelText('duraklar').textContent!.split(' | ').filter((d) => !d.endsWith('bitti')).every((d) => d.startsWith('Kamyonet 1 '))).toBe(true);
    cleanup();
    const istekler = kur({ kullanici: { id: 6, ad: 'ORN', islemler: ['stok.giris'] } });
    sar(<Sayi />);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/oturum')).toBe(true));
    expect(screen.getByLabelText('sayı').textContent).toBe('yok');
    expect(istekler.some((i) => i.yol.startsWith('/sevkiyat/'))).toBe(false);
  });
});
