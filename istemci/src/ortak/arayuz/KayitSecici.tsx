import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, hataIletisi } from '../veri/api.ts';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import type { AlanBaglantisi } from './Alan.tsx';
import { Simge } from './Simge.tsx';
import { useAcilirKonum } from './acilir-konum.ts';
import { useEtkinSecenek } from './etkin-secenek.ts';
import { useMalzemeLogoSecimi } from './malzeme-logo-yuvasi.tsx';
import './kayit-secici.css';

// Sahip modülün seçim arama ucunun ortak cevabı (kart #1317): her `*/secim-ara` ucu bu biçimde döner. `ust` gruplamadır
// (makinede istasyon, istasyonda iş merkezi).
export interface SecimKaydi {
  id: number;
  kod: string;
  ad: string;
  aktif: boolean;
  ust: { id: number; kod: string; ad: string } | null;
}
export interface SecimAramaCevabi { sonuclar: SecimKaydi[]; dahaVar: boolean }

// Seçili kayıt dışarıda tutulur; seçici yalnız başlığını gösterir (kayıt listesini önceden indirmez).
export interface SeciliKayit { id: number; kod: string; ad: string }

export interface KayitSeciciOzellikleri {
  etiket: string;
  deger: SeciliKayit | null;
  sec: (kayit: SecimKaydi | null) => void;
  disabled?: boolean;
  // Seçim kaldırılabilir mi ("Seçimi kaldır" satırı).
  bosaltilabilir?: boolean;
  pasifler?: boolean;
  yerTutucu?: string;
  // Sahibin listesinin altına eklenen bölüm (4463: malzeme seçicide "Logo'da"); yazılan arama metniyle çizilir, verilmezse seçici aynen kalır.
  altBolum?: (ara: string) => ReactNode;
  // Alan içindeyken etiketin, ipucunun ve hatanın bağı.
  baglanti?: AlanBaglantisi;
}

const BEKLEME_MS = 250;

const sorguMetni = (s: Record<string, string | number | boolean | undefined>) =>
  new URLSearchParams(Object.entries(s).filter(([, d]) => d !== undefined && d !== '' && d !== false).map(([a, d]) => [a, String(d)])).toString();

// Sunucuda arayan seçici (kart #1317, RAPOR V3): kayıtlar sahibin arama ucundan sayfa sayfa gelir, yazdıkça yeniden aranır.
// Ok tuşları gezer, Enter seçer, Escape kapatır; seçim değişmezse `sec` çağrılmaz.
export function KayitSecici({ etiket, deger, sec, disabled, bosaltilabilir, pasifler, yerTutucu = 'Seçiniz', yol, suzgec = {}, simge, altBolum, baglanti }: KayitSeciciOzellikleri & {
  yol: string;
  suzgec?: Record<string, string | number | undefined>;
  simge: SimgeAdi;
}) {
  const [acik, acikYaz] = useState(false);
  const [ara, araYaz] = useState('');
  const [aranan, arananYaz] = useState('');
  const [sayfa, sayfaYaz] = useState(1);
  const kok = useRef<HTMLDivElement>(null);
  const { capa, katman } = useAcilirKonum<HTMLButtonElement, HTMLDivElement>(acik, 9);
  const kimlik = useId();

  useEffect(() => {
    const zaman = window.setTimeout(() => { arananYaz(ara.trim()); sayfaYaz(1); }, BEKLEME_MS);
    return () => window.clearTimeout(zaman);
  }, [ara]);
  useEffect(() => {
    if (!acik) return undefined;
    // Liste body'dedir: içine basmak dışarı sayılmaz.
    const disari = (o: MouseEvent) => {
      const hedef = o.target as Node;
      if (!kok.current?.contains(hedef) && !katman.current?.contains(hedef)) acikYaz(false);
    };
    document.addEventListener('mousedown', disari);
    return () => document.removeEventListener('mousedown', disari);
  }, [acik, katman]);

  const adres = `${yol}?${sorguMetni({ ...suzgec, q: aranan, pasifler, sayfa })}`;
  const sonuc = useQuery({
    queryKey: ['kayit-secici', adres],
    queryFn: () => api.get<SecimAramaCevabi>(adres),
    enabled: acik,
    placeholderData: keepPreviousData,
  });
  const liste = sonuc.data?.sonuclar ?? [];
  // Cevap gelene kadar önceki aramanın satırları durur; Enter onlardan birini yazmasın.
  const etkin = useEtkinSecenek(liste.map((k) => String(k.id)), acik && ara.trim() === aranan && !sonuc.isPlaceholderData);
  // Ok tuşuyla gezilen satır listenin görünen yerinde kalır.
  useEffect(() => {
    if (acik) document.getElementById(`${kimlik}-${etkin.sira}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [acik, etkin.sira, kimlik]);

  const kapat = () => { acikYaz(false); araYaz(''); arananYaz(''); sayfaYaz(1); etkin.sifirla(); };
  const sonucSec = (k: SecimKaydi | null) => {
    kapat();
    if ((k?.id ?? null) !== (deger?.id ?? null)) sec(k);
  };

  // Uzun seçim dar alanda kesilebilir; tam metin ipucunda ve erişilebilir adda kalır.
  const seciliMetin = deger ? `${deger.kod} ${deger.ad}` : null;
  return (
    <div className="tc-ksecici" ref={kok}>
      <button
        {...baglanti} ref={capa} type="button" className="tc-alan-kutu tc-ksecici-dugme" aria-label={seciliMetin === null ? etiket : `${etiket}: ${seciliMetin}`}
        title={seciliMetin ?? undefined} aria-haspopup="listbox" aria-expanded={acik}
        disabled={disabled} onClick={() => (acik ? kapat() : acikYaz(true))}
      >
        <Simge ad={simge} boyut="k" />
        <span className="tc-ksecici-metin">{seciliMetin ?? yerTutucu}</span>
        <Simge ad="down" boyut="k" />
      </button>
      {acik && createPortal(
        <div ref={katman} className="tc-ksecici-acilir tc-acilir-katman">
          <input
            className="tc-alan-kutu" type="search" role="combobox" aria-label={`${etiket} ara`} aria-controls={kimlik} aria-expanded="true"
            aria-activedescendant={etkin.sira >= 0 ? `${kimlik}-${etkin.sira}` : undefined} placeholder="Kod ya da ad yazın" value={ara} autoFocus
            onChange={(o) => { araYaz(o.target.value); etkin.sifirla(); }}
            onKeyDown={(o) => {
              if (o.key === 'ArrowDown') { o.preventDefault(); etkin.gez(1); }
              if (o.key === 'ArrowUp') { o.preventDefault(); etkin.gez(-1); }
              if (o.key === 'Enter') { o.preventDefault(); const k = liste[etkin.sira]; if (k) sonucSec(k); }
              if (o.key === 'Escape') { o.stopPropagation(); kapat(); }
              // Liste sayfanın sonundadır; Tab odağı düğmeden sıradaki alana taşısın.
              if (o.key === 'Tab') { capa.current?.focus(); kapat(); }
            }}
          />
          {bosaltilabilir && deger && (
            <button type="button" className="tc-ksecici-bosalt" onClick={() => sonucSec(null)}>
              <Simge ad="x" boyut="k" /> Seçimi kaldır
            </button>
          )}
          <ul id={kimlik} role="listbox" aria-label={etiket} aria-busy={sonuc.isFetching} className="tc-ksecici-liste">
            {liste.map((k, sira) => {
              const grupBasi = k.ust?.id !== liste[sira - 1]?.ust?.id || sira === 0;
              return [
                grupBasi && k.ust && <li key={`g${sira}`} role="presentation" className="tc-ksecici-grup">{k.ust.kod} {k.ust.ad}</li>,
                <li
                  key={k.id} id={`${kimlik}-${sira}`} role="option" aria-selected={k.id === deger?.id}
                  className="tc-ksecici-secenek" data-etkin={sira === etkin.sira}
                  onMouseDown={(o) => o.preventDefault()} onClick={() => sonucSec(k)} onMouseMove={() => etkin.isaretle(String(k.id))}
                >
                  <span><span className="tc-ksecici-kod">{k.kod}</span> {k.ad}</span>
                  {!k.aktif && <small className="tc-ksecici-ipucu">pasif</small>}
                </li>,
              ];
            })}
          </ul>
          {sonuc.isError && <p className="tc-ksecici-ipucu" role="alert">{hataIletisi(sonuc.error, 'Arama yapılamadı.')}</p>}
          {sonuc.isSuccess && liste.length === 0 && <p className="tc-ksecici-ipucu">Aramaya uyan yok.</p>}
          {(sayfa > 1 || sonuc.data?.dahaVar) && (
            <div className="tc-ksecici-sayfa">
              <button type="button" aria-label="Önceki sayfa" disabled={sayfa === 1 || sonuc.isFetching} onClick={() => { sayfaYaz(sayfa - 1); etkin.sifirla(); }}>
                <Simge ad="back" boyut="k" />
              </button>
              <small className="tc-ksecici-ipucu">Sayfa {sayfa}; aramayı daraltın.</small>
              <button type="button" aria-label="Sonraki sayfa" disabled={!sonuc.data?.dahaVar || sonuc.isFetching} onClick={() => { sayfaYaz(sayfa + 1); etkin.sifirla(); }}>
                <Simge ad="next" boyut="k" />
              </button>
            </div>
          )}
          {altBolum && <div className="tc-ksecici-alt">{altBolum(aranan)}</div>}
        </div>,
        document.body,
      )}
    </div>
  );
}

// İstasyonlar modülünün ucu (kart #1318). Grup başlığı iş merkezidir.
export function IstasyonSecici(o: KayitSeciciOzellikleri) {
  return <KayitSecici {...o} yol="/istasyonlar/secim-ara" suzgec={{ tur: 'istasyon' }} simge="grid" />;
}

// İstasyonlar modülünün ucu (kart #1318). `istasyonId` verilirse yalnız o istasyonun makineleri; grup başlığı istasyondur.
export function MakineSecici({ istasyonId, ...o }: KayitSeciciOzellikleri & { istasyonId?: number }) {
  return <KayitSecici {...o} yol="/istasyonlar/secim-ara" suzgec={{ tur: 'makine', istasyonId }} simge="cpu" />;
}

// Malzemeler modülünün ucu (kart #1319; uç birleşmeden kullanılmaz). `tur` kart türüyle daraltır.
// 4463: listenin altında "Logo'da" bölümü (parçalar kuruluysa); alma penceresi açılır katmanın dışındadır.
export function MalzemeSecici({ tur, ...o }: KayitSeciciOzellikleri & { tur?: string }) {
  const logo = useMalzemeLogoSecimi();
  return (
    <>
      <KayitSecici altBolum={logo.bolum} {...o} yol="/malzemeler/secim-ara" suzgec={{ tur }} simge="box" />
      {logo.pencere}
    </>
  );
}

// Kişiler modülünün ucu (kart #1320; uç birleşmeden kullanılmaz). Yalnız kimlik ve ad döner; sicil `kod` alanındadır.
export function KisiSecici(o: KayitSeciciOzellikleri) {
  return <KayitSecici {...o} yol="/kisiler/secim-ara" simge="user" />;
}
