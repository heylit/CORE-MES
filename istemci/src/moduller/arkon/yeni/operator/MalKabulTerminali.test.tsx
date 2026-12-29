import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { cihazYazicisiKaydet } from '../../../etiket-merkezi/disari.ts';
import { adet, bas, buyukSayi, hal, ileti, isNo, listeHazir, olcu, tus, tusYok } from './depo-deneme.ts';
import { sayimEklenir } from './DepoTerminali.tsx';
import { MalKabulTerminali, adetKalani } from './MalKabulTerminali.tsx';

// Mal kabul ortak iş ekranının düzeninde; büyük tuş Kabul +1 sayar, İşi bitir tek kayıt yazar; firmada kalandan fazlası yazarken sorulur (4827). Değerler uydurmadır.
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const json = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });
const satir = (id: number, kalemAdi: string, malzemeTur: string, ek: Record<string, unknown> = {}) => ({
  id, siparisNo: `ORN-S-${String(id)}`, talepNo: '', tedarikciAdi: 'ORN Fason', malzemeId: id, malzemeTur, kalemAdi, miktar: '3.000', kalanMiktar: '3.000', birim: 'adet', beklenenTeslim: null, ...ek,
});
const IS = { isEmriId: 77, emirNo: 'ORN-UE-1', opNo: 20, adim: 'Isıl işlem', gonderilen: 5, donen: 1, hurda: 1, donenKart: { malzemeId: 960, kod: 'ORN-FL-K', ad: 'Flanş ısıl', birim: 'adet' }, statulu: false, donusYolu: 'gkk' as const };
const BELGE = { id: 12, no: 'MK-000012', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-11-03T10:00:00+03:00', kisiAd: 'D', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null };

type Isleyici = (yol: string, govde: unknown) => Response | null;
function ac(dar = false, islemler: string[] = ['stok.giris'], ek: Isleyici = () => null) {
  const istekler: { yol: string; yontem: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
    const yol = String(adres).replace(/^.*\/api/, '');
    const govde = s?.body ? JSON.parse(String(s.body)) : null;
    istekler.push({ yol, yontem: s?.method ?? 'GET', govde });
    const o = ek(yol, govde);
    if (o) return o;
    if (yol.endsWith('/oturum')) return json({ kullanici: { id: 3, ad: 'ORN Depocu', islemler } });
    if (yol.startsWith('/stok/acik-siparis-satirlari')) return json({ satirlar: [satir(41, 'ORN Flanş', 'hizmet', { isEmriId: 77, emirNo: 'ORN-UE-1' }), satir(31, 'ORN Çubuk', 'hammadde')] });
    if (yol.startsWith('/stok/konumlar')) return json({ satirlar: [{ id: 5, kod: 'FSN-1', tur: 'fason', ad: null }], toplam: 1 });
    if (yol.startsWith('/stok/fason-isleri')) return json({ isler: [IS] });
    if (yol === '/stok/mal-kabul') return json({ belge: BELGE, hareketIdler: [1] });
    return json({}, 404);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}>
    <BildirimSaglayici><MemoryRouter><div className="tc-ay1"><MalKabulTerminali dar={dar} yan={!dar} /></div></MemoryRouter></BildirimSaglayici>
  </QueryClientProvider>);
  return Object.assign(istekler, { istemci });
}
const LISTE = 'Bekleyen kabuller';
const KAYIT = 'arkon:depo:kabul';
const posts = (l: { yontem: string }[]) => l.filter((i) => i.yontem === 'POST');
const satinAlma = async (no = /ORN-S-31/) => { fireEvent.click(within(await listeHazir(LISTE)).getByRole('button', { name: no })); };

describe('mal kabul terminali (3388 a)', () => {
  it('satın almada adet hedefi yalnız adet birimli tam sayı kalandır; başka birimde yoktur', () => {
    expect(adetKalani('5.000', 'adet')).toBe(5);
    expect(adetKalani('5', 'Adet')).toBe(5);
    expect(adetKalani('2.500', 'kg')).toBeNull();
    expect(adetKalani('2.500', 'adet')).toBeNull();
  });
  it('sayım hedefi aşmaz; hedef bilinmiyorsa sınır yoktur', () => {
    expect(sayimEklenir(2, 3)).toBe(true);
    expect(sayimEklenir(3, 3)).toBe(false);
    expect(sayimEklenir(500, null)).toBe(true);
  });

  it('başlat, say, hedef dolunca bitir: büyük tuş aynı yerde; ret tuşu yok (ret GKK işidir); fazlası Düzelt\'ten sayılır (4827), Bitir tek kayıt yazar', async () => {
    const istekler = ac();
    expect(within(await listeHazir(LISTE)).getAllByRole('button')).toHaveLength(2);
    expect(isNo()).toBe('ORN-UE-1');
    expect(tusYok('Kabul +1')).toBe(true);
    await bas('Kabulü başlat');
    expect(hal()).toBe('Kabulde');
    // Firmada 5 - 1 - 1 = 3 adet. Hedef dolunca aynı yerdeki tuş bitirir: üçüncüden sonraki dokunuş sayılmaz, kayıt da açmaz.
    await bas('Kabul +1', 3);
    const dolu = tus('Hedef doldu, işi bitir, basılı tutun');
    expect(dolu.disabled).toBe(true);
    fireEvent.click(dolu);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect([buyukSayi(), adet('Kalan'), adet('Toplam')]).toEqual(['3', '0', '3']);
    expect(tusYok(/Ret/)).toBe(true);
    await bas('Düzelt');
    await bas('Kabul +1');
    expect(buyukSayi()).toBe('4');
    expect(posts(istekler)).toHaveLength(0);
    await bas(/işi bitir/, 2);
    const p = await screen.findByRole('dialog', { name: 'Fason dönüşünü bitir' });
    const yaz = within(p).getByRole('button', { name: /Kabulü yaz/ });
    fireEvent.click(yaz);
    fireEvent.click(yaz);
    await waitFor(() => expect(posts(istekler)).toHaveLength(1));
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ tur: 'satin_alma', satirlar: [{ malzemeId: 960, miktar: '4', parti: null, siparisSatirId: 41, fasonIsi: { isEmriId: 77 }, ambalaj: null }] });
    // Ekran sıradaki işe geçer; yazılan kaydın sonucu orada, biten işin numarasıyla okunur.
    await waitFor(() => expect(isNo()).toBe('ORN-S-31'));
    expect(ileti()).toMatch(/^ORN-UE-1 · .*4 adet karantinaya girdi/);
  });

  it('sayım yokken bitirmek "malzeme dönmedi" yolunu açar; kayıt kendiliğinden yazılmaz', async () => {
    const istekler = ac();
    await listeHazir(LISTE);
    await bas('Kabulü başlat');
    await bas(/İşi bitir/, 2);
    expect(await screen.findByRole('dialog', { name: 'Fason dönüşünü bitir' })).toBeTruthy();
    expect(posts(istekler)).toHaveLength(0);
  });

  it('4827: Düzelt\'teki Kabul −1 yanlış basılan artıyı geri alır, sıfırın altına inmez', async () => {
    ac();
    await listeHazir(LISTE);
    await bas('Kabulü başlat');
    await bas('Kabul +1', 2);
    await bas('Düzelt');
    expect(tusYok(/^Geri al/)).toBe(false);
    await bas('Kabul eksi bir');
    // Son dokunuş artık eksiltmedir: "Geri al" eski artıyı ikinci kez almaz.
    expect([buyukSayi(), tusYok(/^Geri al/)]).toEqual(['1', true]);
    await bas('Kabul eksi bir');
    expect(buyukSayi()).toBe('0');
    expect(tus('Kabul eksi bir').disabled).toBe(true);
  });

  it('Geri al yalnız son dokunuşu ve yalnız kendi işini geri alır; toplu girişten sonra görünmez', async () => {
    ac(false, ['stok.giris'], (yol) => (yol.startsWith('/stok/fason-isleri') ? json({ isler: [{ ...IS, gonderilen: 42 }] }) : null));
    const liste = await listeHazir(LISTE);
    await bas('Kabulü başlat');
    await bas('Kabul +1', 2);
    await bas('Geri al: Kabul +1');
    expect(buyukSayi()).toBe('1');
    expect(tusYok(/^Geri al/)).toBe(true);
    await bas('Kabul +1');
    fireEvent.click(within(liste).getByRole('button', { name: /ORN-S-31/ }));
    expect(tusYok(/^Geri al/)).toBe(true);
    fireEvent.click(within(liste).getByRole('button', { name: /ORN-UE-1/ }));
    expect(buyukSayi()).toBe('2');
    expect(tusYok(/^Geri al/)).toBe(true);
    await bas('Kabul +1');
    await bas('Toplu giriş');
    const p = await screen.findByRole('dialog', { name: 'Toplu giriş' });
    fireEvent.change(within(p).getByLabelText('Toplu kabul'), { target: { value: '10' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    expect(buyukSayi()).toBe('13');
    expect(tusYok(/^Geri al/)).toBe(true);
  });

  it('Geri al durdurunca kalkar, devam edince dönmez; iş başka cihazda bitip sıradaki iş gelince o işe geçmez', async () => {
    let bitti = false;
    const istemci = ac(false, ['stok.giris'], (yol) => (yol.startsWith('/stok/acik-siparis-satirlari')
      ? json({ satirlar: [...(bitti ? [] : [satir(41, 'ORN Flanş', 'hizmet', { isEmriId: 77, emirNo: 'ORN-UE-1' })]), satir(42, 'ORN Burç', 'hizmet', { isEmriId: 78, emirNo: 'ORN-UE-2' })] })
      : yol.startsWith('/stok/fason-isleri') ? json({ isler: [IS, { ...IS, isEmriId: 78, emirNo: 'ORN-UE-2' }] }) : null)).istemci;
    const liste = await listeHazir(LISTE);
    const sec = (no: RegExp) => { fireEvent.click(within(liste).getByRole('button', { name: no })); };
    sec(/ORN-UE-2/);
    await bas('Kabulü başlat');
    await bas('Kabul +1');
    await bas('Durdur');
    expect(tusYok(/^Geri al/)).toBe(true);
    await bas('Devam et');
    expect([buyukSayi(), tusYok(/^Geri al/)]).toEqual(['1', true]);
    sec(/ORN-UE-1/);
    await bas('Kabulü başlat');
    await bas('Kabul +1');
    expect(tusYok(/^Geri al/)).toBe(false);
    bitti = true;
    await act(() => istemci.invalidateQueries());
    await waitFor(() => expect(isNo()).toBe('ORN-UE-2'));
    expect([hal(), buyukSayi(), tusYok(/^Geri al/)]).toEqual(['Kabulde', '1', true]);
  });

  it('firmadaki adet sıfır görünürken hedef yoktur: sayım açık kalır, "Hedef doldu" yazmaz', async () => {
    ac(false, ['stok.giris'], (yol) => (yol.startsWith('/stok/fason-isleri') ? json({ isler: [{ ...IS, gonderilen: 2 }] }) : null));
    await listeHazir(LISTE);
    await bas('Kabulü başlat');
    await bas('Kabul +1', 2);
    expect([buyukSayi(), adet('Kalan'), adet('Toplam')]).toEqual(['2', '—', '—']);
    expect(tusYok(/Hedef doldu/)).toBe(true);
  });

  it('4827: stokta görünmeyen adet açıkta kalınca iş bu cihazda Tamamlandı olmaz, sıraya döner', async () => {
    const kalem = { satir: 0, isEmriId: 77, emirNo: 'ORN-UE-1', opNo: 20, firmaAd: null, firmada: 3, girilen: 3, islenecek: 2, fazla: 0, tasinmamis: 1 };
    ac(false, ['stok.giris'], (yol) => (yol === '/stok/mal-kabul' ? json({ belge: BELGE, hareketIdler: [1], fasonFazlalari: [kalem] }) : null));
    await listeHazir(LISTE);
    await bas('Kabulü başlat');
    await bas('Kabul +1', 3);
    await bas(/Hedef doldu/, 2);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Fason dönüşünü bitir' })).getByRole('button', { name: /Kabulü yaz/ }));
    expect(await screen.findByText(/1 adet firmada açık kaldı/)).toBeTruthy();
    expect([isNo(), hal(), buyukSayi()]).toEqual(['ORN-UE-1', 'Başlamadı', '0']);
    expect(tusYok(/^Geri al/)).toBe(true);
    expect(screen.queryByText('Tamamlandı')).toBeNull();
  });

  it('5416: kabulün uyarısı sıradaki işe geçince de, liste boşalınca da uyarı rengindedir', async () => {
    const UYARI = 'Araç bu malı almaya gidecek görünüyor (ORN Kamyonet).';
    const fason = satir(41, 'ORN Flanş', 'hizmet', { isEmriId: 77, emirNo: 'ORN-UE-1' });
    for (const kalan of [[satir(31, 'ORN Çubuk', 'hammadde')], []]) {
      cleanup();
      localStorage.clear();
      let yazildi = false;
      ac(false, ['stok.giris'], (yol) => {
        if (yol === '/stok/mal-kabul') { yazildi = true; return json({ belge: BELGE, hareketIdler: [1], uyarilar: [UYARI] }); }
        return yol.startsWith('/stok/acik-siparis-satirlari') ? json({ satirlar: yazildi ? kalan : [fason, ...kalan] }) : null;
      });
      await listeHazir(LISTE);
      await bas('Kabulü başlat');
      await bas('Kabul +1', 3);
      await bas(/Hedef doldu/, 2);
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Fason dönüşünü bitir' })).getByRole('button', { name: /Kabulü yaz/ }));
      await waitFor(() => expect(screen.queryByText('ORN Flanş')).toBeNull());
      expect((await screen.findByText(new RegExp('almaya gidecek görünüyor'))).closest('.tc-ie-not')?.hasAttribute('data-uyari')).toBe(true);
    }
  });

  it('sayım cihazda saklanır; önceki sürümde duraklatılmış iş sayısıyla gelir, "Devam et" ile sürer', async () => {
    ac();
    await listeHazir(LISTE);
    await bas('Kabulü başlat');
    await bas('Kabul +1');
    const kayit = JSON.parse(localStorage.getItem(KAYIT)!) as Record<string, { durum: string }>;
    cleanup();
    ac();
    await listeHazir(LISTE);
    expect([hal(), buyukSayi()]).toEqual(['Kabulde', '1']);
    cleanup();
    localStorage.setItem(KAYIT, JSON.stringify(Object.fromEntries(Object.entries(kayit).map(([a, k]) => [a, { ...k, durum: 'paused' }]))));
    ac();
    await listeHazir(LISTE);
    expect([hal(), buyukSayi()]).toEqual(['Duraklatıldı', '1']);
    expect(tusYok(/Duraklat$/)).toBe(true);
    await bas('Devam et');
    await bas('Kabul +1');
    expect(buyukSayi()).toBe('2');
  });

  it('satın almada sayım ve "İşi bitir" yoktur; "Kabul et" Stok\'un kabulünü açar, büyük sayı siparişin kalanıdır', async () => {
    ac();
    await satinAlma();
    await bas('Kabulü başlat');
    expect([tusYok('Kabul +1'), tusYok(/İşi bitir/), tusYok('Düzelt'), tusYok('Toplu giriş'), tusYok(/^Etiket bas/)]).toEqual([true, true, true, true, true]);
    expect([buyukSayi(), adet('Siparişte'), adet('Gelen')]).toEqual(['3adet', '3 adet', '0 adet']);
    await bas('Kabul et');
    const p = await screen.findByRole('dialog', { name: 'Mal kabul' });
    expect(within(p).getAllByLabelText(/^Kod/).length).toBeGreaterThan(0);
    cleanup();
    ac();
    await satinAlma();
    await bas('Durdur');
    expect(hal()).toBe('Duruş');
    expect([tusYok('Devam et'), tusYok(/İşi bitir/)]).toEqual([false, true]);
  });

  it('satın alma miktarı birimiyle ve yuvarlanmadan yazar: Gelen ile Beklenen siparişi tamamlar', async () => {
    ac(false, ['stok.giris'], (yol) => (yol.startsWith('/stok/acik-siparis-satirlari') ? json({ satirlar: [satir(31, 'ORN Çubuk', 'hammadde', { miktar: '1500.000', kalanMiktar: '1250.500', birim: 'kg' }), satir(32, 'ORN Lama', 'hammadde', { miktar: '12.500', kalanMiktar: '12.500', birim: 'kg' })] }) : null));
    await satinAlma();
    expect([buyukSayi(), adet('Siparişte'), adet('Gelen')]).toEqual(['1.250,5kg', '1.500 kg', '249,5 kg']);
    await satinAlma(/ORN-S-32/);
    expect([buyukSayi(), adet('Siparişte'), adet('Gelen')]).toEqual(['12,5kg', '12,5 kg', '0 kg']);
  });

  it('telefonda Kabul +1 alttaki eylem çubuğunda, Kabul −1 onun üstündeki Düzelt\'te; görünümler İşim, Sıradaki, Bilgi', async () => {
    ac(true);
    await screen.findByRole('heading', { name: 'ORN-UE-1' });
    const cubuk = screen.getByRole('group', { name: 'İş eylemleri' });
    expect(within(cubuk).getByRole('button', { name: 'Kabulü başlat' })).toBeTruthy();
    await bas('Kabulü başlat');
    expect(within(cubuk).getAllByRole('button').map((b) => b.textContent)).toEqual(['Durdur', 'Kabul +1']);
    await bas('Kabul +1');
    await bas('Düzelt');
    await bas('Kabul eksi bir');
    expect(buyukSayi()).toBe('0');
    const nav = screen.getByRole('navigation', { name: 'Terminal görünümleri' });
    expect(within(nav).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['İşim', 'Sıradaki', 'Bilgi']);
    fireEvent.click(within(nav).getByRole('button', { name: 'Bilgi' }));
    expect(screen.getByRole('list', { name: 'Adımlar' }).textContent).toContain('Dönen malzemeyi doğrula');
  });

  it('yüklenirken iş ve tuş yoktur; liste okunamayınca "Yenile" yeniden okur', async () => {
    let bozuk = true;
    ac(false, ['stok.giris'], (yol) => (bozuk && yol.startsWith('/stok/acik-siparis-satirlari') ? json({ kod: 'HATA', mesaj: 'Okunamadı' }, 500) : null));
    expect(hal()).toBe('Yükleniyor');
    expect(screen.queryByRole('group', { name: 'İş durumu' })).toBeNull();
    await waitFor(() => expect(hal()).toBe('Okunamadı'));
    bozuk = false;
    fireEvent.click(screen.getAllByRole('button', { name: /Yenile|Yeniden dene/ })[0]!);
    await waitFor(() => expect(isNo()).toBe('ORN-UE-1'));
  });

  it('3584: mal kabulde Başlat refakat kartı ya da başka kart istemez; pencere açılmaz, istek gitmez', async () => {
    const istekler = ac();
    await satinAlma();
    const once = istekler.length;
    await bas('Kabulü başlat');
    expect(hal()).toBe('Kabulde');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(istekler.slice(once).filter((i) => i.yontem !== 'GET' || /kart/.test(i.yol))).toEqual([]);
  });

  it('3584 iş kartı: satın almada termin ve kalan, fasonda sayılan ve firmadaki adet', async () => {
    ac();
    const kartlar = within(await listeHazir(LISTE)).getAllByRole('button').map((l) => l.textContent);
    expect(kartlar[0]).toContain('0 / 3 adet');
    expect(kartlar[1]).toContain('3 adet');
    expect(kartlar.every((k) => k?.includes('Termin —'))).toBe(true);
    expect(olcu('Adım')).toBe('Op 20 Isıl işlem');
  });
});

// 3584 a: kapı çıkışta. Kabul kartsız başlar; kabulden sonra lot etiketi tek dokunuşla basılır, basılmayan "Etiket bekliyor" kalır.
describe('mal kabulde etiket kapısı (3584)', () => {
  const OZET = { id: 31, tur: 'hammadde', kod: 'ORN-HM-31', ad: 'ORN Çubuk', onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' };
  const LOT = { yaziciId: 4, yaziciAd: 'ORN Depo yazıcısı', sablonAnahtar: 'malzeme-etiketi-100x50', sablonAd: 'Lot 100x50' };
  const kabulSatiri = (yerler: unknown[]) => ({ satirlar: [{ malKabulId: 12, partiId: 70, lotNo: 'ORN-LT-70', yerler }], toplam: 1, sayfa: 1, sayfaBoyu: 100 });
  const kabulEt = async () => {
    await satinAlma();
    await bas('Kabulü başlat');
    await bas('Kabul et');
    const p = await screen.findByRole('dialog', { name: 'Mal kabul' });
    // Okutma yok: ekrandaki sipariş satırının malzemesi kimlikle açılır, satır seçili gelir.
    fireEvent.change(await within(p).findByLabelText(/^Sayılan miktar/), { target: { value: '3' } });
    const gonder = within(p).getByRole('button', { name: 'Mal kabul alanına teslim al' }) as HTMLButtonElement;
    await waitFor(() => expect(gonder.disabled).toBe(false));
    fireEvent.click(gonder);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mal kabul' })).toBeNull());
  };
  const rozet = () => document.querySelector('.tc-ie-kimlik strong')?.textContent ?? null;
  const etiketTusu = () => screen.getByRole('button', { name: /^Etiket bas/ }) as HTMLButtonElement;
  const kodCoz: Isleyici = (yol) => (yol === '/stok/malzemeler/31/ozet' ? json({ ozet: OZET }) : null);

  it('yazıcı yokken: kabulden sonra pencere kapanır, ileti nedeni öne alır (K1), tuş pasif ve bekleyen sayısı ile lot kodunu taşır (K2), rozet çıkar', async () => {
    ac(false, ['stok.giris'], (yol, g) => kodCoz(yol, g) ?? (yol.startsWith('/stok/mal-kabul-satirlari') ? json(kabulSatiri([{ konumId: 1 }])) : null));
    await kabulEt();
    expect(ileti()).toBe("Kabul edildi · Etiket basma yetkisi yok; etiket Basılacaklar'da bekler");
    await waitFor(() => expect(etiketTusu().getAttribute('aria-label')).toBe('Etiket bas · 1 bekliyor · ORN-LT-70'));
    expect(etiketTusu().disabled).toBe(true);
    expect(rozet()).toBe('Etiket bekliyor');
    // Başka dokunuş iletiyi silse de neden ileti satırında kalır (kapalı nedeninden önce).
    await bas('Kabul et');
    fireEvent.click(within(await screen.findByRole('dialog')).getAllByRole('button').find((b) => /Kapat/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))!);
    expect(ileti()).toBe("Etiket basma yetkisi yok; etiket Basılacaklar'da bekler");
  });

  it('varsayılan yazıcı varken tek dokunuş bekleyenlerin hepsini basar, sayı düşer, rozet söner; hata olursa kabul geçerli kalır ve sayı düşmez', async () => {
    cihazYazicisiKaydet('lot', LOT);
    let sonuc: 'gonderildi' | 'hata' = 'hata';
    const istekler = ac(false, ['stok.giris', 'etiket-merkezi.bas'], (yol, g) => kodCoz(yol, g)
      ?? (yol.startsWith('/stok/mal-kabul-satirlari') ? json(kabulSatiri([{ konumId: 1 }])) : null)
      ?? (yol === '/etiket-merkezi/sablonlar/malzeme-etiketi-100x50/bas' ? json({ baskiId: 5, sonuc, ileti: sonuc === 'hata' ? 'Kâğıt bitti' : null }) : null));
    await kabulEt();
    expect(ileti()).toBe("Kabul edildi · Etiket bas'a dokunun");
    const kabul = istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')!.govde as { satirlar: { malzemeId: number; siparisSatirId: number }[] };
    expect(kabul.satirlar[0]).toMatchObject({ malzemeId: 31, siparisSatirId: 31, miktar: '3' });
    expect(istekler.some((i) => i.yol.startsWith('/stok/kod-coz'))).toBe(false);
    await waitFor(() => expect(etiketTusu().disabled).toBe(false));
    fireEvent.click(etiketTusu());
    await waitFor(() => expect(ileti()).toBe('Etiket basılamadı; kabul geçerli, etiket bekliyor'));
    expect(etiketTusu().getAttribute('aria-label')).toBe('Etiket bas · 1 bekliyor · ORN-LT-70');
    sonuc = 'gonderildi';
    await waitFor(() => expect(etiketTusu().disabled).toBe(false));
    fireEvent.click(etiketTusu());
    await waitFor(() => expect(tusYok(/^Etiket bas/)).toBe(true));
    expect(istekler.filter((i) => i.yol.endsWith('/bas')).map((i) => i.govde)).toEqual([
      { yaziciId: 4, adet: 1, kayit: { tur: 'mal-kabul', idler: [12] } }, { yaziciId: 4, adet: 1, kayit: { tur: 'mal-kabul', idler: [12] } },
    ]);
    expect(rozet()).toBeNull();
  });

  it('5416: satın alma kabulünün uyarısı iletide, uyarı renginde yazar', async () => {
    const UYARI = 'Araç bu malı almaya gidecek görünüyor (ORN Kamyonet).';
    ac(false, ['stok.giris', 'etiket-merkezi.bas'], (yol, g) => kodCoz(yol, g) ?? (yol === '/stok/mal-kabul' ? json({ belge: BELGE, hareketIdler: [1], uyarilar: [UYARI] }) : null));
    await kabulEt();
    expect(ileti()).toContain(UYARI);
    expect(document.querySelector('.tc-ie-not[data-uyari], [data-ton="kotu"]')).not.toBeNull();
  });

  it('Y4: malzemesi tanımlı olmayan satırda pencere okutmayı zorunlu söyler; tanımlıda okutma isteğe bağlı', async () => {
    ac(false, ['stok.giris'], (yol, g) => kodCoz(yol, g) ?? (yol.startsWith('/stok/acik-siparis-satirlari') ? json({ satirlar: [satir(31, 'ORN Çubuk', 'hammadde'), satir(32, 'ORN Kalem', 'hammadde', { malzemeId: null })] }) : null));
    await satinAlma(/ORN-S-32/);
    await bas('Kabulü başlat');
    await bas('Kabul et');
    const p = await screen.findByRole('dialog', { name: 'Mal kabul' });
    expect(p.textContent).toContain('Bu satırın malzemesi tanımlı değil: malzemenin kodunu okutun.');
    expect(within(p).queryByLabelText(/^Sayılan miktar/)).toBeNull();
  });

  it('R1: kayıt cihazda kalır; lot stoktan çıkınca rozet söner, 31 günlük kabul Basılacaklar listesinde olmasa da bekler', async () => {
    const yaz = (gunOnce: number) => localStorage.setItem('arkon:depo:kabul-etiketleri', JSON.stringify([{ belgeId: 12, belgeNo: 'MK-000012', zaman: Date.now() - gunOnce * 86_400_000 }]));
    const bekleyenler = () => json({ gun: 30, bekleyenler: [] });
    yaz(31);
    ac(false, ['stok.giris', 'etiket-merkezi.oku'], (yol) => (yol.startsWith('/stok/mal-kabul-satirlari') ? json(kabulSatiri([{ konumId: 1 }])) : yol === '/etiket-merkezi/bekleyenler' ? bekleyenler() : null));
    await satinAlma();
    await waitFor(() => expect(etiketTusu().getAttribute('aria-label')).toBe('Etiket bas · 1 bekliyor · ORN-LT-70'));
    cleanup();
    // Lot stokta değil: kayıt düşer.
    ac(false, ['stok.giris'], (yol) => (yol.startsWith('/stok/mal-kabul-satirlari') ? json(kabulSatiri([])) : null));
    await satinAlma();
    await waitFor(() => expect(tusYok(/^Etiket bas/)).toBe(true));
    await waitFor(() => expect(localStorage.getItem('arkon:depo:kabul-etiketleri')).toBeNull());
  });
});
