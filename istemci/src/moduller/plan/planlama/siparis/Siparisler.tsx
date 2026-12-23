import { useState } from 'react';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { planGuncel } from '../durum.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { FormluAcilim, type AcilimFormu } from './AcilimFormu.tsx';
import { BosHarita, GorunumBasligi, IsiIzgarasi, Lejant, TumSatirlar, type Secim as HucreSecimi } from './IsiHaritasi.tsx';
import { OrtusmeKarti, PartiBolmeKarti, PartiTaramasiKarti, useGorunumDegerlendiricisi } from './Degerlendirme.tsx';
import { KarTablosu } from './KarTablosu.tsx';
import { kayitliPlan, siparisAcilimi, siparisIsisi, type SiparisSatiri } from './kurallar.ts';
import { bitenler, simdiSaati } from '../motor/kurallar.ts';
import { useAn } from '../motor/saat.ts';
import { PlanDisiListesi } from './PlanDisiListesi.tsx';
import { useEmirNo } from '../ortak/emir-no.ts';
import { KOKPITTE_GOSTER_NOTU, KOKPITTE_KUR_NOTU, KOKPITTE_PLANLA, KOKPITTE_PLANLA_NOTU, kokpitteGoster } from '../kokpitte.ts';

// Siparişler (ysiparis): sipariş × hafta termin riski (zz30-isi ISI.ysiparis), satırın altında açılım (zz24-sade SADE.ysiparis,
// ortak sade kabuğu), "Tüm satırlar"da asıl sayfa (zz10 partiyi böl, zz11 parti taraması, zz16 örtüşme, zu-yan-sayfalar sSiparisKar). Motor isteyen araçlar
// yerinde pasif (357 b). Termin ve öncelik Üretim emirlerinden gelir; "Termini değiştir" yerinde pasif (222 a, Soru 466/1 a).
// Siparişin elle çarpanı ve tutarı burada yazılmaz (815, 699/3 a): plana yalnız emrin önceliği girer.

const TERMIN_SAHIBI = 'Termin Üretim emirlerinde değiştirilir.';

export function Siparisler({ calisma, komut, yetki, git, sec, depo, yenile }: PlanlamaEkranOzellikleri) {
  const [secim, secimYaz] = useState<HucreSecimi | null>(null);
  const p = kayitliPlan(calisma);
  const fg = yetki.maliyetOku;
  const an = useAn();
  const degerlendir = useGorunumDegerlendiricisi(depo, komut);
  const emirNo = useEmirNo(depo.receteRotaKaydi, depo.durum?.emirler);

  const disi = calisma ? <PlanDisiListesi D={calisma.D} simdi={simdiSaati(calisma, an)} emirNo={emirNo} acabilir={yetki.islemVar} /> : null;
  const tum = (
    <TumSatirlar>
      {yetki.planYaz && (
        <>
          <PartiBolmeKarti c={calisma} p={p} degerlendir={degerlendir} yenile={yenile} emirNo={emirNo} />
          <PartiTaramasiKarti c={calisma} p={p} emirNo={emirNo} />
          <OrtusmeKarti c={calisma} p={p} emirNo={emirNo} />
        </>
      )}
      <KarTablosu c={calisma} p={p} fg={fg} komut={fg ? komut : null} emirler={depo.durum?.emirler ?? null} emirNo={emirNo} />
    </TumSatirlar>
  );

  if (!calisma || !p) {
    return (
      <div className="tc-pys" data-parca="ysiparis">
        <GorunumBasligi simge="list" baslik="Siparişler" />
        <BosHarita metin="Plan kurulunca her siparişin hangi hafta biteceği burada görünür.">
          {yetki.planYaz && <Dugme tur="birincil" simge="play" title={KOKPITTE_KUR_NOTU} onClick={() => { kokpitteGoster({ git, sec }); }}>Planı kur</Dugme>}
        </BosHarita>
        {disi}
        {tum}
      </div>
    );
  }

  const c: PlanlamaCalismasi = calisma;
  const V = siparisIsisi(c, p, emirNo, simdiSaati(c, an), bitenler(depo.durum?.emirler, c.D).siparis);

  const acilim = (r: SiparisSatiri, ck: string) => {
    const A = siparisAcilimi(c.D, r); const s = r.s; const deg = { sip: s.id };
    const formlar: AcilimFormu[] = [
      { ad: 'Termini değiştir', etki: 'Yeni termin plana bir sonraki çözümde girer.', simge: 'flag', tanim: null, deg, kapali: TERMIN_SAHIBI },
    ];
    return (
      <FormluAcilim
        key={`${s.id}|${ck}`} baslik={A.baslik} simge="flag" ton={r.ton} neden={A.neden} bilgi={A.bilgi} formlar={formlar} kapat={() => { secimYaz(null); }}
        planEski={c.plan !== null && !planGuncel(c)} iyilestirYetkisi={yetki.planYaz}
        secenekler={[{ ad: `${r.ad} Kokpit'te`, etki: KOKPITTE_GOSTER_NOTU, simge: 'target', yap: () => { kokpitteGoster({ git, sec }, s.id); } }]}
      />
    );
  };

  return (
    <div className="tc-pys" data-parca="ysiparis">
      <GorunumBasligi
        simge="list" baslik="Siparişler" alt="Sipariş × hafta, termin riski" ust={V.ust}
        eylem={!planGuncel(c) && yetki.planYaz ? <Dugme tur="birincil" simge="target" title={KOKPITTE_PLANLA_NOTU} onClick={() => { kokpitteGoster({ git, sec }); }}>{KOKPITTE_PLANLA}</Dugme> : undefined}
      />
      {disi}
      <section className="tc-pys-ana" aria-label="Isı haritası">
        <Lejant ogeler={[
          { tur: 'kd', kd: 1, ad: '8 saatten az' }, { tur: 'kd', kd: 2, ad: 'Bir güne kadar' }, { tur: 'kd', kd: 3, ad: 'Üç güne kadar' }, { tur: 'kd', kd: 4, ad: 'Üç günden çok' },
          { tur: 'iyi', ad: 'Zamanında biter' }, { tur: 'is', ad: 'Üretimde' }, { tur: 'bayrak', ad: 'Termin haftası' },
        ]} />
        {V.satirlar.length
          ? <IsiIzgarasi etiket="Sipariş × hafta, termin riski" satirAd="Sipariş" genis="hafta" sutunlar={V.sutunlar} satirlar={V.satirlar} secim={secim} sec={secimYaz} gizliAd="zamanında" acilim={acilim} />
          : <BosHarita metin="Planda sipariş yok." />}
      </section>
      {tum}
    </div>
  );
}
