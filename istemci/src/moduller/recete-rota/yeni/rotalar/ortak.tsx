import { useCallback, useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { SekmeAnahtari } from '../sekmeler.ts';
import type { RrYetkisi } from '../yetki.ts';
import { sayi } from '../bicim.ts';
import { AramaliSecim, Simge, type AramaliSecenek } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { sayiGirisi, SURE_BIRIM_ADI, SURE_BIRIM_DK, uygunBirim, type Adim, type Bagimlilik, type EksikAlani, type SureBirimi } from './kurallar.ts';
import type { Haritalar, RotaDuzeni } from './useRotaDuzeni.ts';

// Seçim düzenleme panelinin konusudur. Giren ve yan ürünün kimliği yoktur: adımdaki sırasıyla bulunur.
export type Secim =
  | { tur: 'urun'; urunId: string; nid: string; miktar: number }
  | { tur: 'adim'; urunId: string; adimId: string; seq: number; miktar: number }
  | { tur: 'giren' | 'yan'; urunId: string; adimId: string; sira: number; nid: string; miktar: number }
  // dal: "Buradan kol aç" (2542 A); eklenecek ilk adım bu yeni kola düşer. katilir: 3248-2 bağımsız dalın ana hatta katıldığı adım.
  | { tur: 'adimEkle'; urunId: string; sonraId: string | null; dal?: string; katilir?: string }
  | { tur: 'girenEkle' | 'yanEkle'; urunId: string; adimId: string; yerine: number | null }
  | { tur: 'yeniRota' };

// Kayıt adım kimliğini değiştirince (OP numarası yeniden dizilir) seçim aynı adımda kalır.
export function secimiCevir(s: Secim, yeni: (adimId: string) => string): Secim {
  if ('adimId' in s) return { ...s, adimId: yeni(s.adimId) };
  if (s.tur !== 'adimEkle') return s;
  return { ...s, sonraId: s.sonraId === null ? null : yeni(s.sonraId), ...(s.katilir === undefined ? {} : { katilir: yeni(s.katilir) }) };
}

export interface RotaEkrani {
  duzen: RotaDuzeni;
  yetki: RrYetkisi;
  secim: Secim | null;
  sec: (s: Secim | null) => void;
  git: (anahtar: SekmeAnahtari, kimlik?: string) => void;
  kokSec: (urunId: string) => void;
  kapali: ReadonlySet<string>;
  kapaliDegistir: (nid: string) => void;
  // İş merkezinin ortalama günlük net saati (vardiya takviminden; okunamazsa 8).
  gunSaati: (wcId: string | null) => number;
  // Operasyon paletini açar; eklenecek yer seçimden gelir (seçili adımın ardı ya da adimEkle seçiminin sonraId'si).
  paletAc: () => void;
  // Şablon ya da üründen adım ekleme penceresini açar.
  urundenAc: (urunId: string) => void;
  // Rotayı Excel dosyasından alma penceresini açar (5089).
  exceldenAc: (urunId: string) => void;
  // 2558 b/9: odak kipi. Odaktaki adım ortalanır ve yakınlaşır, öteki adımlar solar; Düzenleme paneli onun için açılır. null: odak yok.
  odak: { urunId: string; adimId: string } | null;
  odakla: (o: { urunId: string; adimId: string } | null) => void;
  // Eksiğe gitme: adım seçilir, gerekiyorsa düzenleme açılır ve imleç eksik alana gider. İstek alana varınca düşer.
  eksigeGit: (urunId: string, adimId: string, alan: EksikAlani) => void;
  alanIstegi: { adimId: string; alan: EksikAlani } | null;
  alanaGidildi: () => void;
  // 2558 b/6: ara (statülü) kart kutuları varsayılan olarak gizli; operasyon kutusu "Statülü" rozetini taşır.
  araKartlar: boolean;
  // Sürükleme sürerken şemada bırakma şeritleri görünür.
  surukleniyor: boolean;
  // 3248-2: yatay hat görünümü açık; adım alanında şeritte "Öne / Geriye" düğmeleri bunun içindir.
  hatli: boolean;
  surukleBasla: () => void;
  surukleBitti: () => void;
}

export const BAG_ADI: Readonly<Record<Bagimlilik, string>> = { bagimli: 'Bağımlı', ortulu: 'Örtülü', bagimsiz: 'Bağımsız' };
export const bagMetni = (a: Adim): string => (a.dep === 'ortulu' ? `örtülü: ${sayi(a.depQty ?? 1)} adet çıkınca`
  : a.dep === 'bagimsiz' ? 'bağımsız: beklemez' : 'bağımlı: önceki bitince');

// İstasyon rengi: kimliğe göre altı tasarım renginden biri (sabit renk yazılmaz).
export const renkSinifi = (id: string | null): string => (id === null || !/^\d+$/.test(id) ? 'tc-rr1-renk-yok' : `tc-rr1-renk-${String(Number(id) % 6)}`);

export function fasonAdi(firmalar: readonly { id: string; code: string | null; name: string }[] | null | undefined, id: string | null): string {
  if (id === null) return 'firma seçilmedi';
  const f = (firmalar ?? []).find((x) => x.id === id);
  return f ? `${f.code ? `${f.code} ` : ''}${f.name}` : `Fason firma #${id ?? '?'}`;
}

// Sayı alanı: yazarken yerel kalır, alandan çıkınca ya da Enter ile işlenir (her tuşta taslak yazılmaz). Boş metin null'dır.
// Bu alanların hepsi süre, miktar ya da yüzdedir: eksi kabul edilmez. Geçersiz girdi silinmez ve yazılmaz; altında nedeni görünür.
export const SURE_EN_COK = 99_999;
// Sahibinin sınırı (sozlesme/rota.ts AZAMI_TERMIN_GUN); aşan termini ve beklemeyi sahibi 400 ile reddeder.
export const TERMIN_EN_COK_GUN = 365;

// pozitif: alan boş ya da sıfır olamaz (sunucu miktarı sıfırdan büyük ister); boş bırakılan alana 0 yazılmaz (B-2484-6).
export function sayiAlaniHatasi(metin: string, enCok?: number, pozitif = false, tamSayi = false): string | null {
  if (metin.trim() === '') return pozitif ? 'Miktar zorunlu.' : null;
  const v = sayiGirisi(metin);
  if (v === null) return 'Sayı girin.';
  if (tamSayi && (!Number.isInteger(v) || v < 1)) return '1 ya da daha büyük tam sayı girin.';
  if (v < 0) return 'Eksi olamaz.';
  if (pozitif && v === 0) return 'Sıfırdan büyük olmalı.';
  if (enCok !== undefined && v > enCok) return `En çok ${sayi(enCok)} olabilir.`;
  return null;
}

export function SayiAlani({ etiket, deger, yaz, kapali, yerTutucu, birim, ipucu, enCok, pozitif = false, tamSayi = false, ek, kisa, gec, alan }: {
  etiket: string; deger: number | null; yaz: (v: number | null) => void; kapali?: boolean; yerTutucu?: string; birim?: string; ipucu?: string; enCok?: number;
  pozitif?: boolean; tamSayi?: boolean; ek?: ReactNode;
  // Tablo hücresi: kisa görünen etikettir (tam ad ekran okuyucudadır); Enter ve oklar değeri yazıp gec ile aynı sütunda komşu satıra geçer.
  kisa?: string; gec?: (alan: HTMLInputElement, yon: -1 | 1) => void; alan?: string;
}) {
  const metin = deger === null ? '' : String(deger).replace('.', ',');
  const [yerel, setYerel] = useState(metin);
  const [hata, setHata] = useState<string | null>(null);
  useEffect(() => { setYerel(metin); setHata(null); }, [metin]);
  const isle = (): boolean => {
    if (yerel === metin) { setHata(null); return true; }
    const h = sayiAlaniHatasi(yerel, enCok, pozitif, tamSayi);
    setHata(h);
    if (h === null) yaz(sayiGirisi(yerel));
    return h === null;
  };
  const tus = (e: KeyboardEvent<HTMLInputElement>) => {
    if (gec && e.key === 'Escape' && yerel !== metin) { e.preventDefault(); setYerel(metin); setHata(null); return; }
    const yon = e.key === 'Enter' || (gec && e.key === 'ArrowDown') ? 1 : gec && e.key === 'ArrowUp' ? -1 : null;
    if (yon === null || (e.altKey && e.key !== 'Enter')) return;
    e.preventDefault();
    if (isle()) gec?.(e.currentTarget, yon);
  };
  return (
    <label className="tc-rr1-alan">
      <span>{kisa ?? etiket}</span>
      <span className="tc-rr1-alan-ic">
        <input
          className="tc-rr1-sayi" inputMode={tamSayi ? 'numeric' : 'decimal'} value={yerel} disabled={kapali} placeholder={yerTutucu} aria-label={etiket} aria-invalid={hata !== null || undefined}
          data-alan={alan} onChange={(e) => { setYerel(e.target.value); }} onBlur={() => { isle(); }} onKeyDown={tus}
        />
        {ek}
        {birim && <small>{birim}</small>}
      </span>
      {hata && <small className="tc-rr1-hata" role="alert">{hata}</small>}
      {ipucu && <small className="tc-rr1-ipucu">{ipucu}</small>}
    </label>
  );
}

// 4366: süre alanı birim seçicili; değer dakika yazılır, ekran açılışta en uygun birimle gösterir (480 dk -> 8 sa).
export function SureAlani({ etiket, dk, yaz, kapali, birimler = ['dk', 'sa'], yerTutucu, ipucu }: {
  etiket: string; dk: number | null; yaz: (dk: number | null) => void; kapali?: boolean; birimler?: readonly SureBirimi[]; yerTutucu?: string; ipucu?: string;
}) {
  const [birim, setBirim] = useState<SureBirimi>(() => uygunBirim(dk, birimler));
  const carpan = SURE_BIRIM_DK[birim];
  const deger = dk === null ? null : Math.round((dk / carpan) * 10_000) / 10_000;
  return (
    <SayiAlani etiket={etiket} deger={deger} kapali={kapali} yerTutucu={yerTutucu} ipucu={ipucu} enCok={Math.floor(SURE_EN_COK / carpan)}
      yaz={(v) => { yaz(v === null ? null : Math.round(v * carpan * 10_000) / 10_000); }}
      ek={(
        <select className="tc-rr1-secim tc-rr1-birim" value={birim} disabled={kapali} aria-label={`${etiket} birimi`} onChange={(e) => { setBirim(e.target.value as SureBirimi); }}>
          {birimler.map((b) => <option key={b} value={b}>{SURE_BIRIM_ADI[b]}</option>)}
        </select>
      )} />
  );
}

export function MetinAlani({ etiket, deger, yaz, kapali, yerTutucu, enCok }: {
  etiket: string; deger: string; yaz: (v: string) => void; kapali?: boolean; yerTutucu?: string; enCok?: number;
}) {
  const [yerel, setYerel] = useState(deger);
  useEffect(() => { setYerel(deger); }, [deger]);
  const isle = () => { if (yerel !== deger) yaz(yerel); };
  return (
    <label className="tc-rr1-alan">
      <span>{etiket}</span>
      <input
        className="tc-rr1-metin" value={yerel} disabled={kapali} placeholder={yerTutucu} maxLength={enCok} aria-label={etiket}
        onChange={(e) => { setYerel(e.target.value); }} onBlur={isle}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); isle(); } }}
      />
    </label>
  );
}

export function SecimAlani({ etiket, deger, secenekler, yaz, kapali, bos, kisa, alan }: {
  etiket: string; deger: string; secenekler: readonly { deger: string; baslik: string }[]; yaz: (v: string) => void; kapali?: boolean; bos?: string;
  kisa?: string; alan?: string;
}) {
  return (
    <label className="tc-rr1-alan">
      <span>{kisa ?? etiket}</span>
      <select className="tc-rr1-secim" value={deger} disabled={kapali} aria-label={etiket} data-alan={alan} onChange={(e) => { yaz(e.target.value); }}>
        {bos !== undefined && <option value="">{bos}</option>}
        {secenekler.map((s) => <option key={s.deger} value={s.deger}>{s.baslik}</option>)}
      </select>
    </label>
  );
}

// Pasif operasyon yalnız adımda seçiliyse listede kalır. Kod ve istasyon da aranır (palet araması gibi).
export function operasyonSecenekleri(h: Haritalar, seciliId: string): AramaliSecenek[] {
  return [...h.op.values()].filter((o) => o.aktif || o.id === seciliId).map((o) => {
    const ist = o.stationId ? h.istasyon.get(o.stationId) : undefined;
    const alt = [o.abbr ? o.code : null, ist ? `${ist.code} ${ist.name}` : null].filter((x) => x !== null).join(' · ');
    return { deger: o.id, baslik: `${o.abbr ?? o.code} ${o.name}`, ...(alt ? { alt } : {}) };
  });
}

// Seçenek çoksa (operasyon) yazarak aranır; düz listede kaydırarak aranıyordu.
export function AramaliSecimAlani({ etiket, deger, secenekler, yaz, kapali, bos }: {
  etiket: string; deger: string; secenekler: readonly AramaliSecenek[]; yaz: (v: string) => void; kapali?: boolean; bos?: string;
}) {
  return (
    <div className="tc-rr1-alan">
      <span>{etiket}</span>
      <AramaliSecim etiket={etiket} deger={deger} secenekler={secenekler} sec={yaz} disabled={kapali} bos={bos} />
    </div>
  );
}

export function Bolme({ baslik, children, ek }: { baslik: ReactNode; children: ReactNode; ek?: string }) {
  return (
    <section className={`tc-rr1-isec${ek ? ` ${ek}` : ''}`}>
      <h4>{baslik}</h4>
      {children}
    </section>
  );
}

// Adım panelinin bölümleri sekmedir (3844 a): aynı anda tek bölüm görünür, panel aşağı uzamaz. Gizli sekmenin içeriği DOM'da kalır
// (yerel girişler ve yazılmamış talimat kaybolmaz). Seçilen sekme kullanıcının tarayıcısında saklanır ve adım değişince korunur.
export type KatAnahtari = 'op' | 'mz' | 'ak' | 'ay' | 'bg';
const KATLAR: readonly KatAnahtari[] = ['op', 'mz', 'ak', 'ay', 'bg'];
const katMi = (v: string): v is KatAnahtari => (KATLAR as readonly string[]).includes(v);
export function useAdimSekmesi() {
  const [sekme, setSekme] = useState<KatAnahtari>(() => { const v = tercihOku('adim-sekme', 'op'); return katMi(v) ? v : 'op'; });
  const sec = useCallback((k: KatAnahtari) => { setSekme(k); tercihYaz('adim-sekme', k); }, []);
  return { sekme, sec };
}
export interface AdimSekmesi {
  k: KatAnahtari; baslik: string; kisa: string; simge: SimgeAdi; ozet: string;
  // Sekmedeki kayıt sayısı (giren, şartname); bilinmiyorsa null, sayılmıyorsa yok.
  sayi?: number | null;
  // Gizli sekmede gözden kaçmaması gereken eksik ya da uyarı; nokta olarak görünür, ekran okuyucuya metin olarak okunur.
  uyari?: string | null;
  icerik: ReactNode;
}
export function AdimSekmeleri({ sekmeler, secili, sec }: { sekmeler: AdimSekmesi[]; secili: KatAnahtari; sec: (k: KatAnahtari) => void }) {
  const tus = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = sekmeler.length;
    const j = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
    const hedef = j === null ? undefined : sekmeler[j];
    if (!hedef) return;
    e.preventDefault();
    sec(hedef.k);
    document.getElementById(`tc-rr1-sekme-${hedef.k}`)?.focus();
  };
  return (
    <>
      <div className="tc-rr1-sekmeler" role="tablist" aria-label="Adım bölümleri">
        {sekmeler.map((x, i) => (
          <button key={x.k} type="button" role="tab" id={`tc-rr1-sekme-${x.k}`} aria-controls={`tc-rr1-kat-${x.k}`} aria-selected={x.k === secili}
            tabIndex={x.k === secili ? 0 : -1} className={`tc-rr1-sekme${x.k === secili ? ' tc-rr1-sekme-on' : ''}`} data-kat={x.k} title={x.ozet}
            aria-label={`${x.baslik}${x.sayi === undefined || x.sayi === null ? '' : `, ${String(x.sayi)}`}${x.uyari ? `, dikkat: ${x.uyari}` : ''}`}
            onClick={() => { sec(x.k); }} onKeyDown={(e) => { tus(e, i); }}>
            <Simge ad={x.simge} boyut="k" />
            <span className="tc-rr1-sekme-uzun">{x.baslik}</span><span className="tc-rr1-sekme-kisa">{x.kisa}</span>
            {x.sayi !== undefined && <span className="tc-rr1-sekme-say">{x.sayi === null ? '—' : String(x.sayi)}</span>}
            {x.uyari && <span className="tc-rr1-sekme-uyari" title={x.uyari} />}
          </button>
        ))}
      </div>
      {sekmeler.map((x) => (
        <div key={x.k} role="tabpanel" id={`tc-rr1-kat-${x.k}`} aria-labelledby={`tc-rr1-sekme-${x.k}`} className="tc-rr1-kat-ic" hidden={x.k !== secili}>
          {x.icerik}
        </div>
      ))}
    </>
  );
}

// Cihaz tercihi yalnız tarayıcıda; okunamazsa varsayılan.
export function tercihOku(anahtar: string, varsayilan: string): string {
  try { return localStorage.getItem(`tc-rr1-${anahtar}`) ?? varsayilan; } catch { return varsayilan; }
}
export function tercihYaz(anahtar: string, deger: string): void {
  try { localStorage.setItem(`tc-rr1-${anahtar}`, deger); } catch { /* tarayıcı depoyu kapattıysa tercih yalnız bu oturumda kalır */ }
}
