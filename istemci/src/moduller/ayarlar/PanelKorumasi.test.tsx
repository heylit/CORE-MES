import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../../ortak/veri/api.ts';
import { KaydedilmemisKorumasi, useAyrilma, useKaydedilmemis } from './kaydedilmemis.tsx';
import { Pencere } from '../../ortak/arayuz/index.ts';
import { PanelKorumasi } from './PanelKorumasi.tsx';

// Modülün kendi formu: yazılanı duyurmaz, kendi düğmesiyle kaydeder.
function Form({ ad, bosalt = false }: { ad: string; bosalt?: boolean }) {
  const [deger, degerYaz] = useState('ilk');
  const kayit = useMutation({ mutationFn: () => api.post('/deneme', { deger }), onSuccess: () => { if (bosalt) degerYaz(''); } });
  return (
    <section>
      <label>{ad}<input value={deger} onChange={(o) => { degerYaz(o.target.value); }} /></label>
      <button type="button" onClick={() => { kayit.mutate(); }}>{ad} kaydet</button>
      <button type="button" onClick={() => { degerYaz('ilk'); }}>{ad} vazgeç</button>
    </section>
  );
}

function SatirDuzenle() {
  const [acik, acikYaz] = useState(true);
  return acik ? <div><Form ad="Banka" /><button type="button" onClick={() => { acikYaz(false); }}>Satırı bırak</button></div> : null;
}

// Kendini her basışta baştan çizen ekran: kutu aynı görünür, öğe yenidir.
function BastanCizen() {
  const [deger, degerYaz] = useState('ilk');
  const [cizim, cizimYaz] = useState(0);
  return (
    <>
      <input key={cizim} aria-label="Ağırlık" data-alan="agirlik" value={deger} onChange={(o) => { degerYaz(o.target.value); }} />
      <button type="button" onClick={() => { cizimYaz((n) => n + 1); }}>Basamak ekle</button>
      <button type="button" onClick={() => { void api.post('/deneme', {}).then(() => { cizimYaz((n) => n + 1); }); }}>Ayarları kaydet</button>
    </>
  );
}

// Çıkılınca kaydedip kapanan hücre (Talep kategorileri tablosu).
function Hucre() {
  const [taslak, taslakYaz] = useState<string | null>('ilk');
  if (taslak === null) return <span>Kaydedildi</span>;
  return <input aria-label="Hücre" value={taslak} onChange={(o) => { taslakYaz(o.target.value); }} onBlur={() => { void api.post('/deneme', { taslak }); taslakYaz(null); }} />;
}

function KendiDuyuran() {
  const [deger, degerYaz] = useState('');
  useKaydedilmemis('Kendi adı', deger !== '');
  return <label>Kendi<input value={deger} onChange={(o) => { degerYaz(o.target.value); }} /></label>;
}

function Ara() {
  const ayril = useAyrilma();
  const [gidildi, gidildiYaz] = useState(false);
  return <><button type="button" onClick={() => { ayril(() => { gidildiYaz(true); }); }}>Ara</button>{gidildi && <p>Gidildi</p>}</>;
}

// Kaydı ayrı pencerede onaylatan form.
function OnayliForm() {
  const [deger, degerYaz] = useState('ilk');
  const [acik, acikYaz] = useState(false);
  const kapat = () => { acikYaz(false); };
  return (
    <section>
      <label>Eşik<input value={deger} onChange={(o) => { degerYaz(o.target.value); }} /></label>
      <button type="button" onClick={() => { acikYaz(true); }}>Kaydet</button>
      <Pencere acik={acik} kapat={kapat} baslik="Emin misiniz">
        <button type="button" onClick={() => { void api.post('/deneme', { deger }).then(kapat); }}>Onayla</button>
      </Pencere>
    </section>
  );
}

// Son alanında Enter'a basınca kaydeden iki alanlı satır.
function IkiAlanliSatir() {
  const [kod, kodYaz] = useState('ilk');
  const [tanim, tanimYaz] = useState('ilk');
  const kaydet = () => { void api.post('/deneme', { kod, tanim }); };
  return (
    <div>
      <div><label>Kod<input value={kod} onChange={(o) => { kodYaz(o.target.value); }} /></label></div>
      <div><label>Tanım<input value={tanim} onChange={(o) => { tanimYaz(o.target.value); }} onKeyDown={(o) => { if (o.key === 'Enter') kaydet(); }} /></label></div>
      <button type="button" onClick={kaydet}>Kaydet</button>
    </div>
  );
}

const tamam = () => new Response('{}', { status: 200 });
let cevapla: () => Response | Promise<Response> = tamam;
beforeEach(() => { cevapla = tamam; vi.stubGlobal('fetch', vi.fn(async () => cevapla())); });
const kur = (icerik: React.ReactNode, disari: React.ReactNode = null) => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>
      <KaydedilmemisKorumasi><Ara />{disari}<PanelKorumasi ad="Finans tanımları">{icerik}</PanelKorumasi></KaydedilmemisKorumasi>
    </MemoryRouter>
  </QueryClientProvider>,
);
const bekle = () => act(async () => { await new Promise((c) => { setTimeout(c, 5); }); });
const bas = async (ad: string) => {
  const d = screen.getByRole('button', { name: ad });
  fireEvent.pointerDown(d);
  fireEvent.click(d);
  await bekle();
};
const yaz = async (ad: string, deger: string) => {
  const k = screen.getByLabelText(ad);
  act(() => { k.focus(); });
  fireEvent.keyDown(k, { key: 'a' });
  fireEvent.input(k, { target: { value: deger } });
  await bekle();
};
const soru = () => screen.queryByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' })?.textContent ?? null;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Konunun içindeki modül formu', () => {
  it('yazılıp kaydedilmeyen değeri konunun adıyla sorar', async () => {
    kur(<Form ad="Şirket" />);
    await yaz('Şirket', 'yeni');
    await bas('Ara');
    expect(soru()).toContain('Kaydedilmedi: Finans tanımları.');
    expect(screen.queryByText('Gidildi')).toBeNull();
  });

  it.each([['değer kutuda kalınca', false], ['kayıt kutuyu boşaltınca', true]])('kaydedilince sormaz: %s', async (_, bosalt) => {
    kur(<Form ad="Şirket" bosalt={bosalt} />);
    await yaz('Şirket', 'yeni');
    await bas('Şirket kaydet');
    await bas('Ara');
    expect(soru()).toBeNull();
    expect(screen.getByText('Gidildi')).toBeTruthy();
  });

  it('kaydedilemeyen değeri sorar', async () => {
    cevapla = () => new Response('{"kod":"CAKISMA","mesaj":"Değişti"}', { status: 409 });
    kur(<Form ad="Şirket" />);
    await yaz('Şirket', 'yeni');
    await bas('Şirket kaydet');
    await bas('Ara');
    expect(soru()).not.toBeNull();
  });

  it('kayıt sürerken yazılanı ve kayıttan sonra yeniden yazılanı sorar', async () => {
    let bitir: (c: Response) => void = () => undefined;
    cevapla = () => new Promise((c) => { bitir = c; });
    kur(<Form ad="Şirket" />);
    await yaz('Şirket', 'yeni');
    await bas('Şirket kaydet');
    await yaz('Şirket', 'yeni 2');
    bitir(tamam());
    await bekle();
    await bas('Ara');
    expect(soru()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    await bas('Şirket kaydet');
    bitir(tamam());
    await bekle();
    await yaz('Şirket', 'yeni 3');
    await bas('Ara');
    expect(soru()).not.toBeNull();
  });

  it('yazılan geri alınınca ve ekranın kendi araması yazılınca sormaz', async () => {
    kur(<><Form ad="Şirket" /><input type="search" aria-label="Süz" /></>);
    await yaz('Şirket', 'yeni');
    await bas('Şirket vazgeç');
    await yaz('Süz', 'abc');
    await bas('Ara');
    expect(soru()).toBeNull();
  });

  it('aynı ekrandaki başka formun ve ekran dışının kaydı yazılanı kaydedilmiş saydırmaz', async () => {
    kur(<><Form ad="Şirket" /><Form ad="Banka" /></>, <Form ad="Dışarıda" />);
    await yaz('Şirket', 'yeni');
    await yaz('Banka', 'yeni');
    await bas('Banka kaydet');
    await bas('Dışarıda kaydet');
    await bas('Ara');
    expect(soru()).not.toBeNull();
  });

  it('Enter ile kaydedilen satırı sormaz, öteki formda yazılanı sorar; kalkan satır yazılmış sayılmaz', async () => {
    kur(<><Form ad="Şirket" /><SatirDuzenle /></>);
    const enter = async (ad: string) => { fireEvent.keyDown(screen.getByLabelText(ad), { key: 'Enter' }); await act(() => api.post('/deneme', {})); await bekle(); };
    await yaz('Şirket', 'yeni');
    await enter('Şirket');
    await bas('Ara');
    expect(soru()).toBeNull();
    await yaz('Banka', 'yeni');
    await yaz('Şirket', 'yeni 2');
    await enter('Şirket');
    await bas('Ara');
    expect(soru()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    await bas('Satırı bırak');
    await bas('Ara');
    expect(soru()).toBeNull();
  });

  it('kendini baştan çizen ekranda yazılanı sorar, kaydedilince sormaz', async () => {
    kur(<BastanCizen />);
    await yaz('Ağırlık', '60');
    await bas('Basamak ekle');
    await bas('Ara');
    expect(soru()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    await bas('Ayarları kaydet');
    await bas('Ara');
    expect(soru()).toBeNull();
  });

  it('çıkılınca kaydedip kapanan hücreyi, aynı tıklamayla başka yere gidilirken sormaz', async () => {
    kur(<Hucre />);
    await yaz('Hücre', 'yeni');
    const ara = screen.getByRole('button', { name: 'Ara' });
    // Tarayıcının sırası: basış, odağın çıkması, tıklama; aralarında zaman geçmez.
    fireEvent.pointerDown(ara);
    act(() => { ara.focus(); });
    fireEvent.click(ara);
    expect(soru()).toBeNull();
    expect(screen.getByText('Gidildi')).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    await bekle();
  });

  it('yazılanı kendisi duyuran ekranı ikinci kez duyurmaz', async () => {
    kur(<KendiDuyuran />);
    await yaz('Kendi', 'yeni');
    await bas('Ara');
    expect(soru()).toContain('Kaydedilmedi: Kendi adı.');
  });

  it('onay penceresinden kaydedileni sormaz', async () => {
    kur(<OnayliForm />);
    await yaz('Eşik', 'yeni');
    await bas('Kaydet');
    await bas('Onayla');
    expect(fetch).toHaveBeenCalledTimes(1);
    await bas('Ara');
    expect(soru()).toBeNull();
  });

  it('iki alanlı satır Enter ile kaydedilince iki alanı da sormaz', async () => {
    kur(<IkiAlanliSatir />);
    await yaz('Kod', 'yeni');
    await yaz('Tanım', 'yeni');
    fireEvent.keyDown(screen.getByLabelText('Tanım'), { key: 'Enter' });
    await bekle();
    expect(fetch).toHaveBeenCalledTimes(1);
    await bas('Ara');
    expect(soru()).toBeNull();
  });
});
