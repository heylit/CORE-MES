import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { DevreyeAdimi, DevreyeAraParca, DevreyeGirdisi, DevreyeOnizlemesi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { Bant, BilgiListesi, DurumKutusu, Girdi, IsaretKutusu, Kart, SayfaBasligi, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import {
  type FarkSecimi, farkSorgusu, gecerliAdet, girdiNotlari, kaynakMetni, malzemeMetni, miktarMetni, onIslemi, onNotlari, sayimNotlari, secilebilir, secimiDegistir,
} from './devreye-alma.ts';
import { YOK, sayiMetni } from './gosterim.ts';
import './smartes.css';

const HESAP_ARALIGI_MS = 400;
const op = (x: { opNo: number; ad: string }): string => `OP ${String(x.opNo)} ${x.ad}`;

function Notlar({ notlar }: { notlar: readonly string[] }) {
  return notlar.length === 0 ? YOK : <span className="tc-gd-islem">{notlar.map((n) => <span key={n} className="tc-sm-not tc-sg-onarim-not">{n}</span>)}</span>;
}

// Yazılabilir farkın seçimi: işaret kaldırılırsa hesaba girmez, adet en çok fark kadardır.
function FarkSecici({ a, adet, degistir }: { a: DevreyeAdimi; adet: number; degistir: (adet: number) => void }) {
  const [metin, metinYaz] = useState(String(adet === 0 ? a.fark : adet));
  const fark = a.fark ?? 0;
  const gecerli = gecerliAdet(metin, fark);
  return (
    <span className="tc-da-secim">
      <IsaretKutusu etiket="Hesaba kat" aria-label={`${op(a)}: farkı hesaba kat`} checked={adet > 0} onChange={(o) => { metinYaz(String(fark)); degistir(o.target.checked ? fark : 0); }} />
      {adet > 0 && (
        <Girdi
          etiket={`OP ${String(a.opNo)} adet`} inputMode="numeric" value={metin} hata={gecerli === null || gecerli === 0 ? `1 ile ${sayiMetni(fark)} arasında olmalı.` : undefined}
          onChange={(o) => { metinYaz(o.target.value); const n = gecerliAdet(o.target.value, fark); if (n !== null && n > 0) degistir(n); }}
        />
      )}
    </span>
  );
}

function Adetler({ veri, secim, sec }: { veri: DevreyeOnizlemesi; secim: FarkSecimi; sec: (s: FarkSecimi) => void }) {
  const sutunlar: readonly Sutun<DevreyeAdimi>[] = [
    { anahtar: 'adim', baslik: 'Adım', sabit: 'sol', hucre: op },
    { anahtar: 'smartes', baslik: 'SmartES', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.smartes) },
    { anahtar: 'core', baslik: 'CORE', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.core) },
    { anahtar: 'bekleyen', baslik: 'Yazılmayı bekleyen', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.bekleyen) },
    { anahtar: 'fark', baslik: 'Fark', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.fark) },
    {
      anahtar: 'secim', baslik: 'Seçim', kartTamSatir: true, csv: (a) => a.engel ?? String(a.secilen),
      hucre: (a) => {
        const reddedilen = a.reddedilen > 0 ? [`${sayiMetni(a.reddedilen)} adet daha önce CORE’da reddedilmiş; farkın içindedir.`] : [];
        if (!secilebilir(a)) return <Notlar notlar={[...(a.engel === null ? [] : [a.engel]), ...reddedilen]} />;
        const adet = secim === null ? a.secilen : secim.get(a.isEmriId) ?? 0;
        return (
          <span className="tc-gd-islem">
            <FarkSecici a={a} adet={adet} degistir={(n) => { sec(secimiDegistir(secim, veri.adimlar, a.isEmriId, n)); }} />
            {reddedilen.map((n) => <span key={n} className="tc-sm-not tc-sg-onarim-not">{n}</span>)}
          </span>
        );
      },
    },
  ];
  return (
    <Kart baslik="Adetler">
      <Tablo etiket="Adım adetleri" sutunlar={sutunlar} satirlar={veri.adimlar} satirAnahtari={(a) => a.isEmriId} />
    </Kart>
  );
}

const GIRDI_SUTUNLARI: readonly Sutun<DevreyeGirdisi>[] = [
  { anahtar: 'adim', baslik: 'Adım', sabit: 'sol', kirilmaz: true, hucre: (g) => `OP ${String(g.opNo)}` },
  { anahtar: 'malzeme', baslik: 'Malzeme', kartTamSatir: true, hucre: (g) => malzemeMetni(g) || YOK },
  { anahtar: 'adet', baslik: 'Üretilmiş adet', hizala: 'sag', mono: true, hucre: (g) => sayiMetni(g.adet) },
  { anahtar: 'miktar', baslik: 'Düşülecek', hizala: 'sag', mono: true, kirilmaz: true, hucre: (g) => (g.engel === null ? miktarMetni(g.miktar, g.birim) : YOK) },
  { anahtar: 'kaynak', baslik: 'Nereden', kartTamSatir: true, csv: (g) => g.kaynaklar.map((k) => kaynakMetni(k, g.birim)).join('; '), hucre: (g) => <Notlar notlar={g.kaynaklar.map((k) => kaynakMetni(k, g.birim))} /> },
  { anahtar: 'sayim', baslik: 'Son sayım', kartTamSatir: true, csv: (g) => sayimNotlari(g).join('; '), hucre: (g) => <Notlar notlar={sayimNotlari(g)} /> },
  { anahtar: 'not', baslik: 'Not', kartTamSatir: true, csv: (g) => girdiNotlari(g).join(' '), hucre: (g) => <Notlar notlar={girdiNotlari(g)} /> },
];

const ON_SUTUNLARI: readonly Sutun<DevreyeAraParca>[] = [
  { anahtar: 'adim', baslik: 'Önünde bekleyen', sabit: 'sol', hucre: (a) => `OP ${String(a.opNo)} ${a.adimAd}` },
  { anahtar: 'malzeme', baslik: 'Parça', kartTamSatir: true, hucre: (a) => a.statuAd ?? (`${malzemeMetni(a)} OP ${String(a.oncekiOpNo)} çıktısı`).trim() },
  { anahtar: 'var', baslik: 'Stokta', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.var) },
  { anahtar: 'olmali', baslik: 'Olması gereken', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.olmali) },
  { anahtar: 'islem', baslik: 'Yapılacak', kartTamSatir: true, hucre: (a) => onIslemi(a) ?? YOK },
  { anahtar: 'not', baslik: 'Not', kartTamSatir: true, csv: (a) => onNotlari(a).join(' '), hucre: (a) => <Notlar notlar={onNotlari(a)} /> },
];

// 4760: emrin devreye alma önizlemesi. Hiçbir şey yazmaz; seçim değişince sunucu öneriyi yeniden hesaplar.
export function DevreyeAlmaEmri() {
  const emirId = Number(useParams().uretimEmriId);
  const yonlendir = useNavigate();
  const [secim, secimYaz] = useState<FarkSecimi>(null);
  const [sorgu, sorguYaz] = useState('');
  useEffect(() => {
    const t = setTimeout(() => { sorguYaz(farkSorgusu(secim)); }, HESAP_ARALIGI_MS);
    return () => { clearTimeout(t); };
  }, [secim]);
  const veri = useQuery({
    queryKey: anahtarlar.devreyeOnizlemesi(emirId, sorgu), placeholderData: keepPreviousData,
    queryFn: () => api.get<DevreyeOnizlemesi>(`/smartes/devreye-alma/${String(emirId)}${sorgu}`),
  });
  const d = veri.data;
  const geri = { etiket: 'Devreye alma', yap: () => { void yonlendir('/smartes/devreye-alma'); } };
  return (
    <div className="tc-smartes" aria-busy={veri.isFetching}>
      <SayfaBasligi baslik={d === undefined ? 'Devreye alma' : d.emirNo} geri={geri} />
      {veri.isPending && <DurumKutusu durum="yukleniyor" />}
      {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Önizleme okunamadı')} yenile={() => { void veri.refetch(); }} />}
      {d !== undefined && !veri.isError && (
        <>
          <Bant ton="bilgi" rol="note">Bu bir önizlemedir. Adetlere ve stoğa hiçbir şey yazılmaz.</Bant>
          {d.engel !== null && <Bant ton="uyari" rol="note">{d.engel}</Bant>}
          <Kart>
            <BilgiListesi satirlar={[
              ['Üretim emri', <Link key="emir" className="tc-sg-baglanti mono" to={`/uretim-emirleri/${String(d.uretimEmriId)}`}>{d.emirNo}</Link>],
              ['SmartES no', d.smartesNo], ['Ürün', malzemeMetni({ kod: d.urunKod, ad: d.urunAd }) || null], ['Emir adedi', sayiMetni(d.adet)],
            ]} />
          </Kart>
          <Adetler veri={d} secim={secim} sec={secimYaz} />
          {d.engel === null && (
            <>
              <Kart baslik="Hammadde">
                <Tablo etiket="Düşülecek hammadde" sutunlar={GIRDI_SUTUNLARI} satirlar={d.girdiler} satirAnahtari={(g) => `${String(g.isEmriId)}:${String(g.malzemeId)}`} bosMesaj="Düşülecek hammadde yok." />
              </Kart>
              <Kart baslik="Ara parça">
                <Tablo etiket="Adımların önündeki parça" sutunlar={ON_SUTUNLARI} satirlar={d.araParcalar}
                  satirAnahtari={(a) => `${String(a.isEmriId)}:${String(a.oncekiOpNo)}:${String(a.malzemeId)}`} bosMesaj="Adımların önündeki parça stokla uyuşuyor." />
              </Kart>
              <Kart baslik="Bitmiş parça">
                <p className="tc-smartes-aciklama">
                  {d.bitmis === null ? 'Stoğa yansımamış bitmiş parça yok.' : `OP ${String(d.bitmis.opNo)} ${d.bitmis.adimAd} adımından ${sayiMetni(d.bitmis.adet)} parça bitmiş, stoğa yansımamış.`}
                </p>
              </Kart>
            </>
          )}
        </>
      )}
    </div>
  );
}
