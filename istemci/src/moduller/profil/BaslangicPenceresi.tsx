import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Router, type Navigator, type To } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { Dugme, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { OneGetirBaglami } from '../../ortak/arayuz/grafik/kucuk.tsx';
import { programiGetir } from '../../ortak/rota/program-penceresi.tsx';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useGorunum, useHareketUygula } from '../../ortak/veri/gorunum.ts';
import { useKapaliSayfalarDurumu } from '../../ortak/veri/kapali-sayfalar.ts';
import type { useCikis } from '../../ortak/veri/oturum.ts';
import { TemaEsitleyici } from './tema-tercihi.ts';
import { widgetVerilirMi } from './widget-ayari.ts';
import { useMasaustuWidgeti } from './widget-tercihi.tsx';
import './baslangic.css';

type Sonuc = 'program-engellendi' | 'widget-acilmadi' | null;
interface Ortak { kullanici: Kullanici; acilisiAl: () => boolean; cikis: ReturnType<typeof useCikis> }

const ILETILER: Readonly<Record<Exclude<Sonuc, null>, string>> = {
  'program-engellendi': 'Tarayıcı CORE MES penceresini engelledi. Adres çubuğundaki engellenen pencere simgesinden bu adrese her zaman izin verin, sonra düğmeye yeniden basın.',
  'widget-acilmadi': 'Widget açılamadı. Yeniden "Aç"a basın.',
};

function Gorunus({ kullanici, cikis, sonuc, aciklama, dugme = 'Aç', hazir, ac, children }: Omit<Ortak, 'acilisiAl'> & { sonuc: Sonuc; aciklama: string; dugme?: string; hazir: boolean; ac: () => void; children?: ReactNode }) {
  const { bildir } = useBildirim();
  const gorunum = useGorunum(true);
  useHareketUygula(gorunum.data?.hareket, gorunum.data?.gecisHizi);
  return (
    <main className="tc-baslangic">
      <TemaEsitleyici />
      <header className="tc-baslangic-ust">
        <h1>CORE MES</h1>
        <span className="tc-baslangic-kisi"><Simge ad="user" boyut="k" /><span>{kullanici.ad}</span></span>
      </header>
      <Dugme tur="birincil" boyut="ana" autoFocus disabled={!hazir} onClick={ac}>{dugme}</Dugme>
      {sonuc !== null && <p className="tc-baslangic-uyari" role="alert"><Simge ad="alert" boyut="k" /><span>{ILETILER[sonuc]}</span></p>}
      <p className="tc-baslangic-not">{aciklama}</p>
      <Dugme className="tc-baslangic-cikis" simge="logout" title="CORE MES’ten de çıkarır" yukleniyor={cikis.isPending} onClick={() => { cikis.mutate(undefined, { onError: (h) => { bildir('hata', hataIletisi(h, 'Çıkış yapılamadı')); } }); }}>Çıkış</Dugme>
      {children}
    </main>
  );
}

// Girişten hemen sonra, basışın verdiği izin sürerken bir kez kendiliğinden açar.
function useGiristeAc(hazir: boolean, acilisiAl: () => boolean, ac: () => void): void {
  const acRef = useRef(ac);
  acRef.current = ac;
  useEffect(() => { if (hazir && acilisiAl()) acRef.current(); }, [hazir, acilisiAl]);
}

function Widgetsiz({ acilisiAl, ...ortak }: Ortak) {
  const [sonuc, sonucYaz] = useState<Sonuc>(null);
  const ac = () => { sonucYaz(programiGetir() ? null : 'program-engellendi'); };
  useGiristeAc(true, acilisiAl, ac);
  return <Gorunus {...ortak} sonuc={sonuc} aciklama="CORE MES kendi penceresinde açılır." hazir ac={ac} />;
}

function Widgetli({ acilisiAl, ...ortak }: Ortak) {
  const [sonuc, sonucYaz] = useState<Sonuc>(null);
  const kapali = useKapaliSayfalarDurumu();
  const { masaustunde, yok, acik, tercih, tazele, pencere, ac: widgetAc, icerik } = useMasaustuWidgeti(ortak.kullanici, { kendiliginden: false, gelebilirMi: () => false, baslangic: true });
  // Kapalı sayfalar okunmadan dizilim eksik süzülür. Okunamazsa program yine açılır.
  const hazir = (yok || tercih !== undefined) && (kapali.hazir || kapali.hata);
  const widgetli = acik && masaustunde;
  const suruyor = useRef(false);
  const ac = () => {
    if (suruyor.current) return;
    suruyor.current = true;
    void (async () => {
      try {
        // Sıra bağlayıcıdır: önce program açılırsa tarayıcı basışı harcanmış sayıp widget'ı reddeder.
        const widgetOldu = !widgetli || await widgetAc();
        sonucYaz(!programiGetir() ? 'program-engellendi' : widgetOldu ? null : 'widget-acilmadi');
      } finally { suruyor.current = false; }
    })();
  };
  useGiristeAc(hazir, acilisiAl, ac);
  // Ayar CORE MES'te ya da başka cihazda değişmiş olabilir; pencere öne geldiğinde bilinir.
  useEffect(() => {
    window.addEventListener('focus', tazele);
    return () => { window.removeEventListener('focus', tazele); };
  }, [tazele]);

  const programda = useCallback((yol: To) => {
    const adres = typeof yol === 'string' ? yol : `${yol.pathname ?? '/'}${yol.search ?? ''}${yol.hash ?? ''}`;
    if (!programiGetir(adres)) sonucYaz('program-engellendi');
  }, []);
  // Bu pencerenin kendi sayfası yoktur: widget'ta basılan her bağlantı CORE MES penceresinde açılır.
  const gezgin = useMemo<Navigator>(() => ({
    createHref: (y) => (typeof y === 'string' ? y : `${y.pathname ?? ''}${y.search ?? ''}${y.hash ?? ''}`), push: programda, replace: programda, go: () => undefined,
  }), [programda]);

  const aciklama = !widgetli ? 'CORE MES kendi penceresinde açılır.'
    : pencere !== null ? 'Widget, CORE MES kapansa da üstte kalır. Bu pencereyi küçültün; kapatırsanız widget da kapanır.'
      : 'CORE MES ve widget birlikte açılır.';
  return (
    <Gorunus {...ortak} sonuc={sonuc} aciklama={aciklama} dugme={widgetli && pencere !== null ? 'CORE MES’i aç' : 'Aç'} hazir={hazir} ac={ac}>
      <Router location="/" navigator={gezgin} useTransitions={false}>
        {/* Gezgin açtığı pencereyi zaten öne getirir; bu pencere araya girmesin. */}
        <OneGetirBaglami.Provider value={bosYap}>{icerik}</OneGetirBaglami.Provider>
      </Router>
    </Gorunus>
  );
}
const bosYap = (): void => undefined;

export function BaslangicPenceresi(ortak: Ortak) {
  return widgetVerilirMi(ortak.kullanici) ? <Widgetli {...ortak} /> : <Widgetsiz {...ortak} />;
}
