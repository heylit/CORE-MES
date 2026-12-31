import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Secim } from '../../../../ortak/arayuz/Alan.tsx';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { Pencere } from '../../../../ortak/arayuz/Pencere.tsx';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { YOK } from '../bicim.ts';
import { belgeEkle, BelgeBilgisiPenceresi, type BelgeBilgisi } from '../Ekler.tsx';
import { izNo, parcaDizini } from '../kurallar.ts';
import { KOL_AD } from '../sabitler.ts';
import type { BelgeBagi, BelgeKaydi, KmKoleksiyonu } from '../tipler.ts';
import { useKmKomutu, type KmVerisi } from '../veri.ts';
import '../gostergeler/k4.css';

// Belge bağlanabilen kayıtlar (uygulamanın newBelge seçenekleri): parça, lot, cihaz, tedarikçi, iş emri.
export function baglanacaklar(v: KmVerisi): { bagi: BelgeBagi; baslik: string }[] {
  return [
    ...parcaDizini(v).map((p) => ({ bagi: { col: 'parca', id: `p-${p.k}`, no: p.no, parcaNo: p.no }, baslik: `Parça ${p.no} ${p.ad || ''}`.trim() })),
    ...v.lot.filter((l) => l.tip !== 'reset').map((l) => ({ bagi: { col: 'lot', id: l._id, no: l.no ?? '', parcaNo: l.parcaNo ?? '' }, baslik: `Lot ${l.no ?? ''} ${l.parcaNo ?? ''}` })),
    ...v.dev.map((d) => ({ bagi: { col: 'dev', id: d._id, no: d.kod ?? '', parcaNo: '' }, baslik: `Cihaz ${d.kod ?? ''} ${d.ad ?? ''}` })),
    ...v.sup.map((s) => ({ bagi: { col: 'sup', id: s._id, no: s.kod || s.ad || '', parcaNo: '' }, baslik: `Tedarikçi ${s.ad ?? ''}` })),
    ...v.emir.map((e) => ({ bagi: { col: 'emir', id: e._id, no: e.no ?? '', parcaNo: e.parcaNo ?? '' }, baslik: `${e.tip ?? ''} ${e.no ?? ''}` })),
  ];
}

const varsayilanTur = (col: string): string => (col === 'dev' ? 'Kalibrasyon sertifikası' : col === 'sup' ? 'Tedarikçi sistem sertifikası' : 'Malzeme sertifikası');

export function BagliKayit({ veri, b }: { veri: KmVerisi; b: BelgeKaydi }) {
  const g = b.bagli;
  if (!g) return <>{YOK}</>;
  // İş emri bağı sahibindeki satırın ya da onunla eşleşen eski kendi kaydının kimliğidir (592 B1 c).
  const canli = g.col === 'emir'
    ? veri.emir.find((x) => x._id === g.id || x.eskiKimlikler?.includes(g.id)) ?? veri.eskiEmir?.find((x) => x._id === g.id)
    : (veri[g.col as KmKoleksiyonu] as readonly Record<string, unknown>[] | undefined)?.find((x) => x._id === g.id);
  return (
    <>
      {KOL_AD[g.col as KmKoleksiyonu] ?? g.col} {(canli && izNo(canli)) || g.no || ''}
      {g.parcaNo && <span className="tc-km-soluk"> {g.parcaNo}</span>}
      {!canli && g.col !== 'parca' && g.col !== 'hatali' && <span className="tc-km4-kotu"> (kayıt yok)</span>}
    </>
  );
}

function BagSecimi({ secenekler, kapat, sec }: { secenekler: { bagi: BelgeBagi; baslik: string }[]; kapat: () => void; sec: (b: BelgeBagi) => void }) {
  const [i, iYaz] = useState('0');
  return (
    <Pencere acik kapat={kapat} baslik="Belge nereye bağlanacak?"
      alt={<><Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme><Dugme onClick={() => { const s = secenekler[Number(i)]; if (s) sec(s.bagi); }}>Devam</Dugme></>}>
      <Secim etiket="Kayıt" value={i} onChange={(o) => iYaz(o.target.value)} secenekler={secenekler.map((s, n) => ({ deger: String(n), baslik: s.baslik }))} />
    </Pencere>
  );
}

// Belge yüklemenin tek yolu: dosya seçilir, nereye bağlanacağı sorulur (bağ hazırsa sorulmaz), bilgisi yazılır.
export function useBelgeYukleme(veri: KmVerisi): { yukle: (hazir?: { bagi: BelgeBagi; tur?: string } | null) => void; ekran: ReactNode } {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  const dosyaGirdisi = useRef<HTMLInputElement>(null);
  const [dosya, dosyaYaz] = useState<File | null>(null);
  const [bag, bagYaz] = useState<BelgeBagi | null>(null);
  const [hazirBag, hazirBagYaz] = useState<{ bagi: BelgeBagi; tur?: string } | null>(null);
  const secenekler = useMemo(() => baglanacaklar(veri), [veri]);
  const bitir = () => { dosyaYaz(null); bagYaz(null); hazirBagYaz(null); };
  const kaydet = async (f: File, bagi: BelgeBagi, b: Omit<BelgeBilgisi, 'bagli'>) => {
    bitir();
    bildir('bilgi', 'Belge yükleniyor…');
    try {
      await belgeEkle(komut, veri.kisi, f, { ...b, bagli: bagi });
      bildir('tamam', 'Belge eklendi');
    } catch (e) {
      bildir('hata', hataIletisi(e, e instanceof Error ? e.message : 'Belge yüklenemedi.'));
    }
  };
  return {
    yukle: (hazir = null) => {
      if (hazir === null && !secenekler.length) { bildir('hata', 'Önce bir parça, lot, cihaz veya tedarikçi kaydı olmalı.'); return; }
      hazirBagYaz(hazir);
      dosyaGirdisi.current?.click();
    },
    ekran: (
      <>
        <input ref={dosyaGirdisi} type="file" accept="application/pdf,image/*" hidden aria-label="Yüklenecek belge"
          onChange={(o) => { const f = o.target.files?.[0]; o.target.value = ''; if (f) { dosyaYaz(f); if (hazirBag) bagYaz(hazirBag.bagi); } }} />
        {dosya && !bag && <BagSecimi secenekler={secenekler} kapat={bitir} sec={bagYaz} />}
        {dosya && bag && (
          <BelgeBilgisiPenceresi dosya={dosya} tur={hazirBag?.tur ?? varsayilanTur(bag.col)} kapat={bitir} kaydet={(b) => void kaydet(dosya, bag, b)} />
        )}
      </>
    ),
  };
}
