import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { DevreyeFisi, DevreyeHareketiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DevreyeDuzeltPenceresi, DevreyeFisleri } from './DevreyeFisleri.tsx';
import { OKUYUCU, acEkran, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4760 D4: emrin Fişler sekmesine kurulan parçalar. Veriler uydurmadır (ORN-).
const SATIR = { malzemeId: 7, stokKodu: 'ORN-HM-01', malzemeAd: 'Örnek çubuk', birim: 'adet', miktar: '50', aciklama: null, kaynakAmbarNo: null, hedefAmbarNo: null };
const fis = (p: Partial<DevreyeFisi> = {}, logo: Partial<DevreyeFisi['logo']> = {}): DevreyeFisi => ({
  id: 9, no: 'DS-000009', tur: 'devreye_sarf', acilis: '2030-01-02T08:00:00Z', satirlar: [SATIR], logodaEski: false, istekBekliyor: false, gonderilebilir: true, vazgecilebilir: false, surum: 4,
  logo: { durum: 'bekliyor', gonderimSekli: 'elle', neden: null, kayitNo: null, sonDeneme: null, sonrakiDeneme: null, denemeSayisi: 0, ardisikHata: 0, ...logo }, ...p,
});
const GONDEREN = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.malzeme-fisi-gonder' as const] };
// Tekrar korumalı uca giden kimlik.
const kimligi = (yol: string): string | undefined => {
  const cagri = vi.mocked(fetch).mock.calls.find(([adres]) => String(adres) === `/api${yol}`);
  return (cagri?.[1]?.headers as Record<string, string> | undefined)?.['istek-kimligi'];
};

describe('Devreye alma fişleri', () => {
  it('gönderme önce ne olacağını sorar; onaysız istek gitmez, onayda sürüm ve istek kimliği gider', async () => {
    const istekler = sunucuKur(GONDEREN, { 'POST /stok/devreye-fisleri/9/gonder': () => json(200, fis()) });
    acEkran(<DevreyeFisleri fisler={[fis()]} />);
    fireEvent.click(await screen.findByRole('button', { name: "Logo'ya gönder" }));
    const pencere = await screen.findByRole('dialog', { name: "DS-000009 Logo'ya gönderilsin mi?" });
    expect(pencere.textContent).toContain('Örnek çubuk: 50 adet');
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([]);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Gönder' }));
    await screen.findByText('DS-000009 sıraya alındı.');
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => [i.yol, i.govde])).toEqual([['/stok/devreye-fisleri/9/gonder', { surum: 4 }]]);
    expect(kimligi('/stok/devreye-fisleri/9/gonder')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('yetkisi olmayan durumu görür, düğmeyi görmez; ara parça fişinde düğme yoktur', async () => {
    const ara = fis({ id: 10, no: 'DA-000010', tur: 'devreye_ara', gonderilebilir: false }, { durum: 'gonderilmez', neden: "Ara parçanın Logo'da karşılığı yok." });
    sunucuKur(OKUYUCU, {});
    acEkran(<DevreyeFisleri fisler={[fis(), ara]} />);
    expect((await screen.findByRole('table', { name: 'Devreye alma fişleri' })).textContent).toContain("Ara parçanın Logo'da karşılığı yok.");
    expect(screen.queryByRole('button', { name: /Logo'ya gönder|vazgeç/ })).toBeNull();
    cleanup();
    sunucuKur(GONDEREN, {});
    acEkran(<DevreyeFisleri fisler={[fis(), ara]} />);
    await screen.findByRole('button', { name: "Logo'ya gönder" });
    expect(screen.getAllByRole('button', { name: "Logo'ya gönder" })).toHaveLength(1);
  });

  it("Logo'daki eski fiş güncellenir ya da satırı kalmadıysa silinir; sıradaki fişten vazgeçilir", async () => {
    const istekler = sunucuKur(GONDEREN, { 'POST /stok/devreye-fisleri/12/vazgec': () => json(200, fis({ id: 12 })) });
    acEkran(<DevreyeFisleri fisler={[
      fis({ logodaEski: true }, { durum: 'gonderildi', kayitNo: '71', neden: "CORE'da düzeltildi; Logo'daki fiş eski." }),
      fis({ id: 11, no: 'DG-000011', tur: 'devreye_giris', satirlar: [], logodaEski: true }, { durum: 'gonderildi', kayitNo: '72' }),
      fis({ id: 12, no: 'DG-000012', tur: 'devreye_giris', gonderilebilir: false, vazgecilebilir: true }),
    ]} />);
    fireEvent.click(await screen.findByRole('button', { name: "Logo'da güncelle" }));
    expect((await screen.findByRole('dialog', { name: "DS-000009 Logo'da güncellensin mi?" })).textContent).toContain('aynı numarayla bu satırlarla yeniden açılır');
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: "Logo'dan sil" }));
    expect((await screen.findByRole('dialog', { name: "DG-000011 Logo'dan silinsin mi?" })).textContent).toContain("CORE'da satırı kalmadı");
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Göndermekten vazgeç' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'DG-000012 sıradan çıkarılsın mı?' })).getByRole('button', { name: 'Sıradan çıkar' }));
    await screen.findByText('DG-000012 gönderilmeyecek.');
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/stok/devreye-fisleri/12/vazgec']);
  });

  it('sıradaki, gönderilmemiş, Logo\'da eskiyen ve gönderilemeyen fiş ayrı adla okunur', async () => {
    sunucuKur(OKUYUCU, {});
    acEkran(<DevreyeFisleri fisler={[
      fis({ no: 'ORN-1', istekBekliyor: true, gonderilebilir: false }),
      fis({ id: 2, no: 'ORN-2' }, { durum: 'gonderilmez' }),
      fis({ id: 3, no: 'ORN-3', logodaEski: true }, { kayitNo: '71' }),
      fis({ id: 4, no: 'ORN-4', gonderilebilir: false }, { durum: 'gonderilmez' }),
      fis({ id: 5, no: 'ORN-5', logodaEski: true, istekBekliyor: true, gonderilebilir: false }, { kayitNo: '72' }),
      fis({ id: 6, no: 'ORN-6' }, { durum: 'hata' }),
    ]} />);
    const satirlar = within(await screen.findByRole('table', { name: 'Devreye alma fişleri' })).getAllByRole('row').slice(1).map((x) => x.textContent);
    for (const [i, ad] of ['Sırada', 'Gönderilmedi', "Logo'da eski", 'Gönderilmez', 'Sırada', 'Hata'].entries()) expect(satirlar[i]).toContain(ad);
  });

  it('başkası araya girdiyse (409) pencere kapanır; bağlantı koparsa açık kalır', async () => {
    let cevap = () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt bu arada değişti.' });
    sunucuKur(GONDEREN, { 'POST /stok/devreye-fisleri/9/gonder': () => cevap() });
    acEkran(<DevreyeFisleri fisler={[fis()]} />);
    fireEvent.click(await screen.findByRole('button', { name: "Logo'ya gönder" }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Gönder' }));
    await screen.findByText('Kayıt bu arada değişti.');
    expect(screen.queryByRole('dialog')).toBeNull();
    cevap = () => json(500, { kod: 'SUNUCU', mesaj: 'Sunucu hatası.' });
    fireEvent.click(screen.getByRole('button', { name: "Logo'ya gönder" }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Gönder' }));
    await screen.findByText(/Sunucu hatası/, undefined, { timeout: 10_000 });
    expect(screen.getByRole('dialog')).toBeTruthy();
  }, 15_000);
});

describe('Devreye alma satırını düzeltme', () => {
  const KAYIT: DevreyeHareketiCevabi = {
    id: 41, fisNo: 'DS-000009', yon: 'cikis', malzemeId: 7, malzemeKod: 'ORN-HM-01', malzemeAd: 'Örnek çubuk', birim: 'adet', miktar: '50', konumId: 3, konum: 'ORN-A1', partiId: 5, enCok: null, kaynakSecilir: true, sonSayim: null,
    adaylar: [{ konumId: 3, konum: 'ORN-A1', partiId: 5, lotNo: 'ORN-L1', eldeki: '80' }, { konumId: 4, konum: 'ORN-A2', partiId: 6, lotNo: 'ORN-L2', eldeki: '15' }],
  };
  const DUZELT = '/stok/devreye-hareketleri/41/duzelt';

  it('gerekçesiz ve hatalı miktarla gitmez; miktar, seçilen yer ve gerekçe gider', async () => {
    const istekler = sunucuKur(OKUYUCU, { 'GET /stok/devreye-hareketleri/41': () => json(200, KAYIT), [`POST ${DUZELT}`]: () => json(200, { hareketId: 77 }) });
    const kapat = vi.fn();
    acEkran(<DevreyeDuzeltPenceresi hareketId={41} kapat={kapat} />);
    const pencere = await screen.findByRole('dialog');
    const miktar = await within(pencere).findByLabelText(/Doğru miktar \(adet\)/);
    fireEvent.change(miktar, { target: { value: '0' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Düzelt' }));
    expect(pencere.textContent).not.toContain('sayılmış');
    expect(pencere.textContent).toContain('Sıfırdan büyük');
    expect(pencere.textContent).toContain('Gerekçe yazın.');
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([]);
    fireEvent.change(miktar, { target: { value: '12,5' } });
    fireEvent.change(within(pencere).getByLabelText(/Alındığı yer/), { target: { value: '4:6' } });
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: ' ORN yanlış lot ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Düzelt' }));
    await screen.findByText('Satır düzeltildi.');
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toEqual([{ miktar: '12.5', kaynak: { malzemeId: 7, konumId: 4, partiId: 6 }, gerekce: 'ORN yanlış lot' }]);
    expect(kimligi(DUZELT)).toBeTruthy();
    expect(kapat).toHaveBeenCalledTimes(1);
  });

  it('satır yazıldıktan sonra sayılmış malzemede uyarır ama durdurmaz', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'GET /stok/devreye-hareketleri/41': () => json(200, { ...KAYIT, sonSayim: '2030-01-05T09:00:00Z' }),
      'GET /stok/devreye-hareketleri/41?malzemeId=8': () => json(200, { ...KAYIT, malzemeId: 8, malzemeAd: 'Örnek pul', sonSayim: '2030-01-06T09:00:00Z' }), [`POST ${DUZELT}`]: () => json(200, { hareketId: 77 }),
    });
    acEkran(<DevreyeDuzeltPenceresi hareketId={41} kapat={vi.fn()} />);
    const pencere = await screen.findByRole('dialog');
    const uyari = await within(pencere).findByRole('note');
    expect(uyari.textContent).toContain('sonra sayılmış');
    expect(uyari.textContent).toMatch(/Örnek çubuk: (?!.*Örnek pul)/);
    // Malzeme değişince eskisi depoya döner, yenisi düşer: ikisinin sayımı da yazar.
    fireEvent.change(within(pencere).getByLabelText('Malzeme'), { target: { value: '8' } });
    await within(pencere).findByText(/^Örnek pul: /);
    expect(uyari.textContent).toContain('Örnek çubuk: ');
    fireEvent.change(within(pencere).getByLabelText('Malzeme'), { target: { value: '7' } });
    fireEvent.change(within(pencere).getByLabelText(/Doğru miktar/), { target: { value: '12' } });
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'ORN sayıldı' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Düzelt' }));
    await screen.findByText('Satır düzeltildi.');
    expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1);
  });

  it('girişte yalnız miktar düzeltilir, sınırı yazar; sunucunun reddinde pencere açık kalır', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'GET /stok/devreye-hareketleri/41': () => json(200, { ...KAYIT, yon: 'giris', miktar: '20', enCok: '20', kaynakSecilir: false, adaylar: [] }),
      [`POST ${DUZELT}`]: () => json(409, { kod: 'CAKISMA', mesaj: 'Parça yerinde değil.' }),
    });
    const kapat = vi.fn();
    acEkran(<DevreyeDuzeltPenceresi hareketId={41} kapat={kapat} />);
    const pencere = await screen.findByRole('dialog');
    const miktar = await within(pencere).findByLabelText(/Doğru miktar/);
    expect(pencere.textContent).toContain('En çok 20 adet');
    expect(within(pencere).queryByLabelText(/Alındığı yer/)).toBeNull();
    fireEvent.change(miktar, { target: { value: '12' } });
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'ORN sayıldı' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Düzelt' }));
    await screen.findByText('Parça yerinde değil.');
    expect(kapat).not.toHaveBeenCalled();
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ miktar: '12', kaynak: null, gerekce: 'ORN sayıldı' });
  });
});
