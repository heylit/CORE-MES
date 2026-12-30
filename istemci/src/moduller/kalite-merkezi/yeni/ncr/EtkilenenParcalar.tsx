import { useRef, useState } from 'react';
import type { KmEtkilenenSorusu, KmYazGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { Girdi } from '../../../../ortak/arayuz/Alan.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { Pencere } from '../../../../ortak/arayuz/Pencere.tsx';
import { Rozet, type RozetTonu } from '../../../../ortak/arayuz/Rozet.tsx';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { etkilenenAlanHatasi, etkilenenCevabi, etkilenenToplami, siganCevap, type EtkilenenDegerleri } from './ncr-kurallari.ts';
import './ncr.css';

type Soru = KmEtkilenenSorusu['etkilenenParcalar'];
type Hal = Soru['satirlar'][number]['hal'];
export type EtkilenenCevabi = NonNullable<KmYazGovdesi['etkilenenParcalar']>;
export interface EtkilenenSorusu { soru: Soru; onceki: EtkilenenCevabi; ileti: string | null; bitir: (c: EtkilenenCevabi | null) => void }

const HAL: Readonly<Record<Hal, { ad: string; ton: RozetTonu; kapali?: string }>> = {
  serbest: { ad: 'Serbest', ton: 'tamam' }, sartli: { ad: 'Şartlı kabul', ton: 'uyari' }, karar_bekliyor: { ad: 'Karar bekliyor', ton: 'uyari' },
  hatali: { ad: 'Karar bekliyor', ton: 'pasif', kapali: 'kararı Hatalı parçalar\'da verilir' },
  kirmizi: { ad: 'Zaten kırmızı', ton: 'hata' }, yolda: { ad: 'Yolda', ton: 'pasif', kapali: 'teslim alınınca ayrı uygunsuzluk açın' }, kendi: { ad: 'Bu kayıtta', ton: 'pasif', kapali: 'bu kayıtla ayrıldı' },
};
const BOS_KAYIT = 'En az bir satıra adet yazın; hiçbiri etkilenmediyse 0 yazın.';
const virgul = (m: string): string => m.replace('.', ',');
const adet = (m: string, birim: string): string => `${virgul(m)} ${birim}`.trim();

// Tanınmayan soru (ekran sunucudan eskiyse) null: sunucunun iletisi gösterilir.
export function etkilenenSorusu(e: unknown): Soru | null {
  if (!(e instanceof ApiHatasi) || e.govde.kod !== 'ONAY_GEREKLI') return null;
  const soru = (e.govde.ayrinti as Partial<KmEtkilenenSorusu> | null | undefined)?.etkilenenParcalar;
  return soru !== undefined && Array.isArray(soru.lotlar) && Array.isArray(soru.satirlar) && soru.satirlar.every((s) => Object.hasOwn(HAL, s.hal)) ? soru : null;
}

function Toplam({ soru, degerler, bos }: { soru: Soru; degerler: EtkilenenDegerleri; bos: boolean }) {
  const { ayrilacak, zaten, yazilan, eksik, fazla } = etkilenenToplami(soru, degerler);
  const kirmizi = bos || fazla;
  const soz = bos ? BOS_KAYIT
    : fazla ? `Etkilenen miktar ${virgul(soru.miktar)}. Adetleri azaltın; miktarı değiştirmek için Vazgeç'e basın.`
      : `Kırmızı olacak ${ayrilacak}, zaten kırmızı ${zaten}${eksik === null ? '' : `, ${adet(eksik, soru.birim)} ayrılmayacak`}`;
  return (
    <p className={`tc-km-etkilenen-toplam${kirmizi ? ' tc-km-etkilenen-hata' : ''}`} role={kirmizi ? 'alert' : 'status'}>
      <b>Yazılan {yazilan} / {virgul(soru.miktar)}</b>
      <span>{soz}</span>
    </p>
  );
}

function Satir({ s, deger, degistir }: { s: Soru['satirlar'][number]; deger: string; degistir: (v: string) => void }) {
  const { ad, ton, kapali } = HAL[s.hal];
  const yer = `${s.aciklama}, ${adet(s.enCok, s.birim)}`;
  return (
    <li data-kapali={kapali !== undefined || undefined}>
      <div className="tc-km-etkilenen-parca">
        <strong>{s.parca}</strong>
        <Rozet ton={ton}>{ad}</Rozet>
        <span className="tc-km-ipucu">{kapali === undefined ? yer : `${yer}; ${kapali}`}</span>
      </div>
      {kapali === undefined && (
        <Girdi etiket="Etkilenen" aria-label={`${s.parca}, ${ad}, ${s.aciklama}: etkilenen, en çok ${adet(s.enCok, s.birim)}`} inputMode="decimal" autoComplete="off"
          value={deger} hata={etkilenenAlanHatasi(deger, s.enCok) ?? undefined} onChange={(o) => degistir(o.target.value)} />
      )}
    </li>
  );
}

// 5385: etkilenen parçayı kaliteci seçer. Adetler boş gelir: dolu gelen öneri okunmadan onaylanır, yanlış parça ayrılırdı.
export function EtkilenenPenceresi({ soru, onceki, ileti, bitir }: EtkilenenSorusu) {
  const [degerler, degerlerYaz] = useState<EtkilenenDegerleri>(() => siganCevap(soru, onceki));
  const [bos, bosYaz] = useState(false);
  const liste = useRef<HTMLUListElement>(null);
  const kaydet = () => {
    const hatali = liste.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]');
    if (hatali) { hatali.focus(); return; }
    if (etkilenenToplami(soru, degerler).fazla) return;
    const cevap = etkilenenCevabi(soru, degerler);
    if (cevap.length === 0) { bosYaz(true); return; }
    bitir(cevap);
  };
  const nerede = soru.lotlar.length === 1 ? `${soru.lotlar[0]!} lotunda` : 'Bu kayda uyan lotlarda';
  const kac = adet(soru.miktar, soru.birim);
  return (
    <Pencere acik baslik="Hangi parçalar etkilendi?" kapat={() => bitir(null)}
      alt={<><Toplam soru={soru} degerler={degerler} bos={bos} /><Dugme onClick={() => bitir(null)}>Vazgeç</Dugme><Dugme tur="birincil" onClick={kaydet}>Kaydet</Dugme></>}>
      {ileti !== null && <p className="tc-km-gkk-hata" role="alert">{ileti}</p>}
      <p className="tc-km-etkilenen-soz">
        {nerede} farklı durumda parçalar var. {soru.onceki === null ? `Etkilenen ${kac} hangileriyse yanına yazın.` : `Daha önce ${adet(soru.onceki, soru.birim)} belirlendi; kalan ${kac} hangileriyse yanına yazın.`}
      </p>
      <ul className="tc-km-etkilenen" ref={liste}>
        {soru.satirlar.map((s) => (
          <Satir key={s.anahtar} s={s} deger={degerler[s.anahtar] ?? ''} degistir={(v) => { bosYaz(false); degerlerYaz((d) => ({ ...d, [s.anahtar]: v })); }} />
        ))}
      </ul>
    </Pencere>
  );
}
