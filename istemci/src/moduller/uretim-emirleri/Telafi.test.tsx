import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Emir, EmirAyrintiCevabi, TelafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Menu, type MenuOgesi } from '../../ortak/arayuz/index.ts';
import { EmirAyrintisi, type EmirParcalari } from './EmirAyrintisi.tsx';
import { isAcmaCevabiYap } from './is-acma/test-ortak.ts';
import { telafiAdresi, telafiGerekmez } from './Telafi.tsx';
import { OKUYUCU, YAZAR, ac, json, sunucuKur } from './test-ortak.tsx';

// 4322 a: emir sayfasında "Telafi emri aç" menü maddesi, pencere ve telafi bağı satırı. Sayılar sunucudandır; veriler uydurmadır.
const TEMEL = {
  parcaNo: 'ORN-001', parcaAd: 'Deneme mil', adet: 20, istasyon: { id: 3, ad: 'Deneme Tezgah 1' }, acan: { id: 7, ad: 'Deneme Planlamaci' },
  acilma: '2026-10-06T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null, malzemeNo: 41,
};
const KAYNAK = { ...TEMEL, id: 1, emirNo: 'ORN-1', durum: 'basladi' } satisfies Emir;
const TELAFI = { ...TEMEL, id: 5, emirNo: 'ORN-5', durum: 'planli', adet: 5 } satisfies Emir;
const DURUM: TelafiDurumuCevabi = {
  kaynak: { id: 1, emirNo: 'ORN-1' }, hurda: 3, red: 2, fazla: 0, onceki: 0, onerilen: 5, kuruldaki: 0, teslim: '2027-03-10', engel: null, telafiler: [], telafiKaynagi: null,
};

const parcalar: EmirParcalari = {
  sar: (i) => i,
  islemler: (_id, ek: readonly MenuOgesi[]) => (ek.length > 0 ? <Menu etiket="Emir işlemleri" metin="İşlemler" ogeler={[...ek]} /> : <p>Ek işlem yok</p>),
  adimlar: () => null,
  malzeme: () => null,
};
const AyrintiR = () => <EmirAyrintisi parcalar={parcalar} />;
const ekran = [{ yol: '/uretim-emirleri/:id', ekran: AyrintiR }];
const IS_ACMA = () => json(200, isAcmaCevabiYap());
const ayrinti = (emir: Emir) => json(200, { emir, kayitlar: [] } satisfies EmirAyrintiCevabi);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function menuAc(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: 'Emir işlemleri' }));
  return screen.findByRole('menuitem', { name: 'Telafi emri aç' });
}

describe('4322 telafi emri: emir sayfası', () => {
  it('menüden pencere açılır; hurda, red ve önerilen sunucudan; açılış tekrar korumalı komutla önerilen adet ve kaynağın teslimiyle gider', async () => {
    const istekler = sunucuKur(YAZAR, {
      'GET /uretim-emirleri/1': () => ayrinti(KAYNAK),
      'GET /adimli-emirler/1/is-acma': IS_ACMA, 'GET /adimli-emirler/1/telafi': () => json(200, DURUM),
      'POST /adimli-emirler/1/telafi-ac': () => json(200, { uretimEmriId: 5, emirNo: 'ORN-5' }),
    });
    ac(ekran, '/uretim-emirleri/1');
    fireEvent.click(await menuAc());
    const pencere = await screen.findByRole('dialog', { name: 'Telafi emri aç' });
    await within(pencere).findByLabelText('Adet');
    expect(within(pencere).getByText('Hurda 3')).toBeTruthy();
    expect(within(pencere).getByText('Red 2')).toBeTruthy();
    expect((within(pencere).getByLabelText('Adet') as HTMLInputElement).value).toBe('5');
    expect((within(pencere).getByLabelText('Teslim') as HTMLInputElement).value).toBe('2027-03-10');
    expect(within(pencere).queryByRole('checkbox')).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Telafi emrini aç' }));
    await screen.findByText('Telafi emri açıldı: ORN-5.');
    const komut = istekler.find((i) => i.yontem === 'POST')!;
    expect(komut.govde).toEqual({ adet: 5, teslim: '2027-03-10', fazlaOnay: false });
    expect(komut.kimlik).toBeTruthy();
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('Kalite Merkezi\'nin gittiği adres (koldan da) pencereyi doğrudan açar; kaynak sunucunun bulduğu kök emirdir', async () => {
    sunucuKur(YAZAR, {
      'GET /uretim-emirleri/5': () => ayrinti({ ...KAYNAK, id: 5, emirNo: 'ORN-1-K1' }),
      'GET /adimli-emirler/5/is-acma': IS_ACMA, 'GET /adimli-emirler/5/telafi': () => json(200, DURUM),
    });
    ac(ekran, telafiAdresi(5));
    expect(await screen.findByRole('dialog', { name: 'Telafi emri aç' })).toBeTruthy();
  });

  it('önerilenden fazla adet onay kutusu ister; işaretsiz gönderilmez, işaretlenince fazlaOnay ile gider', async () => {
    const istekler = sunucuKur(YAZAR, {
      'GET /uretim-emirleri/1': () => ayrinti(KAYNAK),
      'GET /adimli-emirler/1/is-acma': IS_ACMA, 'GET /adimli-emirler/1/telafi': () => json(200, DURUM),
      'POST /adimli-emirler/1/telafi-ac': () => json(200, { uretimEmriId: 5, emirNo: 'ORN-5' }),
    });
    ac(ekran, '/uretim-emirleri/1');
    fireEvent.click(await menuAc());
    const pencere = await screen.findByRole('dialog', { name: 'Telafi emri aç' });
    await within(pencere).findByLabelText('Adet');
    fireEvent.change(within(pencere).getByLabelText('Adet'), { target: { value: '7' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Telafi emrini aç' }));
    expect(within(pencere).getByText('Önerilenden fazla adet için onay kutusunu işaretleyin.')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Önerilenden (5) fazla adetle açılacağını onaylıyorum' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Telafi emrini aç' }));
    await screen.findByText('Telafi emri açıldı: ORN-5.');
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ adet: 7, teslim: '2027-03-10', fazlaOnay: true });
  });

  it('sunucu arada açılan telafiyle onay isterse kutu görünür, ileti tekrarlanmaz', async () => {
    let deneme = 0;
    sunucuKur(YAZAR, {
      'GET /uretim-emirleri/1': () => ayrinti(KAYNAK),
      'GET /adimli-emirler/1/is-acma': IS_ACMA, 'GET /adimli-emirler/1/telafi': () => json(200, DURUM),
      'POST /adimli-emirler/1/telafi-ac': (g) => {
        deneme += 1;
        return (g as { fazlaOnay: boolean }).fazlaOnay
          ? json(200, { uretimEmriId: 6, emirNo: 'ORN-6' })
          : json(409, { kod: 'CAKISMA', mesaj: 'Önerilen 0 adetten fazla.', alan: 'fazlaOnay' });
      },
    });
    ac(ekran, '/uretim-emirleri/1');
    fireEvent.click(await menuAc());
    const pencere = await screen.findByRole('dialog', { name: 'Telafi emri aç' });
    await within(pencere).findByLabelText('Adet');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Telafi emrini aç' }));
    const kutu = await within(pencere).findByRole('checkbox');
    fireEvent.click(kutu);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Telafi emrini aç' }));
    await screen.findByText('Telafi emri açıldı: ORN-6.');
    expect(deneme).toBe(2);
  });

  it('telafi edilecek adet yoksa ya da kaynak rotasızsa madde pasif ve nedeni yazılı; okuyucu maddeyi görmez', async () => {
    sunucuKur(YAZAR, { 'GET /uretim-emirleri/1': () => ayrinti(KAYNAK), 'GET /adimli-emirler/1/is-acma': IS_ACMA, 'GET /adimli-emirler/1/telafi': () => json(200, { ...DURUM, hurda: 0, red: 0, onerilen: 0 }) });
    ac(ekran, '/uretim-emirleri/1');
    const madde = await menuAc();
    expect(madde.getAttribute('aria-disabled')).toBe('true');
    expect(within(madde).getByText('Telafi edilecek adet yok: üretimde yazılmış hurda ya da red yok.')).toBeTruthy();
    cleanup();
    sunucuKur(YAZAR, { 'GET /uretim-emirleri/1': () => ayrinti(KAYNAK), 'GET /adimli-emirler/1/is-acma': IS_ACMA, 'GET /adimli-emirler/1/telafi': () => json(200, { ...DURUM, engel: 'Deneme engel iletisi.' }) });
    ac(ekran, '/uretim-emirleri/1');
    expect(within(await menuAc()).getByText('Deneme engel iletisi.')).toBeTruthy();
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/1': () => ayrinti(KAYNAK), 'GET /adimli-emirler/1/is-acma': IS_ACMA, 'GET /adimli-emirler/1/telafi': () => json(200, DURUM) });
    ac(ekran, '/uretim-emirleri/1');
    expect(await screen.findByText('Ek işlem yok')).toBeTruthy();
  });

  it('4923: önerilen 0 iken neden hurdanın nasıl karşılandığını söyler', () => {
    const d = { hurda: 2, red: 1, fazla: 0, onceki: 0 };
    expect(telafiGerekmez({ ...d, onceki: 3 })).toBe('Telafi edilecek adet yok: hurda ve red önceki telafiyle karşılandı.');
    expect(telafiGerekmez({ ...d, fazla: 3 })).toBe('Telafi edilecek adet yok: hurda ve red fazla üretimle karşılandı.');
    expect(telafiGerekmez({ ...d, fazla: 1, onceki: 2 })).toBe('Telafi edilecek adet yok: hurda ve red fazla üretimle ve önceki telafiyle karşılandı.');
    expect(telafiGerekmez({ ...d, hurda: 0, red: 0, onceki: 2 })).toBe('Telafi edilecek adet yok: üretimde yazılmış hurda ya da red yok.');
  });

  it('4923: fazla üretilen pencerede yazar; telafi gerekenden çok kalınca bağ satırı adedi ve nedeni söyler', async () => {
    sunucuKur(YAZAR, { 'GET /uretim-emirleri/1': () => ayrinti(KAYNAK), 'GET /adimli-emirler/1/is-acma': IS_ACMA, 'GET /adimli-emirler/1/telafi': () => json(200, { ...DURUM, fazla: 1, onerilen: 4 }) });
    ac(ekran, telafiAdresi(1));
    const pencere = await screen.findByRole('dialog', { name: 'Telafi emri aç' });
    await within(pencere).findByLabelText('Adet');
    expect(within(pencere).getByText('Fazla üretilen 1')).toBeTruthy();
    expect(within(pencere).getByText('Önerilen 4 (hurda + red − fazla üretilen − önceki telafiler).')).toBeTruthy();
    cleanup();
    const telafiler = [{ id: 5, emirNo: 'ORN-5', adet: 5, durum: 'planli' as const }];
    for (const [d, not] of [
      [{ hurda: 1, red: 2, fazla: 0 }, 'Telafinin 2 adedi gereksiz: hurda ve red 3'],
      [{ hurda: 0, red: 0, fazla: 0 }, 'Telafinin 5 adedi gereksiz: hurda ya da red kalmadı'],
      [{ hurda: 5, red: 0, fazla: 1 }, 'Telafinin 1 adedi gereksiz: eksik zaten üretildi'],
      [{ hurda: 3, red: 0, fazla: 1 }, 'Telafinin 3 adedi gereksiz: hurda ve red 3, fazla üretilen 1'],
    ] as const) {
      cleanup();
      sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/1': () => ayrinti(KAYNAK), 'GET /adimli-emirler/1/is-acma': IS_ACMA, 'GET /adimli-emirler/1/telafi': () => json(200, { ...DURUM, ...d, onceki: 5, onerilen: 0, telafiler }) });
      ac(ekran, '/uretim-emirleri/1');
      expect((await screen.findByLabelText('Telafi bağı')).textContent).toBe(`Telafi emirleri: ORN-5 5 adet ${not}`);
    }
  });

  it('iptal emirde madde yok', async () => {
    sunucuKur(YAZAR, {
      'GET /uretim-emirleri/1': () => ayrinti({ ...KAYNAK, durum: 'iptal', iptal: '2026-10-07T08:00:00+00:00' }),
      'GET /adimli-emirler/1/is-acma': IS_ACMA, 'GET /adimli-emirler/1/telafi': () => json(200, { ...DURUM, engel: 'İptal.' }),
    });
    ac(ekran, '/uretim-emirleri/1');
    fireEvent.click(await screen.findByRole('button', { name: 'Emir işlemleri' }));
    expect(await screen.findByRole('menuitem', { name: 'Rework aç' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Telafi emri aç' })).toBeNull();
  });

  it('4877: kararı kurul imzasındaki adet satırda ve pencerede yazar; öneri 0 iken telafi onay kutusuyla açılır', async () => {
    const metin = '3 adedin hurda ya da red kararı kurul imzasında';
    const istekler = sunucuKur(YAZAR, {
      'GET /uretim-emirleri/1': () => ayrinti(KAYNAK),
      'GET /adimli-emirler/1/is-acma': IS_ACMA, 'GET /adimli-emirler/1/telafi': () => json(200, { ...DURUM, hurda: 0, red: 0, onerilen: 0, kuruldaki: 3 }),
      'POST /adimli-emirler/1/telafi-ac': () => json(200, { uretimEmriId: 5, emirNo: 'ORN-5' }),
    });
    ac(ekran, '/uretim-emirleri/1');
    expect((await screen.findByLabelText('Telafi bağı')).textContent).toBe(metin);
    const oge = await menuAc();
    expect(oge.getAttribute('aria-disabled')).not.toBe('true');
    fireEvent.click(oge);
    const pencere = await screen.findByRole('dialog', { name: 'Telafi emri aç' });
    await within(pencere).findByLabelText('Adet');
    expect(within(pencere).getByText(new RegExp(`^${metin}\\. İmzalar tamamlanınca`))).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText('Adet'), { target: { value: '3' } });
    fireEvent.click(within(pencere).getByRole('checkbox'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Telafi emrini aç' }));
    await screen.findByText('Telafi emri açıldı: ORN-5.');
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ adet: 3, teslim: '2027-03-10', fazlaOnay: true });
  });

  it('kaynak emirde açılmış telafiler, telafi emrinde kaynağı bağlantıyla görünür', async () => {
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri/1': () => ayrinti(KAYNAK),
      'GET /adimli-emirler/1/is-acma': IS_ACMA, 'GET /adimli-emirler/1/telafi': () => json(200, { ...DURUM, onceki: 5, onerilen: 0, telafiler: [{ id: 5, emirNo: 'ORN-5', adet: 5, durum: 'planli' }] }),
      'GET /uretim-emirleri/5': () => ayrinti(TELAFI),
      'GET /adimli-emirler/5/is-acma': IS_ACMA, 'GET /adimli-emirler/5/telafi': () => json(200, { ...DURUM, kaynak: { id: 5, emirNo: 'ORN-5' }, hurda: 0, red: 0, onerilen: 0, telafiKaynagi: { id: 1, emirNo: 'ORN-1' } }),
    });
    ac(ekran, '/uretim-emirleri/1');
    const bag = await screen.findByLabelText('Telafi bağı');
    expect(bag.textContent).toBe('Telafi emirleri: ORN-5 5 adet');
    expect(within(bag).getByRole('link', { name: 'ORN-5' }).getAttribute('href')).toBe('/uretim-emirleri/5');
    cleanup();
    ac(ekran, '/uretim-emirleri/5');
    const kaynak = await screen.findByLabelText('Telafi bağı');
    expect(kaynak.textContent).toBe('Telafi emri, kaynağı ORN-1');
  });
});
