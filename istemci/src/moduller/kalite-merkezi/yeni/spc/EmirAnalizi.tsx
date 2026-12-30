import { useEffect, useMemo, useRef, useState } from 'react';
import { AramaliSecim, DurumKutusu, Secim } from '../../../../ortak/arayuz/index.ts';
import { DURUMLAR, yeterlilikKur } from '../../studyo/yeterlilik.ts';
import { YeterlilikTablosu } from '../../studyo/YeterlilikTablosu.tsx';
import { useStudyoOzetleri } from '../../studyo/liste.ts';
import { useStudyoParcasi, useYeterlilik } from '../../studyo/veri.ts';
import type { KmTon } from '../kurallar.ts';
import { useParcaKaynaklari } from '../parcalar/kaynak.ts';
import type { KmVerisi } from '../veri.ts';
import { AnalizAyrintisi } from './AnalizAyrintisi.tsx';
import { analizNotlari, degerlerinIstatistigi, sinirDisiMi, type Analiz } from './hesap.ts';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';

const TON: Record<string, KmTon> = { tamam: 'iyi', hata: 'kotu', uyari: 'uyari' };
const sinir = (v: string | null): number | null => (v === null ? null : Number(v));

function KarakteristikAyrintisi({ veri, resim, no, pn, pa }: { veri: KmVerisi; resim: KmResim; no: number; pn: string; pa: string }) {
  const olcumler = useYeterlilik(resim.id).data;
  const balon = resim.balonlar.find((b) => b.no === no);
  if (olcumler === undefined || balon === undefined) return null;
  const satir = yeterlilikKur({ balonlar: [balon] }, olcumler.balonlar, olcumler.esikler)[0]!;
  const ad = `${String(no)} · ${balon.nominal}`;
  if (satir.n === 0) return <p className="tc-km2-not" role="status">{ad}: emirlerde girilmiş sayısal ölçüm yok.</p>;
  if (satir.durum === 'veri-az') {
    return <p className="tc-km2-not" role="status">{ad}: yetersiz veri. {satir.n} ölçüm var, en az {olcumler.esikler.enAzOlcum} gerekir; o sayıya kadar endeks ve grafik gösterilmez.</p>;
  }
  const degerler = olcumler.balonlar.find((b) => b.no === no)?.degerler ?? [];
  const lo = sinir(balon.alt), hi = sinir(balon.ust);
  const st = degerlerinIstatistigi(degerler);
  const a: Analiz = {
    pn, pa, ad, nominal: balon.nominal, lo, hi, noktalar: degerler.map((v) => ({ v })), st, cp: satir.cp, cpk: satir.cpk, pp: satir.pp, ppk: satir.ppk,
    sonuc: { metin: DURUMLAR[satir.durum].ad, ton: TON[DURUMLAR[satir.durum].ton] ?? '' },
    notlar: analizNotlari({ durum: satir.durum, ppk: satir.ppk, ppkEnAz: olcumler.esikler.ppkEnAz, st, sinirDisi: degerler.filter((v) => sinirDisiMi(v, lo, hi)).length, kirpildi: satir.kirpildi }),
  };
  return <AnalizAyrintisi veri={veri} a={a} kaynak={`${String(satir.emirSayisi)} emir`} />;
}

// Emirlerde girilen ölçümler: parça, resim ve balon seçilir; parça sayfasında parça bellidir, sorulmaz. Hesap Resim ve modeller'deki Cp / Cpk tablosuyla aynıdır.
export function EmirAnalizi({ veri, parcaNo }: { veri: KmVerisi; parcaNo?: number }) {
  const [secilen, malzemeNoYaz] = useState<number | null>(null);
  const malzemeNo = parcaNo ?? secilen;
  const [resimId, resimIdYaz] = useState<number | null>(null);
  const [secim, secimYaz] = useState<{ no: number } | null>(null);
  const ayrinti = useRef<HTMLDivElement>(null);
  // Ayrıntı çizildikten sonra kaydırılır; her basış yeni nesnedir, aynı satıra yeniden basmak da ayrıntıya götürür.
  useEffect(() => { if (secim !== null) ayrinti.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }, [secim]);
  const ozetler = useStudyoOzetleri();
  const balonlular = useMemo(() => (ozetler.data?.parcalar ?? []).filter((p) => p.balon > 0).map((p) => p.malzemeNo), [ozetler.data]);
  const kartlar = useParcaKaynaklari(parcaNo === undefined ? balonlular : [parcaNo]);
  const secenekler = balonlular
    .map((no) => ({ deger: String(no), baslik: kartlar.get(no)?.kod ?? String(no), alt: kartlar.get(no)?.ad ?? '' }))
    .sort((a, b) => a.baslik.localeCompare(b.baslik, 'tr'));
  const parca = useStudyoParcasi(malzemeNo);
  // Yeni revizyon önce gelir; eski revizyonun ölçümleri kendi resminde kalır.
  const resimler = (parca.data?.resimler ?? []).filter((r) => r.aktif && r.balonlar.length > 0)
    .sort((a, b) => Number(a.eski ?? false) - Number(b.eski ?? false) || b.id - a.id);
  const resim = resimler.find((r) => r.id === resimId) ?? resimler[0];
  const kart = malzemeNo === null ? undefined : kartlar.get(malzemeNo);

  return (
    <section aria-label="Emirlerde girilen ölçümler">
      <div className="tc-km2-iki-sutun">
        {parcaNo === undefined && <div className="tc-alan">
          <span className="tc-alan-etiket">Parça</span>
          <AramaliSecim etiket="Parça" yerTutucu="Parça seçin" secenekler={secenekler} deger={malzemeNo === null ? '' : String(malzemeNo)}
            sec={(d) => { malzemeNoYaz(d === '' ? null : Number(d)); resimIdYaz(null); secimYaz(null); }} />
        </div>}
        {resimler.length > 1 && resim && (
          <Secim etiket="Resim" value={String(resim.id)} onChange={(o) => { resimIdYaz(Number(o.target.value)); secimYaz(null); }}
            secenekler={resimler.map((r) => ({ deger: String(r.id), baslik: `${r.ad}${r.revizyon ? ` · Rev ${r.revizyon}` : ''}${r.eski === true ? ' (eski)' : ''}` }))} />
        )}
      </div>
      {parcaNo === undefined && ozetler.isError && <DurumKutusu durum="hata" hata={ozetler.error} yenile={() => { void ozetler.refetch(); }} />}
      {parcaNo === undefined && ozetler.data !== undefined && balonlular.length === 0 && <p className="tc-km2-kucuk">Balonlanmış resmi olan parça yok; ölçüler Resim ve modeller&apos;de tanımlanır.</p>}
      {malzemeNo !== null && (parca.isError ? <DurumKutusu durum="hata" hata={parca.error} yenile={() => { void parca.refetch(); }} />
        : parca.isPending ? <DurumKutusu durum="yukleniyor" />
          : resim === undefined ? <p className="tc-km2-kucuk">Bu parçanın balonlanmış resmi yok.</p>
            : (
              <>
                <p className="tc-km2-ipucu">Grafik ve rapor için tablodan karakteristik seçin.</p>
                <YeterlilikTablosu key={resim.id} resim={resim} secili={secim?.no ?? null} satirSec={(s) => { secimYaz({ no: s.no }); }} />
                <div ref={ayrinti} className="tc-km2-hedef">
                  {secim !== null && <KarakteristikAyrintisi veri={veri} resim={resim} no={secim.no} pn={kart?.kod ?? String(malzemeNo)} pa={kart?.ad ?? ''} />}
                </div>
              </>
            ))}
    </section>
  );
}
