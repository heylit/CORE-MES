import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AcilisTekrarCevabi, AcilisTekrari, AcilisTekrarlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Girdi, Kart, Menu, OnayPenceresi, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarMetni } from './gorunum.ts';
import { hataMetni, korumaliPost } from './ortak.tsx';

// 4596 M8: palet başına kör tekrar sayım. Sayan yalnız sayılacak paleti (göz, malzeme, lot) görür, kayıtlı miktarı görmez (sunucu döndürmez);
// ilk sayan sayamaz. Sayı kayıtla aynıysa görev kapanır; farklıysa onaylayan seçer, fark o lota yazılır.
export const tekrarAnahtari = (oturumId: number) => [...anahtarlar.hepsi, 'acilis-sayimlari', oturumId, 'tekrarlar'] as const;
const birimli = (m: string | null, b: string | null) => (m === null ? '—' : `${miktarMetni(m)} ${b ?? ''}`.trim());

export function TekrarSayimlari({ oturumId, onaylar, acik }: { oturumId: number; onaylar: boolean; acik: boolean }) {
  const q = useQuery({ queryKey: tekrarAnahtari(oturumId), queryFn: () => api.get<AcilisTekrarlariCevabi>(`/stok/acilis-sayimlari/${oturumId}/tekrarlar`) });
  const [sayilan, setSayilan] = useState<AcilisTekrari | null>(null);
  const [karar, setKarar] = useState<AcilisTekrari | null>(null);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const kapat = useMutation({
    mutationFn: (id: number) => korumaliPost<AcilisTekrarCevabi>(`/stok/acilis-tekrarlari/${id}/kapat`, {}),
    onSuccess: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }); },
    onError: (h) => bildir('hata', hataMetni(h)),
  });
  const tekrarlar = q.data?.tekrarlar ?? [];
  if (tekrarlar.length === 0) return q.isError ? <p role="alert">{hataMetni(q.error)}</p> : null;
  const sutunlar: Sutun<AcilisTekrari>[] = [
    { anahtar: 'lot', baslik: 'Etiket (lot)', hucre: (t) => <div>{t.lotNo ?? '—'}<div className="tc-stok-alt">Palet {t.paletNo}</div></div>, mono: true, kirilmaz: true, kartta: true },
    { anahtar: 'malzeme', baslik: 'Malzeme', hucre: (t) => <div>{t.malzemeAd ?? t.malzemeKod}<div className="tc-stok-alt">{t.malzemeKod}</div></div>, kartta: true, kartTamSatir: true },
    { anahtar: 'goz', baslik: 'Raf gözü', hucre: (t) => t.konumKod, mono: true, kirilmaz: true, kartta: true },
    ...(onaylar ? [
      { anahtar: 'sayilar', baslik: 'Kayıtlı · tekrar', hizala: 'sag' as const, kirilmaz: true, kartta: true,
        hucre: (t: AcilisTekrari) => <div>{birimli(t.ilk, t.birim)} · {t.ikinci === null ? <Rozet ton="uyari">Sayılmadı</Rozet> : birimli(t.ikinci, t.birim)}<div className="tc-stok-alt">{t.ilkSayanAd ?? ''}{t.sayanAd ? ` · ${t.sayanAd}` : ''}</div></div> },
    ] : []),
    {
      anahtar: 'islem', baslik: 'İşlem', sabit: 'sag', csv: false, kirilmaz: true, kartta: true,
      hucre: (t) => (
        <span className="tc-stok-eylem tc-stok-tekrar-islem">
          {t.durum === 'karar' && onaylar ? <Dugme tur="birincil" simge="check" onClick={() => setKarar(t)}>Karar ver</Dugme>
            : acik ? <Dugme simge="pallet" onClick={() => setSayilan(t)}>Say</Dugme> : null}
          {onaylar && <Menu etiket={`${t.lotNo ?? 'Palet'}: tekrar sayım`} ipucu="Diğer işlemler" ogeler={[{ anahtar: 'kapat', baslik: 'Tekrar sayımı kapat', simge: 'x', sec: () => kapat.mutate(t.id) }]} />}
        </span>
      ),
    },
  ];
  return (
    <Kart baslik={onaylar ? 'Tekrar sayım' : 'Tekrar sayılacak paletler'} simge="rotate">
      <p className="tc-stok-alt">{onaylar ? 'Paleti ilk sayan dışında biri kör sayar; sayı kayıtla aynıysa görev kapanır, farklıysa karar sizindir.' : 'Paleti sayın ve miktarı girin; kayıtlı miktar gösterilmez. Paleti ilk sayan siz iseniz başkası saymalı.'}</p>
      <Tablo etiket="Tekrar sayım" kip="kayit" sutunlar={sutunlar} satirlar={tekrarlar} satirAnahtari={(t) => String(t.id)} />
      {sayilan && <SayPenceresi t={sayilan} kapat={() => setSayilan(null)} />}
      {karar && <KararPenceresi t={karar} kapat={() => setKarar(null)} />}
    </Kart>
  );
}

function SayPenceresi({ t, kapat }: { t: AcilisTekrari; kapat: () => void }) {
  const [miktar, setMiktar] = useState('');
  const [uyari, setUyari] = useState<string | null>(null);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const m = useMutation({
    mutationFn: () => korumaliPost<AcilisTekrarCevabi>(`/stok/acilis-tekrarlari/${t.id}/say`, { miktar: miktar.trim().replace(',', '.') }),
    onSuccess: (c) => {
      kapat();
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      bildir('tamam', c.esit ? `${t.lotNo ?? 'Palet'}: sayınız kayıtla aynı; tekrar sayım kapandı.` : `${t.lotNo ?? 'Palet'}: sayınız kaydedildi; onaylayan karar verecek.`);
    },
    onError: (h) => setUyari(hataMetni(h)),
  });
  const gecerli = /^\d+([.,]\d{1,3})?$/.test(miktar.trim()) && Number(miktar.trim().replace(',', '.')) > 0;
  return (
    <OnayPenceresi acik baslik="Tekrar say" onayMetni="Kaydet" yukleniyor={m.isPending} vazgec={kapat}
      onayla={() => { if (gecerli) m.mutate(); else setUyari('Sayılan miktarı girin.'); }}>
      <p>{t.malzemeAd ?? t.malzemeKod} · {t.konumKod} · {t.lotNo ?? `Palet ${t.paletNo}`}</p>
      <Girdi etiket={`Sayılan miktar${t.birim ? ` (${t.birim})` : ''}`} inputMode="decimal" required value={miktar} autoFocus
        onChange={(e) => { setMiktar(e.target.value); setUyari(null); }} onKeyDown={(e) => { if (e.key === 'Enter' && gecerli) m.mutate(); }} />
      {uyari && <p role="alert">{uyari}</p>}
    </OnayPenceresi>
  );
}

function KararPenceresi({ t, kapat }: { t: AcilisTekrari; kapat: () => void }) {
  const [secim, setSecim] = useState<'ilk' | 'ikinci' | ''>('');
  const [uyari, setUyari] = useState<string | null>(null);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const m = useMutation({
    mutationFn: () => korumaliPost<AcilisTekrarCevabi>(`/stok/acilis-tekrarlari/${t.id}/karar`, { secim }),
    onSuccess: (c) => {
      kapat();
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      bildir('tamam', secim === 'ilk' ? `${t.lotNo ?? 'Palet'}: kayıtlı miktar kaldı.` : `${t.lotNo ?? 'Palet'}: miktar ${birimli(t.ikinci, t.birim)} oldu${c.farkHareketi ? '; fark stoğa yazıldı' : ''}.`);
    },
    onError: (h) => setUyari(hataMetni(h)),
  });
  return (
    <OnayPenceresi acik baslik="Tekrar sayım kararı" onayMetni="Kaydet" yukleniyor={m.isPending} vazgec={kapat}
      onayla={() => { if (secim === '') setUyari('Doğru sayıyı seçin.'); else m.mutate(); }}>
      <p>{t.malzemeAd ?? t.malzemeKod} · {t.konumKod} · {t.lotNo ?? `Palet ${t.paletNo}`}. Seçilen miktar paletin miktarı olur; stoktaki palette fark o lota yazılır.</p>
      <Secim etiket="Doğru sayı" value={secim} onChange={(e) => { setSecim(e.target.value as 'ilk' | 'ikinci' | ''); setUyari(null); }} bosSecenek="Seçin"
        secenekler={[
          { deger: 'ilk', baslik: `Kayıtlı: ${birimli(t.ilk, t.birim)}${t.ilkSayanAd ? ` (${t.ilkSayanAd})` : ''}` },
          { deger: 'ikinci', baslik: `Tekrar: ${birimli(t.ikinci, t.birim)}${t.sayanAd ? ` (${t.sayanAd})` : ''}` },
        ]} />
      {uyari && <p role="alert">{uyari}</p>}
    </OnayPenceresi>
  );
}
