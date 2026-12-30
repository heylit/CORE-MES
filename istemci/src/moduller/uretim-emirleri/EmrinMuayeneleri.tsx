import type { ReactNode } from 'react';
import type { EmrinMuayeneleriCevabi } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { MUAYENE_YAPAN_ADLARI } from '#paylasilan/kaynakta-muayene.ts';
import { DurumKutusu, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from './gorunum.ts';
import { emirBelgesiAdresi, useEmrinMuayeneleri } from './kaynakta-muayene.ts';
import { MuayeneBelgeleri } from './MuayeneBelgeleri.tsx';
import './muayene-belgeleri.css';

type Muayene = EmrinMuayeneleriCevabi['muayeneler'][number];

// 5526: verilen kararlar ve belgeleri, yalnız okunur. Karar Kalite Merkezi'nde verilir.
export function MuayeneKararlari({ emirId, m }: { emirId: number; m: Muayene }) {
  const s = m.satir;
  return (
    <>
      <p className="tc-emir-not">
        {[s.yer === 'firmada' ? `Firmada${s.yerAdi === null ? '' : `, ${s.yerAdi}`}` : `Bizde${s.yerAdi === null ? '' : `, ${s.yerAdi}`}`, `yapan: ${MUAYENE_YAPAN_ADLARI[s.yapan]}`].join(' · ')}
        {s.istenen.length > 0 && ` · istenen belge: ${s.istenen.join(', ')}`}
      </p>
      {m.kararlar.length === 0 ? <p className="tc-emir-not">Henüz karar yok.{s.bekleyen > 0 && ` ${String(s.bekleyen)} adet muayene bekliyor.`}</p> : (
        <ul className="tc-mb-kararlar">
          {m.kararlar.map((k) => (
            <li key={k.kararNo}>
              <span className="tc-mb-ad"><b>{k.kabul} kabul, {k.red} ret</b>{k.geriAlma !== null && <Rozet ton="pasif">Geri alındı</Rozet>}</span>
              <small>{[k.muayeneTarihi === null ? null : tarihMetni(k.muayeneTarihi), k.muayeneEden, k.kurulus].filter(Boolean).join(', ')}{k.aciklama !== null && `. ${k.aciklama}`}</small>
              {k.belgeler.map((b) => (
                <a key={b.ozet} className="tc-mb-bag" href={emirBelgesiAdresi(emirId, s.isEmriId, k.kararNo, b.ozet)} target="_blank" rel="noreferrer">
                  <Simge ad="file" boyut="k" />{b.belgeTuru === null ? b.ad : `${b.belgeTuru}: ${b.ad}`}
                </a>
              ))}
            </li>
          ))}
        </ul>
      )}
      {m.kararlar.length > 0 && s.bekleyen > 0 && <p className="tc-emir-not">{s.bekleyen} adet muayene bekliyor.</p>}
    </>
  );
}

// Adımın açılımı: tanımı rotadan gelen muayenede kararlar, eski düzende yüklenen belgeler.
export function AdimMuayenesi({ emirId, isEmriId, opNo, bitti }: { emirId: number; isEmriId: number; opNo: number; bitti: boolean }) {
  const q = useEmrinMuayeneleri(emirId);
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Muayene kararları okunamadı.')} yenile={() => { void q.refetch(); }} />;
  const m = q.data.muayeneler.find((x) => x.satir.isEmriId === isEmriId);
  if (m === undefined) return <MuayeneBelgeleri emirId={emirId} isEmriId={isEmriId} opNo={opNo} bitti={bitti} />;
  return (
    <section className="tc-at-kutu" aria-label={`OP ${String(opNo)} muayene kararları`}>
      <header className="tc-at-kutu-bas"><h4><Simge ad="clipboard-check" boyut="k" />Kaynağında muayene</h4><span className="tc-at-sayi">{m.satir.kabul} kabul, {m.satir.red} ret</span></header>
      <MuayeneKararlari emirId={emirId} m={m} />
    </section>
  );
}

// Emrin bütün muayeneleri; muayenesi olmayan ya da okunamayan (yetki) emirde bölüm hiç çizilmez.
export function EmrinMuayeneleri({ emirId, cerceve }: { emirId: number; cerceve: (icerik: ReactNode) => ReactNode }) {
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const okur = islemler.includes('sayfa.adim-durumu') || ADIMLI_OKUMA_ISLEMLERI.some((i) => islemler.includes(i));
  const q = useEmrinMuayeneleri(emirId, okur);
  if (!okur) return null;
  if (q.isError) return cerceve(<DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Muayene kararları okunamadı.')} yenile={() => { void q.refetch(); }} />);
  if (q.data === undefined || q.data.muayeneler.length === 0) return null;
  return cerceve(q.data.muayeneler.map((m) => <section key={m.satir.isEmriId} className="tc-mb-muayene" aria-label={`OP ${String(m.satir.opNo)} muayene kararları`}><h4>OP {m.satir.opNo}</h4><MuayeneKararlari emirId={emirId} m={m} /></section>));
}
