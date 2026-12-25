import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DevreyeAdimi, DevreyeAraParca, DevreyeBitmisKarari, DevreyeBitmisParca, DevreyeGirdisi, DevreyeHammadde, DevreyeOnizlemesi, DevreyeSayimCevabi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import type { KonumlarCevabi } from '#paylasilan/sozlesme/stok.ts';
import { AramaliSecim, Bant, BilgiListesi, CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, OnayPenceresi, SayfaBasligi, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { icerikBasinaKaydir } from '../../ortak/arayuz/icerik-basi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import {
  bitmisNotlari, bitmisYerleri, type BitmisSecimi, BOS_SECIM, CEVAPSIZ, type DevreyeCevaplari, type DevreyeSecimi, farkiDegistir, gecerliAdet, girdiAnahtari, girdiNotlari, girdiyiDegistir, istekCevaplari, kaynakMetni, malzemeMetni, miktarMetni, onAnahtari, oniDegistir, onIslemi, onNotlari,
  sayimNotlari, sayimSonucu, secilebilir, secimSorgusu, yazGovdesi, yazilacakBitmis, yazilacakGirdiler, yazmaEngeli, yazmaOzeti, yerSecenekleri,
} from './devreye-alma.ts';
import { IstekBandi, IstekIslemleri, RetBandi } from './DevreyeIstegi.tsx';
import { YOK, sayiMetni } from './gosterim.ts';
import './smartes.css';

const HESAP_ARALIGI_MS = 400;
const GEREKCE_AZAMI = 200;
const KONUM_SAYFASI = 200;
// Onay bekleyen istekte ekran canlı sayımla tazelenir: onaylayan güncel sayıyı görür ve onu onaylar.
const ISTEK_YENILEME_MS = 15_000;
const op = (x: { opNo: number; ad: string }): string => `OP ${String(x.opNo)} ${x.ad}`;

function Notlar({ notlar }: { notlar: readonly string[] }) {
  return notlar.length === 0 ? YOK : <span className="tc-gd-islem tc-da-not">{notlar.map((n) => <span key={n} className="tc-sm-not tc-sg-onarim-not">{n}</span>)}</span>;
}

// Satırın seçimi ve adedi. onerilen null: adedi kişi yazar. enCok null: üst sınır yok. Geçersiz yazı yalnız burada durur; sunucuya
// gitmez, yazmayı da durdurur. salt: onay bekleyen istekte seçim değişmez, yalnız adet görünür.
interface SeciciOzellikleri { salt: boolean; isaretAdi: string; adetAdi: string; onerilen: number | null; enCok: number | null; adet: number; degistir: (adet: number) => void; gecersizYaz: (ad: string, varMi: boolean) => void }
function AdetSecici({ salt, isaretAdi, adetAdi, onerilen, enCok, adet, degistir, gecersizYaz }: SeciciOzellikleri) {
  const [taslak, taslakYaz] = useState<string | null>(null);
  const secili = taslak !== null || adet > 0;
  const gecersiz = taslak !== null;
  useEffect(() => {
    gecersizYaz(isaretAdi, gecersiz);
    return () => { gecersizYaz(isaretAdi, false); };
  }, [gecersizYaz, isaretAdi, gecersiz]);
  if (salt) return adet > 0 ? sayiMetni(adet) : <span className="tc-sm-not">Hesaba katılmadı</span>;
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

interface BolumOzellikleri { salt: boolean; veri: DevreyeOnizlemesi; secim: DevreyeSecimi; sec: (s: DevreyeSecimi) => void; gecersizYaz: (anahtar: string, varMi: boolean) => void }

// Önerisi olmayan soru: kişi seçmeden yazma açılmaz.
function Soru<T extends string>({ salt, ad, metin, secenekler, cevap, cevapla }: { salt: boolean; ad: string; metin: string; secenekler: readonly (readonly [T, string])[]; cevap: T | null; cevapla: (deger: T) => void }) {
  if (salt) return <div className="tc-da-soru"><strong>{metin}</strong><span>{secenekler.find(([deger]) => deger === cevap)?.[1] ?? YOK}</span></div>;
  return (
    <fieldset className="tc-da-soru">
      <legend>{metin}</legend>
      {secenekler.map(([deger, baslik]) => (
        <label key={deger}><input type="radio" name={ad} checked={cevap === deger} onChange={() => { cevapla(deger); }} /> <span>{baslik}</span></label>
      ))}
    </fieldset>
  );
}
const HAMMADDE_SECENEKLERI: readonly (readonly [DevreyeHammadde, string])[] = [
  ['dus', 'Hammadde CORE stoğunda hâlâ duruyor, düş.'], ['dusme', 'Depo sayımı sonradan yapıldı, zaten eksik; düşme.'],
];
const BITMIS_SECENEKLERI: readonly (readonly [DevreyeBitmisKarari, string])[] = [
  ['gir', 'Bu parçalar CORE stoğunda yok, depoya gir.'], ['girme', 'Zaten kayıtlı ya da sevk edildi; girme.'],
];

function Adetler({ salt, veri, secim, sec, gecersizYaz }: BolumOzellikleri) {
  const sutunlar: readonly Sutun<DevreyeAdimi>[] = [
    { anahtar: 'adim', baslik: 'Adım', sabit: 'sol', hucre: op },
    { anahtar: 'smartes', baslik: 'SmartES', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.smartes) },
    { anahtar: 'core', baslik: 'CORE', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.core) },
    { anahtar: 'bekleyen', baslik: 'Yazılmayı bekleyen', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.bekleyen) },
    { anahtar: 'fark', baslik: 'Fark', hizala: 'sag', mono: true, hucre: (a) => sayiMetni(a.fark) },
    {
      anahtar: 'secim', baslik: 'Seçim', kartTamSatir: true, csv: (a) => a.engel ?? String(a.secilen),
      hucre: (a) => {
        const reddedilen = [
          ...(a.reddedilen > 0 ? [`${sayiMetni(a.reddedilen)} adet daha önce CORE’da reddedilmiş; farkın içindedir.`] : []),
          ...(a.terminalde === 0 ? [] : [`${sayiMetni(a.terminalde)} adet terminalde sayıldı diye yazılmadı; farkın içinde değildir.`]),
        ];
        if (!secilebilir(a)) return <Notlar notlar={[...(a.engel === null ? [] : [a.engel]), ...reddedilen]} />;
        return (
          <span className="tc-gd-islem">
            <AdetSecici salt={salt} isaretAdi={`${op(a)}: farkı hesaba kat`} adetAdi={`OP ${String(a.opNo)} adet`} onerilen={a.fark} enCok={a.fark}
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
      <Tablo etiket="Adım adetleri" sabitSira sutunlar={sutunlar} satirlar={veri.adimlar} satirAnahtari={(a) => a.isEmriId} />
    </Kart>
  );
}

function Hammadde({ salt, veri, secim, sec, gecersizYaz, cevap, cevapla }: BolumOzellikleri & { cevap: DevreyeHammadde | null; cevapla: (h: DevreyeHammadde) => void }) {
  const sutunlar: readonly Sutun<DevreyeGirdisi>[] = [
    { anahtar: 'malzeme', baslik: 'Adım ve malzeme', sabit: 'sol', kartTamSatir: true, hucre: (g) => `OP ${String(g.opNo)} ${malzemeMetni(g)}`.trim() },
    {
      anahtar: 'adet', baslik: 'Üretilmiş adet', kartTamSatir: true, csv: (g) => String(g.adet),
      hucre: (g) => (g.engel !== null ? sayiMetni(g.onerilen) : (
        <AdetSecici salt={salt} isaretAdi={`OP ${String(g.opNo)} ${malzemeMetni(g)}: hesaba kat`} adetAdi={`OP ${String(g.opNo)} hammadde adedi`} onerilen={g.onerilen} enCok={null} adet={secim.girdiler.get(girdiAnahtari(g))?.adet ?? g.adet}
          degistir={(n) => { sec(girdiyiDegistir(secim, girdiAnahtari(g), { adet: n, yer: secim.girdiler.get(girdiAnahtari(g))?.yer ?? null })); }} gecersizYaz={gecersizYaz} />
      )),
    },
    { anahtar: 'miktar', baslik: 'Düşülecek', hizala: 'sag', mono: true, kirilmaz: true, hucre: (g) => (g.engel === null ? miktarMetni(g.miktar, g.birim) : YOK) },
    {
      anahtar: 'kaynak', baslik: 'Nereden', kartTamSatir: true, csv: (g) => g.kaynaklar.map((k) => kaynakMetni(k, g.birim)).join('; '),
      hucre: (g) => (
        <span className="tc-gd-islem tc-da-yer">
          {!salt && g.engel === null && g.adet > 0 && g.adaylar.length > 1 && (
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
  return (
    <Kart baslik="Hammadde">
      <Tablo etiket="Düşülecek hammadde" sutunlar={sutunlar} satirlar={veri.girdiler} satirAnahtari={girdiAnahtari} bosMesaj="Düşülecek hammadde yok." />
      {yazilacakGirdiler(veri).length > 0 && <Soru salt={salt} ad="devreye-hammadde" metin="Bu hammadde CORE stoğundan düşülsün mü?" secenekler={HAMMADDE_SECENEKLERI} cevap={cevap} cevapla={cevapla} />}
    </Kart>
  );
}

const parcaMetni = (a: DevreyeAraParca): string => a.statuAd ?? `${malzemeMetni(a)} OP ${String(a.oncekiOpNo)} çıktısı`.trim();

function AraParca({ salt, veri, secim, sec, gecersizYaz }: BolumOzellikleri) {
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
        <AdetSecici salt={salt} isaretAdi={`OP ${String(a.opNo)} önü, OP ${String(a.oncekiOpNo)} çıktısı: hesaba kat`} adetAdi={`OP ${String(a.opNo)} ara parça adedi`} onerilen={a.onerilen} enCok={a.onerilen} adet={secim.onler.get(onAnahtari(a)) ?? a.adet ?? 0}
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

// Bitmiş parçanın gireceği yer. bos: seçilmezse gireceği yer; son adımın istasyonu bilinmiyorsa yoktur, kişi seçer.
function YerSecici({ konum, bos, sec }: { konum: BitmisSecimi['konum']; bos: string | undefined; sec: (k: BitmisSecimi['konum']) => void }) {
  const [ara, araYaz] = useState('');
  const aranan = ara.trim();
  const konumlar = useQuery({
    queryKey: anahtarlar.devreyeKonumlari(aranan), placeholderData: keepPreviousData,
    queryFn: () => api.get<KonumlarCevabi>(`/stok/konumlar?sayfaBoyu=${String(KONUM_SAYFASI)}&metin=${encodeURIComponent(aranan)}`),
  });
  const secenekler = bitmisYerleri(konumlar.data?.satirlar ?? [], konum);
  return (
    <div className="tc-alan">
      <span className="tc-alan-etiket" aria-hidden="true">Gireceği yer</span>
      <AramaliSecim etiket="Gireceği yer" secenekler={secenekler} deger={konum === null ? '' : String(konum.id)} bos={bos} yerTutucu="Yer seçin"
        araDegisti={araYaz} ek={konumlar.isError ? hataIletisi(konumlar.error, 'Konumlar okunamadı') : undefined}
        sec={(v) => { const x = secenekler.find((k) => k.deger === v); sec(x === undefined ? null : { id: Number(x.deger), etiket: x.baslik }); }} />
    </div>
  );
}

function BitmisParca({ salt, b, veri, secim, sec, gecersizYaz, cevap, cevapla }: BolumOzellikleri & { b: DevreyeBitmisParca; cevap: DevreyeBitmisKarari | null; cevapla: (k: DevreyeBitmisKarari) => void }) {
  const konum = secim.bitmis?.konum ?? null;
  const adet = secim.bitmis?.adet ?? b.adet;
  // Yeri bulunamayan parçanın engeli konum seçilince kalkar.
  const bos = konum !== null ? 'Son adımın istasyonu' : b.konum === null ? undefined : `${b.konum} (önerilen)`;
  const yerSecilir = b.engel === null ? adet > 0 && cevap === 'gir' : b.konum === null;
  return (
    <Kart baslik="Bitmiş parça">
      <div className="tc-smartes">
        <p className="tc-smartes-aciklama">{`OP ${String(b.opNo)} ${b.adimAd} adımından ${sayiMetni(b.onerilen)} parça bitmiş, stoğa yansımamış: ${malzemeMetni(b)}.`}</p>
        {bitmisNotlari(b).map((n) => <span key={n} className="tc-sm-not">{n}</span>)}
        {salt && b.engel === null && <span>{`Hesaba katılan: ${sayiMetni(b.adet)} parça`}</span>}
        {!salt && b.engel === null && (
          <AdetSecici salt={false} isaretAdi="Bitmiş parça: hesaba kat" adetAdi="Bitmiş parça adedi" onerilen={b.onerilen} enCok={b.onerilen} adet={adet}
            degistir={(n) => { sec({ ...secim, bitmis: { adet: n, konum } }); }} gecersizYaz={gecersizYaz} />
        )}
        {yazilacakBitmis(veri) !== null && <Soru salt={salt} ad="devreye-bitmis" metin="Bu parçalar depoya girsin mi?" secenekler={BITMIS_SECENEKLERI} cevap={cevap} cevapla={cevapla} />}
        {salt && b.engel === null && cevap === 'gir' && <span>{`Gireceği yer: ${b.konum ?? YOK}`}</span>}
        {!salt && yerSecilir && <YerSecici konum={konum} bos={bos} sec={(k) => { sec({ ...secim, bitmis: { adet, konum: k } }); }} />}
      </div>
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
  const [cevap, cevapYaz] = useState<DevreyeCevaplari>(CEVAPSIZ);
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
    refetchInterval: (q) => (q.state.data?.istek == null ? false : ISTEK_YENILEME_MS),
  });
  const d = veri.data;
  const sifirla = () => { secimYaz(BOS_SECIM); sorguYaz(''); cevapYaz(CEVAPSIZ); turYaz((n) => n + 1); };
  const dene = useKorumaliKomut<undefined, DevreyeSayimCevabi>({
    gonder: (_, x) => api.post<DevreyeSayimCevabi>(`/smartes/devreye-alma/${String(emirId)}/sayimlari-dene`, {}, x),
    onSettled: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
  });
  const [bitti, bittiYaz] = useState(false);
  const yazildi = () => { bittiYaz(true); sifirla(); dene.mutate(undefined); icerikBasinaKaydir(); };
  const gonder = useKorumaliKomut<DevreyeOnizlemesi, { id: number }>({
    gonder: (o, x) => api.post<{ id: number }>(`/smartes/devreye-alma/${String(emirId)}/onaya-gonder`, yazGovdesi(o, secim, cevap, gerekce.trim()), x),
    onSuccess: () => { onaydaYaz(false); gerekceYaz(''); sifirla(); bildir('tamam', 'Onaya gönderildi.'); void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); icerikBasinaKaydir(); },
    onError: (x) => { onaydaYaz(false); bildir('hata', hataIletisi(x, 'Onaya gönderilemedi')); sifirla(); void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
  });
  const yaz = useKorumaliKomut<DevreyeOnizlemesi, { id: number }>({
    gonder: (o, x) => api.post<{ id: number }>(`/smartes/devreye-alma/${String(emirId)}/yaz`, yazGovdesi(o, secim, cevap, gerekce.trim()), x),
    onSuccess: () => { onaydaYaz(false); gerekceYaz(''); yazildi(); },
    onError: (x) => { onaydaYaz(false); bildir('hata', hataIletisi(x, 'Yazılamadı')); sifirla(); void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
  });
  const gecersizYaz = useCallback((ad: string, varMi: boolean) => {
    gecersizlerYaz((l) => { if (l.has(ad) === varMi) return l; const y = new Set(l); if (varMi) y.add(ad); else y.delete(ad); return y; });
  }, []);
  const hesaplaniyor = veri.isFetching || sorgu !== secimSorgusu(secim);
  const engel = d === undefined ? null : gecersizler.size > 0 ? 'Hatalı adedi düzeltin.' : yazmaEngeli(d, cevap);
  const onayla = () => {
    if (d === undefined) return;
    if (gerekce.trim() === '') { gerekceHatasiYaz('Gerekçe yazın.'); return; }
    (d.ikinciOnay ? gonder : yaz).mutate(d);
  };
  const geri = { etiket: 'Devreye alma', yap: () => { void yonlendir('/smartes/devreye-alma'); } };
  const istek = d?.istek ?? null;
  const bolum = d === undefined ? null : { salt: istek !== null, veri: d, secim: istek === null ? secim : BOS_SECIM, sec: secimYaz, gecersizYaz };
  const gorunenCevap = istek === null ? cevap : istekCevaplari(istek);
  return (
    <div className="tc-smartes" aria-busy={veri.isFetching}>
      <SayfaBasligi baslik={d === undefined ? 'Devreye alma' : d.emirNo} geri={geri} />
      <SayimSonucu sonuc={dene.data} hata={dene.error} yukleniyor={dene.isPending} dene={() => { dene.mutate(undefined); }} />
      {veri.isPending && <DurumKutusu durum="yukleniyor" />}
      {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Önizleme okunamadı')} yenile={() => { sifirla(); void veri.refetch(); }} />}
      {d !== undefined && bolum !== null && !veri.isError && (
        <>
          {istek !== null ? <IstekBandi istek={istek} /> : <Bant ton="bilgi" rol="note">
            {bitti ? 'Aşağıdaki, yazdıktan sonra kalanın önizlemesidir. Kalan satırlar yeniden onaylamadan yazılmaz.' : 'Bu bir önizlemedir. Onaylamadan adetlere ve stoğa hiçbir şey yazılmaz.'}
          </Bant>}
          {d.sonRet !== null && <RetBandi ret={d.sonRet} />}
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
              <Hammadde key={`girdi:${String(tur)}`} {...bolum} cevap={gorunenCevap.hammadde} cevapla={(h) => { cevapYaz((c) => ({ ...c, hammadde: h })); }} />
              <AraParca key={`on:${String(tur)}`} {...bolum} />
              {d.bitmis === null ? <Kart baslik="Bitmiş parça"><p className="tc-smartes-aciklama">Stoğa yansımamış bitmiş parça yok.</p></Kart>
                : <BitmisParca key={`bitmis:${String(tur)}`} {...bolum} b={d.bitmis} cevap={gorunenCevap.bitmis} cevapla={(k) => { cevapYaz((c) => ({ ...c, bitmis: k })); }} />}
            </>
          )}
          {istek !== null ? <IstekIslemleri key={istek.id} d={{ ...d, istek }} hesaplaniyor={veri.isFetching} yazildi={yazildi} /> : <div className="tc-da-yaz">
            <Dugme tur="birincil" simge="check" disabled={engel !== null || hesaplaniyor} onClick={() => { gerekceHatasiYaz(undefined); onaydaYaz(true); }}>{d.ikinciOnay ? 'Onaya gönder' : 'Onayla ve yaz'}</Dugme>
            {engel !== null && <span className="tc-sm-not">{engel}</span>}
          </div>}
          <OnayPenceresi acik={onayda && istek === null} baslik={d.ikinciOnay ? `${d.emirNo} onaya gönderilsin mi?` : `${d.emirNo} devreye alınsın mı?`} onayMetni={d.ikinciOnay ? 'Onaya gönder' : 'Yaz'} yukleniyor={yaz.isPending || gonder.isPending} onayla={onayla} vazgec={() => { onaydaYaz(false); }}>
            <div className="tc-smartes">
              <ul className="tc-da-ozet">{yazmaOzeti(d, cevap).map((m) => <li key={m}>{m}</li>)}</ul>
              <p>{`${d.ikinciOnay ? 'Şimdi hiçbir şey yazılmaz; başka bir yönetici onaylayınca o günün tarihiyle yazılır.' : 'Hareketler bugünün tarihiyle yazılır.'} SmartES’e ve Logo’ya hiçbir şey gitmez.`}</p>
              <CokSatir etiket="Gerekçe" required maxLength={GEREKCE_AZAMI} value={gerekce} hata={gerekceHatasi} onChange={(o) => { gerekceYaz(o.target.value); gerekceHatasiYaz(undefined); }} />
            </div>
          </OnayPenceresi>
        </>
      )}
    </div>
  );
}
