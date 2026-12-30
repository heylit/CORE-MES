import { useState } from 'react';
import { denetimDofuMu } from '#paylasilan/denetim-dofu.ts';
import { CokSatir, Dugme, FormHucre, FormIzgara, Girdi, Rozet, Secim } from '../../../../ortak/arayuz/index.ts';
import { useAcilisParcasi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { trd } from '../bicim.ts';
import { DenetimKaynagi, DofKapat } from '../dof/DenetimDofu.tsx';
import { adimDegistir, adimSayisi, ETKINLIKLER, gecikti, kapanisHatasi, kayitGovdesi } from '../dof/dof-kurallari.ts';
import { bugun } from '../kurallar.ts';
import { D8, KAPALI } from '../sabitler.ts';
import type { Dof } from '../tipler.ts';
import { Bolum, useAdimYazimi, useYazili } from './ortak.tsx';
import type { AdimOzellikleri } from './KayitPenceresi.tsx';

type Alanlar = Pick<Dof, 'kokNeden' | 'aksiyon' | 'etkinlik' | 'etkinlikKanit'> & { adim?: number };

export function DofAdimi({ veri, yetki, komut, d: canli, formuAc, rapor }: AdimOzellikleri & { d: Dof; formuAc: () => void; rapor: () => void }) {
  const [degisen, degisenYaz] = useState<Alanlar>({});
  const [kapatiliyor, kapatiliyorYaz] = useState(false);
  const yazili = (Object.keys(degisen) as (keyof Alanlar)[]).some((k) => String(degisen[k] ?? '') !== String((k === 'adim' ? adimSayisi(canli) : canli[k]) ?? ''));
  useYazili(yazili);
  const { kayit: c, yeni, al } = useAcilisParcasi<Dof>(canli, (x) => [x.kokNeden, x.aksiyon, x.etkinlik, x.etkinlikKanit, x.adim, x.durum], yazili);
  const [neden, nedenYaz] = useState<string | null>(null);
  const adim = useAdimYazimi(yeni === null ? undefined : () => { al(yeni); degisenYaz({}); });
  const degistir = (x: Alanlar) => { nedenYaz(null); degisenYaz({ ...degisen, ...x }); };
  const d: Dof = { ...c, ...degisen };
  const denetimden = denetimDofuMu(c), adimNo = adimSayisi(d);
  const termin = <Rozet ton={gecikti(c, bugun()) ? 'hata' : 'bilgi'}>Termin {trd(c.termin)}</Rozet>;
  const kaydet = (kapat: boolean) => () => {
    const kayit = kayitGovdesi(kapat ? { ...d, durum: KAPALI } : d, bugun());
    const eksik = kapanisHatasi(kayit);
    if (eksik !== null) { nedenYaz(eksik); return; }
    adim.yaz(async () => { await komut.kaydet('capa', kayit); degisenYaz({}); });
  };
  // Koşulları dolmadan kapatma reddedilir; o zamana kadar asıl iş kaydetmektir.
  const kapanabilir = !denetimden && yetki.kapat && kapanisHatasi(kayitGovdesi({ ...d, durum: KAPALI }, bugun())) === null;
  const denetimKapat = denetimden && yetki.denetimDofuKapat && <Dugme simge="check" disabled={yazili || adim.suruyor} onClick={() => { kapatiliyorYaz(true); }}>DÖF'ü kapat</Dugme>;
  const pencere = kapatiliyor && <DofKapat veri={veri} yetki={yetki} c={canli} rapor={rapor} kapat={() => { kapatiliyorYaz(false); }} />;
  if (!yetki.yaz) {
    return (
      <Bolum baslik="DÖF" no={c.no} alt={termin}>
        {denetimden && <DenetimKaynagi c={c} />}
        <p>{c.baslik}</p>
        <p className="tc-km-soluk">{adimSayisi(c)}/8 adım tamam{c.sorumlu ? `, sorumlu ${c.sorumlu}` : ''}.</p>
        {denetimKapat && <div className="tc-km-u-ayir">{denetimKapat}</div>}
        {pencere}
      </Bolum>
    );
  }
  return (
    <Bolum baslik="DÖF" no={c.no} etkin alt={termin}>
      {denetimden && <DenetimKaynagi c={c} />}
      <FormIzgara>
        <FormHucre genislik="tam"><CokSatir etiket="Kök neden" rows={2} ipucu="Neden oldu ve neden yakalanmadı, ayrı ayrı yazın." value={d.kokNeden ?? ''} onChange={(e) => { degistir({ kokNeden: e.target.value }); }} /></FormHucre>
        <FormHucre genislik="tam"><CokSatir etiket="Kalıcı önlem" rows={2} value={d.aksiyon ?? ''} onChange={(e) => { degistir({ aksiyon: e.target.value }); }} /></FormHucre>
      </FormIzgara>
      <div className="tc-km-u-adimlar" role="group" aria-label="8D adımları">
        {D8.map((ad, i) => <Dugme key={ad} aria-pressed={adimNo > i} onClick={() => { degistir({ adim: adimDegistir({ ...d, durum: 'Açık' }, i + 1) ?? adimNo }); }}>{i + 1} {ad}</Dugme>)}
      </div>
      <FormIzgara>
        <FormHucre genislik="orta"><Secim etiket="Etkinlik doğrulaması" value={d.etkinlik || ETKINLIKLER[0]} onChange={(e) => { degistir({ etkinlik: e.target.value }); }} secenekler={ETKINLIKLER.map((x) => ({ deger: x, baslik: x }))} /></FormHucre>
        <FormHucre genislik="orta"><Girdi etiket="Doğrulama kanıtı" value={d.etkinlikKanit ?? ''} onChange={(e) => { degistir({ etkinlikKanit: e.target.value }); }} /></FormHucre>
      </FormIzgara>
      {neden !== null && <p className="tc-km-u-hata" role="alert">{neden}</p>}
      {denetimden && !yetki.denetimDofuKapat && <p className="tc-km-soluk">Denetim bulgusunu Genel Müdür ya da yardımcısı kapatır.</p>}
      {adim.hata}
      <div className="tc-km-u-ayir">
        <Dugme simge="edit" onClick={formuAc}>DÖF formunu aç</Dugme>
        <span className="tc-km-u-sira">
          <Dugme tur={kapanabilir ? 'ikincil' : 'birincil'} disabled={!yazili} yukleniyor={adim.suruyor} onClick={kaydet(false)}>Kaydet</Dugme>
          {denetimKapat}
          {!denetimden && yetki.kapat && <Dugme tur={kapanabilir ? 'birincil' : 'ikincil'} simge="check" disabled={adim.suruyor} onClick={kaydet(true)}>DÖF'ü kapat</Dugme>}
        </span>
      </div>
      {pencere}
    </Bolum>
  );
}
