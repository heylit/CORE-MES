import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import { ACIKLAMA_ISTEYEN_NEDENLER, GECIKME_NEDENI_ADLARI, GECIKME_NEDENLERI, gecikmeNedeniMi } from '#paylasilan/sozlesme/gecikme-nedenleri.ts';
import type { KokNedenYazCevabi, KokNedenYazGovdesi, TeslimPerformansiCevabi, TeslimPerformansiSatiri } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { api } from '../veri/api.ts';
import { sorguMetni } from '../veri/liste-durumu.ts';
import { useYetki } from '../veri/yetki.ts';
import { tarihMetni } from '../veri/zaman-metni.ts';
import { CokSatir, Girdi, Secim } from './Alan.tsx';
import { useBildirim } from './Bildirim.tsx';
import { Dugme } from './Dugme.tsx';
import { DurumKutusu } from './DurumKutusu.tsx';
import { FiltreCipleri } from './FiltreCipleri.tsx';
import { Kart } from './Kart.tsx';
import { OzetSeridi } from './OzetSeridi.tsx';
import { Pencere } from './Pencere.tsx';
import { Rozet, type RozetTonu } from './Rozet.tsx';
import { SayiKarti } from './SayiKarti.tsx';
import { Tablo, type Sutun, type TabloAraci } from './Tablo.tsx';
import './teslim-performansi.css';

// 4324: teslim performansı (OTD, In-Full, OTIF) satır tablosu ve dönem özeti. Satış siparişi ve satın alma aynı parçayı kullanır;
// sonuçlar sunucudan gelir (paylasilan/otif.ts), ekran yalnız rozete ve orana çevirir.

type Sonuc = TeslimPerformansiSatiri['otd'];
const SONUC: Record<Sonuc, { ad: string; ton: RozetTonu }> = {
  evet: { ad: 'Evet', ton: 'tamam' },
  hayir: { ad: 'Hayır', ton: 'hata' },
  beklemede: { ad: 'Beklemede', ton: 'pasif' },
};
type Olcu = 'otd' | 'inFull' | 'otif';
const sonucAdi = (s: TeslimPerformansiSatiri, k: Olcu) => (s.suruyor ? 'Sürüyor' : SONUC[s[k]].ad);
const rozet = (s: TeslimPerformansiSatiri, k: Olcu, olcu?: string) => (
  <Rozet ton={SONUC[s[k]].ton} gorunum="cizgi">{olcu === undefined ? sonucAdi(s, k) : `${olcu}: ${sonucAdi(s, k)}`}</Rozet>
);

const miktarMetni = (m: string) => Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 4 });
export const oranMetni = (oran: number | null): string =>
  oran === null ? '—' : `%${(Math.round(oran * 1000) / 10).toLocaleString('tr-TR')}`;
export const sapmaMetni = (gun: number | null): string => (gun === null ? '—' : `${gun > 0 ? '+' : ''}${String(gun)} gün`);

// Dönem süzgeci: rapor gününe göre ay ve çeyrek; aralıkta iki gün elle girilir.
export type Donem = 'bu-ay' | 'gecen-ay' | 'bu-ceyrek' | 'gecen-ceyrek' | 'aralik';
export const DONEM_SECENEKLERI: readonly { deger: Donem; baslik: string }[] = [
  { deger: 'bu-ay', baslik: 'Bu ay' },
  { deger: 'gecen-ay', baslik: 'Geçen ay' },
  { deger: 'bu-ceyrek', baslik: 'Bu çeyrek' },
  { deger: 'gecen-ceyrek', baslik: 'Geçen çeyrek' },
  { deger: 'aralik', baslik: 'Aralık' },
];
const gunMetni = (yil: number, ay0: number, gun: number) => new Date(Date.UTC(yil, ay0, gun)).toISOString().slice(0, 10);
export function donemAraligi(donem: Exclude<Donem, 'aralik'>, bugun: string): { baslangic: string; bitis: string } {
  const yil = Number(bugun.slice(0, 4));
  const ay0 = Number(bugun.slice(5, 7)) - 1;
  const [bas, uzunluk] = donem === 'bu-ay' ? [ay0, 1] : donem === 'gecen-ay' ? [ay0 - 1, 1]
    : donem === 'bu-ceyrek' ? [ay0 - (ay0 % 3), 3] : [ay0 - (ay0 % 3) - 3, 3];
  // Date.UTC eksi ayı önceki yıla taşır; ayın 0. günü bir önceki ayın son günüdür.
  return { baslangic: gunMetni(yil, bas, 1), bitis: gunMetni(yil, bas + uzunluk, 0) };
}

// Firma detayındaki kısa özet "son N gün" ister: rapor günü dahil N gün.
export function sonGunler(bugun: string, n: number): { baslangic: string; bitis: string } {
  return { baslangic: gunMetni(Number(bugun.slice(0, 4)), Number(bugun.slice(5, 7)) - 1, Number(bugun.slice(8, 10)) - (n - 1)), bitis: bugun };
}

const ikiTarih = (s: TeslimPerformansiSatiri) => (
  <span className="tc-tp-tarihler">
    <span>{`Termin ${tarihMetni(s.termin)}`}</span>
    <span>{`Son sevk ${tarihMetni(s.fiiliGun)}`}</span>
  </span>
);

// Kural 4: kök neden yalnız OTIF "Hayır" satırda istenir; seçilmemişse uyarı rozeti. Yazabilen düğmeye basar, satır açılmaz.
const kokNedenMetni = (s: TeslimPerformansiSatiri) => (s.kokNeden === null ? '' : GECIKME_NEDENI_ADLARI[s.kokNeden.kod]);
function kokNedenHucresi(s: TeslimPerformansiSatiri, ac: ((s: TeslimPerformansiSatiri) => void) | undefined) {
  if (s.otif !== 'hayir' && s.kokNeden === null) return '—';
  const icerik = s.kokNeden === null ? <Rozet ton="uyari">Seçilmedi</Rozet> : (
    <span className="tc-tp-kok">
      <span>{kokNedenMetni(s)}</span>
      {s.kokNeden.terminDegisti && <Rozet ton="pasif" gorunum="cizgi">Termin değişti</Rozet>}
    </span>
  );
  if (ac === undefined) return icerik;
  return (
    <Dugme
      className="tc-tp-kok-dugme" simge="edit" aria-label={`Kök neden: ${s.kokNeden === null ? 'seçilmedi' : kokNedenMetni(s)}, değiştir`}
      onClick={(e) => { e.stopPropagation(); ac(s); }}
    >
      {icerik}
    </Dugme>
  );
}

function sutunlar(firmaBasligi: string, kokNedenAc?: (s: TeslimPerformansiSatiri) => void): Sutun<TeslimPerformansiSatiri>[] {
  return [
    {
      anahtar: 'belge', baslik: 'Sipariş / kalem', kirilmaz: true,
      hucre: (s) => (
        <span className="tc-tp-belge">
          <span>{s.takvimSira === null ? `${s.belgeNo} / ${String(s.kalemSira)}` : `${s.belgeNo} / ${String(s.kalemSira)}.${String(s.takvimSira)}`}</span>
          <small>{s.malzeme.kod ?? s.malzeme.ad ?? '—'}</small>
        </span>
      ),
      csv: (s) => `${s.belgeNo}/${String(s.kalemSira)}${s.takvimSira === null ? '' : `.${String(s.takvimSira)}`}`,
    },
    { anahtar: 'firma', baslik: firmaBasligi, kartta: true, hucre: (s) => s.firma.ad ?? '—', csv: (s) => s.firma.ad ?? '' },
    {
      anahtar: 'adet', baslik: 'Sevk / sipariş', hizala: 'sag', kartta: true,
      hucre: (s) => `${miktarMetni(s.teslimEdilen)} / ${miktarMetni(s.miktar)}`, csv: (s) => `${s.teslimEdilen}/${s.miktar}`,
    },
    {
      anahtar: 'tarih', baslik: 'Termin / son sevk', kartta: true, kartTamSatir: true, hucre: ikiTarih,
      csv: (s) => `${s.termin ?? ''}/${s.fiiliGun ?? ''}`,
    },
    { anahtar: 'sapma', baslik: 'Sapma', hizala: 'sag', kartta: true, kirilmaz: true, hucre: (s) => sapmaMetni(s.sapmaGun), csv: (s) => s.sapmaGun ?? '' },
    { anahtar: 'otd', baslik: 'OTD', hucre: (s) => rozet(s, 'otd'), csv: (s) => sonucAdi(s, 'otd') },
    { anahtar: 'inFull', baslik: 'In-Full', hucre: (s) => rozet(s, 'inFull'), csv: (s) => sonucAdi(s, 'inFull') },
    // Telefonda kartta yalnız OTIF kalır; rozet hangi ölçü olduğunu kendisi söyler (Arayüz 4324 tur 1).
    { anahtar: 'otif', baslik: 'OTIF', kartta: true, kartTamSatir: true, hucre: (s) => rozet(s, 'otif', 'OTIF'), csv: (s) => sonucAdi(s, 'otif') },
    {
      anahtar: 'kokNeden', baslik: 'Kök neden', kartta: true, kartTamSatir: true, hucre: (s) => kokNedenHucresi(s, kokNedenAc),
      csv: (s) => (s.kokNeden === null ? '' : [kokNedenMetni(s), s.kokNeden.aciklama ?? ''].filter((x) => x !== '').join(': ')),
    },
  ];
}

// Pareto: dönemin OTIF "Hayır" satırları kök nedene göre, çoktan aza. Hayır satırı yoksa kart çizilmez.
function KokNedenParetosu({ pareto }: { pareto: TeslimPerformansiCevabi['pareto'] }) {
  const toplam = pareto.nedenler.reduce((t, n) => t + n.sayi, 0) + pareto.secilmedi;
  if (toplam === 0) return null;
  const pay = (n: number) => `%${String(Math.round((n / toplam) * 100))}`;
  return (
    <Kart baslik="Kök nedenler (OTIF Hayır)">
      <ol className="tc-tp-pareto" aria-label="Kök nedenler, çoktan aza">
        {pareto.nedenler.map((n) => (
          <li key={n.kod}>
            <span>{GECIKME_NEDENI_ADLARI[n.kod]}</span>
            <span className="tc-tp-pareto-sayi">{`${String(n.sayi)} satır · ${pay(n.sayi)}`}</span>
          </li>
        ))}
        {pareto.secilmedi > 0 && (
          <li>
            <Rozet ton="uyari">Seçilmedi</Rozet>
            <span className="tc-tp-pareto-sayi">{`${String(pareto.secilmedi)} satır · ${pay(pareto.secilmedi)}`}</span>
          </li>
        )}
      </ol>
    </Kart>
  );
}

export function TeslimPerformansiGorunumu({ cevap, yukleniyor, hata, firmaBasligi, satirSec, arac, ek, kokNedenAc }: {
  cevap: TeslimPerformansiCevabi | undefined;
  yukleniyor: boolean;
  hata: unknown;
  firmaBasligi: string;
  satirSec?: (s: TeslimPerformansiSatiri) => void;
  arac?: TabloAraci<TeslimPerformansiSatiri>;
  ek?: ReactNode;
  // Verilirse Kök neden hücresi düğmedir (yazma yetkisi olan).
  kokNedenAc?: (s: TeslimPerformansiSatiri) => void;
}) {
  const o = cevap?.ozet;
  const alt = o === undefined ? undefined : `${String(o.degerlendirilen)} satır değerlendirildi`;
  return (
    <>
      <OzetSeridi etiket="Teslim performansı özeti">
        <SayiKarti baslik="OTD (zamanında)" simge="chart" metin={oranMetni(o?.otd.oran ?? null)} altMetin={alt} />
        <SayiKarti baslik="In-Full (tam miktar)" simge="chart" metin={oranMetni(o?.inFull.oran ?? null)} altMetin={alt} />
        <SayiKarti baslik="OTIF (zamanında ve tam)" simge="chart" metin={oranMetni(o?.otif.oran ?? null)} altMetin={alt} />
        <SayiKarti baslik="Beklemede" simge="clock" sayi={o?.beklemede ?? null} altMetin="Termini gelmedi, ölçü dışı" />
      </OzetSeridi>
      {ek}
      {cevap !== undefined && <KokNedenParetosu pareto={cevap.pareto} />}
      <Kart baslik="Satırlar">
        {hata !== null && hata !== undefined ? <DurumKutusu durum="hata" hata={hata} mesaj="Teslim performansı okunamadı." /> : (
          <Tablo
            etiket="Teslim performansı satırları" kip="kayit" sutunlar={sutunlar(firmaBasligi, kokNedenAc)} satirlar={cevap?.satirlar ?? []}
            satirAnahtari={(s) => s.anahtar} yukleniyor={yukleniyor} satirSec={satirSec} arac={arac}
            bosMesaj="Bu dönemde termini olan sipariş satırı yok."
            serit={(s) => (s.otif === 'hayir' ? 'hata' : null)}
          />
        )}
      </Kart>
    </>
  );
}

// Kök neden penceresi: "Kaldır" kaydı siler (satır yeniden "Seçilmedi" olur). "Diğer" açıklama ister; sunucu da aynı kuralı tutar.
const NEDEN_SECENEKLERI = GECIKME_NEDENLERI.map((k) => ({ deger: k, baslik: GECIKME_NEDENI_ADLARI[k] }));
function KokNedenPenceresi({ satir, uc, kapat, yenile }: {
  satir: TeslimPerformansiSatiri;
  uc: string;
  kapat: () => void;
  yenile: () => void;
}) {
  const { bildir } = useBildirim();
  const [kod, kodYaz] = useState<string>(satir.kokNeden?.kod ?? '');
  const [aciklama, aciklamaYaz] = useState(satir.kokNeden?.aciklama ?? '');
  const yaz = useMutation({
    mutationFn: (g: KokNedenYazGovdesi) => api.post<KokNedenYazCevabi>(`${uc}/kok-neden`, g),
    onSuccess: (c) => { yenile(); bildir('tamam', c.kokNeden === null ? 'Kök neden kaldırıldı.' : 'Kök neden kaydedildi.'); kapat(); },
  });
  const secili = gecikmeNedeniMi(kod) ? kod : null;
  const metin = aciklama.trim();
  const aciklamaGerekli = secili !== null && ACIKLAMA_ISTEYEN_NEDENLER.includes(secili);
  const [denendi, denendiYaz] = useState(false);
  const kaydet = () => {
    denendiYaz(true);
    if (secili === null || (aciklamaGerekli && metin === '')) return;
    yaz.mutate({ anahtar: satir.anahtar, kod: secili, aciklama: metin === '' ? null : metin });
  };
  const baslik = satir.takvimSira === null ? `${satir.belgeNo} / ${String(satir.kalemSira)}` : `${satir.belgeNo} / ${String(satir.kalemSira)}.${String(satir.takvimSira)}`;
  return (
    <Pencere
      acik kapat={kapat} baslik={`Kök neden: ${baslik}`}
      alt={(
        <>
          {satir.kokNeden !== null && (
            <Dugme tur="tehlike" simge="trash" disabled={yaz.isPending} onClick={() => { yaz.mutate({ anahtar: satir.anahtar, kod: null }); }}>Kaldır</Dugme>
          )}
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" yukleniyor={yaz.isPending} onClick={kaydet}>Kaydet</Dugme>
        </>
      )}
    >
      {yaz.error !== null && <DurumKutusu durum="hata" hata={yaz.error} mesaj="Kök neden kaydedilemedi." />}
      {satir.kokNeden?.terminDegisti === true && (
        <p className="tc-tp-not">Kök neden yazıldıktan sonra termin değişti; neden hâlâ geçerliyse yeniden kaydedin.</p>
      )}
      <div className="tc-tp-alanlar">
        <Secim
          etiket="Kök neden" required secenekler={NEDEN_SECENEKLERI} bosSecenek="Seçiniz" value={kod}
          onChange={(e) => { kodYaz(e.target.value); }} hata={denendi && secili === null ? 'Kök neden seçin.' : undefined}
        />
        <CokSatir
          etiket="Açıklama" required={aciklamaGerekli} maxLength={500} value={aciklama} onChange={(e) => { aciklamaYaz(e.target.value); }}
          ipucu={aciklamaGerekli ? '"Diğer" seçildiğinde açıklama zorunludur.' : 'İsteğe bağlı.'}
          hata={denendi && aciklamaGerekli && metin === '' ? 'Açıklama yazın.' : undefined}
        />
      </div>
    </Pencere>
  );
}

// Ekran: dönem ve firma adreste durur (firma detayı "Ayrıntı" ile firmaId vererek açar; geri tuşu süzgeci geri getirir). Ters aralıkta
// uç çağrılmaz. Taraf yalnız ucu, önbellek anahtarını ve belgenin adresini verir.
const GUN = /^\d{4}-\d{2}-\d{2}$/;
const donemOku = (x: string | null): Donem => DONEM_SECENEKLERI.find((d) => d.deger === x)?.deger ?? 'bu-ay';

export function TeslimPerformansiEkrani({ uc, anahtar, firmaBasligi, belgeAdresi, yazmaIslemi }: {
  uc: string;
  anahtar: (sorgu: object) => readonly unknown[];
  firmaBasligi: string;
  belgeAdresi: (s: TeslimPerformansiSatiri) => string;
  // Kök neden yazma işlemi; yetkisi olmayan yalnız okur.
  yazmaIslemi: Islem;
}) {
  const [p, setP] = useSearchParams();
  const istemci = useQueryClient();
  const yetki = useYetki();
  const [kokSatiri, kokSatiriYaz] = useState<TeslimPerformansiSatiri | null>(null);
  const git = useNavigate();
  const bugun = tesisGunu(Date.now());
  const donem = donemOku(p.get('donem'));
  const elle = { baslangic: p.get('baslangic') ?? '', bitis: p.get('bitis') ?? '' };
  const aralik = donem === 'aralik'
    ? (GUN.test(elle.baslangic) && GUN.test(elle.bitis) && elle.baslangic <= elle.bitis ? elle : null)
    : donemAraligi(donem, bugun);
  const firmaId = Number(p.get('firmaId'));
  const sorgu = aralik === null ? null : { ...aralik, ...(Number.isInteger(firmaId) && firmaId > 0 ? { firmaId } : {}) };
  const cevap = useQuery({
    queryKey: anahtar(sorgu ?? {}),
    queryFn: () => api.get<TeslimPerformansiCevabi>(`${uc}${sorguMetni(sorgu ?? {})}`),
    enabled: sorgu !== null,
  });
  const yaz = (degisen: Record<string, string>) => {
    const y = new URLSearchParams(p);
    for (const [k, v] of Object.entries(degisen)) { if (v === '') y.delete(k); else y.set(k, v); }
    setP(y, { replace: true });
  };
  const donemSec = (d: Donem) => {
    // Aralığa geçerken o anki dönem başlangıç olarak kalır; kullanıcı yalnız değiştirdiği ucu yazar.
    const once = donem === 'aralik' ? elle : donemAraligi(donem, bugun);
    yaz(d === 'aralik' ? { donem: d, ...once } : { donem: d === 'bu-ay' ? '' : d, baslangic: '', bitis: '' });
  };
  return (
    <>
      <div className="tc-tp-suzgec">
        <FiltreCipleri etiket="Dönem" secenekler={DONEM_SECENEKLERI} secili={donem} sec={donemSec} />
        {donem === 'aralik' && (
          <>
            <Girdi etiket="Başlangıç" type="date" value={elle.baslangic} onChange={(e) => { yaz({ baslangic: e.target.value }); }} />
            <Girdi etiket="Bitiş" type="date" value={elle.bitis} onChange={(e) => { yaz({ bitis: e.target.value }); }}
              hata={aralik === null && elle.baslangic !== '' && elle.bitis !== '' ? 'Bitiş başlangıçtan önce olamaz.' : undefined} />
          </>
        )}
      </div>
      <TeslimPerformansiGorunumu
        cevap={sorgu === null ? undefined : cevap.data} yukleniyor={sorgu !== null && cevap.isPending} hata={cevap.error}
        firmaBasligi={firmaBasligi} satirSec={(s) => { void git(belgeAdresi(s)); }} arac={{ csv: { ad: 'teslim-performansi' } }}
        kokNedenAc={yetki.var(yazmaIslemi) ? kokSatiriYaz : undefined}
      />
      {kokSatiri !== null && (
        <KokNedenPenceresi
          satir={kokSatiri} uc={uc} kapat={() => { kokSatiriYaz(null); }}
          yenile={() => { void istemci.invalidateQueries({ queryKey: anahtar(sorgu ?? {}) }); }}
        />
      )}
    </>
  );
}
