import { useState, type ReactNode } from 'react';
import { ESKI_SURUM_ILETISI } from '#paylasilan/hata.ts';
import { Girdi, IsaretKutusu, Secim } from '../../../../ortak/arayuz/Alan.tsx';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { DurumKutusu } from '../../../../ortak/arayuz/DurumKutusu.tsx';
import { KayitHatasi } from '../../../../ortak/arayuz/KayitHatasi.tsx';
import { useAyrilmaUyarisi } from '../../../../ortak/rota/ayrilma-uyarisi.tsx';
import { useAcilisParcasi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { AQL_DEGERLERI, aqlMetni, SEVIYELER, YUZDE_YUZ } from '../aql.ts';
import type { KmAyarlari, KmMusteriAqli } from '../tipler.ts';
import { useKmKomutu, useKmVerisi } from '../veri.ts';
import { useKmYetkisi } from '../yetki.ts';
import { MusteriAql } from './MusteriAql.tsx';
import '../kalite-merkezi-yeni.css';
import '../gostergeler/k4.css';

// Kalite Merkezi'nin firma ayarları (settings/genel) Sistem Ayarları > Kalite'de iki konudadır (5364). İkisi aynı kaydın ayrı alanlarını
// yazar: ekran yalnız kendi alanlarını gönderir, bilmediği alan kayıtta durur, öteki konunun kaydı bu konuyu reddettirmez.
function AyarYeri({ children }: { children: (ayarlar: KmAyarlari) => ReactNode }) {
  const { veri, hata, yukleniyor } = useKmVerisi();
  const yetki = useKmYetkisi();
  if (!yetki.hazir || yukleniyor) return <DurumKutusu durum="yukleniyor" />;
  if (!yetki.ayar) return <DurumKutusu durum="bos" mesaj="Bu ayarı yalnız kalite kaydı yazabilen yönetici değiştirir." />;
  if (hata || !veri) return <DurumKutusu durum="hata" mesaj={hataIletisi(hata, 'Kalite ayarları alınamadı.')} />;
  return children(veri.ayarlar);
}

// `oku` kayıttan yalnız bu konunun alanlarını, yoksa ilk değerlerini alır.
function useAyarFormu<F extends Partial<KmAyarlari>>(ad: string, canli: KmAyarlari, oku: (g: KmAyarlari) => F) {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  const [yazilan, yazilanYaz] = useState<Partial<F>>({});
  const { kayit, yeni, al } = useAcilisParcasi(canli, oku, Object.keys(yazilan).length > 0);
  const [kaydediliyor, kaydediliyorYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const ilk = oku(kayit);
  const f: F = { ...ilk, ...yazilan };
  const kirli = JSON.stringify(f) !== JSON.stringify(ilk);
  useAyrilmaUyarisi(ad, kirli);

  const kaydet = async () => {
    kaydediliyorYaz(true);
    hataYaz(null);
    try {
      await komut.ayarKaydet({ ...f, _surum: kayit._surum });
      yazilanYaz({});
      bildir('tamam', `${ad} kaydedildi`);
    } catch (e) {
      hataYaz(hataIletisi(e, 'Ayar kaydedilemedi.'));
    } finally {
      kaydediliyorYaz(false);
    }
  };
  const yenile = yeni === null ? undefined : () => { al(yeni); yazilanYaz({}); hataYaz(null); };
  const govde = (icerik: ReactNode) => (
    <form className="tc-km-form" aria-label={ad} onSubmit={(o) => { o.preventDefault(); if (kirli && !kaydediliyor) void kaydet(); }}>
      <KayitHatasi ileti={hata} yenile={hata === ESKI_SURUM_ILETISI ? yenile : undefined} yazilanDurur={yeni === null} />
      {icerik}
      <div className="tc-km4-satir">
        <Dugme type="submit" tur="birincil" disabled={!kirli} yukleniyor={kaydediliyor}>Kaydet</Dugme>
        {kirli && <span className="tc-km-soluk">Kaydedilmemiş değişiklik var.</span>}
      </div>
    </form>
  );
  return { f, degistir: (d: Partial<F>) => { yazilanYaz((o) => ({ ...o, ...d })); }, govde };
}

const baslikAlanlari = (g: KmAyarlari) => ({ firma: g.firma ?? '', adres: g.adres ?? '', yururluk: g.yururluk ?? '', rev: g.rev ?? '00' });

function BaslikFormu({ ayarlar }: { ayarlar: KmAyarlari }) {
  const { f, degistir, govde } = useAyarFormu('Ortak form başlığı', ayarlar, baslikAlanlari);
  return govde(
    <>
      <div className="tc-km4-form">
        <Girdi etiket="Firma adı" ipucu="Boşsa Firma bilgileri'ndeki ad yazılır." value={f.firma} onChange={(o) => { degistir({ firma: o.target.value }); }} />
        <Girdi etiket="Adres" value={f.adres} onChange={(o) => { degistir({ adres: o.target.value }); }} />
        <Girdi etiket="Yürürlük tarihi" type="date" value={f.yururluk} onChange={(o) => { degistir({ yururluk: o.target.value }); }} />
        <Girdi etiket="Revizyon" value={f.rev} onChange={(o) => { degistir({ rev: o.target.value }); }} />
      </div>
      <p className="tc-km-soluk">Uygunsuzluk raporu, 8D, müşteri onay talebi (VIR), muayene, lot kabul, ölçüm analizi ve öteki kalite formlarının üst köşesinde yazar.</p>
    </>,
  );
}

const aqlAlanlari = (g: KmAyarlari) => ({
  seviye: g.seviye ?? 'II', kritik: g.kritik ?? YUZDE_YUZ, major: g.major ?? '1.0', minor: g.minor ?? '2.5',
  musteriAql: g.musteriAql ?? ([] as KmMusteriAqli[]), terimKapali: g.terimKapali === true,
});
const aqlSecenekleri = (yuzde: boolean) => [...(yuzde ? [YUZDE_YUZ] : []), ...AQL_DEGERLERI].map((a) => ({ deger: a, baslik: aqlMetni(a) }));

function AqlFormu({ ayarlar }: { ayarlar: KmAyarlari }) {
  const { f, degistir, govde } = useAyarFormu('Muayene seviyesi ve AQL', ayarlar, aqlAlanlari);
  return govde(
    <>
      <div className="tc-km4-form">
        <Secim etiket="Varsayılan muayene seviyesi" secenekler={SEVIYELER.map((x) => ({ deger: x, baslik: x }))} value={f.seviye} onChange={(o) => { degistir({ seviye: o.target.value }); }} />
        <Secim etiket="Kritik" secenekler={aqlSecenekleri(true)} value={f.kritik} onChange={(o) => { degistir({ kritik: o.target.value }); }} />
        <Secim etiket="Majör AQL" secenekler={aqlSecenekleri(false)} value={f.major} onChange={(o) => { degistir({ major: o.target.value }); }} />
        <Secim etiket="Minör AQL" secenekler={aqlSecenekleri(false)} value={f.minor} onChange={(o) => { degistir({ minor: o.target.value }); }} />
      </div>
      <MusteriAql liste={f.musteriAql} degistir={(musteriAql) => { degistir({ musteriAql }); }} varsayilan={{ seviye: f.seviye, kritik: f.kritik, major: f.major, minor: f.minor }} />
      <IsaretKutusu etiket="Kalite ekranlarında terim açıklamalarını gizle" checked={f.terimKapali} onChange={(o) => { degistir({ terimKapali: o.target.checked }); }} />
    </>,
  );
}

export const OrtakFormBasligi = () => <AyarYeri>{(a) => <BaslikFormu ayarlar={a} />}</AyarYeri>;
export const MuayeneVeAql = () => <AyarYeri>{(a) => <AqlFormu ayarlar={a} />}</AyarYeri>;
