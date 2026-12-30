import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ESKI_SURUM_ILETISI, ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import type { OperasyonTipleriCevabi, SurumluOperasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { Istasyonlar } from './Istasyonlar.tsx';
import {
  bitti, cip, csvYakala, goster, gruplar, hucre, hucreAc, hucreDugmesi, hucreYaz, menu, OKUYUCU, POSTLAR, reddet, satirBul, satirlar, sunucuKur, YONETICI, type Cagri,
} from './test-ortak.tsx';
import { ESKI_SURUM_UYARISI } from './tesisVerisi.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ADRES = '/istasyonlar/operasyon-tipleri';
const LISTE = '/operasyon-tipleri?pasifler=true';
const tip = (id: number, kod: string, ad: string, grup: SurumluOperasyonTipi['grup'], d: Partial<SurumluOperasyonTipi> = {}): SurumluOperasyonTipi => ({
  id, kod, ad, grup, aktif: true, surum: 2, kisaltma: kod.slice(0, 3), varsayilanAyarDk: '10.00', varsayilanBirimDk: '1.5000', varsayilanIstasyonId: null, ...d,
});
const TIPLER = {
  operasyonTipleri: [
    tip(3, 'OLC', 'Ölçüm', 'KAL', { varsayilanBirimDk: null, zorunluBelgeler: ['Malzeme sertifikası', 'Test raporu'] }),
    tip(1, 'TRN', 'Torna', 'TAL', { surum: 3, varsayilanAyarDk: '30.00', varsayilanBirimDk: '2.5000', varsayilanIstasyonId: 10 }),
    tip(2, 'FRZ', 'Freze', 'TAL'),
    tip(4, 'ESK', 'Eski İşlem', 'KAL', { aktif: false }),
  ],
} satisfies OperasyonTipleriCevabi;
// Rota yalnız aktif tipleri ve kullanımını verir: pasif tipin kullanımı bilinmez.
const ROTA = { operasyonTipleri: [{ id: 1, kullanim: 4 }, { id: 2, kullanim: 0 }, { id: 3, kullanim: 0 }] };
const ek = { [LISTE]: TIPLER, '/rota/secenekler': ROTA };
const ac = async (kullanici = YONETICI, veri: Record<string, unknown> = ek, sorgu = ''): Promise<Cagri[]> => {
  const cagrilar = sunucuKur(kullanici, veri);
  goster(<Istasyonlar />, `${ADRES}${sorgu}`);
  await screen.findByRole('table', { name: 'Operasyon tipleri' });
  return cagrilar;
};
const pencereAc = async (k: string) => { fireEvent.click(await satirBul(k)); return screen.findByRole('dialog'); };
const duzenle = () => { fireEvent.click(screen.getByRole('button', { name: 'Düzenle' })); };
const guncelle = (id: number) => `/operasyon-tipleri/${String(id)}/guncelle`;

describe('operasyon tipleri tablosu (5359)', () => {
  it('tipler grup başlığının altında; süre, istasyon, belge ve kullanım satırda; pasifler kendi süzgecinde', async () => {
    await ac(OKUYUCU);
    expect(satirlar()).toEqual(['1', '2', '3']);
    expect(gruplar()).toEqual([expect.stringContaining('Talaşlı imalat'), expect.stringContaining('Kalite kontrol')]);
    expect(hucre('1', 'hazirlik').textContent).toBe('30');
    expect(hucre('1', 'birim').textContent).toBe('2,5');
    expect(hucre('1', 'istasyon').textContent).toBe('T-01 Torna Bir');
    expect(hucre('3', 'belge').textContent).toBe('Malzeme sertifikası +1');
    expect(hucre('3', 'birim').textContent).toBe('—Girilmemiş');
    fireEvent.click(cip(/Birim süresi yok 1/)!);
    expect(satirlar()).toEqual(['3']);
    fireEvent.click(cip(/Pasif 1/)!);
    expect(satirlar()).toEqual(['4']);
  });

  it('okuyucuda ekleme, düzenleme ve satır açma yok', async () => {
    await ac(OKUYUCU);
    expect(screen.queryByRole('button', { name: 'Yeni operasyon tipi' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(document.querySelector('.tc-tablo-secilir')).toBeNull();
  });

  it('arama büyük-küçük harf gözetmez; uyan yoksa ileti ve "Süzgeci temizle" çıkar', async () => {
    await ac(OKUYUCU);
    const ara = (deger: string) => { fireEvent.change(screen.getByLabelText('Operasyon tipleri içinde ara'), { target: { value: deger } }); };
    ara('ölç');
    expect(satirlar()).toEqual(['3']);
    ara('yok böyle');
    expect(screen.getByText('Aramaya ve süzgece uyan kayıt yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    expect(satirlar()).toEqual(['1', '2', '3']);
  });

  it('T17: kullanım adım sayısıyla yazar; bilinmeyen "Bilinmiyor"dur; rota okunamazsa "Rotada yok" süzgeci sayı uydurmaz', async () => {
    await ac(OKUYUCU);
    expect(hucre('1', 'kullanim').textContent).toBe('4 adım');
    fireEvent.click(cip(/Rotada yok 2/)!);
    expect(satirlar()).toEqual(['2', '3']);
    cleanup();
    await ac(OKUYUCU, ek, '?suzgec=pasif');
    expect(hucre('4', 'kullanim').textContent).toBe('Bilinmiyor');
    cleanup();
    sunucuKur(OKUYUCU, ek);
    reddet('/rota/secenekler', {}, 403);
    goster(<Istasyonlar />, ADRES);
    await satirBul('1');
    expect(hucre('1', 'kullanim').textContent).toBe('Bilinmiyor');
    expect(cip(/Rotada yok \(alınamadı\)/)).not.toBeNull();
  });

  it('CSV görünen satırları ondalık virgülle ve sayı olarak yazar', async () => {
    await ac(OKUYUCU);
    const oku = csvYakala();
    fireEvent.click(cip(/Rotada yok/)!);
    fireEvent.click(menu('CSV dışa aktar')!);
    const satir_ = await oku();
    expect(satir_[0]).toContain('"Kod";"Operasyon tipi";"Grup";"Hazırlık dk";"Birim dk";"Varsayılan istasyon";"Kaynağında muayene";"Zorunlu belgeler";"Rotada kullanım"');
    expect(satir_[1]).toContain('"FRZ";"Freze";"Talaşlı imalat";"10";"1,5"');
    expect(satir_[2]).toContain('"Malzeme sertifikası, Test raporu"');
    expect(satir_).toHaveLength(3);
  });

  it('hücreden yazma yalnız değişen alanı ve okunan sürümü gönderir; boşaltılan süre "bilinmiyor" (null) olur', async () => {
    const cagrilar = await ac();
    duzenle();
    hucreYaz('FRZ Birim dk', '2,25');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: guncelle(2), govde: { ad: 'Freze', grup: 'TAL', aktif: true, varsayilanBirimDk: '2.2500', surum: 2 } });
    hucreYaz('TRN Hazırlık dk', '');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]?.govde).toEqual({ ad: 'Torna', grup: 'TAL', aktif: true, varsayilanAyarDk: null, surum: 3 });
    hucreYaz('OLC Durum', 'Pasif');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(3); });
    expect(POSTLAR(cagrilar)[2]?.govde).toEqual({ ad: 'Ölçüm', grup: 'KAL', aktif: false, surum: 2 });
    hucreYaz('FRZ Varsayılan istasyon', 'T-01 Torna Bir');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(4); });
    expect(POSTLAR(cagrilar)[3]?.govde).toMatchObject({ varsayilanIstasyonId: 10 });
  });

  it('K6: geçersiz süre ve boş ad iletiyle reddedilir, istek gitmez; değişmeyen değer de gitmez', async () => {
    const cagrilar = await ac();
    duzenle();
    for (const deger of ['-1', 'on', '1,23456']) {
      hucreYaz('TRN Birim dk', deger);
      expect(await screen.findByText(/Birim süre sıfır ya da pozitif dakika olmalı/)).toBeTruthy();
    }
    hucreYaz('TRN Operasyon tipi', ' ');
    expect(await screen.findByText('Ad boş olamaz.')).toBeTruthy();
    hucreYaz('TRN Birim dk', '2,5');
    expect(POSTLAR(cagrilar)).toEqual([]);
  });

  it('kod hücrede yazılmaz; düzenlerken pasife alınan satır "Bitti"ye kadar yerinde kalır', async () => {
    const veri = { operasyonTipleri: TIPLER.operasyonTipleri.map((t) => ({ ...t })) };
    await ac(YONETICI, { ...ek, [LISTE]: veri });
    duzenle();
    expect(screen.queryByRole('button', { name: /^TRN Kod:/ })).toBeNull();
    veri.operasyonTipleri.find((t) => t.id === 2)!.aktif = false;
    hucreYaz('FRZ Durum', 'Pasif');
    await waitFor(() => { expect(cip(/Pasif 2/)).not.toBeNull(); });
    expect(satirlar()).toEqual(['1', '2', '3']);
    bitti();
    expect(satirlar()).toEqual(['1', '3']);
  });

  it('T5: eski sürüm hücrede uyarır, güncel hâl yüklenir; düzenleme kapanınca ileti kodla tablonun üstünde yazar', async () => {
    const cagrilar = await ac();
    reddet(guncelle(1), { hata: { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } }, kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } });
    duzenle();
    const once = cagrilar.filter((c) => c.yol === LISTE).length;
    hucreYaz('TRN Hazırlık dk', '45');
    expect(await screen.findByText(ESKI_SURUM_UYARISI)).toBeTruthy();
    await waitFor(() => { expect(cagrilar.filter((c) => c.yol === LISTE).length).toBeGreaterThan(once); });
    expect(hucreDugmesi('TRN Hazırlık dk').textContent).toContain('30');
    bitti();
    expect(screen.getByText(`TRN: ${ESKI_SURUM_UYARISI}`)).toBeTruthy();
  });

  it('pasif istasyon listede sunulmaz', async () => {
    await ac();
    duzenle();
    hucreAc('FRZ Varsayılan istasyon');
    expect(document.body.textContent).not.toContain('K-01');
  });
});

describe('operasyon tipi penceresi', () => {
  it('yeni tip kod, ad ve grupla gönderilir; boş süre null gider, kısaltma alanı yoktur', async () => {
    const cagrilar = await ac();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni operasyon tipi' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Kod/), { target: { value: 'tsl' } });
    fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'Taşlama' } });
    fireEvent.change(within(pencere).getByLabelText(/Grup/), { target: { value: 'YZY' } });
    expect(within(pencere).queryByLabelText(/Kısaltma/)).toBeNull();
    fireEvent.change(within(pencere).getByLabelText(/Varsayılan hazırlık/), { target: { value: '12,5' } });
    await waitFor(() => { expect(within(pencere).getByRole('option', { name: 'T-01 - Torna Bir' })).toBeTruthy(); });
    expect(within(pencere).queryByRole('option', { name: /K-01/ })).toBeNull();
    fireEvent.change(within(pencere).getByLabelText('Varsayılan istasyon'), { target: { value: '10' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/operasyon-tipleri',
      govde: { kod: 'tsl', ad: 'Taşlama', grup: 'YZY', aktif: true, varsayilanAyarDk: '12.5', varsayilanBirimDk: null, varsayilanIstasyonId: 10 },
    });
  });

  it('düzenleme değişmeyen kodu, kısaltmayı ve zorunlu belgeleri göndermez, okunan sürümü gönderir; sil düğmesi yok', async () => {
    const cagrilar = await ac(YONETICI, { [LISTE]: TIPLER });
    const pencere = await pencereAc('1');
    // Kullanımı bilinmeyen tipte kod açıktır; kilidi sunucu koyar.
    expect(within(pencere).getByLabelText<HTMLInputElement>(/Kod/).disabled).toBe(false);
    expect(within(pencere).queryByRole('button', { name: 'Sil' })).toBeNull();
    expect(within(pencere).queryByLabelText(/Zorunlu belgeler/)).toBeNull();
    fireEvent.click(within(pencere).getByLabelText('Aktif'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: guncelle(1),
      govde: { ad: 'Torna', grup: 'TAL', aktif: false, surum: 3, varsayilanAyarDk: '30.00', varsayilanBirimDk: '2.5000', varsayilanIstasyonId: 10 },
    });
  });

  it('3708: kalite tipinde zorunlu belgeler satır satır girilir ve liste olarak gider; 10 addan fazlası alanın altında yazılır, gönderilmez', async () => {
    const cagrilar = await ac();
    const pencere = await pencereAc('3');
    const alan = within(pencere).getByLabelText(/Zorunlu belgeler/);
    expect(alan.tagName).toBe('TEXTAREA');
    fireEvent.change(alan, { target: { value: Array.from({ length: 11 }, (_, i) => `Belge ${String(i + 1)}`).join('\n') } });
    expect(within(pencere).getByText('Zorunlu belgeler: en çok 10 ad (11 yazıldı).')).toBeTruthy();
    expect(alan.getAttribute('aria-invalid')).toBe('true');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(POSTLAR(cagrilar)).toEqual([]);
    fireEvent.change(alan, { target: { value: 'Malzeme sertifikası\n Test raporu \n\nTest raporu' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]?.govde).toMatchObject({ zorunluBelgeler: ['Malzeme sertifikası', 'Test raporu'], surum: 2 });
  });

  it('5526: "Kaynağında muayene" işareti yalnız kalite grubunda ve GKK dışında görünür; kullanılan tipte rota uyarısı yazar, kayıtta gider', async () => {
    const cagrilar = await ac(YONETICI, { ...ek, '/rota/secenekler': { operasyonTipleri: [{ id: 3, kullanim: 2 }] } });
    expect(within(await pencereAc('1')).queryByLabelText('Kaynağında muayene')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    const pencere = within(await pencereAc('3'));
    expect(pencere.queryByText(/yeni düzen çalışmaz/)).toBeNull();
    fireEvent.click(pencere.getByLabelText('Kaynağında muayene'));
    expect(pencere.getByText(/Bu tipi kullanan 2 rota adımı var; Nerede ve Kim yapar seçilmeden yeni düzen çalışmaz/)).toBeTruthy();
    fireEvent.click(pencere.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)[0]?.govde).toMatchObject({ kaynaktaMuayene: true, surum: 2 }); });
  });

  it('T17: rotada kullanılan tipin kodu kilitlidir; kullanılmayanın değişen kodu gider, sunucunun kilit iletisi gösterilir', async () => {
    const cagrilar = await ac();
    let pencere = await pencereAc('1');
    expect(within(pencere).getByLabelText<HTMLInputElement>(/Kod/).disabled).toBe(true);
    expect(within(pencere).getByText('Rotada kullanıldığı için kod değiştirilemez.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    const ileti = 'Bu operasyon rotada ya da iş emrinde kullanıldığı için kodu değiştirilemez.';
    reddet(guncelle(2), { hata: { kod: 'CAKISMA', mesaj: ileti }, kod: 'CAKISMA', mesaj: ileti });
    pencere = await pencereAc('2');
    fireEvent.change(within(pencere).getByLabelText(/Kod/), { target: { value: 'frz2' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(within(pencere).getByText(ileti)).toBeTruthy(); });
    expect(POSTLAR(cagrilar)[0]?.govde).toMatchObject({ kod: 'frz2', surum: 2 });
  });
});
