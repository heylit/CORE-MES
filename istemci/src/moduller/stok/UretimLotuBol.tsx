import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { UretimLotuBolCevabi, UretimLotuBolGovdesi, UretimLotuBolmeCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Dugme, Girdi, Pencere } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BELIRSIZ_MIKTAR, miktarGirdisi, miktarMetni } from './gorunum.ts';
import { binde, bindenMetin } from './teslim-plani.ts';
import { useDogrudanBasim } from '../etiket-merkezi/disari.ts';
import { korumaliPost, useStokKomutu } from './ortak.tsx';
import { RefakatKartPenceresi } from './RefakatKarti.tsx';

// 4620 D5b: elle bölme penceresi (Stok Merkezi > Üretim lotları). Giden kısım yeni lot ve yeni kart olur, kalan üst kartta yerinde
// kalır; numara kökün harf sayacından gelir. Bölünemeyen lotta neden yazılır, Böl kapalıdır. Kayıttan sonra iki kart basılır:
// 4694: teslim etiketiyle aynı yol, bu cihazın yazıcısına kendiliğinden; yazıcı ya da izin yoksa iki kart Basılacaklar'da bekler.
export function UretimLotuBolPenceresi({ lotId, kapat }: { lotId: number; kapat: () => void }) {
  const q = useQuery({ queryKey: [...anahtarlar.hepsi, 'uretim-lotu-bolme', lotId], queryFn: () => api.get<UretimLotuBolmeCevabi>(`/stok/uretim-lotlari/${String(lotId)}/bolme`) });
  const [malzemeId, setMalzemeId] = useState<number | null>(null);
  const [miktar, setMiktar] = useState('');
  const [sonuc, setSonuc] = useState<UretimLotuBolCevabi | null>(null);
  const [kart, setKart] = useState<number | null>(null);
  const basim = useDogrudanBasim('refakat-partisi', { sessiz: true });
  const [basildi, setBasildi] = useState<boolean | null>(null);
  const bol = useStokKomutu((g: UretimLotuBolGovdesi) => korumaliPost<UretimLotuBolCevabi>(`/stok/uretim-lotlari/${String(lotId)}/bol`, g).then((c) => {
    setSonuc(c);
    basim.bas([c.yeni.id, lotId], setBasildi);
    return c;
  }), 'Lot bölündü.');
  const kartDurumu = basim.yazici === null ? `İki kart Basılacaklar'da (${basim.eksik === 'yetki' ? 'basma izni yok' : 'bu cihazda yazıcı seçili değil'}).`
    : basildi === null ? 'İki kart yazıcıya gönderiliyor.' : basildi ? `İki kart basıldı: ${basim.yazici.yaziciAd}.` : "Kartlar basılamadı; Basılacaklar'da bekliyor.";
  const v = q.data;
  const secili = v?.malzemeler.find((m) => m.malzemeId === malzemeId) ?? (v?.malzemeler.length === 1 ? v.malzemeler[0] : undefined);
  const yazilan = miktarGirdisi(miktar);
  const girilen = /^\d+(\.\d{1,3})?$/.test(yazilan) ? binde(yazilan) : null;
  const toplam = secili === undefined ? null : binde(secili.miktar);
  const gecerli = girilen !== null && toplam !== null && girilen > 0 && girilen < toplam;
  const engel = v?.engel ?? secili?.engel ?? null;
  if (kart !== null) return <RefakatKartPenceresi id={kart} kapat={() => setKart(null)} />;
  return (
    <Pencere acik kapat={kapat} baslik={v ? `Lotu böl: ${v.lotNo}` : 'Lotu böl'} tur="yan"
      alt={sonuc ? <Dugme onClick={kapat}>Kapat</Dugme> : (
        <>
          <Dugme tur="birincil" simge="check" disabled={!gecerli || engel !== null || bol.komut.isPending || secili === undefined}
            onClick={() => { if (secili) bol.komut.mutate({ miktar: miktarGirdisi(miktar), ...(v && v.malzemeler.length > 1 ? { malzemeId: secili.malzemeId } : {}) }); }}>Böl</Dugme>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
        </>
      )}>
      {v === undefined ? <DurumKutusu durum={q.isError ? 'hata' : 'yukleniyor'} hata={q.error} yenile={() => void q.refetch()} /> : sonuc ? (
        <div className="tc-ulot-bol">
          <p role="status">{`${sonuc.yeni.lotNo} doğdu (${miktarMetni(sonuc.yeni.miktar)}); ${v.lotNo} yerinde ${miktarMetni(sonuc.ustKalan)} kaldı.`}</p>
          <p role="status">{kartDurumu}</p>
          <div className="tc-ulot-bol-kartlar">
            <Dugme simge="printer" onClick={() => setKart(sonuc.yeni.id)}>{`${sonuc.yeni.lotNo} kartı`}</Dugme>
            <Dugme simge="printer" onClick={() => setKart(lotId)}>{`${v.lotNo} kartı`}</Dugme>
          </div>
        </div>
      ) : (
        <div className="tc-ulot-bol">
          {v.malzemeler.length > 1 && (
            <fieldset className="tc-ulot-bol-malzeme">
              <legend>Bölünecek malzeme</legend>
              {v.malzemeler.map((m) => (
                <label key={m.malzemeId}>
                  <input type="radio" name="ulot-bol-malzeme" checked={secili?.malzemeId === m.malzemeId} onChange={() => setMalzemeId(m.malzemeId)} />
                  {`${m.malzemeAd ?? `Malzeme #${String(m.malzemeId)}`} · ${miktarMetni(m.miktar)}`}
                </label>
              ))}
            </fieldset>
          )}
          {secili && <p>{`Lotta ${miktarMetni(secili.miktar)}${secili.konumKod ? ` · ${secili.konumKod}` : ''}`}</p>}
          {engel !== null ? <p className="tc-stok-uyari" role="alert">{engel}</p> : (
            <>
              <Girdi etiket="Ayrılacak miktar" inputMode="decimal" value={miktar} onChange={(o) => setMiktar(o.target.value)} autoFocus
                hata={yazilan.startsWith('?') ? BELIRSIZ_MIKTAR : miktar !== '' && !gecerli && toplam !== null ? `Lotun tamamından (${miktarMetni(secili!.miktar)}) az ve sıfırdan büyük olur.` : undefined} />
              {gecerli && v.sonrakiNo !== null && toplam !== null && girilen !== null && (
                <p role="status">{`${v.sonrakiNo} olur (${miktarMetni(bindenMetin(girilen))}, yeni kart); ${v.lotNo} yerinde ${miktarMetni(bindenMetin(toplam - girilen))} kalır.`}</p>
              )}
            </>
          )}
        </div>
      )}
      {bol.onayPenceresi}
    </Pencere>
  );
}
