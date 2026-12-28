import { useMemo, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KontrolListesiCevabi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import type { GunPlaniCevabi, Nokta, TumIslerCevabi, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { bugun } from './bicim.ts';
import { isKalemleri } from './TetikDugmesi.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { adetleSayilir, cikisMiktariOku, cikistanKalan, gonderilenMiktar, miktarEtiketi, miktarGirdisi, tamMiktar } from './cikis-miktari.ts';
import {
  adetMetni, aractaOlmayanlar, durakBasligi, durakIrsaliyeleri, durakKalemleri, irsaliyeAdi, irsaliyeMetni, isAdi, kalemAdi, malliDurak, numarasizIsler, oncekiMetni, onayliYukler,
  type AracYuku, type Durak, type Irsaliye, type IsKalemleri,
} from './duraklar.ts';
import { deposuzMu } from './isler.ts';
import { durakListesi, kayittanIsaretler, useGunKontrolu, useKontrolKaydi, type DurakListesi } from './kontrol-listesi.ts';
import { KontrolFormu } from './KontrolListesi.tsx';
import { useDepoCikisi, useIrsaliyeNolari } from './veri.ts';
import { yukDurumu } from './YukleAdimi.tsx';
import './sevkiyat.css';

// 3389 a: depo terminalinde bugünün onaylı araçlarının yüklemesi, durak durak (terminalin standart düzeninde, DepoTerminali). Uçlar Sevkiyat sayfasının Yükle adımıyla aynıdır
// (çıkış `/stok/depo-sevk/:id/cikis` stok.cikis, irsaliye no `/sevkiyat/isler/belge-no` sevkiyat.is-yaz); ikisi de tekrar korumalı.
// Okutma doğrudan yazmaz, onay ister; okutulan kod yalnız ekrandaki durağın kalemleriyle eşlenir. Yanlış çıkışın geri alınması
// Sevkiyat sayfasındadır (stok.geri-al). Teslim (durak sonucu) sürücünün telefonundadır, burada yoktur.

export const cikisBekleyenler = (k: readonly TumIsSatiri[] | undefined): TumIsSatiri[] =>
  (k ?? []).filter((x) => x.yon === 'gidis' && x.asama === 'depoda' && x.kalemId !== null);
// Durak, çıkış bekleyen kalemi kalmayınca, irsaliye no'ları (gerekiyorsa) yazılınca ve kontrol listesi (tanımlıysa) doldurulunca biter. Eksik
// doldurulan liste de doldurulmuş sayılır; liste yola çıkışı ve teslimi durdurmaz (4935).
export const durakBitti = (d: Durak, kalemler: IsKalemleri, kontrol?: KontrolListesiCevabi): boolean =>
  cikisBekleyenler(durakKalemleri(d, kalemler)).length === 0 && durakIrsaliyeleri(d, kalemler).every((i) => !i.eksik) && durakListesi(malliDurak(d, kalemler), kontrol)?.durum !== 'bekliyor';

// Okutulan kod durağın çıkış bekleyen kalemleriyle eşlenir: kalem anahtarı, emir no, sipariş no ya da malzeme no (VARSAYIM: etiket
// bunlardan birini taşır). Büyük-küçük harf ve boşluk gözetilmez. Aynı malzemenin iki kalemi aynı kodu taşır; hepsi döner, kişi seçer (4935).
export function kodaUyanKalemler(k: readonly TumIsSatiri[], kod: string): TumIsSatiri[] {
  const n = (s: string | number | null) => (s === null ? '' : String(s).replace(/\s+/g, '').toLocaleUpperCase('tr').replaceAll('İ', 'I'));
  const aranan = n(kod);
  return aranan ? k.filter((x) => [x.anahtar, x.emirNo, x.siparisNo, x.malzemeNo].some((v) => n(v) === aranan)) : [];
}

// Sevkiyat sayfasındaki sorgularla aynı anahtar ve uç; yetkisizde istek gitmez.
function useYukVerisi(etkin: boolean) {
  const gun = bugun();
  const plan = useQuery({ queryKey: anahtarlar.gunPlani(gun), queryFn: () => api.get<GunPlaniCevabi>(`/sevkiyat/planlar/${gun}`), enabled: etkin });
  const satirlar = useQuery({
    queryKey: anahtarlar.tumIsler(gun, gun), queryFn: () => api.get<TumIslerCevabi>(`/sevkiyat/tum-isler?baslangic=${gun}&bitis=${gun}`), select: (c) => c.satirlar, enabled: etkin,
  });
  const kontrol = useGunKontrolu(gun, etkin);
  const veri = plan.data;
  const isler = useMemo(() => new Map((veri?.isler ?? []).map((i) => [i.id, i])), [veri]);
  const noktalar = useMemo(() => new Map((veri?.noktalar ?? []).map((n) => [n.id, n])), [veri]);
  const kalemler = useMemo(() => isKalemleri(satirlar.data), [satirlar.data]);
  const araclar = useMemo(() => (veri ? onayliYukler(veri, isler) : []), [veri, isler]);
  return { plan, satirlar, kontrol, veri, noktalar, kalemler, araclar };
}

const onayliVar = (veri: GunPlaniCevabi | undefined): boolean => veri !== undefined && (veri.onaylandi !== null || veri.rotalar.some((r) => r.onaylandi !== null));
// Terminal sekmesindeki sayı: yüklemesi bitmemiş durak; yetkisizde, yüklenirken ve onaylı araç yokken null.
export function useYukleSayisi(): number | null {
  const cikis = (useOturum().data?.islemler ?? []).includes('stok.cikis');
  const y = useYukVerisi(cikis);
  if (!cikis || !onayliVar(y.veri) || !y.satirlar.data || y.kontrol.isPending) return null;
  return yukDuraklari(y.araclar, y.kalemler, y.noktalar, y.satirlar.data, y.kontrol.data).filter((d) => !d.bitti).length;
}

// 3389 a (standart terminal düzeni): her durak bir iştir. Sayı çıkışı yazılan kalemdir (sunucudan), hedef durağın depo kalemleri.
// kalan: kısmi çıkıştan artan, bu araca girmeyen kalemler.
export interface YukDuragi {
  durak: Durak; arac: string; sira: number; durakSayisi: number; baslik: string; kalemler: TumIsSatiri[]; isKalemleri: IsKalemleri;
  bekleyen: TumIsSatiri[]; toplam: number; cikan: number; irsaliyeler: Irsaliye[]; kalan: TumIsSatiri[]; bitti: boolean;
  liste: DurakListesi | null;
}
const depoKalemi = (x: TumIsSatiri): boolean => x.yon === 'gidis' && x.kalemId !== null && !deposuzMu(x);
export function yukDuraklari(araclar: readonly AracYuku[], kalemler: IsKalemleri, noktalar: ReadonlyMap<number, Nokta>, satirlar: readonly TumIsSatiri[], kontrol?: KontrolListesiCevabi): YukDuragi[] {
  return araclar.flatMap((a) => a.duraklar.map((durak, i): YukDuragi => {
    const k = durakKalemleri(durak, kalemler);
    const bekleyen = cikisBekleyenler(k);
    const toplam = k.filter(depoKalemi).length;
    return {
      durak, arac: a.ad, sira: i + 1, durakSayisi: a.duraklar.length, baslik: durakBasligi(durak, noktalar), kalemler: k, isKalemleri: kalemler, bekleyen, toplam, cikan: toplam - bekleyen.length,
      irsaliyeler: durakIrsaliyeleri(durak, kalemler), kalan: aractaOlmayanlar(k, satirlar), bitti: durakBitti(durak, kalemler, kontrol), liste: durakListesi(malliDurak(durak, kalemler), kontrol),
    };
  }));
}

// Terminalin yükleme işleri; onaylı araç yokken liste boştur ve neden `plansiz`dadır (yazma yoktur).
export function useYukDuraklari(): { duraklar: YukDuragi[] | null; plansiz: string | null; yukleniyor: boolean; hata: string | null; yenile: () => void } {
  const cikis = (useOturum().data?.islemler ?? []).includes('stok.cikis');
  const y = useYukVerisi(cikis);
  const duraklar = useMemo(() => yukDuraklari(y.araclar, y.kalemler, y.noktalar, y.satirlar.data ?? [], y.kontrol.data), [y.araclar, y.kalemler, y.noktalar, y.satirlar.data, y.kontrol.data]);
  // Kontrol listesi okunamazsa yükleme yine yapılır; durağı bitirirken söylenir.
  const hata = y.plan.error ?? y.satirlar.error;
  const onayli = onayliVar(y.veri);
  return {
    duraklar: cikis && y.veri && y.satirlar.data && !y.kontrol.isPending ? (onayli ? duraklar : []) : null,
    plansiz: y.veri && !onayli ? 'Onaylı araç yok: yükleme araç onaylanınca başlar.' : y.veri && duraklar.length === 0 ? 'Bugünün planında araç yok.' : null,
    yukleniyor: cikis && (y.plan.isPending || y.satirlar.isPending || y.kontrol.isPending),
    hata: hata ? hataIletisi(hata, 'Plan okunamadı') : null,
    yenile: () => { void y.plan.refetch(); void y.satirlar.refetch(); void y.kontrol.refetch(); },
  };
}

// Yüklendi +1: sıradaki kalemin çıkışı onayla yazılır (Sevkiyat sayfasının Yükle adımıyla aynı uç, tekrar korumalı). 4935: ürün ve
// sipariş kaleminde miktar kalemdekiyle dolu gelir, azaltılabilir; dokununca rakam tuşları açılır, cihazın klavyesi üstlerine açılmaz.
const RAKAM_TUSLARI = [...'1234567890'];
export function CikisOnayi({ kalem, vazgec, yazildi }: { kalem: TumIsSatiri; vazgec: () => void; yazildi: (ileti: string) => void }) {
  const cikis = useDepoCikisi();
  const kilit = useRef(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const enCok = (kalem.kaynak === 'urun' || kalem.kaynak === 'siparis') && kalem.adet !== null ? Number(kalem.adet) : null;
  const [miktar, miktarYaz] = useState(enCok === null ? '' : miktarGirdisi(enCok));
  // İlk rakam tuşu dolu gelen miktarın yerine geçer, sonrakiler eklenir.
  const [tuslar, tuslarYaz] = useState<'kapali' | 'ilk' | 'yaziliyor'>('kapali');
  const tusla = (yeni: (m: string) => string) => { miktarYaz((m) => yeni(tuslar === 'ilk' ? '' : m).slice(0, 12)); tuslarYaz('yaziliyor'); };
  // Üretilen parça her zaman adettir; sipariş kaleminin birimi kartındandır.
  const birim = kalem.kaynak === 'urun' ? null : kalem.birim;
  const okunan = enCok === null ? { deger: null, hata: null } : cikisMiktariOku(miktar, enCok, birim);
  const kalan = enCok === null ? null : cikistanKalan(okunan.deger, enCok);
  const yaz = () => {
    if (kalem.kalemId === null || kilit.current || okunan.hata !== null) return;
    kilit.current = true;
    hataYaz(null);
    cikis.mutate(okunan.deger === null ? kalem.kalemId : { kalemId: kalem.kalemId, ...gonderilenMiktar(okunan.deger) }, {
      onSuccess: (c) => {
        if (c === null) return;
        const kalani = kalan === null ? [] : [`${tamMiktar(okunan.deger!, kalem.birim)} çıktı, ${tamMiktar(kalan, kalem.birim)} kaldı.`];
        yazildi([`${kalemAdi(kalem)} çıkış yazıldı.`, ...kalani, ...(c.uyarilar ?? [])].join(' '));
      },
      onError: (h) => hataYaz(hataIletisi(h, 'Çıkış yapılamadı')),
      onSettled: () => { kilit.current = false; },
    });
  };
  return (
    <div className="tc-sevkiyat-ty-onay" role="group" aria-label="Çıkış onayı">
      <p><b>{kalemAdi(kalem)}</b> çıkışı yazılsın mı?</p>
      <small className="tc-sevkiyat-ince">{[adetMetni(kalem) ? `Kalemde ${adetMetni(kalem)}` : '', kalem.emirNo, kalem.siparisNo, kalem.malzemeNo].filter(Boolean).join(' · ')}</small>
      {enCok !== null && (
        <>
          <label className="tc-sevkiyat-ty-miktar">
            <span>{miktarEtiketi('Çıkacak miktar', birim)}</span>
            <input className="tc-sevkiyat-ty-girdi" inputMode="none" autoComplete="off" value={miktar} aria-invalid={okunan.hata !== null}
              onFocus={(e) => { e.target.select(); if (tuslar === 'kapali') tuslarYaz('ilk'); }} onChange={(e) => { miktarYaz(e.target.value); tuslarYaz('yaziliyor'); }} onKeyDown={(e) => { if (e.key === 'Enter') yaz(); }} />
          </label>
          {tuslar !== 'kapali' && (
            <div className="tc-sevkiyat-ty-klavye" role="group" aria-label="Rakamlar">
              {[...RAKAM_TUSLARI, ...(adetleSayilir(birim) ? [] : [','])].map((t) => <button key={t} type="button" onClick={() => tusla((m) => m + t)}>{t}</button>)}
              <button type="button" aria-label="Sil" onClick={() => { miktarYaz((m) => m.slice(0, -1)); tuslarYaz('yaziliyor'); }}><Simge ad="backspace" /></button>
            </div>
          )}
          {okunan.hata !== null ? <p className="tc-sevkiyat-ty-ileti" data-ton="kotu" role="alert"><Simge ad="alert" />{okunan.hata}</p>
            : kalan !== null && <p className="tc-sevkiyat-ty-ileti" role="status"><Simge ad="truck" />{`Kalan ${tamMiktar(kalan, kalem.birim)} bu araca yüklenmez; ${kalem.kaynak === 'siparis' ? 'yeniden sevk talebi olur' : 'yeniden bırakılmayı bekler'}.`}</p>}
        </>
      )}
      {hata ? <p className="tc-sevkiyat-ty-ileti" data-ton="kotu" role="alert"><Simge ad="alert" />{hata}</p> : null}
      <div className="tc-sevkiyat-ty-alt">
        <Dugme onClick={vazgec} disabled={cikis.isPending}>Vazgeç</Dugme>
        <Dugme tur="birincil" boyut="ana" simge="upload" yukleniyor={cikis.isPending} disabled={okunan.hata !== null} onClick={yaz}>Çıkışı yaz</Dugme>
      </div>
      {cikis.pencere}
    </div>
  );
}

// Bitir: irsaliye gereken durakta irsaliye no yazılmadan durak bitmez; eksik kalan kalemler söylenir (VARSAYIM: eksik durak bitirilebilir,
// kalemi depoda kalır ve Sevkiyat sayfasında görünür). 4935: aynı firmanın aynı türdeki malı tek numara alır, istenirse kalemlere ayrı yazılır.
interface NumaraAlani { anahtar: string; ad: string; isler: Irsaliye['isler']; onceki: { belgeNo: string; metin: string } | null; oneri: string }
function numaraAlanlari(d: YukDuragi, ayri: boolean): NumaraAlani[] {
  return d.irsaliyeler.flatMap((i): NumaraAlani[] => {
    const isler = numarasizIsler(i);
    if (isler.length === 0) return [];
    return ayri ? isler.map((is) => ({ anahtar: `is:${String(is.id)}`, ad: isAdi(is, d.isKalemleri), isler: [is], onceki: null, oneri: '' }))
      : [{ anahtar: `irs:${String(isler[0]!.id)}`, ad: irsaliyeAdi(i, d.irsaliyeler, d.isKalemleri), isler, onceki: i.onceki && { belgeNo: i.onceki.belgeNo, metin: oncekiMetni(i, d.isKalemleri)! }, oneri: i.onceki ? '' : i.belgeNo ?? '' }];
  });
}
export function DurakBitir({ durak, eksik, irsaliyeYazar, vazgec, bitti }: {
  durak: YukDuragi; eksik: number; irsaliyeYazar: boolean; vazgec: () => void; bitti: (ileti: string) => void;
}) {
  const yazim = useIrsaliyeNolari();
  const [ayri, ayriYaz] = useState(false);
  const [nolar, nolarYaz] = useState<Readonly<Record<string, string>>>({});
  const [etkin, etkinYaz] = useState<string | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const gerek = durak.irsaliyeler.some((i) => i.eksik);
  const alanlar = numaraAlanlari(durak, ayri);
  const no = (a: NumaraAlani) => nolar[a.anahtar] ?? a.oneri;
  const secili = alanlar.find((a) => a.anahtar === etkin) ?? alanlar[0];
  const degistir = (a: NumaraAlani, d: string) => nolarYaz((x) => ({ ...x, [a.anahtar]: d }));
  const kalan = durak.bekleyen.length;
  // İrsaliye önce ve ayrı yazılır: liste reddedilse de (maddeler değişti) numara kaybolmaz.
  const [listede, listedeYaz] = useState(false);
  const listeVar = durak.liste?.durum === 'bekliyor';
  const bitir = () => {
    const sonuc = kalan > 0 ? `${String(kalan)} kalem eksik bitti` : 'yüklendi';
    const son = (ileti: string) => { if (listeVar) listedeYaz(true); else bitti(ileti); };
    if (!gerek) { son(`${String(durak.sira)}. durak ${sonuc}.`); return; }
    const bos = alanlar.find((a) => !no(a).trim());
    if (bos) { hataYaz(alanlar.length > 1 ? `İrsaliye no girin: ${bos.ad}.` : 'İrsaliye no girin.'); etkinYaz(bos.anahtar); return; }
    yazim.mutate(alanlar.flatMap((a) => a.isler.map((is) => ({ id: is.id, belgeNo: no(a).trim(), surum: is.surum }))), {
      onSuccess: () => son(`İrsaliye no yazıldı; ${String(durak.sira)}. durak ${sonuc}.`),
      onError: (h) => hataYaz(hataIletisi(h, 'İrsaliye no yazılamadı')),
    });
  };
  // Tamamlanmış işin numarası değişmez: durağın eksiği yalnız onlardaysa yazılacak alan yoktur.
  const engel = !gerek ? null : !irsaliyeYazar ? 'İrsaliye no için sevkiyat işi yazma yetkisi gerekir.'
    : alanlar.length === 0 ? 'Numarası eksik kalemin teslim sonucu girilmiş; irsaliye no için Sevkiyat › Hafta’da günün planında sonucu geri alın.' : null;
  const yazar = gerek && engel === null;
  if (listede) return <DurakListesiAdimi durak={durak} vazgec={vazgec} bitti={bitti} />;
  return (
    <div className="tc-sevkiyat-ty-onay" role="group" aria-label="Durağı bitir">
      <dl className="tc-sevkiyat-ty-ozet">
        <div><dt>Durak</dt><dd>{durak.sira}. · {durak.baslik}</dd></div>
        <div><dt>Yüklenen</dt><dd>{durak.cikan} / {durak.toplam} kalem</dd></div>
        {kalan > 0 ? <div><dt>Eksik kalan</dt><dd>{kalan} kalem{eksik > 0 ? ` (${String(eksik)} eksik işaretli)` : ''}</dd></div> : null}
        {durak.kalan.length > 0 ? <div><dt>Bu araçta değil</dt><dd>{durak.kalan.map((k) => [[adetMetni(k), kalemAdi(k)].filter(Boolean).join(' '), k.siparisNo ?? k.emirNo ?? ''].filter(Boolean).join(' · ')).join(', ')} (kalan)</dd></div> : null}
        {durak.irsaliyeler.length > 0 ? <div><dt>İrsaliye no</dt><dd className="tc-sevkiyat-mono">{irsaliyeMetni(durak.durak, durak.irsaliyeler)}</dd></div> : null}
      </dl>
      {engel ? <p className="tc-sevkiyat-ty-ileti" data-ton="kotu" role="alert"><Simge ad="alert" />{engel}</p> : null}
      {yazar && alanlar.map((a, i) => (
        <div key={a.anahtar} className="tc-sevkiyat-ty-irsaliye">
          <label className="tc-sevkiyat-ty-miktar">
            {alanlar.length > 1 || a.isler.length > 1 ? <span>{a.ad}{a.isler.length > 1 ? ` · ${String(a.isler.length)} kaleme` : ''}</span>
              : a.onceki ? <span>{isAdi(a.isler[0]!, durak.isKalemleri)}</span> : null}
            <input className="tc-sevkiyat-ty-girdi tc-sevkiyat-mono" value={no(a)} maxLength={60} aria-label={alanlar.length > 1 ? `İrsaliye no: ${a.ad}` : 'İrsaliye no'} autoFocus={i === 0}
              onFocus={() => etkinYaz(a.anahtar)} onChange={(e) => degistir(a, e.target.value.toLocaleUpperCase('tr'))} onKeyDown={(e) => { if (e.key === 'Enter') bitir(); }} />
          </label>
          {a.onceki ? (
            <div className="tc-sevkiyat-ty-onceki">
              <span>{a.onceki.metin}</span>
              <Dugme onClick={() => degistir(a, a.onceki!.belgeNo)}>Aynı numarayı kullan</Dugme>
            </div>
          ) : null}
        </div>
      ))}
      {yazar && (ayri || alanlar.some((a) => a.isler.length > 1)) ? (
        <Dugme onClick={() => { ayriYaz((x) => !x); etkinYaz(null); hataYaz(null); }}>{ayri ? 'Tek numara yaz' : 'Kalemlere ayrı numara yaz'}</Dugme>
      ) : null}
      {yazar && secili ? <IrsaliyeKlavyesi deger={no(secili)} degistir={(d) => degistir(secili, d)} /> : null}
      <div className="tc-sevkiyat-ty-son">
        {hata ? <p className="tc-sevkiyat-ty-ileti" data-ton="kotu" role="alert"><Simge ad="alert" />{hata}</p> : null}
        <div className="tc-sevkiyat-ty-alt">
          <Dugme onClick={vazgec} disabled={yazim.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" boyut="ana" simge={listeVar ? 'clipboard-check' : 'flag'} yukleniyor={yazim.isPending} disabled={engel !== null} onClick={bitir}>{gerek ? (listeVar ? 'İrsaliyeyi yaz, listeye geç' : 'İrsaliyeyi yaz, bitir') : listeVar ? 'Kontrol listesine geç' : 'Durağı bitir'}</Dugme>
        </div>
      </div>
    </div>
  );
}

// 4935: durağın kontrol listesi. Maddeler sorgudan okunur: form açıkken liste değişirse yenisi görünür, işaretler korunur.
export function DurakListesiAdimi({ durak, vazgec, bitti }: { durak: YukDuragi; vazgec: () => void; bitti: (ileti: string) => void }) {
  const kontrol = useGunKontrolu(bugun());
  const yazim = useKontrolKaydi();
  const maddeler = kontrol.data?.maddeler ?? [];
  const l = durak.liste;
  if (l === null || maddeler.length === 0) return <p className="tc-sevkiyat-bos">Kontrol listesinde madde kalmadı; durak listesiz biter.</p>;
  return (
    <div className="tc-sevkiyat-ty-onay" role="group" aria-label={`${String(durak.sira)}. durağın kontrol listesi`}>
      <KontrolFormu maddeler={maddeler} isaretliler={kayittanIsaretler(maddeler, l.kayit)} not={l.kayit?.not ?? ''} tamMetni="Kaydet, durağı bitir" eksikMetni="Eksik listeyle bitir" mesgul={yazim.isPending}
        hata={yazim.error ? hataIletisi(yazim.error, 'Kontrol listesi kaydedilemedi') : null} vazgec={vazgec}
        kaydet={(doldurma) => yazim.mutate({ hedef: { isIdleri: l.isIdleri, kalemIdleri: [] }, doldurma }, { onSuccess: () => bitti(`Kontrol listesi kaydedildi; ${String(durak.sira)}. durak bitti.`) })} />
    </div>
  );
}

// Kalemler sekmesi: durağın kalemleri ve okutma; okutulan kod yalnız bu durağın çıkış bekleyen kalemiyle eşlenir, yazmadan önce onay ister.
// eksikler: terminalde "Eksik +1" ile işaretlenenler; işaret buradan kaldırılır.
export function DurakKalemleri({ durak, cikisAc, bildir, eksikler = [], eksikKaldir }: { durak: YukDuragi; cikisAc: (k: TumIsSatiri) => void; bildir: (m: string) => void; eksikler?: readonly string[]; eksikKaldir?: (anahtar: string) => void }) {
  const [uyanlar, uyanlarYaz] = useState<{ kod: string; anahtarlar: string[] } | null>(null);
  const okundu = (kod: string) => {
    const x = kodaUyanKalemler(durak.bekleyen, kod);
    uyanlarYaz(x.length > 1 ? { kod, anahtarlar: x.map((k) => k.anahtar) } : null);
    if (x.length === 1) cikisAc(x[0]!);
    else if (x.length === 0) bildir(`Bu durakta yok: ${kod}`);
  };
  // Liste bekleyenlerden süzülür: çıkışı yazılan kalem seçenek olarak kalmaz.
  const secenekler = uyanlar ? durak.bekleyen.filter((k) => uyanlar.anahtarlar.includes(k.anahtar)) : [];
  return (
    <div className="tc-sevkiyat-ty-durak">
      {durak.bekleyen.length > 0 ? <OkutmaAlani okundu={okundu} /> : null}
      {uyanlar && secenekler.length > 0 ? (
        <div className="tc-sevkiyat-ty-uyanlar" role="group" aria-label="Okutulan koda uyan kalemler">
          <b>{`${uyanlar.kod} kodu ${String(secenekler.length)} kaleme uyuyor. Hangisini yüklediniz?`}</b>
          {secenekler.map((k) => <Dugme key={k.anahtar} simge="upload" onClick={() => { uyanlarYaz(null); cikisAc(k); }}>{[adetMetni(k), kalemAdi(k), k.siparisNo ?? k.emirNo ?? ''].filter(Boolean).join(' · ')}</Dugme>)}
        </div>
      ) : null}
      <ul className="tc-sevkiyat-ty-kalemler" aria-label="Kalemler">
        {durak.kalemler.length === 0 ? <li className="tc-sevkiyat-ince">Kalemsiz iş; depo işi yok.</li> : null}
        {durak.kalemler.map((x) => {
          const d = yukDurumu([x]), eksik = eksikler.includes(x.anahtar) && durak.bekleyen.includes(x);
          return (
            <li key={x.anahtar}>
              <span><b>{kalemAdi(x)}</b><small>{[adetMetni(x), x.emirNo, x.siparisNo].filter(Boolean).join(' · ')}</small></span>
              {eksik ? <Rozet ton="hata">Eksik</Rozet> : <Rozet ton={d.ton}>{d.metin}</Rozet>}
              {eksik && eksikKaldir ? <Dugme simge="x" aria-label={`İşareti kaldır: ${kalemAdi(x)}`} onClick={() => eksikKaldir(x.anahtar)}>İşareti kaldır</Dugme> : null}
              {durak.bekleyen.includes(x) ? <Dugme simge="upload" onClick={() => cikisAc(x)}>Çıkış yap</Dugme> : null}
            </li>
          );
        })}
      </ul>
      <small className="tc-sevkiyat-ince">Yanlış çıkış Sevkiyat sayfasındaki Yükle adımında geri alınır.</small>
    </div>
  );
}

function OkutmaAlani({ okundu }: { okundu: (kod: string) => void }) {
  const [v, vYaz] = useState('');
  const gonder = (e: FormEvent) => { e.preventDefault(); if (v.trim()) { okundu(v.trim()); vYaz(''); } };
  return (
    <form className="tc-sevkiyat-ty-okut" onSubmit={gonder}>
      <Simge ad="scan" />
      <input value={v} onChange={(e) => vYaz(e.target.value)} placeholder="Kalemin etiketini okutun" aria-label="Okutulan kod" autoCapitalize="characters" />
    </form>
  );
}

// İrsaliye no: okutma ya da ekran klavyesi. Sunucu en çok 60 karakter alır (sevkiyat sözleşmesi isBelgeNoGovdesi).
const IRSALIYE_TUSLARI = [...'1234567890', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '-', '/'];
function IrsaliyeKlavyesi({ deger, degistir }: { deger: string; degistir: (d: string) => void }) {
  return (
    <div className="tc-sevkiyat-ty-klavye" role="group" aria-label="Klavye">
      {IRSALIYE_TUSLARI.map((t) => <button key={t} type="button" onClick={() => degistir((deger + t).slice(0, 60))}>{t}</button>)}
      <button type="button" aria-label="Sil" onClick={() => degistir(deger.slice(0, -1))}><Simge ad="backspace" /></button>
    </div>
  );
}
