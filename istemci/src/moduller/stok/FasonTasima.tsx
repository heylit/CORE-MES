import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FasonTasiCevabi, FasonTasiGovdesi, FasonTasimaCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useEkranGorunur } from '../../ortak/rota/kalici.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';
import { HaritadaGoster } from '../atolye/disari.ts';
import { alanMetni, alanSecenegi } from './sevkiyat-alani-metni.ts';
import { useTeslimEtiketi } from './teslim-etiketi.tsx';

type Kaynak = FasonTasimaCevabi['kaynaklar'][number];
export type FasonTasimaYeri = Pick<Kaynak, 'malzemeId' | 'statuId'> & { istasyonId: number };
const kaynakAnahtari = (k: Kaynak): string => `${String(k.konumId)}:${String(k.malzemeId)}:${String(k.statuId ?? '')}`;
const kaynakAdi = (k: Kaynak): string => `${k.ad}${k.dallar.length > 0 ? ` · OP ${k.dallar.join(', ')} parçası` : ''} · ${String(k.kalan)} adet`;

// 5031: fasona gidecek parça sevkiyat alanında bekler. Depo ve terminal aynı pencereyle taşır; adet, ekranın gördüğü kalanla birlikte gider,
// o arada başkası taşıdıysa sunucu reddeder ve pencere yeni kalanı gösterir.
// soz: açan düğmenin sözü; depo parçayı alana alır, operatör götürür.
// yer: terminalde basılan satırın yeri. Parça başka istasyonda da durabilir; satırınki seçili gelir, listede yoksa kişi kendi seçer, yoksa stok
// okumadan onaylayanın başka istasyonundan düşerdi.
export function FasonTasimaPenceresi({ isEmriId, kapat, soz = 'al', yer }: { isEmriId: number; kapat: () => void; soz?: 'al' | 'götür'; yer?: FasonTasimaYeri }) {
  const ad = `Sevkiyat alanına ${soz}`;
  const b = useQuery({ queryKey: anahtarlar.ayrinti('fason-tasima', isEmriId), queryFn: () => api.get<FasonTasimaCevabi>(`/stok/fason-adimlari/${String(isEmriId)}/tasima`) });
  // Terminal başka sayfaya geçince kurulu kalır; haritaya giden bağlantıdan sonra pencere öndeki sayfayı örtmez, dönünce yerindedir.
  const gorunur = useEkranGorunur();
  const [secilen, setSecilen] = useState<string | null>(null);
  const [alan, setAlan] = useState<string | null>(null);
  const [adet, setAdet] = useState<string | null>(null);
  const [kaynakKimligi] = useState(() => yeniIstekKimligi());
  const yazilan = useRef<FasonTasiCevabi | null>(null);
  const etiketle = useTeslimEtiketi();
  const { komut, onayPenceresi } = useStokKomutu(
    (g: FasonTasiGovdesi) => korumaliPost<FasonTasiCevabi>(`/stok/fason-adimlari/${String(isEmriId)}/alana-tasi`, g).then((c) => { yazilan.current = c; return c; })
      .catch((h: unknown) => { setAdet(null); void b.refetch(); throw h; }),
    'Parça sevkiyat alanına alındı.', () => { if (yazilan.current !== null) etiketle(yazilan.current.teslimler); kapat(); });
  const d = b.data;
  const kaynaklar = d?.kaynaklar.filter((k) => k.alinir) ?? [];
  const kaynak = kaynaklar.find((k) => kaynakAnahtari(k) === secilen)
    ?? (yer === undefined ? kaynaklar[0] : kaynaklar.find((k) => k.istasyonId === yer.istasyonId && k.malzemeId === yer.malzemeId && k.statuId === yer.statuId));
  const hedef = alan ?? (d?.alanlar.length === 1 ? String(d.alanlar[0]!.konumId) : '');
  const hedefAlani = d?.alanlar.find((a) => String(a.konumId) === hedef);
  const girilen = adet ?? (kaynak ? String(kaynak.kalan) : '');
  const sayi = /^\d+$/.test(girilen.trim()) ? Number(girilen) : 0;
  const fazla = kaynak !== undefined && sayi > kaynak.kalan;
  const engel = !d ? null
    : d.alanlar.length === 0 ? 'Fabrika Haritası’nda çizili sevkiyat alanı yok. Parça yerinde kalır, fasona oradan da gönderilir.'
    : d.kaynaklar.length === 0 ? (d.alanda > 0 ? `Gidecek ${String(d.alanda)} adet zaten sevkiyat alanında.` : 'Taşınacak parça yok; az önce taşınmış ya da gönderilmiş olabilir.')
    : kaynaklar.length === 0 ? `Parça ${d.kaynaklar.map((k) => k.ad).join(', ')} yerinde; oradan taşımaya yetkiniz yok.` : null;
  return (
    <Pencere acik={gorunur} kapat={kapat} baslik={d ? `${ad}: ${d.emirNo}` : ad} tur="yan"
      alt={<Dugme tur="birincil" simge="pallet" disabled={!d || engel !== null || kaynak === undefined || hedef === '' || sayi <= 0 || fazla} yukleniyor={komut.isPending}
        onClick={() => { if (kaynak !== undefined) komut.mutate({ kaynakKonumId: kaynak.konumId, malzemeId: kaynak.malzemeId, statuId: kaynak.statuId, hedefKonumId: Number(hedef), adet: sayi, gorulenKalan: kaynak.kalan, kaynakKimligi }); }}>{ad}</Dugme>}>
      {b.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(b.error)} yenile={() => void b.refetch()} />
        : !d ? <DurumKutusu durum="yukleniyor" />
        : (
          <div className="tc-stok-form">
            <dl className="tc-stok-okunan-liste">
              <div><dt>Fason</dt><dd>OP {d.opNo}{d.adim === null ? '' : ` ${d.adim}`}</dd></div>
              <div><dt>Firma</dt><dd>{d.firmaAd ?? 'Seçilmedi'}</dd></div>
              <div><dt>Sevkiyat alanında</dt><dd>{d.alanda} adet</dd></div>
            </dl>
            {engel !== null ? <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{engel}</p> : <>
              {kaynaklar.length === 1 && kaynak !== undefined ? <dl className="tc-stok-okunan-liste"><div><dt>Nereden</dt><dd>{kaynakAdi(kaynak)}</dd></div></dl>
                : <Secim etiket="Nereden" value={kaynak === undefined ? '' : kaynakAnahtari(kaynak)} onChange={(e) => { setSecilen(e.target.value); setAdet(null); }}
                  secenekler={[...(kaynak === undefined ? [{ deger: '', baslik: 'Yer seçin' }] : []), ...kaynaklar.map((k) => ({ deger: kaynakAnahtari(k), baslik: kaynakAdi(k) }))]} />}
              {d.alanlar.length === 1 ? <dl className="tc-stok-okunan-liste"><div><dt>Nereye</dt><dd>{alanMetni(d.alanlar[0]!)}</dd></div></dl>
                : <Secim etiket="Nereye" value={hedef} onChange={(e) => setAlan(e.target.value)} secenekler={[{ deger: '', baslik: 'Sevkiyat alanı seçin' }, ...d.alanlar.map((a) => ({ deger: String(a.konumId), baslik: alanSecenegi(a) }))]} />}
              {/* Dar ekranda seçim kutusu yerin adını keser. */}
              {d.alanlar.length > 1 && hedefAlani !== undefined && <p className="tc-stok-not">{alanMetni(hedefAlani)}</p>}
              {hedefAlani !== undefined && <HaritadaGoster yer={{ alanId: hedefAlani.alanId }} />}
              <Girdi etiket="Adet" inputMode="numeric" value={girilen} onChange={(e) => setAdet(e.target.value)} {...(fazla ? { hata: `Burada ${String(kaynak.kalan)} adet var.` } : {})} />
            </>}
          </div>
        )}
      {onayPenceresi}
    </Pencere>
  );
}
