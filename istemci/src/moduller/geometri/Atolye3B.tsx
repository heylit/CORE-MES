import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import type {
  GeometriAnalizCevabi, GeometriDurumu, GeometriGuncelRevizyonCevabi, GeometriHamCevabi, GeometriModelListeCevabi, GeometriModelSatiri, GeometriOzellik,
  GeometriOzellikCevabi, HamStokOnerisi,
} from '#paylasilan/sozlesme/geometri.ts';
import { DurumKutusu, Dugme, Girdi, Kart, Rozet, SayfaBasligi, Sayfalama, Secim, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi, OTURUM_BITTI } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { useYetki, Yetkili } from '../../ortak/veri/yetki.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { KucukResimKutusu, useKucukResimler } from '../belge-merkezi/disari.ts';
import { yerlesikKaliteYogunlugu } from '../malzemeler/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { CALISMALAR, calismaOku, calismaYolu, KOK, type CalismaAdi } from './calismalar.ts';
import { MalzemeSecimi } from './MalzemeSecimi.tsx';
import { useHamSecimi } from './ham-secimi.ts';
import {
  agirlikKg, analizKatilari, donelMetni, formNedeni, hamKatisi, agirlikMetni, LEVHA_NOTU, talasYuzdesi, bagliMetni, buyukSayi, cepMetni, cepTuruMu, delikMetni, delikOzeti, desenMetni, DURUM_ADI, DURUM_TONU, DURUMLAR, FORM_ADI, FORM_NEDENI_ADI, grupSatirlari, kutuMetni, LD_UYARI, pahMetni, radyusMetni, stokOlcuMetni, suruyorMu, TANIMA_NOTU,
  uzunluk, yogunlukBicimi, yogunlukOku, type GrupSatiri, type Yon3,
} from './gorunum.ts';
import type { Onizleme, ParcaKutusu, ResimAl, Vurgu, YuzDurumu } from './Goruntu3B.tsx';
import { ModelEkle, TaslakModel, useModelYetkisi } from './ModelEkle.tsx';
import { MontajKarti } from './MontajKarti.tsx';
import { SureKarti } from './SureKarti.tsx';
import { YuzeyKarti, type YuzeySahnesi } from './YuzeyKarti.tsx';
import './geometri.css';

const Goruntu3B = lazy(() => import('./Goruntu3B.tsx'));
const YENILEME_MS = 5000;

async function ikiliOku(yol: string, sinyal?: AbortSignal): Promise<Uint8Array> {
  const c = await fetch(`/api${yol}`, { credentials: 'include', ...(sinyal ? { signal: sinyal } : {}) });
  if (!c.ok) {
    if (c.status === 401) window.dispatchEvent(new CustomEvent(OTURUM_BITTI));
    throw new ApiHatasi(c.status, null);
  }
  return new Uint8Array(await c.arrayBuffer());
}

const yetkiyse = (hata: unknown, ekran: string): string =>
  hata instanceof ApiHatasi && hata.durum === 403 ? '3D Atölyesi için yetkiniz yok.' : hataIletisi(hata, ekran);

function ModelListesi({ bastan, secili, sec, bulundu }: { bastan: number; secili: number | null; sec: (s: GeometriModelSatiri) => void; bulundu: (s: GeometriModelSatiri, yayinlayanlar: readonly string[] | undefined) => void }) {
  const [sayfa, sayfaYaz] = useState(1);
  const [ara, araYaz] = useAdresAramasi();
  const [durum, durumYaz] = useState('');
  // Liste yeniden kurularak sıfırlanamaz: arama adreste durur, yeni kurulan liste onu geri okur.
  const [acilis, acilisYaz] = useState(bastan);
  if (acilis !== bastan) { acilisYaz(bastan); araYaz(''); durumYaz(''); sayfaYaz(1); }
  const sorgu = useQuery({
    queryKey: anahtarlar.modeller(sayfa, ara, durum),
    queryFn: () => {
      const q = new URLSearchParams({ sayfa: String(sayfa) });
      if (ara.trim()) q.set('ara', ara.trim());
      if (durum) q.set('durum', durum);
      return api.get<GeometriModelListeCevabi>(`/geometri/modeller?${q.toString()}`);
    },
    placeholderData: keepPreviousData,
    refetchInterval: (s) => (s.state.data?.satirlar.some((x) => suruyorMu(x.durum)) ? YENILEME_MS : false),
  });
  // Listedeki önizleme karesi (2396): malzemenin küçük resmi, sayfa için tek istekle; resmi olmayan satırda yer tutucu ikon
  // (kare yokken revizyon başına istek atılıp 404 alınmaz).
  const kareler = useKucukResimler('malzemeler', sorgu.data?.satirlar.map((s) => s.malzemeNo) ?? []);
  // Adresten ya da saklanan seçimden açılan model tıklanmadan seçilir; satırı listede görünürse başlığa verilir.
  const bulunan = sorgu.data?.satirlar.find((s) => s.revizyonId === secili) ?? null;
  const yayinlayanlar = sorgu.data?.yayinlayanlar;
  useEffect(() => { if (bulunan !== null) bulundu(bulunan, yayinlayanlar); }, [bulunan, yayinlayanlar, bulundu]);
  return (
    <section className="tc-g3b-liste" aria-label="Modeller">
      <div className="tc-g3b-suzgec">
        <Girdi etiket="Ara" type="search" placeholder="Malzeme kodu ya da adı" value={ara} onChange={(o) => { araYaz(o.target.value); sayfaYaz(1); }} />
        <Secim etiket="Durum" value={durum} bosSecenek="Tümü" onChange={(o) => { durumYaz(o.target.value); sayfaYaz(1); }}
          secenekler={DURUMLAR.map((d) => ({ deger: d, baslik: DURUM_ADI[d] }))} />
      </div>
      {sorgu.isPending ? <DurumKutusu durum="yukleniyor" mesaj="Modeller okunuyor" />
        : sorgu.isError ? <DurumKutusu durum="hata" mesaj={yetkiyse(sorgu.error, 'Model listesi okunamadı.')} yenile={() => { void sorgu.refetch(); }} />
          : sorgu.data.satirlar.length === 0
            ? <DurumKutusu durum="bos" mesaj={ara.trim() !== '' || durum !== ''
              ? 'Aramaya ya da süzgece uyan model yok.'
              : '3B modeli olan malzeme yok. Sağ üstteki "Model ekle" ile STEP ya da IGES yükleyin.'} />
            : (
              <>
                <ul className="tc-g3b-satirlar">
                  {sorgu.data.satirlar.map((s) => (
                    <li key={`${String(s.malzemeNo)}:${String(s.revizyonId)}`}>
                      <button type="button" className="tc-g3b-satir" aria-current={s.revizyonId === secili ? 'true' : undefined} onClick={() => sec(s)}>
                        <KucukResimKutusu resim={kareler.get(s.malzemeNo) ?? null} ad={`${s.malzemeKodu} önizleme`} />
                        <span className="tc-g3b-satir-metin">
                          <strong>{s.malzemeKodu}</strong>
                          <span>{s.malzemeAdi ?? s.belgeAdi}</span>
                          <span className="tc-g3b-soluk">{s.revKodu ? `Rev ${s.revKodu}` : 'Kodsuz revizyon'} · {s.dosyaTuru.toUpperCase()}{s.malzemeAdi === null ? '' : ` · ${s.belgeAdi}`}</span>
                        </span>
                        {s.yayinda === false ? <Rozet ton="uyari">Yayın bekliyor</Rozet> : <Rozet ton={DURUM_TONU[s.durum]}>{DURUM_ADI[s.durum]}</Rozet>}
                      </button>
                    </li>
                  ))}
                </ul>
                <Sayfalama sayfa={sorgu.data.sayfa} sayfaBoyu={sorgu.data.sayfaBoyu} toplam={sorgu.data.toplam} degistir={sayfaYaz} />
              </>
            )}
      <p className="tc-g3b-soluk">Yalnız STEP ve IGES modelleri ölçülür; STL, GLB ve GLTF yüzey ağıdır, bu listede yer almaz.</p>
    </section>
  );
}

// Yeniden hesaplatma Analiz ve Montaj kartında aynı komuttur (sürüm analiz cevabından).
function useYenidenHesapla(revizyonId: number, surum: number | null) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yeniden = useKorumaliKomut<void, GeometriAnalizCevabi>({
    gonder: (_g, d) => api.post<GeometriAnalizCevabi>(`/geometri/analizler/${String(revizyonId)}/yeniden-hesapla`, { surum }, d),
    onSuccess: (c) => {
      istemci.setQueryData(anahtarlar.analiz(revizyonId), c);
      void istemci.invalidateQueries({ queryKey: ['geometri', 'modeller'] });
      bildir('bilgi', 'Model hesap kuyruğuna alındı.');
    },
    onError: (h) => bildir('hata', yetkiyse(h, 'Yeniden hesaplatılamadı.')),
  });
  return { calistir: () => yeniden.mutate(), bekliyor: yeniden.isPending };
}

function AnalizKarti({ cevap, yeniden }: { cevap: GeometriAnalizCevabi; yeniden: { calistir: () => void; bekliyor: boolean } }) {
  const a = cevap.analiz;
  const surer = suruyorMu(cevap.durum);
  return (
    <Kart baslik="Analiz (yaklaşık)" simge="ruler" baslikEki={<Rozet ton={DURUM_TONU[cevap.durum]}>{DURUM_ADI[cevap.durum]}</Rozet>}
      sag={<Yetkili islem="geometri.hesapla"><Dugme tur="ikincil" simge="rotate" yukleniyor={yeniden.bekliyor} disabled={surer} onClick={yeniden.calistir}>Yeniden hesapla</Dugme></Yetkili>}>
      {cevap.durum === 'hata' && <p className="tc-g3b-hata">{cevap.is?.hataMetni}</p>}
      {a === null ? (
        <p className="tc-g3b-soluk">{surer ? 'Hesap sürüyor; sonuç genellikle yarım dakika içinde burada görünür.' : 'Analiz yok.'}</p>
      ) : (
        <dl className="tc-g3b-degerler">
          <div><dt>Dış kutu</dt><dd>{kutuMetni(a.kutu.x, a.kutu.y, a.kutu.z)}</dd></div>
          <div><dt>Döndürülmüş kutu</dt><dd>{kutuMetni(a.obb.a, a.obb.b, a.obb.c)}</dd></div>
          <div><dt>Kapsayan silindir</dt><dd>Ø {uzunluk(a.obb.cap)} x {uzunluk(a.obb.a)} mm</dd></div>
          <div><dt>Hacim</dt><dd>{a.hacimMm3 === null ? 'Model kapalı değil, hesaplanamadı' : buyukSayi(a.hacimMm3, 'mm³')}</dd></div>
          <div><dt>Yüzey alanı</dt><dd>{buyukSayi(a.alanMm2, 'mm²')}</dd></div>
          <div><dt>Gövde</dt><dd>{a.govdeSayisi}</dd></div>
        </dl>
      )}
    </Kart>
  );
}

// 1480: önerinin kalite yoğunluğu; sunucu bilmiyorsa (yerleşik kalite) Malzemeler'in tablosundan, aile ve kalite koduyla.
function useKaliteYogunluklari(oneriler: readonly HamStokOnerisi[]): (o: HamStokOnerisi) => number | null {
  const anahtar = (o: HamStokOnerisi) => `${o.aile ?? ''}|${o.kaliteKodu ?? ''}`;
  const aranan = [...new Set(oneriler.filter((o) => o.yogunluk === null && o.aile !== null && o.kaliteKodu !== null).map(anahtar))].sort();
  const tablo = useQuery({
    queryKey: anahtarlar.yogunluk(aranan),
    queryFn: async () => new Map(await Promise.all(aranan.map(async (k) => {
      const [aile = '', kod = ''] = k.split('|');
      return [k, await yerlesikKaliteYogunlugu(aile, kod)] as const;
    }))),
    enabled: aranan.length > 0,
    staleTime: Infinity,
  });
  return (o) => o.yogunluk ?? tablo.data?.get(anahtar(o)) ?? null;
}

const HAM_NEDEN: Readonly<Record<NonNullable<GeometriHamCevabi['neden']>, string>> = {
  'analiz-yok': 'Analiz gelince hesaplanır.',
  'stok-listesi-yok': 'Ölçüsü girilmiş aktif hammadde kartı yok (Malzemeler, hammadde form ve ölçüleri).',
  'sigan-yok': 'Bu ölçüye sığan hammadde kartı yok.',
};

// Kartsız formda stok boyu yoktur; ölçü yazımında boy yerine parça başına kesim boyu yazılır.
const kesimliOlcu = (f: GeometriHamCevabi['formlar'][number]): Record<string, number> =>
  (f.kesimBoyuMm === null ? { ...f.olcu } : { ...f.olcu, l: f.kesimBoyuMm });

// 3321-1: kartı olmayan ama uygun formlar. Kartlarınızda o formun sığan ölçüsü yoksa en yakın kart ve eksik ölçüsü söylenir;
// kart açma Malzemeler'dedir (bu ekran kart açmaz).
function KartiOlmayanFormlar({ v, hacimMm3 }: { v: GeometriHamCevabi; hacimMm3: number | null }) {
  const satirlar = v.formlar.filter((f) => f.neden === null && f.olcu !== null && !v.oneriler.some((o) => o.form === f.form));
  if (satirlar.length === 0 || v.enAz === null) return null;
  return (
    <ul className="tc-g3b-oneriler" aria-label="Kartınız olmayan formlar">
      {satirlar.map((f) => {
        const talas = talasYuzdesi(hacimMm3, f.hamHacimMm3);
        return (
          <li key={f.form} className="tc-g3b-oneri-yok">
            <span className="tc-g3b-oneri-ust"><Simge ad="box" /> <strong>{FORM_ADI[f.form]}</strong> {stokOlcuMetni({ form: f.form, olcu: kesimliOlcu(f) })} · kartınız yok</span>
            <span className="tc-g3b-soluk">
              {f.enYakinKart === null ? `Bu formda kartınız yok${talas === null ? '' : `; talaş %${String(talas)}`}.`
                : `En yakın kartınız ${f.enYakinKart.kod} (${stokOlcuMetni({ form: f.form, olcu: f.enYakinKart.olcu })}); ${f.enYakinKart.eksik.join(', ')} ölçüsü yetmiyor.`}
            </span>
          </li>
        );
      })}
      <li><Link className="tc-g3b-bag" to="/malzemeler/yeni"><Simge ad="plus" />Malzemeler'de kart aç</Link></li>
    </ul>
  );
}

// 3321-1: "Neden bu sıra": listeyle aynı sıra; önce kartlarınız (ham hacmi az olan önce), sonra kartınız olmayan uygun form, en
// sonda uygun olmayan form nedeniyle. Ağırlık yoğunluk bilinirse yazılır.
function SiraTablosu({ v, yogunluk }: { v: GeometriHamCevabi; yogunluk: (o: HamStokOnerisi | null) => number | null }) {
  const kartli = new Set(v.oneriler.map((o) => o.form));
  const kesme = (kesimli: boolean): string => (kesimli ? `${uzunluk(v.kesmeMm)} mm` : 'yok');
  const kg = (h: number | null, ro: number | null): string => (h === null || ro === null ? '-' : agirlikMetni(agirlikKg(h, ro)!));
  const satirlar = [
    ...v.oneriler.map((o, i) => ({ form: o.form, olcu: stokOlcuMetni(o), agirlik: kg(o.hamHacimMm3, yogunluk(o)), kesme: kesme(o.kesimBoyuMm !== null), sira: String(i + 1) })),
    ...v.formlar.filter((f) => f.neden === null && f.olcu !== null && !kartli.has(f.form)).map((f) => ({
      form: f.form, olcu: stokOlcuMetni({ form: f.form, olcu: kesimliOlcu(f) }), agirlik: kg(f.hamHacimMm3, yogunluk(null)), kesme: kesme(f.kesimBoyuMm !== null), sira: 'kartınız yok',
    })),
    ...v.formlar.filter((f) => f.neden !== null).map((f) => ({ form: f.form, olcu: '-', agirlik: '-', kesme: '-', sira: FORM_NEDENI_ADI[f.neden!] })),
  ];
  return (
    <section aria-label="Neden bu sıra">
      <p className="tc-g3b-su-etiket"><Simge ad="list" /> Neden bu sıra</p>
      <p className="tc-g3b-soluk tc-g3b-sira-kesme">Kesme payı {uzunluk(v.kesmeMm)} mm (kesilen formlarda; disk ve blokta yok)</p>
      <table className="tc-g3b-su-tablo tc-g3b-sira">
        <thead><tr><th scope="col">Form</th><th scope="col">Ölçü</th><th scope="col">Ham ağırlık</th><th scope="col">Kesme payı</th><th scope="col">Sıra</th></tr></thead>
        <tbody>
          {satirlar.map((r) => (
            <tr key={r.form}><td>{FORM_ADI[r.form]}</td><td>{r.olcu}</td><td>{r.agirlik}</td><td>{r.kesme}</td><td>{r.sira}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="tc-g3b-soluk">Sıra: önce kartlarınız; aralarında ham ağırlığı ve kesme payı az olan önce. Kartınız olmayan form sonda, nedeniyle. Aynı hesabı Malzemeler sihirbazı ve CNC Kurulum da kullanır.</p>
    </section>
  );
}

// Stok listesi aktif hammadde kartlarıdır (1469 a). Pay boşsa sistem ayarı geçerlidir; ekran hangisinin kullanıldığını söyler.
function HamKarti({ revizyonId, analizVar, hacimMm3, onizlemeYaz }: {
  revizyonId: number; analizVar: boolean; hacimMm3: number | null; onizlemeYaz: (o: HamStokOnerisi | null) => void;
}) {
  const { search } = useLocation();
  // 3321-2: pay, kesme payı, malzeme ve seçilen ham adres satırındadır; Süre kartı aynı seçimi okur.
  const secim = useHamSecimi(revizyonId, analizVar);
  const { pay, kesme, payGecerli, kesmeGecerli, payMm, malzeme } = secim;
  // Yoğunluğu kullanıcı yazar (1446 a, 1468 a), kaydedilmez. Boşken seçilen malzemenin, malzeme yoksa her önerinin kendi kalitesinin
  // yoğunluğu (1480) kullanılır.
  const [yogunlukMetni, yogunlukYaz] = useState('');
  const yazilan = yogunlukOku(yogunlukMetni);
  const gecerli = payGecerli && kesmeGecerli;
  const sorgu = secim.ham;
  const v = sorgu.data;
  // Önizlemedeki öneri (2396): adresteki form, yoksa ilk öneri (en az talaş); kullanıcı başka satırı seçebilir, Süre aynı hamı kullanır.
  const oneriler = v?.neden === null ? v.oneriler : [];
  const gosterilen = oneriler.find((o) => o.form === secim.form) ?? oneriler[0] ?? null;
  const gosterilenAnahtari = gosterilen === null ? '' : `${gosterilen.form}:${String(gosterilen.malzemeNo)}:${String(gosterilen.kesimBoyuMm)}`;
  const gosterilenRef = useRef(gosterilen);
  gosterilenRef.current = gosterilen;
  useEffect(() => { onizlemeYaz(gosterilenRef.current); }, [gosterilenAnahtari, onizlemeYaz]);
  useEffect(() => () => onizlemeYaz(null), [onizlemeYaz]);
  const kaliteYogunlugu = useKaliteYogunluklari(v?.oneriler ?? []);
  const malzemeYogunlugu = malzeme?.secenek?.yogunluk ?? null;
  const onerininYogunlugu = (o: HamStokOnerisi): number | null => yazilan ?? malzemeYogunlugu ?? kaliteYogunlugu(o);
  const onDeger = malzeme !== null && malzemeYogunlugu !== null ? { ad: malzeme.kalite, ro: malzemeYogunlugu }
    : ((v?.oneriler ?? []).map((o) => ({ ad: o.kalite ?? o.kod, ro: kaliteYogunlugu(o) })).find((x) => x.ro !== null) ?? null);
  const yogunluk = yazilan ?? onDeger?.ro ?? null;
  const payIpucu = v === undefined || payMm !== null ? undefined
    : v.payKaynagi === 'ayar' ? `Boş bırakılırsa sistem ayarı: ${uzunluk(v.payMm)} mm` : 'Pay ayarı boş; pay 0 mm alındı.';
  return (
    <Kart baslik="Ham önerisi" simge="box">
      <MalzemeSecimi secim={secim} kaliteler={v?.kaliteler ?? []} />
      <Girdi etiket="Yoğunluk (g/cm³)" inputMode="decimal" value={yogunlukMetni} onChange={(o) => yogunlukYaz(o.target.value)}
        placeholder={yazilan === null && onDeger !== null ? yogunlukBicimi(onDeger.ro!) : undefined}
        ipucu={yogunlukMetni.trim() === '' && onDeger !== null
          ? `${onDeger.ad} kalitesinden (Malzemeler): ${yogunlukBicimi(onDeger.ro!)} g/cm³; yazarsanız değişir`
          : 'Yazılınca net ve ham ağırlık görünür (yaklaşık).'}
        hata={yogunlukMetni.trim() !== '' && yazilan === null ? 'Pozitif bir sayı yazın.' : undefined} />
      <Girdi etiket="İşleme payı (her yüz, mm)" inputMode="decimal" value={pay} onChange={(o) => secim.yaz({ pay: o.target.value === '' ? null : o.target.value })}
        ipucu={payIpucu} hata={!payGecerli ? 'Sıfır ya da pozitif bir sayı yazın.' : undefined} />
      <Girdi etiket="Kesme payı (testere, mm)" inputMode="decimal" value={kesme} onChange={(o) => secim.yaz({ kesme: o.target.value === '' ? null : o.target.value })}
        ipucu={kesme.trim() === '' && v !== undefined ? `Boş bırakılırsa ${uzunluk(v.kesmeMm)} mm; disk ve blokta yok.` : undefined}
        hata={!kesmeGecerli ? 'Sıfır ya da pozitif bir sayı yazın.' : undefined} />
      {!analizVar ? <p className="tc-g3b-soluk">{HAM_NEDEN['analiz-yok']}</p>
        : !gecerli ? null
          : sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
            : sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Ham önerisi okunamadı.')} />
              : (
                <>
                  <dl className="tc-g3b-degerler">
                    <div><dt>En az ham</dt><dd>{sorgu.data.enAz ? kutuMetni(sorgu.data.enAz.a, sorgu.data.enAz.b, sorgu.data.enAz.c) : '-'}</dd></div>
                    {yogunluk !== null && (
                      <div><dt>Net ağırlık</dt><dd>{hacimMm3 === null ? 'Hacim yok, hesaplanamadı' : `≈ ${agirlikMetni(agirlikKg(hacimMm3, yogunluk)!)}`}</dd></div>
                    )}
                  </dl>
                  {sorgu.data.donel !== null && (
                    <p className="tc-g3b-donel"><Simge ad="target" /> <span><strong>Dönel parça</strong> · {donelMetni(sorgu.data.donel)}</span>
                      <span className="tc-g3b-soluk">silindir yüzlerinden bulundu</span></p>
                  )}
                  {sorgu.data.neden !== null ? <p className="tc-g3b-soluk">{HAM_NEDEN[sorgu.data.neden]}</p> : (
                    <>
                      <p className="tc-g3b-soluk">Kartlarınızdan (aktif hammadde, ölçüsü dolu)</p>
                      <ul className="tc-g3b-oneriler" aria-label="Stok önerileri">
                        {sorgu.data.oneriler.map((o, i) => {
                          const neden = formNedeni(o.form, sorgu.data.donel !== null);
                          const talas = talasYuzdesi(hacimMm3, o.hamHacimMm3);
                          return (
                            <li key={o.form}>
                              <span className="tc-g3b-oneri-ust"><Simge ad="box" /> <strong>{FORM_ADI[o.form]}</strong> {stokOlcuMetni(o)}
                                <Dugme simge="eye" className="tc-g3b-oneri-onizle" aria-pressed={gosterilen?.form === o.form} onClick={() => secim.yaz({ form: o.form })}>Önizle</Dugme>
                              </span>
                              <span className="tc-g3b-soluk">{o.kod}{o.ad ? ` · ${o.ad}` : ''}{o.kalite ? ` · ${o.kalite}` : ''}</span>
                              {(i === 0 || neden !== null) && (
                                <span className="tc-g3b-oneri-ust">
                                  {i === 0 && <Rozet ton="tamam">kartlarınızda en az talaş</Rozet>}
                                  {neden !== null && <Rozet ton="bilgi">{neden}</Rozet>}
                                </span>
                              )}
                              {o.kesimBoyuMm !== null && <span>Kesim {o.kesimEnMm === null ? 'boyu' : `${uzunluk(o.kesimEnMm)} x`} {uzunluk(o.kesimBoyuMm)} mm</span>}
                              {onerininYogunlugu(o) !== null && <span>Ham ağırlık ≈ {agirlikMetni(agirlikKg(o.hamHacimMm3, onerininYogunlugu(o))!)}</span>}
                              {talas !== null && <span className="tc-g3b-soluk">Talaş %{talas}</span>}
                            </li>
                          );
                        })}
                      </ul>
                      {gosterilen !== null && (
                        <p className="tc-g3b-eylem">
                          <Link className="tc-g3b-bag" to={`${calismaYolu('sure')}${search}`}>
                            <Simge ad="clock" />Süreyi bu hamla hesapla ({FORM_ADI[gosterilen.form]} {stokOlcuMetni(gosterilen)})
                          </Link>
                        </p>
                      )}
                    </>
                  )}
                  <KartiOlmayanFormlar v={sorgu.data} hacimMm3={hacimMm3} />
                  {sorgu.data.formlar.some((f) => f.form === 'levha' && f.neden === 'plaka-degil') && (
                    <p className="tc-g3b-soluk">{LEVHA_NOTU[sorgu.data.donel === null ? 'kalin' : 'donel']}</p>
                  )}
                  {sorgu.data.enAz !== null && <SiraTablosu v={sorgu.data} yogunluk={(o) => yazilan ?? (o === null ? yogunluk : kaliteYogunlugu(o))} />}
                  {sorgu.data.neden === null && (
                    <p className="tc-g3b-soluk">Önizleme yaklaşıktır: pay her yüzde eşit varsayılır; bağlama ve alın payı çizilmez, kesim planı değildir.</p>
                  )}
                </>
              )}
    </Kart>
  );
}

// Özellikler (2044-2; 3281-1 A düzeni): sunucunun grupları satırdır (aynı ölçü ve yöndeki delikler tek satır, adet sağda); desen, diş adayı
// ve derin delik rozeti; grup seçilince gruptaki bütün delikler modelde vurgulanır ve satır açılıp tek delikleri gösterir. Pah ve radyüs
// gruplu bilgi satırıdır; cep ve kanal da (4408). Yalnız öneri. Analiz yenilenince (durum değişince) yeniden okunur.
function OzellikKarti({ revizyonId, durum, secili, sec }: {
  revizyonId: number; durum: GeometriDurumu; secili: number | null; sec: (g: GrupSatiri | null) => void;
}) {
  const surer = suruyorMu(durum);
  const sorgu = useQuery({
    queryKey: [...anahtarlar.ozellik(revizyonId), durum],
    queryFn: () => api.get<GeometriOzellikCevabi>(`/geometri/ozellikler/${String(revizyonId)}`),
    enabled: !surer,
  });
  const oz = sorgu.data?.ozellikler ?? null;
  const satirlar = useMemo(() => (oz === null ? [] : grupSatirlari(oz, sorgu.data?.gruplar ?? [])), [oz, sorgu.data?.gruplar]);
  const delikler = satirlar.filter((g) => g.grup.tur === 'delik');
  const cepler = satirlar.filter((g) => cepTuruMu(g.grup.tur));
  const kenarlar = satirlar.filter((g) => g.grup.tur === 'pah' || g.grup.tur === 'radyus');
  const tanimaNotu = sorgu.data?.tanima === 'bekliyor' || sorgu.data?.tanima === 'okunamadi' ? TANIMA_NOTU[sorgu.data.tanima] : null;
  const ozet = delikOzeti(satirlar);
  const toplam = satirlar.reduce((a, g) => a + g.grup.adet, 0);
  return (
    <Kart baslik="Özellikler (öneri)" simge="target"
      baslikEki={oz !== null && !surer && satirlar.length > 0
        ? <Rozet ton="pasif">{ozet.delik > 0 ? `${String(ozet.delik)} delik · ${String(ozet.grup)} grup` : `${String(toplam)} özellik`}</Rozet> : undefined}>
      {surer ? <p className="tc-g3b-soluk">Hesap sürüyor; sonuç gelince burada görünür.</p>
        : sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" mesaj={yetkiyse(sorgu.error, 'Özellikler okunamadı.')} />
            : oz === null ? <p className="tc-g3b-soluk">Bu modelin yüzleri okunamadı; özellik tanınamadı. Ölçüler Analiz kartında.</p>
              : satirlar.length === 0 ? <p className="tc-g3b-soluk">{`Tanınan özellik yok.${tanimaNotu === null ? '' : ` ${tanimaNotu}`}`}</p>
                : (
                  <>
                    {delikler.length > 0 && (
                      <dl className="tc-g3b-oz-sayilar">
                        <div><dt>delik</dt><dd>{ozet.delik}</dd></div>
                        <div><dt>delik grubu</dt><dd>{ozet.grup}</dd></div>
                        <div><dt>giriş yönü</dt><dd>{ozet.yon}</dd></div>
                        <div className={ozet.enDerinLd !== null && ozet.enDerinLd > LD_UYARI ? 'tc-g3b-oz-uyari' : undefined}>
                          <dt>en derin L/D</dt><dd>{ozet.enDerinLd === null ? '-' : uzunluk(ozet.enDerinLd)}</dd>
                        </div>
                      </dl>
                    )}
                    {delikler.length > 0 && (
                      <>
                        <h3 className="tc-g3b-oz-grup"><Simge ad="target" /> Delik grupları</h3>
                        <ul className="tc-g3b-oz-liste">
                          {delikler.map((g) => {
                            const ilk = g.ilk.sira;
                            const acik = secili === ilk;
                            const m = delikMetni(g.ilk);
                            const bagli = oz.filter((o) => o.ust === ilk);
                            const desen = desenMetni(g.grup.desen);
                            const derin = g.grup.ldOrani !== null && g.grup.ldOrani > LD_UYARI;
                            return (
                              <li key={ilk}>
                                <button type="button" className="tc-g3b-oz-satir tc-g3b-oz-grupsatiri" aria-expanded={acik}
                                  onClick={() => sec(acik ? null : g)}>
                                  <Simge ad="target" />
                                  <span className="tc-g3b-oz-metin">
                                    <strong>{m.ust}</strong>
                                    {(bagli.length > 0 || m.alt !== '') && (
                                      <span className="tc-g3b-soluk">{[...bagli.map(bagliMetni), m.alt].filter((x) => x !== '').join(' · ')}</span>
                                    )}
                                    {(desen !== null || g.grup.disAdayi !== null || derin) && (
                                      <span className="tc-g3b-oz-alt">
                                        {desen !== null && <Rozet ton="bilgi">{desen}</Rozet>}
                                        {g.grup.disAdayi !== null && <Rozet gorunum="cizgi">{g.grup.disAdayi} adayı</Rozet>}
                                        {derin && <Rozet ton="uyari">derin delik L/D {uzunluk(g.grup.ldOrani!)}</Rozet>}
                                      </span>
                                    )}
                                  </span>
                                  <span className="tc-g3b-oz-adet">× {g.grup.adet}</span>
                                  <Simge ad={acik ? 'down' : 'chev-right'} />
                                </button>
                                {acik && (
                                  <ul className="tc-g3b-oz-tekler">
                                    {g.uyeler.map((d, i) => (
                                      <li key={d.sira}>
                                        <Simge ad="target" boyut="k" /> Delik {i + 1}
                                        {d.konum !== null && <span className="tc-g3b-soluk"> · giriş {d.konum.map(uzunluk).join(' / ')}</span>}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </>
                    )}
                    {tanimaNotu !== null && <p className="tc-g3b-soluk tc-g3b-oz-not" role="status">{tanimaNotu}</p>}
                    {cepler.length > 0 && (
                      <>
                        <h3 className="tc-g3b-oz-grup"><Simge ad="layers" /> Cep ve kanal</h3>
                        <ul className="tc-g3b-oz-liste">
                          {cepler.map((g) => {
                            const m = cepMetni(g.ilk);
                            return (
                              <li key={g.ilk.sira} className="tc-g3b-oz-satir tc-g3b-oz-duz tc-g3b-oz-grupsatiri">
                                <Simge ad="layers" />
                                <span className="tc-g3b-oz-metin">
                                  <strong>{m.ust}</strong>
                                  {m.alt !== '' && <span className="tc-g3b-soluk">{m.alt}</span>}
                                </span>
                                <span className="tc-g3b-oz-adet">× {g.grup.adet}</span>
                              </li>
                            );
                          })}
                        </ul>
                      </>
                    )}
                    {kenarlar.length > 0 && (
                      <>
                        <h3 className="tc-g3b-oz-grup"><Simge ad="edit" /> Pah ve radyüs</h3>
                        <ul className="tc-g3b-oz-liste">
                          {kenarlar.map((g) => {
                            const m = g.grup.tur === 'pah' ? pahMetni(g.ilk) : radyusMetni(g.ilk);
                            return (
                              <li key={g.ilk.sira} className="tc-g3b-oz-satir tc-g3b-oz-duz tc-g3b-oz-grupsatiri">
                                <Simge ad={g.grup.tur === 'pah' ? 'edit' : 'rotate'} />
                                <span className="tc-g3b-oz-metin">
                                  <strong>{m.ust}</strong>
                                  {m.alt !== '' && <span className="tc-g3b-soluk">{m.alt}</span>}
                                </span>
                                <span className="tc-g3b-oz-adet">× {g.grup.adet}</span>
                              </li>
                            );
                          })}
                        </ul>
                      </>
                    )}
                    <p className="tc-g3b-soluk tc-g3b-oz-not">
                      Kesin yüzlerden tanındı; yalnız öneridir, rotaya ve karta yazılmaz. Diş STEP'te yoktur: "adayı" yalnız matkap çapından. Boydan boya, eğimli duvarlı ve tabanı pahlı cep, T kanal ve tolerans tanınmaz.
                    </p>
                  </>
                )}
    </Kart>
  );
}

const vurgusu = (o: GeometriOzellik | null): Vurgu | null =>
  o === null || o.konum === null || o.eksen === null || o.capMm === null
    ? null : { konum: o.konum, eksen: o.eksen, capMm: o.capMm, derinlikMm: o.derinlikMm ?? 0 };

// Bağlantıdaki revizyon yayından düştüyse (yeni revizyon yayınlandı) aynı belgenin yayındaki revizyonuna geçilir.
function EskiRevizyon({ revizyonId, yonlendir }: { revizyonId: number; yonlendir: (rev: number) => void }) {
  const { bildir } = useBildirim();
  const guncel = useQuery({
    queryKey: anahtarlar.guncel(revizyonId),
    queryFn: () => api.get<GeometriGuncelRevizyonCevabi>(`/geometri/modeller/${String(revizyonId)}/guncel`),
  });
  const yeni = guncel.data?.revizyonId ?? null;
  useEffect(() => {
    if (yeni === null || yeni === revizyonId) return;
    bildir('bilgi', 'Bağlantıdaki revizyon artık yayında değil; aynı belgenin yayındaki revizyonu açıldı.');
    yonlendir(yeni);
  }, [yeni, revizyonId, yonlendir, bildir]);
  if (guncel.isPending || (yeni !== null && yeni !== revizyonId)) return <DurumKutusu durum="yukleniyor" mesaj="Yayındaki revizyon aranıyor" />;
  return <DurumKutusu durum="bos" mesaj="Bu model artık listede değil: belge arşivde ya da malzeme kartından kaldırılmış." />;
}

// Çalışmanın modeldeki önizlemesi (2396). Boya ve maskede önizleme boyamanın kendisi, montajda seçilen parçaların kutularıdır (kartlar verir).
function useOnizleme(calisma: CalismaAdi, revizyonId: number, cevap: GeometriAnalizCevabi | undefined, ham: HamStokOnerisi | null): Onizleme | null {
  const a = cevap?.analiz ?? null;
  const durum = cevap?.durum;
  const ozellik = useQuery({
    queryKey: [...anahtarlar.ozellik(revizyonId), durum],
    queryFn: () => api.get<GeometriOzellikCevabi>(`/geometri/ozellikler/${String(revizyonId)}`),
    enabled: calisma === 'ozellikler' && durum !== undefined && !suruyorMu(durum),
  });
  const delikler = useMemo(() => (ozellik.data?.ozellikler ?? []).filter((o) => o.tur === 'delik' && o.ust === null).map(vurgusu)
    .filter((v): v is Vurgu => v !== null), [ozellik.data]);
  return useMemo((): Onizleme | null => {
    if (a === null) return null;
    const yon = a.obb.yon as unknown as readonly Yon3[];
    if (calisma === 'analiz') {
      return {
        anahtar: `analiz:${JSON.stringify(a.obb)}:${JSON.stringify(a.kutu)}`, etiket: 'dış kutu ve döndürülmüş kutu', delikler: [],
        katilar: (n) => analizKatilari(yon, [a.obb.a, a.obb.b, a.obb.c], [a.kutu.x, a.kutu.y, a.kutu.z], n),
      };
    }
    if (calisma === 'ham' || calisma === 'sure') {
      if (ham === null) return null;
      return {
        anahtar: `${calisma}:${JSON.stringify(ham)}`, etiket: `${FORM_ADI[ham.form]} ${stokOlcuMetni(ham)}${calisma === 'sure' ? ', talaş aradaki hacim' : ''} (yaklaşık)`, delikler: [],
        katilar: (n) => { const k = hamKatisi(ham, yon, n); return k === null ? [] : [k]; },
      };
    }
    if (calisma === 'ozellikler') {
      return delikler.length === 0 ? null : { anahtar: `delik:${JSON.stringify(delikler)}`, etiket: `${String(delikler.length)} delik`, delikler, katilar: () => [] };
    }
    return null;
  }, [a, calisma, ham, delikler]);
}

function ModelAyrintisi({ satir, revizyonId, yonlendir, calisma }: {
  satir: GeometriModelSatiri | null; revizyonId: number; yonlendir: (rev: number) => void; calisma: CalismaAdi;
}) {
  const analiz = useQuery({
    queryKey: anahtarlar.analiz(revizyonId),
    queryFn: () => api.get<GeometriAnalizCevabi>(`/geometri/analizler/${String(revizyonId)}`),
    refetchInterval: (s) => (suruyorMu(s.state.data?.durum as GeometriDurumu | undefined) ? YENILEME_MS : false),
  });
  const dosya = useQuery({
    queryKey: anahtarlar.dosya(revizyonId),
    queryFn: ({ signal }) => ikiliOku(`/geometri/modeller/${String(revizyonId)}/dosya`, signal),
    staleTime: Infinity,
    retry: false,
  });
  const [secili, seciliYaz] = useState<GrupSatiri | null>(null);
  // Analiz yenilenince gruplar değişebilir: açık grup kapanır, vurgu kalkar.
  const analizDurumu = analiz.data?.durum;
  useEffect(() => { seciliYaz(null); }, [analizDurumu, revizyonId]);
  const [kutular, kutularYaz] = useState<ParcaKutusu[] | null>(null);
  // Yüzey kartı (2144) görüntüye renk ve seçim verir; görüntü yüz sırası denetiminin sonucunu ve resim alma işlevini geri verir.
  const [yuzeySahnesi, yuzeySahnesiYaz] = useState<YuzeySahnesi | null>(null);
  const [yuzDurumu, yuzDurumuYaz] = useState<YuzDurumu>('bekliyor');
  const [yuzNormalleri, yuzNormalleriYaz] = useState<readonly (Yon3 | null)[] | null>(null);
  const yuzBilgisiYaz = useCallback((d: YuzDurumu, n: readonly (Yon3 | null)[] | null) => { yuzDurumuYaz(d); yuzNormalleriYaz(n); }, []);
  const [resimAl, resimAlYaz] = useState<ResimAl | null>(null);
  const resimAlici = useCallback((al: ResimAl | null) => resimAlYaz(() => al), []);
  const yeniden = useYenidenHesapla(revizyonId, analiz.data?.is?.surum ?? null);
  const [ham, hamYaz] = useState<HamStokOnerisi | null>(null);
  const onizleme = useOnizleme(calisma, revizyonId, analiz.data, ham);
  if (analiz.isPending) return <DurumKutusu durum="yukleniyor" mesaj="Analiz okunuyor" />;
  if (analiz.isError) {
    if (analiz.error instanceof ApiHatasi && analiz.error.durum === 404) return <EskiRevizyon revizyonId={revizyonId} yonlendir={yonlendir} />;
    return <DurumKutusu durum="hata" mesaj={yetkiyse(analiz.error, 'Analiz okunamadı.')} />;
  }
  return (
    <div className="tc-g3b-ayrinti" data-calisma={calisma}>
      {satir && (
        <p className="tc-g3b-baslik">
          <strong>{satir.malzemeKodu}</strong> {satir.malzemeAdi ?? ''} <span className="tc-g3b-soluk">{satir.revKodu ? `Rev ${satir.revKodu}` : 'Kodsuz revizyon'} · {satir.belgeAdi}</span>
        </p>
      )}
      {dosya.isPending ? <div className="tc-g3b-sahne"><DurumKutusu durum="yukleniyor" mesaj="Model indiriliyor" /></div>
        : dosya.isError ? <div className="tc-g3b-sahne"><DurumKutusu durum="hata" mesaj={yetkiyse(dosya.error, 'Model dosyası alınamadı.')} /></div>
          : (
            <Suspense fallback={<div className="tc-g3b-sahne"><DurumKutusu durum="yukleniyor" /></div>}>
              <Goruntu3B veri={dosya.data} bicim={analiz.data.dosyaTuru} vurgu={calisma === 'ozellikler' && secili !== null ? secili.uyeler.map(vurgusu).filter((v): v is Vurgu => v !== null) : null}
                kutular={calisma === 'montaj' ? kutular : null} onizleme={onizleme}
                yuzBoyasi={calisma !== 'yuzey' || yuzeySahnesi === null ? null : { ...yuzeySahnesi.boyasi, durumYaz: yuzBilgisiYaz }}
                arac={calisma === 'yuzey' ? (yuzeySahnesi?.arac ?? null) : null} bilgi={calisma === 'yuzey' ? (yuzeySahnesi?.bilgi ?? null) : null}
                resimAlici={resimAlici} />
            </Suspense>
          )}
      <div className="tc-g3b-kartlar">
        {calisma === 'analiz' && <AnalizKarti cevap={analiz.data} yeniden={yeniden} />}
        {calisma === 'ham' && (
          <HamKarti revizyonId={revizyonId} analizVar={analiz.data.analiz !== null} hacimMm3={analiz.data.analiz?.hacimMm3 ?? null} onizlemeYaz={hamYaz} />
        )}
        {calisma === 'sure' && <SureKarti revizyonId={revizyonId} alanMm2={analiz.data.analiz?.alanMm2 ?? null} onizlemeYaz={hamYaz} />}
        {calisma === 'ozellikler' && <OzellikKarti revizyonId={revizyonId} durum={analiz.data.durum} secili={secili?.ilk.sira ?? null} sec={seciliYaz} />}
        {calisma === 'yuzey' && (
          <YuzeyKarti revizyonId={revizyonId} durum={analiz.data.durum} revKodu={satir?.revKodu ?? null} yuzDurumu={yuzDurumu} yuzNormalleri={yuzNormalleri}
            sahneYaz={yuzeySahnesiYaz} resimAl={resimAl} />
        )}
        {calisma === 'montaj' && <MontajKarti revizyonId={revizyonId} durum={analiz.data.durum} vurgula={kutularYaz} yenidenHesapla={yeniden} />}
      </div>
    </div>
  );
}

// 4210 A: seçili parçanın talimat adımları 3D Atölyesi > Talimat'ta açılır; stüdyo orada tam pencere açılır (3846 b'deki Ürün ve
// Rotalar'a yönlendirme kalktı). Düğme Talimat maddesini görebilene çıkar; stüdyoda yazma yine rota.talimat-yaz ister.
const TALIMAT_YOLU = '/geometri/talimat';
const TALIMAT_GORUR = ['recete-rota.oku', 'sayfa.recete-rota', 'rota.talimat-yaz'] as const;
function StudyoKisayolu({ satir }: { satir: GeometriModelSatiri }) {
  const gorur = useYetki().herhangi(...TALIMAT_GORUR);
  if (!gorur) return null;
  return (
    <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`${TALIMAT_YOLU}?urun=${String(satir.malzemeNo)}`}
      title={`${satir.malzemeKodu} talimat adımlarını açar`}>
      <Simge ad="cube" />Talimat Stüdyosu
    </Link>
  );
}

// Alt menü bağlantısı sorgu taşımaz (kabuk maddenin yolunu açar): seçili model sekme boyunca saklanır, çalışma değişince geri yazılır.
const SON_REV = 'geometri.son-rev';
function sonRevOku(): number | null {
  try {
    const x = Number(sessionStorage.getItem(SON_REV));
    return Number.isSafeInteger(x) && x > 0 ? x : null;
  } catch { return null; }
}
function sonRevYaz(rev: number | null): void {
  try {
    if (rev === null) sessionStorage.removeItem(SON_REV); else sessionStorage.setItem(SON_REV, String(rev));
  } catch { /* saklanamazsa yalnız adres kalır */ }
}

// 3D Atölyesi (1432 a, taslak 1444 a; alt menü 2396): solda 3B modeli olan malzemeler, sağda seçilen modelin görüntüsü ve adresteki
// çalışmanın kartı. Bütün çalışmalar aynı ekrandır; görüntü ve analiz çalışmalar arasında ortaktır. Dar ekranda liste ve ayrıntı
// ayrı görünür; ayrıntıda geri düğmesi listeye döner.
export function Atolye3B() {
  const { calisma: parca } = useParams();
  const { search } = useLocation();
  const calisma = calismaOku(parca);
  const [adres, adresYaz] = useSearchParams();
  const rev = Number(adres.get('rev'));
  const adrestekiRev = Number.isSafeInteger(rev) && rev > 0 ? rev : null;
  // Adreste yoksa saklanan model hemen kullanılır (adres sonra yazılır): ayrıntı bir an bile kapanmaz, görüntü yeniden kurulmaz.
  const [bosaldi, bosaldiYaz] = useState(false);
  const revizyonId = adrestekiRev ?? (bosaldi ? null : sonRevOku());
  const [satir, satirYaz] = useState<GeometriModelSatiri | null>(null);
  const { ekler } = useModelYetkisi();
  const [ekleAcik, ekleAcikYaz] = useState(false);
  // Eklenen model listenin başındadır; süzgeç ya da sayfa onu gizliyorsa kim yayınlayacağı bilinemez: liste baştan açılır.
  const [listeNo, listeNoYaz] = useState(0);
  const sec = (s: GeometriModelSatiri) => { bosaldiYaz(false); satirYaz(s); adresYaz({ rev: String(s.revizyonId) }); };
  // Tıklanmadan açılan modelin listedeki satırı: başlıktaki kısa yol ve yayın bekleyen modelin ayrıntısı bundan bilinir.
  const [bulunan, bulunanYaz] = useState<GeometriModelSatiri | null>(null);
  const [yayinlayanlar, yayinlayanlarYaz] = useState<readonly string[] | undefined>(undefined);
  const bulundu = useCallback((s: GeometriModelSatiri, adlar: readonly string[] | undefined) => { bulunanYaz(s); yayinlayanlarYaz(adlar); }, []);
  const yonlendir = useCallback((rev: number) => { satirYaz(null); adresYaz({ rev: String(rev) }, { replace: true }); }, [adresYaz]);
  useEffect(() => {
    if (revizyonId === null) return;
    sonRevYaz(revizyonId);
    if (adrestekiRev === null) adresYaz({ rev: String(revizyonId) }, { replace: true });
  }, [revizyonId, adrestekiRev, adresYaz]);
  if (calisma === null) return <Navigate to={`${KOK}${search}`} replace />;
  const c = CALISMALAR[calisma];
  const seciliSatir = [satir, bulunan].find((x) => x !== null && x.revizyonId === revizyonId) ?? null;
  const taslak = seciliSatir?.yayinda === false ? seciliSatir : null;
  return (
    <div className="tc-g3b">
      <SayfaBasligi baslik="3D Atölyesi" simge="expand" alt={`${c.baslik}: ${c.alt}`}
        {...(seciliSatir === null ? {} : { ek: <StudyoKisayolu satir={seciliSatir} /> })}
        {...(ekler ? { birincil: { etiket: 'Model ekle', simge: 'plus' as const, yap: () => { ekleAcikYaz(true); } } } : {})} />
      {ekleAcik && <ModelEkle kapat={() => { ekleAcikYaz(false); }} eklendi={(yeni) => { if (yeni !== null) { listeNoYaz((n) => n + 1); bosaldiYaz(false); satirYaz(null); adresYaz({ rev: String(yeni) }); } }} />}
      <div className="tc-g3b-kap">
        <div className={`tc-g3b-izgara${revizyonId === null ? '' : ' tc-g3b-secili'}`}>
          <ModelListesi bastan={listeNo} secili={revizyonId} sec={sec} bulundu={bulundu} />
          <section className="tc-g3b-sag" aria-label="Model ayrıntısı">
            {revizyonId === null ? <DurumKutusu durum="bos" mesaj="Soldan bir model seçin." /> : (
              <>
                <Dugme tur="ikincil" simge="chev-left" className="tc-g3b-geri" onClick={() => { sonRevYaz(null); bosaldiYaz(true); satirYaz(null); adresYaz({}); }}>Listeye dön</Dugme>
                {taslak !== null
                  ? <TaslakModel satir={taslak} yayinlayanlar={yayinlayanlar} yayinlandi={() => { satirYaz({ ...taslak, yayinda: true, durum: 'yok' }); }} />
                  : <ModelAyrintisi key={revizyonId} revizyonId={revizyonId} satir={satir?.revizyonId === revizyonId ? satir : null} yonlendir={yonlendir} calisma={calisma} />}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
