import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { KAPALI, MRB, NCR_DURUM } from '../sabitler.ts';
import { kayitYazmalari, kmAc, MUAYENECI, MUHENDIS, OKUYAN, YONETICI, type TestKullanicisi } from '../test-ortak.tsx';
import { kmYetkisiKur } from '../yetki.ts';
import { ncrAlanlari } from './NcrFormu.tsx';
import type { KmVerisi } from '../veri.ts';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const ACIK = { _id: 'n1', no: 'NCR-2026-0001', tarih: '2026-10-01', durum: 'Açık', parcaNo: 'P-1', tanim: 'Çap ölçü dışı', mrb: 'Karar bekliyor' };
const KAPALI_KAYIT = { _id: 'n2', no: 'NCR-2026-0002', tarih: '2026-09-01', durum: KAPALI, parcaNo: 'P-2', tanim: 'Çapak', mrb: 'Hurda' };

const satir = async (no: string) => (await screen.findByText(no)).closest('tr') as HTMLElement;
const secenekleri = (k: string, y: ReturnType<typeof kmYetkisiKur>) => {
  const veri = { ncr: [], sup: [] } as unknown as KmVerisi;
  const a = ncrAlanlari(veri, y, null).find((x) => x.k === k);
  return (a?.secenekler ?? []).map((s) => (Array.isArray(s) ? s[0] : s));
};

describe('Uygunsuzluklar yetkileri', () => {
  it('yönetici kayıt, düzenleme, DÖF açma ve silme düğmelerini görür', async () => {
    kmAc('uygunsuzluklar', YONETICI, { ncr: [ACIK] });
    const s = within(await satir('NCR-2026-0001'));
    expect(screen.getByRole('button', { name: /Uygunsuzluk kaydet/ })).toBeTruthy();
    expect(s.getByRole('button', { name: /Düzenle/ })).toBeTruthy();
    expect(s.getByRole('button', { name: /DÖF aç/ })).toBeTruthy();
    expect(s.getByRole('button', { name: /Sil/ })).toBeTruthy();
  });

  it('mühendis düzenler ama silemez (229 a)', async () => {
    kmAc('uygunsuzluklar', MUHENDIS, { ncr: [ACIK] });
    const s = within(await satir('NCR-2026-0001'));
    expect(s.getByRole('button', { name: /Düzenle/ })).toBeTruthy();
    expect(s.queryByRole('button', { name: /Sil/ })).toBeNull();
  });

  it('yalnız okuyana yazma düğmesi çıkmaz, rapor kalır', async () => {
    kmAc('uygunsuzluklar', OKUYAN, { ncr: [ACIK] });
    const s = within(await satir('NCR-2026-0001'));
    expect(screen.queryByRole('button', { name: /Uygunsuzluk kaydet/ })).toBeNull();
    expect(s.queryByRole('button', { name: /Düzenle/ })).toBeNull();
    expect(s.queryByRole('button', { name: /DÖF aç/ })).toBeNull();
    expect(s.queryByRole('button', { name: /Sil/ })).toBeNull();
    expect(s.getByRole('button', { name: /Rapor/ })).toBeTruthy();
  });

  it('kapalı kayıtta düzenleme yoktur (228)', async () => {
    kmAc('uygunsuzluklar', YONETICI, { ncr: [KAPALI_KAYIT] });
    fireEvent.click(within(await screen.findByRole('group', { name: 'Durum' })).getByRole('button', { name: 'Tüm durumlar' }));
    const s = within(await satir('NCR-2026-0002'));
    expect(s.queryByRole('button', { name: /Düzenle/ })).toBeNull();
  });

  it('yönetici silmeyi onaylayınca silme ucuna gider', async () => {
    const { yazmalar } = kmAc('uygunsuzluklar', YONETICI, { ncr: [ACIK] });
    fireEvent.click(within(await satir('NCR-2026-0001')).getByRole('button', { name: /Sil/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sil' }));
    await waitFor(() => expect(yazmalar.some((y) => y.yol.endsWith('/kayitlar/ncr/n1/sil'))).toBe(true));
  });

  it('kapama ve MRB kararı yalnız mühendise seçenek olarak çıkar', () => {
    const muayeneci = kmYetkisiKur({ oku: true, yaz: true, onayla: false, geriYukle: false }, false);
    const muhendis = kmYetkisiKur({ oku: true, yaz: true, onayla: true, geriYukle: false }, false);
    expect(secenekleri('durum', muayeneci)).not.toContain(KAPALI);
    expect(secenekleri('mrb', muayeneci)).toEqual(['Karar bekliyor']);
    expect(secenekleri('durum', muhendis)).toEqual([...NCR_DURUM]);
    expect(secenekleri('mrb', muhendis)).toEqual([...MRB]);
  });

  it('4892: sistemin yazdığı "Müşteriye geri gönder" kararı kayıt açılınca seçeneklerde durur', () => {
    const muhendis = kmYetkisiKur({ oku: true, yaz: true, onayla: true, geriYukle: false }, false);
    const alan = ncrAlanlari({ ncr: [], sup: [] } as unknown as KmVerisi, muhendis, { mrb: 'Müşteriye geri gönder' } as never).find((x) => x.k === 'mrb');
    expect(alan?.secenekler).toEqual([...MRB, 'Müşteriye geri gönder']);
  });
});

describe('Uygunsuzluk kaydı', () => {
  it('muayeneci açık kaydı günceller; gövde kimliği ve değişikliği taşır', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
    const { yazmalar } = kmAc('uygunsuzluklar', MUAYENECI, { ncr: [ACIK] });
    fireEvent.click(within(await satir('NCR-2026-0001')).getByRole('button', { name: /Düzenle/ }));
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
    const { yazmalar } = kmAc('uygunsuzluklar', MUAYENECI, { ncr: [ACIK] });
    fireEvent.click(within(await satir('NCR-2026-0001')).getByRole('button', { name: /Düzenle/ }));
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
    const { yazmalar } = kmAc('uygunsuzluklar', MUAYENECI, { ncr: [{ ...ACIK, miktar: '3' }] });
    fireEvent.click(within(await satir('NCR-2026-0001')).getByRole('button', { name: /Düzenle/ }));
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
    const { yazmalar } = kmAc('uygunsuzluklar', MUAYENECI, { ncr: [{ ...ACIK, lot: 'L-1', miktar: '-3' }] });
    fireEvent.click(within(await satir('NCR-2026-0001')).getByRole('button', { name: /Düzenle/ }));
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
      kmAc('uygunsuzluklar', MUAYENECI, { ncr: [ACIK] }, {
        uc: (_yontem, yol) => (/\/kayitlar\/ncr\/[^/]+\/yaz$/.test(yol) ? new Response(JSON.stringify({ surum: 9, ...ileti }), { status: 200 }) : null),
      });
      const s = await satir('NCR-2026-0001');
      fireEvent.click(ac.rec ? within(s).getByRole('button', { name: /Düzenle/ }) : screen.getByRole('button', { name: /Uygunsuzluk kaydet/ }));
      if (!ac.rec) {
        fireEvent.change(await screen.findByLabelText(/Parça no/), { target: { value: 'ORN-HM-1' } });
        fireEvent.change(screen.getByLabelText(/Uygunsuzluk tanımı/), { target: { value: 'ORN çizik' } });
      }
      fireEvent.change(await screen.findByLabelText(/Lot \/ seri no/), { target: { value: 'LT-000001' } });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    };
    const gecer = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    it('ayrılan parça yeşil bildirimde yazar ve 8 saniye kalır', async () => {
      await kaydet({ bilgi: 'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet.' }, { rec: false });
      const metin = 'NCR kaydedildi. Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet.';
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
      expect(screen.getByText('NCR güncellendi')).toBeTruthy();
      await gecer(60_000);
      expect(screen.queryByText('NCR güncellendi')).toBeNull();
      expect(screen.queryByText(uyari)).toBeTruthy();
    });

    it('ileti yoksa bildirim bugünkü gibidir', async () => {
      await kaydet({}, { rec: true });
      await screen.findByText('NCR güncellendi');
      await gecer(5000);
      expect(screen.queryByText('NCR güncellendi')).toBeNull();
    });
  });

  it('düzenleme "Tek tek sor" kipinde özetten açılır, özetten kaydedilir', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'tek' }));
    const { yazmalar } = kmAc('uygunsuzluklar', MUAYENECI, { ncr: [ACIK] });
    fireEvent.click(within(await satir('NCR-2026-0001')).getByRole('button', { name: /Düzenle/ }));
    expect(await screen.findByText('Yanıtlarınız')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'ncr')).toHaveLength(1));
  });
  it('"Form ekle" yalnız kayıtlı uygunsuzlukta çıkar; bağlı formlar metin kimliğiyle istenir', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
    const istenen: string[] = [];
    const formcu: TestKullanicisi = { ...MUAYENECI, kullanici: { ...MUAYENECI.kullanici, islemler: [...MUAYENECI.kullanici.islemler, 'formlar.oku', 'formlar.doldur'] } };
    kmAc('uygunsuzluklar', formcu, { ncr: [ACIK] }, {
      uc: (_yontem, yol) => {
        if (!yol.startsWith('/formlar/')) return null;
        istenen.push(yol);
        return new Response(JSON.stringify({ kayitlar: [], dahaVar: false }), { status: 200, headers: { 'content-type': 'application/json' } });
      },
    });
    await satir('NCR-2026-0001');
    fireEvent.click(screen.getByRole('button', { name: /Uygunsuzluk kaydet/ }));
    expect(await screen.findByLabelText(/Lot \/ seri no/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Form ekle' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(await satir('NCR-2026-0001')).getByRole('button', { name: /Düzenle/ }));
    expect(await screen.findByRole('button', { name: 'Form ekle' })).toBeTruthy();
    expect(istenen).toEqual(['/formlar/kayitlar?baglamTur=ncr&baglamKimlik=n1']);
    expect(screen.getByText('Yeni sekmede açılır.'), 'düzenleme penceresinden ayrılmaz').toBeTruthy();
  });

  it('"Tek tek sor" kipinde "Form ara" alanında Enter alttaki formu ilerletmez, kaydetmez', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'tek' }));
    const formcu: TestKullanicisi = { ...MUAYENECI, kullanici: { ...MUAYENECI.kullanici, islemler: [...MUAYENECI.kullanici.islemler, 'formlar.oku', 'formlar.doldur'] } };
    const { yazmalar } = kmAc('uygunsuzluklar', formcu, { ncr: [ACIK] }, {
      uc: (_yontem, yol) => (yol.startsWith('/formlar/')
        ? new Response(JSON.stringify(yol.startsWith('/formlar/sablonlar') ? { sablonlar: [] } : { kayitlar: [{ id: 8, no: 'FK-2026-0008', sablonId: 3, kod: 'ORN-FR-021', ad: 'ORN-Form', revNo: '00', durum: 'taslak', hazirlayan: null, olusturma: '2026-12-24T08:00:00.000Z', guncelleme: null, baglam: null }], dahaVar: false }), { status: 200, headers: { 'content-type': 'application/json' } }) : null),
    });
    fireEvent.click(within(await satir('NCR-2026-0001')).getByRole('button', { name: /Düzenle/ }));
    const ek = await screen.findByTitle('Ek bilgiler');
    fireEvent.click(ek);
    expect(ek.getAttribute('aria-current')).toBe('step');
    // Bağlı formun bağlantısında Enter formu açar; engellenirse fireEvent false döner.
    expect(fireEvent.keyDown(await screen.findByRole('link', { name: /FK-2026-0008/ }), { key: 'Enter' })).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Form ekle' }));
    fireEvent.keyDown(await screen.findByRole('searchbox', { name: 'Form ara' }), { key: 'Enter' });
    expect(ek.getAttribute('aria-current')).toBe('step');
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Form ara' }), { key: 'Enter', ctrlKey: true });
    expect(kayitYazmalari(yazmalar, 'ncr')).toHaveLength(0);
  });
});
