import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { IsMalzemeleriCevabi, OkutCozCevabi, TeslimAlGovdesi, TeslimCevabi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { AcilirBolum, Dugme, Rozet, Secim, Simge, type RozetTonu } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarMetni } from './gorunum.ts';
import { eldekiMalzeme, malzemeYetiyor, malzemeYetmesi, TESLIM_KUTUSU, useIsMalzemeleri } from './is-malzeme-durumu.ts';
import { useIstasyonSepetleri } from './IstasyonSepetleri.tsx';
import { adetToplami, gelenMetni, cubukToplami, girenAdet, kartHali, kartinSatiri, parcaGirdileri, olcuBul, terminalAdresi, yerMetni, type KartAdimi, type KartEkranCevabi, type KartEylemi, type KartHali } from './kart-ekrani-kurallar.ts';
import { useKartGonder } from './kart-gonder.ts';
import { useKontrol } from './kontrol.tsx';
import { kaliteAdi, korumaliPost, useIslem, useStokKomutu, useStokOkur } from './ortak.tsx';
import { paneliAc } from './panel-olayi.ts';
import { adetMetni, adetSayisi, girdiOlcusu } from './parca-adedi.ts';
import { isMetni, type AlmaEki, type KontrolIsi } from './kontrol-kurallar.ts';
import { usePaneldenGit } from './panelden-git.ts';
import { satirAnahtari, teslimeUygun } from './sepet-kalitesi.ts';
import { cekIsi, GelenTeslim, gonderIsi, OncekiSepetSatiri, SepetSatiri, sonrakiYokIletisi, teslimAlIsi, useOncekiCek } from './sepet-satirlari.tsx';
import { birakilir, degerinYeri, konumDegeri, satirinYerleri, sonAdimMi, sonAdimYeriAdi, YER_YOK, yerSecenegi } from './son-adim-yeri.ts';
import { TeslimZinciri } from './TeslimZinciri.tsx';
import './kart-ekrani.css';

type IsMalzemesi = IsMalzemeleriCevabi['isler'][number]['malzemeler'][number];
interface EylemMetni { simge: SimgeAdi; ad: string; alt: string | null }
// Kontrol kutusu bu ekranda yalnız sorar; yazan ekranın kendi komutudur.
const kendiKomutu = (): Promise<never> => Promise.reject(new Error('Kart ekranı kontrol kutusundan yazmaz'));
const opAdi = (a: KartAdimi): string => `OP ${String(a.opNo)} · ${a.ad}`;
const birlestir = (...m: (string | null | undefined)[]): string => m.filter(Boolean).join(' · ');

// 4704 (karar a, 22.12): emri belli olan her kod (malzeme etiketi, numaralı ya da numarasız kart) okutulunca bu ekran açılır: bu istasyonun
// adımı, sayıları ve duruma göre tek ana düğme; altında malzeme, rota ve katlanmış öteki işlemler. İş başlatılmaz, terminalde açılır.
// islemler: okutma sonucunun kart, lot ve stok işlemleri; sepet: taşıma sepeti doluyken "Nereye" adımı.
export function KartEkrani({ c, islemler, sepet, kapat }: { c: KartEkranCevabi; islemler: ReactNode; sepet: ReactNode; kapat: () => void }) {
  const emir = c.kartEmri;
  const hedefler = emir.hedefAdimlar.flatMap((id) => emir.adimlar.find((a) => a.isEmriId === id) ?? []);
  const adim = hedefler[0]!;
  const istasyonId = adim.istasyon!.id;
  const refakat = c.tur === 'malzeme' ? c.refakat ?? null : null;
  const kartSatirlari = c.tur === 'malzeme' ? c.kartSatirlari ?? [] : [];
  const gelenler = c.tur === 'malzeme' ? c.gelenler ?? [] : c.eylem === 'teslim-al' ? [c.teslim] : [];
  // Etiketin parçası işlenince lotu değişebilir; hammadde etiketinde emrin satırları alınır, işlenmiş parçada etiketin lotu.
  const partiler = c.tur === 'teslim'
    ? c.teslim.partiId === null || c.teslim.statuId === null ? null : new Set([c.teslim.partiId])
    : refakat?.partiId == null ? null : new Set([refakat.partiId, ...kartSatirlari.map((x) => x.partiId), ...c.yerler.flatMap((y) => y.partiId ?? [])]);

  const git = usePaneldenGit();
  const istemci = useQueryClient();
  const uretir = useIslem('terminal.uret');
  const zinciriOkur = [useStokOkur(), useIslem('stok.istek')].some(Boolean);
  const kutu = useQuery({ queryKey: TESLIM_KUTUSU, queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu') });
  const sepetler = useIstasyonSepetleri(istasyonId, emir.uretimEmriId);
  const isler = useIsMalzemeleri(istasyonId, emir.uretimEmriId);
  const is = isler.data?.isler.find((x) => x.uretimEmriId === emir.uretimEmriId && x.opNo === adim.opNo);
  const malzemeler = is?.malzemeler ?? [];
  const kartMalzemesi = c.tur === 'teslim' ? c.teslim.malzemeId : c.malzeme.id;
  const birimi = (malzemeId: number, kod: string | null): string | null => malzemeler.find((m) => m.malzemeId === malzemeId)?.birim
    ?? (c.tur === 'malzeme' && c.malzeme.id === malzemeId ? c.malzeme.birim : null) ?? (kod === emir.parcaNo ? 'adet' : null);
  const olcu = olcuBul(birimi, sepetler.data?.parcaBirimleri ?? []);
  const elde = is ? malzemeYetmesi([{ ...is, malzemeler: parcaGirdileri(is.malzemeler, kartMalzemesi) }])?.adetlik ?? null : null;

  const cikan = kartinSatiri(sepetler.data?.cikan ?? [], emir.uretimEmriId, partiler);
  // 2920 a: yalnız burada üretilen gönderilir; başka yerden gelen girdi işlenmeden sonraki istasyona gitmez.
  const benim = cikan.find((x) => x.koken === 'uretim' && Number(x.miktar) > 0 && teslimeUygun(x)) ?? null;
  const giden = cikan.find((x) => Number(x.miktar) === 0 && Number(x.yolda) > 0) ?? null;
  const bekleyenler = kartinSatiri(sepetler.data?.gelen.bekleyen ?? [], emir.uretimEmriId, partiler);
  const bekleyen = bekleyenler[0] ?? null;
  const yerler = benim ? satirinYerleri(kutu.data, benim) : [];
  const [secilenYer, setSecilenYer] = useState('');
  const sonYer = degerinYeri(yerler, secilenYer) ?? yerler[0];
  // Depodaki parçanın işi rafa yerleştirmedir; sevkiyat alanına taşımak yalnız ikinci düğmedir.
  const depoda = benim?.depoda !== undefined;
  const okunan = kartHali({
    emir, gelenVar: gelenler.length > 0, uretir, bekleyenVar: bekleyen !== null, gonderilir: benim !== null && !depoda && (benim.sonraki !== null || sonYer !== undefined),
    burada: c.tur === 'teslim' ? c.eylem !== 'teslim-al' : kartSatirlari.some((x) => x.istasyonId === istasyonId && Number(x.miktar) > Number(x.yolda)),
  });

  const hal: KartHali = depoda && sonYer && okunan.ikinci === null ? { ...okunan, ikinci: { tur: 'gonder', adim } } : okunan;

  const isiAc = (a: KartAdimi) => git(terminalAdresi(emir.uretimEmriId, a.isEmriId, refakat?.id ?? null));
  // Birden çok teslim sırayla alınır; onay isteyende durur, onaylanınca kalanından sürer. İş yalnız hepsi alınınca açılır.
  const alinanlar = useRef(new Set<number>());
  const acilacak = useRef<KartAdimi | null>(null);
  const al = useStokKomutu(async ({ ac, karantinaKonumId, ...onaylar }: { ac: KartAdimi | null } & Partial<TeslimAlGovdesi>) => {
    let ek: typeof onaylar = onaylar;
    try {
      for (const t of gelenler) {
        if (alinanlar.current.has(t.id)) continue;
        await korumaliPost<TeslimCevabi>(`/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: t.miktar, ...(t.hataliKaydiId === undefined || karantinaKonumId === undefined ? {} : { karantinaKonumId }), ...ek });
        alinanlar.current.add(t.id);
        ek = {};
      }
    } catch (e) {
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      throw e;
    }
    acilacak.current = ac;
  }, 'Teslim alındı.', () => { if (acilacak.current) isiAc(acilacak.current); });
  // Gönderilen malzeme etiketi artık eskidir; ekran kapanır, okuyucu sonrakini bekler. Kartta ekran kalır, nereye gittiği yazar.
  const gonder = useKartGonder(emir.uretimEmriId, c.tur === 'teslim' ? kapat : undefined);
  const { cek, cekGonder } = useOncekiCek(istasyonId);

  // Düğme yazmadan önce ne, kaç, nereden nereye sorulur (4843); alma ve gönderme yine bu ekranın komutlarıyla yazılır.
  const [sorulan, setSorulan] = useState<KartEylemi['tur']>('al');
  const olc = (x: Parameters<typeof olcu>[0], miktar: string): string => adetMetni(miktar, olcu(x) ?? {});
  const kontrolIsleri = (tur: KartEylemi['tur']): KontrolIsi[] => {
    const bu = { is: isMetni({ urunAd: emir.parcaAd }) };
    if (tur === 'gonder') return !benim ? [] : [{ ...gonderIsi(benim, benim.miktar, adim.istasyon!.ad, benim.sonraki?.ad ?? (sonYer ? sonAdimYeriAdi(sonYer) : '')), ...bu, miktar: olc(benim, benim.miktar), yaz: kendiKomutu }];
    if (tur === 'onceki-al') return !bekleyen ? [] : [{ ...cekIsi(bekleyen, bekleyen.miktar, adim.istasyon!.ad, kendiKomutu), ...bu, miktar: olc(bekleyen, bekleyen.miktar) }];
    return gelenler.filter((t) => !alinanlar.current.has(t.id)).map((t) => ({ ...teslimAlIsi(t, t.miktar, kendiKomutu), ...bu, miktar: olc(t, t.miktar) }));
  };
  const kontrol = useKontrol({ baslik: sorulan === 'gonder' ? 'Gönderiyor musunuz?' : 'Teslim alıyor musunuz?', dugme: sorulan === 'gonder' ? 'Etiket bas ve teslim et' : sorulan === 'al-ac' ? 'Teslim al ve işi aç' : 'Teslim al', isler: kontrolIsleri(sorulan) });
  const yap = (e: KartEylemi) => {
    if (e.tur === 'isi-ac') { isiAc(e.adim!); return; }
    setSorulan(e.tur);
    kontrol.sor(kontrolIsleri(e.tur), (ek) => yazdir(e, ek));
  };
  const yazdir = (e: KartEylemi, ek: AlmaEki) => {
    if (e.tur === 'al' || e.tur === 'al-ac') al.komut.mutate({ ac: e.tur === 'al' ? null : e.adim, ...ek });
    else if (e.tur === 'onceki-al') cekGonder(bekleyen!, bekleyen!.miktar);
    else if (benim!.sonraki) gonder.gonder(benim!, istasyonId, { istasyonId: benim!.sonraki.istasyonId });
    else gonder.gonder(benim!, istasyonId, { konumId: sonYer!.konumId }, birakilir(sonYer));
  };
  const metin = (e: KartEylemi, ana: boolean): EylemMetni => {
    switch (e.tur) {
      case 'al-ac': return { simge: 'play', ad: `${opAdi(e.adim!)} işini aç`, alt: `Önce ${gelenMetni(gelenler, olcu)} teslim alınır` };
      case 'al': return { simge: 'download', ad: ana ? `Teslim al: ${gelenMetni(gelenler, olcu)}` : 'Yalnız teslim al', alt: null };
      case 'isi-ac': return e.adim!.durum === 'calisiyor' ? { simge: 'next', ad: `${opAdi(e.adim!)} işine geç`, alt: null } : { simge: 'play', ad: `${opAdi(e.adim!)} işini aç`, alt: 'Terminalde açılır' };
      case 'onceki-al': return { simge: 'download', ad: birlestir(`Teslim al: ${olc(bekleyen!, bekleyen!.miktar)}`, kaliteAdi(bekleyen!.kaliteDurumu)), alt: `${bekleyen!.kaynak.ad} yerinde hazır` };
      case 'gonder': return {
        simge: 'truck', ad: birlestir(`${depoda ? 'Sevkiyat alanına taşı' : 'Teslim et'}: ${olc(benim!, benim!.miktar)}`, kaliteAdi(benim!.kaliteDurumu)),
        alt: benim!.sonraki ? birlestir(benim!.sonraki.ad, `sırada OP ${String(benim!.sonraki.opNo)}`) : sonAdimYeriAdi(sonYer!),
      };
    }
  };
  const bekliyor = (e: KartEylemi): boolean => (e.tur === 'gonder' ? gonder.bekliyor : e.tur === 'onceki-al' ? cek.komut.isPending
    : (e.tur === 'al' || e.tur === 'al-ac') && al.komut.isPending && (al.komut.variables.ac?.isEmriId ?? null) === (e.tur === 'al' ? null : e.adim!.isEmriId));
  const dugme = (e: KartEylemi, ana: boolean) => {
    const m = metin(e, ana);
    return (
      <Dugme key={`${e.tur}-${String(e.adim?.isEmriId ?? 0)}`} className="tc-ke-dugme" tur={ana ? 'birincil' : 'ikincil'} simge={m.simge} yukleniyor={bekliyor(e)} disabled={al.komut.isPending || gonder.bekliyor || cek.komut.isPending} onClick={() => yap(e)}>
        <span className="tc-ke-dugme-yazi"><strong>{m.ad}</strong>{m.alt && <small>{m.alt}</small>}</span>
      </Dugme>
    );
  };
  const gonderilir = [...hal.ana, ...(hal.ikinci ? [hal.ikinci] : [])].some((e) => e.tur === 'gonder');
  const yerSecimi = gonderilir && sonYer && yerler.length > 1 && (
    <Secim etiket="Teslim yeri" value={konumDegeri(sonYer)} onChange={(e) => setSecilenYer(e.target.value)} secenekler={yerler.map((y) => ({ deger: konumDegeri(y), baslik: yerSecenegi(y) }))} />
  );
  const eksikler = malzemeler.filter((m) => !m.tasinan && !malzemeYetiyor(m));
  const gonderildi = giden && `Gönderildi: ${adetMetni(giden.yolda, olcu(giden) ?? {})} yolda${giden.sonraki ? `, ${giden.sonraki.ad} istasyonuna` : ''}. Alan taraf onaylayınca taşınır.`;
  const neden = hal.ana.length > 0 || emir.engel !== null ? hal.neden : (benim && (sonAdimMi(benim) && !depoda && kutu.data && !sonYer ? YER_YOK : sonrakiYokIletisi(benim))) ?? gonderildi ?? hal.neden;
  const duzeltilecek = gelenler.length + bekleyenler.length + (hal.hal === 'gonder' || hal.hal === 'suruyor' ? cikan.length : 0);
  const kimlikNo = c.tur === 'teslim' ? c.teslim.no : refakat?.etiket ?? c.parti?.etiket ?? '';
  const azAdet = emir.kartAdedi !== null && emir.kartAdedi < emir.adet;

  return (
    <article className="tc-ke" aria-label={`Malzeme kartı ${kimlikNo}`}>
      <header className="tc-ke-kimlik">
        <h2>{emir.parcaAd}</h2>
        <p><span className="tc-stok-mono">{emir.parcaNo}</span>{emir.revizyon && <span>Rev {emir.revizyon}</span>}</p>
        <p><Simge ad="tag" boyut="k" /><span className="tc-stok-mono">{kimlikNo}</span>
          <strong>{azAdet ? `kart ${miktarMetni(String(emir.kartAdedi))} / emir ${String(emir.adet)} adet` : `${String(emir.adet)} adet`}</strong></p>
      </header>
      <section className="tc-ke-op" data-hal={hal.hal} aria-label="Bu istasyondaki adım">
        <div className="tc-ke-op-bas">
          <span className="tc-ke-op-no"><small>OP</small>{adim.opNo}</span>
          <span className="tc-ke-op-ad"><strong>{adim.ad}</strong><small>{adim.istasyon!.ad}</small>
            <DurumHapi adim={adim} hal={hal} gelen={gelenler.length > 0 ? gelenMetni(gelenler, olcu) : null} bekledigi={bekleyen?.kaynak.ad ?? null} eksik={eksikler.length} /></span>
        </div>
        <Sayilar a={adim} giren={girenAdet(adim, elde)} cikan={sepetler.data ? adetToplami(sepetler.data.edilen, olcu) : null} bekleyen={adetToplami(cikan.filter((x) => x.koken === 'uretim' && x.depoda === undefined), olcu) ?? 0} />
        <Komsular adimlar={emir.adimlar} adim={adim} />
        {neden && <p className="tc-ke-neden" role="status">{neden}</p>}
      </section>
      {hal.ikinci && <div className="tc-ke-ikinci">{hal.ikinci.tur === 'gonder' && yerSecimi}{dugme(hal.ikinci, false)}</div>}
      <div className="tc-ke-sag">
        {isler.isError ? <p className="tc-stok-not" role="status">Malzemeler okunamadı.</p> : malzemeler.length > 0 && (
          <section className="tc-ke-bolum" aria-label="Malzemeler">
            <h3>Malzemeler</h3>
            <ul className="tc-ke-malzeme">
              {malzemeler.map((m) => <MalzemeSatiri key={`${String(m.malzemeId)}-${String(m.tasinan)}`} m={m} yolda={hal.hal === 'yolda'}
                iste={() => paneliAc({ sekme: 'iste', iste: { malzemeId: m.malzemeId, kod: m.kod, istasyonId, birAdet: m.birAdet, birim: m.birim, adet: eksikAdet(m), etiket: `OP ${String(adim.opNo)}` } })} />)}
            </ul>
          </section>
        )}
        <Rota adimlar={emir.adimlar} secili={adim} yerler={kartSatirlari} />
      </div>
      <div className="tc-ke-katlar">
        {duzeltilecek > 0 && (
          <AcilirBolum baslik="Sayı farklı ya da reddet" simge="edit">
            <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Sayı farklı ya da reddet">
              {gelenler.map((t) => <GelenTeslim key={`t-${String(t.id)}`} t={t} {...(c.tur === 'teslim' ? { bitti: kapat } : {})} />)}
              {bekleyenler.map((x) => <OncekiSepetSatiri key={`b-${String(x.kaynak.id)}-${satirAnahtari(x)}`} istasyonId={istasyonId} x={x} />)}
              {(hal.hal === 'gonder' || hal.hal === 'suruyor') && cikan.map((x) => <SepetSatiri key={`c-${satirAnahtari(x)}`} istasyonId={istasyonId} x={x} emirler={[]} emirli />)}
            </ul>
          </AcilirBolum>
        )}
        {refakat && zinciriOkur && <AcilirBolum baslik="Teslim geçmişi" simge="truck"><TeslimZinciri id={refakat.id} lotlu={refakat.partiId !== null} /></AcilirBolum>}
        {sepet && <AcilirBolum baslik="Taşıma sepeti" simge="cart">{sepet}</AcilirBolum>}
        {islemler && <AcilirBolum baslik="Kart, lot ve diğer işlemler" simge="tag"><div className="tc-stok-form">{islemler}</div></AcilirBolum>}
      </div>
      {hal.ana.length > 0 && <div className="tc-ke-eylem">{hal.ana[0]!.tur === 'gonder' && yerSecimi}{hal.ana.map((e) => dugme(e, true))}</div>}
      {kontrol.pencere}{al.onayPenceresi}{gonder.onayPenceresi}{cek.onayPenceresi}
    </article>
  );
}

// Durum kelimeleri ve renkleri terminalin iş kartıyla aynıdır (4696); süre son durum kaydından sayılır.
const CALISMA: Record<NonNullable<KartAdimi['calisma']>['durum'], { ton: RozetTonu; simge: SimgeAdi; metin: string }> = {
  calisiyor: { ton: 'tamam', simge: 'play', metin: 'Çalışıyor' }, durakli: { ton: 'uyari', simge: 'pause', metin: 'Duraklatıldı' }, durdu: { ton: 'hata', simge: 'stop', metin: 'Duruş' },
};
function DurumHapi({ adim, hal, gelen, bekledigi, eksik }: { adim: KartAdimi; hal: KartHali; gelen: string | null; bekledigi: string | null; eksik: number }) {
  if (gelen !== null) return <Rozet ton="uyari">{gelen} sana yolda</Rozet>;
  if (adim.durum === 'calisiyor') {
    const x = CALISMA[adim.calisma?.durum ?? 'calisiyor'];
    return <Rozet ton={x.ton}><Simge ad={x.simge} boyut="k" /> {x.metin}{adim.calisma?.an ? <> <GecenSure an={adim.calisma.an} /></> : null}</Rozet>;
  }
  if (adim.durum === 'tamam') return <Rozet ton="tamam">Bu adım bitti</Rozet>;
  if (hal.hal === 'bekleyen') return <Rozet ton="uyari">Parça {bekledigi ?? 'önceki istasyonda'} hazır</Rozet>;
  if (hal.hal === 'hazir') return eksik > 0 ? <Rozet ton="uyari">{eksik} malzeme eksik</Rozet> : hal.neden === null ? <Rozet ton="bilgi">Başlamaya hazır</Rozet> : <Rozet ton="uyari">Malzeme burada değil</Rozet>;
  return <Rozet ton="pasif">Başlamadı</Rozet>;
}
const iki = (n: number): string => String(n).padStart(2, '0');
function GecenSure({ an }: { an: string }) {
  const [simdi, setSimdi] = useState(Date.now);
  useEffect(() => { const z = window.setInterval(() => setSimdi(Date.now()), 1000); return () => window.clearInterval(z); }, []);
  const s = Math.max(0, Math.floor((simdi - Date.parse(an)) / 1000));
  return <span className="tc-stok-mono" title="Bu durumda geçen süre">{iki(Math.floor(s / 3600))}:{iki(Math.floor(s / 60) % 60)}:{iki(s % 60)}</span>;
}

function Sayilar({ a, giren, cikan, bekleyen }: { a: KartAdimi; giren: number | null; cikan: number | null; bekleyen: number }) {
  const kalan = a.kalan, toplam = cubukToplami(a);
  const pay = (n: number): string => `${String(toplam > 0 ? Math.min(100, (100 * n) / toplam) : 0)}%`;
  const hucre = (ad: string, n: number | null, ton?: 'iyi' | 'hata') => <div data-ton={ton}><dt>{ad}</dt><dd>{n ?? '—'}</dd></div>;
  return (
    <div className="tc-ke-sayilar">
      <dl>{hucre('Giren', giren)}{hucre('Biten', a.biten, 'iyi')}{hucre('Hatalı', a.hatali, a.hatali > 0 ? 'hata' : undefined)}{hucre('Çıkan', cikan)}</dl>
      <svg className="tc-ke-cubuk" role="img" aria-label={`${String(a.hedef)} adedin ${String(a.biten)} adedi bitti`} preserveAspectRatio="none">
        <rect width="100%" height="100%" /><rect data-ton="iyi" width={pay(a.biten)} height="100%" /><rect data-ton="hata" x={pay(a.biten)} width={pay(a.hatali)} height="100%" />
      </svg>
      <p><strong>{kalan === 0 ? 'Kalan yok' : `${String(kalan)} kaldı`}</strong>{bekleyen > 0 && <span>{bekleyen} biten teslim bekliyor</span>}</p>
    </div>
  );
}

function Komsular({ adimlar, adim }: { adimlar: readonly KartAdimi[]; adim: KartAdimi }) {
  const i = adimlar.indexOf(adim), onceki = adimlar[i - 1], sonraki = adimlar[i + 1];
  if (!onceki && !sonraki) return null;
  return (
    <p className="tc-ke-komsu">
      {onceki && <span><small>Önce</small> OP {onceki.opNo} · {onceki.durum === 'tamam' ? 'bitti' : `${String(onceki.biten)}/${String(onceki.hedef)}`}</span>}
      {sonraki && <span><small>Sonra</small> OP {sonraki.opNo} {sonraki.ad}</span>}
    </p>
  );
}

// Eksik malzemenin kaç parçalık olduğu; bir adetliği bilinmiyorsa null (miktar elle yazılır).
const eksikAdet = (m: IsMalzemesi): number | null => (Number(m.birAdet) > 0 ? Math.ceil((Number(m.gereken) - eldekiMalzeme(m)) / Number(m.birAdet) - 1e-9) : null);
function MalzemeSatiri({ m, yolda, iste }: { m: IsMalzemesi; yolda: boolean; iste: () => void }) {
  const olcu = girdiOlcusu(m);
  const eksik = malzemeYetiyor(m) ? 0 : Number(m.gereken) - eldekiMalzeme(m);
  const istendi = m.istek !== null && m.istek.durum !== 'teslim' && m.istek.durum !== 'iptal';
  const durum = eksik === 0 ? 'Hepsi burada' : m.tasinan && yolda ? 'Sana yolda'
    : birlestir(`${adetMetni(String(Math.round(eksik * 1000) / 1000), olcu)} eksik`, istendi ? 'istendi' : !m.tasinan && m.yerler.length > 0 ? 'depoda var' : null);
  return (
    <li data-eksik={eksik > 0 ? '' : undefined}>
      <Simge ad={eksik === 0 ? 'check' : m.tasinan && yolda ? 'truck' : 'alert'} />
      <span><strong>{m.tasinan ? 'Önceki adımın parçası' : m.ad ?? m.kod ?? `Malzeme #${String(m.malzemeId)}`}</strong><small>{durum}</small></span>
      <b>{adetSayisi(String(eldekiMalzeme(m)), olcu)}<small> / {adetSayisi(m.gereken, olcu)}</small></b>
      {eksik > 0 && !m.tasinan && !istendi && <Dugme aria-label={`İste: ${m.ad ?? m.kod ?? ''}`} onClick={iste}>İste</Dugme>}
    </li>
  );
}

function Rota({ adimlar, secili, yerler }: { adimlar: readonly KartAdimi[]; secili: KartAdimi; yerler: readonly { istasyonId: number | null; miktar: string; yolda: string; birim: string | null; birAdet?: number | undefined }[] }) {
  return (
    <section className="tc-ke-bolum" aria-label="Rota ve parça nerede">
      <h3>Rota ve parça nerede</h3>
      <ol className="tc-ke-rota">
        {adimlar.map((a) => {
          // Aynı istasyonda birden çok adım varsa parçanın hangi adımda durduğu satırdan bilinmez; yer yalnız o istasyonun ilk açık adımında yazar.
          const sahibi = adimlar.find((x) => x.istasyon?.id === a.istasyon?.id && x.durum !== 'tamam') ?? adimlar.findLast((x) => x.istasyon?.id === a.istasyon?.id);
          const yer = a.istasyon !== null && sahibi === a ? yerMetni(yerler.filter((y) => y.istasyonId === a.istasyon!.id)) : null;
          return (
            <li key={a.isEmriId} data-durum={a.durum === 'tamam' ? 'bitti' : a.durum === 'calisiyor' ? 'suruyor' : 'sonra'} {...(a === secili ? { 'aria-current': 'step' as const } : {})}>
              <span className="tc-ke-rota-no">{a.durum === 'tamam' && <Simge ad="check" boyut="k" />}{a.opNo}</span>
              <span className="tc-ke-rota-ad"><strong>{a.ad}</strong><small>{a.fason ? 'Fason' : a.istasyon?.ad ?? '—'}</small></span>
              <span className="tc-ke-rota-sayi"><b>{a.biten}<small> / {a.hedef}</small></b>
                {yer?.burada != null && <span className="tc-ke-yer"><Simge ad="box" boyut="k" /> {yer.burada} burada</span>}
                {yer?.yolda != null && <span className="tc-ke-yer"><Simge ad="truck" boyut="k" /> {yer.yolda} yolda</span>}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// Okutma cevabı ilk değerdir (ek istek yok); stok komutları önbelleği yenileyince aynı kod yeniden çözülür ve ekran yeni durumu gösterir.
// Anahtar her açılışta ayrıdır: aynı kart yeniden okutulunca önceki açılışın eski cevabı gösterilmez.
let acilis = 0;
export function useGuncelOkutma(kod: string, ilk: OkutCozCevabi, etkin: boolean): { cevap: OkutCozCevabi; hata: boolean; yenile: () => void } {
  const [sira] = useState(() => ++acilis);
  const q = useQuery({
    queryKey: [...anahtarlar.hepsi, 'kart-okutma', sira], queryFn: () => api.get<OkutCozCevabi>(`/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`),
    enabled: etkin, retry: false, staleTime: Infinity, gcTime: 0, refetchInterval: 60_000, initialData: ilk,
  });
  return { cevap: q.data, hata: q.isError, yenile: () => { void q.refetch(); } };
}
