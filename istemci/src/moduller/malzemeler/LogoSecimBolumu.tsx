import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LogoDurumuCevabi, LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import type { LogoMalzemeEkleCevabi } from '#paylasilan/sozlesme/logo.ts';
import { Dugme, Rozet } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { TUR_ADLARI as LOGO_TUR_ADLARI } from './LogoGonderimi.tsx';
import { TekAlmaPenceresi, type AlinacakLogoKarti } from './LogoMalzemeGecisi.tsx';
import { LOGO_ARAMA_EN_AZ, LOGO_OTOMATIK_BEKLEME_MS } from './logo-secim.ts';

// 4463 (kart B + a, 14.12): malzeme seçicilerinin altında "Logo'da" bölümü. Yazma bitince Logo'ya kendiliğinden sorulur; CORE listesi
// beklemez. Seçiciyi kullanan herkes görür (kod, ad, birim seti, CORE durumu); CORE'a almak yalnız malzemeler.yaz. Alınan kart taslaktır,
// onaydan sonra seçicide görünür. Alma penceresi seçicinin açılır listesinin dışında çizilir: pencere açılınca liste kapanır.
export type LogoSecimKarti = LogoSeciciAramaCevabi['kartlar'][number];
const ARAMA_ANAHTARI = ['malzemeler', 'logo-secici'] as const;
const TASLAK_ANAHTARI = ['malzemeler', 'logo-secici-taslaklar'] as const;

// alindiSonra: kart taslak açıldığı için seçilemez; çağıran yeri (talep kalemi) Logo adıyla "kart bekler" yazar (4463 a madde 3).
export function LogoAlmaPenceresi({ satir, kapat, alindiSonra }: { satir: AlinacakLogoKarti; kapat: () => void; alindiSonra?: () => void }) {
  const istemci = useQueryClient();
  const logoDurumu = useQuery({ queryKey: ['malzemeler', 'logo-durumu'], queryFn: () => api.get<LogoDurumuCevabi>('/malzeme-logo-durumu') });
  return (
    <TekAlmaPenceresi
      satir={satir} turAdlari={LOGO_TUR_ADLARI} karsiliklar={logoDurumu.data?.karsiliklar ?? []}
      kapat={kapat}
      alindi={async () => {
        istemci.setQueryData<Record<number, string>>(TASLAK_ANAHTARI, (t) => ({ ...(t ?? {}), [satir.logoKayitNo]: satir.kod }));
        await istemci.invalidateQueries({ queryKey: ARAMA_ANAHTARI });
        alindiSonra?.();
      }}
    />
  );
}

export function LogoSecimBolumu({ metin, alIste, kartIsteYolu }: { metin: string; alIste: (k: AlinacakLogoKarti) => void; kartIsteYolu?: string }) {
  const oturum = useOturum();
  const yazabilir = oturum.data?.islemler.includes('malzemeler.yaz') === true;
  const q = metin.trim();
  const [beklenen, beklenenYaz] = useState('');
  const [hazirlanan, hazirlananYaz] = useState<number | null>(null);
  const [hazirlikHatasi, hazirlikHatasiYaz] = useState<string | null>(null);
  useEffect(() => {
    const z = setTimeout(() => beklenenYaz(q), LOGO_OTOMATIK_BEKLEME_MS);
    return () => clearTimeout(z);
  }, [q]);
  const taslaklar = useQuery({ queryKey: TASLAK_ANAHTARI, queryFn: () => ({}) as Record<number, string>, staleTime: Infinity }).data ?? {};
  const bul = useQuery({
    queryKey: [...ARAMA_ANAHTARI, beklenen],
    enabled: beklenen === q && q.length >= LOGO_ARAMA_EN_AZ,
    retry: false,
    queryFn: () => api.get<LogoSeciciAramaCevabi>(`/malzeme-secici-logo?${new URLSearchParams({ q: beklenen }).toString()}`),
  });
  if (q.length < LOGO_ARAMA_EN_AZ) return null;
  // Logo kapalıysa, köprü tanımlı değilse ya da seçici yetkisi yoksa bölüm hiç çizilmez; CORE seçicisi aynen kalır.
  if (bul.data && (bul.data.durum === 'kapali' || bul.data.durum === 'ortam-degiskeni-yok')) return null;
  if (bul.error instanceof ApiHatasi && bul.error.durum === 403) return null;

  // Alma kişinin arama belleğinden okunmuş kopyaya yazar (logo modülü), sonra pencere açılır.
  const almayaHazirla = async (k: LogoSecimKarti) => {
    hazirlananYaz(k.logoKayitNo);
    hazirlikHatasiYaz(null);
    try {
      await tekrarKorumaliGonder((deneme) => api.post<LogoMalzemeEkleCevabi>('/logo-gecisi/malzeme-ekle', { kartlar: [k.logoKayitNo] }, deneme));
      alIste(k);
    } catch (e) {
      hazirlikHatasiYaz(hataIletisi(e, "Logo kartı alınmaya hazırlanamadı"));
    } finally {
      hazirlananYaz(null);
    }
  };
  const eylem = (k: LogoSecimKarti) => {
    if (!k.aktif) return <span className="tc-mk-logo-not">Logo'da pasif, alınmaz</span>;
    if (k.durum === 'bagli' && k.tmi) return <Rozet ton="tamam">CORE'da: {k.tmi.stokKodu}</Rozet>;
    if (k.durum === 'kod-cakismasi') return <Rozet ton="hata">Kod çakışması</Rozet>;
    if (k.durum === 'bagsiz' && k.tmi) return <Rozet ton="uyari">CORE'da aynı kod: {k.tmi.stokKodu}</Rozet>;
    const taslak = taslaklar[k.logoKayitNo];
    if (taslak) return <span className="tc-mk-logo-not">Taslak açıldı: {taslak}. Onaydan sonra seçilir.</span>;
    if (!yazabilir) {
      return kartIsteYolu
        ? <a className="tc-mk-logo-bag" href={kartIsteYolu} target="_blank" rel="noopener">Kart açılmasını iste</a>
        : <span className="tc-mk-logo-not">Kartı malzeme sorumlusu açar</span>;
    }
    return (
      <Dugme simge="download" aria-label={`${k.kod} CORE'a al`} yukleniyor={hazirlanan === k.logoKayitNo} onClick={() => { void almayaHazirla(k); }}>
        CORE'a al
      </Dugme>
    );
  };

  let govde;
  if (beklenen !== q || bul.isPending) {
    govde = <div className="tc-mk-logo-bas"><strong>Logo'da aranıyor…</strong><span className="tc-mk-logo-not">Logo yavaşsa 1 dakika sürebilir.</span></div>;
  } else if (bul.isError || (bul.data && bul.data.durum !== 'tamam')) {
    const ileti = bul.data && bul.data.durum !== 'tamam' ? bul.data.ileti ?? '' : hataIletisi(bul.error, "Logo'ya ulaşılamadı");
    govde = (
      <div className="tc-mk-logo-bas">
        <span className="tc-mk-logo-not" role="alert">{bul.data?.durum === 'mesgul' ? ileti : `Logo'ya ulaşılamadı. ${ileti}`}</span>
        <Dugme simge="rotate" onClick={() => { void bul.refetch(); }}>Tekrar dene</Dugme>
      </div>
    );
  } else if (bul.data.kartlar.length === 0) {
    govde = <div className="tc-mk-logo-bas"><span className="tc-mk-logo-not">"{q}" Logo'da da yok.</span></div>;
  } else {
    const kartlar = bul.data.kartlar;
    const yeni = kartlar.filter((k) => k.durum === 'yeni').length;
    govde = (
      <>
        <div className="tc-mk-logo-bas">
          <strong>Logo'da bulunanlar</strong>
          <Rozet ton="bilgi">{yeni > 0 ? `${String(yeni)} kart CORE'da yok` : "Hepsi CORE'da"}</Rozet>
        </div>
        {hazirlikHatasi && <p className="tc-mk-logo-not" role="alert">{hazirlikHatasi}</p>}
        <ul className="tc-mk-logo-liste">
          {kartlar.map((k) => (
            <li key={k.logoKayitNo} className="tc-mk-logo-satir">
              <span className="tc-mk-logo-kimlik">
                <strong>{k.ad ?? k.kod}</strong>
                <small><span className="tc-mk-logo-kod">{k.kod}</span>{[k.kartTuruAdi, k.birimSeti].filter(Boolean).map((x) => ` · ${x ?? ''}`).join('')}</small>
              </span>
              <span className="tc-mk-logo-eylem">{eylem(k)}</span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <section className="tc-mk-logo-secici" aria-label="Logo'da" aria-busy={bul.isFetching} onMouseDown={(o) => o.preventDefault()}>
      {govde}
    </section>
  );
}
