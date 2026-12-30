import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { EMIR_TURU_ADLARI, YENI_KAYIT_TUR_ADLARI, yeniKayitTuruMu } from '#paylasilan/sozlesme/emir-turleri.ts';
import type { AcilisSecenekleri, EmirRevizyonu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UrunRevizyonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { AramaliAlan, Dugme, DurumKutusu, FormBolmesi, FormKarti, Girdi, IsaretKutusu, KayitHatasi, OzetliForm, Pencere, Secim, Simge, Tablo, useIzgaraListesi, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { AcilisDersSeridi, useAcilisDersleri } from '../../../uretim-emirleri/disari.ts';
import { sayi, tarih } from '../bicim.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { RR_ANAHTARI, usePatlatmaOnizlemesi, type RrDurumu } from '../veri.ts';
import { oneriAdaylari, oneriDegerleri, teslimBagsizMi, type OneriAdayi } from './oneri.ts';
import { altEmirRotalari, altEmirTeslimleri, altEmirTurleri, BolmePaneli, bolmeSonucu, bosBolme, type BolmeDurumu, type PartiRotaKaynagi } from './Bolme.tsx';
import { bosCokKatman, CokKatmanPaneli, type CokKatmanSecimi } from './CokKatman.tsx';
import { EmirAyrintisi, PlanHucresi } from './EmirAyrintisi.tsx';
import { SIPARISSIZ_PROJE } from '../../kopru.ts';
import { PROJESIZ_ACMA, projeSecenekleri, satirAltMetni, SecimOzeti } from './ProjeSecimi.tsx';
import { revizyonSecenegi, revMetni, useParcaRevizyonlari } from './ParcaRevizyonu.tsx';
import { bolmeMetni, yeniEmirHatalari, yeniEmirOzeti, type YeniEmirAlani, type YeniEmirHatalari } from './yeni-emir-ozeti.ts';
import { planMetni, tamponRozeti, turAdi } from './gorunum.ts';
import { acilanEmir, guncelSurum, useEmirKomutu } from './komut.ts';
import {
  aramaUyar, bugun, DURUM_ADI, DURUM_SUZGECLERI, durumAdi, durumGosterimi, durumUyar, emirAdimlari, emirAgaci, ilerleme, isGunuEkle, miktarOku, ONCELIK_ADI, planOzeti, planSirasi, seritNo, uretilirMi, cokKatmanGonderimi, yururlukteRevizyonId, emirRotasi, tekRotaMetni, bolmeTurRotasi, yeniEmirAnaRotasi, anaRotaMetni, ustKayitOzeti,
  type DurumSuzgeci, type Emir,
} from './kurallar.ts';

const PROJELER_YOLU = '/projeler';
const TUR_SECENEKLERI = YENI_KAYIT_TUR_ADLARI.map(([deger, baslik]) => ({ deger, baslik }));

const URUN_ONEKI = 'urun:';

// Emrin ana yeri Üretim Emirleri'dir (3003 a): burada rotanın emirleri salt okunur görünür; açma ve işlemler oradadır. Açabilen kişiye
// "Yeni üretim emri" Üretim Emirleri'nin açma penceresini götürür, ürün seçili gelir.
const UE_YENI = '/uretim-emirleri?yeni=1';
const ueYeniAdresi = (urun: string | null) => (urun === null ? UE_YENI : `${UE_YENI}&urun=${encodeURIComponent(urun)}`);

const saltOkunur = (y: EkranOzellikleri['yetki']): EkranOzellikleri['yetki'] => ({
  ...y, yaz: false, rotaYaz: false, rotaGonder: false, rotaTaslakAc: false, rotaSureKabul: false, rotaOnayla: false, rotaEmreKopyala: false,
  emirAc: false, emirRotasizAc: false, emirDuzenle: false, emirAdimYaz: false, emirBol: false, emirPlanaAl: false, emirBeklet: false, emirIptal: false, stokStatuDegistir: false, stokSayim: false, stokGiris: false,
  istasyonYaz: false, kisiYaz: false, planYaz: false, maliyetYaz: false, herhangiYazma: false,
});

export function UretimEmirleri({ veri, yetki: tamYetki, git, kimlik }: EkranOzellikleri) {
  const d = veri.durum;
  const yetki = saltOkunur(tamYetki);
  const yonlen = useNavigate();
  const [durumSuzgeci, setDurumSuzgeci] = useState<DurumSuzgeci>('aktif');
  const [turSuzgeci, setTurSuzgeci] = useState('tum');
  const [arama, setArama] = useAdresAramasi();
  // Ürün ve rotalar'dan gelen "urun:<id>" yeni emir formunu o ürünle açar; ürün ve emir kimlikleri ayrı sayaçtır, çıplak kimlik emirdir.
  const yeniUrun = kimlik?.startsWith(URUN_ONEKI) ? kimlik.slice(URUN_ONEKI.length) : null;
  const kap = useRef<HTMLDivElement>(null);
  const komut = useEmirKomutu();
  const emirler = useMemo(() => d.emirler?.orders ?? [], [d.emirler]);
  const acabilir = tamYetki.oku && (tamYetki.emirRotasizAc || tamYetki.rotaEmreKopyala);
  // "Ürün ve rotalar"dan gelen "Üretim emri oluştur" emri açma penceresine gider.
  useEffect(() => { if (yeniUrun !== null && acabilir) void yonlen(ueYeniAdresi(yeniUrun), { replace: true }); }, [yeniUrun, acabilir]);

  const urunBul = (o: Emir) => d.items?.find((i) => i.id === o.itemId) ?? null;
  const turUyar = (o: Emir) => turSuzgeci === 'tum' || o.tur === turSuzgeci;
  const sira = useMemo(() => new Map(planSirasi(d).map((o, i) => [o.id, i])), [d]);
  const satirlar: EmirSatiri[] = emirAgaci(emirler, (o) => turUyar(o) && durumUyar(o, durumSuzgeci) && aramaUyar(o, urunBul(o), arama));
  const sutunlar = useMemo(() => emirSutunlari(d, sira), [d, sira]);
  const siraDegeri = useMemo(() => siraDegerleri(d), [d]);
  const izgara = useIzgaraListesi({ anahtar: 'recete-rota-uretim-emirleri', sutunlar, satirlar, siraDegeri });
  // Ayrıntının açık durumu tablonundur; başka bölümden seçilerek gelen emir (kimlik), alt emre geçiş ve "Ayrıntıyı kapat" satırın
  // kendi aç-kapa düğmesine basar. Tablo açık satırı dışarıdan almaz; böylece ortak tabloya dokunulmaz.
  const satiriAc = (id: string, ac: boolean): boolean => {
    const satir = [...(kap.current?.querySelectorAll<HTMLTableRowElement>('tr[data-satir]') ?? [])].find((t) => t.dataset.satir === id);
    const dugme = satir?.querySelector<HTMLButtonElement>('.tc-tablo-ac-dugme');
    if (!dugme) return false;
    if ((dugme.getAttribute('aria-expanded') === 'true') !== ac) dugme.click();
    return true;
  };
  const ilkAcilan = useRef(false);
  useEffect(() => {
    if (ilkAcilan.current || yeniUrun !== null || kimlik === null || !d.emirler) return;
    ilkAcilan.current = satiriAc(kimlik, true);
  });

  if (!d.emirler) {
    return (
      <div className="tc-rry-bolum tc-rr3" data-parca="R3">
        <DurumKutusu
          durum="bos"
          mesaj="Üretim emirlerine erişiminiz yok: emirler Üretim Emirleri sayfasının verisidir ve oradaki okuma yetkisi sizde yok. Yetki için yöneticiye başvurun."
        />
      </div>
    );
  }

  // Tür listesinde yalnız emri olan türler (ve seçili olan) çıkar; sayı açılır listenin metnindedir.
  const turSayisi = (t: string) => emirler.filter((o) => t === 'tum' || o.tur === t).length;
  const turSecenekleri = [
    { deger: 'tum', baslik: `Tüm türler (${String(turSayisi('tum'))})` },
    ...Object.keys(EMIR_TURU_ADLARI).filter((t) => turSayisi(t) > 0 || t === turSuzgeci).map((t) => ({ deger: t, baslik: `${turAdi(t)} (${String(turSayisi(t))})` })),
  ];

  return (
    <div className="tc-rry-bolum tc-rr3" data-parca="R3">
      <p className="tc-rr3-ipucu tc-rr3-ipucu-simge">
        <Simge ad="help" boyut="k" />Emirler Üretim Emirleri sayfasında açılır ve yönetilir; burada salt okunur görünür. Terminaldeki iş ilerleme olarak görünür.
      </p>
      {komut.uyari && (
        <div className="tc-rr3-uyari-kutu" role="alert">
          <b>{komut.uyari.eskiSurum ? 'Emir başka yerde değişti.' : 'İşlem yapılamadı.'}</b>
          <span>{komut.uyari.metin}{komut.uyari.eskiSurum ? ' Ekran güncel emirle yenilendi; işlemi yeniden yapın.' : ''}</span>
          <Dugme onClick={komut.uyariKapat}>Tamam</Dugme>
        </div>
      )}
      <div className="tc-rr3-suzgec">
        <span className="tc-rr3-seg" role="group" aria-label="Durum">
          {DURUM_SUZGECLERI.map((s) => (
            <button key={s.deger} type="button" aria-pressed={durumSuzgeci === s.deger} onClick={() => { setDurumSuzgeci(s.deger); }}>
              <span className="tc-rr3-seg-uzun">{s.baslik}</span>
              {s.kisa !== s.baslik && <span className="tc-rr3-seg-kisa" aria-hidden="true">{s.kisa}</span>}
              {' '}<small>{emirler.filter((o) => turUyar(o) && durumUyar(o, s.deger)).length}</small>
            </button>
          ))}
        </span>
        <Secim etiket="Tür" value={turSuzgeci} secenekler={turSecenekleri} onChange={(o) => { setTurSuzgeci(o.target.value); }} />
        <Girdi etiket="Ara" type="search" placeholder="Emir no, ürün ya da not" value={arama} onChange={(o) => { setArama(o.target.value); }} />
        {acabilir && (
          <Dugme tur="birincil" simge="plus" onClick={() => { void yonlen(UE_YENI); }}>Yeni üretim emri</Dugme>
        )}
      </div>
      {(durumSuzgeci === 'tamam' || durumSuzgeci === 'tum') && (
        <p className="tc-rr3-ipucu tc-rr3-ipucu-simge">
          <Simge ad="clock" boyut="k" />Kapanan emirlerden son 30 gündekiler ve plandakiler görünür; daha eskiler <Link to="/uretim-emirleri">Üretim Emirleri</Link> sayfasının biten listesindedir.
        </p>
      )}
      {/* 4101-1 (3 b): emirler ortak tabloda (sütun süzgeci, sıralama, Görünüm, CSV; telefonda kayıt kartı); ayrıntı satırın altında açılır. */}
      <div ref={kap} className="tc-rr3-tablo">
        <Tablo
          etiket="Üretim emirleri" kip="kayit" serit={(s) => durumGosterimi(s.emir).ton} sutunlar={sutunlar} satirlar={izgara.satirlar}
          satirAnahtari={(s) => s.emir.id}
          ayrinti={(s) => (
            <EmirAyrintisi durum={d} emir={s.emir} yetki={yetki} git={git} komut={komut} emirAc={(id) => { satiriAc(id, true); }} kapat={() => { satiriAc(s.emir.id, false); }} />
          )}
          bosMesaj={izgara.suzuluyor ? 'Sütun süzgeciyle eşleşen emir yok' : 'Bu süzgeçte emir yok.'}
          bosEylem={izgara.suzuluyor ? <Dugme simge="x" onClick={izgara.suzgeciTemizle}>Süzgeci temizle</Dugme> : undefined}
          siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
          arac={{ gorunum: izgara.gorunum, csv: { ad: 'recete-rota-uretim-emirleri', satirlar: izgara.satirlar } }}
        />
      </div>
    </div>
  );
}

interface EmirSatiri { emir: Emir; derinlik: number }

const gecikiyorMu = (d: RrDurumu, o: Emir): boolean => {
  const ozet = planOzeti(d, d.planYerlesim, o, d.planCanli);
  return ozet.tur === 'planlanamiyor' || (ozet.tur === 'plan' && ozet.gecikiyor);
};

// Ekrandaki metin sıraya uymayan sütunların sıra değeri: ilerleme yüzdesi, planın bitişi (ISO), termin (ISO gün), adet sayısı.
function siraDegerleri(d: RrDurumu): Readonly<Record<string, (s: EmirSatiri) => string | number | null>> {
  return {
    adet: (s) => s.emir.qty,
    ilerleme: (s) => { const il = ilerleme(d, s.emir); return il.toplam ? il.biten / il.toplam : null; },
    planBitis: (s) => { const o = planOzeti(d, d.planYerlesim, s.emir, d.planCanli); return o.tur === 'plan' ? o.bitis : null; },
    termin: (s) => s.emir.due,
  };
}

// Sütunlar: emir ve malzeme kimliği önde, sonra ilerleme, plan, durum ve termin (Üretim Emirleri tablosunun sırası). Alt emir girintiyle
// ve simgeyle ana emrinin altında durur; sıralama seçilince ağaç sırası bırakılır.
function emirSutunlari(d: RrDurumu, sira: ReadonlyMap<string, number>): Sutun<EmirSatiri>[] {
  const urunBul = (o: Emir) => d.items?.find((i) => i.id === o.itemId) ?? null;
  return [
    {
      anahtar: 'no', baslik: 'Emir no', sirala: true, mono: true, kirilmaz: true, csv: (s) => s.emir.no,
      hucre: ({ emir: o, derinlik }) => (
        <span className="tc-rr3-no-hucre" data-derinlik={derinlik > 0 ? String(Math.min(derinlik, 3)) : undefined} data-gec={gecikiyorMu(d, o) ? '' : undefined}
          data-serit={sira.has(o.id) ? String(seritNo(sira.get(o.id) ?? 0)) : undefined}>
          {derinlik > 0 && <Simge ad={o.kol ? 'route' : 'layers'} boyut="k" />}
          <b title={o.no}>{o.no}</b>
          {o.priority <= 2 && <span className="tc-rr3-oncelik" data-oncelik={String(o.priority)}>{ONCELIK_ADI[o.priority] ?? ''}</span>}
        </span>
      ),
    },
    { anahtar: 'malzemeNo', baslik: 'Malzeme no', sirala: true, mono: true, kirilmaz: true, hucre: (s) => urunBul(s.emir)?.code ?? null, csv: (s) => urunBul(s.emir)?.code ?? null },
    { anahtar: 'malzemeAdi', baslik: 'Malzeme adı', sirala: true, kes: true, kartTamSatir: true, hucre: (s) => urunBul(s.emir)?.name ?? null, csv: (s) => urunBul(s.emir)?.name ?? null },
    // Durum ad'dan hemen sonra: 1280'de kesilmeden, 768'de kaydırmadan görünür (Üretim Emirleri listesindeki sıra).
    {
      anahtar: 'durum', baslik: 'Durum', sirala: true, kartRozet: true,
      hucre: (s) => <span className="tc-rr3-durum" data-durum={s.emir.status} data-ton={durumGosterimi(s.emir).ton}>{durumAdi(s.emir)}</span>,
      csv: (s) => durumAdi(s.emir),
    },
    {
      anahtar: 'adet', baslik: 'Adet', sirala: true, hizala: 'sag', mono: true, kirilmaz: true,
      // 4282: üst kayıt üretmez; adet yerine partileri ("2 parti, 100 adet").
      hucre: (s) => {
        const u = ustKayitOzeti(d.emirler?.orders ?? [], s.emir);
        return u === null ? `${sayi(s.emir.qty)} ${urunBul(s.emir)?.unit ?? ''}`.trim() : `${String(u.parti)} parti, ${sayi(u.adet)} ${urunBul(s.emir)?.unit ?? 'adet'}`;
      },
      csv: (s) => s.emir.qty,
    },
    {
      anahtar: 'ilerleme', baslik: 'İlerleme', sirala: true, kirilmaz: true,
      hucre: (s) => {
        const il = ilerleme(d, s.emir);
        const yuzde = il.toplam ? Math.round((il.biten / il.toplam) * 100) : s.emir.status === 'tamam' ? 100 : 0;
        return (
          <span className="tc-rr3-ilerleme">
            <progress max={100} value={yuzde} aria-label={`İlerleme ${String(il.biten)}/${String(il.toplam)}`} />
            <small>{il.toplam ? `${String(il.biten)}/${String(il.toplam)}` : ''}</small>
          </span>
        );
      },
      csv: (s) => { const il = ilerleme(d, s.emir); return il.toplam ? `${String(il.biten)}/${String(il.toplam)}` : null; },
    },
    {
      anahtar: 'planBitis', baslik: 'Plan bitiş', sirala: true,
      hucre: (s) => {
        const ozet = planOzeti(d, d.planYerlesim, s.emir, d.planCanli);
        const plan = planMetni(ozet);
        return (
          <span className="tc-rr3-plan-hucre">
            <PlanHucresi plan={plan} tampon={tamponRozeti(ozet)} />
            {plan.alt && <small className="tc-rr3-plan-alt" data-ton={plan.altTon ?? undefined} title={plan.alt}>{plan.alt}</small>}
          </span>
        );
      },
      csv: (s) => planMetni(planOzeti(d, d.planYerlesim, s.emir, d.planCanli)).metin,
    },
    { anahtar: 'termin', baslik: 'Termin', sirala: true, mono: true, kirilmaz: true, hucre: (s) => (s.emir.due ? tarih(s.emir.due) : null), csv: (s) => s.emir.due },
    { anahtar: 'tur', baslik: 'Tür', sirala: true, kartta: false, hucre: (s) => turAdi(s.emir.tur), csv: (s) => turAdi(s.emir.tur) },
    {
      anahtar: 'rota', baslik: 'Rota', sirala: true, kartta: false,
      hucre: (s) => {
        const rev = s.emir.rev === null ? null : d.routeRevs?.find((r) => r.id === s.emir.rev) ?? null;
        const parca = revMetni(s.emir.parcaRev);
        return [rev ? `Rota ${rev.no}${rev.status === 'yururlukte' ? '' : ', eski rota'}` : null, parca].filter(Boolean).join(' · ') || null;
      },
    },
  ];
}

// K19 a: bugünden önceki teslim uyarı ve onayla açılır, engellenmez. İki değer de ISO gün ("2026-11-02"); boş ya da bozuk teslim geçmiş sayılmaz.
export const gecmisTeslimMi = (teslim: string, bugunGun: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(teslim) && teslim < bugunGun;

// 3438 a: sipariş kalemindeki uyarıyla aynı sözcükler. Etiketi olmayan kartta kod yerine "Bu kartın revizyonu" denir.
export const eskiRevizyonUyarisi = (kod: string | null, r: EmirRevizyonu): string => {
  const secilen = r.etiket !== null && kod !== null ? `${kod} (${r.etiket})` : 'Bu kartın revizyonu';
  const yururlukteki = `${r.yururluktekiKodu}${r.yururluktekiEtiketi ? ` (${r.yururluktekiEtiketi})` : ''}`;
  return `${secilen} yürürlükte değil; yürürlükteki ${yururlukteki}. Emri eski revizyonla açmak için gerekçe yazın. Sipariş kaleminden açılıyorsa gerekçe gerekmez.`;
};

interface ProjeSecimi { projeId: number | null; satirId: number | null; partiId: number | null }
const BOS_PROJE_SECIMI: ProjeSecimi = { projeId: null, satirId: null, partiId: null };
// Seçenek telefonda kesilmesin diye kısa: sipariş no yalnız projede birden çok sipariş varsa yazılır; ayrıntı Miktar ipucundadır.
const satirSecenegi = (x: AcilisSecenekleri['projeler'][number]['satirlar'][number], adaylar: readonly OneriAdayi[], tekSiparis: boolean): string => {
  const a = adaylar.find((y) => y.satirId === x.id);
  return [
    tekSiparis ? `Satır ${String(x.satirNo)}` : `${x.siparisNo} / ${String(x.satirNo)}`,
    a === undefined ? `${x.adet} adet` : `kalan ${String(a.kalan)}`,
    x.termin === null ? null : tarih(x.termin),
  ].filter(Boolean).join(' · ');
};

interface YeniFormDurumu { urun: string; miktar: string; baslangic: string; teslim: string; oncelik: string; durum: 'serbest' | 'taslak'; tur: string; not: string; rezerve: boolean; rota: string; revizyonGerekcesi: string; parcaRev: string }

export function YeniEmirFormu({ durum: d, yetki, komut, acildi, git, vazgec, ilkUrun, ilkTur = null, ilkAdet = null, ilkRota = null }: {
  durum: RrDurumu; yetki: EkranOzellikleri['yetki']; komut: ReturnType<typeof useEmirKomutu>; acildi: (id: string) => void; git: EkranOzellikleri['git'];
  vazgec?: () => void;
  ilkUrun: string | null; ilkTur?: string | null; ilkAdet?: string | null; ilkRota?: string | null;
}) {
  // Emir yalnız mamul ya da yarı mamule açılır; rotası olan emre kopyalanır (rota.emre-kopyala), rotası olmayan rotasız açılır
  // (uretim-emirleri.rotasiz-ac). İşlemi olmayan yolun ürünü listede yoktur.
  const urunler = useMemo(() => (d.items ?? [])
    .filter((i) => uretilirMi(d, i.id) ? yetki.rotaEmreKopyala : (i.type === 'mamul' || i.type === 'yari') && yetki.emirRotasizAc)
    // Rotalı ürün önce gelir: seçim listesinin başı emri açılabilen üründür (B-2500-6).
    .sort((a, b) => Number(uretilirMi(d, b.id)) - Number(uretilirMi(d, a.id)) || Number(b.type === 'mamul') - Number(a.type === 'mamul')), [d, yetki]);
  const tatiller = d.cal.holidays;
  const ilk = isGunuEkle(bugun(), 0, tatiller);
  const acilisTuru = ilkTur !== null && yeniKayitTuruMu(ilkTur) ? ilkTur : 'seri';
  // 4924: ürün ve miktar yalnız çağıran verdiyse (sipariş, öneri) dolu gelir; kendiliğinden dolu gelen ürünle yanlış emir açılıyordu.
  const [f, setF] = useState<YeniFormDurumu>({
    urun: ilkUrun !== null && urunler.some((u) => u.id === ilkUrun) ? ilkUrun : '', miktar: ilkAdet !== null && /^\d+$/.test(ilkAdet) ? ilkAdet : '', baslangic: ilk, teslim: isGunuEkle(ilk, 9, tatiller), oncelik: '3', durum: 'serbest',
    tur: acilisTuru, not: '', rezerve: true, rota: ilkRota !== null && /^\d+$/.test(ilkRota) ? ilkRota : '', revizyonGerekcesi: '', parcaRev: '',
  });
  // 3657: miktar ve teslim önerisi; elle değiştirilen alan öneriyle ezilmez. Birden çok aday satırda kullanıcı seçene kadar öneri yoktur.
  // 4283: proje, sipariş satırı ve üretim çeşidi formda seçilir; köprü pencere açmadan bu seçimle gönderir.
  const [ps, setPs] = useState<ProjeSecimi>(BOS_PROJE_SECIMI);
  const [elle, setElle] = useState({ miktar: ilkAdet !== null && /^\d+$/.test(ilkAdet), teslim: false });
  const [bolme, setBolme] = useState<BolmeDurumu>(bosBolme(true));
  const [cok, setCok] = useState<CokKatmanSecimi>(bosCokKatman);
  // 3843: miktar alanı odaktayken yarı mamul uyarısı odak anındaki adetle kalır; her tuşta değişip yeniden okunmaz.
  const [odaktakiMiktar, setOdaktakiMiktar] = useState<string | null>(null);
  const [hatalar, setHatalar] = useState<YeniEmirHatalari>({});
  const [hataNo, setHataNo] = useState(0);
  // null: bölüm kendi kararıyla açık ya da kapalı; kişi açıp kapattıysa onun dediği kalır.
  const [bolmeAcik, setBolmeAcik] = useState<boolean | null>(null);
  const [bolmeHatasi, setBolmeHatasi] = useState<{ no: number; ileti: string } | null>(null);
  // Kilit ilk istekten son isteğe dek sürer: emir açıldıktan sonra bölme ve not onayı ayrı isteklerdir, arada basılan düğme
  // ikinci emri açardı. Düğmenin kapalı hâli ancak yeniden çizimde geldiği için ayrıca ref tutulur.
  const kilit = useRef(false);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [gecmisSorusu, setGecmisSorusu] = useState(false);
  // Proje şartı form açıkken bilinsin (B-2502-3): ürün ve türün açık projesi yoksa emir gönderimde değil burada durur. Okunamazsa
  // form eskisi gibi çalışır; şartı açılışta sahibi yine denetler.
  const malzemeNo = Number(f.urun);
  const acilis = useQuery({
    queryKey: [...RR_ANAHTARI, 'acilis-secenekleri', malzemeNo, f.tur] as const,
    enabled: Number.isInteger(malzemeNo) && malzemeNo > 0,
    queryFn: () => api.get<AcilisSecenekleri & { rotasizAcik?: boolean }>(`/adimli-emirler/acilis-secenekleri?malzemeNo=${String(malzemeNo)}&emirTuru=${encodeURIComponent(f.tur)}`),
  });
  const dersler = useAcilisDersleri(Number.isInteger(malzemeNo) && malzemeNo > 0 ? malzemeNo : null);
  const projeler = acilis.data?.projeZorunlu === true ? acilis.data.projeler : [];
  const proje = projeler.find((p) => p.id === ps.projeId) ?? (projeler.length === 1 ? projeler[0] : undefined);
  const satirSorulur = (proje?.satirlar.length ?? 0) > 1;
  const tekSiparis = new Set(proje?.satirlar.map((x) => x.siparisNo)).size <= 1;
  const satir = proje === undefined ? undefined : satirSorulur ? proje.satirlar.find((x) => x.id === ps.satirId) : proje.satirlar[0];
  const partiler = satir?.partiler ?? [];
  const parti = partiler.find((x) => x.id === ps.partiId);
  // Parti seçilince emrin türü partinin üretim çeşididir (3244 b); rota ve bölme bu türle hesaplanır.
  const tur = parti?.emirTuru ?? f.tur;
  // 3247 a: ürünün rotaları; birden çok rota varsa form "Rota" alanını gösterir.
  const urunNo = Number(f.urun);
  const rotalar = useQuery({
    queryKey: [...RR_ANAHTARI, 'urun-rotalari', urunNo] as const,
    enabled: yetki.rotaEmreKopyala && uretilirMi(d, f.urun) && Number.isInteger(urunNo) && urunNo > 0,
    queryFn: () => api.get<UrunRevizyonlariCevabi>(`/rota/urunler/${String(urunNo)}`),
  });
  const rotaSecimi = emirRotasi(rotalar.data, tur, turAdi(tur), f.rota);
  // 1476-F: çok katmanlı seçim yalnız emri rotadan açabilene ve rotalı alt parçası olan ürüne görünür (önizleme sunucudan).
  const kokRevizyon = rotaSecimi === null ? yururlukteRevizyonId(d, f.urun) : rotaSecimi.revizyonId;
  const onizleme = usePatlatmaOnizlemesi(kokRevizyon, yetki.rotaEmreKopyala && uretilirMi(d, f.urun)).data;
  const cokKatmanVar = onizleme !== undefined && onizleme.kokRevizyon.id === kokRevizyon && (onizleme.ileti !== null || onizleme.dugumler.length > 1);
  const cokAcik = cokKatmanVar && cok.acik && onizleme.ileti === null && onizleme.engel === null;
  // 3755: parça (çizim) revizyonu kartın Belge Merkezi çiziminden; elle seçilmediyse yayındaki. Rota çizimi farklıysa uyarı, engel değil.
  const parca = useParcaRevizyonlari(Number.isInteger(urunNo) && urunNo > 0 ? urunNo : null, uretilirMi(d, f.urun) ? kokRevizyon : null).data;
  const parcaSecili = f.parcaRev !== '' ? f.parcaRev : parca?.varsayilanRevizyonId == null ? '' : String(parca.varsayilanRevizyonId);
  const parcaUyarisi = parca?.revizyonlar.find((r) => String(r.revizyonId) === parcaSecili)?.rotaUyarisi ?? null;
  const hatayiSil = (...alanlar: YeniEmirAlani[]) => { setHatalar((h) => Object.fromEntries(Object.entries(h).filter(([k]) => !alanlar.includes(k as YeniEmirAlani)))); };
  const yaz = (alan: Partial<YeniFormDurumu>) => { setF({ ...f, ...alan }); hatayiSil(...(Object.keys(alan) as YeniEmirAlani[])); };
  const bolmeYaz = (b: BolmeDurumu) => { setBolme(b); setBolmeHatasi(null); };
  const projeYok = acilis.data?.projeZorunlu === true && acilis.data.projeler.length === 0;
  // B-2500-6: rotasız emir ayarı kapalıyken rotasız ürün seçilse de emir açılamaz (sahibi 409 verir); form bunu baştan söyler ve rota
  // kurulacak yere götürür. Ayarı açılış seçenekleri taşır; alan yoksa (eski sunucu) karar yine sahibindedir.
  const rotasizKapali = acilis.data?.rotasizAcik === false && !uretilirMi(d, f.urun);
  // 3438 a: kart ailesinin yürürlükteki revizyonu değilse emir gerekçeyle açılır. Sipariş kalemi proje penceresinde seçildiği için
  // gerekçenin gerekip gerekmediğine sunucu karar verir; form yalnız uyarır ve alanı gösterir.
  const eskiRevizyon = acilis.data?.revizyon?.yururlukte === false ? acilis.data.revizyon : null;

  const adaylar = useMemo(() => oneriAdaylari(acilis.data), [acilis.data]);
  const oneri = satir === undefined ? null : adaylar.find((a) => a.satirId === satir.id) ?? null;
  const satirYok = proje !== undefined && proje.satirlar.length === 0;
  // Projenin onaylı siparişinde bu ürün yoksa seçilecek satır da yoktur: emir projeye bağlı, siparişe bağsız açılır.
  const projeEksik = projeler.length > 0 && (proje === undefined || (satirSorulur && satir === undefined));
  const adayAnahtari = adaylar.map((a) => String(a.satirId)).join(',');
  const varsayilanTeslim = isGunuEkle(ilk, 9, tatiller);
  useEffect(() => { setPs(BOS_PROJE_SECIMI); }, [adayAnahtari, f.urun, f.tur]);
  useEffect(() => {
    const deger = oneri === null ? null : oneriDegerleri(oneri);
    setF((g) => ({
      ...g,
      ...(elle.miktar ? {} : { miktar: deger?.miktar ?? '' }),
      ...(elle.teslim ? {} : { teslim: deger?.teslim ?? varsayilanTeslim }),
    }));
  // Yalnız önerinin kaynağı (satır) ya da elle bayrakları değişince çalışır; kullanıcının yazdığı değer her çizimde ezilmez.
  }, [oneri?.satirId, elle.miktar, elle.teslim]);

  if (urunler.length === 0) {
    return <DurumKutusu durum="bos" mesaj={'Emir açmak için mamul ya da yarı mamul gerekli. "Ürün ve rotalar"dan başlayın.'} />;
  }
  const rotali = uretilirMi(d, f.urun);
  // 4309 D2: panelin özeti ve gövde aynı hesaptan (seviye, stoktan ve ayrı emir kümesi).
  const cokGonder = cokAcik ? cokKatmanGonderimi(onizleme.dugumler, cok) : null;
  const cokOzet = cokGonder?.ozet ?? null;
  const adet = miktarOku(f.miktar);
  const uyariAdet = miktarOku(odaktakiMiktar ?? f.miktar);
  const uyariAdedi = uyariAdet.tamam && uyariAdet.deger !== null && Number.isInteger(uyariAdet.deger) ? uyariAdet.deger : null;
  const sanal: Emir = {
    id: 'yeni', kayitNo: 0, no: 'Ana emir', itemId: f.urun, qty: adet.tamam && adet.deger !== null ? adet.deger : 0, start: f.baslangic, due: f.teslim,
    priority: Number(f.oncelik), note: null, rev: null, status: f.durum, created: 0, doneAt: null, tur, parentId: null, kol: null, birlestigiId: null, surum: 1,
  };
  const adimlar = emirAdimlari(d, sanal);
  // 3578: Parti rotası alanının kaynağı; açılacak emrin rotası formdaki Rota seçimi (ya da türün rotası), partininki ayrıca seçilir.
  const anaRota = yeniEmirAnaRotasi(rotalar.data, tur, f.rota);
  const rotaKaynagi: PartiRotaKaynagi = {
    durum: rotalar.isError ? 'okunamadi' : rotalar.data === undefined ? 'yukleniyor' : 'hazir',
    yenile: () => { void rotalar.refetch(); },
    tekRota: tekRotaMetni(rotalar.data), ana: anaRotaMetni(rotalar.data, anaRota),
    coz: (tur, secilen) => bolmeTurRotasi(d, rotalar.data, sanal, anaRota, tur, secilen),
  };
  const girdi = { anaAd: 'Ana emir', miktar: sanal.qty, adimSayisi: adimlar.length, aralik: { ilk: 1, son: adimlar.length }, mevcutKollar: [], bitti: () => false };

  const gecmis = gecmisTeslimMi(f.teslim, bugun());
  const tekRota = tekRotaMetni(rotalar.data);
  const rotaUyarisi = rotali ? rotaSecimi?.uyari ?? null : null;
  const denetim = yeniEmirHatalari({
    urun: f.urun, projeEksik: projeEksik && proje === undefined, satirEksik: projeEksik && proje !== undefined,
    miktar: f.miktar, adet: adet.tamam ? adet.deger : null, baslangic: f.baslangic, teslim: f.teslim,
  });
  // Çok katmanlı emir bölünmez (sunucu bölmeyi reddeder); taslak koşulu 1476-C ile kalktı.
  // Rotasız emir açılırken bölünmez: bölüm de çizilmez, adımları eklendikten sonra bölünür.
  const b = rotali && !cokAcik && bolme.tur !== 'tek' ? bolmeSonucu(girdi, bolme) : null;
  const bolmeEksik = b !== null && (!b.hazir || b.engel !== null);
  const bolmeReddi = (ileti: string) => { setBolmeAcik(true); setBolmeHatasi((o) => ({ no: (o?.no ?? 0) + 1, ileti })); };
  const olustur = async (gecmisOnayli = false) => {
    if (kilit.current) return;
    setHatalar(denetim);
    // Bütün eksikler kendi alanının altında birden yazar; imleç ilkine gider.
    if (Object.keys(denetim).length > 0 || rotaUyarisi !== null || !adet.tamam || adet.deger === null) { setHataNo((n) => n + 1); return; }
    // K19 a: geçmiş teslim engel değildir; emir kullanıcı onaylayınca açılır.
    if (gecmis && !gecmisOnayli) { setGecmisSorusu(true); return; }
    if (b && !b.hazir) { bolmeReddi(b.ileti ?? b.ipucu ?? 'Bölmeyi tamamlayın.'); return; }
    if (b?.engel) { bolmeReddi(b.engel); return; }
    const govde = {
      itemId: f.urun, qty: adet.deger, start: f.baslangic, due: f.teslim, priority: Number(f.oncelik), note: f.not.trim(), tur, taslak: f.durum === 'taslak',
      // Proje penceresi bu satırı önseçili açar (kopru.ts); sunucuya gitmez.
      ...(oneri === null ? {} : { oneriSatiri: oneri.satirId }),
      // 4283: formdaki seçim; köprü güncel seçeneklerde doğrular, tutarsızsa pencereyle sorar. Tek satır da gider: formun gösterdiği bağ
      // arada değiştiyse emir sessizce başka satıra bağlı ya da bağsız açılmaz.
      ...(proje === undefined ? {} : {
        projeSecimi: { projeId: proje.id, siparisSatiriId: satir?.id ?? null, ...(parti === undefined ? {} : { parti: { id: parti.id, emirTuru: parti.emirTuru } }) },
      }),
      ...(eskiRevizyon === null ? {} : { eskiRevizyonGerekcesi: f.revizyonGerekcesi.trim() }),
      ...(parcaSecili === '' ? {} : { parcaCizimRevizyonId: Number(parcaSecili) }),
      ...(rotali ? { rezerve: f.rezerve } : { rotasiz: true }),
      // Rota yalnız elle seçildiyse gider; seçilmediyse sahibi emrin türünün rotasını bulur. Proje penceresinde sipariş partisi seçilince
      // tür partiden gelir, rota da o türün rotası olur (formun ilk türüne göre seçilmiş rota partiye taşınmaz).
      ...(rotali && rotaSecimi && f.rota !== '' ? { rotaId: Number(rotaSecimi.secili) } : {}),
      // Risk N1: çok katmanlı seçim bu revizyonun önizlemesindendir; parti başka türün rotasına düşerse köprü emri açmaz.
      ...(cokOzet ? { cokKatmanli: true, stoktanDugumler: cokOzet.gonderilecek, onizlemeRevizyonId: kokRevizyon } : {}),
      ...(cokGonder && cokGonder.seviye !== null ? { seviye: cokGonder.seviye, ayriEmirDugumleri: cokGonder.ayri } : {}),
    };
    kilit.current = true;
    setGonderiliyor(true);
    komut.uyariKapat();
    try {
      const c = await komut.calistir('emir-ac', govde);
      const id = acilanEmir(c.sonuc);
      if (!c.tamam || id === null) return;
      const durum = c.durum;
      let tamam = true;
      // Bölme açılıştan sonra sahibinin bölme ucuyla yapılır; reddedilirse emir bölünmemiş kalır, iletisi uyarı satırındadır.
      const turler = b ? altEmirTurleri(bolme, b.siralar, tur) : [];
      const rotaIdleri = b ? altEmirRotalari(bolme, b.siralar) : [];
      const teslimler = b ? altEmirTeslimleri(bolme, b.siralar) : [];
      if (b && bolme.tur === 'parti') {
        // 4282: bütün partiler tek istekte açılır; biri reddedilirse hiçbiri açılmaz, emir bölünmemiş kalır.
        const partiler = b.partiler.map((adet, i) => {
          const tur = turler[i];
          const rotaId = rotaIdleri[i];
          return { adet, ...(tur === undefined ? {} : { emirTuru: tur }), ...(rotaId === undefined ? {} : { rotaId }), ...teslimler[i] };
        });
        tamam = (await komut.calistir('emir-partilere-dagit', { id, surum: guncelSurum(durum, id), partiler })).tamam;
      } else if (b && bolme.tur === 'kol') {
        const tur = turler[0];
        tamam = (await komut.calistir('emir-bol', {
          id, adet: b.partiler[0], kolN: bolme.n, kolM: bolme.m, surum: guncelSurum(durum, id), ...(tur === undefined ? {} : { emirTuru: tur }),
        })).tamam;
      }
      const derslerYazildi = await dersler.onayla(Number(id));
      acildi(id);
      if (!derslerYazildi) komut.bildir('hata', 'Emir açıldı ama okunan notların onayı yazılamadı; emir sayfasında yeniden onaylayın.');
      const uyarilar = (c.sonuc as { uyarilar?: string[] } | null)?.uyarilar ?? [];
      const altParcaSayisi = (c.sonuc as { altEmirler?: unknown[] } | null)?.altEmirler?.length ?? 0;
      if (!rotali && uyarilar.length > 0) komut.bildir('bilgi', `Rotasız emir açıldı: adımlarını emrin içinden ekleyin. ${uyarilar.join(' ')}`);
      else if (!rotali) komut.bildir('tamam', 'Rotasız emir açıldı: adımlarını emrin içinden ekleyin.');
      else if (tamam && uyarilar.length > 0) komut.bildir('bilgi', `Emir açıldı. ${uyarilar.join(' ')}`);
      else if (tamam && altParcaSayisi > 0) komut.bildir('tamam', `Ana emir ve ${String(altParcaSayisi)} alt parça emri açıldı.`);
      else if (tamam) komut.bildir('tamam', b ? 'Emir açıldı: alt emirler bağlandı.' : 'Emir açıldı.');
      else komut.bildir('hata', 'Emir açıldı ama bölünemedi; emrin içinden yeniden bölün.');
    } finally {
      kilit.current = false;
      setGonderiliyor(false);
    }
  };

  const secilenUrun = urunler.find((u) => u.id === f.urun) ?? null;
  const acikBolme = bolmeAcik ?? cokKatmanVar;
  const onerilen = oneri === null ? null : oneriDegerleri(oneri);
  const kaynakMetni = (elleYazildi: boolean, deger: string | null | undefined, yoksa: string | null) => (elleYazildi ? null : deger == null ? yoksa : 'siparişten');
  // Rota ve proje kutularının yeri ürün seçilmeden de bellidir; seçenek yokken kapalı durur ve nedenini yazar.
  const rotaBekler = f.urun === '' ? 'Önce ürün seçin' : rotali && rotalar.isLoading ? 'Rota okunuyor' : null;
  const projeKutusu = f.urun === '' ? 'Önce ürün seçin' : acilis.isPending ? 'Projeler okunuyor' : acilis.isError ? 'Projeler okunamadı' : null;
  const projeSorulur = projeKutusu !== null || projeler.length > 0;
  const ozet = yeniEmirOzeti({
    urunKodu: secilenUrun?.code ?? null,
    tur: turAdi(tur), turKaynagi: parti !== undefined ? 'üretim çeşidinden' : f.tur === acilisTuru ? 'varsayılan' : null,
    rota: rotaBekler !== null ? null : !rotali ? { metin: 'Rotasız', kaynagi: 'rotası yok' }
      : rotaSecimi !== null ? { metin: rotaSecimi.secenekler.find((x) => x.deger === rotaSecimi.secili)?.baslik ?? '', kaynagi: rotaUyarisi !== null ? 'hatalı' : f.rota === '' ? 'türün rotası' : null }
        : tekRota === null ? null : { metin: tekRota, kaynagi: 'tek rota' },
    proje: projeSorulur ? { kod: proje?.kod ?? null, zorunlu: projeKutusu === null, kaynagi: projeler.length === 1 ? 'tek açık proje' : null } : null,
    satir: proje === undefined || proje.satirlar.length === 0 ? null : { metin: satir === undefined ? null : `${satir.siparisNo} / ${String(satir.satirNo)}`, kaynagi: satirSorulur ? null : 'tek satır' },
    miktar: f.miktar, adet: adet.tamam ? adet.deger : null, miktarKaynagi: kaynakMetni(elle.miktar, onerilen?.miktar, null),
    baslangic: f.baslangic, baslangicKaynagi: f.baslangic === ilk ? 'varsayılan' : null,
    teslim: f.teslim, teslimKaynagi: kaynakMetni(elle.teslim, onerilen?.teslim, 'varsayılan'),
    // Adet yazılmadan partilerin yetip yetmediği bilinmez: eksik denmez, tik de almaz.
    bolme: !rotali ? null : bolmeEksik && denetim.miktar === undefined ? { metin: null, kaynagi: null }
      : { metin: bolmeMetni(cokAcik, bolme), kaynagi: bolmeEksik ? 'miktar bekliyor' : cokAcik || bolme.tur !== 'tek' ? null : 'varsayılan' },
    hatalar: denetim, denendi: Object.keys(hatalar).length > 0,
    kapaliNedeni: rotasizKapali ? 'Rotasız emir ayarlardan kapalı' : projeYok ? 'Ürünün açık projesi yok' : null,
  });

  return (
    <>
      <OzetliForm ozet={ozet} gonder={() => { void olustur(); }} vazgec={vazgec} suruyor={gonderiliyor} kapali={projeYok || rotasizKapali} kaydetAdi="Emri oluştur" hataNo={hataNo}>
        <KayitHatasi ileti={komut.uyari?.metin ?? null} />
        <FormKarti simge="box" baslik="Ürün, rota ve proje">
          <div className="tc-ozf-alanlar tc-rr3-yeni-alanlar">
            <div data-git="urun" data-sol="">
              <AramaliAlan
                etiket="Ürün" zorunlu genis yerTutucu="Ürün seçin" deger={f.urun} hata={hatalar.urun}
                sec={(v) => {
                  yaz({ urun: v, rota: '', parcaRev: '' }); setHatalar({});
                  if (f.urun !== '') setElle({ miktar: false, teslim: false });
                  bolmeYaz(bosBolme(true)); setBolmeAcik(null); setCok(bosCokKatman());
                }}
                secenekler={urunler.map((u) => ({ deger: u.id, baslik: `${u.code} ${u.name}${uretilirMi(d, u.id) ? '' : ' (rotasız)'}` }))}
              />
            </div>
            <div data-git="tur" data-sag="" data-yarim={rotali || rotaBekler !== null ? '' : undefined}>
              {parti === undefined
                ? <Secim etiket="Emir türü" value={f.tur} secenekler={TUR_SECENEKLERI} onChange={(o) => { yaz({ tur: o.target.value, rota: '' }); hatayiSil('proje', 'satir'); }} />
                : <Girdi etiket="Emir türü" readOnly value={turAdi(parti.emirTuru)} ipucu="Üretim çeşidinden gelir" />}
            </div>
            {projeSorulur && (
              <div data-git="proje" data-sol="">
                <AramaliAlan
                  etiket="Proje" zorunlu={projeKutusu === null} genis disabled={projeKutusu !== null} deger={proje === undefined ? '' : String(proje.id)} yerTutucu={projeKutusu ?? 'Proje seçin'}
                  secenekler={projeSecenekleri(projeler)} araYerTutucu="Proje kodu, adı ya da firma" hata={hatalar.proje}
                  ipucu={acilis.isError ? 'Emri oluştururken sorulur.' : projeKutusu === null && proje === undefined ? PROJESIZ_ACMA : undefined}
                  sec={(v) => {
                    setPs({ ...BOS_PROJE_SECIMI, projeId: Number(v) });
                    // Satırı olmayan projenin önerisi de yoktur: elle yazılan miktar ve teslim kalır.
                    if (projeler.find((p) => p.id === Number(v))?.satirlar.length !== 0) setElle({ miktar: false, teslim: false });
                    hatayiSil('proje', 'satir', 'miktar', 'teslim');
                  }}
                />
              </div>
            )}
            {rotaBekler !== null && (
              <div data-sag="" data-yarim=""><Girdi etiket="Rota" disabled value="" placeholder={rotaBekler} /></div>
            )}
            {rotali && rotaSecimi && (
              <div data-git="rota" data-sag="" data-yarim="">
                <Secim etiket="Rota" value={rotaSecimi.secili} secenekler={rotaSecimi.secenekler} ipucu={rotaSecimi.ipucu} hata={rotaSecimi.uyari ?? undefined}
                  onChange={(o) => { yaz({ rota: o.target.value }); }} />
              </div>
            )}
            {rotali && rotaSecimi === null && tekRota !== null && (
              <div data-git="rota" data-sag="" data-yarim="">
                <Girdi etiket="Rota" readOnly value={tekRota} ipucu="Ürünün tek rotası" />
              </div>
            )}
            {proje !== undefined && satirSorulur && (
              <div data-git="satir" data-sol="">
                <AramaliAlan
                  etiket="Sipariş satırı" zorunlu genis deger={satir === undefined ? '' : String(satir.id)} yerTutucu="Satır seçin" hata={hatalar.satir}
                  secenekler={proje.satirlar.map((x) => ({ deger: String(x.id), baslik: satirSecenegi(x, adaylar, tekSiparis), alt: satirAltMetni(x, tekSiparis) }))}
                  sec={(v) => { setPs({ ...ps, projeId: proje.id, satirId: Number(v), partiId: null }); setElle({ miktar: false, teslim: false }); hatayiSil('satir', 'miktar', 'teslim'); }}
                />
              </div>
            )}
            {partiler.length > 0 && (
              <div data-sol="">
                <Secim
                  etiket="Üretim çeşidi" value={parti === undefined ? '' : String(parti.id)} bosSecenek="Parti seçmeden (emir türü formdaki gibi)"
                  secenekler={partiler.map((x) => ({ deger: String(x.id), baslik: `${sayi(Number(x.adet))} ${turAdi(x.emirTuru)}` }))}
                  onChange={(o) => { setPs({ ...ps, projeId: proje?.id ?? null, satirId: satir?.id ?? null, partiId: o.target.value === '' ? null : Number(o.target.value) }); yaz({ rota: '' }); }}
                />
              </div>
            )}
            {proje !== undefined && <SecimOzeti proje={proje} satir={satir} oneri={oneri} satirKutuda={satirSorulur} />}
            {parca !== undefined && parca.revizyonlar.length > 0 && (
              <div data-sag="">
                <Secim
                  etiket="Parça revizyonu (çizim)" value={parcaSecili} bosSecenek={parcaSecili === '' ? 'Revizyon seçin' : undefined}
                  secenekler={parca.revizyonlar.map(revizyonSecenegi)} ipucu={`${parca.cizim ? `Çizim: ${parca.cizim.ad}. ` : ''}Emre sabitlenir; kartta yeni revizyon yayınlansa da emir bu revizyonda kalır.`}
                  onChange={(o) => { yaz({ parcaRev: o.target.value }); }}
                />
              </div>
            )}
          </div>
          {parcaUyarisi && (
            <p className="tc-rr3-uyari-kutu" role="status"><Simge ad="alert" /><span>{parcaUyarisi}</span></p>
          )}
          {rotali && rotaSecimi?.seriyeDusus && (
            <p className="tc-rr3-uyari-kutu" data-ton="bilgi" role="status"><Simge ad="route" /><span>{rotaSecimi.seriyeDusus}</span></p>
          )}
          {projeYok && (
            <p className="tc-rr3-uyari" role="status">
              <Simge ad="alert" boyut="k" /><span>Bu ürün için açık proje yok; bu türde üretim emri bir projeyle açılır. {PROJESIZ_ACMA} <Link to={PROJELER_YOLU}>Projeler</Link></span>
            </p>
          )}
          {satirYok && <p className="tc-rr3-uyari" data-bilgi="" role="status"><Simge ad="eye" boyut="k" />{SIPARISSIZ_PROJE}</p>}
          {oneri !== null && teslimBagsizMi(f.teslim, oneri) && (
            <p className="tc-rr3-uyari-kutu" role="status">
              <Simge ad="alert" boyut="k" />
              <span>{`Teslim sipariş terminden (${tarih(oneri.termin ?? '')}) farklı: emir ${oneri.siparisNo} / satır ${String(oneri.satirNo)} satırına bağsız açılır.`}</span>
            </p>
          )}
          {rotasizKapali && (
            <p className="tc-rr3-uyari" role="status">
              <Simge ad="alert" boyut="k" /><span>Bu ürünün rotası yok; rotasız üretim emri ayarlardan kapalı. Önce rotasını kurun.</span>
              <Dugme tur="ikincil" simge="route" onClick={() => { git('schema', f.urun); }}>Rotasını kur</Dugme>
            </p>
          )}
          <AcilisDersSeridi dersler={dersler} />
          {eskiRevizyon !== null && (
            <>
              <p className="tc-rr3-uyari-kutu" role="status">
                <Simge ad="alert" />
                <span>{eskiRevizyonUyarisi(secilenUrun?.code ?? null, eskiRevizyon)}</span>
              </p>
              <Girdi etiket="Eski revizyon gerekçesi" placeholder="Örnek: Müşteri bu revizyonu istedi" maxLength={300} value={f.revizyonGerekcesi}
                onChange={(o) => { yaz({ revizyonGerekcesi: o.target.value }); }} />
            </>
          )}
        </FormKarti>
        <FormKarti simge="calendar" baslik="Miktar ve tarih">
          <div className="tc-ozf-alanlar tc-rr3-yeni-tarih">
            <div data-git="miktar" data-ucte="">
              <Girdi etiket="Miktar" required inputMode="numeric" autoComplete="off" value={f.miktar} hata={hatalar.miktar} onFocus={() => { setOdaktakiMiktar(f.miktar); }} onBlur={() => { setOdaktakiMiktar(null); }} onChange={(o) => { setElle({ ...elle, miktar: true }); yaz({ miktar: o.target.value }); }}
                ipucu={oneri === null ? undefined : oneri.kalan > 0
                  ? `Siparişten: kalan ${String(oneri.kalan)} (satır ${String(oneri.adet)}, açık emirlerde ${String(oneri.acik)})`
                  : `Satırın ${String(oneri.adet)} adedi için emir açılmış; miktar elle girilir`} />
            </div>
            <div data-git="baslangic" data-ucte="">
              <Girdi etiket="Başlangıç" type="date" required value={f.baslangic} hata={hatalar.baslangic} onChange={(o) => { yaz({ baslangic: o.target.value }); }} />
            </div>
            <div data-git="teslim" data-ucte="">
              <Girdi etiket="Teslim" type="date" required value={f.teslim} hata={hatalar.teslim} onChange={(o) => { setElle({ ...elle, teslim: true }); yaz({ teslim: o.target.value }); }}
                ipucu={gecmis ? 'Teslim tarihi geçmişte: emir açılınca gecikmiş görünür.' : oneri?.termin == null ? undefined : `Siparişten: satır termini ${tarih(oneri.termin)}`} />
            </div>
            <div data-ucte="">
              <Secim
                etiket="Öncelik" value={f.oncelik} onChange={(o) => { yaz({ oncelik: o.target.value }); }}
                secenekler={[1, 2, 3, 4].map((n) => ({ deger: String(n), baslik: ONCELIK_ADI[n] ?? '' }))}
              />
            </div>
            <div data-ucte="" data-durum="">
              <Secim
                etiket="Durum" value={f.durum} onChange={(o) => { yaz({ durum: o.target.value === 'taslak' ? 'taslak' : 'serbest' }); }}
                secenekler={[{ deger: 'serbest', baslik: `${DURUM_ADI.serbest} (plana girer)` }, { deger: 'taslak', baslik: DURUM_ADI.taslak }]}
              />
            </div>
            {rotali && (
              <div data-ucte="" data-isaret="">
                <IsaretKutusu
                  etiket="Stoktan rezerve et" checked={f.rezerve} onChange={(o) => { yaz({ rezerve: o.target.checked }); }}
                  title="Girdiler serbest stoktan bu emre ayrılır; yetmeyen kısım mal kabulde öncelik sırasıyla gelir."
                />
              </div>
            )}
            <div data-tam="">
              <Girdi etiket="Not" placeholder="Müşteri, sipariş no…" value={f.not} onChange={(o) => { yaz({ not: o.target.value }); }} />
            </div>
          </div>
        </FormKarti>
        {rotali && (
          <div data-git="bolme">
            <FormBolmesi baslik="Bölme" ozet={bolmeMetni(cokAcik, bolme)} dolu={cokAcik || bolme.tur !== 'tek'} acik={acikBolme}
              acikYaz={(a) => { if (a !== acikBolme) setBolmeAcik(a); }}>
              <KayitHatasi key={bolmeHatasi?.no} ileti={bolmeHatasi?.ileti ?? null} />
              {cokKatmanVar && (
                <CokKatmanPaneli onizleme={onizleme} durum={d} miktar={adet.tamam && adet.deger !== null && Number.isInteger(adet.deger) ? adet.deger : null} uyariMiktari={uyariAdedi} deger={cok} degistir={setCok} git={git} stokOku={yetki.stokOku} />
              )}
              {cokAcik && <p className="tc-rr3-uyari" data-bilgi=""><Simge ad="alert" boyut="k" />Çok katmanlı emir partilere bölünemez; açıldıktan sonra da bölünemez. Parti parti üretecekseniz her parti için ayrı emir açın.</p>}
              {!cokAcik && (
                <BolmePaneli
                  yeni anaTur={tur} girdi={girdi} adimlar={adimlar} baslamis={[]} opdefs={d.opdefs} istasyonlar={d.stations} deger={bolme} degistir={bolmeYaz}
                  rota={rotaKaynagi} anaTeslim={f.teslim === '' ? null : f.teslim}
                />
              )}
            </FormBolmesi>
          </div>
        )}
      </OzetliForm>
      {gecmisSorusu && (
        <Pencere acik kapat={() => { setGecmisSorusu(false); }} baslik="Teslim tarihi geçmişte" alt={(
          <>
            <Dugme onClick={() => { setGecmisSorusu(false); }}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="check" onClick={() => { setGecmisSorusu(false); void olustur(true); }}>Yine de aç</Dugme>
          </>
        )}>
          <p>{`Teslim ${tarih(f.teslim)}, bugünden önce. Emir açılınca plan onu gecikmiş gösterir. Yine de açılsın mı?`}</p>
        </Pencere>
      )}
    </>
  );
}
