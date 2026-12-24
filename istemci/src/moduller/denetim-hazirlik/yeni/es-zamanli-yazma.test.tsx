import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { useDenetim } from './baglam.tsx';
import { Cakismalar } from './Cakismalar.tsx';
import { yeniDenetim } from './normalize.ts';
import type { Depo, Profil } from './tipler.ts';
import { baglamlaAc, ekraniAc, ornekDepo, sahteSunucu, type SahteSunucu, type SahteSunucuSecenegi } from './test-ortak.tsx';
import { BIRLESTIRME_SINIRI, YAZMA_GECIKMESI_MS, YOGUN_ILETISI, YOKLAMA_MS } from './veri.ts';

// 4902: iki kişi aynı kaydı aynı anda yazınca hiçbir cevap kaybolmaz.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); window.localStorage.clear(); });

const w = (p: Profil) => p.pw.iso9001;
const etkin = (d: Depo): Profil => d.data[d.active] as Profil;
const degis = (d: Depo, f: (p: Profil) => void): Depo => { const k = JSON.parse(JSON.stringify(d)) as Depo; f(etkin(k)); return k; };

function Deneme() {
  const d = useDenetim();
  const [acilis] = useState(d.profil);
  const c = w(d.profil);
  return (
    <>
      <p data-testid="kayit">{d.kayit}</p>
      <p data-testid="puan">{JSON.stringify(c.ans)}</p>
      <button type="button" onClick={() => { d.degistir('Puan', (t) => { w(t).ans['c41'] = '1'; }); }}>c41</button>
      <button type="button" onClick={() => { d.degistir('Puan', (t) => { w(t).ans['c42'] = '2'; }); }}>c42</button>
      <button type="button" onClick={() => { d.degistir('Silme', (t) => { t.audits = []; }); }}>sil</button>
      <button type="button" onClick={() => { d.degistir('Form', (t) => { t.audits[0]!.res.items = [{ lvl: 'minor', g: '', c: '', t: 'iki' }]; t.audits[0]!.note = 'form notu'; }, { temel: acilis }); }}>form</button>
      <button type="button" onClick={() => { d.degistir('Tur iptali', (t) => { w(t).oz.cur = null; }); }}>iptal</button>
      <button type="button" onClick={d.geriAl}>geri</button>
      <textarea aria-label="not" value={c.notes['c41'] ?? ''} onChange={(e) => { const v = e.target.value; d.degistir(null, (t) => { w(t).notes['c41'] = v; }); }} />
      <Cakismalar />
    </>
  );
}

const ac = async (secenek: SahteSunucuSecenegi = {}): Promise<{ sunucu: SahteSunucu; secenek: SahteSunucuSecenegi; depo: Depo }> => {
  secenek.depo ??= ornekDepo();
  const sunucu = sahteSunucu(secenek);
  // Yoklama açılışta kurulur; sahte saat ondan önce başlar.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await baglamlaAc(<Deneme />);
  await screen.findByTestId('kayit');
  return { sunucu, secenek, depo: secenek.depo };
};
const ilerle = (ms = YAZMA_GECIKMESI_MS + 10) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const bas = (ad: string) => { fireEvent.click(screen.getByText(ad)); };
const kayit = () => screen.getByTestId('kayit').textContent;
const satirlar = () => screen.queryAllByRole('listitem');
const kapatincaSorar = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };

describe('iki kişi aynı anda yazar', () => {
  it('C1, C2 farklı soruya yazılan cevapların ikisi de kayda girer; sonraki cevap da', async () => {
    const { sunucu, depo } = await ac();
    sunucu.disaridanYaz(degis(depo, (p) => { w(p).ans['c51'] = '3'; }));
    bas('c41');
    await ilerle();
    expect(w(etkin(sunucu.kayit())).ans).toEqual({ c51: '3', c41: '1' });
    bas('c42');
    await ilerle();
    expect(w(etkin(sunucu.kayit())).ans).toEqual({ c51: '3', c41: '1', c42: '2' });
    expect(sunucu.yazilanlar.map((y) => y.beklenenSurum)).toEqual([1, 2, 3]);
    expect([kayit(), satirlar().length, kapatincaSorar()]).toEqual(['kayitli', 0, false]);
  });

  it('C3 aynı soruda önce kaydedilen kalır; iki değer görünür, "Benimkini yaz" yazar', async () => {
    const { sunucu, depo } = await ac();
    sunucu.disaridanYaz(degis(depo, (p) => { w(p).ans['c41'] = '3'; }));
    bas('c41');
    await ilerle();
    expect(w(etkin(sunucu.kayit())).ans['c41']).toBe('3');
    const satir = within(satirlar()[0] as HTMLElement);
    expect(satir.getByText('1 · Kısmen')).toBeTruthy();
    expect(satir.getByText('3 · Tam uygun')).toBeTruthy();
    expect(kapatincaSorar()).toBe(true);
    fireEvent.click(satir.getByRole('button', { name: 'Benimkini yaz' }));
    await ilerle();
    expect(w(etkin(sunucu.kayit())).ans['c41']).toBe('1');
    expect([satirlar().length, kapatincaSorar()]).toEqual([0, false]);
  });

  it('C3a satır açıkken gelen üçüncü değer satırda görünür; "Kayıttaki kalsın" kayda dokunmaz', async () => {
    const { sunucu, depo } = await ac();
    sunucu.disaridanYaz(degis(depo, (p) => { w(p).ans['c41'] = '3'; }));
    bas('c41');
    await ilerle();
    sunucu.disaridanYaz(degis(sunucu.kayit(), (p) => { w(p).ans['c41'] = '2'; }));
    await ilerle(YOKLAMA_MS);
    expect(screen.getByText('2 · Uygun')).toBeTruthy();
    const once = sunucu.yazilanlar.length;
    bas('Kayıttaki kalsın');
    await ilerle();
    expect([sunucu.yazilanlar.length - once, satirlar().length, w(etkin(sunucu.kayit())).ans['c41']]).toEqual([0, 0, '2']);
  });

  it('satır açıkken kişi aynı soruyu yeniden puanlarsa eski değeri sorulmaz', async () => {
    const { sunucu, depo } = await ac();
    sunucu.disaridanYaz(degis(depo, (p) => { w(p).ans['c41'] = '3'; }));
    bas('c41');
    await ilerle();
    expect(satirlar()).toHaveLength(1);
    bas('c41');
    await ilerle();
    expect([satirlar().length, w(etkin(sunucu.kayit())).ans['c41']]).toEqual([0, '1']);
  });

  it('C5a silinen kaydı öteki değiştirdiyse kayıt kalır; "Yine de sil" siler', async () => {
    const depo = degis(ornekDepo(), (p) => { p.audits = [{ id: 'a1', prog: 'iso9001', kind: 'audit', parent: '', sub: '', type: '1. gözetim', date: '2027-01-10', end: '', cb: '', note: '', status: 'plan', res: { major: 0, minor: 0, obs: 0, score: '', items: [], areas: {} } }]; });
    const { sunucu } = await ac({ depo });
    sunucu.disaridanYaz(degis(depo, (p) => { p.audits[0]!.note = 'yeni'; }));
    bas('sil');
    await ilerle();
    expect(etkin(sunucu.kayit()).audits).toHaveLength(1);
    expect(satirlar()[0]?.textContent).toContain('1. gözetim');
    bas('Yine de sil');
    await ilerle();
    expect(etkin(sunucu.kayit()).audits).toHaveLength(0);
  });

  it('tur iptal edilirken öteki cevap yazdıysa tur kalır; "Yine de iptal et" kapatır', async () => {
    const depo = degis(ornekDepo(), (p) => { w(p).oz.cur = { id: 't1', date: '2026-12-01', by: '', kind: 'rot', qids: ['c41', 'c42'], items: {} }; });
    const { sunucu } = await ac({ depo });
    sunucu.disaridanYaz(degis(depo, (p) => { w(p).oz.cur!.items['c42'] = { v: '3', n: 'önce' }; }));
    bas('iptal');
    await ilerle();
    expect(w(etkin(sunucu.kayit())).oz.cur?.items['c42']).toEqual({ v: '3', n: 'önce' });
    expect(satirlar()[0]?.textContent).toContain('İptal edilmedi: siz iptal ederken başkası bu tura cevap yazdı.');
    expect(satirlar()[0]?.textContent).toContain('Tur kalsın');
    bas('Yine de iptal et');
    await ilerle();
    expect([w(etkin(sunucu.kayit())).oz.cur, satirlar().length]).toEqual([null, 0]);
  });

  it('C6, C17 geri al başkasının cevabını silmez; başkasının değiştirdiği yer geri alınamaz ve söylenir', async () => {
    const { sunucu } = await ac();
    bas('c41');
    await ilerle();
    sunucu.disaridanYaz(degis(sunucu.kayit(), (p) => { w(p).ans['c51'] = '3'; }));
    await ilerle(YOKLAMA_MS);
    bas('geri');
    await ilerle();
    expect(w(etkin(sunucu.kayit())).ans).toEqual({ c51: '3' });
    bas('c42');
    await ilerle();
    sunucu.disaridanYaz(degis(sunucu.kayit(), (p) => { w(p).ans['c42'] = '0'; }));
    await ilerle(YOKLAMA_MS);
    bas('geri');
    expect(screen.getByText('Puan geri alınamadı: kayıt bu arada değişti')).toBeTruthy();
    await ilerle();
    expect(w(etkin(sunucu.kayit())).ans['c42']).toBe('0');
  });

  it('C8 her denemede araya girilirse döngü sınırlıdır; değişiklik ekranda kalır, sonra yazılır', async () => {
    const { sunucu, secenek } = await ac();
    // Her okumanın ardından biri daha yazar: sürüm her denemede eskir.
    secenek.yazmaDurumu = 409;
    bas('c41');
    await ilerle();
    expect(sunucu.yazilanlar).toHaveLength(BIRLESTIRME_SINIRI);
    expect(kayit()).toBe('hata');
    expect(screen.getByText(YOGUN_ILETISI)).toBeTruthy();
    expect(screen.getByTestId('puan').textContent).toBe('{"c41":"1"}');
    expect(kapatincaSorar()).toBe(true);
    secenek.yazmaDurumu = undefined;
    await ilerle(6000);
    expect(kayit()).toBe('kayitli');
    expect(w(etkin(sunucu.kayit())).ans['c41']).toBe('1');
  });

  it('C12 yazma varıp cevabı kaybolduysa çakışma çıkmaz, arada eklenen de yazılır', async () => {
    const { sunucu, secenek } = await ac({ cevapKaybolur: true });
    fireEvent.change(screen.getByLabelText('not'), { target: { value: 'uzun' } });
    await ilerle();
    expect(kayit()).toBe('hata');
    secenek.cevapKaybolur = false;
    fireEvent.change(screen.getByLabelText('not'), { target: { value: 'uzun not' } });
    await ilerle();
    expect([kayit(), satirlar().length, w(etkin(sunucu.kayit())).notes['c41']]).toEqual(['kayitli', 0, 'uzun not']);
  });

  it('C13 son hâl okunurken yazılan cevap da kayda girer', async () => {
    const { sunucu, secenek, depo } = await ac();
    sunucu.disaridanYaz(degis(depo, (p) => { w(p).ans['c51'] = '3'; }));
    secenek.okumadan = () => { secenek.okumadan = undefined; act(() => { bas('c42'); }); };
    bas('c41');
    await ilerle();
    await ilerle();
    expect(w(etkin(sunucu.kayit())).ans).toEqual({ c51: '3', c41: '1', c42: '2' });
  });

  it('C14 son hâl okunamazsa eski sürümle üstüne yazılmaz; bağlantı dönünce birleşir', async () => {
    const { sunucu, secenek, depo } = await ac();
    sunucu.disaridanYaz(degis(depo, (p) => { w(p).ans['c51'] = '3'; }));
    secenek.okunamaz = true;
    bas('c41');
    await ilerle();
    expect([kayit(), w(etkin(sunucu.kayit())).ans, screen.getByTestId('puan').textContent]).toEqual(['hata', { c51: '3' }, '{"c41":"1"}']);
    secenek.okunamaz = false;
    await ilerle(6000);
    expect([kayit(), w(etkin(sunucu.kayit())).ans]).toEqual(['kayitli', { c51: '3', c41: '1' }]);
  });

  it('C15 birleşmiş kayıt reddedilirse ekran okunan son hâle döner', async () => {
    const { sunucu, secenek, depo } = await ac();
    sunucu.disaridanYaz(degis(depo, (p) => { w(p).ans['c51'] = '3'; }));
    secenek.okumadan = () => { secenek.yazmaDurumu = 413; };
    bas('c41');
    await ilerle();
    expect([kayit(), screen.getByTestId('puan').textContent]).toEqual(['yetkisiz', '{"c51":"3"}']);
  });
});

describe('açık duran form', () => {
  it('form açıkken başkasının yazdığı yoklamayla gelse de silinmez; aynı alan gösterilir', async () => {
    const depo = degis(ornekDepo(), (p) => { p.audits = [yeniDenetim({ id: 'a1', date: '2027-01-10' })]; });
    const { sunucu } = await ac({ depo });
    sunucu.disaridanYaz(degis(depo, (p) => { p.audits[0]!.res.items = [{ lvl: 'minor', g: '', c: '', t: 'bir' }]; p.audits[0]!.note = 'onun notu'; }));
    await ilerle(YOKLAMA_MS);
    bas('form');
    await ilerle();
    const a = etkin(sunucu.kayit()).audits[0];
    expect([a?.res.items.map((x) => x.t), a?.note]).toEqual([['bir', 'iki'], 'onun notu']);
    expect(within(satirlar()[0] as HTMLElement).getByText('form notu')).toBeTruthy();
  });
});

describe('yazı kutusunda çakışma (T5)', () => {
  it('odaktaki metin değişmez, tek satır güncellenir; kutudan çıkınca kayıttaki görünür', async () => {
    const { sunucu, depo } = await ac();
    const kutu = screen.getByLabelText<HTMLTextAreaElement>('not');
    sunucu.disaridanYaz(degis(depo, (p) => { w(p).notes['c41'] = 'onun notu'; }));
    act(() => { kutu.focus(); });
    fireEvent.change(kutu, { target: { value: 'benim' } });
    await ilerle();
    expect([kutu.value, satirlar().length]).toEqual(['benim', 1]);
    fireEvent.change(kutu, { target: { value: 'benim notum' } });
    await ilerle();
    expect([kutu.value, satirlar().length]).toEqual(['benim notum', 1]);
    expect(within(satirlar()[0] as HTMLElement).getByText('benim notum')).toBeTruthy();
    expect(w(etkin(sunucu.kayit())).notes['c41']).toBe('onun notu');
    act(() => { kutu.blur(); });
    expect(kutu.value).toBe('onun notu');
    bas('Benimkini yaz');
    await ilerle();
    expect([kutu.value, w(etkin(sunucu.kayit())).notes['c41']]).toEqual(['benim notum', 'benim notum']);
  });

  it('kişi yazarken yoklama metni değiştirmez; fark sonraki yazmada bulunur', async () => {
    const { sunucu } = await ac();
    const kutu = screen.getByLabelText<HTMLTextAreaElement>('not');
    act(() => { kutu.focus(); });
    fireEvent.change(kutu, { target: { value: 'ilk' } });
    await ilerle();
    sunucu.disaridanYaz(degis(sunucu.kayit(), (p) => { w(p).notes['c41'] = 'onun notu'; }));
    await ilerle(YOKLAMA_MS * 2);
    expect(kutu.value).toBe('ilk');
    fireEvent.change(kutu, { target: { value: 'ilk ve son' } });
    await ilerle();
    expect([kutu.value, satirlar().length, w(etkin(sunucu.kayit())).notes['c41']]).toEqual(['ilk ve son', 1, 'onun notu']);
  });
});

describe('ekran', () => {
  it('C3c rozet yazılmayan cevabı söyler', async () => {
    const depo = ornekDepo();
    const sunucu = sahteSunucu({ depo });
    ekraniAc('/denetim-hazirlik/yeni/simulasyon');
    const puan = await screen.findByRole('group', { name: 'Puan' });
    vi.useFakeTimers();
    sunucu.disaridanYaz(degis(depo, (p) => { for (const q of ['c41', 'c42', 'c43']) w(p).ans[q] = '3'; w(p).ans['c41'] = '3'; }));
    fireEvent.click(within(puan).getAllByRole('button')[1] as HTMLElement);
    await ilerle();
    expect(screen.getByText('1 cevabınız yazılmadı')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Yazılamayan cevaplar' })).toBeTruthy();
  });

  it('C21 yalnız okuyan kişide yazma, satır ve kapanış sorusu yok; başkasının yazdığı gelir', async () => {
    const { sunucu, depo } = await ac({ yazabilir: false, yonetici: false });
    bas('c41');
    sunucu.disaridanYaz(degis(depo, (p) => { w(p).ans['c51'] = '3'; }));
    await ilerle(YOKLAMA_MS);
    expect([screen.getByTestId('puan').textContent, satirlar().length, kapatincaSorar(), sunucu.yazilanlar.length]).toEqual(['{"c51":"3"}', 0, false, 0]);
  });
});
