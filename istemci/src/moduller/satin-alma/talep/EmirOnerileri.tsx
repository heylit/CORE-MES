import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { EmirMalzemeOnerisi, EmirOnerileriCevabi, FasonOnTalep, TalepTuru } from '#paylasilan/sozlesme/satin-alma.ts';
import { AcilirBolum, Dugme, Simge } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import type { CizimOnerisi } from './Cizimler.tsx';
import { eklenecek, satirAciklamasi, satirUyarilari, sayi, topluAtlanir } from './emir-onerisi.ts';
import './emir-onerileri.css';

export type KalemDurumu = 'yok' | 'formda' | 'bekliyor';
interface Ozellikler {
  sorgu: { data: EmirOnerileriCevabi | undefined; isError: boolean; isFetching: boolean; refetch: () => unknown };
  tur: TalepTuru;
  // Formda (sırada bekleyenler dahil) bu emre yazılı miktar.
  formda: (malzemeNo: number) => { miktar: number; durum: KalemDurumu };
  adimDurumu: (isEmriId: number) => KalemDurumu;
  // Form öbür türde doluysa eklenen kalem sıradaki talebe gider; düğmenin adı bunu söyler.
  ayriTalep: (tur: 'malzeme' | 'hizmet') => boolean;
  malzemeEkle: (satirlar: readonly EmirMalzemeOnerisi[]) => void;
  // Kaç satırın eklendiğini ve atlandığını döner.
  hepsiniEkle: () => string | null;
  hizmetEkle: (o: FasonOnTalep) => void;
  beklemedenCikar: (tur: 'malzeme' | 'hizmet', no: number) => void;
  cizimler: readonly { oneri: CizimOnerisi; ekli: boolean }[];
  cizimEkle: (o: CizimOnerisi) => void;
  oncekiEmirden: number;
  oncekileriKaldir: () => void;
}

const Satir = ({ ad, alt, uyarilar = [], miktar, eylem }: { ad: ReactNode; alt?: string; uyarilar?: readonly string[]; miktar?: string; eylem?: ReactNode }) => (
  <li tabIndex={-1}>
    <span className="sa-emir-oneri-ad"><span>{ad}</span>{alt && <small>{alt}</small>}
      {uyarilar.map((u) => <small key={u} className="sa-emir-oneri-uyari">{u}</small>)}</span>
    {miktar !== undefined && <span className="sa-emir-oneri-miktar">{miktar}</span>}
    {eylem !== undefined && <span className="sa-emir-oneri-eylem">{eylem}</span>}
  </li>
);
const Grup = ({ ad, simge, children }: { ad: string; simge: SimgeAdi; children: ReactNode }) => (
  <div className="sa-emir-oneri-grup" role="group" aria-label={`Önerilen ${ad.toLocaleLowerCase('tr-TR')}`}>
    <span className="sa-emir-oneri-tur"><Simge ad={simge} boyut="k" /> {ad}</span>
    <div>{children}</div>
  </div>
);
const Eklendi = () => <span className="sa-emir-oneri-eklendi"><Simge ad="check" boyut="k" /> Eklendi</span>;
const Bekliyor = ({ ad, cikar }: { ad: string; cikar: () => void }) => (
  <><span className="sa-emir-oneri-eklendi">Sırada bekliyor</span><Dugme aria-label={`${ad}: sıradan çıkar`} onClick={cikar}>Çıkar</Dugme></>
);

// 5442: seçilen emrin kalan ihtiyacı. Kendiliğinden kalem eklenmez; liste okunamasa da form çalışır.
export function EmirOnerileri({ sorgu, tur, formda, adimDurumu, ayriTalep, malzemeEkle, hepsiniEkle, hizmetEkle, beklemedenCikar, cizimler, cizimEkle, oncekiEmirden, oncekileriKaldir }: Ozellikler) {
  const c = sorgu.data;
  const satirlar = c?.malzeme.durum === 'hesaplandi' ? c.malzeme.satirlar : [];
  const alinacaklar = satirlar.filter((s) => s.miktar > 0 || formda(s.malzeme.no).miktar > 0);
  const digerleri = satirlar.filter((s) => !alinacaklar.includes(s));
  const eklenir = alinacaklar.filter((s) => eklenecek(s.miktar, formda(s.malzeme.no).miktar) > 0);
  const m = c?.malzeme;
  const notlar = [
    ...(m?.durum === 'yetki-yok' ? ['Malzeme önerisi için üretim emirlerini görme yetkisi gerekir; kalemi elle yazabilirsiniz.'] : []),
    ...(m?.durum === 'hesaplanamadi' ? ['Malzeme ihtiyacı hesaplanamadı; kalemi elle yazın.'] : []),
    ...(m?.durum === 'hesaplandi' && alinacaklar.length === 0 ? ['Bu emir için alınacak malzeme yok.'] : []),
  ];
  const uyarilar = m?.durum !== 'hesaplandi' ? [] : [
    ...m.uyarilar,
    ...m.listeDisi.map((x) => `Emrin malzeme listesinde olmayan ${x.kod} için ${sayi(x.miktar)} ${x.birim} açık alım var (${x.no}).`),
    ...(m.kartsiz > 0 ? [`Bu emre bağlı kartsız ${String(m.kartsiz)} kalem var; aynı malzeme olabilir.`] : []),
  ];
  const malzemeAdi = (s: EmirMalzemeOnerisi) => <><b className="sa-talep-no">{s.malzeme.kod}</b> {s.malzeme.ad}</>;
  const malzemeEylemi = (s: EmirMalzemeOnerisi) => {
    const f = formda(s.malzeme.no);
    const kalan = eklenecek(s.miktar, f.miktar);
    if (f.durum === 'bekliyor') return <Bekliyor ad={s.malzeme.kod} cikar={() => beklemedenCikar('malzeme', s.malzeme.no)} />;
    if (kalan === 0) return <Eklendi />;
    return (
      <Dugme simge="plus" aria-label={`${s.malzeme.kod}: ${sayi(kalan)} ${s.birim} ekle`} onClick={() => malzemeEkle([s])}>
        {ayriTalep('malzeme') ? 'Malzeme talebi aç' : f.miktar > 0 ? 'Kalanı ekle' : 'Ekle'}</Dugme>
    );
  };
  // Basılan düğme yerini "Eklendi" yazısına bırakır; odak sayfaya düşmesin, klavyeyle gelen aynı satırdan sürsün.
  const [topluNot, topluNotYaz] = useState<string | null>(null);
  const emir = c?.emirId;
  useEffect(() => { topluNotYaz(null); }, [emir]);
  const kap = useRef<HTMLElement>(null);
  const basilan = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (basilan.current === null || (document.activeElement !== null && document.activeElement !== document.body)) return;
    (basilan.current.isConnected ? basilan.current : kap.current)?.focus({ preventScroll: true });
    basilan.current = null;
  });
  return (
    <section className="sa-emir-oneri" aria-label="Bu emrin ihtiyaçları" aria-busy={sorgu.isFetching} ref={kap} tabIndex={-1}
      onClickCapture={(o) => { const d = (o.target as HTMLElement).closest('button'); basilan.current = d === null ? null : d.closest('li') ?? kap.current; }}>
      <div className="sa-talep-serit">
        <span className="sa-talep-serit-ad">Bu emrin ihtiyaçları <span className="sa-talep-not">Eklemek için basın; kendiliğinden kalem eklenmez.</span></span>
        {eklenir.length > 1 && eklenir.some((s) => !topluAtlanir(s)) && !ayriTalep('malzeme') && <span className="sa-talep-serit-eylem"><Dugme simge="plus" onClick={() => topluNotYaz(hepsiniEkle())}>Hepsini ekle</Dugme></span>}
      </div>
      {topluNot !== null && <p className="sa-emir-oneri-satir" role="status">{topluNot}</p>}
      {oncekiEmirden > 0 && (
        <p className="sa-emir-oneri-satir">Önceki emirden {oncekiEmirden} kalem var; o emre bağlı kalır.
          <Dugme aria-label="Önceki emrin kalemlerini kaldır" onClick={oncekileriKaldir}>Kaldır</Dugme></p>
      )}
      {c === undefined && (sorgu.isError
        ? <p className="sa-emir-oneri-satir">İhtiyaçlar okunamadı; kalemleri elle yazabilirsiniz. <Dugme simge="rotate" onClick={() => { void sorgu.refetch(); }}>Yeniden dene</Dugme></p>
        : <p className="sa-emir-oneri-satir sa-talep-not" role="status">İhtiyaçlar okunuyor; beklemeden yazabilirsiniz.</p>)}
      {c !== undefined && (
        <Grup ad="Malzeme" simge="box">
          {notlar.map((n) => <p key={n} className="sa-talep-not">{n}</p>)}
          {uyarilar.map((u) => <p key={u} className="sa-emir-oneri-uyari">{u}</p>)}
          {alinacaklar.length > 0 && (
            <ul>{alinacaklar.map((s) => {
              const f = formda(s.malzeme.no).miktar;
              return <Satir key={s.malzeme.no} ad={malzemeAdi(s)} alt={[satirAciklamasi(s), f > 0 && f !== s.miktar ? `formda ${sayi(f)}` : ''].filter(Boolean).join(' · ')}
                uyarilar={satirUyarilari(s)} miktar={`${sayi(s.miktar)} ${s.birim}`} eylem={malzemeEylemi(s)} />;
            })}</ul>
          )}
          {digerleri.length > 0 && (
            <AcilirBolum baslik="Alınacağı kalmayan malzeme" sayi={digerleri.length}>
              <ul>{digerleri.map((s) => <Satir key={s.malzeme.no} ad={malzemeAdi(s)} alt={satirAciklamasi(s)} uyarilar={satirUyarilari(s)} miktar="Alınacak yok" />)}</ul>
            </AcilirBolum>
          )}
        </Grup>
      )}
      {(c?.hizmet ?? []).length > 0 && (
        <Grup ad="Hizmet" simge="wrench">
          <ul>{c!.hizmet!.map((o) => {
            const ad = o.adim === null ? `Op ${String(o.opNo)}` : `Op ${String(o.opNo)} · ${o.adim}`;
            const durum = adimDurumu(o.isEmriId);
            return <Satir key={o.isEmriId} ad={ad} alt={[o.parca?.ad, o.firmaAdi ?? 'firma seçilmedi'].filter(Boolean).join(' · ')} miktar={`${sayi(o.miktar)} ${o.birim}`}
              eylem={durum === 'bekliyor' ? <Bekliyor ad={ad} cikar={() => beklemedenCikar('hizmet', o.isEmriId)} /> : durum === 'formda' ? <Eklendi />
                : <Dugme simge={ayriTalep('hizmet') ? 'wrench' : 'plus'} aria-label={`${ad}: ${ayriTalep('hizmet') ? 'hizmet talebi aç' : 'ekle'}`}
                    title={ayriTalep('hizmet') ? 'Hizmet ayrı taleptir; malzeme talebi gönderilince form bu adımla açılır.' : undefined}
                    onClick={() => hizmetEkle(o)}>{ayriTalep('hizmet') ? 'Hizmet talebi aç' : 'Ekle'}</Dugme>} />;
          })}</ul>
        </Grup>
      )}
      {cizimler.length > 0 && (
        <Grup ad="Çizim" simge="file">
          <ul>{cizimler.map(({ oneri: o, ekli }) => {
            const sabit = o.secim.tur === 'cizim-merkezi' && c?.sabitCizim?.belgeId === o.secim.belgeId && c.sabitCizim.revizyonId !== o.secim.revizyonId ? c.sabitCizim : null;
            return <Satir key={o.ad + o.alt} ad={o.ad} alt={o.alt}
              uyarilar={sabit === null ? [] : [`Emir ${sabit.revKodu === null ? 'önceki revizyonla' : `Rev ${sabit.revKodu} ile`} açıldı; burada yayındaki revizyon eklenir.`]}
              eylem={ekli ? <Eklendi /> : <Dugme simge="plus" aria-label={`Emrin çizimi ${o.ad}: ekle`} onClick={() => cizimEkle(o)}>Ekle</Dugme>} />;
          })}</ul>
        </Grup>
      )}
      {tur === 'hizmet' && c?.hizmet?.length === 0 && <p className="sa-emir-oneri-satir sa-talep-not">Bu emrin talep bekleyen fason adımı yok.</p>}
    </section>
  );
}
