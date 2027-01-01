import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { KAPALI } from '../sabitler.ts';
import { kayitYazmalari, kmAc, kmBildirimDuzenle, kmGit, MUAYENECI, MUHENDIS, OKUYAN, YONETICI, type TestKayitlari, type TestKullanicisi } from '../test-ortak.tsx';

// Kayıt numarası yılın son sırasından türer; örnek kayıtlar 2026'dadır, saat de orada durur.
const SABIT_AN = Date.parse('2026-10-02T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const ACIK = { _id: 'n1', no: 'NCR-2026-0001', tarih: '2026-10-01', durum: 'Açık', parcaNo: 'P-1', tanim: 'Çap ölçü dışı', mrb: 'Karar bekliyor' };
const KAPALI_KAYIT = { _id: 'n2', no: 'NCR-2026-0002', tarih: '2026-09-01', durum: KAPALI, parcaNo: 'P-2', tanim: 'Çapak', mrb: 'Hurda' };

const ac = async (k: TestKullanicisi, kayit: Record<string, unknown> & { _id: string }, ek: TestKayitlari = {}) => {
  const e = kmAc(`uygunsuzluklar?ac=${kayit._id}`, k, { ncr: [kayit], ...ek });
  await screen.findByRole('region', { name: 'Bildirim' });
  return e;
};
const dugme = (ad: string | RegExp) => screen.queryByRole('button', { name: ad });
const menu = async () => { fireEvent.click(screen.getByRole('button', { name: 'Kayıt işlemleri' })); return within(await screen.findByRole('menu')); };
const KARARLAR = ['Olduğu gibi kullan (müşteri onaylı)', 'Tamir (müşteri onaylı)', 'Yeniden işle', 'Hurda', 'Tedarikçiye iade'];
const secenekler = () => within(screen.getByRole('group', { name: 'Karar' })).getAllByRole('button').map((b) => b.textContent);

describe('Uygunsuzluk yetkileri', () => {
  it('yönetici bildirir, düzeltir, DÖF açar ve siler', async () => {
    await ac(YONETICI, ACIK);
    expect(dugme('Uygunsuzluk bildir')).toBeTruthy();
    expect(dugme('Düzenle')).toBeTruthy();
    const m = await menu();
    expect(m.getByRole('menuitem', { name: 'DÖF aç' })).toBeTruthy();
    expect(m.getByRole('menuitem', { name: 'Sil' })).toBeTruthy();
  });

  it('mühendis düzeltir ama silemez (229 a)', async () => {
    await ac(MUHENDIS, ACIK);
    expect(dugme('Düzenle')).toBeTruthy();
    expect((await menu()).queryByRole('menuitem', { name: 'Sil' })).toBeNull();
  });

  it('yalnız okuyana yazma düğmesi çıkmaz, rapor kalır; kararı kimin vereceği yazar', async () => {
    await ac(OKUYAN, ACIK);
    for (const ad of ['Uygunsuzluk bildir', 'Düzenle', /Kararı kaydet/]) expect(dugme(ad), String(ad)).toBeNull();
    expect(screen.queryByRole('group', { name: 'Karar' })).toBeNull();
    within(screen.getByRole('region', { name: 'Ürün kararı' })).getByText('Kararı kalite mühendisi verir.');
    const m = await menu();
    expect(m.queryByRole('menuitem', { name: 'DÖF aç' })).toBeNull();
    expect(m.queryByRole('menuitem', { name: 'Sil' })).toBeNull();
    expect(m.getByRole('menuitem', { name: 'Uygunsuzluk raporu' })).toBeTruthy();
  });

  it('kapalı kayıtta düzeltme ve karar değiştirme yoktur (228); nedeni yazar', async () => {
    await ac(YONETICI, KAPALI_KAYIT);
    expect(dugme('Düzenle')).toBeNull();
    expect(dugme('Kararı değiştir')).toBeNull();
    expect(screen.getByText('Kayıt kapalı; değiştirilemez.')).toBeTruthy();
  });

  it('yönetici silmeyi onaylayınca silme ucuna gider, pencere kapanır', async () => {
    const { yazmalar } = await ac(YONETICI, ACIK);
    fireEvent.click((await menu()).getByRole('menuitem', { name: 'Sil' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kaydı sil' })).getByRole('button', { name: 'Sil' }));
    await waitFor(() => { expect(yazmalar.some((y) => y.yol.endsWith('/kayitlar/ncr/n1/sil'))).toBe(true); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('bağlı DÖF ya da müşteri onayı olan uygunsuzluk silinemez, nedeni yazar', async () => {
    await ac(YONETICI, ACIK, { capa: [{ _id: 'c1', no: 'DOF-2026-0001', ncrRef: 'n1', durum: 'Açık' }] });
    const sil = (await menu()).getByRole('menuitem', { name: /^Sil/ });
    expect(sil.getAttribute('aria-disabled') ?? (sil as HTMLButtonElement).disabled).toBeTruthy();
    expect(screen.getByText(/silinemez, kapatın/)).toBeTruthy();
  });

  it('kararı ve kapanışı yalnız mühendis verir; muayeneci yalnız müşteri onayı talebi hazırlar', async () => {
    await ac(MUHENDIS, ACIK);
    expect(secenekler()).toEqual(KARARLAR);
    cleanup();
    await ac(MUAYENECI, ACIK);
    expect(secenekler()).toEqual(KARARLAR.slice(0, 2));
    cleanup();
    const kararli = { ...ACIK, mrb: 'Hurda', durum: 'MRB değerlendirmesinde' };
    await ac(MUHENDIS, kararli);
    expect(dugme('Uygunsuzluğu kapat')).toBeTruthy();
    cleanup();
    await ac(MUAYENECI, kararli);
    expect(dugme('Uygunsuzluğu kapat')).toBeNull();
    expect(dugme('Kararı değiştir')).toBeNull();
    expect(screen.getByText('Kaydı kalite mühendisi kapatır.')).toBeTruthy();
  });

  it('4892: sistemin yazdığı "Müşteriye geri gönder" kararı olduğu gibi görünür', async () => {
    await ac(MUHENDIS, { ...ACIK, mrb: 'Müşteriye geri gönder' });
    expect(within(screen.getByRole('region', { name: 'Verilen karar' })).getByText('Müşteriye geri gönder')).toBeTruthy();
  });
});

describe('Uygunsuzluk kaydı', () => {
  it('muayeneci açık kaydı günceller; gövde kimliği ve değişikliği taşır', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
    const { yazmalar } = kmAc('uygunsuzluklar?ac=n1', MUAYENECI, { ncr: [ACIK] });
    await kmBildirimDuzenle();
    fireEvent.change(await screen.findByLabelText(/Lot \/ seri no/), { target: { value: 'L-7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'ncr')).toHaveLength(1));
    const y = kayitYazmalari(yazmalar, 'ncr')[0]!;
    expect(y.yol).toContain('/kayitlar/ncr/n1/');
    expect(JSON.stringify(y.govde)).toContain('L-7');
  });

  // 5399: eksi miktar sunucuya gitmez, neden alanın altında yazar; eski kayıtta duran eksi miktar not düzeltmesini durdurmaz.
  it('eksi etkilenen miktar kaydedilmez, nedeni alanın altında yazar; düzeltilince kaydedilir', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
    const { yazmalar } = kmAc('uygunsuzluklar?ac=n1', MUAYENECI, { ncr: [ACIK] });
    await kmBildirimDuzenle();
    const alan = await screen.findByLabelText(/Etkilenen miktar/);
    fireEvent.change(alan, { target: { value: '-3' } });
    const ileti = 'Miktar 0 ya da daha büyük olmalı, en çok üç ondalıkla yazılır.';
    expect(alan.getAttribute('aria-describedby')?.split(' ').map((k) => document.getElementById(k)?.textContent).join(' ')).toContain(ileti);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(document.activeElement).toBe(alan));
    expect(kayitYazmalari(yazmalar, 'ncr')).toHaveLength(0);
    fireEvent.change(alan, { target: { value: '3' } });
    expect(screen.queryByText(ileti)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'ncr')).toHaveLength(1));
  });

  it('"Tek tek sor" kipinde özetten kaydedince yanlış miktarın sorusuna döner', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'tek' }));
    const { yazmalar } = kmAc('uygunsuzluklar?ac=n1', MUAYENECI, { ncr: [{ ...ACIK, miktar: '3' }] });
    await kmBildirimDuzenle();
    const ozet = await screen.findByText('Yanıtlarınız');
    fireEvent.click(within(ozet.parentElement!).getByRole('button', { name: /Etkilenen miktar/ }));
    fireEvent.change(await screen.findByLabelText(/Etkilenen miktar/), { target: { value: '-3' } });
    const gizli = () => screen.getByLabelText(/Etkilenen miktar/).closest('[hidden]') !== null;
    for (let i = 0; i < 40 && screen.queryByText('Yanıtlarınız') === null; i += 1) fireEvent.click(screen.getByRole('button', { name: /^(İleri|Özete geç)/ }));
    expect(gizli()).toBe(true);
    expect(screen.getByText(/Etkilenen miktar geçersiz/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(gizli()).toBe(false));
    expect(screen.getByText(/Miktar 0 ya da daha büyük olmalı/)).toBeTruthy();
    expect(kayitYazmalari(yazmalar, 'ncr')).toHaveLength(0);
  });

  it('eski kayıtta duran eksi miktar not düzeltmesini durdurmaz; lot değişince sorulur', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
    const { yazmalar } = kmAc('uygunsuzluklar?ac=n1', MUAYENECI, { ncr: [{ ...ACIK, lot: 'L-1', miktar: '-3' }] });
    await kmBildirimDuzenle();
    fireEvent.change(await screen.findByLabelText(/Lot \/ seri no/), { target: { value: 'L-7' } });
    expect(screen.getByText(/Miktar 0 ya da daha büyük olmalı/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Lot \/ seri no/), { target: { value: 'L-1' } });
    fireEvent.change(screen.getByLabelText(/Uygunsuzluk tanımı/), { target: { value: 'ORN çizik' } });
    expect(screen.queryByText(/Miktar 0 ya da daha büyük olmalı/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'ncr')).toHaveLength(1));
  });

  // 5399: stoktan ne ayrıldığını sunucu söyler. Sorun söyleyen ileti kapatılana dek durur, olağanı okunacak kadar kalır.
  describe('stoktan ayrılanın iletisi', () => {
    const kaydet = async (ileti: { uyari?: string; bilgi?: string }, ac: { rec: boolean }) => {
      localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
      kmAc(ac.rec ? 'uygunsuzluklar?ac=n1' : 'uygunsuzluklar?yeni=1', MUAYENECI, { ncr: [ACIK] }, {
        uc: (_yontem, yol) => (/\/kayitlar\/ncr\/[^/]+\/yaz$/.test(yol) ? new Response(JSON.stringify({ surum: 9, ...ileti }), { status: 200 }) : null),
      });
      if (ac.rec) await kmBildirimDuzenle();
      else {
        fireEvent.change(await screen.findByLabelText(/Parça no/), { target: { value: 'ORN-HM-1' } });
        fireEvent.change(screen.getByLabelText(/^Hata tipi/), { target: { value: 'Boyutsal' } });
        fireEvent.change(screen.getByLabelText(/^Ne gördünüz/), { target: { value: 'ORN çizik' } });
      }
      fireEvent.change(await screen.findByLabelText(/Lot \/ seri no/), { target: { value: 'LT-000001' } });
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true, now: SABIT_AN });
      fireEvent.click(screen.getByRole('button', { name: ac.rec ? 'Kaydet' : 'Bildir' }));
    };
    const gecer = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    it('ayrılan parça yeşil bildirimde yazar ve 8 saniye kalır', async () => {
      await kaydet({ bilgi: 'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet.' }, { rec: false });
      const metin = 'NCR-2026-0002 açıldı. Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet.';
      await screen.findByText(metin);
      await gecer(6000);
      expect(screen.queryByText(metin)).toBeTruthy();
      await gecer(3000);
      expect(screen.queryByText(metin)).toBeNull();
    });

    it('sorun kırmızı bildirimde kapatılana dek durur; kaydedildiği ayrıca söylenir', async () => {
      const uyari = 'Stoktan hiçbir parça ayrılmadı: LT-000001 numaralı lot stokta yok.';
      await kaydet({ uyari }, { rec: true });
      expect((await screen.findByText(uyari)).closest('[role="alert"]')).toBeTruthy();
      expect(screen.getByText('Uygunsuzluk güncellendi')).toBeTruthy();
      await gecer(60_000);
      expect(screen.queryByText('Uygunsuzluk güncellendi')).toBeNull();
      expect(screen.queryByText(uyari)).toBeTruthy();
    });

    it('ileti yoksa bildirim bugünkü gibidir', async () => {
      await kaydet({}, { rec: true });
      await screen.findByText('Uygunsuzluk güncellendi');
      await gecer(5000);
      expect(screen.queryByText('Uygunsuzluk güncellendi')).toBeNull();
    });
  });

  it('düzenleme "Tek tek sor" kipinde özetten açılır, özetten kaydedilir', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'tek' }));
    const { yazmalar } = kmAc('uygunsuzluklar?ac=n1', MUAYENECI, { ncr: [ACIK] });
    await kmBildirimDuzenle();
    expect(await screen.findByText('Yanıtlarınız')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'ncr')).toHaveLength(1));
  });
  it('"Form ekle" yalnız kayıtlı uygunsuzlukta çıkar; bağlı formlar metin kimliğiyle istenir', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
    const istenen: string[] = [];
    const formcu: TestKullanicisi = { ...MUAYENECI, kullanici: { ...MUAYENECI.kullanici, islemler: [...MUAYENECI.kullanici.islemler, 'formlar.oku', 'formlar.doldur'] } };
    kmAc('uygunsuzluklar?yeni=1', formcu, { ncr: [ACIK] }, {
      uc: (_yontem, yol) => {
        if (!yol.startsWith('/formlar/')) return null;
        istenen.push(yol);
        return new Response(JSON.stringify({ kayitlar: [], dahaVar: false }), { status: 200, headers: { 'content-type': 'application/json' } });
      },
    });
    await screen.findByLabelText(/Lot \/ seri no/);
    expect(screen.queryByRole('button', { name: 'Form ekle' })).toBeNull();
    kmGit('uygunsuzluklar?ac=n1');
    expect(await screen.findByRole('button', { name: 'Form ekle' })).toBeTruthy();
    expect(istenen).toEqual(['/formlar/kayitlar?baglamTur=ncr&baglamKimlik=n1']);
    expect(screen.getByText('Yeni sekmede açılır.'), 'düzenleme penceresinden ayrılmaz').toBeTruthy();
  });

  it('"Tek tek sor" kipinde "Form ara" alanında Enter alttaki formu ilerletmez, kaydetmez', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'tek' }));
    const formcu: TestKullanicisi = { ...MUAYENECI, kullanici: { ...MUAYENECI.kullanici, islemler: [...MUAYENECI.kullanici.islemler, 'formlar.oku', 'formlar.doldur'] } };
    const { yazmalar } = kmAc('uygunsuzluklar?ac=n1', formcu, { ncr: [ACIK] }, {
      uc: (_yontem, yol) => (yol.startsWith('/formlar/')
        ? new Response(JSON.stringify(yol.startsWith('/formlar/sablonlar') ? { sablonlar: [] } : { kayitlar: [{ id: 8, no: 'FK-2026-0008', sablonId: 3, kod: 'ORN-FR-021', ad: 'ORN-Form', revNo: '00', durum: 'taslak', hazirlayan: null, olusturma: '2026-12-24T08:00:00.000Z', guncelleme: null, baglam: null }], dahaVar: false }), { status: 200, headers: { 'content-type': 'application/json' } }) : null),
    });
    await kmBildirimDuzenle();
    const form = within(await screen.findByRole('dialog', { name: /düzenle$/ }));
    const ek = await form.findByTitle('Ek bilgiler');
    fireEvent.click(ek);
    expect(ek.getAttribute('aria-current')).toBe('step');
    // Bağlı formun bağlantısında Enter formu açar; engellenirse fireEvent false döner.
    expect(fireEvent.keyDown(await form.findByRole('link', { name: /FK-2026-0008/ }), { key: 'Enter' })).toBe(true);
    fireEvent.click(form.getByRole('button', { name: 'Form ekle' }));
    fireEvent.keyDown(await screen.findByRole('searchbox', { name: 'Form ara' }), { key: 'Enter' });
    expect(ek.getAttribute('aria-current')).toBe('step');
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Form ara' }), { key: 'Enter', ctrlKey: true });
    expect(kayitYazmalari(yazmalar, 'ncr')).toHaveLength(0);
  });
});
