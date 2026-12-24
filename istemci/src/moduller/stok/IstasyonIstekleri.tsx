import { useState, type ReactNode } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { IstasyonSepetiCevabi, IstekKabulGovdesi, IstekReddetGovdesi, ItirazGovdesi, MalzemeIstegi, MalzemeIstegiCevabi, MalzemeIstekleriCevabi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Dugme, Girdi, Rozet, Secim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { istekDurumu, miktarGirdisi, miktarMetni, zamanMetni } from './gorunum.ts';
import { hataMetni, useStokKomutu } from './ortak.tsx';
import { IstekTeslimi } from './Hazirlik.tsx';
import { istekVerilir, yereGore } from './malzeme-isleri.ts';
import { MalzemeIsleri, type MalzemeKartiCizimi } from './MalzemeIsleri.tsx';
import { isMetni } from './kontrol-kurallar.ts';
import { useKontrol } from './kontrol.tsx';
import { useStatuAdi } from './statu.ts';
import { TeslimSatiri } from './TeslimSatiri.tsx';
import { useAcilanKartBildirimi } from './kart-bildirimi.tsx';

// Benden istenenler (soru 96; 4843): istasyonumdan istenenler kabul edilip teslim gönderilir ya da nedeniyle reddedilir; depocuda depodan
// istenenler de buradadır. Satır malzemenin gideceği yerdir. Okutarak alınanlara süre bitene kadar itiraz edilir; itiraz geri almaz: malzeme
// alanın istasyonunda serbestse iade teslimi açılır.
const DEPO_DURUMLARI = ['acik', 'stok_yok', 'hazirlaniyor'] as const;
const SAYFA = 100;
export function useDepoIstekleri(acik: boolean): { istekler: MalzemeIstegi[]; gizli: number; bekliyor: boolean; hata: unknown; yenile: () => void } {
  const l = useQueries({ queries: DEPO_DURUMLARI.map((durum) => ({
    queryKey: anahtarlar.liste('malzeme-istekleri', { durum, sayfa: 1, sayfaBoyu: SAYFA, sirala: 'acilis', yon: 'artan' }),
    queryFn: () => api.get<MalzemeIstekleriCevabi>(`/stok/malzeme-istekleri?${new URLSearchParams({ durum, sayfa: '1', sayfaBoyu: String(SAYFA), sirala: 'acilis', yon: 'artan' })}`),
    enabled: acik, refetchInterval: 60_000,
  })) });
  return {
    istekler: l.flatMap((x) => x.data?.satirlar ?? []).filter(istekVerilir),
    gizli: l.reduce((t, x) => t + Math.max(0, (x.data?.toplam ?? 0) - (x.data?.satirlar.length ?? 0)), 0),
    bekliyor: acik && l.some((x) => x.isPending), hata: l.find((x) => x.isError)?.error ?? null, yenile: () => { for (const x of l) if (x.isError) void x.refetch(); },
  };
}
export function IstasyonIstekleri({ istenenler, alinanlar, depo = false }: { istenenler: MalzemeIstegi[]; alinanlar: Teslim[]; depo?: boolean }) {
  const depodan = useDepoIstekleri(depo);
  const [verilen, setVerilen] = useState<MalzemeIstegi | null>(null);
  const kart = (i: MalzemeIstegi, ciz: () => ReactNode): MalzemeKartiCizimi => ({
    anahtar: `i${i.id}`, isId: i.uretimEmriId, isAd: i.urunAd ?? null, isNo: i.emirNo ?? null, yer: i.istasyonAd ?? `${i.kisiAd ?? 'İstasyonsuz'} (kişiye)`, ad: i.malzemeAd ?? `Malzeme #${i.malzemeId}`,
    miktar: miktarMetni(i.yoldaKismi?.kalan ?? i.miktar), durum: istekDurumu(i).etiket, ton: istekDurumu(i).ton, eylem: null, isi: null, ciz,
  });
  const kartlar = [
    ...istenenler.map((i) => kart(i, () => <IstenenSatir i={i} />)),
    ...depodan.istekler.filter((i) => !istenenler.some((x) => x.id === i.id)).map((i) => kart(i, () => <DepoIstegi i={i} ver={() => setVerilen(i)} />)),
  ];
  return (
    <>
      {depodan.bekliyor && <DurumKutusu durum="yukleniyor" />}
      {depodan.hata !== null && <DurumKutusu durum="hata" mesaj={hataMetni(depodan.hata)} yenile={depodan.yenile} />}
      {(kartlar.length > 0 || (depo && !depodan.bekliyor && depodan.hata === null)) && (
        <MalzemeIsleri ad="Benden istenenler" satir="yer" kartlar={kartlar} bos="Bekleyen istek yok"
          kur={(k) => [{ anahtar: 'istenen', baslik: 'Nereye götürülecek', gruplar: yereGore(k) }].filter((b) => b.gruplar.length > 0)} />
      )}
      {depodan.gizli > 0 && <p className="tc-stok-not" role="status">En eski istekler gösteriliyor; {depodan.gizli} istek daha var, Hazırlık'ta görünür.</p>}
      {alinanlar.length > 0 && (
        <>
          <h3 className="tc-stok-teslim-baslik">Okutarak alınanlar</h3>
          <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Okutarak alınanlar">{alinanlar.map((t) => <AlinanSatir key={t.id} t={t} />)}</ul>
        </>
      )}
      {verilen && <IstekTeslimi istek={verilen} kapat={() => setVerilen(null)} />}
    </>
  );
}

// Lot ve kaynak bugünkü teslim penceresinde seçilir; o pencere kontrol adımıdır.
function DepoIstegi({ i, ver }: { i: MalzemeIstegi; ver: () => void }) {
  const d = istekDurumu(i);
  return (
    <li className="tc-stok-kart">
      <span className="tc-stok-kart-ust">
        <strong className="tc-stok-kart-ad">{i.malzemeAd ?? `Malzeme #${i.malzemeId}`}</strong>
        <span className="tc-stok-kart-adet">{miktarMetni(i.yoldaKismi?.kalan ?? i.miktar)}</span>
      </span>
      <span className="tc-stok-kart-durum"><Rozet ton={d.ton}>{d.etiket}</Rozet><span>→ {i.istasyonAd ?? i.kisiAd ?? 'istasyonsuz'}</span><span className="tc-stok-mono">{i.no} · {zamanMetni(i.acilis)}</span></span>
      {i.aciklama && <span className="tc-stok-kart-alt">{i.aciklama}</span>}
      <div className="tc-stok-kart-eylem"><Dugme tur="birincil" simge="truck" onClick={ver}>Lot seç ve gönder</Dugme></div>
    </li>
  );
}

function IstenenSatir({ i }: { i: MalzemeIstegi }) {
  const statuAdi = useStatuAdi();
  const kaynakId = i.kaynakIstasyonId ?? null;
  const [miktar, setMiktar] = useState(() => miktarMetni(i.miktar).replace(/\./g, ''));
  const [satir, setSatir] = useState('0');
  const [redAcik, setRedAcik] = useState(false);
  const [neden, setNeden] = useState('');
  // Hangi parti ve statüden gideceği kaynak istasyonun sepetinden seçilir; kabul eden o istasyonun kapsamındadır.
  const sepet = useQuery({
    queryKey: ['stok', 'teslim-kutusu', 'sepet', kaynakId ?? 0],
    queryFn: () => api.get<IstasyonSepetiCevabi>(`/stok/teslim-kutusu/sepet?istasyonId=${kaynakId}`),
    enabled: kaynakId !== null,
  });
  const satirlar = (sepet.data?.satirlar ?? []).filter((x) => x.malzemeId === i.malzemeId && Number(x.miktar) > 0);
  const secili = satirlar[Number(satir)];
  const kartiSoyle = useAcilanKartBildirimi('gidiyor');
  const kabul = useStokKomutu((g: IstekKabulGovdesi) => api.post<MalzemeIstegiCevabi>(`/stok/malzeme-istekleri/${i.id}/kabul-et`, g).then((c) => { kartiSoyle(c.acilanKartlar); return c; }), `${i.no} kabul edildi; teslim gönderildi.`);
  const red = useStokKomutu((g: IstekReddetGovdesi) => api.post(`/stok/malzeme-istekleri/${i.id}/reddet`, g), `${i.no} reddedildi.`);
  const kontrol = useKontrol({ baslik: 'Gönderiyor musun?', dugme: 'Kabul et ve gönder', isler: !secili || miktar.trim() === '' ? [] : [{
    anahtar: `b${i.id}`, ad: i.malzemeAd ?? `Malzeme #${i.malzemeId}`, is: isMetni(i), miktar: miktarMetni(miktarGirdisi(miktar)), nereden: i.kaynakIstasyonAd ?? 'İstasyon', nereye: i.istasyonAd ?? i.kisiAd ?? 'istasyonsuz',
    not: secili.partiEtiketi, imza: `${i.miktar}|${secili.miktar}`,
    yaz: (kaynakKimligi) => kabul.komut.mutateAsync({ surum: i.surum, miktar: miktarGirdisi(miktar), partiId: secili.partiId, statuId: secili.statuId, kaynakKimligi }),
  }] });
  return (
    <li className="tc-stok-is tc-stok-teslim-satir">
      <div>
        <strong>{i.malzemeAd ?? `Malzeme #${i.malzemeId}`} · {miktarMetni(i.miktar)}</strong>
        <span>{i.kaynakIstasyonAd ?? 'İstasyon'} → {i.istasyonAd ?? 'istasyonsuz'} · {i.kisiAd ?? '—'}</span>
        <span className="tc-stok-mono">{i.no} · {zamanMetni(i.acilis)}</span>
        {i.aciklama && <span>{i.aciklama}</span>}
        {satirlar.length === 0 ? <span className="tc-stok-not">{sepet.isPending ? 'Sepet okunuyor…' : 'Bu istasyonda serbest yok; reddedin ya da gelince kabul edin.'}</span> : (
          <div className="tc-stok-dugmeler">
            {satirlar.length > 1 && (
              <Secim etiket="Parti" value={satir} onChange={(o) => setSatir(o.target.value)}
                secenekler={satirlar.map((x, n) => ({ deger: String(n), baslik: `${x.partiEtiketi ?? 'Partisiz'} · ${statuAdi(x.statuId)} · ${miktarMetni(x.miktar)}` }))} />
            )}
            <Girdi etiket="Gönderilen miktar" inputMode="decimal" value={miktar} onChange={(o) => setMiktar(o.target.value)} />
            <Dugme tur="birincil" simge="check" yukleniyor={kabul.komut.isPending} disabled={!secili || miktar.trim() === ''} onClick={() => kontrol.sor()}>Kabul et</Dugme>
          </div>
        )}
        <div className="tc-stok-dugmeler">
          <Dugme simge="x" onClick={() => setRedAcik((a) => !a)} aria-expanded={redAcik}>Reddet</Dugme>
        </div>
        {redAcik && (
          <div className="tc-stok-dugmeler">
            <Girdi etiket="Red nedeni" maxLength={200} value={neden} onChange={(o) => setNeden(o.target.value)} />
            <Dugme tur="tehlike" yukleniyor={red.komut.isPending} disabled={neden.trim() === ''} onClick={() => red.komut.mutate({ surum: i.surum, neden })}>Reddi gönder</Dugme>
          </div>
        )}
      </div>
      <Rozet ton="uyari">Bekliyor</Rozet>
      {kontrol.pencere}
      {kabul.onayPenceresi}
    </li>
  );
}

export function AlinanSatir({ t }: { t: Teslim }) {
  const [acik, setAcik] = useState(false);
  const [neden, setNeden] = useState('');
  const itiraz = useStokKomutu((g: ItirazGovdesi) => api.post(`/stok/teslimler/${t.id}/itiraz`, g), `${t.no} için itiraz yazıldı.`, () => setAcik(false));
  return (
    <TeslimSatiri t={t}>
      {t.itiraz ? <span>İtiraz: {t.itiraz.neden} · {t.itiraz.kisiAd ?? '—'}{t.itiraz.iadeTeslimId ? ' · iade teslimi açıldı' : ''}</span> : (
        <>
          {t.itirazSonu && <span>İtiraz süresi: {zamanMetni(t.itirazSonu)}</span>}
          <div className="tc-stok-dugmeler"><Dugme simge="x" onClick={() => setAcik((a) => !a)} aria-expanded={acik}>İtiraz et</Dugme></div>
          {acik && (
            <div className="tc-stok-dugmeler">
              <Girdi etiket="İtiraz nedeni" maxLength={200} value={neden} onChange={(o) => setNeden(o.target.value)} />
              <Dugme tur="tehlike" yukleniyor={itiraz.komut.isPending} disabled={neden.trim() === ''} onClick={() => itiraz.komut.mutate({ surum: t.surum, neden })}>İtirazı gönder</Dugme>
            </div>
          )}
        </>
      )}
    </TeslimSatiri>
  );
}
