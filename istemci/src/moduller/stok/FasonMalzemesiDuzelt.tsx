import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { FasonMalzemeKalemi, FasonMalzemesiDuzeltGovdesi, Hareket, HareketCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Bant, Dugme, DurumKutusu, dusecekleriOnayla, fasonMalzemesiBilgisi, MalzemeYerleri, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import { birimliMiktar } from './gorunum.ts';
import { KonumSecici, RAFA_DISI_KONUMLAR, type KonumSecimi } from './KonumSecici.tsx';
import { hareketUyarisi, hataMetni } from './ortak.tsx';

type Duzeltilen = Hareket & { fasonMalzemesi: NonNullable<Hareket['fasonMalzemesi']> };
export const duzeltilenMi = (h: Hareket): h is Duzeltilen => h.fasonMalzemesi !== undefined;
export const FASON_MALZEMESI_EYLEMI = { dus: { ad: 'Malzemeyi düş', kisa: 'Düş', simge: 'minus' }, geri_koy: { ad: 'Malzemeyi geri koy', kisa: 'Geri koy', simge: 'rotate' } } as const;

function useDuzelt(h: Duzeltilen, ileti: string, kapat: () => void, sorulan?: (k: FasonMalzemeKalemi[]) => void) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  return useKorumaliKomut<FasonMalzemesiDuzeltGovdesi, HareketCevabi>({
    gonder: (g, deneme) => api.post(`/stok/hareketler/${String(h.id)}/fason-malzemesi`, g, deneme),
    onSuccess: async (cevap) => {
      bildir('tamam', ileti);
      const not = hareketUyarisi(cevap);
      if (not !== null) bildir('uyari', not.metin, { sure: not.sure });
      kapat();
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    },
    onError: (hata) => { const k = fasonMalzemesiBilgisi(hata); if (k !== null) sorulan?.(k); },
  });
}

const Baslik = ({ h }: { h: Duzeltilen }) => (
  <p><strong>{h.malzemeAd ?? `Kart ${String(h.malzemeId)}`}</strong>, {birimliMiktar(h.fasonMalzemesi.kalan, h.birim ?? null)}{h.emirNo == null ? '' : `, emir ${h.emirNo}`}</p>
);

// Neyin nereden düşeceğini sunucu söyler: pencere açılınca sorulur, kişi yerleri görüp onaylar. Stok araya girip değiştiyse yeni yerler gelir.
function Dus({ h, kapat }: { h: Duzeltilen; kapat: () => void }) {
  const [kalemler, setKalemler] = useState<FasonMalzemeKalemi[] | null>(null);
  const [yenilendi, setYenilendi] = useState(false);
  const komut = useDuzelt(h, 'Malzeme stoktan düşüldü.', kapat, (k) => { setYenilendi(kalemler !== null); setKalemler(k); });
  const hata = komut.isError && fasonMalzemesiBilgisi(komut.error) === null ? komut.error : null;
  return (
    <Pencere acik kapat={kapat} baslik="Malzemeyi stoktan düş" alt={<>
      <Dugme onClick={kapat} disabled={komut.isPending} data-ilk-odak>Vazgeç</Dugme>
      {kalemler === null
        ? <Dugme tur="birincil" yukleniyor={komut.isPending} onClick={() => { komut.mutate({}); }}>Yerleri göster</Dugme>
        : <Dugme tur="birincil" yukleniyor={komut.isPending} onClick={() => { komut.mutate({ malzemeler: dusecekleriOnayla(kalemler) }); }}>Stoktan düş</Dugme>}
    </>}>
      <div className="tc-stok-form">
        <Baslik h={h} />
        <p className="tc-stok-not">Bu malzeme fason dönüşünde stoktan düşülmedi. Rafta gerçekten yoksa önce yerleri gösterin, sonra düşün.</p>
        {yenilendi && hata === null && <Bant ton="uyari">Stok bu arada değişti; yerleri yeniden kontrol edin.</Bant>}
        {kalemler?.flatMap((k) => k.malzemeler).map((m) => <MalzemeYerleri key={m.malzemeId} m={m} />)}
        {hata !== null && <DurumKutusu durum="hata" mesaj={hataMetni(hata)} />}
      </div>
    </Pencere>
  );
}

function GeriKoy({ h, kapat }: { h: Duzeltilen; kapat: () => void }) {
  const [yer, setYer] = useState<KonumSecimi | null>(null);
  const komut = useDuzelt(h, 'Malzeme geri kondu.', kapat);
  return (
    <Pencere acik kapat={kapat} baslik="Malzemeyi geri koy" alt={<>
      <Dugme onClick={kapat} disabled={komut.isPending} data-ilk-odak>Vazgeç</Dugme>
      <Dugme tur="birincil" yukleniyor={komut.isPending} onClick={() => { komut.mutate(yer === null ? {} : { konumId: yer.id }); }}>Geri koy</Dugme>
    </>}>
      <div className="tc-stok-form">
        <Baslik h={h} />
        <p className="tc-stok-not">Fason dönüşünde stoktan düşülen malzeme aslında daha önce düşülmüşse geri konur. Dönen parçanın kaydı değişmez.</p>
        <KonumSecici etiket="Konacak yer" deger={yer} degistir={setYer} disarida={RAFA_DISI_KONUMLAR} {...(yer === null && h.kaynakKonumKod !== null ? { ipucu: `Boş bırakılırsa düştüğü yere konur: ${h.kaynakKonumKod}.` } : {})} />
        {komut.isError && <DurumKutusu durum="hata" mesaj={hataMetni(komut.error)} />}
      </div>
    </Pencere>
  );
}

export function FasonMalzemesiDuzelt({ h, kapat }: { h: Duzeltilen; kapat: () => void }) {
  return h.fasonMalzemesi.eylem === 'dus' ? <Dus h={h} kapat={kapat} /> : <GeriKoy h={h} kapat={kapat} />;
}
