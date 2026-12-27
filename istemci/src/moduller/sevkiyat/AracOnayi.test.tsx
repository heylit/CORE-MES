import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { GunPlaniCevabi, PlanRotasi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { AracaVerPenceresi } from './AracaVerPenceresi.tsx';
import { bugun } from './bicim.ts';
import { onayliYukler } from './duraklar.ts';
import { HaritaVeAraclar } from './HaritaVeAraclar.tsx';
import { aractanAlinmis, plandakiRotalar } from './rota-duzeni.ts';
import { SevkiyatPlani } from './SevkiyatPlani.tsx';
import { GUN_PLANI, isSatiri } from './test-verisi.ts';

const BUGUN = bugun(), ONAY = '2026-10-08T07:00:00.000+03:00', SOFOR = { id: 7, ad: 'ORN Şoför A', uyari: null };
// Kamyonet 1 (1, 2 ve 3. iş) onaylı, Kamyon 1 (4. iş) taslak.
function yarim(kamyonet: Partial<PlanRotasi> = {}, plan: Partial<GunPlaniCevabi> = {}): GunPlaniCevabi {
  return {
    ...GUN_PLANI, tarih: BUGUN, bekleyen: [],
    araclar: GUN_PLANI.araclar.map((a) => (a.id === 1 ? { ...a, plaka: '00 ORN 01' } : a)),
    isler: GUN_PLANI.isler.map((i) => ({ ...i, tarih: BUGUN, durum: i.id === 4 ? 'planlandi' as const : 'yolda' as const })),
    rotalar: GUN_PLANI.rotalar.map((r) => (r.aracId === 1 ? { ...r, onaylandi: ONAY, sofor: SOFOR, ...kamyonet } : { ...r, sofor: { ...SOFOR, id: 8, ad: 'ORN Şoför B' }, ogeler: [{ isId: 4, alis: false }] })), ...plan,
  };
}
interface Istek { yol: string; govde: unknown }
function ac(plan: GunPlaniCevabi, ekran: React.ReactNode, adres = '/'): Istek[] {
  const yazilan: Istek[] = [], json = (g: unknown) => new Response(JSON.stringify(g), { status: 200 });
  vi.stubGlobal('fetch', vi.fn(async (a: string, ayar?: RequestInit) => {
    const yol = a.replace('/api', '');
    if (ayar?.method === 'POST') { yazilan.push({ yol, govde: JSON.parse(String(ayar.body)) }); return json({ ...plan, yerlesemeyen: [] }); }
    if (yol === '/oturum') return json({ kullanici: { id: 3, ad: 'ORN Kişi', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.plan-yaz', 'sevkiyat.is-yaz', 'sevkiyat.onayla'] } });
    if (yol === '/sevkiyat/harita') return json({ harita: null });
    if (yol.startsWith('/sevkiyat/soforler?')) return json({ soforler: [], sonSoforler: [] });
    if (yol.startsWith('/sevkiyat/planlar/')) return json(plan);
    if (yol.startsWith('/sevkiyat/tum-isler')) return json({ satirlar: [] });
    if (yol.startsWith('/sevkiyat/bekleyenler')) return json({ bekleyenler: [] });
    return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }), { status: 404 });
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}>{ekran}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return yazilan;
}
const ust = (aracId: number | null) => <HaritaVeAraclar tarih={BUGUN} bugun={BUGUN} satirlar={[]} secim={{ aracId, noktaId: null }} secimYaz={() => undefined} haritaAcik={false} ver={() => undefined} />;
const yol = (aracId: number, son: string) => `/sevkiyat/planlar/${BUGUN}/araclar/${String(aracId)}/${son}`;
const dugme = (ad: string | RegExp) => screen.findByRole<HTMLButtonElement>('button', { name: ad });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Araç başına onay (5104 D3b): hesaplar', () => {
  it('kayıtta onaylı araç gönderilmez; onaylı araçtaki iş araçtan alınmak istenirse bütün araçlar gider ki sunucu reddetsin', () => {
    const p = yarim(), idler = (l: { aracId: number }[]) => l.map((r) => r.aracId);
    expect(idler(plandakiRotalar(p))).toEqual([2]);
    expect(aractanAlinmis(p, 4)).toEqual([{ aracId: 2, kilitli: false, ogeler: [] }]);
    expect(idler(aractanAlinmis(p, 1))).toEqual([2, 1]);
  });
  it('yüklenecekler yalnız onaylı aracındır; götürülemeyen işin yükü o araçta beklenmez', () => {
    const p = yarim(), isler = new Map(p.isler.map((i) => [i.id, i])), oku = (x: GunPlaniCevabi) => onayliYukler(x, isler).map((a) => [a.aracId, a.duraklar.flatMap((d) => d.isler.map((i) => i.id))]);
    expect(oku(p)).toEqual([[1, [3, 2, 1, 3]]]);
    expect(oku({ ...p, sonuclar: [{ aracId: 1, isId: 1, sonuc: 'yapilamadi', not: null }, { aracId: 1, isId: 2, sonuc: 'tamamlandi', not: null }] })).toEqual([[1, [3, 2, 3]]]);
    // Eski düzende bütün gün birlikte onaylıysa bütün araçlar yüklenir.
    expect(oku({ ...p, onaylandi: ONAY }).map(([id]) => id).sort()).toEqual([1, 2]);
  });
});

describe('Araç başına onay: sevkiyat işlerinin araçları', () => {
  it('biri onaylıyken öteki düzenlenir ve tek başına onaylanır; onaylı kartta plaka ipucudadır', async () => {
    const yazilan = ac(yarim(), ust(2));
    expect((await dugme(/Kamyonet 1.*Onaylı/)).title).toBe('00 ORN 01');
    const kamyon = screen.getByRole('region', { name: 'Kamyon 1' });
    await waitFor(() => { expect(within(kamyon).getAllByRole('combobox').length).toBeGreaterThan(0); });
    fireEvent.click(within(kamyon).getByRole('button', { name: 'Kamyon 1 aracını onayla' }));
    await waitFor(() => { expect(yazilan).toEqual([{ yol: yol(2, 'onayla'), govde: { surum: 2 } }]); });
    expect(await screen.findByText('Kamyon 1 onaylandı; gidecekler depo işlerine düştü.')).toBeTruthy();
  });
  it('onaylı aracın durakları değişmez; onayı yalnız o araç için kalkar', async () => {
    const yazilan = ac(yarim(), ust(1));
    const kaldir = await dugme('Kamyonet 1 onayını kaldır'), kamyonet = screen.getByRole('region', { name: 'Kamyonet 1' });
    expect(within(kamyonet).queryAllByRole('combobox')).toEqual([]);
    expect(within(kamyonet).getByRole('button', { name: 'Kamyonet 1 şoförü' })).toBeTruthy();
    fireEvent.click(kaldir);
    await waitFor(() => { expect(yazilan).toEqual([{ yol: yol(1, 'onayi-kaldir'), govde: { surum: 2 } }]); });
  });
  it('üstteki onay kalan araçları birlikte onaylar ve adlarını sorar; hepsi onaylıyken düğme yoktur', async () => {
    const yazilan = ac(yarim(), ust(null));
    fireEvent.click(await dugme('Kalanı onayla'));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kamyon 1 onaylansın mı?' })).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => { expect(yazilan.map((y) => y.yol)).toEqual([`/sevkiyat/planlar/${BUGUN}/onayla`]); });
    cleanup();
    const taslak = yarim({ onaylandi: null });
    ac(taslak, ust(null));
    fireEvent.click(await dugme('Hepsini onayla'));
    expect(await screen.findByRole('dialog', { name: '2 araç onaylansın mı?' })).toBeTruthy();
    cleanup();
    ac({ ...taslak, rotalar: taslak.rotalar.map((r) => ({ ...r, onaylandi: ONAY })) }, ust(null));
    await screen.findByText('Onaylı', { selector: '.tc-si-araclar-bas *' });
    expect(screen.queryByRole('button', { name: /(Hepsini|Kalanı) onayla/ })).toBeNull();
  });
  it('onay engeli olan araç onaylanmaz, nedeni ipucundadır; eski düzende onaylı günde onay araçtan kaldırılmaz', async () => {
    const p = yarim();
    ac({ ...p, rotalar: p.rotalar.map((r) => (r.aracId === 2 ? { ...r, onayEngelleri: ['Kamyon 1: şoför seçilmedi.'] } : r)) }, ust(2));
    const onayla = await dugme('Kamyon 1 aracını onayla');
    expect([onayla.disabled, onayla.title]).toEqual([true, 'Kamyon 1: şoför seçilmedi.']);
    cleanup();
    ac({ ...p, onaylandi: ONAY, rotalar: p.rotalar.map((r) => ({ ...r, onaylandi: ONAY })) }, ust(1));
    await dugme('Onayı kaldır');
    expect(screen.queryByRole('button', { name: 'Kamyonet 1 onayını kaldır' })).toBeNull();
  });
});

describe('Araç başına onay: araca verme penceresi', () => {
  it('yalnız onaylı araç kapalıdır ve nedenini yazar', async () => {
    const satir = isSatiri({ anahtar: 'kalem:51', kalemId: 51, kaynak: 'urun', yon: 'gidis', asama: 'havuzda', durum: 'arac-bekliyor', tasima: 'biz', yer: { noktaId: 3, ad: 'Örnek Fason B', adres: null }, is: { id: 9, tarih: BUGUN, durum: 'havuzda', tetiklendi: null } });
    const yazilan = ac(yarim(), <AracaVerPenceresi satirlar={[satir]} tarih={BUGUN} isYaz kapat={() => undefined} verildi={() => undefined} />);
    const kamyonet = await dugme(/^Kamyonet 1/);
    expect([kamyonet.disabled, kamyonet.textContent]).toEqual([true, 'Kamyonet 1 · 00 ORN 01Onaylı; önce onayı kaldırılır']);
    fireEvent.click(await dugme(/^Kamyon 1/));
    await waitFor(() => { expect(yazilan.map((y) => (y.govde as { aracId: number }).aracId)).toEqual([2]); });
  });
});

describe('Dönen araç (5104 D3c)', () => {
  const donen = { yolaCikis: '2026-10-08T07:42:00.000Z', dondu: true };
  const satir = isSatiri({ anahtar: 'kalem:51', kalemId: 51, kaynak: 'urun', yon: 'gidis', asama: 'havuzda', durum: 'arac-bekliyor', tasima: 'biz', yer: { noktaId: 3, ad: 'Örnek Fason B', adres: null }, is: { id: 9, tarih: BUGUN, durum: 'havuzda', tetiklendi: null } });
  const pencere = <AracaVerPenceresi satirlar={[satir]} tarih={BUGUN} isYaz kapat={() => undefined} verildi={() => undefined} />;
  it('araca ver penceresinde dönen araca basınca yeni sefer açılır, iş henüz verilmez', async () => {
    const yazilan = ac(yarim(donen), pencere);
    const kamyonet = await dugme(/^Kamyonet 1/);
    expect(kamyonet.textContent).toContain('Döndü; basınca 2. sefer açılır, sonra bir daha basın');
    fireEvent.click(kamyonet);
    await waitFor(() => { expect(yazilan).toEqual([{ yol: yol(1, 'yeni-sefer'), govde: { surum: 2 } }]); });
  });
  it('yoldaki araç kapalıdır; açılmış yeni sefere iş verilir', async () => {
    ac(yarim({ yolaCikis: donen.yolaCikis }), pencere);
    const yoldaki = await dugme(/^Kamyonet 1/);
    expect([yoldaki.disabled, yoldaki.textContent]).toEqual([true, 'Kamyonet 1 · 00 ORN 01Yolda; dönünce yeni sefer açılır']);
    cleanup();
    const yazilan = ac(yarim({ onaylandi: null, seferNo: 2, ogeler: [] }), pencere);
    const yeni = await dugme(/^Kamyonet 1/);
    expect(yeni.textContent).toContain('2. sefer · boş; vermek için basın');
    fireEvent.click(yeni);
    await waitFor(() => { expect(yazilan.map((y) => y.yol)).toEqual([`/sevkiyat/planlar/${BUGUN}/araca-ver`]); });
  });
  it('araç kartında "Döndü", ikinci seferde sefer sayısı yazar', async () => {
    ac(yarim(donen), ust(null));
    await dugme(/Kamyonet 1.*Döndü/);
    cleanup();
    ac(yarim({ onaylandi: null, seferNo: 2 }), ust(null));
    await dugme(/Kamyonet 1.*Taslak.*2\. sefer · \d durak/);
    cleanup();
    ac(yarim({ onaylandi: null, seferNo: 2, ogeler: [] }), ust(null));
    await dugme('Kamyonet 1 · 2. sefer');
  });
});

describe('Araç başına onay: günün planı', () => {
  const plan = (p: GunPlaniCevabi, adim: string) => ac(p, <SevkiyatPlani />, `/sevkiyat/plan?tarih=${BUGUN}&adim=${adim}`);
  it('biri onaylıyken kaçının onaylı olduğu yazar, kalan araç düzenlenir ve onaylanır', async () => {
    plan(yarim(), 'onay');
    expect(await screen.findByText('1/2 araç onaylı')).toBeTruthy();
    expect(await dugme('Kalan araçları onayla')).toBeTruthy();
    expect(await dugme('2. Onayla: 1 araç bekliyor')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Kamyonet 1' })).queryByRole('button', { name: /rotasını kilitle/ })).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Kamyon 1' })).getByRole('button', { name: /rotasını kilitle/ })).toBeTruthy();
  });
  it('sonuç yalnız yola çıkmış araçta girilir', async () => {
    plan(yarim(), 'teslim');
    await screen.findByText('1/2 araç onaylı');
    expect(screen.queryByRole('button', { name: /Teslim edildi|Alındı/ })).toBeNull();
    cleanup();
    plan(yarim({ yolaCikis: '2026-10-08T07:42:00.000Z' }), 'teslim');
    await screen.findByText('1/2 araç onaylı');
    expect((await screen.findAllByRole('button', { name: /Teslim edildi|Alındı/ })).length).toBeGreaterThan(0);
  });
  it('götürülemeyen iş yeniden havuzdadır: onaylı aracın sonucunda "yapılamadı", yeni aracında açık görünür', async () => {
    const p = yarim({ yolaCikis: '2026-10-08T07:42:00.000Z' }, { sonuclar: [{ aracId: 1, isId: 1, sonuc: 'yapilamadi', not: null }] });
    plan({ ...p, isler: p.isler.map((i) => (i.id === 1 ? { ...i, durum: 'havuzda' as const } : i)), bekleyen: [1] }, 'teslim');
    await screen.findByText('1/2 araç onaylı');
    expect(screen.getByText((_, e) => e?.tagName === 'SPAN' && e.textContent === '3/4 iş yerleşti')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Sevkiyat havuzu' })).getAllByRole('listitem')).toHaveLength(1);
  });
});

describe('İdari İşler bağı (5104 D6)', () => {
  const SERVISTE = "İdari İşler'de serviste", idari = (engel: string | null, uyarilar: string[] = []) => ({ idari: { engel, uyarilar } });
  // Kamyon 1 (2) taslak ve serviste, Kamyonet 1 (1) yalnız belge uyarılı.
  const servisli = (kamyonet: Partial<PlanRotasi> = {}): GunPlaniCevabi => {
    const p = yarim({ onaylandi: null, ...idari(null, ['Muayenesi 5 gün sonra bitiyor']), ...kamyonet });
    return { ...p, rotalar: p.rotalar.map((r) => (r.aracId === 2 ? { ...r, ...idari(SERVISTE) } : r)) };
  };
  const satir = isSatiri({ anahtar: 'is:9', kaynak: 'elle', yon: 'gidis', asama: 'havuzda', durum: 'arac-bekliyor', is: { id: 9, tarih: BUGUN, durum: 'havuzda', tetiklendi: null } });
  it('K21: araca ver penceresinde serviste olan seçilemez ve nedeni yazar; belge uyarısı seçimi durdurmaz', async () => {
    const yazilan = ac(servisli(), <AracaVerPenceresi satirlar={[satir]} tarih={BUGUN} isYaz kapat={() => undefined} verildi={() => undefined} />);
    const kamyon = await dugme(/^Kamyon 1/), kamyonet = await dugme(/^Kamyonet 1/);
    expect([kamyon.disabled, kamyon.textContent!.includes(`Seçilemez: ${SERVISTE}`), kamyonet.disabled, kamyonet.textContent!.includes('Muayenesi 5 gün sonra bitiyor')]).toEqual([true, true, false, true]);
    fireEvent.click(kamyonet);
    await waitFor(() => { expect(yazilan.map((y) => (y.govde as { aracId: number }).aracId)).toEqual([1]); });
  });
  it('K21: kapalı araç kartında neden yazar, öteki aracın iş menüsünde seçilemez', async () => {
    ac(servisli(), ust(1));
    expect((await dugme(/^Kamyon 1/)).textContent).toContain('Serviste · ');
    const kart = within(screen.getByRole('region', { name: 'Kamyonet 1' }));
    expect(kart.getByText('Muayenesi 5 gün sonra bitiyor.')).toBeTruthy();
    const secenekler = (await kart.findAllByRole<HTMLOptionElement>('option', { name: 'Kamyon 1 aracına ver (serviste)' }));
    expect(secenekler.every((s) => s.disabled)).toBe(true);
  });
  it('K22: onaylı araç servise girince uyarı görünür, onay ve yola çıkış durur; taslakta yeni iş verilmeyeceği yazar', async () => {
    ac(servisli({ onaylandi: ONAY, ...idari(SERVISTE, ['Bakım kilometresi geçmiş']) }), ust(1));
    expect(await screen.findByText(`${SERVISTE} · Bakım kilometresi geçmiş.`)).toBeTruthy();
    expect((await dugme('Yola çıktı')).disabled).toBe(false);
    cleanup();
    const p = servisli();
    ac({ ...p, rotalar: p.rotalar.map((r) => (r.aracId === 2 ? { ...r, onayEngelleri: [`Kamyon 1: ${SERVISTE}.`, 'Kamyon 1: şoför seçilmedi.'] } : r)) }, ust(2));
    expect(await screen.findByText(`${SERVISTE}. Yeni iş verilmez, araç onaylanmaz.`)).toBeTruthy();
    expect(screen.getByText('Onaylanmaz: şoför seçilmedi.')).toBeTruthy();
  });
  it('K22: dönen araç servisteyse yeni sefer açılmaz', async () => {
    ac(servisli({ onaylandi: ONAY, yolaCikis: ONAY, dondu: true, ...idari(SERVISTE) }), ust(1));
    const yeni = await dugme('Yeni sefer');
    expect([yeni.disabled, yeni.title]).toEqual([true, SERVISTE]);
    expect(screen.getByText(`${SERVISTE}. Yeni sefer açılmaz.`)).toBeTruthy();
  });
});
