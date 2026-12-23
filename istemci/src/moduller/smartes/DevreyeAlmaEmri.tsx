import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DevreyeAdimi, DevreyeAraParca, DevreyeGirdisi, DevreyeHammadde, DevreyeOnizlemesi, DevreyeSayimCevabi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { Bant, BilgiListesi, CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, OnayPenceresi, SayfaBasligi, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { icerikBasinaKaydir } from '../../ortak/arayuz/icerik-basi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import {
  BOS_SECIM, type DevreyeSecimi, farkiDegistir, gecerliAdet, girdiAnahtari, girdiNotlari, girdiyiDegistir, kaynakMetni, malzemeMetni, miktarMetni, onAnahtari, oniDegistir, onIslemi, onNotlari,
  sayimNotlari, sayimSonucu, secilebilir, secimSorgusu, yazGovdesi, yazilacakGirdiler, yazmaEngeli, yazmaOzeti, yerSecenekleri,
} from './devreye-alma.ts';
import { YOK, sayiMetni } from './gosterim.ts';
import './smartes.css';

const HESAP_ARALIGI_MS = 400;
const GEREKCE_AZAMI = 200;
const op = (x: { opNo: number; ad: string }): string => `OP ${String(x.opNo)} ${x.ad}`;

function Notlar({ notlar }: { notlar: readonly string[] }) {
  return notlar.length === 0 ? YOK : <span className="tc-gd-islem tc-da-not">{notlar.map((n) => <span key={n} className="tc-sm-not tc-sg-onarim-not">{n}</span>)}</span>;
}

// Satırın seçimi ve adedi. onerilen null: adedi kişi yazar. enCok null: üst sınır yok. Geçersiz yazı yalnız burada durur; sunucuya
// gitmez, yazmayı da durdurur.
interface SeciciOzellikleri { isaretAdi: string; adetAdi: string; onerilen: number | null; enCok: number | null; adet: number; degistir: (adet: number) => void; gecersizYaz: (ad: string, varMi: boolean) => void }
function AdetSecici({ isaretAdi, adetAdi, onerilen, enCok, adet, degistir, gecersizYaz }: SeciciOzellikleri) {
  const [taslak, taslakYaz] = useState<string | null>(null);
  const secili = taslak !== null || adet > 0;
  const gecersiz = taslak !== null;
  useEffect(() => {
    gecersizYaz(isaretAdi, gecersiz);
    return () => { gecersizYaz(isaretAdi, false); };
  }, [gecersizYaz, isaretAdi, gecersiz]);
  const yaz = (metin: string) => { const n = gecerliAdet(metin, enCok); taslakYaz(n === null ? metin : null); if (n !== null) degistir(n); };
  const hata = !gecersiz ? undefined : enCok === null ? 'En az 1 olmalı.' : `1 ile ${sayiMetni(enCok)} arasında olmalı.`;
  return (
    <span className="tc-da-secim">
      <IsaretKutusu etiket="Hesaba kat" aria-label={isaretAdi} checked={secili} onChange={(o) => {
        if (o.target.checked) yaz(onerilen === null ? '' : String(onerilen)); else { taslakYaz(null); degistir(0); }
      }} />
      {secili && <Girdi etiket={adetAdi} inputMode="numeric" value={taslak ?? String(adet)} hata={hata} onChange={(o) => { yaz(o.target.value); }} />}
    </span>
  );
}

interface BolumOzellikleri { veri: DevreyeOnizlemesi; secim: DevreyeSecimi; sec: (s: DevreyeSecimi) => void; gecersizYaz: (anahtar: string, varMi: boolean) => void }

function Adetler({ veri, secim, sec, gecersizYaz }: BolumOzellikleri) {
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
        return (
          <span className="tc-gd-islem">
            <AdetSecici isaretAdi={`${op(a)}: farkı hesaba kat`} adetAdi={`OP ${String(a.opNo)} adet`} onerilen={a.fark} enCok={a.fark}
              adet={secim.farklar === null ? a.secilen : secim.farklar.get(a.isEmriId) ?? 0}
              degistir={(n) => { sec(farkiDegistir(secim, veri.adimlar, a.isEmriId, n)); }} gecersizYaz={gecersizYaz} />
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

function Hammadde({ veri, secim, sec, gecersizYaz, cevap, cevapla }: BolumOzellikleri & { cevap: DevreyeHammadde | null; cevapla: (h: DevreyeHammadde) => void }) {
  const sutunlar: readonly Sutun<DevreyeGirdisi>[] = [
    { anahtar: 'malzeme', baslik: 'Adım ve malzeme', sabit: 'sol', kartTamSatir: true, hucre: (g) => `OP ${String(g.opNo)} ${malzemeMetni(g)}`.trim() },
    {
      anahtar: 'adet', baslik: 'Üretilmiş adet', kartTamSatir: true, csv: (g) => String(g.adet),
      hucre: (g) => (g.engel !== null ? sayiMetni(g.onerilen) : (
        <AdetSecici isaretAdi={`OP ${String(g.opNo)} ${malzemeMetni(g)}: hesaba kat`} adetAdi={`OP ${String(g.opNo)} hammadde adedi`} onerilen={g.onerilen} enCok={null} adet={secim.girdiler.get(girdiAnahtari(g))?.adet ?? g.adet}
          degistir={(n) => { sec(girdiyiDegistir(secim, girdiAnahtari(g), { adet: n, yer: secim.girdiler.get(girdiAnahtari(g))?.yer ?? null })); }} gecersizYaz={gecersizYaz} />
      )),
    },
    { anahtar: 'miktar', baslik: 'Düşülecek', hizala: 'sag', mono: true, kirilmaz: true, hucre: (g) => (g.engel === null ? miktarMetni(g.miktar, g.birim) : YOK) },
    {
      anahtar: 'kaynak', baslik: 'Nereden', kartTamSatir: true, csv: (g) => g.kaynaklar.map((k) => kaynakMetni(k, g.birim)).join('; '),
      hucre: (g) => (
        <span className="tc-gd-islem tc-da-yer">
          {g.engel === null && g.adet > 0 && g.adaylar.length > 1 && (
            <Secim etiket={`OP ${String(g.opNo)} alınacak yer`} bosSecenek="Önerilen sıra" secenekler={yerSecenekleri(g)} value={secim.girdiler.get(girdiAnahtari(g))?.yer ?? ''}
              onChange={(o) => { sec(girdiyiDegistir(secim, girdiAnahtari(g), { adet: secim.girdiler.get(girdiAnahtari(g))?.adet ?? g.adet, yer: o.target.value === '' ? null : o.target.value })); }} />
          )}
          <Notlar notlar={g.kaynaklar.map((k) => kaynakMetni(k, g.birim))} />
        </span>
      ),
    },
    {
      anahtar: 'not', baslik: 'Son sayım ve not', kartTamSatir: true, csv: (g) => [...sayimNotlari(g), ...girdiNotlari(g)].join('; '),
      hucre: (g) => <Notlar notlar={[...sayimNotlari(g), ...girdiNotlari(g)]} />,
    },
  ];
  const secenekler: readonly [DevreyeHammadde, string][] = [
    ['dus', 'Hammadde CORE stoğunda hâlâ duruyor, düş.'], ['dusme', 'Depo sayımı sonradan yapıldı, zaten eksik; düşme.'],
  ];
  return (
    <Kart baslik="Hammadde">
      <Tablo etiket="Düşülecek hammadde" sutunlar={sutunlar} satirlar={veri.girdiler} satirAnahtari={girdiAnahtari} bosMesaj="Düşülecek hammadde yok." />
      {yazilacakGirdiler(veri).length > 0 && (
        <fieldset className="tc-da-soru">
          <legend>Bu hammadde CORE stoğundan düşülsün mü?</legend>
          {secenekler.map(([deger, metin]) => (
            <label key={deger}><input type="radio" name="devreye-hammadde" checked={cevap === deger} onChange={() => { cevapla(deger); }} /> <span>{metin}</span></label>
          ))}
        </fieldset>
      )}
    </Kart>
  );
}

const parcaMetni = (a: DevreyeAraParca): string => a.statuAd ?? `${malzemeMetni(a)} OP ${String(a.oncekiOpNo)} çıktısı`.trim();

function AraParca({ veri, secim, sec, gecersizYaz }: BolumOzellikleri) {
  const sutunlar: readonly Sutun<DevreyeAraParca>[] = [
    {
      anahtar: 'adim', baslik: 'Adımın önündeki parça', sabit: 'sol', kartTamSatir: true, csv: (a) => `OP ${String(a.opNo)} ${a.adimAd}: ${parcaMetni(a)}`,
      hucre: (a) => <span className="tc-gd-islem"><span>{`OP ${String(a.opNo)} ${a.adimAd}`}</span><span className="tc-sm-not">{parcaMetni(a)}</span></span>,
    },
    { anahtar: 'var', baslik: 'Stokta', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.var) },
    { anahtar: 'olmali', baslik: 'Olması gereken', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.olmali) },
    {
      anahtar: 'secim', baslik: 'Seçim', kartTamSatir: true, csv: (a) => String(a.adet ?? ''),
      hucre: (a) => (a.engel !== null ? YOK : (
        <AdetSecici isaretAdi={`OP ${String(a.opNo)} önü, OP ${String(a.oncekiOpNo)} çıktısı: hesaba kat`} adetAdi={`OP ${String(a.opNo)} ara parça adedi`} onerilen={a.onerilen} enCok={a.onerilen} adet={secim.onler.get(onAnahtari(a)) ?? a.adet ?? 0}
          degistir={(n) => { sec(oniDegistir(secim, onAnahtari(a), n)); }} gecersizYaz={gecersizYaz} />
      )),
    },
    {
      anahtar: 'islem', baslik: 'Yapılacak', kartTamSatir: true, csv: (a) => [onIslemi(a), ...onNotlari(a)].filter((m) => m !== null).join('; '),
      hucre: (a) => <Notlar notlar={[onIslemi(a), ...onNotlari(a)].filter((m) => m !== null)} />,
    },
  ];
  return (
    <Kart baslik="Ara parça">
      <Tablo etiket="Adımların önündeki parça" sutunlar={sutunlar} satirlar={veri.araParcalar} satirAnahtari={(a) => `${onAnahtari(a)}:${String(a.malzemeId)}`} bosMesaj="Adımların önündeki parça stokla uyuşuyor." />
    </Kart>
  );
}

// Yazdıktan sonra emrin bekleyen SmartES sayımları denenir; sonucu ekranda kalır.
function SayimSonucu({ sonuc, hata, yukleniyor, dene }: { sonuc: DevreyeSayimCevabi | undefined; hata: unknown; yukleniyor: boolean; dene: () => void }) {
  if (yukleniyor) return <Bant ton="bilgi" rol="status">Devreye alındı. Bekleyen SmartES sayımları deneniyor.</Bant>;
  if (sonuc === undefined && hata === null) return null;
  return (
    <Bant ton={sonuc !== undefined && sonuc.bekleyen === 0 ? 'tamam' : 'uyari'} rol="status">
      <span className="tc-gd-islem">
        <span>{sonuc === undefined ? `Devreye alındı; bekleyen sayımlar denenemedi: ${hataIletisi(hata, 'sunucuya ulaşılamadı')}` : `Devreye alındı. ${sayimSonucu(sonuc)}`}</span>
        {sonuc?.nedenler.map((n) => <span key={n.neden}>{`${sayiMetni(n.sayi)} kayıt: ${n.neden}`}</span>)}
        {(sonuc === undefined || sonuc.bekleyen > 0) && <Dugme simge="rotate" onClick={dene}>Yeniden dene</Dugme>}
      </span>
    </Bant>
  );
}

// 4760: emrin devreye alınması. Seçim değişince sunucu öneriyi yeniden hesaplar; hiçbir şey onaydan önce yazılmaz.
export function DevreyeAlmaEmri() {
  const emirId = Number(useParams().uretimEmriId);
  const yonlendir = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [secim, secimYaz] = useState<DevreyeSecimi>(BOS_SECIM);
  const [sorgu, sorguYaz] = useState('');
  const [gecersizler, gecersizlerYaz] = useState<ReadonlySet<string>>(new Set());
  const [hammadde, hammaddeYaz] = useState<DevreyeHammadde | null>(null);
  const [onayda, onaydaYaz] = useState(false);
  const [gerekce, gerekceYaz] = useState('');
  const [gerekceHatasi, gerekceHatasiYaz] = useState<string | undefined>(undefined);
  // Seçim sıfırlanınca yarım kalmış yazı da silinir.
  const [tur, turYaz] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => { sorguYaz(secimSorgusu(secim)); }, HESAP_ARALIGI_MS);
    return () => { clearTimeout(t); };
  }, [secim]);
  const veri = useQuery({
    queryKey: anahtarlar.devreyeOnizlemesi(emirId, sorgu), placeholderData: keepPreviousData,
    queryFn: () => api.get<DevreyeOnizlemesi>(`/smartes/devreye-alma/${String(emirId)}${sorgu}`),
  });
  const d = veri.data;
  const sifirla = () => { secimYaz(BOS_SECIM); sorguYaz(''); hammaddeYaz(null); turYaz((n) => n + 1); };
  const dene = useKorumaliKomut<undefined, DevreyeSayimCevabi>({
    gonder: (_, x) => api.post<DevreyeSayimCevabi>(`/smartes/devreye-alma/${String(emirId)}/sayimlari-dene`, {}, x),
    onSettled: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
  });
  const yaz = useKorumaliKomut<DevreyeOnizlemesi, { id: number }>({
    gonder: (o, x) => api.post<{ id: number }>(`/smartes/devreye-alma/${String(emirId)}/yaz`, yazGovdesi(o, secim, hammadde, gerekce.trim()), x),
    onSuccess: () => { onaydaYaz(false); gerekceYaz(''); sifirla(); dene.mutate(undefined); icerikBasinaKaydir(); },
    onError: (x) => { onaydaYaz(false); bildir('hata', hataIletisi(x, 'Yazılamadı')); sifirla(); void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
  });
  const gecersizYaz = useCallback((ad: string, varMi: boolean) => {
    gecersizlerYaz((l) => { if (l.has(ad) === varMi) return l; const y = new Set(l); if (varMi) y.add(ad); else y.delete(ad); return y; });
  }, []);
  const hesaplaniyor = veri.isFetching || sorgu !== secimSorgusu(secim);
  const engel = d === undefined ? null : gecersizler.size > 0 ? 'Hatalı adedi düzeltin.' : yazmaEngeli(d, hammadde);
  const onayla = () => {
    if (d === undefined) return;
    if (gerekce.trim() === '') { gerekceHatasiYaz('Gerekçe yazın.'); return; }
    yaz.mutate(d);
  };
  const geri = { etiket: 'Devreye alma', yap: () => { void yonlendir('/smartes/devreye-alma'); } };
  const bolum = d === undefined ? null : { veri: d, secim, sec: secimYaz, gecersizYaz };
  return (
    <div className="tc-smartes" aria-busy={veri.isFetching}>
      <SayfaBasligi baslik={d === undefined ? 'Devreye alma' : d.emirNo} geri={geri} />
      <SayimSonucu sonuc={dene.data} hata={dene.error} yukleniyor={dene.isPending} dene={() => { dene.mutate(undefined); }} />
      {veri.isPending && <DurumKutusu durum="yukleniyor" />}
      {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Önizleme okunamadı')} yenile={() => { sifirla(); void veri.refetch(); }} />}
      {d !== undefined && bolum !== null && !veri.isError && (
        <>
          <Bant ton="bilgi" rol="note">
            {yaz.isSuccess ? 'Aşağıdaki, yazdıktan sonra kalanın önizlemesidir. Kalan satırlar yeniden onaylamadan yazılmaz.' : 'Bu bir önizlemedir. Onaylamadan adetlere ve stoğa hiçbir şey yazılmaz.'}
          </Bant>
          {d.engel !== null && <Bant ton="uyari" rol="note">{d.engel}</Bant>}
          <Kart>
            <BilgiListesi satirlar={[
              ['Üretim emri', <Link key="emir" className="tc-sg-baglanti mono" to={`/uretim-emirleri/${String(d.uretimEmriId)}`}>{d.emirNo}</Link>],
              ['SmartES no', d.smartesNo], ['Ürün', malzemeMetni({ kod: d.urunKod, ad: d.urunAd }) || null], ['Emir adedi', sayiMetni(d.adet)],
            ]} />
          </Kart>
          <Adetler key={`adet:${String(tur)}`} {...bolum} />
          {d.engel === null && (
            <>
              <Hammadde key={`girdi:${String(tur)}`} {...bolum} cevap={hammadde} cevapla={hammaddeYaz} />
              <AraParca key={`on:${String(tur)}`} {...bolum} />
              <Kart baslik="Bitmiş parça">
                <p className="tc-smartes-aciklama">
                  {d.bitmis === null ? 'Stoğa yansımamış bitmiş parça yok.' : `OP ${String(d.bitmis.opNo)} ${d.bitmis.adimAd} adımından ${sayiMetni(d.bitmis.adet)} parça bitmiş, stoğa yansımamış. Bu ekrandan henüz yazılmaz.`}
                </p>
              </Kart>
            </>
          )}
          <div className="tc-da-yaz">
            <Dugme tur="birincil" simge="check" disabled={engel !== null || hesaplaniyor} onClick={() => { gerekceHatasiYaz(undefined); onaydaYaz(true); }}>Onayla ve yaz</Dugme>
            {engel !== null && <span className="tc-sm-not">{engel}</span>}
          </div>
          <OnayPenceresi acik={onayda} baslik={`${d.emirNo} devreye alınsın mı?`} onayMetni="Yaz" yukleniyor={yaz.isPending} onayla={onayla} vazgec={() => { onaydaYaz(false); }}>
            <div className="tc-smartes">
              <ul className="tc-da-ozet">{yazmaOzeti(d, hammadde).map((m) => <li key={m}>{m}</li>)}</ul>
              <p>Hareketler bugünün tarihiyle yazılır. SmartES’e ve Logo’ya hiçbir şey gitmez.</p>
              <CokSatir etiket="Gerekçe" required maxLength={GEREKCE_AZAMI} value={gerekce} hata={gerekceHatasi} onChange={(o) => { gerekceYaz(o.target.value); gerekceHatasiYaz(undefined); }} />
            </div>
          </OnayPenceresi>
        </>
      )}
    </div>
  );
}
