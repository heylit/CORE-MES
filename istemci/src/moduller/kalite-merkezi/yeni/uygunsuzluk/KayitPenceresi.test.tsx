import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ESKI_SURUM_ILETISI } from '#paylasilan/hata.ts';
import { cizilsin, surumluSunucu, type SurumluSunucu } from '../surumlu-sunucu-test-ortak.ts';
import { kmAc, kmKayitIslemi, MUAYENECI, MUHENDIS, OKUYAN, YONETICI, type TestKayitlari, type TestKullanicisi } from '../test-ortak.tsx';
import { KM_SORGU_ANAHTARI } from '../veri.ts';

// Uygunsuzluğun bir kaydı baştan sona tek pencerede (5365 KM6, KT2b). Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const NCR = { _id: 'n1', no: 'NCR-2026-0001', tarih: '2026-10-01', durum: 'Açık', parcaNo: 'ORN-P1', hataTipi: 'Boyutsal', tanim: 'ORN çap', ciddiyet: 'Majör', miktar: 4, sorumlu: 'ORN kişi', mrb: 'Karar bekliyor' };
const KARARLI = { ...NCR, durum: 'MRB değerlendirmesinde', mrb: 'Hurda', mrbGerekce: 'ORN neden' };
const VIR = { _id: 'v1', no: 'VIR-2026-0001', ncrRef: 'n1', talep: 'Tamir', gerekce: 'ORN gerekçe', tamirAdimlari: 'ORN adım', etkilenen: 4, durum: 'Müşteride', gonderim: '2026-10-05', parcaNo: 'ORN-P1' };
const DOF = { _id: 'c1', no: 'DOF-2026-0001', ncrRef: 'n1', baslik: 'ORN sapma', acilis: '2026-10-01', termin: '2999-01-01', sorumlu: 'ORN kişi', durum: 'Açık', adim: 0 };

async function ac(kayitlar: TestKayitlari, kim: TestKullanicisi = YONETICI, s: SurumluSunucu = surumluSunucu(kayitlar)) {
  const { istemci } = kmAc(`uygunsuzluklar?ac=${kayitlar.ncr ? 'n1' : kayitlar.capa ? 'c1' : 'v1'}`, kim, {}, { uc: s.uc });
  await screen.findByRole('dialog');
  const yenilensin = async () => { await act(async () => { await istemci.invalidateQueries({ queryKey: KM_SORGU_ANAHTARI }); }); await cizilsin(); };
  return { s, yenilensin };
}
const adim = (ad: string | RegExp) => within(screen.getByRole('region', { name: ad }));
const adimGelsin = async (ad: string | RegExp) => within(await screen.findByRole('region', { name: ad }));
type Adim = ReturnType<typeof adim>;
const bas = (a: Adim, ad: string | RegExp) => { fireEvent.click(a.getByRole('button', { name: ad })); };
const yaz = (a: Adim, etiket: RegExp, value: string) => { fireEvent.change(a.getByLabelText(etiket), { target: { value } }); };
const yazildi = async (s: SurumluSunucu, kol: string, n: number) => { await waitFor(() => { expect(s.yazmalar(kol)).toHaveLength(n); }); await cizilsin(); };
const MUSTERI = 'Müşteri onayı VIR-2026-0001';

describe('Pencere', () => {
  it('açılınca odak kaydın kutusundadır, başlıktaki kısaltmada ya da bir düğmede değil', async () => {
    await ac({ ncr: [NCR] });
    expect(document.activeElement?.className).toBe('tc-km-u-kart');
  });
});

describe('Ürün kararı', () => {
  it('seçilmeden kaydedilmez; karar, gerekçe ve durum yazılır, DÖF açılıp uygunsuzluğa bağlanır', async () => {
    const { s } = await ac({ ncr: [NCR] });
    const k = adim('Ürün kararı');
    bas(k, 'Kararı kaydet');
    expect(k.getByRole('alert').textContent).toBe('Karar seçin.');
    expect(s.istekler).toEqual([]);
    bas(k, 'Hurda');
    yaz(k, /^Gerekçe/, 'ORN neden');
    bas(k, 'Kararı kaydet');
    await waitFor(() => { expect(s.govde('ncr', 'n1')).toMatchObject({ mrb: 'Hurda', mrbGerekce: 'ORN neden', durum: 'DÖF açıldı', tanim: 'ORN çap' }); });
    expect(s.kimlikler('capa')).toHaveLength(1);
    expect(s.govde('capa', s.kimlikler('capa')[0]!)).toMatchObject({ ncrRef: 'n1', sorumlu: 'ORN kişi', durum: 'Açık' });
    expect(await screen.findByRole('region', { name: /^DÖF DOF-/ })).toBeTruthy();
    expect(adim('Verilen karar').getByText('Hurda')).toBeTruthy();
  });

  it('minör uygunsuzlukta DÖF önerilmez; DÖF istenmeyince yalnız karar yazılır, sırada kapanış vardır', async () => {
    const { s } = await ac({ ncr: [{ ...NCR, ciddiyet: 'Minör' }] });
    const k = adim('Ürün kararı');
    expect(k.getByRole<HTMLInputElement>('checkbox').checked).toBe(false);
    bas(k, 'Yeniden işle');
    bas(k, 'Kararı kaydet');
    expect(await screen.findByRole('region', { name: 'Kapanış' })).toBeTruthy();
    expect(s.istekler.map((x) => [x.kol, x.durum])).toEqual([['ncr', 200]]);
    expect(s.govde('ncr', 'n1')?.durum).toBe('MRB değerlendirmesinde');
  });

  it('DÖF yazılamazsa karar durur, kişi ne yapacağını okur', async () => {
    const s = surumluSunucu({ ncr: [NCR] });
    s.bozuk = 'capa';
    await ac({ ncr: [NCR] }, YONETICI, s);
    bas(adim('Ürün kararı'), 'Hurda');
    bas(adim('Ürün kararı'), 'Kararı kaydet');
    expect(await screen.findByText(/Karar kaydedildi ama DÖF tamamlanamadı/)).toBeTruthy();
    expect(s.govde('ncr', 'n1')).toMatchObject({ mrb: 'Hurda', durum: 'MRB değerlendirmesinde' });
  });

  it('S1: iki kişi aynı anda karar verir; ikincisi reddedilir, yazdığı durur, yenileyip görür', async () => {
    const { s } = await ac({ ncr: [NCR] });
    const k = adim('Ürün kararı');
    bas(k, 'Yeniden işle');
    yaz(k, /^Gerekçe/, 'ORN benim');
    s.baskasiYazar('ncr', 'n1', { mrb: 'Hurda', durum: 'MRB değerlendirmesinde' });
    bas(k, 'Kararı kaydet');
    await yazildi(s, 'ncr', 1);
    expect(s.yazmalar('ncr')[0]!.durum).toBe(409);
    expect(s.govde('ncr', 'n1')?.mrb).toBe('Hurda');
    expect(s.kimlikler('capa')).toEqual([]);
    expect(adim('Ürün kararı').getByLabelText<HTMLTextAreaElement>(/^Gerekçe/).value).toBe('ORN benim');
    adim('Verilen karar').getByText('Hurda');
    bas(await adimGelsin('Ürün kararı'), 'Kaydı yenile');
    await waitFor(() => { expect(screen.queryByRole('region', { name: 'Ürün kararı' })).toBeNull(); });
  });

  it('S1: müşterinin cevabını başkası işlediyse ikincisi yazılmaz ve söylenir', async () => {
    const { s } = await ac({ ncr: [NCR], vir: [VIR] });
    yaz(adim(MUSTERI), /^Müşteri yetkilisi/, 'ORN benim');
    s.baskasiYazar('vir', 'v1', { durum: 'Karar geldi', musteriKarari: 'Reddedildi (hurda)', musteriYetkili: 'ORN öteki', musteriOnayTarihi: '2026-10-09' });
    bas(adim(MUSTERI), 'Onayladı');
    expect(await screen.findByText(ESKI_SURUM_ILETISI)).toBeTruthy();
    expect(s.istekler.map((x) => [x.kol, x.durum])).toEqual([['vir', 409]]);
    expect(adim(MUSTERI).getByText(/ORN öteki/)).toBeTruthy();
  });

  it('verilen karar değiştirilir; vazgeçince eskisi durur', async () => {
    const { s } = await ac({ ncr: [KARARLI] });
    bas(adim('Verilen karar'), 'Kararı değiştir');
    const k = await adimGelsin('Ürün kararı');
    k.getByText('Şu anki karar: Hurda');
    bas(k, 'Vazgeç');
    expect(adim('Verilen karar').getByText('Hurda')).toBeTruthy();
    bas(adim('Verilen karar'), 'Kararı değiştir');
    bas(await adimGelsin('Ürün kararı'), 'Tedarikçiye iade');
    fireEvent.click(adim('Ürün kararı').getByRole('checkbox'));
    bas(adim('Ürün kararı'), 'Kararı kaydet');
    await waitFor(() => { expect(s.govde('ncr', 'n1')?.mrb).toBe('Tedarikçiye iade'); });
  });
});

describe('Müşteri onayı (KT2b)', () => {
  it('müşteri onayı isteyen karar yazılmaz, talep taslağı açılır; gerekçe, adet ve tamir adımı olmadan gönderilmez', async () => {
    const { s } = await ac({ ncr: [NCR] });
    bas(adim('Ürün kararı'), 'Tamir (müşteri onaylı)');
    bas(adim('Ürün kararı'), 'Müşteri onayı iste');
    const m = await adimGelsin(/^Müşteri onayı VIR-/);
    expect(s.govde('ncr', 'n1')).toMatchObject({ mrb: 'Karar bekliyor', durum: 'Açık' });
    const id = s.kimlikler('vir')[0]!;
    expect(s.govde('vir', id)).toMatchObject({ ncrRef: 'n1', talep: 'Tamir', durum: 'Taslak', etkilenen: 4 });
    yaz(m, /^Etkilenen adet/, '');
    bas(m, 'Müşteriye gönderildi');
    m.getByText('Etkilenen adedi yazın.');
    yaz(m, /^Etkilenen adet/, '2,5');
    bas(m, 'Müşteriye gönderildi');
    m.getByText('Müşteriye göndermek için yazılmalı.');
    yaz(m, /^Teknik gerekçe/, 'ORN gerekçe');
    bas(m, 'Müşteriye gönderildi');
    m.getByText('Tamir talebinde yazılmalı.');
    expect(s.yazmalar('vir')).toHaveLength(1);
    yaz(m, /^Tamir adımları/, 'ORN adım');
    bas(m, 'Müşteriye gönderildi');
    await yazildi(s, 'vir', 2);
    expect(s.govde('vir', id)).toMatchObject({ durum: 'Müşteride', gerekce: 'ORN gerekçe', tamirAdimlari: 'ORN adım', etkilenen: 2.5 });
    expect(s.govde('vir', id)?.gonderim).toMatch(/^\d{4}-\d\d-\d\d$/);
  });

  it('yetkilisiz ve tarihsiz cevap işlenmez; onay talebi ve uygunsuzluğu yazar', async () => {
    const { s } = await ac({ ncr: [NCR], vir: [VIR] });
    const m = adim(MUSTERI);
    bas(m, 'Onayladı');
    m.getByText('Kimin cevapladığını yazın.');
    yaz(m, /^Müşteri yetkilisi/, 'ORN yetkili');
    yaz(m, /^Cevap tarihi/, '');
    bas(m, 'Onayladı');
    m.getByText('Tarihi yazın.');
    expect(s.istekler).toEqual([]);
    yaz(m, /^Cevap tarihi/, '2026-10-09');
    yaz(m, /^Özel şart/, 'ORN şart');
    bas(m, 'Onayladı');
    await yazildi(s, 'ncr', 1);
    expect(s.govde('vir', 'v1')).toMatchObject({ durum: 'Karar geldi', musteriKarari: 'Tamir onaylandı', musteriYetkili: 'ORN yetkili', musteriOnayTarihi: '2026-10-09' });
    expect(s.govde('ncr', 'n1')).toMatchObject({ mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'VIR VIR-2026-0001. Şart: ORN şart', durum: 'MRB değerlendirmesinde' });
  });

  it('ret önce söylenir, onaylanınca Hurda yazar', async () => {
    const { s } = await ac({ ncr: [NCR], vir: [VIR] });
    yaz(adim(MUSTERI), /^Müşteri yetkilisi/, 'ORN yetkili');
    bas(adim(MUSTERI), 'Kabul etmedi');
    adim(MUSTERI).getByText('4 adet için karar Hurda yazılacak.');
    expect(s.istekler).toEqual([]);
    bas(adim(MUSTERI), 'Hurda yaz');
    await waitFor(() => { expect(s.govde('ncr', 'n1')?.mrb).toBe('Hurda'); });
    expect(s.govde('vir', 'v1')?.musteriKarari).toBe('Reddedildi (hurda)');
  });

  it('ret verilmiş farklı kararı değiştirmez', async () => {
    const { s } = await ac({ ncr: [{ ...KARARLI, mrb: 'Yeniden işle' }], vir: [VIR] });
    yaz(adim(MUSTERI), /^Müşteri yetkilisi/, 'ORN yetkili');
    bas(adim(MUSTERI), 'Kabul etmedi');
    adim(MUSTERI).getByText('Uygunsuzluğun kararı (Yeniden işle) değişmeyecek.');
    bas(adim(MUSTERI), 'Reddi işle');
    await yazildi(s, 'vir', 1);
    expect(s.yazmalar('ncr')).toEqual([]);
    expect(screen.queryByRole('region', { name: 'Müşteri kararı farklı' })).toBeNull();
  });

  it('ikinci yazma düşerse cevap durur; "Kararı uygunsuzluğa yaz" tamamlar', async () => {
    const { s } = await ac({ ncr: [NCR], vir: [VIR] });
    s.bozuk = 'ncr';
    yaz(adim(MUSTERI), /^Müşteri yetkilisi/, 'ORN yetkili');
    bas(adim(MUSTERI), 'Onayladı');
    expect(await screen.findByText(/cevabı kaydedildi ama uygunsuzluğun kararı yazılamadı/)).toBeTruthy();
    expect(s.govde('ncr', 'n1')?.mrb).toBe('Karar bekliyor');
    s.bozuk = null;
    const k = await adimGelsin('Ürün kararı');
    k.getByText(/cevabı işlendi, uygunsuzluğa yazılmadı: Tamir/);
    bas(k, 'Kararı uygunsuzluğa yaz');
    await waitFor(() => { expect(s.govde('ncr', 'n1')).toMatchObject({ mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'VIR VIR-2026-0001' }); });
    expect(s.yazmalar('vir')).toHaveLength(1);
  });

  it('S2: başka karar yazılıyken gelen onay sorulur; "Kalsın" yazmaz, öteki yazar', async () => {
    const onayli = { ...VIR, durum: 'Karar geldi', musteriKarari: 'Tamir onaylandı', musteriYetkili: 'ORN', musteriOnayTarihi: '2026-10-09' };
    const { s } = await ac({ ncr: [KARARLI], vir: [onayli] });
    const q = adim('Müşteri kararı farklı');
    q.getByText('Karar şu an Hurda. Müşteri VIR-2026-0001 talebini onayladı. Karar Tamir olsun mu?');
    const kapatTuru = () => adim('Kapanış').getByRole('button', { name: 'Uygunsuzluğu kapat' }).className;
    expect(kapatTuru()).toContain('ikincil');
    bas(q, 'Kalsın');
    expect(kapatTuru()).toContain('birincil');
    expect(screen.queryByRole('region', { name: 'Müşteri kararı farklı' })).toBeNull();
    expect(s.istekler).toEqual([]);
    cleanup();
    const y = await ac({ ncr: [KARARLI], vir: [onayli] });
    bas(adim('Müşteri kararı farklı'), 'Tamir yaz');
    await waitFor(() => { expect(y.s.govde('ncr', 'n1')?.mrb).toBe('Tamir (müşteri onaylı)'); });
  });

  it('gönderilen talep geri çekilir: taslağa döner, gönderim günü silinir', async () => {
    const { s } = await ac({ ncr: [NCR], vir: [VIR] });
    await kmKayitIslemi('Talebi geri çek VIR-2026-0001');
    await yazildi(s, 'vir', 1);
    expect(s.govde('vir', 'v1')).toMatchObject({ durum: 'Taslak', gonderim: '' });
    expect(await screen.findByRole('button', { name: 'Müşteriye gönderildi' })).toBeTruthy();
  });

  it('muayeneci talebi hazırlar ama göndermez, cevabı işlemez; okuyan yalnız okur', async () => {
    await ac({ ncr: [NCR], vir: [{ ...VIR, durum: 'Taslak' }] }, MUAYENECI);
    expect(adim(MUSTERI).queryByRole('button', { name: 'Müşteriye gönderildi' })).toBeNull();
    expect(adim(MUSTERI).getByRole('button', { name: 'Taslağı kaydet' })).toBeTruthy();
    cleanup();
    for (const kim of [MUAYENECI, OKUYAN]) {
      await ac({ ncr: [NCR], vir: [VIR] }, kim);
      expect(adim(MUSTERI).queryAllByRole('button')).toEqual([]);
      cleanup();
    }
  });
});

describe('DÖF ve kapanış', () => {
  it('müşteri onayı ile DÖF birlikte sürer; birinin kaydı öbürünün yazılanını silmez', async () => {
    const { s } = await ac({ ncr: [{ ...NCR, durum: 'DÖF açıldı' }], vir: [VIR], capa: [DOF] });
    yaz(adim(MUSTERI), /^Müşteri yetkilisi/, 'ORN yetkili');
    const d = adim('DÖF DOF-2026-0001');
    yaz(d, /^Kök neden/, 'ORN kök');
    bas(d, 'Kaydet');
    await yazildi(s, 'capa', 1);
    expect(s.govde('capa', 'c1')).toMatchObject({ kokNeden: 'ORN kök', durum: 'Açık' });
    expect(adim(MUSTERI).getByLabelText<HTMLInputElement>(/^Müşteri yetkilisi/).value).toBe('ORN yetkili');
    // Kalan yazı kaydedilmiş sayılmaz: kapatırken sorulur.
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    await waitFor(() => { expect(screen.getAllByRole('dialog').length).toBe(2); });
  });

  it('DÖF: kapanış koşulları dolana dek birincil düğme Kaydet, dolunca DÖF\'ü kapat', async () => {
    const birincil = () => { const r = screen.getByRole('region', { name: 'DÖF DOF-2026-0001' }); return within(r).getAllByRole('button').filter((b) => b.className.includes('birincil')).map((b) => b.textContent); };
    await ac({ ncr: [{ ...KARARLI, durum: 'DÖF açıldı' }], capa: [{ ...DOF, adim: 8, kokNeden: 'ORN' }] });
    expect(birincil()).toEqual(['Kaydet']);
    fireEvent.change(adim('DÖF DOF-2026-0001').getByLabelText('Etkinlik doğrulaması'), { target: { value: 'Etkin' } });
    expect(birincil()).toEqual(["DÖF'ü kapat"]);
  });

  it('eksik DÖF kapanmaz, nedeni yazar', async () => {
    const { s } = await ac({ ncr: [{ ...KARARLI, durum: 'DÖF açıldı' }], capa: [DOF] });
    bas(adim('DÖF DOF-2026-0001'), "DÖF'ü kapat");
    expect(adim('DÖF DOF-2026-0001').getByRole('alert').textContent).not.toBe('');
    expect(s.istekler).toEqual([]);
    expect(screen.queryByRole('region', { name: 'Kapanış' })).toBeNull();
  });

  it('süren iş varken menüden kapatılır: neyin açık kalacağı söylenir, onaylanınca yalnız uygunsuzluk kapanır', async () => {
    const { s } = await ac({ ncr: [{ ...KARARLI, durum: 'DÖF açıldı' }], capa: [DOF] }, MUHENDIS);
    await kmKayitIslemi('Uygunsuzluğu kapat');
    const p = within(await screen.findByRole('dialog', { name: 'Uygunsuzluk kapatılsın mı?' }));
    p.getByText(/DOF-2026-0001 sürüyor/);
    fireEvent.click(p.getByRole('button', { name: 'Uygunsuzluğu kapat' }));
    await waitFor(() => { expect(s.govde('ncr', 'n1')?.durum).toBe('Kapalı'); });
    expect(s.govde('capa', 'c1')?.durum).toBe('Açık');
  });

  it('S4: uygunsuzluk kapandı, talep kapatılamadı; "Talebi kapat" tamamlar', async () => {
    const cevapli = { ...VIR, durum: 'Karar geldi', musteriKarari: 'Tamir onaylandı', musteriYetkili: 'ORN', musteriOnayTarihi: '2026-10-09' };
    const { s } = await ac({ ncr: [{ ...KARARLI, mrb: 'Tamir (müşteri onaylı)' }], vir: [cevapli] });
    s.bozuk = 'vir';
    bas(adim('Kapanış'), 'Uygunsuzluğu kapat');
    expect(await screen.findByText(/Uygunsuzluk kapandı ama VIR-2026-0001 kapatılamadı/)).toBeTruthy();
    expect(s.istekler.map((x) => [x.kol, x.durum])).toEqual([['ncr', 200], ['vir', 500]]);
    s.bozuk = null;
    bas(await adimGelsin(MUSTERI), 'Talebi kapat');
    await waitFor(() => { expect(s.govde('vir', 'v1')?.durum).toBe('Kapalı'); });
  });

  it('uygunsuzluğu olmayan DÖF kendi penceresinde yürür', async () => {
    await ac({ capa: [{ ...DOF, ncrRef: '' }] });
    expect(adim('DÖF DOF-2026-0001').getByLabelText(/^Kök neden/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Bildirim' })).toBeNull();
  });
});

describe('Kapanmış kayıtta kırmızı kalan (T5)', () => {
  const kapali = { ...KARARLI, durum: 'Kapalı' };
  it.each([['kalan söylenir', { partiler: [], kalan: ['ORN-L1 lotundan 2 adet ORN-A1 yerinde kırmızı.'] }, 200, 'ORN-L1 lotundan 2 adet ORN-A1 yerinde kırmızı.'],
    ['okunamazsa yok denmez', { kod: 'SUNUCU', mesaj: 'x' }, 500, 'Kırmızı kalan parça olup olmadığı okunamadı.']])('%s', async (_ad, govde, durum, metin) => {
    kmAc('uygunsuzluklar?ac=n1', MUHENDIS, { ncr: [kapali] }, { uc: (_y, yol) => (yol.endsWith('/karantina-partileri') ? new Response(JSON.stringify(govde), { status: durum }) : null) });
    expect(await screen.findByText(metin)).toBeTruthy();
  });
});
