import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FasonBirakGovdesi, FasonTasiCevabi, FasonTasiGovdesi, FasonTasimaCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useEkranGorunur } from '../../ortak/rota/kalici.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';
import { HaritadaGoster } from '../atolye/disari.ts';
import { alanMetni, alanSecenegi } from './sevkiyat-alani-metni.ts';
import { useAraStok } from './statu.ts';
import { useTeslimEtiketi } from './teslim-etiketi.tsx';
import { useBirakmaEtiketi } from './uretim-etiketi.tsx';

type Kaynak = FasonTasimaCevabi['kaynaklar'][number];
export type FasonTasimaYeri = Pick<Kaynak, 'malzemeId' | 'statuId'> & ({ istasyonId: number } | { konumId: number });
const kaynakAnahtari = (k: Kaynak): string => `${String(k.konumId)}:${String(k.malzemeId)}:${String(k.statuId ?? '')}`;
const kaynakAdi = (k: Kaynak, adet: number, statu: string | null): string => `${k.ad}${statu === null ? '' : ` · ${statu}`}${k.dallar.length > 0 ? ` · OP ${k.dallar.join(', ')} parçası` : ''} · ${String(adet)} adet`;
type Soz = 'al' | 'bırak' | 'götür';
const BASLIK: Record<Soz, string> = { al: 'Sevkiyat alanına al', 'bırak': 'Çıkış alanına bırak', 'götür': 'Sevkiyat alanına götür' };

// 5031: fasona gidecek parça sevkiyat alanında bekler. Depo ve terminal aynı pencereyle taşır; adet, ekranın gördüğü kalanla birlikte gider,
// o arada başkası taşıdıysa sunucu reddeder ve pencere yeni kalanı gösterir.
// soz: açan düğmenin sözü. Depo parçayı alana alır, bırakılmışı da alır. Operatör çıkış alanına bırakır (stok yerinden oynamaz) ya da alana
// götürür; ikisinde de yalnız henüz bırakmadığını verir ve depo teslim alana kadar sorumlusu odur (5415).
// yer: terminalde basılan satırın ya da depoda okutulan parçanın yeri. Parça başka istasyonda da durabilir; satırınki seçili gelir, listede yoksa kişi kendi seçer, yoksa stok
// okumadan onaylayanın başka istasyonundan düşerdi.
export function FasonTasimaPenceresi({ isEmriId, kapat, soz = 'al', yer }: { isEmriId: number; kapat: () => void; soz?: Soz; yer?: FasonTasimaYeri }) {
  const ad = BASLIK[soz];
  const adedi = (k: Kaynak): number => (soz === 'al' ? k.kalan : k.birakilabilir);
  const b = useQuery({ queryKey: anahtarlar.ayrinti('fason-tasima', isEmriId), queryFn: () => api.get<FasonTasimaCevabi>(`/stok/fason-adimlari/${String(isEmriId)}/tasima`) });
  // Terminal başka sayfaya geçince kurulu kalır; haritaya giden bağlantıdan sonra pencere öndeki sayfayı örtmez, dönünce yerindedir.
  const gorunur = useEkranGorunur();
  const [secilen, setSecilen] = useState<string | null>(null);
  const [alan, setAlan] = useState<string | null>(null);
  const [adet, setAdet] = useState<string | null>(null);
  const [kaynakKimligi] = useState(() => yeniIstekKimligi());
  const yazilan = useRef<FasonTasiCevabi | null>(null);
  const etiketle = useTeslimEtiketi();
  const birakmaEtiketi = useBirakmaEtiketi();
  const { bildir } = useBildirim();
  const araStok = useAraStok();
  const statusu = (k: Kaynak): string | null => araStok(k.statuId)?.rozet ?? null;
  const { komut, onayPenceresi } = useStokKomutu(
    (g: FasonBirakGovdesi | FasonTasiGovdesi) => korumaliPost<FasonTasiCevabi>(`/stok/fason-adimlari/${String(isEmriId)}/${soz === 'bırak' ? 'birak' : 'alana-tasi'}`, g).then((c) => { yazilan.current = c; return c; })
      // Yazılan adet reddedilince durur; kendiliğinden yerdekinin tamamına dönmez.
      .catch((h: unknown) => { void b.refetch(); throw h; }),
    null, () => {
      const c = yazilan.current;
      if (c !== null && c.teslimler.length > 0) { bildir('tamam', 'Parça sevkiyat alanına alındı.'); etiketle(c.teslimler); }
      else if (c !== null) birakmaEtiketi(c.etiketler, soz === 'bırak' ? 'Parça çıkış alanına bırakıldı; depo alacak.' : 'Parça sevkiyat alanına götürüldü; depo teslim alacak.');
      if (c !== null && c.uyari !== null) bildir('uyari', c.uyari);
      kapat();
    });
  const d = b.data;
  const yerler = d?.kaynaklar.filter((k) => adedi(k) > 0) ?? [];
  const kaynaklar = yerler.filter((k) => k.alinir);
  const kaynak = kaynaklar.find((k) => kaynakAnahtari(k) === secilen)
    ?? (yer === undefined ? kaynaklar[0] : kaynaklar.find((k) => ('konumId' in yer ? k.konumId === yer.konumId : k.istasyonId === yer.istasyonId) && k.malzemeId === yer.malzemeId && k.statuId === yer.statuId));
  const hedef = alan ?? (d?.alanlar.length === 1 ? String(d.alanlar[0]!.konumId) : '');
  const hedefAlani = d?.alanlar.find((a) => String(a.konumId) === hedef);
  const girilen = adet ?? (kaynak ? String(adedi(kaynak)) : '');
  const sayi = /^\d+$/.test(girilen.trim()) ? Number(girilen) : 0;
  const fazla = kaynak !== undefined && sayi > adedi(kaynak);
  const engel = !d ? null
    : soz !== 'bırak' && d.alanlar.length === 0 ? 'Fabrika Haritası’nda çizili sevkiyat alanı yok. Parça yerinde kalır, fasona oradan da gönderilir.'
    : d.kaynaklar.length === 0 ? (d.alanda > 0 ? `Gidecek ${String(d.alanda)} adet zaten sevkiyat alanında.` : 'Taşınacak parça yok; az önce taşınmış ya da gönderilmiş olabilir.')
    : yerler.length === 0 ? 'Parçanın hepsi bırakılmış; depo teslim alacak.'
    : kaynaklar.length === 0 ? `Parça ${yerler.map((k) => k.ad).join(', ')} yerinde; oradan taşımaya yetkiniz yok.` : null;
  return (
    <Pencere acik={gorunur} kapat={kapat} baslik={d ? `${ad}: ${d.emirNo}` : ad} tur="yan"
      alt={<Dugme tur="birincil" simge={soz === 'bırak' ? 'download' : 'pallet'} disabled={!d || engel !== null || kaynak === undefined || (soz !== 'bırak' && hedef === '') || sayi <= 0 || fazla} yukleniyor={komut.isPending}
        onClick={() => {
          if (kaynak === undefined) return;
          const parca = { kaynakKonumId: kaynak.konumId, malzemeId: kaynak.malzemeId, statuId: kaynak.statuId, adet: sayi, gorulenKalan: adedi(kaynak), kaynakKimligi };
          komut.mutate(soz === 'bırak' ? parca : { ...parca, hedefKonumId: Number(hedef), birakilmislar: soz === 'al' });
        }}>{ad}</Dugme>}>
      {b.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(b.error)} yenile={() => void b.refetch()} />
        : !d ? <DurumKutusu durum="yukleniyor" />
        : (
          <div className="tc-stok-form">
            <dl className="tc-stok-okunan-liste">
              <div><dt>Fason</dt><dd>OP {d.opNo}{d.adim === null ? '' : ` ${d.adim}`}</dd></div>
              <div><dt>Firma</dt><dd>{d.firmaAd ?? 'Seçilmedi'}</dd></div>
              {soz !== 'bırak' && <div><dt>Sevkiyat alanında</dt><dd>{d.alanda} adet</dd></div>}
            </dl>
            {engel !== null ? <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{engel}</p> : <>
              {kaynaklar.length === 1 && kaynak !== undefined ? <dl className="tc-stok-okunan-liste"><div><dt>Nereden</dt><dd>{kaynakAdi(kaynak, adedi(kaynak), statusu(kaynak))}</dd></div></dl>
                : <Secim etiket="Nereden" value={kaynak === undefined ? '' : kaynakAnahtari(kaynak)} onChange={(e) => { setSecilen(e.target.value); setAdet(null); }}
                  secenekler={[...(kaynak === undefined ? [{ deger: '', baslik: 'Yer seçin' }] : []), ...kaynaklar.map((k) => ({ deger: kaynakAnahtari(k), baslik: kaynakAdi(k, adedi(k), statusu(k)) }))]} />}
              {/* Dar ekranda seçim kutusu yalnız yerin adını gösterir; adet ve statü kesilir. */}
              {kaynaklar.length > 1 && kaynak !== undefined && <p className="tc-stok-not">{kaynakAdi(kaynak, adedi(kaynak), statusu(kaynak))}</p>}
              {soz === 'bırak' ? <dl className="tc-stok-okunan-liste"><div><dt>Nereye</dt><dd>İstasyonun çıkış alanı; depo alacak</dd></div></dl>
                : d.alanlar.length === 1 ? <dl className="tc-stok-okunan-liste"><div><dt>Nereye</dt><dd>{alanMetni(d.alanlar[0]!)}</dd></div></dl>
                : <Secim etiket="Nereye" value={hedef} onChange={(e) => setAlan(e.target.value)} secenekler={[{ deger: '', baslik: 'Sevkiyat alanı seçin' }, ...d.alanlar.map((a) => ({ deger: String(a.konumId), baslik: alanSecenegi(a) }))]} />}
              {soz !== 'bırak' && d.alanlar.length > 1 && hedefAlani !== undefined && <p className="tc-stok-not">{alanMetni(hedefAlani)}</p>}
              {soz !== 'bırak' && hedefAlani !== undefined && <HaritadaGoster yer={{ alanId: hedefAlani.alanId }} />}
              <Girdi etiket="Adet" inputMode="numeric" value={girilen} onChange={(e) => setAdet(e.target.value)} {...(fazla ? { hata: soz !== 'al' && kaynak.kalan > adedi(kaynak) ? `Burada bırakılmamış ${String(adedi(kaynak))} adet var.` : `Burada ${String(adedi(kaynak))} adet var.` } : {})} />
              {soz !== 'al' && <p className="tc-stok-not">Etiketi yoksa basılır; parçanın üstüne yapıştırın.</p>}
            </>}
          </div>
        )}
      {onayPenceresi}
    </Pencere>
  );
}
