import { useState } from 'react';
import { lotlaraBol, lotListesiIhlali } from '#paylasilan/kontrol-lotu-bolme.ts';
import type { KmEmirAdimi, KmEmirKalitesi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import { Bant, Dugme, Girdi, OnayPenceresi, Pencere, Tablo, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { sayiMetni } from '../bicim.ts';
import { useLotlariBelirle } from './emir-veri.ts';
import { lotNumunesi, lotSayisiOku, numuneFarki, type LotBolmeHali } from './lot-bolme.ts';

// Lotlar yalnız kayıt girilmeden belirlenir: pencere bu yüzden bölmenin bütün sonucunu, ölçüm yüküyle birlikte, kaydetmeden önce gösterir.
export function LotBolmePenceresi({ emir, adim, bolme, kapat }: { emir: KmEmirKalitesi; adim: KmEmirAdimi; bolme: LotBolmeHali; kapat: () => void }) {
  const { bildir } = useBildirim();
  const belirle = useLotlariBelirle(emir.id, adim.isEmriId);
  // Kişi, açtığı andaki adedi böler: arkada değişirse sunucu geri çevirir.
  const [adet] = useState(bolme.adet);
  const [boy, boyYaz] = useState('');
  const [lotlar, lotlarYaz] = useState<readonly string[]>(bolme.bolunmus ? adim.partiler.map((p) => String(p.adet)) : []);
  const [sor, sorYaz] = useState(false);
  const oneri = boy.trim() === '' ? null : lotlaraBol(adet, lotSayisiOku(boy));
  const adetler = lotlar.map(lotSayisiOku), okunan = adetler.map((a) => (Number.isNaN(a) ? 0 : a));
  const boyYazildi = (yazi: string) => {
    const yeni = lotlaraBol(adet, lotSayisiOku(yazi));
    belirle.reset(); boyYaz(yazi); lotlarYaz('adetler' in yeni ? yeni.adetler.map(String) : []);
  };
  const ihlal = oneri !== null && 'ihlal' in oneri ? oneri.ihlal : lotlar.length === 0 ? null : lotListesiIhlali(adetler, adet);
  const ornek = adim.partiler[0], numuneler = okunan.map((a) => lotNumunesi(adim, ornek, a));
  const numunesiz = numuneler.some((n) => n === null);
  const bugun = adim.partiler.reduce((t, p) => t + p.numuneler.length, 0), sonra = numuneler.reduce<number>((t, n) => t + (n ?? 0), 0);
  const ayni = bolme.bolunmus && lotlar.length === adim.partiler.length && adim.partiler.every((p, i) => p.adet === adetler[i]);
  const gonder = (liste: number[] | null) => {
    belirle.mutate(liste === null ? null : { adet, adetler: liste }, {
      onSuccess: ({ lotSayisi }) => { bildir('tamam', liste === null ? 'Lotlar birleştirildi; operasyon tek lot.' : `Operasyon ${sayiMetni(lotSayisi)} kontrol lotuna bölündü.`); kapat(); },
      onSettled: () => { sorYaz(false); },
    });
  };
  return (
    <Pencere acik kapat={kapat} simge="layers" baslik={bolme.bolunmus ? 'Lotları değiştir' : 'Lotlara böl'} altBaslik={`${emir.emirNo} · OP ${String(adim.opNo)} ${adim.ad} · ${sayiMetni(adet)} parça`}
      alt={<>
        {bolme.bolunmus && <Dugme disabled={belirle.isPending} onClick={() => { sorYaz(true); }}>Tek lot yap</Dugme>}
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={lotlar.length === 0 || ihlal !== null || ayni || belirle.isPending} onClick={() => { gonder(adetler); }}>{bolme.bolunmus ? 'Kaydet' : 'Böl'}</Dugme>
      </>}>
      <div className="km-ek">
        <p className="km-ek-soluk">Her lot ayrı ölçülür ve ayrı karar alır; birinin reddi ötekini durdurmaz. Üretim Terminali'nde her lotun kendi kartı olur. Sayım ya da ölçüm girilince lotlar değişmez.</p>
        <div className="km-ek-karar-alan"><Girdi etiket="Her lotta kaç parça" type="text" inputMode="numeric" autoComplete="off" value={boy} onChange={(o) => { boyYazildi(o.target.value); }}
          ipucu={oneri !== null && 'adetler' in oneri && oneri.tekParcaEklendi ? 'Artan 1 parça son lota eklendi.' : bolme.bolunmus && boy.trim() === '' ? 'Yazarsanız lotlar yeniden dağıtılır.' : 'Son lot kalanı alır; adetler aşağıda değişir.'} /></div>
        <p className={ihlal === null ? 'km-ek-soluk' : 'km-ek-hata'} role="status">
          {ihlal ?? (lotlar.length === 0 ? 'Lottaki parça sayısını yazın.' : `Toplam ${sayiMetni(adet)} parça.${numunesiz ? '' : ` ${numuneFarki(bugun, sonra)}`}`)}
        </p>
        {belirle.isError && <Bant ton="hata" rol="alert" baslik="Lotlar değişmedi">{hataIletisi(belirle.error, 'Bağlantı kurulamadı.')}</Bant>}
        {lotlar.length > 0 && (
          <div className="km-ek-sinir"><Tablo etiket="Kontrol lotları" sabitSira sikisik satirlar={lotlar.map((yazi, i) => ({ yazi, i }))} satirAnahtari={(s) => s.i} sutunlar={[
            { anahtar: 'lot', baslik: 'Lot', hucre: (s) => `${String(s.i + 1)} / ${String(lotlar.length)}` },
            { anahtar: 'adet', baslik: 'Parça', hizala: 'sag', hucre: (s) => (
              <input className="km-ek-girdi" inputMode="numeric" autoComplete="off" aria-label={`Lot ${String(s.i + 1)} parça sayısı`} aria-invalid={!(adetler[s.i]! >= 2) ? true : undefined}
                value={s.yazi} onChange={(o) => { const yeni = o.target.value; belirle.reset(); lotlarYaz((l) => l.map((x, j) => (j === s.i ? yeni : x))); }} />
            ) },
            ...(numunesiz ? [] : [{ anahtar: 'numune', baslik: 'Ölçülecek', hizala: 'sag' as const, hucre: (s: { i: number }) => sayiMetni(numuneler[s.i] ?? null) }]),
          ]} /></div>
        )}
      </div>
      <OnayPenceresi acik={sor} baslik="Tek lot yap" onayMetni="Tek lot yap" yukleniyor={belirle.isPending} onayla={() => { gonder(null); }} vazgec={() => { sorYaz(false); }}>
        <p>{`${sayiMetni(adet)} parça tek lot olur: birlikte ölçülür, birlikte kabul ya da ret edilir.`}</p>
      </OnayPenceresi>
    </Pencere>
  );
}
