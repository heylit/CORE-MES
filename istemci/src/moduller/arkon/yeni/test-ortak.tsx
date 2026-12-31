import { afterEach, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { ArkonKisi, ArkonRolu } from '#paylasilan/sozlesme/arkon.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { CerceveSayacBaglami, type CerceveSayacYazici } from '../../../ortak/rota/cerceve-sayaclari.ts';
import { YENI_EKRAN_ISLEMI } from '../../../ortak/rota/yeni-ekran.tsx';
import { KaliciEkranlar } from '../../../ortak/rota/kalici.tsx';
import { rotalar } from '../rotalar.tsx';
import { sayfaAdresi, sekmeMaddeleri } from './sayfalar.ts';
import { ornekCevap } from './takip/test-ortak.ts';
import { depoModulu } from './veri/depo.ts';

// Yeni Arkon ekranının ekran testleri için ortak kurulum (A0 ve parçalar kullanır). TMI uçları sahte fetch'le cevaplanır;
// belgeler `belgeler` ile, kayıtlar `kayitlar` ile verilir. Kişi adları uydurmadır.

export interface Deneme { kullanici: Kullanici; rol: ArkonRolu; istasyon?: string | null; cagriAmiri?: boolean }

const ARKON_HEPSI: Islem[] = ['sayfa.arkon', 'sayfa.uretim-terminali', 'sayfa.kuyruk', 'arkon.yonetici', 'arkon.yansima-oku'];
export const YONETICI: Deneme = { rol: 'admin', kullanici: { id: 1, ad: 'Deneme Yonetici', islemler: [...ARKON_HEPSI, YENI_EKRAN_ISLEMI] } };
export const KAPISIZ: Deneme = { rol: 'admin', kullanici: { id: 2, ad: 'Deneme Kapisiz', islemler: ARKON_HEPSI } };
export const OPERATOR: Deneme = {
  rol: 'operator', kullanici: { id: 3, ad: 'Deneme Operator', islemler: ['sayfa.arkon', 'sayfa.uretim-terminali', 'arkon.operator', YENI_EKRAN_ISLEMI] },
};

export interface SahteSunucu {
  belgeler?: Record<string, { kimlik: string; surum: number; govde: unknown }[]>;
  kayitlar?: Record<string, unknown[]>;
  // Okunamayan kayıt türleri (yetkisiz kişi): okuma 403 döner.
  kayitHatasi?: readonly string[];
  // Okuması bu söz çözülene dek bekleyen kayıt türleri (veri tablo çizildikten sonra gelsin diye).
  kayitBekle?: Record<string, Promise<void>>;
  // Kayıt ekleme cevabı (TMI reddi gibi); verilmezse kayıt sessizce kabul edilir.
  kayitEkle?: (tur: string, satirlar: Record<string, unknown>[]) => unknown;
  // Başka okuma uçlarının cevabı (anahtar `GET /arkon/...`, sorgusuz yol); verilmeyen uç 404'tür.
  uclar?: Record<string, unknown>;
}

export interface Istek { yontem: string; yol: string; govde: unknown }

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'Content-Type': 'application/json' } });

export function arkonKisisi(d: Deneme): ArkonKisi {
  return {
    kimlik: String(d.kullanici.id), ad: d.kullanici.ad, rol: d.rol, ...(d.cagriAmiri === true ? { cagriAmiri: true } : {}), isMerkezleri: [],
    istasyon: d.istasyon ?? null, istasyonlar: d.istasyon ? [d.istasyon] : [], aktif: true,
  };
}

const hazirsizGovde = (g: unknown): unknown => {
  if (g === null || typeof g !== 'object' || !('derived' in g)) return g;
  const { derived: _derived, ...kalan } = g as Record<string, unknown>;
  return kalan;
};

// 4221: veri katmanı (arkon/web store.ts) bir test dosyasındaki testler arasında aynı modüldür. Bellek kipindeki gönderim kuyruğu sonraki
// teste kalınca önceki testin gönderilemeyen yazımı (sahte fetch kalkınca kuyruğa düşen) sonraki testin sahte sunucusuna gidiyordu;
// testler sıraya bağlı kırılıyordu. Sahte sunucu kuran her testten sonra kuyruk boşaltılır.
// Cihaz belleği belgeyi kimlik ve sürümle tanır (store.ts memo): iki test aynı kimliği aynı sürümle başka gövdeyle verince sonraki test
// öncekinin gövdesini görüyordu. Sahte sunucu her testte sürümleri ayrı bir aralığa kaydırır; testin verdiği sürümlerin sırası korunur.
const SURUM_ARALIGI = 1_000_000;
let denemeNo = 0;
let depoKullanildi = false;
afterEach(async () => {
  if (!depoKullanildi) return;
  depoKullanildi = false;
  const { local } = (await depoModulu()) as unknown as { local: { clear(s: string): Promise<unknown> } };
  await local.clear('outbox');
});

export function sunucuKur(d: Deneme, s: SahteSunucu = {}): Istek[] {
  depoKullanildi = true;
  const kayma = ++denemeNo * SURUM_ARALIGI;
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const url = new URL(adres, 'http://tmi.yerel');
    const yol = url.pathname.replace(/^\/api/, '');
    const yontem = ayar?.method ?? 'GET';
    istekler.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) as unknown : null });
    if (yol === '/oturum') return json(200, { kullanici: d.kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol === '/arkon/ben') return json(200, { kisi: arkonKisisi(d) });
    if (yontem === 'GET' && yol === '/arkon/kisiler') return json(200, { kisiler: [arkonKisisi(d)] });
    if (yontem === 'GET' && yol.startsWith('/arkon/iletiler')) return json(200, { son: 0, iletiler: [] });
    const belge = /^\/arkon\/belgeler\/([^/]+)(?:\/([^/]+))?$/.exec(yol);
    if (yontem === 'GET' && belge) {
      const liste = s.belgeler?.[belge[1] ?? ''] ?? [];
      // 4214: sunucu gibi, hazırsız liste paketin hazır çizim verisini (`derived`) taşımaz; tek belge okuması taşır.
      const hazirsiz = belge[1] === 'pkgs' && url.searchParams.get('hazirsiz') === '1';
      if (belge[2] === undefined) return json(200, { belgeler: liste.map((b) => ({ ...b, surum: b.surum + kayma, govde: hazirsiz ? hazirsizGovde(b.govde) : b.govde })) });
      const b = liste.find((x) => x.kimlik === decodeURIComponent(belge[2] ?? ''));
      return json(200, { belge: b ? { surum: b.surum + kayma, govde: b.govde } : null });
    }
    if (yontem === 'POST' && /^\/arkon\/belgeler\/[^/]+\/[^/]+\/yaz$/.test(yol)) return json(200, { sonuc: 'yazildi', surum: 1 + kayma });
    const kayit = /^\/arkon\/kayitlar\/([^/]+)$/.exec(yol);
    if (yontem === 'GET' && kayit && s.kayitHatasi?.includes(kayit[1] ?? '')) return json(403, { hata: { kod: 'yetkisiz', mesaj: 'Yetkisiz' } });
    if (yontem === 'GET' && kayit) await s.kayitBekle?.[kayit[1] ?? ''];
    if (yontem === 'GET' && kayit) return json(200, { satirlar: s.kayitlar?.[kayit[1] ?? ''] ?? [] });
    const ekle = /^\/arkon\/kayitlar\/([^/]+)\/ekle$/.exec(yol);
    if (yontem === 'POST' && ekle) {
      const satirlar = (istekler[istekler.length - 1]?.govde as { satirlar?: Record<string, unknown>[] } | null)?.satirlar ?? [];
      return json(200, s.kayitEkle?.(ekle[1] ?? '', satirlar) ?? { eklenen: 0 });
    }
    if (yontem === 'POST' && yol === '/arkon/iletiler') return json(200, {});
    const uc = s.uclar?.[`${yontem} ${yol}`];
    if (uc !== undefined) return json(200, uc);
    if (yontem === 'GET' && yol === '/arkon/is-takibi') return json(200, ornekCevap([]));
    if (yontem === 'GET' && yol === '/stok/teslim-kutusu/sepet') return json(200, { emirler: [], satirlar: [] });
    if (yontem === 'GET' && yol === '/stok/teslim-kutusu/sepet/gelecek') return json(200, { satirlar: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

// Testin okuduğu adres: ekranın gezdiği yer.
function Adres() {
  const { pathname, search } = useLocation();
  return <><output data-testid="adres">{pathname}</output><output data-testid="adres-sorgu">{search}</output></>;
}

// Sayfalar arası geçiş kabuğun ikinci menü şeridindedir (553 1 a); testte yerine yalın bağlantılar. sayacYaz: kabuğun şeritteki
// sayılar için verdiği yazıcı.
// `kalici`: sayfa kabuktaki gibi kalıcı rota sarmalayıcısında ve ölçülebilir bir alanın içinde açılır (sarmalayıcının
// display: contents kuralı app.css'te; testte kendisi ekler).
// `kabuktaki`: kalıcı rotalar App'teki gibi KaliciEkranlar'da kurulur; başka sayfaya geçince gizli kurulu kalır.
export function arkonAc(adres: string, { sayacYaz = null, kalici = false, kabuktaki = false, onceki }: { sayacYaz?: CerceveSayacYazici | null; kalici?: boolean; kabuktaki?: boolean; onceki?: string } = {}) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><CerceveSayacBaglami.Provider value={sayacYaz}><MemoryRouter initialEntries={onceki === undefined ? [adres] : [onceki, adres]}>
      <nav aria-label="Deneme şeridi">
        {sekmeMaddeleri().map((m) => <Link key={m.anahtar} to={sayfaAdresi(m.anahtar)}>{m.baslik}</Link>)}
        {kabuktaki ? <><Link to="/uretim-terminali">Terminale dön</Link><Link to="/baska-sayfa">Başka sayfaya git</Link><Link to="/baska-sayfa?emir=42">Başka sayfada emir seç</Link></> : null}
      </nav>
      <Routes>
        {rotalar.map((r) => <Route key={r.yol} path={r.yol} element={kabuktaki && r.kalici === true ? null : kalici
          ? <div data-deneme-alan=""><div className="tc-kalici-ekran"><r.ekran /></div></div>
          : <r.ekran />} />)}
        <Route path="*" element={<p>Başka sayfa</p>} />
      </Routes>
      {kabuktaki ? <KaliciEkranlar rotalar={rotalar.filter((r) => r.kalici === true)} /> : null}
      <Adres />
    </MemoryRouter></CerceveSayacBaglami.Provider></BildirimSaglayici></QueryClientProvider>,
  );
}

// Okutulan malzemenin onay kutusu (4868): kayıt yalnız kutudaki düğmeyle ya da yer etiketiyle yazılır.
export const teslimKutusu = (): Promise<HTMLElement> => screen.findByRole('dialog', { name: 'Teslim alıyor musunuz?' }, { timeout: 10000 });
export const teslimiOnayla = async (dugme: string | RegExp = /^Teslim al( \(\d+\))?$/): Promise<void> => { fireEvent.click(within(await teslimKutusu()).getByRole('button', { name: dugme })); };
