import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Islem } from '#paylasilan/islemler.ts';
import { KAPALI } from '../sabitler.ts';
import { kayitYazmalari, kmAc, kmKayitIslemi, MUAYENECI, MUHENDIS, OKUYAN, YONETICI } from '../test-ortak.tsx';
import type { KmVerisi } from '../veri.ts';
import { kmYetkisiKur } from '../yetki.ts';
import { dofAlanlari } from './DofFormu.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const DOF = { _id: 'c1', no: 'DOF-2026-0001', baslik: 'Çap sapması', acilis: '2026-10-01', termin: '2026-11-01', sorumlu: 'Deneme', durum: 'Açık', adim: 2 };
const NCR = { _id: 'n1', no: 'NCR-2026-0001', tarih: '2026-10-01', durum: 'Açık', parcaNo: 'P-1', tanim: 'Çap ölçü dışı' };

const adimi = async (no: string) => within(await screen.findByRole('region', { name: `DÖF ${no}` }));
const islemler = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Kayıt işlemleri' }));
  return (await screen.findAllByRole('menuitem')).map((m) => m.textContent);
};
const govde = (y: { govde: unknown }) => JSON.stringify(y.govde);

describe('DÖF yetkileri', () => {
  it('yazan düzenler; siler yalnız yönetici (229 a)', async () => {
    for (const [kisi, siler] of [[YONETICI, true], [MUHENDIS, false]] as const) {
      kmAc('uygunsuzluklar?ac=c1', kisi, { capa: [DOF] });
      expect((await adimi('DOF-2026-0001')).getByRole('button', { name: 'DÖF formunu aç' })).toBeTruthy();
      expect((await islemler()).includes('Sil')).toBe(siler);
      cleanup(); vi.unstubAllGlobals();
    }
  });

  it('yalnız okuyan adımın kaçta olduğunu okur; yazma düğmesi ve 8D kutusu çıkmaz', async () => {
    kmAc('uygunsuzluklar?ac=c1', OKUYAN, { capa: [DOF] });
    const s = await adimi('DOF-2026-0001');
    expect(s.getByText('2/8 adım tamam, sorumlu Deneme.')).toBeTruthy();
    expect(s.queryAllByRole('button')).toEqual([]);
  });

  it('kapalı DÖF düzenlenmez, 8D kutuları değişmez (228)', async () => {
    kmAc('uygunsuzluklar?ac=c1', YONETICI, { capa: [{ ...DOF, durum: KAPALI, adim: 8 }] });
    const s = await adimi('DOF-2026-0001');
    expect(s.getByText('8/8')).toBeTruthy();
    expect(s.queryAllByRole('button')).toEqual([]);
  });

  it('kapama seçeneği yalnız mühendise çıkar', () => {
    const veri = { ncr: [], capa: [] } as unknown as KmVerisi;
    const durumlar = (onayla: boolean) => dofAlanlari(veri, kmYetkisiKur({ oku: true, yaz: true, onayla }, false), null)
      .find((a) => a.k === 'durum')?.secenekler;
    expect(durumlar(false)).not.toContain(KAPALI);
    expect(durumlar(true)).toContain(KAPALI);
  });
});

describe('DÖF kaydı', () => {
  it('muayeneci 8D kutusunu işaretleyip kaydeder', async () => {
    const { yazmalar } = kmAc('uygunsuzluklar?ac=c1', MUAYENECI, { capa: [DOF] });
    const s = await adimi('DOF-2026-0001');
    fireEvent.click(within(s.getByRole('group', { name: '8D adımları' })).getByRole('button', { name: /^3 / }));
    fireEvent.click(s.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'capa')).toHaveLength(1));
    expect(govde(kayitYazmalari(yazmalar, 'capa')[0]!)).toContain('"adim":3');
  });

  it('NCR\'den açılan DÖF kaydedilince NCR "DÖF açıldı" olur', async () => {
    const { yazmalar } = kmAc('uygunsuzluklar', MUHENDIS, { ncr: [NCR] });
    fireEvent.click(await screen.findByText('NCR-2026-0001'));
    await kmKayitIslemi('DÖF aç');
    fireEvent.change(await screen.findByLabelText(/Sorumlu/), { target: { value: 'Deneme Mühendis' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'ncr')).toHaveLength(1));
    expect(govde(kayitYazmalari(yazmalar, 'capa')[0]!)).toContain('"ncrRef":"n1"');
    expect(govde(kayitYazmalari(yazmalar, 'ncr')[0]!)).toContain('"durum":"DÖF açıldı"');
  });
});

describe('denetim bulgusunun DÖF\'ü (4881)', () => {
  const BULGU = {
    ...DOF, _id: 'c9', no: 'DOF-2030-0009', baslik: 'Örnek soru', adim: 8, kokNeden: 'Örnek neden', aksiyon: 'Örnek faaliyet', etkinlik: 'Etkin', etkinlikKanit: 'Örnek kanıt',
    kaynak: 'denetim-hazirlik', kaynakAnahtari: 'DNT-2030-004|12', kaynakMadde: '8.4', kaynakSeviye: 'major', kaynakAciklama: 'Örnek eksik kayıt',
  };
  const MUDUR = { kullanici: { id: 8, ad: 'Deneme Müdür', islemler: ['kalite-merkezi.oku', 'kalite-merkezi.onayla', 'kalite-merkezi.denetim-dofu-kapat'] as Islem[] }, yonetici: false };

  it('kapatma yetkilisi dört alanı ve kaynağı görüp notuyla kapatır; gövde içerik taşımaz', async () => {
    kmAc('uygunsuzluklar?ac=c1', MUDUR, { capa: [BULGU, DOF] });
    expect((await adimi('DOF-2026-0001')).queryByRole('button', { name: 'DÖF\'ü kapat' })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    const { yazmalar } = kmAc('uygunsuzluklar?ac=c9', MUDUR, { capa: [BULGU, DOF] });
    const s = await adimi('DOF-2030-0009');
    expect(s.getByText('İç denetim DNT-2030-004')).toBeTruthy();
    fireEvent.click(s.getByRole('button', { name: 'DÖF\'ü kapat' }));
    const pencere = await screen.findByRole('dialog', { name: 'DOF-2030-0009 kapatılsın mı?' });
    for (const metin of ['Örnek neden', 'Örnek faaliyet', 'Etkin', 'Örnek kanıt', 'Örnek eksik kayıt', 'Majör', '8.4']) expect(within(pencere).getByText(metin)).toBeTruthy();
    expect(within(pencere).queryByRole('link', { name: /DNT/ })).toBeNull();
    // Geri alınamayacağı, bulgudan önce okunur: küçük ekranda kaydırmadan görünen yer pencerenin başıdır.
    const uyari = within(pencere).getByText('Kapanan kayıt değiştirilemez ve yeniden açılamaz.');
    expect(uyari.compareDocumentPosition(within(pencere).getByText('Örnek eksik kayıt')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/^Not/), { target: { value: ' Örnek not ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'DÖF\'ü kapat' }));
    await waitFor(() => { expect(yazmalar).toEqual([{ yol: '/kalite-merkezi/dof/c9/kapat', govde: { surum: 1, not: 'Örnek not' } }]); });
  });

  it('kapatma reddedilirse pencere ve yazılan not durur, neden bildirimle de söylenir', async () => {
    kmAc('uygunsuzluklar?ac=c9', MUDUR, { capa: [BULGU] }, { ret: (yol) => yol === '/kalite-merkezi/dof/c9/kapat' });
    fireEvent.click((await adimi('DOF-2030-0009')).getByRole('button', { name: 'DÖF\'ü kapat' }));
    const pencere = await screen.findByRole('dialog', { name: 'DOF-2030-0009 kapatılsın mı?' });
    fireEvent.change(within(pencere).getByLabelText(/^Not/), { target: { value: 'Örnek not' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'DÖF\'ü kapat' }));
    const neden = (await within(pencere).findByRole('alert')).textContent ?? '';
    expect(neden).not.toBe('');
    expect(screen.getAllByText(neden).length).toBeGreaterThan(1);
    expect(within(pencere).getByLabelText<HTMLTextAreaElement>(/^Not/).value).toBe('Örnek not');
  });

  it('eksik varken kapatma düğmesi çıkmaz, eksik adıyla yazar; ek kanıt sayılır', async () => {
    kmAc('uygunsuzluklar?ac=c9', MUDUR, { capa: [{ ...BULGU, etkinlikKanit: '', aksiyon: '' }], belge: [{ _id: 'b1', ad: 'ornek.pdf', bagli: { col: 'capa', id: 'c9' } }] });
    fireEvent.click((await adimi('DOF-2030-0009')).getByRole('button', { name: 'DÖF\'ü kapat' }));
    const pencere = await screen.findByRole('dialog', { name: 'DOF-2030-0009 henüz kapatılamaz' });
    expect(within(pencere).getByText('Tamamlanacak: yapılan faaliyet.')).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'DÖF\'ü kapat' })).toBeNull();
  });

  it('T-b: Kalite düzenleyip kaydedince kaynak, sorumlu ve termin gövdede kalır; "Kapalı" seçeneği çıkmaz', async () => {
    const { yazmalar } = kmAc('uygunsuzluklar?ac=c9', MUHENDIS, { capa: [{ ...BULGU, sorumluKisi: { id: 4, ad: 'Deneme' } }] });
    const s = await adimi('DOF-2030-0009');
    expect(s.queryByRole('button', { name: 'DÖF\'ü kapat' })).toBeNull();
    fireEvent.click(s.getByRole('button', { name: 'DÖF formunu aç' }));
    const baslik = await screen.findByLabelText(/Problem başlığı/), form = within(baslik.closest('[role="dialog"]') as HTMLElement);
    expect(form.getByText('Örnek eksik kayıt')).toBeTruthy();
    fireEvent.change(baslik, { target: { value: 'Örnek soru 2' } });
    fireEvent.click(form.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'capa')).toHaveLength(1));
    const { _id, ...once } = BULGU;
    expect(_id).toBe('c9');
    expect((kayitYazmalari(yazmalar, 'capa')[0]!.govde as { govde: object }).govde).toMatchObject({ ...once, baslik: 'Örnek soru 2', sorumluKisi: { id: 4, ad: 'Deneme' } });
    const veri = { ncr: [], capa: [] } as unknown as KmVerisi;
    const yetki = kmYetkisiKur({ oku: true, yaz: true, onayla: true }, false);
    expect(dofAlanlari(veri, yetki, BULGU).find((a) => a.k === 'durum')?.secenekler).not.toContain(KAPALI);
  });
});
