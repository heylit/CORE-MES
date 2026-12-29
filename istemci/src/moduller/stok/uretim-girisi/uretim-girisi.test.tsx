import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { UretimGirisiCevabi, UretimGirisiEmri, UretimGirisiKayitlariCevabi, UretimGirisiKontrolCevabi, UretimGirisiOperasyonu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { OKUYUCU, acEkran, json, sunucuKur } from '../test-ortak.tsx';
import { UretimGirisi } from './UretimGirisi.tsx';

// 4770 D1: Üretim girişi tablosu. Veriler uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const op = (x: Partial<UretimGirisiOperasyonu> & { opNo: number }): UretimGirisiOperasyonu => ({
  isEmriId: x.opNo, ad: `ORN adım ${String(x.opNo)}`, yer: 'ORN Freze', makine: 'ORN Tezgâh', fason: false, smartes: false, kilit: null, donenKilidi: null, hasarliKilidi: null, durum: 'calisiyor',
  gelen: 100, giden: null, saglam: null, hurda: null, ayrilan: null, kalan: 100, sorun: null, acikTelafi: null, denetlenmedi: null, katilacak: null, bitirilmedi: false, ...x,
});
const emir = (x: Partial<UretimGirisiEmri> & { emirId: number }): UretimGirisiEmri => ({
  emirNo: `ORN-UE-${String(x.emirId)}`, parca: 'ORN Flanş', adet: 100, smartes: false, kapanista: false, biten: null, sorunSayisi: 0, operasyonlar: [], ...x,
});
const SORUNLU = emir({
  emirId: 1, sorunSayisi: 1, biten: 50, operasyonlar: [
    op({ opNo: 10, saglam: 10, hurda: 1, ayrilan: 2, kalan: 87, sorun: { tur: 'eksik-girilmis', metin: 'OP 20 için buradan 50 sağlam çıkmış olmalı, burada 10 sağlam; 40 adet eksik', ayrinti: null, bilgi: false, oneri: null } }),
    op({ opNo: 20, fason: true, yer: 'ORN Fasoncu', makine: null, gelen: 10, giden: 50, saglam: 30, hurda: 0, kalan: -40 }),
    op({ opNo: 30, gelen: null, kalan: null, denetlenmedi: 'öncekini beklemeyen operasyon', smartes: true }),
  ],
});
const cevap = (satirlar: UretimGirisiEmri[], ek: Partial<UretimGirisiCevabi> = {}): UretimGirisiCevabi => ({
  satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50, sayilar: { sorunlu: 1, kalan: 4, fason: 2, smartes: 3, hepsi: 9 }, sorun: 1, denetlenmeyen: 0, ...ek,
} as UretimGirisiCevabi);
const UC = 'GET /stok/uretim-girisi-tablosu';
const satir = async (metin: string) => (await screen.findByText(metin)).closest('tr')!;
const hucre = (tr: Element, ad: string) => tr.querySelector(`td[data-sutun="${ad}"]`)?.textContent ?? '';

describe('4770 Üretim girişi ekranı', () => {
  it('Tümü ile açılır; ilk emrin operasyonları, sayıları ve sorunu yazar; değeri olmayan hücre çizgidir', async () => {
    const istekler = sunucuKur(OKUYUCU, { [UC]: () => json(200, cevap([SORUNLU])) });
    acEkran(<UretimGirisi ara="" />);
    const ana = await satir('ORN-UE-1');
    expect(istekler.find((i) => i.yol.startsWith('/stok/uretim-girisi-tablosu'))!.yol).toContain('suzgec=hepsi');
    expect(screen.getByRole('button', { name: 'Tümü (9)' }).getAttribute('aria-pressed')).toBe('true');
    expect([hucre(ana, 'durum'), hucre(ana, 'saglam')]).toEqual(['1 sorun', '50 / 100biten']);
    const op10 = await satir('OP 10 ORN adım 10');
    expect(['gelen', 'giden', 'saglam', 'hurda', 'kalan'].map((k) => hucre(op10, k))).toEqual(['100', '—', '10', '12 ayrılan', '87']);
    expect(hucre(op10, 'sorun')).toMatch(/^Eksik girilmiş\. OP 20 için .* 40 adet eksik$/);
    const op20 = await satir('OP 20 ORN adım 20');
    expect(within(op20).getByText('Fasonda')).toBeTruthy();
    expect(within(op20).getByText('ORN Fasoncu')).toBeTruthy();
    expect(hucre(op20, 'kalan')).toContain('20 firmada');
    const op30 = await satir('OP 30 ORN adım 30');
    expect(['gelen', 'saglam', 'hurda', 'kalan'].map((k) => hucre(op30, k))).toEqual(['—', '—', '—', '—']);
    expect(hucre(op30, 'sorun')).toBe('Denetlenmedi: öncekini beklemeyen operasyon');
    expect(within(op30).getByText('ORN Freze · ORN Tezgâh · SmartES')).toBeTruthy();
  });

  it('süzgeç ve arama sunucuya gider, sayfayı başa alır; sayılar çiplerde', async () => {
    const istekler = sunucuKur(OKUYUCU, { [UC]: () => json(200, cevap([SORUNLU], { toplam: 120 })) });
    acEkran(<UretimGirisi ara="" />);
    await satir('ORN-UE-1');
    const cipler = within(screen.getByRole('group', { name: 'Göster' }));
    expect(cipler.getAllByRole('button').map((b) => b.textContent)).toEqual(['Tümü (9)', 'Sorunlu (1)', 'Kalanı var (4)', 'Fason (2)', 'SmartES (3)']);
    const son = () => new URLSearchParams(istekler.filter((i) => i.yol.startsWith('/stok/uretim-girisi-tablosu')).at(-1)!.yol.split('?')[1]);
    fireEvent.click(screen.getByRole('button', { name: /[Ss]onraki/ }));
    await waitFor(() => { expect(son().get('sayfa')).toBe('2'); });
    fireEvent.click(cipler.getByRole('button', { name: /Fason/ }));
    await waitFor(() => { expect([son().get('suzgec'), son().get('sayfa')]).toEqual(['fason', '1']); });
    fireEvent.click(screen.getByRole('button', { name: /[Ss]onraki/ }));
    await waitFor(() => { expect(son().get('sayfa')).toBe('2'); });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Üretim girişinde ara' }), { target: { value: ' freze ' } });
    await waitFor(() => { expect([son().get('ara'), son().get('sayfa')]).toEqual(['freze', '1']); });
  });

  it('üst aramayla gelen metin tabloya yazılır', async () => {
    const istekler = sunucuKur(OKUYUCU, { [UC]: () => json(200, cevap([])) });
    acEkran(<UretimGirisi ara="ORN-UE-7" />);
    expect(await screen.findByText('Aramaya uyan emir yok.')).toBeTruthy();
    expect(istekler.some((i) => i.yol.includes('ara=ORN-UE-7'))).toBe(true);
  });

  it('sorun yoksa söyler, denetlenemeyenin sayısını yanında yazar; bilgi satırı sorun sayılmaz', async () => {
    const yollar = { [UC]: () => json(200, cevap([], { sorun: 0, denetlenmeyen: 3 })) };
    sunucuKur(OKUYUCU, yollar);
    acEkran(<UretimGirisi ara="" />);
    expect(await screen.findByText('Açık üretim emri yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Sorunlu/ }));
    expect(await screen.findByText('Eksik ya da çelişkili üretim yok; 3 operasyon denetlenemedi.')).toBeTruthy();
    cleanup();
    const bilgi = emir({ emirId: 2, operasyonlar: [op({ opNo: 10, durum: 'tamam', saglam: 80, kalan: 20, sorun: { tur: 'eksik-bitmis', metin: 'Hedefinden 20 adet eksik bitirilmiş', ayrinti: null, bilgi: true, oneri: null } })] });
    sunucuKur(OKUYUCU, { [UC]: () => json(200, cevap([bilgi, emir({ emirId: 3 })])) });
    acEkran(<UretimGirisi ara="" />);
    expect(hucre(await satir('ORN-UE-2'), 'durum')).toBe('Sorun yok');
    const bos = await satir('ORN-UE-3');
    expect([hucre(bos, 'durum'), hucre(bos, 'sorun')]).toEqual(['Denetlenmedi', 'Denetlenmedi: operasyon yok']);
  });

  it('hata: ileti ve Yeniden dene; tekrar denince tablo gelir', async () => {
    let bozuk = true;
    sunucuKur(OKUYUCU, { [UC]: () => (bozuk ? json(500, { kod: 'IC_HATA', mesaj: 'x' }) : json(200, cevap([SORUNLU]))) });
    acEkran(<UretimGirisi ara="" />);
    const dene = await screen.findByRole('button', { name: 'Yeniden dene' });
    bozuk = false;
    fireEvent.click(dene);
    expect(await satir('ORN-UE-1')).toBeTruthy();
  });

  it('T50, T58: SmartES sorunu yetkiliye bağlantıdır ve kayıt penceresini açmaz; yetkisizde düz yazı; nedenin tamamı ipucunda', async () => {
    const sorun = (tur: 'smartes-yazilamadi' | 'smartes-bekliyor' | 'smartes-gecmis') => ({ tur, metin: '30 adet · ORN neden', ayrinti: '30 adet · ORN neden. ORN yapılacak.', bilgi: false, oneri: null });
    const satirlar = [emir({ emirId: 5, sorunSayisi: 3, operasyonlar: [op({ opNo: 10, sorun: sorun('smartes-yazilamadi') }), op({ opNo: 20, sorun: sorun('smartes-bekliyor') }), op({ opNo: 30, sorun: sorun('smartes-gecmis') })] })];
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.smartes'] }, { [UC]: () => json(200, cevap(satirlar)) });
    acEkran(<UretimGirisi ara="" />);
    const b = await screen.findByRole('link', { name: 'SmartES’ten yazılamadı.' });
    expect(b.getAttribute('href')).toBe('/smartes/onay-bekleyenler?emir=5');
    expect(b.parentElement!.getAttribute('title')).toBe('30 adet · ORN neden. ORN yapılacak.');
    expect(screen.getAllByRole('link').map((x) => x.getAttribute('href'))).toEqual(['/smartes/onay-bekleyenler?emir=5', '/smartes/onay-bekleyenler']);
    fireEvent.keyDown(b, { key: 'Enter' });
    fireEvent.click(b);
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, { [UC]: () => json(200, cevap(satirlar)) });
    acEkran(<UretimGirisi ara="" />);
    expect(hucre(await satir('OP 10 ORN adım 10'), 'sorun')).toBe('SmartES’ten yazılamadı. 30 adet · ORN neden');
    expect(screen.queryAllByRole('link')).toEqual([]);
    cleanup();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)' || q === '(max-width: 1023px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    acEkran(<UretimGirisi ara="" />);
    expect(hucre(await satir('OP 10 ORN adım 10'), 'sorun'), 'telefonda nedenin tamamı').toBe('SmartES’ten yazılamadı. 30 adet · ORN neden. ORN yapılacak.');
  });

  it('operasyona basınca yalnız onun kayıtları açılır; kayıt yoksa söyler', async () => {
    const kayitlar: UretimGirisiKayitlariCevabi = { emirNo: 'ORN-UE-1', opNo: 10, ad: 'ORN adım 10', telafiler: [], kayitlar: [
      { anahtar: 's2', tur: 'saglam', adet: -2, duzeltme: true, kaynak: 'elle', kisi: 'ORN Kişi', zaman: '2026-12-02T08:00:00.000Z', firmaNotu: 'ORN not: firma sonradan seçildi' },
      { anahtar: 'h1', tur: 'hatali', adet: 1, duzeltme: false, kaynak: null, kisi: 'ORN Kişi', zaman: '2026-12-01T08:00:00.000Z', firmaNotu: null },
    ] };
    const istekler = sunucuKur(OKUYUCU, {
      [UC]: () => json(200, cevap([SORUNLU])), 'GET /stok/uretim-girisi-tablosu/10/kayitlar': () => json(200, kayitlar),
      'GET /stok/uretim-girisi-tablosu/20/kayitlar': () => json(200, { ...kayitlar, opNo: 20, kayitlar: [] }),
    });
    acEkran(<UretimGirisi ara="" />);
    fireEvent.click(await screen.findByText('OP 10 ORN adım 10'));
    const p = await screen.findByRole('dialog', { name: /ORN-UE-1 OP 10/ });
    expect(within(p).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['-2Sağlam (düzeltme)02.12 11:00 · Elle · ORN Kişi · ORN not: firma sonradan seçildi', '1Hatalı ayrıldı01.12 11:00 · ORN Kişi']);
    fireEvent.click(within(p).getByText('Kapat'));
    fireEvent.click(screen.getByText('OP 20 ORN adım 20'));
    expect(await screen.findByText('Bu operasyonda henüz kayıt yok.')).toBeTruthy();
    expect(istekler.every((i) => i.yontem === 'GET')).toBe(true);
  });
});

describe('4770 D2 doğru toplamı yazma', () => {
  const YAZAN = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.uretim-ekle' as const, 'terminal.uret' as const] };
  const KONTROL = 'POST /stok/uretim-girisi-tablosu/kontrol';
  const KAYDET = 'POST /stok/uretim-girisi-tablosu/kaydet';
  const SECENEKLER = { 'GET /adimli-emirler/elle-hareket/secenekler': () => json(200, { emirler: [], operatorler: [{ id: 7, ad: 'ORN Üreten' }], hurdaNedenleri: [{ id: 3, ad: 'ORN Ölçü dışı' }] }) };
  const IKI = emir({ emirId: 1, sorunSayisi: 1, operasyonlar: [
    op({ opNo: 10, saglam: 10, hurda: 0, kalan: 90, sorun: { tur: 'eksik-girilmis', metin: 'ORN eksik', ayrinti: null, bilgi: false, oneri: 50 } }),
    op({ opNo: 20, gelen: 10, kalan: 10 }), op({ opNo: 30, saglam: 4, hurda: 1, kilit: 'ORN kilit nedeni' }),
  ] });
  const sonuc = (ek: Partial<UretimGirisiKontrolCevabi> = {}): UretimGirisiKontrolCevabi => ({
    engeller: [], uyarilar: [], dusulen: [], yenidenAcilan: [], bekleyen: [], stok: [{ emirId: 1, malzemeId: 5, malzeme: 'ORN Çubuk', birim: 'kg', fark: '-12.5' }],
    operasyonlar: [{ emirId: 1, emirNo: 'ORN-UE-1', parca: null, isEmriId: 20, opNo: 20, ad: 'ORN adım 20', once: { gelen: 10, saglam: null, hurda: null, kalan: 10, bitti: false }, sonra: { gelen: 50, saglam: null, hurda: null, kalan: 50, bitti: false } }], ...ek,
  });
  const kutu = async (ad: string) => await screen.findByRole('textbox', { name: ad }) as HTMLInputElement;
  const yaz = async (ad: string, deger: string) => { fireEvent.change(await kutu(ad), { target: { value: deger } }); };
  const SAGLAM10 = 'ORN-UE-1 OP 10 sağlam';
  const sayac = () => screen.queryByRole('region', { name: 'Kaydedilmemiş değişiklikler' })?.querySelector('b')?.textContent ?? null;
  const kontrolEt = async () => { fireEvent.click(screen.getByRole('button', { name: 'Kontrol et' })); return within(await screen.findByRole('dialog', { name: 'Kontrol et ve kaydet' })); };
  const sec = async (p: ReturnType<typeof within>, ad: RegExp, secenek: string) => {
    await p.findByRole('option', { name: secenek });
    fireEvent.change(p.getByRole('combobox', { name: ad }), { target: { value: (p.getByRole('option', { name: secenek }) as HTMLOptionElement).value } });
  };

  it('K15, T24: yazılan toplamın altında eski sayı ve fark; Esc ve boş bırakmak eskisine döner; süzgeç değişince taslak durur; satır açılmaz', async () => {
    const istekler = sunucuKur(YAZAN, { [`${UC}?suzgec=sorunlu&sayfa=1`]: () => json(200, cevap([emir({ emirId: 9 })])), [UC]: () => json(200, cevap([IKI])) });
    acEkran(<UretimGirisi ara="" />);
    const k = await kutu(SAGLAM10);
    expect([k.value, sayac()]).toEqual(['10', null]);
    fireEvent.click(k);
    await yaz(SAGLAM10, '5a0');
    expect([k.value, hucre(k.closest('tr')!, 'saglam'), sayac()]).toEqual(['50', '10 idi, +40', '1 değişiklik']);
    expect(hucre(k.closest('tr')!, 'sorun')).toBe('Yazdınız, henüz kaydedilmedi');
    fireEvent.keyDown(k, { key: 'Escape' });
    expect([k.value, sayac()]).toEqual(['10', null]);
    await yaz(SAGLAM10, '');
    expect([k.value, sayac()], 'boş sıfır değildir').toEqual(['', null]);
    fireEvent.blur(k);
    expect(k.value).toBe('10');
    await yaz('ORN-UE-1 OP 20 sağlam', '0');
    expect(sayac(), 'girilmemişe sıfır değişiklik değildir').toBeNull();
    await yaz('ORN-UE-1 OP 20 sağlam', '8');
    expect(hucre((await kutu('ORN-UE-1 OP 20 sağlam')).closest('tr')!, 'saglam')).toBe('girilmemişti, +8');
    await yaz('ORN-UE-1 OP 10 hurda', '2');
    expect(sayac()).toBe('2 değişiklik');
    fireEvent.click(screen.getByRole('button', { name: /^Sorunlu/ }));
    await satir('ORN-UE-9');
    expect(sayac(), 'satır görünmese de sayılır').toBe('2 değişiklik');
    fireEvent.click(screen.getByRole('button', { name: /^Tümü/ }));
    expect((await kutu('ORN-UE-1 OP 20 sağlam')).value).toBe('8');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect([sayac(), (await kutu('ORN-UE-1 OP 20 sağlam')).value]).toEqual([null, '']);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(istekler.every((i) => i.yontem === 'GET')).toBe(true);
  });

  it('K19c, K24 (yetki): kilitli hücre yazılmaz, nedeni satırın penceresinde de okunur; öneri hücreyi doldurur; yetkisizde sayı düz yazıdır', async () => {
    const kayitlar: UretimGirisiKayitlariCevabi = { emirNo: 'ORN-UE-1', opNo: 30, ad: 'ORN adım 30', telafiler: [], kayitlar: [] };
    const yollar = { [UC]: () => json(200, cevap([IKI])), 'GET /stok/uretim-girisi-tablosu/30/kayitlar': () => json(200, kayitlar) };
    sunucuKur(YAZAN, yollar);
    acEkran(<UretimGirisi ara="" />);
    const op30 = await satir('OP 30 ORN adım 30');
    expect([hucre(op30, 'saglam'), hucre(op30, 'hurda'), within(op30).queryByRole('textbox')]).toEqual(['4', '1', null]);
    fireEvent.click(screen.getByText('OP 30 ORN adım 30'));
    expect(await screen.findByText('Toplam tablodan yazılmaz: ORN kilit nedeni')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Kapat'));
    fireEvent.click(screen.getByRole('button', { name: 'Sağlamı 50 yap' }));
    expect([(await kutu(SAGLAM10)).value, sayac(), screen.queryByRole('button', { name: 'Sağlamı 50 yap' })]).toEqual(['50', '1 değişiklik', null]);
    expect(screen.queryByRole('dialog'), 'öneri satırın penceresini açmaz').toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, yollar);
    acEkran(<UretimGirisi ara="" />);
    expect(hucre(await satir('OP 10 ORN adım 10'), 'saglam')).toBe('10');
    expect([screen.queryByRole('textbox'), screen.queryByRole('button', { name: /^Sağlamı/ })]).toEqual([null, null]);
  });

  it('bitmiş operasyonun hücresi terminalde üretim yetkisi olmayana kapalıdır, öneri de çıkmaz', async () => {
    const bitmis = emir({ emirId: 1, operasyonlar: [op({ opNo: 10, durum: 'tamam', saglam: 70, sorun: { tur: 'eksik-bitmis', metin: 'ORN', ayrinti: null, bilgi: false, oneri: 77 } }), op({ opNo: 20 })] });
    for (const [kisi, kutular, oneri] of [[YAZAN, 4, 1], [{ ...YAZAN, islemler: YAZAN.islemler.filter((i) => i !== 'terminal.uret') }, 2, 0]] as const) {
      sunucuKur(kisi, { [UC]: () => json(200, cevap([bitmis])) });
      acEkran(<UretimGirisi ara="" />);
      await satir('OP 20 ORN adım 20');
      expect([screen.getAllByRole('textbox').filter((x) => x.closest('td') !== null).length, screen.queryAllByRole('button', { name: 'Sağlamı 77 yap' }).length]).toEqual([kutular, oneri]);
      cleanup();
    }
  });

  it('T11, K16: artışta üreten seçilmeden denenmez; stokta ne değişeceği sunucudan okunur; neden isteğe bağlıdır; kayıt taslağı temizler', async () => {
    const istekler = sunucuKur(YAZAN, { ...SECENEKLER, [UC]: () => json(200, cevap([IKI])), [KONTROL]: () => json(200, sonuc({ yenidenAcilan: [10] })), [KAYDET]: () => json(200, { yazilan: 1, uyarilar: ['ORN uyarı'] }) });
    const yazmalar = () => istekler.filter((i) => i.yontem === 'POST');
    acEkran(<UretimGirisi ara="" />);
    await yaz(SAGLAM10, '50');
    const p = await kontrolEt();
    expect(p.getByText('10 → 50', { selector: 'b > span' }).parentElement!.textContent).toBe('OP 10 ORN adım 10, sağlam: 10 → 50');
    expect(p.getByText(/^Üreteni seçince/)).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
    expect(p.getByRole('combobox', { name: /Üreten/ }).getAttribute('aria-invalid')).toBe('true');
    expect(yazmalar()).toEqual([]);
    await sec(p, /Üreten/, 'ORN Üreten');
    expect((await p.findByText('ORN Çubuk, stokta')).parentElement!.textContent).toBe('ORN Çubuk, stokta-12,5 kg');
    expect(p.getByText('OP 20 ORN adım 20, kalan').parentElement!.textContent).toContain('10 → 50');
    expect(p.getByText(/40 sağlam eklenecek; bitmiş operasyon aynı işlemde açılıp yeniden biter/)).toBeTruthy();
    const operasyonlar = [{ isEmriId: 10, saglam: { eski: 10, yeni: 50 } }];
    expect(yazmalar().map((i) => i.govde)).toEqual([{ operasyonlar, operatorId: 7, tarih: null, neden: null, hurdaNedeniId: null }]);
    fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
    expect(await screen.findByText('1 değişiklik kaydedildi. ORN uyarı')).toBeTruthy();
    expect(yazmalar().at(-1)!.govde).toEqual({ operasyonlar, operatorId: 7, tarih: null, neden: null, hurdaNedeniId: null, onaylanan: [] });
    await waitFor(() => { expect([screen.queryByRole('dialog'), sayac()]).toEqual([null, null]); });
  });

  it('T11, K20: azaltmada neden, hurda artışında hurda nedeni zorunludur; düşecek kaydın kişisi ve lotu yazar', async () => {
    const dusulen = [{ isEmriId: 10, tur: 'saglam' as const, kisi: 'ORN Kişi', zaman: '2026-12-01T08:00:00.000Z', lot: 'ORN-L1', eski: 10, yeni: 7 }];
    const istekler = sunucuKur(YAZAN, { ...SECENEKLER, [UC]: () => json(200, cevap([IKI])), [KONTROL]: () => json(200, sonuc({ dusulen })), [KAYDET]: () => json(200, { yazilan: 2, uyarilar: [] }) });
    acEkran(<UretimGirisi ara="" />);
    await yaz(SAGLAM10, '7');
    await yaz('ORN-UE-1 OP 10 hurda', '3');
    const p = await kontrolEt();
    await sec(p, /Üreten/, 'ORN Üreten');
    expect(p.getByText(/^Hurda nedenini seçince/)).toBeTruthy();
    await sec(p, /Hurda nedeni/, 'ORN Ölçü dışı');
    expect(await p.findByText('01.12 11:00 ORN Kişi, lot ORN-L1: kayıt 10 yerine 7 olur')).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
    expect(p.getByRole('combobox', { name: /^Neden/ }).getAttribute('aria-invalid')).toBe('true');
    await sec(p, /^Neden/, 'Diğer');
    fireEvent.change(p.getByRole('textbox', { name: /Açıklama/ }), { target: { value: ' ORN açıklama ' } });
    expect(istekler.filter((i) => i.yontem === 'POST').length, 'neden yazarken yeniden denenmez').toBe(1);
    fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
    await waitFor(() => { expect(istekler.some((i) => i.yol.endsWith('/kaydet'))).toBe(true); });
    expect(istekler.find((i) => i.yol.endsWith('/kaydet'))!.govde).toMatchObject({ neden: 'ORN açıklama', hurdaNedeniId: 3, operatorId: 7 });
  });

  it('yalnız azaltan kayıtta gün ve üreten sorulmaz: düzeltme kayıt anıyla yazılır', async () => {
    const istekler = sunucuKur(YAZAN, { ...SECENEKLER, [UC]: () => json(200, cevap([IKI])), [KONTROL]: () => json(200, sonuc()) });
    acEkran(<UretimGirisi ara="" />);
    await yaz(SAGLAM10, '7');
    const p = await kontrolEt();
    await waitFor(() => { expect(istekler.find((i) => i.yol.endsWith('/kontrol'))?.govde).toMatchObject({ tarih: null, operatorId: null }); });
    expect([p.queryByLabelText(/^Tarih/), p.queryByRole('combobox', { name: /Üreten/ })]).toEqual([null, null]);
    await yaz(SAGLAM10, '50');
    expect(p.getByLabelText(/^Tarih/)).toBeTruthy();
  });

  it('T9, K22: sayı bu arada değiştiyse taslak durur, yeni sayı getirilir; ret varken kaydedilmez; değişiklik pencereden çıkarılır', async () => {
    let simdi = 10;
    const yeniler = () => json(200, cevap([{ ...IKI, operasyonlar: [{ ...IKI.operasyonlar[0]!, saglam: simdi }, ...IKI.operasyonlar.slice(1)] }]));
    const istekler = sunucuKur(YAZAN, { ...SECENEKLER, [UC]: yeniler, [KONTROL]: (g) => {
      const { eski } = (g as { operasyonlar: { saglam: { eski: number } }[] }).operasyonlar[0]!.saglam;
      return eski === simdi ? json(200, sonuc()) : json(409, { kod: 'CAKISMA', mesaj: 'Bu arada değişti; yeni sayılara bakıp yeniden deneyin.', ayrinti: { degisen: { isEmriId: 10 } } });
    } });
    acEkran(<UretimGirisi ara="" />);
    await yaz(SAGLAM10, '50');
    simdi = 20;
    const p = await kontrolEt();
    await sec(p, /Üreten/, 'ORN Üreten');
    expect(await p.findByText(/ORN-UE-1 OP 10: Bu arada değişti/)).toBeTruthy();
    expect((p.getByRole('button', { name: 'Hepsini kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(p.getByRole('button', { name: 'Yeni sayıları getir' }));
    expect(await p.findByText('20 → 50', { selector: 'b > span' })).toBeTruthy();
    expect(await p.findByText('ORN Çubuk, stokta')).toBeTruthy();
    expect(istekler.some((i) => i.yol.endsWith('suzgec=hepsi&ara=ORN-UE-1'))).toBe(true);
    expect([(await kutu(SAGLAM10)).value, hucre((await kutu(SAGLAM10)).closest('tr')!, 'saglam')]).toEqual(['50', 'bu arada 20 oldu, +30']);
    fireEvent.click(p.getByRole('button', { name: /değişikliğinden vazgeç/ }));
    expect(sayac()).toBeNull();
    expect(istekler.some((i) => i.yol.endsWith('/kaydet'))).toBe(false);
  });

  it('K21a, K22a: engel yazar ve onaylanan listeyle gider; kontrolden sonra yenisi çıkarsa kaydedilmez, yeni liste gösterilir', async () => {
    const engel = (metin: string) => ({ isEmriId: 10, metin });
    let engeller = [engel('OP 10: ORN bir')];
    const istekler = sunucuKur(YAZAN, { ...SECENEKLER, [UC]: () => json(200, cevap([IKI])), [KONTROL]: () => json(200, sonuc({ engeller })), [KAYDET]: (g) => {
      if ((g as { onaylanan: unknown[] }).onaylanan.length === 2) return json(200, { yazilan: 1, uyarilar: [] });
      engeller = [...engeller, engel('OP 10 açık kalacak: ORN iki')];
      return json(409, { kod: 'CAKISMA', mesaj: 'Kontrolden sonra yeni bir engel çıktı; listeyi yeniden onaylayın.' });
    } });
    acEkran(<UretimGirisi ara="" />);
    await yaz(SAGLAM10, '50');
    const p = await kontrolEt();
    await sec(p, /Üreten/, 'ORN Üreten');
    expect(await p.findByText('OP 10: ORN bir')).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Uyarılarla kaydet' }));
    expect(await p.findByText('OP 10 açık kalacak: ORN iki')).toBeTruthy();
    expect(p.getByText(/^Kontrolden sonra yeni bir engel çıktı/)).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Uyarılarla kaydet' }));
    expect(await screen.findByText('1 değişiklik kaydedildi.')).toBeTruthy();
    expect(istekler.filter((i) => i.yol.endsWith('/kaydet')).map((i) => (i.govde as { onaylanan: unknown[] }).onaylanan.length)).toEqual([1, 2]);
    // Aynı gövdeyle yeniden deneme yeni kimlik taşır; eski kimlik saklanan eski sonucu döndürürdü.
    const kimlikler = vi.mocked(fetch).mock.calls.filter(([adres]) => String(adres).endsWith('/kontrol')).map(([, x]) => new Headers(x?.headers).get(ISTEK_KIMLIGI_BASLIGI));
    expect(kimlikler).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/), expect.stringMatching(/^[0-9a-f-]{36}$/)]);
    expect(kimlikler[0]).not.toBe(kimlikler[1]);
  });

  it('N2: kayıtların toplamı satırdan ayrılınca nedeni yazar', async () => {
    const satiri = emir({ emirId: 1, operasyonlar: [op({ opNo: 10, durum: 'tamam', saglam: 74, ayrilan: 0, kalan: 26 })] });
    const k = (tur: 'saglam' | 'hatali', adedi: number) => ({ anahtar: tur, tur, adet: adedi, duzeltme: false, kaynak: null, kisi: 'ORN Kişi', zaman: '2026-12-01T08:00:00.000Z' });
    sunucuKur(OKUYUCU, { [UC]: () => json(200, cevap([satiri])), 'GET /stok/uretim-girisi-tablosu/10/kayitlar': () => json(200, { emirNo: 'ORN-UE-1', opNo: 10, ad: 'x', telafiler: [], kayitlar: [k('saglam', 70), k('hatali', 2)] }) });
    acEkran(<UretimGirisi ara="" />);
    fireEvent.click(await screen.findByText('OP 10 ORN adım 10'));
    expect(await screen.findByText(/^Kayıtların sağlam toplamı 70, tabloda 74 yazar/)).toBeTruthy();
    expect(screen.getByText(/^Ayrılan 2 parçanın 2 adedi hatalı parça koluna geçti/)).toBeTruthy();
  });

  const FASONCU = { ...YAZAN, islemler: [...YAZAN.islemler, 'uretim-emirleri.fason' as const, 'stok.fason-donus' as const, 'stok.geri-al' as const] };
  const fasonEmri = (x: Partial<UretimGirisiOperasyonu> = {}) => emir({ emirId: 1, operasyonlar: [op({ opNo: 10, saglam: 50 }), op({ opNo: 20, fason: true, makine: null, giden: 40, saglam: 10, hurda: 0, ...x })] });
  const FASON = (ad: string) => `ORN-UE-1 OP 20 ${ad}`;

  it('D3 K25, K27: giden, dönen ve hasarlı yazılır; üreten sorulmaz, gün sorulur; dönen ekrandakinin altına inmez', async () => {
    const dusulen = [{ isEmriId: 20, tur: 'giden' as const, kisi: 'ORN Kişi', zaman: '2026-12-01T08:00:00.000Z', lot: null, eski: 40, yeni: 30 }];
    const istekler = sunucuKur(FASONCU, { ...SECENEKLER, [UC]: () => json(200, cevap([fasonEmri()])), [KONTROL]: () => json(200, sonuc({ dusulen, uyarilar: ['OP 20: Fason dönüşü sonradan azaltılamaz.'] })) });
    acEkran(<UretimGirisi ara="" />);
    await yaz(FASON('dönen'), '4');
    const donen = await kutu(FASON('dönen'));
    const hal = () => [donen.value, donen.getAttribute('aria-invalid'), hucre(donen.closest('tr')!, 'saglam'), sayac()];
    expect(hal(), 'daha uzun sayının ilk basamağı olabilir').toEqual(['4', null, '', null]);
    fireEvent.blur(donen);
    expect(hal()).toEqual(['10', null, 'Dönen azaltılamaz.', null]);
    await yaz(FASON('dönen'), '09');
    expect(hal()).toEqual(['09', 'true', 'Dönen azaltılamaz.', null]);
    await yaz(FASON('dönen'), '25');
    await yaz(FASON('hasarlı dönen'), '1');
    await yaz(FASON('giden'), '30');
    expect([hucre(donen.closest('tr')!, 'saglam'), sayac()]).toEqual(['10 idi, +15', '3 değişiklik']);
    const p = await kontrolEt();
    expect(await p.findByText('OP 20: Fason dönüşü sonradan azaltılamaz.')).toBeTruthy();
    expect([p.queryByRole('combobox', { name: /Üreten|Hurda nedeni/ }), p.getByLabelText(/^Tarih/) === null]).toEqual([null, false]);
    expect(p.getAllByText(/→/, { selector: 'b > span' }).map((x) => x.parentElement!.textContent)).toEqual([
      'OP 20 ORN adım 20, giden: 40 → 30', 'OP 20 ORN adım 20, dönen: 10 → 25', 'OP 20 ORN adım 20, hasarlı dönen: 0 → 1']);
    expect([p.getByText('15 adet eklenecek') === null, p.getByText('01.12 11:00 ORN Kişi: kayıt 40 yerine 30 olur') === null]).toEqual([false, false]);
    expect(istekler.find((i) => i.yol.endsWith('/kontrol'))!.govde).toEqual({
      operasyonlar: [{ isEmriId: 20, giden: { eski: 40, yeni: 30 }, saglam: { eski: 10, yeni: 25 }, hurda: { eski: 0, yeni: 1 } }], operatorId: null, tarih: null, neden: 'Kontrol', hurdaNedeniId: null,
    });
    fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
    expect(p.getByRole('combobox', { name: /^Neden/ }).getAttribute('aria-invalid')).toBe('true');
  });

  it('D3 K26a, K28f, yetki: yazılamayan fason hücresi kilitlidir; neden satırın penceresinde de okunur', async () => {
    const eksik = (...yok: string[]) => ({ ...FASONCU, islemler: FASONCU.islemler.filter((i) => !yok.includes(i)) });
    const durumlar: [typeof FASONCU, Partial<UretimGirisiOperasyonu>, string[], string[]][] = [
      [FASONCU, {}, ['giden', 'dönen', 'hasarlı dönen'], []],
      [FASONCU, { hasarliKilidi: 'ORN hasarlı nedeni' }, ['giden', 'dönen'], ['Hasarlı dönen tablodan yazılmaz: ORN hasarlı nedeni']],
      [FASONCU, { kilit: 'ORN bitmiş' }, [], ['Toplam tablodan yazılmaz: ORN bitmiş']],
      [eksik('uretim-emirleri.fason'), {}, ['dönen', 'hasarlı dönen'], ['Giden tablodan yazılmaz: Gideni yazmak için fason işlemleri yetkisi gerekir.']],
      [eksik('stok.fason-donus'), {}, ['giden'], ['Dönen ve hasarlı dönen tablodan yazılmaz: Döneni yazmak için stok girişi ya da fason dönüşü yetkisi gerekir.']],
    ];
    for (const [kisi, x, acik, nedenler] of durumlar) {
      sunucuKur(kisi, { [UC]: () => json(200, cevap([fasonEmri(x)])), 'GET /stok/uretim-girisi-tablosu/20/kayitlar': () => json(200, { emirNo: 'ORN-UE-1', opNo: 20, ad: 'ORN adım 20', telafiler: [], kayitlar: [] }) });
      acEkran(<UretimGirisi ara="" />);
      const tr = await satir('OP 20 ORN adım 20');
      expect(within(tr).queryAllByRole('textbox').map((k) => k.getAttribute('aria-label'))).toEqual(acik.map(FASON));
      fireEvent.click(screen.getByText('OP 20 ORN adım 20'));
      const p = within(await screen.findByRole('dialog'));
      await p.findByText('Bu operasyonda henüz kayıt yok.');
      expect(p.queryAllByText(/tablodan yazılmaz/).map((n) => n.textContent)).toEqual(nedenler);
      cleanup();
    }
    sunucuKur(eksik('stok.geri-al'), { [UC]: () => json(200, cevap([fasonEmri()])) });
    acEkran(<UretimGirisi ara="" />);
    await yaz(FASON('giden'), '30');
    expect([hucre(await satir('OP 20 ORN adım 20'), 'giden'), sayac()]).toEqual(['Gideni azaltmak için stok hareketini geri alma yetkisi gerekir.', null]);
    await yaz(FASON('giden'), '50');
    expect(sayac()).toBe('1 değişiklik');
  });

  it('D3 K26b, K25a: sipariş ve yer kendiliğinden bulunamıyorsa pencerede seçilir, seçim denemeyle ve kayıtla gider, değiştirilebilir', async () => {
    const siparis = { tur: 'siparis', isEmriId: 20, secenekler: [{ id: 5, ad: 'ORN-SP-1 (kalan 90 adet)' }, { id: 6, ad: 'ORN-SP-2 (kalan 30 adet)' }] };
    const istekler = sunucuKur(FASONCU, { ...SECENEKLER, [UC]: () => json(200, cevap([fasonEmri()])), [KAYDET]: () => json(200, { yazilan: 2, uyarilar: [] }),
      'GET /stok/ara': () => json(200, { sonuclar: [{ tur: 'konum', konumId: 9, kod: 'ORN-A1', ad: null, satirSayisi: 0 }] }),
      [KONTROL]: (g) => {
        const o = (g as { operasyonlar: { siparisSatirId?: number; hedefKonumId?: number }[] }).operasyonlar[0]!;
        if (o.hedefKonumId === undefined) return json(400, { kod: 'DOGRULAMA', mesaj: 'OP 20: ORN yer seçin.', alan: 'hedefKonumId', ayrinti: { secim: { tur: 'yer', isEmriId: 20 } } });
        return o.siparisSatirId === undefined ? json(400, { kod: 'DOGRULAMA', mesaj: 'OP 20: ORN satır seçin.', alan: 'siparisSatirId', ayrinti: { secim: siparis } }) : json(200, sonuc());
      } });
    acEkran(<UretimGirisi ara="" />);
    await yaz(FASON('giden'), '30');
    await yaz(FASON('dönen'), '25');
    const p = await kontrolEt();
    expect(await p.findByText('OP 20: ORN yer seçin.')).toBeTruthy();
    expect([p.queryByText('Bu hâliyle kaydedilemez'), (p.getByRole('button', { name: 'Hepsini kaydet' }) as HTMLButtonElement).disabled]).toEqual([null, true]);
    fireEvent.change(p.getByRole('combobox', { name: /parçanın döneceği yer/ }), { target: { value: 'ORN' } });
    fireEvent.click(await p.findByRole('option', { name: /ORN-A1/ }));
    await sec(p, /dönüşün siparişi/, 'ORN-SP-1 (kalan 90 adet)');
    expect(await p.findByText('ORN Çubuk, stokta')).toBeTruthy();
    await sec(p, /dönüşün siparişi/, 'ORN-SP-2 (kalan 30 adet)');
    await sec(p, /^Neden/, 'Yanlış adet girildi');
    expect(await p.findByText('ORN Çubuk, stokta')).toBeTruthy();
    await waitFor(() => { expect((p.getByRole('button', { name: 'Hepsini kaydet' }) as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
    expect(await screen.findByText('2 değişiklik kaydedildi.')).toBeTruthy();
    expect((istekler.find((i) => i.yol.endsWith('/kaydet'))!.govde as { operasyonlar: unknown[] }).operasyonlar).toEqual([
      { isEmriId: 20, giden: { eski: 40, yeni: 30 }, saglam: { eski: 10, yeni: 25 }, siparisSatirId: 6, hedefKonumId: 9 }]);
  });

  it('5464: fason dönüşünün düşülmemiş malzemesi pencerede sorulur; her malzemenin cevabı durur, hazır seçim yoktur, cevaplar kayıtla gider', async () => {
    const malzeme = (malzemeId: number) => ({
      malzemeId, kod: `ORN-HM-${String(malzemeId)}`, ad: null, birim: 'kg', gereken: '35.0000', eksik: '0.0000',
      satirlar: [{ konumId: 3, konum: `ORN-A${String(malzemeId)}`, partiId: null, parti: null, kaliteDurumu: 'serbest', miktar: '35.0000' }],
    });
    const istekler = sunucuKur(FASONCU, { ...SECENEKLER, [UC]: () => json(200, cevap([fasonEmri()])), [KAYDET]: () => json(200, { yazilan: 1, uyarilar: [] }), [KONTROL]: (g) => {
      const verilen = (g as { operasyonlar: { malzemeler?: { malzemeId: number }[] }[] }).operasyonlar[0]!.malzemeler ?? [];
      const sorulan = [1, 2].filter((m) => !verilen.some((v) => v.malzemeId === m));
      return sorulan.length === 0 ? json(200, sonuc())
        : json(400, { kod: 'DOGRULAMA', mesaj: 'OP 20: ORN malzeme sorusu.', alan: 'malzemeler', ayrinti: { secim: { tur: 'malzeme', isEmriId: 20, kalem: { satir: 0, isEmriId: 20, emirNo: 'ORN-UE-1', opNo: 20, adet: 15, malzemeler: sorulan.map(malzeme) } } } });
    } });
    acEkran(<UretimGirisi ara="" />);
    await yaz(FASON('dönen'), '25');
    const p = await kontrolEt();
    expect(await p.findByText('OP 20: ORN malzeme sorusu.')).toBeTruthy();
    const isaretli = () => p.getAllByRole<HTMLInputElement>('radio').map((r) => r.checked);
    const grup = (no: number) => within(p.getByRole('group', { name: `ORN-HM-${String(no)}, 35 kg` }));
    expect([isaretli(), p.queryByText('Bu hâliyle kaydedilemez'), p.getByRole<HTMLButtonElement>('button', { name: 'Hepsini kaydet' }).disabled]).toEqual([[false, false, false, false], null, true]);
    const alt = () => p.getByRole('button', { name: 'Hepsini kaydet' }).closest('footer')!.textContent;
    expect(alt()).toContain('Kaydetmek için 2 malzemede seçim yapın.');
    fireEvent.click(grup(2).getByRole('radio', { name: /Zaten düşülmüş/ }));
    await waitFor(() => { expect(istekler.filter((i) => i.yol.endsWith('/kontrol'))).toHaveLength(2); });
    await waitFor(() => { expect(alt()).toContain('Kaydetmek için 1 malzemede seçim yapın.'); });
    // İkincisi önce cevaplanınca malzemeler yer değiştirmez.
    expect([isaretli(), p.getAllByRole('group').map((g) => /ORN-HM-\d/.exec(g.textContent)![0])]).toEqual([[false, false, false, true], ['ORN-HM-1', 'ORN-HM-2']]);
    fireEvent.click(grup(1).getByRole('radio', { name: 'Şimdi stoktan düşülsün' }));
    expect(await p.findByText('ORN Çubuk, stokta')).toBeTruthy();
    expect(isaretli()).toEqual([true, false, false, true]);
    await waitFor(() => { expect(p.getByRole<HTMLButtonElement>('button', { name: 'Hepsini kaydet' }).disabled).toBe(false); });
    fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
    expect(await screen.findByText('1 değişiklik kaydedildi.')).toBeTruthy();
    expect((istekler.find((i) => i.yol.endsWith('/kaydet'))!.govde as { operasyonlar: { malzemeler: unknown }[] }).operasyonlar[0]!.malzemeler).toEqual([
      { malzemeId: 1, karar: 'dussun', satirlar: [{ konumId: 3, partiId: null, kaliteDurumu: 'serbest', miktar: '35.0000' }] }, { malzemeId: 2, karar: 'dusuldu' }]);
  });

  it('5464: cevaplanan malzemenin yeri arada değişirse kutusunda söylenerek yeniden sorulur, öteki malzemenin cevabı durur', async () => {
    const malzeme = (malzemeId: number, konumId: number) => ({
      malzemeId, kod: `ORN-HM-${String(malzemeId)}`, ad: null, birim: 'kg', gereken: '35.0000', eksik: '0.0000', satirlar: [{ konumId, konum: `ORN-A${String(konumId)}`, partiId: null, parti: null, kaliteDurumu: 'serbest', miktar: '35.0000' }],
    });
    let yer = 3;
    sunucuKur(FASONCU, { ...SECENEKLER, [UC]: () => json(200, cevap([fasonEmri()])), [KONTROL]: (g) => {
      const verilen = (g as { operasyonlar: { malzemeler?: { malzemeId: number; satirlar?: { konumId: number }[] }[] }[] }).operasyonlar[0]!.malzemeler ?? [];
      if (verilen.length === 2) yer = 4;
      const sorulan = [1, 2].filter((m) => { const v = verilen.find((x) => x.malzemeId === m); return v === undefined || (m === 1 && v.satirlar?.[0]?.konumId !== yer); });
      return sorulan.length === 0 ? json(200, sonuc())
        : json(400, { kod: 'DOGRULAMA', mesaj: 'ORN soru.', alan: 'malzemeler', ayrinti: { secim: { tur: 'malzeme', isEmriId: 20, kalem: { satir: 0, isEmriId: 20, emirNo: 'ORN-UE-1', opNo: 20, adet: 15, malzemeler: sorulan.map((m) => malzeme(m, yer)) } } } });
    } });
    acEkran(<UretimGirisi ara="" />);
    await yaz(FASON('dönen'), '25');
    const p = await kontrolEt();
    const grup = async (no: number) => within(await p.findByRole('group', { name: `ORN-HM-${String(no)}, 35 kg` }));
    fireEvent.click((await grup(2)).getByRole('radio', { name: /Zaten düşülmüş/ }));
    expect(p.queryByText(/Stok bu arada değişti/)).toBeNull();
    fireEvent.click((await grup(1)).getByRole('radio', { name: 'Şimdi stoktan düşülsün' }));
    expect(await (await grup(1)).findByText(/Stok bu arada değişti/)).toBeTruthy();
    expect([(await grup(1)).getByText('ORN-A4') !== null, (await grup(2)).queryByText(/Stok bu arada değişti/), p.getAllByRole<HTMLInputElement>('radio').map((r) => r.checked)]).toEqual([true, null, [false, false, false, true]]);
    fireEvent.click((await grup(1)).getByRole('radio', { name: 'Şimdi stoktan düşülsün' }));
    expect(await p.findByText('ORN Çubuk, stokta')).toBeTruthy();
    expect(p.queryByText(/Stok bu arada değişti/)).toBeNull();
  });

  const smartesEmri = (x: Partial<UretimGirisiOperasyonu> = {}) => emir({ emirId: 1, smartes: true, operasyonlar: [op({ opNo: 10, saglam: 50, hurda: 0, kalan: 50, smartes: true, ...x })] });

  it('D4 K29, T11, T21: SmartES operasyonunda artışta da neden zorunludur; fark SmartES’e girilecek mi sorulur, hazır seçim yoktur, seçilen kayıtla gider', async () => {
    const istekler = sunucuKur(YAZAN, { ...SECENEKLER, [UC]: () => json(200, cevap([smartesEmri()])), [KAYDET]: () => json(200, { yazilan: 1, uyarilar: [] }), [KONTROL]: (g) => (
      (g as { operasyonlar: { telafi?: string }[] }).operasyonlar[0]!.telafi === undefined
        ? json(400, { kod: 'DOGRULAMA', mesaj: 'OP 10: ORN fark sorusu', alan: 'telafi', ayrinti: { secim: { tur: 'telafi', isEmriId: 10 } } }) : json(200, sonuc())) });
    acEkran(<UretimGirisi ara="" />);
    await yaz(SAGLAM10, '60');
    const p = await kontrolEt();
    await sec(p, /Üreten/, 'ORN Üreten');
    const soru = await p.findByRole('combobox', { name: /^OP 10, SmartES’ten farkı/ }) as HTMLSelectElement;
    expect([soru.value, p.queryByText('Bu hâliyle kaydedilemez'), (p.getByRole('button', { name: 'Hepsini kaydet' }) as HTMLButtonElement).disabled]).toEqual(['', null, true]);
    await sec(p, /SmartES’ten farkı/, 'SmartES’e girilmeyecek');
    expect(await p.findByText('ORN Çubuk, stokta')).toBeTruthy();
    expect(p.getByText(/^SmartES bu adedi sonradan sayarsa CORE’a ikinci kez yazılabilir/)).toBeTruthy();
    await sec(p, /SmartES’ten farkı/, 'SmartES’e sonra girilecek');
    expect(await p.findByText(/SmartES’e girilmezse, sonraki üretimden bu kadar adet CORE’a yazılmaz\.$/)).toBeTruthy();
    expect(p.queryByText(/düşül/)).toBeNull();
    expect(await p.findByText('ORN Çubuk, stokta')).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
    expect(p.getByRole('combobox', { name: /^Neden/ }).getAttribute('aria-invalid')).toBe('true');
    expect(istekler.some((i) => i.yol.endsWith('/kaydet'))).toBe(false);
    await sec(p, /^Neden/, 'Sayım yapıldı');
    fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
    await screen.findByText('1 değişiklik kaydedildi.');
    expect(istekler.find((i) => i.yol.endsWith('/kaydet'))!.govde).toMatchObject({ operasyonlar: [{ isEmriId: 10, saglam: { eski: 50, yeni: 60 }, telafi: 'gelecek' }], neden: 'Sayım yapıldı', operatorId: 7 });
    expect(istekler.filter((i) => i.yol.endsWith('/kontrol')).map((i) => (i.govde as { neden: string }).neden)).toEqual(['Kontrol', 'Kontrol', 'Kontrol']);
  });

  it('D4 K30a, K32c: azaltmada seçimin sonucu azaltmaya göre yazar; aynı operasyonda iki yön varsa ikisi de okunur', async () => {
    sunucuKur(YAZAN, { ...SECENEKLER, [UC]: () => json(200, cevap([smartesEmri()])), [KONTROL]: (g) => (
      (g as { operasyonlar: { telafi?: string }[] }).operasyonlar[0]!.telafi === undefined
        ? json(400, { kod: 'DOGRULAMA', mesaj: 'OP 10: ORN fark sorusu', alan: 'telafi', ayrinti: { secim: { tur: 'telafi', isEmriId: 10 } } }) : json(200, sonuc())) });
    acEkran(<UretimGirisi ara="" />);
    await yaz(SAGLAM10, '45');
    let p = await kontrolEt();
    const notlar = () => p.queryAllByText(/^SmartES(’te)? bu /).map((x) => x.textContent);
    await p.findByRole('combobox', { name: /SmartES’ten farkı/ });
    await sec(p, /SmartES’ten farkı/, 'SmartES’e sonra girilecek');
    expect(notlar()).toEqual(['SmartES’te bu düzeltme yapılınca CORE’da ikinci kez düşülmez.']);
    await sec(p, /SmartES’ten farkı/, 'SmartES’e girilmeyecek');
    expect(notlar()).toEqual(['SmartES bu düzeltmeyi yine de yaparsa CORE’da ikinci kez düşülebilir.']);
    fireEvent.click(p.getByRole('button', { name: 'Tabloya dön' }));
    await yaz('ORN-UE-1 OP 10 hurda', '2');
    p = await kontrolEt();
    await sec(p, /Üreten/, 'ORN Üreten');
    await sec(p, /^Hurda nedeni/, 'ORN Ölçü dışı');
    await p.findByRole('combobox', { name: /SmartES’ten farkı/ });
    await sec(p, /SmartES’ten farkı/, 'SmartES’e girilmeyecek');
    expect(notlar()).toEqual(['SmartES bu adedi sonradan sayarsa CORE’a ikinci kez yazılabilir; gelen adedi aşarsa yazılmaz.', 'SmartES bu düzeltmeyi yine de yaparsa CORE’da ikinci kez düşülebilir.']);
  });

  it('D4 K32b, K32c: SmartES farkı önerisiyle yazılır; beklenen telafi satırda, hangi sayımla kapandığı kayıtlarda okunur; bitmiş SmartES operasyonu terminal yetkisi istemez', async () => {
    const telafiler: UretimGirisiKayitlariCevabi['telafiler'] = [
      { id: 2, tur: 'hurda', adet: -3, acik: -3, kip: 'kalici', neden: 'ORN neden', kisi: 'ORN Kişi', zaman: '2026-12-02T08:00:00.000Z', kapanislar: [] },
      { id: 1, tur: 'saglam', adet: 10, acik: 4, kip: 'gelecek', neden: 'ORN sayaç', kisi: 'ORN Kişi', zaman: '2026-12-01T08:00:00.000Z', kapanislar: [
        { adet: 5, sayim: 20, zaman: '2026-12-01T09:00:00.000Z' }, { adet: 1, sayim: null, zaman: '2026-12-01T10:00:00.000Z' }] },
    ];
    const sorun = { tur: 'smartes-farki' as const, metin: 'ORN fark', ayrinti: null, bilgi: false, oneri: 58 };
    const yollar = { [UC]: () => json(200, cevap([smartesEmri({ durum: 'tamam', sorun, acikTelafi: { saglam: 4, hurda: -3 } })])),
      'GET /stok/uretim-girisi-tablosu/10/kayitlar': () => json(200, { emirNo: 'ORN-UE-1', opNo: 10, ad: 'ORN adım 10', kayitlar: [], telafiler }) };
    sunucuKur({ ...YAZAN, islemler: YAZAN.islemler.filter((x) => x !== 'terminal.uret') }, yollar);
    acEkran(<UretimGirisi ara="" />);
    const tr = await satir('OP 10 ORN adım 10');
    expect(hucre(tr, 'durum')).toContain('SmartES’e girilecek var');
    expect(hucre(tr, 'sorun')).toBe('SmartES farkı. ORN farkSağlamı 58 yapSmartES’e girilmesi beklenen: +4 sağlam, -3 hurda');
    fireEvent.click(screen.getByText('OP 10 ORN adım 10'));
    const p = within(await screen.findByRole('dialog'));
    await p.findByText('SmartES’ten farklı yazılanlar');
    expect(p.getAllByRole('listitem').map((x) => x.textContent)).toEqual([
      '-3Hurda, SmartES’e girilmeyecek02.12 11:00 · ORN Kişi · ORN neden',
      '+10Sağlam, SmartES’e sonra girilecek; +4 hâlâ bekleniyor01.12 11:00 · ORN Kişi · ORN sayaç01.12 12:00: +5 SmartES’in +20 adetlik sayımıyla kapandı01.12 13:00: +1 toplam yeniden değiştirilince geri alındı',
    ]);
    fireEvent.click(p.getByText('Kapat'));
    fireEvent.click(screen.getByRole('button', { name: 'Sağlamı 58 yap' }));
    expect((await kutu(SAGLAM10)).value).toBe('58');
  });

  describe('5381 birleşme operasyonu', () => {
    const BILGI = '1 parça kalite kararı bekliyor, bu operasyonda katılacak (/1).';
    const FASONCU = { ...YAZAN, islemler: [...YAZAN.islemler, 'uretim-emirleri.fason' as const, 'stok.giris' as const] };
    const bekleyen = (opNo: number, ek: Partial<UretimGirisiKontrolCevabi['bekleyen'][number]> = {}) => ({ isEmriId: opNo, opNo, adet: 1, metin: BILGI, bitirilebilir: true, ...ek });
    const birlesme = (...operasyonlar: UretimGirisiOperasyonu[]) => emir({ emirId: 1, operasyonlar });
    const govdeler = (istekler: ReturnType<typeof sunucuKur>, uc: string) => istekler.filter((i) => i.yol.endsWith(uc)).map((i) => (i.govde as { operasyonlar: unknown[] }).operasyonlar);
    const BEKLEMEDEN = 'OP 20: 1 parçayı beklemeden bitir';

    it('satır katılacak parçayı yazar; adedi tamam açık operasyonda Bitir vardır; Bitir taslağa eklenir, görülen sayılarla kaydedilir', async () => {
      const e = birlesme(op({ opNo: 10, gelen: 10, saglam: 9, kalan: 1, katilacak: { adet: 1, metin: BILGI } }), op({ opNo: 20, gelen: 9, saglam: 8, hurda: 1, kalan: 0, bitirilmedi: true }));
      const istekler = sunucuKur(YAZAN, { ...SECENEKLER, [UC]: () => json(200, cevap([e])), [KONTROL]: () => json(200, sonuc()), [KAYDET]: () => json(200, { yazilan: 0, bitirilen: 1, uyarilar: [] }) });
      acEkran(<UretimGirisi ara="" />);
      expect(hucre(await satir('OP 10 ORN adım 10'), 'sorun')).toBe(BILGI);
      expect(hucre(await satir('OP 20 ORN adım 20'), 'sorun')).toBe('Adedi tamam, bitirilmedi.Bitir');
      fireEvent.click(screen.getByRole('button', { name: 'ORN-UE-1 OP 20 bitir' }));
      expect([sayac(), hucre(await satir('OP 20 ORN adım 20'), 'sorun'), screen.queryByRole('dialog')]).toEqual(['1 değişiklik', 'Bitirilecek, henüz kaydedilmedi', null]);
      const p = await kontrolEt();
      expect(p.getByText('OP 20 ORN adım 20: bitirilecek').parentElement!.textContent).toContain('Adedi tamam; 8 sağlam, 1 hurda');
      expect([p.queryByLabelText(/^Tarih/), p.queryByRole('combobox', { name: /Üreten/ })], 'adet yazılmıyor, üreten sorulmaz').toEqual([null, null]);
      await p.findByText('ORN Çubuk, stokta');
      fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
      expect(await screen.findByText('1 operasyon bitirildi.')).toBeTruthy();
      const beklenen = [{ isEmriId: 20, bitir: true, saglam: { eski: 8, yeni: 8 }, hurda: { eski: 1, yeni: 1 } }];
      expect([govdeler(istekler, '/kontrol'), govdeler(istekler, '/kaydet')]).toEqual([[beklenen], [beklenen]]);
      await waitFor(() => { expect(sayac()).toBeNull(); });
    });

    it('parça beklenirken Bitir’e basılırsa sonucu bitirilecek satırında yazar, ayrıca kutu sorulmaz', async () => {
      const e = birlesme(op({ opNo: 20, gelen: 9, saglam: 9, kalan: 0, bitirilmedi: true, katilacak: { adet: 1, metin: BILGI } }));
      sunucuKur(YAZAN, { ...SECENEKLER, [UC]: () => json(200, cevap([e])), [KONTROL]: () => json(200, sonuc({ bekleyen: [bekleyen(20)] })) });
      acEkran(<UretimGirisi ara="" />);
      fireEvent.click(await screen.findByRole('button', { name: 'ORN-UE-1 OP 20 bitir' }));
      const p = await kontrolEt();
      expect((await p.findByText(new RegExp(`^${BILGI.replace(/[().]/g, '\\$&')} Bitirirseniz`))).textContent)
        .toBe(`${BILGI} Bitirirseniz sonradan kabul edilen parça bu operasyonu kendi kolunda yapar, ana emre sonraki operasyonda katılır.`);
      expect(p.queryByRole('checkbox')).toBeNull();
    });

    it('fasonun Bitir’i giden, dönen ve hasarlıyı da gösterildiği gibi gönderir; pencereden çıkarılınca değişiklik kalmaz', async () => {
      const e = birlesme(op({ opNo: 20, fason: true, gelen: 9, giden: 9, saglam: 9, kalan: 0, bitirilmedi: true }));
      const istekler = sunucuKur(FASONCU, { ...SECENEKLER, [UC]: () => json(200, cevap([e])), [KONTROL]: () => json(200, sonuc()) });
      acEkran(<UretimGirisi ara="" />);
      fireEvent.click(await screen.findByRole('button', { name: 'ORN-UE-1 OP 20 bitir' }));
      const p = await kontrolEt();
      await p.findByText('ORN Çubuk, stokta');
      expect(govdeler(istekler, '/kontrol')).toEqual([[{ isEmriId: 20, bitir: true, giden: { eski: 9, yeni: 9 }, saglam: { eski: 9, yeni: 9 }, hurda: { eski: null, yeni: 0 } }]]);
      fireEvent.click(p.getByRole('button', { name: 'ORN-UE-1 OP 20 bitirmekten vazgeç' }));
      expect(sayac()).toBeNull();
    });

    it('Bitir yetkiye göre çıkar: iç operasyonda terminalde üretim, fasonda fason işlemleri; tabloyu yazamayana hiç çıkmaz', async () => {
      const e = birlesme(op({ opNo: 10, saglam: 100, kalan: 0, bitirilmedi: true }), op({ opNo: 20, fason: true, giden: 100, saglam: 100, kalan: 0, bitirilmedi: true }));
      for (const [kisi, opNolar] of [[FASONCU, [10, 20]], [YAZAN, [10]], [{ ...FASONCU, islemler: FASONCU.islemler.filter((i) => i !== 'terminal.uret') }, [20]], [{ ...FASONCU, islemler: FASONCU.islemler.filter((i) => i !== 'uretim-emirleri.uretim-ekle') }, []]] as const) {
        sunucuKur(kisi, { [UC]: () => json(200, cevap([e])) });
        acEkran(<UretimGirisi ara="" />);
        await satir('OP 20 ORN adım 20');
        expect(screen.queryAllByRole('button', { name: / bitir$/ }).map((b) => b.getAttribute('aria-label'))).toEqual(opNolar.map((n) => `ORN-UE-1 OP ${String(n)} bitir`));
        cleanup();
      }
    });

    it('beklemeden bitir kutusu boş gelir; boş bırakılırsa operasyon açık kalsın diye gönderilir, işaretlenirse yeniden denenir ve bitirme gider', async () => {
      const e = birlesme(op({ opNo: 20, gelen: 9, kalan: 9, katilacak: { adet: 1, metin: BILGI } }));
      for (const isaretli of [false, true]) {
        const istekler = sunucuKur(YAZAN, { ...SECENEKLER, [UC]: () => json(200, cevap([e])), [KONTROL]: () => json(200, sonuc({ bekleyen: [bekleyen(20)] })), [KAYDET]: () => json(200, { yazilan: 1, bitirilen: isaretli ? 1 : 0, uyarilar: [] }) });
        acEkran(<UretimGirisi ara="" />);
        await yaz('ORN-UE-1 OP 20 sağlam', '9');
        const p = await kontrolEt();
        await sec(p, /Üreten/, 'ORN Üreten');
        const k = await p.findByRole('checkbox', { name: BEKLEMEDEN }) as HTMLInputElement;
        expect(k.checked).toBe(false);
        expect(p.getByText('Bitirirseniz sonradan kabul edilen parça bu operasyonu kendi kolunda yapar, ana emre sonraki operasyonda katılır.')).toBeTruthy();
        if (isaretli) {
          fireEvent.click(k);
          expect((p.getByRole('checkbox', { name: BEKLEMEDEN }) as HTMLInputElement).checked, 'yeni deneme sürerken kutu yerinde kalır').toBe(true);
        }
        await waitFor(() => { expect((p.getByRole('button', { name: 'Hepsini kaydet' }) as HTMLButtonElement).disabled).toBe(false); });
        fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
        expect(await screen.findByText(isaretli ? '1 değişiklik kaydedildi. 1 operasyon bitirildi.' : '1 değişiklik kaydedildi.')).toBeTruthy();
        const adet = { isEmriId: 20, saglam: { eski: null, yeni: 9 } };
        const biten = { ...adet, bitir: true, hurda: { eski: null, yeni: 0 } };
        expect([govdeler(istekler, '/kontrol'), govdeler(istekler, '/kaydet')]).toEqual(isaretli ? [[[adet], [biten]], [[biten]]] : [[[adet]], [[{ ...adet, bitir: false }]]]);
        cleanup();
      }
    });

    it('beklemeden bitirme reddedilirse kutu durur ve işaret kaldırılabilir; yetkisize kutu çıkmaz', async () => {
      const e = birlesme(op({ opNo: 20, gelen: 9, kalan: 9 }));
      const dene = (g: unknown) => ((g as { operasyonlar: { bitir?: boolean }[] }).operasyonlar[0]!.bitir === true
        ? json(409, { kod: 'CAKISMA', mesaj: 'OP 20: Operasyonda açık çalışma var; terminalden bitirilir.' }) : json(200, sonuc({ bekleyen: [bekleyen(20)] })));
      sunucuKur(YAZAN, { ...SECENEKLER, [UC]: () => json(200, cevap([e])), [KONTROL]: dene });
      acEkran(<UretimGirisi ara="" />);
      await yaz('ORN-UE-1 OP 20 sağlam', '9');
      const p = await kontrolEt();
      await sec(p, /Üreten/, 'ORN Üreten');
      fireEvent.click(await p.findByRole('checkbox', { name: BEKLEMEDEN }));
      expect(await p.findByText(/açık çalışma var/)).toBeTruthy();
      fireEvent.click(p.getByRole('checkbox', { name: BEKLEMEDEN }));
      expect(await p.findByText('ORN Çubuk, stokta')).toBeTruthy();
      expect([(p.getByRole('checkbox', { name: BEKLEMEDEN }) as HTMLInputElement).checked, p.queryByText(/açık çalışma var/)]).toEqual([false, null]);
      cleanup();
      sunucuKur({ ...YAZAN, islemler: YAZAN.islemler.filter((i) => i !== 'terminal.uret') }, { ...SECENEKLER, [UC]: () => json(200, cevap([e])), [KONTROL]: dene });
      acEkran(<UretimGirisi ara="" />);
      await yaz('ORN-UE-1 OP 20 sağlam', '9');
      const q = await kontrolEt();
      await sec(q, /Üreten/, 'ORN Üreten');
      await q.findByText('ORN Çubuk, stokta');
      expect(q.queryByRole('checkbox')).toBeNull();
    });

    it('operasyon bu arada bittiyse Bitir taslaktan düşer', async () => {
      let bitti = false;
      const yollar = { ...SECENEKLER, [KONTROL]: () => json(409, { kod: 'CAKISMA', mesaj: 'Bu arada değişti; yeni sayılara bakıp yeniden deneyin.', ayrinti: { degisen: { isEmriId: 20 } } }),
        [UC]: () => json(200, cevap([birlesme(op({ opNo: 20, gelen: 9, saglam: 9, kalan: 0, bitirilmedi: !bitti, durum: bitti ? 'tamam' : 'calisiyor' }))])) };
      sunucuKur(YAZAN, yollar);
      acEkran(<UretimGirisi ara="" />);
      fireEvent.click(await screen.findByRole('button', { name: 'ORN-UE-1 OP 20 bitir' }));
      const p = await kontrolEt();
      bitti = true;
      fireEvent.click(await p.findByRole('button', { name: 'Yeni sayıları getir' }));
      await waitFor(() => { expect([sayac(), screen.queryByRole('dialog')]).toEqual([null, null]); });
    });
  });

  describe('5382 firması seçilmemiş fason', () => {
    const PLANCI = { ...YAZAN, islemler: [...YAZAN.islemler, 'uretim-emirleri.fason' as const, 'stok.fason-donus' as const, 'uretim-emirleri.duzenle' as const] };
    const firmasiz = (...no: number[]) => emir({ emirId: 1, operasyonlar: [op({ opNo: 10, saglam: 50 }), ...no.map((opNo) => op({ opNo, fason: true, yer: null, makine: null, gelen: 50, kalan: 50 }))] });
    type Giden = { isEmriId: number; firmaId?: number; fasonIsaretle?: boolean; firmasiz?: true };
    const soru = (no: number, siparis: { no: string | null; firmaId: number | null; tedarikciAdi: string | null } | null = null) =>
      json(400, { kod: 'DOGRULAMA', mesaj: `OP ${String(no)}: Fason firmasını seçin ya da henüz belli değil'i işaretleyin.`, alan: 'firmaId', ayrinti: { secim: { tur: 'firma', isEmriId: no, siparis } } });
    const ortam = (e: UretimGirisiEmri, siparis: Parameters<typeof soru>[1] = null, kisi: typeof PLANCI = PLANCI) => sunucuKur(kisi, {
      ...SECENEKLER, [UC]: () => json(200, cevap([e])), [KAYDET]: () => json(200, { yazilan: 1, bitirilen: 0, uyarilar: [] }),
      'GET /adimli-emirler/fason-firmalari?ara=ORN%20i%C5%9Faretsiz': () => json(200, { firmalar: [{ id: 9, kod: null, ad: 'ORN İşaretsiz', fason: false }] }),
      'GET /adimli-emirler/fason-firmalari': () => json(200, { firmalar: [{ id: 7, kod: null, ad: 'ORN Kaplama', fason: true }, { id: 8, kod: null, ad: 'ORN Isıl', fason: true }] }),
      [KONTROL]: (g) => { const eksik = (g as { operasyonlar: Giden[] }).operasyonlar.find((o) => o.firmaId === undefined && o.firmasiz === undefined); return eksik === undefined ? json(200, sonuc()) : soru(eksik.isEmriId, siparis); },
    });
    const son = (istekler: ReturnType<typeof sunucuKur>, uc: string) => (istekler.filter((i) => i.yol.endsWith(uc)).at(-1)!.govde as { operasyonlar: Giden[] }).operasyonlar.map(({ isEmriId, firmaId, fasonIsaretle }) => [isEmriId, firmaId, fasonIsaretle]);
    const firmaSec = async (p: ReturnType<typeof within>, no: number, aranan: string, ad: RegExp) => {
      fireEvent.click(await p.findByRole('button', { name: new RegExp(`^OP ${String(no)}, fason firması`) }));
      fireEvent.change(await screen.findByRole('combobox', { name: `OP ${String(no)}, fason firması ara` }), { target: { value: aranan } });
      fireEvent.click(await screen.findByRole('option', { name: ad }));
    };
    const kaydet = async (p: ReturnType<typeof within>) => {
      await waitFor(() => { expect((p.getByRole('button', { name: 'Hepsini kaydet' }) as HTMLButtonElement).disabled).toBe(false); });
      fireEvent.click(p.getByRole('button', { name: 'Hepsini kaydet' }));
      await screen.findByText(/değişiklik kaydedildi/);
    };

    it('giden yazılınca pencere firmayı sorar; iki operasyon sırayla sorulur, seçilenler yerinde kalır ve kayıtla gider', async () => {
      const istekler = ortam(firmasiz(20, 30));
      acEkran(<UretimGirisi ara="" />);
      await yaz('ORN-UE-1 OP 20 giden', '50');
      await yaz('ORN-UE-1 OP 30 giden', '50');
      const p = await kontrolEt();
      expect(await p.findByText("OP 20: Fason firmasını seçin ya da henüz belli değil'i işaretleyin.")).toBeTruthy();
      expect([p.queryByText('Bu hâliyle kaydedilemez'), p.queryByRole('button', { name: /^OP 30, fason firması/ })]).toEqual([null, null]);
      await firmaSec(p, 20, 'Kap', /ORN Kaplama/);
      expect(await p.findByText("OP 30: Fason firmasını seçin ya da henüz belli değil'i işaretleyin.")).toBeTruthy();
      expect(p.getByRole('button', { name: /^OP 20, fason firması/ }).textContent).toContain('ORN Kaplama');
      await firmaSec(p, 30, 'Isı', /ORN Isıl/);
      await kaydet(p);
      expect(son(istekler, '/kaydet')).toEqual([[20, 7, undefined], [30, 8, undefined]]);
    });

    it('siparişin kayıtlı tedarikçisi seçili gelir; kayıtsız tedarikçi adıyla yazılır, seçilmez', async () => {
      const istekler = ortam(firmasiz(20), { no: 'ORN-SP-1', firmaId: 7, tedarikciAdi: 'ORN Kaplama' });
      acEkran(<UretimGirisi ara="" />);
      await yaz('ORN-UE-1 OP 20 giden', '50');
      await kaydet(await kontrolEt());
      expect(son(istekler, '/kaydet')).toEqual([[20, 7, undefined]]);
      cleanup();
      const ikinci = ortam(firmasiz(20), { no: 'ORN-SP-1', firmaId: null, tedarikciAdi: 'ORN Atölye' });
      acEkran(<UretimGirisi ara="" />);
      await yaz('ORN-UE-1 OP 20 giden', '50');
      const p = await kontrolEt();
      expect(await p.findByText("ORN-SP-1 tedarikçisi 'ORN Atölye' kayıtlı firma değil.")).toBeTruthy();
      expect(son(ikinci, '/kontrol')).toEqual([[20, undefined, undefined]]);
    });

    it('fason işaretli olmayan firma, işaretleme onayı verilmeden gönderilmez', async () => {
      const istekler = ortam(firmasiz(20));
      acEkran(<UretimGirisi ara="" />);
      await yaz('ORN-UE-1 OP 20 giden', '50');
      const p = await kontrolEt();
      await firmaSec(p, 20, 'ORN işaretsiz', /ORN İşaretsiz/);
      const onay = await p.findByRole('checkbox', { name: 'Fason olarak işaretle ve kullan' });
      expect([son(istekler, '/kontrol'), (p.getByRole('button', { name: 'Hepsini kaydet' }) as HTMLButtonElement).disabled]).toEqual([[[20, undefined, undefined]], true]);
      expect([p.queryByText('Fason olarak işaretleme onayı gerekir') !== null, p.queryByText(/Fason firmasını seçin/)]).toEqual([true, null]);
      fireEvent.click(onay);
      expect(p.queryByText('Fason olarak işaretleme onayı gerekir')).toBeNull();
      await kaydet(p);
      expect(son(istekler, '/kaydet')).toEqual([[20, 9, true]]);
    });

    const gonderilen = (istekler: ReturnType<typeof sunucuKur>, uc: string) => (istekler.filter((i) => i.yol.endsWith(uc)).at(-1)!.govde as { operasyonlar: Giden[] }).operasyonlar.map(({ isEmriId, firmaId, firmasiz }) => [isEmriId, firmaId, firmasiz]);
    const belliDegil = (p: ReturnType<typeof within>, no: number) => p.findByRole('checkbox', { name: `OP ${String(no)}: firma henüz belli değil` }) as Promise<HTMLInputElement>;

    it('firma belli değilse kutu işaretlenir ve firmasız gider; kutu ile firma birbirini kapatır, kutu kalkınca siparişin firması yeniden önerilir', async () => {
      const istekler = ortam(firmasiz(20), { no: 'ORN-SP-1', firmaId: 7, tedarikciAdi: 'ORN Kaplama' });
      acEkran(<UretimGirisi ara="" />);
      await yaz('ORN-UE-1 OP 20 giden', '50');
      const p = await kontrolEt();
      await waitFor(() => { expect(gonderilen(istekler, '/kontrol')).toEqual([[20, 7, undefined]]); });
      expect((await belliDegil(p, 20)).checked).toBe(false);
      fireEvent.click(await belliDegil(p, 20));
      await waitFor(() => { expect(gonderilen(istekler, '/kontrol')).toEqual([[20, undefined, true]]); });
      expect(p.queryByRole('button', { name: /^OP 20, fason firması/ })).toBeNull();
      fireEvent.click(await belliDegil(p, 20));
      await waitFor(() => { expect(gonderilen(istekler, '/kontrol')).toEqual([[20, 7, undefined]]); });
      expect((await p.findByRole('button', { name: /^OP 20, fason firması/ })).textContent).toContain('ORN Kaplama');
      fireEvent.click(await belliDegil(p, 20));
      await kaydet(p);
      expect(gonderilen(istekler, '/kaydet')).toEqual([[20, undefined, true]]);
    });

    it('üretim emrini düzenleyemeyen kişi gideni yazar: firma seçemez, belli değil diyerek kaydeder', async () => {
      const istekler = ortam(firmasiz(20), null, { ...PLANCI, islemler: PLANCI.islemler.filter((i) => i !== 'uretim-emirleri.duzenle') });
      acEkran(<UretimGirisi ara="" />);
      await yaz('ORN-UE-1 OP 20 giden', '50');
      const p = await kontrolEt();
      const kutu = await belliDegil(p, 20);
      expect(p.queryByRole('button', { name: /^OP 20, fason firması/ })).toBeNull();
      fireEvent.click(kutu);
      await kaydet(p);
      expect(gonderilen(istekler, '/kaydet')).toEqual([[20, undefined, true]]);
    });
  });
});
