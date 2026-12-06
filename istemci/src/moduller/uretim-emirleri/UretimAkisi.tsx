import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { UretimAkisiCevabi, UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import {
  SORUNLU_SONUCLAR, URETIM_AKISI_ASAMA_ADLARI, URETIM_AKISI_ASAMALARI,
  type UretimAkisiAraligi, type UretimAkisiAsamasi, type UretimAkisiKaynagi, type UretimAkisiSahibi, type UretimAkisiSonucu,
} from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import { DurumKutusu, Dugme, IsaretKutusu, Pencere, Rozet, Secim, Simge, Tablo, Yenile, type RozetTonu, type Sutun, type TabloGrubu } from '../../ortak/arayuz/index.ts';
import { useCihazTercihi } from '../../ortak/veri/cihaz-tercihi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import { emreGoreSirala, grupToplami, grupYolu } from './uretim-akisi-grup.ts';
import './uretim-akisi.css';

// 4218 dilim 1 (karar madde 1 A): üretimin bütün girişleri ve reddedilen komutları tek listede. Liste sunucuda süzülür ve
// sayfalanır; satıra basınca sağda ayrıntı açılır. Düzeltme bugünkü pencerelerden yapılır, burada yalnız okunur.
// 4248 E2: aynı tablonun iki görünümü, "Saat sırası" ve "Emre göre" (emir > operasyon > kayıt, toplamlı); seçim tarayıcıda kalır.

const YOK = '—';
const IZGARA = 'uretim-akisi';

const SONUC: Readonly<Record<UretimAkisiSonucu, { ad: string; ton: RozetTonu }>> = {
  yazildi: { ad: 'Yazıldı', ton: 'tamam' },
  reddedildi: { ad: 'Reddedildi', ton: 'hata' },
  eslenemedi: { ad: 'Eşlenemedi', ton: 'hata' },
  bekliyor: { ad: 'Bekliyor', ton: 'uyari' },
  engel_asildi: { ad: 'Engel aşıldı', ton: 'uyari' },
  geri_alindi: { ad: 'Geri alındı', ton: 'pasif' },
};
const KAYNAK: Readonly<Record<UretimAkisiKaynagi, { ad: string; simge: 'laptop' | 'edit' | 'cpu' }>> = {
  terminal: { ad: 'Terminal', simge: 'laptop' },
  elle: { ad: 'Elle', simge: 'edit' },
  smartes: { ad: 'SmartES', simge: 'cpu' },
};
const SAHIP: Readonly<Record<UretimAkisiSahibi, string>> = { smartes: 'SmartES', terminal: 'Terminal' };
const ARALIKLAR: readonly { deger: UretimAkisiAraligi; baslik: string }[] = [
  { deger: '24s', baslik: 'Son 24 saat' }, { deger: '7g', baslik: 'Son 7 gün' }, { deger: '30g', baslik: 'Son 30 gün' },
];

const sorunlu = (s: UretimAkisiSatiri): boolean => SORUNLU_SONUCLAR.includes(s.sonuc);
const sureMetni = (dk: number | null): string | null => (dk === null ? null : dk < 60 ? `${dk} dk` : `${Math.floor(dk / 60)} sa ${String(dk % 60).padStart(2, '0')} dk`);
const sonucMetni = (s: UretimAkisiSatiri): string => (s.sahip === null ? SONUC[s.sonuc].ad : `${SONUC[s.sonuc].ad} · sahip ${SAHIP[s.sahip]}`);
const adimMetni = (s: UretimAkisiSatiri): string | null => (s.adim === null ? null : `OP ${s.adim.opNo} ${s.adim.ad}`);
const ya = (d: string | number | null | undefined): ReactNode => (d === null || d === undefined || d === '' ? YOK : d);

function SonucRozeti({ s }: { s: UretimAkisiSatiri }) {
  return <Rozet ton={SONUC[s.sonuc].ton}>{sonucMetni(s)}</Rozet>;
}
function KaynakHucresi({ k }: { k: UretimAkisiKaynagi | null }) {
  if (k === null) return <>{YOK}</>;
  return <span className="tc-ua-kaynak"><Simge ad={KAYNAK[k].simge} boyut="k" />{KAYNAK[k].ad}</span>;
}

const SUTUNLAR: readonly Sutun<UretimAkisiSatiri>[] = [
  { anahtar: 'zaman', baslik: 'Zaman', mono: true, kirilmaz: true, csv: (s) => zamanMetni(s.zaman), hucre: (s) => zamanMetni(s.zaman) },
  { anahtar: 'durum', kartRozet: true, baslik: 'Sonuç', csv: sonucMetni, hucre: (s) => <SonucRozeti s={s} /> },
  { anahtar: 'asama', baslik: 'Aşama', csv: (s) => URETIM_AKISI_ASAMA_ADLARI[s.asama], hucre: (s) => URETIM_AKISI_ASAMA_ADLARI[s.asama] },
  { anahtar: 'islem', kartta: true, baslik: 'İşlem', hucre: (s) => s.islem },
  { anahtar: 'emir', kartta: true, baslik: 'Emir', mono: true, kirilmaz: true, csv: (s) => s.emir?.no ?? null,
    hucre: (s) => (s.emir === null ? YOK : <Link to={`/uretim-emirleri/${s.emir.id}`} className="tc-emir-kod" onClick={(o) => { o.stopPropagation(); }}>{s.emir.no}</Link>) },
  { anahtar: 'parca', baslik: 'Parça', bossaGizle: true, csv: (s) => (s.parca === null ? null : `${s.parca.no} ${s.parca.ad}`), hucre: (s) => (s.parca === null ? null : `${s.parca.no} ${s.parca.ad}`) },
  { anahtar: 'adim', baslik: 'Adım', bossaGizle: true, hucre: (s) => adimMetni(s) },
  { anahtar: 'makine', baslik: 'Makine', bossaGizle: true, csv: (s) => s.makine?.ad ?? null, hucre: (s) => s.makine?.ad ?? null },
  { anahtar: 'istasyon', baslik: 'İstasyon', bossaGizle: true, csv: (s) => s.istasyon?.ad ?? null, hucre: (s) => s.istasyon?.ad ?? null },
  { anahtar: 'ureten', kartta: true, baslik: 'Üreten', csv: (s) => s.ureten?.ad ?? null, hucre: (s) => ya(s.ureten?.ad) },
  { anahtar: 'baslangic', baslik: 'Başlangıç', mono: true, kirilmaz: true, bossaGizle: true, csv: (s) => zamanMetni(s.baslangic), hucre: (s) => zamanMetni(s.baslangic) },
  { anahtar: 'bitis', baslik: 'Bitiş', mono: true, kirilmaz: true, bossaGizle: true, csv: (s) => zamanMetni(s.bitis), hucre: (s) => zamanMetni(s.bitis) },
  { anahtar: 'sure', baslik: 'Süre', mono: true, kirilmaz: true, bossaGizle: true, csv: (s) => s.sureDk, hucre: (s) => sureMetni(s.sureDk) },
  { anahtar: 'saglam', baslik: 'Sağlam', hizala: 'sag', mono: true, kirilmaz: true, hucre: (s) => ya(s.saglam) },
  { anahtar: 'hurda', baslik: 'Hurda', hizala: 'sag', mono: true, kirilmaz: true, hucre: (s) => ya(s.hurda) },
  { anahtar: 'kaynak', baslik: 'Kaynak', csv: (s) => (s.kaynak === null ? null : KAYNAK[s.kaynak].ad), hucre: (s) => <KaynakHucresi k={s.kaynak} /> },
  { anahtar: 'neden', kartta: true, kartTamSatir: true, baslik: 'Neden / ayrıntı', hucre: (s) => ya(s.neden) },
];

function Ayrinti({ s }: { s: UretimAkisiSatiri }) {
  const satirlar: readonly (readonly [string, ReactNode])[] = [
    ['Sonuç', <SonucRozeti key="s" s={s} />],
    ['Zaman', zamanMetni(s.zaman)],
    ['Aşama', URETIM_AKISI_ASAMA_ADLARI[s.asama]],
    ['Emir', s.emir?.no ?? YOK],
    ['Parça', s.parca === null ? YOK : `${s.parca.no} ${s.parca.ad}`],
    ['Adım', ya(adimMetni(s))],
    ['Makine', ya(s.makine?.ad)],
    ['İstasyon', ya(s.istasyon?.ad)],
    ['Üreten', ya(s.ureten?.ad)],
    ['Başlangıç', ya(zamanMetni(s.baslangic))],
    ['Bitiş', ya(zamanMetni(s.bitis))],
    ['Süre', ya(sureMetni(s.sureDk))],
    ['Sağlam', ya(s.saglam)],
    ['Hurda', ya(s.hurda)],
    ['Kaynak', <KaynakHucresi key="k" k={s.kaynak} />],
    ['Neden / ayrıntı', ya(s.neden)],
  ];
  return (
    <>
      <dl className="tc-emir-liste">
        {satirlar.map(([b, d]) => <div key={b} className="tc-ua-satir"><dt>{b}</dt><dd>{d}</dd></div>)}
      </dl>
      {s.emir !== null && <Link className="tc-dugme" to={`/uretim-emirleri/${s.emir.id}`}><Simge ad="next" />Emri aç</Link>}
    </>
  );
}

export function UretimAkisi({ ara }: { ara: string }) {
  const [aralik, setAralik] = useState<UretimAkisiAraligi>('24s');
  const [asama, setAsama] = useState<UretimAkisiAsamasi | ''>('');
  const [kaynak, setKaynak] = useState<UretimAkisiKaynagi | ''>('');
  const [yalnizSorunlu, setYalnizSorunlu] = useState(false);
  const [sayfa, setSayfa] = useState(1);
  const [secili, setSecili] = useState<UretimAkisiSatiri | null>(null);
  const [emreGore, setEmreGore] = useCihazTercihi('uretim-akisi-emre-gore');
  const q = new URLSearchParams({ sayfa: String(sayfa), aralik, sorunlu: yalnizSorunlu ? '1' : '0' });
  if (asama !== '') q.set('asama', asama);
  if (kaynak !== '') q.set('kaynak', kaynak);
  if (ara !== '') q.set('ara', ara);
  const sorgu = useQuery({
    queryKey: anahtarlar.uretimAkisi(q.toString()),
    queryFn: () => api.get<UretimAkisiCevabi>(`/akis/uretim-akisi?${q.toString()}`),
    placeholderData: (onceki) => onceki,
  });
  const ilkSayfa = <T,>(yaz: (d: T) => void) => (d: T) => { yaz(d); setSayfa(1); };
  const veri = sorgu.data;
  const toplam = veri === undefined ? 0 : URETIM_AKISI_ASAMALARI.reduce((t, a) => t + veri.asamalar[a].toplam, 0);
  const sorunluToplam = veri === undefined ? 0 : URETIM_AKISI_ASAMALARI.reduce((t, a) => t + veri.asamalar[a].sorunlu, 0);

  // Aşama çipleri: satırı olan aşamalar ve seçili aşama; sorunlu sayısı varsa çip onu gösterir.
  const cipler = veri && (
    <div className="tc-tablo-cipler tc-emir-durum-cipleri tc-ua-cipler" role="group" aria-label="Aşamaya göre süz">
      <Dugme aria-pressed={asama === ''} onClick={() => { ilkSayfa(setAsama)(''); }}>Tüm aşamalar {toplam}</Dugme>
      {URETIM_AKISI_ASAMALARI.filter((a) => veri.asamalar[a].toplam > 0 || a === asama).map((a) => {
        const { toplam: n, sorunlu: h } = veri.asamalar[a];
        return (
          <Dugme key={a} aria-pressed={asama === a} simge={h > 0 ? 'alert' : undefined} data-sorunlu={h > 0 ? '' : undefined}
            aria-label={h > 0 ? `${URETIM_AKISI_ASAMA_ADLARI[a]} ${n}, ${h} sorunlu` : undefined}
            onClick={() => { ilkSayfa(setAsama)(a); }}>
            {URETIM_AKISI_ASAMA_ADLARI[a]} {h > 0 ? `${h} / ${n}` : n}
          </Dugme>
        );
      })}
    </div>
  );
  const satirlar = veri === undefined ? [] : emreGore ? emreGoreSirala(veri.satirlar) : veri.satirlar;
  // Toplamlar listelenen satırlardandır (süzgeç ve sayfa); başlıktaki kayıt sayısı ortak sayının yerine kendi rozetindedir.
  const grup: TabloGrubu<UretimAkisiSatiri> | undefined = !emreGore ? undefined : {
    yol: grupYolu,
    baslik: (yol) => {
      const t = grupToplami(satirlar, yol);
      const kayit = <Rozet ton="pasif">{t.kayit} kayıt</Rozet>;
      if (yol.length === 1) {
        const parca = satirlar.find((s) => s.emir?.no === yol[0] && s.parca !== null)?.parca;
        return (
          <span className="tc-ua-grup">
            <strong>{yol[0]}</strong>{parca ? <span>{parca.ad}</span> : null}
            <span className="tc-ua-grup-toplam" title={t.biten === null ? 'Biten: listede son operasyonun sağlam kaydı yok' : 'Biten: listede son operasyonun sağlamı'}>
              Biten {t.biten ?? YOK} · Hurda {t.hurda}
            </span>
            {kayit}
          </span>
        );
      }
      return <span className="tc-ua-grup">{yol[1]}<span className="tc-ua-grup-toplam">Sağlam {t.saglam} · Hurda {t.hurda}</span>{kayit}</span>;
    },
  };
  const gorunumler = (
    <div className="tc-tablo-cipler tc-ua-gorunum" role="group" aria-label="Görünüm">
      <Dugme aria-pressed={!emreGore} simge="clock" onClick={() => { setEmreGore(false); }}>Saat sırası</Dugme>
      <Dugme aria-pressed={emreGore} simge="layers" onClick={() => { setEmreGore(true); }}>Emre göre</Dugme>
    </div>
  );
  const suzgecler = (
    <div className="tc-ua-suzgec">
      <Secim etiket="Zaman" value={aralik} secenekler={ARALIKLAR} onChange={(o) => { ilkSayfa(setAralik)(o.target.value as UretimAkisiAraligi); }} />
      <Secim etiket="Kaynak" value={kaynak} bosSecenek="Tümü" secenekler={(Object.keys(KAYNAK) as UretimAkisiKaynagi[]).map((k) => ({ deger: k, baslik: KAYNAK[k].ad }))}
        onChange={(o) => { ilkSayfa(setKaynak)(o.target.value as UretimAkisiKaynagi | ''); }} />
      <IsaretKutusu etiket={`Yalnız sorunlu${veri ? ` (${sorunluToplam})` : ''}`} checked={yalnizSorunlu} onChange={(o) => { ilkSayfa(setYalnizSorunlu)(o.target.checked); }} />
      {gorunumler}
    </div>
  );

  return (
    <>
      <Yenile sorgu={sorgu} ad="Üretim akışı" />
      {suzgecler}
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && !veri && <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Üretim akışı alınamadı.')} yenile={() => { void sorgu.refetch(); }} />}
      {veri && (
        <>
          {veri.kesildi && <p className="tc-ua-not" role="status">Bu aralıkta çok kayıt var; en yeni kayıtlar listeleniyor. Aralığı daraltın.</p>}
          {emreGore && <p className="tc-ua-not">Toplamlar listelenen kayıtlardan; süzgeç ve sayfa değişince değişir.</p>}
          <div className="tc-ua-liste">
            <Tablo etiket="Üretim akışı" kip="kayit" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(s) => s.id} grup={grup}
              serit={(s) => (sorunlu(s) ? 'hata' : s.sonuc === 'bekliyor' || s.sonuc === 'engel_asildi' ? 'uyari' : null)}
              izgara={{ anahtar: IZGARA }} arac={{ sol: cipler, gorunum: { anahtar: IZGARA }, csv: { ad: 'uretim-akisi' } }}
              satirSec={setSecili} bosMesaj={yalnizSorunlu ? 'Bu aralıkta sorunlu kayıt yok' : 'Bu aralıkta kayıt yok'} mesgul={sorgu.isPlaceholderData}
              sayfalama={{ sayfa: veri.sayfa, sayfaBoyu: veri.sayfaBoyu, toplam: veri.toplam ?? 0, degistir: setSayfa, etiket: 'Üretim akışı sayfaları' }} />
          </div>
        </>
      )}
      <Pencere acik={secili !== null} kapat={() => { setSecili(null); }} baslik={secili === null ? 'Kayıt' : `${secili.islem}${secili.emir ? ` · ${secili.emir.no}` : ''}`} tur="yan">
        {secili !== null && <Ayrinti s={secili} />}
      </Pencere>
    </>
  );
}
