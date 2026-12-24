import { useState } from 'react';
import type { BekleyenAlisFaturasi } from '#paylasilan/sozlesme/logo.ts';
import { Dugme, Kart, Rozet } from '../../../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { BelgeDuzelt } from '../kayitlar/BelgeDuzelt.tsx';
import { noKilidi } from '../kayitlar/kurallar-duzelt.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { useBekleyenAlislar } from '../veri.ts';
import { kayitDegerleri, kayitEngeli, numarasizMetni, paraMetni } from './kurallar.ts';

const ILK_SATIR = 10;

// 4947 LOG-3 a: Logo'dan okunmuş, finansa girilmemiş alış faturaları. Kendiliğinden kayıt olmaz ve borca girmez; "Kayıt aç" alış formunu
// Logo'daki bilgiyle açar, vadeyi kişi yazar. Bekleyen yoksa ya da Logo okuması kapalıysa bölüm çizilmez.
export function BekleyenAlislar({ finans, yetki, kayitGir }: EkranOzellikleri) {
  const q = useBekleyenAlislar(yetki.oku);
  const [hepsi, hepsiYaz] = useState(false);
  const [numara, numaraYaz] = useState<{ belgeId: number; no: string } | null>(null);
  if (q.isError) {
    return <p className="tc-lu-serit" data-ton="uyari" role="alert"><span>Kayıt bekleyen alış faturaları okunamadı.</span><Dugme simge="rotate" onClick={() => { void q.refetch(); }}>Yeniden oku</Dugme></p>;
  }
  const satirlar = q.data?.satirlar ?? [];
  const belge = numara && finans ? finans.V.belgeById.get(numara.belgeId) : undefined;
  if (satirlar.length === 0) return null;
  const gorunen = hepsi ? satirlar : satirlar.slice(0, ILK_SATIR);
  return (
    <Kart baslik="Kayıt bekleyen alış faturaları" baslikEki={<Rozet ton="uyari">{satirlar.length}</Rozet>}>
      <p className="tc-lu-soluk">Logo&apos;da var, finansta yok. Kaydedilene kadar borca, KDV&apos;ye ve nakit planına girmez.</p>
      <ul className="tc-lu-bekleyen" aria-label="Kayıt bekleyen alış faturaları">
        {gorunen.map((f) => (
          <Satir key={`${f.cariKodu ?? ''}|${f.faturaNo}|${f.tarih}`} f={f} finans={finans} yetki={yetki} kayitGir={kayitGir} numaraYaz={(belgeId) => { numaraYaz({ belgeId, no: f.faturaNo.trim() }); }} />
        ))}
      </ul>
      {gorunen.length < satirlar.length && <Dugme onClick={() => { hepsiYaz(true); }}>{satirlar.length - gorunen.length} fatura daha göster</Dugme>}
      {numara && belge && finans && <BelgeDuzelt key={belge.id} belge={belge} finans={finans} yetki={yetki} yeniNo={numara.no} kapat={() => { numaraYaz(null); }} />}
    </Kart>
  );
}

function Satir({ f, finans, yetki, kayitGir, numaraYaz }: EkranOzellikleri & { f: BekleyenAlisFaturasi; numaraYaz: (belgeId: number) => void }) {
  const engel = finans ? kayitEngeli(f, finans.V) : null;
  const numarasiz = f.numarasizBelgeId === null ? undefined : finans?.V.belgeById.get(f.numarasizBelgeId);
  const kilit = numarasiz ? noKilidi(numarasiz) : null;
  return (
    <li>
      <span className="tc-lu-bekleyen-ana">
        <b>{f.firmaAdi ?? f.cariKodu ?? 'Cari kodu yok'}</b>
        <span className="tc-lu-soluk"><span className="mono">{f.faturaNo}</span> · {tarihMetni(f.tarih)}</span>
        {f.firmaId === null && <span className="tc-lu-soluk">Bu cari kodu hiçbir firmada yok; firmayı formda seçin.</span>}
        {numarasiz && <span className="tc-lu-soluk">{numarasizMetni(f, numarasiz)}{kilit && ` ${kilit}`}</span>}
        {engel && <span className="tc-lu-soluk">{engel}</span>}
      </span>
      <b className="tc-lu-bekleyen-tutar mono">{paraMetni(f.toplam, f.paraBirimi)}</b>
      {yetki.yaz && engel === null && (
        <span className="tc-lu-bekleyen-eylem">
          {numarasiz && kilit === null && <Dugme tur="birincil" onClick={() => { numaraYaz(numarasiz.id); }}>Numarasını yaz</Dugme>}
          <Dugme {...(numarasiz && kilit === null ? {} : { tur: 'birincil' as const })} disabled={!finans} aria-label={`${f.faturaNo} için kayıt aç`} onClick={() => { if (finans) kayitGir('alis', kayitDegerleri(f, finans.V)); }}>Kayıt aç</Dugme>
        </span>
      )}
    </li>
  );
}
