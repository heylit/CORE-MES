import { useEffect, useRef, useState, type ReactNode } from 'react';
import { bekleyenHataliMetni } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { BekleyenHatali, Bekletme, EmirAyrintiCevabi, EmirIlerlemesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme } from '../../ortak/arayuz/index.ts';
import { beklemeNedeni, beklemeSuresi } from './Bekletme.tsx';
import type { AdimSatirEki } from './AdimSatiri.tsx';
import { isAdi } from './dal-gruplari.ts';
import { SonDurumHucresi } from './DurumHucreleri.tsx';
import { bitenUrun, farkMetni, gunMetni, planBitisiMetni, zamanMetni } from './gorunum.ts';
import { useSonDurumGecmisi } from './SonDurum.tsx';
import { TeslimBagi } from './TeslimBagi.tsx';

// Emir sayfasının sekmelerden önceki bölümü (5660): tek satır künye, altı parçalı aşama çubuğu ve yalnız varsa çizilen uyarı bandı.
type Emir = EmirAyrintiCevabi['emir'];

// Emir bu sırayla ilerler; iptal yan yoldur. "Kapanış onayı" üretimi biten emrin kalite ve müdür onayıdır (1082 a).
const ASAMALAR = ['Taslak', 'Planlı', 'Üretimde', 'Üretimi bitti', 'Kapanış onayı', 'Kapandı'] as const;

// Şu anki aşamanın sırası; kapanmış emirde hepsi geçilmiştir (ASAMALAR.length), iptalde -1.
export function asamaSirasi(e: Pick<Emir, 'durum'> & { kapanisSonucu?: string | null } & { bekleyenHatali?: BekleyenHatali | undefined }): number {
  switch (e.durum) {
    case 'taslak': return 0;
    case 'planli': return 1;
    case 'basladi': return 2;
    // Hatalı parçası sonuçlanmamış emir kapanış onayına düşmez.
    case 'bitti': return e.kapanisSonucu ? ASAMALAR.length : e.bekleyenHatali ? 3 : 4;
    case 'iptal': return -1;
  }
}

export function AsamaCubugu({ emir }: { emir: Emir }) {
  const n = asamaSirasi(emir);
  if (n < 0) return null;
  const sira = Math.min(n, ASAMALAR.length - 1);
  return (
    <span className="tc-emir-asama" role="img" aria-label={`Aşama ${String(sira + 1)} / ${String(ASAMALAR.length)}: ${ASAMALAR[sira] ?? ''}`} title={ASAMALAR.join(' · ')}>
      {ASAMALAR.map((a, i) => <i key={a} data-hal={i < n ? 'gecti' : i === n ? 'simdi' : undefined} />)}
      <small>{ASAMALAR[sira]} {sira + 1}/{ASAMALAR.length}</small>
    </span>
  );
}

// 4282: üst kaydın adedi partilerindedir ("2 parti, 100 adet"); özet gelmediyse yalnız "Partilerde".
export const partiMetni = (o: EmirAyrintiCevabi['partiOzeti']): string => (o ? `${String(o.parti)} parti, ${String(o.adet)} adet` : 'Partilerde');

// Şu an hangi adımda: çalışan adım, yoksa sıradaki bekleyen. Adımı olmayan emirde null.
function suAnkiAdim(il: EmirIlerlemesi | null) {
  const a = il?.adimlar ?? [];
  return a.find((x) => x.durum === 'calisiyor') ?? a.find((x) => x.durum === 'bekliyor') ?? null;
}

type SuAn = { deger: ReactNode; alt: ReactNode; ton?: 'uyari' | 'hata' | undefined };
function suAn(veri: EmirAyrintiCevabi, bekleme: Bekletme | null, statu: AdimSatirEki['statu']): SuAn {
  const { emir } = veri;
  const canli = emir.canli ?? null;
  if (emir.ustKayit === true && (emir.durum === 'planli' || emir.durum === 'basladi')) {
    return { deger: 'Partilerde üretilir', alt: emir.durum === 'basladi' ? 'Partilerden biri başladı' : 'Partiler henüz başlamadı' };
  }
  if (bekleme) return { deger: 'Beklemede', alt: [beklemeNedeni(bekleme), beklemeSuresi(bekleme)].filter(Boolean).join(' · '), ton: 'uyari' };
  if (emir.birlestigiEmir) return { deger: `${emir.birlestigiEmir.emirNo} emriyle birleşti`, alt: 'Adedi o emre geçti' };
  if (emir.durum === 'iptal') return { deger: 'İptal edildi', alt: zamanMetni(emir.iptal) };
  if (emir.durum === 'bitti') {
    return emir.bekleyenHatali ? { deger: bekleyenHataliMetni(emir.bekleyenHatali), alt: 'Emir hepsi sonuçlanınca kapanır', ton: 'uyari' }
      : { deger: 'Bütün adımlar bitti', alt: farkMetni(emir.adet, emir.saglamAdet) };
  }
  if (emir.durum === 'taslak') return { deger: 'Plana alınmadı', alt: 'Plana alınınca terminale gider.' };
  const adim = suAnkiAdim(veri.ilerleme ?? null);
  if (adim === null) return { deger: 'Adım yok', alt: null };
  const durdu = canli?.durusNedeni ?? null;
  const st = statu(adim.opNo);
  const statuMetni = st ? `${st.ad}${st.kisi ? ` · ${st.kisi}` : ''}` : null;
  return {
    deger: isAdi({ opNo: adim.opNo, dal: adim.dal === null || adim.rotaOpNo === undefined ? null : { ad: adim.dal, kaynakOpNo: adim.rotaOpNo } }, adim.ad),
    alt: durdu ? `Durdu: ${durdu.ad}${canli?.durusBaslangic ? ` · ${zamanMetni(canli.durusBaslangic) ?? ''}` : ''}`
      : adim.durum === 'calisiyor' ? `${statuMetni ?? 'Çalışıyor'} · ${String(adim.yapilan)} / ${String(adim.hedef)}` : st?.hazirlikDurusu ?? `Sırada · ${statuMetni ?? 'başlamadı'}`,
    ton: durdu || st?.ton === 'hata' ? 'hata' : canli?.calisma === 'durakli' || st?.ton === 'uyari' ? 'uyari' : undefined,
  };
}

// Teslim gündür, plan bitişi andır: an İstanbul gününe çevrilmeden karşılaştırılırsa gece yarısından sonraki bitiş bir gün erken okunur.
const istanbulGunu = (an: string): string => new Date(an).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
export const teslimdenSonra = (e: Pick<Emir, 'termin' | 'planBitis'>): boolean => e.termin != null && e.planBitis != null && istanbulGunu(e.planBitis) > e.termin;

function Kalem({ ad, deger, alt, cubuk = null, ton }: { ad: string; deger: ReactNode; alt?: ReactNode; cubuk?: number | null; ton?: 'uyari' | 'hata' | undefined }) {
  return (
    <div data-ton={ton}>
      <dt>{ad}</dt>
      <dd>
        <b>{deger}</b>
        {cubuk !== null && <progress max={100} value={cubuk} aria-label={`${ad} yüzde ${String(cubuk)}`} />}
        {alt != null && alt !== '' && <small>{alt}</small>}
      </dd>
    </div>
  );
}

function EmrinSonDurumu({ emir, yazar }: { emir: Emir; yazar: boolean }) {
  const gecmis = useSonDurumGecmisi(emir.id);
  return (
    <div className="tc-emir-kunye-not">
      <dt>Son durum</dt>
      <dd>{gecmis.isPending ? '…' : gecmis.isError ? 'Okunamadı' : !yazar && gecmis.data.kayitlar[0]?.metin == null ? '—' : <SonDurumHucresi emirId={emir.id} emirNo={emir.emirNo} isEmriId={null} sonDurum={gecmis.data.kayitlar[0] ?? null} yazilir={yazar} />}</dd>
    </div>
  );
}

export function Kunye({ veri, bekleme, statu, sonDurum }: { veri: EmirAyrintiCevabi; bekleme: Bekletme | null; statu: AdimSatirEki['statu']; sonDurum: { gorur: boolean; yazar: boolean } }) {
  const { emir } = veri;
  const il = veri.ilerleme ?? null;
  const urun = bitenUrun(emir);
  const hurda = emir.canli?.hurda ?? 0;
  const ust = emir.ustKayit === true;
  const simdi = suAn(veri, bekleme, statu);
  const gecikir = teslimdenSonra(emir) && emir.bitis === null && emir.iptal === null;
  return (
    <div className="tc-emir-kunye-kap" role="group" aria-label="Emrin özeti">
      <dl className="tc-emir-kunye">
        {ust ? <Kalem ad="Biten ürün" deger="Partilerde" alt={partiMetni(veri.partiOzeti)} /> : (
          <Kalem ad="Biten ürün" deger={`${urun.adet === null ? '—' : String(urun.adet)} / ${String(emir.adet)}`} alt={hurda > 0 ? `${String(hurda)} hurda` : null}
            cubuk={urun.adet === null || emir.adet === 0 ? null : Math.min(100, Math.floor((urun.adet / emir.adet) * 100))} />
        )}
        {ust ? <Kalem ad="Rota" deger="Partilerde" /> : (
          <Kalem ad="Rota" deger={il === null ? '—' : `${String(il.adimlar.filter((a) => a.durum === 'tamam').length)} / ${String(il.adimlar.length)} iş`} cubuk={il?.rota ?? null} />
        )}
        <Kalem ad="Şu an" {...simdi} />
        <Kalem ad="Teslim" deger={emir.termin == null ? '—' : gunMetni(emir.termin)} alt={<TeslimBagi emirId={emir.id} />} />
        {emir.bitis !== null ? <Kalem ad="Bitiş" deger={zamanMetni(emir.bitis)} />
          : <Kalem ad="Planlanan bitiş" ton={gecikir ? 'hata' : undefined} alt={gecikir ? 'Teslimden sonra' : null}
            deger={planBitisiMetni(emir) ?? '—'} />}
        {sonDurum.gorur && <EmrinSonDurumu emir={emir} yazar={sonDurum.yazar} />}
      </dl>
    </div>
  );
}

// Uyarılar kendi verisini kendisi okur ve gerek yoksa hiç çizilmez; kaç tanesinin göründüğü ancak çizilince bilinir. İşi durduran uyarı
// katlanmaz; ötekilerden toplamı ikiyi geçenler tek düğmenin ardındadır. Yeni uyarı ilgili gruba çocuk olarak eklenir.
const ACIK_UYARI = 2;
export function UyariBandi({ durduran, oteki }: { durduran: ReactNode; oteki: ReactNode }) {
  const [ust, alt] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const [sayi, sayiYaz] = useState({ durduran: 0, oteki: 0 });
  const [acik, acikYaz] = useState(false);
  useEffect(() => {
    const [u, a] = [ust.current, alt.current];
    if (u === null || a === null) return undefined;
    const say = () => { sayiYaz((o) => (o.durduran === u.childElementCount && o.oteki === a.childElementCount ? o : { durduran: u.childElementCount, oteki: a.childElementCount })); };
    say();
    const g = new MutationObserver(say);
    g.observe(u, { childList: true });
    g.observe(a, { childList: true });
    return () => { g.disconnect(); };
  }, []);
  const gorunen = Math.max(0, ACIK_UYARI - sayi.durduran);
  const kalan = Math.max(0, sayi.oteki - gorunen);
  return (
    <div className="tc-emir-uyarilar" data-bos={sayi.durduran + sayi.oteki === 0 || undefined}>
      <div ref={ust} className="tc-emir-uyari-grubu">{durduran}</div>
      <div ref={alt} className="tc-emir-uyari-grubu" data-gorunen={acik || kalan === 0 ? undefined : gorunen}>{oteki}</div>
      {kalan > 0 && <Dugme simge="chev-down" aria-expanded={acik} onClick={() => { acikYaz(!acik); }}>{acik ? 'Uyarıları topla' : `${String(kalan)} uyarı daha`}</Dugme>}
    </div>
  );
}
