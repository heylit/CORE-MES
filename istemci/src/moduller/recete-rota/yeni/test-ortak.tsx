import { beforeAll, vi } from 'vitest';
import { useState, type ReactNode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { KayitlarCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { BildirimSaglayici, Pencere, type MenuOgesi } from '../../../ortak/arayuz/index.ts';
import { ReceteRotaYeni, RrSaglayici } from './ReceteRotaYeni.tsx';
import { SEKMELER, sekmeAdresi } from './sekmeler.ts';
import { UretimEmirleri as EmirListesi } from './emirler/UretimEmirleri.tsx';
import { useRrVerisi } from './veri.ts';
import { useRrYetkisi } from './yetki.ts';
import { ProsesSartnameleri } from './sartnameler/ProsesSartnameleri.tsx';
import { rotalar } from '../rotalar.tsx';
import { EkAdimAlani, EmirAlani, EmirParcasi, YeniEmirAlani } from './emirler/UretimEmirleriIcin.tsx';

// Yeni Reçete ve Rota ekranı testlerinin ortak kurulumu (R1-R3 de kullanır). Kullanıcılar ve kayıtlar uydurmadır.
const kisi = (id: number, islemler: string[]): Kullanici => ({ id, ad: `Deneme ${id}`, islemler: islemler as Kullanici['islemler'] });
export const KAPI = 'kisiler.rol-yonet';
export const YONETICI = kisi(1, [KAPI, 'sayfa.recete-rota', 'recete-rota.oku', 'recete-rota.yaz', 'rota.revizyon-yaz', 'rota.onaya-gonder', 'rota.taslak-ac', 'rota.sure-kabul', 'rota.sablon-yaz', 'rota.onayla', 'uretim-emirleri.emir-ac', 'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.duzenle', 'uretim-emirleri.adim-yaz', 'uretim-emirleri.bol-birlestir', 'uretim-emirleri.plana-al', 'uretim-emirleri.beklet', 'uretim-emirleri.iptal',
  'stok.statu-degistir', 'stok.sayim', 'istasyonlar.istasyon-yaz', 'kisiler.yaz', 'finans.maliyet-oku']);
export const OKUYAN = kisi(2, [KAPI, 'sayfa.recete-rota', 'recete-rota.oku']);
export const PLANCI = kisi(4, [KAPI, 'sayfa.recete-rota', 'recete-rota.oku', 'plan.yaz']);
export const SAYFASIZ = kisi(3, [KAPI]);
export const KAPISIZ = kisi(4, ['sayfa.recete-rota', 'recete-rota.oku', 'recete-rota.yaz']);

// Bölüm klasörleri sekmeler.ts'te tembel yüklenir; dosyanın ilk testi yoksa bekleme süresinin içinde bütün klasörün dönüştürülmesini
// öder ve yük altında bulma süresini aşar (2786). Dosya başında sırayla yüklenir; aynı anda istemek yükleyicide yarım modül döndürür.
export async function bolumleriYukle(): Promise<void> {
  await import('./rotalar/index.tsx');
  await import('./kaynaklar/index.tsx');
  await import('./sartnameler/index.tsx');
}
// Bu dosyayı ithal eden her test dosyası toplama sırasında bu kancayı kendi kök takımına alır.
beforeAll(bolumleriYukle);

export const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
export interface Istek { yontem: string; yol: string; govde: unknown }

// En küçük bağlı durum: bir mamul, bir operasyon, bir iş merkezi, istasyon ve makine, bir taslak emir.
export function ornekDurum(): DurumCevabi {
  return {
    items: [{ id: '11', kayitNo: 11, code: 'MM-0001', name: 'Örnek mil', type: 'mamul', unit: 'adet', cost: null, stock: 4, min: null,
      aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true }],
    units: [{ kod: 'adet', aktif: true }],
    opdefs: [{ id: '21', code: 'TOR', abbr: 'T', name: 'Tornalama', group: 'talasli', groupName: 'Talaşlı', stationId: '31', setup: 30, cycle: 5, aktif: true }],
    wcs: [{ id: '41', code: 'IM1', name: 'Talaşlı imalat', week: null, aktif: true }],
    stations: [{ id: '31', code: 'TZ1', name: 'Torna 1', wcId: '41', eff: null, opPer: null, count: 1, cost: null, aktif: true }],
    machines: [{ id: '51', code: 'M1', name: 'Torna makinesi', stationId: '31', status: 'aktif', aktif: true }],
    people: [],
    routes: {},
    routeRevs: [],
    fasonFirms: [],
    cal: { shifts: [], holidays: [] },
    emirler: {
      orders: [{ id: '61', kayitNo: 61, no: 'UE-0001', itemId: '11', qty: 10, start: null, due: '2026-11-02', priority: 2, note: null, rev: null,
        status: 'taslak', created: 0, doneAt: null, tur: 'seri', parentId: null, kol: null, birlestigiId: null, surum: 1 }],
      opStatus: {}, opProg: {},
    },
    calisanAdimlar: [],
    adimAdetleri: {},
    maliyet: null,
    settings: { rule: 'oncelik', dir: 'ileri', buffer: 0, freezeDays: 0, peopleLimit: false, planDrafts: false },
    statuses: [],
    moves: [],
    malzemeKesildi: false,
  };
}

export interface SunucuSecenegi {
  durum?: DurumCevabi | (() => Response);
  kayitlar?: KayitlarCevabi['kayitlar'];
  // Plan motorunun yerleşimi okunamaz (yetki ya da hata).
  motorYok?: boolean;
  // Plan motoru cevabının yerleşim alanları (verilmezse boş).
  motorYerlesimi?: { ekranYerlesimi: Record<string, unknown[]>; yerlesimler: unknown[]; yerlesmeyen?: unknown[] };
  yazmalar?: Record<string, (govde: unknown) => Response>;
}

// Okuma uçları örnek veriyle cevaplanır; sahiplerin kaynak okumaları 404 döner (köprü o koleksiyonu null bırakır). Yazmalar
// `yazmalar` tablosundan (yoksa 404). İstekler sırasıyla kaydedilir.
export function sunucuKur(kullanici: Kullanici, s: SunucuSecenegi = {}) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const tam = adres.replace('/api', '');
    const yol = tam.split('?')[0] ?? tam;
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined;
    istekler.push({ yontem, yol, govde });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET') {
      if (yol === '/plan/planlama-kaynagi') return typeof s.durum === 'function' ? s.durum() : json(200, s.durum ?? ornekDurum());
      if (yol === '/recete-rota/kayitlar') return json(200, { kayitlar: s.kayitlar ?? [] });
      if (yol === '/plan/motor-yerlesimi') {
        return s.motorYok ? json(403, { kod: 'YETKISIZ', mesaj: 'Yetkiniz yok.' })
          : json(200, { hesaplanma: '2026-10-23T08:00:00.000Z', ayar: { kural: 'oncelik', yon: 'ileri', tamponGun: 0 }, yerlesimler: [], yerlesmeyen: [],
            ekranYerlesimi: {}, uyarilar: [], ...s.motorYerlesimi });
      }
    }
    const isle = s.yazmalar?.[`${yontem} ${yol}`];
    return isle ? isle(govde) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

// 4287 a: Reçete ve Rota'nın emir listesi menüden ve adresten kalktı; bileşen 4282 ve 4283 birleşince silinir (KURGU madde 8). O güne dek
// listeden açılan ortak emir parçalarının (ayrıntı, malzeme ihtiyacı, kol, süre özeti) testleri listeyi bu deneme adresinde çizer.
export const EMIR_LISTESI = '/deneme/emir-listesi';
function EmirListesiDenemesi() {
  const yetki = useRrYetkisi();
  const veri = useRrVerisi(yetki.oku);
  const [sorgu] = useSearchParams();
  const yonlen = useNavigate();
  const git = (anahtar: Parameters<typeof sekmeAdresi>[0]) => { const hedef = sekmeAdresi(anahtar); if (hedef !== null) void yonlen(hedef); };
  return (
    <section aria-label="Üretim emirleri" data-bolum="orders">
      {veri.data && <EmirListesi veri={veri.data} yetki={yetki} git={git} kimlik={sorgu.get('kayit')} />}
    </section>
  );
}

export function rrAc(adres = '/recete-rota') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          {/* Bölümler arası geçiş kabuğun şeridindedir (553 1 a); testte yerine yalın bağlantılar. */}
          <nav aria-label="Deneme şeridi">{SEKMELER.map((s) => <Link key={s.yol} to={s.yol}>{s.baslik}</Link>)}</nav>
          <Routes>
            {SEKMELER.map((s) => <Route key={s.yol} path={s.yol} element={<ReceteRotaYeni />} />)}
            {/* 4099: Şartname ve talimatlar Proses menüsündedir; sayfa bu modülün bileşenidir. */}
            <Route path="/proses/tanimlar/sartnameler" element={<ProsesSartnameleri />} />
            {/* Eski adres modülün gerçek yönlendirmesiyle (rotalar.tsx) sınanır. */}
            {rotalar.filter((r) => r.yol === '/recete-rota/sartnameler' || r.yol === '/recete-rota').map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
            {/* Yönlendiricide bölümü olmayan adres yoktur; ekranın kendi reddi bununla sınanır. */}
            <Route path="/recete-rota/bilinmeyen" element={<ReceteRotaYeni />} />
            <Route path={EMIR_LISTESI} element={<RrSaglayici>{() => <EmirListesiDenemesi />}</RrSaglayici>} />
            {/* Emrin ana yeri Üretim Emirleri'dir (3039): oraya giden yönlendirme adresiyle görünür. */}
            <Route path="/uretim-emirleri/*" element={<GidilenAdres />} />
            <Route path="/taleplerim" element={<GidilenAdres />} />
            {/* 4352: "YM kartı oluştur" Malzeme Ekle'ye adresle gider. */}
            <Route path="/malzemeler/yeni" element={<GidilenAdres />} />
            <Route path="/malzemeler" element={<GidilenAdres />} />
            <Route path="*" element={<p>Başka sayfa</p>} />
          </Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return istemci;
}

// Emrin ana yeri Üretim Emirleri'dir (3039): emir orada açılır ve yönetilir. Testler bu modülün o sayfaya verdiği parçaları
// (açma penceresi; emir sayfasının işlemleri, adımları ve malzemesi) Üretim Emirleri'nin uçlarını taklit etmeden doğrudan çizer.
function ueSar(adres: string, icerik: ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>
            <Route path={adres.split('?')[0]} element={icerik} />
            <Route path="*" element={<GidilenAdres />} />
          </Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return istemci;
}

const AdresSorgusu = () => <p aria-label="Adres sorgusu">{useLocation().search}</p>;

function GidilenAdres() {
  const yer = useLocation();
  const durum = yer.state as { taslak?: readonly { malzeme: { kod: string }; miktar: number; gerekenTarih: string | null; emirler: string[] }[]; uretimEmriId?: number } | null;
  const taslak = durum?.taslak;
  return (
    <>
      <p>Gidilen adres: {yer.pathname}{yer.search}</p>
      {durum?.uretimEmriId !== undefined && <p>Taslak emri {String(durum.uretimEmriId)}</p>}
      {taslak?.map((t) => <p key={t.malzeme.kod}>Taslak {t.malzeme.kod} {String(t.miktar)} {t.gerekenTarih} {t.emirler.join(',')}</p>)}
    </>
  );
}

// Pencere siparişten ya da öneriden gelmiş gibi ürünü ve adediyle açılır; boş pencere için ikisine de null verilir.
export function yeniEmirAc(ilkUrun: string | null = '11', kapat: () => void = () => undefined, ilkAdet: string | null = '100', ilkTur: string | null = null) {
  return ueSar('/uretim-emirleri', (
    <EmirAlani>
      <section aria-label="Üretim emirleri">
        <Pencere acik kapat={kapat} baslik="Yeni üretim emri" tur="yan"><YeniEmirAlani kapat={kapat} ilkUrun={ilkUrun} ilkAdet={ilkAdet} ilkTur={ilkTur} /></Pencere>
      </section>
    </EmirAlani>
  ));
}

// İş açma penceresinin "Ek adım" alanı; düğmeleri pencerenin alt şeridine çizilir.
function EkAdimKutusu({ emirId, ilkYer, kapat }: { emirId: number; ilkYer: number | null; kapat: () => void }) {
  const [alt, altYaz] = useState<HTMLElement | null>(null);
  return (
    <section aria-label="Ek adım">
      <EkAdimAlani emirId={emirId} ilkYer={ilkYer} alt={alt} kapat={kapat} />
      <div ref={altYaz} />
    </section>
  );
}
export const ekAdimAc = (ilkYer: number | null = null, kapat: () => void = () => undefined, emirId = 61) => ueSar('/uretim-emirleri', (
  <EmirAlani><EkAdimKutusu emirId={emirId} ilkYer={ilkYer} kapat={kapat} /></EmirAlani>
));

export function emirSayfasiAc(kayitNo = 61, arama = '', baglantilar?: readonly MenuOgesi[]) {
  return ueSar(`/uretim-emirleri/${String(kayitNo)}${arama}`, (
    <EmirAlani>
      <section aria-label="Emir sayfası">
        <EmirParcasi kayitNo={kayitNo} parca="islemler" baglantilar={baglantilar} />
        <EmirParcasi kayitNo={kayitNo} parca="durduran" />
        <EmirParcasi kayitNo={kayitNo} parca="oteki" />
        <EmirParcasi kayitNo={kayitNo} parca="adimlar" />
        <EmirParcasi kayitNo={kayitNo} parca="malzeme" />
        <AdresSorgusu />
      </section>
    </EmirAlani>
  ));
}

// 4483: yeni emir formunda Ürün, Proje ve Sipariş satırı aramalı seçicidir: düğme açılır, aranır, seçenek tıklanır.
export async function aramaliSec(form: HTMLElement, etiket: string, ara: string, secenek: RegExp | string = ara): Promise<void> {
  fireEvent.click(await within(form).findByRole('button', { name: etiket }));
  fireEvent.change(screen.getByRole('combobox', { name: `${etiket} ara` }), { target: { value: ara } });
  fireEvent.click(within(screen.getByRole('listbox', { name: etiket })).getByRole('option', { name: secenek instanceof RegExp ? secenek : new RegExp(secenek) }));
}
