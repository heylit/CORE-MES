import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { CAKISMA_YOLLARI, acikFormSinavi, baskasiYazarkenKaydet, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { BASLIKLAR_UYGUN, DEGERLENDIRICI, DEGERLENDIRME, KARARCI, KARAR_BEKLEYEN, RFQ, SABLONLAR, YAZAR, ac, json, sunucuKur, yazmalar } from './test-ortak.tsx';

// RFQ kartı yerinde düzenlenirken RFQ'yu başkası değiştirir: onun yazdığı uyarısız silinmez.
vi.mock('../../ortak/pdf/yazi-tipi.ts', () => ({ yaziTipleriniYukle: () => Promise.resolve('yerlesik') }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const DEGERLENDIRMEDE = { ...RFQ, durum: 'degerlendirmede', degerlendirme: { ...DEGERLENDIRME, basliklar: BASLIKLAR_UYGUN } } satisfies RfqAyrintisi;

const FORMLAR: { ad: string; kisi: Kullanici; rfq: RfqAyrintisi; yeni: RfqAyrintisi; adres: string; ac: string; form: string; kaydet: string; yaz: RegExp; degistir: (alan: HTMLElement) => void }[] = [
  {
    ad: 'ön teknik değerlendirme', kisi: DEGERLENDIRICI, rfq: DEGERLENDIRMEDE, adres: '/siparisler/rfq/41', ac: 'Düzenle', form: 'Ön teknik değerlendirme', kaydet: 'Ön tekniği kaydet', yaz: /on-teknik-yaz$|degerlendirme-yaz$/,
    yeni: { ...DEGERLENDIRMEDE, degerlendirme: { ...DEGERLENDIRMEDE.degerlendirme, acikSorular: 'Başkasının sorusu' } },
    degistir: (alan) => { fireEvent.change(within(alan).getByLabelText('Tahmini hazırlık (dk)'), { target: { value: '90' } }); },
  },
  {
    ad: 'GO / NO-GO kriterleri', kisi: KARARCI, rfq: KARAR_BEKLEYEN, adres: '/siparisler/rfq/41', ac: 'Karar ver', form: 'GO / NO-GO', kaydet: 'Puanları kaydet', yaz: /go-no-go-formu-yaz$/,
    yeni: KARAR_BEKLEYEN,
    degistir: (alan) => { fireEvent.click(within(within(alan).getByRole('radiogroup', { name: 'Termin riski' })).getByRole('radio', { name: '4 İyi' })); },
  },
  {
    ad: 'RFQ gereksinimleri', kisi: YAZAR, rfq: RFQ, adres: '/siparisler/rfq/41?sekme=rfq', ac: 'Formu doldur', form: 'RFQ gereksinimleri', kaydet: 'Formu kaydet', yaz: /rfq-formu-yaz$/,
    yeni: RFQ, degistir: () => undefined,
  },
];

describe('RFQ formu açıkken RFQ\'yu başkası değiştirir', () => {
  const formuAc = async (f: (typeof FORMLAR)[number]) => {
    sunucuKur(f.kisi, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, f.rfq) : undefined));
    const yeni = { ...f.yeni, surum: f.rfq.surum + 1 };
    const d = cakismaSunucusu({ oku: (y) => y === '/siparisler/rfq/41', yeni, yaz: f.yaz, yeniSurum: yeni.surum });
    ac(f.adres);
    fireEvent.click(await screen.findByRole('button', { name: f.ac }));
    const alan = await screen.findByRole('form', { name: f.form });
    f.degistir(alan);
    return { d, kaydet: () => { fireEvent.click(within(screen.getByRole('form', { name: f.form })).getByRole('button', { name: f.kaydet })); } };
  };

  it.each(FORMLAR.flatMap((f) => CAKISMA_YOLLARI.map((yol) => ({ f, yol, ad: f.ad }))))('$ad, $yol: onun yazdığı silinmez', async ({ f, yol }) => {
    const { d, kaydet } = await formuAc(f);
    expect(new Set(await baskasiYazarkenKaydet(yol, d, kaydet))).toEqual(new Set([409]));
  });

  it('"Kaydı yenile" formu onun yazdığıyla yeniden açar; üstüne yapılan değişiklik kaydedilir', async () => {
    const { d, kaydet } = await formuAc(FORMLAR[0]!);
    await baskasiYazarkenKaydet('arkada yenilendi', d, kaydet);
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
    const alan = await screen.findByRole('form', { name: 'Ön teknik değerlendirme' });
    expect(within(alan).getByLabelText<HTMLTextAreaElement>('Müşteriye açık sorular').value).toBe('Başkasının sorusu');
    expect(within(alan).queryByRole('alert')).toBeNull();
    kaydet();
    await waitFor(() => { expect(d.istekler.at(-1)).toMatchObject({ durum: 200, govde: { surum: DEGERLENDIRMEDE.surum + 1 } }); });
  });

  it('kriterler yazılıp karar reddedilirse yeniden denemede kriterler bir daha yazılmaz, karar yazılan sürümle gider', async () => {
    const gng = SABLONLAR.sablonlar[2]!.icerik;
    const YAZILAN = { ...KARAR_BEKLEYEN, surum: 2, formlar: { ...KARAR_BEKLEYEN.formlar, goNoGo: {
      kayitId: 9, sablonSurum: 1, icerik: gng, cevaplar: { 'termin-riski': { deger: '4', not: null } }, yazan: 'Deneme Mudur', zaman: '2026-11-29T10:00:00+03:00', puan: '4.00', oneri: 'go' as const,
    } } } satisfies RfqAyrintisi;
    let ret = true;
    const istekler = sunucuKur(KARARCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, KARAR_BEKLEYEN);
      if (yol.endsWith('/go-no-go-formu-yaz')) return json(200, YAZILAN);
      if (yol.endsWith('/karar')) {
        if (ret) { ret = false; return json(500, { kod: 'SUNUCU', mesaj: 'Deneme hatası.' }); }
        return json(200, { ...YAZILAN, durum: 'go', surum: 3 });
      }
      return undefined;
    });
    ac('/siparisler/rfq/41');
    fireEvent.click(await screen.findByRole('button', { name: 'Karar ver' }));
    const alan = await screen.findByRole('form', { name: 'GO / NO-GO' });
    FORMLAR[1]!.degistir(alan);
    fireEvent.click(within(alan).getByRole('button', { name: /^GO/ }));
    const goVer = async () => {
      fireEvent.click(within(alan).getByRole('button', { name: 'GO ver' }));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'GO ver' }));
    };
    await goVer();
    expect(await within(alan).findAllByText('Deneme hatası.')).not.toHaveLength(0);
    await goVer();
    await waitFor(() => { expect(yazmalar(istekler)).toHaveLength(3); });
    expect(yazmalar(istekler).map((i) => [i.yol.split('/').at(-1), (i.govde as { surum: number }).surum])).toEqual([['go-no-go-formu-yaz', 1], ['karar', 2], ['karar', 2]]);
  });
});

const BILGI = () => screen.getByRole('form', { name: 'RFQ bilgileri' });
acikFormSinavi('RFQ bilgileri', {
  ac: async () => {
    const eski = { ...RFQ, durum: 'taslak' as const };
    const yeni = { ...eski, surum: eski.surum + 1, konu: 'Başkasının konusu' };
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, eski) : undefined));
    const d = cakismaSunucusu({ oku: (y) => y === '/siparisler/rfq/41', yeni, yaz: /\/rfq\/41\/guncelle$/, yeniSurum: yeni.surum });
    ac('/siparisler/rfq/41?sekme=rfq');
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    await screen.findByRole('form', { name: 'RFQ bilgileri' });
    return d;
  },
  yaz: () => { fireEvent.change(within(BILGI()).getByLabelText('İlgili kişi'), { target: { value: 'Benim yazdığım' } }); },
  kaydet: () => { fireEvent.click(within(BILGI()).getByRole('button', { name: 'Kaydet' })); },
  gorur: () => { expect(within(BILGI()).getByLabelText<HTMLInputElement>(/^Konu/).value).toBe('Başkasının konusu'); },
});
