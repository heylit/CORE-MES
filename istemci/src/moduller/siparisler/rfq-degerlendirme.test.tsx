import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { OKUYUCU, YAZAR, DEGERLENDIRICI, KARARCI, RFQ, BASLIKLAR_UYGUN, DEGERLENDIRME, KARAR_BEKLEYEN, json, sunucuKur, ac, yazmalar } from './test-ortak.tsx';

// Ön teknik ve GO/NO-GO sekmeleri (dilim 3).

// Testte PDF yerleşik yazı tipiyle basılır (tarayıcıda uygulamayla gelen TTF indirilir).
vi.mock('../../ortak/pdf/yazi-tipi.ts', () => ({ yaziTipleriniYukle: () => Promise.resolve('yerlesik') }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3829 Satış RFQ', () => {
  it('dilim 3: taslakta yazan "Değerlendirmeye gönder" der, onayla komut sürümle gider; değerlendirme ve karar kilitli görünür', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/41/degerlendirmeye-gonder'
      ? json(200, { ...RFQ, durum: 'degerlendirmede', surum: 2 } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    // 3902: taslak RFQ sekmesinde açılır; sonraki aşamaların sekmesi kilitli olduğunu yazar.
    expect((await screen.findByRole('tab', { name: 'RFQ' })).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Ön teknik' }));
    expect(await screen.findByText('RFQ değerlendirmeye gönderilince açılır.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'GO/NO-GO' }));
    expect(screen.getByText('Değerlendirme bitince açılır.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'RFQ' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Değerlendirmeye gönder' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/rfq/41/degerlendirmeye-gonder', govde: { surum: 1 } });
    fireEvent.click(screen.getByRole('tab', { name: 'Ön teknik' }));
    expect(await screen.findByRole('table', { name: 'Kalem değerlendirmesi' })).toBeTruthy();
  });

  it('dilim 3: değerlendirici (siparişleri okumaz) RFQ\'yu açar, değerlendirmeyi yazar; eksikken bitir pasif ve eksikler adıyla yazılı', async () => {
    const DEG = { ...RFQ, durum: 'degerlendirmede' } satisfies RfqAyrintisi;
    const istekler = sunucuKur(DEGERLENDIRICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, DEG);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/on-teknik-yaz') return json(200, { ...DEG, degerlendirme: DEGERLENDIRME, surum: 2 } satisfies RfqAyrintisi);
      return undefined;
    });
    ac('/siparisler/rfq/41');
    // 4054: eksikler soluk ipucu değil, bitir düğmesinin yanındaki uyarı kutusunda, adlarıyla.
    const kutu = (await screen.findByText('Değerlendirmeyi bitirmek için eksik')).closest('[role="status"]') as HTMLElement;
    expect(within(kutu).getByRole('button', { name: 'Geometri ve tolerans seçilmedi' })).toBeTruthy();
    expect(within(kutu).getByRole('button', { name: 'Kalem 1 seçilmedi' })).toBeTruthy();
    expect(within(kutu).getByRole('button', { name: 'Öneri seçilmedi' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Değerlendirmeyi bitir' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'İptal et' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Beklet' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Değerlendir' }));
    // 4001-1 a ve 4001-2 a: pencere açılmaz; kart yerinde forma döner, ön teknik soruları başlığın altındadır.
    const alan = await screen.findByRole('form', { name: 'Ön teknik değerlendirme' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Değerlendirmeyi bitir' })).toBeNull();
    fireEvent.change(within(alan).getByLabelText(/^Malzeme ve temin sonucu/), { target: { value: 'risk' } });
    fireEvent.change(within(alan).getByLabelText(/^Malzeme ve temin notu/), { target: { value: 'Deneme temin uzun' } });
    // Başlık sonucu elle seçilmedikçe altındaki sorunun en kötüsünü izler.
    fireEvent.change(within(alan).getByLabelText(/^Uygun tezgah var mı\?$/), { target: { value: 'engel' } });
    expect((within(alan).getByLabelText(/^Tezgah ve kapasite sonucu/) as HTMLSelectElement).value).toBe('engel');
    fireEvent.change(within(alan).getByLabelText(/^Kalem 1: Deneme Mil 20mm/), { target: { value: 'sartli' } });
    fireEvent.change(within(alan).getByLabelText(/^Tahmini çevrim/), { target: { value: '12,5' } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Ön tekniği kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.yol).toBe('/siparisler/rfq/41/on-teknik-yaz');
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({
      degerlendirme: {
        basliklar: { malzeme: { durum: 'risk', not: 'Deneme temin uzun' }, tezgah: { durum: 'engel', not: null }, geometri: { durum: null, not: null } },
        kalemler: [{ id: 1, yapilabilirlik: 'sartli', not: null }], cevrimDk: '12.5', hazirlikDk: null, oneri: null,
      },
      cevaplar: { 'tezgah-uygun': { deger: 'engel', not: null } }, surum: 1,
    });
  });

  it('dilim 3: karar yetkilisi NO-GO\'da neden seçmeden gönderemez; nedenle karar gövdesi doğru gider', async () => {
    const istekler = sunucuKur(KARARCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, KARAR_BEKLEYEN);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/karar') {
        return json(200, { ...KARAR_BEKLEYEN, durum: 'no-go', karar: { karar: 'no-go', neden: 'kapasite', aciklama: null, veren: 'Deneme Mudur', zaman: '2026-11-29T10:00:00+03:00' }, surum: 2 } satisfies RfqAyrintisi);
      }
      return undefined;
    });
    ac('/siparisler/rfq/41');
    expect(await screen.findByRole('button', { name: 'Karar ver' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kriterleri düzenle' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Karar ver' }));
    // 4001-3 a: kriterler ve karar tek kartta, yerinde; karar onay penceresiyle verilir.
    const alan = await screen.findByRole('form', { name: 'GO / NO-GO' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(alan).getByRole('button', { name: /^NO-GO/ }));
    fireEvent.click(within(alan).getByRole('button', { name: 'NO-GO ver' }));
    expect(await within(alan).findAllByText('NO-GO nedeni seçin.')).not.toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.click(within(alan).getByRole('button', { name: /Kapasite yok/ }));
    fireEvent.click(within(alan).getByRole('button', { name: 'NO-GO ver' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'NO-GO ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/rfq/41/karar', govde: { karar: 'no-go', neden: 'kapasite', aciklama: null, surum: 1 } });
    expect(await screen.findByText('Kapasite yok')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yeniden değerlendir' })).toBeTruthy();
  });

  it('dilim 3: engel varken GO penceresi engelli başlığı adıyla yazar, gerekçesiz GO göndermez; karar kartı değerlendirmenin üstünde; karar yetkisi olmayan "Karar ver" görmez', async () => {
    const ENGELLI = { ...KARAR_BEKLEYEN, degerlendirme: { ...DEGERLENDIRME, basliklar: { ...BASLIKLAR_UYGUN, fason: { durum: 'engel', not: 'Deneme kaplama yok' } } } } satisfies RfqAyrintisi;
    const istekler = sunucuKur(KARARCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, ENGELLI) : undefined));
    ac('/siparisler/rfq/41');
    fireEvent.click(await screen.findByRole('button', { name: 'Karar ver' }));
    // Karar bekleyen RFQ GO/NO-GO sekmesinde açılır; ön teknik sonucu karar kartında da yazılı.
    expect(screen.getByRole('tab', { name: 'GO/NO-GO' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('heading', { name: 'Ön teknik değerlendirme' })).toBeNull();
    expect(screen.getByText('Ön teknik: 5 uygun · 0 risk · 1 engel')).toBeTruthy();
    const alan = await screen.findByRole('form', { name: 'GO / NO-GO' });
    expect(within(alan).getByText(/engel olan başlık var \(Fason ve özel işlem\)/)).toBeTruthy();
    fireEvent.click(within(alan).getByRole('button', { name: /^GO/ }));
    expect((within(alan).getByLabelText(/^Gerekçe/) as HTMLTextAreaElement).required).toBe(true);
    fireEvent.click(within(alan).getByRole('button', { name: 'GO ver' }));
    expect(await within(alan).findAllByText('Gerekçe zorunlu.')).not.toHaveLength(0);
    expect(yazmalar(istekler)).toHaveLength(0);
    cleanup();
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, KARAR_BEKLEYEN) : undefined));
    ac('/siparisler/rfq/41');
    expect(await screen.findByText('Değerlendirme bitti; karar yetkilisinde.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Karar ver' })).toBeNull();
  });

  it('dilim 3: bekleyen RFQ notla görünür, şerit beklediği aşamada; iptal edilen durduğu aşamada durdu', async () => {
    sunucuKur(DEGERLENDIRICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41'
      ? json(200, { ...KARAR_BEKLEYEN, durum: 'beklemede', oncekiDurum: 'karar-bekliyor', beklemeNotu: 'Deneme çizim bekleniyor' } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    expect(await screen.findByText('Beklemede: Deneme çizim bekleniyor')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Devam et' })).toBeTruthy();
    const serit = screen.getByRole('list', { name: 'RFQ aşamaları' });
    expect(within(serit).getAllByRole('listitem')[2]?.getAttribute('aria-current')).toBe('step');
    expect(within(serit).getAllByRole('listitem').map((l) => l.textContent.includes('Beklemede'))).toEqual([false, false, true, false]);
    cleanup();
    sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41'
      ? json(200, { ...KARAR_BEKLEYEN, durum: 'iptal', oncekiDurum: 'karar-bekliyor', iptalNedeni: 'Deneme' } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    const s2 = await screen.findByRole('list', { name: 'RFQ aşamaları' });
    const durdu = within(s2).getAllByRole('listitem').map((l) => l.className.includes('tc-asama-durdu'));
    expect(durdu).toEqual([false, false, true, false]);
    expect(within(s2).getAllByRole('listitem')[2]?.textContent).toContain('İptal edildi');
  });

  // 4054: değerlendirmeyi neyin engellediği kişinin bulunduğu yerde görünür.
  const ENGELLI = {
    ...RFQ, durum: 'degerlendirmede',
    degerlendirme: { ...DEGERLENDIRME, basliklar: { ...BASLIKLAR_UYGUN, tezgah: { durum: 'engel', not: null } } },
    kalemler: RFQ.kalemler.map((k) => ({ ...k, yapilabilirlik: 'yapilabilir' as const })),
  } satisfies RfqAyrintisi;

  it('4054: soru "engel" olunca başlık sorulardan engel olur, not "Bitirmek için gerekli" der; eksik notla kayıt geçer, bildirim eksiği adıyla söyler', async () => {
    const DEG = { ...RFQ, durum: 'degerlendirmede', kalemler: ENGELLI.kalemler } satisfies RfqAyrintisi;
    const istekler = sunucuKur(DEGERLENDIRICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, DEG);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/on-teknik-yaz') return json(200, { ...ENGELLI, surum: 2 } satisfies RfqAyrintisi);
      return undefined;
    });
    ac('/siparisler/rfq/41');
    fireEvent.click(await screen.findByRole('button', { name: 'Değerlendir' }));
    const alan = await screen.findByRole('form', { name: 'Ön teknik değerlendirme' });
    const not = within(alan).getByLabelText(/^Tezgah ve kapasite notu/);
    expect(not.getAttribute('aria-describedby')).toBeNull();
    fireEvent.change(within(alan).getByLabelText(/^Uygun tezgah var mı\?$/), { target: { value: 'engel' } });
    expect((within(alan).getByLabelText(/^Tezgah ve kapasite sonucu/) as HTMLSelectElement).value).toBe('engel');
    const grup = within(alan).getByText('Tezgah ve kapasite', { selector: 'legend' });
    expect(within(grup).getByText('Sorulardan')).toBeTruthy();
    const ipucu = document.getElementById(within(alan).getByLabelText(/^Tezgah ve kapasite notu/).getAttribute('aria-describedby') ?? '');
    expect(ipucu?.textContent).toBe('Bitirmek için gerekli');
    // Elle seçilen sonuç artık sorulardan gelmez; işaret kalkar.
    fireEvent.change(within(alan).getByLabelText(/^Tezgah ve kapasite sonucu/), { target: { value: 'risk' } });
    expect(within(grup).queryByText('Sorulardan')).toBeNull();
    fireEvent.change(within(alan).getByLabelText(/^Tezgah ve kapasite sonucu/), { target: { value: 'engel' } });
    // Risk başlığı ve şartlı kalem de not ister; uygun başlık ve yapılabilir kalem istemez.
    const ipucuMetni = (etiket: RegExp) => document.getElementById(within(alan).getByLabelText(etiket).getAttribute('aria-describedby') ?? '')?.textContent ?? null;
    fireEvent.change(within(alan).getByLabelText(/^Malzeme ve temin sonucu/), { target: { value: 'risk' } });
    expect(ipucuMetni(/^Malzeme ve temin notu/)).toBe('Bitirmek için gerekli');
    fireEvent.change(within(alan).getByLabelText(/^Malzeme ve temin sonucu/), { target: { value: 'uygun' } });
    expect(ipucuMetni(/^Malzeme ve temin notu/)).toBeNull();
    fireEvent.change(within(alan).getByLabelText(/^Kalem 1: Deneme Mil 20mm/), { target: { value: 'sartli' } });
    expect(ipucuMetni(/^Kalem 1 notu/)).toBe('Bitirmek için gerekli');
    fireEvent.change(within(alan).getByLabelText(/^Kalem 1: Deneme Mil 20mm/), { target: { value: 'yapilabilir' } });
    expect(ipucuMetni(/^Kalem 1 notu/)).toBeNull();
    fireEvent.change(within(alan).getByLabelText(/^Malzeme ve temin sonucu/), { target: { value: '' } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Ön tekniği kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(await screen.findByText('Kaydedildi. Bitirmek için eksik: Tezgah ve kapasite notu.')).toBeTruthy();
    // Uyarı kutusundaki eksik formu o alanla açar.
    const kutu = (await screen.findByText('Değerlendirmeyi bitirmek için eksik')).closest('[role="status"]') as HTMLElement;
    expect((screen.getByRole('button', { name: 'Değerlendirmeyi bitir' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tezgah ve kapasite notu' }));
    const yeniden = await screen.findByRole('form', { name: 'Ön teknik değerlendirme' });
    await waitFor(() => expect(document.activeElement).toBe(within(yeniden).getByLabelText(/^Tezgah ve kapasite notu/)));
  });

  it('4054: kalem notu eksiği tıklanınca form o kalemin notuna odaklanır', async () => {
    const KALEM = { ...ENGELLI, degerlendirme: DEGERLENDIRME, kalemler: RFQ.kalemler.map((k) => ({ ...k, yapilabilirlik: 'sartli' as const })) } satisfies RfqAyrintisi;
    sunucuKur(DEGERLENDIRICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, KALEM) : undefined));
    ac('/siparisler/rfq/41');
    const kutu = (await screen.findByText('Değerlendirmeyi bitirmek için eksik')).closest('[role="status"]') as HTMLElement;
    fireEvent.click(within(kutu).getByRole('button', { name: 'Kalem 1 notu' }));
    const alan = await screen.findByRole('form', { name: 'Ön teknik değerlendirme' });
    await waitFor(() => expect(document.activeElement).toBe(within(alan).getByLabelText(/^Kalem 1 notu/)));
  });

  it('4054: GO / NO-GO sekmesi değerlendirmedeki RFQ\'nun eksiklerini listeler, Ön teknik bağlantısı sekmeyi açar; eksik kalmayınca bitir açılır ve karar verilir', async () => {
    let rfq: RfqAyrintisi = ENGELLI;
    sunucuKur(KARARCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, rfq);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/degerlendirmeyi-bitir') return json(200, { ...KARAR_BEKLEYEN, surum: 3 } satisfies RfqAyrintisi);
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=go-no-go');
    const kutu = (await screen.findByText('Değerlendirme bitmedi; eksik:')).closest('[role="status"]') as HTMLElement;
    expect(within(kutu).getByText('Tezgah ve kapasite notu')).toBeTruthy();
    expect(screen.queryByText('Değerlendirme bitince açılır.')).toBeNull();
    fireEvent.click(within(kutu).getByRole('button', { name: 'Ön teknik sekmesine git' }));
    expect((await screen.findByRole('tab', { name: 'Ön teknik' })).getAttribute('aria-selected')).toBe('true');
    cleanup();

    rfq = { ...ENGELLI, degerlendirme: DEGERLENDIRME };
    ac('/siparisler/rfq/41?sekme=go-no-go');
    expect(await screen.findByText('Değerlendirme bitirilmedi; Ön teknik sekmesinde \'Değerlendirmeyi bitir\'e basın.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ön teknik sekmesine git' }));
    const bitir = await screen.findByRole('button', { name: 'Değerlendirmeyi bitir' });
    expect((bitir as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText('Değerlendirmeyi bitirmek için eksik')).toBeNull();
    fireEvent.click(bitir);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Bitir ve karara gönder' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'GO/NO-GO' }));
    expect(await screen.findByRole('button', { name: 'Karar ver' })).toBeTruthy();
  });

  it('4056: düzenleme açıkken sekme değişince girilenler kaybolmaz; sekmelerin üstü kaydedilmemiş düzenlemeyi söyler', async () => {
    sunucuKur(DEGERLENDIRICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, ENGELLI) : undefined));
    ac('/siparisler/rfq/41');
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    const alan = await screen.findByRole('form', { name: 'Ön teknik değerlendirme' });
    fireEvent.change(within(alan).getByLabelText(/^Tezgah ve kapasite notu/), { target: { value: 'Deneme fikstür gerekli' } });
    fireEvent.click(screen.getByRole('tab', { name: 'GO/NO-GO' }));
    expect(await screen.findByText('Kaydedilmemiş düzenleme: Ön teknik değerlendirme. Girdikleriniz duruyor.')).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Ön teknik değerlendirme' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'RFQ' }));
    fireEvent.click(screen.getByRole('button', { name: 'Düzenlemeye dön' }));
    const geri = await screen.findByRole('form', { name: 'Ön teknik değerlendirme' });
    expect((within(geri).getByLabelText(/^Tezgah ve kapasite notu/) as HTMLInputElement).value).toBe('Deneme fikstür gerekli');
    expect(screen.queryByText(/^Kaydedilmemiş düzenleme/)).toBeNull();
  });
});
