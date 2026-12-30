import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { EmirElle, EmirStatuCevabi, SonDurum } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { SonDurumHucresi, StatuHucresi, type StatuAdimi, type StatuHucresiOzellikleri } from './DurumHucreleri.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ZAMAN = '2026-11-23T08:00:00.000Z';
const ELLE: EmirElle = { id: 7, statu: 'malzeme', not: 'Kütük gelmedi', kisiAdi: 'ORN-Kişi', zaman: ZAMAN };
const ADIM: StatuAdimi = { isEmriId: 12, opNo: 20, ad: 'Tornalama', sistemStatusu: 'baslayabilir', elle: null };
const EMIR: StatuHucresiOzellikleri = { emirId: 1, emirNo: 'UE-1', emirDurumu: 'planli', adim: null, elle: null, yazilir: true };
const CEVAP = (ek: Partial<EmirStatuCevabi> = {}): EmirStatuCevabi => ({ emirDurumu: 'planli', elle: null, gecmis: [], ...ek });
const HATA = (mesaj: string) => json(409, { kod: 'CAKISMA', mesaj });

function kur(hucre: ReactNode, cevaplar: Parameters<typeof sunucuKur>[1] = {}) {
  const satir = vi.fn();
  const istekler = sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/1/elle-statu': () => json(200, CEVAP()), ...cevaplar });
  ac([{ yol: '/deneme', ekran: () => <div onClick={satir}>{hucre}</div> }], '/deneme');
  return { satir, posts: () => istekler.filter((i) => i.yontem === 'POST') };
}
const dugme = (ad: RegExp) => screen.findByRole('button', { name: ad });
const sec = (ad: string | RegExp) => { fireEvent.click(screen.getByRole('radio', { name: ad })); };

describe('Durum hücresi (5656)', () => {
  it('emirde elle durum yazılır: görülen durum ve kayıt gövdede; satır açılmaz; pencere kapanır', async () => {
    const { satir, posts } = kur(<StatuHucresi {...EMIR} />, { 'POST /uretim-emirleri/1/elle-statu': () => json(200, CEVAP({ elle: ELLE })) });
    fireEvent.click(await dugme(/^UE-1: durum Planlı, değiştir$/));
    const pencere = await screen.findByRole('dialog', { name: 'UE-1 · Durum' });
    expect((within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(pencere).queryByRole('button', { name: 'Otomatiğe dön' }), 'emir zaten otomatikte').toBeNull();
    sec('Malzeme bekliyor');
    fireEvent.change(within(pencere).getByRole('textbox'), { target: { value: ' Kütük gelmedi ' } });
    const kaydet = within(pencere).getByRole('button', { name: 'Kaydet' });
    fireEvent.click(kaydet);
    fireEvent.click(kaydet);
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(posts().map((p) => p.govde)).toEqual([{ statu: 'malzeme', not: 'Kütük gelmedi', emirDurumu: 'planli', oncekiId: null }]);
    expect(satir).not.toHaveBeenCalled();
  });

  it('elle durumda otomatik durum da yazar; Otomatik seçilince görülen kayıtla kaldırılır', async () => {
    const { posts } = kur(<StatuHucresi {...EMIR} elle={ELLE} />, { 'POST /uretim-emirleri/1/elle-statu-kaldir': () => json(200, CEVAP()) });
    const d = await dugme(/durum Malzeme bekliyor, elle, değiştir/);
    expect((d).textContent).toContain('elle · ORN-KişiOtomatik: Planlı');
    expect(d.title).toContain('ORN-Kişi');
    fireEvent.click(d);
    sec(/^Otomatik/);
    fireEvent.click(screen.getByRole('button', { name: 'Otomatiğe dön' }));
    await waitFor(() => { expect(posts().map((p) => p.govde)).toEqual([{ oncekiId: 7 }]); });
  });

  it('araya başkası girdiyse ileti ve yeni hâl görünür, seçim ve not silinmez, ikinci basış yeni kaydın üstüne yazar', async () => {
    let n = 0;
    const { posts } = kur(<StatuHucresi {...EMIR} />, {
      'GET /uretim-emirleri/1/elle-statu': () => json(200, CEVAP({ elle: n === 0 ? null : ELLE, gecmis: [{ id: 5, olay: 'dustu', statu: null, not: null, kisiAdi: null, zaman: ZAMAN }] })),
      'POST /uretim-emirleri/1/elle-statu': () => { n += 1; return n === 1 ? HATA('Emrin durumu bu arada değişti.') : json(200, CEVAP()); },
    });
    fireEvent.click(await dugme(/UE-1: durum/));
    expect(await screen.findByText('Emrin durumu değişti, elle durum kalktı')).toBeTruthy();
    sec('Diğer');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Benim notum' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Emrin durumu bu arada değişti.');
    expect(await screen.findByText(/Şu an elle: Malzeme bekliyor/)).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Benim notum');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(posts().map((p) => (p.govde as { oncekiId: number | null }).oncekiId)).toEqual([null, 7]); });
  });

  it('Esc pencereyi kapatır, odak hücreye döner, istek gitmez (T20)', async () => {
    const { satir, posts } = kur(<StatuHucresi {...EMIR} />);
    const d = await dugme(/UE-1: durum/);
    d.focus();
    fireEvent.click(d);
    sec('Diğer');
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Diğer' }), { key: 'Escape' });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(document.activeElement).toBe(d);
    expect([posts().length, satir.mock.calls.length]).toEqual([0, 0]);
  });

  it('yazılamayan emirde ve yetkisizde düğme yoktur, durum okunur', async () => {
    kur(<><StatuHucresi {...EMIR} emirDurumu="bitti" /><StatuHucresi {...EMIR} engel="Emir beklemede." /><StatuHucresi {...EMIR} elle={ELLE} yazilir={false} /></>);
    expect(await screen.findByText('Üretimi bitti')).toBeTruthy();
    expect(screen.getByTitle(/Emir beklemede/)).toBeTruthy();
    expect(screen.getByTitle(/^Elle: Malzeme bekliyor · ORN-Kişi/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /durum/ })).toBeNull();
  });

  it('adımda kendi ucuna gider; çalışan adımda uyarır ve düğme "Yine de yaz" olur; biten adımda yalnız otomatiğe dönülür', async () => {
    const { posts } = kur(<>
      <StatuHucresi {...EMIR} emirDurumu="basladi" adim={{ ...ADIM, sistemStatusu: 'uretimde' }} />
      <StatuHucresi {...EMIR} emirDurumu="basladi" adim={{ ...ADIM, isEmriId: 11, opNo: 10, sistemStatusu: 'bitti' }} />
      <StatuHucresi {...EMIR} emirDurumu="basladi" adim={{ ...ADIM, isEmriId: 13, opNo: 30, sistemStatusu: 'bitti', elle: ELLE }} />
    </>, { 'POST /adimli-emirler/1/is-emirleri/12/statu-yaz': () => json(200, {}) });
    fireEvent.click(await dugme(/OP 20 Tornalama: durum Üretimde/));
    expect(screen.queryByRole('status')).toBeNull();
    sec('Makine hazır değil');
    expect((screen.getByRole('status')).textContent).toContain('şu an terminalde çalışıyor');
    fireEvent.click(screen.getByRole('button', { name: 'Yine de yaz' }));
    await waitFor(() => { expect(posts().map((p) => p.govde)).toEqual([{ statu: 'makine', not: null, sistemStatusu: 'uretimde' }]); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(screen.queryByRole('button', { name: /OP 10/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /OP 30/ }));
    expect((screen.getByRole('radio', { name: 'Diğer' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('radio', { name: /^Otomatik/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('Son durum hücresi (5656)', () => {
  const NOT: SonDurum = { id: 3, metin: 'Takım yarın', etiket: null, kisiAdi: 'ORN-Kişi', zaman: ZAMAN };
  const UC = '/adimli-emirler/1/is-emirleri/12/son-durum';
  it('adım notu kendi ucuna nedensiz yazılır; 409 metni silmez, yeni notun üstüne yazılır', async () => {
    let n = 0;
    const { satir, posts } = kur(<SonDurumHucresi emirId={1} emirNo="UE-1" isEmriId={12} baslik="UE-1 · OP 20" sonDurum={null} yazilir />, {
      [`GET ${UC}`]: () => json(200, { kayitlar: n === 0 ? [] : [NOT] }),
      [`POST ${UC}`]: () => { n += 1; return n === 1 ? HATA('Başka biri değiştirdi.') : json(200, { kayitlar: [] }); },
    });
    fireEvent.click(await dugme(/^UE-1 · OP 20: son durum yok, yaz$/));
    expect(await screen.findByText('Henüz not yazılmadı.')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Benim notum' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Başka biri değiştirdi.');
    expect(await screen.findByText('Takım yarın')).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Benim notum');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(posts().map((p) => p.govde)).toEqual([{ metin: 'Benim notum', oncekiId: null }, { metin: 'Benim notum', oncekiId: 3 }]);
    expect(satir).not.toHaveBeenCalled();
  });

  it('Temizle metinsiz kayıt gönderir, emirde nedeni de kaldırır; temizlenmiş notta ve notsuz emirde kapalıdır', async () => {
    const BOS: SonDurum = { id: 4, metin: null, etiket: null, kisiAdi: 'ORN-Kişi', zaman: ZAMAN };
    const EMIR_UCU = '/uretim-emirleri/1/son-durum';
    const { posts } = kur(
      <><SonDurumHucresi emirId={1} emirNo="UE-1" isEmriId={null} sonDurum={{ ...NOT, etiket: 'malzeme' }} yazilir /><SonDurumHucresi emirId={2} emirNo="UE-2" isEmriId={null} sonDurum={BOS} yazilir /></>,
      { [`GET ${EMIR_UCU}`]: () => json(200, { kayitlar: [NOT] }), 'GET /uretim-emirleri/2/son-durum': () => json(200, { kayitlar: [BOS] }), [`POST ${EMIR_UCU}`]: () => json(200, { kayitlar: [] }) },
    );
    fireEvent.click(await dugme(/^UE-1: son durum Malzeme|^UE-1: son durum .*Takım yarın/));
    fireEvent.click(await dugme(/^Temizle$/));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(posts().map((p) => [p.yol, p.govde])).toEqual([[EMIR_UCU, { metin: null, etiket: null, oncekiId: 3 }]]);
    fireEvent.click(await dugme(/^UE-2: /));
    expect((await dugme(/^Temizle$/) as HTMLButtonElement).disabled).toBe(true);
  });

  it('yetkisiz kişi notu ve geçmişi okur, not yoksa hücre boştur', async () => {
    kur(<><SonDurumHucresi emirId={1} emirNo="UE-1" isEmriId={12} sonDurum={NOT} yazilir={false} /><SonDurumHucresi emirId={2} emirNo="UE-2" isEmriId={null} sonDurum={null} yazilir={false} /></>,
      { [`GET ${UC}`]: () => json(200, { kayitlar: [NOT] }) });
    fireEvent.click(await dugme(/UE-1: son durum Takım yarın, geçmişi gör/));
    expect(await screen.findByRole('heading', { name: 'Geçmiş' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /UE-2/ })).toBeNull();
  });
});
