import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { KmEmirAdimi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import { Bant, DurumKutusu, Dugme, Rozet, SayfaBasligi, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../../../ortak/rota/kaydedilmemis-is.ts';
import { EmrinMuayeneleri } from '../../../uretim-emirleri/disari.ts';
import { sayiMetni, trd, YOK } from '../bicim.ts';
import { Ekler } from '../Ekler.tsx';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { AdimPenceresi } from './AdimPenceresi.tsx';
import { adimAcilir, halYazisi, isYazisi, KAYNAK_ADI, KILIT_NEDENI, kontrolLotuYazisi, olcumToplami, oran, planYazisi } from './emir-metinleri.ts';
import { useEmirKalitesi } from './emir-veri.ts';
import { FaiRaporuPenceresi } from './FaiRaporu.tsx';
import { Izlenebilirlik } from './Izlenebilirlik.tsx';
import { taslakVar } from './OlcumGirisi.tsx';
import { OlcumRaporuPenceresi } from './OlcumRaporu.tsx';
import { UygunlukBelgesiPenceresi } from './UygunlukBelgesi.tsx';

const RAPORLAR = { olcum: OlcumRaporuPenceresi, fai: FaiRaporuPenceresi, uygunluk: UygunlukBelgesiPenceresi };
const Soluk = ({ children }: { children: string }) => <span className="km-ek-soluk">{children}</span>;
// Fason ve dış kontrol adımının ölçümü burada değildir.
const baskaYerde = (a: KmEmirAdimi): string => (a.tur === 'fason' ? 'GKK' : 'Dış kontrol');

export function EmirKaliteSayfasi({ uretimEmriId, veri, yetki, git, geri }: Pick<EkranOzellikleri, 'veri' | 'yetki' | 'git'> & { uretimEmriId: number; geri: () => void }) {
  const yonlendir = useNavigate();
  const sorgu = useEmirKalitesi(uretimEmriId);
  const [acikAdim, acikAdimYaz] = useState<number | null>(null);
  const [acikRapor, acikRaporYaz] = useState<keyof typeof RAPORLAR | null>(null);
  const taslakli = taslakVar(uretimEmriId);
  useAyrilmaUyarisi('Kaydedilmemiş ölçü', taslakli);
  const e = sorgu.data;
  const geriDon = { etiket: 'Üretim emirleri', yap: geri };
  if (e === undefined) return (
    <div className="km-ek">
      <SayfaBasligi baslik="Üretim emri" simge="clipboard-check" geri={geriDon} />
      {sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />}
    </div>
  );
  const kayit = veri.emir.find((x) => x._id === `ue-${String(e.id)}`);
  const adim = e.adimlar.find((a) => a.isEmriId === acikAdim);
  const is = isYazisi(e.is);
  const Rapor = acikRapor === null ? null : RAPORLAR[acikRapor];
  const { parcaNo, malzemeNo } = e;
  const sutunlar: Sutun<KmEmirAdimi>[] = [
    { anahtar: 'op', baslik: 'Operasyon', kartta: true, hucre: (a) => <span className="km-ek-h"><b>{`OP ${String(a.opNo)} ${a.ad}`}</b>{a.istasyon !== null && <small>{a.istasyon}</small>}</span> },
    // Sığmayan tabloda adımın durumu kaydırmadan görünmelidir.
    { anahtar: 'durum', baslik: 'Durum', kartRozet: true, hucre: (a) => { const h = halYazisi(a); return <Rozet ton={h.ton}>{h.metin}</Rozet>; } },
    { anahtar: 'sayilan', baslik: 'Sayılan', kartta: true, hizala: 'sag', kirilmaz: true, hucre: (a) => oran(a.sayilan, a.adet) },
    { anahtar: 'lot', baslik: 'Kontrol lotu', kartta: true, hucre: (a) => (a.tur === 'kalite' ? kontrolLotuYazisi(a) : <Soluk>Yok</Soluk>) },
    { anahtar: 'kontrol', baslik: 'Kontrol planı', kartta: true, hucre: (a) => (!adimAcilir(a) ? <Soluk>{baskaYerde(a)}</Soluk> : a.balonlar.length === 0 ? <Rozet ton="hata">Yok</Rozet> : `${String(a.balonlar.length)} ölçü`) },
    { anahtar: 'numune', baslik: 'Numune planı', kartta: true, hucre: (a) => (!adimAcilir(a) ? <Soluk>{baskaYerde(a)}</Soluk> : a.plan === null ? <Rozet ton="uyari">Yok</Rozet> : <span className="km-ek-h">{planYazisi(a)}<small>{KAYNAK_ADI[a.plan.kaynak]}</small></span>) },
    { anahtar: 'olcum', baslik: 'Ölçüm', kartta: true, hizala: 'sag', hucre: (a) => {
      const t = olcumToplami(a.partiler);
      return <span className="km-ek-h">{t.toplam === 0 ? YOK : oran(t.yapilan, t.toplam)}{t.sinirDisi > 0 && <small className="km-ek-hata">{sayiMetni(t.sinirDisi)} sınır dışı</small>}{taslakVar(e.id, a.isEmriId) && <small className="km-ek-hata">Kaydedilmemiş ölçü var</small>}</span>;
    } },
    { anahtar: 'ac', baslik: '', sabit: 'sag', csv: false, eylem: true, hucre: (a) => (adimAcilir(a) ? <Dugme aria-label={`OP ${String(a.opNo)} aç`} onClick={() => { acikAdimYaz(a.isEmriId); }}>Aç</Dugme> : null) },
  ];
  const kunye: [string, string][] = [
    ['Parça', [parcaNo, e.parcaAdi].filter(Boolean).join(' ') || YOK],
    ['Resim', e.resimler.map((r) => `${r.ad}${r.revizyon ? ` Rev ${r.revizyon}` : ''}`).join(', ') || 'Yok'],
    ['Emir adedi', sayiMetni(e.adet)], ['Malzeme lotu', e.malzemeLotlari.join(', ') || YOK], ['Termin', trd(e.termin)],
  ];
  return (
    <div className="km-ek">
      <SayfaBasligi
        baslik={`${e.emirNo} kalite kontrolü`} simge="clipboard-check" geri={geriDon} alt={<Rozet ton={is.ton}>{is.metin}</Rozet>}
        eylemler={[
          { anahtar: 'emir', baslik: 'Üretim emrini aç', simge: 'list', sec: () => { void yonlendir(`/uretim-emirleri/${String(e.id)}`); } },
          ...(parcaNo === null ? [] : [{ anahtar: 'parca', baslik: 'Parçanın kalite sayfası', simge: 'box' as const, sec: () => { git('parcalar', { parca: parcaNo }); } }]),
          ...(malzemeNo === null ? [] : [{ anahtar: 'resim', baslik: 'Resim ve ölçüler', simge: 'ruler' as const, sec: () => { git('resimler', { on: { malzemeNo, emir: `ue-${String(e.id)}` } }); } }]),
          { anahtar: 'olcum', baslik: 'Ölçüm raporu', simge: 'file', sec: () => { acikRaporYaz('olcum'); } },
          { anahtar: 'fai', baslik: 'İlk parça raporu', simge: 'file', sec: () => { acikRaporYaz('fai'); } },
          { anahtar: 'uygunluk', baslik: 'Uygunluk belgesi', simge: 'file', sec: () => { acikRaporYaz('uygunluk'); } },
          ...(yetki.yaz ? [
            { anahtar: 'ncr', baslik: 'Uygunsuzluk bildir', simge: 'alert' as const, sec: () => { git('uygunsuzluklar', { ac: 'yeni', on: { emir: e.emirNo } }); } },
            { anahtar: 'lot', baslik: 'Lot kabul kaydı', simge: 'plus' as const, sec: () => { git('lot-kabul', { ac: 'yeni', on: { parcaNo: parcaNo ?? '', parcaAdi: e.parcaAdi ?? '', tedarikci: '', emir: e.emirNo } }); } },
          ] : []),
        ]}
      />
      <dl className="km-ek-kunye">{kunye.map(([ad, deger]) => <div key={ad}><dt>{ad}</dt><dd>{deger}</dd></div>)}</dl>
      {e.kilit !== null && <Bant ton="bilgi" rol="note">{KILIT_NEDENI[e.kilit]}</Bant>}
      {e.bostaPlanlar.length > 0 && (
        <Bant ton="bilgi" rol="note">{`${e.bostaPlanlar.map((p) => `OP ${String(p.opNo)}`).join(', ')} için bu emre yazılmış numune planı kullanılmıyor: operasyon emirden kalktı. Aynı operasyon yeniden eklenirse plan geri gelir.`}</Bant>
      )}
      <Tablo<KmEmirAdimi>
        etiket="Operasyonların kalite planı" kip="kayit" sikisik satirlar={e.adimlar} sutunlar={sutunlar} satirAnahtari={(a) => a.isEmriId} sabitSira
        satirSec={(a) => { if (adimAcilir(a)) acikAdimYaz(a.isEmriId); }} bosMesaj="Bu emrin operasyonu yok; kalite planı operasyonlardan gelir."
      />
      {adim && <AdimPenceresi key={adim.isEmriId} emir={e} adim={adim} yetki={yetki} git={git} kapat={() => { acikAdimYaz(null); }} />}
      {Rapor && <Rapor uretimEmriId={e.id} emirNo={e.emirNo} cikarabilir={yetki.yaz || yetki.onayla} kapat={() => { acikRaporYaz(null); }} />}
      <section>
        <Izlenebilirlik veri={veri} no={e.emirNo} git={git} bosMesaj="Bu emre bağlı lot kabul, muayene formu ya da NCR kaydı yok. Operasyonlarda girilen ölçümler yukarıdaki tablodadır." />
        <EmrinMuayeneleri emirId={e.id} cerceve={(icerik) => <section aria-label="Kaynağında muayene"><h3 className="tc-km2-bolum">Kaynağında muayene</h3>{icerik}</section>} />
        <div className="tc-km2-ekler">
          <Ekler veri={veri} yetki={yetki} kol="emir" kimlik={`ue-${String(e.id)}`} eskiKimlikler={kayit?.eskiKimlikler} no={e.emirNo} parcaNo={parcaNo ?? undefined} tur="Uygunluk sertifikası (CoC)" />
        </div>
      </section>
    </div>
  );
}
