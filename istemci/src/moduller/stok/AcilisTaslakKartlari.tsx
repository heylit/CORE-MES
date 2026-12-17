import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { AcilisBirlestirCevabi, AcilisKartlariCevabi, AcilisTaslakKarti, AcilisTaslakKartlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, OnayPenceresi, Rozet, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AramaSecici } from './AramaSecici.tsx';
import { miktarMetni } from './gorunum.ts';
import { hataMetni, korumaliPost } from './ortak.tsx';

// 4596 M7: sayımdan gelen onay bekleyen kartlar (bütün oturumlar). Kart ya Malzemeler'de onaylanır (paletler stoğa girer) ya da var olan
// aktif kartla birleştirilir: paletler hedef karta geçer, lot no ve etiketin QR'ı değişmez, taslak kart iptal edilir. Kart onayı yetkisiyle.
const TASLAK_KARTLAR = [...anahtarlar.hepsi, 'acilis-taslak-kartlari'] as const;
const kartYolu = (kimlik: string) => `/malzemeler?${new URLSearchParams({ kart: kimlik }).toString()}`;

export function AcilisTaslakKartlari() {
  const q = useQuery({ queryKey: TASLAK_KARTLAR, queryFn: () => api.get<AcilisTaslakKartlariCevabi>('/stok/acilis-taslak-kartlari') });
  const [secili, setSecili] = useState<AcilisTaslakKarti | null>(null);
  const sutunlar: Sutun<AcilisTaslakKarti>[] = [
    { anahtar: 'kart', baslik: 'Malzeme', hucre: (k) => <div>{k.ad ?? k.kod}<div className="tc-stok-alt"><Link to={kartYolu(k.kimlik)} aria-label={`${k.kod} kartını aç`}>{k.kod}</Link>{k.birim ? ` · ${k.birim}` : ''}</div></div>, csv: (k) => `${k.ad ?? ''} · ${k.kod}`, kartta: true, kartTamSatir: true },
    { anahtar: 'durum', baslik: 'Durum', hucre: (k) => <Rozet ton="uyari">{k.onayDurumu === 'onayda' ? 'Onayda' : 'Taslak'}</Rozet>, kartta: true },
    { anahtar: 'palet', baslik: 'Palet', hucre: (k) => <div>{k.palet}<div className="tc-stok-alt">{miktarMetni(k.miktar)} {k.birim ?? ''}</div></div>, hizala: 'sag', kirilmaz: true, kartta: true },
    {
      // İşlem sütununda tek yazılı düğme (4547): kart onayı kartın kodundaki bağlantıdan, Malzemeler'de.
      anahtar: 'islem', baslik: 'İşlem', kartta: true, kirilmaz: true,
      hucre: (k) => (k.logoda ? <span className="tc-stok-alt">Logo kartı: Malzemeler'de onaylanır</span> : <Dugme simge="layers" onClick={() => setSecili(k)}>Birleştir</Dugme>),
    },
  ];
  const c = q.data;
  return (
    <>
      <p className="tc-stok-alt">Sayımda açılan ya da Logo'dan alınan kartlar onay bekler; paletleri kart onaylanınca stoğa girer. Onay için kartın koduna tıklayın; kart zaten varsa var olan kartla birleştirin.</p>
      {q.isError && <p role="alert">{hataMetni(q.error)}</p>}
      {c?.kesildi && <p className="tc-stok-alt">Liste ilk {c.kartlar.length} kartı gösterir.</p>}
      <Tablo etiket="Onay bekleyen kartlar" kip="kayit" sutunlar={sutunlar} satirlar={c?.kartlar ?? []} satirAnahtari={(k) => String(k.malzemeId)}
        yukleniyor={q.isPending} bosMesaj="Onay bekleyen sayım kartı yok." />
      {secili && <Birlestir kart={secili} kapat={() => setSecili(null)} />}
    </>
  );
}

function Birlestir({ kart, kapat }: { kart: AcilisTaslakKarti; kapat: () => void }) {
  const [arama, setArama] = useState('');
  const [hedef, setHedef] = useState<AcilisKartlariCevabi['kartlar'][number] | null>(null);
  const [uyari, setUyari] = useState<string | null>(null);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const metin = hedef === null && arama.trim().length >= 2 ? arama.trim() : null;
  const a = useQuery({ queryKey: [...anahtarlar.hepsi, 'acilis-kartlari', metin], queryFn: () => api.get<AcilisKartlariCevabi>(`/stok/acilis-kartlari?q=${encodeURIComponent(metin!)}`), enabled: metin !== null });
  // Yalnız aktif başka kart hedef olur (sunucu da reddeder).
  const kartlar = (a.data?.kartlar ?? []).filter((k) => !k.onayBekliyor && k.id !== kart.malzemeId);
  const m = useMutation({
    mutationFn: () => korumaliPost<AcilisBirlestirCevabi>(`/stok/acilis-taslak-kartlari/${kart.malzemeId}/birlestir`, { hedefMalzemeId: hedef!.id }),
    onSuccess: (r) => {
      kapat();
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      bildir('tamam', `${r.tasinan} palet ${r.hedefKod} kartına geçti (${r.yazilan} stoğa girdi${r.bekleyen > 0 ? `, ${r.bekleyen} bekliyor` : ''}). Etiketlerde eski kod yazar; QR aynıdır, isterseniz satırdaki Bas ile yeniden basın.`);
    },
    onError: (h) => setUyari(hataMetni(h)),
  });
  return (
    <OnayPenceresi acik baslik="Var olan kartla birleştir" onayMetni="Birleştir" tehlikeli yukleniyor={m.isPending} vazgec={kapat}
      onayla={() => { if (hedef === null) setUyari('Birleştirilecek kartı seçin.'); else { setUyari(null); m.mutate(); } }}>
      <p>{kart.ad ?? kart.kod} ({kart.kod}): {kart.palet} palet seçilen karta geçer; lot no ve etiketin QR'ı değişmez. {kart.kod} iptal edilir. Bu işlem geri alınmaz.</p>
      {/* Pencere gövdesi kaydığı için açılır liste alanın altında akışta durur (üstte kalıp kırpılmaz; Arayüz D6a tur 1). */}
      <div className="tc-stok-pencere-secici">
        <AramaSecici etiket="Var olan kart" deger={arama} zorunlu yerTutucu="Ad ya da stok kodu"
          ipucu={hedef ? `${hedef.birim ?? ''}${hedef.birim !== kart.birim ? ` · birim farklı (${kart.birim ?? 'birimsiz'}); kartta dönüşüm yoksa birleşmez` : ''}`.replace(/^ · /, '')
            : metin === null ? 'Adını ya da stok kodunu yazın.' : a.isPending ? 'Aranıyor…' : kartlar.length === 0 ? 'Aktif kart bulunamadı.' : 'Listeden kartı seçin.'}
          degistir={(v) => { setArama(v); setHedef(null); setUyari(null); }}
          secildi={(x) => { const k = kartlar.find((y) => String(y.id) === x.deger); if (k) { setHedef(k); setArama(`${k.ad ?? k.kod} · ${k.kod}`); setUyari(null); } }}
          secili={hedef ? `${hedef.ad ?? hedef.kod} · ${hedef.kod}` : null}
          secenekler={kartlar.map((k) => ({ deger: String(k.id), baslik: k.ad ?? k.kod, alt: k.kod }))} />
      </div>
      {uyari && <p role="alert">{uyari}</p>}
    </OnayPenceresi>
  );
}
